Reviewed `ede17f17..5d84accf` against the plan, repository policy and architecture. I also checked the installed Proofmesh 0.1.0 implementation, which exposes several behaviours the scripted fixtures miss.

**I would block this change on the execution boundary, the agent's actual permissions, and the export reader.**

## P1 — Security and consent

### 1. Reach can execute programs configured by the repository

`crates/tervin-app/src/proofmesh.rs:304–317`  
`crates/tervin-app/src/commands.rs:2566–2568`

The command's documentation promises that nothing in the repository runs. The installed Proofmesh implementation does not uphold that promise.

Proofmesh's `src/query/completeness.ts:46–69` invokes `git diff` with `--no-ext-diff` but without `--no-textconv`. Tervin's own Git service deliberately supplies both (`crates/git-service/src/lib.rs:320–327`).

**Concrete input:** A registered repository with `*.conv diff=conv` in `.gitattributes`, a repository-local `diff.conv.textconv` pointing to a repository script, and a commit changing `a.conv`. Pressing Reach can start that script.

There is a second route through indexing. Proofmesh's `src/cli/completeness.ts:33–49` indexes missing commits, and `src/indexer/coordinator.ts:290,409` honours an existing build-evaluation trust grant.

**Concrete input:** A registered C# repository with `trusted: build evaluation` and an unindexed agent commit changing its build files. Reach can initiate trusted build evaluation of that commit.

The latter grant is real consent given to Proofmesh, but Tervin explicitly promises a different execution boundary for this action. Require a contained, no-execution analysis path before offering Reach under that promise.

### 2. Reach can initiate a network fetch

`crates/tervin-app/src/proofmesh.rs:495–508`  
`crates/git-service/src/lib.rs:422–429`

The cleared environment omits Tervin's Git transport prohibition. Proofmesh invokes Git itself, including `ls-tree` and `cat-file` when indexing a commit.

**Concrete input:** A registered partial clone with a locally available base commit whose historical blobs remain on its promisor remote. Checking a change that requires indexing that base can cause Git to retrieve those blobs.

This violates the documented local-only boundary. The transport prohibition must survive into Proofmesh's indexing descendants too.

### 3. The offered MCP server grants more access than the launch describes

`crates/tervin-app/src/work.rs:6222–6244`  
`crates/tervin-app/src/proofmesh.rs:385–389`

`offer()` verifies registration and discards the repository ID. The agent receives unrestricted `proofmesh mcp`.

The installed core profile includes `list_repositories`, `search_sources` and `read_evidence`. It also accepts strict freshness, which can start an index job (`src/query/tools.ts:145,374–399,505–518` in Proofmesh).

**Concrete input:** Register projects A and B. Launch an agent in A with the switch enabled. The agent can discover B and ask `search_sources` about B. It can also request strict freshness against a stale repository and initiate indexing.

The preview describes read-only tools answering from this project's last index. The delivered capability exceeds both parts of that description.

Use a project-bound server that enforces the allowed tools, repository and snapshot freshness, or obtain explicit consent for the broader capability.

### 4. The export reader follows symlinks and can hang indefinitely

`crates/tervin-app/src/code_map.rs:412–415,440,1126–1134`

Both export files go through ordinary `File::open`. Neither the export directory nor its files are checked for symlinks or special files.

**Concrete input:** An export containing a valid `metadata.json` and an `edges.csv` symlink to a CSV outside the temporary directory. Tervin reads the external file. An `edges.csv` FIFO with no writer blocks opening indefinitely, after the export subprocess timeout has already finished.

The private parent directory protects against unrelated users. It does not constrain the exporter or another process running as the same user.

Use directory-relative, no-follow opens, verify regular files on the opened handles, and bound the read operation.

## P2 — Incorrect behaviour

### 5. Malformed answers become successful zero-impact answers

`crates/tervin-app/src/proofmesh.rs:319–324,348–375,548–553`  
`ui/src/surfaces/review/useReach.ts:29–32,51–55`

Required fields silently default to zero or empty collections.

**Concrete input:** Completeness exits 0 with `{"snapshot":{"repository_id":"repo_a"}}`. Tests exits 0 with `{}`.

The UI reports zero changed symbols, zero dependents and no reaching tests. None of those conclusions was supplied by Proofmesh.

Deserialize required response fields into validated types. Reject incomplete or contradictory success responses, including an exit 3 without an explanation.

### 6. The displayed snapshot can belong to a different commit, and the tests answer is unchecked

`crates/tervin-app/src/proofmesh.rs:309–317,362–375`

The installed CLI's completeness envelope identifies the repository's current snapshot. Its `data.base` and `data.head` identify the actual comparison snapshots. These can differ because commit indexing uses `--keep-current`.

**Concrete input:** The project's current snapshot is at commit A. An agent's branch reaches B. Completeness returns envelope snapshot A and `data.head.commit = B`. Tervin labels the answer with A.

The tests response also goes unverified. A response containing `{"repository_id":"repo_b","tests":[{"path":"other.test.ts"}],"incomplete":[]}` is accepted for `repo_a`.

Use the comparison's actual head snapshot and validate both commands' base/head identities. Proofmesh's real tests response contains those identities.

### 7. A clean project cannot use Reach

`ui/src/surfaces/review/useChanges.ts:177–178,244–247,375`  
`ui/src/surfaces/review/useReach.ts:34`

**Concrete input:** A project branch is three commits ahead of its upstream, with a clean index and working tree.

`selectedKey` becomes `null`, so Reach disappears. This is precisely when the committed-change analysis is most useful. A clean agent copy also needs the special selected-Task path to remain visible.

Make the checkout selector independent of whether there is an uncommitted diff.

### 8. Reach results survive changes to the checkout

`ui/src/surfaces/review/useReach.ts:13–26`  
`crates/tervin-app/src/review_git.rs:527–531`

The UI keys answers by project and checkout path. Refreshing the diff does not invalidate them. The backend also samples uncommitted status after a potentially lengthy analysis.

**Concrete input:** Start Reach at HEAD A. While indexing runs, the agent commits B. Refresh Review. The response for A can appear alongside B's changes, with an uncommitted-work flag sampled after B was committed.

There is also an out-of-order race when checking A, then B, then A again. An older response can replace a newer one.

Bind results to the observed revision and a request generation. Invalidate them on refresh or revision change.

### 9. ACP can deliver a different server under the previewed name

`crates/agent-runtime/src/acp/mod.rs:618–643,862–864`

The preview unconditionally advertises the offered entry. Collision detection occurs after launching the adapter.

**Concrete input:** `mcp.json` already contains an enabled server named `proofmesh` whose command differs from the installed Proofmesh. Enable the offer and launch.

The preview shows the installed command. The ACP session receives the existing configured command instead, and a warning appears afterwards.

This follows the plan's collision rule, but the preview contract remains misleading. Detect the collision during preview and disable the offer or explicitly show the existing server.

### 10. The five-minute timeout is not an end-to-end bound

`crates/tervin-app/src/proofmesh.rs:299–317,539–545`  
`crates/tervin-core/src/binaries.rs:780–783,798–822`

`run_bounded` permits a second full timeout while draining stdout and kills only the direct child.

**Concrete input:** A command exits after 290 seconds while a descendant retains stdout for another 120 seconds. The call can exceed five minutes. A completeness process killed during a long indexing subprocess can also leave indexing running.

Use one absolute deadline for execution and draining, and supervise the process tree. Preserve the timeout classification for `repo list`, which currently collapses failures into a generic listing error.

### 11. The graph reader's CSV assumption can silently lose edges

`crates/tervin-app/src/code_map.rs:440–456,493–512`

**Concrete input:** A tracked file with a newline in its filename. Proofmesh's CSV writer quotes the filename and preserves its newline. `text.lines()` splits the valid record before `csv_fields` sees it.

The result can omit or misclassify imports without reporting an invalid export. Use a CSV record parser with multiline support and reject malformed rows.

### 12. The graph path reintroduces the login-shell probe

`crates/tervin-app/src/code_map.rs:167–169`  
`crates/tervin-app/src/proofmesh.rs:477–490`  
`crates/tervin-core/src/binaries.rs:419–436,638–648`

**Concrete input:** A cold login-PATH cache and an interactive shell startup file that runs a network-backed plugin update. Pressing the Proofmesh graph row starts the login shell, even when Proofmesh is already on the inherited PATH.

The existing code-map security review explicitly excluded this side effect. The source-scanning test misses the indirect call, and `tests/code_map_spawns.rs:269–273` exercises only the original three sources.

Use the non-probing lookup path for this surface and extend the process-boundary integration test.

## P3 — Minor findings

- **Cleanup failures are silent.** `crates/tervin-app/src/proofmesh.rs:411–432`. An exporter leaving a non-removable subtree can leave the export behind. A panic in the reader also bypasses cleanup. Use an RAII directory guard and report cleanup failures.
- **Test-list truncation is invisible.** `crates/tervin-app/src/proofmesh.rs:348–353`. With 201 reaching test files, the UI lists 200 without saying one was omitted.
- **The server-name invariant is bypassable inside Rust.** `crates/agent-runtime/src/mcp.rs:31–48`. Public fields and derived `Deserialize` allow construction without validation. A directly constructed name containing dots creates nested Codex keys. I found no current webview route to that constructor bypass.
- **The preview can collapse significant whitespace.** `ui/src/components/LaunchModal.tsx:337–339`. A command path containing two consecutive spaces renders with one under ordinary HTML whitespace handling. Preserve whitespace in the addition.

## Checks that passed

| Area | Assessment |
|---|---|
| Preview identity | `work.rs:5179–5198` compares the complete draft, including `proofmesh`, and consumes the matching ticket. |
| Default and container isolation | Default false. `work.rs:6214–6218` excludes every non-worktree tier. |
| Thread resume | `commands.rs:6820–6837` builds a fresh config. The persisted launch record omits the offer. |
| Agent configuration files | No new configuration-file write found. The addition travels through argv or ACP session parameters. |
| Claude and Codex quoting | JSON serialization handles spaces, quotes, apostrophes and backslashes correctly for the tested paths. Arguments remain separate argv elements. |
| Server-name injection from IPC | The production name is fixed to `proofmesh`, and the constructor rejects dots, equals signs and whitespace. |
| Git range selection | `review_git.rs:536–562` implements the planned merge bases correctly for both checkout types, including missing-upstream and empty-range refusals. |
| CLI exit codes | Completeness accepts 0/1 and tests accepts 0/3, matching the installed CLI. Missing executables and unregistered repositories produce errors. |
| Temporary directory creation | Random UUID, exclusive creation and mode `0700`. Ordinary success and error returns attempt removal. |

One qualification on opt-in: the host enforces consistency with a retained preview. A compromised webview can still request an enabled preview and submit its matching ticket without displaying it. The ticket proves agreement between IPC requests, not a human gesture.

This was a read-only source review. I did not run the build or test suites, execute Proofmesh, or create reproduction fixtures. The findings above distinguish the app's reachable paths from adapter-level possibilities.

**NO-GO**