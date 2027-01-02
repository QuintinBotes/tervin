# Changelog

Notable changes, newest first. Kept by hand rather than generated from commits: a commit
log says what changed, and this is for what it means to someone using it. Releases before
1.0.0 are in [CHANGELOG-0.x.md](CHANGELOG-0.x.md).

## Unreleased

Nothing here has been published. Tervin is becoming a personal agentic development
environment, and the first phase of that is subtraction. Eight features are gone: most
were doors onto other people's file formats or other people's machines, and one was the
way this program used to reach anybody else. The document that planned Tervin v2 is
marked superseded. Each entry below says what a person who used one of them does instead.

### A new project starts as a plain terminal

- In a folder you never used in Tervin, Board, Agents, Review and the message box are off. Settings, This project switches
  each of them on (#1070). A folder you used before keeps everything.
- A screen that is off is not in the sidebar, More or the palette, and Tervin leaves its key to the program in the pane.
- It still opens when something on it waits for you. Orbit's questions and Tasks in Review are then listed under Waiting on
  you, which they were not before.
- With the message box off, letters from other agents and held prompts are still shown, and a held prompt is still sent.
- Agents that Tervin starts there get none of your plugins, MCP servers or Codex skills until you switch them on, on the
  same page. publish-guard, circuit-breaker and Tervin's own servers always stay.
- Slack, GitHub and SCF are off there too, each with its switch on that page. Off, Tervin posts nothing about that project to Slack,
  not even that an agent waits for you, asks GitHub nothing with `gh`, and asks SCF nothing. It covers those three only.
- SCF cannot be switched off while Tervin holds a run of it for that project: send the run or give it back first.
- In every project, what happened on another computer is no longer posted to Slack, because Tervin cannot tell its project.
- It does not reach an agent you start in a terminal, one in a container, Orbit or a partner.

### Start an SCF run from any Task, and safer approvals

- Start in SCF no longer needs a task on SCF's board first: name none and SCF makes one (#1071). You can still pick one.
- An answer to an SCF approval says which version you read. If it changed in that moment, SCF refuses it, and Tervin sends
  nothing more and asks you to read it again.
- An approval shows its votes and which of them SCF counted, and why SCF would not take yours.
- Board, SCF, Run lists the runners you registered in SCF and removes one, but never while Tervin holds a run.
- An older SCF has none of this. It still works as before, and Tervin says what that SCF does not tell it.

### A Claude Code that did not load Tervin's checks is stopped

- Claude Code ignores a whole settings file with one wrong value in it, and says nothing. It then ran commands with
  nobody checking them. Every start now has to show that it read Tervin's file, or it is ended and the Thread says why.
- This also stops a Claude Code whose own settings have `disableAllHooks`.

### A program that prints faster than the pane is drawn waits

- Very fast output is no longer lost. Above 16 MiB not drawn yet, the program in that pane waits until the pane has caught
  up, as in other terminals; typing, Ctrl-C and every other pane go on (#1073).
- A program that scrolls fast is drawn about a third faster, and no longer slower with every command the pane has run (#335).
- Quitting Tervin while a new terminal was still out of sight, behind another window or a locked screen, no longer puts it on the
  slow renderer for good. Where that has happened, Settings, Appearance says so and has the button that goes back.
- A tmux pane cannot be made to wait, and neither can any terminal while the process that keeps terminals running is still one from
  before this. Where output is lost there, Tervin now says so. Nothing has to be closed for it: that process ends by itself five
  minutes after Tervin is closed with no terminal left in it, and the next launch starts a new one.

### What a real Claude Code and a real Codex showed

- Codex in a pane is offered again after a restart. It never was with Codex 0.180.0, which holds one more session open than the
  one you see (#1006). After `/new` and a message two are open, and Tervin offers neither.
- A note that Claude Code proposes from a Thread waits for you in Diagnostics. Claude Code used to decline Tervin's form by itself,
  so no such note was ever recorded.
- One refusal by Tervin is one Refused row. The second one named it as a hook of yours.
- In a narrow Thread pane the reply box no longer covers the command you are asked about.
- A `codex exec` turn whose process ended without a word no longer reads as working.
- The Agents page says why a runtime lists no model.
- After Run stack-doctor, Fill a pane is offered beside what is missing and no longer beside what is ok.

### Tervin can run a line in a shell kept on a host, and asks each time

- With a shell that stays on a host in focus, Run works on a workflow or notebook of one step. An agent or script can ask
  too, with `tervin ctl send-text --submit`; `list-panes` lists that shell as `kept-shell`.
- Tervin names the machine and the folder there and asks you every time. No rule and no earlier yes answers for you.
- A `.tervin/policy.yaml` in that folder, or above it, can refuse a line or ask about it. What it allows is not used.
- Agree to "Read files on" that host first, once each time Tervin starts, because those rules are read there.
- If the folder or the rules changed, or anything was typed there, before your yes, nothing is typed.
- Tervin says that the line was typed, never that it ran: it sees neither the command nor its result there.
- Not yet: two or more steps, triggers, and changing a file or staging there. What you or an agent types in that shell is
  not judged. No host other than this Mac over loopback has been tried.

### The quick terminal opens over a full-screen application

- It did not appear there before. On macOS it no longer makes Tervin the application in front, so the keyboard goes back
  to where it was when you put it away (#150).
- A Spec with two notes of one kind draws both.

### A local model's reasoning is no longer dropped

- A model that thinks before it answers sends that apart from the answer, and Tervin threw it away without a word while saying the
  endpoint had none. A Thread on Ollama now shows it under Show reasoning. It is never sent back to the model.

### A Task on a Linux machine starts, and its end is read

- An agent's CLI that is only in `~/.local/bin` there, where Claude Code's own installer puts it, is found. The preview says
  where it is looked for (#931).
- A run that tmux lists as ended without saying how is "ended", and its branch can be fetched. On Ubuntu 24.04 that was often
  read as no answer.
- "Pause the run" is refused where that machine's `pgrep` cannot find a process group, as on Alpine. It stopped nothing there.
- A machine whose tmux is older than 3.0 is refused, with its version, before anything is made there. What you typed into such a
  pane was dropped and nothing said so.

### What each agent host has, said for each host

- Settings, Agent tools has a row for Orbit whether or not a host lists it. A host that leaves it out of its list says so, and a host
  that was not asked or gave no list says that instead, never that Orbit is missing (#828).
- It also names the skills Codex finds in the open project, as Codex lists them, beside Muse's. Codex is started for that answer and
  ended; no agent runs (#99).

### An agent's question is a decision

- A question Muse asks names its runtime on the card, and your answer is kept as a decision once Muse has accepted it: on the Spec's Decided
  list and in the Task's next launch prompt. An answer Muse did not accept is not kept (#828).
- A question whose agent is gone, also after a restart, says why it cannot be answered and offers no option.

### What your other tools say, where you look for it

- An approval for a publish or a commit says when publish-guard is installed and has no config, in publish-guard's own words, marked
  Partial. When publish-guard says nothing, Tervin draws nothing: silence is not a clean scan (#828).
- History, Runs draws circuit-breaker's log under a Run when the same debugging session was seen while its command ran
  and was still open when the log was read.
  Each entry reads "recorded by circuit-breaker". It needs a circuit-breaker whose sessions have an id (#828).
- Unknot refuses `accept` and `approve` in the shell of any agent Tervin launched, for as long as the agent leaves
  Tervin's marker in place. It needs an Unknot built with its pull request 658, which the 0.5.1 release does not have (#828).

### Warden's answers in Tervin

- **Ask Warden** on a Spec's Traceability adds what the project's Warden store holds for each named test: passing, failed with its first
  line, quarantined, not tested, or linked to no requirement, with the execution it came from. Usage has two sections more, Coverage by requirement and
  Flaky tests. Tervin repeats Warden's words and works out none of them (#114).
- In the merge queue, a project that has `scripts/warden.mjs` and `.warden/requirements.yaml` gets a Warden check after its own. BLOCK, a run with
  no tests and a suite that failed stop the Task with the reason; another WARN goes on. It runs the Vitest and Cargo suites and not the end-to-end, agent and snapshot steps, and says so.
- It needs a built Warden command-line tool with `coverage` and `gate`. Where there is none, Tervin says where it looked, and in the queue the Task stops.

### ACP 2, for an agent you choose it for

- Settings, Agents has a row for each ACP agent with the protocol version it is asked for and what a session at that version showed. **Request ACP 2**
  asks for version 2 after a sheet that says what your approvals are then worth. Version 1 stays the default and works as it did (#843).
- Under version 2 the agent runs its own commands and writes its own files. It asks and waits, but nothing confirms that a refusal
  stopped anything, so the approval sheet says "not confirmed", only you can say yes, and a refusal is recorded as passed on.
- An agent that goes on after a refusal is named in a warning, and that session is no longer drawn as having a gate.
- An ACP agent is drawn as gated by Tervin only after a session of it opened at version 1.
- ACP 2 is not final, and no vendor's agent has been seen speaking it with Tervin. It was tested with an agent on the official SDK.

### Muse Code as an agent

- Settings, Agent tools offers a Muse Code profile where `muse` is installed. Its Threads ask Tervin, and one refused shell command was seen
  to hold, on Muse Code 1.5.5. Muse can still edit files in the workspace without asking, and your saved Muse rules settle what they allow (#98).
- **Read Muse's models** is on the Meta row under Model providers. Nothing reads them before you press it.
- **Project files for Muse** lists each of a project's own files that Muse can load, with its SHA-256. Muse loads the project's skills,
  rules, hooks and MCP servers only after you agree to exactly those files, and while one is changed, added or removed your answer does not count.
  Hooks and MCP servers run with your rights, and Tervin does not ask you before they act. Seen with a real Muse 1.5.5 for `AGENTS.md`; hooks and MCP servers were not tried (#98).
- A resumed Muse session that opens in another folder than its Thread's is ended before a prompt is sent.
- A Board Task can run on it. A Role that may not edit is not held to that, because Muse edits files in the checkout without asking.
- It is not offered in a container or on another machine.

### Codex is offered again after a restart

- A pane that had Codex open offers `codex resume` with its session after Tervin restarts, as it does for Claude Code. It is typed at the prompt only
  when you press it, and never run. Only where exactly one session was open in that Codex: after `/new` there are two, and nothing is offered (#1006).

### Another hook that changes a command

- When another of your Claude Code hooks rewrites a command, the Thread, the Ledger and a Run's trace name both: what Tervin's hook
  was shown and what the other hook put in its place, which Tervin did not assess. Where that is not known, they say so (#824).
- Such a command is recorded as observed, also where you had approved the first one. Tervin reads this after the fact and cannot stop it.

### An internet window that stays signed in

- **Open a web page and stay signed in**, in the command palette, opens a site in a window of your own that remembers you the next time. No agent can
  open, read or use it. What it keeps is in one encrypted file on this Mac, whose key is in your Keychain, and Touch ID is asked each time
  where the Mac has it (#1038).
- **Forget everything** is in the window's bar and in Settings, Browser. After 30 days without use Tervin deletes it by itself.
- It needs macOS 26. Some sites will still ask you to sign in each time. Google sign-in, passkeys, pop-ups and downloads do not work in it, and it closes when Tervin
  does. Open internet page still keeps nothing.

### A Board for a folder on another machine

- While a shell kept on a host has focus, the Board can show the Tasks of that shell's folder. File one, launch it there, reconnect to it, and send it
  back, reject it or mark it done. The machine and the folder stand at the top (#931).
- Launch asks that host for the folder's commit, and shows every byte it will send first. The folder must be the top of a Git repository.
- The agent there is not gated by Tervin. Marking a Task done merges nothing: the work stays on its branch there. No Specs, Roles, Fetch or
  Resume there yet, and no host other than this Mac's own `sshd` was tried.

### The interface in other languages

- Settings › Appearance › Language: the language of this Mac, English, Afrikaans, Bulgarian, Croatian, Czech, Danish, Dutch, Estonian, Finnish, French, German, Greek, Hungarian, Irish, Italian, Latvian, Lithuanian, Maltese, Norwegian, Polish, Portuguese, Romanian, Simplified Chinese, Slovak, Slovenian, Spanish, Swedish or Ukrainian. It changes at once, and your terminals and what you
  were typing stay. A Mac set to one of them gets it from the first launch (#1039).
- A machine translated them. Where a sheet has a sentence about approvals, rules, secrets or what leaves this Mac that no
  speaker has read yet, it says so and can show the English.
- Errors and notices from Tervin's own engine, the reasons Tervin Rules gives, macOS notifications and the menu bar are still English.

### Refuse a waiting agent from your phone

- Settings, Approvals, Phone opens a page your own phone can reach over your own Tailscale. It lists the agents that wait and can refuse
  them, with your passkey each time: a face, a fingerprint or the phone's passcode. It can never allow one, and never shows the command, the title or the project (#929).
- It is off until you turn it on. Tervin shows the `tailscale serve` line and you run it. One phone at a time, paired again after 30
  days. It works while Tervin is open and the Mac is awake. No real phone has been tried with it yet, and it cannot stop an agent yet.

### Write a command in a text field

- Settings, Appearance, Edit commands in a text field draws a field at the foot of a pane that waits for a command. The mouse,
  selection and undo work in it, ⇧Return adds a line in zsh, and Return runs exactly what you wrote. Off by default (#1032).
- It is for zsh and bash on this Mac. Your shell's own keys do not work in it; ⌘L puts the line at your shell's own prompt.

### Move an agent to another machine

- On the board, a Claude Code agent at rest can be moved to a machine from your ssh settings, with its conversation and its
  uncommitted work (#1035). Check shows what goes, what stays and what is on that machine, before any of it is sent.
- **There, Tervin cannot stop its commands or ask you about them.** The agent's own questions wait in its pane. Its conversation
  holds everything it read or printed, also any secret.
- Everything goes or nothing does. If the connection is lost at the last moment it may already run there. Tervin then starts it in
  neither place until Reconnect has asked the machine. The copy here is kept, marked Moved, and not started again.
- Both sides need the same version of Claude Code. Ignored files such as `.env` stay here. There is no move back yet; Fetch
  brings the work.

### A Claude Code Thread can go on when Tervin closes

- "Keep running when Tervin closes" in Settings, Agent tools is there for Claude Code profiles too, on 2.1.295 or later. It is off until you turn it
  on, and holds for a new Thread you start in a worktree of its own (#911). It was seen with one real Claude Code for half a minute, not for hours.
- **With Tervin closed Claude Code waits at its next tool call**, also at one your rules allow. Codex goes on inside its sandbox; Claude Code asks
  Tervin about every call, so it gets less far. When you open Tervin the waiting calls meet your rules, and it goes on.
- A Claude Code that has not made a tool call yet when you quit ends with Tervin, as before. `tervin agent start` still takes Codex alone.

### Start a Codex agent with Tervin closed

- `tervin agent start --profile <id> "<prompt>"` starts a Codex agent in a worktree of its own, prints its Thread's id and leaves it
  running. When you open Tervin it is there, and what it asked waits for you. `tervin agent list` and `tervin agent stop` see and end it (#1034).
- It needs a profile with "Keep running when Tervin closes" on, and a rule you wrote that allows it. If nobody opens Tervin, the agent is
  ended after 24 hours. Other agents are refused, because nothing can keep them running.

### Agents that write to each other, and one assistant over all

- An agent can leave a message for another with `tervin ctl message-agent`. It waits above that agent's message box and says
  who wrote it. Only you send it, and your own draft stays as it is.
- In Agents you can make one running Thread the assistant. It sees which agents run and what each waits on, and can propose a
  message, a split or a stop. You answer every proposal. There is no assistant until you choose one.

### Moments that could lose work

- Stop, on a Codex agent that went on while Tervin was closed and that Tervin could not take back, now puts what the agent
  printed meanwhile on its timeline. Where this Tervin cannot read that, the question says so before you press (#1049).
- A terminal you open while Tervin still starts stays open, in front of the tabs that come back, and no longer keeps them
  from coming back (#1050).
- A last session that Tervin cannot read at the start is kept. It used to be written over by the new window. Tervin tries again
  first, then opens a new terminal and says so (#1050).
- A window opened for a tab that could not be moved there no longer closes over a file, a conversation or a page you opened in
  it, or over unsaved text (#1050).

### A held prompt that was not sent is kept

- A prompt held for a busy agent used to be lost when sending it failed or the session ended first. It now stays above the message
  box, whole and with its attachments, and says why. It goes when you press Send again, and what is held behind it waits (#1047).

### A password typed in a tmux tab stays out of tmux's log

- tmux keeps what it is sent in its message log, so a password typed at `sudo` in a tmux tab could be read there afterwards. On this
  Mac it no longer goes there (#1046). If tmux does not take it, Tervin says so and does not send it again.
- Still in that log: what you type before the question appears, all you type in a tmux on a host, and a password asked behind an
  `ssh` or a container in the pane, or with a star for each letter.

### zsh in a pane uses your own history and your own folder

- On a Mac, zsh in a pane kept its history in a file of Tervin's, unless your `.zshrc` names one. Ctrl-R and the up arrow did
  not know what you ran in other terminals. It now uses the file they use. What Tervin's file holds is not deleted: it is
  `shell/zdotdir/.zsh_history` in Tervin's folder in Application Support (#1045).
- If your config asks for a shorter history in Tervin alone, take that out: it would now shorten the one file.
- Where your `.zshenv` or `.zprofile` sets `ZDOTDIR`, your `.zshrc` there was not read in a pane. It is now.

### `tervin attach` shows tabs and splits

- `tervin attach`, in Terminal.app or over `ssh`, now draws your kept terminals in the tabs and splits Tervin last saved. It used to
  only list them; `tervin attach --list` does that now, and `tervin attach <id>` is as it was.
- Switch, make and close tabs and splits, and leave, with a prefix key: `--prefix`, or Settings, Shell, or your `tmux.conf`'s, or Ctrl-B.
- Tervin's window does not show a tab or split made there, and there is no scrollback or mouse. macOS only (#1031).

### Completions from the shell on the other machine

- In a pane where you pressed "Show its commands as cards" for a shell inside `ssh`, a container or another shell,
  ⌘E now lists what that shell itself completes. The menu says the choices come from there. Choosing one types the rest of the word
  and presses no Return.
- The line you are shown before that press is longer for it, about 4,100 characters instead of 1,450. It still works in that shell
  only, until it ends, and creates no file there.
- A completion that takes over three seconds there is stopped, and it says so. Nothing is asked with the cursor inside a word, or for a line
  that holds a backquote, `(` or `${`. bash before 5.1 and other shells still cannot take the line.
- Not yet: a pane of a tmux session Tervin attached to, where another client can change the line unseen; descriptions beside the names; and the settings "On Tab" and "while typing", which leave that shell's own Tab as it is.

### Stage all stages only what is listed

- A changed file called `*.txt` no longer brings every other `.txt` file with it, for Stage all and Unstage all. A deleted
  file no longer brings the folder that took its name, and unstaging a rename unstages both names.
- If another window has opened another project since the list was drawn, the press is refused and says so (#1041).

### Read files, Git and text on a host

- With a shell that stays on a host in focus, press "Read files on" that host in the Files column. Tervin shows every script it
  can send there, and after you agree the column shows that machine's folder, what changed in Git, and a search.
- Read only, one connection for each press, and nothing is installed or stored: what comes back is in memory until the pane goes.
- Long files, large folders and large answers are cut off, and it says so. If the connection drops, nothing half-read is shown.
- Git status on this Mac no longer misreads a changed file whose name starts with a space, or with `R` or `C`, digits and a
  space. "Stage all" could name another file.
- It needs Git 2.15 or newer there, and says so. A repository with a split index is not read, because Git writes to it at every read.
- The machine a sheet names is now the one a command goes to, also where your ssh config has a `Match sessiontype`.
- Not yet: Review itself, a plain `ssh` pane, a Task on a host, and that project's `.tervin/`. Tried on this Mac and on
  Linux virtual machines on it, not over a real network.

### Tabs inside a split, and columns that scroll

- One split can hold several panes, with small tabs of its own: "New tab in this split" in a pane's menu or the command
  palette. Two more rows there put a pane in the next split's tabs and take it out. None has a key until you give it one.
- "Arrange panes: columns that scroll" gives every pane of a row the same width and lets the row scroll sideways.
- A pane out of sight that waits on you is marked in the row above, with a glyph, and in words at its end.
- Switching broadcast on leaves out panes you cannot see, and names them.
- Closing a pane that has tabs beside it goes to the next of those.

### A browser page beside a terminal

- A preview can sit in a pane of its own: "Open preview in a split" and "Open internet page in a split" in the command palette, or
  "Open in a split" on a preview listed on Agents. Above the page are back, forward, reload or stop, and its address.
- The page is still a program of its own with no way into Tervin. Its window follows the pane, and goes away while anything is
  drawn over it. A question from Tervin waits until macOS says the page is gone, and a page that does not go is ended.
- A press in the page types into the page. ⌘L there goes back to Tervin, ⌘W closes the pane.
- After a restart a local page opens again, without what followed a `?` or `#` in its address. An internet page asks for its address,
  because Tervin does not write it down.
- `tervin ctl list-panes` calls such a pane a `page`. A layout in `.tervin/` opens one as a terminal.
- Not tried by a person yet: a press in the page, full screen, and a second display.

### An agent's conversation beside a terminal

- A Thread can sit in a pane of its own: "Open in a split" in its menu, in the Threads column or on Agents, or in the command
  palette. Read it as it streams, write to it, answer its approvals and stop it there. The pane moves, floats, docks and comes
  back after a restart as any other does.
- Closing the pane does not stop the agent, and a question about closing its tab says so.
- A message typed while another one was being sent is no longer emptied with it.
- `tervin ctl list-panes` calls such a pane a `thread`. A layout in `.tervin/` opens one as a terminal.

### A file beside a terminal

- A file can sit in a pane of its own: "Open in a split" in the file panel, the file list's menu, the menu of a file link in
  a terminal, or the command palette. It is the same viewer and editor, and the pane moves, floats, docks and comes back after a
  restart as any other does.
- One file open twice in a window is one text. A save that would overwrite somebody else's change now asks what to do.
- Tervin asks before a quit, a log out or a closed window would lose unsaved text, and names the files. It used to lose it.
- `tervin ctl list-panes` says of each pane whether it is a `terminal` or a `file`. Nothing can be typed into a file pane from
  outside, and a layout in `.tervin/` opens one as a terminal.

### A Ghostty theme colours the whole terminal

- A Ghostty theme, from your Ghostty config or imported as a palette, now also sets the terminal's background, text and cursor.
  If you already use one, your terminal looks different from now on: like Ghostty. Pick another palette, or empty
  Background in the palette's editor, for Tervin's own background again.
- Only panes change. Text and marks that would be too close to the background to read are drawn lighter or darker.

### A program can ask for the clipboard

- When a program in a pane asks to read the clipboard (OSC 52), as an editor does to paste, Tervin now asks you each time. It names
  the pane, the machine and the size, and hands nothing over without your yes. Before, it always refused.
- It refuses at once while the window is not in front, and in a pane without shell integration. A program on another machine may not ask until you let its host, in the
  row that says it was refused; Settings, Tervin Rules lists those hosts. That is apart from who may write the clipboard.
- A question goes after 30 seconds, or when the command ends. After you refuse, that pane cannot ask again for a minute.

### Quitting asks only when something runs

- With only idle terminals open, Tervin quits at once. They go on, as before, unless you switched that off.
- It still asks when a command or an agent runs, and when it cannot tell: a pane without shell integration, on another
  machine, in tmux, or one it lost sight of. A script that starts no program of its own, in a kept terminal no window has
  shown since Tervin started, is not seen. "Quit and End Terminals" is in that question; Settings, Shell ends idle ones.
- It now also asks, and names them, when a file, a notebook or a spec has changes you have not saved. Before, those were lost.

### Dictation on this Mac

- Turn it on in Settings, Appearance, Dictation. ⇧⌘M, or Dictate in the composer, opens the microphone; press again to stop.
  The words wait in the composer or at the pane's prompt. Nothing is sent and no Return is typed. Escape throws them away.
- "Microphone on" stands at the top of the window while it is. It closes by itself after two minutes, at a password question and when you go elsewhere.
- macOS recognises the speech on this Mac. A language it can only do by sending the sound to Apple is refused.
- Once macOS lets Tervin use the microphone, programs in its panes can use it too. It does not work under `pnpm app`.

### A list of what Tervin sent

- Diagnostics, Requests, or "Requests Tervin made" in the command palette, lists every request Tervin itself sent off this Mac
  since it was opened: when, for what, to which host, how it ended, and how many bytes where Tervin counted them. Filter by
  kind, and copy what is shown.
- It never holds a path, a header, a token or any contents. It is kept in memory only, the newest 200 of each kind.
- Where Tervin asked `git`, `ssh`, `gh` or another program, the row says so. What those programs, agents and shells
  send by themselves is not in it, and the group says that too.

### Copy a whole folder from a host

- Connections, Copy files: "Folder from" brings a folder with everything in it. Tervin first asks the host for the names,
  shows them all, and refuses when two would become one file on this Mac, naming them.
- Links are refused unless you choose to leave them out. It goes into a new folder, so nothing here is replaced.

### Several secrets for an agent, each for one site

- Settings, Agents, "Secrets by a local address" takes up to eight on a profile, each for its own site and for reading only. The one
  you had stays. Adding another does not ask you to paste the first again.
- Each row says what it was last used for since Tervin opened, with Forget and Remove.
- An answer that holds any of the secrets Tervin holds is withheld from the agent.

### Claude's agent teams as splits

- Settings, Bridge, "Open Claude's agent teams as splits" lets the members of a Claude Code agent team open as Tervin's own splits,
  beside the pane you started `claude` in. It is off until you turn it on, and needs external control on.
- You approve each member's start once. At most four panes, and your keyboard stays where it is. Your own `tmux` works as before.
- It was tested with a program that makes the calls Claude Code is known to make. No real team has been seen opening here yet.
- Fixed with it: `split-pane` and `open-tab` no longer start an agent your default terminal profile runs, which waits for your press as at launch,
  and `close-pane` no longer moves your keyboard into the pane that is left.

### Command cards in tmux tabs

- A tab or split you open in a tmux session on this Mac now has command cards: the command, its output, how it ended, how long
  it took and where. So has the first window of a session you start here. It works for zsh and bash, and changes nothing in
  your tmux settings.
- A shell tmux already had is left alone. Its pane says it is not recording, and "Show its commands as cards" shows the one
  line that sets it up. You press to send it.
- Attach again and recording goes on. What ran in between is on the screen and not in the cards, and the next card says so.
- fish and other shells, and a tmux on a host, have no cards in tmux tabs yet.

### External control and agent profiles, made stricter

- A line a tool submits is read with the aliases its pane has now, in zsh. Before, an alias you had changed in the pane was read as it was
  when Tervin started, so a rule could answer for one line while another ran.
- Where Tervin cannot know what a line runs, you are asked each time and told why, whatever a rule allows: a line that runs a shell
  function, and **every line a tool submits in bash, fish, Nushell or PowerShell**, which do not tell Tervin their names. A deny still denies.
- A word of a message that spells one of Tervin's own hidden flags is only a word: `tervin ctl send-text … -- --tervin-daemon notes.txt`
  started a daemon and deleted the file.
- Saving an agent profile no longer writes over an edit of `agents.toml` that Tervin has not read yet, or a change made in another
  window. Nothing is saved, Tervin says so and reads the profiles again. An edit saved in the same instant
  as the profile can still be lost.

### Model endpoints

- A failed turn no longer shows a key that is part of the endpoint's address. It names the host and port only.
- A letter that arrived in two halves is no longer garbled, and an answer ends when the server says so, not when it hangs up.

### Hide the tab strip, and type in several tabs at once

- Settings, Appearance, or "Hide or show tab strip" in the command palette, hides the strip. The sidebar then says how many tabs
  there are, which want you and which ended, and its menu goes to one or brings the strip back.
- A tab's close button can be on the left.
- Broadcast can reach panes in other tabs. Search the palette for "Broadcast also to": every pane is named in the row that
  adds it, and each tab it reaches says "broadcast".

### What a pane runs in

- Settings, Readouts: each pane can show its Python environment, its Node version and its Kubernetes context beside its folder and
  branch. Each has its own switch, and all three are off until you turn them on.
- Tervin runs no program for them. A Node version is shown where the folder names one, as with nvm, fnm, mise and
  Homebrew, and not for a volta or asdf shim or the installer's `/usr/local/bin/node`.
- "What this pane runs in" in the command palette says all three once.

### A setting changed in one window holds in all of them

- A setting, a key or a palette you change in one window is in force in the others straight away, the quick terminal included.
  Before, an older window could turn a setting back on that you had switched off, paste history and covered secrets among them.
- The same holds for notifications: an old window no longer switches command text for Slack back on.
- Switching paste history off empties the list in every window.
- A readout or a sound you saved in `settings.toml` is kept when you change another one in Settings before the file is applied.
- A window with an old list no longer allows clipboard writes again from a host you had taken out in another one.
- Change history has one row for one change, however many windows are open.

### Settings from another terminal, and sets of settings

- Settings, Appearance, Settings from another terminal reads the font, colours, cursor, keys and profiles of iTerm2, Terminal
  or Alacritty when you press Read, or from a file you choose. You see what each line becomes in Tervin, and only what you
  tick is taken. The rest is listed with the reason. Their files are never changed.
- A profile becomes a terminal profile beside yours. Its command is shown, and is taken only with a tick of its own. A key that
  would type something, and a setting that lets a program do more, are not taken.
- Settings, Appearance, Sets of settings keeps named copies of your appearance, terminal settings and keys. Switch between them
  there or from the command palette. Change history puts back what a switch changed.

### Spaces, and docked and floating panes

- A space is a whole strip of tabs with a name. ⌃⌘N makes one with a new terminal in it, and ⌃⌘] and ⌃⌘[ go to the
  next and the one before. Their names stand before the tabs once there are two; until then nothing is drawn, and a
  new tab is always a new terminal in the space you are in. Drop a tab or a pane on a name to move it there, or
  use the command palette. A space ends with its last tab.
- A name says how many panes in that space wait on you, and ⌥⌘U goes to the next one wherever it is.
- ⌥⇧⌘F floats a pane over its tab, and puts it back. Drag its bar to move it and its corner to resize it.
- Dock pane at the left, right or bottom keeps one beside every tab of its space. Drag a pane's header to the outer
  edge of the terminal, or use the command palette. ⌥⌘O goes between the tab and what floats or is docked.
- None of it restarts a shell. ⌘Z undoes a float, a dock and a move, and a restart brings the arrangement back.
- A floating pane that covers the pane you type in steps out of sight until you go back to it with ⌥⌘O.
- Closing a tab leaves its floating pane open, as a tab. tmux's own panes cannot float or dock.
- Moved to another window, a floating or docked pane arrives as a tab, and any tab in the space on screen there. A
  saved layout opens in the space you are in, with its panes floating and docked as they were.
- Tools using `tervin ctl` cannot make a space, move a pane to one or change the one you are looking at.

### Pictures, PDFs and diagrams in the file panel, code to the prompt, and saving by itself

- The file panel shows a PNG, JPEG, GIF, WebP or SVG as a picture, and a PDF one page at a time. A PDF page is a picture
  too: its text cannot be selected or searched, and its links and form fields are not there.
- A Mermaid block in a Markdown file is drawn as a diagram. One that cannot be read shows its text and what is wrong.
- Put at the prompt, under a code block, types it at the focused pane's prompt with no Return. A block of more than one line
  is refused, because a shell would run every line of it but the last.
- Settings, Appearance, Save files by themselves: a second after you stop typing. Not where the file changed on disk.
- Settings, Appearance, Format on save: by the language server you turned on for the project. A file it could not format is
  saved as it is, and the panel says so. Both are off until you turn them on.

### Copy files to and from a host, Tailscale machines, and mosh

- Connections, Copy files, beside a host: say what to copy and where, and Tervin shows the whole `scp` command. A press opens a
  pane with it waiting; you press Return, answer what `scp` asks and see its progress there. A file
  from a host goes into a new folder, so nothing on your Mac is replaced. Files
  come back one at a time, not whole folders. On the way there, Tervin says that it has not looked on the host.
- Connections, Tailscale: List machines asks your own `tailscale` and shows each machine and whether Tailscale says it is online.
  A press opens one over `ssh`. If Tailscale is not installed, stopped or signed out, it says which.
- `mosh` counts as the machine it goes to, as `ssh` does: in Tervin Rules, in a pane's own mark and in Blocks. With `mosh` installed,
  Connections has Open with mosh beside a host reached directly. No Blocks form over it, and Tervin says so.

### Links open in the app you choose, and `tervin://` opens a tab, a layout or a page of Settings

- Settings, Advanced, Open web addresses in: choose an app for a site, such as github.com in one browser. Without a rule an
  address opens in your default browser, as before. If the app is gone, Tervin says so and offers the default browser.
- `tervin://tab/<path>` opens a new tab in a folder, `tervin://layout/<name>` shows a saved layout with its folders and commands
  and asks before it opens, and `tervin://settings/<page>` shows a page of Settings. A link never runs or types anything.
- A `tervin://` link that starts Tervin is now shown once the window is ready. A link to a Thread was lost there before.

### Past notices, a sound of your own, and muting a tab or a project

- Settings, Notifications lists the last twenty notices of each kind since Tervin opened. Press one to go to its pane or
  Thread; Tervin says so when that is gone. "Past notices" in the command palette goes there.
- Choose which sound a notice makes: macOS's default, one of the sounds your Mac has, or a file of your own, which Tervin
  copies. Any but the default has a volume. Tervin plays those itself, so a Focus does not silence them.
- Mute a tab from its menu, or a project from Settings or the palette: no macOS banner, sound or bounce from it. The tab says
  that it is muted, and an agent that waits for you is shown and announced in the window as before.

### Emoji and joined characters

- A pane that comes back after Tervin restarts has every emoji and joined character as wide as it was, so the cursor and the
  text after one are where they were. Emoji newer than 2018 now take two cells.
- Settings, Appearance, Emoji widths draws a flag, a skin tone or a joined emoji as one character. It is still off, because zsh
  and bash lose their place in a command that holds one; fish does better with it on. It now reaches the panes you open after
  you change it, and an open pane keeps its widths. A program can also turn it on for itself (mode 2027).

### Pause an agent nobody uses

- Settings, Advanced, Shell integration, Pause idle agents: an agent you started in a pane is paused when its turn has ended and nobody has used
  the pane for 10 minutes, or the time you choose. The pane says so, and it goes on when you go there or type. Off by
  default. Never while it works, waits for an answer or runs a command, and it goes on if Tervin quits or crashes.

### Typed letters appear at once on a slow link

- In a pane that `ssh` took to another machine, what you type is drawn before that machine answers. It is underlined until
  the machine has shown it, and goes away if it was wrong or never comes.
- Nothing is drawn until the machine has shown a letter you typed since the last Return, so not at a password question. On a
  fast link and in full-screen programs nothing changes. Settings, Appearance turns it off.

### Fork Claude Code, shorten a conversation, and a web page as context

- Fork into a new worktree is in a Claude Code Thread's menu too. Tervin has not seen a real one work yet and says so there. It
  checks each one, and stops the copy if Claude Code goes on in the original conversation.
- Shorten the conversation, in a Thread's menu, asks the agent to summarise what came before, where the agent has a way to do
  that (docs/AGENTS.md says which). It asks you first. The timeline says so when the agent reports it, with the token counts it
  gives. Tervin has not seen a real agent do it yet.
- Attach a web page, in the command palette: type an `https` address and press Fetch, read the text, then attach it. Nothing on
  your Mac or your network can be fetched, and the site gets no cookies.
- Ask for a first AGENTS.md, in the command palette and beside the list of instruction files, puts a request in the composer.

### MCP servers that need a sign-in, and a list to choose one from

- Settings, Agents has the MCP servers Tervin gives to agents that speak ACP. Press **Check** and, where a server wants a sign-in,
  you see who signs you in, which address opens and what is asked for before your browser opens. The token is in your Keychain,
  is renewed as it runs out, and is never given to the agent. Sign out deletes it. Claude Code and Codex still do their own.
- A server of the older SSE kind works, with `"type": "sse"`. It used to make the whole of `mcp.json` unusable.
- **Choose from a list**: a handful from their publishers' own pages, the names in your other tools' files, or a registry whose
  address you type. Each says where it comes from, and nobody here has reviewed them. Choosing fills in a form, and nothing is
  added until you press Add.

### Hand a command, a picture or a file to an agent

- A finished command's card and a file in the file tree have **Attach to an agent prompt**. It is put beside the prompt,
  where you see exactly what goes, and nothing is sent until you send it. Of a file, only the path goes.
- Paste a PNG or JPEG into the composer, or drop one on it, for an agent that takes pictures. For one that does not, Tervin
  says why.
- Pasting a picture into a pane with the keyboard types a file's path for the agent running there, with no Return. On a host you reached with
  `ssh` and a name from your config, Tervin shows what it would copy and where, and asks first.
- The composer says when text you attach holds something that looks like a key, a token or a password.
- A picture for a local endpoint was left out without a word, and an ACP agent that takes none was told so in your place. Both
  are now refused, and you are told.
- With `disclosure.prompt_text` on, a tool that reads a Codex or Muse Thread with `tervin ctl read-thread` got the text you had
  attached with the prompt too, a command's output among it. It now gets what you typed and how long the attached part was. An
  older prompt that Tervin cannot divide, and a handoff's packet, are withheld whole, and so is what Codex or Muse said about
  a failure or an error, which can repeat the prompt.

### Tab templates, what ⌘T opens, and layouts with several windows

- A saved layout can ask before it opens. Write `{{branch}}` in a command and choose what it asks for: text, a folder, a
  branch or a host. It can also open in a folder you choose, or in a new Git worktree. You see every folder and every command
  with your answers in it, and one press opens them and runs the commands. Tervin never removes the worktree.
- "New tab in a Git worktree" in the command palette asks for a branch and opens one terminal there.
- Settings, Appearance, New tab opens: a terminal, as now and by default, a Git worktree, or one of your saved layouts. ⌘N and
  the + button always open a terminal.
- Settings, Appearance: the folder a new window, a new tab and a new pane start in, each on its own.
- A layout can hold every open window: turn on "Every window" where you save it. A layout you saved before opens as it did, and its
  commands are still typed and not run.

### Errors, hover and go to definition in the file panel

- They come from a language server that is already on your Mac: rust-analyzer, typescript-language-server, gopls,
  pyright-langserver or clangd. Tervin installs none.
- It is off. The bar under the editor turns it on for one project, after it shows the program's path, its arguments
  and the folder. The server can run the project's code and use the network.
- Errors are underlined and listed, and each goes to its place. Hover with the pointer, or press Describe. F12 goes to the
  definition; one outside the project is named and not opened.
- The marks go when you type and come back when the server has read the new text. The bar says when it has not answered.

### Move a running tab or pane to another window

- Drag a tab out of the strip and let it go: over another Tervin window it goes there, anywhere else it gets a window
  of its own. What runs in it keeps running. The menus of a tab and of a pane and the command palette have the same,
  and "Move tab to new window" and "Move pane to new window" can be given a key in Settings, Keyboard.
- The scrollback, the finished commands with their bookmarks, the command still running and a full-screen program such
  as vim go along. Images already on the screen do not.
- If the other window closes or does not answer, the tab stays where it was, and Tervin says so.
- A tmux tab stays in the window that attached it.

### What the line at the prompt says

- In zsh, Tervin offers what an alias at the start of the line stands for, in ⌘E's menu, and under the line if you list
  completions while you type. Press it and the text takes the alias's place. Nothing runs, and what you typed after it stays.
  An alias that would run differently once typed, such as `ls='ls -G'`, is not offered.
- ⌘E shows each option on the line with its line from the program's own `--help`, or says there is none. It runs a program only
  under the switch and the rules that were there: never one whose options your shell completes.
- Describe a command types only at a prompt your shell says it is at: no longer into a full-screen program, a pager or a password
  question. Anywhere else, a shell without Tervin's integration among them, it says so and you can copy the line.

### Completions on Tab, or while you type

- Settings, Keyboard, Completions says when the menu of your shell's completions opens: on ⌘E only, as now and by
  default; on Tab; or while you type.
- On Tab, two answers or more open the menu. With one or none, or where Tervin cannot tell, your shell gets the Tab,
  after a wait of a second at most. Tab again in the menu gives it to your shell.
- While you type, the list is under the line once you pause inside a word. ↓ goes into it, Escape closes it for that
  prompt, and Return runs what you typed unless you marked a row.
- The menu has a field that narrows the rows, also by letters in order: `crpk` finds `cherry-pick`. A chosen row types
  the rest of the word and no Return.
- Nothing is asked in full-screen programs, at password questions, on another machine, in a terminal profile that runs
  another program than your login shell, or while text follows the cursor, which includes the grey text of
  zsh-autosuggestions. Tab and typing do not complete a path below another folder under zsh, or a name that needs
  quoting: Tab leaves those to your shell.

### The quick terminal opens where you want it

- Settings, Keyboard, under its key: the edge of the screen it opens at, how much of the screen it takes, the screen
  with the pointer or the main one, whether it hides when you go to another window, and whether it stays above other
  windows. It starts as it was. In `settings.toml` they are under `[quick_terminal]`.
- It does not hide while a question of its own is open, such as the one before a paste of several lines.
- With a Retina screen beside one that is not, it now opens on the screen the pointer is on.

### A picture behind the terminal

- Settings, Appearance: choose a PNG or JPEG from this Mac. It is off until you do. It is drawn dimmed, behind the
  terminal only, and never blurred. The slider stops where text in the terminal's own colours would be hard to read:
  sooner for a bright picture on the dark terminal, and for a dark one on the light terminal.
- Tervin keeps its own copy, so you can move or delete the original. "Remove the copy" deletes it.

### Terminals keep running after you quit or update

- Your terminals now go on when you quit Tervin, update it, or it crashes, and the next launch shows them again.
  Before, that needed `tervin daemon start`. A switch in Settings, Shell turns it off from the next launch.
- Quitting names the terminals that go on, also ones at a prompt, and "Quit and End Terminals" ends them all.
- Settings, Shell lists what is still running, with a Stop on each. `tervin attach` shows one in any other
  terminal; Ctrl-\ and then `d` leaves it running.
- An update that cannot use the process holding them names them and asks before it closes any.
- Agents Tervin started, and the quick terminal, still end when it quits.

### Your editor, your login, your Dock, and a search in Settings

- Settings has a search field (⌘F there). It looks through the name and the explanation of every setting, closed
  groups included, and takes you to the row. Return takes the first result, and the arrow keys walk the rest.
- The command palette can show one kind of result: type `branch:` or press a kind under the field. Press it again,
  or delete the word, to see everything.
- Settings, Advanced, "Open files in": an editor found on this Mac, or a command of your own. A press on a path in a
  pane then opens it at the line and column. Tervin's file panel is still what you get until you choose.
- Settings, Advanced, "Start at login" (off) asks macOS and shows its answer. macOS may refuse a build that is not
  signed, and then the row says so.
- Settings, Advanced, "Hide the Dock icon" (off). The menu bar item brings the window back, and so does opening Tervin
  again. If the menu bar item is not there, Tervin keeps the Dock icon and says why.
- Finder, Open With, Tervin on a `.command` file shows the whole file, where it is, and whether it came from the
  internet. It runs in a new tab only when you press Run, and not if it changed after you read it. Tervin does not
  become the default application for these files.

### Cards for commands inside ssh and containers

- In a pane whose shell is now inside `ssh`, a container or another shell, the header offers "Show its commands as
  cards". It shows the whole line Tervin would type there; one press sends it, and each command you run there then
  gets a card with its output and exit code. It lasts until that shell ends, creates no file there and is asked
  again every time. zsh keeps the line in its own history, as it keeps any other.
- It works in bash 5.1 or later and in zsh. It is refused in other shells, and while a command, a full-screen
  program or a password question has the pane or something is typed. After you have run something there, press
  Control-C at the prompt first, so Tervin can tell that no line is unfinished. If the shell does not answer in 10 seconds,
  the pane says it did not work and draws no cards.
- The cards show what that shell reports, which Tervin cannot check. They are not used for suggestions, rules,
  steps or the ledger. The `ssh` or `docker exec` card stays "Still running" and ends with its own exit code.

### Another app icon, and `tervin ctl` for windows and settings

- Settings, Advanced, App icon: the standard one, a light one, a grey one or a black and white one, in the Dock while Tervin
  runs. Finder, and the Dock while Tervin is closed, keep the standard one.
- `tervin ctl list-windows` names the windows and the panes in each, and `focus-window --pane <id>` brings one forward. It
  waits while you are typing, and is refused if you go on; it never puts Tervin in front of another application.
- `tervin ctl list-settings` and `get-setting <name>` read the settings `settings.toml` may hold. No verb changes one.

### A script can open a pane beside its own

- `tervin ctl split-pane right` or `down`, with a directory if you like, opens a shell beside the pane the script
  runs in, never beside another. Nothing is typed in it and your keyboard stays where it was. It works only while
  external control is on, Tervin Rules can deny it, and each one is in the audit log.
- One script can have four such panes open. In a tab that follows a tmux session it opens none, and a notice says so.

### Undo a layout change, and tmux's keys and words

- In a pane, ⌘Z undoes the last split, move, resize or close and ⇧⌘Z does it again. An ended process does not
  come back: undoing a close opens a new shell in its place, for the last close and within a minute. Undoing a
  split asks before it ends something running. In a tab that follows a tmux session it says that tmux arranges it.
- Settings, Keyboard, tmux keys (off) puts tmux's defaults behind Ctrl-b, and lists the ones Tervin has no action for.
- `tervin ctl` reads tmux's words for the verbs it has, such as `split-window` and `send-keys`, and refuses the others by name.
- `tervin ctl wait-text` waits for text on a pane you let an agent watch, once, from the pane's menu. The agent is
  told yes or no and never the text, and Take this screen back in the same menu ends it.

### Suggestions at the prompt do more

- ⌘→ types only the next word of the grey suggestion. ⇧⌘⌫ stops that command being suggested, in every project;
  Settings, Keyboard lists the ones you stopped, with a button to bring each back. Both keys go to the program
  when no suggestion is drawn.
- Settings, Keyboard, "Ask your shell when history has nothing" (off): when you stop typing, Tervin asks a shell on
  this Mac what completes the word, and gives that shell no network. Your completion scripts then run without a key
  press. Under zsh it does not finish a path below another folder, because zsh answers with the last part of the
  path only.
- ⌘E under zsh: a word with only one completion is offered whole. It was offered as its missing letters, `ut` for
  `git checko`.

### A mistyped command is offered with the right spelling

- After "command not found", or when git does not know a subcommand, the line you probably meant is under the card.
  Press it and it is at your prompt; you press Return. It comes from the programs, aliases and functions on this
  Mac and from git's own message, and nothing is sent anywhere. Nothing is offered when nothing is close, or when
  nothing tells two close names apart.
- Only the first word of a line, or git's subcommand, is looked at, and git's message only in English.

### Search the text of every file, and of every open terminal

- Search everywhere (⇧⌘F) has a new group, Text in files: lines of the files in the open project, read as they are
  now and kept nowhere. Press a line and its file opens there. Files git ignores and hidden files, such as `.env`,
  are left out.
- Match case and Regular expression are beside the search field. Results are drawn as they come, Stop ends a search,
  and the group says when it ended early and what it left out.
- Open terminals are now searched in full, finished commands included, newest line first. A pane that is reading a
  password is left out, and the group says so. Terminals are searched for plain text only.

### A project's ignore files can no longer hang the window

- A `.gitignore`, `.ignore` or `.git/info/exclude` that is a link, not a regular file, or larger than 256 KiB is not
  read. The rest of the project is still listed, without that file's rules. Before, one that never ended could fill
  the memory as soon as the folder was opened.

### Tervin can use your Ghostty config

- Settings, Appearance, Ghostty config has one switch. With it on, Tervin takes your font and size, your theme's
  sixteen colours, cursor style and blink, scrollback lines, smallest contrast, padding, font weights, copy on select,
  right-click paste, Option as Alt, dimming of the other panes and whether the pane under the pointer takes the keyboard
  from the files Ghostty reads, and the keys for actions Tervin has too.
- Its keys can be sequences of any length, and one key can do several things in turn (#1004). Key tables are not used.
- A key that ends a sequence without completing one now sends the keys before it to the program too. Before, those
  were lost. This is so for every sequence, tmux's Ctrl-b included.
- What you set in Tervin wins. Settings shows the line each value and key came from, and lists every line it does
  not use with the reason. Of a padding written as two numbers it uses the first for both sides, and says so.
- A key that would type or send something to the terminal is never taken over. Tervin never writes Ghostty's files.
- It is on at the first launch of Tervin on a Mac that has a Ghostty config. If you already use Tervin, you are told
  once that it is there, and nothing changes until you turn it on.

### Notices for passwords, quiet hours, and a question before quitting

- A command that asks for a password in a tab you are not looking at marks the tab and says so. macOS tells
  you when Tervin is not in front. The notice names the program and the tab, never what it asked.
- Settings, Notifications: how long a command must run to be worth a notice, a sound per kind of notice and a
  Dock bounce, all off, and quiet hours. In quiet hours macOS shows a notice when they end. Tervin's own window
  still shows what waits on you.
- Quitting asks when a command or an agent is running, and names what ends and what goes on without Tervin.

### Files: make, rename and move to the Trash

- Right-click a row in the file tree for New file, New folder, Rename and Move to the Trash. New, at the top, makes
  one in the folder the tree lists. Nothing that is already there is replaced.
- An edit you have not saved is named first. A rename takes it along; the Trash loses it, and says so.
- A link is not moved to the Trash, and neither is anything where macOS has no Trash. Tervin does not delete it
  another way.
- **Vim keys** in the file panel's editor, off until you turn them on in Settings. `:w` saves. Every key of the app
  still works, and Escape closes the panel only when Vim has nothing to leave.

### Commit, push, compare and edit a line in Review

- Commit and push in Review commits what is staged, with your message, and shows every file it takes first. Your
  hooks and signing run, and what they print is shown. If the staged files changed since you read them, nothing is
  committed; if a hook changed the commit, it says which files.
- Push is a button of its own. It shows the remote, the branch and the commits that go, passes Tervin Rules, and
  never forces: a push the remote rejects is reported as rejected. No agent, trigger or script can press it.
- Compare shows what a copy of the repo committed since it left any branch, tag or commit.
- Lines in an uncommitted diff can be edited where they are drawn, one or several next to each other: press Edit on one
  and "Edit to here" on another. You can add lines and remove them. They are saved to the file, unless the file changed or
  the file panel holds an unsaved edit of it.
- Pull request opens one on GitHub from any branch you have pushed, through your own `gh`. You choose the branch and the one
  it goes into, and see and change the title and the text first. A branch that has one shows it instead. Nothing is pushed.

### Extensions that carry palettes, workflows and saved commands

- Settings, Advanced, Extensions installs one from a folder. You see every file and command line in it first.
  What it adds is listed under its name, and Remove deletes Tervin's copy.
- Each extension in use has a switch. Off, nothing of it is offered and its program is stopped, and it stays off
  through an update. The page lists what you have, then what Tervin does not use and why, then where to get more.
- The sheet before an install has the SHA-256 of each file as well as the one over all of them.
- If a file in the installed copy changes, the extension is not used until you have read it again.
- Or from a Git address: a public `https` one, at a commit, or a branch or tag that Tervin turns into a commit.
  The list and the row show the whole commit. Tervin connects when you press the button and never by itself.
- Check for an update, on an extension's row, reads the same address or folder again. You see what the new version
  newly asks for, then each file that differs, and take it or leave it. What you have stays in use until you do.
- Tervin keeps the version an update replaced, and Go back puts it back. If a GitHub repository's number changed, the
  sheet says it is another publisher's.
- An extension can also run a program. It starts only when you press Start on its row, and keeps running when you
  change project.
- macOS keeps that program from your files and the network. Tervin checks that on your Mac before the first start, and
  if the check fails the program does not start. An author can ask for the network, or to run unconfined, and you
  read the reason before you install. Tervin does not stop what an unconfined program does on its own.
- What the program may ask Tervin for is listed with a switch for each: show a status, rows, a form or a badge,
  and read which folder each pane is in. It cannot ask to answer an approval or to read what a pane printed.
- Settings, Advanced, Extensions can read catalogues: signed lists of extensions, each at an address you add. Tervin
  comes with none. You see the key's fingerprint before you add one, and another key later stops the read.
- An extension whose files a catalogue revoked is turned off when you next read that catalogue, and its row has the reason.
- `tervin extension catalogue <folder>` checks the entries of a catalogue you run or want to be in, and writes its next list for
  you to sign. `catalogue/` in Tervin's repository is a folder to start one from. There is no catalogue yet.
  You can remove it or turn it on again. Listed does not mean reviewed: nobody has read the code for you.
- What a program says about a pane is in that pane's header, under the program's name, and goes when it stops.
  A project's sidecar can also put a badge and rows on a Task's card. Neither can say approved or waiting there.
- To write one: `tervin extension new`, `check` and `pack`, two examples in `examples/extensions/`, and
  `docs/EXTENSION-API.md`, whose contract is number 0 and may change.

### More settings for how the terminal looks

- Settings, Appearance has the weight of terminal text and of its bold text, letter spacing, and a smallest contrast
  between text and what is behind it. They hold for the grid and for finished commands.
- The space between a pane's edge and its text is yours to set, at the sides and above and below, from 0 to 40 px.
- A full-screen program can have the whole pane, with no margin around it, and finished commands can be drawn closer.
- Interface size draws the whole window from 80% to 150%. ⌘= and ⌘- change the terminal font alone, as before.
  The quick terminal's window keeps its own size.
- Each starts as Tervin looked before, and each is in `settings.toml`.

### More the mouse can do in a pane

- Settings, Appearance: the pane the pointer moves into can take the keyboard, and a middle-click or a right-click
  can paste as the Paste command does, with the same question about several lines. Both are off until you choose them.
- With right-click set to paste, Control-click opens the pane's menu. A program that uses the mouse keeps its clicks.
- Hold Option and drag to select a rectangle in the live terminal. An Option-click still selects what it is on.
- The pane's menu can keep the mouse from the programs in that pane, so a drag selects text in one that takes it.
- Copy with lines joined, in the same menu, takes out the line breaks a program put at the edge of the
  pane. It joins only a line that fills the width exactly, and Copy still copies what is on screen as before.
- Double-click a divider to even out the tab's panes.
- Paste in the pane's menu no longer adds what you paste at a password prompt to the paste history.

### The command is coloured as you type it

- Off until you turn it on in Settings, Appearance, Command colours. Programs, options, strings, paths and operators
  get colours from the terminal palette, in zsh and bash. Where your shell already colours the line, nothing is added.
- In zsh, a program that does not exist gets a dotted underline. Where Tervin cannot tell, there is none: with direnv
  or mise, after a `source`, or in a session taken back after a restart. Nothing is sent to the shell.

### Keys and passwords can be covered on screen

- Settings, Appearance, "Keys and passwords on screen" (off). Known shapes of keys, tokens and passwords, and your own
  regular expressions, are drawn as dots in the terminal, in full-screen programs, on finished commands, in History
  and in search. Press one to see it for 10 seconds; "Show a covered value" in the palette does it in a pane.
- Copying or saving one asks first, and a screen reader is not given it.
- It changes what is drawn. The program did print the value and it is still recorded, and a pattern can miss one.
  Approvals, agent Threads, Review and the file editor are not covered.

### A menu on every finished command

- Point at a finished command, or reach it with ⌘↑, and open Actions: copy the command, its output or both,
  bookmark it, save both to a file you choose, or put the command back at the prompt.
- Putting it back sends no Return. With `sudo` in front is offered only for one simple command, where it would
  run the same thing as root: not for a pipe, a redirect, a leading variable, a builtin, an alias or a function.
- Select several (Space, or ⌘-click a header) and copy them together. ⇧⌘↑ and ⇧⌘↓ move between bookmarks.
- Find in one command's output, or show only its matching lines: text or a regular expression, match case, invert,
  and lines around a match. It says how many lines match and how many are hidden. Clear brings every line back, and
  the recorded output is never changed. It reads the last 50,000 lines and says when there were more.

### Tabs you can pin, pick and colour by folder

- Ctrl+Tab goes to the tab you used before this one, and Ctrl+Shift+Tab the other way. Keep Ctrl held to go further
  back. Settings, Layout can make it go by position. A program in the pane no longer gets those two keys.
- Pin a tab from its right-click menu or the palette. It stays first, comes back pinned, and Close other tabs leaves it.
- ⌘-click or ⇧-click picks several tabs, to close, group, pin, colour or move together. One question covers all of them.
- Give a folder a colour, and every tab open in it or below it shows that colour, unless the tab has its own.
- The word beside a tab whose name you typed is now "named", since "pinned" is what a pinned tab is.

### Side tabs that say what is in them

- With Tabs at the left or right, each tab shows its folder, its branch, the lines added and removed, and what its
  agent is doing. Each has a switch in Settings, Layout. The strip is wider for it.
- The tab's pull request, its number and state, is a switch there too. It is off until you turn it on, because it asks
  github.com through your own `gh`.
- A box over the tabs filters them by name, folder, branch, pull request or agent, and says when a tab it hides wants you.
- Git is read only in the open project and its worktrees. A tab elsewhere says it was not read, or that its answer is old.

### tmux sessions as tabs that keep up

- Attach a tmux session from Connections and its tabs follow it: a window opened or closed in tmux is a tab opened
  or closed here, and a split made, resized, zoomed or closed there changes the tab the same way.
- In such a tab, New tab, split, zoom, swap, resize and close run in tmux. Closing one now ends what runs in it, and the
  question says so. Before, it only stopped showing it. Detach in Connections, and closing Tervin, leave everything running.
- Drag such a tab along the strip and tmux moves its window; move a window in tmux and its tab moves. A pinned tab and a tab
  group keep their places, which tmux does not have.
- Move a pane to another tab of the session, or to a tab of its own, and what runs in it keeps running. What tmux
  refuses stays where it was, and Tervin says why.
- A terminal attached to the same session keeps its size: Tervin no longer shrinks it, except for a moment when it joins while
  another tmux client is attached to another session. While it is attached the panes here have its size, in
  smaller text where that is larger, and each pane's header says so. That needs tmux 3.2 or later.
- Each pane opens with the last 9,900 lines above its screen, its cursor in place, and `vim` or `htop` still
  taking the mouse.
- Connections, tmux: New session starts one on this Mac, in the folder of the pane in use.
- Connections, on a host's row: tmux asks that host for its sessions and opens one as tabs.
- A Task on another machine and a shell that stays there are as they were.
- A tmux connection that stops reading no longer freezes the window. Tervin says that input was not sent, the other
  panes work on, and Detach in Connections ends it.

### Choices for a workflow's arguments, sets of variables, and saved prompts

- An argument in a workflow file can offer a list: `choices: [staging, production]`. You can still type any value.
- Or the lines a command prints: `choices_command: git branch --list | cut -c3-`. Nothing runs it until you
  press Run it, under the whole command and its folder, and Tervin runs it only where your rules allow it without asking.
- Settings, Variable sets keeps named variables to open a terminal tab with, from there or from the command palette. A
  secret in a set is kept in your Keychain and never shown again. Every program in that tab can read it.
- Saved prompts, in the command palette, keeps prompts for agents with the same arguments. One goes into the
  composer and is not sent.

### A prompt can use the agent's own commands, and carry more

- Type `/` at the start of a prompt to a running agent to see the commands it reported. Choosing one fills the box and
  sends nothing.
- `@` also offers finished commands, past conversations, commits and workflows. You see the text and its size before you
  send it. Text over 32 KiB is cut and says so. Only commands this window saw start are offered; the rest are in History.
- Codex takes attachments, as text ahead of your prompt, on the first and on later turns. An image is still refused.
- A Thread shows the agent's own task list as a count in words, where the agent reports one.
- Copy as Markdown and Save as Markdown give a Thread as Tervin recorded it. The first lines say what is left out.

### ⌘N opens a terminal

- ⌘N is New terminal: a new tab with a shell in the folder you are in. It opened another window before.
- Settings, Layout, New terminal says where ⌘N and the + button open one: a new tab, a pane beside the one in
  use, or a new window. New window is on ⇧⌘N. A key you set yourself for either stays as you set it.

### Review lists what a Task has changed while it is still working

- What a Task started from Board has changed in its copy of the repo, and not committed, is now in Review's list
  and in the sidebar's count while the Task is in progress. Before, it was not listed until the Task was up for its
  verdict and you had chosen it there.
- Opening the change of the Task you have chosen no longer lets go of that Task or of the note you had begun.

### A submitted line that is too long for zsh is refused

- zsh can crash on a line of more than about 32,000 characters, and the pane's shell with it. `tervin ctl send-text
  --submit` refuses such a line in a zsh pane before anything is sent. Put it in a script and submit that.

### Small faults in the window

- The approval sheet shows all of a long command, and says what a yes covers. History's Decisions shows whole
  commands too, and Command history draws each line of a command that has several.
- A row with no exit status reads "Ended, no exit status" in Runs as well, and is no longer called a success.
- An agent whose request Tervin holds is under Waiting on you only, and not under Running as well.
- The first Sixel image a pane is shown is drawn. On a busy machine it could be left out without a word.
- The sidebar marks More while you are in one of its places. An open trace in Runs no longer cuts off the Gate,
  and Review's Circuit breaker section is tall enough to read.

### The record no longer says a held or refused call ran

- A Claude Code Thread no longer says a command started, or was only observed, while you are being asked about it.
  The Thread reads as waiting. The command is said to have started once it is allowed, and a refused one is not.
  One case is left: Claude can ask a second time, and where it does so more than a second after Tervin's rules
  let the command go on, the command is already said to have started.
- A Codex Thread no longer says a command started while you are being asked about it, nor one that was refused. It is
  said once Codex names its process, or by its first output or its result. Where Codex names no process, as when it
  asks you first in 0.163, a command that prints nothing is on the timeline as run only when it ends.
- A Claude Code session you started in a pane says a command ran once its result shows it, and not when it was
  called. One that ended with a status other than 0 is now in the Ledger, where it was left out as if it had been
  refused.
- The same is true of a Claude Code Thread that Tervin launched: a failing test run is in the Ledger as failed, with
  the status Claude gave. A call that Tervin's hook refused is no longer listed a second time as refused by Claude.
- A call to one of Tervin's own MCP tools that Tervin refused is in the Ledger as refused, with its reason, and one
  that failed as failed, which includes a switch Tervin could not read. Both were recorded as succeeded, or not at all.

### A pane you cannot see gives memory back

- A pane out of sight for a minute lets go of what it was drawn with, and draws itself again when you go back to
  it. Its program runs on, its output is still read, and its screen, scrollback and Blocks stay as they were.
- With more than sixteen panes open, one could be left on the slower DOM renderer until it was closed. It is
  now given WebGL again when you go back to it.
- The lines of a finished command are no longer kept a second time once its card holds them.

### A Codex Thread can go on when Tervin closes

- Settings, Agent tools has a switch per Codex profile, not on until you turn it on, "Keep running when Tervin
  closes". A new Thread you then start in a worktree of its own goes on after you quit. Open Tervin within a day
  to go on with it. This has been seen with a stand-in for Codex and not with a real turn.
- **Nothing is answered while Tervin is closed.** What the agent asks waits, and is put to you under the rules
  as they are when you open Tervin again. An approval from before the quit does not carry over.
- **Any program that runs as you may be able to reach the agent meanwhile**, and approve what it asks.
  `SECURITY.md` says why, and it is why this is off.
- A resumed or forked Thread, a Task's, one in your own files and every other agent end with Tervin, as before.
  So does a kept one whose record could not be stored whole.
- **Updating Tervin keeps the agent** when the new Tervin is put where the old one was, which was tried with two builds and not
  with an installed app. An older Tervin may only be able to stop it. One in another folder can do neither, and says which can.
- A kept agent whose program was replaced meanwhile, by an update of Codex say, is no longer called one that could not be checked.

### Settings lists Muse's plugins too

- Settings, Agent tools shows the plugins Muse reports beside Claude's and Codex's, and Muse's skills for the
  open project, or Muse's reason where it skipped them. You can install a plugin on Muse, and approve the hooks
  and MCP servers it holds; each is shown with what it runs, and every line is listed before you press Run.
- Codex's plugins appear again. Codex had begun to ask OpenAI for its whole catalogue first and did not answer in
  time. A plugin Codex keeps at OpenAI is not in the list, and the page says so.
- The list of instruction files knows Muse, and says in one line what Claude, Codex and Muse do with `AGENTS.md`.

### An agent can use a secret without being given it

- Settings, Agents has "A secret by a local address". Name a secret, one site and two variables on an agent
  profile, and paste the value. A Thread you start then gets a stand-in and an address on this Mac;
  Tervin adds the real value to requests sent there and passes them to that one site.
- This first version keeps one secret, for one site, for reading only (`GET` and `HEAD`). It is off until you
  set it up, and Tervin holds the value in memory only, so you paste it again each time Tervin opens.
- Only a Thread you start in the composer or resume may use it. Everything else is refused, with the reason.
- **It does not hide a copy kept somewhere else**, and it does not stop an agent from misusing what the secret
  allows. `SECURITY.md` lists the limits.

### Tasks can merge together, all or none

- In Review, under Merge queue, choose two or more Tasks and press Look. Tervin says what it sees: a
  dependency the Board records, files more than one of them changed, and whether their branches merge one
  after another in a trial. It never says they are independent, because it does not know.
- Make a set, and approving one of them waits for the rest. The project's checks then run once on all of
  them together, and all of them merge or none does. Take apart merges each on its own again.
- The checks run in a fresh checkout. One that needs installed packages has to install them.

### A launch names the agent's version

- Once Tervin has looked for your agents, the launch sheet says which one runs and from where, such as
  "Runs on Claude Code 2.1.295 at" its path. It names no version for an install it did not check.

### A shell on a remote machine that is still there

- Connections, on a host's row: **Open a shell that stays**. The machine's own `tmux` keeps the shell, so it
  outlives a dropped connection, a closed lid and Tervin itself. Reconnect is one press and finds the same shell.
- You first read what goes there, byte for byte, and agree to it by pressing Open. Nothing is installed; a machine without `tmux` is
  named and left as it was. Agent, X11 and port forwarding are off on this connection.
- A lost connection says "Not connected" and when the machine was last heard, never that the shell ended.
- Files, Git and Review say they show this Mac while such a pane, or a Task's pane on a host, has focus.
- Not yet: the machine's files, Git, search or Blocks. Tools, triggers and workflow steps run nothing in such a
  pane. It has been tried only against an `ssh` server on the same Mac.

### Open an internet site in a window only you can use

- **Open internet page** in the palette opens a public `https` site in a window of its own. Tervin gives no
  agent, trigger or `tervin ctl` command a way to open, list, read or drive one, and it cannot reach this Mac or
  your network.
- It keeps nothing when it closes, and Tervin writes down neither the address nor that you opened it. Back,
  Forward and Reload are in its Page menu. File choosers, downloads, new windows and passkeys are refused. It needs macOS 14.
- A site whose certificate this Mac does not trust stays blank, and the window's title says why. The same is
  now true of a local preview: refusing one had macOS fetch from an address the certificate named.

### What you type into a new tab at once is not lost

- Letters typed after ⌘T, before the new shell had started, were thrown away. They now reach it, in order.

### Tervin can say when a newer version is published

- Settings, Advanced, About has a switch, off until you turn it on. While it is on, Tervin asks GitHub for its
  latest published release at most once a day, or when you press Check now. The request says nothing about you,
  this Mac or this version; GitHub sees your network address.
- When there is a newer one, About names it, the commands that build it and what quitting Tervin ends, and
  the More menu shows it beside the version. Nothing is downloaded or installed.
- A check that failed says why, and never that nothing is newer.

### Output can no longer invent a command or a pass

- A program's output, a file you print or a folder with a specially made name could make Tervin record
  a command, or a passed or failed result, that never happened. Each pane's shell now signs what it
  reports, and Tervin records nothing that is not signed. Your own shell files are not touched.
- **A shell Tervin did not start records nothing**, and the pane says so: a second shell inside the first,
  `exec zsh`, `sudo -s`, a container. **This includes a remote machine where you installed Tervin's hook by
  hand**: its commands made Blocks before, and no longer do.
- If you use the background service (`tervin daemon`), the updated window cannot talk to one from before the
  update. `tervin daemon stop` ends it **and the shells it holds**; then start it again. If you keep a copy of Tervin's hook of your own, use the one Tervin writes.
- If `set` prints your shell's variables, bash and fish print the secret too. Tervin then records nothing more
  in that pane and says so; open a new one.
- A program that runs as you and sets out to defeat this can still do so. `SECURITY.md` lists how.

### A pane on a server is no longer treated as this Mac

- In a pane where `ssh` had taken you to a server without Tervin's hook, your project's allow rules and
  earlier approvals still let lines run as if they were for this Mac. They no longer do: a line
  sent there with `tervin ctl send-text --submit` is refused, anything else asks and says Tervin cannot name
  the machine, and your deny rules still apply. When your own prompt is back, so are they.
- An `ssh` that a script starts, or that you type inside a second shell, is not seen. `SECURITY.md` says which.
- A Task's pane on a host is marked as remote, as other SSH panes are, so duplicating it no longer opens a
  shell on this Mac under the host's directory. A tab like that cannot be duplicated, and Tervin says so.
- A host that sends tmux output without end can no longer fill this Mac's memory. Tervin closes the
  connection and says why; the session on the host keeps running.

### Small corrections

- An approval sheet whose deadline has passed no longer says at the top that refusing refuses.
- When the background service stops, Diagnostics no longer says for a few seconds that its panes are alive.
- Settings says it is reading the audit log, not that there is no entry, until it has read it.
- A reviewer's finding on a file with Windows line endings is drawn on its hunk in Review.
- A workflow step in a pane of an attached tmux session is refused for what that pane is, not as a pane that
  does not exist.
- After a reload, a pane whose shell printed the secret that signs its marks says again that it records nothing.
- A Task on another machine is no longer held until the window closes when `git` or `tmux` hangs there. Tervin
  stops waiting after five minutes, or thirty for a fetch, and says that it stopped waiting.

### Tab groups from the command palette

- Type "group" in the command palette to group this tab, move it to a group or leave one, to collapse or expand
  a group or all the others, and to go to a group.

### Your rules reach the places they missed

- If you add a deny rule while a request is waiting, approving that request no longer runs it. Tervin refuses it,
  names the rule, and records the refusal as its own.
- A project's rules now cover a Task's checks, which run in the Task's own worktree.
- A workflow or notebook step runs only in the directory it was approved for. If the pane has moved, is running
  a command, or has not said where it is, the step stops and says so. Two cases are not seen: a `PROMPT_COMMAND`
  in bash that changes directory after Tervin's hook, and a command still running in PowerShell.
- `tervin ctl send-text --submit` and `run-command` are held to the same: **a pane that is running a command, or
  whose shell has no Tervin integration, no longer takes one**, and the answer says nothing was sent. So an agent
  runs a command itself and does not submit it to its own pane. If Tervin never answers a submit, both print
  `"submitted": null`: the line may have run. A line you approve later is not sent either if its pane is busy by then.
- A partner's review of a Task meets the rules of the Task's checkout, where it runs, and not only the open project's.
- A partner run starts only on what its sheet showed. If the Task's checkout, its commit or the brief changed, Tervin
  starts nothing and asks you to read the sheet again. A Task whose checkout is gone no longer gets a review of
  the open project instead.
- A deny or ask rule you add by hand to a project's `.tervin/policy.yaml` is met by the next command. One you take
  out still holds until you open the project again or open Settings.
- After a restart, a line in a Thread's worktree meets its project's deny and ask rules at once, not only after you open Review.
- A Task's check is not run when Git cannot find the project's repository. It says so and counts as unverified.
- A command whose shell was killed ends with its status unknown. It took the shell's own before.
- Stopping a Thread waits for its agent to end before its worktree can go.

### For agents and scripts: run a command and wait, and a version to check

- `tervin ctl run-command` runs one line in a pane and answers with how it ended. It meets the same rules as
  `send-text --submit`, and never gives what the command printed. The command's exit code is in the answer and
  not in Tervin's own exit status, so `run-command && next` does not test the command.
- `tervin ctl wait-thread` waits for an agent and says whether it finished its turn, needs you or ended, and which
  of those it does not ordinarily report. It gives no title or text.
- **A line sent with `send-text --submit` or `run-command` no longer runs what was right of the cursor.** Your
  half-typed line is discarded, as it is for one you approve. If you began a line and did not finish it, nothing is sent. In zsh and bash that
  is so in vi mode and with the clearing keys rebound too; if the shell does not confirm that its line is empty, the command is not sent and Tervin says
  why. In fish, Nushell and PowerShell in vi mode a line left there can still run. Panes opened before the update
  need a new shell for this.
- **In zsh and bash your key bindings no longer change a line sent with `send-text --submit` or `run-command`.** Before, with `jj` bound
  in vi mode, `echo jjabc` ran as `echo bc`, and with Return rebound the line stayed at the prompt and Tervin said it was submitted. `!!` in such a
  line is now text too. If a widget of yours changes the line, it is not run and Tervin says so.
- `--key` names one acting request, so that asking again after a lost answer gives that answer and does not act
  twice. Keys last an hour and do not survive a restart.
- `tervin ctl capabilities` gives a contract number, which moves when an answer loses or changes a field.

### What agents used, by the work it was for

- Usage adds up the tokens and money your agents reported by Task, branch and pull request. What Tervin has no
  recorded link for is under "Not linked", and a total that may be missing something says it is incomplete.

### Fork a Thread

- A Thread's menu can fork it: the conversation is copied into a new Thread with its own
  worktree, and the original is left as it was. Uncommitted changes are not carried over, and Tervin
  says so before you confirm. No prompt is sent. The new Thread's card names the one it came from.
- It is offered for Codex only, the one agent seen to take one, and nobody has sent a copy a prompt
  yet, so what it remembers is not known. For every other agent it is off, and the menu says what to do instead.

### Do an SCF run's work on this Mac

- Board, SCF, Run: register Tervin as a runner of your SCF server, look at a run that has not started,
  and lease it. It becomes a Task you launch like any other, from the commit SCF names. It needs a token
  that may start runs and register runners, and SCF's admin must allow runners.
- While the agent works, SCF is sent tool names, decisions and counts, and no text. When the work is
  committed, the Task's menu shows the diff, and Send to SCF sends those commits. SCF checks and
  delivers them.
- SCF leases a run once. If Tervin closes before you send, the Task says the lease is lost, SCF ends the
  run, and the work stays in its worktree. This has not been tried against a real SCF server yet.

### Answer an SCF approval, and start an SCF run from a Task

- Board, SCF, Approvals: Open an approval to read what SCF says you must be shown, and answer it. SCF
  records the answer and enforces it. It takes a deciding token you paste, which Tervin holds in memory
  until it closes and writes nowhere.
- A Task's menu has Start in SCF. It shows all of the text that will be sent and asks which task on
  SCF's board the run is for. The card names the run as SCF's; the Task does not move with it.
- One press sends one request. If SCF's answer does not come back, Tervin says so and does not send
  again by itself. Neither has been tried against a real SCF server yet.

### Reading a GitHub release no longer asks

- `gh release view` and `gh release list` run without a question, as `gh pr view` does, unless a
  rule or a Role of yours says otherwise. So do they with `2>&1`, or piped into `head`, `grep`, `jq`
  and a few others. Every other `gh release` command still asks, and so does either of the two with
  `--web`, a variable, a file to write to, a setting in front such as `GH_HOST=`, or anything else
  on the line Tervin does not read (#522).

### A change to a setting can be put back

- Settings, Advanced, Change history lists the last 50 changes to appearance, layout, readouts, how
  much Tervin explains and keyboard shortcuts: what it was, what it became and when. Put back undoes
  one, and that is a change in the list too. A setting that has changed again since is not
  overwritten (#926).
- Rules, permissions, external control, connectors, tokens and the other settings that guard
  something are not recorded and are not put back from there. The section names what is left out. A
  change made in `settings.toml` while Tervin is closed is not listed.

### bash records the command that ran

- In bash, a command kept out of your history, by a leading space for one, was recorded under the
  command before it, so a failed command could show as passed. It now has its own name (#909).

### Old audit entries are deleted

- The audit log now follows the history setting, 30 days unless you changed it: entries older than
  that are deleted when Tervin starts, and when you change the setting. **This cannot be undone.**
  Choose *forever* at the foot of History, Prompts before you update if you want to keep them all.
- What an entry said goes: who asked, what for, the risk and the reason. A blank stub stays, unlisted,
  with its ids, its date and the answer (*allowed*, *denied* and so on), so that a command that is
  still running is recorded with the decision that let it run.
- Your commands, their output and the Ledger are kept for ever, as before. An old refusal in
  History, Decisions stays and loses the reason beside it, which was the audit log's.

### A reattached pane comes back whole

- With the pane daemon running, a pane you come back to has its screen, its colours and its last
  1,000 lines or more, and `vim`, `htop` or any other full-screen program is there as you left it, with
  the shell under it. It used to be given its last 256 KiB of output, and nothing at all while a
  full-screen program was open. A pane is sent at most 3 MiB, so one full of 24-bit colour can come
  back with fewer lines, the newest ones. What could not be kept is still named: older lines, image or
  file data, colours a program changed and a cursor position it saved.
- That a pane was reattached is said in a notice, and no longer in lines written into the pane, which
  could land on top of what a program had printed.
- A program that asks the terminal a question is no longer answered a second time by a window that
  reads the question in a replay, which typed the answer at your prompt.
- A long log of short lines can come back shorter than it did: 256 KiB held about 2,800 lines of a
  build log.
- **A daemon from an earlier build is refused**, as after every change to how the two talk. Run
  `tervin daemon stop` when you are ready to lose the panes it holds, then `tervin daemon start`.
- Building from source downloads one more file the first time, the terminal library the daemon links.

### A pane that has run many commands

- A finished command appears sooner in a pane that already holds many: about half the wait on the
  way from 500 to 2,000 commands. Every other card used to be drawn again each time.

### An agent's write outside the open project asks

- An agent's command or file tool that writes outside the open project and its own worktree is now
  rated **High** and waits for you: `echo x >> ~/.bashrc`, `cp x /etc/hosts`, `sed -i` on a file in
  your home folder, a Write to another repository. Temporary folders are exempt, and so are Claude
  Code's own plans and its memory notes on the open project. Nothing you type
  yourself is affected. Tervin rates what it can read on the line; it is not a sandbox, and a program
  that writes from inside itself is not seen.

### A menu in the browser preview

- A preview's window has a menu bar: Hide and Quit, the Edit items from Undo to Select All, and
  Minimise and Close, with their usual ⌘ keys. ⌘Q in a preview ends that preview and not Tervin.

### Test a connection to seven trackers

- **Settings, Integrations, Board sync** has a row each for Jira, Linear, Asana, Monday, ClickUp,
  Trello and GitLab. Name the variable that holds the credential, and the host for Jira and
  GitLab, and **Test connection** asks that service whose credential it is. The row then says
  which account answered and when. No issue is read or written, and nothing is sent without a press.

### Make a Task from a command that failed

- The command palette's **Make a Task from this pane's last Block**, and **Make a Task** on a
  trigger's notice, open the New task sheet filled in: the command, its exit code, what its tests
  counted and the errors it printed. Nothing is saved until you add it, and nothing is launched.

### Hand a Task to the next Role from its card

- When a Role has a handoff rule, such as "to Reviewer when tests pass", its Task's card says when
  the handoff is due and why. **Launch handoff** shows the whole prompt first, then starts the next
  agent on its own branch, cut from the last commit. Nothing hands a Task on by itself.
- It is refused while the earlier agent can still take a prompt, or has uncommitted changes.

### Routines launch ready Tasks at a time you chose

- **Settings, Advanced, Routines**: a name, a time, some days and an agent. While one is on and
  Tervin is open, the project's Tasks that are ready for an agent are launched at that time, each
  as its own Launch dialog would, at most ten a fire. A new one is saved switched off.
- Only an agent that waits for the answer to its permission requests can be chosen, which is the
  ACP agents today and not Claude Code. Your rules answer them as on any Thread, and what they
  leave to you waits. A routine answers none, merges nothing and gives no verdict.
- A date Tervin was not there for is said to be missed and is not made up later. Usage counts what
  each routine fired, launched, refused and missed.
- The board's file moves to schema 19, with a copy of the older one kept beside it as before.

### Downloads are gone; Tervin is built from source

- **The Homebrew cask and formula, the `curl` installer, the release and pages workflows
  and the project site were all removed on 2026-09-01**, so there is nothing to install
  and no channel to install it from. Clone the repository and run `pnpm app:build`, which
  builds the frontend and then the `.app`; the README's *Build from source* section has
  the toolchain versions and the reason `cargo build` on its own is not a way to run this.

### First-run setup is gone; a launch is an ordinary launch

- **The four-row dialog that opened over your first workspace has been removed**, so a
  launch is the terminal and nothing in front of it; the shell hook, the appearance, the
  disclosure level and the agent list are all in Settings under ⌘, and can be set at any
  time rather than once at the start.

### Importing a theme from another terminal or from a picture is gone

- **Reading a `.terminal`, iTerm2, Ghostty or Alacritty profile, and generating sixteen
  colours from an image, have both been removed**; Tervin's own theme file is unchanged,
  so a palette from elsewhere is now written by hand as one of those and loaded with
  *Import from a file…*, which offers the one format the host actually parses.
- **Two of those formats are read again since 2026-12-13**: a Ghostty theme (#337) and an
  iTerm2 `.itermcolors` scheme (#574) open in the palette editor through the same *Import
  from a file…*, as a draft with its contrast measured, when the file holds colours and
  nothing else. The picture is still gone, and a `.terminal` or an Alacritty config is read
  again under Settings, Appearance (#1015).

### Installing the shell hook on a remote host is gone

- **Tervin no longer offers to write its shell integration on the far side of an SSH
  pane**, and a hook installed there by hand still works exactly as before: `LC_TERVIN`
  still crosses to every host, the pane still says when Blocks are not forming, and the
  local install in Settings is untouched.

### Update checking is gone

- **The switch, the button and the release comparison in Settings and the app menu have
  been removed**, because after the entry above there is no release channel left for them
  to read and nothing they could hand over. The *Release notes* link in the app menu still
  opens the releases page, which is a document rather than a channel.

### The Unicode picker is gone

- **⇧⌘U no longer opens a character table.** Tervin's own list of Unicode blocks and its
  search box are removed and nothing in the app claims that chord; the character viewer
  macOS itself provides is untouched by this, and is the reason Tervin had no business
  carrying a second one.

### Serial ports are gone from Connections

- **A `/dev/tty.*` device is no longer listed, launched or savable as a connection**, and
  a serial console is now reached by running `screen` or `picocom` at a prompt like any
  other command. A connection of this kind already saved is reported as unreadable and
  left on disk rather than dropped.

### zellij is gone from the multiplexer list

- **zellij sessions, its layout import and its four palette actions have been removed**;
  tmux is unchanged, control mode included, so attaching a multiplexer session as tabs
  still works for the one this product speaks the protocol of.

### ROADMAP.md is marked superseded

- **The document that planned Tervin v2 now carries a notice naming what replaced it**,
  because it described work that is no longer being built; it is kept uncorrected as a
  record rather than deleted, and the live plan is `docs/superpowers/TODO.md`.

### The terminal is on a new xterm.js, and the renderer ladder has two rungs

- **The canvas renderer is gone, and Settings offers WebGL, DOM and Automatic.** It went
  because upstream removed it: `@xterm/addon-canvas` published nothing from the 6.0.0
  tag, and its last release declares xterm.js 5 as a peer. A crash on WebGL now steps
  straight to the DOM renderer, which is one step instead of two and is the same
  protection. A machine that had pinned Canvas is back on Automatic, and one carrying a
  crash record that names it still steps down rather than being sent back to WebGL.
- **The pane's scrollbar is drawn by xterm now, in the same two colours.** 6.0 replaced
  the viewport's native overflow with a scrollable element that paints its own slider, so
  the four stylesheet rules that used to colour it are gone and the colours moved to the
  terminal theme. Nothing about the well changed on screen.
- **A trackpad scroll no longer moves the view in silence.** Under 5.5 a wheel asked the
  buffer to move with the scroll event suppressed, so "N lines below" stayed absent
  through a trackpad scroll into the scrollback and the pane needed a second listener to
  notice. 6.0 sends every gesture down one route with nothing suppressed; the workaround
  is gone and the strip is now held by a test that drives a real wheel event.
- **The well is one pixel wider.** The fit addon reserves a fixed 14px for the scrollbar
  instead of measuring a viewport that no longer exists, so the width at which the
  context inspector force-closes moved from 1048 to 1047.

### Small faults put right

- A file copied from a host arrives under a name of its own first, so one you save under the new name meanwhile is not
  replaced (#1012).
- Stage all refuses, and names the file, when one of them has become a conflict since the list was drawn (#1041).
- Unstage all works before a repository's first commit.
- Showing a diff no longer rewrites the repository's index.
- An ssh config that does not answer within 30 seconds, such as a `Match exec` that hangs, refuses the step on that host.
- In the find bar, a regular expression that runs for two seconds is stopped, and the bar says so. The window stays free.
- A handoff packet no longer lists a refused call under Commands run.

## 2.2.0

Shipped on 2026-09-01. A file dragged into the window used to replace the workspace with
itself; now it writes its path at your prompt.

### A dropped file writes its path instead of taking the window

- **It opened the file and there was no way back.** `dragDropEnabled` was off, so the
  webview handled the drop itself and its default for a file is to navigate to it. The
  workspace became a viewer for whatever was dropped — no back button, no reload item, and
  ⌘W hides the window rather than ending it, so the key you reach for left the dead view
  exactly where it was with every pane still running behind it. Quitting was the only exit.
- **Drop a file on a pane and its path arrives at the cursor**, shell-quoted, with no
  carriage return — the same rule every picker follows, so you read the line before you run
  it. Several files arrive as several arguments. This is what makes dragging a file onto a
  pane running an agent CLI do the obvious thing.
- **The agent composer takes one too**, quoted on the terminal route and bare on the agent
  route. It writes into the draft and sends nothing.
- **Three layers now refuse a navigation the workspace did not ask for**, the outermost of
  them in Rust, so it holds even on a launch where the frontend never finished loading.

### Reordering tabs and plan steps is a pointer gesture

- **No visible change, and it is not a tidy-up.** The paths a drop carries only exist if
  the window takes the operating system's drag handler, and taking it means no HTML5 drag
  inside the window works at all. The two gestures that were using one had to move.
- **A press is still a click** until it has travelled far enough not to be one, so
  selecting a tab does not begin to move it.

## 2.1.1

Shipped on 2026-08-31. One fix, and a documentation sweep that closes the last of the
citations pointing at documents deleted a week earlier.

### `tervin --version` answers instead of opening a window

- **It opened the workspace and sat there**, on a binary Homebrew had just put on
  `PATH`. So did `tervin --help`. Neither was a decision: an unrecognised first word
  falls through to starting the app, and a flag nobody had taught it was simply
  unrecognised.
- **The rule is unchanged.** An unrecognised first word still opens the workspace;
  these two stop being unrecognised. `tervin --wrong` still falls through.
- **`--help` renders from the same tables the manual does**, so a word added to the CLI
  surface appears in the summary without anybody remembering. Plain text and not roff,
  which is why it exists beside `tervin man`.

### The last three deleted documents lose their citations

- **83 citations** of the testing guide, the competitor teardown and the handoff note,
  all cut on 2026-08-24. Most redirected to the document that carries the claim today;
  where nothing does, the sentence says so.
- **Two of the recorded reasons were wrong.** The handoff note was cut rather than
  folded into `docs/INDICATION.md`, and the testing guide had no §6 at all, so a
  citation reading "§6 says in as many words" was fabricated before the file was ever
  deleted.
- **The scanner stopped reading `git show <rev>:path` as a citation**, which is the
  opposite of one: a command that hands back a document the sentence has just said is
  gone.

## 2.1.0

Shipped on 2026-08-31. A minor version: nothing was removed and nothing broke. What it is
about is a product that had stopped agreeing with itself in eleven small places, most of
them found by using it rather than by reading it.

### A file an agent prints opens in Tervin

- **Clicking a path used to leave.** Both routes to one ended at the system handler, so
  following a stack frame out of a test run raised whatever the OS had registered for
  `.ts` and put the file in front of you with Tervin behind it.
- **The document viewer was inconsistent with itself**: it opened a link in the panel when
  the destination ended in `.md` and handed it to the system otherwise. Two links in one
  paragraph, two destinations, and the only thing deciding was an extension you cannot see.
- **`Open with default application`** is on the same link's context menu, second, so the
  press with no menu behind it stays the common one. That is where a `.png` should go, and
  only the reader knows which this is.

### The file explorer keeps up, and can show you where a file is

- **Refresh cleared the tree and listed the root**, so an agent writes `src/new.ts`, you
  press Refresh to see it, and the button closes `src`. It now re-reads the root and every
  open directory where they stand.
- **It re-reads when the window comes back.** There is still no directory watcher, on
  purpose: a tree that moves while you are reading it is worse than one a moment stale.
- **Reveal** shows a file in Finder with the item selected. Outside the project is the
  same question `open_path` asks, answered on a second press.

### Copy in the pane menu copies

- **It did not, and said nothing.** The call was `void navigator.clipboard.writeText(x)`
  with no rejection handler, so WebKit's refusal went nowhere and the menu closed looking
  exactly as it does on success. Command-C worked because it is deliberately unbound and
  falls through to the platform.
- **There is a synchronous fallback now**, and the write answers whether it happened. Eight
  other sites wrote the same call with `.catch(() => {})`; four of them now go through the
  one helper.
- **The menu draws its keys.** Copy, Paste and Select all, written out because none of the
  three is in the keymap: Command-C and Command-V are unbound on purpose.

### The command palette moved to Command-P

- **Command-K clears the terminal**, which is what every other macOS terminal does, and the
  terminal is Tervin's default surface. So the top bar advertised a chord that did
  something else wherever you were most likely to press it.
- **A rebind survives**, because an override is stored against the action id and not the
  keys. Command-K was also the product's only doubly bound chord, and a new test records
  that there is now none.

### Notices take themselves away

- **After long enough to read**, derived from the sentence at 200 words per minute with a
  five second floor, because the rail carries both "Copied." and a two-line refusal.
- **Not while you are reading it**, and not while the window is hidden. A notice raised
  while you were in another application is the one most worth keeping.
- **Not recorded as read.** Dismiss remembers a sentence so the backend does not raise it
  again; a clock running out is nobody saying anything, so nothing is remembered.

### The workspace database says which schema it holds

- **`PRAGMA user_version`**, where there was none. A database written by a newer Tervin is
  now refused with what was found, what was expected and what to do, and nothing is written
  to it, not even the journal mode.
- **An existing database is adopted rather than treated as empty**, which was established
  from the schema's history rather than assumed: it can only be missing objects, never hold
  one a fresh database lacks.

### Ten defects that had a report behind them

- **The approval sheet's two answers were below the fold** at 1440x900 on a request
  carrying a long command. The card scrolled as one piece; now the body scrolls and the
  decisions do not move.
- **Escape did not close four overlays** it had taken the keyboard from: the directory
  jump, command history, saved commands and connections. The key was consumed and nothing
  closed.
- **The chrome named a branch you had left.** Nothing re-read the repository unless a
  command ran in Tervin, so switching branches anywhere else left the top bar wrong.
- **New tab made a pane.** Command-Shift-N shared an arm with Command-T, so the one action
  that could produce a tab never did, while Command-Shift-W closed a real one.
- **Command-W killed a pane with a build running in it** and asked nothing, while
  Command-Shift-W, which takes the whole tab, always confirmed.
- **A dock chord composited to 3.92:1 on Paper.** The previous fix measured Graphite only
  and read as finished. The census that would have caught it now exists.

### Two censuses and a lint

- **Contrast that is not what the stylesheet says.** Every `opacity` in `base.css`
  measured as composited, non-text boundaries against WCAG 1.4.11, and `color-mix` in a
  colour refused outright. Completeness is checked against the stylesheet, so the next one
  cannot be outside the census the way the dock chord was.
- **Every status dot declares itself.** An AST walk, which is what beats the two source
  scans `ACCESSIBILITY.md` records as abandoned: it cannot match a comment and cannot miss
  a ternary. All 28 were decorative and none was the sole statement of a state.
- **A document a comment cites is a document this repository has.** 78 citations of a
  checklist deleted in August survived, most written as evidence for observations nobody
  had made.

### Documents

- **`CHANGELOG.md` 27,854 words to 12,824**, with pre-1.0 history moved to
  `CHANGELOG-0.x.md`. `ARCHITECTURE.md` 25,229 to 17,240, `DESIGN.md` 12,846 to 9,128,
  `SECURITY.md` 11,219 to 9,395. What went is the retelling; every fact and caveat stayed.

## 2.0.0

Shipped on 2026-08-31. A major version because a documented install route was removed:
the npm channel is gone and its packages are unpublished, so `npx tervin` answers `E404`.
What the release is actually about is smaller and more useful: one shell-integration fix,
an interface that got readable, and several documents that stopped saying things that were
not true.

### A prompt hook that is not ours swallowed the next real command

- **Tervin reported no Block for a command the user typed**, whenever another framework had
  already chained onto bash's `PROMPT_COMMAND`. `__tervin_in_prompt` guards Tervin's own
  entry and is cleared before the rest of the array runs, so the DEBUG trap fired for every
  other entry, set `__tervin_executing`, and the user's real command then returned against
  that guard.
- **Matched against the array rather than by name.** Filtering `__systemd_*` would fix one
  distribution and leave starship, direnv and oh-my-bash broken identically. Both forms of
  `PROMPT_COMMAND` are read, the string split on `;` the way bash runs it.
- **It only reproduces in a login shell**, which is why a hand-built `bash --norc` showed
  nothing twice, and CI cannot see it at all: `ubuntu-latest` is 24.04 and ships no such
  profile script. Found and verified on Ubuntu 26.04, where systemd 259 appends its own OSC
  context function to every interactive bash.

### The dark theme was hard to read, and here is why

- **`--tervin-dim` measured 2.87:1.** It draws every timestamp, key cap, badge count,
  placeholder and run subline, at 10.5px, and on four of Graphite's five surfaces it was
  under even the 3:1 large-text bar. `#5E5E6A` becomes `#80808B`, worst surface 4.71:1;
  Paper's `#93939F` becomes `#6E6E79`, worst surface 4.59:1. Both stay a step below
  `muted`, and the Paper step is narrower than it was, which is written where the value is.
- **A primary button's own label was 4.28:1 on its own fill.** The violet caps what any
  label can reach: white is 4.67:1 and the near-white Paper uses for the same slot is
  4.48:1 and misses, so Graphite's `accent-ink` is now pure white.
- **That fix broke the hover**, which is the part worth reading. One token served both a
  link's hover and a filled button's, and those want opposite directions once the label is
  light: accent text on a near-black page gets more readable by lifting, and an accent fill
  under a white label by darkening. Lifted, the label read 3.07:1. `accent-hi` keeps the
  text role; a new `accent-fill-hover` takes the fill and darkens. Paper already darkened
  for both, which is why one token had held.
- **The dock chords composited to 2.56:1** through `opacity: 0.55`, at 10.5px. They are how
  the product teaches its own shortcuts. Now 4.60:1.
- **The dock's selected fill is 1.02:1 and stays.** No surface token in either chrome
  reaches 3:1 here. The state is carried by the label going from muted to ink and by
  `aria-selected`, and the stylesheet's comment used to imply the fill did it. Both
  candidate fixes are named where the code is, because both are decisions.
- Ten entries left `contrast.test.ts`'s `BELOW_AA` list.

### No em dash reaches a reader

- **269 removed from user-facing text**, 126 in `ui/src` across 31 files and 143 in
  `crates/` across 34. Comments keep theirs, because no user reads a comment.
- **The prose came down with them.** `strings.ts` went 11,219 words to 10,962 over its
  1,186 values, and the Rust strings that changed went 2,595 to 2,108, a 19% cut. Most of
  it came from one rule: a sentence explaining why a design decision was made belongs in
  `docs/` and not beside the control.
- **Safety promises were reworded and never dropped.** One did go missing and the tests
  caught it: the Bridge hint lost the clause promising that a refused AppleScript verb
  names the switch you have to turn on, which is the whole job of `ctl::SWITCHED_OFF` and
  is quoted verbatim in a Rust test's own doc comment. Restored word for word.
- **The handoff briefing used the character as a parse marker**, not as punctuation.
  Writer and reader moved together. A briefing written by an older build and pasted into
  this one parses its refusal lines differently, which is the only format this changes.
- `ui/src/design/emdash.test.ts` keeps them out, and walks the TypeScript AST rather than
  searching text: `glyphs.test.ts` records that the last hand-written scan here reported
  comments as rendered text. Rust is not covered and the file says so.

### Four documents predicted a route would die, and it does not

- **Homebrew disables Gatekeeper-failing casks in its own repository on 2026-09-01, not in
  a third-party tap.** Tervin's cask is in this repository's tap, and Homebrew's
  maintainers state that signing is not checked there. `README.md`, `ROADMAP.md` and
  `site/index.html` said the route stops working. `SECURITY.md` had it as one of the two
  things that tipped the decision to buy a Developer ID, so the correction is left on the
  record rather than deleted: what survives is the stronger half, that a checksum is a
  boundary made of somebody choosing to run one more command.
- **The installer printed "Tervin is pre-1.0"** after every successful install. It was
  written for 0.1.0 and had been false since 1.0.0. What it meant is a risk that survives
  any version, so that is what it prints. It also told non-Mac users that Linux and
  Windows builds are "planned", where the README calls Linux deferred and Windows out of
  scope.
- **Five documents opened by calling a released product "In development".** Each now opens
  on what its own notice is about. Every true caveat is kept verbatim: unstable data
  formats, macOS only, unsigned, nothing used in anger.
- `CONTRIBUTING.md` said the branch was a hundred commits past the tag. It was fourteen. A
  count written into prose rots, so it names the changelog's open section instead.
- The notice written beside every captured screenshot listed "all seven surfaces" and
  named Tasks, which is not one of them, while omitting Ledger.

### The front page installs before it explains

- **`README.md` went from 303 lines to 126.** It opened with three screens of what Tervin
  is before it said how to get it; it now opens with Install, then the route table, then
  what the thing does.
- **The plan notice named a chord that is not the Plan surface.** `plan.proposed` pushed
  "open the Plan surface (⌘2)" for the life of the surface, and ⌘2 is Agents. It reads the
  binding in force now, so it follows a rebinding and drops the parenthesis when the action
  is unbound rather than printing an empty one. A chord written as a string literal is not
  a claim anything can check: `docs.chords.test.ts` scans Markdown and never reached a
  template literal in `store.ts`.
- **The site is no longer four releases and two design generations behind**, and its front
  page stops opening on a wall of caveats.

### The tap people actually type now carries the formula

- **`brew tap quintinbotes/tervin` expands to a different repository** by Homebrew's own
  naming convention, and that repository held a README and no formula, so the short form
  reported nothing found. The formula and cask had been reachable only through the
  explicit-URL form the README documents. The tap was seeded by hand, and `release.yml`
  gained a job that pushes both files to it with a deploy key scoped to that one
  repository, parsing them with `ruby -c` inside the clone first.
- **Not verified: that job running.** It cannot run until `TAP_REPO_DEPLOY_KEY` exists, and
  until then it prints a warning naming the three commands that fix it, and exits zero.

### Four Dependabot alerts, two of them fixed, and none in a shipped build

- **`serialize-javascript` is overridden to 7.0.5 or later**, which closes both alerts that
  have a patch: an RCE through `RegExp.flags` and a CPU-exhaustion denial of service. pnpm
  resolves 7.1.0.
- **The two that remain have nowhere to go.** `extract-zip` arrives only through the
  end-to-end harness's `devDependencies` and has no patched version; the vulnerable `glib`
  arrives through Tauri's Linux tray path and is absent from the macOS graph entirely. Both
  are recorded under `SECURITY.md`'s Known gaps with what closes them.
- **None of the four reaches what ships.** `pnpm audit --prod` answers "No known
  vulnerabilities found", and every one of them traces to the test harness.

### npm is not a route any more

- **The channel is gone from the tree and from the registry.** `release.yml` loses its `npm`
  and `npm-mirror` jobs, `npm/` and `packaging/npm/` are deleted along with
  `scripts/build-npm-packages.mjs`, and `tervin`, `tervin-darwin-arm64` and
  `tervin-darwin-x64` were unpublished from npmjs.com on 2026-08-29. `npx tervin` now answers
  `E404 Unpublished`. The `curl` installer and Homebrew are the whole of the distribution.
- **It never delivered the product.** An npm package can carry the command line and not the
  window: everything Tervin asks of macOS is keyed to a bundle's `Info.plist`, so that route
  had no notification permission macOS remembers, no `tervin://` and no Touch ID, and its
  `--help` spent six lines saying so. Five release runs were cut from tags and the `npm` job
  is the only job that failed in any of them: v1.0.1, v1.0.2, v1.1.0, v1.1.1 and v1.1.2 each
  shipped every other route and went red on that one.
- **What a reader loses is `npx tervin mcp`**, which served the ledger to an agent over stdin
  and stdout with no window and no install. Nothing replaces that shape today. The bundle's
  own binary still answers `mcp`, and `packaging/install.sh` prints the path to it.
- **Two version numbers are spent permanently.** npm never re-issues an unpublished version,
  so `tervin@1.0.0` and `tervin@1.1.2` can never exist again under those names, and the names
  themselves are blocked from republishing for 24 hours. This is recorded because it is the
  cost of the decision rather than a detail of it.
- **The per-architecture CLI tarballs are no longer built or uploaded.** They existed so the
  binary inside a published package had a digest on the release page to be checked against.
  With no package, a release carries the universal tarball, the `.dmg`, `SHA256SUMS.txt` and
  `install.sh`.
- **`CONTRIBUTING.md`'s digest table keeps a guard.** It was held to
  `packaging/npm/manifest.json`; it was then held to `Casks/tervin.rb` by a test in
  `docs-consistency.test.ts`. A number nobody wrote down observing is still configuration.
  (That test, the cask and the digest table were all removed on 2026-09-01 with the
  distribution surface; nothing observes a digest now because nothing is published.)

## 1.1.2

Shipped on 2026-08-29, and the release that finally put the command line on npm.

### The npm channel, on its third attempt

- **`npm pack --json` prints a map keyed by package name**, and the builder read an array.
  Two releases shipped everything else and left npm behind on this one line. The parser now
  reads all three shapes it has been seen to print, and reads them from the parsed document
  rather than inferring one from punctuation. The previous fix was deduced from a byte
  offset and was wrong, because the comma it reasoned from is the inner `files` array
  closing in either shape.
- **This release exists to carry that fix to the tag.** v1.1.1 published its assets, its
  cask and its formula correctly and failed only at npm; the fix landed after the tag, and
  a tag points at a tree rather than at a branch. Moving `v1.1.1` would have made the
  published dmg and tarball describe a source that ref no longer held, and
  `CONTRIBUTING.md` records their digests against it.

### Two fixtures wrote an executable and ran it too soon

- **`ETXTBSY` on Linux, in `shell_completion` and `tmux_control_mode`.** Linux refuses to
  exec a file any process holds open for writing, and a child forked by another thread
  while the fixture's write descriptor was open keeps a copy until it execs. macOS does not
  enforce it. Both fixtures now wait for the file to be executable before proceeding; the
  product is not re-run, because reporting the operating system's own reason is the
  behaviour under test.

## 1.1.1

Shipped on 2026-08-28, and both entries are the product claiming something it did
not have. Both were found by running Tervin on Linux for the first time; neither is
platform-specific.

### Two places Tervin claimed something it did not have

- **The composer offered an agent that was not installed.** On a machine with no `claude`
  on it, the top bar read `claude-code | Claude Code`, the composer drew a Claude Code
  dropdown and a Start Thread button, and the status rail underneath said "`claude` is not
  installed", both halves drawn from the same store at the same moment, with the confident
  one on top. A profile is a line in `agents.toml` and a runtime is a binary on disk;
  `agents.toml` is written at first run whatever the machine holds. `offerableProfiles`
  withholds a profile once discovery has *observed* its runtime missing, and withholds
  nothing before that, because the probe arrives late or not at all and hiding a row before
  it would report an absence nobody looked for.
- **The menu bar drew the retired mark.** `Mark.tsx` became a prompt chevron and a caret
  when the accent went violet; the macOS template image is a rasteriser in Rust with the
  geometry copied by hand, and it kept drawing two tapered halves around a seam. The copy
  is why they drifted (nothing compares the two) and the comment there now says so.

## 1.1.0

Shipped on 2026-08-28. A hundred and ten commits, and the first release since the tree
went past 1.0.2 in every direction at once: the chrome, Settings, the file panel, the
control socket's reading verbs and the Linux packaging were all described in this file
and downloadable nowhere.

Two things a reader should know about the shape of it. **The Linux suite ran for the
first time in this project's history and took five rounds to go green**, and three of
what it found were defects rather than harness noise: a forward connection that reported
an exit code with no reason beside it, a capability assertion that read the build target
where it meant the platform it was asked about, and a help-fallback deadline that was
closed for shells with drivers and left open on the path the fallback exists for. macOS
is still the only platform this project claims; what changed is that Linux is now tested
rather than merely built.

**And `npx tervin` is no longer the odd route out.** Until this release it handed over
1.0.0, published by hand, two releases behind everything else.

### The chrome is violet, the well is two colours, and the mark is a prompt

- **The accent is `#625CFF`.** It replaces an indigo that replaced a teal, and the class
  names have not caught up: `.tone-teal`, `.dot-teal` and `.chip-teal` all resolve to the
  accent token and hold a violet. Renaming them is a separate change with seven call sites
  and no user-visible half.
- **There are two terminal wells rather than one.** The ordinary well a shell draws into
  is `#0F0E13` under Graphite and `#0A0A0C` under Paper; both become `#050506` when a
  program takes the alternate screen. The old single well was the alt-screen colour
  painted all the time, which made `vim` opening look like nothing had happened.
- **The terminal type is 15px at a 1.4 line height**, from 12.5px at 1.55. The leading
  tightens as the size grows because a taller line at a larger size reads as double-spaced.
- **The mark is a prompt chevron with a block caret after it.** It was two tapered halves
  around a seam, drawn for a palette this product no longer has. The chevron is the
  character every run row already opens with, and the caret is the only accent in it.
- **Paper's white well was specified, measured and refused.** The number is in
  `docs/DESIGN.md`: inverting sixteen light-on-dark slots cost more contrast than the
  change bought, so Paper keeps a dark well and takes the same floor.

### Settings is five pages instead of eleven rows in a rail

- **The rail names questions, not subsystems.** Appearance, Ledger, Agents, Bridge and
  About. Eleven flat rows asked you to already know that what an agent may run is under
  "Tervin Rules" and that a machine you `ssh` to is a "Host", answers you can only look
  up if you have them.
- **Seven sections are one level deeper and none of them left.** Keyboard, Shell
  integration and Terminal profiles open inside Appearance; Triggers and Tervin Rules
  inside Agents; Hosts inside Bridge; macOS inside About. Every one keeps its name, its
  header and its content.
- **This moves routes other documents printed.** "Settings → macOS" is now
  "Settings → About → macOS", and the supervisor row that says whether a daemon owns your
  panes is under Settings → Appearance → Shell integration.

### A click on a file opens the file

- **The tree's primary press no longer writes at your prompt.** It opens the file in a
  panel: markdown rendered, anything else as its own text, editable where Tervin can write
  it. A row whose main press typed into a command you were halfway through writing was a
  row whose most likely outcome was one you had to undo.
- **`Copy path` is the second control, and it copies.** Raw rather than shell-quoted: a
  clipboard handing back `'my notes.txt'` with the quotes on surprises anyone pasting
  somewhere that is not a shell. It is the only route to a file the panel refuses, over
  the size cap or not UTF-8.
- **The panel keeps more than one file open, and notices when one changes underneath it.**
  A conflict used to be found at Save, ten minutes after an agent had rewritten the file.
- **History draws a row's detail in zone 4.** Opening a row used to push every row under
  it down the page.

### The Ledger says a trigger ran it when a trigger ran it

- **Four actors, not two.** `human`, `agent`, `trigger` and `external`. A trigger's command
  and a `send-text --submit` over the control socket were both filed as a person, which is
  the one thing an audit trail must not do.
- **An origin is born gated and only an observed write promotes it.** A gate's *answer* was
  being recorded as a dispatch, so an allow that never reached a pane sat in the queue with
  a trigger's name on it, waiting to attach itself to the next command the user typed.
- **A run reports the gate that actually asked.** Commands a trigger or the control socket
  ran said no rule had asked about them while a rule had allowed them enforceably.
- **A Ledger row reaches the Thread that produced it, and a plan reaches its pane.**

### Any CLI can read a Thread, a plan and the ledger

- **Five more verbs on the control socket, and they answer without acting**:
  `list-threads`, `read-thread`, `read-plan`, `list-runs` and `disclosure`. With
  `list-panes`, `read-block`, `send-text` and `open-tab` that is nine.
- **What leaves is decided in one file.** The reading verbs serve structured state and
  never contents: no scrollback, no file contents, no environment.
- **`read-thread` says whether Tervin was holding a gate**, and `null` is an answer rather
  than a gap.
- **A CLI still cannot drive a Thread**, and `docs/AGENTS.md` says what that would take
  rather than leaving it as an absence somebody discovers.

### Tabs and panes carry the name you give them

- **Renaming a tab was possible and undiscoverable**; renaming a pane was in the store with
  no interface at all, so every pane was `pane 1` for life.
- **A tab is no longer forty characters of `user@host:~/…`** with eight that differ.

### What a screen reader gets, written down and then fixed

- **`docs/ACCESSIBILITY.md` is new, and it says nobody has run a screen reader against
  this.** That is the honest state and it is the first line of the document.
- **Eight states were a colour and nothing else**, which reaches a screen reader as
  silence. Seventeen dialogs told one that the window behind them was inert while Tab
  walked into it. A pane split four ways published four unnamed lists.
- **A build that ended in a pane you were not looking at** was announced to the eye by a
  marker and to nobody else.

### Every user-visible string is in one catalogue

`ui/src/lib/strings.ts`. Nothing is translated yet: this is the extraction, and what it
bought immediately was the sweep: six sentences that said what the sentence beside them had
just said, two hand-rolled plurals, `1 changed files`, and a button named in a sheet that
does not draw one.

### `npx tervin` was published by hand, and it is two releases behind

- **`tervin@1.0.0` went to npmjs.com on 2026-08-24** under the maintainer `quintinbotes`.
  It is the only version there and carries no provenance attestation, which is what a
  publish from a terminal rather than from a workflow looks like.
- **What is on the registry is the older channel** (the launcher that downloads a release
  tarball and checks it against a checksum baked into the package), so it hands over the
  window rather than the command line, and it fetches the 1.0.0 build.
- **The channel this tree builds is three packages carrying thin binaries**, one per
  platform, with nothing downloaded and no install script. Neither platform package is on
  the registry.
- **A tag now publishes over OIDC with no token in the job.** `NPM_TOKEN` is no longer read
  by anything.
- **`packaging/npm/check-manifest.js` refuses a hand publish while this section has entries
  in it**, which is the one thing about a hand publish that is not a typo: every field can
  be right about a release the tree has already moved past.

### Linux builds three package formats and none of them is a claim

- **`packaging/linux/` builds a `.deb`, an `.rpm` and an AppImage**, and publishes none of
  them. The AppImage is pinned to an old glibc deliberately.
- **`Pty`, `ControlSocket` and `Biometrics` are traits**, so a port is a file somebody fills
  in rather than a `#[cfg]` fork. Writing them down upgraded nothing.
- **Building on Linux found a hardcoded `i8`, a `ps` flag that means something else there,
  and four tests that panicked or lied instead of skipping.** A blank window on an NVIDIA
  machine has a fix nobody would guess, and it is written down.
- **`Platform::exercised` is still false.** Nobody has opened a window there.

### Signing and notarisation are wired for a certificate nobody has bought

The position until 2026-08-27 was that this project would never buy an Apple Developer ID,
and that stopped being the position: the cask's 1 September 2026 deadline and the fact that
"verify the checksum instead" only defends one of the two things a signature is for. The
release workflow can sign and notarise, six secrets are named in `CONTRIBUTING.md`, an empty
Apple ID is refused rather than read as a complete credential, and there is no certificate,
so nothing has been signed.

### An application menu, and the account row it will not draw

Warp's account menu opens with a row Tervin cannot honour. This one hands over the command
instead of pretending, and carries the update indicator.

### Fixed since the last release

- **A Thread's first events were dropped** because the window had not been told the Thread
  existed yet.
- **Discovery returned Codex twice**, and the list keyed on `runtime_id`. `tier_for` kept
  its own table of runtime ids and the table never learned Codex had an adapter at all.
- **Discovery ran once when the window opened and said so for the rest of its life.**
- **Settings drew one of two profiles saved under one id**, with two radio members checked.
- **A pane that finished a second command announced the first one.**
- **A machine whose login shell is `ksh` had the session header's first slot missing for
  good.**
- **Six of the 8.3 ms a keystroke took was Tervin's own flush timer.**
- **The 462 MiB memory row was measured with the wrong instrument**: four processes were
  charged for one process's frameworks.
- **The cask told people to run a flag Homebrew had already removed.**
- **A refusal carried through a handoff lost who refused it**, and a second hop carried the
  whole of the first briefing.
- **`ls | head -1` under `pipefail` reported the writer's SIGPIPE as a release failure.**
- **The tag does not start `release.yml`**, and three places said it did.

## 1.0.2

Shipped on 2026-08-25. One defect, and it is the kind this project exists to catch: a
setting was respected the whole way down and what it carried was not.

### A profile's `$HOME/.claude-personal` reached the agent as a literal `$HOME`

- **Picking a profile started a Thread that asked you to log in.** Under an account that
  was already signed in, and to a configuration directory that had never been opened.
- **The profile was respected the whole way down; what it carried was not.** Tervin can
  import the aliases you already have, and the shape it finds is
  `alias claude-personal='CLAUDE_CONFIG_DIR="$HOME/.claude-personal" claude'`. A shell
  expands that before it calls `execve`. Tervin deliberately does not go through a shell
  (going through one would mean quoting your input into a command line and letting your rc
  files decide what ran), so the agent was handed the eleven characters `$HOME` as a
  directory name. That makes the path *relative*, and Claude Code resolved it against the
  Thread's worktree, found nothing there, and asked who was running.
- **`~` had been expanded since the beginning and `$HOME` never had.** A profile typed by
  hand in Settings worked; one imported from an alias that spelled it the other way did
  not, and the picker's `config:` line showed the unexpanded value, so the one place that
  could have said so said `$HOME/.claude-personal` too.
- **`HOME` and nothing else is expanded.** Expanding `$VAR` generally would read Tervin's
  own environment, which is the thing a profile's launch scrubs: `CLAUDE_CONFIG_DIR` set
  in the shell Tervin was started from would decide which account runs, under a profile
  naming a different one. What is in `agents.toml` still says what you typed.

## 1.0.1

Everything below shipped on 2026-08-25. Four defects reported from a first day of real
use, and three of them are the same mistake in different places: Tervin saying something
about the machine it had not established, or reading more of the machine than it needed
to.

### `claude` was reported missing on a machine that had it

- **A `.app` launched from Finder cannot see what you installed.** launchd hands it
  `/usr/bin:/bin:/usr/sbin:/sbin`, and every Homebrew, npm, nvm and Nix install is
  somewhere else. Tervin's answer is to ask your login shell for its own PATH and search
  that too, which is what makes the agents visible at all.
- **The asking had five seconds, and a heavy `zsh` takes longer.** Plugins, `compinit`
  rebuilding its dump and an nvm init went past the budget on a reported machine. It is
  ten seconds now, paid once per process and off the hot path, so a generous budget is
  nearly free and a tight one costs every agent you have.
- **A probe that timed out was remembered as if it had answered.** The cache could not
  express "ask me again", so one slow launch meant every lookup for the rest of that
  session ran on those four directories, and starting a fresh Thread re-read the same
  cached silence. Nothing you could do from inside the running app cleared it. A failure
  is now forgotten when you start a Thread, which is the one moment where waiting for a
  shell buys something.
- **And it said "not found on PATH", which was not what Tervin knew.** It knew the binary
  was absent from the four directories it had searched, and that it had never searched
  yours. Those are different sentences and only one of them was true. Discovery had been
  guarded against that wording since the same bug was fixed there; the launch path never
  got the guard.

### Opening Settings while no project is chosen asked for your Photo Library

- **The instruction-file search walked the home directory.** It looks below the project
  root for `AGENTS.md` and `CLAUDE.md`, and Tervin opens at your home directory when no
  project has been chosen, so it stepped into `~/Pictures`, `~/Music` and `~/Documents`,
  each of which is a permission prompt on macOS, raised by a page about agent profiles.
- **The file index had refused those folders for a year; the search next to it had never
  been told.** The rule and its list now live in one place both read, so the next walk
  that needs them cannot be written without them.
- **A project you opened yourself still works.** Someone whose repository really is under
  `~/Documents` asked for it, and one expected prompt for a directory you named is not
  the same thing as a burst about directories you did not.

### Onboarding raised prompts about Downloads and network volumes

- **The folder list resolved names by listing directories.** It offers folders an agent
  has been run in, read from Claude Code's own project list, where each entry is the
  folder's path with `/` and `.` both flattened to `-`. Resolving that is genuinely
  ambiguous, and Tervin resolved it by reading every directory along the way: one entry
  under your home directory listed the whole of it, and an entry naming a network share
  listed every share you had mounted.
- **It asks about paths now instead.** Each `-` was a `/`, a `.` or a literal `-`, so each
  is tried against one exact path and a branch that does not exist is abandoned at its
  first question. A folder five levels down asks about five paths and lists nothing.
- **Its own comment had described the fixed version all along**: "nothing is opened: this
  reads directory names and stats what they decode to". The code now does that.

### Shift and Return submitted the line instead of starting a new one

- **xterm sends the same byte for Return whether or not Shift is held**, so every program
  in a pane saw one keystroke where you had pressed two different ones. In a shell that is
  merely redundant. In an agent CLI it sends the prompt at the moment you meant to start a
  second line, and there is no way to type a paragraph.
- **It sends the escape sequence those CLIs read as a newline**, which is what Claude
  Code's `/terminal-setup` configures iTerm2 and VS Code to send. Tervin does it without
  being configured into it.
- **Nothing that submitted before stops submitting.** Return itself is untouched, `zsh`
  binds the sequence to `self-insert-unmeta` and puts a real newline in the line buffer,
  and bash's readline leaves it unbound and does nothing with it. Both were checked
  against a real shell rather than reasoned about.

## 1.0.0

Shipped on 2026-08-24. The first tag since v0.1.0 on 2026-08-02, and what closed the gap
between the work described in this file and the build anyone could download.

### The workspace has seven surfaces and a real inspector

- **Terminal, Plan, Agents, Review, Debug, Tasks and History**, on ⌘1 to ⌘7, with the top
  bar, the command palette and the three layout modes all reading one list.
- **The activity rail is gone.** The inspector is a real column on ⌘B, never a chat window
  and never permanent, and it force-closes rather than squeezing the terminal below 80
  columns.
- **What each zone shows is derived rather than written down at insert time**, so the Deck,
  the Plan surface, the Thread header and the status rail cannot disagree about what a
  Thread is doing or whether Tervin can stop it.
- **The status rail reads cost from snapshots** rather than from a capability flag.
- **Debug** is a 2,000-line in-memory ring over thread, adapter and PTY events, with a
  diagnostics dock under it that renders a path as a route only where the parser saw it on
  disk.
- **Tasks** lists the project's runnable sequences over the session's background tasks.
  Where `.tervin/` is unenabled or stale, Run is absent rather than disabled.
- **Settings grew to eleven sections**, gaining Bridge and Hosts, and first run is one
  dialog with four independent rows rather than a three-step wizard.
- Stated absences: the daemon is not a log source, the diagnostics dock cannot open a file
  at a line or name the process behind a port, and Tasks has no step-detail column.

### Paper Chrome

- **Two chromes and fifteen terminal palettes**, chosen independently: workspace furniture
  (Paper and Graphite) and the sixteen ANSI colours. The terminal well is the darkest colour
  either chrome writes.
- **No component branches on which chrome is active**, only tokens do, held by a test that
  walks every mounted surface under both.
- **Every scale is pinned by a test that reads the stylesheet back**: four height rungs by
  role, one spacing scale, three radii, one shadow, one motion duration with a 180ms
  ceiling. `docs/COMPONENTS.md` names the eight controls the design brief never did.
- **A stored theme from before the split is brought forward**, and what had to be dropped is
  reported.
- **Emoji are gone from the interface**, guarded on emoji presentation so the characters
  this interface draws on purpose still pass.
- **Bypass-equivalent agent permission modes are refused at the wire.** A mode the agent
  reports being already in is still shown: refusing to offer a mode and refusing to report
  the session's real state are different things.
- **Fifty-four empty states** name both the state and how to change it, and refuse to name a
  chord for an action nothing dispatches.
- Defects the pass found: a Block's warning count parsed, stored and never drawn; a hover
  marker invisible under one chrome since it landed; the sticky header drawing a command in
  a different face from the pane's; the review tree clipping the end of a path; five bars
  inside the well mixing their fill from the chrome; thirteen dialogs each declaring their
  own surface.

### Tabs and panes

- **⌘↑ and ⌘↓ move between commands** rather than scrolling ten lines. A pane with no shell
  integration says so rather than looking dead.
- A **bell** marks the pane and its tab as a 180ms inset hairline. The sound is synthesised
  and off by default.
- **⇧⌘W closes a tab**, and the confirmation says only what was observed: Tervin has no
  process table, so what it can answer is whether the pane would have seen a command start.
  With nothing to report there is no dialog.
- **Titles come from OSC 0/2**, de-duplicated. Double-click renames and pins a tab.
- **Reorder with ⌥⌘← / ⌥⌘→ or by dragging.** The chords carry ⌥ because bare ⌘← / ⌘→ are
  line-start and line-end in every readline shell.
- **An OSC 52 clipboard read is refused out loud**, and there is no field anywhere that could
  become a reply. A clipboard write asks, per pane and per host.
- **⌥⌘T moves the focused pane into a tab of its own** without ending its shell, and **⇧⌘T
  duplicates the pane you are in**, all of it. Detaching to a separate window stays out, with
  the reason in the capability file rather than in a control that does nothing.
- **Option-click expands the selection** to the smart-selection kind under the pointer, else
  the word, else the line, and the context menu names what it found.
- **nushell and PowerShell have hooks**, both reported as `Partial` with the missing part
  named.
- **`agents.toml` and `mcp.json` are watched**, and a parse failure on reload leaves the
  profiles that were working in place.
- **Named connections** store an id, a label, a kind and a directory. No host, user, port or
  credential is copied, because `ssh` re-reads the same config.
- **A divider follows your pointer.** The drag sent increments and both ends clamp, so every
  pixel spent past a stop was kept by the pointer and discarded by the layout.

### Scrollback you can move a cursor over, and input you can send to every pane

- **⇧⌘Space turns on a vi cursor over scrollback**: `h j k l`, `0 ^ $`, `w b`, `gg G`,
  `v V`, `y`, `/ n N`, Escape. Anything carrying a modifier still reaches the shell.
- **⌥⌘B fans typing out to every pane in the tab.** Switching it on states what the interface
  cannot show: the keystrokes leave the pane, nothing gates them, and a paste confirmed once
  is sent to every member.
- **A scrolled-behind indicator**, not a scroll lock, because xterm already holds a
  scrolled-up viewport. What there was to fix is a React render per output line.
- **Paste history** is a ring of what crossed Tervin at a paste, a copy and the context menu,
  cleared on quit by a module that cannot write to disk. It is narrower than a clipboard
  manager and says so in four places: macOS keeps no clipboard history for an application to
  read, and Tervin does not poll the pasteboard to fake one.
- **A note on a Block, and on a range of its output**, because a Block's output is written
  once. Live scrollback has no such anchor, and storing a row index there anyway is refused
  in writing.
- **Multi-cursor input is refused**, with the trade written down: a second caret means
  replacing the composer's textarea, which costs IME composition, dead keys, spellcheck, the
  platform's undo, VoiceOver and `@path` completion.

### Every keybinding is editable, and completion comes from your own shell

- **A Keyboard section in Settings**, grouped by scope, every action with a Record button.
  Only overrides are stored, and a conflict names its rival.
- **A bare or shift-only chord is refused** in terminal scope; a Control chord is allowed and
  warned about, naming the nine readline and tty keys it takes.
- **A hint bar (off by default) and a reference sheet on ⌘/**, both built from the keymap in
  force. Six of the literals they replaced were wrong the day they were written.
- **A table of chords is not a table of features.** Five actions reach nothing, and the sheet
  prints the reason rather than dropping the row.
- **A keybinding can be two chords, carry an argument, or emit bytes**, still as one data
  table. Emitting bytes is the one new send path: its unescaper is enumerated, and nothing
  there appends a carriage return.
- **⌘E asks the shell you actually use** what completes the line, in the pane's own
  directory. Tab is untouched, and accepting a candidate types the missing characters and
  runs nothing.
- **The answer carries a support level**, so "your shell had nothing for this" cannot be
  drawn as an ordinary empty list. A shell Tervin cannot drive says so once, by name, in
  Settings; zsh, bash and fish render no row at all, because a row reading "supported" would
  be a capability claimed from configuration.
- **`--help` parsing exists and is off**, and the off state is what is tested. Turned on, it
  runs only after the shell has answered with nothing, only for `<program> --help`, never
  `-h`, bounded at one second and 128 KB per stream.
- **A strip above the completion menu shows the line as the classifier reads it**, ending in
  the word observed, read off the assessment: Tervin can see a line typed at a prompt and
  cannot stop it. It reaches the same assessment the gate would.
- **Aliases are expanded first**, or the tier would be the tier of a word. A shell function
  is not an alias and is reported as Moderate with the reason.

### Themes you can edit, profiles you can save, and a hotkey the OS answered

- **Inactive panes can dim**, capped at 0.5 because the layer covers the bell's hairline.
- **A theme editor** with a contrast report derived from the stylesheet rather than
  hand-copied. Importing narrows by shape, so pointing it at an SSH key names the file and
  never its contents.
- **Follow the system's light and dark setting.** The main window no longer pins its theme.
- **Terminal profiles and launch configurations.** A profile leaves `program` absent for a
  login shell rather than freezing today's `$SHELL`, and a launch configuration reports that
  it did not type its command rather than typing blind if no prompt arrives.
- **A global hotkey.** Settings says "registered with the system", never "working": the OS
  accepting a chord is not proof a keystroke arrives.
- **Window opacity and background blur are refused**, and Settings' own row renders no
  control rather than a disabled one. Both are one compile-time switch on macOS, so this is a
  refusal rather than a gap.
- **A `.terminal` file imports.** Explicit sRGB imports exactly, device RGB reads as sRGB
  with a note, and generic RGB, catalog colours and translucent colours are refused by name.
- **A Unicode picker on ⇧⌘U**, deliberately not the system character viewer's own chord,
  inserting through the same door as every other fill with no return appended.
- **A palette can be generated from an image**, lifted until every slot a program can pick
  clears the contrast bar on both chromes' wells.

### A file explorer column, opened by a chord and reading git's own ignore rules

- **⇧⌘E opens and closes the explorer column**, from the one binding table. Revealing
  switches to the terminal surface first; hiding does not switch.
- **The tree reads git's own ignore rules and offers you the ignored rows** rather than
  hiding them. Anything the matcher cannot read is answered "not ignored" rather than guessed
  at.
- **A directory is read when you open it**, and reopening replays what was already read.
- **The tree is a tree rather than a table of records.** A row was 41.68px and is 20.68px,
  and the hairline under every row is gone, because it ran straight across the indentation.
- **Selecting a file fills the pane and does not run it.** The column follows the focused
  pane and calls the home directory `~`.
- **What is not covered**: the end-to-end drag dispatches pointer events into a real window,
  not operating-system input, so a trackpad press reaching the handle stays in
  `docs/MANUAL-TEST.md`.

### Blocks over SSH and inside nested shells

- **A pane says when it stops forming Blocks, and why.** The decision is made about the
  command line the shell reported, never about an absence of bytes, and it is withdrawn by
  evidence.
- **The hook can be installed on the other side**, shown in full before a byte is sent and
  typed into the connection you are already sitting at. No second connection, no
  ControlMaster, no cached credential. It reaches `docker exec` too.
- **`ssh -t -o SendEnv=LC_TERVIN`** is the one thing that crosses to a remote host, and the
  whole exception to "nothing you did not attach is ever sent". `docker exec`, `kubectl exec`
  and a hand-typed `ssh` are given nothing.
- **Which second shells lose the hook was measured**, and recorded as inherited, lost with a
  note, or unobserved with a note.
- **Proven against a real sshd**: a real PTY runs the exact `ssh` argument list Tervin builds
  into a login zsh, and two Blocks close over that connection with the far host's own name on
  them. What is left for a person is a genuinely foreign host and a container.
- **Port forwards are one control per stanza.** `LocalForward`, `RemoteForward` and
  `DynamicForward` accumulate per host alias rather than taking the first. File transfer
  stays `Partial`: Tervin launches your own `ssh` and does not transfer files.
- **History can be narrowed to one machine**, and a Block row carries its host when it is not
  local.

### Threads run in parallel, each in its own worktree

- **Three Threads on three runtimes at once**, proved by stop-and-wait rather than inferred
  from timing.
- **Every runtime states its own concurrency limit in its own words** rather than being
  levelled, and a prompt sent mid-turn is held in order with a Hold and a Cancel rather than
  silently dropped.
- **Each Thread gets its own git worktree by default**, and the header and the Deck say it
  was checked out at HEAD and does not see uncommitted work. Sharing the project directory is
  an explicit per-Thread choice.
- **Stopping a Thread cleans up only what is safe to lose.** A clean worktree is removed and
  its branch deleted; a dirty one is kept whole and names the path, the uncommitted count and
  git's own refusal; clean-but-unmerged keeps the commits.
- **The Deck groups by state**, waiting on you, working, failed, done, idle or unknown, with
  a state Tervin cannot classify filed under unknown rather than defaulting to working. It
  can also be filtered and its rows renamed.
- **A Thread a restart cut off stays on the Deck**, as a row saying it did not survive the
  restart and what it was doing. Not "failed": it did not fail, and the difference tells a
  reader whether to look for a mistake.
- **Model and reasoning effort are chosen before a Thread starts.** `--model` was plumbed and
  never set. The options are declared by the adapter rather than listed in the interface, and
  both pickers stay reachable while a Thread runs, marked "next Thread".

### A Thread says where it is working, and what it is doing

- **The working directory is on screen**, under the Thread title and under each Deck row,
  taken from the runtime's own answer rather than the directory Tervin asked for. With no
  Thread it says where the next one will run.
- **A Thread starts where the terminal is**, falling back to the project root, and can be
  pinned elsewhere by typing.
- **A subagent's work is visible.** Its type, current action, tool count, tokens and elapsed
  time were arriving and being discarded, so a Thread working hard was indistinguishable from
  one that had died. They fold into one live line per subagent above the composer, and a
  detached subagent is reported when it ends rather than when it launches.
- **The reasoning count that was already arriving is drawn**, as a count with no total.
  Reasoning text is a capability now: Supported for ACP agents, which send real thought text;
  Partial for Codex, which sends a summary; Unsupported for Claude Code, with the observation
  as the reason.
- **`runtime.unclassified` is drawn.** Every adapter recorded it and a filter one layer above
  discarded it, which is how subagent progress stayed invisible while being logged.
- **An audit of every place the app acts without saying so**, about a hundred rows, is in
  `docs/INDICATION.md`. The largest find: a field every adapter filled and no component read,
  so a runtime failing loudly on stderr produced a Thread that looked idle.
- **A prepared handoff survives looking away**, kept per Thread and landing in the composer
  that starts a Thread, which is the only one that can reach a different agent. Nothing is
  transmitted before Send, asserted as behaviour rather than as a sentence.

### The Plan surface can actually be worked in

- **Taking the steps out deleted the only control that writes the file**, so the one route to
  a reorder removed the one route to disk.
- **The plan is read from the file, not from the event.** `plan_save` appends no event, so
  `plan.proposed`'s `raw_text` was the agent's first proposal for ever.
- **A task typed into the document becomes a step, and the two no longer fight.** The two
  effects fed each other: typing `6.` grew `6. 6. 6.` under the reader's hands.
- **A plan the agent wrote to a file reaches the surface.** `plan.proposed` came from
  `ExitPlanMode` alone, and that tool is in a session's tool list only when the Thread started
  in plan mode, so the event had never fired once across the whole store. A write into the
  CLI's own plans directory is recognised now. Plan mode stays Partial on Claude Code, because
  each route has a condition.
- **A proposed plan announces itself** and offers Approve only while the agent is stopped and
  waiting. Approval is sent as a turn rather than as an invented protocol answer.
- A way back out of the steps view, an editable document beside them, and the view a reader
  left it in remembered across restarts.

### The project root follows the focused pane, and every surface reads the one answer

- **Four surfaces disagreed about which project was open, and the one deciding where an agent
  wrote was the wrong one.** The owner read the pane footer, believed it, and a Thread edited
  a repository nothing on screen said was open. That is a safety defect rather than a cosmetic
  one.
- **The root follows the focused pane and resolves to the enclosing repository.** Seven cases
  deliberately do not move it, each with a guard and a test: `/` and the home directory, a
  directory inside a worktree Tervin cut for a Thread, a root that is no longer a directory, a
  background pane's own `cd`, a remote pane, and a round trip that lands out of order.
- **A root that moves under a running Thread says so, and names both directories.** The Thread
  keeps the directory it started in, and the notice is withdrawn the moment nothing is
  running.
- **The composer says where a prompt is about to go, before Send.** It is the strongest guard
  here and holds even if the root is later got wrong again.
- **A file index walk that finishes late no longer replaces the project asked for after it.**
- **The project root is inferred by walking up to the outermost repository**, never above
  home. Tervin had been rooting itself at one crate under `tauri dev`, so the file index held
  64 files.

### Agents, model endpoints, and the instruction files a project already has

- **An endpoint added in Settings is written down**, as an `[[endpoint]]` block with a
  `[[profile]]` beside it in `agents.toml`. It used to be registered in memory alone and was
  gone on the next launch.
- **No key is written.** The third field asks for the name of an environment variable, not a
  token, and the value is read from the environment Tervin was launched in.
- **A row is named by what replied, not by the port.** Four products document `:8080`, so
  Tervin asks a product's own route only after `/v1/models` has answered, and where nothing
  identifies itself the row is named by its address with the candidates listed.
- **An address nobody is serving stops reporting a path.** A refusal says nothing is
  answering; anything else says Tervin could not establish what is there and offers no install
  hint.
- **The instruction files a project already has are listed with their readership**, so a file
  is not injected twice or believed to be in force while it is ignored. The table was read out
  of the shipped binaries rather than the documentation, and `Unknown` is a real answer.
- **MCP discovery reads server names and nothing else**, because an entry routinely holds an
  API key, and adoption is offered with its source named, never applied.

### Surfaces that say what they are, and controls offered only where they can act

- **A handoff says what it is before it says what is in it.** It announced itself as
  `2 file(s), 12 command(s), 0 problem(s)`, and `0 problem(s)` reads as a clean bill of health
  when it only means the Thread recorded no diagnostic. Nothing is summarised: the Thread's
  own record is copied.
- **An empty Plan surface reads as an empty surface**, centred, rather than a well-written
  sentence in the top-left corner of a blank window.
- **No control is named after the invariant it upholds.** *Fill the pane* had become a button
  label. Every such control now says what pressing it does, with the sentence that nothing
  runs until you press Return still beside it.
- **The Tasks surface says where its rows came from, above the rows**: which project committed
  them, that Tervin runs none of them, and which of the three things on the surface Tervin did
  start.
- **A discovered runtime's dot says what was observed**, which is that the binary resolved
  somewhere Tervin can run it, and is narrower than "this works".
- **A refusal on a Thread's timeline no longer reads like a usage update.** Three levels carry
  a tone and no more, each with the word beside it so a reader without colour gets it too.
  What is deliberately not done is read the sentence: an agent that declines in prose stays
  grey, because a classifier reading "not going to run" would read "not going to run the slow
  variant" the same way.
- **The inspector toggle says why it will not act, where it was pressed**, and takes it back
  when the reason stops holding.
- **Every diff line had its own horizontal scrollbar.** Unified scrolls as one hunk;
  side-by-side is two independently scrolling halves.
- **The top bar is the mark and the branch.** The branch opens Review, and is drawn only while
  the focused pane is inside the repository that status describes.

### A project's own `.tervin/`, triggers, and one search over everything

- Opening a project **lists what a cloned repository's `.tervin/` holds** and runs none of it.
  Consent is recorded against a digest of the directory's own bytes, so a `git pull` that
  rewrote a workflow reads as stale rather than as approved.
- **Workflows** parse Warp's published format field for field, plus a `steps:` form. Every
  command line is shown unrendered and holes-and-all before it runs: a row saying "2 steps"
  would be asking someone to approve a number. Each step goes through Tervin Rules, and the
  run stops at the first that does not succeed.
- **A notebook's output is never written into the file**, because `.tervin/` is committed and
  output carries tokens, hostnames and home directories. Neither surface says share, link,
  publish or cloud anywhere.
- `commands.toml` and `layouts/*.json` are **listed and adopted by nothing**.
- **Triggers are a regex over every line a pane produces**, matched after Tervin's own markers
  are stripped and outside the alternate screen. Watching a pane costs throughput: build
  output that matches nothing goes from 655 MiB/s with no triggers to 218 MiB/s with fifty.
- **notify** puts one line in the rail per match; **capture** annotates the finished Block;
  **run** is dispatched through Tervin Rules with the trigger as the actor, and waits for the
  Block to close; **start_thread** attaches the finished Block's output, cut at 64 KiB and
  stated in the prompt. **highlight is accepted, stored and performed nowhere**, marked *(not
  performed)* everywhere it is shown.
- **⇧⌘F queries every source at once**, and a source that cannot answer says so by name
  instead of returning zero rows. A pane's scrollback is searched in the renderer, bounded per
  pane, with the query taken as a literal.
- **Filters the database could not answer before**: branch, agent, and errors-only, which
  catches a build that printed forty errors and exited zero. **No ranking between sources**,
  because a full-text rank, a fuzzy score and a commit date are not comparable numbers.

### Panes that outlive the window, if you start the daemon

- **`tervin daemon start` puts the pseudo-terminals in a process the window's death cannot
  take with it.** Kill the window during a build and the next one takes the pane back with the
  same process running.
- **Tervin never starts a daemon on your behalf.** A window that finds one listening uses it
  and says so; one that finds none owns its panes and says that instead.
- **A Thread is not covered.** An agent Tervin launched is a child of the window and still
  dies with it; the daemon holds shells.
- **Attaching from a second window is declined, not deferred**, with the evidence: every event
  is broadcast to every webview, and saved scrollback is deleted for any pane the caller does
  not name.
- Each live pane keeps its most recent 256 KiB **as whole chunks**, and what the buffer could
  not hold is named. Reattach never re-feeds replayed bytes into a fresh Block builder.
- The daemon path measures at roughly **0.85x in-process throughput**, with the line
  discipline rather than the socket accounting for the gap.

### tmux control mode, zellij sessions, and a program's own progress number

- **Attaching to a `tmux -CC` session renders its windows as tabs and its panes as splits**,
  and detaching leaves everything running. The capability is `Partial` and says which half in
  its own words. When control mode ends the panes are told that and nothing more: no process
  end was observed, so none is claimed.
- **From a pane Tervin opened onto a zellij session, the command palette carries zellij's own
  verbs to it**: New tab, New pane, Rename tab, and a Go to tab row per tab. Each is one
  `zellij action`, rendered by the host from the argv it will run and never composed from what
  the pane is showing. They are the palette's one set of rows that act on a press: a zellij
  pane has no prompt for a line to land at, so the consent moves earlier and covers the whole
  of the one command sent.
- **A tab name is part of the line Tervin Rules reads.** Renaming a tab to `git push --force`
  raises the approval sheet under the shipped Force push rule, so the rename box says the name
  becomes part of the command line before you type one.
- **A zellij `layout.kdl` imports as tabs and splits**, starting no zellij and needing none
  installed, with a command a pane carries typed at that pane's prompt and never submitted.
  Plugin panes, floating panes, stacks and `edit=` are named in a sentence each rather than
  dropped.
- **What is not built there is zellij's bound rather than Tervin's**: zellij has no
  control-mode equivalent, so its tabs cannot become Tervin tabs until it ships one.
- **A program's own progress number reaches the Block row and the tab.** OSC 9;4 is parsed
  non-destructively, a stated percentage is kept verbatim, a number outside the range is
  refused rather than clamped, and the indeterminate state carries no field a bar could be
  drawn from.
- **Scrollback is a Settings row with both bounds reasoned**: a floor of 1,000 rows, because
  one verbose command already prints hundreds, and a ceiling of 100,000, because xterm keeps
  three 32-bit words per cell, so a pane filling it holds on the order of ninety megabytes.

### Tervin can be driven from outside itself, through the same gate as everything inside

- **`tervin ctl` is a socket beside the daemon's, and it is off until you turn it on.** Four
  verbs, one JSON object per line: list panes, read a Block, send text, open a tab. Send text
  is a bare fill through the same door every picker uses, and a return anywhere in the payload
  is refused whole rather than quietly stripped.
- **`--submit` is the one verb that runs anything**, and it reaches Tervin Rules as an external
  tool rather than as you. A denied line comes back carrying the reason, and a line that would
  raise an approval sheet resolves denied on the spot. Both audit rows are written for every
  mutating verb.
- **AppleScript gets a dictionary, and it has no `do script`.** `Tervin.sdef` declares a new
  tab, a workflow run and three read-only properties, through the same code path, containment
  and audit rows as the socket verbs. Running a workflow claims only that it asked the window
  to open that workflow's consent surface. The dictionary is validated against Apple's own
  grammar and cross-checked against the Rust registrations in both directions.
- **One input box, with the route always visible and never guessed.** The Thread composer
  carries an Agent and a Terminal setting side by side, resting at Agent on every mount and
  moved only by you, with ⌘I in the composer's own scope. Routed at Terminal it writes to the
  pane through the pickers' one door, appending nothing. Nothing routes itself, and
  `docs/UNIVERSAL-INPUT.md` is that argument written down before the box was built.
- **The plugin question has an answer on record.** `docs/EXTENSIBILITY.md` refuses in-process
  plugins permanently, leaves a sandboxed out-of-process API as no-for-now with a written bar
  for revisiting it, and grows through more gated verbs instead.
- **Two xterm addons load at first use** rather than at every pane's mount, taking 2.5 MiB off
  the idle web content process. `docs/PERFORMANCE.md` still says plainly that Tervin loses the
  memory row to Terminal.app by roughly two to one.

### Tervin can check whether a newer version exists, once you say it may

- **Off until you turn it on, and the refusal is on the Rust side of the boundary**, read
  before any HTTP client exists rather than trusting the window to have asked. Absent means
  off, so "off" and "never asked" stay distinguishable while behaving identically.
- **One `GET`, and nothing is ever downloaded.** It names the upgrade command for the route
  this copy came through, Homebrew only when the executable's own path runs through a Cellar.
  A reply it cannot read is a failed check that names what is unknown, never "up to date".
- **There is no code in that module that writes a file at all.** An unsigned application
  replacing itself is a security decision nobody made.

### A cold start is 627 ms, and the three seconds in the middle of it were one call

- **`refreshAgents()` was inside the boot `Promise.all` and cost 3351 ms of a 4006 ms cold
  start.** It spawns a subprocess per configured agent and probes four local endpoints, and
  `Promise.all` waits for the slowest. It is fired unawaited now. Medians of nine launches of
  a release bundle either side: **4006 ms to 627 ms**.
- **The WKWebView "crash" during startup was a misplaced log line in a dependency**, fired
  once per launch when the webview is built. Nothing was being paid twice.
- **The login-shell PATH probe is the user's own rc files, measured**: 1050 ms median against
  21 ms under a throwaway HOME, and it is off the pre-window path.

### macOS integration

- **Notification Center**, built on the framework directly so finished Threads group into one
  banner and an approval banner can carry buttons. Answering from a banner runs the same
  decision path as the sheet: one Rules call, one audit row. An observed request's banner adds
  the line the sheet does not need: Tervin could not have stopped this, and your answer does
  not undo it. Every notification row stays `Partial` and says why: macOS gives a process with
  no application bundle no notification centre at all, so **delivery is observed from the
  built `Tervin.app` alone** and from nothing `tauri dev` or a test binary can run.
- **Two notification rows stay Absent and say what it would take.** A time-sensitive
  permission banner needs an entitlement Apple issues only against a paid developer profile,
  and Tervin is unsigned by decision, so the call could be written and could never be observed
  working.
- **A menu bar deck** listing Threads waiting on you, with staleness refusals for a request
  already answered and a Thread that already stopped. Stop reaches only Threads Tervin holds a
  session for, never one running in a pane by hand.
- **A Dock badge** carrying the exact number the waiting chip shows, and no progress bar:
  nothing reports a completion fraction, so there is no denominator to draw one from.
- **Touch ID before a High or Critical approval**, off until you turn it on. The check sits
  before the request leaves the pending set, so every surface that can answer inherits it.
  **No test has seen the prompt appear**: a fingerprint needs a finger, and what is asserted
  is the gate around it.
- **Secure input is detected from the line discipline**, measured against real shells, editors
  and `getpass`. While a pane holds it, scrollback is not saved, the session is not serialised,
  and broadcast and paste refuse the whole fan-out.
- **`tervin://` has exactly two verbs**, each naming something that already exists. No variant
  carries a command, a program or bytes for a pane, so a parser bug has nothing to run. A third
  verb, a query, a fragment, `..` before or after decoding, and a control character are each
  refused by name.
- **Accessibility**: landmarks and headings the rotor can list, two live regions mounted before
  their first text, a focus trap on the approval sheet in both directions, and the
  screen-reader control that had never been offered.

### The webview asks the OS for less, and secrets stop arriving by accident

- **The path grant is gone from the capability surface.** Any frontend path could ask the OS to
  open any file on disk, and those scopes are static JSON compiled into the binary while the
  project root is chosen at runtime. The decision moved into Rust, against the open project.
- **The content security policy is asserted by test**, including that its connect list reaches
  nothing but IPC, which is what mechanically enforces the promise that nothing leaves the
  machine.
- **Every production `unwrap` and `expect` carries the argument for why it cannot fire**, with
  a test that fails on a new unjustified one. Release builds abort on panic.
- **A discovered shell alias could carry a secret into a config file.** Every leading
  `VAR=value` was copied into a profile that was serialised with no mode set and rendered in
  Settings. The variable's name is stored now, and config files carrying user input are
  written 0600.
- **The Keychain was refused with the reason**: item access binds to a code signature, Tervin
  ships unsigned by decision, and an ad-hoc signature changes on every rebuild, so a stored
  item either re-prompts forever or becomes unreadable.
- **A rule that allowed a command no longer speaks for what came after the `&&`.** A rule for
  `make` answered "allowed" for `make release && rm -rf ~` with the tail read by nothing. Deny
  and approval rules are untouched.
- **A file in a project's `.tervin/` can no longer be a link out of `.tervin/`.** A committed
  `commands.toml` pointing at `~/.aws/credentials` parses as valid TOML, and its contents
  reached the listing, the consent digest and the panel.
- **The daemon's own files are asserted owner-only** rather than described as such, read back
  under a cleared umask.
- **`SECURITY.md` states two gaps it used to be silent about**: the five advisories in the test
  harness that `pnpm audit --prod` does not read, and the one regular expression in the product
  not run by Rust's linear-time engine.

### Install routes, the Homebrew tap, and the release chain

- **Every route the README offers has a row saying what version arrived**, observed by running
  it rather than ticked. Every route that installs rather than builds delivers 0.1.0.
- **`brew install --formula tervin` had never built**, because the formula's first command was
  `npm ci` and no tree this project has tagged carries a `package-lock.json`. Both formulae run
  `pnpm install --frozen-lockfile` and `pnpm exec tauri build --bundles app` now.
- **Homebrew 6 refuses an untrusted third-party tap outright, with no interactive prompt**, so
  every offer of the route carries `brew trust quintinbotes/tervin` between the tap and the
  install, in that order.
- **`cargo install --git ...` is gone from the route table**, because `ui-dist/` is gitignored,
  so a tree cargo clones has no window in it.
- **Five of the six routes leave you without `tervin`, and each says so.** Only the Homebrew
  formula writes a `bin/tervin`. Nothing here writes to `/usr/local/bin` or to an rc file, so
  the installer prints an `ln -s` into `~/.local/bin` it deliberately does not run.
- **The daemon subcommand does not exist on any version a route installs**, and every route
  that spells it says so: v0.1.0 predates the daemon.
- **The cask and the formula do point at the files they claim**, both checksums verified by
  downloading the artefact, and a test holds the recorded digests against those two files.
- **The next release's version is one number, and two scripts refuse to build a release where
  it is not.** The `.dmg` is named from `tauri.conf.json` and the release numbered from
  `Cargo.toml`, so a bump moving one would publish a mismatched artefact with nothing red.
- **`main` tags itself when the workspace version moves**, and only then, on the commit CI
  actually tested. Nobody has watched it run, and `docs/TESTING.md` says so.
- **`npx tervin` is marked unavailable rather than described.** Publishing failed with a 403,
  so the release job requests an OIDC token instead. Nothing was published.
- **The binary documents itself.** `tervin man` and `tervin completions zsh|bash|fish` render
  from the same table the parser matches on, loaded in a real zsh, bash and fish and rendered
  under a real `mandoc`.

### Documentation, onboarding, and what is deliberately not claimed

- **Seven documentation paths were removed** and the checks reading them repaired rather than
  deleted wholesale. The release runbook and the artefact digest table moved to
  `CONTRIBUTING.md`, and the accepted `pnpm audit` advisories to `SECURITY.md`.
- **First launch reads what is on the machine and writes nothing until you say so.** Consent is
  structural: the function that applies has no way to write anything the choices do not name. A
  probe that failed is an explicit unknown.
- **Guided, Standard and Expert.** Guided adds one plain-English sentence to a Block row when
  the classifier's reasoning or a small table has one to give. **Expert removes no safety
  confirmation**, held by a scan over every confirmation surface rather than by intent.
- **ANSI palette import** reads iTerm2, Ghostty and Alacritty and refuses rather than guesses.
  Only the sixteen ANSI colours cross.
- **What leaves this machine is enumerated by file and construct**, in both directions. It
  found three real exceptions and names the fourth it cannot cover: an agent is a separate
  program that opens its own connection.
- **Linux was removed from the road to 1.0** at the owner's direction, stopped during its
  survey so nothing is half-built. Deferring changes what ships, not what is true.
- **`tervin.ps1` has been executed for the first time, and it does not close a Block.** The
  prompt and command-start signals were observed; no exit status arrived over a 45-second
  deadline, so the assertion is gone rather than kept red. **Until then Tervin should not
  claim Blocks close under PowerShell.**

### The assembled application is tested now, and so is what it looks like

- **A WebDriver server compiled into the binary**, behind a Cargo feature that is off by default
  and never enabled by a development or release build.
- **Scenarios drive the real window**, including one that restarts the application and asserts
  the process id changed while the Block, the pane and the restored output did not. The
  permission gate is checked against a real ACP agent speaking the protocol over a real pipe.
- **Twelve committed baseline images**, at two widths under both chromes, compared at zero
  colour tolerance and refused rather than compared when the machine's chrome, viewport, scale
  factor or OS version does not match. One records a real layout defect rather than hiding it,
  asserted failing, because which control gives way is a product decision.
- **Nobody has read a run of the desktop end-to-end job in CI.** Whether a runner gives that
  process a session in which a window can be painted is a question nobody can answer by
  reasoning.
- **`cargo test --workspace` halts at the first failing binary**, so a red run's totals
  understate the workspace. `--no-fail-fast` is the documented form now. A test needing a
  binary this machine does not have returns early rather than failing, so a green suite there
  has proved nothing about that shell.

### Fixed since the first public build

- **The permission gate an ACP agent went through classified the wrapper instead of the
  command.** A command arrives as a tool named `execute`, so the classifier was asked about
  `execute {"command":"rm -rf /tmp/x"}` and answered low. The tools that mean "run this shell
  command" are named across every adapter now. Earlier the same gate failed open on every tool
  call, and later it ended every Thread at its first.
- **The Claude Code hook can refuse and never approve**, and it is non-blocking if Tervin is
  unreachable, so an unreachable Tervin does not stop your work and does not check it either.
  The hook writes that the call was not checked rather than failing quietly.
- **The multi-line paste warning arrived after the paste had run**, because xterm's own handler
  never consults whether the event was prevented.
- **Switching tabs closed the shells in the tab you left**, and opening History closed every
  pane in the workspace, because the pane tree rendered only the active tab and a pane's
  teardown closes its process. Splitting, closing one half of a split and zooming had it too.
- **A pane's directory still did not follow `cd`, after a release said it had been fixed**,
  because the event names a pane by the backend's id and the store keys panes by the
  interface's. Left- and right-clicking the same underlined file also opened two different
  files.
- **A restored pane could come back empty and then lose the output for good**, because the
  restore hung off frame callbacks a background window can have throttled.
- **Ten IPC commands were defined and never registered**, while the interface invoked all ten
  by name, so saved commands, command history, directory jump, SSH reachability, SSH key status
  and the colour-scheme reply had been failing in the shipped application.
- **A released Tervin reported every installed agent as missing**, because an application
  launched from Finder inherits launchd's four-entry PATH. Resolution runs over both that and a
  login-shell probe now, and the answer is four-way: on PATH, on the login PATH only, not
  installed, or unproven.
- **Seven CSS custom properties were read in production and defined nowhere**, and a declaration
  containing an undefined variable is dropped at parse time, so every overlay drew square
  corners and the sticky command header drew in generic monospace. **No font had ever loaded**
  either: the file the design document pointed at did not exist.
- **Input written a moment too early was destroyed, not delayed**, so a command could run one
  character short. It is held until the child leaves canonical mode, bounded, because plenty of
  programs read canonically for their whole life.
- **Tervin reported its own gate failures as the user's configuration**, because detection
  matched a flag the runtime echoes back only when a hook blocked.
- **A failed probe hid the profiles somebody had configured**, because one command answered two
  unrelated questions.
- **Every local `cd` looked like it had happened on another machine**, because the parser
  treated only an empty host as local while the shells announce a hostname.
- **A pane inherited the environment Tervin was launched from**, including a marker that makes
  an agent conclude it is a child session and stop saving transcripts.
- **Output was being dropped in front of a marker** whenever a prompt sequence began in an
  earlier read the pump had coalesced into the same chunk. In the same pass, a **bash pane
  silently got no shell integration**, because a login bash reads neither of the flags it was
  being given.

## 0.1.0

First public build, tagged on 2026-08-02. Titles only; each entry is written out in
[CHANGELOG-0.x.md](CHANGELOG-0.x.md). They stay here because
`ui/src/lib/docs.changelog.test.ts` holds this release's contents to what the tag shipped.

### A sticky header says which command you are reading

### Search every command you have ever run

### Fixed: two defects in the test suite from an earlier conflict resolution

### SSH keys: knowing before it asks

### Codex, read over `codex exec --json`

### Saved commands, with the parts that change named

### `cd` knows where you have been

### Fixed: a pane's directory never updated after it opened

### Commands an agent ran are Blocks now

### Programs in a pane are told when the theme changes

### The workspace comes back when you reopen it

### Agents you start yourself are now part of the workspace

### Every component is reachable, and tested where it mounts

### The permission gates became real

### One adapter for every ACP agent

### Local models

### Moving work between agents

### History

### Prompt editing

### Layout

### Fixed
