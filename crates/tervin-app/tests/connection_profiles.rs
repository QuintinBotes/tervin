//! Named connections, against a real database.
//!
//! Nothing here is a fixture of the storage path. Each test opens a real
//! `block_engine::Store` on a real SQLite file, writes through the same functions
//! the three IPC commands call, and — for the claim that matters — closes the
//! database and opens it again, which is what "survives a restart" means from the
//! outside. The only thing not exercised is Tauri's own dispatch, and
//! `ui/src/lib/ipc.registered.test.ts` is what holds that seam.
//!
//! The label is the point of the feature and it is asserted as such: a connection
//! named "Production (eu-west)" still runs `ssh` against the alias `prod`, because
//! the alias is what `ssh` looks up and the label is Tervin's alone.

use block_engine::Store;
use session_manager::{ConnectionProfile, SessionKind};
use tervin_app::connection_profiles::{self, STORE_KEY};

/// A database of this test's own, on disk rather than in memory.
///
/// On disk deliberately: an in-memory store cannot be closed and reopened, and
/// reopening is the whole assertion in the first test below.
struct Db {
    _dir: tempfile::TempDir,
    path: std::path::PathBuf,
}

impl Db {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("could not make a temporary directory");
        let path = dir.path().join("tervin.db");
        Self { _dir: dir, path }
    }

    fn open(&self) -> Store {
        Store::open(&self.path).expect("could not open the store")
    }
}

fn ssh_profile(id: &str, label: &str, alias: &str) -> ConnectionProfile {
    ConnectionProfile {
        id: id.to_string(),
        label: label.to_string(),
        kind: SessionKind::Ssh {
            alias: alias.to_string(),
        },
        cwd: None,
    }
}

/// The command a row previews, as the panel renders it.
fn preview(spec: &session_manager::LaunchSpec) -> String {
    std::iter::once(spec.program.clone())
        .chain(spec.args.iter().cloned())
        .collect::<Vec<_>>()
        .join(" ")
}

#[test]
fn a_named_connection_survives_a_restart_and_still_runs_its_alias() {
    let db = Db::new();
    {
        let store = db.open();
        let saved = connection_profiles::save(
            &store,
            ssh_profile("cp_1", "Production (eu-west)", "prod"),
            &[],
        )
        .expect("a well-formed connection saves");
        assert_eq!(saved.profiles.len(), 1);
    }

    // A different process, a different `Store`, the same file.
    let store = db.open();
    let loaded = connection_profiles::load(&store, &[]).expect("the list reads back");
    assert!(loaded.unreadable.is_empty(), "{:?}", loaded.unreadable);
    let row = loaded
        .profiles
        .first()
        .expect("the connection is still there");

    assert_eq!(row.profile.label, "Production (eu-west)");
    // The label is Tervin's name for it; `ssh` is still given the alias, because
    // the alias is what `~/.ssh/config` answers to. The marker option is here for
    // the same reason the whole preview is: it is part of the command, so it is
    // part of what the row shows.
    assert_eq!(
        preview(&row.spec),
        format!(
            "ssh -t -o SendEnv={} prod",
            tervin_core::SSH_INTEGRATION_MARKER
        )
    );
    assert!(row.remote, "an SSH connection reaches off this machine");
}

#[test]
fn a_saved_connection_runs_exactly_the_command_its_row_previews() {
    // The row and the launch must come from one resolution, not two: a preview
    // built one way and a spawn built another is a command the user did not agree
    // to, arriving with their approval attached.
    let db = Db::new();
    let store = db.open();
    connection_profiles::save(&store, ssh_profile("cp_1", "Build box", "build"), &[])
        .expect("saves");

    let listed = connection_profiles::load(&store, &[]).expect("reads");
    let row = listed.profiles.first().expect("one row");
    let resolved = row.profile.to_launch(&[]);
    assert_eq!(preview(&row.spec), preview(&resolved));
    assert_eq!(row.spec.program, resolved.program);
    assert_eq!(row.spec.args, resolved.args);
}

#[test]
fn a_stored_row_this_version_cannot_read_is_reported_and_left_alone() {
    // Written by a later Tervin, or edited by hand. Dropping it would make the
    // list quietly incomplete, and rewriting the list without it — which is what
    // parsing straight into `Vec<ConnectionProfile>` would do — would delete it as
    // a side effect of saving something unrelated.
    let db = Db::new();
    let store = db.open();
    let foreign = r#"[{"id":"cp_future","label":"Lab rig","kind":{"kind":"quantum"}}]"#;
    store.kv_set(STORE_KEY, foreign).expect("seeded");

    let listed = connection_profiles::load(&store, &[]).expect("reads");
    assert!(listed.profiles.is_empty(), "it must not be offered");
    let complaint = listed.unreadable.first().expect("it must be reported");
    assert!(
        complaint.contains("Lab rig"),
        "the complaint names the row: {complaint}"
    );
    assert!(
        complaint.contains("left as it is"),
        "the complaint says the row was kept: {complaint}"
    );

    // And now the part that is easy to get wrong: an unrelated save.
    connection_profiles::save(&store, ssh_profile("cp_1", "Production", "prod"), &[])
        .expect("saves alongside it");
    let after = store
        .kv_get(STORE_KEY)
        .expect("reads back")
        .expect("something is stored");
    assert!(
        after.contains("cp_future") && after.contains("Lab rig"),
        "the row this version cannot read was deleted by an unrelated save: {after}"
    );

    let listed = connection_profiles::load(&store, &[]).expect("reads");
    assert_eq!(listed.profiles.len(), 1, "the readable one is offered");
    assert_eq!(listed.unreadable.len(), 1, "the other is still reported");
}

#[test]
fn a_stored_value_that_is_not_a_list_at_all_stops_a_save_rather_than_replacing_it() {
    let db = Db::new();
    let store = db.open();
    store
        .kv_set(STORE_KEY, "{ not json at all")
        .expect("seeded");

    let refusal = connection_profiles::save(&store, ssh_profile("cp_1", "Production", "prod"), &[])
        .expect_err("saving over an unreadable value must be refused");
    assert!(
        refusal.contains("nothing was saved"),
        "the refusal says what did not happen: {refusal}"
    );
    assert_eq!(
        store.kv_get(STORE_KEY).expect("reads").as_deref(),
        Some("{ not json at all"),
        "the stored value must be exactly as it was"
    );
}

#[test]
fn renaming_a_connection_keeps_its_place_and_does_not_add_a_second_one() {
    let db = Db::new();
    let store = db.open();
    connection_profiles::save(&store, ssh_profile("cp_1", "prod", "prod"), &[]).expect("saves");
    connection_profiles::save(&store, ssh_profile("cp_2", "Build box", "build"), &[])
        .expect("saves");

    let renamed = connection_profiles::save(
        &store,
        ssh_profile("cp_1", "Production (eu-west)", "prod"),
        &[],
    )
    .expect("renames");

    let labels: Vec<&str> = renamed
        .profiles
        .iter()
        .map(|p| p.profile.label.as_str())
        .collect();
    assert_eq!(labels, ["Production (eu-west)", "Build box"]);
}

#[test]
fn a_deleted_connection_is_gone_from_the_database_and_the_others_are_not() {
    let db = Db::new();
    let store = db.open();
    connection_profiles::save(&store, ssh_profile("cp_1", "Production", "prod"), &[])
        .expect("saves");
    connection_profiles::save(&store, ssh_profile("cp_2", "Build box", "build"), &[])
        .expect("saves");

    let left = connection_profiles::delete(&store, "cp_1", &[]).expect("deletes");
    assert_eq!(left.profiles.len(), 1);
    assert_eq!(left.profiles[0].profile.label, "Build box");

    // Through a fresh handle, because the claim is about what is stored.
    let reopened = connection_profiles::load(&db.open(), &[]).expect("reads");
    assert_eq!(reopened.profiles.len(), 1);
    assert_eq!(reopened.profiles[0].profile.id, "cp_2");
}

#[test]
fn a_directory_ssh_would_ignore_never_reaches_the_database() {
    // The refusal is the feature: a directory stored here and applied nowhere is a
    // field the user filled in that does nothing, which they would only discover by
    // watching the pane open in the wrong place.
    let db = Db::new();
    let store = db.open();
    let mut profile = ssh_profile("cp_1", "Production", "prod");
    profile.cwd = Some("/Users/me/work".to_string());

    let refusal = connection_profiles::save(&store, profile, &[])
        .expect_err("a directory ssh cannot apply must be refused");
    assert!(refusal.contains("Save it without one"), "{refusal}");
    assert_eq!(
        store.kv_get(STORE_KEY).expect("reads"),
        None,
        "nothing was written"
    );
}

#[test]
fn a_saved_connection_stores_no_host_key_or_credential_of_any_kind() {
    // Tervin is not a credential vault, and this is the row that would quietly make
    // it one. What is stored is a name, a kind and an alias; everything else is
    // read from the user's own config when it is needed.
    let db = Db::new();
    let store = db.open();
    connection_profiles::save(&store, ssh_profile("cp_1", "Production", "prod"), &[])
        .expect("saves");

    let stored = store
        .kv_get(STORE_KEY)
        .expect("reads")
        .expect("something is stored")
        .to_ascii_lowercase();
    for forbidden in [
        "password",
        "passphrase",
        "identity",
        "private",
        "hostname",
        "port",
    ] {
        assert!(
            !stored.contains(forbidden),
            "a saved connection recorded {forbidden}: {stored}"
        );
    }
}
