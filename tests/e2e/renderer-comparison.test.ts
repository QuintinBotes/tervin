/**
 * The renderer comparison's instrument, tested against the real script.
 *
 * `scripts/renderer-comparison.sh` is what `docs/PERFORMANCE.md`'s comparison table is
 * made of, so these run it — the actual file, from a clean environment — rather than
 * asserting that a description of it is written down correctly. The one thing that is
 * not exercised here is launching a terminal window, which needs a window server and a
 * minute per emulator; `renderer-comparison.e2e.ts` does that half.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { median, mibPerSecond, roundsFrom, runnerFiles, CORPUS_BYTES } from "./renderer-comparison";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(repoRoot, "scripts", "renderer-comparison.sh");

// A throwaway output directory, so running these tests neither overwrites a corpus a
// real measurement is using nor leaves a 16 MB file in the repository's artefacts.
const out = fs.mkdtempSync(path.join(os.tmpdir(), "tervin-renderer-"));

function run(args: string[]): string {
  return execFileSync(script, args, {
    encoding: "utf8",
    env: { ...process.env, TERVIN_RENDERER_OUT: out },
  });
}

afterAll(() => {
  fs.rmSync(out, { recursive: true, force: true });
});

describe("the corpus every row of the comparison is measured against", () => {
  it("is the same bytes on any machine that generates it", () => {
    run(["--corpus"]);
    const corpus = path.join(out, "corpus.txt");
    const bytes = fs.statSync(corpus).size;

    // Exactly, not approximately. A comparison whose corpus differed by a few hundred
    // bytes between two machines would still divide into a plausible MiB/s, and nothing
    // downstream would notice.
    expect(bytes).toBe(CORPUS_BYTES);

    const lines = fs.readFileSync(corpus, "utf8").split("\n");
    // 200,000 lines and a trailing empty string from the final newline.
    expect(lines.length).toBe(200_001);
    expect(lines.at(-1)).toBe("");

    // One column short of the 80 these terminals open at. A line that wrapped would be
    // two rows in one terminal and one in another, and the memory column would then be
    // measuring window geometry instead of scrollback.
    const widths = new Set(lines.slice(0, -1).map((line) => line.length));
    expect([...widths]).toEqual([79]);
  });

  it("is not regenerated once it is right, so rounds compare against one file", () => {
    run(["--corpus"]);
    const corpus = path.join(out, "corpus.txt");
    const first = fs.statSync(corpus).mtimeMs;
    const second = run(["--corpus"]);
    expect(second).toContain("already written");
    expect(fs.statSync(corpus).mtimeMs).toBe(first);
  });

  it("refuses to hand a runner a corpus of the wrong size", () => {
    fs.writeFileSync(path.join(out, "corpus.txt"), "truncated");
    // Rewritten rather than accepted: the guard is on the size of what is on disk, so a
    // corpus somebody edited is replaced with the real one before anything is timed.
    const output = run(["--corpus"]);
    expect(output).toContain(`${CORPUS_BYTES} bytes`);
    expect(fs.statSync(path.join(out, "corpus.txt")).size).toBe(CORPUS_BYTES);
  });
});

describe("the runner both halves of the comparison are timed by", () => {
  it("bakes its paths in, because the only two ways it is launched forward no arguments", () => {
    const runner = run(["--runner", "probe"]).trim();
    const body = fs.readFileSync(runner, "utf8");

    // `open -a <terminal> <script>` passes nothing, and Tervin's pane appends `-l` to
    // whatever it launches as a login shell. A runner reading `$1` would work in one of
    // those and silently write to the wrong place in the other.
    expect(body).not.toMatch(/\$1|\$\{1/);
    expect(body).toContain(path.join(out, "corpus.txt"));

    const files = runnerFiles(runner);
    expect(files.ready).toBe(path.join(out, "probe", "probe.ready"));
    expect(files.done).toBe(path.join(out, "probe", "probe.done"));
    expect(files.elapsed).toBe(path.join(out, "probe", "probe.elapsed"));
  });

  it("times the writer with the shell's own clock and never reads the screen", () => {
    const body = fs.readFileSync(run(["--runner", "probe"]).trim(), "utf8");

    // `%R` is bash's elapsed wall clock for the pipeline. What makes the whole method
    // run unattended is that no part of it asks the window server anything — a
    // screenshot or an input-to-paint instrument would need Screen Recording and
    // Accessibility grants, which is why that row of the published table is empty.
    expect(body).toContain("TIMEFORMAT=%R");
    expect(body).not.toMatch(/screencapture|osascript|System Events/);
  });

  it("records every round separately so one stall does not become the number", () => {
    const body = fs.readFileSync(run(["--runner", "probe"]).trim(), "utf8");
    expect(body).toContain("for round in $(seq 1 5)");
    // Appended, so five rounds leave five lines for the median to be taken over.
    expect(body).toMatch(/2>>\s*"\$d\/\$s\.elapsed"/);
  });

  it("runs the number of rounds it was asked for, in both halves at once", () => {
    // `--rounds` has to be readable by the runner as well as by the sweep, or Tervin's
    // half and the competitors' would be timed over different numbers of rounds and the
    // table would compare two medians of different things.
    const body = fs.readFileSync(run(["--rounds", "2", "--runner", "probe"]).trim(), "utf8");
    expect(body).toContain("for round in $(seq 1 2)");
  });

  it("holds the window open on both sides of the rounds so memory can be sampled twice", () => {
    const body = fs.readFileSync(run(["--runner", "probe"]).trim(), "utf8");
    const sleeps = [...body.matchAll(/^sleep (\d+)$/gm)].map((m) => Number(m[1]));
    // One before the first round, on a terminal that has drawn nothing, and one after
    // the last with its scrollback full. A single sample would leave no way to tell an
    // expensive terminal from an expensive scrollback.
    expect(sleeps.length).toBe(2);
  });
});

describe("what the comparison does with the terminals on the machine", () => {
  it("names every emulator it knows about as installed or absent, never omitting one", () => {
    const listed = run(["--list"]);
    for (const name of ["Terminal.app", "Ghostty", "kitty", "Alacritty", "WezTerm"]) {
      expect(listed).toContain(name);
    }
    for (const line of listed.trim().split("\n")) {
      expect(line).toMatch(/\s(installed|absent)\s/);
    }
  });

  it("refuses an argument it does not understand rather than measuring something else", () => {
    expect(() => run(["--everything"])).toThrow();
  });
});

describe("the arithmetic the published figures come from", () => {
  it("drops a round that is not a number instead of reading it as instant", () => {
    // A shell diagnostic in the elapsed file used to become a `0`, which divides into an
    // infinite throughput and would have published one.
    expect(roundsFrom("0.41\ncat: corpus.txt: No such file\n0.39\n")).toEqual([0.41, 0.39]);
    expect(roundsFrom("0.41\n0\n-1\n")).toEqual([0.41]);
  });

  it("takes a median rather than a mean, so one scheduling stall is not the number", () => {
    expect(median([0.4, 0.41, 9.9])).toBe(0.41);
    expect(median([0.4, 0.5])).toBeCloseTo(0.45, 6);
  });

  it("refuses to state a throughput for a round that took no time", () => {
    expect(() => mibPerSecond(0)).toThrow(/cannot have taken/);
    expect(() => median([])).toThrow(/no rounds/);
  });

  it("converts to MiB/s against the corpus the rounds actually ran", () => {
    // 16,000,000 bytes in one second is 15.26 MiB/s, and the table is published in MiB
    // because every other throughput in PERFORMANCE.md is.
    expect(mibPerSecond(1)).toBeCloseTo(15.2587890625, 6);
    expect(mibPerSecond(0.5)).toBeCloseTo(30.517578125, 6);
  });
});
