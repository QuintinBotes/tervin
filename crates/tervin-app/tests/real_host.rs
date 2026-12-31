//! Tasks, kept shells and reads (specs 045 and 057) on a machine that is not this one.
//!
//! Skipped unless `TERVIN_TEST_SSH_HOST` names an alias; `TERVIN_TEST_SSH_CONFIG` is the ssh config
//! it is in, where that is not the person's own. That machine needs `git`, `tmux` 3 (an older one keeps
//! the test's sessions) and a login that asks nothing. The agent is a stand-in script and never a real one. It goes in `~/.local/bin`
//! there, where Claude Code's installer puts `claude` and where a command sent by `ssh` does not
//! look on Ubuntu. Everything else goes in a folder under `~/rh`. Both, and the sessions started
//! in that folder, are taken away at the end.
//!
//! ```sh
//! TERVIN_TEST_SSH_HOST=box TERVIN_TEST_SSH_CONFIG=/path/config \
//!   cargo test -p tervin-app --test real_host -- --nocapture
//! ```

use std::collections::HashMap;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use agent_runtime::profile::AgentProfile;
use agent_runtime::runtime::{LaunchChoice, LaunchOptions};
use block_engine::Store;
use git_service::GitService;
use tervin_app::commands::CommandError;
use tervin_app::remote::read::{self, Answer, Ask, Found};
use tervin_app::remote::{
    self, board, picture, sessions, shell, Heard, HostDraft, Reconnected, Ssh,
};
use tervin_app::tmux_cc::{CcEvent, CcEventSink, TmuxCc};
use tervin_app::work::{
    create_task, preview_launch, LaunchDraft, LaunchIsolation, LaunchRouting, PreparedLaunch,
    TaskDraft,
};
use tervin_core::TaskId;
use tervin_work::status::TaskStatus;

const STAND_IN: &str = "tervin-stand-in";

/// Says where it started and what it was given, echoes each line, and ends with 5 on `quit`.
const AGENT: &str = "#!/bin/sh\n\
    echo \"agent started in $PWD\"\n\
    for a in \"$@\"; do echo \"arg: $a\"; done\n\
    while IFS= read -r line; do\n\
    echo \"echo: $line\"\n\
    [ \"$line\" = quit ] && exit 5\n\
    done\n";

/// The stand-in is one file there, so one test at a time.
static ONE: Mutex<()> = Mutex::new(());

struct Far {
    alias: String,
    config: Option<PathBuf>,
    /// This test's own folder there, and the repository in it.
    root: String,
    repo: String,
    head: String,
    /// A clone of [`Far::repo`] on this machine.
    here: tempfile::TempDir,
    _one: MutexGuard<'static, ()>,
}

impl Far {
    fn start() -> Option<Self> {
        let Some(alias) = std::env::var("TERVIN_TEST_SSH_HOST")
            .ok()
            .filter(|alias| !alias.is_empty())
        else {
            eprintln!("skipped: TERVIN_TEST_SSH_HOST names no machine");
            return None;
        };
        let mut far = Self {
            alias,
            config: std::env::var_os("TERVIN_TEST_SSH_CONFIG").map(PathBuf::from),
            root: String::new(),
            repo: String::new(),
            head: String::new(),
            here: tempfile::tempdir().unwrap(),
            _one: ONE.lock().unwrap_or_else(PoisonError::into_inner),
        };
        let id = uuid::Uuid::new_v4().simple().to_string();
        far.root = far.run(&format!(
            "mkdir -p ~/rh/{id} ~/.local/bin && cd ~/rh/{id} && pwd -P"
        ));
        far.repo = format!("{}/repo", far.root);
        far.run(&format!(
            "cat > ~/.local/bin/{STAND_IN} <<'END'\n{AGENT}END\nchmod 755 ~/.local/bin/{STAND_IN}"
        ));
        far.head = far.run(&format!(
            "git init -q '{repo}' && cd '{repo}' && git symbolic-ref HEAD refs/heads/main\n\
             git config user.name Fixture && git config user.email fixture@example.invalid\n\
             mkdir web && echo one > web/page.txt && echo top > read.me && git add -A\n\
             git commit -q -m first && git rev-parse HEAD",
            repo = far.repo
        ));
        let ssh = match &far.config {
            Some(config) => format!("ssh -F '{}'", config.display()),
            None => "ssh".to_string(),
        };
        let cloned = Command::new("git")
            .args(["clone", "-q"])
            .arg(format!("ssh://{}{}", far.alias, far.repo))
            .arg(far.local())
            .env("GIT_SSH_COMMAND", ssh)
            .status()
            .unwrap();
        assert!(cloned.success(), "the clone to this machine");
        eprintln!(
            "on {}: {}",
            far.alias,
            far.run(
                "(. /etc/os-release; echo \"$PRETTY_NAME\"); uname -srm; tmux -V; git version\n\
                 readlink -f /bin/sh; find --version 2>&1 | head -n 1"
            )
            .replace('\n', "; ")
        );
        Some(far)
    }

    fn local(&self) -> PathBuf {
        self.here.path().canonicalize().unwrap().join("local")
    }

    /// `script` in the machine's `sh`, by a connection that is not Tervin's.
    fn said(&self, script: &str) -> std::process::Output {
        let mut ssh = Command::new("ssh");
        if let Some(config) = &self.config {
            ssh.arg("-F").arg(config);
        }
        let mut child = ssh
            .args(["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"])
            .args([&self.alias, "sh -s"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut stdin = child.stdin.take().unwrap();
        stdin.write_all(script.as_bytes()).unwrap();
        drop(stdin);
        child.wait_with_output().unwrap()
    }

    fn run(&self, script: &str) -> String {
        let out = self.said(script);
        assert!(out.status.success(), "{script}\n{out:?}");
        String::from_utf8(out.stdout).unwrap().trim().to_string()
    }

    fn ssh(&self) -> Ssh {
        Ssh {
            config: self.config.clone(),
            ..Ssh::default()
        }
    }

    /// As a kept shell and a read are reached.
    fn own(&self) -> Ssh {
        Ssh {
            own: true,
            ..self.ssh()
        }
    }

    /// Whether each pane of `session` is dead, and its process, as the machine's tmux says.
    fn panes(&self, session: &str) -> String {
        self.run(&format!(
            "tmux list-panes -s -t '={session}:' -F '#{{pane_dead}} #{{pane_pid}}'"
        ))
    }

    fn shows(&self, session: &str, text: &str) -> String {
        let mut shown = String::new();
        wait_for(text, || {
            shown = self.run(&format!("tmux capture-pane -p -J -t '={session}:'"));
            shown.contains(text)
        });
        shown
    }

    /// `quit` for the stand-in in `session`, and tmux's word that it ended.
    fn quit(&self, session: &str) {
        self.run(&format!("tmux send-keys -t '={session}:' quit Enter"));
        wait_for("the agent's end", || self.panes(session).starts_with("1 "));
    }

    fn profile(&self) -> (AgentProfile, HashMap<String, LaunchOptions>) {
        let profile = serde_json::from_value(serde_json::json!({
            "id": "fixture", "name": "Fixture", "runtime_id": "claude-code",
            "binary": STAND_IN, "model": "fixture-model",
        }))
        .unwrap();
        let options = LaunchOptions {
            observed_termination: tervin_core::CapabilityLevel::Supported,
            models: vec![LaunchChoice::new("fixture-model", "Fixture model")],
            ..Default::default()
        };
        (
            profile,
            HashMap::from([("claude-code".to_string(), options)]),
        )
    }

    /// The row a kept shell's Open leaves for `folder`, and the yes to reading there.
    fn agreed(&self, store: &Store, folder: &str) -> (String, String) {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let session = format!("tervin-{}", &id[..12]);
        let key = remote::host_key(&self.alias, &self.own()).unwrap().unwrap();
        let row = serde_json::json!({
            "alias": self.alias, "folder": folder, "session": session, "hostKey": key,
            "openedAt": tervin_core::now(), "lastHeardAt": null,
        });
        store
            .kv_set(&format!("{}{session}", shell::KEPT_KEY), &row.to_string())
            .unwrap();
        let sheet = read::sheet(store, &session, &self.own()).unwrap();
        let yes = read::agree(store, sheet, &self.own()).unwrap();
        (session, yes)
    }
}

impl Drop for Far {
    fn drop(&mut self) {
        if self.root.is_empty() {
            return;
        }
        // By folder: a session of anybody else's is not in this one.
        let out = self.said(&format!(
            "tmux list-sessions -F '#{{session_name}} #{{session_path}}' 2>/dev/null |\n\
             while read -r name path; do case $path in '{root}'*) tmux kill-session -t \"=$name\" </dev/null;; esac; done\n\
             rm -rf '{root}'; rm -f ~/.local/bin/{STAND_IN}; rmdir ~/rh 2>/dev/null\n\
             [ ! -e '{root}' ] && [ ! -e ~/.local/bin/{STAND_IN} ]",
            root = self.root
        ));
        if !out.status.success() {
            eprintln!("left on {}: {}: {out:?}", self.alias, self.root);
        }
    }
}

fn wait_for(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(20);
    while !done() {
        assert!(Instant::now() < deadline, "never: {what}");
        std::thread::sleep(Duration::from_millis(100));
    }
}

/// One window: its connections, what it was told and what it drew.
struct Window {
    cc: TmuxCc,
    ended: Arc<Mutex<bool>>,
    drawn: Arc<Mutex<Vec<u8>>>,
}

impl Window {
    fn new() -> Self {
        Self {
            cc: TmuxCc::new(),
            ended: Arc::default(),
            drawn: Arc::default(),
        }
    }

    fn sink(&self) -> CcEventSink {
        let ended = Arc::clone(&self.ended);
        Arc::new(move |event| {
            if matches!(event, CcEvent::Ended { .. }) {
                *ended.lock().unwrap() = true;
            }
        })
    }

    fn draw(&self, back: &Reconnected) -> String {
        let pane = back.attached.as_ref().expect("attached").panes[0]
            .pane_id
            .clone();
        let drawn = Arc::clone(&self.drawn);
        let sink = Arc::new(move |b: &[u8]| drawn.lock().unwrap().extend_from_slice(b));
        assert!(self.cc.open_pane(&pane, sink).unwrap());
        self.cc.resize(&pane, 80, 24).unwrap().unwrap();
        pane
    }

    fn type_line(&self, pane: &str, line: &str) {
        let line = format!("{line}\r");
        self.cc.write(pane, line.as_bytes()).unwrap().unwrap();
    }

    fn shows(&self, text: &str) -> String {
        let read = || String::from_utf8_lossy(&self.drawn.lock().unwrap()).into_owned();
        wait_for(text, || read().contains(text));
        read()
    }

    /// The `ssh` client goes, and nothing is said to the machine.
    fn cut(&self, back: &Reconnected) {
        self.cc.cut(&back.attached.as_ref().unwrap().connection_id);
        wait_for("the stream's end", || *self.ended.lock().unwrap());
    }
}

/// Spec 045 T035, but for a closed lid and a live agent, which need a person.
#[test]
fn a_run_on_a_second_machine_outlives_its_connection_and_comes_back_as_a_branch() {
    let Some(far) = Far::start() else { return };
    let work = Arc::new(tervin_work::Store::open_in_memory().unwrap());
    let ledger = Store::open_in_memory().unwrap();
    let draft = TaskDraft {
        spec_id: None,
        title: "It's \"there\"; $(touch ran)".into(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let local = far.local();
    let task = create_task(&work, local.to_str().unwrap(), &draft)
        .unwrap()
        .task
        .id;
    let (profile, options) = far.profile();
    let prepared = preview_launch(
        &work,
        &GitService::new(),
        &local,
        &local.join("trees"),
        &[profile],
        &options,
        &LaunchDraft {
            task_id: task.to_string(),
            profile_id: Some("fixture".into()),
            host: Some(HostDraft {
                alias: far.alias.clone(),
                repo: far.repo.clone(),
                ..Default::default()
            }),
            ..Default::default()
        },
        &LaunchIsolation::default(),
    )
    .map_err(|e| e.message)
    .unwrap();
    assert_eq!(prepared.view.base_sha, far.head);
    launch(&work, &ledger, &prepared, &far.ssh()).unwrap();
    let run = work.remote_run(&task).unwrap().unwrap();
    let shown = far.shows(&run.session, "$(touch ran)");
    assert!(
        shown.contains("arg: --model") && shown.contains("arg: fixture-model"),
        "{shown}"
    );
    assert_eq!(
        far.run(&format!(
            "cd '{}' && pwd -P && git rev-parse HEAD",
            run.worktree
        )),
        format!("{}\n{}", run.worktree, far.head)
    );
    assert_eq!(far.run(&format!("find '{}' -name ran", far.root)), "");
    let first = far.panes(&run.session);
    assert!(first.starts_with("0 "), "{first}");

    let reconnect = |window: &Window| {
        remote::reconnect(&work, &window.cc, &task, &far.ssh(), 80, 24, window.sink())
            .map_err(|e| e.message)
            .unwrap()
    };
    let window = Window::new();
    let back = reconnect(&window);
    assert_eq!(back.heard, Heard::Live);
    window.cut(&back);
    std::thread::sleep(Duration::from_secs(30));
    assert_eq!(
        far.panes(&run.session),
        first,
        "the run ended with its connection"
    );

    let later = Window::new();
    let back = reconnect(&later);
    assert_eq!(back.heard, Heard::Live);
    let pane = later.draw(&back);
    later.shows("live from here");
    later.type_line(&pane, "still there");
    later.shows("echo: still there");

    let made = far.run(&format!(
        "cd '{}' && echo made > made-there.txt && git add made-there.txt && git commit -q -m there && git rev-parse HEAD",
        run.worktree
    ));
    far.quit(&run.session);
    let ended = Window::new();
    let back = reconnect(&ended);
    assert_eq!(back.heard, Heard::Ended);
    // Which of the two is that tmux's doing: 3.4 on Ubuntu often records nothing.
    let how = back.report.strip_prefix(&format!("ended on {}", far.alias));
    assert!(
        matches!(
            how,
            Some(
                " with status 5, as tmux recorded it"
                    | "; tmux recorded neither a status nor a signal"
            )
        ),
        "{}",
        back.report
    );
    eprintln!("{}", back.report);
    let status = work.task(&task).unwrap().unwrap().status;
    assert_eq!(status, TaskStatus::InReview);

    // Resume, in the words of the CLI the profile stands for, in the same worktree.
    remote::offer_resume(&ledger, &task, |_| {
        Some(tervin_core::CapabilityLevel::Supported)
    });
    remote::resume(&work, &ledger, &task, &far.ssh())
        .map_err(|e| e.message)
        .unwrap();
    let shown = far.shows(&run.session, "arg: --continue");
    assert!(
        shown.contains(&format!("agent started in {}", run.worktree)),
        "{shown}"
    );
    far.run(&format!("tmux send-keys -t '={}:' quit Enter", run.session));
    wait_for("both ends", || {
        far.panes(&run.session).lines().all(|p| p.starts_with("1 "))
    });
    assert_eq!(reconnect(&Window::new()).heard, Heard::Ended);

    let trees = tempfile::tempdir().unwrap();
    let fetched = remote::fetch(
        &work,
        &GitService::new(),
        &local,
        trees.path(),
        &task,
        &far.ssh(),
    )
    .map_err(|e| e.message)
    .unwrap();
    assert_eq!(fetched.left, None);
    let tree = PathBuf::from(fetched.task.worktree.unwrap());
    let head = Command::new("git")
        .arg("-C")
        .arg(&tree)
        .args(["rev-parse", "HEAD"])
        .output()
        .unwrap();
    assert_eq!(String::from_utf8_lossy(&head.stdout).trim(), made);
    assert_eq!(
        std::fs::read_to_string(tree.join("made-there.txt")).unwrap(),
        "made\n"
    );
}

fn launch(
    work: &tervin_work::Store,
    ledger: &Store,
    prepared: &PreparedLaunch,
    ssh: &Ssh,
) -> Result<tervin_work::Task, String> {
    remote::launch(work, ledger, prepared, ssh, || ()).map_err(|e| e.message)
}

/// Spec 057 T012.
#[test]
fn a_shell_on_a_second_machine_is_the_same_one_after_its_connection_was_cut() {
    let Some(far) = Far::start() else { return };
    let store = Arc::new(Store::open_in_memory().unwrap());
    let sheet = shell::sheet(&far.alias, &far.repo, &far.own()).unwrap();
    let window = Window::new();
    let back = shell::open(
        &store,
        &window.cc,
        &sheet,
        &far.own(),
        80,
        24,
        window.sink(),
    )
    .map_err(|e| e.message)
    .unwrap();
    let pane = window.draw(&back);
    window.type_line(&pane, "kept=before; echo set-$kept in $PWD");
    window.shows(&format!("set-before in {}", far.repo));
    let first = far.panes(&sheet.session);
    window.cut(&back);
    std::thread::sleep(Duration::from_secs(30));
    assert_eq!(far.panes(&sheet.session), first);

    let later = Window::new();
    let back = shell::reconnect(
        &store,
        &later.cc,
        &sheet.session,
        &far.own(),
        80,
        24,
        later.sink(),
    )
    .map_err(|e| e.message)
    .unwrap();
    assert_eq!(back.heard, Heard::Live);
    let pane = later.draw(&back);
    later.shows("live from here");
    later.type_line(&pane, "echo still-$kept");
    later.shows("still-before");
    assert_eq!(far.panes(&sheet.session), first);

    // A session of Tervin's is listed as one, and a picture arrives as the file the sheet named.
    let listed = sessions::list(&far.alias, &far.own())
        .map_err(|e| e.message)
        .unwrap();
    let kept = listed.iter().find(|s| s.name == sheet.session).unwrap();
    assert!(kept.ours && kept.attached, "{kept:?}");
    let picture = b"\x89PNG not one".to_vec();
    let shown = picture::sheet(&far.alias, "png", &picture, &far.own()).unwrap();
    let copied = picture::copy(&shown, picture.clone(), &far.own()).map_err(|e| e.message);
    let bytes = far.run(&format!(
        "ls -l '{path}' | cut -c 1-10; wc -c < '{path}'; rm '{path}'",
        path = shown.path
    ));
    copied.unwrap();
    assert_eq!(
        bytes.split_whitespace().collect::<Vec<_>>(),
        ["-rw-------", &picture.len().to_string()]
    );

    let said = shell::end(&store, &sheet.session, &far.own())
        .map_err(|e| e.message)
        .unwrap();
    assert!(said.contains("ended the session"), "{said}");
    let gone = far.said(&format!("tmux has-session -t '={}'", sheet.session));
    assert!(!gone.status.success());
    assert!(shell::list(&store).unwrap().is_empty());
}

/// Spec 057 T020 and T021: the six scripts under that machine's own `sh`, `git` and `find`.
#[test]
fn a_second_machines_own_sh_git_and_find_answer_every_read() {
    let Some(far) = Far::start() else { return };
    let store = Store::open_in_memory().unwrap();
    far.run(&format!(
        "cd '{}'\n\
         echo two >> web/page.txt; echo 'find $me' > 'web/a b'; echo x > 'web/$(touch ran)'\n\
         ln -s page.txt web/link; echo 'find $me' > 'web/-é'\n\
         mkdir ../plain ../plain/sub; echo 'find $me' > '../plain/sub/-a b'",
        far.repo
    ));
    let (session, yes) = far.agreed(&store, &format!("{}/web", far.repo));
    let ask = |session: &str, yes: &str, ask: Ask| -> Result<Answer, CommandError> {
        read::read(&store, session, yes, &ask, &far.own())
    };
    let whole = |answer: Result<Answer, CommandError>| {
        let answer = answer.map_err(|e| e.message).unwrap();
        assert_eq!(answer.notes, Vec::<String>::new());
        answer.found
    };

    let Found::Folder { entries } = whole(ask(&session, &yes, Ask::Folder { path: "".into() }))
    else {
        panic!("no folder")
    };
    let mut names: Vec<_> = entries
        .iter()
        .map(|e| (e.name.as_str(), e.symlink))
        .collect();
    names.sort_unstable();
    assert_eq!(
        names,
        [
            ("$(touch ran)", false),
            ("-é", false),
            ("a b", false),
            ("link", true),
            ("page.txt", false)
        ]
    );
    let file = Ask::File {
        path: "page.txt".into(),
    };
    let Found::File { text } = whole(ask(&session, &yes, file)) else {
        panic!("no file")
    };
    assert_eq!(text, "one\ntwo\n");
    let Found::Status { status, prefix } = whole(ask(&session, &yes, Ask::Status)) else {
        panic!("no status")
    };
    assert_eq!(prefix, "web/");
    assert_eq!(status.branch.as_deref(), Some("main"));
    assert_eq!(status.head_sha.as_deref(), Some(far.head.as_str()));
    let diff = Ask::Diff {
        path: "web/page.txt".into(),
        from: None,
        staged: false,
    };
    let Found::Diff { files } = whole(ask(&session, &yes, diff)) else {
        panic!("no diff")
    };
    assert_eq!(files.len(), 1);

    let found = |session: &str, yes: &str, asked: Ask| -> Vec<String> {
        let Found::Hits { hits } = whole(ask(session, yes, asked)) else {
            panic!("no hits")
        };
        let mut paths: Vec<_> = hits.into_iter().map(|hit| hit.path).collect();
        paths.sort_unstable();
        paths
    };
    let text = |words: &str| Ask::Text {
        words: words.into(),
    };
    let named = |words: &str| Ask::Names {
        words: words.into(),
    };
    assert_eq!(found(&session, &yes, text("FIND $me")), ["-é", "a b"]);
    assert_eq!(found(&session, &yes, named("page")), ["page.txt"]);
    // Outside a repository the names are `find`'s.
    let (plain, agreed) = far.agreed(&store, &format!("{}/plain", far.root));
    assert_eq!(found(&plain, &agreed, text("find $me")), ["sub/-a b"]);
    assert_eq!(found(&plain, &agreed, named("a b")), ["sub/-a b"]);
    assert_eq!(far.run(&format!("find '{}' -name ran", far.root)), "");

    for (what, path) in [("a status", None), ("a file", Some("page.txt"))] {
        let mut took: Vec<_> = (0..9)
            .map(|_| {
                let start = Instant::now();
                whole(ask(
                    &session,
                    &yes,
                    match path {
                        Some(path) => Ask::File { path: path.into() },
                        None => Ask::Status,
                    },
                ));
                start.elapsed().as_millis()
            })
            .collect();
        took.sort_unstable();
        eprintln!(
            "{what} took {} ms, of nine from {} to {}",
            took[4], took[0], took[8]
        );
    }
    let start = Instant::now();
    far.run(":");
    eprintln!("ssh alone took {} ms", start.elapsed().as_millis());
}

/// Spec 057 T031.
#[test]
fn a_task_filed_in_a_folder_on_a_second_machine_is_launched_there_from_the_board() {
    let Some(far) = Far::start() else { return };
    let work = tervin_work::Store::open_in_memory().unwrap();
    let store = Store::open_in_memory().unwrap();
    let (session, yes) = far.agreed(&store, &far.repo);
    let criteria = vec!["It works there".to_string()];
    let task: TaskId = board::file(&work, &store, &session, "Work there".into(), criteria)
        .unwrap()
        .task
        .id;
    remote::save_disconnect(&store, &far.alias, remote::Disconnect::Pause).unwrap();
    let ticket = board::look(&store, &session, &yes, &far.own())
        .map_err(|e| e.message)
        .unwrap();
    let (profile, options) = far.profile();
    let prepared = board::preview(
        &work,
        &store,
        &session,
        &ticket,
        &LaunchDraft {
            task_id: task.to_string(),
            profile_id: Some("fixture".into()),
            ..Default::default()
        },
        &[profile],
        &options,
        LaunchRouting::default(),
    )
    .map_err(|e| e.message)
    .unwrap();
    assert_eq!(prepared.view.base_sha, far.head);
    board::still_there(&store, &session, &ticket, &far.own()).unwrap();
    let launched = launch(&work, &store, &prepared, &far.own()).unwrap();
    assert_eq!(launched.status, TaskStatus::InProgress);
    let run = work.remote_run(&task).unwrap().unwrap();
    assert!(Path::new(&run.worktree).starts_with(&far.repo));
    far.shows(&run.session, "agent started in");
    let cards = board::list(&work, &store, &session).unwrap().cards;
    assert_eq!(cards.len(), 1);

    // The setting for this machine stops the agent when the connection goes, and no sooner.
    let state = || {
        far.run(&format!(
            "agent=$(pgrep -P $(tmux list-panes -t '={}:' -F '#{{pane_pid}}')) && grep ^State /proc/$agent/status",
            run.session
        ))
    };
    let stopped = || state().contains("(stopped)");
    let work = Arc::new(work);
    let reconnect = |window: &Window| {
        let sink = window.sink();
        remote::reconnect(&work, &window.cc, &task, &far.own(), 80, 24, sink)
            .map_err(|e| e.message)
            .unwrap()
    };
    let window = Window::new();
    let back = reconnect(&window);
    assert!(!stopped());
    window.cut(&back);
    wait_for("the agent stopped", stopped);
    let window = Window::new();
    let back = reconnect(&window);
    assert_eq!(back.heard, Heard::Live);
    wait_for("the agent going on", || !stopped());
    far.quit(&run.session);
}
