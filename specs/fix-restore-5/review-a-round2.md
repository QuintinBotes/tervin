Surface A can still start a previously identified agent without a press. It can also release a saved command with different arguments or in the wrong project.

### P1

1. **INTRODUCED — A positive agent match leaves `unchecked` set.** Restore `/opt/agents/reviewer` during a catalog outage. On the next launch, a healthy catalog names `reviewer`, so Tervin holds it again. That save still writes `unchecked: true`. Remove the profile while leaving the binary installed, then cold-restore. Tervin now launches the agent. I verified the three-restore sequence against both versions. The base keeps the command held. A positive match should clear the marker permanently. [Restore decision](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/session.ts:664>)

2. **INTRODUCED — An outage can turn damaged saved arguments into a runnable command.** Start with `{"program":"make","args":"test"}` and an unavailable catalog. The reader drops the malformed `args`, and the planner writes `{program:"make",args:[],unchecked:true}`. On the next healthy cold restore, bare `make` runs the project’s default target. The base keeps it held after the outage. The new validation protects commands already stored in `heldCommand`, but argument integrity is lost before a top-level `program` reaches that validation. [Snapshot reader](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/session.ts:422>) · [Mark assignment](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/session.ts:657>)

3. **INTRODUCED — A released command can run another project’s recipe.** Hold `make test` in `/work/blue` during an outage. In the fallback shell, `cd /work/green`, which has its own Makefile, and quit. On a healthy cold restore, Tervin runs `/work/green`’s `test` recipe. The held record preserves argv, while the fallback shell updates the only saved working directory. The base leaves the command held. Preserve the command’s launch directory or require a press once the directory has changed. [Held record](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/session.ts:190>) · [Directory update](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/components/TerminalPane.tsx:4996>) · [Spawn directory](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/components/TerminalPane.tsx:4296>)

4. **INTRODUCED — An unvisited tab can release a command after its catalog verdict has expired.** Restore two tabs with an unchecked `/opt/agents/reviewer` in the background tab. If the startup catalog omits `reviewer`, the planner sets `runHeld`. Register that exact binary as an agent before selecting the tab. When the pane first mounts and gets no handback, `releaseHeld` uses the old verdict and launches the now-registered agent. The base leaves that held command alone. Recheck at release for a pane whose launch was deferred. [Startup decision](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/store.ts:5900>) · [Deferred mount](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/surfaces/terminal/TerminalSurface.tsx:124>) · [Release](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/store.ts:6728>)

5. **PRE-EXISTING — A whitespace-only IPC catalog permits automatic launch.** For a saved `claude` pane, `agent_programs: [" "]` passes the nonempty-string check. The matcher finds no `claude` in that catalog, so a cold restore launches it. Both versions do this. The `[""]` case from #484 is closed. [Catalog validation](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/store.ts:4831>)

### P2

1. **INTRODUCED — A child’s argument can be mistaken for an `env` option.** Save `/usr/bin/env` with argv `["/usr/bin/printf", "%s\\n", "--status"]`. The base runs it and prints `--status`. The staged matcher finds `--s` in the data passed to `printf` and a backslash in the format. It holds the command, and the backslash suppresses **Type it**. I verified both matcher results. The split-string check needs to respect where `env`’s options end. [Matcher](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/session.ts:582>) · [Offer renderer](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/session.ts:616>)

2. **PRE-EXISTING — A second reload can lose the handback for an unvisited pane.** Leave a daemon-owned `nvim notes.md` with unsaved edits in the second tab. Reload with the first tab selected, let the layout save, then reload again without visiting the editor. The first restore stores the live ID in `attachId`, but the writer persists only `backendId`, which is populated after mount. Selecting the editor after the second reload starts a fresh `nvim` while the original editor still owns the edits. Both versions drop the ID. [Restore](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/store.ts:5930>) · [Snapshot writer](</Users/quintinbotes/projects/tervin-fix-restore-5/ui/src/lib/session.ts:375>)

### Round-one disposition

| # | Finding | Status |
|---|---|---|
| 1 | Recovered program announced as a shell or missing its scrollback | **Closed.** Release precedes the scrollback lookup, and the banner uses the program passed to `ptySpawn`. |
| 2 | Live editor identified as `zsh` after handback | **Closed.** A held pane’s header says “interactive session.” |
| 3 | Damaged held argv or a saved agent session permits release | **Closed on the reported inputs.** Malformed held argv loses the marker, and a valid `agentSession` vetoes release. P1.2 covers the separate top-level reader. |
| 4 | Registered executable named `ssh` escapes the check | **Closed.** The executable’s basename is checked before SSH destination handling. |
| 5 | First-pane outage becomes permanent or gives no offer | **Closed.** The automatic pane gets the outage marker, and the no-`restoreKey` path creates the offer. |
| 6 | Ordinary `env` program with a backslash is held without an offer | **Partially closed.** The reported `printf` input ending in `ready` runs. P2.1 shows the same failure with `--status` as the data. |

The TypeScript check and all 163 tests in the four focused UI suites passed. I compared the staged planner, matcher, reader, and writer with `origin/v3-p4-models` in memory. I did not run the Rust or end-to-end suites, launch a PTY, or change files.

**NO-GO**