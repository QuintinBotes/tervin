#!/usr/bin/env python3
"""A stand-in for Claude Code: its stream-json protocol, with no model, account or network.

A prompt's `run: <command>` is a Bash call and `edit: <path>` an Edit that appends one line. Each
call goes to the PreToolUse hook Tervin's `--settings` names before it happens, as Claude Code's
own does, so a refusal there is one the agent hears and the call never runs. What it was started
with, what it heard and what every call came to is in `$HOME/stand-in.log`, for a spec to read.

A command that fails has an error for its result that begins with its status and no streams, as
2.1.355 writes it. `FAKE_ASK` with a `refuses` is the result of a call that the runtime stops itself,
by a hook of the person's own or a permission rule, once Tervin's hook has let it go on.

It copies the parts of the protocol Tervin reads. That the real program behaves so is not what it
shows. Nothing is printed on stderr, for `acp-agent.py`'s reason.
"""

import json
import os
import subprocess
import sys
import uuid

VERSION = "2.1.325"


def log(*words):
    with open(os.path.join(os.environ["HOME"], "stand-in.log"), "a") as f:
        f.write(" ".join(str(w) for w in words) + "\n")


if "--version" in sys.argv:
    print(f"{VERSION} (Claude Code)")
    sys.exit()
if "--help" in sys.argv:
    print("Usage: claude [options]\n  --effort <level>  (low, medium, high)\n  --settings <file>")
    sys.exit()

SESSION = str(uuid.uuid4())
settings = {}
if "--settings" in sys.argv:
    with open(sys.argv[sys.argv.index("--settings") + 1]) as f:
        settings = json.load(f)
log("argv", json.dumps(sys.argv[1:]), "cwd", os.getcwd())


def say(message):
    print(json.dumps({**message, "session_id": SESSION}), flush=True)


def opened():
    """The SessionStart hook, which Claude Code runs before it names its session."""
    for entry in settings.get("hooks", {}).get("SessionStart", []):
        for hook in entry["hooks"]:
            subprocess.run([hook["command"], *hook["args"]], text=True, capture_output=True, timeout=hook["timeout"],
                           input=json.dumps({"session_id": SESSION, "hook_event_name": "SessionStart"}))


def assistant(content):
    message = {"id": "msg_" + uuid.uuid4().hex, "role": "assistant", "model": "stand-in", "content": [content]}
    say({"type": "assistant", "message": message})


def refusal(tool, given, call):
    """The reason Tervin's hook gives for refusing this call, or None where it lets it go on."""
    asked = {"session_id": SESSION, "hook_event_name": "PreToolUse", "tool_name": tool,
             "tool_input": given, "cwd": os.getcwd(), "tool_use_id": call}
    for entry in settings.get("hooks", {}).get("PreToolUse", []):
        for hook in entry["hooks"]:
            ran = subprocess.run([hook["command"], *hook["args"]], input=json.dumps(asked),
                                 text=True, capture_output=True, timeout=hook["timeout"])
            log("hook", ran.returncode, ran.stdout.strip(), ran.stderr.strip())
            if ran.returncode == 2:
                return ran.stderr.strip()
            if '"deny"' in ran.stdout:
                return json.loads(ran.stdout)["hookSpecificOutput"]["permissionDecisionReason"]
    return None


denied = []


def act(tool, given):
    call = "toolu_" + uuid.uuid4().hex[:20]
    assistant({"type": "tool_use", "id": call, "name": tool, "input": given})
    why = refusal(tool, given, call)
    own = json.loads(os.environ.get("FAKE_ASK") or "{}").get("refuses")
    if why is not None:
        out, failed = why, True
        log("REFUSED", tool, why)
    elif own:
        why = out = own["content"]
        failed = True
        log("REFUSED", tool, why)
    elif tool == "Bash":
        ran = subprocess.run(given["command"], shell=True, text=True, capture_output=True)
        out, failed = ran.stdout + ran.stderr, ran.returncode != 0
        if failed:
            out = f"Exit code {ran.returncode}\n{out}"
        log("RAN", ran.returncode, out)
    else:
        with open(given["file_path"], "a") as f:
            f.write(given["new_string"])
        out, failed = "edited", False
        log("EDITED", given["file_path"])
    line = {"type": "user", "message": {"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": call, "content": out, "is_error": failed}]}}
    if failed:
        line["tool_use_result"] = "Error: " + out
    if own and own.get("meta"):
        line["tool_result_meta"] = [{**own["meta"], "id": call}]
    say(line)
    if why is not None:
        denied.append({"tool_name": tool, "tool_use_id": call, "tool_input": given})
    assistant({"type": "text", "text": ("Refused: " if why else "Done: ") + out.strip()})


opened()
for line in sys.stdin:
    message = json.loads(line)
    if message["type"] == "control_request":
        answer = {"subtype": "success", "request_id": message["request_id"], "response": {}}
        print(json.dumps({"type": "control_response", "response": answer}), flush=True)
        continue
    if message["type"] != "user":
        continue
    content = message["message"]["content"]
    text = content if isinstance(content, str) else "".join(b.get("text", "") for b in content)
    log("HEARD", json.dumps(text))
    denied.clear()
    # The last one: a launch puts Tervin's own words around the person's.
    run, edit = text.rfind("run: "), text.rfind("edit: ")
    if run > edit:
        act("Bash", {"command": text[run + 5:].splitlines()[0]})
    elif edit >= 0:
        file = os.path.join(os.getcwd(), text[edit + 6:].splitlines()[0])
        act("Edit", {"file_path": file, "old_string": "", "new_string": "edited by the stand-in\n"})
    else:
        assistant({"type": "text", "text": "Heard."})
    say({"type": "result", "subtype": "success", "is_error": False, "duration_ms": 5, "num_turns": 1,
         "result": "done", "permission_denials": denied, "usage": {"input_tokens": 1, "output_tokens": 1}})
