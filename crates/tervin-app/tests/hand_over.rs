//! A picture pasted into a pane (#979), through the application's own state, a real PTY and a real
//! `sshd` on loopback. The far side is this machine, so a copy lands in this machine's `/tmp`.

mod throwaway_home;

use block_engine::BlockBuilder;
use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};
use tervin_app::commands::CommandError;
use tervin_app::hand_over::{copy, offer, Offer};
use tervin_app::remote::{picture::Sheet, Ssh};
use tervin_app::state::{AppState, PaneState};
use tervin_core::{PaneId, SessionId};

/// `HOME` is the process's, so one test at a time.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// The header of a one by one PNG and `more` bytes behind it, in base64.
fn picture(more: &[u8]) -> (Vec<u8>, String) {
    use base64::Engine as _;
    let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR\0\0\0\x01\0\0\0\x01".to_vec();
    png.extend(more);
    let text = base64::engine::general_purpose::STANDARD.encode(&png);
    (png, text)
}

struct Pane {
    _home: throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    id: PaneId,
}

impl Pane {
    /// A pane that runs `argv` and that Tervin opened for `launched`.
    fn open(argv: &[&str], launched: &[&str]) -> Self {
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");
        let id = PaneId::new();
        let mut builder = BlockBuilder::new(
            id.clone(),
            SessionId::new(),
            "/".to_string(),
            state.spill_dir.clone(),
        );
        if !launched.is_empty() {
            let launched: Vec<_> = launched.iter().map(|arg| arg.to_string()).collect();
            builder.set_launch_command(&launched);
        }
        state.open_pane(
            id.clone(),
            PaneState {
                builder,
                thread_id: None,
                title: None,
                exited: false,
                supervisor_lost: None,
                window: "main".to_string(),
            },
        );
        let args = argv[1..].iter().map(|arg| arg.to_string()).collect();
        let config = terminal_core::PtyConfig::command(id.clone(), argv[0], args, None);
        state
            .terminals
            .spawn(config, Arc::new(|_| {}))
            .expect("could not open the pane");
        Self {
            _home: home,
            state,
            id,
        }
    }

    fn sheet(&self, data: &str, ssh: &Ssh) -> Sheet {
        match offer(&self.state, &self.id, data, ssh).unwrap() {
            Offer::Host { sheet } => sheet,
            here => panic!("not a host's: {here:?}"),
        }
    }

    fn refused(&self, data: &str, ssh: &Ssh) -> CommandError {
        offer(&self.state, &self.id, data, ssh).expect_err("an offer")
    }
}

impl Drop for Pane {
    fn drop(&mut self) {
        let _ = self.state.pane_close(&self.id);
    }
}

/// No host is meant to be asked.
fn nowhere() -> Ssh {
    Ssh {
        config: Some("/dev/null".into()),
        own: true,
        wait: None,
    }
}

#[test]
fn a_picture_reaches_the_pane_s_host_after_one_press_and_as_it_was_shown() {
    let _one = one_at_a_time();
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(why) => return eprintln!("skipping: {why}"),
    };
    let ssh = Ssh {
        config: Some(sshd.client_config()),
        own: true,
        wait: None,
    };
    let config = sshd.client_config().display().to_string();
    let pane = Pane::open(
        &["ssh", "-t", "-F", &config, ALIAS, "sleep", "60"],
        &["ssh", ALIAS],
    );
    // Larger than a pipe holds, and every byte there is.
    let every: Vec<u8> = (0..=255).cycle().take(300_000).collect();
    let (png, data) = picture(&every);
    // Of the same size, which is all that a count of bytes would tell apart.
    let mut changed = every.clone();
    changed[1000] ^= 1;
    let (_, other) = picture(&changed);

    let sheet = pane.sheet(&data, &ssh);
    assert_eq!((sheet.alias.as_str(), sheet.bytes), (ALIAS, png.len()));
    assert!(!sheet.host_keys.is_empty());
    assert!(sheet.command_line.contains(&sheet.path));
    let there = Path::new(&sheet.path);
    assert!(!there.exists(), "the offer made a file");

    // Another picture, or another host or file, than the one that was shown.
    assert!(copy(&pane.state, &pane.id, &sheet, &other, &ssh).is_err());
    let mut elsewhere = sheet.clone();
    elsewhere.path = "/tmp/tervin-shown-as-another.png".into();
    assert!(copy(&pane.state, &pane.id, &elsewhere, &data, &ssh).is_err());
    let mut resolved = sheet.clone();
    resolved.resolved = "someone@elsewhere".into();
    let changed = copy(&pane.state, &pane.id, &resolved, &data, &ssh).unwrap_err();
    assert_eq!(changed.code, "sheet_changed");
    assert!(!there.exists() && !Path::new(&elsewhere.path).exists());

    assert!(copy(&pane.state, &pane.id, &sheet, &data, &ssh).unwrap());
    let arrived = std::fs::read(there);
    let mode = std::fs::metadata(there).map(|m| m.permissions().mode() & 0o777);
    // A second press on the same sheet, with the file there.
    let again = copy(&pane.state, &pane.id, &sheet, &data, &ssh);
    let _ = std::fs::remove_file(there);
    assert!(arrived.unwrap() == png, "other bytes arrived");
    assert_eq!(mode.unwrap(), 0o600);
    let again = again.unwrap_err().message;
    assert!(again.contains("did not make"), "{again}");

    // The pane left the host between the sheet and the press.
    let sheet = pane.sheet(&data, &ssh);
    pane.state.panes.write().get_mut(&pane.id).unwrap().exited = true;
    assert!(copy(&pane.state, &pane.id, &sheet, &data, &ssh).is_err());
    assert!(!Path::new(&sheet.path).exists());
}

#[test]
fn a_picture_for_a_pane_on_this_machine_is_a_private_file_and_its_path() {
    let _one = one_at_a_time();
    let pane = Pane::open(&["/bin/sleep", "60"], &[]);
    let (png, data) = picture(b"here");
    let Offer::Here { path, unseen } = offer(&pane.state, &pane.id, &data, &nowhere()).unwrap()
    else {
        panic!("this machine is not a host to copy to");
    };
    let (read, mode) = (
        std::fs::read(&path),
        std::fs::metadata(&path).map(|m| m.permissions().mode() & 0o777),
    );
    let _ = std::fs::remove_file(&path);
    assert_eq!(read.unwrap(), png);
    assert_eq!(mode.unwrap(), 0o600);
    assert!(!unseen);
    assert!(path.ends_with(".png"));

    use base64::Engine as _;
    let text = base64::engine::general_purpose::STANDARD.encode("not a picture");
    let why = pane.refused(&text, &nowhere()).message;
    assert!(why.contains("PNG or JPEG"), "{why}");
}

#[test]
fn a_pane_whose_host_or_container_tervin_cannot_name_is_given_no_picture() {
    let _one = one_at_a_time();
    let (_, data) = picture(b"");
    let pane = Pane::open(&["/bin/sleep", "60"], &["ssh", "-p", "2222", "you@prod"]);
    let why = pane.refused(&data, &nowhere()).message;
    assert!(why.contains("ssh -p 2222 you@prod"), "{why}");

    let pane = Pane::open(
        &["/bin/sleep", "60"],
        &["docker", "exec", "-it", "web", "sh"],
    );
    let why = pane.refused(&data, &nowhere()).message;
    assert!(why.contains("inside a container"), "{why}");
}
