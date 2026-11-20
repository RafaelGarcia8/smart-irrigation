#!/usr/bin/env bash
# console.sh: opens the AWS console in your browser as Rafael, using the access key from `aws configure`.
#
# Evan's account belongs to an organization that doesn't allow console passwords for IAM users,
# so this is how Rafael gets to the console (MQTT test client, DynamoDB items, logs).
# It uses AWS's "custom identity broker" sign-in: temporary credentials → a one-time sign-in link.
# The console session lasts 12 hours; run this again after that.
#
#   ./aws/console.sh              console home (us-east-1)
#   ./aws/console.sh mqtt         IoT Core → MQTT test client
#   ./aws/console.sh readings     DynamoDB → Readings → items
#   ./aws/console.sh logs         CloudWatch → log groups
set -euo pipefail
export AWS_PAGER=""
REGION="${AWS_REGION:-us-east-1}"
CONSOLE="https://$REGION.console.aws.amazon.com"

case "${1:-home}" in
  home)     DEST="$CONSOLE/console/home?region=$REGION" ;;
  mqtt)     DEST="$CONSOLE/iot/home?region=$REGION#/test" ;;
  readings) DEST="$CONSOLE/dynamodbv2/home?region=$REGION#item-explorer?table=Readings" ;;
  logs)     DEST="$CONSOLE/cloudwatch/home?region=$REGION#logsV2:log-groups" ;;
  *) echo "Usage: ./aws/console.sh [home|mqtt|readings|logs]"; exit 1 ;;
esac

# Temporary credentials for a "federated user". AWS gives it only what both this policy and your
# IAM user allow, so "everything" here means exactly your own permissions, nothing more.
if ! CREDS="$(aws sts get-federation-token --name rafael-console --duration-seconds 43200 \
               --policy '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"*","Resource":"*"}]}' \
               --query Credentials --output json)"; then
  echo "Couldn't get temporary credentials (is aws configure set up with your access key?)."
  exit 1
fi

# Trade them for a sign-in link. The link is never printed: anyone holding it is signed in as you.
URL="$(printf '%s' "$CREDS" | node -e '
  const c = JSON.parse(require("fs").readFileSync(0, "utf8"));
  const session = JSON.stringify({ sessionId: c.AccessKeyId, sessionKey: c.SecretAccessKey, sessionToken: c.SessionToken });
  const base = "https://signin.aws.amazon.com/federation";
  fetch(base + "?Action=getSigninToken&Session=" + encodeURIComponent(session))
    .then(r => { if (!r.ok) throw new Error("AWS sign-in answered HTTP " + r.status); return r.json(); })
    .then(j => console.log(base + "?Action=login&Issuer=smart-irrigation" +
      "&Destination=" + encodeURIComponent(process.argv[1]) + "&SigninToken=" + j.SigninToken))
    .catch(e => { console.error("Could not get a sign-in link: " + e.message); process.exit(1); });
' "$DEST")"

open "$URL"
echo "Opened the AWS console in your browser, signed in as rafael-console for 12 hours."
