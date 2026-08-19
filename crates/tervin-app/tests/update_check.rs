//! The update check of spec 30.1, proven over a real socket.
//!
//! The server here is a hand-written `std::net::TcpListener` speaking just enough
//! HTTP/1.1 to answer the releases route — the same reasoning as the `Recorder` in
//! `nothing_leaves_this_machine.rs`: these tests are about the exact bytes on the
//! wire and the exact absence of any, and a server framework would stand between the
//! assertion and both.
//!
//! What is held, in order of how much it matters:
//!
//! 1. **The off state opens no connection.** The gate is inside `update::check`,
//!    before any HTTP client exists, and the listener's accept queue is the witness.
//! 2. The sentence names both versions, and either the install route or the plain
//!    statement that the route cannot be told.
//! 3. An answer this build cannot read is reported as a failed check — never rounded
//!    up to "you are up to date", which is the claim it specifically cannot support.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use block_engine::Store;
use tervin_app::update::{self, InstallRoute};

/// A releases endpoint that answers every request with `body` and counts every
/// connection — including ones that send nothing, which is what a client that
/// connected and thought better of it would look like.
struct ReleasesServer {
    base_url: String,
    port: u16,
    connections: Arc<AtomicUsize>,
    requests: Arc<Mutex<Vec<String>>>,
}

fn releases_server(body: &'static str) -> ReleasesServer {
    let listener = TcpListener::bind("127.0.0.1:0").expect("no loopback port");
    let port = listener.local_addr().expect("no local address").port();
    let connections = Arc::new(AtomicUsize::new(0));
    let requests = Arc::new(Mutex::new(Vec::new()));

    let counted = connections.clone();
    let recorded = requests.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut socket) = stream else { return };
            counted.fetch_add(1, Ordering::SeqCst);

            // Enough of a read to see the whole request head. The check sends no
            // body, so end-of-head is end-of-request; a bounded read timeout keeps a
            // wedged client from wedging the test binary with it.
            let _ = socket.set_read_timeout(Some(Duration::from_secs(2)));
            let mut raw = Vec::new();
            let mut buf = [0u8; 4096];
            while !raw.windows(4).any(|w| w == b"\r\n\r\n") {
                match socket.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => raw.extend_from_slice(&buf[..n]),
                }
            }
            recorded
                .lock()
                .expect("the request log is poisoned")
                .push(String::from_utf8_lossy(&raw).to_string());

            let _ = socket.write_all(
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                     Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .as_bytes(),
            );
        }
    });

    ReleasesServer {
        base_url: format!("http://127.0.0.1:{port}"),
        port,
        connections,
        requests,
    }
}

impl ReleasesServer {
    /// Wait until the counter reaches `n`, or fail naming what it did reach. The
    /// accept thread is real concurrency, so a bare read races it.
    fn expect_connections(&self, n: usize) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while self.connections.load(Ordering::SeqCst) < n {
            assert!(
                Instant::now() < deadline,
                "the server saw {} connection(s) where {n} were expected",
                self.connections.load(Ordering::SeqCst)
            );
            std::thread::sleep(Duration::from_millis(10));
        }
    }
}

/// A store with the consent row the gate reads, written the way the Settings toggle
/// writes it.
fn consenting_store() -> Store {
    let store = Store::open_in_memory().expect("no in-memory store");
    store
        .kv_set(update::CONSENT_KEY, "true")
        .expect("could not store consent");
    store
}

#[tokio::test(flavor = "multi_thread")]
async fn no_request_leaves_before_consent() {
    let server = releases_server(r#"{"tag_name":"v9.9.9"}"#);

    // Absent, "false", and unreadable are the three shapes of "not consented"; the
    // first two are exercised here. Absent is the fresh-install state the claim in
    // SECURITY.md is really about.
    let store = Store::open_in_memory().expect("no in-memory store");
    let refused = update::check(&store, &server.base_url).await;
    let message = match refused {
        Err(e) => e.to_string(),
        Ok(report) => panic!("the check ran without consent and reported: {report:?}"),
    };
    assert!(
        message.contains("nothing was sent"),
        "the refusal must say the gate held, not read as a network failure: {message}"
    );

    store
        .kv_set(update::CONSENT_KEY, "false")
        .expect("could not store the answer");
    assert!(
        update::check(&store, &server.base_url).await.is_err(),
        "an explicit \"false\" ran the check"
    );

    // Zero is only evidence if the counter counts, so connect once ourselves and
    // watch it become one. Anything the check had sent would have arrived ahead of
    // this connection and made the count two or more.
    TcpStream::connect(("127.0.0.1", server.port)).expect("the listener is not accepting at all");
    server.expect_connections(1);
    assert_eq!(
        server.connections.load(Ordering::SeqCst),
        1,
        "a connection reached the releases server before consent was stored"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_newer_release_is_named_with_both_versions() {
    let server = releases_server(r#"{"tag_name":"v9.9.9","name":"Tervin 9.9.9"}"#);
    let store = consenting_store();

    let report = update::check(&store, &server.base_url)
        .await
        .expect("the check failed against a well-formed reply");

    let current = env!("CARGO_PKG_VERSION");
    assert!(
        report.newer,
        "9.9.9 was not reported as newer than {current}"
    );
    assert_eq!(report.latest, "9.9.9");
    assert_eq!(report.current, current);
    assert!(
        report.sentence.contains("v9.9.9 is available"),
        "the sentence does not name the release: {}",
        report.sentence
    );
    assert!(
        report.sentence.contains(&format!("you run v{current}")),
        "the sentence does not name the version the user actually has: {}",
        report.sentence
    );

    // And what left this machine to earn that sentence is exactly what SECURITY.md's
    // row says: one GET for this repository's latest release, no body, and a
    // User-Agent naming Tervin — the header GitHub requires of an API caller.
    server.expect_connections(1);
    let requests = server.requests.lock().expect("the request log is poisoned");
    let request = requests.first().expect("the reply came from no request");
    assert!(
        request.starts_with("GET /repos/QuintinBotes/tervin/releases/latest "),
        "not the releases route: {request}"
    );
    let body = request.split_once("\r\n\r\n").map(|(_, b)| b).unwrap_or("");
    assert!(body.is_empty(), "the check sent a body: {body:?}");
    assert!(
        request.to_lowercase().contains("user-agent: tervin/"),
        "the caller is not named the way SECURITY.md says it is: {request}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_same_version_is_up_to_date_with_nothing_to_run() {
    let tag = concat!("{\"tag_name\":\"v", env!("CARGO_PKG_VERSION"), "\"}");
    let server = releases_server(tag);
    let report = update::check(&consenting_store(), &server.base_url)
        .await
        .expect("the check failed against a well-formed reply");

    assert!(!report.newer);
    assert!(
        report.sentence.contains("the latest release"),
        "an up-to-date build is not told so: {}",
        report.sentence
    );
    // A command under an up-to-date sentence would be an instruction to do nothing.
    assert!(
        report.upgrade_commands.is_empty(),
        "nothing is newer and yet an upgrade is offered: {:?}",
        report.upgrade_commands
    );
}

#[test]
fn the_sentence_names_the_install_route_or_says_it_cannot_tell() {
    // The evidence for the Homebrew arm is the formula's observed layout (spec 30.2):
    // what lands on PATH is a shim resolving into `<prefix>/Cellar/tervin/<keg>`, on
    // both prefixes Homebrew uses.
    for keg in [
        "/opt/homebrew/Cellar/tervin/0.1.0/bin/tervin",
        "/usr/local/Cellar/tervin/0.1.0/bin/tervin",
    ] {
        assert_eq!(
            update::route_of(Some(std::path::Path::new(keg))),
            InstallRoute::Homebrew,
            "{keg} is a Homebrew keg and was not read as one"
        );
    }
    // A bundle in /Applications proves nothing: the curl installer and a dragged
    // .dmg both leave one there, so claiming either would be a guess.
    for elsewhere in [
        "/Applications/Tervin.app/Contents/MacOS/tervin",
        "/Users/dev/Projects/tervin/target/debug/tervin",
    ] {
        assert_eq!(
            update::route_of(Some(std::path::Path::new(elsewhere))),
            InstallRoute::Unknown,
            "{elsewhere} says nothing about its install route, and something was claimed"
        );
    }
    assert_eq!(update::route_of(None), InstallRoute::Unknown);

    let through_brew = update::report("0.1.0", "v0.2.0", InstallRoute::Homebrew)
        .expect("two well-formed versions did not compose a report");
    assert!(
        through_brew.sentence.contains("Homebrew"),
        "the route was detected and the sentence does not say so: {}",
        through_brew.sentence
    );
    assert_eq!(
        through_brew.upgrade_commands,
        vec![update::BREW_LINE.to_string()]
    );

    let untold = update::report("0.1.0", "v0.2.0", InstallRoute::Unknown)
        .expect("two well-formed versions did not compose a report");
    assert!(
        untold.sentence.contains("cannot tell"),
        "an unobserved route must be admitted, not guessed: {}",
        untold.sentence
    );
    // All three routes, so the reader picks rather than Tervin guessing for them.
    assert_eq!(
        untold.upgrade_commands,
        vec![
            update::CURL_LINE.to_string(),
            update::BREW_LINE.to_string(),
            update::DMG_LINE.to_string(),
        ]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_unreadable_reply_is_a_failed_check_and_never_up_to_date() {
    // Three replies a real GitHub could produce that this build cannot compare
    // against: prose where JSON was promised, JSON with no tag, and a tag that is not
    // vX.Y.Z. Each must fail saying so — "up to date" is precisely the claim an
    // unread answer cannot support, and rounding to it would hide every future
    // release from anyone this happened to.
    for body in [
        "temporarily down for maintenance",
        r#"{"message":"API rate limit exceeded"}"#,
        r#"{"tag_name":"nightly"}"#,
    ] {
        let server = releases_server(body);
        let outcome = update::check(&consenting_store(), &server.base_url).await;
        let message = match outcome {
            Err(e) => e.to_string(),
            Ok(report) => panic!("{body:?} produced a report rather than a failure: {report:?}"),
        };
        assert!(
            message.contains("unknown"),
            "the failure must say the answer is unknown, and for {body:?} it said: {message}"
        );
    }
}

/// The half of the cross-language key pair that lives in Rust; the TypeScript half is
/// `UPDATE_CHECK_KEY` in `ui/src/lib/api.ts`, pinned by its own test. A rename on one
/// side alone leaves the toggle writing a row the gate never reads — which behaves
/// exactly like consent that was never given, silently.
#[test]
fn the_consent_key_is_the_literal_the_settings_toggle_writes() {
    assert_eq!(update::CONSENT_KEY, "updates.check");
}
