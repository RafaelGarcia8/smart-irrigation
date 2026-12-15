# GitHub auto-deploy: Evan's 5-minute setup

**What this does:** today, every website update needs Rafael to send Evan a bundle and Evan to run a script. After this one-time setup, GitHub updates the website on its own whenever Rafael pushes a change to the `cloud/` folder on the `main` branch. Evan does nothing for code updates after that.

**Time:** about 5 minutes, in the AWS console. Nothing is installed on Evan's laptop, and no keys or passwords are created or shared.

**For a Claude session on Evan's computer:** this file is self-contained. Walk Evan through "Evan's steps" below. The only thing he sends back is the role ARN that the script prints, which isn't a secret. The account's other details, keys and passwords stay with Evan.

---

## Evan's steps

1. Sign in to the AWS console the way you usually do.
2. In the region menu at the top right, choose **US East (Ohio) us-east-2**. That's the only region the university allows, and it's where the website runs.
3. Click the **CloudShell** icon (`>_`) in the top bar and wait for the `$` prompt.
4. Copy the **whole** gray block below (from `cat` down to `bash github-deploy-setup.sh`), paste it into CloudShell, and press **Enter**. If CloudShell asks about pasting several lines, choose **Paste**.
5. After about 10 seconds it prints `Done.` and a line starting with `arn:aws:iam::`. **Copy that line and send it to Rafael.**

If it prints `STOPPED` instead, send Rafael a screenshot. Nothing that the website needs was changed. See "If the university's rules block it" below.

```bash
cat > github-deploy-setup.sh <<'SCRIPT'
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
SCRIPT
bash github-deploy-setup.sh
```

Running it again is safe: it reuses what's there and refreshes the settings. The file stays in CloudShell, so next time `bash github-deploy-setup.sh` is enough. The script is the same as `aws/evan-github-deploy.sh` in the repo.

---

## What this allows, and what it doesn't

So Evan can check it against the university's rules.

**It creates two things in IAM:**
1. **GitHub's sign-in provider:** an IAM OpenID Connect identity provider for `token.actions.githubusercontent.com`. It lets AWS verify that a request really comes from a GitHub Actions run. There's one per AWS account; if one already exists, the script reuses it.
2. **The role `github-deploy-irrigation`.**

**Who can use the role:** only GitHub Actions runs on the **`main` branch of `RafaelGarcia8/smart-irrigation`**. Other repositories, other branches, forks and pull requests can't. No person can sign in as it, and there's no password or access key that could leak. Each sign-in expires after at most 1 hour.

**What the role can do:** three actions, on the one Lambda function `irrigation-app` in us-east-2:
- `lambda:UpdateFunctionCode`: upload new website code
- `lambda:GetFunction`, `lambda:GetFunctionConfiguration`: check that the upload finished

**What it can't do:**
- change the function's settings, including its environment variables (the database connection string and keys), its permissions or its role
- delete the function, or touch any other function
- touch anything else in the account: DynamoDB, IoT Core, IAM, CloudShell, billing

**One caveat:** AWS's answer to a code upload includes the function's settings, and those include its environment variables. The workflow prints only the function name, time and code hash, never those. But someone with write access to the repository could edit the workflow to print them. Only Rafael, Evan and Peter have write access.

---

## How to undo it

In CloudShell:

```bash
aws iam delete-role-policy --role-name github-deploy-irrigation --policy-name deploy-irrigation-app-code
aws iam delete-role --role-name github-deploy-irrigation
```

Or in the console: **IAM → Roles → github-deploy-irrigation → Delete**. GitHub can't deploy after that, and nothing else changes; the website keeps running. Rafael then deletes the `AWS_DEPLOY_ROLE_ARN` variable so the workflow is skipped instead of failing.

Delete the GitHub sign-in provider too (**IAM → Identity providers → token.actions.githubusercontent.com**) only if the script created it and nothing else in the account uses it.

---

## If the university's rules block it

The script stops with a plain message and leaves the website alone.

- **Nothing changes for updates:** Rafael keeps sending bundles. He runs `./aws/make-evan-bundle.sh` and AirDrops `build/evan-aws.zip`. Evan uploads it in CloudShell (**Actions → Upload file**) and runs `unzip -o evan-aws.zip -d irrigation && bash irrigation/evan-aws.sh`.
- **Ask the university's AWS admins** to allow creating the GitHub identity provider (`iam:CreateOpenIDConnectProvider`), or to create it for the account. Then run the script again.
- **Last resort, only with the university's OK:** an IAM user with an access key limited to the same three actions, stored as a GitHub secret. A long-lived key is less safe than this setup, and the rules may block it too. Rafael would have to change the workflow for it.

---

## Rafael's part (after Evan sends the ARN)

1. **Save the ARN in the repository** as a variable, not a secret; the ARN isn't secret. On GitHub: **Settings → Secrets and variables → Actions → Variables tab → New repository variable**, with name `AWS_DEPLOY_ROLE_ARN` and the ARN as the value. Or from the terminal:
   ```bash
   gh variable set AWS_DEPLOY_ROLE_ARN --repo RafaelGarcia8/smart-irrigation --body "arn:aws:iam::…:role/github-deploy-irrigation"
   ```
2. **Test it:** on GitHub, **Actions → Deploy website → Run workflow** (branch `main`). Or:
   ```bash
   gh workflow run deploy.yml --repo RafaelGarcia8/smart-irrigation
   ```
3. **Check that it worked:**
   - The run is green.
   - Its **Upload to Lambda** step shows a new `LastModified` time (UTC) and a `CodeSha256`.
   - Its **Check the website** step shows `home page: 200` and `/api/devices without a token: 401`.
   - The website opens, and the `demo` login works.
   - Evan can also see the new **Last modified** time in **Lambda → irrigation-app**.

**From then on:** every push to `main` that changes `cloud/` deploys in about 2 minutes. Pushes that don't touch `cloud/`, such as firmware or docs, don't deploy.

**Still needs Evan:**
- Changing the secrets or other function settings. For example, a new MongoDB password, a new key, or a new environment variable. Make a bundle from an up-to-date `main` and have Evan run `evan-aws.sh` as before; it updates both the settings and the code.
- Anything new in AWS.

**If a deploy fails:**

| What the run says | What it means |
|---|---|
| The job is **skipped** | `AWS_DEPLOY_ROLE_ARN` isn't set, or is empty |
| `Not authorized to perform sts:AssumeRoleWithWebIdentity` | The run wasn't on `main`, or the repository was renamed or moved. If it was renamed, update `REPO` in the script and have Evan run it again |
| `Could not load credentials` / an `id-token` error | The workflow lost `permissions: id-token: write` |
| `AccessDeniedException` on `UpdateFunctionCode` | The function's name or region changed |
| The upload works but **Check the website** fails | The new code is broken, and the live site is running it. Fix it and push. To restore the last good version right away, open that commit's successful run and choose **Re-run all jobs**; that deploys that commit again |
