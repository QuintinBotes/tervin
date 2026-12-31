//! A line Tervin types in a shell kept on a host (spec 057, slice 4), against a real `sshd` on
//! loopback and a real `tmux`, through the control socket and through the window's own route.
//!
//! The far side is this machine wearing the fixture's port. No other host was tried.

#[macro_use]
#[path = "support/kept_host.rs"]
mod kept_host;
mod throwaway_home;

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use kept_host::{wait_for, Host, Tmux};
use rules_engine::{ApprovalOutcome, ApprovalRequest, ApprovalScope};
use serde_json::{json, Value};
use session_manager::sshd_fixture::ALIAS;
use tervin_app::remote::line::{self, Released};
use tervin_app::remote::{read, shell};
use tervin_app::state::{AppState, ACCESS_MODE_KEY};
use tervin_app::{commands, ctl};

/// `HOME` is process-wide, and it is where the workspace and its socket go.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// One window with one shell kept on the host, and a tool on its socket.
struct Window {
    state: Arc<AppState>,
    pane: String,
    session: String,
    drawn: Arc<Mutex<Vec<u8>>>,
    _home: throwaway_home::ThrowawayHome,
}

impl Window {
    fn open(host: &Host) -> Self {
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().unwrap();
        state.store.kv_set(ACCESS_MODE_KEY, "same-user").unwrap();
        let sheet = host.sheet();
        let (store, cc) = (&state.store, &state.tmux_cc);
        let back = shell::open(store, cc, &sheet, &host.ssh(), 80, 24, Arc::new(|_| {})).unwrap();
        let pane = back.attached.unwrap().panes[0].pane_id.clone();
        let drawn: Arc<Mutex<Vec<u8>>> = Arc::default();
        let into = Arc::clone(&drawn);
        let sink = Arc::new(move |b: &[u8]| into.lock().unwrap().extend_from_slice(b));
        assert!(state.tmux_cc.open_pane(&pane, sink).unwrap());
        state.tmux_cc.resize(&pane, 80, 24).unwrap().unwrap();
        let mut deps = ctl::CtlDeps::for_state(&state, Arc::new(|_| {}), Arc::new(|_, _| {}));
        deps.kept = Some(ctl::kept::KeptShells::new(&state, host.ssh()));
        assert!(ctl::apply(&state, deps, true).unwrap().listening);
        let window = Self {
            state,
            pane,
            session: sheet.session,
            drawn,
            _home: home,
        };
        window.keys("PS1='at> '\r");
        window.shows("\nat> ");
        window
    }

    /// As [`Self::open`], with the yes to the read sheet given.
    fn agreed(host: &Host) -> Self {
        let window = Self::open(host);
        let sheet = read::sheet(&window.state.store, &window.session, &host.ssh()).unwrap();
        read::agree(&window.state.store, sheet, &host.ssh()).unwrap();
        window
    }

    /// What the person types.
    fn keys(&self, keys: &str) {
        let cc = &self.state.tmux_cc;
        cc.write(&self.pane, keys.as_bytes()).unwrap().unwrap();
    }

    fn text(&self) -> String {
        String::from_utf8_lossy(&self.drawn.lock().unwrap()).into_owned()
    }

    fn shows(&self, text: &str) {
        wait_for(text, || self.text().contains(text));
    }

    fn call(&self, request: Value) -> Value {
        let mut stream = UnixStream::connect(ctl::socket_path()).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(20)))
            .unwrap();
        stream.write_all(format!("{request}\n").as_bytes()).unwrap();
        let mut said = String::new();
        BufReader::new(stream).read_line(&mut said).unwrap();
        serde_json::from_str(said.trim()).unwrap()
    }

    fn submit(&self, line: &str) -> Value {
        self.call(json!({
            "verb": "send-text", "pane_id": self.pane, "text": line, "submit": true,
            "tool": "a-tool",
        }))
    }

    /// Submit `line`, which has to wait for the person, and the request they are shown.
    fn asked(&self, line: &str) -> ApprovalRequest {
        let held = self.submit(line);
        assert_eq!(held["held"], json!(true), "{held}");
        self.pending(held["request_id"].as_str().unwrap())
    }

    fn pending(&self, id: &str) -> ApprovalRequest {
        let all = self.state.rules.pending_requests();
        all.into_iter().find(|r| r.id.as_str() == id).unwrap()
    }

    fn approve(&self, request: &ApprovalRequest) -> Value {
        let once = ApprovalOutcome::Approve {
            scope: ApprovalScope::Once,
        };
        commands::resolve_request(&self.state, request.id.as_str(), once, "user")
    }

    /// How the approved `request` ended, once it did.
    fn ended(&self, request: &ApprovalRequest) -> Value {
        let mut said = Value::Null;
        wait_for("the end of the request", || {
            said = self.call(json!({"verb": "request-status", "request_id": request.id.as_str()}));
            said["state"] != "waiting" && !said["sent"].is_null()
        });
        said
    }

    fn audited(&self) -> String {
        format!("{:?}", self.state.store.recent_audit(200).unwrap())
    }
}

fn in_front(host: &Host, program: &str) {
    wait_for(program, || {
        host.tmux(&["list-panes", "-a", "-F", "#{pane_current_command}"]) == program
    });
}

fn rules(host: &Host, folder: &str, text: &str) {
    let dir = host.root.join(folder).join(".tervin");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("policy.yaml"), text).unwrap();
}

#[test]
fn a_tools_line_is_put_to_the_person_each_time_and_typed_in_the_folder_it_named() {
    let _lock = one_at_a_time();
    let host = host_or_return!(Tmux::Real);
    let window = Window::agreed(&host);
    // The person moved, and a line is half typed there.
    std::fs::create_dir(host.root.join("srv/web")).unwrap();
    window.keys("cd web\r");
    let folder = format!("{}/web", host.folder());
    wait_for("the folder", || {
        host.tmux(&["list-panes", "-a", "-F", "#{pane_current_path}"]) == folder
    });
    window.keys("echo half");
    window.shows("at> echo half");

    let listed = window.call(json!({"verb": "list-panes"}));
    let row = &listed["panes"][0];
    assert_eq!(
        (&row["id"], &row["kind"], &row["host"]),
        (&json!(window.pane), &json!("kept-shell"), &json!(ALIAS)),
        "{listed}"
    );

    for n in [1, 2] {
        let request = window.asked("printf 'ran-%s in %s\\n' $((40+2)) \"$PWD\"");
        assert_eq!((request.host.as_str(), &request.cwd), (ALIAS, &folder));
        assert_eq!(request.available_scopes, [ApprovalScope::Once]);
        assert!(request.once_only);
        let said = request.risk.reasons.concat();
        for part in [
            ALIAS,
            &window.pane,
            folder.as_str(),
            "were not read",
            "will not see",
        ] {
            assert!(said.contains(part), "{part}: {said}");
        }
        assert!(
            !window.text().contains("ran-42") || n == 2,
            "typed before the answer"
        );
        assert_eq!(window.approve(&request)["result"], "approved");
        let said = window.ended(&request);
        assert_eq!(said["sent"], json!(true), "{said}");
        let detail = said["detail"].as_str().unwrap();
        assert!(detail.contains("does not see whether it ran"), "{detail}");
        assert!(!said.to_string().contains(&folder), "{said}");
        wait_for("the output", || {
            window
                .text()
                .matches(&format!("ran-42 in {folder}"))
                .count()
                == n
        });
    }
    // The folder is text read there: shown on the approval and kept nowhere.
    assert!(
        !window.audited().contains("srv/web"),
        "{}",
        window.audited()
    );
    assert!(
        !window.text().contains("half: command"),
        "{}",
        window.text()
    );
    // Nothing else reaches it, and the window's step route goes on refusing it.
    for (verb, more) in [
        ("send-text", json!({"text": "echo filled"})),
        ("send-key", json!({"keys": ["enter"]})),
        ("read-screen", json!({})),
    ] {
        let mut request = json!({"verb": verb, "pane_id": window.pane, "tool": "a-tool"});
        for (field, value) in more.as_object().unwrap() {
            request[field] = value.clone();
        }
        let refused = window.call(request);
        assert_eq!(refused["ok"], json!(false), "{verb}: {refused}");
    }
    let pane = tervin_core::PaneId::from_external(&window.pane);
    let step = commands::await_step_place(&window.state, &pane).unwrap_err();
    assert_eq!(step.code, "step_tmux_pane");
}

#[test]
fn the_rules_there_refuse_and_ask_and_never_allow_and_none_of_their_text_is_kept() {
    let _lock = one_at_a_time();
    let host = host_or_return!(Tmux::Real);
    let window = Window::open(&host);
    // Nothing is sent for a line before the person agreed to what is read there, not even the
    // question to tmux that would say what is in front.
    let reached = host.reached().len();
    window.keys("cat\r");
    in_front(&host, "cat");
    let refused = window.submit("ls");
    let why = refused["error"].as_str().unwrap();
    assert!(why.contains("Read files on"), "{why}");
    assert_eq!(host.reached().len(), reached);
    window.keys("\u{3}");
    in_front(&host, "bash");

    let sheet = read::sheet(&window.state.store, &window.session, &host.ssh()).unwrap();
    read::agree(&window.state.store, sheet, &host.ssh()).unwrap();
    rules(
        &host,
        "srv",
        "rules:\n  - name: private-name\n    match: program\n    program: make\n    effect: deny\n    \
         reason: private-reason\n  - name: private-allow\n    match: exact\n    command: 'true'\n    \
         effect: allow\n  - name: private-ask\n    match: program\n    program: date\n    \
         effect: require_approval\n",
    );
    // One above the folder speaks too.
    rules(
        &host,
        ".",
        "rules:\n  - name: private-above\n    match: program\n    program: curl\n    effect: deny\n",
    );
    for (line, says) in [
        (
            "make all",
            "Rule 1 of the .tervin/policy.yaml in that folder",
        ),
        (
            "ls && curl x",
            "Rule 1 of the .tervin/policy.yaml one folder above it",
        ),
    ] {
        let refused = window.submit(line);
        let why = refused["error"].as_str().unwrap();
        assert!(why.contains(says), "{line}: {why}");
    }
    let asked = window.asked("date");
    assert!(asked.reason.contains("Rule 3"), "{}", asked.reason);
    // Allowed there, and by the person here: asked about all the same.
    window.state.rules.add_rule(rules_engine::PolicyRule::new(
        "true",
        rules_engine::Pattern::Exact {
            command: "true".into(),
        },
        rules_engine::Effect::Allow,
    ));
    window.asked("true");
    // What cannot be read as rules may deny, so the line is refused.
    rules(&host, "srv", "rules: private-broken\n");
    let refused = window.submit("ls");
    assert!(
        refused["error"].as_str().unwrap().contains("cannot read"),
        "{refused}"
    );
    assert!(!refused.to_string().contains("private"), "{refused}");
    // Whole and not up to its first NUL, where it would read as a file with no rules.
    rules(&host, "srv", "rules: []\0root\0/srv");
    let refused = window.submit("ls");
    assert!(
        refused["error"].as_str().unwrap().contains("cannot read"),
        "{refused}"
    );
    let link = host.root.join("srv/.tervin/policy.yaml");
    std::fs::remove_file(&link).unwrap();
    std::os::unix::fs::symlink("/nowhere/at/all", &link).unwrap();
    assert_eq!(window.submit("ls")["ok"], json!(false));

    assert!(
        !window.audited().contains("private"),
        "{}",
        window.audited()
    );
    let home = std::env::var("HOME").unwrap();
    let kept = std::process::Command::new("grep")
        .args(["-rla", "private-", &home])
        .output()
        .unwrap();
    assert_eq!(String::from_utf8_lossy(&kept.stdout), "");
    assert!(
        !window.text().contains("command not found"),
        "{}",
        window.text()
    );
}

#[test]
fn an_approved_line_is_not_typed_where_anything_changed_while_it_waited() {
    let _lock = one_at_a_time();
    let host = host_or_return!(Tmux::Real);
    let window = Window::agreed(&host);
    let not_typed = |request: &ApprovalRequest, what: &str| {
        window.approve(request);
        let said = window.ended(request);
        assert_eq!(said["sent"], json!(false), "{what}: {said}");
        assert!(said["detail"]
            .as_str()
            .unwrap()
            .contains("Nothing was sent"));
    };
    let screen = || host.tmux(&["capture-pane", "-p"]);

    // A character the person typed meanwhile.
    let request = window.asked("echo ran-$((40+2))");
    window.keys("x");
    wait_for("the x", || screen().ends_with("at> x"));
    not_typed(&request, "a character");
    window.keys("\u{15}");
    wait_for("a cleared line", || screen().ends_with("at>"));

    // A rule that denies it by now.
    let request = window.asked("echo ran-$((40+2))");
    rules(
        &host,
        "srv",
        "rules:\n  - name: no\n    match: program\n    program: echo\n    effect: deny\n",
    );
    not_typed(&request, "a rule");
    std::fs::remove_dir_all(host.root.join("srv/.tervin")).unwrap();

    // Another folder, with the cursor back where it was.
    let request = window.asked("echo ran-$((40+2))");
    window.keys("cd /; clear\r");
    wait_for("the folder", || {
        host.tmux(&["list-panes", "-a", "-F", "#{pane_current_path}"]) == "/"
    });
    not_typed(&request, "a folder");

    // A program in front, which would be handed the line.
    let request = window.asked("echo ran-$((40+2))");
    window.keys("cat\r");
    in_front(&host, "cat");
    not_typed(&request, "a program");
    window.keys("\u{3}");
    in_front(&host, "bash");

    // Something typed, with the cursor back where it was.
    let request = window.asked("echo ran-$((40+2))");
    window.keys("x\u{1b}[D");
    wait_for("the x", || screen().ends_with("at> x"));
    not_typed(&request, "a character before the cursor");
    window.keys("\u{5}\u{15}");

    // A denial.
    let request = window.asked("echo ran-$((40+2))");
    let deny = ApprovalOutcome::Deny { reason: None };
    commands::resolve_request(&window.state, request.id.as_str(), deny, "user");
    assert_eq!(window.ended(&request)["state"], "denied");

    // External control switched off while the approved line waits its turn to be written.
    let request = window.asked("echo ran-$((40+2))");
    let reached = host.reached().len();
    let order = window.state.pane_order();
    window.approve(&request);
    wait_for("the second look", || host.reached().len() > reached);
    std::thread::sleep(Duration::from_secs(1));
    let deps = ctl::CtlDeps::for_state(&window.state, Arc::new(|_| {}), Arc::new(|_, _| {}));
    assert!(!ctl::apply(&window.state, deps, false).unwrap().listening);
    drop(order);
    let written = window.state.tmux_cc.written(&window.pane);
    std::thread::sleep(Duration::from_secs(1));
    assert_eq!(window.state.tmux_cc.written(&window.pane), written);
    assert!(!window.text().contains("ran-42"), "{}", window.text());
}

/// Between the last question and the typing, tmux itself holds the line to the folder.
#[test]
fn tmux_types_nothing_where_the_folder_changed_and_the_cursor_did_not() {
    let _lock = one_at_a_time();
    let host = host_or_return!(Tmux::Real);
    let window = Window::agreed(&host);
    let cc = &window.state.tmux_cc;
    let front = || {
        let mut front = cc.front(&window.pane).unwrap().unwrap();
        cc.stands_in(&window.pane, &mut front).unwrap();
        front
    };
    let typed = |front: &_| {
        let told = cc.write_if(&window.pane, front, b"echo ran-$((40+2))\r");
        told.unwrap()
            .unwrap()
            .recv_timeout(Duration::from_secs(10))
            .unwrap()
    };
    window.keys("clear\r");
    wait_for("a clear screen", || {
        host.tmux(&["capture-pane", "-p"]) == "at>"
    });
    let before = front();
    host.tmux(&["send-keys", "cd /; clear", "Enter"]);
    wait_for("the folder", || {
        host.tmux(&["list-panes", "-a", "-F", "#{pane_current_path}"]) == "/"
            && host.tmux(&["capture-pane", "-p"]) == "at>"
    });
    assert!(!typed(&before));
    assert!(typed(&front()));
    window.shows("ran-42");
}

#[test]
fn a_shell_started_in_the_kept_one_is_not_typed_at() {
    let _lock = one_at_a_time();
    let host = host_or_return!(Tmux::Real);
    let window = Window::agreed(&host);
    // As `sudo -s` or `su` leaves it: tmux names a bash in front, and it is not the one Tervin opened.
    window.keys("/bin/bash --norc\r");
    window.shows("bash-");
    let refused = window.submit("ls");
    let why = refused["error"].as_str().unwrap();
    assert!(why.contains("Something other than that shell"), "{why}");
    window.keys("exit\r");
    wait_for("the shell itself", || {
        window.submit("ls")["held"] == json!(true)
    });
}

#[test]
fn a_step_the_person_runs_is_asked_about_and_typed_once_and_can_be_taken_back() {
    let _lock = one_at_a_time();
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let host = host_or_return!(Tmux::Real);
    let window = Window::agreed(&host);
    let run = |line: &str| {
        let (tell, told) = std::sync::mpsc::channel();
        let asked = line::release(
            Arc::clone(&window.state),
            window.pane.clone(),
            line.to_string(),
            host.ssh(),
            move |id| tell.send(id.to_string()).unwrap(),
        );
        let over = runtime.spawn(asked);
        let id = told.recv_timeout(Duration::from_secs(20));
        (window.pending(&id.unwrap()), over)
    };
    let (request, over) = run("echo stepped-$((40+2))");
    assert_eq!(
        (request.actor.as_str(), request.host.as_str()),
        ("user", ALIAS)
    );
    assert!(!window.text().contains("stepped-42"));
    window.approve(&request);
    let host_name = ALIAS.to_string();
    assert_eq!(
        runtime.block_on(over).unwrap().unwrap(),
        Released::Typed { host: host_name }
    );
    window.shows("stepped-42");

    let (request, over) = run("echo never-$((40+2))");
    let deny = ApprovalOutcome::Deny { reason: None };
    commands::resolve_request(&window.state, request.id.as_str(), deny, "user");
    assert!(matches!(
        runtime.block_on(over).unwrap().unwrap(),
        Released::Denied { .. }
    ));
    let blank = line::release(
        Arc::clone(&window.state),
        window.pane.clone(),
        "a\nb".into(),
        host.ssh(),
        |_| panic!("a line of two was put to the person"),
    );
    assert!(matches!(
        runtime.block_on(blank).unwrap(),
        Released::NotTyped { .. }
    ));
    assert!(!window.text().contains("never-42"));
}
