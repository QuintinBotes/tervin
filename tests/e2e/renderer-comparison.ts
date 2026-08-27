/**
 * Tervin's half of the renderer comparison published in `docs/PERFORMANCE.md`.
 *
 * `scripts/renderer-comparison.sh` drives every *other* terminal on the machine by
 * handing it a generated runner script. Tervin cannot be driven that way — there is no
 * `tervin -e`, and pointing `$SHELL` at the runner measures the wrong thing entirely,
 * because Tervin spawns `$SHELL` as a plain subprocess at startup to enumerate aliases
 * and completions, so the runner executes on a pipe with no controlling terminal and
 * reports a number that never touched a renderer. Observed, not reasoned: `tty` in that
 * process answers `not a tty`.
 *
 * So the runner is *typed into a real pane* instead, by `renderer-comparison.e2e.ts`.
 * The instrument is the same generated script either way, which is the whole point:
 * every row in the published table is `bash`'s own `%R` for one `cat` of one corpus.
 *
 * This file holds the arithmetic and the file layout so they can be tested without a
 * window — see `renderer-comparison.test.ts`. Nothing here launches anything. It is
 * also runnable directly, as the aggregation step:
 *
 *     pnpm exec tsx tests/e2e/renderer-comparison.ts --aggregate
 *
 * which is what turns the launches both halves have *appended* into the medians the
 * published table quotes. PERFORMANCE.md used to say its across-launch columns were
 * "collected by running the pair of commands five times and reading the files off",
 * with no command in the tree able to regenerate them; this command is that fix.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Where both halves of the comparison leave their results.
 *
 * The same override the script honours, because `--aggregate` reads what the sweep
 * wrote: two halves honouring two different variables would aggregate an empty
 * directory and call it a result.
 */
export const comparisonDir =
  process.env.TERVIN_RENDERER_OUT ?? path.join(repoRoot, "artifacts", "renderer-comparison");

/**
 * What Tervin's half writes, beside the competitors' files: every launch collected so
 * far and the aggregate over them, `{ launches: [...], aggregate: {...} }`.
 */
export const tervinResultFile = path.join(comparisonDir, "tervin.json");

/**
 * Where the competitors' half appends one line per sweep.
 *
 * JSON Lines rather than a JSON array, because the writer is a shell script: appending
 * a line is one `>>`, while inserting into an array it wrote earlier means parsing
 * JSON in bash. Each line is the whole `competitors.json` object of one sweep.
 */
export const competitorLaunchesFile = path.join(comparisonDir, "competitors.launches.jsonl");

/** Where `--aggregate` writes the medians across every collected launch, both halves. */
export const aggregateFile = path.join(comparisonDir, "aggregate.json");

/** The corpus every row is measured against, in bytes. Kept in step with the script. */
export const CORPUS_BYTES = 16_000_000;

/**
 * Ask the script for a runner, and answer with its path.
 *
 * Shelling out rather than reimplementing it, so there is no second copy of the timing
 * loop to drift: a change to how a round is timed changes both halves or neither.
 */
export function writeRunner(slug: string): string {
  return execFileSync(path.join(repoRoot, "scripts", "renderer-comparison.sh"), [
    "--runner",
    slug,
  ])
    .toString()
    .trim();
}

/** The files a runner writes, given the path the script printed. */
export function runnerFiles(runner: string): {
  ready: string;
  done: string;
  elapsed: string;
} {
  const dir = path.dirname(runner);
  const slug = path.basename(runner).replace(/^runner-/, "").replace(/\.sh$/, "");
  return {
    ready: path.join(dir, `${slug}.ready`),
    done: path.join(dir, `${slug}.done`),
    elapsed: path.join(dir, `${slug}.elapsed`),
  };
}

/**
 * The rounds a runner recorded, in seconds.
 *
 * A line that is not a number is dropped rather than coerced, and the caller sees a
 * short list instead of a zero: `bash` writes its `%R` one line per round, and anything
 * else in that file — a shell diagnostic, a partial write — is not a round that
 * happened. Reading it as `0` would turn a failed round into an infinitely fast one.
 */
export function roundsFrom(elapsed: string): number[] {
  return elapsed
    .split("\n")
    .map((line) => Number(line.trim()))
    .filter((seconds) => Number.isFinite(seconds) && seconds > 0);
}

/** The median of a list, which is what every published figure here reports. */
export function median(values: number[]): number {
  if (values.length === 0) throw new Error("no rounds to take a median of");
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Throughput in MiB/s for one round of the corpus. */
export function mibPerSecond(seconds: number, bytes = CORPUS_BYTES): number {
  if (!(seconds > 0)) throw new Error(`a round cannot have taken ${seconds}s`);
  return bytes / seconds / (1024 * 1024);
}

/** One process of the window: its resident set, and which executable it is. */
export interface ProcessSample {
  pid: number;
  /**
   * The executable's basename, from `ps -o comm=`. This is what lets the published
   * memory row be *read off each process* rather than inferred: the WebKit XPC
   * services name themselves — `com.apple.WebKit.WebContent`, `.GPU`, `.Networking` —
   * so "which helper costs what" is an observation, not a claim about what a
   * WKWebView is made of.
   */
  command: string;
  kib: number;
  /**
   * `phys_footprint`, in KiB, from `vmmap --summary`, or null where it could not be read.
   *
   * **Here because the RSS row beside it is not comparable across these terminals, and
   * publishing one number implied it was.** RSS counts resident pages of every mapped
   * shared library, so the dyld shared cache and the WebKit frameworks are charged to
   * each process that maps them. Tervin is four processes — the host and three WebKit
   * XPC services — and Terminal.app is one, so summing RSS charges Tervin up to four
   * times for pages Terminal.app is charged for once. Measured on the host that produced
   * these artefacts, an idle Tervin reads 92.3 MiB by `ps` and 29.5 MiB by footprint,
   * with `vmmap` naming 548 MiB of that resident set as shared `__TEXT` and the process's
   * own dirty pages as 11.4 MiB.
   *
   * Null rather than a guess when `vmmap` fails, and it does fail: it needs the process
   * to still be alive and, for a process this harness did not start, the right
   * privileges. A missing footprint is visible as a missing number, never as a zero
   * folded into a total — the same rule the absent-pid case above already follows.
   *
   * **Neither column is "the true number".** `phys_footprint` is not RSS minus shared
   * pages: it counts compressed and IOKit memory RSS does not, and on this machine a
   * WebContent process reads *higher* by footprint than by RSS while the Rust host reads
   * three times lower. They answer different questions and the artefact carries both so
   * that a reader can see the difference rather than inherit whichever one was picked.
   */
  footprint_kib: number | null;
}

/**
 * `phys_footprint` for one pid, in KiB, or null when it could not be read.
 *
 * `vmmap --summary` rather than `footprint -p`: both work, and `vmmap` prints one decimal
 * place where `footprint` rounds to whole megabytes, which matters at the ~7 MiB the
 * Networking helper costs.
 */
export function physFootprintKib(pid: number): number | null {
  let raw: string;
  try {
    raw = execFileSync("/usr/bin/vmmap", ["--summary", String(pid)], {
      encoding: "utf8",
      // A process that is paging heavily can take a while to walk, and a sample that
      // hangs the harness is worse than a sample it does not have.
      timeout: 10_000,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
  // "Physical footprint:         29.5M" — the suffix is M or G depending on size.
  const found = /^Physical footprint:\s+([\d.]+)([KMG])/m.exec(raw);
  if (!found) return null;
  const value = Number(found[1]);
  if (!Number.isFinite(value)) return null;
  const scale = found[2] === "G" ? 1024 * 1024 : found[2] === "M" ? 1024 : 1;
  return Math.round(value * scale);
}

/**
 * The resident set of each process that answered, by name.
 *
 * One `ps` for the whole list rather than one per pid, because the two samples bracket
 * a window that is settling: the narrower the sampling moment, the less the processes
 * can drift apart inside it. A pid that has exited is simply absent from the answer —
 * `ps` prints no row for it — which is the honest form: a missing process is visible
 * as a missing row, never as a silent zero folded into a total.
 */
export function residentProcesses(pids: number[]): ProcessSample[] {
  if (pids.length === 0) return [];
  let raw: string;
  try {
    raw = execFileSync("/bin/ps", ["-o", "pid=,rss=,comm=", "-p", pids.join(",")], {
      encoding: "utf8",
    });
  } catch {
    // Every pid already gone: `ps` exits non-zero rather than printing nothing.
    return [];
  }
  const samples: ProcessSample[] = [];
  for (const line of raw.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (!match) continue;
    const pid = Number(match[1]);
    samples.push({
      pid,
      command: path.basename(match[3]!.trim()),
      kib: Number(match[2]),
      footprint_kib: physFootprintKib(pid),
    });
  }
  return samples;
}

/**
 * The summed resident set of a whole window's processes, and how many answered.
 *
 * The count travels with the total because it is the thing that makes the total
 * readable: 150 MiB across four processes and 150 MiB across one are different claims,
 * and a WebKit helper that has already exited would otherwise silently lower the
 * figure rather than showing up as a missing process.
 */
export function residentTotalKib(samples: ProcessSample[]): { kib: number; counted: number } {
  return {
    kib: samples.reduce((total, sample) => total + sample.kib, 0),
    counted: samples.length,
  };
}

/** What Tervin's half of the table records, once per launch. */
export interface TervinMeasurement {
  measured_at: string;
  machine: string;
  /** The rung of the `webgl → canvas → dom` ladder this pane was pinned to. */
  renderer_pinned: string | null;
  /** Where it stepped down to, if it stepped down. Null is the claim that it did not. */
  renderer_fell_back_to: string | null;
  binary: string;
  profile: "debug" | "release";
  corpus_bytes: number;
  rounds: number[];
  median_seconds: number;
  mib_per_second: number;
  /** What the Block engine timed for the same command, off its `133;C`/`133;D` marks. */
  block_duration_ms: number | null;
  idle_rss_kib: number;
  loaded_rss_kib: number;
  processes: number;
  /**
   * Every process the window is made of, sampled twice: once against a window that has
   * drawn a prompt and nothing else, once while the runner still holds its scrollback
   * full. Two lists rather than one joined table, because they are two moments — the
   * page process routinely exists at the second sample and not the first, and a join
   * would have to invent a row for it.
   */
  idle_processes: ProcessSample[];
  loaded_processes: ProcessSample[];
}

/** The medians across every launch collected so far — what the published table quotes. */
export interface TervinAggregate {
  launches: number;
  /** Median of all rounds pooled across launches: five launches of five is 25. */
  median_seconds: number;
  mib_per_second: number;
  /** Each launch's own median throughput, min to max: the spread, quoted beside the median. */
  mib_per_second_across_launches: [number, number];
  idle_rss_kib_median: number;
  loaded_rss_kib_median: number;
  loaded_rss_kib_across_launches: [number, number];
  /**
   * Median resident set per process *name*, idle and loaded. Two processes sharing a
   * name inside one launch are summed before the median — they are one role's cost —
   * and `launches` says how many launches the name appeared in, because a helper that
   * only exists under load must not read as one that was always there.
   */
  per_process: {
    command: string;
    launches: number;
    idle_kib_median: number | null;
    loaded_kib_median: number | null;
  }[];
}

/** Group one launch's samples by executable name, summing duplicates. */
function kibByCommand(samples: ProcessSample[]): Map<string, number> {
  const grouped = new Map<string, number>();
  for (const sample of samples) {
    grouped.set(sample.command, (grouped.get(sample.command) ?? 0) + sample.kib);
  }
  return grouped;
}

export function aggregateTervin(launches: TervinMeasurement[]): TervinAggregate {
  if (launches.length === 0) throw new Error("no launches to aggregate");

  const pooledRounds = launches.flatMap((launch) => launch.rounds);
  const pooledMedian = median(pooledRounds);
  const perLaunchThroughput = launches.map((launch) => launch.mib_per_second);
  const loadedTotals = launches.map((launch) => launch.loaded_rss_kib);

  const names = new Set<string>();
  for (const launch of launches) {
    for (const sample of [...launch.idle_processes, ...launch.loaded_processes]) {
      names.add(sample.command);
    }
  }
  const perProcess = [...names].sort().map((command) => {
    const idle = launches
      .map((launch) => kibByCommand(launch.idle_processes).get(command))
      .filter((kib): kib is number => kib !== undefined);
    const loaded = launches
      .map((launch) => kibByCommand(launch.loaded_processes).get(command))
      .filter((kib): kib is number => kib !== undefined);
    return {
      command,
      launches: Math.max(idle.length, loaded.length),
      idle_kib_median: idle.length > 0 ? median(idle) : null,
      loaded_kib_median: loaded.length > 0 ? median(loaded) : null,
    };
  });

  return {
    launches: launches.length,
    median_seconds: pooledMedian,
    mib_per_second: Number(mibPerSecond(pooledMedian).toFixed(1)),
    mib_per_second_across_launches: [
      Math.min(...perLaunchThroughput),
      Math.max(...perLaunchThroughput),
    ],
    idle_rss_kib_median: median(launches.map((launch) => launch.idle_rss_kib)),
    loaded_rss_kib_median: median(loadedTotals),
    loaded_rss_kib_across_launches: [Math.min(...loadedTotals), Math.max(...loadedTotals)],
    per_process: perProcess,
  };
}

/** The shape `tervin.json` holds on disk. */
export interface TervinResultFile {
  launches: TervinMeasurement[];
  aggregate: TervinAggregate;
}

/** The collected launches, or none — a missing or old-shape file is an empty start. */
export function readTervinLaunches(file = tervinResultFile): TervinMeasurement[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const launches = (parsed as { launches?: unknown }).launches;
  // A file from before this shape existed held one launch as a bare object, without
  // the per-process samples the aggregate is for. Starting over rather than adopting
  // it: an aggregate over launches that half-carry a field would report a median of
  // the ones that have it while appearing to describe them all.
  return Array.isArray(launches) ? (launches as TervinMeasurement[]) : [];
}

/**
 * Append one launch and rewrite the aggregate over everything collected so far.
 *
 * Appends rather than overwrites — this is the fix PERFORMANCE.md named as missing
 * when its across-launch columns had to be collected by hand. Five launches are five
 * calls here, whether they came from five invocations of the harness or one invocation
 * asked for five.
 */
export function appendTervinLaunch(
  result: TervinMeasurement,
  file = tervinResultFile,
): TervinResultFile {
  const launches = [...readTervinLaunches(file), result];
  const contents: TervinResultFile = { launches, aggregate: aggregateTervin(launches) };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(contents, null, 2)}\n`);
  return contents;
}

// --------------------------------------------------------------- competitors' half

/** One terminal's row inside one sweep of `scripts/renderer-comparison.sh`. */
interface CompetitorRow {
  terminal: string;
  kind: string;
  status: "measured" | "unmeasured";
  reason?: string;
  median_seconds?: number;
  mib_per_second?: number;
  idle_rss_kib?: number;
  loaded_rss_kib?: number;
  /** The rounds as the script recorded them, space-separated seconds. */
  rounds?: string;
  processes?: number;
}

/** One whole sweep, as the script appends it: one line of the JSONL file. */
interface CompetitorSweep {
  measured_at: string;
  terminals: CompetitorRow[];
}

/** The medians across every collected sweep, per terminal. */
export interface CompetitorAggregate {
  terminal: string;
  /** Sweeps in which this terminal produced numbers, out of all collected. */
  measured_launches: number;
  launches: number;
  median_seconds: number | null;
  mib_per_second: number | null;
  mib_per_second_across_launches: [number, number] | null;
  idle_rss_kib_median: number | null;
  loaded_rss_kib_median: number | null;
  loaded_rss_kib_across_launches: [number, number] | null;
  /** The reasons the unmeasured sweeps gave, deduplicated — never silently dropped. */
  unmeasured_reasons: string[];
}

/** Parse the JSONL the script appends. A line that is not JSON is reported, not skipped silently. */
export function readCompetitorSweeps(
  file = competitorLaunchesFile,
): { sweeps: CompetitorSweep[]; badLines: number[] } {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return { sweeps: [], badLines: [] };
  }
  const sweeps: CompetitorSweep[] = [];
  const badLines: number[] = [];
  raw.split("\n").forEach((line, index) => {
    if (!line.trim()) return;
    try {
      const parsed = JSON.parse(line) as CompetitorSweep;
      if (Array.isArray(parsed.terminals)) sweeps.push(parsed);
      else badLines.push(index + 1);
    } catch {
      badLines.push(index + 1);
    }
  });
  return { sweeps, badLines };
}

export function aggregateCompetitors(sweeps: CompetitorSweep[]): CompetitorAggregate[] {
  const names = new Set<string>();
  for (const sweep of sweeps) for (const row of sweep.terminals) names.add(row.terminal);

  return [...names].sort().map((terminal) => {
    const rows = sweeps.flatMap((sweep) =>
      sweep.terminals.filter((row) => row.terminal === terminal),
    );
    const measured = rows.filter((row) => row.status === "measured");
    const pooledRounds = measured.flatMap((row) => roundsFrom((row.rounds ?? "").split(" ").join("\n")));
    const perLaunch = measured
      .map((row) => row.mib_per_second)
      .filter((v): v is number => typeof v === "number");
    const loaded = measured
      .map((row) => row.loaded_rss_kib)
      .filter((v): v is number => typeof v === "number");
    const idle = measured
      .map((row) => row.idle_rss_kib)
      .filter((v): v is number => typeof v === "number");
    const pooledMedian = pooledRounds.length > 0 ? median(pooledRounds) : null;
    return {
      terminal,
      measured_launches: measured.length,
      launches: rows.length,
      median_seconds: pooledMedian,
      mib_per_second: pooledMedian !== null ? Number(mibPerSecond(pooledMedian).toFixed(1)) : null,
      mib_per_second_across_launches:
        perLaunch.length > 0 ? [Math.min(...perLaunch), Math.max(...perLaunch)] : null,
      idle_rss_kib_median: idle.length > 0 ? median(idle) : null,
      loaded_rss_kib_median: loaded.length > 0 ? median(loaded) : null,
      loaded_rss_kib_across_launches:
        loaded.length > 0 ? [Math.min(...loaded), Math.max(...loaded)] : null,
      unmeasured_reasons: [
        ...new Set(
          rows
            .filter((row) => row.status === "unmeasured")
            .map((row) => row.reason ?? "no reason recorded"),
        ),
      ],
    };
  });
}

// --------------------------------------------------------------- the aggregate step

const mib = (kib: number) => (kib / 1024).toFixed(0);

/**
 * Regenerate the aggregate from everything both halves have appended, write it beside
 * them, and say what it is made of. This is the command PERFORMANCE.md points at.
 */
export function runAggregate(
  out: (line: string) => void = console.log,
  files = {
    tervin: tervinResultFile,
    competitors: competitorLaunchesFile,
    aggregate: aggregateFile,
  },
): number {
  const tervinLaunches = readTervinLaunches(files.tervin);
  const { sweeps, badLines } = readCompetitorSweeps(files.competitors);
  for (const line of badLines) {
    out(`competitors.launches.jsonl line ${line} is not a sweep and was not counted`);
  }
  if (tervinLaunches.length === 0 && sweeps.length === 0) {
    out(`nothing to aggregate: no launches in ${files.tervin}`);
    out(`and no sweeps in ${files.competitors}`);
    return 1;
  }

  const tervin = tervinLaunches.length > 0 ? aggregateTervin(tervinLaunches) : null;
  const competitors = sweeps.length > 0 ? aggregateCompetitors(sweeps) : null;

  fs.mkdirSync(path.dirname(files.aggregate), { recursive: true });
  fs.writeFileSync(
    files.aggregate,
    `${JSON.stringify(
      { generated_at: new Date().toISOString(), tervin, competitors },
      null,
      2,
    )}\n`,
  );

  if (tervin) {
    // Rewritten as well as reported, so `tervin.json` never carries an aggregate that
    // disagrees with the launches sitting next to it in the same file.
    fs.writeFileSync(
      files.tervin,
      `${JSON.stringify({ launches: tervinLaunches, aggregate: tervin }, null, 2)}\n`,
    );
    const pooled = tervinLaunches.reduce((count, launch) => count + launch.rounds.length, 0);
    out(`Tervin, ${tervin.launches} launch(es), median of ${pooled} rounds pooled:`);
    out(
      `  ${tervin.median_seconds}s  ${tervin.mib_per_second} MiB/s  ` +
        `(per-launch medians ${tervin.mib_per_second_across_launches[0]}–${tervin.mib_per_second_across_launches[1]})`,
    );
    out(
      `  idle ${mib(tervin.idle_rss_kib_median)} MiB, loaded ${mib(tervin.loaded_rss_kib_median)} MiB ` +
        `(loaded across launches ${mib(tervin.loaded_rss_kib_across_launches[0])}–${mib(
          tervin.loaded_rss_kib_across_launches[1],
        )})`,
    );
    for (const proc of tervin.per_process) {
      const idle = proc.idle_kib_median !== null ? `${mib(proc.idle_kib_median)} MiB` : "—";
      const loaded = proc.loaded_kib_median !== null ? `${mib(proc.loaded_kib_median)} MiB` : "—";
      out(`    ${proc.command}: idle ${idle}, loaded ${loaded} (${proc.launches} launch(es))`);
    }
  } else {
    out(`no Tervin launches collected yet (${files.tervin})`);
  }

  if (!competitors) {
    // Stated rather than skipped: a reader aggregating only Tervin's half should be
    // told the other half is absent, not left to notice the missing rows.
    out(`no competitor sweeps collected yet (${files.competitors})`);
  } else {
    out(`competitors, ${sweeps.length} sweep(s):`);
    for (const row of competitors) {
      if (row.median_seconds === null) {
        out(`  ${row.terminal}: unmeasured in all ${row.launches} sweep(s) — ${row.unmeasured_reasons.join("; ")}`);
        continue;
      }
      out(
        `  ${row.terminal}: ${row.median_seconds}s ${row.mib_per_second} MiB/s, ` +
          `idle ${mib(row.idle_rss_kib_median!)} MiB, loaded ${mib(row.loaded_rss_kib_median!)} MiB ` +
          `(${row.measured_launches}/${row.launches} sweeps measured)`,
      );
    }
  }

  out(`written: ${files.aggregate}`);
  return 0;
}

// Runnable directly — `pnpm exec tsx tests/e2e/renderer-comparison.ts --aggregate` —
// and inert under vitest and wdio, which import it. The argv check is what separates
// the two: only a direct invocation has this file as its entry script.
const entry = process.argv[1] ? path.resolve(process.argv[1]) : null;
if (entry === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--aggregate") {
    process.exit(runAggregate());
  }
  console.error("usage: tsx tests/e2e/renderer-comparison.ts --aggregate");
  process.exit(2);
}
