//! A cleanup caller needs a reaped child, not a shutdown request or a state bit.
#![cfg(unix)]

use agent_runtime::runtime::{AgentRuntime, LaunchConfig, Reached, RuntimeError};
use std::{os::unix::fs::PermissionsExt, path::Path, process::Command, time::Duration};
use tervin_core::{EventPayload, ThreadId};

fn process_exists(pid: &str) -> bool {
    Command::new("/bin/kill")
        .args(["-0", pid])
        .output()
        .unwrap()
        .status
        .success()
}

async fn waits_for_a_stubborn_protocol_child(claude: bool) {
    let Some(python) = tervin_core::binaries::locate("python3")
        .path()
        .map(Path::to_path_buf)
    else {
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    let script = dir.path().join("agent");
    let protocol = dir.path().join("agent.py");
    let source = r#"import json,os,sys,threading,time
open('agent.pid','w').write(str(os.getpid()))
def write_forever():
 while True:
  with open('heartbeat','a') as f: f.write('working\n')
  time.sleep(0.01)
threading.Thread(target=write_forever,daemon=True).start()
for line in sys.stdin:
 request=json.loads(line)
 if request.get('type')=='control_request':
  response={'type':'control_response','response':{'subtype':'success','request_id':request['request_id'],'response':{}}}
 else:
  method=request.get('method')
  result={'protocolVersion':1,'agentCapabilities':{}} if method=='initialize' else {'sessionId':'fixture'}
  response={'jsonrpc':'2.0','id':request['id'],'result':result}
 print(json.dumps(response),flush=True)
open('saw-eof','w').write('stdin was actually closed')
while True: time.sleep(1)
"#;
    std::fs::write(&protocol, source).unwrap();
    // A discovered Python may itself be a pyenv shell shim. A shell wrapper can
    // execute that shim, whereas a kernel shebang cannot chain interpreters.
    std::fs::write(
        &script,
        format!(
            "#!/bin/sh\nexec {} {} \"$@\"\n",
            shell_words::quote(python.to_str().unwrap()),
            shell_words::quote(protocol.to_str().unwrap())
        ),
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
    let runtime: Box<dyn AgentRuntime> = if claude {
        config.binary = Some(script.display().to_string());
        Box::new(agent_runtime::claude::ClaudeCodeRuntime::new())
    } else {
        Box::new(agent_runtime::acp::AcpRuntime::custom(
            "shutdown-fixture",
            "Shutdown fixture",
            python.display().to_string(),
            vec![protocol.display().to_string()],
        ))
    };
    // The outer limit is longer than the adapter's graceful shutdown period, but
    // short enough that a missing escalation cannot leave this test hanging.
    let launched = tokio::time::timeout(Duration::from_secs(10), runtime.launch(config))
        .await
        .unwrap()
        .unwrap();
    let pid = std::fs::read_to_string(dir.path().join("agent.pid")).unwrap_or_else(|e| {
        panic!(
            "fixture did not start: {e}; {:?}",
            launched.session.diagnostics()
        )
    });
    assert!(process_exists(&pid), "fixture child must really be running");
    // Waited for rather than asserted at launch: the writer is a thread the fixture starts
    // beside its protocol loop, and under load the handshake can finish before it is first
    // scheduled (#132). What matters below is that it was writing before shutdown. Ten
    // seconds is the launch's own bound above.
    let heartbeat = dir.path().join("heartbeat");
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    while std::fs::metadata(&heartbeat).map_or(0, |m| m.len()) == 0 {
        assert!(
            std::time::Instant::now() < deadline,
            "the fixture's writer never wrote"
        );
        tokio::time::sleep(Duration::from_millis(10)).await;
    }

    let result = tokio::time::timeout(
        Duration::from_secs(10),
        launched.session.shutdown_and_wait(),
    )
    .await;
    let still_running = process_exists(&pid);
    let eof_seen = dir.path().join("saw-eof").exists();
    let before = std::fs::metadata(dir.path().join("heartbeat"))
        .unwrap()
        .len();
    // Several writer intervals distinguish a stopped writer from a quiet instant.
    tokio::time::sleep(Duration::from_millis(100)).await;
    let after = std::fs::metadata(dir.path().join("heartbeat"))
        .unwrap()
        .len();
    if still_running {
        let _ = Command::new("/bin/kill").args(["-KILL", &pid]).output();
    }
    assert!(
        result.is_ok_and(|r| r.is_ok()),
        "shutdown must observe a reaped process"
    );
    assert!(
        !still_running,
        "shutdown returned before the child was reaped"
    );
    assert!(eof_seen, "the child must receive EOF before escalation");
    assert_eq!(after, before, "a child wrote after shutdown returned");
    launched.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn acp_shutdown_waits_for_a_child_that_survives_eof_and_stops_its_writes() {
    waits_for_a_stubborn_protocol_child(false).await;
}

#[tokio::test]
async fn claude_shutdown_waits_for_a_child_that_survives_eof_and_stops_its_writes() {
    waits_for_a_stubborn_protocol_child(true).await;
}

/// An agent whose start fails and which goes on writing after its stdin closed: `acp` refuses the
/// session, and the others stop reading once they have answered the first request.
async fn a_failed_start_leaves_nothing_running(adapter: &str) {
    let Some(python) = tervin_core::binaries::locate("python3")
        .path()
        .map(Path::to_path_buf)
    else {
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    let (script, protocol) = (dir.path().join("agent"), dir.path().join("agent.py"));
    let source = r#"import json,os,sys,time
open('agent.pid','w').write(str(os.getpid()))
def say(message): print(json.dumps(message),flush=True)
first=json.loads(sys.stdin.readline())
if ADAPTER=='acp':
 say({'jsonrpc':'2.0','id':first['id'],'result':{'protocolVersion':1,'agentCapabilities':{}}})
 second=json.loads(sys.stdin.readline())
 say({'jsonrpc':'2.0','id':second['id'],'error':{'code':-32000,'message':'no session here'}})
else:
 os.close(0)
 if ADAPTER=='claude':
  say({'type':'control_response','response':{'subtype':'success','request_id':first['request_id'],'response':{}}})
 else:
  say({'jsonrpc':'2.0','id':first['id'],'result':{}})
while True: time.sleep(1)
"#;
    std::fs::write(
        &protocol,
        source.replace("ADAPTER", &format!("'{adapter}'")),
    )
    .unwrap();
    std::fs::write(
        &script,
        format!(
            "#!/bin/sh\nexec {} {} \"$@\"\n",
            shell_words::quote(python.to_str().unwrap()),
            shell_words::quote(protocol.to_str().unwrap())
        ),
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
    config.binary = Some(script.display().to_string());
    config.prompt = Some("go".into());
    let runtime: Box<dyn AgentRuntime> = match adapter {
        "claude" => Box::new(agent_runtime::claude::ClaudeCodeRuntime::new()),
        "codex" => Box::new(agent_runtime::codex::CodexRuntime::new()),
        _ => Box::new(agent_runtime::acp::AcpRuntime::custom(
            "shutdown-fixture",
            "Shutdown fixture",
            script.display().to_string(),
            Vec::new(),
        )),
    };
    let failed = tokio::time::timeout(Duration::from_secs(20), runtime.launch(config))
        .await
        .expect("the launch did not answer");
    let pid = std::fs::read_to_string(dir.path().join("agent.pid")).expect("the agent never ran");
    let still_running = process_exists(&pid);
    if still_running {
        let _ = Command::new("/bin/kill").args(["-KILL", &pid]).output();
    }
    assert!(failed.is_err(), "{adapter}: the start was meant to fail");
    assert!(
        !still_running,
        "{adapter}: the launch was reported failed while its process ran on"
    );
}

#[tokio::test]
async fn an_acp_launch_is_not_reported_failed_while_its_process_runs() {
    a_failed_start_leaves_nothing_running("acp").await;
}

#[tokio::test]
async fn a_claude_launch_is_not_reported_failed_while_its_process_runs() {
    a_failed_start_leaves_nothing_running("claude").await;
}

#[tokio::test]
async fn a_codex_launch_is_not_reported_failed_while_its_process_runs() {
    a_failed_start_leaves_nothing_running("codex").await;
}

/// Larger than any pipe's buffer, so its write waits on the reader.
fn more_than_a_pipe_holds() -> String {
    "word ".repeat(200_000)
}

/// An agent that answers until it is asked for a turn and never reads again, its pipe left open.
/// `None` where Python is not installed.
fn stops_reading(dir: &Path, claude: bool) -> Option<Box<dyn AgentRuntime>> {
    let python = tervin_core::binaries::locate("python3")
        .path()?
        .to_path_buf();
    let (script, protocol) = (dir.join("agent"), dir.join("agent.py"));
    let source = r#"import json,os,sys,time
open('agent.pid','w').write(str(os.getpid()))
# A byte at a time, so that no part of the prompt is read ahead.
def line():
 got=b''
 while not got.endswith(b'\n'): got+=os.read(0,1)
 return json.loads(got)
for _ in range(ANSWERS):
 r=line()
 if r.get('type')=='control_request':
  said={'type':'control_response','response':{'subtype':'success','request_id':r['request_id'],'response':{}}}
 else:
  result={'protocolVersion':1,'agentCapabilities':{}} if r['method']=='initialize' else {'sessionId':'s'}
  said={'jsonrpc':'2.0','id':r['id'],'result':result}
 print(json.dumps(said),flush=True)
while True: time.sleep(1)
"#;
    let answers = if claude { "1" } else { "2" };
    std::fs::write(&protocol, source.replace("ANSWERS", answers)).unwrap();
    std::fs::write(
        &script,
        format!(
            "#!/bin/sh\nexec {} {} \"$@\"\n",
            shell_words::quote(python.to_str().unwrap()),
            shell_words::quote(protocol.to_str().unwrap())
        ),
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
    let limit = Duration::from_millis(500);
    Some(if claude {
        Box::new(agent_runtime::claude::ClaudeCodeRuntime::new().with_prompt_limit(limit))
    } else {
        Box::new(
            agent_runtime::acp::AcpRuntime::custom(
                "reads-nothing",
                "Reads nothing",
                script.display().to_string(),
                Vec::new(),
            )
            .with_prompt_limit(limit),
        )
    })
}

/// Whether the fixture in `dir` still runs, which is then ended.
fn left_running(dir: &Path) -> bool {
    let pid = std::fs::read_to_string(dir.join("agent.pid")).expect("the agent never ran");
    let running = process_exists(&pid);
    if running {
        let _ = Command::new("/bin/kill").args(["-KILL", &pid]).output();
    }
    running
}

#[tokio::test]
async fn a_claude_launch_fails_when_its_agent_never_reads_the_first_prompt() {
    let dir = tempfile::tempdir().unwrap();
    let Some(runtime) = stops_reading(dir.path(), true) else {
        return;
    };
    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
    config.binary = Some(dir.path().join("agent").display().to_string());
    config.prompt = Some(more_than_a_pipe_holds());
    let answered = tokio::time::timeout(Duration::from_secs(20), runtime.launch(config)).await;
    let running = left_running(dir.path());
    let failed = answered
        .expect("the launch waited on an agent that reads nothing")
        .err()
        .expect("the launch was meant to fail");
    assert!(!running, "reported failed while its process ran on");
    // How much of it was read is not known, so it is never said that it was not sent.
    assert!(
        matches!(
            &failed,
            RuntimeError::Dispatch {
                reached: Reached::PossiblySent,
                ..
            }
        ),
        "{failed}"
    );
}

/// As a handoff's is, after the launch: the write ends, and so does the agent.
async fn a_prompt_nobody_reads_ends_the_session(claude: bool) {
    let dir = tempfile::tempdir().unwrap();
    let Some(runtime) = stops_reading(dir.path(), claude) else {
        return;
    };
    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
    config.binary = Some(dir.path().join("agent").display().to_string());
    let launched = tokio::time::timeout(Duration::from_secs(20), runtime.launch(config))
        .await
        .unwrap()
        .unwrap();
    let session = &launched.session;
    let sent = session.send_input(more_than_a_pipe_holds(), Vec::new());
    let sent = tokio::time::timeout(Duration::from_secs(20), sent).await;
    let ended = tokio::time::timeout(Duration::from_secs(20), session.shutdown_and_wait()).await;
    let running = left_running(dir.path());
    let failed = sent.expect("the send waited on an agent that reads nothing");
    assert!(
        matches!(
            &failed,
            Err(RuntimeError::Dispatch {
                reached: Reached::PossiblySent,
                ..
            })
        ),
        "{failed:?}"
    );
    ended.expect("the stop did not answer").unwrap();
    assert!(!running, "its process ran on");
    // The rest of a line may be missing, so nothing is written after it.
    assert!(!session.is_running());
}

#[tokio::test]
async fn a_claude_session_ends_when_its_agent_never_reads_a_prompt() {
    a_prompt_nobody_reads_ends_the_session(true).await;
}

#[tokio::test]
async fn an_acp_session_ends_when_its_agent_never_reads_a_prompt() {
    a_prompt_nobody_reads_ends_the_session(false).await;
}

struct DelayedPermission {
    requested: tokio::sync::Notify,
    released: tokio::sync::Notify,
}

#[async_trait::async_trait]
impl agent_runtime::runtime::PermissionArbiter for DelayedPermission {
    async fn decide(
        &self,
        _: agent_runtime::runtime::ArbiterRequest<'_>,
    ) -> agent_runtime::runtime::ArbiterDecision {
        self.requested.notify_one();
        self.released.notified().await;
        agent_runtime::runtime::ArbiterDecision::Allow
    }
}

#[tokio::test]
async fn acp_shutdown_prevents_an_earlier_permission_request_from_writing_afterward() {
    let Some(python) = tervin_core::binaries::locate("python3")
        .path()
        .map(Path::to_path_buf)
    else {
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    let script = dir.path().join("agent.py");
    std::fs::write(&script, r#"import json,os,sys
for line in sys.stdin:
 r=json.loads(line)
 method=r.get('method')
 result={'protocolVersion':1,'agentCapabilities':{}} if method=='initialize' else {'sessionId':'fixture'}
 print(json.dumps({'jsonrpc':'2.0','id':r['id'],'result':result}),flush=True)
 if method=='session/new':
  print(json.dumps({'jsonrpc':'2.0','id':999,'method':'fs/write_text_file','params':{'sessionId':'fixture','path':os.path.join(os.getcwd(),'late-write'),'content':'too late'}}),flush=True)
"#).unwrap();
    let permission = std::sync::Arc::new(DelayedPermission {
        requested: tokio::sync::Notify::new(),
        released: tokio::sync::Notify::new(),
    });
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "fixture",
        "Fixture",
        python.display().to_string(),
        vec![script.display().to_string()],
    )
    .with_arbiter(permission.clone());
    let mut launched = runtime
        .launch(LaunchConfig::new(
            ThreadId::new(),
            dir.path().display().to_string(),
        ))
        .await
        .unwrap();
    tokio::time::timeout(Duration::from_secs(10), permission.requested.notified())
        .await
        .unwrap();
    assert!(
        !dir.path().join("late-write").exists(),
        "fixture must be waiting before it writes"
    );
    launched.session.shutdown_and_wait().await.unwrap();
    permission.released.notify_one();
    // Waiting for the emitted patch observes the actual write if a held callback
    // survives shutdown. The bound lets the correctly refused path settle too.
    let _ = tokio::time::timeout(Duration::from_millis(250), async {
        while let Some(event) = launched.events.recv().await {
            if matches!(
                event.payload,
                tervin_core::EventPayload::PatchApplied { .. }
            ) {
                break;
            }
        }
    })
    .await;
    assert!(
        !dir.path().join("late-write").exists(),
        "a pending request wrote after shutdown returned"
    );
}

async fn codex_fixture(
    finish: bool,
) -> Option<(tempfile::TempDir, agent_runtime::runtime::LaunchedSession)> {
    let python = tervin_core::binaries::locate("python3")
        .path()?
        .to_path_buf();
    let dir = tempfile::tempdir().unwrap();
    let protocol = dir.path().join("codex.py");
    let binary = dir.path().join("codex");
    std::fs::write(&protocol, r#"import json,os,time
with open('launches','a') as f: f.write('turn\n')
open('agent.pid','w').write(str(os.getpid()))
print(json.dumps({'type':'thread.started','thread_id':'fixture-session'}),flush=True)
if os.environ['FIXTURE_FINISH']=='yes':
 print(json.dumps({'type':'turn.completed','usage':{'input_tokens':0,'cached_input_tokens':0,'output_tokens':0}}),flush=True)
else:
 while True:
  with open('heartbeat','a') as f: f.write('working\n')
  time.sleep(0.01)
"#).unwrap();
    std::fs::write(
        &binary,
        format!(
            "#!/bin/sh\nexec {} {} \"$@\"\n",
            shell_words::quote(python.to_str().unwrap()),
            shell_words::quote(protocol.to_str().unwrap())
        ),
    )
    .unwrap();
    std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o700)).unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string())
        .with_prompt("first turn");
    config.binary = Some(binary.display().to_string());
    // This fake speaks `codex exec`; the app-server is tested in `codex_app_server.rs`.
    config.permission_mode = Some(agent_runtime::codex::runtime::EXEC_MODE.to_string());
    config.env = vec![(
        "FIXTURE_FINISH".into(),
        if finish { "yes" } else { "no" }.into(),
    )];
    let launched = agent_runtime::codex::CodexRuntime::new()
        .launch(config)
        .await
        .unwrap();
    // The adapter launches before its first protocol event arrives. Observe that
    // event's session id so the fixture really can resume a second turn.
    tokio::time::timeout(Duration::from_secs(10), async {
        while launched.session.session_metadata().resume_id.is_none()
            || (finish && launched.session.is_running())
        {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    Some((dir, launched))
}

#[tokio::test]
async fn codex_shutdown_reaps_the_active_turn_and_stops_its_writes_before_returning() {
    let Some((dir, launched)) = codex_fixture(false).await else {
        return;
    };
    let pid = std::fs::read_to_string(dir.path().join("agent.pid")).unwrap();
    assert!(
        process_exists(&pid),
        "fixture must have an active Codex process"
    );
    let result = tokio::time::timeout(
        Duration::from_secs(10),
        launched.session.shutdown_and_wait(),
    )
    .await;
    let still_running = process_exists(&pid);
    let before = std::fs::metadata(dir.path().join("heartbeat"))
        .unwrap()
        .len();
    tokio::time::sleep(Duration::from_millis(100)).await;
    let after = std::fs::metadata(dir.path().join("heartbeat"))
        .unwrap()
        .len();
    if still_running {
        let _ = Command::new("/bin/kill").args(["-KILL", &pid]).output();
    }
    assert!(
        result.is_ok_and(|r| r.is_ok()),
        "Codex shutdown must observe a reaped process"
    );
    assert!(
        !still_running,
        "Codex shutdown returned before the child was reaped"
    );
    assert_eq!(before, after, "Codex wrote after shutdown returned");
}

#[tokio::test]
async fn codex_shutdown_closes_an_idle_resumable_session_without_spawning_again() {
    let Some((dir, launched)) = codex_fixture(true).await else {
        return;
    };
    assert!(
        launched.session.accepts_input(),
        "fixture must have a resumable session"
    );
    assert!(
        !launched.session.is_running(),
        "fixture must be between turns"
    );
    launched
        .session
        .shutdown_and_wait()
        .await
        .expect("an idle session can be closed");
    assert!(
        launched
            .session
            .send_input("too late".into(), Vec::new())
            .await
            .is_err(),
        "shutdown allowed a fresh turn to start"
    );
    assert!(
        !launched.session.accepts_input(),
        "a stopped session still offers another prompt"
    );
    assert_eq!(
        std::fs::read_to_string(dir.path().join("launches")).unwrap(),
        "turn\n",
        "shutdown spawned another process"
    );
    launched.session.shutdown_and_wait().await.unwrap();
}

/// Launch an agent that answers the handshake, reads the prompt and does what `then` says, with
/// the runtime's threads held up, and answer with the event that ended its Thread. `None` where
/// Python is not installed.
async fn how_it_ended(
    then: &str,
) -> Option<(EventPayload, agent_runtime::runtime::LaunchedSession)> {
    let python = tervin_core::binaries::locate("python3")
        .path()?
        .to_path_buf();
    let dir = tempfile::tempdir().unwrap();
    let (script, protocol) = (dir.path().join("agent"), dir.path().join("agent.py"));
    let source = r#"import json,os,subprocess,sys
def say(m,flush=False): print(json.dumps(m),flush=flush)
first=json.loads(sys.stdin.readline())
say({'type':'control_response','response':{'subtype':'success','request_id':first['request_id'],'response':{}}},True)
sys.stdin.readline()
"#;
    std::fs::write(&protocol, format!("{source}{then}\n")).unwrap();
    std::fs::write(
        &script,
        format!(
            "#!/bin/sh\nexec {} {} \"$@\"\n",
            shell_words::quote(python.to_str().unwrap()),
            shell_words::quote(protocol.to_str().unwrap())
        ),
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
    config.binary = Some(script.display().to_string());
    config.prompt = Some("go".into());
    let mut launched = agent_runtime::claude::ClaudeCodeRuntime::new()
        .launch(config)
        .await
        .unwrap();
    // As a loaded machine holds them: the process has gone, and what it wrote is still in the
    // pipe, when the reader and the reaper next run, each on a thread of its own.
    for _ in 0..2 {
        tokio::spawn(async { std::thread::sleep(Duration::from_millis(300)) });
    }
    let ended = async {
        loop {
            let event = launched.events.recv().await.expect("no event ended it");
            if matches!(
                event.payload,
                EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
            ) {
                return event.payload;
            }
        }
    };
    // Below the ten seconds a helper below holds the pipe for.
    let ended = tokio::time::timeout(Duration::from_secs(8), ended).await;
    let ended = ended.expect("nothing said that the session ended");
    Some((ended, launched))
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_result_written_just_before_the_agent_exits_is_not_lost() {
    // Less than a pipe holds, so the process can go with all of it unread.
    let then = r#"for i in range(500): say({'type':'assistant','message':{'content':[{'type':'text','text':'line %d'%i}]}})
say({'type':'result','subtype':'success','is_error':False,'result':'the answer'},True)
os._exit(0)"#;
    // A race, which one launch could win by luck.
    for run in 0..5 {
        let Some((ended, _)) = how_it_ended(then).await else {
            return;
        };
        assert!(
            matches!(&ended, EventPayload::ThreadCompleted { result, .. } if result.as_deref() == Some("the answer")),
            "run {run}: {ended:?}"
        );
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_agent_that_exits_is_said_to_have_ended_while_a_helper_holds_its_output() {
    let then = "subprocess.Popen(['/bin/sleep','10'],stdin=subprocess.DEVNULL)\nos._exit(0)";
    if let Some((ended, _)) = how_it_ended(then).await {
        assert!(
            matches!(ended, EventPayload::ThreadFailed { .. }),
            "{ended:?}"
        );
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_result_a_helper_writes_after_the_end_was_announced_is_not_a_second_end() {
    // Past the two seconds the reader is waited for.
    let then = r#"late=json.dumps({'type':'result','subtype':'success','is_error':False,'result':'late'})
subprocess.Popen(['/bin/sh','-c','sleep 4; echo "$1"; touch written','sh',late],stdin=subprocess.DEVNULL)
os._exit(0)"#;
    let Some((ended, mut launched)) = how_it_ended(then).await else {
        return;
    };
    assert!(
        matches!(ended, EventPayload::ThreadFailed { .. }),
        "{ended:?}"
    );
    // The channel closes only with the session, so what comes in the meantime is all there is.
    let later = tokio::time::timeout(Duration::from_secs(5), async {
        while let Some(event) = launched.events.recv().await {
            if matches!(event.payload, EventPayload::ThreadCompleted { .. }) {
                return;
            }
        }
        std::future::pending::<()>().await
    });
    assert!(later.await.is_err(), "it ended a second time");
}
