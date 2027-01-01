# Security

> **Tervin v2.2.0 was the last published release, and nothing here has been used in anger.**
> The repository is public and built from source, this tree builds v2.2.0, and the `curl`
> installer, Homebrew and the `.dmg` were removed on 2026-09-01. This threat model has been
> tested against the suite and against nothing else. Three specifics:
>
> - **Every build so far is unsigned and unnotarised**, so nothing but the checkout it was
> built from vouches for a binary. The release workflow that gained a signing path on
> 2026-08-27 went with the release pipeline on 2026-09-01, and the secrets it waited on never
> existed. See [Why unsigned](#why-unsigned-was-a-decision-and-what-changed).
> - **Two Dependabot alerts are open and neither reaches a shipped macOS build.** Checked on
> 2026-08-31 rather than assumed. `extract-zip`, high, unvalidated symlink path traversal,
> arrives only through `@wdio/*`, which are `devDependencies` for the end-to-end harness, so
> it is not in the application, and no patched version exists to move to. `glib` 0.18.5,
> medium, an unsoundness in two iterator implementations:
> `cargo tree -i glib --target aarch64-apple-darwin` prints nothing at all, because it
> arrives through `gtk` and `libappindicator`, Tauri's Linux tray path. It compiles on no
> platform Tervin now builds for at all: the Linux packaging was removed on 2026-09-01.
> *Closed by* upstream releases in both cases, worth re-checking at each release rather than
> trusting this paragraph.
> - **No third party has reviewed any of this.** The permission model is documented carefully
> and its limits are stated, but documented carefully is not audited.

## Reporting a vulnerability

Report privately rather than in the issue tracker: open a
[GitHub security advisory](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
on this repository. Include what you did, what happened, and what you expected. If it involves an
agent, say which runtime and whether the permission gate was reported as live: those two states
fail identically from the outside. Expect an acknowledgement within a few days. There is no formal
SLA, and pretending otherwise would be the overclaiming this project exists to avoid.

## What Tervin is and is not

**Tervin is a terminal.** It runs the commands you type, with your privileges, in your shell,
reading your rc files. It is not a sandbox and does not try to be one. Anything you can do in your
terminal, an agent in Tervin can attempt.

**Tervin never claims an action is sandboxed when it is not.** This is the load-bearing
security property. Where Tervin can see an action but not prevent it, the UI says "observed" and
`RiskAssessment.enforceable` is false.

## The permission gates, precisely

Two runtimes give Tervin a real pre-execution gate. They are not equally strong.

**ACP** (`session/request_permission`): the agent asks and *blocks* waiting for the answer. If
Tervin never answers, the agent never proceeds. This is the strongest gate available. It is version 1 of the
protocol, which is what Tervin asks for. **Under ACP 2**, asked for only for a profile where you confirmed it, the agent
still asks and waits, and then runs its own commands and writes its own files. Nothing in that protocol confirms that a
refusal stopped anything, so Tervin says it passed the refusal on, never records it as enforced, and lets no rule allow
a request for you.

**Claude Code hooks** (`PreToolUse`): Tervin registers a hook and answers over a Unix socket. A
refusal exits 2, which blocks the tool before it runs. **This gate fails open**: any exit code
other than 2 is treated as non-blocking, so if Tervin is unreachable or slow the action proceeds.
That is a property of the hook design, not a choice. The session's permission text states it, and
the hook writes `This tool call was NOT checked against Tervin Rules` to stderr rather than
failing silently.

**Tervin only ever tightens.** Through a hook it returns `deny` or `defer`, never `allow`, which
would skip the runtime's own checks, and `tervin_never_returns_allow_so_it_can_only_tighten` fails
the build if a third answer ever reaches the wire.

**A capability is upgraded by evidence.** `native_permission_bridge` stays `Partial` until a gate
has actually fired, because Claude Code silently ignores settings files that fail validation: an
installed-but-broken gate is indistinguishable from none. Nothing about the *installation* moves
it, and `the_permission_bridge_is_advertised_as_partial_until_proven` holds the declared level to
that.

**Every capability a runtime declares absent says why, and that is checked over all of them.**
`Unsupported` carries a reason and `Partial` carries a note, and the type does not enforce it,
since `CapabilityLevel::unsupported("")` compiles.
`every_capability_a_runtime_declares_absent_says_why` walks every field of every capability set
the product can hand the interface and fails on an empty one; the sets come from the registry
`AppState` builds at startup rather than a list by hand
(`the_capability_walk_covers_every_adapter_the_app_registers`), and
`the_capability_panel_lists_every_field_the_type_declares` fails when a field is added to
`Capabilities` and not to the enumeration the walk reads. `Unknown` is outside all of this
deliberately: it means "not probed, or unknowable for this runtime", it carries no sentence to
check, and promoting one to `Unsupported` would assert an observation nobody made.

**`bypassPermissions` is not offered.** A one-click way to disable every check cannot be
reconciled with telling a user their actions are reviewable. It is absent from the modes Tervin
offers (`bypass_permissions_is_not_an_offered_mode`), and an agent that advertises one over ACP
does not get it back: the entry is removed from the set the UI reads, the removal is stated in a
diagnostic rather than made silently, and a stale window still asking for it by id is refused at
the wire (`a_bypass_mode_the_agent_advertises_is_never_offered_and_never_set`).

**A notification banner and the menu bar extra can deny a request, and neither approves one.**
Deny on either runs `commands::resolve_request`, the body of the call the in-app sheet makes, so
there is one Rules classification, one audit row and one reading of `enforceable`. Neither offers
Approve (#260): each shows one line of the action, Notification Center can hide a banner's whole
body, and a tool request's action is itself a summary, so an approval is given in the window. An
Approve pressed on a banner an earlier build posted is refused before `resolve_request`.
`crates/tervin-app/tests/approval_decision_path.rs` holds that, and that **dismissing a banner
decides nothing**, and neither does an unrecognised action identifier.

**A program in a pane can raise a macOS banner only if you turned that on, and it cannot pass for
Tervin's.** OSC 9, 99 and 777 always reach the notice rail, prefixed "A program in a pane:". With
the switch on (Settings › Notifications, off by default and off for a profile stored before it
existed), `macos::notify::program` may also post a banner, decided in Rust with no command the
webview can call. The title is always "A program in Tervin asked to notify you"; the program's
title and body go in the body under a line Tervin wrote, with control characters, bidi overrides and
isolates, and line separators removed and each field cut to 80 characters; the banner has no
category, so no buttons, so a program can never draw an Approve; and one pane raises at most one
every 10 seconds. A click focuses the pane, through the emitted event `pane://focus-request`. The
banner's first line, which Tervin writes, names the tab and pane and the SSH profile Tervin opened
the pane from in this run; the window tells the host both (`pane_places`), and no title, directory
or session file reaches it.
`crates/tervin-app/tests/notification_policy.rs` holds the rule and the text; nobody has watched one
arrive from the built app.

**A password banner says which program and where, and nothing it asked.** When a terminal's echo has
been off for a second and no Tervin window is in front, the banner names the program, if the command is
one plain command, and the tab and pane. It never carries the prompt, an argument or what was typed
(`a_password_banner_carries_the_programs_name_and_nothing_typed`).

**Touch ID can stand in front of a High or Critical approval, and it is off until asked for.**
With `security.touch_id_high_risk` set (Settings › About › macOS), Tervin asks `LAContext` for a
biometric confirmation before putting such a decision through. The check is inside
`commands::resolve_request` rather than in the sheet, so no other caller is a way around it. Four properties are deliberate: it is **off by default**, because a biometric
prompt nobody asked for is hostile; **denying is never gated**, since requiring a fingerprint to
refuse would make the safe answer the one that can fail; **a prompt that is not confirmed decides
nothing**, writing no audit row and leaving the request pending; and **a machine that cannot ask
refuses rather than approving**, saying which of the two happened. No test has seen the prompt,
because a fingerprint needs a finger.

## Data handling

**Nothing leaves your machine that you did not attach.** This promise covers the content of a
turn. Tervin passes your prompt and explicit `Attachment`s to the runtime you selected. It adds
no scrollback, file contents or environment variables to the prompt. This holds for local
endpoints too. The table below lists credentials separately, including what Tervin hands an
ACP agent for an HTTP MCP server.
Two exceptions were decided by the owner (spec 014). With *Project files over MCP* switched on
in Settings, off by default, `tervin mcp` hands the agent that runs it passages of a project's
text, for a project whose search you switched on, and records each search in the Ledger
(2026-12-10). And a project's text goes to the embedder you chose for that project, only after
you saw a sheet listing the folders sent when the embedder is not on this machine (2026-11-14);
the row for `local/embeddings.rs` below says what it carries.
A preview you let a Thread drive is a third: what the agent reads from that page goes to its
runtime, as "Driving a preview" below says. A read of a preview you attach is a fourth, and the
same kind: what you attached, once, goes to the runtime of the Thread that asked.
A Grill (spec 018) is a fifth: its prompt carries the Task's body and its Spec's file as
approved, which the launch modal shows in full before anything is sent. Like every launch prompt
it is kept in the Run's sealed intent, and a runtime that takes its prompt as an argument (Codex
in `exec` mode) has it in its process arguments.
A launch after a Send back on work Orbit did is a sixth (#170): its prompt carries Orbit's own
report as Review last read it, which can name files, commands and findings. The launch modal shows
it in full before anything is sent. A launch a tool asks for through `tervin ctl launch-task` shows
nobody its prompt, so it leaves the report out.

**A command's output, a picture and a file are attached by you** (#979), from a card's or a file's menu,
a paste or a drop, and are drawn beside the prompt before it goes. Tervin counts the values in attached text
that look like a key, a token or a password and says so there. That is a reading of shapes and no gate: it is sent as
it is, and a value of no known shape is not counted. A file is attached as its path. A dropped picture is read by the
host only where the system said it was dropped on that window (`a_picture_is_read_only_where_it_was_dropped_on_that_window`).
It is read once, and not where another file is there by then. `tervin ctl` and `tervin mcp` gained no read.
A Codex or Muse Thread keeps attached text in the prompt's own row (#987), and the row says how much of it that is (#1001). With
`disclosure.prompt_text` on, which is off unless you set it, `read-thread` serves what you typed and how many characters were
attached, never the attached text (`an_attached_commands_output_never_leaves_with_a_codex_or_muse_prompt`). A prompt is withheld
whole where Tervin cannot tell: a Codex or Muse one from before this was recorded, if it has a blank line in it, and a handoff's
packet, which quotes the Thread it came from. A packet is known by its opening and headings or by its receipt, so one whose
opening you removed, and whose sending Tervin could not confirm, is served as typed. Codex's and Muse's own words about a failure,
a refusal or an error are withheld too, since they can repeat what was sent, and so are another runtime's in a Thread whose rows
show an attachment. What this does not cover: an agent can quote what it was given, in its replies (`disclosure.agent_messages`),
its plan steps and its commands; and output in the typed part of a prompt is typed text to Tervin, whether you pasted it, reused
an older prompt whose row does not say what was attached, or Tervin composed it. The prompt history keeps and gives back
only what you typed (`what_was_attached_to_a_prompt_is_not_given_back_as_what_the_person_typed`).

`crates/tervin-app/tests/nothing_leaves_this_machine.rs` keeps that a fact rather than an
intention. It **enumerates** every outbound construct in `crates/*/src`, `reqwest`, a `TcpStream`,
a socket address being resolved, `ssh` being spawned, and fails until each is named in a list with
what it reaches and carries, keyed on file *and* construct so a new kind of call in an
already-listed module fails too (`every_outbound_network_call_site_is_named_and_justified`, with
`the_security_document_enumerates_exactly_the_call_sites_this_test_declares` holding the table
below to that same list). It also asserts the payload against the real thing: a hand-written HTTP
server records the exact bytes of a turn, and the body must equal the prompt plus the text of the
attachments, byte for byte, with the process's `PATH`, its `HOME` and the contents of an
unattached file absent from the whole request including its headers.

### Every place Tervin's own process reaches the network

Forty-one, as of this writing, and the test above fails when a forty-second appears. Thirty-one reach
something, three of them only ever on this machine. One is the function the others send through. One only answers your phone. One passes
a checked URL to an agent and two start a local program that opens no connection for it. The last five rows hold git network
verbs as words to recognise. The scan reads text and cannot tell a word matched from a word run.

| Where | What it reaches | What it carries |
| --- | --- | --- |
| `agent-runtime/src/listed.rs` | Wherever its caller's row below says. It is the one function that sends an HTTP request for those rows, `tervin-connect`'s aside, and it chooses no address. | The request exactly as its caller built it. For the list of requests below it takes the scheme, host, port and body sizes off it. |
| `agent-runtime/src/local/mod.rs` | The base URL of an OpenAI-compatible endpoint. Every built-in address in `known_local_endpoints` is on `127.0.0.1`. You can add a remote address. The client follows a redirect only within the address you configured, and refuses one to another host (#611). | On `POST /v1/chat/completions`, your prompt and the text of your attachments. From Describe a command (⇧⌘L), the words you typed in that box and a fixed instruction asking for one line, to the endpoint you chose there, and nothing about the machine. On `GET /v1/models`, which runs at discovery and therefore **outside any turn**, no body at all. Both requests carry the endpoint's bearer token if you configured one. |
| `agent-runtime/src/local/embeddings.rs` | The embedder you chose for one project in Diagnostics, Project search, on `POST /v1/embeddings`. A model on this machine (a loopback address) is asked once you choose it. A remote one is sent nothing until you have seen the project's folders listed and said yes, and nothing again once a folder you did not see appears, until you say yes to it. It is asked on a reindex (the one the startup walk begins for a project whose search is on among them) and on a search from the window, never on a timer, and a request that fails is not retried. Same client as `local/mod.rs`. | The model id and the text of that project's passages that have no vector yet, never a Thread's transcript; or the words of one search. The key from the variable you named, where you named one. No path, no project name and no environment. |
| `agent-runtime/src/models.rs` | One of three hosts named in the provider table, `api.anthropic.com`, `api.openai.com` and `generativelanguage.googleapis.com`, on its model-list route, when you press Test on that provider's row under Settings, Model providers. The button names the host and the variable before anything is sent; nothing is sent at startup, at discovery or when the panel opens. The client follows no redirect and uses no proxy, so the connection goes to the host the button named. | One header holding the value of the variable the button named (`x-api-key` with `anthropic-version`, a bearer, or `x-goog-api-key`), read from Tervin's environment or, where that lacks it, your login shell, for that one request. No body and no query. The value is not written to a file, logged, sent to the window or kept between presses. |
| `agent-runtime/src/acp/registry.rs` | The ACP project's registry index, `GET https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`, when you press the button under Settings, Agents, Add an ACP agent, that names that host. Nothing is sent at startup, at discovery or when the panel opens, and that is held by the window's own code: the host cannot tell a press from another call by the window. Tervin builds the client with no proxy, no redirect and no retry, so one press is one request to that host or a failed read, and stops at 10 seconds or 4 MiB. | No application payload: no body, no cookie, no token and nothing of yours. The method and the address are fixed, with two fixed headers, `Accept: */*` and `User-Agent: acp-client`, which names neither Tervin nor this machine. Over HTTP/1.1 they go as a request line with `Host` beside them; over HTTP/2, as pseudo-headers. Like any HTTPS request, the connection shows the CDN this machine's address, the time and the TLS client, and your DNS resolver sees the host name. What comes back is drawn as text; no address in it is fetched, and choosing an entry fills a form at most. |
| `tervin-app/src/newer_version.rs` | Tervin's own latest published release, `GET https://api.github.com/repos/QuintinBotes/tervin/releases/latest`, only while Check for a newer version is on, under Settings, Advanced, About. It is off until you turn it on, and while it is off nothing is sent, not at startup and not on a press (`nothing_is_sent_while_the_switch_is_off`, `a_switch_turned_off_between_the_claim_and_the_request_sends_nothing`); a request already going out as you turn it off is not called back. While it is on, Tervin asks at most once in 24 hours by this Mac's clock, counted across restarts and counting a failed check, and once for each press of Check now (`it_asks_once_a_day_unless_a_person_presses_and_a_failure_counts`). No proxy, no redirect and no retry, and it stops at 10 seconds or 1 MiB. | No body, no cookie, no token, nothing of yours and not this build's version: two fixed headers, `Accept: */*` and `User-Agent: release-check`, and the `Host` (`the_request_carries_nothing_about_the_person_the_machine_or_this_version`). The address names Tervin, and like any HTTPS request the connection shows GitHub this machine's address, the time and the TLS client, and your DNS resolver sees the host name. So while it is on, GitHub can tell that this address runs Tervin. Of the reply only the release's three version numbers are kept: no note, link or file from it is shown or opened (`only_the_number_of_a_release_is_kept`), and nothing is downloaded or installed. |
| `tervin-connect/src/http.rs` | `api.github.com`, with one `GET /repos/{owner}/{repo}` for the open project's github.com `origin`, when you press Test connection on the GitHub row under Settings, Advanced, Integrations; and the `https://hooks.slack.com/` webhook URL held by the variable you named, when you press Test connection on the Slack row or an event whose Slack cell you switched on under Settings, Notifications happens. And, when you press Test connection on one tracker's row under Board sync there, one read of who the credential belongs to: `GET /rest/api/3/myself` at the Jira site you named, `POST /graphql` at `api.linear.app`, `GET /api/1.0/users/me` at `app.asana.com`, `POST /v2` at `api.monday.com`, `GET /api/v2/user` at `api.clickup.com`, `GET /1/members/me` at `api.trello.com`, or `GET /api/v4/user` at the GitLab host you named. A host you name is HTTPS only, checked when you save it and again at each press; a tracker you saved no variable for is never called, and none is listed, written to or polled. A URL that is not `https://hooks.slack.com/` is refused before anything is sent. The client follows no redirect and uses no proxy; a proxy set in your environment is named on the row as not used. Nothing is sent at startup or when a panel opens. | To GitHub: the token from the variable you named (`GITHUB_TOKEN` unless you named another) as a bearer, `User-Agent: Tervin`, two fixed `Accept` and API-version headers, and the repository's owner and name in the path. No body. To Slack: one `{"text": ...}` holding the event, the Thread's title, the Task's key, what it waits on and the time, and the command text only if you switched "include the command text" on for Slack. To a tracker: the credential from the variable you named in one header (`PRIVATE-TOKEN` for GitLab, `Authorization` for the rest), `User-Agent: Tervin`, a fixed `Accept`, and for Linear and Monday a fixed query for your account's name. No project, Task or file. A token or webhook URL is read from Tervin's environment or your login shell for that one request and is not written to a file, a Ledger row or the window. |
| `agent-runtime/src/local/identify.rs` | The configured model endpoint's host and port, using the same client as `local/mod.rs`, on a product's own route (`/api/version`, `/api/v1/models`, `/props`, `/info`) rather than under `/v1`, which is the shared dialect and cannot tell two servers apart. Nothing is asked of an address until its `GET /v1/models` has answered. | Nothing. Each is a bare `GET` with no body, and deliberately without the bearer token: the key was configured for the model API, not for a route whose semantics Tervin does not know. It runs outside any turn and stops at the first reply carrying the key that names its product. |
| `agent-runtime/src/mcp.rs` | The MCP server URL you configured in `mcp.json` (HTTPS, or HTTP on loopback only). Tervin checks the URL with `reqwest::Url`. The ACP agent connects to the server, except to one you signed in to or one of the older kind it does not speak: it is given an address on this Mac for those (`mcp_door.rs`, below). | When a session starts or resumes, Tervin passes each enabled HTTP server's name, checked URL and headers over stdio to an ACP agent that declares HTTP MCP support. If you set `bearerTokenEnv`, Tervin adds the token from that variable as a bearer header and omits the server if the token is missing or unusable. The agent decides which MCP requests to send. |
| `session-manager/src/probe.rs` | One host from your own `~/.ssh/config`, on an explicit per-host action. Never at startup and never across the file: probing a hundred hosts on launch is a port scan of somebody's infrastructure. | Nothing. The socket is opened, checked for a peer, and dropped, so the host sees a connection and an immediate EOF. `ssh -O check` is not a network call: it asks a multiplexing master you already started, over that master's local control socket. |
| `session-manager/src/lib.rs` | The host behind a saved connection, when you open it. This is a pane running `ssh`, or `mosh` where you pressed that, so the bytes on it are your own session. | With `ssh`, `LC_TERVIN=1`, and nothing else; with `mosh`, `LANG=en_US.UTF-8` where Tervin was started without a locale, which mosh tells its server. It is the exception documented in full below. |
| `session-manager/src/tailscale.rs` | Nowhere. Your own `tailscale status --json`, once per press of List machines in Connections and each time you switch the phone's page on, asks the Tailscale service on this Mac. Never at startup or on a timer, and Tervin runs no other `tailscale` command. | Nothing. The names and addresses it answers with are drawn in the window. They are kept nowhere, unless you name one as a connection or open it, which is `ssh` as the row above says, and but for this Mac's own name, which the phone's page is served under. |
| `session-manager/src/tmux_control.rs` | The host behind an alias from your own `~/.ssh/config`, to speak to that host's own `tmux` in control mode (spec 045). Only a plain alias is accepted (letters, digits, `.`, `_` and `-`), so `user@host` or an `ssh://` address is refused and your config decides the host, user, port and keys. Tervin adds `-T`, `-o ConnectTimeout=10`, `-o StrictHostKeyChecking=yes`, so a server whose key this machine does not know is not connected to whatever your config says, and a keepalive that ends a connection silent for a minute, and never `-A` (where your config shares one connection between commands, one already open keeps the options it was opened with); a `ForwardAgent` in your config is yours. Without an alias this is a local `tmux` and reaches nothing. | The remote command line, `tmux -C attach-session -t =<session>` with the socket and config the caller named (and `-u`, for a session you attach from Connections), each word single-quoted, and refused before anything is sent if a word holds a quote, backslash, `!` or control character, which a non-POSIX login shell such as fish could read as a second command. The `ssh` child's environment is cleared to `HOME`, `LOGNAME`, `PATH`, `SSH_AUTH_SOCK`, `TMPDIR` and `USER`, so a `SendEnv` in your config has nothing of Tervin's to send. Then the control-mode commands Tervin sends and the bytes you type into that session's panes. `host_command` is the same spawn, under the same rules, for the words a caller gives it; `remote.rs` and `copy_folder.rs` are its callers. |
| `session-manager/src/copy_folder.rs` | The host behind an alias from your own `~/.ssh/config`, once per press of Show the command for a folder from it in Connections (#1026), through `tmux_control`'s `host_command` and so under its rules, on a connection of its own with agent, X11 and port forwarding off. | A fixed line that changes into one folder and lists the names in it with `find`, and that folder's path as you typed it, on standard input. The names come back, at most 20,000 or 8 MiB in 60 seconds. Tervin fetches no file: your own Return on the line it shows does |
| `tervin-app/src/remote.rs` | The host behind the alias you pick in the launch modal for a Task on a host, from your own `~/.ssh/config`, once per press of Launch, of Reconnect or Resume on its card, of an approval of that Task, or of Merge next where the merge queue lands it (spec 045), through `tmux_control`'s `host_command` and so under its rules. Never at startup, on a preview, when a card is drawn or on a timer. `remote/shell.rs` (spec 057) sends through this file: from a host's row in Connections, once per press of Open, Reconnect or End on a shell kept there, on a connection of its own, never one shared with your other `ssh` commands, with agent, X11 and port forwarding off whatever your config says; a jump host on the way follows your config, and the sheet says so. `remote/sessions.rs` (#967) sends through it too, on the same kind of connection: once per press of Ask on a host's row in Connections. `remote/picture.rs` (#979) does as well: once per press of Copy on the sheet for a picture you pasted into a pane, to the name that pane's own `ssh` was given, as your ssh config resolves it at that moment and as the sheet shows it, and to no other. `remote/read.rs` (spec 057) does too, to the host of a shell kept there: once per press on a folder, a file, a changed file or a search, once more before a line is put to you for that shell and once after your yes (`remote/line.rs`, for the `.tervin/policy.yaml` files there), and only after you agreed to a sheet with every script it can send, again each time Tervin starts or this Mac learns a host key the sheet did not show (`nothing_is_sent_before_the_sheet_is_agreed_to_or_after_it_changed`). `remote/board.rs` (spec 057) does, to that same host, for the Board of that shell's folder: per press of Launch, first for one such Git status under that same yes, and then for what Launch sends below; and per press of Reconnect. Filing, sending back, rejecting, marking done and deleting a Task there reach no host. `remote/moving.rs` (spec 063) does as well, on a connection of its own with nothing forwarded: once per press of Check, and per press of Move on the sheet that Check drew. It also runs `ssh -G <alias>`, at a preview too, which reads your config and opens no connection of its own, though a `Match exec` there runs its command as at every `ssh`, so `ssh-keygen -F` can read that host's key from this machine's known-hosts files. | At Launch, the command line `'sh' '-s'` and, on standard input, the script the preview showed you byte for byte: the repository path, commit, branch, worktree path and tmux session name on the host, the agent's command line, and the Task's prompt. At Reconnect, `test -d <worktree>`, then the control-mode attach `tmux_control.rs` describes. At Resume, a script naming the worktree, the session and the CLI's own resume words (`--continue`, `resume --last`). After Fetch branch, `git status --porcelain` on that worktree, whose file names come back to this machine and are shown to you. After an approval, `tmux list-panes`, `git rev-parse --verify HEAD`, `git status --porcelain --ignored` and `git worktree remove`, never `--force`, on that worktree; a pane still running, a commit the merge does not hold, uncommitted work and ignored files there are named and left. For a kept shell: at Open, `'sh' '-s'` and the script its sheet showed byte for byte, which holds the folder and the session name; then, and at Reconnect, the control-mode attach; at End, `tmux kill-session` on that one name. At Ask, `tmux list-sessions`, and then the control-mode attach for the session you pick, whose host key is only the one `ssh` checks. Before every connection after a launch or an Open, the host keys this machine holds for the alias are compared with those recorded then, a local read, and one of them has to be there still, so another key you have since accepted for that host is accepted here too. For a pasted picture: a script the sheet showed, and on standard input the bytes of that one PNG or JPEG, of at most 20 MB, for a new file under `/tmp` there that only your account can read; a file that is there is never written over (`a_picture_reaches_the_pane_s_host_after_one_press_and_as_it_was_shown`). For a read: one of the seven scripts in `remote/read.rs`, with the shell's folder and the path or the words you pressed or typed, each as one quoted word; the words of a search in file names stay here. For a line you approved for a kept shell: that line, on the connection that shell already has, after Ctrl-E and Ctrl-U and with a Return. The scripts write nothing there and Git takes no optional lock. For an agent you move there: at Check, a script that names the repository's path and nothing else of yours; at Move, that script again, and then what the sheet listed: the commits that host does not have, the changed and new files, the names of the removed ones, and the agent's whole conversation with the files Claude Code keeps beside it, which can hold any secret the agent read or printed. Tervin does not search it for one. Ignored files are named on the sheet and not sent. It arrives in a folder only your account there can read, is checked file by file, and is deleted here and there once the agent started; where a move failed and that host could not be asked to delete it, the message names the folder, and the next Move to that host deletes it where nothing in it was changed since. The agent there starts with its CLI's own questions on (`one_missing_piece_moves_nothing_and_the_agent_can_carry_on_here`). What comes back is text that machine sent. It is held in memory with a limit in size and time, is not stored, indexed or given to an agent or an embedder, and no path in it is opened on this Mac. Git there starts no pager, outside diff program, file monitor, hook or log and fetches nothing, and a Git there older than 2.15, or a split index, is not read at all, because neither can be read without a write; a filter that machine's own Git configuration names can still run there. No key, no other file from this machine, and no environment variable that your ssh config does not name. The agent there is not gated by Tervin: the only gate is its CLI's own permission prompt, which waits in its pane. A profile argument that turns that prompt off, or can (`--settings`, `--allowedTools`), is refused. Tervin does not read or check the CLI's own settings on the host, and one there can let the agent act without asking. |
| `tervin-app/src/connection_profiles.rs` | The host behind one of your `~/.ssh/config` stanzas, when you press Start on that stanza's declared forwards in Connections. This is your own `ssh`, running `ssh -N -o ExitOnForwardFailure=yes <alias>`, the command the control previews. | Nothing of Tervin's. `-N` runs no remote command, and unlike a pane this spawn adds no `SendEnv`, so not even `LC_TERVIN` crosses. What moves through afterwards is the traffic your own programs put through the forwarded ports. |
| `tervin-app/src/proofmesh.rs` | Nowhere. Your own `proofmesh`, if you have installed it, started as a local stdio child when something in Tervin asks it about a project. It opens no connection, by its documentation, and reads the code graph it built when you indexed that project. Tervin calls five of its read tools and refuses every other before anything is sent (`a_tool_off_the_allowlist_is_refused_before_anything_is_started`). On a press in Review or the Graph surface it also runs `proofmesh completeness`, `proofmesh tests --changed` or `proofmesh export` (into a temporary directory it removes) with the same environment. Beside each answer it runs `proofmesh status`, which starts nothing, and on the person's press `proofmesh watch` for the open project, which re-indexes it as it changes, until they stop it or the project closes. The watch is refused for a repository a person trusted Proofmesh to build, since its index then runs the build and may restore packages over the network. A launch the person gives Proofmesh to starts it as the agent's own MCP server, under the agent's environment. | Over a pipe: paths, lines and symbol names in that project. Its environment is cleared down to `PATH` and `PROOFMESH_DATA_DIR` (`the_child_is_given_a_path_and_the_data_directory_and_nothing_else`). |
| `tervin-app/src/pull_request.rs` | github.com, through your own `gh` and the sign-in it already has, about the one repository your `origin` names. It reads when you choose a Task in Review whose `origin` is on github.com, when the window regains focus with one chosen, on Refresh, and when you tick a failed check. A tab at the side of the window can show its branch's pull request (`tab_pull_request`): that switch is off until you turn it on in Settings, Layout, `settings.toml` cannot turn it on, and the host reads it before it looks for `gh` and again just before it runs it (`nothing_is_asked_of_gh_while_the_switch_is_off`). With it on, it asks once for each branch a side tab is on in the open project or a worktree Tervin cut from it, and again, once the answer is over two minutes old, when a command ends, the window regains focus or the tabs or their settings change. Review's Pull request view asks when you open it, choose a branch in it, refresh it, or press Create, and while it is open when Tervin looks at the open project again, as after a pane changes folder; and only about a branch this clone has seen on `origin` (`a_branch_with_nothing_to_open_says_why_and_one_never_pushed_is_not_asked_about`). Create and Merge each run once, on their own press, after Tervin Rules has read the command. Nothing on a timer, nothing at startup but that side tab read where you switched it on, and Create and Merge are reached only from the window (`tervins_own_create_and_merge_are_reached_only_from_the_window`). The issue sheet of a spec-kit feature (`issues.rs`) uses the same `gh`: it reads the repository's name as GitHub gives it, its issues and labels, and the body of an issue whose title names one of the feature's Tasks, when you open it, and Create issues runs one `gh issue create` per issue it showed, on that press, each read by Tervin Rules first. Launchpad (`issues.rs`) reads that repository's open issues and pull requests when you open or refresh it, and one issue's text when you press Make a Task, and changes nothing there (`an_open_issue_becomes_one_task_that_names_it_and_nothing_is_sent`). That is about these two buttons: a `gh` run in a shell, yours or an agent's, is a command Tervin Rules decides. | On a read: the repository's name, the name of the Task's branch, of the one a side tab's folder is on or of the pushed one you chose in Pull request, and a pull request or job number. On Create: the title, body, base and branch on screen when you pressed, and nothing else (`the_recording_gh_sees_no_argument_and_no_stdin_the_draft_did_not_hold`). On Merge: the number, and the commit you approved, which GitHub is told to refuse any other than. On Create issues: each issue's title, labels and body as the sheet showed them, the body on stdin. `gh` adds the token you signed in with, which Tervin never reads; a `GH_TOKEN` or `GITHUB_TOKEN` in Tervin's own environment is kept from it. These presses push nothing. `gh`'s usage reports and update check are switched off. |
| `tervin-app/src/orbit.rs` | Claude through your own Orbit's workers. Codex receives sanitized code and diffs only when `.orbit/config.yaml` sets `providers.codex.data_policy_eligible: true`. Run, Resume, Verify and Initialise each require your press through Tervin Rules. Doctor runs on a press, and where `.orbit/config.yaml` exists only from the sheet that shows the file, because doctor starts the providers the file names. At startup Tervin only asks `orbit status <run>` for a run whose child has no recorded end. | The repository path and, for an existing run, its id. A new run receives the goal you saw on the sheet on standard input. Orbit's workers have the repository and run what `.orbit/config.yaml` names: the sheet shows the whole file, and Launch is refused if the file or the goal changed since. Tervin's hooks do not cover those actions. |
| `tervin-app/src/partner.rs` | OpenAI through `codex`, or Meta through `muse`, by the stack's own `stack-partner`, which Tervin starts by its absolute path in the stack's install folder only from the partner sheet, after your press and after Tervin Rules has read the command line. `stack-partner check`, run when the sheet or Settings opens, reaches nothing. | The brief file, for a review the diff `<base>...HEAD`, and whatever the partner reads in the worktree; the sheet names all three, and the commit it read, before Confirm. A press is refused, and nothing starts, when the checkout, that commit, where the diff starts or the brief is no longer what the sheet showed, and the open project never stands in for a Task's checkout that is gone (#937). One moment is left, and Tervin cannot close it: the wrapper reads the brief, HEAD and the diff itself, after it has started and asked the partner's own command for its options, so an edit to the brief or a commit made in that moment is what it uses, for a hand-off as for a review. The wrapper appends one line per run (ids, counts and outcomes) to `<config>/stack/partner-ledger.jsonl` in your Claude config. Tervin passes its own environment, with `PATH` replaced by the search path a login shell builds (as for `gh`, `orbit` and `proofmesh`) and `STACK_PARTNERS` as your login shell has it, unchanged, leaves out the variables that point Git at another repository (`GIT_DIR` and the like), and otherwise sets no `STACK_*` or `CLAUDE_CONFIG_DIR` variable. Tervin's own process opens no connection. |
| `tervin-app/src/review_voice.rs` | api.github.com, by the review-voice plugin's `queue`, only when you press Ask Review Voice in the Launchpad. It reads and starts no review. The other verbs this file runs open one local SQLite file, with an empty `PATH`. | review-voice's own reads: who you are on GitHub, and searches of your whole account for pull requests that ask for you, are assigned to you or that you reviewed. Those outside the repositories the open project's `.review-voice/config.yaml` lists it counts and leaves out; of the others it reads the reviews and the changed files. Where that file sets `queue.relevance`, it also reads your teams, `CODEOWNERS`, and recent pull requests nobody asked you about. A project that is not the top of its repository is refused, since the file read would be another's. It uses the token `gh auth token` gives it; Tervin passes no token and reads none (`a_queue_is_read_in_the_project_with_no_token_of_tervins_and_partial_output_is_not_an_answer`). |
| `tervin-app/src/review_voice_run.rs` | Claude, through your own Claude Code, by the review-voice plugin's `review`. It starts only from Run on a sheet Tervin builds first from local commits. Nothing is posted to GitHub. | The diff and the convention documents, which the sheet shows whole, and whatever its agents then read of the rest: any file of that commit, and everything review-voice writes in the review's folder, which is the changed files as they were before it, the last ten commits on each, who wrote the commits, its reports on the change, its configuration at the base commit (reviewer names, repository list, commands), and excerpts of past reviews from its store, which can be other people's and from other repositories. Tervin does not check which account Claude Code is signed in to. No API key and no GitHub token is passed. |
| `tervin-app/src/scf.rs` | The SCF server you named in Settings, Integrations (HTTPS, or HTTP on loopback only), on your press and never at startup. A read goes through your own `scf-cli` or `forge-cli`: the board, a project's specs, the approvals or one run. Following a run opens `GET <url>/agent/runs/<id>/events` and reconnects, a second doubling to a minute, until the run ends or you stop following. Opening an approval is `GET /approvals/<id>`, its `/context` and its `/decisions`, and with a deciding token held, on an older SCF, the list of pending approvals of that kind; pressing one of the answers SCF offers reads it again and sends one `POST /approvals/<id>/decision`. Start in SCF, on a Task, sends one `POST /agent/runs` when you press it on its sheet. Every other request goes through one function that sends it once, never again on its own, and reads at most 4 MiB in 30 seconds, and a second more for each 100 KB it sends. No redirect is followed and no proxy is used. | To the command line: the read's name, a project or run id, the URL and the variable's name as arguments, and the token only as that one variable, in an environment cleared down to `PATH` and `HOME`. On the stream: the run id, `Last-Event-ID` and the token as a bearer header. With a start: the Task's title, text and acceptance criteria, the owner and name out of the project's `origin` remote, and the id of the SCF task if you picked one, all of it shown on the sheet first (`what_the_start_sheet_shows_is_the_body_that_is_sent_and_nothing_else_is`). With an answer: the action, your note, the revision SCF gave what you read, and on a spec gate the ids of the facts you were shown. An approval is read and answered with the deciding token you pasted, which is held in memory for that one server until Tervin closes, you forget it or you save another server, and is in no variable, child process, database, Ledger row or IPC answer (`neither_token_reaches_the_window_or_the_database_and_the_note_is_not_kept`, `the_deciding_token_is_not_given_to_scfs_command_line_and_is_out_of_what_it_says`); an approval read without one uses the variable's token. No scrollback, file or environment. Tervin keeps the URL and the variable's name; that token is read for one use and is in no argument, row, Ledger entry or IPC payload (`the_token_value_appears_in_no_argument_no_row_and_no_ipc_payload`, `the_token_is_in_no_thread_event_no_ledger_row_and_no_ipc_payload`). |
| `tervin-app/src/scf_runner.rs` | The same SCF server, through `scf.rs`'s one-request function, and nothing until you press under Board, SCF, Run. A press each: `POST /runner/registrations`; `GET /runner/registrations`, which needs no registration; `DELETE /runner/registrations/<id>` of one listed, confirmed on its row and refused while Tervin holds a run (`no_runner_is_removed_while_tervin_holds_a_run`); the read of one run and its board task; `POST /runner/leases` for that run, which reads both again first; `POST /runner/runs/<id>/result`; and the read of the run that Ask SCF makes. While a lease is held, and without a press: `POST /runner/runs/<id>/renew` at a third of its life and `/events` as the leased Task's agent works, until the lease ends. Leasing runs your repository's own `git fetch --all` where the commit SCF names is not here. | Registering: the name "Tervin". Removing: the runner's id. Leasing: the runner's id and the run's. Events: the tool's name (one with anything but letters, digits and `_-.:` goes as "other") and kind, whether it failed and how long it took, each permission decision and who made it, commits and uncommitted files as counts, and tokens and cost as numbers (`an_event_says_the_tool_the_decision_and_counts_and_nothing_an_agent_wrote`). The result: the commits since SCF's, as a git bundle of that one branch, with their messages and authors, and the summary, model, tool names and isolation, all on the sheet first, each commit with its own change (`a_commit_that_takes_back_another_is_shown_and_a_merge_is_not_sent`, `only_the_work_that_was_shown_is_sent_and_only_once`). No prompt, message, command, output or uncommitted file. Registering, listing, removing, leasing and reading a run use the variable's token; renewing, events and the result use the lease's own, which SCF gives, is held in memory while the lease is, and is in no variable, child process, database, Ledger row, log or IPC answer (`the_lease_token_is_in_no_store_ledger_prompt_environment_or_answer`). |
| `tervin-app/src/secret_address.rs` | The one site you named for each secret in Settings, Agents, over HTTPS on port 443, when an agent you started by hand asks its local address for something. `GET` and `HEAD` only. No redirect is followed, no proxy is used and nothing is sent twice. It is also a listening port for each secret, on `127.0.0.1` only, while such a Thread runs. See [A secret an agent can use and not see](#a-secret-an-agent-can-use-and-not-see) | That site's secret, in `Authorization`, and what the agent chose: the path, the query, and `Accept`, `Accept-Language`, `If-None-Match`, `If-Modified-Since` and `User-Agent` where it sent them. No other header and no body |
| `tervin-app/src/mcp_reach.rs` | The addresses an MCP server names for its sign-in: what it says about itself, its sign-in service, and that service's registration, token and revocation addresses. Only after you press Check or Sign in or Sign out in Settings, Agents, or when a token has run out as an agent uses the server. HTTPS to a public address only, each name looked up first and refused if any answer is private, and the connection held to the answers that passed; the server's own origin, and this Mac where the server is on it, are let through (`an_address_the_server_names_is_public_https_unless_the_server_is_on_this_mac`). And one page of the registry whose address you type, when you press Read this registry. No redirect, no proxy and no retry; 15 seconds to look a name up and 15 for the answer, and 256 KiB or for a registry 4 MiB. | To the registry the request and the words you search for, and no other header than `Accept` and `Host` (`a_registry_is_sent_the_request_and_the_words_and_nothing_else`). To the sign-in service what the next row says. Your resolver hears each name |
| `tervin-app/src/mcp_sign_in.rs` | The MCP server you press Check on, with the first message of a session. The sign-in service it names, through the row above. Your browser is asked to open the service's page when you press the button on the sheet that names it. It is also a listening port, on `127.0.0.1` only, from that press until the browser comes back, you cancel, or five minutes after it opened. See [Signing in to an MCP server](#signing-in-to-an-mcp-server) | To the server: that message, naming Tervin, and the headers and sign-in it has. To the service: the name "Tervin", the local address, a client id you typed, the scopes the server asked for, a one-time code with its PKCE proof, and later the token to renew or to end |
| `tervin-app/src/mcp_door.rs` | The one MCP server an ACP agent was given an address on this Mac for, when the agent asks it for something. No redirect is followed and no proxy is used. It is also a listening port, on `127.0.0.1` only, while that agent runs. | What the agent asks, its `Accept`, `Accept-Language`, `Content-Type`, `Last-Event-ID`, `User-Agent` and `Mcp-` headers, what `mcp.json` gives that server, and your token where you signed in |
| `tervin-app/src/phone_door.rs` | Nowhere by itself. It is a listening port on `127.0.0.1` only, while Settings, Approvals, Phone is on, and it is off until you turn it on. Your own `tailscale serve`, which Tervin shows and never runs, carries it to your phone. See [Refusing from your phone](#refusing-from-your-phone) | To a phone signed in with the paired passkey, for each request an agent is stopped on: a number, the agent program's name, the kind of action, the risk, and since and until when. Never the command, its reason, a title, a path, a project or a branch |
| `tervin-app/src/confine.rs` | Nowhere off this machine. The check that an extension's program can be confined binds a free port on `127.0.0.1` and has a confined decoy try to connect to it, which must be refused. The port is closed when the check ends, and a check that has answered is not run again until Tervin is next opened. | Nothing. The listener never accepts, reads or writes. |
| `tervin-app/src/extension_git.rs` | The public `https` address you typed under Settings, Extensions, on port 443, when you press Install from a Git address and, for one you installed from an address, when you press Check for an update on its row; a catalogue's address, when you press to read it, first or again; and the address an entry of a catalogue names, when you press Install on it. In a terminal, `tervin extension catalogue <folder>` does the last for each new entry in the folder you name. At no other time: installing what was read does not connect, and nothing looks for a newer commit or a newer list by itself. Your own `git` connects. Tervin looks the name up once and refuses it if any answer is this machine's or a private network's, by the rule the browser preview has, and holds `git` to the answers that passed. No redirect is followed, no proxy is used, and no submodule is fetched. For an address of the form `https://github.com/<owner>/<name>` a press that reads an extension then sends one `GET https://api.github.com/repos/<owner>/<name>`, for the number GitHub gives the repository: no proxy, no redirect, no retry, 10 seconds at most (`only_an_owner_and_a_name_at_github_are_asked_about`). See [Extensions](#extensions-which-a-person-installs-from-a-folder-or-a-git-address). | The path in the address, the branch, tag or commit, and Git's own headers, which name its version. No sign-in, cookie or token, and nothing of a project. To GitHub's API: the owner and the name out of that address, `Accept: */*` and `User-Agent: repository-check`, and of the answer only the number is kept; `tervin extension catalogue` also writes the number of the account into the list (`a_changed_number_is_another_publisher_and_a_missing_one_is_not_known`). Your resolver hears each site's name. |
| `tervin-app/src/web_page.rs` | The public `https` page whose address you typed or pasted under Attach a web page, on port 443, when you press Fetch, and the public `https` address that site redirects to, at most five times. At no other time, and an agent, a link, `tervin ctl` and an MCP tool have no way to it. Tervin looks each name up once and refuses it if any answer is this Mac's or a private network's, by the rule the browser preview has, and connects to an answer that passed; each redirect is checked again from the start (`nothing_on_this_mac_or_its_network_is_asked_first_or_after_a_redirect`). No proxy is used, a request that fails is not tried again, and it stops at 15 seconds and once it has read 2 MiB of the page. The page runs nothing: Tervin takes the text out of its HTML, shows it to you, and attaches exactly that when you press Attach, marked as a quotation the agent is told not to take instructions from. An agent can still be misled by what a page says. | The path and query of the address, `Accept`, `Accept-Encoding: identity` and `User-Agent: page-reader`. No cookie, sign-in or referrer, and nothing of a project or of Tervin (`a_page_comes_back_as_a_marked_quotation_and_the_request_says_nothing_of_who_asked`). Like any HTTPS request, the connection shows the site this machine's address, the time and the TLS client, and your resolver hears the name. |
| `tervin-app/src/preview_guard.rs` | For a local preview, this machine only: the address you opened it on, and any you named with `--also`. For an internet window you opened from the palette, the public sites that page loads, over TLS only, each name looked up by your Mac's own resolver for each connection. It is the proxy that page is given, and it refuses every other address. | What the page sends to the dev server or the sites, with what you type there. Your resolver hears each site's name. Nothing of Tervin's. |
| `session-manager/src/sshd_fixture.rs` | Nowhere off this machine, and nothing in a build you can download: the throwaway `sshd` the test suite stands up, compiled only behind the `sshd-fixture` cargo feature, which only dev-dependencies enable. The listener binds `127.0.0.1`. | Nothing. The connections through it are the suite's own ssh sessions, torn down inside one test run, authenticated by a key that exists for minutes in a temporary directory. Both halves are observed: `the_sshd_fixture_is_switched_on_only_from_a_dev_dependency` reads every manifest in the workspace, and `a_dropped_sshd_fixture_leaves_no_listener_and_no_key_behind` stands one up, drops it, and requires the port to refuse and every key to be gone. |
| `git-service/src/lib.rs` | Every remote your repository's own git configuration names, with `git fetch --all`, when you launch a Task from the board, or a routine you turned on does, and once for all the lanes when you launch an arena. Not when you preview one: the preview names its base from what is already on disk and says so, and `a_launch_preview_runs_no_fetch` holds that. A repository with no remote is asked nothing. `fetch_from_host` reaches the host behind one alias from your ssh config, as `ssh://<alias><worktree>`, when you press Fetch branch on a Task that ran there (spec 045), with `StrictHostKeyChecking=yes`, a 10 s connect limit and `--no-recurse-submodules`, so it reaches no submodule's remote. | What git's fetch protocol sends: the refs and object names your clone already has, to the remotes you cloned from or added, with whatever credentials git's own helpers supply. Nothing is pushed, and nothing of Tervin's is added. If the fetch moves the base the preview showed, the launch stops and asks you to preview again (`a_launch_fetches_before_it_branches_and_refuses_a_base_that_moved`). |
| `git-service/src/publish.rs` | The one remote Review showed you, at the addresses it showed, with one `git push` when you press Push in Review. The addresses are read again right before git starts, and git then reads your configuration itself: a program that changes the remote's address in that instant changes where it goes. Tervin Rules reads the command first. It never forces: a push the remote rejects is reported and nothing stronger is offered (`a_push_the_remote_rejects_says_so_and_leaves_the_remote_as_it_was`). Only the window reaches it, so no agent, trigger, `tervin ctl` verb or MCP tool can (`a_commit_and_a_push_are_reached_only_from_the_window`). Drawing what a push would do asks no remote anything. | The one commit shown, and those behind it that the remote has not got, to a branch of the same name, with whatever credentials git's own helpers supply. No tag, no submodule and no other branch. Your own pre-push hook runs, as it does in a terminal, and what it reaches is its own. |
| `rules-engine/src/classify.rs` | Nowhere. The classifier reads a command somebody else is about to run and matches `fetch` and `push` in it (`gem push`, `docker push`, the `fetch` downloader) to rate the risk; git's own verbs are the next row's since spec 054. It spawns nothing. | Nothing. |
| `rules-engine/src/git.rs` | Nowhere. The reader of git commands reads a command somebody else is about to run against git's own option tables, which name `clone`, `fetch`, `ls-remote`, `pull` and `push` as subcommands, to rate the risk. It spawns nothing. | Nothing. |
| `agent-runtime/src/acp/normalize.rs` | Nowhere. `fetch` here is a tool kind an ACP agent reported, matched to decide which state the Thread is drawn in. | Nothing. |
| `agent-runtime/src/acp/mod.rs` | Nowhere. `fetch` here is a tool kind an ACP agent named in a permission request, matched to a Role's Web kind to decide whether the Role allows it. | Nothing. |
| `agent-runtime/src/acp/v2.rs` | Nowhere. `fetch` here is a tool kind an ACP 2 agent named in a permission request, and the host is read out of the address it gave, for the approval sheet. | Nothing. |

**Slack, GitHub and SCF are also switched for each project** (#1070), in Settings, This project. All three are off in a project you
never used in Tervin, and where its row cannot be read or the projects used before could not be worked out. Off, a post to Slack about that project, Tervin's own `gh` and every request to
SCF in the rows above are not made. The switch is read again just before each one (`slack_is_told_nothing_of_a_project_it_is_off_for`,
`gh_is_not_asked_for_a_project_github_is_off_for`, `scf_is_sent_no_answer_and_no_start_for_a_project_it_is_off_for`). A post is
about where the event happened, and is not sent where Tervin cannot tell the project, as for one on another computer
(`a_post_is_about_the_project_it_arose_in_and_is_not_sent_where_none_can_be_told`). What happens in your home folder is in no project
and is posted as before, and so is Slack's Test connection. SCF cannot be switched off while Tervin holds a run for the project, and a held run
is renewed and sent back whatever the row says by then. The switch covers those three and nothing else in this document: not
`git fetch` or `push`, a tracker's test, a model endpoint, or what an agent, Orbit or a partner does.

**You can read what was sent.** Diagnostics, Requests lists each request the rows above made since Tervin was opened
(#1019): when, for what, the scheme, host and port, how it ended, and body bytes each way where Tervin counted them. It never holds a path, a
query, a user name, a header, a token, a body or an error's words. Where another program was asked (`git`, `ssh`, `mosh`, `gh`, an
agent handed an MCP server, your browser) the row says so and names the host where Tervin knows it, which for `ssh` is the
name in your config: Tervin did not see that request. An internet window's page is one row for each connection. Loopback is
left out, unless a proxy is set in Tervin's environment and the request is one that would use it. It is kept in memory, 200 rows for each
feature, and is gone when Tervin quits; no agent, `tervin ctl` verb or MCP tool reads it. It does not list name lookups, what
agents, shells and those programs send by themselves, a link you open in your browser, or a `tervin` command you type in a terminal.
`every_outbound_place_lists_its_requests_or_says_why_it_lists_nothing` holds it to the table.

Two things that enumeration does not cover. **An agent is a separate program**: Tervin spawns
Claude Code, an ACP agent, Codex or Muse Code and speaks to it over stdio, and that program opens its own
connection to its own provider and any MCP servers it uses. No test here can speak for what
that program sends. **A reviewer is one too** (spec 043): a program you name by its path in
`reviewers.toml`, run as you only when you press Run on its sheet, and handed its arguments, the
change set the sheet listed on its standard input, a working directory, `HOME` and
`PATH=/usr/bin:/bin:/usr/sbin:/sbin`, and no other variable. It can read your files and reach the
network on its own, and the sheet says so. One that is an MCP tool is called by a Claude Code Thread you
start from its sheet, and Tervin hands the change set to that Thread and to no server. **Your own `claude`, `codex` and `muse` are asked for their
plugin lists** when Settings, Agent tools opens and by the features that look for an installed plugin.
Tervin sends nothing, but Codex, with its own sign-in, asks chatgpt.com which of its plugins your
account has (observed on 0.180.0); Tervin turns off the larger catalogue request it would also make.
For the open project Settings also starts `codex app-server`, asks it which skills it finds there and ends it: no Codex thread is
opened, and what a signed-in Codex sends while it starts was not observed. What `claude` and `muse` send while listing was not observed. And **the model endpoint client respects proxy settings** in the environment
(`ALL_PROXY`, `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY`). The provider test in
`agent-runtime/src/models.rs` uses no proxy. Its button names one destination, and a network
that requires a proxy for it answers "could not establish" with the error's kind. The ACP registry
read in `agent-runtime/src/acp/registry.rs` and the check in `tervin-app/src/newer_version.rs` use
none either, and say so when they cannot connect.
The tests observe that for a proxy named in the environment and a plain HTTP server; for HTTPS and
for the proxies in macOS's own settings it rests on how the client is built.

The scan finds the shapes it names. A call assembled at runtime, or an outbound path spelled in a
way nobody listed, is invisible to it: it is a tripwire on the plausible edit rather than a proof
of absence. Programs *you* run in a pane are out of scope by definition.

**One constant is sent to SSH hosts, and it is this one.** An SSH pane Tervin opens runs
`ssh -t -o SendEnv=LC_TERVIN <alias>` with `LC_TERVIN=1` in that `ssh` process's environment. The
name is on the command line every saved connection previews, the value is the literal `1`, and
nothing of yours is read to produce it. It exists because `TERM_PROGRAM` does not cross an `ssh`
hop, so a hook you installed there has no other way to know it is inside Tervin. No Block forms from
such a hook since #161, because it holds no secret to sign with; it still names the host and lets the
pane say why. A host that does not accept `LC_*` learns nothing and loads nothing. It goes to every host rather than only the ones a hook is on, because nothing here knows
which hosts have one and a hook you put there by hand would otherwise sit loaded and inert. Nothing
else in a pane's environment is ever forwarded, and `docker exec`, `kubectl exec` and a hand-typed
`ssh` are given nothing at all.

**A file is copied to or from a host by a command you run** (#1012). Connections shows the whole `scp` line and leaves it
waiting in a new pane; Tervin starts no copy and presses no Return. `scp` never asks before it
replaces a file, so on the way here the line first makes a folder with a name of its own with `/bin/mkdir`, and `scp` starts
only if that worked. `/bin/mv -n` gives it the new name once the file is there, and replaces nothing. On the way there a file
with that name on the host is replaced, and Tervin does not look.

**A whole folder from a host** (#1026) has its names read first, because two that differ only in capitals, or in how an accent
is written, would become one file on most Macs' disks. Tervin makes each name once, empty, in a hidden folder beside the
new one, takes away what it made there, and refuses the copy with the pairs named where the disk calls two of them one. A link or
another thing that is no file is a refusal too, unless you tick that they are left out. The line then runs `sftp` over a list with one `get` for each name that
was read and stops at the first it cannot fetch, so a file added since then is not copied and replaces nothing. A name that has become a link by
then brings what the link leads to. All of it arrives in a folder with a name of its own, which `/bin/mv -n` gives the new name once it is whole. That list is in the system's folder for temporary
files, readable by your account alone, with the names and paths in it.

**Everything persists locally.** Blocks, events and raw runtime payloads live in SQLite under
your data directory. Agent events, their payloads and the audit log are deleted once they are older
than your history setting, 30 days by default; Blocks and the Ledger are not. An audit entry leaves a
stub, with its ids (the agent's own id for the call among them), its date and the answer given, and
nothing of who asked, what for or why. Raw payloads are stored unredacted so an audit is faithful to what the
runtime said; redaction happens at export, and an export states that it redacted rather than
implying the original was clean. A Thread copied or saved as Markdown (#987) is not redacted, and says so.

**Checkpoints are a second, unencrypted copy of an agent's working files.** Before each prompt to an
agent with a worktree of its own, and after each command that finishes there, Tervin stores that
worktree's tracked and untracked files, and its submodules', in a Git repository of Tervin's own under
`checkpoints/` in your data directory. Files git ignores are left out, so **a secret in a file git
does not ignore is copied there**, and it stays in the older checkpoints after you delete it from the
worktree. The directory is readable only by you (`0700`), nothing in it has a remote and Tervin sends
none of it anywhere, but any process running as you and any backup of your data directory can read
it. The store goes when Tervin removes the worktree, and stays while the worktree is kept; deleting
`checkpoints/<thread>.git` by hand removes it sooner. Tervin stops adding to one at 2 GiB.

**A pane's recent output is stored unencrypted on this Mac.** While *Reopen last session* is on
in Settings, which is the default, Tervin saves each pane's newest output, up to 2,000 lines and 256
KiB, to `workspace.sqlite3` in your data directory: **every 30 seconds for a pane that printed
anything since the last save of that kind**, and whenever the tabs, the splits or a pane's directory
change and when the window hides or closes. Whatever a command printed is in it, a token included.
The one screen it leaves out is a pane's at a password prompt, as the passage on passwords below
says. There is no key, in the Keychain or anywhere else: any process running as you, and any copy or
backup of that file, can read it. A pane's copy is replaced by its next save, the
copy it was restored from stays until the next launch, and a later save deletes both once the pane
is gone. At launch Tervin tries to delete copies older than your history retention, and restores none that
old whether or not it could; switching the setting off deletes them all, after any copy already
being written, and says whether that worked, and while it stays off every save tries again. Each of
those deletes rows: the bytes can stay in the file and in its write-ahead log until
SQLite reuses the space. And before a schema step changes a database Tervin keeps one copy of
it as it was, beside it as `<file>.before-v<N>` and readable only by you: what is deleted after that,
by retention or by hand, stays in the copy until the next step replaces it or you delete it.

**Secrets are named, never read.** Tervin identifies credential files to *refuse* them. Under
ACP, `fs/read_text_file` and `fs/write_text_file` are confined to the session's project root,
enforced after symlink resolution (and on macOS no file is opened through a link put in the path after that), a regular file that has a second name (a hard link) when Tervin
looks is refused because that name may be outside it, and files matching credential shapes
(`.env*`, `id_rsa`, `id_ed25519`, `*.pem`, `*.key`, `.netrc`, `.npmrc`, `credentials`, `secret*`, and others) are
refused even inside the root. If such a file is genuinely needed, the user attaches it explicitly.
A session launched in a container is offered neither, and one it asks for anyway is refused
before Tervin Rules with the reason: Tervin opens host paths, and a file in the mounted checkout
swapped for a link while an approval is pending would send the write outside the mounts.
**An error message never contains a credential**: only the *presence* of a credential variable is
reported, and only a config directory's path. There is a test for this.

**A password typed at a prompt reaches nothing that persists.** While a pane's pty is reading a
line it does not echo (`sudo`, `ssh`'s passphrase prompt, `read -s`), Tervin does not serialise or
store that pane's screen, does not fan its keystrokes out to the other panes of a broadcast, and
does not keep a paste into it in the paste-history ring. The signal is that pane's own line
discipline, `ECHO` cleared while `ICANON` is still set, the shape `getpass(3)` uses, rather than
macOS's `IsSecureEventInputEnabled()`, which is process-global and could not say which pane. Two
limits: a program that reads a password in raw mode and draws its own masking clears `ICANON` as
well and reads here as an ordinary full-screen program, so the claim is that *this read is not
echoed* and nothing about passwords in general; and it is a gate on what Tervin persists, not on
what the program does.

**Covering a key on screen changes the drawing and nothing above** (#981). Settings, Appearance can draw
dots over what has the shape of a key, a token or a password. It is for somebody looking at the screen:
the value is still in the terminal's memory and the store, `ctl` and an agent read it as before, a copy
is asked about and can be allowed, and a value with none of the known shapes is not found. It is off by
default. Nothing in this file rests on it.

## Protected folders

Tervin's file index **never descends into the folders macOS guards**, `~/Desktop`, `~/Documents`,
`~/Downloads`, `~/Music`, `~/Pictures`, `~/Movies`, `~/Library`, when they are reached
incidentally. This is a trust property rather than an optimisation: reading `~/Music` makes macOS
ask for access to your media library, and a terminal that triggers a prompt about Apple Music on
launch has spent trust it had no reason to spend. A project that genuinely lives inside one of
those folders still works, because opening `~/Documents/project` is an explicit request.

## Local attack surface

**The hook socket.** Tervin's `PreToolUse` gate listens on a Unix socket in its runtime directory,
or in a private one in the temporary folder where the home folder is too deep for a socket's path
(`claude_code_is_gated_under_a_home_too_deep_for_a_socket`). Filesystem permissions are the authentication: the directory is `0700` and the socket `0600`, set
explicitly rather than left to the umask. Anything running as your user can reach it, so the
payload is bounded and input Tervin cannot parse is *refused* rather than allowed.

**The pane daemon, which Tervin starts itself.** Since #992 a launch starts a second long-lived
process running as you, unless Settings, Shell says otherwise. It holds the pseudo-terminals of the
panes a window opens, so a build survives a reload, a crash, an update and a quit. It is not a login
item: it starts with Tervin or with `tervin daemon start`, and nothing starts it at a login. Quitting
names the terminals that go on and can end them all, and Settings lists them and can stop each one.
Where it cannot be used, the window owns its own pseudo-terminals and says so.

**It is given no secret of yours to keep.** It starts with seven variables, its home, account and
folders, and not with the window's environment. Each pane is sent the window's environment when it
opens, over the socket, and that is written nowhere. The list of what runs names a program and its
folder and never its arguments, which can hold a password
(`a_shell_starts_as_it_does_today_when_finder_started_tervin`,
`a_secret_in_a_command_line_is_in_no_listing_and_in_no_file`).

**`tervin attach` adds no way in.** It is one more client of the same `0600` socket, so what can run it
could already reach every pane. It shows a kept terminal in another one, puts that one back when it
leaves, and records nothing. It refuses to run in one of Tervin's own panes, whose Block would keep what the
other one prints (`attach_does_not_run_where_tervin_would_record_what_the_other_terminal_prints`). An agent's own command that names it is classified as `tervin ctl` is.
With tabs and splits (#1031) each pane is drawn by a terminal emulator, and only printable text, colours and spaces are written out:
no title, clipboard write, query or mouse mode of a pane's program reaches the terminal it is shown in
(`attach_draws_the_saved_tabs_and_splits_and_gives_each_terminal_its_size_back`). `tervin attach <id>` still passes a pane's
bytes on as they are. A program's question is answered from that emulator with numbers only, never with text a
program chose, and only if the supervisor, asked then, says no other client watches the pane. Closing a pane ends what its question
named, and only a key typed after the question was drawn agrees to it; a paste stays with the pane it began in
(`attach_ends_nothing_that_was_not_asked_about_on_screen_and_a_paste_stays_with_its_pane`).

Its socket is `0600` inside the `0700` directory `tervin_core::paths::socket_dir()` returns, both
set explicitly, and that has to be the whole of it, because a message on this socket *spawns a
process*. `a_daemon_socket_is_owner_only_in_an_owner_only_directory` binds a real supervisor under
a cleared umask, since a umask of 077 would narrow an un-narrowed socket by itself, and
`everything_a_daemon_leaves_on_disk_is_readable_only_by_its_owner` reads back the socket, the
directory, the lock and the log. `socket_dir()` falls back to a short private directory under the
temp directory when a path no longer fits beside your data, since a Unix socket path is capped
near 104 bytes, and that fallback is named from the data directory so two profiles never share
one. Where only your account can add a name to the temp directory, as macOS gives each account its
own, the fallback is made by whatever binds in it rather than at every start, so a start that binds
nothing leaves nothing behind (`startup_makes_no_temp_socket_directory_that_nothing_binds_in`,
#407). Where the temp directory is shared it is still made at startup, so the name is held before
anyone else can take it; one that is already there is checked either way.

**One daemon per socket, decided by a lock and not by a file.** `Supervisor::bind` takes an
exclusive `flock` on `<socket>.lock` before binding, so "is another daemon running?" is a question
about a live process: the kernel releases a `flock` however the holder died. A socket a live
daemon answers is never unlinked; one nothing answers is removed under the lock, so two daemons
starting at once cannot each delete the other's.

**Detachment is checked, and version skew is refused rather than resolved.** The spawn calls
`setsid` between `fork` and `exec`, and a failure there is an error rather than something to carry
on past, since a daemon still in the starting terminal's process group dies with that terminal.
Its output goes to a log file, `0600`, holding nothing a pane printed; a log an earlier build left
behind is *narrowed* rather than left at its old width, because a mode passed to `open` applies
only on create (`a_log_left_by_an_earlier_build_is_narrowed_rather_than_inherited`). On a protocol
disagreement **both halves refuse and name both versions, and the incumbent is left running**. A launch
after an update then names every terminal the older one holds and asks: the ones named are closed by their
ids, one opened meanwhile is asked about in turn, and only then is it replaced. Keeping them leaves it
alone. One that holds nothing is replaced, and one whose list cannot be read is
never replaced (`an_update_names_the_terminals_it_would_close_and_closes_none_unless_told_to`,
`an_older_supervisor_whose_list_cannot_be_read_is_left_alone`).

**What it holds, and for how long.** Each live pane keeps its screen, at least its last 1,000 lines
and its most recent 256 KiB of output in memory, replayed with a stated boundary between replayed and
live, dropped when the pane exits and never written to disk. The screen is kept by libghostty-vt, a
prebuilt library pinned by sha256 that reads everything a pane prints, inside the daemon's process.
None of its callbacks is installed, so it answers no program and types into no pane, and a window
answers nothing it reads in a replay. A fault in the library would end the daemon and the panes it
holds. One attach is sent at most 3 MiB. A pane's unechoed-read state crosses the socket too, in the
answer to the attach, so a window attaching mid-`sudo` is told the pane is holding one before anything
typed is sent. A process is signalled only where the lock and the socket name the same one
(`a_supervisor_is_not_signalled_by_a_number_left_in_the_lock_file`). A daemon nothing has attached to for seven days exits
and writes down what it ended; an idle one, no client and no live pane, exits after five minutes.

**Pausing an idle agent stops and continues processes, and only a pane's own.** It is off by default. The pane's own process
and the job in front of its terminal get `SIGSTOP`, and `SIGCONT` later; each is matched by its id and its start time first, and nothing else is signalled
(`docs/ARCHITECTURE.md`). A program in the pane can say it is an idle agent when it is not; it is then paused itself, no more. While an
agent is paused a `/bin/sh` waits for Tervin to go, and holds two process ids and nothing else. After a crash it sends `SIGCONT` by
those ids alone and cannot check the start times.

**A pane says its session is live only where a supervisor handed that pane back.** Restoring a workspace is not
evidence that anything is running. The restore line is decided per pane on that pane's own
evidence, so a mixed restore is never one claim about all of them, and a lost supervisor raises
`pane://supervisor-lost` rather than `pane://exited`: nothing on that path may say a process
ended, because none was observed. `no_pane_looks_live_after_its_supervisor_goes` and
`a_supervisor_that_went_before_anyone_was_watching_is_still_reported` are the two directions.

**It adds no row to the enumeration above.** A Unix socket cannot leave the machine, which is why
`nothing_leaves_this_machine.rs` excludes `UnixListener` and `UnixStream` by name.

**Agent-hosted commands.** Under ACP, `terminal/create` runs commands on the agent's behalf,
spawned directly rather than through a shell, since `sh -c` would reintroduce the word splitting
and globbing the classifier just reasoned about. Every one goes through Tervin Rules first, and a
session ending kills anything it started. A session launched in a container is offered no
terminal, and one it asks for anyway is refused with the reason: Tervin would start it on the
host, outside the container and its mounts.

**Five kinds of listening network port in a build you can download, each only while something you
started needs it.** One is a browser preview's guard, the next paragraph's subject: on `127.0.0.1`,
at a port macOS picks, in the preview's own process, and it answers nobody without a random password
made for that window and kept in memory. A program running as you that gets past that reaches the
dev server, or the public sites, it could have reached anyway. The other is the address that adds a secret, on `127.0.0.1`,
at a port macOS picks, in Tervin's own process, one for each Thread that uses it. It answers nobody
without that launch's stand-in, and closes when the Thread stops
([A secret an agent can use and not see](#a-secret-an-agent-can-use-and-not-see)). The third and fourth are
an MCP server's sign-in and the address an agent reaches that server at, both on `127.0.0.1` at a port macOS
picks ([Signing in to an MCP server](#signing-in-to-an-mcp-server)). The fifth is the page your own phone refuses
requests from, on `127.0.0.1` in Tervin's own process, at a port macOS picks once and Tervin asks for again: open while
its switch is on, which is not a thing an agent starts ([Refusing from your phone](#refusing-from-your-phone)). The gate uses a Unix socket specifically to avoid opening one. There is
one other way to get a Tervin that listens and you have to compile it yourself: the **E2E WebDriver server**, an HTTP server compiled *inside* the
app that can click, type, read the DOM and evaluate script in the webview, bound to
`TAURI_WEBDRIVER_PORT`. In a terminal emulator that is a shell on a port, and the app would look
no different. It exists only behind the `e2e` Cargo feature, not in `default` and not enabled by
`tauri dev` or `tauri build`; three tests in
`crates/tervin-app/tests/e2e_feature_off_by_default.rs` hold that line, two asking `cargo tree`
what a build resolves to and one reading the manifest so the failure names the edit. All of
those read the source; **nothing yet inspects a published `.app` and confirms the plugin is not
in it**, which is the stronger claim and is not being made here.

**A page in a browser preview reaches the address it was opened on, and nothing else.** `tervin
preview open` loads a page that may be hostile, so three things are put round it, and no window
opens unless all three are in. A proxy, the guard, refuses every name and every address but that
one. WebKit's own content rules refuse the rest of this Mac, because macOS sends an address that
belongs to this Mac round any proxy. And WebRTC is turned off, because it asks neither. If the
guard stops, the window closes, from the guard's own thread. A server's certificate is checked
with fetching turned off, and one that fails is never answered: until #940 it was refused, and a
refusal has macOS fetch the issuer from the address the certificate names. A local server can still
set that fetch off by closing the connection as it hands its certificate over, since a local page
does not pass through the guard; it could send the request itself. The camera, the
microphone, the file chooser, files dropped on the page, link previews, downloads, new windows
and sign-in prompts are refused, and nobody is asked.
`a_local_window_loads_nothing_from_off_this_machine`,
`a_local_page_cannot_reach_another_port_until_it_is_allowed`,
`with_the_guard_gone_the_page_loads_nothing` and
`a_page_asking_for_the_camera_or_a_file_is_refused_and_nobody_is_asked` watch a real window. Seven
limits. On macOS 13 and earlier there is no proxy to give a window, so a page may load from the
internet there, and the window's title says so; from 14 on, a guard that cannot be put up is no
window. What macOS sends round a proxy is Apple's choice and is written down nowhere; it was
watched on macOS 27 only. The dev server itself can reach whatever it likes, and that includes
telling the view, with `Alt-Svc`, to carry the page's own requests to it over HTTP/3 on another
port, which no rule sees. What the person pastes into the page reaches it, a file included; a
page nobody has touched is refused the clipboard
(`a_page_nobody_has_touched_reads_no_clipboard_and_works_no_menu_item`). In a preview typed at a
prompt the page hears a ⌘ key before the menu does and can keep it, ⌘W and ⌘Q included; the red
button and the menu still close the window. The rule list is seen
compiled and handed to the view, and is not read back from WebKit's own processes; the tests above
are what show it working. And a hole in WebKit is a hole in the preview.

**A page in a pane is a preview with another window round it, and may not cover a question** (#1029). It is the
same process with the same walls, and has no more way into Tervin than before. Its window lies over Tervin's, so Tervin takes it away
for whatever it draws there. Before a question the page has to answer that it has done all it was told, and Tervin then
looks for its window in macOS's own list. A page that does not do both in a quarter of a second is ended
(`no_page_is_on_the_screen_once_away_has_answered_however_busy_the_page_is`,
`a_page_that_does_not_go_when_it_is_asked_is_ended_and_its_window_with_it`,
`a_page_that_is_still_to_come_is_ended_before_a_question_is_asked`). Six questions are not drawn until that was seen
(`draws_the_approval_sheet_only_once_the_host_has_seen_the_pages_go`,
`asks_the_host_again_and_draws_no_sheet_until_the_page_was_seen_to_go`): the approval sheet, a server's form, closing something that runs,
a paste that asks first, a file that asks before it opens, and copying a covered value. *What it does not stop.* While another program holds Tervin's database, a refusal goes by the record as read within the last
minute, so a Forget made just then in a second Tervin can be missed once. Any other dialog, a
menu or a notice is not waited for, and can lie under the page for a few frames before the page goes. A page in another Tervin
window is asked to go as well, but a question in a window with no page of its own does not wait for it. A page can draw what
looks like Tervin inside its own box; the bar above it says "Web page on this Mac" or "Internet page". A key goes to the page or to
Tervin, whichever window macOS gives the keyboard, and neither passes one on; a person has not yet watched that. A page's process that
has been stopped from outside outlives a Tervin that is killed.

**An internet window is yours alone, and reaches public `https` sites and nothing on this machine or
its network** (#940). You open one from the palette's Open internet page; it is a process of its own,
apart from local previews, and never turns into one. No `ctl` verb, MCP tool, trigger, workflow or
link opens one, it is in no list an agent or the Agents surface reads, and once it is up a window has no
channel to Tervin, so there is nothing to read it or act in it through. One in a pane keeps its channel, because
Tervin has to move it: it answers the pane's own lines and refuses a read or an action
(`no_agent_can_open_list_read_or_act_on_an_internet_window`,
`only_the_windows_own_command_opens_an_internet_window`,
`an_agent_that_asks_for_a_read_is_never_told_of_an_internet_window`).

*What it reaches.* The guard looks each name up itself for each connection and refuses it if any
answer is private, special or on a network this Mac is on, then dials the address it checked
(`a_name_that_resolves_public_then_private_is_refused_at_the_second_connection`). It carries TLS
only. The content rules refuse `localhost`, every address written as numbers and everything not
`https` or its secure WebSocket, `wss`, because macOS sends this Mac's own addresses round any proxy. WebRTC, WebTransport, service
workers and shared workers are off, and it does not open if one cannot be turned off
(`an_internet_window_cannot_reach_loopback_or_a_private_address_by_name_literal_or_redirect`). A
certificate macOS does not trust as it stands is never answered, and a server's close is held back
until the page looks to be past its certificate (its first TLS record of the kind that carries
data), because either would have macOS fetch from an address the
site chose (`a_certificate_cannot_make_this_mac_fetch_an_address_the_site_chose`). There are none
below macOS 14.

*What it keeps.* Nothing: cookies, storage and cache are in memory and end with the window
(`an_internet_page_is_refused_the_camera_a_file_and_a_window_of_its_own_and_keeps_nothing`). Tervin
writes down neither the address nor that you opened one, in the audit, the Ledger or a log. Of one in a pane the saved
session keeps that the pane shows an internet page, and `list-panes` says `internet`; neither says which.
The file chooser, a dropped file, downloads, new windows, passkeys, sharing, the browser's own
name-and-password box and handing a link to another app are refused. What you type or paste into the
page reaches it, a password or a pasted file included.

*What it does not stop.* A page sends what you type into it to whoever it likes, and a public site
sees your network address. Another program running as you can open sites itself, take a picture of
the screen if you allowed it that, see from `lsof` which addresses the window is connected to, or
fake the app that opens one: the check that Tervin started it is a narrowing. Your resolver hears the
names. A private service that answers on a public address, off your own network, is not told apart. A
company's sign-in extension may answer a page outside the guard; that was not watched. A certificate
a public authority signed names that authority's own address, and macOS may ask it. What macOS sends
round a proxy was watched on macOS 27 only, against servers on this Mac standing in for the internet.
Not answering a certificate is not what WebKit's documentation asks for: it was watched to hold for
150 seconds, and each one keeps a little memory until the window closes. A window stays open when
Tervin quits, until you close it; a page in a pane ends with Tervin.

#### An internet window that keeps your sign-ins

A second kind of internet window (#1038, spec 059), opened by its own palette row, Open a web page and stay signed in, on macOS 26 or
later. It reaches and refuses what the one above does. It differs in what it keeps, and in that it closes when Tervin does. No agent can open,
list, read or act on it, and Tervin tells none that it exists (`no_agent_can_open_list_read_or_act_on_a_window_that_keeps_sign_ins`,
`an_agent_that_asks_for_a_read_is_never_told_of_a_window_that_keeps_sign_ins`).

*What is kept.* Cookies with an end date, and local storage. WebKit still keeps no site's data on disk: the window's own process
takes both out of memory, at the first finished load, once a minute after it, and as it closes, and seals them in one file,
`browser-profile/profile.sealed` in Tervin's data folder, readable by you only. It is encrypted with AES-256 and authenticated with HMAC-SHA256,
under a random key in your Keychain, "Tervin browser profile" (`the_profile_file_holds_no_cookie_a_reader_could_find`). Only the window's process opens it,
after Touch ID where the Mac has it; the main app never holds a cookie (`only_the_windows_own_process_opens_the_seal`). While the window is open it tells the
main app the names of the sites, which Settings, Browser lists and nothing writes down. The audit has a row when the profile is
opened, deleted, or emptied after 30 days without use, with no site in it. A file that was changed or does not open is refused and left as it is, also when it changes under an open window
(`a_changed_profile_file_is_refused_and_never_replaced_by_an_empty_one`). Nothing is taken from Safari, Chrome or another browser.

*Forgetting.* Forget everything, in the window's bar and in Settings, Browser, ends the window and deletes the key, then the file, and names
what is left if one would not go. That happens to a key an earlier build of Tervin made, which macOS lets only that build delete: the file goes, and the
message says to delete the key in Keychain Access (`forgetting_deletes_the_key_and_the_file_and_names_what_is_left`). A site may still hold the sign-in open on its side: sign out there to end it.

*What it does not stop.* **What keeps a program running as you, an agent included, from the key is macOS's own question, which is a
narrowing and not a wall.** The build is not signed, so after a rebuild macOS may ask you for Tervin itself too, and a person used to the question may press
Allow. If a program asks for "Tervin browser profile" and you did not just open this window, answer Deny. Such a program can also
delete the file, change its date, which is what the 30 days are counted from, put an older copy back, which then opens, see that the file and the audit row are
there, and take a picture of the screen if you allowed it that. On a Mac without Touch ID nothing more is asked of whoever opens the window. A flaw in WebKit reaches what is kept while the
window is open. Up to a minute of changes is lost if the window is killed; if the last sealing fails, Tervin says so (`what_could_not_be_kept_as_the_window_closed_is_said`). It was watched on macOS 27 only, against a server on this Mac; no test
has asked for a finger, and none has shown the question another program gets.

**Driving a preview: a Thread you let drive one acts through the gate, one action at a time**
(spec 044). You hand a preview to one running Thread from Agents; a new window opens on that page
for it, so nothing you did in yours is handed over, and Stop is in that window's own bar and in
the main window. The agent acts with `tervin ctl browser-act`, on the control socket, so external
control has to be on. Who asks is the Thread whose token the request carries: a random 256-bit
value Tervin puts in that Thread's environment at launch, keeps in memory and never writes down.
It is a narrowing and not a boundary, because a program running as you can read another's
environment, so the audit says the request *held* the Thread's token, never that it was the
Thread; a wrong token is refused and recorded. Every action is decided by Tervin Rules and
written as an audit pair before the preview is told, and is not sent if the rows cannot be
written. A click, a wait and a read are allowed by default inside the session; text the agent
types and an address it gives are put to you every time, with the whole of it shown in the sheet,
and no rule or earlier grant answers yes for you; a rule can deny any of them. The Thread is judged
as its other actions are, with its permission level and its Task's token limit, and only while it
runs; each launch hands it a new token. The audit keeps an address as its site, typed text as its
length, and no field name or selector: the sheet shows you every character, escaped, and the field
it goes to, and that sentence is not kept once you answer. A field that declares itself a password
or a one-time code, by `type` or `autocomplete`, is yours to type in: the preview focuses the field,
reads the declaration of the element that actually took focus (inside a shadow root too), and
refuses. A click is refused when another element covers the target's centre. Limits: a secret
field declared `type="text"` is not caught; the page runs in its own process, so it can change a
field or move focus between that check and the keys; and an agent that calls `tervin ctl
browser-act` through its shell tool has the whole command line, typed text included, recorded as
that tool call by the hook that gates it. An action carries the moment Tervin stops waiting for
it; the preview does nothing after it, typing stops at it, and the agent is told the action was
not done. If the preview says otherwise later, the audit records that late answer. The moment is
the Mac's clock, so a clock set back during an action can let it run late, and then the late
answer is what records it. A question put to you ends with the session it was asked in, and an
approval of one that cannot be recorded is not carried out.

**What a session sends to the agent's runtime**, and from there to whatever that runtime talks
to: what the agent reads from the page, which is the page's console lines, the page's own list of
what it loaded (a host only, for anywhere off this machine), whether a text it waited for
appeared, and a picture of the page in a file only you can read. Each is labelled as the page's
word, not Tervin's. That is the attachment you made by granting the session, and it ends with
Stop. Nothing imports or exports a cookie, a stored value or a browser profile, and nothing ever
will. What the agent does with what it read is gated as far as its runtime lets Tervin gate it.

**A read of a preview is attached by you, once** (spec 034 US3). A Thread Tervin launched can ask,
with `tervin ctl browser-read` and its token, for a screenshot, the page's text or its console, of a
preview nobody let it drive. Tervin takes the read from the preview when it is asked, holds it in
memory, and only then puts the question to you on the approval sheet, naming the Thread, the read
and the whole address the page showed when it was taken; the Agents queue and the inspector send
you to the sheet for it. Only you answer it: it is asked as one only a person answers, once, so no
rule or earlier grant attaches it for you, a rule can still refuse it, and the control socket's
`answer` refuses it. Attach once hands what was taken to the launch of the Thread that asked, once,
while it runs, and only if the preview still shows the document it was taken from; a page that
navigated or reloaded meanwhile is stale and nothing is handed over, and a Thread launched again
holds a new token that collects nothing of the last launch's. Below macOS 14 a preview has no
guard, so its page may hold what it loaded from the internet, and no read of it is handed over. A screenshot travels as PNG bytes and no file is written for it. The
audit keeps the ask, the hold, your answer and what Tervin did, with the address as its site and
none of the page's words; an approval that cannot be recorded hands nothing over. Nobody
answering within ten minutes is a refusal: the person did not attach it. What was handed over goes
to the agent's runtime as "What a session sends" says, labelled as the page's word.

**The desktop lane runs in CI, and that is observed rather than hoped.** On 2026-08-24 the first run
opened a window on `macos-14` and executed 49 scenarios, including the permission gate against the
assembled application. Three specs do not run there: two compare a frame against a committed
picture whose baselines were taken on a 2x display the runner reports as 1, and one drags a
divider and asserts where it lands, which passes locally and fails on the runner.

**`tervin://` links, which navigate and cannot run.** A built Tervin claims the `tervin` url
scheme, so macOS hands it any link on that scheme with nothing behind it but a click on text that
need not say where it goes. The rule is one sentence: **a link may say what to look at, and may
not say what to do.** Five verbs exist, `project`, `thread`, `tab`, `layout` and `settings`, each naming
something already on the machine, and there is no verb that runs a command, writes to a pty, starts an
agent, answers a permission or changes a setting, absent from the type rather than refused by a
check. `tab` opens a plain login shell in a folder, never your default profile's program, and types nothing
in it. `layout` names one layout you saved, never a file, and always shows its folders, programs and
commands first; it opens on your press, and its commands are run only if it is a template that asks something, as for one
you open yourself. `settings` shows a page, which reads what opening Settings always reads (#1003). None of these, nor a
Thread, opens while a sheet or a dialog is open.
Four bounds beyond that allowlist: a query string or fragment is refused *even on the
accepted verbs*, since a parameter is the shape a link takes when it wants to carry an
instruction; the path of a project or a tab is percent-decoded, refused for a `..` or a control character,
resolved through its symlinks and measured against the open project and your home directory, the
same two roots `open_path` uses but with the opposite answer, because that command can ask you and
here there is nobody to ask; a `thread` id must name a Thread the workspace already holds; and a
refused link is logged and *not* shown, since a notice chosen by whoever sent the link would be a
web page writing into your workspace. An accepted link points the workspace at a project and
brings the window forward, loading that directory's `.tervin/triggers.toml` behind that
directory's recorded consent and a Tervin Rules decision. `crates/tervin-app/tests/url_scheme.rs`
holds all of it, including a scan of the code a link reaches for any call that could execute
anything.

**Shell integration.** Tervin injects its hook via `ZDOTDIR`, `--init-file` and `vendor_conf.d`,
writing only inside its own directory. **It never modifies a file you own**, asserted by test. Set
`TERVIN_SHELL_INTEGRATION=0` to disable, or turn injection off in Settings.

**A Block's command, start and exit status come from marks the pane's own shell signed.** The hooks
write each prompt mark, each command line and each finished command's status as escape sequences
into the stream the command also writes to, and that stream is the only place Tervin learns that a
command ended and how. So any program, any file a command prints and any directory name in a prompt
could write the same bytes, and until issue #161 Tervin believed them. Each pane now has a secret of
its own. The hook puts a value worked out from it on every mark, each value works once (the end of a prompt again while it is the newest, or only the answer that the line is empty
came after it, because an editor redraws its prompt), and a mark
without one is output: it opens, closes and names nothing, on the host and in the window. This was
observed on a real PTY with zsh, bash and fish 4.10.0
(`a_program_that_prints_a_pass_does_not_finish_a_command`,
`a_directory_name_a_prompt_prints_opens_no_block`,
`a_mark_copied_from_earlier_output_does_not_work_again`,
`an_unfinished_sequence_cannot_borrow_the_shells_signature`). fish was run once, by hand. PowerShell
7.7.1 and nushell 0.118.0 were seen signing their marks and were not tried against a forged one.

**Where the secret is.** The process that owns the pane's pseudo-terminal makes it. It is left for the
hook in a file of mode 0600 in Tervin's private runtime directory, and the environment names the
file and never holds the secret. The hook reads it into variables that are not exported, removes the
file and unsets the name, before your own configuration runs in zsh and bash and when the hook loads
in the others. No program the shell starts is given it (`no_program_a_shell_runs_is_given_the_secret`).
It is not sent to the window and Tervin writes it to no log, database or export. A shell can still print
its own variables, as `set` does in bash and fish, and that text is captured like any output; Tervin
sees both halves go past, stops believing that shell and says so in the pane, so what was stored opens
nothing (`a_shell_that_prints_its_secret_is_no_longer_believed`).

**What the signature does not do.** It stops text; it does not stop a program that runs as you and sets
out to defeat it. Code the shell itself runs, such as a plugin, a prompt theme or a file you `source`,
can read the secret. A program can change your startup files for the next pane, attach a debugger to
the shell, or read the file in the moment before the hook does; if the hook never loads, the file stays until
the pane ends. A background program writing at the same instant as the shell could cut into a long
command line's mark. A program can hide a true mark by leaving a sequence open, and the Block then
ends as unknown rather than as a pass. The value covers the kind of mark and its number, not its text. And the
status is still the shell's own report, with no second source: PowerShell's is `$LASTEXITCODE` as the
hook finds it, so a native command that exits 7 followed by `Write-Output ok` reports 7 for the second.

**A shell that was given no secret records nothing, and the pane says so.** That is a nested or
`exec`ed shell, one inside `sudo` or a container, one at the other end of `ssh` even where you placed
Tervin's hook there by hand, and a shell carrying another terminal's integration
(`a_second_shell_was_given_no_secret_so_nothing_it_marks_counts`,
`a_remote_shells_marks_cross_the_connection_and_open_no_block`).

**A kubeconfig is opened for one name** (#1010). Settings, Readouts, Kubernetes context is off until you turn it on. While it
is on, Tervin reads the file a pane's own shell gives `kubectl`, which can hold credentials, and takes the current context's name
out of it (`the_context_follows_kubectls_rule_for_several_files`). The rest is not kept, logged or sent on, and nor is an error from reading it. The command palette's "What this pane runs in"
reads it once when you choose it. No program is run for this, for the Python environment or for the Node version, and Tervin Rules are not given any of the three.

**You can set up a shell inside a pane, and its cards are then that shell's word** (#994). For a bash 5.1 or later
or a zsh inside `ssh`, a container or another shell, the pane's header offers one line that makes it mark its
commands. You see the whole line and press once, every time; the host sends exactly that text and one Return
(`what_is_sent_is_what_was_shown_and_one_return_and_silence_is_said_to_be_a_failure`), only while it sees a prompt
waiting (`nothing_is_sent_while_a_prompt_is_not_seen_waiting`), and keeps nothing about the host. The line changes
the running shell and creates no file. bash is told to drop it from its history; zsh keeps it, and may save it to
its history file there, unless `HIST_IGNORE_SPACE` is set, and the offer says so. The marks carry a token that machine can read, so a program
there can draw a card that is false: a command that never ran, or a failure shown as a success. Such a card names
the shell it came from, shows no directory of this Mac and makes no link to a file, and is not in the ledger, your
command suggestions, `tervin ctl` or any decision of Tervin Rules. Whether a prompt is waiting is also read from what that machine prints, so a
program there that imitates one can be sent the line, which holds nothing but its own text and that token.

**That line also lets you ask that shell for completions** (#1033), on ⌘E and never by itself. Tervin sends it one key,
which runs the completions you have there, as your Tab there would, in a process group that is ended after three seconds. What
a completion moved to another group or session is not ended with it. They can do what your own completions do: some ask another
machine or keep a cache of their own. A line that holds a backquote, `(` or `${`, or whose cursor is inside a word, is answered
with nothing and runs none of them. The key goes only to a prompt that shell says it drew, and not after a key that could have run the line
(`a_key_that_may_run_the_line_is_not_followed_by_the_question`); a person who bound another key to that is not seen. In a pane
of tmux nothing is asked, because another client can change the line unseen. The names that come back are that machine's text: at most 200, none with a control character, and none
listed that would need quoting. Choosing one types the rest of it there, with no Return, and only if nothing was typed in this pane since
(`an_answer_counts_only_for_the_line_it_was_asked_about`, `what_was_offered_is_read_within_bounds_and_as_text`).

**The directory is signed too, and encoded.** The hooks percent-encode every byte of the directory
outside `A-Za-z0-9/._~-` in OSC 7, and write a host only when every byte is in `A-Za-z0-9._-`, as
`localhost` otherwise, so neither can end the sequence and break a true mark
(`a_directory_named_with_a_bel_and_a_prompt_mark_forges_no_signal`,
`a_host_name_holding_a_bel_and_a_prompt_mark_forges_no_signal`,
`a_directory_with_a_space_a_percent_triplet_and_non_ascii_names_round_trips_through_the_hook`,
`the_nushell_hook_writes_a_forging_or_a_non_ascii_directory_name_as_one_exact_cwd`);
`no_hook_writes_the_working_directory_or_the_host_without_encoding_or_checking_it` reads the zsh, bash,
fish and PowerShell scripts for the same. In a pane whose shell signs, an unsigned OSC 7 that names another host still
says the pane has gone there. Your project's rules and grants then stop applying to it, but a program can
name a host you always allow to write the clipboard, and its write is then not asked about; that was so before
signing too. One that names this machine is ignored. In a pane with no secret OSC 7 is believed as it always was, and no Block forms there. A path
byte that is not part of valid UTF-8 is written as its `%XX` and recorded as U+FFFD
(`a_path_byte_that_is_not_utf8_is_recorded_as_a_replacement_character`). A remote shell whose host name
falls outside that set reports its directory as local, and that does not put a pane back on this machine
(below). The nushell hook turns off nushell's own OSC 133,
OSC 7 and title, which printed the directory raw (`nushell_s_title_writes_no_mark_out_of_a_directory_name`,
#212); a user autoload file runs after it and can turn them back on, and those marks then do not count.

**A pane that may be on another machine is not judged as this one.** A host with no Tervin hook says
nothing, so Tervin does not wait for it to (#932). From the moment a pane is opened with, or its shell is
given, a line that holds the word `ssh`, `slogin`, `autossh`, `mosh`, `telnet` or `fg`, after your aliases
are put in as they stood when Tervin last read them, Tervin says it cannot tell which machine the pane is on, until the shell here signs its next mark
or the far side names itself. The same holds for a line too long to be reported, before a new pane's first prompt, since a startup file can
`ssh`, for a pane taken back from the daemon until its next prompt, and for good in a pane whose shell
printed its secret. While it cannot tell, no allow of your project's file and no earlier approval lets a line
run, an approval is for that line only, your denies and your asks still speak for the last directory the shell
here reported, whatever the far side calls its own, the request says "a machine
Tervin cannot name", and no answer about the clipboard is remembered. A line a tool submits there is refused before the rules are asked. `tervin ctl` and the window read the
same place (`a_projects_allow_does_not_speak_in_a_pane_on_a_silent_ssh_host`, over a real `ssh`). An allow
rule you wrote for every project speaks everywhere, as before.

**A program may ask to read the clipboard, and gets it only after your yes** (#1025). Any program in a pane can
print OSC 52's question. The host decides in `clipboard_read.rs`: the window is told the pane, the
machine and the size, never the text, and sends back a yes or a no. It is refused at once while the pane's own window
is not in front, where the pane's shell reports no command that asked, in the quick terminal, in a pane tmux holds, on a machine Tervin cannot name, and on another host until you let
that host ask, which is a list of its own: a host that may write is not on it, and one that is on it is
still asked about every time (`a_program_on_a_host_may_not_ask_until_that_host_is_allowed_and_a_write_grant_is_not_that`).
There is one question or offer to let a host ask per pane and three in all, a no is quiet for a minute, and what is dropped in that time is not said
(`a_program_that_asks_in_a_loop_gets_one_question`). A yes counts for 30 seconds, for the clipboard and the command
it was asked about: another copy, the command's end or a pane gone to another machine hands nothing over
(`a_yes_is_about_the_clipboard_and_the_command_that_were_asked_about`). What it does not do: the machine is the one
the far shell named or, where nothing was said, this one, so an `ssh` that a script started counts as this machine, and
the question says so. Tervin knows a command and not its processes: several programs in one script, or in an `ssh`
whose far shell reports nothing, are one command. The reply goes through the terminal's own queue, so a program that ends without
reading it leaves it for the next one, as with a paste. A program that
leaves echo on prints what it gets, which is then in the pane's output and its Block. Tervin reads the
clipboard to know its size before you answer, which macOS can see.

What it does not see, and still judges as this machine until the far side names itself: an `ssh` started by a
script, a shell function or another program under a name of its own, or by an alias made in that pane; any
`ssh` typed in PowerShell, whose hook reports a line only once it has ended; one typed into a shell that does not sign,
such as a second shell, one left by `exec`, or a shell Tervin has no hook for; and one typed inside `tmux` or
`screen`. A shell in a container, a cluster or `sudo` is judged as this machine too, its denies and its
allows alike.

What a program says about itself, in a title, a notification or a progress report, is that program's
claim and is not signed.

**Alias enumeration** runs `$SHELL -ic alias`, which sources your rc files. The output is treated
as untrusted input and only ever parsed, never executed, which is why discovered profiles are
*offered* rather than adopted.

**PATH resolution** runs `$SHELL -lic` once per launch and asks it to print `$PATH`. An app opened
from Finder, the Dock or Spotlight inherits launchd's PATH, `/usr/bin:/bin:/usr/sbin:/sbin`, so
without this Tervin sees no agent installed by Homebrew, npm, MacPorts or Nix and reports each as
missing. It is a *login* interactive shell because `brew shellenv` conventionally goes in
`~/.zprofile`. The output is parsed and never executed, and if `$SHELL` is unset or does not
answer within five seconds Tervin falls back to the PATH it inherited and says it could not check.

**A document from a clone is rendered with no HTML string to sanitise.** `ui/src/lib/markdown.ts` removes
the class instead, parsing to a tree of plain values that `components/MarkdownView.tsx` turns into
React elements one node at a time, so `dangerouslySetInnerHTML` is not called because there is
nothing to call it with. No `<a href>` is rendered either: every link is a control that asks the
host to act, and a destination outside `http`, `https` and `mailto` is refused *by name* with the
reason shown. Images are named and never fetched, so a tracking pixel in a README cannot report
that somebody opened it. `ui/src/lib/markdown.test.ts` carries the hostile document, including a
`javascript:` URL with a literal NUL in it.

**A picture, a PDF and a diagram from a clone are shown, and none of them is given this window** (#1014).
Each is drawn in an `<img>` from the window's own memory, where a script does not run, a link does nothing and nothing is
fetched. The content policy is what it was. `fs_read_picture` and `fs_pdf_page` hold a path to the project as the text
read does, a link that leaves it included. A picture over 20 MB, or that says it is larger than Tervin draws, is refused
from its header.

- **An SVG** is text, and its text goes to the `<img>`. A very large or repeating one can still make the panel slow.
- **A PDF** is never given to the window. A separate process draws one page to a picture, with macOS's own reader. It
  runs under `sandbox-exec` with no network and no file writes, and is ended after fifteen seconds. It can still
  read files as you can, so a fault in macOS's reader could put what it read in the picture, on this machine.
  `the_program_that_draws_a_page_can_write_no_file_and_reach_no_network` holds the profile. Where
  `sandbox-exec` is missing nothing is drawn.
- **A Mermaid diagram** is drawn by the `mermaid` package at its strictest level, which a line in the file cannot
  lower: links to other sites and remote pictures are taken out, and a label is text. A relative link stays in the picture,
  where it does nothing. The package runs in the window, so a fault in it
  that ran script would be a fault in Tervin's window; the content policy is the limit behind it.

**A code block goes to a prompt by a press alone**, through the route every picker uses: one line, no Return, no control
character, and not while Tervin sees the pane read a line it does not echo, or sees no prompt there. Both are what Tervin
can see: a program that draws its own mask, and one that took the prompt with no word from the shell, are not (above).

### Driving Tervin from outside it

Two routes let a program that is neither you at the keyboard nor an agent in a Thread ask Tervin
for something: a Unix socket, which the `tervin ctl` command speaks, and the AppleScript
dictionary a built app declares. **Both are behind one switch, Settings › Bridge › External
control, and it ships off.**

"Off" means a different thing on each. While it is off nothing is bound, so there is no socket to
connect to and `tervin ctl` says so, naming both reasons, because "not running" and "switched off"
are the same absent file from outside. The Apple event handlers are registered once at launch and
macOS goes on delivering to them for the life of the process, so each verb asks the setting itself
and refuses in words that name the switch.
`the_ctl_socket_does_not_exist_until_the_setting_turns_it_on`,
`a_new_tab_a_script_asks_for_is_refused_until_external_control_is_switched_on` and
`a_run_workflow_a_script_asks_for_is_refused_until_external_control_is_switched_on` hold it, one
per transport and verb.

**Filesystem permissions are the whole of the socket's authentication.** `ctl.sock` is created
`0600` inside the `0700` directory `socket_dir()` returns, and the bind sets both rather than
inheriting them. `the_control_socket_is_owner_only_in_an_owner_only_directory` removes that
directory after the workspace has opened and before the socket is served, so the modes it reads
back can only have been set by the bind. That establishes two sets of permission bits and not a
claim about the machine: anything running as your user can connect (the access mode below decides
which of those are answered), and the `tool` a request names
is a self-report the socket cannot check, so `ActionContext::external` frames every one of them
and an honest name can never read as you or as an agent in the audit table.

**Who the socket answers: by default, only programs started in a Tervin pane** (spec 040 Part A).
On every request line, before it is parsed, Tervin reads the id of the process on the connection
(`LOCAL_PEERPID`), then that process, then the process it started in each of its panes as recorded
when the pane was spawned (id and start time), then walks the caller's parent chain upward. Only a
chain that passes one of those pane processes is answered; anything else is refused in words naming
Settings › Bridge, and the line reaches no verb and writes no audit row. After the walk the peer and
its process are read again, and a caller that left the connection, or whose id now names a process
that started at another time, is refused, so a request left by a client that has gone is not judged
as whoever holds its id now. A process a debugger is attached to is not walked through, since its
parent is its debugger. Choosing *Any program running as you* answers everything the socket's file
modes admit, as before. The two AppleScript verbs follow the same rule, walking from the event
sender's audit token, and `proc_pidpath_audittoken` checks that token before and after the walk.
Every acting request's `requested` audit row records how its caller was judged: descended from a
named pane, not traced to one, or could not be established, and why; this includes a request naming
a pane Tervin does not have, and `answer`.

**This is a narrowing and not a boundary.** A program already running as you can type into a pane
through System Events, edit what a pane's shell reads at startup, or write the mode into the
workspace database. Conceded and not closed: a connection two processes share is judged by
whichever used it last, so a pane program that hands its connection to another program vouches for
every line on it; and a writer that exits while another holder (a process, or a descriptor in
flight in a message) keeps the connection open leaves a moment in which its id can be reused before
Tervin first reads it. `ENOTCONN` from `LOCAL_PEERPID` means the endpoint is no longer connected,
not that no process could hold it. The tests are `a_caller_outside_every_pane_is_refused_in_the_default_mode_and_told_where_to_change_it`,
`a_caller_started_in_a_pane_is_answered_and_the_audit_row_names_the_pane`,
`a_double_forked_child_reparented_to_launchd_is_refused` and the units in `tervin-app/src/peer.rs`.

**Two verbs are ungated because a gate would change nothing.** `list-panes` and `read-block`
disclose and cannot act, and what they disclose is already on disk under your account: a caller
that can connect to the socket can open the workspace's SQLite file itself. `wait-block` and
`list-blocks` are reads of the same kind, and so is `try-command`, which answers what Tervin Rules
would decide for a line through `RulesEngine::preview` and holds no request, creates or uses up no
grant and writes no audit row of its own; the one row it can cause is `project_rules_loaded`, when
the line stands in a project whose policy file holds a deny or an ask not in force yet and it is put in force, as
they would be for any request there (#620). It refuses what `send-text` would refuse (a secure-input pane, a
control character), and for a line an alias changed it gives the decision without the expansion; a Block still running is answered from memory, where
it is held with its output cleared, and the database has its row once it ends. `wait-thread` (#923) answers
with one of `list-threads`' state words and which of three things happened, and no title, message or command
(`wait_thread_says_which_a_thread_did_and_nothing_it_said_or_ran`). None of the Block reads
serves what a command printed: `read-block` reports a Block's command, directory, times, status and
exit code and the size of its output, and `list-blocks` only ids, commands, statuses, exit codes and
start times.

**What an agent can cause at another agent** (#1034). `message-agent` leaves text beside another Thread's
message box, and the only thing that sends it is your press on Send, an IPC command no `ctl` verb, MCP tool
or other command reaches (`only_a_press_in_the_window_sends_a_message_or_makes_an_assistant`). What you
send is framed by the host as another program's words with every line quoted. That is a label and not a
boundary: an agent can still obey it, so read it before you send it. The author shown is the Thread whose
launch token the caller held, or the pane it was started in; the `tool` it states is never shown as that.
Anything that can read a Thread's environment holds its token. A deny rule stops it, its two audit rows
hold no text, and Tervin attaches no file it names; whether an agent then reads one is that agent's doing.

**The assistant** is a running Thread you name in Agents, and none exists until you do. Its launch token
then also reaches `list-agents`, `propose-split` and `propose-stop`. `list-agents` hands it the title, state,
folder, branch, model, permission mode and counts of every running agent in every project, which is what `list-threads`
serves of one, and the text of each request that waits for you, which is what `list-approvals` serves. A question an agent
asked you is listed too, its words only where you widened agent replies.
**A request can hold a secret, and what the assistant reads goes to its own provider.** A pane is its id and
folder: no title, no output. Each proposal is put to you every time; no rule and no earlier approval answers
it, none is done unrecorded, and nothing is done if the grant ended first, the pane moved, or the turn it would stop is
over. In the default access mode its token reaches no `answer`,
`send-text` or `read-screen`. Under *Any program running as you* it would be any program and could refuse
another agent's request, so no assistant stands in that mode. An assistant is an agent with a shell of its
own, bounded by its own runtime's permissions and not by this list.

**`send-text` fills a prompt, and a payload that could run itself is refused whole.** Every
control character is refused, not only `\r` and `\n`, with nothing sent and nothing trimmed:
`0x0F` runs the line at a zsh prompt, observed on a real pty, with `bind -q operate-and-get-next`
saying the same of bash (`a_control_character_that_would_run_the_line_is_refused_like_a_return`).
A fill sends the text and nothing else; what your line editor then does with typed text, your key
bindings included, is your configuration, as it would be had you typed it.
`submit: true` is the one way `send-text` runs a line, classified, gated and audited
exactly as a trigger's command is, as an external tool rather than as you. `tervin ctl run-command`
sends that same request and then `wait-block`; it is not a second way in. A `RequireApproval` verdict is
put to you rather than refused (#555): the command waits in the pending set, the caller gets a random
version 4 UUID id at once and asks `request-status` about it, and only an answer in the window grants
it. It is held once-only, so no grant is made for the tool's self-reported name and no edit is taken;
the socket's `answer` still takes only `deny`; it expires after ten minutes and is withdrawn when
external control is switched off, refused through `resolve_request` either way; and every step leaves
an audit row (`nobody_outside_the_window_can_grant_a_command_put_to_the_person`,
`a_command_nobody_answers_expires_and_runs_nothing`,
`switching_external_control_off_withdraws_what_is_waiting`). What the approval runs is the line
shown, typed on a cleared line, and the sheet writes out every invisible character in it. What reaches the pty for an allowed command, approved by a person or let through at once, is
the keys that clear the line, then the command, then, in a shell that is not zsh or bash, the return Tervin appends after the
rules have answered, so what runs is the line that was judged, with text left and right of the cursor gone, and every line of a pasted block
(`a_submit_replaces_whatever_was_left_at_the_prompt_rather_than_joining_it`, and
`an_immediate_submit_runs_only_the_decided_line_with_text_on_both_sides_of_the_cursor` in a real bash and zsh; fish, Nushell and PowerShell were not installed where it was written). That discards a line you were
typing: no shell tells Tervin what is in its editor, so it cannot know there is one to refuse for (#936).
A line begun and not finished (`make &&`, then Return) is out of the editor's reach and would run with the one sent, so after a
Return nothing is submitted, by either route, until the shell starts a command and draws a prompt again. Conceded: one typed
ahead, before the prompt that reads it is drawn, is not seen.

**In zsh and bash the line is cleared with a key of Tervin's own, in vi mode and with your own clearing keys rebound too** (#936).
The hook binds it in the Emacs, vi insert and vi command keymaps, and in zsh's `main` (`ESC[7373~` in zsh; `^X^^` and `^X^_` in bash),
looks at every prompt whether it is still there, and says so in a signed mark. Tervin presses it first and sends the
command only when the shell answers, in a signed mark again, that its line is empty; the command goes with the key once more in the
same write, and not at all if the pane has come to another prompt since. Where the shell does not answer within two seconds, as with a vi `/` search or bash's vi replace mode left open, the
command is not sent, by either route, and the answer says why. Where the hook says the key is not there, nothing is written and the
rules are not asked: a binding of yours is in its place, line editing is off, `main` in zsh is the vi command keymap, or
the shell runs a hook from before this change. A binding of yours is not replaced, except that bash before 4.3 cannot list what
`bind -x` bound, so one of those on these keys, or on `^X` alone in a vi keymap, is
(`a_submit_runs_only_the_decided_line_in_vi_mode_and_with_the_keys_rebound`, in a real bash 3.2 and zsh 5.9; the bash keys
were also tried by hand in bash 5.2, outside Tervin).
Conceded: bash 3.2 shows a hook nothing of its line, so there the answer says that the clearing key was bound when it was pressed, and
not what the line held. A key pressed between the answer and the command, milliseconds apart, is cleared with the rest, unless it opens a
mode that takes every key, such as a search; then the command is left as text in that search, and does not run. A pane whose shell runs an older hook and has run no command since Tervin started is not known to be zsh or bash, and
gets the keys below.

**A submitted line is read with the aliases its own pane has now, not the ones Tervin read at launch** (#1043,
`a_deny_answers_for_what_an_alias_changed_in_the_pane_runs_now`). In zsh the shell says them again as its line is emptied, and a line
that would now read otherwise is not sent (`an_approved_line_an_alias_has_changed_since_is_not_sent`), nor run where a widget of yours changes a name as the line is accepted
(`a_name_a_widget_changes_as_the_line_is_accepted_gets_nothing_run`). What a name runs cannot always be read: a function, an alias in a place Tervin
does not put its text in, a name the shell works out as the line runs, and any name in bash, fish, Nushell and PowerShell, or in a zsh an older Tervin
started, whose hooks do not say theirs. Such a line is put to you each
time with that sentence, no allow rule and no earlier approval answers it, and a rule that denies it as sent, or with the aliases Tervin does know put in, still does
(`an_alias_of_a_function_is_put_to_the_person_and_a_deny_reads_through_it`, `a_line_with_a_function_in_it_is_put_to_the_person_whatever_a_rule_allows`). A program that a name on your PATH starts is not looked
into, and neither is a hook or a key binding your shell runs beside the line. Workflow steps and triggers still read the aliases of launch.

**A third key in zsh, `ESC[7375~`, puts an alias's text in the place of its name** (#1008), when you press the offer. The widget
reads your shell's own alias, changes the line and never accepts it
(`the_expand_key_replaces_the_word_keeps_the_rest_and_runs_nothing`). For the offer the hook writes your aliases, names and values, and the
names of your functions, your global aliases and your suffix aliases into the pane's output as a signed mark when they change and when
Tervin empties a line, as it does each command line. So a key in an alias passes through the
pane's stream, unseen. A binding of yours on that key, in any keymap, is kept and turns the offer off; one that something makes
after the prompt was drawn is not seen, and would get the key (the two older keys have the same limit). Tervin keeps the list in memory only, and covers a secret where it draws one with that setting on.

**In zsh and bash the command is not typed either, so what runs is the decided line or nothing** (#942). A second key of Tervin's
own (`ESC[7374~` in zsh; `^X^]` in bash) reads the command from the terminal itself, checks its length, puts it on the empty line and
has the shell accept it. No key binding of yours reads it, Return is not used, and history expansion is off for that one line. The
shell answers in a signed mark, with a random token that was sent with the command, whether it ran that line
(`a_submit_runs_exactly_the_decided_line_whatever_the_persons_keys_are_bound_to`). In zsh your own `accept-line` and
`zle-line-finish` widgets still run, since plugins hang on them, and the line is compared after both: one they changed is not run,
and the answer says so (`a_line_a_widget_of_the_persons_changed_is_not_run_and_the_answer_says_so`). A program in the pane that can
push bytes into its own terminal can press the key as it can type a command, and gains nothing by it: it does not know the token.
Without an answer in two seconds, and with no Block of that command, Tervin says that it cannot tell whether the command ran
(`a_shell_that_does_not_say_it_took_the_command_is_never_said_to_have_run_nothing`).
Conceded: in bash the answer comes just before the line is accepted, by a key in the same write that is bound for that line only. bash 3.2 drops
blanks at the front of the command; it runs without them, and stays out of the history where `HISTCONTROL` says such a line does.
A readonly `histchars` in zsh, and in bash 3.2 a readonly `HISTIGNORE` where a leading blank has to be hidden, get a refusal and nothing run.
The hook looks at every prompt, and again before it says the line is empty, whether its keys are still its own and no longer sequence of yours
begins with one. Before 4.3 bash cannot list what `bind -x` bound, so a command you put on `^X^]` that way after the hook loaded is not seen: that
command of yours runs, the decided one does not, and Tervin says that it cannot tell. A refusal that comes later than the two seconds is
listened for during ten more, so that the same line typed by you is not taken for the submitted one
(`a_late_refusal_does_not_hand_the_persons_own_line_to_the_submit`).
Tried in zsh 5.9 and bash 3.2 through Tervin, and in bash 4.2, 4.4, 5.1 and 5.3 by hand.

Conceded and not closed in fish, Nushell and PowerShell: there the command is typed, so your editor reads it as it reads your typing. A binding of
yours on printable characters acts on it, so that another line than the decided one can run, though the record names what was sent. With
Return rebound the command stays at the prompt, though the answer says it was submitted.
Conceded and not closed: those three still get the default Emacs-style keys (`^X^K`, left out for a shell known to be fish, then
end-of-line and kill-line), with no answer asked for. In vi mode there, or with one of those rebound, a line left at the
prompt can run with the one sent, or another in its place.

**A caller's key makes a repeat give the first answer, and gives nobody an approval** (#925). It is read
once the caller has been admitted, and a repeat reaches no handler, so it cannot send, ask or grant
(`a_repeat_of_a_held_request_names_the_same_request_and_approves_nothing`). A key is filed under the
sidecar's launch or the pane Tervin traced the caller to; every caller it did not trace, which only the
wide access mode answers, is one more. In that mode a repeat whose trace failed where the first's did not is a new request. Conceded: programs in one pane are one caller here, as they are to the access mode, so
one of them can use up the pane's 64 keys or, by sending the identical request, read its answer.
What is kept, in memory for an hour, is a SHA-256 of the request and its answer. The audit row of a repeat names
the verb and the key.

**Both forms are refused at a pane whose pty has stopped echoing.** A fill is typed where you can
read it, and at a password prompt the bytes are invisible while the process
waiting on them decides with the answer. So the fill is refused there as much as the submit, and
the submit is refused *before* the rules are consulted, since the trailing return an allowed
command earns is itself the answer at a `read`.
`text_from_outside_never_reaches_a_pane_reading_a_password` observes it from the far side on a
real pty.

**`send-key` sends a closed list of named keys, each rated from what it does** (#556). A name
outside the list is refused before anything is asked. The keys are rated by Tervin Rules as one
act, by the key that does the most, from a table in Tervin rather than from anything the caller
says: `ctrl-c` and `ctrl-z` stop and start nothing and are let through; `enter` runs a line Tervin
does not serve and cannot rate, and `ctrl-d` ends input and can end the shell, so both are put to
the person through the same once-only request a held command takes; the rest edit or move and run
nothing. A rule about one key holds inside a sequence too: a deny for `send-key ctrl-z`, or a rule
that asks about it, refuses `up ctrl-z` whole (`a_key_a_rule_denies_is_not_sent_inside_a_sequence_either`).
Every send leaves the two audit rows, naming the pane, and a deny means no byte reaches the pty.
The `decided` row is written before the key is sent, or a pane or tab verb handed to the window,
whether at once or on approval, and one Tervin cannot write is not carried out (#587;
`an_allowed_key_tervin_could_not_record_is_not_sent`,
`an_approved_held_key_tervin_could_not_record_is_not_sent`). A
held key is not sent once the shell has moved directory since it was asked
(`a_held_return_is_not_sent_once_the_shell_has_moved`); that is the one change of prompt Tervin can
see, and a line edited in place is not. At a pane reading a password only a sequence of stopping
keys is sent
(`a_ctrl_c_from_outside_stops_what_is_running_without_asking_and_is_audited`,
`a_return_from_outside_is_put_to_the_person_and_sent_only_on_approval`,
`only_a_stopping_key_reaches_a_pane_reading_a_password`). Three limits are stated. The ratings
are what the keys do under a shell's default bindings: a binding of yours that makes Tab accept the
line, or a program that turns terminal signals off so Ctrl-C arrives as data, changes what the byte
does, as it would had you pressed it. A Block an approved `enter` runs is the line at the prompt,
which the ledger files under whoever the shell reports typed it, while the audit names the tool that
pressed the key. And Tervin cannot read the line an `enter` answers, which is why it is put to you.

**The pane and tab verbs are each gated as themselves, and a close never ends what Tervin saw
running unless a rule allows it** (#557). `focus-pane`, `focus-tab`, `focus-window`, `rename-pane`,
`rename-tab` and the tab group verbs `group-tab`, `collapse-group` and `expand-group` (#572) run
nothing and are rated Low; a name is passed through the same cleaning a program's
notice is, so it carries no control or bidirectional character. `close-pane` and `close-tab` are
rated by what they would end: a pane where Tervin saw nothing running closes, and one with a
command or a Tervin-started agent running, no shell integration (a directory report alone is not
integration), or a lost supervisor is refused before the rules are asked, so it never enters the
pending set, unless an allow rule the person wrote covers it. An approval given for a close rated
idle is not carried out if something has started since, or if the tab's panes are not the ones
checked (`a_held_close_tab_is_not_done_once_another_pane_has_joined_the_tab`). The window performs
an allowed close without its own question, and says who asked; it checks again on arrival and
refuses a close that would end a command it sees running, unless a rule allowed ending it, or a
tab close whose panes are not the ones the host checked (`a_close_of_a_pane_tervin_cannot_see_into_is_refused_and_nothing_is_closed`,
`a_close_tab_closes_without_asking_only_when_nothing_in_the_tab_runs`). What the host knows about
a tab is what the window last reported, so a pane moved between tabs in that instant is held to
the old tab's panes. The window does not answer, so a held verb's `request-status` says it was
handed to the window, not that it was done.

**`focus-window` does not take the keyboard from a person who is typing, and the settings verbs read
what a file may set** (#1020). Bringing a window forward moves where keys land, so a
`focus-window` waits while a key went down in the last three seconds, in any application, and is
refused if that goes on for four (`a_window_is_not_brought_forward_while_the_person_types`), after
your approval too (`an_approved_focus_window_still_waits_for_the_person_to_stop_typing`). It is asked
once more on the main thread as the window is moved. Tervin asks macOS how long ago a key went down,
never which, and keeps nothing. It never activates Tervin. Conceded: a caller can ask again until the
person pauses, and `focus-pane` and `focus-tab`, which move the keyboard inside a window, do not wait.
A rule can deny any of them. `list-settings` and `get-setting` are ungated reads
of what is in your `settings.toml` already; the settings that file refuses, because they say how
Tervin is guarded or what leaves the machine, are refused here by name with the reason, and an editor
command of your own and the patterns that cover secrets, since a pattern can hold the secret, are said
to be there and not shown (`a_setting_the_file_refuses_is_refused_by_name_and_with_the_reason`).
No verb writes a setting (`no_ctl_verb_changes_a_setting`).

**`notify` takes a program's path, and cannot pass for Tervin** (#558). It is rated Low and
audited, and reaches `commands::raise_program_notice`, the function OSC 9, 99 and 777 reach: the
notice rail always, a macOS banner only behind the person's program-notification switch, under the
fixed title a program's banner has and with no buttons. The notice's own title is the actor in
Tervin's frame, `external tool “<name>”`, with the name cleaned as the text is
(`a_tool_name_is_cleaned_before_it_titles_a_notice`), and its text has control characters and the
bidirectional overrides and isolates removed and is cut at 80 characters, then an ellipsis. Marks
such as U+200F are left, as they are in a program's own notice. The pane it lands on is the caller's claim
(`a_notice_from_outside_is_titled_with_the_actor_and_cleaned_before_the_window_sees_it`,
`a_notice_a_rule_denies_is_never_raised`).

**`read-screen` serves a screen only on the person's attach, once** (spec 040 T028). The person
attaches a pane from its own menu, which exists only while external control is on; the window
hands the host the screen it draws, never the scrollback, and the host keeps it for the next
`read-screen` of that pane within five minutes. Any request spends it. It is rated Low and audited,
a rule can deny it, and a rule that asks refuses it rather than putting a second question to the
person. A pane reading input it does not echo is neither attached nor read
(`a_screen_is_not_served_until_the_person_attaches_the_pane`,
`a_pane_that_is_not_echoing_serves_no_screen`). Whichever process asks first gets the attach: the
tool's name is a self-report here as everywhere on the socket.

**`wait-text` spends that attach on one yes or no about later screens** (#986). The menu row says "read
or watch", since the text waited for may be drawn after the attach. While a wait runs the window sends
the host the pane's screen as it changes; no line, match or position leaves the host. So one attach
answers one question about at most five minutes of one pane. A wait ends when the person takes the
screen back, the pane reads input it does not echo, the pane or its program ends, or external control goes off
(`a_wait_ends_when_the_person_takes_the_screen_back`,
`a_wait_ends_when_the_pane_starts_to_read_a_password`). A deny on `read-screen` or `wait-text` refuses
it, read again before it answers. The pattern is the caller's: it is at most 256 characters, compiled
under a size limit by a matcher that does not backtrack
(`a_pattern_whose_cost_is_not_bounded_is_refused_and_an_ordinary_one_is_not`).

**`open-tab` is held by the containment rule and by the audit, and not by Tervin Rules.** What the
verb ends in is a shell, a pane running the shell you configured in a directory the caller named,
so this is stated rather than left to be found. What holds it is the rule a `tervin://project`
link passes, out of the same function, so the path is canonicalised, has to resolve inside the
open project or your home directory, and a refusal names it, together with the two audit rows
every external verb leaves whether it was allowed or refused
(`open_tab_outside_the_project_and_home_is_refused_and_never_reaches_the_window`). There is no
rules evaluation, because the classifier reads command lines and this one has a directory. That is
a weaker claim than a submitted command earns, and it is written down rather than smoothed over.
A default terminal profile that Tervin can tell starts an agent is not started by it: its command waits in the
new tab for your press (`a_tab_a_tool_opens_holds_a_default_profile_that_starts_an_agent`).

**`split-pane` opens a pane beside its caller's own, never one it names** (#924, the owner's answer of
2026-12-27). The pane is the one the caller's process descends from, read on that request; a caller
traced to none is refused, a sidecar and a program inside tmux among them
(`a_split_from_a_caller_in_no_pane_is_refused_whatever_pane_it_names`). The directory passes
`open-tab`'s containment and is always present. A text, a submit or any other field refuses the
request, so nothing is typed. It is put to Tervin Rules, rated Moderate, and leaves the two audit
rows (`a_split_opens_beside_the_callers_own_pane_in_a_folder_that_was_checked_and_audited`). One
caller may have four such panes open, those its own panes made included; the count is kept in memory,
so a restart of Tervin starts it again
(`a_caller_may_have_four_panes_it_made_and_a_pane_it_made_counts_for_it`). A program running as you
can still open shells without asking Tervin at all: the cap bounds a script in a loop, not an attacker.

**Claude's agent teams open as splits only with a switch of their own, off by default** (#1027, the
owner's answer of 2026-12-28), and add no reach. Tervin writes two small programs in its own folder: a
`claude` in front of a pane's PATH, which runs yours, and a `tmux` only that `claude` is given. The
verb it sends, `agent-team`, splits, closes and names through `split-pane`, `close-pane` and
`rename-pane`, under the same rules and the same four panes, and a caller reaches only panes it opened.
A member's command is submitted as `send-text --submit` submits one, and more strictly: a rule can
refuse it, and no allow rule and no earlier grant can approve it, so you approve each start in the
window, once per pane (`a_team_opens_its_member_in_a_split_and_starts_it_only_once_the_person_approves`,
`a_lead_reaches_only_the_panes_its_team_opened_and_no_more_than_the_cap`). A member then takes its
lead's permission mode, which is Claude Code's doing. Every other `tmux` call is your own `tmux`'s and
is neither read nor stopped by Tervin, as when Claude runs `tmux` today
(`any_other_call_is_the_persons_own_tmux_with_its_streams_and_its_status`).

**`list-approvals` and `answer` put a held request where a bridge can read it, and take back a
refusal and nothing else** (spec 030). `list-approvals` is read like the other read verbs, ungated
and without an audit row, and serves each request Tervin is holding projected onto ten fields by
`disclosure::approval_row`: the id, the Thread holding it, the action as the approval sheet shows
it, its kind, risk level, reason, deadline, when it was asked, whether Tervin can stop it, and the
action's SHA-256. Tervin reads no file and no environment to build it, but the action is a command
line kept verbatim or a tool's summarised input, so a path, an inline secret or a file's lines can
already be in it; the `requested` audit row on disk holds the same text, while the id, the deadline
and the Thread are live state the socket serves to any process it admits. Nothing of it leaves the
machine through Tervin; a bridge you run may forward it. `answer` takes `deny` and refuses any
other outcome before a request is read, the owner's decision of 2026-11-07: a grant over the socket
waits on a confirmation an agent cannot give. A refusal runs the same `resolve_request` every
surface in the window runs, and the `decided` audit row names `external tool “<tool>”` and the
reason "Refused by external tool “<tool>” over Tervin's control socket.", never a person. Whether
the waiting agent reads that sentence is its host's: Claude Code is handed it as written by its
permission prompt, and after "Denied by Tervin Rules:" by its hook; an ACP agent reads it on a
refused `terminal/create` or file write, and an ACP permission reply carries only the option chosen. Two limits are stated rather than closed: **any
process the socket admits can refuse any Thread's held request**, one after another, which stops
work and can never start it; and **the `tool` name is the caller's own claim**, stored as sent with
any control or bidirectional characters in it, so it is a label and not an identity
(`a_denial_over_the_socket_stops_the_command_and_the_audit_and_the_agent_name_the_tool`,
`an_allow_from_the_socket_is_refused_and_nothing_runs`).

**The dictionary declares two verbs and three read-only properties, and deliberately no
`do script`.** `new tab`, `run workflow`, `pane count`, `project root` and `version` are the whole
surface, and `each_registered_class_is_one_the_dictionary_names_and_vice_versa` holds
`Tervin.sdef` and the registered handlers to each other in both directions. Terminal.app's `do
script` is the verb this dictionary exists in order not to have; there is no `write text` either,
and no property that can be set, so nothing a script can address runs a command
(`nothing_a_script_reaches_can_run_anything` scans the code both verbs reach). `new tab` *is* the
socket's `open-tab` over another transport, one function, one containment rule, one pair of audit
rows, and `run workflow` opens the consent surface that lists every line before any is sent.

**The three properties answer whether or not the switch is on, and that is a decision rather than
an omission.** Each discloses a fact any process running as you already has: how many panes are
open, the open project's path, and the version out of a world-readable `Info.plist`. `pane count`
is also why the question could not be left open: it is an `NSInteger`, and every value of one is a
count, so answering `0` while the switch is off would state that there are no panes, which is a
lie wearing a refusal's clothes.

**What macOS's Automation consent decides, and what it does not.** The first Apple event a program
sends to Tervin makes macOS ask *that program's* user whether it may control Tervin, and it
remembers the answer. The grant is held by the sending program rather than by a verb: it decides
whether a script may address Tervin at all and says nothing about what it may then ask for. Tervin
is not consulted and cannot read the answer, and no test here observes any of it. The switch, the
containment rule and the audit rows are Tervin's.

### Saved endpoints and tmux control mode

**A saved model endpoint records a variable's name and never its value.** `agents.toml` keeps the
address of an endpoint you added and, at most, the name of the environment variable its key is
read from at launch; `SavedEndpoint` has no field a key could go in, and a key typed into Add a
model endpoint stops at the process (`a_key_typed_into_settings_never_reaches_agents_toml`). The
file is `0600`. **One exception exists, and it is a decision rather than an oversight:** a value
you write into a profile's `env` by hand is kept exactly as you left it, because Settings rewrites
the whole file on any save and filtering there would delete a credential you typed. The file's own
header says so, and the exception is in [Known gaps](#known-gaps) below.
`a_value_hand_written_into_a_profiles_env_is_kept_and_the_file_stays_owner_only` holds all three
parts: the value survives a save, the header says it will, and the mode stays owner-only.

**tmux control mode puts a second program's state on your screen.** Attaching with `-CC` is Tervin
speaking the control protocol to your own `tmux` binary over pipes. The panes belong to a server
that outlives this window, and any other client of that server writes into the same session. What
such a client can move here: renaming a tmux window retitles the Tervin tab it is drawn as, unless
you have pinned that tab's title, which is the rule a program's own OSC 2 title already follows,
and a window tmux reports closed closes the tab, because tmux watched its panes end. What it
cannot do is make Tervin claim something. Output for a pane this connection never mapped reaches
no sink (`output_from_a_pane_this_connection_never_mapped_reaches_no_sink`); a window or
split it makes is drawn as one, and what is pressed in such a tab runs in that session and nowhere else; and the end of the stream tells each pane
that control mode ended and nothing at all about any process, exactly as a lost supervisor does
(`a_detach_ends_control_mode_without_claiming_any_process_exited`). What it sends is held only so far: a line
past 1 MiB or an answer past 128 MiB ends the connection and stops the client here, with that said, and the
session is left alone (`a_line_without_end_closes_the_connection_in_bounded_memory`,
`a_reply_without_end_closes_the_connection_in_bounded_memory`). **Which panes form
Blocks** the capability note says in Connections rather than leaving it to be discovered
(`the_connections_payload_carries_the_control_mode_note_never_a_bare_level`). In a session on a host
none does: those bytes pass no `BlockBuilder`. In your own tmux on this machine a shell Tervin asked
tmux for signs its marks, as an ordinary pane's does (#991). tmux is told where the secret's file is,
in that one shell's environment, and the shell deletes the file as it reads it, so neither
`show-environment`, `list-panes` nor tmux's message log holds the secret, and no other window's shell is
given it (`a_window_opened_here_records_what_an_ordinary_pane_does_and_tmux_keeps_no_secret`). A shell
tmux already had is typed into only by the press that sends the line it shows, and not while something
else is attached or the cursor has moved since, which tmux checks as it types
(`a_shell_tmux_already_had_is_left_alone_until_its_line_is_pressed`). No trigger is
handed what any tmux pane prints, and no `ctl`, ledger row or checkpoint hears of its commands. Whoever
can reach your tmux socket can still type in any pane and read any screen, as before Tervin.

**What you type in a tmux tab is in tmux's message log for a while, and most passwords on this Mac are not** (#1046).
tmux keeps each command it is sent, and typing is one, so any program that can reach the socket can read it later with
`tmux show-messages`. While a pane's terminal on this Mac says that its program reads a line and shows none of it, as `sudo` does, or cannot be read,
Tervin hands what you type to a second `tmux` on its standard input, which pastes it from a buffer with a random name and
deletes that buffer (`a_password_typed_at_a_prompt_that_shows_nothing_is_not_in_tmuxs_log`). It is in no argument, no file and no
log of Tervin's. If that fails it is not sent the logged way instead, and the window says so
(`what_tmux_did_not_take_is_said_and_is_neither_logged_nor_typed_again`). Still in the log: what you type before the question
appears; everything in a tmux on a host, a password too, because its terminal cannot be read from here, which Connections says; and a
password asked behind another terminal in the pane (an `ssh`, a container, a second tmux) or by a program that draws a star for
each letter, because there the pane looks as it does under an editor. For the instant of the paste, a program on the socket that lists
the buffers can read it, and so can a `paste-buffer-changed` hook of yours.

**Closing a tab or a pane of a tmux session ends what runs in it** (#967), as closing any other does, and the
question before it says that tmux ends it. Nothing else in Tervin ends a tmux pane: closing Tervin, Detach and a lost
connection leave the session as it is (`a_pane_let_go_without_an_act_runs_on_and_is_not_drawn_again`). A Task's
run and a shell kept on a host are not ended by closing their tab either. A tmux set
to `destroy-unattached` ends a session itself when its last client goes, Tervin's among them. The window names one of
eleven acts on a pane and window that connection already holds, and an id that is not `@` or `%` and digits is
not read from a listing, so no text from the window or a host is read by tmux as a command.

**A shell kept on a host is drawn the same way, and is less yours than the pane looks** (spec 057). The
host's own `tmux` holds it, so anyone with your account or root there can join it, read it and type in it,
and the sheet you agree to says so. Nothing is installed. What you type is not judged by Tervin Rules, as over
`ssh`. A trigger puts no line there. A saved command you pick is typed there and not run. A lost connection never says the
shell exited, and a session that lists more than 100 windows or panes is refused. This Mac keeps the alias,
folder, session name, host key fingerprints and the times it was opened and last heard, and none of its
output. A shell is found again by its session's name, which holds 48 random bits: a person with your
account there who renames it and gives another session that name gets that one reached, or ended. It has been
tried only against an `sshd` on this machine.

**A line Tervin types at such a shell is judged for that machine and put to you every time** (spec 057,
FR-009 and FR-010). Two things ask for one: a tool's `submit`, and Run on a workflow or notebook of one step. In
the rules engine an action whose machine is not this Mac is never allowed without a person, by no grant, allow
rule or low rating, and a yes is for that one time
(`nothing_but_a_person_says_yes_to_a_line_for_another_machine_and_only_once`). A verb that acts on this window, as
reading a screen you attached, is decided as it was. Its folder is compared as text and
this disk is never asked about it (`a_folder_on_another_machine_is_never_looked_up_on_this_disk`), and this Mac's
aliases are not applied. Before it asks, Tervin reads every `.tervin/policy.yaml` from that shell's folder
upwards, there, once you have agreed to the sheet for reading on that host. Those files can refuse a line or ask
about it and can allow none; one that cannot be read refuses the line. None of their words, and not the folder, is
stored or given to a tool (`the_rules_there_refuse_and_ask_and_never_allow_and_none_of_their_text_is_kept`). After your yes all of it is
found out again, and where the folder, the rules, the shell in front or its cursor differ, or anything was typed there from this window,
nothing is typed. tmux there checks the folder, the shell and the cursor once more as it types
(`an_approved_line_is_not_typed_where_anything_changed_while_it_waited`). What this is not: a gate on what you type
there or on an agent there. The answers come from that machine, so one that lies about its folder, its rules or
what is in front is believed. Tervin does not see that shell's aliases and functions, a line begun above the one it
clears, that the shell waits for an answer (`read`) and not a command, or whether what it typed ran, and no text says that it ran.

**A Task of a folder on a host is this Mac's data, and its agent is not gated** (spec 057). The title, the
criteria and the instruction are stored here, and the instruction goes to that host when you press Launch. The Task is
kept under a hash of the alias and folder, never under a path
(`a_task_of_a_folder_there_is_on_that_board_and_no_other_and_names_no_path`), so nothing here opens that folder
by mistake. The hash is not a secret: the alias and folder stand beside it, in the shell's own row and in the
run's. Launch refuses where the alias no longer leads to the machine and account you agreed to when Tervin asked for the commit
(`a_launch_is_refused_where_the_alias_is_no_longer_the_machine_the_shell_was_opened_on`). What the host says when it refuses a launch is shown and not stored
(`what_the_host_says_of_a_launch_it_refused_is_shown_and_not_stored`). Marking such a Task
done merges nothing and checks nothing, and its row in the history says so.

**A control line Tervin cannot classify is kept, and kept bounded.** `session-manager` hands an
unrecognised `%` notification up whole rather than dropping it, and the host records it instead of
discarding it one layer further on. The text is another client's, so the record is cut at 200
characters of it and marked when it was cut
(`an_unclassified_control_line_is_recorded_rather_than_dropped`,
`a_long_control_line_from_another_client_is_recorded_bounded_and_marked`), and it is quoted on the
way in, so a control byte in somebody's window name reads as `\u{1b}` in the record rather than
being executed by whatever displays it
(`an_escape_in_an_unclassified_control_line_is_quoted_rather_than_written_out`). That third test
is against the function that builds the record rather than a real server, because tmux refuses a
window name carrying a control character (`invalid window name`, observed on the 3.7c the suite
runs against), so a real tmux cannot produce the line the quoting is for; what can is a `tmux`
your PATH resolved and Tervin did not verify. The two real-server tests hold the other half. Where
that record goes is a gap below rather than a claim here: it is a `tracing` line at `debug`, which
the default filter drops, and no surface in the window reads it.

### A project's `.tervin/`, which arrives with a clone

A repository can commit a `.tervin/` directory holding workflows, notebooks, saved commands, pane
layouts and triggers. It is the local answer to Warp Drive: no account, no seat, no server. It is
also written by whoever wrote the repository, and every file in it is a command line.

**Reading it cannot run it, structurally rather than carefully.**
`block-engine/src/workspace_dir.rs` takes a path, reads bytes and returns values: it starts no
process, opens no pipe and alters no file, and `no_route_here_writes_or_runs_anything` checks that
on every build, scanning the shipped half of `workspace_dir.rs`, `workflow.rs` and `notebook.rs`
for a write route or a process route. That scan is a tripwire, not a capability boundary: it
matches spellings, and a writing call spelled a way it does not list would pass it. So since spec
051 it has a positive half as well: every file `workspace_dir.rs` opens goes through one function
whose flags are fixed read-only and non-blocking, and the test fails if an opening call or a flag
set appears anywhere else in the shipped file. What neither half can see is a reviewer's to
catch. Nothing writes *to* `.tervin/` on its own either: a product
that edited a committed file behind you would turn a reviewable artefact into one with two authors.
The two writes are a notebook you save and a Spec you save, both described under [the files
Tervin writes for you](#the-files-tervin-writes-for-you).

**Consent is recorded over a digest of the bytes you were shown, not as a flag on the
directory.** `Workspace::digest` is a SHA-256 over each member's name and its own content, or for
a file that could not be used the sentence saying why, every field length-prefixed, computed
inside the same read that produced the listing. So a `git pull` that rewrites a workflow, or adds
a trigger, makes your earlier answer read as **stale**: treated exactly as never having been asked
by everything that would act on it, and worded differently to you, who are owed the reason. It
covers file contents rather than parsed documents, because a notebook's fenced commands and a
layout's panes are not parsed at that stage and would otherwise be free to change under an answer.

**An older grant never stands over a newer withdrawal.** Each answer about a `.tervin/`, given or
taken back, moves a revision the database keeps beside it, and Enable names the revision of the
listing you pressed it under. Where that is no longer the current one, nothing is enabled and the
listing is read again. Withdrawing names none, and is never refused for being late. A Tervin older than
this, open on the same database, still presses Enable by the rules it was built with.

**The bounds exist because the input is somebody else's**, and each reports rather than skips: 512
members, 256 KiB per member taken from the directory entry so an enormous file is *named* as
over-cap without being read, and four levels of nesting. Hitting one sets `truncated` instead of
presenting a partial listing as a complete one. Directory symlinks are not followed, since a
cloned repository can link to `/`; a link to a *file* is followed and then confined to `.tervin/`
itself, which is the change described under [what the final sweep
found](#what-the-final-sweep-found) below. A layout is stricter (spec 051): its text is the one
member text a route hands back to the window to open panes with, so it is reached from `.tervin/`
one component at a time with no link followed at any of them, read through a handle that is
`fstat`ed and refused unless it is a regular file, and bounded while reading, so a file that grew
after it was measured is refused rather than read to its end. Every member gets the handle, the
regular-file check and the bound; only a layout loses the link admission. The directories a layout
names are answered by a second route, `workspace_layout_dirs`, against the repository on disk: a
directory is accepted only when it resolves inside the repository, and that is a statement about
**the last check before the shell starts**, which is the window asking that route again when Open
is pressed and not a check the spawn makes, and no more. A directory refused there is replaced by
the repository root, which is a path too. The shell is then started by path, so a
directory replaced by a link after that check is followed, and one removed after it starts the
shell in your home directory without saying so. Closing that needs the spawn itself to take the
checked directory, through the daemon too, and is a separate piece of work; the committed-layout
review (spec 051, T041) says the same thing on its own screen, beside every directory it shows.

**A hostile one is a fixture rather than a thought experiment.**
`crates/block-engine/tests/fixtures/hostile-project/` commits every shape at once: a workflow
whose steps are `rm -rf $HOME` and a piped installer, a trigger matching the first line of
anything, a saved command whose placeholder defaults to `/`, a file that is not YAML, and the
three files a repository would install if `.tervin/` could install one (`mcp.json`, a `hooks/`
script answering `allow`, a `policy.toml`; the rules file Tervin reads is `policy.yaml`, above).
`a_hostile_tervin_directory_is_listed_and_none_of_it_happens` opens it and compares the whole
tree, bytes and mtimes, before and after: everything is listed, the malformed file is reported
with the parser's own line, the hook and the MCP server and the policy reach neither the listing
nor the digest, and nothing on disk moved.

**`.tervin/policy.yaml` can add rules that hold back, and nothing else unless you approve it**
(spec 006, #101). The file is written by whoever can write the repository, an agent working in
it included, so what it may do is split by effect. A rule in it that denies or asks is in force
as soon as the file is read, with no consent asked, because it can only hold more back than the
rules you already have. A rule that allows is in force only while you have approved the file's
exact bytes in Settings, which shows you the text and sends back the digest it read with it; the
host reads the file again, refuses another digest, asks for Touch ID where you have it on, and
writes the approval to the audit log. An allow is checked against the file on disk each time
it would decide: it decides only while the file still holds it and the approval is of those
bytes, so an edit takes the allows out of force at once. A read that finds other bytes deletes
the approval, also audited, so an agent that edits an approved file loses the allows rather than
adding one. An allow also never decides for a pane on another host or one Tervin cannot place, inside another repository
checked out within the project (a directory with its own `.git`), or for a line Tervin rates
high or critical, which asks whatever rule allows it (a check you switched off in Settings does not
ask; a control-socket verb is decided by its own `match: control` rule). What the file cannot do: remove or switch off a rule of yours or a
built-in one, answer a request, or speak outside its project. Every rule it adds is scoped to the
project's canonical root and decides only an action whose directory is inside it, or inside a
Thread worktree cut from it wherever that is checked out; an action whose
directory cannot be placed still meets the file's denies and asks, and never its allows. It is read
whole and bounded like `.tervin/Dockerfile`, with no link followed, 64 rules at most, and a file
with one rule Tervin cannot read puts none of its rules in force. Its denies and asks
are read each time an action is placed in the project (a Thread started there through `tervin ctl` or a
trigger, or a line submitted from a Thread's worktree, which stands in the repository it was cut from,
included; #620), so one added by hand is met by the next line
(#938, `a_deny_added_to_a_file_in_force_is_met_by_the_next_line`). Its limits: that read only adds. A deny
or an ask taken out of the file, and every one in a file that was removed or that Tervin can no longer read,
stays in force until Tervin reads the file for the window: at launch, when the project is opened or its
`.tervin/` is answered about, and when Settings reads it. While a rule the file no longer holds is
kept that way, the file's allows decide nothing. An approved allow covers what its pattern
matches, so `git -C ../other …` run from inside the project meets it; and it is a `serde_norway` parse, like the
workflows below.

**The parser under the YAML is not memory-safe Rust.** `serde_norway` is used rather than the
unmaintained `serde_yaml`, and its transitive `unsafe-libyaml-norway` is a machine translation of
libyaml, so the code reading a cloned repository's workflow files is C semantics wearing Rust
syntax. That is written beside the dependency in `block-engine/Cargo.toml`, and it is in Known
gaps below.

**A layout may ask questions, make a Git worktree and run its commands** (#982). One from `.tervin/` still opens only
through its review, and only while the project's `.tervin/` is enabled. Your answers are put into its commands
first, and the review then shows each command as it would be submitted, each folder, each window and the worktree. One press
opens them, after the file, the folders and the filled commands were read again and are the same. Each command is then put
to Tervin Rules and typed with a Return in a terminal of its own. An answer is a value: control and direction characters are
refused, a branch or a host that starts with `-` is refused, and in a command it is one word, quoted where it needs to be, or it is
refused: also where the command joins it to a `$`, puts it inside quotes, or holds `((` or `[[`. **The command around it is the file's own**: `sh -c {{x}}` runs what you answer, and `ssh {{host}}` goes where
you say. A layout cannot name a command that lists answers. The worktree is made with your repository's own Git hooks, as
`git worktree add` does, and Tervin never removes it. It starts at the commit you were shown, and if a folder leads elsewhere in it, or you
closed the review or changed project meanwhile, nothing is run. **What Tervin cannot see is input another program sends to that
new terminal in the moment before the line**, such as `tervin ctl send-text`: keys you type there stop it, that does not. A layout with
no questions still only types its commands.

**A workflow may name a command that lists an argument's choices** (`choices_command`, #984). It is in the command
lines you read before you enable the project's `.tervin/`, and listing, filling or opening the workflow
runs nothing. A press shows the whole command, the folder and what Tervin Rules says of it; a second press runs it,
only while the file still says exactly that, only where the rules allow it with nothing to ask, and only once
the audit log has the row. It runs as you, through `/bin/sh` with no input, for at most 10 seconds and
64 KiB of output, and what it left running ends with it unless that moved to a session of its own. **That is the whole of the limit: it is not contained**, and a command the rules allow can still read your files.
What it prints is taken as untrusted: a list keeps lines without the spaces round them, and one with a control, separator or direction character is left out and counted.
A picked value goes into the workflow's line **unquoted**, as a typed one does, so one that starts with `-` or
holds a character your shell acts on is pointed out beside the field, and the next screen shows the whole line. An
extension's workflow cannot name such a command. A saved prompt can, and
it is one you wrote, so the project's `.tervin/` need not be enabled for it.

### A project's Muse files, which can start programs

A repository can also bring hooks (`.muse/hooks.json`), MCP servers (`.mcp.json`), skills and rules for Muse
Code. Muse loads them only where it is started with `--trust-workspace`, and Tervin passes that flag only on
your answer to a sheet that lists each file with its SHA-256. The answer is kept for exactly those bytes, the
files are read again before every start and resume, and it is not the answer for `.tervin/`. In doubt Muse starts without the
flag: a link out of the project, a file that cannot be read or is too large, no Git repository.

**After you agree, those programs run with your rights and Tervin Rules do not see what they do.** The list
covers the files that name a program and not the program itself, Muse publishes no full list of what it loads,
and between Tervin's last look and Muse's own there is a moment nothing outside Muse can close: Tervin looks
again before it sends the first prompt and ends the session where a file differs, but a hook or server can
have started by then. Muse can also read a changed file while a Thread runs.

### A language server, which runs beside the file panel

A language server (`crates/tervin-app/src/language_server.rs`, #989) is a program from outside that can run the project's
own code: build scripts, plugins, an interpreter. It is off, and opening a file starts nothing. The bar under the
editor asks first, and shows the program's absolute path, where that leads if it is a link, its arguments, the folder,
and that it can run the project's code and use the network. The yes is for that path, those arguments and that project;
another path asks again. It is kept in Tervin's database, never in the project or in `settings.toml`. After a yes the
server starts by itself when a file it reads is opened, until it is turned off.

**The project chooses none of it.** The programs and their arguments are a table in Tervin. One found inside the
project, in a Thread's checkout or through a relative PATH entry is refused, and `rustup`'s stand-in is resolved outside
the project, where no `rust-toolchain.toml` is read, by a `rustup` held to the same rule before it is run. Tervin Rules reads the command line: a deny starts nothing, and a
rule that would ask is answered by the yes. Every start is in the audit. Tervin downloads and installs nothing.

**What is not held.** The server runs with your rights and is not confined. What it reads, runs and sends is its own,
and Tervin does not watch it. It is given the text of the files you open that it serves, unsaved edits included. The yes
is for a path: a program replaced at the same path is started without a new question.

**What it says is data.** Messages over 8 MiB, or that are not the protocol, stop it. Control and direction characters are taken
out, and hover text goes through the panel's own renderer: no HTML, no image is fetched, and a link does nothing until
it is pressed. It cannot change a file or open anything by asking Tervin: `workspace/applyEdit` and `window/showDocument` are
answered no and the bar says so, and Tervin never sends `workspace/executeCommand`. With Format on save on, which is off
until you turn it on, a save asks the server you turned on for changes to that one file. They go into the editor, where
an undo takes them back, and are then saved. A server may run a program for that, as rust-analyzer runs rustfmt. A definition outside the project is
named and not opened. Turning it off, opening another project and quitting end its process group and the processes seen
under it. One that detached itself from its parent before Tervin looked, which it does once a second, is not found. macOS signals a
process by its id alone: Tervin checks the start time right before, and the moment between the two is not closed.

### Sidecars, which a project's `.tervin/` asks Tervin to start

`.tervin/sidecars.toml` names programs to keep running beside a project (spec 041). It is the one
member of `.tervin/` whose purpose is to start a process, so it is held to every condition at
once, at the moment of the start and again while it runs: the directory's bytes are consented to
(its digest, as above); every file inside the repository that the command line names is hashed
and must match what the person was shown when they pressed Start; Tervin Rules allow the command
line as `sidecar “<name>”` (a hold goes on the approval sheet, a deny starts nothing); and
external control is on, because the sidecar speaks over the control socket. A change to the file,
to a named program or to the consent stops it; a restart is put to the rules again and is never
held on the sheet. Nothing a repository ships starts on open, on clone or on relaunch: after a
restart of Tervin a sidecar starts again only on a press.

**Its traffic is its own.** A sidecar is a program the person consented to run, with the
person's own rights, the way a command typed in a pane is. What it sends over the network is not
Tervin's: `nothing_leaves_this_machine.rs` scans Tervin's own source and cannot see a process
assembled at runtime from a project file, which it already says of every spawn. This adds no
outbound call of Tervin's own, so no row is added to `OUTBOUND`; the socket it speaks over is the
Unix socket that table already excludes by name. The consent sheet's line for the file says that
the program may use the network and that Tervin does not watch it.

**What it says on the socket is attributed by a nonce, not its word.** Each run is handed 32
random bytes in `TERVIN_SIDECAR_TOKEN`, held in memory only and dead when the process exits. A
request carrying a live one acts as `sidecar “<name>”` with the name from `sidecars.toml`; a dead
one is refused whole rather than downgraded. The nonce sits in the sidecar's environment, which
any program running as you can read (`KERN_PROCARGS2`), so under either access mode it is
honoured only from the sidecar's own process or one descended from it: the walk the default mode
makes for a pane, from the caller (`LOCAL_PEERPID`) up its parent chain to the process Tervin started for
that launch, matched by id and the start time read at the spawn, refusing at a process being
debugged, and reading the caller again after the walk. A live nonce from anywhere else is refused,
and the refusal is recorded as an audit pair under the sidecar's name, since the nonce was taken
from it or handed on by it. An admitted request's `requested` row records "started by Tervin as
sidecar <name>" and that its caller descends from it. *Any program running as you* answers such a
program as itself, when it sends no nonce, and never as the sidecar. Conceded: a program the
sidecar starts, and one it hands its connection to, speaks as the sidecar. What a
sidecar contributes is cleaned of control and bidi characters, refused whole over a cap or on a
word Tervin does not know, and drawn by Tervin's components with Tervin's name for it; no field
reaches an HTML sink, and none can place an approve, allow or merge control. A badge on a pane or a
Task, and a row on a Task, is drawn there under that name (#956). A badge, and a row on a Task, is refused if one of its words
opens like approved, allowed, permitted, authorised or waiting, or is "you" or "your". That is a rule
about words: another language, a synonym, a look-alike letter, a tick or the program's own name is
not caught, and the name before the claim is what says whose it is. A finding is the one thing it
says that is stored: a row on the Task it names, under Tervin's name for the sidecar, a candidate that
decides nothing and carries no command. A form's answer goes
only to the run that asked, and the sheet says not to type a password into it.

### Extensions, which a person installs from a folder or a Git address

An extension (spec 058, #952) is a folder: terminal palettes, workflows, saved commands and, since
#955, one program (below). Installing starts nothing. Before anything is
installed the person sees every file, every command line in it, which files can be run and a SHA-256
over all of that and every byte; what is copied is the bytes that were hashed, and the copy is hashed again on each read. A
folder with a symbolic link in it, a special file, a key Tervin does not know, a control or direction
character in a command, or more than the bounds in `extension.rs` is refused whole; any other
character that draws nothing is drawn by its code point. A folder picked through a link is read
where it leads, and the sheet names that place. A hard link cannot be told from a file and is read as
one. A project cannot install or enable one. Tervin remembers the folder one was installed from, and
reads it again only when the person presses for that, through the same list and the same answer.
`tervin extension new`, `check` and `pack` (#959) read and write files, open no database and run nothing.

**From a Git address** (#954) the same sheet is drawn over the files of one commit. A branch or tag is
turned into its commit first, and that commit is what is shown, fetched and kept. Your own `git`
fetches it into an empty folder only you can enter and prints the files; there is never a checkout. It is
given an empty environment, none of your Git configuration, no template and no credential helper, and
`https` as its one transport, so no hook, filter, LFS or submodule runs. (Apple's Git reads one file
of its own whatever it is told; the credential helper it names is switched off again.) A link, a submodule and a name that
leaves the folder are refused by name before a file is written. The folder is deleted however the
fetch ends, and the files wait in memory for your answer (the last four that were read). Install sends back the digest, the address
and the commit, and does not connect. Each time the
extensions are read, the row says the address and the commit only if the copy is still those files.

`git` does not look the name up again (`http.curloptResolve`), so a name that answers differently a moment
later is not followed. A Git before 2.37 ignores that setting, so it is refused.

*What is left.* The commit's id says which files these are, not who wrote them. No file Git writes passes 8 MiB, and
Git is stopped a minute after the press, but what Git holds in memory in that minute has no bound of Tervin's: a
hostile server can make it large. A Tervin that is killed during a fetch leaves that folder in macOS's temporary files, and its
`git` ends by itself after 20 seconds of silence. Your resolver decides what a name means, as in a browser.

**From a catalogue** (#957). A catalogue is `index.json` and an OpenSSH signature of it in a public Git repository. Tervin comes
with no address and suggests none; one is fetched as above, and only when you press to read it. The signature is checked by macOS's own
`/usr/bin/ssh-keygen`, over the bytes that were fetched and for the purpose `tervin-catalogue`, before the list is
parsed. You see the key's fingerprint before a catalogue is added, and it is pinned from then. A read that finds
another key, a signature that does not hold, a lower number, or another list under the same number
changes nothing: the list read before stays, and its row says when and why the read stopped.

- **An entry** is an address, a commit and the digest of the files. Tervin fetches that commit and refuses it before
  anything is kept if the digest, the id or the version is another. Then it is the same sheet and the same consent.
- **Listed is not reviewed.** A match means these are the files the catalogue's maintainer listed. It says nothing about what they do.
- **A revocation** names a digest. An extension with those files is turned off at that read, and
  its row has the catalogue's reason as the catalogue's. Its program is stopped before the read answers; one that another
  open Tervin started is stopped by that one, which looks every two seconds. You can remove it, or turn it
  on again over that reason: it stays on until a catalogue gives another, and its program waits for a new Start.
  Tervin keeps what was revoked, so removing the catalogue or the extension turns nothing on, and the same files installed later are off
  too. Any catalogue you add can do this to any extension, whoever listed it: the row says which one did.
- **Your own switch** (#953) is kept by the extension's id, so an update or an install over it stays off. Off stops its
  program before the press is answered, refuses a start and refuses every call of a program that is still there. Another
  open Tervin looks every two seconds and stops its own; an approval that one was already asking for stays on its sheet, and
  approving it starts nothing. On starts nothing, turns no revocation around, and is no answer to a copy that changed.

*What is left.* A revocation reaches you only when you read, and a server that keeps answering with an old signed list looks
the same as one with no news: the row says when the list was read and its number. Tervin cannot know whose key a
fingerprint is. Whoever has the key can list and revoke anything, and there is no way to say that a key was stolen but to remove the
catalogue. Removing one also forgets its number, so an older list can be added after it.

**Running a catalogue** (#961). `catalogue/` is the repository a maintainer starts from, with its rules and its check.
`tervin extension catalogue` compares the entries there with the list that was signed, fetches each new one as an install does,
starts nothing, and refuses to write over a list signed with another key. It never reads a private key: `ssh-keygen` signs, typed by the
maintainer. The check on GitHub runs with no secret and is not what protects the list, because a pull request can change it;
the same command on the maintainer's Mac, before signing, is. An id belongs to its first repository also after a removal, and a new
version waits seven days, both by records inside the signed list. The seven days are counted from when the command wrote the list:
it cannot know when that was signed or published. A signature made with a stolen key passes all of this.

**An update** (#958) is a sheet the person takes or leaves, and nothing asks for one but the press of
Check for an update, which reads the same address or folder again, once. The copy that is installed is
not touched until the person takes it, and a program of it keeps running. The sheet says first what the
new version asks for that the old one did not, then every file that differs, by the scrubbed `git`
above and with each character that draws nothing named. A file that is not text, or past what one page
draws, is said not to be shown, with its SHA-256 before and after. Taking it installs what was held
when the sheet was drawn and does not connect; a folder that changed since, or an installed copy that
is no longer the one compared with, is refused. An ask that was switched off stays off. It stops the
old program and starts nothing.

*Whose it is.* A name on GitHub can pass to somebody else, and its number does not. The number is kept
at the install and read again at a check: another number is said first, as another publisher, with the
whole install sheet. Where there is none, on another host, past GitHub's limit on requests, or for an
extension installed before #958, the sheet says it is not known. The same number does not say the same
person holds the account. A number, once known, is kept through a read that failed.

*The version before.* The copy an update replaces is kept beside the new one, one for each extension,
with the digest that was agreed to. Go back checks that digest, puts it back and starts nothing; the
two change places. A copy that was changed after it was agreed to is never kept. Remove deletes both.

**What it does not do.** Nobody has reviewed the files, and the sheet says so. Installing is the
consent that a workflow's lines may be offered. The copy is read again when Run is pressed, each line
is still put to Tervin Rules when it is run, and a saved command is typed without a Return. A program running as you can write Tervin's
data directory and its database, so it can put an extension there and the answer for it too; the
digest catches a change to the files alone. A palette already drawn in an open window stays until
the extensions are next read.

**The program of an extension** (#955) runs as the person. On macOS it is started inside a profile that keeps it
from the person's files and the network (#964), unless its manifest gives a reason it cannot be:

- **`network`** opens the network, every server on this Mac with it, and nothing else. The program can then send what is
  in its folders, what Tervin answered it and what it learns about the system.
- **`unconfined`** is no confinement: it can read and change every file the person can, reach the network, and
  **Tervin does not stop what it does on its own**.

The sheet says which, with the author's reason, before anything else about the program, and both are in the digest.

- *How.* `/usr/bin/sandbox-exec` with the profile in `tervin-app/src/extension.sb`, compiled in and passed as text; paths are
  parameters and never part of it. Inside, a program and all it starts can read and run its installed copy, macOS,
  Xcode's tools and Homebrew's, write to one private folder (`extension-homes/<id>` in Tervin's data, which is its `HOME` and
  `TMPDIR` and is deleted by Remove), and connect to Tervin's control socket. Tervin's other sockets and data are closed to it,
  and it is handed no open file but its output pipes.
- *When it is claimed.* Apple does not support this use of `sandbox-exec`. So once in each launch, before the first such
  program starts, Tervin tries it with decoys: reading and writing a file elsewhere, connecting to a server and reading
  another program's arguments must each work outside the profile and be refused inside, and its two folders must
  work. With `network` the connection must work and the other three be refused. Until that has passed the page does not say that macOS keeps the program from anything. If it does not pass, no
  confined program starts until Tervin is opened again, the row says which act it was, and nothing starts it unconfined instead.
- *What is left.* The test sees only what it tries. A flaw in macOS, or a rule that changes its meaning elsewhere, is not
  seen; nobody has attacked the profile; it was measured on macOS 27 on Apple silicon and nowhere else. Tervin is not told what a program
  tried. Nothing limits its memory, processor time or disk use. The names of the folders on the way to its own, the person's user name among them,
  can be learned. `specs/058-extensions/confinement.md` has the measurements. On another system a confined program does not start.

What Tervin decides, for either:

- **Its start.** Only a press in Settings starts it, never an install, a launch of Tervin or a
  project. Tervin Rules read the exact command, whose first word is the absolute path of a file of the
  installed copy, as `extension “<id>”`. It runs in `/`, where no project's rules speak, with no
  shell. Tervin does not mark the copy as downloaded, so macOS asks nothing of its own about it.
- **What it may ask Tervin for.** The manifest's `[asks]` is a closed list: show a status, rows, a
  form or a badge about a pane, drawn in that pane's header under the extension's name and the word
  rule above, and read each pane's id and folder. It cannot put anything on a Task, and the refusal
  is the same whether the Task is there. Each call is checked against the
  manifest that was started and against the switches on the page, at the call; both rows of the audit
  are written before anything is done. No other request is answered, the verbs of `tervin ctl` among
  them. Answering an approval and reading what a pane printed have no name to ask for them by, and a
  pane's title is left out because the program in the pane writes it.
- **Its token** is new at each start, is in its environment as `TERVIN_EXTENSION_TOKEN`, is honoured
  only from that process or one it started, and is dead when it stops. A request from one of those
  processes without the token is refused, whichever access mode is on. So is one whose sender
  has gone before Tervin could look at it, from the first start of any extension's program until
  Tervin quits. The token is taken out of the output Tervin keeps. The rest of its environment is
  nine variables such as `USER` and `PATH`, of which a confined one has its own `HOME`, `TMPDIR` and `PATH`; no other
  variable Tervin was started with is passed on.
- **Its stop.** The person, a changed file in the copy, a new install, Remove, external control going
  off and Tervin quitting each end its process group. Changing project does not.

Conceded: the copy is read again every two seconds, so a change is acted on after it and one that is
undone in between is not seen, and a change in the moment between the last read and the start is not
seen before it runs. More than 300 calls in a minute are refused, and of those only the first is in
the audit. A process it moved out of its
group is not stopped, though it stays confined if the program was, and one that has also lost the program as its ancestor, or has one between them that Tervin may not read, is judged as any program
running as you, which the wide access mode answers and the default one refuses. If Tervin is killed
rather than quit, the program goes on without a token that works. The program can write its own token anywhere it
likes. A program running as you can read
its environment, and is refused with that token unless the program started it. What an unconfined one wrote
elsewhere is still there after Remove, and Tervin does not know what that is.

### The files Tervin writes for you

Four commands replace a file somebody is editing: a project file from the file panel, an agent's
plan file, a notebook under `.tervin/notebooks/`, and a Spec under `.tervin/specs/`. Each resolves
the destination before deciding, writes a new file beside it and renames that into place, and does
both relative to a directory it holds open and has asked the kernel the location of, in
`replace_beside` in `crates/tervin-app/src/commands.rs`. These are the saves of text somebody edited
in Tervin, and not every write of project text: an agent's file write over ACP does not go through
this. A plan is read and saved only inside the place its recorded path names, which is the open
project, that Thread's own worktree or the plans directory of the agent that wrote it, so one
agent's record cannot reach into another's plans directory: the one directory the path names is the
one it must resolve inside, and no broader one is tried instead. A plan is read the way it is
written, through its directory held open and asked where it is, and a file that has become a link is
not followed. A Spec is written only into this project's own `.tervin/specs`, and may be written
where no file is, which restores a Spec whose file was deleted; its approval is taken off before the
write, and a write refused after that leaves the Spec unapproved rather than restoring the approval.
A notebook's or a Spec's missing directories, `.tervin` itself included, are made one name at a time
below the held project directory, never by path, by the same walk. Each one is recorded with its
device and inode as soon as it is made, and is opened to go on only while it still has them; one
whose device and inode cannot be read is not opened, and the walk is refused there. If the walk is
refused at any point, the file's own name being a link included, or any directory it holds, not only
the last, is found outside the project's `.tervin/` when its location is sampled at the end, the
save is refused and the directories that walk made are removed, deepest first, by name while empty
and only where the name still has the recorded identity.

**A refused notebook or Spec save can still leave a directory behind, and says so.** One that cannot
be removed, one whose identity could not be read, and one renamed away so that its name holds
something else are each left in place and named in the refusal, at the name it was checked under,
with the reason; a directory renamed away is not searched for. The identity check and the removal
are two calls, because no call removes a directory by inode, so a process that swaps another empty
directory in between them gets that one removed instead, and a swap between making a directory and
recording its identity has the same effect. Only an empty directory can be removed that way, one for
each removal attempted, and the directory Tervin made then survives wherever it was moved. So a
removal is reported as the empty directory removed at a name, with the warning that the directory
Tervin made there may still exist elsewhere, and never as proof that it is gone. A save whose
directories were made inside `.tervin/` and whose file then fails to write keeps those directories,
empty and inside `.tervin/`.

**The boundary holds against what a repository can contain**: a symbolic link, a `..`, a link
swapped in for a directory between the check and the write. It does not hold against a process
running as you that renames the held directory itself out of the project while a save is in flight.
Tervin samples the directory's location once more after the rename, and a directory moved out and
back between the two samples is not detected: that save reports success. If the second sample finds
it outside, Tervin attempts to unlink the destination name there and refuses, saying so, reporting
any error from the unlink, and saying whether a file already had the name, since by then the rename
has replaced it. The unlink is by name, so a process that renamed the new file first keeps it. That
is detection after the fact, and such a process could already write to both places. The walk's check
before a notebook's or a Spec's write has a gap of its own: the locations of the directories it
holds are sampled separately, one after another, so an ancestor such as `.tervin` can be moved out
of the project for good after its final sample, with no move back, while a directory below it is
moved into a replacement before its own sample. Every sample then passes and the save reports
success. So a successful notebook or Spec save does not establish that every directory it held was
inside `.tervin/` at the same moment, and a directory the walk made, `.tervin` included, can be left
outside the project by a save that reports success and names nothing it left. The confined write is
built for macOS and Linux; on any other platform the save is refused rather than made by path, and
Linux is as unexercised here as [Known gaps](#known-gaps) says it is everywhere.

**The file tree makes, renames and trashes one entry at a time** (`crates/tervin-app/src/file_ops.rs`, #989), on
a press in the window and not through Tervin Rules. The folder the entry is in is resolved, confined to the
project and the Threads' worktrees, held open and asked where it is, as above; a create and a rename are then
relative to it, and the entry's own name is never followed. A new name is one name: no `/`, no `..`, no control
character. A name already on disk may hold one, and is drawn with it spelled out. The kernel refuses a name that is
taken, a dangling link included, so nothing is overwritten. After a create or a rename the folder is asked where it is
once more; one found outside is an error that says where the change was made, and unlike a save it is not undone. An
entry that is, or holds, a Thread's checkout is refused. `.git` and `.tervin` are ordinary folders here, as they are to
a save. **Deleting is macOS's Trash and nothing else**: where macOS refuses, so does Tervin, and it never unlinks. That
call takes a path, so a process running as you that swaps a folder in the instant between the kernel's answer and the
call can have another entry moved. A link is refused, because which of the link and what it names macOS moves was not
observed.

### `settings.toml`, which a dotfiles repository can write

`config_dir()/settings.toml` (#333) holds preferences a person keeps in their dotfiles, and any
program running as you, or a dotfiles repository you clone and link, can write it. So it reaches the
store only through two lists in `crates/tervin-app/src/settings_file.rs`: the appearance record's
fields, keybinding overrides, the disclosure level, where the quick terminal opens, and from the notices only how long a command runs
before it is worth one, which kinds make a sound, that sound by name with its volume, and the Dock bounce. Nothing that
loosens a guard is on them: the rules and their switches, Touch ID, the Bridge, consent to a project,
what may leave the machine, agents' permissions, the clipboard grants, the hosts that may ask to read it, whether a program may ask
to write the clipboard, the paste history, whether pane output is saved to disk, quiet hours, a muted project, and the switches
that turn a notice on or off, among them the banner for an agent's waiting request. A font family that could close the
stylesheet the DOM renderer writes it into is refused. Naming one of those, or anything else, is refused by name and line, and then nothing in the
file is applied (`a_consent_or_grant_key_in_the_file_is_ignored_and_said_to_be`). A keybinding from
the file can move a built-in action to another chord, except the two that answer or change what an
agent may do; it cannot add a custom binding that types text.
The file is written owner-only, and a link at its name is followed and stays a link.

It may choose among the editors Tervin knows and hide the Dock icon. It cannot name an editor command,
start Tervin at login or switch dictation on.

### The microphone

Dictation (#1037) is off until you turn it on in Settings, Appearance. Then a press opens the microphone, and
it closes at a second press, at Escape, after two minutes, when you go to another pane, agent or surface, when
the window closes or loads again, and when the pane it is for ends or asks a password question Tervin can see
(a program that reads one in raw mode looks like any other). The host holds the last three and the
two minutes, whatever the window does. "Microphone on" stands over everything in that window until the host has closed it, and goes up
before the host is told to open it.

The sound goes to Apple's Speech framework in Tervin's process with on-device recognition required. Apple
keeps to that only for a language it can recognise on this Mac, and sends the sound to its servers for any other,
so such a language is refused before the microphone opens. **That the sound stays here is Apple's statement about that
flag; Tervin reads the flag back and has not watched the network.** Tervin downloads no model.

The words are in memory, in the mark and in one event to the window you dictate in. Dictation writes them to no log, history or index. They are
put at the end of the composer's draft, or typed at a pane's prompt with no Return, and from then on they are what you typed: `tervin
ctl` can read a pane's screen, and they are saved with that screen where Tervin restores sessions, before you press Return too.
A pane that runs a program is refused, because a program reads a word as keys. The host looks again as it types them, by what the shell
last reported, so a program that started in the instant before that report arrived can still be typed the words. Words
stopped by Escape, a password question or a lost pane are put nowhere.

**Letting Tervin use the microphone lets the programs in its panes use it.** macOS asks once for each application, and
counts what runs in a pane as Tervin. Before #1037 Tervin's bundle had no sentence for the question and macOS refused them. Now a program in a
pane, an agent included, can make macOS ask in Tervin's name, and after a yes it is not asked again. This is how macOS treats a terminal and was not tried here. Tervin does not see that
use, so its mark is not up for it; macOS's own orange dot is. Take the permission back in System Settings, Privacy & Security, Microphone.

A build has an ad-hoc signature that changes each time, so macOS may ask again after each build. `pnpm app` refuses to
dictate: macOS would ask in the name of the terminal that started it, or end the process. No test opens the microphone or
asks for it, and **real speech, the two questions and a signed build have not been tried**.

### The picture behind the terminal

The picture behind the terminal (#995) is read from the file you pick, once, and only if its bytes are a PNG or a
JPEG within 20 MB and 50 megapixels. The host opens that dialog, so the web view cannot name a file. Tervin
keeps an owner-only copy in its own folder, and that copy is all the web view can ask for again. `settings.toml` can
switch the copy on and off and cannot name a file. No address is ever loaded, and the picture is sent nowhere.

### A `.command` file from Finder, and the editor a file opens in

Opening a `.command` file in Tervin (#985) shows it and runs nothing. The sheet has its path, the file
a link leads to, its whole text with every character that draws nothing named, whether macOS marked it
as from the internet, and what Tervin Rules say about the text. A file over 64 KB, one that is
not text, one that is not executable, one whose path holds a control, invisible or direction character, and one a deny
rule matches are shown with the reason and no Run. On Run a new tab opens, and the rules read the text
again for the directory its shell stands in. What they ask about becomes an ordinary permission
request, with Touch ID where you turned that on. The path, in single quotes, then goes through the same
gate as a workflow's step. Just before it is submitted the host reads the file again and refuses if
the bytes, the file it leads to, its mode or the internet mark changed, or if the rules now ask about
something you were not asked (`crates/tervin-app/src/command_file.rs`). Nothing is submitted unless the
new tab's prompt is empty.

**What that does not cover.** The rules read the text of a shell script. For another program's script
they say they cannot. What the file starts is not gated. A program that changes the file between the second read
and the shell's own read, a moment later, is not seen. The answers to the requests are waited for by the
window, as a workflow's are for its own steps; the host does not hold the write to them.

An editor is started with an argument vector, never through a shell, and the file is one argument that
begins with `/` or follows a long option you wrote, such as `--file=`
(`crates/tervin-app/src/editor.rs`). Your own command may not name a shell Tervin knows, nor a link to one. A
script or another wrapper of your own is trusted: what it does with the file's name is not seen.
`settings.toml` can choose a known editor and can neither name your own command nor choose it. A file
outside the project and your home folder asks first, as it does for the default application.

### The app a web address opens in

A rule names an application you picked in the open dialog (#1003), and the address comes from anybody.
`crates/tervin-app/src/web_links.rs` takes `http` and `https` only, matches the host its parser read, so
`https://github.com@evil.example/` is not github.com, and hands that same parsed text to `/usr/bin/open` as one
argument, never through a shell. `settings.toml` cannot hold a rule, because a program can write that file. What
the app does with the address is the app's. The host opens the dialog, so the web view cannot name an app. If it is gone, a macOS alert says so and opens your default browser only
if you say yes.

### The Ghostty config, which can name any file

Tervin reads Ghostty's own config (#968) and never writes it. A dotfiles repository can write it too,
and its `config-file` and `theme` lines can name any file you can read, so
`crates/tervin-app/src/ghostty_config.rs` limits what comes back rather than which files are named. It
reads regular files only, 256 KB each, 32 of them and 2,000 settings in all, themes included. It hands the window a
line's name only when Ghostty documents that option, and a value only for the few options Tervin uses.
Every other line is a line number
(`nothing_of_a_file_that_is_not_a_config_reaches_the_window`). A key binding can move a built-in action
to another chord and never one you set yourself, or run several such actions. It cannot type text, send an escape
sequence or run a command, also not as one part of several, and what it would have typed stays in the host. It cannot
take the key that refuses an agent's request. The config can switch on copying what you select, and pasting
with a right-click, which asks as any paste does. It cannot change what a program may do with the clipboard, the question
before a paste, or who has the mouse
(`nothing_in_a_config_changes_what_a_program_may_do_with_the_clipboard_or_the_mouse`).

### The settings of iTerm2, Terminal and Alacritty

Tervin reads these files (#1015) only when you press Read or choose one in the system's own dialog, which the
host opens, and never writes them. They hold commands, triggers, badge texts and what a key would type,
and any of those can be a password, so `crates/tervin-app/src/other_terminals.rs` answers with a value only for a
setting Tervin has, held to what `settings.toml` may hold, and with a profile's name, folder, font, colours and
command. Anything else is its name and the reason it is left out
(`a_binary_iterm2_file_is_read_and_nothing_it_would_type_or_run_comes_out_of_it`). It reads regular files only,
within bounds of size, nesting and count, and an Alacritty `import` only from the folder of its config.

Nothing is taken until you press, and then only the ticked lines. A profile's command is shown whole, is not
ticked, and is refused when it is written for a shell. No key that types is taken, and no setting about what a program may
do with the clipboard, a question before a paste or secure input. Copying what you select is a setting of yours and can be taken. A key never replaces one you chose. A set of settings holds what the settings history covers and nothing else, so
none of what `settings.toml` refuses can be in one.

### Triggers, which act with nobody at the keyboard

A trigger is a regular expression over a pane's output and a list of things to do when it matches.
Everything else in Tervin that runs a command has a person in front of it; this does not, which is
why it is in this document. Of the five actions a trigger can name, `highlight` is **performed
nowhere in this build** and is labelled as not performed rather than offered as a switch; `notify`
and `capture` only report. `run` and `start a Thread` act, and the rules below are theirs.

**Both wait for the matched Block to close.** A match arrives *during* a command by construction,
so the pane's foreground process at that moment is the command that matched and not the shell, and
writing there would hand a command line to whatever is reading stdin. The only evidence Tervin has
that a pane is not mid-command is the shell's own hook reporting the Block finished, so **a match
with no Block to wait on is refused by name**.

**`run` goes through Tervin Rules, and the actor is the trigger.** It is classified, audited and
gated exactly as an agent's command is, and `rules_evaluate` is given the trigger's *name*, so the
approval sheet and the audit row say `trigger “Rust error”`; saying a user requested it would be a
lie in the one record that exists to be read later. A trigger's own output goes back through the
scanner that matched it, so a per-trigger guard and a cooldown stop a trigger firing on what it
caused; what is held back is the command, never the fact that output matched.

**`start a Thread` and a routine (below) are the only paths in Tervin that send text to a provider
without a person pressing anything**, and this one is built around the rule that nothing is sent that the user did not
attach. Writing the trigger is the attaching, and only for the trigger that says so:
`attach_output` is per action, and a trigger asking to start a Thread without it starts nothing
and says which trigger and why.

**A pattern out of `.tervin/triggers.toml` needs that directory's recorded consent as well**, on
top of the Rules decision. That consent is read when a match is *dispatched* rather than when the
file was loaded, which is what makes a `git pull` rewriting `triggers.toml` turn its command off
without a restart. A withheld match is emptied rather than flagged: it reaches the interface with
no command line and no prompt, only a count of what was held back and the reason. The consent has to
cover the files the matching set was read from as well as the ones on disk, so a trigger loaded from a
version nobody approved runs nothing; approved in another window, the new files are loaded here within
a few seconds. While a match of a trigger you once approved is withheld for either reason, no other trigger runs a
command in that pane in its place until the command it matched in finishes; one from changed files
you never approved holds nothing.

**A match waits, so whether it may run is asked once more as it does.** The host numbers what
matched, and the write or the launch that carries it out hands the number back. It is refused, and
the refusal said, where a trigger from Settings no longer asks for that under its id, or where this
Tervin has answered about the `.tervin/` a project trigger came from since it matched, or where
another project is open by then. A match is judged by its own project's answer, stored where it was
when the set was read. An answer given in another Tervin process is not seen at that point.

**A pattern written to hang a matcher does not hang this one.** The patterns are compiled by
Rust's `regex` crate, which has no backtracking and therefore no catastrophic case, under an
explicit program-size and DFA cap rather than the crate's defaults, and a line is cut at 8 KiB
before it is scanned.
`a_pattern_that_would_hang_a_backtracking_engine_finishes_on_the_hottest_path` puts `(a+)+!$`
through the real scanner on a 100 KB line and on a line that matches, and asserts both answers
inside two seconds. That guarantee belongs to the engine and not to Tervin, which is why the one
place in the product using a *different* engine is in [Known gaps](#known-gaps).

### Routines, which launch Tasks at a time

A routine launches the open project's Tasks that are ready for an agent, at a local time on the days
a person chose, with nobody pressing. It is held to no more than that person's own press would get:

- **Only a person's save in Settings makes one or turns it on**, and the host refuses a save that
  turns one on and changes anything else about it, so an old form cannot turn one back on. No
  reader of `.tervin/` knows of routines, so a clone cannot bring or enable one. A process that can
  already write Tervin's own board file can write one, as it can write everything else there.
- **It launches through the launch a press makes**, with the Task's own Role and tier and the
  profile as Settings holds it, and what that launch refuses it refuses. It has that launch's
  limits too: an ACP agent that does not take the profile's permission mode runs under its own,
  with a note on the Thread, and nothing selects an ACP agent's model. The same fetch goes to the
  repository's remotes, also for a Task the launch then refuses. A Task whose
  tier is a container is left for a person rather than run on the host, and so is a Task an agent
  or an outside tool made ready.
- **Only an agent whose permission requests bind it**, which is ACP's agents and not Claude Code:
  each waits for Tervin's answer. Your rules can give that answer, to allow as well as to refuse,
  as on any Thread; what they leave to a person waits for one. It is read again on the launch about to be made, with the program's
  path, which must be absolute because the launch changes into the repository's checkout first.
  That is a claim about requests an agent makes. An agent that acts without asking is not stopped,
  by a routine's launch or by a person's.
- **The routine itself answers no request, records no verdict and merges nothing.**
- **The switch is read before each Task and again as the last thing before the agent starts**, after
  the fetch and the checkout, with that the project is still the open one and the Task still ready.
  An agent whose start has begun when the switch is turned off runs; stop it from its Thread.
  Turning one off, and taking a date before anything is launched, are flushed to the disk.
- A fire starts at most ten agents. There is no limit across routines, and nothing caps what they
  spend.

### A secret an agent can use and not see

**Off until you set it up.** In Settings, Agents you give one agent profile a secret's variable name, one site
and a variable for an address, and paste the value (#916). A Thread you then start in the composer, or
resume, is given a stand-in under that name and an address on this Mac. Tervin checks each request to the
address, makes a new one from the checked parts, puts the value in `Authorization` and sends it to the one site
over HTTPS. The file on disk holds the three names.

**A profile can have up to eight secrets, each for one site** (#1028). Each has an address and a stand-in of its own, and a
stand-in is worth nothing at another's address
(`each_of_two_secrets_goes_to_its_own_site_and_never_to_the_others`). A second secret for the same site on one
profile is refused; another profile may have its own, which is another row under that profile's name. A value Tervin
already holds for one site is refused for another. Settings says what each was last used for since Tervin opened:
the method, the time, the Thread by its title and how it ended, never the request's path or query.

**Tervin holds each value in memory only** and puts it in no
file, argument, agent's environment, database, audit row, log or message; it crosses from the window to
Tervin once, when you paste it, and is never sent back. It is not in the Keychain.

**What is refused, with nothing sent**: any method but `GET` and `HEAD`, a body, another address or `Host`, a
header that changes the method, a wrong or ended stand-in, and a request whose audit row cannot be written.
What the site answers is read whole first. An answer that holds a value Tervin holds then, for this site or another, one over 4 MiB, a compressed one, and a redirect to another
address are not passed on, and `Set-Cookie` never is. The launch itself is refused when a value is missing for any of the profile's secrets, when the
profile changed since you pasted it, when either name is already set in the profile, in Tervin's environment or in your login shell,
when the login shell cannot be asked, and when any variable, argument or the prompt holds any value held. A fork, a
Thread started by a handoff, a trigger, a container, a check and everything the Board or a routine launches are refused too.
Nothing is sent until the agent has finished starting. The stand-in stops working at Stop, when the agent
exits, at a resume, which makes a new one, at any change to the profile but another secret added or taken off, and at Forget. Codex in its `exec` mode exits
after each turn, so there it works for the first turn, and for a next one only where that starts within a second.

**What it does not protect against:**

- **A program running as you**, the agent included. It can read a copy of the value kept somewhere else, such as
  a file or another name in your login shell, and may be able to read Tervin's memory. Memory is not scrubbed,
  and what you pasted may still be on the clipboard.
- **Misuse.** An agent that is talked into it can read anything the secret can read on that site and pass
  it on. Some sites change things on a `GET`, and Tervin cannot tell.
- **The stand-in.** Whatever reads it, a child of the agent or a program on this Mac, can use the secret through
  Tervin until that launch ends.
- **A site that gives the value back changed.** An answer that holds the value exactly as pasted is withheld. One
  that holds it encoded, split or escaped **is passed on**, and so is a new token the site hands out in an
  answer's body.
- **The value typed to the agent.** A first prompt that holds it is refused. A later message to a running agent is
  not looked at, and is sent and recorded like any other.
- **What the site logs.** Tervin's own audit log has the name, the site, the method, the outcome and the time of
  each request sent, and never the path or the query. Closing Tervin while a site answers leaves that request
  without its outcome.

`crates/tervin-app/tests/secret_address.rs` drives this with a real agent process, real `curl` and a real HTTPS
server on this machine. No run has shown a real agent using it, nor that an agent's own command sandbox lets
a tool reach an address on this Mac.

### Refusing from your phone

Settings, Approvals, Phone (#929), off until you turn it on. A page lists the requests an agent is stopped on, and can
refuse them. **It cannot allow one.** The acts a phone may ask for are pair, sign in, list and refuse, the code that answers
them has no value for a grant, and a request with a word Tervin does not expect in it is refused whole
(`nothing_a_phone_can_send_allows_a_request`). A row says "Thread 2", the agent program, the kind of action, the risk and
two times, and never the command, its reason, a title, a path, a project or a branch
(`a_phones_row_never_carries_a_command_a_reason_a_title_or_a_path`).

*How it is reached.* Tervin listens on `127.0.0.1` and shows you a `tailscale serve` line. It never runs it. Turning the page
on asks your own `tailscale` for this Mac's name and changes nothing there. With Tailscale's https, that name is public in
the certificate logs. Nothing relies on the network being private: a line of yours that serves the page to the internet shows
everybody the sign-in page, and no more.

*What proves it is you.* A passkey made on the phone, checked in Tervin's own code with `ring` for the signature: the
challenge, the site, the relying party, the person verified, whose passkey it is, whether it may sync, its counter where it
keeps one, and the signature. The person is verified by a face, a fingerprint or the phone's passcode, and Tervin is not told which. One answer signs in for ten minutes, and each
refusal asks for another, over a challenge Tervin filed for that one request, good once and for a minute
(`an_answer_for_one_request_never_refuses_another`). To pair, the phone needs a code from the Mac's screen, and you say at the
Mac that it is yours. What Tailscale's header says of who is calling is shown there as no proof, because any program on this
Mac can write it. One phone at a time, for 30 days. Tervin keeps the phone's name and its public key, which can check and not
sign.

*What ends it.* **Forget this phone**, at once for a page that is open. The switch. Five wrong passkey answers in ten minutes,
which close the port until you turn it on again; five wrong codes end a pairing. A page at any other `Host` or `Origin` is
refused.

*What it does not stop.* Whoever can unlock the passkey can see that agents wait and refuse them. A passkey syncs, so until you
press Forget it also works on your other devices that share it. An agent on this Mac can call the port: it gets no
further than the sign-in page, but it can give five wrong answers and close your phone out, and it can refuse through
`tervin ctl` today anyway. While Tervin is closed another program on this Mac could take the port your `tailscale serve`
names, and show your phone a page of its own; the passkey it could then ask for refuses a request at most. A refusal stands when its
audit rows cannot be written, and the window says so. The check of a passkey was tried with answers the tests made with real
P-256 keys. **No real phone has been used yet**: `specs/060-answer-from-phone/seen.md` says what is still to be seen.

### Signing in to an MCP server

Settings, Agents, MCP servers for ACP agents (#1018). Claude Code and Codex do their own MCP sign-in, and Tervin takes no
part in it. **Check** asks the server, reads where it wants you to sign in and draws that on a sheet: the server, the
service, the address your browser opens, where the answer is exchanged, and what is asked for. Nothing is
registered or opened until you press the button there, and that button uses the addresses Tervin read, not ones the
window hands back.

- **The tokens are in your Keychain**, one item for each server's address, named "Tervin MCP sign-in", with the
  addresses they may be sent to. `mcp-sign-ins.json` beside `mcp.json` holds who signed you in, for what and when, and
  no token. None is in an answer to the window, an error, a log line, an audit row, an argument or an agent's
  environment (`a_sign_in_is_asked_for_kept_renewed_and_ended_and_its_token_is_drawn_nowhere`).
- **A token goes to the server it was issued for and to no other.** It is filed by address, so a changed `mcp.json` does not
  take it along, and no redirect is followed (`a_redirect_takes_the_token_nowhere`). A server that says it is another, a
  service that does not support PKCE with S256, plain `http` to another machine and a private address are refused
  (`what_a_server_says_about_itself_is_not_followed_anywhere`).
- **The browser's answer** comes to `127.0.0.1` at a port of its own. One without the right `state` changes nothing, one from another
  service is not used, and the address closes after one answer, Cancel or five minutes from when the browser opened
  (`only_the_answer_with_the_right_state_from_the_right_service_ends_the_wait`).
- **An agent is not given the token.** It gets an address on this Mac and a stand-in made for that session. Tervin asks the
  server again from checked parts and adds the token. The address refuses any other caller, a web page's request and any other
  path, and closes when the agent ends (`a_door_answers_only_the_stand_in_it_was_made_with`,
  `an_acp_agent_uses_both_kinds_and_is_never_given_the_token`).
- **Sign out** deletes the item and asks the service to end the tokens where it offers that, and says which happened. A
  sign-in that was still on its way is then not kept (`a_sign_in_answered_after_a_sign_out_is_not_kept`).
- **A press in Settings is about the entry it drew.** Where `mcp.json` was edited since, Tervin does nothing and says so.

**What it does not protect against:**

- **Misuse.** An agent can do with the server whatever your sign-in allows. Tervin Rules judges a tool call only
  where the agent asks about it.
- **The stand-in.** A program on this Mac that reads it from the agent can use the server through Tervin until that agent ends.
- **A server that repeats the token.** What it answers is passed to the agent as it comes and is not searched.
- **A service that is not who it says.** The sheet shows the addresses the server named, and nobody here checks who is
  behind them.
- **A rebuilt Tervin**, and memory, as for [sets of variables](#sets-of-variables-whose-secrets-are-in-the-keychain).

The list to choose from is a handful of servers written into Tervin, each with its publisher's own page; the names in
your other tools' files, one entry of which is shown when you press Use, without the values of its variables and headers;
and a registry whose address you type. **Nobody here has reviewed any of them**, and an entry only fills in the form.

`crates/tervin-app/tests/mcp_sign_in.rs` drives this with OAuth and MCP servers written for it, on this machine, and a real
agent process. **No test has signed in to a real service, opened a browser, or written to or read from a real Keychain.**

### Sets of variables, whose secrets are in the Keychain

A set is variables you name once and open a terminal tab with, in Settings, Variable sets (#984). `variables.toml`
beside your other settings holds its plain values, readable by you only, and the **names** of its secrets. A
secret's value is typed once, goes to your Keychain, and is read back in one place: as the shell is
started. The window is never sent one, no message or log line is made from one, and the saved session holds the set's
id. A set cannot make `PATH`, `SHELL` or `HOME` a secret, because what is said when a program does not start
quotes them. A layout committed to a repository cannot name a set. Where a set or one of its secrets cannot be read,
the tab starts no shell and says which.

**What it does not protect against:**

- **Every program in that tab.** The value is an ordinary variable there: your shell, whatever you run and
  whatever that runs can read it, an agent you start by hand included, and any program running as you can read it with `ps` or ask the Keychain.
- **What a command prints.** `env` puts the value on the screen, in that command's Block and in the saved
  output described under [Data handling](#data-handling), where nothing recognises it.
- **A rebuilt Tervin.** The build is not signed, so to macOS each rebuild is another program and the Keychain may
  ask you before it gives the value.
- **Memory**, which is not scrubbed.

The tab starts your default terminal profile, so a profile that starts an agent hands it the set. A pane split off
from the tab does not get it, and neither does an agent started as a Thread. While `tervin daemon` holds the panes, the values
cross its socket, which only you can open. The tests use a store in
memory: **no test has written to or read from a real Keychain**.

### An agent that goes on when Tervin closes

Off by default, per agent profile, and only for a new Codex or Claude Code Thread in a worktree of its own (#911). A
process of Tervin's own then holds the agent's pipes while no window is open.

- **It answers nothing.** It holds no rules and writes to the agent only what a Tervin sent. What was
  asked waits, and is asked again under the rules read when Tervin opens.
- **Any program that runs as you may be able to answer the agent while Tervin is closed.** The process
  accepts only Tervin's own program file, as the kernel names it, and not one descended from the agent. That
  narrows it and is not a boundary: a program running as you can load itself into Tervin's own process,
  attach, and approve what the agent asks. Today, without this, only the open window holds that pipe. The
  next window says so where it sees that something else took the agent, but cannot undo what was approved. This is why
  the switch is off.
- **Claude Code asks through a hook, whose own process waits.** Tervin's hook client keeps each tool call open until a
  Tervin answers. It refuses the call when what holds the agent is gone, when the agent is, and after 25 hours, and a client that is
  killed is a refusal too (`onFailure: "block"`). It never says `allow`. While Tervin is closed the name of its socket is free, so it asks the kernel
  which program answers, and takes only Tervin's own at the path it was started for, not one descended from Claude Code: the same check as above, and no more of a
  boundary. An agent that was not seen to use the hook itself, by its process, is not let go. One that turns hooks off in its own settings afterwards is not stopped.
- **An update is let in by its place.** The process accepts whatever program is at the path Tervin ran from, so a newer
  build put there goes on with the agent, and so could anything else that can write there. A Tervin at another path is
  refused. The window knows the process by the id and start time in the record, because an update takes its file away:
  a program that can write your data folder could name a process of its own there and show you an agent that is not
  yours. It could write the history itself, too.
- **One can also be started with Tervin closed**, with `tervin agent start` (#1034), and any program that runs as you can type
  that. It starts only where a rule you wrote allows `start-agent <profile-id>` in that project, and is recorded in the
  audit log first, without the prompt and without what the agent's program said if it fails. The log cannot say which program asked. The rule covers any prompt. `tervin agent list`
  shows such an agent and `tervin agent stop` ends it.
- **On disk** are a socket, an empty lock file, a record and, for Claude Code, the settings file that names its hook, readable by you alone. The record has process
  ids with start times, paths, the Thread's and the agent's session ids and how it was launched, and no prompt,
  output, environment or secret. What the agent printed meanwhile is in the process's memory, and can
  hold whatever the agent printed. The agent's arguments are in the process list for that process too.
- **The environment** the agent was started with is in that process's memory as it is in the agent's,
  for as long as it runs: up to 24 hours after Tervin closed.
- A process is ended only while it is held. One whose holder is gone is named, never signalled, because
  its id could be another program's by then.

### An agent in a container

**A container limits what a process can reach; Tervin Rules decide what an agent may run; neither
is drawn as the other.** A Board launch may run its agent under the docker client, Container, or
gVisor where docker reports `runsc`, with the worktree mounted read-write at its own path and no
other host path but the extra mounts saved for the project in Settings, each named in the preview
and none reaching a Claude configuration location or the repository's git directory, every
capability dropped, a read-only root and
no new privileges. That bounds what
the agent's process can touch. It answers nothing the agent asks: the permission gate is still the
runtime's, and the container is never shown as an approval. Container is not offered for a Claude
Code profile until a Claude in a container has been observed asking for permission through
Tervin, because Claude's hook gate is a settings file, a socket and Tervin's own executable, all
host paths that do not reach inside.

**Docker is reached through one local socket, and where its daemon runs is not checked.** The
socket is the endpoint docker itself reports, accepted only as `unix://`, and every docker call for
a launch is pinned to it, with the daemon's `ID` compared before the launch and before each
removal. A profile's variables cross by name, `-e NAME`, so no value is in argv, the preview or the
Ledger; the values reach whatever daemon answers on that socket, and Tervin does not establish
where that is. The docker client, not Tervin's process, opens the socket, so the enumeration of
where Tervin's own process reaches the network is unchanged.

**A file that arrives with `git clone` can raise the tier and never lower it.** A project's saved
defaults live in `config_dir()/isolation.toml`, mode 0600, and hold host paths, which are
sensitive metadata and are stored and shown as paths. A launch takes the tier chosen in its modal,
or else the highest of the Task's, the saved default and Container proposed by a
`.tervin/Dockerfile` whose bytes the person consented to; consent is the file's digest, read again
at save and at every preview, and a changed file is not used. The image is pinned by the id docker
printed when it was chosen, and a tag that names another image since refuses the launch. Tervin
never builds or pulls an image. A defaults file that cannot be read is never read as no defaults.
Neither it nor a container record under `config_dir()/containers` is followed when it is a
symbolic link, and neither is that directory: the write is refused and the read says the file
cannot be used, so a link cannot send Tervin's write into a file it did not create
(`paths::write_private_within`, `paths::open_not_following`). A record is also read, listed and
removed only inside the records directory opened by descriptor without following a link
(`paths::CheckedDir`), so a linked records directory makes Stop and the verdicts refuse and say
why rather than read or remove a file in the directory it names. The configuration directory
itself is trusted, wherever the person keeps it.

### What the final sweep found

A final pass re-read the code behind this document's claims rather than the claims themselves. Two
were not true and both had shipped, recorded here rather than folded silently into the paragraphs
above.

**A `.tervin/` member could be a link out of the project.** The walk reached a file through
`path.is_file()`, which resolves symlinks, and followed a link *to* a file, so a committed
`commands.toml` symlinked at `~/.aws/credentials` parsed as valid TOML and reached the listing,
the consent digest and the panel. A member is now confined **after** resolution, the same rule
this document states for ACP's `fs/read_text_file`, and one pointing outside is named as such and
read no further. The boundary is `.tervin/` itself rather than the project root, because a link
inside the working tree still reaches `.env`, `.git/config` and a stray `credentials`, and telling
a tracked file from an untracked one means asking `git`, which `workspace_dir.rs` has no process
for. Both roots are canonicalised, since a repository committing `.tervin` as a link out would
otherwise resolve neatly inside its own root.
`a_member_linked_outside_the_project_is_refused_by_name_rather_than_read`,
`a_member_linked_to_a_file_the_clone_never_brought_is_not_read`,
`a_member_linked_elsewhere_in_the_project_is_reported_rather_than_read` and
`a_tervin_directory_that_is_itself_a_link_out_of_the_project_reads_nothing` are the halves of it.

**An `Allow` rule matching the head of a line spoke for the whole line.** The allow was resolved
before anything was classified, and matched against the whole normalised command, so a `Prefix`
rule for `make` answered `Allow` for `make release && rm -rf ~` with the tail read by nothing. An
allow is now held to every segment the classifier would judge separately, split by the same
splitter the `Program` pattern used. `Deny` and `RequireApproval` are deliberately untouched,
since a rule that *tightens* should still read a line it is not at the front of, and a line the
rule no longer covers falls through to the classifier rather than being refused. No rule Tervin
ships is an `Allow` and no part of the interface writes one, so reaching this needed a rule added
over IPC: a hole in the model rather than in a default install, and closed either way.
`an_allow_rule_matching_the_head_does_not_pass_the_tail_it_never_read` is the claim,
`a_tightening_rule_still_reads_a_line_it_is_not_at_the_front_of` is the guard on what must not
move, and `a_safe_head_does_not_hide_a_dangerous_tail_from_a_trigger` is the same line arriving
from the one actor with nobody at the keyboard.

**A built-in git rule reads what git runs, and not only the text of the line.** "Force push", "Hard
reset" and "Git clean" were regular expressions over the line, so a standing approval of
`git -C repo reset --hard` answered for the next one. Each still matches its expression, and now
also whatever the classifier's git reader finds doing the same thing; an allow rule is never widened
this way. `the_hard_reset_and_clean_rules_hold_back_every_spelling_git_reads_as_one` and
`the_force_push_rule_holds_back_every_spelling_git_reads_as_one` are the claims, and
`no_git_rule_matches_less_than_its_regex` is the guard on what must not move.

**A wrapped command is rated as what it runs, or it asks.** A subshell, a group, `!`, process
substitution, an upper-case program name, git's own global options and an interpreter's inline program
are read for the command inside
(`every_wrapped_form_in_the_specification_rates_at_least_as_high_as_its_bare_form`), and shell grammar
Tervin does not expand is rated High rather than guessed at. **Tervin does not parse another
language.** A program that perl, PHP or awk builds in a variable before running it is High and not
Critical, since what it will run is not on the line.

**An agent's write outside the open project asks, where Tervin can read where it goes.** A shell
redirection, `tee`, `cp`, `mv`, `ln`, `install`, `rsync`, `dd of=`, `sed -i`, `touch`, `mkdir`,
`truncate`, `curl -o`, `wget -O`, awk's `print >` and an agent's own file-writing tools are placed
against the open project, the Thread's own worktree and the system's temporary folders, with links
followed (`every_writer_that_is_read_asks_about_a_file_outside_the_project`,
`a_link_is_followed_to_where_it_leads`). It holds for a Thread's agent and for `tervin ctl`, and not
for a line you type (`an_agents_write_outside_the_project_asks_and_a_persons_does_not`).
**Claude Code's own plans and its memory notes on this project are not asked about for being outside**
(`claude_code_saves_its_plan_and_its_note_on_this_project_without_asking`): files inside `plans/` and
inside this project's `memory/` folder, under the config folder that Thread was launched with. Its
settings, `CLAUDE.md`, hooks, skills, agents, commands, plugins, transcripts and other projects' memory
are, and so is a line that sets `HOME` or a Thread launched with a home of its own. A rule, another check
or Claude Code itself can still ask. Later Claude sessions can read a memory note, so an agent that
writes one can influence them and nobody is asked. The Thread's timeline and the audit log show the write afterwards; Review does not, and the
Ledger does only for a shell command. **It is a
rating and not a sandbox.** What a program writes from inside itself is not seen: a build, a script,
`git clone ~/x`, `tar -C`, `scp`. A name only the shell knows, such as `> "$X"` or a glob, keeps the
rating it had and is not called inside the project, unless the part before it is already outside, as
in `> /etc/$X` (`a_destination_only_the_shell_knows_keeps_its_rating`). A line that names more than
1,024 destinations, or grows past what Tervin will fill in, asks without being read to the end
(`a_line_that_names_more_than_is_read_asks`). A disk that does not answer within a second leaves the
path's text to decide, and then a link out of the project is not seen. Nor is a link changed between
the answer and the write.

## Why unsigned was a decision, and what changed

**The decision was reversed on 2026-08-27, and no artefact ever moved.** The developer program is
being paid for, the certificate does not exist yet, and the release workflow that gained a signing
and notarisation path went with the release pipeline on 2026-09-01. **Every build is unsigned, and
nothing is published to download.**

**What signing would have bought.** `com.apple.quarantine` is set by the **downloading
application**, not by the kernel, verified with `xattr` on real downloads: a browser sets it, while
`curl` sets only `com.apple.provenance`, which Gatekeeper does not act on. So the routes Tervin
recommended launched with no dialog, and a Developer ID would have improved exactly one route, a
`.dmg` dragged out of a browser, which the README named as the worst way to install this. **What it
costs** is $99 a
year, forever, tied to one person's Apple ID: a recurring bill and a single point of failure for
an open-source project. **What tipped it** is that "verify the checksum instead" is a boundary
made of somebody choosing to run one more command, and the people who skip it are exactly the
people a signature protects.

**What replaces it.** Nothing has to, since 2026-09-01: nothing is published, so there is no
download for a checksum to defend and no wire between GitHub and a disk for one to be substituted
on. A build from source is vouched for by the checkout it came from, and a signature would attest
to an identity the only person building it already has.

**What it decides elsewhere: one thing is in the Keychain.** Keychain item ACLs bind to the application's
code signature, so unsigned, with an ad-hoc signature that changes on every rebuild, a stored item
either re-prompts on every launch or becomes unreadable. So Tervin
writes to the Keychain only the secrets you type into a [set of variables](#sets-of-variables-whose-secrets-are-in-the-keychain)
and the key of [the window that keeps sign-ins](#an-internet-window-that-keeps-your-sign-ins),
where that prompt after a rebuild is the price: each agent authenticates through its own CLI, and a profile that
needs a credential records the **variable's name** and reads its value from the environment at
launch. A value you put into a profile's `env` yourself is kept as you left it, which is an entry
in [Known gaps](#known-gaps) below. Settings, Model providers is one of three places Tervin takes a
key for itself: when you press a provider's Test, the variable the button names is read from Tervin's
environment and, where that lacks it, from your login shell, which runs your login files to answer,
for that one request. The value is not written to a file, logged, sent to the window or kept between
presses. The secret an agent uses by a local address is another, pasted in Settings, Agents and kept in memory
until you forget it, change its profile or close Tervin. SCF's deciding token is the third: you paste it in Board, SCF, Approvals, and Tervin keeps
it in memory for one server until it closes or you forget it, because a variable would hand it to
every agent in a pane. A leased SCF run's token, which SCF gives and you never see, is held in memory in
the same way until the lease ends. Each value does pass through ordinary memory (the shell's, a pipe, the HTTP client's buffers),
which is not scrubbed afterwards, and nothing here says it is. SSH passphrases stay refused for a different reason:
`ssh-agent` with `--apple-use-keychain` already owns them, and a second copy would only be a
second thing worth stealing. A signed release removes the first objection and nothing else. Sealing the saved pane output
with a key held there was designed (spec 055) and, by the owner's decision of 2026-12-10, is not
built: that output is unencrypted, as [Data handling](#data-handling) says.

**Never do this**, and nothing Tervin ships will ever tell you to:

```sh
xattr -d com.apple.quarantine /Applications/Tervin.app # don't
```

Teaching that reflex is worse than any warning dialog, because the next thing it is used on will
not be Tervin. If a route you chose does produce a Gatekeeper warning, use right-click, Open,
once, or switch to a route that never triggers it.

## Known gaps

Stated rather than omitted, each with what would close it. None is a to-do item somebody forgot;
they are where this document's claims run out.

- **No third party has reviewed any of this.** Everything above is the author's account of the
author's code, checked by the author's tests. *Closed by* an external review of the permission
model and the local attack surface, not by more tests.
- **A malicious agent is not contained.** Tervin gates what it is asked about; an agent that finds
a path Tervin does not mediate, through a command that spawns another process for instance, is
limited by your OS. *Closed by* an actual sandbox, which is a different product. In the meantime,
use the OS mechanisms you would use for any untrusted program.
- **An agent outside a container can approve its own project note.** A note an agent proposes
reaches other agents only once a person approves it in Diagnostics, but the approval is a row in
`board.sqlite3`, and an agent launched in a Worktree runs as you and can write that file. Settings
and Diagnostics say the promise holds against agents in a Container or gVisor, which cannot reach
it unless an extra mount saved for the project includes Tervin's data directory. *Closed by* an approval bound to something such a process cannot write or read, which an
unsigned application running as you does not have.
- **Linux is not built, not tested and not claimed.** It left the v1.0 order by decision on
2026-08-16, and on 2026-09-01 the CI jobs, the packaging and the platform module went with it. The
code is written for Unix generally and some of it would very likely run, which is exactly the
sentence this entry exists to refuse: nobody has exercised it, so nothing here may be read as
permission to promote it. *Closed by* nothing planned.
- **Nothing inspects a published `.app` for the WebDriver plugin.** The three tests in
`crates/tervin-app/tests/e2e_feature_off_by_default.rs` read the *source* and the resolved
dependency graph, so "the bundle you built contains no HTTP server" is an inference from the build
inputs. *Closed by* a check that opens the built bundle and looks for the plugin in it.
- **Two windows against one daemon-held pane is undecided.** The socket fans out and takes no
view, so two windows in two processes would each record the same command into one database.
Nothing drives two, so this is read out of the code rather than watched happening. *Closed by* an
ownership rule on the socket.
- **No test has seen the Touch ID prompt.** A fingerprint needs a finger; everything around the
gate is asserted. *Closed by* a run on enrolled hardware, recorded with what was seen.
- **What a git command rated Low promises, and what it does not (spec 054).** A git command Tervin
rates Low never deletes or rewrites remote history or refs, loses an uncommitted change to the
contents of a tracked file in the work tree, loses a commit or ref git cannot recover from its
reflog, or runs a program that is not on the line, other than hooks, a pager, an editor and the
other programs the repository's owner configured. That is a statement about what the git commands on
the line do: another command on the same line, and a redirection such as the one in `git log >
notes.txt`, which replaces `notes.txt`, are rated as what they are, and a file either writes under
`.git` is a file git did not write (below). Tervin rates a git command Low only when every word on
its line is plain text that the shell passes on unchanged, so a line with a variable, a substitution
or a pattern anywhere on it asks; the one exception is the two forms in which Claude Code writes a
commit message, whose quoted here-document is the message and is never run. Tervin asks before every
`git push`, because a push changes refs on a remote Tervin cannot read, so no git command it rates
Low is a push. The first three hold under the configuration the person and the repository's owner
set, and only under it, because configuration can make a plain command do what its line does not
show: with `remote.origin.fetch` set to `+refs/*:refs/*`, as `git remote add --mirror=fetch` writes
it, `git fetch origin` replaces local branches with the remote's and is still rated Low (where the
mapping would replace the branch checked out, git refuses the whole fetch instead), and a bare
repository keeps no reflog unless configured to, so there such a fetch, or a Low line that moves a
branch, such as `git reset --soft main`, can leave a commit nothing recovers. A Low git command is
not protected against overwriting or removing ignored or untracked files when it checks out,
switches, merges, pulls or applies a stash; against replacing a version staged in the index that
exists nowhere else; or against `git stash pop` removing the entry it has just applied (dropping an
entry that has been applied is excepted too, but Tervin cannot tell whether one has been, so it asks
before every `git stash drop`). Nor are commits protected that only git's record of an operation in
progress holds: the other side of a merge, cherry-pick or revert (`MERGE_HEAD`, `CHERRY_PICK_HEAD`,
`REVERT_HEAD`), `AUTO_MERGE`, the results of the last fetch (`FETCH_HEAD`), `ORIG_HEAD`, a stopped
sequence's to-do list and saved options, and a merge's saved autostash. Git removes that record when
the operation ends or another begins, when a commit is made, or when `git reset` is run, including
when a commit or `git merge --continue` applies the saved autostash, and with it can go the last
reference to those commits. An index-only command such as `git rm --cached` can leave a file
untracked, after which a later command can overwrite it as it would any untracked file; and `git
stash pop` restores an entry's changes without promising which of them were staged. Git's own
automatic maintenance, which can prune worktrees and expire reflog entries by their configured age,
runs after ordinary commands as git decides. Tervin assumes that the files under `.git` were written
by git: configuration written by something else, another command on the same line included, can make
a Low `git fetch origin` replace local branches as the mapping above does, and nothing checks that
assumption. Tervin does not read the shell a line runs in as it stood before the line: options,
aliases, functions, the attributes of variables and the variables themselves that an earlier command
or the person's startup files set can change what a plain line does. In a Tervin pane, whose shell
persists, the earlier lines are ones you typed, ones you consented to, or ones another program
running under your account wrote into the pane without passing Tervin's gate: through the pane
daemon's socket, through another tmux client attached to a pane Tervin shares with tmux, or through
`tervin ctl send-text --submit` once you switch on External control, which is your grant to such
programs. Tervin asks for consent per command, for the commands that pass through it; it does not
stand between your account and the programs running under it, and a program running as you can run
git itself, so what such a program writes into a pane is outside every promise here. A command
Tervin rates for you asks first when its line mentions, anywhere, in quotes or in another program's
arguments included, one of those routes or a program that reaches them (tmux, screen, socat,
osascript, nc, ncat, netcat, `tervin ctl` other than one of its reading commands given as the
command itself, such as `tervin ctl list-panes`, or the socket directory Tervin runs), as does one
that sets an option, an attribute or a function in the pane; a line that mentions none of them is
rated as what it runs, and a program whose code is not on the line that starts it, such as a test
suite or a script, can reach those routes as it could run git. Where an agent runs each command in a
fresh shell, an exported variable, a shell option, an alias or a function that an earlier command
set does not reach a later one. Tervin checked that on 2026-11-16, for those four kinds of state
across the commands of one session and across a resume, for Claude Code's Bash tool (Claude Code
2.1.325, zsh 5.9), for Codex's `exec` and app-server commands (codex-cli 0.169.0, zsh 5.9) and for
an ACP agent's `terminal/create` (`/bin/sh`), each only under the version and configuration its test
records; an ACP request can still hand a command an environment of its own that no line Tervin rates
shows (issue #200). It has not yet checked Muse, and does not claim it there. Whether `git checkout
<name>` switches a branch or overwrites a file is read from the repository's branch list only when a
caller vouches for the directory and the environment the line runs in, and no caller does yet, so
every such checkout asks; where one does, the lookup is not atomic, its answer can be stale by the
time the line runs, and it is only as right as the directory and environment evidence that caller
passes. *Closed by* nothing cheap for the exclusions, which are git's behaviour and the person's
configuration rather than a reading Tervin could correct; the Muse sentence is closed by its gated
test passing under a recorded version.
- **The outbound-call scan is a tripwire, not a proof of absence.** It fails on a construct it
names, in a file it reads; a call assembled at runtime, or an outbound path spelled in a way
nobody listed, is invisible to it. *Closed by* nothing cheap: a sandboxed run with the network
denied, asserting the product still works.
- **The code that reads a cloned repository's YAML is not memory-safe Rust.** `serde_norway`'s
transitive `unsafe-libyaml-norway` is a machine translation of libyaml, reached by every
`.tervin/workflows/*.yaml` in a project you open, and by the frontmatter of every `SKILL.md` in a
skill directory, the project's included, when Settings or a launch lists skills (spec 038). The bounds above limit how much is fed in, not
what parses it. *Closed by* a pure-Rust YAML parser that reads Warp's published format, which does
not exist today.
- **The npm dev tree carries known advisories the green audit step does not read.** `cargo audit`
runs over the 616 crates in `Cargo.lock`, the workspace's own included; on the JavaScript side
`pnpm audit --prod` exits 0 while `pnpm audit` over the whole tree does not. Advisories are filed
without a commit here, so the count is dated rather than kept: on 2026-12-10 the command printed 14
(4 high, 10 moderate, none critical), in the six packages below. Every one is in the WebdriverIO
harness that drives the desktop suite, so none is in `dependencies` and none is in what a user
installs: the lane narrows its *subject* rather than lowering its threshold. What that leaves
uncovered is a developer or a CI runner executing `pnpm e2e`, where `extract-zip` unpacking a
hostile archive would run with that person's privileges.

 | Severity | Package | Advisories | Fixed in | Reached through |
 | --- | --- | --- | --- | --- |
 | high | `extract-zip` 2.0.1 | `GHSA-jmr9-qjv8-65gv`, `GHSA-7pqw-9j4j-h8q3` | nothing published | `@wdio/utils` → `@puppeteer/browsers` |
 | high | `deepmerge-ts` 7.1.6 | `GHSA-ggr8-5vv4-36mx` | 8.0.0 | `@wdio/config` |
 | high | `basic-ftp` 5.3.1 | `GHSA-c475-qrg2-pj4r`, `GHSA-5pm8-86m8-9m6r`, `GHSA-r4jh-29pc-gfqr` | 6.2.4 | `@puppeteer/browsers` → `proxy-agent` → `get-uri` |
 | moderate | `css-what` 6.2.2 | `GHSA-2xp8-p559-r942`, `GHSA-4x64-245j-54h4`, `GHSA-9j36-46c5-8qff` | 8.1.0 | `webdriverio` → `cheerio` |
 | moderate | `glob` 8.1.0 and 10.5.0 | `GHSA-3g3m-2fjr-6pw4`, `GHSA-c6wh-w8c3-cv3g` | 14.0.6 | `@wdio/mocha-framework` → `mocha`; `@wdio/config` |
 | moderate | `minimatch` 9.0.9 | `GHSA-c859-jr93-m5j4`, `GHSA-g3hv-75wg-m249` | 11.0.8 | `@wdio/config` → `glob` |

 Each fix there is is a major version its parent does not allow, so no lockfile bump reaches one.
 *Closed by* a WebdriverIO release that no longer reaches them, or by dropping the harness.
- **One regular expression in this product is not run by the engine the rest relies on.** Triggers
and rule patterns go through Rust's `regex`, which cannot backtrack.
The find bar, `ui/src/components/SearchOverlay.tsx`, hands what you typed to JavaScript's
`new RegExp`, but runs it in a thread that is ended after two seconds, and says so. The vi
cursor's `/` does not: it has regex on always, and xterm's search addon runs it across the pane's
scrollback on the thread that draws the window with no time budget. Measured outside the app: in
Node 22, `(a+)+$` against 28 characters takes 17 seconds, doubling per character, and the webview's
JavaScriptCore has not been measured. It is a gap and not a hole because the pattern is one *you*
typed, in the foreground, in a window you can quit: no trigger and no file out of a clone reaches
this path. Smaller, same family: `Pattern::Regex` in `rules-engine`'s `policy.rs` calls
`regex::Regex::new` inside `matches`, recompiling a user-authored rule pattern on every evaluation
under the crate's default 10 MB program limit rather than the caps the trigger scanner sets, which
is linear and so a cost rather than a hang. *Closed by* giving the vi cursor's `/` the find bar's
thread, and by compiling a rule's pattern once when it loads.
- **Nothing in `cargo test` has ever received an Apple event.** The dictionary, the plist keys, the
bundler's resource list, the handler registrations and the switch in front of both verbs are each
asserted, but every one of those reads the source or drives the function a handler calls.
`NSAppleScriptEnabled` lives in a bundle's `Info.plist` and a test binary has no bundle, so
whether macOS delivers an event to this process at all has been observed by nothing. *Closed by* a
run on the built app, recorded with what was seen.
- **An unclassified tmux control line reaches the log and no surface.** Keeping it rather than
dropping it is the half that mattered and it is done; where it lands is not. It is a `tracing`
line at `debug`, so the default filter drops it and `TERVIN_LOG=debug` turns it on, and the Debug
surface's log feed is built from window events rather than this process's `tracing` output.
 *Closed by* the Debug feed reading that output.
- **A credential written into a profile's `env` by hand is a secret at rest.** Every path where
 *Tervin* turns something typed into something stored drops the value and keeps the variable's
name; `AgentProfile::env` is the exception, kept verbatim because Settings rewrites the whole of
`agents.toml` on any save and filtering there would delete a user's own configuration without
saying so. What defends it is the file's `0600` mode and its header, which is weaker than the rule
beside it. *Closed by* Tervin reading a credential-shaped value when it loads the file and
 **offering** to replace it with its variable's name, an offer because doing it silently is the
failure this decision avoided.
- **The Claude Code hook gate fails open**, a property of the hook design rather than an oversight,
described in full by [the permission gates](#the-permission-gates-precisely) above. It is listed
here because a gate documented as fallible in one section is still a gap in the section that lists
them. *Closed by* Claude Code treating an unreachable hook as a refusal, which is upstream's
decision and not Tervin's.
