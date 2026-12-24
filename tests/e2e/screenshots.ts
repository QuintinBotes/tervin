/**
 * The note that a run leaves beside the frames it captured.
 *
 * `artifacts/e2e/screenshots/` fills with PNGs on every run, and a directory of pictures
 * produced by a test suite reads as a visual regression suite to anyone who did not write
 * this harness. Nothing reads *these* files back: no assertion opens one, and none of
 * them is a baseline. The guide that used to say so was deleted, and saying it in a guide
 * was never sufficient anyway: the person most likely to be misled is the one running
 * `ls` in this directory after a red run, so the claim travels with the artefacts.
 *
 * One scenario does now compare two frames — `appearance.e2e.ts` photographs a region
 * twice and requires the two to be identical — and the note says so rather than leaving a
 * reader to discover it. An absence stated too broadly is worse than one stated narrowly,
 * because the reader trusts it.
 *
 * The same correction was forced a second time, and by a bigger change. The note said "no
 * run goes red because of what a window looked like", and three scenarios in that same
 * spec now do exactly that: an overlay's corner, the well being a surface of its own, and
 * the type floor are each asserted against the rendered window under both chromes. The
 * sentence that survives is the narrow one — no frame *in this directory* decides whether
 * a run is green — and the three claims are named beside it, because a reader who has just
 * watched one of them go red would otherwise be reading a file that denies it happened.
 *
 * And a third time, by the change this note was always going to have to survive: there
 * *are* baselines now. Spec 23.7.4 committed six pictures under `tests/e2e/baselines/`
 * and a run does go red when one of them stops matching. The sentence "there are no
 * baselines in this repository" is simply false, and a note that kept it would be the
 * artefacts of a run contradicting the run itself. What survives is the sentence about
 * *this directory* — no frame here is a baseline, is compared with one, or decides
 * anything — and the note now says where the real ones are, because a reader who has
 * just seen a visual failure needs to be sent to them rather than told they do not exist.
 *
 * A fourth time, and it is only a count: spec 23.7.6 took those six to twelve by adding
 * the collapsed shell at 720. Both counts are now wrong in the other direction. The v3
 * shell replaced the bands those pictures were of and the window minimum went to 1280, so
 * every one of the twelve was a picture of something the product no longer draws, and they
 * were deleted rather than left failing. The note says there are none and where the empty
 * directory explains itself, because "there are baselines" and "there are none" are both
 * things a reader looking at frames has to be told correctly.
 *
 * A fifth time, and this one is the reverse of the other four. Those corrected an absence
 * that had stopped being true; this corrects a *presence* stated without its boundary. The
 * note named the three surfaces that are compared and then said nothing at all about the
 * rest, which leaves a reader holding a frame of Review or of the inspector with no way to
 * tell whether anything decides that it is right. Nothing does. So the note now names both
 * halves — what is compared, and what is only photographed — and says what a committed
 * picture is worth off the machine it was taken on, because "there are baselines" reads as
 * "this is checked everywhere, on any machine" and neither clause of that is true.
 *
 * A sixth time, and it is the count swinging back. Twelve pictures were recorded against the
 * v3 shell on 2026-09-13, so "there are none in it", "It is empty" and "until the pictures
 * are recorded again it goes red saying there is nothing to compare against" are all false
 * together, and the last of them is the one that would mislead worst: a reader holding a red
 * visual run would be told by that run's own artefacts that the failure cannot be a picture
 * having stopped matching. The count is in the note rather than the reason, because this
 * sentence has now been wrong in both directions and a number is the part that moves.
 */
import fs from "node:fs";
import path from "node:path";

/**
 * Filesystem-safe name for a test title, so a screenshot can be found by eye.
 *
 * This lived in `wdio.conf.ts`, beside the one call that used it, until a second reader
 * arrived: `warden-reporter.ts` has to name the frame `afterTest` already saved for a
 * scenario, and it cannot photograph anything itself. A slug derived in two places is two
 * rules that agree right up until one of them is edited, and the failure would be silent
 * in both directions, a reporter naming a file nobody wrote and a frame nobody cites.
 *
 * `slice(0, 80)` because a scenario title here runs to a sentence and a path component
 * has a limit; 80 is long enough that no two titles in this suite collide on it.
 */
export function frameSlug(title: string): string {
  return title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 80);
}

/**
 * What a scenario's frame is called, without the `.png`.
 *
 * The outcome is in the name rather than in a directory, so a red run's evidence is one
 * `ls` away. `hook-failed` is a third value beside `passed` and `failed`, and it belongs
 * to a hook rather than to a scenario, which is why this takes the word rather than a
 * boolean.
 */
export function scenarioFrameName(suite: string, title: string, outcome: string): string {
  return `${frameSlug(suite)}--${frameSlug(title)}--${outcome}`;
}

/**
 * `README.txt` rather than a dotfile: this exists to be seen. It also sorts above every
 * `<suite>--<test>--*.png` in a C-locale listing, and no glob over `*.png` picks it up.
 */
export const CAPTURE_NOTICE_FILE = "README.txt";

/**
 * What the note says. Exported so a test asserts the text a reader gets rather than the
 * fact that some file was written.
 */
export const CAPTURE_NOTICE = `These screenshots are captured, not compared.

Nothing in Tervin's test suite reads them back. No frame in this directory is a baseline,
nothing here is compared with anything, and no frame in this directory decides whether a
run is green. A frame here is evidence for a person: what to look at when a scenario
fails, and the only record of what the window held at a commit. Most of what a design
change moves — spacing, a label's wording, a border — turns no run red, and no file in
this directory will tell you about it unless you open it and look.

There is a place for baselines and there are twelve in it. tests/e2e/baselines/ stores the
sidebar, the first pane's header and one overlay card, under both themes, at 900 and 1440 CSS
pixels, the window minimum and the width the window opens at. It was empty until 2026-09-13:
the v3 shell replaced both bands and moved the minimum, so the twelve pictures stored before
that were pictures of something the product no longer draws, and they were deleted rather
than left failing. Spec 048 did the same to the twelve recorded then, removing the top bar,
the status bar and the three chromes they were taken under, and the twelve in it now were
recorded against that interface on 2026-11-16.
tests/e2e/visual.e2e.ts photographs those three surfaces at both widths and requires each to
match the picture beside it, so a run does go red for what a window looked like.
A failure writes its diff to artifacts/e2e/visual/, not to this directory, and names the
surface, the theme and the width in the filename. pnpm e2e:baseline is what accepts one: it
prints every diff it found, with how many pixels are marked in each, and refuses to touch a
picture nobody named. tests/e2e/baselines/README.md is why it works that way, and it says
what each picture was taken on.

Three surfaces are compared. Everything else in these frames is only photographed.

  Compared, against a committed picture: the sidebar, the header of the first pane, and the
  keyboard reference's card together with the ring that sets it off from the page.

  Only photographed, with nothing deciding whether any of it is right: the terminal well
  and the pane drawn in it below its header, the bodies of the nine surfaces this tree has
  built (Terminal, Board, Agents, Review, History, Graph, Usage, Diagnostics, Settings), the file
  explorer, the tab strip, the keyboard hint bar, the notice rail, the inspector, the
  permission sheet, and eighteen of the nineteen dialogs in the product. For those, a frame
  in this directory is the whole of the evidence, and reading it is the whole of the check.

  SURFACES in ui/src/App.tsx was eight after spec 048 and is nine since spec 010 added
  Graph on 2026-11-16. Usage was hidden and drawn nowhere until spec 011 built it the same
  day, which is when it joined this list. This paragraph said eight until 2026-12-09.

  This paragraph named twelve surfaces until 2026-11-16, months after spec 048 made them
  eight, which is the third time it has fallen behind.

  This paragraph has now fallen behind twice, which is worth saying plainly. It named
  Tasks and omitted Ledger until 2026-08-31; it named seven surfaces and called Specs
  "Plan" until 2026-09-14, by which time the v3 shell had been drawing twelve for a week.
  Board joined the built list on 2026-09-14 with phase 3's task 8, in the same commit that
  built it; Runs joined in task 14 and loads when opened; Overview joined on 2026-11-14. A launch opened on Board until
  2026-11-14 and opens on the Terminal since.
  Updating the notice beside the implementation is the only way this paragraph stays true.
  Both times the defect was the same one CLAUDE.md's one-list rule exists to prevent, and
  both times it turned up in the notice that describes the list rather than in the list
  itself, where a test would have caught it. Nothing asserts this text against SURFACES.
  Read it as prose that was true when somebody last checked, and check it.

A committed picture holds for one display and one operating system, which is another
reason none of them is kept here. Each carries the theme, the CSS viewport, the scale
factor and the macOS version it was taken under, and a run on a machine that differs
refuses to compare rather than reporting a difference that is about the machine: a 1x
display photographs the same window at half the size, and text rasterisation moves with a
macOS major release. The frames in this directory carry no conditions at all, because
nothing compares them under any.

Three further claims go red for what the window looked like, and they are measured off
the live window rather than off anything stored. tests/e2e/appearance.e2e.ts asserts,
under both themes, that every overlay draws the corner --radius specifies, that the
well is a surface of its own and under the dark theme nothing the window paints is as dark
as it, and that no text outside the terminal renders below 10.5px. They read the running document and the frame it produced and compare
them against the design system's own tokens, never against a stored picture.

One scenario also compares two frames, and it is not a baseline.
tests/e2e/appearance.e2e.ts photographs one region of the window twice, a quarter of a
second apart, and requires the two to be identical. It goes red when the window failed to
render the same thing twice, never when the window changed: it stores no frame and
compares nothing across runs. It writes nothing into this directory, and the frames it
compares are held in memory and discarded.

The primitive underneath all of that is tests/e2e/image.ts, which reads a PNG and reports
how two frames differ. Nothing captured here is passed to it: the frames it compares come
from tests/e2e/baselines/ and from captures held in memory, and there is no stored frame
to compare one of these against.

tests/e2e/baselines/README.md says how these are regenerated and what the baseline lane
proves. The guide that used to say what each lane proves, and the specification the lane
was built to, were both deleted: neither is in the tree to point at.
`;

/** Write the note into `dir`, and return the path written. */
export function writeCaptureNotice(dir: string): string {
  const file = path.join(dir, CAPTURE_NOTICE_FILE);
  fs.writeFileSync(file, CAPTURE_NOTICE);
  return file;
}

/**
 * Suffix for the note left where a frame could not be taken.
 *
 * `.txt`, and never `.png`: a zero-byte or placeholder image would be a picture that
 * claims to show the window. It sorts immediately before the frame's own name in a
 * C-locale listing (`-` precedes `.`), so the gap is visible where the reader is
 * already looking, and no glob over `*.png` picks it up.
 */
export const MISSING_FRAME_SUFFIX = "--no-frame.txt";

/**
 * What is left behind when the window cannot be photographed.
 *
 * The failure this suite actually produces is the application going away, and a
 * screenshot is taken through the same WebDriver server the scenario drives — so the
 * run that most needs a picture is the run that cannot have one. Saying nothing meant
 * a red CI job uploaded an artefact bundle whose only frames were from passing
 * scenarios, which reads as evidence that the failing one was never reached.
 */
export function missingFrameNote(scenario: string, reason: string, appState: string): string {
  return `No frame was captured for this scenario.

Scenario:    ${scenario}
Reason:      ${reason}
Application: ${appState}

A screenshot is taken through the WebDriver server inside the application, so a window
that has already gone cannot be photographed. There is no frame for this scenario and
this file is not one; what the application itself wrote is in artifacts/e2e/logs/
(app-stdout.log and app-stderr.log), and the scenario ledger is in logs/scenarios.log.
`;
}

/** Write that note for `scenario` into `dir`, and return the path written. */
export function writeMissingFrameNote(
  dir: string,
  scenario: string,
  reason: string,
  appState: string,
): string {
  const file = path.join(dir, `${scenario}${MISSING_FRAME_SUFFIX}`);
  fs.writeFileSync(file, missingFrameNote(scenario, reason, appState));
  return file;
}
