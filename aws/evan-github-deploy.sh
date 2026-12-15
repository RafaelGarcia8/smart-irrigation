#!/usr/bin/env bash
# evan-github-deploy.sh: lets GitHub Actions upload new website code to the Lambda function.
# Evan runs it once in AWS CloudShell (instructions: docs/evan-deploy-setup.md). Safe to run again.
#
# It creates, only if they're missing:
#   1. GitHub's sign-in provider (OIDC, token.actions.githubusercontent.com), so AWS can check
#      that a request really comes from a GitHub Actions run
#   2. the role github-deploy-irrigation, which only the main branch of RafaelGarcia8/smart-irrigation
#      can use, and which can only upload new code to the one function irrigation-app
# No passwords or access keys are created. At the end it prints the role's ARN: send it to Rafael.
set -uo pipefail
export AWS_PAGER=""

REPO="RafaelGarcia8/smart-irrigation"
# The subject GitHub puts in its sign-in token for this repo. The repo uses GitHub's "immutable"
# subject, which includes the owner and repo ID numbers (see: gh api
# repos/RafaelGarcia8/smart-irrigation/actions/oidc/customization/sub).
SUBJECT_REPO="RafaelGarcia8@185430885/smart-irrigation@1464620253"
BRANCH="main"
FUNCTION="irrigation-app"
REGION="${REGION:-us-east-2}"
ROLE="github-deploy-irrigation"
POLICY_NAME="deploy-irrigation-app-code"
OIDC_HOST="token.actions.githubusercontent.com"
AUDIENCE="sts.amazonaws.com"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
ERR="$WORK/err"

# Explains a failed step in plain English, then stops. $1 = what the step was doing.
fail() {
  echo
  if grep -q -i "service control policy" "$ERR"; then
    echo "STOPPED while $1:"
    echo "  your university's AWS rules (a service control policy) don't allow this step."
    echo "  Nothing was broken and the website still works. Send Rafael a screenshot of this"
    echo "  message. Updates can keep going the old way (Rafael sends you a bundle)."
  elif grep -q -E "AccessDenied|not authorized|UnauthorizedOperation" "$ERR"; then
    echo "STOPPED while $1:"
    echo "  this AWS login isn't allowed to do this step. Are you signed in with your usual"
    echo "  account (the one that ran evan-aws.sh)? If so, send Rafael a screenshot of this message."
  else
    echo "STOPPED while $1. AWS said:"
    sed 's/^/  /' "$ERR" | head -n 6
    echo "  Send Rafael a screenshot of this message."
  fi
  exit 1
}

# Runs one AWS command quietly; on failure explains it and stops. $1 = what it's doing.
step() {
  local what="$1"; shift
  "$@" > /dev/null 2> "$ERR" || fail "$what"
}

echo "GitHub auto-deploy setup for $REPO (branch $BRANCH) → Lambda function $FUNCTION ($REGION)"
echo

# 1. Who and where we are
ACCOUNT="$(aws sts get-caller-identity --query Account --output text 2> "$ERR")" || fail "checking your AWS login"
FUNCTION_ARN="arn:aws:lambda:$REGION:$ACCOUNT:function:$FUNCTION"
if ! aws lambda get-function --function-name "$FUNCTION" --region "$REGION" > /dev/null 2> "$ERR"; then
  if grep -q "ResourceNotFound" "$ERR"; then
    echo "STOPPED: there's no Lambda function \"$FUNCTION\" in $REGION."
    echo "  It's made by evan-aws.sh. Check that the region menu (top right) says Ohio / us-east-2."
    exit 1
  fi
  fail "looking up the Lambda function $FUNCTION"
fi
echo "  ok  Lambda function $FUNCTION found"

# 2. GitHub's sign-in provider (one per AWS account; reused if it's already there)
PROVIDER_ARN="arn:aws:iam::$ACCOUNT:oidc-provider/$OIDC_HOST"
if aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$PROVIDER_ARN" \
     --query ClientIDList --output text > "$WORK/audiences" 2> "$ERR"; then
  if ! grep -q -F -w "$AUDIENCE" "$WORK/audiences"; then
    step "allowing AWS sign-ins on the existing GitHub provider" \
      aws iam add-client-id-to-open-id-connect-provider \
        --open-id-connect-provider-arn "$PROVIDER_ARN" --client-id "$AUDIENCE"
  fi
  echo "  ok  GitHub sign-in provider (was already there)"
elif grep -q "NoSuchEntity" "$ERR"; then
  # AWS checks GitHub's certificate itself; the thumbprints are only there for older CLI versions
  step "adding GitHub's sign-in provider" \
    aws iam create-open-id-connect-provider --url "https://$OIDC_HOST" --client-id-list "$AUDIENCE" \
      --thumbprint-list 6938fd4d98bab03faadb97b34396831e3780aea1 1c58a3a8518e8759bf075b76b750d4f2df264fcd
  echo "  ok  GitHub sign-in provider added"
else
  fail "checking for GitHub's sign-in provider"
fi

# 3. The role: only GitHub Actions runs on the main branch of this one repo may use it
cat > "$WORK/trust.json" <<JSON
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Federated": "$PROVIDER_ARN" },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": {
        "$OIDC_HOST:aud": "$AUDIENCE",
        "$OIDC_HOST:sub": "repo:$SUBJECT_REPO:ref:refs/heads/$BRANCH"
      }
    }
  }]
}
JSON

# What the role may do: upload code to this one function and check on it. Nothing else.
cat > "$WORK/policy.json" <<JSON
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": ["lambda:UpdateFunctionCode", "lambda:GetFunction", "lambda:GetFunctionConfiguration"],
    "Resource": "$FUNCTION_ARN"
  }]
}
JSON

if aws iam get-role --role-name "$ROLE" > /dev/null 2> "$ERR"; then
  step "updating who may use the role $ROLE" \
    aws iam update-assume-role-policy --role-name "$ROLE" --policy-document "file://$WORK/trust.json"
  echo "  ok  role $ROLE (was already there, settings refreshed)"
elif grep -q "NoSuchEntity" "$ERR"; then
  step "creating the role $ROLE" \
    aws iam create-role --role-name "$ROLE" --assume-role-policy-document "file://$WORK/trust.json" \
      --description "GitHub Actions: upload code to $FUNCTION, from $REPO main only" --max-session-duration 3600
  echo "  ok  role $ROLE created"
else
  fail "checking for the role $ROLE"
fi
step "giving the role its one permission (upload code to $FUNCTION)" \
  aws iam put-role-policy --role-name "$ROLE" --policy-name "$POLICY_NAME" \
    --policy-document "file://$WORK/policy.json"
echo "  ok  role can upload code to $FUNCTION, and nothing else"

ROLE_ARN="$(aws iam get-role --role-name "$ROLE" --query Role.Arn --output text 2> "$ERR")" || fail "reading the role's ARN"

echo
echo "Done. Send this line to Rafael (it's not a secret):"
echo
echo "    $ROLE_ARN"
echo
echo "To undo all of this later: aws iam delete-role-policy --role-name $ROLE --policy-name $POLICY_NAME"
echo "                           aws iam delete-role --role-name $ROLE"
