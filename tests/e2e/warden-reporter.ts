/**
 * What the desktop suite hands to Warden, written beside the frames it already takes.
 *
 * Warden is the owner's QA platform, and its `warden convert --from wdio-json` reads one
 * JSON file per spec: the scenarios a run executed, how each ended, how long it took, the
 * error text when there is one, and the frame the harness photographed for it. Nothing in
 * WebdriverIO writes that file. The `spec` reporter prints to a terminal and keeps
 * nothing, and `artifacts/e2e/logs/scenarios.log` is one line per scenario written for a
 * different purpose, with no spec file, no duration and no error in it.
 *
 * **The frame is cited, never taken.** `wdio.conf.ts`'s `afterTest` photographs the window
 * and this reporter names the file that hook wrote, through the same
 * `scenarioFrameName`. It cannot photograph anything itself: a reporter runs on the events
 * a run emits, with no session to drive, and a second capture would in any case be a
 * second picture of a window that had already moved on.
 *
 * **A frame is named only when the file is there.** The failure this suite actually
 * produces is the application going away, and `capture()` then writes a note rather than a
 * PNG. Citing the name regardless would put a path into Warden's store that resolves to
 * nothing, and the dashboard would go on to report a missing screenshot for a frame nobody
 * ever claimed to have taken. The check happens at `runner:end`, after every `afterTest`
 * has run, because that is the first moment the answer is settled.
 *
 * **It writes nothing to its own log stream.** `stdout: true` below is what keeps
 * `@wdio/reporter` from opening a per-spec `.log` beside the protocol logs: this reporter's
 * whole output is the JSON file, and an empty log file in `artifacts/e2e/logs/` is one more
 * thing for somebody reading a red run to open and find nothing in.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WDIOReporter, { type RunnerStats, type TestStats } from "@wdio/reporter";
import { artifactDir, screenshotDir as defaultScreenshotDir } from "./app";
import { scenarioFrameName } from "./screenshots";

/**
 * Where the reports land, under the one directory `.gitignore` already covers whole.
 *
 * Beside `screenshots/` and `logs/` rather than inside either, because it is neither: a
 * frame is evidence for a person and a log is a transcript, and this is a machine's input.
 */
export const WARDEN_REPORT_DIR = path.join(artifactDir, "warden");

/**
 * The checkout, derived from the artefact root rather than from this file's own location.
 *
 * One answer to "where is the repository" in this harness, so a scenario's `file` and the
 * paths every other module prints cannot disagree. `artifactDir` is `<root>/artifacts/e2e`.
 */
const repoRootDefault = path.resolve(artifactDir, "..", "..");

/** One executed scenario, in the shape `warden convert --from wdio-json` reads. */
export interface WardenScenario {
  /** The `describe` title, which is what the frame's name is built from too. */
  suite: string;
  /** The `it` title. */
  title: string;
  /** The spec file, relative to the checkout, in posix separators. */
  file: string;
  state: "passed" | "failed" | "skipped";
  durationMs: number;
  /** Absent rather than empty when the scenario did not fail. */
  error?: string;
  /** Relative to this file's own directory, and absent when no frame was written. */
  screenshot?: string;
}

/** One spec file's worth of a run. */
export interface WardenSpecReport {
  tool: "webdriverio";
  started: string;
  stopped: string;
  scenarios: WardenScenario[];
}

/**
 * WebdriverIO's own reporter options, taken off the base class rather than imported.
 *
 * `@wdio/types` is where the type lives and it is not a dependency of this repository:
 * it arrives under `@wdio/reporter`, and naming it in an import would be reaching into a
 * package's own tree. Reading it back off the constructor costs nothing and cannot fall
 * out of step with the class this file extends.
 */
type ReporterOptions = ConstructorParameters<typeof WDIOReporter>[0];

/**
 * What this reporter reads beyond WebdriverIO's own options.
 *
 * Documentation and the key list for {@link pathOption}, not the constructor's parameter
 * type: `Reporters.Options` carries an index signature, so every extra key a config names
 * reaches a reporter typed `unknown`. Declaring these three as strings would make the
 * class no longer a `ReporterClass` and the config entry would not compile.
 */
export interface WardenReporterOptions {
  /** Where the JSON goes. Defaults to {@link WARDEN_REPORT_DIR}. */
  wardenDir?: string;
  /** Where `afterTest` saved its frames. Defaults to the harness's own directory. */
  screenshotDir?: string;
  /** What a scenario's `file` is made relative to. Defaults to the checkout. */
  repoRoot?: string;
}

/** One of the three paths above, when the config actually named a string for it. */
function pathOption(options: ReporterOptions, key: keyof WardenReporterOptions): string | undefined {
  const value = options[key];
  return typeof value === "string" ? value : undefined;
}

/**
 * A scenario as it stands before the frame is looked for.
 *
 * The frame's name is kept beside the scenario rather than resolved when the test ends,
 * because `afterTest` has not run yet at that point and the file would always be absent.
 */
interface Recorded {
  scenario: WardenScenario;
  /** `null` for a scenario that was never run and so was never photographed. */
  frame: string | null;
}

/** A spec path as WebdriverIO reports it, which is a `file:` URL. */
function specPath(spec: string): string {
  return spec.startsWith("file:") ? fileURLToPath(spec) : spec;
}

/**
 * What a failed scenario says, as text.
 *
 * The stack when there is one, because it is what a person reading a failure row needs and
 * the converter puts it in both `message` and `trace`. Every error rather than the first:
 * a scenario with a failing assertion and a failing cleanup has two, and dropping the
 * second is how a run reports the wrong cause.
 */
function errorText(stats: TestStats): string | undefined {
  const errors = stats.errors?.length ? stats.errors : stats.error ? [stats.error] : [];
  const parts = errors.map((e) => e.stack ?? `${e.name}: ${e.message}`).filter((t) => t.length > 0);
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

export default class WardenReporter extends WDIOReporter {
  private readonly wardenDir: string;
  private readonly frameDir: string;
  private readonly repoRoot: string;

  /** The scenarios of this spec, in the order they ran. */
  private readonly recorded: Recorded[] = [];

  /** When the runner started. Replaced at `runner:start`, which always precedes a test. */
  private startedAt = new Date();

  /** The spec this runner was given, absolute. Empty until `runner:start`. */
  private spec = "";

  constructor(options: ReporterOptions = {}) {
    // `stdout` last so it wins over anything the runner passed, and the fallback stream
    // first so it loses to the runner's own: a reporter constructed directly, which is what
    // the test does, is handed neither a `logFile` nor a `writeStream`, and the base class
    // would then call `fs.createWriteStream(undefined)`.
    super({ writeStream: { write: () => true }, ...options, stdout: true });
    this.wardenDir = pathOption(options, "wardenDir") ?? WARDEN_REPORT_DIR;
    this.frameDir = pathOption(options, "screenshotDir") ?? defaultScreenshotDir;
    this.repoRoot = pathOption(options, "repoRoot") ?? repoRootDefault;
  }

  onRunnerStart(runner: RunnerStats): void {
    this.startedAt = runner.start;
    const first = runner.specs[0];
    this.spec = first === undefined ? "" : specPath(first);
  }

  onTestPass(stats: TestStats): void {
    this.record(stats, "passed");
  }

  onTestFail(stats: TestStats): void {
    this.record(stats, "failed");
  }

  onTestSkip(stats: TestStats): void {
    this.record(stats, "skipped");
  }

  /**
   * A `it.skip` or a suite that skipped itself.
   *
   * Separate from `onTestSkip` in `@wdio/reporter` and identical here: both mean the
   * scenario did not run, and Warden has one word for that.
   */
  onTestPending(stats: TestStats): void {
    this.record(stats, "skipped");
  }

  onRunnerEnd(runner: RunnerStats): void {
    const report: WardenSpecReport = {
      tool: "webdriverio",
      started: this.startedAt.toISOString(),
      // `complete()` runs before this hook, so `end` is set; the fallback is for a runner
      // that never started one, which writes an empty report rather than a stale time.
      stopped: (runner.end ?? new Date()).toISOString(),
      scenarios: this.recorded.map(({ scenario, frame }) => {
        if (frame === null) return scenario;
        const file = path.join(this.frameDir, frame);
        if (!fs.existsSync(file)) return scenario;
        // Relative to the report, so the whole artefact bundle can be moved or uploaded
        // and still resolve; `warden convert` resolves it against the input's directory.
        return { ...scenario, screenshot: path.relative(this.wardenDir, file).split(path.sep).join("/") };
      }),
    };

    fs.mkdirSync(this.wardenDir, { recursive: true });
    fs.writeFileSync(this.reportPath(), `${JSON.stringify(report, null, 2)}\n`);
  }

  /** Where this spec's report is written. One file per spec, named for it. */
  private reportPath(): string {
    // `unknown-spec` cannot be reached through WebdriverIO, which always emits
    // `runner:start` with a spec before anything else. It is a name rather than a throw
    // because a reporter that took a run down would be worse than one file oddly named.
    const base = this.spec === "" ? "unknown-spec" : path.basename(this.spec, ".ts");
    return path.join(this.wardenDir, `${base}.json`);
  }

  private record(stats: TestStats, state: WardenScenario["state"]): void {
    const scenario: WardenScenario = {
      suite: stats.parent,
      title: stats.title,
      file: this.relativeSpec(),
      state,
      // Zero rather than the getter's answer for a scenario that never completed: for a
      // skipped test `@wdio/reporter` leaves `end` unset, and `duration` then reports the
      // wall clock since the stats object was built, which measures this process rather
      // than anything that ran.
      durationMs: stats.end ? stats.duration : 0,
    };
    const error = state === "failed" ? errorText(stats) : undefined;
    if (error !== undefined) scenario.error = error;

    // A skipped scenario was never on screen, so there is nothing for `afterTest` to have
    // photographed and no name to look for.
    const frame =
      state === "skipped" ? null : `${scenarioFrameName(stats.parent, stats.title, state)}.png`;
    this.recorded.push({ scenario, frame });
  }

  /** The spec, relative to the checkout and in posix separators. */
  private relativeSpec(): string {
    if (this.spec === "") return "";
    return path.relative(this.repoRoot, this.spec).split(path.sep).join("/");
  }
}
