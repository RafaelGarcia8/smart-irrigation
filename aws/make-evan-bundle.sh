#!/usr/bin/env bash
# make-evan-bundle.sh: packs everything Evan's script needs into build/evan-aws.zip.
#
#   ./aws/make-evan-bundle.sh
#
# The zip holds:
#   evan-aws.sh       the script Evan runs in AWS CloudShell
#   app.zip           the website (cloud/), built by cloud/deploy.sh --dry-run
#   lambda-env.json   MONGODB_URI and JWT_SECRET (and ANTHROPIC_API_KEY if set) from cloud/.env  ← secrets
#   gateway.csr       a certificate request for the gateway. The first run creates the gateway's
#                     private key in gateway/certs/private.pem.key; it never leaves this laptop.
#
# AirDrop build/evan-aws.zip to Evan. It contains secrets, so never post it in a group chat.
# Make a new one (and send it again) whenever you change the code in cloud/.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
CERTS="$ROOT/gateway/certs"
KEY="$CERTS/private.pem.key"
CSR="$CERTS/gateway.csr"
BUNDLE="$ROOT/build/evan-aws.zip"

# 1. The gateway's private key and certificate request (made once)
mkdir -p "$CERTS"
chmod 700 "$CERTS"
if [ ! -s "$KEY" ]; then
  ( umask 077
    openssl req -new -newkey rsa:2048 -nodes -keyout "$KEY" -out "$CSR" \
      -subj "/CN=irrigation-gateway" 2> /dev/null )
  echo "Made the gateway's private key (gateway/certs/private.pem.key, git-ignored) and its certificate request"
elif [ ! -s "$CSR" ]; then
  openssl req -new -key "$KEY" -out "$CSR" -subj "/CN=irrigation-gateway"
fi

# 2. The website code
"$ROOT/cloud/deploy.sh" --dry-run | grep '^Built'

# 3. The website's secrets, from cloud/.env
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
chmod 700 "$STAGE"
if [ ! -f "$ROOT/cloud/.env" ]; then echo "cloud/.env is missing"; exit 1; fi
node --env-file="$ROOT/cloud/.env" -e '
  const vars = {};
  for (const k of ["MONGODB_URI", "JWT_SECRET", "ANTHROPIC_API_KEY"]) if (process.env[k]) vars[k] = process.env[k];
  if (!vars.MONGODB_URI || !vars.JWT_SECRET) { console.error("cloud/.env needs MONGODB_URI and JWT_SECRET"); process.exit(1); }
  require("fs").writeFileSync(process.argv[1], JSON.stringify({ Variables: vars }), { mode: 0o600 });
  console.log("Secrets included: " + Object.keys(vars).join(", "));
' "$STAGE/lambda-env.json"

# 4. Zip it all
cp "$HERE/evan-aws.sh" "$ROOT/build/app.zip" "$STAGE/"
cp "$CSR" "$STAGE/gateway.csr"
rm -f "$BUNDLE"
( cd "$STAGE" && umask 077 && zip -q -X "$BUNDLE" evan-aws.sh app.zip gateway.csr lambda-env.json )
chmod 600 "$BUNDLE"

echo
echo "Ready: build/evan-aws.zip ($(du -h "$BUNDLE" | cut -f1))"
echo "AirDrop it to Evan (it holds the database secrets, so not the group chat). He then:"
echo "  1. AWS console → CloudShell → Actions → Upload file → evan-aws.zip"
echo "  2. unzip -o evan-aws.zip -d irrigation && bash irrigation/evan-aws.sh"
echo "  3. Actions → Download file → for-rafael.json, and sends it back to you"
echo "Then run: ./aws/apply-evan-output.sh ~/Downloads/for-rafael.json"
