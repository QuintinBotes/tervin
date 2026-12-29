#!/bin/sh
# Put the pinned libghostty-vt static library where `crates/terminal-core/build.rs`
# links it from. The daemon keeps one of its terminals per pane (#336).
#
# A script and not a step inside build.rs, because nothing in this repository's build
# reaches the network on its own. It downloads once: a library already in place that
# matches the pin is left alone, so every `pnpm app` can call it.
#
# macOS only. The daemon is compiled without the model everywhere else, so there is
# nothing to fetch and nothing to say.
set -eu

[ "$(uname -s)" = Darwin ] || exit 0

# build.rs links the copy this names instead of the pinned one, so there is nothing to fetch.
[ -z "${GHOSTTY_VT_LIB_DIR+set}" ] || exit 0

version=1.1.0
name="ghostty-vt-$version.xcframework"
url="https://release.files.ghostty.org/libghostty-vt/$version/$name.zip"
# Both pins are of the 1.1.0 release: the archive as that release's own SHA256SUMS states
# it, and the library inside it, so a damaged unpacked copy is noticed without the archive.
zip_sha=b5f38b438b152a9814ecb17b97b8303e61a56533613034f4486af4395def236a
lib_sha=b73904a976fb070864d218dded72f265585426824c164e7faa71c90c0873e78f

root=$(cd "$(dirname "$0")/.." && pwd)
dest="$root/target/libghostty-vt/$version"
lib="$dest/libghostty-vt.a"

matches() {
  [ -f "$2" ] && [ "$(shasum -a 256 "$2" | cut -d ' ' -f 1)" = "$1" ]
}

if matches "$lib_sha" "$lib"; then
  exit 0
fi

mkdir -p "$dest"
# Beside the destination rather than in it, and on the same volume: the directory the
# linker reads holds the static library and nothing else, and the last step is a rename,
# so two runs at once cannot leave half a library behind.
work=$(mktemp -d "$root/target/libghostty-vt/fetch.XXXXXX")
trap 'rm -rf "$work"' EXIT

echo "libghostty-vt: downloading $url" >&2
curl -fsSL --retry 3 -o "$work/$name.zip" "$url"
if ! matches "$zip_sha" "$work/$name.zip"; then
  echo "libghostty-vt: $name.zip does not match the sha256 pinned in $0; nothing was unpacked" >&2
  exit 1
fi

unzip -q -j "$work/$name.zip" '*/macos-arm64_x86_64/libghostty-vt.a' -d "$work"
if ! matches "$lib_sha" "$work/libghostty-vt.a"; then
  echo "libghostty-vt: the library inside $name.zip does not match the sha256 pinned in $0" >&2
  exit 1
fi
mv "$work/libghostty-vt.a" "$lib"
echo "libghostty-vt: $lib" >&2
