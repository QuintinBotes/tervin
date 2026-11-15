# Overnight log, 2026-11-14 to 2026-11-15

The owner went to sleep on 2026-11-14 saying: continue overnight, no stopping, questions answered
tomorrow. This is what was decided without them, newest last. Each row is something to confirm or
overturn. Work that needed an answer nobody could give is under "Waiting".

## What actually happened overnight

Very little. The machine slept from about 00:09 to 08:52 and this session slept with it: the git
reflog shows the wave 0 commit at 00:08:50 and nothing again until 08:52:29. The last three rows
below were first written with times around 00:40 to 00:55, which were guesses and were wrong; they
are corrected to the reflog's times. The agents for the redesign's phase 1 and for specs 007 and 008
started at 08:55, not during the night.

## Standing limits kept

- The redesign (spec 048) was approved by the owner at about 00:05 on 2026-11-15 ("redesign is OK do it"), after the plan was put to them. Its four open questions were not answered, so each takes the default below.
- The redesign brief says "Do not commit or push until I ask". Nothing on the redesign branch is committed or pushed; each finished phase is saved as a patch file beside the worktree so a phase can be rolled back.
- No change to the rules engine's policy, approvals or audit, the ledger's seal, a SQLite schema,
  the IPC command surface or the shell hooks without a review on record. The Codex call is still
  refused to this session (the allow rule added on 2026-11-14 does not appear to be loaded), so
  every `[REVIEW]` task is waiting.
- No merge of a pull request that has a review owed.

## Decisions taken

| When | Decision | Why | To overturn |
|---|---|---|---|
| 23:55 | The stopped Overview build was resumed and finished instead of reverted | Reverting meant picking its lines out of files that also hold the day's other uncommitted work. The redesign removes Overview if approved; until then it works | Delete `ui/src/surfaces/overview/` and its rows; the redesign's phase 2 does this anyway |
| 23:58 | Interface work in waves 1 and 2 is skipped overnight; only host-side tasks are built | The redesign replaces the interface those tasks would be drawn in | Say so, and the skipped tasks are built on the current interface |
| 23:59 | Spec 039 (program status) is being built, grammar first from kitty's published document | It needs no review and no owner answer; it stops if no primary source states the wire format | Nothing to overturn unless the parser's source is wrong |
| 00:05 | Redesign question 1, command cards: option A. Cards stay decorations over xterm's grid, restyled to the design, with no folding | It needs no change to the terminal or the host, and the brief forbids changing xterm's behaviour. Option B is a rebuild of scrolling, selection and search | Ask for option B; it becomes its own spec after the redesign |
| 00:05 | Redesign question 2, Usage: listed under More, saying plainly it is not built | Insights was never built, and a renamed absence is still an absence | Leave it out of More until it exists |
| 00:05 | Redesign question 3, features with no place in the design (quick terminal, graph dock, Threads column, prompt history search, the ledger's verification view): each stays reachable from the command palette; nothing is deleted | Deleting a working feature is not reversible by a setting | Name the ones to remove |
| 00:05 | Redesign question 4: the day's interface simplification (one rail, quiet chrome, no gutter) is committed with the rest of wave 0, and the redesign branches from it | The same commit carries the attention, quick terminal, preview and write-path work | Nothing lost either way; the redesign replaces that interface |
| 00:05 | The redesign is built in its own worktree, `../tervin-redesign`, on branch `redesign-shadcn` | The main tree keeps taking wave commits overnight, and the redesign may not be committed | Remove the worktree; the patches hold the work |
| 08:52 | Wave 0 pushed as draft pull request #173. Not merged: review round 3 is owed | The owner allowed pushing and opening pull requests; a merge needs green checks and no review owed | Merge it yourself, or run round 3 |
| 08:53 | Spec 039 built, committed on `wave-3-program-status`, draft pull request #174 stacked on #173. Four protocol defaults taken: only the root record is read; the feature query is not answered; only the state is carried; working, blocked and idle end at the next prompt | The protocol (revision 0.4, superlogical.com, which kitty's page names) is larger than the spec assumed. Each default is the narrower reading | Each is one place in `crates/terminal-core/src/signals.rs` and the spec says which |
| 08:55 | Redesign phase 1 started in `../tervin-redesign`; issue #175 filed | Approved at 00:05 | Stop the agent; the worktree is separate |
| 08:55 | Specs 007 and 008 are being built on `wave-1-models-isolation`: host-side tasks only, nothing behind a review, nothing in `ui/src` | Docker (OrbStack) is on this machine now, so 008's probe and containment checks can be observed | Nothing destructive; containers are named `tervin-test-*` and removed |
| 08:53 | A third attempt to run Codex was refused, after the settings file had reloaded | Recorded so nobody waits for it | Run it by hand; see Waiting |

## Waiting

| What | On whom | Since |
|---|---|---|
| Review round 3 (classifier, write paths, policy plan) | Owner: run `codex exec --sandbox read-only - < docs/superpowers/plans/2026-11-14-r1-review-brief-round3.txt`, or open `/permissions` so the allow rule loads | 2026-11-14 |
| The redesign: a word to commit each finished phase, and a look at each phase in the real window (nobody has seen it) | Owner | 2026-11-15 |
| On-screen checks of the quick terminal, a program banner, the preview window, the simplified rail | Owner | 2026-11-14 |
