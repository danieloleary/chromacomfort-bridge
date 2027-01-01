#!/bin/bash
set -eu
cd "$(dirname "$0")"
app="${1:-../.build/ChromaComfort Bridge.app}"
contents="$app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
cp ../assets/Bridge.icns "$contents/Resources/"
cp Info.plist "$contents/"
swiftc -O -target "$(uname -m)-apple-macos13.0" -module-cache-path "${TMPDIR:-/tmp}/chroma-modules" \
  chromad.swift -o "$contents/MacOS/chromad"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
