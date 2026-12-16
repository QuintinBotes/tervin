//! Spike for #336: does a terminal model in the daemon give a reattached pane its
//! screen back? Run `roundtrip <dir>` to write the byte files the xterm.js check
//! reads, `bench` for the parse cost, and `rss <ghostty|vt100|alacritty> <panes>`
//! for memory measured from outside the libraries.

mod ghostty;

use alacritty_terminal::event::VoidListener;
use alacritty_terminal::grid::Dimensions;
use alacritty_terminal::term::{Config, Term};
use alacritty_terminal::vte::ansi::{Processor, StdSyncHandler};
use std::fmt::Write as _;
use std::time::Instant;

const COLS: u16 = 120;
const ROWS: u16 = 40;
/// xterm.js's `scrollback` in Tervin's default appearance (`ui/src/lib/store.ts`).
const SCROLLBACK: usize = 10_000;
/// `MAX_REPLAY_BYTES` in `crates/terminal-core/src/daemon/server.rs`.
const REPLAY: usize = 256 * 1024;

/// A build log: plain lines with a few colours, the shape of most pane output.
fn build_log(bytes: usize, seed: usize) -> Vec<u8> {
    let mut out = String::from("\x1b[1;32m~/src/tervin\x1b[0m $ cargo build\r\n");
    let mut i = seed;
    while out.len() < bytes {
        let _ = write!(
            out,
            "   \x1b[1;32mCompiling\x1b[0m crate-{i:05} v0.{}.{} (/Users/someone/src/tervin/crates/crate-{i:05})\r\n",
            i % 13,
            i % 7
        );
        if i.is_multiple_of(50) {
            let _ = write!(out, "\x1b[1;33mwarning\x1b[0m: unused variable `x{i}` in src/lib.rs:{}:9\r\n", i % 400);
        }
        i += 1;
    }
    out.into_bytes()
}

/// A vim-like session: enter the alternate screen, draw every row once, then
/// keep editing in place with cursor moves, partial line rewrites, a scroll
/// region and status-line updates until `edits` bytes have gone by. The last
/// full redraw is then far older than any byte window.
fn vim_session(edits: usize) -> Vec<u8> {
    let rows = ROWS as usize;
    let mut out = String::from("\x1b[?1049h\x1b[22;0;0t\x1b[?1h\x1b=\x1b[H\x1b[2J\x1b[?25l");
    let line = |out: &mut String, row: usize, n: usize, tag: usize| {
        let _ = write!(
            out,
            "\x1b[{row};1H\x1b[38;5;242m{n:4} \x1b[0m\x1b[38;5;{}mfn\x1b[0m handler_{tag}(\x1b[3mctx\x1b[0m: &Ctx) -> \x1b[1;34mResult\x1b[0m<()> {{ /* {tag} */ }}\x1b[K",
            160 + tag % 60
        );
    };
    for row in 1..rows {
        line(&mut out, row, row, row);
    }
    let _ = write!(out, "\x1b[{rows};1H\x1b[7m\"src/main.rs\" 4000L, 120000B\x1b[0m\x1b[K\x1b[5;10H\x1b[?25h");
    let mut i = 0usize;
    while out.len() < edits {
        let row = (i * 7) % (rows - 1) + 1;
        out.push_str("\x1b[?25l");
        if i.is_multiple_of(997) {
            // Scroll the text area by one line, the way `j` past the bottom does.
            let _ = write!(out, "\x1b[1;{}r\x1b[{};1H\n\x1b[r", rows - 1, rows - 1);
            line(&mut out, rows - 1, 1000 + i, 9000 + i);
        } else if i.is_multiple_of(5) {
            // Whole-line repaints stay near the top, as they do while typing in
            // one function; the rest of the screen was drawn once, long ago.
            line(&mut out, i % 10 + 1, row + i, i);
        } else {
            // Most keystrokes repaint a few cells and nothing else.
            let _ = write!(out, "\x1b[{row};{}H\x1b[38;5;{}m{}\x1b[0m", 6 + i % 60, 100 + i % 100, ["x", "ab", "fn", ";"][i % 4]);
        }
        let _ = write!(
            out,
            "\x1b[{rows};1H\x1b[7m-- INSERT -- {i}\x1b[0m\x1b[K\x1b[{row};{}H\x1b[?25h",
            10 + i % 40
        );
        i += 1;
    }
    out.into_bytes()
}

/// The workload the issue names: a shell's history, then vim open over it.
fn pane_history() -> Vec<u8> {
    let mut all = build_log(400 * 1024, 0);
    // Wide and combining characters, where two terminals' width tables can disagree.
    all.extend_from_slice("test 日本語の出力 ok, caf\u{e9} vs cafe\u{301}, \x1b]8;;https://example.com\x1b\\a link\x1b]8;;\x1b\\ done\r\n".as_bytes());
    all.extend_from_slice(b"\x1b[1;32m~/src/tervin\x1b[0m $ vim src/main.rs\r\n");
    all.extend(vim_session(600 * 1024));
    all
}

fn write(dir: &str, name: &str, bytes: &[u8]) {
    std::fs::write(format!("{dir}/{name}"), bytes).unwrap();
}

fn roundtrip(dir: &str) {
    std::fs::create_dir_all(dir).unwrap();
    let stream = pane_history();

    // Pane B gets 1 MiB of unrelated output while pane A is detached; a model per
    // pane makes that irrelevant, which is the point of showing it.
    let mut a = ghostty::Terminal::new(COLS, ROWS, SCROLLBACK);
    let mut b = ghostty::Terminal::new(COLS, ROWS, SCROLLBACK);
    for chunk in stream.chunks(32 * 1024) {
        a.feed(chunk);
    }
    b.feed(&build_log(1024 * 1024, 7));
    assert!(a.alternate(), "the workload ends inside vim");

    let started = Instant::now();
    let attach = a.reattach_bytes();
    let took = started.elapsed();
    let alt_vt = a.vt();
    assert!(
        String::from_utf8_lossy(&alt_vt).contains("\x1b[?1049h"),
        "the alternate screen's own VT switches screens"
    );

    // Rebuilt inside libghostty itself: the same screen, cursor and scrollback.
    let mut rebuilt = ghostty::Terminal::new(COLS, ROWS, SCROLLBACK);
    rebuilt.feed(&attach);
    assert!(rebuilt.alternate());
    assert_eq!(rebuilt.plain(), a.plain(), "alternate screen text");
    assert_eq!(rebuilt.vt(), a.vt(), "alternate screen styled");
    assert_eq!(rebuilt.cursor(), a.cursor(), "cursor");
    let mut a_quit = a.clone_by_snapshot();
    a_quit.feed(b"\x1b[?1049l");
    rebuilt.feed(b"\x1b[?1049l");
    assert_eq!(rebuilt.plain(), a_quit.plain(), "primary screen and scrollback after :q");
    println!(
        "ghostty: {} bytes of history -> {} bytes to reattach (formatted in {:?}); rebuilt equal: alternate, cursor, primary+scrollback",
        stream.len(),
        attach.len(),
        took
    );

    // The same pane through vt100's own re-emission, for the table.
    let mut v = vt100_parser();
    v.process(&stream);
    let v_attach = v.screen().state_formatted().into_bytes();
    println!("vt100: {} bytes to reattach (visible screen only)", v_attach.len());

    write(dir, "stream.bin", &stream);
    write(dir, "ghostty-attach.bin", &attach);
    write(dir, "vt100-attach.bin", &v_attach);
    // What a byte ring would replay: the last 256 KiB, cut at a chunk edge.
    let cut = stream.len() - REPLAY;
    let cut = cut + (32 * 1024 - cut % (32 * 1024)) % (32 * 1024);
    write(dir, "suffix-attach.bin", &stream[cut..]);
}

fn vt100_parser() -> vt100::Parser {
    let n = |v: u16| std::num::NonZeroU16::new(v).unwrap();
    vt100::Parser::new(n(ROWS), n(COLS), SCROLLBACK)
}

struct Size(usize, usize);

impl Dimensions for Size {
    fn total_lines(&self) -> usize {
        self.0
    }
    fn screen_lines(&self) -> usize {
        self.0
    }
    fn columns(&self) -> usize {
        self.1
    }
}

fn alacritty() -> (Term<VoidListener>, Processor<StdSyncHandler>) {
    let config = Config { scrolling_history: SCROLLBACK, ..Config::default() };
    (Term::new(config, &Size(ROWS as usize, COLS as usize), VoidListener), Processor::new())
}

fn time_it(name: &str, input: &[u8], mut feed: impl FnMut(&[u8])) {
    // Fed in the pump's 32 KiB flushes, the size the daemon would hand over.
    let reps = 8;
    let started = Instant::now();
    for _ in 0..reps {
        for chunk in input.chunks(32 * 1024) {
            feed(chunk);
        }
    }
    let secs = started.elapsed().as_secs_f64();
    let bytes = (input.len() * reps) as f64;
    println!("  {name:10} {:7.0} MiB/s  {:6.2} ns/byte", bytes / secs / 1048576.0, secs * 1e9 / bytes);
}

fn bench() {
    for (label, input) in [("build log, 8 MiB", build_log(8 << 20, 0)), ("vim edits, 8 MiB", vim_session(8 << 20))] {
        println!("{label}:");
        let mut g = ghostty::Terminal::new(COLS, ROWS, SCROLLBACK);
        time_it("ghostty", &input, |c| g.feed(c));
        let mut v = vt100_parser();
        time_it("vt100", &input, |c| v.process(c));
        let (mut term, mut parser) = alacritty();
        time_it("alacritty", &input, |c| parser.advance(&mut term, c));
        let m = g.memory();
        println!(
            "  ghostty's own count after it: primary {} KiB resident in {} pages, alternate {} KiB",
            m.primary_resident_bytes / 1024,
            m.primary_pages,
            m.alternate_resident_bytes / 1024
        );
    }

    // Format cost at attach, on a full 10,000-line scrollback.
    let mut g = ghostty::Terminal::new(COLS, ROWS, SCROLLBACK);
    g.feed(&build_log(4 << 20, 0));
    let started = Instant::now();
    let out = g.vt();
    println!("format 10,000 lines of scrollback: {} KiB in {:?}", out.len() / 1024, started.elapsed());
    g.resize(80, 24);
    g.resize(COLS, ROWS);
}

fn rss_kib() -> u64 {
    let pid = std::process::id().to_string();
    let out = std::process::Command::new("ps").args(["-o", "rss=", "-p", &pid]).output().unwrap();
    String::from_utf8_lossy(&out.stdout).trim().parse().unwrap()
}

/// Memory per pane, measured as the process's resident set before and after
/// `panes` panes each take the same history: what the daemon would pay.
fn rss(lib: &str, panes: usize, fill: usize) {
    let input = build_log(fill, 0);
    // `SPIKE_SCROLLBACK` sizes the model's history, `SPIKE_COMPRESS=1` compresses it.
    let lines = std::env::var("SPIKE_SCROLLBACK").map(|v| v.parse().unwrap()).unwrap_or(SCROLLBACK);
    let compress = std::env::var("SPIKE_COMPRESS").is_ok();
    let before = rss_kib();
    let mut g = Vec::new();
    let mut v = Vec::new();
    let mut a = Vec::new();
    for _ in 0..panes {
        match lib {
            "ghostty" => {
                let mut t = ghostty::Terminal::new(COLS, ROWS, lines);
                t.feed(&input);
                if compress {
                    assert!(t.compress(), "compression is supported here");
                }
                g.push(t);
            }
            "vt100" => {
                let n = |v: u16| std::num::NonZeroU16::new(v).unwrap();
                let mut p = vt100::Parser::new(n(ROWS), n(COLS), lines);
                p.process(&input);
                v.push(p);
            }
            "alacritty" => {
                let config = Config { scrolling_history: lines, ..Config::default() };
                let mut term = Term::new(config, &Size(ROWS as usize, COLS as usize), VoidListener);
                let mut parser: Processor<StdSyncHandler> = Processor::new();
                parser.advance(&mut term, &input);
                a.push(term);
            }
            other => panic!("unknown library {other}"),
        }
    }
    let after = rss_kib();
    let own = g.first().map(|t| t.memory().primary_resident_bytes / 1024);
    if let Some(t) = g.first() {
        assert!(t.memory().compression_supported || !compress);
    }
    println!(
        "{lib}: {lines} lines kept{}, {panes} panes x {} KiB of output: {} KiB resident, {} KiB per pane{}",
        if compress { ", compressed" } else { "" },
        fill / 1024,
        after - before,
        (after - before) / panes as u64,
        own.map(|k| format!(" (libghostty's own count: {k} KiB)")).unwrap_or_default()
    );
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("roundtrip") => roundtrip(args.get(2).map(String::as_str).unwrap_or("out")),
        Some("bench") => bench(),
        Some("rss") => rss(
            &args[2],
            args[3].parse().unwrap(),
            args.get(4).map(|s| s.parse::<usize>().unwrap() * 1024).unwrap_or(4 << 20),
        ),
        _ => eprintln!("usage: roundtrip <dir> | bench | rss <ghostty|vt100|alacritty> <panes> [KiB]"),
    }
}
