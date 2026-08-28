# Security

> **In development, and that matters here.** Tervin v1.0.2 is released, but nothing here
> has been used in anger: this threat model has been tested against the suite and against
> nothing else. Two specifics worth stating plainly:
>
> - **Every release build so far is unsigned and unnotarised.** So **the checksum is the only
>   thing vouching for a binary**, which makes verifying it against `SHA256SUMS.txt` not a
>   formality but the actual security boundary. The installer script and the npm package both
>   verify it and refuse to install without it; a manual download is on you. That was a
>   decision and is no longer one: the release workflow gained a signing and notarisation path
>   on 2026-08-27, and it stays inert until the secrets exist, which they do not yet. Nothing
>   about a build you can download today has changed. What a signature would and would not
>   have added is in [Why unsigned](#why-unsigned-was-a-decision-and-what-changed) below.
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
for.** With `security.touch_id_high_risk` set — the switch in Settings › About › macOS —
Tervin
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
asserted by `crates/tervin-app/tests/approval_decision_path.rs`, and the prompt itself
has not been driven by anything.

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
| `tervin-app/src/update.rs` | GitHub's releases API — `api.github.com` — when you press Check now in Settings → About, and only once you have turned the check on there. The switch ships off, and the stored consent is read before any connection is opened, so the off state sends nothing at all. This is the one destination in this table that Tervin chose rather than you, which is why it is the one behind a consent. That host is also where the request *lands*, not only where it is sent: a redirect is followed while it stays on the same host and scheme, and one that leaves either is refused with the host it pointed at named in the failure. reqwest's own default is ten hops to anywhere, which would have made this row a statement about the first one. | A bare `GET` for this repository's latest release, with no body. The one header beyond the defaults is a User-Agent naming Tervin and its own version, which GitHub requires of any API caller. The reply becomes a sentence naming both versions and the upgrade command for the route this copy came through — or all the routes, when that cannot be told. Nothing is ever downloaded for you: an unsigned app replacing itself is a security decision nobody has made, and this check does not make it. |
| `tervin-app/src/connection_profiles.rs` | The host behind one of your `~/.ssh/config` stanzas, when you press Start on that stanza's declared forwards in Connections. This is your own `ssh`, resolved through the same PATH answer every spawn uses, running `ssh -N -o ExitOnForwardFailure=yes <alias>` — the command the control previews. | Nothing of Tervin's. `-N` runs no remote command, and unlike a pane this spawn adds no `SendEnv`, so not even `LC_TERVIN` crosses. What moves through the connection afterwards is the traffic your own programs put through the forwarded ports. |
| `session-manager/src/sshd_fixture.rs` | Nowhere off this machine, and nothing in a build you can download: this is the throwaway `sshd` the test suite stands up, compiled only behind the `sshd-fixture` cargo feature, which only dev-dependencies enable. The listener binds `127.0.0.1`, and the `TcpStream` beside it is the startup wait asking that same loopback port whether the daemon is ready. | Nothing. The connections through it are the test suite's own ssh sessions, made and torn down inside one test run, authenticated by a key that exists for minutes inside a temporary directory. Both halves of that are observed rather than intended: `the_sshd_fixture_is_switched_on_only_from_a_dev_dependency` reads every manifest in the workspace and fails if the feature is switched on from anywhere but a dev-dependency, and `a_dropped_sshd_fixture_leaves_no_listener_and_no_key_behind` stands one up, runs a real ssh session through it, drops it, and requires the loopback port to refuse and every key it wrote to be gone. |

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

**The desktop lane runs in CI, and that is now observed rather than hoped.** It had
never been read: the suite drives the real window through a WebDriver server compiled
into the app, and whether a GitHub runner would give that process a session in which a
window could be created and painted was a question nobody could answer by reasoning. On
2026-08-24 the first run opened a window on `macos-14` and executed 49 scenarios,
including the permission gate against the assembled application. What does *not* run
there is the three specs that depend on the display: the two that compare a frame against
a committed picture — the baselines were taken on a 2x display and the runner reports 1,
so every comparison refused, correctly and by design — and the one that drags a divider
and asserts where it lands, which passes locally, fails on the runner, and is excluded
with that stated rather than explained. A claim about a display is checked on a display
that can hold it, and the rest of the lane is what CI proves.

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

### Driving Tervin from outside it

Two routes let a program that is neither you at the keyboard nor an agent in a Thread
ask Tervin for something: a Unix socket, which the `tervin ctl` command speaks, and the
AppleScript dictionary a built app declares. **Both are behind one switch — Settings ›
Bridge › External control — and it ships off.**

"Off" means a different thing on each, and the difference is why the switch has to be
read twice. While it is off nothing is bound, so there is no socket to connect to and
`tervin ctl` says so — naming both reasons, because "not running" and "switched off"
are the same absent file from outside. The Apple event handlers cannot work that way:
they are registered once at launch and macOS goes on delivering to them for the life of
the process, so each verb asks the setting itself and refuses in words that name the
switch. Until that check landed, `new tab` was a second and ungated door onto the code
the socket serves while Settings said the surface was off.
`the_ctl_socket_does_not_exist_until_the_setting_turns_it_on`,
`a_new_tab_a_script_asks_for_is_refused_until_external_control_is_switched_on` and
`a_run_workflow_a_script_asks_for_is_refused_until_external_control_is_switched_on` are
what hold it, one per transport and verb.

**Filesystem permissions are the whole of the socket's authentication.** `ctl.sock` is
created `0600` inside the `0700` directory `socket_dir()` returns, and the bind sets
both rather than inheriting them:
`the_control_socket_is_owner_only_in_an_owner_only_directory` removes that directory
after the workspace has opened and before the socket is served, so the modes it reads
back can only have been set by the bind. What that establishes is two sets of permission
bits and not a claim about the machine. Anything running as your user can connect, and
the `tool` a request names is a self-report the socket has no way to check —
`ActionContext::external` frames every one of them so that even an honest name can never
read as you or as an agent in the audit table.

**Two verbs are ungated because a gate would change nothing.** `list-panes` and
`read-block` disclose and cannot act, and what they disclose is already on disk under
your account: a caller that can connect to the socket can open the workspace's SQLite
file itself. A gate in front of a read the reader can perform another way is a control
that exists to look reassuring.

**`send-text` fills a prompt, and a payload that could run itself is refused whole.**
Every control character is refused, not only `\r` and `\n`, with nothing sent and
nothing trimmed: a prompt's line editor reads C0 as editing commands rather than as
text, and `0x0F` runs the line at a zsh prompt, which was observed on a real pty rather
than reasoned about, with `bind -q operate-and-get-next` saying the same of bash. A
silently shortened send would be the paste-truncation defect one layer up
(`a_control_character_that_would_run_the_line_is_refused_like_a_return`). `submit: true`
is the one way a command runs from here, and it is classified, gated and audited exactly
as a trigger's command is, as an external tool rather than as you. A `RequireApproval`
verdict is refused on the spot and said in full, because the caller is a script that
will not be there when somebody answers a sheet: a pending question whose Approve button
runs nothing anyone is waiting for is worse than a refusal that names what to do
instead. What reaches the pty for an allowed command is a kill-line byte, then the
command, then the return Tervin appends after the rules have answered — so what runs is
the line that was judged and not that line concatenated onto whatever was already at the
prompt (`a_submit_replaces_whatever_was_left_at_the_prompt_rather_than_joining_it`).

**Both forms are refused at a pane whose pty has stopped echoing.** The rule that makes
a fill safe is that the text lands where you read it before anything uses it, and at a
password prompt there is nothing to read: the bytes are invisible, and the process
waiting on them decides with the answer. So the fill is refused there as much as the
submit, and the submit is refused *before* the rules are consulted — the trailing return
an allowed command earns is itself the answer at a `read`, so an allow is the verdict
that would do the damage. `text_from_outside_never_reaches_a_pane_reading_a_password`
observes it from the far side on a real pty: with echo off nothing is on screen either
way, so the claim is made by the pane's own shell printing what it read once echo is
back, which is the process that would have received the text saying whether it did.

**`open-tab` is held by the containment rule and by the audit, and not by Tervin
Rules.** Stated here rather than left to be found, because what the verb ends in is a
shell: an accepted request asks the window for a tab, and a tab is a pane running the
shell you configured, in a directory the caller named. What holds it is the rule a
`tervin://project` link passes, out of the same function — the path is canonicalised,
has to resolve inside the open project or your home directory, and a refusal names it —
together with the two audit rows every external verb leaves whether it was allowed or
refused
(`open_tab_outside_the_project_and_home_is_refused_and_never_reaches_the_window`). There
is no rules evaluation, because there is no command line to evaluate: the classifier
reads command lines, and this one has a directory. That is a weaker claim than the one a
submitted command earns, and the difference is written down rather than smoothed over.

**The dictionary declares two verbs and three read-only properties, and deliberately no
`do script`.** `new tab`, `run workflow`, `pane count`, `project root` and `version` are
the whole surface, and
`each_registered_class_is_one_the_dictionary_names_and_vice_versa` holds `Tervin.sdef`
and the registered handlers to each other in both directions, so a verb in the file with
no handler — or a handler with no verb — is a test failure rather than a script error at
somebody's prompt. Terminal.app's `do script` is the verb this dictionary exists in
order not to have; there is no `write text` either, and no property that can be set, so
nothing a script can address runs a command. `nothing_a_script_reaches_can_run_anything`
scans the code both verbs reach for a route that could. `new tab` *is* the socket's
`open-tab` arriving over another transport — one function, one containment rule, one
pair of audit rows — and `run workflow` opens the consent surface that lists every line
of a workflow before any of it is sent, rather than running one.

**The three properties answer whether or not the switch is on, and that is a decision
rather than an omission.** Each discloses a fact any process running as you already has:
how many panes are open, the open project's path, and the version out of a
world-readable `Info.plist`. It is the same argument that leaves `read-block` ungated.
`pane count` is also why the question could not be left open — it is an `NSInteger`, and
every value of one is a count, so answering `0` while the switch is off would state that
there are no panes, which is a lie wearing a refusal's clothes.

**What macOS's Automation consent decides, and what it does not.** The first Apple event
a program sends to Tervin makes macOS ask *that program's* user whether it may control
Tervin, and it remembers the answer. The grant is held by the sending program rather
than by a verb: it decides whether a script may address Tervin at all, says nothing
about what it may then ask for, and is never asked for again by a script run from
something that already holds it. Tervin is not consulted and cannot read the answer, and
no test here observes any of it — it is macOS's mechanism, described so that nothing in
this section is read as resting on it. The switch, the containment rule and the audit
rows are Tervin's, and they are the parts a test can hold.

### The update check, saved endpoints, and tmux control mode

**The update check is one `GET` behind a consent, and its reply is bounded.** It is the
`tervin-app/src/update.rs` row of [the network
table](#every-place-tervins-own-process-reaches-the-network) above — the one destination
there that Tervin chose rather than you, which is why it is the one behind a switch of
its own. What that row does not carry is the bound on the *answer*: the body is read in
chunks against 256 KiB and refused at the first chunk that crosses it, and a reply whose
declared length is already over is refused before any of it is read. A deadline was the
only bound before, and a deadline limits how long a sender has rather than how much it
can push inside that time. Over-length is reported as a check that failed, never as up
to date. `a_reply_too_large_to_be_a_release_is_refused_rather_than_read` drives three
shapes of it at a real listener: a flood that declares its size, a flood that arrives
chunked, and a peer that declares 32 MiB and then sends nothing — the case counting
alone cannot refuse, because nothing arrives to be counted.

**And the answer cannot move the request off that host.** The table above names one
destination for this call and the table claims to be everywhere this process goes;
reqwest's default policy would have followed up to ten redirects to anywhere, which
makes such a row true of the first hop and of nothing after it. A redirect is now
followed only while it stays on the host and scheme that were asked — so a renamed
repository, which `api.github.com` answers with a `301` to itself, still resolves — and
one that leaves either is refused, with the host it pointed at named in the failure
rather than silently obeyed. Both halves are driven at real listeners:
`a_redirect_to_another_host_is_refused_and_nothing_reaches_it` puts a perfectly good
release on a second loopback server under a different host name and requires that server
to see no connection at all, and
`a_redirect_that_stays_on_the_host_is_followed_so_a_rename_still_answers` requires the
rename to work. What a followed redirect could have carried elsewhere is worth stating
exactly, because it is not nothing and it is not much: this request has no body and no
credential, so it is the User-Agent naming Tervin and its version, and the fact that
your machine asked.

**A saved model endpoint records a variable's name and never its value.** `agents.toml`
keeps the address of an endpoint you added and, at most, the name of the environment
variable its key is read from at launch; `SavedEndpoint` has no field a key could go in,
and a key typed into Add a model endpoint stops at the process
(`a_key_typed_into_settings_never_reaches_agents_toml`). The file is `0600`. **One
exception exists, and it is a decision rather than an oversight:** a value you write
into a profile's `env` by hand is kept exactly as you left it, because Settings rewrites
the whole file on any save, and filtering there would delete a credential you typed the
first time you clicked a default-profile radio about something else. The file's own
header says so, and the exception is in [Known gaps](#known-gaps) below.
`a_value_hand_written_into_a_profiles_env_is_kept_and_the_file_stays_owner_only` holds
the three parts of that at once: the value survives a save, the header says it will, and
the mode stays owner-only.

**tmux control mode puts a second program's state on your screen.** Attaching with `-CC`
is Tervin speaking the control protocol to your own `tmux` binary over pipes. The panes
belong to a server that outlives this window, and any other client of that server —
another terminal, another login on the same account — writes into the same session. What
such a client can move here is worth stating: renaming a tmux window retitles the Tervin
tab that window is drawn as, unless you have pinned that tab's title, which is the rule a
program's own OSC 2 title already follows, and a window tmux reports closed closes the
tab, because tmux watched its panes end. What it cannot do is make Tervin claim
something. Output for a pane this connection never mapped reaches no sink
(`output_from_a_pane_this_connection_never_mapped_reaches_no_sink`); a window created
elsewhere is not drawn as a tab, and a notice says so rather than the tab quietly not
appearing; and the end of the stream — a detach, or the server dying — tells each pane
that control mode ended and nothing at all about any process, exactly as a lost
supervisor does (`a_detach_ends_control_mode_without_claiming_any_process_exited`).
**No Block forms in a control-mode pane**, which the capability note says in Connections
rather than leaving it to be discovered
(`the_connections_payload_carries_the_control_mode_note_never_a_bare_level`). The reason
is read out of the code rather than watched happening: those bytes go from the control
stream to the pane's own channel and pass no `BlockBuilder`, so nothing there is recorded
as a command, and the trigger scanner — which lives inside a pane's builder — is never
handed them either.

**A control line Tervin cannot classify is kept, and kept bounded.** `session-manager`
hands an unrecognised `%` notification up whole rather than dropping it, which is the
honesty rule applied to a protocol, and the host records it instead of discarding it one
layer further on. The text is another client's, so the record is cut at 200 characters
of it and marked when it was cut
(`an_unclassified_control_line_is_recorded_rather_than_dropped`,
`a_long_control_line_from_another_client_is_recorded_bounded_and_marked`), and it is
quoted on the way in, so a control byte in somebody's window name reads as `\u{1b}` in
the record rather than being executed by whatever displays it
(`an_escape_in_an_unclassified_control_line_is_quoted_rather_than_written_out`).

That third test is against the function that builds the record and not against a real
server, and the reason is worth having rather than hiding: tmux refuses a window or a
buffer name carrying a control character — `invalid window name`, observed on the 3.7c
the suite runs against — so a real tmux cannot produce the line the quoting is for. What
can is a `tmux` your PATH resolved and Tervin did not verify, which is the only thing on
this path Tervin ever trusted to be tmux. The two real-server tests above hold the other
half of it: the record a real tmux produces arrives quoted, so the quoting is applied on
the path that runs rather than only in the function that could. Where that record goes is
a gap below rather than a claim here: it is a `tracing` line at `debug`, which the
default filter drops, and no surface in the window reads it.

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

## Why unsigned was a decision, and what changed

**The decision was reversed on 2026-08-27, and no artefact has moved yet.** For the whole of
v0.1.0 through v1.0.2 this section said Tervin would never be code-signed or notarised, and
the reasoning below is why. What changed is not the reasoning — every sentence in it still
describes what a signature buys — but the price of the alternative: the Homebrew cask stops
working on 1 September 2026 for want of one, and "the checksum is the boundary" only holds
while somebody can be persuaded to check it. So the developer program is being paid for, the
release workflow gained a signing and notarisation path that is inert without its secrets, and
the certificate does not exist yet. **Everything you can download today is unsigned**, and
this section is still what describes it.

Read the rest as the argument that was made rather than as the state of the product. The
paragraphs describing the checksum are current; the ones saying signing will not happen are
the record of a decision that has been taken back.

**What signing would actually buy.** `com.apple.quarantine` is set by the **downloading
application**, not by the kernel. Verified with `xattr` on real downloads: a browser sets it,
while `curl` and `npm` set only `com.apple.provenance`, which Gatekeeper does not act on. So
the install routes Tervin recommends — the `curl` installer, the source formula and
`npx tervin`, which is on the registry now and two releases behind — already launch with
no dialog and no `xattr` incantation. A Developer ID would
improve exactly one route, a `.dmg` dragged out of a browser, which the README already names
as the worst way to install this.

**What it would cost.** $99 a year, forever, tied to one person's Apple ID. For an
open-source project that is a recurring bill and a single point of failure, and it buys a
polish improvement on the route nobody is asked to use.

**What tipped it.** Two things the argument above did not account for. Homebrew stops shipping
unsigned casks on **1 September 2026**, so the route was not going to be a worse route, it was
going to stop existing. And the second half — "verify the checksum instead" — is a boundary
made of somebody choosing to run one more command. The people who skip it are exactly the
people a signature protects, so a defence that only works for careful readers is not the
defence it was being counted as.

**What replaces it until a signed release exists.** The checksum, and it is stronger than
people assume. Every release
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
project this size, and it is covered. Signing adds a third-party identity check, and that is
a real thing to be missing. It was being skipped knowingly, and it is now missing because the
certificate has not arrived rather than because anybody chose it.

**What it decides elsewhere: there is no Keychain.** Keychain item ACLs bind to the
application's code signature. Unsigned, with an ad-hoc signature that changes on every
rebuild, a stored item either re-prompts on every launch or becomes unreadable — so
storing a secret there would trade a problem with a plain fix for an intermittent one
with no explanation. Tervin holds no secret of its own and writes nothing to the
Keychain: each agent authenticates through its own CLI, and a profile that needs a
credential records the **variable's name** and reads its value from the environment at
launch. That is what *Tervin* writes there; a value you put into a profile's `env`
yourself is kept as you left it, which is an entry in [Known gaps](#known-gaps) below.
SSH passphrases stay refused for a different reason — `ssh-agent` with
`--apple-use-keychain` already owns them natively, and a second copy would only be a
second thing worth stealing.

A Developer ID removes the objection in the first sentence of that paragraph and nothing else
about it. A stable signature is what Keychain ACLs need, so "the item becomes unreadable after
a rebuild" stops being the answer once a signed release ships — but no other reason to hold a
secret has appeared, nothing has been designed, and this document will not describe a Keychain
Tervin does not write to. The paragraph stands as written until something replaces it.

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
  an ownership rule on the socket, which is the first thing a second window would need.
- **No test has seen the Touch ID prompt.** A fingerprint needs a finger. Everything
  around the gate is asserted — that denying is never gated, that an unconfirmed prompt
  writes no audit row and leaves the request pending, that a machine which cannot ask
  refuses rather than approving. The prompt itself has been driven by nothing.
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
  On the Rust side the lane reads the whole graph: `cargo audit` runs over the 611 crates
  in `Cargo.lock`, the workspace's own included, and that is the number the acceptance
  below is scoped against rather than a subset somebody chose. On the JavaScript side it
  does not, and this is that.
  `pnpm audit --prod` exits 0; `pnpm audit` over the whole tree does not. Four of the
  five are in the WebdriverIO harness that drives the desktop suite and the fifth is
  under `vite`, so none is in `dependencies` and none is in what a user installs — the
  lane narrows its *subject* rather than lowering its threshold, and says which five it
  is accepting. What that leaves uncovered is a developer or a CI runner executing
  `pnpm e2e`, where `extract-zip` unpacking a hostile archive would run with that
  person's privileges. The five, by the specific things they are rather than as a count:

  | Severity | Package | Advisory | Reached through |
  | --- | --- | --- | --- |
  | high | `serialize-javascript` | `GHSA-5c6j-r48x-rmvq` (RCE via `RegExp.flags`) | `@wdio/mocha-framework` → `mocha` |
  | moderate | `serialize-javascript` | `GHSA-qj8w-gfj5-8c6v` (CPU exhaustion) | `@wdio/mocha-framework` → `mocha` |
  | high | `extract-zip` | `GHSA-jmr9-qjv8-65gv` (symlink path traversal) | `@wdio/cli` → `@puppeteer/browsers` |
  | high | `deepmerge-ts` | `GHSA-ggr8-5vv4-36mx` (stack exhaustion) | `@wdio/cli` → `@wdio/config` |
  | high | `nanoid` | `GHSA-2v37-7h3g-55p8` (infinite loop at size zero) | `vite` → `postcss` |

  *Closed by* a WebdriverIO release that no longer reaches them, or by dropping the
  harness — neither of which is a change anybody can make here.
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
- **Nothing in `cargo test` has ever received an Apple event.** The dictionary, the
  plist keys, the bundler's resource list, the handler registrations and the switch in
  front of both verbs are each asserted, but every one of those either reads the source
  or drives the function a handler calls. `NSAppleScriptEnabled` lives in a bundle's
  `Info.plist` and a test binary has no bundle, so whether macOS delivers an event to
  this process at all has been observed by nothing. *Closed by* a run
  on the built app recorded with what was seen — the same shape as the Touch ID entry
  above, and for the same reason.
- **An unclassified tmux control line reaches the log and no surface.** Keeping it
  rather than dropping it is the half that mattered and it is done; where it lands is
  not. It is a `tracing` line at `debug`, so the default filter drops it and
  `TERVIN_LOG=debug` is what turns it on, and the Debug surface's log feed does not read
  it either — that ring is built from window events, while this process's `tracing`
  output goes to stderr exactly as the daemon's log does. So a protocol line kept for
  honesty's sake is one nobody sees by default. *Closed by* the Debug feed reading this
  process's own `tracing` output, which is the same thing the daemon log needs and does
  not have.
- **A credential written into a profile's `env` by hand is a secret at rest.** Every
  path where *Tervin* turns something typed into something stored drops the value and
  keeps the variable's name; `AgentProfile::env` is the exception, kept verbatim because
  Settings rewrites the whole of `agents.toml` on any save and filtering there would
  delete a user's own configuration without saying so. What defends it is the file's
  `0600` mode and its header, which is a weaker thing than the rule beside it. *Closed
  by* Tervin reading a credential-shaped value when it loads the file and **offering**
  to replace it with its variable's name — an offer, because doing it silently is the
  failure this decision avoided.
- **The Claude Code hook gate fails open**, which is a property of the hook design
  rather than an oversight, and is described in full by
  [the permission gates](#the-permission-gates-precisely) above. It is listed here
  because a gate documented as fallible in one section is still a gap in the section
  that lists them. *Closed by* Claude Code treating an unreachable hook as a refusal,
  which is upstream's decision and not Tervin's.
