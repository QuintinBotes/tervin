**NO-GO** — The normal pane-to-trace path is broken, the summary reader does not establish confinement or run identity, and the change introduces two UI test regressions.

I reviewed the four commits through `79264648`. The branch advanced during review, and a subsequent uncommitted reader change partially addresses finding 2. Line numbers below refer to the requested four-commit revision.

## Findings

### P1

**1. Real pane Blocks do not contain the project path the reader requires.**  
`crates/tervin-app/src/warden.rs:211–216`, `crates/tervin-app/src/commands.rs:470–475,725–730`

- **Input:** Open a pane in `/work/tervin` and run `node scripts/warden.mjs --suite vitest`.
- **Expected:** Read `/work/tervin/artifacts/warden/run.json`.
- **Actual:** Both pane constructors store `project = "tervin"` using `file_name()`. The reader consequently resolves `tervin/artifacts/warden/run.json` relative to the application process's working directory. It can miss the real summary or select an unrelated checkout.

The integration test conceals this by explicitly assigning an absolute path to `block.project` at `crates/tervin-app/tests/run_trace_warden.rs:59`. The recorded Block already has separate `cwd` and Git repository fields. The plan's assumption about `project` needs correcting.

**2. The reader checks paths separately from opening the file.**  
`crates/tervin-app/src/warden.rs:231–248`

- **Input:** The artifacts directory is replaced while a trace is being assembled, after its metadata was checked.
- **Expected:** The opened file is demonstrably a regular file beneath the intended project, or the summary is rejected.
- **Actual:** The metadata checks and subsequent pathname-based open do not establish that guarantee. The committed implementation also checks the file type before opening it, leaving the possibility of a blocking open.

The subsequent working-tree edit adds `O_NOFOLLOW`, `O_NONBLOCK` and metadata validation on the opened file. That improves the final component. The intermediate directory checks remain separate. Use directory-relative opens anchored to a verified project directory throughout.

### P2

**3. Overlapping pipeline Runs can acquire each other's summaries.**  
`crates/tervin-app/src/warden.rs:253–261`

- **Input:** Block A runs from 10:00 to 10:20. Block B starts at 10:05, finishes at 10:21 and overwrites the shared summary. Open A's trace.
- **Expected:** A's own steps or an absence.
- **Actual:** B's `started` lies inside A's span, so A displays B's steps and potentially B's endpoint sentence.

The schema comparison works, but the timestamp comparison establishes temporal overlap alone. Even checking `ended` would leave fully nested runs ambiguous. A durable per-run identifier is needed for reliable attribution.

**4. Summary-writing failures change the script's exit contract.**  
`scripts/warden.mjs:272,337,340,1118–1119`

- **Input:** `--suite convert --warden /absent`, with an existing directory named `run.json` in the artifacts directory.
- **Expected:** The existing preflight refusal and exit 2.
- **Actual:** `writeFileSync` throws `EISDIR` before the function returns 2. The uncaught error produces exit 1. A successful pipeline can similarly lose exit 0.

I reproduced the before/after difference with an in-memory filesystem stub. The new direct write also lacks atomic replacement and protection against writing through an existing link.

**5. Settings can run a CLI belonging to a different project from the one displayed.**  
`ui/src/surfaces/settings/SettingsSurface.tsx:630–646`, `crates/tervin-app/src/commands.rs:2814–2823`

- **Input:** Settings displays project A's CLI. Another window switches the shared project to B. Press Check version before B's lookup resolves.
- **Expected:** Check the displayed CLI or refuse the stale request.
- **Actual:** The host resolves B's CLI, while the button still describes A. An outstanding version request can also overwrite the newer project's row.

The effect guards its initial lookup, but the click handler has no equivalent guard. Bind the check to the displayed project and invalidate old responses.

**6. Opening Settings can start a process, and the advertised ten-second bound is incomplete.**  
`crates/tervin-app/src/commands.rs:2817`, `crates/tervin-core/src/binaries.rs:244–245,430–447,649–659,861–868`

- **Input:** An uncached login PATH and `warden_probe(false)`, or a version-manager shim whose helper retains stdout after the checked process exits.
- **Expected:** Passive discovery starts no process. The checked request completes within the stated bound.
- **Actual:** `locate("node")` runs unconditionally and can launch the login shell. `run_bounded` also permits another full timeout after child exit. A cold lookup adds a separate wait.

The blocking pool protects the async runtime. It does not impose a single deadline on the IPC request.

**7. Arbitrary successful stdout becomes the version badge.**  
`crates/tervin-app/src/warden.rs:118–123`, `ui/src/surfaces/settings/SettingsSurface.tsx:643`

- **Input:** A CLI exits 0 and prints `Connected` followed by `0.4.2`.
- **Expected:** A validated version or an explicit explanation that no version was obtained.
- **Actual:** Settings displays **Connected**, directly violating the Design authority table.

The repository already has version-shape validation in `crates/tervin-app/src/toolchain.rs:335–371`.

**8. A process that never started is recorded as having run.**  
`scripts/warden.mjs:1040–1047,1079–1083`, `ui/src/design/tervin/Runs.tsx:219–225`

- **Input:** `--suite vitest` with `pnpm` absent from PATH.
- **Expected:** `refused`, the spawn error, and no observed exit code.
- **Actual:** The summary records argv and exit 127. Runs displays `ran` and `exit 127`, although no child process started.

I reproduced this with an in-memory spawn failure. The pipeline can retain its existing overall failure code while recording the distinction accurately.

**9. The History trace test crashes on the new field.**  
`ui/src/design/tervin/Runs.tsx:206,286`, `ui/src/surfaces/history/history.dom.test.tsx:29–33`

- **Input:** Existing test `a_run_opens_its_trace`, whose fixture omits `warden`.
- **Expected:** An ordinary trace without pipeline rows.
- **Actual:** `undefined !== null` passes and `PipelineSteps` dereferences `undefined.run`.

I reproduced the exception rendering the existing fixture in memory. The fixture's double type assertion conceals the missing field from TypeScript.

**10. The endpoint note violates the attention-colour rule and breaks its consistency test.**  
`ui/src/design/tervin/Runs.tsx:231`, `ui/src/design/tailwind-usage.test.ts:199–204`

- **Input:** Any summary with an endpoint sentence.
- **Expected:** An amber informational note.
- **Actual:** `text-attention` uses the colour reserved for work waiting on the person. `Runs.tsx` is absent from the permitted-reader list.

I confirmed that the existing scan matches the new class. The `ran` tag also uses the activity token rather than the specified cyan.

### P3

**11. Command detection accepts unrelated commands.**  
`crates/tervin-app/src/warden.rs:208–216`

- **Input:** `cat scripts/warden.mjs` or `echo scripts/warden.mjs`.
- **Expected:** No pipeline section.
- **Actual:** The substring match treats either command as a pipeline invocation. Likewise, the literal `--artifacts-dir` check can mistake ordinary argument text for an override.

**12. Empty `WARDEN_CLI` resolves differently in Rust and JavaScript.**  
`crates/tervin-app/src/warden.rs:54–59`, `scripts/warden.mjs:1204`

- **Input:** `WARDEN_CLI=""` with a built sibling checkout.
- **Expected:** Both implementations resolve identically.
- **Actual:** Rust falls back to the sibling. JavaScript preserves the empty string through `??` and fails the existence check.

**13. A refused agent plan loses its endpoint note.**  
`scripts/warden.mjs:269–272,287–299,1176–1178`

- **Input:** `--suite agent`, an existing CLI and neither model key set.
- **Expected:** The refusal row and FR-001's `modelSentence` for the planned agent step.
- **Actual:** The refusal row is correct, but `endpoint_sentence` is always null on preflight refusal.

## Checks that passed

- **Size bound:** The reader consumes at most 1 MiB plus one detection byte and rejects oversized input. Ordinary static symlinks, directories in place of the file, mismatched schemas and out-of-span starts are rejected.
- **Wire format:** The writer's field names, nullable values, argv arrays, numeric exits and UTC ISO timestamps match the Rust fields it consumes. `execution_id: null` is explicitly deferred by the plan. Dry runs return before writing.
- **Probe invocation:** The ordinary UI calls `check: true` only from the button. The command accepts no CLI path and constructs separate argv arguments without a command shell. The host trusts the caller's Boolean as evidence of a press.
- **Outbound data:** I found no new network request, automatic agent invocation or `report aggregate` invocation. The existing manually launched agent step retains its provider behaviour. The external CLI remains a trusted local executable. All three new boundary scans passed when evaluated in memory.

**Verification scope:** Direct source and diff review, plus targeted in-memory checks. I did not run the full Cargo or Vitest suites or modify any files. The project-path failure alone is sufficient to block approval.