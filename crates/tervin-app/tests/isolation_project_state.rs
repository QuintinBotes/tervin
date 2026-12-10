//! A project's isolation defaults as the window's own state carries them (wave 1 code
//! review, round 1, findings 1 and 4): an `AppState` on a home directory of the test's own, a
//! real Git repository opened as its project, `isolation.toml` written by the save the
//! Settings command runs, the probe read as `isolation_probe` reads it into `AppState`, and
//! every launch assembled by `launch_isolation`, the one function the preview and submit
//! commands call. No `LaunchIsolation` is written by hand here: a fixture that supplies the
//! defaults itself is what hid finding 1.
//!
//! Docker is a stand-in script that answers as one through a real socket, because no test
//! here may depend on a daemon answering. Nothing it prints is read as an observation of a
//! container, and no capability is claimed from it.

mod throwaway_home;

use std::collections::HashMap;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard};

use agent_runtime::isolation::{self, Mode, Mount};
use agent_runtime::profile::AgentProfile;
use agent_runtime::runtime::{LaunchChoice, LaunchConfig, LaunchOptions};
use tervin_app::commands::open_project;
use tervin_app::isolation_defaults::{self, ImageSource};
use tervin_app::state::AppState;
use tervin_app::work::{
    attempt_launch, create_task, launch_isolation, preview_launch, read_docker, save_defaults,
    save_project_defaults, IsolationDefaultsDraft, LaunchDraft, PreparedLaunch, ProbeAction,
    TaskDraft,
};
use tervin_core::{binaries::Located, Isolation};

const TAG: &str = "tervin/fixture";
/// The id the stand-in prints for any image, and the one a save pins.
const CHOSEN: &str = "sha256:1111111111111111";
/// The id it prints once the tag has moved.
const MOVED: &str = "sha256:2222222222222222";

/// One test at a time: `HOME` is process-wide, and `AppState::new` reads it.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    // A poisoned lock only means an earlier test panicked holding it; the next one sets
    // `HOME` itself before touching anything.
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// Application state on a home directory of this test's own, which comes back with it.
fn app_state() -> (Arc<AppState>, crate::throwaway_home::ThrowawayHome) {
    let home = crate::throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    (AppState::new().expect("application state"), home)
}

fn git(dir: &Path, args: &[&str]) {
    let out = Command::new("git")
        .current_dir(dir)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}");
}

/// A real repository with one commit, canonical, at `<home>/<name>`.
fn repo(home: &Path, name: &str) -> PathBuf {
    let root = home.join(name);
    std::fs::create_dir(&root).unwrap();
    for args in [
        &["init", "-b", "main"][..],
        &["config", "user.name", "Fixture"],
        &["config", "user.email", "fixture@localhost"],
        &["config", "commit.gpgsign", "false"],
    ] {
        git(&root, args);
    }
    std::fs::write(root.join("file"), "first").unwrap();
    git(&root, &["add", "file"]);
    git(&root, &["commit", "-m", "first"]);
    root.canonicalize().unwrap()
}

/// A stand-in `docker` whose default endpoint is a real socket in `dir`, answering as daemon
/// `daemon-a`. `image inspect` prints [`CHOSEN`], or [`MOVED`] while `moved` exists beside it.
fn stand_in(dir: &Path) -> (std::os::unix::net::UnixListener, PathBuf) {
    let socket = dir.join("d.sock");
    let listener = std::os::unix::net::UnixListener::bind(&socket).unwrap();
    let path = dir.join("docker");
    std::fs::write(
        &path,
        format!(
            "#!/bin/sh\ncase \"$*\" in\n\
             *'context inspect'*) echo 'unix://{socket}' ;;\n\
             *'info --format json'*) echo '{{\"ServerVersion\":\"29.8.2\",\"ID\":\"daemon-a\",\"Runtimes\":{{\"runc\":{{}}}}}}' ;;\n\
             *'image inspect'*) if [ -e '{moved}' ]; then echo '{MOVED}'; else echo '{CHOSEN}'; fi ;;\n\
             esac\n",
            socket = socket.display(),
            moved = dir.join("moved").display(),
        ),
    )
    .unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    (listener, path)
}

/// What `isolation_probe`'s `read` does: the project's saved defaults read, docker asked about
/// the saved image, and the answer kept on `AppState`.
fn read_probe(state: &AppState, docker: &Path) {
    let saved = isolation_defaults::read(&isolation_defaults::path(), &state.project_root());
    let (probe, observed) = read_docker(&ProbeAction::Read, &[], &saved, |i, a, d| {
        isolation::probe_with(Located::OnPath(docker.to_path_buf()), &|_| None, i, a, d)
    })
    .unwrap();
    assert!(observed.is_empty(), "a read observes nothing");
    state.isolation.write().probe = probe;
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

/// A Task in the open project with `tier` as its own, and a draft that chooses no tier.
fn draft(state: &AppState, tier: Option<Isolation>) -> LaunchDraft {
    let task = create_task(
        &state.work,
        state.project_root().to_str().unwrap(),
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

/// The preview `launch_preview` composes, from the state as it is now.
fn preview(state: &AppState, draft: &LaunchDraft) -> PreparedLaunch {
    let root = state.project_root();
    preview_launch(
        &state.work,
        &state.git,
        &root,
        &tervin_core::paths::worktrees_dir(),
        &[profile()],
        &HashMap::from([("fixture".into(), options())]),
        draft,
        &launch_isolation(state, &root),
    )
    .unwrap()
}

fn container_unmet(prepared: &PreparedLaunch) -> Option<String> {
    prepared.view.isolation_options[1].unmet.clone()
}

#[test]
fn saved_defaults_are_what_a_preview_from_the_windows_state_selects_and_its_launch_runs() {
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let root = repo(home.path(), "project");
    open_project(&state, &root);
    let scratch = tempfile::tempdir().unwrap();
    let (_socket, docker) = stand_in(scratch.path());
    let extra = home.path().join("data");
    std::fs::create_dir(&extra).unwrap();
    std::fs::create_dir(root.join(".tervin")).unwrap();
    std::fs::write(root.join(".tervin/Dockerfile"), "FROM alpine:3.20.3\n").unwrap();
    let digest = block_engine::workspace_dir::dockerfile(&root)
        .unwrap()
        .unwrap()
        .digest;

    // Settings opens and reads docker, then saves Container with the image built from the
    // consented Dockerfile and one extra mount, then reads docker again.
    read_probe(&state, &docker);
    let probe = state.isolation.read().probe.clone();
    save_defaults(
        &isolation_defaults::path(),
        &root,
        &IsolationDefaultsDraft {
            default_tier: Isolation::Container,
            image: Some(TAG.into()),
            image_source: Some(ImageSource::Dockerfile),
            extra_mounts: vec![Mount {
                host: extra.clone(),
                guest: "/data".into(),
                mode: Mode::Ro,
            }],
            consented_digest: Some(digest),
        },
        &probe,
    )
    .unwrap();
    read_probe(&state, &docker);

    // The Dockerfile changed after consent: the saved image is not used.
    std::fs::write(
        root.join(".tervin/Dockerfile"),
        "FROM alpine:3.20.3\nRUN echo changed\n",
    )
    .unwrap();
    let prepared = preview(&state, &draft(&state, None));
    assert_eq!(prepared.view.isolation, Isolation::Container);
    let unmet = container_unmet(&prepared).expect("refused");
    assert!(unmet.contains("changed after you consented"), "{unmet}");
    assert!(prepared.plan.is_none(), "nothing runs the image");
    std::fs::write(root.join(".tervin/Dockerfile"), "FROM alpine:3.20.3\n").unwrap();

    // The tag moved since the image was chosen: the pin refuses it.
    std::fs::write(scratch.path().join("moved"), "").unwrap();
    read_probe(&state, &docker);
    let prepared = preview(&state, &draft(&state, None));
    let unmet = container_unmet(&prepared).expect("refused");
    assert!(unmet.contains("now names a different image"), "{unmet}");
    assert!(prepared.plan.is_none(), "neither image is run");
    std::fs::remove_file(scratch.path().join("moved")).unwrap();
    read_probe(&state, &docker);

    // With neither in the way, the saved tier is the one selected and the one launched.
    let prepared = preview(&state, &draft(&state, None));
    assert_eq!(prepared.view.isolation, Isolation::Container);
    assert_eq!(prepared.view.launch_unmet, None);
    let note = prepared.view.isolation_note.clone().unwrap_or_default();
    assert!(note.contains("saved default"), "{note}");
    let mut seen: Option<LaunchConfig> = None;
    attempt_launch(
        &state.work,
        &state.store,
        &state.git,
        &prepared,
        &options(),
        &launch_isolation(&state, &root),
        |config| {
            seen = Some(config);
            Ok(())
        },
    )
    .expect("launched");
    let config = seen.expect("the runtime was started");
    assert_eq!(config.isolation, Isolation::Container, "not a host launch");
    let args = config.extra_args.join(" ");
    assert!(args.contains(CHOSEN), "the pinned id runs: {args}");
    assert!(
        args.contains(&format!(
            "type=bind,source={},target=/data,readonly",
            extra.canonicalize().unwrap().display()
        )),
        "the saved extra mount is mounted: {args}"
    );
}

#[test]
fn another_projects_cached_image_is_never_the_one_this_project_launches() {
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let scratch = tempfile::tempdir().unwrap();
    let (_socket, docker) = stand_in(scratch.path());
    let a = repo(home.path(), "a");
    let b = repo(home.path(), "b");

    // Project A saves an image, and docker is read for it.
    open_project(&state, &a);
    read_probe(&state, &docker);
    let probe = state.isolation.read().probe.clone();
    save_defaults(
        &isolation_defaults::path(),
        &a,
        &IsolationDefaultsDraft {
            default_tier: Isolation::Container,
            image: Some(TAG.into()),
            image_source: Some(ImageSource::Settings),
            extra_mounts: Vec::new(),
            consented_digest: None,
        },
        &probe,
    )
    .unwrap();
    read_probe(&state, &docker);
    assert_eq!(
        state
            .isolation
            .read()
            .probe
            .image
            .as_ref()
            .map(|i| i.digest.as_str()),
        Some(CHOSEN),
        "the probe on AppState holds A's image"
    );

    // Project B saved nothing; its Task asks for Container before docker is read again.
    open_project(&state, &b);
    let prepared = preview(&state, &draft(&state, Some(Isolation::Container)));
    assert_eq!(prepared.view.isolation, Isolation::Container);
    assert_eq!(
        container_unmet(&prepared).as_deref(),
        Some(isolation::NO_IMAGE),
        "B has no image of its own"
    );
    assert!(prepared.plan.is_none(), "A's image is not B's");
}

#[test]
fn a_save_read_for_another_project_is_refused_and_written_nowhere() {
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let scratch = tempfile::tempdir().unwrap();
    let (_socket, docker) = stand_in(scratch.path());
    let a = repo(home.path(), "a");
    let b = repo(home.path(), "b");
    let elsewhere = home.path().join("elsewhere");
    std::fs::create_dir(&elsewhere).unwrap();
    let draft = IsolationDefaultsDraft {
        default_tier: Isolation::Gvisor,
        image: None,
        image_source: None,
        extra_mounts: vec![Mount {
            host: home.path().join("data"),
            guest: "/data".into(),
            mode: Mode::Ro,
        }],
        consented_digest: None,
    };
    let saved_for = |root: &Path| isolation_defaults::read(&isolation_defaults::path(), root);

    // The review's input: Settings read A's fields, the window moved to B, then Save.
    open_project(&state, &a);
    read_probe(&state, &docker);
    open_project(&state, &b);
    for expected in [a.clone(), elsewhere.clone()] {
        let refused = save_project_defaults(&state, expected.to_str().unwrap(), &draft)
            .expect_err("a save for a project that is not open was written");
        assert_eq!(refused.code, "project_moved", "{}", refused.message);
        assert!(
            refused.message.contains(&b.display().to_string()),
            "{}",
            refused.message
        );
    }
    assert_eq!(saved_for(&a), isolation_defaults::Saved::Absent);
    assert_eq!(
        saved_for(&b),
        isolation_defaults::Saved::Absent,
        "B was overwritten"
    );
    assert_eq!(
        std::fs::read_dir(&elsewhere).unwrap().count(),
        0,
        "the expected value was used as a place to write"
    );

    // Read for the open project, the same save is B's.
    save_project_defaults(&state, b.to_str().unwrap(), &draft).expect("saved");
    assert_eq!(
        saved_for(&b).defaults().map(|d| d.default_tier),
        Some(Isolation::Gvisor)
    );
    assert_eq!(saved_for(&a), isolation_defaults::Saved::Absent);
}
