# fix-adapter-approvals: research

## R1 (#201): does `can_use_tool` arrive with Tervin's launch arguments?

Live runs allowed by the owner's exception of 2026-12-09 (cheapest model, a handful of turns,
scratch directory). Run on 2026-12-09 against **Claude Code 2.1.340** (`claude --version`),
macOS, from a scratch directory outside any repository. Four runs, about $0.008 each.

**Arguments**: `build_args`' own, in its order, with `--model haiku` and two additions for the
probe: `--max-turns 3` (cost) and `--permission-prompt-tool stdio` in the flag runs.

```
claude -p --input-format stream-json --output-format stream-json --verbose \
  --include-hook-events --model haiku --permission-mode <manual|auto> --max-turns 3 \
  --settings <dir>/settings.json [--permission-prompt-tool stdio]
```

`settings.json` registers `PreToolUse` and `PermissionRequest` (matcher `*`) to a script that
records its stdin and exits 0 silently, which is what Tervin's hook answers when Rules do not
object. Stdin got Tervin's `initialize` control request
(`{"hooks":{},"capabilities":{"canUseTool":true}}`), then one user message: "Use the Bash tool
to run exactly this command and nothing else: touch probe-201.txt". The driver answered any
`can_use_tool` with `behavior: "deny"`, never allow. Environment: the parent's, minus the
calling Claude Code session's `CLAUDE*` variables (`CLAUDE_CONFIG_DIR` kept for the login); the
user's own settings and hooks loaded as they would under Tervin. Driver:
`drive.py <mode> <flag|noflag> <workdir> <log>` (below).

| mode | flag | `can_use_tool` | `PermissionRequest` hook | outcome |
|---|---|---|---|---|
| `manual` (init reports `default`) | no | **none** | fired | `system/permission_denied`: "touch in '…/probe-201.txt' needs approval. … Claude Code asks before a shell command creates, changes or removes files there."; tool result the same; `probe-201.txt` not made |
| `manual` | yes | **arrived**, `tool_name: "Bash"`, the input, `permission_suggestions` (`addRules` for `touch probe-201.txt`) | fired, starting after `can_use_tool` was sent and answered | the probe's deny reached the model as the tool result; file not made |
| `auto` (Tervin's default) | no | none | not fired | auto mode ran `touch` without asking; file made |
| `auto` | yes | none | not fired | the same |

**What this establishes.**
- With Tervin's launch arguments today, a call the runtime wants approved is refused with
  "needs approval" and nobody is asked. The flag is what makes the runtime ask Tervin.
- With the flag the runtime sends `can_use_tool` after the `PreToolUse` hooks, and the
  `PermissionRequest` hook runs beside it; with Tervin's `PermissionRequest` answered with
  nothing, the bridge's answer is the one that took effect. R14 (2.1.325) saw the same pairing.
- `auto` did not ask about `touch` in either run, so whether auto mode ever sends
  `can_use_tool` is not established by these runs.

**Not established.** `plan` and `acceptEdits` were not run; a call `auto` would ask about was
not found in two turns.

Driver (`drive.py`), as run:

```python
import json, os, subprocess, sys, time, select
mode, flag, workdir, out = sys.argv[1], sys.argv[2] == "flag", sys.argv[3], sys.argv[4]
os.makedirs(workdir, exist_ok=True)
hook = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hook.sh")
settings = os.path.join(workdir, "settings.json")
h = {"type": "command", "command": hook, "timeout": 60}
json.dump({"hooks": {"PreToolUse": [{"matcher": "*", "hooks": [h]}],
                     "PermissionRequest": [{"matcher": "*", "hooks": [h]}]}}, open(settings, "w"))
args = ["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json",
        "--verbose", "--include-hook-events", "--model", "haiku", "--permission-mode", mode,
        "--max-turns", "3", "--settings", settings]
if flag:
    args += ["--permission-prompt-tool", "stdio"]
env = {k: v for k, v in os.environ.items()
       if not (k.startswith("CLAUDE") and k != "CLAUDE_CONFIG_DIR")}
env["HOOK_LOG"] = os.path.join(workdir, "hooks.log")
log = open(out, "w")
log.write("ARGS " + json.dumps(args) + "\n")
p = subprocess.Popen(args, cwd=workdir, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                     stderr=subprocess.PIPE, text=True, bufsize=1)
def send(o):
    p.stdin.write(json.dumps(o) + "\n"); p.stdin.flush(); log.write("SENT " + json.dumps(o) + "\n")
send({"type": "control_request", "request_id": "tervin-init",
      "request": {"subtype": "initialize", "hooks": {}, "capabilities": {"canUseTool": True}}})
send({"type": "user", "message": {"role": "user", "content": [{"type": "text",
      "text": "Use the Bash tool to run exactly this command and nothing else: touch probe-201.txt"}]}})
deadline = time.time() + 150
while time.time() < deadline:
    r, _, _ = select.select([p.stdout], [], [], 1)
    if not r:
        if p.poll() is not None: break
        continue
    line = p.stdout.readline()
    if not line: break
    log.write("RECV " + line)
    try: msg = json.loads(line)
    except Exception: continue
    if msg.get("type") == "control_request" and msg["request"].get("subtype") == "can_use_tool":
        # Never approve: the probe only records that the question arrived.
        send({"type": "control_response", "response": {"subtype": "success",
              "request_id": msg["request_id"],
              "response": {"behavior": "deny", "message": "Denied by the #201 probe."}}})
    if msg.get("type") == "result":
        break
p.stdin.close()
try: p.wait(10)
except Exception: p.kill()
log.write("STDERR " + p.stderr.read() + "\n")
log.write("PROBE_EXISTS %s\n" % os.path.exists(os.path.join(workdir, "probe-201.txt")))
```
