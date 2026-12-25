//! A remote shell's prompt marks over a real `ssh` connection, against a real `sshd`.
//!
//! A hook somebody placed on another machine by hand marks its prompts, and the marks cross
//! the connection. They used to make Blocks. They hold no secret of this pane's, and any
//! program on the far side can print the same bytes, so none of them counts and the pane
//! says so (#161). Nothing is stubbed:
//!
//! real local PTY → real `ssh` (the argument list `session_manager::resolve`
//! builds) → a throwaway `sshd` on loopback → `LC_TERVIN` through `AcceptEnv`
//! → a login zsh whose hook this test placed → OSC marks back across the hop
//! → the escape tap → the pane's own statement about them
//!
//! ## What this does not prove, said plainly
//!
//! The hook on the far side is put there by [`install_hook_into`], which writes
//! the script and appends the fence itself. Tervin renders no script for a
//! remote machine any more, so nothing here can prove that one installs: the
//! claim is about the transport and the hook, and it stops there. Somebody
//! placing this hook by hand is doing what the test does.
//!
//! The far side is also this machine wearing a different port. A genuinely
//! foreign host, its own sshd build, its own login chain, real latency, and a
//! real container remain unproven. One consequence is dealt with below rather
//! than hidden: a loopback hop's true hostname is this machine's own, which
//! `terminal_core`'s `remote_host` correctly folds into "local", so an
//! unmodified run could never show a remote name no matter how well the transport
//! worked. The scratch `.zshrc` therefore names the far side the
//! way a foreign host's own `$HOST` would have, which makes the host assertion
//! mean *the name the remote hook reported crossed the connection*, and
//! impossible to satisfy from anything local.

use block_engine::{BlockBuilder, BlockEvent, PaneIntegration};
use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use session_manager::{resolve, SessionKind};
use shell_integration::{Shell, BEGIN_MARKER, END_MARKER};
use std::io::Write as _;
use std::path::Path;
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent};
use tervin_core::{PaneId, SessionId};

/// One clock for "the far side has drawn a prompt" and "a Block has closed",
/// for the reason `blocks_end_to_end.rs` gives at length: they are the same
/// question asked twice. Longer than the local file's, because an sshd
/// handshake and a second login shell sit between this test and its first
/// prompt.
const TIMEOUT: Duration = Duration::from_secs(45);

/// What the scratch `.zshrc` sets `$HOST` to on the far side.
///
/// Not decoration: `remote_host` folds this machine's own hostname (and
/// `localhost`, and `127.0.0.1`) into "this machine" by design, so the honest
/// loopback answer would be `local` regardless of whether the OSC 7 ever
/// crossed the hop — an assertion on it would pass with the transport severed.
/// A name no machine here has is the only observable a loopback test can use.
const FAR_SIDE: &str = "tervin-far-side";

fn have(program: &str) -> bool {
    std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).any(|dir| dir.join(program).is_file()))
        .unwrap_or(false)
}

/// Place the hook in a scratch home, by hand.
///
/// The test does the placing, and that is the honest description of it: there
/// is no script Tervin renders for another machine, so nothing here can show
/// that one installs. What is still the product's own is every piece being
/// written: [`shell_integration::write_script`] writes the shipped hook,
/// [`Shell::source_line`] renders the line that loads it, and the fence is
/// [`BEGIN_MARKER`] and [`END_MARKER`]. Everything is confined to `home`, so
/// nothing of the contributor's own account is read or written.
///
/// The line before the loader is the one piece a local install never needs.
/// `tervin.zsh` opens by returning unless `TERM_PROGRAM` says Tervin, and
/// `TERM_PROGRAM` does not survive an `ssh` hop: what crosses is
/// [`tervin_core::SSH_INTEGRATION_MARKER`], which `session_manager::resolve`
/// puts on the command line as a `SendEnv`. Without the translation the hook
/// returns on its first line and this test times out waiting for a prompt mark.
fn install_hook_into(home: &Path) {
    let script = shell_integration::write_script(Shell::Zsh, &home.join(".config").join("tervin"))
        .expect("could not write the hook script");
    let marker = tervin_core::SSH_INTEGRATION_MARKER;
    let line = Shell::Zsh.source_line(&script);
    // Appended rather than written, because the caller has already seeded this
    // file with the far side's `$HOST` and that has to run first.
    let rc = home.join(".zshrc");
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&rc)
        .expect("could not open the far side's .zshrc");
    file.write_all(
        format!(
            "\n{BEGIN_MARKER}\n[ -n \"${marker}\" ] && TERM_PROGRAM=Tervin\n{line}\n{END_MARKER}\n"
        )
        .as_bytes(),
    )
    .expect("could not append the hook to the far side's .zshrc");
}

#[test]
fn a_remote_shells_marks_cross_the_connection_and_open_no_block() {
    if !have("zsh") {
        eprintln!("skipping: zsh is not installed");
        return;
    }
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };

    // The far side's home. sshd hands the login shell this user's real one, so
    // the inner shell is pointed here explicitly: fencing the contributor's own
    // `.zshrc` is not something a test has the right to do. `$HOST` is seeded
    // before the fence is appended, so the hook reads the far side's name the
    // way it would read a foreign machine's.
    let far_home = tempfile::TempDir::new().expect("could not create the far side's home");
    std::fs::write(far_home.path().join(".zshrc"), format!("HOST={FAR_SIDE}\n"))
        .expect("could not seed the far side's .zshrc");
    install_hook_into(far_home.path());

    // The client half is the product's own: `resolve` builds the argument list
    // a Tervin SSH pane launches with — `-t`, and both halves of the marker,
    // `SendEnv` on the line and `LC_TERVIN=1` in the environment. The fixture
    // adds only `-F` (which host, which key, which known_hosts — all inside
    // the TempDir) and the far-side command that swaps the login shell's HOME
    // for the scratch one. `env` rather than shell syntax because sshd hands
    // this line to whatever login shell the account has, and `env` parses the
    // same in all of them.
    let spec = resolve(
        &SessionKind::Ssh {
            alias: ALIAS.to_string(),
        },
        &[],
        None,
    );
    assert_eq!(
        spec.program, "ssh",
        "the launch spec is no longer plain ssh"
    );
    let home = far_home.path().display();
    let mut args = vec!["-F".to_string(), sshd.client_config().display().to_string()];
    args.extend(spec.args.clone());
    args.extend([
        "env".to_string(),
        format!("HOME={home}"),
        format!("ZDOTDIR={home}"),
        format!("XDG_CONFIG_HOME={home}/.config"),
        format!("XDG_DATA_HOME={home}/.local/share"),
        "zsh".to_string(),
        "-i".to_string(),
        "-l".to_string(),
    ]);

    let pane = PaneId::new();
    let spill = tempfile::TempDir::new().expect("could not create a spill directory");
    let mut config = PtyConfig::command(
        pane.clone(),
        spec.program,
        args,
        Some(std::env::temp_dir().display().to_string()),
    );
    config.env = spec.env;
    config.cols = 100;
    config.rows = 30;

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let session = terminal_core::PtySession::spawn(
        config,
        Arc::new(move |event| {
            let _ = tx.send(event);
        }),
    )
    .expect("could not open a pty");

    let mut builder = BlockBuilder::new(
        pane,
        SessionId::new(),
        std::env::temp_dir().display().to_string(),
        spill.path().to_path_buf(),
    );

    // Two commands, each typed at a prompt that was seen: one the shell must run for its
    // output to appear, and one after it, so a Block opened late would still be caught.
    let mut events: Vec<BlockEvent> = Vec::new();
    let mut text = String::new();
    let mut prompts = 0;
    let deadline = Instant::now() + TIMEOUT;
    while prompts < 3 && Instant::now() < deadline {
        let Ok(event) = rx.recv_timeout(Duration::from_millis(50)) else {
            continue;
        };
        let PtyEvent::Chunk(chunk) = event else {
            continue;
        };
        text.push_str(&String::from_utf8_lossy(&chunk.bytes));
        events.extend(builder.consume(&chunk));
        // `133;B` ends a prompt; the far zsh is then reading. Counted from the bytes because
        // an unsigned mark does not say which one it was.
        let drawn = text.matches("\x1b]133;B\x07").count();
        if drawn > prompts {
            prompts = drawn;
            let command: &[u8] = match prompts {
                1 => b"echo tervin-over-$((21+21))\n",
                2 => b"true\n",
                _ => break,
            };
            session.write(command).expect("write failed");
        }
    }
    let _ = session.kill();

    assert!(
        prompts >= 3 && text.contains("tervin-over-42"),
        "the remote shell never got through two commands; sshd said: {}\nOutput was: {text:?}",
        sshd.log()
    );
    assert!(
        !events
            .iter()
            .any(|e| matches!(e, BlockEvent::Started(_) | BlockEvent::Finished(_))),
        "a remote shell's unsigned mark made a Block: {events:?}"
    );
    let said = events.iter().rev().find_map(|e| match e {
        BlockEvent::IntegrationChanged { state, .. } => Some(state),
        _ => None,
    });
    assert_eq!(said, Some(&PaneIntegration::Unsigned));
    // Which machine a clipboard request would come from is still known. See [`FAR_SIDE`] for
    // why loopback makes an assumed name necessary.
    assert_eq!(builder.host(), FAR_SIDE);
}
