#!/usr/bin/env python3
"""A scripted `proofmesh`, for the edit approval in `permission-gate.e2e.ts`.

It knows one repository, at `root` in the JSON file beside it, and says that `describe` is
declared on the line above any line it is asked about, that two places depend on it and that one
test runs it. The client that speaks to it, and what it does with a server that is wrong or slow,
is tested in `crates/tervin-app/src/proofmesh.rs` and `impact.rs`.
"""

import json
import os
import sys
import time

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "proofmesh.json")) as f:
    about = json.load(f)


def data(tool, arguments):
    if tool == "get_symbols_at":
        symbols = []
        for location in arguments["locations"]:
            path, line = location.rsplit(":", 1)
            symbol = {"id": "sym_m", "kind": "module", "name": path, "path": path}
            if line != "1":
                symbol.update(id="sym_d", kind="function", name="describe")
                symbol["start_line"] = int(line) - 1
            symbols.append({"location": location, "symbol": symbol})
        return {"results": symbols}
    key, n = ("dependents", 2) if tool == "analyze_impact" else ("tests", 1)
    rows = [{"name": key + str(i), "path": key + ".py", "line": i + 1} for i in range(n)]
    return {key: rows, "totals": {key: n, "executing": n}, "stopped_by": None}


if sys.argv[1] == "repo":
    print("repo_e2e  fixture  " + about["root"])
    sys.exit()

for line in sys.stdin:
    message = json.loads(line)
    if "id" not in message:
        continue
    result = {"serverInfo": {"name": "proofmesh"}}
    if message["method"] == "tools/call":
        params = message["params"]
        # Long enough for the approval to be drawn, and measured, before what it says arrives.
        time.sleep(0.5)
        result = {
            "structuredContent": {
                "snapshot": {
                    "id": "snap_e2e",
                    "repository_id": "repo_e2e",
                    "commit": about["commit"],
                    "published_at": "2999-01-01T00:00:00Z",
                },
                "data": data(params["name"], params["arguments"]),
                "limitations": ["This one is scripted."],
            }
        }
    print(json.dumps({"jsonrpc": "2.0", "id": message["id"], "result": result}), flush=True)
