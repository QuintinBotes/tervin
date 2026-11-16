//! A committed layout's text, and where its directories lead (spec 051, T038).
//!
//! `.tervin/layouts/*.json` arrives with `git clone` from whoever wrote it, and T039 adds
//! the two host routes that let the window open one: `workspace_layout_read`, whose core is
//! `committed_layout(store, root, found, path)`, and `workspace_layout_dirs`, whose core is
//! `committed_directories(root, dirs)`. A real temporary repository, real files, real links
//! and a real SQLite store hold every claim here.
//!
//! **Every test is ignored until T039 is built.** T039 is NO-GO in both runs of spec 051's
//! review round 1 (`specs/051-pane-layouts/review-round1.md`, `review-round1b.md`), and is
//! built only after round 2 has read the amended design. Each test reaches the routes
//! through one function, [`read_layout`] or [`place`], whose body is the design round 1
//! rejected: the handle matched against the listing and then the file read again by its
//! path, and a directory joined lexically onto the root with nothing asked of the disk. They
//! are kept so each test can be seen failing against that design rather than against
//! nothing. T039 replaces each body with one call to the real function and takes the
//! `#[ignore]`s off.
//!
//! Run with `--ignored` against those bodies on 2026-11-16: eleven failed and four passed.
//! The four that passed hold what round 1 found sound in the old design, and are guards
//! rather than tests that could fail first: `a_committed_layout_is_refused_until_the_
//! directory_is_enabled`, `a_path_not_in_the_listing_is_no_such_layout_and_nothing_is_read`,
//! `a_layout_past_the_member_bound_is_named_and_not_read` and `a_layout_rewritten_after_
//! consent_reads_stale_and_is_refused`.
//!
//! Not here, because no test can make it happen on demand: a file that grows, or is replaced
//! by a FIFO, between the reader's `fstat` and its read. The races below are the ones a test
//! can order, between discovery and the route returning; the in-read ones are held by the
//! reader's construction (one handle, a bound while reading, a non-blocking open) and by its
//! own tests in `workspace_dir.rs`, which T039 writes with it.

use block_engine::workspace_dir::{discover, MAX_MEMBER_BYTES};
use block_engine::{Member, Store, Workspace};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use tervin_app::state::{read_consent, record_consent, Consent};

/// What the read route hands back: the layout's text and the root consent was checked for.
#[derive(Debug)]
struct Read {
    text: String,
    root: PathBuf,
}

/// A refusal as the window receives one: the code it branches on and the sentence it shows.
#[derive(Debug)]
struct Refused {
    code: String,
    message: String,
}

fn refused(code: &str, message: impl std::fmt::Display) -> Refused {
    Refused {
        code: code.to_string(),
        message: message.to_string(),
    }
}

/// `committed_layout` (T039), through the one function every read test calls.
///
/// The body is the round 1 design: consent checked against this discovery's digest, the
/// handle matched against its listing, then the file read **again, by its path**, which is
/// what both runs found unbound to the consent (finding (a)2).
fn read_layout(store: &Store, root: &Path, found: &Workspace, path: &str) -> Result<Read, Refused> {
    if !matches!(
        read_consent(store, root, &found.digest),
        Consent::Given { .. }
    ) {
        return Err(refused("workspace_not_enabled", ".tervin/ is not enabled."));
    }
    let relative = |p: &Path| {
        p.strip_prefix(&found.root)
            .unwrap_or(p)
            .to_string_lossy()
            .to_string()
    };
    if let Some(problem) = found
        .problems
        .iter()
        .find(|p| p.member == Member::Layout && relative(&p.path) == path)
    {
        return Err(refused("layout_unusable", problem.sentence()));
    }
    let Some(entry) = found.of(Member::Layout).find(|e| relative(&e.path) == path) else {
        return Err(refused(
            "no_such_layout",
            format!(".tervin/ has no layout at {path}."),
        ));
    };
    let text = std::fs::read_to_string(&entry.path).map_err(|e| refused("layout_unusable", e))?;
    Ok(Read {
        text,
        root: root.canonicalize().expect("the project root resolves"),
    })
}

/// Where one directory a committed layout names would open, as the host answers it.
#[derive(Debug, PartialEq)]
enum Placed {
    /// The resolved directory the shell is started in.
    At(PathBuf),
    /// `missing`, `outside`, `not_a_directory` or `not_relative`, with the review's sentence.
    Refused { why: String, sentence: String },
}

/// `committed_directories` (T039), through the one function every directory test calls.
///
/// The body is the round 1 design, which was lexical and in the window: absolute, empty or
/// climbing with `..` is refused, anything else is joined onto the root, and the disk is not
/// asked whether it exists or where it leads (finding (b)2 and run A's nonexistent directory).
fn place(root: &Path, dirs: &[&str]) -> Vec<Placed> {
    dirs.iter()
        .map(|written| {
            let path = Path::new(written);
            if written.is_empty()
                || path.is_absolute()
                || path.components().any(|c| c == Component::ParentDir)
            {
                Placed::Refused {
                    why: "outside".to_string(),
                    sentence: format!("{written} is outside the repository."),
                }
            } else {
                Placed::At(root.join(written))
            }
        })
        .collect()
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

    fn read(&self, found: &Workspace, path: &str) -> Result<Read, Refused> {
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
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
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

    let read = p
        .read(&p.enable(), "layouts/api.json")
        .expect("enabled, it is read");
    assert_eq!(read.text, written);
    assert_eq!(
        read.root,
        p.root().canonicalize().expect("the root resolves")
    );
}

#[test]
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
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
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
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
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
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
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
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
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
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
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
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
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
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
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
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
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
fn a_directory_inside_the_repository_is_answered_with_where_it_resolves() {
    let p = Project::new();
    std::fs::create_dir_all(p.root().join("src/api")).expect("a directory");
    let resolved = p
        .root()
        .join("src/api")
        .canonicalize()
        .expect("it resolves");

    assert_eq!(place(p.root(), &["src/api"]), vec![Placed::At(resolved)]);
}

#[test]
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
fn a_directory_linked_elsewhere_inside_the_repository_opens_where_it_leads() {
    let p = Project::new();
    std::fs::create_dir_all(p.root().join("src")).expect("a directory");
    if link("src", &p.root().join("current")).is_none() {
        return;
    }
    let resolved = p.root().join("src").canonicalize().expect("it resolves");

    assert_eq!(place(p.root(), &["current"]), vec![Placed::At(resolved)]);
}

#[test]
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
fn a_directory_that_links_out_of_the_repository_is_answered_outside_and_names_where() {
    // Both runs' (b)2: `outside -> /tmp/elsewhere` is lexically inside and leads out.
    let p = Project::new();
    let elsewhere = tempfile::tempdir().expect("a directory outside the repository");
    if link(elsewhere.path(), &p.root().join("outside")).is_none() {
        return;
    }
    let destination = elsewhere.path().canonicalize().expect("it resolves");

    match place(p.root(), &["outside"]).pop().expect("one answer") {
        Placed::Refused { why, sentence } => {
            assert_eq!(why, "outside");
            assert!(
                sentence.contains(&destination.display().to_string()),
                "the review cannot say where it led: {sentence}"
            );
        }
        at => panic!("a directory that leads out of the repository was accepted: {at:?}"),
    }
}

#[test]
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
fn a_directory_that_does_not_exist_is_answered_missing() {
    // Run A: a spawn into it would succeed in `$HOME` and say nothing (T007).
    let p = Project::new();
    let answer = place(p.root(), &["deleted"]).pop().expect("one answer");
    assert!(
        matches!(&answer, Placed::Refused { why, .. } if why == "missing"),
        "{answer:?}"
    );
}

#[test]
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
fn a_file_named_as_a_directory_is_answered_not_a_directory() {
    let p = Project::new();
    p.write("README.md", "# shop\n");
    let answer = place(p.root(), &["README.md"]).pop().expect("one answer");
    assert!(
        matches!(&answer, Placed::Refused { why, .. } if why == "not_a_directory"),
        "{answer:?}"
    );
}

#[test]
#[ignore = "T039 is not built: NO-GO in spec 051 review round 1 (review-round1.md, review-round1b.md)"]
fn a_directory_that_is_not_relative_is_refused_without_being_looked_up() {
    // The window never sends one; the host does not take that on trust. `Path::join` with an
    // absolute path replaces the root, which is the joining this refusal exists to prevent.
    let p = Project::new();
    let answer = place(p.root(), &["/etc"]).pop().expect("one answer");
    assert!(
        matches!(&answer, Placed::Refused { why, .. } if why == "not_relative"),
        "{answer:?}"
    );
}
