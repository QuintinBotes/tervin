//! A Claude Code conversation copied, and one shortened (#1017).
//!
//! Driven through the real adapter over real pipes. The peer is a small Python `claude` that keeps
//! transcripts as Claude Code does, so what is shown is what Tervin sends and what it does when the
//! copy turns out to be the original. That a real Claude Code copies is
//! `a_real_conversation_is_copied_and_shortened_and_the_original_is_unchanged`, which costs turns
//! and is gated.

use agent_runtime::claude::ClaudeCodeRuntime;
use agent_runtime::runtime::{AgentRuntime, LaunchConfig, LaunchedSession};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tervin_core::{EventPayload, TervinEvent, ThreadId};

const PYTHON: &str = "/usr/bin/python3";
/// For an interpreter's startup on a loaded machine, not a product timeout.
const SCRIPTED: Duration = Duration::from_secs(30);
/// A one-word answer, or a summary of three, and still finite.
const LIVE: Duration = Duration::from_secs(240);

const ORIGINAL: &str = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COPY: &str = "22222222-2222-4222-8222-222222222222";

/// `same` goes on in the original; `mute` does so and names it only in its result; `writes` names a
/// copy and writes in the original's file; `gone` ends before it is asked anything; `errs` answers
/// its first turn with an error; `failed` cannot shorten, and `slow` never finishes doing it.
const PEER: &str = r#"
import json, os, sys
def say(o): print(json.dumps(o), flush=True)
if '--version' in sys.argv:
    print('2.1.358 (Claude Code)'); sys.exit(0)
scenario, home = os.environ['SCENARIO'], os.environ['CLAUDE_CONFIG_DIR']
def log(o):
    with open(os.path.join(home, 'peer.log'), 'a') as out: out.write(json.dumps(o) + '\n')
log({'argv': sys.argv[1:], 'pid': os.getpid()})
if scenario == 'gone':
    sys.stderr.write('Error: No conversation found with session ID\n'); sys.exit(1)
session = 'ORIGINAL' if scenario in ('same', 'mute') else 'COPY'
written = 'COPY' if scenario not in ('same', 'mute', 'writes') else 'ORIGINAL'
turns = 0
for line in sys.stdin:
    m = json.loads(line)
    if m['type'] == 'control_request':
        say({'type': 'control_response', 'response': {'subtype': 'success', 'request_id': m['request_id']}})
        continue
    log({'said': m['message']['content']})
    turns += 1
    if scenario != 'mute': say({'type': 'system', 'subtype': 'init', 'session_id': session, 'cwd': os.getcwd(), 'model': 'm', 'tools': []})
    with open(os.path.join(home, 'projects', 'p', written + '.jsonl'), 'a') as out:
        out.write(json.dumps({'cwd': os.getcwd(), 'type': 'user'}) + '\n')
    if m['message']['content'] == '/compact':
        if scenario == 'slow': continue
        if scenario == 'failed':
            say({'type': 'system', 'subtype': 'status', 'status': None, 'compact_result': 'failed', 'compact_error': 'too short', 'session_id': session})
        else:
            say({'type': 'system', 'subtype': 'compact_boundary', 'session_id': session, 'compact_metadata': {'trigger': 'manual', 'pre_tokens': 1234}})
    say({'type': 'result', 'subtype': 'success', 'is_error': scenario == 'errs' and turns == 1, 'result': 'ok', 'session_id': session})
    log({'answered': True})
"#;

struct World {
    dir: tempfile::TempDir,
}

impl World {
    fn new() -> Option<Self> {
        if !Path::new(PYTHON).is_file() {
            eprintln!("skipped: the peer needs {PYTHON}");
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("home/projects/p")).unwrap();
        std::fs::create_dir_all(dir.path().join("work")).unwrap();
        let program = dir.path().join("claude");
        let peer = PEER.replace("ORIGINAL", ORIGINAL).replace("COPY", COPY);
        std::fs::write(&program, format!("#!{PYTHON}\n{peer}")).unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let world = Self { dir };
        std::fs::write(world.original(), "{\"cwd\":\"/elsewhere\"}\n").unwrap();
        Some(world)
    }

    fn original(&self) -> PathBuf {
        self.dir
            .path()
            .join(format!("home/projects/p/{ORIGINAL}.jsonl"))
    }

    fn config(&self, scenario: &str) -> LaunchConfig {
        let cwd = self.dir.path().join("work").display().to_string();
        let mut config = LaunchConfig::new(ThreadId::new(), cwd);
        config.binary = Some(self.dir.path().join("claude").display().to_string());
        config.isolation = tervin_core::Isolation::Worktree;
        let home = self.dir.path().join("home").display().to_string();
        config.env = vec![
            ("SCENARIO".into(), scenario.into()),
            ("CLAUDE_CONFIG_DIR".into(), home),
        ];
        config
    }

    fn log(&self) -> Vec<serde_json::Value> {
        std::fs::read_to_string(self.dir.path().join("home/peer.log"))
            .unwrap_or_default()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }
}

/// Events up to the end of a turn, or of the session.
async fn turn(launched: &mut LaunchedSession, limit: Duration) -> Vec<TervinEvent> {
    let mut events = Vec::new();
    tokio::time::timeout(limit, async {
        while let Some(event) = launched.events.recv().await {
            let over = matches!(
                event.payload,
                EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
            );
            events.push(event);
            if over {
                break;
            }
        }
    })
    .await
    .expect("the turn did not end");
    events
}

fn note(runtime: &ClaudeCodeRuntime) -> String {
    runtime.capabilities().fork.note().unwrap().to_string()
}

#[tokio::test]
async fn a_copy_is_asked_for_by_flag_and_one_that_was_watched_changes_what_the_capability_says() {
    let Some(world) = World::new() else { return };
    let runtime = ClaudeCodeRuntime::new();
    assert!(note(&runtime).contains("none has been checked here"));
    let mut launched = runtime
        .fork(ORIGINAL, world.config("copies"))
        .await
        .unwrap();
    let argv = world.log()[0]["argv"].to_string();
    assert!(
        argv.contains(&format!(r#""--resume","{ORIGINAL}""#)),
        "{argv}"
    );
    assert!(argv.contains("--fork-session"), "{argv}");
    // Nothing has been sent, so nothing has been seen, and the copy has no name to resume by.
    assert!(note(&runtime).contains("none has been checked here"));
    assert_eq!(launched.session.session_metadata().resume_id, None);

    let before = std::fs::read(world.original()).unwrap();
    (launched
        .session
        .send_input("go on".into(), Vec::new())
        .await)
        .unwrap();
    let events = turn(&mut launched, SCRIPTED).await;
    assert!(events.iter().any(|e| e.kind() == "thread.completed"));
    let id = launched.session.session_metadata().resume_id;
    assert_eq!(id.as_deref(), Some(COPY));
    assert_eq!(std::fs::read(world.original()).unwrap(), before);
    assert!(note(&runtime).contains("was seen to answer"));
    let said = launched.session.diagnostics();
    assert!(said.iter().any(|d| d.message.contains("is as it was")));
    launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_copy_that_is_the_original_is_stopped_and_says_where_the_prompt_may_be() {
    for scenario in ["same", "mute", "writes"] {
        let Some(world) = World::new() else { return };
        let runtime = ClaudeCodeRuntime::new();
        let mut launched = runtime
            .fork(ORIGINAL, world.config(scenario))
            .await
            .unwrap();
        (launched
            .session
            .send_input("go on".into(), Vec::new())
            .await)
            .unwrap();
        let events = turn(&mut launched, SCRIPTED).await;
        let Some(EventPayload::ThreadFailed { reason, .. }) = events.last().map(|e| &e.payload)
        else {
            panic!("{scenario}: {events:?}")
        };
        // Below the first line, which is the part the timeline draws under the row.
        let (_, below) = reason.split_once('\n').expect("the timeline hides it");
        assert!(below.contains("may be in the original"), "{reason}");
        let pid = world.log()[0]["pid"].to_string();
        let alive = || {
            let asked = std::process::Command::new("/bin/kill")
                .args(["-0", &pid])
                .output();
            asked.unwrap().status.success()
        };
        // By the watch: nothing else has asked it to end yet.
        let stopped = tokio::time::timeout(SCRIPTED, async {
            while alive() {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        });
        stopped.await.expect("it was left at work in the original");
        assert!(note(&runtime).contains("none has been checked here"));
        tokio::time::timeout(SCRIPTED, launched.session.shutdown_and_wait())
            .await
            .expect("it was not stopped")
            .unwrap();
        assert!((launched.session.send_input("more".into(), Vec::new()).await).is_err());
    }
}

#[tokio::test]
async fn a_copys_failed_turn_is_not_counted_as_a_copy_seen_and_the_next_one_is() {
    let Some(world) = World::new() else { return };
    let runtime = ClaudeCodeRuntime::new();
    let mut launched = runtime.fork(ORIGINAL, world.config("errs")).await.unwrap();
    for (says, seen) in [
        ("go on", "none has been checked here"),
        ("again", "was seen to answer"),
    ] {
        (launched.session.send_input(says.into(), Vec::new()).await).unwrap();
        turn(&mut launched, SCRIPTED).await;
        assert!(note(&runtime).contains(seen), "{says}");
    }
    launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn no_prompt_goes_beside_a_shortening_and_none_is_asked_for_in_a_turn() {
    let Some(world) = World::new() else { return };
    let launched = (ClaudeCodeRuntime::new().launch(world.config("slow")).await).unwrap();
    launched.session.compact().await.unwrap();
    let refused = launched.session.send_input("more".into(), Vec::new()).await;
    let refused = refused
        .expect_err("it went beside the shortening")
        .to_string();
    assert!(
        refused.contains("is shortening the conversation"),
        "{refused}"
    );
    assert!(launched.session.compact().await.is_err());
    launched.session.interrupt().await.unwrap();
    (launched.session.send_input("more".into(), Vec::new()).await).unwrap();
    let refused = launched.session.compact().await.unwrap_err().to_string();
    assert!(refused.contains("a turn is running"), "{refused}");
    launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_copy_that_cannot_begin_fails_the_launch_in_claude_codes_words() {
    let Some(world) = World::new() else { return };
    let runtime = ClaudeCodeRuntime::new();
    let refused = (runtime.fork(ORIGINAL, world.config("gone")).await).err();
    let refused = refused.expect("nothing was left to copy").to_string();
    assert!(refused.contains("No conversation found"), "{refused}");
    let unsaved = (runtime.fork(COPY, world.config("copies")).await).err();
    let unsaved = unsaved.expect("there is no such file").to_string();
    assert!(unsaved.contains("no saved conversation"), "{unsaved}");
}

#[tokio::test]
async fn shortening_sends_compact_alone_and_says_what_claude_code_reported() {
    let Some(world) = World::new() else { return };
    let mut launched = (ClaudeCodeRuntime::new()
        .launch(world.config("copies"))
        .await)
        .unwrap();
    assert!(!launched.session.mid_turn(), "it has been asked nothing");
    launched.session.compact().await.unwrap();
    assert!(launched.session.mid_turn() || launched.session.session_metadata().resume_id.is_some());
    let events = turn(&mut launched, SCRIPTED).await;
    assert!(!launched.session.mid_turn());
    assert_eq!(world.log()[1]["said"], "/compact");
    let compacted = (events.iter())
        .find(|e| e.kind() == "context.compacted")
        .expect("it is not on the timeline");
    assert!(matches!(
        compacted.payload,
        EventPayload::ContextCompacted {
            automatic: Some(false),
            tokens_before: Some(1234),
            tokens_after: None
        }
    ));
    launched.session.shutdown().await.unwrap();

    let mut launched = (ClaudeCodeRuntime::new()
        .launch(world.config("failed"))
        .await)
        .unwrap();
    launched.session.compact().await.unwrap();
    let events = turn(&mut launched, SCRIPTED).await;
    assert!(events.iter().any(|e| matches!(
        &e.payload,
        EventPayload::DiagnosticDetected { message, .. } if message == "too short"
    )));
    assert!(!events.iter().any(|e| e.kind() == "context.compacted"));
    launched.session.shutdown().await.unwrap();
}

/// Costs about five short turns: `TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime --test
/// claude_fork -- --nocapture a_real_conversation`.
#[tokio::test]
async fn a_real_conversation_is_copied_and_shortened_and_the_original_is_unchanged() {
    if std::env::var("TERVIN_LIVE_CLAUDE").as_deref() != Ok("1") {
        return;
    }
    let (first, second) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let runtime = ClaudeCodeRuntime::new();
    let config = |dir: &tempfile::TempDir| {
        let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
        config.model = Some("haiku".into());
        // Named on the launch, as a profile does: Tervin does not say which folder is used where
        // only its own environment moved it, and then leaves the original's file unread.
        if let Ok(folder) = std::env::var("CLAUDE_CONFIG_DIR") {
            config.env.push(("CLAUDE_CONFIG_DIR".into(), folder));
        }
        config
    };
    let mut original = runtime.launch(config(&first)).await.unwrap();
    let ask = |text: &str| text.to_string();
    let prompt = ask("The word is quince. Reply with the single word: noted");
    original.session.send_input(prompt, vec![]).await.unwrap();
    turn(&mut original, LIVE).await;
    let id = original.session.session_metadata().resume_id.unwrap();
    original.session.shutdown_and_wait().await.unwrap();

    let mut copy = runtime.fork(&id, config(&second)).await.unwrap();
    let prompt = ask("Which word did I give you? Reply with that word only.");
    copy.session.send_input(prompt, vec![]).await.unwrap();
    let events = turn(&mut copy, LIVE).await;
    let words = format!("{events:?}").to_lowercase();
    assert!(
        words.contains("quince"),
        "the copy remembers nothing: {words}"
    );
    let copied = copy.session.session_metadata().resume_id.unwrap();
    assert_ne!(copied, id);
    let said = note(&runtime);
    eprintln!("RECORD original={id} copy={copied} capability={said}");
    assert!(
        said.contains("was seen to answer"),
        "{:?}",
        copy.session.diagnostics()
    );

    for text in ["Name three rivers.", "Name three lakes."] {
        copy.session.send_input(ask(text), vec![]).await.unwrap();
        turn(&mut copy, LIVE).await;
    }
    copy.session.compact().await.unwrap();
    let events = turn(&mut copy, LIVE).await;
    let compacted = events.iter().find(|e| e.kind() == "context.compacted");
    eprintln!("RECORD compacted={compacted:?}");
    copy.session.shutdown_and_wait().await.unwrap();
    assert!(compacted.is_some(), "{events:?}");
}
