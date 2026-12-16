#!/usr/bin/env python3
"""A real ACP agent, for driving Tervin's permission gate end to end.

Tervin's central claim is that it can stop an agent. Proving it needs an agent
on the other end of a real pipe, and the only agents that speak the Agent Client
Protocol on this machine need an account. This one does not: it speaks the
protocol over stdio exactly as a real agent does, and it needs nothing but
python3.

It is deliberately not clever. Whatever a prompt says after `run ` is the
command line it asks Tervin to run, split the way a shell would split it. An
agent that decided for itself what to run would make every scenario depend on a
model's mood, and a scenario that cannot say which command it expected cannot
assert that the command did not happen.

The gate that matters is `terminal/create`, not `session/request_permission`.
Under `terminal/create` Tervin is the process that would actually spawn the
command, so a refusal there is enforcement rather than advice — which is the
difference `RiskAssessment::enforceable` exists to record.

`crates/agent-runtime/tests/acp_session.rs` drives the same protocol surface from
Rust against an agent embedded in that file as a string. This is the standalone
sibling: it lives on disk so the *application* can be pointed at it through
Settings, which a string constant inside a test binary cannot be.

**Nothing is printed to stderr on a path that works, and that is a contract rather
than an omission.** The ACP adapter reads this process's stderr line by line and files
every line as a `Severity::Warning` diagnostic on the session — see the stderr task in
`crates/agent-runtime/src/acp/mod.rs`. Two things follow. A traceback from this file
lands somewhere a failing scenario can read it, which is why `describeAgentState` in
`tests/e2e/agents.ts` prints those diagnostics: it is the only view the harness has of
why this process died. And a trace line added here for a debugging session would be
shown to a *user* as a warning about their agent, in a product whose whole argument is
that it does not say things it cannot stand behind. Debug with a file, not with a print.

Usage:

    python3 tests/e2e/fixtures/acp-agent.py

Registered from `tests/e2e/permission-gate.e2e.ts` through the "Add an ACP agent"
field in Settings.
"""

import json
import shlex
import sys

# Fixed, because a scenario reads the transcript back and a random id would make
# a failure harder to read. Only one session exists at a time.
SESSION = "tervin-e2e-acp-1"

# The prefix that makes a prompt an instruction to run something. Anything else
# is answered in words, so a prompt typed by hand during a debugging session
# cannot accidentally ask for a command.
RUN_PREFIX = "run "

# The prefix that makes a prompt an edit to ask permission for, followed by the tool call's own
# `rawInput` as JSON. Nothing is written either way: the question is what the person is shown.
EDIT_PREFIX = "edit "

# Client request ids. Above any plausible id from the client so the two streams
# are told apart by eye in a protocol log.
next_id = 1000

# Set from `session/new`, which is where the client says which directory the
# session belongs to. Used as the working directory for every command, so the
# agent never invents one.
session_cwd = None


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
    update(
        {
            "sessionUpdate": "agent_message_chunk",
            "content": {"type": "text", "text": text},
        }
    )


def call(method, params):
    """Ask the client something and block until it answers.

    Blocking is the point: this is what makes the gate a gate. While this is
    outstanding the agent has not acted and cannot act, so whatever Tervin
    decides is what happens.
    """
    global next_id
    rid = next_id
    next_id += 1
    send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
    while True:
        msg = read()
        if msg is None:
            return None
        # Only `session/cancel` is expected while a call is outstanding, and it
        # needs no answer.
        if "method" in msg:
            continue
        if msg.get("id") == rid:
            return msg


def prompt_text(params):
    """The text of a prompt, joined from its content blocks."""
    parts = []
    for block in params.get("prompt") or []:
        if block.get("type") == "text":
            parts.append(block.get("text") or "")
    return "\n".join(parts).strip()


def run_command(line):
    """Ask Tervin to run `line`, and report back what Tervin did.

    Every outcome is said out loud, including the refusals. An agent that went
    quiet when it was refused would leave a person unable to tell a blocked
    command from a broken one.
    """
    argv = shlex.split(line)
    if not argv:
        say("RESULT=INVALID no command was given")
        return "end_turn"

    # Announced before it is asked about, so the timeline shows what was wanted
    # even when the answer is no.
    update(
        {
            "sessionUpdate": "tool_call",
            "toolCallId": "gate-1",
            "title": "Run `%s`" % line,
            "kind": "execute",
            "status": "pending",
            "rawInput": {"command": line},
        }
    )

    created = call(
        "terminal/create",
        {
            "sessionId": SESSION,
            "command": argv[0],
            "args": argv[1:],
            "cwd": session_cwd,
        },
    )
    if created is None:
        say("RESULT=DISCONNECTED the client closed the connection")
        return "end_turn"
    if "error" in created:
        # Verbatim. This message is Tervin's own explanation of the refusal, and
        # repeating it unchanged is what lets a scenario assert that the reason
        # reached the agent rather than that some refusal did.
        message = (created.get("error") or {}).get("message") or "no message"
        update(
            {
                "sessionUpdate": "tool_call_update",
                "toolCallId": "gate-1",
                "status": "failed",
            }
        )
        say("RESULT=REFUSED %s" % message)
        return "end_turn"

    terminal_id = created["result"]["terminalId"]
    exited = call(
        "terminal/wait_for_exit", {"sessionId": SESSION, "terminalId": terminal_id}
    )
    code = (exited or {}).get("result", {}).get("exitCode")
    output = call("terminal/output", {"sessionId": SESSION, "terminalId": terminal_id})
    text = ((output or {}).get("result", {}).get("output") or "").strip()
    call("terminal/release", {"sessionId": SESSION, "terminalId": terminal_id})

    update(
        {
            "sessionUpdate": "tool_call_update",
            "toolCallId": "gate-1",
            "status": "completed",
            "content": {"type": "text", "text": text},
        }
    )
    say("RESULT=EXECUTED exit=%s" % code)
    return "end_turn"


def ask_to_edit(raw_input):
    """Ask for permission to make an edit, and report the answer."""
    answered = call(
        "session/request_permission",
        {
            "sessionId": SESSION,
            "toolCall": {
                "toolCallId": "edit-1",
                "title": "Edit %s" % raw_input.get("path"),
                "kind": "edit",
                "rawInput": raw_input,
            },
            "options": [
                {"optionId": "yes", "name": "Allow", "kind": "allow_once"},
                {"optionId": "no", "name": "Reject", "kind": "reject_once"},
            ],
        },
    )
    outcome = (answered or {}).get("result", {}).get("outcome", {})
    say("EDIT=%s" % outcome.get("optionId", outcome.get("outcome")))
    return "end_turn"


def handle_prompt(params):
    text = prompt_text(params)
    if text.lower().startswith(EDIT_PREFIX):
        return ask_to_edit(json.loads(text[len(EDIT_PREFIX):]))
    if text.lower().startswith(RUN_PREFIX):
        return run_command(text[len(RUN_PREFIX):])
    say("This agent only runs commands. Prompt it with `run <command>`.")
    return "end_turn"


def main():
    global session_cwd

    while True:
        msg = read()
        if msg is None:
            return
        method = msg.get("method")
        mid = msg.get("id")

        if method == "initialize":
            send(
                {
                    "jsonrpc": "2.0",
                    "id": mid,
                    "result": {
                        "protocolVersion": 1,
                        # No `loadSession`: this agent keeps no history, and
                        # offering a resume that would fail is worse than not
                        # offering one.
                        "agentCapabilities": {"loadSession": False},
                        "authMethods": [],
                    },
                }
            )
        elif method == "session/new":
            session_cwd = (msg.get("params") or {}).get("cwd")
            send({"jsonrpc": "2.0", "id": mid, "result": {"sessionId": SESSION}})
        elif method == "session/prompt":
            stop = handle_prompt(msg.get("params") or {})
            send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": stop}})
        elif method == "session/cancel":
            pass
        elif mid is not None:
            # Answering beats silence: an unanswered request leaves the client
            # waiting for a reply that is never coming.
            send(
                {
                    "jsonrpc": "2.0",
                    "id": mid,
                    "error": {"code": -32601, "message": "no such method"},
                }
            )


main()
