/**
 * What the desktop suite leaves behind for Warden, and whether it can be believed.
 *
 * The reporter is driven here through the same events WebdriverIO's own runner emits at
 * it, `runner:start`, `suite:start`, `test:start`, `test:pass` and the rest, because
 * `@wdio/reporter` builds every stats object this file reads out of those payloads. A
 * hand-built `TestStats` would be a fixture of this test's own shape rather than of the
 * runner's, and the field most likely to move is exactly the one such a fixture would
 * pin: `parent`, which is what names the frame a scenario was photographed into.
 *
 * The frames are real PNG bytes written into a temporary directory rather than mocked
 * away, because the claim under test is that the reporter names a file that is there and
 * says nothing about one that is not.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import WardenReporter, { type WardenSpecReport } from "./warden-reporter";
import { scenarioFrameName } from "./screenshots";

const here = path.dirname(fileURLToPath(import.meta.url));

const scratch: string[] = [];

afterEach(() => {
  while (scratch.length > 0) fs.rmSync(scratch.pop()!, { recursive: true, force: true });
});

/** Removed after the case that asked for it, so runs do not pile up in `$TMPDIR` (#400). */
function tempDir(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `tervin-warden-${name}-`));
  scratch.push(dir);
  return dir;
}

/**
 * The eight bytes every PNG starts with, plus nothing.
 *
 * The reporter only ever asks whether the file is there, so the content does not have to
 * decode. The signature is written rather than the word "png" so that a reader opening
 * one of these in a hex editor is not misled about what the harness writes for real.
 */
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * The one scenario a case recorded, or a failure naming what was there instead.
 *
 * `scenarios[0]` under `noUncheckedIndexedAccess` is possibly undefined, and the honest
 * reading of an empty list here is that the reporter recorded nothing at all, which is a
 * different defect from the one under test and deserves to say so.
 */
function only(scenarios: WardenSpecReport["scenarios"]): WardenSpecReport["scenarios"][number] {
  expect(scenarios).toHaveLength(1);
  const first = scenarios[0];
  if (first === undefined) throw new Error("the reporter recorded no scenario at all");
  return first;
}

/** Where a run's frames and its Warden reports live, for one case. */
interface Bench {
  wardenDir: string;
  screenshotDir: string;
  repoRoot: string;
  reporter: WardenReporter;
}

function bench(name: string): Bench {
  const repoRoot = tempDir(name);
  const wardenDir = path.join(repoRoot, "artifacts", "e2e", "warden");
  const screenshotDir = path.join(repoRoot, "artifacts", "e2e", "screenshots");
  fs.mkdirSync(screenshotDir, { recursive: true });
  const reporter = new WardenReporter({ wardenDir, screenshotDir, repoRoot });
  return { wardenDir, screenshotDir, repoRoot, reporter };
}

/** The spec file a case pretends to have run, as WebdriverIO hands it over. */
function specUrl(repoRoot: string, spec: string): string {
  return `file://${path.join(repoRoot, "tests", "e2e", spec)}`;
}

/** One scenario, through the events a mocha run produces for a passing test. */
function passes(reporter: WardenReporter, uid: string, parent: string, title: string): void {
  reporter.emit("test:start", { type: "test:start", uid, parent, title, fullTitle: `${parent}.${title}` });
  reporter.emit("test:pass", { type: "test:pass", uid, parent, title, fullTitle: `${parent}.${title}` });
  reporter.emit("test:end", { type: "test:end", uid, parent, title, fullTitle: `${parent}.${title}` });
}

/** The same, for a test that threw. */
function fails(
  reporter: WardenReporter,
  uid: string,
  parent: string,
  title: string,
  error: { name: string; message: string; stack: string },
): void {
  reporter.emit("test:start", { type: "test:start", uid, parent, title, fullTitle: `${parent}.${title}` });
  reporter.emit("test:fail", {
    type: "test:fail",
    uid,
    parent,
    title,
    fullTitle: `${parent}.${title}`,
    error,
  });
  reporter.emit("test:end", { type: "test:end", uid, parent, title, fullTitle: `${parent}.${title}` });
}

/** A run over one spec, from `runner:start` to `runner:end`, around `body`. */
function run(b: Bench, spec: string, suite: string, body: () => void): WardenSpecReport {
  b.reporter.emit("runner:start", {
    type: "runner:start",
    cid: "0-0",
    specs: [specUrl(b.repoRoot, spec)],
    capabilities: {},
    config: {},
    sessionId: "session",
    isMultiremote: false,
    instanceOptions: {},
  });
  b.reporter.emit("suite:start", {
    type: "suite:start",
    uid: "suite-0-0",
    cid: "0-0",
    title: suite,
    fullTitle: suite,
    file: path.join(b.repoRoot, "tests", "e2e", spec),
  });
  body();
  b.reporter.emit("suite:end", { type: "suite:end", uid: "suite-0-0", title: suite, fullTitle: suite, file: "" });
  b.reporter.emit("runner:end", { type: "runner:end", cid: "0-0", failures: 0, retries: 0 });

  const file = path.join(b.wardenDir, `${path.basename(spec, ".ts")}.json`);
  return JSON.parse(fs.readFileSync(file, "utf8")) as WardenSpecReport;
}

describe("what the desktop suite hands Warden", () => {
  it("writes_one_file_per_spec_in_the_shape_the_converter_reads", () => {
    const b = bench("shape");

    const report = run(b, "pickers.e2e.ts", "the command palette", () => {
      passes(b.reporter, "test-suite-00-0", "the command palette", "opens_on_its_chord");
    });

    // The four keys `warden convert --from wdio-json` reads, and the tool name it stamps
    // on the CTRF report. A file that parsed but named a different tool would land in the
    // store as a run of something else.
    expect(report.tool).toBe("webdriverio");
    expect(Number.isNaN(Date.parse(report.started))).toBe(false);
    expect(Number.isNaN(Date.parse(report.stopped))).toBe(false);
    expect(report.scenarios).toHaveLength(1);

    const scenario = only(report.scenarios);
    expect(scenario.suite).toBe("the command palette");
    expect(scenario.title).toBe("opens_on_its_chord");
    expect(scenario.state).toBe("passed");
    // Relative to the checkout and in posix separators, because the key Warden derives
    // from it is a content hash: an absolute path would give one machine's run a
    // different test identity from another's, and the same test would arrive twice.
    expect(scenario.file).toBe("tests/e2e/pickers.e2e.ts");
    expect(typeof scenario.durationMs).toBe("number");
    expect(scenario.durationMs).toBeGreaterThanOrEqual(0);
    expect(scenario.error).toBeUndefined();
  });

  it("names_the_frame_the_run_actually_wrote_rather_than_deriving_a_second_slug", () => {
    const b = bench("frame");
    // Written under the name `wdio.conf.ts`'s `afterTest` would have written it under.
    // Through `scenarioFrameName` rather than a literal, which is the whole point: the
    // test would otherwise pass against a reporter that had drifted from the harness.
    const frame = `${scenarioFrameName("a picker", "fills_the_pane_and_does_not_run", "passed")}.png`;
    fs.writeFileSync(path.join(b.screenshotDir, frame), PNG_MAGIC);

    const report = run(b, "pickers.e2e.ts", "a picker", () => {
      passes(b.reporter, "test-suite-00-0", "a picker", "fills_the_pane_and_does_not_run");
    });

    // Relative to the report, so the whole `artifacts/` bundle can be moved or uploaded
    // and still resolve. `warden convert` resolves it against the input file's directory.
    const cited = only(report.scenarios).screenshot;
    expect(cited).toBe(`../screenshots/${frame}`);
    expect(fs.existsSync(path.resolve(b.wardenDir, cited ?? ""))).toBe(true);
  });

  it("says_nothing_about_a_frame_the_run_could_not_take", () => {
    // The failure this suite actually produces is the window going away, and `capture()`
    // writes a `--no-frame.txt` note instead of a PNG. A reporter that named the PNG
    // anyway would put a path into Warden's store that resolves to nothing, and the
    // dashboard would report a missing screenshot for a frame nobody ever claimed.
    const b = bench("no-frame");

    const report = run(b, "failure-modes.e2e.ts", "a pane whose shell was killed", () => {
      fails(b.reporter, "test-suite-00-0", "a pane whose shell was killed", "says_so_without_claiming_an_exit", {
        name: "AssertionError",
        message: "expected 'lost sight of it' to contain 'exited'",
        stack: "AssertionError: expected 'lost sight of it' to contain 'exited'\n    at pane.e2e.ts:41:7",
      });
    });

    const scenario = only(report.scenarios);
    expect(scenario.screenshot).toBeUndefined();
    expect(scenario.state).toBe("failed");
    // The stack, because that is what a person reading the dashboard's failure row needs
    // and the converter puts it in both `message` and `trace`.
    expect(scenario.error).toContain("expected 'lost sight of it' to contain 'exited'");
    expect(scenario.error).toContain("pane.e2e.ts:41:7");
  });

  it("records_a_skipped_scenario_as_skipped_with_no_duration_invented_for_it", () => {
    // A scenario that returned early because a binary is absent is the documented shape
    // here, and `@wdio/reporter` never completes those stats: its `duration` getter then
    // answers with the wall clock since the test object was built, which is a measurement
    // of this process rather than of anything that ran.
    const b = bench("skip");

    const report = run(b, "agents.e2e.ts", "an agent runtime that is not installed", () => {
      b.reporter.emit("test:pending", {
        type: "test:pending",
        uid: "test-suite-00-0",
        parent: "an agent runtime that is not installed",
        title: "is_skipped_rather_than_failing_the_suite",
        fullTitle: "an agent runtime that is not installed.is_skipped_rather_than_failing_the_suite",
        state: "pending",
        pending: true,
      });
    });

    expect(only(report.scenarios).state).toBe("skipped");
    expect(only(report.scenarios).durationMs).toBe(0);
  });

  it("keeps_the_scenarios_in_the_order_they_ran", () => {
    // Warden reads the list as a journey's worth of evidence, and the order is the only
    // thing in the file that says which scenario came first.
    const b = bench("order");

    const report = run(b, "terminal-pane.e2e.ts", "a pane", () => {
      passes(b.reporter, "test-suite-00-0", "a pane", "first");
      passes(b.reporter, "test-suite-00-1", "a pane", "second");
      passes(b.reporter, "test-suite-00-2", "a pane", "third");
    });

    expect(report.scenarios.map((s) => s.title)).toEqual(["first", "second", "third"]);
  });

  it("is_registered_in_the_config_the_suite_actually_runs", () => {
    // Read as text rather than imported, for the reason `screenshots.test.ts` gives at
    // the top of itself: `wdio.conf.ts` does its artefact work at module scope, so
    // importing it from a unit test would take a running desktop suite apart.
    const conf = fs.readFileSync(path.join(here, "wdio.conf.ts"), "utf8");

    expect(conf).toContain('import WardenReporter, { WARDEN_REPORT_DIR } from "./warden-reporter"');
    expect(conf).toContain('reporters: ["spec", [WardenReporter, {}]]');
    // And the other half of the reuse: the frame name the reporter cites is the frame
    // name the config writes, from one function.
    expect(conf).toContain("scenarioFrameName(");
  });

  it("has_last_runs_reports_swept_before_this_run_writes_any", () => {
    // The sweep the frames already get, for a directory no person reads. A report left by a
    // spec that has since been deleted, or by a run made with a filter, is converted and
    // ingested as this run's evidence, and nothing downstream can tell it from the rest.
    const conf = fs.readFileSync(path.join(here, "wdio.conf.ts"), "utf8");

    expect(conf).toContain("fs.rmSync(WARDEN_REPORT_DIR, { recursive: true, force: true })");
    // Between two landmarks that are both inside the launcher-only block, because a worker
    // doing this would delete the reports of every spec that ran before it. The config is
    // loaded again in every worker it forks, so "at module scope" is not the same claim.
    const opensLauncherBlock = conf.indexOf("if (!process.env.WDIO_WORKER_ID) {");
    const sweep = conf.indexOf("fs.rmSync(WARDEN_REPORT_DIR");
    const closesLauncherBlock = conf.indexOf("writeAppLauncher({");
    expect(opensLauncherBlock).toBeGreaterThan(-1);
    expect(sweep).toBeGreaterThan(opensLauncherBlock);
    expect(sweep).toBeLessThan(closesLauncherBlock);
  });
});
