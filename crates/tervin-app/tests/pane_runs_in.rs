//! What a pane runs in (#1010), from a real shell in a real PTY to the answer the window draws: a
//! virtual environment made by the real `venv`, a kubeconfig with a credential in it, and nothing
//! of the person's own, because `HOME` is a throwaway.

mod throwaway_home;

use block_engine::BlockBuilder;
use shell_integration::Shell;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tervin_app::runs_in::{of, PaneRunsIn};
use tervin_app::state::{AppState, PaneState};
use tervin_core::{PaneId, SessionId};

/// Longer than any shell here takes, on a machine that is running everything else as well.
const TIMEOUT: Duration = Duration::from_secs(60);

/// A pane that runs `program` with the hook, as Tervin opens one.
fn open(state: &Arc<AppState>, home: &Path, shell: Shell, program: &str) -> PaneId {
    let id = PaneId::new();
    let cwd = home.display().to_string();
    let injection = shell_integration::prepare_injection(
        shell,
        program,
        &home.join("inject"),
        shell_integration::InjectionMode::Automatic,
    );
    assert!(injection.unavailable.is_none());
    let args = injection.apply_args(&["-l".to_string()]);
    let mut config =
        terminal_core::PtyConfig::command(id.clone(), program, args, Some(cwd.clone()));
    config.env.extend(injection.env.clone());
    // Whatever the shell that runs this suite has set is not what is tested.
    for name in ["KUBECONFIG", "VIRTUAL_ENV", "CONDA_DEFAULT_ENV"] {
        config.env.push((name.to_string(), String::new()));
    }
    config.mark_key_dir = Some(home.join("run"));
    state.open_pane(
        id.clone(),
        PaneState {
            builder: BlockBuilder::new(id.clone(), SessionId::new(), cwd, state.spill_dir.clone()),
            thread_id: None,
            title: None,
            exited: false,
            supervisor_lost: None,
            window: "main".to_string(),
        },
    );
    let (held, pane) = (Arc::clone(state), id.clone());
    let sink = move |event| {
        if let terminal_core::PtyEvent::Chunk(chunk) = event {
            if let Some(pane) = held.panes.write().get_mut(&pane) {
                pane.builder.consume(&chunk);
            }
        }
    };
    state.terminals.spawn(config, Arc::new(sink)).unwrap();
    id
}

#[test]
fn a_pane_shows_what_its_own_shell_runs_in_and_nothing_while_another_shell_has_the_prompt() {
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let at = home.path().canonicalize().unwrap();
    std::fs::write(at.join(".zshrc"), "").unwrap();
    std::fs::create_dir_all(at.join(".kube")).unwrap();
    std::fs::write(
        at.join(".kube/config"),
        "current-context: staging\nusers:\n- name: me\n  user:\n    token: not-for-anybody\n",
    )
    .unwrap();
    std::fs::write(at.join("prod"), "current-context: prod\n").unwrap();
    std::fs::create_dir_all(at.join("app")).unwrap();
    let made = std::process::Command::new("python3")
        .args(["-m", "venv", "--without-pip"])
        .arg(at.join("app/.venv"))
        .status()
        .is_ok_and(|status| status.success());
    if !made {
        eprintln!("skipping: python3 could not make a virtual environment");
        return;
    }
    let state = AppState::new().expect("could not build application state");

    for (shell, program) in [(Shell::Zsh, "/bin/zsh"), (Shell::Bash, "/bin/bash")] {
        if !Path::new(program).exists() {
            eprintln!("skipping: {program} is not installed");
            continue;
        }
        let id = open(&state, &at, shell, program);
        let until = |what: &str, done: &dyn Fn(&PaneRunsIn) -> bool| {
            let deadline = Instant::now() + TIMEOUT;
            loop {
                let seen = of(&state, &id, true);
                if done(&seen) {
                    return seen;
                }
                assert!(Instant::now() < deadline, "{program}: no {what}: {seen:?}");
                std::thread::sleep(Duration::from_millis(20));
            }
        };
        let write = |line: &str| {
            std::thread::sleep(Duration::from_millis(300));
            state
                .pane_write(&id, format!("{line}\r").as_bytes())
                .unwrap();
        };
        let text = |seen: &Option<tervin_app::runs_in::Seen>| seen.as_ref().map(|s| s.text.clone());

        let first = until("context", &|seen| seen.kube.is_some());
        assert_eq!(text(&first.kube).as_deref(), Some("staging"));
        assert_eq!(first.python, None);
        assert!(!format!("{first:?}").contains("not-for-anybody"));
        // The file is opened for a pane that draws it and for no other.
        assert_eq!(of(&state, &id, false).kube, None);

        write("source app/.venv/bin/activate");
        let seen = until("environment", &|seen| seen.python.is_some());
        assert_eq!(text(&seen.python).as_deref(), Some("app/.venv"));
        write("export KUBECONFIG=prod:.kube/config");
        until("other context", &|seen| {
            text(&seen.kube).as_deref() == Some("prod")
        });

        // A second shell has the same variables, and did not say so.
        write("env bash --norc --noprofile");
        until("answer that went", &|seen| *seen == PaneRunsIn::default());
        write("exit");
        until("answer that came back", &|seen| seen.python.is_some());

        write("deactivate");
        until("environment that was left", &|seen| {
            seen.kube.is_some() && seen.python.is_none()
        });
        state.panes.write().get_mut(&id).unwrap().exited = true;
        assert_eq!(of(&state, &id, true), PaneRunsIn::default());
        state.pane_close(&id).unwrap();
    }
}
