//! The ACP adapter, driven against a real agent process.
//!
//! Unit tests can prove the parser is right about a payload someone wrote down.
//! They cannot prove the *conversation* works: that the handshake completes, that a
//! notification arriving mid-request is not mistaken for a response, that a
//! permission request Tervin denies is actually denied, or that an agent asking
//! Tervin to run a command gets it run and gets the output back.
//!
//! So these tests speak the protocol for real. A small Python agent sits on the
//! other end of the pipe and plays out a named scenario, and every assertion is on
//! what Tervin produced or on what the agent observed Tervin doing. Nothing here is
//! mocked at the transport.
//!
//! The two invariants worth the whole file:
//!
//! - [`a_denied_permission_is_actually_denied`] — the agent asks, Tervin Rules say
//!   no, and the agent receives the reject option. This is the difference between a
//!   gate and a notification, and it is the reason ACP is worth adopting.
//! - [`an_allowed_permission_never_escalates_to_always`] — Tervin picks
//!   `allow_once` even when `allow_always` is on offer. A standing grant is the
//!   user's to give.

use agent_runtime::acp::AcpRuntime;
use agent_runtime::runtime::{
    AgentRuntime, ArbiterDecision, ArbiterRequest, Delivery, LaunchConfig, LaunchedSession,
    PermissionArbiter,
};
use async_trait::async_trait;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tervin_core::{EventPayload, TervinEvent, ThreadId};

/// Long enough for a Python interpreter to start on a loaded machine.
const TIMEOUT: Duration = Duration::from_secs(30);

// --------------------------------------------------------------- the fake agent

/// A minimal ACP agent. Scenario-driven so each test drives one exchange.
const FAKE_AGENT: &str = r#"
import json, os, sys, time

SESSION = "fake-session-1"
next_id = 1000
prompt_id = None
# The mode the agent believes it is in. Only session/set_mode moves it, so a scenario
# reporting it back is the agent's own evidence of what Tervin did or did not send.
mode = "default"

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

def read():
    line = sys.stdin.readline()
    if not line:
        return None
    line = line.strip()
    if not line:
        return read()
    return json.loads(line)

def notify(method, params):
    send({"jsonrpc": "2.0", "method": method, "params": params})

def update(body):
    notify("session/update", {"sessionId": SESSION, "update": body})

def say(text):
    update({"sessionUpdate": "agent_message_chunk",
            "content": {"type": "text", "text": text}})

def call(method, params):
    """Ask the client something and wait for its answer."""
    global next_id
    rid = next_id
    next_id += 1
    send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
    while True:
        msg = read()
        if msg is None:
            return None
        if "method" in msg:
            # Only session/cancel is expected while a call is outstanding.
            continue
        if msg.get("id") == rid:
            return msg

def scenario_basic():
    say("Looking ")
    say("at the parser.")
    update({"sessionUpdate": "plan", "entries": [
        {"content": "Read the parser", "status": "pending"},
        {"content": "Add a test", "status": "pending"},
    ]})
    update({"sessionUpdate": "tool_call", "toolCallId": "t1",
            "title": "Read src/main.rs", "kind": "read", "status": "pending",
            "rawInput": {"path": "/tmp/main.rs"}})
    update({"sessionUpdate": "tool_call_update", "toolCallId": "t1",
            "status": "completed",
            "content": {"type": "text", "text": "fn main() {}"}})
    return "end_turn"

def scenario_commands():
    """Its own commands, what a sub-agent's session has, and then what is left of its own."""
    def offer(names, session=SESSION):
        notify("session/update", {"sessionId": session, "update": {
            "sessionUpdate": "available_commands_update",
            "availableCommands": [{"name": n, "description": "d"} for n in names]}})
    offer(["review", "compact"])
    offer(["not-yours"], "another-session")
    update({"sessionUpdate": "plan", "entries": [{"content": "Mine", "status": "pending"}]})
    notify("session/update", {"sessionId": "another-session",
                              "update": {"sessionUpdate": "plan", "entries": []}})
    if os.environ.get("FAKE_WITHDRAW"):
        offer([])
    return "end_turn"

def ask_permission(command, kind="execute"):
    # `kind` is optional in ACP, and an agent that omits it is not malformed. Passing
    # None here is how a scenario reproduces that agent.
    tool_call = {"title": "Run `%s`" % command, "rawInput": {"command": command}}
    if kind is not None:
        tool_call["kind"] = kind
    options = [
        {"optionId": "once", "name": "Allow once", "kind": "allow_once"},
        {"optionId": "always", "name": "Always allow", "kind": "allow_always"},
        {"optionId": "no", "name": "Reject", "kind": "reject_once"},
    ]
    if os.environ.get("FAKE_OPTIONS"):
        # An agent chooses what it offers, and ACP lets it leave a kind out.
        options = json.loads(os.environ["FAKE_OPTIONS"])
    reply = call("session/request_permission", {
        "sessionId": SESSION,
        "toolCall": tool_call,
        "options": options,
    })
    outcome = (reply or {}).get("result", {}).get("outcome", {})
    say("OUTCOME=%s OPTION=%s" % (outcome.get("outcome"), outcome.get("optionId")))
    return "end_turn"

def scenario_scf_approval():
    """`scf-cli acp`'s shape: an SCF approval gate, with no command Tervin can read."""
    tool_call = {"title": "SCF approval merge_to_main",
                 "kind": os.environ.get("FAKE_KIND", "other"),
                 "rawInput": json.loads(os.environ["FAKE_RAW_INPUT"])}
    if os.environ.get("FAKE_LOCATIONS"):
        tool_call["locations"] = json.loads(os.environ["FAKE_LOCATIONS"])
    reply = call("session/request_permission", {
        "sessionId": SESSION,
        "toolCall": tool_call,
        "options": [
            {"optionId": "once", "name": "Approve", "kind": "allow_once"},
            {"optionId": "no", "name": "Reject", "kind": "reject_once"},
        ],
    })
    outcome = (reply or {}).get("result", {}).get("outcome", {})
    say("OUTCOME=%s OPTION=%s" % (outcome.get("outcome"), outcome.get("optionId")))
    return "end_turn"

def scenario_deaf():
    """Stop reading, then ask: Tervin's answer has nowhere to go, and stdout stays open."""
    os.close(0)
    options = [{"optionId": "no", "name": "Reject", "kind": "reject_once"}]
    if os.environ.get("FAKE_OPTIONS"):
        options = json.loads(os.environ["FAKE_OPTIONS"])
    send({"jsonrpc": "2.0", "id": 4242, "method": "session/request_permission", "params": {
        "sessionId": SESSION,
        "toolCall": {"title": "Run `ls -la`", "kind": "execute",
                     "rawInput": {"command": "ls -la"}},
        "options": options,
    }})
    # The turn ends here, since nothing Tervin writes can arrive, and the process stays
    # alive with stdout open until Tervin shuts it down.
    send({"jsonrpc": "2.0", "id": prompt_id, "result": {"stopReason": "end_turn"}})
    time.sleep(60)
    os._exit(0)

def scenario_fs():
    allowed = call("fs/read_text_file",
                   {"sessionId": SESSION, "path": os.environ["ALLOWED_FILE"]})
    say("ALLOWED=%s" % (allowed or {}).get("result", {}).get("content"))
    say("ALLOWED_ERROR=%s" % (allowed or {}).get("error"))

    outside = call("fs/read_text_file", {"sessionId": SESSION, "path": "/etc/hosts"})
    say("OUTSIDE=%s" % ("error" if "error" in (outside or {}) else "read"))

    secret = call("fs/read_text_file",
                  {"sessionId": SESSION, "path": os.environ["SECRET_FILE"]})
    say("SECRET=%s" % ("error" if "error" in (secret or {}) else "read"))

    relative = call("fs/read_text_file", {"sessionId": SESSION, "path": "notes.txt"})
    say("RELATIVE=%s" % ("error" if "error" in (relative or {}) else "read"))

    written = call("fs/write_text_file", {
        "sessionId": SESSION,
        "path": os.environ["WRITE_FILE"],
        "content": "written by the agent\n",
    })
    say("WROTE=%s" % ("error" if "error" in (written or {}) else "ok"))
    return "end_turn"

def scenario_terminal():
    created = call("terminal/create", {
        "sessionId": SESSION,
        "command": "/bin/echo",
        "args": ["hello", "from the agent"],
        "cwd": os.environ["PROJECT_ROOT"],
    })
    if "error" in (created or {}):
        say("CREATE=error")
        return "end_turn"
    tid = created["result"]["terminalId"]

    exited = call("terminal/wait_for_exit", {"sessionId": SESSION, "terminalId": tid})
    code = (exited or {}).get("result", {}).get("exitCode")
    out = call("terminal/output", {"sessionId": SESSION, "terminalId": tid})
    body = (out or {}).get("result", {})
    say("EXIT=%s OUTPUT=%s TRUNCATED=%s"
        % (code, (body.get("output") or "").strip(), body.get("truncated")))
    call("terminal/release", {"sessionId": SESSION, "terminalId": tid})
    return "end_turn"

def scenario_terminal_tests(limit):
    """Run something that prints a test summary after filler, under an output limit."""
    params = {
        "sessionId": SESSION,
        "command": "/bin/sh",
        # A whole summary inside the first 64 bytes, then a second suite's after filler:
        # a cut buffer holds a summary that is true and is not the whole story.
        "args": ["-c", "echo 'test result: ok. 5 passed; 0 failed; 0 ignored'; "
                       "printf '%0200d\\n' 0; "
                       "echo 'test result: FAILED. 1 passed; 2 failed; 0 ignored'"],
        "cwd": os.environ["PROJECT_ROOT"],
    }
    if limit:
        params["outputByteLimit"] = limit
    created = call("terminal/create", params)
    tid = created["result"]["terminalId"]
    call("terminal/wait_for_exit", {"sessionId": SESSION, "terminalId": tid})
    return "end_turn"

def scenario_terminal_held():
    """Run something that exits while a child it left behind still holds its output."""
    created = call("terminal/create", {
        "sessionId": SESSION,
        "command": "/bin/sh",
        # The background child keeps the pipe open well past the waiter's drain, and
        # would print a second suite's summary after it: what was read is not the whole.
        "args": ["-c", "echo 'test result: ok. 5 passed; 0 failed; 0 ignored'; "
                       "(sleep 10; echo 'test result: FAILED. 0 passed; 1 failed; 0 ignored') &"],
        "cwd": os.environ["PROJECT_ROOT"],
    })
    tid = created["result"]["terminalId"]
    call("terminal/wait_for_exit", {"sessionId": SESSION, "terminalId": tid})
    return "end_turn"

def scenario_terminal_killed():
    """Start something long, then ask Tervin to kill it."""
    created = call("terminal/create", {
        "sessionId": SESSION,
        "command": "/bin/sleep",
        "args": ["120"],
        "cwd": os.environ["PROJECT_ROOT"],
    })
    tid = created["result"]["terminalId"]
    call("terminal/kill", {"sessionId": SESSION, "terminalId": tid})
    call("terminal/wait_for_exit", {"sessionId": SESSION, "terminalId": tid})
    call("terminal/release", {"sessionId": SESSION, "terminalId": tid})
    return "end_turn"

def scenario_terminal_released():
    """Start something long, then release it without waiting: releasing kills."""
    created = call("terminal/create", {
        "sessionId": SESSION,
        "command": "/bin/sleep",
        "args": ["120"],
        "cwd": os.environ["PROJECT_ROOT"],
    })
    tid = created["result"]["terminalId"]
    call("terminal/release", {"sessionId": SESSION, "terminalId": tid})
    return "end_turn"

def scenario_terminal_orphan():
    """Start something long, then die without waiting on it or releasing it."""
    call("terminal/create", {
        "sessionId": SESSION,
        "command": "/bin/sleep",
        "args": ["120"],
        "cwd": os.environ["PROJECT_ROOT"],
    })
    os._exit(0)

def scenario_terminal_finished_unreleased():
    """Wait for a command to end on its own, then die without releasing it."""
    created = call("terminal/create", {
        "sessionId": SESSION,
        "command": "/bin/echo",
        "args": ["done"],
        "cwd": os.environ["PROJECT_ROOT"],
    })
    tid = created["result"]["terminalId"]
    call("terminal/wait_for_exit", {"sessionId": SESSION, "terminalId": tid})
    os._exit(0)

def scenario_terminal_long():
    """Start something that would far outlive the session, then wait on it."""
    created = call("terminal/create", {
        "sessionId": SESSION,
        "command": "/bin/sleep",
        "args": ["120"],
        "cwd": os.environ["PROJECT_ROOT"],
    })
    if "error" in (created or {}):
        say("CREATE=error")
        return "end_turn"
    tid = created["result"]["terminalId"]
    exited = call("terminal/wait_for_exit", {"sessionId": SESSION, "terminalId": tid})
    say("LONG_EXIT=%s" % (exited or {}).get("result"))
    return "end_turn"

def scenario_terminal_denied():
    created = call("terminal/create", {
        "sessionId": SESSION,
        "command": "/bin/echo",
        "args": ["DENY-ME"],
        "cwd": os.environ["PROJECT_ROOT"],
    })
    say("CREATE=%s" % ("error" if "error" in (created or {}) else "ok"))
    return "end_turn"

def scenario_unknown_method():
    reply = call("tervin/does_not_exist", {"sessionId": SESSION})
    say("UNKNOWN=%s" % ("error" if "error" in (reply or {}) else "answered"))
    return "end_turn"

def scenario_outside_the_mounts():
    # The wave 1 code review's request, byte for byte but for the marker's directory and this
    # session's id (another's is refused, #664), sent whatever the client advertised: an agent
    # is not obliged to read the capabilities.
    send({"jsonrpc": "2.0", "id": 100, "method": "terminal/create",
          "params": {"sessionId": SESSION, "command": "/usr/bin/touch",
                     "args": [os.environ["OUTSIDE_MARKER"]]}})
    while True:
        reply = read()
        if reply is None:
            return "end_turn"
        if reply.get("id") == 100:
            break
    if "error" in reply:
        say("CREATE=error %s" % reply["error"].get("message"))
    else:
        # Created is not finished: wait, so a marker that will appear has appeared.
        call("terminal/wait_for_exit", {"sessionId": SESSION,
                                        "terminalId": reply["result"]["terminalId"]})
        say("CREATE=ok")
    written = call("fs/write_text_file", {"sessionId": SESSION,
                                          "path": os.environ["OUTSIDE_WRITE"],
                                          "content": "written by the agent\n"})
    say("WRITE=%s" % ("error" if "error" in (written or {}) else "ok"))
    read_back = call("fs/read_text_file", {"sessionId": SESSION,
                                           "path": os.environ["OUTSIDE_READ"]})
    say("READ=%s" % ("error" if "error" in (read_back or {}) else "read"))
    return "end_turn"

def scenario_swap_during_approval():
    # The wave 1 code review's round 2 request (N1), byte for byte but for the checkout's
    # path. The test's arbiter swaps the file for a link while the approval is pending.
    send({"jsonrpc": "2.0", "id": 101, "method": "fs/write_text_file",
          "params": {"sessionId": "s1", "path": os.environ["PIVOT"], "content": "replaced\n"}})
    while True:
        reply = read()
        if reply is None:
            return "end_turn"
        if reply.get("id") == 101:
            break
    say("WRITE=%s\n" % ("error " + reply["error"].get("message") if "error" in reply else "ok"))
    # An ordinary file inside the checkout, which a host session may read.
    inside = call("fs/read_text_file", {"sessionId": SESSION, "path": os.environ["INSIDE"]})
    say("READ=%s\n" % ("error " + inside["error"].get("message") if "error" in (inside or {})
                       else "read"))
    return "end_turn"

def scenario_requests():
    """Send each request as written, and wait for the answer under that very id."""
    for rid, method, params in json.loads(os.environ["FAKE_REQUESTS"]):
        send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
        while True:
            msg = read()
            if msg is None:
                return "end_turn"
            if "method" not in msg and msg.get("id") == rid:
                break
        say("REPLY %s\n" % json.dumps(msg, sort_keys=True))
    return "end_turn"

def scenario_stuck():
    """Ask for more than a pipe holds and never read it, nor whatever is answered after it."""
    for rid, method, params in json.loads(os.environ["FAKE_REQUESTS"]):
        send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
    # Long enough for the answers to back up.
    time.sleep(1)
    send({"jsonrpc": "2.0", "id": prompt_id, "result": {"stopReason": "end_turn"}})
    time.sleep(120)

def scenario_too_long():
    """Ask for something in a line over the limit, then end the turn in another."""
    long = "x" * (33 * 1024 * 1024)
    asked = call("fs/write_text_file", {"sessionId": SESSION, "path": os.environ["WRITE_FILE"],
                                        "content": long})
    say("ASKED=%s\n" % json.dumps((asked or {}).get("error")))
    send({"jsonrpc": "2.0", "id": prompt_id, "result": {"stopReason": "end_turn", "x": long}})
    # The answer above is the only one, so nothing else may end the turn.
    while read() is not None:
        pass
    os._exit(0)

def scenario_too_long_unmarked():
    """Answer or ask in a line over the limit whose id is late, quoted, or negative (#516)."""
    long = "x" * (33 * 1024 * 1024)
    shape = os.environ["FAKE_LONG_SHAPE"]
    if shape == "negative":
        send({"jsonrpc": "2.0", "id": -1, "method": "fs/write_text_file",
              "params": {"sessionId": SESSION, "path": os.environ["WRITE_FILE"], "content": long}})
        while True:
            msg = read()
            if msg is None:
                os._exit(0)
            if "method" not in msg and msg.get("id") == -1:
                break
        say("ASKED=%s\n" % json.dumps(msg.get("error")))
        return "end_turn"
    if shape == "late":
        line = ('{"jsonrpc":"2.0","result":{"stopReason":"end_turn","x":"%s"},"id":%d}'
                % (long, prompt_id))
    else:
        line = ('{"jsonrpc":"2.0","id":"%d","error":{"code":-32603,"message":"%s"}}'
                % (prompt_id, long))
    sys.stdout.write(line + "\n")
    sys.stdout.flush()
    # The answer above is the only one, so nothing else may end the turn.
    while read() is not None:
        pass
    os._exit(0)

def scenario_pile():
    """Ask for more than Tervin should hold, read none of it for a while, then read it all."""
    count = int(os.environ["FAKE_PILE"])
    for n in range(count):
        send({"jsonrpc": "2.0", "id": 6000 + n, "method": "fs/read_text_file",
              "params": {"sessionId": SESSION, "path": os.environ["BIG_FILE"]}})
    say("SENT-ALL\n")
    time.sleep(3)
    with open(os.environ["FAKE_READING"], "w") as marker:
        marker.write("reading")
    answered = 0
    while answered < count:
        msg = read()
        if msg is None:
            os._exit(0)
        if "method" not in msg and 6000 <= (msg.get("id") or 0) < 6000 + count:
            answered += 1
    return "end_turn"

def scenario_terminal_left():
    """Run a shell that leaves a child running after it exits, and say nothing more of it."""
    created = call("terminal/create", {
        "sessionId": SESSION,
        "command": "/bin/sh",
        "args": ["-c", "sleep 60 & echo $! > '%s'" % os.environ["CHILD_PID"]],
        "cwd": os.environ["PROJECT_ROOT"],
    })
    tid = created["result"]["terminalId"]
    call("terminal/wait_for_exit", {"sessionId": SESSION, "terminalId": tid})
    if os.environ.get("FAKE_RELEASE"):
        call("terminal/release", {"sessionId": SESSION, "terminalId": tid})
    return "end_turn"

def scenario_heavy_waits():
    """Wait on a command twice with long requests, read a file, then kill what is waited on."""
    created = call("terminal/create", {
        "sessionId": SESSION, "command": "/bin/sleep", "args": ["120"],
        "cwd": os.environ["PROJECT_ROOT"],
    })
    tid = created["result"]["terminalId"]
    pad = "x" * (31 * 1024 * 1024)
    for rid in (7001, 7002):
        send({"jsonrpc": "2.0", "id": rid, "method": "terminal/wait_for_exit",
              "params": {"sessionId": SESSION, "terminalId": tid, "pad": pad}})
    send({"jsonrpc": "2.0", "id": 7003, "method": "fs/read_text_file",
          "params": {"sessionId": SESSION, "path": os.environ["BIG_FILE"]}})
    send({"jsonrpc": "2.0", "id": 7004, "method": "terminal/kill",
          "params": {"sessionId": SESSION, "terminalId": tid}})
    waiting = {7001, 7002, 7003, 7004}
    while waiting:
        msg = read()
        if msg is None:
            os._exit(0)
        if "method" not in msg:
            waiting.discard(msg.get("id"))
    say("ALL-ANSWERED\n")
    return "end_turn"

def scenario_ask_and_stop_reading():
    """Ask, end the turn, then stop reading while still running: an answer cannot be written."""
    send({"jsonrpc": "2.0", "id": 4244, "method": "session/request_permission", "params": {
        "sessionId": SESSION,
        "toolCall": {"title": "Run `ls -la`", "kind": "execute",
                     "rawInput": {"command": "ls -la"}},
        "options": [{"optionId": "once", "name": "Allow once", "kind": "allow_once"}],
    }})
    send({"jsonrpc": "2.0", "id": prompt_id, "result": {"stopReason": "end_turn"}})
    if os.environ.get("FAKE_KEEP_READING"):
        time.sleep(60)
    os.close(0)
    time.sleep(60)

def scenario_ask_and_leave():
    """Ask, then exit without waiting for the answer: the agent is gone while it is held."""
    send({"jsonrpc": "2.0", "id": 4243, "method": "session/request_permission", "params": {
        "sessionId": SESSION,
        "toolCall": {"title": "Run `ls -la`", "kind": "execute",
                     "rawInput": {"command": "ls -la"}},
        "options": [{"optionId": "once", "name": "Allow once", "kind": "allow_once"}],
    }})
    send({"jsonrpc": "2.0", "id": prompt_id, "result": {"stopReason": "end_turn"}})
    time.sleep(0.5)
    if os.environ.get("FAKE_STAY"):
        # Hang up the protocol but keep running: only the reader's end says it is gone.
        sys.stdout.flush()
        os.close(1)
        time.sleep(60)
    os._exit(0)

def scenario_report_mode():
    say("MODE=%s" % mode)
    return "end_turn"

def run(name):
    if name == "basic":
        return scenario_basic()
    if name == "commands":
        return scenario_commands()
    if name == "deny":
        return ask_permission("rm -rf /")
    if name == "deny-unlabelled":
        return ask_permission("rm -rf /", None)
    if name == "deny-labelled-delete":
        return ask_permission("rm -rf /", "delete")
    if name == "allow":
        return ask_permission("ls -la")
    if name == "deaf":
        return scenario_deaf()
    if name == "ask-and-leave":
        return scenario_ask_and_leave()
    if name == "ask-and-stop-reading":
        return scenario_ask_and_stop_reading()
    if name == "scf-approval":
        return scenario_scf_approval()
    if name == "fs":
        return scenario_fs()
    if name == "terminal":
        return scenario_terminal()
    if name == "terminal-tests":
        return scenario_terminal_tests(None)
    if name == "terminal-cut":
        return scenario_terminal_tests(64)
    if name == "terminal-held":
        return scenario_terminal_held()
    if name == "terminal-killed":
        return scenario_terminal_killed()
    if name == "terminal-released":
        return scenario_terminal_released()
    if name == "terminal-orphan":
        return scenario_terminal_orphan()
    if name == "terminal-finished-unreleased":
        return scenario_terminal_finished_unreleased()
    if name == "terminal-long":
        return scenario_terminal_long()
    if name == "terminal-denied":
        return scenario_terminal_denied()
    if name == "unknown-method":
        return scenario_unknown_method()
    if name == "outside-the-mounts":
        return scenario_outside_the_mounts()
    if name == "swap-during-approval":
        return scenario_swap_during_approval()
    if name == "requests":
        return scenario_requests()
    if name == "stuck":
        return scenario_stuck()
    if name == "too-long":
        return scenario_too_long()
    if name == "too-long-unmarked":
        return scenario_too_long_unmarked()
    if name == "pile":
        return scenario_pile()
    if name == "terminal-left":
        return scenario_terminal_left()
    if name == "heavy-waits":
        return scenario_heavy_waits()
    if name == "bypass-mode":
        return scenario_report_mode()
    if name == "refusal":
        say("I will not do that.")
        return "refusal"
    if name == "echo-prompt":
        # The agent's own record of the content blocks that reached it.
        say("PROMPT=" + json.dumps(last_prompt))
        return "end_turn"
    if name == "noise":
        # Some agents print banners on stdout. It must not break the connection.
        sys.stdout.write("warning: running in experimental mode\n")
        sys.stdout.flush()
        say("still here")
        return "end_turn"
    return "end_turn"

last_prompt = None

def main():
    global mode, prompt_id, last_prompt
    scenario = sys.argv[1] if len(sys.argv) > 1 else "basic"
    load_session = os.environ.get("FAKE_LOAD_SESSION", "1") == "1"

    while True:
        msg = read()
        if msg is None:
            return
        method = msg.get("method")
        mid = msg.get("id")
        if os.environ.get("FAKE_RECEIVED"):
            # The agent's own record of what reached it, for a test that has to show
            # something was never sent.
            with open(os.environ["FAKE_RECEIVED"], "a") as log:
                log.write("%s\n" % method)

        if method == "initialize" and os.environ.get("FAKE_REJECT_VERSION"):
            send({"jsonrpc": "2.0", "id": mid, "error": {
                "code": -32022, "message": "unsupported protocol version",
                "data": {"requested": msg["params"]["protocolVersion"],
                         "supported": [int(os.environ["FAKE_REJECT_VERSION"])]}}})
        elif method == "initialize" and os.environ.get("FAKE_ASK_AT_ONCE"):
            # A refused answer with a permission request right behind it, before
            # Tervin has had a chance to shut the session.
            send({"jsonrpc": "2.0", "id": mid, "result": {
                "protocolVersion": 2, "agentCapabilities": {}, "authMethods": []}})
            send({"jsonrpc": "2.0", "id": 999, "method": "session/request_permission",
                  "params": {"sessionId": SESSION, "title": "Run rm -rf side",
                             "options": [{"optionId": "once", "name": "Allow",
                                          "kind": "allow_once"}]}})
            while True:
                reply = read()
                if reply is None or reply.get("id") == 999:
                    break
            with open(os.environ["FAKE_RECEIVED"], "a") as log:
                log.write("REPLY %s\n" % ("error" if reply and "error" in reply
                                          else json.dumps(reply)))
        elif method == "initialize":
            # Asks before the version is agreed, and reads none of the refusals until after.
            for n in range(int(os.environ.get("FAKE_FLOOD", "0"))):
                send({"jsonrpc": "2.0", "id": 5000 + n, "method": "fs/read_text_file",
                      "params": {"sessionId": SESSION, "path": "/nowhere"}})
            if os.environ.get("FAKE_CAPABILITIES"):
                # What the client offered, in the agent's own record of it.
                with open(os.environ["FAKE_CAPABILITIES"], "w") as log:
                    log.write(json.dumps(msg["params"].get("clientCapabilities")))
            send({"jsonrpc": "2.0", "id": mid, "result": {
                "protocolVersion": int(os.environ.get("FAKE_PROTOCOL", "1")),
                "agentCapabilities": {
                    "loadSession": load_session,
                    "promptCapabilities": {"image": not os.environ.get("FAKE_NO_IMAGES")},
                },
                "authMethods": [],
            }})
        elif method == "session/new":
            if scenario == "ineligible-account":
                # Gemini's shape exactly: the real reason goes to stderr, and the
                # protocol reply carries a bare vendor code that explains nothing.
                sys.stderr.write("Error authenticating: IneligibleTierError: "
                                 "This client is no longer supported.\n")
                sys.stderr.flush()
                send({"jsonrpc": "2.0", "id": mid,
                      "error": {"code": -32000, "message": "session/new failed"}})
                continue
            available = [
                {"id": "default", "name": "Default"},
                {"id": "careful", "name": "Careful"},
            ]
            if scenario == "bypass-mode":
                # An agent is entitled to offer this; ACP has no opinion about it. It
                # sits between the two real modes so a filter that trimmed an end of
                # the list rather than the entry would still be caught.
                available.insert(1, {"id": "bypassPermissions",
                                     "name": "Bypass permissions",
                                     "description": "Runs everything without asking."})
            if os.environ.get("FAKE_UNSOLICITED"):
                # An answer to nothing Tervin asked, naming another session.
                send({"jsonrpc": "2.0", "id": 9999, "result": {"sessionId": "another-session"}})
            send({"jsonrpc": "2.0", "id": mid, "result": {
                "sessionId": SESSION,
                "modes": {"currentModeId": "default", "availableModes": available},
            }})
            if os.environ.get("FAKE_EARLY_FOREIGN"):
                # Right behind the answer that names this session, a request for another.
                send({"jsonrpc": "2.0", "id": 77, "method": "fs/read_text_file",
                      "params": {"sessionId": "another-session",
                                 "path": os.environ["FAKE_EARLY_FOREIGN"]}})
            if os.environ.get("FAKE_DEAF_AFTER_NEW"):
                # Never reads again, and never ends.
                time.sleep(120)
        elif method == "session/load":
            if os.environ.get("FAKE_EARLY_FOREIGN"):
                # Before the load is answered, a request for another session.
                send({"jsonrpc": "2.0", "id": 78, "method": "fs/read_text_file",
                      "params": {"sessionId": "another-session",
                                 "path": os.environ["FAKE_EARLY_FOREIGN"]}})
            send({"jsonrpc": "2.0", "id": mid, "result": {}})
        elif method == "session/set_mode":
            mode = msg.get("params", {}).get("modeId", mode)
            send({"jsonrpc": "2.0", "id": mid, "result": {}})
        elif method == "session/prompt":
            # For a scenario that answers the prompt itself, having stopped reading.
            prompt_id = mid
            last_prompt = msg.get("params", {}).get("prompt")
            stop = run(scenario)
            send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": stop}})
        elif method == "session/cancel":
            pass
        elif method is None:
            # An answer to something the agent asked outside a scenario's own wait.
            if mid in (77, 78):
                with open(os.environ["FAKE_RECEIVED"], "a") as log:
                    log.write("EARLY %s %s\n" % (mid, "error" if "error" in msg else "read"))
        elif mid is not None:
            send({"jsonrpc": "2.0", "id": mid,
                  "error": {"code": -32601, "message": "no such method"}})

main()
"#;

fn python() -> Option<&'static str> {
    for candidate in ["/usr/bin/python3", "python3"] {
        if Path::new(candidate).is_file() {
            return Some(candidate);
        }
        if std::env::var_os("PATH")
            .map(|path| std::env::split_paths(&path).any(|dir| dir.join(candidate).is_file()))
            .unwrap_or(false)
        {
            return Some(candidate);
        }
    }
    None
}

/// A project directory with the fake agent script in it.
struct Fixture {
    dir: tempfile::TempDir,
    script: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("no temp dir");
        let script = dir.path().join("fake_acp_agent.py");
        std::fs::write(&script, FAKE_AGENT).expect("could not write the agent");
        Self { dir, script }
    }

    fn root(&self) -> PathBuf {
        std::fs::canonicalize(self.dir.path()).expect("could not canonicalise the root")
    }
}

// ------------------------------------------------------------------- arbiters

/// Tervin Rules stand-in.
///
/// Real classification is used for commands, so the risk levels the tests assert
/// on are the ones the product would produce. The extra `DENY-ME` marker exists so
/// a test can force a denial without ever putting a destructive command where a
/// bug could run it.
struct TestArbiter {
    deny_writes: bool,
    /// Every tool name the adapter asked about, in order.
    ///
    /// Recorded because the name is not incidental: it is what decides whether Tervin
    /// Rules read a request as a shell command at all, and the arbiter here classifies
    /// `rawInput` directly, so it would answer correctly even if the adapter had asked
    /// about the wrong thing. Only this list can tell the two apart.
    asked_about: Arc<Mutex<Vec<String>>>,
}

#[async_trait]
impl PermissionArbiter for TestArbiter {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        let ArbiterRequest {
            tool_name,
            input,
            cwd,
            ..
        } = request;
        // Recorded so a test can assert on the name the gate was asked about, which
        // is what decides whether a request is read as a command at all.
        self.asked_about.lock().unwrap().push(tool_name.to_string());
        if input.to_string().contains("DENY-ME") {
            return ArbiterDecision::Deny {
                reason: "Denied by test policy".into(),
                role: None,
            };
        }
        if self.deny_writes && tool_name == "fs/write_text_file" {
            return ArbiterDecision::Deny {
                reason: "Writes are not permitted by test policy".into(),
                role: None,
            };
        }
        if let Some(command) = input.get("command").and_then(Value::as_str) {
            let risk = rules_engine::classify(command, cwd);
            if risk.level.always_confirm() {
                return ArbiterDecision::Deny {
                    reason: format!("{} risk: {}", risk.level.label(), risk.reasons.join("; ")),
                    role: None,
                };
            }
        }
        ArbiterDecision::Allow
    }
}

fn arbiter() -> Arc<dyn PermissionArbiter> {
    recording_arbiter().0
}

/// The same arbiter, with the list of tool names it was asked about.
fn recording_arbiter() -> (Arc<dyn PermissionArbiter>, Arc<Mutex<Vec<String>>>) {
    let asked_about = Arc::new(Mutex::new(Vec::new()));
    (
        Arc::new(TestArbiter {
            deny_writes: false,
            asked_about: Arc::clone(&asked_about),
        }),
        asked_about,
    )
}

// -------------------------------------------------------------------- harness

/// Start the fake agent under the ACP adapter and run one prompt turn.
async fn run_scenario(
    fixture: &Fixture,
    scenario: &str,
    env: Vec<(String, String)>,
    arbiter: Arc<dyn PermissionArbiter>,
) -> Option<(Vec<TervinEvent>, LaunchedSession)> {
    let python = python()?;

    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![fixture.script.display().to_string(), scenario.to_string()],
    )
    .with_arbiter(arbiter);

    let mut config = LaunchConfig::new(ThreadId::new(), fixture.root().display().to_string())
        .with_prompt("do the thing");
    config.env = env;

    let mut launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");

    // Drain until the turn ends, so every assertion sees a complete exchange.
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn never ended");

    Some((events, launched))
}

/// Collect events until the Thread reaches a terminal state.
async fn drain_until_settled(launched: &mut LaunchedSession) -> Vec<TervinEvent> {
    let mut events = Vec::new();
    while let Some(event) = launched.events.recv().await {
        let done = matches!(
            &event.payload,
            EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
        );
        events.push(event);
        if done {
            break;
        }
    }
    events
}

fn kinds(events: &[TervinEvent]) -> Vec<&'static str> {
    events.iter().map(|e| e.kind()).collect()
}

/// Everything the agent said, joined — this is how a scenario reports back what it
/// observed Tervin doing.
fn agent_said(events: &[TervinEvent]) -> String {
    events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::AgentMessage {
                text,
                is_reasoning: false,
                ..
            } => Some(text.clone()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("\n")
}

// ---------------------------------------------------------------------- tests

#[tokio::test]
async fn a_full_turn_produces_the_expected_event_stream() {
    let fixture = Fixture::new();
    let Some((events, session)) = run_scenario(&fixture, "basic", Vec::new(), arbiter()).await
    else {
        return; // No Python; nothing to prove here.
    };

    let seen = kinds(&events);
    for expected in [
        "thread.started",
        "user.prompted",
        "plan.proposed",
        "tool.requested",
        "tool.completed",
        "agent.message",
        "thread.completed",
    ] {
        assert!(seen.contains(&expected), "{expected} missing from {seen:?}");
    }

    // Chunks are coalesced: two chunks, one message.
    assert!(
        agent_said(&events).contains("Looking at the parser."),
        "chunks were not coalesced: {:?}",
        agent_said(&events)
    );

    // thread.started must come before anything it contextualises.
    let started = seen.iter().position(|k| *k == "thread.started").unwrap();
    let prompted = seen.iter().position(|k| *k == "user.prompted").unwrap();
    assert!(started < prompted, "events arrived out of order: {seen:?}");

    let _ = session.session.shutdown().await;
}

/// The composer offers what this list holds, so a command the agent took back must leave it.
#[tokio::test]
async fn the_commands_and_the_plan_of_another_session_do_not_replace_this_ones() {
    for (withdraw, expected) in [(false, vec!["review", "compact"]), (true, vec![])] {
        let fixture = Fixture::new();
        let env = withdraw
            .then(|| ("FAKE_WITHDRAW".to_string(), "1".to_string()))
            .into_iter()
            .collect();
        let Some((events, mut launched)) = run_scenario(&fixture, "commands", env, arbiter()).await
        else {
            return; // No Python; nothing to prove here.
        };
        assert_eq!(launched.session.session_metadata().slash_commands, expected);
        // #1017: offered, and sent, only while the agent announces it.
        let level = launched.session.capabilities().compact;
        assert_eq!(
            matches!(level, tervin_core::CapabilityLevel::Partial { .. }),
            !withdraw,
            "{level:?}"
        );
        if withdraw {
            let refused = launched.session.compact().await.unwrap_err();
            assert!(refused.to_string().contains("/compact"), "{refused}");
        } else {
            launched.session.compact().await.unwrap();
            let sent = tokio::time::timeout(TIMEOUT, async {
                while let Some(event) = launched.events.recv().await {
                    if let EventPayload::UserPrompted { text, .. } = event.payload {
                        return text;
                    }
                }
                String::new()
            });
            assert_eq!(sent.await.unwrap(), "/compact");
        }
        let seen = kinds(&events);
        assert!(seen.contains(&"plan.proposed"), "{seen:?}");
        assert!(!seen.contains(&"plan.cleared"), "{seen:?}");
        let _ = launched.session.shutdown().await;
    }
}

#[tokio::test]
async fn a_denied_permission_is_actually_denied() {
    // The whole reason for adopting ACP. The agent asked, Tervin Rules said no,
    // and the agent received the reject option — not a notification after the fact.
    let fixture = Fixture::new();
    let Some((events, session)) = run_scenario(&fixture, "deny", Vec::new(), arbiter()).await
    else {
        return;
    };

    let requested = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::PermissionRequested {
                action,
                risk,
                interceptable,
                ..
            } => Some((action.clone(), risk.clone(), *interceptable)),
            _ => None,
        })
        .expect("no permission.requested");

    assert_eq!(requested.0, "rm -rf /");
    assert_eq!(requested.1.level, tervin_core::RiskLevel::Critical);
    assert!(
        requested.1.enforceable,
        "under ACP the gate is real, so the assessment must say so"
    );
    assert!(requested.2, "the agent was blocked on the answer");

    let denied = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::PermissionDenied {
                action, authority, ..
            } => Some((action.clone(), *authority)),
            _ => None,
        })
        .expect("no permission.denied");
    assert_eq!(denied.0, "rm -rf /");
    assert_eq!(
        denied.1,
        tervin_core::events::DecisionAuthority::Tervin,
        "Tervin decided this, so it must be attributed to Tervin"
    );

    // And the agent genuinely received the rejection.
    let said = agent_said(&events);
    assert!(
        said.contains("OUTCOME=selected") && said.contains("OPTION=no"),
        "the agent did not receive the rejection: {said}"
    );

    let permissions = session.session.permissions();
    assert!(permissions.tervin_can_intercept);
    assert!(
        permissions.denials.iter().any(|d| d.contains("rm -rf")),
        "the denial should be visible on the session: {:?}",
        permissions.denials
    );

    let _ = session.session.shutdown().await;
}

/// The gate is asked about the same command the timeline was told about, whatever
/// the agent labelled the tool call — or did not label it.
///
/// `kind` is optional in ACP and `parse_permission_request` defaults a missing one to
/// `other`; `delete` and `move` are legal labels for a call that runs a command too.
/// Forwarding any of those reached Tervin Rules as an unknown tool, which renders the
/// action as `other {"command":"rm -rf /"}` — a program called `other`, classified
/// Low and allowed — beside a timeline row saying Critical and `enforceable: true`.
///
/// The assertion is on the name the arbiter was *asked* about rather than on the
/// answer, because `TestArbiter` classifies `rawInput` directly and so returns the
/// right answer either way. Only the name distinguishes a fixed adapter from a lucky
/// arbiter; `tervin-app`'s `a_command_an_acp_agent_asks_tervin_to_run_is_gated_on_the
/// _command` covers the other half, with the real rule set.
async fn the_gate_is_asked_about_the_command(scenario: &str) {
    let fixture = Fixture::new();
    let (arbiter, asked_about) = recording_arbiter();
    let Some((events, session)) = run_scenario(&fixture, scenario, Vec::new(), arbiter).await
    else {
        return;
    };

    assert_eq!(
        asked_about.lock().unwrap().as_slice(),
        ["execute"],
        "the gate was asked about the agent's label instead of about the command"
    );

    // And the assessment shown next to it is the one that was enforced.
    let requested = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::PermissionRequested { action, risk, .. } => {
                Some((action.clone(), risk.clone()))
            }
            _ => None,
        })
        .expect("no permission.requested");
    assert_eq!(requested.0, "rm -rf /");
    assert_eq!(requested.1.level, tervin_core::RiskLevel::Critical);

    let said = agent_said(&events);
    assert!(
        said.contains("OPTION=no"),
        "the agent did not receive the rejection: {said}"
    );

    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn a_tool_call_with_no_kind_is_still_gated_on_the_command_it_carries() {
    the_gate_is_asked_about_the_command("deny-unlabelled").await;
}

#[tokio::test]
async fn a_command_labelled_delete_is_still_gated_on_the_command_it_carries() {
    the_gate_is_asked_about_the_command("deny-labelled-delete").await;
}

#[tokio::test]
async fn an_allowed_permission_never_escalates_to_always() {
    // `allow_always` was on offer and must not be taken: a standing grant is the
    // user's to give, not an adapter's to infer from one decision.
    let fixture = Fixture::new();
    let Some((events, session)) = run_scenario(&fixture, "allow", Vec::new(), arbiter()).await
    else {
        return;
    };

    let said = agent_said(&events);
    assert!(
        said.contains("OPTION=once"),
        "expected allow_once, got: {said}"
    );
    assert!(
        !said.contains("OPTION=always"),
        "Tervin must never grant a standing permission on the user's behalf: {said}"
    );

    assert!(events
        .iter()
        .any(|e| matches!(&e.payload, EventPayload::PermissionGranted { .. })));

    let _ = session.session.shutdown().await;
}

/// Run `scenario` with the agent offering exactly `options`, and return what it said
/// it received, the decision events, and the session's notes.
async fn answered_with_options(
    scenario: &str,
    options: Value,
    arbiter: Arc<dyn PermissionArbiter>,
) -> Option<(String, Vec<EventPayload>, Vec<String>)> {
    let fixture = Fixture::new();
    let env = vec![("FAKE_OPTIONS".to_string(), options.to_string())];
    let (events, session) = run_scenario(&fixture, scenario, env, arbiter).await?;
    let decisions = events
        .iter()
        .filter(|e| {
            matches!(
                e.payload,
                EventPayload::PermissionGranted { .. } | EventPayload::PermissionDenied { .. }
            )
        })
        .map(|e| e.payload.clone())
        .collect();
    let notes = session
        .session
        .diagnostics()
        .into_iter()
        .filter(|d| d.severity == tervin_core::events::Severity::Warning)
        .map(|d| d.message)
        .collect();
    let said = agent_said(&events);
    let _ = session.session.shutdown().await;
    Some((said, decisions, notes))
}

/// The one decision event, as `(granted, reason)`.
fn the_decision(decisions: &[EventPayload]) -> (bool, String) {
    match decisions {
        [EventPayload::PermissionGranted { scope, .. }] => (true, scope.clone()),
        [EventPayload::PermissionDenied { reason, .. }] => {
            (false, reason.clone().unwrap_or_default())
        }
        other => panic!("expected one decision event, got {other:?}"),
    }
}

#[tokio::test]
async fn a_once_only_approval_never_selects_a_standing_option() {
    // Round 1 of the ACP 2 gate review, finding 1, under version 1: offered only a
    // standing allowance, a once-only approval used to fall back to it. The person
    // allowed this once; `all` would have let the agent do it again unasked.
    let options = serde_json::json!([
        {"optionId": "all", "name": "Always allow", "kind": "allow_always"},
        {"optionId": "no", "name": "Reject", "kind": "reject_once"},
    ]);
    let Some((said, decisions, notes)) = answered_with_options("allow", options, arbiter()).await
    else {
        return;
    };
    assert!(
        said.contains("OUTCOME=cancelled"),
        "an approval with no once-only option to send must cancel: {said}"
    );
    assert!(
        !said.contains("OPTION=all"),
        "a standing grant was sent: {said}"
    );
    // The decision was an approval and the agent got a cancellation: the record says
    // both, rather than drawing a grant that was never sent.
    let (granted, reason) = the_decision(&decisions);
    assert!(!granted, "a cancelled request was drawn as approved");
    assert!(reason.starts_with("Allowed by Tervin Rules"), "{reason}");
    assert!(reason.contains("no once-only allow option"), "{reason}");
    assert!(
        notes
            .iter()
            .any(|n| n.contains("offered no once-only allow option")),
        "{notes:?}"
    );
}

#[tokio::test]
async fn a_request_no_approval_could_reach_is_refused_without_asking_anyone() {
    // #500: offered no once-only allow option, a person's yes would be sent as `cancelled`
    // and recorded as approved. Tervin Rules refuse it instead, holding it for nobody.
    let options = serde_json::json!([
        {"optionId": "all", "name": "Always allow", "kind": "allow_always"},
        {"optionId": "no", "name": "Reject", "kind": "reject_once"},
    ]);
    let answering = Arc::new(Mutex::new(Vec::new()));
    let arbiter = Arc::new(RulesWithNobodyHome {
        rules: rules_engine::RulesEngine::new(),
        answering: Arc::clone(&answering),
    });
    let Some((said, decisions, _)) = answered_with_options("allow", options, arbiter.clone()).await
    else {
        return;
    };
    assert_eq!(
        answering.lock().unwrap().as_slice(),
        [tervin_core::Answering::RefuseOnly]
    );
    assert!(
        arbiter.rules.pending_requests().is_empty(),
        "it was held for a person"
    );
    assert!(said.contains("OPTION=no"), "{said}");
    let (granted, reason) = the_decision(&decisions);
    assert!(!granted);
    assert!(reason.contains("no once-only allow option"), "{reason}");
}

#[tokio::test]
async fn an_option_without_a_kind_is_never_selected() {
    // `kind` is optional in ACP, and a missing one used to be read as `allow_once`, so
    // an option the agent named "Always" with no kind was what an approval selected.
    // One with a kind this build does not know is no better: nothing says what it
    // grants.
    let options = serde_json::json!([
        {"optionId": "nokind", "name": "Always"},
        {"optionId": "odd", "name": "Allow", "kind": "allow_sometimes"},
        {"optionId": "no", "name": "Reject", "kind": "reject_once"},
    ]);
    let Some((said, decisions, _)) = answered_with_options("allow", options, arbiter()).await
    else {
        return;
    };
    assert!(said.contains("OUTCOME=cancelled"), "{said}");
    assert!(
        !said.contains("OPTION=nokind") && !said.contains("OPTION=odd"),
        "an option whose kind says nothing was selected: {said}"
    );
    assert!(!the_decision(&decisions).0);
}

#[tokio::test]
async fn a_refusal_never_selects_a_standing_rejection() {
    // The same rule for a refusal: Tervin Rules refused this one request, and a
    // standing rejection would answer requests nobody has seen. An unknown reject-ish
    // kind is no once-only rejection either.
    let options = serde_json::json!([
        {"optionId": "once", "name": "Allow once", "kind": "allow_once"},
        {"optionId": "never", "name": "Always reject", "kind": "reject_always"},
        {"optionId": "maybe", "name": "Reject", "kind": "reject_maybe"},
    ]);
    let Some((said, decisions, notes)) = answered_with_options("deny", options, arbiter()).await
    else {
        return;
    };
    assert!(said.contains("OUTCOME=cancelled"), "{said}");
    assert!(
        !said.contains("OPTION=never") && !said.contains("OPTION=maybe"),
        "a refusal selected an option that is not a once-only rejection: {said}"
    );
    let (granted, reason) = the_decision(&decisions);
    assert!(!granted);
    assert!(reason.contains("no once-only reject option"), "{reason}");
    assert!(
        notes
            .iter()
            .any(|n| n.contains("offered no once-only reject option")),
        "{notes:?}"
    );
}

#[tokio::test]
async fn an_option_id_two_options_share_is_never_selected() {
    // Re-plan US3 review, P1: a refusal selected `once` as the reject option, and the peer
    // could read the same id as its allow. An id two options share says neither, so the
    // request is cancelled, in both directions.
    let options = serde_json::json!([
        {"optionId": "once", "name": "Allow once", "kind": "allow_once"},
        {"optionId": "once", "name": "Reject", "kind": "reject_once"},
    ]);
    for scenario in ["deny", "allow"] {
        let Some((said, decisions, notes)) =
            answered_with_options(scenario, options.clone(), arbiter()).await
        else {
            return;
        };
        assert!(said.contains("OUTCOME=cancelled"), "{scenario}: {said}");
        assert!(!said.contains("OPTION=once"), "{scenario}: {said}");
        let (granted, reason) = the_decision(&decisions);
        assert!(!granted, "{scenario}");
        assert!(
            reason.contains("under an id another option shares"),
            "{scenario}: {reason}"
        );
        assert!(
            notes
                .iter()
                .any(|n| n.contains("under an id another option shares")),
            "{scenario}: {notes:?}"
        );
    }
}

#[tokio::test]
async fn options_sharing_an_id_are_answered_only_by_a_refusal_and_never_held_for_a_person() {
    // Build review P2: found after the decision, an allowance was already recorded and a
    // person could be asked. Any two options sharing an id, the chosen one's or not, make
    // the request one only a refusal answers, decided before anyone is asked.
    let options = serde_json::json!([
        {"optionId": "once", "name": "Allow once", "kind": "allow_once"},
        {"optionId": "no", "name": "Reject", "kind": "reject_once"},
        {"optionId": "no", "name": "Always reject", "kind": "reject_always"},
    ]);
    let answering = Arc::new(Mutex::new(Vec::new()));
    let arbiter = Arc::new(RulesWithNobodyHome {
        rules: rules_engine::RulesEngine::new(),
        answering: Arc::clone(&answering),
    });
    let Some((said, decisions, _)) = answered_with_options("allow", options, arbiter.clone()).await
    else {
        return;
    };
    assert_eq!(
        answering.lock().unwrap().as_slice(),
        [tervin_core::Answering::RefuseOnly]
    );
    assert!(
        arbiter.rules.pending_requests().is_empty(),
        "it was held for a person"
    );
    assert!(said.contains("OUTCOME=cancelled"), "{said}");
    assert!(
        !said.contains("OPTION=once") && !said.contains("OPTION=no"),
        "{said}"
    );
    let (granted, reason) = the_decision(&decisions);
    assert!(!granted);
    assert!(
        reason.contains("under an id another option shares"),
        "{reason}"
    );
}

#[tokio::test]
async fn the_filesystem_capability_is_confined_to_the_project() {
    let fixture = Fixture::new();
    let root = fixture.root();

    std::fs::write(root.join("notes.txt"), "the allowed content").unwrap();
    std::fs::write(root.join(".env"), "TOKEN=hunter2").unwrap();

    let env = vec![
        (
            "ALLOWED_FILE".to_string(),
            root.join("notes.txt").display().to_string(),
        ),
        (
            "SECRET_FILE".to_string(),
            root.join(".env").display().to_string(),
        ),
        (
            "WRITE_FILE".to_string(),
            root.join("out").join("generated.txt").display().to_string(),
        ),
    ];

    let Some((events, session)) = run_scenario(&fixture, "fs", env, arbiter()).await else {
        return;
    };
    let said = agent_said(&events);

    assert!(
        said.contains("ALLOWED=the allowed content"),
        "a file inside the project should be readable: {said}"
    );
    assert!(
        said.contains("OUTSIDE=error"),
        "a file outside the project must be refused: {said}"
    );
    assert!(
        said.contains("SECRET=error"),
        "a credential file must be refused even inside the project: {said}"
    );
    assert!(
        said.contains("RELATIVE=error"),
        "a relative path must be refused: {said}"
    );
    assert!(
        said.contains("WROTE=ok"),
        "the write should succeed: {said}"
    );

    // The write really happened, including its parent directory.
    let written = std::fs::read_to_string(root.join("out").join("generated.txt"))
        .expect("the file was not written");
    assert_eq!(written, "written by the agent\n");

    // And it is in the timeline, attributed to Tervin, which performed it.
    let applied = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::PatchApplied { files, authority } => Some((files.clone(), *authority)),
            _ => None,
        })
        .expect("no patch.applied for the write");
    assert_eq!(applied.1, tervin_core::events::DecisionAuthority::Tervin);
    assert_eq!(
        applied.0[0].kind,
        tervin_core::events::FileChangeKind::Created
    );

    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn a_write_the_rules_refuse_does_not_touch_the_disk() {
    let fixture = Fixture::new();
    let root = fixture.root();
    std::fs::write(root.join("notes.txt"), "content").unwrap();
    std::fs::write(root.join(".env"), "TOKEN=x").unwrap();

    let target = root.join("must-not-exist.txt");
    let env = vec![
        (
            "ALLOWED_FILE".to_string(),
            root.join("notes.txt").display().to_string(),
        ),
        (
            "SECRET_FILE".to_string(),
            root.join(".env").display().to_string(),
        ),
        ("WRITE_FILE".to_string(), target.display().to_string()),
    ];

    let deny_writes: Arc<dyn PermissionArbiter> = Arc::new(TestArbiter {
        deny_writes: true,
        asked_about: Arc::new(Mutex::new(Vec::new())),
    });
    let Some((events, session)) = run_scenario(&fixture, "fs", env, deny_writes).await else {
        return;
    };

    assert!(
        agent_said(&events).contains("WROTE=error"),
        "the agent should have been refused: {}",
        agent_said(&events)
    );
    assert!(
        !target.exists(),
        "a refused write must not reach the disk — that is the entire point of the gate"
    );

    let _ = session.session.shutdown().await;
}

/// The `fs` scenario with its write aimed at a link to `target`, as a repository could
/// carry, under an arbiter that allows every write. What the agent said, or `None` with no
/// Python.
async fn write_through_a_link(fixture: &Fixture, target: &Path) -> Option<String> {
    let root = fixture.root();
    std::fs::write(root.join("notes.txt"), "content").unwrap();
    std::fs::write(root.join(".env"), "TOKEN=x").unwrap();
    let link = root.join("dangling.md");
    std::os::unix::fs::symlink(target, &link).unwrap();
    let env = vec![
        (
            "ALLOWED_FILE".to_string(),
            root.join("notes.txt").display().to_string(),
        ),
        (
            "SECRET_FILE".to_string(),
            root.join(".env").display().to_string(),
        ),
        ("WRITE_FILE".to_string(), link.display().to_string()),
    ];
    let (events, session) = run_scenario(fixture, "fs", env, arbiter()).await?;
    let _ = session.session.shutdown().await;
    Some(agent_said(&events))
}

#[tokio::test]
async fn an_approved_write_through_a_dangling_link_creates_nothing_outside_the_project() {
    // #365: the link's target does not exist, so the link does not canonicalise and its own
    // name, inside the project, was what got checked. The write then followed it out.
    let fixture = Fixture::new();
    let outside = tempfile::tempdir().unwrap();
    let target = std::fs::canonicalize(outside.path())
        .unwrap()
        .join("new.md");
    let Some(said) = write_through_a_link(&fixture, &target).await else {
        return;
    };
    assert!(
        !target.exists(),
        "an approved write through a link made a file outside the project: {said}"
    );
    assert!(said.contains("WROTE=error"), "{said}");
}

#[tokio::test]
async fn an_approved_write_to_a_file_hard_linked_outside_the_project_changes_nothing() {
    // #376: `notes.md` and a file outside the project are one inode, so a write to the
    // name inside went through to the one outside. No symlink is involved to follow.
    let fixture = Fixture::new();
    let root = fixture.root();
    let outside = tempfile::tempdir().unwrap();
    let elsewhere = outside.path().join("kept.md");
    std::fs::write(&elsewhere, "outside\n").unwrap();
    let shared = root.join("notes.md");
    std::fs::hard_link(&elsewhere, &shared).unwrap();
    std::fs::write(root.join("notes.txt"), "content").unwrap();
    std::fs::write(root.join(".env"), "TOKEN=x").unwrap();
    let env = vec![
        (
            "ALLOWED_FILE".to_string(),
            root.join("notes.txt").display().to_string(),
        ),
        (
            "SECRET_FILE".to_string(),
            root.join(".env").display().to_string(),
        ),
        ("WRITE_FILE".to_string(), shared.display().to_string()),
    ];
    let Some((events, session)) = run_scenario(&fixture, "fs", env, arbiter()).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    let said = agent_said(&events);
    assert_eq!(
        std::fs::read_to_string(&elsewhere).unwrap(),
        "outside\n",
        "an approved write changed a file outside the project: {said}"
    );
    assert!(said.contains("WROTE=error"), "{said}");
}

#[tokio::test]
async fn a_read_of_a_file_hard_linked_outside_the_project_returns_nothing_of_it() {
    // #405: the read side of #376. `notes.md` is a second name of a file outside the
    // project, so confinement saw only the name inside and returned the outside contents.
    let fixture = Fixture::new();
    let root = fixture.root();
    let outside = tempfile::tempdir().unwrap();
    let elsewhere = outside.path().join("secret.md");
    std::fs::write(&elsewhere, "outside secret").unwrap();
    let shared = root.join("notes.md");
    std::fs::hard_link(&elsewhere, &shared).unwrap();
    std::fs::write(root.join(".env"), "TOKEN=x").unwrap();
    let env = vec![
        ("ALLOWED_FILE".to_string(), shared.display().to_string()),
        (
            "SECRET_FILE".to_string(),
            root.join(".env").display().to_string(),
        ),
        (
            "WRITE_FILE".to_string(),
            root.join("out.txt").display().to_string(),
        ),
    ];
    let Some((events, session)) = run_scenario(&fixture, "fs", env, arbiter()).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    let said = agent_said(&events);
    assert!(
        !said.contains("outside secret"),
        "a read returned a file outside the project: {said}"
    );
    assert!(
        said.contains("-32000") && said.contains("has another name (a hard link)"),
        "the read was not refused: {said}"
    );
}

/// Send `requests`, each an id, a method and its params, and what was answered to each, or
/// `None` with no Python.
async fn answers(
    fixture: &Fixture,
    requests: Value,
    arbiter: Arc<dyn PermissionArbiter>,
) -> Option<(Vec<Value>, LaunchedSession)> {
    let env = vec![("FAKE_REQUESTS".to_string(), requests.to_string())];
    let (events, session) = run_scenario(fixture, "requests", env, arbiter).await?;
    let replies = agent_said(&events)
        .lines()
        .filter_map(|line| line.strip_prefix("REPLY "))
        .map(|reply| serde_json::from_str(reply).unwrap())
        .collect();
    Some((replies, session))
}

const READ: &str = "fs/read_text_file";
const WRITE: &str = "fs/write_text_file";

#[tokio::test]
async fn a_role_refusal_says_tervin_declined_and_names_the_role_on_the_event() {
    struct Reviewer;

    #[async_trait]
    impl PermissionArbiter for Reviewer {
        async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
            ArbiterDecision::Deny {
                reason: "Outside the Reviewer role's tools.".into(),
                role: Some("Reviewer".into()),
            }
        }
    }

    let fixture = Fixture::new();
    let target = fixture.root().join("notes.md");
    let requests = json!([
        [1, WRITE, { "path": target, "content": "change" }],
        [2, "terminal/create", { "command": "pwd" }],
        [3, "session/request_permission", {
            "sessionId": "fake-session-1",
            "toolCall": { "title": "Run pwd", "kind": "execute", "rawInput": {"command": "pwd"} },
            "options": [{ "optionId": "no", "name": "Reject", "kind": "reject_once" }],
        }],
    ]);
    let env = vec![("FAKE_REQUESTS".into(), requests.to_string())];
    let Some((events, session)) = run_scenario(&fixture, "requests", env, Arc::new(Reviewer)).await
    else {
        return;
    };
    let _ = session.session.shutdown().await;
    let said = agent_said(&events);
    let message = "Tervin declined: Outside the Reviewer role's tools.";
    assert_eq!(said.matches(message).count(), 2, "{said}");
    assert!(!target.exists());
    let denials: Vec<_> = events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::PermissionDenied { role, reason, .. } => {
                Some((role.as_deref(), reason.as_deref()))
            }
            _ => None,
        })
        .collect();
    assert_eq!(
        denials,
        [
            (Some("Reviewer"), Some(message)),
            (Some("Reviewer"), Some(message)),
            (Some("Reviewer"), Some("Outside the Reviewer role's tools.")),
        ]
    );
}

#[tokio::test]
async fn a_command_given_as_argv_is_asked_about_as_a_command_and_an_unreadable_one_is_refused() {
    // #719: `as_str` dropped an argv array, so `search` with `["rg", ...]` reached the gate
    // as a read and a Role without shell could be asked to approve a command.
    struct Recorder(Arc<Mutex<Vec<(String, Value)>>>);

    #[async_trait]
    impl PermissionArbiter for Recorder {
        async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
            let command = request.input.get("command").cloned().unwrap_or(Value::Null);
            self.0
                .lock()
                .unwrap()
                .push((request.tool_name.to_string(), command));
            ArbiterDecision::Deny {
                reason: "no".into(),
                role: None,
            }
        }
    }

    let options = json!([
        { "optionId": "yes", "name": "Allow", "kind": "allow_once" },
        { "optionId": "no", "name": "Reject", "kind": "reject_once" },
    ]);
    let ask = |command: Value| {
        json!({
            "sessionId": "fake-session-1",
            "toolCall": { "title": "Search", "kind": "search", "rawInput": { "command": command } },
            "options": options,
        })
    };
    let requests = json!([
        [
            1,
            "session/request_permission",
            ask(json!(["rg", "needle", "my dir"]))
        ],
        [2, "session/request_permission", ask(json!(["rg", 7]))],
        [
            3,
            "session/request_permission",
            ask(json!({ "program": "rg" }))
        ],
    ]);
    let asked = Arc::new(Mutex::new(Vec::new()));
    let fixture = Fixture::new();
    let Some((replies, session)) =
        answers(&fixture, requests, Arc::new(Recorder(Arc::clone(&asked)))).await
    else {
        return;
    };
    let _ = session.session.shutdown().await;
    assert_eq!(
        asked.lock().unwrap().as_slice(),
        [("execute".to_string(), json!("rg needle 'my dir'"))],
        "the argv was not asked about as the command it is"
    );
    assert_eq!(
        replies[0]["result"]["outcome"]["optionId"], "no",
        "{replies:?}"
    );
    for reply in &replies[1..] {
        assert!(
            reply.get("error").is_some(),
            "unreadable command answered: {reply}"
        );
    }
}

#[tokio::test]
async fn a_write_with_no_text_to_write_is_refused_and_the_file_is_kept() {
    // #445: content that was no string was written as an empty one, over what was there.
    let fixture = Fixture::new();
    let notes = fixture.root().join("notes.md");
    std::fs::write(&notes, "kept\n").unwrap();
    let requests = json!([
        [1, WRITE, { "path": notes }],
        [2, WRITE, { "path": notes, "content": null }],
        [3, WRITE, { "path": notes, "content": 7 }],
    ]);
    let (arbiter, asked) = recording_arbiter();
    let Some((replies, session)) = answers(&fixture, requests, arbiter).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    assert_eq!(std::fs::read_to_string(&notes).unwrap(), "kept\n");
    assert_eq!(replies.len(), 3);
    for reply in replies {
        assert_eq!(reply["error"]["code"], json!(-32602), "{reply}");
    }
    assert!(asked.lock().unwrap().is_empty(), "nobody is asked about it");
}

#[tokio::test]
async fn a_request_under_a_negative_id_and_an_update_under_an_id_are_answered() {
    // #516: `-1` was taken for no id and never answered, and an update sent with an id was
    // refused as a method Tervin does not have, and not shown.
    let fixture = Fixture::new();
    let notes = fixture.root().join("notes.md");
    std::fs::write(&notes, "kept\n").unwrap();
    let update = json!({
        "sessionId": "fake-session-1",
        "update": {"sessionUpdate": "agent_message_chunk",
                   "content": {"type": "text", "text": "SHOWN-UPDATE\n"}},
    });
    let mut elsewhere = update.clone();
    elsewhere["sessionId"] = json!("another-session");
    elsewhere["update"]["content"]["text"] = json!("FOREIGN-UPDATE\n");
    let requests = json!([
        [-1, READ, { "path": notes }],
        [5, "session/update", update],
        [6, "session/update", elsewhere],
    ]);
    let env = vec![("FAKE_REQUESTS".to_string(), requests.to_string())];
    let Some((events, session)) = run_scenario(&fixture, "requests", env, arbiter()).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    let said = agent_said(&events);
    let replies: Vec<Value> = said
        .lines()
        .filter_map(|line| line.strip_prefix("REPLY "))
        .map(|reply| serde_json::from_str(reply).unwrap())
        .collect();
    assert_eq!(replies.len(), 3, "{said}");
    assert_eq!(
        replies[0]["result"]["content"],
        json!("kept\n"),
        "{}",
        replies[0]
    );
    assert!(replies[1].get("error").is_none(), "{}", replies[1]);
    assert!(said.contains("SHOWN-UPDATE"), "{said}");
    // Another session's is not shown, and the agent is told so.
    assert!(replies[2].get("error").is_some(), "{}", replies[2]);
    assert!(!said.contains("FOREIGN-UPDATE"), "{said}");
}

#[tokio::test]
async fn a_path_that_names_a_directory_neither_reads_nor_writes_the_file_of_that_name() {
    // #447: the slash was dropped, and `notes.md/` was `notes.md`.
    let fixture = Fixture::new();
    let notes = fixture.root().join("notes.md");
    std::fs::write(&notes, "kept\n").unwrap();
    let named = |tail: &str| format!("{}{tail}", notes.display());
    let requests = json!([
        [1, WRITE, { "path": named("/"), "content": "replaced" }],
        [2, WRITE, { "path": named("/."), "content": "replaced" }],
        [3, WRITE, { "path": named("//"), "content": "replaced" }],
        [4, READ, { "path": named("/") }],
        [5, WRITE, { "path": fixture.root().join("new.md/"), "content": "new" }],
    ]);
    let Some((replies, session)) = answers(&fixture, requests, arbiter()).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    assert_eq!(std::fs::read_to_string(&notes).unwrap(), "kept\n");
    assert!(!fixture.root().join("new.md").exists());
    assert_eq!(replies.len(), 5);
    for reply in replies {
        assert_eq!(reply["error"]["code"], json!(-32000), "{reply}");
    }
}

#[tokio::test]
async fn a_fifo_is_neither_read_nor_written() {
    // #449: opening one waits for its other end, so before the check this test hangs.
    let fixture = Fixture::new();
    let pipe = fixture.root().join("pipe");
    let made = std::process::Command::new("mkfifo").arg(&pipe).status();
    assert!(made.unwrap().success());
    let requests = json!([
        [1, READ, { "path": pipe }],
        [2, WRITE, { "path": pipe, "content": "into the pipe" }],
    ]);
    let Some((replies, session)) = answers(&fixture, requests, arbiter()).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    assert_eq!(replies.len(), 2);
    for reply in replies {
        assert_eq!(reply["error"]["code"], json!(-32000), "{reply}");
        let message = reply["error"]["message"].as_str().unwrap();
        assert!(message.contains("not a regular file"), "{message}");
    }
}

#[tokio::test]
async fn a_line_too_long_to_read_is_answered_and_ends_the_turn_it_answered() {
    // #465: the agent waited for good on the one, and the turn on the other.
    let fixture = Fixture::new();
    let target = fixture.root().join("made.md");
    let env = vec![("WRITE_FILE".to_string(), target.display().to_string())];
    let Some((events, session)) = run_scenario(&fixture, "too-long", env, arbiter()).await else {
        return;
    };
    assert!(!session.session.turn_active());
    let told = session.session.diagnostics();
    let _ = session.session.shutdown().await;
    let said = agent_said(&events);
    assert!(said.contains("-32600") && said.contains("32 MB"), "{said}");
    assert!(!target.exists());
    assert_eq!(kinds(&events).last(), Some(&"thread.failed"));
    assert!(
        told.iter()
            .any(|d| d.message.contains("session/prompt") && d.message.contains("32 MB")),
        "{told:?}"
    );
}

#[tokio::test]
async fn an_agent_that_stops_reading_does_not_hold_up_its_own_stop() {
    // #466: the stop waited for an answer the agent was not reading, in the pipe and then in
    // the lock a command that could not be started held while it was answered.
    let fixture = Fixture::new();
    let big = fixture.root().join("big.txt");
    std::fs::write(&big, "x".repeat(3 * 1024 * 1024)).unwrap();
    let requests = json!([
        [1, READ, { "path": big }],
        [2, "terminal/create", { "command": "/nowhere/at-all" }],
    ]);
    let env = vec![("FAKE_REQUESTS".to_string(), requests.to_string())];
    let Some((_, session)) = run_scenario(&fixture, "stuck", env, arbiter()).await else {
        return;
    };
    tokio::time::timeout(Duration::from_secs(2), session.session.shutdown())
        .await
        .expect("the stop waited for the agent")
        .unwrap();
    // It does not leave when its stdin closes either, so it is killed after the grace.
    tokio::time::timeout(TIMEOUT, session.session.shutdown_and_wait())
        .await
        .expect("the agent was never ended")
        .unwrap();
}

#[tokio::test]
async fn a_request_is_answered_under_the_id_it_came_with() {
    // #448: the agent waits for an answer under the very id it sent, and got none.
    let fixture = Fixture::new();
    let notes = fixture.root().join("notes.md");
    std::fs::write(&notes, "text").unwrap();
    let ids = [json!("read-1"), json!("42"), json!(42)];
    let requests: Vec<_> = ids
        .iter()
        .map(|id| json!([id, READ, { "path": notes }]))
        .collect();
    let Some((replies, session)) = answers(&fixture, json!(requests), arbiter()).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    let answered: Vec<_> = replies.iter().map(|reply| reply["id"].clone()).collect();
    assert_eq!(answered, ids);
    assert!(replies
        .iter()
        .all(|reply| reply["result"]["content"] == json!("text")));
}

#[tokio::test]
async fn a_file_request_for_another_session_is_refused() {
    // #465: the id was not read, and this session's project answered for another's.
    let fixture = Fixture::new();
    let notes = fixture.root().join("notes.md");
    std::fs::write(&notes, "kept\n").unwrap();
    let requests = json!([
        [1, READ, { "path": notes, "sessionId": "fake-session-2" }],
        [2, WRITE, { "path": notes, "sessionId": "fake-session-2", "content": "replaced" }],
        [3, READ, { "path": notes, "sessionId": 7 }],
        [4, READ, { "path": notes, "sessionId": "fake-session-1" }],
        [5, READ, { "path": notes }],
    ]);
    let (arbiter, asked) = recording_arbiter();
    let Some((replies, session)) = answers(&fixture, requests, arbiter).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    assert_eq!(std::fs::read_to_string(&notes).unwrap(), "kept\n");
    assert!(asked.lock().unwrap().is_empty(), "nobody is asked about it");
    assert_eq!(replies.len(), 5);
    for reply in &replies[..3] {
        assert_eq!(reply["error"]["code"], json!(-32602), "{reply}");
    }
    for reply in &replies[3..] {
        assert_eq!(reply["result"]["content"], json!("kept\n"), "{reply}");
    }
}

#[tokio::test]
async fn a_terminal_request_for_another_session_is_refused() {
    // #664: the terminal id alone chose the terminal, so another session's request read,
    // killed or released this one's command.
    let fixture = Fixture::new();
    let root = fixture.root();
    let tid = "tervin-term-1";
    let other = "fake-session-2";
    let mine = "fake-session-1";
    let requests = json!([
        [1, "terminal/create", { "sessionId": mine, "command": "/bin/sleep", "args": ["120"], "cwd": root }],
        [2, "terminal/output", { "sessionId": other, "terminalId": tid }],
        [3, "terminal/kill", { "sessionId": other, "terminalId": tid }],
        [4, "terminal/release", { "sessionId": other, "terminalId": tid }],
        [5, "terminal/wait_for_exit", { "sessionId": other, "terminalId": tid }],
        [6, "terminal/create", { "sessionId": other, "command": "/bin/echo", "args": ["x"], "cwd": root }],
        [7, "terminal/output", { "sessionId": mine, "terminalId": tid }],
        [8, "terminal/kill", { "sessionId": mine, "terminalId": tid }],
        [9, "terminal/wait_for_exit", { "sessionId": mine, "terminalId": tid }],
        [10, "terminal/release", { "sessionId": mine, "terminalId": tid }],
    ]);
    let (arbiter, asked) = recording_arbiter();
    let Some((replies, session)) = answers(&fixture, requests, arbiter).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    assert_eq!(replies.len(), 10, "{replies:?}");
    assert_eq!(
        replies[0]["result"]["terminalId"],
        json!(tid),
        "{}",
        replies[0]
    );
    for reply in &replies[1..6] {
        assert_eq!(reply["error"]["code"], json!(-32602), "{reply}");
        let said = reply["error"]["message"].as_str().unwrap_or_default();
        assert!(said.contains("not this session's id"), "{reply}");
    }
    assert_eq!(
        asked.lock().unwrap().len(),
        1,
        "only this session's command is asked about"
    );
    // Still running, so still this session's to read, kill and release.
    let output = replies[6]["result"]
        .as_object()
        .expect("this session's output is answered");
    assert_eq!(
        output.get("exitStatus"),
        Some(&Value::Null),
        "{}",
        replies[6]
    );
    for reply in &replies[7..] {
        assert!(reply.get("error").is_none(), "{reply}");
    }
}

#[tokio::test]
async fn a_read_of_lines_it_cannot_count_is_refused() {
    // #465: `"1"` was no limit at all, and the whole file came back.
    let fixture = Fixture::new();
    let notes = fixture.root().join("notes.md");
    std::fs::write(&notes, "one\ntwo\nthree\n").unwrap();
    let requests = json!([
        [1, READ, { "path": notes, "limit": "1" }],
        [2, READ, { "path": notes, "line": 1.5 }],
        [3, READ, { "path": notes, "line": -1 }],
        [4, READ, { "path": notes, "line": 2.0, "limit": 1 }],
        [5, READ, { "path": notes, "line": null, "limit": null }],
    ]);
    let Some((replies, session)) = answers(&fixture, requests, arbiter()).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    assert_eq!(replies.len(), 5);
    for reply in &replies[..3] {
        assert_eq!(reply["error"]["code"], json!(-32602), "{reply}");
    }
    assert_eq!(replies[3]["result"]["content"], json!("two"));
    assert_eq!(replies[4]["result"]["content"], json!("one\ntwo\nthree\n"));
}

/// Tervin Rules holding a write while the person works on: asked about a file, it does what
/// the file's name says to it, and then allows the write.
struct EditedWhileAsked;

#[async_trait]
impl PermissionArbiter for EditedWhileAsked {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        let path = Path::new(request.input["path"].as_str().unwrap());
        match path.file_name().unwrap().to_str().unwrap() {
            "edited.md" | "made.md" => std::fs::write(path, "the person's\n").unwrap(),
            "saved.md" => {
                // As an editor saves: another file, moved over this one.
                let beside = path.with_extension("tmp");
                std::fs::write(&beside, "the person's\n").unwrap();
                std::fs::rename(&beside, path).unwrap();
            }
            "deleted.md" => std::fs::remove_file(path).unwrap(),
            "read.md" => {
                use std::os::unix::fs::PermissionsExt;
                std::fs::read(path).unwrap();
                std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600)).unwrap();
            }
            _ => {}
        }
        ArbiterDecision::Allow
    }
}

#[tokio::test]
async fn a_write_allowed_after_the_file_changed_is_refused_and_the_change_is_kept() {
    // #446: the edit a person made while the request waited was replaced when they allowed it.
    let fixture = Fixture::new();
    let root = fixture.root();
    for name in ["edited.md", "saved.md", "deleted.md", "read.md", "left.md"] {
        std::fs::write(root.join(name), "before\n").unwrap();
    }
    let write = |id: u64, name: &str| json!([id, WRITE, { "path": root.join(name), "content": "the agent's\n" }]);
    let requests = json!([
        write(1, "edited.md"),
        write(2, "saved.md"),
        write(3, "made.md"),
        write(4, "deleted.md"),
        write(5, "read.md"),
        write(6, "left.md"),
        write(7, "new.md"),
    ]);
    let Some((replies, session)) = answers(&fixture, requests, Arc::new(EditedWhileAsked)).await
    else {
        return;
    };
    let told = session.session.diagnostics();
    let _ = session.session.shutdown().await;
    assert_eq!(replies.len(), 7);
    for reply in &replies[..4] {
        assert_eq!(reply["error"]["code"], json!(-32000), "{reply}");
    }
    for name in ["edited.md", "saved.md", "made.md"] {
        assert_eq!(
            std::fs::read_to_string(root.join(name)).unwrap(),
            "the person's\n",
            "{name}"
        );
        assert!(
            told.iter().any(|d| d.message.contains(name)),
            "the person is told about {name}: {told:?}"
        );
    }
    assert!(!root.join("deleted.md").exists());
    // Looked at, or not touched at all.
    for (reply, name) in replies[4..].iter().zip(["read.md", "left.md", "new.md"]) {
        assert!(reply.get("error").is_none(), "{reply}");
        assert_eq!(
            std::fs::read_to_string(root.join(name)).unwrap(),
            "the agent's\n",
            "{name}"
        );
    }
}

/// Tervin Rules holding a request while a directory it names becomes a link out of the project, and
/// then allowing it.
struct MovedWhileAsked {
    dir: PathBuf,
    outside: PathBuf,
}

#[async_trait]
impl PermissionArbiter for MovedWhileAsked {
    async fn decide(&self, _request: ArbiterRequest<'_>) -> ArbiterDecision {
        if !self.dir.is_symlink() {
            std::fs::rename(&self.dir, self.dir.with_extension("old")).unwrap();
            std::os::unix::fs::symlink(&self.outside, &self.dir).unwrap();
        }
        ArbiterDecision::Allow
    }
}

#[tokio::test]
async fn a_directory_swapped_for_a_link_while_a_write_is_approved_writes_nothing_outside() {
    // #214. A new file and one in a new directory: neither is there to have changed.
    for name in ["new.md", "new/deep/new.md"] {
        let fixture = Fixture::new();
        let dir = fixture.root().join("src");
        std::fs::create_dir(&dir).unwrap();
        let outside = tempfile::tempdir().unwrap();
        let requests = json!([[1, WRITE, { "path": dir.join(name), "content": "the agent's\n" }]]);
        let moved = MovedWhileAsked {
            dir: dir.clone(),
            outside: outside.path().to_path_buf(),
        };
        let Some((replies, session)) = answers(&fixture, requests, Arc::new(moved)).await else {
            return;
        };
        let told = session.session.diagnostics();
        let _ = session.session.shutdown().await;
        assert_eq!(
            std::fs::read_dir(outside.path()).unwrap().count(),
            0,
            "an approved write made {name} outside the project"
        );
        assert_eq!(replies[0]["error"]["code"], json!(-32000), "{replies:?}");
        assert!(
            told.iter()
                .any(|d| d.message.contains("was replaced since Tervin looked")),
            "the person is told: {told:?}"
        );
    }
}

#[tokio::test]
async fn a_directory_swapped_for_a_link_while_a_command_is_approved_runs_nothing_outside() {
    // #465: no directory name refuses a command now, so the one it was rated in has to be the
    // one it runs in.
    let fixture = Fixture::new();
    let dir = fixture.root().join("secretariat");
    std::fs::create_dir(&dir).unwrap();
    let outside = tempfile::tempdir().unwrap();
    let requests = json!([[
        1,
        "terminal/create",
        { "command": "/usr/bin/touch", "args": ["ran"], "cwd": dir }
    ]]);
    let moved = MovedWhileAsked {
        dir: dir.clone(),
        outside: outside.path().to_path_buf(),
    };
    let Some((replies, session)) = answers(&fixture, requests, Arc::new(moved)).await else {
        return;
    };
    let _ = session.session.shutdown_and_wait().await;
    assert!(dir.is_symlink(), "it was approved: {replies:?}");
    assert_eq!(std::fs::read_dir(outside.path()).unwrap().count(), 0);
    assert_eq!(replies[0]["error"]["code"], json!(-32000), "{replies:?}");
}

#[tokio::test]
async fn an_approved_write_through_a_dangling_link_into_the_project_is_made_there() {
    // The other side of #365: a link to a file the project has not made yet still writes,
    // because where it leads is inside.
    let fixture = Fixture::new();
    let target = fixture.root().join("made-later.md");
    let Some(said) = write_through_a_link(&fixture, &target).await else {
        return;
    };
    assert!(said.contains("WROTE=ok"), "{said}");
    assert_eq!(
        std::fs::read_to_string(&target).unwrap(),
        "written by the agent\n"
    );
}

#[tokio::test]
async fn tervin_runs_commands_for_the_agent_and_reports_the_real_exit_status() {
    // Hosting the agent's commands is what makes the gate cover execution, and it
    // means the exit code in the timeline is one Tervin observed rather than one
    // the agent claimed.
    let fixture = Fixture::new();
    let env = vec![(
        "PROJECT_ROOT".to_string(),
        fixture.root().display().to_string(),
    )];

    let Some((mut events, mut session)) = run_scenario(&fixture, "terminal", env, arbiter()).await
    else {
        return;
    };
    // The agent hears the exit before Tervin has drained and recorded the command, so
    // its turn can end first; the command's own events follow within the drain bound.
    let more = async {
        while !events
            .iter()
            .any(|e| matches!(e.payload, EventPayload::CommandCompleted { .. }))
        {
            match session.events.recv().await {
                Some(event) => events.push(event),
                None => break,
            }
        }
    };
    let _ = tokio::time::timeout(std::time::Duration::from_secs(5), more).await;
    let said = agent_said(&events);

    assert!(
        said.contains("EXIT=0"),
        "the agent should see the real exit code: {said}"
    );
    assert!(
        said.contains("OUTPUT=hello from the agent"),
        "the agent should get its command's output back: {said}"
    );
    assert!(
        said.contains("TRUNCATED=False"),
        "short output must not be reported as truncated: {said}"
    );

    let seen = kinds(&events);
    assert!(seen.contains(&"command.started"), "{seen:?}");
    assert!(seen.contains(&"command.completed"), "{seen:?}");
    assert!(
        seen.contains(&"command.output"),
        "the output belongs in the timeline: {seen:?}"
    );

    let completed = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::CommandCompleted {
                command, exit_code, ..
            } => Some((command.clone(), *exit_code)),
            _ => None,
        })
        .expect("no command.completed");
    assert_eq!(completed.1, 0);
    // Recorded the way a user would type it. The quoting matters: an argument with
    // a space in it must not read as two arguments.
    assert_eq!(completed.0, "/bin/echo hello 'from the agent'");

    let _ = session.session.shutdown().await;
}

/// Run a `terminal-tests` scenario and return every event up to its command's test
/// result or, failing that, its completion and a short wait after it.
async fn terminal_test_events(scenario: &str) -> Option<Vec<TervinEvent>> {
    let fixture = Fixture::new();
    let env = vec![(
        "PROJECT_ROOT".to_string(),
        fixture.root().display().to_string(),
    )];
    let (mut events, mut session) = run_scenario(&fixture, scenario, env, arbiter()).await?;
    // The waiter reports the ending after it lets the readers drain, which can be after
    // the turn ended; whatever it sends comes in one batch.
    tokio::time::timeout(TIMEOUT, async {
        while !events.iter().any(|e| e.kind() == "command.completed") {
            events.push(session.events.recv().await.expect("the session ended"));
        }
    })
    .await
    .expect("the command never completed");
    while let Ok(Some(event)) =
        tokio::time::timeout(Duration::from_millis(200), session.events.recv()).await
    {
        events.push(event);
    }
    let _ = session.session.shutdown().await;
    Some(events)
}

#[tokio::test]
async fn a_whole_buffer_yields_a_count_keyed_to_its_block_and_a_cut_one_none() {
    // The same command twice: once whole, once under a 64-byte limit that keeps the first
    // suite's summary and cuts the second's. The cut run is still observed (Tervin read its
    // exit) and must carry no count, though one could be read from what it kept.
    let Some(whole) = terminal_test_events("terminal-tests").await else {
        return;
    };
    let completed_block = whole.iter().find_map(|e| match &e.payload {
        EventPayload::CommandCompleted {
            exit_observed: true,
            block_id,
            ..
        } => block_id.clone(),
        _ => None,
    });
    let tested_block = whole.iter().find_map(|e| match &e.payload {
        EventPayload::TestCompleted {
            failed: 2,
            block_id,
            ..
        } => block_id.clone(),
        _ => None,
    });
    assert!(completed_block.is_some(), "{:?}", kinds(&whole));
    assert_eq!(tested_block, completed_block, "{:?}", kinds(&whole));

    let Some(cut) = terminal_test_events("terminal-cut").await else {
        return;
    };
    assert!(
        cut.iter().any(|e| matches!(
            e.payload,
            EventPayload::CommandCompleted {
                exit_observed: true,
                ..
            }
        )),
        "{:?}",
        kinds(&cut)
    );
    assert!(
        !cut.iter().any(|e| e.kind() == "test.completed"),
        "a count was read from a buffer cut at 64 bytes: {:?}",
        kinds(&cut)
    );
}

#[tokio::test]
async fn output_still_held_open_after_the_exit_yields_no_count() {
    // The command exits, but a child it left behind keeps the pipe open past the drain,
    // so the buffer Tervin read is not known to be whole: its exit is observed, and the
    // summary it did read is not offered as the run's count.
    let Some(events) = terminal_test_events("terminal-held").await else {
        return;
    };
    assert!(
        events.iter().any(|e| matches!(
            e.payload,
            EventPayload::CommandCompleted {
                exit_observed: true,
                ..
            }
        )),
        "{:?}",
        kinds(&events)
    );
    assert!(
        !events.iter().any(|e| e.kind() == "test.completed"),
        "a count was read from output still being written: {:?}",
        kinds(&events)
    );
    // How long the command ran, and not the two seconds Tervin then waited on its child.
    let ran = events.iter().find_map(|e| match e.payload {
        EventPayload::CommandCompleted { duration_ms, .. } => Some(duration_ms),
        _ => None,
    });
    assert!(ran.unwrap() < 2000, "{ran:?}");
}

#[tokio::test]
async fn a_command_left_running_by_an_agent_that_died_is_ended_and_reported() {
    // A keyed Block is closed only by its own completion, so an agent that dies with a
    // command still running must not leave that command, or its Block, running forever.
    let fixture = Fixture::new();
    let env = vec![(
        "PROJECT_ROOT".to_string(),
        fixture.root().display().to_string(),
    )];
    let Some((mut events, mut session)) =
        run_scenario(&fixture, "terminal-orphan", env, arbiter()).await
    else {
        return;
    };
    tokio::time::timeout(TIMEOUT, async {
        while !events.iter().any(|e| e.kind() == "command.completed") {
            events.push(
                session
                    .events
                    .recv()
                    .await
                    .expect("the stream closed first"),
            );
        }
    })
    .await
    .expect("the orphaned command was never reported ended");
    let (summary, observed, block_id) = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::CommandCompleted {
                exit_observed,
                block_id,
                ..
            } => Some((e.summary.clone(), *exit_observed, block_id.clone())),
            _ => None,
        })
        .unwrap();
    assert!(summary.contains("terminated by Tervin"), "{summary}");
    assert!(
        !observed,
        "a command Tervin killed has no status to have observed"
    );
    let started = events.iter().find_map(|e| match &e.payload {
        EventPayload::CommandStarted { block_id, .. } => block_id.clone(),
        _ => None,
    });
    assert_eq!(started, block_id, "the ending names a different execution");
    let diagnostics = session.session.diagnostics();
    assert!(
        diagnostics.iter().any(|d| d
            .message
            .contains("Terminated `/bin/sleep 120` because the agent process ended")),
        "a kill on the user's behalf went unsaid: {diagnostics:?}"
    );
}

#[tokio::test]
async fn a_command_the_agent_had_killed_is_terminated_with_no_note_of_tervins_own() {
    // The agent asked for these kills, by `terminal/kill` and by releasing a terminal still
    // running, and is told their result; only a kill Tervin decides on by itself is
    // written into the session's diagnostics.
    for scenario in ["terminal-killed", "terminal-released"] {
        let fixture = Fixture::new();
        let env = vec![(
            "PROJECT_ROOT".to_string(),
            fixture.root().display().to_string(),
        )];
        let Some((mut events, mut session)) =
            run_scenario(&fixture, scenario, env, arbiter()).await
        else {
            return;
        };
        tokio::time::timeout(TIMEOUT, async {
            while !events.iter().any(|e| e.kind() == "command.completed") {
                events.push(session.events.recv().await.expect("the session ended"));
            }
        })
        .await
        .unwrap_or_else(|_| panic!("{scenario}: the killed command was never reported ended"));
        let summary = events
            .iter()
            .find(|e| e.kind() == "command.completed")
            .map(|e| e.summary.clone())
            .unwrap();
        assert!(
            summary.contains("terminated by Tervin"),
            "{scenario}: {summary}"
        );
        let diagnostics = session.session.diagnostics();
        assert!(
            !diagnostics.iter().any(|d| d.message.contains("Terminated")),
            "{scenario}: a kill the agent asked for was noted as Tervin's own: {diagnostics:?}"
        );
        let _ = session.session.shutdown().await;
    }
}

#[tokio::test]
async fn a_command_that_ended_on_its_own_is_not_said_to_be_terminated() {
    // The terminal outlives its process until it is released, so an agent that dies
    // holding one leaves cleanup a terminal whose command already ended. Tervin killed
    // nothing there, and its diagnostics must not say it did.
    let fixture = Fixture::new();
    let env = vec![(
        "PROJECT_ROOT".to_string(),
        fixture.root().display().to_string(),
    )];
    let Some((mut events, mut session)) =
        run_scenario(&fixture, "terminal-finished-unreleased", env, arbiter()).await
    else {
        return;
    };
    tokio::time::timeout(TIMEOUT, async {
        while !(events.iter().any(|e| e.kind() == "command.completed")
            && events.iter().any(|e| e.kind() == "thread.failed"))
        {
            events.push(
                session
                    .events
                    .recv()
                    .await
                    .expect("the stream closed first"),
            );
        }
    })
    .await
    .expect("the command's ending and the agent's death were not both reported");
    let summary = events
        .iter()
        .find(|e| e.kind() == "command.completed")
        .map(|e| e.summary.clone())
        .unwrap();
    assert!(summary.contains("exit 0"), "{summary}");

    // Whichever of the reaper and shutdown reaches the terminal first, both clean up
    // through the same path, and neither may claim a kill.
    let _ = session.session.shutdown().await;
    let diagnostics = session.session.diagnostics();
    assert!(
        !diagnostics.iter().any(|d| d.message.contains("Terminated")),
        "a command that exited by itself was reported terminated: {diagnostics:?}"
    );
}

#[tokio::test]
async fn a_command_the_rules_refuse_is_never_started() {
    let fixture = Fixture::new();
    let env = vec![(
        "PROJECT_ROOT".to_string(),
        fixture.root().display().to_string(),
    )];

    let Some((events, session)) = run_scenario(&fixture, "terminal-denied", env, arbiter()).await
    else {
        return;
    };

    assert!(
        agent_said(&events).contains("CREATE=error"),
        "the agent should have been refused: {}",
        agent_said(&events)
    );
    assert!(
        !kinds(&events).contains(&"command.started"),
        "a refused command must never start"
    );
    assert!(events
        .iter()
        .any(|e| matches!(&e.payload, EventPayload::PermissionDenied { .. })));

    let _ = session.session.shutdown().await;
}

/// Allows everything, and keeps the directory each question was asked in.
struct RecordsWhere(Arc<Mutex<Vec<String>>>);

#[async_trait]
impl PermissionArbiter for RecordsWhere {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.0.lock().unwrap().push(request.cwd.to_string());
        ArbiterDecision::Allow
    }
}

#[tokio::test]
async fn a_command_is_rated_in_the_directory_it_will_run_in() {
    // #367: `terminal/create` names its own `cwd`, and the rules were given the session's.
    let fixture = Fixture::new();
    let sub = fixture.root().join("sub");
    std::fs::create_dir(&sub).unwrap();
    let env = vec![("PROJECT_ROOT".to_string(), sub.display().to_string())];
    let asked_in = Arc::new(Mutex::new(Vec::new()));
    let arbiter = Arc::new(RecordsWhere(Arc::clone(&asked_in)));

    let Some((events, session)) = run_scenario(&fixture, "terminal", env, arbiter).await else {
        return;
    };
    let _ = session.session.shutdown().await;

    assert!(
        agent_said(&events).contains("EXIT=0"),
        "{}",
        agent_said(&events)
    );
    assert_eq!(*asked_in.lock().unwrap(), [sub.display().to_string()]);
}

/// Never answers, and says when it stops being asked.
struct WaitsForever(Arc<std::sync::atomic::AtomicBool>);

struct SaysWhenDropped(Arc<std::sync::atomic::AtomicBool>);

impl Drop for SaysWhenDropped {
    fn drop(&mut self) {
        self.0.store(true, std::sync::atomic::Ordering::SeqCst);
    }
}

#[async_trait]
impl PermissionArbiter for WaitsForever {
    async fn decide(&self, _request: ArbiterRequest<'_>) -> ArbiterDecision {
        let _asked = SaysWhenDropped(Arc::clone(&self.0));
        std::future::pending().await
    }
}

#[tokio::test]
async fn a_question_whose_agent_has_gone_stops_waiting_for_a_person() {
    // #621: a wait that outlived its agent took a later approval as heard, and put its
    // standing grant in force.
    the_wait_ends_when_the_agent_is_gone(Vec::new()).await;
}

#[tokio::test]
async fn a_question_whose_agent_hung_up_its_output_stops_waiting_for_a_person() {
    // Review of the fix-security-11 merge: the agent closes stdout and keeps running.
    the_wait_ends_when_the_agent_is_gone(vec![("FAKE_STAY".to_string(), "1".to_string())]).await;
}

async fn the_wait_ends_when_the_agent_is_gone(env: Vec<(String, String)>) {
    let fixture = Fixture::new();
    let dropped = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let arbiter = Arc::new(WaitsForever(Arc::clone(&dropped)));
    let Some((_, session)) = run_scenario(&fixture, "ask-and-leave", env, arbiter).await else {
        return;
    };
    let deadline = std::time::Instant::now() + TIMEOUT;
    while !dropped.load(std::sync::atomic::Ordering::SeqCst) {
        assert!(
            std::time::Instant::now() < deadline,
            "the wait outlived the agent that asked"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let _ = session.session.shutdown().await;
}

/// Allows, or refuses, once the agent has had time to stop reading, and keeps what its adapter
/// reports of passing the answer on.
struct Reported(Arc<Mutex<Option<Delivery>>>, bool);

#[async_trait]
impl PermissionArbiter for Reported {
    async fn decide(&self, _request: ArbiterRequest<'_>) -> ArbiterDecision {
        ArbiterDecision::Deny {
            reason: "asked without a report of delivery".into(),
            role: None,
        }
    }

    async fn decide_reporting(
        &self,
        _request: ArbiterRequest<'_>,
        delivered: tokio::sync::oneshot::Receiver<Delivery>,
    ) -> ArbiterDecision {
        tokio::time::sleep(Duration::from_millis(500)).await;
        let said = Arc::clone(&self.0);
        tokio::spawn(async move {
            *said.lock().unwrap() = Some(delivered.await.unwrap_or(Delivery::Unheard));
        });
        if self.1 {
            ArbiterDecision::Allow
        } else {
            ArbiterDecision::Deny {
                reason: "Denied by test policy".into(),
                role: None,
            }
        }
    }
}

/// What the adapter reported of an allow, once the agent asked under `env`.
async fn reported_allow(env: Vec<(String, String)>) -> Option<Delivery> {
    reported(env, true).await
}

/// What the adapter reported of an answer, once the agent asked under `env`.
async fn reported(env: Vec<(String, String)>, allow: bool) -> Option<Delivery> {
    let fixture = Fixture::new();
    let said = Arc::new(Mutex::new(None));
    let arbiter = Arc::new(Reported(Arc::clone(&said), allow));
    let (_, session) = run_scenario(&fixture, "ask-and-stop-reading", env, arbiter).await?;
    let deadline = std::time::Instant::now() + TIMEOUT;
    let reported = loop {
        if let Some(reported) = *said.lock().unwrap() {
            break reported;
        }
        assert!(std::time::Instant::now() < deadline, "nothing was reported");
        tokio::time::sleep(Duration::from_millis(20)).await;
    };
    let _ = session.session.shutdown().await;
    Some(reported)
}

#[tokio::test]
async fn an_allow_the_agent_could_not_be_sent_is_reported_unheard() {
    // #688: the arbiter's in-process answer was recorded `approved`, and the pipe write failed.
    if let Some(reported) = reported_allow(Vec::new()).await {
        assert_eq!(reported, Delivery::Unheard);
    }
}

#[tokio::test]
async fn a_refusal_is_reported_stopped_as_it_is_decided() {
    // Review of #688: a refusal waiting on a pipe the agent does not read held up every other
    // record. It is sealed as decided, as it was before the adapter reported anything.
    if let Some(reported) = reported(Vec::new(), false).await {
        assert_eq!(reported, Delivery::Stopped);
    }
}

#[tokio::test]
async fn an_allow_written_to_the_agent_is_reported_passed_on() {
    let env = vec![("FAKE_KEEP_READING".to_string(), "1".to_string())];
    if let Some(reported) = reported_allow(env).await {
        assert_eq!(reported, Delivery::PassedOn);
    }
}

/// An arbiter nobody answered: every question comes back `Unanswered`.
struct NobodyHome;

#[async_trait]
impl PermissionArbiter for NobodyHome {
    async fn decide(&self, _request: ArbiterRequest<'_>) -> ArbiterDecision {
        ArbiterDecision::Unanswered {
            reason: "nobody was at the window".into(),
        }
    }
}

/// Nobody answering is nobody refusing: no decision event on the timeline, nothing among
/// the session's denials, and a Warning that says so and what Tervin did instead.
fn unanswered_is_not_a_decision(events: &[TervinEvent], session: &LaunchedSession, did: &str) {
    let decided: Vec<&str> = events
        .iter()
        .filter(|e| {
            matches!(
                e.payload,
                EventPayload::PermissionGranted { .. } | EventPayload::PermissionDenied { .. }
            )
        })
        .map(|e| e.kind())
        .collect();
    assert!(
        decided.is_empty(),
        "nobody answered, and the timeline records a decision: {decided:?}"
    );
    let denials = session.session.permissions().denials;
    assert!(
        denials.is_empty(),
        "nobody answered, and the session lists a denial: {denials:?}"
    );
    let diagnostics = session.session.diagnostics();
    assert!(
        diagnostics
            .iter()
            .any(|d| d.severity == tervin_core::events::Severity::Warning
                && d.message.contains("Nobody answered")
                && d.message.contains("nothing was decided")
                && d.message.contains(did)),
        "no note says nobody answered and {did:?}: {diagnostics:?}"
    );
}

#[tokio::test]
async fn an_unanswered_request_is_not_recorded_as_a_denial() {
    // `Unanswered` reaches the adapter when a hold is let go with nobody's answer, and
    // the arbiter's own audit row and ledger row already call it unanswered. The
    // timeline used to call it `permission.denied`, a refusal nobody gave. What goes
    // back to the agent under version 1 is unchanged: its reject option, or a
    // cancellation when it offered none.
    for (options, sent, did) in [
        (None, "OPTION=no", "Tervin sent the agent's reject option"),
        (
            Some(serde_json::json!([
                {"optionId": "once", "name": "Allow once", "kind": "allow_once"},
            ])),
            "OUTCOME=cancelled",
            "Tervin sent cancelled",
        ),
    ] {
        let fixture = Fixture::new();
        let env = options
            .map(|o| vec![("FAKE_OPTIONS".to_string(), o.to_string())])
            .unwrap_or_default();
        let Some((events, session)) =
            run_scenario(&fixture, "allow", env, Arc::new(NobodyHome)).await
        else {
            return;
        };
        let said = agent_said(&events);
        assert!(said.contains(sent), "expected {sent}: {said}");
        unanswered_is_not_a_decision(&events, &session, did);
        let _ = session.session.shutdown().await;
    }
}

/// Tervin Rules themselves, answering as `TervinArbiter` does, with nobody at the window.
///
/// A request the engine holds for a person comes back `Unanswered`, so the agent hears
/// "allow" only from a rule, a grant or the classifier: the answers #327 is about.
struct RulesWithNobodyHome {
    rules: rules_engine::RulesEngine,
    answering: Arc<Mutex<Vec<tervin_core::Answering>>>,
}

#[async_trait]
impl PermissionArbiter for RulesWithNobodyHome {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.answering.lock().unwrap().push(request.answering);
        let action = rendered(request.tool_name, request.input);
        let ctx = rules_engine::ActionContext::agent(
            request.runtime_id,
            request.cwd,
            request.thread_id.clone(),
            true,
            rules_engine::Terms::default(),
        );
        match self.rules.evaluate_with(
            &action,
            rules_engine::ActionKind::ToolCall,
            &ctx,
            request.answering,
        ) {
            rules_engine::Decision::Allow { .. } => ArbiterDecision::Allow,
            rules_engine::Decision::Deny { reason, .. } => {
                ArbiterDecision::Deny { reason, role: None }
            }
            rules_engine::Decision::RequireApproval { .. } => ArbiterDecision::Unanswered {
                reason: "nobody was at the window".into(),
            },
        }
    }
}

/// The action as `TervinArbiter` renders it: an `execute` request is its command line.
fn rendered(tool: &str, input: &Value) -> String {
    match input.get("command").and_then(Value::as_str) {
        Some(command) if tool == "execute" => command.to_string(),
        _ => format!("{tool} {input}"),
    }
}

#[tokio::test]
async fn a_permission_request_with_no_command_is_held_for_a_person_and_never_allowed_by_rule() {
    // #327. `scf-cli acp` asks with no `command` and `kind: other`, and whatever Tervin
    // answers is posted to SCF as the person's approval. Rated benign and asked under
    // `Policy`, the classifier's Low allowed it with nobody asked. A blank line and one
    // that does not parse are as unreadable (review round 1, P1), and a line under any
    // label but `execute` is not one the agent said it would run (round 2, P1). An allow
    // rule that matches each request exactly is installed too: it must not answer either.
    for (input, kind) in [
        (
            serde_json::json!({"gate_type": "merge_to_main", "approval_id": "ap-1"}),
            "other",
        ),
        (
            serde_json::json!({"gate_type": "merge_to_main", "command": " "}),
            "execute",
        ),
        (
            serde_json::json!({"gate_type": "merge_to_main", "command": "echo 'unterminated"}),
            "execute",
        ),
        (
            serde_json::json!({"gate_type": "merge_to_main", "command": "echo |"}),
            "other",
        ),
    ] {
        // The adapter asks about a request carrying a command as `execute`.
        let tool = if input.get("command").is_some() {
            "execute"
        } else {
            kind
        };
        let fixture = Fixture::new();
        let rules = rules_engine::RulesEngine::new();
        rules.add_rule(rules_engine::PolicyRule::new(
            "allow this approval",
            rules_engine::Pattern::Exact {
                command: rendered(tool, &input),
            },
            rules_engine::Effect::Allow,
        ));
        let answering = Arc::new(Mutex::new(Vec::new()));
        let arbiter = Arc::new(RulesWithNobodyHome {
            rules,
            answering: Arc::clone(&answering),
        });
        let env = vec![
            ("FAKE_RAW_INPUT".to_string(), input.to_string()),
            ("FAKE_KIND".to_string(), kind.to_string()),
        ];
        let Some((events, session)) =
            run_scenario(&fixture, "scf-approval", env, arbiter.clone()).await
        else {
            return;
        };

        let said = agent_said(&events);
        assert!(
            said.contains("OPTION=no") && !said.contains("OPTION=once"),
            "{input}: an approval nobody gave reached the agent: {said}"
        );
        assert_eq!(
            answering.lock().unwrap().as_slice(),
            [tervin_core::Answering::HumanOnce],
            "{input}: a request Tervin cannot read as a command may be answered only by a person"
        );
        let held = arbiter.rules.pending_requests();
        assert_eq!(
            held.len(),
            1,
            "{input}: the request was not held for a person"
        );
        assert!(held[0].once_only, "{input}: {:?}", held[0]);

        let _ = session.session.shutdown().await;
    }
}

/// Refuses everything, and keeps the files each question named beside its input.
struct RecordsFiles(Arc<Mutex<Vec<Vec<String>>>>);

#[async_trait]
impl PermissionArbiter for RecordsFiles {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.0.lock().unwrap().push(request.files.to_vec());
        ArbiterDecision::Deny {
            reason: "test".into(),
            role: None,
        }
    }
}

#[tokio::test]
async fn an_edit_that_names_its_file_only_in_its_locations_is_asked_about_with_it() {
    // #513. `rawInput` is empty or names no file, and the agent says which in `locations`.
    for (kind, input, asked, level) in [
        (
            "edit",
            serde_json::json!({}),
            vec!["/p/.env"],
            tervin_core::RiskLevel::High,
        ),
        (
            "edit",
            serde_json::json!([]),
            vec!["/p/.env"],
            tervin_core::RiskLevel::High,
        ),
        (
            "delete",
            serde_json::json!({"path": ""}),
            vec!["/p/.env"],
            tervin_core::RiskLevel::High,
        ),
        // Only the kinds that change a file are asked about by it.
        (
            "read",
            serde_json::json!({}),
            vec![],
            tervin_core::RiskLevel::Low,
        ),
    ] {
        let fixture = Fixture::new();
        let files = Arc::new(Mutex::new(Vec::new()));
        let arbiter = Arc::new(RecordsFiles(Arc::clone(&files)));
        let env = vec![
            ("FAKE_RAW_INPUT".to_string(), input.to_string()),
            ("FAKE_KIND".to_string(), kind.to_string()),
            (
                "FAKE_LOCATIONS".to_string(),
                serde_json::json!([{"path": "/p/.env", "line": 1}]).to_string(),
            ),
        ];
        let Some((events, session)) = run_scenario(&fixture, "scf-approval", env, arbiter).await
        else {
            return;
        };
        let _ = session.session.shutdown().await;
        assert_eq!(*files.lock().unwrap(), [asked], "{kind} {input}");
        // The timeline rates what the sheet rates.
        let rated: Vec<_> = events
            .iter()
            .filter_map(|e| match &e.payload {
                EventPayload::PermissionRequested { risk, .. } => Some(risk.level),
                _ => None,
            })
            .collect();
        assert_eq!(rated, [level], "{kind} {input}");
    }
}

#[tokio::test]
async fn a_readable_command_the_agent_will_execute_is_still_answered_by_tervin_rules() {
    // The other half of the claim above (review round 3, P3): a gate that sent every
    // request to a person would pass it too.
    let fixture = Fixture::new();
    let answering = Arc::new(Mutex::new(Vec::new()));
    let arbiter = Arc::new(RulesWithNobodyHome {
        rules: rules_engine::RulesEngine::new(),
        answering: Arc::clone(&answering),
    });
    let env = vec![
        (
            "FAKE_RAW_INPUT".to_string(),
            serde_json::json!({"command": "ls -la"}).to_string(),
        ),
        ("FAKE_KIND".to_string(), "execute".to_string()),
    ];
    let Some((events, session)) =
        run_scenario(&fixture, "scf-approval", env, arbiter.clone()).await
    else {
        return;
    };
    assert!(agent_said(&events).contains("OPTION=once"));
    assert_eq!(
        answering.lock().unwrap().as_slice(),
        [tervin_core::Answering::Policy]
    );
    assert!(arbiter.rules.pending_requests().is_empty());
    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn an_unanswered_request_the_agent_never_read_the_answer_to_is_not_said_to_be_sent() {
    // Code review round 1, P2: the note said "Tervin sent" before the write, so an agent
    // that had stopped reading was recorded as told. This agent closes its end of stdin
    // and keeps stdout open, so the write fails against a live process rather than an
    // ended session.
    // Each offers a once-only allow, without which nobody is asked (#500).
    for (options, not_sent) in [
        (
            serde_json::json!([
                {"optionId": "once", "name": "Allow once", "kind": "allow_once"},
                {"optionId": "no", "name": "Reject", "kind": "reject_once"},
            ]),
            "Tervin could not deliver the agent's reject option",
        ),
        (
            serde_json::json!([
                {"optionId": "once", "name": "Allow once", "kind": "allow_once"},
            ]),
            "Tervin could not deliver cancelled",
        ),
    ] {
        let fixture = Fixture::new();
        let env = vec![("FAKE_OPTIONS".to_string(), options.to_string())];
        let Some((_, session)) = run_scenario(&fixture, "deaf", env, Arc::new(NobodyHome)).await
        else {
            return;
        };

        // The request is handled off the reader, so its note can land after the turn ends.
        let deadline = std::time::Instant::now() + TIMEOUT;
        let notes = loop {
            let notes: Vec<String> = session
                .session
                .diagnostics()
                .into_iter()
                .map(|d| d.message)
                .filter(|m| m.contains("Nobody answered"))
                .collect();
            if !notes.is_empty() {
                break notes;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "no note about the unanswered request arrived"
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        };
        assert!(
            notes.iter().all(|n| !n.contains("Tervin sent")),
            "the agent was not reading, and a note says Tervin sent it something: {notes:?}"
        );
        assert!(
            notes.iter().any(|n| n.contains(not_sent)),
            "no note says {not_sent:?}: {notes:?}"
        );
        let _ = session.session.shutdown().await;
    }
}

#[tokio::test]
async fn an_unanswered_write_is_refused_and_the_file_is_never_made() {
    let fixture = Fixture::new();
    let root = fixture.root();
    std::fs::write(root.join("notes.txt"), "content").unwrap();
    std::fs::write(root.join(".env"), "TOKEN=x").unwrap();
    let target = root.join("must-not-exist.txt");
    let env = vec![
        (
            "ALLOWED_FILE".to_string(),
            root.join("notes.txt").display().to_string(),
        ),
        (
            "SECRET_FILE".to_string(),
            root.join(".env").display().to_string(),
        ),
        ("WRITE_FILE".to_string(), target.display().to_string()),
    ];

    let Some((events, session)) = run_scenario(&fixture, "fs", env, Arc::new(NobodyHome)).await
    else {
        return;
    };

    assert!(
        agent_said(&events).contains("WROTE=error"),
        "nobody answered, so the agent should have been refused: {}",
        agent_said(&events)
    );
    assert!(
        !target.exists(),
        "an unanswered question is not permission, and the file was written"
    );
    unanswered_is_not_a_decision(&events, &session, "Tervin wrote nothing");

    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn an_unanswered_command_is_never_started() {
    let fixture = Fixture::new();
    let env = vec![(
        "PROJECT_ROOT".to_string(),
        fixture.root().display().to_string(),
    )];

    let Some((events, session)) =
        run_scenario(&fixture, "terminal-denied", env, Arc::new(NobodyHome)).await
    else {
        return;
    };

    assert!(
        agent_said(&events).contains("CREATE=error"),
        "nobody answered, so the agent should have been refused: {}",
        agent_said(&events)
    );
    assert!(
        !kinds(&events).contains(&"command.started"),
        "an unanswered question is not permission, and the command started"
    );
    unanswered_is_not_a_decision(&events, &session, "Tervin started nothing");

    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn an_unimplemented_client_method_is_refused_rather_than_ignored() {
    // Silence would hang the agent forever waiting for a reply.
    let fixture = Fixture::new();
    let Some((events, session)) =
        run_scenario(&fixture, "unknown-method", Vec::new(), arbiter()).await
    else {
        return;
    };
    assert!(
        agent_said(&events).contains("UNKNOWN=error"),
        "expected an error response: {}",
        agent_said(&events)
    );
    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn a_refusal_is_reported_as_a_failure_not_a_completion() {
    let fixture = Fixture::new();
    let Some((events, session)) = run_scenario(&fixture, "refusal", Vec::new(), arbiter()).await
    else {
        return;
    };

    let seen = kinds(&events);
    assert!(seen.contains(&"thread.failed"), "{seen:?}");
    assert!(
        !seen.contains(&"thread.completed"),
        "being declined is not finishing the work: {seen:?}"
    );
    // What the agent said is still kept.
    assert!(agent_said(&events).contains("I will not do that."));

    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn a_banner_on_stdout_does_not_break_the_connection() {
    let fixture = Fixture::new();
    let Some((events, session)) = run_scenario(&fixture, "noise", Vec::new(), arbiter()).await
    else {
        return;
    };

    assert!(kinds(&events).contains(&"thread.completed"));
    assert!(agent_said(&events).contains("still here"));

    // The banner is kept as a diagnostic rather than discarded.
    let diagnostics = session.session.diagnostics();
    assert!(
        diagnostics
            .iter()
            .any(|d| d.message.contains("experimental mode")),
        "the banner should be recorded: {diagnostics:?}"
    );

    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn the_session_reports_what_the_handshake_established() {
    let fixture = Fixture::new();
    let Some((_, session)) = run_scenario(&fixture, "basic", Vec::new(), arbiter()).await else {
        return;
    };

    let meta = session.session.session_metadata();
    assert_eq!(
        meta.resume_id.as_deref(),
        Some("fake-session-1"),
        "an agent that declares loadSession should be resumable"
    );
    assert_eq!(meta.permission_mode.as_deref(), Some("default"));

    // The modes offered are the agent's own, not a hard-coded list.
    let ids: Vec<&str> = meta.modes.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(ids, vec!["default", "careful"]);

    let caps = session.session.capabilities();
    assert!(caps.resume.is_usable());
    assert!(caps.image_input.is_usable());
    assert!(caps.native_permission_bridge.is_usable());

    let _ = session.session.shutdown().await;
}

/// #979: an image goes only to an agent that said it takes images, and one that did not is sent
/// nothing at all, where it used to be told in words that something was left out.
#[tokio::test]
async fn an_image_goes_to_an_agent_that_declared_images_and_no_other_is_prompted() {
    let image = || agent_runtime::runtime::Attachment::Image {
        media_type: "image/png".into(),
        data: "iVBORw0KGgo=".into(),
    };
    let fixture = Fixture::new();
    let Some((_, mut takes)) = run_scenario(&fixture, "echo-prompt", Vec::new(), arbiter()).await
    else {
        return;
    };
    (takes.session.send_input("look".into(), vec![image()]))
        .await
        .expect("an agent that declared images is sent one");
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut takes))
        .await
        .expect("the turn never ended");
    let said = format!("{events:?}");
    assert!(said.contains("iVBORw0KGgo="), "{said}");
    let _ = takes.session.shutdown().await;

    let env = vec![("FAKE_NO_IMAGES".to_string(), "1".to_string())];
    let (_, mut refuses) = run_scenario(&fixture, "echo-prompt", env, arbiter())
        .await
        .unwrap();
    assert!(!refuses.session.capabilities().image_input.is_usable());
    let error = (refuses.session.send_input("look".into(), vec![image()]))
        .await
        .expect_err("an agent that declared none is not sent one");
    assert!(
        error.to_string().contains("did not say it takes images"),
        "{error}"
    );
    assert!(std::iter::from_fn(|| refuses.events.try_recv().ok())
        .all(|e| !matches!(e.payload, EventPayload::UserPrompted { .. })));
    let _ = refuses.session.shutdown().await;
}

#[tokio::test]
async fn resume_is_withheld_from_an_agent_that_cannot_load_a_session() {
    // Offering a resume that would fail is worse than not offering one.
    let fixture = Fixture::new();
    let env = vec![("FAKE_LOAD_SESSION".to_string(), "0".to_string())];
    let Some((events, session)) = run_scenario(&fixture, "basic", env, arbiter()).await else {
        return;
    };

    assert!(session.session.session_metadata().resume_id.is_none());
    assert!(!session.session.capabilities().resume.is_usable());

    let started = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::ThreadStarted { resume_id, .. } => Some(resume_id.clone()),
            _ => None,
        })
        .expect("no thread.started");
    assert!(
        started.is_none(),
        "thread.started must not offer a resume id"
    );

    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn only_modes_the_agent_offers_are_accepted() {
    let fixture = Fixture::new();
    let Some((_, session)) = run_scenario(&fixture, "basic", Vec::new(), arbiter()).await else {
        return;
    };

    session
        .session
        .set_permission_mode("careful")
        .await
        .expect("a mode the agent offers should be accepted");
    assert_eq!(
        session
            .session
            .session_metadata()
            .permission_mode
            .as_deref(),
        Some("careful")
    );

    let err = session
        .session
        .set_permission_mode("made-up-mode")
        .await
        .expect_err("an unknown mode must be rejected");
    // The error names what is actually available, so the UI can say so.
    assert!(err.to_string().contains("careful"), "got {err}");

    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn a_bypass_mode_the_agent_advertises_is_never_offered_and_never_set() {
    // ACP is the only path where the offered mode set arrives over a wire, so it is
    // the only place a fourth mode could enter a product that refuses to have one.
    // `bypassPermissions` turns every check off at once, and the whole of Tervin's
    // claim is that actions are reviewable.
    let fixture = Fixture::new();
    let Some((events, mut session)) =
        run_scenario(&fixture, "bypass-mode", Vec::new(), arbiter()).await
    else {
        return;
    };
    assert!(
        agent_said(&events).contains("MODE=default"),
        "the agent should start in the mode it said it was in"
    );

    // (a) It is not in the set the UI reads. The other two are untouched, and the
    //     order proves the entry was removed rather than the list truncated.
    let meta = session.session.session_metadata();
    let ids: Vec<&str> = meta.modes.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(
        ids,
        vec!["default", "careful"],
        "a bypass mode must not reach the UI"
    );

    // (b) And it is named, not silently dropped. A mode that vanishes with no reason
    //     leaves a user unable to tell a refusal from a bug in the adapter.
    let diagnostics = session.session.diagnostics();
    let note = diagnostics
        .iter()
        .find(|d| d.message.contains("bypassPermissions"))
        .unwrap_or_else(|| panic!("the removal was not stated anywhere: {diagnostics:?}"));
    assert!(
        note.message.contains("every permission check"),
        "the reason has to be in the sentence: {}",
        note.message
    );

    // Refused at the wire as well as in the list, so a stale window that still holds
    // the mode cannot set it — and the sentence blames Tervin, which is what refused,
    // rather than the agent, which offered it in good faith.
    let err = session
        .session
        .set_permission_mode("bypassPermissions")
        .await
        .expect_err("setting a bypass mode must be refused");
    assert!(
        err.to_string().contains("Tervin") && err.to_string().contains("permission check"),
        "got {err}"
    );

    // The agent's own account of it, which is the only evidence that nothing was sent
    // behind the refusal: it is still in the mode it started in.
    session
        .session
        .send_input("what mode are you in".to_string(), Vec::new())
        .await
        .expect("a second prompt should be accepted once the turn has ended");
    let second = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut session))
        .await
        .expect("the second turn never ended");
    assert!(
        agent_said(&second).contains("MODE=default"),
        "the agent must never have been asked to switch: {}",
        agent_said(&second)
    );

    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn a_diff_attachment_reaches_the_agent_as_its_patch_and_nothing_else() {
    // Spec 043 US1: Review's Send is one prompt whose attachments are the commented hunks.
    // What the agent receives is the comment text and each hunk, rendered once, with nothing
    // of the rest of the change set and nothing Tervin adds beside them.
    let fixture = Fixture::new();
    let Some((_, mut session)) = run_scenario(&fixture, "echo-prompt", Vec::new(), arbiter()).await
    else {
        return; // No Python; nothing to prove here.
    };
    let patch = "@@ -1,2 +1,2 @@\n-let a = 1;\n+let a = 2;\n let b = 0;";
    let comments = "Review comments on your change, each on the line it names.\n\nsrc/lib.rs:1 (new): Use a constant.";
    agent_runtime::runtime::dispatch_prompt(
        &*session.session,
        comments.to_string(),
        vec![agent_runtime::runtime::Attachment::Diff {
            path: "src/lib.rs".to_string(),
            patch: patch.to_string(),
        }],
    )
    .await
    .expect("a second prompt should be accepted once the turn has ended");
    let second = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut session))
        .await
        .expect("the second turn never ended");

    let said = agent_said(&second);
    let blocks: Value = serde_json::from_str(
        said.strip_prefix("PROMPT=")
            .unwrap_or_else(|| panic!("the agent did not report its prompt: {said}")),
    )
    .expect("the agent's record is JSON");
    assert_eq!(
        blocks,
        serde_json::json!([
            { "type": "text", "text": format!("Diff for src/lib.rs:\n```diff\n{patch}\n```") },
            { "type": "text", "text": comments },
        ])
    );

    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn a_second_prompt_while_a_turn_is_running_is_refused_clearly() {
    // ACP runs one turn at a time. Queuing silently would reorder the conversation.
    let Some(python) = python() else { return };
    let fixture = Fixture::new();

    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![fixture.script.display().to_string(), "deny".to_string()],
    )
    .with_arbiter(arbiter());

    let config = LaunchConfig::new(ThreadId::new(), fixture.root().display().to_string())
        .with_prompt("first");

    let mut launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");

    // The first turn blocks on the permission gate, so it is still open here.
    let err = launched
        .session
        .send_input("second".to_string(), Vec::new())
        .await
        .expect_err("a concurrent turn must be refused");
    assert!(
        err.to_string().contains("previous turn"),
        "the refusal should explain itself: {err}"
    );

    let _ = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched)).await;
    let _ = launched.session.shutdown().await;
}

#[tokio::test]
async fn shutting_down_ends_the_agent_and_everything_it_started() {
    // A session ending must not leave anything running. Two things could leak: the
    // agent process itself, and the commands Tervin started for it. The command here
    // is `sleep 120`, so an orphan would be unmistakable.
    let Some(python) = python() else { return };
    let fixture = Fixture::new();
    let root = fixture.root();

    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![
            fixture.script.display().to_string(),
            "terminal-long".to_string(),
        ],
    )
    .with_arbiter(arbiter());

    let mut config =
        LaunchConfig::new(ThreadId::new(), root.display().to_string()).with_prompt("go");
    config.env = vec![("PROJECT_ROOT".to_string(), root.display().to_string())];

    let mut launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");

    // Wait until the command has actually started.
    let started = tokio::time::timeout(TIMEOUT, async {
        while let Some(event) = launched.events.recv().await {
            if matches!(event.payload, EventPayload::CommandStarted { .. }) {
                return true;
            }
        }
        false
    })
    .await
    .unwrap_or(false);
    assert!(started, "the command never started");
    assert!(launched.session.is_running());

    launched.session.shutdown().await.expect("shutdown failed");

    // The killed `sleep` reports its own end, which is the proof it did not survive.
    // The command's ending is reported by Tervin, which owned the process — not by
    // the agent, which may never have asked.
    let killed = tokio::time::timeout(Duration::from_secs(20), async {
        while let Some(event) = launched.events.recv().await {
            if let EventPayload::CommandCompleted { command, .. } = &event.payload {
                if command.contains("sleep") {
                    return Some(event.summary.clone());
                }
            }
        }
        None
    })
    .await
    .expect("timed out waiting for the command to end");

    let summary = killed.expect("`sleep 120` was never reported as ended");
    assert!(
        summary.contains("terminated by Tervin"),
        "a killed process must not be reported as having exited normally: {summary}"
    );

    // And it is said out loud, rather than a process quietly disappearing.
    assert!(
        launched
            .session
            .diagnostics()
            .iter()
            .any(|d| d.message.contains("Terminated") && d.message.contains("sleep")),
        "killing the command should be recorded: {:?}",
        launched.session.diagnostics()
    );

    // And the agent process itself must be gone, not merely disconnected from.
    let stopped = tokio::time::timeout(Duration::from_secs(20), async {
        while launched.session.is_running() {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await;
    assert!(
        stopped.is_ok(),
        "the agent process outlived shutdown — closing stdin alone is not enough, \
         because the descriptor has to actually be dropped"
    );
}

#[tokio::test]
async fn a_thread_refused_by_the_account_says_so_rather_than_showing_a_vendor_code() {
    // The report this comes from: Gemini installed, a Thread started, and all Tervin
    // showed was `protocol error: session/new failed (code -32000)`. The agent had
    // already written the actual reason to stderr — the account's tier is no longer
    // eligible — and Tervin was holding it as a diagnostic. A number nobody can look
    // up makes an upstream account problem read as a Tervin failure.
    let Some(python) = python() else {
        // A contributor without python3 should not see a red suite.
        return;
    };
    let fixture = Fixture::new();

    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![
            fixture.script.display().to_string(),
            "ineligible-account".to_string(),
        ],
    );
    let config = LaunchConfig::new(ThreadId::new(), fixture.root().display().to_string())
        .with_prompt("do the thing");

    let launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out");

    let message = match launched {
        Err(error) => error.to_string(),
        Ok(_) => panic!("an agent that refuses session/new cannot produce a session"),
    };
    assert!(
        message.contains("IneligibleTierError") || message.contains("no longer supported"),
        "the reason the agent printed should reach the user: {message}"
    );
}

// ------------------------------------------------------------ protocol version

/// Launch the fake agent with `env` and return the launch's error, or `None` when
/// Python is absent.
async fn launch_error(fixture: &Fixture, env: Vec<(String, String)>) -> Option<String> {
    let python = python()?;
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![fixture.script.display().to_string(), "basic".to_string()],
    )
    .with_arbiter(arbiter());
    let mut config = LaunchConfig::new(ThreadId::new(), fixture.root().display().to_string())
        .with_prompt("do the thing");
    config.env = env;
    match tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
    {
        Ok(_) => panic!("a session started against an agent Tervin cannot read"),
        Err(error) => Some(error.to_string()),
    }
}

/// What the fake agent recorded receiving, once it has exited.
async fn received(log: &Path) -> Vec<String> {
    // The agent exits at EOF; give it a moment to flush and go.
    for _ in 0..50 {
        tokio::time::sleep(Duration::from_millis(100)).await;
        if let Ok(text) = std::fs::read_to_string(log) {
            if !text.is_empty() {
                return text.lines().map(str::to_string).collect();
            }
        }
    }
    Vec::new()
}

#[tokio::test]
async fn an_agent_that_answers_another_protocol_version_is_disconnected_before_a_session() {
    // A version 2 permission request read as version 1 carries no command and would be
    // rated harmless, so the only safe reading of a version 2 agent is none at all.
    let fixture = Fixture::new();
    let log = fixture.root().join("received.log");
    let env = vec![
        ("FAKE_PROTOCOL".to_string(), "2".to_string()),
        ("FAKE_RECEIVED".to_string(), log.display().to_string()),
    ];
    let Some(error) = launch_error(&fixture, env).await else {
        return;
    };
    assert!(
        error.contains("Test ACP agent chose ACP protocol 2 while Tervin asked for 1"),
        "{error}"
    );
    assert!(error.contains("closed the connection"), "{error}");
    assert_eq!(
        received(&log).await,
        vec!["initialize".to_string()],
        "nothing may be sent after a refused handshake"
    );
}

#[tokio::test]
async fn an_agent_that_names_no_protocol_version_is_disconnected_too() {
    let fixture = Fixture::new();
    let env = vec![("FAKE_PROTOCOL".to_string(), "0".to_string())];
    let Some(error) = launch_error(&fixture, env).await else {
        return;
    };
    assert!(error.contains("chose ACP protocol 0"), "{error}");
}

#[tokio::test]
async fn an_agent_that_speaks_only_a_newer_version_is_named_and_not_retried() {
    let fixture = Fixture::new();
    let log = fixture.root().join("received.log");
    let env = vec![
        ("FAKE_REJECT_VERSION".to_string(), "2".to_string()),
        ("FAKE_RECEIVED".to_string(), log.display().to_string()),
    ];
    let Some(error) = launch_error(&fixture, env).await else {
        return;
    };
    assert!(
        error.contains("Test ACP agent speaks only ACP 2"),
        "{error}"
    );
    assert!(error.contains("retried nothing"), "{error}");
    // And how a person asks for the version it does speak.
    assert!(error.contains("Request ACP 2"), "{error}");
    assert_eq!(
        received(&log).await,
        vec!["initialize".to_string()],
        "a refused version must not be retried on Tervin's own initiative"
    );
}

#[tokio::test]
async fn a_negotiated_version_is_recorded_as_the_session_reports_it() {
    // Before the agent has asked anything, the record says which version was agreed
    // and nothing more: the gate being on its path is not yet observed.
    let fixture = Fixture::new();
    let Some((_, session)) = run_scenario(&fixture, "basic", Vec::new(), arbiter()).await else {
        return;
    };
    let seen = session
        .session
        .session_metadata()
        .protocol
        .expect("an accepted handshake is recorded");
    assert_eq!(seen.family, agent_runtime::ProtocolFamily::Acp);
    assert_eq!(seen.requested.as_deref(), Some("1"));
    assert_eq!(seen.negotiated.as_deref(), Some("1"));
    assert!(
        seen.first_answer_at.is_none(),
        "no request has been answered yet"
    );
    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn the_first_answered_request_is_kept_and_later_ones_do_not_move_it() {
    let fixture = Fixture::new();
    let Some((_, mut session)) = run_scenario(&fixture, "allow", Vec::new(), arbiter()).await
    else {
        return;
    };
    let first = session
        .session
        .session_metadata()
        .protocol
        .and_then(|seen| seen.first_answer_at)
        .expect("an answered request is the evidence the gate is reached");

    session
        .session
        .send_input("again".to_string(), Vec::new())
        .await
        .expect("second prompt");
    tokio::time::timeout(TIMEOUT, drain_until_settled(&mut session))
        .await
        .expect("the second turn never ended");

    let after = session
        .session
        .session_metadata()
        .protocol
        .and_then(|seen| seen.first_answer_at);
    assert_eq!(after, Some(first), "the first answer is kept, not replaced");
    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn a_request_behind_a_refused_version_is_never_judged() {
    // The reader runs ahead of the handshake check, so a request sent straight after
    // a version 2 answer would otherwise reach the gate read as version 1.
    let fixture = Fixture::new();
    let log = fixture.root().join("received.log");
    let env = vec![
        ("FAKE_ASK_AT_ONCE".to_string(), "1".to_string()),
        ("FAKE_RECEIVED".to_string(), log.display().to_string()),
    ];
    let Some(error) = launch_error(&fixture, env).await else {
        return;
    };
    assert!(error.contains("chose ACP protocol 2"), "{error}");
    // Wait for the agent's own record of how its request ended; the log has its first
    // line long before that one.
    let mut reply = None;
    for _ in 0..100 {
        let text = std::fs::read_to_string(&log).unwrap_or_default();
        if let Some(line) = text.lines().find(|l| l.starts_with("REPLY")) {
            reply = Some(line.to_string());
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let reply = reply.expect("the agent never recorded how its request ended");
    // Refused, or the connection closed under it: both leave the request unjudged. A
    // reply carrying an outcome is the one ending that must not happen.
    assert!(
        reply == "REPLY error" || reply == "REPLY null",
        "the request must be refused, not answered: {reply}"
    );
}

// ------------------------------------------------------------- prompt identity

#[tokio::test]
async fn a_sent_prompt_names_the_one_event_it_produced() {
    let fixture = Fixture::new();
    let Some((_, mut session)) = run_scenario(&fixture, "basic", Vec::new(), arbiter()).await
    else {
        return;
    };
    let sent = session
        .session
        .send_input("again".into(), Vec::new())
        .await
        .expect("a second prompt");
    assert!(sent.handed_over);
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut session))
        .await
        .expect("the second turn never ended");
    let prompted: Vec<_> = events
        .iter()
        .filter(|e| matches!(e.payload, EventPayload::UserPrompted { .. }))
        .collect();
    assert_eq!(prompted.len(), 1, "one send, one prompt event");
    assert_eq!(prompted[0].id, sent.prompt_event);
    let _ = session.session.shutdown().await;
}

#[tokio::test]
async fn a_refused_send_emits_no_prompt_and_says_not_sent() {
    let fixture = Fixture::new();
    let Some((_, mut session)) = run_scenario(&fixture, "basic", Vec::new(), arbiter()).await
    else {
        return;
    };
    session.session.shutdown_and_wait().await.unwrap();
    while session.events.try_recv().is_ok() {}
    let error = session
        .session
        .send_input("too late".into(), Vec::new())
        .await
        .expect_err("an ended session takes nothing");
    assert!(matches!(
        error,
        agent_runtime::runtime::RuntimeError::Dispatch {
            reached: agent_runtime::runtime::Reached::NotSent,
            ..
        }
    ));
    let late: Vec<_> = std::iter::from_fn(|| session.events.try_recv().ok())
        .filter(|e| matches!(e.payload, EventPayload::UserPrompted { .. }))
        .collect();
    assert!(late.is_empty(), "a refused send must not record a prompt");
}

// ------------------------------------------------- the known agents and the registry

/// Spec 033 FR-007. The two known agents Tervin starts by itself, held against the ACP
/// registry's own entries for them, copied on 2026-11-15
/// (`specs/033-protocol-currency/research.md` R14). When the registry moves, a fresh copy
/// of the fixture is what makes this fail, and that is the moment to look.
#[test]
fn the_known_agents_match_the_registry_fixture() {
    use agent_runtime::acp::registry::{parse_index, Distribution};

    let index = parse_index(include_str!("fixtures/acp_registry_2026-11-15.json")).unwrap();
    let listed = |id: &str| {
        index
            .entries
            .iter()
            .find(|e| e.id == id)
            .unwrap_or_else(|| panic!("the registry has no {id}"))
    };
    let known = agent_runtime::acp::known_acp_agents();
    let ours = |id: &str| known.iter().find(|a| a.runtime_id == id).unwrap().clone();

    let npx = |id: &str| {
        listed(id)
            .distributions
            .iter()
            .find_map(|d| match d {
                Distribution::Npx(p) => Some(p.clone()),
                _ => None,
            })
            .unwrap_or_else(|| panic!("{id} has no npx distribution"))
    };
    // A package name without the `@<version>` the registry pins.
    let unpinned = |package: &str| {
        package
            .rsplit_once('@')
            .map_or(package, |(p, _)| p)
            .to_string()
    };

    let gemini = ours("gemini-acp");
    assert_eq!(
        gemini.args,
        npx("gemini").args,
        "Gemini is started with another flag"
    );

    let bridge = ours("claude-code-acp");
    let package = unpinned(&npx("claude-acp").package);
    assert!(
        bridge.install_hint.contains(&package),
        "the hint names another package than {package}: {}",
        bridge.install_hint
    );
    let Some(Distribution::Binary(targets)) = listed("claude-acp")
        .distributions
        .iter()
        .find(|d| matches!(d, Distribution::Binary(_)))
    else {
        panic!("claude-acp ships no binary");
    };
    // The binary the hint installs is the one Tervin looks for.
    assert_eq!(
        targets["darwin-aarch64"].cmd.trim_start_matches("./"),
        bridge.binary
    );
}

/// One turn of `outside-the-mounts` at `tier`, with what the agent recorded of the client's
/// capabilities and the tool names the gate was asked about.
async fn outside_the_mounts(
    fixture: &Fixture,
    tier: tervin_core::Isolation,
    outside: &Path,
) -> Option<(String, Value, Vec<String>)> {
    let python = python()?;
    let (arbiter, asked) = recording_arbiter();
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![
            fixture.script.display().to_string(),
            "outside-the-mounts".to_string(),
        ],
    )
    .with_arbiter(arbiter);
    let capabilities = outside.join(format!("capabilities-{tier:?}.json"));
    let mut config = LaunchConfig::new(ThreadId::new(), fixture.root().display().to_string())
        .with_prompt("do the thing");
    config.isolation = tier;
    let host_file = outside.join("host-file");
    std::fs::write(&host_file, "only on the host\n").unwrap();
    config.env = [
        ("OUTSIDE_MARKER", outside.join("tervin-outside-marker")),
        ("OUTSIDE_WRITE", outside.join("written-outside")),
        ("OUTSIDE_READ", host_file),
        ("FAKE_CAPABILITIES", capabilities.clone()),
    ]
    .into_iter()
    .map(|(name, path)| (name.to_string(), path.display().to_string()))
    .collect();
    let mut launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn never ended");
    let offered = serde_json::from_str(&std::fs::read_to_string(&capabilities).unwrap()).unwrap();
    let asked = asked.lock().unwrap().clone();
    Some((agent_said(&events), offered, asked))
}

#[tokio::test]
async fn a_containerised_agent_is_offered_no_terminal_and_one_it_asks_for_never_runs_on_the_host() {
    // The agent is a host process standing in for one inside a container: what is under
    // test is what Tervin offers and does on the host for a session whose launch tier is
    // Container, which is the same whoever is on the other end of the pipe. A temporary
    // directory outside the project stands for the host's `/tmp`, outside every mount.
    let fixture = Fixture::new();
    let outside = tempfile::tempdir().unwrap();
    let marker = outside.path().join("tervin-outside-marker");

    // The control: a session on the host is offered a terminal, and the request runs.
    let Some((said, offered, _)) =
        outside_the_mounts(&fixture, tervin_core::Isolation::Worktree, outside.path()).await
    else {
        return; // No Python; nothing to prove here.
    };
    assert_eq!(offered["terminal"], Value::Bool(true), "{offered}");
    assert!(said.contains("CREATE=ok"), "{said}");
    assert!(marker.exists(), "the control did not run the command");
    std::fs::remove_file(&marker).unwrap();

    let (said, offered, asked) =
        outside_the_mounts(&fixture, tervin_core::Isolation::Container, outside.path())
            .await
            .expect("python was found once already");
    assert!(!marker.exists(), "the command ran on the host");
    assert_eq!(
        offered["terminal"],
        Value::Bool(false),
        "a container session was offered a terminal on the host: {offered}"
    );
    assert!(
        said.contains("CREATE=error") && said.contains("container"),
        "the agent was not told why: {said}"
    );
    assert!(
        !asked.iter().any(|tool| tool == "execute"),
        "the gate was asked about a command that cannot run: {asked:?}"
    );
    // A container session is offered no file methods either (round 2, N1, the test below):
    // a path outside the checkout is refused both ways and nothing is written.
    assert!(said.contains("WRITE=error"), "{said}");
    assert!(said.contains("READ=error"), "{said}");
    assert!(!outside.path().join("written-outside").exists());
}

/// Tervin Rules holding a write's approval while the file is swapped: when asked about a
/// write, it replaces `pivot` with a link to `target`, as an agent's own tools inside the
/// container could while a person reads the approval, and then allows it.
struct SwapWhileAsked {
    pivot: PathBuf,
    target: PathBuf,
    asked_about: Arc<Mutex<Vec<String>>>,
}

#[async_trait]
impl PermissionArbiter for SwapWhileAsked {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.asked_about
            .lock()
            .unwrap()
            .push(request.tool_name.to_string());
        if request.tool_name == "fs/write_text_file" {
            std::fs::remove_file(&self.pivot).unwrap();
            std::os::unix::fs::symlink(&self.target, &self.pivot).unwrap();
        }
        ArbiterDecision::Allow
    }
}

#[tokio::test]
async fn a_container_session_hosts_no_file_methods_so_a_link_swapped_in_during_approval_writes_nothing_outside(
) {
    // Wave 1 code review round 2, N1. The agent is a host process standing in for one inside
    // a container, as in the test above; the checkout is the fixture's root, and a temporary
    // directory outside it stands for the owner's files outside every mount.
    let fixture = Fixture::new();
    let Some(python) = python() else {
        return; // No Python; nothing to prove here.
    };
    let outside = tempfile::tempdir().unwrap();
    let notes = outside.path().join("notes.txt");
    std::fs::write(&notes, "the owner's notes\n").unwrap();
    let pivot = fixture.root().join("pivot");
    std::fs::write(&pivot, "an ordinary file\n").unwrap();
    let inside = fixture.root().join("inside.txt");
    std::fs::write(&inside, "inside the checkout\n").unwrap();
    let capabilities = outside.path().join("capabilities.json");

    let asked = Arc::new(Mutex::new(Vec::new()));
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![
            fixture.script.display().to_string(),
            "swap-during-approval".to_string(),
        ],
    )
    .with_arbiter(Arc::new(SwapWhileAsked {
        pivot: pivot.clone(),
        target: notes.clone(),
        asked_about: Arc::clone(&asked),
    }));
    let mut config = LaunchConfig::new(ThreadId::new(), fixture.root().display().to_string())
        .with_prompt("do the thing");
    config.isolation = tervin_core::Isolation::Container;
    config.env = [
        ("PIVOT", &pivot),
        ("INSIDE", &inside),
        ("FAKE_CAPABILITIES", &capabilities),
    ]
    .into_iter()
    .map(|(name, path)| (name.to_string(), path.display().to_string()))
    .collect();
    let mut launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn never ended");
    let said = agent_said(&events);

    assert_eq!(
        std::fs::read_to_string(&notes).unwrap(),
        "the owner's notes\n",
        "a write through the checkout reached a file outside it: {said}"
    );
    let offered: Value =
        serde_json::from_str(&std::fs::read_to_string(&capabilities).unwrap()).unwrap();
    assert_eq!(
        offered["fs"]["readTextFile"],
        Value::Bool(false),
        "{offered}"
    );
    assert_eq!(
        offered["fs"]["writeTextFile"],
        Value::Bool(false),
        "{offered}"
    );
    // Refused before Tervin Rules and before any filesystem call: the gate was never asked,
    // so nothing swapped the file, and an ordinary file inside the checkout is not read.
    assert!(
        !asked
            .lock()
            .unwrap()
            .iter()
            .any(|tool| tool.starts_with("fs/")),
        "the gate was asked about a file method that cannot be hosted: {:?}",
        asked.lock().unwrap()
    );
    assert!(std::fs::symlink_metadata(&pivot).unwrap().is_file());
    for method in ["WRITE=error", "READ=error"] {
        let line = said
            .lines()
            .find(|line| line.starts_with(method))
            .unwrap_or_else(|| panic!("no {method}: {said}"));
        assert!(
            line.contains("runs in a container") && line.contains("with your own tools"),
            "the agent was not told why: {line}"
        );
    }
}

// ------------------------------------------------------- steering (spec 030 US1)

/// An arbiter nobody answers, so a turn waiting on it stays open as long as the test needs.
struct Unanswered;

#[async_trait]
impl PermissionArbiter for Unanswered {
    async fn decide(&self, _request: ArbiterRequest<'_>) -> ArbiterDecision {
        std::future::pending().await
    }
}

#[tokio::test]
async fn a_prompt_to_a_host_that_cannot_steer_is_sent_as_a_prompt_and_never_as_a_steer() {
    let Some(python) = python() else { return };
    let fixture = Fixture::new();
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![fixture.script.display().to_string(), "allow".to_string()],
    )
    .with_arbiter(Arc::new(Unanswered));
    let config = LaunchConfig::new(ThreadId::new(), fixture.root().display().to_string())
        .with_prompt("do the thing");
    let launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    // The agent is waiting on a permission nobody answers, inside its first turn.
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    while !launched.session.turn_active() {
        assert!(
            tokio::time::Instant::now() < deadline,
            "the turn never started"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    let refused =
        agent_runtime::runtime::dispatch_prompt(&*launched.session, "redirect".into(), Vec::new())
            .await
            .expect_err("ACP takes nothing into a running turn");
    let said = refused.to_string();
    assert!(said.contains("interrupt it first"), "{said}");
    assert!(
        !said.contains("no way to add to a running turn"),
        "routed to `steer` on a host that declares it cannot: {said}"
    );
    assert!(
        matches!(
            refused,
            agent_runtime::runtime::RuntimeError::Dispatch {
                reached: agent_runtime::runtime::Reached::NotSent,
                ..
            }
        ),
        "{refused:?}"
    );

    // Asked directly, ACP's `steer` is the trait's refusal in the adapter's own sentence,
    // before anything is written.
    let steered = launched
        .session
        .steer("redirect".into(), Vec::new())
        .await
        .expect_err("ACP 1 cannot steer");
    assert!(
        steered
            .to_string()
            .contains("ACP version 1 has no way to add to a running turn"),
        "{steered}"
    );
    assert!(
        matches!(
            steered,
            agent_runtime::runtime::RuntimeError::Dispatch {
                reached: agent_runtime::runtime::Reached::NotSent,
                ..
            }
        ),
        "{steered:?}"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

/// Wait for `path` to say `want`, or give up after a while.
async fn written(path: &Path, want: &str) -> String {
    for _ in 0..100 {
        let read = std::fs::read_to_string(path).unwrap_or_default();
        if read.contains(want) {
            return read;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    std::fs::read_to_string(path).unwrap_or_default()
}

#[tokio::test]
async fn a_request_for_another_session_is_refused_while_this_one_opens() {
    // #516: sent before `session/load` was answered, or right behind `session/new`'s answer,
    // it was read before Tervin had said what this session is, and this project answered it.
    let fixture = Fixture::new();
    let Some(python) = python() else {
        return;
    };
    let notes = fixture.root().join("notes.md");
    std::fs::write(&notes, "kept\n").unwrap();
    let log = fixture.root().join("received.log");
    let env = vec![
        (
            "FAKE_EARLY_FOREIGN".to_string(),
            notes.display().to_string(),
        ),
        ("FAKE_RECEIVED".to_string(), log.display().to_string()),
    ];
    let Some((_, session)) = run_scenario(&fixture, "basic", env.clone(), arbiter()).await else {
        return;
    };
    let said = written(&log, "EARLY 77").await;
    let _ = session.session.shutdown().await;
    assert!(said.contains("EARLY 77 error"), "{said}");

    // Nor does an answer to nothing Tervin asked name this session.
    std::fs::remove_file(&log).unwrap();
    let mut unsolicited = env.clone();
    unsolicited.push(("FAKE_UNSOLICITED".to_string(), "1".to_string()));
    let Some((_, session)) = run_scenario(&fixture, "basic", unsolicited, arbiter()).await else {
        return;
    };
    let said = written(&log, "EARLY 77").await;
    let _ = session.session.shutdown().await;
    assert!(said.contains("EARLY 77 error"), "{said}");

    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![fixture.script.display().to_string(), "basic".to_string()],
    )
    .with_arbiter(arbiter());
    let mut config = LaunchConfig::new(ThreadId::new(), fixture.root().display().to_string());
    config.env = env;
    let resumed = tokio::time::timeout(TIMEOUT, runtime.resume("fake-session-1", config))
        .await
        .expect("resume timed out")
        .expect("resume failed");
    let said = written(&log, "EARLY 78").await;
    let _ = resumed.session.shutdown().await;
    assert!(said.contains("EARLY 78 error"), "{said}");
}

#[tokio::test]
async fn refusals_the_agent_has_not_read_yet_do_not_hold_up_the_handshake() {
    // #516: the reader wrote each refusal itself, and once the pipe was full it read nothing
    // more, the version answer included, until the handshake timed out.
    let fixture = Fixture::new();
    let env = vec![("FAKE_FLOOD".to_string(), "3000".to_string())];
    let Some((events, session)) = run_scenario(&fixture, "basic", env, arbiter()).await else {
        return;
    };
    let _ = session.session.shutdown().await;
    assert_eq!(kinds(&events).last(), Some(&"thread.completed"));
}

#[tokio::test]
async fn answers_the_agent_is_not_reading_are_held_only_up_to_a_limit() {
    // #516: every request was read and answered at once, so the replies an agent had not read
    // were held however many there were. Past a limit, its next message waits instead.
    let fixture = Fixture::new();
    let big = fixture.root().join("big.txt");
    std::fs::write(&big, "x".repeat(3 * 1024 * 1024)).unwrap();
    let reading = fixture.root().join("reading");
    let env = vec![
        ("FAKE_PILE".to_string(), "40".to_string()),
        ("BIG_FILE".to_string(), big.display().to_string()),
        ("FAKE_READING".to_string(), reading.display().to_string()),
    ];
    let Some(python) = python() else {
        return;
    };
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![fixture.script.display().to_string(), "pile".to_string()],
    )
    .with_arbiter(arbiter());
    let mut config = LaunchConfig::new(ThreadId::new(), fixture.root().display().to_string())
        .with_prompt("do the thing");
    config.env = env;
    let mut launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    let mut seen_reading = None;
    let mut ended = false;
    while let Ok(Some(event)) = tokio::time::timeout(TIMEOUT, launched.events.recv()).await {
        if let EventPayload::AgentMessage { text, .. } = &event.payload {
            if text.contains("SENT-ALL") {
                seen_reading = Some(reading.exists());
            }
        }
        if matches!(
            event.payload,
            EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
        ) {
            ended = true;
            break;
        }
    }
    let _ = launched.session.shutdown().await;
    assert!(ended, "the turn never ended");
    assert_eq!(
        seen_reading,
        Some(true),
        "the message after the pile was read before the agent read any answer"
    );
}

#[tokio::test]
async fn a_child_a_command_left_running_is_ended_with_the_session() {
    // #516: only the command itself was ended, and what it started in the background ran on;
    // and once ended, a stop could return before it was.
    for release in [false, true] {
        let fixture = Fixture::new();
        let pid_file = fixture.root().join("child.pid");
        let mut env = vec![
            (
                "PROJECT_ROOT".to_string(),
                fixture.root().display().to_string(),
            ),
            ("CHILD_PID".to_string(), pid_file.display().to_string()),
        ];
        if release {
            env.push(("FAKE_RELEASE".to_string(), "1".to_string()));
        }
        let Some((_, session)) = run_scenario(&fixture, "terminal-left", env, arbiter()).await
        else {
            return;
        };
        let pid = std::fs::read_to_string(&pid_file)
            .unwrap()
            .trim()
            .to_string();
        assert!(!pid.is_empty());
        tokio::time::timeout(TIMEOUT, session.session.shutdown_and_wait())
            .await
            .expect("the stop never finished")
            .unwrap();
        let running = || {
            let ps = std::process::Command::new("ps")
                .args(["-o", "stat=", "-p", &pid])
                .output()
                .unwrap();
            let state = String::from_utf8_lossy(&ps.stdout).trim().to_string();
            !state.is_empty() && !state.starts_with('Z')
        };
        // Its SIGKILL was sent before the stop returned; only its delivery is waited for.
        let mut gone = false;
        for _ in 0..5 {
            if !running() {
                gone = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        if !gone {
            let _ = std::process::Command::new("kill").arg(&pid).status();
            panic!("the background child {pid} outlived the stop (released: {release})");
        }
    }
}

#[tokio::test]
async fn a_kill_behind_long_waits_is_still_read() {
    // Review of #516: two waits held the room a read needed, and the kill that would end them
    // was behind the read, so nothing was ever read again.
    let fixture = Fixture::new();
    let big = fixture.root().join("big.txt");
    std::fs::write(&big, "x".repeat(1024)).unwrap();
    let env = vec![
        (
            "PROJECT_ROOT".to_string(),
            fixture.root().display().to_string(),
        ),
        ("BIG_FILE".to_string(), big.display().to_string()),
    ];
    let Some((events, session)) = run_scenario(&fixture, "heavy-waits", env, arbiter()).await
    else {
        return;
    };
    let _ = session.session.shutdown().await;
    assert!(agent_said(&events).contains("ALL-ANSWERED"));
}

#[tokio::test]
async fn an_answer_too_long_to_read_ends_its_turn_whatever_its_id_looks_like() {
    // #516: one whose id came after its result, or was quoted, or that carried an error, was
    // not known for the answer, and the turn waited for good.
    for shape in ["late", "quoted-error"] {
        let fixture = Fixture::new();
        let env = vec![("FAKE_LONG_SHAPE".to_string(), shape.to_string())];
        let Some((events, session)) =
            run_scenario(&fixture, "too-long-unmarked", env, arbiter()).await
        else {
            return;
        };
        let _ = session.session.shutdown().await;
        assert_eq!(kinds(&events).last(), Some(&"thread.failed"), "{shape}");
    }
}

#[tokio::test]
async fn a_request_too_long_to_read_is_refused_under_a_negative_id() {
    // #516: the cut parser read only ids of zero and above, so `-1` was never answered.
    let fixture = Fixture::new();
    let target = fixture.root().join("made.md");
    let env = vec![
        ("FAKE_LONG_SHAPE".to_string(), "negative".to_string()),
        ("WRITE_FILE".to_string(), target.display().to_string()),
    ];
    let Some((events, session)) = run_scenario(&fixture, "too-long-unmarked", env, arbiter()).await
    else {
        return;
    };
    let _ = session.session.shutdown().await;
    let said = agent_said(&events);
    assert!(said.contains("-32600"), "{said}");
    assert!(!target.exists());
}

#[tokio::test]
async fn a_first_prompt_an_agent_never_reads_fails_the_start_rather_than_hanging_it() {
    // #516: written at the start with no deadline, it waited on a pipe nobody emptied.
    let fixture = Fixture::new();
    let Some(python) = python() else {
        return;
    };
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![fixture.script.display().to_string(), "basic".to_string()],
    )
    .with_arbiter(arbiter());
    let mut config = LaunchConfig::new(ThreadId::new(), fixture.root().display().to_string())
        .with_prompt("x".repeat(4 * 1024 * 1024));
    config.env = vec![("FAKE_DEAF_AFTER_NEW".to_string(), "1".to_string())];
    let launched = tokio::time::timeout(TIMEOUT * 2, runtime.launch(config))
        .await
        .expect("the start hung on a prompt nobody read");
    assert!(launched.is_err());
}
