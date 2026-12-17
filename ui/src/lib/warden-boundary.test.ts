/**
 * What Tervin never does with Warden, held as scans of the source (spec 019 SC-003, US2, US5).
 *
 * Scans rather than mounted tests because each claim is an absence across the whole tree:
 * no tag Warden did not answer, no reader of the dashboard's own verdict, no path that posts
 * to GitHub. A mounted test proves one surface; the next surface would inherit nothing.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(import.meta.url);
const REPO = resolve(dirname(HERE), "..", "..", "..");

/** Every source file under `dir`. Tests are left out: they name what they forbid or drive. */
function sources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sources(path));
    else if (/\.(rs|ts|tsx|mjs|js)$/.test(entry.name) && !entry.name.includes(".test.")) found.push(path);
  }
  return found;
}

const UI = sources(join(REPO, "ui", "src"));
const CRATES = readdirSync(join(REPO, "crates"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) => {
    try {
      return sources(join(REPO, "crates", entry.name, "src"));
    } catch {
      return [];
    }
  });

function hits(files: string[], pattern: RegExp): string[] {
  return files
    .filter((file) => pattern.test(readFileSync(file, "utf8")))
    .map((file) => relative(REPO, file));
}

describe("Tervin draws only what Warden answered", () => {
  it("satisfied_is_drawn_nowhere_in_ui_src", () => {
    // Warden observes a result; it never says a requirement is satisfied, so neither may a
    // tag of Tervin's that stands for Warden's answer.
    expect(hits(UI, /\bSatisfied\b/)).toEqual([]);
  });

  it("no_route_reads_the_dashboard_snapshot", () => {
    // The snapshot computes its own verdict from the latest execution and reads no policy,
    // so it can disagree with `evaluateGate`; the gate is Warden's, never the snapshot's.
    expect(hits([...UI, ...CRATES], /generated\/data\.json|snapshot\.mjs|apps\/dashboard/)).toEqual([]);
  });

  it("tervin_never_runs_report_aggregate", () => {
    // It needs `--pr` and `GITHUB_TOKEN` and posts to GitHub: a publish Tervin would be making
    // on the person's behalf.
    expect(hits([...UI, ...CRATES], /report["'`,\s]+aggregate/)).toEqual([]);
  });
});
