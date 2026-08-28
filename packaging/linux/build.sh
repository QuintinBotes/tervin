#!/usr/bin/env bash
#
# Build the Linux artefacts and print what each one is.
#
# The Linux half of `packaging/release.sh`, and deliberately a separate script: that one
# builds a universal macOS binary, reads the signing status out of `codesign`, and prints
# what the Homebrew cask needs. None of that has a Linux meaning, and one script with a
# platform branch through the middle of it would be two scripts sharing a filename.
#
# It refuses rather than reports where it cannot describe what it produced, which is the
# same rule `release.sh` follows: an artefact nobody can characterise is worse than no
# artefact, because it looks like one that was checked.
set -euo pipefail

cd "$(dirname "$0")/../.."

if [ "$(uname -s)" != "Linux" ]; then
  echo "This builds Linux packages and is running on $(uname -s)." >&2
  echo "Tauri's Linux bundler needs the WebKitGTK development libraries and produces" >&2
  echo "artefacts linked against this machine's glibc; neither is available here, and a" >&2
  echo "cross build would produce three files nobody could vouch for." >&2
  exit 1
fi

VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)"
TAURI_VERSION="$(node -p 'require("./crates/tervin-app/tauri.conf.json").version')"

# The same refusal `release.sh` opens with, for the same reason: the artefacts are named
# from tauri.conf.json and the release is numbered from Cargo.toml, so a bump that moved
# one and not the other would produce correctly-checksummed files for the wrong version.
if [ "$TAURI_VERSION" != "$VERSION" ]; then
  echo "crates/tervin-app/tauri.conf.json says ${TAURI_VERSION} and Cargo.toml says ${VERSION}." >&2
  echo "Every artefact below takes its filename from the first." >&2
  exit 1
fi

echo "Tervin ${VERSION} for Linux"
echo

# `libwebkit2gtk-4.1` and not 4.0: Tauri v2 moved to the 4.1 ABI, and without the `-dev`
# packages the build fails inside `pkg-config` long before any Rust is compiled — which
# reads as a broken script rather than as a missing dependency. Named rather than
# installed: this script does not run a package manager as root on somebody's machine.
missing=""
for lib in webkit2gtk-4.1 gtk+-3.0; do
  pkg-config --exists "$lib" || missing="${missing} ${lib}"
done
if [ -n "$missing" ]; then
  echo "Missing development libraries:${missing}" >&2
  echo >&2
  echo "  Debian/Ubuntu: sudo apt-get install libwebkit2gtk-4.1-dev libgtk-3-dev \\" >&2
  echo "                   libayatana-appindicator3-dev librsvg2-dev patchelf" >&2
  echo "  Fedora:        sudo dnf install webkit2gtk4.1-devel gtk3-devel \\" >&2
  echo "                   libappindicator-gtk3-devel librsvg2-devel patchelf" >&2
  echo "  Arch:          sudo pacman -S webkit2gtk-4.1 gtk3 libappindicator-gtk3 librsvg" >&2
  exit 1
fi

# The AppImage bundler downloads `linuxdeploy` and its plugins the first time it runs, so
# a machine with no network gets a failure several minutes into a build rather than at the
# start of one. Said here rather than discovered there.
echo "==> The AppImage step downloads linuxdeploy on first use, so this needs network."
echo

# One switch, and it exists so CI and a developer run the same script rather than two that
# drift. The `linux` job has already run every one of these on this commit, and running
# them again would add ten minutes to a job that would learn nothing — but a *developer*
# who skipped them would be building artefacts off an unknown tree, which is what
# `release.sh` refuses to do. So the skip is opt-in, and it says what it skipped.
if [ "${TERVIN_ALREADY_TESTED:-}" = "1" ]; then
  echo "==> Not testing: TERVIN_ALREADY_TESTED=1 says another lane on this commit did."
else
  echo "==> Testing before building. A release that was never tested is not a release."
  cargo fmt --all --check
  cargo clippy --workspace --all-targets -- -D warnings
  cargo test --workspace --no-fail-fast
  pnpm exec vitest run
fi

echo
echo "==> Building"
pnpm exec tauri build --bundles deb,rpm,appimage

BUNDLE="target/release/bundle"

echo
echo "==> What was produced"
# `find` rather than a composed filename: Tauri decides these names, and guessing one is
# what broke the first Homebrew cask — it pointed at two `.dmg` filenames that build has
# never produced, so every install would have 404'd. Anything not listed here was not
# built, and that is the honest report rather than a missing file nobody looked for.
found=0
for artefact in \
  "${BUNDLE}/deb"/*.deb \
  "${BUNDLE}/rpm"/*.rpm \
  "${BUNDLE}/appimage"/*.AppImage; do
  [ -f "$artefact" ] || continue
  found=$((found + 1))
  printf '%s\n' "$artefact"
  printf '  size    %s\n' "$(du -h "$artefact" | cut -f1)"
  printf '  sha256  %s\n' "$(sha256sum "$artefact" | cut -d' ' -f1)"
done

if [ "$found" -eq 0 ]; then
  echo "Nothing was produced. The build reported success and left no artefact, which" >&2
  echo "means the bundler was asked for formats it did not make." >&2
  exit 1
fi

echo
echo "==> The glibc this AppImage requires"
# The number that decides which machines the AppImage reaches, read off the binary rather
# than off the runner's label. An AppImage carries its libraries and cannot carry glibc,
# so this is its real floor — and it is invisible until somebody's launch fails with
# "version `GLIBC_2.38' not found".
BINARY="target/release/tervin"
if [ -f "$BINARY" ] && command -v objdump >/dev/null; then
  objdump -T "$BINARY" 2>/dev/null |
    sed -n 's/.*GLIBC_\([0-9.]*\).*/\1/p' |
    sort -V -u |
    tail -1 |
    sed 's/^/  highest glibc symbol required: /'
  echo "  Anything older than that cannot start this build. Build the AppImage on the"
  echo "  oldest distribution you intend to support, not the newest one available."
else
  echo "  objdump is not installed, so this build's glibc floor was not measured."
fi

echo
echo "==> What this script did not check"
echo "  That Tervin runs. Nothing here opened a window, drove a pane or installed a"
echo "  package; these are three files that were produced, and Platform::exercised is"
echo "  still false for Linux. Install one and use it before anybody says otherwise."
