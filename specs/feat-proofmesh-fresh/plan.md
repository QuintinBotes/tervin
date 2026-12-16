# feat-proofmesh-fresh: Proofmesh's staleness, and `proofmesh watch` as a sidecar (#343)

Built on feat-proofmesh-views (Reach, the launch offer, the code-map source).

## What changes

- `crates/tervin-app/src/proofmesh_watch.rs` (new): `freshness()` reads `proofmesh status --fresh
  --json` and `proofmesh status --json` (neither starts an index) and counts the commits past the
  snapshot with Tervin's own git (`GitService::commits_since`). `Watch` runs `proofmesh watch
  <repository>` for the open project.
- Protected: three new IPC commands, `proofmesh_freshness`, `proofmesh_watch_start`,
  `proofmesh_watch_stop`. None takes a path: the project is `AppState::project_root()`.
- Protected: a sidecar process start. Spec 041's shape, without its file, consent or socket parts:
  Tervin names the program, the person presses Start, the row shows the whole command line and the
  memory budget first. Own process group; SIGTERM, then SIGKILL of the group after 3 s; ended when
  the person stops it, when `open_project` moves to another root, and at quit. Restart 1 s doubling
  to 60 s; five exits inside ten minutes stop it and say so. Its last output line is kept, cleaned.
- No network: the child gets `Program::command()`'s cleared environment with `GIT_ALLOW_PROTOCOL=""`.
- No repository programs: `GitService::repository_diff_programs` is checked before every start
  (and restart), refused with the keys named, as Reach does.
- Not `--warm` (`PROOFMESH_WARM`): Proofmesh's warm adapter is spawned detached, outlives the
  group, and would break "stopping it leaves no proofmesh process".

## UI

`ui/src/components/ProofmeshFresh.tsx`: the host's line, the sidecar's row and one Start/Stop
button, read on mount and every 30 s. Drawn under a Reach answer, in the code map's header when the
Proofmesh source is shown, and in the launch modal's Proofmesh row when it is offered.

## Left out

- Spec 041's general machinery: `.tervin/sidecars.toml`, consent, nonce, the `contribute` verb, a
  Rules evaluation of the command line (the program is Tervin's choice, not a cloned file's), and a
  Settings "Sidecars" group with the log ring.
- Re-reading after each Block that ends in a commit; the 30 s read stands in for it.
