//! The file panel's language servers (#989), over a real pipe.
//!
//! The server is this test binary again, started through a script called `rust-analyzer` on the
//! test's PATH, so what Tervin finds, asks about and starts is a real program: see
//! [`the_server_the_tests_start`]. It has no compiler in it; `an_installed_server_answers` runs
//! each real server this machine has.

mod throwaway_home;

use std::io::{BufRead, BufReader, Read, Write};
use std::os::fd::FromRawFd;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tervin_app::language_server::{self as lsp, Ask, Position, Row};
use tervin_app::state::AppState;

const TIMEOUT: Duration = Duration::from_secs(20);

/// `HOME` and `PATH` are the process's.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

struct Project {
    state: Arc<AppState>,
    root: PathBuf,
    /// Where the server's program, its `mode` and its record of what it was sent are.
    tools: PathBuf,
    path_before: Option<std::ffi::OsString>,
    _dirs: (tempfile::TempDir, tempfile::TempDir),
    _home: throwaway_home::ThrowawayHome,
    _turn: MutexGuard<'static, ()>,
}

impl Project {
    fn new(mode: &str) -> Self {
        let turn = one_at_a_time();
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let (project, tools) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let root = project.path().canonicalize().unwrap();
        let bin = tools.path().canonicalize().unwrap();
        std::fs::write(root.join("a.rs"), "fn a() {}\n").unwrap();
        std::fs::write(root.join("b.rs"), "fn b() {}\n").unwrap();
        std::fs::write(bin.join("mode"), mode).unwrap();
        serve(&bin);
        let path_before = std::env::var_os("PATH");
        let mut dirs = vec![bin.clone()];
        dirs.extend(std::env::split_paths(
            path_before.as_deref().unwrap_or_default(),
        ));
        std::env::set_var("PATH", std::env::join_paths(dirs).unwrap());
        let state = AppState::new().expect("could not build application state");
        *state.project_root.lock() = root.clone();
        Self {
            state,
            root,
            tools: bin,
            path_before,
            _dirs: (project, tools),
            _home: home,
            _turn: turn,
        }
    }

    fn at(&self, name: &str) -> String {
        self.root.join(name).display().to_string()
    }

    fn state(&self, name: &str) -> Row {
        lsp::state(&self.state, &self.at(name), false).expect("no bar")
    }

    /// The person's yes, for exactly what the bar shows.
    fn agree(&self, name: &str) -> Row {
        let offer = self.state(name).offer.expect("nothing was offered");
        lsp::switch(
            &self.state,
            &self.at(name),
            Some((offer.program, offer.args, offer.folder)),
        )
        .expect("the yes was refused")
    }

    fn sync(&self, name: &str, text: &str) -> Row {
        lsp::sync(
            &self.state,
            "main",
            &self.at(name),
            Some(text.into()),
            false,
        )
        .unwrap()
    }

    fn until(&self, name: &str, what: &str, done: impl Fn(&Row) -> bool) -> Row {
        let deadline = Instant::now() + TIMEOUT;
        loop {
            let row = self.state(name);
            if done(&row) {
                return row;
            }
            assert!(
                Instant::now() < deadline,
                "timed out waiting for {what}: {row:?}"
            );
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    /// Agreed, started, and handed `text`.
    fn running(mode: &str, text: &str) -> (Self, Row) {
        let project = Self::new(mode);
        assert_eq!(project.agree("a.rs").state, "idle");
        project.sync("a.rs", text);
        let row = project.until("a.rs", "an answer", |r| r.state != "starting");
        (project, row)
    }

    fn ask(&self, version: i64, what: Ask, at: Position) -> Result<lsp::Answer, String> {
        lsp::ask(&self.state, "main", &self.at("a.rs"), version, what, at)
    }

    /// Every message the server was sent.
    fn sent(&self) -> Vec<Value> {
        std::fs::read_to_string(self.tools.join("sent"))
            .unwrap_or_default()
            .lines()
            .filter_map(|l| serde_json::from_str(l).ok())
            .collect()
    }

    fn was_sent(&self, method: &str) -> usize {
        self.sent().iter().filter(|m| m["method"] == method).count()
    }

    fn pids(&self) -> Vec<i32> {
        std::fs::read_to_string(self.tools.join("pids"))
            .unwrap_or_default()
            .lines()
            .filter_map(|l| l.trim().parse().ok())
            .collect()
    }

    fn audit(&self) -> Vec<(String, Option<String>)> {
        let rows = self.state.store.recent_audit(50).unwrap();
        rows.into_iter().map(|r| (r.action, r.decision)).collect()
    }
}

impl Drop for Project {
    fn drop(&mut self) {
        self.state.language_servers.stop_all();
        if let Some(path) = self.path_before.take() {
            std::env::set_var("PATH", path);
        }
    }
}

/// Put a `rust-analyzer` in `dir` that is this binary. libtest prints to standard output, so the
/// protocol goes out on descriptor 3.
fn serve(dir: &Path) {
    let script = format!(
        "#!/bin/sh\necho $$ >> '{0}/pids'\nTERVIN_TEST_SERVER='{0}' exec '{1}' --exact the_server_the_tests_start --nocapture 3>&1 >/dev/null\n",
        dir.display(),
        std::env::current_exe().unwrap().display()
    );
    let program = dir.join("rust-analyzer");
    std::fs::write(&program, script).unwrap();
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
}

fn alive(pid: i32) -> bool {
    // SAFETY: signal 0 only asks whether the process exists.
    unsafe { libc::kill(pid, 0) == 0 }
}

/// Not a claim of its own: the server the others start. It reports one error per `bad` in a text,
/// at the place the word is, and answers a hover with the position it was asked about.
#[test]
fn the_server_the_tests_start() {
    let Ok(dir) = std::env::var("TERVIN_TEST_SERVER") else {
        return;
    };
    let dir = PathBuf::from(dir);
    let mode = std::fs::read_to_string(dir.join("mode")).unwrap();
    let is = |name: &str| mode.split(' ').any(|m| m == name);
    // SAFETY: descriptor 3 is the pipe the script opened for this process alone.
    let mut out = unsafe { std::fs::File::from_raw_fd(3) };
    let mut input = BufReader::new(std::io::stdin());
    let mut record = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join("sent"))
        .unwrap();
    let frame = |v: Value| {
        let body = v.to_string();
        format!("Content-Length: {}\r\n\r\n{body}", body.len()).into_bytes()
    };
    if is("exits") {
        eprintln!("cannot find the toolchain");
        std::process::exit(3);
    }
    if is("noise") {
        out.write_all(b"Listening on stdio\n").unwrap();
    }
    if is("huge") {
        out.write_all(b"Content-Length: 999999999\r\n\r\n").unwrap();
    }
    if is("child") {
        // As rust-analyzer starts cargo: in a group of its own.
        use std::os::unix::process::CommandExt;
        // Never waited for: ending it is what the test is about.
        #[allow(clippy::zombie_processes)]
        let child = std::process::Command::new("/bin/sleep")
            .arg("60")
            .process_group(0)
            .spawn()
            .unwrap();
        std::fs::write(dir.join("child"), child.id().to_string()).unwrap();
    }
    let mut first_uri = Value::Null;
    loop {
        let mut length = 0;
        loop {
            let mut line = String::new();
            if input.read_line(&mut line).unwrap_or(0) == 0 {
                std::process::exit(0);
            }
            if let Some(n) = line.strip_prefix("Content-Length: ") {
                length = n.trim().parse().unwrap();
            }
            if line.trim().is_empty() {
                break;
            }
        }
        let mut body = vec![0; length];
        input.read_exact(&mut body).unwrap();
        let message: Value = serde_json::from_slice(&body).unwrap();
        writeln!(record, "{message}").unwrap();
        let id = message["id"].clone();
        let params = &message["params"];
        let mut say = |v: Value| {
            let bytes = frame(v);
            if is("split") {
                // Two bytes at a time, so a header and a UTF-8 character both arrive in halves.
                for piece in bytes.chunks(2) {
                    out.write_all(piece).unwrap();
                    out.flush().unwrap();
                }
            } else {
                out.write_all(&bytes).unwrap();
            }
        };
        match message["method"].as_str() {
            Some("initialize") if is("silent") => {}
            Some("initialize") => say(json!({"id": id, "result": {"capabilities": {
                "positionEncoding": if is("utf8") { "utf-8" } else { "utf-16" },
                "textDocumentSync": {"openClose": true, "change": if is("deaf") { 0 } else { 1 }},
                "hoverProvider": true, "definitionProvider": true,
                "documentFormattingProvider": !is("plain"),
                "diagnosticProvider": if is("pulls") { json!({"identifier": "x"}) } else { Value::Null },
            }}})),
            Some("initialized") if is("stuck") => loop {
                std::thread::sleep(Duration::from_secs(60));
            },
            Some("initialized") if is("shuts") => {
                // SAFETY: closes this process's own standard input, which it does not read again.
                unsafe { libc::close(0) };
                std::thread::sleep(Duration::from_secs(60));
            }
            Some("initialized") if is("ids") => {
                let id = "x".repeat(4 * 1024 * 1024);
                for _ in 0..20 {
                    say(json!({"id": id, "method": "workspace/diagnostic/refresh"}));
                }
                std::thread::sleep(Duration::from_secs(60));
            }
            Some("initialized") if is("edits") => {
                say(json!({"id": 1, "method": "workspace/applyEdit", "params": {"edit": {}}}));
                say(
                    json!({"id": 2, "method": "workspace/configuration", "params": {"items": [{}, {}]}}),
                );
                say(json!({"id": 3, "method": "terminal/run", "params": {}}));
            }
            Some("initialized") if is("busy") => say(json!({"method": "$/progress", "params":
                {"token": 1, "value": {"kind": "begin", "title": "Indexing"}}})),
            Some("textDocument/didOpen" | "textDocument/didChange") => {
                let doc = &params["textDocument"];
                let text = doc["text"]
                    .as_str()
                    .or_else(|| params["contentChanges"][0]["text"].as_str())
                    .unwrap();
                first_uri = doc["uri"].clone();
                std::fs::write(dir.join("text"), text).unwrap();
                if is("pulls") || is("quiet") {
                    continue;
                }
                let mut version = doc["version"].as_i64().unwrap();
                if is("late") {
                    version -= 1;
                }
                let mut report = json!({"method": "textDocument/publishDiagnostics", "params":
                    {"uri": doc["uri"], "version": version, "diagnostics": bad(text)}});
                if is("twice") {
                    // This text's report, and then an older one that was late.
                    say(report.clone());
                    report["params"]["version"] = json!(version - 1);
                    report["params"]["diagnostics"] = json!([]);
                }
                if is("unnumbered") {
                    report["params"].as_object_mut().unwrap().remove("version");
                }
                if is("joined") {
                    // Two messages in one write.
                    let mut both = frame(json!({"method": "window/showMessage",
                        "params": {"type": 2, "message": "no Cargo.toml"}}));
                    both.extend(frame(report));
                    out.write_all(&both).unwrap();
                } else {
                    say(report);
                }
            }
            Some("textDocument/diagnostic") => {
                let text = std::fs::read_to_string(dir.join("text")).unwrap();
                say(json!({"id": id, "result": {"kind": "full", "items": bad(&text)}}));
            }
            Some("textDocument/hover") if is("slow") => {}
            Some("textDocument/hover") if is("empty") => say(json!({ "id": id })),
            Some("textDocument/hover") => say(json!({"id": id, "result": {"contents":
                {"kind": "markdown", "value": format!("**é** {}", params["position"])}}})),
            Some("textDocument/formatting") if is("slow") => {}
            Some("textDocument/formatting") => {
                let edit = |from: u32, to: u32, text: &str| {
                    json!({"range": {"start": {"line": 0, "character": from},
                    "end": {"line": 0, "character": to}}, "newText": text})
                };
                say(json!({"id": id, "result": if is("nothing") {
                    Value::Null
                } else if is("overlaps") {
                    json!([edit(0, 3, "a"), edit(2, 4, "b")])
                } else if is("backwards") {
                    json!([edit(3, 1, "a")])
                } else {
                    // Out of order, as a server may send them.
                    json!([edit(3, 4, "x"), edit(0, 0, &params["options"].to_string())])
                }}));
            }
            Some("textDocument/definition") => say(json!({"id": id, "result": [
                {"uri": first_uri, "range": {"start": {"line": 3, "character": 4}, "end": {}}},
                {"targetUri": "file:///usr/include/a.h",
                 "targetSelectionRange": {"start": {"line": 1, "character": 0}, "end": {}}},
                {"uri": "https://example.com/x", "range": {"start": {}, "end": {}}},
            ]})),
            _ => {}
        }
    }
}

fn bad(text: &str) -> Vec<Value> {
    text.lines()
        .enumerate()
        .filter_map(|(line, words)| {
            let at = words[..words.find("bad")?].encode_utf16().count();
            Some(json!({"range": {"start": {"line": line, "character": at},
                "end": {"line": line, "character": at + 3}},
                "severity": 1, "source": "test", "message": "bad\u{202E} word"}))
        })
        .collect()
}

#[test]
fn nothing_starts_until_the_person_agreed_and_the_yes_is_for_that_program_and_that_project() {
    let project = Project::new("");
    let row = project.state("a.rs");
    assert_eq!((row.state, row.on), ("off", false));
    let offer = row.offer.unwrap();
    let program = project.tools.join("rust-analyzer").display().to_string();
    assert_eq!(offer.program, program);
    assert_eq!(offer.folder, project.root.display().to_string());
    // A text handed over before a yes goes nowhere.
    assert_eq!(project.sync("a.rs", "bad").state, "off");
    // A yes to something else than what is there is no yes.
    let other = lsp::switch(
        &project.state,
        &project.at("a.rs"),
        Some(("/bin/other".into(), vec![], offer.folder.clone())),
    );
    assert!(other.unwrap_err().contains("not what you were shown"));
    let elsewhere = lsp::switch(
        &project.state,
        &project.at("a.rs"),
        Some((offer.program.clone(), vec![], "/".into())),
    );
    assert!(elsewhere.unwrap_err().contains("project changed"));
    assert!(project.pids().is_empty(), "something was started");

    assert_eq!(project.agree("a.rs").state, "idle");
    assert!(project.pids().is_empty(), "the yes alone started it");
    project.sync("a.rs", "bad");
    project.until("a.rs", "a report", |r| r.report.is_some());
    assert_eq!(project.pids().len(), 1);
    assert!(project
        .audit()
        .contains(&(program, Some("allowed".to_string()))));

    // Another project has given no yes.
    let next = tempfile::tempdir().unwrap();
    std::fs::write(next.path().join("a.rs"), "").unwrap();
    tervin_app::commands::open_project(&project.state, next.path());
    let there = next.path().join("a.rs").display().to_string();
    let row = lsp::sync(&project.state, "main", &there, Some("bad".into()), false).unwrap();
    assert_eq!(row.state, "off");
    assert_eq!(project.pids().len(), 1);
}

#[test]
fn another_program_under_the_same_name_asks_again() {
    let project = Project::new("");
    project.agree("a.rs");
    let first = tempfile::tempdir().unwrap();
    let dir = first.path().canonicalize().unwrap();
    std::fs::write(dir.join("mode"), "").unwrap();
    serve(&dir);
    let path = std::env::var("PATH").unwrap();
    std::env::set_var("PATH", format!("{}:{path}", dir.display()));
    let row = project.sync("a.rs", "bad");
    assert_eq!((row.state, row.on), ("off", false));
    assert!(row.why.unwrap().contains("now another program"));
    assert!(!dir.join("pids").exists() && project.pids().is_empty());
}

#[test]
fn a_program_inside_the_project_is_never_the_server() {
    let project = Project::new("");
    let bin = project.root.join("node_modules/.bin");
    std::fs::create_dir_all(&bin).unwrap();
    std::fs::write(bin.join("mode"), "").unwrap();
    serve(&bin);
    let path = std::env::var("PATH").unwrap();
    std::env::set_var("PATH", format!("{}:{path}", bin.display()));
    let row = project.state("a.rs");
    assert_eq!(row.state, "absent");
    assert!(row.why.unwrap().contains("inside this project"));
    assert!(row.offer.is_none());
}

#[test]
fn a_rustup_inside_the_project_is_not_run_to_find_the_server() {
    let project = Project::new("");
    let bin = project.root.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let ran = project.tools.join("ran");
    for (name, body) in [
        ("rustup", format!("#!/bin/sh\ntouch '{}'\n", ran.display())),
        ("rust-analyzer", "#!/bin/sh\nexec rustup\n".to_string()),
    ] {
        std::fs::write(bin.join(name), body).unwrap();
        std::fs::set_permissions(bin.join(name), std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let path = std::env::var("PATH").unwrap();
    std::env::set_var("PATH", format!("{}:{path}", bin.display()));
    assert_eq!(project.state("a.rs").state, "absent");
    // And a stand-in outside it, whose `rustup` leads back in.
    std::fs::write(
        project.tools.join("rust-analyzer"),
        "#!/bin/sh\nexec rustup\n",
    )
    .unwrap();
    std::os::unix::fs::symlink(bin.join("rustup"), project.tools.join("rustup")).unwrap();
    std::env::set_var("PATH", &path);
    let row = project.state("a.rs");
    assert!(row.why.unwrap().contains("inside this project"));
    assert!(!ran.exists(), "the project's rustup was run");
}

#[test]
fn the_yes_is_written_by_its_own_command_and_never_by_settings_set() {
    let project = Project::new("");
    let offer = project.state("a.rs").offer.unwrap();
    let refused = tervin_app::commands::write_setting(
        &project.state.store,
        &format!("language_server.agreed:rust-analyzer:{}", offer.folder),
        &json!({"program": offer.program, "args": offer.args}).to_string(),
    );
    assert!(refused.unwrap_err().message.contains("lsp_switch"));
    assert_eq!(project.sync("a.rs", "bad").state, "off");
    assert!(project.pids().is_empty());
}

#[test]
fn a_file_that_has_gone_does_not_stop_the_person_turning_it_off() {
    let (project, _) = Project::running("", "good");
    let pid = project.pids()[0];
    std::fs::remove_file(project.root.join("a.rs")).unwrap();
    let row = lsp::switch(&project.state, &project.at("a.rs"), None).unwrap();
    assert_eq!((row.state, row.on), ("off", false));
    let deadline = Instant::now() + TIMEOUT;
    while alive(pid) {
        assert!(Instant::now() < deadline, "it still runs");
        std::thread::sleep(Duration::from_millis(20));
    }
    std::fs::write(project.root.join("a.rs"), "").unwrap();
    assert_eq!(project.sync("a.rs", "bad").state, "off");
}

#[test]
fn a_number_is_one_text_whichever_window_sent_it_and_whichever_server_read_it() {
    let (project, _) = Project::running("", "good");
    let other = |text: &str| {
        lsp::sync(
            &project.state,
            "second",
            &project.at("a.rs"),
            Some(text.into()),
            false,
        )
        .unwrap()
        .version
        .unwrap()
    };
    // Two windows with one file, at the same moment: each is told its own text's number.
    let mut seen = std::collections::HashSet::new();
    std::thread::scope(|scope| {
        let theirs = scope.spawn(|| (0..200).map(|_| other("bad")).collect::<Vec<_>>());
        for _ in 0..200 {
            assert!(seen.insert(project.sync("a.rs", "good").version.unwrap()));
        }
        for n in theirs.join().unwrap() {
            assert!(seen.insert(n), "{n} was given to two texts");
        }
    });
    let mine = project.sync("a.rs", "good").version.unwrap();
    assert!(other("bad") > mine);
    assert!(project
        .ask(mine, Ask::Hover, Position::default())
        .is_err_and(|e| e.contains("not read this text")));
    // A new server does not begin the count again.
    lsp::switch(&project.state, &project.at("a.rs"), None).unwrap();
    project.agree("a.rs");
    assert!(project.sync("a.rs", "good").version.unwrap() > mine);
}

#[test]
fn a_late_report_about_older_text_does_not_take_the_newer_ones_place() {
    let (project, _) = Project::running("twice", "bad");
    project.until("a.rs", "a report", |r| r.report.is_some());
    std::thread::sleep(Duration::from_millis(300));
    let report = project.state("a.rs").report.expect("it was thrown away");
    assert_eq!(report.problems.len(), 1);
}

#[test]
fn a_reply_with_no_result_is_not_an_answer_of_nothing() {
    let (project, row) = Project::running("empty", "good");
    let said = project.ask(row.version.unwrap(), Ask::Hover, Position::default());
    assert!(said.unwrap_err().contains("without a result"));
}

#[test]
fn a_server_that_closes_its_input_or_floods_its_queue_is_not_called_running() {
    for (mode, reason) in [
        ("shuts", "closed its input"),
        ("ids", "stopped reading what Tervin sends"),
    ] {
        let (project, _) = Project::running(mode, "good");
        let deadline = Instant::now() + TIMEOUT;
        let why = loop {
            let row = project.sync("a.rs", "bad");
            if row.state == "stopped" {
                break row.why.unwrap();
            }
            assert!(Instant::now() < deadline, "{mode}: {row:?}");
            std::thread::sleep(Duration::from_millis(50));
        };
        assert!(why.contains(reason), "{mode}: {why}");
    }
}

#[test]
fn a_full_server_refuses_one_more_window_and_a_closed_window_makes_room() {
    let (project, _) = Project::running("", "good");
    let from = |window: usize| {
        let name = format!("w{window}.rs");
        std::fs::write(project.root.join(&name), "").unwrap();
        lsp::sync(
            &project.state,
            &window.to_string(),
            &project.at(&name),
            Some("good".into()),
            false,
        )
    };
    for window in 1..32 {
        from(window).unwrap();
    }
    assert!(from(32).unwrap_err().contains("already reads 32"));
    assert!(project.state("a.rs").version.is_some(), "a file was traded");
    project.state.language_servers.left("1");
    from(32).unwrap();
    // A window has one file: the next takes the place of its last.
    project.sync("b.rs", "good");
    assert!(project.state("a.rs").version.is_none());
}

#[test]
fn a_rule_that_denies_the_program_starts_nothing_whatever_the_person_agreed() {
    let project = Project::new("");
    project.agree("a.rs");
    project.state.rules.add_rule(rules_engine::PolicyRule::new(
        "no servers",
        rules_engine::Pattern::Regex {
            pattern: "rust-analyzer$".into(),
        },
        rules_engine::Effect::Deny,
    ));
    let row = project.sync("a.rs", "bad");
    assert_eq!(row.state, "stopped");
    assert!(row.why.unwrap().contains("Tervin Rules refused it"));
    assert!(project.pids().is_empty());
}

#[test]
fn errors_arrive_whole_from_split_and_joined_frames_at_utf16_places() {
    for mode in ["split", "joined"] {
        let (project, _) = Project::running(mode, "ok\n\u{1F600}é bad\n");
        let row = project.until("a.rs", "a report", |r| r.report.is_some());
        let report = row.report.unwrap();
        assert_eq!(report.problems.len(), 1, "{mode}");
        let one = &report.problems[0];
        // The face is two UTF-16 units, the letter one and the space one.
        assert_eq!(
            (one.from.line, one.from.character, one.to.character),
            (1, 4, 7)
        );
        assert_eq!((one.severity, one.message.as_str()), ("error", "bad word"));
        assert!(!report.unnumbered);
        if mode == "joined" {
            assert_eq!(row.said.as_deref(), Some("no Cargo.toml"));
        }
    }
}

#[test]
fn a_report_about_older_text_is_never_one_about_the_newer_text() {
    let (project, _) = Project::running("late", "bad");
    let row = project.sync("a.rs", "good");
    project.until("a.rs", "both texts read", |_| {
        project.was_sent("textDocument/didChange") == 1
    });
    std::thread::sleep(Duration::from_millis(300));
    let after = project.state("a.rs");
    assert_eq!(after.version, row.version);
    // Not an empty report either: it has said nothing about this text.
    assert!(after.report.is_none());
}

#[test]
fn a_silent_server_is_never_one_that_found_nothing() {
    let (project, row) = Project::running("quiet", "bad");
    assert_eq!(row.state, "running");
    std::thread::sleep(Duration::from_millis(300));
    assert!(project.state("a.rs").report.is_none());
    // Before the next takes its turn.
    drop(project);
    let (project, _) = Project::running("busy", "good");
    let row = project.until("a.rs", "a report", |r| r.report.is_some());
    assert_eq!(row.busy.as_deref(), Some("Indexing"));
}

#[test]
fn a_server_that_answers_when_asked_is_asked_about_each_text() {
    let (project, _) = Project::running("pulls", "bad");
    let one = project.until("a.rs", "a report", |r| r.report.is_some());
    assert_eq!(one.report.unwrap().problems.len(), 1);
    // The same error again, which such a server does not repeat unasked.
    let next = project.sync("a.rs", "bad ");
    assert!(next.version > one.version);
    let row = project.until("a.rs", "the second", |r| r.report.is_some());
    assert_eq!(
        (row.version, row.report.unwrap().problems.len()),
        (next.version, 1)
    );
    assert_eq!(project.sent().last().unwrap()["params"]["identifier"], "x");
}

#[test]
fn a_report_with_no_number_says_so() {
    let (project, _) = Project::running("unnumbered", "bad");
    let row = project.until("a.rs", "a report", |r| r.report.is_some());
    assert!(row.report.unwrap().unnumbered);
}

#[test]
fn hover_and_definition_are_answered_for_the_text_on_screen_only() {
    let (project, row) = Project::running("", "good");
    let version = row.version.unwrap();
    let at = Position {
        line: 0,
        character: 2,
    };
    let hover = project.ask(version, Ask::Hover, at).unwrap();
    assert!(hover.parts[0].markdown);
    assert_eq!(hover.parts[0].text, "**é** {\"character\":2,\"line\":0}");
    let places = project.ask(version, Ask::Definition, at).unwrap().places;
    assert_eq!(places.len(), 3);
    assert_eq!(places[0].path, project.at("a.rs"));
    assert_eq!((places[0].at.line, &places[0].closed), (3, &None));
    assert!(places[1].closed.is_some(), "a header outside the project");
    assert!(places[2].closed.is_some(), "an address");
    assert!(project
        .ask(version - 1, Ask::Hover, at)
        .unwrap_err()
        .contains("not read this text"));
}

#[test]
fn a_question_nobody_answers_ends_and_a_newer_one_ends_it_sooner() {
    let (project, row) = Project::running("slow", "good");
    let version = row.version.unwrap();
    let (state, path) = (Arc::clone(&project.state), project.at("a.rs"));
    let first = std::thread::spawn(move || {
        lsp::ask(
            &state,
            "main",
            &path,
            version,
            Ask::Hover,
            Position::default(),
        )
    });
    project.until("a.rs", "the first question", |_| {
        project.was_sent("textDocument/hover") == 1
    });
    let begun = Instant::now();
    let second = project.ask(version, Ask::Hover, Position::default());
    assert!(second.unwrap_err().contains("did not answer in 5 seconds"));
    assert!(first.join().unwrap().unwrap_err().contains("newer one"));
    assert!(begun.elapsed() < Duration::from_secs(9));
    project.until("a.rs", "both cancelled", |_| {
        project.was_sent("$/cancelRequest") == 2
    });
}

#[test]
fn a_format_is_for_the_text_on_screen_and_is_whole_or_nothing() {
    let format = |project: &Project, version| {
        lsp::format(
            &project.state,
            "main",
            &project.at("a.rs"),
            version,
            4,
            true,
        )
    };
    {
        // Off, and then agreed to and not started: a format starts nothing either way.
        let project = Project::new("");
        assert!(format(&project, 1).unwrap_err().contains("not running"));
        project.agree("a.rs");
        assert!(format(&project, 1).unwrap_err().contains("not running"));
        assert!(project.pids().is_empty(), "something was started");
    }
    {
        let (project, row) = Project::running("", "good");
        assert!(row.formatting);
        let version = row.version.unwrap();
        let edits = format(&project, version).unwrap();
        let said: Vec<_> = edits
            .iter()
            .map(|e| (e.from.character, e.to.character, e.text.as_str()))
            .collect();
        let options = "{\"insertSpaces\":true,\"tabSize\":4}";
        assert_eq!(said, [(0, 0, options), (3, 4, "x")]);
        let old = format(&project, version - 1).unwrap_err();
        assert!(old.contains("not read this text"), "{old}");
    }
    for (mode, says) in [
        ("overlaps", "changes Tervin cannot apply"),
        ("backwards", "changes Tervin cannot apply"),
        ("slow", "did not answer in 5 seconds"),
    ] {
        let (project, row) = Project::running(mode, "good");
        let why = format(&project, row.version.unwrap()).unwrap_err();
        assert!(why.contains(says), "{mode}: {why}");
    }
    let (project, row) = Project::running("nothing", "good");
    assert_eq!(format(&project, row.version.unwrap()).unwrap(), []);
    drop(project);
    let (project, row) = Project::running("plain", "good");
    assert!(!row.formatting);
    assert!(format(&project, row.version.unwrap()).is_err());
    assert_eq!(project.was_sent("textDocument/formatting"), 0);
}

/// clangd comes with Apple's command line tools. Without it this says so and claims nothing.
#[test]
fn a_real_clangd_formats_a_file() {
    let project = Project::new("");
    let text = "int   twice( int a ){return a+a;}\n";
    std::fs::write(project.root.join("m.c"), text).unwrap();
    if project.state("m.c").offer.is_none() {
        eprintln!("clangd: not run");
        return;
    }
    project.agree("m.c");
    project.sync("m.c", text);
    let row = project.until("m.c", "clangd", |r| {
        assert_ne!(r.state, "stopped", "{:?}", r.why);
        r.report.is_some()
    });
    assert!(row.formatting);
    let edits = lsp::format(
        &project.state,
        "main",
        &project.at("m.c"),
        row.version.unwrap(),
        2,
        true,
    )
    .unwrap();
    let mut line = text.to_string();
    for edit in edits.iter().rev() {
        assert_eq!((edit.from.line, edit.to.line), (0, 0));
        line.replace_range(
            edit.from.character as usize..edit.to.character as usize,
            &edit.text,
        );
    }
    assert_eq!(line, "int twice(int a) { return a + a; }\n");
}

#[test]
fn a_server_may_not_change_files_or_run_anything_through_tervin() {
    let (project, _) = Project::running("edits", "good");
    let row = project.until("a.rs", "the refusal", |r| r.refused.is_some());
    assert_eq!(row.refused.as_deref(), Some("change files"));
    let answer = |id: i64| {
        project
            .sent()
            .into_iter()
            .find(|m| m["id"] == id && m["method"].is_null())
    };
    project.until("a.rs", "three answers", |_| answer(3).is_some());
    assert_eq!(answer(1).unwrap()["result"]["applied"], false);
    assert_eq!(answer(2).unwrap()["result"], json!([null, null]));
    assert_eq!(answer(3).unwrap()["error"]["code"], -32601);
}

#[test]
fn a_server_that_does_not_keep_to_the_protocol_is_stopped_with_the_reason() {
    for (mode, reason) in [
        ("huge", "999999999 bytes"),
        ("noise", "not the language server protocol"),
        ("utf8", "counts positions"),
        ("deaf", "does not follow a file's edits"),
        ("exits", "status 3; it wrote: cannot find the toolchain"),
    ] {
        let project = Project::new(mode);
        project.agree("a.rs");
        project.sync("a.rs", "bad");
        let row = project.until("a.rs", reason, |r| r.state == "stopped");
        assert!(
            row.why.as_ref().unwrap().contains(reason),
            "{mode}: {row:?}"
        );
        assert!(row.report.is_none());
        // It is not started again by typing, and it is by the person.
        assert_eq!(project.sync("a.rs", "bad ").state, "stopped");
        assert_eq!(project.pids().len(), 1);
        assert_eq!(project.agree("a.rs").state, "idle");
    }
}

#[test]
fn a_server_that_stops_reading_holds_up_nobody_and_costs_one_text() {
    let (project, row) = Project::running("stuck", "good");
    assert_eq!(row.state, "running");
    let large = "x".repeat(3 * 1024 * 1024);
    let begun = Instant::now();
    let mut last = None;
    for n in 0..40 {
        last = project.sync("a.rs", &format!("{large}{n}")).version;
    }
    assert!(
        begun.elapsed() < Duration::from_secs(10),
        "a sync waited on the pipe"
    );
    let refused = project.ask(last.unwrap(), Ask::Hover, Position::default());
    assert!(refused.unwrap_err().contains("not read this text"));
    let pid = project.pids()[0];
    project.state.language_servers.stop_all();
    assert!(!alive(pid));
}

#[test]
fn off_another_project_and_quitting_end_the_server_and_what_it_started() {
    for how in ["off", "project", "quit"] {
        let (project, _) = Project::running("child", "good");
        let pid = project.pids()[0];
        let child: i32 = std::fs::read_to_string(project.tools.join("child"))
            .unwrap()
            .parse()
            .unwrap();
        assert!(alive(pid) && alive(child));
        let next = tempfile::tempdir().unwrap();
        match how {
            "off" => {
                let row = lsp::switch(&project.state, &project.at("a.rs"), None).unwrap();
                assert_eq!((row.state, row.on), ("off", false));
            }
            "project" => {
                tervin_app::commands::open_project(&project.state, next.path());
            }
            _ => project.state.language_servers.stop_all(),
        }
        let deadline = Instant::now() + TIMEOUT;
        while alive(pid) || alive(child) {
            assert!(Instant::now() < deadline, "{how} left something running");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

#[test]
fn leaving_a_file_closes_it_and_a_file_outside_the_project_is_not_served() {
    let (project, _) = Project::running("", "bad");
    lsp::sync(&project.state, "main", &project.at("a.rs"), None, false).unwrap();
    project.until("a.rs", "the close", |r| {
        r.version.is_none() && project.was_sent("textDocument/didClose") == 1
    });
    // Another window's file is not closed by this one.
    project.sync("b.rs", "good");
    lsp::sync(&project.state, "second", &project.at("b.rs"), None, false).unwrap();
    assert!(project.state("b.rs").version.is_some());

    let outside = project.tools.join("x.rs");
    std::fs::write(&outside, "").unwrap();
    std::os::unix::fs::symlink(&outside, project.root.join("link.rs")).unwrap();
    for path in [outside.display().to_string(), project.at("link.rs")] {
        let refused = lsp::sync(&project.state, "main", &path, Some("bad".into()), false);
        assert!(refused.unwrap_err().contains("outside the open project"));
    }
}

/// Each real server of the table that this machine has: an error where the text has one, none
/// left once it is gone, a hover and a definition. Says which it ran.
#[test]
fn an_installed_server_answers() {
    let cases = [
        (
            "clangd",
            "m.c",
            "int twice(int a);\nint main(void) { return twice(nope); }\n",
            "nope",
            "1",
        ),
        (
            "pyright-langserver",
            "m.py",
            "def twice(a: int) -> int: ...\ntwice(nope)\n",
            "nope",
            "1",
        ),
        (
            "gopls",
            "m.go",
            "package main\nfunc twice(a int) int { return a }\nfunc main() { twice(nope) }\n",
            "nope",
            "1",
        ),
        (
            "typescript-language-server",
            "m.ts",
            "function twice(a: number) { return a }\ntwice(nope)\n",
            "nope",
            "1",
        ),
        (
            "rust-analyzer",
            "src/main.rs",
            "fn twice(a: u8) -> u8 { a }\nfn main() { twice(\"a\"); }\n",
            "\"a\"",
            "1",
        ),
    ];
    for (program, name, text, wrong, right) in cases {
        let project = Project::new("");
        // The test's own stand-in is not what this is about.
        std::fs::remove_file(project.tools.join("rust-analyzer")).unwrap();
        std::fs::create_dir_all(project.root.join("src")).unwrap();
        std::fs::write(
            project.root.join("Cargo.toml"),
            "[package]\nname = \"m\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
        )
        .unwrap();
        std::fs::write(project.root.join("go.mod"), "module m\n\ngo 1.21\n").unwrap();
        std::fs::write(project.root.join(name), text).unwrap();
        let row = project.state(name);
        if row.offer.is_none() {
            eprintln!("{program}: not run ({})", row.why.unwrap_or_default());
            continue;
        }
        project.agree(name);
        project.sync(name, text);
        let row = project.until(name, "an error", |r| {
            assert_ne!(r.state, "stopped", "{program}: {:?}", r.why);
            r.report.as_ref().is_some_and(|r| !r.problems.is_empty())
        });
        let problem = &row.report.unwrap().problems[0];
        let line = text.lines().position(|l| l.contains(wrong)).unwrap();
        assert_eq!(problem.from.line as usize, line, "{program}: {problem:?}");
        let call = Position {
            line: line as u32,
            character: text.lines().nth(line).unwrap().find("twice").unwrap() as u32,
        };
        let version = row.version.unwrap();
        let ask = |what| {
            lsp::ask(
                &project.state,
                "main",
                &project.at(name),
                version,
                what,
                call,
            )
        };
        assert!(
            ask(Ask::Hover).unwrap().parts[0].text.contains("twice"),
            "{program}"
        );
        let places = ask(Ask::Definition).unwrap().places;
        assert_eq!(places[0].path, project.at(name), "{program}");
        assert!(places[0].at.line < line as u32);

        project.sync(name, &text.replace(wrong, right));
        project.until(name, "no error", |r| {
            r.report
                .as_ref()
                .is_some_and(|r| r.problems.iter().all(|p| p.severity != "error"))
        });
        eprintln!("{program}: ran");
    }
}
