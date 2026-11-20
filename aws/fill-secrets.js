// fill-secrets.js: used by aws/apply-evan-output.sh.
// Puts the AWS endpoint and the three certificates into gateway/secrets.h, leaving the Wi-Fi lines alone.
// If secrets.h doesn't exist yet, it starts from secrets.example.h.
//
//   node aws/fill-secrets.js <secrets.h> <secrets.example.h> <endpoint> <root CA> <certificate> <private key>
const fs = require("fs");

const [file, example, endpoint, caFile, crtFile, keyFile] = process.argv.slice(2);
if (!keyFile) {
  console.error("usage: node fill-secrets.js <secrets.h> <secrets.example.h> <endpoint> <ca> <crt> <key>");
  process.exit(1);
}

const isNew = !fs.existsSync(file);
let text = fs.readFileSync(isNew ? example : file, "utf8");

// #define AWS_ENDPOINT "…"
const endpointLine = /(#define\s+AWS_ENDPOINT\s+")[^"]*(")/;
if (!endpointLine.test(text)) throw new Error("AWS_ENDPOINT not found in " + file);
text = text.replace(endpointLine, (m, before, after) => before + endpoint + after);

// static const char NAME[] = R"EOF( … )EOF";
function setPem(name, pemFile) {
  const pem = fs.readFileSync(pemFile, "utf8").trim();
  const block = new RegExp("(" + name + '\\[\\][^=]*=\\s*R"EOF\\()[\\s\\S]*?(\\)EOF")');
  if (!block.test(text)) throw new Error(name + " not found in " + file);
  text = text.replace(block, (m, before, after) => before + "\n" + pem + "\n" + after);
}
setPem("AWS_CERT_CA", caFile);
setPem("AWS_CERT_CRT", crtFile);
setPem("AWS_CERT_PRIVATE", keyFile);

fs.writeFileSync(file, text, { mode: 0o600 });
fs.chmodSync(file, 0o600);
console.log("  " + (isNew ? "created" : "updated") + " gateway/secrets.h (endpoint + 3 certificates)");
if (/your-hotspot-name|your-hotspot-password/.test(text)) {
  console.log("  still to do: put your hotspot name and password in gateway/secrets.h");
}
