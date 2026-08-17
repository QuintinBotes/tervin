/**
 * What a red `desktop-e2e` job leaves for somebody to read.
 *
 * The evidence a failing end-to-end run produces is worth exactly as much as the part of
 * it that survives the runner, and two files decide that: the workflow, which says what
 * is uploaded and what is printed, and `visual.ts`, which says where a differing surface
 * writes its diff. Nothing makes them agree. Narrowing the upload to
 * `artifacts/e2e/screenshots/` — a plausible tidy-up, since the screenshots are what the
 * step is named after — would silently stop collecting the one picture that says *why* a
 * comparison went red, and the run it broke would look exactly like the run before it.
 *
 * So the paths here are imported from the module that writes the files rather than
 * restated: `VISUAL_ARTEFACT_ROOT` moves and this test follows it, which is the whole
 * reason it lives beside the lane instead of in `ui/src/lib/ci.coverage.test.ts` with the
 * workflow's other claims.
 *
 * What it cannot claim, and this is the same limit that file carries: that the job works.
 * No run of `desktop-e2e` on a GitHub runner has been read. This asserts that the failure
 * path collects and prints the right paths, not that a runner ever reaches it.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { screenshotDir, logDir } from "./app";
import { VISUAL_ARTEFACT_ROOT } from "./visual";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(moduleDir, "..", "..");
const WORKFLOW = path.join(REPO, ".github", "workflows", "ci.yml");

/** One step of the workflow, as the lines between it and the next step. */
interface Step {
  readonly name: string;
  readonly lines: readonly string[];
}

/**
 * The steps of one job, with full-line comments removed.
 *
 * Comments are dropped for the reason `ci.coverage.test.ts` drops them: the prose in this
 * workflow explains these very checks and names the paths they are about, so a search over
 * the raw text would match the paragraph warning against narrowing the upload as readily as
 * the `path:` that would be narrowed.
 *
 * Split on the file's own indentation rather than parsed as YAML, because there is no YAML
 * parser in this repository's dependencies and adding one to read four lines would be a new
 * dependency in the lockfile of a terminal emulator. A reformatting that broke the split
 * shows up as zero steps found, which `a_broken_scan_of_the_workflow_cannot_report_success`
 * refuses.
 */
function stepsOf(job: string): Step[] {
  const lines = readFileSync(WORKFLOW, "utf8")
    .split("\n")
    .filter((line) => !/^\s*#/.test(line));

  const start = lines.findIndex((line) => line === `  ${job}:`);
  if (start === -1) return [];
  const after = lines.slice(start + 1);
  // The next line at job indentation ends this job. Two spaces exactly: a step is six.
  const end = after.findIndex((line) => /^ {2}\S/.test(line));
  const body = end === -1 ? after : after.slice(0, end);

  const steps: Step[] = [];
  for (const line of body) {
    if (/^ {6}- /.test(line)) steps.push({ name: nameOf(line), lines: [line] });
    else if (steps.length > 0) (steps[steps.length - 1]!.lines as string[]).push(line);
  }
  return steps;
}

/** A step's `name:`, or its `uses:`/`run:` when it has none — only for failure messages. */
function nameOf(line: string): string {
  return line.replace(/^ {6}- /, "").trim();
}

/** True when this step runs only on the failure path. */
function onFailure(step: Step): boolean {
  return step.lines.some((line) => /^\s*if:\s*failure\(\)\s*$/.test(line));
}

/**
 * Every path an `upload-artifact` step collects, as written in the workflow.
 *
 * Understands the two forms this file could use: a single `path:` value and a `path: |`
 * block. A glob or an exclusion (`!artifacts/e2e/logs`) would come back as a literal
 * string and then fail the containment check below rather than passing it — which is the
 * right direction for a check whose whole job is to notice that something stopped being
 * collected.
 */
function uploadedPaths(step: Step): string[] {
  const index = step.lines.findIndex((line) => /^\s*path:/.test(line));
  if (index === -1) return [];
  const first = step.lines[index]!;
  const inline = /^\s*path:\s*(\S.*)$/.exec(first);
  if (inline && inline[1] !== "|" && inline[1] !== ">") return [inline[1]!.trim()];

  const indent = (first.match(/^\s*/) ?? [""])[0].length;
  const out: string[] = [];
  for (const line of step.lines.slice(index + 1)) {
    if (line.trim() === "") continue;
    if ((line.match(/^\s*/) ?? [""])[0].length <= indent) break;
    out.push(line.trim());
  }
  return out;
}

/** True when `file` is inside `dir`, or is `dir` itself. */
function collects(dir: string, file: string): boolean {
  const relative = path.relative(dir, file);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/** What the workflow prints into the job log when the lane goes red. */
function failurePrint(): string {
  return stepsOf("desktop-e2e")
    .filter((step) => onFailure(step) && step.lines.some((line) => /^\s*run:/.test(line)))
    .map((step) => step.lines.join("\n"))
    .join("\n");
}

describe("what a red desktop-e2e run leaves behind", () => {
  it("the_failure_upload_collects_the_visual_diffs_and_not_only_the_screenshots", () => {
    const uploads = stepsOf("desktop-e2e").filter(
      (step) => onFailure(step) && step.lines.some((l) => /upload-artifact/.test(l)),
    );

    expect(
      uploads.map((step) => step.name),
      "No `if: failure()` step of desktop-e2e uploads anything. A red end-to-end run with " +
        "nothing to look at is the failure this job was written to avoid.",
    ).not.toEqual([]);

    const collected = uploads.flatMap(uploadedPaths).map((p) => path.resolve(REPO, p));

    // Named individually rather than as "the artefact directory", because they answer
    // different questions and are narrowed away separately: the diff says what changed in
    // a surface, the screenshot says what the window held when a scenario failed, and the
    // logs say what the app and the harness each thought was happening.
    for (const [what, dir] of [
      ["the visual diffs", VISUAL_ARTEFACT_ROOT],
      ["the screenshots", screenshotDir],
      ["the logs", logDir],
    ] as const) {
      expect(
        collected.some((upload) => collects(upload, dir)),
        `${what} (${path.relative(REPO, dir)}) are inside no uploaded path. The failure ` +
          `path collects ${collected.map((p) => path.relative(REPO, p)).join(", ") || "nothing"}. ` +
          `A run that goes red for a difference nobody can open reports that a picture ` +
          `changed and then does not say how.`,
      ).toBe(true);
    }
  });

  it("a_red_comparison_names_its_surface_in_the_job_log_without_the_zip", () => {
    const relative = path.relative(REPO, VISUAL_ARTEFACT_ROOT);
    const printed = failurePrint();

    expect(
      printed,
      `No \`if: failure()\` step prints ${relative}. Downloading and unzipping an artefact ` +
        `is the right cost for looking at a diff image and the wrong one for finding out ` +
        `which surface differed, or whether anything was compared at all.`,
    ).toContain(relative);

    // The conditions sidecar, not just the filenames. Whether a diff measured on a runner
    // is about Tervin or about the runner's display is decided by the machine it was taken
    // on, and that is the only file in the directory that says.
    expect(
      printed,
      `The failure path lists ${relative} but never reads the .json beside a differing ` +
        `frame. That record — scale factor, viewport, chrome, macOS — is what separates a ` +
        `regression from a picture taken on the wrong display.`,
    ).toMatch(/\.json\b/);
  });

  it("a_broken_scan_of_the_workflow_cannot_report_success", () => {
    // Every assertion above is satisfiable by finding nothing: no steps means no uploads to
    // contradict, and `toContain` over an empty string is the only one that would notice.
    // These floors are what stop a renamed job or a reindented file reading as a pass.
    const steps = stepsOf("desktop-e2e");
    expect(steps.length).toBeGreaterThan(3);
    expect(steps.filter(onFailure).length).toBeGreaterThan(1);
    expect(stepsOf("no-such-job")).toEqual([]);

    // The parse itself, against the one step whose shape this file is about: it must come
    // back with a path rather than with an empty list that would satisfy nothing.
    const uploads = steps.filter((step) => step.lines.some((l) => /upload-artifact/.test(l)));
    expect(uploads.flatMap(uploadedPaths)).not.toEqual([]);

    // And the containment check answers both ways, so a `collects` that always said yes
    // could not carry the test above.
    expect(collects(path.join(REPO, "artifacts", "e2e"), VISUAL_ARTEFACT_ROOT)).toBe(true);
    expect(collects(screenshotDir, VISUAL_ARTEFACT_ROOT)).toBe(false);
  });
});
