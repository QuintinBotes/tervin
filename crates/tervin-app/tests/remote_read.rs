//! Files, Git and text on a host, read only (spec 057, slice 2), against a real `sshd` on loopback,
//! the host's own `sh` and `git`, and real repositories.
//!
//! The far side is this machine wearing the fixture's port, with a home and a `PATH` of the test's
//! own. No other host was tried. The person's `~/.ssh` is never read.

use std::os::unix::ffi::OsStrExt as _;
use std::os::unix::fs::{symlink, PermissionsExt as _};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use block_engine::Store;
use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use tervin_app::commands::CommandError;
use tervin_app::remote::{
    host_key,
    read::{self, Answer, Ask, Found, Hit},
    shell::KEPT_KEY,
    Ssh,
};

struct Host {
    sshd: SshdFixture,
    _work: tempfile::TempDir,
    root: PathBuf,
    store: Store,
    session: String,
    yes: std::sync::Mutex<String>,
}

impl Host {
    /// A host whose `bin` holds `stand_ins`, ahead of the system's own programs.
    fn start(stand_ins: &[(&str, &str)]) -> Result<Self, String> {
        let work = tempfile::tempdir().map_err(|e| e.to_string())?;
        let root = work.path().canonicalize().unwrap();
        // The folder's own name is awkward too.
        for dir in ["bin", "home", "said", "it's a $(folder)"] {
            std::fs::create_dir(root.join(dir)).unwrap();
        }
        for (name, script) in stand_ins {
            executable(&root.join("bin").join(name), script);
        }
        let git = tervin_core::binaries::locate("git")
            .path()
            .and_then(Path::parent)
            .map(|dir| dir.display().to_string())
            .ok_or("no git on this machine")?;
        let record = root.join("record.sh");
        executable(
            &record,
            &format!(
                "#!/bin/sh\necho \"$SSH_ORIGINAL_COMMAND\" >> '{}/said/lines'\n\
                 exec /bin/sh -c \"$SSH_ORIGINAL_COMMAND\"\n",
                root.display()
            ),
        );
        let sshd = SshdFixture::start_with(&format!(
            "SetEnv PATH={root}/bin:{git}:/usr/bin:/bin HOME={root}/home\nForceCommand {}\n",
            record.display(),
            root = root.display(),
        ))?;
        let host = Self {
            sshd,
            _work: work,
            store: Store::open_in_memory().unwrap(),
            session: format!(
                "tervin-{}",
                &uuid::Uuid::new_v4().simple().to_string()[..12]
            ),
            root,
            yes: Default::default(),
        };
        let key = host_key(ALIAS, &host.ssh())
            .ok()
            .flatten()
            .ok_or("no host key")?;
        host.keep(&key);
        Ok(host)
    }

    /// The row a kept shell's Open leaves.
    fn keep(&self, key: &str) {
        let row = serde_json::json!({
            "alias": ALIAS, "folder": self.folder(), "session": self.session, "hostKey": key,
            "openedAt": tervin_core::now(), "lastHeardAt": null,
        });
        self.store
            .kv_set(&format!("{KEPT_KEY}{}", self.session), &row.to_string())
            .unwrap();
    }

    fn ssh(&self) -> Ssh {
        Ssh {
            config: Some(self.sshd.client_config()),
            own: true,
            wait: None,
        }
    }

    fn folder(&self) -> PathBuf {
        self.root.join("it's a $(folder)")
    }

    fn agree(&self) {
        let sheet = read::sheet(&self.store, &self.session, &self.ssh()).unwrap();
        *self.yes.lock().unwrap() = read::agree(&self.store, sheet, &self.ssh()).unwrap();
    }

    fn read(&self, ask: Ask) -> Result<Answer, CommandError> {
        self.read_with(ask, &self.ssh())
    }

    fn read_with(&self, ask: Ask, ssh: &Ssh) -> Result<Answer, CommandError> {
        let yes = self.yes.lock().unwrap().clone();
        read::read(&self.store, &self.session, &yes, &ask, ssh)
    }

    fn connections(&self) -> usize {
        std::fs::read_to_string(self.root.join("said/lines"))
            .unwrap_or_default()
            .lines()
            .count()
    }

    fn git(&self, args: &[&str]) -> String {
        let out = Command::new("git")
            .current_dir(self.folder())
            .env("HOME", self.root.join("home"))
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .args(["-c", "user.name=t", "-c", "user.email=t@example.invalid"])
            .args([
                "-c",
                "commit.gpgsign=false",
                "-c",
                "core.hooksPath=/dev/null",
            ])
            .args(args)
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).into_owned()
    }
}

fn executable(path: &Path, script: &str) {
    std::fs::write(path, script).unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

macro_rules! host_or_return {
    ($($with:tt)*) => {
        match Host::start(&[$($with)*]) {
            Ok(host) => {
                host.agree();
                host
            }
            Err(why) => {
                eprintln!("skipped: {why}");
                return;
            }
        }
    };
}

fn folder(path: &str) -> Ask {
    Ask::Folder { path: path.into() }
}

fn file(path: &str) -> Ask {
    Ask::File { path: path.into() }
}

fn diff(path: &str) -> Ask {
    Ask::Diff {
        path: path.into(),
        from: None,
        staged: false,
    }
}

fn staged(path: &str) -> Ask {
    Ask::Diff {
        path: path.into(),
        from: None,
        staged: true,
    }
}

fn files(answer: Answer) -> Vec<git_service::FileDiff> {
    match answer.found {
        Found::Diff { files } => files,
        other => panic!("{other:?}"),
    }
}

fn text_of(answer: Answer) -> String {
    match answer.found {
        Found::File { text } => text,
        other => panic!("{other:?}"),
    }
}

fn hits(answer: Answer) -> Vec<Hit> {
    match answer.found {
        Found::Hits { hits } => hits,
        other => panic!("{other:?}"),
    }
}

/// Every name, content and time of a change under `dir`.
fn everything(dir: &Path) -> Vec<(PathBuf, std::time::SystemTime, Vec<u8>)> {
    let mut all = Vec::new();
    let mut left = vec![dir.to_path_buf()];
    while let Some(dir) = left.pop() {
        for entry in std::fs::read_dir(dir).unwrap().flatten() {
            match entry.file_type().unwrap().is_dir() {
                true => left.push(entry.path()),
                false => all.push((
                    entry.path(),
                    entry.metadata().unwrap().modified().unwrap(),
                    std::fs::read(entry.path()).unwrap_or_default(),
                )),
            }
        }
    }
    all.sort();
    all
}

#[test]
fn nothing_is_sent_before_the_sheet_is_agreed_to_or_after_it_changed() {
    let host = match Host::start(&[]) {
        Ok(host) => host,
        Err(why) => return eprintln!("skipped: {why}"),
    };
    let sheet = read::sheet(&host.store, &host.session, &host.ssh()).unwrap();
    assert!(read::agreed(&sheet).is_none());
    assert_eq!(sheet.reads.len(), 6);
    assert_eq!(
        host.read(folder("")).unwrap_err().code,
        "read_not_agreed",
        "a read went without a yes"
    );

    let mut other = sheet.clone();
    other.reads[0].script.push_str("rm -rf /\n");
    let refused = read::agree(&host.store, other, &host.ssh()).unwrap_err();
    assert_eq!(refused.code, "sheet_changed");

    host.agree();
    assert_eq!(
        read::agreed(&sheet).as_ref(),
        Some(&*host.yes.lock().unwrap())
    );
    assert_eq!(host.connections(), 0);
    host.read(folder("")).unwrap();
    assert_eq!(host.connections(), 1, "one press is one connection");

    // A row another window still shows was read under another yes.
    let refused = read::read(
        &host.store,
        &host.session,
        "another",
        &folder(""),
        &host.ssh(),
    );
    assert_eq!(refused.unwrap_err().code, "sheet_changed");
    assert_eq!(host.connections(), 1);

    // A key this Mac learned since was not on the sheet, and `ssh` would take it.
    let known = host.sshd.client_config().with_file_name("known_hosts");
    let held = std::fs::read_to_string(&known).unwrap();
    let made = host.root.join("other-key");
    assert!(Command::new("ssh-keygen")
        .args(["-q", "-t", "ed25519", "-N", "", "-f"])
        .arg(&made)
        .status()
        .unwrap()
        .success());
    let name = held.split(' ').next().unwrap();
    let other = std::fs::read_to_string(made.with_extension("pub")).unwrap();
    std::fs::write(&known, format!("{}\n{name} {other}", held.trim_end())).unwrap();
    assert_eq!(host.read(folder("")).unwrap_err().code, "sheet_changed");
    assert_eq!(host.connections(), 1);
    std::fs::write(&known, held).unwrap();
    host.read(folder("")).unwrap();

    // Another machine under the same name.
    host.keep("SHA256:another");
    assert_eq!(host.read(folder("")).unwrap_err().code, "host_key_changed");
    assert_eq!(host.connections(), 2);
}

#[test]
fn an_awkward_name_is_listed_read_and_diffed_as_that_file_and_never_run() {
    awkward_names(&host_or_return!());
    // `sh` on Debian and Ubuntu, which macOS has beside its own.
    if Path::new("/bin/dash").exists() {
        awkward_names(&host_or_return!((
            "sh",
            "#!/bin/dash\nexec /bin/dash \"$@\"\n"
        )));
    }
}

fn awkward_names(host: &Host) {
    let dir = host.folder();
    let names = [
        "a b",
        "-rf",
        "it's",
        "$(touch ran)",
        "`touch ran`",
        "back\\slash",
        "!!",
        "two\nlines",
        "*",
        "\"q\"; touch ran #",
        " leading",
        "R100 notes",
        ":(top)x",
        "é",
        ".hidden",
    ];
    host.git(&["init", "-q"]);
    for name in names {
        std::fs::write(dir.join(name), "old\n").unwrap();
    }
    host.git(&["add", "-A"]);
    host.git(&["commit", "-qm", "one"]);
    for name in names {
        std::fs::write(dir.join(name), format!("new {name}")).unwrap();
    }

    let Found::Folder { entries } = host.read(folder("")).unwrap().found else {
        panic!("not a folder")
    };
    let mut expected: Vec<&str> = names.into();
    expected.sort_unstable();
    let listed: Vec<&str> = entries
        .iter()
        .filter(|e| !e.is_dir)
        .map(|e| e.name.as_str())
        .collect();
    assert_eq!(listed, expected);

    let Found::Status { status, prefix } = host.read(Ask::Status).unwrap().found else {
        panic!("not a status")
    };
    assert_eq!(prefix, "");
    let mut changed: Vec<&str> = status.files.iter().map(|f| f.path.as_str()).collect();
    changed.sort_unstable();
    assert_eq!(changed, expected);

    for name in names {
        assert_eq!(
            text_of(host.read(file(name)).unwrap()),
            format!("new {name}")
        );
        let Found::Diff { files } = host.read(diff(name)).unwrap().found else {
            panic!("not a diff")
        };
        assert_eq!(files.len(), 1, "{name}: {files:?}");
        assert_eq!(files[0].path, name);
        assert_eq!(files[0].hunks.len(), 1);
    }
    for words in ["new it's", "$(touch ran)", "-rf"] {
        let found = hits(
            host.read(Ask::Text {
                words: words.into(),
            })
            .unwrap(),
        );
        assert_eq!(found.len(), 1, "{words}: {found:?}");
    }
    assert!(!dir.join("ran").exists());
    assert!(!host.root.join("home/ran").exists());
}

#[test]
fn a_path_out_of_the_folder_and_a_name_that_is_not_text_are_not_sent() {
    let host = host_or_return!();
    for path in ["../x", "/etc/passwd", "a/../../x", "..", "a\0b"] {
        assert_eq!(
            host.read(file(path)).unwrap_err().code,
            "host_read",
            "{path:?}"
        );
    }
    assert!(host.read(file("")).is_err());
    assert!(host
        .read(Ask::Text {
            words: "a\nb".into()
        })
        .is_err());
    assert_eq!(host.connections(), 0);
}

#[test]
fn a_folder_says_what_each_entry_is_and_a_huge_one_is_cut_off() {
    let host = host_or_return!();
    let dir = host.folder();
    std::fs::create_dir(dir.join("sub")).unwrap();
    std::fs::write(dir.join("plain"), "x").unwrap();
    symlink("sub", dir.join("to-sub")).unwrap();
    symlink("nowhere", dir.join("dangling")).unwrap();
    assert!(Command::new("mkfifo")
        .arg(dir.join("pipe"))
        .status()
        .unwrap()
        .success());

    let Found::Folder { entries } = host.read(folder("")).unwrap().found else {
        panic!("not a folder")
    };
    let seen: Vec<(&str, bool, bool, bool)> = entries
        .iter()
        .map(|e| (e.name.as_str(), e.is_dir, e.symlink, e.opens))
        .collect();
    assert_eq!(
        seen,
        [
            ("sub", true, false, true),
            ("to-sub", true, true, true),
            ("dangling", false, true, false),
            ("pipe", false, false, false),
            ("plain", false, false, true),
        ]
    );
    // It would wait for a writer that never comes.
    let refused = host.read(file("pipe")).unwrap_err();
    assert!(refused.message.contains("not a file"), "{refused:?}");
    assert!(host
        .read(folder("gone"))
        .unwrap_err()
        .message
        .contains("no such folder"));

    for n in 0..5000 {
        std::fs::write(dir.join(format!("sub/{n}")), "").unwrap();
    }
    let answer = host.read(folder("sub")).unwrap();
    let Found::Folder { entries } = answer.found else {
        panic!("not a folder")
    };
    assert_eq!(entries.len(), 2000);
    assert!(
        answer.notes[0].contains("Cut off after 2000"),
        "{:?}",
        answer.notes
    );
}

#[test]
fn a_long_file_is_cut_off_and_said_to_be_and_one_that_is_not_text_is_not_drawn() {
    let host = host_or_return!();
    let dir = host.folder();
    std::fs::write(dir.join("long"), "é".repeat(4 * 1024 * 1024)).unwrap();
    std::fs::write(dir.join("lines"), "\n".repeat(500_000)).unwrap();
    std::fs::write(dir.join("binary"), b"a\0b").unwrap();
    std::fs::write(dir.join("latin"), b"caf\xe9\n").unwrap();
    std::fs::write(dir.join("empty"), "").unwrap();

    let answer = host.read(file("long")).unwrap();
    assert!(
        answer.notes[0].starts_with("Cut off: Tervin reads the first 1 MB"),
        "{:?}",
        answer.notes
    );
    assert_eq!(answer.notes.len(), 1, "{:?}", answer.notes);
    let text = text_of(answer);
    assert!(text.len() > 1_000_000 && text.chars().all(|c| c == 'é'));

    let answer = host.read(file("lines")).unwrap();
    assert!(
        answer.notes[0].contains("10000 lines"),
        "{:?}",
        answer.notes
    );
    assert_eq!(text_of(answer).len(), 10_000);

    assert!(host
        .read(file("binary"))
        .unwrap_err()
        .message
        .contains("not text"));
    let latin = host.read(file("latin")).unwrap();
    assert!(latin.notes[0].contains("UTF-8"));
    assert_eq!(text_of(latin), "caf\u{fffd}\n");
    assert_eq!(text_of(host.read(file("empty")).unwrap()), "");
}

#[test]
fn a_host_that_never_stops_talking_or_never_answers_is_left_within_the_limits() {
    let host = host_or_return!(("cat", "#!/bin/sh\nexec yes\n"));
    std::fs::write(host.folder().join("x"), "short\n").unwrap();
    let begun = Instant::now();
    let answer = host.read(file("x")).unwrap();
    assert!(
        answer.notes.iter().any(|n| n.starts_with("Cut off")),
        "{:?}",
        answer.notes
    );
    assert!(text_of(answer).len() <= 1024 * 1024);
    assert!(begun.elapsed() < Duration::from_secs(30));

    let host = host_or_return!(("cat", "#!/bin/sh\necho part\nexec sleep 60\n"));
    std::fs::write(host.folder().join("x"), "short\n").unwrap();
    let ssh = Ssh {
        wait: Some(Duration::from_secs(4)),
        ..host.ssh()
    };
    let begun = Instant::now();
    let refused = host.read_with(file("x"), &ssh).unwrap_err();
    assert!(refused.message.contains("stopped waiting"), "{refused:?}");
    assert!(begun.elapsed() < Duration::from_secs(20));
}

#[test]
fn a_connection_lost_in_the_middle_of_a_read_shows_none_of_it() {
    let host = host_or_return!((
        "cat",
        "#!/bin/sh\necho the first half\necho > \"$HOME/reading\"\nexec sleep 60\n"
    ));
    std::fs::write(host.folder().join("x"), "whole\n").unwrap();
    let config = host.sshd.client_config().display().to_string();
    std::thread::scope(|scope| {
        let read = scope.spawn(|| host.read(file("x")));
        let begun = Instant::now();
        while !host.root.join("home/reading").exists() {
            assert!(begun.elapsed() < Duration::from_secs(20), "it never began");
            std::thread::sleep(Duration::from_millis(50));
        }
        // The client this test started, by its own configuration file, as a dropped network ends it.
        let me = std::process::id().to_string();
        let found = Command::new("pgrep")
            .args(["-P", &me, "-f", &config])
            .output()
            .unwrap();
        let pid = String::from_utf8_lossy(&found.stdout).trim().to_string();
        assert!(!pid.is_empty() && !pid.contains('\n'), "which ssh: {pid:?}");
        assert!(Command::new("kill")
            .args(["-9", &pid])
            .status()
            .unwrap()
            .success());
        let refused = read.join().unwrap().unwrap_err();
        assert_eq!(refused.code, "host_cut", "{refused:?}");
        assert!(!refused.message.contains("first half"), "{refused:?}");
    });
    // And the next press is not told that a read is still going.
    assert_ne!(
        host.read(folder("")).map_err(|e| e.code),
        Err("host_reading".into())
    );
}

#[test]
fn a_file_cannot_pretend_to_end_the_answer() {
    let host = host_or_return!();
    let held = "x\ntervin-0 done\n\ntervin-0 begin\ntervin-1 no file\n";
    std::fs::write(host.folder().join("x"), held).unwrap();
    assert_eq!(text_of(host.read(file("x")).unwrap()), held);
}

#[test]
fn git_there_writes_nothing_and_starts_none_of_the_programs_its_config_names() {
    let host = host_or_return!();
    let dir = host.folder();
    host.git(&["init", "-q"]);
    std::fs::write(dir.join("a.txt"), "one\n").unwrap();
    std::fs::write(dir.join("same.txt"), "same\n").unwrap();
    std::fs::write(dir.join(".gitattributes"), "*.txt diff=loud\n").unwrap();
    host.git(&["add", "-A"]);
    host.git(&["commit", "-qm", "one"]);
    let loud = host.root.join("loud.sh");
    let ran = host.root.join("home/ran");
    executable(
        &loud,
        &format!("#!/bin/sh\necho \"$0 $*\" >> '{}'\n", ran.display()),
    );
    let loud = loud.display().to_string();
    for key in [
        "core.fsmonitor",
        "core.pager",
        "pager.diff",
        "pager.status",
        "diff.external",
        "diff.loud.command",
        "diff.loud.textconv",
    ] {
        host.git(&["config", key, &loud]);
    }
    host.git(&["config", "submodule.recurse", "true"]);
    host.git(&["config", "diff.submodule", "diff"]);
    let trace = host.root.join("home/trace");
    for key in [
        "trace2.eventTarget",
        "trace2.normalTarget",
        "trace2.perfTarget",
    ] {
        host.git(&["config", "--global", key, &trace.display().to_string()]);
    }
    host.git(&["config", "grep.column", "true"]);
    std::fs::write(dir.join("a.txt"), "two\n").unwrap();
    // A file written again with the same text is what makes git want to write its index.
    std::thread::sleep(Duration::from_millis(1100));
    std::fs::write(dir.join("same.txt"), "same\n").unwrap();
    let _ = std::fs::remove_file(&ran);
    let _ = std::fs::remove_file(&trace);
    let before = everything(&dir);

    let Found::Status { status, .. } = host.read(Ask::Status).unwrap().found else {
        panic!("not a status")
    };
    assert_eq!(status.files.len(), 1, "{status:?}");
    let Found::Diff { files } = host.read(diff("a.txt")).unwrap().found else {
        panic!("not a diff")
    };
    assert_eq!((files[0].added_lines, files[0].removed_lines), (1, 1));
    let Found::Diff { files } = host.read(diff("same.txt")).unwrap().found else {
        panic!("not a diff")
    };
    assert!(files.iter().all(|f| f.hunks.is_empty()));
    let found = hits(
        host.read(Ask::Text {
            words: "TWO".into(),
        })
        .unwrap(),
    );
    assert_eq!(
        (
            found[0].path.as_str(),
            found[0].line,
            found[0].text.as_deref()
        ),
        ("a.txt", Some(1), Some("two"))
    );
    assert_eq!(
        hits(
            host.read(Ask::Names {
                words: "SAME".into()
            })
            .unwrap()
        )
        .len(),
        1
    );

    assert!(
        !ran.exists(),
        "{}",
        std::fs::read_to_string(&ran).unwrap_or_default()
    );
    assert!(!trace.exists(), "Git wrote its own log");
    assert!(everything(&dir) == before, "a read changed the repository");

    // Git marks half of a split index as used at every read.
    host.git(&["update-index", "--split-index"]);
    let before = everything(&dir);
    for ask in [
        Ask::Status,
        diff("a.txt"),
        Ask::Text {
            words: "two".into(),
        },
        Ask::Names { words: "a".into() },
    ] {
        let refused = host.read(ask).unwrap_err();
        assert!(refused.message.contains("in two files"), "{refused:?}");
    }
    assert!(everything(&dir) == before, "a read changed the repository");
}

#[test]
fn a_changed_submodule_starts_none_of_the_programs_its_own_config_names() {
    let host = host_or_return!();
    let ran = host.root.join("home/ran");
    let loud = host.root.join("loud.sh");
    executable(
        &loud,
        &format!("#!/bin/sh\necho ran >> '{}'\ncat \"$1\"\n", ran.display()),
    );
    host.git(&["init", "-q"]);
    host.git(&["init", "-q", "sub"]);
    let sub = host.folder().join("sub");
    std::fs::write(sub.join(".gitattributes"), "*.txt diff=loud\n").unwrap();
    for text in ["one\n", "two\n"] {
        std::fs::write(sub.join("a.txt"), text).unwrap();
        host.git(&["-C", "sub", "add", "-A"]);
        host.git(&["-C", "sub", "commit", "-qm", "sub"]);
        if text == "one\n" {
            host.git(&["add", "sub"]);
            host.git(&["commit", "-qm", "one"]);
        }
    }
    let loud = loud.display().to_string();
    host.git(&["-C", "sub", "config", "diff.loud.textconv", &loud]);
    host.git(&["config", "diff.submodule", "diff"]);
    // It would run, were it let.
    host.git(&["diff"]);
    assert!(std::fs::remove_file(&ran).is_ok());

    let found = files(host.read(diff("sub")).unwrap());
    assert_eq!((found[0].added_lines, found[0].removed_lines), (1, 1));
    assert!(!ran.exists());
}

#[test]
fn a_git_that_cannot_read_without_writing_is_not_asked_to() {
    for (version, old) in [
        ("1.9.5", true),
        ("2.9.0", true),
        ("2.14.6", true),
        ("2.15.0", false),
        ("2.39.5 (Apple Git-154)", false),
    ] {
        let git = format!(
            "#!/bin/sh\nfor a; do [ \"$a\" != version ] || {{ echo 'git version {version}'; exit; }}; done\n\
             echo \"$*\" >> \"$HOME/asked\"\nexit 1\n"
        );
        let host = host_or_return!(("git", &git));
        let refused = host.read(Ask::Status).unwrap_err();
        assert_eq!(
            refused.message.contains("older than 2.15"),
            old,
            "{version}: {refused:?}"
        );
        assert_eq!(!host.root.join("home/asked").exists(), old, "{version}");
    }
}

#[test]
fn what_is_staged_and_what_is_not_are_two_diffs_and_a_conflict_is_said() {
    let host = host_or_return!();
    let dir = host.folder();
    host.git(&["init", "-q", "-b", "trunk"]);
    std::fs::write(dir.join("a"), "one\n").unwrap();
    host.git(&["add", "-A"]);
    host.git(&["commit", "-qm", "one"]);
    std::fs::write(dir.join("a"), "two\n").unwrap();
    host.git(&["add", "-A"]);
    std::fs::write(dir.join("a"), "one\n").unwrap();
    let new = |ask| {
        let found = files(host.read(ask).unwrap());
        let line = found[0].hunks[0]
            .lines
            .iter()
            .find(|l| l.kind == git_service::DiffLineKind::Added);
        line.unwrap().content.clone()
    };
    assert_eq!(
        (new(staged("a")), new(diff("a"))),
        ("two".into(), "one".into())
    );

    host.git(&["checkout", "-qfb", "other"]);
    std::fs::write(dir.join("a"), "theirs\n").unwrap();
    host.git(&["commit", "-qam", "theirs"]);
    host.git(&["checkout", "-q", "trunk"]);
    std::fs::write(dir.join("a"), "ours\n").unwrap();
    host.git(&["commit", "-qam", "ours"]);
    host.git(&["merge", "-q", "other"]);
    let Found::Status { status, .. } = host.read(Ask::Status).unwrap().found else {
        panic!("not a status")
    };
    assert_eq!(status.files[0].stage, git_service::StageState::Conflicted);
    let found = files(host.read(diff("a")).unwrap());
    assert!(found.iter().any(|f| !f.hunks.is_empty()), "{found:?}");
}

#[test]
fn a_file_near_the_limit_is_all_of_itself_and_nothing_else() {
    let host = host_or_return!();
    const MOST: usize = 1024 * 1024;
    for (size, cut) in [(MOST - 57, false), (MOST, false), (MOST + 1, true)] {
        std::fs::write(host.folder().join("x"), "a".repeat(size)).unwrap();
        let answer = host.read(file("x")).unwrap();
        assert_eq!(answer.notes.len(), usize::from(cut), "{size}");
        let text = text_of(answer);
        assert_eq!(text.len(), size.min(MOST));
        assert!(text.bytes().all(|b| b == b'a'), "{size}");
    }
    // The window draws a row at each of these.
    std::fs::write(host.folder().join("x"), "x\r".repeat(100_000)).unwrap();
    let answer = host.read(file("x")).unwrap();
    assert!(answer.notes[0].contains("10000 lines"));
    assert_eq!(text_of(answer).len(), 20_000);
}

#[test]
fn a_search_that_could_not_open_a_file_says_so() {
    let host = host_or_return!();
    let dir = host.folder();
    std::fs::write(dir.join("shut"), "needle\n").unwrap();
    std::fs::create_dir(dir.join("closed")).unwrap();
    let shut = |mode| {
        for name in ["shut", "closed"] {
            std::fs::set_permissions(dir.join(name), std::fs::Permissions::from_mode(mode))
                .unwrap();
        }
    };
    shut(0o000);
    let ask = || Ask::Text {
        words: "needle".into(),
    };
    for repository in [false, true] {
        if repository {
            host.git(&["init", "-q"]);
            let status = host.read(Ask::Status).unwrap();
            assert!(status.notes[0].contains("Not all of it"), "{status:?}");
        }
        let answer = host.read(ask()).unwrap();
        assert!(answer.notes[0].contains("shut"), "{answer:?}");
        assert!(hits(answer).is_empty());
        std::fs::write(dir.join("open"), "needle\n").unwrap();
        let answer = host.read(ask()).unwrap();
        assert!(answer.notes[0].contains("Not all of it was read"));
        assert_eq!(hits(answer).len(), 1);
        std::fs::remove_file(dir.join("open")).unwrap();
    }
    shut(0o700);
}

#[test]
fn a_config_that_never_answers_is_left_within_the_limit_and_nothing_is_sent() {
    let host = host_or_return!();
    let config = host.sshd.client_config();
    let held = std::fs::read_to_string(&config).unwrap();
    std::fs::write(&config, format!("Match exec \"sleep 8\"\n{held}")).unwrap();
    let ssh = Ssh {
        wait: Some(Duration::from_secs(2)),
        ..host.ssh()
    };
    let begun = Instant::now();
    let refused = host.read_with(folder(""), &ssh).unwrap_err();
    assert!(refused.message.contains("Your ssh config"), "{refused:?}");
    assert!(begun.elapsed() < Duration::from_secs(6));
    assert_eq!(host.connections(), 0);
}

#[test]
fn the_sheet_names_the_machine_a_command_goes_to_and_not_a_login_s() {
    let host = match Host::start(&[]) {
        Ok(host) => host,
        Err(why) => return eprintln!("skipped: {why}"),
    };
    let config = host.sshd.client_config();
    let held = std::fs::read_to_string(&config).unwrap();
    let before = read::sheet(&host.store, &host.session, &host.ssh()).unwrap();
    // First match wins, so this is where a login goes and no command does.
    std::fs::write(
        &config,
        format!("Match sessiontype shell\n  HostName login.example.invalid\n{held}"),
    )
    .unwrap();
    // An OpenSSH without `Match sessiontype` refuses the config whole, and sends nobody astray.
    let Ok(after) = read::sheet(&host.store, &host.session, &host.ssh()) else {
        return eprintln!("not tried: this ssh knows no Match sessiontype");
    };
    assert_eq!(after.resolved, before.resolved);
}

#[test]
fn status_says_the_branch_the_operation_and_where_the_folder_is() {
    let host = host_or_return!();
    let dir = host.folder();
    host.git(&["init", "-q", "-b", "trunk"]);
    std::fs::create_dir(dir.join("web")).unwrap();
    std::fs::write(dir.join("web/old name"), "a\nb\nc\nd\n").unwrap();

    // Before the first commit there is no HEAD to compare with.
    host.git(&["add", "-A"]);
    let Found::Diff { files } = host.read(staged("web/old name")).unwrap().found else {
        panic!("not a diff")
    };
    assert_eq!(files[0].added_lines, 4);

    host.git(&["commit", "-qm", "one"]);
    host.git(&["mv", "web/old name", "web/new name"]);
    std::fs::write(dir.join("web/untracked"), "x").unwrap();
    std::fs::write(
        dir.join(".git/MERGE_HEAD"),
        host.git(&["rev-parse", "HEAD"]),
    )
    .unwrap();
    // The shell was opened below the top of the repository.
    let row = serde_json::json!({
        "alias": ALIAS, "folder": dir.join("web"), "session": host.session,
        "hostKey": host_key(ALIAS, &host.ssh()).unwrap(), "openedAt": tervin_core::now(), "lastHeardAt": null,
    });
    host.store
        .kv_set(&format!("{KEPT_KEY}{}", host.session), &row.to_string())
        .unwrap();
    assert_eq!(
        host.read(Ask::Status).unwrap_err().code,
        "sheet_changed",
        "another folder is another sheet"
    );
    host.agree();

    let Found::Status { status, prefix } = host.read(Ask::Status).unwrap().found else {
        panic!("not a status")
    };
    assert_eq!(prefix, "web/");
    assert_eq!(status.root, dir.display().to_string());
    assert_eq!(status.branch.as_deref(), Some("trunk"));
    assert_eq!(
        status.operation_in_progress.as_deref(),
        Some("Merge in progress")
    );
    let moved = status
        .files
        .iter()
        .find(|f| f.path == "web/new name")
        .unwrap();
    assert_eq!(moved.original_path.as_deref(), Some("web/old name"));
    let ask = Ask::Diff {
        path: moved.path.clone(),
        from: moved.original_path.clone(),
        staged: true,
    };
    let Found::Diff { files } = host.read(ask).unwrap().found else {
        panic!("not a diff")
    };
    assert_eq!(files[0].old_path.as_deref(), Some("web/old name"));
    assert!(files[0].hunks.is_empty());
}

#[test]
fn a_folder_that_is_no_repository_is_said_to_be_and_is_still_searched() {
    let host = host_or_return!();
    let dir = host.folder();
    std::fs::create_dir(dir.join("sub")).unwrap();
    std::fs::write(dir.join("sub/Read Me"), "one\nNeedle here\n").unwrap();
    let refused = host.read(Ask::Status).unwrap_err();
    assert!(
        refused.message.contains("opens no repository"),
        "{refused:?}"
    );
    let found = hits(
        host.read(Ask::Text {
            words: "needle".into(),
        })
        .unwrap(),
    );
    assert_eq!(
        (found[0].path.as_str(), found[0].line),
        ("sub/Read Me", Some(2))
    );
    let found = hits(
        host.read(Ask::Names {
            words: "read".into(),
        })
        .unwrap(),
    );
    assert_eq!(found[0].path, "sub/Read Me");
    assert!(hits(
        host.read(Ask::Text {
            words: "absent".into()
        })
        .unwrap()
    )
    .is_empty());

    for n in 0..700 {
        std::fs::write(dir.join(format!("sub/{n}")), "needle\n").unwrap();
    }
    let answer = host
        .read(Ask::Text {
            words: "needle".into(),
        })
        .unwrap();
    assert!(answer.notes[0].contains("first 500"), "{:?}", answer.notes);
    assert_eq!(hits(answer).len(), 500);
}

#[test]
fn a_name_that_is_not_text_is_drawn_and_not_offered() {
    let host = host_or_return!();
    let path = host.folder().join(std::ffi::OsStr::from_bytes(b"a\xff"));
    // APFS refuses such a name; a Linux host has them.
    let made = std::fs::write(&path, "x").is_ok();
    let Found::Folder { entries } = host.read(folder("")).unwrap().found else {
        panic!("not a folder")
    };
    match made {
        true => assert!(!entries[0].opens && entries[0].name == "a\u{fffd}"),
        false => eprintln!("not tried: this disk takes no such name"),
    }
}
