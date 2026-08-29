#!/usr/bin/env bash
#
# Build the release artefacts and print everything the Homebrew cask needs.
#
# Exists so a release is one reviewable command rather than a sequence someone has to
# remember correctly. It refuses to produce artefacts it cannot describe accurately:
# an unsigned build is reported as unsigned rather than shipped quietly.
set -euo pipefail

cd "$(dirname "$0")/.."

VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)"
echo "Tervin ${VERSION}"
echo

# The bundle is named from tauri.conf.json and the release is numbered from Cargo.toml, so a
# bump that moves one and not the other builds Tervin_<old>_universal.dmg for a <new> release
# — and every checksum printed below would describe it accurately. Refused before the build
# rather than reported after it, because by then the artefacts exist and look right.
TAURI_VERSION="$(node -p 'require("./crates/tervin-app/tauri.conf.json").version')"
if [ "$TAURI_VERSION" != "$VERSION" ]; then
  echo "crates/tervin-app/tauri.conf.json says ${TAURI_VERSION} and Cargo.toml says ${VERSION}." >&2
  echo "The .dmg takes its filename and its CFBundleShortVersionString from the first." >&2
  exit 1
fi

# A universal binary so one download works on Apple silicon and Intel. Building both
# and shipping one is the whole reason the cask has per-architecture URLs.
TARGET="universal-apple-darwin"
for arch in aarch64-apple-darwin x86_64-apple-darwin; do
  rustup target add "$arch" >/dev/null 2>&1 || true
done

echo "==> Testing before building. A release that was never tested is not a release."
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm exec vitest run

echo
echo "==> Building"
pnpm exec tauri build --target "$TARGET" --bundles app,dmg

BUNDLE="target/${TARGET}/release/bundle"
APP="${BUNDLE}/macos/Tervin.app"

echo
echo "==> Signing status"
if codesign -dv --verbose=2 "$APP" 2>&1 | grep -q "Authority=Developer ID"; then
  echo "signed with a Developer ID"
  echo "==> Notarisation status"
  # `spctl` is what Gatekeeper itself consults, so this is the check that matters.
  spctl -a -vvv -t install "$APP" 2>&1 || echo "NOT notarised — macOS will warn on first launch"
else
  echo "NOT signed. macOS will warn on first launch."
  echo "Set APPLE_SIGNING_IDENTITY, APPLE_ID, APPLE_PASSWORD, and APPLE_TEAM_ID to sign."
fi

echo
echo "==> Tarball for the curl route"
# That route does not want a disk image — and a file fetched by curl carries no quarantine
# attribute, which is what lets an unsigned build open without a prompt.
tar -czf "${BUNDLE}/dmg/Tervin-${VERSION}-macos-universal.tar.gz" -C "${BUNDLE}/macos" Tervin.app
ls -lh "${BUNDLE}/dmg/"

echo
echo "==> Checksums for the Homebrew cask and the digest table"
for artifact in "${BUNDLE}"/dmg/*.dmg "${BUNDLE}"/dmg/*.tar.gz; do
  [ -e "$artifact" ] || continue
  printf '%s\n  %s\n' "$(basename "$artifact")" "$(shasum -a 256 "$artifact" | cut -d' ' -f1)"
done

echo
echo "Next:"
echo "  1. packaging/homebrew/tervin.rb         — version and DMG checksums above"
echo "  2. packaging/homebrew/tervin-formula.rb — source tarball checksum"
echo "  3. CONTRIBUTING.md § The digests        — a row per artefact, recorded by name"
echo
echo "Then: brew audit --cask --strict packaging/homebrew/tervin.rb"
echo
echo "Row 3 is not bookkeeping: docs-consistency.test.ts holds Casks/tervin.rb's sha256 to"
echo "the row for the file its url names, so a digest nobody wrote down observing fails the"
echo "suite rather than reaching somebody's brew install as a checksum mismatch."
