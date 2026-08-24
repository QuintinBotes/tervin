//! What the remote install text actually does, run by a real `sh` and then read
//! by a real shell.
//!
//! The unit tests in `src/remote.rs` are claims about a string. Every claim that
//! matters here is about a filesystem and a shell startup — "writes only its own
//! files", "backs the file up first", "removes exactly the fence", "loads only
//! when the marker arrived" — and none of those can be checked by reading the
//! text. So each test below sends the generated script to `/bin/sh` on standard
//! input, exactly the way a later slice will send it to `ssh -T <host> /bin/sh`,
//! against a `HOME` of its own; and then starts the shell it was installed for,
//! in a real PTY, with `TERM_PROGRAM` set to another terminal — which is what the
//! far side of an `ssh` hop looks like.
//!
//! ## What has actually run
//!
//! zsh, bash, fish and nushell have been observed here. PowerShell has not: no
//! machine that has run this suite has had `pwsh` installed, so the plan for it is
//! generated and never executed, exactly as `tests/real_shells.rs` records for the
//! hook itself. A host offered a PowerShell remote install is being offered
//! something nobody has watched work.
//!
//! ## Why the scratch HOME is not optional
//!
//! Every test here would otherwise append a fenced block to the contributor's own
//! `.zshrc`. `HOME` is set on the child process only — nothing in this file reads
//! or writes a path outside its own temporary directory.

use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use shell_integration::{remote, remote::RemoteEntry, InstallMechanism, Shell};
use terminal_core::{PtyConfig, PtyEvent, PtySession, ShellSignal};
use tervin_core::PaneId;

/// How long a shell gets to start, read the installed block, and run one command.
///
/// The same order of magnitude as `real_shells.rs` allows, and for the same
/// reason: nushell evaluates configuration at startup and a loaded machine is
/// slower than a quiet one. Nothing here waits for the whole of it in the ordinary
/// case — the loop stops on the signal it is waiting for.
const TIMEOUT: Duration = Duration::from_secs(45);

/// Directories searched in addition to `PATH`, for the same reason as
/// `real_shells.rs`: a test run from an IDE inherits `launchd`'s `PATH`.
const EXTRA_DIRS: &[&str] = &["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];

fn find(name: &str) -> Option<PathBuf> {
    let path_dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    path_dirs
        .into_iter()
        .chain(EXTRA_DIRS.iter().map(PathBuf::from))
        .map(|dir| dir.join(name))
        .find(|candidate| candidate.is_file())
}

/// A home directory of this test's own, removed when the test ends.
struct Home(PathBuf);

/// Handed out once per scratch home, so that no two of them can be the same.
static SCRATCH: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

impl Home {
    fn new(tag: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "tervin-remote-{tag}-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("system clock is before the unix epoch")
                .as_nanos(),
            // The counter, for the reason `injection.rs`'s `uuid_like` records at
            // length: the wall clock steps in microseconds and two test threads fit
            // inside one of them, so a name made of pid and clock is not unique. The
            // tag narrows it and does not close it — `furnished("bash-bare")` and the
            // `furnished("{binary}-bare")` in `remote_pane` are the same tag whenever
            // that binary is bash, and those two tests run at the same time.
            SCRATCH.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).expect("could not create a scratch home");
        Self(dir)
    }

    fn path(&self) -> &Path {
        &self.0
    }

    fn join(&self, rel: &str) -> PathBuf {
        self.0.join(rel)
    }

    /// Write a file the "user" owns, creating its parent.
    fn seed(&self, rel: &str, contents: &str) -> PathBuf {
        let path = self.join(rel);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("could not create a scratch directory");
        }
        std::fs::write(&path, contents).expect("could not seed a scratch file");
        path
    }

    /// Every file under this home, by relative path, with its bytes.
    ///
    /// The whole tree rather than the files a test expects to change: "nothing
    /// else was touched" is the claim, and a check that only looks where it
    /// expects trouble cannot make it.
    fn tree(&self) -> BTreeMap<String, Vec<u8>> {
        fn walk(dir: &Path, base: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
            let Ok(entries) = std::fs::read_dir(dir) else {
                return;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    walk(&path, base, out);
                } else if let Ok(bytes) = std::fs::read(&path) {
                    let rel = path
                        .strip_prefix(base)
                        .unwrap_or(&path)
                        .display()
                        .to_string();
                    out.insert(rel, bytes);
                }
            }
        }
        let mut out = BTreeMap::new();
        walk(&self.0, &self.0, &mut out);
        out
    }

    /// The environment every child in this test runs with.
    ///
    /// Both XDG variables are pinned rather than left to the machine, and not for
    /// tidiness: fish reads its configuration from `XDG_CONFIG_HOME` and nushell
    /// autoloads from `XDG_DATA_HOME`, so a contributor who sets either would have
    /// this suite write into their own configuration while `HOME` said otherwise.
    fn env(&self) -> Vec<(String, String)> {
        vec![
            ("HOME".to_string(), self.0.display().to_string()),
            (
                "XDG_CONFIG_HOME".to_string(),
                self.join(".config").display().to_string(),
            ),
            (
                "XDG_DATA_HOME".to_string(),
                self.join(".local/share").display().to_string(),
            ),
        ]
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).ok();
    }
}

/// What running one of the generated scripts produced.
struct Ran {
    status: i32,
    stdout: String,
    stderr: String,
}

/// Run a generated script the way it is meant to be delivered.
///
/// On standard input to `sh`, not as a file and not pasted into an interactive
/// shell: `ssh -T <host> /bin/sh` is the delivery this text is written for, and a
/// here-document read from the same stream as the script is the part of that most
/// likely to be got wrong. Running it any other way here would be testing a
/// different thing from the one that ships.
fn run(script: &str, home: &Home) -> Ran {
    let sh = find("sh").expect("a machine with no /bin/sh cannot run this suite");
    let mut child = Command::new(sh)
        .arg("-s")
        .envs(home.env())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("could not start sh");
    child
        .stdin
        .as_mut()
        .expect("sh has a stdin")
        .write_all(script.as_bytes())
        .expect("could not send the script");
    let out = child.wait_with_output().expect("sh did not finish");
    Ran {
        status: out.status.code().unwrap_or(-1),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
    }
}

impl Ran {
    fn ok(&self, what: &str) -> &Self {
        assert_eq!(
            self.status, 0,
            "{what} failed ({}):\n{}\n{}",
            self.status, self.stdout, self.stderr
        );
        self
    }
}

/// The paths a tree gained or changed, and the paths it lost.
fn changed(
    before: &BTreeMap<String, Vec<u8>>,
    after: &BTreeMap<String, Vec<u8>>,
) -> (Vec<String>, Vec<String>) {
    let touched = after
        .iter()
        .filter(|(path, bytes)| before.get(*path) != Some(bytes))
        .map(|(path, _)| path.clone())
        .collect();
    let gone = before
        .keys()
        .filter(|path| !after.contains_key(*path))
        .cloned()
        .collect();
    (touched, gone)
}

/// A home with the ordinary furniture of a user's account, none of it Tervin's.
fn furnished(tag: &str) -> Home {
    let home = Home::new(tag);
    home.seed(".ssh/config", "Host prod\n  HostName prod.example\n");
    home.seed("notes.txt", "not a shell file\n");
    home
}

#[test]
fn an_install_writes_tervins_own_hook_and_one_fenced_block_and_nothing_else() {
    // The standing constraint, checked against a filesystem rather than against
    // the text: a remote install may add Tervin's own file and one fenced region
    // in the shell's own startup file. Anything else it wrote would be a change to
    // a machine the user let Tervin visit, not one they agreed to.
    let home = furnished("scope");
    let original = "export EDITOR=vi\nalias ll='ls -l'\n";
    home.seed(".zshrc", original);

    let before = home.tree();
    let plan = remote::plan(Shell::Zsh, RemoteEntry::Login);
    run(&plan.install_script(), &home).ok("the zsh install");
    let after = home.tree();

    let (touched, gone) = changed(&before, &after);
    assert_eq!(
        touched,
        vec![
            ".local/share/tervin/tervin.zsh".to_string(),
            ".zshrc".to_string(),
            ".zshrc.tervin-backup".to_string(),
        ],
        "the install touched something it did not name"
    );
    assert!(gone.is_empty(), "the install removed {gone:?}");

    let rc = String::from_utf8_lossy(&after[".zshrc"]).into_owned();
    assert!(
        rc.starts_with(original),
        "the user's own lines did not survive:\n{rc}"
    );
    assert_eq!(
        rc.matches("# >>> tervin shell integration >>>").count(),
        1,
        "more than one fenced block:\n{rc}"
    );
    assert_eq!(
        after[".local/share/tervin/tervin.zsh"],
        Shell::Zsh.script().as_bytes(),
        "the hook that landed is not the hook Tervin ships"
    );
}

#[test]
fn an_install_copies_the_startup_file_before_it_appends_to_it() {
    // The copy is what makes this recoverable without Tervin, from a host Tervin
    // may never reach again. It has to be taken *before* the append and it has to
    // be the file as it was — a backup containing the fence is not a backup.
    let home = furnished("backup");
    let original = "export EDITOR=vi\n";
    home.seed(".zshrc", original);

    run(
        &remote::plan(Shell::Zsh, RemoteEntry::Login).install_script(),
        &home,
    )
    .ok("the zsh install");

    let backup = std::fs::read_to_string(home.join(".zshrc.tervin-backup"))
        .expect("the startup file was appended to without a copy being taken");
    assert_eq!(backup, original);
    assert!(!backup.contains("# >>> tervin shell integration >>>"));
}

#[test]
fn a_second_install_changes_nothing_and_says_so() {
    // Offering the install again on a host that already has it is the ordinary
    // case, not an error: the answer is remembered per host, and a user who
    // re-runs it must not end up with the hook loaded twice.
    let home = furnished("twice");
    home.seed(".zshrc", "export EDITOR=vi\n");
    let plan = remote::plan(Shell::Zsh, RemoteEntry::Login);

    run(&plan.install_script(), &home).ok("the first install");
    let after_first = home.tree();
    let second = run(&plan.install_script(), &home);
    second.ok("the second install");

    assert_eq!(
        home.tree(),
        after_first,
        "the second install changed a file"
    );
    assert!(
        second.stdout.contains("already loads the hook"),
        "the second install did not say why it did nothing: {}",
        second.stdout
    );
}

#[test]
fn an_uninstall_returns_the_startup_file_to_the_bytes_it_had() {
    // "Removes exactly the fence" is a claim about bytes. A blank line left
    // behind, or a `sed` that ate one line too many, is the difference between an
    // uninstall and an edit to a file Tervin does not own.
    let home = furnished("uninstall");
    let original = "export EDITOR=vi\n\n# my own comment\nalias ll='ls -l'\n";
    home.seed(".zshrc", original);
    let before = home.tree();

    let plan = remote::plan(Shell::Zsh, RemoteEntry::Login);
    run(&plan.install_script(), &home).ok("the install");
    run(&plan.uninstall_script(), &home).ok("the uninstall");
    let after = home.tree();

    assert_eq!(
        std::fs::read_to_string(home.join(".zshrc")).expect("the startup file still exists"),
        original,
        "the startup file did not come back as it was"
    );
    assert!(
        !home.join(".local/share/tervin/tervin.zsh").exists(),
        "the hook was left on the host"
    );
    assert!(
        !home.join(".local/share/tervin").exists(),
        "Tervin's own directory was left on the host"
    );

    // Everything else — including the copy, which is the user's to delete.
    let (touched, gone) = changed(&before, &after);
    assert_eq!(touched, vec![".zshrc.tervin-backup".to_string()]);
    assert!(gone.is_empty(), "the uninstall removed {gone:?}");
}

#[test]
fn an_uninstall_leaves_a_startup_file_that_was_never_installed_into_alone() {
    let home = furnished("absent");
    let original = "export EDITOR=vi\n";
    home.seed(".zshrc", original);
    let before = home.tree();

    let ran = run(
        &remote::plan(Shell::Zsh, RemoteEntry::Login).uninstall_script(),
        &home,
    );
    ran.ok("the uninstall");

    assert_eq!(
        home.tree(),
        before,
        "an uninstall changed a file it did not add"
    );
    assert!(
        ran.stdout.contains("was left alone"),
        "the uninstall did not say what it found: {}",
        ran.stdout
    );
}

#[test]
fn an_install_that_finds_no_login_file_creates_only_the_one_bash_reads_first() {
    // `.profile` is the trap. An `ssh` login shell reads the first of the three
    // that exists and stops, so writing `.bash_profile` onto a host whose login
    // environment lives in `.profile` would hide it — the user's PATH would change
    // and nothing would say why.
    let with_profile = furnished("bash-profile");
    let profile = "export PATH=$HOME/bin:$PATH\n";
    with_profile.seed(".profile", profile);
    run(
        &remote::plan(Shell::Bash, RemoteEntry::Login).install_script(),
        &with_profile,
    )
    .ok("the bash install");
    assert!(
        !with_profile.join(".bash_profile").exists(),
        "a file that hides the host's own login file was created"
    );
    let rc = std::fs::read_to_string(with_profile.join(".profile")).expect("still there");
    assert!(rc.starts_with(profile) && rc.contains("# >>> tervin shell integration >>>"));

    // With nothing to hide, there is nothing to be careful of.
    let bare = furnished("bash-bare");
    run(
        &remote::plan(Shell::Bash, RemoteEntry::Login).install_script(),
        &bare,
    )
    .ok("the bash install");
    assert!(bare.join(".bash_profile").exists());
    assert!(!bare.join(".profile").exists());
}

#[test]
fn a_startup_file_with_no_final_newline_keeps_its_last_line() {
    // `cat >>` would otherwise join the user's last line to Tervin's first, and
    // the joined line is `alias ll='ls -l'# >>> tervin shell integration >>>` —
    // which is not a fence, so the uninstall could not find it either.
    let home = furnished("no-newline");
    home.seed(".zshrc", "alias ll='ls -l'");

    run(
        &remote::plan(Shell::Zsh, RemoteEntry::Login).install_script(),
        &home,
    )
    .ok("the install");

    let rc = std::fs::read_to_string(home.join(".zshrc")).expect("still there");
    assert!(
        rc.lines().any(|l| l == "alias ll='ls -l'"),
        "the user's last line was swallowed:\n{rc}"
    );
    assert!(rc
        .lines()
        .any(|l| l == "# >>> tervin shell integration >>>"));
}

#[test]
fn a_nushell_install_opens_no_file_the_user_owns() {
    // The one shell where the remote install is *narrower* than the local bargain:
    // nushell reads its vendor autoload directory by itself, so there is no line
    // in a file of the user's and nothing to back up. Asserted because a later
    // edit that gave nushell a source line would be both a regression here and a
    // startup error there — nushell resolves `source` while parsing.
    if find("nu").is_none() {
        eprintln!("skipping: nushell is not installed");
        return;
    }
    let home = furnished("nu");
    home.seed(".config/nushell/config.nu", "# mine\n");
    let before = home.tree();

    let plan = remote::plan(Shell::Nushell, RemoteEntry::Login);
    assert_eq!(plan.mechanism(), InstallMechanism::VendorAutoload);
    run(&plan.install_script(), &home).ok("the nushell install");

    let (touched, gone) = changed(&before, &home.tree());
    assert_eq!(touched.len(), 1, "the install wrote {touched:?}");
    assert!(
        touched[0].ends_with("vendor/autoload/tervin.nu"),
        "the install wrote {touched:?}"
    );
    assert!(gone.is_empty());

    run(&plan.uninstall_script(), &home).ok("the nushell uninstall");
    assert_eq!(home.tree(), before, "the uninstall left something behind");
}

/// What a shell said while it started and ran one command.
struct Observed {
    signals: Vec<ShellSignal>,
    text: String,
}

impl Observed {
    /// The marks a Block is built from. Deliberately not every signal: nushell
    /// draws OSC 133 itself, and a title or a hyperlink says nothing about whether
    /// Tervin's hook loaded.
    fn block_marks(&self) -> Vec<&ShellSignal> {
        self.signals
            .iter()
            .filter(|s| {
                matches!(
                    s,
                    ShellSignal::PromptStart
                        | ShellSignal::PromptEnd
                        | ShellSignal::CommandExecuted
                        | ShellSignal::CommandFinished { .. }
                        | ShellSignal::Meta { .. }
                )
            })
            .collect()
    }

    fn reported_commands(&self) -> Vec<String> {
        self.signals
            .iter()
            .filter_map(|s| match s {
                ShellSignal::Meta { meta } => meta.command.clone(),
                _ => None,
            })
            .collect()
    }
}

/// What a command in these tests prints once it has run, so the driver below knows
/// the shell got that far rather than guessing from a timeout.
const DONE: &str = "tervin-remote-done";

/// The same command, written so that its echo is not its output.
///
/// `observe` stops as soon as the text it is waiting for appears, and the pty echoes
/// what is typed: an unquoted `echo tervin-remote-done` matches on its own echo, before
/// the shell has had a chance to report anything. The quotes split the two — the echo
/// reads `tervin-remote-"done"` and only the command's output is `tervin-remote-done` —
/// so a run that stops on `DONE` has stopped on the command having *run*.
///
/// **Every command typed in this file is written this way now**, `remote_pane`'s
/// included. It used to type the unquoted form and survive on coalescing: the echo and
/// the hook's report landing in one read. That is a race and it was lost.
/// `a_remote_fish_reports_blocks_only_when_the_ssh_marker_arrived` failed with fish's
/// own `133;C` in the captured output — the line had been submitted and was running —
/// because fish redraws the line it is highlighting, so its echo arrives in a read of
/// its own and the loop stopped one read before the report. Two assertions were resting
/// on the same mistake: "the shell never ran the command, so nothing was observed" was
/// satisfied by the echo of a command that had not run.
const SPLIT_DONE: &str = "echo tervin-remote-\"done\"\r";

/// What the install script prints when it has finished writing.
const INSTALLED: &str = "tervin: hook at";

/// Answer the terminal queries a shell will not draw a prompt without.
///
/// Terminal behaviour rather than shell-integration behaviour — xterm.js answers both
/// of these in the product — and the same two queries `real_shells.rs` answers, for the
/// same reasons it gives. The two copies have to stay in step: this file had only the
/// first of them, and the half that was missing is what the paragraph below is about.
///
/// `ESC[6n` is nushell's line editor asking where the cursor is. `ESC[c` is fish asking
/// what the terminal is, and fish waits **ten seconds** for an answer before printing a
/// warning and going on without it. Ten seconds of silence is not merely slow here: it
/// is indistinguishable, to the `settled` heuristic in `observe`, from a shell that has
/// drawn its prompt and finished — so the command was typed 1.2 seconds into the wait,
/// into a fish whose line editor had not started, and whether it survived the
/// `tcsetattr` that starts it was a race. The remote-fish test below lost that race
/// intermittently and then sat out the whole 45s deadline waiting for the output of a
/// command that was never submitted. Answering the query took that test from 23.2s to
/// 3.0s, which is the two ten-second waits — one per shell `remote_pane` starts.
///
/// The reply is a plain VT100 with an advanced video option, which is the least this can
/// claim to be: every feature a shell turns on from a richer answer is a feature nothing
/// here is emulating.
fn answer_queries(session: &PtySession, bytes: &[u8]) {
    for _ in 0..bytes.windows(4).filter(|w| *w == b"\x1b[6n").count() {
        session.write(b"\x1b[1;1R").expect("could not answer a DSR");
    }
    // `ESC[c` and `ESC[0c` are the same request written two ways, and fish sends the
    // second.
    let da = bytes.windows(3).filter(|w| *w == b"\x1b[c").count()
        + bytes.windows(4).filter(|w| *w == b"\x1b[0c").count();
    for _ in 0..da {
        session
            .write(b"\x1b[?1;2c")
            .expect("could not answer a device attributes request");
    }
}

/// Start a shell as the far side of an `ssh` hop and watch what it reports.
///
/// `TERM_PROGRAM` is set to another terminal on purpose. A remote shell inherits
/// whatever `sshd` builds for it, never the client's value, so a test that left
/// Tervin's own `TERM_PROGRAM` in place would be watching the local mechanism work
/// and learning nothing about the remote one.
///
/// `input` is written to the pty exactly as given, terminator included, so a test
/// about what Tervin types into a pane can type the bytes Tervin types. `until` is
/// the text that says the shell has finished with it.
fn observe(
    program: &Path,
    args: &[&str],
    home: &Home,
    marker: bool,
    input: &str,
    until: &str,
) -> Observed {
    // The harness's one rule, checked rather than left to a doc comment: the pty echoes
    // what is typed, so a sentinel that appears in the input is satisfied by the echo and
    // the run stops before the shell has done anything. That failure is a race — it
    // depends on whether the echo and the report land in one read — so it shows up as an
    // intermittent red rather than as a wrong test, which is what it cost the last time.
    // See `SPLIT_DONE` for how a command is written so this holds.
    assert!(
        !input.contains(until),
        "the input contains {until:?}, so its echo would end the run before the shell ran it"
    );

    let mut config = PtyConfig::command(
        PaneId::new(),
        program.display().to_string(),
        args.iter().map(|s| s.to_string()).collect(),
        Some(home.path().display().to_string()),
    );
    config.cols = 100;
    config.rows = 30;
    config.env = home.env();
    config
        .env
        .push(("TERM_PROGRAM".to_string(), "Apple_Terminal".to_string()));
    if marker {
        config.env.push((
            tervin_core::SSH_INTEGRATION_MARKER.to_string(),
            "1".to_string(),
        ));
    }

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let sink = Arc::new(move |event: PtyEvent| {
        let _ = tx.send(event);
    });
    let session = PtySession::spawn(config, sink).expect("could not open a pty");

    let mut observed = Observed {
        signals: Vec::new(),
        text: String::new(),
    };
    let deadline = Instant::now() + TIMEOUT;
    let mut typed = false;
    let mut last_output = Instant::now();
    // Long enough that a shell which is merely slow to draw its prompt is not
    // mistaken for one that has finished starting, short enough that the negative
    // case does not sit for the whole timeout. Measured startup here is under a
    // second for every shell but nushell.
    let settled = Duration::from_millis(1200);

    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(200)) {
            // A pane's line discipline changing carries no bytes and no signals,
            // which is all this file reads. `terminal-core`'s `secure_input.rs`
            // asserts it against real programs.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                last_output = Instant::now();
                observed
                    .text
                    .push_str(&String::from_utf8_lossy(&chunk.bytes));
                observed
                    .signals
                    .extend(chunk.signals.iter().map(|s| s.signal.clone()));

                answer_queries(&session, &chunk.bytes);

                if typed && observed.text.contains(until) {
                    break;
                }
            }
            Ok(PtyEvent::Exited { .. }) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }

        // Type once the shell has gone quiet, rather than once it has reported a
        // prompt: the whole question in the negative case is whether it reports
        // anything at all, and waiting for a mark that must not arrive would hang.
        if !typed && last_output.elapsed() > settled && !observed.text.is_empty() {
            typed = true;
            session
                .write(input.as_bytes())
                .expect("could not write the command");
        }
    }

    let _ = session.kill();
    observed
}

/// What a shell draws by itself, which decides what "the hook did not load" can
/// be asserted to look like.
enum OwnMarks {
    /// Nothing. Every boundary comes from Tervin's hook, so silence is the claim.
    None,
    /// OSC 133, whatever terminal it is in — so its prompt marks say nothing about
    /// Tervin and only OSC 7373 does. Observed here for nushell 0.114.1, which
    /// documents it, and for fish 4.8.1, which `Shell::marks_emitted_by_the_shell`
    /// still says emits nothing.
    Osc133,
}

/// Install for `shell` on a scratch host, then start it twice: once with the
/// marker `ssh` would have sent, once without.
///
/// Returns what the marked run reported, so each test can make its own claim about
/// it. The unmarked half is asserted here because it is the same claim every time,
/// and it is the half that is easy to leave out: a hook that loaded whenever it was
/// installed would report the user's commands to whatever terminal they reached
/// that host from next — a disclosure they did not agree to and could not see.
///
/// `command` has to be written so that its echo does not contain [`DONE`]; see
/// [`SPLIT_DONE`] for what went wrong when it was not.
fn remote_pane(
    shell: Shell,
    binary: &str,
    args: &[&str],
    command: &str,
    own: OwnMarks,
) -> Option<Observed> {
    let program = match find(binary) {
        Some(program) => program,
        None => {
            eprintln!("skipping: {binary} is not installed");
            return None;
        }
    };

    let bare = furnished(&format!("{binary}-bare"));
    run(
        &remote::plan(shell, RemoteEntry::Login).install_script(),
        &bare,
    )
    .ok("the install");
    let inert = observe(&program, args, &bare, false, &format!("{command}\r"), DONE);
    // Without this the negative case passes on a shell that never started.
    assert!(
        inert.text.contains(DONE),
        "{binary} never ran the command, so nothing was observed. Output was:\n{}",
        inert.text
    );
    assert!(
        inert.reported_commands().is_empty(),
        "{binary} reported a command to a terminal that is not Tervin: {:?}",
        inert.reported_commands()
    );
    if let OwnMarks::None = own {
        assert!(
            inert.block_marks().is_empty(),
            "{binary} drew prompt marks for a terminal that is not Tervin: {:?}",
            inert.block_marks()
        );
    }

    let marked = furnished(&format!("{binary}-marked"));
    run(
        &remote::plan(shell, RemoteEntry::Login).install_script(),
        &marked,
    )
    .ok("the install");
    Some(observe(
        &program,
        args,
        &marked,
        true,
        &format!("{command}\r"),
        DONE,
    ))
}

/// Install by typing, at a real prompt, and compare against installing by pipe.
///
/// The pipe is the reference implementation: `tests` above have already shown what
/// the script does to a filesystem when `sh` reads it on standard input. This runs
/// the same plan through the route the product actually uses — the exact bytes
/// `RemoteIntegration` hands to `pty_write`, typed into a shell that is sitting at
/// its prompt — and asserts the two filesystems agree.
///
/// Files the interactive shell writes for itself are allowed to differ, and there
/// is no way around that: a real zsh keeps history and a real fish keeps its own,
/// and `sh` reading a script keeps neither. Nothing Tervin wrote may differ, which
/// is the claim being made.
fn installs_the_same_by_typing_as_by_piping(shell: Shell, binary: &str, args: &[&str]) {
    let Some(program) = find(binary) else {
        eprintln!("skipping: {binary} is not installed");
        return;
    };
    let plan = remote::plan(shell, RemoteEntry::Login);
    let rc = "export EDITOR=vi\n";

    let piped = furnished(&format!("{binary}-piped"));
    piped.seed(".zshrc", rc);
    piped.seed(".config/fish/config.fish", "# mine\n");
    run(&plan.install_script(), &piped).ok("the piped install");

    let typed = furnished(&format!("{binary}-typed"));
    typed.seed(".zshrc", rc);
    typed.seed(".config/fish/config.fish", "# mine\n");
    // No marker: what is under test is the delivery, and a hook that loaded in the
    // shell doing the typing would be a second thing happening in the same output.
    let observed = observe(
        &program,
        args,
        &typed,
        false,
        &plan.install_command(),
        INSTALLED,
    );
    assert!(
        observed.text.contains(INSTALLED),
        "the line typed at a {binary} prompt never reported an install. Output was:\n{}",
        observed.text
    );

    let expected = piped.tree();
    let actual = typed.tree();
    for (path, bytes) in &expected {
        assert_eq!(
            actual.get(path),
            Some(bytes),
            "typing the line at a {binary} prompt produced a different {path}"
        );
    }
    for path in actual.keys() {
        assert!(
            expected.contains_key(path) || !path.contains("tervin"),
            "typing the line at a {binary} prompt wrote {path}, which piping the script does not"
        );
    }
}

#[test]
fn the_line_tervin_types_into_a_pane_installs_what_the_script_installs() {
    installs_the_same_by_typing_as_by_piping(Shell::Zsh, "zsh", &["-i", "-l"]);
}

#[test]
fn the_line_installs_from_a_fish_prompt_where_a_here_document_cannot() {
    // fish is the reason the line is one line and the script travels encoded. It
    // has no here-documents at all, so the obvious delivery — `sh <<'EOF'` and the
    // script after it — is a parse error at its first line, and what happens to the
    // remaining lines is the whole question. `a_here_document_at_a_fish_prompt_...`
    // below is the observation; this is the route that works.
    installs_the_same_by_typing_as_by_piping(Shell::Fish, "fish", &["-i", "-l"]);
}

#[test]
fn the_line_installs_from_a_nushell_prompt_which_is_not_a_posix_shell_at_all() {
    // The other half of why the line is shaped the way it is. nushell parses its own
    // language, not `sh`'s — but `printf %s '…' | base64 -d | sh` is three external
    // commands and two pipes, which is a sentence both languages happen to share.
    installs_the_same_by_typing_as_by_piping(Shell::Nushell, "nu", &[]);
}

#[test]
fn a_here_document_typed_at_a_fish_prompt_leaves_the_script_stuck_on_the_command_line() {
    // Written against the delivery Tervin does *not* use, because the reason it does
    // not is an observation rather than an opinion — and the first version of that
    // reasoning, written from reading, was wrong about what fish does.
    //
    // What fish 4.8.1 actually does at an interactive prompt: `sh <<'EOF'` is a
    // redirection error, the rejected text stays in the line editor, and every line
    // typed after it is appended to that same line. So the three lines below arrive
    // on screen as one, nothing runs, and a real script would leave the pane holding
    // four kilobytes of hook for the user to clear by hand.
    //
    // The body is fish's own syntax: `(echo ...)` is command substitution in fish and
    // a syntax error in `sh`, so the marker could only appear if fish had run it.
    let Some(fish) = find("fish") else {
        eprintln!("skipping: fish is not installed");
        return;
    };
    let home = furnished("fish-heredoc");
    let observed = observe(
        &fish,
        &["-i", "-l"],
        &home,
        false,
        "sh <<'TERVIN_EOF'\recho tervin-body-(echo ran-in-fish)\rTERVIN_EOF\r",
        // Nothing is expected to finish, so the driver waits out its settle window
        // rather than stopping on a marker.
        "tervin-nothing-runs-here",
    );

    assert!(
        observed.text.contains("sh <<'TERVIN_EOF'echo tervin-body-"),
        "fish did not join the rejected lines, so the reason `carried` gives in \
         src/remote.rs for sending one encoded line no longer matches this fish. \
         Update it to whatever this shows. Output was:\n{}",
        observed.text
    );
    assert!(
        !observed.text.contains("tervin-body-ran-in-fish"),
        "fish executed part of a here-document body. Output was:\n{}",
        observed.text
    );
}

#[test]
fn a_remote_zsh_reports_blocks_only_when_the_ssh_marker_arrived() {
    // The headline claim of the slice, and the one nothing else can make:
    // `TERM_PROGRAM` is `Apple_Terminal` in both halves, which is what a shell on
    // the far side of an `ssh` hop actually sees. The only difference between them
    // is the single variable `session_manager::resolve` tells `ssh` to send.
    let Some(observed) = remote_pane(
        Shell::Zsh,
        "zsh",
        &["-i", "-l"],
        "echo tervin-remote-\"done\"",
        OwnMarks::None,
    ) else {
        return;
    };
    assert!(
        observed
            .reported_commands()
            .contains(&"echo tervin-remote-\"done\"".to_string()),
        "zsh never reported the submitted command. Output was:\n{}",
        observed.text
    );
}

#[test]
fn a_remote_bash_loads_the_hook_only_when_the_ssh_marker_arrived() {
    // Named for loading rather than for reporting, because on this machine it does
    // the first and gets the second wrong — and the reason has nothing to do with
    // this module.
    //
    // A login bash on macOS reads `/etc/profile`, which sources `/etc/bashrc`,
    // which sets `PROMPT_COMMAND=update_terminal_cwd`. `tervin.bash` chains onto
    // that rather than replacing it, so its DEBUG trap fires for
    // `update_terminal_cwd` after `__tervin_precmd` has already cleared its own
    // guard: the phantom is reported as the submitted command, `__tervin_executing`
    // is set, and the line the user actually types is skipped. Observed here as
    // `7373;cmd=dXBkYXRlX3Rlcm1pbmFsX2N3ZA==` followed by no report at all for
    // `echo tervin-remote-done`.
    //
    // That is a defect in the hook, not in the install — it reaches local bash
    // panes too, which are launched as `$SHELL -l` — and fixing it is a different
    // change from this one. What this test can honestly claim is the thing the
    // remote install is responsible for: the hook loaded, and only because the
    // marker arrived.
    let Some(observed) = remote_pane(
        Shell::Bash,
        "bash",
        &["-i", "-l"],
        "echo tervin-remote-\"done\"",
        OwnMarks::None,
    ) else {
        return;
    };
    assert!(
        !observed.reported_commands().is_empty(),
        "bash sent no OSC 7373 at all, so the hook never loaded. Output was:\n{}",
        observed.text
    );
}

#[test]
fn a_container_install_lands_in_the_file_the_container_shell_reads_and_a_login_one_does_not() {
    // `docker exec -it api bash` starts an interactive bash that is **not** a login
    // shell: it reads `$HOME/.bashrc` and none of `.bash_profile`, `.bash_login` or
    // `.profile`. The install used to render the login files for every destination,
    // so accepting the offer inside a container wrote Tervin's hook and a fenced
    // block into files that container would never open — under consent, reporting
    // success, and with the prompt going on saying no Blocks for ever after.
    //
    // No container is started and none is needed: the thing that was wrong is which
    // startup file a non-login interactive bash reads, and a real `bash -i` against a
    // scratch `HOME` answers exactly that question. What a real container adds on top
    // is an image and a namespace, neither of which changes bash's startup rules.
    let Some(program) = find("bash") else {
        eprintln!("skipping: bash is not installed");
        return;
    };

    // The half that was broken, asserted first so that fixing it cannot quietly
    // become "both work".
    let login = furnished("bash-container-login-install");
    run(
        &remote::plan(Shell::Bash, RemoteEntry::Login).install_script(),
        &login,
    )
    .ok("the login install");
    let missed = observe(&program, &["-i"], &login, true, SPLIT_DONE, DONE);
    assert!(
        missed.text.contains(DONE),
        "bash never ran the command, so nothing was observed. Output was:\n{}",
        missed.text
    );
    assert!(
        missed.reported_commands().is_empty(),
        "a login-shell install unexpectedly reached a non-login bash: {:?}",
        missed.reported_commands()
    );

    let container = furnished("bash-container");
    run(
        &remote::plan(Shell::Bash, RemoteEntry::Interactive).install_script(),
        &container,
    )
    .ok("the container install");
    let loaded = observe(&program, &["-i"], &container, true, SPLIT_DONE, DONE);
    // The whole claim, and the one the offer makes on screen: the command the user
    // submitted comes back. Stronger than "the hook loaded", which is all the login
    // case can be asked for — see
    // `a_remote_bash_loads_the_hook_only_when_the_ssh_marker_arrived` for why the two
    // differ, and note that the difference is `/etc/bashrc`, which a login bash reads
    // and this one does not.
    assert!(
        loaded
            .reported_commands()
            .contains(&"echo tervin-remote-\"done\"".to_string()),
        "a container bash never reported the submitted command. Output was:\n{}",
        loaded.text
    );
}

#[test]
fn a_remote_fish_reports_blocks_only_when_the_ssh_marker_arrived() {
    let Some(observed) = remote_pane(
        Shell::Fish,
        "fish",
        &["-i", "-l"],
        "echo tervin-remote-\"done\"",
        OwnMarks::Osc133,
    ) else {
        return;
    };
    assert!(
        observed
            .reported_commands()
            .contains(&"echo tervin-remote-\"done\"".to_string()),
        "fish never reported the submitted command. Output was:\n{}",
        observed.text
    );
}

#[test]
fn a_remote_nushell_reports_the_command_only_when_the_ssh_marker_arrived() {
    // The marker line for nushell is nushell rather than `sh`, and it is the one
    // line in this module that no `sh` ever runs — so reading it proves nothing and
    // only starting `nu` does. The directory it lands in is asked of `nu` too, and
    // the first version of that question was wrong in a way no reading would have
    // caught: see `install_vendor_autoload`.
    // The split `SPLIT_DONE` uses is `sh` quoting, which nushell does not read that way;
    // joining two strings is how the same split is written here. Either way the echo
    // holds no `DONE` and only the output does.
    let Some(observed) = remote_pane(
        Shell::Nushell,
        "nu",
        &[],
        "print (\"tervin-remote-\" + \"done\")",
        OwnMarks::Osc133,
    ) else {
        return;
    };
    assert!(
        observed
            .reported_commands()
            .contains(&"print (\"tervin-remote-\" + \"done\")".to_string()),
        "nushell never reported the submitted command. Output was:\n{}",
        observed.text
    );
}
