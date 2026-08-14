# Resume here

Written 2026-08-14, mid-run, because the session was about to drop. Everything needed to
pick the work back up is in this file or in the repository; nothing important lives only
in a chat log.

## Where the work is

Branch **`v1`**, 12 commits ahead of the last released tag. Nothing has been pushed and no
pull request exists — that was deliberate and remains the default.

**11 of 25 specs landed.** Tests went from **705 Rust / 342 vitest** at the start to
**1026 Rust / 1275 vitest**, all green, with `cargo fmt`, `cargo clippy -D warnings` and
`tsc` clean at every commit.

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
| 11 | Five-zone IA and the inspector | **was running when the session dropped** |

Specs 12–25 are queued, in the order `ORDER.json` gives.

## First thing to do on resuming

**Spec 11 was mid-flight.** An agent killed mid-`Edit` has left a half-written file before
— once as a raw NUL byte at offset 7700 of `FileExplorer.tsx`, which made the whole file
binary to `git` and `grep` so `git diff` printed "Binary files differ" and grep-shaped
scans skipped it in silence.

```sh
git status --short                 # anything uncommitted is spec 11's partial work
for f in $(git ls-files 'ui/src/**' 'crates/**'); do
  LC_ALL=C grep -qP '\x00' "$f" && echo "NUL: $f"
done
export PATH="$HOME/.cargo/bin:$PATH"
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```

If the tree is dirty and the suite is red, discard rather than repair: spec 11 re-runs
cleanly from `ba1198f`-era state and a half-applied slice is harder to reason about than
an absent one.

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
   missing. Still open — queued as slice 11.5b in spec 16.

## Still open, needing a person

- **The GitHub repo description and topics** are empty. Wording is drafted in the chat log
  but this is public-facing, so it was left for the owner.
- **Spec 16 slice 11.5b** — the PATH defect above. There are three separate `which()`
  implementations and they must be fixed together.
- **CI has never run the e2e lane.** The job exists and carries a comment saying nobody has
  read a run of it. Green having executed no scenario is worse than no job.
