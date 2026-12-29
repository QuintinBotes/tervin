import json, os, sys, threading, time

LOG = os.environ["PEER_LOG"]
STEPS = json.loads(os.environ.get("PEER_STEPS", "[]"))
OVERRIDES = json.loads(os.environ.get("PEER_OVERRIDES", "[]"))
log_lock = threading.Lock()
out_lock = threading.Lock()
cond = threading.Condition()
received = []

def log(obj):
    with log_lock:
        with open(LOG, "a") as f:
            f.write(json.dumps(obj) + "\n")

log({"argv": sys.argv[1:], "cwd": os.getcwd(),
     "env": {k: os.environ.get(k) for k in ("MUSE_NO_AUTO_UPDATE", "HOME")}})

def send(msg):
    with out_lock:
        sys.stdout.write(json.dumps(msg) + "\n")
        sys.stdout.flush()

def answer(m, p):
    if m == "initialize":
        return {"serverInfo": {"name": "muse", "version": "1.5.5"},
                "schema": {"version": 1, "fingerprint": os.environ.get("PEER_FINGERPRINT", "sha256:3021e84b1e324a9e5b68e24ad3434460aaee7c2c767f0bfe8fc862901f4b54d1")},
                "grantedCapabilities": [], "sessionDurability": "durable",
                "sandboxAvailability": "available"}
    if m in ("session/start", "session/resume"):
        # A resumed session keeps the mode it was left in, whatever the resume named (R11).
        mode = p["approvalMode"] if m == "session/start" else os.environ.get("PEER_LEFT_IN", "promptUnmatched")
        result = {"session": {"sessionId": p.get("sessionId", "s-1"),
                              "workspaceRoot": p.get("workspaceRoot", os.getcwd()),
                              "modelId": None,
                              "approvalMode": {"mode": mode, "source": "startup", "lastCommandId": None}},
                  "viewCursor": "v0"}
        if m == "session/resume":
            result["pendingRequests"] = []
        return result
    if m == "session/setApprovalMode":
        return {"commandId": p["commandId"], "status": "accepted", "applyOutcome": "completed",
                "effectiveMode": {"mode": p["mode"], "source": "approvalReconfigure",
                                  "lastCommandId": p["commandId"]}}
    if m == "turn/start":
        return {"commandId": p["commandId"], "turnId": "t-1", "status": "accepted",
                "disposition": "started", "startedNewTurn": True}
    if m == "approval/decide":
        # What the stage would do if it ran: only an approving choice runs it.
        if p["choiceId"].startswith("approve"):
            open("side-effect", "w").close()
        return {"approvalId": p["approvalId"], "commandId": p["commandId"],
                "status": "accepted", "terminal": True}
    if m == "userInput/answer":
        return {"commandId": p["commandId"], "status": "accepted", "userInputId": p["userInputId"]}
    if m == "turn/steer":
        return {"commandId": p["commandId"], "status": "accepted", "turnId": p["expectedTurnId"]}
    if m == "skill/list":
        return {"skills": []}
    if m == "hook/list":
        return {"hooks": []}
    return {}

def count(method):
    return sum(1 for r in received if r.get("method") == method)

accepted = []
RANGE = {"stream": {"kind": "session", "id": "s-1"},
         "first": {"id": "e-1", "sequence": 1}, "last": {"id": "e-1", "sequence": 1}}

def settlement(p):
    return {"jsonrpc": "2.0", "method": "userInput/settled", "params": {
        "sessionId": p["sessionId"], "userInputId": p["userInputId"], "outcome": "answered",
        "answers": p["answers"], "decidedByCommandId": p["commandId"], "clarification": None,
        "decidedAt": None, "reason": None, "sourceRange": RANGE, "viewCursor": "v8"}}

def run_steps():
    for step in STEPS:
        if "send" in step:
            send(step["send"])
        elif "wait" in step:
            with cond:
                cond.wait_for(lambda: count(step["wait"]) >= step.get("count", 1), timeout=20)
        elif "sleep" in step:
            time.sleep(step["sleep"])
        elif "late_stderr" in step:
            # A helper holding the same stderr writes this line after the host is gone (#131).
            import subprocess
            subprocess.Popen(["/bin/sh", "-c", 'sleep 0.5; echo "$0" >&2', step["late_stderr"]],
                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
        elif "exit" in step:
            # The host gone mid-turn: stdout closes with nothing after the last line sent.
            os._exit(step["exit"])
    log({"steps": "done"})

started = False
for line in sys.stdin:
    msg = json.loads(line)
    log({"recv": msg})
    m = msg.get("method")
    if m is not None and "id" in msg:
        # An override answers the first call of its method, or the `nth` when it names one.
        nth = count(m) + 1
        override = next((o for o in OVERRIDES if o["on"] == m and not o.get("used")
                         and o.get("nth", nth) == nth), None)
        if override is not None:
            override["used"] = True
            # A resumed session says its folder, as 1.5.5 does, unless the test names another.
            if m == "session/resume" and "session" in override.get("result", {}):
                override["result"]["session"].setdefault("workspaceRoot", os.getcwd())
            body = {"error": override["error"]} if "error" in override else {"result": override["result"]}
            reply = dict({"jsonrpc": "2.0", "id": msg["id"]}, **body)
        else:
            reply = {"jsonrpc": "2.0", "id": msg["id"], "result": answer(m, msg.get("params") or {})}
        if m == "userInput/answer" and override is None:
            accepted.append(msg["params"])
        # Muse settling a prompt with the first answer it accepted, once the PEER_SETTLE-th
        # answer has arrived. A later answer crossed the settlement, which goes out first.
        settle = (m == "userInput/answer" and accepted
                  and nth == int(os.environ.get("PEER_SETTLE", "0")))
        if settle and nth > 1:
            send(settlement(accepted[0]))
        if m == "session/setApprovalMode":
            time.sleep(float(os.environ.get("PEER_SLOW_MODE", "0")))
        # A model change read before the start answer is applied: the reader's side of #230.
        if m == "session/start" and os.environ.get("PEER_MODEL_FIRST"):
            send({"jsonrpc": "2.0", "method": "session/modelChanged", "params": {
                "sessionId": "s-1", "modelId": os.environ["PEER_MODEL_FIRST"], "providerId": "meta",
                "source": "client", "sourceRange": RANGE, "viewCursor": "v1"}})
        send(reply)
        if settle and nth == 1:
            send(settlement(accepted[0]))
        # Muse's own record of who decided, after a decision it accepted.
        if m == "approval/decide" and os.environ.get("PEER_RESOLVE") and override is None:
            p = msg["params"]
            send({"jsonrpc": "2.0", "method": "approval/resolved", "params": {
                "sessionId": p["sessionId"], "approvalId": p["approvalId"], "resolvedBy": "user",
                "decidedByCommandId": os.environ.get("PEER_RESOLVE_AS", p["commandId"]),
                "policyResult": "allow" if p["choiceId"].startswith("approve") else "deny",
                "decision": "approved" if p["choiceId"].startswith("approve") else "denied",
                "itemId": "i-1", "turnId": "t-1", "stageEvidence": [], "sourceRange": RANGE,
                "viewCursor": "v9"}})
    with cond:
        received.append(msg)
        cond.notify_all()
    if m in ("session/start", "session/resume") and not started:
        started = True
        threading.Thread(target=run_steps, daemon=True).start()
log({"eof": True})
