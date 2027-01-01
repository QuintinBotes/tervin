# Feature Specification: A project on another machine

**Feature Branch**: `design-spaces-remote` (cut from `origin/v3-p4-models` at `3f571fb8`)
**Created**: 2026-12-26
**Status**: Approved by the owner on 2026-12-26 with the recommended answers to Q1 to Q9. Slice 1 is built, see
[plan.md](plan.md) and [tasks.md](tasks.md); slice 2 is built for a kept shell, less what
[its plan](../remote-read-931/plan.md) leaves out; slice 3 is built for the Board, less what
[its plan](../remote-board-931/plan.md) leaves out; slice 4 is built for one line at a time in a kept
shell, less what [its plan](../host-lines-931/plan.md) leaves out; slice 5 is not.
**Input**: issue #931: "Open a whole project on a remote machine." What cmux does is read from its shipped
guide, not tried, and no code was copied.

## In short

A person names a machine from their own `~/.ssh/config` and a folder on it. Tervin works there through their own
`ssh`. **It installs nothing there.** Shells are kept alive by that machine's own `tmux`. Every surface either
shows that machine, or says it is showing this Mac.

The first slice is only the shells: open one on a host, lose the connection, press Reconnect, and it is the same
shell. Files, Git and search come after it, read only. Agents there stay "not gated by Tervin".

## What the owner has already decided

From spec 045's questions, answered 2026-12-10 "as the default says". They bind this spec.

| Task | Answer |
|---|---|
| 045 T030, a Tervin gate on the host | "not built; 'wait' is the host CLI's own prompt holding in the pane" |
| 045 T031, an ungated Run in the Ledger | "yes, marked 'not gated by Tervin', with no gated-action rows" |
| 045 T032, tmux or a Tervin daemon there | "tmux; a daemon needs a Linux build, which is not claimed" |
| 045 T033, may Tervin push for the person | "no" |
| 048 T042, a pane outside the project | "shows its directory and no branch" |

## What happens today

| Fact | Where |
|---|---|
| An SSH pane is a local `ssh` child. When it ends the pane says "Disconnected", the status `ssh` gave, and offers a **new** session. The sidebar says "The session to X has ended", which Tervin did not see: it saw `ssh` end | `ui/src/components/TerminalPane.tsx:7913-7919`; `ui/src/lib/strings.ts:437` |
| A Task can run on a host: its agent in the host's `tmux`, reached by `ssh` in control mode. A lost link there says control mode ended, and claims no exit | `crates/tervin-app/src/remote.rs:1-16`, `:879`; `ui/src/lib/store.ts:9644-9666` |
| That attach over `ssh` has one caller, the Task's Reconnect. In Connections, "attach as tabs" reaches only this Mac's `tmux` | `remote.rs:946`; `crates/tervin-app/src/tmux_cc.rs:216-234` |
| The project root is one local path for the whole process. About 190 places read it | `crates/tervin-app/src/state.rs:1236`, `:1831` |
| Focusing an SSH pane leaves the root alone. So Files, Git and Review go on showing a project **on this Mac** beside a remote shell | `store.ts:8081-8087` |
| Tervin moves no files and says so | `crates/tervin-app/src/connection_profiles.rs:524-529` |
| The pane daemon runs on macOS; Linux is not built | `README.md:168`, `:180` |

### Three gaps found while reading, for the security review

All three are read from the code and not reproduced.

- **G1. A silent SSH pane is judged as this Mac.** A pane's machine is `local` until its shell reports another
  one (`crates/block-engine/src/builder.rs:425-436`, `:707-721`). A pane started as `ssh build-1`, where the
  far shell reports nothing, stays `local`, in the Mac folder it was opened from. A line a tool submits there
  is then judged with that folder's project (`crates/tervin-app/src/ctl.rs:2274-2284`), and a project's allow
  rule may speak for it (`crates/tervin-app/src/project_rules.rs:501`). SECURITY.md says an allow "never
  decides for a pane on another host". #659 fixed this only for a pane that does report. This is worth its own
  fix, before and apart from this feature.
- **G2. A Task's pane on a host is not marked remote.** Its folder is the host's (`store.ts:9571`) and it
  carries no `remote` (`:9568-9583`). Focusing it asks this Mac about that path. If the same path exists here,
  the project root moves to it.
- **G3. The control stream has no size limit.** Tervin reads until a newline and keeps every line of a reply
  (`crates/session-manager/src/tmux_control.rs:656-661`, `:205-226`). A hostile host can fill the Mac's memory.

## Approaches

| | A. Plain `ssh` and the host's `tmux` | B. A Tervin helper on the host | C. Mount the folder here (sshfs) |
|---|---|---|---|
| Put there | Nothing. `tmux` and `git` must already be there | A program, started and updated by Tervin | Nothing |
| Shells survive | Yes, `tmux` holds them | Yes | No: they are a separate problem |
| Files, Git, search | Fixed read commands over `ssh` | Fast, and it can watch files | Every surface works unchanged, wrongly |
| Rules | Decided on the Mac. Only what goes through Tervin is judged | Could gate an agent there, as a second evaluator on a machine Tervin does not control | A remote path looks local, so everything is judged as this Mac |
| What a hostile host gains | Lies and bytes | The same, and a protocol to attack | Its Git settings and links are read by programs on the Mac |
| Cost | Slower. No file watching. `tmux`'s limits | A Linux build, versions, updates, uninstall | Little code, and unsafe |

cmux documents B: it installs its terminal daemon on the machine, copies agent profiles across and starts the
agent daemon. It opens no public port and needs key sign-in.

**Recommended: A.** The owner chose `tmux` for 045 for the reason that still holds. Its parts exist and are
tested against a real `sshd` on loopback (`crates/session-manager/tests/tmux_control.rs:452`,
`crates/tervin-app/tests/task_on_host.rs`). C is refused outright. B is worth asking again only if A's reading
proves too slow in slice 2, or if the owner wants a gate on the host. It would need its own spec.

## Surface by surface

"Slice" is when it starts to work. Until then a surface that goes on showing this Mac shows its sentence above
it, for as long as a pane on `<host>` has focus. `<host>` is the alias.

| Surface | Slice | What it says when it does not work |
|---|---|---|
| Shells | 1 | No `tmux`: "`<host>` has no tmux on the PATH a non-interactive ssh command sees. Install it there and open again." |
| Blocks, triggers, notebooks, workflow steps | no | "Commands on `<host>` are not recorded as Blocks: Tervin has no signed shell hook there." No trigger or step runs there |
| Files: list and read | 2 | "These are files on this Mac. This pane is on `<host>`." |
| Git status and diff, Review (reading) | 2 | "Review reads this Mac's checkout. Fetch a branch from `<host>` to review it here." |
| Text and file search | 2, on a press, never indexed | "Search covers this Mac. Use `rg` or `grep` in the pane on `<host>`." |
| Editing a file; stage, commit, merge | later | "Tervin does not write on `<host>`. Use the shell there." |
| Board | 3, built | The host and the folder stand above the list. Reached while a kept shell there has focus |
| Specs | no | "This Board belongs to the project on this Mac." A Spec is read from a folder here |
| Agents as Threads | no | "An agent here runs in the shell. Tervin does not gate or record it." |
| Rules rating, approvals | with the first thing Tervin itself runs there | Said on the approval: the machine, the folder there, and that aliases there were not read |
| Agent waiting, notifications | no | "Tervin cannot see when an agent on `<host>` is waiting." |
| History | Runs of Tasks on a host only, as today | "Nothing is recorded from shells on `<host>`." |
| Graph, code map, Usage, knowledge search | no | "Covers this Mac only." |
| Browser preview | no | "`localhost` in this pane is `<host>`, not this Mac. Forward the port in Connections." |
| `.tervin/` of the remote project | 2, its deny and ask rules only | "Read from `<host>`. Its allow rules are not used." |
| Connections, Settings, Diagnostics | 1 | They describe this Mac, and list the machines with kept shells |

## Requirements

### Where a thing is

- **FR-001** A place is this Mac with a path, or an alias with a path. A remote path is never stored in
  `project_root` or passed to a function that opens a path on the Mac. A command with no remote form refuses.
- **FR-002** A pane's machine is set by Tervin when it opens the connection. Nothing the pane prints can change
  it back to this Mac. This closes G1 and G2 for these panes.
- **FR-003** Every pane there names the alias in its header, always, in words. A path or `localhost` address it
  prints opens nothing on the Mac.

### Losing the connection

- **FR-004** When the link ends, each pane says: "Not connected to `<host>`. Last heard at 14:02. Tervin
  cannot see that shell now." It never says exited, ended, finished or running. Today's strip, "keeps
  running under tmux" (`TerminalPane.tsx:7812-7814`), is true of a local `tmux` and too strong for another
  machine, which may have rebooted.
- **FR-005** Reconnect is one press for one machine. Nothing connects at launch, on wake or on a timer (045
  FR-004). It first checks that the host key is still one recorded when the shell was opened, as 045 does
  (`remote.rs:836-861`). A host whose key this Mac does not know is refused at Open: connect to it once in an
  ordinary pane and check the key there.
- **FR-006** "Live" is said only when `tmux` there listed the session on this connection. An exit status is
  "as tmux on `<host>` recorded it". A session not listed is "no longer on `<host>`; no exit was observed".
- **FR-007** The replay marks where it ends, and names a gap where `tmux`'s history was exceeded, as 045 does.

What survives: a dropped link, a closed lid, a quit or a crash of Tervin. What does not: a reboot there, that
machine's `tmux` ending, or an administrator's policy that ends a person's processes at logout. Closing a pane
leaves its shell running, as it does today (`tmux_cc.rs:517-535`), so there is also **End shell on `<host>`**.

### Rules

- **FR-008** What the person types in the pane is theirs, as over `ssh` today. It is not judged.
- **FR-009** Until FR-010 is built, Tervin puts no line there itself: no `ctl` submit, trigger, step or saved
  command that runs. This is what happens now, by three separate routes: `ctl` lists only panes that are not
  `tmux` ones (`state.rs:2190-2208`), a named pane the registry lacks is refused
  (`commands.rs:4342-4356`), and a pane with no Blocks takes no steps (`ui/src/lib/steprunner.ts:52-60`). It
  needs a test that holds it, not three accidents.
  Since slice 4: a line is refused unless it went through FR-010, by `remote/line.rs`. A trigger is still refused.
- **FR-010** When Tervin runs or releases a line there, it is judged on the Mac, for that machine:
  - the machine is the alias, from FR-002; the folder is the one `tmux` reports there;
  - project, worktree and home are paths **there**, compared as text. The Mac's disk is never asked about
    them. Today `policy.rs` resolves an action's folder on this disk whatever its machine is
    (`crates/rules-engine/src/policy.rs:423-428`, `:946-956`), so this is a change to a protected surface;
  - the Mac's aliases are not applied. Today they are, for any pane (`ctl.rs:2401-2409`);
  - a deny or ask rule applies wherever it can match. An allow rule does not, unless the person wrote it for
    that machine;
  - "always allow" is not offered. Each approval is for once.
- **FR-011** The fixed read commands of slice 2 are Tervin's own and are listed to the person at Open. They are
  a closed list in one file, and no text from the host or a project becomes part of a command except as one
  quoted word (`tmux_control.rs:824-868`).
- **FR-012** An agent started there is "not gated by Tervin". Nothing on the host decides for the person. The
  holder of spec 056 is a process on this Mac and changes none of this.

### What is put on the other machine, and how the person agrees

**Nothing is installed.** No program, hook, terminfo entry, key, token, agent profile, setting or environment
variable. Tervin's shell hook is not offered. If `tmux` is missing, Tervin names it and stops.

What Open does there, in full: it makes one `tmux` session named `tervin-<id>`, whose shell starts in the chosen
folder. It writes no file itself; `tmux` keeps its own socket, and the shell its own history, as any shell there.

The person agrees on a sheet, before anything is sent, that shows:

1. the alias, what `ssh` resolves it to, and the host key's fingerprint;
2. the exact command line and the exact script, byte for byte, as 045's preview does (`remote.rs:1565`);
3. the sentence: "Creates one tmux session on `<host>`. Installs nothing. It keeps running until you end it.",
   and that it ends too if the host restarts or ends the person's processes when they sign out.

Open sends those bytes and no others. A changed host key shows the sheet again.

### Credentials, and what leaves the Mac

- **FR-013** No credential is copied. Sign-in is the person's own `ssh`, by a key or their agent. Tervin adds no
  `-A`, and clears the child's environment to six names (`tmux_control.rs:914-925`), so no variable crosses.
  There is no terminal to ask in, so a password or a key's passphrase prompt cannot be answered; the sentence
  says to add the key to `ssh-agent` first.
- **FR-014** A `ForwardAgent yes` in the person's config would let the host use their keys while connected. Not
  copied, but nearly as bad. A project connection turns agent, X11 and port forwarding off (Q4).

| Leaves the Mac | When |
|---|---|
| The script on the sheet: folder, session name | On Open |
| What the person types, and the pane's size | While connected |
| The read commands, with the path or words asked for | Slice 2, on that press |

Nothing else: no file, scrollback, environment, prompt or rule. In slice 2 what comes back is held in memory. It
is not indexed, stored, or offered to an embedder or an agent. `SECURITY.md`'s table and
`nothing_leaves_this_machine.rs` gain a row in the same change as the code.

## What a hostile machine could do to the Mac

| It could | What stops it, or does not |
|---|---|
| Print anything, such as a false "Tervin needs your Mac password" | Nothing stops the text. The header always names the machine |
| Write the Mac's clipboard, raise a banner, or set a link | Control-mode bytes go straight to the pane and do not pass the code that acts on those requests (`commands.rs:2207-2209`, against `:1676`). Keep that, with a test. A link still needs a click |
| Claim to be this Mac, to borrow its rules or grants | FR-002 |
| Forge a finished command | No Block forms: a mark needs a secret this shell was never given |
| Send an endless line, file or listing | G3 today. Every read needs a limit and a time, and says when it cut something off. Before slice 1 |
| Use a file name or a branch name as a command | Read back as text; sent again only as one quoted word, or refused (FR-011) |
| Name a path that also exists on the Mac | FR-001: never opened here |
| Run a program on the Mac through Git settings, hooks or filters | Approach A runs Git **there**. Approach C is refused for this. Fetching a branch is 045's route and unchanged |
| Lie about files, status, exits or what is running | Not preventable. Shown as that machine's report, never as Tervin's observation |
| Use the person's keys through a forwarded agent | FR-014 |
| Attack `ssh` itself or the terminal's parser | Not addressed here. The same risk as an SSH pane today |

And the reverse: a program running as the person on the Mac can use their `ssh` already. This adds no new key, but
a list of kept shells tells it where to look. Anyone with the same account or root on the host can join the
`tmux` session and read or type in it.

## The first slice: a shell on a host that is still there

From a host's row in Connections: **Open a shell that stays**. Choose a folder, read the sheet, press Open.

**In**: one shell per press; the sheet; Reconnect after a lost link and after a relaunch; End shell; a list of
kept shells per host (alias, folder, session, host key, last heard); G3's limits; the sentence "These are files on
this Mac" on Files, Git and Review while such a pane has focus.

**Out**: files, Git, search, agents, Blocks, splits inside the remote session, and any line Tervin types itself.

**It touches** `tmux_control.rs` (limits, `ssh` options), `tmux_cc.rs`, `remote.rs` (its host-key and script parts,
shared rather than copied), new IPC commands, the Connections panel, the lost-link strip, and SECURITY.md. The IPC
surface is protected. No database schema step: the list is `kv` rows, as 045's per-host setting is.

It is useful alone: today a closed lid ends a remote shell unless the person set up `tmux` by hand. It is safe
alone because Tervin only connects, draws and passes on what is typed.

### User stories

**US1 (P1). My shell is still there.**
1. **Given** a kept shell running a build, **when** the link is cut and I press Reconnect, **then** the same
   process is there, and its output follows the replay with nothing doubled.
2. **Given** I quit and reopened Tervin, **then** the shell is listed with when it was last heard, and no machine
   was contacted.
3. **Given** the machine rebooted, **then** I read "no longer on `<host>`; no exit was observed".

**US2 (P1). I know what will happen there first.**
1. **Given** the sheet, **then** nothing has been sent, and what Open sends equals what it shows.
2. **Given** no `tmux` there, **then** I am told, and nothing was made there.

**US3 (P1). I am never shown the Mac as if it were that machine.**
1. **Given** a kept shell has focus, **then** Files, Git and Review say they show this Mac.
2. **Given** the same path exists on both, **then** focusing the pane moves nothing.

### Success criteria

All against the loopback `sshd` and a real `tmux`.

- **SC-001** The `ssh` client is killed. Thirty seconds later the shell's process id there is unchanged, and no
  sentence on the pane says exited, ended, finished or running.
- **SC-002** The bytes that reached the host at Open equal the sheet's.
- **SC-003** The files under the host account's home folder are the same before and after Open, except what its
  own shell and `tmux` configuration write.
- **SC-004** `ctl`, a trigger and a workflow step each fail to put a line in the pane, with a sentence.
- **SC-005** A host that sends a line with no end is cut off at the limit, and the pane says so.

## Later slices

2. Files, Git status and diff, and search there, read only. Starts by measuring one read over a real network.
   **This is the first slice that is "a project".**
3. The remote folder's Tasks on the Board, on 045's launch.
4. Writes there, and lines Tervin releases, with FR-010 built and reviewed first.
5. An agent there gated by Tervin. A spec of its own: it reverses 045 T030.

## Questions for the owner

| | Question | Recommended |
|---|---|---|
| Q1 | Plain `ssh` and the host's `tmux`, or a helper? | **Plain `ssh`.** As decided in 045 |
| Q2 | May Tervin ever install something there, `tmux` included? | **No.** It names what is missing |
| Q3 | Reconnect by itself after the Mac wakes? | **No, a press.** The shell waits either way |
| Q4 | Turn agent, X11 and port forwarding off here even where the person's `ssh` config turns them on? | **Yes.** It means a connection of its own, not one shared with other `ssh` commands, so a second sign-in where one is needed |
| Q5 | May Tervin type and run a line there: tools, triggers, steps? | **No**, until FR-010 is built and reviewed. Then each asks every time |
| Q6 | May the remote project's `.tervin/` allow anything? | **No.** Only deny and ask |
| Q7 | May text read there be stored or indexed on the Mac? | **No**, memory only |
| Q8 | End a kept shell after some time? | **No.** It could be a long build. The list shows each one, with End |
| Q9 | Fix G1 now, apart from this? | **Yes.** It is about SSH panes people use today |

## Tried on a second machine

2026-12-31, with `crates/tervin-app/tests/real_host.rs` and a stand-in agent, on virtual machines on one Mac.

- **Ubuntu 24.04.5, tmux 3.4: works.** A Task, a kept shell, the reads and the Board. An ended run often has
  neither a status nor a signal there: that tmux can miss that its process ended, and Tervin then says so.
- **Logout there.** `KillUserProcesses` is off. A session was still there 20 seconds after the last `ssh`
  connection closed. That account lingers (`loginctl`: `Linger=yes`); one that does not was not tried.
- **Alpine 3.23, tmux 3.6: worked**, on BusyBox. Its `pgrep` has no `-g`, so a launch with "Pause the run" should be refused there.
  That refusal was tested here with a stand-in `pgrep`, and not on Alpine.
- **tmux 2.6 and 2.9a: typing does not work.** They know no `send-keys -H` and refuse the size Tervin gives.
  What was typed into a run's pane was dropped and nothing said so, so a start on a tmux older than 3.0 is refused
  with its version.
- **tmux 3.0a, 3.2a and 3.3a: not verified.** Built from source on Alpine. By hand, all three take `send-keys -H` and the
  size. The runs of the whole test file say nothing about them: a 2.6 server that an earlier run had left still answered.
  With that server gone, the kept-shell test passed on 3.3a. Nothing else was run on them.

## Not verified

- Nothing was run. G1, G2 and G3 come from reading; none was reproduced.
- The oldest `tmux` this works with. Whether a distribution other than Ubuntu 24.04 ends `tmux` at logout.
- How fast one read is over a real network, and so whether approach A is good enough for slice 2.
- That turning forwarding off, with a connection of its own, leaves every setup able to connect: jump hosts,
  security keys and one-time codes.
- That no other route types into a control-mode pane (FR-009), or that no other code acts on its bytes. Three
  routes and one path were read, not all.
- The count of project-root readers is a text search, tests included.
