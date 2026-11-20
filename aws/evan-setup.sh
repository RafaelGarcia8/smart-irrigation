#!/usr/bin/env bash
# evan-setup.sh: the only AWS setup Evan does. About 2 minutes, from any computer with a browser.
#
#   1. Sign in to the AWS console.
#   2. Open CloudShell: the >_ icon in the top bar (nothing to install).
#   3. Actions → Upload file → choose evan-setup.sh.
#   4. Type:  bash evan-setup.sh   and press Enter. Answer the one question (or just press Enter).
#   5. Send Rafael the three lines in the box at the end, privately (a DM, not the group chat).
#
# What it creates. Only IAM things, because those are the one part Rafael's login can't create himself:
#   - IAM user "rafael" with a console password he must change at first sign-in.
#     Permissions: PowerUserAccess (every service except IAM, billing and account settings),
#     managing his own password, MFA and access keys, and handing the two roles below to Lambda and IoT.
#   - Role irrigation-lambda-role: what the website's Lambda function may do
#     (read the Readings table, publish commands to the stations, write logs).
#   - Role irrigation-rule-role: lets the IoT rule save readings into DynamoDB and log its errors.
#   - Optional: a $10/month budget that emails you if spending gets close.
#
# Rafael builds everything else (DynamoDB, IoT Core, Lambda, API Gateway) with his own login.
# All of it is named irrigation-… so it's easy to find. To remove his access later: IAM → Users → rafael → Delete.
#
# Accounts run by an organization (like a university's) may block console passwords for IAM users.
# Then the script gives Rafael an access key instead, which is all his setup script needs.
#
# Safe to run again: anything that already exists is kept.
#   bash evan-setup.sh --new-password   makes Rafael a new temporary password
#   bash evan-setup.sh --new-key        replaces Rafael's access key (only where passwords are blocked)
set -Eeuo pipefail
trap 'echo; echo "Stopped at line $LINENO. Send Rafael a screenshot of the lines above."' ERR
export AWS_PAGER=""

USER_NAME="rafael"
LAMBDA_ROLE="irrigation-lambda-role"
RULE_ROLE="irrigation-rule-role"
REGION="us-east-1"                  # where Rafael builds everything (N. Virginia)
TABLE="Readings"
LOG_GROUP="/irrigation/iot-errors"
BUDGET="irrigation-monthly"

NEW_PASSWORD=0
NEW_KEY=0
for arg in "$@"; do
  case "$arg" in
    --new-password) NEW_PASSWORD=1 ;;
    --new-key) NEW_KEY=1 ;;
    *) echo "Unknown option: $arg (use --new-password or --new-key)"; exit 1 ;;
  esac
done

have() { "$@" > /dev/null 2>&1; }
step() { printf '\n> %s\n' "$*"; }
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
echo "AWS account $ACCOUNT, signed in as $(aws sts get-caller-identity --query Arn --output text)"
read -r -p "Set up the irrigation project in this account? Press Enter to continue, Ctrl+C to stop. " _ || true

# ---------------------------------------------------------------- Rafael's IAM user

step "IAM user $USER_NAME"
if have aws iam get-user --user-name "$USER_NAME"; then
  echo "  already exists, keeping it"
else
  aws iam create-user --user-name "$USER_NAME" --tags Key=project,Value=smart-irrigation > /dev/null
  echo "  created"
fi
aws iam attach-user-policy --user-name "$USER_NAME" --policy-arn arn:aws:iam::aws:policy/PowerUserAccess
aws iam attach-user-policy --user-name "$USER_NAME" --policy-arn arn:aws:iam::aws:policy/IAMUserChangePassword

# PowerUserAccess has no IAM at all, so add: his own credentials, and passing the two project roles
cat > "$WORK/user.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "OwnCredentials",
      "Effect": "Allow",
      "Action": [
        "iam:GetUser", "iam:GetLoginProfile", "iam:ListAccessKeys", "iam:CreateAccessKey",
        "iam:UpdateAccessKey", "iam:DeleteAccessKey", "iam:GetAccessKeyLastUsed",
        "iam:ListMFADevices", "iam:CreateVirtualMFADevice", "iam:EnableMFADevice", "iam:ResyncMFADevice",
        "iam:ListSigningCertificates", "iam:ListSSHPublicKeys", "iam:ListServiceSpecificCredentials",
        "iam:ListUserTags", "iam:ListGroupsForUser", "iam:ListAttachedUserPolicies", "iam:ListUserPolicies"
      ],
      "Resource": ["arn:aws:iam::$ACCOUNT:user/\${aws:username}", "arn:aws:iam::$ACCOUNT:mfa/*"]
    },
    {
      "Sid": "ListMfaDevices",
      "Effect": "Allow",
      "Action": "iam:ListVirtualMFADevices",
      "Resource": "*"
    },
    {
      "Sid": "SeeProjectRoles",
      "Effect": "Allow",
      "Action": ["iam:GetRole", "iam:ListRolePolicies", "iam:GetRolePolicy", "iam:ListAttachedRolePolicies"],
      "Resource": "arn:aws:iam::$ACCOUNT:role/irrigation-*"
    },
    {
      "Sid": "PassProjectRolesToLambdaAndIoT",
      "Effect": "Allow",
      "Action": "iam:PassRole",
      "Resource": "arn:aws:iam::$ACCOUNT:role/irrigation-*",
      "Condition": {"StringEquals": {"iam:PassedToService": ["lambda.amazonaws.com", "iot.amazonaws.com"]}}
    }
  ]
}
EOF
aws iam put-user-policy --user-name "$USER_NAME" --policy-name irrigation-extra --policy-document "file://$WORK/user.json"
echo "  permissions: PowerUserAccess, change own password, own access keys and MFA, pass irrigation-* roles"

# Console password: 16 random letters and digits plus "-Ab3", so it meets any password policy.
# Some accounts (university / organization accounts) block console passwords for IAM users with a
# service control policy. Then Rafael gets an access key instead and opens the console with aws/console.sh.
PASSWORD="$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | cut -c1-16)-Ab3"
SHOW_PASSWORD=0
CONSOLE=1
if have aws iam get-login-profile --user-name "$USER_NAME"; then
  if [ "$NEW_PASSWORD" = 1 ]; then
    aws iam update-login-profile --user-name "$USER_NAME" --password "$PASSWORD" --password-reset-required
    SHOW_PASSWORD=1
    echo "  new temporary password set"
  else
    echo "  console password was set on an earlier run, keeping it"
  fi
elif aws iam create-login-profile --user-name "$USER_NAME" --password "$PASSWORD" \
       --password-reset-required > /dev/null 2> "$WORK/err"; then
  SHOW_PASSWORD=1
  echo "  console sign-in enabled with a temporary password"
elif grep -q "AccessDenied" "$WORK/err"; then
  CONSOLE=0
  echo "  this account doesn't allow console passwords for IAM users (an organization policy)."
  echo "  That's OK: Rafael gets an access key instead."
else
  cat "$WORK/err"
  exit 1
fi

# Without a console password Rafael can't make his own access key, so make it here
SHOW_KEY=0
KEY_BLOCKED=0
if [ "$CONSOLE" = 0 ]; then
  step "Access key for $USER_NAME (his login for the AWS CLI)"
  KEYS="$(aws iam list-access-keys --user-name "$USER_NAME" --query 'AccessKeyMetadata[].AccessKeyId' --output text)"
  if [ "$NEW_KEY" = 1 ]; then
    for k in $KEYS; do
      [ "$k" = "None" ] || aws iam delete-access-key --user-name "$USER_NAME" --access-key-id "$k"
    done
    KEYS=""
  fi
  if [ -n "$KEYS" ] && [ "$KEYS" != "None" ]; then
    echo "  he already has one from an earlier run, keeping it (for a new one: bash evan-setup.sh --new-key)"
  elif aws iam create-access-key --user-name "$USER_NAME" \
         --query 'AccessKey.[AccessKeyId,SecretAccessKey]' --output text > "$WORK/key" 2> "$WORK/err"; then
    read -r KEY_ID KEY_SECRET < "$WORK/key"
    SHOW_KEY=1
    echo "  created"
  else
    KEY_BLOCKED=1
    cat "$WORK/err"
    echo "  This account blocks access keys for IAM users too. The rest of the script still runs."
  fi
fi

# ---------------------------------------------------------------- the two service roles

# make_role <name> <trust policy file> <inline policy file>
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

step "Role $LAMBDA_ROLE (the website's Lambda function)"
cat > "$WORK/lambda-trust.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]
}
EOF
cat > "$WORK/lambda-policy.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadReadings",
      "Effect": "Allow",
      "Action": ["dynamodb:Query", "dynamodb:GetItem"],
      "Resource": "arn:aws:dynamodb:$REGION:$ACCOUNT:table/$TABLE"
    },
    {
      "Sid": "SendCommandsToStations",
      "Effect": "Allow",
      "Action": "iot:Publish",
      "Resource": "arn:aws:iot:$REGION:$ACCOUNT:topic/irrigation/*/command"
    },
    {
      "Sid": "FindIotEndpoint",
      "Effect": "Allow",
      "Action": "iot:DescribeEndpoint",
      "Resource": "*"
    }
  ]
}
EOF
make_role "$LAMBDA_ROLE" "$WORK/lambda-trust.json" "$WORK/lambda-policy.json"
aws iam attach-role-policy --role-name "$LAMBDA_ROLE" \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole

step "Role $RULE_ROLE (the IoT rule that saves readings)"
cat > "$WORK/rule-trust.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {"Service": "iot.amazonaws.com"},
    "Action": "sts:AssumeRole",
    "Condition": {"StringEquals": {"aws:SourceAccount": "$ACCOUNT"}}
  }]
}
EOF
cat > "$WORK/rule-policy.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "SaveReadings",
      "Effect": "Allow",
      "Action": "dynamodb:PutItem",
      "Resource": "arn:aws:dynamodb:$REGION:$ACCOUNT:table/$TABLE"
    },
    {
      "Sid": "LogRuleErrors",
      "Effect": "Allow",
      "Action": ["logs:CreateLogStream", "logs:DescribeLogStreams", "logs:PutLogEvents"],
      "Resource": [
        "arn:aws:logs:$REGION:$ACCOUNT:log-group:$LOG_GROUP",
        "arn:aws:logs:$REGION:$ACCOUNT:log-group:$LOG_GROUP:*"
      ]
    }
  ]
}
EOF
make_role "$RULE_ROLE" "$WORK/rule-trust.json" "$WORK/rule-policy.json"

# ---------------------------------------------------------------- optional spending alert

step "Spending alert (optional)"
EXISTING="$(aws budgets describe-budgets --account-id "$ACCOUNT" --query 'Budgets[].BudgetName' --output text 2>/dev/null || true)"
if [ -n "$EXISTING" ] && [ "$EXISTING" != "None" ]; then
  echo "  you already have a budget ($EXISTING), skipping"
else
  read -r -p "  Email for a \$10/month spending alert (press Enter to skip): " EMAIL || EMAIL=""
  if [ -z "$EMAIL" ]; then
    echo "  skipped"
  elif [[ ! "$EMAIL" =~ ^[^@[:space:]\"]+@[^@[:space:]\"]+\.[^@[:space:]\"]+$ ]]; then
    echo "  \"$EMAIL\" doesn't look like an email address, skipped (run the script again to add it)"
  else
    cat > "$WORK/budget.json" <<EOF
{"BudgetName": "$BUDGET", "BudgetType": "COST", "TimeUnit": "MONTHLY", "BudgetLimit": {"Amount": "10", "Unit": "USD"}}
EOF
    cat > "$WORK/alerts.json" <<EOF
[
  {"Notification": {"NotificationType": "ACTUAL", "ComparisonOperator": "GREATER_THAN", "Threshold": 50, "ThresholdType": "PERCENTAGE"},
   "Subscribers": [{"SubscriptionType": "EMAIL", "Address": "$EMAIL"}]},
  {"Notification": {"NotificationType": "FORECASTED", "ComparisonOperator": "GREATER_THAN", "Threshold": 100, "ThresholdType": "PERCENTAGE"},
   "Subscribers": [{"SubscriptionType": "EMAIL", "Address": "$EMAIL"}]}
]
EOF
    if aws budgets create-budget --account-id "$ACCOUNT" --budget "file://$WORK/budget.json" \
         --notifications-with-subscribers "file://$WORK/alerts.json" > /dev/null; then
      echo "  created: an email when spending passes \$5, or is on track to pass \$10, in a month"
    else
      echo "  couldn't create the budget (the rest is done); you can add one in Billing → Budgets"
    fi
  fi
fi

# ---------------------------------------------------------------- hand-off

echo
echo "Done. Rafael does the rest himself."
echo
if [ "$SHOW_PASSWORD" = 1 ]; then
  echo "=========== Send these 3 lines to Rafael privately (a DM, not the group chat) ==========="
  echo "Sign-in page:        https://$ACCOUNT.signin.aws.amazon.com/console"
  echo "Username:            $USER_NAME"
  echo "Temporary password:  $PASSWORD"
  echo "========================================================================================="
  echo "The password only works once: AWS makes him choose a new one when he signs in."
elif [ "$CONSOLE" = 1 ]; then
  echo "Rafael's sign-in page: https://$ACCOUNT.signin.aws.amazon.com/console  (username $USER_NAME)"
  echo "His password was set on an earlier run. If he needs a new one: bash evan-setup.sh --new-password"
fi
if [ "$SHOW_KEY" = 1 ]; then
  echo "=========== Send these 2 lines to Rafael privately (AirDrop or a DM, not the group chat) ==========="
  echo "Access key ID:      $KEY_ID"
  echo "Secret access key:  $KEY_SECRET"
  echo "===================================================================================================="
  echo "This key is his login, so treat it like a password. Delete the message once he has run aws configure."
  echo "To cancel it later: IAM → Users → rafael → Security credentials → Access keys."
elif [ "$CONSOLE" = 0 ] && [ "$KEY_BLOCKED" = 0 ]; then
  echo "Rafael already has his access key from an earlier run. For a new one: bash evan-setup.sh --new-key"
elif [ "$KEY_BLOCKED" = 1 ]; then
  echo "Rafael can't get his own login in this account (passwords and access keys are both blocked)."
  echo "Send him a screenshot of this screen."
fi
echo "You can delete this file now: rm evan-setup.sh"
