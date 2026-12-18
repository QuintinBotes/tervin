//! A committed layout's text, and where its directories lead (spec 051, T038).
//!
//! `.tervin/layouts/*.json` arrives with `git clone` from whoever wrote it, and T039 adds
//! the two host routes that let the window open one: `workspace_layout_read`, whose core is
//! `committed_layout(store, root, found, path)`, and `workspace_layout_dirs`, whose core is
//! `committed_directories(root, dirs)`. A real temporary repository, real files, real links
//! and a real SQLite store hold every claim here.
//!
//! Written by T038 and committed `#[ignore]`d, each reaching the routes through a helper whose
//! body was the design round 1 rejected (the file read again by its path; a directory joined
//! lexically), so each could be seen failing against it: run with `--ignored` on 2026-11-16,
//! eleven failed and four passed. The four that passed hold what round 1 found sound in the
//! old design, and are guards rather than tests that could fail first:
//! `a_committed_layout_is_refused_until_the_directory_is_enabled`,
//! `a_path_not_in_the_listing_is_no_such_layout_and_nothing_is_read`,
//! `a_layout_past_the_member_bound_is_named_and_not_read` and
//! `a_layout_rewritten_after_consent_reads_stale_and_is_refused`.
//!
//! **T039 built the cores** after review round 2 said GO (`review-round2.md`), and the two
//! helpers are now one call each into them with no consent, matching or directory logic of
//! their own, as round 2's (h) requires. So these hold the cores' behaviour, not the Tauri
//! wrappers' registration, which `ipc.registered.test.ts` and `api.layouts.test.ts` hold.
//! Round 2 also asked for the digest in the read's answer, empty and NUL directory strings,
//! and the directory list's bounds; those are here.
//!
//! What the names say and the assertions cannot: "nothing is read" is asserted as no marker
//! text in the answer, not as an absence of filesystem reads, and "not followed" as a refusal
//! without the target's text, which cannot tell never opened from opened and refused. The
//! reader's construction holds those halves, with its own tests in `workspace_dir.rs`.
//!
//! Not here, because no test can make it happen on demand: a file that grows between the
//! reader's `fstat` and its read, or a FIFO swapped in for a listed file between the walk and
//! the open. (Replacing the path with a FIFO *after* the `fstat` changes nothing: the handle
//! is already open on the regular file, so the dangerous replacement is the one before the
//! open, as round 2 noted.) The races below are the ones a test can order, between discovery
//! and the route returning; the in-read ones are held by the reader's construction (one
//! handle, a bound while reading, a non-blocking open, the type read from the handle) and by
//! its own tests in `workspace_dir.rs`, a FIFO handed to the reader directly among them.

use block_engine::workspace_dir::{discover, MAX_MEMBER_BYTES};
use block_engine::{Store, Workspace};
use std::io::Write;
use std::path::{Path, PathBuf};
use tervin_app::commands::{
    committed_directories, committed_layout, CommandError, CommittedLayout, DirectoryAnswer,
    DirectoryRefusal, MAX_LAYOUT_DIRS, MAX_LAYOUT_DIR_BYTES,
};
use tervin_app::state::record_consent;

/// `committed_layout`, the core of `workspace_layout_read`, and nothing else.
fn read_layout(
    store: &Store,
    root: &Path,
    found: &Workspace,
    path: &str,
) -> Result<CommittedLayout, CommandError> {
    committed_layout(store, root, found, path)
}

/// `committed_directories`, the core of `workspace_layout_dirs`, for a list within its bound.
fn place(root: &Path, dirs: &[&str]) -> Vec<DirectoryAnswer> {
    let dirs: Vec<String> = dirs.iter().map(|d| d.to_string()).collect();
    committed_directories(root, &dirs).expect("a list within the bound is answered")
}

/// The refusal an answer carries, or `None` for a resolved one.
fn refusal(answer: &DirectoryAnswer) -> Option<(DirectoryRefusal, &str)> {
    match answer {
        DirectoryAnswer::Resolved { .. } => None,
        DirectoryAnswer::Refused {
            refused, sentence, ..
        } => Some((*refused, sentence.as_str())),
    }
}

/// A repository with a `.tervin/`, and a store for the consent answer.
struct Project {
    dir: tempfile::TempDir,
    store: Store,
}

impl Project {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("a temporary directory");
        std::fs::create_dir_all(dir.path().join(".tervin/layouts")).expect("the layouts directory");
        Self {
            dir,
            store: Store::open_in_memory().expect("a store"),
        }
    }

    fn root(&self) -> &Path {
        self.dir.path()
    }

    /// Write `text` at `relative` under the project, making its parents.
    fn write(&self, relative: &str, text: &str) -> PathBuf {
        let path = self.root().join(relative);
        std::fs::create_dir_all(path.parent().expect("a file has a parent")).expect("parents");
        std::fs::write(&path, text).expect("write the file");
        path
    }

    /// Discover, record consent over exactly what was discovered, and hand the discovery back.
    fn enable(&self) -> Workspace {
        let found = discover(self.root());
        record_consent(&self.store, self.root(), &found.digest).expect("record consent");
        found
    }

    fn read(&self, found: &Workspace, path: &str) -> Result<CommittedLayout, CommandError> {
        read_layout(&self.store, self.root(), found, path)
    }
}

/// A layout with one pane whose typed command is `command`, which is how each test tells
/// one version of a file from another.
fn layout(command: &str) -> String {
    serde_json::json!({
        "version": 1,
        "id": "layout:api",
        "name": "api",
        "panes": [{ "id": "p", "title": "Shell", "cwd": ".", "command": command }],
        "tabs": [{ "title": "api", "tree": r#"{"type":"leaf","paneId":"p"}"#, "activePaneId": "p" }],
        "activeTabIndex": 0
    })
    .to_string()
}

/// A symlink, or `None` on a filesystem without them, where the test has nothing to say.
fn link(target: impl AsRef<Path>, at: &Path) -> Option<()> {
    std::os::unix::fs::symlink(target, at).ok()
}

#[test]
fn a_committed_layout_is_refused_until_the_directory_is_enabled() {
    let p = Project::new();
    let written = layout("echo reviewed");
    p.write(".tervin/layouts/api.json", &written);

    let unasked = p.read(&discover(p.root()), "layouts/api.json").unwrap_err();
    assert_eq!(unasked.code, "workspace_not_enabled");
    assert!(
        !unasked.message.contains("echo reviewed"),
        "{}",
        unasked.message
    );

    let found = p.enable();
    let read = p
        .read(&found, "layouts/api.json")
        .expect("enabled, it is read");
    assert_eq!(read.text, written);
    assert_eq!(
        read.root,
        p.root().canonicalize().expect("the root resolves")
    );
    // The digest consent was checked against comes back with the text, so Open can compare
    // a second read with the first (round 2, (h): the fixture lacked it).
    assert_eq!(read.digest, found.digest);
}

#[test]
fn a_path_not_in_the_listing_is_no_such_layout_and_nothing_is_read() {
    let p = Project::new();
    let real = p.write(
        ".tervin/layouts/api.json",
        &layout("echo MARKER_NOT_RETURNED"),
    );
    p.write(
        ".tervin/notebooks/notes.md",
        "# Notes\n\n```sh\necho hi\n```\n",
    );
    let found = p.enable();

    // Matched against the listing, never joined: each of these spells a file, or nothing,
    // and none of them is a listed layout of this root.
    for path in [
        "../../../etc/passwd",
        real.to_str().expect("a UTF-8 path"),
        "notebooks/notes.md",
        "layouts/absent.json",
        "./layouts/api.json",
        "layouts/../layouts/api.json",
    ] {
        let answer = p.read(&found, path).unwrap_err();
        assert_eq!(answer.code, "no_such_layout", "{path}: {}", answer.message);
        assert!(
            !answer.message.contains("MARKER_NOT_RETURNED"),
            "{path}: {}",
            answer.message
        );
    }
}

#[test]
fn a_layout_past_the_member_bound_is_named_and_not_read() {
    let p = Project::new();
    let mut text = layout("echo MARKER_NOT_RETURNED");
    text.insert_str(
        1,
        &format!(r#""pad":"{}","#, "x".repeat(MAX_MEMBER_BYTES as usize)),
    );
    p.write(".tervin/layouts/big.json", &text);
    let found = p.enable();

    let answer = p.read(&found, "layouts/big.json").unwrap_err();
    assert_eq!(answer.code, "layout_unusable");
    assert!(answer.message.contains("bytes"), "{}", answer.message);
    assert!(!answer.message.contains("MARKER_NOT_RETURNED"));
}

#[test]
fn a_layout_rewritten_after_consent_reads_stale_and_is_refused() {
    let p = Project::new();
    p.write(".tervin/layouts/api.json", &layout("echo reviewed"));
    p.enable();
    // A `git pull` that rewrote it: discovered again, the digest is not the one consented to.
    p.write(".tervin/layouts/api.json", &layout("echo changed"));

    let answer = p.read(&discover(p.root()), "layouts/api.json").unwrap_err();
    assert_eq!(answer.code, "workspace_not_enabled");
    assert!(
        !answer.message.contains("echo changed"),
        "{}",
        answer.message
    );
}

#[test]
fn a_symlinked_layout_file_is_not_followed() {
    // Inside `.tervin/` on both ends, which today's admission accepts: run A's
    // `x.json -> y.json`. A layout is read only from a regular file reached with no link.
    let p = Project::new();
    p.write(".tervin/layouts/real.json", &layout("echo REAL"));
    let alias = p.root().join(".tervin/layouts/alias.json");
    if link("real.json", &alias).is_none() {
        return;
    }
    let found = p.enable();

    let answer = p.read(&found, "layouts/alias.json");
    let refused = answer.expect_err("a layout reached through a link is not read");
    assert_eq!(refused.code, "layout_unusable");
    assert!(
        !refused.message.contains("echo REAL"),
        "{}",
        refused.message
    );
    // The file it points at is a layout in its own right and reads as one.
    assert!(p.read(&found, "layouts/real.json").is_ok());
}

#[test]
fn a_layouts_directory_that_is_a_link_is_not_followed() {
    // Run B's ancestor: no link is followed at any component below `.tervin/`, the
    // directory a layout sits in included, even one that stays inside `.tervin/`.
    let p = Project::new();
    std::fs::remove_dir(p.root().join(".tervin/layouts")).expect("remove the real directory");
    p.write(".tervin/kept/api.json", &layout("echo THROUGH_A_LINK"));
    if link("kept", &p.root().join(".tervin/layouts")).is_none() {
        return;
    }
    let found = p.enable();

    let refused = p
        .read(&found, "layouts/api.json")
        .expect_err("a layout reached through a linked directory is not read");
    assert_eq!(refused.code, "layout_unusable");
    assert!(
        !refused.message.contains("THROUGH_A_LINK"),
        "{}",
        refused.message
    );
}

#[test]
fn the_text_returned_is_the_text_consent_covered_when_the_file_is_rewritten_after_discovery() {
    // The window round 1 found: after the digest was taken and consent matched, before the
    // text is returned. Ordered here by handing the route the discovery it checks against.
    let p = Project::new();
    let reviewed = layout("echo reviewed");
    p.write(".tervin/layouts/api.json", &reviewed);
    let found = p.enable();

    p.write(".tervin/layouts/api.json", &layout("echo changed"));

    let read = p
        .read(&found, "layouts/api.json")
        .expect("consent covers this discovery");
    assert_eq!(
        read.text, reviewed,
        "bytes nobody consented to were returned"
    );
}

#[test]
fn the_text_returned_is_the_text_consent_covered_when_the_file_grows_past_the_bound_after_discovery(
) {
    let p = Project::new();
    let reviewed = layout("echo reviewed");
    let path = p.write(".tervin/layouts/api.json", &reviewed);
    let found = p.enable();

    let mut grown = std::fs::OpenOptions::new()
        .append(true)
        .open(&path)
        .expect("open the layout to grow it");
    grown
        .write_all(&vec![b' '; 300 * 1024])
        .expect("grow it past the bound");
    drop(grown);

    let read = p
        .read(&found, "layouts/api.json")
        .expect("consent covers this discovery");
    assert_eq!(read.text.len(), reviewed.len(), "the grown bytes were read");
    assert_eq!(read.text, reviewed);
}

#[test]
fn the_text_returned_is_the_text_consent_covered_when_the_file_is_replaced_by_a_link_after_discovery(
) {
    let p = Project::new();
    let reviewed = layout("echo reviewed");
    let path = p.write(".tervin/layouts/api.json", &reviewed);
    let found = p.enable();

    p.write(".tervin/other.json", &layout("echo REPLACED"));
    std::fs::remove_file(&path).expect("remove the reviewed file");
    if link("../other.json", &path).is_none() {
        return;
    }

    let read = p
        .read(&found, "layouts/api.json")
        .expect("consent covers this discovery");
    assert_eq!(read.text, reviewed, "the link's target was read");
}

#[test]
fn a_directory_inside_the_repository_is_answered_with_where_it_resolves() {
    let p = Project::new();
    std::fs::create_dir_all(p.root().join("src/api")).expect("a directory");
    let resolved = p
        .root()
        .join("src/api")
        .canonicalize()
        .expect("it resolves");

    assert_eq!(
        place(p.root(), &["src/api"]),
        vec![DirectoryAnswer::Resolved {
            written: "src/api".to_string(),
            resolved
        }]
    );
}

#[test]
fn a_directory_linked_elsewhere_inside_the_repository_opens_where_it_leads() {
    let p = Project::new();
    std::fs::create_dir_all(p.root().join("src")).expect("a directory");
    if link("src", &p.root().join("current")).is_none() {
        return;
    }
    let resolved = p.root().join("src").canonicalize().expect("it resolves");

    assert_eq!(
        place(p.root(), &["current"]),
        vec![DirectoryAnswer::Resolved {
            written: "current".to_string(),
            resolved
        }]
    );
}

#[test]
fn a_directory_that_links_out_of_the_repository_is_answered_outside_and_names_where() {
    // Both runs' (b)2: `outside -> /tmp/elsewhere` is lexically inside and leads out.
    let p = Project::new();
    let elsewhere = tempfile::tempdir().expect("a directory outside the repository");
    if link(elsewhere.path(), &p.root().join("outside")).is_none() {
        return;
    }
    let destination = elsewhere.path().canonicalize().expect("it resolves");

    let answer = place(p.root(), &["outside"]).pop().expect("one answer");
    let Some((DirectoryRefusal::Outside, sentence)) = refusal(&answer) else {
        panic!(
            "a directory that leads out of the repository was not refused as outside: {answer:?}"
        );
    };
    assert!(
        sentence.contains(&destination.display().to_string()),
        "the review cannot say where it led: {sentence}"
    );
}

#[test]
fn a_directory_that_does_not_exist_is_answered_missing() {
    // Run A: a spawn into it would succeed in `$HOME` and say nothing (T007).
    let p = Project::new();
    let answer = place(p.root(), &["deleted"]).pop().expect("one answer");
    assert!(
        matches!(refusal(&answer), Some((DirectoryRefusal::Missing, _))),
        "{answer:?}"
    );
}

#[test]
fn a_file_named_as_a_directory_is_answered_not_a_directory() {
    let p = Project::new();
    p.write("README.md", "# shop\n");
    let answer = place(p.root(), &["README.md"]).pop().expect("one answer");
    assert!(
        matches!(refusal(&answer), Some((DirectoryRefusal::NotADirectory, _))),
        "{answer:?}"
    );
}

#[test]
fn a_directory_that_is_not_relative_is_refused_without_being_looked_up() {
    // The window never sends one; the host does not take that on trust. `Path::join` with an
    // absolute path replaces the root, which is the joining this refusal exists to prevent.
    // Empty would join to the root itself, and a NUL cannot be handed to the OS at all.
    // "Without being looked up" is the design's (no disk call before the refusal), and this
    // asserts the answer, not the absence of a call.
    let p = Project::new();
    let answers = place(p.root(), &["/etc", "", "src\0/../../etc"]);
    assert_eq!(answers.len(), 3);
    for answer in &answers {
        assert!(
            matches!(refusal(answer), Some((DirectoryRefusal::NotRelative, _))),
            "{answer:?}"
        );
    }
}

#[test]
fn a_directory_list_or_string_past_its_bound_is_refused() {
    // The window sends at most one directory per pane, and a committed file opens at most 32
    // panes; a string past the bound cannot name a directory on either platform.
    let p = Project::new();
    let at_bound: Vec<String> = (0..MAX_LAYOUT_DIRS).map(|_| ".".to_string()).collect();
    assert_eq!(
        committed_directories(p.root(), &at_bound)
            .expect("a list at the bound is answered")
            .len(),
        MAX_LAYOUT_DIRS
    );
    let over: Vec<String> = (0..=MAX_LAYOUT_DIRS).map(|_| ".".to_string()).collect();
    assert_eq!(
        committed_directories(p.root(), &over)
            .expect_err("a list past the bound is refused whole")
            .code,
        "too_many_directories"
    );

    // Short components, so the one at the bound fails on absence rather than on a name
    // longer than a component may be.
    let longest = "a/".repeat(MAX_LAYOUT_DIR_BYTES / 2);
    let too_long = format!("{longest}a");
    let answers = place(p.root(), &[&longest, &too_long]);
    // At the bound it is looked up (and is not there); past it, refused unasked.
    assert!(
        matches!(refusal(&answers[0]), Some((DirectoryRefusal::Missing, _))),
        "{:?}",
        answers[0]
    );
    assert!(
        matches!(refusal(&answers[1]), Some((DirectoryRefusal::TooLong, _))),
        "{:?}",
        answers[1]
    );
}
