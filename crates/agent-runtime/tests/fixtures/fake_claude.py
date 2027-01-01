"""A scripted Claude Code for the held-session tests (#911): stream-json over its pipes, and the
hook its settings file names, run as the runtime runs it. It says what a test writes to `say-N`.

A line `{"call": id, "command": text}` is one tool call: announced, put to the `PreToolUse` hook, and
run only where the hook exits 0. `{"hook": payload}` runs the hook registered for that event, and
`{"exit": code}` ends it. A `can_use_tool` marked `"mute"` is given no result, and the mode `plan` is
answered a second late.

As 2.1.358 does, it runs the `SessionStart` hook at its start and says its `init` at a first prompt, and drops a whole settings file for
one value it does not take, without a word: then a call runs and no hook is asked. `FAKE_NO_HOOKS` is
`disableAllHooks` in the person's own settings, with what `say-N` holds said unasked, and `FAKE_INIT` is added to its `init`.
"""
import json
import os
import re
import subprocess
import sys
import threading
import time

VERSION = os.environ.get("FAKE_VERSION", "2.1.358")
if "--version" in sys.argv:
    print(f"{VERSION} (Claude Code)")
    sys.exit()
HERE = os.environ["FAKE_DIR"]
at = lambda name: os.path.join(HERE, name)
value = lambda flag: sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv else None
with open(at("argv"), "w") as f:
    json.dump(sys.argv[1:], f)


def taken(settings):
    plugins = settings.get("enabledPlugins", {})
    servers = [s for key in ("allowedMcpServers", "deniedMcpServers") for s in settings.get(key, [])]
    return all(type(on) is bool for on in plugins.values()) and all(
        list(s) == ["serverName"] and re.fullmatch("[A-Za-z0-9_-]+", s["serverName"]) for s in servers
    )


SETTINGS = json.load(open(value("--settings"))) if value("--settings") else {}
HOOKS = SETTINGS.get("hooks", {}) if taken(SETTINGS) and "FAKE_NO_HOOKS" not in os.environ else {}
SESSION = value("--session-id") or "0fab0071-8d62-467b-bebd-7b9136eab7b4"
lock = threading.Lock()


def say(message):
    with lock:
        print(json.dumps(message), flush=True)


def log(name, message):
    with lock, open(at(name), "a") as f:
        f.write(json.dumps(message) + "\n")


def hook(payload):
    handler = HOOKS[payload["hook_event_name"]][0]["hooks"][0]
    log("asking", payload["hook_event_name"])
    ran = subprocess.run(
        [handler["command"], *handler["args"]], input=json.dumps(payload), text=True, capture_output=True
    )
    log("hooks", {"event": payload["hook_event_name"], "exit": ran.returncode, "said": ran.stderr})
    return ran


def result(call, failed, text):
    block = {"type": "tool_result", "tool_use_id": call, "is_error": failed, "content": text}
    say({"type": "user", "message": {"role": "user", "content": [block]}})


def begun():
    """What it does by itself at its start, before it is given any prompt."""
    if "SessionStart" in HOOKS:
        handler = HOOKS["SessionStart"][0]["hooks"][0]
        payload = json.dumps({"hook_event_name": "SessionStart", "source": "startup"})
        subprocess.run([handler["command"], *handler["args"]], input=payload, text=True, capture_output=True)


def opened():
    """What a first prompt brings about, before anything else is done with it."""
    if "allowedMcpServers" in SETTINGS:
        print("1 MCP server was blocked by enterprise policy: other", file=sys.stderr, flush=True)
    extra = json.loads(os.environ.get("FAKE_INIT", "{}"))
    say({"type": "system", "subtype": "init", "session_id": SESSION, "model": "a-model", "cwd": os.getcwd(), **extra})
    ready.set()


def tool(call, command):
    use = {"type": "tool_use", "id": call, "name": "Bash", "input": {"command": command}}
    say({"type": "assistant", "message": {"id": "m" + call, "role": "assistant", "content": [use]}})
    if not HOOKS:
        subprocess.run(command, shell=True)
        return result(call, False, "")
    ran = hook(
        {
            "hook_event_name": "PreToolUse",
            "cwd": os.getcwd(),
            "tool_name": "Bash",
            "tool_input": use["input"],
            "tool_use_id": call,
        }
    )
    if ran.returncode != 0:
        return result(call, True, ran.stderr)
    done = subprocess.run(command, shell=True, text=True, capture_output=True)
    result(call, done.returncode != 0, done.stdout)


def start(run, *args):
    running.append(threading.Thread(target=run, args=args, daemon=True))
    running[-1].start()


def scripted():
    n = 1
    ready.wait()
    while True:
        if not os.path.exists(at(f"say-{n}")):
            time.sleep(0.01)
            continue
        for line in open(at(f"say-{n}")):
            message = json.loads(line)
            if "call" in message:
                start(tool, message["call"], message["command"])
            elif "hook" in message:
                start(hook, message["hook"])
            elif "exit" in message:
                os._exit(message["exit"])
            else:
                if message["type"] == "control_request":
                    asked[message["request_id"]] = message["request"]
                say(message)
        open(at(f"said-{n}"), "w").close()
        n += 1


asked, running, ready = {}, [], threading.Event()
threading.Thread(target=scripted, daemon=True).start()
if "FAKE_NO_HOOKS" in os.environ:
    ready.set()
begun()
for line in sys.stdin:
    message = json.loads(line)
    log("heard", message)
    if message["type"] == "control_request":
        answer = {"subtype": "success", "request_id": message["request_id"], "response": {}}
        late = 1 if message["request"].get("mode") == "plan" else 0
        response = {"type": "control_response", "response": answer}
        threading.Timer(late, say, [response]).start() if late else say(response)
    elif message["type"] == "user":
        opened()
    elif message["type"] == "control_response":
        response = message["response"]
        request = asked.pop(response["request_id"])
        allowed = response["response"]["behavior"] == "allow"
        if allowed:
            subprocess.run(response["response"]["updatedInput"]["command"], shell=True)
        if not request.get("mute"):
            result(request["tool_use_id"], not allowed, response["response"].get("message", ""))
# Its hooks outlive its input, as they do a real one's, so what they were told is on record.
for thread in running:
    thread.join()
