Reviewed commit `9f2f66b0f` against its parent, the plan, the 0.180.0 fixture, and the repository’s honesty rule. Read-only throughout. I did not run the test suites or a live Codex process.

## Findings

### P1 — An unreadable skills answer can become “no skills”

**`crates/tervin-app/src/host_plugins.rs:469–489`** · Introduced by this commit.

All three of these results produce empty `names` and `said`:

```json
{"data":[]}
{"data":[{"skills":[{"name":"plan","enabled":true}],"errors":[]}]}
{"data":[{"skills":[],"errors":"permission denied"}]}
```

The first has no answer for the requested directory. The second lacks a scope. The third has unreadable diagnostics. Settings nevertheless displays “Codex lists no skills in this project.”

Require a valid entry for the requested project and validate the fields needed to establish absence. Return the unreadable-list diagnostic when that evidence is missing.

### P1 — Skills from another project are attributed to the open project

**`crates/tervin-app/src/host_plugins.rs:469`** · Introduced by this commit.

The parser ignores `entry.cwd` and combines every entry in `data`.

The new test already demonstrates this. `tests/host_plugins.rs:133–139` requests a temporary directory, while the fixture answers for `/Users/dev/project`. Lines 276–287 assert that the unrelated project's skills are accepted.

Match the returned directory to the requested project, accounting for equivalent paths. An answer containing only other directories cannot establish anything about this project.

### P2 — The deadline does not bound the whole exchange

**`crates/tervin-app/src/host_plugins.rs:416–435`** · Introduced by this commit.

Have the server produce a large burst of short irrelevant lines, followed by its response. Once the deadline passes, `recv_timeout(Duration::ZERO)` can still return queued lines. The loop continues parsing them and can accept a late response. The unbounded channel also allows millions of individually allocated lines within the 4 MiB byte allowance.

Additionally, `writeln!` runs synchronously outside the timeout mechanism. A server that acknowledges initialization and stops reading can leave a sufficiently large request blocked before cleanup.

Check the absolute deadline explicitly, bound the queue, and keep process termination independent of blocking writes.

### P2 — Cleanup depends on the exchange returning normally

**`crates/tervin-app/src/host_plugins.rs:391–395, 417–423`** · Introduced by this commit.

Two concrete failure sequences matter.

- The child starts, then creating the stdout reader thread fails. `std::thread::spawn` panics before `end_whole` runs. Dropping `Child` does not terminate it.
- A descendant moves into another process group, retains stdout and stays silent. The timeout returns an answer and kills the original group, but the detached reader remains blocked in `lines()` indefinitely.

Use fallible thread creation, guaranteed child cleanup and a cancellable reader. The detached reader does avoid holding up the ordinary timeout response.

### P2 — A failed plugin list discards a successful skills answer

**`crates/tervin-app/src/host_plugins.rs:323–340`** · Introduced for Codex. Pre-existing for Muse.

Let `codex plugin list` exit with an error while `app-server` returns the supplied fixture successfully. Both reads complete, but the early return constructs a fresh `HostRead` with `skills: None`.

Settings loses the observed skills and their diagnostics. This also makes the claim in `specs/001-factory-pipeline/tasks.md:107` too broad. Preserve the independent skills result when plugin discovery fails.

### P2 — Orbit claims a host was asked even when it never started

**`ui/src/surfaces/settings/hostplugins.tsx:85–87`**, **`ui/src/lib/strings.ts:3846`** · Introduced by this commit.

Resolve an executable, then remove it before spawning. `list()` maps `RunFailure::NotStarted` to `Failed` at `host_plugins.rs:505–509`.

The host summary says it could not be started. Orbit simultaneously says “Codex was asked and gave no list.”

`Failed` also covers an actual list whose shape Tervin cannot read. A truthful common sentence is “Tervin could not read Codex’s plugin list, so whether it has this is unknown.”

### P2 — Tervin’s own diagnostics are attributed to the host

**`ui/src/surfaces/settings/hostplugins.tsx:63–65`** · Introduced for Codex. Pre-existing for Muse.

Let the plugin list succeed and the app-server sleep for 30 seconds. Settings renders:

> Codex says: `codex app-server` did not answer in 10 s

Codex said nothing. Tervin measured the timeout. The same attribution occurs for spawn failures and unreadable responses. Separate host diagnostics from Tervin’s observations, or use a neutral host label.

### P3 — The skills list silently stops at 200

**`crates/tervin-app/src/host_plugins.rs:471–474`** · Introduced for Codex. An equivalent limit already exists for Muse.

Return 201 repository skills, with `speckit-plan` last. The UI omits it without indicating that the answer is partial. A disabled skill beyond the limit is also silently omitted.

Keep the bound and disclose truncation.

### P3 — The documentation overstates Orbit’s availability and absence

**`docs/ARCHITECTURE.md:2529–2533`**, **`specs/018-orbit/tasks.md:83`**, **`CHANGELOG.md:17–18`** · Introduced by this commit.

Reject the entire `host_plugins` IPC request. The component returns only the unreadable note at `hostplugins.tsx:201–204`. There is no Orbit row. The architecture also says every row exists because a host listed it, which the synthetic Orbit row disproves.

The changelog’s “does not have it” exceeds what a successful list establishes, particularly with Codex’s remote catalogue disabled. Qualify the row guarantee to completed reads and describe absence as omission from the returned list.

## Checks that passed

- **Protocol.** The normal `initialize` → `initialized` → `skills/list` sequence matches the existing adapter and fixture. Notifications and server requests carrying a `method` are skipped. No `thread/start` is sent.
- **Fixture.** The parser selects `speckit-plan`, reports the disabled `speckit-tasks` and the broken frontmatter, and excludes the system skill. `VERSIONS` correctly identifies the disabled entry as synthetic.
- **Ordinary cleanup.** Success, RPC error, EOF and receive timeout all reach `end_whole`, which signals the original process group and reaps the child. Stdout consumption is capped at 4 MiB.
- **Settings isolation.** `commands.rs:7161` is the sole production caller supplying a project. Stack, review-voice and lane findings use `read()` with no project. The sole UI consumer is Settings.
- **Disclosure.** `SECURITY.md:257–258` correctly leaves signed-in startup traffic unverified. The Gemini and unattended-presence task closures explicitly say those features were not built.

The two P1 findings violate the central honesty rule. The lifecycle and failure-reporting findings also need resolution before accepting the stated guarantees.

**NO-GO**
---

## What was done with it

One review, as the owner's rule has it. "Fixed" is in the commit after the reviewed one.

- P1 unreadable answer read as no skills: fixed. An answer with no entry for the project, or with a
  name, scope, `enabled` or `errors` missing, is "no skill list Tervin can read"
  (`a_codex_that_gives_no_skill_list_is_never_read_as_one_without_skills`).
- P1 another project's skills: fixed. The entry's `cwd` must be the one asked for, which is how
  0.180.0 answers; the stand-in now answers for the directory it was asked about.
- P2 deadline: the deadline is checked before each line and the queue holds 16. The test covers a
  Codex that keeps talking, not the narrow case of a line already waiting at the deadline. Not
  changed: a blocking write, because the request is one path and is far below a pipe's buffer.
- P2 cleanup: a reader thread that cannot start no longer panics past the clean-up; not tested. Not
  changed: a descendant that leaves the process group and keeps the pipe leaves one idle thread, the
  same limit `binaries::run_bounded` has; the answer does not wait for it.
- P2 skills lost with a failed plugin list: fixed, for Muse as well
  (`a_failed_plugin_list_does_not_lose_the_skills_codex_gave`).
- P2 "was asked" of a host that never started: fixed, the sentence is now "gave no plugin list Tervin
  could read".
- P2 Tervin's words under "Codex says": fixed, the line is now "Codex's skill list: ...". Muse's has
  the same fault from spec 004 and is left as it was.
- P3 200 skills: said (`a_skill_list_past_the_bound_says_it_is_cut`). P3 documents: corrected.
