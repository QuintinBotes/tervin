/**
 * `pnpm e2e:baseline`, driven as the command it is.
 *
 * Every case here runs `scripts/e2e-baseline.mjs` as a real node process against a real
 * directory of real PNGs, and reads its exit code and its output. Nothing is imported from
 * it and nothing in it is stubbed: it is a command, its contract is what it prints and what
 * it leaves on disk, and a test that called a function inside it would not notice the two
 * ways it can actually fail a person — exiting zero having accepted nothing, or accepting
 * something nobody named.
 *
 * The directories it reads are written by `verifyAgainstBaseline` rather than by a fixture
 * that imitates it. That is the point of doing it this way round: the two halves agree on
 * the filenames, on the sidecar's shape, and on which artefacts exist for which kind of
 * difference, or these tests go red. A hand-built artefact directory would keep passing
 * after the writer changed.
 *
 * What this file cannot reach is the exit criterion §23.7.5 states, which is a sentence
 * about the whole loop: a changed radius token turns `pnpm e2e` red, this command accepts
 * the surface, and the next run is green. That needs the application, and no document now
 * records what was run.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { decode, encode, type DeviceRect, type Image } from "./image";
import {
  BASELINE_ROOT,
  VISUAL_ARTEFACT_ROOT,
  baselineFiles,
  verifyAgainstBaseline,
  visualArtefactFiles,
  type CaptureConditions,
} from "./visual";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(moduleDir, "..", "..");
const command = path.join(repoRoot, "scripts", "e2e-baseline.mjs");

/** The conditions a red run in this file records; the same ones the baseline carries. */
const CONDITIONS: CaptureConditions = {
  theme: "light",
  cssWidth: 1440,
  cssHeight: 900,
  scaleFactor: 2,
  macos: "26.6.1",
};

const CROP: DeviceRect = { x: 0, y: 0, width: 24, height: 16 };

/** Two surface fills one level apart, as `themes.ts` holds them. */
const SURFACE = [23, 25, 24];
const SURFACE_ONE_LEVEL_UP = [24, 26, 25];

/** A frame of one colour, through a real encode and decode rather than a literal. */
function solid(width: number, height: number, colour: readonly number[]): Image {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = colour[0] ?? 0;
    data[i * 4 + 1] = colour[1] ?? 0;
    data[i * 4 + 2] = colour[2] ?? 0;
    data[i * 4 + 3] = 255;
  }
  return decode(encode({ width, height, data }));
}

/** The same frame with one rectangle repainted, again through PNG bytes. */
function repainted(base: Image, rect: DeviceRect, colour: readonly number[]): Image {
  const data = Buffer.from(base.data);
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const at = (y * base.width + x) * 4;
      data[at] = colour[0] ?? 0;
      data[at + 1] = colour[1] ?? 0;
      data[at + 2] = colour[2] ?? 0;
      data[at + 3] = 255;
    }
  }
  return decode(encode({ width: base.width, height: base.height, data }));
}

interface Roots {
  readonly baselineRoot: string;
  readonly artefactRoot: string;
}

const scratch: string[] = [];

afterEach(() => {
  while (scratch.length > 0) fs.rmSync(scratch.pop()!, { recursive: true, force: true });
});

/** Removed after the case that asked for it, so runs do not pile up in `$TMPDIR` (#400). */
function tempRoots(label: string): Roots {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `tervin-accept-${label}-`));
  scratch.push(dir);
  return {
    baselineRoot: path.join(dir, "baselines"),
    artefactRoot: path.join(dir, "visual"),
  };
}

/** Commit a picture and the conditions beside it, the way an accepted one looks. */
function commit(roots: Roots, name: string, image: Image, crop: DeviceRect = CROP): void {
  const files = baselineFiles(CONDITIONS.theme, name, CONDITIONS.cssWidth, roots.baselineRoot);
  fs.mkdirSync(path.dirname(files.png), { recursive: true });
  fs.writeFileSync(files.png, encode(image));
  fs.writeFileSync(files.json, `${JSON.stringify({ conditions: CONDITIONS, crop }, null, 2)}\n`);
}

/**
 * A run that went red, produced by the code that produces one.
 *
 * The artefacts this command reads are whatever `verifyAgainstBaseline` writes, so they are
 * written by it here rather than imitated. Asserted to have differed, because a helper that
 * silently produced a match would leave every test below passing against an empty directory.
 */
function aRedRun(roots: Roots, name: string, taken: Image, crop: DeviceRect = CROP): void {
  const verdict = verifyAgainstBaseline({
    name,
    image: taken,
    conditions: CONDITIONS,
    crop,
    baselineRoot: roots.baselineRoot,
    artefactRoot: roots.artefactRoot,
  });
  expect(verdict.outcome).toBe("differed");
}

interface Run {
  readonly status: number;
  /** Both streams as one string: a person reads them interleaved. */
  readonly output: string;
  /**
   * The same, with every run of whitespace collapsed.
   *
   * The command hard-wraps its prose at a column, so a sentence it prints is not a
   * sentence on one line. Asserting against the wrapped form would make these tests fail
   * for a word moving between lines, which is the shape of test that gets its assertion
   * loosened until it checks nothing. Paths are asserted against `output`, where they are
   * never broken.
   */
  readonly prose: string;
}

/** Run the command as a process, which is the only way it is ever used. */
function run(roots: Roots, ...names: string[]): Run {
  const result = spawnSync(
    process.execPath,
    [command, "--artefacts", roots.artefactRoot, "--baselines", roots.baselineRoot, ...names],
    { encoding: "utf8", cwd: repoRoot },
  );
  const output = `${result.stdout}${result.stderr}`;
  return { status: result.status ?? -1, output, prose: output.replace(/\s+/g, " ") };
}

/** The bytes of a committed picture, or null when there is none. */
function committedBytes(roots: Roots, name: string): Buffer | null {
  const files = baselineFiles(CONDITIONS.theme, name, CONDITIONS.cssWidth, roots.baselineRoot);
  return fs.existsSync(files.png) ? fs.readFileSync(files.png) : null;
}

/** The conditions and crop recorded beside a committed picture. */
function committedRecord(
  roots: Roots,
  name: string,
): { conditions: CaptureConditions; crop: DeviceRect } {
  const files = baselineFiles(CONDITIONS.theme, name, CONDITIONS.cssWidth, roots.baselineRoot);
  return JSON.parse(fs.readFileSync(files.json, "utf8"));
}

/** Where the last run left this surface's frame and its record. */
function artefacts(roots: Roots, name: string) {
  return visualArtefactFiles(CONDITIONS.theme, name, CONDITIONS.cssWidth, roots.artefactRoot);
}

const token = (name: string) => `${CONDITIONS.theme}--${name}@${CONDITIONS.cssWidth}`;

describe("A pending visual difference, offered for acceptance", () => {
  it("prints_the_diff_and_how_much_of_it_is_marked_before_anything_can_be_accepted", () => {
    const roots = tempRoots("listing");
    const before = solid(24, 16, SURFACE);
    commit(roots, "sidebar", before);
    const changed: DeviceRect = { x: 4, y: 4, width: 3, height: 2 };
    aRedRun(roots, "sidebar", repainted(before, changed, [200, 40, 40]));

    const listed = run(roots);

    // Non-zero with nothing named, and the reason is the whole slice: a command that
    // regenerated on being asked nicely would be the blind regeneration §23.7 forbids.
    expect(listed.status).not.toBe(0);
    expect(listed.output).toContain(artefacts(roots, "sidebar").diff);
    // Counted out of the diff image itself. Six pixels were repainted, so six are marked,
    // and the box is the rectangle that was repainted rather than the whole surface.
    expect(listed.prose).toContain("6 of 384 pixels are marked");
    expect(listed.prose).toContain("all inside a 3x2 box at (4, 4)");
    // The frames come after the diff, in that order, because a reader who stops after two
    // lines has already seen which picture moved and by how much.
    expect(listed.output.indexOf("diff")).toBeLessThan(listed.output.indexOf("frames"));
    expect(committedBytes(roots, "sidebar")!.equals(encode(before))).toBe(true);
  });

  it("accepts_only_the_surface_named_and_leaves_the_other_where_it_was", () => {
    const roots = tempRoots("named");
    const before = solid(24, 16, SURFACE);
    commit(roots, "sidebar", before);
    commit(roots, "pane-header", before);
    aRedRun(roots, "sidebar", solid(24, 16, SURFACE_ONE_LEVEL_UP));
    aRedRun(roots, "pane-header", solid(24, 16, SURFACE_ONE_LEVEL_UP));

    const accepted = run(roots, token("sidebar"));

    expect(accepted.status).toBe(0);
    expect(accepted.prose).toContain(`Accepted ${token("sidebar")}`);
    const taken = fs.readFileSync(artefacts(roots, "sidebar").actual);
    expect(committedBytes(roots, "sidebar")!.equals(taken)).toBe(true);
    // The other surface differed just as much and was not named, so it is untouched: the
    // diff for it is still pending and its picture is still the one that was committed.
    expect(committedBytes(roots, "pane-header")!.equals(encode(before))).toBe(true);
    expect(accepted.prose).not.toContain(`Accepted ${token("pane-header")}`);
  });

  it("writes_the_frame_and_the_conditions_it_was_taken_under_together", () => {
    const roots = tempRoots("sidecar");
    const before = solid(24, 16, SURFACE);
    commit(roots, "sidebar", before);
    // The surface moved as well as changed, which is the case that makes copying the
    // picture alone wrong: the crop recorded beside it would describe where it used to be.
    const moved: DeviceRect = { x: 0, y: 8, width: 24, height: 16 };
    aRedRun(roots, "sidebar", solid(24, 16, SURFACE_ONE_LEVEL_UP), moved);

    expect(run(roots, token("sidebar")).status).toBe(0);

    const record = committedRecord(roots, "sidebar");
    expect(record.crop).toEqual(moved);
    expect(record.conditions).toEqual(CONDITIONS);
    // Byte-identical to the sidecar the run wrote, because the two files are copied
    // together rather than one of them being reconstructed.
    const committed = baselineFiles("light", "sidebar", 1440, roots.baselineRoot);
    expect(fs.readFileSync(committed.json)).toEqual(
      fs.readFileSync(artefacts(roots, "sidebar").record),
    );
  });

  it("names_both_frames_when_the_surface_changed_size_and_there_is_no_diff_to_look_at", () => {
    const roots = tempRoots("resized");
    commit(roots, "pane-header", solid(24, 16, SURFACE));
    const taller: DeviceRect = { x: 0, y: 0, width: 24, height: 20 };
    aRedRun(roots, "pane-header", solid(24, 20, SURFACE), taller);

    const listed = run(roots);

    // There is no per-pixel diff of two frames that are not the same size, so the run wrote
    // none. Listing only what has a diff would make the most visible kind of change the one
    // this command silently cannot see.
    expect(fs.existsSync(artefacts(roots, "pane-header").diff)).toBe(false);
    expect(listed.prose).toContain("24x20 device pixels and its picture is 24x16");
    expect(listed.output).toContain(artefacts(roots, "pane-header").actual);
    expect(listed.output).toContain(artefacts(roots, "pane-header").baseline);
    expect(listed.status).not.toBe(0);

    expect(run(roots, token("pane-header")).status).toBe(0);
    expect(committedRecord(roots, "pane-header").crop).toEqual(taller);
  });
});

describe("A difference this command will not take on trust", () => {
  it("exits_non_zero_saying_there_is_nothing_to_accept_when_no_run_left_a_difference", () => {
    const roots = tempRoots("clean");
    commit(roots, "sidebar", solid(24, 16, SURFACE));

    const nothing = run(roots);

    // The state means the last run matched every picture. Regenerating from it would
    // overwrite a baseline nobody had a reason to touch, so it fails rather than shrugging.
    expect(nothing.status).toBe(1);
    expect(nothing.prose).toContain("Nothing to accept");
    expect(nothing.prose).toContain("nobody had a reason to touch");
  });

  it("refuses_a_name_no_run_left_a_difference_for_and_lists_the_ones_it_did", () => {
    const roots = tempRoots("unknown");
    const before = solid(24, 16, SURFACE);
    commit(roots, "sidebar", before);
    commit(roots, "pane-header", before);
    aRedRun(roots, "sidebar", solid(24, 16, SURFACE_ONE_LEVEL_UP));

    const wrong = run(roots, token("pane-header"));

    expect(wrong.status).toBe(2);
    expect(wrong.prose).toContain(`nothing pending is called ${token("pane-header")}`);
    expect(wrong.prose).toContain(token("sidebar"));
    // A picture nobody has a difference for is exactly the one that must not move.
    expect(committedBytes(roots, "pane-header")!.equals(encode(before))).toBe(true);
  });

  it("accepts_nothing_at_all_when_one_of_several_names_is_wrong", () => {
    const roots = tempRoots("partial");
    const before = solid(24, 16, SURFACE);
    commit(roots, "sidebar", before);
    aRedRun(roots, "sidebar", solid(24, 16, SURFACE_ONE_LEVEL_UP));

    const mixed = run(roots, token("sidebar"), token("key-reference"));

    expect(mixed.status).toBe(2);
    // All or nothing: a half-applied acceptance leaves a tree holding one baseline somebody
    // meant to take and one they did not, with nothing to say which is which.
    expect(committedBytes(roots, "sidebar")!.equals(encode(before))).toBe(true);
    expect(mixed.prose).not.toContain("Accepted");
  });

  it("refuses_a_frame_measured_against_a_picture_from_another_display", () => {
    const roots = tempRoots("machine");
    const before = solid(24, 16, SURFACE);
    commit(roots, "sidebar", before);
    aRedRun(roots, "sidebar", solid(24, 16, SURFACE_ONE_LEVEL_UP));
    // The committed picture is a 1x one and this difference was measured at 2x. A run
    // cannot produce that — `refuseUnlessComparable` fails before comparing and writes
    // nothing — so the way it arrives is an artefact directory from somewhere else, which
    // is precisely the case where accepting looks harmless and commits somebody else's
    // display as what Tervin looks like.
    const files = baselineFiles("light", "sidebar", 1440, roots.baselineRoot);
    fs.writeFileSync(
      files.json,
      `${JSON.stringify({ conditions: { ...CONDITIONS, scaleFactor: 1 }, crop: CROP }, null, 2)}\n`,
    );

    const refused = run(roots, token("sidebar"));

    expect(refused.status).toBe(2);
    expect(refused.prose).toContain("report about the machine, not about the app");
    expect(committedBytes(roots, "sidebar")!.equals(encode(before))).toBe(true);
    // And it says so in the listing too, before anybody types the name.
    expect(run(roots).prose).toContain("refused");
  });

  it("refuses_a_frame_with_no_conditions_recorded_beside_it", () => {
    const roots = tempRoots("orphan");
    const before = solid(24, 16, SURFACE);
    commit(roots, "sidebar", before);
    aRedRun(roots, "sidebar", solid(24, 16, SURFACE_ONE_LEVEL_UP));
    // What an artefact directory written by an older build looks like: the frames are
    // there and nothing says what they were taken under.
    fs.rmSync(artefacts(roots, "sidebar").record);

    const refused = run(roots, token("sidebar"));

    expect(refused.status).toBe(2);
    expect(refused.prose).toContain("no conditions were recorded beside this frame");
    expect(committedBytes(roots, "sidebar")!.equals(encode(before))).toBe(true);
  });

  it("refuses_a_token_whose_picture_would_land_outside_the_pictures_directory", () => {
    const roots = tempRoots("escape");
    const before = solid(24, 16, SURFACE);
    commit(roots, "sidebar", before);
    aRedRun(roots, "sidebar", solid(24, 16, SURFACE_ONE_LEVEL_UP));
    // The destination is built from a filename found on disk. A directory entry cannot
    // hold a separator, but it can begin `..--`, which puts the write one directory above
    // the pictures — and the file it would overwrite there is the real `sidebar@1440.png`.
    const written = visualArtefactFiles("light", "sidebar", 1440, roots.artefactRoot);
    const escaping = path.join(roots.artefactRoot, "..--sidebar@1440");
    fs.copyFileSync(written.actual, `${escaping}.actual.png`);
    fs.copyFileSync(written.record, `${escaping}.json`);
    const above = path.join(roots.baselineRoot, "..", "sidebar@1440.png");
    fs.writeFileSync(above, encode(before));
    fs.writeFileSync(
      path.join(roots.baselineRoot, "..", "sidebar@1440.json"),
      `${JSON.stringify({ conditions: CONDITIONS, crop: CROP }, null, 2)}\n`,
    );

    const refused = run(roots, "..--sidebar@1440");

    expect(refused.status).toBe(2);
    expect(refused.prose).toContain("outside the pictures directory");
    expect(fs.readFileSync(above).equals(encode(before))).toBe(true);
  });

  it("has_no_option_that_accepts_every_pending_difference", () => {
    const roots = tempRoots("all");
    const before = solid(24, 16, SURFACE);
    commit(roots, "sidebar", before);
    commit(roots, "pane-header", before);
    aRedRun(roots, "sidebar", solid(24, 16, SURFACE_ONE_LEVEL_UP));
    aRedRun(roots, "pane-header", solid(24, 16, SURFACE_ONE_LEVEL_UP));

    for (const bulk of ["--all", "-a", "--yes", "--force"]) {
      const attempt = run(roots, bulk);
      expect(attempt.status).toBe(2);
      expect(attempt.prose).toContain(`unknown option ${bulk}`);
    }
    // Not one of the two pictures moved, which is the claim: accepting several is possible
    // only by naming several.
    expect(committedBytes(roots, "sidebar")!.equals(encode(before))).toBe(true);
    expect(committedBytes(roots, "pane-header")!.equals(encode(before))).toBe(true);
  });
});

describe("The command as the repository wires it up", () => {
  it("looks_in_the_directories_the_suite_writes_and_stores_its_pictures_in", () => {
    // Run with no options at all, so the defaults are what answer. They are restated in a
    // `.mjs` that cannot import a `.ts`, and a command pointed at a directory nothing
    // writes into would report that everything is fine for ever.
    const bare = spawnSync(process.execPath, [command], { encoding: "utf8", cwd: repoRoot });
    const output = `${bare.stdout}${bare.stderr}`;

    expect(output).toContain(VISUAL_ARTEFACT_ROOT);
    expect(output).toContain(BASELINE_ROOT);
    // Whatever this checkout's artefact directory holds, a run that names no surface
    // accepts nothing, and it says so with an exit code.
    expect(bare.status).not.toBe(0);
  });

  it("is_reachable_as_pnpm_e2e_baseline_without_building_or_launching_anything", () => {
    const scripts = JSON.parse(
      fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"),
    ).scripts;

    expect(scripts["e2e:baseline"]).toBe("node scripts/e2e-baseline.mjs");
    // Deliberately not chained behind `e2e:build`, unlike every other e2e script here.
    // This command takes no picture: it decides about the ones the last run left, and
    // making it rebuild the app first would suggest otherwise.
    expect(scripts["e2e:baseline"]).not.toContain("e2e:build");
  });
});
