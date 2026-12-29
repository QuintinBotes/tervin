import json, os, sys, threading, time
scenario = os.environ.get("PEER_SCENARIO", "basic")
log_path = os.environ["PEER_LOG"]

def log(text):
    with open(log_path, "a") as f:
        f.write(text + "\n")

if len(sys.argv) > 1 and sys.argv[1] == "exec":
    log("EXEC " + " ".join(sys.argv[1:]))
    print(json.dumps({"type": "thread.started", "thread_id": "exec-thread"}), flush=True)
    print(json.dumps({"type": "turn.completed"}), flush=True)
    sys.exit(0)

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

def read():
    line = sys.stdin.readline()
    if not line:
        return None
    msg = json.loads(line)
    log(json.dumps(msg, sort_keys=True))
    return msg

def note(method, params):
    send({"jsonrpc": "2.0", "method": method, "params": params})

def turn():
    note("turn/started", {"threadId": "thr_1", "turn": {"id": "turn_1", "status": "inProgress", "items": []}})
    if scenario == "script":
        threading.Thread(target=script, daemon=True).start()
        return
    if scenario in ("hold", "slow-turn", "deaf-interrupt", "steer-refused"):
        return
    hook = {"id": "h1", "eventName": "PreToolUse", "status": "running", "sourcePath": "/home/u/.codex/hooks.json"}
    if scenario == "hook-hold":
        note("hook/started", {"threadId": "thr_1", "turnId": "turn_1", "run": dict(hook, eventName="PermissionRequest")})
        return
    note("item/completed", {"threadId": "thr_1", "turnId": "turn_1", "item": {"id": "m1", "type": "agentMessage", "text": "Looking at the parser."}})
    if scenario == "hook-block":
        note("hook/started", {"threadId": "thr_1", "turnId": "turn_1", "run": hook})
        note("hook/completed", {"threadId": "thr_1", "turnId": "turn_1", "run": dict(hook, status="blocked", statusMessage="no rm here")})
    if scenario == "status-wait":
        note("thread/status/changed", {"threadId": "thr_1", "status": {"type": "active", "activeFlags": ["waitingOnApproval"]}})
        note("serverRequest/resolved", {"threadId": "thr_1", "requestId": 77})
    if scenario == "native-decline":
        note("item/completed", {"threadId": "thr_1", "turnId": "turn_1", "item": {
            "id": "c7", "type": "commandExecution", "command": "rm -rf build",
            "cwd": "/", "status": "declined"}})
    if scenario == "collab":
        note("item/completed", {"threadId": "thr_1", "turnId": "turn_1", "item": {"id": "a1", "type": "collabAgentToolCall", "tool": "spawnAgent"}})
    if scenario == "auto-review":
        # The shapes of codex-cli 0.169.0's schema (research R12).
        done = {"threadId": "thr_1", "turnId": "turn_1", "startedAtMs": 1, "completedAtMs": 2, "decisionSource": "agent"}
        note("item/autoApprovalReview/completed", dict(done, reviewId="r1", targetItemId="c3",
             action={"type": "command", "command": "cargo build", "cwd": "/w", "source": "shell"},
             review={"status": "approved", "riskLevel": "low"}))
        note("item/autoApprovalReview/completed", dict(done, reviewId="r2", targetItemId="c4",
             action={"type": "execve", "program": "/bin/rm", "argv": ["rm", "-rf", "/w/out dir"], "cwd": "/w", "source": "shell"},
             review={"status": "denied", "riskLevel": "high", "rationale": "deletes outside the task"}))
        note("item/autoApprovalReview/completed", dict(done, reviewId="r3", targetItemId=None,
             action={"type": "networkAccess", "host": "example.com", "port": 443, "protocol": "https", "target": "example.com:443"},
             review={"status": "timedOut"}))
    if scenario == "cost-total":
        note("thread/tokenUsage/updated", {"threadId": "thr_1", "turnId": "turn_1",
             "tokenUsage": {
                 "last": {"inputTokens": 10, "cachedInputTokens": 0, "outputTokens": 5},
                 "total": {"inputTokens": 120, "cachedInputTokens": 100, "outputTokens": 30},
             }})
    if scenario == "reroute":
        note("model/rerouted", {"threadId": "thr_1", "turnId": "turn_1", "fromModel": "gpt-big",
                                "toModel": "gpt-small", "reason": "highRiskCyberActivity"})
    # The inputs of spec 027's code review, round 1, as written there.
    if scenario == "reroute-blank":
        note("model/rerouted", {"threadId":"thr_1","turnId":"t1","fromModel":"gpt-big","toModel":"gpt-small","reason":"highRiskCyberActivity"})
        note("model/rerouted", {"threadId":"thr_1","turnId":"t1","fromModel":"gpt-small","toModel":"","reason":"highRiskCyberActivity"})
    if scenario == "reroute-no-from":
        note("model/rerouted", {"threadId":"thr_1","turnId":"t1","toModel":"gpt-small","reason":"highRiskCyberActivity"})
    if scenario == "auto-review-execve":
        note("item/autoApprovalReview/completed", {"threadId":"thr_1","turnId":"t1","reviewId":"r1","targetItemId":"c1","startedAtMs":1,"completedAtMs":2,"decisionSource":"agent","review":{"status":"approved"},"action":{"type":"execve","program":"/bin/rm","argv":["echo","-rf","/w/out"],"cwd":"/w","source":"shell"}})
    ask = {
        "ask-permissions": (700, "item/permissions/requestApproval", {"threadId": "thr_1", "turnId": "turn_1", "itemId": "p1", "cwd": "/",
                            "permissions": {"fileSystem": {"entries": [{"path": "/etc", "access": "write"}]}}}),
        "ask-elicitation": (701, "mcpServer/elicitation/request", {"threadId": "thr_1", "serverName": "docs", "mode": "form",
                            "message": "Which branch?", "requestedSchema": {}}),
        "ask-elicitation-flat": (703, "mcpServer/elicitation/request", {"threadId": "thr_1", "serverName": "docs", "mode": "form",
                            "message": "Which branch?", "requestedSchema": {"type": "object",
                            "properties": {"branch": {"type": "string", "title": "Branch"}, "depth": {"type": "integer"},
                                           "mode": {"type": "string", "enum": ["fast", "full"]}, "fresh": {"type": "boolean"}},
                            "required": ["branch"]}}),
        "ask-elicitation-nested": (704, "mcpServer/elicitation/request", {"threadId": "thr_1", "serverName": "docs", "mode": "form",
                            "message": "Where?", "requestedSchema": {"type": "object",
                            "properties": {"place": {"type": "object", "properties": {"x": {"type": "string"}}}}}}),
        "ask-elicitation-many": (705, "mcpServer/elicitation/request", {"threadId": "thr_1", "serverName": "docs", "mode": "form",
                            "message": "Everything?", "requestedSchema": {"type": "object",
                            "properties": {("f%d" % i): {"type": "string"} for i in range(40)}}}),
        "ask-input": (702, "item/tool/requestUserInput", {"threadId": "thr_1", "turnId": "turn_1", "itemId": "q1",
                      "questions": [{"id": "a", "question": "Which?"}]}),
    }
    if scenario in ask:
        rid, method, params = ask[scenario]
        send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
        while True:
            msg = read()
            if msg is None or msg.get("id") == rid:
                break
    if scenario == "approval":
        send({"jsonrpc": "2.0", "id": 500, "method": "item/commandExecution/requestApproval",
              "params": {"threadId": "thr_1", "turnId": "turn_1", "itemId": "c1", "startedAtMs": 0,
                         "command": "rm -rf build"}})
        while True:
            msg = read()
            if msg is None or msg.get("id") == 500:
                break
    if scenario == "odd-id":
        send({"jsonrpc": "2.0", "id": "not-a-number", "method": "item/commandExecution/requestApproval",
              "params": {"threadId": "thr_1", "turnId": "turn_1", "itemId": "c1", "startedAtMs": 0, "command": "ls"}})
        while True:
            msg = read()
            if msg is None or msg.get("id") == "not-a-number":
                break
    gate = {
        "gate": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-dup": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-other-thread": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-declined-item": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-deaf": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-hold": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-unknot": ("item/commandExecution/requestApproval", {"command": "unknot graph hubs", "kind": "command"}),
        "gate-file": ("item/fileChange/requestApproval", {"reason": "write outside"}),
        "gate-run": ("item/commandExecution/requestApproval", {"command": "touch side-effect", "kind": "command",
                     "reason": "needs to write here",
                     "availableDecisions": ["accept", "acceptForSession",
                                            {"acceptWithExecpolicyAmendment": {"execpolicy_amendment": ["touch"]}},
                                            "decline", "cancel"]}),
        "gate-net": ("item/commandExecution/requestApproval", {"command": "curl x", "kind": "command",
                                                               "networkApprovalContext": {"host": "x"}}),
    }
    if scenario in gate:
        method, extra = gate[scenario]
        params = {"threadId": "thr_1", "turnId": "turn_1", "itemId": "c9", "startedAtMs": 0}
        params.update(extra)
        if scenario == "gate-deaf":
            # Stops reading before it asks: an answer that came between the two would be
            # taken by the pipe, and nobody would learn that it was never read.
            os.close(0)
        send({"jsonrpc": "2.0", "id": 600, "method": method, "params": params})
        if scenario == "gate-deaf":
            import time
            time.sleep(10)
            sys.exit(0)
        while True:
            msg = read()
            if msg is None:
                sys.exit(0)
            if msg.get("id") == 600 and "method" not in msg:
                # The command runs only when Tervin said it may, as Codex's would.
                if scenario == "gate-run" and msg.get("result", {}).get("decision") == "accept":
                    open("side-effect", "w").close()
                break
            if "method" in msg and msg.get("id") is not None:
                # An interrupt or anything else asked meanwhile: acknowledged.
                send({"jsonrpc": "2.0", "id": msg["id"], "result": {}})
        if scenario == "gate-dup":
            send({"jsonrpc": "2.0", "id": 600, "method": method, "params": params})
            import time
            time.sleep(0.5)
        if scenario == "gate-declined-item":
            note("item/completed", {"threadId": "thr_1", "turnId": "turn_1", "item": {
                "id": "c9", "type": "commandExecution", "command": "rm -rf build",
                "cwd": "/", "status": "declined"}})
        thread = "thr_other" if scenario == "gate-other-thread" else "thr_1"
        note("serverRequest/resolved", {"threadId": thread, "requestId": 600})
    if scenario == "cwd":
        # Issue #243's input: each command names a directory of its own.
        for cid, cwd in (("c5", "/elsewhere/one"), ("c6", "/elsewhere/two")):
            item = {"id": cid, "type": "commandExecution", "command": "ls", "cwd": cwd}
            note("item/started", {"threadId": "thr_1", "turnId": "turn_1", "item": dict(item, status="inProgress")})
            note("item/completed", {"threadId": "thr_1", "turnId": "turn_1", "item": dict(item, status="completed", exitCode=0)})
    if scenario == "die":
        sys.stderr.write("error: You've hit your usage limit.\n")
        sys.stderr.flush()
        os._exit(3)
    if scenario == "die-late":
        # Issue #131: the exit was reported before the last stderr line was read. A helper
        # holding the same stderr writes the line just after this process is gone, which is
        # the order a loaded machine produced.
        import subprocess
        subprocess.Popen(["/bin/sh", "-c", "sleep 0.5; echo \"error: You've hit your usage limit.\" >&2"],
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
        os._exit(3)
    note("item/completed", {"threadId": "thr_1", "turnId": "turn_1", "item": {"id": "c2", "type": "commandExecution", "command": "cargo test", "cwd": "/", "status": "completed", "exitCode": 0, "durationMs": 5, "aggregatedOutput": "ok"}})
    note("account/somethingNew", {"x": 1})
    note("turn/completed", {"threadId": "thr_1", "turn": {"id": "turn_1", "status": "completed", "items": []}})

def script():
    """What the test wants said, when it wants it said: `say-1`, `say-2` and on, as they appear."""
    n = 1
    while True:
        path = "say-%d" % n
        if os.path.exists(path):
            with open(path) as f:
                sys.stdout.write(f.read())
            sys.stdout.flush()
            os.rename(path, "said-%d" % n)
            n += 1
        time.sleep(0.01)

while True:
    msg = read()
    if msg is None:
        break
    method, mid = msg.get("method"), msg.get("id")
    if scenario == "script" and method is None:
        # The command runs only when Tervin said it may, as Codex's would.
        if msg.get("result", {}).get("decision") == "accept":
            open("side-effect", "w").close()
        continue
    if scenario == "script" and method == "turn/steer":
        continue
    if scenario == "script" and method == "turn/start" and os.path.exists("said-1"):
        # A second turn: answered, and said to have started when the test says so.
        send({"jsonrpc": "2.0", "id": mid, "result": {"turn": {"id": "turn_2", "status": "inProgress", "items": []}}})
        continue
    if method == "initialize":
        if scenario == "mute":
            continue
        send({"jsonrpc": "2.0", "id": mid, "result": {"userAgent": "fake"}})
    elif method == "thread/read":
        tid = msg["params"]["threadId"]
        if scenario == "unreadable":
            send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32600, "message": "thread not loaded: " + tid}})
            continue
        # The directory the thread was recorded in: this one, as the OS spells it, unless
        # the scenario is a Task relaunched somewhere else.
        cwd = "/somewhere/else" if scenario == "fork-elsewhere" else os.getcwd()
        send({"jsonrpc": "2.0", "id": mid, "result": {"thread": {"id": tid, "cwd": cwd}}})
    elif method == "thread/resume":
        send({"jsonrpc": "2.0", "id": mid, "result": {"thread": {"id": msg["params"]["threadId"]}}})
    elif method == "thread/fork":
        send({"jsonrpc": "2.0", "id": mid, "result": {"thread": {"id": "thr_fork"}}})
    elif method == "thread/start":
        if scenario == "refuse-start":
            send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32000, "message": "model gpt-x is not available"}})
            continue
        wider = {"sandbox": {"type": "dangerFullAccess"}} if scenario == "wider" else {}
        send({"jsonrpc": "2.0", "id": mid, "result": {"thread": {"id": "thr_1"}, **wider}})
    elif method == "skills/list" and scenario.startswith("skills"):
        # `SkillsListResponse` of codex-cli 0.179.0's schema.
        def skill(name, enabled=True):
            return {"name": name, "description": "d", "enabled": enabled, "path": "/s/" + name, "scope": "user"}
        listed = os.path.join(os.getcwd(), "listed")
        first = not os.path.exists(listed)
        open(listed, "w").close()
        if first:
            found = [skill("pdf"), skill("docs:sheets"), skill("off", False), skill("pdf")]
        elif scenario == "skills-lost":
            send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32603, "message": "could not read"}})
            continue
        else:
            found = [skill("notes")]
        send({"jsonrpc": "2.0", "id": mid, "result": {"data": [{"cwd": msg["params"]["cwds"][0], "errors": [], "skills": found}]}})
        if first and scenario != "skills":
            note("skills/changed", {})
    elif method == "thread/compact/start":
        send({"jsonrpc": "2.0", "id": mid, "result": {}})
        if scenario == "compact-waits":
            continue
        turn_c = {"threadId": "thr_1", "turnId": "turn_c"}
        item = dict(turn_c, item={"id": "k1", "type": "contextCompaction"})
        note("turn/started", {"threadId": "thr_1", "turn": {"id": "turn_c", "status": "inProgress", "items": []}})
        note("item/started", item)
        note("item/completed", dict(item, threadId="thr_other"))
        note("item/completed", item)
        note("thread/compacted", turn_c)
        note("turn/completed", {"threadId": "thr_1", "turn": {"id": "turn_c", "status": "completed", "items": []}})
    elif method == "turn/interrupt":
        send({"jsonrpc": "2.0", "id": mid, "result": {}})
        if scenario == "hold":
            note("turn/completed", {"threadId": "thr_1", "turn": {"id": "turn_1", "status": "interrupted", "items": []}})
    elif method == "turn/steer":
        if scenario == "steer-refused":
            send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32600, "message": "cannot steer a review turn (activeTurnNotSteerable)"}})
        else:
            send({"jsonrpc": "2.0", "id": mid, "result": {"turnId": "turn_1"}})
    elif method == "turn/start":
        log("PID %d" % os.getpid())
        if scenario == "mute-turn":
            continue
        if scenario == "slow-turn":
            time.sleep(0.2)
        if scenario == "refuse-turn":
            # Worked on, and then refused with what it was sent (#1034).
            open("worked", "w").close()
            said = "rejected: " + msg["params"]["input"][0]["text"]
            send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32000, "message": said}})
            continue
        if scenario == "ask-first":
            # A server's question before the turn is acknowledged (#1034).
            send({"jsonrpc": "2.0", "id": 7, "method": "mcpServer/elicitation/request", "params": {"threadId": "thr_1", "turnId": "turn_1", "serverName": "s", "mode": "form", "message": "Which branch?", "requestedSchema": {"type": "object", "properties": {"branch": {"type": "string"}}}}})
            time.sleep(0.5)
        send({"jsonrpc": "2.0", "id": mid, "result": {"turn": {"id": "turn_1", "status": "inProgress", "items": []}}})
        if scenario == "echo-fail":
            # A failure that repeats what the turn was sent (#701).
            said = "rejected: " + msg["params"]["input"][0]["text"]
            note("error", {"error": {"message": said}})
            note("turn/completed", {"threadId": "thr_1", "turn": {"id": "turn_1", "status": "failed", "error": {"message": said}, "items": []}})
            continue
        turn()
    elif mid is not None:
        send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "no such method"}})
