#!/bin/sh
# Makes a self-signed certificate for `zet run` (https://127.0.0.1:5000). Local testing only; never commit the files.
set -e
cd "$(dirname "$0")/../crm-widget"
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 365 -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1" 2>/dev/null
echo "Wrote crm-widget/key.pem and crm-widget/cert.pem"
