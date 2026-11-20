#!/usr/bin/env bash
# evan-aws.sh: builds the project's whole AWS side in Evan's account. Evan runs it in AWS CloudShell.
# Rafael has no access to the account; everything he needs comes back in one file with no secrets.
#
#   1. Rafael AirDrops you evan-aws.zip. It holds the website code, the website's database secrets and the
#      gateway's certificate request, so keep it out of group chats.
#   2. AWS console → CloudShell (the >_ icon in the top bar) → Actions → Upload file → evan-aws.zip
#   3. Run:   unzip -o evan-aws.zip -d irrigation && bash irrigation/evan-aws.sh
#      (another region: REGION=us-west-2 bash irrigation/evan-aws.sh)
#   4. Actions → Download file → type  for-rafael.json  → send it to Rafael (it has no secrets).
#
# When Rafael changes the website, he sends a new evan-aws.zip: repeat steps 2 and 3 (step 4 isn't needed).
# Safe to run again: anything that exists is kept and updated.
#
# Creates in us-east-2:
#   DynamoDB table Readings · IoT policy, Thing and certificate for the gateway (made from Rafael's request,
#   so the gateway's private key never leaves his laptop) · IoT rule irrigation_telemetry → Readings,
#   errors logged to /irrigation/iot-errors · roles irrigation-rule-role and irrigation-lambda-role ·
#   Lambda function irrigation-app · HTTP API irrigation-api (the website's public address)
# Then it tests the pipeline: a test reading goes IoT Core → rule → DynamoDB, and the website answers.
set -Eeuo pipefail
trap 'echo; echo "Stopped at line $LINENO. Send Rafael a screenshot of the lines above."' ERR
export AWS_PAGER=""
# Region: us-east-2, the only region Evan's university organization allows for DynamoDB, IoT and Lambda
# (us-east-1, us-west-1 and us-west-2 are blocked). Another one: REGION=… bash irrigation/evan-aws.sh
REGION="${REGION:-us-east-2}"
export AWS_REGION="$REGION" AWS_DEFAULT_REGION="$REGION"

HERE="$(cd "$(dirname "$0")" && pwd)"
APP_ZIP="$HERE/app.zip"
CSR="$HERE/gateway.csr"
ENV_JSON="$HERE/lambda-env.json"
OUT="$HOME/for-rafael.json"

TABLE="Readings"
THING="irrigation-gateway"            # also the gateway's MQTT client ID
IOT_POLICY="irrigation-gateway-policy"
RULE="irrigation_telemetry"
RULE_ROLE="irrigation-rule-role"
LAMBDA_ROLE="irrigation-lambda-role"
LOG_GROUP="/irrigation/iot-errors"
FUNCTION="irrigation-app"
API_NAME="irrigation-api"
BUDGET="irrigation-monthly"

have() { "$@" > /dev/null 2>&1; }
step() { printf '\n> %s\n' "$*"; }
json() { python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print($2)" "$1"; }   # json <file> <expr on d>
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

for f in "$APP_ZIP" "$CSR" "$ENV_JSON"; do
  if [ ! -f "$f" ]; then
    echo "$(basename "$f") is missing. Upload Rafael's evan-aws.zip and run:"
    echo "  unzip -o evan-aws.zip -d irrigation && bash irrigation/evan-aws.sh"
    exit 1
  fi
done

ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
echo "AWS account $ACCOUNT (region $AWS_REGION), signed in as $(aws sts get-caller-identity --query Arn --output text)"

# University and sandbox accounts often block whole services or regions. Check before creating anything.
step "Checking what this account allows in $AWS_REGION"
BLOCKED=""
for c in "dynamodb list-tables --max-items 1" "iot list-things --max-items 1" "lambda list-functions --max-items 1" \
         "apigatewayv2 get-apis" "logs describe-log-groups --max-items 1"; do
  name="${c%% *}"
  # shellcheck disable=SC2086
  if aws $c > /dev/null 2> "$WORK/err" || ! grep -q -E "AccessDenied|not authorized|explicit deny" "$WORK/err"; then
    printf '  %-13s ok\n' "$name"
  else
    printf '  %-13s BLOCKED\n' "$name"
    BLOCKED="$BLOCKED $name"
  fi
done
if [ -n "$BLOCKED" ]; then
  echo
  echo "This account's organization blocks:$BLOCKED in $AWS_REGION. Nothing was created."
  echo "Try another region, for example:  REGION=us-west-2 bash irrigation/evan-aws.sh"
  echo "and send Rafael a screenshot of this."
  exit 1
fi

read -r -p "Set up or update the irrigation project in this account? Enter to continue, Ctrl+C to stop. " _ || true

# ---------------------------------------------------------------- roles

# make_role <name> <trust policy file> <permissions policy file>
make_role() {
  if have aws iam get-role --role-name "$1"; then
    aws iam update-assume-role-policy --role-name "$1" --policy-document "file://$2"
    echo "  already exists, permissions refreshed"
  else
    aws iam create-role --role-name "$1" --assume-role-policy-document "file://$2" \
      --tags Key=project,Value=smart-irrigation > /dev/null
    echo "  created"
  fi
  aws iam put-role-policy --role-name "$1" --policy-name "$1-policy" --policy-document "file://$3"
}

step "Role $RULE_ROLE (lets the IoT rule save readings and log errors)"
cat > "$WORK/rule-trust.json" <<EOF
{"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "iot.amazonaws.com"},
  "Action": "sts:AssumeRole", "Condition": {"StringEquals": {"aws:SourceAccount": "$ACCOUNT"}}}]}
EOF
cat > "$WORK/rule-policy.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {"Effect": "Allow", "Action": "dynamodb:PutItem", "Resource": "arn:aws:dynamodb:$AWS_REGION:$ACCOUNT:table/$TABLE"},
    {"Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:DescribeLogStreams", "logs:PutLogEvents"],
     "Resource": ["arn:aws:logs:$AWS_REGION:$ACCOUNT:log-group:$LOG_GROUP", "arn:aws:logs:$AWS_REGION:$ACCOUNT:log-group:$LOG_GROUP:*"]}
  ]
}
EOF
make_role "$RULE_ROLE" "$WORK/rule-trust.json" "$WORK/rule-policy.json"

step "Role $LAMBDA_ROLE (what the website may do: read readings, send commands, write logs)"
cat > "$WORK/lambda-trust.json" <<EOF
{"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]}
EOF
cat > "$WORK/lambda-policy.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {"Effect": "Allow", "Action": ["dynamodb:Query", "dynamodb:GetItem"], "Resource": "arn:aws:dynamodb:$AWS_REGION:$ACCOUNT:table/$TABLE"},
    {"Effect": "Allow", "Action": "iot:Publish", "Resource": "arn:aws:iot:$AWS_REGION:$ACCOUNT:topic/irrigation/*/command"},
    {"Effect": "Allow", "Action": "iot:DescribeEndpoint", "Resource": "*"}
  ]
}
EOF
make_role "$LAMBDA_ROLE" "$WORK/lambda-trust.json" "$WORK/lambda-policy.json"
aws iam attach-role-policy --role-name "$LAMBDA_ROLE" \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole

# The IAM user from the earlier plan (Rafael signing in himself) isn't needed any more
if have aws iam get-user --user-name rafael; then
  step "IAM user rafael (from the earlier plan; not needed now)"
  read -r -p "  Delete it, so Rafael has no access to this account? [Y/n] " ANSWER || ANSWER=""
  if [[ "$ANSWER" =~ ^[Nn] ]]; then
    echo "  kept"
  else
    for k in $(aws iam list-access-keys --user-name rafael --query 'AccessKeyMetadata[].AccessKeyId' --output text); do
      [ "$k" = "None" ] || aws iam delete-access-key --user-name rafael --access-key-id "$k"
    done
    for a in $(aws iam list-attached-user-policies --user-name rafael --query 'AttachedPolicies[].PolicyArn' --output text); do
      [ "$a" = "None" ] || aws iam detach-user-policy --user-name rafael --policy-arn "$a"
    done
    for p in $(aws iam list-user-policies --user-name rafael --query 'PolicyNames' --output text); do
      [ "$p" = "None" ] || aws iam delete-user-policy --user-name rafael --policy-name "$p"
    done
    aws iam delete-login-profile --user-name rafael > /dev/null 2>&1 || true
    aws iam delete-user --user-name rafael
    echo "  deleted"
  fi
fi

# ---------------------------------------------------------------- DynamoDB

step "DynamoDB table $TABLE"
if have aws dynamodb describe-table --table-name "$TABLE"; then
  echo "  already exists"
else
  KEYS=(--attribute-definitions AttributeName=deviceId,AttributeType=S AttributeName=ts,AttributeType=N
        --key-schema AttributeName=deviceId,KeyType=HASH AttributeName=ts,KeyType=RANGE)
  # First choice: 5 read + 5 write units, inside the always-free tier (2 stations every 5 s ≈ 0.4 writes/s).
  # Some organizations block provisioned tables; then use on-demand billing (well under $1 a month here).
  if aws dynamodb create-table --table-name "$TABLE" "${KEYS[@]}" --billing-mode PROVISIONED \
       --provisioned-throughput ReadCapacityUnits=5,WriteCapacityUnits=5 > /dev/null 2> "$WORK/err"; then
    echo "  created (partition key deviceId, sort key ts; provisioned, free tier)"
  elif grep -q -E "AccessDenied|explicit deny" "$WORK/err" && \
       aws dynamodb create-table --table-name "$TABLE" "${KEYS[@]}" --billing-mode PAY_PER_REQUEST \
         > /dev/null 2> "$WORK/err2"; then
    echo "  created (partition key deviceId, sort key ts; on-demand billing, since provisioned tables are blocked)"
  else
    cat "$WORK/err" "$WORK/err2" 2> /dev/null || true
    echo
    echo "  This account's organization blocks creating DynamoDB tables in $AWS_REGION."
    echo "  Try another region, for example:  REGION=us-west-2 bash irrigation/evan-aws.sh"
    exit 1
  fi
  aws dynamodb wait table-exists --table-name "$TABLE"
fi

# ---------------------------------------------------------------- IoT policy, Thing, certificate

step "IoT policy $IOT_POLICY"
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
  for v in $(aws iot list-policy-versions --policy-name "$IOT_POLICY" \
               --query 'policyVersions[?!isDefaultVersion].versionId' --output text); do
    [ "$v" = "None" ] || aws iot delete-policy-version --policy-name "$IOT_POLICY" --policy-version-id "$v"
  done
  aws iot create-policy-version --policy-name "$IOT_POLICY" \
    --policy-document "file://$WORK/iot-policy.json" --set-as-default > /dev/null
  echo "  already exists, updated"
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

step "Gateway certificate (from Rafael's request; the private key stays on his laptop)"
pubkey_hash() { openssl pkey -pubin -outform DER 2> /dev/null | openssl dgst -sha256 | awk '{print $NF}'; }
WANT="$(openssl req -in "$CSR" -noout -pubkey | pubkey_hash)"
CERT_ARN=""
for p in $(aws iot list-thing-principals --thing-name "$THING" --query 'principals' --output text); do
  [ "$p" = "None" ] && continue
  aws iot describe-certificate --certificate-id "${p##*/}" \
    --query certificateDescription.certificatePem --output text > "$WORK/old.pem"
  if [ "$(openssl x509 -in "$WORK/old.pem" -noout -pubkey | pubkey_hash)" = "$WANT" ]; then
    CERT_ARN="$p"
  fi
done
if [ -n "$CERT_ARN" ]; then
  echo "  already made for this request, keeping it"
else
  aws iot create-certificate-from-csr --certificate-signing-request "file://$CSR" --set-as-active \
    --output json > "$WORK/cert.json"
  CERT_ARN="$(json "$WORK/cert.json" 'd["certificateArn"]')"
  echo "  created certificate ${CERT_ARN##*/}"
fi
aws iot attach-policy --policy-name "$IOT_POLICY" --target "$CERT_ARN"
aws iot attach-thing-principal --thing-name "$THING" --principal "$CERT_ARN"
for p in $(aws iot list-thing-principals --thing-name "$THING" --query 'principals' --output text); do
  if [ "$p" != "None" ] && [ "$p" != "$CERT_ARN" ]; then   # an older certificate: switch it off
    aws iot detach-thing-principal --thing-name "$THING" --principal "$p"
    aws iot update-certificate --certificate-id "${p##*/}" --new-status INACTIVE
    echo "  deactivated old certificate ${p##*/}"
  fi
done
aws iot describe-certificate --certificate-id "${CERT_ARN##*/}" \
  --query certificateDescription.certificatePem --output text > "$WORK/cert.pem"
echo "  attached to $THING and $IOT_POLICY"

# ---------------------------------------------------------------- IoT rule → DynamoDB

step "IoT rule $RULE → $TABLE"
if [ "$(aws logs describe-log-groups --log-group-name-prefix "$LOG_GROUP" \
          --query 'logGroups[0].logGroupName' --output text)" != "$LOG_GROUP" ]; then
  aws logs create-log-group --log-group-name "$LOG_GROUP"
fi
aws logs put-retention-policy --log-group-name "$LOG_GROUP" --retention-in-days 14
RULE_ROLE_ARN="arn:aws:iam::$ACCOUNT:role/$RULE_ROLE"
cat > "$WORK/rule.json" <<EOF
{
  "sql": "SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'",
  "awsIotSqlVersion": "2016-03-23",
  "ruleDisabled": false,
  "actions": [{"dynamoDBv2": {"roleArn": "$RULE_ROLE_ARN", "putItem": {"tableName": "$TABLE"}}}],
  "errorAction": {"cloudwatchLogs": {"roleArn": "$RULE_ROLE_ARN", "logGroupName": "$LOG_GROUP"}}
}
EOF
# A role made a moment ago can take a few seconds before IoT may use it
for try in 1 2 3 4 5 6; do
  if have aws iot get-topic-rule --rule-name "$RULE"; then VERB=replace-topic-rule; else VERB=create-topic-rule; fi
  if aws iot "$VERB" --rule-name "$RULE" --topic-rule-payload "file://$WORK/rule.json" 2> "$WORK/err"; then break; fi
  if [ "$try" -lt 6 ] && grep -q -i "role" "$WORK/err"; then echo "  waiting for the role to be ready..."; sleep 10
  else cat "$WORK/err"; exit 1; fi
done
echo "  ready; errors go to the CloudWatch log group $LOG_GROUP"

ENDPOINT="$(aws iot describe-endpoint --endpoint-type iot:Data-ATS --query endpointAddress --output text)"

# ---------------------------------------------------------------- website: Lambda + API Gateway

step "Lambda function $FUNCTION (the website and API)"
python3 - "$ENV_JSON" "$WORK/env.json" "$ENDPOINT" <<'PY'
import json, sys
env = json.load(open(sys.argv[1]))
env.setdefault("Variables", {})["IOT_ENDPOINT"] = sys.argv[3]
json.dump(env, open(sys.argv[2], "w"))
PY
if have aws lambda get-function --function-name "$FUNCTION"; then
  aws lambda update-function-configuration --function-name "$FUNCTION" --environment "file://$WORK/env.json" > /dev/null
  aws lambda wait function-updated-v2 --function-name "$FUNCTION"
  aws lambda update-function-code --function-name "$FUNCTION" --zip-file "fileb://$APP_ZIP" > /dev/null
  aws lambda wait function-updated-v2 --function-name "$FUNCTION"
  echo "  updated with Rafael's latest code"
else
  for try in 1 2 3 4 5 6; do
    if aws lambda create-function --function-name "$FUNCTION" --runtime nodejs22.x --handler lambda.handler \
         --role "arn:aws:iam::$ACCOUNT:role/$LAMBDA_ROLE" --timeout 30 --memory-size 512 \
         --zip-file "fileb://$APP_ZIP" --environment "file://$WORK/env.json" \
         > /dev/null 2> "$WORK/err"; then
      break
    fi
    if [ "$try" -lt 6 ] && grep -q "cannot be assumed" "$WORK/err"; then echo "  waiting for the role to be ready..."; sleep 10
    else cat "$WORK/err"; exit 1; fi
  done
  aws lambda wait function-active-v2 --function-name "$FUNCTION"
  echo "  created: Node.js 22, 512 MB, 30 s timeout"
fi

step "HTTP API $API_NAME (the website's address)"
API_ID="$(aws apigatewayv2 get-apis --query "Items[?Name=='$API_NAME'].ApiId | [0]" --output text)"
if [ -z "$API_ID" ] || [ "$API_ID" = "None" ]; then
  FUNCTION_ARN="$(aws lambda get-function --function-name "$FUNCTION" --query Configuration.FunctionArn --output text)"
  # "Quick create": a $default route that sends every request to the function, auto-deployed
  API_ID="$(aws apigatewayv2 create-api --name "$API_NAME" --protocol-type HTTP --target "$FUNCTION_ARN" \
              --query ApiId --output text)"
  echo "  created"
else
  echo "  already exists"
fi
if ! aws lambda get-policy --function-name "$FUNCTION" --query Policy --output text 2> /dev/null | grep -q "$API_NAME-invoke"; then
  aws lambda add-permission --function-name "$FUNCTION" --statement-id "$API_NAME-invoke" \
    --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
    --source-arn "arn:aws:execute-api:$AWS_REGION:$ACCOUNT:$API_ID/*" > /dev/null
fi
URL="$(aws apigatewayv2 get-api --api-id "$API_ID" --query ApiEndpoint --output text)"
echo "  $URL"

# ---------------------------------------------------------------- optional spending alert

EXISTING="$(aws budgets describe-budgets --account-id "$ACCOUNT" --query 'Budgets[].BudgetName' --output text 2> /dev/null || true)"
if [ -z "$EXISTING" ] || [ "$EXISTING" = "None" ]; then
  step "Spending alert (optional)"
  read -r -p "  Email for a \$10/month spending alert (press Enter to skip): " EMAIL || EMAIL=""
  if [[ "$EMAIL" =~ ^[^@[:space:]\"]+@[^@[:space:]\"]+\.[^@[:space:]\"]+$ ]]; then
    cat > "$WORK/budget.json" <<EOF
{"BudgetName": "$BUDGET", "BudgetType": "COST", "TimeUnit": "MONTHLY", "BudgetLimit": {"Amount": "10", "Unit": "USD"}}
EOF
    cat > "$WORK/alerts.json" <<EOF
[{"Notification": {"NotificationType": "ACTUAL", "ComparisonOperator": "GREATER_THAN", "Threshold": 50, "ThresholdType": "PERCENTAGE"},
  "Subscribers": [{"SubscriptionType": "EMAIL", "Address": "$EMAIL"}]},
 {"Notification": {"NotificationType": "FORECASTED", "ComparisonOperator": "GREATER_THAN", "Threshold": 100, "ThresholdType": "PERCENTAGE"},
  "Subscribers": [{"SubscriptionType": "EMAIL", "Address": "$EMAIL"}]}]
EOF
    if aws budgets create-budget --account-id "$ACCOUNT" --budget "file://$WORK/budget.json" \
         --notifications-with-subscribers "file://$WORK/alerts.json" > /dev/null 2>&1; then
      echo "  created: an email when spending passes \$5, or is on track to pass \$10, in a month"
    else
      echo "  couldn't create it (this account may not allow budgets); skipped"
    fi
  else
    echo "  skipped"
  fi
fi

# ---------------------------------------------------------------- checks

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
if [ "$STORED" = 1 ]; then echo "  OK: the reading is in DynamoDB"
else echo "  NOT STORED after 20 s. The rule's errors: aws logs tail $LOG_GROUP --since 10m"; fi

step "Check: the website"
CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "$URL/" || true)"
if [ "$CODE" = 200 ]; then echo "  OK: home page answers"; else echo "  home page returned HTTP $CODE"; fi
LOGIN="$(curl -s --max-time 30 -X POST "$URL/api/auth" -H "Content-Type: application/json" \
           -d '{"username":"demo","password":"plants-are-cool"}' || true)"
if grep -q -E '"token"|Bad username|Bad password' <<< "$LOGIN"; then
  echo "  OK: the website reaches its database (MongoDB Atlas)"
else
  echo "  the login route failed: $LOGIN"
  echo "  Tell Rafael: MongoDB Atlas is probably blocking AWS (Atlas → Network Access → allow 0.0.0.0/0)."
  echo "  The website's log: aws logs tail /aws/lambda/$FUNCTION --since 10m"
fi

# ---------------------------------------------------------------- hand-off

python3 - "$OUT" "$ENDPOINT" "$URL" "${CERT_ARN##*/}" "$WORK/cert.pem" <<'PY'
import json, sys
out, endpoint, url, cert_id, pem = sys.argv[1:]
json.dump({"endpoint": endpoint, "website": url, "certificateId": cert_id,
           "certificatePem": open(pem).read()}, open(out, "w"), indent=2)
PY
rm -f "$ENV_JSON" "$HOME/evan-aws.zip"     # the database secrets aren't needed here any more

echo
echo "Done."
echo "  Website: $URL   (demo login: demo / plants-are-cool)"
echo
echo "  Last step: Actions → Download file → type  for-rafael.json  → send it to Rafael."
echo "  It has no secrets: the IoT endpoint, the website address and the gateway's certificate."
echo
echo "  To see the data: IoT Core → MQTT test client → subscribe to  irrigation/#"
echo "                   DynamoDB → Tables → Readings → Explore table items"
