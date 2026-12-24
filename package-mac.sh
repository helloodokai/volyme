#!/bin/sh
# Turns dist/Volyme.app (from build-mac.sh) into the two downloads: Volyme.dmg, for people, and
# Volyme-macos-arm64.zip, for the installer and updates. Both hold the same app, signed with a Developer ID.
#   SIGN_ID         the signing identity (default: the first "Developer ID Application" in the keychain)
#   NOTARY_PROFILE  a notarytool keychain profile; without it macOS warns people who open the dmg
set -eu
cd "$(dirname "$0")"
SIGN_ID="${SIGN_ID:-$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application:[^"]*\)".*/\1/p' | head -1)}"
[ -n "$SIGN_ID" ] || { echo "No Developer ID Application identity found; set SIGN_ID." >&2; exit 1; }
app=dist/Volyme.app
version=$(sed -n 's/^pub fn version().*return "\(.*\)";.*/\1/p' update.vow)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

notarize() { xcrun notarytool submit "$1" --keychain-profile "$NOTARY_PROFILE" --wait; }

# what Finder shows, and which macOS may open it: Vow writes 1.0 and 12.0 for every app
plutil -replace CFBundleShortVersionString -string "$version" "$app/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$version" "$app/Contents/Info.plist"
plutil -replace LSMinimumSystemVersion -string 26.0 "$app/Contents/Info.plist"
codesign --force --options runtime --timestamp --sign "$SIGN_ID" "$app/Contents/Resources/up"
codesign --force --options runtime --timestamp --entitlements design/microphone.entitlements --sign "$SIGN_ID" "$app"
codesign --verify --deep --strict "$app"

rm -f Volyme.dmg Volyme-macos-arm64.zip
if [ -n "${NOTARY_PROFILE:-}" ]; then
  ditto -c -k --keepParent "$app" "$tmp/app.zip"
  notarize "$tmp/app.zip"
  xcrun stapler staple "$app"
fi
ditto -c -k --keepParent "$app" Volyme-macos-arm64.zip

# the window: Volyme on the left, Applications on the right (design/dmg-layout is its .DS_Store)
mkdir "$tmp/dmg"
ditto "$app" "$tmp/dmg/Volyme.app"
ln -s /Applications "$tmp/dmg/Applications"
cp design/dmg-background.tiff "$tmp/dmg/.background.tiff"
cp design/dmg-layout "$tmp/dmg/.DS_Store"
hdiutil create -quiet -volname Volyme -srcfolder "$tmp/dmg" -fs HFS+ -format UDZO Volyme.dmg
codesign --timestamp --sign "$SIGN_ID" Volyme.dmg
if [ -n "${NOTARY_PROFILE:-}" ]; then
  notarize Volyme.dmg
  xcrun stapler staple Volyme.dmg
fi
echo "Volyme.dmg and Volyme-macos-arm64.zip, version $version"
