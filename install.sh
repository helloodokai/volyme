#!/bin/sh
# Install Volyme, a controller for Sonos speakers, on macOS or Linux.
#   curl -fsSL https://raw.githubusercontent.com/helloodokai/volyme/main/install.sh | sh
# Safe to run again: it replaces the app and keeps your saved songs, notes and settings.
# Volyme used to be called Noson: a Noson found here is replaced, and everything it kept moves across.
# VOLYME_VERSION=v1.27.0 picks a release (default: the latest).
set -eu

REPO="helloodokai/volyme"
VERSION="${VOLYME_VERSION:-latest}"
OS="$(uname -s)"
ARCH="$(uname -m)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/volyme.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

say() { printf '%s\n' "$*"; }
fail() { printf 'volyme: %s\n' "$*" >&2; exit 1; }

release_url() {
  if [ "$VERSION" = latest ]; then echo "https://github.com/$REPO/releases/latest/download/$1"
  else echo "https://github.com/$REPO/releases/download/$VERSION/$1"; fi
}

fetch() { # url, file
  command -v curl >/dev/null 2>&1 || fail "curl is needed"
  curl -fsSL --retry 2 -o "$2" "$1"
}

# What was kept under an earlier name (noson, and vow-sonos before that) moves across once.
move_old_data() {
  for d in "$HOME/.config" "$HOME/.cache"; do
    for old in noson vow-sonos; do
      if [ -d "$d/$old" ] && [ ! -e "$d/volyme" ]; then mv "$d/$old" "$d/volyme"; fi
    done
  done
}

# No prebuilt app for this computer: build it here with Vow (needs a C compiler and python3).
build_here() {
  say "No prebuilt Volyme for $OS $ARCH, so building it here with Vow..."
  command -v python3 >/dev/null 2>&1 || fail "building needs python3 (and a C compiler)"
  { command -v cc >/dev/null 2>&1 || command -v clang >/dev/null 2>&1 || command -v gcc >/dev/null 2>&1; } || fail "building needs a C compiler (clang or gcc)"
  ref="main"; [ "$VERSION" != latest ] && ref="$VERSION"
  src="$TMP/src/volyme"   # Vow names the app after its folder
  fetch "https://codeload.github.com/$REPO/tar.gz/$ref" "$TMP/volyme.tgz"
  mkdir -p "$src" && tar -xzf "$TMP/volyme.tgz" -C "$src" --strip-components 1
  vow_ref="$(cat "$src/VOW_REF")"
  fetch "https://codeload.github.com/helloodokai/vow/tar.gz/$vow_ref" "$TMP/vow.tgz"
  mkdir -p "$TMP/vow" && tar -xzf "$TMP/vow.tgz" -C "$TMP/vow" --strip-components 1
  chmod +x "$TMP/vow/bin/vowc"
  if [ "$OS" = Darwin ]; then
    "$TMP/vow/bin/vowc" build "$src/main.vow" --app --release -o "$TMP/Volyme.app" >/dev/null
  else
    mkdir -p "$TMP/Volyme"
    "$TMP/vow/bin/vowc" build "$src/main.vow" --app --release -o "$TMP/Volyme/Volyme" >/dev/null
    cp "$src/icon.png" "$TMP/Volyme/icon.png"
  fi
}

# Stops a running app and waits until it has gone, so the new copy opens as a fresh app (opening it while
# the old one is still closing would only bring back the old one). Asks nicely first, so the window's place is
# kept; after five seconds it insists.
stop_running() { # app, how to ask it
  pgrep -x "$1" >/dev/null 2>&1 || return 1
  sh -c "$2" >/dev/null 2>&1 || true
  i=0
  while pgrep -x "$1" >/dev/null 2>&1; do
    i=$((i + 1))
    [ "$i" -eq 25 ] && pkill -x "$1" 2>/dev/null
    [ "$i" -gt 50 ] && break
    sleep 0.2
  done
  return 0
}

install_mac() {
  if [ "$ARCH" = arm64 ]; then
    say "Downloading Volyme for macOS..."
    fetch "$(release_url Volyme-macos-arm64.zip)" "$TMP/volyme.zip"
    ditto -x -k "$TMP/volyme.zip" "$TMP"
  else
    build_here
  fi
  dest="/Applications"
  [ -w "$dest" ] || { dest="$HOME/Applications"; mkdir -p "$dest"; }
  for app in Volyme Noson; do stop_running "$app" "osascript -e 'tell application \"$app\" to quit'" || true; done
  rm -rf "$dest/Volyme.app"
  mv "$TMP/Volyme.app" "$dest/Volyme.app"
  xattr -dr com.apple.quarantine "$dest/Volyme.app" 2>/dev/null || true
  move_old_data
  rm -rf "$dest/Noson.app"
  say "Installed $dest/Volyme.app"
  open "$dest/Volyme.app"
}

install_linux() {
  if [ "$ARCH" = x86_64 ]; then
    say "Downloading Volyme for Linux..."
    fetch "$(release_url Volyme-linux-x86_64.tar.gz)" "$TMP/volyme.tgz"
    tar -xzf "$TMP/volyme.tgz" -C "$TMP"
  else
    build_here
  fi
  home="${XDG_DATA_HOME:-$HOME/.local/share}"
  dest="$home/volyme"
  was_running=""
  for app in Volyme Noson; do stop_running "$app" "pkill -TERM -x $app" && was_running=yes; done
  rm -rf "$dest"; mkdir -p "$home"
  mv "$TMP/Volyme" "$dest"
  mkdir -p "$HOME/.local/bin" "$home/applications"
  # the launcher: on NVIDIA's own driver WebKitGTK's GPU drawing leaves the window frozen (no clicks, no
  # resizing), so there the page is drawn on the CPU instead
  launcher="$HOME/.local/bin/volyme"
  cat > "$launcher" <<END
#!/bin/sh
[ -e /proc/driver/nvidia/version ] && export WEBKIT_SKIA_ENABLE_CPU_RENDERING=1
exec "$dest/Volyme" "\$@"
END
  chmod +x "$launcher" "$dest/Volyme"
  cat > "$home/applications/volyme.desktop" <<END
[Desktop Entry]
Type=Application
Name=Volyme
Comment=Play, group and turn up your Sonos speakers
Exec=$launcher
Icon=$dest/icon.png
Categories=AudioVideo;Audio;Player;
END
  move_old_data
  rm -rf "$home/noson"; rm -f "$HOME/.local/bin/noson" "$home/applications/noson.desktop"
  say "Installed $dest. Start it from your apps menu, or run: volyme"
  [ -n "$was_running" ] && nohup "$launcher" >/dev/null 2>&1 &
  case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) say "(add ~/.local/bin to your PATH to run volyme from a terminal)";; esac
}

case "$OS" in
  Darwin) install_mac ;;
  Linux) install_linux ;;
  *) fail "Volyme installs on macOS and Linux; this is $OS. On Windows, build it with Vow (see the README)." ;;
esac
