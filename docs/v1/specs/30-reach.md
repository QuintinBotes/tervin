# Spec 30 — Reach: an updater, and distribution that actually delivers

Gaps 1, 2 and the installable half of 15 from `docs/v1/research/competitive-review.md`
§3 — the two the review ranks above everything else. The goal the owner set is to make
Tervin the first application people reach for; the review's finding is that today
Terminal.app wins by walkover before Tervin's features are ever seen. Nothing here
touches a refusal: signing stays refused (SECURITY.md, COMPETITIVE-SPEC §5), and this
spec closes the gaps *around* that decision rather than reopening it.

## Slices

### 30.1 — An update check that tells the truth
The only absence in the tree with no stated reason. Build the smallest honest form
first: a check against the GitHub releases API, off by default until consented to in
onboarding/Settings (a network call is a claim the privacy section must cover), showing
"vX.Y.Z is available, you run vA.B.C" with the route-appropriate upgrade command —
`brew upgrade`, the curl line, or "download the new .dmg" — never auto-downloading.
An unsigned app self-replacing is a security decision nobody made; do not make it here.
*Exit:* a real HTTP test against a hand-written server speaking the releases JSON; the
check is off until consented; the sentence shown names the user's own install route
(read from how the binary was installed, or says it cannot tell and shows all routes).

### 30.2 — The Homebrew route, run end to end
The formula was fixed by spec 26 but the route has still never been run as a user would
run it: `brew tap … && brew install --formula tervin` on this machine, from the real
tap. Everything it writes is confined to the Homebrew prefix; report what was installed
and uninstall afterwards. If the tap repo does not exist yet, that is the finding —
document exactly what the owner must create, and verify the generated formula against
the local tap protocol instead. *Exit:* the route observed working, or a precise
owner-action list with everything automatable already done.

### 30.3 — Man page and shell completions for the `tervin` binary
The minor items from gap 15 that ship in the artifact: a `tervin(1)` man page generated
from the real flag table (one source of truth — the clap definitions), and
completions for zsh/bash/fish emitted by the binary itself, installed by the routes
that can (`brew` formula's standard locations; the curl installer prints where).
*Exit:* `man tervin` works after a formula install; completions load in a real zsh; the
flag table and the man page cannot drift (a test compares them).

### 30.4 — The npm publish, made one command the owner can run
Publish stays the owner's action. Make it exactly one verified command: a
`publish-npm.sh` that re-checks the manifest digest, version agreement, `npm whoami`,
and refuses on any mismatch — with a dry-run mode proven in a test against scratch
files. *Exit:* the script red-turns on each guard; README's npx row stays absent until
the owner actually publishes.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```
