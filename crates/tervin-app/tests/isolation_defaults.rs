//! A project's saved isolation defaults (spec 008, T033 to T037): `isolation.toml` read and
//! written for real in a temporary directory, previews composed against a real Git checkout
//! and SQLite board, and `.tervin/Dockerfile` read from disk.
//!
//! Tests that only preview read an injected `Probe`, which is what a preview reads from
//! `AppState`, and reach no daemon. Tests that submit, or that move a tag, ask the real docker
//! on this machine and return early, saying which was absent, without docker or a local
//! `alpine:3.20.3`. No test pulls an image and none starts an agent: the `start` closure stands
//! for the runtime.

#[path = "../../agent-runtime/tests/isolation_support/mod.rs"]
mod isolation_support;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;

use agent_runtime::isolation::{self, Daemon, Image, Mode, Mount, Probe};
use agent_runtime::profile::AgentProfile;
use agent_runtime::runtime::{LaunchChoice, LaunchOptions};
use tervin_app::isolation_defaults::{self, ImageSource, ProjectIsolation, Saved};
use tervin_app::work::{
    attempt_launch, create_task, preview_launch, LaunchDraft, LaunchIsolation, PreparedLaunch,
    TaskDraft,
};
use tervin_core::{binaries::Located, Isolation};

const TAG: &str = "tervin/fixture";
const IMAGE_ID: &str = "sha256:0123456789abcdef";
const SOCKET: &str = "unix:///nonexistent/tervin-fixture-docker.sock";

struct Fixture {
    dir: tempfile::TempDir,
    board: tervin_work::Store,
    ledger: block_engine::Store,
}

impl Fixture {
    fn new() -> Self {
        let f = Self {
            dir: tempfile::tempdir().unwrap(),
            board: tervin_work::Store::open_in_memory().unwrap(),
            ledger: block_engine::Store::open_in_memory().unwrap(),
        };
        std::fs::create_dir(f.repo()).unwrap();
        for args in [
            &["init", "-b", "main"][..],
            &["config", "user.name", "Fixture"],
            &["config", "user.email", "fixture@localhost"],
            &["config", "commit.gpgsign", "false"],
        ] {
            f.git(args);
        }
        std::fs::write(f.repo().join("file"), "first").unwrap();
        f.git(&["add", "file"]);
        f.git(&["commit", "-m", "first"]);
        f
    }
    fn root(&self) -> PathBuf {
        self.dir.path().canonicalize().unwrap()
    }
    fn repo(&self) -> PathBuf {
        self.root().join("repo")
    }
    fn defaults_file(&self) -> PathBuf {
        self.root().join("config").join("isolation.toml")
    }
    fn git(&self, args: &[&str]) {
        let out = Command::new("git")
            .current_dir(self.repo())
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}");
    }
    /// A Task in this project, created with `tier` as its own.
    fn draft(&self, tier: Option<Isolation>) -> LaunchDraft {
        let task = create_task(
            &self.board,
            self.repo().to_str().unwrap(),
            &TaskDraft {
                spec_id: None,
                title: "Implement launch".into(),
                body: String::new(),
                role_id: None,
                execution_mode: None,
                isolation: tier,
            },
        )
        .unwrap()
        .task;
        LaunchDraft {
            task_id: task.id.to_string(),
            profile_id: Some("fixture".into()),
            model: Some("fixture-model".into()),
            ..Default::default()
        }
    }
    fn save(&self, defaults: &ProjectIsolation) {
        isolation_defaults::save(&self.defaults_file(), &self.repo(), defaults).unwrap();
    }
    fn saved(&self) -> Saved {
        isolation_defaults::read(&self.defaults_file(), &self.repo())
    }
    /// What a launch reads about docker, with this project's saved defaults as they are now.
    fn docker(&self, probe: Probe) -> LaunchIsolation {
        LaunchIsolation {
            probe,
            records: self.root().join("containers"),
            defaults: self.saved(),
            ..Default::default()
        }
    }
    fn preview(&self, draft: &LaunchDraft, docker: &LaunchIsolation) -> PreparedLaunch {
        preview_launch(
            &self.board,
            &git_service::GitService::new(),
            &self.repo(),
            &self.root().join("trees"),
            &[profile()],
            &HashMap::from([("fixture".into(), options())]),
            draft,
            docker,
        )
        .unwrap()
    }
    fn dockerfile(&self, text: &str) -> String {
        let dir = self.repo().join(".tervin");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("Dockerfile"), text).unwrap();
        block_engine::workspace_dir::dockerfile(&self.repo())
            .unwrap()
            .unwrap()
            .digest
    }
}

fn profile() -> AgentProfile {
    serde_json::from_value(serde_json::json!({
        "id": "fixture", "name": "Fixture", "runtime_id": "fixture", "binary": "/bin/sh",
        "model": "fixture-model",
    }))
    .unwrap()
}

fn options() -> LaunchOptions {
    LaunchOptions {
        observed_termination: tervin_core::CapabilityLevel::Supported,
        models: vec![LaunchChoice::new("fixture-model", "Fixture model")],
        ..Default::default()
    }
}

fn git_available() -> bool {
    git_service::GitService::new().is_available()
}

/// A probe that found everything a container launch needs, without asking docker.
fn ready_probe() -> Probe {
    let mut probe = Probe::from_parts(
        Located::OnPath("/nonexistent/docker".into()),
        Some(Daemon {
            server_version: "29.8.2".into(),
            id: "fixture-daemon".into(),
        }),
        vec!["runc".into(), "runsc".into()],
        Some(TAG.into()),
        Some(Image {
            tag: TAG.into(),
            digest: IMAGE_ID.into(),
        }),
        None,
    )
    .at(Ok(SOCKET.into()));
    probe.agent = Some("sh".into());
    probe
}

fn tier(default_tier: Isolation) -> ProjectIsolation {
    ProjectIsolation {
        default_tier,
        image: None,
        image_id: None,
        image_source: None,
        consented_digest: None,
        extra_mounts: Vec::new(),
    }
}

fn with_image(default_tier: Isolation) -> ProjectIsolation {
    ProjectIsolation {
        image: Some(TAG.into()),
        image_id: Some(IMAGE_ID.into()),
        image_source: Some(ImageSource::Settings),
        ..tier(default_tier)
    }
}

fn container_unmet(prepared: &PreparedLaunch) -> Option<String> {
    prepared.view.isolation_options[1].unmet.clone()
}

#[test]
fn a_task_is_not_launched_on_a_profile_that_uses_a_secret_by_a_local_address() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    let mut with_secret = profile();
    with_secret.secret_addresses = vec![agent_runtime::profile::SecretAddress {
        name: "MADE_UP_TOKEN".into(),
        host: "api.example.test".into(),
        address_env: "MADE_UP_URL".into(),
    }];
    let unmet = |profile: AgentProfile| {
        preview_launch(
            &f.board,
            &git_service::GitService::new(),
            &f.repo(),
            &f.root().join("trees"),
            &[profile],
            &HashMap::from([("fixture".into(), options())]),
            &f.draft(None),
            &f.docker(ready_probe()),
        )
        .unwrap()
        .view
        .launch_unmet
    };
    assert_eq!(unmet(profile()), None);
    let said = unmet(with_secret).expect("it could be launched");
    assert!(said.contains("only a Thread you start yourself"), "{said}");
}

#[test]
fn a_saved_default_tier_is_the_one_the_next_preview_preselects() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    f.save(&with_image(Isolation::Container));
    assert_eq!(
        f.saved(),
        Saved::Read {
            defaults: with_image(Isolation::Container)
        }
    );
    let prepared = f.preview(&f.draft(None), &f.docker(ready_probe()));
    assert_eq!(prepared.view.isolation, Isolation::Container);
    assert_eq!(prepared.view.launch_unmet, None);
    assert_eq!(
        prepared.plan.as_ref().map(|p| p.tier),
        Some(Isolation::Container),
        "the preselected tier is the one the retained Plan runs"
    );
    let note = prepared.view.isolation_note.clone().expect("said");
    assert!(note.contains("saved default"), "{note}");
}

#[test]
fn a_file_in_the_repository_cannot_lower_the_tier_the_user_set_and_the_preview_says_why() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    let digest = f.dockerfile("FROM alpine:3.20.3\n");
    let consented = |default_tier| ProjectIsolation {
        image_source: Some(ImageSource::Dockerfile),
        consented_digest: Some(digest.clone()),
        ..with_image(default_tier)
    };
    // The file proposes Container; the person saved gVisor, and gVisor stands.
    f.save(&consented(Isolation::Gvisor));
    let prepared = f.preview(&f.draft(None), &f.docker(ready_probe()));
    assert_eq!(prepared.view.isolation, Isolation::Gvisor);
    let note = prepared.view.isolation_note.clone().expect("said");
    assert!(note.contains("cannot lower"), "{note}");

    // The same file raises a lower saved default, and says so.
    f.save(&consented(Isolation::Worktree));
    let prepared = f.preview(&f.draft(None), &f.docker(ready_probe()));
    assert_eq!(prepared.view.isolation, Isolation::Container);
    let note = prepared.view.isolation_note.clone().expect("said");
    assert!(
        note.contains("Raised to Container by `.tervin/Dockerfile`"),
        "{note}"
    );
}

#[test]
fn settings_may_lower_the_tier_and_a_repository_file_may_not() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    f.save(&tier(Isolation::Gvisor));
    f.save(&tier(Isolation::Worktree));
    assert_eq!(
        f.saved().defaults().map(|d| d.default_tier),
        Some(Isolation::Worktree),
        "the store keeps what Settings chose, lower or higher"
    );
    let prepared = f.preview(&f.draft(None), &f.docker(ready_probe()));
    assert_eq!(prepared.view.isolation, Isolation::Worktree);
    assert_eq!(prepared.view.isolation_note, None);

    let digest = f.dockerfile("FROM alpine:3.20.3\n");
    f.save(&ProjectIsolation {
        image_source: Some(ImageSource::Dockerfile),
        consented_digest: Some(digest),
        ..with_image(Isolation::Gvisor)
    });
    let prepared = f.preview(
        &f.draft(Some(Isolation::Worktree)),
        &f.docker(ready_probe()),
    );
    // The Task's own Worktree and the file's Container are both below the saved gVisor.
    assert_eq!(prepared.view.isolation, Isolation::Gvisor);
}

#[test]
fn an_image_named_by_an_unconsented_file_is_not_used() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    f.dockerfile("FROM alpine:3.20.3\n");
    f.save(&ProjectIsolation {
        image_source: Some(ImageSource::Dockerfile),
        consented_digest: None,
        ..with_image(Isolation::Container)
    });
    let prepared = f.preview(&f.draft(None), &f.docker(ready_probe()));
    let unmet = container_unmet(&prepared).expect("refused");
    assert!(unmet.contains("has not been consented to"), "{unmet}");
    assert!(prepared.plan.is_none(), "nothing runs the image");
    // Nor is a tier raised by a file nobody consented to.
    assert_eq!(prepared.view.isolation, Isolation::Container);
    f.save(&ProjectIsolation {
        image_source: Some(ImageSource::Dockerfile),
        ..with_image(Isolation::Worktree)
    });
    let prepared = f.preview(&f.draft(None), &f.docker(ready_probe()));
    assert_eq!(prepared.view.isolation, Isolation::Worktree);
}

#[test]
fn consent_is_to_the_files_bytes_and_a_changed_file_needs_it_again() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    let digest = f.dockerfile("FROM alpine:3.20.3\n");
    f.save(&ProjectIsolation {
        image_source: Some(ImageSource::Dockerfile),
        consented_digest: Some(digest),
        ..with_image(Isolation::Container)
    });
    let prepared = f.preview(&f.draft(None), &f.docker(ready_probe()));
    assert_eq!(container_unmet(&prepared), None);
    assert_eq!(prepared.plan.as_ref().unwrap().image.digest, IMAGE_ID);

    f.dockerfile("FROM alpine:3.20.3\nRUN echo changed\n");
    let prepared = f.preview(&f.draft(None), &f.docker(ready_probe()));
    let unmet = container_unmet(&prepared).expect("refused");
    assert!(unmet.contains("changed after you consented"), "{unmet}");
    assert!(prepared.plan.is_none());
}

#[test]
fn a_missing_defaults_file_is_no_defaults_and_an_unreadable_one_is_not() {
    if !git_available() {
        return;
    }
    // The Task's own tier is Container, so "no defaults" is visible as Container rather
    // than as the Worktree an absence would otherwise be confused with. With no image saved
    // for this project, the image the probe was read for is not its own to run.
    let f = Fixture::new();
    assert_eq!(f.saved(), Saved::Absent, "no file is no defaults");
    let prepared = f.preview(
        &f.draft(Some(Isolation::Container)),
        &f.docker(ready_probe()),
    );
    assert_eq!(prepared.view.isolation, Isolation::Container);
    assert_eq!(
        prepared.view.launch_unmet.as_deref(),
        Some(isolation::NO_IMAGE)
    );
    assert!(prepared.plan.is_none());

    let other = tempfile::tempdir().unwrap();
    isolation_defaults::save(&f.defaults_file(), other.path(), &tier(Isolation::Gvisor)).unwrap();
    assert_eq!(
        f.saved(),
        Saved::Absent,
        "another project's table is not this one's"
    );

    use std::os::unix::fs::PermissionsExt;
    type Spoil<'a> = &'a dyn Fn(&Path);
    let unreadable: [(&str, Spoil); 3] = [
        ("not valid TOML", &|p| {
            std::fs::write(p, "[[[ not toml").unwrap()
        }),
        ("a mode-000 file", &|p| {
            std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o000)).unwrap()
        }),
        ("a tier word that is none", &|p| {
            let key = f.repo().display().to_string();
            std::fs::write(p, format!("[{key:?}]\ndefault_tier = \"sandbox\"\n")).unwrap()
        }),
    ];
    for (what, spoil) in unreadable {
        f.save(&tier(Isolation::Container));
        spoil(&f.defaults_file());
        let saved = f.saved();
        assert!(matches!(saved, Saved::Unusable { .. }), "{what}: {saved:?}");
        let prepared = f.preview(&f.draft(None), &f.docker(ready_probe()));
        let unmet = prepared.view.launch_unmet.clone().expect(what);
        assert!(
            unmet.contains(&f.defaults_file().display().to_string())
                && unmet.contains("could not be read"),
            "{what}: {unmet}"
        );
        assert!(prepared.plan.is_none(), "{what}");
        std::fs::set_permissions(f.defaults_file(), std::fs::Permissions::from_mode(0o600))
            .unwrap();
        std::fs::remove_file(f.defaults_file()).unwrap();
    }
}

#[test]
fn a_tier_chosen_in_the_modal_launches_when_the_defaults_cannot_be_read_and_the_preview_says_so() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    std::fs::create_dir_all(f.defaults_file().parent().unwrap()).unwrap();
    std::fs::write(f.defaults_file(), "[[[ not toml").unwrap();
    let mut draft = f.draft(None);
    draft.isolation = Some(Isolation::Worktree);
    let prepared = f.preview(&draft, &f.docker(ready_probe()));
    assert_eq!(prepared.view.isolation, Isolation::Worktree);
    assert_eq!(prepared.view.launch_unmet, None);
    let note = prepared.view.isolation_note.clone().expect("said");
    assert!(note.contains("could not be read"), "{note}");
}

#[test]
fn two_saves_in_one_process_keep_both_projects_and_never_leave_a_partial_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("isolation.toml");
    let roots: Vec<_> = (0..2).map(|_| tempfile::tempdir().unwrap()).collect();
    const SAVES: usize = 100;
    std::thread::scope(|scope| {
        for root in &roots {
            let path = &path;
            scope.spawn(move || {
                for n in 0..SAVES {
                    let tier = if n % 2 == 0 {
                        Isolation::Container
                    } else {
                        Isolation::Gvisor
                    };
                    isolation_defaults::save(path, root.path(), &self::tier(tier)).unwrap();
                    let read = isolation_defaults::read(path, root.path());
                    assert_eq!(
                        read.defaults().map(|d| d.default_tier),
                        Some(tier),
                        "{read:?}"
                    );
                }
            });
        }
    });
    for root in &roots {
        // The last of a hundred alternating saves is the odd one.
        assert_eq!(
            isolation_defaults::read(&path, root.path()),
            Saved::Read {
                defaults: tier(Isolation::Gvisor)
            }
        );
    }
}

#[test]
fn a_defaults_file_that_is_a_link_is_neither_read_nor_written_through() {
    if !git_available() {
        return;
    }
    // The wave 1 code review's input: `isolation.toml` is a link to the owner's own
    // `notes.toml`, which holds valid TOML, and then the save from finding 1.
    let f = Fixture::new();
    let owner = f.root().join("owner");
    std::fs::create_dir(&owner).unwrap();
    let notes = owner.join("notes.toml");
    let theirs = format!(
        "[{:?}]\ndefault_tier = \"gvisor\"\n",
        f.repo().display().to_string()
    );
    std::fs::write(&notes, &theirs).unwrap();
    std::fs::create_dir_all(f.defaults_file().parent().unwrap()).unwrap();
    std::os::unix::fs::symlink(&notes, f.defaults_file()).unwrap();

    let saved = f.saved();
    let Saved::Unusable { reason, .. } = &saved else {
        panic!("the link's target was read as this project's defaults: {saved:?}");
    };
    assert!(reason.contains("symbolic link"), "{reason}");

    let refused = save_defaults(
        &f.defaults_file(),
        &f.repo(),
        &IsolationDefaultsDraft {
            default_tier: Isolation::Container,
            image: None,
            image_source: None,
            extra_mounts: Vec::new(),
            consented_digest: None,
        },
        &ready_probe(),
    )
    .expect_err("the save was written through the link");
    assert_eq!(refused.code, "defaults_unsaved");
    assert_eq!(std::fs::read_to_string(&notes).unwrap(), theirs);
    assert!(std::fs::symlink_metadata(f.defaults_file())
        .unwrap()
        .file_type()
        .is_symlink());
    assert_eq!(
        std::fs::read_dir(&owner).unwrap().count(),
        1,
        "something was left beside the link's target"
    );
}

#[test]
fn the_project_is_the_canonical_root_whatever_spelling_reached_it() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    let link = f.root().join("spelled-otherwise");
    std::os::unix::fs::symlink(f.repo(), &link).unwrap();
    isolation_defaults::save(&f.defaults_file(), &link, &tier(Isolation::Container)).unwrap();
    assert_eq!(
        f.saved().defaults().map(|d| d.default_tier),
        Some(Isolation::Container)
    );
    let text = std::fs::read_to_string(f.defaults_file()).unwrap();
    let table: toml::Table = text.parse().unwrap();
    assert_eq!(
        table.keys().collect::<Vec<_>>(),
        vec![&f.repo().display().to_string()],
        "one table, under the canonical root"
    );
}

#[test]
fn a_tag_that_moved_since_the_image_was_chosen_refuses_the_launch() {
    if !git_available() {
        return;
    }
    let Some((docker, _)) = isolation_support::docker_with("alpine:3.20.3") else {
        return;
    };
    let (Some(a), Some(b)) = (
        isolation_support::BuiltImage::new(&docker, "chosen", &[("one", "echo one")], None),
        isolation_support::BuiltImage::new(&docker, "moved", &[("two", "echo two")], None),
    ) else {
        return;
    };
    let tag = format!("tervin-test-moving-{}", std::process::id());
    let retag = |to: &str| {
        let out = docker.command().args(["tag", to, &tag]).output().unwrap();
        assert!(out.status.success(), "docker tag");
    };
    struct Untag(isolation::Docker, String);
    impl Drop for Untag {
        fn drop(&mut self) {
            let _ = self.0.command().args(["image", "rm", &self.1]).output();
        }
    }
    let _untag = Untag(docker.clone(), tag.clone());
    let probe_for = || {
        isolation::probe_with(
            tervin_core::binaries::locate("docker"),
            &|name| std::env::var_os(name),
            Some(&tag),
            None,
            std::time::Instant::now() + isolation::READ_DEADLINE,
        )
    };

    let f = Fixture::new();
    retag(&a.tag);
    f.save(&ProjectIsolation {
        image: Some(tag.clone()),
        image_id: Some(a.image.digest.clone()),
        ..with_image(Isolation::Container)
    });
    let prepared = f.preview(&f.draft(None), &f.docker(probe_for()));
    assert_eq!(container_unmet(&prepared), None);
    assert_eq!(prepared.plan.as_ref().unwrap().image.digest, a.image.digest);

    retag(&b.tag);
    let prepared = f.preview(&f.draft(None), &f.docker(probe_for()));
    let unmet = container_unmet(&prepared).expect("refused");
    assert!(unmet.contains("now names a different image"), "{unmet}");
    assert!(prepared.plan.is_none(), "neither image is run");
}

/// Submit and hand back the `LaunchConfig` the runtime was given, or the refusal.
fn submit(
    f: &Fixture,
    prepared: &PreparedLaunch,
    docker: &LaunchIsolation,
) -> Result<agent_runtime::runtime::LaunchConfig, tervin_app::commands::CommandError> {
    let mut seen = None;
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        prepared,
        &options(),
        docker,
        |config| {
            seen = Some(config);
            Ok(())
        },
    )?;
    Ok(seen.expect("the runtime was not called"))
}

/// The real docker on this machine, probed for `tag` as Settings would, or `None`.
fn real(tag: &str) -> Option<Probe> {
    isolation_support::docker_with(tag)?;
    Some(isolation::probe_with(
        tervin_core::binaries::locate("docker"),
        &|name| std::env::var_os(name),
        Some(tag),
        None,
        std::time::Instant::now() + isolation::READ_DEADLINE,
    ))
}

#[test]
fn defaults_saved_after_the_preview_do_not_change_what_the_launch_runs() {
    if !git_available() {
        return;
    }
    let (Some(alpine), Some(hello)) = (real("alpine:3.20.3"), real("hello-world:linux")) else {
        return;
    };
    let f = Fixture::new();
    let chosen = |probe: &Probe| ProjectIsolation {
        image: probe.requested_image.clone(),
        image_id: probe.image.as_ref().map(|i| i.digest.clone()),
        ..with_image(Isolation::Container)
    };
    f.save(&chosen(&alpine));
    let prepared = f.preview(&f.draft(None), &f.docker(alpine.clone()));
    let mounts = prepared.plan.as_ref().expect("a Plan").mounts.clone();

    // Another image and an extra mount saved after the preview, and read by a later probe.
    let extra = tempfile::tempdir().unwrap();
    f.save(&ProjectIsolation {
        extra_mounts: vec![Mount::same_path(
            extra.path().canonicalize().unwrap(),
            Mode::Ro,
        )],
        ..chosen(&hello)
    });
    let config = submit(&f, &prepared, &f.docker(hello)).expect("launched");
    let args = config.extra_args.join(" ");
    let alpine_id = &alpine.image.as_ref().unwrap().digest;
    assert!(args.contains(alpine_id.as_str()), "{args}");
    assert!(!args.contains(&extra.path().canonicalize().unwrap().display().to_string()));
    assert_eq!(prepared.plan.as_ref().unwrap().mounts, mounts);
}

#[test]
fn a_mount_source_that_moved_after_the_preview_is_refused() {
    if !git_available() {
        return;
    }
    let Some(alpine) = real("alpine:3.20.3") else {
        return;
    };
    let f = Fixture::new();
    let (first, second) = (f.root().join("first"), f.root().join("second"));
    std::fs::create_dir(&first).unwrap();
    std::fs::create_dir(&second).unwrap();
    let link = f.root().join("data");
    std::os::unix::fs::symlink(&first, &link).unwrap();
    f.save(&ProjectIsolation {
        image: alpine.requested_image.clone(),
        image_id: alpine.image.as_ref().map(|i| i.digest.clone()),
        extra_mounts: vec![Mount {
            host: link.clone(),
            guest: "/data".into(),
            mode: Mode::Ro,
        }],
        ..with_image(Isolation::Container)
    });
    let docker = f.docker(alpine);
    let prepared = f.preview(&f.draft(None), &docker);
    let plan = prepared.plan.as_ref().expect("a Plan");
    assert_eq!(
        plan.mounts[1].host, first,
        "the canonical source is mounted"
    );
    assert_eq!(plan.mounts[1].guest, PathBuf::from("/data"));
    assert!(prepared
        .view
        .mounts
        .join("\n")
        .contains("/data (read-only)"));

    std::fs::remove_file(&link).unwrap();
    std::os::unix::fs::symlink(&second, &link).unwrap();
    let error = submit(&f, &prepared, &docker).expect_err("refused");
    assert_eq!(error.code, "stale_preview");
    assert!(
        error.message.contains(&link.display().to_string()),
        "{}",
        error.message
    );
}

#[test]
fn no_mount_reaches_a_claude_config_location_by_any_spelling() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    let home = f.root().join("home");
    let named = f.root().join("named-config");
    for dir in [
        home.join(".claude/projects"),
        named.clone(),
        home.join(".claude-other"),
    ] {
        std::fs::create_dir_all(dir).unwrap();
    }
    std::fs::write(home.join(".claude.json"), "{}").unwrap();
    let link = f.root().join("innocent");
    std::os::unix::fs::symlink(home.join(".claude"), &link).unwrap();
    let docker_with = |extra: &Path| {
        f.save(&ProjectIsolation {
            extra_mounts: vec![Mount {
                host: extra.to_path_buf(),
                guest: "/extra".into(),
                mode: Mode::Ro,
            }],
            ..with_image(Isolation::Container)
        });
        LaunchIsolation {
            config_locations: isolation::claude_config_locations(&home, [named.clone()]),
            ..f.docker(ready_probe())
        }
    };
    let refused = [
        home.join(".claude"),
        home.join(".claude/projects"),
        link,
        home.join(".claude.json"),
        home.clone(),
        PathBuf::from("/"),
        named.clone(),
    ];
    for extra in refused {
        let prepared = f.preview(&f.draft(None), &docker_with(&extra));
        let unmet = container_unmet(&prepared).unwrap_or_default();
        assert!(
            unmet.contains("Claude configuration location"),
            "{extra:?}: {unmet}"
        );
        assert!(prepared.plan.is_none(), "{extra:?}");
    }
    let prepared = f.preview(&f.draft(None), &docker_with(&home.join(".claude-other")));
    assert_eq!(
        container_unmet(&prepared),
        None,
        "beside ~/.claude is not under it"
    );

    // A socket is allowed, and named as widening reach.
    let socket = f.root().join("agent.sock");
    let _listener = std::os::unix::net::UnixListener::bind(&socket).unwrap();
    let prepared = f.preview(&f.draft(None), &docker_with(&socket));
    let widened = prepared.view.isolation_detail.expect("a detail").widened;
    assert!(
        widened.iter().any(|w| w.contains("Unix socket")),
        "{widened:?}"
    );
}

#[test]
fn no_extra_mount_gives_the_container_the_repositorys_git_directory() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    let git_dir = f.repo().join(".git");
    let beside = f.root().join("beside");
    std::fs::create_dir_all(&beside).unwrap();
    let link = f.root().join("innocent");
    std::os::unix::fs::symlink(&git_dir, &link).unwrap();
    let docker_with = |extra: &Path| {
        f.save(&ProjectIsolation {
            extra_mounts: vec![Mount::same_path(extra.to_path_buf(), Mode::Rw)],
            ..with_image(Isolation::Container)
        });
        f.docker(ready_probe())
    };
    // #551: the same guest path, read-write, so an agent could rewrite history and hooks.
    for extra in [
        git_dir.clone(),
        git_dir.join("hooks"),
        link,
        f.repo(),
        f.root(),
    ] {
        let prepared = f.preview(&f.draft(None), &docker_with(&extra));
        let unmet = container_unmet(&prepared).unwrap_or_default();
        assert!(unmet.contains("git directory"), "{extra:?}: {unmet}");
        assert!(prepared.plan.is_none(), "{extra:?}");
    }
    let prepared = f.preview(&f.draft(None), &docker_with(&beside));
    assert_eq!(container_unmet(&prepared), None, "beside the repository");
}

// ------------------------------------------------------------ the two commands (T036)

use tervin_app::work::{
    dockerfile_shown, keep_observations, read_docker, save_defaults, DockerfileShown,
    IsolationDefaultsDraft, ProbeAction,
};

/// A stand-in `docker` that appends each call to `calls.log` beside it and answers as a docker
/// whose default endpoint is a real socket in `dir`. Its `run` exits 0, which an observation
/// reads as a check that did not reach its end.
fn stand_in(dir: &Path) -> (std::os::unix::net::UnixListener, PathBuf) {
    use std::os::unix::fs::PermissionsExt;
    let socket = dir.join("d.sock");
    let listener = std::os::unix::net::UnixListener::bind(&socket).unwrap();
    let path = dir.join("docker");
    std::fs::write(
        &path,
        format!(
            "#!/bin/sh\necho \"$*\" >> '{log}'\ncase \"$*\" in\n\
             *'context inspect'*) echo 'unix://{socket}' ;;\n\
             *'info --format json'*) echo '{{\"ServerVersion\":\"29.8.2\",\"ID\":\"daemon-a\",\"Runtimes\":{{\"runc\":{{}}}}}}' ;;\n\
             *'image inspect'*) echo '{IMAGE_ID}' ;;\n\
             *' run '*) echo 'agent 1.0' ;;\n\
             esac\n",
            log = dir.join("calls.log").display(),
            socket = socket.display(),
        ),
    )
    .unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    (listener, path)
}

fn calls(dir: &Path) -> Vec<String> {
    std::fs::read_to_string(dir.join("calls.log"))
        .unwrap_or_default()
        .lines()
        .map(String::from)
        .collect()
}

fn agent_profile(id: &str, runtime: &str, binary: &str) -> AgentProfile {
    serde_json::from_value(serde_json::json!({
        "id": id, "name": id, "runtime_id": runtime, "binary": binary,
        "model": "fixture-model",
    }))
    .unwrap()
}

#[test]
fn settings_reading_the_probe_starts_no_container() {
    let dir = tempfile::tempdir().unwrap();
    let (_socket, docker) = stand_in(dir.path());
    let saved = Saved::Read {
        defaults: with_image(Isolation::Container),
    };
    let (probe, observed) = read_docker(&ProbeAction::Read, &[profile()], &saved, |i, a, d| {
        isolation::probe_with(Located::OnPath(docker.clone()), &|_| None, i, a, d)
    })
    .unwrap();
    assert!(observed.is_empty());
    assert_eq!(
        probe.requested_image.as_deref(),
        Some(TAG),
        "the saved image is the one asked about"
    );
    let made = calls(dir.path());
    assert!(
        made.iter().any(|c| c.contains("image inspect")),
        "{made:#?}"
    );
    assert!(
        !made
            .iter()
            .any(|c| c.contains(" run ") || c.contains("rm -f")),
        "a read started a container: {made:#?}"
    );
}

#[test]
fn a_check_for_one_agent_does_not_stand_for_another() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    let dir = tempfile::tempdir().unwrap();
    let (_socket, docker) = stand_in(dir.path());
    // Real executables, so each profile resolves and the preview reaches its Plan.
    let agents = tempfile::tempdir().unwrap();
    let agent = |name: &str| {
        use std::os::unix::fs::PermissionsExt;
        let path = agents.path().join(name);
        std::fs::write(
            &path,
            "#!/bin/sh
",
        )
        .unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path.display().to_string()
    };
    let profiles = [
        agent_profile("checked", "fixture", &agent("aa")),
        agent_profile("other", "fixture", &agent("bb")),
        agent_profile("work", "claude-code", &agent("claude-work")),
    ];
    let saved = Saved::Read {
        defaults: with_image(Isolation::Container),
    };
    let probe = |i: Option<&str>, a: Option<&str>, d| {
        isolation::probe_with(Located::OnPath(docker.clone()), &|_| None, i, a, d)
    };
    for (id, code) in [("work", "held_back"), ("nobody", "no_profile")] {
        let action = ProbeAction::CheckImage {
            profile_id: id.into(),
        };
        let error = read_docker(&action, &profiles, &saved, probe).unwrap_err();
        assert_eq!(error.code, code, "{id}");
    }
    assert!(
        !calls(dir.path()).iter().any(|c| c.contains(" run ")),
        "a refused check started a container"
    );

    let action = ProbeAction::CheckImage {
        profile_id: "checked".into(),
    };
    let (probe, observed) = read_docker(&action, &profiles, &saved, probe).unwrap();
    assert_eq!(
        observed.len(),
        1,
        "Container only: the stand-in lists no runsc"
    );
    assert_eq!(observed[0].agent, "aa");
    let mut held = LaunchIsolation {
        probe,
        records: f.root().join("containers"),
        defaults: saved,
        ..Default::default()
    };
    keep_observations(&mut held.observations, observed.clone());
    keep_observations(&mut held.observations, observed);
    assert_eq!(
        held.observations.len(),
        1,
        "a second check replaces the first"
    );

    let preview_as = |id: &str| {
        let mut draft = f.draft(Some(Isolation::Container));
        draft.profile_id = Some(id.into());
        preview_launch(
            &f.board,
            &git_service::GitService::new(),
            &f.repo(),
            &f.root().join("trees"),
            &profiles,
            &HashMap::from([("fixture".into(), options())]),
            &draft,
            &held,
        )
        .unwrap()
        .view
        .isolation_detail
        .expect("a container preview")
    };
    let checked = preview_as("checked");
    assert_eq!(
        checked.evidence.map(|e| e.check).as_deref(),
        Some("observe")
    );
    let other = preview_as("other");
    assert_eq!(other.evidence, None, "aa's check is not bb's");
    let note = other.level.note().unwrap_or_default().to_string();
    assert!(
        note.contains("not yet checked for bb in this image"),
        "{note}"
    );
}

fn draft_of(digest: Option<String>, image: Option<&str>) -> IsolationDefaultsDraft {
    IsolationDefaultsDraft {
        default_tier: Isolation::Container,
        image: image.map(String::from),
        image_source: Some(if digest.is_some() {
            ImageSource::Dockerfile
        } else {
            ImageSource::Settings
        }),
        extra_mounts: Vec::new(),
        consented_digest: digest,
    }
}

#[test]
fn a_save_whose_file_changed_after_it_was_shown_is_refused_and_stores_nothing() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    let shown = f.dockerfile("FROM alpine:3.20.3\n");
    let now = f.dockerfile("FROM alpine:3.20.3\nRUN echo swapped\n");
    let error = save_defaults(
        &f.defaults_file(),
        &f.repo(),
        &draft_of(Some(shown), None),
        &ready_probe(),
    )
    .unwrap_err();
    assert_eq!(error.code, "consent_stale");
    assert!(!f.defaults_file().exists(), "nothing was stored");

    let mut unconsented = draft_of(None, None);
    unconsented.image_source = Some(ImageSource::Dockerfile);
    let error =
        save_defaults(&f.defaults_file(), &f.repo(), &unconsented, &ready_probe()).unwrap_err();
    assert_eq!(error.code, "consent_required");
    assert!(!f.defaults_file().exists(), "nothing was stored");

    // A tag docker cannot answer for is not saved either: there is no id to pin.
    let error = save_defaults(
        &f.defaults_file(),
        &f.repo(),
        &draft_of(None, Some(TAG)),
        &ready_probe(),
    )
    .unwrap_err();
    assert_eq!(error.code, "no_image");
    assert!(!f.defaults_file().exists(), "nothing was stored");

    save_defaults(
        &f.defaults_file(),
        &f.repo(),
        &draft_of(Some(now.clone()), None),
        &ready_probe(),
    )
    .unwrap();
    assert_eq!(
        f.saved()
            .defaults()
            .and_then(|d| d.consented_digest.clone()),
        Some(now)
    );
}

#[test]
fn settings_shows_the_text_a_consent_is_to_and_says_why_when_it_cannot() {
    if !git_available() {
        return;
    }
    let f = Fixture::new();
    assert_eq!(dockerfile_shown(&f.repo()), None);
    let text = "FROM alpine:3.20.3\nRUN echo hello\n";
    let digest = f.dockerfile(text);
    assert_eq!(
        dockerfile_shown(&f.repo()),
        Some(DockerfileShown::Read {
            text: text.into(),
            digest: digest.clone()
        })
    );
    // The digest it was shown with is the one a save accepts.
    save_defaults(
        &f.defaults_file(),
        &f.repo(),
        &draft_of(Some(digest), None),
        &ready_probe(),
    )
    .unwrap();

    std::fs::remove_file(f.repo().join(".tervin/Dockerfile")).unwrap();
    std::fs::write(f.repo().join("secret"), "not for the window").unwrap();
    std::os::unix::fs::symlink(f.repo().join("secret"), f.repo().join(".tervin/Dockerfile"))
        .unwrap();
    let Some(DockerfileShown::Unusable { reason }) = dockerfile_shown(&f.repo()) else {
        panic!("a link out of .tervin/ was read");
    };
    assert!(reason.contains("points outside .tervin/"), "{reason}");
}

#[test]
fn a_saved_image_is_pinned_by_the_id_docker_printed_when_it_was_chosen() {
    if !git_available() {
        return;
    }
    let Some(alpine) = real("alpine:3.20.3") else {
        return;
    };
    let f = Fixture::new();
    let saved = save_defaults(
        &f.defaults_file(),
        &f.repo(),
        &draft_of(None, Some("alpine:3.20.3")),
        &alpine,
    )
    .unwrap();
    assert_eq!(saved.image_id, alpine.image.map(|i| i.digest));
    assert_eq!(f.saved(), Saved::Read { defaults: saved });
    for flag in ["--help", "two words"] {
        let error = save_defaults(
            &f.defaults_file(),
            &f.repo(),
            &draft_of(None, Some(flag)),
            &ready_probe(),
        )
        .unwrap_err();
        assert_eq!(error.code, "image_name", "{flag}");
    }
}
