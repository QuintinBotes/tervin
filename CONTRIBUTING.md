# Contributing to Tervin

Thanks for looking. This document is short on ceremony and specific about the two
things that are genuinely unusual here: the honesty rule and the testing standard.

> **In development.** Tervin v1.1.2 is released, and the local data formats it ships are
> explicitly not stable, so there is still no compatibility to preserve. That makes this
> the best time to change something badly designed: a pull request that replaces a
> decision is more welcome now than it will ever be again.
>
> The branch is a hundred commits past that tag and no release carries them, so a
> reviewer reading a claim against an installed Tervin will be reading the wrong build.
> `CHANGELOG.md`'s open section is the difference. `npx tervin` is on the registry and
> hands over v1.0.0, which is behind even the tag — § Releasing below is the order that
> was not followed, and `packaging/npm/check-manifest.js` now refuses the publish that
> would repeat it.

## Getting set up

```sh
pnpm install --frozen-lockfile
pnpm app                       # dev, hot reload
cargo test --workspace         # the Rust suite
pnpm exec vitest run           # the UI suite
```

`pnpm`, not `npm`: the lockfile is `pnpm-lock.yaml` and `packageManager` pins the version,
so installing with `npm` ignores both and writes a `package-lock.json` beside them. Only
the install step is a real defect — `npm run app` and `npx vitest` do work against a pnpm
tree — but one command shape that reproduces the lockfile is worth more than two that
half do. `pnpm typecheck` needs it either way: the script body is `pnpm typecheck:ui &&
pnpm typecheck:e2e`.

Builds with Rust 1.82, the MSRV `Cargo.toml` declares, and Node 20+. Verified on Rust
1.97.1 and Node 22, which is what CI runs; the lower bounds are declared rather than
exercised. Unix-like OS, and macOS is the tested platform.

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before a substantial change. It
explains why the boundaries are where they are, which will save you from a
well-intentioned refactor that removes a constraint on purpose.

## The honesty rule

> Tervin never claims a capability it does not have.

This is not a style preference; it is the product. A pull request that makes Tervin
look more capable than it is will be declined even if the code is good.

Concretely:

- **Do not upgrade a capability on the strength of configuration.** A capability
  becomes `Supported` when something has been observed working, not when it has been
  set up. If you cannot observe it, it stays `Partial` with a note saying why.
- **`Unsupported` requires a reason, `Partial` requires a note.** The type gives each
  a field for one and does not check it — `CapabilityLevel::unsupported("")` compiles.
  What enforces it is `every_capability_a_runtime_declares_absent_says_why` in
  `crates/tervin-app/tests/capability_surface.rs`, which walks every field of every
  adapter the app registers and fails on a blank one. Do not write "not supported":
  write what the user should do instead.
- **Never present an observation as a gate.** If Tervin can see an action but not
  stop it, `enforceable` is false and the UI says "observed".
- **Do not drop what you cannot classify.** Emit `runtime.unclassified` and keep the
  raw payload.
- **Do not add a code path that sends anything the user did not attach.** No
  scrollback, no file contents, no environment. This holds for local endpoints too:
  they feel safe, which is what makes the temptation real.

## The testing standard

**Test against the real thing, or say plainly that you did not.**

Mocks are allowed for things that are genuinely external and slow, but not for the
thing under test. If you are writing a terminal feature, drive a PTY. If you are
writing a protocol adapter, speak the protocol over a real pipe or socket.

Every bug this codebase has had in its riskiest areas was found by a test like that
and missed by review. Some of them:

- `permissions()` took the same non-reentrant lock twice in one struct literal.
  Temporaries live to the end of the statement, so it deadlocked. Found by a test
  calling it.
- `shutdown()` called `AsyncWrite::shutdown` on a child's stdin, which does not close
  the descriptor. The agent never saw EOF and outlived the session. Found by a test
  asserting the process was gone.
- A cancelled model turn hung forever if the server went quiet, because the cancel
  flag was only checked when a chunk arrived. Found by a test with a stalling server.

### Writing a good test here

- **Name it as a claim about behaviour.** `a_denied_permission_is_actually_denied`,
  not `test_permissions`. The name should tell a reader what breaks if it fails.
- **Assert the thing that matters, not the thing that is easy.** "The gate ran" is
  weak. "The command did not execute and the agent was told why" is the claim.
- **Say why in a comment when the reason is not obvious.** Especially for a constant,
  a bound, or a defensive branch. `// A killed process has no exit status of its own`
  is worth more than the line it sits above.
- **Prefer a failing assertion message that diagnoses.** Include the actual value.

### Opt-in tests

Anything needing network, credentials, or a paid API is gated behind an environment
variable and skipped by default:

```sh
TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- the_real_cli_honours_a_refusal
```

Tests that need an absent binary return early rather than failing: a contributor
without `vim` installed should not see a red suite.

## Code style

`cargo fmt` and `cargo clippy` before pushing. Beyond that:

**Comments explain why, never what.** `// increment the counter` above `n += 1` is
noise. `// Removals must remove: an empty CLAUDE_CONFIG_DIR is an empty path, not an
absent one` is the reason the line exists and stops someone "simplifying" it back into
a bug.

**Match the surrounding code.** Comment density, naming, and idiom vary a little by
crate. Follow the file you are in.

**Constants carry their reasoning.** Every bound in this codebase has a comment
explaining the number. If you add one without a justification, it will be asked for.

**No emoji in the interface.** See [docs/DESIGN.md](docs/DESIGN.md); it is an
instant reject.

## Pull requests

- One concern per PR, and one per commit where the vocabulary lets you. A refactor and
  a fix in the same diff cannot be reviewed.
- **Expect some changes to be atomic.** The consistency tests bind a module to the
  document that names it, a registered command to its caller, an export to its consumer,
  and the six status notices to one version — so a change touching several of those moves
  in one commit or the tree is red in between. Split what separates, keep the rest whole,
  and name the binding tests in the message. CLAUDE.md's Style section lists them.
- Say what you verified and how. "Tested manually" is not a verification; "drove
  `vim` through the change and the alternate-screen assertions still pass" is.
- If you removed a constraint, say why it was safe. Several of them look arbitrary
  and are not.
- If something is unverified, write it in the PR. That is always acceptable;
  discovering it later is not.

## Releasing, and publishing to npm

Both of these lived in documents that are no longer in the tree. They are kept here
because two machine-checked guards read them, and because they are the two procedures
whose cost of being got wrong is a package on a public registry that cannot be cleanly
unpublished.

**The order is forced rather than preferred.** `packaging/npm/package.json` downloads a
release artefact rather than carrying one, so publishing and then not republishing makes
`npx tervin` work mechanically while handing the caller an older build. A route that works
and delivers something old is worse than an absence, because an absence does not pretend.

**That is not hypothetical any more, and v1.1.0 made it worse rather than better.**
`tervin@1.0.0` was published by hand on 2026-08-24, and v1.1.0 was meant to end the drift:
`release.yml` builds the three thin-binary packages and publishes them over OIDC. On
2026-08-28 that step failed — `npm pack --json` printed a shape the builder could not read
— so the tag shipped every other route and left this one alone. `npx tervin` now fetches
the 1.0.0 bundle while every other route hands over 1.1.0, three releases apart. The step that stops a *repeat* is mechanical rather than
remembered: `packaging/npm/check-manifest.js` reads `CHANGELOG.md` and refuses the publish
while entries sit above the newest version heading, because those entries are this
project's own statement that the release the package points at is one the tree has moved
past. It cannot help with a version already up — nothing can, cleanly — so the only fix
for the gap that exists is to cut a release and run step 2 against it.

1. **Cut the release that carries the work.** `packaging/release.sh` builds, tests and
   prints every checksum; tagging is what makes `.github/workflows/release.yml` upload
   the assets and `SHA256SUMS.txt` beside them. The npm job in that workflow is
   `needs: build` for this reason — a package pointing at assets that do not exist yet
   is a broken `npx` for however long the gap lasts.
2. **Bring the six status notices up to the release that just happened.** This step is
   not optional housekeeping — skipping it turns main red, and not on the commit that
   caused it.

   `ui/src/design/docs-consistency.test.ts` reads the released version out of
   `Casks/tervin.rb`, deliberately: the release workflow writes that file, so the version
   in it is one that was built, checksummed and uploaded rather than one somebody is
   part-way through preparing. Six documents open with a status notice and every one of
   them has to name it — `README.md`, this file, `CLAUDE.md`, `SECURITY.md`,
   `docs/AGENTS.md` and `docs/ARCHITECTURE.md`.

   Step 1's tap job commits `Casks/tervin.rb` and `Formula/tervin.rb` and nothing else,
   with `[skip ci]`. So the moment it lands the tree is inconsistent and CI is not
   watching. `[skip ci]` defers the failure; it does not avoid it. The next push to main
   — somebody else's, on an unrelated change — is the one that goes red, which is the
   worst place for this to surface and the reason the step is written down here rather
   than left to whoever notices.

   **Do it as a PR that is open and approved before the tag is cut, and merge it as soon
   as the tap commit lands.** The window is minutes rather than none, and that is the
   trade being made on purpose. The two alternatives are worse: having the workflow
   rewrite the notices means a YAML job editing prose, and these notices carry claims —
   which routes are behind, how far the tree is past the tag — that are not a version
   substitution and cannot be sed'd correctly. Writing them ahead of the tag is worse
   still, because then the documents announce a release for the minutes before it exists,
   which is the exact failure `releasedVersion()` reading the cask was built to prevent.

   The notice is not the only thing to move. `CHANGELOG.md`'s open section becomes the
   new version's, and step 3 is blocked until it does:
   `packaging/npm/check-manifest.js` refuses a publish while entries sit above the newest
   version heading, on the grounds that those entries are the project's own statement
   that the tree has moved past the release the package points at.

   Write that paragraph carefully. The word this project uses for a changelog's open
   section is one of the six phrasings `DENIALS` in `docs-consistency.test.ts` treats as
   a document claiming Tervin has never shipped, and the rule reads the whole flattened
   file rather than skipping code spans. That is not a bug to route around — it is the
   guard doing its job with no way to tell the two senses apart — so name the mechanism
   instead of the section, the way the sentence above does. This paragraph exists because
   the first draft of this step tripped it.
3. **Point `packaging/npm/` at that release.** Both files, and seven readings between
   them: `package.json`'s `version`, and in `manifest.json` the `version`, the tag inside
   `baseUrl`, each architecture's `file`, and each architecture's `sha256`. The digest is
   published beside the artefact, so read it rather than typing it:

   ```sh
   V=0.2.0   # the tag that was just released
   curl -fsSL "https://github.com/QuintinBotes/tervin/releases/download/v${V}/SHA256SUMS.txt"
   ```

   Both architectures take the same universal tarball, so both `sha256` fields carry the
   `Tervin-${V}-macos-universal.tar.gz` line from that file.
4. **Rehearse.** One command, and the bare spelling *is* the rehearsal:

   ```sh
   packaging/publish-npm.sh
   ```

   It runs every check in order and sends nothing.
5. **Publish.** The same command with the one flag that acts outward:

   ```sh
   packaging/publish-npm.sh --for-real
   ```

   It reruns the whole rehearsal first — the real publish is always behind a passing one
   — and ends with `npm publish --access public`. `--dry-run --for-real` in either order
   exits 2 and sends nothing, because a line recalled from history with a flag added
   still reads as the rehearsal it was.

Afterwards, add a GitHub Actions trusted publisher on npmjs.com for repository
`QuintinBotes/tervin` and workflow `release.yml`, then `gh secret delete NPM_TOKEN`. The
order is forced: npm will not accept a trusted publisher for a package that does not
exist, so the first publish is a hand one and every publish after it comes from the
workflow. **The first publish happened and this step has not been observed to follow it** —
`tervin@1.0.0` carries no provenance attestation, which is what a token publish looks like
from outside; whether the publisher was added since is not something this repository can
see, and `npm/README.md` § The one-time setup is the three steps in full.

`npm/` and `packaging/npm/` are two different channels and the runbook above is
`packaging/npm/`'s, which is the one on the registry. `release.yml` publishes `npm/` — three
packages carrying thin binaries — and neither platform package is up yet, so the next tag
publishes a package shaped nothing like the one a caller has installed.

### Signing and notarising, once the certificate exists

`.github/workflows/release.yml` carries the whole path and no credential to run it with, so
supplying these six secrets is the only remaining step. Until then every release is the
unsigned build, and the workflow says so in the log rather than leaving it to be discovered
at launch.

Each half is all or nothing. Three set out of three signs; none out of three builds unsigned;
anything between stops the release, because a mistyped secret name must not be
indistinguishable from a decision to ship unsigned.

```sh
# The Developer ID Application certificate, exported from Keychain Access as a .p12 with
# its private key. `security find-identity -v -p codesigning` prints the identity string.
base64 -i DeveloperID.p12 | gh secret set APPLE_CERTIFICATE --repo QuintinBotes/tervin
gh secret set APPLE_CERTIFICATE_PASSWORD --repo QuintinBotes/tervin
gh secret set APPLE_SIGNING_IDENTITY --repo QuintinBotes/tervin

# An App Store Connect API key with the Developer role, from Users and Access → Integrations.
# Apple lets you download the .p8 once. APPLE_API_KEY is the ten-character key id and
# APPLE_API_ISSUER the issuer UUID, both printed on that page beside the download.
gh secret set APPLE_API_KEY --repo QuintinBotes/tervin
gh secret set APPLE_API_ISSUER --repo QuintinBotes/tervin
gh secret set APPLE_API_KEY_P8 --repo QuintinBotes/tervin < AuthKey_XXXXXXXXXX.p8
```

A key rather than an app-specific password: it is revocable on its own, carries only the role
it was issued with, and is not the credential to the Apple ID that owns the program. The
workflow writes the `.p8` into `$RUNNER_TEMP` at mode 0600 and deletes it in a step that runs
`if: always()`, so a failed build does not leave it behind.

Then check the release rather than the log, because the two commands below are what Gatekeeper
itself consults and the release page is written from their answers:

```sh
spctl -a -vvv -t install /Applications/Tervin.app
xcrun stapler validate Tervin-macos-universal.dmg
```

The first should say `accepted` and `source=Notarized Developer ID`; `source=Developer ID`
without the first word means the build is signed and Apple never saw it. The second should
say the validate action worked, and it is a separate fact — a notarised bundle can sit inside
a disk image that never got the ticket stapled to it, and a browser reads the disk image.

Expect the first notarised release to be slow. Apple's initial review of a new app can take
hours; later submissions are usually minutes, and this job inherits GitHub's six-hour ceiling
either way.

### The digests, recorded against the artefact each was taken over

Three 64-character strings that differ nowhere a reader's eye stops, and the way a wrong
one gets shipped is by pasting the neighbouring line's. So they are recorded by artefact
name, and `ui/src/design/docs-consistency.test.ts` holds `packaging/npm/manifest.json` to
the row for the file it says it downloads. A rule asking only whether a digest appears
*somewhere* would accept the DMG's in the npm manifest, and every other guard on that
path sees 64 lowercase hex characters and agrees.

**A number nobody wrote down observing is configuration.** When you prepare a release,
download the asset, run `shasum -a 256` over it, and put the artefact's name and what
came back into this table in the same edit that puts the digest in the manifest.

| Artefact, as the file is named where it is downloaded | sha256 | Recorded | Pinned in |
| --- | --- | --- | --- |
| `v1.1.2.tar.gz` | `a2457311e25a84e989b80fa2b389b07192358dbb8e6614b187d5511efc988b38` | 2026-08-29 | `Formula/tervin.rb` |
| `Tervin_1.1.2_universal.dmg` | `139151f3e74c69aadbfb9ccaafdc0c7f78f9f5a33e2ae9eecc10fe60c55c191d` | 2026-08-29 | `Casks/tervin.rb` |
| `Tervin-1.1.2-macos-universal.tar.gz` | `254e8ddf23b232b10594ae769bb18fac3cbcff20f277f6776f30a037be1f46f8` | 2026-08-29 | `packaging/install.sh`, `packaging/npm/manifest.json` |
| `v1.1.1.tar.gz` | `e0d41c219fd451138323cb54f9955d8dca732c4ee3d95346762f4c2ce829c55e` | 2026-08-29 | `Formula/tervin.rb` |
| `Tervin_1.1.1_universal.dmg` | `d1c7696157aaed42e75c3c7d7149f665a3dc518db32741238f620616c0965706` | 2026-08-29 | `Casks/tervin.rb` |
| `Tervin-1.1.1-macos-universal.tar.gz` | `0aaf2f11ea4a60d884d5eebf5aeda64e589c6c813b45d57ae3c0d278bb868960` | 2026-08-29 | `packaging/install.sh`, `packaging/npm/manifest.json` |
| `v1.1.0.tar.gz` | `258eb96a9cff8e2528cf8a01cd274e8151698a90dfd69d552585df3c1e08379e` | 2026-08-28 | `Formula/tervin.rb` |
| `Tervin_1.1.0_universal.dmg` | `a95901f925874591b1c21c57df5a47b3f3e6eaa76ef7abbabb7b4c188d293efc` | 2026-08-28 | `Casks/tervin.rb` |
| `Tervin-1.1.0-macos-universal.tar.gz` | `ff5a4c6c8642353ac5674610be1ffd10d5bab8c6158ef3c7ea00fe017a818e0c` | 2026-08-28 | `packaging/install.sh`, `packaging/npm/manifest.json` |
| `v1.0.2.tar.gz` | `87be5368aff8e69c814fc47aa2a7a1f4a627a6a860f8d6eb931bcd4ccb72b226` | 2026-08-26 | `Formula/tervin.rb` |
| `Tervin_1.0.2_universal.dmg` | `6f8e48f78d02d885194191de2b10f55e9d9ddc3edf7ef80ae975888fab2884e0` | 2026-08-26 | `Casks/tervin.rb` |
| `Tervin-1.0.2-macos-universal.tar.gz` | `71cd5775b30e9cc24e25a5ab695706df69bf9dd013bc802402bc4a0831df96b1` | 2026-08-26 | `packaging/install.sh`, `packaging/npm/manifest.json` |
| `v1.0.1.tar.gz` | `0bef36fba273737f6bbe5cf4984cc5189840a011bcc2aeab3210b2ef03a84083` | 2026-08-25 | superseded |
| `Tervin_1.0.1_universal.dmg` | `263c4d58404f685154829858c23a833762f1c96796c1f73c582dfc1aaa6915b9` | 2026-08-25 | superseded |
| `Tervin-1.0.1-macos-universal.tar.gz` | `12f097c92c7bfa5394b6f277e001655d2876bcdc49c20adf8e15080b631d9c2d` | 2026-08-25 | superseded |
| `v1.0.0.tar.gz` | `44479e411be9e2754c8fedf00d1ef8dbf8e13fa139e8358687a5c8d7435e43d0` | 2026-08-24 | superseded |
| `Tervin_1.0.0_universal.dmg` | `6bac3c99779d62a47ffdaeba16275fb6d3ad04995f34bb985e4cd773a696a759` | 2026-08-24 | superseded |
| `Tervin-1.0.0-macos-universal.tar.gz` | `abdbd50eb23203f562a35fd936a2114d841fe39ac0aa3f505441decf8cb4f6f6` | 2026-08-24 | superseded |
| `v0.1.0.tar.gz` | `837efbe8137138fb8f9f5807a13965cf676c94e7803cca3ad3867afbf923c650` | 2026-08-18 | superseded |
| `Tervin_0.1.0_universal.dmg` | `11e296e265fd14ad24591f99d32685cc39686182c439ef55bb9b63dad64c5ca8` | 2026-08-18 | superseded |
| `Tervin-0.1.0-macos-universal.tar.gz` | `21a287103f9b1e0e836f2fe709321adf17392f67028a1b1687117f9749ffc107` | 2026-08-18 | superseded |

The 1.1.1 rows were taken on 2026-08-29, after the release had published. The source
tarball was downloaded and hashed with `shasum -a 256` and its answer compared against
what `Formula/tervin.rb` pins; the dmg's and the universal tarball's were read from the
release's own `SHA256SUMS.txt` and the dmg's compared against `Casks/tervin.rb`. Both
Homebrew files are written by the release workflow from the build's own checksums, so
those are two readings that did not come from me. They agree.

The 1.1.0 rows were taken on 2026-08-28, after the release had published, and each rests
on two readings rather than one. The source tarball and the universal tarball were
downloaded and hashed with `shasum -a 256`; the source's digest was then compared against
what `Formula/tervin.rb` already pinned and the dmg's against `Casks/tervin.rb`, both
written by the release workflow from the build's own checksums, and all of it against the
release's own `SHA256SUMS.txt`. They agree. The digest the GitHub API reports was looked
for as a third reading and is not exposed on this release, which is the one way these rows
are weaker than the 1.0.2 rows below them.

The 1.0.2 rows were each downloaded and hashed on 2026-08-26, after the release had
published: `shasum -a 256` over the fetched file, then compared against the release's own
`SHA256SUMS.txt`, against the digest the GitHub API reports for the asset, and against
what `Formula/tervin.rb` and `Casks/tervin.rb` already pinned. Four readings, three of
them from a source other than the file itself, and all four agreed. They were recomputed
independently on 2026-08-28 — the same three digests, from a fresh download — which is
recorded here because two checks two days apart is stronger evidence than one, and
because a digest that changed between them would have meant a re-uploaded asset.

The 1.0.1 rows were taken the same way the 1.0.0 rows above them were, and the
distinction between the three is the point of recording them separately. The npm
tarball's was **recomputed over the downloaded file** — `curl` the asset, `shasum -a 256`
it, compare — because that digest is the one a caller verifies against and reading it
from the same page as the download would prove nothing; the archive was also listed to
confirm it holds a `Tervin.app/`. The DMG's was read from that release's own
`SHA256SUMS.txt` and checked against what the release workflow independently wrote into
`Casks/tervin.rb`. The source tarball's is GitHub's own archive of the tag, taken from
`Formula/tervin.rb`, and has not been recomputed here.

The 1.0.0 rows say `superseded` in the last column rather than being deleted. Nothing
pins them any more, and that is exactly what the column now records: a digest that was
correct when written and is no longer what any file in this tree is asking a caller to
verify against.

## Reporting a bug

Include the platform, the shell, and whether shell integration was active. For
anything involving an agent, include the runtime and whether the permission gate was
reported as live: the two failure modes look identical from the outside and that
detail separates them.

Security issues go to [SECURITY.md](SECURITY.md), not the issue tracker.
