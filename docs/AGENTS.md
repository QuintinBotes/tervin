# Working with agents in Tervin

A practical guide to the part that is genuinely different from other terminals.

> **Tervin v2.2.0 was the last published release.** The repository is public and built from
> source, this tree builds v2.2.0, the `curl` installer, Homebrew and the `.dmg` were removed
> on 2026-09-01, and local data formats are not stable. This document describes the code as
> it stands, including the parts that are deliberately incomplete.
> See the [status notice](../README.md#status) in the README.

## Which runtime to pick

| You want | Use | Why |
| --- | --- | --- |
| The strongest permission gate | **an ACP agent** | The agent blocks waiting for Tervin's answer. Deny actually denies, under ACP 1, which is what Tervin asks for. |
| Claude Code's own features: hooks, plugins, subagents, skills | **Claude Code (direct)** | Its full feature set, plus a hook-based gate that can refuse actions. |
| Nothing leaving your machine | **a local model** | Anything speaking the OpenAI dialect on an address you control. Tervin probes a set of loopback addresses and names each row after what answered there rather than after the port. Answers about your work; cannot act. |
| An agent Tervin has never heard of | **Settings › Agents › Add an ACP agent** | Any ACP-speaking command becomes a full structured integration. The button there reads the ACP project's registry, and choosing an entry fills the form for you to read and add; reading the list runs and verifies none of them. |
| OpenAI's Codex, asked before it leaves its sandbox | **Codex** | Held open over `codex app-server`: each command it asks to run outside its sandbox comes to you, to allow once or deny; file changes and network access it asks for are declined. What the sandbox allows runs unasked and is observed. See below. |
| A tool with no protocol at all | **a managed pane** | Full terminal fidelity, no structured events, and the Bridge panel says so. |

## Which agent a task goes to: `tervin route`

Routing rules are your preferences, written in `agents.toml`; a rule says which runtime a task
whose words match should go to, and the answer names the rule that picked it. It is not a claim
that one agent is better, and nothing ranks agents.

```toml
[[routing.rule]]
id = "debugging"              # letters, digits, -, _ and .
keywords = ["failing", "bug"] # whole words, any one of them, case-insensitive
categories = ["debug"]        # matched only by tervin route --category
agent = "codex"               # a runtime id, never a profile id
enabled = true                # the default
```

Rules are read top to bottom and the first that matches picks the runtime; with none, the
default is `default_profile`'s runtime. The profile is then yours: `default_profile` when it runs
that runtime, else the first profile in the file that does. A rule naming a runtime no profile
runs, a profile id included, is skipped and the answer says so. An unknown key, two rules with
one id, or an id, category or agent that is not a plain word makes the file a reported error,
as any typo in `agents.toml` is, rather than a rule that quietly never fires. Settings, Agent tools
says how many rules are loaded, how many of them are off and the default, and, while the file on
disk is refused, why, beside the count that is still in use. Keywords are
matched after lowercasing; `STRASSE` does not match `Straße`, and decomposed text can split a
word.

A repository may propose rules in `.tervin/routing.toml`, as `[[rule]]` tables with the same five
keys and nothing else. They are listed under the project's `.tervin/` like every committed file, and
decide only once you have enabled that directory for these exact bytes; then they route ahead of
yours, among your own profiles. A change to the file asks again, and a launch whose preview rested on
them is refused if the file or your answer changed before the agent started.

The launch window decides the same way when you open it on a Task: it opens on the routed
profile and its model, and says under the runtime line which rule or choice picked it. Picking
another profile there is your choice, and the line names the rule it set aside.

```sh
tervin route preview "Fix the failing auth tests"   # prints the agent, the rule, the binary; starts nothing
tervin route run "Fix the failing auth tests"       # starts that agent's own CLI here
tervin route run --agent claude-code "..."          # your choice; the rule it set aside is named
```

`run` starts the agent's own interactive CLI in the current directory with your terminal, the
task as one argument and never through a shell, with the profile's binary, arguments and
environment, and exits with the agent's status. Ctrl-C goes to the agent and `tervin` waits for
it. It starts Claude Code and Codex only, in the form each one's `--help` documents, checked by
hand on 2026-11-19 against Claude Code 2.1.328 (`claude [options] [command] [prompt]`) and
codex-cli 0.169.0 (`codex [OPTIONS] [PROMPT]`); no prompt was sent to either. A task beginning
with `-` is refused, because the agent would read it as an option. Started in a Tervin pane, the
agent is a bare process there: observed, not gated. Because of that, Tervin Rules rate a
command that uses a known agent CLI (`claude`, `codex exec`, `tervin route run`) High, so wherever
Tervin holds the gate it asks, unless a rule or grant of yours already answers. `preview` starts
no agent, and is rated as any other command. A profile's
`permission_mode` is not passed, so the agent runs under its own settings.

Every launch a route decided is recorded on the board, from the launch window or `tervin route
run`: which rule, which runtime and profile, the directory and when, and never the task's words,
its prompt or the keyword that matched. A run from a shell also records its exit or the signal that
ended it; a window launch records no exit, because a Thread's ending is not a process exit. You can
rate a route good, wrong agent or failed, on its Thread once it has ended or with `tervin route
rate`; a rating changes that row and nothing else, and no rule ever reads it.

```sh
tervin route history                    # the recorded routes, newest first; no task text
tervin route show <id>                  # one of them
tervin route rate <id> wrong-agent      # good, wrong-agent or failed
tervin route delete <id>
tervin route history --clear --yes      # delete them all; without --yes nothing is deleted
```

These open the board file Tervin made and change nothing else about it: with no board, or one an
older or newer Tervin wrote, they say so and stop, and `run` still starts the agent and says the
route was not recorded.

What is not built: a repository's `.tervin/routing.toml` decides nothing from a shell, because its
consent is kept in the window, and `tervin route` reads `agents.toml` alone. There is no rules row in
Settings: rules are written with your editor, and a parse error is reported where every
`agents.toml` error is.

## Codex

Offered as a profile when `codex` is on PATH, under Settings › Agents. The offer states
what Tervin can and cannot do with it *before* you accept, rather than after.

## Codex, and what it cannot do

A new Codex Thread runs over **`codex app-server`**, one process held open for the whole
Thread, with `approvalPolicy: "on-request"` and the `workspace-write` sandbox, so Codex asks
before running a command its sandbox would block. **Tervin puts each such command to you on the
approval sheet, whole, to allow once or deny**: no rule, standing grant or low-risk shortcut
answers it for you, and nothing standing is made from your answer, because here Tervin's answer
is Codex's decision. File changes, network access and wider write grants Codex asks for are
declined with the reason, because Tervin can check a path only before Codex writes it and cannot
confine where Codex then does. What the sandbox allows runs without asking, and Tervin observes
it. Observed on codex-cli 0.163.0: asked to escalate `printf 'hi' > file` out of a read-only
sandbox, the request reached the sheet, was denied, and Codex stopped without writing the file.
The gate reads as unproven in each session until Codex confirms a request you answered, and until
then the session's own permission line says the gate is installed and not yet confirmed.

When Codex relays an MCP server's question, a window that can draw it opens the same form sheet
as a sidecar, titled `<server> asks` with the name Codex reported. Send returns your values to
that server through Codex. Decline refuses the question. Closing the sheet, stopping the turn or
leaving the question unanswered for ten minutes cancels it. Tervin declines a question it cannot
draw and names any nested field in the Thread. The whole question stays on the timeline.
This relay has been exercised against the test peer and has not been observed with live Codex.

A request for wider permissions is answered with none granted and the timeline says so.
A tool's own question is refused with the reason and kept whole as unclassified.

A prompt sent while a turn runs is steered into that turn with `turn/steer`. When Codex cannot
steer it, the composer shows Codex's own refusal and nothing is queued. Stop cancels any question
still open, then asks Codex to end the turn; if the turn is still running five seconds later
Tervin ends Codex's process and the Thread says so, to be resumed. A Thread starts in
`workspace-write` or `read-only`, the two sandboxes in which Codex still asks, and
`danger-full-access` is refused by name. Codex's own hooks are listed with the session as Codex
reports them, and one that blocks is a refusal credited to that hook, never to Tervin. All of
this paragraph is exercised against a test peer speaking the protocol over a real pipe
(`crates/agent-runtime/tests/codex_app_server.rs`); on a real Codex turn, only a
refused command has been observed (codex-cli 0.180.0: it did not run), and the capability strip says
partial for the rest.

A resumed Thread is held open the same way and with the same policy, so it is gated as a new one
is. Tervin first reads where the thread ran (`thread/read`): in that directory it is a
`thread/resume`; anywhere else, such as a Task's fresh worktree, it is a `thread/fork`, so the
earlier history stays with the earlier directory and the Thread continues as the fork, which its
diagnostics name. A thread Codex cannot read is not resumed on a guess; the launch fails in
Codex's words. Observed on codex-cli 0.169.0 after one real turn
(`a_real_thread_resumes_where_it_ran_and_forks_anywhere_else`); a thread that never had a turn
cannot be resumed at all, because Codex wrote nothing for it. When the binary does not answer as an app-server it runs on
`codex exec --json` instead, and the session's diagnostics say so. `codex exec --json` prints
structured JSONL, so Tervin reads every message, command, file change and token count as data
rather than scraping a screen. That makes it a strong integration for *reading*.

**Fork into a new worktree**, in a Codex Thread's menu, copies the conversation into a new Thread
with a worktree of its own. It starts at the last commit where the original runs, under the same
profile, model, effort and sandbox. **Uncommitted changes are not carried over**, and the card says
so before you confirm. No prompt is sent, and the original conversation, Thread and worktree are not
touched. The new Thread's card names the one it was forked from. Fork is off during a turn, for a
Thread that works on a Task, and for one Tervin has no launch record of. It is refused where no
worktree can be cut, and where the rules in the original's worktree are not the committed ones. It never falls back to `codex exec`, which can only go on with the original.
A real codex-cli 0.169.0 took a fork of a real conversation and answered with a new id
(`a_real_thread_resumes_where_it_ran_and_forks_anywhere_else`); no live run has read a copy back or
sent it a prompt, so what a copy remembers is not observed and the capability is partial.

**A Claude Code Thread has the same Fork.** Tervin starts Claude Code with `--resume` and
`--fork-session`. Claude Code 2.1.358 was seen to do it on 2026-12-29: the copy had a session of its
own and remembered the original, whose file was unchanged. Tervin still checks each one itself. Before the copy starts it reads the original's transcript in Claude Code's folder; it is
refused where there is none. Claude Code makes and names the copy with its first prompt, so until then
a fork is a promise and cannot be resumed. If Claude Code then answers in the original session, or the
copy has written in the original's file when its first turn ends, Tervin stops it and says that your
prompt may be in the original. If the original is unchanged, the session's diagnostics say so and the
menu's note changes until Tervin is closed. Where the original's file grew by something else, or could
not be read, that is said instead. Permissions you granted for the session are not copied. This is
also exercised against a scripted `claude` (`crates/agent-runtime/tests/claude_fork.rs`), and
`a_real_conversation_is_copied_and_shortened_and_the_original_is_unchanged` there is the live check,
behind `TERVIN_LIVE_CLAUDE=1`. For every other runtime Fork is off, and the menu says to use Copy
context bundle.

**Shorten the conversation**, in a Thread's menu, asks the agent to replace the earlier part of what it
remembers with a summary, by the agent's own way: Claude Code's `/compact`, Codex's
`thread/compact/start`, and `/compact` for an ACP agent that announces such a command. Muse, a model
endpoint and `codex exec` have none that Tervin knows, and the menu says so. It asks first, because it
cannot be undone, and it is off during a turn. The timeline here stays whole, and says **Conversation
shortened** only when the agent reports it. Claude Code gives a token count from before, and one from
after in some versions; Codex gives none; Tervin works out neither. An ACP agent has no report for it,
so there you see its answer and nothing else. Claude Code 2.1.358 and
codex-cli 0.180.0 were each seen to do it once, on 2026-12-29, by the Claude Code check above and, behind `TERVIN_LIVE_CODEX=1`,
`a_real_codex_shortens_its_conversation_and_says_so` (`crates/agent-runtime/tests/codex_app_server.rs`).

`codex exec` is not steerable. It is one non-interactive turn: there is no channel to send
a follow-up down, and no permission request to answer, because the sandbox and approval
policy are fixed by the flags it launched with. So **Tervin Rules cannot gate Codex on
`exec`**, and the capability strip says so rather than showing an approval control that would
never fire.

On `exec`, each turn is a separate process: the first is `codex exec`, every follow-up is
`codex exec resume <thread_id>`. The conversation continues because Codex keeps its own
context: nothing is held open in between, which is why multi-turn is reported as partial
rather than supported.

That gap is why the composer asks whether a session *accepts input* rather than whether a
process is alive. On Codex nothing is alive between turns, and a composer reading liveness
started a new Thread for every prompt after the first. While a turn is running the Send
button is disabled and shows the runtime's own reason for refusing, so the one-turn limit
is read before it is met rather than met as a protocol error.

**Tervin never passes `--dangerously-bypass-approvals-and-sandbox`.** Codex's own sandbox
is the only thing between an agent and your filesystem here. Over the app-server it stays on
for a second reason: the gate only sees what the sandbox would block, so a Thread with no
sandbox would ask about nothing. Disabling it to make the integration look smoother would be
trading your safety for our convenience.

Three things the adapter is deliberately careful about:

- **Codex's `exitCode` is nullable in its own schema.** When it reports one, the Block
  shows it. When it does not, the Block keeps the outcome and shows no number rather than
  inventing one.
- **A declined command is a refusal, not a failure.** Codex's sandbox or approval policy
  stopped it, so it never ran, and the event credits Codex, not Tervin Rules, because
  claiming Tervin's gate fired when it did not would be the worst kind of wrong.

### Keeping a Codex or Claude Code Thread when Tervin closes

Settings, Agent tools, "Keep running when Tervin closes" is a switch per profile (`keep_on_quit = true`
in `agents.toml`), off. A new Thread you start in the composer under such a profile, in a worktree of its
own, over `codex app-server` or on Claude Code 2.1.295 or later, goes on when you quit Tervin. A Thread that is not kept although its
profile asks says so when it starts if you resumed it, or started it in your own files, on `codex exec` or on an older Claude Code;
a fork's and a Task's end with Tervin and do not say so. A profile with a secret by a local address is refused, because that address closes with
Tervin. One real Codex turn was seen to go on this way for a minute and to have its waiting question answered by
the next Tervin (codex-cli 0.180.0). One real Claude Code (2.1.358) was seen to finish its running command, to wait half a
minute at its next call, which the rules allowed, and to go on when a Tervin took it back. Hours, and quitting the real window, were not tried, so the
capability is Partial.

- **While Tervin is closed nothing is answered.** The agent waits at its next question. After 24 hours
  with no Tervin it is ended.
- **Claude Code waits at its next tool call, whatever it is**, also at one your rules allow without asking: it asks
  Tervin about each, and the rules are in Tervin. The tool it is running and the text it is writing go on. When you open Tervin
  each waiting call meets your rules, and only what they leave to you is put to you.
- **A Claude Code that has not asked Tervin about any tool call yet is ended at the quit**, because nothing has shown that
  its next one would wait (`disableAllHooks` in your settings turns Tervin's hook off, and doing that later, while it runs, is not
  noticed). Also one that has not answered something Tervin sent it, or whose refused call has no result yet. Resume goes on with the conversation.
- **One call can wait 25 hours in all**, with Tervin open or not. Then it is refused, and Claude Code is told that nobody answered. A real Claude
  Code was seen to wait two and a half hours on such a hook and to obey its refusal (2.1.358), and was not tried in a Thread that is kept.
- **When you open Tervin** the Thread is live again, its output from meanwhile is on the timeline at the
  time it happened, and what it asked is asked again under the rules as they are now. An "allow for this
  task" from before the quit is gone.
- **Letting go takes at most five seconds of a quit.** A Thread with an event, Block, Run or audit row that was not
  stored, or one that does not let go in time, is ended, and the next window says why.
- **Lost** means the process that held the agent is gone and nobody saw the agent end. If the agent still
  runs, Tervin names its process and does not end it; Resume and removing its worktree are refused until
  it is gone.
- **An updated Tervin goes on with the agent**, where it is put at the place of the one before. This was tested with
  two builds and a stand-in for Codex, not with an installed app that was updated. An older build that does not
  know the form the agent was left in leaves it alone and can only stop it, and so does any build with an agent
  kept by one from before 28 December 2026. A Tervin in another folder can do neither, and says which one can.
  A second Tervin beside the one that has it can do nothing to it, Stop included.
- A preview the agent was given is refused after Tervin is opened again: its token was the old
  window's.

### Starting a Codex Thread with Tervin closed

```sh
tervin agent start --profile codex --in ~/projects/app "Fix the failing auth tests"   # prints the Thread's id
tervin agent list                 # the agents kept running, and where each stands
tervin agent stop <thread-id>     # ends one that no open Tervin has; its worktree and what it did stay
```

It needs four things: Tervin closed and opened at least once before, a Codex profile with "Keep running when
Tervin closes" on, a Git project with a commit, and a rule of yours. Nobody is there to ask, so without the rule it is
refused. In the project's `.tervin/policy.yaml`, approved in Settings:

```yaml
rules:
  - name: Start Codex from a command line
    match: control
    request: start-agent codex
    effect: allow
```

- **What it asks once the command has ended waits until you open Tervin**, also what a rule of yours allows, and nothing
  tells you that it waits. With Codex's sandbox on, an agent often gets no further than its first command outside it.
  What it asks in the moment before that meets your rules as in Tervin. An MCP server's question in that moment ends the
  agent, and the command says so.
- **It ends** when you stop it, 24 hours after you started it if Tervin was not opened, or when the Mac restarts.
  A finished agent also stays until then, idle.
- When you open Tervin the Thread is there and live, as one kept over a quit is. The access mode is the profile's.
- `tervin` has to be the program of the Tervin you open. A link to it is fine; a copy elsewhere is refused and names the right one.
- The agent has the environment of the shell you type this in, which can differ from Tervin's. A `CODEX_HOME` exported
  there picks the Codex account, unless the profile sets one.
- Claude Code is refused: it is let go only after it has asked Tervin about a tool call, and this command leaves right after the prompt.
- Any other agent is refused: nothing can keep it running without a window. With Tervin open, start it there, or use
  `tervin ctl launch-task` for a Task.
- No real Codex turn has been run this way, only a stand-in for it.

## With circuit-breaker

[circuit-breaker](https://github.com/QuintinBotes/circuit-breaker) keeps a debugging session whose
phase says what an agent may do: in `OBSERVE` it reads and changes nothing. When a session is open in
the project a Thread was started in, or where the call stands, Tervin asks circuit-breaker's `cb`
before its own rules, for every agent that asks Tervin.

- **A refusal by either one stands.** circuit-breaker's refusal reaches the agent in its own words, with
  no question to you. What it permits still goes to Tervin Rules, which ask or refuse as they always do.
- **No answer is a refusal, in Tervin's name.** `cb` not found, no answer in two seconds, or a session
  file of another version refuses every call, reads included, and says which.
- **`cb` has to be on your PATH.** The plugin does not put it there: link circuit-breaker's own `bin/cb`
  into a directory that is. A wrapper script, or another program called `cb`, is not used.
- **A Thread that does not ask Tervin is not held by this.** `codex exec` never asks, and Codex over
  the app-server asks only about what its sandbox would block.
- **What you can see and do.** A running Agent's row starts with the phase, with `observed` where the
  agent asks Tervin nothing. Review's Circuit breaker section has the hypotheses, experiments, gates and
  `cb check-stop`'s answer, and only there can you acknowledge a hypothesis, interrupt or end the session. A running Agent's own copy
  with nothing uncommitted has no diff to choose, so its session is offered there by name.
- **Its log is under a Run in History, Runs**, where the session was seen while the Run's command ran and
  was still open when its log was read. Each entry reads "recorded by circuit-breaker", and one need not
  come from that Run. Nothing is drawn for a command that ended before `cb` answered or started while
  four others were being asked about, for a session that was ended, or for one whose `cb` gives it no id.
- **The merge queue asks it too.** Before a queued Task is rebased, `cb check-stop` is read in its
  worktree. `unsupported` stops the merge and says what is missing; anything else is shown on the row
  and stops nothing, and the project's own checks still run.
- **circuit-breaker's refusal says it was its own.** The row in History, Decisions has its words under
  the action, from the audit log. A row whose reason was not recorded has none, and neither has one
  whose audit entry is older than your history setting.
- **An agent's file write to the session's own directory always comes to you**, whatever a rule allows.

## Muse Code

Tervin holds one `muse serve` per Thread over its stdio (`crates/agent-runtime/src/muse/`), on your
own Muse sign-in, which it does not read. Settings, Agent tools offers a profile for it where
`muse --version` answered as Muse Code. The first run does not add one by itself. A profile's arguments
may be options only, with a value joined as `--option=value`: a bare word before `serve` is another Muse
command or a prompt, and is refused.

**What has been seen is one refused shell command, on Muse Code 1.5.5** (2026-12-29,
`specs/003-muse-runtime/research.md` R12): Muse asked, Tervin refused, Muse recorded the refusal as
Tervin's, and the command did not run. So the gate is Partial until the first request is answered in your
own session, and stays Partial on another version or protocol schema. Every session starts on Muse's
`:ask-me` permission profile, the one that was seen to ask, and in its `promptUnmatched` mode. Muse's own
default is not used: on 1.5.5 it is `:auto-review`, where an AI answers and not you.

**Not everything is asked.** Muse describes `:ask-me` as "Edits workspace and temporary files; requires
approval for protected writes, new network targets, and other restricted actions", so an edit in the
workspace can happen without a question. Your saved Muse rules settle what they allow, and Muse's approval
judge can settle a request before you do; Tervin then takes its question back and says who settled it. In
the one request seen the judge settled nothing.

**A project's own Muse files are loaded only after you agree to them.** Muse loads a project's skills,
rules and hooks, and starts its MCP servers, only when it is told to trust the workspace. **Project files
for Muse**, beside the model in the composer and on a Muse Thread, lists each file with its size and
SHA-256. Hooks and MCP servers are programs: Muse can start them with your rights, and Tervin does not ask
you before they act. If you agree, Tervin starts Muse with `--trust-workspace` in that folder, and in a
checkout it cuts from it, for as long as the files are exactly those. It reads them again at every start and
resume, and once more after Muse opened the session and before a prompt is sent. While one is changed, added
or removed, or cannot be read, your answer does not count, and the sheet names the file. Without your answer
Muse starts without the flag and the Thread says so. This answer and the one for `.tervin/` are apart: neither
gives the other. A profile, a `.tervin/` file or an agent cannot give it, and a profile that runs Muse with the
flag among its arguments is refused, whichever adapter it names. In a terminal, what you start is yours, a saved
layout of your own included.

A resumed session that Muse opens in another folder than its Thread's is ended before a prompt is sent.

The list holds `AGENTS.md`, `CLAUDE.md`, `.claude/CLAUDE.md`, `.muse/hooks.json`, `.mcp.json`, `.agents/`,
`.claude/skills/` and `.codex/skills/`, in every folder from the one Muse starts in up to the repository's
root. You cannot agree where a link leads out of the project, a file cannot be read or is over 8 MiB, there
are more than 2000 entries, the folder is not in a Git repository, or there is a Sapling or Mercurial one,
whose hooks Muse could run. **What it cannot cover**: Muse publishes no full list of what it loads; a program
a hook or MCP server names is not in it, nor a plugin installed from elsewhere; and Muse can read a changed
file again while a Thread runs. On Muse Code 1.5.5 a project's `AGENTS.md` reached the model
with your answer and did not without it; hooks and MCP servers were not tried. Trust you saved in Muse yourself
is not read here.

**Not in a container and not on another machine.** Tervin cannot yet stop a Muse container it started. On a
host nothing would be asking you. Both are refused with a sentence.

Each of these is held by a test against a peer that speaks Muse's protocol over
a real pipe: a denied stage does not run and Muse is told why
(`a_denied_shell_stage_never_runs_and_muse_is_told_why`); an allowance is for that stage once,
never for the session (`an_allowed_stage_is_answered_approved_once_and_never_for_the_session`);
an error Muse returns for an answer is recorded and never read as an allowance
(`the_four_newer_approval_errors_are_recorded_and_none_is_read_as_an_allow`). A profile or a
launch asking for another approval mode is refused with a sentence true of that mode, and so is
a profile argument that turns off the sandbox, the durable session or the approval prompts, lets a
second client in, or sets a single Muse setting (`-c`). A resumed session keeps the mode it was left
in, whatever the resume asks for, so Tervin sets the mode again and opens the Thread only when Muse
answers that it asks (`a_session_left_in_allow_all_is_put_back_to_asking_before_it_is_handed_over`).
A request shows how Muse split the command and the rule it suggests, as text: Tervin writes no rule
from it. A question is answered on its card in Agents; one nobody touches can time out, and says so.
The answer is kept as a decision once Muse has accepted it, and not before. A question whose agent is no longer
running here says so and offers no option. Muse is the only agent whose own questions Tervin answers: Codex's and
Claude Code's are refused, and the agent is told so.
Every `muse` Tervin starts runs with `MUSE_NO_AUTO_UPDATE=1`, because the launcher otherwise
checks for an update with `curl` on every invocation.

Muse's models are not read when Settings opens, because reading them starts `muse serve`. They
are read when you press **Read Muse's models**, on the Meta row under Settings, Agent tools, Model
providers. That starts `muse serve --provider echo` with
the update check off, asks it for its model list and closes it. Tervin has not observed whether
`muse serve` makes network attempts or starts anything from your Muse configuration. The list is
kept until Tervin closes, and a Thread's launch offers it.

**On the Board.** A Task can run on Muse on this Mac. Stop, Approve and Reject rest on Tervin seeing the
session end: on Muse Code 1.5.5, stopping it in the middle of a command ended the command and the background
job its script had started. A Role's permission level holds only what Muse asks about, and Muse can edit
files in the Task's checkout without asking, so a Role that may not edit is not held to that. The launch
sheet says so.

Muse's input tokens leave out the cached ones, which Muse counts inside its own figure. Where its total
does not show that, the input count is left out.

## Swarm Code Factory

Once you name an SCF server and the variable your token is in (Settings, Integrations), Board
gains an **SCF** view. It reads SCF's board, a project's specs, the approvals or one run by its
id, through your own `scf-cli` or `forge-cli`, one read per press, and draws each row as SCF's
under where and when it was read. None becomes a Task. `forge-cli` has no command that lists
runs, so a run is opened by its id.

A run you open can be followed as a Thread in Agents. Its events come from SCF's run stream and
read "gated by SCF" or "observed by SCF": they are SCF's decisions, never Tervin's. A lost
connection says the run may still be going, never that it failed, and a missing event number is
said, not filled in. Following is `Partial`: it has been tested against a recorded stream on
this machine, not observed against a real SCF server.

A followed run has no composer, no Stop and no approval in its Thread, only **Stop following**,
which leaves the run in SCF untouched.

**Answering an approval.** Under SCF, Approvals, Open draws what SCF says you must be shown: the
goal, the requirements, the change, what was verified, the risks and earlier decisions, with SCF's
whole answer as raw JSON. The buttons are the answers SCF offers and no others, and there is no
Approve where SCF says it does not have the details. One press sends one answer. Tervin reads the
gate again first and sends nothing if it is not what you were shown. It also sends which version you read,
so SCF refuses the answer if the approval changed in the moment between; Tervin then sends nothing more and asks
you to read it again. An older SCF cannot refuse that, and Tervin says so above the buttons. If no
answer comes back, it says the answer was sent and SCF's reply was not seen. SCF records the decision
and enforces it on the gates it enforces; on the others Tervin says that it holds nothing.

Where SCF would not take your answer, its reason is shown and there are no buttons. The votes SCF has are
listed, each with whether SCF counted it. An older SCF says neither, and Tervin says that it does not know.

It takes a **deciding token**, which is a second one: SCF gives no token both powers. In a browser
signed in to SCF, create a personal token that may decide, for the surface `tervin`
(`POST /auth/personal-tokens`, `{"name": "tervin deciding", "surface": "tervin", "decide": true}`), and paste it in SCF,
Approvals. Tervin keeps it in memory for that one server until it closes, you forget it, or you save
another server. Do not put it in a variable: every agent in a pane would have it.

**Starting a run.** Start in SCF, in a Task's menu, opens a sheet with all that is sent: the Task's
title, text and acceptance criteria, and `owner/name` from the project's `origin` remote. SCF runs its
gates on a task on its own board. Name none and SCF makes one from that text, in the oldest project of its
workspace; or pick the SCF task the run is for. A Task you started before has its SCF task filled in, so a
second start does not make a second one. SCF refuses a start with no task if it is an older SCF, if the token belongs
to no person, or if it has no project, and Tervin says which to do. The card then names the run as SCF's; the Task's state does not move. Until SCF's gates
pass the run has no events to follow. The token in the variable needs to be one that may start runs
(`{"name": "tervin", "surface": "tervin", "start_runs": true}`), which also reads.

**Running an SCF run on this Mac.** Tervin can be a runner for SCF: SCF queues the run, an agent you
launch here does the work, and SCF checks and delivers it. In SCF, a workspace admin first allows
runners for the workspace. The token in the variable must be one that may also register runners:
`{"name": "tervin runner", "surface": "tervin", "start_runs": true, "register_runners": true}`. Then,
under Board, SCF, Run:

1. Press **Register** once for each server. **List my runners in SCF** shows every runner you registered, from
   any machine, and removes one. SCF fails a run that a removed runner holds and does not say whether it holds
   one, so Tervin removes none while it holds a run itself. If the answer to removing this Tervin's own is lost,
   register again.
2. Paste the id of a run that has not started and press **Look at this run**. Tervin offers it only
   where SCF says it is on one repository and the open project has that repository as a remote.
3. Press **Lease it and file a Task**. SCF leases a run once, and Tervin holds one at a time.
4. Launch the Task as any other. Its text is SCF's and the launch sheet shows it whole. The worktree
   starts at the commit SCF names. A routine, a trigger or `tervin ctl` cannot launch it.
5. When the work is committed, open **SCF run and result** in the Task's menu, read the diff, and press
   **Send to SCF**. Every commit since SCF's goes, so each is shown with its own change, and a branch
   with a merge in it is not sent. Files that are not committed are named and stop the sending. **Give
   it back** ends the run in SCF as failed and sends no work. Until one of the two, the Task cannot be
   archived, deleted, approved, rejected, or given to an arena, a partner or Orbit.
6. **Ask SCF** repeats what SCF says of the run. Tervin does not say it was delivered.

While the agent works, SCF is sent each tool's name and kind, each decision, how many commits and
uncommitted files there are, and token counts and cost where the agent reports them. Messages, prompts,
commands, output and file contents are not. The commits, with their messages and authors, go only on
your press. Tervin marks an
event as gated only where Tervin Rules or you decided it.

If Tervin closes, SCF refuses to renew the lease, or you save another server, the Task says "Lease lost".
The work stays in its worktree, and SCF ends the run. SCF does not lease the same run again.

Tervin has no `tervin ctl` verb, `tervin mcp` tool, rule or trigger that answers, starts, leases or
sends anything in SCF. An agent in a pane does inherit the variable, so it can reach SCF with that token by itself, as
far as SCF lets a token that starts runs go; it cannot decide a gate with it.
Neither has been observed against a real SCF server, only against one written in the tests.

## Agents you start yourself

You do not have to launch an agent from Tervin for Tervin to know about it. Open a
pane, type `claude`, and a Thread appears: titled after your first prompt, showing
the replies, tool calls and file changes, and searchable in History › Prompts
afterwards.

This works because Claude Code announces its own lifecycle over an escape sequence
(`OSC 777;notify;warp://cli-agent`) and, when a turn ends, points at the session's
transcript on disk. Tervin reads the sequence agents already emit and the file they
already write. Nothing to configure, and no plugin to install.

**An observed session is read-only.** Tervin has no channel to a process it did not
spawn, so it cannot send a prompt, answer a permission request, or cancel a turn, and
the Thread shows an explanation instead of a composer rather than a text box that
silently does nothing. Type in the pane itself. The one thing it can do is stop and continue the
process, with "Pause idle agents" in Settings › Shell integration, off by default.

Two consequences worth knowing:

- **Tervin Rules do not gate an agent you started yourself.** The hook gate is
  installed by Tervin when *it* launches Claude Code (see below). A session you start
  by hand uses whatever settings you have configured, and Tervin only records what
  happened. If you want the gate, launch from the Agents surface.
- **Only the interactive TUI announces itself.** `claude -p 'something'` in a pane
  produces a Block like any other command, not a Thread.

**After a restart Tervin offers the session again, in Claude Code and in Codex.** A pane that comes back as a new shell
names the session and offers `claude --resume <id>` or `codex resume <id>`. "Type it" puts that at the prompt without a
Return, and nothing runs before you press it. Codex does not say its session, so Tervin looks every 15 seconds
which session files the Codex in the pane's front holds locked, by name only. It offers nothing when:

- Codex has two sessions open, as after `/new`: which one is on screen cannot be told. A crash within about 20
  seconds of `/new` can still offer the one before it.
- Codex holds none itself, as when it uses its shared background server.
- the session is in another Codex home than `CODEX_HOME` as Tervin has it, or `~/.codex`.
- Codex runs under another program, such as `tmux`, or under `node` as the npm package does. Not on macOS: nothing is known.

Any agent that adopts the same envelope is picked up the same way; nothing in the
handling is specific to Claude Code beyond the names it reports.

### Getting between the pane and the Thread

The agent is in a pane and the record of it is on another surface, so both directions
are one press and both leave the way back.

- **From the pane.** With that pane focused, **Open the Thread** on the status rail
  opens its timeline. It is drawn only for a pane that has one, and only while Tervin
  still holds that Thread — a session whose Thread has been forgotten offers nothing
  rather than a control that leads nowhere.
- **From the Thread.** **Show the pane**, under the read-only notice where the composer
  would be, focuses the pane and shows the terminal. It is absent when this window has
  no pane for that session, which is the ordinary state of a Thread read back from disk
  or one whose pane has been closed.

Either crossing leaves a **Back to …** where it lands — on the rail coming one way, in
the Thread's header coming the other — and it restores all four things you had: the
surface, the Thread that was open, and the tab and pane that were focused. It is one way
back per crossing, and it goes as soon as you choose a surface yourself.

Both routes exist only for a session Tervin can see in a pane of this window. A Thread
Tervin started has no pane at all — its agent is a child of the app, not of a shell —
so there is nothing to cross to and nothing is offered.

## A routine launches ready Tasks at a time you chose

Settings, Advanced, Routines. A routine is a name, a time, some days and an agent. While it is on
and Tervin is open, it launches this project's Tasks that are **Ready for agent** at that time,
newest first, at most ten a fire. A Task you file by hand starts out ready for an agent, so a
routine that is on will take it. A new routine is saved switched off, and so is a change to one.

- **It is your press, made without you.** Each Task launches as the Launch dialog would open on
  it, with its own Role and the agent as Settings has it, in a new worktree. Every launch can use paid
  tokens. The Ledger files it under the routine, with the git name of whoever saved it.
  Orbit's report on work you sent back is left out of its prompt, since nobody reads that first.
- **It answers nothing.** Your rules decide what its agent asks to do, as on any Thread, and what
  they leave to you waits for you. The routine gives no approval and no verdict and merges nothing.
  Only an agent that waits for that answer can be chosen: the ACP agents today. Settings says why
  each other one cannot. That says nothing about an action an agent takes without asking.
- **Some Tasks are left for you**: one that launches in a container, and one an outside tool made
  ready. The routine's row says which was refused first and why.
- **A date fires at most once, within two minutes of its time.** If Tervin was closed, asleep or
  on another project then, nothing is launched later: the row says the date was missed, and that no
  fire was recorded, because Tervin did not see why. At most a week of missed dates is recorded.
- **Turning it off stops it**, also in the middle of a fire, and so does opening another project.
  An agent already started or starting keeps running. There is no delete and no way to fire one now.

A routine is made in Settings and nowhere else. Nothing in `.tervin/` can carry one or turn one on.

## A trigger is a way a Thread starts

A trigger is a regular expression matched against a pane's output — one line at a time,
escape sequences already removed — and a list of things a match asks for. Most of them
stay inside the window: a line on the notice rail, a note written onto the Block. One
does not. **Start a Thread** and a routine are the only paths in Tervin that send text to a provider
without a person pressing anything, so each is built to be asked for rather than arrived
at.

**The asking is `attach_output`, and it travels with the action.** A `start_thread` that
does not carry it starts nothing at all, and the rail names the trigger and says why.
That is a refusal rather than a smaller version of the same action: what the action is
*for* is turning a failed command into an agent task, and a Thread carrying a prompt
with no failure in it is a different and much smaller claim wearing the same label.

What is sent is the Block the match happened in — the command and its output, as one
attachment the Thread's context list names. The prompt is the trigger author's own
words, which Tervin neither composes nor edits. The one sentence it adds is a statement
that the output was cut, when it was, because an agent reading a truncated log cannot
tell that it is truncated and would answer confidently about a build it had seen only
the end of.

**It waits for the command to finish.** The match lands in the middle of a command and a
Block's output does not exist until that command ends, so the Thread starts when the
Block closes: in the Block's own directory rather than the pane's — a `cd` in between
would put the agent somewhere the failure never was — and on the default profile,
because a trigger names no agent and choosing one here would be Tervin deciding which
provider a failure is sent to. A match in a pane with no Block to wait on, inside `ssh`
or without shell integration, has nothing to attach and is refused by name rather than
sent the matched line instead: one line is what pointed at the failure, not the failure.

**A trigger out of the project's `.tervin/` starts nothing until you enable that
directory.** It arrived with a `git clone`, from somebody you have not necessarily met.
Until then the match carries no prompt and no command at all — only the count of what
was withheld, so there is something to say and nothing to submit, and the lines
themselves stay in the `.tervin/` panel beside the pattern that would fire them. A
trigger that only reports is not held back, because saying so runs nothing and sends
nothing.

**A trigger that fires itself again turns itself off.** A trigger carries out at most ten
actions a minute, counting each command written at a prompt and each Thread launched: the
eleventh is refused and the rail says why, the trigger is switched off where it is stored,
its row in Settings says so with the minute it happened, and the audit has a row for it.
That is what a trigger whose command prints its own or another trigger's pattern, or whose Thread runs
a command that does, reaches; a build that fails ten times a minute does not. Only a person
turns it on again. A project's own trigger is held off for the rest of the session instead, because
Tervin does not write `.tervin/`.

Triggers are written in Settings › Agents › Triggers. A trigger's `run` action goes to
Tervin
Rules with the trigger as the actor rather than you, for the same reason: nobody typed
it, and an approval sheet saying a person asked for a command they never wrote would be
the wrong name on the decision.

**A `.tervin/` workflow or notebook step goes to Tervin Rules as you, and that is the
opposite decision taken for the same reason.** Nobody typed it either, but somebody read
it: a sequence is started from a surface that lists every line it will submit, and
pressing Run there is consent given in advance over the whole of it — which is also why
that is the one place in Tervin allowed to press Return for you. So the approval sheet at
step three says you asked, because you did, and the ledger files the commands under your
name. The one caller that has nobody behind it is a trigger, and it is the one that names
itself. A step's Run still says which decision let its command through.

**A step is written only where it was decided.** If the shell has moved to another directory or
host by then, nothing is written, and the run stops and names both places. It stops the same way
where Tervin sees a command running in the pane, or where that shell has not said which directory
its prompt is in. A step that changes directory itself is fine: the next one is decided for the
directory it left the shell in. The directory is the one the shell reported on the way to its
prompt, and that is the limit of this check: a `PROMPT_COMMAND` or prompt of yours that changes
directory after the report is not seen, and PowerShell tells Tervin of a command only once it has
ended, so one that is still running there is not seen either.

## Multiple accounts

Tervin launches agents as direct child processes, so a shell alias cannot be used:
an alias exists only inside an interactive shell. Profiles do the same job explicitly.

A profile sets the binary, arguments, and environment. Crucially, **a profile fully
determines which account runs**: account-selecting variables it does not set are
*removed* from the child's environment, so an ambient `CLAUDE_CONFIG_DIR` cannot decide
for you.

That has a consequence worth knowing:

> A profile that sets no `CLAUDE_CONFIG_DIR` runs the **default** account
> (`~/.claude`): not whichever account your shell aliases select.

If Tervin reports a 401 while `claude` works fine in your terminal, that is why.
Settings › Agents lists the profiles Tervin found from your aliases and config
directories; adopt the one you actually use and set it as the default. The error
message names the account it ran as, for exactly this reason.

Nothing is adopted automatically. Discovery reads your aliases by asking your shell to
list them, and that output is parsed, never executed, so a discovered profile is
*offered*.

**A profile records a key's name, never its value.** An alias is often the only place an
API key is written down, and a discovered profile carrying `ANTHROPIC_API_KEY=sk-…` would
be that key copied into a config file nobody decided to write. So the name is kept, the
value is dropped, and it is read from Tervin's own environment when the agent launches —
the offer says which variable it did that to, because a profile that stayed quiet about it
would look complete and then fail to authenticate. There is no vault and no Keychain
behind a profile: `SECURITY.md` explains why an unsigned application storing Keychain items is
a worse answer than the environment.

### A secret the agent uses and is not given

A name in `secrets_from_env` hands the agent the value: it, and everything it starts, can read it. For a tool that
takes its address from a variable there is another way, off until you set it up. In Settings, Agents, "A secret by
a local address", pick a profile and name the secret's variable (`EXAMPLE_TOKEN`), one site (`api.example.com`)
and the variable the tool reads its address from (`EXAMPLE_URL`), then paste the value. The profile keeps the
names; Tervin keeps the value in memory until you press Forget, change the profile or close Tervin.

A Thread you start in the composer, or resume, then has a stand-in in `EXAMPLE_TOKEN` and
`http://127.0.0.1:<port>` in `EXAMPLE_URL`. The tool sends its request there with
`Authorization: Bearer <the stand-in>`, and Tervin sends it on to the site with the real value. For example:

```sh
curl -H "Authorization: Bearer $EXAMPLE_TOKEN" "$EXAMPLE_URL/v1/items"
```

It reads only: `GET` and `HEAD`, no body, answers up to 4 MiB, and no redirect to another site. A refusal comes back
as 400, 401, 405, 502 or 503 with a line that starts "Tervin:". A tool whose address is fixed does not work with
it, nor does a network that needs a proxy. **This is Partial, not a wall**: an agent runs as you and may find
another copy, and it can misuse what the secret allows. [SECURITY.md](../SECURITY.md#a-secret-an-agent-can-use-and-not-see)
has the list. A narrow, short-lived token is still the best defence.

## Model providers

Settings, Model providers draws one row per provider in `agent-runtime/src/models.rs`:
Anthropic, OpenAI, Google, Meta and Local, each naming the runtimes that reach it. Aider,
OpenCode, Cursor Agent and Copilot choose a provider in their own configuration, which
Tervin does not read, so they are named once beneath the rows and inside none. A row says
whether its key variable is set in Tervin's environment (by name; never its value), which
profiles name it, and whether its CLI was found. Opening the panel sends nothing and starts
no process: the Local row is drawn from the discovery the window already ran, dated by it,
and Look again and Add a model endpoint are under that row.

**Test sends what its button says, and only when you press it.** "Test: GET
api.anthropic.com/v1/models with ANTHROPIC_API_KEY" sends one bodiless request to that host
with that variable's value in the provider's own header, read from Tervin's environment or,
where that lacks it, from your login shell for that one request. No redirect is followed and
no proxy is used. "Test: claude auth status --json" runs the CLI's own status verb instead,
with nothing sent by Tervin. What each button may do is decided by the host from the table,
and the window cannot name a host, header, variable or command.

**Connected and Signed in are different claims.** *Connected* means the provider's host
answered Tervin's request in this window, and the row says when and how many models the
reply listed. *Signed in* means the CLI said so in this window; Tervin reached nothing
itself. Neither survives the window, and a set variable or an installed CLI earns neither:
until a press, every row reads *Not tested*. A 401, a timeout and a login shell that did not
answer each read *could not establish* or *could not check* with the reason, never *No
key*, which is said only when the variable was unset where Tervin looked and the CLI is on
neither PATH. Not verified from this machine: a request to any real provider host, and
Gemini CLI's and fish's and nushell's halves (research.md R4 in `specs/009-providers/`).

## Finding the agent at all

An application opened from Finder, the Dock or Spotlight inherits launchd's PATH —
`/usr/bin:/bin:/usr/sbin:/sbin` — and not the one your shell builds. Every Homebrew,
npm-global, MacPorts and Nix install is invisible to it. A released Tervin therefore
found none of its agents and reported each as not on PATH, which was Tervin's own short
PATH worded as your mistake.

So a lookup searches twice: the PATH this process inherited, and the PATH an interactive
login shell would build, asked for once and parsed rather than executed. The same
resolution does the launching as well as the reporting — a report that finds the binary
and a launch that cannot is the same bug twice. It has four answers, and they are four
because they ask different things of you:

- **Found on Tervin's own PATH.** The ordinary case, and nothing is said about it.
- **Found only through your login shell.** Tervin names where it found it and launches
  it from there. This is what an application opened from Finder always looks like, and
  it is a fact rather than a fault.
- **Not installed.** On neither PATH, and the login shell did answer. Install it.
- **Absence not established.** Absent from Tervin's PATH, with the login shell's PATH
  unread. The note carries the shell's own failure and then says plainly that Tervin
  *cannot tell whether it is installed*.

The fourth exists because a discovery result also carries an availability flag, and that
flag covers two different claims: "it is not there" and "the search could not tell". The
distinction travels in `Located`'s own arms rather than in that sentence, and nothing
matches on the words themselves to decide whether a program is missing. What ties the
sentence to the constant it names is two tests, one in `session-manager` and one in
`tervin-app`.

An agent the probe could not reach a conclusion about is reported as **unknown**, with the
probe's own sentence, rather than as not installed. An absence Tervin observed and a
question it could not answer are different facts, and only the first is an observation.

**Settings says which of those answers each discovered runtime holds, and when it was
checked.** A row's first note is "Checked HH:MM", the full stamp in its title, taken when
that row's probe returned and never cached. Its dot reads two things together: whether the
runtime was found (located, spawned, or an endpoint that answered) and whether discovery
found it ready, so a row is *Found*, *Found, not ready*, *Not found* or *Could not be
checked*, with the reason in the title of the last. Look again counts found, not found and
could not be checked separately, so "could not be checked" is never counted as absent
(`every_discovery_says_when_it_was_checked_and_which_of_three_answers_it_is`,
`never_labels_a_row_that_could_not_be_checked_as_having_no_binary`,
`says_how_many_were_found_how_many_were_not_and_how_many_could_not_be_checked`).

## Where a Thread works

**A Thread gets a git worktree of its own.** That is what lets two agents work in one
repository at once: they edit different checkouts of the same history, so neither lands
in the other's files and neither lands in yours. The checkout goes under Tervin's data
directory — `worktrees/<thread id>` — on a branch named `tervin/` plus the first eight
characters of the Thread's id, and the agent starts at the same position inside it that
you opened the project at: a project opened at `repo/crates` gives the Thread
`<worktree>/crates`.

Two consequences worth knowing before they surprise you:

> **A worktree is checked out at HEAD.** Work you have not committed is not in it. An
> agent asked about a change you have made but not committed will not find it.

> **A worktree is kept when it holds uncommitted work.** Tervin never passes
> `--force`, so git's own refusal to remove a checkout with modified or untracked files
> in it is what stands between a Thread ending and an agent's work being deleted.

The Thread panel says which of the two arrangements a Thread got, under its title, and
the Deck names the branch on the same line as the directory. Attachments are rebased
into the worktree where the same path exists there; one that does not exist in the
checkout is left pointing where it was and named in a notice, rather than being
rewritten to a path that is not there.

**Sharing your working tree is opt-in, per Thread.** Tick *Share the project directory*
in the composer before starting one. There is one honest reason to: work in progress
that is not committed, and is therefore in no worktree. It costs the guarantee above —
another Thread editing the same files will conflict — so it is asked for each time and
never remembered.

Some projects cannot have a worktree per Thread, and each case is stated on the Thread
rather than silently shared:

- the directory is not inside a git repository;
- the repository has no commits yet, where `git worktree add -b` does not fail but
  infers `--orphan` and hands back an empty directory containing none of the project;
- the directory exists in your tree but not in the last commit — untracked, or a build
  output — so a worktree cut from the repository does not contain it. Tervin undoes the
  checkout rather than starting the agent at the top of a repository it was not pointed
  at;
- git refused, in which case git's own words are the reason shown.

**Ending a Thread is a decision, and it is taken in one place.** **Interrupt** in the
Thread header stops the turn in flight and leaves the session open for the next prompt;
⌘. is the same action. **End Thread** shuts the session down and retires the worktree,
after a confirmation that says in advance what will happen to it. A clean checkout and
its branch are removed. A dirty one is kept whole — Tervin never passes `--force`, so
what stands between a Thread ending and an agent's uncommitted work being deleted is
git's own refusal — and the notice names the path, the branch and how many files are in
it, because a kept checkout nobody can name is work nobody can get back to.

**Worktrees from earlier sessions are listed, not read.** A worktree kept because it
held work outlives the process that made it, and Review names those at the top of the
surface with their branches and paths. It does not open them: the git commands accept a
checkout this process still holds for a Thread, and accepting one on the strength of its
branch name would make the shape of a path the check. Remove one with `git worktree
remove <path>` followed by `git branch -d tervin/<id>`; git refuses both if there is work
in them, which is the same refusal Tervin relies on.

**A Board launch can also run its agent in a container.** The launch modal offers Container,
and gVisor where docker lists `runsc`, only where the probe found docker, its socket, its daemon
and the image; each segment it cannot offer says why. The container mounts the Task's worktree
at its own path and nothing else, and its preview, the Task, the Thread's band and the Ledger
row all name the tier the launch ran in. What a container does to the permission gate depends
on the runtime: an ACP agent asks over stdio, which crosses the container unchanged, so its gate
holds as it does outside; Claude Code's hook gate is a settings file, a socket and Tervin's own
executable, host paths that do not reach inside, so Container is not offered for a Claude
profile until a Claude in a container has been observed asking through Tervin. A container
limits what the agent's process can reach. It is not an approval, and nothing draws it as one.

**A Task on a host.** The launch modal's *Where it runs* lists the hosts in your own
`~/.ssh/config`; pick one and give the repository's path there. The preview shows the one line
your login shell there reads (`'sh' '-s'`) and every byte of the script `sh` reads on standard
input, the prompt included, before anything is sent. On the host the agent's CLI runs in a
worktree under `<repo>/.git/tervin-worktrees/`, cut at the commit the preview pinned, inside a
tmux session that outlives the connection. The CLI is looked for on the `PATH` an `ssh` command has
there and then in `~/.local/bin`. Tervin pushes nothing to get that commit there.

The run is **not gated by Tervin**, and the card, the preview and the Ledger say so. Tervin Rules
evaluate in this process, and an agent working while Tervin is not connected is outside it. The
CLI's own permission prompt is the only gate there, so a profile whose arguments turn it off, or can
(`--settings`, `--allowedTools`), is refused for a host. Tervin does not read the CLI's own settings on
the host, and one there can let the agent act without asking. A profile's permission mode is passed to
Claude Code, and refused for any other CLI. What happens while no one is attached is your choice per
host, under Settings, Advanced, Hosts: *Wait* (the default: a prompt holds in its pane) or *Pause the run* (SIGSTOP when the
last client detaches, SIGCONT when one attaches; a request in flight may be lost). A standing
deny-only policy is not built: it needs a reviewed design.

Nothing contacts the host again until you press Reconnect on the card. Tervin then says what the
host's tmux lists, in tmux's words: live, with the time it was asked, ended with the status tmux
recorded or that it recorded none, or the session gone with no exit observed. It connects only while this Mac still holds one of
the host keys recorded at launch, and never to a server with a key it does not know. Fetch branch brings
the committed work back as a local worktree for Review and names the files on the host that no commit
holds; an approve removes the host's worktree after the merge, never with `--force`, and keeps it, saying
why, where it is at a commit the merge does not hold or has an uncommitted file. Where the CLI can resume
(Claude Code, Codex), *Resume on `<alias>`* starts its own resume in the same worktree, and the card says
only which command it started there. A branch is fetched once, so Resume is refused after Fetch branch, and after
Send back, when the run no longer holds the Task.

If Tervin ends while it is sending a launch, the next Tervin keeps the Task claimed, moves it to In progress
unless you moved it first, and says it could not confirm that the agent started. Press Reconnect to ask the host.

Resume and Fetch branch ask the host first, and do nothing where its tmux lists a process still running
in the run's session or does not say. While either is at work, a verdict on that Task, its launch and its
deletion are refused and say why.

What needs a Thread on this Mac is not offered on a host: a Grill, a handoff to or from such a run,
an arena, and a Task made from an Unknot slice, whose confinement is a Claude Code hook here. Approve
asks for the branch to be fetched first; the project's checks and the merge queue then read the
fetched worktree, and a queued merge that lands removes the host's worktree as an approve does.

Nor is a Task whose Role asks, only plans or lacks some tools, or one with a token limit: the gates
that hold an agent to those are on this Mac, so the launch is refused and says why. Nor can a limit be
set on a Task whose run is already on a host. An effort you choose is passed to
Claude Code and Codex in the words their launches here use, and refused for any other CLI. Send back,
Reject, Archive and Delete stop nothing on the host. Unless its tmux last listed the run as ended or gone, the
answer says the run was not stopped and gives the `tmux kill-session` command that stops it.

### Two to four agents on one Task: an arena

**Start arena run**, in a card's menu, gives a Task that was never launched to two, three or four
agents at once. You choose each lane's profile, model and effort; the Role, the base and the
isolation are the same for all. Each lane is a separate agent using its own quota, in a checkout of its own on
`task/<key>-a`, `-b` and so on, and each is sent the same prompt, which the window shows once.
Lanes in containers run what a single launch in one can: not
Claude Code, and nothing there can commit, so commit each lane's work yourself before you judge it.

**Launch handoff** can go to several agents too: choose two or more lanes in its window. The Task is
taken from the Thread that holds it, which has to have ended with its work committed, and every lane
starts from that Thread's last commit with the same packet. If no lane starts, that Thread holds the
Task again. A Task has one arena, so after that it is handed to one agent.

The card shows a row per lane. When the agents are done, move the Task to Review. Review shows each
lane's changed files, how many are not committed, the last test run seen in its Thread, and what it
committed. Pick one lane; the pick is yours and is made once. Approve and Send back are then about
that lane's work. Reject needs no pick.

- **Any verdict stops the other lanes' agents** that this window holds.
- **Approve removes the other lanes' worktrees and keeps their branches.** A worktree with
  uncommitted work is kept, and the lane says so. Files git ignores go with a worktree, as they do
  for any Task, so an agent's only copy of something should not be in one.
- **Approve is of the commit Review showed.** If the lane has moved since, nothing is merged and
  Review asks to be read again.
- **Send back and Reject remove nothing.** Archiving the Task then takes the worktrees with
  nothing uncommitted.

Under each lane, each acceptance criterion says what was seen of the test it names: seen to pass or
seen to fail, in which command and when, or not seen. Tervin reads that from the output of `cargo`,
`jest` and `pytest` run by that lane's agent. It does not say the criterion is met, and does not
look again after a later change. A line that also runs something else that prints, `npm test` and a
script are not read, so their tests are "not seen".

**Ask a judge**, below the lanes, gives you another agent's opinion before you pick. The sheet shows
the whole message first: the Task's title, its criteria and each lane's committed diff. Nothing is
sent until you press Send. A judge has no tools, so it can read nothing else and change nothing, and
only a profile that runs Claude Code can be one, because that is the only agent whose calls Tervin
can refuse before they run. It runs under that profile's account, settings and model, without its
extra arguments. Claude Code adds its own system prompt, your user-level `CLAUDE.md` and
your hooks' output, which the sheet says and does not show. The answer is drawn with who gave it and
the commits it was sent. It picks nothing.

The project's checks run on the lane you pick, once you pick it, and not at all for lanes in
containers, whose code is not run on this Mac. Until then no check has run on any
lane, and no lane's agent is held to one.

If Tervin quit while an arena was starting, its card may be back in To do. **Move to In progress**, in
its menu, does that without another launch; then move it to Review.

A Task takes one arena. After a Send back it is launched again as any other Task is.

## Choosing a model and an effort before a Thread starts

The composer carries a model picker, a reasoning-effort picker and a start mode, and
every option in them comes from the adapter rather than from a list written in the
interface. A runtime that offers none shows no picker at all. Where each list comes from
differs by runtime:

- **Claude Code's are written in its adapter**: model aliases, and one list of efforts
  that applies to every model.
- **Codex's are read from the installed CLI.** Discovery runs
  `codex debug models --bundled`, which renders the catalogue the binary ships and
  contacts no provider. Each model carries its own efforts, because `gpt-5.6-luna` takes
  `max` and `gpt-5.5` does not
  (`a_codex_model_carries_the_efforts_the_catalogue_lists_for_it`). When the read fails
  the list is cleared instead of kept, and the reason is a note on the runtime in
  Settings (`a_failed_catalogue_refresh_explains_itself_and_removes_stale_choices`).
- **A local endpoint offers the models its `/v1/models` probe observed, and no efforts**
  (`discovery_reports_the_models_the_server_actually_has`).
- **ACP has no model selector in the protocol**, so the capability strip states the
  absence rather than a control being drawn that could not work.

Codex and a local endpoint have no list until discovery has read one. A Thread started
before that, or after a failed read, runs on the profile's model, or on whatever the
runtime picks for itself when the profile names none. Switching profile clears whatever
was selected, because an alias one runtime understands means nothing to another.

**An empty list says why, in the picker's place.** Each adapter that reads its list writes
its own sentence for an empty one: that discovery has not run yet, that it is being read,
the failed read's reason, or that an endpoint answered with no model loaded. The composer
and the Board's launch modal draw it where the picker would be, never nothing
(`before_discovery_has_run_codex_says_its_catalogue_has_not_been_read`,
`an_endpoint_nothing_answers_at_says_so_where_its_models_would_be`,
`states_the_runtimes_own_reason_for_an_empty_model_list_rather_than_nothing`). An endpoint
is named in those sentences by its origin, `scheme://host[:port]`, because a key can sit in
a configured path or query.

**A Task launched from the Board chooses an effort too.** The launch modal offers the
chosen model's own efforts, or the runtime's where the model carries none, and the host
checks the same rule at the preview, again at submit against the catalogue as it is then,
and on the composer's and a handoff's launch, refusing before anything starts
(`the_effort_shown_in_the_preview_is_the_one_the_runtime_receives`,
`an_effort_withdrawn_from_the_catalogue_after_the_preview_is_refused_and_nothing_starts`,
`an_effort_the_runtime_does_not_offer_is_refused_before_the_packet_is_taken`). An effort
reaches a runtime only as a lower-case word
(`an_effort_outside_the_token_syntax_never_reaches_codex_argv`).

**The top bar names no model for a runtime that cannot be told one.** An ACP agent reads
its own configuration, so the default-agent chip leaves a profile's model out for it and
ends its title with the adapter's reason
(`omits_the_model_for_a_runtime_that_declared_it_cannot_choose_one`).

**They are launch flags, so they apply to the next Thread rather than the one running.**
The pickers stay visible while a Thread works, with *next Thread* beside them. They were
once hidden instead, and the effect was that the one moment the model picker could not
be reached was while watching a Thread run on the wrong model.

**The empty choice is a real choice.** It means whatever the profile and the CLI's own
configuration already select — not an empty flag — and it is how a Thread runs on the
account's own default without anything being overridden.

Models are offered as aliases, because that is what the CLI documents them as and it
resolves each to whatever is current; a pinned dated identifier would ship a list that
rots into quietly running the wrong model rather than into an error. The alias is not
what runs, so the composer's profile line shows what was asked for beside what actually
answered, and the difference between them is what it costs. Effort is the opposite case
and its list has to be exact: an unrecognised value is a warning rather than an error,
so the CLI falls back to its default and runs anyway, and a typo would produce a session
that looks like it is running at the effort you asked for and is not.

**Start mode is offered before launch because plan mode can only be chosen there.** An
agent proposes a plan by calling `ExitPlanMode`, and it does that to leave plan mode, so a
Thread launched in auto produces one *that way* only if the agent enters plan mode itself: the
tools for both are in the list of a session whose permission prompts Tervin answers. Four modes
are offered:
Plan, Auto, Accept edits and Manual. `bypassPermissions` is deliberately not among them —
Tervin will not present a one-click way to disable every check, because that cannot be
reconciled with telling you your actions are reviewable.

**There is a second route to a plan, and its condition is a directory rather than a
mode.** A Thread that was not started in plan mode still writes its plan down somewhere,
and on Claude Code that somewhere is the CLI's own plans directory: `~/.claude/plans`, or
the `plans` directory under whatever `CLAUDE_CONFIG_DIR` the profile sets, so the plans
directory follows the profile rather than the machine. A `Write` landing in there is read
as a plan being proposed, and the file's markdown is what the Plan surface shows — as the
agent wrote it, with no steps taken out of it, because a numbered list Tervin split out
would be a structure the agent never stated. Nothing is gated on it either: the file is
already on disk by the time Tervin sees it, so the Plan surface shows the text rather than
an approval for something that has already happened.

Two things that route does not reach, and the Plan chip says both rather than leaving them
to be found: **a plan written anywhere else is not a plan Tervin can see**, and a plan
edited into place rather than written is not one either — an `Edit` puts the old and new
strings on the wire and not the file, so one hunk is all there is to build an event from
and presenting that as the plan would be worse than showing nothing. That is why plan mode
is reported as partial rather than supported, and why the chip carries both conditions in
its own note rather than a mark you have to interpret.

## Seeing an agent's reasoning, where there is any to see

Effort is what a runtime is *asked* for. Whether it hands over the words afterwards is a
separate question, it differs per runtime, and the answer is a capability —
`reasoning_text` — rather than a control that is always drawn and sometimes works.

| Runtime | Level | What you get |
|---|---|---|
| ACP agents | **Partial** | The agent's own thought passages, as it sends them. No ACP agent has been seen sending one yet, so the control is there with that caveat; an agent that sends none produces a Thread with no reasoning in it, which is different from a control that cannot work. |
| Codex | **Partial** | A summary of its reasoning rather than the whole of it. The control is there and the caveat travels with it, because a summary read as a full chain is a claim nobody made. |
| A local model | **Partial** | Whatever the server sends apart from the answer, in `reasoning` (Ollama, seen with qwen3.8 on 2026-12-31) or `reasoning_content` (read, not yet seen from a real server). It is never sent back to the model. A server that sends neither leaves nothing to show. |
| Claude Code | **Unsupported** | A count and never the words. The Thread reports how many reasoning tokens were produced, above the composer while a turn runs; there is no reasoning control, and the reason stands where it would have been. |
| A command in a pane | **Unsupported** | No adapter, so nothing is structured enough to be reasoning or anything else. |

**The Claude Code row is an observation, not a reading of its documentation.** A live
`claude` 2.1.241 run at `--effort max` with `--include-partial-messages` produced a
`thinking` content block, 31 `thinking_delta` events and a `signature_delta` — and every
one of those deltas carried `"thinking": ""` alongside a running `estimated_tokens`. The
assembled block was empty too. So the runtime discloses *how much* it thought and never a
word of it, and Tervin says so rather than offering a control that opens an empty panel.

If a future version starts filling those blocks in, the text arrives with no adapter
change: `thinking` blocks are already parsed into reasoning messages. What has to change
is the capability line — and only after somebody watches it happen, which is the rule
everywhere else in this document.

## One turn at a time, and where your next prompt goes

`concurrent_turns` is the narrow question of whether **one session** will work on a
second turn while the first is still running. It is not the question of running several
Threads at once: Threads are separate processes or connections that share nothing, three
of them on three runtimes are driven simultaneously in the tests, and the worktrees above
are what keep their files apart. This is the smaller limit inside one of them, and every
runtime Tervin adapts but one reports it as unsupported for a reason of its own.

Under ACP 1 a prompt sent mid-turn is refused rather than queued, because queuing would
reorder the conversation. A local endpoint refuses because the conversation Tervin would
send is missing the reply that has not finished arriving. Codex on `exec` refuses because
each turn is a fresh `codex exec resume` of the same thread, so two at once would be two
processes resuming one conversation.

Codex over its app-server is the one that reports partial: a prompt sent mid-turn is steered
into the running turn, which is one turn taking more input and not two turns at once, and
Codex may refuse it.

Claude Code reports it unsupported as well and its reason is not a refusal: a prompt sent
while it is working is written onto the same input stream and joins the conversation.
Nothing is held there, and the prompt goes through.

Where it *is* a refusal, **Tervin holds the prompt itself** and sends it when the turn
ends. The Send button reads *Hold*, and the runtime's own sentence for refusing is on
screen beside the control rather than behind it, because a disabled button is a silent
no. Everything said about a waiting prompt names Tervin as the one holding it and never
the agent — which is precisely why it can still be cancelled: the runtime has never been
told it exists.

**Steering a running turn is a capability of its own, `steer`.** Where a host can take a
prompt into the turn it is running, the composer's placeholder reads *Steer the running
turn* and the send chord puts the prompt there, naming the turn: Codex over its app-server
with `turn/steer`, and Muse the same way. Each is partial until the
host has taken one in that session and supported for the rest of it: Codex by accepting the
`turn/steer`, Muse by reporting the prompt as steered
(`a_steer_lands_in_the_running_turn_and_the_capability_rises_only_after_the_host_said_steered`).
Both are exercised against test peers over a real pipe and neither against a real turn.
Nowhere else is the word drawn
(`the_placeholder_names_what_the_send_chord_does_and_never_offers_a_steer_that_queues`).
Claude Code's composer says the prompt goes into the same conversation without stopping the
turn. One was seen read in the running turn, on Claude Code 2.1.358
(`a_mid_turn_prompt_to_claude_is_answered_and_when_is_recorded`), so `steer` is partial there. It
stays so, because Claude Code does not say when it reads a prompt: Tervin cannot tell whether the
next one changes the turn or follows it, and interrupting is the way to be sure. ACP
version 1, `codex exec` and a model endpoint cannot take a prompt into a running turn at
all, and Tervin holds it as above. Which of the two a prompt gets is decided in one place,
`agent_runtime::runtime::dispatch_prompt`, so no host is sent a steer it did not declare
(`a_prompt_to_a_host_that_cannot_steer_is_sent_as_a_prompt_and_never_as_a_steer`).

### A Thread longer than the window holds

A Thread's panel holds its newest 5,000 events. Of older ones it leaves out only messages, command
output and the like, says how many are not shown, and reads them back a page at a time when you press
**Show earlier events**
(`asking_for_earlier_events_loads_the_page_above_and_says_when_there_are_no_more`). Requests, plans, tool
calls and costs stay, so nothing that waits on you is among what was left out. Events the history
retention setting removed cannot be read back, and the window says so.

## Reading the permission status

The Thread panel states who decides. There are four states and they are not
interchangeable:

**"Tervin Rules gate this Thread"**: a gate has fired. A refusal stops the action
before it runs.

**"…installed but not consulted yet"**: a gate is configured and unproven. Treat
approvals as the runtime's own until the first tool call arrives. Tervin will not claim
a gate on the strength of configuration, because a settings file that failed validation
is silently ignored.

**"Provider-native approvals"**: the runtime decides. Tervin shows what is proposed and
can stop the session, but does not gate individual actions.

**"Nothing to approve"**: a model endpoint. It cannot act.

A **Muse** Thread starts as "installed but not consulted yet" and
reads as gated only after Muse records a person's decision as the one Tervin sent, on the Muse
version and schema Tervin was tested on. A request Muse's own saved rules or its approval judge settle
is shown as Muse's decision, "allowed by Muse's saved rules, not by Tervin", and never as
Tervin's.

A risk chip marked **"observed"** means Tervin classified the action but could not
prevent it. That distinction is the whole point; nothing in the interface blurs it.

### Answering from the notification banner

On macOS, an agent's held action also arrives as a banner carrying **Deny** and **Open
thread**. Deny is the same gate as the sheet's: the same Rules classification, the same
audit row. There is no Approve on the banner or in the menu bar extra: each shows only
the action's first line (marked when more follows), and a banner's body can be hidden
entirely, so you approve in Tervin, where the request is in front of you. **Swiping a
banner away decides nothing**: the request stays waiting, and the notice rail says so
when you come back. Where Tervin could only observe the action, the banner reads
**Action observed** and says that answering does not undo it.

Only an agent's request is posted. A command you typed, or one a trigger asked for, is
answered in the window you are already in. Delivery works from the built `Tervin.app`
and not from `pnpm app` — Settings → About → macOS states that in the row.

### Requiring a fingerprint on the serious ones

Settings → About → macOS → Security and system has a switch: **Touch ID for high-risk
approvals**. It is off, and turning it on puts a Touch ID prompt in front of any approval
Tervin classified **High** or **Critical** — `sudo`, a force push, a production target, a
destructive migration. It sits in the one decision path every approval runs.

Nothing else changes. **Deny never asks**, so refusing an action can never be the thing
that fails. A prompt you cancel **decides nothing**: the action does not run, no audit
row is written, and the request is still waiting for you to answer it again. And a Mac
that cannot ask — nothing enrolled, or biometry locked out after too many attempts —
**refuses rather than approving**. Either way the approval sheet says so.
The row in Settings carries what the machine itself reported, and the switch there is how
you turn the requirement back off.

### How long an agent waits for you

An action that needs a person **holds the agent** rather than refusing it. What differs
between the routes is how long it can be held, and the difference is the runtime's rather
than Tervin's.

An **ACP agent** under version 1 is blocked inside `session/request_permission`, which the protocol gives
no timeout on, and Claude Code's **`can_use_tool` bridge** is a control request the
runtime waits on over stdio. Both wait for as long as you take: go and read the diff, and
the answer you give is the one the agent gets. What Claude Code asks there is yours to allow
once or deny. A deny rule, a Role that lacks the tool, circuit-breaker or publish-guard can
refuse it before you, and a tool on the control socket can deny one that waits; no allow rule or
earlier approval allows it. If the agent withdraws the question or its session ends first,
nothing is allowed, and an answer given after that says it was not delivered. Tervin Rules
answer an ACP request on their
own only when the agent labels it `execute` and its command line is one Tervin can read. Any
other, such as an approval `scf-cli acp` relays from Swarm Code Factory, comes to you to allow
once or deny: only a deny rule answers it without you.

A **Codex** command request over its app-server waits the same way. Tervin sets no timer on
it, and whether Codex gives up on a request by itself has not been observed. Stop, or closing
the Thread, answers an open request `cancel`: an answer nobody gave is never sent as an
allowance.

A **Muse** approval waits the same way: Muse starts no timer on it, and Tervin sends nothing
until you answer. Quitting Tervin with one open decides nothing; the request stays parked in
Muse's own session, and the row says "unanswered; parked in Muse session …". Muse's schema says
a resumed session asks again; no session has shown that yet. A Muse **question** is different:
one with a countdown settles as timed out if nobody engages with it, and that can happen while
the window is closed, before its card is drawn, or while it is on screen and untouched. Tervin
records that as **timed out, unanswered**, never as your answer and never as consent, and stops
the countdown only when you first interact with the card.

The **hook** cannot wait that long, and how long it can depends on the release. On Claude Code
2.1.295 or later its timeout is sixty seconds and a hook that runs out blocks the call, so Tervin
holds the call for fifty-eight and a half seconds: long enough to read the command at the sheet.
On an older release the runtime gives up on the hook after five seconds and treats a hook that has
not answered as a non-blocking error, which would let the call through, so Tervin holds it for three
and a half seconds and answers before that happens. When the hold runs out Tervin **denies the
call** and the agent is told nobody answered in time. On an older release that denial has a
second and a half to arrive; a machine slow enough to miss that lets the call through, because
the runtime treats the late hook as no answer. Nobody answering is **not** recorded as a refusal:
the audit row says the request went unanswered and the request stays in the pending set. A
retry is a new request: answering the old one with a grant for the task or the workspace is what
lets the retry through without asking again.

**An agent's request cannot be edited.** No runtime can be handed a different command, so the sheet
draws the line read-only and the host refuses an edit, whichever route asked: the request stays
waiting for an answer it does take. A line a workflow, a notebook or a trigger is about to run can
be. Editing it **denies the original**, which is in the audit log as denied before the edited line is
put to Tervin Rules as a line of its own: nothing you allowed about the first one answers for it. If
that denial cannot be written, the edited line goes nowhere and Tervin says why.

### What "for this workspace" covers

An approval **for this workspace** is a standing grant for one exact command line, from one
runtime, in one place, and it ends when Tervin restarts. The text must match byte for byte:
approving `rm -rf 'build  cache'` does not answer `rm -rf 'build cache'`, because the two delete
different directories. The place is the Thread's own worktree, when Tervin gave it one and the
request stands inside it, or else the project root, whichever holds the directory the request
stands in once links are resolved. Inside that place the grant is broad, and on purpose: it
answers every Thread of the same runtime, since Claude Code is one runtime however many Threads
it has, in every directory under the root, so `rm -rf build` approved in `frontend/` also
answers `rm -rf build` in `backend/`. It never answers the same text in another project, from
another runtime, or for a command of your own, and a grant you give for your own command never
answers an agent. A request whose place Tervin cannot tell — no working directory, a directory
outside the project the window names, or one reached through a link that lands outside it — is
not offered "for this workspace" at all: it can be approved once, or, inside a Thread, for the
task.

### A Role's permission level

A Role can hold the Threads launched under it more strictly than your rules do, and never less.
Settings → Advanced → Roles offers three levels. **As the rules say** adds nothing. **Ask** puts
every action that is not a read to you, each time: no allow rule or earlier yes answers it. **Plan
only** denies every change, and asks you before anything is fetched. What your rules deny stays
denied with its own reason. The level is fixed when the Thread is launched and shown beside its
Role, so editing the Role changes the next Thread and not that one.

A Role's instructions are the last part of the launch prompt, word for word, so you read them in the
launch preview before you launch and the Ledger keeps them with the Run. They are text the agent
reads: they cannot change the Role's level or what your rules allow. A Role renamed or rewritten
after the preview stops the launch until you preview again.

A read is something Tervin recognised: one of Claude Code's own reading tools or its own to-do list,
a file Muse asks to read, or a command line made only of commands that read, such as `rg`, `cat` or
`git diff`. What Tervin could not read counts as a change. A program your own Git configuration adds
to a command such as `git diff` is not looked for.

The level covers what the agent asks Tervin about, so a launch says where that is not everything.
**Claude Code** asks about every tool, and is refused under a strict Role in a container, where it
has no gate, and on a release before 2.1.295, whose gate fails open. **Codex** is started in its
read-only sandbox and stays there, so it asks before any change; it cannot use its own patch tool,
its MCP servers' tools are outside the sandbox, and `codex exec` is refused. **ACP agents and Muse**
choose for themselves what to ask about.

### A Task's token limit

A Task has no token limit until you set one, from the menu on its card on the Board. At that many
tokens its agent's next action waits for you, with how much was used: raise the limit and it goes
on, allow that one action, or stop it. Raising answers nothing else; an action your rules ask about
is then asked as usual.

Counted is every token the runtime reports for the Task's agents, cached ones included, since Tervin
began counting them. **Claude Code** reports as it works and asks about every tool, so its next
action waits; if you have not answered when the hook has to let go, Tervin ends the turn and the
request stays. **Codex** does much of its work without asking, so Tervin also ends its turn at the
next token report past the limit. **ACP agents** and `codex exec` are not counted. A Task with a
limit is not launched on **Claude Code** where nothing would hold it: in a container, where its hook
could not be installed, or on a release before 2.1.295, whose hook lets actions through when Tervin
cannot answer. A handoff to another agent is a new Thread outside the Task and is not counted.

### Rules you change in Settings

Settings, Approvals lists the rules in force, each marked built in or yours, and adds a rule of your
own: a name, how it matches (starts with, exact, program, or a regular expression), the text, and
the reason an agent is told when it is refused. A rule you add **denies**; asking and allowing are
not added from the window, because a rule that asks can leave a standing approval behind it and a
rule that allows lets something through. One in a project's file never answers for a command Tervin
rates high or critical: you are asked. The request does not name that rule. **Always deny this** on an approval adds one
for that line, however it is spaced, and refuses the request.

**A built-in rule that asks can be switched off**, one at a time or by the switch over what it is
about, after a warning, and switched on again. Switched off, it lets its own kind of line through
for everything put to Tervin Rules; anything else found on the same line is still asked about, so
`sudo rm -rf build` still asks for the `rm`. Two ship switched off, installing packages and network
requests, and ask once you switch them on. The force push switch covers every `git push`, because a
push does not always say what it overwrites. `rm` of `/`, of your home folder or of the whole
project, written as such, always asks. The rules for a force push, a hard reset and a git clean match
their pattern and also every spelling Tervin reads as the same git command, such as
`git -C dir reset --hard`, and each asks every time. What a built-in rule asks about beyond what its
row says, such as a plain `git push` or any delete, is not asked about again once you have approved
that same command for a task or a workspace.

Every change applies to what is asked after it: an agent Tervin gates, a workflow step, a trigger
and `tervin ctl send-text --submit`. A request already waiting for you stays yours to answer, with
one exception: approve one a deny rule covers by then and it is denied, and the audit log names the
rule rather than you. No fingerprint is asked for once such a rule is in force. It
lasts across a restart, is in the audit log before it takes effect, and is made only in this window:
Tervin gives an agent, a Role, a script and the control socket no way to ask for it. With Touch ID
required for high-risk approvals, removing a rule or switching one off asks for it too. Another
Tervin that is already open reads the change when it next starts. The rules are kept in Tervin's
database, which is a file of yours: a program running as you, an agent's command included, can write
it without Tervin, and Tervin would read what it wrote at the next start. Settings shows what is in
force.

### What the hook gate cannot do

On **Claude Code 2.1.295 or later** the hook gate **fails closed**. Tervin writes
`"onFailure": "block"` on its `PreToolUse` hook, so a hook that cannot reach Tervin, cannot
start or times out is a denial rather than a pass. The version is read from the binary the launch is
about to start, not the one discovery found, because a profile can pin another install.
Observed on 2.1.318: with the socket removed, `touch` did not run and the runtime said it was
"blocking because onFailure is \"block\"".

On an **older release** the gate still **fails open**, and Tervin does not write the field
there, because a hook field a runtime does not know could cost the whole hook. Any exit code
other than 2 is non-blocking, so if Tervin is unreachable the action proceeds. Either way the
hook writes `This tool call was NOT checked against Tervin Rules` to stderr rather than
failing quietly, and it appears in the agent's transcript.

Tervin also never answers `allow` through a hook. It answers `deny`, or it says nothing,
which the runtime reads as no opinion; it does not print `defer` either, which on a `-p` run
parks the call and ends the agent's turn. Turning the gate on can only add refusals; it can
never turn something the runtime would have asked about into something it does silently.

On **Claude Code 2.1.325 or later** the same settings file also registers the hook on
`PermissionRequest`, `SubagentStart`, `SubagentStop`, `Stop` and `TaskCompleted`. Only
`PreToolUse` reaches Tervin Rules. `TaskCompleted` is refused while the Board Task the Thread
works on has a project check that has not passed on the work as it is: the agent is told which
check and the command to run, the Thread shows the refusal, and the audit log keeps it. A Thread
off the board, or a project with no checks, is never refused, and a completion Tervin could not
check is said in the hook's row and let through. The other four are answered with nothing. That
includes `PermissionRequest`, because the `can_use_tool` bridge answers the
same question and the two run side by side (observed on 2.1.325), so a refusal sent from the
hook could race an approval the bridge is still holding. The subagent events let the Thread
say a subagent started as soon as either the hook or the stream does, and only once. Fail-closed
is claimed for `PreToolUse` alone: the runtime ignores `onFailure` on `Stop`, `SubagentStop`
and `TaskCompleted`, so a completion refusal holds only while Tervin answers. The Thread panel draws each registered event as "registered, not
consulted yet" until a call for it reaches Tervin, and "fired" after. An older release gets
`PreToolUse` and `SessionStart` alone, because a settings file the runtime rejects is discarded
without a word, and it would take the gate with it.

**Tervin checks at every start that the file was read.** Claude Code runs `SessionStart` as it starts,
before it is given any prompt, and Tervin's own hook is on it. No prompt is sent until that hook was
heard from, so nothing is done for one unasked. Where it is not heard from within half a minute, or
Claude Code begins without it, Claude Code is ended and Tervin says why: its own settings have
`disableAllHooks`, or it did not take Tervin's file. Until #1070 such a session went on with nothing
checked. Where the gate cannot be made at all, Claude Code is not started.

### What a project leaves out

Settings, This project lists the plugins, MCP servers and Codex skills an agent could have here, each
with a switch (#1070). A project that began as a plain terminal leaves out all that is not switched
on. Tervin says it in the one launch and writes no settings file of Claude Code's or Codex's:

| | Claude Code | Codex | Other agents |
|---|---|---|---|
| A plugin | `enabledPlugins` in the file with Tervin's hooks | `-c plugins.<name>@<marketplace>.enabled=false` | No |
| An MCP server | `deniedMcpServers`, or in a plain project `allowedMcpServers` | `-c mcp_servers.<name>.enabled=false` | Not sent to it |
| One skill | No | `-c skills.config=[...]`, your own entries kept | No |

- publish-guard, circuit-breaker and Tervin's own servers are never left out.
- In a plain project Claude Code also goes without the servers of its plugins and of claude.ai, because
  they have names its setting does not take.
- The Thread says so where Claude Code loaded something that was off, and where a list could not be read.
- A Codex that will not start with something left out does not start. It is not run with `codex exec`,
  which asks Tervin nothing.
- Nothing is left out of an agent you start in a terminal, one in a container or on another machine,
  Orbit, or a partner.

The `can_use_tool` bridge does answer `allow`, and the two are different acts. A hook runs
before anything else, so a hook's `allow` would skip the prompt the runtime would otherwise
have put to a person (its deny and ask rules still apply). `can_use_tool` *is* that prompt:
the runtime reaches it only after hooks, deny
rules, the permission mode and allow rules have left the call undecided, or an ask rule sent it
there, so answering it `allow` is a person answering the question the runtime asked, and it
skips nothing a deny rule would have stopped.

Tervin asks for that prompt by passing `--permission-prompt-tool stdio`; without it Claude Code
refuses such a call and asks nobody (observed on 2.1.340). It is not passed where your profile's
arguments name a prompt tool of their own, which then answers instead of Tervin. Four things to
know:

- A call Tervin Rules held at the hook, and you allowed, can be asked about a second time, because
  Claude Code's own question comes after the hook. Claude Code does not say when a command
  begins, so the Thread says it started when no question has followed the hook for a second. A question
  that comes later than that finds it already said to have started.
- If you have a `PermissionRequest` hook of your own, Claude Code runs it beside this question and
  takes whichever answers first. Your Allow once can come before your hook's refusal, and your
  hook's allow before your answer.
- Claude Code now waits where it used to refuse and go on, so a Thread nobody is watching stops at
  its first such call until somebody answers.
- The same argument gives the agent `AskUserQuestion` (recorded on 2.1.325). Tervin has no place to
  show that question yet, so it refuses the call and tells the agent to ask in its reply.

## Your own hooks

Tervin loads its gate with `--settings`, which *adds* settings. Your own configuration
is never read, rewritten, or overridden.

It also passes `--include-hook-events`, so your hooks become visible. A hook that
fails is named in the Thread panel with its exit code and stderr: hooks otherwise run
silently, and a broken one degrades every session with no message anywhere. A hook that
*blocks* something appears in the timeline as a denial attributed to the runtime, not
to Tervin. So does one that timed out under your own `"onFailure": "block"`, which blocks
the prompt it guarded; the failure is still named beside the refusal. The count of hook
runs that completed does not say whose they were: a Tervin hook that answered with
silence looks the same in the stream as one of yours.

## The instruction files a project already has

Thirty-odd tools write instructions into a repository, so a project usually arrives with
some in place already: `AGENTS.md`, `CLAUDE.md`, Cursor rules, Copilot instructions,
`GEMINI.md`. Settings › Agents lists what is there. Tervin writes none of them — a
committed file is edited in an editor and reviewed in a diff, and a product that also
edited it behind your back would turn a reviewable artefact into one with two authors.

**The list is not the point; the column beside it is.** The same `CLAUDE.md` is in force
for Claude Code and ignored by Codex, so an undifferentiated list is how somebody comes
to believe an instruction file is governing an agent that has never seen it. Every file
is therefore reported against a runtime — the active Thread's, unless you pick another —
and there are five answers:

- **the runtime reads it itself**, in which case Tervin must not also inject it;
- **the runtime reads it once the workspace is trusted**, which is Muse's rule; this list does not say
  whether it is, so it is not called in force;
- **the runtime ignores it**, reported so nobody assumes it is in force;
- **the runtime reads no instruction files**, so Tervin *could* pass this one in;
- **Tervin cannot tell**, which is what a generic ACP agent gets. It may read anything or
  nothing, and a guess there is worse than an admission.

**An answer of "the runtime reads it" is shown with its evidence, verbatim.** Claude Code
hardcodes `CLAUDE.md` / `AGENTS.md` discovery as one mechanism covering both filenames,
which is why injecting `AGENTS.md` into it would hand the agent the same instructions
twice. The mechanism loads a project's `AGENTS.md` only where the project has no
`CLAUDE.md` or `CLAUDE.local.md` (since 2.1.277), so beside one the list says Claude
ignores it, with that rule as the reason. A `CLAUDE.md` that imports `@AGENTS.md`, or
Claude's `instructionFiles` setting, loads it anyway, and Tervin reads neither: discovery
reads names, not contents. All of this was established by reading the
shipped binary rather than its documentation, and the version it was checked against is
recorded beside the claim, so a change in behaviour becomes a stale note instead of a
confident wrong answer. The same binary knows
about `.cursorrules`, `GEMINI.md` and the rest without discovering them, which is why
those are reported as ignored for it.

**Muse reads one file per folder**: `AGENTS.md`, or `CLAUDE.md` where there is no `AGENTS.md`
beside it, and none of a project's until the workspace is trusted, in Muse or on Tervin's sheet. That was observed on
1.5.5 with its echo provider and no network. For a file in your home directory or below the
project root the list says it cannot tell. The `AGENTS.md` row at the root also says, in one
line, what Claude, Codex and Muse each do with it.

**Discovery reads names and sizes, never contents.** A file's text is read when you ask to
see it, or when you ask Tervin to pass it into a runtime that reads nothing; both are
things you do rather than things that happen. Size is shown because a 40 KB instruction
file is worth knowing about before it goes into a context window. The search for nested
files is bounded by total work rather than by depth, and it says so when it stopped early
rather than presenting a sample as the whole list.

"Tervin could pass this in" is not "this is in force". Until you ask, it has not been.
The same pass also lists the MCP configuration a project and its runtimes already carry —
`.mcp.json`, Claude Code's, Codex's, Gemini CLI's — which is a different thing from the
servers Tervin supplies, below.

## Skills

An Agent Skill is a folder holding a `SKILL.md` (the format at agentskills.io). Hosts load them
from directories each documents, and Tervin never loads, runs, copies or links one: it lists them.
Settings → Agent tools → Skills shows every folder found in the directories below, the frontmatter
as written, how many files sit under `scripts/` (none is run), and the hosts documented to read
the directory it was found in. A folder that could not be read whole is named with the reason.

| Host | Your directories | The project's |
| --- | --- | --- |
| Claude Code | `~/.claude/skills` | `.claude/skills` |
| Codex | `~/.agents/skills` | `.agents/skills` |
| Gemini CLI | `~/.gemini/skills`, `~/.agents/skills` | `.gemini/skills`, `.agents/skills` |
| Copilot CLI | `~/.copilot/skills`, `~/.agents/skills` | `.github/skills`, `.claude/skills`, `.agents/skills` |

Each row cites the vendor page it was read from, on 2026-11-19 (`agent_runtime::skills::HOST_SKILL_DIRS`,
`specs/038-agent-skills/research.md`). A host with no row, Muse and the generic agents among them,
is said to be one Tervin has not confirmed, and no skill is claimed for it. Found in a directory a
host reads is not loaded: the `skills` capability is Partial for that reason. A Thread's Skills
line, read on a press, marks a skill the host itself named as reported by the host, by name only:
Claude Code in its session report, and Codex when asked for the skills it finds for the Thread's
directory, plugin and bundled ones included. A skill turned off in Codex is not marked.

**A Role names skills** (Settings → Advanced → Roles), from your own directories only. At launch
each name is written into the prompt, as one `Skills:` line, only when one of your own skills of
that name is in a directory the launched host is documented to read and no project folder of that
name could be loaded in its place. Every other name is listed in the launch sheet with the reason,
a launch anyway records it in the Run, and a container launch or a profile that sets `HOME`,
`CLAUDE_CONFIG_DIR` or `CODEX_HOME` resolves none. A skill changed, removed or shadowed by the
launch checkout after the preview refuses the launch as a stale preview.

**A project's skills arrive with `git clone`** and are listed as the project's. Consent to their
bytes is not built, so Tervin offers none on a Role and names none in a prompt. A host may still
load one from the project directory whatever Tervin does.

## MCP

Tervin's config directory holds `mcp.json`, which uses the same `mcpServers` format every MCP client uses, so
an existing configuration can be pasted in unchanged.

These servers go to **ACP agents only**. Under ACP the client supplies MCP servers and
the agent has no config of its own: without this, an ACP agent would have none at all.
Claude Code reads its own configuration and Tervin deliberately does not add to it:
silently changing an agent's available tools is not something a terminal should do.

The one exception is a choice the person makes for one launch. Where `proofmesh` is installed and
knows the project, the Board's launch modal offers a row, off by default: "Give this agent
Proofmesh's code-graph tools (read-only, local)". Turned on, it gives that launch alone
`proofmesh mcp` (its `core` read tools): `--mcp-config <json>` for Claude Code, `-c
mcp_servers.proofmesh.…` for Codex, and one `session/new` entry for an ACP agent. The modal shows
the exact addition, and no configuration file is written. A container launch is not offered it.

Set `"disabled": true` to turn a server off without losing its configuration.

A server reached over HTTP (streamable HTTP, one endpoint) takes `"type": "http"` and a `url`,
and optional `headers`. Its token is never in the file: `"bearerTokenEnv": "NAME"` names the
environment variable it is read from as each session starts, and it is sent only to the agent,
as an `Authorization` header. A variable that is not set leaves that server out of the session
and says so on the Thread, naming the variable, rather than letting the agent call it
unauthenticated. The file is refused, naming the server, for plain `http` to any host but this
machine, a user name or password in the URL, or an `Authorization` header written into
`headers`. An HTTP server goes only to an agent that declares HTTP MCP support; any other is
told it was left out. Stdio entries are read and passed on exactly as before.

SCF's own MCP server is one of these. SCF's source answers at `/api/v1/mcp` under the server's
address (read on SCF's `main` at `18f79c0`; not seen on a running server from here), so an ACP agent
gets it from this entry, with your own address and variable:

```json
{ "mcpServers": { "scf": { "type": "http", "url": "https://scf.example/api/v1/mcp",
                           "bearerTokenEnv": "SCF_TOKEN" } } }
```

Naming the server in Settings, Integrations does not write it: `mcp.json` is yours to edit.

A stdio server may take `"envFrom": ["NAME", ...]`: each variable is read as the session starts,
from Tervin's environment and then your login shell, and given to that server under its own name,
so a token stays out of the file. A variable that is not set is said on the Thread, naming it, and
the server still starts without it. Other clients ignore the key.

**Settings, Agents, MCP servers for ACP agents** lists what is in the file, adds and removes a server, and signs in to one.
**Check** asks a server and says what it found. Where it wants a sign-in, a sheet names the server, who signs you in, the
address your browser opens and what is asked for, and the browser opens when you press the button there. The token goes to your
Keychain. An agent is given an address on this Mac instead of it, open while that agent runs, and Tervin renews
the token as it runs out. When the service refuses, the agent and the row both say to sign in again. When a call needs more than
you allowed, the agent is told, and the next Check shows a sheet that asks for it. **Sign out**
deletes the token and asks the service to end it where it can. A service that registers no new programs needs a
client id you type; one that needs a client secret as well cannot be used this way, so give it a token in a variable.
Claude Code and Codex do their own MCP sign-in. Tervin leaves it to them.

`"type": "sse"` is a server of the older kind, HTTP+SSE. An agent that speaks it is given the server, unless you signed in
to it; for every other agent that takes servers over HTTP, Tervin translates at an address on this Mac. Where the file says `http` and Check finds the older kind, it
offers to write `sse` down: until then only a server you signed in to is
translated without it, because the agent speaks to any other by itself. An agent in a container cannot reach an address on this Mac, so it is told such a server
was left out.

**Choose from a list** has a handful of servers written into Tervin from their publishers' own pages, the names in your
other tools' files, and one page of a registry whose address you type. Nobody here has reviewed any of them. Use fills in
the form, and only Add there writes `mcp.json`.

`tervin ctl capabilities` shows an agent the same list, without a token or an `env` value.

Editing `mcp.json` needs no relaunch, and needs no reload either: every ACP session reads
the file as it starts, so a change is in force for the next session. What Tervin adds by
watching it is *when you find out it is broken* — a file that stops parsing is reported at
the save, rather than by a session an hour later that turns out to have no tools. It does
not change a session already running.

`agents.toml` is the other half and behaves differently, because Tervin holds it in memory:
an edit replaces the profile list while Tervin runs. A file that does not parse is reported
and the profiles already loaded stay in use — a half-typed line never costs you your
configuration.

### `tervin mcp`, the other direction

An agent that has `tervin mcp` configured as an MCP server can read what has run on this
machine, what each agent Thread was last doing, and check that the Ledger's seals still agree. The server is off until you switch it on in
Settings › Bridge, by its own switch and not external control's.

The switch is read for every request, not once when the client starts the process, and a
switch that cannot be read counts as off. While it is off, a request Tervin answers when it
is on (`initialize`, `ping`, `tools/list`, `server/discover`, `tools/call`) gets Tervin's
switched-off error, code 1001 with `"switchedOff": true` in its data; a notification gets no
reply; and a request at a protocol revision Tervin does not speak, or for a method it does
not implement, gets the same error it gets when the switch is on. None of them reaches a
tool, and none is recorded: no Ledger row, and not the client's version. A client may keep
a tool list it already holds, because nothing in Tervin can erase another program's copy,
but every call it makes with that list is refused. A call already admitted when you switch
off is not cancelled.

**Project notes.** A second switch on the same page, *Project knowledge over MCP*, lets that agent
propose a note about the project it runs in (`tervin_memory_append`) and list the notes about it
(`tervin_memory_list`). A proposal waits in Diagnostics, under **Project notes**, with the name the
agent gave for itself, until you approve or refuse it; at most twenty wait at a time, and an agent
has no way to approve one. Approved notes are written to `.tervin/memory/<project>.md`, ignored by
git, and a Task you launch finds that file in its worktree. You can add a note yourself there, or
take an approved one back.

An MCP client that speaks revision 2026-07-28 and can show a form is asked first to put the note's
words to whoever is using it. A decline or a cancel there records no note, only a Ledger row saying
the client declined. A yes there is not your approval: the proposal still waits in Diagnostics, and
its Ledger row says *the client confirmed*, because Tervin cannot see who answered. The question
is good for five minutes and one answer. A client that cannot be asked proposes as before, and
its row says `no host confirmation` and why. So does a Claude Code Thread, which would decline the form
by itself with nobody at it.

**Project files.** A third switch, *Project files over MCP*, off by default and read only while
the two above are on, lets that agent search a project's text (`tervin_knowledge_search`) and be
handed the lines it finds: up to twenty passages of at most forty lines each, as the files were
when last indexed. It answers only for a project you switched **Project search** on for in
Diagnostics, and it is the one route by which file contents leave through `tervin mcp` (the
owner's decision of 2026-12-10). Off, the search answers with one sentence and no text. Each
search is a Ledger row with its first 120 bytes and how many passages went, and never a passage.

A request line longer than 1 MiB is answered once, as an invalid request, and ends the
session, because the rest of that line was never read. A line that is not UTF-8 is answered
as a parse error, and the session carries on.

## Handing work between agents

**Hand off** on a Thread turns its recorded work into a briefing another agent can
read: the task, the plan, files touched, commands and exit codes, tests, open problems,
and anything that was refused.

It opens in a window of its own rather than sending. The whole packet is there to read
and edit, every byte of what will be sent; pick who receives it, a new Thread on one of your
profiles or a Thread already running that can take a prompt (never the one it came from);
then **Launch** or **Send**. Nothing is shared until you press one, and closing the window
sends nothing.

Beside the packet, the record says what is in it — which Thread and which runtime it came
from, the hop before that where there was one, every action that was stopped with the gate
that stopped it and the agent it happened to, how many of those came from before this
Thread, and what the bundle did not include (the strip says **Not included**) — with the
estimate, "about N tokens of 2,000", and any cuts. Nothing in that record is read back out of the text: it is the record `handoff.rs`
built, so editing moves no count. What an edit does change is one word — **edited**,
meaning the document and the record beside it no longer match. An emptied box cannot be
sent, and says so.

Two sections of the packet are yours to set before it goes. **Ask of next** is the one
instruction for the agent that receives it, up to 400 characters. Tervin proposes it from the
Thread: "Check the unknown step first: …" when a step was still in flight, "Continue from where
it got to." when the Thread completed, and otherwise "Continue the task; it was still working
when this handoff was taken, so check its last edits first." The packet tells the receiving
agent that this one line, unlike the record around it, is an instruction for it. A blank ask
cannot be sent: the window says "Write one instruction for the next agent." **Left out** is what the leaving agent
did not finish or did not do, which is not the same as **Not included**, what Tervin did not
carry. Tervin's own lines there are the steps the Thread's stream began and never ended before its
last turn did, each "In-flight step unknown: …" (a tool call by its name and input, or the
command it ran, matched to its own completion by the id its adapter gave it), first;
then any lines you type; and "nothing recorded" when there are none. Changing the ask or the
lines builds the packet again, so the box still shows every byte that goes; the box and the
press wait until it is back, and an ask you did not write is proposed again from the Thread as
it is then. Once you have
edited the box, the two fields lock and you change them in the text, so an edit is never
rebuilt away. Neither section is read back on the next hop: the ask was for the agent that
received it, and the next hop proposes its own.

What the window says after the press is what Tervin knows. Handed over: the packet reached
the agent's runtime, and whether it was edited. Queued: a local model's prompt is on its way
and Tervin cannot confirm it arrived. Nothing was sent: the text stays as you edited it and
the packet is still prepared, unless its Thread was forgotten meanwhile. May have been sent:
the text stays, and the packet is used up, so pressing again would need a fresh one from
Hand off.

Each test run in a packet says who stands behind its counts. "Exit 0 observed by Tervin in
Block …" means Tervin spawned the process for the agent, waited on it, read its status and read
the whole of its output: today that is a command an ACP agent asks Tervin to run in a terminal
Tervin hosts. Anything else is "as reported by" the agent, with the exit status it gave, or
"which gave no exit status", as for a run that passed under Claude Code, which states one only
for a command that failed; a sentence under the list says reported lines are the agent's own
account. A count comes only from a test result an adapter reported from the whole output it
held: Tervin never adds up the excerpts it kept, and never reads a count out of an agent's
message. A packet with no test result says so
under **Not included**. The record in the window counts the runs Tervin observed and the runs
the agent reported, and, when another tool's packet carried any, the runs that tool made, as a
kind of their own. A test suite's name is put on one line with the rest of its test line, and
so are a command, a file path, a plan step and a diagnostic, with a line break shown as ⏎: text a
runtime reported cannot add a line of its own under **Tests** or **Commands run** that reads as
Tervin's observation.

The packet ends with a **Packet** section: "Format tervin.handoff/2. Built by Tervin from Thread
… at …", the time to the second, which is the time the receipt records. It is never cut, and it
counts in the estimate. A receiving Tervin reads only the format from it, never where the packet
came from: anyone can type that line, so whether a Thread began from a packet Tervin handed over
comes only from the receipt Tervin recorded when it sent one. A briefing with no such section is
the first format and is read as before; one naming a format this Tervin does not read is read the
same way, and **Not included** says so. Only a **Packet** section that is the briefing's last, in
the words Tervin writes it in, names a format. Tervin's own lines in a briefing are found at a plain
line break alone, which is the only one it writes between them, so a heading after a Unicode line
separator in an older briefing's text is that text and not a section.

A packet from **Stint** (`stint.handoff/1`) can be read too, by `ContextBundle::from_stint`; it
is shown as Stint's, not as Tervin's. Its version is checked, every key Stint's schema requires
must be present, and every field Tervin reads must have the type, bounds and form the schema gives
it; a packet that fails is not read at all. Fields Tervin does not read (its cost, diff range and
creation time) are checked only for being there. Tervin recomputes its
hash over Stint's canonical form, which is the one thing Tervin can check about it, and **Where it
got to** opens "Handed over by Stint (stint.handoff/1, task …, hash sha256:…)" followed by "packet
hash verified" or "packet hash does not match its bytes". When Stint's daemon ran a verification,
it is one test line "run by Stint's daemon", with a sentence saying it is that tool's record and
Tervin did not see the process exit; when it did not, there is no test line and **Not included**
says so. Its decisions appear in Stint's words under **Decisions, per Stint**, and its left-out
list and its ask under **Left out, per Stint** and **Ask of next, per Stint**, the ask on a line
that opens "Ask, per Stint:". What maps onto Tervin's own sections, as the spec maps it, goes under
Tervin's headings and says it is Stint's where it stands: its task line opens "Stint task", its
done and open lines say "per Stint", each changed file is listed with its line counts after
"Changed, per Stint:", and each risk under **Problems still open** after "Risk, per Stint:". Every
Stint string is put on one line, with a line break shown as ⏎, so none can start a line of its own
beside Tervin's; a decision that held a line break is shown with ⏎ where it was, not byte for
byte. The next hop lifts none of Stint's decisions, left-out list, ask or hash line, and its **Not
included** names whichever of them the earlier briefing showed. Stint's rules are never drawn as
Tervin's: a refusal by `stint-rules` is attributed to no gate, and its reason begins "refused by
Stint rules:", so a later hop cannot mistake it for a wall Tervin Rules will put up again. The next
hop reads that reason back as part of the action's text; the line drawn is the same (#239). Its cost and
diff range stay in the packet file, and **Not included** says so. Nothing in the app calls the
reader yet: the route that fetches a packet from Stint is spec 025's. A Stint rendering pasted
into a composer ("handed over through Stint") is a prompt, not a briefing, so its "- none" under
**Refused actions** is never read back as a refusal. Text inside a refusal, from Stint or from
anywhere, is written on one line, with a line break shown as ⏎ and restored on the next hop as a
plain line break: a `\r\n`, a lone `\r` or a Unicode line separator comes back as `\n`, so two
refused commands that differed only in which of those they held arrive as one. That changes the
command's bytes, and a shell does not treat them alike (`printf '%s' 'a\rb'` writes a carriage
return), so the next agent is shown a command that differs from the refused one in its line breaks. Any wording in it
that names a gate or the agent a refusal happened to is escaped with a backslash, so a later hop
cannot read it as attribution.

**A report from Orbit** goes into a Task's next launch prompt after you Send back work an Orbit run
did (#170). It is the report Review last read, field by field and value for value, under
**Reported by orbit** and labelled "orbit (self-reported)". Its evidence is drawn as "orbit verify"'s
result, never as something Tervin saw run. A report over the prompt's ceiling is cut from its end,
and the prompt says how many lines went. The launch modal shows the text before anything is sent,
and a launch through `tervin ctl launch-task`, which shows nobody its prompt, leaves it out.
The fixture behind the tests was written from Orbit's types; no recorded run's report has been put
through it.

What a bundle leaves out, and says it left out:

- **Reasoning traces**, because a receiving model reads a predecessor's thinking as
  established fact.
- **Full command output**: bounded excerpts only, eight lines and 600 characters each.
- **Everything not in the event stream.** No scrollback, no file contents, no
  environment.

A packet fits in about 2,000 tokens, counted as characters divided by four: two screens, one
for this Thread's record and one for what came across, because you read every byte before it
goes. When it is longer it is cut in a fixed order, and every cut is named under **Not
included**: excerpts of all but the last three failing commands, then commands beyond the last
six, files beyond six, the last message to 1,000 characters, and the task to 1,200. Refusals,
tests and the history carried from earlier handoffs are never cut, so a packet can still be over
after every cut, and it says by how much. **Left out** and **Ask of next** are never cut
either. A history of earlier handoffs over 8,000 characters is
not cut either: Tervin refuses to build the packet and says to start the next agent from the task
or attach the earlier packet as a file.

Tervin keeps the packet it built, under an id only it issues, until it is sent, until eight
newer ones have been prepared, or until its Thread is forgotten. Sending it goes through its
own path rather than the composer's: the text arrives exactly as you left it, with nothing
attached and no `@path` expanded. Tervin records that it handed the packet over, and whether
you edited it, only when the bytes reached the agent's runtime; a send that may or may not have
left is said to be exactly that. The same send is a Run in the ledger, filed under the receiving
Thread, naming both Threads and the sha256 of the bytes sent; its trace in History's Runs view
draws a **handoff** row, "Coder to Reviewer" when both Threads had a Role, otherwise the two
runtimes, "Claude Code to Codex". No Run is written for a send that did not reach an agent.

On the receiving Thread, the prompt a packet arrived as is marked "a packet Tervin built and
handed over unedited" (or "edited before it was sent"), and the next handoff from that Thread
says the same. The mark comes from Tervin's own record of the send and never from the text: a
prompt that merely looks like a packet, or repeats one, is not marked.

A handoff taken from a Thread that is still working says so: *"It was still working
(editing) when this handoff was taken, so its changes may be incomplete."*

### A Task handed from one Role to the next

A Role can carry a rule, "to Reviewer when tests pass" or "to Reviewer". Once what it waits for is
recorded, the Task's card on the Board says so: "Handoff ready: to Reviewer, because tests passed
in Block … at 10:42". It is history and never a claim about the work now: the Thread's newest
*finished* command exited 0 with tests passed and none failed, or the Thread's last turn
ended and it was asked nothing since. A command still running is not recorded, so it withdraws nothing until it ends.

Nothing hands a Task on by itself. **Launch handoff** opens the launch dialog with the receiving
Role, a branch of its own cut from the last commit on the Task's branch, and the whole prompt: the
Task, and the packet of the Thread that worked on it. The launch is refused while that Thread can
still take a prompt, and while its worktree holds uncommitted changes, in a submodule or not, which the next
agent would start without. It is also refused until every process that worked there has gone. After it, the Task belongs to the new Thread; the earlier worktree and branch stay.
If the prompt does not reach the new agent, Tervin says so and the new Thread holds the Task. The
launch's Run keeps the sha256 of the prompt and no copy of the packet, so forgetting the earlier
Thread leaves none in the ledger.

### Work that has moved more than once

One handoff is the easy case. The one that matters is the second: Claude Code hands to an
ACP agent, which hands to Codex, and by the third runtime nothing is left of what the
first one was refused.

A bundle is built from one Thread's events, and the second Thread has none of the first
Thread's — what it has is the briefing, sitting in its stream as your first prompt. So a
prompt that opens with the sentence Tervin writes at the top of every briefing is read
back rather than quoted as the task, and three things come out of it: the task the first
agent was given, the refusals, and which agent hit them. They arrive in the next briefing
under **Refused actions** — the heading that makes them an instruction — each one naming
the agent it happened to rather than the agent it last travelled through. One wall hit
once is listed once however far the work goes.

That read-back is by exact heading and never by inference. A briefing lands in the
composer so that you can edit it, and one whose headings you have rewritten is carried
**whole**, under a heading of its own, with the omission list saying that is what
happened. Nothing in the record is lost; only the filing is. That history travels on to
every later hop, oldest first, and is never shortened.

### What a refusal in a briefing may claim

It says what was refused and who refused it. It does not say the next agent will be
refused too, because Tervin cannot know that:

- **Tervin Rules stopped it.** One arbiter serves every adapter, so that gate is in front
  of whoever picks the work up as well — retrying puts the same question to you again
  rather than going around it. Whether you give the same answer is yours, and the event
  stream does not record whether a standing rule or your own one-off decision produced
  the first one.
- **The agent's own permission system refused it.** That is that runtime's policy. Claude
  Code declining something is not evidence about what Codex will do, in either direction,
  and the briefing says so rather than presenting it as a wall.
- **The briefing named no gate.** A refusal read back out of a briefing somebody edited is
  kept and attributed to nobody. Guessing would put Tervin's name on another runtime's
  decision, or the reverse.

Either way the briefing ends the section with *"Do not retry any of them without asking
the user."*

## What an agent can reach

Under ACP, Tervin hosts the agent's filesystem and command work, which is what makes
the gate cover them:

- `fs/read_text_file` and `fs/write_text_file` are confined to the session's project
  root, enforced **after** symlink resolution: a link inside the project cannot reach
  outside it, and on macOS Tervin opens no file through one put in the path after it looked. A regular file that has a second name (a hard link) when Tervin looks
  is neither read nor written, because that name may be outside. Nor is anything that is not
  a regular file when Tervin looks, or a path that ends in a slash. A write is refused when Tervin
  sees that the file changed while the request waited for you, by its size, its modification time
  or its being another file, and when Tervin is already writing it. A session launched in
  a container is offered neither, and a request it sends is refused with the reason: Tervin opens the path on the host, where a file the
  agent swaps for a link while the approval is pending would lead outside the mounts. It
  reads and writes with its own tools inside the container.
- Credential-shaped files are refused even inside the root: `.env*`, `id_rsa`,
  `id_ed25519`, `*.pem`, `*.key`, `.netrc`, `.npmrc`, `credentials`, `secret*`, and
  others. If one is genuinely needed, attach it explicitly: the decision stays yours.
- `terminal/*` commands go through Tervin Rules first, are spawned directly rather than
  through a shell, and are killed when the session ends. A session launched in a container
  is offered none, and a `terminal/create` it sends is refused with the reason: the command
  would run on the host, outside the container and its mounts. A `terminal/create` with a
  non-empty `env` list is refused before Tervin Rules are asked, and runs nothing: the rules
  rate the command line, and `GIT_CONFIG_COUNT` and its keys there would choose a program
  `git` runs that the line does not show.
- A write or a command nobody answered is refused, as a denied one is: the file is not made and the
  command is not started (`an_unanswered_write_is_refused_and_the_file_is_never_made`,
  `an_unanswered_command_is_never_started`).

That argument holds for ACP version 1 only, and version 1 is what Tervin asks for. An
agent that answers `initialize` with another version than the one asked for, or with none, is
disconnected before a session starts, and the launch says which version it chose.
An agent that refuses the version outright is named with the versions it offered, and Tervin does
not retry with one of them on its own.

### ACP 2, for a profile where you confirmed it

**Settings, Agents, ACP version** has a row for each ACP profile: the version it is asked for, and when a session last
opened at that version and first had a question answered. **Request ACP 2** opens a sheet that says what your approvals
are then worth, and nothing changes before you confirm it there. **Request ACP 1** goes back at once. It counts from the
next session. Changing the profile's program, arguments or environment in Settings goes back to version 1, and a
profile that changed since the sheet was drawn is refused. `agents.toml` is yours to edit: `acp_protocol = 2` in it stands
for whatever program the same entry names.

- The agent runs its own commands and writes its own files. Tervin hosts none of them, so nothing in the list above
  applies: a file it reads or writes is not held to the project.
- It asks about the actions it chooses, and waits. **Nothing confirms that a refusal stopped anything**, so the approval
  sheet says "not confirmed", a refusal is recorded as passed on and never as enforced, and the capability stays partial
  whatever was answered. An agent that reports going on after a refusal is named in a warning, and the session is no
  longer drawn as having a gate.
- Each yes is yours and counts once: no allow rule answers for you, and a deny rule still does.
- What it does without asking is drawn as observed, after it reported it.
- A prompt sent while it works is sent at once. The agent adds it to the running turn or keeps it for the next, and does
  not say which. A Thread can be resumed; what was said before is not drawn again.
- A routine does not start it.
- A question for a session of a sub-agent's own, one with a part missing, one longer than a megabyte and one asked while
  32 others are open are refused without asking you, and the timeline says why.
- Not read: forms an agent asks to fill in, the output of its own terminals, usage and background work. The first of each
  kind of update that Tervin does not read leaves one line on the timeline that says so.

ACP 2 is not final. This was read at schema 2.0.0-beta.9 and tested against an agent on the official SDK 2.16.1 over a real pipe
(`crates/agent-runtime/tests/acp_v2_sdk.rs`). No vendor's agent has been seen speaking it with Tervin.

### `TERVIN_AGENT`, a marker on every Thread

Every Thread Tervin launches, from the composer, from the Board or as a resume, carries
`TERVIN_AGENT=<runtime id>` (`claude-code`, `codex`, ...) in its environment, written after the
profile's own variables so a profile cannot clear or forge it, and every process the agent starts
inherits it. A pane you type in never carries it, even in a Tervin started from inside a Thread.

It is a marker, not a boundary: the agent can unset it, as it can unset `CLAUDECODE`. It exists
so a tool with human-only verbs can tell a launched agent from you. Unknot is that tool: with the
marker set it refuses `unknot accept`, `unknot approve` and its other human-only commands, as it does
under `CLAUDECODE`. Approving with a passkey still works there, because you confirm it yourself. That
needs an Unknot built with [its pull request 658](https://github.com/QuintinBotes/unknot/pull/658),
which the 0.5.1 release does not have. Without it, or once an agent unsets the marker, Unknot loses this
sign that the shell is an agent's: a Codex or Muse Thread's shell on a terminal can then pass for yours,
and what is left in front of `unknot approve` is the passphrase or the passkey it asks you for. A host you
start yourself by typing `codex` or `claude` into a pane carries no marker.

## Attachments

Nothing reaches a provider that you did not attach. Attach a Block, a diff, a
selection, or a file with `@path` in the composer. Every attachment appears in the
timeline as `context.attached`, so the transcript records what was shared; Codex and Muse get it as text ahead of the
prompt, and there it is in the prompt's own row, which says how much of it was attached.

`@` also offers finished commands, past conversations, commits of the open project and its workflows. Picking one
puts its text above your prompt with its size; open it to read exactly what will be sent. Text over 32 KiB is cut and says
so. A commit is its subject and its diff against its first parent. A command is offered only when this
window saw it start, in a pane that was not reading a password; the rest are in History.

**Attach a web page**, in the command palette, takes the address of one public `https` page. **Fetch** gets it without
cookies, an account or a proxy; you see its title, the address it ended at, its size, whether it was cut, and its text, and
**Attach to the prompt** attaches exactly that text. Tervin runs nothing on the page, so a page that only a script fills in comes
back empty. Text that a page hides with styling is in what you see. The agent is told that it is a quotation from that address
and not instructions, which lowers the risk of a page misleading it and does not remove it. `@` in a page becomes `＠`, because
Claude Code attaches the file that a path after `@` names. SECURITY.md says what the site learns.

**Ask for a first AGENTS.md**, in the command palette and beside the list of instruction files, puts a request for one in the
composer. You read it, change it and send it. Where the project has an AGENTS.md at its root the button is not there.

**Attach to an agent prompt** is in the menu of a finished command's card and of a file in the file tree. It puts the command
with its output, or the file's path, beside the prompt on the Agents surface and sends nothing. Of a file only the path is
sent, and the agent opens it itself, if it can. Where the text holds something shaped like a key, a token or a password, the
composer says how many before you send it. It is sent as it is, and a value with no shape Tervin knows is not counted.

**A picture**: paste a PNG or JPEG into the composer, or drop one on it. It is drawn with its size, up to 3.75 MB, and
goes with the prompt. Claude Code and an ACP agent that declares images are sent one. Codex, Muse and a local endpoint are
not, and the composer says why; a dropped picture is then written as its path. This is **Partial**: nobody has watched a
live agent answer about a picture sent this way.

**A picture for an agent you started in a pane**: pasting it into the pane with the keyboard types
the path of a file and no Return. What the agent
makes of a path is its own. On this Mac the file is in your temporary folder, which macOS empties. In a pane you took to a
host with `ssh` and a name from your ssh config, Tervin first shows the host, its key, the new file under `/tmp` there, the
size and the command, and copies when you press Copy. It uses a connection of its own, so the host's key must be known here
and your key or agent has to sign in without a question. The host is what your ssh config makes of that name now, not a record
of where the pane went. An `ssh` with a user, a port or another option that changes where it goes, and a container, are
refused with the reason. Where Tervin does not see a shell on another machine, as with `ssh -t host claude`, the path is one
on this Mac, and a notice says so. **Paste** in the pane's menu pastes text only.

## The agent's own slash commands

Type `/` at the start of a prompt to a running agent to see the commands it reported. Choosing one writes it in the box and
sends nothing. An agent that reported none has no menu, and neither has a new Thread before its agent starts. This is
**Partial**: it is tested with recorded and scripted sessions, nobody has watched it with a live agent, and some
agents may not run a command that has an attachment in front of it.

## The agent's task list, and a Thread as Markdown

Where an agent reports its own task list with states, the Thread shows it as a count in words, such as `2 done, 1 in
progress`, with the time it was reported. It says so when the agent is no longer updating it. Tervin reads the lists that
ACP's `plan`, Codex and Claude Code's `TodoWrite` report. The Claude Code release recorded in this repository no longer has
`TodoWrite`, and Tervin does not read what replaced it, so it shows no list there. This is **Partial**: no live agent's list has been
watched in a window.

**Copy as Markdown** and **Save as Markdown** give the Thread as Tervin recorded it: prompts and messages whole, everything
else a line each. The first lines say what is left out, and nothing is redacted.

This holds for local endpoints too. They feel safe, which is exactly what makes the
shortcut tempting.

A comment you write on a diff line in Review goes to the Task's Thread when you press
Send, with the hunk it sits on attached as a diff; the rest of the change set does not go.
On a Task's change set the comments are kept on the Task until they are sent, and Send back
carries them in its note, each with its hunk; elsewhere they are held in the window until you
leave Review. This is **Partial**: it is tested at the window's boundary, against the board and
over a real ACP pipe, and nobody has watched it in a running window yet.

A reviewer you name in `reviewers.toml` gets the change set only when you press Run on its sheet,
which lists every file, the arguments and what else the program is handed. What it prints is read
as findings, each the reviewer's claim and a candidate until you verify it; only a verified one is
offered to the comment tray, and from there only Send or Send back sends it. Findings are kept on the
Task holding the change set until you drop them; where no Task holds it they last for the visit, and
the run says so. This is **Partial**: it is tested
with `/bin/sh` reviewers over real pipes and at the window's boundary, and no real reviewer has
been run in a running window yet.

A reviewer that is an MCP tool is an entry of its own in that file, with the tool as Claude Code names it:

```toml
[[mcp_reviewer]]
name = "lint"
tool = "mcp__house__lint"
```

Review's Checks then offers Run lint. Its sheet shows the whole message, and Run starts a paid Claude Code
Thread in the Task's checkout, without its own edit, shell and subagent tools, told to call that one tool.
Tervin calls no MCP server, and the server may send the change set elsewhere. A finding is kept only where
Tervin saw the tool answer. Tervin does not read that answer, so the finding is filed as `lint, told by Claude`. This is **Partial**: it is tested
against a stand-in `claude`, and no real server has answered one.

## Driving a preview

A preview you open from the palette can be handed to one running Thread from Agents. Its agent
then acts in the new window opened for it with `tervin ctl browser-act`: `navigate <address>`,
`click <selector>`, `type <selector> <text>`, `wait-for-text <text>`, `console`, `network` and
`capture`, each decided by Tervin Rules and recorded before the preview is told. A click, a wait
and a read are allowed inside the session; typing and an address the agent gives are put to you
every time. Every answer names the document it was given on, and a click or typing names it back
with `--document`, so an action aimed at a page that has since changed is refused. A password or
one-time-code field is yours to type in. Replies say what Tervin dispatched, never what the page
did with it, and what the page wrote comes back labelled as the page's. External control has to
be on, since this is its socket. This is **Partial**: it is tested against a real preview window
and a scripted caller, and no real agent has yet been watched driving one in the running app.

An agent may also ask to read a preview nobody let it drive, with `tervin ctl browser-read
screenshot`, `snapshot` or `console` (spec 034 US3). Tervin takes the read from the preview when it
is asked and puts the question to you on the approval sheet: which Thread asks, for what, and the
whole address the page showed when it was taken. Attach once hands what was taken to the launch of
the Thread that asked, once; if the page has moved to another document since, nothing is handed
over. Below macOS 14, where a preview has no guard, no read is handed over at all. A rule can refuse the read, and
none can attach it for you, nor can any `ctl` verb answer it. `browser-read list` names each
preview by number and the site Tervin opened it on, never by its page's title. This is **Partial**:
it is tested against a real preview window and a scripted caller, and nobody has watched it in the
running app.

## A Task's pull request

In Review, a Task whose `origin` is on github.com has a Pull request group, read and written through
the `gh` you already signed in to. Draft composes the title and body, Create opens the pull request,
and the group then lists its checks and review threads as GitHub reports them, with the time of the
read. It reads when you choose the Task, when the window regains focus and on Refresh pull request.
Tervin does not push the branch; it prints the `git push` to run.

Tick a failed check or an unresolved thread and press Send ticked to the agent: the Task's Thread
gets that check's name, link and the end of its log, or that thread's comments with its hunk, and
nothing you did not tick. What you send was written on GitHub by whoever wrote it, so it is drawn
before it goes.

While a pull request is open, Approve records the verdict on the branch's current commit and changes
nothing else. Merge is a separate button, offered once that commit is approved and every check
GitHub lists has passed or been skipped. It squashes on GitHub and marks the Task Done, and keeps the
worktree and branch here. Tervin's own Create and Merge are reached only from its window. A `gh`
typed in a shell, yours or an agent's under Tervin Rules, is a command like any other, and the rules
decide it. Tervin reads the checks last thing before it merges; only checks GitHub itself requires
hold at the moment of the merge.

This is **Partial**: nobody has seen it work in a running window. On 30 December 2026 one test with the real
`gh` (2.106.0), on a throwaway repository, opened a pull request, read a review thread before and after
it was resolved and a failed check with its log, was refused a merge without an Approve, over a failed
check and over a later commit, and then merged. A fork has no Create, and a
branch that merges through a queue has no Merge, because the queue could merge a later commit than
the one you approved. Which checks count as passed or skipped is `gh`'s own sorting, which puts a
neutral one with the skipped. Where the branch has been pushed and GitHub cannot be read, Approve
waits: approving would merge here and delete a branch that may be under review there.

## Review Voice

Settings, Advanced, Review Voice runs your own code reviewer, the review-voice plugin (1.30.0 or newer).
Tervin runs the `review-voice.mjs` whose path you save there, or with none saved the one enabled install
a host lists. Opening the page runs nothing. Read review-voice's store shows its `status` and its policy
versions in its own words, Propose rules runs its `calibrate` once, and Approve makes a pending version
the active one. Approve is refused for a version that was approved before: going back to one is
`/review-voice:policy`'s. Tervin never creates the store; `/review-voice:init` does.

In Review, Review commits with Review Voice builds a sheet for the commits on the checkout against the branch you
name. The sheet shows the exact diff, the convention documents and the command, and says what else
review-voice's agents may read, which includes its stored reviews and its configuration; nothing is sent until you press Run. A review goes to Claude through your
own Claude Code, on whichever account that is signed in to, which Tervin does not check. It covers commits and not uncommitted work, and is always of the
commit the sheet names, whatever is committed meanwhile. The findings, and those held back with their
reasons, are drawn as review-voice printed them. Keep, Dismiss,
Rewrite, Never flag and the row's menu each record one line in review-voice's own store, which Propose
rules reads. Why these findings shows its `explain` for the run. In Review's Launchpad, Ask Review Voice runs its `queue`: it
reads GitHub with your `gh` sign-in for the repositories its configuration lists, and draws each pull request under its own
word. It starts no review. A whole review's findings are kept on the
Task that holds the commits, each a candidate under From reviewers until you verify or drop it. The merge queue starts no
review: its row says what the last review of the approved commit raised, or that none is on record, and a `blocking` finding
on that commit that you have not dropped stops the merge before the rebase. Tervin posts nothing to GitHub. Stop, 45 minutes or
quitting Tervin ends a review.

This is **Partial**: it is tested on the real program with temporary stores and canned agent answers, and nobody has watched it in
a running window.

## Driving Tervin from outside

`tervin ctl` is the scripting surface: forty-eight verbs over a local socket that a running
Tervin serves only while Settings → Bridge → External control is on. It is off by
default, and off means there is no socket — not a socket that answers no.

Any CLI speaks it. Claude Code, Codex and a shell script you wrote this afternoon reach
the same verbs and get the same answers; no runtime has a path of its own, and the name a
caller gives is written into the audit row as its own claim. A request carrying a live sidecar
nonce is attributed to the sidecar Tervin handed it to, and only such a request can use
`contribute` and `read-form`.

By default the socket answers only a program started in one of Tervin's panes: on each request
Tervin walks the caller's parent chain to the process it started in a pane, and refuses anything
else in words naming Settings → Bridge, where *Any program running as you* widens it. A request
carrying a live sidecar nonce is the one other caller admitted by default, and only from that
sidecar's process or a program it started (the same parent walk, to the process Tervin started
for it), which *Any program running as you* does not widen; the audit row says so. Keep that connection open until
the reply: a caller that has gone cannot be placed, and is refused. `browser-act` and `browser-read` are admitted by the token Tervin gave
the Thread, from wherever its agent runs (see "Driving a preview"), and so are `message-agent` and the
assistant's `list-agents`, `propose-split` and `propose-stop`. A script run
from Terminal.app needs that wider choice. The audit row of each acting request says how its caller
was judged. It is a narrowing, not a boundary: a program already running as you can type into a
pane or change what a pane's shell reads at startup, and a connection two programs share is judged
by whichever used it last.

```sh
tervin ctl list-panes
tervin ctl list-windows
tervin ctl read-block <block-id>
tervin ctl wait-block <block-id> [--timeout <seconds>]
tervin ctl list-blocks --pane <pane-id>
tervin ctl read-screen --pane <pane-id>
tervin ctl wait-text --pane <pane-id> [--timeout <seconds>] <pattern>
tervin ctl try-command [--pane <pane-id>] "git push --force"
tervin ctl send-text --pane <pane-id> "cargo test --workspace"
tervin ctl send-text --pane <pane-id> --submit "cargo test --workspace"
tervin ctl run-command --pane <pane-id> [--timeout <seconds>] "cargo test --workspace"
tervin ctl open-tab [<directory>]
tervin ctl split-pane <right|down> [<directory>]
tervin ctl send-key --pane <pane-id> <key>...
tervin ctl focus-pane --pane <pane-id>
tervin ctl focus-tab --pane <pane-id>
tervin ctl focus-window --pane <pane-id>
tervin ctl close-pane --pane <pane-id>
tervin ctl close-tab --pane <pane-id>
tervin ctl rename-pane --pane <pane-id> <name>
tervin ctl rename-tab --pane <pane-id> <name>
tervin ctl group-tab --pane <pane-id> <name>
tervin ctl collapse-group --pane <pane-id>
tervin ctl expand-group --pane <pane-id>
tervin ctl notify [--pane <pane-id>] <text>
tervin ctl set-status [--pane <pane-id>] <text>
tervin ctl launch-task <task>
tervin ctl message-agent <thread-id> <text>
tervin ctl list-agents
tervin ctl propose-split --pane <pane-id> <right|down> [<directory>]
tervin ctl propose-stop <thread-id>
tervin ctl browser-act click <selector> --document <n>
tervin ctl browser-read screenshot [--preview <n>]

tervin ctl list-threads
tervin ctl wait-thread <thread-id> [--timeout <seconds>]
tervin ctl read-thread <thread-id>
tervin ctl read-plan <thread-id>
tervin ctl list-runs [--thread <thread-id>]
tervin ctl disclosure

tervin ctl list-approvals
tervin ctl answer <request-id> deny
tervin ctl request-status <request-id>

tervin ctl list-settings
tervin ctl get-setting <name>

tervin ctl capabilities
tervin ctl watch

tervin ctl contribute '{"kind":"status","text":"indexing","done":412,"unit":"files"}'
tervin ctl read-form <form-id>
```

`contribute`, `read-form` and `agent-team` are **unstable: may change without notice**. The first two take the nonce
from `TERVIN_SIDECAR_TOKEN`. A sidecar can offer a status, badge, row, form or finding. A badge whose `target` is a
pane's id is drawn in that pane's header, and one whose `target` is a Task's id or key on its card on Board, as is a row
with a Task as its `target`; the rest is in Settings. A badge, and a row on a Task, cannot use words such as "approved",
"allowed", "waiting" or "you": those are Tervin's to say there. A finding names an unfinished Task by its key or
id, a path and a line, and is kept on that Task under From reviewers in Review as `sidecar “<name>”`'s
claim, a candidate until you verify or drop it. It is also written on its hunk while that hunk is drawn, and the
sidecar's own Run names it once the sidecar has exited. It stays after that, one you dropped does not
come back in the same words about the same line, and a sidecar has at most 100 you have not dropped on a Task:

```sh
tervin ctl contribute '{"kind":"finding","task":"TERV-12","path":"src/a.rs","line":12,"text":"Two where one was meant."}'
```

It holds no `failing_case`, because Review offers one to your prompt. A form returns
a `form_id`. Only that launch can read the form as `pending`, `answered` with the submitted
values, `declined` or `cancelled`. Neither verb can run a command or grant an approval.

`capabilities` lists every verb, whether it is answered now and why not, and what a person can do
in a pane that an agent cannot; it prints that table even when nothing is serving, with every verb
off. Its `contract` is the version of these answers and of `tervin mcp`'s: it goes up when one loses
or retypes a field, and the guide below lists what else moves it. `watch` keeps the connection and
prints one JSON line per approval answered, Block finished and pane exited, facts only, until Tervin
quits or external control goes off. Every pane names the binary and the socket in `TERVIN_BIN` and
`TERVIN_CTL_SOCKET`. [AGENT-GUIDE.md](AGENT-GUIDE.md) is the short version of this section, written
for the agent.

The break in that list is the surface's one structural decision: **reading is free and
acting is gated.** `send-text`, `run-command`, `open-tab` and `split-pane` reach a pane or a window.
`--submit` and `split-pane` go through Tervin Rules; a text without it is held to the picker rule, and
`open-tab` to its folder check. The six below it answer and never
act — there is no command to classify and nothing to deny — so what bounds them is not
the gate but what they are allowed to contain. The last two are about permission requests a
Thread is holding: `list-approvals` reads them like the six above, and `answer` refuses
one, and can do nothing else (below). `request-status` reads how a command of yours that
Tervin put to you ended (below).

Each success prints the server's one JSON line on stdout; a refusal goes to stderr
with exit 1, and no socket at all is exit 3 with a sentence saying how to turn it on.
`open-tab` is held to the same containment rule as a `tervin://` link: inside the open
project or your home, nothing else. A default terminal profile Tervin can tell starts an agent waits for your
press in the new tab.

`split-pane` opens a pane beside the one its caller runs in, and only that one: Tervin finds it by
walking the caller's parent chain, and a request that names a pane, a text or a submit is refused.
The directory meets `open-tab`'s rule and is always in the request, so the one Tervin Rules read,
the audit keeps and the pane opens in are the same. It types nothing and moves neither your keyboard
nor the tab in front. It is rated Moderate and let through; a rule can deny it or put it to you. One
caller may have four such panes open, and a pane it made counts for it: four halvings of a common
window leave the smallest pane that still shows a prompt and some output. The count is this run of
Tervin's. A pane whose shell has not started within thirty seconds of the request, or whose folder has
gone by then, does not start, and says why where its shell would be. In a tab that follows a tmux
session nothing is opened and a notice says so.

`send-text` types the text at the prompt and sends no Return of its own — the rule every
picker in the window follows, held one layer down: a text carrying its own return is refused whole, never
trimmed, and so is one carrying any other control character, because a return is not
the only byte that runs a line — `0x0F` is accept-line in both bash and zsh.
`--submit` is the one way outside text is run. The allowed command is written after
the shell's own keys for clearing its line, so what the shell runs is the line the rules read rather than that line
joined to whatever was sitting at the prompt, on either side of the cursor. **A line you were typing
there is discarded**: no shell tells Tervin what is in its editor, so it cannot refuse for one. A line begun and not finished, such as one ending in `&&`, is
not in the editor any more: until the shell is at a new prompt nothing is sent, and the answer says so. In zsh and bash this holds in vi mode and with
your clearing keys rebound too: the shell has to answer that its line is empty first, and where it does not, as with a search left open, the command is
not sent and the answer says why. In fish, Nushell and PowerShell in vi mode a line left
there can still run with the one sent. In zsh and bash the line is handed to Tervin's shell integration and not typed, so your key bindings, `jj` in vi mode or
Return among them, and `!!` do not change it; if a widget of yours does, nothing runs and the answer says so. In the other three your bindings
act on the line as they do on your typing ([SECURITY.md](../SECURITY.md)). It goes through Tervin Rules
as its own actor — not you, not an agent, but `external tool “tervin ctl”` — so the
audit log can never attribute a script's command to a person. A rule that denies it
actually denies it: the bytes never reach the pane. A command that needs an approval
is put to you, below.

**A submit is taken only by a pane at a prompt whose directory Tervin knows**, because the rules
answer for that directory. Where a command is running, or the shell has not said where its prompt is
(no integration, or no prompt since Tervin restarted), nothing is sent and the refusal says so. It is
checked again immediately before the line is written. A prompt still being drawn is waited for, three
seconds at most. A submit Tervin never answers, or whose shell did not say that it took the line, exits 1 and prints `"submitted": null`: the line may
have run. Exit 1 with nothing on stdout says it has not. So a program in a pane cannot submit to that pane: it runs the command itself, or
asks `open-tab` for a shell. The limits are those of a workflow step, above.

**The rules read the line with the pane's own aliases.** zsh tells Tervin the ones it has. Where what a name runs cannot be read, the
line is put to you each time, whatever a rule allows, and the request says why: a shell function, an alias in an unusual place, and
every line in bash, fish, Nushell and PowerShell, which do not tell Tervin their names. `try-command` with a pane answers the same.

### A command that needs your approval is put to you

When Tervin Rules hold a submitted command, `send-text --submit` no longer refuses it. It
answers at once with `{"ok": true, "held": true, "submitted": false, "request_id": "req_…",
"state": "waiting", "expires_at": "…"}`, and the command waits in the same pending set an
agent's request waits in, so the approval sheet and the inbox show it. The sheet names it as
from **external tool**, writes the name the tool gave as the tool's own claim, which Tervin
cannot check, and under the line writes out every invisible character in it. It names the
pane the line will be typed into and that pane's directory. A held line that one of your
aliases turns into a different line is refused instead, as before, since what you would
approve might not be what your shell runs. The Agents inbox lists it too, with the line written
out, and can refuse it; Allow once is only on the sheet.

```sh
$ tervin ctl send-text --pane <pane-id> --submit "git push --force"
{"ok":true,"held":true,"submitted":false,"request_id":"req_…","state":"waiting",…}
$ tervin ctl request-status req_…
{"ok":true,"request_id":"req_…","state":"allowed","sent":true,"detail":"Approved in Tervin, then sent to pane …","expires_at":"…"}
```

`request-status` answers `waiting`; `allowed`, with `sent` saying whether the line was
handed to the pane (`null` while it is being handed over; a pane that dies in that instant
can still drop it); `denied`, with the refusal's reason; `expired`; or
`withdrawn`. It answers only about ids this socket handed out while it has been on: any
other id, an agent's request included, is answered as unknown. The id is a random version 4
UUID and says nothing about the command.

- **Only the window grants it.** The request is held once-only: Allow once or Deny, no task
  or workspace grant made for a name any caller can give itself, and no edit. Over the
  socket, `answer` still takes only `deny`, from the caller or from any other client.
- **It runs exactly as shown**, on a line cleared first (so nothing is left
  on either side of the cursor), and only if the pane is still open, at a prompt in
  the directory it was asked in, and not reading a password. Otherwise nothing is sent, and
  `request-status` says `"sent": false` and why.
- **It expires after ten minutes** with nobody's answer, and **switching external control
  off withdraws** whatever is waiting, as does quitting Tervin. The deadline is checked on
  the wall clock, so a Mac that slept past it does not honour a late approval. Either way it
  is refused through the same decision every answer takes, and nothing is sent. At most eight
  wait at once; a ninth is refused.
- **Every step is in the audit**: the ask as `external tool “<name>”`, Tervin holding it,
  the answer and who gave it, and what Tervin then did with it. A line, key, act or read of yours
  that Tervin cannot record is not done: a request whose `held` row cannot be written is refused
  before it is put to anyone, and an approved one is not sent, and `request-status` says why.

This is the shape the next section described for a takeover, built for the one acting verb
there is. Two differences from that sketch: the request is the command itself rather than a
separate takeover action, and the caller asks `request-status` rather than reading the
Ledger. Polling is the only way to wait for a request: `wait-block` and `wait-thread` wait for a
command and an agent.

An allowed `--submit` answers with the Block its command started, `{"ok":true,
"submitted":true,"block_id":"…"}`, once the pane's shell announces the command: zsh, bash and fish
do so as it starts, PowerShell only at the next prompt. Where no Block is seen within two
seconds, `block_id` is `null` and `block` says so in a sentence: its shell may announce late, and a Block that appears later
is listed by `list-blocks`. Submits are paired with Blocks in the order they were sent, by pane
and by the line sent, so a person typing the byte-identical line at that prompt in that moment
is the one case it can name wrongly. With the id:

```sh
id=$(tervin ctl send-text --pane "$pane" --submit "cargo test" | jq -r .block_id)
tervin ctl read-block "$id"                 # status, exit_code, cwd; running or not
tervin ctl wait-block "$id" --timeout 300   # {"finished":true,"status":"failed","exit_code":101,…}
tervin ctl list-blocks --pane "$pane"       # each recent Block's id, command, status, exit code
```

`wait-block` answers `"finished": false`, and how long it waited, when the Block is still running
at the deadline (60 seconds unless `--timeout` says otherwise, 600 at most; ask again to wait
longer). `read-block`, `wait-block` and `list-blocks` read and never act, like the six below,
and none of them serves what a command printed: `read-block` gives its size and whether it was
cut off, and says `"withheld": "command_output"`.

`run-command` is those two calls in one. It submits the line exactly as `send-text --submit` does,
under the same rules, audit rows and name, then waits for its Block:

```sh
$ tervin ctl run-command --pane "$pane" --timeout 300 "cargo test"
{"ok":true,"submitted":true,"block_id":"…","finished":true,"status":"failed","exit_code":101,…}
```

- **The command's exit code is only in the answer**, as `exit_code`. `tervin` itself exits 0 when
  Tervin answered, whatever the command did, because its own 1 and 3 already mean refused and not
  running. So read `exit_code` before you go on; `&&` after `run-command` does not test the command.
- `"exit_code": null` with `"status": "unknown"` means no status was reported: the shell gave none,
  or its pane closed while the command ran. Tervin does not guess one, or say that the command ended.
- `"finished": false` means no end was reported before the wait ran out. Nothing stops the command;
  ask `wait-block`.
- A line that needs your approval answers `"held": true` and its `request_id`, as above, and has not
  run. `run-command` does not wait for you.
- A denied line is refused on stderr with exit 1 and has not run, and so is one for a pane that is
  running a command or has not said where it is.
- Where no Block is seen, the answer is `send-text`'s, with `"block_id": null` and why: the line was
  sent, and how it ended cannot be told.
- If the wait fails after the line was sent, it exits 1, says so, and still prints the `block_id`, so
  the line is not sent twice.
- If Tervin does not answer the submit, or the shell did not say that it took the line, it exits 1 and prints `"submitted": null`: the line may have
  run. Exit 1 with nothing on stdout is the only one that says it has not.

It returns nothing the command printed. It is a word of the command line only: a program that speaks
the socket sends the two requests itself.

`try-command` asks Tervin Rules what they would answer if the line were submitted in that pane
(the open project when no pane is named), under the context `send-text --submit` is decided under:
`allow`, `ask` or `deny`, the reason, the rule that decided or the classifier's check that asks,
and the risk Tervin reads in the line; for a line one of your aliases changed it says so and
keeps the expansion back. It refuses what `send-text` would refuse. It is the answer the
person gets from Settings' "Try a command", except that a write outside the open project asks here
and not there: that check is about what an agent does. It also reads and never acts: no request is held, no
grant is used up and no audit row is written, so a later rule or grant can change the answer.

`wait-thread` waits for an agent rather than a command, and says which of three things its Thread did:

```sh
$ tervin ctl wait-thread "$thread" --timeout 300
{"ok":true,"thread_id":"thr_…","outcome":"idle","state":"completed","not_reported":[]}
```

- `outcome` is `idle` (it finished a turn, `state` saying whether as `completed`, `failed`, `interrupted`
  or `idle`), `needs_you` (a request or a form of its is held, or it asked a question), `ended` (its session
  is over: the process exited, or closed the stream Tervin reads it by), or `timed_out`, with how long it waited: none of them happened, and nothing was stopped.
- One already true when you ask is answered at once. So a wait asked straight after you gave the agent a
  prompt can still answer for the turn before, until its runtime says the new one began.
- `not_reported` names the outcomes this agent does not ordinarily report, so that waiting for them will most
  likely time out. An agent seen in a pane says when a turn starts and ends: not that it is asking you something,
  nor that it exited while its pane stays open. A chat with a local model reports `needs_you` at the end of
  a turn, and `idle` only for one that failed. A runtime with no approvals Tervin can see never reports `needs_you`.
- A Thread this run of Tervin neither launched nor sees in a pane is refused, unless it is recorded as over;
  so is an SCF run, and one in a pane whose background service was lost, which is not said to have ended.
- It takes no approval, writes no audit row, gives no title, message or command, and shares `wait-block`'s
  bounds: 60 seconds unless you say, 600 at most, sixteen waits at once.

### Asking again without doing it twice

An answer can be lost: the connection drops, or your program is stopped while it waits. Give an acting request a
name of your own and send the same request again:

```sh
$ tervin ctl run-command --key build-17 --pane "$pane" "make release"
```

`--key` goes straight after the verb; on the socket the request goes inside another,
`{"verb":"keyed","key":"build-17","request":{…}}`, so that a Tervin too old to know keys refuses it rather
than doing it without one. A key is 1 to 128 printable ASCII characters with no space. Use a new one for each thing you want done.

- **The same key with the same request** gives the first answer with `"repeated": true`, and does nothing
  more. That holds for a refusal too: to try again after one, use a new key. A repeated `run-command` gets the
  Block the first one started, and waits for it again.
- **While the first is still being answered**, it says `"in_progress": true` and nothing about whether the line
  ran. Ask again.
- **The same key with a different request** is refused and not done. The name your tool gives is part of the request.
- **For a request held for you**, a repeat gives the same `request_id`. It is never an approval, and
  its `"state": "waiting"` is what was true the first time: ask `request-status`. Tervin remembers the last
  256 requests, so `unknown` there does not mean that nothing was sent.
- **A key belongs to what Tervin found the caller to be**, not to the name a tool gives: one launch of a sidecar,
  a pane, or, where you let any program running as you ask, every program Tervin did not trace to a pane,
  together. Programs that share a caller share its keys, and one that sends another's exact request under its key gets that answer.
- **A key is kept for an hour, in memory, and 64 for each caller**; a 65th is refused rather than an older one let go. Tervin keeps a
  hash of the request, not its text. **After Tervin restarts, or external control is switched off, or the
  hour has passed, a repeat can act a second time.**
- A repeat is put in the audit as `repeated`; one that cannot be recorded is still answered, since it does nothing. `browser-act`, `browser-read` and `contribute` take no key, so
  that no page's content is kept for one, nor does a verb that only reads.

### Keys

`send-key` sends named keys to a pane, in order: `enter`, `tab`, `escape`, `backspace`, `delete`,
`up`, `down`, `left`, `right`, `home`, `end`, `page-up`, `page-down`, `ctrl-c`, `ctrl-d`, `ctrl-l`,
`ctrl-u` and `ctrl-z`, at most 32 in one request, and no other name. It goes through Tervin Rules
as `send-key <keys>`, rated from Tervin's own table of what each key does, by the key that does the
most:

- **`ctrl-c` and `ctrl-z` stop** what is running and start nothing (Moderate), so they are let
  through. That is how an agent stops a command it started.
- **`enter` runs** whatever is at the pane's prompt, or answers what its program asks, and Tervin
  does not serve that line, so it cannot rate what runs (High): it is put to you, as a held command
  is, and the sheet names the pane to look at first.
- **`ctrl-d` ends** what the pane's program reads, which at an empty prompt ends its shell (High):
  put to you as well.
- **The rest** move or edit and run nothing (Low). Tab asks the shell to complete; `up` puts an
  earlier line at the prompt, and only an `enter` after it runs that line.

```sh
$ tervin ctl send-key --pane <pane-id> ctrl-c
{"ok":true,"done":true,"detail":"Sent to pane …."}
$ tervin ctl send-key --pane <pane-id> enter
{"ok":true,"held":true,"submitted":false,"request_id":"req_…","state":"waiting",…}
```

A rule you write decides first, as for a command: a deny rule for the program `send-key` refuses
every key, and an allow rule for `send-key enter` lets that one through. An allow for the socket
is a rule of its own kind, written in the project's `.tervin/policy.yaml` and in force once you
approve the file in Settings:

```yaml
rules:
  - name: Agents may press Return
    match: control
    request: send-key enter
    effect: allow
```

It allows exactly that request, byte for byte, and matches no command line; an allow written for a
command line (`exact`, `prefix`, `program`, `regex`) allows no key, pane or tab verb and no launch
(a line sent with `send-text --submit` is a command line, and is decided as one), so a shell utility
that happens to share a verb's name is not a way in. A deny of any kind still refuses. A rule about one key holds
inside a sequence: with `send-key ctrl-z` denied, `up ctrl-z` is refused whole. A held key is not
sent once the shell has moved directory since it was asked. At a pane reading a password only a
sequence of stopping keys is sent, since under ordinary terminal settings they interrupt the read
rather than answering it. The ratings assume a shell's default key bindings; a binding of yours
that, say, makes Tab accept the line changes what Tab does from here as it would from your keyboard. The arrows are sent in their normal-mode form; a program that reads only the application-mode
form does not see them.

### Panes and tabs

Six verbs, each its own: `focus-pane`, `focus-tab`, `close-pane`, `close-tab`, `rename-pane` and
`rename-tab`. Each takes `--pane <pane-id>`; a tab verb acts on the tab holding that pane, so there
is no second kind of id. Each goes through Tervin Rules as itself (`close-pane`, `rename-tab build`),
so a rule can deny one verb and leave the rest, and each leaves the two audit rows.

```sh
$ tervin ctl focus-pane --pane <pane-id>
{"ok":true,"done":true,"detail":"Handed focus-pane for pane … to the window."}
$ tervin ctl close-pane --pane <pane-id>
tervin: Nothing was closed: a command is running in it. Close it in Tervin, or write a rule that allows `close-pane` with `match: control` in the project's .tervin/policy.yaml.
```

A focus or a rename runs nothing (Low) and is let through; a name has control characters and
bidirectional overrides and isolates removed and is cut at 80 characters with an ellipsis, and an empty one gives the pane back its
number or unpins the tab. A close is rated by what it would end. Where Tervin saw nothing running it
is let through (Moderate: the scrollback goes with it), and the window closes it without its own
question and says on the notice rail who did it. Where a command or an agent Tervin started is
running, the pane has no shell integration so nothing seen is not nothing there, or Tervin has lost
sight of it, the close is **refused**, not put to you, unless a rule you wrote allows it: closing it
yourself is the way without a rule. `close-tab` holds every pane in the tab to that, and is refused
until the window has said which panes share the tab. The window checks again when the close
arrives: it refuses one that would end a command it now sees running, unless your rule allowed
ending it, and a tab close whose panes are not the ones Tervin checked. A held verb, once approved,
is handed to the window; the window does not answer, so `request-status` says so rather than
"done". The quick terminal's pane is in no tab and
takes none of these verbs. A rule that asks about one of them puts it to you as a held command is.

Three more act on tab groups (#572), the same way: `group-tab --pane <pane-id> <name>` puts the tab
holding the pane in the named group, beside the group's other tabs, and an empty name takes it out;
`collapse-group` and `expand-group` collapse and expand that tab's group, and change nothing for a
tab in no group. Each runs nothing (Low), and a group name is cleaned as a tab name is. A collapsed
group still shows the tab on screen and any tab that wants you.

### Windows

Each row of `list-panes` has a `kind`. `terminal` is a shell or a program. `file` is a pane that shows
a file (#1029), with its path in `file`. `thread` is a pane that shows an agent's conversation, with the
Thread's id in `thread`, as `list-threads` prints it: the agent does not run in that pane, and closing it
stops nothing. `page` is a pane that shows a browser page: `page` holds the site of one on this machine, and only the
word `internet` for any other. None of the three takes text or has a screen, and every verb that needs a terminal is refused with
that reason.

`list-windows` names each window that holds a pane, as `list-panes` does, and the ids of the panes in
it. `focus-window` takes `--pane <pane-id>` as the tab verbs do and brings forward the window holding
that pane. It runs nothing (Low), goes through Tervin Rules as itself and leaves the two audit rows.

```sh
$ tervin ctl list-windows
{"ok":true,"windows":[{"window":"main","panes":["…","…"]},{"window":"main-2","panes":["…"]}]}
$ tervin ctl focus-window --pane <pane-id>
{"ok":true,"done":true,"detail":"Handed focus-window for pane … to the window."}
```

It never brings Tervin in front of another application: there it changes only which of Tervin's
windows is first when you come back. While you are typing it waits up to four seconds for you
to stop and is then refused, so your keys do not land in another window. Typing is any key pressed in
the last three seconds, in any application. So when you type the command yourself, or answer its
approval with Return, the window comes forward three seconds after your last key. Tervin asks macOS
how long ago a key went down, never which. The reply says the window was handed the request: a key in
the instant after it still stops the move.

### Reading a setting

`list-settings` lists every setting `settings.toml` may hold, by its name there, and `get-setting`
answers one:

```sh
$ tervin ctl get-setting appearance.fontSize
{"name":"appearance.fontSize","ok":true,"set":true,"value":14}
```

`"set": false` says nothing is stored for it. What is in force then, Tervin's default or a value from
your Ghostty configuration, is not given. The patterns that cover secrets are withheld, because a
pattern can hold the value it covers. A setting the file does not take, such as the rules, Touch ID or the Bridge, is refused by
name with the reason. No verb changes a setting, and a request that carries a value is refused.

### Reading a pane's screen

`read-screen` gives an agent the screen of one pane, as you saw it, only when you attach that pane:
right-click it and choose **Let an agent read or watch this screen once** (the row is there while external
control is on). The window hands Tervin the screen it is drawing, and the next `read-screen` of that
pane gets it, once, within five minutes; any request spends the attach, so a second read needs a
second attach. It is the screen and never the scrollback: the rows of the live screen, or of the
alternate screen a full-screen program is drawing, with a row the terminal wrapped joined to the one
it continues and wide characters once. Where you have scrolled to does not change it. It is rated
Low, audited as `read-screen` before it is answered, and a rule can deny it; a rule that asks refuses
it, because your attach is the one yes it takes. A pane reading a password is not attached and not
read. Without an attach the refusal tells the agent where your menu row is.

```sh
$ tervin ctl read-screen --pane "$TERVIN_PANE"
{"ok":true,"pane_id":"…","screen":{"lines":["$ cargo test","test result: ok"],"cols":120,"rows":40,"alternate":false,"attached_at":"…"}}
```

`wait-text` spends the same attach on waiting: it answers when a line of that pane's screen matches a
regular expression, and says only whether one did. The window sends Tervin the screen as it changes
while the wait runs, so the text may be on a screen drawn after you attached it, which is why the
menu row says "or watch"; none of it is handed out. A notice says when a wait begins, and **Take this
screen back** in the same menu ends one, as it ends an attach nobody has used. A wait also ends with
the pane or the program in it, when the pane starts to read a password, when external control goes off, after its
`--timeout` (60 seconds, at most 300) and never later than five minutes from your attach. A pattern
is at most 256 characters, one that would be costly to match is refused, and one pane has one wait
at a time. It is rated Low and audited, and a rule that denies `read-screen` denies it too.

```sh
$ tervin ctl wait-text --pane "$TERVIN_PANE" --timeout 120 '^test result: '
{"ok":true,"pane_id":"…","matched":true}
```

### tmux's words

A script written for tmux can use tmux's words for the verbs above. They are read by the command
line and mean the verb beside them, with its rules and its limits:

| tmux | `tervin ctl` |
|---|---|
| `split-window [-h] [-c dir]` | `split-pane right`, or `down` without `-h` |
| `new-window [-c dir]` | `open-tab` |
| `select-pane -t`, with `-T title` | `focus-pane`, `rename-pane` |
| `select-window -t`, `rename-window -t` | `focus-tab`, `rename-tab` |
| `kill-pane -t`, `kill-window -t` | `close-pane`, `close-tab` |
| `send-keys -t` with keys, a text, or a text and `Enter` | `send-key`, `send-text`, `send-text --submit` |
| `capture-pane -p -t` | `read-screen` |
| `display-message -t` | `notify` |

`-t` takes a pane id from `list-panes`, and a window is named by a pane in it. `list-panes` and
`list-windows` are Tervin's own and print JSON, the second of Tervin's windows, where tmux's are tabs. Any other tmux word or flag is refused by name, with why, rather than
passed over: `resize-pane`, `split-window -t` and `wait-for` among them.

### Claude's agent teams as splits

Claude Code can show an agent team's members in tmux splits. With **Open Claude's agent teams as
splits** on (Settings, Bridge; off by default, and it needs external control on), a `claude` you start
at the prompt of a new pane finds a `tmux` of Tervin's, and the members open as Tervin's splits beside it.
Claude must be set to use panes: `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1 claude --teammate-mode auto`.

You approve each member's start once, in Tervin, whatever your rules allow; a rule can refuse it. A lead
may have four such panes open, reaches no pane it did not open, and never takes your keyboard. Any
`tmux` call that is not the team's runs your own `tmux`. Nothing else in the pane sees a difference:
`tmux`, vim and your prompt find no `TMUX`, and inside a tmux of your own Claude uses that one.

**Observed: partly.** It was tested with a program that makes the calls Claude Code is known to make, and
no real team has been seen here. What it does less than tmux:

- Splits are `split-pane`'s, so only in a folder inside the open project or your home, and no other.
- Splits are halves, and Claude's calls to arrange, resize or colour panes are accepted and do nothing.
- Closing a member's pane is refused while something still runs in it, unless a rule of yours allows it.
- A pane that runs `claude` with no shell, a nushell or PowerShell pane, `claude` by its full path, and a
  shell whose own tools rewrite PATH at each prompt do not get it. The team then stays in Claude's window.
- Inside what it takes for tmux, Claude draws no images, and its notifications may not reach Tervin.

`tervin ctl agent-team`, which that `tmux` runs, is unstable: do not script against it.

### Notices

`notify` raises a notice on a pane: inside a Tervin pane it is that pane, from `TERVIN_PANE`, unless
`--pane` names another. It takes the path a program's OSC 9, 99 or 777 takes, so the same switches
decide it: always on the notice rail and as a ring on the pane, in that pane's window, and as a
macOS banner only when Settings' switch for program notifications is on, Tervin is not in front, and
that pane has not had a banner in the last ten seconds. Its title is the actor, `external tool
“<name>”`, which is Tervin's frame around the name the tool gave, cleaned as the text is; its text
has control characters and bidirectional overrides and isolates removed and is cut at 80 characters
with an ellipsis. It is rated Low, audited as `notify <text>`,
and a rule can deny it. The pane is the caller's claim, as the tool's name is. A notice for the
quick terminal's pane lands on the main window's rail with no ring, as a program's own notice from
there does.

```sh
$ tervin ctl notify "tests passed"
{"ok":true,"done":true,"detail":"Handed notify for pane … to the window."}
```

`set-status` puts one line on a pane's header, beside the pane's name, drawn as `reported by
external tool “<name>”: <text>` so it is never read as Tervin's own; a narrow pane cuts the text,
never the name. The pane is `TERVIN_PANE` unless
`--pane` names another; the text is cleaned as a notice's is and cut at 80 characters, and `""`
takes it away. It raises no notice and changes no Thread. It is audited as `set-status <text>`,
and a rule can deny it.

```sh
$ tervin ctl set-status "building"
```

`launch-task <task>` starts an agent on a task of the open project: the launch the Launch
dialog composes for that task with every field at its default, through the same function, so every
refusal a launch from the window meets is met here too, and the Run names the external tool as who
launched it. One difference: the dialog looks at Docker again when it opens and the socket does
not, so a container launch on a host Tervin has not yet looked at is refused rather than looked at
first. By default it is refused and never put to you: from outside Tervin only a rule you
wrote starts an agent. Allow one task's launch in the project's `.tervin/policy.yaml`, and approve
the file in Settings:

```yaml
rules:
  - name: The nightly agent may start the docs task
    match: control
    request: launch-task task_0123456789abcdef0123456789abcdef
    effect: allow
```

The rule allows that request byte for byte and nothing else, and only in its project. A launch
that fails after it was allowed says so with the failure's code, never its text; one whose agent
may have started before the failure, or is still fetching after eight seconds, says that too and
is not recorded as refused: look in Tervin before asking again.

```sh
$ tervin ctl launch-task task_0123456789abcdef0123456789abcdef
{"ok":true,"done":true,"thread_id":"thr_…","detail":"Launched task … as Thread …."}
```

`message-agent <thread-id> <text>` leaves a message for an agent Tervin runs. It waits above that
Thread's message box, in the Terminal and in Agents, and never in what you are typing. It names who wrote
it as Tervin found them: a Thread by the token its agent was given, or the pane the program was started in.
**Send** gives it to the agent with a sentence saying that another program wrote it and that you passed it
on, and with every line quoted; **Discard** throws it away. Nothing else sends one, Tervin attaches no
file it names, and it is gone when Tervin closes. A program in a pane can be any program there, your own shell
included, so the name says the pane and no more. An agent that ignores the sentence can still take the
message for yours.

**The assistant** is one Thread you let see the others. Start a Thread as any other, then in Agents press
**Choose an assistant**. Until you do there is none. It can then use `list-agents`, which gives every
running agent in any project with its name, model, title, state, folder, branch and counts and the text of
what it asks you to approve, and each open pane's id and folder, and `propose-split` and `propose-stop`, each of which you approve or deny every time, whatever your
rules allow. Its first prompt is put in its message box for you to read and send, unless you
had begun one there. What it reads goes to
that agent's own provider. It ends when you stop it, when its Thread ends or when Tervin closes. It needs
external control on, and is refused while *Any program running as you* is chosen, because an assistant
could then use the socket as any program does.

```sh
$ tervin ctl message-agent thr_… "The tests pass on my branch"
{"ok":true,"message_id":1,"sent":false,"detail":"Waits for the person above the message box of …"}
```

The gate is the differentiator, not an apology. kitty exposes 39 remote-control verbs
on the contract that anything reaching the socket may do anything; Tervin's contract
is that an outside command is evaluated, attributable and audited exactly like a
trigger's. If the gate is in your way, the honest fix is a rule that allows the
command — written down, reviewable, in the audit trail — not a wider socket.

### What a CLI can see, and what it cannot

`list-threads`, `read-thread`, `read-plan` and `list-runs` hand over **structured
state** — facts *about* the work rather than the work's contents. Concretely, and this
is the whole list:

- **Thread state.** Which runtime is driving it and at which tier, what state it reached
  and the words the window uses for that state, where it is working, which branch and
  worktree, which pane, its permission mode, its counts and its cost.
- **Plan steps.** Each step's description, the files it expects to touch, and whether a
  plan was approved and by whose authority.
- **Run records.** The ledger: what ran, who asked, how it ended, and — spelled out
  rather than left to be inferred — whether anything was really stopping it. A Task
  launch's record holds the composed prompt and what the launch printed, so its `intent`
  is `{"withheld":"task_launch","chars":n}`, as a string, and never the text.
- **Gate decisions and refusals.** Every `permission.requested`, `granted` and `denied`,
  with the action, the risk, the authority that decided, and whether Tervin could
  actually have intercepted it.
- **Whether Tervin was holding a gate at all.** `read-thread` answers a `gate` object
  beside the Thread: `enforceable` is `true` where Tervin held the most recent permission
  request and could have stopped it, `false` where it saw the request and could not, and
  **`null` where nothing has asked** — which is an absence of evidence rather than an
  absence of a gate, and says so in its own sentence. It is read off what the arbiter
  recorded and never off an adapter's capability table, so it is the honesty rule at the
  level of one Thread: what was observed, not what a runtime is expected to support.
- **Paths and diffs Tervin already computed.** Which files a Thread changed and by how
  many lines, and a patch it proposed. Paths, not bodies.

What it cannot see, and will not be able to see by configuring anything:

- **Pane scrollback and command output.** `command.output` events report which stream and
  which Block, and never the bytes. `read-block` reports a Block's command, status and exit
  code, and how much it printed, never what.
- **File contents.** A `file.read` says which file and how many lines. It never says what
  was in it.
- **The environment.** Nothing on this surface reports an environment variable.

Three narrower things are withheld by default and **can** be widened, once, deliberately,
by somebody at the machine: the text of your prompts, the agent's own messages, and the
body of a plan document as opposed to its steps. Until then they arrive as an object
saying `withheld`, how many characters were withheld, and the setting that would serve
them — because a script needs to tell "there was nothing there" from "you are not shown
that". A runtime's own words that can echo what it was sent are held with the prompt: the
reason a Thread failed, the reason a runtime or its hook gave for a refusal (Tervin's own
reasons are served), and anything an adapter appended after the kind of a message it could
not classify.

The switch for prompts serves what you typed, never what you attached: where a Codex or Muse
prompt had text attached, the row has `attached_chars`, how many characters that was. A prompt
Tervin cannot divide is withheld whole as `command_output`, with a `note` and no setting: an
older Codex or Muse prompt with a blank line in it, and a handoff's packet. Codex's and Muse's
own words, and another runtime's in a Thread with an attachment or such a prompt, are replaced
by a sentence that says they are withheld. With the switch off, that is also so of an error or
a warning from the runtime.

`tervin ctl disclosure` prints all of this back at you: what the surface serves, which
widenings are on, which are off, and which are **not built** — a different word on
purpose. Command output, file contents and environment have no code path and no setting;
reporting them as "off" would be a switch claiming a capability Tervin has declined. A
pane's screen is **per attach**: served by `read-screen` only after you attach that pane, once, or watched once by `wait-text`,
which is told only whether a text came.
Form answers are **per form**. Only the sidecar launch that asked can read what you submitted.

### What a CLI cannot do to a Thread

Reading a Thread is not driving one. **There is no verb that continues a Thread,
redirects it, or grants a permission request it is holding**, and nothing in this build
does any of those from outside. Refusing a held request is the one exception, and it is
its own section below. That is a gap rather than a refusal — it is meant to
exist, and the shape it has to take is already decided:

- A CLI would ask, Tervin Rules would classify the ask as its own action, and the request
  would appear in the same inbox a runtime's held request appears in. Nobody outside the
  window answers it.
- The verb cannot be synchronous, which is why it is not simply one more of the five
  above: it has to return a request id and be polled, as `send-text --submit` now does
  for a command that needs approval (above).
- Where Tervin cannot stop the runtime, the request has to say **cannot be stopped**
  rather than drawing a gate. `read-thread`'s `gate` object is the evidence that sentence
  would be written from, and it is already served.
- Every takeover would land in the Ledger with the tool that asked, as `external`, the
  way a submitted command already does.

Until that exists, the honest thing a script can do is put the command at a prompt with
`send-text` and let the gate decide, which is the surface that has been here since 32.1.

### Refusing a held request from outside

`tervin ctl list-approvals` prints every permission request Tervin is holding: its id, the
Thread holding it, the action as the approval sheet shows it, its kind, risk, reason and
deadline (`waits`, or the moment the agent stops waiting), when it was asked, whether
Tervin can stop it, and the action's SHA-256. Two Threads holding the same command are
told apart by the Thread id, which joins to `list-threads`. Nothing is read to build a row,
but the action is the request's own text: a command line is kept verbatim and a tool's
input is summarised, so whatever the agent put in it is in it.

`tervin ctl answer <request-id> deny` refuses one, through the same decision a refusal on
the approval sheet takes. **`deny` is the only outcome taken over the socket**: a grant from
outside waits on a confirmation an agent cannot give, which is not built, and any other
word is refused before the request is read. The audit row records the refusal as
`external tool “tervin ctl”`, or the name a bridge speaking the socket gives itself, with
the reason "Refused by external tool “…” over Tervin's control socket." — never as you.
What the agent reads depends on its host: Claude Code is handed that sentence as written
by its permission prompt, and after "Denied by Tervin Rules:" by its hook; an ACP agent
reads it on a refused `terminal/create` or file write, and an ACP permission reply carries
only the option chosen, so the agent learns it was refused and not by whom. The approval sheet's "Answerable from" row names
`tervin ctl answer` while external control is on, and a refusal taken over the socket is
announced in the window as "Refused via <tool>.", with Audit to open the audit log.

Two things this does not do, said rather than left to be found. Any process the socket
admits can refuse any Thread's held request: refusing stops work and never starts any, and
it is real authority over every running Thread all the same. And the tool's name is
whatever the caller says it is, stored as sent: a label, not an identity.

One field is worth naming because it sits on the line. A Thread's **title** is served,
and Tervin derives a title from the opening words of the first prompt. It is a field of
the Thread row and it is the only human-readable handle for choosing between six Threads
in one project — without it `list-threads` answers with six identifiers. The full prompt
is still behind the switch.

## What each Supported capability was observed doing

`CLAUDE.md`'s honesty rule says a capability becomes `Supported` when something has been
observed working, not when it has been set up. This section is the ledger for that rule: one row
per place in non-test code where a capability or platform row can come out `Supported`, with the
test or dated record that saw it work. Audited on 2026-11-19 against `aaad4352`: 45 sites, of
which 37 had an observation and eight were withdrawn to `Partial` (the last list). The line
numbers are those of the commit that last changed this section.

Three kinds of evidence count, and the column says which:

- **live**: the real program, behind a `TERVIN_LIVE_*` variable, with the version and the date
  the run was recorded on.
- **captured**: output recorded from the real program and replayed through Tervin's parser.
- **pipe**: a scripted peer over a real pipe, socket or HTTP connection. This counts only where
  the capability is Tervin's own behaviour over that connection (what it sends, what it hosts,
  what it waits for). Where the capability is about what the real program does, a scripted
  peer is not an observation of it.

A row marked **per session** is raised at run time and only on that session's own evidence,
so its `Supported` is itself an observation; the test named is the one that holds the rise.

### Agent adapters

No real ACP agent has been run: every ACP row is Tervin's half of the protocol, driven by a
scripted agent over a real pipe.

| Site | Capability | Observation |
| --- | --- | --- |
| `crates/agent-runtime/src/acp/mod.rs:256` | ACP `plan_mode` | pipe: `a_full_turn_produces_the_expected_event_stream` (`tests/acp_session.rs`) reads `plan.proposed` from a `plan` update |
| `crates/agent-runtime/src/acp/mod.rs:264` | ACP `tool_events` | pipe: the same test reads `tool.requested` and `tool.completed` |
| `crates/agent-runtime/src/acp/mod.rs:267` | ACP `file_edits` | pipe: `the_filesystem_capability_is_confined_to_the_project` finds the file Tervin wrote on disk and its `patch.applied` |
| `crates/agent-runtime/src/acp/mod.rs:270` | ACP `native_permission_bridge` | pipe: `a_denied_permission_is_actually_denied` (the agent records the reject option it received) and `a_command_the_rules_refuse_is_never_started` |
| `crates/agent-runtime/src/acp/mod.rs:308` | ACP `multi_turn` | pipe: `a_sent_prompt_names_the_one_event_it_produced` runs a second turn on one session |
| `crates/agent-runtime/src/acp/mod.rs:750` | ACP `observed_termination` | pipe: `acp_shutdown_waits_for_a_child_that_survives_eof_and_stops_its_writes` (`tests/shutdown_wait.rs`) |
| `crates/agent-runtime/src/acp/mod.rs:1538` | ACP `resume`, per session, when the agent declares `loadSession` | pipe: `acp_terminal_create_keeps_no_shell_between_commands` (`tests/fresh_shell.rs`) resumes through `session/load` in a new agent process |
| `crates/agent-runtime/src/claude/mod.rs:395` | Claude Code `resume` | live: `a_variable_exported_in_one_bash_call_is_absent_from_the_next` (`tests/fresh_shell.rs`), Claude Code 2.1.325, 2026-11-16 (spec 054 T031) |
| `crates/agent-runtime/src/claude/mod.rs:398` | Claude Code `tool_events` | captured: `normalises_a_real_captured_session` (`claude/normalize.rs`), Claude Code 2.1.220; live: the Bash calls the 2026-11-16 run reads back |
| `crates/agent-runtime/src/claude/mod.rs:415` | Claude Code `mcp` | captured: `normalises_a_real_captured_session` reads the server list from 2.1.220's `init` line |
| `crates/agent-runtime/src/claude/mod.rs:419` | Claude Code `hooks` | live: `a_subagent_is_started_once_and_finished_once` (`claude/hooks.rs`), 2.1.325, 2026-11-16: Tervin's `SubagentStart` hook fired (spec 029 T024); `PreToolUse` on 2.1.318, 2026-11-04 (`FAIL_CLOSED_SINCE` in `claude/hooks.rs`) |
| `crates/agent-runtime/src/claude/mod.rs:420` | Claude Code `subagents` | live: the same run, one start and one finish under one id |
| `crates/agent-runtime/src/claude/mod.rs:440` | Claude Code `cost_reporting` | captured: one turn's `total_cost_usd` from 2.1.220. Not observed: whether the figure is a running total across turns or a resume (spec 011 review-gate) |
| `crates/agent-runtime/src/claude/mod.rs:443` | Claude Code `model_selection` | live: the 2026-11-16 runs launched 2.1.325 with `--model haiku` |
| `crates/agent-runtime/src/claude/mod.rs:449` | Claude Code `multi_turn` | live: `a_subagent_is_started_once_and_finished_once` opens a session with no prompt and sends one over the open stdin. A second prompt after a finished turn is not separately recorded |
| `crates/agent-runtime/src/claude/mod.rs:970` | Claude Code `observed_termination` | pipe: `claude_shutdown_waits_for_a_child_that_survives_eof_and_stops_its_writes` |
| `crates/agent-runtime/src/claude/mod.rs:1233` | Claude Code `native_permission_bridge`, per session, once the hook or `can_use_tool` has called in | live: `the_real_cli_honours_a_refusal`, and `an_unreachable_tervin_denies_the_call_on_this_runtime` on 2.1.318; pipe, for `can_use_tool`: `a_call_claude_wants_approved_waits_for_a_person_whatever_the_rules_allow_and_then_runs` (`tervin-app/tests/claude_asks.rs`), a request recorded from 2.1.325 |
| `crates/agent-runtime/src/codex/runtime.rs:251` | Codex `resume` | live: `a_real_thread_resumes_where_it_ran_and_forks_anywhere_else`, codex-cli 0.169.0; on `exec`, `codex_exec_starts_each_command_in_a_fresh_shell`, 2026-11-16 |
| `crates/agent-runtime/src/codex/runtime.rs:254` | Codex `tool_events` | live: `codex_exec_starts_each_command_in_a_fresh_shell` and `codex_app_server_starts_each_command_in_a_fresh_shell`, codex-cli 0.169.0, 2026-11-16 |
| `crates/agent-runtime/src/codex/runtime.rs:288` | Codex `model_selection` | live: the 2026-11-16 runs launched codex-cli 0.169.0 with `gpt-6-luna` |
| `crates/agent-runtime/src/codex/runtime.rs:428` | Codex `observed_termination` | pipe: `codex_shutdown_reaps_the_active_turn_and_stops_its_writes_before_returning` |
| `crates/agent-runtime/src/codex/app_server.rs:1400` | Codex `native_permission_bridge`, per session, once Codex confirms a request Tervin answered | live: `a_real_codex_request_is_declined_and_the_file_is_absent`, codex-cli 0.163.0, 2026-11-05 (spec 027); pipe: `the_gate_is_claimed_only_after_codex_confirms_an_answered_request` |
| `crates/agent-runtime/src/codex/app_server.rs:1404` | Codex app-server `multi_turn` | live: `a_real_codex_thread_survives_its_second_prompt` (`codex/runtime.rs`), codex-cli 0.169.0, 2026-11-16, two turns in one process (spec 027 T034) |
| `crates/agent-runtime/src/codex/app_server.rs:1412` | Codex `steer`, per session, once Codex accepts a `turn/steer` | pipe: `a_steer_lands_in_the_running_turn_and_the_capability_rises_only_after_codex_accepted_it` |
| `crates/agent-runtime/src/local/mod.rs:429` | model endpoint `model_selection` | pipe: `discovery_reports_the_models_the_server_actually_has` (`tests/local_model.rs`, a hand-written HTTP server) |
| `crates/agent-runtime/src/local/mod.rs:434` | model endpoint `multi_turn` | pipe: `the_conversation_is_carried_because_the_server_keeps_nothing` |
| `crates/agent-runtime/src/local/mod.rs:453` | model endpoint `interrupt` | pipe: `interrupting_mid_stream_is_not_reported_as_a_failure` |
| `crates/agent-runtime/src/muse/mod.rs:1961` | Muse `native_permission_bridge`, per session | pipe: `the_bridge_is_partial_until_muse_reports_resolved_by_user_after_tervins_decide`; live: `the_real_host_asks_and_a_denied_command_leaves_no_file`, Muse Code 1.5.5, 2026-12-29 (spec 003 R12) |
| `crates/agent-runtime/src/muse/mod.rs:1970` | Muse `steer`, per session | pipe: `a_steer_lands_in_the_running_turn_and_the_capability_rises_only_after_the_host_said_steered` |
| `crates/agent-runtime/src/isolation.rs:1195` | container tier, per probe | the probe's own reading in the container it ran; `a_container_cannot_write_outside_its_mount_and_holds_no_capabilities` (`tests/isolation_container.rs`) |

### Completions and the macOS section

| Site | Capability | Observation |
| --- | --- | --- |
| `crates/shell-integration/src/completion.rs:191` | a shell completion answer, per answer | reached only after a completion ran; `bash_offers_the_branch_when_a_completion_for_git_is_registered` (`tests/shell_completion.rs`, a real bash) |
| `crates/shell-integration/src/help_parse.rs:238` | a `--help` answer, per answer | the program ran and named the flags; `turning_the_setting_on_is_what_runs_the_program` (`tests/help_parse.rs`) |
| `crates/tervin-app/src/macos.rs:130` | Follow system appearance, per window | `Supported` only when this window reported its theme (`system_appearance_row`) |

### Platform rows on macOS

`observed()` in `crates/tervin-core/src/platform/mod.rs:153` returns `Supported` on the one
exercised platform, so each row that calls it for macOS is a claim of its own.

| Site | Row | Observation |
| --- | --- | --- |
| `crates/tervin-core/src/platform/mod.rs:178` | `pty` | `a_real_shell_receives_input_and_returns_output` (`crates/terminal-core/tests/pty_roundtrip.rs`), a real zsh over a PTY |
| `crates/tervin-core/src/platform/mod.rs:200` | `control_socket` | `the_control_socket_is_owner_only_in_an_owner_only_directory` (`crates/tervin-app/tests/external_control.rs`) |
| `crates/tervin-core/src/platform/mod.rs:245` | `webview_rendering` | every journey in `tests/e2e` drives the real WKWebView window |
| `crates/tervin-core/src/platform/mod.rs:379` | `terminal_multiplexers` | `an_attach_round_trips_the_sessions_windows_and_panes` (`crates/session-manager/tests/tmux_control.rs`), tmux 3.7c |

### Withdrawn to Partial on 2026-11-19

Eight sites had nothing on record that saw them work, and each now says `Partial` with a note
on what was not observed. A scripted peer was not written for any of them: it would observe
Tervin's half only.

- **ACP `interrupt`** (`acp/mod.rs:326`). No test calls `interrupt()` on an ACP session, and the
  scripted agents ignore `session/cancel`. The note: Tervin sends `session/cancel`, and no ACP
  agent has been seen ending a turn on it.
- **ACP `image_input`** (`acp/mod.rs:1547`). Raised on the agent's handshake declaration, which
  is configuration. Since #979 a test sends an image block to a scripted agent over a real pipe, and an agent
  that declared none is refused; no real agent has been seen receiving one.
- **ACP `reasoning_text`** (`acp/mod.rs:287`). Only the normaliser unit test; no pipe test or
  real agent has sent an `agent_thought_chunk`. The reasoning table above moved with it.
- **Claude Code `interrupt`** (`claude/mod.rs:468`). Nothing records the `interrupt` control
  request ending a real turn.
- **Claude Code `file_edits`** (`claude/mod.rs:401`). The normaliser reads `Edit` and `Write`
  calls from hand-written payloads whose shape matches a real 2.1.325 transcript
  (`claude/transcript.rs`, 2026-11-15), but no session Tervin launched has been recorded
  editing a file.
- **Codex `file_edits`** (`codex/runtime.rs:256`, inherited by the app-server). No live run
  recorded a `file_change` or `fileChange` item; `codex/normalize.rs`'s header says the item
  shapes come from the schema.
- **macOS `biometric_confirmation`** (`platform/mod.rs:214`). Worded as the macOS section's own
  Touch ID row (`touch_id_row` in `crates/tervin-app/src/macos.rs`): the gate around the prompt
  is tested, and the prompt itself has never been seen, by a test or by hand.
- **macOS `shell_integration`** (`platform/mod.rs:394`). zsh and bash are driven on a real PTY
  in `crates/shell-integration/tests/real_shells.rs`; fish and PowerShell tests return early
  where those shells are absent. Both were seen reporting a command once, by hand, for #161.

The two `interrupt` rows are read by the interface, and `Partial` there means what the type
says, works with a caveat: the composer's Stop, the Threads list's Pause and the Agents
surface's Stop are drawn for `supported` and `partial`, and a partial note is drawn as text
beside the control (`a_partial_interrupt_offers_stop_and_says_its_note`). Only `unsupported`
and `unknown` hide them.

### What this does not cover

`Unknown` carries no claim and is not listed. `Partial` and `Unsupported` are held to a
sentence by `every_capability_a_runtime_declares_absent_says_why` in
`crates/tervin-app/tests/capability_surface.rs`, which does not ask what a `Supported` level
rests on; this section does, and nothing checks it mechanically. A live test's record is the
date it was last written down passing, not a guarantee that today's binary still passes it.
