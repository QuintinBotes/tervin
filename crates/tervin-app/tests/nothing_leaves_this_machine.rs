//! The enumeration behind the strongest sentence in the product.
//!
//! `README.md` and `SECURITY.md` both say it: **nothing leaves your machine that you did
//! not attach**. `surfaces/settings/about.tsx`'s Local-first Field is the one place the
//! interface says it, and it may say it only because this test holds it: a claim like
//! that is read once, by somebody with nothing to check it against, and a regression
//! under it would sit unnoticed for a year.
//!
//! ## The exit criterion had to be reworded before a test could match it
//!
//! Spec 19.5 asked for "every outbound network call … reached only during an agent turn".
//! That sentence is false today and cannot be made true without deleting a feature:
//!
//! - `LocalModelRuntime::discover` does a `GET /v1/models` at startup, for each endpoint
//!   the user configured. That is outside any turn, and removing it would mean Tervin
//!   could no longer say whether a local model is running.
//! - A saved SSH connection reaches a host when the user opens it. There is no turn
//!   involved, and there never will be.
//!
//! The claim that *is* true is the one the README already makes, and it is about
//! **content, not timing**: nothing about this machine — scrollback, file contents,
//! environment — leaves it except as something the user attached, in a turn they started.
//! The two tests here assert that shape. `SECURITY.md` carries the same enumeration in
//! prose, beside the rest of the threat model.
//!
//! ## Two halves, and this is the Rust one
//!
//! The webview half is `capability_surface.rs`: `the_production_csp_cannot_reach_off_this_machine`
//! parses `tauri.conf.json` and asserts `connect-src` reaches nothing external, which is
//! what stops page script sending anything on its own without going through a command.
//! This file covers the process itself.
//!
//! ## What the scan is, and what it is not
//!
//! [`every_outbound_network_call_site_is_named_and_justified`] is a static sweep of
//! `crates/*/src` for the constructs that are a way off this machine, requiring each hit
//! to appear in [`OUTBOUND`] against the module that owns it and the reason it is there.
//! The allowlist is the whole point: a new call site fails the test until somebody writes
//! down what it reaches and what it carries, which is the review this claim actually
//! needs. It is deliberately keyed on **file and construct together**, so a `reqwest` that
//! appears inside `probe.rs` fails even though `probe.rs` is already listed.
//!
//! Stated plainly, because a silent gap is worse than a named one:
//!
//! - **It finds the shapes it names.** A call assembled at runtime — `Command::new(&program)`
//!   where `program` came from a config file — is invisible to it, and so is an outbound
//!   path spelled in a way nobody thought to list. This is a tripwire on the plausible
//!   edits, not a proof of absence.
//! - **It does not cover programs the user runs in a pane.** `curl`, `git push`, a
//!   hand-typed `ssh`: a terminal that could not run those would not be a terminal. What
//!   is in scope is Tervin's own process reaching the network, and the one program Tervin
//!   spawns *in order to* reach a host.
//! - **Unix domain sockets are excluded by name.** `terminal-core::daemon`, the Claude
//!   Code hook socket, and `tervin-core::paths` all use `UnixListener`/`UnixStream`, and
//!   a Unix socket cannot leave the machine. `SECURITY.md` covers those as local attack
//!   surface, which is the different question they raise.
//! - **`#[cfg(test)]` items are skipped and nothing else is**: `probe.rs` stands up a
//!   real `TcpListener` in its own unit tests, and a test binding a loopback port is not
//!   a shipped one. Each such item is cut out of the text rather than the file being
//!   truncated at the first one — see [`production_only`] for the two files that made
//!   the difference ~340 lines of shipped Rust.
//!
//! It lives in `tervin-app` for the reason `capability_surface.rs` and `production_panics.rs`
//! do: this is the crate at the top, and a claim about the whole workspace has to be
//! asserted from somewhere that can see all of it.

use std::collections::BTreeSet;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tervin_core::requests::{self, By, Ended, Feature, Request};

/// Every construct that is a way off this machine, and why each one counts.
///
/// Matched as plain substrings of the file's production text, comments included. A
/// mention in a comment costs one line in [`OUTBOUND`] to acknowledge; a missed call
/// costs the claim, so the scan errs towards asking.
const OUTBOUND_CONSTRUCTS: &[(&str, &str)] = &[
    (
        "reqwest",
        "the HTTP client in this workspace's dependency graph",
    ),
    (
        "hyper::",
        "HTTP one layer below reqwest, which would bypass everything reqwest is \
         configured with. Spelled with the `::` because `hyperlink` is ordinary \
         vocabulary in a terminal.",
    ),
    ("ureq", "a blocking HTTP client, not in the graph today"),
    ("isahc", "an HTTP client, not in the graph today"),
    ("tungstenite", "a WebSocket, which is a socket with a URL"),
    ("TcpStream", "a TCP connection, in std or in tokio"),
    (
        "TcpListener",
        "a listening port. Inbound rather than outbound, and here because SECURITY.md \
         claims a downloadable build opens none but the browser preview's guard, the \
         address that adds a secret, an MCP server's sign-in and door, and the phone's page.",
    ),
    ("UdpSocket", "UDP, which needs no connection to send"),
    ("connect_timeout", "the bounded form of a TCP connect"),
    (
        "ToSocketAddrs",
        "name resolution: a DNS query is a packet sent to a resolver, and it carries \
         the name being looked up",
    ),
    ("to_socket_addrs", "the method form of the same"),
    ("lookup_host", "tokio's asynchronous resolver"),
    ("tokio::net::Tcp", "TCP on the async side"),
    ("tokio::net::Udp", "UDP on the async side"),
    (
        "Command::new(\"ssh\")",
        "spawning ssh, which is Tervin asking a program to reach a host for it",
    ),
    ("Command::new(\"scp\")", "copying a file to or from a host"),
    ("Command::new(\"rsync\")", "the same, over its own protocol"),
    (
        "Command::new(\"curl\")",
        "an HTTP request through a program",
    ),
    ("Command::new(\"nc\")", "a raw socket through a program"),
    (
        "program: \"ssh\"",
        "a pane resolved to run ssh. `LaunchSpec` is how a program reaches a pty here, \
         so a network client named in one is a call site even though nothing in this \
         process opens the socket.",
    ),
    (
        "spawn_name(\"mosh\")",
        "the same, for a pane resolved to run mosh",
    ),
    (
        "locate(\"ssh\")",
        "resolving ssh in order to spawn it directly — the forward manager's child is \
         `Command::new` on this answer, so the resolution is the scannable shape the \
         spawn itself does not have.",
    ),
    (
        "host_command(",
        "running a command on a host through ssh: `tmux_control::host_command` spawns the \
         person's own `ssh <alias>` with the words it is given, so a caller is a call site.",
    ),
    (
        "locate(\"proofmesh\")",
        "resolving proofmesh in order to spawn it as a local child. Not a network client, \
         and scanned for so that a second place that starts it has to say what for.",
    ),
    (
        "locate(\"tailscale\")",
        "resolving tailscale in order to ask it, which is asking a program that can reach a \
         network. The spawn itself is `Command::new` on this answer.",
    ),
    (
        "locate(\"gh\")",
        "resolving gh in order to ask it, which is asking a program to reach GitHub. The \
         spawn itself is `Command::new` on this answer.",
    ),
    (
        "locate(\"orbit\")",
        "resolving Orbit to start the person's own CLI, whose workers send the goal \
         and repository to providers. The spawn uses the absolute path this returns.",
    ),
    (
        "bin/stack-partner",
        "the stack's partner wrapper, which hands a brief and code to Codex (OpenAI) or Muse \
         (Meta). Tervin spawns it by this absolute path inside the stack's install folder.",
    ),
    (
        "REVIEW_VOICE_CLAUDE_BIN",
        "the variable that names the Claude Code program review-voice runs its agents with. \
         Setting it is asking review-voice to send code to Claude.",
    ),
    (
        "[\"queue\", \"--json\"]",
        "review-voice's verb that reads GitHub, as the argv literal it is started with. The \
         program is `node`, so the verb is the only scannable shape it has.",
    ),
    (
        "locate(\"scf-cli\")",
        "resolving SCF's command line to ask it for one read, which is asking a program to \
         reach the SCF server the person named. The spawn uses the absolute path this returns.",
    ),
    (
        "locate(\"forge-cli\")",
        "the same command under its old name, which SCF keeps working",
    ),
    (
        "\"fetch\"",
        "git's verb for reading from a remote, as the argv literal a `git` spawn is built \
         from. `GitService::run` takes its program from one place and its verb from the \
         caller, so the verb is the only scannable shape a network git call has. Quoted, \
         because the bare word is ordinary English; a file that only matches on the word \
         is listed and says so.",
    ),
    ("\"push\"", "git's verb for writing to a remote"),
    ("\"pull\"", "a fetch and a merge in one verb"),
    ("\"clone\"", "a fetch into a new directory"),
    (
        "\"ls-remote\"",
        "asks a remote for its refs, which is a connection though it stores nothing",
    ),
];

/// One module that reaches the network, what it reaches, and what it carries.
///
/// `constructs` is exhaustive for that file: the test compares the found set against the
/// declared set in both directions, so an unlisted construct fails and a construct that
/// was removed fails too rather than rotting into a description of code that is gone.
struct Site {
    /// Workspace-relative, because that is what a failure message should print.
    path: &'static str,
    constructs: &'static [&'static str],
    /// The destination, in terms of who chose it.
    reaches: &'static str,
    /// The payload. This is the column the product claim is actually about.
    carries: &'static str,
    /// What its requests are under in the list a person can read (#1019).
    logs: Logs,
}

#[derive(Clone, Copy)]
enum Logs {
    Under(Feature),
    /// Why there is nothing to list.
    Nothing(&'static str),
}

/// Every outbound call site in `crates/*/src`, as of this slice.
///
/// Twenty-four rows, eighteen of which reach something. Two of them are the ones spec 19.5's survey
/// named; a pane resolved to run `ssh` is the same reachability the probe has, at the
/// moment somebody actually connects, and leaving it out would have made the
/// enumeration's name untrue. The fourth is identification, which spec 27.2 added: it
/// asks an endpoint that has *already* answered `/v1/models` one more question, so that
/// a discovery row can be named after what replied rather than after the port. It is a
/// separate entry rather than a footnote on the row above because this list is keyed on
/// file and construct, and because what it sends and what it withholds are its own.
///
/// The fifth is spec 32.5's forward manager, which spawns the user's own `ssh` for a
/// host's declared forwards: the same reachability as a pane running `ssh`, on the
/// same explicit per-host click, held here as a child process instead of on a pty.
/// The sixth is not the product at all: the sshd test fixture of spec 32.3, which
/// binds loopback and probes it, compiled only behind a cargo feature that nothing but
/// dev-dependencies enables. It is declared rather than exempted because this sweep
/// reads source text, not feature graphs, and an exemption clever enough to verify
/// "dev-only" would be more machinery than one honest row.
///
/// The seventh is spec 037's: `git fetch --all`, which a launch runs and a preview used
/// to. The eighth, ninth and tenth reach nothing. They are the three files that hold one of
/// git's network verbs as a word to *recognise*, spec 054's reader of git commands among
/// them, and they are rows for the reason the fixture is: the sweep reads text, and a verb
/// that starts being run in any of them is the edit this list is for.
///
/// The eleventh is spec 009's provider test: one `GET` to a provider's own list route, sent
/// only when a person presses the button that names the host and the variable first.
///
/// The twelfth is #341's Proofmesh client, which reaches nothing either: a program on this
/// machine, asked over a pipe. Its row is the owner's condition for starting it at all.
///
/// The thirteenth is spec 043's `gh`, the person's own, asked about a Task's pull request.
///
/// The fourteenth is spec 044's network guard for a browser preview, which is here the other
/// way round from the rest: it opens connections so that a page cannot.
/// A drive session (spec 044 step B) opens none: what the page says reaches the agent's runtime
/// through `tervin ctl browser-act`, on this machine, and onward only as that runtime sends it,
/// as `SECURITY.md`'s "What a session sends to the agent's runtime" says. A preview's read an
/// agent asks for with `tervin ctl browser-read` (spec 034 US3) opens none either: it is attached
/// by the person, once, in the main window, and reaches the runtime of the Thread that asked the
/// same way, as `SECURITY.md`'s "A read of a preview is attached by you, once" says.
///
/// The fifteenth is #176's HTTP MCP configuration. Tervin checks the URL with `reqwest`
/// and the ACP agent makes the connection.
///
/// The seventeenth is spec 014's embedder, the one route that sends a project's file text:
/// only to the embedder a person chose for that project, and to one off this machine only
/// after they saw the folders it would be sent.
///
/// The eighteenth is spec 015's connectors: one client for GitHub's test, the seven
/// trackers' and Slack's post,
/// each sent only from a press or a notification cell the person switched on.
/// The nineteenth is spec 018's Orbit. A worker runs outside Tervin's hooks, so
/// consent covers the goal and repository before the CLI starts the run.
///
/// The twentieth is spec 026's partner run: the stack's wrapper sends code to another
/// vendor, so it starts only from a sheet that names the vendor and what it is sent.
/// The twenty-second is spec 042's SCF: one read through the person's own `scf-cli` or
/// `forge-cli`, and one run's event stream followed, each on a press.
/// The twenty-third is spec 020's review: review-voice sends a branch's diff to Claude, from
/// the sheet that shows it.
/// The twenty-fourth is spec 033's read of the ACP registry: one `GET` of one fixed address, on
/// the press of the button that names it.
/// The twenty-fifth is spec 020's queue: review-voice reads GitHub, on the press that asks it.
/// The twenty-eighth is #928's check for a newer release: one `GET` of one fixed address, once a
/// day while a switch that starts off is on, and on a press of Check now.
/// The twenty-ninth is #916's address that adds a secret: it listens on loopback for the agent the
/// person started, and sends a read to the one site they named.
/// The thirtieth is #954's fetch of an extension: the person's own `git`, asked for one commit at
/// the address they typed, on the press that names it, and since #958 GitHub's number for a
/// github.com repository, on the same press.
/// #929's page for the person's own phone listens and connects to nothing.
const OUTBOUND: &[Site] = &[
    Site {
        path: "crates/agent-runtime/src/listed.rs",
        logs: Logs::Nothing("each caller names its own feature, and this puts it in the list"),
        constructs: &["reqwest"],
        reaches: "wherever its caller's row says. It is the one function that sends an HTTP \
                  request for the rows below, `tervin-connect`'s aside, and it chooses no \
                  address: it takes the scheme, host and port off the request for the list of \
                  requests in Diagnostics (#1019).",
        carries: "the request exactly as its caller built it.",
    },
    Site {
        path: "crates/agent-runtime/src/local/embeddings.rs",
        logs: Logs::Under(Feature::ProjectSearch),
        constructs: &["reqwest"],
        reaches: "the embedder the person chose for one project in Diagnostics, Project \
                  search, on `POST /v1/embeddings`: a model on this machine (a loopback \
                  address), or a remote one, which is sent nothing until the person has seen \
                  the project's folders listed and said yes, and nothing again once a folder \
                  they did not see appears. On a reindex, the one the startup walk begins \
                  among them, and on a search from the window; never on a timer.",
        carries: "the model id and the text of the passages of that project's files that \
                  have no vector yet (never a Thread's transcript), or the words of one \
                  search; and the key from the variable the person named, where they named \
                  one. No path, no project name, no environment.",
    },
    Site {
        path: "crates/tervin-connect/src/http.rs",
        logs: Logs::Under(Feature::Connectors),
        constructs: &["reqwest"],
        reaches: "api.github.com, with `GET /repos/{owner}/{repo}` for the open project's \
                  github.com `origin`, when the person presses Test connection on the GitHub \
                  row; and an `https://hooks.slack.com/` webhook URL read from the variable the \
                  person named, when they press Test connection on the Slack row or an event \
                  whose Slack cell they switched on happens. And, when the person presses Test \
                  connection on one tracker's row under Board sync, one read of who the \
                  credential belongs to: `GET /rest/api/3/myself` at the Jira site they named, \
                  `POST /graphql` at api.linear.app, `GET /api/1.0/users/me` at app.asana.com, \
                  `POST /v2` at api.monday.com, `GET /api/v2/user` at api.clickup.com, `GET \
                  /1/members/me` at api.trello.com, or `GET /api/v4/user` at the GitLab host \
                  they named. A named host is HTTPS only, checked when saved and at each \
                  press, and a tracker nobody saved a variable for is never called. No redirect is followed and no \
                  proxy is used, so the request goes to the host the row named.",
        carries: "To GitHub: the token from the named variable as a bearer, `User-Agent: \
                  Tervin`, two fixed `Accept` and version headers, and the repository in the \
                  path; no body. To Slack: `{\"text\": ...}` holding the event, the Thread's \
                  title, the Task's key, what it waits on and the time, and the command text \
                  only with its own switch on. To a tracker: the credential from the named \
                  variable in one header (`PRIVATE-TOKEN` for GitLab, `Authorization` for the \
                  rest), `User-Agent: Tervin`, a fixed `Accept`, and for Linear and Monday a \
                  fixed query for the account's name. No project, Task or file. A token or webhook URL is read for one request \
                  and never written down.",
    },
    Site {
        path: "crates/agent-runtime/src/local/mod.rs",
        logs: Logs::Under(Feature::ModelEndpoint),
        constructs: &["reqwest"],
        reaches: "the base URL of an OpenAI-compatible endpoint the user configured — \
                  `http://127.0.0.1:1234/v1` and its neighbours by default, or any \
                  address typed into Settings. reqwest follows a redirect only within that origin (#611) and consults \
                  the proxy settings in the environment.",
        carries: "on `POST /v1/chat/completions`, the conversation: each turn is the \
                  prompt the user typed with the text of the `Attachment`s they chose, \
                  or, for Describe a command, the description and a fixed instruction \
                  asking for one line. On `GET /v1/models`, which runs at discovery and so \
                  outside any turn, no body at all — including when the port turns out \
                  to be held by something that is not a model server, which on a stock \
                  Mac `:5000` is. Both requests carry the endpoint's bearer token if configured.",
    },
    Site {
        path: "crates/agent-runtime/src/models.rs",
        logs: Logs::Under(Feature::ModelTest),
        constructs: &["reqwest"],
        reaches: "one of three hosts Tervin names in its provider table, `api.anthropic.com`, \
                  `api.openai.com` and `generativelanguage.googleapis.com`, on the route \
                  that lists models, and only when a person presses Test on that \
                  provider's row in Settings, a button that names the host and the \
                  variable before anything is sent. Nothing at startup, at discovery or \
                  when the panel opens. The client follows no redirect and uses no proxy, \
                  so the connection goes to the host the button named.",
        carries: "one header holding the value of the variable the button named \
                  (`x-api-key` with `anthropic-version`, a bearer, or `x-goog-api-key`), \
                  read from Tervin's environment or the login shell for that request \
                  only, and nothing else: no body, no query, no other header of Tervin's.",
    },
    Site {
        path: "crates/agent-runtime/src/acp/registry.rs",
        logs: Logs::Under(Feature::AgentRegistry),
        constructs: &["reqwest"],
        reaches: "the ACP project's registry index, `GET \
                  https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`, \
                  directly: no proxy, no redirect, no retry. `acp_registry_read` is the only \
                  path to it, and Tervin's window calls that only from the Settings button \
                  that names the host; the host cannot tell a press from another call by the \
                  window.",
        carries: "no application payload: no body, no cookie, no token, nothing of yours. The \
                  method, the target and two headers, `Accept: */*` and `User-Agent: \
                  acp-client`, are fixed. Over HTTP/1.1 they are sent as a request line with \
                  `Host` beside them; over HTTP/2, as the `:method`, `:scheme`, `:authority` \
                  and `:path` pseudo-headers and those two; neither adds a body or another \
                  header. Like any HTTPS request, the connection shows the CDN this machine's \
                  address, the time and the TLS client, and the DNS resolver sees the host \
                  name.",
    },
    Site {
        path: "crates/tervin-app/src/newer_version.rs",
        logs: Logs::Under(Feature::NewerVersion),
        constructs: &["reqwest"],
        reaches: "Tervin's own latest published release, `GET \
                  https://api.github.com/repos/QuintinBotes/tervin/releases/latest`, directly: \
                  no proxy, no redirect, no retry. Only while the switch in Settings, About is \
                  on, which it is not until a person turns it on: then on a timer, at most once \
                  in 24 hours, and on each press of Check now. Its request function \
                  is also `extension_git.rs`'s, whose row says what for.",
        carries: "no body, no cookie, no token, nothing of yours and not this build's version. \
                  Two fixed headers, `Accept: */*` and `User-Agent: release-check`, and the \
                  `Host`. Like any HTTPS request, the connection shows GitHub this machine's \
                  address, the time and the TLS client, and the DNS resolver sees the host name.",
    },
    Site {
        path: "crates/agent-runtime/src/local/identify.rs",
        logs: Logs::Under(Feature::ModelIdentify),
        constructs: &["reqwest"],
        reaches: "the configured model endpoint's host and port, on a product's own route \
                  (`/api/version`, `/api/v1/models`, `/props`, `/info`) rather than \
                  under `/v1`. No route is tried until that endpoint's `GET /v1/models` \
                  has answered, and the search stops at the first route that replies, so \
                  an address that refused or errored is asked nothing further.",
        carries: "nothing. Each is a bare `GET`: no body, and deliberately no bearer \
                  token — the key was configured for the model API, not for a route \
                  whose semantics Tervin does not know. Like the model list it runs at \
                  discovery, outside any turn.",
    },
    Site {
        path: "crates/agent-runtime/src/mcp.rs",
        logs: Logs::Under(Feature::McpAgent),
        constructs: &["reqwest"],
        reaches: "the MCP server URL the person configured in `mcp.json` (HTTPS, or HTTP \
                  on loopback only). Tervin uses `reqwest::Url` to check the address. The \
                  ACP agent opens the connection, except where `mcp_door.rs` stands between.",
        carries: "over stdio to an ACP agent that declares HTTP MCP support, the enabled \
                  server's name, checked URL and headers. If `bearerTokenEnv` names a \
                  variable, its value goes in the Authorization header. An absent or \
                  unusable token leaves that server out.",
    },
    Site {
        path: "crates/session-manager/src/probe.rs",
        logs: Logs::Under(Feature::HostProbe),
        constructs: &[
            "TcpStream",
            "connect_timeout",
            "ToSocketAddrs",
            "to_socket_addrs",
            "Command::new(\"ssh\")",
        ],
        reaches: "one host from the user's own `~/.ssh/config`, on an explicit per-host \
                  action. Never on startup and never across the file: the module doc \
                  says why — probing a hundred hosts at launch is a port scan of \
                  somebody's infrastructure.",
        carries: "nothing. `probe_tcp` opens the socket, asks the kernel whether it has \
                  a peer, and drops it, so the host sees a connection and an immediate \
                  EOF. `ssh -O check` is not a network call at all — it asks a \
                  multiplexing master the user already started, over that master's local \
                  control socket — and its argv is the alias and `BatchMode=yes`.",
    },
    Site {
        path: "crates/session-manager/src/lib.rs",
        logs: Logs::Under(Feature::SshPane),
        constructs: &["program: \"ssh\"", "spawn_name(\"mosh\")"],
        reaches: "the host behind a saved connection, when the user opens it. This is a \
                  pane running `ssh`, or `mosh` where the user pressed that, so the bytes on it are the user's own session.",
        carries: "with `mosh`, `LANG=en_US.UTF-8` where this app has no locale, which mosh hands its server. With `ssh`, one variable, `LC_TERVIN=1`, forwarded with `-o SendEnv=LC_TERVIN`. It \
                  is the whole of the exception to the promise, it is a constant rather \
                  than anything read from this machine, and `SECURITY.md` states it where \
                  the promise about environment variables is made.",
    },
    Site {
        path: "crates/session-manager/src/tailscale.rs",
        logs: Logs::Nothing("it asks a service on this machine, and Tervin sends nothing"),
        constructs: &["locate(\"tailscale\")"],
        reaches: "nowhere. The person's own `tailscale status --json`, once per press of List \
                  machines in Connections and each time the phone's page is switched on, which \
                  asks the Tailscale service on this machine. \
                  Never at startup and never on a timer, and no other of its commands is run.",
        carries: "nothing. The names and addresses in the answer are drawn in the window and \
                  kept nowhere. Opening one is the pane `lib.rs` describes.",
    },
    Site {
        path: "crates/session-manager/src/tmux_control.rs",
        logs: Logs::Under(Feature::HostTmux),
        constructs: &["locate(\"ssh\")", "host_command("],
        reaches: "the host named by an alias in `Attach.via`, to run that host's own `tmux -C \
                  attach-session` (spec 045). Only a plain alias (letters, digits, `.`, `_`, \
                  `-`) is accepted, so `user@host` or an `ssh://` destination is refused and the \
                  person's `~/.ssh/config` decides host, user, port and keys. Tervin adds `-T`, \
                  `ConnectTimeout=10`, `StrictHostKeyChecking=yes` and a keepalive, and no `-A`; a `ForwardAgent` in that config is the \
                  person's own. With `via` unset it spawns nothing but a local tmux.",
        carries: "the remote command line, every word single-quoted, and refused if a word \
                  holds a quote, backslash, `!` or control character any login shell could read \
                  differently: the tmux path, socket and config the caller named and the exact \
                  session name. The child's environment is cleared to `HOME`, `LOGNAME`, \
                  `PATH`, `SSH_AUTH_SOCK`, `TMPDIR` and `USER`, so a `SendEnv` in that config has \
                  nothing of Tervin's to send. Then control-mode commands and the bytes typed \
                  into that session's panes. `host_command` is the same spawn for a caller's \
                  own words under the same rules; `remote.rs` and `copy_folder.rs` are its callers.",
    },
    Site {
        path: "crates/session-manager/src/copy_folder.rs",
        logs: Logs::Under(Feature::HostNames),
        constructs: &["host_command("],
        reaches: "the host behind one alias from the person's ssh config, once per press of Show \
                  the command for a folder from it in Connections (#1026), through \
                  `tmux_control::host_command` on a connection of its own with every forwarding \
                  off. The copy itself is the person's own Return on an `sftp` line.",
        carries: "a fixed line that changes into a folder and lists names with `find`, and on \
                  standard input that folder's path as the person typed it. The names come back.",
    },
    Site {
        path: "crates/tervin-app/src/remote.rs",
        logs: Logs::Under(Feature::HostWork),
        constructs: &["locate(\"ssh\")", "host_command("],
        reaches: "the host named by the alias the person picked in the launch modal, from \
                  their own `~/.ssh/config`, once per press of Launch, Reconnect, Resume, \
                  an approval of that Task or Merge next where the queue lands it (spec 045), through `tmux_control::host_command`. \
                  Never at startup, on a preview, on a card being drawn or on a timer. \
                  And for `remote/shell.rs` (spec 057), from a host's row in Connections, once \
                  per press of Open, Reconnect or End on a shell kept there, on a connection \
                  of its own with every forwarding off. And for `remote/sessions.rs` (#967), \
                  on that kind of connection, once per press of Ask on such a row. And for \
                  `remote/picture.rs` (#979), on that kind of connection, to the host a pane's \
                  own `ssh` went to, once per press of Copy on the sheet for a pasted picture. \
                  And for `remote/read.rs` (spec 057), on that kind of connection, to a kept \
                  shell's host, once per press on a folder, a file, a change or a search, \
                  and for `remote/line.rs` once before a line for that shell is put to the \
                  person and once after their yes, \
                  only after a sheet showed every script it can send. \
                  And for `remote/board.rs` (spec 057), to that host, once per press of Launch \
                  or Reconnect on a Task of that shell's folder. \
                  `locate(\"ssh\")` is `ssh -G <alias>`, which reads that config and opens \
                  no connection, for the host key `ssh-keygen -F` then reads from this \
                  machine's known-hosts files.",
        carries: "at Launch, the command line `'sh' '-s'` and, on standard input, the \
                  script the preview showed byte for byte: the repository path, commit, \
                  branch, worktree path and tmux session name, the agent's command line, and \
                  the Task's prompt. At Reconnect, `test -d <worktree>`, then the control-mode \
                  attach `tmux_control.rs` describes. At Resume, a script naming the worktree, \
                  the session and the CLI's own resume words (`--continue`, `resume --last`). After a \
                  fetch, `git status --porcelain` on that worktree. After an approval, \
                  `tmux list-panes`, `git rev-parse --verify HEAD`, `git status \
                  --porcelain --ignored` and `git worktree remove` (never `--force`) on that \
                  worktree. For a kept shell: at Open, `'sh' '-s'` and the script its sheet \
                  showed, holding the folder and session name; then, and at Reconnect, the \
                  control-mode attach; at End, `tmux kill-session` on that name. At Ask, \
                  `tmux list-sessions`. For a pasted picture: the script its sheet showed, and \
                  on standard input that one PNG or JPEG, of at most 20 MB. For a read: one of the seven \
                  scripts of `remote/read.rs`, with the shell's folder and the path or words \
                  pressed or typed, each as one quoted word. For a line the person approved: that \
                  line, on the connection the kept shell already has. For a Task of that folder: that status \
                  script, then what Launch and Reconnect carry above. \
                  Before every connection after a launch or an Open, the host keys held here \
                  are compared with those recorded, which is local. \
                  No key, no environment variable, no other file from this machine.",
    },
    Site {
        path: "crates/tervin-app/src/connection_profiles.rs",
        logs: Logs::Under(Feature::SshForward),
        constructs: &["locate(\"ssh\")"],
        reaches: "the host behind one of the user's own `~/.ssh/config` stanzas, on an \
                  explicit per-host click on that stanza's declared forwards. The child \
                  is the user's own ssh running `ssh -N -o ExitOnForwardFailure=yes \
                  <alias>` — the invocation the control previews, argued in \
                  `session_manager::ssh::forward_args`.",
        carries: "nothing of Tervin's. `-N` runs no remote command, and unlike a pane \
                  the spawn adds no `SendEnv`, so not even `LC_TERVIN` crosses. What \
                  moves through the connection afterwards is the traffic the user's own \
                  programs put through the forwarded ports.",
    },
    Site {
        path: "crates/tervin-app/src/proofmesh.rs",
        logs: Logs::Nothing("a local program that opens no connection, by its documentation"),
        constructs: &["locate(\"proofmesh\")"],
        reaches: "nowhere: local stdio child; opens no connection; reads the code graph \
                  Proofmesh built. It is the person's own `proofmesh`, started as `mcp` \
                  (and, to learn which repository a project is, as `repo list`) when \
                  something in Tervin asks it a question. `verification.rs` starts it as \
                  `verification approve` and `run` on a person's press after the binding \
                  is drawn; the run is the agent's recipe, the project's code on this \
                  machine, whose network Proofmesh does not stop without a container. That it opens no connection is \
                  its documentation's word and what `lsof` showed of one running, not \
                  something this sweep can see.",
        carries: "over a pipe: the name of one of eight read tools, and paths, lines and \
                  symbol names in the project. Its environment is cleared down to `PATH` \
                  and `PROOFMESH_DATA_DIR`.",
    },
    Site {
        path: "crates/tervin-app/src/pull_request.rs",
        logs: Logs::Under(Feature::GitHub),
        constructs: &["locate(\"gh\")"],
        reaches: "github.com, through the person's own `gh` and the sign-in it already has, \
                  about the one repository `origin` names. Reads run when a person chooses \
                  a Task in Review whose `origin` is on github.com, when the window regains \
                  focus with one chosen, on Refresh, and on ticking a failed check. Create \
                  and Merge run on their own press, and only the window reaches them. \
                  `issues.rs` uses the same `gh` for a spec-kit feature's issue sheet: it \
                  reads the repository's name, issues and labels, and the body of an issue \
                  titled for one of the feature's Tasks, when the sheet is opened, and \
                  Create issues runs one `gh issue create` per issue the sheet showed, on its \
                  own press. Launchpad reads the same repository's open issues and pull \
                  requests when it is opened, refreshed or focused again, and one issue's \
                  text when a person makes it a Task. A side tab's pull request \
                  (`tab_pull_request`) is read only behind a switch that is off by default \
                  and that the host reads first: once for each branch a side tab is on in \
                  the open project or a worktree cut from it, and again, once the answer is \
                  over two minutes old, when a command ends, the window regains focus or \
                  the tabs or their settings change. \
                  Review's Pull request view (`pull_request/branch.rs`) reads when it is \
                  opened, refreshed, given another branch or its Create is pressed, and \
                  while it is open when the window looks at its project again, and \
                  only about a branch this clone has seen on `origin`. \
                  Nothing else at startup and nothing on a timer.",
        carries: "on a read, the repository's name, the branch name of the Task, of \
                  a side tab's folder or of the pushed branch chosen in Review, and a pull request or job number. On Create, the title, body, base and branch on \
                  screen at the press, the body on stdin. On Merge, the number and the \
                  approved commit. On Create issues, each issue's title, labels and body \
                  as the sheet showed them. `gh` adds its own token, which Tervin never \
                  reads. Nothing is pushed.",
    },
    Site {
        path: "crates/tervin-app/src/orbit.rs",
        logs: Logs::Under(Feature::Orbit),
        constructs: &["locate(\"orbit\")"],
        reaches: "Claude through Orbit's workers, and Codex only when .orbit/config.yaml \
                  sets providers.codex.data_policy_eligible to true. At startup only \
                  `orbit status` for a record whose child has no end. Run, resume, verify \
                  and init each require a person's press through Tervin Rules.",
        carries: "the repository path, the run id for an existing run, and the goal \
                  on stdin for a new run. Orbit's workers have the repository.",
    },
    Site {
        path: "crates/tervin-app/src/partner.rs",
        logs: Logs::Under(Feature::Partner),
        constructs: &["bin/stack-partner"],
        reaches: "OpenAI through `codex` or Meta through `muse`, by the stack's \
                  `stack-partner`, started only from the partner sheet after the person's \
                  press and Tervin Rules. `stack-partner check` runs when the sheet or \
                  Settings opens and reaches nothing.",
        carries: "the brief file, for a review the diff `<base>...HEAD`, and whatever the \
                  partner reads in the worktree; the sheet names all three. The wrapper \
                  appends one line per run to `<config>/stack/partner-ledger.jsonl`. \
                  Tervin's own process opens no connection.",
    },
    Site {
        path: "crates/tervin-app/src/review_voice.rs",
        logs: Logs::Under(Feature::ReviewQueue),
        constructs: &["[\"queue\", \"--json\"]"],
        reaches: "api.github.com, by the review-voice plugin's `queue`, started only by Ask \
                  Review Voice in the Launchpad. It reads and never starts a review. The \
                  module's other verbs open one local SQLite file and get an empty `PATH`.",
        carries: "review-voice's own searches and reads: who the person is, the pull requests \
                  of the repositories its configuration lists, their reviews and changed \
                  files. The credential is what `gh auth token` answers it; Tervin passes none \
                  and reads none. Tervin's own process opens no connection.",
    },
    Site {
        path: "crates/tervin-app/src/review_voice_run.rs",
        logs: Logs::Under(Feature::ReviewVoice),
        constructs: &["REVIEW_VOICE_CLAUDE_BIN"],
        reaches: "Claude, through the person's own Claude Code, by the review-voice plugin's \
                  `review`, started only by Run on a sheet built first from local commits.",
        carries: "the diff and the convention documents the sheet shows whole, and what the \
                  sheet says review-voice's agents may read: any file of that commit, and \
                  everything in the review's folder: the changed files before it, ten commits \
                  of history for each, who wrote the commits, its reports, its configuration \
                  at the base commit, and excerpts of past reviews in its store, other \
                  people's and other repositories' included. No API key and no GitHub token is passed. \
                  Tervin's own process opens no connection.",
    },
    Site {
        path: "crates/tervin-app/src/scf.rs",
        logs: Logs::Under(Feature::Scf),
        constructs: &[
            "reqwest",
            "connect_timeout",
            "locate(\"scf-cli\")",
            "locate(\"forge-cli\")",
        ],
        reaches: "the SCF server the person named in Settings, Integrations (HTTPS, or HTTP \
                  on loopback only), on a press and never at startup: through the person's \
                  own `scf-cli` or `forge-cli` for one read of the board, a project's specs, \
                  the approvals or one run; and with `reqwest` on \
                  `GET <url>/agent/runs/<id>/events` while a person follows that run, \
                  reconnecting until it ends or they stop. Opening an approval \
                  reads it, its context and its votes, and a press on one of the answers SCF offers \
                  reads it again and sends one `POST /approvals/<id>/decision`; a press on a Task's Start in \
                  SCF sheet sends one `POST /agent/runs`. Every other \
                  request goes through one function that sends it once and reads a bounded answer. No redirect \
                  is followed and no proxy is used.",
        carries: "to the CLI, the read's name, a project or run id, the URL and the \
                  variable's name as arguments, and the token only as that one variable in \
                  an environment cleared down to `PATH` and `HOME`. On the stream, the run \
                  id in the path, `Last-Event-ID`, `Accept` and the token as a bearer. With \
                  a start, the Task's title, text and criteria, the owner and name of the \
                  project's origin remote and the SCF task's id if one was picked, all on the sheet first. With \
                  an answer, the action, the person's note, the revision read, a spec gate's fact ids and the \
                  pasted deciding token, which is held in memory for that one server and \
                  given to no child. No scrollback, file or environment. Neither token is \
                  ever written down.",
    },
    Site {
        path: "crates/tervin-app/src/scf_runner.rs",
        logs: Logs::Under(Feature::ScfRunner),
        constructs: &["reqwest"],
        reaches: "the same SCF server, through `scf.rs`'s one-request function, and nothing \
                  before a person presses: a press each registers, lists the person's runners, \
                  removes one, reads one run, \
                  leases it, sends its result and asks what became of it. While that lease is \
                  held, and without a press, it is renewed and the leased Task's agent is \
                  reported, until the lease ends.",
        carries: "the name `Tervin`; the runner's and the run's ids; for an event, a tool's \
                  plain name and kind, a decision and who made it, and counts, never a \
                  prompt, message, command, output or file; and on the press of Send to SCF \
                  the commits since SCF's as a bundle of that one branch, with the summary, \
                  model, tool names and isolation the sheet showed. The lease's token is SCF's, \
                  held in memory for that lease and written nowhere.",
    },
    Site {
        path: "crates/tervin-app/src/secret_address.rs",
        logs: Logs::Under(Feature::SecretAddress),
        constructs: &["reqwest", "TcpListener", "TcpStream", "connect_timeout"],
        reaches: "the one site the person named for each secret in Settings, Agents, over HTTPS on \
                  port 443, when an agent they started by hand asks its local address for \
                  something: `GET` and `HEAD` only, no redirect followed, no proxy used, sent \
                  once. The listener and the callers it takes are on `127.0.0.1`, and one that \
                  does not hold the launch's stand-in is refused.",
        carries: "that site's secret, in `Authorization`, and what the agent chose: the path, the query, \
                  and five headers by name (`PASSED_ON`). No other header and no body.",
    },
    Site {
        path: "crates/tervin-app/src/mcp_reach.rs",
        logs: Logs::Under(Feature::McpReach),
        constructs: &["reqwest", "connect_timeout"],
        reaches: "the addresses an MCP server names for its sign-in, on a press in Settings, \
                  Agents or when a token has run out: public https only, each name looked up \
                  and the connection held to the answers, with the server's own origin and \
                  this machine, where the server is on it, let through. And one page of the \
                  registry whose address the person typed, on their press. No redirect, no \
                  proxy, no retry.",
        carries: "to a registry the request and the words searched for; to a sign-in service \
                  what `mcp_sign_in.rs` gives it.",
    },
    Site {
        path: "crates/tervin-app/src/mcp_sign_in.rs",
        logs: Logs::Under(Feature::McpSignIn),
        constructs: &["reqwest", "TcpListener", "TcpStream"],
        reaches: "the MCP server the person presses Check on, and through `mcp_reach.rs` the \
                  sign-in service it names. The listener is on `127.0.0.1` for one sign-in and \
                  takes only the answer with its `state`.",
        carries: "to the server a session's first message; to the service Tervin's name, the \
                  local address, the scopes, a one-time code with its PKCE proof, and later \
                  the token to renew or end.",
    },
    Site {
        path: "crates/tervin-app/src/mcp_door.rs",
        logs: Logs::Under(Feature::McpDoor),
        constructs: &["reqwest", "TcpListener", "TcpStream"],
        reaches: "the one MCP server an ACP agent was given a local address for, as the agent \
                  asks. No redirect followed, no proxy used. The listener is on `127.0.0.1` \
                  while that agent runs, and a caller without its stand-in is refused.",
        carries: "the agent's message, five headers by name (`PASSED_ON`) and its `mcp-` ones, \
                  what `mcp.json` gives that server, and the person's token.",
    },
    Site {
        path: "crates/tervin-app/src/phone_door.rs",
        logs: Logs::Nothing("it only answers, and Tervin sends no request of its own"),
        constructs: &["TcpListener", "TcpStream"],
        reaches: "nothing by itself. It listens on `127.0.0.1` while Settings, Approvals, Phone is \
                  on, which it is not until a person turns it on, and answers one page's address. \
                  The person's own `tailscale serve`, which Tervin shows and never runs, is what \
                  carries it to their phone.",
        carries: "to a phone signed in with the paired passkey: for each request an agent is \
                  blocked on, a number, the agent program's name, the kind of action, the risk and \
                  two times. Never the command, its reason, a title, a path, a project or a branch.",
    },
    Site {
        path: "crates/tervin-app/src/confine.rs",
        logs: Logs::Nothing("loopback only"),
        constructs: &["TcpListener"],
        reaches: "nothing off this machine. The confinement self-check binds a free port on \
                  `127.0.0.1` and has a confined decoy try to connect to it, which must be \
                  refused. The port is closed when the check ends, and a check that has \
                  answered is not run again until Tervin is next opened.",
        carries: "nothing. The listener never accepts, reads or writes.",
    },
    Site {
        path: "crates/tervin-app/src/extension_git.rs",
        logs: Logs::Under(Feature::Extensions),
        constructs: &["\"fetch\"", "\"ls-remote\""],
        reaches: "the public https address the person typed under Settings, Extensions, on port \
                  443, on the press of Install from a Git address; a catalogue's address, on the \
                  press that reads it; and the address its entry names, on the press of that \
                  entry's Install; and an installed extension's own address, on the press \
                  of Check for an update. `tervin extension catalogue`, typed in a terminal, does \
                  what an entry's Install does for each new entry of its folder. Never otherwise. Tervin \
                  looks the name up once, refuses it if any answer is not public, and holds the \
                  person's own `git` to those answers. No redirect is followed, no proxy is used \
                  and no submodule is fetched. For a github.com repository the same press then sends \
                  one `GET https://api.github.com/repos/{owner}/{name}` for its number, through \
                  `newer_version.rs`'s one request function: no proxy, no redirect, no retry.",
        carries: "the address's path, the name of the branch or tag or the commit, and Git's own \
                  headers, which name its version. To GitHub's API, the owner and the name out of \
                  that address, `Accept: */*` and `User-Agent: repository-check`. No sign-in, cookie or token, and nothing of \
                  any project: the person's Git configuration and environment do not reach it.",
    },
    Site {
        path: "crates/tervin-app/src/web_page.rs",
        logs: Logs::Under(Feature::WebPage),
        constructs: &["reqwest"],
        reaches: "the public https page whose address the person typed under Attach a web page, on \
                  port 443, on the press of Fetch, and the public https addresses it redirects to, \
                  at most five. Each name is looked up once and refused if any answer is not \
                  public, and the connection is held to those answers. No proxy, no retry.",
        carries: "the address's path and query, `Accept`, `Accept-Encoding: identity` and \
                  `User-Agent: page-reader`. No cookie, no sign-in, no referrer and nothing of a \
                  project.",
    },
    Site {
        path: "crates/tervin-app/src/preview_guard.rs",
        logs: Logs::Under(Feature::Preview),
        constructs: &[
            "TcpListener",
            "TcpStream",
            "ToSocketAddrs",
            "connect_timeout",
            "to_socket_addrs",
        ],
        reaches: "in a local preview, this machine only: the loopback addresses and ports a preview was opened \
                  on, or named with `--also`, dialled as `127.0.0.1` and `::1` and never \
                  looked up by name. It is the proxy a preview's page is given, listening \
                  on `127.0.0.1` while that preview is open and answering nobody without \
                  the password made for it. Every other address is refused. In an internet window \
                  the person opened from the palette (#940), the public sites that page \
                  loads, over TLS only: each name is looked up by the Mac's own resolver for \
                  each connection, and refused if any answer is private, special or on a \
                  network this Mac is on.",
        carries: "what the page in the preview sends to the dev server it came from, \
                  or to the sites the person went to, what they typed there included. A \
                  resolver hears each site's name. Nothing of Tervin's.",
    },
    Site {
        path: "crates/session-manager/src/sshd_fixture.rs",
        logs: Logs::Nothing("test only, and loopback only"),
        constructs: &["TcpListener", "TcpStream"],
        reaches: "nowhere off this machine, and nothing in a shipped build: this is the \
                  throwaway sshd the test suite stands up, compiled only behind the \
                  `sshd-fixture` cargo feature, which only dev-dependencies enable. The \
                  `TcpListener` is the free-port probe and the daemon it hands the port \
                  to listens on `127.0.0.1`; the `TcpStream` is the startup wait asking \
                  that same loopback port whether the daemon is ready.",
        carries: "nothing. The connections through it are the test suite's own ssh \
                  sessions, made and torn down inside one test run, authenticated by a \
                  key that exists for minutes inside a TempDir.",
    },
    Site {
        path: "crates/git-service/src/lib.rs",
        logs: Logs::Under(Feature::GitFetch),
        constructs: &["\"fetch\""],
        reaches: "every remote the repository's own git configuration names, with `git \
                  fetch --all`, when the user launches a Task. `fetch_if_remote` has one \
                  caller, `attempt_launch` in `tervin-app/src/work.rs`; the launch preview \
                  does not call it, and `a_launch_preview_runs_no_fetch` holds that. A \
                  repository with no remote is asked nothing. `fetch_from_host` reaches the \
                  host behind one alias from the person's ssh config, as \
                  `ssh://<alias><worktree>`, when they press Fetch branch on a Task that ran \
                  there (spec 045), and no submodule's remote; `remote.rs` is its one caller.",
        carries: "what git's fetch protocol sends: the refs and object names this clone \
                  already has, to the remotes it was cloned from or the user added, with \
                  whatever credentials git's own helpers supply. Nothing is pushed, and \
                  nothing of Tervin's is added: no scrollback, no file contents, no \
                  environment beyond what the `git` process inherits. From a host, one \
                  branch into `FETCH_HEAD`, with git's environment cleared to the six names \
                  ssh needs.",
    },
    Site {
        path: "crates/git-service/src/publish.rs",
        logs: Logs::Under(Feature::GitPush),
        constructs: &["\"push\""],
        reaches: "the one remote Review showed, at the addresses it showed, with one `git push` \
                  when a person presses Push in Review (#988). Tervin Rules reads the command \
                  first, it never forces, and \
                  `a_commit_and_a_push_are_reached_only_from_the_window` holds that nothing \
                  else reaches it. Drawing what a push would do asks no remote anything.",
        carries: "the one commit shown and those behind it that the remote has not got, to a \
                  branch of the same name, by git's own protocol and with whatever credentials \
                  its helpers supply. No tag, no submodule and no other branch. The person's \
                  own pre-push hook runs, and what it reaches is the hook's.",
    },
    Site {
        path: "crates/rules-engine/src/classify.rs",
        logs: Logs::Nothing("recognises a verb and sends nothing"),
        constructs: &["\"clone\"", "\"fetch\"", "\"push\""],
        reaches: "nowhere. The classifier reads a command somebody else is about to run \
                  and matches these words in it (`gem push`, `docker push`, the `fetch` \
                  downloader, `gh label clone`) to rate the risk; git's own are `git.rs`'s \
                  since spec 054. It spawns nothing.",
        carries: "nothing.",
    },
    Site {
        path: "crates/rules-engine/src/git.rs",
        logs: Logs::Nothing("recognises a verb and sends nothing"),
        constructs: &[
            "\"clone\"",
            "\"fetch\"",
            "\"ls-remote\"",
            "\"pull\"",
            "\"push\"",
        ],
        reaches: "nowhere. Spec 054's reader of git commands names these as subcommands in \
                  git's own option tables, to rate a command somebody else is about to run. \
                  It spawns nothing.",
        carries: "nothing.",
    },
    Site {
        path: "crates/agent-runtime/src/acp/normalize.rs",
        logs: Logs::Nothing("recognises a verb and sends nothing"),
        constructs: &["\"fetch\""],
        reaches: "nowhere. `fetch` here is an ACP tool kind an agent reported, matched to \
                  decide which state the Thread is drawn in.",
        carries: "nothing.",
    },    Site {
        path: "crates/agent-runtime/src/acp/mod.rs",
        logs: Logs::Nothing("recognises a verb and sends nothing"),
        constructs: &["\"fetch\""],
        reaches: "nowhere. `fetch` here is an ACP tool kind an agent named in a permission \
                  request, matched to the Role's Web kind to decide whether the Role allows it.",
        carries: "nothing.",
    },
    Site {
        path: "crates/agent-runtime/src/acp/v2.rs",
        logs: Logs::Nothing("recognises a verb and sends nothing"),
        constructs: &["\"fetch\"", "reqwest"],
        reaches: "nowhere. `fetch` here is an ACP tool kind an agent named in a permission \
                  request, and `reqwest::Url` reads the host out of the address it gave, for the \
                  approval sheet. No client is made.",
        carries: "nothing.",
    },
];

// ------------------------------------------------------------------ the sweep

fn workspace_root() -> PathBuf {
    // CARGO_MANIFEST_DIR is crates/tervin-app, so the workspace is two levels up.
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest
        .parent()
        .and_then(Path::parent)
        .unwrap_or_else(|| panic!("{} has no grandparent", manifest.display()))
        .to_path_buf()
}

/// The attribute that marks the code this sweep is allowed not to read.
///
/// Spelled exactly. `#[cfg(all(test, unix))]` — `tervin-core/src/paths.rs` has one — does
/// not match, so that module is read as production. That costs a false positive at
/// worst, and a false positive here is a failing test somebody looks at; the failure this
/// list cannot afford is the silent one.
const CFG_TEST: &str = "#[cfg(test)]";

/// Everything in a source file compiled outside `cfg(test)`.
///
/// `production_panics.rs` truncates at the file's first `#[cfg(test)]`, and its own doc
/// says what that costs: a file with production code *after* its test module hides from
/// it. It can afford that, because the guard there is a clippy lint and the sweep is only
/// a backstop for the one macro the lint cannot see. Here there is no lint behind the
/// sweep — this list is the whole of the evidence for the sentence `README.md` and
/// `SECURITY.md` print — so the convention has to be read rather than assumed. Two files
/// break it today: `tervin-app/src/trigger_capture.rs` keeps a `cfg(test)` accessor
/// beside the queue it measures, and `block-engine/src/model.rs` declares two row types
/// after its test module. Truncating left ~340 lines of shipped Rust unread, and a
/// `TcpStream` in either region would have passed this test in silence.
///
/// So each `#[cfg(test)]` item is cut out and everything around it kept. Cutting an item
/// means finding where it ends, which means counting braces, which means not counting the
/// ones inside strings, comments and character literals — a test module is full of `"{}"`
/// and `profile.rs` writes `#[cfg(test)]` itself into a fixture string. Hence the scan
/// below rather than a `split_once`.
fn production_only(text: &str) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut at = 0;
    while let Some(offset) = text[at..].find(CFG_TEST) {
        let attribute = at + offset;
        let past = attribute + CFG_TEST.len();

        // Only when the attribute opens its own line. A doc comment quoting
        // `#[cfg(test)]` is prose in production code — `profile.rs` and
        // `workspace_dir.rs` both have one — and skipping the item under it would cut
        // exactly the kind of hole this function exists to close.
        let line_start = text[..attribute]
            .rsplit_once('\n')
            .map_or(&text[..attribute], |(_, line)| line);
        if !line_start.chars().all(char::is_whitespace) {
            kept.push_str(&text[at..past]);
            at = past;
            continue;
        }

        kept.push_str(&text[at..attribute]);
        at = end_of_item(text, past);
    }
    kept.push_str(&text[at..]);
    kept
}

/// The offset just past the item an attribute ending at `from` applies to.
///
/// An item is either a block — `mod tests { … }`, a `fn`, an `impl` — or a single
/// statement ending in `;`, which is what a `#[cfg(test)] use super::*;` is. Whichever
/// of `{` and `;` comes first outside a string decides which this one is.
fn end_of_item(text: &str, from: usize) -> usize {
    let bytes = text.as_bytes();
    let mut at = from;
    let mut depth = 0usize;
    while at < bytes.len() {
        match bytes[at] {
            b'/' if bytes.get(at + 1) == Some(&b'/') => {
                at = text[at..]
                    .find('\n')
                    .map_or(bytes.len(), |end| at + end + 1);
            }
            b'/' if bytes.get(at + 1) == Some(&b'*') => at = end_of_block_comment(bytes, at + 2),
            b'"' => at = end_of_string(bytes, at),
            b'\'' => at = end_of_quote(text, at),
            b'{' => {
                depth += 1;
                at += 1;
            }
            b'}' => {
                at += 1;
                // Saturating, and returning either way: a `}` with no `{` before it means
                // this scan has lost the thread, and stopping the skip hands the rest of
                // the file to the sweep. That is the direction to be wrong in.
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return at;
                }
            }
            b';' if depth == 0 => return at + 1,
            _ => at += 1,
        }
    }
    bytes.len()
}

/// The offset just past a `/* … */`, which nests in Rust.
fn end_of_block_comment(bytes: &[u8], from: usize) -> usize {
    let mut at = from;
    let mut depth = 1usize;
    while at + 1 < bytes.len() {
        if bytes[at] == b'/' && bytes[at + 1] == b'*' {
            depth += 1;
            at += 2;
        } else if bytes[at] == b'*' && bytes[at + 1] == b'/' {
            depth -= 1;
            at += 2;
            if depth == 0 {
                return at;
            }
        } else {
            at += 1;
        }
    }
    bytes.len()
}

/// The offset just past a string literal whose opening quote is at `quote`.
///
/// It looks backwards first because a raw string is told from an ordinary one by what
/// precedes the quote. `r#"…"#` has no escapes and ends only at a quote followed by the
/// same number of hashes it opened with, so a scanner that read `\` as an escape inside
/// one would run off the end of the first Windows path in a fixture.
fn end_of_string(bytes: &[u8], quote: usize) -> usize {
    let mut hashes = 0;
    while quote > hashes && bytes[quote - hashes - 1] == b'#' {
        hashes += 1;
    }
    let raw = quote > hashes && bytes[quote - hashes - 1] == b'r';

    let mut at = quote + 1;
    while at < bytes.len() {
        match bytes[at] {
            b'\\' if !raw => at += 2,
            b'"' if raw => {
                let closing = bytes[at + 1..]
                    .iter()
                    .take(hashes)
                    .take_while(|b| **b == b'#')
                    .count();
                if closing == hashes {
                    return at + 1 + hashes;
                }
                at += 1;
            }
            b'"' => return at + 1,
            _ => at += 1,
        }
    }
    bytes.len()
}

/// The offset just past a character literal, or past the quote that opens a lifetime.
///
/// The two are told apart exactly rather than by looking a few bytes ahead for a closing
/// quote: `where T: 'a { … }` puts a lifetime immediately before an opening brace, and a
/// scanner that guessed it was a literal would swallow the brace and lose the block.
fn end_of_quote(text: &str, quote: usize) -> usize {
    let bytes = text.as_bytes();
    if bytes.get(quote + 1) == Some(&b'\\') {
        // An escape. `'\''` and `'\u{1F600}'` both close at the first quote after the
        // escaped character, and the braces inside the second are not structure.
        let mut at = quote + 3;
        while at < bytes.len() && bytes[at] != b'\'' {
            at += 1;
        }
        return (at + 1).min(bytes.len());
    }
    match text[quote + 1..].chars().next() {
        Some(c) if bytes.get(quote + 1 + c.len_utf8()) == Some(&b'\'') => quote + 2 + c.len_utf8(),
        // A lifetime: the quote is the whole of it.
        _ => quote + 1,
    }
}

/// Every `.rs` file under `crates/*/src`, workspace-relative and sorted.
fn production_sources() -> Vec<PathBuf> {
    let root = workspace_root();
    let mut found = Vec::new();
    let crates = root.join("crates");
    let entries = fs::read_dir(&crates).unwrap_or_else(|e| panic!("{}: {e}", crates.display()));
    for entry in entries.flatten() {
        collect_rs(&entry.path().join("src"), &mut found);
    }
    found.sort();
    found
        .into_iter()
        .map(|path| path.strip_prefix(&root).unwrap_or(&path).to_path_buf())
        .collect()
}

fn collect_rs(dir: &Path, found: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_rs(&path, found);
        } else if path.extension().is_some_and(|e| e == "rs") {
            found.push(path);
        }
    }
}

#[test]
fn every_outbound_network_call_site_is_named_and_justified() {
    // The excision is a scanner, so prove it on a fixture before trusting it on the
    // tree. One that returned nothing would report a workspace with no outbound calls at
    // all — which the `stale` assertion below would catch, but only after a reader had
    // spent time on the wrong explanation — and one that stopped at the first
    // `#[cfg(test)]` would report the same clean workspace while reading two files short.
    //
    // Every line of this fixture is a shape that is in `crates/*/src` today: a test
    // module in the middle of a file, a brace inside a string inside it, an attribute
    // quoted in a doc comment, a `cfg(test)` item that is not a module, and production
    // code after all of it.
    let fixture = concat!(
        "fn a() { TcpStream::connect(a) }\n",
        "/// Truncating at `#[cfg(test)]` is what this fixture is about.\n",
        "fn b() { TcpStream::connect(b) }\n",
        "#[cfg(test)]\n",
        "use std::net::UdpSocket;\n",
        "#[cfg(test)]\n",
        "mod tests {\n",
        "    fn c() { TcpStream::connect(c) }\n",
        "    fn d() { assert_eq!(s, \"a } inside a string\"); }\n",
        "}\n",
        "fn e() { TcpStream::connect(e) }\n",
    );
    let scanned = production_only(fixture);
    assert_eq!(
        scanned.matches("TcpStream").count(),
        3,
        "the cfg(test) excision is broken. It must keep every production call — the one \
         under a doc comment that quotes the attribute, and the one *after* the test \
         module — and drop the one inside it. Got: {scanned}"
    );
    assert!(
        !scanned.contains("UdpSocket"),
        "a `#[cfg(test)]` item that is not a module was kept: {scanned}"
    );

    let root = workspace_root();
    let sources = production_sources();
    // An empty walk would make every assertion below vacuously true and report a clean
    // workspace while reading nothing at all.
    assert!(
        sources.len() > 30,
        "walked {} source files under crates/*/src — the walk is broken",
        sources.len()
    );

    let mut found: BTreeSet<(String, &str)> = BTreeSet::new();
    for relative in &sources {
        let absolute = root.join(relative);
        let text =
            fs::read_to_string(&absolute).unwrap_or_else(|e| panic!("{}: {e}", absolute.display()));
        let production = production_only(&text);

        // On every real file, and not only on the fixture: the excision may never read
        // *less* than the truncation it replaces. A scanner that lost the end of an item
        // and ran to the end of the file would drop the production code before the
        // attribute along with it, and then report a clean workspace it never looked at —
        // silently, which is the one failure this list cannot have.
        let truncated = text
            .split_once(CFG_TEST)
            .map_or(text.as_str(), |(before, _)| before);
        assert!(
            production.len() >= truncated.len(),
            "{}: the cfg(test) excision kept {} bytes where truncating at the first \
             attribute keeps {}. The scan lost the end of an item and swallowed \
             production code with it.",
            relative.display(),
            production.len(),
            truncated.len()
        );

        for (needle, _) in OUTBOUND_CONSTRUCTS {
            if production.contains(needle) {
                found.insert((relative.to_string_lossy().into_owned(), needle));
            }
        }
    }

    let declared: BTreeSet<(String, &str)> = OUTBOUND
        .iter()
        .flat_map(|site| {
            site.constructs
                .iter()
                .map(move |construct| (site.path.to_string(), *construct))
        })
        .collect();

    // Every declared construct must be one the sweep knows how to look for, or the
    // entry describes something this test can never find.
    let known: BTreeSet<&str> = OUTBOUND_CONSTRUCTS.iter().map(|(n, _)| *n).collect();
    for (path, construct) in &declared {
        assert!(
            known.contains(construct),
            "{path} is listed as using {construct:?}, which is not in \
             OUTBOUND_CONSTRUCTS — so nothing scans for it and the entry proves nothing"
        );
    }

    let unlisted: Vec<&(String, &str)> = found.difference(&declared).collect();
    assert!(
        unlisted.is_empty(),
        "{unlisted:?} reaches off this machine and is not in OUTBOUND. Add it with what \
         it reaches and what it carries, and then check that SECURITY.md's enumeration \
         and the Local-first Field in surfaces/settings/about.tsx are both still true: \
         that sentence is the strongest claim in the product and this list is the whole of \
         the evidence for it."
    );

    let stale: Vec<&(String, &str)> = declared.difference(&found).collect();
    assert!(
        stale.is_empty(),
        "{stale:?} is described in OUTBOUND and no longer in the source. A list that \
         describes code that is gone is worse than no list: delete the entry, and delete \
         the paragraph in SECURITY.md with it."
    );

    for site in OUTBOUND {
        assert!(
            !site.reaches.trim().is_empty() && !site.carries.trim().is_empty(),
            "{} is listed with nothing said about it. The point of the list is the \
             sentence, not the path.",
            site.path
        );
    }
}

/// Spec 037, US6.1: a launch preview ran `git fetch --all` for a release and this file
/// said nothing, because nothing it scanned for was a git verb.
#[test]
fn the_outbound_constructs_name_gits_network_verbs() {
    for verb in ["fetch", "push", "pull", "clone", "ls-remote"] {
        let literal = format!("\"{verb}\"");
        assert!(
            OUTBOUND_CONSTRUCTS.iter().any(|(n, _)| *n == literal),
            "nothing scans for git {verb} as an argv literal"
        );
    }
}

/// The document says what this list says, and the count in it is this list's length.
///
/// `SECURITY.md`'s enumeration was the half of this claim nothing read. The Rust list
/// above is where the sweep's evidence lives, and the table is where a person deciding
/// whether to run Tervin actually reads it — so a fourth call site would fail the sweep
/// while the document's "Three" quietly became false, and a renamed module would leave
/// the table pointing at a path that no longer exists. `docs.security.test.ts` deferred
/// this section to "its own test in crates/tervin-app/tests", and until now there was no
/// such test: a claim of coverage that did not hold, which is the failure those document
/// tests exist to catch, one level up.
///
/// What is held is the shape rather than the wording. The two columns are prose, written
/// for a reader and not lifted from the Rust, and holding them to each other character by
/// character would only mean nobody could edit either.
#[test]
fn the_security_document_enumerates_exactly_the_call_sites_this_test_declares() {
    let security = fs::read_to_string(workspace_root().join("SECURITY.md"))
        .expect("SECURITY.md is not where this test looks for it");

    let heading = "### Every place Tervin's own process reaches the network";
    let start = security
        .find(heading)
        .unwrap_or_else(|| panic!("SECURITY.md no longer has a section headed {heading:?}"));
    // To the next `## `-level heading: an empty haystack would satisfy everything below.
    let section = match security[start + heading.len()..].find("\n## ") {
        Some(end) => &security[start..start + heading.len() + end],
        None => &security[start..],
    };

    // The count is spelled, because English does not use digits for these. Three sites,
    // and the sentence that says so is the one a reader takes away.
    const NUMERAL: [&str; 42] = [
        "Zero",
        "One",
        "Two",
        "Three",
        "Four",
        "Five",
        "Six",
        "Seven",
        "Eight",
        "Nine",
        "Ten",
        "Eleven",
        "Twelve",
        "Thirteen",
        "Fourteen",
        "Fifteen",
        "Sixteen",
        "Seventeen",
        "Eighteen",
        "Nineteen",
        "Twenty",
        "Twenty-one",
        "Twenty-two",
        "Twenty-three",
        "Twenty-four",
        "Twenty-five",
        "Twenty-six",
        "Twenty-seven",
        "Twenty-eight",
        "Twenty-nine",
        "Thirty",
        "Thirty-one",
        "Thirty-two",
        "Thirty-three",
        "Thirty-four",
        "Thirty-five",
        "Thirty-six",
        "Thirty-seven",
        "Thirty-eight",
        "Thirty-nine",
        "Forty",
        "Forty-one",
    ];
    let stated = NUMERAL[OUTBOUND.len()];
    assert!(
        section.contains(&format!("{stated}, as of this writing")),
        "SECURITY.md does not say there are {stated} places Tervin reaches the network, \
         and OUTBOUND declares {}. The number in the document is what a reader takes \
         away, and it is the one part of this section they cannot check.",
        OUTBOUND.len()
    );

    // One row per site, found by the path it names. A row is what carries the two
    // columns this whole file is about; a site with no row is a call this document does
    // not admit to.
    for site in OUTBOUND {
        // The document writes `agent-runtime/src/local/mod.rs` where OUTBOUND writes the
        // workspace-relative path, because the prose is inside a table about crates.
        let named = site.path.trim_start_matches("crates/");
        assert!(
            section.contains(named),
            "SECURITY.md's enumeration has no row for `{named}`. The list in this file is \
             the evidence and the table is where anyone reads it; a site in one and not \
             the other is the claim without the reason, or the reason without the claim."
        );
    }

    // And no row for a path that is not a site any more. A stale row is worse than a
    // missing one: it reads as an audited call and points at a file nobody can open.
    let rows: Vec<&str> = section
        .lines()
        .filter(|line| line.starts_with("| `") && line.contains(".rs"))
        .collect();
    assert_eq!(
        rows.len(),
        OUTBOUND.len(),
        "SECURITY.md's table has {} rows against {} declared call sites: {rows:#?}",
        rows.len(),
        OUTBOUND.len()
    );
}

/// Issue #1019: every request is in the list a person reads, held by the list above. A place that
/// sends says which feature its rows are under and lists them there, or says why it lists nothing.
#[test]
fn every_outbound_place_lists_its_requests_or_says_why_it_lists_nothing() {
    let read = |path: &str| {
        let text = fs::read_to_string(workspace_root().join(path)).expect(path);
        // Without its comments, where a call says nothing, and its spaces, so that where a line
        // breaks says nothing either.
        production_only(&text)
            .lines()
            .filter(|line| !line.trim_start().starts_with("//"))
            .flat_map(str::split_whitespace)
            .collect::<String>()
    };
    let lists = |text: &str, feature: Feature| {
        text.match_indices(&format!("(Feature::{feature:?},"))
            .any(|(at, _)| text[..at].ends_with(|c: char| c.is_alphanumeric() || c == '_'))
    };
    assert!(
        !lists("let_=(Feature::GitHub,1)", Feature::GitHub),
        "no call"
    );
    let mut under = BTreeSet::new();
    for site in OUTBOUND {
        match site.logs {
            Logs::Under(feature) => {
                assert!(under.insert(feature), "two places list under {feature:?}");
                // The first argument of a call, so that naming it somewhere is not enough.
                assert!(
                    lists(&read(site.path), feature),
                    "{} says its requests are listed under {feature:?}, and nothing in it lists \
                     one: send with `agent_runtime::listed::send`, or say what was asked with \
                     `tervin_core::requests::asked`",
                    site.path
                );
            }
            Logs::Nothing(why) => assert!(!why.trim().is_empty(), "{}", site.path),
        }
    }
    let all: BTreeSet<Feature> = Feature::ALL.iter().copied().collect();
    assert_eq!(under, all, "a feature nobody lists under");

    // An HTTP request that goes round the list, or an answer whose size it would not know.
    let allowed = [
        "crates/agent-runtime/src/listed.rs",
        "crates/tervin-connect/src/http.rs",
    ];
    for path in production_sources() {
        let path = path.to_string_lossy();
        if allowed.contains(&&*path) {
            continue;
        }
        let text = read(&path);
        // `.send()` with nothing in it is reqwest's alone: a channel's takes what it sends.
        let mut round = vec![".send()", "reqwest::get(", "reqwest::blocking"];
        if path != "crates/tervin-core/src/requests.rs" {
            // What a test turns on to have its own servers listed.
            round.push("list_loopback_too");
        }
        if text.contains("reqwest") || text.contains("listed::") {
            round.extend([
                ".execute(",
                ".chunk()",
                ".bytes_stream()",
                ".bytes().await",
                ".text().await",
                ".json().await",
                ".json::<",
            ]);
        }
        for shape in round {
            assert!(
                !text.contains(shape),
                "{path} has `{shape}`, so a request or its answer is not in the list a person \
                 reads in Diagnostics. Use `agent_runtime::listed`."
            );
        }
    }
}

/// A connector's host is a row's word for where a press goes, so each one is in both lists.
#[test]
fn every_connectors_host_is_named_in_the_evidence_and_the_document() {
    let path = "crates/tervin-connect/src/http.rs";
    let site = OUTBOUND.iter().find(|site| site.path == path);
    let site = site.expect("the connectors' site");
    let document = fs::read_to_string(workspace_root().join("SECURITY.md")).expect("SECURITY.md");
    let row = document
        .lines()
        .find(|line| line.starts_with("| `tervin-connect/src/http.rs`"))
        .expect("the connectors' row");
    for connector in tervin_connect::registry() {
        let named_by_the_person = format!("the {}", connector.display);
        let places = if connector.hosts.is_empty() {
            vec![named_by_the_person.as_str()]
        } else {
            connector.hosts.to_vec()
        };
        for place in places {
            assert!(site.reaches.contains(place), "OUTBOUND lacks {place}");
            assert!(row.contains(place), "SECURITY.md lacks {place}");
        }
    }
}

// -------------------------------------------------- the fixture's one word: dev-only

/// The cargo feature that compiles `session-manager/src/sshd_fixture.rs` at all.
const FIXTURE_FEATURE: &str = "sshd-fixture";

/// Every `Cargo.toml` this workspace resolves: the root's, and one per crate.
///
/// The whole set rather than the two manifests that mention the feature today, because
/// the property is about the workspace and not about two files: a crate added tomorrow
/// that dev-depends on the fixture is fine, and one that plainly depends on it is the
/// regression this catches.
fn workspace_manifests(root: &Path) -> Vec<PathBuf> {
    let mut found = vec![PathBuf::from("Cargo.toml")];
    let crates = root.join("crates");
    let entries = fs::read_dir(&crates).unwrap_or_else(|e| panic!("{}: {e}", crates.display()));
    for entry in entries.flatten() {
        let manifest = entry.path().join("Cargo.toml");
        if manifest.is_file() {
            if let Ok(relative) = manifest.strip_prefix(root) {
                found.push(relative.to_path_buf());
            }
        }
    }
    found.sort();
    found
}

/// A manifest line with its comment removed, so prose about the fixture is not read as
/// a line that switches it on.
///
/// Quote-aware, because a `#` inside a string is data — a `[target.'cfg(…)']` key, a URL
/// fragment — and quote-aware only that far: an escaped quote inside a basic string
/// would close the string early here. No manifest in this workspace has one, and the way
/// this is wrong is a comment read as code, which is a test that asks rather than one
/// that misses.
fn without_comment(line: &str) -> &str {
    let mut quote: Option<char> = None;
    for (at, c) in line.char_indices() {
        match quote {
            Some(open) if c == open => quote = None,
            Some(_) => {}
            None if c == '"' || c == '\'' => quote = Some(c),
            None if c == '#' => return &line[..at],
            None => {}
        }
    }
    line
}

/// The one word in the fixture's row that nothing was holding: *dev-dependencies*.
///
/// [`OUTBOUND`]'s seventh entry and `SECURITY.md`'s row for it make the same claim — the
/// sshd fixture binds a loopback port and probes it, and neither is in a build anybody
/// can download, because `sshd-fixture` is switched on only from `[dev-dependencies]`.
/// The workspace's `resolver = "2"` is what makes that a boundary rather than a habit: a
/// dev-dependency's features are not unified into a normal build. But the boundary is one
/// line of TOML wide. Moving `tervin-app`'s `session-manager = { workspace = true,
/// features = ["sshd-fixture"] }` out of `[dev-dependencies]` and into `[dependencies]`
/// puts a listening socket in the shipped binary, and until this test it broke nothing.
///
/// The sweep above cannot see that: it reads source text, and a feature gate is in the
/// dependency graph rather than in the file — which is exactly why `sshd_fixture.rs` is
/// *declared* in [`OUTBOUND`] rather than exempted from it. This is the other half, done
/// where the graph's input is: every manifest in the workspace, read line by line, each
/// mention of the feature charged to the table it sits under.
///
/// What it does not cover, in this file's habit of saying so:
///
/// - **It is a line scan, not a TOML parse.** `tervin-app` has no `toml` dev-dependency,
///   and adding one in order to assert a property *of that same manifest* is a strange
///   trade. So the shapes it reads are the shapes cargo's own documentation writes: a
///   table header alone on its line, and a mention on some line under it. A dependency
///   table spelled inline at the top level, or a mention inside a multi-line array whose
///   continuation begins with `[`, would be charged to the wrong table — loudly, as a
///   failure somebody reads, which is the direction to be wrong in.
/// - **It reads the manifests, not the resolution.** `cargo tree -e features` would
///   answer the question directly and needs a resolver run and a parse of its output;
///   this asserts the property that resolution follows from, which is where a person
///   actually makes the mistake.
#[test]
fn the_sshd_fixture_is_switched_on_only_from_a_dev_dependency() {
    let root = workspace_root();
    let manifests = workspace_manifests(&root);
    // Ten crates and the root today. An empty or truncated walk would make every
    // assertion below vacuously true against manifests it never opened.
    assert!(
        manifests.len() > 5,
        "walked {} manifests under this workspace — the walk is broken",
        manifests.len()
    );

    // Where the feature is declared, and every line that switches it on: manifest, line
    // number, the table it sits under, and the line itself.
    let mut declared: Vec<String> = Vec::new();
    let mut switched_on: Vec<(String, usize, String, String)> = Vec::new();

    for relative in &manifests {
        let absolute = root.join(relative);
        let text =
            fs::read_to_string(&absolute).unwrap_or_else(|e| panic!("{}: {e}", absolute.display()));
        // The implicit top-level table, which is where a line before any header sits.
        let mut table = String::new();
        for (index, raw) in text.lines().enumerate() {
            let line = without_comment(raw).trim();
            if let Some(header) = line.strip_prefix('[') {
                // `[[bin]]` as well as `[dependencies]`: the name is what matters and the
                // second bracket is not part of it.
                table = header
                    .trim_end_matches(']')
                    .trim_start_matches('[')
                    .trim()
                    .to_string();
                continue;
            }
            if !line.contains(FIXTURE_FEATURE) {
                continue;
            }
            // `sshd-fixture = ["dep:tempfile"]` under `[features]` is the declaration:
            // it says the feature exists, not that anything turns it on. A *value*
            // mentioning it under the same table — `default = ["sshd-fixture"]` — is the
            // opposite, and falls through to be charged like any other switch.
            let key = line
                .split('=')
                .next()
                .unwrap_or("")
                .trim()
                .trim_matches('"');
            if table == "features" && key == FIXTURE_FEATURE {
                declared.push(format!("{}:{}", relative.display(), index + 1));
                continue;
            }
            switched_on.push((
                relative.display().to_string(),
                index + 1,
                table.clone(),
                line.to_string(),
            ));
        }
    }

    // The dev table and its platform-specific form, and nothing else. `[dependencies]`,
    // `[build-dependencies]` and `[features]` all reach a build somebody can download.
    let dev_only =
        |table: &str| table == "dev-dependencies" || table.ends_with(".dev-dependencies");
    let shipped: Vec<&(String, usize, String, String)> = switched_on
        .iter()
        .filter(|(_, _, table, _)| !dev_only(table))
        .collect();
    assert!(
        shipped.is_empty(),
        "`{FIXTURE_FEATURE}` is switched on outside `[dev-dependencies]`: {shipped:#?}\n\
         That compiles `session-manager/src/sshd_fixture.rs` into a build somebody can \
         download — a loopback listener, the TcpStream that probes it, and a daemon \
         spawned with keys on disk. OUTBOUND's row for that file and SECURITY.md's row \
         for it both say it is dev-only. Move the line back, or make both sentences true."
    );

    // Two anchors, because a scan that found nothing would pass in silence. If the
    // feature were renamed, `sshd_fixture.rs` would still be in OUTBOUND and the sweep
    // above would still be green while this test asserted a property of a word that no
    // longer appears anywhere.
    assert_eq!(
        declared.len(),
        1,
        "`{FIXTURE_FEATURE}` is declared in {} places ({declared:?}); it is one feature, \
         declared by the crate that owns the fixture, and a scan that cannot find that \
         declaration is not scanning for the right word",
        declared.len()
    );
    assert!(
        !switched_on.is_empty(),
        "nothing in this workspace switches `{FIXTURE_FEATURE}` on, so the assertion \
         above was made about an empty list. Either the fixture is dead code and its \
         OUTBOUND row and SECURITY.md row should go with it, or this scan is looking \
         for the wrong string."
    );

    // And the claim this protects is still the claim being made. A test guarding a
    // sentence that has been reworded elsewhere guards nothing.
    let site = OUTBOUND
        .iter()
        .find(|site| site.path.ends_with("sshd_fixture.rs"))
        .expect("OUTBOUND has no entry for the sshd fixture any more, so this test holds a manifest to a promise nothing makes");
    assert!(
        site.reaches.contains(FIXTURE_FEATURE) && site.reaches.contains("dev-dependencies"),
        "OUTBOUND's row for {} no longer says the fixture is behind `{FIXTURE_FEATURE}` \
         and enabled only from dev-dependencies, which is the sentence this test exists \
         to make checkable: {}",
        site.path,
        site.reaches
    );

    let security = fs::read_to_string(root.join("SECURITY.md"))
        .expect("SECURITY.md is not where this test looks for it");
    let row = security
        .lines()
        .find(|line| line.starts_with("| `") && line.contains("sshd_fixture.rs"))
        .expect("SECURITY.md's enumeration has no row for the sshd fixture");
    assert!(
        row.contains(FIXTURE_FEATURE) && row.contains("dev-dependencies"),
        "SECURITY.md's row for the sshd fixture no longer says it is compiled only \
         behind `{FIXTURE_FEATURE}`, which only dev-dependencies enable. That is the \
         claim this test checks the manifests actually keep: {row}"
    );
}

// ----------------------------------------------------------- what is on the wire

/// A real OpenAI-compatible endpoint that keeps every byte it was sent.
///
/// Written by hand for the same reason `agent-runtime/tests/local_model.rs` writes one:
/// this test is about the exact bytes, and a server framework would parse and re-render
/// them into something that is no longer evidence. The *whole* request is recorded —
/// request line, headers and body — because a header is as good a place to smuggle
/// something as a JSON field, and a check on the body alone would not see it.
struct Recorder {
    base_url: String,
    requests: std::sync::Arc<tokio::sync::Mutex<Vec<String>>>,
}

async fn recorder(model: &str) -> Recorder {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("no loopback port");
    let port = listener.local_addr().expect("no local address").port();
    let models = serde_json::json!({
        "object": "list",
        "data": [{ "id": model, "object": "model" }],
    })
    .to_string();

    let requests = std::sync::Arc::new(tokio::sync::Mutex::new(Vec::new()));
    let recorded = requests.clone();

    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                return;
            };
            let models = models.clone();
            let recorded = recorded.clone();
            tokio::spawn(async move {
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                let mut body_at = None;
                loop {
                    let Ok(read) = socket.read(&mut buf).await else {
                        return;
                    };
                    if read == 0 {
                        return;
                    }
                    raw.extend_from_slice(&buf[..read]);
                    if body_at.is_none() {
                        body_at = raw
                            .windows(4)
                            .position(|w| w == b"\r\n\r\n")
                            .map(|at| at + 4);
                    }
                    if let Some(start) = body_at {
                        let head = String::from_utf8_lossy(&raw[..start]).to_lowercase();
                        let announced = head
                            .split("content-length:")
                            .nth(1)
                            .and_then(|rest| rest.split("\r\n").next())
                            .and_then(|v| v.trim().parse::<usize>().ok())
                            .unwrap_or(0);
                        if raw.len() >= start + announced {
                            break;
                        }
                    }
                }

                let request = String::from_utf8_lossy(&raw).to_string();
                let is_models = request.starts_with("GET /v1/models");
                recorded.lock().await.push(request);

                if is_models {
                    let _ = socket
                        .write_all(
                            format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                                 Content-Length: {}\r\nConnection: close\r\n\r\n{models}",
                                models.len()
                            )
                            .as_bytes(),
                        )
                        .await;
                    return;
                }

                // Enough of a stream that the turn finishes rather than being left
                // hanging on a socket the test then has to time out on.
                let _ = socket
                    .write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\
                          Connection: close\r\n\r\n",
                    )
                    .await;
                let _ = socket
                    .write_all(
                        b"data: {\"choices\":[{\"delta\":{\"content\":\"ok\"},\"index\":0}]}\n\n\
                          data: [DONE]\n\n",
                    )
                    .await;
            });
        }
    });

    Recorder {
        base_url: format!("http://127.0.0.1:{port}/v1"),
        requests,
    }
}

/// Wait until the endpoint has been asked something with a body, or give up saying so.
///
/// This used to wait for a count, and the count was two: one `GET /v1/models`, then the
/// turn. That stopped being the sequence when identification landed — discovery now asks
/// a product's own route as well, once per identifier, and how many identifiers there are
/// belongs to `identify.rs` rather than to this test. Waiting for the first `POST` is the
/// same wait without a number in it, and it leaves the assertions free to hold the shape
/// of everything before it rather than its length.
async fn wait_for_turn(recorder: &Recorder) -> Vec<String> {
    // Generous: this is a loopback socket and a local process, so the only thing this
    // bound is protecting against is a hang, not slowness.
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        let seen = recorder.requests.lock().await.clone();
        if seen.iter().any(|request| request.starts_with("POST ")) {
            return seen;
        }
        if Instant::now() > deadline {
            panic!(
                "the endpoint was asked {} times and none of them was the turn: {seen:#?}",
                seen.len()
            );
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn no_outbound_call_carries_scrollback_files_or_environment() {
    use agent_runtime::local::LocalModelRuntime;
    use agent_runtime::runtime::{AgentRuntime, Attachment, LaunchConfig};
    use tervin_core::ThreadId;

    // Two real files. One is attached; the other is not, and is what a leak would most
    // plausibly look like — a file that happened to be nearby.
    let dir = tempfile::tempdir().expect("no temp dir");
    let attached = dir.path().join("attached.txt");
    let unattached = dir.path().join("private-notes.txt");
    fs::write(&attached, "CONTENTS-OF-THE-ATTACHED-FILE\n").expect("write");
    fs::write(&unattached, "CONTENTS-NOBODY-ATTACHED\n").expect("write");

    // Real values out of the real process environment, so the check is against what is
    // actually here rather than against a variable this test planted for itself.
    let path_var = std::env::var("PATH").unwrap_or_default();
    assert!(
        path_var.len() > 8,
        "PATH is empty in this process, so the environment assertion below would pass \
         on a substring of nothing"
    );

    let selection = "SELECTED-TERMINAL-OUTPUT-abc123";
    let prompt = "what does this do?";

    // Everything here is on this Mac, which the list of requests leaves out.
    requests::list_loopback_too();
    let endpoint = recorder("test-model").await;
    // A key, because SECURITY.md now claims identification withholds one and a runtime
    // configured without a key could not tell a deliberate omission from having nothing
    // to send. The value is this test's own, so finding it on the wire is unambiguous.
    let key = "TOKEN-FOR-THE-MODEL-API-only";
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url)
        .with_api_key(Some(key.to_string()));

    // Discovery first, because that is the call spec 19.5's original wording could not
    // account for: it runs at startup, outside any turn.
    let discovery = runtime.discover().await;
    assert!(discovery.available, "the recorder did not answer discovery");

    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().to_string_lossy().to_string())
        .with_prompt(prompt);
    // Named explicitly so the turn is the only `POST` and the only request with a body:
    // with no model, `launch` asks for the list again and the assertions below would be
    // reading a different conversation.
    config.model = Some("test-model".to_string());
    config.attachments = vec![
        Attachment::File {
            path: attached.to_string_lossy().to_string(),
        },
        Attachment::Selection {
            text: selection.to_string(),
        },
    ];
    let _launched = runtime.launch(config).await.expect("launch failed");

    let seen = wait_for_turn(&endpoint).await;
    let at = seen
        .iter()
        .position(|request| request.starts_with("POST "))
        .expect("wait_for_turn returned without a POST in the list");
    let (discovery_calls, turns) = seen.split_at(at);
    let turn = &turns[0];
    assert_eq!(
        turns.len(),
        1,
        "the turn was sent more than once, so the assertions below are about one of \
         several conversations: {turns:#?}"
    );

    // --- the discovery calls: the model list, then identification, and no body on any
    // of them. The count is not asserted because it belongs to `identify.rs`; the shape
    // is, because the shape is what SECURITY.md's row promises.
    let models = discovery_calls
        .first()
        .unwrap_or_else(|| panic!("nothing was asked before the turn: {seen:#?}"));
    assert!(
        models.starts_with("GET /v1/models"),
        "the first request was not the model list: {models}"
    );
    for request in discovery_calls {
        assert!(
            request.starts_with("GET "),
            "discovery sent something other than a GET, and it runs before any turn: \
             {request}"
        );
        let body = request.split_once("\r\n\r\n").map(|(_, b)| b).unwrap_or("");
        assert!(
            body.is_empty(),
            "a discovery request sent a body, and it runs before any turn: {body:?}"
        );
    }

    // --- and identification spends no credential. The key is the user's, configured for
    // the model API; a route whose semantics Tervin does not know is not a place to send
    // it, and SECURITY.md says so where somebody deciding whether to configure a remote
    // endpoint will read it.
    for request in discovery_calls.iter().skip(1) {
        assert!(
            !request.contains(key),
            "an identification request carried the endpoint's key: {request}"
        );
    }
    assert!(
        discovery_calls.len() > 1,
        "nothing was asked after the model list, so the assertion that identification \
         withholds the key was made about no requests at all: {seen:#?}"
    );

    // --- the turn: exactly the prompt and the attachments, byte for byte.
    let body = turn
        .split_once("\r\n\r\n")
        .map(|(_, b)| b)
        .unwrap_or_else(|| panic!("no body in the chat request: {turn}"));
    let sent: serde_json::Value = serde_json::from_str(body)
        .unwrap_or_else(|e| panic!("the chat request body is not JSON ({e}): {body}"));

    let messages = sent["messages"]
        .as_array()
        .unwrap_or_else(|| panic!("no messages in {sent}"));
    assert_eq!(
        messages.len(),
        1,
        "the first turn sent {} messages: {sent}",
        messages.len()
    );
    // Written out rather than built from `Attachment::to_prompt_text`, which is the code
    // under test: an expectation computed by the thing it is checking would agree with
    // any change to it, including one that started appending the environment.
    let expected = format!(
        "Relevant file: {}\n\nSelected terminal output:\n```\n{selection}\n```\n\n{prompt}",
        attached.to_string_lossy()
    );
    assert_eq!(
        messages[0]["content"].as_str(),
        Some(expected.as_str()),
        "the turn is not exactly the prompt and its attachments"
    );
    assert_eq!(messages[0]["role"].as_str(), Some("user"));

    // Belt and braces over the whole request rather than the parsed body, because a
    // header is as good a place to put something as a field. Each of these is one of
    // the three things the promise names.
    assert!(
        !turn.contains("CONTENTS-NOBODY-ATTACHED"),
        "a file nobody attached is on the wire: {turn}"
    );
    assert!(
        !turn.contains(&unattached.to_string_lossy().to_string()),
        "the path of a file nobody attached is on the wire: {turn}"
    );
    // Even the attached file goes as its path: this adapter names a file rather than
    // reading it, so accepting the attachment did not put the contents anywhere either.
    assert!(
        !turn.contains("CONTENTS-OF-THE-ATTACHED-FILE"),
        "an attachment's file contents are on the wire, and this adapter only sends the \
         path: {turn}"
    );
    assert!(
        !turn.contains(&path_var),
        "the process environment is on the wire: {turn}"
    );
    if let Ok(home) = std::env::var("HOME") {
        // The prompt, the selection and the temp directory are all built above and none
        // of them is under HOME, so a match here is something this test did not put there.
        assert!(
            !turn.contains(&home),
            "the home directory is on the wire: {turn}"
        );
    }

    // --- and the list a person can read holds each of them once, with nothing of what they said.
    // The server has the turn a moment before its client has the answer.
    let mut listed = listed_at(endpoint.base_url.trim_end_matches("/v1"));
    for _ in 0..500 {
        if listed.iter().all(|r| r.received > Some(0)) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
        listed = listed_at(endpoint.base_url.trim_end_matches("/v1"));
    }
    let count = |feature| listed.iter().filter(|r| r.feature == feature).count();
    assert_eq!(count(Feature::ModelIdentify), discovery_calls.len() - 1);
    assert_eq!(
        count(Feature::ModelEndpoint),
        2,
        "the model list and the turn"
    );
    assert!(listed
        .iter()
        .all(|r| r.by == By::Tervin && r.ended == Ended::Answered));
    assert_eq!(listed[0].sent, Some(body.len() as u64), "newest first");
    assert!(listed[0].received > Some(0), "{:?}", listed[0]);
    let list = serde_json::to_string(&requests::read()).expect("the list");
    for never in [
        key,
        prompt,
        selection,
        "test-model",
        "/v1",
        "/api/",
        "Bearer",
    ] {
        assert!(
            !list.contains(never),
            "{never} is in the list of requests: {list}"
        );
    }

    // --- the SSH probe: a connection, and not one byte on it.
    let received = tokio::task::spawn_blocking(probe_bytes_received)
        .await
        .expect("the probe thread panicked");
    assert!(
        received.is_empty(),
        "probing a host sent {received:?}. A reachability check is allowed to be a \
         connection and nothing else — anything on the socket is something the host \
         learned that nobody chose to tell it."
    );

    // --- an SSH pane: one constant, and it is the documented exception.
    let spec = session_manager::resolve(
        &session_manager::SessionKind::Ssh {
            alias: "prod".to_string(),
        },
        &[],
        None,
    );
    let marker = tervin_core::SSH_INTEGRATION_MARKER;
    assert_eq!(
        spec.env,
        vec![(marker.to_string(), "1".to_string())],
        "an ssh pane carries more than the marker: {:?}",
        spec.env
    );
    let forwarded: Vec<&String> = spec
        .args
        .iter()
        .filter(|arg| arg.starts_with("SendEnv="))
        .collect();
    assert_eq!(
        forwarded,
        vec![&format!("SendEnv={marker}")],
        "a host is being told more than that this pane is Tervin"
    );
}

/// The rows for one address, newest first.
fn listed_at(to: &str) -> Vec<Request> {
    let mut rows = requests::read().requests;
    rows.retain(|row| row.to.as_deref() == Some(to));
    rows
}

/// Stand up a real listener, probe it, and report every byte the probe sent.
///
/// Blocking, because `probe_tcp` is: it is meant to be called off the UI thread, and
/// driving it through an async shim would be testing the shim.
fn probe_bytes_received() -> Vec<u8> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("no loopback port");
    let port = listener.local_addr().expect("no local address").port();

    let accepted = std::thread::spawn(move || {
        let (mut socket, _) = listener.accept().expect("nothing connected");
        // The probe closes immediately, so the read returns EOF rather than blocking.
        // The timeout is the backstop for the case this test is looking for: a probe
        // that wrote something and then held the socket open.
        socket
            .set_read_timeout(Some(Duration::from_secs(2)))
            .expect("no read timeout");
        let mut got = Vec::new();
        let mut buf = [0u8; 1024];
        loop {
            match socket.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => got.extend_from_slice(&buf[..n]),
                Err(_) => break,
            }
        }
        got
    });

    let outcome = session_manager::probe::probe_tcp(
        "127.0.0.1",
        port,
        session_manager::probe::CONNECT_TIMEOUT,
    );
    assert!(
        matches!(outcome, session_manager::Reachability::Open { .. }),
        "the probe did not reach its own listener: {outcome:?}. Everything below would \
         then be asserting that a connection which never happened sent nothing."
    );
    let listed = listed_at(&format!("tcp://127.0.0.1:{port}"));
    assert_eq!(listed.len(), 1, "one probe is one row");
    assert_eq!(
        (listed[0].feature, listed[0].ended, listed[0].sent),
        (Feature::HostProbe, Ended::Answered, Some(0))
    );

    accepted.join().expect("the listener thread panicked")
}
