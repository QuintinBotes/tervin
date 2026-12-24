# fix-adapter-approvals: plan

Branch `fix-adapter-approvals`, cut from `v3-p4-models` at `29a963ab`. Goal: an agent working
in Tervin is asked before anything that needs approval, and Tervin never approves on the
person's behalf. Each part below touches the approvals surface and gets its own review.

## Part 1: #327, an ACP permission request with no command is answered only by a person

**Today.** `handle_permission` (`crates/agent-runtime/src/acp/mod.rs`) reads `rawInput.command`.
With one, the arbiter is asked about tool `execute` under `Answering::Policy`, and the
assessment is `rules_engine::classify` of the line. With none, the assessment is
`RiskAssessment::benign()` and the arbiter is asked about the agent's `kind` (default `other`)
under `Answering::Policy`. `TervinArbiter` renders that as `other {json}`, which classifies Low,
so step 5 of `RulesEngine::decide` allows it with nobody asked; a standing grant or an allow rule
could answer it too. Whatever an ACP agent receives is its approval. `scf-cli acp` (SCF's
decided bridge) posts it to SCF as the person's decision on a gate such as "merge to main".

Reproduced on this branch with no fix: `a_permission_request_with_no_command_is_held_for_a_person_and_never_allowed_by_rule`
(`crates/agent-runtime/tests/acp_session.rs`), a scripted agent sending `session/request_permission`
with `kind: "other"`, `rawInput: {"gate_type":"merge_to_main","approval_id":"ap-1"}` and
allow_once / reject_once options, answered by a real `RulesEngine` with an Exact allow rule for
the rendered action. Failed with `OUTCOME=selected OPTION=once`.

**Change.**
1. `Conn::decide` takes `answering: Answering` from its caller instead of hard-coding `Policy`.
2. `handle_permission`: Tervin Rules answer under `Answering::Policy` only a request the agent
   labels `execute` whose `rawInput.command` is a string that reads as a command line
   (`rules_engine::split_segments` gives no `unparsed` segment and at least one naming a
   program). Every other request is asked under `Answering::HumanOnce`: no command, a
   non-string one, a blank or half-parsed line (round 1, P1), and a command under any other
   label or none (round 2, P1: `{"command":"echo |"}` under `kind: other`). A request carrying
   a command is still asked about as `execute`, so deny rules match the line; one without is
   asked about under the agent's `kind`.
3. `handle_write` and `handle_terminal_create` pass `Answering::Policy`, unchanged. Those are
   actions Tervin itself performs after its own checks (containment, secret names), not an
   approval the agent takes as given.

Under `HumanOnce` (spec'd in `docs/superpowers/plans/2026-11-05-human-once.md`, already used by
Codex app-server and Muse): a deny rule still refuses; grants, allow rules and the Low pass are
skipped; the request is held `once_only` with `Once` the only scope; `resolve` refuses any other
scope; no grant is made. ACP's `wait: None` holds it until the person answers. The adapter then
selects only the agent's once-only allow or reject option, or `cancelled` (unchanged).

**Not changed, on purpose.**
- The timeline assessment for such a request stays `benign()` (Low, enforceable). It is a
  display of a rating, not an answer; the answer is now the person's.
- The SCF-specific parts of #327 (a ready-made `scf-cli acp` profile, drawing SCF's
  enforcement, Ledger wording "decided for SCF", SCF's "already decided") are not built: SCF's
  shim does not exist yet (SCF #203). The rule here is general, so it holds for that shim and
  every other ACP agent.
- An `execute` request with a readable line is still rated as a shell line under `Policy`; that
  is the existing ACP command gate and its tests (`an_ordinary_command_from_an_acp_agent_still_runs`,
  `an_allowed_permission_never_escalates_to_always`). A command under another label still
  reaches the arbiter as `execute` (`a_command_labelled_delete_is_still_gated_on_the_command_it_carries`),
  now held for a person.

**Tests.** The reproduction above, run for four inputs (no command under `other`; `" "` and
`"echo 'unterminated"` under `execute`; `"echo |"` under `other`), each with an Exact allow rule for the action as
`TervinArbiter` renders it, now passing: the agent receives `OPTION=no` (the hold is
let go unanswered in the test), the arbiter was asked under `HumanOnce`, and the engine holds one
`once_only` request. The other 44 `acp_session.rs` tests are unchanged and pass.

**Docs.** `docs/AGENTS.md`, "How long an agent waits for you": one sentence saying such a request
comes to the person, allow once or deny, and only a deny rule answers it without them.

## Part 2: #201, Claude Code's permission prompt reaches Tervin, and only a person answers it

**Taken out.** Round 3 returned NO-GO with no P1 (two P2s: a wrapper holding stdout open past
the child's exit keeps an open question alive after shutdown; the pre-existing `Holds`
early-answer race), so under the three-round cap the code below is not on this branch. The
design is kept here as reviewed, with R1's live run, for the next attempt.

**Today.** `build_args` (`crates/agent-runtime/src/claude/mod.rs`) passes no
`--permission-prompt-tool`. research.md R1 (Claude Code 2.1.340, Tervin's own arguments): in
`manual` a call the runtime wants approved is refused with `system/permission_denied` "needs
approval", no `can_use_tool` arrives, and nobody is asked. With the flag, `can_use_tool` arrives.
`handle_inbound_control` answers it under `Answering::Policy`: a grant, an allow rule or the
classifier's below-confirmation pass returns `behavior: "allow"`, which the runtime takes as
the person's answer (#201's comment: Codex round 3 on `fix-adapter-issues`, P1 if the flag were
added as-is).

**Change.**
1. `build_args` adds `--permission-prompt-tool stdio` after `--permission-mode`, before
   `--settings`, when an arbiter is wired and the profile's own arguments name no
   `--permission-prompt-tool` (round 1: with no arbiter the bridge could only refuse, taking a
   call from a `PermissionRequest` hook of the person's own that allows it today; a profile's
   own prompt tool would be displaced).
1b. The reader answers a `control_request` in its own task (round 1, P2): a `can_use_tool` held
   for a person stopped the only stdout reader, so an interrupt's acknowledgement was never
   read and `interrupt` timed out. The tasks live in a `JoinSet` the reader owns, so when the
   stream ends (shutdown, or the runtime exiting) a question still open is aborted rather than
   left holding the session's state and publishing a late answer (round 2, P2). That is what
   stopping a Thread mid-approval does on every held route today: the waiter is dropped.
2. `handle_inbound_control` asks the arbiter under `Answering::HumanOnce` instead of `Policy`.
   `wait: None` is unchanged, so the call is held until the person answers. A deny rule still
   refuses on its own; nothing else answers. `Allow` returns `behavior: "allow"` with the input
   unchanged; `Deny` and `Unanswered` return `behavior: "deny"` (unchanged). No
   `updatedPermissions` is ever sent, so the runtime's `permission_suggestions` (an `addRules`
   for the call) are never accepted on the person's behalf.

**Why this order is safe.** Each half alone: the flag without HumanOnce is #201's P1; HumanOnce
without the flag changes nothing, because `can_use_tool` never arrives. Both land in one commit.

**Interaction with the hook.** The `PreToolUse` hook is unchanged: Tervin Rules under `Policy`,
answering only `deny` or nothing. `PermissionRequest` is still answered with nothing, so it
cannot race the bridge with a refusal (R1 saw it fire beside `can_use_tool`, as R14 did). A
call Tervin Rules hold at the hook and the person approves there may be asked again over
`can_use_tool` if the runtime wants approval too: a second question, never an answer nobody
gave. A user's own `PermissionRequest` hook runs beside `can_use_tool` and the runtime takes the
first answer (029 research R14; R1 here): one that allows answers without Tervin, as it does
today without the flag; one that refuses slowly can now be overtaken by the person's own Allow
once. The second is the person answering, not Tervin on their behalf; AGENTS.md says it.

**Known limit.** A `control_cancel_request` the runtime sends for a `can_use_tool` (after an
interrupt) does not retire the held request: the row stays on the sheet, and an answer given
later writes a reply for a request the runtime has dropped. Retiring a hold from the adapter
needs an arbiter API that does not exist; not built here.

**Capability.** `native_permission_bridge` still becomes Supported only when a `can_use_tool`
or a hook is observed; nothing claims more.

**Not established, and not claimed.** Whether `auto` (Tervin's default mode) ever sends
`can_use_tool`: in R1 it ran `touch` without asking.

**Tests** (each fails on today's code): `launch_args_send_the_runtimes_permission_prompt_to_tervin`
(the flag and its value adjacent with an arbiter; absent with none; a profile's own prompt tool
kept), `a_permission_prompt_the_runtime_sends_is_answered_only_by_a_person` (a fake runtime sends
`can_use_tool`; the arbiter is asked under `HumanOnce`), and
`a_permission_prompt_waiting_on_a_person_does_not_hold_up_an_interrupt` (a held `can_use_tool`;
`interrupt` gets its acknowledgement; fails with the handler inline after a 10 s timeout; and
the open question ends with the session, which fails with a detached task).

**Reported, not changed here.** `Holds::hold` checks for an early answer before taking the
`waiting` lock, and `release` stores an early answer when no waiter is registered, so an answer
landing between the two is kept early and never delivered (round 2, P2). It predates this
change and holds every route that waits on a person with `wait: None` (ACP, Codex app-server,
Muse) the same way; it is in `tervin-app`'s hold, not the adapter, and is reported for its own
issue. A live test is not
added: `the_real_cli_honours_a_refusal` stays behind `TERVIN_LIVE_CLAUDE`.

**Docs.** `docs/AGENTS.md`, "What the hook gate cannot do": the bridge paragraph says the
prompt goes to the person, allow once or deny (not "whole": round 1 P2, a `Write`'s content is
not on the sheet), why the flag is passed and when it is not, the possible second question, and
the race with a person's own `PermissionRequest` hook.

## Part 3: #200, an ACP `terminal/create` with an `env` list is declined

**Today.** `handle_terminal_create` rates and asks Tervin Rules about `command` and `args` only,
then applies the request's `env` to the process it spawns. Reproduced on this branch with no fix
(the same claim as the `fix-adapter-issues` reproduction): `git status` with `env` setting
`GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=core.fsmonitor`, `GIT_CONFIG_VALUE_0=<program>`, beside
`git status` with `env: []`; Tervin Rules were asked twice about `{"command":"git status"}`.

**Change** (design 2 of the earlier branch, whose rounds 2 and 3 confirmed it: "The env refusal
is confirmed."). After the container check and the `command` check, before classification, the
timeline's `permission.requested` and the arbiter: `env` absent, `null` or `[]` goes on; anything
else (a non-empty array, an object, a string, a number) is refused with `ERR_REFUSED` and a
sentence saying why and that nothing ran. The code that read `env` and applied it to the child is
deleted, so no `env` is ever applied. The child keeps Tervin's own environment, as a request with
no `env` does today.

**Not changed.** The directory the classifier is handed (`conn.shared.cwd`, not the request's
`cwd`), which the earlier branch's round 2 found is a separate gap that predates #200, and whose
round 3 found the obvious change worse. It is reported for its own issue, not changed here.

**Test.** `acp_terminal_create_applies_an_env_no_classified_line_shows` (`fresh_shell.rs`), which
asserted today's behaviour, becomes `acp_terminal_create_with_an_env_list_is_declined_and_runs_nothing`:
Tervin Rules asked only about the request with no env, one `git status` run, the fsmonitor
program never ran, and the agent's refusal names `env`. Failed before the change with
`left: [{"command":"git status"}, {"command":"git status"}]`.

**Docs.** `docs/AGENTS.md` "What an agent can reach"; spec 054 `tasks.md`'s two references to the
old test.

## Part 4: #214, a hosted write is made from the held project root, by descriptor

**Taken out after round 2.** Round 2 returned NO-GO with four P1s, three of them a rename out of
the project between the last check and a write or a creation, which no design here can close
(see review-214-round2.md). The design is kept here as reviewed.

**Today.** `handle_write` resolves and checks the path (`resolve_in_project`), asks Tervin Rules,
then `create_dir_all(parent)` and `fs::write(path)` by path. Reproduced on this branch with no
fix: `a_directory_swapped_for_a_link_while_a_write_is_approved_writes_nothing_outside`
(`acp_session.rs`, host session): `src/file.md` regular, `escape -> <outside>`, the arbiter
renames `src` to `src.old` and `escape` to `src` while asked, then allows; the write replaced
`<outside>/file.md` (`left: "replaced\n"`, `WRITE=ok`).

**What the earlier branch's three rounds asked of the next design** (#214's comment), and the
answer here:
1. *Pin the root by identity, not by path* (round 3 P1: a link put above the stored root while
   the approval waits redirected every check that walked from the root's path). The root is
   opened once at session start and the descriptor held for the session (`Shared.root_dir`),
   refused if its device and inode are not those `stat` read a moment before, as
   `workspace_dir::hold_root` does (#252). Every walk starts from that descriptor, so nothing
   above the root is ever looked up again.
2. *Write by descriptor, following no link.* After approval, `write_beneath` opens each
   directory below the root with `openat(dir, name, O_DIRECTORY|O_NOFOLLOW)`, making a missing
   one with `mkdirat`, then the file with `openat(parent, name, O_WRONLY|O_NOFOLLOW|O_NONBLOCK)`,
   or with `O_CREAT|O_EXCL` if absent. A link at any component, or as the file, fails the open.
   A non-regular file (a FIFO, a device) is refused after `fstat`. The file is truncated and
   written in place, through its descriptor, only after the check in 3.
3. *A held directory moved out of the project* (round 1). After the walk, before anything is
   made at the file's name, and again once the file is open, the same names are walked from the
   root without making anything and must reach the same parent (and then the same file) by
   device and inode, or nothing is written. This is the sample
   `workspace_dir::open_without_links` takes (#252), and like it is a sample after the open, not
   a watch: a directory moved out and back between the walks is not seen, and nor is one moved
   out between the second walk and the write.
4. *Replace in place, not by rename* (round 3 P1: a rename could replace an outside `0444` file
   that an in-place write cannot open). The write goes through the descriptor of the file that
   was there, so it needs that file's write permission, as today.
5. *Cleanup by identity* (round 3 P2). Nothing is removed on refusal: a name removed after a
   check can be another file by then (this branch's round 1, P1). Directories made on the way,
   and an empty file made before the second check refused, are left, as `create_dir_all` left
   directories when `fs::write` failed.
5b. *Two writes to one new file* (this branch's round 1, P1). Created with `O_EXCL` so a link
   put at the name between the two opens is not followed; on `EEXIST` the file another write
   just made is opened instead, so both succeed as before.
6. *Search-only directories* (round 3 P2: `0300` was declined because the walk opened
   directories `O_RDONLY`). Directories are opened with `O_SEARCH` on macOS (verified on this
   machine: `O_RDONLY` fails on a `0300` directory, `O_SEARCH` opens it and `openat`, `mkdirat`
   and `fstat` work through it), `O_PATH` on Linux.
7. *The "replaced and gone" sentence* (round 3 P2): no such sentence is written; the error says
   what was refused and that nothing was written.

**What remains, said in AGENTS.md.** The checks are samples. A directory the agent moves out
of the project between the last check and the write takes the write with it, as a directory
moved during `workspace_dir`'s read takes the read (#252). No call on macOS confines a write
to a directory tree across a concurrent rename; what this closes is the race #214 names, which
has the whole approval to run in. The write only ever reaches files and directories the walk
found below the held root, never one reached through a link.

**A link at the file's own name** is now refused even when it points nowhere yet. Before, a
dangling `dangling.md -> /outside/new.md` passed `resolve_in_project` (the link does not
canonicalise, so its name is kept) and `fs::write` followed it and made `/outside/new.md`: a
write outside with no race at all (this branch's round 1 read it as a regression for a link to
an absent file inside the project; that case is refused too, as any link is).

**Not changed.** Containment (`resolve_in_project`) and the secret-name refusal still run
before Tervin Rules are asked, on the path, as today. Reads are not changed (they are not held
for an approval). A file inside the project that is a hard link to a file outside it is written
through, as it is today; that predates this issue, needs no race, and is reported separately.

**Tests.** The reproduction above, now `WRITE=error` and the outside file untouched; and
`a_hosted_write_walks_from_the_held_root_and_follows_no_link` (unit): missing directories
made, an existing file replaced rather than appended to, a write through a `0300` directory, a
link as a directory or as the file refused with the outside file untouched, a FIFO refused. The
existing filesystem tests (`the_filesystem_capability_is_confined_to_the_project`,
`a_write_the_rules_refuse_does_not_touch_the_disk`, the unanswered and container ones) pass
unchanged.
