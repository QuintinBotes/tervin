//! Watching a file the panel has open, against real files, real writers and real git.
//!
//! Nothing here is stubbed. Every change is a real write by a second writer to a real
//! file on disk; the unregister is a real unregister; the save is the same
//! `save_project_text` the command runs; the worktree an attribution names is one real
//! `git worktree add` that really checked something out; and the oversized and non-UTF-8
//! files are real bytes at the real cap.
//!
//! Only the clock is replaced, by calling `poll` directly rather than waiting for the
//! watcher's thread. That is deliberate rather than convenient: every claim below is
//! about what happens *between* two ticks, and a test racing a real 400 ms interval
//! against a real write would assert them only on the runs where the timing lined up.
//!
//! The claims, in the order the work makes them:
//!
//! - a file another writer changed while it is open is reported before Save is pressed,
//!   and the report says which file and how big it is now;
//! - a file that has been closed is not reported again, however much it changes;
//! - Tervin's own save is not reported as somebody else's change;
//! - a change inside a Thread's own checkout names that Thread, and the same change with
//!   the Thread stopped is worded as the weaker thing it has become;
//! - a change in a directory a Thread shares says *may have* and nothing stronger;
//! - a change nothing can be attributed to is not attributed to anything;
//! - a path outside the project cannot be watched at all;
//! - the raised cap admits a file the old one refused, still refuses the file above it
//!   without truncating, and still refuses bytes that are not UTF-8.

use std::path::{Path, PathBuf};
use std::process::Command;
use tervin_app::commands::{
    forget_file, read_project_text, save_project_text, watch_project_file, write_project_text,
};
use tervin_app::open_files::{attribute, Attribution, OpenFileState, OpenFiles, ThreadLocation};

/// The cap `commands.rs` enforces, read back out of the source rather than retyped.
///
/// A number copied into a test is a number that agrees with itself after somebody
/// changes the product, which is the one thing a test about a bound must not do.
fn max_text_file() -> u64 {
    let source =
        std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/commands.rs"))
            .expect("could not read commands.rs");
    let at = source
        .find("const MAX_TEXT_FILE: u64 = ")
        .expect("commands.rs no longer declares MAX_TEXT_FILE");
    let expression = source[at..]
        .lines()
        .next()
        .and_then(|line| line.split('=').nth(1))
        .map(|rest| rest.trim_end_matches(';').trim().to_string())
        .expect("MAX_TEXT_FILE is no longer one line");
    // `4 * 1024 * 1024`, evaluated rather than pattern-matched, so the shape of the
    // constant can change without this quietly reading the first factor as the whole.
    expression
        .split('*')
        .map(|factor| {
            factor
                .trim()
                .parse::<u64>()
                .unwrap_or_else(|e| panic!("MAX_TEXT_FILE is not a product of literals: {e}"))
        })
        .product()
}

/// A scratch project that deletes itself.
struct Project {
    dir: tempfile::TempDir,
}

impl Project {
    fn new() -> Self {
        Self {
            dir: tempfile::tempdir().expect("no temporary directory"),
        }
    }

    /// The root, canonicalised.
    ///
    /// On macOS a temporary directory is handed out under `/var`, which is a symlink to
    /// `/private/var`. The host canonicalises every path it confines, so a test comparing
    /// against the unresolved spelling compares two names for one directory.
    fn root(&self) -> PathBuf {
        self.dir
            .path()
            .canonicalize()
            .unwrap_or_else(|_| self.dir.path().to_path_buf())
    }

    fn write(&self, name: &str, content: &str) -> PathBuf {
        let path = self.root().join(name);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("could not create a directory");
        }
        std::fs::write(&path, content).expect("could not write a file");
        path
    }
}

/// Two ticks, which is what it takes for a change to be acted on: one to see the file
/// move, one to see it hold still.
fn settle(files: &OpenFiles) -> Vec<tervin_app::open_files::Change> {
    let first = files.poll();
    let second = files.poll();
    [first, second].concat()
}

/// Open a file the way the panel does: read it, then watch it against what was read.
fn open(files: &OpenFiles, path: &Path, root: &Path) -> String {
    let read = read_project_text(path.display().to_string(), root, &[]).expect("could not read");
    let outcome = watch_project_file(files, path.display().to_string(), &read.text, root, &[])
        .expect("could not watch");
    assert!(
        outcome.watching,
        "the watch was refused: {:?}",
        outcome.not_watching
    );
    assert_eq!(outcome.state, Some(OpenFileState::AsOpened));
    read.text
}

#[test]
fn a_file_another_writer_changes_is_reported_while_it_is_still_open() {
    // The whole point of the module: ten minutes of typing against a file an agent
    // rewrote in the first thirty seconds used to end in a refusal at Save.
    let project = Project::new();
    let path = project.write("src/lib.rs", "pub fn one() {}\n");
    let files = OpenFiles::new();
    open(&files, &path, &project.root());

    assert!(
        files.poll().is_empty(),
        "nothing has changed, so nothing is said"
    );

    // A second writer — an agent, a `sed -i`, another editor. Same length is deliberate:
    // a cheaper check would have waved this one straight through.
    std::fs::write(&path, "pub fn two() {}\n").expect("could not write");

    let changes = settle(&files);
    assert_eq!(
        changes.len(),
        1,
        "one file moved, so one report: {changes:?}"
    );
    assert_eq!(changes[0].state, OpenFileState::Differs);
    assert_eq!(changes[0].path, path);
    assert_eq!(changes[0].bytes, Some(16));
}

#[test]
fn a_file_the_panel_has_closed_is_never_reported_again() {
    // Registration is explicit at both ends so the watch set is exactly what is on
    // screen. A set that kept a file after the panel closed it would be a leak that
    // reported changes to something nobody is looking at.
    let project = Project::new();
    let root = project.root();
    let path = project.write("notes.md", "# Notes\n");
    let files = OpenFiles::new();
    open(&files, &path, &root);

    let closed = forget_file(&files, &path.display().to_string());
    assert!(
        closed,
        "the close should report that something was watching"
    );
    assert_eq!(files.len(), 0);

    std::fs::write(&path, "# Notes, rewritten entirely\n").expect("could not write");
    assert!(
        settle(&files).is_empty(),
        "a closed file is not watched, whatever happens to it"
    );

    let again = forget_file(&files, &path.display().to_string());
    assert!(
        !again,
        "closing twice is not an error, and says so honestly"
    );
}

/// The same file open in two windows is two copies on screen (#1029), so one window letting go of
/// it, or saving it, says nothing for the other.
#[test]
fn a_file_closed_or_saved_in_one_window_is_still_watched_in_the_other() {
    let project = Project::new();
    let root = project.root();
    let path = project.write("src/lib.rs", "one\n");
    let name = path.display().to_string();
    let (first, second) = (OpenFiles::new(), OpenFiles::new());
    open(&first, &path, &root);
    open(&second, &path, &root);

    save_project_text(&first, name.clone(), "one\n", "two\n", &root, &[]).expect("a save");
    assert!(settle(&first).is_empty(), "its own save");
    assert_eq!(settle(&second).len(), 1, "somebody else's, for this window");

    assert!(forget_file(&first, &name));
    // Back to what the second one opened, which is news to it alone.
    std::fs::write(&path, "one\n").expect("could not write");
    assert!(settle(&first).is_empty());
    assert_eq!(settle(&second).len(), 1);
}

#[test]
fn of_two_windows_saving_over_the_same_version_at_once_one_is_refused() {
    let project = Project::new();
    let root = project.root();
    let path = project.write("src/lib.rs", "0\n");
    let name = path.display().to_string();
    // Many rounds, because without the lock most of them happen to come out right.
    for round in 0..50 {
        let was = std::fs::read_to_string(&path).expect("could not read");
        let start = std::sync::Barrier::new(2);
        let saved = std::thread::scope(|scope| {
            let save = |text: String| {
                let (name, was, root, start) = (name.clone(), &was, &root, &start);
                scope.spawn(move || {
                    start.wait();
                    save_project_text(&OpenFiles::new(), name, was, &text, root, &[]).is_ok()
                })
            };
            let both = [
                save(format!("first {round}\n")),
                save(format!("second {round}\n")),
            ];
            both.map(|one| one.join().expect("a save"))
        });
        assert_eq!(saved.iter().filter(|ok| **ok).count(), 1, "round {round}");
    }
}

#[test]
fn tervins_own_save_is_not_reported_as_somebody_elses_change() {
    // A warning that fires on your own save is a warning people learn to ignore, which
    // costs the ones that matter.
    let project = Project::new();
    let root = project.root();
    let path = project.write("src/main.rs", "fn main() {}\n");
    let files = OpenFiles::new();
    let opened = open(&files, &path, &root);

    let written = save_project_text(
        &files,
        path.display().to_string(),
        &opened,
        "fn main() { println!(\"edited\"); }\n",
        &root,
        &[],
    )
    .expect("the save was refused");
    assert_eq!(written.path, path.display().to_string());

    assert!(
        settle(&files).is_empty(),
        "the panel wrote this file itself; there is nothing to warn it about"
    );

    // And the baseline moved with it: the *next* outside change is still caught.
    std::fs::write(&path, "fn main() { /* somebody else */ }\n").expect("could not write");
    assert_eq!(
        settle(&files).first().map(|c| c.state),
        Some(OpenFileState::Differs)
    );
}

#[test]
fn a_path_outside_the_project_cannot_be_watched() {
    // The same confinement as the read and the write, and deliberately not a fourth rule
    // of its own: a path that could be watched but not read would be a boundary nobody
    // could reason about.
    let project = Project::new();
    let elsewhere = Project::new();
    let outside = elsewhere.write("secrets.txt", "not yours\n");

    let refusal = watch_project_file(
        &OpenFiles::new(),
        outside.display().to_string(),
        "not yours\n",
        &project.root(),
        &[],
    )
    .expect_err("a path outside the project was watched");

    assert_eq!(refusal.code, "outside_project");
    assert!(refusal.message.contains("outside the open project"));
}

// ------------------------------------------------------------------ attribution

/// A real git repository with one real worktree cut from it.
struct Repo {
    dir: tempfile::TempDir,
}

impl Repo {
    fn new() -> Self {
        let repo = Self {
            dir: tempfile::tempdir().expect("no temporary directory"),
        };
        repo.git(&["init", "--initial-branch=main"]);
        // Repository-local, so nothing the contributor owns is read or written, and a
        // machine with `commit.gpgsign` set globally does not fail on a signing key this
        // test has no business asking for.
        repo.git(&["config", "user.email", "test@tervin.local"]);
        repo.git(&["config", "user.name", "Tervin Test"]);
        repo.git(&["config", "commit.gpgsign", "false"]);
        std::fs::write(repo.path().join("lib.rs"), "fn main() {}\n").expect("could not write");
        repo.git(&["add", "."]);
        repo.git(&["commit", "-m", "first"]);
        repo
    }

    fn path(&self) -> PathBuf {
        self.dir
            .path()
            .canonicalize()
            .unwrap_or_else(|_| self.dir.path().to_path_buf())
    }

    /// A real checkout at `where`, on a new branch, of the kind `place_thread` cuts.
    fn worktree(&self, at: &Path, branch: &str) -> PathBuf {
        self.git(&[
            "worktree",
            "add",
            "-b",
            branch,
            &at.display().to_string(),
            "main",
        ]);
        at.canonicalize().unwrap_or_else(|_| at.to_path_buf())
    }

    fn git(&self, args: &[&str]) -> String {
        let out = Command::new("git")
            .current_dir(self.dir.path())
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .args(args)
            .output()
            .expect("git did not run");
        assert!(out.status.success(), "git {args:?} failed: {out:?}");
        String::from_utf8_lossy(&out.stdout).into_owned()
    }
}

#[test]
fn a_change_inside_a_threads_own_checkout_names_that_thread() {
    let repo = Repo::new();
    let holder = tempfile::tempdir().expect("no temporary directory");
    let checkout = repo.worktree(&holder.path().join("thread-a1b2c3"), "tervin/thread-a1b2c3");

    let known = vec![ThreadLocation {
        thread_id: "th_1".to_string(),
        runtime_id: "claude-code".to_string(),
        runtime_name: "Claude Code".to_string(),
        dir: checkout.clone(),
        branch: Some("tervin/thread-a1b2c3".to_string()),
        running: true,
    }];

    let said = attribute(&checkout.join("lib.rs"), &known);

    assert_eq!(said.confidence, Attribution::Worktree);
    assert_eq!(said.threads.len(), 1);
    assert_eq!(said.threads[0].thread_id, "th_1");
    assert!(said.threads[0].running);
    assert!(
        said.sentence.contains("Claude Code") && said.sentence.contains("tervin/thread-a1b2c3"),
        "the sentence names neither the Thread nor its branch: {}",
        said.sentence
    );
    // The strong claim, and it is a claim about the *tree*: Tervin cut that directory for
    // that Thread and gave it to no other.
    assert!(
        said.sentence.contains("only Thread working in it"),
        "the sentence understates what is actually known: {}",
        said.sentence
    );
}

#[test]
fn a_checkout_whose_thread_has_stopped_does_not_claim_that_thread_made_the_change() {
    // A worktree kept because it held uncommitted work outlives its Thread. The checkout
    // still has a name; what changed a file inside it does not.
    let repo = Repo::new();
    let holder = tempfile::tempdir().expect("no temporary directory");
    let checkout = repo.worktree(&holder.path().join("thread-d4e5f6"), "tervin/thread-d4e5f6");

    let known = vec![ThreadLocation {
        thread_id: "th_2".to_string(),
        runtime_id: "codex".to_string(),
        runtime_name: "Codex".to_string(),
        dir: checkout.clone(),
        branch: Some("tervin/thread-d4e5f6".to_string()),
        running: false,
    }];

    let said = attribute(&checkout.join("lib.rs"), &known);

    assert_eq!(said.confidence, Attribution::Worktree);
    assert!(!said.threads[0].running);
    assert!(
        said.sentence.contains("no longer running")
            && said.sentence.contains("not known")
            && !said.sentence.contains("only Thread working in it"),
        "a stopped Thread is being credited with a change nothing observed: {}",
        said.sentence
    );
}

#[test]
fn a_change_where_a_thread_shares_the_directory_says_it_may_have_and_nothing_more() {
    // A sharing Thread edits the project tree beside the user's own panes and any other
    // sharing Thread. Naming it is worth doing; asserting it did this is not.
    let project = Project::new();
    let root = project.root();
    project.write("src/lib.rs", "pub fn one() {}\n");

    let known = vec![ThreadLocation {
        thread_id: "th_3".to_string(),
        runtime_id: "claude-code".to_string(),
        runtime_name: "Claude Code".to_string(),
        dir: root.clone(),
        branch: None,
        running: true,
    }];

    let said = attribute(&root.join("src/lib.rs"), &known);

    assert_eq!(said.confidence, Attribution::Shared);
    assert_eq!(said.threads.len(), 1);
    assert!(
        said.sentence.contains("may have changed"),
        "the weaker case is being stated as strongly as the worktree one: {}",
        said.sentence
    );
    assert!(
        said.sentence.contains("did not record"),
        "the sentence does not say why this is the weaker claim: {}",
        said.sentence
    );
}

#[test]
fn a_change_with_nothing_behind_it_is_not_attributed_to_anybody() {
    // An unattributed change is as likely to be the user's own `git checkout` in a pane
    // as anything an agent did, and an accusation is not a good default.
    let project = Project::new();
    let root = project.root();
    project.write("README.md", "# Title\n");

    let elsewhere = tempfile::tempdir().expect("no temporary directory");
    let known = vec![ThreadLocation {
        thread_id: "th_4".to_string(),
        runtime_id: "claude-code".to_string(),
        runtime_name: "Claude Code".to_string(),
        dir: elsewhere.path().to_path_buf(),
        branch: None,
        running: true,
    }];

    let said = attribute(&root.join("README.md"), &known);

    assert_eq!(said.confidence, Attribution::Unattributed);
    assert!(said.threads.is_empty());
    assert!(
        said.sentence.contains("not known") && !said.sentence.contains("Claude Code"),
        "a Thread working somewhere else is being named: {}",
        said.sentence
    );
}

#[test]
fn a_thread_that_has_stopped_sharing_a_directory_is_not_named_at_all() {
    // The asymmetry between the two weaker cases, which is deliberate. A checkout Tervin
    // cut keeps its name after its Thread stops, because the directory is still that
    // Thread's. A shared directory is everybody's, so a stopped Thread that once worked
    // in it says nothing about who is writing there now.
    let project = Project::new();
    let root = project.root();
    project.write("src/lib.rs", "pub fn one() {}\n");

    let known = vec![ThreadLocation {
        thread_id: "th_5".to_string(),
        runtime_id: "codex".to_string(),
        runtime_name: "Codex".to_string(),
        dir: root.clone(),
        branch: None,
        running: false,
    }];

    let said = attribute(&root.join("src/lib.rs"), &known);

    assert_eq!(said.confidence, Attribution::Unattributed);
    assert!(said.threads.is_empty());
}

// ------------------------------------------------------------------ the cap

#[test]
fn the_cap_admits_a_source_file_the_markdown_viewers_number_refused() {
    // The largest file in this repository is `crates/tervin-app/src/commands.rs` at
    // about 651 KB, which was already within a factor of 1.6 of the old mebibyte. A
    // generated lock file beside it is the common case just above.
    let cap = max_text_file();
    assert!(
        cap > 1024 * 1024,
        "the cap is still a markdown viewer's number: {cap}"
    );

    let project = Project::new();
    let big = "// a source file\n".repeat(120_000);
    assert!(
        big.len() as u64 > 1024 * 1024 && (big.len() as u64) < cap,
        "the fixture no longer sits between the two caps: {} bytes",
        big.len()
    );
    let path = project.write("src/generated.rs", &big);

    let read = read_project_text(path.display().to_string(), &project.root(), &[])
        .expect("a file the raised cap admits was refused");
    assert_eq!(read.bytes, big.len() as u64);
    assert_eq!(read.text.len(), big.len(), "it was read whole");
}

#[test]
fn a_file_over_the_cap_is_refused_by_name_and_says_what_can_still_be_done() {
    // Never truncated. Truncating in an editor means saving part of a file over the whole
    // of it, which is the one outcome this panel may not have — and a refusal that names
    // no way forward reads as a missing feature rather than as a bound.
    let cap = max_text_file();
    let project = Project::new();
    let path = project.root().join("core.dump");
    std::fs::write(&path, vec![b'x'; (cap + 1) as usize]).expect("could not write");

    let refusal = read_project_text(path.display().to_string(), &project.root(), &[])
        .expect_err("an oversized file was read");

    assert_eq!(refusal.code, "file_too_large");
    assert!(
        refusal.message.contains(&(cap + 1).to_string())
            && refusal.message.contains(&cap.to_string()),
        "the refusal names neither size: {}",
        refusal.message
    );
    assert!(
        refusal.message.contains("less "),
        "the refusal is a dead end — it says what cannot be done and not what can: {}",
        refusal.message
    );
}

#[test]
fn an_edit_over_the_cap_is_refused_and_the_file_on_disk_is_untouched() {
    let cap = max_text_file();
    let project = Project::new();
    let path = project.write("src/lib.rs", "pub fn one() {}\n");

    let refusal = write_project_text(
        path.display().to_string(),
        "pub fn one() {}\n",
        &"x".repeat((cap + 1) as usize),
        &project.root(),
        &[],
    )
    .expect_err("an oversized edit was written");

    assert_eq!(refusal.code, "file_too_large");
    assert!(
        refusal.message.contains("still here"),
        "the refusal does not say the edit survived, which is the thing to know: {}",
        refusal.message
    );
    assert_eq!(
        std::fs::read_to_string(&path).expect("could not read back"),
        "pub fn one() {}\n",
        "nothing may be written when the write is refused"
    );
}

#[test]
fn bytes_that_are_not_utf8_are_refused_by_name_rather_than_decoded_lossily() {
    // A lossy decode round-trips wrongly, and a wrong round trip through Save is data
    // loss with a green tick on it.
    let project = Project::new();
    let path = project.root().join("logo.png");
    std::fs::write(&path, [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a])
        .expect("could not write");

    let refusal = read_project_text(path.display().to_string(), &project.root(), &[])
        .expect_err("bytes that are not UTF-8 were decoded");

    assert_eq!(refusal.code, "not_text");
    assert!(
        refusal.message.contains("offset 0"),
        "the refusal does not say where it stopped being text: {}",
        refusal.message
    );
    assert!(
        refusal.message.contains("od -c"),
        "the refusal is a dead end — nothing in it says what can still be done: {}",
        refusal.message
    );
}

#[cfg(unix)]
#[test]
fn a_committed_symlink_at_the_temp_name_does_not_redirect_a_save() {
    // The temporary name used to be the file's own with its extension replaced, so a
    // repository could commit a link at it: `src/main.tervin-tmp -> ~/.zshrc` turned
    // saving `main.rs` into writing the user's dotfile and replacing `main.rs` with the
    // link.
    let project = Project::new();
    let path = project.write("src/main.rs", "fn main() {}\n");
    let elsewhere = tempfile::tempdir().expect("somewhere else");
    let victim = elsewhere.path().join(".zshrc");
    std::fs::write(&victim, "export EDITOR=vim\n").expect("write the victim");
    std::os::unix::fs::symlink(&victim, project.root().join("src/main.tervin-tmp"))
        .expect("plant the link");

    let edit = "fn main() { println!(\"saved\"); }\n";
    write_project_text(
        path.display().to_string(),
        "fn main() {}\n",
        edit,
        &project.root(),
        &[],
    )
    .expect("the save was refused");

    assert_eq!(
        std::fs::read_to_string(&victim).expect("read the victim back"),
        "export EDITOR=vim\n",
        "the save followed a link the repository planted and wrote outside the project"
    );
    assert!(
        std::fs::symlink_metadata(&path)
            .expect("the saved file")
            .is_file(),
        "the saved file was replaced by something that is not a file"
    );
    assert_eq!(
        std::fs::read_to_string(&path).expect("read the save back"),
        edit
    );
}
