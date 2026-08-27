/**
 * The multi-launch aggregation `docs/PERFORMANCE.md` used to say did not exist.
 *
 * Its across-launch columns were "collected by running the pair of commands five times
 * and reading the files off", and the page named the missing piece by shape: appending
 * instead of wiping, and a step that takes medians across the collected runs. These
 * tests hold that piece to its claims — appending is real appending across calls, the
 * medians are medians of what was collected, and a process is sampled by asking `ps`
 * about a process that actually exists.
 *
 * What is *not* here: a full sweep of `scripts/renderer-comparison.sh`, which opens a
 * terminal window per emulator on whoever's desktop runs the tests, and Tervin's own
 * launches, which need a window — `renderer-comparison.e2e.ts` is that half.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import {
  aggregateCompetitors,
  aggregateTervin,
  appendTervinLaunch,
  readCompetitorSweeps,
  readTervinLaunches,
  residentProcesses,
  residentTotalKib,
  runAggregate,
  type ProcessSample,
  type TervinMeasurement,
} from "./renderer-comparison";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(repoRoot, "scripts", "renderer-comparison.sh");

const out = fs.mkdtempSync(path.join(os.tmpdir(), "tervin-aggregate-"));

afterAll(() => {
  fs.rmSync(out, { recursive: true, force: true });
});

/** A launch with everything the aggregate reads, and nothing else pretending to be real. */
function launch(overrides: Partial<TervinMeasurement>): TervinMeasurement {
  return {
    measured_at: "2026-08-19T00:00:00Z",
    machine: "darwin arm64",
    renderer_pinned: "webgl",
    renderer_fell_back_to: null,
    binary: "target/release/tervin",
    profile: "release",
    corpus_bytes: 16_000_000,
    rounds: [0.2, 0.2, 0.2, 0.2, 0.2],
    median_seconds: 0.2,
    mib_per_second: 76.3,
    block_duration_ms: null,
    idle_rss_kib: 200_000,
    loaded_rss_kib: 400_000,
    processes: 4,
    idle_processes: [{ pid: 1, command: "tervin", kib: 100_000, footprint_kib: null }],
    loaded_processes: [{ pid: 1, command: "tervin", kib: 150_000, footprint_kib: null }],
    ...overrides,
  };
}

describe("sampling a process's resident set", () => {
  it("reads a live process's size and name off ps, not off a guess", () => {
    // This very process: the one pid guaranteed to exist while the test runs.
    const samples = residentProcesses([process.pid]);
    expect(samples.length).toBe(1);
    expect(samples[0]!.pid).toBe(process.pid);
    expect(samples[0]!.kib).toBeGreaterThan(0);
    // The basename of whatever runs vitest — asserting it is non-empty and pathless is
    // the claim that matters: the per-process table joins launches on this string.
    expect(samples[0]!.command.length).toBeGreaterThan(0);
    expect(samples[0]!.command).not.toContain("/");
  });

  it("answers with a missing row for a process that has exited, never a zero", () => {
    // A real process, really exited: spawnSync has waited for it, so its pid is free.
    const gone = spawnSync("/usr/bin/true");
    expect(gone.status).toBe(0);
    const samples = residentProcesses([process.pid, gone.pid!]);
    expect(samples.map((sample) => sample.pid)).toEqual([process.pid]);
    // The total says how many answered, so a summed figure cannot silently be a
    // different number of processes than the reader was told.
    expect(residentTotalKib(samples).counted).toBe(1);
  });
});

describe("appending launches instead of overwriting them", () => {
  it("keeps every launch a separate call recorded, and re-aggregates on each", () => {
    const file = path.join(out, "tervin.json");
    appendTervinLaunch(launch({ mib_per_second: 60 }), file);
    const second = appendTervinLaunch(launch({ mib_per_second: 80 }), file);

    expect(second.launches.length).toBe(2);
    expect(second.aggregate.launches).toBe(2);
    expect(second.aggregate.mib_per_second_across_launches).toEqual([60, 80]);
    // What is on disk is what was returned — the file is the record, not a cache.
    expect(readTervinLaunches(file).length).toBe(2);
  });

  it("starts over on a file from before launches existed, rather than half-adopting it", () => {
    const file = path.join(out, "tervin-oldshape.json");
    // The old shape: one launch as a bare object, without per-process samples. An
    // aggregate that adopted it would publish per-process medians that silently
    // describe fewer launches than the headline count.
    fs.writeFileSync(file, JSON.stringify(launch({})));
    expect(readTervinLaunches(file)).toEqual([]);
    const appended = appendTervinLaunch(launch({}), file);
    expect(appended.launches.length).toBe(1);
  });
});

describe("the medians the published table quotes", () => {
  it("pools every round across launches, so one launch cannot be the number", () => {
    const aggregate = aggregateTervin([
      launch({ rounds: [0.1, 0.1, 0.1, 0.1, 0.1] }),
      launch({ rounds: [0.3, 0.3, 0.3, 0.3, 0.3] }),
      launch({ rounds: [0.5, 0.5, 0.5, 0.5, 0.5] }),
    ]);
    expect(aggregate.median_seconds).toBe(0.3);
  });

  it("sums two processes sharing a name inside one launch before taking the median", () => {
    // Two WebContent helpers in one launch are one role's cost, and averaging them
    // against another launch's single helper would understate that launch.
    const twoHelpers: ProcessSample[] = [
      { pid: 10, command: "com.apple.WebKit.WebContent", kib: 50_000, footprint_kib: null },
      { pid: 11, command: "com.apple.WebKit.WebContent", kib: 30_000, footprint_kib: null },
    ];
    const oneHelper: ProcessSample[] = [
      { pid: 12, command: "com.apple.WebKit.WebContent", kib: 60_000, footprint_kib: null },
    ];
    const aggregate = aggregateTervin([
      launch({ loaded_processes: twoHelpers }),
      launch({ loaded_processes: oneHelper }),
    ]);
    const helper = aggregate.per_process.find(
      (row) => row.command === "com.apple.WebKit.WebContent",
    );
    expect(helper?.loaded_kib_median).toBe(70_000);
  });

  it("says how many launches a process appeared in, so a late helper cannot read as constant", () => {
    const aggregate = aggregateTervin([
      launch({ idle_processes: [], loaded_processes: [{ pid: 9, command: "com.apple.WebKit.GPU", kib: 40_000, footprint_kib: null }] }),
      launch({ idle_processes: [], loaded_processes: [] }),
    ]);
    const gpu = aggregate.per_process.find((row) => row.command === "com.apple.WebKit.GPU");
    expect(gpu?.launches).toBe(1);
    expect(gpu?.idle_kib_median).toBeNull();
  });

  it("refuses to aggregate nothing", () => {
    expect(() => aggregateTervin([])).toThrow(/no launches/);
  });
});

describe("the competitors' collected sweeps", () => {
  /** A sweep in exactly the one-line form `finish_json` appends: flattened newlines. */
  function sweepLine(terminals: string): string {
    const pretty = `{
  "measured_at": "2026-08-19T00:00:00Z",
  "machine": "Darwin 25.6.0 arm64",
  "macos": "26.6.1",
  "corpus_bytes": 16000000,
  "corpus_lines": 200000,
  "rounds": 5,
  "terminals": [
${terminals}
  ]
}`;
    // The same transformation the script applies: `tr '\n' ' '`.
    return pretty.replace(/\n/g, " ");
  }

  const measured = (name: string, mib: number, loaded: number) =>
    `  {"terminal": "${name}", "kind": "x", "status": "measured", "median_seconds": 0.4, ` +
    `"mib_per_second": ${mib}, "idle_rss_kib": 120000, "loaded_rss_kib": ${loaded}, ` +
    `"rounds": "0.4 0.4 0.4 0.4 0.4", "processes": 1}`;
  const unmeasured = (name: string, reason: string) =>
    `  {"terminal": "${name}", "kind": "x", "status": "unmeasured", "reason": "${reason}"}`;

  it("takes medians across sweeps and keeps every unmeasured reason", () => {
    const file = path.join(out, "competitors.launches.jsonl");
    fs.writeFileSync(
      file,
      [
        sweepLine([measured("Terminal.app", 40, 190_000), unmeasured("Ghostty", "no window")].join(",\n")),
        sweepLine([measured("Terminal.app", 44, 200_000), unmeasured("Ghostty", "no window")].join(",\n")),
        "",
      ].join("\n"),
    );

    const { sweeps, badLines } = readCompetitorSweeps(file);
    expect(badLines).toEqual([]);
    expect(sweeps.length).toBe(2);

    const rows = aggregateCompetitors(sweeps);
    const terminal = rows.find((row) => row.terminal === "Terminal.app");
    expect(terminal?.measured_launches).toBe(2);
    expect(terminal?.mib_per_second_across_launches).toEqual([40, 44]);
    expect(terminal?.loaded_rss_kib_median).toBe(195_000);

    const ghostty = rows.find((row) => row.terminal === "Ghostty");
    expect(ghostty?.median_seconds).toBeNull();
    expect(ghostty?.unmeasured_reasons).toEqual(["no window"]);
  });

  it("reports a line it cannot read instead of silently dropping a launch", () => {
    const file = path.join(out, "competitors.broken.jsonl");
    fs.writeFileSync(file, `${sweepLine(measured("Terminal.app", 40, 190_000))}\nnot json\n`);
    const { sweeps, badLines } = readCompetitorSweeps(file);
    expect(sweeps.length).toBe(1);
    expect(badLines).toEqual([2]);
  });
});

describe("the aggregate step as a command", () => {
  it("writes one aggregate from both halves and rewrites tervin.json to agree with it", () => {
    const dir = fs.mkdtempSync(path.join(out, "agg-"));
    const files = {
      tervin: path.join(dir, "tervin.json"),
      competitors: path.join(dir, "competitors.launches.jsonl"),
      aggregate: path.join(dir, "aggregate.json"),
    };
    appendTervinLaunch(launch({ mib_per_second: 60 }), files.tervin);
    appendTervinLaunch(launch({ mib_per_second: 80 }), files.tervin);

    const lines: string[] = [];
    expect(runAggregate((line) => lines.push(line), files)).toBe(0);

    const aggregate = JSON.parse(fs.readFileSync(files.aggregate, "utf8"));
    expect(aggregate.tervin.launches).toBe(2);
    // No sweeps collected is said, not skipped: null is "none collected", never [].
    expect(aggregate.competitors).toBeNull();

    const tervin = JSON.parse(fs.readFileSync(files.tervin, "utf8"));
    expect(tervin.aggregate.mib_per_second_across_launches).toEqual([60, 80]);
  });

  it("exits non-zero when there is nothing collected, rather than writing an empty result", () => {
    const dir = fs.mkdtempSync(path.join(out, "agg-empty-"));
    const files = {
      tervin: path.join(dir, "tervin.json"),
      competitors: path.join(dir, "competitors.launches.jsonl"),
      aggregate: path.join(dir, "aggregate.json"),
    };
    const lines: string[] = [];
    expect(runAggregate((line) => lines.push(line), files)).toBe(1);
    expect(fs.existsSync(files.aggregate)).toBe(false);
  });

  it("is reachable from the script that took the measurements", () => {
    // The route a person is told to use — `--aggregate` on the same script that ran the
    // sweeps — really lands in the aggregation and reads the directory the sweeps wrote.
    // Empty here, so the claim proven is the plumbing: right entry point, right
    // directory, and the honest non-zero exit for "nothing collected".
    const dir = fs.mkdtempSync(path.join(out, "agg-cli-"));
    const result = spawnSync(script, ["--aggregate"], {
      encoding: "utf8",
      env: { ...process.env, TERVIN_RENDERER_OUT: dir },
      cwd: repoRoot,
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("nothing to aggregate");
    expect(result.stdout).toContain(dir);
  });

  it("refuses a --launches that is not a number rather than sweeping something else", () => {
    expect(() =>
      execFileSync(script, ["--launches", "five"], {
        encoding: "utf8",
        env: { ...process.env, TERVIN_RENDERER_OUT: out },
      }),
    ).toThrow();
  });
});
