#!/usr/bin/env bash
#
# The npm publish, as one command that refuses everything except the right one.
#
# Publish stays the owner's action: no automation in this repository runs this script —
# ui/src/design/docs-consistency.test.ts drives it, always without `--for-real` and with
# `curl` and `npm` stubbed off PATH — and from the second release onward the `npm` job in
# .github/workflows/release.yml publishes with fields rewritten from the build's own
# outputs. This script is for the *first* publish —
# the one npm forces to be by hand, because a trusted publisher cannot be added to a
# package that does not exist — which is exactly the publish where every field is whatever
# somebody typed. CONTRIBUTING.md § Releasing is the runbook; this is its checks made
# mechanical, in its order.
#
# The bare command is the rehearsal: every guard runs, `npm publish --dry-run` runs, and
# nothing is sent. `--for-real` is the only spelling that acts outward, and it has to be
# the only mode on the line.
set -euo pipefail

cd "$(dirname "$0")/.."

usage() {
  echo "usage: packaging/publish-npm.sh [--dry-run | --for-real]" >&2
  echo "The bare command and --dry-run are the same rehearsal: every check, no send." >&2
}

# Empty rather than "rehearsal" so a mode that was asked for can be told from the default
# — the two are the same behaviour and a different fact, and only the second flag on a
# line can contradict the first. It becomes "rehearsal" after the loop, which is what
# keeps a forgotten flag harmless.
MODE=""
ASKED=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    # Accepted so the rehearsal can be asked for by name. It is also the default, so a
    # publish can never be the result of a forgotten flag.
    --dry-run) ASKED="rehearsal" ;;
    --for-real) ASKED="publish" ;;
    *)
      usage
      exit 2
      ;;
  esac
  # Both spellings on one line is a contradiction, and resolving it by argument order is
  # the failure this refuses: a command that still reads as the rehearsal it was recalled
  # from would send the package, and npm does not unpublish a version cleanly. Refused for
  # the reverse order too — `--for-real --dry-run` silently downgrades an explicit publish
  # and leaves the owner believing a release went out.
  if [ -n "$MODE" ] && [ "$MODE" != "$ASKED" ]; then
    echo "packaging/publish-npm.sh was given both --dry-run and --for-real." >&2
    echo "Those ask for different things and this script does not pick one: a line that" >&2
    echo "reads as a rehearsal would publish, or an intended publish would quietly not." >&2
    echo "Run one of them, with the other spelling removed rather than appended." >&2
    exit 2
  fi
  MODE="$ASKED"
  shift
done
MODE="${MODE:-rehearsal}"

echo "==> The package's own promises"
# prepublishOnly runs this again inside npm; running it first puts its refusal — including
# the one about CHANGELOG.md's ## Unreleased entries, which is the publish order enforced
# rather than described — before any network call instead of after four of them.
node packaging/npm/check-manifest.js

echo
echo "==> One version, read live from every file the release moved"
# ui/src/design/docs-consistency.test.ts holds these same four readings against each
# other, and the owner runs this outside the suite: a check that lives only in a test is
# prose at publish time.
VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)"
TAURI_VERSION="$(node -p 'require("./crates/tervin-app/tauri.conf.json").version')"
PKG_VERSION="$(node -p 'require("./packaging/npm/package.json").version')"
MANIFEST_VERSION="$(node -p 'require("./packaging/npm/manifest.json").version')"
if [ "$TAURI_VERSION" != "$VERSION" ] || [ "$PKG_VERSION" != "$VERSION" ] || [ "$MANIFEST_VERSION" != "$VERSION" ]; then
  echo "The four files a release takes its version from do not agree:" >&2
  echo "  Cargo.toml                          ${VERSION}" >&2
  echo "  crates/tervin-app/tauri.conf.json   ${TAURI_VERSION}" >&2
  echo "  packaging/npm/package.json          ${PKG_VERSION}" >&2
  echo "  packaging/npm/manifest.json         ${MANIFEST_VERSION}" >&2
  echo "npm publishes the third, the launcher downloads what the fourth describes, and" >&2
  echo "the first two are what the release was built from. Published now, this package" >&2
  echo "is named after a build it does not install." >&2
  exit 1
fi
echo "all four say ${VERSION}"

echo
echo "==> The published checksums, read rather than typed"
# Each sha256 in manifest.json is a claim about a line in the release's own SHA256SUMS.txt.
# This is a transcription check, not a trust chain — whoever could rewrite the release
# rewrites both sides of it — and it exists because the runbook already says "read it rather
# than typing it" and a sentence cannot refuse. What it catches is the one hand-publish
# mistake nothing structural can see: a digest pasted from the wrong row, the wrong
# release, or the wrong clipboard, which bin/tervin.js then turns into a package that
# downloads and refuses on every machine, in a version npm will not unpublish cleanly.
BASE_URL="$(node -p 'require("./packaging/npm/manifest.json").baseUrl')"
SUMS_URL="${BASE_URL}SHA256SUMS.txt"
if ! SUMS="$(curl -fsSL "$SUMS_URL")"; then
  echo "Could not read ${SUMS_URL}." >&2
  echo "Until that file answers, every sha256 in packaging/npm/manifest.json is typed" >&2
  echo "rather than read, and this script does not publish typed digests." >&2
  exit 1
fi
# An empty artifacts table would skip this loop entirely; check-manifest.js above has
# already refused that shape, so an empty loop here means every artifact was checked.
while IFS=$'\t' read -r PLATFORM FILE SHA; do
  # shasum writes `<digest>  <name>` and prefixes the name with `*` in binary mode; both
  # spellings are one line whose second field is the name.
  PUBLISHED="$(printf '%s\n' "$SUMS" | awk -v f="$FILE" '{ name = $2; sub(/^\*/, "", name); if (name == f) { print $1; exit } }')"
  if [ -z "$PUBLISHED" ]; then
    echo "${SUMS_URL} has no line for ${FILE}, so the release this package points at" >&2
    echo "never published that artefact. The launcher's download would be a 404." >&2
    exit 1
  fi
  if [ "$PUBLISHED" != "$SHA" ]; then
    echo "manifest.json and the release disagree about ${FILE}:" >&2
    echo "  manifest.json (${PLATFORM}): ${SHA}" >&2
    echo "  SHA256SUMS.txt:              ${PUBLISHED}" >&2
    echo "One of them describes a different file. bin/tervin.js verifies downloads" >&2
    echo "against the first, so published like this every install fetches the artefact" >&2
    echo "and then refuses it." >&2
    exit 1
  fi
  echo "  ${PLATFORM}: ${FILE} matches the published line"
done <<ARTIFACTS
$(node -p 'Object.entries(require("./packaging/npm/manifest.json").artifacts).map(([platform, artifact]) => [platform, artifact.file, artifact.sha256].join("\t")).join("\n")')
ARTIFACTS

echo
echo "==> Somebody to publish as"
# The registry's answer, not the config's: an expired token still looks logged in from
# .npmrc, and `npm whoami` is the smallest call that makes npm actually present it.
if ! WHO="$(npm whoami 2>&1)"; then
  echo "npm whoami does not answer:" >&2
  echo "  ${WHO}" >&2
  echo "Run: npm login" >&2
  echo "then run this script again. The publish is the one step that needs the owner's" >&2
  echo "own account (CONTRIBUTING.md § Releasing, step 4)." >&2
  exit 1
fi
echo "npm answers: ${WHO}"

echo
echo "==> The rehearsal"
# What a publish would carry, from npm's own answer. CONTRIBUTING.md § Releasing has the owner
# read four names out of the dry-run's notice text; this is that reading made mechanical —
# from `npm pack --dry-run --json` rather than the notice lines, because the notice is a
# display format that has moved between npm majors and the JSON is the shape npm commits
# to. A parse that goes wrong here refuses rather than passes: an empty list is not the
# expected four.
if ! PACKED="$(cd packaging/npm && npm pack --dry-run --json 2>/dev/null)"; then
  echo "npm pack --dry-run --json failed, so nothing can say what a publish would carry." >&2
  exit 1
fi
FILES="$(PACKED="$PACKED" node -p 'JSON.parse(process.env.PACKED)[0].files.map((f) => f.path).sort().join("\n")')"
EXPECTED="README.md
bin/tervin.js
manifest.json
package.json"
if [ "$FILES" != "$EXPECTED" ]; then
  echo "The tarball npm would publish does not carry exactly the four files the package" >&2
  echo "promises. It would carry:" >&2
  printf '%s\n' "$FILES" | sed 's/^/  /' >&2
  echo "and the package promises:" >&2
  printf '%s\n' "$EXPECTED" | sed 's/^/  /' >&2
  echo "files in package.json and .npmignore are the two answers npm consults; one of" >&2
  echo "them moved. A published version cannot be unpublished cleanly, so this is" >&2
  echo "refused here rather than found on the registry." >&2
  exit 1
fi
echo "the tarball carries exactly: README.md, bin/tervin.js, manifest.json, package.json"

# The dry-run proper: prepublishOnly, the tarball build, and everything npm checks short
# of the send. Kept although every reading above has passed, because it is the same
# command as the real one and rehearsing a different command rehearses nothing.
(cd packaging/npm && npm publish --dry-run)

echo
if [ "$MODE" = "rehearsal" ]; then
  echo "Rehearsal complete: every check passed and nothing was sent."
  echo "The publish itself is: packaging/publish-npm.sh --for-real"
  exit 0
fi

echo "==> The publish"
# npm answers 403 rather than prompting when the account requires two-factor for writes and
# the CLI is holding a token that is not itself 2FA-verified. That is what broke the first
# v0.1.0 attempt and the first v1.0.0 one, both after every check above had passed — the
# script rehearsed a publish it could not perform, which is the one shape of rehearsal worth
# nothing.
#
# Asked for here, immediately before the send, because the code is valid for about thirty
# seconds and there is nothing left to fail in between. Read from the terminal rather than
# taken as an argument: `--otp=123456` on the command line is written to shell history and
# is visible in `ps` for the length of the publish.
OTP=""
if [ -t 0 ]; then
  printf 'npm one-time password, or Enter if this token bypasses 2FA: '
  read -r OTP
  echo
fi

# Redirected and then printed, rather than piped into `tee`. A pipeline's exit status is the
# *last* command's, so `npm publish | tee` reports tee's success and a 403 reads as a clean
# publish — the same trap `.github/workflows/release.yml` documents at its own publish step.
LOG="$(mktemp -t tervin-publish)"
trap 'rm -f "$LOG"' EXIT

set +e
if [ -n "$OTP" ]; then
  (cd packaging/npm && npm publish --access public --otp="$OTP") > "$LOG" 2>&1
else
  (cd packaging/npm && npm publish --access public) > "$LOG" 2>&1
fi
PUBLISHED=$?
set -e
cat "$LOG"

if [ "$PUBLISHED" -ne 0 ]; then
  echo >&2
  echo "The publish did not happen, and nothing partial was sent: npm builds the tarball" >&2
  echo "and sends it in one request, so after a refusal the version does not exist." >&2
  echo >&2
  # Two 403s, and they need opposite fixes. Told apart rather than described together,
  # because the first attempt at v1.0.0 hit one and the second hit the other, and a message
  # covering both sent the reader back to the answer they had just finished trying.
  if grep -qi "bypass 2fa\|two-factor" "$LOG"; then
    echo "npm refused because the account requires two-factor authentication for writes." >&2
    echo >&2
    echo "  - Run this again and enter the code from your authenticator at the prompt." >&2
    echo "    A blank answer sends no --otp at all, which is what a bypass token wants." >&2
    echo "  - Or use a token that bypasses 2FA. Bypass cannot be added to an existing" >&2
    echo "    token, so that means a new one." >&2
  elif grep -qi "may not perform that action" "$LOG"; then
    echo "npm accepted the credentials and refused the action, so this is the token's" >&2
    echo "scope rather than its validity — \`npm whoami\` answering proves only the first." >&2
    echo >&2
    echo "For a package that does not exist yet, that is almost always the whole cause: a" >&2
    echo "granular access token is scoped by picking packages from a list of the ones you" >&2
    echo "already have, and a name nobody has published cannot be on it. Such a token can" >&2
    echo "never authorise the first publish of a new name." >&2
    echo >&2
    echo "  - A granular token with Read and write on *all* packages, or" >&2
    echo "  - a classic Automation token, which carries full write access and bypasses 2FA." >&2
    echo >&2
    echo "Scope it down to tervin alone after this publish, when there is a tervin to" >&2
    echo "scope it to — or delete it outright and use trusted publishing, below." >&2
  else
    echo "npm's own error is above. This script has nothing to add to it." >&2
  fi
  echo >&2
  echo "Trusted publishing is the answer for every release after this one, and cannot be" >&2
  echo "the answer for this one: npm will not accept a publisher for a package that does" >&2
  echo "not exist yet." >&2
  exit 1
fi

echo
echo "Published as ${WHO}. Two follow-ups on the accounts, so this stays the last hand"
echo "publish (CONTRIBUTING.md § Releasing, step 4):"
echo "  - npmjs.com > tervin > Settings: add a GitHub Actions trusted publisher for"
echo "    repository QuintinBotes/tervin, workflow release.yml"
echo "  - gh secret delete NPM_TOKEN --repo QuintinBotes/tervin"
echo
echo "Then run npx tervin on a machine that has never run Tervin — docs/MANUAL-TEST.md"
echo "§11 has the box, and it asks for the version that starts, not for an exit code."
