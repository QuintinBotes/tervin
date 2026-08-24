//! The hot path, once more: matching a user's triggers against terminal output.
//!
//! Triggers run after the OSC scanner and on the same bytes, so they land on the one
//! path in Tervin where a constant factor is felt directly. `PERFORMANCE.md` sets the
//! budget — output has to be processed faster than it arrives — and spec 07 sets the
//! rule that a trigger set which measurably slows this is capped rather than left as
//! an unstated cliff. That cap is `trigger::MAX_TRIGGERS`, and it is fifty because
//! fifty is what this file measures.
//!
//! The three output shapes are `terminal-core`'s, deliberately: plain text, colour
//! heavy output, and output dense with the markers a shell with integration produces.
//! Comparing against the OSC numbers only means anything if the corpora are the same.
//!
//! Zero triggers is measured as its own case because it is the common one. It is not
//! free: the scanner still strips escape sequences and assembles lines, because a
//! scanner that skipped that work would lose count of the lines and misnumber every
//! hit after the user switched a trigger on.

use block_engine::trigger::{CompiledTriggers, Trigger, TriggerScanner};
use criterion::{criterion_group, criterion_main, BenchmarkId, Criterion, Throughput};

/// Plain build output: the overwhelming majority of what a terminal sees.
fn plain(lines: usize) -> Vec<u8> {
    (0..lines)
        .map(|i| format!("   Compiling some-crate v0.{i}.0 (/Users/dev/project/crates/thing)\n"))
        .collect::<String>()
        .into_bytes()
}

/// Colour-heavy output, as `cargo`, `jest`, and `pytest` all produce.
///
/// Also the shape where every line matches: an `error[…]` and the `-->` under it are
/// both in the trigger set, so this is the one that measures a full hit — the second
/// pass for the span, and the line copied out — rather than only the scan that
/// rejects. `plain` and `marker_dense` match nothing, which is the other regime and
/// the common one.
fn coloured(lines: usize) -> Vec<u8> {
    (0..lines)
        .map(|i| {
            format!(
                "\x1b[1m\x1b[31merror[E0{i:03}]\x1b[0m\x1b[1m: mismatched types\x1b[0m\n \
                 \x1b[1m\x1b[34m-->\x1b[0m src/lib.rs:{i}:9\n"
            )
        })
        .collect::<String>()
        .into_bytes()
}

/// Output dense with sequences Tervin acts on: prompt marks, cwd reports, and its own
/// command markers. A shell with integration active produces these on every prompt.
fn marker_dense(prompts: usize) -> Vec<u8> {
    (0..prompts)
        .map(|i| {
            format!(
                "\x1b]133;A\x07\x1b]7;file:///Users/dev/project\x07$ cargo test\n\
                 \x1b]133;C\x07running {i} tests\n\x1b]133;D;0\x07"
            )
        })
        .collect::<String>()
        .into_bytes()
}

/// The shapes people actually write triggers in: anchors, alternations, case-insensitive
/// word boundaries and a capture or two. A set of bare substrings would measure a much
/// easier job than the one a user creates.
///
/// All ten are things that go wrong, which is what makes each corpus mean one thing:
/// `coloured` is nothing but diagnostics and matches on every line, `plain` and
/// `marker_dense` are ordinary progress output and match on none.
const REALISTIC: [&str; 10] = [
    r"^\s*error(\[E\d+\])?:",
    r"(?i)\bwarning:",
    r"^\s*thread '.*' panicked at",
    r"\bFAILED\b",
    r"test result: FAILED\.\s*\d+ passed",
    r"^\s*-->\s*\S+:\d+:\d+",
    r"(?i)\bdeprecated\b",
    r"\bECONNREFUSED\b|\bEADDRINUSE\b",
    r"(?i)segmentation fault|bus error",
    r"\bnpm ERR!\s",
];

/// Words the filler patterns are built from, so fifty triggers are fifty distinct
/// patterns rather than one pattern repeated — a `RegexSet` given duplicates would
/// have less work to do than a real set of the same size.
const KEYWORDS: [&str; 20] = [
    "timeout",
    "refused",
    "denied",
    "corrupt",
    "missing",
    "unreachable",
    "overflow",
    "conflict",
    "expired",
    "invalid",
    "stalled",
    "aborted",
    "killed",
    "throttled",
    "mismatch",
    "unsupported",
    "readonly",
    "locked",
    "quota",
    "revoked",
];

/// Two more shapes, applied to each keyword, to reach fifty without repeating.
const FILLER_SHAPES: [&str; 2] = [r"(?i)^\s*\S*{}\S*:\s+.+$", r"(?i)\b{}\b.*\bfailed\b"];

fn compile(count: usize) -> CompiledTriggers {
    let mut patterns: Vec<String> = REALISTIC
        .iter()
        .take(count)
        .map(|p| (*p).to_string())
        .collect();
    'fill: for shape in FILLER_SHAPES {
        for word in KEYWORDS {
            if patterns.len() >= count {
                break 'fill;
            }
            patterns.push(shape.replace("{}", word));
        }
    }
    assert_eq!(patterns.len(), count, "could not build {count} patterns");

    let triggers: Vec<Trigger> = patterns
        .iter()
        .enumerate()
        .map(|(i, p)| Trigger::new(format!("bench {i}"), p))
        .collect();
    let (compiled, problems) = CompiledTriggers::compile(&triggers);
    assert!(
        problems.is_empty(),
        "bench patterns must compile: {problems:?}"
    );
    assert_eq!(compiled.len(), count);
    compiled
}

fn scan(c: &mut Criterion) {
    let mut group = c.benchmark_group("trigger_scan");

    for (shape, bytes) in [
        ("plain", plain(2_000)),
        // Four hundred rather than the thousand `osc_scan` uses, because this shape
        // matches on every line and each pair of lines is two matches: at a thousand
        // the pane's fire cap would engage half-way through one iteration and the
        // figure would be half the cost of a reported hit and half the cost of a rate
        // check. Throughput is per byte, so a shorter corpus is still comparable — a
        // corpus measuring two different things would not be.
        ("coloured", coloured(400)),
        ("marker_dense", marker_dense(500)),
    ] {
        // Throughput rather than time, so these are comparable with the OSC scanner's
        // numbers on the same corpora and can be checked against how fast output
        // actually arrives.
        group.throughput(Throughput::Bytes(bytes.len() as u64));
        for count in [0usize, 10, 50] {
            let compiled = compile(count);
            group.bench_with_input(BenchmarkId::new(shape, count), &bytes, |b, bytes| {
                b.iter(|| {
                    // A fresh scanner per iteration, because a pane's scanner is
                    // created with its Block: line numbers and the fire window both
                    // start where the command does.
                    let mut scanner = TriggerScanner::new();
                    std::hint::black_box(
                        scanner.feed(&compiled, std::hint::black_box(bytes.as_slice())),
                    );
                    std::hint::black_box(scanner.finish(&compiled));
                });
            });
        }
    }

    group.finish();
}

/// The same bytes delivered in small reads.
///
/// The whole reason the scanner carries state: a PTY hands over small irregular reads,
/// and a line, an escape sequence or a character can be split across any two of them.
/// If the carry-over were expensive, triggers would be fast in a benchmark and slow in
/// a terminal.
fn scan_chunked(c: &mut Criterion) {
    let bytes = coloured(400);
    let compiled = compile(10);
    let mut group = c.benchmark_group("trigger_scan_chunked");
    group.throughput(Throughput::Bytes(bytes.len() as u64));

    for chunk in [512usize, 4096, 65536] {
        group.bench_with_input(BenchmarkId::from_parameter(chunk), &chunk, |b, &chunk| {
            b.iter(|| {
                let mut scanner = TriggerScanner::new();
                for slice in bytes.chunks(chunk) {
                    std::hint::black_box(scanner.feed(&compiled, slice));
                }
                std::hint::black_box(scanner.finish(&compiled));
            });
        });
    }

    group.finish();
}

criterion_group!(benches, scan, scan_chunked);
criterion_main!(benches);
