# Review gate: spec 020, Review Voice inside Tervin

**Written**: 2026-11-19 (T003), on branch `wave-5-020-review-voice` cut from `origin/v3-p4-models`
at `aaad4352`; amended after round 1 the same day. Every `file:line` below was read on that branch
that day, or in the review-voice 1.27.0 bundle at
`~/.claude-work/plugins/cache/review-voice/review-voice/1.27.0/`. **Blocked**: every `[REVIEW]` task, now DEFERRED in tasks.md. Round 3's brief:
`docs/superpowers/plans/2026-11-19-020-review-brief-round3.txt`.

**Briefs**: round 1 `docs/superpowers/plans/2026-11-19-020-review-brief.txt`, round 2
`docs/superpowers/plans/2026-11-19-020-review-brief-round2.txt`, each run with `codex exec --sandbox
read-only` (allowed by the owner on 2026-11-14). Verdicts, verbatim: `reviews/round<N>.md`.

**Status.** Round 1 ([reviews/round1.md](reviews/round1.md)) read five commands and found NO-GO for
all five: four P1 and nine P2 findings. Round 2 reads A and B alone, amended for every finding that
touches them. C, D and E are taken out after round 1 (next section) rather than given the mechanism
their findings ask for. Round 2 ([reviews/round2.md](reviews/round2.md)) found NO-GO for A
and B: eight P2 findings. Round 3 reads them amended (section "Round 3"), with `policy rollback`
taken out of B, because two of round 2's findings show that review-voice's `--scope` cannot name a
row exactly and its rollback cannot be bound to the row a person saw. Round 3
([reviews/round3.md](reviews/round3.md)), the last, found NO-GO for A and B again: no P1, seven new P2
findings and three of round 2's still open. **A and B are taken out** (section "Taken out after round
3"), so nothing of this gate is built. The host half as round 3 read it is commit `19098f64`, removed
in `e6b1ccfa`.

## Taken out after round 3

| Command | Round 3 findings that stop it | What would unblock it |
|---|---|---|
| A `review_voice_status` | P2 1: a quit between `spawn` and the pid's registration leaves a child the exit sweep never sees, and nothing stops a later spawn after the sweep. P2 2: a hard NFS mount under the data directory holds `canonicalize` and the wait after `SIGKILL`, and the press with them. P2 3: a bundle path with `..` through a link is fingerprinted at one file and run from another by Node. P2 4: with `HOME` holding `..` through a link, Tervin's canonical default store differs from the one review-voice joins lexically. P2 5: Save ran the read, which can migrate the store without the read's press. P2 6: `policy show` drops zero-width characters from scope keys, so two scopes display alike, and a row with `provenance` null breaks the group. Round 2's P2 4 (a store moved between `status` and `policy show`) and P2 7 (a replaced bundle's valid output still drawn) remain open | an existing-only, read-only store open in review-voice; a supervisor that owns spawn admission and the bound through the app's exit; resolving, fingerprinting and running one canonical bundle path; review-voice's own default store selection reproduced exactly; a lossless scope label in `policy show` |
| B `review_voice_policy` | The shared findings above, and P2 7: a stale Approve on a version the person approved and then superseded in a terminal re-activates it, because review-voice 1.27.0's `policy approve` does not check that the version is still pending, and prints `Approved policy version 1.` | `policy approve` checking "still pending" inside its activation transaction, in review-voice; then A's changes |

Round 3 closed round 2's findings 1 (the login shell), 2 (an exit past 255, a late overflow), 5 (the
inherited environment), 6 (rollback's scope) and 8 (two calibrations from Tervin), and judged the
`setsid` descendant and a store moved before a single open to be P3. Those parts of the design are
sound and are kept here for when the command returns.

## Taken out after round 1

The rule for a review that does not converge is to take a command out rather than add mechanism.
E's findings each ask for more of it, and three of them ask for a change in review-voice that Tervin
cannot make; C and D have no caller without E. Their tasks are DEFERRED in tasks.md with these
findings, and the code written for them before round 1 (argv builders, the report parser, the
consent text, the Ledger Run) is removed from the tree rather than left with nothing calling it.

| Command | Round 1 findings that stop it | What would unblock it |
|---|---|---|
| E `review_voice_run` (US1 on a branch, with F, G, H) | P1 7: `confined_to_project` accepts a subdirectory whose git top level is a parent the project does not hold (the same lookup in `git_diff` is pre-existing and already filed, #270). P1 8: the sheet's text can match two snapshots (HEAD moved, a same-size convention edit), a nested `AGENTS.md` under a changed directory is missing from `conventions --ref` without `--files`, and review-voice 1.27.0 reads `base...HEAD` and samples HEAD separately, so a move and return between the two is not caught. P1 9: the agents can also read the merge-base copies of changed files, their recent commit subjects, the manifest and the symbol context; `REVIEW_VOICE_CLAUDE_BIN` picks another program and `ANTHROPIC_API_KEY` another account. P1 10: a partial clone can fetch from a remote while the sheet is built; P2: a configured `diff.<driver>.textconv` runs during the diff. P2 3: the 45-minute bound and the one-per-checkout set end when Tervin quits while the review does not. P2 12: the ending's copy ("nothing recorded", "HEAD moved during the review") claims more than the process showed. P2 13: a twelfth outbound row overruns the SECURITY.md test's numerals | A `--head <sha>` (or a review of a commit rather than of HEAD) in review-voice, so the snapshot cannot move; a read-only, offline preflight for conventions with the review's own file selection; a supervisor that owns the bound past Tervin's own exit. Each is a change outside this repository or a mechanism larger than this wave's |
| D `review_voice_explain` | P2 4: `explain` opens the store through `openDatabase`, which creates and migrates it before looking for the run. P2 6: `explain --json` pairs scores with candidate ids and findings with `rv_` ids, and nothing in it joins the two, so a Why panel would have to guess which score explains `rv_01` | an explicit finding-to-score pairing in review-voice's `explain --json`; and a caller, which only E gives it |
| C `review_voice_feedback` | None of its own: round 1 found its argv holds ("C preserves argument boundaries and targets the explicit run and finding"). P2 11: with a relative `REVIEW_VOICE_DATA_DIR`, E and C would open different stores | a caller: the finding rows E draws. Built with E |

## Round 3's design: A and B as amended after round 2

What round 3 read. The design of round 2 below stands except where this section changes it. It was
built, in `crates/tervin-app/src/review_voice.rs`, and held by its unit tests and by
`crates/tervin-app/tests/review_voice_store.rs` on the real 1.27.0 bundle (commit `19098f64`), and
taken out after round 3 (`e6b1ccfa`).

| Round 2 finding | Change |
|---|---|
| 1, a login shell through `search_dirs()` | Gone: the child's `PATH` is the constant `/var/empty`, and nothing in the module calls `search_dirs` or `locate`. `node` is still `locate_cached`, which starts no shell. |
| 5, inherited `GIT_DIR`, `NODE_OPTIONS` | The child's environment is cleared (`env_clear`) and rebuilt from four names: `PATH=/var/empty`, `HOME` and `TMPDIR` as Tervin has them, and `REVIEW_VOICE_DATA_DIR` (`child_env`). With no `git` on its `PATH`, review-voice's `repositoryRoot` throws, so `status` and `calibrate` read no repository configuration whatever Tervin's environment holds; `the_childs_environment_is_rebuilt_from_four_names_and_no_more` runs a child that prints its environment. |
| 2, an exit past 255; a late overflow | The exit is `waitid`'s whole `si_status` when `si_code` is `CLD_EXITED`, read without reaping (`exit_status`), never the low byte. A stdout past 32 MiB is refused on every path, the drain after exit included, and sets `problem`, which `resolve_with` and the interface both treat as "not an answer". |
| 3, a child that leaves its group; quitting Tervin; "stopped" when the signal missed | After the group signals, the leader is sent `SIGKILL` by its own pid (still unreaped, so still ours), and its ending is then waited for, which `SIGKILL` makes finite. Every unreaped child is in a process-wide list, and `review_voice::stop_all` is called from the app's `RunEvent::Exit` beside `forwards_stop_all` (`lib.rs:1386`), wired in the same commit as the commands. "Stopped" is set only when `killpg(SIGTERM)` reached a group. Not closed, and said here: a descendant that makes its own session (`setsid`) is out of any group Tervin can name; its pipes cannot hold the call (each drain waits 5 s at most). |
| 4, two paths for one store; creation in a race; one sentence for two failures | `data_dir` canonicalises the directory and the child is given that path, so Node's lexical `path.join` and the filesystem name one file (`the_data_dir_is_canonical_and_a_relative_one_is_refused` builds the `link/../voice` case). A missing file and an unreadable one have different sentences (`store_present`, `symlink_metadata`). **A runs only on a press**, "Read review-voice's store", never on the group opening, so the schema migration every review-voice command runs is behind an explicit action, as round 2 asked. Not closed: a store file moved away between Tervin's check and review-voice's open is created again by review-voice's `openDatabase`; that needs an open that refuses to create, in review-voice. |
| 6, `--scope` cannot name a row exactly | **Roll back is taken out**: `PolicyRequest` has two arms, `calibrate` and `approve`, and `rollback_is_not_a_request_the_host_accepts` holds that the third does not deserialize. Approve names a version by its `policyId`, which is exact. |
| 7, the bundle replaced after its probe; a stale row | `Bundle` keeps the probed file's device, inode, size and modification time, and every spawn compares them afterwards: a difference sets `problem` ("changed while this ran, so what it printed may not be review-voice <version>'s"). The stale-row half was rollback's. |
| 8, two calibrations at once | One review-voice command at a time from Tervin (`STORE_LOCK`, held across A's two spawns and B's one). A `calibrate` from another process at the same moment is review-voice's own race, listed for the owner; after every press the interface reads the store again, so what the rows show is what review-voice committed, and an exit 1 is drawn in its words. |
| 9, P3 | The request is validated before `resolve` runs `--version` (`a_malformed_id_is_refused_before_anything_is_spawned_version_included`); a cut stderr says `[the start of stderr was cut]`; invalid UTF-8 is drawn with the replacement character and is not otherwise marked. |

## Round 2's design

### Round 2: what is under review

| Item | Command | Spawns (after the bundle path) | When |
|---|---|---|---|
| A | `review_voice_status()` | `--version`, `status`, `policy show` | the Review Voice group in Settings opening on a press, and after each press inside it |
| B | `review_voice_policy(request)` | `calibrate` / `policy approve <id>` / `policy rollback <n> --scope <s>` | a press of Propose rules, Approve or Roll back |

Neither reaches the network: `status`, `policy` and `calibrate` read and write review-voice's own
SQLite store and nothing else (`cli/status.ts`, `cli/policy.ts`, `cli/calibrate.ts`). No new outbound
site, no Ledger moment, no consent record. Both are US6 (`spec.md`, "The voice's policies in
Settings"), and their one caller is the Settings group, which lands in the same commit.

### Shared by A and B, amended for round 1's findings 1, 2, 4, 11 and 3's drain

All in `crates/tervin-app/src/review_voice.rs`.

1. **node, without a login shell (finding 1).** `binaries::locate_cached("node", now + 2 s)`
   (`binaries.rs:511`), the lookup `providers.rs:105` uses: it never starts a shell, answers from the
   inherited PATH and the login PATH the app's startup already primed (`agent-runtime/src/
   registry.rs:425`), and says `Unproven` with "could not check in time" past its deadline. `None`
   (the login PATH is not read yet) answers "Tervin has not finished reading your login shell's PATH,
   so it has not looked for node; open this again in a moment", and nothing is spawned. `NotInstalled`
   and `Unproven` are `Located::note`. A path that is not absolute (a relative PATH entry) is refused
   with its own sentence.
2. **The child's PATH (finding 1).** `binaries::search_dirs()` with every entry that is not absolute
   dropped, in the order `locate` searches (inherited, then login), so the `node` resolved and the PATH
   it runs under agree. Only `calibrate` uses it, to ask `git` whether its directory is a repository.
3. **The bundle** is the `kv` value `review_voice.bundle`: an absolute path to a regular file named
   `review-voice.mjs`. Unchanged from round 1, which found it adequate (its list, item 1).
4. **The version (finding 2).** `node <bundle> --version`, bounded at 10 s, is accepted only when it
   exited 0, was not stopped, did not overflow, and its whole trimmed stdout is `MAJOR.MINOR.PATCH`
   at least 1.27.0. Anything else is refused with what review-voice printed, and nothing else spawns.
5. **One store, named once (finding 11).** Tervin resolves the data directory once per command:
   `REVIEW_VOICE_DATA_DIR` from its own environment when it is set and absolute; refused with a
   sentence when it is set and relative ("Tervin cannot tell which directory a relative path means");
   else `~/Library/Application Support/review-voice`, review-voice's own macOS default
   (`store/paths.ts:10-17`). Every child gets `REVIEW_VOICE_DATA_DIR` set to that absolute directory,
   so the store Tervin checked is the store each verb opens, whatever its working directory.
6. **No store is created (finding 4).** Before any verb but `--version`, Tervin checks that
   `<data dir>/review-voice.db` is a regular file. Absent: A answers "review-voice has no store at
   <path>; /review-voice:init creates one" (the spec's own sentence) and B refuses with it; nothing
   is spawned. On an existing store, review-voice's `openDatabase` runs its `migrate`, which only adds
   tables and columns up to the bundle's own schema (`store/db.ts:296-315`; one step drops the retired
   `sync_state`), and an older review-voice opening that store afterwards runs no step, because its
   loop runs only while its own count is higher. So A changes no finding, feedback or policy; it can
   bring the store's schema to the bundle's, as the person's own `/review-voice:status` does. The
   Settings group says it opens review-voice's store, not that it reads a file untouched.
7. **No repository's configuration (round 1's finding 11, second half).** A and B run with the
   filesystem root `/` as their working directory, which is no git checkout, so `calibrate`'s
   `repositoryRoot(process.cwd())` throws and it reads no `.review-voice/config.yaml`
   (`cli/calibrate.ts:15-22`, "Not in a repository: no owner login"), and `status` asks the same `repositoryRoot` and so reads none either (`cli/status.ts:22-35`).
   The consequence is review-voice's own: without `identity.owner_reviewer`, the owner's GitHub
   thread replies count as review history rather than owner signals, while the owner's explicit
   `feedback` still counts as the owner's. The Settings group says this in one line.
8. **The child.** `Command::new(<absolute node>)`, `[bundle, ...argv]`, its own process group
   (`process_group(0)`), stdin null, the five `REVIEW_VOICE_*` variables of round 1 removed
   (`CONFIG`, `CONFIG_SOURCE`, `AGENT_RUNNER`, `FAKE_AGENTS`, `NO_COMMANDS`) and `REVIEW_VOICE_CLAUDE_BIN`
   with them, `REVIEW_VOICE_DATA_DIR` set as in 5.
9. **The bound, and the drains (finding 3, its second half).** 10 s for `--version`, 30 s for every
   other spawn. Past it: `SIGTERM` to the group, up to 10 s, `SIGKILL` to the group, and the child
   reaped. Tervin watches for the leader's exit with `waitid(..., WNOWAIT)` and reaps it only after
   its last signal to the group, so the group id it signals cannot have passed to another process;
   after a normal exit too, one `SIGKILL` to the group ends anything review-voice left in it. Both pipes are read on their own threads and each reader is waited for at most 5 s after
   the child is gone; a reader still blocked then (a descendant outside the group holding the pipe)
   is abandoned, its thread left to end with the pipe, and the answer says the output may be cut.
   stdout is read up to 32 MiB (one byte past stops the group); stderr keeps its last 16 KiB.
10. **The ending (finding 12, as it applies here).** The answer carries the observed exit code
    whenever one was observed, a stop included (a handled SIGTERM exits 143), `stoppedAfterSecs` when
    Tervin sent the signal, and nothing more: Tervin does not say whether review-voice committed
    anything before it stopped. A refusal (exit 1 or 2) is review-voice's stderr, verbatim.

### A. `review_voice_status()`

No arguments. Returns `{ bundle | absent: sentence, dataDir, store: present | absent sentence,
status: Output?, policies: Output? }`. `status` is drawn line by line verbatim; `policy show` is
parsed only as `{ policies: [...] }` and every field drawn is review-voice's.

### B. `review_voice_policy(request)` (finding 5 and the P3 on calibrate's copy)

`request` is `{ kind: "calibrate" }`, `{ kind: "approve", policyId }` or `{ kind: "rollback", version,
scope }`. Before any spawn: `policyId` a lowercase UUID; `version` 1 to 2^31-1; `scope` exactly
`global`, or `path:` followed by a glob of 1 to 512 bytes with no NUL that equals its own trim, so
review-voice's `value.slice(5).trim()` (`cli/policy.ts:12-20`) cannot turn it into another scope's key.
The interface builds `scope` only from a `policy show` row whose `scopeType` is `path` and whose
`scopeKey` equals its trim, or whose `scopeType` is `global` and `scopeKey` is `owner` (what
`--scope global` means, `GLOBAL_SCOPE`); any other row has no Roll back and says why. Approve is
drawn on a row whose `active` is false and `approvedAt` null; Roll back on a row whose `approvedAt`
is set and `active` is false. `calibrate` runs only on the Propose rules press, never on opening:
it stores a pending version per scope every run (`calibrate --help`). Its answer is drawn from what it
printed: "stored as pending v<version> (<scope>)" for each entry of its `policies[]`, each `blocked[]`
entry with its `blockedBecause`, or its `note` when there is no proposal; nothing says a version was
stored unless `policies[]` names it.

## What could go wrong, round 2

1. **A Settings value names a program**: round 1 found this adequate.
2. **A press on Approve for a version below review-voice's bar**: review-voice refuses (exit 1) and
   names each rule's `blockedBecause`; Tervin draws it and never relaxes the bar.
3. **Two presses at once**: each is one short SQLite transaction in review-voice, which opens its
   store in WAL mode; two Tervin presses are two review-voice commands, as two terminal commands are.
4. **A store migrated by a newer bundle**: item 6 above.
5. **The bundle is replaced between opening and a press**: every command reads the version again.

## Round 1's design, as reviewed

Kept as the record of what round 1 read. Items C, D and E, with F, G and H, are taken out (above); A and B are superseded by the round 2 section.

### What was under review

Five IPC commands, one new outbound call site, one new Ledger moment and one consent record. They
let the Review surface ask review-voice, a separate Node program the owner wrote and installs as a
Claude Code plugin, to review a change set's commits, and let the person teach it from the result.

| Item | Command | Spawns (after the bundle path) | Reaches |
|---|---|---|---|
| A | `review_voice_status()` | `--version`, `status`, `policy show` | review-voice's local store, read |
| B | `review_voice_policy(request)` | `calibrate` / `policy approve <id>` / `policy rollback <n> --scope <s>` | the local store, written |
| C | `review_voice_feedback(runId, findingId, action, reason?, replacement?)` | `feedback <run>:<rv_NN> <action> [--reason R] [--replacement P]` | the local store, written |
| D | `review_voice_explain(runId)` | `explain --run <id> --json` | the local store, read |
| E | `review_voice_run(root?, base, consent?)` | `conventions --ref <merge base>`, then `review --base <sha> --mode auto --expect-head <sha> --json` | Claude, through `claude -p` |
| F | The outbound row for E in `nothing_leaves_this_machine.rs` and SECURITY.md | | |
| G | E's Ledger Run, the fifth moment in `ledger.rs`'s header | | |
| H | E's consent record | | |

Not under review and not built: `--pr`, `post`, `post-check`, `reply`, `queue`, `watch`, `sync`,
`outcomes`, `purge`, `decline`. No command takes a path to a program, a data directory or a config.

### Shared by every command: resolution and the spawn

All in a new `crates/tervin-app/src/review_voice.rs`.

1. **node** is `tervin_core::binaries::locate("node")` (`binaries.rs:233`). `NotInstalled` and
   `Unproven` are answered with `Located::note` (`binaries.rs:130`), and nothing is spawned.
2. **The bundle** is the `kv` value `review_voice.bundle`, read by the host from its own store
   (`Store::kv_get`), which Settings writes through the existing `settings_set`. It must be an
   absolute path to a regular file named `review-voice.mjs` (symlinks followed, as `metadata` does).
   Unset, relative, missing or misnamed: a sentence naming the path, and nothing is spawned.
3. **The version** is `node <bundle> --version`, bounded at 10 s. Its trimmed stdout must be
   `MAJOR.MINOR.PATCH` and at least `MIN_VERSION = 1.27.0`, the first version with `review --base` and
   the one every test ran; otherwise "install review-voice 1.27.0 or newer", and nothing else spawns.
   This runs on every command, so a bundle swapped between two presses is read again.
4. **The child**: `Command::new(<node absolute path>)`, args `[bundle, ...argv]`, its own process
   group (`CommandExt::process_group(0)`), stdin null, stdout and stderr piped and drained on their
   own threads. The environment is Tervin's own with four variables removed:
   `REVIEW_VOICE_CONFIG`, `REVIEW_VOICE_CONFIG_SOURCE`, `REVIEW_VOICE_AGENT_RUNNER`,
   `REVIEW_VOICE_FAKE_AGENTS`, and `REVIEW_VOICE_NO_COMMANDS` removed and then set to `1` on E's
   `review`. `PATH` is set to `binaries::search_dirs()` joined (`binaries.rs:187`), the inherited PATH
   and then the login shell's, so review-voice finds `git` and `claude` as the person's own shell
   would. `REVIEW_VOICE_DATA_DIR` is passed through untouched and never set by Tervin, so the voice is
   the person's own store. Tests add variables through a parameter of the spawn function that no
   command passes; a source scan holds that `commands.rs` names none of these variables.
5. **The bound**: 10 s for `--version`, 30 s for every other spawn but E's `review`, and 45 minutes
   for that, review-voice's own `watch.review_timeout` default. Past it, `SIGTERM` to the process
   group, then `SIGKILL` to the group 10 s later, which is what `watch` does to a review
   (`help.ts:913-914`). The answer then says "stopped after <bound>; nothing recorded" and carries no
   exit code, because none was observed.
6. **Output bounds**: stdout is read up to 32 MiB (an `explain --json` of a large run is the largest
   answer; one byte past ends the read and kills the group); stderr keeps its last 16 KiB.
7. **Working directory**: A to D run in the person's home directory, not in a project, so no
   repository's `.review-voice/config.yaml` is read by them (`calibrate` and `status` read the config
   at their working directory: `calibrate --help`). E runs in the change set's checkout (below).
8. **Answers are review-voice's words.** Every command returns the exit code (or none, when stopped),
   stdout and the stderr tail; a refusal (exit 1 or 2) is drawn verbatim. JSON is parsed only where
   review-voice documents JSON (`policy show`, `calibrate`, `explain --json`, `review --json`).

### A. `review_voice_status()`

No arguments. Returns `{ ready: { node, bundle, version } | absent: sentence, status: Output?,
policies: Output? }`. `status` is text and drawn line by line verbatim; `policy show` is
`{ policies: [...] }`. Read on Settings' Review Voice group opening and after each press there.

### B. `review_voice_policy(request)`

`request` is one of `{ kind: "calibrate" }`, `{ kind: "approve", policyId }`, `{ kind: "rollback",
version, scope }`. Validated before any spawn: `policyId` is a lowercase UUID (36 characters of
`[0-9a-f-]` in the 8-4-4-4-12 shape), `version` a positive integer below 2^31, `scope` `global` or
`path:<glob>` with a non-empty glob of at most 512 bytes and no NUL. `calibrate` stores a new pending
version every time it runs (`calibrate --help`: "stores one pending policy version per scope"), so it
is spawned only from a press of "Propose rules", never on open. `approve` is review-voice's own gate:
it refuses (exit 1) a version with a rule below its bar, and Tervin draws that refusal and never
relaxes the bar. Rows draw `active`, `version`, `scopeType:scopeKey`, and per provenance entry the
`rule`, `evidence.ownerSignals`, `evidence.contradictingSignals`, `confidence`, `evidence.eventIds`
and `blockedBecause`, all verbatim from `policy show`.

### C. `review_voice_feedback(runId, findingId, action, reason?, replacement?)`

`runId` a lowercase UUID; `findingId` `rv_` and 1 to 6 digits; `action` one of the seven
`FEEDBACK_ACTIONS` (`keep, dismiss, rewrite, raise_severity, lower_severity, repo_specific,
never_flag`), mirrored once in `review_voice.rs` and checked against the bundle's own refusal of an
eighth word by test. `reason` and `replacement`: at most 2,000 bytes, no NUL, and not beginning with
`-` (review-voice's `flag()` reads the next argv entry and drops one that begins with `--`,
`cli/shared.ts:147-152`, so such a value would vanish silently). `replacement` only with `rewrite`,
and `rewrite` refuses an empty `replacement` before any spawn. One press is one process; the store's
upsert on `(review_run_id, finding_id, action)` (`store/feedback.ts`) makes a second press of one
action update the first. The row then shows review-voice's line, "Recorded <action> for <id>.", with
"in review-voice's store", never "learned".

### D. `review_voice_explain(runId)`

`runId` as in C. `explain --run <id> --json`; a stdout that is not JSON is returned as text (the
empty store prints `No review has been recorded yet.` and exits 0). The Why panel draws, for the
finding's `findingId`, its score entry's `severity.severity`, `severity.requested`,
`severity.reason`, `severity.reach.reach` and `confidenceSource`, and every `held[]` entry with its
`verdict` and `reason`, so what the run held back is visible.

### E. `review_voice_run(root?, base, consent?)`

1. `root` is `confined_to_project` (`commands.rs:11712`): the project, or a Thread worktree this
   process holds. The checkout is its git repository root (`GitService::repo_root`).
2. `base` is text from a Field: 1 to 256 bytes, no NUL, no control character, no whitespace, not
   beginning with `-`. `head = resolve_commit(repo, "HEAD")` and `base_sha = resolve_commit(repo,
   base)` (`git-service/src/lib.rs:478`, `rev-parse --verify --end-of-options <ref>^{commit}`), and a
   new `GitService::merge_base(repo, base_sha, head)` (`git merge-base`); with no merge base the
   base commit itself is used, which is what review-voice does (`review/driver.ts:266-276`).
3. **One review per checkout at a time**: a process-wide set of the canonical checkout paths with a
   review running; a second press on the same checkout answers "A review of this checkout is already
   running" and spawns nothing. The entry is removed when the spawn returns, by a guard's `Drop`.
4. **What the sheet shows**: `conventions --ref <merge base>`, bounded at 30 s, run in the checkout.
   Tervin composes the consent text from its `documents[].path` and `.bytes` and these fixed
   sentences: the review-voice version; that it reviews the commits on HEAD against their merge base
   with `<base>` and not uncommitted files; that it sends to Claude through Claude Code (`claude -p`),
   billed to the person's Claude session, the diff of those commits, the listed convention files at
   the merge base, and bounded redacted precedent from review-voice's own store; that its agents may
   read any file of the checkout at HEAD with Read, Grep and Glob and what they read goes to Claude
   too; that its agents run outside Tervin Rules under review-voice's own confinement; that the
   repository's own commands are not run (`REVIEW_VOICE_NO_COMMANDS=1`). No sha is in the text, so a
   new commit does not ask again; a changed list of files or sizes, or a new version, does.
5. **Consent** (H): digest = SHA-256 of that text. The `kv` key is `review-voice-consent:<canonical
   project root>`, holding `{ digest, at }` in the shape `ConsentRecord` has (`state.rs:2093`). If the
   stored digest equals the digest now: proceed. Else, if the call's `consent` equals the digest now
   (the sheet showing exactly this text was answered): record it and proceed. Else: answer
   `needsConsent { text, digest, stale }` and spawn nothing more.
6. **The review**: `review --base <base_sha> --mode auto --expect-head <head> --json`, in the
   checkout, `REVIEW_VOICE_NO_COMMANDS=1`, bounded at 45 minutes. `--base` is given the resolved sha
   so the base cannot move between the sheet and the run; `--expect-head` makes review-voice exit 3
   if HEAD is not that commit at the start or before it records (`driver.ts:1577`). No `--pr`,
   `--post`, `--out` or `--config`. `--repository` is not passed, so review-voice reads the origin
   remote, as its own slash command does.
7. **The answer**: `{ exit?, wallMs, stoppedAfter?, report?, stderrTail }`. `report` is the stdout
   parsed as review-voice's `ReviewReport` (`review/driver.ts:111-140`): `runId`, `head`, `findings[{
   findingId, severity, path, line, text, category?}]`, `held[{path, line, verdict, reason, severity,
   text}]`, `failure?{code, stage, reasons}`, `costUsd`, `seconds`, `notes`, all verbatim. Exit 3 is
   drawn as "HEAD moved during the review"; a `failure` draws its reasons and no finding row; a report
   with no findings draws review-voice's own `No actionable findings.` with its run id, never "clean".
8. **The Ledger Run** (G): appended once, after the process ends or is stopped: `Actor::Human`,
   `intent` the command line (node, the bundle and the argv, a word with a space in single quotes),
   `cwd` the checkout, `repo_root` the project, `worktree` the checkout when it is a Thread worktree,
   `exit_code` observed or `None`, `outcome` `Ok` on 0, `Interrupted` when stopped at the bound,
   `Failed` otherwise, `gate: Ungated` (the press is the consent; no rule asked), no `thread_id`,
   `task_id` or `spec_hash`. `ledger.rs`'s header gains it as the fifth moment. The `conventions`
   read is not a Run: it reaches nothing and changes nothing.

### F. The outbound row

`OUTBOUND_CONSTRUCTS` gains `REVIEW_VOICE_SENDS`, the name of the one constant in
`review_voice.rs` holding the verb `"review"`, because the spawn itself is `Command::new(&node)` and
has no scannable shape (`nothing_leaves_this_machine.rs` says so of runtime-assembled spawns).
`OUTBOUND` gains `crates/tervin-app/src/review_voice.rs`: reaches Anthropic through the person's own
`claude`, started by review-voice, only after the sheet; carries the diff of HEAD against the merge
base, the convention files listed on the sheet, bounded redacted precedent, and the files of the
checkout its agents read. A new test, `review_voice_spawns_no_verb_tervin_must_not`, scans
`review_voice.rs` for `post`, `reply`, `queue`, `watch`, `sync`, `outcomes`, `purge`, `decline`,
`--pr` and `--post` as quoted literals outside one `NEVER_SPAWNED` constant. SECURITY.md's table gains
the row and its count becomes Twelve.

### What could go wrong, and the answer in this design

1. **A Settings value names a program.** The bundle path is a file Tervin hands to `node`, so whoever
   can write `review_voice.bundle` chooses code Tervin runs. Only `settings_set` writes it, and only
   the webview calls that; the same command already writes every other kv row, consent records
   included (`commands.rs:7968`), so this adds no new writer. The row in Settings shows the path.
2. **Consent forged through `settings_set`.** Same writer, same answer: the webview is Tervin's own
   interface. Noted, not mitigated; the `.tervin/` consent has the same property today.
3. **The text shown is not what is sent.** The conventions are read at the same merge base review-voice
   computes from the same two commits, and `--expect-head` stops a review whose HEAD moved. The diff
   itself is not shown, only described; the agents' reads are described, not listed.
4. **A review that never ends** spends the person's quota: bounded at 45 minutes, then the group.
   No cancel button in this wave; quitting Tervin does not stop a running review (the child is in its
   own group and is not killed on exit), and the Settings group says so.
5. **A bundle that prints without end**: the 32 MiB read bound.
6. **Two presses**: the per-checkout single-flight set.
7. **A ref that is an option**: refused before git sees it, and `--end-of-options` besides.
8. **A repository's `.review-voice/config.yaml`**: E's review reads the merge base's copy, as
   review-voice always does, but its commands are off (`REVIEW_VOICE_NO_COMMANDS=1`), and its
   `runners:` block is honoured only from `--config` or an operator `REVIEW_VOICE_CONFIG`
   (`review --help`), both of which Tervin removes. A to D read no repository config at all.
9. **`REVIEW_VOICE_FAKE_AGENTS` in Tervin's own environment** would make reviews canned: removed from
   the child's environment by every spawn.

## For the owner: changes in review-voice (T031)

What the commands taken out need before a review could pass them, each a change in
`~/Projects/review-voice` rather than here, with the round that asked for it:

1. **A review of a named commit**: `review --base <ref> --head <sha>`, or the diff read from the
   commit `--expect-head` names rather than from `base...HEAD`, so a HEAD that moves and comes back
   between the two reads cannot change what is reviewed (round 1, P1 8).
2. **An existing-only, read-only store open** for `status`, `policy show` and `explain`: no
   `mkdir`, no create, no migration, and a defined answer when there is no store (round 1, P2 4;
   round 2, P2 4).
3. **An explicit finding-to-score pairing in `explain --json`**: today `scores[]` is keyed by
   candidate id and `findings[]` by `rv_` id, and nothing joins the two (round 1, P2 6).
4. **`policy rollback --id <policyId>`**, checked and applied in one transaction: `--scope` is trimmed
   and `policy show` passes keys through `terminalSafeDeep`, so a scope cannot always be named
   exactly from what is shown (round 2, P2 6 and 7). The same `terminalSafeDeep` makes two scope keys
   that differ by a zero-width character display alike, so a row cannot be labelled losslessly
   (round 3, P2 6).
4a. **`policy approve` that refuses a version that is not pending**, checked inside the activation
   transaction: today approving an approved, superseded version re-activates it and prints
   `Approved policy version <n>.`, which is a rollback under another name (round 3, P2 7).
5. **`calibrate`'s version allocation in one transaction**: two at once can read one scope's
   highest version, collide on the unique key and exit 1 after committing another scope's proposal
   (round 2, P2 8). Tervin serialises its own presses; a `calibrate` from Claude Code at the same
   moment is not Tervin's to stop.
6. **`status --json`**, so the corpus row need not be text.
7. **`review --help`'s flag list** still says `--pr <n> the pull request number (required)` while its
   usage line offers `--base`.
8. For a branch review: an offline preflight for `conventions` that uses the review's own changed-file
   selection, a statement in `PRIVACY.md` that the agents may read any file of the checkout and the
   merge-base copies and history of changed files, and a way to pin the agent program and account
   (`REVIEW_VOICE_CLAUDE_BIN`, `ANTHROPIC_API_KEY`) to what a sheet can name (round 1, P1 9).

## Round 4: what is built from 2026-12-22

The owner lifted the three-round cap on 2026-12-10. The contract is now review-voice 1.30.0. A and B are
restored from `19098f64` with a change, and a test seen failing without it, for each round 3 finding:

| Round 3 | Change |
|---|---|
| P2 1, a quit between spawn and registration | One lock covers the spawn and the registration, and `stop_all` closes it: `a_child_started_as_the_app_closes_is_in_its_sweep_and_none_starts_after_it` |
| P2 2, a dead mount holds the press | A press is bounded as a whole on a thread of its own, and a child SIGKILL does not end is left to another: `a_lookup_that_never_returns_does_not_hold_the_press`, `a_child_the_kernel_will_not_end_is_left_registered_until_it_does` |
| P2 3, fingerprinted at one file and run from another | The bundle path is made canonical once: `the_bundle_that_is_fingerprinted_is_the_file_node_runs` |
| P2 4, the default store differs | The path is folded as Node's `path.join` folds it, then made canonical: `the_data_dir_is_the_one_review_voice_opens_and_a_relative_one_is_refused` |
| P2 5, Save ran the read | Save writes the setting and nothing else |
| P2 6, scopes that read alike, a null provenance | Two rows that read alike offer no Approve and name their ids; a null provenance is a sentence |
| P2 7, a stale Approve | `policy show` is read again just before the approve, and a version approved before is refused. review-voice still does not check it inside its transaction, so a terminal's command landing between the two processes is not caught |
| Round 2 P2 4 and P2 7, still open then | A store replaced between the two reads, and a bundle replaced during a run, clear what was printed and say so |

### E, the branch review, rebuilt (US1)

Four commands: `review_voice_prepare(root, base)` answers a sheet and sends nothing,
`review_voice_run(id)` runs that sheet once, `review_voice_stop(id)` stops it and
`review_voice_discard(id)` drops a cancelled one. Round 1's findings:

| Round 1 | Answer |
|---|---|
| P1 7, a project below its git top level | Refused, with the top level named |
| P1 8, the sheet can match two snapshots, and misses nested conventions | The review runs in a repository of Tervin's own with `HEAD` at one commit over the checkout's objects, so nothing can move it. The sheet's diff is review-voice's own `diff.patch` from there, and is compared with the run's after it ends. `conventions` is given `--files`, so a touched folder's own rules are listed |
| P1 9, readable inputs not listed; another program or account | The sheet says what agents may read beyond the diff. `claude` is resolved to an absolute path the sheet names, the environment is cleared, and no API key or GitHub token is passed |
| P1 10, a partial clone fetches; `textconv` runs | A partial clone is refused and `GIT_NO_LAZY_FETCH=1` is set. The snapshot has no configuration, so no `textconv`, external diff, filter or hook runs |
| P2 3, the bound ends when Tervin quits | Quitting stops a review and waits for its Ledger row; if Tervin dies, a shell in the review's process group ends it. A row whose end was missed is `Unobserved` at the next start |
| P2 12, ending copy | The process's ending and whether there is a report are said apart; a stopped or failed review is never drawn as a clean one |
| P2 13, the outbound table | The twenty-third site, with its row and its numeral |

### The review of what was built

`reviews/round4.md` holds the verdict, NO-GO with four P1, and what was done with each finding. The
fixes came after it and were not reviewed. For the owner, in review-voice, added to the list above: an
agent input folder that holds only what the sheet names (P1 2), a suppression that matches the severity
its sentence states (P1 4), and signals to process groups that may have been reused (P2 9).
