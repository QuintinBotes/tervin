# feat-proofmesh-views: Proofmesh in Review, in agent launches and in the code map

Branch `feat-proofmesh-views`, cut from `origin/v3-p4-models`. Reuses #341's local, read-only
`proofmesh` client (`crates/tervin-app/src/proofmesh.rs`). Protected surfaces touched: the IPC
command surface (one new command, two new fields on an existing request and answer) and the
agent boundary (what a launched agent is given). The rules engine, the ledger, the SQLite schema
and the shell hooks are not touched.

## #340: Review shows what a change reaches

- New IPC command `proofmesh_reach(root: Option<String>)`. `root` names a checkout exactly as
  the other Review git commands take it, resolved through `review_git::checkout`, so the webview
  cannot point it at another tree.
- The change is the checkout's commits: `merge-base(HEAD, project HEAD)..HEAD` for an agent's
  copy, `merge-base(HEAD, @{upstream})..HEAD` for the project. Both commits come from git, never
  from the webview, and are checked to be hex before they reach Proofmesh's argv.
- Runs `proofmesh completeness <repo-id> <base>..<head> --json` and
  `proofmesh tests <repo-id> --changed <base>..<head> --json` against the project's main checkout
  (a Task's branch is reachable there). Environment cleared to PATH and PROOFMESH_DATA_DIR, cwd
  `/`, stdout bounded to 1 MiB, five minutes at most. The repository id comes from
  `proofmesh repo list` matched by the canonical root; an answer about another repository is
  dropped. Every string is cleaned of controls and bidi overrides and capped.
- Only on a press. Uncommitted work is said to be left out.

## #339: offered to an agent launch, per launch

- `LaunchDraft.proofmesh: bool` (default false) and `LaunchPreview.proofmesh: { available, note,
  adds }`. The draft is part of the preview identity already checked by `PendingLaunches::take`.
- Offered only for a worktree launch, when `proofmesh` resolves to an absolute path and
  `proofmesh repo list` names the project, and when the adapter declares `mcp_offer`.
- `LaunchConfig.offered_mcp: Option<OfferedServer { name, command, args }>`, set only from the
  retained preview. Claude: `--mcp-config <json>` (adds to the person's servers; no file is
  written). Codex: `-c mcp_servers.proofmesh.command=<json string>` and `.args=["mcp"]` on both
  the app-server and exec paths. ACP: one stdio entry in `session/new`'s `mcpServers`, left out
  with a warning if `mcp.json` already has a server of that name. `args` is `["mcp"]`, which is
  Proofmesh's `core` read profile.
- The preview shows the exact addition (`adds`) word for word.

## #345: Proofmesh's snapshot as a code-map source

- `CodeMapSource::Proofmesh` on the existing `code_map_read(source)` command. On a press,
  `proofmesh export <repo-id> --format csv --out <tempdir>/export`; `code_map.rs` reads
  `metadata.json` and `edges.csv` bounded, as data, and the temporary directory is removed.
  Only `imports` edges Proofmesh resolved between two repository files are drawn.
