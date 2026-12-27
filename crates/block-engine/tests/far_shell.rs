//! A shell inside a pane, set up with the line the person sends, on a real PTY (#994).
//!
//! real zsh or bash, unconfigured → the line, typed at its prompt → its marks → `BlockBuilder`.
//! The pane was opened to run that shell, so no shell of Tervin's own is in it; the way through one
//! is `crates/tervin-app/tests/far_shell.rs`.

use block_engine::far::{FarAnswer, FarRefusal};
use block_engine::trigger::{CompiledTriggers, Trigger};
use block_engine::{Block, BlockBuilder, BlockEvent, PaneIntegration};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};
use terminal_core::{ChunkAssembler, PtyChunk, PtyConfig, PtyEvent, PtySession};
use tervin_core::{PaneId, SessionId};

const TIMEOUT: Duration = Duration::from_secs(60);

struct Pane {
    session: PtySession,
    rx: mpsc::Receiver<PtyEvent>,
    builder: BlockBuilder,
    events: Vec<BlockEvent>,
    marks: Vec<String>,
    text: String,
    _spill: tempfile::TempDir,
}

impl Pane {
    /// A pane opened to run `argv`, as `docker exec -it api bash` or `zsh` is.
    fn open(argv: &[&str], home: &std::path::Path) -> Self {
        let pane = PaneId::new();
        let spill = tempfile::TempDir::new().unwrap();
        let argv: Vec<String> = argv.iter().map(|arg| arg.to_string()).collect();
        let mut builder = BlockBuilder::new(pane.clone(), SessionId::new(), "/here", spill.path());
        builder.set_launch_command(&argv);
        let mut config = PtyConfig::command(pane, argv[0].clone(), argv[1..].to_vec(), None);
        config.env.push(("HOME".into(), home.display().to_string()));
        config.env.push((
            "HISTFILE".into(),
            home.join("history").display().to_string(),
        ));
        config.cols = 100;
        config.rows = 30;
        let (tx, rx) = mpsc::channel();
        let session = PtySession::spawn(
            config,
            Arc::new(move |event| {
                let _ = tx.send(event);
            }),
        )
        .unwrap();
        Self {
            session,
            rx,
            builder,
            events: Vec::new(),
            marks: Vec::new(),
            text: String::new(),
            _spill: spill,
        }
    }

    fn read_until(&mut self, what: &str, done: impl Fn(&Self) -> bool) {
        let deadline = Instant::now() + TIMEOUT;
        while !done(self) {
            assert!(Instant::now() < deadline, "no {what}: {:?}", self.text);
            if let Ok(PtyEvent::Chunk(chunk)) = self.rx.recv_timeout(Duration::from_millis(50)) {
                self.text.push_str(&String::from_utf8_lossy(&chunk.bytes));
                let (marks, events) = self.builder.consume_with_marks(&chunk);
                self.marks.extend(marks);
                self.events.extend(events);
            }
        }
    }

    fn write(&mut self, text: &str) {
        self.builder.written(text.as_bytes());
        self.session.write(text.as_bytes()).unwrap();
    }

    fn set_up(&mut self) {
        self.read_until("waiting prompt", |pane| pane.builder.may_set_up().is_ok());
        self.write(&format!("{}\r", shell_integration::set_up::line("ab12")));
        self.builder.expect_far("ab12", TIMEOUT);
        self.read_until("answer", |pane| {
            pane.builder.far_answer("ab12") == FarAnswer::Reporting
        });
    }

    fn finished(&self) -> Vec<&Block> {
        self.events
            .iter()
            .filter_map(|event| match event {
                BlockEvent::FarFinished(block) => Some(block),
                _ => None,
            })
            .collect()
    }

    fn run(&mut self, line: &str) -> Block {
        let before = self.finished().len();
        self.write(&format!("{line}\r"));
        self.read_until(line, |pane| pane.finished().len() > before);
        self.finished()[before].clone()
    }
}

/// zsh, and a bash new enough. macOS ships 3.2, so the second is tried where another is installed.
fn shells() -> Vec<Vec<&'static str>> {
    let found = |path: &&str| std::path::Path::new(path).exists();
    let mut shells = Vec::new();
    if found(&"/bin/zsh") {
        shells.push(vec!["/bin/zsh", "-f", "-i"]);
    }
    let bash = [
        "/opt/homebrew/bin/bash",
        "/usr/local/bin/bash",
        "/usr/bin/bash",
    ];
    match bash.iter().find(|path| found(path)) {
        Some(bash) => shells.push(vec![bash, "-i"]),
        None => eprintln!("note: no bash 5.1 or later here, so only zsh was tried"),
    }
    shells
}

#[test]
fn a_shell_that_was_set_up_says_what_it_ran_and_how_it_ended() {
    for argv in shells() {
        let home = tempfile::TempDir::new().unwrap();
        let mut pane = Pane::open(&argv, home.path());
        let (triggers, _) = CompiledTriggers::compile(&[Trigger::new("t", "^error 42")]);
        pane.builder.set_triggers(Arc::new(triggers));
        let before = (
            pane.builder.host().to_string(),
            pane.builder.cwd().to_string(),
        );
        pane.set_up();
        assert!(pane.finished().is_empty(), "the line itself is no command");

        let ran = pane.run("echo error $((21+21)) /tmp:1");
        assert_eq!(ran.command, "echo error $((21+21)) /tmp:1", "{argv:?}");
        assert_eq!(ran.exit_code, Some(0));
        assert!(ran.output.inline_text().contains("error 42 /tmp:1"));
        assert_eq!(pane.run("(exit 3)").exit_code, Some(3));
        // One the history already has, which bash may not add again.
        assert_eq!(pane.run("(exit 3)").command, "(exit 3)");

        // The word of that shell, and nothing of this machine's.
        assert!(ran.host.contains(' ') && ran.cwd.is_empty(), "{ran:?}");
        assert_eq!((ran.project, ran.thread_id, ran.shell), (None, None, None));
        assert_eq!(ran.parsed, Default::default(), "a far path read as ours");
        assert!(ran.note.unwrap().contains("Tervin cannot check"));
        let after = (
            pane.builder.host().to_string(),
            pane.builder.cwd().to_string(),
        );
        assert_eq!(after, before);
        assert_eq!(pane.builder.standing(), None);
        assert!(!pane.builder.reports_commands());
        assert!(!pane.events.iter().any(|event| matches!(
            event,
            BlockEvent::Started(_) | BlockEvent::Finished(_) | BlockEvent::CwdChanged { .. }
        )));
        let hits: Vec<_> = pane
            .events
            .iter()
            .filter_map(|event| match event {
                BlockEvent::TriggerFired { block_id, line, .. } => Some((block_id, line)),
                _ => None,
            })
            .collect();
        assert_eq!(
            hits,
            [(&None, &None)],
            "the output matched and named no Block"
        );
        let said = pane.events.iter().rev().find_map(|event| match event {
            BlockEvent::IntegrationChanged { state, .. } => Some(state),
            _ => None,
        });
        assert!(
            matches!(said, Some(PaneIntegration::SetUp { .. })),
            "{said:?}"
        );
        // The window pairs the n-th start mark with the n-th Block.
        let starts = pane.marks.iter().filter(|mark| mark.starts_with('C'));
        assert_eq!(starts.count(), 3, "{:?}", pane.marks);
        assert_eq!(
            pane.builder.may_set_up().map(|_| ()),
            Err(FarRefusal::AlreadySetUp)
        );

        let _ = pane.session.kill();
        // Neither shell was given a file, and what is in its home is its own history at most.
        for entry in std::fs::read_dir(home.path()).unwrap().flatten() {
            assert_eq!(entry.file_name(), "history", "{argv:?} wrote a file");
        }
    }
}

#[test]
fn a_line_in_a_shell_that_never_says_it_is_reading_is_refused() {
    let home = tempfile::TempDir::new().unwrap();
    // macOS's own bash, 3.2, has no bracketed paste, which is what says a prompt is waiting.
    let old = std::process::Command::new("/bin/bash")
        .arg("--version")
        .output();
    if !old.is_ok_and(|run| String::from_utf8_lossy(&run.stdout).contains("version 3.")) {
        return;
    }
    let mut pane = Pane::open(&["/bin/bash", "-i"], home.path());
    pane.read_until("prompt", |pane| pane.text.contains("$ "));
    std::thread::sleep(Duration::from_millis(400));
    assert_eq!(
        pane.builder.may_set_up().map(|_| ()),
        Err(FarRefusal::NoPrompt)
    );
    let _ = pane.session.kill();
}

/// A chunk of a pane whose shell was given no secret, so every mark in it is unsigned.
fn unsigned(pane: &PaneId, bytes: &[u8]) -> PtyChunk {
    let mut batch = ChunkAssembler::new();
    batch.push(bytes);
    batch.take(pane.clone(), false, false)
}

fn over_ssh() -> (BlockBuilder, PaneId) {
    let pane = PaneId::new();
    let mut builder = BlockBuilder::new(
        pane.clone(),
        SessionId::new(),
        "/here",
        std::env::temp_dir(),
    );
    builder.set_launch_command(&["ssh".to_string(), "build".to_string()]);
    (builder, pane)
}

#[test]
fn only_marks_with_the_token_of_the_line_that_was_sent_make_a_card() {
    let (mut builder, pane) = over_ssh();
    let cycle = |token: &str| {
        format!(
            "\x1b]133;A{token}\x07\x1b]7373;cmd=bHM={token}\x07\x1b]133;C{token}\x07x\x1b]133;D;0{token}\x07"
        )
    };
    let cards = |builder: &mut BlockBuilder, text: &str| {
        let chunk = unsigned(&pane, text.as_bytes());
        let (marks, events) = builder.consume_with_marks(&chunk);
        let far = events
            .iter()
            .filter(|event| matches!(event, BlockEvent::FarStarted(_)))
            .count();
        let own = events
            .iter()
            .any(|event| matches!(event, BlockEvent::Started(_)));
        assert!(!own, "a card of this machine: {events:?}");
        (marks.len(), far)
    };

    assert_eq!(cards(&mut builder, &cycle(";far=ab12")), (0, 0), "not sent");
    builder.expect_far("ab12", TIMEOUT);
    assert_eq!(cards(&mut builder, &cycle("")), (0, 0));
    assert_eq!(cards(&mut builder, &cycle(";far=cd34")), (0, 0));
    assert_eq!(cards(&mut builder, &cycle(";far=ab12")), (3, 1));

    // A start only the window would have counted puts every later card on the wrong rows.
    assert_eq!(cards(&mut builder, "\x1b]133;Cx;far=ab12\x07"), (0, 0));

    // Nothing came in time, so what comes later is output.
    let (mut late, _) = over_ssh();
    late.expect_far("ab12", Duration::ZERO);
    assert_eq!(late.far_answer("ab12"), FarAnswer::Silent);
    assert_eq!(cards(&mut late, &cycle(";far=ab12")), (0, 0));
}

#[test]
fn a_mark_cut_anywhere_by_a_read_is_the_same_mark() {
    let whole = b"\x1b]133;A;far=ab12\x07$ \x1b]7373;cmd=bHM=;far=ab12\x07\x1b]133;C;far=ab12\x07out\r\n\x1b]133;D;2;far=ab12\x07";
    for cut in 1..whole.len() {
        let (mut builder, pane) = over_ssh();
        builder.expect_far("ab12", TIMEOUT);
        let mut assembler = ChunkAssembler::new();
        let mut marks = Vec::new();
        let mut events = Vec::new();
        for part in [&whole[..cut], &whole[cut..]] {
            assembler.push(part);
            let chunk = assembler.take(pane.clone(), false, false);
            let (more, made) = builder.consume_with_marks(&chunk);
            marks.extend(more);
            events.extend(made);
        }
        assert_eq!(marks, ["A;far=ab12", "C;far=ab12", "D;2;far=ab12"], "{cut}");
        let block = events.iter().find_map(|event| match event {
            BlockEvent::FarFinished(block) => Some(block),
            _ => None,
        });
        let block = block.unwrap_or_else(|| panic!("no card when cut at {cut}: {events:?}"));
        assert_eq!((block.command.as_str(), block.exit_code), ("ls", Some(2)));
        assert_eq!(block.host, "ssh build");
        assert_eq!(block.output.inline, b"out\r\n", "cut at {cut}");
    }
}

/// A pane at the prompt of its own shell.
fn at_its_own_prompt() -> (BlockBuilder, PaneId) {
    let pane = PaneId::new();
    let mut builder = BlockBuilder::new(
        pane.clone(),
        SessionId::new(),
        "/here",
        std::env::temp_dir(),
    );
    for text in [
        "\x1b]133;A\x07\x1b]133;B\x07",
        "\x1b]133;A\x07$ \x1b]133;B\x07",
    ] {
        builder.consume(&signed(&pane, text));
    }
    (builder, pane)
}

/// A chunk whose marks this pane's own shell signed.
fn signed(pane: &PaneId, text: &str) -> PtyChunk {
    let mut batch = ChunkAssembler::believing_every_mark();
    batch.push(text.as_bytes());
    batch.take(pane.clone(), false, false)
}

/// The pane's own shell is about to run `ssh build`.
const GOES_TO_BUILD: &str = "\x1b]7373;cmd=c3NoIGJ1aWxk\x07\x1b]133;C\x07";

#[test]
fn the_command_that_led_to_the_shell_ends_with_its_own_status() {
    let (mut builder, pane) = at_its_own_prompt();
    builder.consume(&signed(&pane, GOES_TO_BUILD));
    let led = builder.open_block_id().unwrap();
    builder.consume(&unsigned(&pane, b"Welcome to build\r\n"));
    builder.expect_far("ab12", TIMEOUT);
    let card = "\x1b]7373;cmd=bHM=;far=ab12\x07\x1b]133;C;far=ab12\x07there\r\n\
                \x1b]133;D;0;far=ab12\x07\x1b]133;A;far=ab12\x07";
    for text in ["\x1b]133;A;far=ab12\x07$ ", card] {
        let (_, events) = builder.consume_with_marks(&unsigned(&pane, text.as_bytes()));
        let ended = |event: &BlockEvent| matches!(event, BlockEvent::Finished(_));
        assert!(!events.iter().any(ended), "ssh still runs: {events:?}");
        assert_eq!(builder.open_block_id().as_ref(), Some(&led));
        assert_eq!(builder.standing(), None);
    }
    let events = builder.consume(&signed(&pane, "bye\r\n\x1b]133;D;7\x07"));
    let ended: Vec<_> = events
        .iter()
        .filter_map(|event| match event {
            BlockEvent::Finished(block) => Some(block),
            _ => None,
        })
        .collect();
    let [ssh] = ended[..] else {
        panic!("not one end: {events:?}")
    };
    assert_eq!((&ssh.id, ssh.exit_code), (&led, Some(7)));
    assert_eq!(ssh.output.inline, b"Welcome to build\r\n");
    assert!(ssh.note.as_ref().unwrap().contains("not kept here"));
    assert_eq!(builder.open_block_id(), None);
}

#[test]
fn what_was_typed_ahead_of_the_shell_is_half_a_line_at_its_prompt() {
    for (ahead, may) in [("", Ok(())), ("echo pending; ", Err(FarRefusal::HalfTyped))] {
        let (mut builder, pane) = at_its_own_prompt();
        builder.written(b"ssh build\r");
        builder.written(ahead.as_bytes());
        builder.consume(&signed(&pane, GOES_TO_BUILD));
        builder.consume(&unsigned(&pane, b"build:~$ \x1b[?2004h"));
        std::thread::sleep(Duration::from_millis(400));
        assert_eq!(builder.may_set_up().map(|_| ()), may, "{ahead:?}");
    }
}
