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
import { afterEach, describe, expect, it } from "vitest";
import {
  CAPTURE_NOTICE_FILE,
  MISSING_FRAME_SUFFIX,
  writeCaptureNotice,
  writeMissingFrameNote,
} from "./screenshots";

const here = path.dirname(fileURLToPath(import.meta.url));

const scratch: string[] = [];

afterEach(() => {
  while (scratch.length > 0) fs.rmSync(scratch.pop()!, { recursive: true, force: true });
});

/** Removed after the case that asked for it, so runs do not pile up in `$TMPDIR` (#400). */
function tempDir(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `tervin-shots-${name}-`));
  scratch.push(dir);
  return dir;
}

/**
 * The note as a reader takes it in, with the hard wrapping collapsed.
 *
 * The claims below are about sentences, and the note is wrapped to 88 columns; without
 * this, rewrapping a paragraph turns a test red without changing a word of what it says.
 */
function flowed(dir: string): string {
  return fs.readFileSync(writeCaptureNotice(dir), "utf8").replace(/\s+/g, " ");
}

describe("The screenshot directory", () => {
  it("tells_a_reader_the_frames_are_never_compared_to_anything", () => {
    const text = flowed(tempDir("notice"));

    // The words a person scanning the file has to come away with. Asserted rather than
    // "a file exists", because a note that hedged — "screenshots from the e2e run" —
    // would leave exactly the impression this exists to prevent.
    expect(text).toContain("captured, not compared");
    expect(text).toContain("No frame in this directory is a baseline");
    expect(text).toContain("nothing here is compared with anything");
    // The narrow version of a sentence that used to be broad. It said "no run goes red
    // because of what a window looked like" until three scenarios in `appearance.e2e.ts`
    // started doing exactly that; what remains true is that no *frame in this directory*
    // is what decides.
    expect(text).toContain("no frame in this directory decides whether a run is green");
  });

  it("sends_a_reader_to_the_baselines_rather_than_leaving_them_looking_here", () => {
    // The correction spec 23.7.4 forced, and the one this note was always going to have to
    // survive. It said "There are no baselines" as its second sentence; six committed
    // pictures later that was false, and a reader who had just watched
    // `every_baselined_surface_matches_the_picture_committed_beside_it` go red would have
    // been holding an artefact of that run denying the run happened.
    //
    // The pictures went again when the v3 shell replaced the bands they were of, and came
    // back on 2026-09-13 recorded against that shell. What a reader needs is the *place* and
    // how much is in it, and the count is the half that has now moved in both directions, so
    // it lives in the sentence rather than in the reason beside it.
    const text = flowed(tempDir("elsewhere"));

    expect(text).toContain("There is a place for baselines and there are twelve in it");
    expect(text).toContain("tests/e2e/baselines/");
    // Where the diff for a visual failure actually lands, which is the thing a reader in
    // this directory after a red run is looking for and will not find here.
    expect(text).toContain("artifacts/e2e/visual/");
    expect(text).toContain("not to this directory");
    // And what to do with it once found. A reader holding the artefacts of a red run is
    // the person most likely to reach for the blunt instrument, so the note names the
    // command that makes them look before it writes anything.
    expect(text).toContain("pnpm e2e:baseline");
    expect(text).toContain("refuses to touch a picture nobody named");
  });

  it("says_how_many_pictures_are_stored_and_at_which_widths", () => {
    // Two things a reader in this directory acts on: whether there is anything to compare
    // against, and the widths a picture is stored at. The count was "six", then "twelve",
    // then none when the v3 shell replaced both bands the pictures were of and the window
    // minimum moved past the narrow one, and it is twelve again since 2026-09-13. A note
    // saying "twelve committed pictures" beside an empty directory is the same species of
    // wrong as one saying the directory is empty beside twelve, which is why this asserts
    // the number and the date it stopped being none rather than either sentence's reason.
    const text = flowed(tempDir("counts"));

    expect(text).toContain("there are twelve in it");
    expect(text).toContain("It was empty until 2026-09-13");
    expect(text).toContain("900 and 1440 CSS pixels");
    expect(text).toContain("what each picture was taken on");
  });

  it("names_what_is_compared_and_what_beside_it_is_only_photographed", () => {
    // The correction that runs the other way from every one above it. Those retracted an
    // absence that had stopped being true; this one bounds a presence. The note listed the
    // three compared surfaces and then stopped, and a reader holding a frame of Review or
    // of the inspector had no way to learn that nothing decides whether it is right —
    // which is the impression this whole file exists to prevent, arriving through the
    // paragraph that was added to prevent it.
    const text = flowed(tempDir("bounds"));

    expect(text).toContain("Everything else in these frames is only photographed");
    // Named rather than implied by omission. "Three surfaces are compared" leaves the
    // reader to work out the complement of a set they cannot see; the surfaces they are
    // actually looking at in this directory are the ones worth spelling.
    expect(text).toContain("the terminal well and the pane drawn in it");
    expect(text).toContain("eighteen of the nineteen dialogs in the product");
    expect(text).toContain("a frame in this directory is the whole of the evidence");
  });

  it("says_a_committed_picture_holds_for_one_display_and_one_os_release", () => {
    // What "there are baselines" reads as if left alone: this is checked, anywhere, by
    // anybody. Neither half survives contact with `refuseUnlessComparable` — a picture is
    // a claim about one scale factor and one macOS major version, and on any other machine
    // the run declines to compare rather than going red. A reader who does not know that
    // reads a refusal as a broken harness.
    const text = flowed(tempDir("conditions"));

    expect(text).toContain("holds for one display and one operating system");
    expect(text).toContain("the scale factor and the macOS version it was taken under");
    expect(text).toContain("refuses to compare rather than reporting a difference");
  });

  it("names_the_three_claims_that_do_go_red_for_what_the_window_looked_like", () => {
    // The correction this file exists to keep honest, in its second round. A reader who
    // has just watched `the_well_is_a_surface_of_its_own_…` go red and then
    // opens a note saying no run goes red for how a window looked has been told something
    // false by the artefacts of the very run that disproved it.
    const text = flowed(tempDir("claims"));

    expect(text).toContain("draws the corner --radius specifies");
    expect(text).toContain(
      "the well is a surface of its own and under the dark theme nothing the window paints is as dark as it",
    );
    expect(text).toContain("no text outside the terminal renders below 10.5px");
    // And the boundary that keeps them from reading as a baseline suite: they are measured
    // against the design system's tokens, not against a stored picture.
    expect(text).toContain("never against a stored picture");
  });

  it("names_the_one_scenario_that_compares_two_frames_rather_than_overstating_the_absence", () => {
    // The note used to say "no scenario compares one frame to another", which stopped
    // being true the moment `appearance.e2e.ts` photographed a crop twice. An absence
    // stated more broadly than it holds is worse than the impression it was written to
    // prevent, because a reader has no reason to doubt it.
    const text = flowed(tempDir("determinism"));

    expect(text).toContain("tests/e2e/appearance.e2e.ts");
    // The distinction the whole paragraph turns on: it catches a window that rendered
    // differently twice, not a window whose design changed.
    expect(text).toContain("never when the window changed");
    expect(text).toContain("writes nothing into this directory");
  });

  it("says_the_comparison_primitive_exists_without_letting_it_read_as_a_regression_suite", () => {
    // `tests/e2e/image.ts` can read a PNG and report how two frames differ, which is
    // the half of this claim that changed. Leaving the note saying "no image diff"
    // would have been a stated absence that had stopped being true — worse than the
    // impression it was written to prevent, because a reader would trust it.
    const text = flowed(tempDir("primitive"));

    expect(text).toContain("tests/e2e/image.ts");
    expect(text).toContain("Nothing captured here is passed to it");
    expect(text).toContain("no stored frame to compare one of these against");
  });

  it("keeps_the_determinism_scenario_distinct_from_the_baselines_that_now_exist", () => {
    // The sentence most at risk of quietly becoming untrue, and the reason it is worth a
    // test of its own now rather than less: the note describes two things that compare
    // frames, and only one of them stores anything. A reader who collapses them has been
    // told that a determinism check is a regression test.
    const text = flowed(tempDir("baselines"));

    expect(text).toContain("it stores no frame and compares nothing across runs");
  });

  it("points_at_the_documents_that_say_what_each_lane_proves", () => {
    const dir = tempDir("scheduled");

    const text = fs.readFileSync(writeCaptureNotice(dir), "utf8");

    // Both documents this used to require are deleted, and `docs/v1/` with them, so the
    // notice pointed a reader at two files that are not there. What replaces them is the
    // one pointer that resolves plus a sentence saying the other two are gone, which is
    // the honest shape: a notice that quietly dropped them would read as though nothing
    // had ever explained what the lane proves.
    //
    // `docs/TESTING` without the extension, deliberately: the citation scanner in
    // `docs.citations.test.ts` reads any shouty `docs/` path ending in the markdown
    // extension, so spelling the full path here to assert its absence would itself be a
    // dead citation. The shorter prefix asserts strictly more and cites nothing. Writing
    // the first version of this comment created exactly that, which is the whole reason
    // the scanner is worth having.
    expect(text).not.toContain("docs/v1/");
    expect(text).not.toContain("docs/TESTING");
    expect(text).toContain("were both deleted");
    // How to regenerate, which is what a person holding a red visual run next needs and
    // is deliberately not a single command. See tests/e2e/baselines/README.md.
    expect(text).toContain("tests/e2e/baselines/README.md");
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

    expect(conf).toContain(
      'import { scenarioFrameName, writeCaptureNotice, writeMissingFrameNote } from "./screenshots"',
    );
    expect(conf).toContain("writeCaptureNotice(screenshotDir)");
  });

  it("names_every_frame_through_this_module_rather_than_through_a_second_slug", () => {
    // The slug was a local function in `wdio.conf.ts` until the Warden reporter had to
    // cite the file that config writes. A rule derived in two places agrees until one of
    // them is edited, and the failure is silent both ways round: a reporter naming a file
    // nobody wrote, and a frame nobody cites.
    const conf = fs.readFileSync(path.join(here, "wdio.conf.ts"), "utf8");

    expect(conf).toContain("scenarioFrameName(test.parent, test.title, outcome)");
    expect(conf).toContain('scenarioFrameName(test.parent, test.title, "hook-failed")');
    expect(conf).not.toContain("function slug(");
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
