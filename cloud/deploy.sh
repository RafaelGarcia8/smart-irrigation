#!/usr/bin/env bash
# deploy.sh: packages cloud/ and uploads it to the Lambda function "irrigation-app".
#
# First time only: create the Lambda function and the API Gateway in the AWS console
# (game plan, step 6). After that, every deploy is one command:
#
#   ./cloud/deploy.sh             build the zip and upload the code
#   ./cloud/deploy.sh --env       also copy the secrets from cloud/.env into Lambda's settings
#                                 (MONGODB_URI, JWT_SECRET, and IOT_ENDPOINT / ANTHROPIC_API_KEY if set)
#   ./cloud/deploy.sh --dry-run   only build the zip and list what's in it; nothing is uploaded
#
# Needs the AWS CLI signed in to Evan's account (aws configure, region us-east-1).
set -euo pipefail

FUNCTION="${LAMBDA_FUNCTION:-irrigation-app}"
REGION="${AWS_REGION:-us-east-1}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../build"
ZIP="$OUT/app.zip"

DRY_RUN=0
SYNC_ENV=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --env) SYNC_ENV=1 ;;
    *) echo "Unknown option: $arg (use --env or --dry-run)"; exit 1 ;;
  esac
done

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

# 2. Make sure the AWS CLI is signed in and the function exists
if ! aws sts get-caller-identity --region "$REGION" > /dev/null 2>&1; then
  echo "The AWS CLI isn't signed in. Run: aws configure   (your IAM user's access key, region $REGION)"
  exit 1
fi
if ! aws lambda get-function --function-name "$FUNCTION" --region "$REGION" > /dev/null 2>&1; then
  echo "Lambda function \"$FUNCTION\" doesn't exist yet in $REGION."
  echo "Create it once in the console: Node.js 22.x, handler lambda.handler, timeout 30 s (game plan step 6)."
  exit 1
fi

# 3. Optional: copy secrets from .env into the function's environment variables.
#    This REPLACES all of the function's environment variables with these.
if [ "$SYNC_ENV" = 1 ]; then
  TMP="$(mktemp)"
  chmod 600 "$TMP"
  node --env-file="$HERE/.env" -e '
    const keys = ["MONGODB_URI", "JWT_SECRET", "IOT_ENDPOINT", "ANTHROPIC_API_KEY"];
    const vars = {};
    for (const k of keys) if (process.env[k]) vars[k] = process.env[k];
    if (!vars.MONGODB_URI || !vars.JWT_SECRET) { console.error("cloud/.env needs MONGODB_URI and JWT_SECRET"); process.exit(1); }
    require("fs").writeFileSync(process.argv[1], JSON.stringify({ Variables: vars }));
    console.log("Setting environment variables: " + Object.keys(vars).join(", "));
  ' "$TMP"
  aws lambda update-function-configuration --function-name "$FUNCTION" --region "$REGION" \
    --environment "file://$TMP" > /dev/null
  rm -f "$TMP"
  aws lambda wait function-updated --function-name "$FUNCTION" --region "$REGION"
fi

# 4. Upload the code and wait until Lambda is running it
echo "Uploading to $FUNCTION ($REGION)..."
aws lambda update-function-code --function-name "$FUNCTION" --region "$REGION" \
  --zip-file "fileb://$ZIP" > /dev/null
aws lambda wait function-updated --function-name "$FUNCTION" --region "$REGION"
echo "Deployed. Open your API Gateway Invoke URL to check it."
