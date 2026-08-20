//! Blocks over a real `ssh` connection, against a real `sshd`.
//!
//! Every piece of the remote story had been proven alone — the install script
//! against a real filesystem, the hook at real prompts, the marker gate both
//! ways (`crates/shell-integration/tests/remote_install.rs`), the local
//! pipeline end to end (`blocks_end_to_end.rs`) — and the join between them
//! had not: nothing had ever watched a prompt mark cross an actual `sshd`-owned
//! TTY into a `BlockBuilder`. This file is that join, with nothing stubbed:
//!
//! real local PTY → real `ssh` (the argument list `session_manager::resolve`
//! builds) → a throwaway `sshd` on loopback → `LC_TERVIN` through `AcceptEnv`
//! → a login zsh whose hook the real install script placed → OSC marks back
//! across the hop → the escape tap → a finished `Block`
//!
//! ## What this does not prove, said plainly
//!
//! The far side is this machine wearing a different port. A genuinely foreign
//! host — its own sshd build, its own login chain, real latency — and a real
//! container remain unproven, and `docs/MANUAL-TEST.md` §"Installing the hook
//! on a remote host" is where those boxes still sit. One consequence is dealt
//! with below rather than hidden: a loopback hop's true hostname is this
//! machine's own, which `terminal_core`'s `remote_host` correctly folds into
//! "local", so an unmodified run could never show a remote name in a Block no
//! matter how well the transport worked. The scratch `.zshrc` therefore names
//! the far side the way a foreign host's own `$HOST` would have — which makes
//! the host assertion mean *the name the remote hook reported crossed the
//! connection*, and impossible to satisfy from anything local.

use block_engine::{BlockBuilder, BlockEvent, BlockStatus};
use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use session_manager::{resolve, SessionKind};
use shell_integration::{remote, remote::RemoteEntry, Shell};
use std::io::Write as _;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent, ShellSignal};
use tervin_core::{PaneId, SessionId};

/// One clock for "the far side has drawn a prompt" and "a Block has closed",
/// for the reason `blocks_end_to_end.rs` gives at length: they are the same
/// question asked twice. Sized like `remote_install.rs`'s rather than the local
/// file's — an sshd handshake and a second login shell sit between this test
/// and its first prompt.
const TIMEOUT: Duration = Duration::from_secs(45);

/// What the scratch `.zshrc` sets `$HOST` to on the far side.
///
/// Not decoration: `remote_host` folds this machine's own hostname (and
/// `localhost`, and `127.0.0.1`) into "this machine" by design, so the honest
/// loopback answer would be `local` regardless of whether the OSC 7 ever
/// crossed the hop — an assertion on it would pass with the transport severed.
/// A name no machine here has is the only observable a loopback test can use.
const FAR_SIDE: &str = "tervin-far-side";

/// What waiting for a prompt established. Three answers, not a bool — the
/// distinction `blocks_end_to_end.rs` paid for: a timeout is not "no".
enum Ready {
    /// OSC 133;B arrived: the far shell has drawn its prompt and is reading.
    Prompt,
    /// The connection ended. Nothing further will arrive.
    Gone,
    /// Nothing arrived within [`TIMEOUT`]. The far side's state is unknown.
    Unknown,
}

fn have(program: &str) -> bool {
    std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).any(|dir| dir.join(program).is_file()))
        .unwrap_or(false)
}

/// Run the real install script against a scratch home, exactly as
/// `remote_install.rs` delivers it: on standard input to `sh`, with `HOME` and
/// both XDG variables pinned so that nothing of the contributor's own account
/// is read or written. The fence this appends is the fence a user's consent
/// installs; a hand-written stand-in would prove a different product.
fn install_hook_into(home: &Path) {
    let script = remote::plan(Shell::Zsh, RemoteEntry::Login).install_script();
    let mut child = Command::new("/bin/sh")
        .arg("-s")
        .env("HOME", home)
        .env("XDG_CONFIG_HOME", home.join(".config"))
        .env("XDG_DATA_HOME", home.join(".local/share"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("could not start sh");
    child
        .stdin
        .as_mut()
        .expect("sh has a stdin")
        .write_all(script.as_bytes())
        .expect("could not send the install script");
    let out = child.wait_with_output().expect("sh did not finish");
    assert!(
        out.status.success(),
        "the install script failed:\n{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
}

/// Drain events until the far shell reports a prompt, keeping Blocks that close.
fn wait_for_prompt(
    rx: &mpsc::Receiver<PtyEvent>,
    builder: &mut BlockBuilder,
    finished: &mut Vec<block_engine::Block>,
) -> Ready {
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(50)) {
            // Line-discipline changes carry no bytes and no signals; named so a
            // variant added later still stops here and gets a decision.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                let ready = chunk
                    .signals
                    .iter()
                    .any(|positioned| positioned.signal == ShellSignal::PromptEnd);
                for event in builder.consume(&chunk) {
                    if let BlockEvent::Finished(block) = event {
                        finished.push(block);
                    }
                }
                if ready {
                    return Ready::Prompt;
                }
            }
            Ok(PtyEvent::Exited { .. }) => return Ready::Gone,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return Ready::Gone,
        }
    }
    Ready::Unknown
}

#[test]
fn a_block_forms_at_a_prompt_reached_over_a_real_ssh_connection() {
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
    // the inner shell is pointed here explicitly — the real install script
    // against the real `$HOME` would fence the contributor's own `.zshrc`,
    // which no test has the right to do. `$HOST` is seeded before the install
    // appends its fence, so the hook reads the far side's name the way it
    // would read a foreign machine's.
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

    let mut finished: Vec<block_engine::Block> = Vec::new();

    // Nothing is typed into a prompt nobody has seen — the discipline
    // `blocks_end_to_end.rs` bought with a week of flakes. Two commands, each
    // at an observed prompt: one that succeeds with output, one whose exit
    // code only the far side can know.
    let commands: [&[u8]; 2] = [b"echo tervin-over-ssh\n", b"sh -c 'exit 7'\n"];
    let mut ready = wait_for_prompt(&rx, &mut builder, &mut finished);
    for command in commands {
        assert!(
            matches!(ready, Ready::Prompt),
            "the remote shell never reported a prompt over the connection; \
             the hook did not load or its marks did not cross. sshd said: {}",
            sshd.log()
        );
        session.write(command).expect("write failed");
        ready = wait_for_prompt(&rx, &mut builder, &mut finished);
    }

    let _ = session.kill();

    assert_eq!(
        finished.len(),
        2,
        "expected one Block per command, got {:?}",
        finished.iter().map(|b| &b.command).collect::<Vec<_>>()
    );

    let echo = &finished[0];
    assert_eq!(
        echo.command, "echo tervin-over-ssh",
        "the command text did not survive the hop"
    );
    assert_eq!(echo.exit_code, Some(0));
    assert_eq!(echo.status, BlockStatus::Succeeded);
    assert!(
        echo.output.inline_text().contains("tervin-over-ssh"),
        "output was not captured: {:?}",
        echo.output.inline_text()
    );
    // The marker bytes themselves must not leak into what the user sees.
    assert!(!echo.output.inline_text().contains("133;"));
    // The claim nothing local could counterfeit: the name the far side's hook
    // reported, carried across the connection into the Block. See [`FAR_SIDE`]
    // for why loopback makes an assumed name necessary.
    assert_eq!(
        echo.host, FAR_SIDE,
        "the Block's host is not the one the remote hook reported"
    );

    let failed = &finished[1];
    assert_eq!(
        failed.exit_code,
        Some(7),
        "the exit code is not the remote command's own"
    );
    assert_eq!(failed.status, BlockStatus::Failed);
    assert_eq!(failed.host, FAR_SIDE);
}
