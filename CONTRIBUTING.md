# Contributing to Tervin

Thanks for looking. This document is short on ceremony and specific about the two
things that are genuinely unusual here: the honesty rule and the testing standard.

> **Tervin v2.2.0 was the last published release, and the local data formats are explicitly
> not stable**, so there is no compatibility to preserve. That makes this the best time to
> change something badly designed: a pull request that replaces a decision is more
> welcome now than it will ever be again.
>
> The repository is private and built from source: this tree builds v2.2.0 with
> `pnpm app:build`, and the `curl` installer, Homebrew and the `.dmg` were removed on
> 2026-09-01. `main` is ahead of that tag and no release carries the difference, so a
> reviewer checking a claim against an installed Tervin will be reading the wrong build.
> `CHANGELOG.md`'s open section is what the two differ by. The count used to be written
> out here and rotted: it said a hundred while the tree was at fourteen.

## Getting set up

```sh
pnpm install --frozen-lockfile
pnpm app                       # dev, hot reload
sh scripts/libghostty-vt.sh    # once, before cargo is run on its own
cargo test --workspace         # the Rust suite
pnpm exec vitest run           # the UI suite
```

`pnpm`, not `npm`: the lockfile is `pnpm-lock.yaml` and `packageManager` pins the version,
so installing with `npm` ignores both and writes a `package-lock.json` beside them. Only
the install step is a real defect — `npm run app` and `npx vitest` do work against a pnpm
tree — but one command shape that reproduces the lockfile is worth more than two that
half do. `pnpm typecheck` needs it either way: the script body is `pnpm typecheck:ui &&
pnpm typecheck:e2e`.

`scripts/libghostty-vt.sh` downloads the terminal library the pane daemon links, checks its
sha256 and does nothing when it is already in place. `pnpm app`, `pnpm app:build` and
`pnpm e2e` run it. `cargo clean` removes it, and the build then says to run it again. To link
a copy of your own, point `GHOSTTY_VT_LIB_DIR` at the folder holding `libghostty-vt.a`.

Builds with Rust 1.90, the MSRV `Cargo.toml` declares, and Node 20+. Verified on Rust
1.97.1 and Node 22, which is what CI runs. Rust 1.90 is exercised by `cargo +1.90 check
--workspace --all-targets`, a type check rather than a build or a test run; Node 20 is
declared rather than exercised. Unix-like OS, and macOS is the tested platform.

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

## Releasing

There is no release process: the app is built from source with `pnpm app:build`, and nothing
publishes what that produces. The version in `Cargo.toml` is bumped only when the owner decides
a build is a version, and `ui/src/design/docs-consistency.test.ts` then holds the six status
notices to the number it finds there.

## Reporting a bug

Include the platform, the shell, and whether shell integration was active. For
anything involving an agent, include the runtime and whether the permission gate was
reported as live: the two failure modes look identical from the outside and that
detail separates them.

Security issues go to [SECURITY.md](SECURITY.md), not the issue tracker.
