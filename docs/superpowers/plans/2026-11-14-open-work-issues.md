# Open work after 2026-11-14, as issues to file

Filed on 2026-11-14 once `gh` was signed in: the open rows as #149 to #172, and specs 034 to 047 as #135 to #148. A row with no number was built before filing. Each becomes one
issue on `QuintinBotes/tervin`; the repository is private, so the security findings may be filed
there. Each names its spec. When an issue is filed, its number goes beside its title here.

Sources: `docs/superpowers/plans/2026-11-14-attention-quick-browser.md` (the plan and two Codex
reviews), `docs/superpowers/plans/2026-11-14-028-stage7-handover.md`, and the audit recorded in
`specs/037-boundary-hardening/spec.md`.

## Features

| # | Title | Labels | Spec |
|---|---|---|---|
| F1 | Browser preview: prove a page cannot reach the host by any transport (Channel fetch included), or move it out of process | enhancement, security | 034 FR-001 |
| F2 | Browser preview: the window, loopback navigation, no persistence, no import **(built as `tervin preview open`, a separate process; F1 is met by construction; no palette entry; the menu came on 2026-12-23)** | enhancement | 034 US1, US2 |
| F3 | #149 Browser preview: an agent's read is attached by the person, single-use and bound **(issue closed)** | enhancement, security | 034 US3 |
| F4 | Quick terminal: a second window with its own entry point and capability, on its own chord **(built, never run in the real app)** | enhancement | 035 |
| F5 | Quick terminal: `main`'s close decision by label, and "in front of you" means any Tervin window **(built)** | bug | 035 FR-006, FR-007 |
| F6 | Attention: the tab marker and ⌥⌘U read one derivation **(built)** | bug | 036 US2 |
| F7 | Attention: the waiting ring is told apart without colour and without resizing the terminal **(built: a dashed ring and a spoken name; not seen on screen)** | bug, accessibility | 036 US3 |
| F8 | Attention: a program's notification as a macOS banner, opt-in, with a title the program cannot write **(built without the pane place or SSH profile, which the host is not told; no real banner seen)** | enhancement | 036 US4 |

| F9 | #150 Quick terminal: run it in the real app (chord delivery, focus-loss hide, second monitor, full-screen space), SC-001 timing, SC-004 pid check, a macOS-table row, the Dock click | verification | 035 |
| F10 | #151 Program banners: send a pane's place and SSH profile to the host (`SpawnRequest`, every attach path) so the banner can say where it came from; see a real banner and a real click **(issue closed)** | enhancement | 036 US4 AS2, AS4 |
| F11 | Program status (OSC 7501): read, drawn as the program's claim, and a blocked report makes the pane one that wants you **(built from revision 0.4, read 2026-11-15; never run in the real app, no program observed emitting it)** | enhancement | 039 US1 to US3 |
| F12 | Program status: run it in the real app (T046), then decide the feature-detection reply, child records (`id=`), and whether `done` and `error` clear on a visit | verification, enhancement | 039 T046, research.md |

## Hardening (spec 037)

| # | Title | Labels | Story |
|---|---|---|---|
| H1 | The classifier rates a wrapped, upper-cased or interpreter-run command as Low **(landed: `f9dfd89` to `6c64f50`; rounds 3 to 6 NO-GO, merged on the owner's decision of 2026-11-16 that nothing rates lower than at `c1a352a`; completeness for git moves to spec 054)** | bug, security | US1 |
| H2 | #152 "Force push" policy misses `git -C … push --force`, `-uf` and `+refspec` **(landed: the push half in #152, the hard reset and clean half on 2026-12-22, `specs/feat-boundary-037/plan.md` part 1)** | bug, security | US1.2 |
| H3 | A committed symlink at `<name>.tervin-tmp` redirects a save outside the project **(landed in `5a8bd6d`; GO in round 7)** | bug, security | US2.1 |
| H4 | `notebook_save` follows committed symlinks **(landed in `5a8bd6d` and the answers to rounds 3 to 6; GO in round 7)** | bug, security | US2.2 |
| H5 | A `tervin://project/…` link can make the home directory the project root **(landed in `5a8bd6d`; GO in round 7)** | bug, security | US2.3 |
| H6 | `writeToPane` accepts a line break, so an insert can run a command **(landed in `5a8bd6d`, `baa2418`, `359965c`; no review on record, brief `2026-11-16-037-review-brief-pane-writes.txt`)** | bug, security | US3 |
| H7 | A workflow step can hide a second command behind `\r` or end bracketed paste early **(landed in `5a8bd6d`)** | bug, security | US3 |
| H8 | Two ACP routes proceed when the arbiter was not answered **(landed in `d9d6ec7`; not put to review, which its message says why)** | bug, security | US4.1 |
| H9 | #153 "Edit and run" leaves an agent's held request waiting forever **(landed: #153 refuses the edit and keeps the request; #138 records the denial of any other edited request, 2026-12-22)** | bug | US4.2 |
| H10 | ~~#154 A "this workspace" grant ignores the directory and the agent~~ **(fixed: a grant is the exact text, the validated place and the runtime actor, and a request whose place cannot be told is not offered one; spec 037 T048, T049, GO in approvals review round 2, part A)** | bug, security | US5.1 |
| H11 | #155 Deleting the newest ledger rows still verifies as intact **(fixed on `fix-ledger-2`: `runs_head` records the last row in each append's transaction and verification reports `end_mismatch`; `a_ledger_cut_at_its_tail_is_named_as_ending_short_of_its_recorded_end`)** | bug, security | US5.2 |
| H12 | ~~#156 Reverting a hunk by index can discard a different hunk~~ **(fixed: a hunk is named by a digest of its repository, file header and bytes, read with `--full-index`, and the host refuses one that no longer names a hunk; a subset's `@@` start is moved to where git must look; spec 037 T054 to T057, branch `feat-review-hunks`)** | bug | US5.3 |
| H13 | ~~#157 Previewing a launch runs `git fetch --all`, absent from the outbound list~~ **(fixed: the launch fetches, the preview does not, and the fetch is listed)** | bug, honesty | US6.1 |
| H14 | ~~#158 Switching the MCP server off does not stop a running `tervin mcp`; its read is unbounded~~ **(fixed: the switch is read for every request and a refused request writes nothing, answered with code 1001; a line is bounded at 1 MiB; spec 037 T062, T063, after mcp-server review round 2)** | bug | US6.2, US6.3 |
| H15 | ~~#159 One blocked PTY write freezes every pane on the daemon connection~~ **(fixed: a writer thread per pane, and input past the bound is refused)** | bug | US7.1 |
| H16 | Synchronized output can be held forever and grow without limit **(landed in `a0feb9a`)** | bug | US7.2 |
| H17 | ~~#160 A stray `Refused` is taken as the answer to a spawn; a child outliving its PTY stalls the registry~~ **(the first fixed with daemon protocol 5; the second not reachable on macOS, where the child is a session leader that holds its terminal while it runs; see plan.md finding 4)** | bug | US7.3, US7.4 |
| H18 | ~~#161 The shell hooks emit raw `$PWD`~~, and a Block's exit status can be forged from the stream **(the second half said in `SECURITY.md`, `e3fb4a1`; the first fixed for the zsh, bash, fish and PowerShell hooks, which percent-encode the directory and check the host, spec 037 T072 to T076 after shell-hooks review round 2; zsh and bash observed, fish and PowerShell by reading only; nushell's title fixed in #212; its own OSC 7 and the forged status stay open, below)** | bug, security | US8 |
| H19 | #162 Blocks, spill files and `audit` are never pruned **(the Blocks half was a document defect: Blocks are kept by policy, `docs/ARCHITECTURE.md` corrected in `809d0a1` and the notebook's copy in `0e92d3c`; aging `audit` is open, below)** | bug | US9.1 |
| H20 | ~~#163 Two processes opening a database one version behind: one fails; the annotation index can double~~ **(fixed: one migration lock, the stamp read and a newer one refused under it, the workspace's index rebuilt under it on every open; a second opener can still fail, by name and having changed nothing, when the lock outlasts five seconds, spec 037 plan.md D5; T082 to T085, GO in stores review round 2, part B)** | bug | US9.2 |
| H21 | `agents.toml`, terminal profiles and notebooks are overwritten in place **(landed: `write_private` in `1cc632c`; the notebook save through US2, GO in round 7)** | bug | US9.3 |
| H22 | #164 Thread events grow without limit in memory, and each one re-renders every pane twice **(landed: the re-render in `6af8118`; the cap, the newest events of a recorded Thread and "Show earlier events" with #138, 2026-12-22)** | bug, performance | US9.4 |
| H23 | The plan notice skips de-duplication **(landed in `5a8bd6d`)** | bug | US9.5 |

| H24 | The six forms round 1's fixes left Low (a function defined then called, brace expansion, a variable as a program word or as git's subcommand, `coproc`, `trap`, an alias) **(closed by the round 2 fixes, `e9fb098`: each is unread and asks; round 3 found all six CLOSED)** | bug, security | US1 |
| H26 | #166 Still rated Low after the round 2 fixes, and Low before the hardening too: wrappers the classifier does not know (`busybox`, `setsid`, `watch`, `flock`, `parallel`, `ssh host …`); environment that runs a program (`GIT_SSH_COMMAND`, `PAGER`); options that run a program (`vim -c '!…'`, `tar --checkpoint-action=exec=`, `ssh -o ProxyCommand=`, `sed …/e`, `git submodule foreach`, `git bisect run`); a variable as an argument (`x=-rf; rm $x ~/y`); abbreviated long options (`git reset --har`); code piped to an interpreter **(#166 closed. Rated again on 2026-12-22 with `rules_engine::classify`: `busybox`, `setsid`, `PAGER` and code piped to an interpreter are Critical; `GIT_SSH_COMMAND`, vim, tar, ssh, sed, `submodule foreach`, `x=-rf; rm $x` and `git reset --har` are High. What is still open is in "Still open from spec 037" below)** | bug, security | US1 |
| H25 | #165 Ordinary commands that ask now and did not before the hardening: `IFS=$'\n' read`, `sort -t$'\t'`, `VERSION="$(git describe)"`, `trap cleanup EXIT`, `alias ll=…`, a function definition, `if (cd x && make); then`, any `case`, `awk -f file`, `find … -exec {} \;` with the braces as the program (High, measured at `e5e12e4`), awk with `/` inside brackets. Whether ordinary work asks too often is to be watched in use; nothing is claimed until it is. Decide which are worth an exemption **(#165 closed; the watch goes on in use)** | follow-up | US1 |

### Still open from spec 037

Each read or run against the code on 2026-12-22 (spec 037 T108). The defects T108 also listed that
have since been fixed are not repeated: the ledger's tail (#155), two processes appending at once
(#208), a CRLF file's hunk (#209), a human denial with no Run (#210), the plan looked for among the
oldest events (#211), nushell's title (#212) and a long Thread's list (#164).

| What | Where it stands |
|---|---|
| `cargo +nightly publish` is rated Low; `cargo publish` is High. The toolchain word is read as the subcommand | a defect, small, no issue yet |
| The classifier parses no foreign language: a command that perl, PHP or awk builds before running it is High and never Critical | by design, said in `SECURITY.md` |
| A `.tervin` save can still be redirected by a directory above it that is swapped for a link while the save runs | said in `SECURITY.md`; closing it means opening each directory by descriptor |
| Any program in a pane can print the marks that set a Block's exit status | #161; needs marks a program cannot copy, a design for the owner |
| nushell's own OSC 7 is not percent-encoded as Tervin's is, so a directory with `%41` in its name is recorded with `A` | plan.md D7; the shell writes it, not Tervin |
| PowerShell's `$LASTEXITCODE` can be stale, so a cmdlet that succeeded can carry an earlier program's status | said in `SECURITY.md`; no change planned |
| `tervin mcp` reads a batch, or any JSON line that is not an object, as a notification and sends no reply | `mcp_server.rs`, `handle`; a defect, small, no issue yet |
| `audit` is never aged | #162; two reviews were NO-GO, spec 037 T077, T078 and T080 |
| Blocks and their spill files are kept until you delete them | policy, `docs/ARCHITECTURE.md` |
| A live Thread of nothing but tool calls is not bounded in memory, since the cap omits no call | said in `docs/ARCHITECTURE.md` |

## Reviews owed

| # | Title | Labels |
|---|---|---|
| R1 | #167 Adversarial review of the classifier diff, the write-path diff and the policy plan (`2026-11-14-037-policy-follows-the-classifier.md`); the Codex call was declined twice, and a third time on 2026-11-14 after the goal was set, at the step that only asks whether `codex` is installed. The owner then ran round 1 (`2026-11-14-r1-review-round1.md`): NO-GO on all three. Fixes are written against it; **round 2 is owed**. *2026-11-16: rounds 2 to 7 are on record. The write paths are GO (round 7); the policy plan is GO (round 4); the classifier merged on the owner's decision after round 6, its completeness moved to spec 054* | review |

| R2 | Seven reviews owed for the rest of spec 037, each a design and correctness review before code: `docs/superpowers/plans/2026-11-16-037-review-brief-{edit-and-run,approvals,mcp-server,shell-hooks,stores,pane-writes,file-writes}.txt`. The coordinating session runs them **(all seven have run)** | review |

## Carried from the spec 028 handover

| # | Title | Labels |
|---|---|---|
| C1 | #168 Codex to confirm the two fixes at the end of `be48840` (`is_line_break`, `encoded` in `absorb_briefing`) | review |
| C2 | #169 Muse's commit review of `56f9162` and `be48840` (quota resets 2026-11-16 00:00 UTC) | review |
| C3 | #170 T043, the Orbit report: blocked on spec 018's `orbit.final/1` fixture | blocked |
| C4 | #171 The handoff edge in the Fleet graph: 028 or 010, the owner's call | decision |
| C5 | #172 A caller for `from_stint` (spec 025) | enhancement |

## Carried from spec 012's reviews

Defects in today's code that 012's reviews found and 012 does not fix, each needing its own plan and
review of a protected surface.

| # | Title | Labels |
|---|---|---|
| K1 | #226 The Ledger can seal an unasked call with an earlier call's decision: `gate_recorded_as` matches by Thread and action text (012 D2; approvals round 1, C3.3) **(issue closed)** | bug |
| K2 | #236 A Rules denial on Claude's hook is sealed as enforced before the hook delivers it, so a late answer leaves an enforced refusal for a call that ran (012 D14; approvals round 2, C2.2) **(issue closed)** | bug |

## Not issues

- Theme import from other terminals: a deliberate v3 deletion (`012d336`). Restoring it is the
  owner's decision to reverse, not open work.
- `tests/e2e/app-launcher.test.ts` fails where `node` is Homebrew's `node@22`, whose binary loads
  `@rpath/libnode.127.dylib` and does not run when copied. CI's Node is one file. Worth a skip with
  its reason, or nothing.
- The September research names "Superlogical" as the session-layer competitor; the 2026-11-14
  survey found no trace of it. `docs/research/2026-09-19-design-parity.md` §6 should be re-checked
  before it is relied on.
