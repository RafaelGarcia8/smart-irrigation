#!/usr/bin/env bash
# apply-evan-output.sh: sets up this laptop from the for-rafael.json file that Evan's script makes.
#
#   ./aws/apply-evan-output.sh ~/Downloads/for-rafael.json
#
# Writes (all git-ignored): gateway/certs/certificate.pem.crt and AmazonRootCA1.pem, the AWS part of
# gateway/secrets.h (the Wi-Fi lines are left alone), and IOT_ENDPOINT in cloud/.env.
# Checks that Evan's certificate matches the private key that only this laptop has.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
CERTS="$ROOT/gateway/certs"
KEY="$CERTS/private.pem.key"
CRT="$CERTS/certificate.pem.crt"
CA="$CERTS/AmazonRootCA1.pem"
IN="${1:-}"

if [ -z "$IN" ] || [ ! -f "$IN" ]; then
  echo "Usage: ./aws/apply-evan-output.sh <path to for-rafael.json>"
  exit 1
fi
if [ ! -s "$KEY" ]; then
  echo "gateway/certs/private.pem.key is missing. Run ./aws/make-evan-bundle.sh, and have Evan run the new bundle."
  exit 1
fi

# Read the three values out of Evan's file
IN="$(cd "$(dirname "$IN")" && pwd)/$(basename "$IN")"
ENDPOINT="$(node -e 'console.log(require(process.argv[1]).endpoint)' "$IN")"
WEBSITE="$(node -e 'console.log(require(process.argv[1]).website)' "$IN")"
node -e 'require("fs").writeFileSync(process.argv[2], require(process.argv[1]).certificatePem.trim() + "\n")' "$IN" "$CRT"

# The certificate must belong to our private key, or the gateway can't connect
pub() { openssl pkey -pubin -outform DER 2> /dev/null | openssl dgst -sha256 | awk '{print $NF}'; }
if [ "$(openssl x509 -in "$CRT" -noout -pubkey | pub)" != "$(openssl pkey -in "$KEY" -pubout | pub)" ]; then
  echo "Evan's certificate doesn't match gateway/certs/private.pem.key."
  echo "Make a new bundle (./aws/make-evan-bundle.sh) and have Evan run it, then try again with the new file."
  exit 1
fi
echo "Certificate saved and matches the gateway's private key"

if [ ! -s "$CA" ]; then
  curl -fsSL https://www.amazontrust.com/repository/AmazonRootCA1.pem -o "$CA"
fi
grep -q "BEGIN CERTIFICATE" "$CA"
echo "Amazon Root CA 1 saved"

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
' "$ROOT/cloud/.env" IOT_ENDPOINT "$ENDPOINT"
echo "IOT_ENDPOINT saved in cloud/.env"

echo
echo "Done."
echo "  Website:       $WEBSITE"
echo "  IoT endpoint:  $ENDPOINT"
echo "  Next: put your hotspot name and password in gateway/secrets.h if you haven't, then upload gateway/gateway.ino."
