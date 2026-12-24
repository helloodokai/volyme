#!/bin/sh
# Builds Volyme-macos-arm64.zip: the app, with up (the local model) inside. Needs git, python3 and Xcode's tools.
# Vow and up come from GitHub at the versions in VOW_REF and UP_REF, and up is built with the Vow it asks for.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
at() { # name, version, folder
  git init -q "$3" && git -C "$3" fetch -q --depth 1 "https://github.com/helloodokai/$1" "$2" && git -C "$3" checkout -q FETCH_HEAD
}
at vow "$(cat VOW_REF)" "$tmp/vow"
at up "$(cat UP_REF)" "$tmp/up"
at vow "$(cat "$tmp/up/VOW_REF")" "$tmp/up-vow"
cmp ui/up.js "$tmp/up/kit/up.js" || { echo "ui/up.js is not the one in UP_REF"; exit 1; }
MACOSX_DEPLOYMENT_TARGET=14.0 "$tmp/up-vow/bin/vowc" build "$tmp/up/main.vow" --release -o "$tmp/up-program" >/dev/null
# what the app draws its window with needs macOS 26
MACOSX_DEPLOYMENT_TARGET=26.0 "$tmp/vow/bin/vowc" build main.vow --app --release -o dist/Volyme.app >/dev/null
cp "$tmp/up-program" dist/Volyme.app/Contents/Resources/up
# what macOS shows when it asks whether Volyme may use the local network
plutil -replace NSLocalNetworkUsageDescription -string "Volyme uses your local network to find your Sonos speakers and play music on them." dist/Volyme.app/Contents/Info.plist
plutil -replace NSMicrophoneUsageDescription -string "Volyme listens to the music in the room so its pictures move with it. The sound is never recorded or sent anywhere." dist/Volyme.app/Contents/Info.plist
plutil -remove NSCameraUsageDescription dist/Volyme.app/Contents/Info.plist || true
codesign --force --deep --sign - dist/Volyme.app
rm -f Volyme-macos-arm64.zip
ditto -c -k --keepParent dist/Volyme.app Volyme-macos-arm64.zip
