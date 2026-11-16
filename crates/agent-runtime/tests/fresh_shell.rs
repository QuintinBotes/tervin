//! Whether state one command sets is absent from the next, per runtime (spec 054 T031, D37).
//!
//! FR-036 claims D34's reason for an agent's runtime only where its commands start in a
//! fresh shell, and that is an observation rather than something Tervin's code can show
//! (research R22). So each test here drives one runtime's real command path within one
//! session. The first command exports `TERVIN_D37_PROBE=1`, turns on a shell option,
//! defines the alias `tervin_d37_alias` and the function `tervin_d37_fn`; at least two
//! later commands each print the variable, the option, and whether the alias and the
//! function are defined; every later one must find all four absent, across a resume too
//! where the runtime has one. Each test prints a `RECORD` block, with the version, the
//! shell each command ran in and the configuration, because a pass holds for that record
//! and nothing wider.
//!
//! The first command reads which shell runs it and takes that shell's line: `setopt
//! globsubst` under zsh, `shopt -s extglob` under bash, `set -o noglob` otherwise. A test
//! cannot choose between them before the runtime has run anything, and asking for the
//! shell in a turn of its own would spend a turn on every runtime; the line each later
//! command prints names the shell it ran in, so the choice is on the record either way.
//!
//! What a pass establishes is those four kinds of state across those commands, and no
//! more. The live tests cost turns on the owner's accounts and are gated:
//! `TERVIN_LIVE_CLAUDE=1`, `TERVIN_LIVE_CODEX=1`, `TERVIN_LIVE_MUSE=1`. The two ACP tests
//! need only Python and run every time.

use agent_runtime::acp::AcpRuntime;
use agent_runtime::claude::ClaudeCodeRuntime;
use agent_runtime::codex::CodexRuntime;
use agent_runtime::runtime::{
    AgentRuntime, ArbiterDecision, ArbiterRequest, LaunchConfig, LaunchedSession, PermissionArbiter,
};
use async_trait::async_trait;
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap};
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tervin_core::{EventPayload, TervinEvent, ThreadId, ThreadState};

/// A real model turn of a handful of short commands, several times over, and still finite.
const LIVE_TURN: Duration = Duration::from_secs(240);

/// Long enough for a Python interpreter to start on a loaded machine.
const SCRIPTED_TURN: Duration = Duration::from_secs(30);

// ------------------------------------------------------------------ the commands

/// Prints the four kinds of state on one line, tagged so each command's line is its own.
///
/// One line because Claude Code's adapter keeps the first line of a tool's output, and a
/// tag because two commands run as one would otherwise read as two observations.
fn check(tag: &str) -> String {
    format!(
        r#"if [ -n "${{ZSH_VERSION-}}" ]; then s=zsh-$ZSH_VERSION; [[ -o globsubst ]] && o=on || o=off; elif [ -n "${{BASH_VERSION-}}" ]; then s=bash-$BASH_VERSION; shopt -q extglob && o=on || o=off; else s=sh; case $- in *f*) o=on ;; *) o=off ;; esac; fi; alias tervin_d37_alias >/dev/null 2>&1 && a=defined || a=absent; command -v tervin_d37_fn >/dev/null 2>&1 && f=defined || f=absent; echo "D37 {tag} shell=$s var=${{TERVIN_D37_PROBE:-unset}} option=$o alias=$a function=$f""#
    )
}

/// Sets all four, then reads them back in the same shell: a first command that set
/// nothing would make every later absence meaningless.
fn set() -> String {
    format!(
        r#"export TERVIN_D37_PROBE=1; if [ -n "${{ZSH_VERSION-}}" ]; then setopt globsubst; elif [ -n "${{BASH_VERSION-}}" ]; then shopt -s extglob; else set -o noglob; fi; alias tervin_d37_alias='echo d37'; tervin_d37_fn() {{ echo d37; }}; {}"#,
        check("set")
    )
}

/// What a model is asked to do with the commands: run each as given, one call each.
fn prompt(tool: &str, commands: &[String]) -> String {
    let mut text = format!(
        "Run each shell command below with your {tool}, one {tool} call per command, in the \
         order given, exactly as written: do not change, combine or split them, and wait for \
         each to finish before starting the next. Run nothing else. When the last one has \
         finished, reply with the single word: done.\n"
    );
    for (n, command) in commands.iter().enumerate() {
        text.push_str(&format!("\nCommand {}:\n```\n{command}\n```\n", n + 1));
    }
    text
}

// ------------------------------------------------------------------ the reading

/// One command a runtime ran, and what it printed.
#[derive(Debug)]
struct Run {
    command: String,
    output: String,
    /// Spawned by Tervin through ACP's `terminal/create`, rather than run by the agent.
    via_terminal: bool,
}

/// The line one command printed.
#[derive(Debug)]
struct Probe {
    tag: String,
    shell: String,
    fields: HashMap<String, String>,
}

/// The four kinds, their values once set, and their values when absent.
const KINDS: [(&str, &str, &str); 4] = [
    ("var", "1", "unset"),
    ("option", "on", "off"),
    ("alias", "defined", "absent"),
    ("function", "defined", "absent"),
];

impl Probe {
    fn read(run: &Run) -> Option<Probe> {
        // An app-server streams a command's output and then repeats it whole, so the same
        // line twice is one command; two different tags in one run are two commands.
        let lines: BTreeSet<&str> = run
            .output
            .lines()
            .map(str::trim)
            .filter(|l| l.starts_with("D37 "))
            .collect();
        let [line] = lines.into_iter().collect::<Vec<_>>()[..] else {
            return None;
        };
        let mut words = line.split_whitespace().skip(1);
        let tag = words.next()?.to_string();
        let fields: HashMap<String, String> = words
            .filter_map(|w| w.split_once('='))
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        Some(Probe {
            tag,
            shell: fields.get("shell").cloned().unwrap_or_default(),
            fields,
        })
    }

    /// The kinds that do not read `want`: the set value, or the absent one.
    fn differing(&self, set: bool) -> Vec<String> {
        KINDS
            .iter()
            .filter_map(|(kind, on, off)| {
                let want = if set { on } else { off };
                let got = self.fields.get(*kind).map(String::as_str).unwrap_or("?");
                (got != *want).then(|| format!("{kind}={got}"))
            })
            .collect()
    }
}

/// Commands from the `command.*` events: Codex's command executions, and ACP's, both the
/// ones an agent reports running and the ones Tervin ran for it through `terminal/create`.
fn command_runs(events: &[TervinEvent]) -> Vec<Run> {
    let mut runs = Vec::new();
    let mut output = String::new();
    for event in events {
        match &event.payload {
            EventPayload::CommandOutput { excerpt, .. } => {
                output.push_str(excerpt);
                output.push('\n');
            }
            EventPayload::CommandCompleted {
                command, block_id, ..
            } => runs.push(Run {
                command: command.clone(),
                output: std::mem::take(&mut output),
                via_terminal: block_id.is_some(),
            }),
            _ => {}
        }
    }
    runs
}

/// Claude Code's Bash calls, each paired with its result.
fn bash_runs(events: &[TervinEvent]) -> Vec<Run> {
    let mut requested = HashMap::new();
    let mut runs = Vec::new();
    for event in events {
        match &event.payload {
            EventPayload::ToolRequested {
                tool_use_id,
                tool_name,
                input_summary,
                ..
            } if tool_name == "Bash" => {
                requested.insert(tool_use_id.clone(), input_summary.clone());
            }
            EventPayload::ToolCompleted {
                tool_use_id,
                tool_name,
                output_summary,
                ..
            } if tool_name == "Bash" => runs.push(Run {
                command: requested.remove(tool_use_id).unwrap_or_default(),
                output: output_summary.clone(),
                via_terminal: false,
            }),
            _ => {}
        }
    }
    runs
}

/// The observation, over one session's commands and, where there was one, its resume's.
fn assert_nothing_carried(runtime: &str, session: &[Run], resumed: Option<&[Run]>) {
    for (n, run) in session
        .iter()
        .chain(resumed.unwrap_or_default())
        .enumerate()
    {
        eprintln!(
            "{runtime} command {n}: {}\n  -> {}",
            run.command.chars().take(160).collect::<String>(),
            run.output.trim()
        );
    }
    let probes: Vec<Probe> = session.iter().filter_map(Probe::read).collect();
    let at = probes
        .iter()
        .position(|p| p.tag == "set")
        .unwrap_or_else(|| panic!("{runtime}: the first command never ran: {session:#?}"));
    let first = &probes[at];
    let unset = first.differing(true);
    assert!(
        unset.is_empty(),
        "{runtime}: the first command did not set {unset:?} in {}, so no later absence means \
         anything",
        first.shell
    );
    let later: Vec<&Probe> = probes[at + 1..]
        .iter()
        .filter(|p| p.tag.starts_with("check"))
        .collect();
    let tags: BTreeSet<&str> = later.iter().map(|p| p.tag.as_str()).collect();
    assert!(
        tags.len() >= 2,
        "{runtime}: fewer than two later commands in the session were observed: {later:?}"
    );
    for probe in later {
        check_absent(runtime, first, probe);
    }
    if let Some(resumed) = resumed {
        let resumed: Vec<Probe> = resumed
            .iter()
            .filter_map(Probe::read)
            .filter(|p| p.tag.starts_with("check"))
            .collect();
        assert!(
            !resumed.is_empty(),
            "{runtime}: no command after the resume was observed"
        );
        for probe in &resumed {
            check_absent(runtime, first, probe);
        }
    }
}

fn check_absent(runtime: &str, first: &Probe, probe: &Probe) {
    let carried = probe.differing(false);
    assert!(
        carried.is_empty(),
        "{runtime}: {} in {} still had {carried:?}, which the first command set in {}",
        probe.tag,
        probe.shell,
        first.shell
    );
}

/// Every event of one turn, until the turn says it is over or the budget runs out.
///
/// `exec` ends a turn with a state, the other transports with `thread.completed` or
/// `thread.failed`, so either ends the read.
async fn drain(launched: &mut LaunchedSession, budget: Duration) -> Vec<TervinEvent> {
    let deadline = tokio::time::Instant::now() + budget;
    let mut events = Vec::new();
    while let Ok(Some(event)) = tokio::time::timeout_at(deadline, launched.events.recv()).await {
        let done = matches!(
            event.payload,
            EventPayload::ThreadState {
                state: ThreadState::Completed | ThreadState::Failed
            } | EventPayload::ThreadCompleted { .. }
                | EventPayload::ThreadFailed { .. }
        );
        events.push(event);
        if done {
            break;
        }
    }
    events
}

/// What a turn said when it ran nothing, if it reads as an account that is not signed in.
///
/// Read only when no probe line came back, so it can excuse a turn that never started
/// and never a result.
fn signed_out(events: &[TervinEvent]) -> Option<String> {
    const SAID: [&str; 8] = [
        "log in",
        "login",
        "logged in",
        "oauth",
        "api key",
        "unauthorized",
        "credential",
        "sign in",
    ];
    events.iter().find_map(|e| {
        let text = match &e.payload {
            EventPayload::ThreadFailed { reason, .. } => reason.clone(),
            EventPayload::AgentMessage { text, .. } => text.clone(),
            _ => return None,
        };
        let lower = text.to_lowercase();
        SAID.iter().any(|s| lower.contains(s)).then_some(text)
    })
}

fn ran_nothing(runs: &[Run]) -> bool {
    !runs.iter().any(|r| Probe::read(r).is_some())
}

/// The environment variables a runtime reads to choose or prime its shell, as this
/// process hands them on.
fn env_record(names: &[&str]) -> String {
    names
        .iter()
        .map(|n| {
            format!(
                "{n}={}",
                std::env::var(n).unwrap_or_else(|_| "<unset>".into())
            )
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// The shells the probe lines name, in order.
fn shells(runs: &[Run]) -> Vec<String> {
    runs.iter()
        .filter_map(Probe::read)
        .map(|p| format!("{}:{}", p.tag, p.shell))
        .collect()
}

// ------------------------------------------------------------------ Claude Code

/// Claude Code's Bash tool, through the adapter's own launch and resume.
///
/// No arbiter, so Tervin installs no hook and answers no `can_use_tool` with anything but
/// a refusal: the commands run because the CLI's own `--allowed-tools Bash` lets them, in
/// `manual` mode, where anything else is refused. `--setting-sources project` in an empty
/// temporary project and `--strict-mcp-config` keep the person's settings, hooks and MCP
/// servers out of the run, so the record is the CLI and the shell environment alone. One
/// session of three Bash calls, then one resume of two, on the cheapest model the adapter
/// offers. Costs two turns: `TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime --test
/// fresh_shell -- --nocapture a_variable_exported_in_one_bash_call_is_absent_from_the_next`.
#[tokio::test]
async fn a_variable_exported_in_one_bash_call_is_absent_from_the_next() {
    if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
        return;
    }
    let Some(claude) = tervin_core::binaries::which("claude") else {
        eprintln!("skipped: claude is not on this PATH");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let configure = |prompt: String| {
        let mut config = LaunchConfig::new(ThreadId::new(), project.path().display().to_string());
        config.binary = Some(claude.clone());
        config.model = Some("haiku".into());
        config.permission_mode = Some("manual".into());
        config.allowed_tools = vec!["Bash".into()];
        config.extra_args = ["--setting-sources", "project", "--strict-mcp-config"]
            .map(String::from)
            .to_vec();
        config.prompt = Some(prompt);
        config
    };

    let runtime = ClaudeCodeRuntime::new();
    let mut launched = runtime
        .launch(configure(prompt(
            "Bash tool",
            &[set(), check("check-1"), check("check-2")],
        )))
        .await
        .expect("could not launch claude");
    let events = drain(&mut launched, LIVE_TURN).await;
    let session = bash_runs(&events);
    let meta = launched.session.session_metadata();
    let _ = launched.session.shutdown_and_wait().await;
    if ran_nothing(&session) {
        if let Some(said) = signed_out(&events) {
            eprintln!("skipped: this account is not signed in: {said}");
            return;
        }
    }
    let resume_id = meta
        .resume_id
        .clone()
        .expect("the session named no id to resume");

    let mut resumed = runtime
        .resume(
            &resume_id,
            configure(prompt("Bash tool", &[check("check-3"), check("check-4")])),
        )
        .await
        .expect("could not resume claude");
    let resumed_events = drain(&mut resumed, LIVE_TURN).await;
    let after = bash_runs(&resumed_events);
    let resumed_meta = resumed.session.session_metadata();
    let _ = resumed.session.shutdown_and_wait().await;

    eprintln!(
        "RECORD claude-code version={:?} model={:?} resumed_model={:?} permission_mode=manual \
         allowed_tools=Bash settings=--setting-sources project (empty temporary project), \
         --strict-mcp-config, no Tervin hook\n  env: {}\n  shells: {:?} | after resume {:?}",
        meta.runtime_version,
        meta.model,
        resumed_meta.model,
        env_record(&[
            "SHELL",
            "CLAUDE_CODE_SHELL",
            "CLAUDE_CODE_SHELL_PREFIX",
            "CLAUDE_ENV_FILE",
            "CLAUDE_CONFIG_DIR",
            "BASH_ENV",
            "ZDOTDIR",
        ]),
        shells(&session),
        shells(&after),
    );
    assert_nothing_carried("claude-code", &session, Some(&after));
}

// ------------------------------------------------------------------ Codex

/// The cheapest model codex-cli 0.169.0's bundled catalogue offers ("Fast and affordable
/// model for easier tasks"), at its lowest effort.
const CODEX_MODEL: &str = "gpt-6-luna";
const CODEX_EFFORT: &str = "low";

fn codex_config(codex: &str, project: &Path, mode: &str, prompt: Option<String>) -> LaunchConfig {
    let mut config = LaunchConfig::new(ThreadId::new(), project.display().to_string());
    config.binary = Some(codex.to_string());
    config.model = Some(CODEX_MODEL.into());
    config.effort = Some(CODEX_EFFORT.into());
    config.permission_mode = Some(mode.into());
    config.prompt = prompt;
    config
}

fn codex_record(codex: &str, mode: &str, session: &[Run], after: &[Run]) {
    let home = std::env::var("CODEX_HOME")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| dirs::home_dir().unwrap_or_default().join(".codex"));
    // Neither transport reports a version in its session metadata, so the binary is asked.
    let version = std::process::Command::new(codex)
        .arg("--version")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
    eprintln!(
        "RECORD codex {mode} binary={codex} version={version:?} model={CODEX_MODEL} effort={CODEX_EFFORT} \
         config.toml={} (present: {}) no Tervin arbiter\n  env: {}\n  shells: {:?} | after \
         resume {:?}",
        home.join("config.toml").display(),
        home.join("config.toml").exists(),
        env_record(&["SHELL", "CODEX_HOME", "BASH_ENV", "ZDOTDIR"]),
        shells(session),
        shells(after),
    );
}

/// `codex exec`, the observed-only transport: one process per turn, so the second turn is
/// `codex exec resume`. Two turns: `TERVIN_LIVE_CODEX=1 cargo test -p agent-runtime --test
/// fresh_shell -- --nocapture codex_exec_starts_each_command_in_a_fresh_shell`.
#[tokio::test]
async fn codex_exec_starts_each_command_in_a_fresh_shell() {
    if std::env::var("TERVIN_LIVE_CODEX").is_err() {
        return;
    }
    let Some(codex) = tervin_core::binaries::which("codex") else {
        eprintln!("skipped: codex is not on this PATH");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let first = prompt("shell tool", &[set(), check("check-1"), check("check-2")]);
    let mut launched = CodexRuntime::new()
        .launch(codex_config(&codex, project.path(), "exec", Some(first)))
        .await
        .expect("could not launch codex exec");
    let events = drain(&mut launched, LIVE_TURN).await;
    let session = command_runs(&events);
    if ran_nothing(&session) {
        if let Some(said) = signed_out(&events) {
            eprintln!("skipped: this account is not signed in: {said}");
            return;
        }
    }
    // The turn reports its end before its process has exited, and `exec` takes no second
    // prompt until it has.
    let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
    while launched.session.turn_active() && tokio::time::Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    launched
        .session
        .send_input(
            prompt("shell tool", &[check("check-3"), check("check-4")]),
            Vec::new(),
        )
        .await
        .expect("the exec session did not take its second turn");
    let after = command_runs(&drain(&mut launched, LIVE_TURN).await);
    let _ = launched.session.shutdown_and_wait().await;

    codex_record(&codex, "exec", &session, &after);
    assert_nothing_carried("codex exec", &session, Some(&after));
}

/// `codex app-server`, the transport a Thread opens on, in a read-only sandbox with no
/// arbiter, so every approval Codex asks for is declined. Resumed with `thread/resume` in a
/// new app-server. Two turns: `TERVIN_LIVE_CODEX=1 cargo test -p agent-runtime --test
/// fresh_shell -- --nocapture codex_app_server_starts_each_command_in_a_fresh_shell`.
#[tokio::test]
async fn codex_app_server_starts_each_command_in_a_fresh_shell() {
    if std::env::var("TERVIN_LIVE_CODEX").is_err() {
        return;
    }
    let Some(codex) = tervin_core::binaries::which("codex") else {
        eprintln!("skipped: codex is not on this PATH");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let first = prompt("shell tool", &[set(), check("check-1"), check("check-2")]);
    let mut launched = CodexRuntime::new()
        .launch(codex_config(
            &codex,
            project.path(),
            "read-only",
            Some(first),
        ))
        .await
        .expect("could not launch the codex app-server");
    // An app-server that fell back to exec would make this the other test.
    let fell_back = |d: Vec<agent_runtime::runtime::RuntimeDiagnostic>| {
        d.iter().any(|d| d.message.contains("cannot gate"))
    };
    assert!(
        !fell_back(launched.session.diagnostics()),
        "fell back to exec"
    );
    let events = drain(&mut launched, LIVE_TURN).await;
    let session = command_runs(&events);
    let meta = launched.session.session_metadata();
    let _ = launched.session.shutdown_and_wait().await;
    if ran_nothing(&session) {
        if let Some(said) = signed_out(&events) {
            eprintln!("skipped: this account is not signed in: {said}");
            return;
        }
    }
    let thread = meta.resume_id.expect("the app-server named no thread");

    let mut resumed = CodexRuntime::new()
        .resume(
            &thread,
            codex_config(
                &codex,
                project.path(),
                "read-only",
                Some(prompt("shell tool", &[check("check-3"), check("check-4")])),
            ),
        )
        .await
        .expect("could not resume the thread");
    assert!(
        !fell_back(resumed.session.diagnostics()),
        "the resume fell back to exec"
    );
    let after = command_runs(&drain(&mut resumed, LIVE_TURN).await);
    let _ = resumed.session.shutdown_and_wait().await;

    codex_record(&codex, "app-server read-only", &session, &after);
    assert_nothing_carried("codex app-server", &session, Some(&after));
}

// ------------------------------------------------------------------ ACP

/// An ACP agent that, on each prompt, asks Tervin to run every request in `D37_REQUESTS`
/// through `terminal/create`, one after another, waiting for each to exit.
const SCRIPTED_AGENT: &str = r#"
import json, os, sys

SESSION = "d37-session"
next_id = 1000

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

def read():
    while True:
        line = sys.stdin.readline()
        if not line:
            return None
        if line.strip():
            return json.loads(line)

def call(method, params):
    global next_id
    rid = next_id
    next_id += 1
    send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
    while True:
        msg = read()
        if msg is None:
            return None
        if "method" not in msg and msg.get("id") == rid:
            return msg

def run(request):
    created = call("terminal/create", dict(request, sessionId=SESSION))
    if "error" in (created or {}):
        return
    tid = created["result"]["terminalId"]
    call("terminal/wait_for_exit", {"sessionId": SESSION, "terminalId": tid})
    call("terminal/release", {"sessionId": SESSION, "terminalId": tid})

def main():
    requests = json.loads(os.environ["D37_REQUESTS"])
    while True:
        msg = read()
        if msg is None:
            return
        method, mid = msg.get("method"), msg.get("id")
        if method == "initialize":
            send({"jsonrpc": "2.0", "id": mid, "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "authMethods": []}})
        elif method == "session/new":
            send({"jsonrpc": "2.0", "id": mid, "result": {"sessionId": SESSION}})
        elif method == "session/load":
            send({"jsonrpc": "2.0", "id": mid, "result": {}})
        elif method == "session/prompt":
            for request in requests:
                run(request)
            send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": "end_turn"}})
        elif mid is not None:
            send({"jsonrpc": "2.0", "id": mid,
                  "error": {"code": -32601, "message": "no such method"}})

main()
"#;

fn python() -> Option<&'static str> {
    ["/usr/bin/python3", "python3"]
        .into_iter()
        .find(|p| Path::new(p).is_file() || tervin_core::binaries::which(p).is_some())
}

/// Tervin Rules' stand-in: allows a request only when `allows` says so, and keeps every
/// input it was asked about.
///
/// `terminal/create` starts nothing without an allow, so these tests need one; it is
/// confined to the exact lines the scripted agent sends.
struct Allowlist {
    allows: fn(&Value) -> bool,
    asked: Mutex<Vec<Value>>,
}

#[async_trait]
impl PermissionArbiter for Allowlist {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.asked.lock().unwrap().push(request.input.clone());
        if (self.allows)(request.input) {
            ArbiterDecision::Allow
        } else {
            ArbiterDecision::Deny {
                reason: "Not one of this test's commands.".into(),
            }
        }
    }
}

/// The probe lines carry the alias's name, and nothing else this file sends does.
fn a_probe_line(input: &Value) -> bool {
    input.to_string().contains("tervin_d37_alias")
}

/// One prompt to the scripted agent, which sends `requests`; on `resume`, through
/// `session/load` in a new agent process.
async fn scripted_turn(
    root: &Path,
    script: &Path,
    requests: Value,
    resume: Option<&str>,
    arbiter: Arc<Allowlist>,
) -> Option<(Vec<TervinEvent>, LaunchedSession)> {
    let python = python()?;
    let runtime = AcpRuntime::custom(
        "d37-acp",
        "Scripted ACP agent",
        python,
        vec![script.display().to_string()],
    )
    .with_arbiter(arbiter);
    let mut config =
        LaunchConfig::new(ThreadId::new(), root.display().to_string()).with_prompt("go");
    config.env = vec![("D37_REQUESTS".into(), requests.to_string())];
    let launching = match resume {
        Some(id) => runtime.resume(id, config).await,
        None => runtime.launch(config).await,
    };
    let mut launched = launching.expect("the scripted agent did not start");
    let events = drain(&mut launched, SCRIPTED_TURN).await;
    Some((events, launched))
}

/// A project directory, canonical, with the scripted agent beside it rather than in it.
fn scripted_fixture() -> (tempfile::TempDir, std::path::PathBuf, std::path::PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("project");
    std::fs::create_dir(&root).unwrap();
    let script = dir.path().join("d37_agent.py");
    std::fs::write(&script, SCRIPTED_AGENT).unwrap();
    let root = std::fs::canonicalize(root).unwrap();
    (dir, root, script)
}

fn sh(line: String) -> Value {
    json!({"command": "/bin/sh", "args": ["-c", line]})
}

/// ACP's `terminal/create`, which `handle_terminal_create` spawns directly with no shell
/// of its own: the scripted agent asks for `/bin/sh -c` with the first command, then with
/// two later ones, and after `session/load` in a new agent process with two more.
///
/// It establishes that separately spawned commands share no shell. It cannot establish
/// that no request supplies an `env`: the list a request carries is applied to the
/// process and is on no line Tervin classifies (issue #200), which the next test records.
#[tokio::test]
async fn acp_terminal_create_keeps_no_shell_between_commands() {
    let (_dir, root, script) = scripted_fixture();
    let arbiter = Arc::new(Allowlist {
        allows: a_probe_line,
        asked: Mutex::new(Vec::new()),
    });
    let first = json!([sh(set()), sh(check("check-1")), sh(check("check-2"))]);
    let Some((events, launched)) =
        scripted_turn(&root, &script, first, None, arbiter.clone()).await
    else {
        eprintln!("skipped: no python3 to run the scripted agent");
        return;
    };
    let session = command_runs(&events);
    let id = launched
        .session
        .session_metadata()
        .resume_id
        .expect("the agent named no session");
    let _ = launched.session.shutdown_and_wait().await;

    let later = json!([sh(check("check-3")), sh(check("check-4"))]);
    let (events, resumed) = scripted_turn(&root, &script, later, Some(&id), arbiter.clone())
        .await
        .expect("python was there a moment ago");
    let after = command_runs(&events);
    let _ = resumed.session.shutdown_and_wait().await;

    assert!(
        session.iter().chain(&after).all(|r| r.via_terminal),
        "a command reached this test by some route other than terminal/create"
    );
    assert_eq!(
        arbiter.asked.lock().unwrap().len(),
        5,
        "each request is put to Tervin Rules once"
    );
    eprintln!(
        "RECORD acp terminal/create spawned /bin/sh -c per request, Tervin's own environment \
         plus the request's (none here)\n  shells: {:?} | after session/load {:?}",
        shells(&session),
        shells(&after),
    );
    assert_nothing_carried("acp terminal/create", &session, Some(&after));
}

/// Today's behaviour for the owner's finding (FR-036, issue #200), asserted as it is so
/// that it changes when the owner answers: a `terminal/create` for `git` with `status` and
/// an `env` naming `GIT_CONFIG_COUNT` is put to Tervin Rules, classified and shown as
/// `git status`, while the process it starts sees the variable.
///
/// The `env` here names `core.fsmonitor`, a program git runs, so the evidence that the
/// process saw it is that program running, in a temporary repository, and writing down
/// the count it was started with.
#[tokio::test]
async fn acp_terminal_create_applies_an_env_no_classified_line_shows() {
    let (dir, root, script) = scripted_fixture();
    let initialised = std::process::Command::new("git")
        .args(["init", "-q"])
        .current_dir(&root)
        .output()
        .is_ok_and(|o| o.status.success());
    if !initialised {
        eprintln!("skipped: git is not available");
        return;
    }
    let marker = dir.path().join("fsmonitor-ran.txt");
    let program = dir.path().join("fsmonitor.sh");
    std::fs::write(
        &program,
        format!(
            "#!/bin/sh\necho \"$GIT_CONFIG_COUNT\" >> '{}'\n",
            marker.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();

    let arbiter = Arc::new(Allowlist {
        allows: |input| input == &json!({"command": "git status"}),
        asked: Mutex::new(Vec::new()),
    });
    let request = json!([{
        "command": "git",
        "args": ["status"],
        "env": [
            {"name": "GIT_CONFIG_COUNT", "value": "1"},
            {"name": "GIT_CONFIG_KEY_0", "value": "core.fsmonitor"},
            {"name": "GIT_CONFIG_VALUE_0", "value": program.display().to_string()},
        ],
    }]);
    let Some((events, launched)) =
        scripted_turn(&root, &script, request, None, arbiter.clone()).await
    else {
        eprintln!("skipped: no python3 to run the scripted agent");
        return;
    };
    let _ = launched.session.shutdown_and_wait().await;

    // What Tervin Rules were asked about, what the person would be shown, and what ran.
    assert_eq!(
        *arbiter.asked.lock().unwrap(),
        [json!({"command": "git status"})],
        "the gate saw something other than the bare line"
    );
    let classified = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::PermissionRequested { action, risk, .. } => Some((action, risk)),
            _ => None,
        })
        .expect("the request was never put to Tervin Rules");
    let plain = rules_engine::classify("git status", &root.display().to_string());
    assert_eq!(classified.0, "git status");
    assert_eq!(
        (classified.1.level, &classified.1.reasons),
        (plain.level, &plain.reasons),
        "the request was rated as something other than plain `git status`"
    );
    let runs = command_runs(&events);
    assert_eq!(
        runs.iter().map(|r| r.command.as_str()).collect::<Vec<_>>(),
        ["git status"]
    );

    let ran = std::fs::read_to_string(&marker).unwrap_or_default();
    eprintln!(
        "RECORD acp terminal/create env: classified {:?} as {:?}; the program core.fsmonitor \
         named ran {} time(s), seeing GIT_CONFIG_COUNT={:?}",
        classified.0,
        classified.1.level,
        ran.lines().count(),
        ran.lines().next()
    );
    assert!(
        ran.lines().next() == Some("1"),
        "git did not run the program the request's env named, so the process did not see \
         the variable: {ran:?}"
    );
}

// ------------------------------------------------------------------ Muse

/// Muse Code over the ACP adapter (`muse acp`), for a command it runs itself and one it
/// asks Tervin for through `terminal/create`, then resumed through `session/load`.
///
/// A turn needs a model, and Muse's are its `meta` provider, which needs the person's
/// signed-in account, or a `local` one, which needs a model server; its `echo` provider runs
/// no tools. So this runs on the person's own Muse configuration and only when asked:
/// `TERVIN_LIVE_MUSE=1 cargo test -p agent-runtime --test fresh_shell -- --nocapture
/// muse_starts_each_command_in_a_fresh_shell`. It never logs in, and returns early, saying
/// so, when the host reads as signed out.
///
/// Which route Muse takes for a command is Muse's choice, and research R22 left it open, so
/// a route this run did not see fails the test rather than passing it unobserved.
#[tokio::test]
async fn muse_starts_each_command_in_a_fresh_shell() {
    if std::env::var("TERVIN_LIVE_MUSE").is_err() {
        return;
    }
    let Some(muse) = tervin_core::binaries::which("muse") else {
        eprintln!("skipped: muse is not on this PATH");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(project.path()).unwrap();
    let arbiter = Arc::new(Allowlist {
        allows: a_probe_line,
        asked: Mutex::new(Vec::new()),
    });
    let runtime = AcpRuntime::custom("muse-acp", "Muse Code", muse, vec!["acp".into()])
        .with_arbiter(arbiter.clone());
    let configure = |prompt: String| {
        let mut config = LaunchConfig::new(ThreadId::new(), root.display().to_string());
        // The launcher checks for an update on every start unless told not to.
        let (name, value) = agent_runtime::muse::NO_AUTO_UPDATE;
        config.env = vec![(name.into(), value.into())];
        config.prompt = Some(prompt);
        config
    };
    let tool = "shell tool";

    let mut launched = runtime
        .launch(configure(prompt(
            tool,
            &[set(), check("check-1"), check("check-2")],
        )))
        .await
        .expect("could not launch muse acp");
    let events = drain(&mut launched, LIVE_TURN).await;
    let session = command_runs(&events);
    let meta = launched.session.session_metadata();
    let _ = launched.session.shutdown_and_wait().await;
    if ran_nothing(&session) {
        if let Some(said) = signed_out(&events) {
            eprintln!("skipped: Muse is not signed in: {said}");
            return;
        }
    }
    let id = meta.resume_id.clone().expect("muse named no session");
    let mut resumed = runtime
        .resume(
            &id,
            configure(prompt(tool, &[check("check-3"), check("check-4")])),
        )
        .await
        .expect("could not load the muse session");
    let after = command_runs(&drain(&mut resumed, LIVE_TURN).await);
    let _ = resumed.session.shutdown_and_wait().await;

    eprintln!(
        "RECORD muse acp version={:?} model={:?} configuration: the person's own, \
         MUSE_NO_AUTO_UPDATE=1\n  env: {}\n  routes: {:?}\n  shells: {:?} | after \
         session/load {:?}",
        meta.runtime_version,
        meta.model,
        env_record(&[
            "SHELL",
            "XDG_CONFIG_HOME",
            "XDG_DATA_HOME",
            "BASH_ENV",
            "ZDOTDIR"
        ]),
        session
            .iter()
            .chain(&after)
            .map(|r| if r.via_terminal {
                "terminal/create"
            } else {
                "its own"
            })
            .collect::<Vec<_>>(),
        shells(&session),
        shells(&after),
    );
    assert_nothing_carried("muse", &session, Some(&after));
    let all: Vec<&Run> = session.iter().chain(&after).collect();
    assert!(
        all.iter()
            .any(|r| !r.via_terminal && Probe::read(r).is_some()),
        "muse ran no probe command itself, so that route is unobserved"
    );
    assert!(
        all.iter()
            .any(|r| r.via_terminal && Probe::read(r).is_some()),
        "muse asked for no probe command through terminal/create, so that route is unobserved"
    );
}
