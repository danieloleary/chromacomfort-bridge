#!/bin/bash
set -eu
exec 2>/dev/null
umask 077
fail() { printf '%s\n' "$1"; exit 1; }
if [[ ${1:-} == --homebridge ]]; then
  echo 'Run npm install -g homebridge-chromacomfort and set the bridge address to http://127.0.0.1:8931 for this installer.'
  echo 'Add ChromaComfort Bridge as a platform in Homebridge and restart the bridge.'
  exit 0
fi
[[ $(uname -s) == Darwin ]] || fail 'Use a Mac with Bluetooth.'
version=$(sw_vers -productVersion)
[[ ${version%%.*} -ge 13 ]] || fail 'Update to macOS 13 or later.'
system_profiler SPBluetoothDataType 2>/dev/null | grep -qi 'Bluetooth Controller:\|Address:' || fail 'Turn on Bluetooth in System Settings and try again.'
agents="$HOME/Library/LaunchAgents"
root="$HOME/Library/Application Support/ChromaComfort Bridge"
app="$HOME/Applications/ChromaComfort Bridge.app"
domain="gui/$(id -u)"
src=$(cd "$(dirname "$0")" && pwd)
if [[ ! -f "$src/daemon/chromad.swift" ]]; then
  fail 'Download the ChromaComfort Bridge release and run install.sh from its folder.'
fi
for port in 8931 8934; do
  if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then
    if [[ -d "$app" ]] && launchctl print "$domain/org.chromacomfort.bridge.brain" >/dev/null 2>&1; then
      echo 'ChromaComfort Bridge is already installed. Your Bluetooth permission is intact.'
      open http://127.0.0.1:8931/
      exit 0
    fi
    # Earlier installations use the same radio socket and a separate HTML file.
    if [[ -x "$HOME/LocalApps/ChromaRadio.app/Contents/MacOS/chromad" &&
          -f "$HOME/LocalApps/chroma-brain/server.js" &&
          -f "$HOME/LocalApps/chroma/index.html" ]] &&
          lsof -nP -iTCP:8934 -sTCP:LISTEN -c chromad -a >/dev/null 2>&1 &&
          curl -fsS --max-time 4 http://127.0.0.1:8931/state 2>/dev/null | grep -q '"maxrun"'; then
      cp "$src/gui/index.html" "$HOME/LocalApps/chroma/index.html.new"
      mv "$HOME/LocalApps/chroma/index.html.new" "$HOME/LocalApps/chroma/index.html"
      echo 'Updated the controls. Your existing radio and Bluetooth permission are intact.'
      exit 0
    fi
    fail "Port $port is in use. Quit the app using it and try again."
  fi
done
trap 'fail "Installation stopped. Check free space and your internet connection, then run the installer again."' ERR
mkdir -p "$agents" "$root" "$HOME/Applications"
node=$(command -v node || true)
if [[ -z "$node" ]] || ! "$node" -e 'process.exit(Number(process.versions.node.split(".")[0]) < 22 ? 1 : 0)' 2>/dev/null; then
  case $(uname -m) in
    arm64) arch=arm64; hash=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
    x86_64) arch=x64; hash=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
    *) fail 'Use an Intel or Apple silicon Mac.' ;;
  esac
  archive="$root/node.tar.gz"
  curl -fsSL "https://nodejs.org/dist/v24.24.0/node-v24.24.0-darwin-$arch.tar.gz" -o "$archive"
  echo "$hash  $archive" | shasum -a 256 -c - >/dev/null || fail 'The Node download failed its checksum. Try again.'
  tar -xzf "$archive" -C "$root" --strip-components=1 "node-v24.24.0-darwin-$arch/bin/node"
  rm "$archive"
  node="$root/bin/node"
fi
if [[ ! -d "$app" ]]; then
  if [[ -f "$src/radio.zip" ]]; then
    ditto -x -k "$src/radio.zip" "$HOME/Applications"
    codesign --verify --strict "$app" 2>/dev/null || fail 'Download a fresh copy of the release.'
  else
    xcode-select -p >/dev/null 2>&1 || fail 'Use the packaged release or install Apple Command Line Tools to build from source.'
    "$src/daemon/build.sh" "$app" 2>"$root/build.log" || fail 'The radio build failed. Check your Apple Command Line Tools or use the packaged release.'
  fi
fi
mkdir -p "$root/daemon" "$root/gui" "$root/assets"
cp "$src"/daemon/*.js "$src"/daemon/palette.json "$root/daemon/"
cp "$src/gui/index.html" "$root/gui/"
cp "$src/assets/icon.png" "$root/assets/"
agent() {
  local label="org.chromacomfort.bridge.$1" file
  file="$agents/$label.plist"
  shift
  [[ ! -e "$file" ]] || fail 'A previous setup exists. Open the bridge or check the LaunchAgents folder.'
  /usr/bin/plutil -create xml1 "$file"
  /usr/bin/plutil -insert Label -string "$label" "$file"
  /usr/bin/plutil -insert KeepAlive -bool YES "$file"
  /usr/bin/plutil -insert ProgramArguments -json '[]' "$file"
  local index=0
  for arg in "$@"; do
    /usr/bin/plutil -insert "ProgramArguments.$index" -string "$arg" "$file"
    index=$((index+1))
  done
  /usr/bin/plutil -lint "$file" >/dev/null
  launchctl bootstrap "$domain" "$file" 2>/dev/null || fail 'Sign into the Mac desktop and try again.'
}
agent radio "$app/Contents/MacOS/chromad"
agent brain "$node" "$root/daemon/server.js"
for attempt in {1..20}; do
  if curl -fsS --max-time 3 http://127.0.0.1:8931/state >/dev/null 2>&1; then
    echo 'The setup screen is open. Click Allow when macOS asks for Bluetooth access.'
    open http://127.0.0.1:8931/
    exit 0
  fi
  sleep 1
done
fail 'The bridge did not start. Check Bluetooth and try again.'
