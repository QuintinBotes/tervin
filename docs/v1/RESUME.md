# Resume here

Written 2026-08-14, mid-run, because the session was about to drop, and kept since for
the parts that do not age: how the harness is driven, the traps that cost hours, and the
decisions taken so they are not re-litigated. Everything needed to pick the work back up
is in this file or in the repository; nothing important lives only in a chat log.

**The run it was written in the middle of has since gone most of the way.** The status
this file used to carry — how many commits were on the branch, how many specs had landed,
which one was in flight, which were still queued — was true on the afternoon it was typed
and read as current for weeks afterwards. What that cost was a reader being sent to
restart in the middle of work that had already landed, and being told to discard
uncommitted work that belonged to none of it. Those counts are gone from this file for
the same reason the test totals never went into it, and
`ui/src/design/roadmap-status.test.ts` now fails the build if they come back.

## Where the work is

Branch **`v1`**. Nothing has been pushed and no pull request exists — that was deliberate
and remains the default.

**How much has landed is not written here**, any more than the test totals are.
[`ORDER.json`](ORDER.json) is the roadmap and [`../HANDOFF.md`](../HANDOFF.md) is the
current statement of how far down it the work has got; the totals are in
[`../test-counts.json`](../test-counts.json), generated from a real run and checked by
CI. A number typed into this paragraph is stale by the next commit and reads as current
anyway — this document is the proof of it. What the branch holds against the last
released tag is a question `git` answers and no document should:

```sh
git rev-list --count v0.1.0..HEAD
```

Every spec that landed did so green, with `cargo fmt`, `cargo clippy -D warnings` and
`tsc` clean at its own commit.

The commits below are the first ten specs, recorded here while the run was live. It is
history rather than status — `ORDER.json` and `HANDOFF.md` say what has run since, and
`git log` is the record for the rest.

| # | Spec | Commit |
|---|---|---|
| 01 | Security & hardening audit | `43d65ac` |
| 02 | Token baseline + IBM Plex | `f25b423`, `6b6278b` |
| 03 | End-to-end verification | `9d7c957`, `1f19ccd` |
| 04 | Terminal hygiene | `d32d1c1` |
| 05 | Terminal baseline completion | `d1e5658` |
| 06 | Keybinding customisation | `dde8346` |
| 07 | CLI flag & subcommand completion | `17c889c`, `cc4c106`, `2182819` |
| 08 | Blocks over SSH and subshells | `ba1198f` |
| 09 | Terminal profiles & appearance | `030a3ac` |
| 10 | Input & scrollback parity | `bc0f782` |

## First thing to do on resuming

**Read [`../HANDOFF.md`](../HANDOFF.md) before this section**, because it is the document
that is kept current and this one is not. The roadmap's tail is
the gap-closing programme written from `research/competitive-review.md` §3 —
`specs/30-reach.md`, `specs/31-power-terminal.md`, `specs/36-project-root.md`, `specs/37-agent-surface-truth.md`, `specs/38-feels-native.md` and `specs/39-say-what-it-does.md` — written 2026-08-22 from the owner's first real session with the built app — after `specs/32-automation.md`, `specs/35-zellij.md` and the closing `specs/33-docs-sweep.md` and `specs/34-security-review.md` — which
followed `specs/28-thread-truth.md` and `specs/29-explorer-and-notifications.md`, the
two the owner's first real session produced. None of the tail came from the original
plan, which is why their numbers sit past everything else in
[`ORDER.json`](ORDER.json). Whether they have run is a question `HANDOFF.md` answers and
this file deliberately does not. `docs/v1/` stays in the repository either way — a
specification is the argument for the code that came out of it, and the argument is what
a reader needs when deciding whether a constraint is still worth keeping.

Then find out what state the tree is in. An agent killed mid-`Edit` has left a
half-written file before — once as a raw NUL byte at offset 7700 of `FileExplorer.tsx`,
which made the whole file binary to `git` and `grep`, so `git diff` printed "Binary files
differ" and grep-shaped scans skipped it in silence.

The sweep this file used to print was `grep -qP '\x00'`, and it never worked: the `grep`
macOS ships takes `-P` and matches nothing with it, so the check exited "no NUL found" on
a file that was full of them. Use `grep`'s own "this is not text" instead, which is the
symptom rather than a proxy for it. CLAUDE.md carries the same sweep and explains why the
two failing exits have to be told apart — `1` is binary or empty, `2` is a tracked file
deleted from the working tree, and collapsing them reports an absent file as a broken one.

```sh
git status --short                 # anything uncommitted belongs to whatever ran last
git ls-files -z '*.rs' '*.ts' '*.tsx' | while IFS= read -r -d '' f; do
  LC_ALL=C grep -qI '' "$f"
  case $? in
    1) echo "not text: $f" ;;
    2) echo "unreadable: $f" ;;
  esac
done
export PATH="$HOME/.cargo/bin:$PATH"
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```

Two answers under `not text:` are not damage: a zero-length file, and
`ui/src/lib/markdown.test.ts`, which writes a literal NUL into a `javascript:` URL to
prove the destination is refused.

Uncommitted work is worth reading before it is thrown away. This file used to say to
discard a dirty tree rather than repair it, which was sound advice about one spec that
was in flight on one afternoon and is not advice about a tree in general — by the time
anyone read it, what it offered to discard was finished work.

## How to run the next spec

The harness is in `docs/v1/harness/`, copied out of a session-scoped temp directory
specifically so it would survive this.

```
Workflow({
  scriptPath: "docs/v1/harness/implement-spec.workflow.js",
  args: {
    specPath: "docs/v1/specs/<file>.md",
    specName: "<short-name>",
    repo: "/Users/quintinbotes/Projects/tervin"
  }
})
```

`args` must be a real JSON object. Passed as a JSON-encoded *string* it reached one run as
the literal text `undefined`, and the survey only recovered by reading `ORDER.json` — the
script now throws instead, but pass it correctly.

`retry-slice.workflow.js` re-runs a single slice that died mid-run. Give it the survey's
own `approach` text rather than re-deriving one: on spec 07 the survey had already caught
the spec pointing at a Bridge panel that does not exist until spec 23, and a retry without
that correction would have walked straight back into it.

Read the next spec's file from `ORDER.json` — filename numbers are identifiers, not
positions. `22-token-baseline.md` ran 2nd; `20-design-pass.md` runs 21st.

## Things that will waste your time if you rediscover them

**`cargo` is not on the harness's PATH.** The shell snapshot predates the install. Every
Rust command needs `export PATH="$HOME/.cargo/bin:$PATH"` first. Rust 1.97.1 is installed
(it was absent entirely at the start — eight slices of Rust were written against no
compiler before anyone noticed).

**`cargo test --workspace` stops at the first failing binary**, so every count it prints
may be short. Use `--no-fail-fast`. Four different test totals were published across four
documents and none matched reality.

**The machine sleeping kills agents mid-write.** One died at 17m56s with
`API Error: Your computer went to sleep mid-response` after 47 tool calls. Hold the
assertion for the duration:

```sh
caffeinate -dimsu -t 43200 &        # PreventSystemSleep needs AC power to hold
```

**Do not run `pnpm app` or `tauri dev` while a spec is running.** The watcher restarts the
app on any Rust edit.

**A second agent is working in `.claude/worktrees/tauri-e2e-debug`.** Its branch was
cherry-picked to `v1` as `9d7c957`; the worktree is separate and its files never appear in
this tree's `git status`.

## Decisions taken, so they are not re-litigated

**`bypass` agent mode is never built.** Both design assets specify a fourth mode; the
product refuses it permanently (`README.md`, `COMPETITIVE-SPEC.md` §5). The cycle ships
`plan → ask → auto`. Better still, the design system should stop *enumerating* modes —
the shipped code already reads the set from the adapter.

**Paper Chrome keeps every theme.** `ChromeTheme` is exactly two (Paper, Graphite);
`TerminalPalette` keeps all fifteen ANSI palettes, user-selectable. `terminalBg` leaves
the palette — the well is chrome-owned so a palette cannot break "the well is the darkest
surface". The four light palettes keep their hues and lose only their well background.

**The macOS Keychain is the wrong answer here**, despite looking like best practice.
Keychain item ACLs bind to the code signature; Tervin ships unsigned by decision, and an
ad-hoc signature changes every rebuild, so a stored item either re-prompts forever or
becomes unreadable. Store the variable's *name* and read its value from the environment.

**Nocturne is not the design system.** `_ds/nocturne-*` in the Claude Design project is a
generic scaffold with a blurple accent that violates Paper Chrome's own rule against
purple-blue AI styling. `Tervin Design Spec.md` and the brief are authoritative.

## Defects found in shipped code, none of which any spec asked about

1. **The ACP permission gate passed every command.** The classifier was handed
   `execute {"command":"rm -rf /tmp/x"}` and answered Low — the program it sees is
   `execute`. Fixed in spec 03.
2. **The multi-line paste warning fired after the paste.** xterm's own handler on the same
   element ran first and called `triggerDataEvent` without consulting `defaultPrevented`.
   Fixed in spec 05.
3. **Switching tabs killed the shell you left.** Fixed in spec 04.
4. **Ten IPC commands were defined and never registered**, so six features failed at
   runtime. Fixed in spec 01.
5. **Seven CSS variables were used and defined nowhere** — every overlay rendered at
   radius 0 — and no font had ever loaded. Fixed in spec 02.
6. **The Block tests recorded a timeout as "this shell does not report prompts"** and then
   typed into a shell nobody had observed was ready. Fixed alongside spec 02.
7. **A `.app` launched from Finder cannot see Homebrew** and reports the user's agents as
   missing. Fixed since this was written: PATH resolution is one implementation,
   `crates/tervin-core/src/binaries.rs`, and `session-manager` and `agent-runtime` both
   call into it rather than carrying a `which()` of their own.

## Still open, needing a person

- **The GitHub repo description and topics** are empty. Wording is drafted in the chat log
  but this is public-facing, so it was left for the owner.
- **CI has never run the e2e lane.** The job exists and carries a comment saying nobody has
  read a run of it. Green having executed no scenario is worse than no job.
