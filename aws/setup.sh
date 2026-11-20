#!/usr/bin/env bash
# setup.sh: builds the whole AWS side of the project in one command, from Rafael's laptop.
#
# Before the first run:
#   1. Evan has run aws/evan-setup.sh once (it makes your IAM user and the two roles).
#   2. You have your access key: the two lines evan-setup.sh printed (Evan's university account
#      blocks console passwords). In an account that allows them, sign in at Evan's link and create
#      it yourself: account menu → Security credentials → Create access key → Command Line Interface.
#   3. aws configure   (that access key, region us-east-1, output json)
#
# Then:
#   ./aws/setup.sh               everything below, then deploy the website and test it all
#   ./aws/setup.sh --no-deploy   only IoT Core + DynamoDB (skip Lambda and API Gateway)
#
# What it creates in Evan's account (us-east-1), keeping anything that already exists:
#   DynamoDB table Readings (deviceId + ts) · IoT policy, Thing and certificate for the gateway ·
#   IoT rule irrigation_telemetry → Readings, with errors logged to /irrigation/iot-errors ·
#   Lambda irrigation-app + HTTP API irrigation-api (through cloud/deploy.sh --create)
# What it writes on this laptop (all git-ignored):
#   gateway/certs/ (certificate, private key, Amazon Root CA) · the AWS part of gateway/secrets.h ·
#   IOT_ENDPOINT in cloud/.env
# Then it checks the pipeline: a test reading goes IoT Core → rule → DynamoDB, and the website answers.
set -Eeuo pipefail
trap 'echo; echo "Stopped at line $LINENO (see the error above). Running the script again is safe."' ERR
export AWS_PAGER=""
export AWS_REGION="${AWS_REGION:-us-east-1}"

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
CERTS="$ROOT/gateway/certs"
ENV_FILE="$ROOT/cloud/.env"

TABLE="Readings"
THING="irrigation-gateway"           # also the gateway's MQTT client ID (gateway/config.h)
IOT_POLICY="irrigation-gateway-policy"
RULE="irrigation_telemetry"
RULE_ROLE="irrigation-rule-role"     # made by evan-setup.sh
LAMBDA_ROLE="irrigation-lambda-role" # made by evan-setup.sh
LOG_GROUP="/irrigation/iot-errors"
API_NAME="irrigation-api"

DEPLOY=1
for arg in "$@"; do
  case "$arg" in
    --no-deploy) DEPLOY=0 ;;
    *) echo "Unknown option: $arg (the only option is --no-deploy)"; exit 1 ;;
  esac
done

have() { "$@" > /dev/null 2>&1; }
step() { printf '\n> %s\n' "$*"; }
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# ---------------------------------------------------------------- 0. checks

if ! have aws sts get-caller-identity; then
  echo "The AWS CLI isn't signed in. Run: aws configure   (your access key, region us-east-1)"
  exit 1
fi
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
echo "AWS account $ACCOUNT, region $AWS_REGION, signed in as $(aws sts get-caller-identity --query Arn --output text)"
for role in "$RULE_ROLE" "$LAMBDA_ROLE"; do
  if ! have aws iam get-role --role-name "$role"; then
    echo "Role $role doesn't exist yet. Evan needs to run aws/evan-setup.sh first (see the README)."
    exit 1
  fi
done
if [ ! -f "$ENV_FILE" ]; then
  echo "cloud/.env is missing. Copy cloud/.env.example to cloud/.env and fill it in first."
  exit 1
fi

# ---------------------------------------------------------------- 1. DynamoDB

step "DynamoDB table $TABLE"
if have aws dynamodb describe-table --table-name "$TABLE"; then
  echo "  already exists"
else
  # 5 read + 5 write units stays inside the always-free tier; 2 stations every 5 s use about 0.4 writes/s
  aws dynamodb create-table --table-name "$TABLE" \
    --attribute-definitions AttributeName=deviceId,AttributeType=S AttributeName=ts,AttributeType=N \
    --key-schema AttributeName=deviceId,KeyType=HASH AttributeName=ts,KeyType=RANGE \
    --billing-mode PROVISIONED --provisioned-throughput ReadCapacityUnits=5,WriteCapacityUnits=5 \
    --tags Key=project,Value=smart-irrigation > /dev/null
  aws dynamodb wait table-exists --table-name "$TABLE"
  echo "  created (partition key deviceId, sort key ts)"
fi

# ---------------------------------------------------------------- 2. IoT policy, Thing, certificate

step "IoT policy $IOT_POLICY"
# The gateway may connect only as irrigation-gateway, publish readings, and receive commands.
cat > "$WORK/iot-policy.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {"Effect": "Allow", "Action": "iot:Connect",   "Resource": "arn:aws:iot:$AWS_REGION:$ACCOUNT:client/$THING"},
    {"Effect": "Allow", "Action": "iot:Publish",   "Resource": "arn:aws:iot:$AWS_REGION:$ACCOUNT:topic/irrigation/*/telemetry"},
    {"Effect": "Allow", "Action": "iot:Subscribe", "Resource": "arn:aws:iot:$AWS_REGION:$ACCOUNT:topicfilter/irrigation/*/command"},
    {"Effect": "Allow", "Action": "iot:Receive",   "Resource": "arn:aws:iot:$AWS_REGION:$ACCOUNT:topic/irrigation/*/command"}
  ]
}
EOF
if have aws iot get-policy --policy-name "$IOT_POLICY"; then
  # Make this file's version the default; delete old versions first (IoT keeps at most 5)
  for v in $(aws iot list-policy-versions --policy-name "$IOT_POLICY" \
               --query 'policyVersions[?!isDefaultVersion].versionId' --output text); do
    [ "$v" = "None" ] || aws iot delete-policy-version --policy-name "$IOT_POLICY" --policy-version-id "$v"
  done
  aws iot create-policy-version --policy-name "$IOT_POLICY" \
    --policy-document "file://$WORK/iot-policy.json" --set-as-default > /dev/null
  echo "  already exists, updated to the current version"
else
  aws iot create-policy --policy-name "$IOT_POLICY" --policy-document "file://$WORK/iot-policy.json" > /dev/null
  echo "  created"
fi

step "IoT Thing $THING"
if have aws iot describe-thing --thing-name "$THING"; then
  echo "  already exists"
else
  aws iot create-thing --thing-name "$THING" > /dev/null
  echo "  created"
fi

step "Gateway certificate (saved in gateway/certs/, git-ignored)"
mkdir -p "$CERTS"
chmod 700 "$CERTS"
CRT="$CERTS/certificate.pem.crt"
KEY="$CERTS/private.pem.key"
CA="$CERTS/AmazonRootCA1.pem"
ARN_FILE="$CERTS/certificate.arn"
CERT_ARN=""
if [ -s "$CRT" ] && [ -s "$KEY" ] && [ -s "$ARN_FILE" ]; then
  CERT_ARN="$(cat "$ARN_FILE")"
  if have aws iot describe-certificate --certificate-id "${CERT_ARN##*/}"; then
    echo "  using the certificate already in gateway/certs/"
  else
    echo "  the certificate in gateway/certs/ isn't in this account; making a new one"
    CERT_ARN=""
  fi
fi
if [ -z "$CERT_ARN" ]; then
  if [ -e "$KEY" ] || [ -e "$CRT" ]; then           # never overwrite a key: move old files aside
    OLD="$CERTS/old-$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$OLD"
    mv "$CERTS"/certificate.pem.crt "$CERTS"/private.pem.key "$CERTS"/certificate.arn "$OLD"/ 2>/dev/null || true
  fi
  ( umask 077
    aws iot create-keys-and-certificate --set-as-active \
      --certificate-pem-outfile "$CRT" --private-key-outfile "$KEY" \
      --query certificateArn --output text > "$ARN_FILE" )
  CERT_ARN="$(cat "$ARN_FILE")"
  echo "  created certificate ${CERT_ARN##*/}"
fi
aws iot attach-policy --policy-name "$IOT_POLICY" --target "$CERT_ARN"
aws iot attach-thing-principal --thing-name "$THING" --principal "$CERT_ARN"
# Detach and deactivate any older certificate, so only the one in gateway/certs/ can connect
for p in $(aws iot list-thing-principals --thing-name "$THING" --query 'principals' --output text); do
  if [ "$p" != "None" ] && [ "$p" != "$CERT_ARN" ]; then
    aws iot detach-thing-principal --thing-name "$THING" --principal "$p"
    aws iot update-certificate --certificate-id "${p##*/}" --new-status INACTIVE
    echo "  deactivated old certificate ${p##*/}"
  fi
done
echo "  attached to $THING and $IOT_POLICY"

if [ ! -s "$CA" ]; then
  curl -fsSL https://www.amazontrust.com/repository/AmazonRootCA1.pem -o "$CA"
fi
grep -q "BEGIN CERTIFICATE" "$CA"
echo "  Amazon Root CA 1 saved"

# ---------------------------------------------------------------- 3. IoT rule → DynamoDB

step "IoT rule $RULE → $TABLE"
if [ "$(aws logs describe-log-groups --log-group-name-prefix "$LOG_GROUP" \
          --query 'logGroups[0].logGroupName' --output text)" != "$LOG_GROUP" ]; then
  aws logs create-log-group --log-group-name "$LOG_GROUP"
fi
aws logs put-retention-policy --log-group-name "$LOG_GROUP" --retention-in-days 14
RULE_ROLE_ARN="$(aws iam get-role --role-name "$RULE_ROLE" --query Role.Arn --output text)"
# topic(2) is the station ID in irrigation/<id>/telemetry; timestamp() is the time AWS received it (ms)
cat > "$WORK/rule.json" <<EOF
{
  "sql": "SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'",
  "awsIotSqlVersion": "2016-03-23",
  "ruleDisabled": false,
  "actions": [{"dynamoDBv2": {"roleArn": "$RULE_ROLE_ARN", "putItem": {"tableName": "$TABLE"}}}],
  "errorAction": {"cloudwatchLogs": {"roleArn": "$RULE_ROLE_ARN", "logGroupName": "$LOG_GROUP"}}
}
EOF
if have aws iot get-topic-rule --rule-name "$RULE"; then
  aws iot replace-topic-rule --rule-name "$RULE" --topic-rule-payload "file://$WORK/rule.json"
  echo "  already exists, updated"
else
  aws iot create-topic-rule --rule-name "$RULE" --topic-rule-payload "file://$WORK/rule.json"
  echo "  created; errors go to the CloudWatch log group $LOG_GROUP"
fi

# ---------------------------------------------------------------- 4. endpoint → secrets.h and .env

step "Gateway secrets and cloud/.env"
ENDPOINT="$(aws iot describe-endpoint --endpoint-type iot:Data-ATS --query endpointAddress --output text)"
echo "  IoT endpoint: $ENDPOINT"
node "$HERE/fill-secrets.js" "$ROOT/gateway/secrets.h" "$ROOT/gateway/secrets.example.h" \
  "$ENDPOINT" "$CA" "$CRT" "$KEY"
node -e '
  const fs = require("fs");
  const [file, key, value] = process.argv.slice(1);
  let text = fs.readFileSync(file, "utf8");
  const line = new RegExp("^" + key + "=.*$", "m");
  text = line.test(text) ? text.replace(line, () => key + "=" + value)
                         : text.replace(/\n*$/, "\n") + key + "=" + value + "\n";
  fs.writeFileSync(file, text);
' "$ENV_FILE" IOT_ENDPOINT "$ENDPOINT"
echo "  IOT_ENDPOINT saved in cloud/.env"

# ---------------------------------------------------------------- 5. Lambda + API Gateway

if [ "$DEPLOY" = 1 ]; then
  step "Website: Lambda + API Gateway (cloud/deploy.sh --create)"
  "$ROOT/cloud/deploy.sh" --create
fi

# ---------------------------------------------------------------- 6. checks

step "Check: a test reading goes IoT Core → rule → DynamoDB"
SENT_MS=$(( $(date +%s) * 1000 ))
aws iot-data publish --endpoint-url "https://$ENDPOINT" --topic "irrigation/PLANT-01/telemetry" \
  --cli-binary-format raw-in-base64-out \
  --payload '{"id":"PLANT-01","soil":42,"mode":"auto","pump":0,"led":0,"soilMin":35,"source":"setup-test"}'
STORED=0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  sleep 2
  TS="$(aws dynamodb query --table-name "$TABLE" --key-condition-expression "deviceId = :d" \
          --expression-attribute-values '{":d":{"S":"PLANT-01"}}' --no-scan-index-forward --limit 1 \
          --query 'Items[0].ts.N' --output text)"
  if [[ "$TS" =~ ^[0-9]+$ ]] && [ "$TS" -ge $(( SENT_MS - 60000 )) ]; then STORED=1; break; fi
done
if [ "$STORED" = 1 ]; then
  echo "  OK: the reading is in DynamoDB"
else
  echo "  NOT STORED after 20 s. See the rule's errors with:"
  echo "    aws logs tail $LOG_GROUP --since 10m"
fi

URL=""
if [ "$DEPLOY" = 1 ]; then
  step "Check: the website on API Gateway"
  URL="$(aws apigatewayv2 get-apis --query "Items[?Name=='$API_NAME'].ApiEndpoint | [0]" --output text)"
  CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "$URL/" || true)"
  if [ "$CODE" = 200 ]; then echo "  OK: home page answers"; else echo "  home page returned HTTP $CODE"; fi
  # Any answer from the login route (token, or bad username/password) means Lambda reached MongoDB Atlas
  LOGIN="$(curl -s --max-time 30 -X POST "$URL/api/auth" -H "Content-Type: application/json" \
             -d '{"username":"demo","password":"plants-are-cool"}' || true)"
  if grep -q -E '"token"|Bad username|Bad password' <<< "$LOGIN"; then
    echo "  OK: the API reaches MongoDB Atlas"
  else
    echo "  the login route failed: $LOGIN"
    echo "  Usually MongoDB Atlas is blocking Lambda: Atlas → Network Access → allow 0.0.0.0/0."
    echo "  Lambda's own log: aws logs tail /aws/lambda/irrigation-app --since 10m"
  fi
fi

echo
echo "Done."
[ -n "$URL" ] && echo "  Website:       $URL   (demo login: demo / plants-are-cool)"
echo "  IoT endpoint:  $ENDPOINT"
echo "  Certificates:  gateway/certs/  (git-ignored; keep a private backup, never commit or post them)"
echo "  gateway/secrets.h has the AWS part filled in; upload gateway/gateway.ino next."
echo "  To test the gateway before a station works, set FAKE_READINGS to 1 in gateway/config.h."
