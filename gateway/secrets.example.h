// gateway/secrets.example.h: the format for gateway/secrets.h.
// Copy this file to secrets.h and fill it in. secrets.h is git-ignored: never commit it.

#pragma once

// Phone hotspot (2.4 GHz). Use the exact name and password, no curly apostrophes.
#define WIFI_SSID "your-hotspot-name"
#define WIFI_PASS "your-hotspot-password"

// Everything below is filled in for you by aws/apply-evan-output.sh. To do it by hand:
// AWS IoT Core → Settings → Device data endpoint (in Evan's account, region us-east-1)
#define AWS_ENDPOINT "xxxxxxxxxxxxxx-ats.iot.us-east-1.amazonaws.com"

// Paste each file's full text between the markers, including the BEGIN/END lines.
static const char AWS_CERT_CA[] = R"EOF(
-----BEGIN CERTIFICATE-----
paste AmazonRootCA1.pem here
-----END CERTIFICATE-----
)EOF";

static const char AWS_CERT_CRT[] = R"EOF(
-----BEGIN CERTIFICATE-----
paste the ...-certificate.pem.crt file here
-----END CERTIFICATE-----
)EOF";

static const char AWS_CERT_PRIVATE[] = R"EOF(
-----BEGIN RSA PRIVATE KEY-----
paste the ...-private.pem.key file here
-----END RSA PRIVATE KEY-----
)EOF";
