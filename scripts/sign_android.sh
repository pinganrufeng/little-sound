#!/bin/bash
# Sign the Android app that GitHub built (branch android-build) with the studio's key.
# Usage: scripts/sign_android.sh unsigned.apk folder_with_the_key
# The result is app/public-stage/app.apk, so it goes into the engine with the page and tablets get it from the laptop.
# Needs Java, and apksigner.jar (Android build tools, or Ubuntu's package "apksigner") in $APKSIGNER.
set -euo pipefail
out="$(dirname "$0")/../app/public-stage/app.apk"
mkdir -p "$(dirname "$out")"
STAGE_PW="$(cat "$2/password.txt")" java -cp "$APKSIGNER" com.android.apksigner.ApkSignerTool sign \
  --ks "$2/stage.jks" --ks-key-alias stage --ks-pass env:STAGE_PW --v4-signing-enabled false --out "$out" "$1"
java -cp "$APKSIGNER" com.android.apksigner.ApkSignerTool verify --print-certs "$out"
