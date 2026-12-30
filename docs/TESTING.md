# Testing

The suites themselves are in `CLAUDE.md`'s Commands block, which is where they are kept
current. This document covers the one thing that sits on top of them and is not obvious
from a command line: what Warden is told about this tree, and what it is not.

## Warden's picture of this tree

Warden is the owner's QA platform, in a separate repository. It stores test executions,
links them to requirements, and draws a dashboard from what it stored. Until this pipeline
existed it knew nothing about a repository shaped like Tervin, because everything it knows
how to run is a Playwright suite against a base URL and Tervin is a macOS desktop
application with no base URL and no routes. `warden.config.ts` at the root has described
Tervin's change surface since 2026-08-22 and does nothing else; that is still true, and
this is the other half.

One command:

```sh
node scripts/warden.mjs
```

It needs the Warden CLI, which is not on npm. Clone the owner's warden repository beside
this one and build it, or point `--warden` (or `$WARDEN_CLI`) at a
`packages/cli/dist/bin/warden.js` an existing checkout already built. `--dry-run` prints
everything it would do and runs none of it, which is worth reading before spending the
time: 45 minutes without the window, measured in [PERFORMANCE.md](PERFORMANCE.md).

**What has been watched work, as of 2026-09-07.** All seven steps ran end to end on
`455a347`, against a Warden checkout that now has `convert` and `ingest`, with
`.warden/requirements.yaml` and `.warden/cuj/surfaces.yaml` in this tree: `vitest` 4,718
passed, `cargo` 1,976 passed, the e2e lane 13 spec reports with real failures in them,
`convert` 15 CTRF files, `ingest` linking all 22 requirements with no `unlinked:` line, the
agent walking 8 of 8 journey steps and leaving 9 screenshots and one finding, and the
snapshot writing the dashboard, which was then opened and read.

Reading it is what the run was for, and two of the things it showed are worth carrying. The
agent's one finding was a false positive, the Board's honest absence read as a page that
does not load content, and the journey had run in a window about 720 CSS pixels wide,
under the 1280 minimum this product supported then, and under the 900 it has had since
spec 048 phase 2, because that WebDriver server reports its
window rect in physical pixels; Warden's engine probes the unit now. And the first
dashboard was wrong in a way only looking at it could have shown: `ingest` made one
execution per CTRF file, so "the latest run" was a single e2e spec and the page read 100
percent passing over 0 percent coverage. Warden groups one invocation's reports into one
execution now, and the re-ingested run reads 99.8 percent passing over 100 percent
coverage, with the gate held and the failing test's reason on the card. What none of that
covers is the section at the end of this page, which has not moved.

### What it feeds Warden

Seven steps, each of them skippable with `--suite`, in this order.

| Step | What it runs | What it leaves |
| --- | --- | --- |
| `vitest` | `pnpm exec vitest run` with the JSON reporter and `--maxWorkers=4` | `artifacts/warden/vitest.json` |
| `cargo` | `cargo test --workspace --no-fail-fast` | `artifacts/warden/cargo.log` |
| `e2e` | `pnpm e2e`, the WebdriverIO lane against the real window | `artifacts/e2e/warden/*.json` and the per scenario PNGs |
| `convert` | `warden convert` over each of the three | `artifacts/warden/ctrf/*.json` |
| `ingest` | `warden ingest` with `.warden/requirements.yaml` | the store at `artifacts/warden/warden.sqlite` |
| `agent` | `pnpm e2e:build`, then one journey from `.warden/cuj/surfaces.yaml` through the real window | `artifacts/warden/agent/exploratory.json` and its screenshots |
| `snapshot` | the dashboard's snapshot over the store and the agent reports | the dashboard's own generated data |

Three inputs are Tervin's own rather than a tool's output. `.warden/requirements.yaml`
says which test holds which claim: one requirement per surface, and one per load-bearing
invariant in `CLAUDE.md` that names a test. `.warden/cuj/surfaces.yaml` is one journey,
two of the sidebar's places, Settings through the More menu and the palette through Search, opened in order, with a deterministic action per step rather
than a sentence for a model to interpret. And `warden.config.ts` gains
the two viewports and the store path beside the change surface it already describes.

A red suite does not stop the pipeline. A failing test is the thing this exists to carry
into the store, and stopping at it would throw the evidence away at the moment it became
interesting. The run's own exit code is still non-zero at the end, with the failed steps
named.

An `unlinked:` line does stop it. `warden ingest` prints one for every test key a
requirement names that no ingested execution produced, and a key that resolves to nothing
is a requirement claiming coverage nobody observed. The pipeline fails on it and says that
`.warden/requirements.yaml` is the file to fix.

Everything under `artifacts/warden/` is derived, and two parts of it are emptied rather than
written over. The vitest report goes before the suite runs, so a run that dies before the
reporter writes cannot leave the previous report for the convert step to read as this run's;
and `artifacts/warden/ctrf/` goes before the conversions, because the ingest step is handed
that whole directory and a report this run did not rewrite would otherwise be ingested as an
execution of this run's commit. `--artifacts-dir` moves all of it somewhere else, which is
what this script's own tests pass so that running them leaves nothing behind here.

The window the agent drives is built by `pnpm e2e:build`, not by the `cargo build` half of
it. That binary embeds the bundle `pnpm build` writes to `ui-dist`, so building only the
Rust half serves whichever bundle was there already and the agent then photographs and
reports on a tree that is not this commit's.

Once the window is up, it is relaunched once more with the renderer forced to dom before
the agent takes a single picture: a WKWebView snapshot cannot read the WebGL canvas the
default renderer draws the terminal well into, which is what left every one of a
2026-09-07 run's nine screenshots blank and read by a model as the surface not loading.
`--keep-renderer` skips that relaunch for a run that wants to see what webgl draws
instead, which today is nothing. The renderer state, all four keys `renderer.ts` reads
and not only the pin this step set, is cleared the same way once `warden agent` returns,
whatever it reported. A stop is not a crash, but nothing reading a marker afterward can
tell them apart, so a cleanup that removed only the pin left the other three behind for
the next launch of anything sharing this machine's WebKit store to find, on a run
measured at 02:06 on 2026-09-07. A run that cannot reach the window to clear the state
says so and names where the keys still sit under the real home rather than this run's
throwaway one,
`~/Library/WebKit/tervin/WebsiteData/Default/<origin>/LocalStorage/localstorage.sqlite3`,
so the next ordinary launch of Tervin does not have to discover it running on dom.

The agent's endpoint is named before anything is built. `ANTHROPIC_API_KEY` is
api.anthropic.com; `OPENAI_API_KEY` on its own is api.openai.com; the same key with
`OPENAI_BASE_URL` is whatever that URL says, which here is usually LM Studio on the machine.
The run prints which of them it will call, because the difference between the second and the
third is whether the window's page text and its screenshots leave this machine.

### What is real, and what is absent

The honest half of this page. What Warden shows about Tervin after a run is only what the
run observed, and these are the gaps that will not close by themselves.

**No visual tier.** Warden has a visual regression tier and it is not wired here. The
comparison of pictures belongs to this repository's own end-to-end lane, which refuses to
compare at all where the display conditions do not match the ones a stored picture was
taken under. Two mechanisms photographing the same window and disagreeing about which is
authoritative is worse than one, so the lane keeps the pictures and Warden gets the pass or
fail. What the lane keeps is twelve pictures under `tests/e2e/baselines/`: the sidebar, a
pane header and the keyboard reference's card, under the dark and the light theme at 900 and
1440, recorded on 2026-11-16 after spec 048 removed the bands and the chromes the twelve
before them showed, and not yet looked at by the owner. Its README says what each was taken
on and what each shows, and what a run does on a machine whose display does not match.

**No CUJ health baseline until two runs exist.** A journey's health in Warden is a
comparison between runs. The first run of `CUJ-surfaces` has nothing to compare against,
so the panel is honestly empty rather than green.

**Durations are unknown for every cargo test.** libtest prints no per test duration, only
a `finished in Xs` for each binary, so the converter records `0` and sets
`extra.durationUnknown` rather than dividing a binary's time between its tests. A number
invented that way would sort a flake board by an arithmetic mean of nothing. The Rust
half of any duration chart is therefore flat at zero and means "not measured", not "fast".

**No file path for a cargo test either**, for the same reason: libtest does not print one.
A Rust test is identified by its crate and its test path, which is what a requirement key
has to name.

**The merge queue installs nothing.** Tervin runs this pipeline as the queue's last check, in a
worktree that can have no `node_modules`, which is where every project check runs. The project's own first
check has to install (`pnpm install --frozen-lockfile`), or the Vitest step fails and the entry stops.

**The agent step cannot run on Warden's main branch.** Its CLI has `convert`, `ingest`,
`coverage` and `gate` now, and not the `--cuj` and `--artifacts-dir` options or the WebDriver
engine the step passes, which are on a Warden branch that was never merged. The step fails there
with `unknown option '--cuj'`, and the dashboard's snapshot does not read this step's report. Leave
it out with `--suite vitest,cargo,e2e,convert,ingest,snapshot`.

**The agent step needs a real model and is refused without one.** Warden has a
`--stub-provider` that calls nothing and writes a report anyway. That report reaches the
dashboard's findings panel looking exactly like a run where an agent looked and found
nothing, so the pipeline refuses instead and says which environment variable to set.

**The store is local and per machine.** `artifacts/` is gitignored, so nothing here is
shared, compared across machines, or published. Two developers running this have two
unrelated pictures.
