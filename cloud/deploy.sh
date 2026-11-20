#!/usr/bin/env bash
# deploy.sh: packages cloud/ and uploads it to the Lambda function "irrigation-app".
#
#   ./cloud/deploy.sh --create    first time: create the Lambda function and the API Gateway
#                                 HTTP API (its public HTTPS address), with the secrets from cloud/.env.
#                                 Safe to repeat: anything that exists is updated instead.
#   ./cloud/deploy.sh             build the zip and upload the code
#   ./cloud/deploy.sh --env       also copy the secrets from cloud/.env into Lambda's settings
#                                 (MONGODB_URI, JWT_SECRET, and IOT_ENDPOINT / ANTHROPIC_API_KEY if set)
#   ./cloud/deploy.sh --dry-run   only build the zip and list what's in it; nothing is uploaded
#
# Needs the AWS CLI signed in to the AWS account (region us-east-1) and the role irrigation-lambda-role.
# Rafael has no access to Evan's account, so there Evan deploys with aws/evan-aws.sh instead;
# aws/make-evan-bundle.sh uses --dry-run from this script to build the code zip.
set -euo pipefail
export AWS_PAGER=""

FUNCTION="${LAMBDA_FUNCTION:-irrigation-app}"
REGION="${AWS_REGION:-us-east-1}"
ROLE="${LAMBDA_ROLE:-irrigation-lambda-role}"
API_NAME="${API_NAME:-irrigation-api}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../build"
ZIP="$OUT/app.zip"

DRY_RUN=0
SYNC_ENV=0
CREATE=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --env) SYNC_ENV=1 ;;
    --create) CREATE=1; SYNC_ENV=1 ;;
    *) echo "Unknown option: $arg (use --create, --env or --dry-run)"; exit 1 ;;
  esac
done

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# 1. Build the zip: app code + public/ + node_modules, never .env or test files
mkdir -p "$OUT"
rm -f "$ZIP"
cd "$HERE"
if [ ! -d node_modules ]; then
  echo "Installing packages first (npm install)..."
  npm install --omit=dev --silent
fi
zip -r -q "$ZIP" . -x ".env" ".env.example" "requests.http" "deploy.sh" "*.DS_Store"
if unzip -l "$ZIP" | grep -q -E '(^|[[:space:]])\.env$'; then
  echo "Stopping: .env ended up in the zip."; exit 1
fi
echo "Built $(cd "$OUT" && pwd)/app.zip ($(du -h "$ZIP" | cut -f1))"

if [ "$DRY_RUN" = 1 ]; then
  unzip -l "$ZIP" | grep -v node_modules/ | sed -n '1,40p'
  echo "(dry run: nothing uploaded)"
  exit 0
fi

# 2. Make sure the AWS CLI is signed in
if ! aws sts get-caller-identity --region "$REGION" > /dev/null 2>&1; then
  echo "The AWS CLI isn't signed in. Run: aws configure   (your IAM user's access key, region $REGION)"
  exit 1
fi

# Writes the secrets from cloud/.env as Lambda's {"Variables": {...}} into the file $1
env_json() {
  if [ ! -f "$HERE/.env" ]; then echo "cloud/.env is missing (copy .env.example and fill it in)"; exit 1; fi
  node --env-file="$HERE/.env" -e '
    const keys = ["MONGODB_URI", "JWT_SECRET", "IOT_ENDPOINT", "ANTHROPIC_API_KEY"];
    const vars = {};
    for (const k of keys) if (process.env[k]) vars[k] = process.env[k];
    if (!vars.MONGODB_URI || !vars.JWT_SECRET) { console.error("cloud/.env needs MONGODB_URI and JWT_SECRET"); process.exit(1); }
    require("fs").writeFileSync(process.argv[1], JSON.stringify({ Variables: vars }), { mode: 0o600 });
    console.log("Environment variables: " + Object.keys(vars).join(", "));
  ' "$1"
}

# 3. Create the function the first time (--create), otherwise update it
if aws lambda get-function --function-name "$FUNCTION" --region "$REGION" > /dev/null 2>&1; then
  # This REPLACES all of the function's environment variables with the ones from .env
  if [ "$SYNC_ENV" = 1 ]; then
    env_json "$TMP/env.json"
    aws lambda update-function-configuration --function-name "$FUNCTION" --region "$REGION" \
      --environment "file://$TMP/env.json" > /dev/null
    aws lambda wait function-updated-v2 --function-name "$FUNCTION" --region "$REGION"
  fi
  echo "Uploading to $FUNCTION ($REGION)..."
  aws lambda update-function-code --function-name "$FUNCTION" --region "$REGION" \
    --zip-file "fileb://$ZIP" > /dev/null
  aws lambda wait function-updated-v2 --function-name "$FUNCTION" --region "$REGION"
  echo "Deployed."
elif [ "$CREATE" = 1 ]; then
  if ! ROLE_ARN="$(aws iam get-role --role-name "$ROLE" --query Role.Arn --output text 2>/dev/null)"; then
    echo "Role $ROLE doesn't exist yet (aws/evan-aws.sh creates it)."
    exit 1
  fi
  env_json "$TMP/env.json"
  echo "Creating Lambda function $FUNCTION ($REGION): Node.js 22, handler lambda.handler, 30 s timeout..."
  for try in 1 2 3 4 5 6; do
    if aws lambda create-function --function-name "$FUNCTION" --region "$REGION" \
         --runtime nodejs22.x --handler lambda.handler --role "$ROLE_ARN" \
         --timeout 30 --memory-size 512 --zip-file "fileb://$ZIP" \
         --environment "file://$TMP/env.json" --tags project=smart-irrigation \
         > /dev/null 2> "$TMP/err"; then
      break
    fi
    # A role that was just created can take a few seconds before Lambda may use it
    if grep -q "cannot be assumed" "$TMP/err" && [ "$try" -lt 6 ]; then
      echo "  waiting for the role to be ready..."
      sleep 10
    else
      cat "$TMP/err"; exit 1
    fi
  done
  aws lambda wait function-active-v2 --function-name "$FUNCTION" --region "$REGION"
  echo "Created."
else
  echo "Lambda function \"$FUNCTION\" doesn't exist yet in $REGION."
  echo "Create it with: ./cloud/deploy.sh --create   (in Evan's account, aws/evan-aws.sh does it)"
  exit 1
fi

# 4. API Gateway: an HTTP API whose catch-all route sends every request to the function
API_ID="$(aws apigatewayv2 get-apis --region "$REGION" \
            --query "Items[?Name=='$API_NAME'].ApiId | [0]" --output text)"
if [ "$CREATE" = 1 ]; then
  if [ -z "$API_ID" ] || [ "$API_ID" = "None" ]; then
    FUNCTION_ARN="$(aws lambda get-function --function-name "$FUNCTION" --region "$REGION" \
                      --query Configuration.FunctionArn --output text)"
    # "Quick create": one API with a $default route, a Lambda integration and an auto-deployed stage
    API_ID="$(aws apigatewayv2 create-api --region "$REGION" --name "$API_NAME" --protocol-type HTTP \
                --target "$FUNCTION_ARN" --tags project=smart-irrigation --query ApiId --output text)"
    echo "Created HTTP API $API_NAME"
  fi
  # Allow API Gateway to call the function (the console does this for you; the CLI doesn't)
  if ! aws lambda get-policy --function-name "$FUNCTION" --region "$REGION" \
         --query Policy --output text 2>/dev/null | grep -q "$API_NAME-invoke"; then
    ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
    aws lambda add-permission --function-name "$FUNCTION" --region "$REGION" \
      --statement-id "$API_NAME-invoke" --action lambda:InvokeFunction \
      --principal apigateway.amazonaws.com \
      --source-arn "arn:aws:execute-api:$REGION:$ACCOUNT:$API_ID/*" > /dev/null
  fi
fi
if [ -n "$API_ID" ] && [ "$API_ID" != "None" ]; then
  echo "Website: $(aws apigatewayv2 get-api --api-id "$API_ID" --region "$REGION" --query ApiEndpoint --output text)"
fi
