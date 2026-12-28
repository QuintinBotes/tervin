/**
 * The README describes the product the source actually builds.
 *
 * The README is the file a stranger reads first, and it went stale the ordinary way:
 * every slice updated the document it touched and none updated this one, so it
 * described a terminal with Blocks, Threads and Rules while the tree had grown
 * triggers, `.tervin/`, universal search, a completion driver, worktree-isolated
 * Threads and three more surfaces. Prose does not fail to compile, so the only thing
 * that catches that is a check that reads both.
 *
 * What is checkable is a claim with a counterpart in the source: a chord, a surface
 * list, the set of things a trigger can be asked to do. Each of those has already been
 * wrong in this repository — `SURFACES` in `App.tsx` records that History was bound to
 * ⌘5 in one list and ⌘7 in another, and the interface printed six chords that named
 * actions bound elsewhere. A sentence about *why* a decision was made is not checkable
 * here and is not meant to be; that is what review is for.
 *
 * It lives under `ui/` because that is vitest's root, beside `docs.changelog.test.ts`
 * and `docs.references.test.ts`, which read the repository's Markdown for the same
 * reason.
 */

import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { readAsWritten } from "./aswritten.testkit";
import { join } from "node:path";
import { boundChords, chordsPrinted } from "./doc-chords";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");

const README = readFileSync(join(REPO, "README.md"), "utf8");

/**
 * The README with its line wrapping and blockquote markers folded away.
 *
 * A sentence in this file is wrapped at whatever column it reached, and the status
 * notice is a blockquote on top of that, so half the sentences worth asserting about
 * are split across a `\n> `. Matching the flattened text means a claim can be checked
 * as the sentence a reader sees rather than as the two fragments the file stores, and
 * re-wrapping a paragraph does not fail a check about what it says.
 */
const FLAT = README.replace(/\n>?[ \t]*/g, " ");
const APP = readAsWritten(join(REPO, "ui", "src", "App.tsx"));
const TRIGGER = readFileSync(join(REPO, "crates", "block-engine", "src", "trigger.rs"), "utf8");

/** One `## ` section's text, from its heading to the next heading at that level. */
function section(heading: string): string {
  const start = README.indexOf(`\n${heading}`);
  expect(start, `README.md no longer has a section headed "${heading}"`).toBeGreaterThan(-1);
  const rest = README.slice(start + heading.length + 1);
  const end = rest.indexOf("\n## ");
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * The labels of `SURFACES`, read out of `App.tsx` as text.
 *
 * Importing it would pull the whole workspace component and a DOM with it, for a list
 * of seven strings. Reading the literal is what the other documentation tests do, and
 * the assertion below on the count is what stops a regex that silently matched nothing
 * from reporting a clean result.
 */
function surfaceLabels(): string[] {
  const start = APP.indexOf("export const SURFACES");
  expect(start, "App.tsx no longer exports SURFACES").toBeGreaterThan(-1);
  const literal = APP.slice(start, APP.indexOf("\n];", start));
  return [...literal.matchAll(/label:\s*"([^"]+)"/g)].map((m) => m[1]!);
}

/** The variants of `TriggerAction`, read out of `trigger.rs` as text. */
function triggerActions(): string[] {
  const start = TRIGGER.indexOf("pub enum TriggerAction {");
  expect(start, "trigger.rs no longer declares TriggerAction").toBeGreaterThan(-1);
  const body = TRIGGER.slice(start, TRIGGER.indexOf("\n}", start));
  return [...body.matchAll(/^ {4}([A-Z][A-Za-z]*)/gm)].map((m) => m[1]!);
}

/**
 * How the README accounts for each thing a trigger can be asked to do.
 *
 * A map rather than a keyword list, because the claim is stronger than "the word
 * appears": `Highlight` is stored and performed nowhere, so the README naming it
 * alongside the four that work would be the exact kind of fake feature parity the
 * honesty rule exists to stop. The keys are asserted against the enum, so a sixth
 * action fails here before anyone has to notice the README never learned about it.
 */
const ACCOUNTED_FOR: Record<string, RegExp> = {
  Notify: /\*\*notify\*\*/,
  Capture: /\*\*capture\*\*/,
  Run: /\*\*run\*\*/,
  StartThread: /\*\*start a Thread\*\*/,
  Highlight: /`highlight` is accepted, stored, and performed nowhere/,
};

/**
 * The number word the surfaces heading opens with, for counts a heading might plausibly
 * carry. A heading that says seven while the source builds eight is a wrong number in
 * the first sentence of the section that lists them.
 */
const COUNT_WORDS = [
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
];



describe("what the README says about the product", () => {
  it("every_chord_the_readme_prints_is_the_chord_the_keymap_binds", () => {
    // The README documents macOS, which is the only platform anything has been run on,
    // so it prints the Apple spelling. `formatChord` answers for the platform it is
    // asked on and node is not one, hence the stub: this compares the README against
    // the product's own formatter rather than against a second copy of its rules.
    //
    // The scan itself moved to `doc-chords.ts` when `docs.chords.test.ts` began holding
    // every other document to the same two questions. This one stays because the README
    // is a different claim from theirs — it is the file a stranger reads first, and a
    // dead chord in it is worth its own failure with its own sentence — but the shape
    // that finds a chord, and the answer for what the product prints, are read from
    // there rather than kept a second time here.
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    const bound = boundChords();
    const printed = [...new Set(chordsPrinted(README).map((found) => found.chord))];
    expect(printed.length, "the scan found no chords in the README at all").toBeGreaterThan(5);

    expect(
      printed.filter((chord) => !bound.has(chord)).sort(),
      `The README prints a chord no default binding produces. A reader trying it gets ` +
        `nothing, and a chord that does nothing is indistinguishable from a feature ` +
        `that is missing. Fix the prose, or the binding if the prose is what is right.`,
    ).toEqual([]);

    vi.unstubAllGlobals();
  });

  it("the_readme_names_every_surface_the_workspace_has", () => {
    const labels = surfaceLabels();
    expect(labels.length, "the SURFACES literal parsed to nothing").toBeGreaterThan(4);

    const heading = `## ${COUNT_WORDS[labels.length - 4]} surfaces`;
    expect(
      README.includes(heading),
      `The README's surfaces section does not open "${heading}", so either the count ` +
        `is stale or the heading was reworded. ${labels.length} surfaces are built.`,
    ).toBe(true);

    const text = section(heading);
    expect(
      labels.filter((label) => !text.includes(label)),
      `A surface the workspace builds is missing from the section that lists them. It ` +
        `is reachable by chord and by the palette and named nowhere a reader would look.`,
    ).toEqual([]);
  });

  it("every_trigger_action_the_engine_defines_is_accounted_for_in_the_readme", () => {
    const actions = triggerActions();
    expect(actions.length, "the TriggerAction enum parsed to nothing").toBeGreaterThan(3);
    expect(
      Object.keys(ACCOUNTED_FOR).sort(),
      `TriggerAction gained or lost a variant. Say in the README what the new one does ` +
        `— or, if it is stored and performed nowhere, say that instead of listing it.`,
    ).toEqual([...actions].sort());

    const text = section("## Triggers watch a pane's output");
    for (const action of actions) {
      expect(
        ACCOUNTED_FOR[action]!.test(text),
        `The README's trigger section does not account for ${action}.`,
      ).toBe(true);
    }
  });

  // Four rules stood here, all keyed on `docs/v1/specs/`: what the README owed each
  // specification, what happened when one recorded as unbuilt landed, what the README was
  // allowed to call unrun, and whether the anchors behind those were still in the tree.
  // That directory is no longer in the repository, so none of them has a subject. Deleted
  // rather than loosened: a rule reading an empty list passes by finding nothing.

  it("the_platform_notice_still_calls_linux_a_guess_and_says_it_was_deferred", () => {
    // Spec 10 deferred Linux and bound the documentation in the same breath: deferring
    // work does not change what is true about it, so this sentence stays exactly as it
    // is until somebody has used Tervin on Linux for a day. A green CI run is not that.
    expect(
      FLAT.includes(`"Should work on Linux" is not a claim, it is a guess.`),
      `The README's platform claim was promoted. Nothing has run on Linux, and the ` +
        `sentence saying so is the most valuable one in the notice.`,
    ).toBe(true);

    // Deferred and unexercised are different facts, and the README owes the reader
    // both: the first says nothing is coming, the second says nothing is known.
    expect(FLAT).toMatch(/deferred rather than merely unexercised/);
    expect(FLAT).toMatch(/removed from the road to 1\.0 on 2026-08-16/);

    // The half this rule did not have, and now needs. The notice used to close with
    // "nothing there is half-built", which stopped being true the night the platform
    // traits and `packaging/linux/` landed — and a sentence that has quietly become
    // false is worth less than no sentence, because it is still being believed. What
    // replaced it names what was built, so the reader is not told the opposite of the
    // repository they are looking at, and that is exactly the shape of paragraph that
    // drifts into sounding like support. So the disclaimer beside it is pinned too:
    // scaffolding may be described, and it may not be described without the sentence
    // saying nobody has run any of it.
    expect(
      FLAT,
      `The platform notice describes Linux work without saying nobody has run it. ` +
        `Naming what was built is fine and is why this rule exists; naming it alone is ` +
        `how a build lane becomes a support claim.`,
    ).toMatch(/Nobody has opened a window/);
    expect(FLAT).toMatch(/Platform::exercised` is still false/);

    const status = section("## Status").replace(/\n[ \t]*/g, " ");
    expect(status).toMatch(/\*\*Linux and Windows\.\*\*/);
    expect(status).toMatch(/out of scope for v1\.0/);
  });
});
