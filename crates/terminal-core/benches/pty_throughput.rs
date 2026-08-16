//! What the socket costs: the same pane's output, measured on both sides of it.
//!
//! Spec 09.2 asks for this number before the app is switched over to the daemon —
//! "a benchmark shows throughput within a stated margin of the in-process path" —
//! so that the design is judged on a measurement rather than defended after the
//! fact. Every byte a pane displays now has the option of crossing a Unix socket
//! on its way to the renderer, and the question that decides whether that is
//! acceptable is not how fast the framing code is in isolation. It is whether a
//! terminal fed by a daemon keeps up with one fed by a pump in the same process,
//! on the same output, through the same pty.
//!
//! **This is not criterion**, and the reason is the one `docs/PERFORMANCE.md`
//! gives for measuring universal search with a test that prints instead. Criterion
//! times a closure it can run thousands of times; what is timed here is one real
//! `cat` draining one real pty, where forking the process costs a large fraction
//! of the transfer and cannot be lifted out of the closure. Timing from the first
//! byte that reaches the sink to the last measures the transfer and nothing else,
//! which is the number the spec asks for and one criterion has no way to take.
//!
//! Nothing here asserts anything about time. Benchmarks are not in CI — see
//! "Benchmarks are not in CI" in `docs/PERFORMANCE.md` — so this prints, and the
//! numbers go in that document and in the pull request with the machine named.
//!
//! What it does assert is that the output arrived whole, on both paths, because a
//! throughput taken over a truncated stream is worse than no throughput at all and
//! the daemon has a real way to truncate: a client that falls further behind than
//! the supervisor's backlog cap is disconnected on purpose. That check is on the
//! content and not on the byte count, and the reason is an observation. The line
//! discipline inserts a number of *carriage returns* that varies run to run — some
//! 560 beyond the one per newline `ONLCR` accounts for, moving by a dozen or two
//! between otherwise identical runs, on both paths alike. The payload's own bytes
//! do not vary at all: take the carriage returns back out of what arrived and the
//! file is there exactly, every time. So the claim is made on the content, which is
//! Tervin's, rather than on the total, which the operating system is part-writing.

use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use terminal_core::daemon::{DaemonClient, Supervisor};
use terminal_core::{PtyConfig, PtyEvent, PtySession};
use tervin_core::PaneId;

/// How much output one run pushes through the pane.
///
/// Large enough that the one-off costs — forking `cat`, opening the pty, the
/// first read — are a rounding error beside the transfer, and that the pump's
/// 32 KiB flush threshold is crossed a thousand times, so the per-chunk overhead
/// the socket adds is measured rather than sampled once. Small enough that a full
/// run of this benchmark is seconds rather than minutes.
const PAYLOAD_BYTES: usize = 32 * 1024 * 1024;

/// How many rounds each path is measured over.
///
/// Odd, so the median is a run that actually happened rather than the mean of two
/// that did. Nine because the spread between runs is a few percent on an idle
/// machine and several times that on a busy one: enough that one run is not a
/// number, few enough that the whole benchmark stays under a minute.
const ROUNDS: usize = 9;

/// How long one run may take before something is wrong rather than slow.
///
/// Generous for the reason the PTY tests are generous: a machine under load is
/// slow in a way that has nothing to do with any claim here. A run that reaches
/// this has not produced a number, and this benchmark says so instead of dividing
/// by whatever it managed to collect.
const PATIENCE: Duration = Duration::from_secs(60);

/// How often a run that is still going is asked whether something has gone wrong.
///
/// Short enough that a client the supervisor disconnected is reported in a fifth
/// of a second rather than after the whole of `PATIENCE`, and long enough that the
/// asking is nothing next to a run that takes a quarter of a second.
const POLL: Duration = Duration::from_millis(200);

const MIB: f64 = 1024.0 * 1024.0;

const IN_PROCESS: &str = "in process";
const THROUGH_DAEMON: &str = "through the daemon";

/// The last thing the daemon volunteered, if it volunteered anything.
///
/// Always worth appending to a failure on that path. A disconnection reaches the
/// client as a bare end of stream, which is the consequence; the cause is in the
/// refusal the supervisor wrote just before hanging up, and that arrives as
/// something nobody asked for.
fn said(client: &DaemonClient) -> String {
    client
        .last_unprompted()
        .map(|reason| format!(" — the daemon had said: {reason}"))
        .unwrap_or_default()
}

// --------------------------------------------------------------------- the meter

/// What arrived at a sink, and when.
#[derive(Clone, Copy, Default)]
struct Meter {
    first_at: Option<Instant>,
    last_at: Option<Instant>,
    bytes: u64,
    /// Held back from the throughput sum. The window `first_at..last_at` opens
    /// *after* the first chunk arrived, so the bytes it carried did not cross
    /// inside it and counting them would flatter both paths.
    first_chunk_bytes: u64,
    chunks: u64,
    exited: bool,
}

/// The sink: a counter, and a way to wait for the child to finish.
///
/// Deliberately the cheapest thing that can still answer the question, because
/// both paths call it on the thread that is delivering output — the pump in one
/// case, the client's reader in the other — so work done here delays the next
/// chunk and is charged to the path as though it were transfer. That is why
/// `keep` is `None` on every timed run: checking the content means walking every
/// byte a second time, and that belongs outside the measurement.
struct Counter {
    meter: Mutex<Meter>,
    finished: Condvar,
    /// Everything delivered, on the verification run only.
    keep: Option<Mutex<Vec<u8>>>,
}

impl Counter {
    fn counting() -> Arc<Self> {
        Arc::new(Self {
            meter: Mutex::new(Meter::default()),
            finished: Condvar::new(),
            keep: None,
        })
    }

    fn verifying() -> Arc<Self> {
        Arc::new(Self {
            meter: Mutex::new(Meter::default()),
            finished: Condvar::new(),
            // Newlines double on the way out, so what arrives is half again as
            // large as what was written. Reserved up front to keep the growth of a
            // 30-odd megabyte vector out of the run either way.
            keep: Some(Mutex::new(Vec::with_capacity(PAYLOAD_BYTES * 2))),
        })
    }

    /// The sink `PtySession::spawn` and `DaemonClient::spawn` both take.
    fn sink(self: &Arc<Self>) -> Arc<dyn Fn(PtyEvent) + Send + Sync> {
        let counter = Arc::clone(self);
        Arc::new(move |event| counter.absorb(event))
    }

    fn absorb(&self, event: PtyEvent) {
        let mut meter = self.meter.lock().expect("the meter lock was poisoned");
        match event {
            // Not throughput: one transition per password prompt, and this bench
            // measures bytes per second.
            PtyEvent::SecureInput { .. } => {}
            PtyEvent::Chunk(chunk) => {
                let now = Instant::now();
                if meter.first_at.is_none() {
                    meter.first_at = Some(now);
                    meter.first_chunk_bytes = chunk.bytes.len() as u64;
                }
                meter.last_at = Some(now);
                meter.bytes += chunk.bytes.len() as u64;
                meter.chunks += 1;
                if let Some(keep) = &self.keep {
                    keep.lock()
                        .expect("the collector lock was poisoned")
                        .extend_from_slice(&chunk.bytes);
                }
            }
            // The last thing either path says about a pane, and it arrives after
            // every chunk on both: the pump emits it once the pty reaches EOF, and
            // the daemon sends it down the same ordered socket the frames came on.
            PtyEvent::Exited { .. } => {
                meter.exited = true;
                self.finished.notify_all();
            }
        }
    }

    /// Wait for the child to exit.
    ///
    /// `trouble` is asked, between waits, for a reason to stop early — on the
    /// daemon path, whether the connection has ended. Without it a client that had
    /// been disconnected for falling behind would sit here for the whole of
    /// `PATIENCE` and then report a timeout, which names the symptom and loses the
    /// cause. `Err(None)` is the timeout; `Err(Some(reason))` is what went wrong.
    fn wait(&self, mut trouble: impl FnMut() -> Option<String>) -> Result<Meter, Option<String>> {
        let deadline = Instant::now() + PATIENCE;
        loop {
            {
                let mut meter = self.meter.lock().expect("the meter lock was poisoned");
                let left = deadline.saturating_duration_since(Instant::now());
                if !meter.exited && !left.is_zero() {
                    meter = self
                        .finished
                        .wait_timeout(meter, left.min(POLL))
                        .expect("the meter lock was poisoned")
                        .0;
                }
                if meter.exited {
                    return Ok(*meter);
                }
                if left.is_zero() {
                    return Err(None);
                }
            }
            // Asked with the meter lock released, on purpose: asking takes a lock
            // inside the client, and the client's reader thread takes this one to
            // deliver a chunk. Holding both in one order here and the other there
            // is how the two threads would stop.
            if let Some(reason) = trouble() {
                return Err(Some(reason));
            }
        }
    }

    /// What arrived, with the line discipline's carriage returns taken back out.
    /// Only meaningful after a run made with [`Counter::verifying`].
    fn content(&self) -> Vec<u8> {
        let keep = self.keep.as_ref().expect("this run collected nothing");
        let bytes = keep.lock().expect("the collector lock was poisoned");
        bytes.iter().copied().filter(|&b| b != b'\r').collect()
    }
}

/// One measured transfer.
struct Run {
    chunks: u64,
    /// Bytes that crossed inside the measured window.
    measured_bytes: u64,
    window: Duration,
}

impl Run {
    fn from(meter: Meter, path: &str) -> Self {
        let (first_at, last_at) = match (meter.first_at, meter.last_at) {
            (Some(first), Some(last)) => (first, last),
            _ => fail(&format!(
                "{path}: the pane exited without producing any output"
            )),
        };
        let window = last_at.saturating_duration_since(first_at);
        if window.is_zero() {
            fail(&format!(
                "{path}: all {} bytes arrived in one chunk, which leaves no window to measure — \
                 raise PAYLOAD_BYTES",
                meter.bytes
            ));
        }
        Self {
            chunks: meter.chunks,
            measured_bytes: meter.bytes - meter.first_chunk_bytes,
            window,
        }
    }

    fn mib_per_second(&self) -> f64 {
        self.measured_bytes as f64 / self.window.as_secs_f64() / MIB
    }
}

// ----------------------------------------------------------------- the two paths

/// `cat` the payload, which is the simplest program that writes a lot and stops.
///
/// Not a shell running `cat`, because a shell sources the user's own configuration
/// first and would put an arbitrary amount of somebody else's startup inside the
/// pane before the transfer begins.
fn cat(payload: &Path) -> PtyConfig {
    PtyConfig::command(
        PaneId::new(),
        "/bin/cat",
        vec![payload.display().to_string()],
        payload.parent().map(|dir| dir.display().to_string()),
    )
}

/// The path `tervin-app` uses today: the pty in this process, the sink on its pump.
fn in_process(payload: &Path, counter: &Arc<Counter>) -> Run {
    let session = PtySession::spawn(cat(payload), counter.sink())
        .unwrap_or_else(|err| fail(&err.to_string()));
    // Nothing can go wrong here that is not the child failing to finish: there is
    // no connection to lose.
    let meter = counter.wait(|| None).unwrap_or_else(|_| {
        fail(&format!(
            "{IN_PROCESS}: `cat` did not finish within {PATIENCE:?}"
        ))
    });
    // Dropped after the exit was observed, so this reaps a finished child rather
    // than killing a running one — `impl Drop for PtySession` does kill.
    drop(session);
    Run::from(meter, IN_PROCESS)
}

/// The daemon path: the pty in the supervisor, every byte across a real socket.
fn through_daemon(client: &DaemonClient, payload: &Path, counter: &Arc<Counter>) -> Run {
    let config = cat(payload);
    let pane_id = config.pane_id.clone();
    client
        .spawn(config, counter.sink())
        .unwrap_or_else(|err| fail(&err.to_string()));

    let meter = match counter.wait(|| client.connection_ended()) {
        Ok(meter) => meter,
        // The interesting failure, and the reason it is a hard stop rather than a
        // short number: a client that falls more than the supervisor's backlog cap
        // behind is disconnected on purpose, and the output it had not read is
        // gone. That is a measurement that did not happen, never one to average in.
        Err(Some(ended)) => fail(&format!(
            "{THROUGH_DAEMON}: the connection ended during the run: {ended}{}",
            said(client)
        )),
        Err(None) => fail(&format!(
            "{THROUGH_DAEMON}: `cat` did not finish within {PATIENCE:?} and the connection was \
             still open{}",
            said(client)
        )),
    };

    // A no-op once the exit has been delivered — the client forgets a pane as it
    // reports it — and cheap insurance if it has not.
    let _ = client.close(&pane_id);
    Run::from(meter, THROUGH_DAEMON)
}

// -------------------------------------------------------------------- the payload

/// Plain build output, the same shape `osc_scan` calls the common case.
///
/// The scanner walks every byte of this on whichever side owns the pty, so both
/// paths pay for it identically and what is left in the difference is the socket.
fn write_payload(path: &Path) -> (Vec<u8>, usize) {
    let mut content = Vec::with_capacity(PAYLOAD_BYTES + 128);
    let mut lines = 0usize;
    while content.len() < PAYLOAD_BYTES {
        let text =
            format!("   Compiling some-crate v0.{lines}.0 (/Users/dev/project/crates/thing)\n");
        content.extend_from_slice(text.as_bytes());
        lines += 1;
    }

    let file = File::create(path).unwrap_or_else(|err| fail(&format!("{}: {err}", path.display())));
    let mut out = BufWriter::new(file);
    out.write_all(&content)
        .and_then(|()| out.flush())
        .unwrap_or_else(|err| fail(&format!("{}: {err}", path.display())));
    (content, lines)
}

/// Run each path once more, off the clock, and show that what arrived was the
/// payload and the whole of it.
fn verify(client: &DaemonClient, payload: &Path, content: &[u8]) {
    for path in [IN_PROCESS, THROUGH_DAEMON] {
        let counter = Counter::verifying();
        if path == IN_PROCESS {
            in_process(payload, &counter);
        } else {
            through_daemon(client, payload, &counter);
        }
        let arrived = counter.content();
        if arrived != *content {
            let common = arrived
                .iter()
                .zip(content)
                .take_while(|(a, b)| a == b)
                .count();
            fail(&format!(
                "{path}: {} bytes of content arrived where the payload has {}, diverging at byte \
                 {common}; the paths are not carrying the same output and no ratio between them \
                 would mean anything",
                arrived.len(),
                content.len()
            ));
        }
    }
}

// --------------------------------------------------------------------- the report

fn median(values: &[f64]) -> f64 {
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).expect("a throughput was not a number"));
    sorted[sorted.len() / 2]
}

fn spread(runs: &[Run]) -> (f64, f64, f64) {
    let rates: Vec<f64> = runs.iter().map(Run::mib_per_second).collect();
    let low = rates.iter().copied().fold(f64::INFINITY, f64::min);
    let high = rates.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    (median(&rates), low, high)
}

fn median_chunks(runs: &[Run]) -> u64 {
    let mut counts: Vec<u64> = runs.iter().map(|run| run.chunks).collect();
    counts.sort_unstable();
    counts[counts.len() / 2]
}

fn report(payload_bytes: usize, lines: usize, local: &[Run], remote: &[Run]) {
    let (local_mid, local_low, local_high) = spread(local);
    let (remote_mid, remote_low, remote_high) = spread(remote);

    // The ratio is taken within each round and the median of those reported,
    // rather than the ratio of the two medians. Both paths run back to back inside
    // a round, so a machine that slows down for a second slows both of them and it
    // cancels; across rounds that same second lands on whichever path was unlucky
    // and moves the answer.
    let ratios: Vec<f64> = local
        .iter()
        .zip(remote)
        .map(|(local, remote)| remote.mib_per_second() / local.mib_per_second())
        .collect();
    let ratio = median(&ratios);
    let margin = if ratio < 1.0 {
        format!("{:.1}% slower", (1.0 - ratio) * 100.0)
    } else {
        format!("{:.1}% faster", (ratio - 1.0) * 100.0)
    };

    println!();
    println!(
        "pty throughput: {:.0} MiB of plain build output through `cat` on a real pty",
        payload_bytes as f64 / MIB
    );
    println!("{ROUNDS} rounds, each running both paths back to back, after one round discarded");
    println!("and one checked byte for byte. Timed from the first byte to reach the sink to the");
    println!("last, so forking `cat` is not counted as transfer.");
    println!();
    println!(
        "  {IN_PROCESS:<18}  {local_mid:7.0} MiB/s   (min {local_low:.0}, max {local_high:.0}, \
         median {} chunks)",
        median_chunks(local)
    );
    println!(
        "  {THROUGH_DAEMON:<18}  {remote_mid:7.0} MiB/s   (min {remote_low:.0}, max \
         {remote_high:.0}, median {} chunks)",
        median_chunks(remote)
    );
    println!();
    println!("  ratio: the daemon path runs at {ratio:.3} of the in-process path, {margin}");
    println!(
        "  both paths delivered all {lines} lines of the payload, byte for byte, on the round \
         that was checked"
    );
    println!();
}

/// Stop with a reason on one line, which is what a benchmark that could not
/// measure owes its reader.
fn fail(why: &str) -> ! {
    eprintln!("pty_throughput: {why}");
    std::process::exit(1);
}

fn main() {
    // A machine without it should not see a failed run. Nothing else in this
    // benchmark needs anything installed.
    if !Path::new("/bin/cat").exists() {
        println!("pty_throughput: no /bin/cat on this machine; nothing measured");
        return;
    }

    let dir = tempfile::tempdir().expect("could not make a temporary directory");
    let payload = dir.path().join("payload.log");
    let (content, lines) = write_payload(&payload);

    // One character, because a Unix socket path is capped near 104 bytes — far
    // below `PATH_MAX` — and a temporary directory has already spent half of it.
    let socket = dir.path().join("d.sock");
    let supervisor = Supervisor::bind(&socket).unwrap_or_else(|err| fail(&err.to_string()));
    let client = DaemonClient::connect(&socket).unwrap_or_else(|err| fail(&err.to_string()));

    // Discarded. The first run of each path pays for the payload file reaching the
    // page cache and for threads starting, neither of which is a per-byte cost.
    in_process(&payload, &Counter::counting());
    through_daemon(&client, &payload, &Counter::counting());

    verify(&client, &payload, &content);

    let mut local = Vec::with_capacity(ROUNDS);
    let mut remote = Vec::with_capacity(ROUNDS);
    for round in 0..ROUNDS {
        // Which path goes first alternates, so neither is always the one that
        // finds the page cache warmed by the other.
        if round % 2 == 0 {
            local.push(in_process(&payload, &Counter::counting()));
            remote.push(through_daemon(&client, &payload, &Counter::counting()));
        } else {
            remote.push(through_daemon(&client, &payload, &Counter::counting()));
            local.push(in_process(&payload, &Counter::counting()));
        }
    }

    supervisor.shutdown();
    report(content.len(), lines, &local, &remote);
}
