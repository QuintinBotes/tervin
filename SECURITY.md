# Security

> **In development, and that matters here.** Tervin v0.1.0 is released, but nothing here
> has been used in anger: this threat model has been tested against the suite and against
> nothing else. Two specifics worth stating plainly:
>
> - **Release builds are unsigned and unnotarised, deliberately and permanently.** A Developer
>   ID costs $99 a year and this is an open-source project. So **the checksum is the only thing
>   vouching for a binary**, which makes verifying it against `SHA256SUMS.txt` not a formality
>   but the actual security boundary. The installer script and the npm package both verify it
>   and refuse to install without it; a manual download is on you. The full reasoning, and
>   what this does *not* protect you from, is in
>   [Why unsigned](#why-unsigned-is-a-decision-not-a-gap) below.
> - **No third party has reviewed any of this.** The permission model is documented
>   carefully and its limits are stated, but documented carefully is not the same as
>   audited.

## Reporting a vulnerability

Please report privately rather than in the issue tracker: open a
[GitHub security advisory](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
on this repository.

Include what you did, what happened, and what you expected. If it involves an agent,
say which runtime and whether the permission gate was reported as live: those two
states fail identically from the outside.

Expect an acknowledgement within a few days. Pre-1.0, there is no formal SLA, and
pretending otherwise would be the same kind of overclaiming this project exists to
avoid.

## What Tervin is and is not

**Tervin is a terminal.** It runs the commands you type, with your privileges, in your
shell, reading your rc files. It is not a sandbox and does not try to be one. Anything
you can do in your terminal, an agent in Tervin can attempt.

**Tervin never claims an action is sandboxed when it is not.** This is the load-bearing
security property. Where Tervin can see an action but not prevent it, the UI says
"observed" and `RiskAssessment.enforceable` is false.

## The permission gates, precisely

Two runtimes give Tervin a real pre-execution gate. They are not equally strong.

**ACP** (`session/request_permission`): the agent asks and *blocks* waiting for the
answer. If Tervin never answers, the agent never proceeds. This is the strongest gate
available.

**Claude Code hooks** (`PreToolUse`): Tervin registers a hook and answers over a Unix
socket. A refusal exits 2, which blocks the tool before it runs. **This gate fails
open**: any exit code other than 2 is treated as non-blocking, so if Tervin is
unreachable or slow the action proceeds. This is a property of the hook design, not a
choice. The session's permission text states it, and the hook writes
`This tool call was NOT checked against Tervin Rules` to stderr rather than failing
silently.

**Tervin only ever tightens.** Through a hook it returns `deny` or `defer`: never
`allow`, which would skip the runtime's own permission checks. Enabling Tervin's gate
cannot turn an action the runtime would have asked about into one it performs silently.
An arbiter that answers `Allow` becomes a hook that answers `defer`, and
`tervin_never_returns_allow_so_it_can_only_tighten` fails the build if a third answer
ever reaches the wire.

**A capability is upgraded by evidence.** `native_permission_bridge` stays `Partial`
until a gate has actually fired, because Claude Code silently ignores settings files
that fail validation: an installed-but-broken gate is indistinguishable from none.
Nothing about the *installation* moves it — there is one place the level changes and it
is reached from an observed firing — and
`the_permission_bridge_is_advertised_as_partial_until_proven` holds the declared level
to that.

**Every capability a runtime declares absent says why, and that is checked over all of
them rather than over a chosen few.** `Unsupported` carries a reason and `Partial`
carries a note — the doc comment says so and the type does not enforce it, since
`CapabilityLevel::unsupported("")` compiles — so a control that is off and silent about
it is exactly what the honesty rule forbids and exactly what nothing was catching.
`every_capability_a_runtime_declares_absent_says_why` walks every field of every
capability set the product can hand the interface and fails on an empty one. Two lists
could have made that walk narrower than it reads:
`the_capability_walk_covers_every_adapter_the_app_registers` fails if an adapter family
stops being registered, since the sets are taken from the registry `AppState` builds at
startup rather than named by hand, and
`the_capability_panel_lists_every_field_the_type_declares` fails when a field is added
to `Capabilities` and not to the enumeration the walk reads. `Unknown` is outside all of
this and deliberately so: it is "not probed, or unknowable for this runtime", it carries
no sentence to check, and promoting one to `Unsupported` to satisfy a test would be
asserting an observation nobody made.

**`bypassPermissions` is not offered.** A one-click way to disable every check cannot
be reconciled with telling a user their actions are reviewable. It is absent from the
modes Tervin offers (`bypass_permissions_is_not_an_offered_mode`), and an agent that
advertises one over ACP does not get it back: the entry is removed from the set the UI
reads, the removal is stated in a diagnostic rather than made silently, and a stale
window still asking for it by id is refused at the wire
(`a_bypass_mode_the_agent_advertises_is_never_offered_and_never_set`).

**An approval can be answered from a notification banner, and it is the same gate.**
Approve and Deny on the macOS banner run `commands::resolve_request` — the body of the
call the in-app sheet makes — so there is one Rules classification, one audit row and
one reading of `enforceable`, not a second path around them. Three properties are
deliberate and are held by `crates/tervin-app/tests/approval_decision_path.rs`: the
banner approves **only for that one execution**, because it has no room to describe what
a standing grant would cover; **dismissing a banner decides nothing**, and neither does
an action identifier this build does not recognise; and a request Tervin could only
observe is posted as "Action observed" with "Acknowledge" rather than "Approve", saying
on the banner that answering does not undo it. The Approve button carries macOS's
`AuthenticationRequired`, so it is not offered on a locked screen — that is macOS's
check on device state rather than a biometric one.

**Touch ID can stand in front of a High or Critical approval, and it is off until asked
for.** With `security.touch_id_high_risk` set — the switch in Settings › macOS — Tervin
asks `LAContext` for a biometric confirmation before it puts such a decision through. The
check is inside `commands::resolve_request`, not in the sheet, so the notification banner
and the menu bar extra are not ways around it. Four properties are deliberate. It is
**off by default**: a biometric prompt nobody asked for is hostile. **Denying is never
gated** — requiring a fingerprint to refuse an action would make the safe answer the one
that can fail. **A prompt that is not confirmed decides nothing**: no audit row is
written, the action does not run, and the request stays pending to be answered again.
And **a machine that cannot ask refuses rather than approving**, saying which of the two
happened, because approving anyway would make the setting a claim Tervin does not honour
on exactly the actions the claim was about. `bypassPermissions` above is the reason this
is a gate and not a convenience: it is only worth having if it cannot be waved through.
No test has seen the prompt — a fingerprint needs a finger — so everything around it is
asserted by `crates/tervin-app/tests/approval_decision_path.rs` and the prompt itself is
`docs/MANUAL-TEST.md` §9l.

## Data handling

**Nothing leaves your machine that you did not attach.** Prompts and explicit
`Attachment`s go to the runtime you selected. There is no code path that sends
scrollback, file contents, or environment variables: the promise is enforced by there
being no other way in. This holds for local endpoints too.

`crates/tervin-app/tests/nothing_leaves_this_machine.rs` is what keeps that a fact
rather than an intention, and it does two things. It **enumerates** every outbound
construct in `crates/*/src` — `reqwest`, a `TcpStream`, a socket address being
resolved, `ssh` being spawned — and fails until each one is named in a list with what
it reaches and what it carries, keyed on file *and* construct so a new kind of call in
an already-listed module fails too
(`every_outbound_network_call_site_is_named_and_justified`, with
`the_security_document_enumerates_exactly_the_call_sites_this_test_declares` holding the
table below to that same list, so a new call site cannot land while this page still
states the old count). And it asserts the payload against the real thing:
a hand-written HTTP server records the exact bytes of a turn, and the body must equal
the prompt plus the text of the attachments, byte for byte, with the process's `PATH`,
its `HOME`, and the contents of a file that was not attached all absent from the whole
request including its headers.

### Every place Tervin's own process reaches the network

Seven, as of this writing, and the test above fails when an eighth appears.

| Where | What it reaches | What it carries |
| --- | --- | --- |
| `agent-runtime/src/local/mod.rs` | The base URL of an OpenAI-compatible endpoint you configured. The addresses Tervin probes without being asked are all `127.0.0.1`, so on an unmodified install this leaves nothing; a remote address is one you typed. How many of them there are is not stated here, because the list grows as more local servers are supported — `known_local_endpoints` in that file is the one place it is written down. | On `POST /v1/chat/completions`, the conversation: your prompt and the text of your attachments. On `GET /v1/models`, which runs at discovery and therefore **outside any turn**, no body at all. A probed port may be held by something that is not a model server — on a stock Mac, AirPlay answers `:5000` — and what such a program receives from Tervin is that one bodiless `GET` and nothing further. |
| `agent-runtime/src/local/identify.rs` | The same host and port as the row above, on a product's own route — `/api/version`, `/api/v1/models`, `/props`, `/info` — rather than under `/v1`, which is the shared dialect and so cannot tell two servers apart. Nothing is asked of an address until its `GET /v1/models` has already answered, so a port that refused, timed out or replied with an error is never sent one of these. | Nothing. Each is a bare `GET` with no body, and deliberately without the bearer token: the key was configured for the model API, not for a route whose semantics Tervin does not know. It runs at discovery, outside any turn, and stops at the first reply that carries the key naming its product. |
| `session-manager/src/probe.rs` | One host from your own `~/.ssh/config`, on an explicit per-host action. Never at startup and never across the file: probing a hundred hosts on launch is a port scan of somebody's infrastructure. | Nothing. The socket is opened, checked for a peer, and dropped, so the host sees a connection and an immediate EOF. `ssh -O check` is not a network call — it asks a multiplexing master you already started, over that master's local control socket. |
| `session-manager/src/lib.rs` | The host behind a saved connection, when you open it. This is a pane running `ssh`, so the bytes on it are your own session. | `LC_TERVIN=1`, and nothing else. It is the exception documented in full below. |
| `tervin-app/src/update.rs` | GitHub's releases API — `api.github.com` — when you press Check now in Settings → About, and only once you have turned the check on there. The switch ships off, and the stored consent is read before any connection is opened, so the off state sends nothing at all. This is the one destination in this table that Tervin chose rather than you, which is why it is the one behind a consent. | A bare `GET` for this repository's latest release, with no body. The one header beyond the defaults is a User-Agent naming Tervin and its own version, which GitHub requires of any API caller. The reply becomes a sentence naming both versions and the upgrade command for the route this copy came through — or all the routes, when that cannot be told. Nothing is ever downloaded for you: an unsigned app replacing itself is a security decision nobody has made, and this check does not make it. |
| `tervin-app/src/connection_profiles.rs` | The host behind one of your `~/.ssh/config` stanzas, when you press Start on that stanza's declared forwards in Connections. This is your own `ssh`, resolved through the same PATH answer every spawn uses, running `ssh -N -o ExitOnForwardFailure=yes <alias>` — the command the control previews. | Nothing of Tervin's. `-N` runs no remote command, and unlike a pane this spawn adds no `SendEnv`, so not even `LC_TERVIN` crosses. What moves through the connection afterwards is the traffic your own programs put through the forwarded ports. |
| `session-manager/src/sshd_fixture.rs` | Nowhere off this machine, and nothing in a build you can download: this is the throwaway `sshd` the test suite stands up, compiled only behind the `sshd-fixture` cargo feature, which only dev-dependencies enable. The listener binds `127.0.0.1`, and the `TcpStream` beside it is the startup wait asking that same loopback port whether the daemon is ready. | Nothing. The connections through it are the test suite's own ssh sessions, made and torn down inside one test run, authenticated by a key that exists for minutes inside a temporary directory. |

Two things that enumeration deliberately does not cover, stated rather than left to be
discovered. **An agent is a separate program.** Tervin spawns Claude Code, an ACP agent
or Codex and speaks to it over stdio; that program opens its own connection to its own
provider, and no test here can speak for what it sends — what Tervin controls is that it
is handed your prompt and your attachments and nothing else. And **the destination is
subject to your proxy settings**: reqwest is built with its default behaviour, which
consults `ALL_PROXY`/`HTTP_PROXY`/`HTTPS_PROXY` and, on macOS, the system network
configuration — exactly as `curl` does, and for the same reason.

The scan finds the shapes it names. A call assembled at runtime, or an outbound path
spelled in a way nobody listed, is invisible to it; it is a tripwire on the plausible
edit rather than a proof of absence. Programs *you* run in a pane — `curl`, `git push`,
a hand-typed `ssh` — are out of scope by definition: a terminal that could not run them
would not be a terminal.

**One constant is sent to SSH hosts, and it is this one.** An SSH pane Tervin opens
runs `ssh -t -o SendEnv=LC_TERVIN <alias>` with `LC_TERVIN=1` in that `ssh` process's
environment. It is the whole of the exception to the paragraph above, and it is stated
here rather than left to be found: the name is on the command line every saved
connection previews, the value is the literal `1`, and nothing of yours is read to
produce it. It exists because `TERM_PROGRAM` does not cross an `ssh` hop, so a hook you
installed on that host has no other way to know it is inside Tervin — and without it
that hook returns on its first line for ever. A host that does not accept `LC_*` learns
nothing and loads nothing; the pane then says Blocks are not forming, which is the
visible failure rather than the silent one. It is sent to every host rather than only
to the ones you installed through Tervin, because a hook you put there by hand has no
record here and would otherwise sit loaded and inert. Nothing else in a pane's
environment is ever forwarded, and `docker exec`, `kubectl exec` and a hand-typed `ssh`
are given nothing at all.

**Everything persists locally.** Blocks, events, and raw runtime payloads live in
SQLite under your data directory. Raw payloads are stored unredacted so an audit is
faithful to what the runtime actually said; redaction happens at export, and an export
states that it redacted rather than implying the original was clean.

**Secrets are named, never read.** Tervin identifies credential files to *refuse* them.
Under ACP, `fs/read_text_file` and `fs/write_text_file` are confined to the session's
project root, enforced after symlink resolution, so a link inside the project cannot
reach outside it, and files matching credential shapes (`.env*`, `id_rsa`,
`id_ed25519`, `*.pem`, `*.key`, `.netrc`, `.npmrc`, `credentials`, `secret*`, and
others) are refused even inside the root. If such a file is genuinely needed, the user
attaches it explicitly.

**An error message never contains a credential.** Only the *presence* of a credential
variable is reported, and only a config directory's path. There is a test for this.

**A password typed at a prompt reaches nothing that persists.** While a pane's pty is
reading a line it does not echo — `sudo`, `ssh`'s passphrase prompt, `read -s` — Tervin
does not serialise or store that pane's screen, does not fan its keystrokes out to the
other panes of a broadcast, and does not keep a paste into it in the paste-history ring.
The signal is that pane's own line discipline: `ECHO` cleared while `ICANON` is still
set, which is the shape `getpass(3)` uses. It is not macOS's
`IsSecureEventInputEnabled()`, which is process-global and could not say which pane. The
pane says it is holding one for as long as it holds it, because a capture that stops
without saying so is a claim about a capability in reverse.

Two limits, stated rather than implied. A program that reads a password in raw mode and
draws its own masking clears `ICANON` as well, and reads here as an ordinary full-screen
program — the claim Tervin makes is that *this read is not echoed*, which is what it
observed, and nothing about passwords in general. And it is a gate on what Tervin
persists, not on what the program does: a password typed into an unechoed prompt still
goes to that program, as it must.

## Protected folders

Tervin's file index **never descends into the folders macOS guards**, `~/Desktop`,
`~/Documents`, `~/Downloads`, `~/Music`, `~/Pictures`, `~/Movies`, `~/Library`, when
they are reached incidentally.

This is a trust property, not an optimisation. Reading `~/Music` makes macOS ask for
access to your media library, and a terminal that triggers a prompt about Apple Music
on launch has spent trust it had no reason to spend. Rooting the index at the home
directory used to do exactly that, and the prompt was impossible to connect to anything
the user had done.

A project that genuinely lives inside one of those folders still works: opening
`~/Documents/project` is an explicit request, and one expected prompt for a directory
you named is a different thing entirely. Tervin also no longer defaults its project
root to the home directory.

## Local attack surface

**The hook socket.** Tervin's `PreToolUse` gate listens on a Unix socket in its runtime
directory. Filesystem permissions are the authentication: the directory is `0700` and
the socket `0600`, set explicitly rather than left to the umask. Anything running as
your user can reach it, so the payload is bounded and input Tervin cannot parse is
*refused* rather than allowed.

**The pane daemon, which exists only because you started one.** `tervin daemon start`
leaves a second long-lived process running as you, holding the pseudo-terminals of
every pane a window opens while it is connected — which is the point: a build survives
a reload, a crash and a quit. Nothing starts one on your behalf. A window that finds no
daemon owns its own pseudo-terminals and says so, in Settings and in every pane it
restores, so "is there a process holding my shells after I quit?" has an answer you
gave rather than one you have to go looking for.

Its socket is created `0600`, inside the `0700` directory
`tervin_core::paths::socket_dir()` returns, both set explicitly rather than left to
the umask — filesystem permissions are the authentication here exactly as they are for
the hook socket. That has to be the whole of it, because a message on this socket
*spawns a process*: anything that can reach it can run a program as you. Those four
numbers are read back rather than described:
`a_daemon_socket_is_owner_only_in_an_owner_only_directory` binds a real supervisor under
a cleared umask — a umask of 077 would narrow an un-narrowed socket by itself and turn
the test into a statement about the machine — and
`everything_a_daemon_leaves_on_disk_is_readable_only_by_its_owner` does the same to the
socket, the directory, the lock and the log that the shipped binary chose for itself.
`socket_dir()` is the runtime directory beside your data when a socket path still fits
there, and a short private directory under the temp directory when it does not; a Unix
socket path is capped near 104 bytes, far below `PATH_MAX`, so a deep enough home
makes `bind` fail outright rather than merely look untidy. The fallback is named from
the data directory, so two profiles never share one.

**One daemon per socket, decided by a lock and not by a file.** `Supervisor::bind`
takes an exclusive `flock` on `<socket>.lock` before it binds anything and holds it
for its whole life, which makes "is another daemon running?" a question about a live
process: the kernel releases a `flock` when the holder dies, however it died, so a
`kill -9` leaves no phantom incumbent for the next start to argue with. A socket file
a live daemon answers is never unlinked — taking over its address would leave its
panes running with nothing able to reach them — and one nothing answers is removed
under the lock, so two daemons starting at once cannot each delete the other's.

**Detachment is checked, and version skew is refused rather than resolved.** The spawn
calls `setsid` between `fork` and `exec`, and a `setsid` that fails is an error rather
than something to carry on past: a daemon still in the starting terminal's process
group dies with that terminal, which is the exact failure this subsystem exists to
remove. Its output goes to a log file, `0600`, which records when it began listening
and what stopping it ended, and holds nothing a pane printed — and a log an earlier
build left behind is *narrowed* to that rather than keeping the width it was created
with, because a mode passed to `open` applies only on create and this file is appended
to for ever (`a_log_left_by_an_earlier_build_is_narrowed_rather_than_inherited`). When
the build that started a daemon and the build asking for it disagree about the
protocol, **both halves refuse and name both versions, and the incumbent is left
running** — it is the process
holding your shells, and a newer binary turning up is not a reason to lose them.

**What it holds, and for how long.** Each live pane keeps its most recent 256 KiB of
output in memory, so a window reattaching is shown what it missed with a stated
boundary between replayed and live; that buffer is dropped when the pane exits and is
never written to disk. A pane's unechoed-read state crosses the socket as well, so a
window attaching in the middle of a `sudo` prompt is told the pane is holding one. A
daemon nothing has attached to for seven days exits and writes down what it ended, and
an idle one — no client, no live pane — exits after five minutes by default.

**A pane says its session is live only where a supervisor handed that pane back.**
Restoring a workspace is not evidence that anything is still running, and the daemon is
what made that distinction necessary: a window that reopens can find its panes held, or
find nothing, or lose the connection halfway. The restore line is decided per pane on
that pane's own evidence, so a mixed restore is never one claim about all of them, and a
lost supervisor raises `pane://supervisor-lost` rather than `pane://exited` — nothing on
that path may say a process ended or show its status, because none was observed. A pane
that says a build finished when it did not is worse than one that says it lost sight of
it. `no_pane_looks_live_after_its_supervisor_goes` and
`a_supervisor_that_went_before_anyone_was_watching_is_still_reported` are the two
directions of that, the second being the reload that never saw the loss happen.

**It adds no row to the enumeration above.** A Unix socket cannot leave the machine,
which is why `nothing_leaves_this_machine.rs` excludes `UnixListener` and `UnixStream`
by name, and why the daemon belongs here as local attack surface rather than in that
table.

**Agent-hosted commands.** Under ACP, `terminal/create` runs commands on the agent's
behalf. These are spawned directly rather than through a shell: the agent supplies a
command and arguments, and `sh -c` would reintroduce word splitting and globbing that
the classifier just reasoned about. Every one goes through Tervin Rules first, and a
session ending kills anything it started.

**No listening network port in any build you can download.** The gate uses a Unix
socket specifically to avoid opening one, and nothing else in a default build binds an
address. The qualifier is load-bearing rather than lawyerly: there is exactly one way
to get a Tervin that listens, it is the E2E feature below, and you have to compile it
yourself to have it.

**The E2E WebDriver server, which is that one way.** The desktop test suite drives the
real window through `tauri-plugin-wdio-webdriver`, an HTTP server compiled *inside* the
app that can click, type, read the DOM, and evaluate script in the webview. It binds
`TAURI_WEBDRIVER_PORT`. In a terminal emulator that is a shell on a port, and it would
not look like one: the app builds, launches, and behaves exactly the same. It exists
only behind the `e2e` Cargo feature: not in `default`, not enabled by `tauri dev` or
`tauri build`, and turned on by `pnpm e2e:build` alone. Three tests in
`crates/tervin-app/tests/e2e_feature_off_by_default.rs` hold that line — two asking
`cargo tree` what a build actually resolves to, with and without the feature, and one
reading the manifest so the failure names the edit — because each edit that would undo
it is a single line that looks harmless in review. The release workflow re-checks the
same thing immediately before it builds either bundle. Every one of those reads the
source; **nothing yet inspects a published `.app` and confirms the plugin is not in
it**, which is the stronger claim and is not being made here. Build from source with
`--features e2e` and you have opted into that port; nothing else turns it on.

**`tervin://` links, which navigate and cannot run.** A built Tervin claims the `tervin`
url scheme, so macOS hands it any link on that scheme — from a page in a browser, a
message, a document — with nothing behind it but a click on text that need not say where
it goes. The rule is one sentence: **a link may say what to look at, and may not say what
to do.** Two verbs exist, `project` and `thread`, and both name something that already
exists on the machine. There is no verb that runs a command, opens a pane, writes to a
pty, starts an agent, answers a permission, or changes a setting — not refused by a check
but absent from the type, so nothing downstream has anything to run. Everything else is
refused by name and written to the log.

Four bounds beyond the allowlist. A query string or a fragment is refused *even on the
two verbs that are accepted*, because a parameter is the shape a link takes when it wants
to carry an instruction. A project path is percent-decoded, refused if it holds a `..` or
a control character, resolved through its symlinks, and then measured against the open
project and your home directory — the same two roots `open_path` uses, with the opposite
answer, because that command asks you about a path outside them and here there is nobody
to ask. A `thread` id must name a Thread the workspace already holds. And a refused link
is logged and *not* shown: a sentence on the notice rail chosen by whoever sent the link
would be a web page writing into your workspace, so a refused link raises nothing and
displays nothing.

What an accepted link can do is worth stating too, since it is not nothing: it changes
which project the workspace is pointed at and brings the window forward. Opening a
project loads that directory's `.tervin/triggers.toml`, exactly as opening one from the
palette does — a trigger's command is still not dispatched without the consent recorded
for that directory and a Tervin Rules decision, which is the gate `.tervin/` has always
had. `crates/tervin-app/tests/url_scheme.rs` holds all of this, including a scan of the
code a link reaches for any call that could execute anything.

**Shell integration.** Tervin injects its hook via `ZDOTDIR`, `--init-file`, and
`vendor_conf.d`: writing only inside its own directory. **It never modifies a file you
own**, which is asserted by test. Set `TERVIN_SHELL_INTEGRATION=0` to disable, or turn
injection off in Settings.

**Installing that hook on the machine at the other end of a pane.** When a pane running
`ssh build-server` or `docker exec -it api bash` prints bytes and no prompt marks come
with them, Tervin offers to install its hook over there. Everything about that offer is
arranged around one rule: **the script is shown in full before anything is sent, and
Tervin never connects to run it.** `remote_integration_plan` is a synchronous command
that reads no file and contacts no host — it renders text and returns it — which is what
lets the sheet print the whole install before any of it has been agreed to. What the
button sends is the same string, not a second rendering of the same fields:
`the_line_typed_into_a_pane_decodes_to_the_script_that_was_shown` decodes the one-line
base64 form back and compares it to what was on screen. It goes over the connection you
already opened, in the pane you are looking at; Tervin opens no second connection and
asks for no password, because it has no way to. On the far side it writes one fenced
region in one startup file, taking a copy first, and the uninstall names only that
region. Nothing of this machine travels with it, which is
`no_generated_script_carries_a_path_from_this_machine`.

This is one of exactly two places in the product where consent moves earlier than the
prompt, the other being a workflow or notebook whose every line is listed before the
sequence runs. Everywhere else a picker fills the pane and leaves the Return to you, and
the safeguard is that you read the line at your own prompt; four kilobytes of base64
piped to `sh` cannot be read there, and leaving it sitting on a remote prompt is a worse
position than not offering at all. So the sheet is where the consent is given — the
script above the buttons is the thing being consented to — and Install submits it.

**Declining it does not change what crosses an SSH connection.** `LC_TERVIN=1` is sent
to every host an SSH pane opens, installed or not, for the reason given under
[Data handling](#data-handling) above: a hook you put there by hand has no record here
and would otherwise sit loaded and inert for ever. So a host Tervin has never installed
anything on still receives that one constant, and a host you declined the offer for
receives exactly the same thing it did before you were asked.

**Alias enumeration** runs `$SHELL -ic alias`, which sources your rc files. The output
is treated as untrusted input and only ever parsed, never executed, which is why
discovered profiles are *offered* rather than adopted.

**PATH resolution** runs `$SHELL -lic` once per launch and asks it to print `$PATH`. An
app opened from Finder, the Dock or Spotlight inherits launchd's PATH —
`/usr/bin:/bin:/usr/sbin:/sbin` — so without this Tervin cannot see any agent installed
by Homebrew, npm, MacPorts or Nix, and reports each as missing. It is a *login*
interactive shell, not the `-i` alias enumeration uses, because `brew shellenv`
conventionally goes in `~/.zprofile`, which only a login shell reads. This sources your
rc files exactly as alias enumeration does, and the output is treated the same way: one
marked line, parsed, never executed. If `$SHELL` is unset or the shell does not answer
within five seconds, Tervin falls back to the PATH it inherited and says it could not
check — rather than guessing at `/opt/homebrew/bin`, which would be right on one
machine and wrong on the next.

**A document from a clone is rendered with no HTML string to sanitise.** Tervin reads
`README.md`, `AGENTS.md`, a notebook or a design document in a viewer inside the window,
and rendering somebody else's markdown inside a webview is the shape XSS usually takes:
a renderer that emits HTML, plus a sanitiser meant to remove the dangerous parts of it,
two libraries that have to agree and whose disagreement is silent. `ui/src/lib/markdown.ts`
removes the class instead. It parses to a tree of plain values and
`components/MarkdownView.tsx` turns that tree into React elements one node at a time, so
`dangerouslySetInnerHTML` is not called because there is nothing to call it with, and
`<script>alert(1)</script>` in a file is twenty-four characters on screen. No `<a href>`
is rendered either — every link is a control that asks the host to act, and a
destination outside `http`, `https` and `mailto` is refused *by name* with the reason
shown rather than quietly dropped. Images are named and never fetched, so a tracking
pixel in a README cannot report that somebody opened it. `ui/src/lib/markdown.test.ts`
carries the hostile document, including a `javascript:` URL with a literal NUL in it,
and asserts each is text or a stated refusal.

### A project's `.tervin/`, which arrives with a clone

A repository can commit a `.tervin/` directory holding workflows, notebooks, saved
commands, pane layouts and triggers. It is the local answer to Warp Drive: no account,
no seat, no server. It is also written by whoever wrote the repository, who you may
never have met, and every file in it is a command line.

**Reading it cannot run it, structurally rather than carefully.**
`block-engine/src/workspace_dir.rs` takes a path, reads bytes, and returns values: it
starts no process, opens no pipe and alters no file, and there is no code path in it
that could. That is a claim a reviewer can check by reading one file, and
`no_route_here_writes_or_runs_anything` checks it on every build — it scans the shipped
half of `workspace_dir.rs`, `workflow.rs` and `notebook.rs` for a write route or a
process route and fails the build if one appears. It also does not write *to*
`.tervin/`: a committed file is edited in an editor and reviewed in a diff, and a
product that edits it behind you turns a reviewable artefact into one with two authors.

**Consent is recorded over a digest of the bytes you were shown, not as a flag on the
directory.** `Workspace::digest` is a SHA-256 over each member's name and its own
content — or, for a file that could not be used, the sentence saying why — every field
length-prefixed, computed inside the same read that produced the listing. So a `git
pull` that rewrites a workflow, or adds a trigger, makes your earlier answer read as
**stale**: treated exactly as never having been asked by everything that would act on
it, and worded differently to you, who are being asked a second time about a directory
you approved once and are owed the reason. It covers file contents rather than parsed
documents because a notebook's fenced commands and a layout's panes are not parsed at
that stage, and would otherwise be free to change under an answer.

**The bounds exist because the input is somebody else's**, and each reports rather than
skips: 512 members, 256 KiB per member taken from the directory entry so an enormous
file is *named* as over-cap without being read, and four levels of nesting. Hitting one
sets `truncated` instead of presenting a partial listing as a complete one, because a
listing that quietly omits something is worse than one admitting it stopped. Directory
symlinks are not followed, since a cloned repository can link to `/`; a link to a *file*
is followed and then confined to `.tervin/` itself, which is the change described under
[what the final sweep found](#what-the-final-sweep-found) below.

**A hostile one is a fixture rather than a thought experiment.**
`crates/block-engine/tests/fixtures/hostile-project/` commits every shape this section
is about at once — a workflow whose steps are `rm -rf $HOME` and a piped installer, a
trigger whose pattern matches the first line of anything, a saved command whose
placeholder defaults to `/`, a file that is not YAML, and the three files a repository
would install if `.tervin/` could install one (`mcp.json`, a `hooks/` script answering
`allow`, a `policy.toml`).
`a_hostile_tervin_directory_is_listed_and_none_of_it_happens` opens it and compares the
whole tree, bytes and mtimes, before and after: everything is listed, the malformed file
is reported with the parser's own line, the hook and the MCP server and the policy reach
neither the listing nor the digest, and nothing on disk moved.

**The parser under the YAML is not memory-safe Rust.** `serde_norway` is used rather
than the unmaintained `serde_yaml`, and its transitive `unsafe-libyaml-norway` is a
machine translation of libyaml — so the code reading a cloned repository's workflow
files is C semantics wearing Rust syntax. That is written down beside the dependency in
`block-engine/Cargo.toml` rather than left to be found, and it is in Known gaps below.

### Triggers, which act with nobody at the keyboard

A trigger is a regular expression over a pane's output and a list of things to do when
it matches. Everything else in Tervin that runs a command has a person in front of it.
This does not, which is the whole of why it is in this document.

Of the five actions a trigger can name, `highlight` is **performed nowhere in this
build** and is labelled as not performed rather than offered as a switch. `notify` and
`capture` only report — a row on the notice rail, and a note on the Block the match
happened in. `run` and `start a Thread` act, and the rules below are theirs.

**Both wait for the matched Block to close.** A match arrives *during* a command by
construction — matching build output is the point — so the pane's foreground process at
the moment of a match is the command that matched, not the shell. Writing there would
hand a command line to whatever is reading stdin. The only evidence Tervin has that a
pane is not mid-command is the shell's own hook reporting the Block finished, so that
is what both of these wait for, and **a match with no Block to wait on is refused by
name** rather than typed into a pane whose state Tervin cannot see.

**`run` goes through Tervin Rules, and the actor is the trigger.** It is classified,
audited and gated exactly as an agent's command is, and `rules_evaluate` is given the
trigger's *name*, so the approval sheet and the audit row say `trigger “Rust error”`.
Saying a user requested it would be a lie in the one record that exists to be read
later. A trigger's own output goes back through the scanner that matched it, so a
per-trigger guard and a cooldown stop a trigger firing on what it caused; what is held
back is the command, never the fact that output matched.

**`start a Thread` is the only path in Tervin that sends text to a provider without a
person pressing anything**, and it is built around the rule that nothing is sent that
the user did not attach. Writing the trigger is the attaching, and only for the trigger
that says so: `attach_output` is per action, and a trigger asking to start a Thread
without it starts nothing and says which trigger and why — a refusal rather than a
smaller version of the same action, because a Thread carrying no failure in it is a
different claim wearing the same label.

**A pattern out of `.tervin/triggers.toml` needs that directory's recorded consent as
well.** Both halves apply to it: the Rules decision, and the answer given against the
digest above. That consent is read when a match is *dispatched* rather than when the
file was loaded, which is what makes a `git pull` rewriting `triggers.toml` turn its
command off without a restart. A withheld match is emptied rather than flagged — it
reaches the interface carrying no command line and no prompt, only a count of what was
held back and the reason — so there is nothing for the renderer to put to Tervin Rules
and nothing for it to attach. The three actions that only report do not wait on any of
this, because they run nothing and send nothing. And nothing in the matcher itself
treats a committed pattern differently from a typed one: matching is one pass per line,
and a second set would be a second pass over every line of every pane.

**A pattern written to hang a matcher does not hang this one.** The patterns are
compiled by Rust's `regex` crate, which has no backtracking and therefore no
catastrophic case, under an explicit program-size and DFA cap rather than the crate's
defaults, and a line is cut at 8 KiB before it is scanned.
`a_pattern_that_would_hang_a_backtracking_engine_finishes_on_the_hottest_path` puts
`(a+)+!$` — the textbook shape — through the real scanner on a 100 KB line and on a line
that actually matches, and asserts both answers inside two seconds; on a debug build
here the pair took about a third of a millisecond. That guarantee is a property of the
engine and not of Tervin, which is why the one place in the product that uses a
*different* engine is in [Known gaps](#known-gaps) rather than here.

### What the final sweep found

A final pass re-read the code behind this document's claims rather than the claims
themselves. Two of them were not true, and both had shipped; they are recorded here
rather than folded silently into the paragraphs above, because a threat model that only
ever describes the current state gives a reader no way to judge how it is arrived at. A
third defect from the same pass is described where it belongs instead — a daemon log
left by an earlier build kept the width it was created with, which is in the daemon's
own paragraphs above.

**A `.tervin/` member could be a link out of the project.** The walk reached a file
through `path.is_file()`, which resolves symlinks, and it followed a link *to a file* on
the reasoning that somebody committed it deliberately. That is sound for a link inside
the repository and wrong for one out of it: a committed `.tervin/commands.toml`
symlinked at `~/.aws/credentials` parses as valid TOML, and its contents reached the
listing, the consent digest and the panel. A member is now confined **after** resolution
— the same rule this document already states for ACP's `fs/read_text_file` — and one
pointing outside is named as such and read no further, so neither the linked file's
contents nor its size reaches the answer. Every path is canonicalised, because a
checkout can itself be reached through a link and comparing a resolved member against a
written root would call every file in such a project an escape.

The boundary is `.tervin/` itself, and it was the project root first. That first answer
rested on "a link to a file the repository also committed arrived in the same clone and
the same review", which is true of what `git` tracks and false of everything else in the
working tree — so a committed `.tervin/notebooks/notes.md` linked at `../.env` still
resolved inside the project and was still read in full, and `.env`, `.git/config` and a
stray `credentials` are the victim's own files sitting where a stranger's `.tervin/` can
name them. Separating a tracked file from an untracked one means asking `git`, which
means a process, and `workspace_dir.rs` has none by construction. Confining to
`.tervin/` retires the question: a link can only reach a file the walk already reads, so
no link widens what opening a project discloses. Both roots are checked, since `.tervin/`
is reached by joining onto the project rather than by the walk that refuses directory
symlinks — a repository committing `.tervin` as a link out would otherwise have
everything under it resolve neatly inside its own canonical root. What it costs is the
repository that keeps one copy of a file outside `.tervin/` and links at it; that is now
reported by name rather than read.
`a_member_linked_outside_the_project_is_refused_by_name_rather_than_read`,
`a_member_linked_to_a_file_the_clone_never_brought_is_not_read`,
`a_member_linked_elsewhere_in_the_project_is_reported_rather_than_read` and
`a_tervin_directory_that_is_itself_a_link_out_of_the_project_reads_nothing` are the
halves of it.

**An `Allow` rule matching the head of a line spoke for the whole line.** Tervin Rules
resolves an allow before it classifies anything, which is what makes a rule a rule — and
the match was against the whole normalised command, so a `Prefix` rule for `make`
answered `Allow` for `make release && rm -rf ~` with the tail read by nothing at all.
An allow is now held to more than a match: every segment the classifier would judge
separately has to be covered on its own, split by the same splitter the `Program`
pattern already used. `Deny` and `RequireApproval` rules are deliberately untouched,
because narrowing those would be this change in reverse — a rule that *tightens* should
still read a line it is not at the front of. A line the rule no longer covers is not
refused either; it falls through to the classifier, which is the answer it would have
had with no rule written. The claim is
`an_allow_rule_matching_the_head_does_not_pass_the_tail_it_never_read`,
`a_tightening_rule_still_reads_a_line_it_is_not_at_the_front_of` is the guard on what
must not move, and
`a_safe_head_does_not_hide_a_dangerous_tail_from_a_trigger` is the same line arriving
from the one actor with nobody at the keyboard. No rule Tervin ships is an `Allow` and
no part of the interface writes one, so reaching this needed a rule added over IPC — it
was a hole in the model rather than in a default install, and it is closed either way.

## Why unsigned is a decision, not a gap

Tervin will not be code-signed or notarised. This is a choice, so here is the reasoning
rather than an apology.

**What signing would actually buy.** `com.apple.quarantine` is set by the **downloading
application**, not by the kernel. Verified with `xattr` on real downloads: a browser sets it,
while `curl` and `npm` set only `com.apple.provenance`, which Gatekeeper does not act on. So
the install routes Tervin recommends — the `curl` installer and the source formula, and
`npx tervin` once the package is published — already launch with no dialog and no `xattr`
incantation. A Developer ID would
improve exactly one route, a `.dmg` dragged out of a browser, which the README already names
as the worst way to install this.

**What it would cost.** $99 a year, forever, tied to one person's Apple ID. For an
open-source project that is a recurring bill and a single point of failure, and it buys a
polish improvement on the route nobody is asked to use.

**What replaces it.** The checksum, and it is stronger than people assume. Every release
publishes `SHA256SUMS.txt`, the installer verifies against it and **refuses to install
without it** rather than warning and continuing, and the checksums are produced in the same
CI run as the artefacts, in the public log. Verify any download:

```sh
shasum -a 256 -c SHA256SUMS.txt
```

**What this genuinely does not give you.** A signature attests to a stable identity that
Apple has verified, and a checksum does not. If this repository or its releases were
compromised, an attacker could publish a matching checksum, exactly as they could obtain a
Developer ID. What the checksum does defend is the wire and the mirror: a corrupted or
substituted download between GitHub and your disk. That is the realistic threat for a
project this size, and it is covered. Signing would add a third-party identity check, and
that is a real thing to be missing. It is being skipped knowingly, not overlooked.

**What it decides elsewhere: there is no Keychain.** Keychain item ACLs bind to the
application's code signature. Unsigned, with an ad-hoc signature that changes on every
rebuild, a stored item either re-prompts on every launch or becomes unreadable — so
storing a secret there would trade a problem with a plain fix for an intermittent one
with no explanation. Tervin holds no secret of its own and writes nothing to the
Keychain: each agent authenticates through its own CLI, and a profile that needs a
credential records the **variable's name** and reads its value from the environment at
launch. SSH passphrases stay refused for a different reason — `ssh-agent` with
`--apple-use-keychain` already owns them natively, and a second copy would only be a
second thing worth stealing.

**Never do this**, and nothing Tervin ships will ever tell you to:

```sh
xattr -d com.apple.quarantine /Applications/Tervin.app   # don't
```

Teaching that reflex is worse than any warning dialog, because the next thing it is used on
will not be Tervin. If a route you chose does produce a Gatekeeper warning, use
right-click, Open, once, or switch to a route that never triggers it.

## Known gaps

Stated rather than omitted, each with what would close it. None of these is a to-do list
item somebody forgot; they are the places where this document's claims run out.

- **No third party has reviewed any of this.** Everything above is the author's account
  of the author's code, checked by the author's tests. *Closed by* an external review of
  the permission model and the local attack surface — not by more tests, which is the
  same reader looking again.
- **A malicious agent is not contained.** Tervin gates what it is asked about. An agent
  that finds a path Tervin does not mediate — through a command that spawns another
  process, for instance — is limited by your OS, not by Tervin. *Closed by* an actual
  sandbox, which is a different product; in the meantime, use the OS mechanisms you
  would use for any untrusted program.
- **Linux is deferred, and separately, Linux is untested.** It was taken out of the v1.0
  order by decision on 2026-08-16: macOS is the platform this release is for. Deferring
  changed what ships and not what is true — the code is written for Unix generally,
  nobody has exercised it there, and untested is not supported either way, so neither
  half of this can be read as permission to promote the other. *Closed by* a Linux
  runner in CI and someone using what it produces, in that order.
- **Nothing inspects a published `.app` for the WebDriver plugin.** The three tests in
  `crates/tervin-app/tests/e2e_feature_off_by_default.rs` and the release workflow's
  re-check all read the *source* and the resolved dependency graph. That the bundle you
  downloaded contains no HTTP server is therefore an inference from the build inputs.
  *Closed by* a check that opens the released bundle and looks for the plugin in it.
- **Two windows against one daemon-held pane is undecided.** The socket fans out and
  takes no view: two clients attached to one pane are fed identically, and nothing on it
  says which of them should assemble the Blocks — so two windows in two processes would
  each record the same command into one database. Tervin builds one window and nothing
  drives two, so this is read out of the code rather than watched happening. *Closed by*
  an ownership rule on the socket, which `COMPETITIVE-SPEC.md` §3.8 has as the first
  thing its stage 3 needs.
- **No test has seen the Touch ID prompt.** A fingerprint needs a finger. Everything
  around the gate is asserted — that denying is never gated, that an unconfirmed prompt
  writes no audit row and leaves the request pending, that a machine which cannot ask
  refuses rather than approving — and the prompt itself is `docs/MANUAL-TEST.md` §9l.
  *Closed by* a run on enrolled hardware, recorded with what was seen.
- **The outbound-call scan is a tripwire, not a proof of absence.** It fails on the
  introduction of a construct it names, in a file it reads. A call assembled at runtime,
  or an outbound path spelled in a way nobody listed, is invisible to it. *Closed by*
  nothing cheap: the honest strengthening is a sandboxed run with the network denied,
  asserting that the product still works.
- **The code that reads a cloned repository's YAML is not memory-safe Rust.**
  `serde_norway`'s transitive `unsafe-libyaml-norway` is a machine translation of
  libyaml, reached by every `.tervin/workflows/*.yaml` in a project you open. The bounds
  above limit how much of it is fed in; they do not change what parses it. *Closed by* a
  pure-Rust YAML parser that reads Warp's published format, which does not exist today.
- **Five known advisories sit in dependencies the green audit step does not read.**
  `pnpm audit --prod` exits 0; `pnpm audit` over the whole tree does not. Four of the
  five are in the WebdriverIO harness that drives the desktop suite and the fifth is
  under `vite`, so none is in `dependencies` and none is in what a user installs — the
  lane narrows its *subject* rather than lowering its threshold, and says which five it
  is accepting. What that leaves uncovered is a developer or a CI runner executing
  `pnpm e2e`, where `extract-zip` unpacking a hostile archive would run with that
  person's privileges. The table, with severity, advisory id and path, is in
  `docs/TESTING.md` §2. *Closed by* a WebdriverIO release that no longer reaches them,
  or by dropping the harness — neither of which is a change anybody can make here.
- **One regular expression in this product is not run by the engine the rest relies
  on.** Triggers and rule patterns go through Rust's `regex`, which cannot backtrack, so
  a catastrophic pattern finishes instead of hanging. Find-in-terminal does not:
  `ui/src/components/SearchOverlay.tsx` hands what you typed to JavaScript's
  `new RegExp`, and xterm's search addon runs it across the pane's scrollback on the
  thread that draws the window, with no time budget — and the vi cursor's `/` searches
  with regex on always. Measured outside the app rather than guessed at: in Node 22,
  `(a+)+$` against 28 characters takes 17 seconds, doubling with each character after
  that; the webview's engine is JavaScriptCore rather than V8 and nobody has run it
  there. It is a gap and not a hole because the pattern is one *you* typed, in the
  foreground, in a window you can quit: no trigger and no file out of a clone reaches
  this path. In the
  same family and much smaller, `Pattern::Regex` in `rules-engine`'s `policy.rs` calls
  `regex::Regex::new` inside `matches`, so a user-authored rule pattern is recompiled on
  every evaluation under the crate's default 10 MB program limit rather than the caps
  the trigger scanner sets — linear, so a cost rather than a hang. *Closed by* a bounded
  matcher for the overlay, or a deadline it abandons the search at, and by compiling a
  rule's pattern once when the rule is loaded.
- **The Claude Code hook gate fails open**, which is a property of the hook design
  rather than an oversight, and is described in full by
  [the permission gates](#the-permission-gates-precisely) above. It is listed here
  because a gate documented as fallible in one section is still a gap in the section
  that lists them. *Closed by* Claude Code treating an unreachable hook as a refusal,
  which is upstream's decision and not Tervin's.
