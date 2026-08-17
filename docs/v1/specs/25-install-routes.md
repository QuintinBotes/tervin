# Every install route in the README actually works

> Runs last, after the security sweep. It is the only spec that can only be done on a
> finished artefact, and the only one whose exit criterion is a machine that has never run
> Tervin.

## Context

`docs/MANUAL-TEST.md` §11 already states the rule this spec exists to enforce:

> **Every install route in the README actually works, or is not in the README.**

It does not hold today. The README lists seven routes and orders them best to worst, and
the state of them is:

| Route | Today |
|---|---|
| `curl … install.sh \| sh` | Verifies the published checksum. Installs **v0.1.0**. |
| `npx tervin` | **Does not work.** Never published — `HANDOFF.md` records the token authenticating and then 403ing because the account requires 2FA for writes, and npm deprecating the tokens that bypass it. |
| `brew install --formula tervin` | Needs `brew tap quintinbotes/tervin <url>` first, which the README explains further down than the command appears. Pinned to `v0.1.0`. |
| Build from source | Works. |
| `cargo install --git …` | Unverified — no one has run it since the workspace grew a daemon binary. |
| `brew install --cask tervin` | Pinned to `v0.1.0`. |
| `.dmg` from a browser | Pinned to `v0.1.0`. |

So **every route that installs rather than builds delivers a version from before this
roadmap started** — without the corners, the typeface, the daemon, the completion driver,
or the seven defect fixes. The README is accurate about the *mechanism* of each route and
silent about the fact that what arrives is months stale.

This was found by the owner hitting it: `brew install --formula tervin` failed, and the
answer — tap first — is in the README but below the command.

## Slices

### 25.1 — Verify what a route actually delivers, on a machine that has never run Tervin
The check `MANUAL-TEST.md` describes is not "does the command exit 0". It is: run it, open
the result, and confirm the version is the one intended and the app starts.

The second half matters more after this roadmap than before it, because the app now spawns
a **daemon**. A route that installs the app binary and not its supervisor produces a
terminal that opens and cannot start a pane — an install that passes every check anyone
would think to write, and does not work.

*Exit:* a table, one row per route, saying what version arrived and whether the window
opened. A route that cannot be tested from here says so and names what would be needed.

### 25.2 — The `cargo install --git` route, which the daemon may have broken
The workspace now produces more than one binary. `cargo install --git` installs binaries
from a crate, and the README does not say which crate or what you get. If the daemon needs
to be on `PATH` beside the app, this route is either incomplete or needs a sentence.

*Exit:* the route either works and the README says exactly what it installs, or it is
removed with the reason.

### 25.3 — Tap before install, in the order a reader meets them
`brew install --formula tervin` appears above the `brew tap` line that makes it work. That
ordering cost the owner a failed install. Put the tap first, or make the formula line
self-contained.

*Exit:* someone reading top to bottom and pasting in order succeeds.

### 25.4 — Decide the npm route rather than leaving it described
`npx tervin` has been documented-but-broken since before v0.1.0. Two honest endings, and
either is better than a third release with the same paragraph:

- **Publish it.** Blocked on the owner's account, not on code: `npm login` needs a TTY, so
  the first publish is by hand, then trusted publishing for
  `QuintinBotes/tervin/release.yml` and `NPM_TOKEN` deleted. This spec cannot do that half.
- **Remove it from the README** until it works, and say in `HANDOFF.md` that the pipeline
  is written and unrun.

*Exit:* the README describes no route that does not work. If the route stays, it stays
because it was published.

### 25.5 — A release that carries this work
Every install route points at `v0.1.0`. Cutting a release is the owner's call and outside
this spec, but the *readiness* is not: the formula, the cask, the installer's checksum
manifest and the npm package all embed a version, and each is a place the next release can
silently disagree with the others.

*Exit:* one place holds the version, or a test asserts the four agree. `SHA256SUMS.txt` is
still produced in the same CI run as the artefacts it describes.

### 25.6 — Say what a stale route delivers, until it is not stale
Until a release carries this work, the README should say plainly that the installable
routes deliver v0.1.0 and the current work is on a branch. That sentence is deleted by the
release, not by this spec.

This is the honesty rule applied to distribution: a route that works mechanically and
delivers something months old is a route that works, described misleadingly.

*Exit:* the status notice names the gap between what the README describes and what the
routes install.

## What this spec must not do

**Do not publish anything.** No `npm publish`, no release tag, no push. Every outward step
is the owner's, and this spec's job is to make each one safe to take rather than to take
it.

**Do not strip a Gatekeeper attribute.** `SECURITY.md` is explicit that nothing Tervin
ships will ever tell someone to run `xattr -d com.apple.quarantine`, because teaching that
reflex is worse than any dialog. If a route produces a warning, the answer is a different
route or an honest sentence.
