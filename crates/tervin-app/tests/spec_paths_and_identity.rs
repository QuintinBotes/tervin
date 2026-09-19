//! What a Spec command does with the paths beside the one it was thinking about, and
//! what a board shared by every project on the machine is allowed to call one Spec.
//!
//! Fix round 1's findings, driven the way `spec_files_and_review_state.rs` drives the
//! same bodies: real files in a real temporary project, a real symlink where a symlink
//! is the point, and a real SQLite board.
//!
//! Every claim here is about something *adjacent*. The destination of a save is checked
//! and the temporary file beside it was not; the listing declines to read an oversized
//! file and the read path then read it; the slug cannot escape the specs directory and
//! the specs directory itself could be a link out of the project. A rule applied to one
//! path and not to the path next to it is not a rule.

use std::path::{Path, PathBuf};
use tervin_app::work;
use tervin_work::{Spec, SpecId, SpecStatus, Store as Board};

/// A project directory with `.tervin/specs/` in it, and the board beside it.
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

    fn specs(&self) -> PathBuf {
        self.dir.path().join(".tervin/specs")
    }

    fn write(&self, name: &str, body: &str) -> PathBuf {
        let path = self.specs().join(name);
        std::fs::write(&path, body).expect("write the spec file");
        path
    }
}

/// The key the board scopes a project's Specs by, as `work.rs` computes it.
fn key(root: &Path) -> String {
    std::fs::canonicalize(root)
        .unwrap_or_else(|_| root.to_path_buf())
        .display()
        .to_string()
}

fn board(at: &Path) -> Board {
    Board::open(&at.join("board.sqlite3")).expect("a board")
}

const SPEC: &str = "---\n\
    id: spec_shared\n\
    title: A spec\n\
    ---\n\
    \n\
    ## Requirements\n\
    \n\
    Do the thing.\n\
    \n\
    ## Acceptance criteria\n\
    \n\
    - [ ] The thing is done\n";

// =========================================================== finding 1: the paths

#[test]
fn a_save_never_writes_through_a_temporary_name_a_repository_could_have_guessed() {
    // **The first of the write path's two defences: the name.** A cloned repository can
    // contain anything, including a symlink sitting at the name the save is about to
    // use, and the name used to be derived from the slug, so it was guessable. This is
    // the claim that it no longer is; the claim that a planted path would be refused
    // even if it *were* guessed is the exclusive create's, and it has its own test below
    // because a test aimed at a name the save never touches passes whether or not the
    // second defence is there.
    let project = Project::new();
    let board = board(project.root());
    let elsewhere = tempfile::tempdir().expect("somewhere else");
    let victim = elsewhere.path().join("victim.txt");
    std::fs::write(&victim, "the user's own file").expect("write the victim");

    // The name the old implementation derived: `demo.md` with its extension replaced.
    #[cfg(unix)]
    std::os::unix::fs::symlink(&victim, project.specs().join("demo.tervin-tmp"))
        .expect("plant the link");
    project.write("demo.md", SPEC);

    let listed = work::list_specs(&board, project.root()).expect("a listing");
    let id = listed[0].id.clone();
    let _ = work::save_spec_text(&board, project.root(), &id, "SPEC TEXT WRITTEN BY TERVIN");

    assert_eq!(
        std::fs::read_to_string(&victim).expect("read the victim back"),
        "the user's own file",
        "the save followed a symlink somebody else planted and overwrote a file outside \
         the project"
    );

    // And the name itself, said rather than implied: it is not the one a repository
    // could write down, and two saves of one Spec do not share it, which is also what
    // stops two windows racing on a single temporary path.
    let dir = project.specs();
    let first = work::temp_path(&dir, "demo");
    let second = work::temp_path(&dir, "demo");
    assert_ne!(first, dir.join("demo.tervin-tmp"));
    assert_ne!(
        first, second,
        "two saves of one Spec shared a temporary name"
    );
}

#[test]
fn a_temporary_file_that_is_already_a_planted_link_is_refused_rather_than_written_through() {
    // **The second of the two defences, and the one that is the guarantee.** The name
    // above is a property of a name and holds only while the name stays unguessable;
    // `create_new` is `O_CREAT | O_EXCL` and refuses a path that already exists whatever
    // chose it. So this hands the write the exact path an attacker would have planted,
    // which is the only way to exercise the check at all: with the path minted inside
    // the write, `create_new` could be deleted and nothing in this crate failed.
    let project = Project::new();
    let elsewhere = tempfile::tempdir().expect("somewhere else");
    let victim = elsewhere.path().join("victim.txt");
    std::fs::write(&victim, "the user's own file").expect("write the victim");

    let temp = project.specs().join("planted.tervin-tmp");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&victim, &temp).expect("plant the link");
    let destination = project.specs().join("demo.md");

    let refused = work::replace_file(&temp, &destination, "SPEC TEXT WRITTEN BY TERVIN");
    assert!(
        refused.is_err(),
        "a temporary path that was already a planted link was opened and written through"
    );
    assert_eq!(
        std::fs::read_to_string(&victim).expect("read the victim back"),
        "the user's own file",
        "the write followed a link at the temporary path it was handed"
    );
    assert!(
        !destination.exists(),
        "the refused write still produced a spec file"
    );
}

#[test]
fn a_destination_that_is_a_link_is_refused_rather_than_replaced_through() {
    // The other end of the same rule. A rename replaces a link rather than following it,
    // so this is the narrower case: the check is here so a reader is told the file they
    // are looking at is not a file, rather than silently losing the link.
    let project = Project::new();
    let board = board(project.root());
    let elsewhere = tempfile::tempdir().expect("somewhere else");
    let victim = elsewhere.path().join("victim.txt");
    std::fs::write(&victim, "the user's own file").expect("write the victim");

    project.write("real.md", SPEC);
    #[cfg(unix)]
    std::os::unix::fs::symlink(&victim, project.specs().join("linked.md")).expect("plant it");

    let now = chrono::Utc::now();
    let id = SpecId::from("spec_linked_destination");
    board
        .save_spec(&Spec {
            id: id.clone(),
            project_root: key(project.root()),
            declared_id: None,
            slug: "linked".to_string(),
            title: "Linked".to_string(),
            status: SpecStatus::Draft,
            repos: Vec::new(),
            execution_mode: tervin_work::ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        })
        .expect("store the row");

    let refused = work::save_spec_text(&board, project.root(), &id, "written through the link");
    assert!(
        refused.is_err(),
        "a save replaced a link at its destination"
    );
    assert_eq!(
        std::fs::read_to_string(&victim).expect("read the victim back"),
        "the user's own file"
    );
}

#[test]
fn a_first_save_of_a_spec_with_no_file_yet_writes_through_no_planted_name_either() {
    // The case the destination check used to skip entirely, because it was an
    // `if let Ok(meta)` on a path that does not exist, which is exactly the case a first
    // save is in. What a missing destination must not do is let the *temporary* path go
    // unguarded, so the claim is about the same two defences one row up.
    let project = Project::new();
    let board = board(project.root());
    let elsewhere = tempfile::tempdir().expect("somewhere else");
    let victim = elsewhere.path().join("victim.txt");
    std::fs::write(&victim, "the user's own file").expect("write the victim");

    #[cfg(unix)]
    std::os::unix::fs::symlink(&victim, project.specs().join("ghost.tervin-tmp"))
        .expect("plant the link");

    // A row with no file behind it, which is what a Spec whose file was deleted looks
    // like, and what the first save of a new one would look like.
    let now = chrono::Utc::now();
    let id = SpecId::from("spec_ghost");
    board
        .save_spec(&Spec {
            id: id.clone(),
            project_root: key(project.root()),
            declared_id: None,
            slug: "ghost".to_string(),
            title: "Ghost".to_string(),
            status: SpecStatus::Draft,
            repos: Vec::new(),
            execution_mode: tervin_work::ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        })
        .expect("store the row");

    let _ = work::save_spec_text(&board, project.root(), &id, "SPEC TEXT WRITTEN BY TERVIN");
    assert_eq!(
        std::fs::read_to_string(&victim).expect("read the victim back"),
        "the user's own file",
        "a save of a Spec with no file on disk wrote through a planted temporary name"
    );
}

#[test]
fn a_specs_directory_that_is_a_link_out_of_the_project_is_refused_rather_than_followed() {
    // The slug allowlist stops a name escaping the directory. It says nothing about the
    // directory, and a cloned repository can make `.tervin/specs` a link to anywhere.
    let project = Project::new();
    let board = board(project.root());
    let elsewhere = tempfile::tempdir().expect("somewhere else");

    std::fs::remove_dir_all(project.specs()).expect("take the real directory away");
    #[cfg(unix)]
    std::os::unix::fs::symlink(elsewhere.path(), project.specs()).expect("link it out");

    let now = chrono::Utc::now();
    let id = SpecId::from("spec_linked");
    board
        .save_spec(&Spec {
            id: id.clone(),
            project_root: key(project.root()),
            declared_id: None,
            slug: "escaped".to_string(),
            title: "Escaped".to_string(),
            status: SpecStatus::Draft,
            repos: Vec::new(),
            execution_mode: tervin_work::ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        })
        .expect("store the row");

    let refused = work::save_spec_text(&board, project.root(), &id, "written through the link");
    assert!(
        refused.is_err(),
        "a save wrote into a directory that is a symlink out of the project"
    );
    assert!(
        !elsewhere.path().join("escaped.md").exists(),
        "the file landed outside the project"
    );
}

// ======================================================= finding 2: one board, many projects

#[test]
fn two_projects_that_each_hold_a_spec_of_the_same_name_are_two_specs() {
    // `paths::board_db()` is one file for the whole machine. A lookup keyed on the slug
    // alone gives the second project the first one's identity, its status and its Tasks.
    let alpha = Project::new();
    let beta = Project::new();
    let shared = tempfile::tempdir().expect("one board for the machine");
    let board = board(shared.path());

    alpha.write("design.md", SPEC);
    beta.write("design.md", SPEC);

    let in_alpha = work::list_specs(&board, alpha.root()).expect("alpha's listing");
    let in_beta = work::list_specs(&board, beta.root()).expect("beta's listing");

    assert_eq!(in_alpha.len(), 1);
    assert_eq!(in_beta.len(), 1);
    assert_ne!(
        in_alpha[0].id, in_beta[0].id,
        "two projects' design.md share one board row, so reviewing one reviews the other"
    );
    assert!(in_alpha[0]
        .path
        .starts_with(&alpha.root().display().to_string()));
    assert!(in_beta[0]
        .path
        .starts_with(&beta.root().display().to_string()));

    // And approving one must not move the other.
    let now = chrono::Utc::now();
    board
        .set_spec_status(&in_alpha[0].id, SpecStatus::Approved, now)
        .expect("approve alpha's");
    let beta_again = work::list_specs(&board, beta.root()).expect("beta again");
    assert_eq!(
        beta_again[0].status,
        SpecStatus::Draft,
        "approving one project's Spec approved another project's"
    );
}

// ================================== finding 3: a second file claiming one frontmatter id

#[test]
fn a_copy_of_a_spec_file_does_not_take_over_the_original_reviewed_state() {
    // Copy `a.md` to `b.md` keeping the frontmatter id. The adoption branch upserted by
    // that id, so merely *listing* replaced the original's slug, status and approval with
    // the copy's `Draft` values and retargeted its questions and Tasks.
    let project = Project::new();
    let board = board(project.root());
    project.write("a.md", SPEC);

    let first = work::list_specs(&board, project.root()).expect("a listing");
    assert_eq!(first.len(), 1);
    let original = first[0].id.clone();
    let now = chrono::Utc::now();
    board
        .set_spec_status(&original, SpecStatus::Approved, now)
        .expect("approve it");

    // The copy arrives, claiming the same id in its frontmatter.
    project.write("b.md", SPEC);
    let second = work::list_specs(&board, project.root()).expect("a second listing");

    assert_eq!(second.len(), 2, "both files should be listed");
    let a = second
        .iter()
        .find(|s| s.slug == "a")
        .expect("the original is still listed");
    assert_eq!(
        a.status,
        SpecStatus::Approved,
        "listing a copy reset the original's review state"
    );
    assert_eq!(a.id, original, "the original's row changed identity");
    let b = second.iter().find(|s| s.slug == "b").expect("the copy");
    assert_ne!(b.id, original, "the copy took the original's row");
}

#[test]
fn listing_a_spec_again_never_writes_over_the_review_state_it_already_has() {
    // The narrower half of the same claim, and the one an ordinary rename hit: a listing
    // is a read of the directory, and the only write it is allowed is the row that was
    // not there.
    let project = Project::new();
    let board = board(project.root());
    project.write("steady.md", SPEC);

    let first = work::list_specs(&board, project.root()).expect("a listing");
    let id = first[0].id.clone();
    let approved_at = chrono::Utc::now();
    board
        .set_spec_status(&id, SpecStatus::Approved, approved_at)
        .expect("approve it");

    for _ in 0..3 {
        work::list_specs(&board, project.root()).expect("list it again");
    }
    let row = board.spec(&id).expect("read it back").expect("the row");
    assert_eq!(row.status, SpecStatus::Approved);
    assert!(row.approved_at.is_some(), "the approval moment was erased");
}

// ============================== finding 5: a save that could not write is not still approved

#[cfg(unix)]
#[test]
fn a_save_that_could_not_write_the_file_has_already_taken_the_approval_off() {
    // R18's ordering, observed rather than argued. The approval is invalidated durably
    // first, so there is no moment where a replacement document sits on disk under a row
    // that still says Approved. Injected by making the directory unwritable, which fails
    // the replacement and nothing else.
    use std::os::unix::fs::PermissionsExt;

    let project = Project::new();
    let board = board(project.root());
    project.write("locked.md", SPEC);
    let listed = work::list_specs(&board, project.root()).expect("a listing");
    let id = listed[0].id.clone();

    let now = chrono::Utc::now();
    board
        .set_spec_status(&id, SpecStatus::Approved, now)
        .expect("approve it");

    let mode = std::fs::metadata(project.specs())
        .expect("the directory")
        .permissions()
        .mode();
    std::fs::set_permissions(project.specs(), std::fs::Permissions::from_mode(0o555))
        .expect("make it read-only");
    let refused = work::save_spec_text(&board, project.root(), &id, "a revision");
    std::fs::set_permissions(project.specs(), std::fs::Permissions::from_mode(mode))
        .expect("put it back");

    assert!(
        refused.is_err(),
        "the write into a read-only directory succeeded"
    );
    let row = board.spec(&id).expect("read it back").expect("the row");
    assert_ne!(
        row.status,
        SpecStatus::Approved,
        "the save failed and the Spec is still approved, so the next one that succeeds \
         leaves a replacement document under an approval nobody gave it"
    );
    assert_eq!(
        row.spec_hash, None,
        "the approved digest survived the invalidation"
    );
}

// ================================= finding 6: every read path is bounded, or none of them is

#[test]
fn a_file_too_large_to_read_is_not_parsed_when_it_is_selected_either() {
    // The listing names it without reading it, which is right, and then leaves the row
    // selectable. The read path had no size check and no regular-file check, so a
    // repository-controlled file was parsed in full on selection, repeatedly.
    let project = Project::new();
    let board = board(project.root());
    let body = format!(
        "## Requirements\n\nA needle in {}.\n",
        "x".repeat(block_engine::workspace_dir::MAX_MEMBER_BYTES as usize)
    );
    project.write("huge.md", &body);

    let listed = work::list_specs(&board, project.root()).expect("a listing");
    let id = listed[0].id.clone();
    let detail = work::read_spec(&board, project.root(), &id).expect("the detail");

    assert!(
        detail.summary.problem.is_some(),
        "the read path cleared the problem the listing reported"
    );
    assert_eq!(
        detail.requirements, "",
        "a file past the bound was parsed in full on selection"
    );
    assert_eq!(
        detail.text, "",
        "a file past the bound was read into the editor"
    );
}

#[cfg(unix)]
#[test]
fn a_spec_path_that_has_become_a_link_is_reported_rather_than_read() {
    // The listing skips a symlink. The read path resolved the slug and opened whatever
    // was there, so a link planted after a listing was followed on selection.
    let project = Project::new();
    let board = board(project.root());
    project.write("swap.md", SPEC);
    let listed = work::list_specs(&board, project.root()).expect("a listing");
    let id = listed[0].id.clone();

    let elsewhere = tempfile::tempdir().expect("somewhere else");
    let secret = elsewhere.path().join("secret.md");
    std::fs::write(&secret, "## Requirements\n\nNot yours.\n").expect("write it");
    std::fs::remove_file(project.specs().join("swap.md")).expect("take the real file away");
    std::os::unix::fs::symlink(&secret, project.specs().join("swap.md")).expect("the link");

    let detail = work::read_spec(&board, project.root(), &id).expect("the detail");
    assert!(
        !detail.text.contains("Not yours"),
        "the read path followed a link out of the project"
    );
    assert!(
        detail.summary.problem.is_some(),
        "a path that is not a regular file was read with nothing said"
    );
}

fn refuse_another_projects_spec(operation: &str) {
    let first = Project::new();
    let second = Project::new();
    let board = board(first.root());
    let text = format!("{SPEC}\n## Open questions\n\n- Which option?\n");
    let first_path = first.write("shared.md", &text);
    let second_path = second.write("shared.md", &text);
    let id = work::list_specs(&board, first.root()).unwrap()[0]
        .id
        .clone();
    let other_id = work::list_specs(&board, second.root()).unwrap()[0]
        .id
        .clone();
    let detail = work::read_spec(&board, first.root(), &id).unwrap();
    let question = detail.questions[0].id.clone();
    work::resolve_spec_question(&board, first.root(), &id, &question, "Reviewed option").unwrap();
    let before = board.spec(&id).unwrap().unwrap();
    let other_before = board.spec(&other_id).unwrap().unwrap();
    let questions_before = board.questions(&id).unwrap();

    // The selection is A's id while the host now points at B. Equal slugs and equal
    // bytes make accidental reads and approval succeed unless identity is checked.
    let result = match operation {
        "read" => work::read_spec(&board, second.root(), &id).map(|_| ()),
        "save" => {
            work::save_spec_text(&board, second.root(), &id, "Unreviewed replacement").map(|_| ())
        }
        "approve" => work::approve_spec(
            &board,
            second.root(),
            &id,
            block_engine::run::spec_hash(&text),
        )
        .map(|_| ()),
        "resolve" => work::resolve_spec_question(
            &board,
            second.root(),
            &id,
            &question,
            "Other project's answer",
        )
        .map(|_| ()),
        "validate" => work::validate_spec(&board, second.root(), &id).map(|_| ()),
        _ => unreachable!(),
    };
    assert!(
        result.is_err(),
        "{operation} accepted a Spec from another project"
    );
    assert_eq!(result.unwrap_err().code, "no_such_spec");
    assert_eq!(board.spec(&id).unwrap().unwrap(), before);
    assert_eq!(board.spec(&other_id).unwrap().unwrap(), other_before);
    assert_eq!(board.questions(&id).unwrap(), questions_before);
    assert_eq!(std::fs::read_to_string(first_path).unwrap(), text);
    assert_eq!(std::fs::read_to_string(second_path).unwrap(), text);
}

#[test]
fn reading_a_spec_after_switching_projects_refuses_the_previous_selection() {
    refuse_another_projects_spec("read");
}

#[test]
fn saving_a_spec_after_switching_projects_cannot_write_either_project() {
    refuse_another_projects_spec("save");
}

#[test]
fn approving_a_spec_after_switching_projects_cannot_approve_the_previous_selection() {
    refuse_another_projects_spec("approve");
}

#[test]
fn resolving_a_question_after_switching_projects_cannot_change_the_previous_spec() {
    refuse_another_projects_spec("resolve");
}

#[test]
fn validating_a_spec_after_switching_projects_refuses_the_previous_selection() {
    refuse_another_projects_spec("validate");
}

#[test]
fn resolving_a_question_cannot_mutate_another_specs_review_state() {
    let project = Project::new();
    let board = board(project.root());
    let text = format!("{SPEC}\n## Open questions\n\n- Which option?\n");
    project.write("first.md", &text);
    project.write("second.md", &text);
    let specs = work::list_specs(&board, project.root()).unwrap();
    let first = &specs[0].id;
    let second = &specs[1].id;
    let questions = board.questions(second).unwrap();
    let before = board.spec(first).unwrap().unwrap();
    let result = work::resolve_spec_question(
        &board,
        project.root(),
        first,
        &questions[0].id,
        "Wrong owner",
    );
    assert!(result.is_err(), "a Spec resolved another Spec's question");
    assert_eq!(board.questions(second).unwrap(), questions);
    assert_eq!(board.spec(first).unwrap().unwrap(), before);
}
