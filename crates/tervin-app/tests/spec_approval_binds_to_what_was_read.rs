//! Finding 4 and ruling R17: an approval names a document, not just a row.
//!
//! Split into a file of its own because `spec_approve` gains an argument, so these two
//! cannot compile against the build that has the defect. The rest of fix round 1's
//! claims are in `spec_paths_and_identity.rs` and were written to run, and fail, against
//! that build.

use std::path::{Path, PathBuf};
use tervin_app::work;
use tervin_work::{SpecStatus, Store as Board};

struct Project {
    dir: tempfile::TempDir,
}

impl Project {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("a temporary directory");
        std::fs::create_dir_all(dir.path().join(".tervin/specs")).expect("the specs directory");
        Self { dir }
    }

    fn root(&self) -> &Path {
        self.dir.path()
    }

    fn write(&self, name: &str, body: &str) -> PathBuf {
        let path = self.dir.path().join(".tervin/specs").join(name);
        std::fs::write(&path, body).expect("write the spec file");
        path
    }
}

fn board(at: &Path) -> Board {
    Board::open(&at.join("board.sqlite3")).expect("a board")
}

// ==================================== finding 4: approval binds to the text that was read

#[test]
fn an_approval_records_the_digest_of_what_was_approved() {
    // Nothing recorded what was approved, so "this Spec is approved" named a row and not
    // a document. `runs.spec_hash` is the field this is the other end of.
    let project = Project::new();
    let board = board(project.root());
    project.write(
        "ready.md",
        "---\nid: spec_ready\ntitle: Ready\n---\n\n## Requirements\n\nDo it.\n",
    );
    let listed = work::list_specs(&board, project.root()).expect("a listing");
    let id = listed[0].id.clone();

    let detail = work::read_spec(&board, project.root(), &id).expect("the detail");
    let result = work::approve_spec(&board, project.root(), &id, spec_hash_of(&detail.text))
        .expect("an answer");
    assert!(result.approved, "{:?}", result.refused_because);

    let row = board.spec(&id).expect("read it back").expect("the row");
    assert_eq!(
        row.spec_hash.as_deref(),
        Some(block_engine::run::spec_hash(&detail.text).as_str()),
        "the approval named no document"
    );
}

#[test]
fn text_that_changed_since_it_was_read_is_not_approved_unseen() {
    // The honesty rule in its plainest form. An edit landing between the surface drawing
    // the Spec and the user pressing Approve was approved without anybody seeing it, and
    // every Task under the Spec was promoted on it.
    let project = Project::new();
    let board = board(project.root());
    let path = project.write(
        "racing.md",
        "---\nid: spec_racing\ntitle: Racing\n---\n\n## Requirements\n\nDo it.\n",
    );
    let listed = work::list_specs(&board, project.root()).expect("a listing");
    let id = listed[0].id.clone();
    let detail = work::read_spec(&board, project.root(), &id).expect("the detail");
    let reviewed = spec_hash_of(&detail.text);

    std::fs::write(
        &path,
        "---\nid: spec_racing\ntitle: Racing\n---\n\n## Requirements\n\nDo something else.\n",
    )
    .expect("somebody else's edit");

    let result = work::approve_spec(&board, project.root(), &id, reviewed).expect("an answer");
    assert!(!result.approved, "text nobody saw was approved");
    let refusal = result.refused_because.expect("a reason");
    assert!(
        refusal.contains("changed since"),
        "the refusal did not say the file had changed: {refusal}"
    );
    assert_eq!(
        board
            .spec(&id)
            .expect("read it back")
            .expect("the row")
            .status,
        SpecStatus::Draft,
        "a refused approval moved the Spec anyway"
    );
}

/// The digest the surface would have sent for this text.
fn spec_hash_of(text: &str) -> String {
    block_engine::run::spec_hash(text)
}
