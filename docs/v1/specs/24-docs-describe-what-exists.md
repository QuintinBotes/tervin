# Make the documentation describe the product that now exists

> Runs after every feature spec and immediately before the truth pass. The two are
> different jobs and both are needed: **this one adds what is missing, spec 12 corrects
> what is false.** Doing them as one change would mean rewriting a paragraph and
> fact-checking it in the same edit, which is how a wrong number survives a rewrite.

## Context

Twenty-two specs have landed since `v0.1.0` — 41 commits. The documentation has been
updated *locally*, by the slice that touched a file, and never *globally*. The result is
a set of documents that are individually accurate about the things they mention and
collectively silent about most of the product.

Measured against the tree rather than assumed:

| Feature | Mentions in `README.md` |
|---|---|
| Triggers | **0** |
| Workflows / `.tervin/` | **0** |
| Universal search | **0** |
| Onboarding & disclosure levels | **0** |
| Touch ID, menu bar deck, `tervin://` | **0** |
| Debug Bench, Tasks, History surfaces | **0** |

`docs/ARCHITECTURE.md` has never heard of `trigger.rs`, `path.rs`, `explain.rs` or
`macos.rs`. `CHANGELOG.md` carries an `## Unreleased` heading with 41 commits under it.

The README is the file a stranger reads first, and it currently describes a terminal with
Blocks, Threads and Rules — which was true in August and is now a third of what is there.

## Slices

### 24.1 — The README describes the product
Add what shipped, in the README's own register — plain, specific, no adjectives. Triggers,
workflows and notebooks from `.tervin/`, universal search, the completion driver, the
detach/reattach daemon, parallel Threads with worktree isolation, macOS integration,
onboarding and disclosure levels, and the three new surfaces.

**Keep the status notice honest as you go.** It is the most valuable paragraph in the
file precisely because it says what does not work. Linux is now deferred rather than
merely unexercised (`docs/v1/specs/10-linux.md`), and that distinction belongs there.

*Exit:* every feature with a spec that landed appears in the README, and every sentence
in the status notice is still true.

### 24.2 — `ARCHITECTURE.md` knows the crates it has
The document is about *why*, not *what*, so this is not a file listing. Each new module
gets the decision that produced it: why `trigger.rs` matches whole lines in place rather
than re-splitting the stream, why `path.rs` asks a login shell rather than guessing a
prefix, why the daemon holds the PTYs and `terminal-core` grew a client mode, why
`explain.rs` declines rather than truncates.

The crate graph at the top has changed shape — `terminal-core` now contains a daemon and
a protocol — and the diagram should say so.

*Exit:* every module added since `v0.1.0` is either described with its reasoning or
deliberately absent because it needs none, and the graph matches the tree.

### 24.3 — `CHANGELOG.md` for everything under `## Unreleased`
41 commits, written in this project's register: what changed, why, and what it cost.
Group by what a reader would look for rather than by spec number — the spec numbering is
an implementation detail of how the work was scheduled and means nothing to a user.

Several entries are *defects found and fixed*, and those are the most useful ones in the
file: the ACP gate that classified a wrapper instead of the command, the paste warning
that fired after the paste, the tab switch that killed the shell you left, the ten IPC
commands that were never registered, and the PATH lookup that made a released Tervin call
an installed agent missing.

*Exit:* `## Unreleased` describes the 41 commits. No entry claims a capability the
capability model reports as `Partial` or `Unsupported`.

### 24.4 — `CLAUDE.md` matches the repository an agent will find
It is read at the start of every session, so a stale line here is the most expensive kind.
The commands block still says `npm run typecheck`, which now chains two tsconfigs; the
invariants list predates the daemon, the five zones and Paper Chrome; `Activity` and
`InspectorTab` are named nowhere but the rail they described is gone.

Add what this roadmap learned the hard way and is not yet written down for the next agent:
`cargo test --workspace` halts at the first failing binary, so `--no-fail-fast` is the
documented form; `cargo` may not be on a tooling PATH; and a machine sleeping mid-edit can
leave a NUL byte that makes a source file binary to `git` and `grep`.

*Exit:* every command in the block runs, and every invariant listed is still one.

### 24.5 — `AGENTS.md` and `SECURITY.md` carry the new surface
`AGENTS.md` predates parallel Threads, worktree isolation, the `concurrent_turns`
capability and the four-way PATH answer. `SECURITY.md` has had the daemon and the
`e2e` feature added by the slices that built them, but has never been read end to end
against the product as a whole — and it now needs to hold triggers as an unattended
actor, `.tervin/` as untrusted input from a clone, the `tervin://` scheme, and the
enumeration of everything that reaches the network.

*Exit:* both documents describe the shipped shape, and `SECURITY.md`'s Known gaps section
is a list someone could act on rather than a list that has stopped being read.

## What this spec must not do

**Do not fix a number here.** Test counts, the renderer comparison, and the README's
internal contradictions belong to spec 12, which runs next. If you find one, leave it and
say so — two specs editing the same paragraph for different reasons in sequence is
reviewable, and doing both at once is not.

**Do not promote a capability.** The honesty rule applies to prose as hard as to code: if
the capability model says `Partial`, the documentation says `Partial`. The reason each
absence exists is already written in the type; use those words rather than inventing
softer ones.
