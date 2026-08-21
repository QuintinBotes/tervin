//! Port forwards through a real `ssh` client, against a real `sshd`.
//!
//! The 32.3 fixture proved Blocks cross a real daemon; this file is the forwarding
//! half of the same claim, with nothing stubbed: a scratch TCP echo listener stands
//! in for a service on the far side, the user's own `ssh` opens a local forward
//! through the fixture daemon, bytes go out through the forwarded port and come
//! back, and killing the child — the same door the app's stop control uses — is
//! shown to actually close the port rather than assumed to.
//!
//! Two tests, because the app makes two different claims. The `-L` form proves the
//! transport: a forward spec on the command line carries bytes and dies with its
//! process. The declared form proves the product's own invocation: the app spawns
//! `ssh` with [`session_manager::ssh::forward_args`] and *no* forward flags, so the
//! forwards that come up are exactly the ones the config declares — the same
//! declarations the parser read and the panel listed.
//!
//! A third test is about the rig rather than the product. `SECURITY.md`'s row for
//! the fixture says the daemon listens on loopback and authenticates with a key
//! "that exists for minutes inside a temporary directory" — a claim about teardown
//! that nothing checked. It stands a fixture up, runs a real session through it,
//! drops it, and then requires the port to refuse and the key material to be gone,
//! reusing the same `require_port_closed` the two forward tests end with.
//!
//! ## What this does not prove, said plainly
//!
//! The far side is this machine wearing a different port, exactly as
//! `blocks_over_ssh.rs` says of itself. `RemoteForward` and `DynamicForward` are
//! parsed and displayed but not proven here: a remote forward needs a listener on
//! the far side asking back in, and a SOCKS proxy needs a client that speaks it —
//! both are ssh's own machinery, unmodified by anything Tervin does, and the boxes
//! for exercising them against a real foreign host are in `docs/MANUAL-TEST.md`.

use session_manager::ssh::forward_args;
use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

/// How long `ssh` gets from spawn to the forwarded port answering.
///
/// The port opens only after key exchange and authentication complete, so this is
/// the fixture's own `STARTUP` reasoning one hop later: sub-second on an idle
/// machine, margin for a loaded CI runner, and only ever waited out when something
/// is actually wrong.
const FORWARD_READY: Duration = Duration::from_secs(20);

/// How long the forwarded port gets to close once the child is dead.
///
/// The kernel closes a dead process's listeners immediately; the window exists
/// because `kill` returning is not the same instant as the reap finishing.
const PORT_CLOSE: Duration = Duration::from_secs(5);

/// How long a read through the tunnel may take before the test calls it lost.
///
/// Generous for two loopback hops, but a blocked read with no timeout would turn a
/// dropped byte into a hung suite rather than a failure with a name.
const ECHO_READ: Duration = Duration::from_secs(10);

/// What the fixture's own session is asked to print.
///
/// A string no login shell would produce on its own, so "the daemon served" is an
/// observation rather than an inference from an exit status.
const SERVED: &str = "the-fixture-authenticated-this";

/// Everything `SshdFixture::start` writes that a teardown could leave behind.
///
/// The first three are key material; `authorized_keys` is the copy of `user_key.pub`
/// that makes the identity work, and the two configs name every path in the list.
/// Written out by name rather than walked, so that a file the fixture stops writing
/// fails here — a list that silently shrank would keep passing while checking less.
const FIXTURE_FILES: &[&str] = &[
    "host_key",
    "user_key",
    "user_key.pub",
    "authorized_keys",
    "sshd_config",
    "ssh_config",
];

/// Find a binary on `PATH` plus the standard bins a harness-spawned test process
/// does not inherit — the fixture's own answer to the problem
/// `tervin_core::binaries` records, repeated here because the fixture keeps its
/// copy private and a test cannot depend on a login shell.
fn find_on_path(name: &str) -> Option<PathBuf> {
    let from_path = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect::<Vec<_>>())
        .unwrap_or_default();
    from_path
        .into_iter()
        .chain(["/usr/bin", "/bin", "/usr/local/bin", "/opt/homebrew/bin"].map(PathBuf::from))
        .map(|dir| dir.join(name))
        .find(|candidate| candidate.is_file())
}

/// A loopback TCP listener that writes back whatever it is sent, until its test ends.
///
/// The thread is deliberately not joined: it blocks in `accept`, and the listener
/// dying with the test's process is teardown enough for a socket that was never
/// reachable off this machine.
fn echo_listener() -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).expect("could not bind the echo listener");
    let port = listener
        .local_addr()
        .expect("the echo listener has an address")
        .port();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { break };
            std::thread::spawn(move || {
                let mut buf = [0u8; 1024];
                while let Ok(n) = stream.read(&mut buf) {
                    if n == 0 || stream.write_all(&buf[..n]).is_err() {
                        break;
                    }
                }
            });
        }
    });
    port
}

/// Ask the kernel for a free port and release it — the same probe-and-release race
/// the fixture documents: the loser is loud, and a fixed port loses every time two
/// test binaries run at once.
fn free_port() -> u16 {
    TcpListener::bind(("127.0.0.1", 0))
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .expect("could not probe for a free port")
}

/// Wait for the forwarded port to answer, or say why it never will.
///
/// A connect that succeeds is `ssh` saying the forward is up; anything else inside
/// the window is either "not yet" or the child having already exited with the
/// reason — checked each lap so a failed authentication is a sentence naming the
/// daemon's log rather than a twenty-second stare at a port that will never open.
fn await_forward(child: &mut Child, port: u16, sshd: &SshdFixture) -> TcpStream {
    let deadline = Instant::now() + FORWARD_READY;
    loop {
        if let Ok(stream) = TcpStream::connect(("127.0.0.1", port)) {
            return stream;
        }
        if let Ok(Some(status)) = child.try_wait() {
            panic!(
                "ssh exited before the forward came up ({status}); sshd said: {}",
                sshd.log()
            );
        }
        assert!(
            Instant::now() < deadline,
            "the forwarded port never answered within {FORWARD_READY:?}; sshd said: {}",
            sshd.log()
        );
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Send bytes into the tunnel and require the same bytes back.
fn round_trip(tunnel: &mut TcpStream, payload: &[u8]) {
    tunnel
        .set_read_timeout(Some(ECHO_READ))
        .expect("could not set a read timeout");
    tunnel
        .write_all(payload)
        .expect("could not write into the tunnel");
    let mut returned = vec![0u8; payload.len()];
    tunnel
        .read_exact(&mut returned)
        .expect("the echoed bytes never came back through the tunnel");
    assert_eq!(
        returned, payload,
        "the tunnel returned different bytes than were sent"
    );
}

/// Require a loopback port to stop answering, or fail saying it never did.
///
/// On loopback a port nobody holds refuses immediately, so an `Err` from `connect`
/// is the kernel saying the listener is gone. `what` names the thing that was
/// stopped, because this is asked of two different ones: a forward whose ssh was
/// killed, and the fixture's own daemon after its `Drop` ran.
fn require_port_closed(port: u16, what: &str) {
    let deadline = Instant::now() + PORT_CLOSE;
    loop {
        if TcpStream::connect(("127.0.0.1", port)).is_err() {
            return;
        }
        assert!(
            Instant::now() < deadline,
            "{what} still answers on 127.0.0.1:{port} {PORT_CLOSE:?} after it was stopped"
        );
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Kill the child — the same mechanism the app's stop control uses — and require
/// the forwarded port to actually stop answering.
fn stop_and_require_port_closed(mut child: Child, port: u16) {
    child.kill().expect("could not kill ssh");
    child.wait().expect("ssh was killed and never reaped");
    require_port_closed(port, "the forwarded port");
}

#[test]
fn a_local_forward_through_a_real_sshd_carries_bytes_and_dies_when_stopped() {
    let Some(ssh) = find_on_path("ssh") else {
        eprintln!("skipping: ssh is not installed");
        return;
    };
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };

    let echo_port = echo_listener();
    let forward_port = free_port();

    // The product's own argument list, plus what the fixture and this test need:
    // `-F` says which daemon and which key, `-L` is the forward under test.
    let mut args = vec![
        "-F".to_string(),
        sshd.client_config().display().to_string(),
        "-L".to_string(),
        format!("{forward_port}:127.0.0.1:{echo_port}"),
    ];
    args.extend(forward_args(ALIAS));

    let mut child = Command::new(&ssh)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("could not start ssh");

    let mut tunnel = await_forward(&mut child, forward_port, &sshd);
    round_trip(&mut tunnel, b"tervin through the tunnel");
    drop(tunnel);

    stop_and_require_port_closed(child, forward_port);
}

#[test]
fn a_forward_declared_in_the_config_is_opened_by_the_apps_own_invocation() {
    let Some(ssh) = find_on_path("ssh") else {
        eprintln!("skipping: ssh is not installed");
        return;
    };
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };

    let echo_port = echo_listener();
    let forward_port = free_port();

    // A config of this test's own: the declaration under the alias, then the
    // fixture's stanza spliced in by `Include` for the connection details. Forwards
    // accumulate across matching blocks, so both halves apply — which is itself the
    // parser rule this crate's unit tests pin, here doing real work.
    let dir = tempfile::TempDir::new().expect("could not create a config directory");
    let config_path = dir.path().join("ssh_config");
    std::fs::write(
        &config_path,
        format!(
            "Host {ALIAS}\n  LocalForward {forward_port} 127.0.0.1:{echo_port}\n\nInclude {}\n",
            sshd.client_config().display()
        ),
    )
    .expect("could not write the test's config");

    // The parser sees the same declaration ssh is about to open. Asserted here so
    // the panel's list and the connection that starts are provably one fact.
    let parsed = session_manager::SshConfig::load_from(&config_path);
    let host = parsed.get(ALIAS).expect("the alias did not parse");
    assert_eq!(
        host.local_forwards,
        vec![format!("{forward_port} 127.0.0.1:{echo_port}")],
        "the declaration the panel would list is not what was written"
    );

    // No `-L` anywhere: this is the invocation the app manages, and the forward
    // that comes up is the config's own.
    let mut args = vec!["-F".to_string(), config_path.display().to_string()];
    args.extend(forward_args(ALIAS));

    let mut child = Command::new(&ssh)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("could not start ssh");

    let mut tunnel = await_forward(&mut child, forward_port, &sshd);
    round_trip(&mut tunnel, b"declared in the config, opened by ssh -N");
    drop(tunnel);

    stop_and_require_port_closed(child, forward_port);
}

#[test]
fn a_dropped_sshd_fixture_leaves_no_listener_and_no_key_behind() {
    let Some(ssh) = find_on_path("ssh") else {
        eprintln!("skipping: ssh is not installed");
        return;
    };
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };

    let port = sshd.port();
    // The fixture keeps its `TempDir` private, which is the right shape — nothing
    // outside it should be able to hand out a path into the daemon's key material.
    // The client config is the one path it does publish, and everything else was
    // written beside it.
    let dir = sshd
        .client_config()
        .parent()
        .expect("the client config is inside the fixture's own directory")
        .to_path_buf();
    let written: Vec<PathBuf> = FIXTURE_FILES.iter().map(|name| dir.join(name)).collect();
    for path in &written {
        assert!(
            path.is_file(),
            "the fixture did not write {}, so the assertion that it is gone afterwards \
             would be about a file that never existed",
            path.display()
        );
    }

    // And the identity is real key material rather than an empty file, for the same
    // reason: "it is gone" means nothing if there was nothing there.
    let identity =
        std::fs::read_to_string(dir.join("user_key")).expect("could not read the fixture's key");
    assert!(
        identity.contains("PRIVATE KEY"),
        "the fixture's identity is not a private key: {} bytes at {}",
        identity.len(),
        dir.join("user_key").display()
    );

    // The daemon serves, on that key and nothing else — `IdentitiesOnly yes` and
    // `IdentityAgent none` in the fixture's client config keep the agent and the
    // user's own identities out of it. A port that merely accepts a connection would
    // not show the throwaway key was ever load-bearing.
    let session = Command::new(&ssh)
        .arg("-F")
        .arg(sshd.client_config())
        .arg(ALIAS)
        .arg("printf")
        .arg(SERVED)
        .output()
        .expect("could not start ssh");
    assert!(
        String::from_utf8_lossy(&session.stdout).contains(SERVED),
        "the fixture never served a session ({}): ssh said {:?}, sshd said: {}",
        session.status,
        String::from_utf8_lossy(&session.stderr),
        sshd.log()
    );

    drop(sshd);

    // `Drop` kills the child and waits it, and the `TempDir` goes with the struct.
    // Both halves are asserted, because either one alone would leave something the
    // fixture's own documentation says is not there: a daemon still answering, or a
    // usable private key sitting in the temporary directory after the run.
    require_port_closed(port, "the fixture's own sshd");
    for path in &written {
        assert!(
            !path.exists(),
            "{} outlived the fixture that made it. Keys that exist for minutes are the \
             whole of what makes a throwaway sshd throwaway.",
            path.display()
        );
    }
    assert!(
        !dir.exists(),
        "the fixture's directory {} outlived it, so whatever else it holds — the log, \
         the pid file, the known_hosts — outlived it too",
        dir.display()
    );
}
