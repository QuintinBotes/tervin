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
//! 4. An answer too long to be a release is refused part-way through rather than read
//!    to its end. `CHECK_TIMEOUT` bounds how long a sender has and nothing else, so
//!    the flooding server here holds the bound that is about size.
//! 5. **The answer cannot move the request off the host that was asked.** SECURITY.md
//!    enumerates where this process reaches the network and says the list is all of it;
//!    a followed cross-host redirect would make that list true of the first hop only.
//!    Both halves are here, because a policy that refused every redirect would break a
//!    repository rename and pass a test that only checked the refusal.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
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
    serving(move |_| {
        format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
             Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
    })
}

/// A releases endpoint whose answer is decided per request, counted the same way.
///
/// The index is which request this is, from zero, which is the smallest thing a server
/// needs in order to redirect once and then answer — the shape a repository rename has
/// on the real API.
fn serving(response: impl Fn(usize) -> String + Send + 'static) -> ReleasesServer {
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
            // Which request this is, taken from the log's length while it is still
            // held, so the index handed to `response` is this request's own and not
            // one a second connection changed in between.
            let this_request = {
                let mut log = recorded.lock().expect("the request log is poisoned");
                log.push(String::from_utf8_lossy(&raw).to_string());
                log.len() - 1
            };
            let _ = socket.write_all(response(this_request).as_bytes());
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

/// What a flooding endpoint answers with. All three are on the real internet, and they
/// are bounded differently — a build that only read the header or only counted the body
/// would refuse some of them and sit through the rest.
#[derive(Clone, Copy, Debug)]
enum Answer {
    /// A `Content-Length` far past any release, with the body to go with it.
    DeclaredFlood,
    /// The same declaration and nothing behind it. This is what separates a bound that
    /// reads the header from one that only counts what arrives: counting cannot refuse
    /// a body that never starts, so a build without the header check waits out
    /// `CHECK_TIMEOUT` here.
    DeclaredNothing,
    /// No declaration at all — chunked, which is the length a header check cannot see.
    /// Only counting the body refuses this one.
    ChunkedFlood,
}

/// A releases endpoint that offers far more body than any release could carry, and
/// records how much of it reached the socket before the client stopped taking it.
struct FloodServer {
    base_url: String,
    written: Arc<AtomicUsize>,
    handed_over: Arc<AtomicBool>,
    answering: JoinHandle<()>,
}

/// One write, framed the way this server's answer is framed, counted as body bytes
/// whether or not the client is still there to read them.
fn send(
    socket: &mut TcpStream,
    data: &[u8],
    answer: Answer,
    written: &AtomicUsize,
) -> std::io::Result<()> {
    let chunked = matches!(answer, Answer::ChunkedFlood);
    if chunked {
        socket.write_all(format!("{:x}\r\n", data.len()).as_bytes())?;
    }
    socket.write_all(data)?;
    if chunked {
        socket.write_all(b"\r\n")?;
    }
    written.fetch_add(data.len(), Ordering::SeqCst);
    Ok(())
}

fn flooding_releases_server(total: usize, answer: Answer) -> FloodServer {
    let listener = TcpListener::bind("127.0.0.1:0").expect("no loopback port");
    let port = listener.local_addr().expect("no local address").port();
    let written = Arc::new(AtomicUsize::new(0));
    let handed_over = Arc::new(AtomicBool::new(false));

    let counted = written.clone();
    let completed = handed_over.clone();
    let answering = std::thread::spawn(move || {
        let Some(Ok(mut socket)) = listener.incoming().next() else {
            return;
        };
        // The read timeout is the one above, for the same reason. The write timeout is
        // this server's own: it spends the test blocked in `write` against a client
        // that is expected to walk away, and a peer whose close never lands would
        // otherwise wedge the thread the test joins.
        let _ = socket.set_read_timeout(Some(Duration::from_secs(2)));
        let _ = socket.set_write_timeout(Some(Duration::from_secs(5)));
        let mut raw = Vec::new();
        let mut buf = [0u8; 4096];
        while !raw.windows(4).any(|w| w == b"\r\n\r\n") {
            match socket.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => raw.extend_from_slice(&buf[..n]),
            }
        }

        let head = match answer {
            Answer::DeclaredFlood | Answer::DeclaredNothing => format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                 Content-Length: {total}\r\nConnection: close\r\n\r\n"
            ),
            Answer::ChunkedFlood => "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                                     Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n"
                .to_string(),
        };
        if socket.write_all(head.as_bytes()).is_err() {
            return;
        }

        if matches!(answer, Answer::DeclaredNothing) {
            // Hold the connection open with nothing on it. Hanging up instead would
            // answer "the connection closed before the body finished", which is a
            // different refusal for a different reason; the claim being set up is about
            // a declared length declined before anything is waited for. The read
            // timeout above is what eventually ends this thread.
            let mut idle = [0u8; 1];
            let _ = socket.read(&mut idle);
            return;
        }

        // Well-formed JSON with a real tag on both ends of the padding, so length is
        // the only thing wrong with this answer: a reply refused for its shape would
        // prove nothing about a size bound.
        const OPEN: &[u8] = br#"{"tag_name":"v9.9.9","body":""#;
        const CLOSE: &[u8] = br#""}"#;
        // 64 KiB a write, which is a few times any socket buffer on this path — small
        // enough that the first refused chunk is well inside the offer, large enough
        // that filling 32 MiB is a few hundred writes rather than a few hundred
        // thousand.
        let padding = vec![b'A'; 64 * 1024];

        let mut remaining = total.saturating_sub(OPEN.len() + CLOSE.len());
        if send(&mut socket, OPEN, answer, &counted).is_ok() {
            while remaining > 0 {
                let n = remaining.min(padding.len());
                if send(&mut socket, &padding[..n], answer, &counted).is_err() {
                    return;
                }
                remaining -= n;
            }
            if send(&mut socket, CLOSE, answer, &counted).is_ok() {
                completed.store(true, Ordering::SeqCst);
            }
        }
        if matches!(answer, Answer::ChunkedFlood) {
            let _ = socket.write_all(b"0\r\n\r\n");
        }
    });

    FloodServer {
        base_url: format!("http://127.0.0.1:{port}"),
        written,
        handed_over,
        answering,
    }
}

impl FloodServer {
    /// Wait for the answering thread to stop, then report how many body bytes it got
    /// onto the socket and whether that was the whole of what it offered. Joining
    /// rather than sampling is what makes this an assertion: read while the thread is
    /// still running, "it did not send everything" is true of any moment and proves
    /// nothing.
    fn what_it_got_across(self) -> (usize, bool) {
        self.answering.join().expect("the flood thread panicked");
        (
            self.written.load(Ordering::SeqCst),
            self.handed_over.load(Ordering::SeqCst),
        )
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

/// A `302` at the releases route, pointing wherever the caller says.
fn redirect_to(location: &str) -> String {
    format!(
        "HTTP/1.1 302 Found\r\nLocation: {location}\r\n\
         Content-Length: 0\r\nConnection: close\r\n\r\n"
    )
}

#[tokio::test(flavor = "multi_thread")]
async fn a_redirect_to_another_host_is_refused_and_nothing_reaches_it() {
    // The row in SECURITY.md's network table names one host and the table states that
    // it is everywhere this process goes. reqwest's default policy follows up to ten
    // hops to anywhere, so before spec 34.1 that row described the first hop: a `302`
    // answered at the named host moved the GET — and the User-Agent naming Tervin and
    // its version with it — to a host the document does not list.
    //
    // `localhost` rather than another machine, and that is the point: it resolves to
    // this same loopback address, so what is refused here is the change of *host*
    // rather than a connection somewhere unreachable. The other server answers a
    // perfectly good release, so a followed redirect would succeed loudly.
    let elsewhere = releases_server(r#"{"tag_name":"v9.9.9"}"#);
    let target = format!(
        "http://localhost:{}/repos/QuintinBotes/tervin/releases/latest",
        elsewhere.port
    );
    let redirecting = serving(move |_| redirect_to(&target));

    let failed = update::check(&consenting_store(), &redirecting.base_url)
        .await
        .expect_err("the check followed a redirect off the host it asked");
    let said = failed.to_string();
    assert!(
        said.contains("localhost"),
        "the refusal does not name where it declined to go, which is the one fact a \
         reader needs from it: {said}"
    );
    assert!(
        said.contains("nothing was sent to it"),
        "the refusal does not say that nothing was sent: {said}"
    );

    // The claim itself. Nothing arrived at the other host — proven by connecting once
    // ourselves and watching the counter become exactly one, the way
    // `no_request_leaves_before_consent` proves the same shape of absence.
    TcpStream::connect(("127.0.0.1", elsewhere.port))
        .expect("the second listener is not accepting");
    elsewhere.expect_connections(1);
    assert_eq!(
        elsewhere.connections.load(Ordering::SeqCst),
        1,
        "the check reached a host SECURITY.md does not name"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_redirect_that_stays_on_the_host_is_followed_so_a_rename_still_answers() {
    // The other half, and the reason the policy is not "refuse every redirect": a
    // renamed repository is answered by `api.github.com` with a 301 to itself, and a
    // check that refused it would report a failure for a release that exists. The
    // `Location` is relative, which is how that redirect resolves back onto the host
    // and port that answered it.
    let server = serving(move |n| {
        if n == 0 {
            redirect_to("/repos/QuintinBotes/tervin-renamed/releases/latest")
        } else {
            let body = r#"{"tag_name":"v9.9.9"}"#;
            format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                 Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            )
        }
    });

    let report = update::check(&consenting_store(), &server.base_url)
        .await
        .expect("a redirect that stayed on the host was not followed");
    assert_eq!(report.latest, "9.9.9");

    server.expect_connections(2);
    let requests = server.requests.lock().expect("the request log is poisoned");
    assert!(
        requests[1].starts_with("GET /repos/QuintinBotes/tervin-renamed/releases/latest "),
        "the second request did not go where the redirect pointed: {}",
        requests[1]
    );
    // Named on the hop as well: GitHub refuses an API caller with no User-Agent, and a
    // redirect that dropped it would turn a rename into an unreadable answer.
    assert!(
        requests[1].to_lowercase().contains("user-agent: tervin/"),
        "the caller is not named on the followed hop: {}",
        requests[1]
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

#[tokio::test(flavor = "multi_thread")]
async fn a_reply_too_large_to_be_a_release_is_refused_rather_than_read() {
    // Sized against the cap rather than as a number of its own, so this stays a flood
    // if `MAX_REPLY_BYTES` ever moves. 128 times over is 32 MiB against 256 KiB: far
    // enough past the bound that no socket buffer on the loopback path could account
    // for the difference, and small enough that a build with no bound at all finishes
    // failing rather than running until the ten-second deadline.
    let offered = update::MAX_REPLY_BYTES * 128;

    for answer in [
        Answer::DeclaredFlood,
        Answer::DeclaredNothing,
        Answer::ChunkedFlood,
    ] {
        let server = flooding_releases_server(offered, answer);
        let outcome = update::check(&consenting_store(), &server.base_url).await;

        let message = match outcome {
            Err(e) => e.to_string(),
            Ok(report) => panic!(
                "{answer:?} of {offered} bytes produced a report rather than a \
                 refusal: {report:?}"
            ),
        };
        // `Unreadable`, not `Unreached`: the connection worked and the answer was
        // refused, and the sentence has to read as one nobody could round up to "you
        // are up to date".
        assert!(
            message.starts_with("GitHub's answer could not be read"),
            "{answer:?} was not reported as an answer that could not be read: {message}"
        );
        // Naming the cap is what separates this refusal from every other way a check
        // ends badly — all of them say the answer could not be read, so the message has
        // to identify which bound stopped it. Both halves of the bound were removed in
        // turn against this assertion: without the header check `DeclaredNothing` comes
        // back "error decoding response body", because counting cannot refuse a body
        // that never starts and the wait ends when this server hangs up instead.
        assert!(
            message.contains(&update::MAX_REPLY_BYTES.to_string())
                && message.contains("refused rather than read"),
            "{answer:?} was refused by something other than the size bound: {message}"
        );

        // Refused *rather than read*: the server never got the body across. Asked after
        // the answering thread has stopped, so it is what that thread managed in total
        // rather than what it happened to have managed at some moment — "it has not
        // sent everything yet" is true of every moment and proves nothing.
        let (written, handed_over) = server.what_it_got_across();
        assert!(
            !handed_over,
            "{answer:?} got its whole {offered}-byte body across, so nothing bounded \
             the read"
        );
        assert!(
            written < offered,
            "{answer:?} wrote {written} of {offered} bytes and reported the body \
             unfinished, which cannot both be true"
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
