//! Spec-kit's features as the Specs view lists them (spec 001).

use std::path::Path;
use tervin_app::{speckit, work};
use tervin_work::{SpecId, Store};

/// A project with one filled-in feature that has a plan, and one that is a template.
fn project() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    write(
        dir.path(),
        "specs/002-payments/spec.md",
        "# Feature Specification: Payments\n\n**Status**: Draft\n\n## Requirements\n\n\
         - **FR-001**: It MUST retry. [NEEDS CLARIFICATION: how often?]\n\n\
         ## Success Criteria\n\n- **SC-001**: No charge is made twice.\n\
         - **SC-002**: A refusal is drawn.\n",
    );
    write(dir.path(), "specs/002-payments/plan.md", "# Plan\n");
    write(
        dir.path(),
        "specs/001-empty/spec.md",
        include_str!("../../block-engine/tests/fixtures/speckit/001-unfilled/spec.md"),
    );
    write(dir.path(), "specs/notes/spec.md", "# Not a feature\n");
    std::fs::create_dir_all(dir.path().join("specs/003-no-spec")).unwrap();
    dir
}

fn write(root: &Path, name: &str, text: &str) {
    let path = root.join(name);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

#[test]
fn every_feature_with_a_spec_is_listed_with_what_its_directory_holds() {
    let dir = project();
    let listed = speckit::list(dir.path());
    let slugs: Vec<_> = listed.iter().map(|spec| spec.slug.as_str()).collect();
    assert_eq!(slugs, ["001-empty", "002-payments"]);

    let payments = &listed[1];
    assert_eq!(payments.id.as_str(), "speckit:002-payments");
    assert_eq!(payments.title, "Payments");
    assert_eq!(payments.open_questions, 1);
    assert_eq!((payments.criteria_met, payments.criteria_total), (0, 2));
    let facts = payments.speckit.as_ref().unwrap();
    assert_eq!(facts.status.as_deref(), Some("Draft"));
    assert_eq!(
        (facts.plan, facts.tasks, facts.checklists),
        (true, false, false)
    );
}

#[test]
fn a_feature_reads_its_criteria_and_questions_and_says_when_it_is_a_template() {
    let dir = project();
    let read = speckit::read(dir.path(), "002-payments").unwrap();
    assert_eq!(read.criteria[0].text, "SC-001: No charge is made twice.");
    assert_eq!(read.questions[0].text, "how often?");
    assert!(read.findings.is_empty());

    let template = speckit::read(dir.path(), "001-empty").unwrap();
    assert!(template.findings[0]
        .message
        .starts_with("Template not filled in"));
}

#[test]
fn a_link_anywhere_on_the_way_is_not_followed() {
    let dir = project();
    let outside = tempfile::tempdir().unwrap();
    write(outside.path(), "spec.md", "# Secret\n");
    std::os::unix::fs::symlink(outside.path(), dir.path().join("specs/004-linked")).unwrap();
    std::fs::create_dir(dir.path().join("specs/005-inner")).unwrap();
    std::os::unix::fs::symlink(
        outside.path().join("spec.md"),
        dir.path().join("specs/005-inner/spec.md"),
    )
    .unwrap();
    std::os::unix::fs::symlink(
        outside.path().join("spec.md"),
        dir.path().join("specs/002-payments/tasks.md"),
    )
    .unwrap();

    let listed = speckit::list(dir.path());
    assert_eq!(listed.len(), 2, "{listed:?}");
    assert!(
        !listed[1].speckit.as_ref().unwrap().tasks,
        "a linked tasks.md was counted"
    );
    assert!(speckit::read(dir.path(), "004-linked").is_err());

    let linked = tempfile::tempdir().unwrap();
    std::os::unix::fs::symlink(dir.path().join("specs"), linked.path().join("specs")).unwrap();
    assert!(speckit::list(linked.path()).is_empty());
}

#[test]
fn an_id_names_a_feature_only_where_it_is_a_features_name() {
    assert_eq!(
        speckit::feature_of("speckit:002-payments").as_deref(),
        Some("002-payments")
    );
    for id in [
        "speckit:../../etc",
        "speckit:002-a/../b",
        "speckit:",
        "spec_1",
    ] {
        assert_eq!(speckit::feature_of(id), None, "{id}");
    }
}

#[test]
fn nothing_that_writes_a_spec_takes_a_spec_kit_feature() {
    let dir = project();
    let board = Store::open_in_memory().unwrap();
    let id = SpecId::from_external("speckit:002-payments");
    let refusals = [
        work::save_spec_text(&board, dir.path(), &id, "x").map(drop),
        work::approve_spec(&board, dir.path(), &id, "x".into()).map(drop),
        work::resolve_spec_question(&board, dir.path(), &id, "marker-0", "x").map(drop),
    ];
    for refused in refusals {
        assert_eq!(refused.unwrap_err().code, "speckit_spec");
    }
}
