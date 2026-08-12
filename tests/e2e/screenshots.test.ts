/**
 * What a person finds in the screenshot directory, and whether it can be mistaken for a
 * regression suite.
 *
 * The last claim here reads `wdio.conf.ts` as text rather than importing it. That is not
 * laziness: the config does its artefact work at module scope — it kills a leftover app,
 * empties the artefacts directory and builds the fixture profile — so importing it from a
 * unit test would take a running desktop suite apart. What the source read catches is the
 * one regression that matters, the wiring being renamed or dropped while the module it
 * calls still passes its own tests.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CAPTURE_NOTICE_FILE,
  MISSING_FRAME_SUFFIX,
  writeCaptureNotice,
  writeMissingFrameNote,
} from "./screenshots";

const here = path.dirname(fileURLToPath(import.meta.url));

/** A directory that goes away with the machine rather than with this file. */
function tempDir(name: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `tervin-shots-${name}-`));
}

describe("The screenshot directory", () => {
  it("tells_a_reader_the_frames_are_never_compared_to_anything", () => {
    const dir = tempDir("notice");

    const text = fs.readFileSync(writeCaptureNotice(dir), "utf8");

    // The words a person scanning the file has to come away with. Asserted rather than
    // "a file exists", because a note that hedged — "screenshots from the e2e run" —
    // would leave exactly the impression this exists to prevent.
    expect(text).toContain("captured, not compared");
    expect(text).toContain("no baselines");
    expect(text).toContain("no image diff");
  });

  it("names_the_deferred_slice_so_the_absence_reads_as_scheduled_rather_than_forgotten", () => {
    const dir = tempDir("scheduled");

    const text = fs.readFileSync(writeCaptureNotice(dir), "utf8");

    expect(text).toContain("docs/v1/specs/23-e2e-verification.md");
    expect(text).toContain("23.7");
    expect(text).toContain("docs/TESTING.md");
  });

  it("keeps_the_notice_when_the_previous_runs_frames_are_swept", () => {
    // The sequence `wdio.conf.ts` runs at launcher scope: empty the directory whole, then
    // recreate it, then write the note. Written down as a test because the ordering is
    // the whole of it — a note written before the sweep is deleted by its own run and the
    // directory then fills with unexplained pictures.
    const dir = tempDir("swept");
    fs.writeFileSync(path.join(dir, "last-run--a-test--passed.png"), "stale");
    writeCaptureNotice(dir);

    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    writeCaptureNotice(dir);

    expect(fs.readdirSync(dir)).toEqual([CAPTURE_NOTICE_FILE]);
  });

  it("is_written_by_the_harness_and_not_only_by_this_test", () => {
    const conf = fs.readFileSync(path.join(here, "wdio.conf.ts"), "utf8");

    expect(conf).toContain('import { writeCaptureNotice, writeMissingFrameNote } from "./screenshots"');
    expect(conf).toContain("writeCaptureNotice(screenshotDir)");
  });
});

describe("A scenario whose window could not be photographed", () => {
  it("leaves_a_note_under_the_scenarios_own_name_rather_than_nothing_at_all", () => {
    // The failure this suite actually produces. `capture()` swallows the error by
    // design — a screenshot failure must not stand in for the assertion failure — and
    // for the app-died case that meant the red scenario was the one with no evidence,
    // in a run whose whole purpose was to produce some.
    const dir = tempDir("no-frame");

    const file = writeMissingFrameNote(
      dir,
      "a-restart--the-workspace-comes-back--failed",
      "Failed to fetch: connect ECONNREFUSED 127.0.0.1:4445",
      "not running",
    );

    expect(path.basename(file)).toBe(
      `a-restart--the-workspace-comes-back--failed${MISSING_FRAME_SUFFIX}`,
    );
    const text = fs.readFileSync(file, "utf8");
    expect(text).toContain("No frame was captured");
    expect(text).toContain("ECONNREFUSED");
    // Whether the app was still there is the first thing anyone reading this asks,
    // and it decides which of the two logs below is worth opening.
    expect(text).toContain("Application: not running");
    expect(text).toContain("app-stderr.log");
  });

  it("is_never_a_png_because_a_placeholder_frame_would_be_a_claim_about_the_window", () => {
    const dir = tempDir("no-png");

    writeMissingFrameNote(dir, "settings-terminal-font--applies--failed", "no such session", "not running");

    // A red run's evidence is read by globbing this directory for frames. A file that
    // answered that glob without showing the window is worse than the gap it fills.
    expect(fs.readdirSync(dir).filter((n) => n.endsWith(".png"))).toEqual([]);
  });

  it("is_wired_into_the_capture_the_harness_actually_uses", () => {
    const conf = fs.readFileSync(path.join(here, "wdio.conf.ts"), "utf8");

    // The note only counts if it is written from the branch that runs when the window
    // is gone; a helper nothing calls is the state this replaced.
    expect(conf).toContain("writeMissingFrameNote(");
    expect(conf).toContain("await browser.saveScreenshot(file);");
  });
});
