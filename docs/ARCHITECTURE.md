# Architecture

This document is about *why*. The code says what it does; this says which decisions were
load-bearing and what the alternatives cost.

> **Tervin v2.2.0 was the last published release.** The repository is public and built from
> source, this tree builds v2.2.0, the `curl` installer, Homebrew and the `.dmg` were removed
> on 2026-09-01. See [Local formats and their stability](#local-formats-and-their-stability)
> for what the readers accept and what is not yet a compatibility promise. This document
> describes the code as it stands, including the parts that are deliberately incomplete.
> See the [status notice](../README.md#status) in the README.

## What is in here

**The vocabulary everything else is built on**
[The shape](#the-shape) ·
[The event vocabulary is the product](#the-event-vocabulary-is-the-product) ·
[Capability honesty is mechanical, not aspirational](#capability-honesty-is-mechanical-not-aspirational) ·
[Tier is not a ranking](#tier-is-not-a-ranking) ·
[A binary Tervin cannot see is not a binary that is not there](#a-binary-tervin-cannot-see-is-not-a-binary-that-is-not-there) ·
[A Spec has five states, and they are Tervin's own](#a-spec-has-five-states-and-they-are-tervins-own)

**The terminal**
[Terminal correctness](#terminal-correctness) ·
[The pane supervisor](#the-pane-supervisor) ·
[Blocks](#blocks) ·
[Shell integration is injected, not requested](#shell-integration-is-injected-not-requested) ·
[Sessions that are not Tervin's: tmux and a saved connection](#sessions-that-are-not-tervins-tmux-and-a-saved-connection)

**Agents, and what may be claimed about them**
[Rules](#rules) ·
[Agent adapters](#agent-adapters) ·
[Threads run in parallel, and a worktree is what keeps them apart](#threads-run-in-parallel-and-a-worktree-is-what-keeps-them-apart) ·
[Tervin as an MCP server, and the page it had to argue with](#tervin-as-an-mcp-server-and-the-page-it-had-to-argue-with) ·
[The ledger is a table nothing may change](#the-ledger-is-a-table-nothing-may-change)

**Text somebody else wrote**
[Configuration a person edits by hand is watched, and keeps the last good value](#configuration-a-person-edits-by-hand-is-watched-and-keeps-the-last-good-value) ·
[The files the panel has open are watched; the tree is not](#the-files-the-panel-has-open-are-watched-the-tree-is-not) ·
[The project's `.tervin/` is somebody else's text](#the-projects-tervin-is-somebody-elses-text)

**The host, and the platforms**
[Compiling is not running, and one enum says which](#compiling-is-not-running-and-one-enum-says-which) ·
[macOS integration is a table of levels, not a panel of switches](#macos-integration-is-a-table-of-levels-not-a-panel-of-switches) ·
[The CLI surface is one table, and the binary documents itself](#the-cli-surface-is-one-table-and-the-binary-documents-itself)

**The window**
[One query, several stores, and no order between them](#one-query-several-stores-and-no-order-between-them) ·
[Tasks have a count, and no denominator](#tasks-have-a-count-and-no-denominator) ·
[The UI](#the-ui) ·
[Testing standard](#testing-standard)

## The shape

Twelve Rust crates and one React app. The dependency direction is strictly one-way: no crate below
`tervin-app` knows about the UI, and no crate knows which agent is running except the adapter for
it.

```
tervin-core        ids, the event vocabulary, capabilities, risk, paths, binaries, tasks, work
  ├── terminal-core       PTY, OSC/CSI scanning, alternate screen, the daemon and its protocol
  ├── shell-integration   zsh/bash/fish/pwsh hooks, alias expansion, injection, completion
  ├── block-engine        commands → Blocks, diagnostics, tests, triggers, .tervin/, SQLite
  ├── git-service         porcelain v2, hunk-level diffs and apply, Thread worktrees
  ├── file-index          gitignore-aware walk, fzf-style fuzzy matching, full-text search
  ├── session-manager     shells, terminal profiles, SSH, tmux
  ├── rules-engine        risk classification, policy, approvals, audit, the Guided sentence
  ├── tervin-work         specs, tasks, the transition table, the board's columns, roles, gates, verdicts
  ├── tervin-connect      connectors to outside services: GitHub, Slack, seven trackers, their tests and observations
  └── agent-runtime       the AgentRuntime interface and every adapter
        └── tervin-app    Tauri host, IPC, application state, macOS, the CLI, ctl, tmux -CC
              └── ui/     React workspace
```

`tervin-core` has no dependencies on the others by design. Everything shared, the 40 event names,
`Tier`, `CapabilityLevel`, `RiskAssessment`, lives there so a change to the vocabulary is a compile
error everywhere it matters rather than a runtime mismatch.

`tervin-core/src/time.rs` is the one `Timestamp` every crate uses, and it owns the text a time is
written as. The ledger's seal hashes that text and SQLite compares it, so when the clock library
moved from chrono to jiff (#386) the bytes could not: jiff trims fractional seconds to the fewest
digits (`.12`) where chrono wrote three, six or nine (`.120`), and the newtype prints chrono's form
rather than jiff's. `tests/timestamp_text.rs` pins each form against strings taken from the chrono
build.

## Connectors reach outside only from a press, and say what they observed

`crates/tervin-connect` (spec 015) holds every outside service Tervin may reach for a person:
GitHub through a token, Slack through an incoming webhook, and seven trackers. It depends on `tervin-core` alone.
`lib.rs` holds the one list, `registry()`, and the rule every row is drawn by: a connector is
`Partial` with its note until a test answered, and `Supported` only while an answer that
succeeded is held. `github.rs` is one `GET /repos/{owner}/{repo}`; `slack.rs` is one post of
`{"text": ...}` to a `https://hooks.slack.com/` URL and nothing else; `trackers.rs` is the one
table of Jira, Linear, Asana, Monday, ClickUp, Trello and GitLab, each a single read of who its
credential belongs to, with no issue listed and nothing written; `http.rs` is the one
client they all send through, which follows no redirect and uses no proxy, so a request goes to the
host its row named. A secret is a variable's name: its value is read through the login shell
(`binaries::login_env_var`) for one request and dropped, and no type holding one derives
`Debug`, `Clone` or `Serialize`.

What it observed is stored in the board's `integrations` and `notifications` tables
(`tervin-work`), neither of which has a column that can hold a secret. `tervin-app/src/connect.rs`
is the IPC side: a test press writes one Ledger row, the person's and `ungated`, naming the
host and the path and never the token. A Jira site and a GitLab host are the person's to name,
HTTPS only, checked when saved and at every use. The host is kept in the `variable` cell as
`NAME@host`, so the pair changes as one and an answer is never drawn for another host.

## The event vocabulary is the product

Every runtime normalises into exactly the same events, and everything else follows: adding an agent
never touches a view, since the ACP adapter and the Claude Code adapter emit the same
`command.proposed`, `patch.applied`, `test.completed`; a Thread's history is provider-neutral, so it
can be handed to a different agent; and auditing is one store, one query, one export, regardless of
who acted. The vocabulary is append-only, so a superseded plan is a new `plan.proposed` rather than
an edit of the old one, because a timeline you cannot trust to be a record is not worth having.

It has grown past the list the product spec named, and this document does not say by how much: that
list is not held in this repository, so a count of it is a number nothing here can check. Two of the
added names are not an agent's actions at all. `thread.state` lets the UI render state without
re-deriving it from every event, and `runtime.unclassified` keeps an unmodelled message labelled
rather than dropped or guessed at.

A step of `plan.proposed` carries a `status` where the runtime states one, and none where it does not, so
a plan is not drawn as a list of undone work. `plan.cleared` is the agent emptying its own list (#987): an empty
`plan.proposed` would have become the Thread's newest plan, which the plan gate and Specs read.

`reasoning.progress` is a meter rather than a message: an estimated token total and the delta that
arrived with this report, and no text, because the runtime feeding it sends none. It is the one
member of the vocabulary deliberately left out of `is_notable`, since hundreds arrive in an ordinary
turn and a heartbeat that raised a Thread card or a notification would be an alarm with nothing
behind it. `AgentDeck.tsx` was the component that drew those cards; 2c's retirement task deleted
it, and the Threads column and the Agents surface draw them now. Reasoning a reader can
read stays on `agent.message` with `is_reasoning` set.

### Provider-specific things do not become events

Claude Code hook runs are session metadata, except the two cases that changed what happened. A hook
that
*blocked* something becomes a `permission.denied` attributed to `ProviderNative`, because the user's
hook decided and not Tervin. A hook that *failed* becomes a `diagnostic.detected`, because the
session is now running differently than configured and nothing else would say so. Inventing
`hook.ran` would have broken the neutrality that makes the vocabulary worth having.

## Capability honesty is mechanical, not aspirational

`CapabilityLevel` is `Supported | Partial{note} | Unsupported{reason} | Unknown`, not a bool. A note
is *required* to express a caveat, so the UI can always explain a limit.

**A capability is upgraded by evidence, never by configuration.**
`native_permission_bridge` for Claude Code starts `Partial` and becomes `Supported` only when a hook
has actually called in or an inbound `can_use_tool` has been observed. `claude --help` states that
settings files failing validation are *silently ignored* in print mode, so a gate that was installed
but never consulted is indistinguishable from no gate.

`RiskAssessment.enforceable` carries the same distinction per action. When it is false the UI says
"observed", and the approval sheet says Tervin could not prevent this.

**A Claude Code call is not started when it is announced.** Its line comes before the hook is asked,
and `can_use_tool` can ask after the hook had no objection. `command.started` is said once the prompt
was answered with allow, once no question has followed the hook's answer for `START_GRACE`, or by a
result that shows the call ran. Until then the timeline has `tool.requested`, a `command.proposed`
marked enforceable where Tervin was asked, and a Thread that waits for permission (#945).

**Nor is the command Tervin was shown always the one that runs (#824).** Another `PreToolUse` hook can
answer with `updatedInput`, and Claude Code runs that. The stream carries that hook's answer with no
call id, once the call is past every gate, so `tool.rewritten` is an observation: it names both commands
where one call of that tool was open, and else says the command is as shown to Tervin's hook. The
rewrite gets no risk. Every record keeps the agent's command with words after it that say so
(`events::as_asked`), so none is taken for what ran, and its Run is `observed` whatever was decided.

**Nor is a Codex item or a line in a transcript (#948).** Codex can send `item/started` before it asks,
with the same status as for a command that runs, so the start is said at once only where the item
names a `processId`, and else by its first output or a result that shows it ran, dated when it was
announced or, after a yes, when Tervin gave it. A transcript is read after the fact and only its
results say what ran, so a pane's commands start and finish there. Either reader of Claude Code takes
an error for a command that ran only where it has output streams or begins with `Exit code N` (#950).

## Tier is not a ranking

`Structured` (1), `EnhancedCli` (2), `GenericTerminal` (3), and `Conversational`, numbered 0 rather
than 4. A model endpoint answers and cannot act; numbering it below a generic terminal would read as
"a worse agent" when it is a different kind of thing. Its label says `Answers · cannot act`, and
every capability implying action is `Unsupported` with a reason.

## A binary Tervin cannot see is not a binary that is not there

A macOS `.app` opened from Finder, the Dock or Spotlight inherits launchd's PATH,
`/usr/bin:/bin:/usr/sbin:/sbin`, not the one the user's shell builds, so every Homebrew, npm-global,
MacPorts and Nix install is invisible to a process that reads only `std::env::var_os("PATH")`. The
released build found none of its agents and reported each as "not found on PATH": Tervin's own short
PATH, worded as the user's mistake.

`tervin-core/src/binaries.rs` is the fix, and where it lives is half of it: an earlier home in
`agent-runtime` repaired the agents and left `session-manager` resolving over the inherited PATH
alone, and a later hardcoded list of six directories left a shell in `~/.nix-profile/bin` absent
with nothing said. `tervin-core` is the crate everything already depends on, which is what makes
"one resolution" true rather than aspirational.

**Discovery enumerates and every other caller resolves, and they read the same list.** `search_dirs`
exists for that one difference: shell discovery asks which shells are on this machine rather than
where `fish` is, and a machine can have two installs of one shell with `$SHELL` naming the second,
which `locate` would hide by answering with the first.
`a_shell_outside_the_inherited_path_is_still_discovered` and
`shell_discovery_searches_what_every_other_lookup_searches` hold both halves.

**`Located` has four arms because the failures need different things from the reader.** `OnPath` is
the ordinary case; `OnLoginPath` says Tervin's own PATH does not reach the binary; `NotInstalled` is
an observation, reached only when the login shell *did* answer; and `Unproven { reason }` is absent
from the inherited PATH with the login shell's PATH unknown. A discovery result carries `available:
false` for the last two alike, so the sentence separating them is a named constant rather than a
string written twice. The distinction itself travels in `Located`'s arms:
`tmux_control::capability_for` matches on those arms and takes its wording from `Located::note`, so
no surface matches on the sentence itself. What holds the sentence to the constant is two tests:
`a_login_shell_that_did_not_answer_is_never_reported_as_a_tmux_that_is_not_there` in
`session-manager` and `the_connections_payload_carries_the_control_mode_note_never_a_bare_level` in
`tervin-app`.

The probe asks an interactive login shell to print its PATH, and nushell needs a second spelling: it
accepts the POSIX probe and *succeeds* at it, printing `$PATH` back literally, which is worse than
no answer, and `the_real_nushell_answers_the_probe_written_for_it` drives the real binary.
`agent-runtime/src/path.rs` is a thin wrapper and deliberately not a second implementation: every
caller there arrives from an `async fn` behind a `#[tauri::command]`, and the probe waits up to five
seconds for a shell sourcing somebody's nvm init, so the wrapper moves the blocking call off the
Tauri IPC worker. `a_slow_login_shell_does_not_park_the_worker_its_caller_runs_on` fails if the hop
goes.

## A Spec has five states, and they are Tervin's own

`tervin-core/src/work.rs` is the vocabulary phase 3's work model compiles against: `SpecId`,
`TaskId` and `RoleId`, prefixed ids in the shape `ids.rs` already uses; `SpecStatus`;
`ExecutionMode`; `Isolation`; `GateKind`; `Verdict`; and `SpecCriterion` and `Requirement`, a
Spec file's criterion and requirement lines with the ids spec 023's `C1:` and `R1:` give them, here
because `tervin-work` builds the traceability rows from them and reads no other crate. `TaskId` is the plain name because phase 3
retired the terminal surface that noun used to belong to; the progress row a background walk or
a retention prune leaves in the window kept the name `BackgroundTaskId` in `ids.rs`, and it is a
different thing before it is a different word, durable and moved through a legal-transition
table against a row the window draws and forgets when it closes.

`SpecStatus` carries five arms, `Draft`, `Clarifying`, `Approved`, `Executing`, `Done`, and not
SCF's eight. SCF is the second self-hosted repository the board and spec model is drawn
from, checked out on the machines that build Tervin at `~/Projects/forge`, and its own
`SpecStatus` enum sits one directory away from an implementer's own working tree, which is
exactly how a state meant for a different product's review flow gets copied in by reflex. Its
three extra arms are review decisions and a finer split between validated and closed that
nothing downstream of a Tervin Spec asks for. The spec does ask for SCF's eight verbatim, in
section 8.4, but that instruction is about `TaskStatus`, which belongs to the board and lives in
`tervin-work`, not `SpecStatus`, which belongs here and answers a narrower question: whether a
file is still being written, still being reviewed, approved, has work running under it, or is
finished.

An answer to a Spec's open question is a person's decision (spec 032): one `decisions` row in the
board file, outside the Ledger's seal as `verdicts` is, written only by a Resolve press as
`MoveActor::Person` with no name, bound to the digest of the file that was shown, and taking the
Spec's approval off in the same transaction, because an answer changes what the Spec says. A
decided question is not answered twice: changing an answer is writing the question again in other
words. The Specs row, the Board card and the finding that stops an approval count open questions by
one rule, `work::is_open`, and a launch prompt lists the decisions on its Task and its Spec.

**A spec-kit answer is open until it is in the file** (spec 032 US2, decided 2026-12-22). A Resolve on
a `[NEEDS CLARIFICATION: ...]` marker writes the row and no file, and nothing counts it: whether the
question is open is read from `spec.md` alone, so the Specs row, the card of a Task imported from the
feature and its launch, which is refused while one is open, go on saying it is. Save
(`clarifications_write`) adds the bullets under `## Clarifications` in `/speckit-clarify`'s own form and
changes no other byte. It refuses a file that is not the one shown, and parses what it is about to
write first: an answer that would not read back as this question's answer is not written. Which answers
are unsaved is asked of the file too, so a bullet taken out by `git checkout` is open and can be saved
again, and the row's own mark of when it was written decides nothing. An Orbit run and a partner's
implementation run on such a Task are refused as its launch is.

`Isolation` carries three arms, `Worktree`, `Container`, `Gvisor`. A tier other than the first is
offered only where `agent_runtime::isolation`'s probe found nothing in its way, and each segment
that is not offered carries the probe's own sentence, rather than the tier being left out of the
enum: a tier a launch preview cannot even describe is the same silent gap the honesty rule
forbids everywhere else, worn as an omission instead of a disabled control.

## The board's table is SCF's plus three edges, and a column drops into one status

`tervin-work` is the eleventh crate and the board's own: `status.rs` is where a Task may go
next, `model.rs` is the rows, `store.rs` is the SQLite file with its migration and every query,
and `lib.rs` re-exports both those and the `tervin-core` vocabulary so a caller writes one
`use`. It depends on `tervin-core` and on nothing else in this tree, which is deliberate:
nothing here can reach the ledger, git, or a runtime, so the board can never be the thing that
breaks a seal. A verdict writes a `verdicts` row with its human actor and note. Ruling AF
overrules decision 28's Ledger sentence: a decision about work is not a command outcome,
so this flow adds nothing to the sealed chain.

`coordinator.rs` is spec 012's coordinator, and it is pure: the pattern a launch runs under
(single, plan first, maker-checker, handoff), the reading of a Role's handoff rule lines, and
`handoff_target`, the first readable rule naming a Role in the project, which is the one rule a
launch follows and the one any reader of a handoff reads. There is no fan-out, because sharing
a plan says nothing about independence, and no Rules subtraction from a Role's tools. Every input
is a fact the caller already read and handed in, because the launch preview asks on every
change to the form and two previews of one launch must say one sentence, which only a
function of its arguments can promise. Nothing in it launches, proposes or enforces: the
sentence is drawn and chooses nothing, and whether a host held a tool set is the adapter's
to say. `ToolKind` is in `tervin-core` rather than beside it, because each adapter in
`agent-runtime` keeps the table of its own tool names per kind, and `agent-runtime` cannot
see this crate.

`routines.rs` is spec 030's routines: at a local time on the days a person chose, launch the Tasks
that are ready for an agent. The module holds the pure parts, what a schedule may say and which
moments are due or missed, from an instant handed in. `tervin-app/src/routines.rs` looks at the
schedules every half minute while Tervin is open and launches through `work::prepare_launch` and
`work::launch_prepared`, the pair the Launch dialog and `tervin ctl launch-task` use, as
`Actor::Trigger`. **A fire gets no more than a press would**: it names no Role and no tier, so each
Task keeps its own, and it refuses what nobody is there to judge: a runtime that does not declare
`native_permission_bridge` `Supported`, a program with no absolute path (the launch changes
directory first), a Task whose tier is a container, and a Task no person made ready. It answers no
request, and a source scan in the module holds that. The switch is read in the claim, before each
Task and again just before the agent starts (`work::routine_may_start`, with the open project and
the Task's status), and a save that turns one on may change nothing else about it. Nothing that parses `.tervin/` knows a routine exists,
so a clone brings none.

`board_rules.rs` is spec 012's board rules, and the rows are 012's own `board_rules` table:
when a Task moves into one status, move it to another. A rule has one effect, a move, and only
between `backlog`, `ready`, `ready_for_agent` and `blocked` (a rule may also wait on `cancelled`):
it never enters In progress, which a launch enters, or In review, whose entry opens a verdict
gate, and never ends a Task. The module holds only the pure parts, which pair a rule may hold,
the order rules act in and the sentence a tripped rule carries. The cascade is in `store.rs`,
inside the transaction of the change that fired it: a person's move, a verdict and the retained
Send back each drain a queue of the statuses the Task moved into, and a rule's move goes
through the same transaction-scoped move a person's does, with every refusal it meets. A launch
and a creation fire nothing. The guard is ten moves per rule per change, counted in that
transaction: a second window's change is a second transaction with its own count, so no count
held anywhere else could be the bound, and `two_rules_moving_one_card_between_ready_and_ready_for_agent_stop_at_the_first_rules_eleventh_move`
is the loop it exists for. The table is in the batch with no step of its own, so a file stamped 5
without it gains it when the stamp rises to 6. Settings, Advanced, Board rules reads and writes them through
`board_rule_list` and `board_rule_save`, whose draft is not the row: the project, the times
and the trip are the host's, and a tripped rule turns on again only from a draft carrying the
trip its row showed. Both read the stamp first in their own transaction, as the cascade does.

`traceability.rs` is spec 023's rows, one per requirement with an id: the criteria whose
`(for: R1)` names it, the Tasks whose criterion's `spec_criterion` names one of those, and the
tests those criteria name. It is pure, so the Specs panel and the findings read one answer. The
tag is `Open` unless every hop has a link and either a person recorded every linked Task
criterion met (`Met`, the sub naming `task_criteria_set` and the date) or Warden answered for the
test with an execution id (019's word). SCF's `satisfied`, which counts a planned test path as
proof, is not ported.

`findings.rs` is spec 043's one findings shape, `tervin.findings/v1`, as a pure reader of what an
outside reviewer printed. Three shapes existed and disagreed (stack-partner's, review-voice's
`ReviewReport`, spec 026's lane rows), and each reads into this one without losing a field;
anything else is one raw row with the reason, never a finding guessed out of it, and a malformed
finding anywhere in the output makes the whole output raw rather than drawing the ones before it.
The reviewer's `severity` is its own word and is never mapped onto another scale, and `state`,
`verified_by` and `at` are never read from a reviewer at all, because they are Tervin's record of
what a person or a check did. The module has no store and no command: `store/findings.rs` keeps what
it read, and `reviewers.rs` in `tervin-app` holds the commands.

A Role's `tools` is spec 012's too: a JSON array of the six `ToolKind` words in `roles.tools`,
every Role holding `read`, and a Role written before the column holding all six. It is stored
and shown, and **held where the agent asks Tervin**: the arbiter refuses a call outside the set
before Tervin Rules are read (`state.rs`, `RoleHold`), Claude Code is also passed the lacked
built-in tools as `--disallowed-tools`, and Codex is kept in its read-only sandbox for a Role with
neither `edit` nor `shell`. What an agent does without asking is not checked, and the launch
preview's tool line says how each agent holds the set. A seventh word is a board schema step of
its own, so an older build meets it only in a file stamped above its own. Because a window
keeps its board handle and the stamp is checked when it opens, every Role read and write, and
the board-rule cascade, reads the stamp again first in its own transaction and refuses a file a
later build has migrated since. The column is in the batch with no step yet, for `board_rules`'
reason: a file an earlier build stamped 5 reads every Role as holding all six, and its first
Role save adds the column with that default. A Role also names skills (`roles.skills`, step 10),
checked at save against Tervin's name rule and never against disk.

`TaskStatus` is SCF's eight verbatim, which is what spec section 8.4 asks for, and
`TASK_STATUS_TRANSITIONS` is **not** SCF's table verbatim, which is what the same sentence
asks for and cannot have. Verbatim refuses three moves the specification's own flows require.
Decision 28's Send back reopens a Task as `in_progress` when its Thread is still alive and as
`ready_for_agent` when it is not, and SCF's `in_review` row carries the first and not the
second, so the case where nobody is listening was the one the table would have refused.
Decision 25 files every Task under an unapproved Spec in `backlog`, and the board lets a card be
dragged straight into In progress, so without a `backlog` to `in_progress` edge that drag is
refused for most cards on a new board. The third is the board's leftward drag, `in_progress` to
`ready_for_agent`, and it is the one that had to be found rather than read: Backlog's drop status
is `ready_for_agent` precisely so that a card dragged back out of In progress is handed to an
agent again, and the table forbade the single gesture that choice exists for. SCF sends a card
leaving `IN_PROGRESS` to `READY` instead, which would also make the drag legal and was rejected,
because `ready` is drawn as "Held" and reachable only by hand on purpose: a drop that parked the
card where no agent collects it is a control that looks like it worked. Those three edges are
added, each written beside the flow that demands it, and no others:
`the_three_edges_ruling_r3_adds_are_legal_and_are_the_only_additions` fails on any fourth one, so
adding it is a decision somebody has to make on purpose rather than a line that slips through.

**A drop status is a claim on the transition table, and one test holds the two together.**
`the_drops_a_board_refuses_are_pinned_with_the_reason_for_each` crosses every status a column
draws with every column's drop status and pins the complete set of refused drops, with the reason
each one is right, failing when that set changes in either direction. Nothing bound the two
before it, which is how a column could offer a drop the table refused while thirty tests passed.
The list is `REFUSED_DROPS` and it is exported rather than living in that module's test block,
where it was written: R9 requires a refused drop to be *shown* as refused, so shipping code needs
the reason, and the interface's own mirror reads this file as text and would otherwise be reading
a private fixture. Four drops stay refused and all four are correct, three of them because work
nobody has started or that is currently blocked has no result to review.

**The table exists twice, and `ui/src/lib/board.ts` is the copy.** A drag has to know which
columns will take the card under the pointer while the pointer is still moving, and asking the
host is a round trip per frame, so the edges, the columns and the refusals are mirrored in
TypeScript. `board.transitions.test.ts` reads `status.rs` as text and imports the mirror as code,
and compares all three: the edges, each column's title, statuses and single drop status, and
`REFUSED_DROPS` with the reason on each entry. Three things can drift and the test that checked
only the edges would have caught one of them. The mirror is the first line of the defence and
`task_move` is the second, which is the only arrangement where a mirror that is wrong is a
gesture that does not work rather than a card landing in a status nobody chose.

**A scanner that silently degrades reads exactly like two tables that agree, and that is what
the mutation regression in that file is for rather than the scanner being clever.** The first
version stripped `//` and not `/* */`, so commenting a target out removed an edge from the Rust
table while all eight comparisons passed; Rust block comments also nest, so a non-greedy match
ends one early and leaves the rest looking like code. The stripper is now a character walk that
counts block-comment depth and steps over string literals, and
`an_edge_removed_by_deletion_by_a_line_comment_or_by_a_block_comment_is_seen_as_removed` takes the
real file, removes one edge four ways and requires each removal to be seen. The guarantee is that
test, not the scanner: a parser was considered and refused, because it is a dependency for one
test, and so was comparing compiled data, because it couples the two suites' run order.

A column names **one** drop status, and that is a ruling rather than a reading. Section 7 makes
the drop targets `legalTargets(src)` intersected with the column's statuses, and section 8.4
puts three statuses in Backlog and two in In progress, so that intersection has two or three
members in half the directions the board allows and nothing says which one a drop picks. Backlog
drops into `ready_for_agent`, In progress into `in_progress`, Review and approval into
`in_review`. The other statuses in a column are drawn and never dropped into, which is also what
makes decision 25's "`ready` is reached only by hand and shows as Held" true: `ready` is drawn
in Backlog and is not its drop status, so nothing but an explicit move puts a Task there. `done`
and `cancelled` are drawn in no column at all, because decision 7 takes a finished card off the
board on merge.

### A verdict records a decision before retiring its checkout

Task 13 registers `task_verdict`, `gate_list` and `gate_answer` together. The listing carries
project-scoped Task identity, its open Pr request, this window's observed Thread liveness,
and the current project branch. Review chooses that identity explicitly; a branch name
never identifies a Task. The verdict bar sits above the diff regions, including their empty
and failed states. Above the uncommitted diff Review draws what the Task's branch committed since its
merge base, read by `task_change`. The observed target is refreshed with the listing; the host squashes into
the clean current project checkout, since a Task does not retain its launch base as a merge
policy. Per-project strategy settings and an editable commit message remain named absences.

**Approve merges what Review showed, and the host is what checks it (#853).** `task_change` answers
with the committed diff and a `work::Shown`: the checkout and its branch, the merge base, the head
commit, the branch it lands on and an id of everything uncommitted; or that the Task has no checkout.
For a pull request GitHub merged, Review names its number. With one open, the change is compared with
`origin`'s copy of the branch GitHub merges into, since the project may be on another, and the
identity says so: an Approve drawn for a pull request is never taken as a local squash, or the
reverse. Approve sends it back, and `still_shown` reads the same again three times: before an agent
is stopped, once it has ended, and just before the squash. What moved is named in the refusal, and an
Approve that sends nothing is refused too. The window reads `task_change` before the uncommitted
diff, so an edit between the two is refused rather than merged unseen. Orbit's candidate is not on
this path: it is bound by its own cut. A repository that replaces or grafts commits is not merged
into, because Review reads a commit as stored and git merges what stands in for it.

Spec 013 widened two records without changing what either asserts. A `GateReview` also carries
the Task's Role (its current assignment), the runtime of its Thread (read from a Thread this window
holds, else the runtime the ledger last recorded for the Task, and `runtime_source` says which), and
the newest test summary parsed from the output of a Block of its Thread with that Block's command;
none is a run Tervin watched, and Review's Verdict sub labels each as what it is. A `ThreadClaim`
gains the key and current Role of the Task whose Thread made it. Both are resolved in the host, so
nothing in `ui/src` guesses a Role.

`pr_compose` (spec 013 US5) drafts a pull request for a Task from its Spec, its newest Run's trace
and `origin`'s configured URL, read with `git remote get-url`, which contacts nothing; a user and
password in that URL are left out of what is shown. It is offline and sends nothing:
`pr_compose_makes_no_network_call` holds that with a loopback proxy and an SSH command that would
each record a connection.

`tervin-app/src/pull_request.rs` (spec 043 US3) is everything after the draft, through the person's
own `gh`: `pr_status` reads the pull request, its checks and its review threads, `pr_check_log` reads
the end of one failed job's log, `pr_create` opens what the draft showed and `pr_merge` merges.
Tervin holds no token, pushes nothing here and reads on a Task being chosen, on focus and on Refresh, with
no timer. Create and Merge are each a person's press in Review: the press goes to the Rules engine as
the person's own command, each carries what was on screen and is refused when the host finds
something else, and `tervins_own_create_and_merge_are_reached_only_from_the_window` names every file that may mention
either. A `gh` run in a shell, a person's or an agent's, is a command like any other and Rules decides it.
`pull_request/branch.rs` (#1016) opens one from any branch `origin` has: `git_pull_offer` reads it and
`git_pull_create` is its one press, through the same argument list, scan, Rules, lock and Ledger row. What is
pushed is what `git-service/src/pushed.rs` finds under `refs/remotes/origin/`, so a branch never pushed is not
asked about on GitHub, and an `origin` pushed to another address than it is fetched from is refused. The
pushed commit that was drawn is read again before Rules and after it. An unfinished Task whose branch it is
has the pull request noted, in whichever folder of the repository its project is, or an Approve would squash
what GitHub was just handed; a `gh` that failed is followed by one read of what GitHub lists.
`tab_pull_request` (#974) reads the number and state for a side tab's folder, on the branch git reports
there. The host refuses it unless the row `tabs.pullRequests` says `true`, which it reads again just before
`gh` runs. It is a row of its own because a window writes the appearance record whole, and one with an old
copy would put back a yes another had taken back; `settings.toml` does not hold it.

`tervin-app/src/reviewers.rs` (spec 043 US2) runs an outside reviewer: a program the person names
by absolute path in `reviewers.toml`, which Tervin reads on every call and never writes. `reviewer_run`
runs only an entry whose argv equals what the file says, with the change set the sheet showed on
its standard input, in the project or a Thread's checkout, with an empty environment but `HOME` and
launchd's `PATH`. It keeps 1 MiB of output plus a one-byte probe and the last 4 KiB of errors, has no
timeout, and reads findings through `tervin_work::findings` only from a run that exited 0 and was
handed the whole input. Stop answers `true` only when it is what ended the run. The
findings are kept in the board's `findings` table on the one unfinished Task Review drew the change
set under, where it still holds it as the reviewer starts,
each a candidate until the person verifies or drops it; where no Task holds it they are the window's
for the visit, and the answer says so. The run is not stored. `finding_list` and `finding_judge`
reach only that Task's rows. Tervin's own process opens no connection here; the reviewer may.

`tervin-app/src/lane_findings.rs` (spec 026 US3) verifies a kept finding from a Block and from
nothing else: one that started after the finding was kept, in the Task's checkout, whose command
is the finding's one-line failing case and which exited non-zero, 126 and 127 aside. It runs
nothing, exit 0 changes nothing, and a partner's failing case is prose, so it is never matched.

The same module starts Review's checks, Run Ponytail and one for each MCP tool an `[[mcp_reviewer]]` of
`reviewers.toml` names (spec 043 T017): a Claude Code Thread in the checkout
the Task holds, without Claude Code's edit, shell and subagent tools, sent the lead and the change
set the sheet showed. `check_sheet` answers why it cannot run and `check_run` starts it, one per
Task, under the verdict lock, only where git says the path is still the Task's checkout on its
branch and the profile is the one that was shown. A verdict that releases the Task stops it. The
Thread carries no launch record, so it is not resumed with its tools. When it ends, its last
message goes through `tervin_work::findings`, each finding is kept a candidate under `ponytail`
or the reviewer's name,
`check://ended` says what became of it, and its session and registration go.
Tervin calls no MCP server: the agent is told to, and where that tool was not seen to answer without
an error nothing is kept, because what the agent wrote is then its own and not the tool's.

`tervin-app/src/grill.rs` (spec 018 US1) reads a finished Grill Thread's last message. Its words are an
agent's, so all they can do is add a question a person answers or be drawn: a question is open unless it
is not material and carries a safe default with its reason, which is Assumed. A row's id is made of the
Task and the question's words, so a message read twice, or asked again, files nothing and reopens nothing.
Which Threads were Grills is read from the sealed launch Runs, and a turn that failed or was stopped is
never read. An open one refuses each launch, each partner run that implements and each new Orbit run on a Task
under its Spec, and the claim asks again in its own transaction; what resumes work already started is not
asked. A Grill that ended while Tervin was quitting is read at the next start (`grill::recover`). What was
assumed and what was not a question are stored nowhere: `spec_grills` reads the message again, and
`grill_overturn` files an assumed item by its id, never by text the window sent.

`tervin-app/src/clipboard_read.rs` (#1025) decides an OSC 52 read. The text stays in the host: the page gets a
size and a number, and answers the number. A slot is taken before a thread, so a program in a loop costs
one lock, and a yes is checked again against the pane, its command, its host and the clipboard's change count,
under the lock the pane's other writes take. The command is the innermost one open where the sequence stood in the output.

`tervin-app/src/clarify.rs` (spec 032 US4) asks an agent what a spec-kit feature leaves open, and reads
its last message with the Grill's reader. It has no Task (`clarify::TASK`, the one place that is chosen),
because it asks about a whole feature and a claimed Task would look started. A feature has no row on the
board either, so its questions are stored nowhere: they are read again from the Threads a person's sealed
`clarify_launch` Runs name, and one nobody answered goes when its Thread is forgotten. An answer is a
`decisions` row holding the question's words, open until Save has written it into `spec.md` as a marker's
is, and an open one refuses the feature's launches as an open marker does. The person is shown the whole
prompt first. Only Claude Code and Codex are offered, held read-only as a Grill is on each, Claude Code at
the Plan level besides. It takes no message after the sheet's and its process ends with its one turn, so
nothing said to it replaces what it asked.

`tervin-app/src/orbit.rs` (spec 018) reads Orbit from outside: what its CLI prints as JSON and
NDJSON, and none of its code. A field Orbit adds later is ignored, a timeline line this build cannot
read is kept as printed, and a category word it does not know is kept as written. Everything read
there is Orbit's report of what Orbit did, so nothing drawn from it calls an action gated or
observed. `orbit_doctor` reads the version and checks. `orbit_preview` shows the goal, the exact
command and what the project's `.orbit/config.yaml` lets Orbit run and send. `orbit_launch`
checks the command and the file's SHA-256 again. Only a person's press through Tervin Rules
starts `orbit_init`, `orbit_launch`, `orbit_resume` or `orbit_verify`. A FAIL or INCOMPLETE from
Verify needs a reason on Approve, recorded in the verdict note. The reason is sent with the tree of
the verify it was written over, and the host refuses it for any other. Merge takes the reason the
Approve recorded while Orbit's last verify names the same tree, and asks again for another; the
reason has to be in the run's record as well as in the note, which a person can write anything in.
A verify that named no tree is matched to nothing.

`orbit_runs` reads this project's records from `orbit/<run_id>.json` under Tervin's data
directory. `orbit_refresh` asks Orbit for questions and status. `orbit_report` matches criteria
by their exact text and leaves a person's ticks alone. Without a branch, Review draws
the diff of the two full commit ids Approve would merge, in place of the checkout's own changes,
and holds Approve until that very range is on screen. `orbit::cut` says what Approve and merge
would do with the second (T031): the branch `task/<key>`, with the run's id added where that name is taken, and the
branch it is merged into. The press sends all of that back and the host refuses anything else
(`orbit_candidate_moved`). It cuts the branch once the project's checkout is found clean and still
where Review saw it, squashes it and deletes it; a squash that fails deletes it too, since Orbit's
own ref keeps the candidate. Where another approval waits or the target has moved past the candidate
it is a row in the merge queue like any other (T029), and the branch is cut in a worktree of its own,
`orbit/merges/<task id>.<candidate>` under Tervin's data directory, whose name says whose it is and
what was approved. A file beside it names the branch Tervin cut and each commit the queue made there,
and nothing that is not in that file is deleted. An approval given again starts from the candidate. The step reads the Task with that checkout in place of its own,
and Review lists it under Conflicts. A step goes on only for the candidate `orbit::cut` still names.
Send back and Reject remove the worktree, without force, and the branch, and keep and name one that
is on another branch or holds a commit neither Orbit nor the queue made, a settled conflict included. A project's checks run there as no Thread's work:
Rules is asked, and a person's yes to one is for once and its line cannot be edited. Whose work is in Review is read from the board's moves: it is the last
run's unless somebody else took the Task up again after that run's child began. A worktree an
earlier attempt left is then neither merged nor removed. Approve is refused with the reason
(`orbit_candidate_unmerged`) when no report was read or the run's record cannot be, when Git does
not hold the candidate, when its base is not where it meets the current branch (a squash would
bring commits Review did not show), when both branch names are taken, or when the branch
Orbit's report names is not in this repository, holds other files than the candidate or has a pull
request. A branch it names that holds the same files is Orbit's: Tervin's own is merged and that one
is kept; and `orbit_verify_refuses` asks for another verify when the failing one is of
another tree than the candidate's. Each run or resume child gets one sealed Ledger row on
exit, with the external actor `orbit` and the decision about the person's command. The seal
covers the name of `<run_id>.ndjson` in the intent. The timeline beside the record is outside
the seal and can grow on Resume. The report Review last read is kept, as printed, in the run's
record; when the newest verdict on work Orbit did is Send back, the Task's next launch prompt
carries it under "Reported by orbit", through `ContextBundle::from_orbit` in `agent-runtime`, and
Resume drops it with the candidate it described. At startup a child whose end the window missed gets an
`Unobserved` row and a status read, so the card follows Orbit's answer.

`tervin-app/src/scf.rs` (spec 042) reads Swarm Code Factory from outside, as `orbit.rs` reads
Orbit: through the person's own `scf-cli` (or `forge-cli`, its old name) and SCF's run event
stream, and none of SCF's code. Everything read there is SCF's and drawn as SCF's. A board row is
never a Task, and an SCF event is written "gated by SCF" or "observed by SCF", never as Tervin's
gate, because Tervin's `enforceable` means a Rules denial stops the action and SCF's flag means
SCF's gate decided. Only `forge.cli/v1` is read; another envelope id is refused by name, and one
SCF ships later is added beside it with its fixture. The token is a variable's name in `kv`,
read at use for one spawn or one connection, and never in an argument, row, Ledger entry or IPC
payload. A follow reconnects from one second, doubling to a minute, sends `Last-Event-ID`, drops
a repeated `seq`, says a gap and never fills it, calls 45 seconds without a keepalive silent, and
never reconnects after the run's end. Each read, follow, answer and start is one Ledger Run by the
person, `ungated`, with ids and the host in it and none of the text sent.

A person's press also answers one SCF approval or starts one run from a Task. Every such request goes
through `scf::request`, which sends it once: a success read in part, a server error or a cut
connection is `Unseen` and never repeated, because the request may have been carried out. What was on
the screen is named by a digest; the host reads the gate, or composes the Task's text, again at the
press and sends nothing where the digest differs. A digest is good for one press, and nothing is sent
for a gate or a Task that has a request on its way already. A decision also carries the `revision` of that second
read, which SCF compares again (#1071); an SCF that names none gets none. A start may leave the SCF task out, and the
link keeps the one SCF made. What an older SCF does not say (who may decide, whether a vote counted) is drawn as
unsaid. A success counts only where it names the
approval, or carries a run's id. The deciding
token is the one credential Tervin takes from a paste. It is in `Desk`, in memory, for one server: a
variable would hand it to every agent in a pane, and an agent could then approve its own gate. The
Task's link to its SCF run is a `scf.run.` key in the block store's `kv` and not a board column, since
nothing on the board reads it.

`tervin-app/src/secret_address.rs` (#916) lets an agent use a secret it is never given. A route, three
names, is on the `AgentProfile`, which may have several (#1028), one to a host; the value is in `Desk`, in memory, with the
whole profile it was pasted for and that route alone, so any change to it asks for a new paste and a second
secret beside it does not. Each route of a launch is a `Grant` of its own, with a listener and a stand-in, and `spend`
reads the value pasted for the very route the address was built from. Whoever replaces the profiles does it through
`put_in_force` under `Desk::changing`, so a paste, a Forget and a reload are each whole. `start_thread_agent` and
`resume_thread_agent` call `Desk::issue` as the last thing before the adapter starts, and it either adds a
stand-in and a loopback address to `LaunchConfig::env` or refuses the launch. `ThreadStartRequest::by_hand` is
false unless `thread_start` set it, so a launch path that says nothing is refused, and `resolve_launch` refuses
such a profile for the same reason. A `Grant` holds the session weakly: a Thread taken out of
`AppState::threads` ends it with no call to make. The value is read under the same lock that ends a grant,
after the audit row is written and with nothing awaited before the send. A request is parsed by `httparse`,
one to a connection, and made again from its checked parts; the caller's bytes are never forwarded.

MCP servers in `mcp.json` (#1018) are five files. `agent-runtime/src/mcp.rs` decides which server an ACP agent is
handed directly and asks its one hook, `McpDoors`, for the rest: a server the person signed in to, and one of the
older HTTP+SSE kind the agent does not speak. `tervin-app/src/mcp_door.rs` answers it with a listener on
`127.0.0.1` for that server and that session, which speaks streamable HTTP to the agent and either transport to the
server; `Shared` in the ACP adapter holds it, so it closes with the process. The token stays on Tervin's side because one in
`session/new` runs out during the session. `mcp_sign_in.rs` does the sign-in and keeps it in the Keychain
under the server's URL, with the addresses it may be sent to: a changed `mcp.json` cannot point it elsewhere. `look` and
`sign_in` are two calls, and what was looked at stays in the host between them. `mcp_reach.rs` is the one
place that decides which address an outsider's metadata may name, by `preview_guard.rs`'s rule for a public one.
`mcp_servers.rs` is the commands, the list to choose from and the only writer of `mcp.json`, which keeps the person's order
and refuses a file it cannot read.

A phone may refuse a held request (#929, `specs/060-answer-from-phone`) through three files. `tervin-app/src/phone.rs` holds
what it may do. `Act` is every act there is, and none of them allows: `Hands::refuse` makes the denial itself and is handed no
outcome, so a mistake in the page or the door has nothing to carry a grant in. `Waiting` is the narrow row as a type, so a
command or a title is left out by there being no field for it, and the ids it does hold are swapped for numbers. A
challenge is filed with what it is for, and what is refused is read from that and never from the answer. The switch, the
port and the phone are one `kv` row read again at every act, so another window or another Tervin that forgets the phone has
forgotten it for a page already open. A refusal's last step waits 250 ms for that read and then goes by the last one, because
an agent's hold can end while another process has the database. `tervin-app/src/phone_door.rs` is the listener on `127.0.0.1` and checks `Host` and `Origin`;
who is calling is never read from the network. `tervin-app/src/phone_passkey.rs` is the WebAuthn check, for ES256 alone: the standard
fixes that key's encoding to the byte, so it is compared and there is no CBOR reader. The port is kept between launches because
the person's `tailscale serve` names it, and one that is taken is said and not replaced quietly.

`tervin-app/src/variable_sets.rs` (#984) keeps named sets of variables for a terminal tab. `variables.toml` has the plain
values, the secrets' names and the Keychain account each value is under. A value typed again gets a new account, and the file
is written between putting the new one in and taking the old one out, so a failure at any step leaves a set that opens. An edit
names the set it began from and is refused where that is no longer the one kept. A pane, the session and a saved layout hold the
set's id alone; Settings is told the plain values and the secrets' names. `pty_spawn` asks `for_a_pane` for the values as the
last thing before the pane opens, so no answer over IPC carries a secret. `Typed`, the values on their way in, has no `Debug`
and no `Serialize`. The Keychain is behind the `Secrets` trait, whose test double is in memory: no test reaches the
real one. A set or a secret that cannot be read refuses the spawn.

`tervin-app/src/saved_prompts.rs` (#984) keeps prompts for agents in `prompts.toml`, with a workflow's `arguments:` and its
parser's rules. Filling one answers with text, and the window puts it in the composer.

`tervin-app/src/argument_choices.rs` (#984) runs the command that lists an argument's choices, for a workflow or a saved prompt.
`argument_choices_offer` reads the file again and says the command, the folder and the verdict; `argument_choices_run` is
handed the first two back and refuses where they are no longer what it would offer. Only `allow` runs. An `ask` is refused
rather than put on the approval sheet, since a list is never worth a second place to approve in.

`tervin-app/src/scf_runner.rs` (#328) is Tervin as SCF's local runner, over the same `request`. SCF
leases a run once and fails it when the lease is lost, so a run is leased only by a press, by the id of
the run that was shown, and only where SCF's board task for it names one repository that a remote of the
open project is. The lease becomes a Task: SCF's text is its body, the launch sheet shows it, the
worktree starts at SCF's commit, and only a person's launch carries it. The lease token is in `Runner`,
in memory, and dies with the process; a `flock`ed file (`scf-lease`) allows one lease over every
window and tells a lease whose window closed from one that is held. Removing a runner takes that same file while it is
sent, whichever runner it is: SCF voids the lease of a removed one and names no lease in its list (#1071). Its own registration is forgotten before SCF is asked and put back only where
SCF refuses, since SCF can still be removing it after its answer was lost. What is kept is a `scf.lease.` row
in `kv` with the last words said of it, and a lease that ends any other way than by a result is "lease
lost", never a failed Task. `Live::take` names every field of an event that is sent: a tool's name and
kind, a decision, counts. An event is `gated` only for a decision Tervin's arbiter made or a call the
audit says Rules or a person decided. The result is a press on a sheet with the whole diff; the bundle
is made in a scratch repository so that it names the one branch and nothing else of the project's, and
only commits are in it. Tervin says "sent"; "delivered" is SCF's to say.

`tervin-app/src/publish_guard.rs` (spec 026 US1) runs publish-guard's scan before the rules decide
a line that publishes or commits, in any of the classifier's readings
(`rules_engine::publishes_or_commits`): its `Publishing` findings (`git push`, `gh` writes, a GitHub
MCP write) and a `git commit`, as the owner decided on 2026-12-10.
It runs the plugin's own Claude hook, `node publish-guard hook claude`, found on PATH through
`tervin_core::binaries`, with the PreToolUse JSON on standard input and the hold that is left as its
budget. A deny refuses before any sheet opens, with the plugin's reason, which never holds the term,
and its audit row's authority is `publish-guard <version>` with the report's first line; past the
budget, with an answer it cannot read, or with no `node` to run it, Tervin refuses under its own
name. A clean scan, a missing config or a missing plugin leaves the decision
to the rules. With no config the plugin says so in one sentence, which the request carries as
`scan_notice` and the approval draws as `Partial`. It prints nothing for a clean scan and nothing for an
owner it does not protect, so its silence is drawn as nothing. A finding never reaches an approval,
because its refusal opens none. Its two callers are the arbiter and `evaluate_action`, on this machine only; a line
typed in a pane is not scanned.

`tervin-app/src/circuit_breaker.rs` (spec 022) asks circuit-breaker, a separate program that keeps a
debugging session in `.claude/circuit-breaker/state.json`, whether the session's phase permits a call,
before publish-guard and the rules. **A deny wins on both sides and neither side can loosen the other**:
`cb check` exiting 2 refuses with no sheet, and exiting 0 approves nothing. Only that exit is
circuit-breaker's refusal, and its audit row's actor and authority say so. Every other end (another exit,
two seconds passing, `cb` not on PATH, a `cb` that is another program) is refused in Tervin's own name,
because circuit-breaker decided nothing. With no session file at or above the call's directory, or the
one the Thread was started in, no process starts. The second directory is there because an agent can
`cd` out of the project, and must not leave its session behind; it is known from before the agent starts
(`AppState::started_in`). A host's own names for a shell or a file
write are turned into `Bash` and `Edit` from the `ActionKind` the arbiter picked, because `cb` lets a
name it has not heard of through. `cb` is asked when the call arrives, so a call held for a person is
answered under the phase it was asked in. It holds only what reaches the arbiter: `codex exec` never
asks. The session is read through `cb` and never parsed as its file.

The same module reads the session for the window: `read` for Review's Circuit breaker section and `phases`
for the clause on a running Agent's row, which starts `cb` only where the session file's size or time
moved. What the session records is its agent's word. A gate or an experiment says "observed in Block"
only where an agent's Block in that checkout has the same command and the same end and started in the
phase the record was made in; anything less stays "reported by the agent". `tell` is the one route to
`cb acknowledge`, `cb interrupt` and `cb end`, which `cb` refuses to an agent: its command answers a
press in Review in a workspace window, writes one Ledger row as the person's, and has no `tervin ctl`
verb and no MCP tool.

A Run's trace draws that session's log only where the session was seen while the Run went on and is
still the open one (`run_log`). `command_started` reads the session's `id` as a Block starts, and
`session_during` gives it to the Block's Run only if the reading was back by the time the command ended.
`cb` is asked each time and not `phases`' cache, whose answer could be from before the command; four
readings at most are under way at once, each for two seconds at most, and a command past that has none. It is kept in `run_breaker_sessions`, beside the ledger and outside the seal. A command quicker than
`cb`, a Run with no Block, a session with no `id` (a `cb` from before circuit-breaker's 63) and one that
was ended draw nothing. Equal ids say that the session was open during the Run and never that an entry
came from it, so each entry reads "recorded by circuit-breaker".

A refusal's Run is named after the audit row that says who refused and why: `refused-<audit id>`, set by
the recorder, which writes the two in order. The id is inside the seal, so what joins them is too; the
reason is the audit log's and is not. `ledger::recent` reads the two together, and History's Decisions
draws the reason under the action, in circuit-breaker's words where the refusal was its own
(`a_cb_refusals_run_names_the_audit_row_that_says_who_refused`). A Run whose audit row was not written,
an unanswered request and a person's denial draw no reason.

`tervin-app/src/partner.rs` (spec 026 US3 to US6) hands a Task to a partner through the stack's
own `stack-partner` script and nothing else: Tervin passes `STACK_PARTNERS` as the login shell has
it, unchanged, writes no stack variable of its own for the child, never removes a partner's
worktree or branch, and runs nothing until a person presses the sheet's Confirm, whose exact
command goes to Tervin Rules as the person's own line. The press sends back a mark of the checkout,
the commits and the brief the sheet was drawn from, looked at again once the rules have answered; one
that moved starts nothing (#937). The child gets one sealed Ledger row on
exit with the command as intent and the exit as observed. What the partner said is read from its
state directory, checked against the stack's two schemas, and drawn as the partner's own report
beside what git and the exit showed. `tervin-app/src/stack.rs` is the Settings view: the stack's
version, `stack-graph status`, `stack-doctor` only when a person asks, and whether rtk and
graphify are on PATH.

`tervin-app/src/warden.rs` (spec 019) is what Tervin knows of Warden, the owner's QA platform,
without opening its store: whether a criterion's key is in Warden's form (`<filePath>::<name>`,
checked and never hashed), where the CLI is by `scripts/warden.mjs`'s rule (`$WARDEN_CLI`, else the
sibling checkout's built bin), and the Settings row `warden_probe` answers, which runs
`node <cli> --version` only on a press. The pipeline's steps reach a Run's trace through the
`run.json` the script writes beside its logs. `spec_trace_warden` and `warden_coverage` run the
CLI's own `coverage` over the project's store, also only on a press, and Tervin repeats its words
and computes none. In the merge queue, a project whose checkout holds `scripts/warden.mjs` and
`.warden/requirements.yaml` gets one more check after its own: `gates.rs` runs that script for the
suites that need no window, then `warden gate` over what they reported. A BLOCK, a WARN that no
tests ran and a suite that did not exit 0 stop the entry with the reason. It ingests into a copy of the
project's store, so a branch that does not merge changes nothing there. No CLI and no store are said as such, never as a pass.

**With a pull request open, Approve is about a commit.** The board's `pull_requests` table holds what
GitHub last reported for a Task, and Approve reads it: with one open, it records the verdict with the
branch's tip in `verdicts.head`, with the branch it merges into in `verdicts.base`, and changes nothing else, so the Task stays in Review and its branch
and worktree stay put. An Approve that names no commit, or one that is not the tip, is refused, so a
window that has not read GitHub yet cannot squash a branch that is under review there. Merge is
offered when the newest verdict is an Approve of the pull request's own commit into the branch it
merges into now, and every check
GitHub lists passed or was skipped, and the base has no merge queue, which could merge a later
commit; `--match-head-commit` then has GitHub refuse any other. All of it is read again after Rules
has answered, and what is left after that read only GitHub's own required checks hold. Once GitHub
reports it merged at the approved commit into the approved branch, at the press or on a later read, the Task is Done with its
worktree and branch kept; merged at any other commit, it is finished by an Approve that merges
nothing here. A create
and a merge hold the lock verdicts take. With no open pull
request, Approve squashes here as it always has. Both writes are Ledger Runs by `Actor::Human` naming
the repository and not the text, with no Task on them, because a Task's newest Run is what a draft's
trace and Review's runtime are read from.

Entering `in_review` creates a Pr gate in the same immediate transaction. While it is open,
moves, launch claims and launch completions cannot take the card out; archive cannot hide it.
The refusal points to the verdict bar. `request_gate` remains insert-only and `answer_gate`
remains answered-once. The Pr answer is `approve`; `approved` belongs to Spec and Plan gates.
Legacy cards with no gate remain reviewable. Send back and Reject require a nonblank note
both at the host and in the controls.

One process runs a Task's agent at a time, and the others are told so (#786). `work::hold_task`
takes an `flock` on `<board file>.task-locks/<task id>`. A launch and a resume keep it for as long
as the Thread is registered; a delete, a verdict, the end of a merged pull request, an arena's
reservation and whatever may remove a checkout take it while they run, and answer `agent_elsewhere` when another Tervin has it. The kernel ends the hold
with its process, so a crash blocks nobody and no pid is compared. Holds are counted within a
process, which never refuses itself. An agent that outlives a killed Tervin is not seen by this.

The host serializes verdicts with Stop Thread and archive. `Store::decide_verdict` rereads the
reviewed Task under an immediate transaction, checks the exact open gate, writes the Person
verdict and transition, and calls the host's squash only after those SQL writes succeeded.
The commit follows the squash; cleanup follows the commit. A verdict adds no sealed Ledger
entry. Git and SQLite cannot commit atomically: a crash or database commit
failure after the Git commit requires explicit reconciliation, not an automatic retry.

Approve waits for a live managed process to be reaped before merging its recorded source tip.
`AgentSession::shutdown_and_wait` is the observation seam: an adapter without that proof
refuses cleanup. The proof covers the managed child and ACP commands the host spawned, not
arbitrary independent descendants. An ACP request awaiting permission cannot write or spawn
a command after shutdown. Worktree removal is non-force; only after it succeeds does branch
removal use `delete_branch_force`, since a squash is not ancestry. A changed source tip is
kept. A cleanup failure after the recorded approval says the merge landed and retains the
remaining checkout or branch; it cannot be retried as a second approval.

Send back asks the registered adapter whether it is running or accepts input for a resumable
session. Registry membership alone survives process exit and proves no liveness. The observation
still covers only sessions this window manages. A live Thread receives only the person's note and the Task returns
to In progress. Without one it returns to Ready for agent, releases the old launch claim,
and retains the note and checkout. If delivery observes the session ending, a conditional recovery
releases that same claim and returns the Task to Ready for agent without recording a second verdict.
The next consent preview includes the note and names a
fresh attempt branch, preserving the previous checkout. Reject cancels and retains the
checkout until archive; ordinary Stop Thread also keeps a Task-owned checkout. Ownership includes the Thread claim
when launch completion failed before storing its checkout path. Archive uses
non-force retirement and keeps unmerged rejected commits. An all-null, unlaunched Task can
receive any verdict without claiming a merge or a process; incomplete launch metadata instead
requires reconciliation before approval.

### A launch is a reviewed snapshot, and an attempt has its own outcome

`tervin-app/src/work.rs` composes the Board launch. Opening the modal fetches configured
remotes, with that network operation disclosed at the triggers. A base with an upstream uses
that tracking ref after the fetch; otherwise it uses the local base. Git's remote skip
configuration still applies, so the preview names the source without claiming every remote
was refreshed. The full commit id is retained behind an opaque ticket and passed to
`add_worktree_from`, never replaced by a branch read at submit time. Worktree creation must
succeed: the older Thread launch's shared-directory fallback would break this preview's promise.
A project below the repository root keeps its corresponding directory inside the checkout.
If the selected base lacks that directory, or resolves it through a symlink outside the
checkout, the attempt fails before starting a runtime and cleanup never forces removal.

The ticket holds the Task, criteria, approval digest, profile environment and adapter as well
as the selected fields. It is single-use and project-scoped; a bounded cache retains tickets in completion order without expiring the newer preview
when an older request finishes late. `Store::claim_task_launch` compares the Task, criteria and Spec approval in one transaction
before it records a Thread claim. Completion updates only launch metadata and the legal status
transition, preserving an editor's body and a concurrent archive. No whole-row `update_task`
writes those facts back. A crash after the claim leaves it for explicit reconciliation; this
build refuses to guess that an unobserved Thread is dead and start a second one.

The sealed Run records the **launch attempt** after it returns, success or failure, using
`Run::caused_by` and the Spec row's approved hash. It never rereads an edited Spec file to
invent a new cause. A process killed during the attempt leaves no row: the cost of an
append-only seal. After a runtime starts, a failed ledger or board write is partial success;
the Thread stays registered and its checkout is retained. The claim remains when the Task
still exists; a concurrent direct deletion can leave a live agent without a card. The error
says that the agent started. Registration is shared with composer launches, including raw event bodies,
Block bridging and confinement. The `thread://launched` event introduces managed Threads to
the window before their events drain; agent Blocks still claim no Task of their own.

Cost pricing remains a named phase 4 absence. A container launch is composed once, at preview,
into the `Plan` the preview retains: the mounts, the image id, the argv, the Task's tier, the
placement's tier and the Ledger row's `isolation_detail` are all read from it, and the submit may
refuse it (the tier no longer offered, the daemon behind the pinned socket another one, the image
gone, the checkout resolving elsewhere) but never composes another. The preview carries
`Located` itself and its own note, preserving an unproven installation as distinct from an
observed absence. Prompt composition keeps the accepted default's field whitelist, never the
Task body or implicit file attachments. The prompt names the Role as a JSON string, or `Role:
none`, and ends with the Role's instructions verbatim, so the preview shows them before consent,
the Run seals them, and every host receives them as the first turn's text, never as a flag or a
shell word. A Role whose name, text, tile or colour changed since the preview, or that is gone,
stops the launch. The notes path is `.tervin/memory/<project>.md`. Approved notes
about the project are rendered into the worktree there before the agent starts, the preview lists
the file among what the launch writes, and the prompt's line says how many notes it holds, or that
there are none. No note's text is in the prompt. Notes that changed since the preview stop the
launch, as a base that moved does.

Board launch also requires the adapter's observed termination lifecycle. Profiles without it
remain visible with the missing Stop, Approve and Reject capability explained, and cannot be
selected or launched. The default is unsupported; ACP, Claude Code and Codex implement the
required shutdown observation. Model-only sessions keep their existing capability and are
refused by Board rather than gaining an unverified shutdown implementation.

The database is its own file and not `block-engine`'s. `PRAGMA user_version` is one number per
database, so two crates migrating one file would each stamp it with their own schema version and
each refuse the other's; and `block-engine`'s file carries `runs`, which is append-only under
triggers, while the board's rows are edited constantly. The migration mechanism is that crate's,
one `CREATE TABLE IF NOT EXISTS` batch and a numbered step only for a change the batch cannot
express, with two departures. There is no `ADOPTED_VERSION`, the constant `block-engine` uses to
tell a pre-versioning file apart from a fresh one at `user_version` 0; and the batch, the steps
and the stamp are **one transaction**, which is what earns the first departure. A file therefore
holds this schema and a version, or neither, so there is no third state for an adoption branch to
handle. With the batch outside the transaction, as it first was, a process killed between the two
left a file holding every table at `user_version` 0. That is harmless at schema 1, where the
shape really is version 1, and it is permanent damage at schema 2: the batch would add nothing,
the step would be skipped because the version already read current, and the file would be stamped
2 holding a version-1 shape with nothing that would ever offer it the step again. The earlier
argument for having no adoption branch was true at version 1 and would have stopped being true at
the first real upgrade step, which is the distinction the fix turns on. Because a stamped file
now certainly holds the tables, a launch that finds the current version returns before the batch
rather than after it.

**No write in this crate uses `INSERT OR REPLACE`.** That form is a delete followed by an
insert, and `foreign_keys` is ON, so the delete fires every cascade and every `ON DELETE SET
NULL` pointing at the row. Saving a Spec that had not changed at all destroyed its questions and
detached its Tasks; saving a Role unassigned it from every Task holding it; and re-sending a gate
request cleared an answer somebody had already given, reopened the item, and let a contradictory
answer through the check that reads the column the retry had just cleared. None of the three
failed and none said anything. Every write is now either `ON CONFLICT(id) DO UPDATE`, which
updates in place and fires nothing, or a plain `INSERT` where a second row under one id is a
mistake rather than an edit. `gate_requests` takes the second form on purpose: a recorded human
decision is never rewritten, and a duplicate id is refused rather than ignored, because the id is
the caller's to mint and reusing one is a defect rather than a retry. The narrowing also restores
what the unique indexes on `specs.slug` and `roles.name` always said, which `INSERT OR REPLACE`
had been overriding by deleting whichever row a new one collided with.

Three tables of section 8.3 are absent, and the absence is the point. `identity` has no reader,
since team sign-in is not built, and a table with no reader looks like a feature that exists;
`knowledge_chunks` and `knowledge_vectors` are spec 014's, whose index of a project's text is a
file of its own. `integrations` and `notifications` arrived with spec 015 at schema 12: what each
connector's last test observed, and every notification sent off this machine. Schema 13 is
spec 023's `task_criteria.spec_criterion`: the id of the Spec criterion a Task criterion proves,
empty on every criterion written before it, because nobody linked those. Schema 14 is spec 045's
six nullable `tasks` columns for a Task run on another host: `host_alias`, `remote_repo`,
`remote_worktree`, `supervisor_session`, `host_key_fingerprint` and `last_seen_at`, all empty on a
local Task. The alias is the only name of the host stored, because the person's `ssh` resolves
host name, user and port each time. They are read by `Store::remote_run` and written only by
`set_task_remote`, `set_task_last_seen` and a launch's own begin, refusal and finish, never by a whole-row save. Schema 15 is spec 002's
`routes`: one row per launch a route decided, from the launch window or `tervin route run`, naming
the rule, the runtime, the profile, the directory and when, and no word of the Task, its prompt or
a keyword that matched; a rating is that row's alone and no rule reads it. Only a shell run, which
waits on its own child, records an exit or a signal. `tervin route` opens the board with
`Store::open_current`, which creates, migrates and re-journals nothing. Schema 16 is spec 032's `decisions`: a person's answer to a question, whatever asked it (a `.tervin/specs` question, a spec-kit marker, an Orbit run), one row per question by its unique key `(project_root, source, question_ref)`, outside the Ledger's seal as `verdicts` is. No backfill: `spec_questions.resolution` keeps the answers an older build wrote, and the read draws them under any decision. Schema 17 is spec 043's `line_comments`: a comment a person wrote on one line of a Task's diff, with the hunk it was written on, kept until it is sent and deleted then, since the prompt it went in is the record. Schema 18 is spec 031's `arenas` and `arena_lanes`, two new tables written and read by `tervin-work/src/store/arena.rs`; "An arena is several launches and one ordinary Task" says what they hold. Schema 19 is spec 030's `routines`, `routine_fires` and
`routine_fire_tasks`: `UNIQUE (routine_id, fire_key)` is what makes a date fire once, so a claim
is flushed to the disk before any launch and every board connection flushes its checkpoints. Schema 20 is spec 013's `merge_queue`, one new table written and read by `tervin-work/src/store/merge_queue.rs`; "An approval waits as a row, and is not a verdict until it lands" says what a row is. Schema 21 is spec 043's `findings`: what an outside reviewer said of a Task's diff, as it said it, with what a person made of it, in `tervin-work/src/store/findings.rs`; a Spec's own findings are another thing. Schema 22 adds `from_thread`, `from_branch` and `from_worktree` to `arenas`: who a handoff arena took its Task from, NULL in every other arena. Schema 23 (#857) adds `merge_queue.base`, the merge base Review showed, and `verdicts.base`, the branch an approved pull request merged into; NULL is a row from before it, on which nothing is merged until the approval is given again. Schema 24 (#850) adds `arena_opinions`, what a judge answered about an arena and which commits it was sent. Schema 25 (#849) adds `source`, `detail` and `task_id` to `spec_questions`: a question a Grill raised is a row beside the file's own, with what its agent wrote and the Task it grilled; every older row reads `tervin-spec`, which is what it was. Schema 26 (#829) adds `merge_set_tasks`: the Tasks a person chose to merge together, with no foreign key, so a deleted Task still keeps its set from landing without it. `memory_notes` arrived with that spec, at schema 6: a note an agent proposed
or a person added, which is `proposed`, `approved` or `refused`, and only an approved one is ever
rendered. What is present beyond the
eight columns the plan names is the pair `actor_kind` and `actor_name` on `task_transitions`,
the same shape the ledger's `runs` uses, because decision 25 makes `spec_approve` a writer of
transition rows and a row recording those as a person's own drag would put an action in the
user's name that the user did not take. An actor kind this build cannot classify is kept as
`MoveActor::Unknown` with both columns as they were found, rather than read as a person.

## Terminal correctness

### The OSC scanner is hand-rolled, and non-destructive

Tervin *observes* escape sequences (OSC 7 cwd, OSC 133 prompt marks, OSC 8 hyperlinks, DEC private
modes) while passing the byte stream through to xterm.js untouched. A VT parser crate would consume
the stream and hand back a screen model: the wrong shape, and a second source of truth about what
the terminal shows. The pane supervisor does keep a model, for a window that was not there to see
the stream, and nothing live is drawn from it
([below](#a-reattached-pane-is-given-its-screen-and-its-bytes-when-there-is-none)).

The scanner handles CSI, DCS, APC and PM specifically so that `]` (0x5D, a legal CSI final byte) is
not mistaken for the start of an OSC sequence. Getting that wrong corrupts output in a way that only
appears with certain prompts.

### Markers can split across reads

A PTY read can end mid-escape-sequence. `OscHit.start_offset`, a `PendingMarker` on each chunk and a
`marker_carry` in the builder keep partial marker bytes out of Block output.

A read and a chunk are not the same thing. `OscScanner` reports no start offset for a sequence that
began in an earlier *call*, and the pump coalesces several reads into one chunk, so a marker split
across two reads of one chunk arrived with its head bytes inside `chunk.bytes` and no offset naming
them; the builder read that as "the head is in an earlier chunk" and silently discarded the output
in front of the marker. The head is now carried across reads by `ChunkAssembler`, which is also what
`block-engine`'s tests build chunks with, since they used to hand-write the same arithmetic.

### A mark counts only if the pane's own shell signed it

A Block is built from OSC 133, OSC 7373 and OSC 7, and anything that prints can write those bytes: a
file, a server's reply, a directory name in a prompt. Until #161 all of them were believed.
`crates/terminal-core/src/marks.rs` holds one secret per pane and decides, and it is asked in
`ChunkAssembler`, the one place that turns sequences into signals, so nothing above it needs a check
of its own. A mark with no good signature arrives as `ShellSignal::UnsignedMark`, which opens, closes
and names nothing. There is no exception for a pane with no secret: an exception is a place where the
fault still is.

Each choice there has a reason that a refactor could lose. `PtySession::spawn` makes the secret, in
the daemon or in the window, whichever owns the pty, so it crosses no socket. The environment names a
file and never holds the secret, because the kernel keeps a process's first environment readable. The
signature covers a count, so a copy of an old mark is refused; the end-of-prompt mark alone may repeat, and only
while it is the newest (the hook's `clear=done` aside, which bash follows with its prompt), because a line editor redraws its prompt. A signed payload with a control byte in
it is refused, since a program could open a sequence and let the shell's own mark finish it. The hash is
HalfSipHash-2-4, because bash 3.2, zsh, fish, PowerShell and nushell can all compute it with
builtins, and a process per prompt was not acceptable.

**The window follows the host.** It reads OSC 133 a second time, in xterm.js, to place cards and find
the prompt, and two readers that disagree is the defect again. So the host sends the payloads it
accepted on the pane's output channel, before the bytes that hold them, and `TerminalPane`'s handler
acts on a mark only if it is on that list
(`a_prompt_mark_the_shell_did_not_write_offers_nothing_and_opens_no_prompt`). The window is never given
the secret. A pane of a followed tmux on this machine has the list too; any other control-mode pane has none
and so has no marks.

The cost is every shell that was given no secret: nested, `exec`ed, in a container, or at the other end of
`ssh` with a hook placed there by hand. The pane says so, and can offer to set up a bash or zsh there; what that
shell then marks is kept apart from this one's (below, "A shell inside the pane's own"). [SECURITY.md](../SECURITY.md) lists what a
program running as you can still do, and `specs/signed-marks-161/plan.md` has the rest of the reasoning.

### The alternate screen pauses capture

When a full-screen program takes over (`vim`, `less`, `htop`), Block capture stops and the Block
notes how much was skipped: *"195 KB of screen redraws were not captured"*. Storing a megabyte of
cursor movement as a command's output would make the Block useless.

### `vim` is the test

`crates/terminal-core/tests/editors.rs` drives real `vim -u NONE -N` and real `less`:
alternate-screen enter and leave, editing and writing a file, surviving a resize, keeping screen
state across the mode run `:set mouse=a` emits, Escape reaching the program, and correct geometry.
Nothing is scripted: the binaries decide whether it passes.

Mouse reporting is not decoded. Nothing above `terminal-core` ever read it, because xterm owns the
pointer inside a pane and reports the tracking mode to the UI directly.

## The pane supervisor

`crates/terminal-core/src/daemon/` is a supervisor owning the pseudo-terminals and a client driving
them over a Unix socket; `crates/tervin-app/src/daemon.rs` is the process around it, `tervin daemon
start|status|stop`. A pane can now outlive the window that drew it.

**Tervin starts it at launch, by default** (#992, the owner's decision of 2026-12-27; it was opt-in
until then). `crates/tervin-app/src/kept.rs` starts it, stops it and lists what it holds, for the window
and for `tervin daemon` alike. `keepTerminals` in the appearance record switches it off from the next
launch, and so does "Reopen last session" being off, because no pane would come back to what was kept.
Panes already kept are then still shown again, and new ones are the window's own
(`switched_off_a_kept_terminal_is_still_shown_and_a_new_one_ends_with_the_window`). It is no login item. Where it cannot be started, the window
owns the panes itself and one line says so, as Settings does
(`without_a_supervisor_terminals_open_in_the_app_and_one_line_says_so`). A build driven by the e2e
harness starts none.

- **It is started with almost no environment** and in `/`. A pane is sent the window's, so a shell
  starts as it does in the window whoever started Tervin
  (`a_shell_starts_as_it_does_today_when_finder_started_tervin`), and a later window's pane carries
  nothing left over from an earlier one. A value that is not UTF-8 is not sent.
- **What is kept is said, and can be ended.** `quit.rs` names it and its third button ends what was
  named, by id; `kept_terminals` and `kept_terminal_end` are the list in Settings, Shell, read from the
  supervisor, so it is the same after a relaunch.
- **An update asks.** A supervisor of another version is asked what it holds
  (`terminal-core/src/daemon/inquiry.rs`, four JSON messages every version so far has), and an alert
  before the window opens names it. One that holds nothing is replaced; one whose list cannot be read
  never is.
- **The quick terminal is not kept.** No saved session names it, so nothing could come back to it.
- **A supervisor that goes while Tervin runs is started again by the next new pane**, never by a pane
  asking for its old session, which a new one has not heard of.

`tervin attach` (`crates/tervin-app/src/attach.rs`) shows a kept pane in any terminal: one more client,
which writes the replay and then the pane's bytes to its own terminal, and sends what is typed.
Ctrl-Backslash and then `d` leaves. The terminal's settings and the modes terminal programs switch
on are put back when it leaves, when the pane or the supervisor goes, on a panic and on the signals that ask
a process to end; `SIGKILL` cannot be. It records no Block and refuses to run in a pane of Tervin's, and a pane Tervin shows at the same
time takes the size of whichever asked last.

**Without an id it draws tabs and splits** (#1031, macOS, `attach/tabs.rs`). `attach/arrange.rs` reads the arrangement from
the window's saved session, read-only, and what was made from attach from `attach-tabs.json` in the data directory, which
the window does not read; a kept pane in neither is a tab, and a line says so. Each pane's bytes go through a
terminal of its own (`terminal-core/src/daemon/view.rs`, the supervisor's `Screen` again) and what is written out is that terminal's cells,
filtered to printable text, `CSI m` and spaces, so no sequence of a pane reaches the outer terminal.
`attach/keys.rs` holds the prefix and passes everything else on unchanged, a paste whole. A supervisor's `PaneStatus` says the
pane's `size` and how many `watchers` it has, both optional, so an older one that sends neither still works: on leaving, a
pane gets back the size it had unless somebody else has set another since, and a program's question is answered only
with one watcher known. When a connection goes, the supervisor itself gives a pane that has its size the one a remaining
connection last asked for (`a_pane_goes_back_to_the_size_of_who_is_still_there_whichever_viewer_leaves_first`).

### The registry did not move; it gained a second implementation

`TerminalRegistry` still opens panes in-process. `AppState::terminals` is a `Terminals` enum over it
and `DaemonSupervisor` with the same four calls, so every call site in `commands.rs` is unchanged
and the fallback path is the same code rather than a degraded imitation. What could not be kept
identical is `spawn`'s return: the registry hands back the `PtySession`, and the daemon arm returns
the supervisor's own observed `PaneStatus`, because a handle on this side would answer `is_alive()`
with a guess.

### The PTY is not split across the socket

The 6 ms/32 KiB coalescing, the 120 ms synchronized-output ceiling and the `tcgetattr` input gate
all live inside `PtySession::spawn`, and the daemon calls that function unchanged. The benchmark
finds the same median chunk count on both paths, which makes "the socket is not re-splitting what
the pump coalesced" a measurement. The supervisor is OS threads and a blocking `UnixListener` for
the same reason: an async runtime would have to be threaded through `PtySession`, where the timing
lives.

The synchronized-output hold is bounded twice. It is measured from the first request, so a program
that repeats the request cannot restart it, and a held batch is released at a quarter of a daemon
frame whatever the clock says
(`a_synchronized_hold_is_measured_from_the_first_request_and_bounded_in_bytes`).

**Input goes out on a thread of the pane's own.** `PtySession::write` queues the bytes and returns, so
a program that has stopped reading its terminal holds up its own pane and no other on the connection
(`a_pane_whose_program_is_not_reading_does_not_stop_input_to_another`). The queue is bounded, and a
write past the bound is refused with the pane and the count rather than dropped
(`input_to_a_pane_that_stopped_reading_is_refused_past_the_bound_and_says_how_much`).
**Terminal bytes never become JSON on this socket either.** Control is one JSON object per line, always
opening `{`; terminal bytes are a binary frame carrying the chunk's own bytes verbatim, with the
non-byte half of `PtyChunk` omitted when empty. `a_plain_chunk_carries_no_json_at_all` asserts that
on the wire.

### Disconnecting is not closing, and a client that falls behind is told

A client going away removes a subscriber and does nothing else, because `impl Drop for PtySession`
kills the child and only an explicit `Close` should do that: a reload that tidied up after itself
would kill the build the daemon exists to keep. When a child does exit, the supervisor records the
pane and its status before reaping, so a client attaching afterwards is told the pane finished
rather than refused. A subscriber's queue is bounded. Over 2 MiB, each pane with more than 64 KiB in it waits until it is
down to 512 KiB (next section). One that fills all the same, or that takes nothing for 10 seconds, is not
drained quietly: the backlog is discarded, a refusal *naming the loss* is queued in its place, and the
connection ends.

### A program that outruns its window waits

xterm.js throws away what is written once 50,000,000 bytes wait to be parsed, so a pane's program is made
to wait long before (#1073). `terminal-core/src/hold.rs` is a `Hold` per session, which the pane's reader
thread asks before each read: while it is held the kernel's buffer fills and the program's own write waits.
Typing, a resize, a signal and every other pane use other threads and go on
(`a_pane_that_waits_stops_no_other_pane_and_still_takes_ctrl_c`).

`tervin-app/src/output_flow.rs` counts, for each pane's `Route`, what was sent to its channel less what the
window said it has parsed, with `pty_output_read`, from xterm's write callback
(`ui/src/lib/outputread.ts`). Over 16 MiB the pane is held and under 4 MiB it goes on; the file says why
those. The daemon's panes are held with the `hold` message, per pane, and the daemon's own queue for a
connection holds them too.

- **A hold is a lease of 15 seconds**, which the host takes again every five while it waits. So a page that reloaded, a
  process that hung and a message that was lost all end by themselves. A report is a total since the channel
  began, so a later one makes up for it, and a channel is one pane to one page, so a stale one counts for
  nothing (`a_lost_report_is_made_up_for_by_the_next`).
- **With each, the window is asked where it is**, on the output's channel, which reaches a page whose timers
  WebKit slows. No output is sent for it, so a window that answers and draws nothing is sent no more however
  long it lasts (`a_window_that_answers_and_draws_nothing_is_sent_nothing_more`). One silent for half a minute
  is taken for gone, and its program runs on until it is heard
  (`a_program_whose_window_never_says_what_it_read_goes_on_and_ends`).
- **A hidden page goes on parsing.** xterm parses in slices with a `setTimeout` of no delay between them, which
  WebKit holds back for seconds in a page whose window is covered or whose Mac is locked. That page still
  answers, so its program would wait on it for minutes. `ui/src/terminal/hiddentimers.ts` makes such a timer a
  message while the page is hidden, and a message is not held back. The e2e build keeps its page visible, so
  only a release build behind a locked screen shows this
  (`output_is_parsed_to_its_end_while_the_page_is_hidden_and_its_timers_are_held_back` stands in for it).
- **`PaneStatus.holds` says a daemon can**, so the protocol took no step and no live pane has to end for
  this. An older one is never sent the message, which it would hang up on, and its panes, new ones too, do not wait
  (`a_daemon_from_before_this_keeps_working_and_is_never_asked_to_hold`).
- **A pane's program goes at the pace of its slowest viewer**, `tervin attach` included.
- **tmux control mode is not covered.** Every pane of a session is on one stream from tmux, so there is no
  reader to stop for one. Output xterm refuses, there or in a pane of an older daemon, is said in a notice.

### A reattached pane is given its screen, and its bytes when there is none

On macOS the supervisor keeps a terminal for each live pane, `daemon/screen.rs` over
`daemon/vt.rs`, and an attach is sent that pane's screen and history out of it before any live
frame, closed by a control message that is the boundary. Until #336 it was sent the pane's most
recent 256 KiB of output, and a pane showing a full-screen program was sent nothing.

The terminal is libghostty-vt 1.1.0, linked from upstream's prebuilt static library. It is beside
the stream and not in it: what the pane writes is broadcast first and exactly as written, and read
into the model afterwards, so the window's own xterm is still what decides what a live pane shows
and the scanner above is still what finds every signal. Five things follow from that:

- **It is written back as escape sequences**, so a replay travels as ordinary output frames and the
  window has no second decoder. The shell's screen comes first and the program's over it, so quitting
  `vim` uncovers the shell (`vim_and_the_shell_under_it_both_come_back_while_another_pane_is_busy`).
- **It is laid out for one size.** `Attach` carries the grid the window draws at, and the pane is
  resized to it and written back under one hold of its lock, because the cursor is placed by row and
  column. The boundary names the size it was laid out for, the window keeps its grid until it has read
  that far, and if the window was meanwhile resized the pane is told its new size then.
- **It never answers a program.** The library replies to a query only through a callback, and none is
  installed (`a_program_that_asks_the_terminal_a_question_is_never_answered_by_the_daemon`). Nor does
  the window's xterm, to anything in a replay: the replies it generates are dropped until the boundary
  has been read, and what a person types meanwhile is held and then sent
  (`answers_no_question_the_replay_asked_and_loses_nothing_typed_meanwhile`).
- **A sequence the attach cuts is finished.** The half already written is sent as the first live
  bytes, after the boundary, and the window writes nothing of its own between the two.
- **It is bounded.** At least the last 1,000 lines are kept, which is about 1.6 MiB for a full pane
  120 columns wide, and everything sent for one attach is at most 3 MiB: past that the newest history
  that fits is sent, and the count of lines left out. The pane's output waits while it is made, about
  20 ms for the heaviest pane that can be sent
  (`the_heaviest_pane_holds_its_output_up_for_less_than_a_tenth_of_a_second`).

What it cannot give back, `Replay.missing` says: history past a bound, image or file data the pane
wrote, terminal colours a program changed, and a cursor position a program saved (`ESC 7`), which the
library does not expose. `None` claims that nothing known was left out.

**The two measure text alike, one of two ways.** A character that takes one cell in the window and
two in the library shifts the rest of its line, so `ui/src/lib/graphemes.ts` measures with what the
library says of every code point, recorded in `terminal-widths.json`
(`the_window_measures_every_character_as_the_library_does`), and both are held to one corpus
(`the_columns_the_window_is_held_to_are_the_ones_a_held_pane_gives`, and `graphemes.dom.test.ts` over
the same file). DEC mode 2027 chooses: off, each character has its own width; on, a flag, a ZWJ family
or a letter with its marks is one character. The mode travels only in the pane's bytes. A pane opened
with the setting on has `CSI ? 2027 h` ahead of the program's first byte, and a replay begins with how
the pane was opened and then what it is in now, so a pane keeps its widths when the setting changes,
the window is another one, or the daemon is from before the mode was followed.

Some differences are left. With the mode off a flag takes two cells in the window, which is what
programs count, and four in the library. With it on, U+FE0E after an emoji that is wide takes a cell
back in the library, and xterm cannot. In either, a combining mark with nothing before it on its row
takes a cell in xterm and none in the library. And a replay is laid out in one mode, so joined
characters written before a program changed it are measured again, and an attach between the two
halves of one leaves them two. A daemon from before #1013 switches the mode off again after every
read, so a program that asked for it is measured without it in a pane that daemon gives back.

**It is off by default because of zsh and bash.** Their line editors add up the characters of a
cluster. On 2026-12-28 a line holding each of 41 texts was typed and edited four ways on a real
pseudo-terminal, and what was drawn was compared with what the shell then ran. It was wrong this many
times in 164:

| | before #1013 | mode off | mode on |
|---|---|---|---|
| zsh 5.9 | 48 | 48 | 72 |
| bash 3.2 | 11 | 9 | 38 |
| fish 4.10 | 69 | 60 | 44 |

**The bytes are still kept, for when the model fails.** The library can refuse a call, a pane over
1,000 cells on a side is not modelled, and off macOS there is no library. Such a pane is replayed from
its most recent 256 KiB, and where something failed the boundary says what. A crash inside the library
is not such a failure: it is in the daemon's process and would end it.

Three constraints make the byte replay safe, and they are one constraint three times. The buffer
holds *whole chunks*, because every offset a `PtyChunk` carries indexes its own bytes. Eviction is
from the front, because a suffix is the only shape that cannot paint a screen that never existed. And
a chunk that changes the alternate screen is dropped whole and takes the buffer with it, because
`1049h` and `1049l` are only meaningful as a pair and a ring that evicted the enter would hand a fresh
terminal a sequence with nothing to take it out.

The tests are in two halves. `crates/terminal-core/src/daemon/screen/tests.rs` compares two of
`vt.rs`'s terminals, one fed what a window that never left was sent and one fed what a window
attaching was. `ui/src/components/terminal-replay.dom.test.tsx` draws the same replays, recorded, in
the real pane and compares its xterm with one that was given everything, and
`the_replays_recorded_for_the_window_are_the_ones_sent_today` fails when the recording is not what the
daemon sends.

**An attach and an exit take turns.** The answer, the resize, the replay and the boundary are queued
under the pane's lock, and so is an exit, so a pane that ends during an attach is either answered as
ended or ends after the boundary (`an_exit_never_lands_inside_a_replay`). The answer also says whether
the pane is reading a password, which the window knows before anything typed is sent. A second attach
from one client while the first is unanswered is refused.

**The window says a pane came back in a notice, never in the pane.** The cursor is where the program
left it, which may be inside what it printed, so a line of Tervin's there would overwrite output, move
the cursor or split a sequence. The notice is raised for each pane on that pane's own boundary; panes
that would say the same words share one. A pane reattached after it lost its supervisor first scrolls
what it was showing up into its history, with the lines that say it was lost, because a screen is
drawn from the top left.

**The library is fetched, not built.** `scripts/libghostty-vt.sh` downloads the pinned release and
checks it by sha256, `pnpm app` and the other scripts that compile Rust run it, and `build.rs` only
links what is there: a build reaches no network, and a missing library is an error that names the
script. Its licences are in `THIRD-PARTY-NOTICES.md`.

### The daemon is the same binary

`tervin --tervin-daemon <socket>` *is* the daemon, dispatched in `main()` before any window,
database or Tauri context exists. This is [the hook client's
arrangement](#the-hook-client-is-the-same-binary) for the same reasons: `current_exe()` is exact
where a `PATH` lookup is a guess, and a second executable would have to be bundled, signed and kept
in step.

Single instance is an `flock` on `<socket>.lock`, taken before anything is bound, which makes "is
another daemon running?" a question about a live process rather than about a file: the kernel drops
the lock however the holder died, so a socket left by a `kill -9` no longer looks like an incumbent.
Detachment is `setsid` between `fork` and `exec`, and a `setsid` that fails is an error rather than
something to carry on past, since a daemon that only looks detached dies with the terminal that
started it. **Nothing kills a daemon that holds a terminal to make room for a newer one unless the
person was shown what would end and said so:** version skew is refused by both
halves with a sentence naming both protocol versions, and the incumbent keeps running, because it
holds the user's builds.

**A new signal variant always costs a protocol version.** `ShellSignal` is tag-dispatched, so an
app handed a frame carrying a variant it does not know fails to parse the whole chunk, every
signal and offset in it, and the pane it feeds goes quiet mid-stream. Version 3 was taken for
`ShellSignal::Progress`, version 4 for `ShellSignal::ProgramStatus` and version 7 for the signed marks
of #161;
`an_app_from_the_release_before_program_status_is_refused_not_half_understood` holds the refusal at
the handshake, before any pane exists to feed.

**A refusal names what it refuses.** `ControlMessage::Refused` carries `about`, the request and
its pane, beside the reason. A resize, a close and a write are never acknowledged when they work,
so the refusal of one arrives whenever it arrives, and until version 5 the client took the first
refusal to land as the answer to whichever call was waiting: a spawn was reported refused on the
strength of a resize for a pane that had just gone. The client now takes a refusal as its answer
only when it names the request in flight, and files any other with `last_unprompted`
(`a_refusal_about_a_resize_is_not_taken_as_the_answer_to_a_spawn`). A refusal with no `about` is
about the connection, such as version skew or a client that fell behind, and still answers what is
waiting. Version 5 was taken for the client's half of that claim, not for the wire: a version 5
app on a version 4 daemon would read every refusal as about the connection.
`an_app_from_the_release_before_refusals_named_their_request_is_refused_not_half_understood`
holds the refusal at the handshake.

**The Codex session of a pane is read from the names of the files it has open** (#1006). Codex says none on the terminal, but the
process holds `thread-writer-locks/<uuid>.lock`. `tervin-app/src/codex_panes.rs` looks each 15 seconds at the job in front
of each pane, with `terminal_core::process::open_files`, and sends every window `pane://codex-sessions`. The window saves the answer
with its layout, as `agentSession`, because after a crash there is no process to ask. Exactly one lock, in the Codex home a new shell
would use, is a session; two, as after `/new`, are none (`the_one_session_a_panes_codex_has_open_is_known_and_two_are_not`).
Nothing is read while "Reopen last session" is off, and never what a file holds.

**An idle agent in a pane can be paused** (#1006), off by default (`pauseAgentsAfter`, minutes, 0 is never).
`tervin-app/src/agent_pause.rs` decides and `terminal-core/src/job.rs` signals. It pauses only what
was seen to be idle: the agent said its turn ended, nothing since, and nobody gave it a line; no output, input or focus for that long;
the job in front is the one that spoke, by id and start time, and its leader has the agent's own name, which the `ssh` or `tmux` in
front of a far agent has not; and everything else in the job is a server, started within 30 seconds of an agent Tervin saw start and
before it was first asked anything. All of it together used under 1% of a core between two looks. A server that is waiting on the
network cannot be told from an idle one.
- **The shell is stopped first and goes on last.** A stopped foreground job alone makes zsh, bash and fish take
  the prompt back. Tested on all three
  (`an_idle_agent_is_paused_and_its_shell_notices_neither_that_nor_the_going_on`). A shell inside the pane's
  shell is therefore left alone: the outer one would see it stop.
- **It never needs Tervin to go on.** A `/bin/sh` holding a pipe from Tervin is started before anything is stopped, and
  lets it go on when the pipe ends (`an_agent_paused_by_a_tervin_that_was_killed_goes_on`).
- **What another process types or ends is seen at the terminal.** `tervin attach` writes to the daemon and not through the window,
  so once a second the window asks a paused pane's terminal whether bytes wait there unread, and whether its job is still stopped
  (`what_is_typed_from_elsewhere_reaches_a_paused_agent_and_the_pane_says_it_goes_on`). The daemon has no part in it, so an older one will do.

**A pane's answer names its child.** `PaneStatus.child` is the pane's process id with the start time
`terminal-core/src/process.rs` read from the kernel (`proc_pidinfo`, `PROC_PIDTBSDINFO`) once, at the
spawn, so a reader can tell that process from a later one holding the same id: it compares two
copies of one stored kernel value, which no clock change alters. `None` for a pane the daemon holds
only the exit of, or whose child it could not read. Version 6 was taken for it (spec 040, Part B): a
version 6 app on a version 5 daemon would see no child in any pane, which is about the daemon's
build and not the panes. Its consumer is spec 040's access mode (Part A): `tervin-app/src/peer.rs`
walks a control-socket caller's parent chain to one of these, asking the daemon on a connection of
its own so a slow answer cannot end the one carrying the panes' bytes. `an_app_from_the_release_before_pane_child_pids_is_refused_not_half_understood`
holds the refusal at the handshake.

**A replay is a screen, and both halves have to know it.** Version 7 was taken for the size on
`Attach`, the size and `alternate_screen` on `Replayed`, and `secure_input` on `PaneStatus` (#336). A
version 6 app would write its lines over a full-screen program, and would be sent a screen for
whatever size the pane was last given.
`an_app_from_the_release_before_screen_replays_is_refused_not_half_understood` holds the refusal.

### A lost connection is not an exit

When a daemon goes while panes are live, the window knows it can no longer reach them and does not
know whether the children are running. So `pane://supervisor-lost` is its own event,
`Pane.supervisorLost` its own field and the strip its own component, rather than a reuse of the exit
path: `pane://exited` and the Disconnected strip are about a process Tervin watched finish, with a
status it was given. The pane writes the connection's reason, hides its cursor, stops accepting
input, and offers to look for the session again. `no_pane_looks_live_after_its_supervisor_goes`
asserts the recorded reason contains none of "exited", "exit status" or "finished". The pane writes
the connection's reason, hides its cursor, stops accepting input, and offers to look for the session
again.

### What the daemon still does not do

- **A Thread the app started is not in it.** Only pseudo-terminals moved. An agent Tervin launched is a
  child of the window, is never written to a session snapshot, and cannot be reattached to;
  `pty_attach` deliberately builds its pane with no thread id. What survives is its row: the launch
  record and the session id its runtime reported. `thread_resume`, on a press in its menu, starts
  it again with the runtime's own resume, as the same Thread, in its own worktree, under the profile,
  mode, Role and token limit it ran with; it sends no prompt, and refuses with a sentence where any of
  those cannot be established (`crates/tervin-app/tests/thread_resume.rs`). `thread_start` with a
  `resume_id` continues a session as a new Thread, and holds it the same way: `stored_session` finds
  the Thread that ran it, by any session id its runtime reported, and the new one keeps the mode,
  Role and token limit on that Thread's record or is refused; so does `thread_resume` where another
  Thread's record puts the session under a Role. A Thread launched for no Task had no hold and gets
  none, and a session seen only in a pane, or in no record, is continued as asked (#718). A session
  whose Task is now held by a Thread it never ran as, or by an arena's lanes, is refused and told who
  holds it (`task_held_by_session`, #844). The new Thread is not the one the Task names, so whatever
  starts or ends work on a Task asks `ThreadRuntime::task_hold` instead: no session is started beside a
  Thread running for its Task (`refuse_beside`; another lane of an open arena aside), a launch and a
  handoff wait for each such Thread, and a verdict stops it first. The check and the registration are
  under `AppState::verdicts`, as a resume's are. An ACP
  agent launched with no mode named is held to the one it reported when its session opened, kept
  apart from a mode anyone asked for: a session it loads in another is put back in it before
  anything is sent, or stopped. A mode the agent moves itself to is an event on the timeline and
  changes neither. Where neither is on record, as for a session stored before Tervin kept the
  reported one, the session goes on and a notice says its mode was not checked (#782).
- **A fork is a launch, not a resume.** `thread_fork` (#915) builds a composer launch from the parent's
  `LaunchRecord` and takes the same path, so `stored_session` holds it to the parent's profile and mode;
  a Thread of a Task or a Role is refused, because its hold is one agent's. `AgentRuntime::fork` refuses
  by default and is never replaced by `resume`, which would write into the original conversation. The
  worktree is cut at the parent's own HEAD, and its recorded repository is the parent's, where the deny
  rules are read. It never shares a tree. The link is `Thread.lineage.parent` and nowhere else: a runtime
  may count a fork's tokens on from its parent's, so a sum over Threads has to read it
  (`crates/tervin-app/tests/thread_fork.rs`).
- **A Claude Code fork is watched, because nothing answers before its first prompt.** Codex names the
  copy in reply to `thread/fork`; Claude Code names it in `init`, with the first prompt already read
  (#1017). So `agent-runtime/src/claude/fork.rs` hashes the original's transcript before the launch,
  compares the session `init` names, and reads the file again at the first `result`. A copy that is the
  original ends at once and says the prompt may be there. Its capability is `Partial` always, and its
  note says "seen" only in a process whose own `ForkWatch` saw the whole sequence.
- **Shortening is asked for, and reported by the agent or not at all.** `AgentSession::compact` (#1017)
  refuses by default with the `compact` capability's own words. `context.compacted` is made only from an
  agent's report (Claude Code's `compact_boundary`, Codex's `contextCompaction` item), and its counts
  are that report's or absent. `mid_turn` is apart from `turn_active` because Claude Code takes a prompt
  during a turn: the second says a prompt would be refused, and Claude's is always false.
- **Blocks resume after the reattach, and the window says so.** Replayed bytes are never fed to a
  fresh `BlockBuilder`, so the command someone reattached in order to watch is the one that will not be
  captured. The notice states that.
- **A pane belongs to one window at a time.** It can move to another (#980, below). Workspace windows
  (#330) are webviews of one process, so there is one `AppState::panes`, keyed on ids `pty_spawn`
  mints and no two windows share, and one `BlockBuilder` per pane. `PaneState::window` records the
  owner. `two_clients_attached_at_once_are_fed_the_same_pane_and_the_daemon_prefers_neither` still
  holds: two *processes* attached to one pane would each record its commands, and nothing on the
  socket decides between them.


## Local formats and their stability

A schema stamp says what the reader understands, not that the format is stable from
that version. No stable baseline has been declared. The
[formats survey](../specs/046-distribution/formats-survey.md) names the readers
and explains what they do with unfamiliar input. The tests listed here exercise
the named readers or fixtures. They do not promise forward compatibility.

| Format | Current format version | Stable since | Test |
| --- | --- | --- | --- |
| Workspace SQLite | schema 4 | not stable | `block-engine/tests/schema_fixtures.rs` |
| Board SQLite | schema 26 | not stable | `tervin-work/tests/schema_fixtures.rs` |
| SQLite sidecars | — | not stable | No format compatibility test |
| Pre-step copies | the store's previous schema | not stable | `block-engine/tests/copy_before_a_step.rs`, `tervin-work/tests/copy_before_a_step.rs` |
| Agent profiles | — | not stable | `agent-runtime/src/profile.rs` parser tests |
| Terminal profiles | — | not stable | `session-manager/src/terminal_profile.rs` parser tests |
| ACP MCP configuration | — | not stable | `agent-runtime/src/mcp.rs` parser tests |
| Isolation defaults | — | not stable | `tervin-app/src/isolation_defaults.rs` reader tests |
| Container records | — | not stable | `agent-runtime/src/isolation.rs` record reader tests |
| Imported terminal themes | — | not stable | `tervin-app/src/commands.rs` theme reader tests |
| Generated shell scripts | — | not stable | No format compatibility test |
| Saved session | JSON version 1 | not stable | `ui/src/lib/session.test.ts` |
| Saved local layouts | JSON version 1 | not stable | `ui/src/lib/layouts.test.ts` |
| Saved pane scrollback | — | not stable | No format compatibility test |
| Workspace scalar settings | — | not stable | No format compatibility test |
| Workspace JSON settings | — | not stable | No format compatibility test |
| Saved connection profiles | — | not stable | `tervin-app/tests/connection_profiles.rs` |
| Project workspace consent | — | not stable | `tervin-app/src/state.rs` consent tests |
| Block output spill | — | not stable | `block-engine/src/builder.rs` spill tests |
| Tervin-managed worktrees | — | not stable | No format compatibility test |
| Daemon socket | — | not stable | No format compatibility test |
| Control and hook sockets | — | not stable | No format compatibility test |
| Generated Claude hook configuration | — | not stable | No format compatibility test |
| Daemon log | — | not stable | No format compatibility test |
| Renderer recovery markers | — | not stable | No format compatibility test |
| Project workflows | — | not stable | `block-engine/src/workflow.rs` parser tests |
| Project notebooks | — | not stable | `block-engine/src/notebook.rs` parser tests |
| Project saved commands | — | not stable | `block-engine/src/workspace_dir.rs` reader tests |
| Project layouts | JSON version 1 | not stable | `ui/src/lib/layouts.test.ts` |
| Project triggers | — | not stable | `block-engine/src/workspace_dir.rs` trigger reader tests |
| Project Dockerfile | — | not stable | `block-engine/src/workspace_dir.rs` Dockerfile reader tests |
| Project specs | — | not stable | `block-engine/src/spec_file.rs` parser tests |
| Project sidecars | — | not stable | `block-engine/src/sidecar_file.rs` parser tests |
| Extensions | manifest `api = 0` | not stable | `block-engine/src/extension.rs` parser tests |
| Extension catalogues | index `format` 0 | not stable | `tervin-app/src/extension_catalogue.rs` parser tests |

Both stores ask a file's stamp before opening it for writing, in
`tervin-core/src/schema_stamp.rs`, because asking through an ordinary connection is a
write: a read of a file in WAL mode takes a read mark in its `-shm`, and a connection that
finds a WAL nobody holds folds it into the file on close. The file's header is read
through an `immutable` connection, which touches neither, and the WAL's committed frames
from its bytes. Not with a plain file handle on the database, because closing one drops
every POSIX lock the process holds on that file, another connection's included. A file a newer build wrote is refused with every
byte, WAL and `-shm` included, as it was, and at launch the refusal is said in an alert
before Tervin quits, with neither store opened and no directory made. The same module
keeps the pre-step copy: before a step brings an existing file to version N, the file as
it was, WAL included, is written beside it as `<file>.before-v<N>`, readable only by its
owner, and the previous copy is removed. A copy that cannot be written stops the step.

## Blocks

A PTY merges stdout and stderr into one stream, so `block-engine` does not claim to separate them:
the model documents it, and the UI never shows a stderr filter it cannot honour. Output is inline up
to 256 KB and spills to disk beyond that, capped at 64 MB; diagnostics, test summaries, ports and
paths are parsed out, with path existence capped at 200 checks so a pathological line cannot stall a
build. FTS5 queries sanitise user input, because typing `foo(` mid-search would otherwise error
rather than matching nothing yet.

**The store carries a schema version.** `block-engine/src/store.rs` keeps it in SQLite's own
`PRAGMA user_version` rather than in a table of its own, so it is readable before any query runs,
and upgrades are an ordered seam each migration is added to. A file whose version is *ahead* of this
build is refused with both numbers named: an older binary reading a newer schema half-works on a
user's history, which is worse than not opening it. It went to 2 when phase 3 added `runs.task_id`
and `runs.spec_hash`, to 3 for the ledger's recorded end, and to 4 when spec 005 added
`runs.role_id` and `runs.role_name`; the ledger section below says why sealed columns are worth a
bump when an unseen column usually is not.

**One connection migrates a file at a time.** The app and `tervin mcp` open the same databases, so both
this store and the board's take SQLite's write lock before they read the version, and read it again
under that lock. The one that waited finds the work done, or refuses a version that became newer than
it while it waited (`two_openers_of_a_board_one_version_behind_run_its_step_once`,
`a_newer_stamp_committed_while_a_workspace_opener_waits_is_refused_and_left_as_it_is`). A wait past the
five-second busy timeout fails the open with a sentence naming the file, and changes nothing in it
(`an_opener_that_cannot_get_the_lock_fails_by_name_and_changes_nothing`).

**A long Thread is held whole at its new end only.** The window keeps the newest 5,000 events of a
Thread, live or read back, and every older one of a kind some view derives a state from: requests,
answers, plans, tool calls, costs and edits. `Store::thread_page` applies the same rule in one
transaction, except that it reads at most 15,000 of the older tool calls and file reads and says when
there were more (`a_long_thread_s_newest_page_is_its_newest_rows_in_insertion_order`,
`the_cap_never_drops_an_event_a_waiting_state_depends_on`). What is left out is counted, and Show
earlier events reads it a page at a time into the panel, never through the live reducer. A live run of
nothing but tool calls is therefore not bounded.

### A trigger matches where the Block is assembled, not where the bytes arrive

A trigger is a user's regular expression run over output a line at a time. It lives in
`block-engine/src/trigger.rs` rather than in `terminal-core`, which already touches every byte,
because a match has to say *where* it happened and a raw stream has neither escape sequences
stripped nor a line number that means the same thing to everyone. `parse::AnsiStrip` is the one
stripper and `BlockBuilder::append_output` is where marker bytes have already been split out, so
`TriggerHit::line` is the number `BlocksPanel` draws. The trigger also inherits the Block's two
suspensions: the alternate screen pauses matching, and `start_command` restarts the line count.

**A trigger's highlight is anchored to a Block, and there is deliberately no decoration in the live
pane.** A pane's scrollback lives inside xterm, is re-wrapped on every resize and is keyed by a pane
id minted per process, so a row index points at different text after the next restore; and a match
is an event, which cannot be ordered against the bytes it matched. The mark that *is* drawn is on
the Block, written once when the command ends.

**A trigger's command waits for the Block it matched in to close, and that wait is not an
optimisation.** A match arrives *during* a command by construction, so the pane's foreground process
at that moment is the command that matched and not the shell, and nothing in Tervin knows what a
pane's foreground process is. `block://finished` is the shell's own hook saying it is back at a
prompt, and that is the whole of the evidence there is. A match with no Block is refused by name.
What was true as it matched may not be by then, so `AppState::match_refusal` asks again at the two
doors it leaves by, `pty_write` and `start_thread_agent`, and is the one place that does.

**A project's trigger runs only from the files that were approved.** The set in force carries the
digest it was read at, and `AppState::match_answer` lets a command or a Thread out only where the
answer covers both that and the files on disk. Files approved in another window leave this one with a
set nobody approved, which is `TriggerConsent::OtherFiles` and is said as that; the thread that
follows the stored triggers then loads the approved files, within a few seconds (#444). A match
withheld because its trigger is not the one approved keeps its pane until its Block finishes, as its
command would have, so no other trigger's runs in its place. One from a directory nobody approved,
or from changed files that were never the approved ones, keeps nothing, so neither a clone nor a
pull can stop the reader's own triggers.

### A capture waits for the Block it will be written on

A Block reaches the database when it *finishes*, and until then `Store::add_annotation` and the
foreign key both refuse it, while a match happens *during* a command. So
`tervin-app/src/trigger_capture.rs` holds captures in memory and writes them from the thread doing
the upsert, before `block://finished` is emitted. The queue is filled by somebody else's program, so
both bounds are stated: past a hundred marks on one command the count is written down as one, at the
line where the marks stopped, and a second bound evicts the oldest Block still waiting, since a pane
killed mid-command never finishes one. `matches_past_the_cap_are_counted_rather_than_queued` and
`a_block_that_never_finished_is_evicted_rather_than_kept_forever` are the claims. The note names the
trigger that wrote it and `annotations_fts` indexes the text, so a trigger's name typed into
History's filter finds the run it fired on.

### The index does not walk protected folders

macOS guards `~/Desktop`, `~/Documents`, `~/Downloads`, `~/Music`, `~/Pictures`, `~/Movies` and
`~/Library` behind permission prompts, and rooting the file index at the home directory produced a
burst of them on launch, including one asking a terminal for access to Apple Music. `filter_entry`
refuses incidental descent, while a root *inside* one of those folders still indexes normally: a
user who opened `~/Documents/project` asked for it. `default_project_root` prefers `~/Projects` and
its siblings over `~`.

### The project root follows the focused pane

Four surfaces disagreed about which project was open, and the one deciding where an agent wrote was
the wrong one: the pane footer read the pane's own working directory, while the project tag, the
file explorer, the status bar and a Thread's launch directory all read `environment.project_root`,
resolved once at startup and never revisited.

**The decision, taken on 2026-08-22: the project root follows the focused pane's working directory.** A
root fixed at launch and moved only by *Open a different project* was rejected because it keeps the
footer and the tag disagreeing *by design*, which is the whole of the incident.

The root is not only a label. It is the boundary `confined_to_project` compares against, so it
decides which directories the explorer may enumerate, which paths a question from the webview may
reach, and where the next Thread is started. That is why the refusals below are as long a list as
the decision.

**What the root is.** The outermost repository enclosing the focused pane's directory, outermost rather
than nearest because a submodule or nested package is still part of it, and the directory itself
when there is no repository around it. `enclosing_project` answers both, and it is the walk
`default_project_root` already used at launch.

**What moves it.** Three routes, all arriving at `open_project`, the single body for the index rebuild,
the remembered project and the `.tervin/triggers.toml` reload. Each clause names the code and the
test, because this list is the half that was wrong with nothing failing: it said focus moved the
root while the code moved it only for a *click*.

- **A `cd` in the focused pane that lands in a different project.** The pane's own
  directory is the one truth and every other surface is its consequence.
  (`focusedPane(s)`, `focusedPane(previous)` in `followFocusChanges`;
  `moves_the_window_to_the_project_the_host_resolves_around_it`)
- **Focus moving to a pane that is in one** by click, by `mod+]` or `mod+[`, by switching
  tabs, or by closing the pane in front of it. The trigger is the focused pane's directory
  rather than a list of the setters, because that list was already missing four of them.
  (`focusedPane(s)`, `focusedPane(previous)` in `followFocusChanges`;
  `moves_the_window_to_the_project_of_the_pane_now_being_looked_at`,
  `moves_the_window_when_the_keyboard_moves_focus_to_another_projects_pane`,
  `moves_the_window_when_a_tab_switch_puts_another_projects_pane_in_front`,
  `moves_the_window_when_closing_a_pane_hands_focus_to_another_projects_pane`)
- **_Open a different project_**, from the palette or a `tervin://project/…` link, which
  then holds until the focused pane next reports a directory the root was not decided from.
  (`environment: { ...s.environment, project_root: root }` in `adoptProject`;
  `does_not_undo_a_project_chosen_by_hand_when_that_pane_is_clicked_again`)
- **And a root that has not changed is not a move**, in any of the three: otherwise every
  prompt would be an index rebuild, and picking the project already open would announce a
  change nobody made. `follow_project` refuses it in Rust for the typed route; this is the
  same refusal for the two that arrive already done.
  (`previousRoot !== undefined && previousRoot !== root` in `adoptProject`;
  `does_not_announce_a_move_when_the_project_chosen_is_the_one_already_open`)

**What does not move it.** Each clause names the guard that refuses it, the function that guard is
in, and the test that is the claim.

- **A `cd` into a subdirectory.** `cd crates/inner` is a move inside one project, and
  re-rooting the window there is exactly the risk the decision was taken against.
  (`enclosing_project` in `project_root_for`; `a_cd_into_a_subdirectory_keeps_the_repository_as_the_root`)
- **A pane nobody is looking at.** Following a background pane's `cd` would move the file
  index, `@path` completion and the next Thread's directory with nothing on screen changed.
  (`tab.activePaneId !== paneId` in `followFocusedPane`;
  `does_not_move_the_window_when_the_pane_is_not_the_focused_one`)
- **A remote pane.** `~/src` over ssh may also exist on this machine and be a different
  project, so there is nothing local to resolve that directory against.
  (`pane.remote` in `followFocusedPane`;
  `does_not_resolve_a_remote_panes_directory_against_this_machine`)
- **A pane inside a Thread's worktree.** Those checkouts are outside the project on purpose,
  and the worktree registry is the only thing that widens `confined_to_project`.
  (`worktrees.iter().any(|root| is_within(cwd, root))` in `project_root_for`;
  `a_cd_into_a_thread_worktree_does_not_move_the_root`)
- **`/`, the home directory, and everything above it.** `cd ~` is how a person gets out of
  the way, not how they ask for their account to be indexed, and `cd ..` from there is every
  account on the machine. The refusal is the whole ancestry, in one function shared with
  `default_project_root`. (`carries_no_intent(cwd, home)` in `project_root_for`;
  `a_cd_to_the_home_directory_does_not_move_the_root`,
  `a_cd_above_the_home_directory_does_not_move_the_root`)
- **A directory that is no longer there.** A pane whose working directory was removed under
  it keeps the root where it is, rather than pointing the file index and every confinement
  check at nothing. (`root.is_dir()` in `project_root_for`;
  `a_cwd_that_no_longer_exists_does_not_move_the_root`)
- **A Thread that is already running.** Nothing re-parents a live process: a Thread keeps
  the directory it was spawned with. That is a difference nobody can see, so a root moving
  while something is working puts one line on the notice rail naming both directories. (`runningThreads` in `adoptProject`;
  `names_the_directory_the_thread_keeps_and_the_root_the_next_one_starts_in`)

`ui/src/lib/docs.projectroot.test.ts` reads each clause back out of this section, finds the guard
inside the body of the function named beside it and the test by its name, and reads
`project_root_for` in the other direction, so a refusal added to the code and not written down here
fails too.

## Rules

**Compound commands are split before classification.** `echo hi && rm -rf /` is not judged on `echo`.
Splitting happens on `&&`, `||`, `;`, `|`, and inside `$()` and backticks, before any pattern runs.

**Unparseable is `Moderate` and unenforceable, never `Low`.** A command Tervin cannot inspect is not a
safe command. **A workspace grant keys on the exact action text, the host, the runtime actor and
the place**, which is the Thread's own worktree or the project root that holds the request's
directory, resolved through links; a task grant keys on the text, the actor and the Thread. So
approving `rm -rf build` never licenses `rm -rf /`, nor `rm -rf build` in another project or from
another runtime.

### A rule is changed in the window, and is recorded before it decides anything

Spec 006 lets a person add rules from the window, and narrows that to the one direction that cannot
let anything through: `rules_add` takes a `RuleDraft` (no id, no source; `deny_unknown_fields`
refuses one that carries either) and refuses every effect but `deny`, because a deny rule decides
before grants and holds nothing, while an ask rule can seed a standing grant that outlives it and an
allow rule lets something through. An allow rule never decides a command line the classifier asks
about, nor any other action rated High or Critical (`an_allow_rule_never_decides_a_line_the_classifier_asks_about`); a
check switched off in Settings is not one that asks, and a control-socket verb is decided by its
`match: control` rule at any rating below Critical, because no other rule can allow it. `rules_remove` takes only a rule whose `RuleSource` is
`user`.

`rules_switch` takes only a built-in rule that asks (`PolicyRule::can_be_switched`). The classifier
asks about what the built-in rules match, on purpose, so a switch over the rule alone would change
nothing: each rule names the classifier's `checks` it stands for, and with it off the line is
classified again without them (`classify_without`). Everything else found still asks, the c1a352a
floor included, unless each of its reasons was found again by a reading where the check has a name.
The rating a person is shown stays the whole one.

`RulesEngine::edit_rules` is the order of every change: the `kv` row and its audit row are one
transaction (`Store::record_settings`), under a mutex of its own, and the set is swapped in only
once that returned, so no evaluation sees a change without its row and none waits on the write. A
rule is one row whose key is its id, `rules.user:<id>` or `rules.switch:<id>`; `stored_rules` puts
back at launch only what Settings could have written, and says what it left out. `settings_set`
refuses both prefixes and `rules.project:`, and `rules_remove` and `rules_switch` refuse any window but the main one.

`RulesEngine::preview` is `evaluate_with` with nothing held: one body, `decide`, answers both, and
only an evaluation puts its request in the pending set, so a preview and an evaluation of one line
cannot disagree. It returns the rule that decided, an ask rule's included, which an
`ApprovalRequest` does not carry. `commands::preview_line` adds the alias expansion and the
inspection, and both the Settings field (`rules_preview`, as the person, standing where
`rules_evaluate` stands a line: a named pane's own directory and host, so a pane that ssh'd away is
not met by this machine's project rules, #659) and `tervin ctl try-command` (as the context `send-text --submit` is decided
under) answer through it, so an agent is told what the person is,
except about a write outside the open project, which asks only for an agent (#521, below).

A third source, `RuleSource::Project`, is a project's `.tervin/policy.yaml`
(`tervin-app/src/project_rules.rs`, read whole by `workspace_dir::policy`). The `.tervin/` panel lists
it with its rule count or its problem (`project_rules::listed`, which puts nothing in force), apart from
the files the directory's one answer covers. Each of its rules carries
`within`, the project's canonical root, and the engine reads a rule with `within` only for an action
whose canonical `cwd` is inside it, or inside the Thread worktree `Ground::repository` says was
cut from it, a Task's check there included (#919), and a partner's review of it (#922). Until Review
has filled the registry after a restart, `AppState::ground_at` reads the row Tervin recorded for a
checkout of its own and puts the place it was cut from in `Ground::held_to`, whose denies and asks an
action meets and whose allows it does not (#922); an action that cannot be placed meets its denies
and asks and never its allows. `project_rules::meet` reads the file each time an action is placed and
`RulesEngine::meet_rules` adds the denies and asks not in force yet (#938). It takes nothing out, so two
requests that read the file at different moments cannot undo each other; its allows are in force only while
`rules.project:<consent key>` holds the digest of the bytes on disk, which `rules_project_answer`
writes after reading the file again. An allow with `within` decides only when the engine's
vouch hook (`RulesEngine::vouch_with`, installed in `AppState::with_terminals` as
`project_rules::vouches`) says so at that moment: a local host, no nested `.git` between the
place and the root, the approved digest being that of the file on disk, and that file's rules being
exactly the project's rules the decision read, which the engine hands the hook: another Tervin can
approve a revision this one has not read, and an allow it keeps is not approved as part of a set
missing that revision's denies. Read
at launch, at `reload_project_triggers`' moments and by `rules_project`, one at a time; a root's
set is replaced under `edit_rules` after a `project_rules_loaded` audit row, and a read that
finds other bytes deletes the approval first, with its audit row in the same transaction
(`Store::record_settings_as`).

A request over the control socket is rated as a `Subject::Control`, and `decide` is told so: it
takes an allow for it only from a `Pattern::Control` rule (`match: control` in the file) whose
`request` equals the action text byte for byte, and never from a rule of a command kind, which a
person writes about a shell line; a `Control` rule matches no command line. A `send-text --submit`
is a command line and is decided as one. Denies and asks of
every kind still hold a control request back. `RulesEngine::preview_subject` runs the same body
holding nothing, for a verb only a rule decides (`tervin ctl launch-task`, a close that would end
something): nothing reaches the pending set, so no window can draw what was already refused.

### Git is read as an allowlist

`rules-engine/src/git.rs` reads a git command against git 2.54.0's own option tables (spec 054),
because a list of dangerous forms did not converge: seven review rounds each found more destructive
git lines rated Low. The question is turned round. A git line is Low only when every word on it is
plain text the shells hand to the program unchanged (no variable, substitution, glob, brace, `~` or
`=` outside three places), nothing else on the line can change the shell git runs in, and every word
of the git command was consumed by an everyday Low entry of its subcommand's table or a Low operand
shape. Anything else asks, with a reason that says what Tervin did not read rather than what git would
do. No push is Low, because local text cannot establish which refs a push changes on the remote.
`rules-engine/src/git_others.rs` is generated from the captured tables and holds, per subcommand,
every option git lists that the everyday table does not name, each not read as safe, so the tables
cover git's whole list and a test holds them to it both ways. Beside git, the same module makes three
things ask on every line: a builtin that sets shell state (`setopt`, `set -a`, `typeset -i`), a GIT_*
variable that names a program, and a line whose text names a way into a terminal session outside the
gate (`tmux`, `nc`, `tervin ctl send-text`, the daemon's socket). What is not read, configuration files
and the shell as it stood before the line among them, is written down in `SECURITY.md`; the floor at
`c1a352a` still holds every line, with two exceptions the owner made: a commit message body in one of
Claude Code's two shapes (spec 054, FR-034), and `gh release view` and `gh release list`, which
`classify.rs`'s `release_reads` has every reading take for `gh pr view` and `gh pr list` (#522). That
second one needs the whole line to be read: a flag, a neighbouring command, a redirection or a word
it does not know, `--web` and every other `gh release` command still ask.

An agent's file write under `.claude/circuit-breaker/` always waits for a person, once each time: no
allow rule and no grant answers for it, because that file is the session the agent is held to (spec 022
FR-007). A deny rule still refuses it. A command that writes there is circuit-breaker's to refuse, or
the classifier's to rate.

`rules-engine/src/reads.rs` answers one narrower question, for a Role's permission level: whether a
command line only reads. It is a list of commands and nothing else, so a line it does not recognise
is a change. `RulesEngine::decide` applies the level after the deny rules and before anything that
allows, and an agent's `ActionContext` cannot be built without one, so the level can only make an
answer stricter.

`rules-engine/src/writes.rs` says when an agent's action writes outside the open project (#521), which
no level from `classify` can, because `classify` rates a line whoever typed it and knows no project.
`RulesEngine::decide` asks it only where `ActionContext::by_agent` is true (a Thread's agent, or a
caller on the control socket), and raises the rating to High as `write.outside_project`; it never
lowers one, and a person's own line and a project's checks are not asked about. The project is the
`Ground` the arbiter already gathers: the open project's root, the Thread's own worktree, and `.git`
in the repository that worktree was cut from. The system's temporary folders are exempt, and so are two
places of a Claude Code Thread's own, its plans and its memory of this project: the adapter tells the
arbiter which config folder the launch uses (`PermissionArbiter::keeps_notes_in`), and the arbiter puts
the two on the `Ground` for that runtime alone (`specs/writes-claude-notes-521/plan.md`). It reads the
disk to follow links, on a thread given one second, after which the path's text decides. A
destination only the shell knows (`> "$X"`, a glob) keeps the rating it had, unless what comes before
the unknown part is already outside; `specs/writes-outside-521/plan.md` has the writers it reads and
why an unknown one does not ask.

`rules-engine/src/repository.rs` reads the disk too, and only a repository. For `git checkout
<name>`, the one line no table can settle, it answers whether `name` is a local branch with no path of
that name, by reading git's ref files the way git's files backend does: no process, since running git
can run a repository's `core.fsmonitor`, opens that refuse a link or a FIFO, bounds on every read, and
a 100 ms wait after which the answer is "not confirmed". Only `classify_in` and `inspect_in` reach it,
and only for a caller that observed both the directory and the absence of `GIT_DIR` and its kin;
`classify` and `inspect` still read nothing.

### Starting an agent asks

A command that uses an agent CLI `agent-runtime`'s registry names, or `tervin route run`, is High
(`AGENT_CLIS` in `rules-engine/src/classify.rs`): the agent it starts runs under its own permissions,
so otherwise one agent could start another with nobody asked. With a prompt or without, because each
CLI's own grammar decides what a prompt is. `--version` or `--help` alone (but not of
the ACP bridge, which serves whatever it is given) and `tervin route preview` are left to the other
rules; any other form asks. The crate knows no runtime, so
the list is its own, and `starting_any_agent_named_here_is_asked_about` in `agent-runtime` fails when a
generic or built-in ACP agent is added that it does not name. An ACP agent added in `agents.toml` is
not in it, and an agent reached in a way the classifier does not look through is not seen.

### A level cannot say where a command is pointed

`rules-engine/src/blast.rs` answers a different question about the same string, because the risk
level cannot answer the one a person has in front of an Approve button: `rm -rf node_modules` inside
the worktree an agent was handed and the same line two directories up classify identically and are
not the same decision.

**It reports what a command *names*, never what it will touch**, and the type has two halves so that
stays true. `rm -rf build` names one path and destroys everything beneath it, and a glob is the
shell's, so beside the placed paths sit the `Widening`s, the named reasons the real reach is larger
than the list. What counts as a path is deliberately narrow, since reading every bare operand as a
filename would put invented locations under ordinary commands; every form reaching *outside* a
worktree carries a `/`, a `~` or a `..`. There is deliberately **no count anywhere in the type**:
"17 files" is a claim Tervin cannot support from a string, and false precision under an Approve
button is what makes somebody stop reading the rest of the sheet.

Resolution is lexical, and that is a limit rather than an unfinished edge. `canonicalize` fails for
a path that does not exist yet, so the answer would be missing for exactly the cases a person most
wants placed, and it would put a syscall per argument inside the agent's blocking path. The cost is
symlinks, paid in the safe direction: a path outside the worktree is reported as outside.

### Guided mode says one sentence, or says nothing

`DESIGN.md` allows Guided mode *"exactly one plain-English sentence under a command: no jargon, no
second sentence"*, and `rules-engine/src/explain.rs` returns `Option<String>` so that the absence is
expressible. The `None` is the feature: a mode that always has something to say has to start
guessing at the first line it does not understand.

**Nothing in it parses anything.** A sentence is either the classifier's own `reason` for the most
dangerous thing it found, which the approval sheet already shows verbatim, or a fixed clause from a
small table keyed on the program and subcommand `classify::inspect` has already identified. A
prettier parser written for readable English would eventually disagree with the one that gates the
command.

The table is not a command dictionary and must not become one: every entry is a program whose work
Tervin *already does or already reads*. What is deliberately missing looks like an oversight and is
not. `git push` is out because `git push origin :main` deletes a branch on the remote and carries no
flag saying so; `git restore` and `git branch` are out because `--staged` and `-d` invert them; `git
commit
--amend` rewrites the commit it appears to add.
`a_recognised_program_is_described_by_the_table_and_an_unrecognised_one_is_not` and
`a_reason_that_grew_into_two_sentences_is_declined_rather_than_cut_in_half` hold both edges.

## A prepared handoff packet is Tervin's record

`tervin-app/src/handoff_snapshots.rs` keeps every packet `thread_handoff` builds, under an id of 128
random bits, so that where a packet came from is never something the webview says.
`thread_handoff_send` names the packet by that id and nothing else; it does not name a source Thread, a
hash or whether the text was edited, and an id the webview was not given matches nothing. A snapshot is
taken out when it is sent, so one preparation is one send, and at most eight are kept.

A packet dies with its Thread, and the mechanism is one lock rather than care at call sites. Forget,
forget all and the retention prune each run inside it, and so does `prepare_handoff`, from its read of
the Thread to its insert. A forget therefore lands before the read, which finds no Thread, or after the
insert, which it then removes. Two details hold that up. A Thread is proved by its row and not by its
events, because a forgotten Thread whose agent is still running keeps appending events. The prune
invalidates by the ids its own transaction deleted (`Store::prune_events_reporting`), because a
still-running pump can write a pruned Thread's row back before anyone asks which rows are missing.
`crates/tervin-app/tests/handoff_snapshots.rs` holds each, against a real store.

**A taken packet is tracked, not inferred.** `take` moves it into an in-flight set and hands the send a
`Taken` token; forget, forget all and the prune remove it from that set too. It goes back only through
`Taken::put_back`, which re-inserts it as the newest and only if it is still in flight, so a Thread
forgotten during the send takes its packet with it even when a rename has written the Thread's row back.
Any other end, a dropped token from a cancelled send included, spends it.

`thread_handoff_send` refuses a busy or ended target before taking the packet, takes it, launches the
receiving agent with no prompt (`launch_thread`, the body `thread_start` also calls, with `prompt:
None`), and passes the text to `send_input` exactly, with no attachments and no `@path` expansion, which
is why it does not go through `thread_send`. What happens next is the agent interface's answer, read
literally: `Sent { handed_over: true }` writes the receipt, `handoff.received { prompt_event_id, edited,
snapshot_built_at }`, on the receiving Thread; `handed_over: false` (a prompt the local adapter only
queued) writes none and spends the packet; `Dispatch { NotSent }` puts the packet back; anything else is
possibly sent, spends it and claims nothing. `edited` is the host's comparison of the bytes sent with
the snapshot's. The receipt is the host's own event: no adapter's normaliser, pane observation or
transcript maps onto it, and it names the prompt event by id because the pump may store the two in
either order. The Run goes to the ledger first, so a Tervin that ends between the two leaves a handoff
with no receipt, and the next start writes it from the Run (`restore_handoff_receipts`, #844): the
ledger is the record, and the receipt's id is made from the prompt's, so it is never there twice.
`crates/tervin-app/tests/handoff_send.rs` holds the bytes and the receipt over a real ACP
pipe and each other answer against a session double standing in for the runtime.

**Read-back trusts the receipt and nothing else.** "A packet Tervin built and handed over unedited"
is said of exactly the `user.prompted` a `handoff.received` names, by two readers that apply one rule:
`ContextBundle::from_events`, which sets `received_from_tervin` and writes the sentence into the next
packet's `## Where it got to`, and the Thread timeline, which marks that prompt's row. Both read the
receipts over the whole stream first, because the host can store a receipt before the prompt it names.
A prompt that opens like a packet, carries a `## Packet` line or a hash, or repeats one exactly is text
anyone can type, a pane's agent included, and earns nothing; a receipt does not promote a refusal lifted
from that packet from claimed to observed either.

The interface's only caller of `thread_handoff_send` is the handoff window (`HandoffModal` in
`ui/src/components/ThreadPanel.tsx`), which shows the whole packet beside its record and calls nothing
else, so no composer path, attachment or `@path` expansion can reach a packet. Hand off no longer goes
through the composer; Specs pushing a plan to a new Thread still does, and carries no packet.

## Agent adapters

`AgentRuntime` + `AgentSession` are the only interface. An adapter translates its runtime's dialect
and reports honestly what it cannot do.

Locks are never held across an `await`: an earlier version held a `parking_lot` guard across one and
produced `!Send` futures and a real deadlock risk, so `ThreadRuntime` holds `Arc<dyn AgentSession>`.
A related trap, found by a test: two `lock()` calls in one struct literal deadlock, because the
temporaries live to the end of the statement and `parking_lot` is not reentrant.

### Codex has two transports, and only one of them asks

A fresh Codex Thread is held open over `codex app-server` (`agent-runtime/src/codex/app_server.rs`),
the JSON-RPC protocol Codex's own editors use, and only falls back to `codex exec --json` when the
binary never answers `initialize`. The reason is the gate: `exec` is launched with approvals off and
rejects every approval request itself, so nothing on that path can be asked, while the app-server
asks its client before anything leaves the sandbox. Both paths feed one item mapping,
`CodexNormalizer`, because the item vocabulary is the same one in two casings. Each command Codex asks
to run outside its sandbox goes to a person through `Answering::HumanOnce`, and file changes, network
access and wider grants are declined, because Tervin cannot confine where Codex writes. The answer
is a closed three-variant type, so an answer that widens Codex's own cache has no spelling in the
adapter, and an unanswered request is `cancel`, never `accept`. A resumed
Thread is held open the same way with `thread/resume`. A prompt during a turn is `turn/steer`, and
a message the adapter does not know is `runtime.unclassified` with its whole body behind the
event's raw pointer. The fallback to `exec` is said in the session's
diagnostics, because the user is owed the difference between a Thread Tervin can stop and one it can
only watch.

The app-server also relays MCP elicitation. Tervin keeps the raw question and emits
`form.requested` for a flat form a window can draw. The window receives `thread://form` and
returns the answer through `thread_form_answer` using the adapter's form id. Only the question
is recorded. Waiting runs off the protocol reader, and Stop and a press share the same lock
so only one reply reaches Codex. This path has been exercised with the fixture peer only.

Usage (spec 011) reads cost snapshots already loaded in the window. Codex exec reads the
`usage` object on `turn.completed`, which is scoped to one turn. Codex app-server reads
`thread/tokenUsage/updated` at `tokenUsage.total`, the thread's running count. The adapter
test inputs exercise both shapes, including an app-server example where `last` and `total`
differ. The checked-in captures do not establish the billing totals of a live multi-turn
session. Legacy snapshots shared the same model-less shape across the two paths (issue #194).

Claude Code marks its counts a running total where `modelUsage` states them (#194's recorded session),
the app-server marks a running total and a model endpoint marks one turn's. `codex exec` and Muse
mark none. Money is always the conversation's so far.

`tervin-app/src/usage_by_work.rs` adds stored reports up by Task, branch and pull request for the
open project (#914). Its unit is the conversation: Threads under one session id, or that record in
`launch.continues`, `lineage.parent` or `lineage.continued_from` the Thread they went on from. A running total counts by its
largest report and only counts marked as a turn's are summed; reports with no scope count by the
largest and are always marked incomplete. A conversation that also ran outside the project is in no
total, because what it reported cannot be divided. A link is a record, the launch's Run,
the branch Tervin cut, the pull request noted for a Task's branch, and never a matching name. A
conversation with no such link, or with two, is "not linked".

The app-server attributes a complete total to a model selected
at fresh launch and loses that attribution on reroute. Resume and fork can inherit earlier
work with an unknown model. Usage applies the Standard short-context rates in
`crates/tervin-core/prices.toml` to the newest eligible snapshot and labels the amount with
the price date. Cached input is already subtracted from fresh input by the adapter. Local
inference has a zero token rate. A model endpoint can proxy remote models, and its reports
carry no running-total or local execution proof, so Usage leaves those reports as tokens.
The window's cost sum and terminal readout use runtime-reported money. The ledger continues
to seal its stored cost JSON bytes.

### A Codex or Claude Code Thread can go on when Tervin closes, and nothing is answered meanwhile

Spec 056 (#911), for a Codex app-server or Claude Code Thread the person starts in the composer, in a worktree of its
own, under a profile whose `keep_on_quit` is on. It is off by default, and the capability `hold` is
`Partial`: one real Codex turn and one real Claude Code were seen to do it, each for a minute at most, and none for hours. The process that holds the agent is
`agent-runtime/src/holder.rs`, its protocol and the window's end of it `hold.rs`, Codex's half
`AgentSession::detach` and `hand_over` and `AgentRuntime::take_back`, and the app's half
`tervin-app/src/holds.rs`.

- **Claude Code is held the same way, and asks another way** (`agent-runtime/src/claude/held.rs`,
  `specs/056-thread-survives-window/plan-claude.md`). It asks through Tervin's `PreToolUse` hook, a process per call, and the holder answers
  nothing. So the hook's client waits: with no Tervin on its socket it looks again every half second for as long as the holder's lock is held
  and its parent is the process that started it, for 25 hours at most, and refuses when that ends. Every tool call waits, not only those a person
  is asked about, because the rules are in the window. Only `PreToolUse` waits; a `Stop` that did would keep the turn open. The client checks
  the program that answers, since the socket's name is free meanwhile. At a take-back the socket is bound first, what was printed
  is read, and only then is anything answered. `detach` refuses a session whose hook was never seen to fire. The agent is started with
  `--session-id`, because the record needs its session before the first prompt.
- `tervin --tervin-hold …` is one process per agent, in a session of its own, dispatched in `main.rs`
  before a window or database exists. It is the agent's parent, so an exit status is read and never
  guessed. It writes to the agent only what an owner sent, and holds no rules, so with no window
  open nothing can answer a question.
- **Only a `Detach` leaves an agent running.** An owner's connection that ends any other way, a crash
  included, makes the holder end the agent. One nobody comes back to is ended after 24 hours. A line
  still on its way to the agent holds a `Detach` up, and Codex's half refuses one while anything it was
  sent has no answer or a turn that was told to stop still runs.
- Output is numbered by byte. An owner says how far it handled it, and the next one is sent the rest,
  with the time the holder read each piece. Past 64 MiB unhandled the holder stops reading and the agent
  waits on its own pipe. A single line past 32 MiB is discarded, and said.
- **A holder that goes is "lost", not an exit**: `End::Lost` becomes `ThreadState::Disconnected`. A
  frozen one is lost after 10 s, and its agent may be running.
- Ending an agent is a closed stdin, 3 s, then a kill of its process group. What is left in the group is
  reported and `shutdown_and_wait` is then an error; a command that left the group is not seen. Output
  something else still held open 1 s after the exit is reported as cut, not as complete.
- Who may attach is read from the kernel for every message: the path of Tervin's own program file, not
  now descended from the agent, and refused if that cannot be read, which is every platform but macOS. **It narrows
  and is not a boundary.** A program running as the same person can get inside Tervin's own process.
- The adapter's state and the output are in the holder's memory only. On disk there is a socket, an
  empty lock file and one record, all `0600`. The record (`holds/<thread>.json` in the data folder) has
  ids, paths and the two processes' ids with start times, and no title, prompt, output or environment.
- **At a quit an agent is let go whole or ended** (`holds::quit`, five seconds in all, before anything
  else ends). An answer already given is sent first and none is taken after; every event, Block, Run and
  audit row must have been stored since the Thread began (`recorder::Rows::not_stored`); a request nobody
  answered is recorded as `left_waiting`, which is no refusal. The launch record then leaves the Thread's
  row, so a Tervin that knows nothing of this cannot resume it. If any step fails the agent is ended, as
  every agent was before, and the next window says why.
- **A newer build goes on with an older one's agent.** The holder is as old as the Tervin that started it. `Hello`,
  `Stop` and what they answer are frozen, so every build can look at an agent and stop it. The rest is spoken in the
  holder's own `hold::PROTOCOL`, and what was left with the agent is in the form `hold::STATE` numbers. `Welcome`
  says both and `Left` says the state, so a build that cannot read it refuses before it takes anything. `hold::read_whole`
  writes what it read out again and refuses a state with anything missing:
  `Block`, `TervinEvent` and the adapter's state are in it, and `tests/fixtures/held_state_1.json` has to stay readable.
- **Which process holds an agent is told by its id and start time once that is in the record**, not by its program's path: an
  update moves or deletes the file a running holder came from, and macOS then names another path for it, or
  none. The process, its socket and its agent go on. The holder's own check of who attaches is still the path.
- **It is taken back once** (`threads_take_back`). The worktree is checked as a Resume
  checks it, and the rules are read again strictly, from the store and from each project's file. One that
  cannot be read leaves the agent where it is, unanswered. What was asked is then asked again under those
  rules; no approval or grant from before the quit is carried. An approval of a held Thread's request
  reads them again too, so a deny another Tervin saved is met.
- **`holds::refuse` is asked by every path that could touch a held agent's session, worktree or record**:
  start, resume, fork, forget, prune, checkpoint restore and worktree removal. A process is looked for by
  its id and start time together, and none that Tervin no longer holds is signalled. "Could not check"
  refuses as "still running" does.

### An agent can be started with no window, and only where one could be left running

`tervin-app/src/agent_cli.rs` is `tervin agent start|list|stop` (#1034), for Codex's app server alone:
Claude Code is let go only once its hook was seen to fire, and nothing else can be held. `specs/cold-start-1034/plan.md` has the reasons.

- **It is the composer's launch, told to nobody.** `launch_thread` and `register_launched_thread` take
  `impl window::Tells`, which is the app's handle or `window::Nobody`. Then `holds::quit` lets the agent go as a
  quit does, whole or ended.
- **It never runs beside an open Tervin.** Each open one shares the lock `holds/open`, and the command takes it alone.
  A Tervin that opens meanwhile opens at once, and `holds::take_back` waits for the command to end before it looks.
- **The command does nothing that opening Tervin does.** `AppState::for_one_launch` migrates, prunes, settles and
  indexes nothing, deletes no approval of a project's rules, and refuses a database that is not at this build's version. A new step in `AppState::build` that
  writes or sweeps goes behind `opens`.
- **Nobody can be asked, so only a rule of the person's starts one**: `match: control`, `request: start-agent <profile-id>`,
  read as `launch-task`'s is, with its two audit rows written first.
- `Held::only_kept` refuses a launch whose agent would end with the command, or whose worktree was cut from another
  repository than the rules were asked about, before the agent is sent anything.
- **`tervin agent stop` leaves the holder and the record**, by the holder's `End` message, because what the agent did is
  nowhere else until Tervin reads it. The window's Stop of an agent it has not taken back sends the same `End`, takes the
  agent back to read what it printed, and then stops it as any Thread. Where this build cannot read that, it ends both, and
  what is lost was said on the card and in the question before the press (#1049).

### Muse Code, on the one profile seen to ask

`agent-runtime/src/muse/` is spec 003's adapter: discovery, the version line, the capability
declarations, the parsers for what a host answers (`protocol.rs`), the view notifications as
events (`normalize.rs`), and `MuseRuntime`, which holds one `muse serve` per Thread over its stdio.
The parsers and the normaliser are tested against bytes Muse Code 1.5.5 wrote to a real pipe, what the adapter sends is held to that
version's own schema, and
`muse_echo.rs` runs a whole turn through the installed host with the echo provider.
`RuntimeRegistry::with_forms` registers it beside Codex on `GATING_PROFILE`, `:ask-me`, where one real
turn on 1.5.5 asked, was refused and did not run (spec 003 research R12). A runtime given no profile
refuses every launch, because the host's default is
`:auto-review` on 1.5.5 with an empty configuration, where an AI answers and not a person. Every session is started in `promptUnmatched`; a profile or launch naming
another approval mode is refused with a sentence true of that mode, and so is a profile argument
that removes the sandbox, the durable session or the single stdio client. `session/resume` has no
mode of its own and the host ignores one it is sent, so a resume is followed by
`session/setApprovalMode` and refused unless the answer is `promptUnmatched`; nobody is asked for one of its requests before that, and
a session Muse later moves to another mode is ended. `~/.local/bin/muse` is a
launcher that runs an update check with `curl` on any invocation unless `MUSE_NO_AUTO_UPDATE=1`, so
that variable is on every spawn, `--version` included. A binary is taken for Muse Code only when
`--version` says so, and that is a test of the answer, not of the path: a wrapper that passes
`--version` through answers the same. The tests that run by default never start an unrestricted host: each runs inside
a seatbelt profile that denies the network, on an empty temporary home and configuration, with none
of the person's variables. The two under `TERVIN_LIVE_MUSE=1` that take a real turn use the person's own configuration.

Its approvals take the arbiter the way Codex's do: `wait: None`, because Muse holds a request
with no timer, and `Answering::HumanOnce`, because Tervin's answer is Muse's decision for every
stage Muse's own rules did not pass. The answer is one of Muse's own `availableChoices`,
matched on the exact words `approved` and `once`, or `denied`; no code path sends a session or
policy grant, and with neither on offer nothing is sent. A request that is not a shell command
with a command line is rated from its kind by `classify_subject`, never by reading its JSON as
a shell line (`RulesEngine::evaluate_waiting`). **At quit nothing is decided**: an open request
stays parked in Muse's durable session, and its row says so without promising it comes back,
because no session has shown the re-issue the schema describes. The bridge rises for one session, on a
decision Muse credits to Tervin's own command, and not where `InitializeResult::drift` finds another
version or schema. **A project's own files are trusted on a person's answer to these bytes and on nothing else.**
`muse/project_files.rs` lists and hashes what Muse may load, refusing what it cannot read whole, and
`tervin-app/src/muse_trust.rs` keeps the answer under a `kv` key of its own, so neither it nor the
`.tervin/` answer gives the other. The adapter asks it just before each spawn through a closure
(`AskTrust`) and not through `LaunchConfig`, because a profile, a `.tervin/` file and an agent can fill in
the second. The digest is taken in the folder Muse starts in, so a Thread's worktree is read itself, and
again once the session is open and before a prompt is sent. `session/resume` names no folder, so a resume is
trusted only where every Thread recorded for that session ran in this one, and any resume Muse opens elsewhere
is ended, or its record would later be that proof. A checkout stands on its project's answer only while git
says it is one. A `--trust-workspace` among a profile's arguments is still refused, under any adapter. Two launches are refused for what registration
would have opened: a container (`MUSE_HELD_BACK`: the adapter has no reaper for one) and a host
(`remote::MUSE_ANSWERS_ITSELF`: the CLI's own prompts are the only gate there, and an AI answers them).

A question Muse asks (`userInput/request`) is three events, the first of the vocabulary's that
belong to no one runtime: `question.asked`, one per question; `question.answered`, only when Muse
records the prompt settled by Tervin's own `userInput/answer`; and `question.closed`, for every
other ending, a timeout first among them, kept under Muse's own word even when Tervin has none for
it. A timed-out question is never an answer and never consent, whether the window was closed, the
card not yet drawn, or drawn and untouched. Engagement (`userInput/engaged`, which stops Muse's
countdown) is sent on the person's first interaction with the card and never on its display,
because Muse's schema defines it as "the user started interacting"; `thread_question_engaged` is
the window's report of that, and an answer is a press, passed on by `question_resolve`. Both refuse for
a runtime that asks nothing.

`tervin-app/src/agent_questions.rs` (spec 032 US5) passes that press on and keeps it as one `agent`
decision. The running session is asked whether the question can still be answered (`open_question`)
before an option on the card can be pressed, so one whose agent has gone, or that a restart left behind,
says why and offers nothing. The answer goes to the adapter first, and a row is written only for what
`answer_question` says the runtime took: Muse takes a prompt whole, so an answer held for the
prompt's other question is no decision yet, and one Muse did not say it accepted is none at all. A quit
waits for the rows of answers under way. The row
is on the Thread's Task and never its Spec, and no open count reads it, as with an Orbit run's.

### ACP 2 is one file beside the first version, and never claims a refusal held

`agent-runtime/src/acp/v2.rs` reads version 2 of the protocol, at schema 2.0.0-beta.9. It shares the pipe,
the envelopes and the session with version 1 and nothing else: the version is settled at `initialize`, an answer with
another one ends the launch, and every message after it is routed by that one number, so nothing is read as one version
under the other.

Under version 2 the agent runs its own commands and writes its own files, and no message says what it did with an answer.
So its requests go to the arbiter by a method of their own, `PermissionArbiter::decide_unconfirmed`, which keeps the
request answerable (`interceptable`) and marks it `unconfirmed`. A refusal is reported as `Delivery::PassedOn`, never
`Stopped`, which is what keeps it out of the Ledger's enforced Runs, and `permission.denied` carries the authority
`tervin_unconfirmed`. The arbiter tells the adapter its rating before anybody can answer, so the timeline and the sheet
cannot rate one request two ways, and the highest rating of everything the request names is the one that stands
(`rules_engine::rate_request`). A question is read on the reader, in its place, because the next message may change its
call or take it back; only the wait for an answer runs beside it. One that is not whole, is another session's or comes
while 32 are open is refused and put to nobody. An agent that reports a refused call as running or done loses the bridge for the
session.

`tervin-app/src/acp_version.rs` holds which version a profile is asked for. `agent_acp_version` compares the whole profile the
sheet was drawn from with the one in force and saves under the lock every other profile change takes; a window's own save
cannot set the version, and a profile whose program changed goes back to 1. What a session showed is kept under
`protocol.seen.<runtime id>` for each profile, program and version. It is history: no record raises a capability.

### The ACP registry is read, never installed

`agent-runtime/src/acp/registry.rs` parses the ACP project's agent index, and is not
`agent-runtime/src/registry.rs`, which is the `RuntimeRegistry` of adapters this build runs. An
index entry is somebody else's description of an agent nobody here has run, so it parses into a
value and nothing more: a missing field is empty rather than a failed index, and a distribution kind
this build does not know is kept whole rather than dropped from the list. So is a known kind whose
command could not be restated as published, because a form filled from what was left would run
something else.

`read_index` is the one request, and `acp_registry_read` its one caller: a fixed address, no proxy,
redirect or retry, ten seconds and 4 MiB, sent on the press of the button that names the host and
written nowhere. Choosing an entry fills the Add form at most, and only where the form can hold the
whole command. `npx` and `uvx` answer `--version` for themselves, so a profile started by one shows
the runner's version as the runner's and no gate until something has seen the agent.

### A web page is a quotation the person has read

`tervin-app/src/web_page.rs` (#1017) fetches one page on a press and returns text. It reuses the
preview's `on_the_internet` and `public_addresses`, once per hop, and hands the checked addresses to
the client, so a name is not looked up again between the check and the connection. The HTML goes through
a tokenizer and no tree: nothing in it runs, and what a page hides with CSS is kept, so that the person
sees it. The quotation's two marker lines hold a value made after the page was read, so a page cannot
close its own quotation. The command returns the packed text itself, and the window shows and attaches
that one string.

### A newer release is a notice, and off until somebody asks for it

`tervin-app/src/newer_version.rs` (#928) asks GitHub for Tervin's latest published release and keeps
three numbers of the answer. The switch, the time of the last request and what it found are one `kv`
row that only its own commands write: `settings_set` refuses the key, because the switch is what lets
a request leave. The row is claimed with `kv_swap` before anything is sent, so two processes on one
database send one automatic request, and the answer is written only over that claim, so one that
arrives after the switch went off is dropped. What is stored is the release's number and not the
comparison, so a build updated since is not told to update to itself. A redirect, a tag that is not
`v` and three numbers and a check that never finished are each "could not check", with the reason.

### Every request Tervin sends is in a list, and the list is held by the test that finds the code

`tervin-core/src/requests.rs` (#1019) keeps, in memory, one row for each request that leaves this Mac: a fixed feature word, the
scheme, host and port, how it ended and body bytes where they were counted. `agent-runtime/src/listed.rs` is the one function
that sends HTTP, so the address comes off the request that goes out and not off what a caller says of it. A program Tervin
asked is a row that says it was asked. `every_outbound_place_lists_its_requests_or_says_why_it_lists_nothing` fails when a new
outbound file has neither a feature nor a reason, and when an HTTP request goes round `listed`.

### The typed command is coloured by the window, and "does not exist" has to be proven

`ui/src/terminal/promptcolours.ts` (#971) reads the typed line off the screen and draws xterm
decorations over it: no byte goes to the shell and the hooks are not part of it. It stays out where
a typed cell already has a colour. `tervin-app/src/known_programs.rs` answers whether a name is
proven absent, and its `false` includes "cannot tell": a bash, a tool that changes PATH by folder, a
startup file saved since the answer. Its evidence is one login zsh, started at the first question and
asked for every name it knows; no question after that starts anything. The window stops asking for a
pane once a line ran in it that could change what its shell knows.

### A covered key is an element over the grid, and its text is untouched

`ui/src/lib/secrets.ts` (#981) finds keys and passwords by shape, `ui/src/lib/cover.ts` adds the person's
patterns, run in a worker that is ended after two seconds, and asks before a covered value is copied.
`ui/src/terminal/gridcover.ts` draws buttons over the grid in xterm's `onRender`, because xterm draws no
decoration on the alternate screen, and replaces the value in what xterm gives a screen reader. That last
part reads two private objects of xterm's; `terminal-cover.dom.test.tsx` fails if an upgrade moves them.
Every copy goes through `copyText`, so a new one that calls `writeClipboard` itself would not ask.

### A typed letter is drawn before a far machine answers only once that machine was seen to echo

`ui/src/terminal/guesses.ts` (#1009) decides which typed letters may be drawn ahead of their echo, and
`ui/src/terminal/guesslayer.ts` draws them, underlined, as elements over the grid. Only in a pane whose
shell is reached by `ssh`. No byte is written to the terminal, so search, copy, Blocks, the saved
scrollback and an agent's screen read hold only what arrived, and the elements are hidden from a screen
reader. Whether the far side echoes is learnt: after Return, a control key, output nobody typed, a wrong
guess, a missing answer or a second's pause, nothing is drawn until a letter or a digit has come back as
itself. That is what keeps a password off the screen where the far machine cannot say it asks for one.
One case is not covered: a program that turns its echo off in the middle of a line, prints nothing, and
is typed at within a second. Its letters are drawn until the echo is overdue, the slowest answer lately
plus 250ms, and then taken back. The link is timed by the quickest of the last eight echoes: guesses are
drawn above 60ms and go off again below 40ms. Nothing is drawn on the alternate screen, so not in a
`tmux` attached there without control mode.

### A route names the rule that picked it, and picks only among the person's profiles

`agent-runtime/src/routing.rs` is spec 002's decision of which agent a launch goes to, and it is a
pure function so the window and a shell decide alike from the same inputs: the Task's title and
body, the rules in precedence order, `default_profile` and the profiles with their `Located`
answers. A rule names a runtime id and never a profile, because a profile carries a binary, an
environment and a permission mode, and a rule a cloned repository wrote may choose none of them; the
profile is then the person's own, `default_profile` first. Keywords are whole words after case
folding, so `test` is not in `latest`. A rule naming a runtime no profile runs is skipped with a
warning, and an unavailable pick keeps its own `Located` sentence with nothing substituted, so
`Unproven` is never reported as absent. The sentence says which rule or choice picked an agent and
never that one is better: a rule is a preference.

### `LaunchConfig.env` uses empty values as removals

A profile clears account-selecting variables so an ambient value cannot decide which account runs.
Passing those pairs to `Command::envs` sets them to empty strings, and `CLAUDE_CONFIG_DIR=""` is an
empty *path*, not absence, which silently selected the wrong account. `apply_env` calls `env_remove`
for empty values and exists so no adapter can reintroduce the bug.

### A container is one more process in front of the agent, and three claims about it

`agent-runtime/src/isolation.rs` is where docker is known about, and nothing above it knows a
flag. Docker is its CLI and that CLI's JSON here, never a client crate: the CLI is what the user
has, `-e NAME` with no value is what keeps a credential out of argv, and a crate would be a second
thing that has to agree with the installed daemon.

The module keeps three claims apart because each is weaker than the next. `probe` reads what
docker says it has, a server version, a runtime list and whether an image is in the local store.
That is configuration, so the level it returns for a tier is never `Supported`. `wrap` rewrites a
`LaunchConfig` so the docker client is the program, pinned with `--host` to the one socket the
probe resolved, and the agent is its `--entrypoint`, with the profile's arguments after the image
id; it is argv and runs nothing. `observe` starts one container under the same flags
and returns `Supported` only when a write inside the mount reached the host, a write outside was
refused, the process held no capabilities and the exit status was the script's own.
`a_container_cannot_write_outside_its_mount_and_holds_no_capabilities` in
`agent-runtime/tests/isolation_container.rs` holds that against a real docker and returns early
without one.

**A launch that failed answers once its process is gone.** Every adapter waits for its child to be
reaped before it returns the failure, because the caller then gives the Task, the lane or the worktree
to someone else (#844). An end it could not see is `RuntimeError::ProcessUnconfirmed`, and what the
launch was given stays held, with a sentence saying so and how a person lets it go. A prompt an agent
never reads ends that way too: every adapter bounds its write, since the verdict lock can be held over it,
and one cut short ends the session, because part of a line may be in the pipe. A session that was
started again and not seen to end has no claim to keep, so `AppState::unseen` holds its Task until this
Tervin quits.

A container outlives a killed docker client, so a launch's container has an owner and a record.
Each adapter's reaper publishes `reaped` only once the client was reaped and the container was
confirmed removed on its pinned socket, and until the session is handed over the client's stop
sender is held by a `LaunchGuard`, which records the client's kernel identity first and, dropped,
hands the client to a process-wide list. `tervin-app/src/containers.rs` reads the records every
container launch writes under `config_dir()/containers/` before its client is spawned: each path
that releases a Task's claim or retires a checkout refuses while one names it uncleaned, and its
`Reaper` confirms each cleanup, stopping a client that outlived a crashed Tervin only when the pid,
start time and executable the kernel reports still match the record, and leaves what happens to
the Task to the record's outcome. Stop and the verdicts stop a Task's Thread through one function,
`work::stop_confirmed`: a confirmed cleanup removes the record, and a removal that failed after
the client was reaped is handed to the `Reaper`, whose later confirmation is what lets the next
Stop or verdict through while Tervin keeps running.

The wrapper works with no adapter change because every adapter spawns `binary extra_args... <its
own>` with `env` applied to the child. The adapter's arguments land after the agent's name, the
environment is applied to the client which forwards each name, and the worktree is mounted at its
own path so a path the protocol carries means the same thing on both sides. A gate that travels
on stdio therefore crosses unchanged, which
`a_denial_answered_to_an_agent_inside_a_container_stopped_the_command` observed for ACP. Claude's
hook is the exception: it is a settings file, a socket and Tervin's own executable, all host
paths. `LaunchConfig.isolation` says which tier a launch is, and the Claude adapter reads it to
leave the hook out and say so on the session until a `can_use_tool` arrives.

A container limits what a process can reach. It is not a gate, and nothing draws it as one. The
Board launch in `tervin-app/src/work.rs` reads the probe `AppState` holds rather than asking docker
at preview, and holds Container back for Claude profiles (`container_hold`) until a Claude in a
container has been observed asking for permission through Tervin.

A project's saved defaults (the tier, the image pinned by the id docker printed when it was
chosen, and extra mounts) live in `config_dir()/isolation.toml`, read and written by
`tervin-app/src/isolation_defaults.rs`, and not in the board, so no other build sharing the board
is made to refuse it. A file that cannot be read is never read as no defaults: with no tier
chosen in the launch modal the preview refuses and names the file. It and the container records
are written by `paths::write_private_within`, which refuses a symbolic link at the file or at a
directory between the configuration directory and it, where `paths::write_private` keeps a
dotfile link on purpose.
Both write a temporary file beside the target, sync it and rename it, so a crash leaves the old
contents or the new and never an empty file
(`a_private_file_is_replaced_whole_and_never_emptied_in_place`). The defaults file sits directly in the configuration directory and is
read by `paths::open_not_following`, which refuses a link at the file's own name and nowhere
else. The records are read, listed and removed through `paths::CheckedDir`, which holds
`containers/` open by a descriptor opened without following a link and does each inside it, so a
linked records directory is refused rather than read or emptied. The store keeps what Settings
chose; the precedence is the preview's: the modal's choice, otherwise the highest of the Task's
tier, the saved default and what a `.tervin/Dockerfile` the person consented to proposes, so a
file that arrived with `git clone` can raise the tier and never lower it. `isolation_probe` is
what fills the probe a preview reads: Settings and the launch modal send `Read` when they open,
which runs `docker info` and `image inspect` and starts no container, and only a press sends
`CheckImage`, whose version read and observations are the short, named, removed containers.

Its answer also carries `.tervin/Dockerfile`, text and digest from one read, so the consent
Settings records is to what was on screen. Build image types a `docker build` line into a pane and
presses nothing; the line labels the image with that digest, and the image row says "labelled"
where the label read back equals the digest consented to, never "built from".

### An arena is several launches and one ordinary Task

`tervin-app/src/work/arena.rs` gives one Task to two, three or four agents at once (spec 031). Each
lane goes through the launch every Task gets, in a checkout on `task/<key>-<letter>`, and the
verdict is the one every Task gets. What an arena adds is what happens between those two.

**A lane carries its own claim.** `tasks.thread_id` names one Thread, so while nobody has picked it
names none, and each `arena_lanes` row holds a Thread, a branch, a worktree and a port instead.
`Store::reserve_arena` claims every lane in the transaction that compares the Task with its
preview, so a refusal claims none. `Store::pick_arena_lane` copies the picked lane's four columns
onto the Task, and from there it is an ordinary Task under review. That is why `give_verdict`, the
squash and the approved cleanup take no arena argument.

**One fetch, one base, one prompt.** The base is fetched and checked once for all lanes, and every
lane is sent the same bytes. Two lines of the ordinary prompt would differ, the branch and the
port, so an arena's prompt says where each agent finds its own. A preview whose lanes would be sent
different prompts is refused: work done from two prompts is not a comparison.

**A handoff arena takes the Task from its maker and can give it back.** The reservation moves the
maker's Thread, branch and worktree from the Task to the arena row in the one write, under the
verdict lock and after the maker is confirmed ended, so no resume of it runs between. When the last
lane fails to start, the write that closes the arena puts the three back. A Tervin that ends in
between leaves lanes that are claimed and have no port. A port is written before an agent is started,
so those never were: `arena::settle_abandoned` fails them at the next start or preview, and only where
the Task's lock is free, which the reserving process holds until its last lane is answered. A lane
with a port and no answer may have an agent, so nothing is given back and a person decides; a lane whose
failed process was not seen to end is left the same way. All lanes
are sent the packet one read of the maker made, each by `send_task_handoff`, with a receipt and a Run
of its own and one digest. A Task has one arena, so one given back is handed to a single agent next.
While the arena is open the maker's checkout is not retired, since it may be given back, and a lane
without a port cannot be picked. Where the Task's file cannot be locked there is no recovery.

**The arena row keeps the verdict that closed it**, written in that verdict's transaction. The
losing lanes' worktrees go only after reading an Approve back from the row, so a refused or
unwritten verdict removes nothing. Removal is git's own and never forced: uncommitted work keeps
its worktree and the lane says so, and every branch that ran is kept. A lane whose agent this
window did not see stop keeps its worktree too, until the Task is archived.

**`AppState::verdicts` is the one lock.** `arena_launch` holds it for each lane's start and
registration, and a verdict holds it throughout, so a verdict finds every started lane registered
and can stop it, or closes the arena before the next lane starts. Any verdict stops the lanes this
window holds first, and refuses when a stop cannot be confirmed.

**A lane in a container keeps the container's own rules.** One tier is chosen for all lanes and each
is contained by the launch a single Task gets, so each has a record and a mark of its own, named by
its lane's Thread. The reaper ends a failed lane on the arena's row before it takes the record away,
and never touches the Task's claim, which is not that lane's. A lane whose container was not seen to
end stays claimed, cannot be picked, and holds every verdict, a Send back to a live agent included:
the arena such a verdict closes is the last thing that names it.

**What was seen of a criterion's test is computed, not kept.** `tervin-app/src/work/evidence.rs`
reads the lane's own Blocks each time Review does. It looks for the runner's result line for the one
test a criterion names, in a line that ran that runner and nothing else that prints: a command that
only names the test, a saved log printed again, what a test itself printed and a passing summary are
none of them that. A newer run whose output was cut hides an older pass, since it may have failed. The answers are
seen to pass, seen to fail, not seen, and names no test, and nothing says a criterion is met. A
stored answer would outlive the criterion, which a save writes again, and the Block, which is pruned.

**A judge is an agent held to nothing at all, whose words decide nothing.** `tervin-app/src/work/judge.rs`
starts one from Review while no lane is picked. A diff is text an agent wrote, so a judge that could
read files could be talked into reading one nobody attached; it gets no tool rather than a read-only
set. Only Claude Code can be held to that before a call runs, so any other profile is refused, and so
is a Claude Code whose hook could not fail closed. The profile's own arguments are left out, and
nothing more can be sent to its Thread. The host composes the message, the sheet shows all
of it, and Send starts that ticket or nothing: a lane that moved since makes it stale. Every line of
a diff carries its lane's letter, so none can pass for Tervin's, and `@` is written as `＠`, so
Claude Code attaches no file of that name. The answer is one row of `arena_opinions`, written once
with its author and the commits it was sent, and neither the pick nor a verdict reads that table.
A running judge is known to its own window only: another Tervin on the same board can start a second,
its verdict does not stop this one, and a quit loses the answer.

`crates/tervin-app/tests/arena.rs` drives this over real repositories and ACP agents,
`handoff_launch.rs` beside it drives the handoff, `container_records.rs` a container lane's record,
and `arena_judge.rs` a judge, with a stand-in `claude` over real pipes.

### An approval waits as a row, and is not a verdict until it lands

`tervin-app/src/work/merge_queue.rs` merges approved Tasks one at a time (spec 013 US2). Approve and
merge squashes at once where nothing is ahead of the Task and its branch already holds the target's
newest commit. Any other approval is a row of `merge_queue`, with the commit, the target branch
and the merge base it was given for. A step whose target leaves the branch at another commit, as one
moved back does, stops the row and says so (#857). **No verdict is recorded and the Pr gate stays open until the merge lands**, so
nothing that moves a card can finish a queued Task, a Task with no gate is refused a move by its row,
and a Send back or a Reject takes the row out in that verdict's own transaction.

**What lands is the commit that was checked.** A step takes the first row, rebases its branch onto the
target in the Task's own worktree, and makes it one commit there (`GitService::squash_branch`, the
person's hooks included). The project's checks run on that commit (`gates.rs`, under Rules as any run
of them), in a run of the step's own whose results it reads and nobody else's. Then the target is
moved to it by a fast-forward or not at all, only while the worktree is clean at that commit, the
target is where it was, the row is still that step's, and a pull request, Orbit, Unknot and a resumed
Thread have each been asked again. A step that does not land puts the branch's own commits back.

**A commit hook that changes the files stops the merge** (#825). The project's hooks run, and one can
stage or amend what nobody was shown. So trees are compared, never messages: every commit of the
squash with the tip it was made of (`GitService::commit_given`), and the rebase with the same commits
replayed by `git merge-tree`, which runs no hook (`unhooked_rebase`), so a rebase alone never counts.
Where they differ the branch goes back, and its files with it, the target has not moved, and the row
names the files and the commit that holds what the hook wrote. Once the branch holds them, a hook that
does the same again changes nothing; one that writes something new at every commit stops every try. An
Approve that merges without the queue makes its commit on the target, so there the check comes after
the commit and the target is put back.

Not covered: hooks that run while a person settles a conflict, since that result is taken as theirs; a
rebase where every file that differs has a merge driver of the project's own, or where either side
changes a `.gitattributes`, since the replay can differ there with no hook; and what a `post-merge`
hook does once the target has moved.

The checks run without `AppState::verdicts`, so a person can answer meanwhile, and a Send back or a
Reject withdraws a check that waits for a person. One file lock per repository, keyed on the git
directory its worktrees share and let go by the system when a process ends, keeps two steps, or a
step and an Approve, from merging at once.

The row holds the one commit before the checks start, so a merge has landed where the target holds
that commit and by no other sign. A step asks that first: a process that ended, or a board that could
not be written, between git's move and the board's leaves a row the next step only records, and no
verdict on that Task is taken until it has. A conflict is left in the worktree for Review's Conflicts
section, and what a person makes of it is what Merge next merges, up to the number of commits the
rebase was replaying; more than that is work nobody approved. A process that ends between the rebase
and the note of it asks for the approval again. An approval of a stopped, up to date branch merges it
without the checks: that is a person's own answer, and Review says so beside it.

**A circuit-breaker session in the Task's worktree is asked first** (spec 022 T031). `cb check-stop` is
read of the branch as the step found it, before the rebase: after one, every verification in the
session would be of another tree. It is read without `AppState::verdicts`, and the approval is asked
again after it (`a_commit_made_while_circuit_breaker_was_asked_is_not_merged`). Only its exit 2,
`unsupported`, stops the step, before the rebase and the squash
(`an_unsupported_session_stops_the_queue_and_nothing_is_merged`); all a stopped step has done to the
branch is put back the commits an interrupted one had squashed. An honest unknown, or a session that
could not be read, is said on the row and in the sentence a merge ends with, and is never drawn as
verified. No answer of `cb` skips a check. A step that rebased and then stopped, or a conflict a person
settled, leaves a new tree, whose session `cb` can call unverified until it is verified again or ended;
an approval that merges without the queue, above, does not ask `cb` at all.

**Tasks a person chose land together or not at all** (#829, `tervin-app/src/work/merge_queue/set.rs`).
No plan and no coordinator makes a set, because nothing Tervin records shows that two Tasks are
independent (spec 012 D11). Review's Look says what was seen: a dependency the Board records, files
both changed, and whether the branches merge in turn in a trial that moves nothing
(`GitService::merges_in_turn`). Every Approve of a member is a row, the set takes its turn when each
has one, and one that waits holds up nobody. Its step asks of every member what a step asks of one
Task, makes each one commit on the one before it in a detached scratch worktree under `board.sets`
beside the board file, and runs the project's checks once on the last commit. No Task's branch is
written, so a set that stops leaves nothing to put back. Every verdict is written in one board
transaction with one fast-forward of the target inside it. The rows hold their commits before the
checks start, so a crash after the fast-forward is recorded by the next step. Where the target was
moved back into the middle of a set, the step says so and the set is taken apart. The commits before
the last are not checked alone, and the scratch worktree has no installed packages, so a check that
needs them has to install them.

`crates/tervin-app/tests/merge_queue.rs` drives this over real repositories and real checks.

### A Task's port is a recorded number, and archive keeps it

`tervin-app/src/ports.rs` exists to give each Task's server a different number without
opening a listening socket in Tervin. SECURITY.md's no-listener decision rules out even a
temporary availability probe: Tervin does not know whether another process holds the number,
will not look, and leaves a server that cannot bind to report its own failure. These are
allocations for a launch, separate from `ParsedBlock.ports`, which `block-engine` extracts
from command output.

The range is 49152 through 65535, the full dynamic/private range. Its lower boundary avoids
assigned service ports; its upper boundary is the largest port number. All 16384 numbers
are eligible because archived Tasks keep their allocation. This is a bound on database
claims, not a reservation against the operating system. A failed launch releases a number allocated
by that attempt in the same transaction that releases its matching Thread claim. An allocation
from earlier successful work is retained. Deleting a Task releases its number;
archiving it does not, because the card can return and must not share its recorded number
with another card. Exhaustion is a typed refusal rather than a collision.

`Store::allocate_task_port` in `tervin-work` reads the port column directly across every
project, archived Task and arena lane, inside the same immediate transaction that writes the allocation.
The board's default filter would hide archived owners. The transaction also serializes
separate connections to the same database; a mutex on one Store would cover only that
instance. Only the port and its edit timestamp are written, so this path cannot restore a
stale body or undo an archive through a whole-row update. Retrying returns the stored number
without editing the Task, even after a range policy change. There is still no uniqueness
constraint on the column: whole-row writers and external database edits can bypass this
allocator, and it does not repair conflicting records they already wrote.

The launch composition belongs to phase 3 Task 12. Its allocation seam is `ports::allocate_for_launch`,
and `LaunchConfig::with_port` delivers the result as `PORT` and `TERVIN_PORT` after the
profile environment. With no allocation it appends no pairs, leaving inherited and profile
values alone. Empty strings would remove those variables through `apply_env`, which is the
opposite of the terminal-profile rule. The delivery is exercised through a real ACP process
by `the_allocated_number_reaches_a_real_acp_agent_under_both_names`.

### An instruction file is reported with who will read it

A user arrives with `AGENTS.md`, `CLAUDE.md`, `.cursorrules` and three more already in place.
Finding them is trivial; `agent-runtime/src/instructions.rs` exists for the part that is not,
whether the runtime you are about to launch will read the one you are looking at. So every file
carries a `Readership` **per runtime**, and the fourth arm is the point: `Unknown` is a generic ACP
agent, which may read anything or nothing. `Injectable` is deliberately not `in_force()` either.

**The table is an observation, not a citation.** The obvious assumption is that Claude Code reads
`CLAUDE.md` and needs `AGENTS.md` passed in; that is false, and the shipped binary is where it was
checked rather than the documentation, which also showed that `.cursorrules`, `GEMINI.md` and
`.windsurfrules` are known only inside its `/init` prompt and its migration adapter, so those are
reported as ignored. `VERIFIED_AGAINST` records the versions, making somebody else's release a stale
note rather than a confident wrong answer.

Discovery reads names and sizes and never contents; contents are read when a user asks to see a
file, or when Tervin injects one into a runtime that reads nothing, and both are explicit actions.
The search is bounded by directories visited rather than by depth, because a depth limit of three
set `truncated` on every real repository, and a caveat that is always on stops carrying information.

### A skill is listed with the hosts documented to read its directory, and never run

`agent-runtime/src/skills.rs` (spec 038) finds Agent Skills, folders holding a `SKILL.md`, in the
directories each host documents, and sits beside `instructions.rs` for that module's reason: the
useful part is which runtime will read what was found. `HOST_SKILL_DIRS` is one row per host and
directory, each citing the vendor page or the observation it came from and the date, and it is the
one list: the directories searched are its rows, and a runtime with no row answers `NotConfirmed`
rather than a guess. Every claim in it is in `specs/038-agent-skills/research.md`.

It reads and parses only, held by its own `no_route_here_writes_or_runs_anything`: a skill's
`scripts/` are counted and never run, and nothing is copied or linked into a host's directory.
A skill's digest is a SHA-256 over every file in the folder, keyed by relative path and taken in
the read that listed it, and the project's digest folds every project skill and problem: what a
consent would be recorded against, as `.tervin/`'s is, once one is built. A project's skills
follow no link and open each file with `O_NOFOLLOW`, as `.tervin/` does; the user's own
directories follow links, because skill installers link into them, except a user directory that
lies or resolves inside the project, which is read as the project's. A `name` is held to a rule of
Tervin's own, narrower than the specification's, because a name is what a launch would write into
a prompt line.

**Settings lists it, and the capability says no more than that.** `skills_list` hands the
window discovery's answer, frontmatter included and no file's body, for the Skills group under
Agent tools, which draws each folder's directory and the hosts documented to read it. So a host
the table cites is `Partial`, its note naming those directories, and every other host is
`Unsupported`: found where a host looks is not loaded. A user's link that resolves into the
project lists the project's bytes and is labelled the project's. Consent to a project's bytes is
not built (spec 038 T028), so a project's skill is offered nowhere.

A Role names skills (`roles.skills`), and a launch writes one `Skills:` line naming only those
that resolve: one of the user's own skills in a directory the launched host is documented to
read, with no project folder of that name from the project up to the repository's top, and
neither a container nor a profile that moves the host's home. The preview keeps each resolved
folder's digest off the wire, and the launch resolves again before its claim and again in the
checkout just before the agent starts; a difference is a stale preview. Unresolved names go to
the Run's intent as `unresolved_skills`, which #254 withholds from MCP and `ctl` readers.

### A model endpoint is named by what answered, not by the port it was found on

The probed list in `agent-runtime/src/local/mod.rs` is a set of loopback addresses local model
servers document as their defaults, and the defaults collide: llama.cpp's server, LocalAI, `mlx-lm`
and Text Generation Inference all document `:8080`.

`agent-runtime/src/local/identify.rs` asks a product's own route (`/api/version`, `/props`, `/info`
and one more) and names the row from a top-level key only that product's reply carries. An entry may
be written **only** when the route and the shape of the response were read out of the product's
published documentation, and each carries the document and the date it was checked against; presence
of the key is the whole test, never its value, so a version bump cannot cost a row its name.
Products whose response body could not be checked are candidates rather than identifiers, in a note
saying Tervin did not establish which is there. Nothing is asked of an address until its `GET
/v1/models` has answered, and nothing carries the endpoint's key, because the key was configured for
the model API and not for a route whose semantics Tervin does not know; `SECURITY.md`'s network
enumeration lists it as its own call site for that reason. The same argument decides the *id*: a
built-in endpoint is `local-<port>`, because an id reaches `agents.toml`, a Thread's `runtime_id`
and every table keyed on one.

### A provider is a row in one table, and an agent that chooses its own is in none

`agent-runtime/src/models.rs` says whose models a runtime reaches: five providers, Anthropic,
OpenAI, Google, Meta and Local, each with the *name* of its key variable, its CLI and the one route
a test may ask, and `provider_of` from a runtime id to one of them. It lives beside the runtime ids
for the reason `tier_for` asks the registry: a second copy of the ids is a second answer. `None` is
an answer rather than a gap. Aider, OpenCode, Cursor Agent and Copilot pick a provider in their own
configuration, which Tervin does not read, so they sit in `OWN_CONFIGURATION` and under no row; an
ACP agent the user added is in neither, whatever its name starts with. A unit test fails the build
when a registered runtime is in both or in neither. Google's route is the Gemini API's public
reference and has not been observed from this machine.

`tervin-app/src/providers.rs` composes the rows Settings draws from that table, and composing them
sends nothing and spawns nothing: the endpoints come from the discovery the window last asked for,
cached on `AppState`, a CLI from a lookup that never starts a login shell, and a variable from
Tervin's own environment by name and presence. No field on the wire can hold a key.

### A host's plugins are what the host says

`tervin-app/src/host_plugins.rs` draws Settings' plugin rows from the plugin list each of `claude`,
`codex` and `muse` prints as JSON, with Claude's and Muse's marketplace lists for where a marketplace
came from (spec 004). A row exists because a host listed the plugin, Orbit's apart, and each cell names the host it
came from; Tervin infers nothing from a cache or a marketplace folder. Each list is bounded by
`HOST_LIST_TIMEOUT` and the hosts are read side by side. Codex is asked without its remote catalogue,
which did not answer in two minutes, and the rows say what that leaves out. Orbit has a row once
the hosts were read, and it says of a host without a line whether it leaves Orbit out or gave no list. A skill is a name
Muse gives, one Codex's `app-server` gives for the open project (`skills/list`, and no thread), or a directory name under the `skills/` of the install path Claude reports, and nothing under
it is opened. Muse's list does not say which hooks wait for the person's review, so a plugin that
declares any is asked about once more with `plugins inspect`, for Settings only; where that gives no
answer nothing is offered for approval. Nothing here writes: installing on a host, and approving on Muse, is
`ui/src/lib/hostinstall.ts` composing a sequence the person reads in full and runs through the
steprunner, and `hostinstall.scan.test.ts` holds that no other file names a host's install verb.

### The hook client is the same binary

Tervin's hook (on `PreToolUse`, and with `SessionStart` to show that its file was read, and from Claude Code 2.1.325 on five more events registered beside
them, of which four have been observed firing and `TaskCompleted` has not) is Tervin itself, invoked as `tervin --tervin-hook <socket>`, and
`main()` checks for the flag before any window or database opens. This avoids a second artefact to
install and makes the hook's path exact: `std::env::current_exe()` rather than a `PATH` lookup that
might resolve to something else. `--tervin-daemon` is dispatched beside it;
[The daemon is the same binary](#the-daemon-is-the-same-binary) says what changes when the process on
the other end holds the user's shells.

## Threads run in parallel, and a worktree is what keeps them apart

Two agents editing one repository land in each other's working tree, so a Thread gets a git worktree
of its own by default. Where it cannot, that is a *value* rather than a silent fallback:
`ThreadPlacement` is either `Isolated` or `Shared { path, reason }`, because "the agent is editing a
checkout of its own" and "the agent is editing the files you are looking at" are different
situations.

There are two shared cases and both are stated. A directory that is not a git repository has no
worktree to make. A repository with **no commits** had to be found rather than reasoned about: `git
worktree add
-b` does not fail there, it infers `--orphan` and hands back an empty directory containing none of the
project, so an agent started in it would find nothing to work on
(`a_repository_with_no_commits_gets_no_worktree_and_says_that_is_why`).

Branch names all begin `tervin/`, so `git branch --list 'tervin/*'` is a whole-set query rather than
a substring guess, and they carry eight hex characters of the Thread id because a listing of full
ids is a wall of noise; the mapping back stays exact because the worktree directory carries the
whole id. A collision is not silent either: `git worktree add -b` refuses a branch that exists, and
the Thread is placed with git's own refusal as the stated reason. **A Thread's directory cannot name
its project, which is why `LaunchConfig` carries one:** an isolated Thread runs in
`<worktrees_dir>/<thread-id>`, so a project name read off the running directory would file every
prompt and every agent Block under a uuid.

**Cleanup never passes `--force`, and that is the whole policy.** git's refusal to remove a worktree
containing modified or untracked files is the only thing between a Thread ending and an agent's
uncommitted work being deleted, so the refusal is kept as the mechanism. A worktree kept that way is
listed with the number of files in it and git's own words for why, counted *after* the refusal
rather than as a second opinion.
`a_thread_stopped_with_uncommitted_work_keeps_its_worktree_and_names_what_is_in_it` and
`two_threads_editing_one_file_each_see_only_their_own_change` run against real repositories and real
`git`.

### A worktree is readable again after a restart, on Tervin's own record

`AppState::worktrees` is what lets a question reach a checkout outside the project, and a process
starts with it empty. `commands::held_worktrees`, which the window asks before it reads any
checkout, takes back what an earlier Tervin cut: a worktree git lists for the open project's
repository, at `<worktrees_dir>/<thread-id>`, whose exact path Tervin recorded for that Thread or
for the Task that holds it, and which git still says is a checkout of that repository. The record is
what admits it, never the place or the name, because an agent can make both.
`crates/tervin-app/tests/restored_worktrees.rs` holds each refusal. Where a Task's change still
cannot be read, Review does not offer Approve and says why
(`approve_is_not_offered_for_work_review_could_not_read_and_says_why`).

A checkout Tervin did not cut, as the stack's partner's is, is read by `commands::review_read_root`
(#857) and by nothing that writes: a Task of this project has to record that exact path, and git's
worktree list for the project's repository has to name it on the Task's branch. A separate clone is
not one, and the refusal says how to bring its branch in.
`crates/tervin-app/tests/review_outside_checkout.rs` holds each case.

### One function removes a Thread's worktree

`work::remove_thread_worktree` is the one place a Thread's checkout is removed: the check that no
container is still writing it (spec 008), then `git worktree remove` without `--force`, before any
caller deletes the branch. `thread_stop`, a failed `thread_start`, a placement undone, the
verdict's cleanup, archive and a failed Task launch all reach it, and
`no_thread_worktree_is_removed_except_through_the_function_that_checks_its_quarantine` fails on a
`remove_worktree` call anywhere else in `tervin-app/src`. A refusal from git keeps the checkout.

### A checkpoint is taken before each prompt and after each command, and kept where the project never sees it (spec 017)

Before a prompt reaches an agent working in a worktree of its own (`thread_send`, a launch with
a first prompt, a Task's launch, a handoff packet, a Send back note), `tervin-app/src/checkpoints.rs` records the worktree's files
through `git-service/src/checkpoint.rs`, so the person can put them back as they were before any
turn. The store is a bare repository at `<data_dir>/checkpoints/<thread>.git`, one per Thread,
with no alternates: three rounds of review in 2026-11 found that refs, objects or an index written
into the project reach a mirror push, a configured hook or filter, or a branch through a symbolic
ref, so nothing is. The only `git` run in the project is contained and reads: `ls-files`, which decides
what a checkpoint holds (every file git tracks or lists as untracked there, ignored files
excepted, and the same of each submodule, asked of its own git), and `rev-parse` for the tree of
`HEAD`. A repository only cloned inside the worktree is left alone. The store's own `git` reads no global or system configuration or attributes file and
takes its attributes from the empty tree, so no filter, hook or line-ending rule runs or changes a
byte. The checkpoints directory is owner-only, and a store holding anything `git init --bare` did
not write (a `commondir`, alternates, an attributes file, a hook, another configuration key) is
refused rather than used.

A restore (`checkpoint_restore`, a press in Review's Checkpoints and nothing else) is refused for
the project's own directory, and while an agent process runs for the Thread or says it is
mid-turn: Claude takes a prompt mid-answer and reports no turn, so a running process is the
test. A per-Thread gate is held from a prompt's checkpoint until the prompt is with the agent, and
by a restore from that test until its last write. The restore first takes a checkpoint of the
worktree as it is, leaves a submodule alone when the chosen checkpoint did not look at it (a
checkpoint's message names the ones it holds, because an empty one leaves no file to show it),
refuses when a file no checkpoint holds, or a repository of its own, is where it would write, then
`git checkout --no-overwrite-ignore` on the store's own `HEAD` moves the files from that checkpoint to
the chosen one. Not `read-tree -m -u`, which overwrites an ignored file saved since that question was
asked. git writes only inside the worktree and never through a link, refuses before writing when a file
changed after that checkpoint, and leaves commits alone; it exits 0 having failed to write a file, so
what is there afterwards is read back. So the person's own uncommitted work
there is the checkpoint the restore answers with, also when it fails partway, and restoring it is
the undo. A checkpoint that could not be taken is said beside the prompt, which still goes, or as a
notice (`checkpoint://refused`) where the prompt came from a Task's launch, a handoff or a Send
back. The store goes with the worktree, in `remove_thread_worktree`, which tells every window
(`checkpoint://forgotten`), and a kept worktree keeps it.

**After a command** that finishes in such a worktree, an agent's or a person's in a pane opened
there, `checkpoints::after_block` queues one more, after `block://finished` and on its own thread.
One worker per Thread waits for the gate and takes one checkpoint for every command that finished
meanwhile. A command keeps the count of restores (`checkpoints::restores`) from the moment it ended, so
one that ended before a restore wrote is told it has no checkpoint, whenever it was queued. A store is
deleted, and none is made, only for a Thread whose worktree Tervin removed: a directory that is missing
may be one that was moved. What names the command's checkpoint is a ref in the same store,
`refs/tervin/blocks/<new|same>/<clean|dirty>/<block>`, written in one transaction with the checkpoint, so no database holds it. `clean` is written only when
the checkpoint's tree is `HEAD`'s own id; anything else says nothing. The window hears
`block://checkpoint` and draws a chip on the command's card, and History's Runs lists a Thread's
through `checkpoint_blocks`. **It is the worktree just after the command, never what the command
changed**: an edit made in the same moment is in it, and every sentence is worded for that. No chip
is drawn while a command runs, because nothing exists to name yet and the checkpoint can still be refused.

**A store stops growing at 2 GiB** (`git_service::STORE_BYTES`). The size of what a checkpoint would add is
counted before any file is stored, and one that would pass it is refused with the largest file's name.
The checkpoint a restore takes first is exempt: refusing that one would refuse the restore, or lose the files.

### Review's git sections, and which checkouts they touch (spec 013)

`tervin-app/src/review_git.rs` decides which working trees Review's git commands may read or write:
the project's own checkout, and the worktrees Tervin cut and still holds. Each is checked by git's
answer (`GitService::is_checkout_of`), so a `.git` file an agent rewrote is not a checkout of this
project, and a command that takes a root takes exactly one of those and never a directory inside
one. **Overlap** (`overlap_report`, which takes no argument) is the paths more than one of them
changed: a worktree's since it forked, committed or not, and the project's uncommitted ones. It is
read from git rather than from recorded events, so an edit an agent made through a shell counts,
and a Task's checkout git could not read is named rather than dropped. The Board card, Review and the
Thread panel draw that one report. 

**Conflicts** are read and settled by `git-service/src/conflict.rs`, one block and one choice at a
time. Every write is bound to what was drawn: a file's `snapshot` is its bytes and its index
stages, the patch is built from those same bytes with every line as context so `git apply` refuses
it if one moved, and Continue and Abort name a token over the operation, HEAD, the index and the
content of everything tracked that differs. A file git could convert on its way to the index, or
whose markers are not the default seven characters, is not resolved by block; taking one whole side
of it is left to git. A resolution holds git's own index lock from its first read to its last
write, so a `git add` in a pane is either seen or refused, and a file that a side replaces is moved
aside and compared before it goes. Where a rebase's remaining steps name commands, Continue says
them. Only a press in the window reaches any of it: the control socket and the
agents' tools have no such command.

**The commit graph and Blame** are `git-service/src/history.rs`. Both read objects as they are
stored, with no replacement ref, and split a commit's fields on NUL, the one byte its message cannot
hold. Blame reads the file as HEAD has it rather than the one on disk, which a link could stand in
for. A commit is tied to a Task only by its own message, the subject and trailer `merge_squash`
writes, so the window says "per the commit message"; a commit without both is "no Tervin record",
and the Run offered is that Task's newest, because a Run records no commit.

**Stashes and Rebase**, `git-service/src/rewrite.rs`, are the two that can lose work, and refuse
rather than guess. A stash is named by its commit, never by its position; git drops by position
alone, so the list is read again afterwards and whatever went that was not asked for is put back.
A rebase runs only the command line that was on screen: that line holds the target, the branch, its
tip and every step, and it is worked out again and compared before it runs. Its steps are a shell
function in `GIT_SEQUENCE_EDITOR` rather than a file, and that function checks the tip and branch
git itself recorded once it holds its own lock, so a commit made in between ends the rebase before
anything is replayed. A file on disk that git ignores and would write over refuses a rebase, a
Continue and an Abort, because git does not. The target is the commit the project's checkout stands on, which the host
finds; only a worktree Tervin holds is rebased, never with uncommitted changes, and never while its
agent says it is mid-turn (not every runtime says). What was replaced stays reachable by the id the
answer carries.

**Commit, push, compare and edited lines** (#988, #1016) are `git-service/src/publish.rs` and
`tervin-app/src/review_commit.rs`. A commit takes the index and no path, held to the branch, the HEAD
and the tree of the index that were drawn; the message goes on standard input. A push sends one commit
by its full id to a branch of its own name on the remote that was drawn, with no `+` and no force in any
form, so a branch that moved or a `remote.<name>.push` in the configuration sends nothing else. Both run
with the person's hooks and signing in force, unlike every read around them, for ten minutes at most;
both go past publish-guard and Rules as the person's own command, both are one Run, and only a workspace
window reaches them. A hook may change what a commit holds, so the commit is read back and what differs
from the drawing is named rather than undone. A push that ended with neither a success nor a rejection is
`Unobserved`. A typed branch or commit reaches `rev-parse` alone, after `--end-of-options`. An edited run
of neighbouring lines is written by Reject's own replacement, only over the blob the drawn diff ended at. It
can come to more lines, fewer or none; a line typed back as it was keeps its own ending, and no line outside
the run changes, but that a file with no newline after its last line stays so when that line is removed. The
host refuses a file the file panel holds an unsaved edit of, by the file it is and not by its name.

### Who a commit here would be signed with, and why git is asked rather than read

`git-service/src/identity.rs` runs `git config --get user.name` and `--get user.email` in the
repository, and the command `git_identity` hands the pair to the window. It exists because agents
commit: a Thread's work lands under whatever `git commit` would sign it with, and the More menu
at the sidebar's foot draws that name. Reading `~/.gitconfig` directly would have been Tervin's own opinion of what git would do
(an `includeIf` on a directory, a `--local` override for a work repository and a global default all
resolve in the checkout and nowhere else), and the whole reason this crate shells out is that it has
no opinion.

**Absent is an answer, and it is the common one.** Both fields are `Option`, and a fresh clone on a
machine with no global identity has neither; so does a directory that is not a repository, and the
two are deliberately not distinguished, for the reason `git_status` answers `null` in both cases.
A caller that had to tell them apart would be asking a question nothing on this path can act on.
`a_repository_with_no_identity_reports_neither_rather_than_an_empty_name` runs against a real
temporary repository with `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_SYSTEM` pointed at `/dev/null`,
because otherwise it would be asserting something about the machine running the suite. That
suppression belongs to the test and never to the product: a global identity is where almost every
identity lives.

### A token series is deltas, and a Thread with no series reported nothing

The window keeps `costPoints: Record<ThreadId, { delta, at }[]>` beside the Threads, appended in
`appendThreadEvent` whenever a `cost.updated` carries a token field: the point is the *difference*
against the newest snapshot already on that Thread, clamped at zero, stamped with the event's own
clock, bounded to the last sixty. Three decisions are load-bearing. Deltas rather than totals,
because a running total only ever climbs and a
line through it is the same line for an agent that has stopped and one halfway through a large file.
A Thread appears in the map only once a runtime has reported tokens, so an absent key means
*nothing was reported* rather than zero. And the delta and its moment are one reading rather than
two arrays read by index, because a `cost.updated` arrives once per *turn* — so a six-minute turn
and a ten-second one each contribute one point, and a picture that spaces them evenly is claiming a
sampling interval nobody measured. A stamp that would not parse is kept as `NaN` beside the delta it
belongs to; the reader puts the whole series back on even spacing and says which axis it got. A Claude Code hook reports no usage, and a runtime can
price the work in dollars without counting tokens. The sparkline, which the sidebar's foot draws when Settings, Readouts, turns token use on, rests entirely on that
distinction: it draws the sum of the running Threads' series and draws nothing at all when there is
none, because a flat line at zero is a measurement and "nobody reported one" is not.

## Shell integration is injected, not requested

Blocks need the shell to report prompt boundaries, and asking a user to edit their rc file first
would mean the product does not work when they open it. So Tervin injects: `ZDOTDIR` for zsh (with
all four rc shims, sourcing the user's own first and then restoring `ZDOTDIR`), `--init-file` for
bash, `$ENV` for a bash invoked as `sh`, `vendor_conf.d` for fish, `-NoExit -Command` for pwsh. **It
never modifies a file the user owns**, asserted by test, and a hook the user sourced themselves is
detected so it is not loaded twice.

bash also has a flag *removed*, and that asymmetry is worth knowing before touching
`Injection::apply_args`. A login bash reads neither `--init-file` nor `--rcfile`, only
`/etc/profile` and the first of `.bash_profile`, `.bash_login`, `.profile`, and every pane is
launched with `-l`, so for a long time a bash pane loaded no hook at all and said nothing about it.
`apply_args` takes `-l` off a bash launch and points it at a wrapper reproducing the login sequence;
`sh` keeps its `-l`, since a POSIX-mode shell reads the profile files and `$ENV` either way. What no
wrapper can reproduce is `shopt login_shell`, `$0` being `-bash`, and `~/.bash_logout` on exit,
which is the price of the pane having Blocks at all and is stated in Connections rather than hidden.

### A pane's integration state is read from the command line, not inferred from output

The obvious design is to watch for silence, and it does not work, because there is no clock in a
byte stream: a shell at an idle prompt and a shell inside `docker exec` produce the same nothing,
and any threshold turns a slow command into a false report and a fast hop into a missed one.

What the shell does state is the command it is about to run: `tervin.zsh` base64-encodes the
submitted line into OSC 7373 `cmd=` at `preexec`, and `block-engine/src/nested.rs` classifies that
text, so the decision is about something the shell said. `Some(_)` means the prompt *after* this
command belongs to a shell Tervin did not launch; `ssh build-server uptime` and `docker exec api ls`
are deliberately `None`, because the local shell keeps its prompt and the Block around them still
forms.

The states are named for how much is known. `Entered` is a hypothesis about a command line and
is never rendered, since an `ssh` may land on a host that already has the hook. `Unreported` is
confirmed, meaning bytes came back from inside that command with no mark attached, and it is the
state the pane says out loud. `Unsigned` is a whole prompt marked by a shell that holds no secret of this
pane's, and `SecretPrinted` is a shell that printed its own; both are said out loud too. A signed prompt start, or an exit status for the command that held the
prompt, puts it back to `Reporting`. There is no timer and no threshold anywhere in it.

**OSC 7 deliberately causes no transition, in either direction.** That is the line a refactor is most
likely to delete, because a directory announcement looks like a signal of life. It is not a prompt
mark: plenty of shells that will never produce a Block emit OSC 7, so reading it as integration
would be a capability claimed from configuration. The host a pane reports *for* is refreshed by the
next mark instead, so `Block.host` comes from OSC 7 alone and an SSH destination travels as
`env.target`.

### What a pane runs in is said by its shell and read off the prompt

Each hook says at every prompt which Python environment, `node` file and kubeconfig its shell has (#1010), as names and
paths in one signed mark and with no process. `BlockBuilder::runs_in` gives that back only while this pane's own shell
has the prompt, so a container, a nested shell or another host has none. `tervin-app/src/runs_in.rs` turns it into labels when the window
asks, and runs nothing: a `node` found on PATH can be a cloned project's, so its version is taken from the folder it is
in or not said. The kubeconfig is opened only for a pane that draws its context, for that one field. They are labels
and Tervin Rules are not given them. `ui/src/terminal/runsin.ts` draws each under its own switch in Settings, Readouts.

### A shell inside the pane's own is set up for one press, and its cards are its own word

A shell in `ssh`, a container or another shell can be made to mark its commands with one line (#994), which
`shell-integration/src/set_up.rs` holds: it defines functions in the running bash (5.1 or later) or zsh and writes
no file. `tervin-app/src/far_shell.rs` shows it, compares what comes back with what was shown, and sends it with
one Return, holding `AppState::pane_order` so that no other write to a pane gets in between; `block-engine/src/far.rs` says whether a prompt is waiting and reads the marks. Three decisions hold it up.

**A prompt is known to be waiting only from the line editor's own bracketed-paste sequence**, seen after the last
Return, with nothing typed since. Nothing here can see the other machine's processes, and that is what does
cross. A shell that never sends it (`sh`, dash, ash, bash 3.2) is refused rather than guessed at. `python` and `psql`
send it as well, and so does a startup question, so a prompt also has to be marked as a shell's is: a `$`, `#` or `%` at
its end, or a symbol such as `❯`. After the first prompt it has to carry the same mark and follow a Control-C, because
a shell asking for the rest of a line can look just like one that waits for a new one.

**A far mark carries the offer's token, which proves nothing.** That machine knows it. So `BlockEvent::FarStarted` and
`FarFinished` are events of their own, and the host draws and stores the Block and does nothing else with it: no
Run, dispatch, checkpoint, banner or `ctl` answer. `far::host_name` gives it a host with a space in it, which no machine
has, and `command_history` and `pane_block_facts` leave those out. `host`, `cwd`, `standing` and
`reports_commands` never read a far mark
(`a_shell_that_was_set_up_says_what_it_ran_and_how_it_ended`). A new reader of Blocks that acts on one has to
leave these out too.

**The `ssh` Block waits underneath.** The window pairs the n-th start mark with the n-th Block, so one command is open
at a time; the first far prompt sets the `ssh` Block aside without ending it, and this pane's own next mark ends it with
its own status (`the_command_that_led_to_the_shell_ends_with_its_own_status`). Its card is out by then and says "Still
running". `consume_with_marks` answers with the marks and the events of a chunk together, because a line given up between
two calls would leave the window with a start and no card for it.

**That shell answers for its own completions, to a key the line bound** (#1033). ⌘E there sends `far::ASK_KEY` and
nothing else: a zsh widget or a bash `bind -x` command is no command, so there is no history entry and no card, and the
shell says itself what its line is. The completions run in a child process that ends itself and all it started after
three seconds, also after a Control-C, so what they load or set is not left in the shell; the child names its own process
group and never group 0, which could be the person's shell. zsh gives it one only under `monitor`, which is set while it is asked. The answer is one mark. It is read only if it was asked for,
at most 200 names, and it is dropped by anything written to the pane since or by a new prompt. `far_shell_fill` types
the rest of a word only where it is, to the letter, one that was offered, under `pane_order`. A pane of
tmux is refused both, because tmux can say where its cursor stands and not that its line is the same one
(`a_set_up_shell_completes_its_own_line_and_nothing_is_run_drawn_or_left_behind`,
`a_completion_that_does_not_end_is_stopped_and_control_c_gives_the_prompt_back`). A line holding a substitution
gets no completions run for it, because compsys expands a path while it completes it. The key is not sent after a key that may have
run the line (`stays_in_the_line`) until a new prompt, because the mark that says a command started comes later than the next key can.

**`BlockBuilder::host` has three answers: `local`, a name a shell gave, and empty for "cannot tell"**
(#932). It is the one place the window's `line_place`, `ctl`'s pane rows, a step, the clipboard and a grant
read where a line would run, so they cannot disagree. Empty is taken from the command line by
`nested::may_reach_another_host`, which is wider than `classify` on purpose: that one is shown to a person and
refuses to guess, this one only takes allows away until the pane's own shell signs a mark. A Block still
records the host its own command was typed on. A reader that allows compares with `local`; one that holds back
uses `commands::may_be_here`, so a project's denies speak and its allows do not. An unsigned local directory
that arrives meanwhile is not told to the window as one of this machine's.

### Completion is the user's own shell answering, and three shells need three drivers

Two alternatives were rejected: a shipped corpus of completion specs goes stale and knows nothing
about internal tools, and running `--help` executes an arbitrary program out of `PATH` to find out
what its flags are. zsh's compsys already knows every spec the user has installed, so
`shell-integration/src/completion.rs` drives a real zsh and reads what it offers. It is in
`shell-integration` rather than `terminal-core` because it reads *rendered* output, which a scanner
that does not interpret the screen cannot hand over.

**There is no common mechanism to abstract over, so there is no abstraction.** zsh can only answer by being driven interactively on a pty, because
completion functions exist only inside a widget context; fish answers a plain subprocess, `complete
--do-complete=`; and bash has the machinery but nothing registers into it on macOS, so its driver
reports either candidates from a completion that ran or `Partial` naming that there was none. A
shell with no driver answers `Unsupported` with a reason rather than failing.
`a_command_bash_has_nothing_for_is_partial_rather_than_an_empty_list` is that distinction.

The zsh driver's awkward parts each fail *silently*, and the failure looks exactly like "this shell
has no completions installed". `-f` skips the user's rc files; `compinit -u -D` stops zsh prompting
about insecure directories and stops it writing the user's `.zcompdump`; `TERM=dumb` disables ZLE
and with it the whole completion system;

Synchronisation decided the design. **ZLE flushes the completion display when the widget returns**,
so a marker printed from inside the completing widget lands *before* the candidates, and the first
version read back an empty listing every time; the terminator therefore has to be a second keystroke
rather than a second statement. In front of all that is a race that is fatal on macOS rather than
flaky: until ZLE takes the tty into raw mode the line discipline owns the control characters, and
`^T` is `VSTATUS` there, so the kernel eats it and prints `load: … cmd: zsh` where the candidates
should be. The driver sends a bare `^G` first and waits for the marker it prints, which is proof ZLE
is running. `git_commit_dash_returns_the_flags_the_users_own_compsys_knows` and
`a_command_line_wider_than_the_pty_still_returns_the_flags_the_shell_offered` run against a real zsh
on a real pty.

**`--help` parsing exists and is off, and the setting says what turning it on means.** Learning that
`mytool` takes `--dry-run` means *running* `mytool`, so `shell-integration/src/help_parse.rs` is
built around one question, did anything execute, and the answer is readable from outside.
`HelpParsing` is a type rather than a `bool`, so it cannot be defaulted into a call by an argument
that was already there. What runs is `<program> --help` and nothing else: never `-h`, which is
`--human-readable` on `df`, `du` and `ls`; nothing else the user typed is passed, so a half-typed
`rm -rf / -` runs `rm --help` and can run nothing else; there is no shell in the path; and a command
word containing a path separator is refused outright. The answer names the binary that was started,
so nothing downstream can present a program's own account of itself as something the user's
completion system knew. Output is bounded twice and both bounds have fired, because BSD `yes --help`
prints `--help` for ever. `nothing_is_executed_while_the_setting_is_off`,
`a_command_the_shell_answered_is_never_executed` and
`a_program_that_writes_without_end_is_cut_off_rather_than_waited_out` are the three claims.

**An inline suggestion may ask the same question, and it does so without a key press** (#972).
`ui/src/lib/shellsuggest.ts` asks where no recorded command extends the line: behind a switch of its
own that is off, 300ms after the last change, one question at a time, and never in a pane that reaches
another machine. A shell inside this one is a command still running, so its prompt is not read at all.
The request says `while_typing`, and then Tervin runs no program for its `--help` whatever the setting
says, and starts the shell under `sandbox-exec` with every socket refused: zsh's own completion of
`scp build:/reports/` runs `ssh build`, and no list says which other completion functions connect.
`a_shell_asked_while_somebody_types_can_reach_no_network` drives that one. The functions can still run
local programs, which is why the switch says so. Without `sandbox-exec` the shell is not asked. A
candidate the shell would read as more than one plain word is not offered, because a file's name
belongs to whoever wrote it. Commands a person stopped being suggested are in a `kv` row,
`suggestions.ignored`, and not in `settings.toml`: they are command lines, and that file gets committed.

**Completions open on ⌘E, and by a setting on Tab or while typing** (#993, `Appearance.completions`).
Both ask with `while_typing`, so there is no network and no `--help`. `ui/src/terminal/heldtab.ts` holds
one Tab for at most a second while the shell is asked, and sends it on unless at least two answers came
that can all be typed as they stand. The next key, a paste or a fill sends the held Tab first, so the
shell reads them in the order they were pressed, and an answer after that is dropped. A Tab right after
one the shell got is the shell's too, and so is one in the open menu: the shell that is asked starts
without the person's configuration, and theirs may know more. `ui/src/terminal/typedmenu.ts` draws
`shellsuggest`'s answer under the line. It takes ↓ and Escape, and ↑, Return and Tab only once a row is
marked; and no key at all until the echo of the last one is on the screen, because until then a row
would be typed after another line than the one it was drawn for. `promptLine` in `TerminalPane.tsx`
says where either may ask. `a_tab_sent_on_late_completes_the_word_in_a_real_zsh` holds the shell's half.

**A command can be written in a text field at the pane's foot** (#1032, `Appearance.commandField`, off).
`ui/src/terminal/commandfield.ts` holds when it is there and when it may take the keyboard, and holds the
draft, which is in no store. `ctl/command_line.rs` is the host's half, the IPC command `command_line`: asked without
text it says whether the pane's shell could take a line, by its signed prompt and by `terminal-core/src/job.rs`'s
`line_editor`, which asks the kernel whether the shell itself is in front with its line editor reading. With
text it empties the line and hands the text over with the key a submit uses, and answers ran, refused or unknown.
It is in `ctl/` for those helpers; no verb of the socket reaches it (`no_agent_can_read_or_send_the_field`).
While zsh reads, its terminal swaps Return and line break, so a line break is written as a Return, and a zsh whose
terminal does not swap them is refused, and so is one that does not answer, for several lines, that its key is
still there. Meanwhile `AppState::giving` holds the pane: what the window writes is kept and goes on after the
answer, and what is sent only because of where the pane stands is refused. The field lies over the grid and moves the rows up, so no program
is told of another size at each command.

**What an option means is the program's own line or nothing** (#1008). `shell-integration/src/option_help.rs`
reads the help text the rules above allowed, for the options already typed, and starts nothing itself.
⌘E's menu asks about the line as far as its last option, so a program whose options the shell completes
is not run for this either, and the menu says so. The reader stops being sure at the first word it cannot
place: `docker --help` has a `-v`, and `docker run -v` is another. A line it cannot read leaves the
flags on it unsettled, and a value in small letters is taken for the value itself (`--format=json`). `ui/src/components/LineHelp.tsx` draws it.

**An alias is offered from what the pane's own shell said, and that shell expands it** (#1008). The zsh hook
says its aliases, and its functions' names with nothing they stand for, in a signed `7373;aliases=` when they change, and `signed_marks` passes that to the window.
`ctl::reading` reads a submitted line with the same list (#1043), for which the hook also names the global and suffix aliases in `other=`.
The snapshot of `aliases.rs` is another shell's, taken at launch, and is not used. A press sends `ESC[7375~`,
a key of the hook's, and no text: an erase is the line editor's to interpret. `ui/src/terminal/aliasoffer.ts`
leaves out an alias whose text would not run the same once typed, `ls='ls -G'` among them. It is under
the completions setting, not one of its own: in ⌘E's menu for everyone, and under the line only while typing.

### A mistyped command is put right from names on this machine

`shell-integration/src/correction.rs` answers one whole line or nothing (#973). After an exit of 127 it
holds the line's first word against the programs `tervin_core::binaries` can find, the alias snapshot
and seven builtins; after git's own refusal it takes a name from the list git printed. That list is a
program's output and so anybody's text: all it can contribute is a plain subcommand name within three
edits of the word that was typed. A word found among those names is never corrected, since a 127 then came from
inside the command; a function defined since the snapshot is not among them. Between two names as close
as each other, letters in the wrong order, having been run before and the first letter decide, in that
order, and where they do not there is no answer.
`command_correction` asks it only about a person's own command on this machine. The card draws the line
whole beneath it and pressing fills it with no Return, at an empty prompt only.

## Configuration a person edits by hand is watched, and keeps the last good value

Three files are read at startup and are meant to be opened in an editor: `agents.toml`,
`terminals.toml` and `mcp.json`. An edit that changes nothing until the next launch is close enough
to not having the file, so `tervin-app/src/config_watch.rs` stats all three every 400ms.

The difficulty is not noticing the change. `ProfileConfig::load` answers a malformed file with a
bootstrap and `McpConfig::load` with an empty set, which is right at startup and wrong on reload,
because a text editor is *always* half-typed between keystrokes and those semantics would replace a
working configuration with a default at the moment someone saved. The reload path goes through
`read`, which has no fallback, and a parse failure leaves the live value where it is and says so.

**What each file's reload delivers is different, and the difference is stated.** `agents.toml` is held
in `AppState::profiles`, so replacing it changes the picker and the next Thread immediately;
`terminals.toml` is held the same way and reaches the *next* pane, since a running pane is a process
already started with a program, a directory and an environment; `mcp.json` is held nowhere, so what
the watch adds there is only *when* the user learns the file is broken.

**`settings.toml` is the fourth, and it writes rows rather than holding a value** (#333).
`tervin-app/src/settings_file.rs` reads the person's preferences (the appearance record's fields,
keybinding overrides, the disclosure level, where the quick terminal opens, and four things about notices: the
length worth one, which kinds make a sound, that sound with its volume, and the Dock bounce) into the `kv` rows the
window already reads, at launch before the window does and on every save after, and the window reads
them again on `config://reloaded`. A file with any line it cannot read applies nothing and names each
line. A change in the window is written back field by field with `toml_edit`, so comments and order
survive. The row and the file are changed under one lock the reload also takes, so neither
overwrites the other, and the file is read under it too, so a key just reset does not come back; a missing file is written whole from the store, and one that does not parse is left alone.
The file reaches the store only through the two lists in that module, so the rules and their switches,
Touch ID, the Bridge, consent to a project, what may leave the machine, agents' permissions, clipboard
writes and grants, the paste history, whether pane output is saved to disk, the chords that answer
or change what an agent may do, quiet hours, a mute and the switches that turn a notice on or off cannot be set from it: a program or a cloned
dotfiles repository can write a file. Naming one there is refused by name. Removing a line from the
file does not reset its setting; the row keeps what it last held.

**A window sends the part of a row it changed, and the host merges it** (#1022). Every window has its own copy of
the appearance record, the keys, the palettes, the settings history and the hosts a clipboard write is allowed
from, and a copy can be old. So `settings_merge` takes a `settings_file::RowChange`, fields to set and drop or
list entries to put and drop, and changes the stored row under the lock above; nothing sends one of these rows
whole. A named set, and where the quick terminal opens, go the same way. So do the notification settings
(#1024), through `notification_settings_save`, which owns that row and stores only a record of them. Into the file go
the fields that moved, of a table only its switches that moved, and never a default the host filled in, because a
line saved there can wait a second to be applied. The host then says the row's key to every other window on `settings://changed`, and
`ui/src/lib/settingsrows.ts` reads it again once no write of its own is under way. That reread does what the
control does beside the setting. That paste history went off is said in the event itself, because a reread
after it went on again would not empty that window's list.

**The app around the terminal** (#985) is five modules, each holding one decision and its commands.

- `tervin-app/src/editor.rs` opens a file in an editor at its line and column. The editors are looked
  for with `tervin_core::binaries`, then inside the application, and "not found" is said only of
  `NotInstalled`. The file goes in as one argument of an argument vector, always as the absolute path
  `open_path`'s own decision resolved, so its name is never an option or a second word. A person's own
  command is split once, before a file is put in it; one that names a shell, or puts the file in a
  word with a space, is refused, because the name would be parsed again. `settings.toml` may choose
  among the known editors and cannot name a program.
- `tervin-app/src/web_links.rs` (#1003) opens a web address in the application a rule of the person's names.
  The address is parsed once, and that parsed text is both matched and handed over, as one argument. With no
  rule it answers false and the window opens the default browser. An application that is gone is a macOS
  alert and not a sheet, because the quick terminal's window has no overlays.
- `tervin-app/src/login_item.rs` asks `SMAppService`. Nothing is stored: macOS's own status is the
  setting, read again after every change, so a refusal is never drawn as on.
- `tervin-app/src/dock_icon.rs` hides the Dock icon only while the menu bar item exists, because the
  two together are the window's way back. Opening Tervin again brings the window back as well. It also
  gives the running app's Dock icon the picture chosen in Settings (#1020), one of four compiled in
  from `icons/`. The bundle is signed and is not written, so Finder keeps the built icon.
- `tervin-app/src/command_file.rs` shows a `.command` file opened from Finder and starts nothing. On
  Run, `ui/src/components/CommandFileSheet.tsx` opens a tab, waits for an empty prompt and hands
  `lib/steprunner.ts` the one line, the file's quoted path. The step gate sees only that path, so
  `command_file_ask` first raises what the rules ask about in the text, for the directory that tab's
  shell stands in. The host reads the file again just before
  that write and holds it to a digest of what was shown. A change between that read and the shell's
  own is not seen: the shell opens the file by name, and a private copy would change `$0`. The
  type is declared as an alternate viewer, so Tervin does not become its default application.

The search in Settings has no list of rows. `useSettingsSearch.ts` mounts every group out of sight and
reads the elements the shared row pieces mark, so a new row is found by being drawn.

**The settings history covers three of those rows, the appearance, the keybindings and the notices, and not
the quick terminal, the editor, the Dock icon or its picture** (#926). `ui/src/lib/settingshistory.ts`
compares them on every change to the window's store, so a control, a chord and a saved `settings.toml`
are recorded by one path, and keeps the last fifty in a `kv` row of their own, `settingsHistory`,
written by `settings_merge` like the rest. Only the window that made a change records it. A saved
`settings.toml` is no window's change, so `config://reloaded` names one `recorder`. What the file refuses because it loosens a guard is not
recorded either, which `keeps_what_it_refuses_out_of_the_settings_history` holds against the Rust
list; a rule, a grant or a token is written by a command of its own and never passes there. Putting a
change back calls the setter its control calls, and only while the setting still holds what the row
says it became.

**A named set of settings is a copy of what that history covers** (#1015), without the disclosure level,
the Ghostty switch, `keepTerminals` and `pauseAgentsAfter`. `ui/src/lib/settingssets.ts` keeps the list in a `kv` row,
`settingsSets`, and not in `settings.toml`, which is what is in force, merged field by field. A row read back is
held to the history's own names and types. A switch calls the setters the controls call, inside `inOnePress`,
which marks its changes as one press: the history then keeps the whole of a press its fiftieth row is part of,
and Change history puts one back together, since two actions can have exchanged keys.

**Another terminal's settings are read on a press and taken by the line** (#1015).
`tervin-app/src/other_terminals.rs` answers one command, `other_terminal_settings`, for iTerm2, Terminal and Alacritty,
in Tervin's own words: a field of the appearance record with a value `settings_file::offered` accepts, a chord with
an action's id, a profile, or a name with the reason it is left out. A property list is read through a
visitor with a budget, because a small binary one can name one array many times. The page chooses the
application and never a path. `ui/src/surfaces/settings/fromotherterminals.ts` compares the answer with what is in force and takes
the ticked lines. Unlike the Ghostty config nothing is read again later: what was taken is the person's own setting.

**The person's Ghostty config is read and never written** (#968). `tervin-app/src/ghostty_config.rs`
finds the files Ghostty reads, follows `config-file` and `theme`, and answers one command,
`ghostty_config`, with their lines. A name is sent only when Ghostty documents it
(`ghostty_options.txt`) and a value only for the options Tervin reads, because `config-file` can
name any file. `ui/src/lib/ghostty.ts` decides what a line means. Its values are drawn over the
appearance record and never stored in it: `store.ts` holds the drawn record in `appearance` and what
is beneath it in `ghostty`, and `ownAppearance` is what is written, so anything that stores or
compares settings reads that. Once the switch has been on, the record holds no such field
nobody set in Tervin, so one that is in the record or in `settings.toml` is the person's, also at the
default. Its keys are laid under the person's own by `keymapInForce`, which is
what every caller resolves against. A sequence can be of any length: `App` holds its keys while a longer
one is still possible, and `terminal/heldkeys.ts` gives them back to the program when none completes. A
`chain` line adds an action to the row (`also`). Key tables are refused, because a table is a mode that
stays on, with its own lookup and its own notice.

**tmux's keys are a second set laid under in the same place** (#986). `ui/src/lib/tmuxkeys.ts` is a list of
rows for the sequences the keymap already has, behind Ctrl-b, added by `keymapInForce` while
`tmuxKeys` is on, and the keys of tmux's own table that no action answers, which Settings lists.

**Undoing a layout change goes back to a tree, never to a process** (#986). `ui/src/lib/layoutundo.ts` wraps
the store's own actions for a split, move, resize and close, keeps the tabs from before and after each,
and steps between the two. A pane that would be drawn by neither is closed through the question a close
asks, and a closed one is opened again by `tab.reopen`'s path, as a new shell. A step whose panes have
since changed is dropped rather than fitted, and one in a tab that follows tmux is refused, because
tmux owns that arrangement.

**Two of those three hold something called a profile, and they are different things.**
`agent-runtime`'s profile names one install or account of an *agent*;
`session-manager/src/terminal_profile.rs` names one *terminal*: a program, its arguments, a
directory, an environment and an appearance. Its `program` is an `Option`, and `None` means "the
user's login shell, resolved at launch" rather than the path `$SHELL` had when the profile was
saved. Its `env` is the mirror image of
[`LaunchConfig.env`](#launchconfigenv-uses-empty-values-as-removals): a terminal profile's pairs are
*additions*, so `FOO = ""` sets `FOO` to the empty string and nothing here removes a variable at
all. The file is written owner-only for the reason `agents.toml` and `mcp.json` are: `env` is where
somebody puts an API token by hand.

A poll rather than a kernel watch, because `FSEvents`/`inotify` is a new dependency and a
per-platform surface bought to be woken sooner about a change a person is about to look at. The
comparison is modification time *and* length, since a filesystem that rounds mtimes to the second
reports two saves a few hundred milliseconds apart as one. `tervin-app/tests/config_reload.rs`
drives this over a real `AppState` and asserts the live profiles are byte-identical after a
malformed save.

## The files the panel has open are watched; the tree is not

`tervin-app/src/open_files.rs` is the second watcher, and the first thing to say is what it is not.
The file explorer refuses to watch a directory, because a watcher on a repository is a permanent
background cost for something you look at occasionally, and rows that move while you are reading
them are worse than rows a few seconds old. **That decision is about the tree and it stands.**
Nothing here is recursive or walks a directory, and the only thing it can make move on screen is a
line about the file you already have open.

The gap it closes is real. `fs_write_text` compares the whole file against the bytes the panel read
and refuses a write over somebody else's edit, but that check runs only at a save, so ten
minutes of typing against a file an agent rewrote in the first thirty seconds ended in a refusal
with all of that work behind it. Registration is explicit at both ends, `fs_watch_open` and
`fs_watch_close`, so the watch set is exactly what is on screen, one set for each window, and a caller that stops closing
files is refused with a sentence rather than silently unwatched. **A watch that could not be
established is reported as not established:** `WatchedFile` carries `watching: false` and the
operating system's own sentence, so the panel knows the only protection left is the check at Save.

What "changed" means here is what it means at Save: a SHA-256 of the bytes against the digest of the
text the caller passed in, so an event is *what is on disk is no longer what you opened* rather than
"the mtime moved", which would have reported a `touch`, or a formatter that rewrote a file with the
bytes it already had, as a conflict Save would then accept. The baseline is the caller's own copy
and never a fresh read, because a read taken at registration would hash whatever is on disk at that
instant and quietly adopt a change made between the panel's read and the registration. Tervin's own
save moves that baseline with it, which is why `save_project_text` exists beside
`write_project_text`.

**Attribution is three answers and deliberately not one scale.** A file inside a checkout `place_thread`
cut names that Thread, because Tervin created that directory for it and gave it to no other, which
is a statement about the tree rather than a guess about the writer. A file in a directory a
*running* Thread shares says *may have*, because the user's own panes and every other sharing Thread
write to the same tree. A file nothing can be placed against is not attributed at all.
`AppState::thread_locations` is what makes the middle case answerable.

`tervin-app/tests/open_file_watch.rs` drives all of it against real files, a real second writer, a
real `git worktree add` and the real save path;
`a_file_another_writer_changes_is_reported_while_it_is_still_open` and
`tervins_own_save_is_not_reported_as_somebody_elses_change` are the two halves that have to hold
together, and `a_checkout_whose_thread_has_stopped_does_not_claim_that_thread_made_the_change` is
the attribution the honesty rule is most likely to lose.

### An entry is made, renamed or trashed by its folder, held open

`tervin-app/src/file_ops.rs` is the row menu's three changes (#989). Each resolves the folder an entry is
in with `confined_to_project`, holds it open and asks the kernel where it is, as `replace_beside` does,
and never follows the entry's own name, so an act on a link is an act on the link. "Nothing is
replaced" is the kernel's refusal (`O_EXCL`, `RENAME_EXCL`) and not a look beforehand. The Trash is
`NSFileManager`'s one call, handed in as a parameter so that no test reaches a person's Trash; its error
is the refusal and nothing unlinks instead. The unsaved edits are the window's (`components/drafts.ts`),
so the window is where they are asked about.

### A language server answers about one numbered text

`tervin-app/src/language_server.rs` gives the file panel errors, hover and go to definition (#989). The
programs are a closed table and a project can add nothing to it, because a server can run the project's
code and the person's yes has to be about something the project did not choose. That is also why
`rustup`'s stand-in for `rust-analyzer` is resolved outside the project: inside it, `rust-toolchain.toml`
would pick the program.

The host numbers every text it hands over, with one count for every window and every server, and keeps each
report under its number. A report for another
number is dropped, and the window draws one only on the very text it sent, so an edit takes the marks off
until the server has answered again. That is stricter than most editors, which slide old marks along with
the text, and it is why "nothing is marked" is never drawn as "nothing is wrong": the bar says which of
"reported nothing", "has not answered", "is still loading" and "stopped" is true. Some servers do not
repeat a set that did not change, so one that offers `textDocument/diagnostic` is asked for each text. A
server that does not number its reports can be late by any number of edits; the bar says that instead of
"about this text".

One thread reads, one writes and one waits for the end. A text waits outside the queue while the server is
behind, and only the newest is kept, so a server that stops reading costs one text and never a blocked
command. cargo runs in a group of its own under `rust-analyzer`, so the processes under a server are
remembered by id and start time while it lives and are ended with it.

A format (#1014) is one more question about a numbered text. The host hands back the server's edits, all of
them in order or none, and changes nothing: the window puts them in the editor, so the cursor moves with
them and one undo takes them back, and only where the text is still the one that was asked about. The save
that asked waits six seconds at most and goes on without it.

### A picture is an `<img>` and a PDF is a picture of a page

`tervin-app/src/file_picture.rs` (#1014) hands the window a picture's bytes, after reading its kind and its
size from its header, and the window gives them to an `<img>` as a `blob:` address. The same `<img>` is the
whole of what an SVG or a Mermaid diagram is given: there no script runs, no link works and nothing is
fetched, whatever the file says. The library that draws a diagram needs no page, so nothing a file wrote is
ever an element of this window.

A PDF would need `object-src` or `frame-src` opened, or a PDF reader in the window's own JavaScript. Neither
happens. The host draws one page with AppKit and sends a PNG. A PDF parser reads bytes from anybody, so it
runs in a process of its own: this binary again, started with `--pdf-page`, under a sandbox profile with no
network and no file writes, given the open file as its input, and ended after fifteen seconds. What that
costs is a page whose text cannot be selected.

### The text cap is an editor's number now

`MAX_TEXT_FILE` was a mebibyte, and the largest file in the tree,
`crates/tervin-app/src/commands.rs`, is about 651 KB, within a factor of 1.6 of it. Four mebibytes
admits every source file here six times over and still refuses a core dump, a database, a heap
snapshot or a model checkpoint by size alone, before a byte is read. What is *not* measured, and is
written in the constant, is how a file near the cap behaves in the panel's `<textarea>`, which is
handed its whole value again on every keystroke.

Over the cap is a refusal naming both figures, never a truncation, because truncating in an editor
means saving part of a file over the whole of it. A file that is not UTF-8 is refused by name for
the same reason: a wrong round trip through Save is data loss with a green tick on it.

## Sessions that are not Tervin's: tmux and a saved connection

Two ways into a session this process did not create, ending in a protocol Tervin speaks and a record
Tervin stores. What they share is that the far side is somebody else's program, and Tervin may not
claim to know more about it than the far side said.

### tmux control mode is spoken, not reimplemented

`session-manager/src/tmux_control.rs` is the one deliberate exception to that crate's "attach, do
not reimplement" rule. Tervin still runs the user's own `tmux` binary, config, keybindings and
server, but speaks `tmux -C` over pipes instead of rendering its screen into a single pane, which is
what lets a tmux window become a Tervin tab and a tmux pane a Tervin split. The protocol is
implemented and the multiplexer is not, which the module's own `capability_for` states and the user
is shown verbatim.

`Attach.via` names an alias from the person's own `~/.ssh/config`, and then the same client runs as
`ssh -T -o ConnectTimeout=10 <alias> '<tmux>' '-C' 'attach-session' '-t' '=<session>'`. The `=` asks
tmux for that exact session, never one whose name it prefixes. Every word is single-quoted by
`sh_quote`, and a word holding a quote, backslash, `!` or control character is refused, because ssh
hands the line to the account's login shell and fish or csh read those differently from `sh`. Only
a plain alias is accepted, so `ssh` resolves the host, user, port and keys from the config; Tervin
adds no `-A`, and the child's environment is cleared to what ssh needs, so `SendEnv` sends nothing
of Tervin's. Killing that `ssh` ends the stream the way a detach does, and the session on the host
is untouched (spec 045).

The stream is a host's, so what is held of it is bounded: `LINE_LIMIT`, `REPLY_LIMIT` and `STDERR_LIMIT`,
each with the reason for its number. Past one of the first two the reader stops the client, fails every
waiting command with that reason and reports the connection's end once (#934). A replay asks for
`REPLAY_ROWS` of history, the most a pane here can keep, so a full one fits.

`tervin-app/src/remote.rs` launches a Task on such a host (spec 045). The supervisor there is the
host's own `tmux`, not a Tervin daemon, which would need a build for the host's platform. A launch
is one `ssh <alias> 'sh' '-s'` through `tmux_control::host_command`, so the login shell on the host
reads two fixed words and POSIX `sh` reads everything else from standard input: a script that checks
`git`, `tmux` and the agent's CLI with `command -v`, and the CLI in `~/.local/bin` too (`LOCAL_BIN`), checks the pinned commit with `git cat-file -e`,
cuts a worktree under the repository's `.git/tervin-worktrees/`, writes the prompt into that
worktree's git directory, and starts the CLI in a detached session with `remain-on-exit on`, so an
exit status is tmux's record. The preview composes that script byte for byte and the launch sends
it unchanged; the script answers with one `tervin: ` line, so "not installed" is only said when the
check ran, and a connection that ended says "could not check". Tervin never pushes for the person.
The Task records the alias and the remote fields through `set_task_remote`, its local worktree stays
empty, and one Ledger Run marked "not gated by Tervin" with gate `Observed` records the launch.

A launch is a claim, a send and a finish, and Tervin can die between any two. So a `kv` row,
`remote.sending:<thread>`, is written before the claim and goes once the launch is finished or its
claim released. `remote::settle_cut_short` reads those rows at startup and at each launch preview,
under a hold no live launch has, as `arena::settle_abandoned` does. A launch names its branch and
host on the board (`begin_host_launch`) before it sends anything, and each of its writes is made only
while its own claim holds. So where the board does not name that launch's session, nothing was sent
and the claim is released. Where it does, an agent may be running there: the claim stays, and a Task
nobody has moved since goes to In progress, its transition and its card saying that Tervin could not
confirm that the agent started. No host is contacted, and the claim is never released on a guess.

A session's name ends in its launch's Thread id, so a run is the claim's only where the two agree.
While a Task is launched again the board names the earlier run for a moment under the new claim, and
Resume and Fetch refuse that run (#863).

What this process heard of a run is not enough to act on, since another Tervin can have resumed it
since (#884). Resume and Fetch take `hold_task_alone`: another Tervin is refused the Task as by any
hold, and until they are done so are this window's verdict, launch and delete of it, in words and
without waiting. Under it the host is asked again. Fetch goes on only where tmux calls every pane of
the session dead or has no such session. Resume's script has tmux ask and start in one: `if-shell -F`
tests that every pane of the session is dead and opens the agent's window in the same command, so no
other client comes between and two scripts, however late one is, start one agent. A session that is
gone is made again, and tmux gives its name once. Where tmux does not say, nothing starts. The agent's
own `sh` enters the worktree before it starts the CLI, since tmux falls back to the home directory.
A resume that started writes `last_seen_at`, and a report of an end from before that write is no longer
drawn or acted on (`RemoteRun::seen_since`). A Reconnect's writes carry the run they are about and are
refused where the board names another, or saw this one since (`set_task_last_seen`, `end_host_run`).

A host can also be reached and never answer, because the program on it hangs. So each wait here has a
limit, `HOST_LIMIT` for a question or a script and `FETCH_LIMIT` for the fetch, and past it Tervin ends
its own `ssh` and lets the Task go. The answer says Tervin stopped waiting and nothing about the run: a
question is one the host did not answer, and a launch or resume whose whole script was sent may have
started. `ssh -G` and `ssh-keygen` ask this machine and have no limit.

Nothing contacts that host again until the person presses Reconnect on the card, one press for one
host. `remote::reconnect` compares the host key `ssh -G` and `ssh-keygen -F` find now with the one
recorded at launch and refuses a different one before anything is sent, checks the worktree with
`test -d` (a missing one is named and never recreated), then attaches the session through
`TmuxCc` with `Attach.via`. "Live" is said only when `list-panes` on that connection shows the pane
alive; a dead pane is "ended with status N, as tmux recorded it", or that tmux recorded neither a status nor a signal, and moves the Task to In review; a
session tmux does not list is "no longer on the host; no exit was observed". What was heard lives
in this process only, so a relaunched window draws reach from `last_seen_at` and nothing else.
`TmuxCc::set_replay` makes an opened pane paint tmux's whole history, a gap line where
`history_size` reached `history-limit`, and a marker where the replay ends and live bytes begin.
Those bytes go to the pane's `ByteSink` only; a pane of a tmux on a host has no `BlockBuilder`. When the
stream ends, `CcEvent::Ended` carries this machine's time of the last byte received, which becomes
the Task's `last_seen_at` if the run was heard live.

Fetch branch is offered only once this process heard the run end or its session missing.
`remote::fetch` runs `GitService::fetch_from_host`, a `git fetch ssh://<alias><worktree>` of the
Task's one branch with git's environment cleared to the six names `ssh` needs, and adds the
fetched commit as a local worktree, so Review reads it like any other change set. After an approve
lands the merge, `remote::remove_after_merge` leaves the worktree while any pane of the session
is alive, and names any uncommitted or ignored file `git status --porcelain --ignored` lists; a
clean one goes with `git worktree remove`, never `--force`. Reconnect, fetch, resume and removal
each compare the host key with the one recorded at launch before they connect, and a launch
that cannot read one is refused.

What a run does while no one is attached is the person's choice per alias, a `kv` row
`remote.disconnect:<alias>` that `prepare_launch` reads into the draft (the window's draft never
carries it). "Wait" is the absence of a row and sets nothing on the host. "Pause the run" adds a
`client-detached` and a `client-attached` hook to the session the launch creates, so they go with
it; the first stops the pane's process group with SIGSTOP once `session_attached` is 0, the second
sends SIGCONT. The pane's own `sh` is left out of both, because tmux continues a pane process it
sees stop, which is why the agent runs as that `sh`'s child rather than through `exec`. The
standing deny-only policy is drawn as an absence and refused if sent.

A launch also keeps which runtime and CLI it ran, a `kv` row `remote.launched:<task>`, so a
Reconnect that hears the run ended or gone can offer "Resume on `<alias>`" from the runtime's
declared `resume`: working where it is `Supported` and Tervin knows that CLI's own words
(`claude --continue`, `codex resume --last`), and otherwise the capability's note with no
control. `remote::resume` opens a new window in the run's session, or the session again where tmux
no longer lists it, in the same worktree, records one Run observed and not gated, and the card
says only "started `<cli> --continue` on `<alias>`": Tervin held none of the conversation and
does not say what the CLI resumed. A session made again gets this host's pause hooks.

**An agent moves to a host as a Task does, and never runs in both places** (spec 063, #1035).
`tervin-app/src/remote/moving.rs` holds it: a sheet the window hands back whole and the host composes again, one file
a moved Thread under `data_dir()/moves/`, and the steps. The record is a file and not a column because `holds.rs`,
which every start, resume, fork, prune and removal asks, has places with no store; a record that cannot be read
refuses. The agent is stopped and seen gone before anything is sent. `remote/moving/pack.rs` copies each file first
and takes its digest from the copy, then reads the originals again; `git-service/src/carry.rs` says what git has to
name, and refuses what cannot go whole, such as a submodule with changes. Until the last step nothing on the host can
start it, so any failure is taken back. The last step is one `mkdir <folder>/started`: a name exists once, so either
the start made it or a later Reconnect did, and a Reconnect that made it is an answer no start can come after. A lost
answer therefore starts neither side. A crash is read the same way: a record still `leaving` is taken back at the
next start of Tervin, one `starting` never is. The Task then is what a launch on a host makes it, with a Thread and a
branch of its own there, so Reconnect, Fetch and the verdict are 045's.

`tervin-app/src/remote/shell.rs` keeps a plain shell on such a host (spec 057, slice 1), on the same
script, handshake, host-key check and attach as a Task there. Open makes one tmux session and nothing
else, from a sheet the window hands back whole: `open` composes it again and refuses where any part
differs, so what was read is what is sent. The `kv` row `remote.shell:<session>` is written before the
script goes, one press at a time per shell (`Busy`), and is taken back only where the host said that nothing was made, because a Tervin that dies in between has
to leave the name of what it may have made. A row holds the times and host keys and no output.
A host's listing draws at most 100 windows or panes, a Task's included, and a script's answer is read
to 1 MiB. Its connection sets `Attach::own`: `OWN_CONNECTION` goes ahead of the person's config, where ssh takes the
first value it reads, so nothing is forwarded, and it shares no control socket, since a shared
connection keeps the forwarding it was opened with. That connection ends when its last pane closes, and the
shell does not. Nothing connects on a timer. `ended` is a word only tmux may say: a stream that stops
gives "Not connected to `<alias>`", and a session tmux does not list is "no longer on" it. A reconnected pane is
resized one row short and back on its first resize, because a program draws again only when its size
changes and the prompt would otherwise stay above the replay's marker. A typed `exit` looks like a lost
connection until Reconnect asks, because tmux ends the stream without saying why.

`tervin-app/src/remote/read.rs` reads that shell's folder on its host (spec 057, slice 2): a folder, a file, Git
status, one file's diff, text, file names. Seven scripts in that one file are all there is. What is not constant is an
assignment above the script of one quoted word, so a name with a quote or a line break in it is only ever a name.
The window names a session and never a host, and `read` refuses unless the sheet composed now is the one agreed to
since Tervin started, by the name of that yes, which each read sends: another window that agrees to another machine
does not move the rows this one shows. The answer lies between two lines with a random mark made for that read: without the second,
and short of the limit, the connection was lost and none of it is shown. The limits are Tervin's, because a host may
say anything for ever. `git diff` writes the index whatever `GIT_OPTIONAL_LOCKS` says, hence
`diff.autoRefreshIndex=false`, and a longer `diff.submodule` starts a second `git diff` without the options that keep
programs off, hence `--submodule=short`. A path from there is relative to that folder and is never joined to `project_root`.

`tervin-app/src/remote/line.rs` is the only way Tervin runs a line in that shell (spec 057, slice 4), for a tool's
submit (`tervin-app/src/ctl/kept.rs`) and for one step the person ran. `place` finds out where the shell is: tmux
says what is in front, the shell's process and its folder, and the seventh script says whether that process has the terminal
and what the `.tervin/policy.yaml` files from that folder upwards hold. `send` calls `place` again after the yes and types
only where the two are equal, through the write tmux itself makes conditional on the cursor, the shell's process and its
folder. A cursor can be put back, so `TmuxCc::written` counts what this window wrote to the pane, and a client that
attached and left shows in the time tmux keeps of it. A second look is
cheaper than keeping the first one true, and it is why an approval costs a second connection.
FR-010 is in the engine and not here: `ActionContext::elsewhere` is a machine that is not `local`, the empty
name of an unknown one included, and it takes away every way to a yes but a person's, once. A control verb is left out unless it is a Return: it acts on this window, and
`read-screen` has no way to put a question to the person. So a caller that
forgets to ask is still asked about. `ActionContext::there` carries the deny and ask rules read there; they are met again at the approval, and are told
as "Rule 2 of the `.tervin/policy.yaml` in that folder", because an audit row and a tool's answer are both places
where that machine's text may not go. One step and not a sequence: the next step would wait on a Block, and no
hook there makes one.

`tervin-app/src/remote/board.rs` is the Board of that shell's folder (spec 057, slice 3). Its Tasks are rows of the same
board, and the column that names a project holds `host:` and a SHA-256 of the alias and the folder. That is not a path, so every
command that compares it with the open project refuses such a Task as it stood. The seven commands here take a kept shell's
session and look the alias and folder up; none takes either from the window. The commit a run starts from is `read.rs`'s
status answer, asked on the press of Launch and held in this process under a ticket for that press, so another window's press moves nothing, and the launch itself is `remote.rs`'s, over the shell's kind of
connection. The Run stores `HEAD` and the commit, because the branch's name is text read there.

A session attached from Connections is followed (`Attach::follow`, #967): this Mac's, one started here with
`Attach::create_in`, or one `tervin-app/src/remote/sessions.rs` listed on a host. tmux is the authority on how it
stands. Each line that may have changed it makes `tmux_cc/follow.rs` ask again, one question at a time, and what
differs goes to the window whole as `CcEvent::Arranged`, so a late or repeated event does no harm.
`session-manager/src/tmux_layout.rs` reads and writes tmux's layout string. The window reports only the grid each pane is
drawn at, through the ordinary resize; when every pane of a tmux window has one, `Follow::settle` states the window's size and the exact
layout, so a divider dragged here is a resize there. **What Tervin told tmux is not reported back to the window**,
or the two would answer each other for ever over a rounded cell. Where another client holds the window at its own
size, only the size is stated. In control mode a stated size caps the window for every client, whatever `window-size` says, so
`Follow::share` sets tmux's `ignore-size` on Tervin's own client while a terminal shows the session (#1005): that terminal keeps
its size, `CcWindow::held` carries it, and `ui/src/terminal/heldgrid.ts` draws each pane at tmux's grid while the pane goes on
telling the grid it has room for. The flag must go where the only other clients are in other sessions, because tmux then
counts nobody for this one; a terminal that joins at that moment is shrunk until tmux has told Tervin of it. The flag is the client's and not a
window's, so a terminal that shows one linked window of the session decides for all of them. Another control client is not given way to; both windows say they share. The tabs stand in tmux's order among the places
they hold in the strip; tmux tells nobody of a swap, so a subscription to the list of windows asks for it. In the window `ui/src/lib/tmuxtabs.ts` draws the session and puts New tab, split,
zoom, swap, close, moving a tab and moving a pane to another tab in front of the store's own actions, as `tmux_cc_run`. Only the kill acts end a process, the one for a tab ends the panes it was asked about and not one that came since, and
only the close question's answer sends them: `pty_close`, which an unmounted pane sends, hides the pane on that
connection and kills nothing. A Task's run and a kept shell are not followed and keep what is described above.

**A followed pane on this machine records its commands** (`tmux_cc/cards.rs`, #991). A tab or split pressed for in Tervin is
started with the shell hook and a secret of its own: tmux is told the path of the secret's file with `-e`, for that one shell,
because its message log keeps every command it is sent and every other shell inherits the session's environment. A shell
tmux already had is offered the line of `far_shell.rs` and nothing else. The recordings are in `AppState::tmux_panes`, **beside
`panes` and not in it**: what writes into a pane, runs a step or a trigger, or answers `ctl` looks in `panes`, and a tmux
pane that another client can type into must go on not being found there. What a pane is painted with is never read for marks.
What reads a shell's marks outlives the connection, in memory, so attaching again records on, an old mark cannot count twice,
and a gap in the count puts a note on the next Block. A Block open when its pane goes closes with no status and no duration.
A respawned pane keeps tmux's name for it and holds another shell, so a pane is its name and its process. `new-session` cannot
be given the secret without giving it to every later shell, so the first pane of a session started here waits, as a small
script, for a private file that says which shell to become; nothing is ended to make room for it. The line for a shell tmux
already had goes through `ControlMode::command_if_with`: tmux types it only if the pane, its cursor and who is attached are as
they were when the line was let through.

`tervin-app/src/tmux_cc.rs` exists so that boundary could stay where it is. `session-manager` speaks
the protocol and knows nothing about panes or tabs; `tmux_cc` owns the live connections and the maps
between tmux's names and Tervin's, minting a `PaneId` per tmux pane at attach.
`AppState::pane_write`/`pane_resize`/`pane_close` ask this host *before* the PTY registry, which
lets a control-mode pane share the ordinary `pty_write` door, and the router lives in `AppState`
because neither registry may know the other exists. When the stream ends, the panes are told control
mode ended and nothing more, the `pane://supervisor-lost` pattern, because no process was observed
exiting.

**A write to tmux is queued, as a write to a PTY is** (#998). Every pane's input passes through locks they
share, on the window's main thread, so a client that stopped reading would stop them all.
`ControlMode` keeps commands and the replies they expect in one queue behind one lock, and one thread writes them, a batch
at a time. Commands sent as one are queued whole or refused whole. Input past the bound is refused, and so is all input
after it until what waits has gone, since a Return after a refused paste would run half a line. Sizes, questions and a
detach have a bound of their own. A command whose time runs out while it still waits is taken back, so a window whose
closing was reported as failed is not closed later. A detach nobody answers stops the client.

**A line read without being shown is typed past tmux's message log** (`tmux_cc/unlogged.rs`, #1046), which keeps every `send-keys`.
Each write to a pane of this Mac's tmux opens the pane's terminal, reads its settings and closes it: kept open, it would keep tmux from
seeing the pane end. Where that says a password is read, the bytes go to a `tmux load-buffer - ; paste-buffer` of their own on standard
input, from one thread per pane that lives while something waits. It first asks the control connection a question, whose answer
comes after all that was typed there, and until it is done all typing in that pane goes behind it, so the order holds at both changes.
A paste goes past copy mode, which a tab here does not draw, and into each synchronized pane. A failure drops what waits behind it, is
said as `CcEvent::NotTyped`, and never falls back to `send-keys`.

### A saved connection is stored, and a row this version cannot read survives the write

`Connections::discover` re-reads `~/.ssh/config`, `/etc/shells` and tmux on every call, which is
right for a list of what exists on the machine and useless for a list of what the user chose to
keep. So `tervin-app/src/connection_profiles.rs` puts a named connection in the workspace database's
key-value table rather than in a fourth config file to find, migrate and explain. What is stored is
an id, a label, a kind and a directory: no host, user, port or credential, because `ssh` re-reads
the same config and a copy taken at save time diverges the moment a `Match` block applies. The
launch spec is resolved on read, so the row previews the command the current config produces.

**The stored value is parsed one element at a time, and a row that fails is carried through the next
write untouched.** That is "do not drop what you cannot classify" applied to storage: the row is
kept, and `SavedConnections::unreadable` carries one sentence per row that did not parse, rendered
verbatim.

### Copying files is a line the person runs

`session-manager/src/copy.rs` composes one `scp` command (#1012) and `tervin-app/src/hosts.rs` hands it to the window.
Neither runs it: the press opens a new pane with the line waiting, offered as a saved layout's command is, and the Return
is the person's, so `scp`'s questions and progress are where they are and a restart never copies again. It asks for the
SFTP protocol by name, because under the old one a remote path is a line for the host's shell. A path it fetches is still
a pattern to `scp`, so `a[1].txt` is escaped. `scp` cannot refuse a name
that is taken, so a file from a host goes into a folder of its own that the same line makes first, and `mv -n` gives that folder
the name asked for once the file is there. There is no `-r` on that way: names that differ only in capitals would become one file here.

`session-manager/src/copy_folder.rs` brings a whole folder (#1026). It reads the names on a press, with one fixed `find` line
whose folder comes in on standard input, and makes each of them, empty, in a hidden folder on the disk they will go to: that disk
knows which names it calls one, and a table of its rules here would be a second answer. The line is then `sftp -b` with a `get`
for each name and not `scp -r`, which reads the folder again: a name added in between could replace another, and what
arrived would still be the very names that were read. It arrives under a name of its own and `mv -n` gives it the one asked for, because
`get` writes over a file that is there. The list is bytes, not text, because `sftp` splits words at bytes that are
inside a letter.

`session-manager/src/tailscale.rs` lists the machines on a tailnet from one read, `tailscale status --json`, on a press, and reads this Mac's own name from the same answer for the phone's page. A
name from another machine becomes an argument of `ssh`, so one that is not plainly a host name or an address is counted and
not offered. Signed out, stopped and not installed are each a sentence and never an empty list.

`mosh` is another road to the same machine, so `tervin-core/src/mosh.rs` reads its command line once for the two crates
that ask: `block-engine`, which machine the pane is on, and `rules-engine`, what runs there. An option it does not know
leaves a machine without a name and a line Tervin says it did not read. No set-up line is offered over `mosh`: it draws a
screen of its own and passes no mark on, so no answer could arrive.

## The project's `.tervin/` is somebody else's text

The three files above are ones the user wrote on their own machine. `.tervin/` is committed to the
repository, which is the point of it, so it arrives with `git clone` from whoever wrote it, and
every file in it is a command line. The boundary is drawn around the directory rather than around
any one surface that reads it.

**Discovery cannot run or write anything, structurally rather than carefully.**
`block-engine/src/workspace_dir.rs` walks `.tervin/{workflows/*.yaml, notebooks/*.md, commands.toml,
layouts/*.json}` from a root passed in and returns plain values; `workflow.rs` parses Warp's
published format field for field, plus Tervin's own `steps:` for the multi-step case Warp's format
cannot express, and `choices:` or `choices_command:` on an argument, of which it runs neither; `notebook.rs` parses a markdown document in which a fence is a cell only when its
info string carries the token `tervin`, because a repository's markdown is full of fences that are
examples. None of the three has a write path or a process route, and
`no_route_here_writes_or_runs_anything` scans the shipped half of all three and fails the build if
one appears. The scan is a tripwire rather than a capability boundary, because it matches
spellings; its positive half is the stronger one: every open in `workspace_dir.rs` goes through
`open_read_only`, whose flags are fixed read-only and non-blocking, and an opening call or a flag
set anywhere else in the shipped file fails the test (spec 051, T039).

`.tervin/sidecars.toml`, `Member::Sidecars` (spec 041), is read by `block-engine/src/sidecar_file.rs`
into rows of `name`, `command`, `args`, `cwd` and `restart`, inside the listing and the shared digest
like `triggers.toml`, so consent to `.tervin/` is consent to each sidecar's whole command line and a
pull that changes a byte makes it stale. The file is unusable whole when a row is: a repeated name, a
`cwd` that is not lexically inside the project, an unknown `restart`, or a control or direction
character in a name, program or argument. The route scan reads `sidecar_file.rs` too; starting one is
`tervin-app`'s.

**An extension is the same kind of text, installed for the person** (spec 058, #952, #954, #955). A folder with
an `extension.toml` carries terminal palettes, workflows, saved commands and at most one program.
`block-engine/src/extension.rs` reads one whole, through `workspace_dir.rs`'s opener and parsers, and
is in the route scan above; it refuses a link, a special file, a key it does not know and an ask
outside its closed list, and its digest covers each file's path, length, executable bit and bytes. `tervin-app/src/extensions.rs`
installs: it reads the picked folder, compares the digest with the one the person was shown, writes
the bytes it hashed under Tervin's data directory, reads that copy back, records the consent under
`extension.consent:<id>`, a key `settings_set` refuses, and only then gives the copy its place at
`extensions/<id>/`. A folder there with no such record is somebody's own: listed, never used, replaced
or deleted. Every
later read hashes again, and a copy whose digest is not the recorded one is listed and not used.
`tervin-app/src/extension_git.rs` reads one from a Git address and hands that installer the files in memory:
`preview_guard.rs`'s lookup decides which addresses are public, the person's `git` is pinned to them
and fetches one commit into a bare repository, and `ls-tree` and `cat-file` print it, so there is no
checkout for a repository's own files to act in. The address and commit are kept under
`extension.origin:<id>`, beside the digest they are about, with the branch or tag that was typed and
GitHub's number for the repository, or the folder.
`extensions.rs`'s `check` takes such a source and reads it again on a press (#958), and any sheet over a copy
that is in use carries what `tervin-app/src/extension_update.rs` says differs: asks, command, publisher and
files, through the same scrubbed `git` and `git-service`'s parser. A sheet sends back which install
it was compared with, its digest and when it was agreed to, and one over any other is refused. What it
replaces is written again, out of the bytes that were agreed to, to a folder that only the record under
`extension.previous:<id>` names, and going back is an install of that folder through the same installer.
Nothing on that path is given a project's directory, so a clone cannot install, answer for or
configure one. What one adds is addressed as `extension:<id>/…`, which is how every list names its
source; a workflow's steps take the one route `steprunner.ts` has. The AppleScript `run workflow`
reads the project's directory only.

`.tervin/routing.toml`, `Member::Routing` (spec 002), is read by `block-engine/src/routing_file.rs`
into rules of `id`, `keywords`, `categories`, `agent` and `enabled` and nothing else, inside the
listing and the shared digest, so a rule decides only under consent to these bytes. `agent` is a
runtime id, so a repository can pick which of the person's own profiles runs and never a binary, an
environment or a permission mode; a rule naming a profile id selects nothing and is skipped with a
warning. Another key, two rules with one id, or a word that is not plain (`routing_file::plain`,
the one test `agents.toml`'s rules use too) makes the file unusable whole. A consented file's rules
route ahead of the person's in the launch window; the preview keeps the digest it read them under,
and the launch reads the answer and then the directory again immediately before the agent starts,
refusing with `stale_preview` when either moved. The route scan reads `routing_file.rs` too.

`tervin-app/src/sidecar.rs` is the only place a declared sidecar becomes a process, on a person's
press in Settings and only when consent is `Given` for the digest the declaration was read at,
external control is on, and Tervin Rules allowed its command line as `sidecar “<name>”` (a hold is
put on the approval sheet, once only). Files inside the project that the command line names are
hashed and shown, and Start carries the hashes back, so a press starts the bytes it was about. While
it runs the same checks are read again every two seconds against what it was started for; a change
stops it and says which. It runs in a process group of its own with a fresh 32-byte nonce in
`TERVIN_SIDECAR_TOKEN`, keeps 64 KiB of what it prints, restarts on failure from 1 s doubling to
60 s, stops after five failures in ten minutes, and seals one Run per run as `Actor::Sidecar`. A
restart asks Rules with `preview` and holds nothing. Project close and quit end every group. A `finding`
it contributes is the one kind kept past its exit: a row in the board's `findings`, written under the
lock that retires the nonce, on the hunk its line is on in the Task's changes as Tervin reads them then.

**A catalogue is a list, a pinned key and records of its own** (spec 058, #957). `tervin-app/src/extension_catalogue.rs`
takes two files from `extension_git.rs`, has `/usr/bin/ssh-keygen` check one against the other, compares the
fingerprint it prints with the pinned one, and only then parses. The signed text is kept under
`extension.catalogue:<address>`, and a later read replaces the record it was compared with or none (`kv_swap`), because two Tervins can share the
database. An entry's `sha256` is `extension::read`'s digest, the one consent is to, so
nothing new is hashed. Every revocation of a list, installed or not, is copied to `extension.revoked:<digest>`, which every reader of an
installed copy asks beside the consent: what is off depends on neither the catalogue nor the extension still being there.
Turning one on again records the consent anew, which ends any start made under the old one. The person's own switch
(#953) is `extension.off:<id>`, asked in the same two places, `extensions.rs`'s `copy` and `extension_program.rs`'s `listing`,
and records the consent anew both ways.

**An extension's program is a sidecar with another owner** (spec 058, #955). `sidecar.rs` runs both, and
`Owner` is what differs: a program's runs are in `AppState::programs`, which no project change
touches, and it is declared by the installed copy, started in `/` with a short environment, never
restarted, and sealed as `Actor::Extension`. `tervin-app/src/extension_program.rs` holds what is an
extension's own, and first of all `operation`, the whole list of what one can call. `ctl.rs` hands it
each line before a verb is parsed, so a verb added to `tervin ctl` is out of an extension's reach until
somebody writes it there, and a line from a program's process tree without its token is refused there
too rather than judged as any other caller's. A call is checked for its process, the contract its
connection agreed, the manifest's ask and the person's switch, which is read again under the lock the
call acts in, and both audit rows are written before it acts.

**A program is confined by the one function that can start it so** (#964). `tervin-app/src/confine.rs` is the only
place that names `sandbox-exec`, with `extension.sb` compiled in, and its `command` gives no process until `check`
has seen the profile hold on this Mac in this launch. `extension_program::command` goes to it for every program whose
manifest does not say `unconfined`, so a failed check is a program that does not start and never one that starts
without the profile. A program's private folder is made under the lock of the spawn, so a Remove finds it or prevents it.

**What a program puts on a pane or a Task is sent, not polled** (#956). `Sidecars::publish` sends the whole
list on `sidecar://contributions`, and for extensions their badges alone on `extension://contributions`, after
each change and never the same list twice. Each has a number, and a window keeps the highest, because two
sends can arrive the other way round; a window's own read is numbered with them.
`AppState::end_pane`, `forget_pane` and `task_delete` take what was on a target
with it, under the lock a contribution is written in. `ui/src/lib/contributions.ts` sorts both by target, and
`ui/src/components/Contributed.tsx` reads one target each, so a change draws a badge again and no terminal.

`tervin-app/src/extension_cli.rs` is `tervin extension new|check|pack` (#959), which needs no running
Tervin. `check` reads a folder with `extension::read`, as the install sheet does, so both refuse in one
sentence; `new` writes one of the two folders of `examples/extensions/` under another id, so the
template is what the tests install and start; `pack` writes the files the digest covers as an
uncompressed ustar archive, which nothing in Tervin reads yet. `docs/EXTENSION-API.md` is the contract,
and `extension_program.rs`'s tests compare it with `OPERATIONS`, the refusal words, the asks, the
manifest's keys and every bound, both ways. An install keeps its folder under `extension.folder:<id>`
beside the digest agreed to, so the record holds only while those are the files in use.

`tervin-app/src/extension_listing.rs` is `tervin extension catalogue` (#961), the check of a catalogue's own repository, of which
`catalogue/` is the first. Entries are one file each and `index.json` is written from them, so what people read is always a list whose
signature holds. The signed list is also the only record: `waiting` and `given`, two fields the reader ignores, hold when a version
was first named and whose an id is, by GitHub's numbers for the account and the repository. So neither a pull request nor a commit's date can move them. Fetching, the digest, the
manifest and the list's shape are the reader's own functions, and what is written goes through the reader's `parse` first.

`.tervin/Dockerfile` is a sixth kind of thing the directory can hold, `Member::Dockerfile`, and
the one member the walk does not list. `workspace_dir::dockerfile` reads it under the same link
and size checks as every other member and returns its bytes' SHA-256 and nothing else: no
instruction is parsed, and the same guard is why nothing here can build it. It stays out of the
listing so the listing's digest, which a workflow consent is recorded against, does not move
when an image is proposed. Consent to an image is its own answer against the file's own digest.
`a_dockerfile_in_the_workspace_directory_is_read_with_its_digest_and_never_run` holds both.

Bounds exist because the input is somebody else's: 512 members, 256 KiB per member checked from the
directory entry so an enormous file is *named* without being read, and four levels of nesting.
Hitting one sets `truncated` rather than presenting a partial listing as complete, and directory
symlinks are not followed, because a cloned repository can link to `/`. The YAML parser underneath
is `serde_norway`, whose transitive `unsafe-libyaml-norway` means the code reading a cloned
repository's files is not memory-safe Rust; that is written beside the dependency in `Cargo.toml`.

**Consent is recorded over a digest, not as a flag.** `Workspace::digest` is a SHA-256 over each
member's name and its own bytes, or for a file that could not be used the sentence saying why, every
field length-prefixed so a file named `ab` beside one named `c` cannot feed the hasher what `a`
beside `bc` does. It is computed inside the same read that produced the listing, so the fingerprint
is of the bytes the user was shown, and it covers file *contents* rather than parsed documents,
because a notebook's fenced commands and a layout's panes are not parsed at that stage. The states
are `unasked`, `given` and `stale`, with deliberately no `declined`: withdrawal deletes the row,
because "never asked" and "taken back" have to lead to the same place. An unreadable record reads as
`unasked`, which errs toward asking twice, and a `git pull` that rewrites a workflow reads as
`stale`. Beside the answer the database keeps a revision, which its own triggers move each time an
answer is written or taken back, whichever Tervin does it, and which never goes down. A listing
carries the revision read in the same statement as its answer, and a grant is written only where that
is still the current one, so an answer given or taken back in another window or another Tervin since
is the later one, and the grant is refused, also where both happened and nothing is stored again
(#493). A withdrawal compares nothing and always moves it, so it is never refused as stale. An
older Tervin on the same database moves the revision where an answer was stored, and does not check
it. An answer
names the project it
was listed for: a withdrawal goes there whichever is open, and a grant is refused once another
project is open.

**The gate is on submission, not on reading.** `workflow_plan` and `notebook_plan`, the routes that turn
a committed file into the exact lines a run would submit, and `workspace_layout_read`, the route that
hands a committed layout to the window, refuse with `workspace_not_enabled` until
consent is on record for the directory *as it is now*. `notebook_open` and both export commands are
ungated: consent gates a committed command line reaching a prompt, and reading a document is not
that.

**A path from the UI is matched, never joined.** `workflow_plan`'s `path` is compared against what
discovery found rather than resolved against the filesystem, so `../../../etc/passwd`, a notebook
and a workflow that did not parse are all `no_such_workflow` rather than traversals to catch.
`notebook_save` is the one write route and the one path that cannot be matched against a listing, so
it is checked component by component. What none of this is: containment of a webview that can call
`pty_write` anyway. What it removes is a path where a cloned directory's contents reach a shell with
nobody having read them.

**A notebook's output is never in the notebook.** The file is committed, and output routinely carries a
token, an internal hostname and somebody's home directory. A run is recorded as a `tervin-run` fence
holding a Block id, a time, an exit code, a status and the command, and the output resolves through
the Blocks store, which keeps a Block for as long as this machine's database exists. The retention
window (`history_set_retention`) prunes agent transcripts, saved pane output and the audit log and never a Block,
for the reason `Store::prune_events` gives: a command and its output are small and are what people
search for years later. So the store grows with every command, by policy. A reference the store
cannot resolve is reported as unresolved and never as "aged out": no window ages a Block, and what
does leave one unresolved, a run recorded on another machine arriving with somebody else's commit or
a database that was replaced, cannot be told apart from here. Export is where
output may be written into a document, and the sentence saying so goes *in the exported file*,
because the file outlives the window.
`block_export` is the other route to a file: one command and its output, from a card's menu, composed
by the host from the Block's id.

**A Thread leaves as Markdown through one renderer** (#987). `thread_export` in `tervin-app/src/thread_export.rs`
takes a Thread's id and, for Save, the file the person chose, and never the contents, so a file holds what Tervin
recorded. The text opens with what it leaves out. Recorded text goes inside fences and code spans, with hidden characters
written as `<U+XXXX>`, so none of it can read as another speaker. Copy and a conversation attached with `@`
use the same route with no file.

Two consequences elsewhere. `.tervin/` is invisible to the file index by construction, since
`file-index` builds its walker with `.hidden(true)`, so the palette's workflow and notebook rows
read the discovery listing rather than search results. And a layout there is JSON rather than TOML,
because a launch configuration *is* a `SessionSnapshot` and re-encoding it would need a second Rust
implementation of the pane tree; Rust reads only the identifying header, so `block-engine` never
acquires an opinion about what a pane is.

**A committed layout opens through a review, and only what the review drew** (spec 051, T039 and
T041). `workspace_layout_read` is gated like `workflow_plan`, matches its path against the listing,
and returns the bytes discovery hashed into the digest consent was given over, read through one
handle reached from the project root with no link followed; it never reads the file a second time.
Discovery opens that root once and refuses it if its device and inode are not the ones read a
moment before, so a directory above the project swapped for a link cannot start the walk in
another tree, and once the file is open the same names are walked again from the root and must
reach the directory it came from, so one moved out of the project in between is not read from
(#252). That second walk is a sample, not a watch: a directory moved out and back between the
two is not seen.
`workspace_layout_dirs` answers where each relative directory leads on disk, resolved inside the
repository or refused as missing, not a directory, outside (naming where a link led), not
relative or too long. Rust still parses no pane: the window sends strings. `fromCommitted` in
`ui/src/lib/layouts.ts` is the only reader of a committed file's panes. It refuses the file whole
past 32 pane definitions, 128 tree nodes or 16 levels, walked with a stack before anything
recurses, and for one id defined twice; it drops `program`, `args`, `env`, `profileId`, `remote`
and `backendId` whatever their values and names each, by a table typed over `SavedPane`'s keys so
a new field does not compile unclassified; it refuses a command holding a control character, a
bidirectional formatting character, a line or paragraph separator or a lone surrogate; it drops a
pane's `content` too, so a pane that showed a file opens as a terminal and the review says so; and it
opens a directory only where the host resolved it, else at the root, said. Its configuration
carries no project root and only absolute directories, so the window's project at Open cannot
move one. The review draws every text from the file or the host through `visibleRuns`, with every
control, format, separator, non-ASCII space, unassigned and default-ignorable code point (and
U+2800 and U+FFFC, which draw blank) as a visible `U+XXXX`, each in an isolate of its own, every
space of a command or directory kept, and the code points of any command or directory outside
printable ASCII listed in order. Open asks both routes again and opens only when nothing it
compares has changed and the window is still in the project it was drawn in. **What it promises
about a directory stops at that check**: `pty_spawn` changes directory by path, so a link swapped in
afterwards is followed and a directory removed afterwards starts the shell in `$HOME`; closing that
needs the spawn to consume a host-held handle, which is a follow-up spec of its own (SECURITY.md
says the same).

**A layout can ask before it opens, and hold several windows** (#982). A tab template is a layout with
`questions` (`text`, `folder`, `branch` or `host`), `opensIn` (`folder` or `worktree`), or both, and a tab may
carry the number of the `window` it opens in. There is no second model of a pane and no SQLite step: a layout
without the fields reads and opens as it did, also one with `{{x}}` in a command. `ui/src/lib/templates.ts` reads the
fields, all or nothing, and refuses a `choices_command`. `tervin-app/src/tab_templates.rs` decides what an answer
may be and puts it into the commands: one plain line, no leading `-` or space for a branch or a host, and one word,
single-quoted where it needs to be. An answer is a whole word or joined to plain text, as in `--branch=`: `${{x}}` would
make it a variable's name. It refuses a value with a quote or a backslash, a place inside quotes, and a command with a
backslash, a backtick, `((` or `[[`, because no one spelling of those is right in every shell. `template_fill` writes nothing;
`template_worktree_cut` is the press, makes the worktree beside the repository only where it was shown and at the commit that was
shown, and nothing removes it. Beside the repository, not under Tervin's own worktrees, because `project_root_for` does not follow a pane into those.

`openLayout` is the one door: it hands a template to the panel that asks, and other windows' tabs to `window_new`,
which holds the opening until that window takes it, once. The commands of an answered template go through
`lib/steprunner.ts`, one run for each pane (`ui/src/components/templatestart.ts`), under the argument that module has
already: every line was on screen before the press. A committed template does the same in the review above, which checks the file,
the directories and the filled commands again at Open, watches the project until the panes open, and runs nothing where a
directory leads to another place in the new worktree than the one that was drawn. A layout with no question still only offers its commands,
and a pane on another machine, or a command with a character
the review draws as an escape, keeps that offer in a template too.

**A Spec's own file is a fifth thing under `.tervin/`, read by a fifth module under the same
guard.** `.tervin/specs/<slug>.md` is board vocabulary (phase 3, spec section 8.2), not a
`workspace_dir::Member`: enumerating the directory is `spec_list`'s own job, with its own bounds,
because a Spec is not a workflow, a notebook, saved commands or a layout, and forcing it into that
enum would be asking the wrong question about it. What reads one file is
`block-engine/src/spec_file.rs`: frontmatter (`id`, `title`, `repos`, `execution_mode`,
`skill_profile`) over five sections, Requirements, Acceptance criteria, Open questions,
Constraints and Decisions. A heading this parser does not recognise, a checklist line under
Acceptance criteria that is not a checklist item, and frontmatter that does not parse as YAML are
all kept rather than dropped, under `ParsedSpec::raw` and `frontmatter_problem`, because a Spec
arrives from a person and a surface that silently omitted the half it did not understand would be
lying about what the file says. `no_route_here_writes_or_runs_anything` in `workspace_dir.rs`
scans this module's source too, for the reason the paragraph above gives about the other three.
An open question carries no id in the file, so its text is what it is known by, and a file holding
one text twice raises a finding that blocks approval until one is reworded (#250).

**A spec-kit feature is a sixth reader under the same guard, and it is handed text rather than a
path** (spec 001). `specs/NNN-*/` arrives with the same clone, so `block-engine/src/speckit.rs`
makes the same claim and the same test scans it: it parses a `spec.md` (the H1, the bold header
lines, stories with their Independent Test, `FR-###` and `SC-###` lines, every `[NEEDS
CLARIFICATION: ...]` marker as one question, resolved only by a `## Clarifications` bullet whose
question quotes it and quotes no longer marker it is part of) and a `tasks.md` (spec-kit 1.3.0's task line, the nearest `## Phase` heading,
the `(depends on ...)` and Convergence tails), and returns values. It opens nothing, so discovery,
the link checks and the size bound stay with the caller that composes the path, as they do for
`spec_file.rs`. A line that starts like a task line and is not one is counted apart from the rest
of `raw`, because "1 line not imported" is the number a person acts on, and a T-id written twice
is counted there too rather than imported twice. A feature is keyed by its directory name, never
its number, because two directories may share one. `crates/tervin-app/src/speckit.rs` is the caller:
it lists the features beside Tervin's own Specs, under the id `speckit:<directory>`, opening each
directory below the project by descriptor with no link followed. A feature has no board row, and
every command that writes a `.tervin/specs` Spec refuses that id. Two commands write under `specs/`,
each on a person's press: `speckit_save_ticks`, below, and `clarifications_write`.

A person may import its `tasks.md`, which files a Task for each unticked line in one transaction
and starts none. The board's step 7 is the `speckit_tasks` table that remembers which line each
came from: the feature, the T-id, the line as written and what it waits on. It is a table and not
columns on `tasks`, so it needs no entry in `UPGRADES`; the step's other tables,
`project_gates`, `task_gates` and `task_gate_runs`, hold a project's checks and what a Task's last run
of them said. The guard is in the store, under the
write lock, in the launch's claim and in every move into In progress that is not a verdict's Send
back, and it says "T014 waits on T012, T013." Only a Task that is done settles a wait. A tick in
the file settles one only where the board holds no Task for that line, because an agent ticks its
own lines and would otherwise release the next Task before a person had looked. A line edited since
it was imported keeps what its Task waited on, for the same reason. Where the file and
the board differ the panel says both and merges neither. The one write is a person's press, which
ticks a line only while it is still the line that was imported, and is refused if the file changed
under it.

A Thread launched on an imported Task carries `SPECIFY_FEATURE_DIRECTORY`, naming the feature's
directory absolutely in the checkout the agent runs in, and `SPECIFY_FEATURE_NO_PERSIST=1`, so
spec-kit's scripts resolve that feature for this Thread without writing `.specify/feature.json`,
which every Thread in the checkout would share. Absolute, because spec-kit joins a relative one to
whatever root it resolves, which a project below the repository's root or a profile's
`SPECIFY_INIT_DIR` moves. Neither is set where that directory is not a directory in the launch
checkout, for a container launch, or where the profile names the feature itself.

**An imported Task may be filed as a GitHub issue**, in `tervin-app/src/issues.rs` (spec 001
US3). It composes each issue from the Task's line in `tasks.md`: the title `[NNN] T###: text`, the line
verbatim, its phase, its story and that story's Independent Test, `Blocked by #n` for each dependency
whose issue number is known, and a `speckit:` trailer naming the line. An issue already on GitHub is a
Task's when its title opens `[NNN] T###:`, so spec-kit's own run, which keys on the T-id alone, still
skips Tervin's issues and a second feature's `T001` is not taken for the first's; where two features
share a number, the issue's trailer says which directory it is, and one issue is never two Tasks'.
Opening the sheet asks the person's `gh`, as `pull_request.rs` does, for the repository's name as
GitHub gives it now (an `origin` may name it by an old owner, which GitHub follows), its issues and
its labels, and records each issue found on the board's `task_issues` table (step 11), which is what
a card's "closed on GitHub" is drawn from; nothing moves the card for it. A recorded issue on another
repository, or retitled to name other work, is not the Task's. A repository with 10,000 issues or more
is not read in part: nothing is offered. The sheet shows every issue in full, and Create issues sends
what it showed or nothing: the host reads GitHub again, writing nothing from that read, and refuses a
draft that differs. Each `gh issue create` passes Rules as the person's own command while the same
project is open, is their Run, and is recorded only where `gh` answers with an address on the
repository shown. A label the repository lacks is left off and named, rather than created.

Launchpad (spec 013 US5) is the other way round and the same `gh`: `Issues::launchpad` lists what is
open on the one repository `origin` names, up to 50 issues and 50 pull requests, and
`Issues::take` reads one issue of the repository that was listed and files it as a Task whose body says
whose words they are, recorded on `task_issues`. It changes nothing on GitHub, and a launch's prompt
does not carry the body. An issue a Task already holds is refused, naming the Task.

**A project's checks run on a Task's work when its Thread completes**, in
`tervin-app/src/gates.rs`. A person writes them in Settings, and they are never read from the
repository, because a clone that could name its checks could run commands here. They run in order in
the Task's worktree to the first that does not pass, each on a line that passes Rules as a trigger's
command does; one that needs approval waits for a person, and one that Rules or a person refuses is
recorded as refused. A card says what Tervin saw, "exit 1", and keeps what the check printed as the
check's own words. A Task in a container is not checked, because a check would run its code outside
it. A new launch, a Send back, a prompt to its Thread or an edit of the list clears the results, so none
is drawn beside work it is not about. Quitting Tervin stops a check that is running.

**`tervin-app/src/work.rs` is where the file and the row meet, and it is the only place they
do.** The six `spec_*` commands of spec section 8.5 live there, and so do the seven `task_*`
commands and `plan_gate_approve`, rather than in `commands.rs`,
which is a second file of `#[tauri::command]`s and therefore carries a second path argument in
its own `//!` header; `every_command_here_is_named_in_the_path_argument_above` holds it the way
`the_path_audit_names_every_command_that_takes_one` holds the first. None of the six takes a path
from the webview: each names a `SpecId`, the row's stored slug decides the file, and a slug that
is not a file name is refused by `spec_file` before anything is opened, on the read routes as
well as on the write one. `spec_save` is the one write, and it is ungated for `notebook_save`'s
reason: consent gates a committed command line reaching a prompt, and saving a document is not
that.

**The rule is applied to the path beside the one in question, and the first round of that module
got it wrong three times.** Each is worth naming, because each is the same mistake in a different
place. The save checked its *destination* for a symlink and not the temporary file next to it,
whose name it derived from the slug, so a cloned repository could plant
`.tervin/specs/<slug>.tervin-tmp` pointing anywhere the user can write and a save would overwrite
the target; and because the destination check was an `if let Ok(meta)`, a path that did not exist
skipped it entirely, which is exactly the case a first save is in. The listing skipped a symlinked
*file* and followed a symlinked *directory*, so `.tervin/specs` itself being a link escaped the
confinement the slug allowlist was there to provide. And the listing declined to read an oversized
file, correctly, while the read path parsed the same file in full on selection with no size check
and no regular-file check at all.

So the checks are by path rather than by command. On the routes that read, `held_specs` opens
the resolved project root and then `.tervin` and `specs` below it by descriptor, each refusing a
link, and holds the last, so a name swapped afterwards moves a name and not the directory read
from (#245); missing is not a failure, because most repositories have no `.tervin/specs`, and
nothing is made there. The save
does not look by path and then write by path, which is what it did until spec 037's T034: a
directory checked by name can be renamed away and a link left in its place before the `mkdir` or
the rename that follows the check. It reaches `.tervin/specs` through the notebook's walk,
`tervin_directory_inside_after` in `commands.rs`, one name at a time below the held project
directory and made there if missing, and writes through `replace_beside`, which holds the
directory, asks the kernel where it is and accepts only this project's `.tervin/specs`, compared
by device and inode with the directory reached from the resolved root through `.tervin` and
`specs`, each opened refusing a link (`is_directory_below`): the kernel names a directory as it is
spelled on disk, and on a case-insensitive volume `.tervin/specs` opens a committed
`.tervin/Specs`, which a comparison of names refused. The held side of that comparison is the
`fstat` of the descriptor the writes go through and not the kernel's name for it, because a name
can reach another directory by the time it is read: a link put at one of its ancestors after the
second sample made the decoy at `.tervin/specs` match itself, while the text stayed in the held
directory outside (the third review round). It is the
fourth save of project text through that helper, beside the project file, the plan and the
notebook. `read_snapshot` is ruling R19 and is the only reader: the file opened relative to that held
directory refusing a link and without blocking, a regular-file check and `MAX_MEMBER_BYTES` on
the opened file's own `fstat`, and then exactly one read, stopped a byte past the bound so a file
that grows is refused rather than read to its end (#245). The parsed sections, the editor's text
and the digest are all derived from that read, because two reads of a file somebody is editing are
two documents. A save parses the text it wrote rather than reading the file back by path, which
followed a `.tervin/specs` swapped for a link after the write and stored another file's
frontmatter (#216). The temporary file has two defences and they are
separate so that each can be exercised: `temp_path` mints a name carrying a fresh uuid, so a
planted link is never the path a save touches and two windows never race on one name, and
`replace_beside` creates it with `O_CREAT | O_EXCL | O_NOFOLLOW` relative to the held directory,
refusing an existing name, a symlink included, whatever chose it. The second is the guarantee; the
first is a convenience, because a property of a name holds only while the name stays unguessable.
They were one function until a review measured what that cost: the exclusive create could be
deleted and the whole crate stayed green, since the only test aimed at the hole aimed at a name the
uuid means the save never touches. `replace_beside`'s test seam is handed the temporary name for
that reason, and the test plants its link there.

**A Spec is identified by its project root and its slug, never by the id in its frontmatter**,
which is ruling R16. `paths::board_db()` is one file for the whole machine, so a row found by slug
alone made two projects that each hold a `design.md` into one Spec: reviewing one gave the other
its identity and its approval, approving one promoted the other's Tasks, and saving one wrote the
other's row. `specs` therefore carries `project_root`, `tervin-work`'s `Store::specs` takes it,
and the unique key is `(project_root, slug)`. Every host operation by Spec id also compares its row's
root with the canonical host root before reading or mutating the file or review state. Question
resolution checks that the question belongs to that Spec. Specs clears its selection and pending
responses on `projectSwitches`, so an old project's result cannot populate the new view.
The scoped identity was introduced in schema version
2 with the crate's first real `UPGRADES` entry, which is also what gave its migration test a
second step to run rather than a simulated one. The frontmatter id is not the key either, and that
is the same ruling from the other side: it is the file's claim about itself, so a file a stranger
wrote would otherwise name a row in your database. It is stored as `declared_id` and reported;
two files in one project claiming one id is a fact about the repository, and the honest answer is
to say so on both rows rather than to pick a winner, because picking one hands a reviewed Spec's
state to a copy nobody has read.

**A Task carries the same column, and its Spec cannot stand in for it.** That is schema version 3
and it is the ruling extended rather than repeated, because the obvious cheaper answer does not
work: scoping a Task through `spec_id` loses exactly the two kinds of Task that have none, the one
a person files directly, which decision 25 gives a status of its own, and the one a deleted Spec
leaves behind, since that foreign key is `ON DELETE SET NULL` precisely so the work done under a
Spec survives it. A board scoped through the Spec draws neither, which is rows kept and
unreachable, and the comment on that foreign key promises the opposite. The column also makes the
key usable: the accepted default mints `<PREFIX>-<n>` from the first four letters of the
repository name, so two checkouts whose directories start alike both want `TERV-1`, and the unique
index is `(project_root, key)`. `task_row` is the one door on the command side; it answers "there
is no Task <id> on this project's board" for a row belonging to another project as well as for one
that does not exist, because both are true of this board and the difference is a fact about
somebody else's. It is the one read this module still makes outside the transaction that acts, and
it is safe there for a reason that does not generalise: `project_root` is half of what identifies
a row and nothing writes it after the insert, so there is no window for it to change in.

**The upgrade backfills a Task's project from its Spec.** The step that adds the column would
otherwise have left every existing Task blank, including the ones whose owner was already
recorded: step 2 put a real project root on every `specs` row and a Task's `spec_id` points
straight at one, so those Tasks would have vanished from their own project's listings, counts and
promotion with the answer one join away. Only a Task with no Spec is genuinely unattributable and
only those are left blank.

**A version number written by any commit anyone could have run is spent, and learning that cost
a schema version.** Step 3 was revised in place once, on the argument that version 3 had not
landed on the integration branch, so no database could carry it. `paths::board_db()` lives in the
user's data directory, which every worktree shares, so anyone who had launched the app from any
build of the branch had a file stamped 3; and `migrate` returns early on a file already stamped
current, so such a file would have run neither the revised step nor the `CREATE` batch. It would
hold no `plan_approvals` and no `tasks.plan_id`, and every task creation on it would have failed
for ever. "Never landed on the branch" is not "never ran on a machine", and on a shared data
directory the second cannot be proved. Step 3 is frozen exactly as it shipped, and step 4 repairs
both of the shapes that carry the number 3.

**That repair is also why a step can be Rust rather than SQL.** Two different files say 3 and one
of them has `tasks.plan_id` while the other does not, so the step has to read `PRAGMA table_info`
before it can know which it is looking at: SQLite has no `ADD COLUMN IF NOT EXISTS`, and a
migration must never reach for the shape that exists by catching the error from the one that does
not, because "duplicate column name" and a real failure arrive the same way. `Upgrade` is
therefore `Sql` or `Shaped`, and exactly one step is the second. Everything the repair installs is
written to be true of a file that already has it, and the digest a pre-digest `plan_approvals` row
lacks is recomputed from the cards that filing wrote rather than invented or left absent.

**What decides a new Task's status is the Spec, never the caller**, which is ruling R5 read with
decision 25. `status_for` is the one place it is answered: `ready_for_agent` under a Spec somebody
approved, `backlog` under one nobody has, and `ready_for_agent` for a Task with no Spec at all,
which is a card nobody is waiting on a review for. `TaskDraft` therefore has no `status` field and
no `key` field: a caller that could choose either could file a card straight into `in_progress`
under a Spec nobody approved, which is the thing the gate exists to stop.

**And the Spec's status is read inside the transaction that writes the cards.** `status_for`
lives in `tervin-work` rather than in the command layer for exactly that reason: a read in the
command and a write under a later lock is a window, and the direction that matters is
`spec_save` revoking an approval in it, because the cards are then filed `ready_for_agent` under
an approval that has been withdrawn, which is the same class as approving text nobody read.
`Store::file` is one `BEGIN IMMEDIATE` transaction that reads the Spec, mints the keys, writes
every card with its transition row and answers the plan's gate, so a filing that fails partway
leaves a board with none of the cards rather than with the prefix that got through. The key's
*number* is minted in there too: derived outside the write, two filings compute the same one.

**A plan is filed once however many times it is approved.** `plan_gate_approve` takes the plan's
identity from the caller, `Store::file` records it in `plan_approvals` under a primary key, and
every later approval of that plan hands back the cards the first one made with `replayed` set. A
double click therefore files a plan once, and a retry after a failure that did commit does not
file its cards a second time. The control also stops inviting a second press once it has been
used, but that is the courtesy and the recorded identity is the enforcement, because two windows
do not share one set.

**Three things have to match before a replay, and two of them were found by a review.** The
identity says which approval this is. The *Spec* says what it was filed under: the same proposal
approved under a second Spec is a different question, and handing back the first Spec's cards
answers one nobody asked while the second Spec gets none. And a SHA-256 digest of the submitted
list says what was approved under that identity, because a key that has been used for one list
must never quietly accept another: replaying the original cards for a revised plan drops the work
somebody added without a word. The identity itself is the Thread, the moment of the
`plan.proposed` event, and a digest of the list the UI is about to submit, and the third part is
what makes "a revised plan is a new plan" true rather than intended: editing the document or
skipping a different step moves neither of the first two, and `plan_save` appends no proposal
event. The UI's digest is FNV-1a and is not the check; the host's is, and a collision there is a
refusal somebody reads rather than a plan silently replayed.

**An edit writes the columns it names and no others.** `Store::patch_task` builds its `UPDATE`
from the fields a patch carries and reads the row back inside the same transaction, which
replaces a read in the command and a whole-row write after it: under that shape a body edit or an
archive committing in between was silently reverted by a title-only change, and an archived card
came back onto the board.

**A spec file the board has never seen is adopted as a `Draft`, which is a write on a read and
is written down because it is surprising.** The alternative is a summary with no `SpecStatus` at
all, and then every command that names a Spec carries a second arm for a Spec with no identity
yet. `Draft` is not a guess: it is "being written, not yet asked to be reviewed", which is the
true state of a file nobody in this database has reviewed. **Adoption creates and never
overwrites**: `Store::adopt_spec` is one transaction that inserts or does nothing and then reads
back whichever row is there, so two windows opening one project cannot both decide the row is
absent, and a listing can never write `Draft` over an approval. The one field a listing keeps in
step with the file is `declared_id`, which decides nothing; the status, the approval and the
approved digest are what somebody decided. Nothing is written back into the file, because section
8.2 says the file is written only by `spec_save` on an explicit Save.

**An approval names a document rather than a row**, which is ruling R17. `spec_approve` takes the
digest of the text the surface displayed, reads one bounded snapshot of its own, and refuses a
mismatch with a sentence saying the file changed since it was read. Without it an edit landing
between the surface drawing the Spec and the reader pressing Approve was approved unseen and every
Task under the Spec was promoted on it, which is the honesty rule in its plainest form: approving
a document you were not shown is the interface claiming a certainty the user never gave it. The
digest is `block_engine::run::spec_hash`, the function `runs.spec_hash` is computed with, because
two hash functions for one concept is the drift the one-list rule exists to prevent; it is stored
in `specs.spec_hash`, so a surface holding both it and the current file's digest can say that a
Spec is approved *and* is no longer the text anybody approved.

**A save invalidates before it replaces**, which is ruling R18. The rename commits before any
database write could, so a database error or a process killed between the two left a replacement
document on disk under a row still reading `Approved` with the previous text's digest in it, and
the error neither restored the file nor invalidated the approval. The order is now: take the
approval off durably, replace the file, then record the metadata the new text implies. A process
that dies at any point leaves a Spec that is not approved beside a file that is either the old one
or the new one, and no combination of those is a claim about a document nobody agreed to. A retry
tells the interrupted state from a save that never happened by the pair `status` and `spec_hash`:
never started is `Approved` with a digest, interrupted is `Clarifying` with none.

**Spec operations serialize across host processes**, including snapshot validation, approval,
Task promotion and gate answers, file saves, and question reads and invalidation. The host holds
an advisory Unix lock on a persistent sidecar beside the canonical board database; alias paths
share the same lock. It covers the whole board because adoption starts before a Spec has an id.
The lock file is never unlinked and is opened without following symlinks. In-memory boards use a
process mutex because they cannot be shared across processes. SQLite writes still commit
separately: a transaction spanning file replacement could roll back invalidation after the rename
and restore an approval over different bytes. A killed host releases the OS lock but cannot undo
the committed invalidation. External editors do not take this advisory lock; their edits retain
the existing digest check on approval and changed-file indication on read.

## Compiling is not running, and one enum says which

`tervin-core/src/platform/` answers two questions that used to have two enums between them: *which
machine is this*, and *what is it honest to claim here*. A control socket wants to know whether it
is a Unix socket or a named pipe, not merely that it is not macOS, and two enums for one question is
how a build ends up believing both at once. There is one now, with named arms and an `Other` that
keeps anything unlisted from being rounded to the nearest neighbour.

**The honest half is `exercised`, and it is a fact about people rather than about code.** Tervin
compiles for any Unix and has been run on one platform. A pseudo-terminal layer with no
macOS-specific assumptions will very likely work on Linux, and *very likely* is not what `Supported`
means anywhere else here, so on a platform nobody has run **nothing reaches `Supported`**, however
portable the implementation plainly is. A row moves when somebody runs it, and the table says what
stands in meanwhile: ConPTY for the pseudo-terminal, a named pipe with a security descriptor for the
socket, Windows Hello for Touch ID, WSL for tmux.

### Three traits, and what a trait is not

`platform/pty.rs`, `platform/control_socket.rs` and `platform/biometrics.rs` are those answers
written as the shape a port has to fill, and `PlatformCapabilities` takes its three levels from the
same three functions the rows are built from.

**Three rather than seven, and the cut is not arbitrary.** A window close, a notification, a multiplexer and a shell hook all
degrade to a sentence Tervin can say plainly while still being a terminal. The other three cannot be
routed around: a pane with no pseudo-terminal is not a terminal, a control socket with the wrong
access control is a security claim rather than a missing feature, and a biometric gate that cannot
ask has to refuse rather than pass, so "cannot ask" has to be a value somebody can hold.

Each trait is implemented by the one implementation there is: `terminal-core`'s `PtySession`,
`tervin-app`'s `CtlServer`, and `macos.rs`'s `touch_id::platform::Device`.

**A trait is structure and never a claim.** Writing ConPTY's shape down moves Windows no levels,
`Platform::exercised` is untouched, and `writing_the_traits_down_did_not_upgrade_a_single_claim`
says so. What the traits buy is that the second implementation is a file somebody fills in rather
than a `#[cfg]` fork inside `terminal-core::pty`.

Two of the three carry an obligation a test holds rather than a compiler.
`the_socket_reports_the_access_control_it_actually_applied` stats the socket and its directory
against what `ControlSocket::access_control` returns, because those numbers are constants and a
constant is a claim; a Windows implementation owes the same of its security descriptor. And
`Biometrics` is deliberately *not* `macos::touch_id::Sensor`: that trait is the injection point a
test double may answer, and this one is the platform seam, because a Settings row claiming a machine
has a sensor because a double said so is fake feature parity.

### Windows has boundaries and nothing behind them

Three traits with a Windows arm in their doc comments is exactly the shape of work that gets read as
a port in progress, and it is not one. **Nothing in this repository runs on Windows, nothing is
being written to, and `platform/mod.rs` still says the application does not start there.** The
pseudo-terminal row is `Unsupported`, and every pane depends on it. What the traits buy is four
separable pieces with a named shape each, each weeks rather than days, and none started:

- **ConPTY behind `Pty`.** `CreatePseudoConsole` and a pipe pair, driven by a reader thread pushing into
  the same sink. This decides whether the application starts at all.
- **A named pipe behind `ControlSocket`.** Not a port of the ctl server, whose listener, bounded line
  read, verb table and audit row are already portable. What is Windows' is the address and the access
  control, a security descriptor rather than two sets of mode bits, granted to a different set of
  principals, with a different failure mode when it is wrong.
- **Windows Hello behind `Biometrics`.** `UserConsentVerifier`, whose availability and three-way verdict
  already match the trait's shape.
- **A Job Object where a process group is.** The only one with no trait, because it is not a seam:
  `Pty::kill` promises only that the child was *asked* to end, and on Unix that is a signal to a process
  group a process may catch. Windows' equivalent ends a Job Object, a different guarantee, and the
  honest place for that difference is the sentence on `kill`.


## Tervin as an MCP server, and the page it had to argue with

`tervin-app/src/mcp_server.rs` hands an agent the ledger over stdio. It exists because an agent
working in a repository has what it read a moment ago and what it was told, and does not have what
*actually happened*: which commands ran, which failed, what a gate refused.

**`EXTENSIBILITY.md` refuses a plugin API and states a four-condition bar for revisiting an
out-of-process one. This is written against that page rather than around it**, and the conditions
are met. MCP is a published protocol Tervin does not own and cannot quietly change, which is the
condition nothing had met before. It runs in a separate process over stdio. It draws no chrome. And
every answer is attributed in the Ledger as an external actor, because a process on the far end of a
pipe cannot prove who it is, only that it runs as this user.

**Every tool but one is read-only, and the one records a proposal.** That keeps the whole surface on
one side of the gate: nothing to classify, and no route from a client to a shell. The one is
`tervin_memory_append` ([below](#a-note-is-a-persons-decision)), which asks a person something and
can neither wait for the answer nor give it.
**It is off by default, and by its own switch rather than `ctl`'s**, because turning on a socket
that can type at a prompt and turning on the handing of history to an agent are two different
decisions.

What it will not send is the egress rule in code rather than in review: no command output, no file
contents, no environment. Rows are built field by field instead of derived, because a
`#[derive(Serialize)]` sends whatever the struct grows next, and the next field added to a ledger
row will not be chosen with a model's context in mind. The one thing it states rather than leaves to
be inferred is whether a gate was real, because "was anything actually stopping this" is the one
thing an agent must not get wrong about Tervin.

**It speaks two revisions of MCP from one process, decided per request.** A request that names
`io.modelcontextprotocol/protocolVersion` in its `_meta` is answered as 2026-07-28, statelessly,
with `server/discover`, `resultType` and a cache lifetime on the tool list; anything else, the
`initialize` handshake included, gets the 2025-06-18 answers it got before, because Claude Code and
Codex still handshake. A modern request at another version is refused with both lists. The version
the last client asked for is kept under `protocol.seen.tervin-mcp`, which is a write the read-only
surface makes about itself, as the Ledger row is, and never about the machine.

**The host's yes is not the person's.** A modern client that declares form elicitation is answered
`input_required` before a note is proposed, and its retry carries the answer beside a
`requestState`. The state is attacker-controlled by the revision's own rule, so it is sealed with an
HMAC key only this process holds, binds the note's text and the project, and lapses in five minutes; an
answered one is remembered for the life of the process and refused if it returns, because the seal
alone does not make it single-use. A modern request that carries a forged state, or a good one with
no answer where no form can be shown again, is refused rather than sent down the path that asks
nothing. No approval rests on the answer: a confirmed note is still `proposed`, and the Ledger names
the client, never a person.

### A note is a person's decision

`tervin-app/src/knowledge.rs` is spec 014's host half. An agent proposes a note about a project
through `tervin mcp`, a person approves or refuses it in Diagnostics, and the approved ones are
rendered to `.tervin/memory/<project>.md`, which a launched Task is started with. The rows are
`tervin-work`'s `memory_notes`.

**What a person approves has to be what an agent reads, and no agent reads it sooner,** against an
agent that cannot write `board.sqlite3`: one in a Container or gVisor with no extra mount reaching
Tervin's data directory. A Worktree launch runs as the
person, so it can set its own note's `state` to `approved` in the file, and Tervin has nowhere to
keep a key or a seal that process could not also reach (#588); Settings and Diagnostics say so where
they make the promise. So the text
is refused, rather than cleaned, if it holds a character a window draws as nothing or draws out of
order; the render puts each note in a fenced block longer than any run of backticks in it, so no
note can end its block or add a heading or a tag that reads as Tervin's, in any Markdown reader; and `tervin_memory_list` gives another agent a proposal's state and none of
its words. Who wrote it is what the client called itself, and every place that name is drawn says
so. The verbs sit behind `knowledge.serve_enabled`, a switch beside the server's own.

The row commits before the file is written, because the two cannot share a transaction: a write
that fails leaves the note approved and says so, and the next one renders both. The render's first
line carries the digest of the rest, and a file at that path whose digest does not match, whether
somebody wrote it or added to a render, is never replaced. Beside it goes a `.gitignore` naming
only itself and the render, and that is load-bearing both ways: a verdict refuses to merge into a
checkout that is not clean, so an unignored render would stop every Approve, and a wider pattern
would hide a file a person put beside it from the check that keeps such a worktree from being
retired.

An approved note can be promoted to `.tervin/skills/<name>/SKILL.md`, in agentskills.io's shape: the
name under `agent-runtime`'s own `name_rule`, the description the note's first line written as a
JSON string so no note can end the frontmatter, and the note as the body. A skill already at that
path is never replaced, and `agent-runtime/src/skills.rs` stays a reader that writes nothing.

### A project's text, searched in words

`file-index/src/chunk.rs` cuts a file into whole-line passages of at most forty lines and 4 KiB,
splitting first at a blank line; a file with a NUL in its first 8 KiB, one that is not UTF-8, one
over 512 KiB or one holding a line no passage could hold whole is skipped and counted.
`file-index/src/store.rs` keeps them in `knowledge.sqlite3`, a third database because its schema
moves by itself, with an FTS5 table ranked by `bm25` and every query word quoted so nothing a person
types is read as FTS5 syntax. Everything in it can be made again from the files, so a project
switched off is deleted rather than kept, with `secure_delete` on.

**No file is read for a project nobody switched on.** The switch is `knowledge.index.<root>`, one
per project, and `tervin-app/src/knowledge.rs` asks it before the walk is read, again before each
file, and once more under the write lock before the run commits, so a switch turned off mid-run
keeps nothing. A run reuses the bounded walk's snapshot and does not follow a link at any step.

**A project's agent Threads join its search only on a switch of their own**
(`knowledge.transcripts.<root>`). A reindex then reads each Thread filed under the project's folder
name, its prompts, its replies that are not reasoning and its Blocks' output, into rows that carry
the Thread's id. `file-index` takes them as text and gains no dependency on `block-engine`. The
window's search finds them; `tervin mcp` never serves one, and none is sent to an embedder.

**Meaning, from an embedder the person chose for the project.** `agent-runtime/src/local/embeddings.rs`
is the one route that sends a project's file text: `POST /v1/embeddings` with the model id and the
passages, to the embedder saved under `knowledge.embedder.<root>`. One on this machine is asked once
chosen. One chosen as remote, whatever its address, is asked only while the top-level folders the
index holds are the folders the person saw listed and said yes to; a folder that appears later stops
every request, the query's included, until they say yes again. A reindex embeds the passages with no
vector from that model, a request at a time, and stops at the first that fails; nothing is retried.
`file-index/src/vectors.rs` keeps one vector per passage as a `BLOB` and scans them by cosine in Rust,
no extension, and `file-index/src/fusion.rs` fuses the words' and the vectors' lists by reciprocal
rank at k = 60. A search answers `fused` only after the embedder answered its query, and `fts` with
the reason otherwise. `embeddings` and `vectors` are `CapabilityLevel`s: `Supported` only after an
answer was observed. `knowledge.sqlite3` is at version 2, which added the vectors and the column
that marks a transcript; a version 1 file is brought forward in place.

## Tervin as an MCP client, of one server

`tervin-app/src/proofmesh.rs` asks the person's own `proofmesh` about a project's code. It is the
other direction from the section above and it is not general: the owner said yes to one named, local,
stdio server and its read tools (#341), so the program's name and the eight tools are constants and
there is no configuration to add a second of either. A tool off the list is refused before a process
is started, and three arguments are Tervin's to set whatever a caller passes: which repository, the
envelope, and `freshness`, because `strict` would have Proofmesh index the project.

**Which repository a project is comes from `proofmesh repo list`, for every question.** With one
repository registered, a question that names none is answered about that one, so the answer to "what
calls this" could be about another project entirely and say nothing to show it. The id is looked up
by the project's path first, a project with no id is never asked about, and an answer that names
another repository is dropped.

There is one child per project, started by a question and by nothing else. A question that times out
kills its child, because an answer that arrives late on a shared pipe is read as the next question's;
a project whose child failed is left alone for a second, doubling to a minute. What comes back is
another program's text about files it read, so `Answer` carries the commit it was read at and is drawn
as Proofmesh's, and it changes nothing Rules decides.

**Review's Reach section uses the CLI, not the server** (#340): `proofmesh completeness` and
`proofmesh tests --changed` answer for a commit range and are not among the five tools. On a press,
`proofmesh_reach(root)` takes the checkout Review shows, compares its HEAD with where it forked from
the project's checkout (or, for the project, from its upstream), and asks about the project's main
checkout, where a Task's branch is reachable, so no copy is registered or indexed in place. It may
index the head commit, so it never runs on opening Review. Uncommitted work is said to be left out. Proofmesh's own `git diff` reads the repository's textconv, so a repository whose local or worktree
configuration names a `diff.<driver>.textconv` or `.command` is refused by key before Proofmesh starts.

**A launch can be given `proofmesh mcp`, and only by the person** (#339). The launch preview asks
`proofmesh repo list` whether it knows the project and the adapter whether it can take a server for
one launch (`AgentRuntime::mcp_offer`); the draft's `proofmesh` flag is part of what the preview
retained, so the server reaches `LaunchConfig::offered_mcp` only as the preview showed it.

**The code map's fourth source is Proofmesh's snapshot** (#345): on a press, `proofmesh export
--format csv` into a directory of Tervin's own under the system temporary directory, read by
`code_map.rs` as data and removed. Only the imports it resolved between two files are drawn.

**`proofmesh_watch.rs` keeps the snapshot fresh as a spec 041 sidecar, and says how stale it is**
(#343). Every place a Proofmesh answer is drawn (Reach, the code map's Proofmesh source, the launch
row, Review's deletions, and the approval sheet's impact line once it is opened) draws
`proofmesh_freshness` with it: `proofmesh status --fresh` and `proofmesh status`, which
start nothing, and Tervin's own git for how many commits the snapshot is behind. Beside it, the
`proofmesh watch <repository>` sidecar: Tervin names the program itself, so there is no
`sidecars.toml` to consent to; it starts only on the person's press, for the project that is open
(never a path the window names), shows its whole command line and Proofmesh's memory budget first,
restarts with spec 041's backoff (1 s doubling to 60 s, stopped after five exits in ten minutes),
and is ended when the person stops it, the project closes or Tervin quits: SIGTERM first, because
Proofmesh ends the adapters it starts in groups of their own only then, and SIGKILL to its group
after three seconds. The group id is held, unreaped, under one lock while it is spawned, signalled
and reaped. It gets the same cleared environment with `GIT_ALLOW_PROTOCOL=""`. Before each start,
and every half minute while it runs, it is refused or stopped where the repository's configuration
names a diff program (`diff.external` too, for Reach as well), where a person trusted Proofmesh to
evaluate its build (an index would run the build and restore packages), or where the registration
moved. A Start names the project the row was drawn for and is refused once another is open. It is
not started `--warm`: a warm adapter leaves its group and outlives a stop.

**The one thing that asks is an approval** (#342). `tervin-app/src/impact.rs` says what an agent's
file edit reaches while the question about it is on screen. The arbiter keeps the edit's file and
text with the hold, before the request is published, and reads them no more; `approval_impact` takes
the request's id, so no path crosses IPC. Where the Thread works is Tervin's record and never the
directory a call names: a worktree is not a project Proofmesh knows, so its edit is asked about the
repository Tervin recorded cutting it from (`ThreadWorktree.repo`), and a Thread that shares a
checkout is asked about the checkout around the directory it was started in. A file outside that
checkout draws nothing. Proofmesh says which commit it read and not whether there were changes on
top, so the file's lines are asked about only where the agent's copy hashes to the bytes Proofmesh
says it read (`read_evidence`'s `object_hash`); anything less is a question about the whole file,
and the sentence says which. No `git` runs. Four seconds for all of it, and Allow and Deny wait for
none of it.

**And what a change deletes** (#344). `tervin-app/src/deletions.rs` answers `review_deletions` for
the file open in Review: the diff is read by the host in the mode Review draws it, every
declaration whose lines were all taken out, and whose name no added line carries, is put to
`verify_claim` as "nothing uses it", and what uses it is named under the hunk with the removed row
at its first line, or above the diff when no drawn hunk has it. Proofmesh's coordinates are used
only when the sha256 of the diff's old side equals the `object_hash` of the file it read; otherwise
the check says it read another version. A Thread's worktree is asked about as the repository Tervin
cut it from. A claim an agent checks itself is read from a successful `verify_claim` call's
structured answer (`agent-runtime/src/mcp.rs`, `proofmesh_summary`) by the Claude Code, Codex and
ACP normalisers alike, and drawn as the agent's check on that call, never from what the agent
wrote. Only a call to Proofmesh's own server counts: `proofmesh`, the name Tervin offers a launch,
or Claude Code's `plugin_proofmesh_proofmesh`. An ACP agent names no tool in the protocol, so its
name is read from `_meta.claudeCode.toolName` or the call's title.

**And a recipe the agent prepared** (#344, part 3). Proofmesh's `prepare_verification` pins a
command, a snapshot and their limits under a `vr_` id, and runs it only after a person's `proofmesh
verification approve` and `run`. The normalisers read the id from the answer as they read a verdict;
`tervin-app/src/verification.rs` reads the binding from the person's own Proofmesh
(`get_verification`, the eighth read tool), never from the agent, and the Thread draws it under the
call. Approve and run is one press made with that binding on screen: it names the binding's hash,
the host reads the recipe again and refuses one whose hash differs or that is no longer `prepared`,
and then runs the two commands, each put to Rules as the person's own (`work::permit`, as a pull
request's press is, and refused once another project is open) and each a Ledger row of the
person's; a row that cannot be written stops before the run. A recipe allowing longer than the hour
Tervin waits is refused before approval. The recipe is the agent's choice and runs
the project's code on this machine; without `--container` Proofmesh limits its time and output but
not its network or files, which the recipe says before the press, and which is why only a person's
press reaches it.

## Unknot, read through its CLI

`tervin-app/src/unknot.rs` reads the person's own `unknot` (spec 021): one short-lived `unknot
<verb> --json --cwd <project root>` per question, never its daemon and never its MCP server from
Tervin's side. The verbs it may run are one table, `VERBS`, held by a source scan
(`the_unknot_module_names_no_verb_outside_its_table`): status, the graph reads, `explain`,
`plan show`, and `diagnose`, which records a run in `.unknot/` and so runs only from its own
command, on a press. Unknot's human-only and writing verbs (`accept`, `approve`, `apply`, `map`
and the rest) are never run; a person types them in a pane. Every value from the window is
checked and passed after `--`, and `--cwd` is always the project root Tervin holds.

What it answers is Unknot's, drawn as Unknot's: every row names `unknot --version` and the map's
commit, a stale map is drawn stale, and nothing here reaches a `PermissionRequest`, a risk, the
arbiter or a gate row. Two things are written, both by Tervin's own paths: a campaign's Spec file,
`.tervin/specs/<CMP-id>.md`, created only where none is; and one sealed Run per proof bundle read,
`Actor::External { tool: "unknot" }` with the bundle's path as its intent, drawn self-reported.
Tervin writes nothing under `.unknot/`; Unknot's own processes keep their store there, `graph hubs`
caching its answer included.

Every Thread Tervin launches carries `TERVIN_AGENT=<runtime id>` (`LaunchConfig::with_agent_marker`),
written last so a profile cannot clear it, and a pane removes it. It is a marker for tools such as
Unknot, not a boundary: the agent can unset it. Unknot reads it from its pull request 658 on.

## The ledger is a table nothing may change

`block-engine/src/run.rs` holds what a Run is and how it is sealed; `tervin-app/src/ledger.rs` holds
the narrower question of **when Tervin knows enough to write one**.

A Run is one thing that ran, with three fields nothing else carries together: **who** asked,
**whether the gate was real**, and a position in a hash chain. It is not a second copy of a Block; a
command Run points at the `blocks` row holding its output, and `blocks` remains the mutable,
in-flight view.

**A row is written once, at the moment the outcome is known, and never updated**, because a row written
at the start and updated at the end would break every seal after it. The cost is that work in flight
is not in the ledger, which is the honest shape: the fleet view owns live state. There are fifteen
moments and `ledger.rs`'s header names each: a Block closing (a pane's, or an agent session's through
`record_agent_block`, #303: an ACP terminal Tervin started, or a call the host named, paired with its own
result and with the decision made for it by the host's call id, which the arbiter writes on the call's
audit rows; a call the host refused, Tervin denied or nobody answered gets no second Run), a gate refusing, an MCP Ledger tool
answering (as `external tool "mcp"`, whoever the client was), a Board launch's completed attempt,
as described above, a pull request being opened or merged from Review, a project's check
ending or being refused, a notes file written by a person's press, a Proofmesh verification
recipe approved and run by a person's press, a handoff packet a person's press handed to an
agent (spec 028), a connector test a person pressed (spec 015), the end of an Orbit run or
resume child (spec 018), an SCF read, an answer, a start, a registration, a lease or a result sent to
SCF, a lease ending (#328), or a followed SCF run ending (spec 042), a circuit-breaker
command a person pressed (spec 022), a review-voice review ending (spec 020), and a merge queue step
ending (spec 013). A refused, failed, possibly sent or only queued handoff has no row.
The header said "two moments, and no others" after the last two had landed, and was corrected
against every `append_run` call site in spec 001's review (section D). A refusal is
*in* the ledger, because a record only of what executed is one with the refusals edited out.

**Append-only is a mechanism, not a promise.** Two SQLite triggers abort any `UPDATE` or `DELETE` on
`runs`, defending the chain against Tervin's own future code. They are not a security boundary and
must never be described as one: anything that can write the file can drop them.

**Tamper-evident, not signed, and the distinction is load-bearing.** An intact result means every row
present agrees with the one before it, so an edit inside the chain by something that did not
recompute it is named. Rows removed from the end are named too: `runs_head` records the last row in
the same transaction as each append, and a chain that verifies but does not end there is reported as
`end_mismatch` (`a_ledger_cut_at_its_tail_is_named_as_ending_short_of_its_recorded_end`, #155). That
names a disagreement and not a cause, and the record is in the same file: anything that rewrites the
rows can rewrite it, and a restored copy of the whole file carries its own. It proves nothing against a determined
local attacker who can recompute the whole chain. Signing needs somewhere to keep a key, and there is
nowhere honest to put one in an application that ships unsigned, which `SECURITY.md` explains.

### A trace joins only identities the Run records

The existing `tervin-app/src/work.rs` owns `run_list`, `run_trace` and
`run_trace_markdown`. A trace contains the
sealed Run, the one Block its optional `block_id` names, and the events its optional
`thread_id` names. Only an external `orbit` row can attach the first 8 MiB of the timeline
its final intent line names. Those lines stay separate under `reported` and outside the seal.
Blocks have no `run_id` column: neither the Thread's other Blocks nor
a time window can establish that they belong to this Run. No parent chain is followed,
because this build writes no Run parent relationships; nested timelines belong to phase 5.
A Run launched under a Role carries it sealed (`role_id`, `role_name`), and the trace says so;
the Markdown names it only inside the fenced record, never in its prose, because the name is the
person's own text.

The events are the Thread's observations, not events attributed to this Run. The read
stops at 1000 SQL rows in insertion order, reports how many rows it read and how many
events it decoded, and states when it reached the cap. Their difference is the number
of unreadable event rows; those rows still consume the cap. Reaching it means more
events may exist, not that this is a complete timeline. Retention may remove events and
Thread rows while Runs and Blocks remain, so absent events cannot establish that nothing
happened. Thread presence is a row-existence check, not a successful metadata decode.
These separate reads do not promise a transactional historical snapshot.

`run_list` accepts optional `task_id` and `spec_hash` filters, a limit from 1 through 200,
and an optional exclusive sequence cursor encoded as decimal text. It reads newest
first, using indexes on `(task_id, seq)`, `(spec_hash, seq)` and
`(task_id, spec_hash, seq)` for the filtered paths. These indexes are installed after
missing columns are added, including when an older database is adopted. A trace keeps
the Run fields as the ledger reader returned them: normalising a field would change
its canonical bytes without changing its seal. The Block and events are not covered
by that seal, and reading a trace does not verify the ledger.

Runs copies one trace as Markdown through the checked clipboard helper and reports a
successful copy only after the clipboard accepts it. The Markdown contains these records and the
same read limits; it follows neither raw-payload pointers nor Block spill paths. This
is no route for exporting the ledger as a whole, and it adds no external disclosure
route: `disclosure.rs`, MCP and `ctl` retain their existing per-field boundaries.

### A field added to the seal is pushed only where it is present

`Run::canonical` is positional and carries no version, so a field appended unconditionally changes
the bytes of every row ever sealed, and every ledger on every machine then verifies as broken at seq
1. A ledger that reports itself broken is worse than one that never recorded anything. Phase 3 put
`task_id` and `spec_hash` inside the chain, per spec section 8.3, and the shape that let them in is
the one any later field has to take: **pushed only where it is present, behind its own name and its
own byte count.** Spec 005's `role_id` and `role_name` took it, after `spec_hash`, so a task
launch's Role cannot be re-attributed after the fact. A row carrying none of them produces exactly
the bytes it produced before the fields existed, which is what keeps every ledger already on disk
intact; `a_ledger_written_at_schema_three_verifies_intact_after_the_upgrade` opens a schema-3 file
the build before the Role fields wrote (`tests/fixtures/schema/v3.sqlite3`).
`a_row_carrying_neither_of_phase_threes_fields_seals_as_it_did_before_they_existed` pins that to a
digest taken from the build before them, and
`a_ledger_written_before_these_columns_existed_still_verifies` opens a real file that build wrote,
committed as `crates/block-engine/tests/fixtures/ledger-schema-1.sqlite3`.

**The name is not decoration, and neither is the count.** An optional field has no fixed position,
so with the values alone a row carrying only a spec hash pushes it into the slot a row carrying only
a task id uses, and `(no task, spec "x")` seals identically to `(task "x", no spec)`. The name fixes
that and nothing more: it separates two ordinary values and can do nothing about a separator carried
inside one of them. An adversarial review found that forgery against the tagged form, and confirmed
it rather than arguing it, by substituting one representation for the other in a real database and
watching the chain verify: `task_id = "task_x\0spec_hash\0abc"` with no spec hash produced the same
bytes as `task_id = "task_x"` with `spec_hash = "abc"`, so a run's attribution could be rewritten
with nothing resealed. The count is what closes it, because it says how many bytes the value is
before any of them are read, so a value's extent is never inferred from its own content.

Counting rather than escaping, which was the other answer. An escape moves the ambiguity instead of
removing it, since the escape byte then needs its own escape and a mistake there is the same forgery
again, and it makes the bytes sealed differ from the bytes stored, so every reader comparing a
column against the seal has to know the transform.

**Counting cannot defend a field from the one in front of it, and that is where the rule actually
lives.** `cost_json` is separated and not counted, so its own bytes can spell a well-formed counted
sequence: a row whose cost is `"\0task_id\06\0task_x\0spec_hash\03\0abc"` with no attribution has
exactly the canonical bytes of a row with no cost that names that Task and that Spec, and either can
be substituted for the other with nothing resealed. The same argument holds one field further left
and does not stop until every field is counted, which cannot happen without changing the bytes of
every row ever sealed. So the rule is the other direction and it is the whole row's: **no field
entering the canonical form may contain a NUL.**

It is asked in three places, and only the third is in the path of the attack. `Run::caused_by` and
`Store::append_run` keep Tervin from writing such a row. `verify` asks it of every row it reads
back, before recomputing the hash, because the edit arrives from outside the product entirely and a
check on the way in never sees it. A matching hash is exactly what the substituted row has.

`None` and `Some("")` are one sentence to a reader and two different byte strings to the seal, so an
empty string is refused beside the NUL, at the two write-side sites, because every field on `Run` is
public and `append_run` is the only door into the table.

**A row that cannot be sealed is its own verification outcome.** `Verification::Unsealable` is not
`Broken`, and the difference is the honesty of the answer: broken means a row's contents no longer
match its own seal, so something changed it, while this means the seal decides nothing either way
and the row may never have been touched. Both the MCP answer and the window say which, rather than
telling somebody their history was tampered with on evidence nobody has. A ledger that already holds
a NUL in a field stops verifying as intact, and that is correct rather than regrettable: such a row
cannot be sealed unambiguously and its attribution is exactly what an attacker would move. The
committed fixture is the evidence that rows Tervin writes are clean, and its test checks all six
rather than assuming them.

The schema version moved to 2 for the seal rather than for the columns. An older build can write
NULL into a column it cannot see and read the rest positionally, but it would recompute the seal of
a row carrying a `task_id` without that field in its canonical form, find a digest that does not
match, and tell its user the ledger had been tampered with. Refusing to open the file names the real
problem instead, which is that this build is older than the one that wrote it.

**A row says which of its optional fields were present, and says it inside the seal (#382).**
`parent_id`, `repo_root`, `worktree`, `branch`, `thread_id`, `block_id` and `cost` each seal NULL and
`''` to the same bytes, and changing those bytes would have every Tervin still running from before the
change call each new row tampered with. So `append_run` puts the seven on the end of the row's id,
with a digest of them and it: `run_4f1c…~0110100-9c2e51ab`, which is sealed as it stands. `verify`
compares them with the row once the seal agrees. A row sealed before this has no mark and verifies as
it did then, blind spot included; taking the mark off a newer one changes its id and breaks its seal.

The gate on a command Run is read back out of the `audit` table rather than kept in a second place
that could disagree. With no audit row the Run says `Ungated`, "no rule asked", which is exactly
true for a command a person typed and the weakest thing that can be said about anything else. The
audit ages on the history setting (#162) and a command can outlast it, so an old entry is erased to a
stub, its ids, date and verdict, and the stub is never deleted (`Store::erase_audit_rows` says why). A
ledger that understates its own involvement is recoverable; one that overstates it is the whole
product broken.

### An under-claim is still a false sentence, and a lent decision is a false one

A trigger's command and a `send-text --submit` write their `requested`/`decided` pair with
`thread_id` NULL, so an enforceable rule would hold a trigger's `cargo fmt`, allow it, and the Run
still said `Ungated`.

`Store::gate_of_decision` is the key, and the only one: it is the **row's own id**, kept by whichever
dispatcher wrote it and carried on the origin until the ledger claims it. **The origin carries a
pointer and never a verdict**, so the queue cannot become a second opinion about what was allowed, a
dispatch is matched in the pane its bytes went to, spent once, and inside five seconds, and every
way of failing to find a decision lands back on `Ungated`. `Gate::Observed` still has no producer
anywhere: it is what the enum reserves for an action Tervin watched and could not have stopped, and
inventing one to fill the arm would be the claim this section exists to prevent.

A lookup by text, `Store::gate_for`, found the newest decision about a Block's command line in the
Block's Thread, and was removed for #226 and #313. A managed agent's own commands reach
`record_agent_block` and never the pane's recorder (#303), so the Blocks carrying a Thread there are a pane's, from a pane opened for that Thread,
and every decision the text key found there was made for some other call, of any age: a later run
of the same line, which nothing gated, was sealed `enforced_allow`, `enforced_deny` or
`enforced_unanswered`. Such a Block
reads `Ungated` unless a dispatch into that pane is claimed for it, as in any pane (#307).

### There is no under-claiming direction for a name

`Ungated` on something Tervin did gate says less than the truth and can be corrected later; `human`
on a command a trigger dispatched says *a person at a prompt in this window* about work nobody was
present for. A row may under-claim. It may not mis-attribute.

A Block carries a `thread_id` when an agent ran it and nothing when anything else did, so the ledger
had two answers where there are four actors. `tervin-app/src/origin.rs` is the missing half of that
join, a sibling of `trigger_capture.rs`: a bounded in-memory queue written by the thing that
dispatched and drained by the thread that writes the ledger row. **It is not a second copy of the
audit trail.** The actor is in the `audit` table and cannot come from there, because a claim has to
be consumed and nothing in that table changes but by age, and because what it stores is a rendered
sentence (`trigger “Rust error”`) a structured `Actor` could only be *parsed* back out of.

**The hazard is the join, not the queue.** A trigger dispatching `pnpm build` and a person typing it a
moment later are the same string, so a claim requires all of: the same
command line, the same directory, the pane the bytes went to, a start inside five seconds, and
nothing having claimed it already. Any one failing leaves the row `human`, or `unresolved` in a pane
opened for a Thread (#307): a line there was typed by the person, by the Thread's agent, or sent
by a dispatch the claim missed, and nothing recorded says which, so it names none of them. A managed agent's own Blocks never reach a claim.
`a_person_running_the_same_command_after_a_trigger_did_is_still_the_person` and
`a_command_the_socket_submitted_is_recorded_in_the_ledger_as_the_tool_and_not_as_the_user` are the
two halves.

**An allow is not a dispatch, and that distinction is the whole safeguard.** `lib/steprunner.ts`
re-checks the line, the pane and the cancellation flag *after* the answer, and any of those ends the
run with nothing written, so an origin filed on the allow would wait there with a trigger's name on
it for the command the user then types. An origin is therefore born **gated**, not claimable at any
age, and only a write to a pane promotes it to **dispatched**: `ctl::send_text` writes the pane
itself, and a trigger is promoted by `pty_write`. What tells that write apart from somebody typing,
and from another trigger's write of the same line, is the id the gate's answer carried, which
`steprunner` hands back with the bytes.

**A step's dispatch is written only where it was decided (#920).** It keeps the host and directory
the rules answered for, and `pty_write` compares them with `BlockBuilder::standing` under the
dispatch order, immediately before the bytes go. `standing` is the pane's place only at a prompt
whose shell reported its directory on the way there, with no command seen since; anything else is
refused as not known. `rules_evaluate` waits up to fifteen seconds for that prompt, because a
command's end reaches the runner before the directory its shell reports after it, and refuses at once
where a command is running. A line `tervin ctl` submits, allowed at once or approved later, is held to
the same `standing` in `ctl::ask::line_unfit`, under the same order (#922). Not covered: a person's own Return between the check and the write, a bash
`PROMPT_COMMAND` that moves the shell after Tervin's hook has reported, and PowerShell, whose hook
marks a command only once it has ended.

A write the shell runs as another command (`echo ` left at the prompt makes `pwd` run as `echo
pwd`) fits no Block, so `steprunner`, whose first Block to start after the write is then another
command, tells the host by id with `pty_write_not_run` (#666). It reads starts from
`block://started`, which arrive in the shell's order, because `block://finished` does not (#689).
That report comes after the other Block's row is written, too late when a person's identical line
finishes first, so the host applies the same rule where Blocks finish, in the shell's order, to
every route including the control socket: if the first Block that started in the pane after the
write is another command, or its own line in another directory, it retires the dispatch (#679,
#690, #697). The report stays: the runner's
write boundary is earlier than the host's, and a Block started between the two can swallow the
line without the host seeing it. The dispatch is *retired*, not withdrawn: it
keeps its place, and the Block that would have claimed it takes it and is `unresolved`, without the
dispatch's approval: that Block is the dispatch run late, a person's identical line or a later
dispatch's, and nothing says which, so a step's is `unresolved` too. For the same reason every
later dispatch of that line written before that Block started is retired with it (#690), and so is
every dispatch of that line to that pane, in any directory, sent inside the window after a retired
one, whether it was sent before or after the retirement was learnt: the retired dispatch's own Block
may still be to come, after its take, expiry or eviction, and in another directory (#697). Such a
Block then takes the later dispatch `unresolved`, and the later dispatch's own Block, finding
nothing, is the person's. What is left is a dispatch sent more than five seconds after a retired
one whose line still waits in the pane's input; that one's late Block can take it.

One residual case remains, bounded by the window, the pane and consumption, and not zero: a person
typing the byte-identical line at that same prompt inside the gap between the write and the shell
announcing it. Nothing on this path may be described as attribution that cannot be wrong.

### The third unattended route is a person, and that is the answer

A `.tervin/` workflow or notebook step asks Tervin Rules as `ActionContext::user`, so its Run is
`human`, and that is a decision rather than a default. A picker's safeguard is reading the line at
your own prompt; a sequence's second step is meaningless until the first has run, so the consent
moves earlier and is given over every line at once, in a surface that lists them. The person who
read that list and pressed Run is who is asking for step three, which is also why a step is the one
thing in `ui/src` allowed to press Return. `evaluate_action`'s own test for the question agrees: it
wrote its audit pair only for an actor that was not the user, because a person putting a command to
the gate can see the answer on screen, and a step's approval sheet has somebody on the other end,
which is why `waitForAnswer` is untimed. A trigger fails that test.

**Every route in is that press, and it was checked rather than assumed.** Three call sites reach
`startStepRun`: `Workflows.tsx` and `Notebook.tsx`, each a button under a listed sequence, and
`lib/triggers.ts`, the one caller with nobody at the keyboard and the one that sets `trigger`. A
fourth was the Tasks surface's own listing, until phase 2b retired the surface. A trigger cannot
reach a committed sequence, since `TriggerAction`'s `Run` carries a command line rather than a
workflow's name, and AppleScript's `run workflow` resolves a name and *opens that workflow's
consent surface*, submitting nothing.

**A fifth `Actor` arm was declined.** `Actor` is the same four actors `rules_engine::ActionContext`
distinguishes, because a ledger that grouped them differently from the gate that classified them
would answer "who did this" in a vocabulary the decision was never taken in, and there is no fifth
*kind* of asker, only a person using a tool. Recording *which* sequence beside a `human` actor had
nowhere to go when this was written, because a new field on `Run` changed the sealed canonical form
of every row ever written. Phase 3 found the shape that does not, under *A field added to the seal is
pushed only where it is present*, so that half of the argument is spent; what still decides it is the
first half, and that nobody has since wanted the sequence's name in a row.

**What the answer cost.** Because a step asks as the user, no audit row was written for it and its Run
carried `Gate::Ungated` beside a command Tervin held and enforceably allowed. The pair is written
now, and the origin carries the id to the Run via `PendingOrigins::gated_for_a_step`. **The actor
did not move with it:** that origin names `Actor::Human`, the value `ledger::actor_of` reaches for a
Block nothing claimed.

**A request held for a person is parked as it is held** (#306). `evaluate_action` asks a trigger's
or step's line through `evaluate_waiting`, whose `before_held` parks the request before any resolver
can see it, and only the resolver whose `resolve_held` took the request settles it: an approval
becomes a gated origin carrying the approval row's id, which `rules_resolve`'s answer hands to the
runner as `origin`; a denial or an edit drops it.

**What is still under-claimed, in all three routes.** A step whose
audit write failed carries no id and says the same; and a step gated but never submitted lends its
gate to nothing, which is
`a_step_the_rules_allowed_and_nothing_submitted_lends_its_gate_to_nothing`. All of it rests on one
fact nothing enforced: a caller of `startStepRun` that does not set `trigger` is a caller a person
pressed, and `every_sequence_a_person_did_not_start_names_who_did` is set equality between the
callers on disk and a table naming how each one's consent was given.

## One query, several stores, and no order between them

Universal search asks every store Tervin keeps and labels each answer with where it came from. It
can only live in `tervin-app`: `Store`, `GitService` and `FileIndex` meet on `AppState` and nowhere
below it, and giving a lower crate a second one of them would be exactly the dependency the layout
prevents.

**Ranking between sources is deliberately absent.** Hits come back source by source, because a single
merged order needs a score comparable across an FTS5 rank, a fuzzy path score and a commit date, and
there is no such score. Grouping is the honest shape of that, not a stage on the way to something
better. The spec's ten sources are not ten indexes either: commands, output and errors are three
*columns of one Block*, so they are content-type filters rather than three fan-out arms returning the
same Block three times.

**A source that found nothing and a source that could not be asked are different facts.**
`SourceReport` carries `unavailable` and `partial` separately, and `partial` is set only where the
search was bounded *before* matching began: FTS5 and the fuzzy matcher consider every row, while
`git log` and the project index walk stop early, so a miss there is not evidence of absence.
`Sessions` is a declared absence rather than a source at all, since the history schema has no
session record to search. `nothing_claims_a_session_source` and
`outside_a_git_repository_commits_are_unavailable_with_a_reason_rather_than_empty` hold both halves.

**Live scrollback is searched in the renderer**, which follows from an invariant rather than from
convenience: a pane's buffer lives inside its xterm instance and never crosses IPC, so the host
cannot be asked about it. The search box scans the panes in this process and merges the group in,
five lines per pane against the twenty a host source gets, because this group is divided between
panes and the others are not. `ui/src/components/terminalsearch.ts` reads every row of the grid and
every card, newest first, in slices of 8 ms so that a keystroke is not held up. A pane reading input
it does not echo, or that comes to one during the scan, is left out and counted, and a regular expression is refused there, because
JavaScript's engine can hang the window on one.

**An ignore file is read by Tervin and matched by the `ignore` crate** (#996). `file-index/src/rules.rs` opens
`.gitignore`, `.ignore` and `.git/info/exclude` itself, because the crate's walker follows a link there and reads
to the end: one that named `/dev/zero` filled the memory as the folder was opened, and a FIFO never answered. One
that is a link, not a regular file, or over 256 KiB is not read, and the rest of the project is still listed. The
list of names, the search of text and the explorer all ask it, and its tests hold it to the crate's own listing.

**The text of the project's files is read when it is asked for, and kept nowhere** (#983).
`file-index/src/grep.rs` walks the tree the name index walks, through the same `walker`, and opens each
file without following a link, so what git ignores, every hidden file (one an ignore file lets in included) and anything outside the project is
left out. An index would be faster and would be a second copy of a project's text, which is what a person
is asked about before `knowledge.sqlite3` is made. `tervin-app/src/text_search.rs` sends what is found over a
channel as it comes and holds the flag that stops it. Every bound that was reached, on size, line length, number,
depth or time, is a count in the `Report` and a sentence under the group.

## Tasks have a count, and no denominator

A task is work Tervin started that outlives the keystroke asking for it, has a beginning and an end,
and is worth looking at while it runs. The model is `tervin-core/src/task.rs` and the registry is
`tervin-app/src/tasks.rs`; indexing a project and pruning old history are the two producers, and
both wrap work Tervin already did silently.

`TaskProgress` has `done` and a `unit` and deliberately **no `total`**, and that absence is why the
type exists rather than a fraction. A denominator is a claim about the future, and none of the
sources can make it: a directory walk does not know how many files it will find until it has found
them, a `DELETE` reports the rows it removed, and `subagent.progress` reports `tool_uses`,
`total_tokens` and `elapsed_ms` with no denominator for any of them. A determinate bar drawn over an
invented denominator is read as a promise about when the work will end.
`progress_is_a_count_that_no_bar_can_be_drawn_from` asserts that on the wire format. Neither
producer can be asked partway through, so a task is `Running` with no number and then finished with
one. `TaskKind` is a closed enum, short on purpose: a variant arrives with the code that produces
it.

Neither producer can be asked partway through, so a task is `Running` with no number and then
finished with one, said out loud rather than papered over with an estimate. And `TaskKind` is a
closed enum, short on purpose: a variant is added together with the code that produces it.

## A share of the machine is an attribution, not a measurement

`tervin-app/src/system_load.rs` answers one question — what is this machine doing, and how much of
it is Tervin's doing — and almost all of it is about the second half. The first half is arithmetic
over `/bin/ps` and `/usr/bin/vm_stat`. The second half is a claim about *whose* processes those
are, and a claim is where this can go wrong quietly.

**What counts as Tervin's is everything descended from this process.** Every pane the window opens
and every agent an adapter launches is spawned here, so the descendants of `std::process::id` are
exactly the processes Tervin started — and this process is not among them, because Tervin did not
start Tervin. That is also what makes an absent share mean something: a window with no pane open
has no descendants, so `Reading::Observed` carries `share: None` and the load readout draws no share
element. A `0%` there would be a measurement of something that is not there, and a reader has no
way to tell one from the other.

**Two sets of processes are outside that subtree and both are said rather than absorbed.** Panes
held by the pane supervisor are children of the *daemon*, and the daemon's other clients' panes
cannot be told apart from this window's. Since #992 that is the ordinary case, so the daemon and what is
under it are counted, and `Share::floor` is filled with `PANES_UNDER_A_SUPERVISOR` and the interface says
"at least 8% of 34%" instead of "8% of 34%". The same field carries the other way a walk falls
short: a line `ps` printed that could not be parsed might have been one of Tervin's, so
`parse_row` takes all four fields or none and the count of what it refused is what turns a total
into a floor. The webview's helper processes are the second set, started by launchd rather than by
the app; they are not counted and do not make the figure a floor, because this is a figure about
what Tervin *started* and not about Tervin's whole footprint.

**A lost process table refuses both figures.** The memory figure is readable from `vm_stat` alone,
but a figure carries a share, and the only share that could be reported without the table is
`None` — which is the claim "nothing Tervin started is running", and nothing observed that. So the
reading refuses with the reason rather than reporting a number beside a silence.

The two figures sit on one denominator each so that "8% of 34%" is a comparison: CPU is the sum of
`ps`'s per-process percentages over the logical processor count, and memory is active plus wired
plus compressor-occupied over physical RAM, with the share the attributed processes' resident size
over the same RAM. Resident size counts a page in every process that maps it, which the interface
says in those words rather than implying a sum of private footprints. `ps`'s own `%cpu` is a
decaying average over up to a minute of real time, which is the argument for `MACHINE_POLL_MS`: a reading costs 27ms of subprocess on a ten-core
machine, and one a second would be a readout spending 2.7% of a core to move the number it reports.
The readout is drawn in the focused pane's header, under its switch in Settings, Readouts, since the
status bar went in spec 048 phase 3.

## review-voice is a program Tervin runs, not code it loads

`tervin-app/src/review_voice.rs` is spec 020's host half: the owner's code reviewer, review-voice, run
as `node <bundle> <verb>` and drawn as what it printed. A store verb gets a cleared environment, `/` as its
directory and `/var/empty` as its `PATH`, so nothing inherited (a `GIT_DIR`, a `NODE_OPTIONS`, a
`REVIEW_VOICE_*`) reaches it and it reads no repository's configuration. `queue` is the exception, on its
own press: it reads GitHub, so it runs in the project with the search path its `gh` is on, and no token. The bundle is one canonical
path, the saved one or the one enabled install a host lists, so the file whose identity is checked is
the file `node` runs. The store is the one review-voice's own lexical `path.join` names, and is never
created by Tervin: with no store file the answer is review-voice's `/review-voice:init` sentence and
nothing runs. A file removed between that look and review-voice's own open would be made again by it.

Three rules hold the process. A child is spawned and registered under one lock, which `stop_all` takes
and closes on the way out, so none starts after the sweep. The bound stops the group and then the leader
by pid, read with `waitid(WNOWAIT)` so a reaped pid is never signalled, and a child SIGKILL does not end
is left to a thread that waits. And a press is bounded as a whole, its file lookups included, so a dead
network mount costs a thread and not the press; what the command did is then said to be unknown, and
a lookup that comes back after its press ended starts nothing.

`tervin-app/src/review_voice_run.rs` is the one verb that sends anything. `review_voice_prepare` builds
the sheet and `review_voice_run` runs that sheet once. review-voice reads `HEAD` more than once and an
agent may be committing to the checkout, so it is run in a repository of Tervin's own that borrows the
checkout's objects and has `HEAD` at the one commit; the diff on the sheet is `diff.patch` as
review-voice itself wrote it there. That repository has no configuration, so no `textconv`, filter or
hook runs, and a partial clone is refused because reading it would fetch. A review is stopped at 45
minutes, by the person, or when Tervin quits, and a small shell in its process group ends it once
Tervin is no longer its parent. Git calls and agents review-voice starts in process groups of their own
are its to end. The programs and the store named on the sheet are compared again before the run. Each
review is a Ledger Run, held in a marker with its owner's pid until the row is written, so another
Tervin on the same database leaves it alone.

`keep` files a whole review's findings on the Task under `review-voice`, and leaves the head, the merge
base and the count under `review_voice.last.<task>` in the Ledger's key and value rows. `standing` is
the merge queue's read of them, before the rebase: a `blocking` finding on the approved commit that nobody
dropped stops the step, and anything else is words on the row. It is read again after the checks, and its
blocking half once more inside the board transaction that moves the target, where no finding can be kept
meanwhile. A review whose process has ended and whose findings are not on the board by then is missed. A review sends code and costs
allowance, so the queue starts none, and having none is said and never drawn as a pass.

An Approve is checked against `policy show` first, because review-voice's own `policy approve` accepts a
version that was superseded. `policy rollback` is not offered: its scope cannot name a row exactly.

## A version has three answers, and two of them are not a number

`tervin-app/src/toolchain.rs` answers one question — which `node` and which `pnpm` does this machine
have — and it exists because the strip under the terminal well drew neither for a whole phase. That
absence was correct while it lasted: the design draws `node v22.11.0` and `pnpm 10.32.1`, nothing in
the tree read either, and a version drawn from nothing is the shape of claim the honesty rule
refuses. What changed is that there is a source, not that the rule relaxed.

**The module is `Located` carried one step further.** `tervin_core::binaries::locate` is the one
PATH implementation and this goes through it, which is not a formality: a second `which` here would
be the launchd-PATH bug back in a readout, reporting a `pnpm` as missing on a machine that has
one. `OnPath` and `OnLoginPath` are a program to run, and the second carries `Located::note`'s
login-shell sentence into the tooltip so the user is told Tervin's own PATH does not reach that
install. `NotInstalled` is an *observation* — the login shell answered and neither PATH has it — and
becomes `Tool::NotInstalled`. `Unproven` is "Tervin could not check" and becomes `Tool::Unknown`,
**never the arm above it**: a shell that would not answer is not evidence that `pnpm` is absent.

**There is a fourth state `Located` cannot express**, and it is the reason `looks_like_a_version`
exists. The program is there, it ran, and what came back is not a version. `binaries::run_briefly`
is the only timeout helper in the tree and it returns what a process wrote whether or not the
process succeeded, because neither of the two callers it was written for cares about exit status —
so a `node` that failed and printed its usage to stdout would otherwise be read as a version, and
the band would draw `node Usage: node [op…`. The guard is the shape of the line rather than a status
code: an optional `v`, then a digit, then digits, dots and the punctuation semver allows, inside
thirty-two characters.

**The cache keeps what is settled and nothing else.** A version changes when somebody installs a
different one, which they do from a shell the app is not watching, so a version and an observed
absence are read once per process and kept, and what invalidates them is restarting Tervin. An
`Unknown` is *not* kept, and that is the same lesson `binaries::retry_login_search_path` was written
for: the login-shell probe can time out during launch, and a second cache remembering "could not
check" would leave the user two of them to get past with nothing in the running app able to clear
either.

The command behind it takes no parameters, which is the security decision rather than a tidiness
one. The programs it will run are two literals in the module, so the webview has no route to "start
this and tell me what it printed". And the answer is about the `node` *Tervin* resolves: a version
manager that switches per directory answers for the asking process's directory, which is wherever
Tervin was launched rather than wherever a pane has `cd`'d to, so the tooltip names the absolute
path the answer came from and the interface claims nothing about what a pane would run.

## The code map starts cargo and nothing else

`tervin-app/src/code_map.rs` is spec 053's reader: one command, `code_map_read(source)`, that draws how a
project's code fits together from a source that already knows it, read when the person presses that
source and never when the view opens. Tervin parses no source code. The command takes no path; the
project root is the host's, as `role_list` takes it, and the answer names the root it read so the
window can drop an answer for a project it has left. The design was reviewed before it was built
(`specs/053-code-map/review-gate.md`, rounds 1 and 2).

**The one process is `cargo metadata`, and how it is started is the whole argument.** `--no-deps`
keeps cargo out of the resolver, which is what runs `rustc` (and a `.cargo/config.toml`'s
`rustc-wrapper`) and writes `Cargo.lock`. It is started from the person's home directory with
`--manifest-path`, because cargo discovers configuration and rustup discovers `rust-toolchain.toml`
by walking up from the working directory, and from inside the checkout a toolchain file's `path`
ran the repository's own `cargo`; this is `toolchain.rs`'s argument for asking `node --version` from
home, applied to a second tool. `RUSTUP_AUTO_INSTALL=0`, `--offline` and `CARGO_NET_OFFLINE=true`
keep it from fetching. Each was measured with a planted program that writes a mark
(`research.md` R1), and `tests/code_map.rs` keeps those traps planted.

**That is a trust in the person's environment, not a sandbox.** The environment is inherited,
because `HOME`, `PATH`, `CARGO_HOME` and `RUSTUP_HOME` are what make the cargo theirs. An inherited
`RUSTUP_TOOLCHAIN` naming a toolchain inside a checkout, or a home toolchain file that delegates to
one, makes the rustup proxy run that checkout's cargo even from home; both are personal configuration
that delegates trust to a repository, which an ordinary clone cannot establish, and the view says it
runs "the cargo your environment selects", which is the claim and no more.

**Nothing on the path starts git or a login shell.** Cargo is found with
`binaries::locate_without_probe`, which reads the inherited PATH and then the login PATH only if the
probe has already answered, and never starts the probe: a cold `binaries::locate` runs an
interactive login shell whose rc files can reach the network. No answer is `Unproven`, "could not
check", never "not installed". The window places an agent's paths from what it already holds rather
than asking git for worktrees, and a graph file's HEAD is the one the window last observed. Its
output is read through `binaries::run_bounded`, which stops reading one byte past the bound and
kills the child with whatever it started that is still in its process group, because cargo prints a member's `[package.metadata]` whole and a check after
collecting bounds nothing. `only_the_cargo_arm_starts_a_process_and_nothing_here_writes` holds the
module's text to one process and no write; it reads one file, so it is a tripwire rather than a proof
that no helper starts anything.

## macOS integration is a table of levels, not a panel of switches

The mockup's Settings has a macOS tab with four groups and nineteen switches; this build has two
Tauri plugins and one kind of workspace window. Drawing those switches would be the fake feature parity `DESIGN.md`
rejects by name, and leaving the tab out would make the largest designed-and-unbuilt surface in the
project a silent absence rather than a stated one.

So the section exists, in `tervin-app/src/macos.rs`, and every row carries a `CapabilityLevel`
instead of a toggle. The type makes that more than a convention: `Unsupported` cannot be constructed
without a reason and `Partial` cannot be constructed without a note. Twenty-five rows against the
mockup's nineteen, and seven differences are deliberate: Shortcuts.app and the URL scheme are
*split*, since one is blocked by code signing for ever and the other is a bundle declaration with a
security constraint; "Screen Time and Sleep" is *renamed* to what the row describes, since Screen
Time is parental controls and has no bearing on whether a build finishes; "AppleScript" answers no
mockup switch at all, because a table that did not state a surface other processes can drive would
be hiding a capability; and "Close, hide and quit" was added when the red button stopped ending the
process and started putting the window away, a rule that lives in `tervin-app/src/window.rs` and is
`Partial` because a close request reaches an application from the window server and no binary `cargo
test` builds has a connection to one; and "A program asks to notify you" is spec 036's fourth
notification switch, which needs a row to be turned on at all; and #976's switch for a password question is a row
for the same reason; and "Quick terminal" says what has been seen of a window that opens over other applications.
`the_section_answers_every_switch_the_mockup_drew_and_names_each_difference` holds the count.

One row is not declarative: following the system light/dark setting is `Supported` only once this
window has answered the question. `tervin-app/tests/macos_capabilities.rs` reads the crate's own
manifest and holds each notification row to what the build can reach, so
`away_from_the_mac_the_section_is_one_stated_absence_rather_than_twenty_wrong_rows` and
`a_notification_row_cannot_claim_a_banner_while_nothing_here_can_post_one` fail first.

**A program's own status report is read, held and drawn as the program's claim.** OSC 7501, the
Program Status Protocol kitty 0.50.0 ships, is parsed by `parse_osc7501` in `signals.rs` from
revision 0.4 of its specification, quoted with its URL and the date read in
`specs/039-program-status/research.md`. The host reads it off the live chunk in `pane_sink`, for the
reason it reads progress there: the alternate screen pauses Block capture, and a full-screen agent
is exactly who reports one. `program_status_changes` leaves at most the last report in the chunk
and a shell prompt that began after it, and each is emitted as `pane://program-status`. It makes no
`BlockEvent`, reaches no rules decision, writes no audit row and changes no Thread:
`a_program_status_makes_no_block_event_and_changes_no_block` and
`a_program_status_is_never_a_reason_for_a_banner` hold the first two by construction. Three things
it does not do, each on purpose and each written in `research.md`: it answers no feature-detection
query, because a reply is a write to a program that may be on another host; it holds the root
record only, so a report addressed to a child record (`id=`) is refused whole; and it carries the
state alone, with `msg`, `title`, `kind`, `progress` and `app` validated where the specification
discards a bad report and otherwise dropped.

**A program's notification is surfaced always and performed only on the person's switch.**
`terminal-core` turns OSC 9, 99 and 777 into `ShellSignal::Notification` and never acts on one.
`commands::handle_block_events` emits `pane://notification` for the notice rail every time, then
asks `macos::notify::program::should_notify_program` (the fourth `NotificationPrefs` switch,
`program`, default off; Tervin's window not focused; ten seconds since that pane's last banner,
held in `AppState::program_banners`). The banner's title is a fixed sentence and its category is
`None`, so a program can neither name it nor give it buttons. The pane id travels in the
notification id, and a click comes back through `commands::answer_from_banner` as
`BannerAnswer::FocusPane`, which `lib.rs` turns into the emitted event `pane://focus-request`; the
window translates the backend id and moves the keyboard. The banner's first line says which tab
and pane, and the SSH profile a pane was launched from: the window sends its whole list
(`pane_places`, held in `AppState::pane_places`) whenever a pane starts, is taken back, moves or
closes. No title is in it, because a title is the program's own words, and the session file does
not keep the profile, because any program run as the person can write that file.

**Every macOS notice leaves through `notices.rs`, and quitting is asked about in `quit.rs`** (#976).
`notices::deliver` decides the sound, the Dock and quiet hours for a kind of notice, by comparing the
wall clock at that moment, so midnight and a changed clock need no case of their own. A notice in quiet
hours is given to macOS with a calendar trigger at their end; nothing in the window reads the setting.
The banner for a password question is decided here too, from the terminal's `secure_input` edge and one
second later. `quit.rs` adds `applicationShouldTerminate:` to tao's delegate class, because that is where
the menu, its key and the Dock's Quit meet, and asks with an `NSAlert`, which works with every window hidden.
A log out, restart or shut down is asked about only while a file holds unsaved text (`window_files.rs`), and an
`e2e` build never asks.
It asks only when something runs or cannot be judged (#1025). Idle is what a shell on this machine said of
itself, and for a kept terminal the supervisor must also see the shell in front, because a hook can be late. The
unsaved files are each window's own list, with notebooks and specs in it (`components/drafts.ts`): paths, never text.

**`project_extras.rs` is the one answer to which extras a project has: Tervin's own screens, what its agents load, and the services Tervin asks for it (#1070).** One row a project in
`kv`, never in the project's files, since a repository could otherwise switch something on by being cloned. `folder` says
whose row a directory has, for every reader and writer: the outermost repository, a linked worktree's main checkout only
where that checkout's own record names the worktree back, and nothing for home and above. Nothing is inherited from a
folder above. Which projects were used before is worked out once, in `AppState::build` before a pane or a root exists,
with its rows and its marker in one transaction; until then everything is on. `lib/extras.ts` holds the answer for the
window, and its `isOff` is the one predicate for the sidebar, More, the palette and the chords. What waits on a person does
not ask it. A hidden Agents or Review is not mounted to read Orbit's questions or the Tasks in review, so the shell reads
them for the waiting slot.

`project_extras/agents.rs` turns the row into one launch's `LeaveOut`, and every place that makes a `LaunchConfig`
asks it. A plain project asks the host for its plugins at each launch, which took 0.2 s with Claude Code and 0.5 s with
Codex, and keeps no list. `agent-runtime/src/leave_out.rs` writes it, for Claude Code into the file with Tervin's hooks.
Claude Code drops that whole file, without a word, for one value of the wrong type, and then runs commands nobody
checked. So only names of letters, digits, `-` and `_` are written, and each session must show that it read the file:
`Shared::has_its_gate` ends one that names itself or acts before Tervin's `SessionStart` hook was heard, and a
launch whose gate could not be made starts nothing. A Codex that
does not start with its overrides is an error and never `exec`.

`project_extras/services.rs` holds `MayAsk`, which everything that asks Slack, GitHub or SCF carries. It is given the places the
thing is about, taken where it arose and never from the project in front as it is sent, and `now` reads the row again after the last await. It fails closed where
the screens do not: a row that cannot be read, or one place whose project cannot be told, asks nothing. `connect::may_tell` is its
one maker for a post, `Gh::for_project` the one way to a `gh` and `scf::act` the last check before SCF is written to. What ends a lease is
not under it, so `set` holds the `scf-switch` lock, which every lease is taken under too, and refuses to switch SCF off while this project holds a run.

**`past_notices.rs` lists what `deliver` was given, and a mute is asked there and nowhere the window
draws** (#1011). The last twenty of each kind are held in memory only, because they hold commands and
what programs said. A press sends the entry's number, and the host answers with the pane, the Thread, or that it is gone.
A tab's mute comes with its panes in `pane_places`, is kept by pane because a pane that moves is in no window's list for a moment, and is saved with the session; a project's is a row of folders on this Mac,
which covers the linked worktrees too, found by reading a worktree's `.git` file: no git command runs between a request and its notice. A muted notice is listed, marked, and gets no banner, sound or bounce. The waiting slot,
the live regions and the marks on tabs never ask, so a mute cannot hide an agent that waits. A saved or
committed layout, `settings.toml` and `.tervin/` cannot mute anything.

`notice_sound.rs` plays a chosen sound with `NSSound`. A notification takes a volume only as a critical alert,
which needs Apple's entitlement, so macOS's default sound stays on the notification with no volume offered. Any
other is played after macOS took the notice, when its settings let Tervin make a sound; a Focus does not
silence it, and Settings says so. A file of the person's own is copied into the data directory. Where a sound cannot be
played, the Mac's alert sound is, and the window says why.

**`dictation.rs` holds the one microphone, and the window decides only where the words go** (#1037). A session
is a press: a window, a name the window made, and the pane it is for. A thread looks at it ten times a second and ends it at two
minutes, at a password question in that pane, or when the pane ends, and `left` ends it with its window or its page; at the last
three the words stay in the host. A password question ends it from `set_secure_input` too, because a short one fits between two looks.
`dictation_start` asks macOS and opens nothing; the window puts its mark up and then calls `dictation_open`. The recogniser is a trait with one implementation, `dictation_mac.rs`, which declares the few classes of
Speech and AVFAudio by hand and loads both frameworks at the first use. It refuses a process macOS would not ask about by Tervin's name,
which is `pnpm app` and every test, and a language that `supportsOnDeviceRecognition` is false for. What may throw is Objective-C, `dictation_ears.m`, because the shipped build aborts on a panic and
`objc2` cannot catch there. macOS's own Dictation was the
smaller way and was not taken: an application cannot read whether its microphone is on, close it, or learn where the sound goes.
In the window `lib/dictation.ts` puts the words down once, at the end: in the draft, or through `writeAtPrompt`,
whose command `dictation_type` looks with `pane_order` held whether the shell is reading a line. That is what the shell last reported and not what it is doing:
a program started in the instant before is not seen.

**The menu bar extra lists what programs said and reaches the window only through its own
actions** (spec 050). `macos::menu_bar::note_program_notification` keeps each pane's latest
program notification in `AppState::program_notices`, cleaned by `program::clean`, before
`pane://notification` is emitted; the menu lists them newest first under a heading naming them as
a program's, prunes them to the panes the registry holds, and a row goes to its pane through
`pane://focus-request`. The host never learns which pane has the keyboard, so a row stays until it
is pressed, marked read, or its pane closes. Every other item that needs the window sends
`menu://action` with an id from `menu_bar::WINDOW_ACTIONS`, which `App.tsx` runs through
`runAction`, the function a keystroke reaches, or `pane://attention-cleared`, which clears the bell
marks. No command was added. `macos::keep_awake` is Keep Mac Awake: an IOKit
`PreventUserIdleSystemSleep` assertion held in `AppState::keep_awake`, the choice stored under
`power.keep_awake`, and the checkmark reads the assertion held rather than the choice.

**Sleepy Mode owns a fullscreen window on every display and no saved settings** (spec 050, T020).
`tervin-app/src/sleepy_mode.rs` opens one window per connected display, together, from the menu
bar or from the palette's request on Tauri's existing, already-permitted event channel. The
windows (`sleepy-mode-<n>`) have no capability grants. Any dismissal on any of them ends all of
them. A display removed while it runs takes its window with it; one added is not covered.
AppKit consumes the dismissing press before either webview or a native menu shortcut can
receive it. The session owns one `PreventUserIdleDisplaySleep` assertion for all its windows, which also prevents
idle system sleep. Dismissal, close and exit release it without touching Keep Mac Awake.
The bundled CSS enables motion only when the system has no reduced-motion preference.

**Touch ID lives in `commands::resolve_request`, not in the approval sheet.** It runs before
`RulesEngine::resolve`, whose first act is to take the request out of the pending set, and a
confirmation asked after that point would already have destroyed the thing a refusal exists to leave
standing. Putting it in the sheet would also make the banner and the menu bar extra two ways around
it, so both inherit it instead; the prompt blocks on the thread that draws every window, so the menu
handler hops off it before calling in.

**An approval meets the deny rules in force when it is given** (#918). `RulesEngine::resolve_held`
reads them with the function a new evaluation uses, `denying`, in the context the request was asked
in, and holds the rules lock until it has taken the request out of the pending set, so a rule is in
force either before the approval or after it. A match is a denial in Tervin's name that names the
rule and leaves no grant; a rule that asks or allows changes nothing, so an approval never becomes a
second question. `resolve_request` runs that step alone first, through `resolve_denied`, so nobody is
asked for a fingerprint for an answer already sure to be refused. A rule that arrives after the approval
does not take it back. The lock order is `rules`, then `pending` or `grants`.

**A denial does not wait to be recorded; an approval waits for its row** (the owner's
decision, 2026-12-10). A Claude Code hook older than 2.1.295 lets the tool run once its five seconds
are up, and one audit row can wait that long behind another process's lock on the database. So the
arbiter and `resolve_request` write nothing themselves: they queue their rows on
`tervin-app/src/recorder.rs`, one thread and one queue, which is also what keeps a request's rows in
the order they were decided. A denial, a rule's or a person's, and a hold that ran out go to the
agent without waiting for any of it. That is this path's half only: other work that keeps a Tokio
worker busy can still delay the reply. An allow waits for its own row to be *attempted*, and no
longer than the agent's hold: past it the call is refused, with a denied row after the late one
(`an_allow_not_recorded_by_the_end_of_the_hold_is_refused_then`). An
approval is handed to the agent by the job that attempted its row. A row SQLite refuses is said. It
turns an allow Tervin would have given by itself into a refusal (#587) and changes no other answer. The agent's waiter is registered, and its
`held` row queued, in `RulesEngine::evaluate_waiting`'s callback, before the request is where
anything can answer it. At quit the recorder stops queueing behind the wait: a denial decided then
waits for its own row before it is sent, so none is delivered and lost (#523).

**A refusal is sealed in the Ledger once it is known to have stopped the call.** Claude Code's hook
reports what it knows through `PermissionArbiter::decide_reporting`. Only a runtime given
`onFailure: "block"` gets an `enforced_deny` Run, since it blocks the call even if the hook fails.
On an older runtime Tervin writes a `delivered` audit row if the client reports passing the refusal
on, or an `undelivered` row otherwise (#236). It writes no Run in either case. Even after receiving
`delivered`, Tervin cannot see whether the client exited 2 (#651). The same holds for a person's
denial of a held request (#210). One sent just as the hook hung up keeps its row and gets the same report,
rather than an `unanswered` row (#650), and an approval sent then is kept, with no
`unanswered` row after it. The hook never wrote that approval, so `undelivered` follows it, as it
follows one whose client did not report passing it on (#500), and one still unreported when Tervin
quits, unless the report had already said it was passed on (#688). That row carries the approval's scope, so `gate_of_call` reads it as about the
approval alone and never about a refusal between the two (#688). A grant wider than once that such
an adapter's approval gives goes in force only once the adapter reports passing it on, so an
approval the agent never heard leaves no grant standing (#687). A hold nobody answered is reported the same way and sealed
`enforced_unanswered` only on that runtime; its timeline says *blocked* only there too, and
elsewhere that whether the agent stopped is not known (#660). A call that ran after a refusal not known to have stopped it
is recorded as one Tervin saw (`observed`), not as refused. The ACP adapter reports its answer to
`session/request_permission` too: an allow is passed on once its allow-once option is written, and
unheard otherwise; a refusal, a person's included, is sealed as it is decided, the agent being told
no in the protocol, so no record waits on a pipe the agent may not read (#688). Other adapters do not
report yet. For those, a rule's denial is sealed when decided, as before, and a person's denial
writes no Run.

**A `tervin://` link may say what to look at, and may not say what to do.** macOS hands one to this
process from whatever produced it, with no gesture behind it beyond a click on text that need not
say where it goes. That is true by construction: every variant of `Navigation` names something already
there, a directory for a project or a tab, a Thread on record, a layout the person saved or a page of
Settings, and no variant carries a command, a prompt, a program, a setting's value or bytes
for a pane. A saved layout holds commands, so `ui/src/components/openedlink.ts` only ever puts one in the
sheet of #982, which shows them and asks. All but a project link are held in
`tervin-app/src/opened_links.rs` until the window asks, because the link that launches Tervin
arrives before the window listens. What the parser adds is that everything else is refused *by name*, so a link that did
something surprising can be found in the log. `nothing_on_the_link_path_can_run_a_command` scans for
the second half and `the_allowlist_is_five_verbs_and_none_of_them_is_a_thing_to_do` for the first.

### The global hotkey is registered by the host, never by the webview

Calling `tauri-plugin-global-shortcut`'s own commands from JavaScript would mean granting
`global-shortcut:allow-register` to the web content: the power to take any chord on the machine
*and* to choose what pressing it does. None of it is granted. The plugin's commands appear in no
capability file, the chord is registered by `tervin-app/src/hotkey.rs`, and the only thing a press
can reach is the toggle and the window it decides about. It is unset by default, because a chord
chosen for the user on first run takes it from whichever application already had it.

**"Registered" means the operating system accepted it, and nothing beyond that.** The status flag is set
from the return of the registration call and never from the fact that a chord is stored, so a chord
the OS refused stays visible in Settings with the refusal beside it. What acceptance does not prove
is that the chord will ever arrive, since a combination the window server keeps for itself can be
accepted here and swallowed before any application sees it, so the copy says "registered with the
system", never "working". `nothing_is_registered_until_the_system_has_taken_it` holds the flag to
the call.

There are two slots, `hotkey::Slot::Summon` under `hotkey.summon` and `hotkey::Slot::Quick` under
`hotkey.quick`, each with its own `HotkeyStatus`, both unset by default. They refuse each other's
chord with a sentence before anything is registered (`the_two_slots_refuse_the_same_chord`), since
the operating system's own refusal would not say that the holder is Tervin.

### The browser preview is a second process, because a second window could not be made safe

Spec 034. `tervin preview open <address>` is answered by `tervin-app/src/preview.rs` before the
app starts, and the process it runs in never holds a Tauri context: a `tao` window and a `wry`
web view, with no IPC handler and no custom protocol registered. That is the answer to the finding
that stopped the in-process design twice. Up to 2.11.5, Tauri's Channel transport handed a reply to
any webview of the process that asked for it by number, with no capability check, and terminal bytes
travel on it; a page in a process with no Tauri has no such transport to ask. Tauri 2.11.6 keeps each
reply to the webview it was made for, and the design has not been revisited since.

What the process holds: navigation to the address it was opened on, and any the person named with
`--also`, asked for every frame (`may_navigate`); a non-persistent data store; `window.open`,
downloads, uploads, the camera, the microphone and sign-in prompts refused; a title made of Tervin's
words and the address, never the page's own title. Observed on
2026-11-14 against a hand-served page: a link to `example.com` refused, `__TAURI_INTERNALS__`
undefined, and a cookie and `localStorage` value set in one run absent from the next. `wry`
defines `window.ipc` only for a view with a handler (`wry-0.57.4/src/wkwebview/mod.rs:692`), and
the preview registers none. `wry` lets every view fill the screen since 0.56, which would cover the
preview's title and bar, so the preview turns that off again.

A local preview's menu bar is three menus of the system's own actions (034 T032): Hide and Quit; Undo, Redo, Cut,
Copy, Paste and Select All; Minimise and Close. They reach this process and the page and nothing of
Tervin's, so Quit ends the preview alone. macOS adds items of its own to an Edit and a Window menu,
among them an AutoFill that offers the page the person's passwords, contacts and cards, so the menu is
an `NSMenu` whose `insertItem:atIndex:` takes only the items Tervin tagged (`OursOnly`).

**A preview the window opens has a channel, and one typed at a prompt has none** (spec 044, step A
of its tasks). The palette's Open preview calls `preview_open`, which `tervin-app/src/drive.rs` answers
by starting `tervin preview open <address> --control-fd <n>` as the app's child, with one end of a
`UnixStream::pair` it inherits by number: no path and no port, so no other process can find it, and
every other descriptor the child could inherit is closed before exec. The preview takes the
descriptor only if it is a socket whose other end was made by its parent (`LOCAL_PEERPID`), so a
number typed at a prompt opens no window. The page still has no route to the host: the channel is
read on a thread of the preview's own and posted to its loop, and the view registers no handler.
What crosses it is a closed list of JSON lines, `tervin-app/src/preview_control.rs`; an unknown kind
is refused and logged. A session is granted only by `drive_grant`, the person's press in the main
window, to one running Thread, and it opens a new window on the preview's page, so nothing the person
did in the first is handed over (`drive_list`, `drive_stop`); no `ctl` verb, MCP tool or other command
makes or extends one, which `tests/preview_drive.rs` holds by reading the source. The preview says it
is ready, or why it could not open, before `preview_open` answers. Every grant and every end is
recorded as an audit pair, and a grant that cannot be recorded is not taken. A sweep every five
seconds ends a session whose Thread has stopped running or that has sat idle for thirty minutes.
While one stands, the preview draws a bar of Tervin's own above the page, views of the window's and
outside the web view's frame, naming the Thread and carrying Stop; Stop, there or in the main window,
ends the session and closes the window. A project switch ends every session.

**An agent acts through `tervin ctl browser-act`, and only there** (spec 044 T013,
`tervin-app/src/ctl/browse.rs`). A Thread Tervin launches is started with `TERVIN_DRIVE_TOKEN`,
256 random bits kept in `drive.rs`'s memory; the verb's client reads it from its own environment
and the socket admits a request carrying a live one without the parent-chain walk, since an
agent's tools run outside every pane. The token reaches only the session the person granted that
Thread, and nothing on this side opens, grants or extends one. Each action is a
`Subject::Control` decided by `RulesEngine`: `ControlEffect::Browses` (a click, a wait, a read)
allowed by default, `ControlEffect::Sends` (typed text, an address the agent gives) decided as
`Answering::HumanOnce`, so only a deny rule or the person answers it; a held one goes through the
same pending set and window sheet as `send-text --submit`, and is sent on approval only to the
session it was asked in (`Previews::act_in`). The audit pair is written before the preview is
told, with an address as its site and typed text as its length. In the preview, a click and a key
are native `NSEvent`s handed to the web view, and what finds an element, focuses it and reads a
field's declared type runs in a `WKContentWorld` of Tervin's own, which page script cannot see;
the console rows come from a page-world wrapper and are the page's word, as everything read is.

**One agent and another** (#1034). `tervin ctl message-agent` keeps a message in
`tervin-app/src/letters.rs`, in memory, and `agent_letter_send`, the person's press, is the one way on. The
host writes the sentence that names the author, so no window can leave it out, and the text never enters a
draft. `tervin-app/src/assistant.rs` holds the one Thread the person let see the others, bound to the
token of that launch. `tervin-app/src/ctl/agents.rs` answers the four verbs: they are admitted by the
launch token as `browser-act` is, `list-agents` is made of `disclosure.rs`'s rows and no others, and the two
proposals go through `ctl/ask.rs` as `Answering::HumanOnce` under a session number no drive takes, which is
how they are all withdrawn when the grant ends.

**A read the person attaches goes outside every session** (spec 034 US3, `browse::read` and
`browse::attach`). `tervin ctl browser-read` is admitted by the same token, and needs no session.
`Previews::read` sends the read under session number 0, which no drive session takes and which the
preview answers for a read only (`preview_control::attachable`), and holds the answer with the
document it came from. The question is a `ControlEffect::Reads` decided as `Answering::HumanOnce`,
held in `ctl/ask.rs`'s pending set and drawn in the window sheet; on approval `Message::Document`
asks which document is shown, and only an unchanged one hands the held read to `request-status`
from the Thread that asked, once. A screenshot is `Message::Screenshot`, PNG bytes over the
channel and never a file. The socket's `answer` refuses an attach request.
Every answer carries the document it was given on, which a click or typing must name back, so an
action aimed at a page that has since changed is refused as stale.

**Traffic is held by three walls, because each misses something** (spec 044's security design,
watched in its `spikes.md`). `preview_guard.rs` is a proxy on loopback that carries a page to its own
address and refuses every other, but macOS never sends an address belonging to this Mac through a
proxy. A `WKContentRuleList` holds those, by what the address says. WebRTC asks neither, so it is
turned off through WebKit's private `_features`, the only way there is. `preview_window.rs` builds
the view empty, puts all three in, reads back the proxy, the switches and the delegates (the rule
list is seen compiled; WebKit offers no way to read it back), replaces wry's two delegates (wry's
grants every camera and opens every file chooser), and only then loads an address; a wall that will
not go up is no window, and a guard that stops ends the process from its own thread, not through
the event loop. Below macOS 14 a view takes no proxy, so the window is unguarded and its title says
the page may load from the internet; from 14 on, a guard that cannot be put up is no window.

**An internet window is the person's, and the app forgets it** (#940, step B of that design).
`preview::Reach` is `Local` or `Internet`, chosen at opening. The palette's Open internet page calls
`internet_open`, and `Previews::open_internet` starts `tervin preview internet --control-fd <n>`: the
address goes over the channel, since `ps` shows arguments, and the process opens a window only if its
parent holds the channel and runs the same binary. It says `ready` and closes the channel, having read the address and nothing after it, and
`drive.rs` keeps a count and no row, so `browser-act`, `browser-read`, a grant and `drive_list` have
nothing to name. The guard's `Lets::Internet` resolves, checks every answer and dials what it checked,
for each connection. `carry_tls` holds a server's close back until the client's first TLS record of
type 23, and `Delegate::sign_in` never answers for a certificate it does not accept: a handshake that
fails has CFNetwork judge the certificate again with fetching on, and trustd then sends a plain `GET`
to the issuer address in it. `spikes.md`, "S1, finished for internet windows", has the measurements.

**A window that keeps sign-ins is that process holding a seal** (#1038, `specs/059-browser-profile/plan.md`). Its web view's store still keeps
nothing; `preview_keeps.rs` puts cookies and local storage into it at the start and takes them out again, and `profile_seal.rs` is the
encrypted file and its Keychain key. Both run in the window's process alone. `browser_profile.rs` is Tervin's side: whether something is there, opening
the window, and deleting the key and then the file. It is asked for by a word before the address on the channel, so `ps` shows any internet window. The channel stays
open, so that Tervin can end the window and the window seals when Tervin goes. If WebKit's network process was replaced, its cookies went with it and the
window stops keeping: an empty store must not be sealed over a full one.

**A page in a pane is that same process, with a window that follows the pane** (#1029, `tervin-app/src/page_pane.rs`,
`specs/page-pane-1029/plan.md`). A second web view in Tervin's own process would give up "a process with
no Tauri", so there is none: `--in-pane` puts the preview's view in a borderless panel that does not
activate, `ui/src/lib/pagecover.ts` says each frame where the pane is seen, and `page_place` passes it on.
Nothing Tervin draws can lie over another process's window, so the page is taken off the screen for
whatever would. **Neither the page's word nor a look is enough alone**: the page answers `Away` once it has done every line before
it, so no older place can still bring it back, and the host then reads macOS's list of windows on
screen. One that does not do both in 250 ms has its process killed. `OncePagesAway` keeps the approval sheet and the other
questions SECURITY.md names from being drawn until `pages_away` has answered, asks again where it fails, and lets no page be put
back meanwhile. Each asking carries a turn, and a place from before the question's is refused. A page moving to another window stays
the first one's until that lets the pane go, because a move can fail. A page is shown on a lease the window renews, so
a window that hangs leaves none behind. An internet page's pane keeps its channel, which an internet window lets go of, and
its process reads one kind of line from it, `pane`; `drive.rs` keeps that channel out of every list an agent's verb reads.

### Workspace windows are webviews of one process (#330)

⇧⌘N (`window.new`) calls `window_new`, which builds `main-2`, `main-3` from `main`'s configuration
(`window::build_workspace`). One process, so the store, the Rules engine and the Ledger stay
single-writer; each webview has its own store, so tabs and panes are per window, and Threads, the
Board and the waiting list are the process's and read the same in every window.
`capabilities/default.json` binds `main` and `main-*` with one grant, so no workspace window holds a
permission another lacks, and `window_new` refuses any other window. A window can be given what it opens
(#982): `window_new` keeps it under the new label and `window_opening_take` answers it once. To save every window as one
layout, the window with the form asks the others over `layout://ask`; one that does not answer in three seconds
stops the save.

**Events.** `api.on` listens with its own window as target, so `emit_to` reaches one window
and `emit` still reaches all. What a window *acts on* goes to one window: a pane's notice and its
triggers to the pane's owner (`window::owner_of`, `main` for the quick pane), a banner click to the
owner, raised first; a link, `ctl open-tab`, a scripted workflow and a menu bar action to the
workspace window in front (`window::front_workspace`, `main` when none is). An approval answered in
one window is sent to the others as `rules://resolved`, as a banner's answer is.

**Closing and quitting.** Closing `main` hides it, as before. Closing a later window is
`window::closed`, after a question where it holds a file's unsaved text: its panes end, its pane places and kept output are dropped, its session row is
deleted, and the webview's last `pagehide` save is dropped by `workspace_save`. Only a close request
does this; quitting destroys windows without one, so every window's session survives a quit.

**Restore.** `main` saves under `last-session` and a later window under `last-session@main-N`
(`window::session_id`, `sessionIdFor`). At launch `window::restore_others` opens every later
window with a saved session, and each page restores its own. `scrollback_retain` keeps the union of
every window's last list, seeded from each restored window's snapshot, so one window's save does not
delete another's output. Switching off Reopen last session deletes every window's row. A window whose own row cannot
be read, or cannot be used (damaged, or a newer version), sets `sessionUnread` and saves nothing until that row is deleted.

**Shared state.** The project root is the process's: a window that moves it tells the others,
which adopt it. The host reads "Reopen last session" itself (`window::restore_enabled`), so a window
that has not heard the switch move cannot save a session back. An allowed clipboard host is read
again from settings before a write.

**Not built.** The global hotkey, the Dock icon and "Open Tervin" raise `main`. A setting changed in
one window reaches another at its next launch.

### A running pane moves by changing who reads its output (#980)

`tervin-app/src/pane_move.rs` keeps one `Route` per pane, and the pseudo-terminal's sink writes to that
and never to a window's channel, so the process and the reader thread are not touched by a move.
The route sends to one channel, or it holds. It begins to hold only where a chunk ended between escape
sequences and between UTF-8 characters, since a half-read sequence is in no screen that can be sent, and
then says `held`, with the move's number, on the channel of the window that has the pane, which now knows it
has every byte before.
Exits, Blocks and notices are behind the held output, so each happens once and in order. A password prompt
is the exception and is current throughout. What is typed meanwhile, in either window, is kept in one queue
and written after. A line Tervin checked a prompt for is refused instead.

The window giving the pane away reads its terminal (`ui/src/terminal/paneparcel.ts`), sends that as one raw
body, and keeps the terminal. The other draws all of it, registers its listeners, and only then calls
`pane_move_take`, which sets the pane's owner and its channel and sends what was held. **Setting a move's
`ending` is the one decision**: the taking window, the 15-second limit, a closing window and a full hold (64
MiB, which only a program that cannot be made to wait reaches) all do it, and whoever is second finds it set. The entry stays until its panes are let go, so no second move
or reattach begins on a pane that is still being read out. Anything but a take gives the pane back to the
window that never put its terminal down. That window cannot close meanwhile: `window::waits_for_a_move` holds
its close back, and one whose pane came back stays open. Until the take, the receiving window's copy is
provisional: taking it down ends no process, it is not saved, and typing at it is not broadcast. `pty_close`
refuses a window that does not have the pane. Terminal bytes are in the raw part of the body. The JSON beside them is
the tab, the pane records, the finished commands as they are already drawn, and line numbers.
`ui/src/lib/windowmove.ts` is both windows' half. A window opened for a move that then failed closes again only if
nothing was opened in it meanwhile: no terminal, and by what it told `window_files.rs`, no other pane and no unsaved text.

Not moved: tmux tabs, whose panes belong to a control-mode connection; a pane its supervisor lost; one that has
not started; the quick terminal's. Left behind on a move: images on the screen, a shifted-in line-drawing
character set, custom tab stops and a cursor saved with DECSC, which xterm's serialiser does not write.

### The picture behind the terminal is a copy

`tervin-app/src/terminal_image.rs` (#995). `terminal_image_choose` opens the dialog in the host, so no path crosses
from the page, and answers the picked file's bytes if they are a PNG or a JPEG of at most 20 MB and 50
megapixels. The page draws them, and only then does `terminal_image_keep` copy them to
`data_dir()/terminal-image`, so a damaged file does not take the place of a sound one. `terminal_image_read`
answers that file, checked again, as raw bytes; a change to it is told to the other windows. **It is a copy because a
stored path would be one that `settings.toml`, or anything else that writes a setting, could point at another
file, read at each launch.** The asset protocol stays off, so the web view still reads no local file by itself.
`ui/src/lib/terminalimage.ts` draws the bytes once on a canvas, measures that canvas and shows it, so what was
measured is what is behind the text. xterm's ground is clear only while a picture is drawn.

### The quick terminal is a second window with a page of its own

Spec 035. `tervin-app/src/quick.rs` builds a borderless window labelled `quick` on
the first press of its chord, never before and never from a webview: no capability grants
`core:window:allow-create`. It goes away on the same chord and, unless the person says otherwise, when it loses focus, and is never closed
while the app runs, so its shell keeps running.

**Where it opens is the person's** (#990): the edge, the share of the screen, the pointer's screen or
the main one, whether losing focus hides it and whether it stays on top. They are one `kv` row,
`quickTerminal`, and the `[quick_terminal]` table of `settings.toml`, read at each press, so a change needs
nothing told to the host. With none stored it is the top 40% of the pointer's screen, hiding and on top.
`screen_for` and `frame_for` are pure and in points: the screens share one space in points, while each
one's pixels are multiplied by its own factor, so positions in pixels cannot be compared between a 2x
laptop and a 1x display. The window keeps to the part the menu bar and the Dock leave free, with a floor
of ten rows or forty columns. Losing focus does not hide it while its pane has a question on screen,
which the page tells the host with `quick_terminal_hold`. Where the window server actually puts it is
seen by a person or not at all; those two functions are the tested half.

**On macOS that window is made into a panel** (`tervin-app/src/quick_panel.rs`), because a plain window
did not open over a full-screen application. The panel takes the keyboard and Tervin does not become the
application in front, so macOS has no reason to leave that space.

**The window model has two windows, and every decision that names one says which.** The close
handler decides on the label and never on a count of windows: it used to let `main` close
whenever another window existed, and the hidden quick window always exists once used, so closing
`main` would have destroyed it with nothing for the summon chord to bring back
(`closing_main_with_a_hidden_quick_window_hides_main`). Closing `quick` only hides it. The
long-command banner asks whether *any* Tervin window had focus, so a command watched to its end in
the drop-down raises none (`a_command_watched_to_the_end_in_the_quick_window_raises_no_banner`).

**It loads `quick.html`, which mounts one `TerminalPane` and no `App`.** Host events are broadcast to
every webview, so a second `App` would run every trigger's commands twice, answer `ctl open-tab` in
a window with no tabs, and save its one pane over the workspace's session. `ui/src/quick.tsx`
subscribes to none of that; its pane filters every pane and Block event by its own backend id as
every pane does, and `ui/src/quick.dom.test.tsx` fails if anything it imports reaches `App`. Its own
capability file, `capabilities/quick.json`, grants only what that code calls, and
`tests/capability_surface.rs` audits every file under `capabilities/`.

**Where the quick pane is and is not listed.** It is not in the saved session: the page never marks
the store bootstrapped, so `saveSession` refuses, and it has no tab, so the store's focus-follower
never moves the project root. It *is* in `ctl list-panes`, because that lists the host's pane
registry, which holds every pane; each row carries `window`, `main` or `quick`, so a script can tell
them apart. `ctl open-tab` acts in the workspace window in front, and a trigger in the quick pane
acts in `main`, because the quick page has no listeners for either.
It opens in the home directory rather than the workspace's project.

## The CLI surface is one table, and the binary documents itself

`tervin-app/src/cli.rs` holds every word the binary answers before the app starts, `daemon
start|status|stop`, `attach`, `ctl list-panes|send-text|run-command|read-block|wait-block|list-blocks|read-screen|wait-text|try-command|open-tab|split-pane|agent-team|list-threads|wait-thread|read-thread|
read-plan|list-runs|disclosure|list-approvals|answer|request-status|send-key|focus-pane|focus-tab|list-windows|focus-window|list-settings|get-setting|close-pane|close-tab|rename-pane|rename-tab|group-tab|collapse-group|expand-group|notify|message-agent|list-agents|propose-split|propose-stop`, `route preview|run`, `agent start|list|stop`, `extension new|check|pack`, `man`, `terminfo show|install`, `completions zsh|bash|fish`, as one table of constants, and
everything that speaks about that surface is a function of it: the usage text a refusal prints, the
roff `tervin man` emits, and the completion scripts. This is the `SURFACES` lesson one layer down,
so the dispatches in `daemon.rs`, `ctl.rs`, `route_cli.rs`, `agent_cli.rs`, `extension_cli.rs` and `cli.rs` match on the table's own
constants and `tests/man_and_completions.rs` holds both directions. tmux's words are not in it:
`ctl/tmux_words.rs` turns each into the words of a verb that is, before the dispatch reads them.

`tervin-app/src/route_cli.rs` is spec 002's `tervin route`, which runs `routing::route` from files
alone, so a shell needs no running Tervin to ask which agent a task goes to. `run` starts Claude Code
or Codex with the task as one argv element and never through a shell, and ignores Ctrl-C only after
the spawn, because an ignored signal survives `exec` and the agent would be deaf to its own. It reads
no `.tervin/routing.toml`, whose consent is kept in the window's workspace database, and
`a_repository_routing_file_decides_nothing_from_a_shell` holds that.

`tervin-app/src/ctl.rs` is the external control surface, and it holds both ends of the wire on
purpose, so the verb constants that spell the words are the ones both ends use. The decision that
produced the module is the gate: Tervin could be driven by agents inside it and by nothing outside
it, and the deliberate opening is off by default (off means no socket file, not a socket that says
no), 0600 in the 0700 socket directory, `send-text` sending a fill with no Return (a
payload carrying its own return, or any other control character, is refused whole), and `--submit`
evaluated by the real `RulesEngine` as its own external actor, so the audit table can never
attribute a script's command to the user or an agent. An allowed command is written after
the keys that clear the shell's line, at once or once approved (`clearing`, one function), because the gate reads one line and the audit records that line: without it the shell
runs the allowed command joined to whatever was already at the prompt, and the record names
something that never ran. The default keys clear nothing in vi mode or when they are rebound, so the zsh and bash hooks bind a key of
Tervin's own in the Emacs and vi keymaps and say at each prompt, as `7373;clear=`, whether it is there; `clear_line` presses it, waits for
the hook's signed `clear=done`, and only then writes the command, if the pane is at the same prompt still. A binding alone was not enough: a search left open, or a
plugin that moves the keymap after the hook looked, would have taken the line. The zsh widget kills the buffer and does not assign it,
because zsh 5.9 dies when a widget shortens the line under a vi operator. Those two are not sent the command as typing either (#942):
a second key's hook reads it from the terminal, with its length and a token, accepts it, and answers `clear=ran.<token>` or `refused.<token>`,
which `taken` waits for. zsh accepts through the person's `accept-line`, because plugins hang on it, and compares the line in a
`zle-line-finish` of its own, the last place a widget can change it. bash 3.2 lets no bound command write the line, so there the command is
made readline's `comment-begin` and `insert-comment` accepts it. The other shells
get the Emacs keys, unasked. A half-typed line is lost to that rather than refused for, because no shell
reports its edit buffer (#936). One that needs an approval is held for the person, once-only and with a
deadline, and the caller is answered at once with a request id for `request-status` rather than kept
waiting (`tervin-app/src/ctl/ask.rs`). On an approval Tervin checks the pane again before it sends.
Who it answers is `tervin-app/src/peer.rs`: the caller's process from `LOCAL_PEERPID`, its parent
chain walked to the process Tervin started in a pane, and both read again after the walk, so by
default only a program started in a pane is answered (spec 040 Part A, `ctl.mode`).
`tests/external_control.rs` drives all of it over the real socket against real `/bin/sh` PTYs.

Ten more verbs, `wait-block`, `list-blocks`, `try-command`, `list-threads`, `wait-thread`, `read-thread`, `read-plan`,
`list-runs`, `disclosure` and `list-approvals`, **answer and never act**, and they are ungated for the reason `read-block` is: nothing reaches a pane, and a
process that can connect to a 0600 socket inside a 0700 directory can open the database file itself.
A verb that cannot act cannot be denied, so making it safe is a question about *which fields leave*.
A Block reaches the database only when it ends, so `tervin-app/src/block_watch.rs` keeps the Blocks
seen starting and ending, with their output cleared, for `read-block`, `wait-block`, `list-blocks`
and for the Block id an allowed `send-text --submit` answers with (#552 to #554). `run-command`
(#913) is the client sending `send-text` with `submit` and then `wait-block`, so the socket has one
way to submit; ctl's exit code stays its own and the command's is only in the answer.

`tervin-app/src/thread_watch.rs` is the same kind of record for Threads, for `wait-thread` (#923). A row
says only what a Thread was last recorded as, and a turn can end and the next begin between two reads
of it, so every state told to the window is told here too, and the newest one that ends a wait is kept
with its number. What no event says, that a process has gone or that a request or form is held, is asked
again every quarter of a second (`AppState::ctl_followed`). `WaitingForPermission` alone ends no wait: an
adapter announces it for requests the rules answer by themselves. A lost supervisor ends no wait as
`ended`, for the reason `pane://supervisor-lost` is not an exit.

`tervin-app/src/ctl/splits.rs` is `split-pane` (#924). `serve_connection` already walks the caller's
parent chain to admit it, and the pane that walk found (`CtlDeps::caller_pane`) is the only pane the
verb can name: the request has no field for one, and any field it does not know refuses the whole.
The most panes one caller may have is kept here and not in the window, by a token the window hands
back in `SpawnRequest::split_token` once the shell has started; a pane it made counts for the pane
that asked first, or four could each make four. The place is taken when the act is carried out, so a
request held for the person holds none. `ui/src/lib/ctlsplit.ts` draws it and is not
`splitFocusedPane`, which splits the pane you are in and takes the keyboard.

`tervin-app/src/ctl/stand_in.rs` is the `tmux` Claude Code finds when it opens an agent team from a pane
(#1027), and `tervin-app/src/ctl/teams.rs` is what the host does for it. `TMUX` changes what editors,
prompts and tmux do, so no shell is given it: with the setting on, the hook puts one folder in front of
PATH holding one program, `claude`, which runs the person's own with `TMUX` set. Only a shell with the
hook is handed that folder, in a variable the hook unsets, so ssh and a container get none. The panes
are numbered from 9,100,000, which no real server reaches: a call that names one and is not understood
is refused, as is a pane word naming none, which a real server would take for the pane last used,
and every other call becomes the real `tmux` by `exec`, so its streams and status are its
own. The host half has no power of its own. It runs `split-pane`, `close-pane` and `rename-pane`'s
functions, and starts a member through `send-text --submit`'s, evaluated `HumanOnce`: a deny rule still
denies, and nothing but the person approves. Which calls a team makes, and how that is known, is in
`specs/agent-teams-1027/plan.md`.

`tervin-app/src/ctl/windows.rs` is `list-windows`, `focus-window`, `list-settings` and `get-setting` (#1020).
The first is made from `list-panes`' own rows. `focus-window` names a pane, as the tab verbs do, and
is put to the rules in `acting.rs` as they are; the host carries it out and not the webview, because
it moves windows. Two things are its own: it waits up to four seconds for the person
to have pressed no key for three, on an approval as well, which macOS answers and Tervin never stores,
and it does not activate the application. The settings verbs read the two lists in `settings_file.rs`, so what may be
read from outside is what a file may set, and a setting kept out of the file is refused by name.
Nothing in the module writes: `no_ctl_verb_changes_a_setting` holds it over the real socket.

`tervin-app/src/ctl/keys.rs` is a caller's own key on an acting request (#925). It sits in `serve_connection`,
after the caller is admitted and before the line is read as a request, so a repeat never reaches a handler,
and the answer is kept before it is sent, since a lost one is what a key is for. It belongs to the listener,
and goes with it. A new key is refused at the bound rather than an old one let go, whose repeat would act again.

`tervin-app/src/ctl/acting.rs` holds the verbs that act on a pane other than by typing a line,
starting with `send-key` (#556). Each is put to Tervin Rules as a `Subject::Control`, a new subject
in `rules-engine/src/classify.rs` rated only from a `ControlEffect` Tervin's own table assigns:
`Shows` and `Stops` are let through, `Runs` (Return, because the line it runs is not served and so
cannot be rated) and `Ends` are held for a person. A held one goes through `ctl/ask.rs`'s request
path unchanged except for what is done on approval, which is a `What` rather than always a line.
The six pane and tab verbs (#557) hand a `WindowAct` to the window as `ctl://window`, a pane id
and no tab id, because the host knows tabs only from the places the window reports
(`AppState::ctl_tab_of`). A close is rated `Discards` where `AppState::ctl_occupied` finds nothing
running and `Ends` otherwise. An `Ends` close is decided by a rule the person wrote or not at all:
`RulesEngine::preview_subject` decides it holding nothing, at the first look and again in `acted`,
so nothing enters the pending set; with no allow rule the close is refused there, and with one the
`WindowAct` carries `ending: true`. A busy `close-tab` is asked about once per pane of the tab, each
where that pane stands, since it ends what runs in all of them. A `close-tab` carries the panes it
checked, and the window checks both again when the event arrives, since a command can start or a
pane join the tab in between. `send-key` asks `preview_subject` about each key of a sequence the
same way, at the pane's place once its project's rules are met, so a rule about one key is not lost
inside a longer action. An act allowed at once is checked again after its audit rows, as a held one
is on approval (`acting::unfit`): the pane still open and able to take it, and for keys in the same
directory on the same host. `notify` (#558) is a seventh `WindowAct`, and its production door is
`commands::raise_program_notice`, the function a program's OSC 9, 99 or 777 reaches, so there is one
path and one set of switches for both.

Three files under `tervin-app/src/ctl/` are how an agent finds and follows the surface (#559 to
#561). `discovery.rs` names the `tervin` binary and the socket in every pane's environment
(`TERVIN_BIN`, `TERVIN_CTL_SOCKET`, beside `TERVIN_PANE`) and answers `capabilities`, which is built
from `cli::CTL` so a new verb is listed without an edit there, and which the client prints with every
verb off when nothing is serving, because that is when an agent most needs to know what it would
have. `watch.rs` is `watch`, one JSON line per approval answered, Block finished and pane exited:
`block_watch` owns its event hub, because every producer of a Block's end already tells that record;
the connection ends with the server, so switching external control off ends every watch. `parity.rs`
is the table of what a person does in a pane against the agent's verb, the issue building one or the
recorded refusal; its tests read `ui/src/lib/keymap.ts` and `docs/AGENT-GUIDE.md`, the page written
for an agent, so a pane action with no row, a row naming no real verb, and a guide that drifted all
fail.

`answer` (spec 030) is the one verb that decides a permission, and it can only refuse one: `deny` is
the only outcome it takes, and anything else is refused before a request is read, because a grant
from outside waits on a confirmation an agent cannot give. It reaches `commands::resolve_request`
through a `CtlDeps` closure that takes a request id and an actor and no outcome, so a grant cannot be
expressed on the wire, and the closure builds the reason, "Refused by external tool “<tool>” over
Tervin's control socket.", so the audit row names the tool rather than "the user". `resolve_request`
took an `actor` parameter for this; every surface in the window passes `"user"`.

`tervin-app/src/disclosure.rs` answers that once, for both readers outside this process: the control
socket, and `mcp_server.rs`, which used to build its own ledger row and now calls
`disclosure::run_row`, because two builders for one row is the `SURFACES` defect pointed at egress.
What it serves is **structured state**: a Thread and the state it reached, a plan's steps, ledger
rows, gate decisions, refusals, and diffs Tervin had already computed. What it does not serve is
contents. Every payload is projected onto its fields by a `match` rather than serialised, so a
variant added to `EventPayload` fails to compile until somebody decides what of it may leave.
A prompt's own row can hold attached text, for a runtime whose turn is one text (Codex, Muse):
`UserPrompted.attached` is how many characters at its start were attached, set where the text is
joined (`with_attachments`), and `event_rows` serves only what follows them (#1001). `None` on such
a row is one that does not say, and is withheld unless it has no blank line, which the join always
puts after an attachment. A handoff's packet is withheld whatever its row counted.

Widening is a setting rather than a patch, and the table has three kinds of row. Three entries, prompt
text, agent messages and the body of a plan document, have a stored key and are off. The other three
have no code path at all and report themselves as **not built** rather than as off, because
CLAUDE.md refuses all three outright and a switch that appeared to enable one would claim a
capability the product has declined. The seventh, a pane's screen, is **per attach**: no setting
turns it on, and `read-screen` serves it only after the person attaches that pane from its menu, one
read each time (spec 040 T028); `wait-text` spends the same attach on a yes or no about the screens
the window sends while it waits, in `ctl/screen_wait.rs` (#986). It is the screen the person saw, never the scrollback, and unlike
the reads above it is rated and audited and a rule can deny it, because what leaves is contents.
`tervin ctl disclosure` prints the whole table, which is what
lets a script tell "there was none" from "you are not shown that".

The manual and the completions are *emitted* by the binary rather than shipped as files, because an
emitted page cannot describe a build other than the one that wrote it. `tervin man` and
`tervin completions <shell>` print them from whatever binary a build from source produced, and
nothing writes into a user's `fpath` or `bashrc` on their behalf: the output says where the file
belongs and leaves putting it there to the reader.

`tervin-app/src/terminfo.rs` is `tervin terminfo` (#568): `show` prints the entry `tervin`, which is
`xterm-256color` plus what xterm.js 6 implements, and `install` compiles it with the system's `tic`
into `~/.terminfo` when the person types it. A pane keeps `TERM=xterm-256color` unless a terminal
profile sets `TERM=tervin`, because an `ssh` from the pane carries `TERM` to machines without the
entry; installing it there is the pipe the person runs, `tervin terminfo show | ssh <host> -- tic -x -`.

`tervin-app/src/crash.rs` is the panic hook (#569). It writes a report under the data directory's
`crashes/` with the version, time, thread, location and the first line of the message, capped, and
nothing else, because a panic message is formatted from whatever values the code held. It sends
nothing. The next launch names the file once on the notice rail. It runs before `panic = "abort"` ends
the process; a signal from native code runs no Rust and leaves no report of Tervin's.

## The UI

**State that changes per frame does not live in React.** Scrollback lives inside each xterm instance;
putting bytes into a store would re-render on every frame of output.

**Terminal bytes never become JSON.** Output crosses IPC as raw binary and arrives as an `ArrayBuffer`.
Encoding a build log as a JSON string array costs several times the bytes and a parse per frame.

**A Thread's first events are held, not dropped.** `thread_start` emits `thread://event` immediately
after `runtime.launch()` returns, before its own response has been serialised, so the window is one
round trip behind its own agent on every launch. They wait in `heldThreadEvents` instead, keyed by
Thread id, and the registration delivers them whole and in front of what arrives after. Both bounds
are stated and neither is silent: `MAX_HELD_EVENTS_PER_THREAD` keeps the **first** 256 and counts
the rest, because dropping the oldest would discard exactly what the race takes, and the count is
said on the rail against that Thread's title; `MAX_HELD_THREADS` bounds the map at eight and
discards the oldest bucket, a loss with no Thread to be reported against, so it is said as it
happens, naming the bound and no count so the rail collapses a run of them into one row.
`thread://state` travels the same route because the state that loses this race is frequently the
*last* one, and a window that dropped it showed an ended session as working for as long as it stayed
open.

**Panes are a tree, not a list.** The moment someone splits one half of an existing split, the second
thing anyone does in a terminal, a list cannot express it.

**Tabs in one split, and columns that scroll, are two fields on a split** (#1030): `front`, the pane its children
stand behind, and `columns`, how many pixels wide each child is. On the node and not on the tab, so whatever carries a
tree carries them, and a Tervin that knows neither draws the same panes in a row and loses none. A pane behind another
is hidden as one behind a zoom is and never unmounted. `fronted` in `spaces.ts` runs inside every write to the store
and puts the pane with the keyboard in front, so no action has to. Where a row was scrolled to is in `columnViews`,
written when a scroll comes to rest and not per frame; `panesInSight` reads it, so a bell in a column scrolled away
stays marked. `ui/src/lib/innertabs.ts` has the acts.

**A docked or floating pane is a tab record with a place of its own** (#930). `ui/src/lib/spaces.ts` keeps it in
`tabs` with an `aside`, after the strip's tabs, and the strip does not draw it. So it holds a tree, and every rule
that finds a pane by walking `tabs` finds it: closing, saving, the bell, undo, `ctl`. The other place it could
have stood, a list beside the trees, would have had to be told to each of them. A space is an id on the tab, and
which space is on screen is read from the active tab and stored nowhere, so whatever brings a pane forward brings
its space with it. `settle` runs inside every write to the store and keeps what the two need true: a floating
pane goes where its tab goes, and becomes a tab, with its shell, when that tab closes. With no space made and
nothing docked or floating it gives back the state it was given. `TerminalSurface` draws its boxes in the order
they were first shown and never in the order of `tabs`, because an element moved in the document loses its focus
and its scroll. No verb of `tervin ctl` makes a space, moves a pane to one, floats or docks one, or changes the
space on screen (`nothing_outside_changes_the_space_on_screen`).

**There are nine surfaces and exactly one list of them.** Terminal, Board, Agents, Review,
History, Graph, Usage, Diagnostics and Settings; `SURFACES` in `App.tsx` is
exported and the sidebar, the More menu, the palette and the surface dispatch read it rather than a
literal of their own, which is how History came to be the one surface a search could not find.
Four carry a `primary` flag, which is where in the sidebar a surface is drawn rather than a second
list: Terminal, Board, Agents and Review are rows of their own, History, Graph, Usage, Diagnostics and
Settings are in the More menu at the sidebar's foot, and the sidebar is the only navigation in the frame.
The top bar was removed by spec 048 phase 2, and its tab row before it on 2026-11-14. That phase
also took the list from twelve to eight. Specs is a view of Board, chosen by `boardView` in
`store.ts`; Runs and the Ledger are views of History, chosen by `historyView`; each mounts the
component it was as a surface and reads the commands it read. Overview is removed, Debug is
renamed Diagnostics, and Insights is renamed Usage. Spec 010 added Graph, the agent graph at full
width, whose preview is the Terminal's right-hand column. All nine are built and reachable. Usage was
the last: it carried `hidden: true` while it was not built, the owner's decision that an unbuilt
surface is not offered, and spec 011 built it from what is already recorded (the usage reports
this window's Threads hold and `ledger_recent`'s gate column), so the flag and `UnbuiltSurface`
went with it. One command was added for it after review: `work::insights_series`, which counts
the open project's verdicts, how long its board gates waited and how long its Tasks took from
first start to first finish over a window the surface names, every row it selects in exactly one
count and no stored text in the answer (`specs/011-overview-insights/review-gate.md`). A second,
`work::verdict_recent`, lists that project's verdicts newest first in History's Decisions view,
with each note and its Task's key and title, which is the record a person searches there.

**The frame is one sidebar, and what it says first is what is waiting.** `shell/Shell.tsx`
draws `shell/Sidebar.tsx`, on the vendored shadcn Sidebar, and the surface beside it. It is 256px
wide, and a 64px icon rail below 1000px of window width or where the person chose it
(`SIDEBAR_W`, `RAIL_BELOW` and `sidebarIsRail` in `App.tsx`, `railExpanded` in the store). Top to
bottom: the head, which is the window's drag region, the mark and the word "Tervin"; the waiting
slot, `design/tervin/WaitingBlock.tsx`; the four places; the problem row; Search, which opens the
palette and shows the chord bound to it; and More. The waiting slot is derived by `waitingItems`
in `store.ts`, built on `threadsNeedingUser`: a quiet outlined row reading "Nothing is waiting on
you", or a solid block in the attention colour with a count and one row per agent. It holds the
`role="status"` region that announces the count, and a row goes to that agent's pane and answers
nothing, because an answer is given where the request can be read. The problem row,
`shell/ProblemRow.tsx`, is drawn only while `problems(state)` in `store.ts` is non-empty: a
daemon the window can no longer reach, log errors nobody has seen, a remote session that ended.
A lost daemon is said there as a lost connection and never as an exit. `shell/MoreMenu.tsx`
holds the five surfaces that are not places, then Keyboard shortcuts, Documentation, Release
notes, Report an issue, the version, a newer release where the check found one, and the git identity, read through `useAbout` in
`shell/Identity.tsx`. The second live region, the sentence for a command that finished in a pane
nobody is looking at, is `shell/Announcements.tsx`. The glyphs are `shell/nav-icons.ts`, a
`Record<Surface, LucideIcon>`, so a surface with no glyph fails to compile. The status bar under
the terminal was removed in spec 048 phase 3, and `surfaces/terminal/Readouts.tsx` says where each
of its fields went: a pane's own facts to its header, the faults to the problem row, the readouts
to the focused pane's header under their switches, and background tasks, the way back from a
reveal and the inspector toggle to the right end of the Terminal's tab band. With the tab strip hidden
(`tabStripHidden`, #1007), `shell/HiddenTabs.tsx` stands under the four places and says what the strip's marks said.

**What the frame is built from.** `ui/src/components/ui/` is shadcn/ui on Base UI, vendored, and
`ui/src/design/tervin/` is Tervin's own components and the presentational half of each surface; a
surface's hook and state stay in its `ui/src/surfaces/` folder. Tailwind v4 reads the folders
and files `ui/src/design/redrawn.ts` lists, which is all of `ui/src`: a class only an unread file
uses is never emitted, and nothing says so. The two themes are `ui/src/design/theme.css`, the only
file that writes a colour of the interface's, and `applyTheme` in `store.ts` puts `dark` and
`terminal-dark` on the root. `ui/src/design/tervin/app.css` holds the page's element rules, in a
cascade layer between Tailwind's `base` and `components`. `docs/COMPONENTS.md` lists the parts and
`docs/DESIGN.md` the tokens and the rules.

**A surface is fetched when it is opened, and two are not.** The switch is
`React.lazy` per surface module under one `Suspense` boundary whose `fallback` is `null`: a
spinner claims a duration nobody has measured, and a blank surface for a frame is an absence
stated as one. Two of the nine are deliberately still in the first chunk, the Terminal and
the Board, and `app.codesplit.test.ts` holds both there with the reason written beside each.
`UnbuiltSurface` was held there too until spec 011 built the last surface it drew. Board was the surface
`store.ts` opened every launch on, which is how it came to be static; a launch opens on the
Terminal since 2026-11-14 and Board has stayed in the first chunk because the launch has not
been measured with it split out. It is still *inside* the boundary and still conditional, because what
the Terminal's second exception buys is a pane that is never unmounted and Board is unmounted
the moment somebody leaves it. Specs, Runs and the Ledger are lazy one level down: `BoardSurface`
fetches `SpecsSurface` when its Specs view is opened and `HistorySurface` fetches `RunsSurface`
and `LedgerSurface` when theirs are, which leaves Board's marker in the entry chunk
unchanged. Agents was a third exception
until phase 2c gave it a `ui/src/surfaces/` folder; it is behind an `import()` now. The Terminal
is never unmounted, so a dynamic import would move its fetch to every launch rather than
avoid it, and an unconditional child of the boundary suspends the whole switch, which would
make whatever surface was up wait on one nobody asked for. It is also *outside* the boundary
rather than inside it, and that is the load-bearing half: React does not delete a suspended
boundary's existing children, it writes `display: none` on them and draws the fallback
beside them, leaving their effects alone. A `TerminalPane` in there would keep its PTY and
lose its screen, blank for as long as the first fetch of whatever surface was opened, with
xterm measuring a box of no size while it waited.

That paragraph about React is a reading rather than a recollection, and
`a_suspended_boundary_hides_its_siblings_and_keeps_their_effects` in
`app.codesplit.dom.test.tsx` is where it was taken: a boundary with a counted child beside a
`lazy` sibling whose promise the test holds open, asserting `display: none`, one mount and
zero cleanups while suspended and the same counts after. React 19.2.8 under jsdom. It is a
characterisation test, so it fails when React changes and not when Tervin does, which is the
event this argument would have to be revisited for. `docs/PERFORMANCE.md`'s "The surfaces
load when opened" has the sizes either side and a last row whose method column says the
launch reading was not taken.

**The theme and the palette are two things, and the terminal's ground belongs to the theme unless a palette brings one.**
The theme is light or dark, and it is the workspace furniture: `theme.css` answers the root's
`dark` class with its second block of tokens, and a component never asks which one is on. A
`TerminalPalette` is the sixteen ANSI colours, the foreground and the cursor, and fifteen ship. **None
that ships carries a background**, because the terminal's ground is the theme's
`--terminal`, one per theme. One read from a Ghostty theme does (#1025), and a pane under it is drawn on that
background with the theme's text and cursor: `design/ground.ts` works out the card, the hairlines, the quiet text and
the marks, and `usePaneGround` writes them on the pane's own element, so nothing outside a pane changes. In the dark theme it is the darkest colour the theme writes, which
`the_terminal_is_the_darkest_colour_the_dark_theme_writes` in `design/theme.test.ts` measures,
compositing a translucent token over the page first. Settings' Terminal colours row can hold the
terminal dark under a light window, which is the root's `terminal-dark` class and the dark theme's
five terminal tokens. The old system had three chromes and a second, darker ground for the
alternate screen; spec 048 replaced both, and phase 8 deleted them on 2026-11-15.

A stored appearance record from before spec 048 names a chrome; `themeFromStored` in `store.ts`
maps Paper to Light and the two dark chromes to Dark, and an id it does not know to Dark with the
id handed back so the window can say so. The palette is chosen independently of the theme,
because a user whose room gets dark must not watch powerlevel10k change colour.

**The palette registry is module state, and its load order is load-bearing.** One function resolves the
fifteen and any a user registered, and it is called from `TerminalPane` and from the store, neither
inside a component, so the registry is a module-level list rather than React state. Custom palettes
are registered *before* the stored appearance record is read, because a record written before the
chrome split names no chrome and the migration derives one from the palette it was showing, so an
unregistered palette would put a light-theme user into a dark workspace on upgrade with nothing
said.

A registered palette is validated field by field rather than cast, because it comes from a file a
person can edit and a cast would let `foreground: 42` reach xterm.js and produce invisible text with
nothing saying why. Every colour must be a hex value so that every palette in the picker is
*measurable* by `design/contrast.ts`, and a custom palette may not take a shipped one's id. A stored
entry that is still a *fused* theme is brought forward rather than refused: its sixteen colours,
foreground and cursor are kept, its chrome colours are dropped, and the drop is reported, because a
background that vanishes silently is a setting somebody spends an afternoon looking for.

**Renderer fallback survives a GPU crash.** A marker is written before WebGL is created and cleared only
after a frame paints; a surviving marker on next launch steps down `webgl → dom`. Without
it, a driver crash makes the app permanently unopenable. A hidden page is given no frames, so the marker is off while
the page is hidden and back on before the frame that shows it: a pane opened behind a locked screen, and quit before
anybody saw it, is not a crash (`a_hidden_page_that_was_quit_before_it_was_seen_is_not_read_as_a_crash`).

The ladder had three rungs until xterm.js 6.0.0 and the middle one was a 2D canvas. It went because
upstream removed it rather than because it was judged unnecessary: `@xterm/addon-canvas` published
nothing from the 6.0.0 tag, its last release carries the git head of the 5.5.0 tag, and it declares
`@xterm/xterm@^5.0.0` as a peer. What the mechanism needs is a rung below the one that died, so the
loss costs a machine with a hostile driver one step instead of two and costs the invariant nothing.
A record written by an older build can still name that rung, and `lib/renderer.ts`'s `RETIRED_RUNGS`
is where a marker naming it is read as the crash it was rather than as a word this build cannot
spell.

**A pane out of sight for a minute lets go of its WebGL context, and only of that** (#927).
`ui/src/terminal/drawing.ts` disposes the addon and makes another when the layout shows the pane
again, in a layout effect and drawn at once, so its first frame is the whole one. xterm stays: it
parses, answers a program's questions and holds the scrollback, which is why nothing asks what is
running first. Each new context is marked as an attempt like the first one was, and a context
WebKit took is asked for again only when its pane is next shown.

### The command card is decorations, and what a decoration cannot do

**Since spec 049 this covers the running command only.** A finished command leaves the grid at the
next prompt and is a DOM card (the next section but one, "Finished Blocks are DOM"). Everything
below still holds for the Block that is running, and for every Block in a pane that sends no
OSC 133 marks, where nothing is released.

The v3 design drew each command as a glass card: an accent bar down its side, an 18px header row
with a role, a command, a duration and a status pill, a tinted body, a collapse, and file paths in
cyan. **The collapse is the one of those this tree does not draw**, and the second bullet below is
why. Decision 37 of the specification is *decorations first, measured, with the two-instance
variant as the second prototype*, and this is the first of the two and the one that ships: the owner
chose it on the measurements on 2026-09-13 and the second was deleted, so there is no setting between
them any more. It is `ui/src/terminal/blockcards.ts`, `BlockHeader.tsx` and `pathdecorations.ts`.

**A decoration is two unrelated mechanisms and the card uses both.** Every `registerDecoration`
makes a DOM element inside `.xterm-decoration-container`, positioned over the grid and above the
glyph canvases at `z-index` 6 or 7. A registration that *also* carries `backgroundColor` or
`foregroundColor` overrides the colour of the cells on the marker's own row, inside the renderer,
under the glyphs. `height` is read in exactly one place in xterm's tree and that place is the
element's pixel height, so it does nothing at all to the colour override: painting a card behind N
rows is N decorations on N markers, each at `width: term.cols`. The header and the accent bar are
the first mechanism; the card's fill and the cyan paths are the second.

**Four things it cannot do, and what is drawn instead — or, in one case, not drawn at all.**

- **It cannot insert vertical space.** There is no row between two buffer lines, so the header is
  drawn *over* the row the shell wrote its prompt on, which is the row `block://started` marks. The
  prompt text stays in the buffer and is still what copy, search and `serialize` return. What it
  does not stay is *visible*: `.block-card-header` is opaque `--terminal-card` across
  `width: term.cols` on the top layer, so a selection that covers the command line is painted over
  while it is drawn. The text can still be selected, copied, searched and serialised; it cannot be
  seen while the card is there.
- **It cannot take a row's height away, and that is why a Block card has no collapse.** The only
  fold a decoration can draw is a curtain: one opaque top-layer element over the rows under the
  header, in the well's own colour, with those rows still in the buffer at their full height behind
  it. So collapsing a finished command hid its output and reclaimed none of the space it occupied,
  leaving a tall empty rectangle in the well. The card carried a chevron for it until 2026-09-20 and
  no longer does: a control that offers a fold this mechanism cannot perform is fake feature parity,
  and the honest answer is the absence of the control. **This is a deliberate divergence from the
  design file**, whose chevron works because its Block is a DOM box with a height of its own. R17 in
  `.superpowers/sdd/2026-09-19-design-fidelity/rulings.md` is the ruling, and `docs/PERFORMANCE.md`'s
  section "The glass well, form C" is the measured cost of taking that box: a grid that went from
  10,011 rows to 11, a selection that cannot cross the boundary on WebGL at all, two search indexes
  where the product searches one, and vi-mode stopping at the boundary. What the deletion buys is the
  header row — nothing in it takes the pointer, so a drag that begins on the prompt row selects as it
  does with no card there.
- **It cannot carry an alpha, a gradient or a blur.** `backgroundColor` is documented as `#RRGGBB`
  only, and the renderer masks the alpha byte off regardless. The card's fill is therefore flat, at
  `--terminal-card`.
- **It has no margin to draw in.** A 3px accent bar at column zero covers the left third of the
  first character on every row of the Block, so the bar sits three pixels to the *left* of column
  zero, in the padding the pane already draws around the grid. xterm 6.0.0 removed the overflow that
  used to clip a decoration outside the terminal, and `.terminal-surface`'s own `overflow: hidden` is
  where the bleed stops.

**There is no glass anywhere, and the terminal is not on a panel.** The obvious move, once the
card cannot be glass, was to wrap the terminal in a glass panel and put the material there.
`app.zones.dom.test.tsx` walks the terminal stack's whole ancestor chain for `backdrop-filter` by
name, because a compositing pass per frame over a streaming canvas is a cost nobody has priced, and
asserts the stack carries no border, because the terminal *is* the surface rather than a rectangle
placed on a page. Spec 048 then took glass out of the product altogether:
`nothing_of_the_old_system_remains` in `design/tailwind-usage.test.ts` fails on a blur anywhere in
`ui/src`. The card's edge is its border and its header, which is as far as a decoration goes.

**Everything hangs off xterm's own markers, and the count is per row.** A marker moves with its line
through scrolling and reflow and disposes itself when the line is trimmed out of scrollback, and
`DecorationService` wires the marker's disposal to the decoration's, so a Block that scrolls out of
history takes its card with it. A marker whose `line` reads `-1` has already been disposed, which is
the state a marker registered while `vim` held the alternate screen is in the moment `vim` exits,
and `openCard` answers false for it. Two ceilings are named in the module with their reasoning:
`MAX_CARDS` at 500, which is the bound `handles.marks` has always carried, and `MAX_ROW_TINTS` at
2,000, which is an order below the range xterm's own decoration performance issues were filed at.
Past the tint ceiling the *oldest* card's rows are dropped and its header is kept, permanently: a
Block far above the viewport is still marked, and what is given up is a fill nobody is looking at.

**A path is coloured only where a string offset is a cell offset.** `pathdecorations.ts` drives
`findLinks`, the same matcher the link provider and the context menu answer with, so what is cyan is
exactly what is clickable. Spans are registered for the rows in the viewport and disposed when they
leave, a resize drops all of them because `x` and `width` are cell counts that are not re-derived
across a reflow, and a line whose cell count and character count disagree, which is any line with a
double-width character or a combining mark, is left uncoloured rather than coloured at the wrong
columns.

### The second prototype was a terminal per finished Block, and it was deleted

**`ui/src/terminal/WellB.tsx` is not in this tree.** Decision 37 shipped two prototypes of the glass
well side by side behind `appearance.wellForm` so the owner could choose on the numbers; the choice
was made on 2026-09-13 and form A is what ships. Form B, the setting, its Settings row and the four
e2e measurements that fed it were deleted in the commit *Form B is deleted, and the numbers that
chose form A stay*. Everything in this subsection is the record of a prototype rather than a
description of the product, and it is here because the numbers in `docs/PERFORMANCE.md`'s two well
sections are the reason form A is what you are reading about above: a measurement whose subject has
been deleted is worse than no measurement, so the subject is written down.

**What it was.** A finished Block became a read-only `Terminal` of its own, opened at the Block's row
count above the live shell; the header was an ordinary DOM row 32px tall rather than a box drawn
over a terminal line, and a collapse unmounted the instance, so the rows really stopped taking
height. Those two were the whole of what it bought, and they are exactly the two things a decoration
cannot do — which is why the first is still written as a cost in the decorations subsection above,
and why the second is written there as a deletion rather than as a cost.

**Nothing was removed from the live terminal's scrollback**, which was the phase's ruling and is what
decided the rest of it. The rows were *copied* into the card and left where they were, so three of
the four pane-spanning features cost that form nothing: vi-mode scrollback, the replay a reattach
writes back, and every scan that walks a pane's buffer all read the live terminal, and the live
terminal was unchanged. What it cost instead was memory, because a Block's rows were then held twice.

**The replay cost the live terminal nothing and cost the column everything.** A pane handed back by a
supervisor is written its backlog as bytes, and bytes are what the live terminal takes: 8,586 rows of
a 256 KiB replay landed in it whole. The column above it came back with **no cards at all**, because
that registry was per-window state built from `block://finished` events and a replay carries none.
`docs/PERFORMANCE.md`'s form B row (4) has the reading.

**Search was the one feature that needed code, and it was the one that form genuinely paid for.** A
match inside a finished Block is in the live terminal too, so a search that stopped there would still
report it; what it would not do is mark the card the user is looking at. So `searchInPane` ran the
live terminal's addon and then every instance's own, at one `findNext` per finished Block per
keystroke. What is left of that is `attachSearch`, which still takes a terminal rather than a pane.

**Two ceilings and a renderer ladder.** The instances rode `chooseRenderer` rather than picking a
rung, so a WebGL context per instance was the cost the measurement saw rather than one the code
dodged. `MAX_BLOCK_INSTANCES` was 50 per pane, an order below form A's card bound because a card
there was a whole terminal, and `MAX_INSTANCE_ROWS` was 200, past which the instance opened at the
ceiling and carried the rest of the Block in its own scrollback.

**Three things it settled are the product's and did not go with it.** A Block longer than the pane's
scrollback used to get neither a card, nor a header, nor a sentence, in *both* forms, which is the
silent disabled control `docs/DESIGN.md` rejects by name; that was measured at 20,000 rows into a
10,016-line buffer and fixed in both, and form A's answer (re-anchor to absolute line 0, chase the
row down at one `requestAnimationFrame` per card, and say *began before the scrollback; the last N
rows are here* in `BlockHeader.tsx`) is what the subsection above describes. The pairing this
subsection used to run on into is the second. The third is the trim evidence in
`ui/src/terminal/fronttrim.ts`, which both forms read and which form A still does.

### Finished Blocks are DOM (spec 049)

At each `133;A` on the normal buffer, the rows above the cursor line are read into cards and only
then is the grid cleared, inside the OSC 133 handler `TerminalPane.tsx` already has
(`ui/src/terminal/history.ts`). The handler's order is the design: `recordBlockEndRow`, then the
release, so the end channel has counted the command before the clear disposes its marker. A
release reads every row it is about to drop, and `no_row_leaves_the_grid_without_a_card_holding_it`
holds that at each clear over a real zsh session and over a 3,000-row replay. Form C's loss in
`docs/PERFORMANCE.md` (a reattach going from 10,011 rows to 11) cannot recur through this path.

- **Records join by ordinal.** A card is keyed by the start ordinal the pane's pairing gives its
  `133;C`, and `drawBlockStart` hands the record over with the same ordinal, so a record that
  arrives after the release lands on its card. A card whose record never came draws the screen's
  prompt rows and says it was drawn from the screen.
- **Large releases hold the parser.** More than 500 rows are read in slices with the OSC handler
  returning a promise, which xterm waits on; a resize mid-read restarts it.
- **Rows no Block owns are one card that names its source**: printed before the first prompt, a
  supervisor's replay (recording is suspended from `ptyAttach` until the replay is parsed), a
  restored session, or output no captured command owns.
- **The column lives in the grid's unused rows.** The pane is bottom-anchored, and the empty rows
  above the prompt are `HistoryColumn`'s; `anchorToBottom` writes its height from xterm's render
  callbacks. The terminal keeps every row the shell was told, so no card resizes the PTY. A
  running command that fills the pane, and every full-screen program, take the whole height.
- **What it costs.** Selection cannot cross from a card into the grid (spec Q7); the two are made
  exclusive. ⌘F searches the cards' text and then the grid (`historyfind.ts`), a regular
  expression in a thread that is ended after two seconds (`patternfind.ts`). ⌘↑ walks from the
  grid's first command into the cards. Vi-mode scrollback walks the grid only (spec Q3).
  `serialisePane` writes the cards before the grid, so a relaunch restores them as one card.
- **The body is then the store's.** Once a card's record says the command finished, the last page
  of its stored bytes takes the snapshot's place, parsed by a `Terminal` that is never opened
  (`outputparse.ts`). `block_output_page` cuts pages from the end, because a fold shows the last
  lines: at most 2,000 lines or 1 MiB, raw bytes over IPC, with the byte the page starts at, the
  count of lines above it and the colour in effect there. That prefix is written from parsed
  numbers and never copied out of the output, so it can style a page and do nothing else. The
  pages above load as an opened card is scrolled to them, and go when it is folded or left far
  behind. Output over 8 MiB is read only when somebody opens it, and its fold names the size.
- **The screen's rows stay where the store would draw less.** A page is parsed on its own, so the
  host judges the whole output before it cuts any: `OutputScan` lists the sequences known to stay
  on their own line (colour, erasing in a line, moving along one, a short OSC) and answers
  `pane_only` for output holding anything else, or a line longer than a page. A cursor-up lands by
  the pane's height and the row the command began on, which nobody stored. A Block cut at the capture limit has lost the lines the screen still
  has; and a page that will not read is said on the card. A page is an error, and not a shorter
  answer, when the spill file is gone or holds less than the command wrote.
- **⌘F reads what is not loaded.** The text of a long command is read by the page while the
  find bar is open, drawn as a card draws it and kept as text, for its last 10,000 lines, and
  stepping to a match loads the pages to it.
  The bar says "1 long command searched in part" wherever it did not look at everything.

### A Block's position comes from the shell's own marks, and the two channels that meet there

**A Block's position comes from the shell's own marks and from nothing else**, and which marks are the
shell's own is the host's answer, given ahead of the bytes. `133;C` opens a
position on the row `133;B` recorded and `133;D` closes it, both read in `TerminalPane`'s OSC 133
parser handler, where the sequence sits in the byte stream. The events on the `block://` channel say
*what* a Block is, which is its id, its command, its status, its duration and its thread, and they
never say where. That division is the whole of the pairing, and it is what `docs/research/pairing-from-the-bytes.md`
established against a real xterm before any of this was written: `133;C` and `133;D` carry four of
the five positions the phase found outright, and carry the honest partial answer for the fifth.

**Neither channel may be waited for, so both are held.** A command that finishes inside one PTY read
has its whole exchange applied before its `block://started` crosses, and the cursor by then is 31
rows past the Block's own first row, which is another command's row rather than an imprecision.
`docs/PERFORMANCE.md`'s row 2 is the other direction, with 500 events crossing seconds and thousands
of rows ahead of the bytes that named them. So whichever half arrives first is kept and whichever
arrives second draws the Block: `Handles.startPairing` and `endPairing` each hold a map of marked
rows waiting for events and a map of events waiting for marks, and at most one of the two ever holds
anything, which is arithmetic rather than a rule.

**A start meets its mark at an ordinal, and matching positionally there is forced rather than
chosen.** A `133;C` carries no Block id, so there is nothing else to match it on, and
`handle_block_events` in `crates/tervin-app/src/commands.rs` emits `BlockEvent::Started` inline in
the order `block-engine` produced it, so start event n really is the answer to mark n. A FIFO says
the same thing right up until something has to be dropped, and then it says it one Block out for the
rest of the pane's life: the bound below drops what one side is holding, and with an ordinal that
costs those Blocks their cards and leaves every later pairing exactly where it was. The counters are
also what lets a mark with no row need no placeholder. A `133;C` the shell drew no `133;B` before has
nothing to offer and is counted all the same, and its event then finds an ordinal below `marked` with
no row against it, which is "this pane read the mark and observed no row" rather than "the bytes are
still coming". `counts_a_command_start_that_carried_no_prompt_mark_rather_than_skipping_it` holds it,
and what it holds is the *next* command's row.

**A finish does not, and counting its arrivals was wrong before this phase as well as during it.**
The finish arm of that same function spawns a detached thread per Block, writes it to SQLite there
and emits `block://finished` from inside the thread, so two Blocks whose writes take different times
arrive in either order. Nothing about that order says which command ended. Pairing it by arrival gave
`printf one` the end row of `printf two`, so the first card reported four rows where it had two and
the second closed on a row above its own start and reported none, and because both counters still
ended level nothing in the pane could detect it. A finish event *does* carry a Block id, and the
start channel has already learned which ordinal that Block is, so a finish is routed through its own
Block rather than through its arrival: `EndChannel.ordinalOf` is that hop, and the two maps beside it
are the two things a finish can be waiting on, its Block's ordinal or its own end mark. The marks
themselves are still in stream order and still one end per start, which `markedCommandOpen` mirrors
from `builder.rs`, so the nth end mark is the nth command's. The rule that leaves is one sentence: a
Block's end row is the row of the end mark with its own command's ordinal, or nothing.
`gives_each_block_its_own_rows_when_the_finish_events_arrive_out_of_order` drives both arrival
orders through a real xterm.

**One Block per prompt, spent at the mark.** The shell draws one prompt per command, so a second
`133;C` with no `133;B` between them is a second command with no prompt row of its own, and a marker
registered for it would put two Blocks on one command's row. `Handles.blockOpenedOnPrompt` is that
one bit, compared by identity because `133;B` replaces the prompt wholesale and a row number would
match the next prompt drawn on a reused row of a cleared screen.
`opens_one_card_on_a_prompt_row_and_draws_none_for_the_events_behind_it` holds it.

**The row a `133;D` records is the one above the mark whenever the shell was at the start of a fresh
line.** A command whose output ended in a newline leaves the cursor on a row the next prompt is about
to be drawn on, and that row is that prompt's rather than this Block's: the card used to count it, so
its accent bar covered the next command's prompt row, and the deleted prototype's copy carried that
command's echo into its own body. Where the shell was part-way along a row, that row is the Block's last and is
taken as it is. What counts as an end mirrors `builder.rs` rather than guessing at it: `133;D`, a
`133;A` with a command open, and a `133;C` with a command open, which are the three arms that reach
`finish_command`. Two readers disagreeing about what an end is would put this channel's ordinals out
by one for good, which is why the mirror is written rather than assumed.

**Where no row was marked, none is invented, and that is now the whole rule.** A pane with no shell
integration writes no marks at all; a `133;C` with no prompt behind it opens a position with no row;
a `133;D` written with the shell at the buffer's very first row has no row above it to register on; a
mark written while a full-screen program held the grid is on a buffer no card is drawn from; a row
the scrollback trimmed is gone. Every one of those answers the same way: the card keeps the rows the
shell's own mark already sealed it at and stops growing. Nothing is measured to the cursor, because
the only other candidate for where a Block stopped is the cursor and the cursor is that row exactly
while the event beat the next command's bytes. A card missing is a gap a reader can see, and a card
anchored to absolute line 0 and counted to a later command's cursor is a lie told with confidence.
`draws_no_card_for_a_delayed_finish_whose_rows_a_later_command_has_replaced` holds it.

**Two states stop a card where it is and never close it, and it is worth writing down rather than
discovering.** A Block `on_session_end` closed writes no `133;D` at all, so its finish event is held
for the life of the pane and its card keeps saying the command is running; and a `133;D` written with
no row above it to register on records no row, so the card closes on whatever its own mark already
sealed it at. The deleted prototype drew both by serializing from the Block's own first row *to the
cursor*, and in both of them the shell has usually just exited under the command, so the cursor
really was where that command stopped. What that arm cost is that a reader could not tell such a card
from the others by looking at it: on the same arm a card could carry the row the shell drew the next
prompt on, and, where the event crossed after the next command had written, that command's rows as
well, counted into the N its header states. One arm cannot be right for both, and the honesty rule
decides which way it goes. At most one Block per pane for the first and a rare grid state for the
second, and the state is stated here and in `TerminalPane.tsx`'s module comment rather than in the
interface, because a card that says what was observed and no more is not a silent disabled control.

**Nothing is drawn from the cursor at event time, and there is no arm left that could be.** The
cursor fallbacks, the five conditions that decided when one was honest, the credits that counted how
far each channel had run ahead, and the third `BlockEnd` arm that told a released row from an unseen
one all went with them on 2026-09-13. What replaced sixteen names is the two `Pairing` records and
three functions on them, and the reason the distinction the third arm carried is no longer needed is
that a Block whose row this pane let go of and a Block whose row it never saw now get the same thing:
no card. `closeCard` takes a nullable marker for that reason, and every way of having no end row
costs the same.

**Every finish event takes its ordinal, whatever it then decides to draw.** The pairing is by
ordinal, and the counter moves where the event is answered rather than where a card is recorded, so a
draw that returned before taking it would leave that channel one behind for the life of the pane and
hand every Block after it the previous command's end row. The deleted prototype did that when the
pairing was a queue, and `clear` was the ordinary route in: `\x1b[2J` disposes the Block's own start
marker where it stands, `fronttrim` is right to refuse to call that a trim, the shell's next precmd
writes the `133;D` all the same, and that form returned on "no start and no trim" with the entry
still queued. What followed was every later Block being handed a row above its own first one, the
range inverting, and no card at all drawn from then on, silently and with nothing in the Debug feed.
The ordinal is taken in `routeBlockFinish` now, one level above `drawBlockFinish` and so above every
decision about what to draw, which is what makes that class of defect unreachable rather than
answered. **No test holds it, and none can**: with one draw path and the take above it, there is no
return left that could skip the ordinal, so the failure the case guarded cannot be produced without
first re-introducing a second draw path.
`never_re_anchors_a_card_whose_own_row_a_clear_blanked_where_it_stood` drives that same `clear`
through a real xterm for what it *can* still say, which is that the card goes and the command after
it is drawn on its own rows.

**Frames stop growing a card at the mark rather than at the event.** `sealCard` is what the `133;D`
arm calls when the Block's card is already open, and it takes the card off the grower's list there:
between the mark and the event a frame would otherwise extend the Block over the rows of the command
after it, and the shell has already said where it stops. It runs *before* the bound below is
consulted, so a card that is already open costs nothing at a crossing: sealed, it is off the grower's
list and is no longer the newest card with no end, and its finish event arrives with no row and keeps
the rows the mark gave it.
`seals_the_card_whose_end_mark_crossed_the_bound_and_keeps_the_rows_it_sealed` holds that.

**It does not cover the card that is not open yet, and that is the second half of the same rule.**
`sealCard` answers false when this command's card has not been opened, which is a start event still
crossing, and the card then opens *after* its own `133;D` has gone past. It is the newest running card
with no end from that moment, so the next command's `133;D` seals it across every row in between and
`closeCard` keeps them, which is the defect the sealing exists to prevent arriving through the door it
left open. So `openCardForStart` asks the same question from the start side: a Block whose end mark
has already been read is opened and sealed at that row in one breath, and one whose end row was let go
of at the bound is drawn no card at all, which is the answer the deleted prototype was already giving
it and the reason form A's was changed to match.
`draws_no_card_for_a_block_whose_end_the_bound_discarded_before_its_start_arrived` holds it, and it is
where the claim of the case deleted with the cursor now lives. `sealCard` reads
`Card.sealed` rather than
`Card.end` for the same reason one step on: `setEnd`'s own disposal handler puts `end` back to null
when the row leaves the buffer, so a card sealed and then erased by a full-screen program's `\x1b[2J`
or by a `CSI M`, with its `block://finished` still crossing, would otherwise look open again and take
the *next* command's `133;D` as its own end, across the rows in between. Nothing disposed its start
there, so the re-anchor guard never sees it.
`never_seals_a_card_a_second_time_over_the_next_commands_rows` holds it.

**A supervisor's replay resumes every counter at one ordinal, and resuming only some of them is a
defect that reached the tree.** The marks in replayed bytes were read by the backend the first time
round and no event is coming for any of them, so `forgetBlockStarts` lets both channels go and moves
the start counters to the higher of the two. The end counter has to move with them, because the two
number the same command. A replay that ends *inside* a command is what makes that visible: it carries
a `133;C` with no `133;D`, so the starts are one ahead, and clearing the open-command bit means no
later mark ever closes that command. The next live command then took start ordinal 1 and end ordinal
0, its finish waited for the command after it and consumed that row, and the first card reported four
rows where it had two, for the rest of the session.
`keeps_each_block_on_its_own_rows_when_a_replay_ended_inside_a_command` drives a replay cut off
mid-command through a real reattachment.

**The bound releases what a channel is holding and never the counting, which are different things.**
Both channels are bounded at `MAX_UNPAIRED_BLOCK_STARTS`, on every side: a mark waiting for its event
holds a marker and an event waiting holds a `BlockSummary`, and neither is bounded by anything else.
`EndChannel.ordinalOf` is not one of those sides and a crossing leaves it alone, because an entry
there belongs to a running command that is owed nothing; it carries the 500 the per-Block collections
around it carry. What an excessive backlog costs is those references rather than the arithmetic.
Releasing the counting as well is what let a delayed counterpart of a discarded start pair with the
marker of a command that ran *after* the reset, so a Block from before it took a new command's prompt
row: the review reproduced that with event 1 landing on command 1,026's prompt. The ordinals are
untouched at a crossing, which is the whole of the fix and is why nothing has to be counted twice to
get it. A Block whose half was released then meets an ordinal with nothing against it and is drawn no
card, on either channel and in either form. `refuses_the_counterparts_of_the_marks_it_released_and_keeps_the_rows_it_did_not`
and `does_not_hand_a_late_mark_to_a_new_command_after_releasing_the_events_ahead_of_it` hold the two
directions on the start channel, and `seals_the_card_whose_end_mark_crossed_the_bound_and_keeps_the_rows_it_sealed`
holds the end channel: the row was observed in the byte stream and the card was sealed at it before
the bound was consulted, so what the crossing released is the channel's claim on that row rather than
the row itself. The deleted prototype had a second end-channel case over the same crossing, and it
asserted the opposite outcome, no card, because it had no sealed rows to keep; it went with the
prototype, and nothing observes that outcome now, because nothing produces it.

**The Debug line says what the pane does now rather than what it might do, and it counts the queue
that overflowed.** It promised that "Blocks in flight may show their headers at the cursor", and in
the state this fires in the cursor is another command's row, so the sentence offered as a fallback
the exact defect the recovery exists to prevent. `lineFromPairingReset` now takes one of four
directions rather than two, because a pane can cross the tripwire on its command starts or on its
command ends and the line said "counted N command starts" for all four: a pane that fell behind on
its end marks reported a count of starts it had never counted, which is the same untrue sentence
again one channel over. Each of the four says what was counted and what the release costs, and it is
written once per failure rather than once per command: a pane sitting exactly at the bound crosses it
again on every command, which `Handles.pairingReported` is what stops. That flag clears the moment
both channels have counted the same number of commands, which is exact rather than a proxy for it:
two channels that have counted alike are holding nothing at all.

**N is what was retained, and the rows that went are counted nowhere**, which is the honesty rule
deciding what the sentence may say. Nothing observed a count: `Marker.dispose` sets the line to `-1`
before it fires, so a marker trimmed out of the buffer cannot say how far below zero it went, and
`api.BlockSummary` carries `output_total` in bytes and `output_truncated` as a flag, neither of which
is a row count. The retained count may be stated because it is read off the buffer.

**Not every disposed marker is a trimmed row.** The marker was registered while the normal buffer was
on, and the normal buffer is still on: both, rather than either, because
`BufferSet.activateNormalBuffer` disposes the alternate screen's markers wholesale when a full-screen
program exits, and it does that *before* it switches the active buffer, so reading only the active
buffer would be resting on an ordering inside xterm. And the buffer's own
first line went with the row, which is what `ui/src/terminal/fronttrim.ts` observes.

**That module exists because "the buffer holds every row it can" was used as the evidence and is
not.** A trim does leave the buffer full, so the test never said anything false about a trim; it says
nothing at all about the other killers, and two ordinary sequences pass it. `\x1b[2J`, which is what
`clear` writes and what a full-screen program writes as it starts, blanks each row on the grid
through xterm's `_resetBufferLine`, which disposes every marker on the row it blanks while the buffer
is exactly as full as it was. `CSI M` disposes the markers inside the deleted range and inserts a
blank line at the bottom of the scroll region, so the length is one short of full for the length of
the disposal and back at full by the next frame, which is exactly when the re-anchor runs: that is the
killer the fullness test cannot see at all. Measured at xterm 6.0.0 in jsdom, and both are now
refused: `does_not_read_a_line_deleted_out_of_the_grid_as_a_scrollback_trim` and
`never_re_anchors_a_card_whose_own_row_a_clear_blanked_where_it_stood`.

**The evidence is a sentinel marker on the buffer's first line.** A front trim is the one event that
must dispose it, since `Buffer.addMarker` subtracts the trimmed amount from every marker's line and
disposes the ones that go below zero. It is read in two places because the disposal order is not
ours to choose: marker handlers run in registration order, so a Block's marker may be older or newer
than the sentinel, and in one of those orders the sentinel's own disposal has not run yet. What is
captured inside the disposal is a pair, whether the sentinel had already gone and how many trims had
been counted, and the verdict is taken after the parse run from both halves. Fullness is still
required and is now captured at the disposal rather than a frame later, which is what refuses a
scrollback erased with `\x1b[3J` and refilled before the re-anchor frame runs. The verdict is settled
into `Card.trimmed` from a microtask and read in `reanchorCard`.

**What the sentinel cannot see is written down rather than argued away.** A parse run that trims the
front *and* erases or deletes the Block's own row is read as a trim, because the evidence is per run
rather than per row and nothing in xterm's public surface says which of the two killed a particular
marker. A deletion whose range starts at the buffer's own first line disposes the sentinel like a
trim, which needs `baseY` to be zero and so needs a buffer that is not full, which is the second
reason fullness is still asked for. And `term.clear()` disposes every marker in the buffer, the
sentinel included, *before* it shortens the buffer, so it would read as a trim; `clearPane` is its
only caller and it disposes the cards before it clears, which is where that case is answered.
`draws_no_card_for_a_running_block_whose_rows_the_pane_was_cleared_of` holds it.

**The first of those three is the marker's provenance, and it is observed where the marker is made
rather than read off the screen later.** A marked row carries the buffer it was registered on beside
itself, as `MarkedRow`, because `recordBlockStartRow` is standing in the one instant the answer is
true: `promptRowMarker` registers against whatever buffer is active when the shell's `133;B` and
`133;C` are parsed. `drawBlockStart` then takes that row's own answer and has no second source to
fall back to, since no marker is registered at event time any more, and it states the result as
`CardMeta.onNormalBuffer`. The active buffer was read at event time until 2026-09-13, and that lost a
fast TUI its card rather than misplacing one: `vim file` announces its Block a few milliseconds after
the program has taken the grid, so a normal-buffer marker was recorded as the program's own and the
eventual scrollback trim of that row was then read as a program exiting, and the card was disposed
instead of re-anchored, which is the same silent absence the paragraphs above exist to refuse.

**Deducing it from the pairing queue instead is what the observation replaces**, and the case it gets
wrong is a shell whose prompt is on the alternate buffer: a program that exits without `\x1b[?1049l`
leaves the grid claimed, the shell draws its next prompt there, and the row `133;C` queues is an
alternate-buffer row that "a queued marker is a prompt row on the normal buffer" calls a normal one.
The re-anchor is deferred to a frame, the active buffer is normal by then, and `Card.onNormalBuffer`
is the only guard left, so the card would be moved to absolute line 0 and offer other commands' rows
as this Block's last ones. A classifier running inside the disposal, which the deleted prototype's
was, survives that on the buffer type alone; a deferred one cannot, which is why the provenance is
recorded rather than deduced.

**A row marked on the alternate buffer is the fourth answer, not the first, and the well draws
nothing for that Block.** A program that exited without `\x1b[?1049l` left the grid claimed, so the
shell drew its next prompt there and its `133;C` marked a row on the program's own screen;
`activateNormalBuffer` takes that marker when the next program restores the normal screen, leaving
nothing to ask at the end. The reason this one gets no card where the paragraph above it gets a
re-anchored one is what a card here *is*: the header is a decoration on a row of the live terminal,
and a Block whose only row was on a screen the program took away has no row of its own to hang one
on. The only row available is absolute line 0, which belongs to other commands, and putting a header
there is exactly the misplacement the three conditions exist to refuse. So `reanchorCard` disposes
the card, where the argument is written beside the branch, and that Block is one the well says
nothing about rather than one it draws in the wrong place.
`never_re_anchors_a_card_whose_prompt_row_was_marked_on_the_programs_own_screen` holds it.

**The deleted prototype answered that fourth case differently, and the difference was the shape
rather than the honesty.** Its card was an element of its own, so a header and a sentence saying
where the rows were was a whole card with no row of the live terminal under it; it recorded the id in
`Handles.altStartedBlocks` at the start and drew that Block as the full-screen case every other Block
of the kind got, at a row count of zero. Zero rather than a count off the live buffer, because not
one of those rows was the Block's. That is the one thing about a Block form A cannot say and form B
could, and it is written here because it is the only place the two forms gave a *user* different
answers rather than different geometry.

**`term.clear()` is the killer that third condition cannot see, and `clearPane` is what answers for
it.** It disposes every marker and only *then* leaves the buffer at one screen, so at the disposal
the pane still looks exactly as it does after a trim; the re-anchor escapes that only because its
check is deferred to a frame, which is on the far side of the shortening. So `clearPane` disposes the
cards before it calls `clear()`. Without that, clearing a pane would re-anchor every card it held
onto rows the Blocks never wrote.

**The pane keeps the height the shell was told about.** The well's one child is the grid, so nothing
above it takes space from the terminal and a command ending does not resize it and reflow the
session. The pane's strips stay outside that box, so a strip saying what is happening to your
keystrokes does not scroll away with the output.

**Nothing here changes what the terminal shows.** The bytes reach xterm untouched, nothing is removed
from any buffer, and every row a card draws over is still there for copy, search, `serialize` and
vi-mode scrollback. `handles.marks` is unchanged and is still what Command-Up and Command-Down walk:
the card registry is a second reader of the same markers, keyed by Block id, kept apart so that a
change to how a Block is drawn does not take the chord's index with it, which is what let the losing
prototype be deleted as a directory.

### What a pane holds is on its record, not in the tree

A pane holds a terminal unless its record carries `content`, a union told apart by `kind`: `file`, with a
path, `thread`, with the id of the Thread whose conversation it shows, or `page`, a browser page (#1029). The tree orders ids and knows nothing of it, so a split, a move,
a zoom, a dock and a space needed no change. **A file pane has no session, and that is what keeps bytes
from it**: every write goes through `handlesByPane` in the window and the pane registry in the host, and
it is in neither. It has no fallback either, so a verb or a chord that needs a terminal says that the
pane shows a file and never picks the terminal beside it.

One viewer, `FileViewer` in `components/MarkdownView.tsx`, is drawn by the file panel and by
`components/FilePane.tsx`. What was read, what is unsaved and a save that is out are kept by path in
`components/openfile.ts` and `components/drafts.ts`, outside both, so one file in two panes is one text
and closing a pane does not end an edit. The session keeps the path and never the text.

**A conversation is not the agent.** `components/ThreadPane.tsx` draws the Agents surface's `ThreadPanel` for
one Thread, and closing it stops nothing. `Pane.threadId` is another thing, the agent seen running in that
pane's own terminal, and stays null. One Thread can have a box in a pane, on Agents and under the
terminals: they share a draft and one lock per box, in `lib/threadsend.ts`, so it is sent once.

`tervin-app/src/window_files.rs` is the host's half: each window says which panes show a file, a Thread or a page
and which files hold unsaved text. `list-panes` prints the first with `kind` `file`, `thread` or `page`, and `quit.rs` asks about the
second before Tervin quits or a later window closes, since either ends the memory the text is in.

### Pane layouts are tree functions

Spec 051 added directional focus, resize and move, four arrangement presets (columns are a fifth, #1030), a pane carried by
its header onto another pane or tab, and a zoom that says what it hides. Every one of them is a
pure function over the pane tree in `ui/src/lib/panes.ts`, and the store applies its answer.

**The geometry is read from the tree's fractions, never measured from the DOM.** `paneRects`
walks the tree with the unit square, dividing it by each split's shares along its direction, and
`neighbour` answers which pane lies beyond one in a direction: wholly past its edge within
`EPSILON` (fractions are sums of floats), overlapping it on the other axis, nearest first, then
the one crossing its centre line, then the most overlap, then the top-left. One function answers
focus (⌥⌘ arrows), move (⇧⌥⌘ arrows, a swap with that neighbour) and the keyboard twin of a drop.
Measuring the DOM was rejected because a pane hidden by a zoom measures zero and jsdom lays out
nothing, so the answer would depend on what is drawn rather than on the tree, and the tests would
assert a stub. `resizeToward` moves the nearest split along the axis by `RESIZE_STEP`, the divider's
own 2%, clamped as a drag is; `evenSizes` is the even-out.

**Arranging and moving rebuild the tree, and the shells survive because the tab is marked
first.** `arrange` builds side by side, stacked, a grid or main and stack from `listPanes` in
focus order, `ARRANGE_PRESETS` is the one table the palette and the pane menu read, and `movePane`
splits a target on an edge or swaps on its centre. Each goes through `normalise`, so no
single-child split or same-direction nesting survives, and each rebuilds leaves under new node
ids, which React remounts. The store calls `markReshape` before applying any of them, the same
marking a split, a swap and a detach already relied on, and that is what keeps the terminal
object, its scrollback and its backend pane id (`no_arrangement_ends_or_restarts_a_shell`, and in
the real window `no_arrangement_or_move_ends_a_shell_or_loses_what_it_printed`).

**A drag is the tab strip's gesture, and its position is never React state.** A press on an
empty stretch of a pane header starts `reorder.ts`' `beginPointerDrag`, the threshold, capture
and capture-phase Escape the strip already had; the zone is one fixed element written from the
pointer handler, a quarter-deep band per edge (`DROP_EDGE`) and the centre half for a swap, and
only the drop changes the store. HTML5 drag and drop does not reach the page while the window
takes the operating system's drag handler, below.

**A zoom ends whenever focus moves to a pane it hides.** The rule is in `setActivePane`, and
directional focus, ⌘], ⌥⌘U, a tab marker and a notification click all pass through it, so the
keyboard is never in a pane that is `display: none`. The zoomed pane's header and its tab say so
in words, with how many panes are hidden and how many of those want the person.

**A launch configuration is a snapshot with a project.** `planRestore`, through which a restored
session, a layout saved here and a committed layout all open, gives a pane to the first tab whose
tree names it, because a pane drawn in two tabs is one terminal mounted twice; every split's
shares pass through `rebalance`, so none is drawn zero, negative or infinite whatever the file
wrote. A committed layout's own path is in the `.tervin/` section above.

### The keyboard on a pane, and what a picker is allowed to send

**Unhandled keys reach the terminal.** `runAction` returns a bool and only a handled action calls
`preventDefault`, which is what keeps `vim` and `emacs` usable and why the keymap is data with
context scoping rather than a chain of `if` statements.

**Overlays take the keyboard, and the terminal gives it up.** A pane holding focus under a dialog
sends the dialog's keystrokes to the shell, and `Return` in an approval sheet would run a command
instead of answering a question about running one. `overlayOpen()` is the single guard.

**A picker fills the pane; only a sequence consented to in full submits.** Every picker puts text on a
prompt with no newline, because the command was written at one time and read at another and the
person at the keyboard gets the last word. The exception is not "some surfaces are trusted": it is
that a picker's safeguard, reading the line at your prompt before you send it, is unavailable for a
thing that cannot be read there, and then the consent moves earlier and covers the whole of what
will be sent. There are two, and a third needs an argument this good. The first is used by a workflow, a
notebook and a `.command` file shown whole on its sheet. `ui/src/lib/steprunner.ts`
runs a sequence whose second step is meaningless until the first has run, so waiting for a Return
per line would be the same sequence with the user made into its scheduler; the review screen lists
every line the run will submit, rendered by the host, and `steprunner` appends the carriage return.
Nothing else in `ui/src` does. The other is `tervin-app/src/far_shell.rs` (#994): one line of Tervin's own, about
four thousand characters in somebody else's shell, where nobody can read it. The window shows it whole, one press
sends it, and the host refuses any text but the one it showed and appends the Return itself. `writeToPane` refuses any text holding `\r` or `\n`, and any text
holding another control character (C0, DEL or C1), because a line editor acts on each as a key and a
Return is not the only key that runs the line: zsh's Ctrl-O does, measured in
`crates/terminal-core/tests/pty_roundtrip.rs`. It writes no key of its own either, DEL included,
because what a DEL erases is the receiving editor's binding and mode and Tervin cannot see either:
the completion menu types only the rest of a candidate that begins with the typed word, and refuses
one that does not with a notice rather than erase the word first. Every count of DELs it tried was
wrong somewhere in a real zsh: UTF-16 units took the space before an emoji and the screen counted
`^A` as two cells for one character, both measured in the same file, and under `bindkey '^?'
backward-kill-word` the DELs for a word of plain ASCII took the command before it, which the
pane-writes review's second round measured. A printable character is a key too, read through the
same bindings: under `bindkey k backward-kill-word` the suffix `kkX` erases the word and the
command before it, and under `bindkey k accept-line` the suffix `k` runs the line, as each would
typed by hand, observed in real zsh in the same file. A bracketed-paste frame around every fill was
tried for that and withdrawn. xterm's reading of `CSI ? 2004 h` is the last program's request, not
the current editor's: a nested zsh killed with SIGKILL leaves it on for a bash 3.2 that has no
bracketed paste, and that bash's vi-mode Readline read the frame's ESC as leaving insert mode and a
fill of `dd` as deleting the line (the review's fourth round; the transition is driven in the same
file). No terminal-side signal says which editor will read the bytes, and any byte Tervin added
beyond the text could act as a key in one of them. So a fill sends the validated printable text and
nothing else: no frame, no ESC, no Return, no control character. The text is what the person chose
to fill, and what their line editor then does with typed text, their key bindings included, is
their configuration, exactly as if they had typed it, which Tervin neither reads nor overrides. That
is the whole of what this rule claims, and each surface that types into a shell says it in those
terms, Saved Commands' parameter form included: the text is typed at the prompt, no Return is sent
with it, and the shell's key bindings apply. `ui/src/design/wording.test.ts` holds that sentence in
each surface's drawn text and refuses the outcome phrases there ("not run", "nothing runs", "unrun"
and the rest). Comments and test names on the path are held to the same contract by review, not by
that test, because a comment is also where `CLAUDE.md`'s shorthand is quoted. The first sweep, in
the pane-writes review's fourth round, missed the parameter form and some comments, test names and
`send-text`'s own sentences, which the fifth round found. The two
writers that may send a carriage return go through `submitToPane`: this one, and a
`terminal.sendText` binding whose author wrote the carriage return into it. Paste History recalls
through the pane's own paste rather than `writeToPane`, framed or not exactly as the platform's
paste would be, and holds an entry to the same test of the text first (`paneTextRefusal`),
because a paste's gate counts line feeds and nothing else.
An earlier exception, the remote shell-integration installer, wrote files on the other machine and went on
2026-09-02; `far_shell.rs` writes none; judge a new surface by the argument above rather than by precedent.

**A picture pasted into a pane becomes a path** (#979). Tervin has no channel to an agent it did not start, and
a terminal has none for a picture that every agent reads, so `tervin-app/src/hand_over.rs` makes the picture a file
and the window types its path through `writeToPane`, with no Return. Where the file goes is decided by where the
pane's program runs. On this machine it is a private file in the account's temporary folder. On a host that the
pane's own `ssh` went to it is a copy, and a copy leaves this machine, so `remote/picture.rs` first composes a sheet
with the host, its key, the new file, the size and the command line, connecting to nothing. One press sends what the
sheet says: the host composes it again, the picture's digest included, and refuses where it differs, and `set -C` there
refuses a file that exists. Where the config now leads is on the sheet; where the pane went when it connected was not kept.
Only `ssh` and a name from the person's config is repeated. An option that changes where `ssh` goes or who it is
there would have to be repeated too, and one missed is a file on a machine nobody named. A container is refused. What
Tervin cannot see it says: a pane whose place is not known gets a path on this Mac and a notice. A picture for an
agent Tervin runs takes the other way, `Attachment::Image` in `ui/src/lib/images.ts`, and only where that runtime
says it takes images: an adapter that does not refuses it before a turn is recorded, and leaves nothing out in silence.

One carriage return per step is also a claim about the *shell*. A Warp `command:` is frequently
several lines, and a newline at a prompt is accept-line to both zsh's ZLE and readline, so the
obvious write runs the first line and queues the rest. A multi-line step used to be submitted inside
bracketed-paste framing whenever xterm reported the mode on, and that reading is the same stale bit
the fills above stopped trusting: after a nested zsh killed with SIGKILL, bash 3.2's vi-mode
Readline read the frame's ESC as a key and ran text nobody listed (#223). So a step is submitted as
exactly the one line it lists and one carriage return, one trailing newline dropped (how a YAML
block scalar ends), and a sequence holding a step of several lines, a blank step, a control
character (tab included: it is completion), or a character that is not drawn as itself (U+200B, a
no-break space, U+2028) is refused before anything is written. An edit made at the approval sheet
is held to the same test before Tervin Rules is asked about it again. A heredoc step runs by hand.

### The window takes the operating system's drag handler, and what that cost

`dragDropEnabled` is **true**. It was false for most of this product's life, and both the
setting and the paragraph that justified it were changed by one bug report: *"when I drop a
file into the terminal it opens the file and I can't close it again."*

**The original reasoning was sound and its accounting was not.** With the OS handler on,
wry installs the platform's drag destination on the webview and it sees a drag before the
page does: `dragstart` fires, `dragover` never does, and every HTML5 drag inside the window
silently does nothing — which is why **reordering tabs** and **reordering the steps of a
plan** had never worked despite both being written correctly. That much was right, and it
is still true. The mechanism is `wry-0.57.4/src/wkwebview/drag_drop.rs`, and it is not
unconditional *there* — wry falls through to WebKit when the listener returns false — but
`tauri-runtime-wry-2.12.5/src/lib.rs:4819` ends its listener in a hardcoded `true`, so
there is no arrangement of this setting under which both the OS handler and an in-page
drag work. One or the other.

What was wrong was the sentence about the cost: "a file dragged from Finder no longer
raises a `tauri://drag-drop` event, and **no code in this repository listens for one**."
That describes a feature politely declining to exist. What actually happened is that
**WKWebView handled the drop itself, and its default for a dropped file is to navigate to
it** — so the single webview left the workspace and became a viewer for the file, with no
back button, no reload item, and a ⌘W that `window.rs` deliberately makes *hide* the window
rather than end the process. Every pane was still running and unreachable. Quitting and
relaunching was the only way out.

**An absent handler is not the absence of behaviour.** The platform has a default, the
default is what runs, and "nothing listens for this event" says nothing whatever about what
happens when the event fires. The setting had been weighed for what it withheld and never
for what it let through.

#### Three layers, at three distances

They answer different failures and none is a repeat of another.

`window::navigation_allowed` refuses any navigation that is not `tauri:`, `ipc:`, `about:`
or a loopback `http(s)` host. It is the only one that survives the frontend bundle failing
to evaluate at all — precisely the launch `main.tsx`'s watchdog exists for, where a drop
would brick a window that has not yet drawn the button offering to reload it. Attaching a
navigation handler requires building the window from a builder rather than letting Tauri's
startup do it, which is why the window config carries `"create": false` and why
`window::build_main` is the first statement in `setup`: four callers reach for the window by
label during startup and would find nothing before it runs.

`installDropGuard` in `ui/src/lib/filedrop.ts` cancels the webview's own handling of a drag
in the **capture** phase — capture rather than bubble because a bubble-phase guard is
reached only if nothing on the way up called `stopPropagation`, and a component that grew
such a handler would restore the navigation silently, from a file that never mentions
drops. With the OS handler on it sits idle, because the page receives no drag events at
all. It is kept because it is the thing that makes `dragDropEnabled: false` a safe setting
to return to, and it costs one function.

The OS handler itself is where the paths come from, and it is the reason the setting moved.

#### Why the page could not be the source

The first attempt kept the setting off and read the path from the page's `DataTransfer`,
on the theory that WebKit exposes a `file://` URL. It does not. A real Finder drag into a
running build produced exactly this:

```text
types: Files
files: Employment_Agreement.pdf
text/uri-list: (empty)
public.file-url: (empty)
text/plain: (empty)
```

A name, and no location anywhere. That is not a gap to route around: a filename written at
a prompt names a file in whatever directory the pane happens to be sitting in, which is
silently the *wrong* file rather than none — so `filedrop.ts` refuses a payload it cannot
resolve, and refusing it is what left the feature with nothing to insert. wry reads the
real paths from `NSFilenamesPboardType` on the way past and Tauri forwards them as
`tauri://drag-drop`. That is the only place they exist.

#### What routing costs without the API that would have done it

A `tauri://drag-drop` carries a position in **physical** pixels and no element, so
`filedrop.ts` keeps a registry of drop targets and asks which one contains the point;
`main.tsx` divides by `devicePixelRatio` first, because every question the document can
answer is in CSS pixels and on a Retina display an undivided coordinate misses everything
on screen. Not `document.elementFromPoint`, which is the obvious spelling: jsdom does not
implement it — it *throws* rather than returning null — so every test of this routing would
have had to be deleted or mocked into meaninglessness. Rect containment over a handful of
registered elements is testable; `elementFromPoint` is consulted where it exists as a veto
only, so an overlay covering a pane does not let a drop reach the pane behind it. The hover
mark is an attribute written straight to the DOM rather than React state, for the reason
scrollback is: it changes every frame of a drag.

A pane writes the dropped paths shell-quoted with **no carriage return**, which is the
picker rule; the composer quotes on the terminal route and not on the agent one, and writes
neither an `@` nor a send.

#### What that cost the two gestures that were using the drag model

The tab strip and the plan surface were both reordered by HTML5 drag, and both had to
move to pointer events. `ui/src/lib/reorder.ts` is the gesture they now share: a press
becomes a drag only after `REORDER_THRESHOLD_PX` of travel, so a click stays a click; the
listeners are on `window` with the pointer captured as well, for the reasons `drag.ts`
gives about the divider; and the item under the pointer is found by asking the container's
own items for their boxes rather than by `document.elementFromPoint`, which jsdom does not
implement and which *throws* rather than returning null. The arithmetic did not move —
`dropIndex` and the choice of axis are where they were.

**Their tests could not have told anyone this was needed, and still cannot.**
`app.tabreorder.dom.test.tsx` and `plansurface.document.dom.test.tsx` drive the gesture in
jsdom, which has no native drag layer to be intercepted, so they passed in both worlds:
before this change they were green while the gesture they name was dead in the product.
They are green now for the opposite reason, and the difference between those two states is
not something this repository can observe. The instrument is a person dragging a tab.

## Testing standard

The rule: **test against the real thing, or say plainly that you did not.**

- Real PTYs with real `vim`, `less`, `zsh`, `/bin/sh`.
- Real temporary Git repositories, not a mocked porcelain parser.
- A real `sshd` for what a remote shell's marks do, which is open no Block: `session-manager/src/sshd_fixture.rs` stands one up on loopback
  with throwaway keys in a `TempDir`, feature-gated and killed on `Drop`, and a machine that cannot run
  it skips rather than failing.
- A real Python ACP agent over a real pipe: 15 scenarios including permission denial. For ACP 2, an agent on the official
  SDK (`agent-runtime/tests/fixtures/acp_v2_agent.mjs`), so its messages are not Tervin's own reading of the protocol; the
  SDK is a devDependency pinned to one version, and the tests skip, saying so, without it or node.
- A hand-written HTTP server with real chunked SSE for the model adapter, because a framework would tidy
  up exactly the awkward framing that breaks parsers.
- The real `claude` CLI for the hook gate, behind `TERVIN_LIVE_CLAUDE=1`.
- The real provider hosts and the installed CLIs' status verbs for Model providers, behind
  `TERVIN_LIVE_PROVIDERS=1`; by default the same request is sent to hand-written servers.

Bugs found by these tests and not by review: the `permissions()` double-lock deadlock; `shutdown()`
not closing the child's stdin, leaking the agent process; command endings missing from the timeline
when nobody was watching; a cancelled model turn hanging forever when the server went quiet; partial
escape sequences leaking into Block output.

When something cannot be verified, it is written down as unverified rather than assumed: the Codex
app-server adapter was written against `codex app-server generate-json-schema` from the installed
binary, and `the_codex_app_server_contract_tervin_depends_on_still_exists` holds every name it uses
against whichever `codex` is installed, so a rename upstream fails a test rather than a Thread.

## Phase 3 added no events, and the surfaces read on demand

Worth writing because a reader arriving at a board will assume otherwise. Nothing in the work
model pushes: `tervin-work` emits nothing, `tervin-app`'s `work.rs` emits nothing, and no
`work://` channel exists anywhere in the tree. Every surface phase 3 built reads when it has a
reason to. The Board reads once on mount and again when the project changes, which is why
`projectSwitches` exists at all. Specs also reloads on that signal and the host root refresh,
clearing the old selection and rejecting its outstanding responses. Runs reads when opened.

**That is a decision the phase did not make so much as decline to make**, and the cost is
visible: a card moved by something other than this window is not on this window's board until
something asks again. The launch path is the case that will press on it first, because a Thread
it starts does emit, through the event vocabulary that already existed.

**And an event name is a bare string on both sides of the boundary, with nothing comparing
them.** `app.emit("block://started", ...)` is written as a literal in
`crates/tervin-app/src/agent_blocks.rs` and again in `commands.rs`; the window listens for the
same text written out again in TypeScript. There is no shared constant, no generated table and
no test that the two spellings match. **A typo on either side compiles, passes every suite, and
produces an event that silently never arrives.** The listener simply never fires, which looks
exactly like a thing that did not happen.

**The payload had the same gap, and that one was a defect.** The window typed both `block://` events
as a `BlockSummary` while the host sent a whole `Block`, which has its size at `output.total_bytes`,
so `output_total` was always undefined there. Both now send `BlockSummary::from(&block)`:
`a_block_event_carries_the_summary_the_window_reads` holds the emits and
`a_block_is_announced_as_the_store_would_read_it_back` holds the fields to the store's own read.

That is the same shape as the defects phase 3 kept finding in itself: two lists that must agree
with nothing binding them. It is recorded here rather than fixed because fixing it is a change
to the IPC surface and wants its own plan and review.
