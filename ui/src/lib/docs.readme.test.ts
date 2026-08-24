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
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { boundChords, chordsPrinted } from "./doc-chords";
import { NOT_YET_RUN, SPEC_EVIDENCE, type SpecProof } from "./spec-evidence";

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
const APP = readFileSync(join(REPO, "ui", "src", "App.tsx"), "utf8");
const TRIGGER = readFileSync(join(REPO, "crates", "block-engine", "src", "trigger.rs"), "utf8");

/**
 * Whether the file that proves a specification landed is here, and still proves it.
 *
 * The same reading `docs.changelog.test.ts` does, out of the same table, because the
 * two guards have the same hole: a prose answer below is accepted unconditionally, so
 * a specification recorded as unbuilt stays accepted for as long as the sentence sits
 * there — including every day after its code arrives. `holds` is what separates a file
 * that came with the work from one that was already there under a different name.
 */
function inTheTree(evidence: SpecProof): boolean {
  const path = join(REPO, evidence.proof);
  if (!existsSync(path)) return false;
  return evidence.holds ? evidence.holds.test(readFileSync(path, "utf8")) : true;
}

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
const COUNT_WORDS = ["Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/**
 * A specification whose work is in the tree, and which the README deliberately carries
 * no line for.
 *
 * The third answer, and it exists because the second one turned out to be two. A plain
 * string below is a claim the tree can contradict — "not built" stops being true on the
 * commit that builds it, which is the whole point of the rule that reads
 * `spec-evidence.ts`. But "built, and described somewhere that is not a product tour"
 * is a claim the tree cannot contradict at all: the end-to-end harness *is* here, and
 * `docs/TESTING.md` is still where it belongs. Holding those two shapes to one rule
 * would have forced a sentence into `spec-evidence.ts` saying no file settles whether
 * the harness landed, which is false, in the one table built to stop false answers.
 */
interface DescribedElsewhere {
  /** Why the README is not where a reader is told about it. */
  elsewhere: string;
}

/** A specification that landed and belongs in another document, with the reason. */
const elsewhere = (reason: string): DescribedElsewhere => ({ elsewhere: reason });

/**
 * How the README accounts for each specification in `docs/v1/specs/`.
 *
 * A `RegExp` is a claim the README has to carry; a string is a reason it deliberately
 * does not. Both are answers — what is not allowed is a spec that lands and is neither,
 * which is precisely what happened: six of these shipped, every one of them updated the
 * document it touched, and none of them reached the file a stranger reads first. The
 * README described the agent half of the product and not the terminal half.
 *
 * The patterns are deliberately specific. A keyword test — does "ssh" appear — passed
 * this whole list while five of the six were missing, because "ssh" appears in a list of
 * programs that work, in a paste-history sentence and in a latency refusal. Each pattern
 * here is a phrase that only the section describing that spec would contain, so deleting
 * the section fails rather than being covered by a word somewhere else.
 *
 * The keys are asserted against the directory, so a twenty-seventh specification fails
 * here before anyone has to notice the README never learned about it.
 *
 * A `RegExp` may also be a **list** of them, for a specification that landed in halves a
 * reader would look for in different places. `30-reach.md` is why: its one pattern was
 * written when only its Homebrew slice had run, and it went on passing while the update
 * check, the man page and the one-command publish landed behind it — a claim that is true
 * and has stopped being the whole claim. Nothing can see that from the pattern itself, so
 * the halves are listed and each is held separately. `DescribedElsewhere` above is the
 * fourth shape and the one case where no claim is owed at all.
 */
const SPECS_IN_THE_README: Record<string, RegExp | RegExp[] | string | DescribedElsewhere> = {
  "00-hardening-audit.md": /Every outbound call in the Rust crates is enumerated/,
  "01-terminal-hygiene.md": /⇧⌘W closes a tab/,
  "02-keybindings.md": /⌘\/ is the reference sheet/,
  "03-completion.md": /## ⌘E asks your own shell what completes/,
  "04-blocks-remote.md": /## Blocks over SSH and inside nested shells/,
  "05-profiles-appearance.md": /"registered with the system"/,
  "06-workflows.md": /## A project's own `\.tervin\/`/,
  "07-triggers.md": /## Triggers watch a pane's output/,
  "08-input-parity.md": /⌥⌘B fans your typing out to every pane/,
  "09-daemon.md": /Unless you run `tervin daemon start`/,
  // Deferred rather than built, and the README's job is to say so — which the platform
  // notice does, in the two sentences its own test above pins.
  "10-linux.md": /deferred rather than merely unexercised/,
  "11-agent-ux.md": /held in order with that runtime's own reason/,
  "12-docs-truth.md":
    "a pass over the documentation for claims that are false. It corrects this file " +
    "rather than adding a feature to it, so there is nothing for a reader to be told.",
  "13-security-sweep.md":
    "a re-audit of code that already shipped. What it changes is described where it " +
    "changed something; a sweep that found nothing has nothing to announce.",
  "14-terminal-baseline.md": /⌥⌘T moves the focused pane into a tab of its own/,
  "15-ia-rail-inspector.md": /five zones and no sixth/,
  "16-tasks-and-deck.md": /## Threads run in parallel, each in its own worktree/,
  "17-universal-search.md": /⇧⌘F is universal search/,
  "18-macos-integration.md": /`tervin:\/\/` navigates and never runs/,
  "19-onboarding-disclosure.md": /\*\*Guided, Standard and Expert\*\*/,
  "20-design-pass.md": /Two chromes ship, Paper and Graphite/,
  "21-new-surfaces.md": /\*\*Debug\*\* is a log feed/,
  "22-token-baseline.md":
    "a repair of the design tokens the interface was already drawn from. Nothing a " +
    "reader can see changed, and docs/DESIGN.md is where the scales are written down.",
  "23-e2e-verification.md": elsewhere(
    "the end-to-end harness and the visual baselines. They are how this repository " +
      "checks itself, which belongs in docs/TESTING.md and not in a product tour.",
  ),
  "24-docs-describe-what-exists.md":
    "this pass over the README itself. A specification whose output is the document " +
    "cannot also be an entry in it.",
  "25-install-routes.md": /## Installing/,
  // The row in the Agents table, and what the README owes a reader here is not the list
  // of products: it is that the row is named by what answered rather than by the port,
  // which is the claim the spec's own exit criterion was about.
  "27-local-runtimes.md": /names each row after whatever answered on it, not after the port/,
  // Nothing the README says about Threads changed. It already promises the event stream
  // carries a plan, and what this spec changed is *by which route* one arrives on Claude
  // Code — a fact about an adapter, written where a reader would go looking for it in
  // docs/AGENTS.md rather than in a product tour. The capability's own note is the place
  // the condition is stated, and it states it in the interface.
  "28-thread-truth.md": elsewhere(
    "the Thread panel telling the truth about plans, a prepared handoff and reasoning. " +
      "The README's Threads paragraph already names a plan as part of the event stream " +
      "and stays correct; the route and its conditions are docs/AGENTS.md's to describe.",
  ),
  // The pattern is the judgement rather than the chord: the explorer is a column inside
  // the terminal canvas and not a sixth zone, so "five zones and no sixth" two paragraphs
  // above stays true and has to keep being read as deliberate. A chord regex would go on
  // passing after that clause was trimmed, and the count would drift.
  "29-explorer-and-notifications.md":
    /rather than a sixth zone, which is why the count above is still five/,
  // Two halves, because this specification landed in slices months of reading apart and
  // a reader looks for them in different places. The first pattern was here alone while
  // the second half was built, which is the defect the list shape exists for: a claim
  // that is true and has stopped being the whole claim fails nothing. The first is the
  // status notice and the Homebrew section recording the 2026-08-19 formula run; the
  // second is the update check, which is a feature rather than the privacy disclosure it
  // had been reduced to inside `## The one promise`.
  "30-reach.md": [/run as a route on 2026-08-19/, /### Checking for a newer version/],
  // Four halves, in the four places a reader would look for them: control mode has a
  // section, the program's own progress number sits with the scrollback, the keybinding
  // depth with the keybindings, and the appearance work with the themes. The `Partial`
  // pattern is the load-bearing one — the section is worth nothing if it stops saying
  // which half is missing, which is the honesty rule aimed at a feature that half exists.
  "31-power-terminal.md": [
    /## Attaching to a `tmux -CC` session/,
    /the capability is \*\*`Partial`\*\*, and it says which half in its own words/,
    /A program that states its own progress has that number shown, as a number/,
    /A binding's keys can be \*\*two chords rather than one\*\*/,
    /A `\.terminal` file imports, and a palette can come from an image/,
  ],
  // Built, so the README owes a section — and the pattern is the sentence that section
  // exists to carry rather than its heading. What a reader most needs from the zellij
  // paragraphs is not the list of verbs, which the palette shows them anyway: it is that
  // the thing Tervin does not do is zellij's bound and not a Tervin gap, phrased so that
  // "so when will you build it?" has an answer. A heading regex would have gone on
  // passing after that clause was trimmed out.
  "35-zellij.md": /until zellij ships one/,
  // The gate clause rather than the heading, because it is what the specification's own
  // exit criterion asked the README to state: every terminal with a scripting interface
  // has verbs, and the thing worth saying about this one is that a line arriving from
  // outside is judged and attributed before it runs. The composer's route and the
  // loopback sshd are the same specification's other halves, in their own places.
  // The one of the four that a reader is owed a line about, because it is the one that
  // changes what the product *does* rather than what it says: which directory an agent
  // writes in, and what moves it. The README's own Threads paragraph is where somebody
  // asks that question, and the pattern is the guarantee rather than the mechanism.
  "36-project-root.md": /follows the focused pane/,
  // Four controls that could not act, and none of them is a capability a product tour
  // announces — a README does not say "our buttons work". What a reader is owed is the
  // one thing that *is* a claim about the product: which runtimes can hand over their
  // reasoning, which is a row in the capability model and belongs beside the others.
  "37-agent-surface-truth.md": elsewhere(
    "a reasoning control offered only where a runtime can send reasoning, a refusal " +
      "drawn as a refusal, a control that states its reason when pressed, and a Thread " +
      "that says it did not survive a restart. The capability the first of those added " +
      "is described in docs/AGENTS.md with the rest of the model; the four changes are " +
      "filed in CHANGELOG.md.",
  ),
  // Three defects in how the workspace behaves under a pointer, and none of them is a
  // capability a product tour can announce. "Our dividers follow the cursor" is not a
  // feature; it is what a divider is, and the README claiming it would be advertising the
  // absence of a bug. What a reader is owed is the geometry that changed and the argument
  // for it, which is a component reference's job — and the fact that it changed at all,
  // which is the changelog's.
  "38-feels-native.md": elsewhere(
    "a divider and a column edge that track the pointer, and a file tree at half the " +
      "row height with no rule between rows. The row geometry and its argument are in " +
      "docs/COMPONENTS.md, which is where the other four already are; that it changed " +
      "is filed in CHANGELOG.md. A README section would be announcing that resizing " +
      "works.",
  ),
  // Wording, placement and one deliberate decision about what a handoff is. A README
  // does not describe its own labels, and the one thing here that *is* a claim about the
  // product — what a handoff produces and that nothing leaves before Send — the README
  // already makes where it describes Threads.
  "39-say-what-it-does.md": elsewhere(
    "a handoff that reads as a briefing, an empty surface that reads as empty, controls " +
      "named after what they do, and a Tasks surface that says which repository brought " +
      "its rows. The decision about where a handoff goes is argued in " +
      "docs/v1/specs/39-say-what-it-does.md and its outcome is filed in CHANGELOG.md; " +
      "what a `.tervin/` directory is and what consent covers is docs/ARCHITECTURE.md's.",
  ),
  "32-automation.md": [
    /\*\*`tervin ctl` is a socket beside the daemon's, and it is off until you turn it on\.\*\*/,
    /The gate is what this surface is for, rather than an apology for it/,
    /AppleScript gets a dictionary, and it has no `do script`/,
    /## One input box, and you hold the switch/,
    /The join is proven on loopback, and no further/,
  ],
  // The pass that produced this table's own corrections, and the entry it had while doing
  // so read "written down on 2026-08-19 and not run" — false in the changeset that is its
  // output, and disagreeing with `docs.changelog.test.ts`'s answer for the same
  // specification. The sweep is what earns sentences and it writes them into the files it
  // corrects, so a README line about it would be a documentation pass describing itself.
  "33-docs-sweep.md":
    "a pass over the documentation for claims that are false, the same rule as " +
    "12-docs-truth. Its output is the sentences it fixed in the documents it touched and " +
    "the guards written beside them, none of which is a thing a product tour describes.",
  "34-security-review.md":
    "written down on 2026-08-19 and not run. A README line for it would claim a review " +
    "nobody has performed — certainty the copy rules refuse to imply — and SECURITY.md " +
    "is where its findings land when it runs.",
};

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

  it("every_specification_that_landed_is_either_in_the_readme_or_said_to_be_absent", () => {
    const specs = readdirSync(join(REPO, "docs", "v1", "specs"))
      .filter((name) => name.endsWith(".md"))
      .sort();
    expect(specs.length, "docs/v1/specs holds no specifications").toBeGreaterThan(20);

    expect(
      Object.keys(SPECS_IN_THE_README).sort(),
      `docs/v1/specs gained or lost a specification. Say what the README owes its ` +
        `reader for it — a phrase the section describing it would contain — or write ` +
        `down why the reader is owed nothing. Both are answers; leaving the key out is ` +
        `how the six that shipped without a line in the README got there.`,
    ).toEqual(specs);

    const missing = Object.entries(SPECS_IN_THE_README).flatMap(([spec, claim]) =>
      (claim instanceof RegExp ? [claim] : Array.isArray(claim) ? claim : [])
        .filter((pattern) => !pattern.test(FLAT))
        // The pattern travels with the name because a specification recorded as two
        // halves fails as one of them, and which one is the whole of the answer.
        .map((pattern) => `${spec} — /${pattern.source}/`),
    );

    expect(
      missing,
      `A specification landed and the README does not carry the claim recorded for it. ` +
        `Either the feature is described somewhere this pattern does not reach — in ` +
        `which case fix the pattern — or the README is describing a product that is ` +
        `missing the half this spec built.`,
    ).toEqual([]);
  });

  it("no_spec_stays_recorded_as_unbuilt_once_the_file_that_proves_it_is_in_the_tree", () => {
    // The recurrence, aimed at the README rather than at the changelog. A prose answer
    // in the table above is accepted unconditionally — there is no property of a
    // sentence that says whether it is still true — so building the thing it says was
    // not built changes nothing here. Three specifications shipped against a placeholder
    // still calling them unwritten: a file explorer nobody can open, a tmux control mode
    // nobody can attach, an external control surface nobody can call. All three were in
    // the tree, with a chord, a socket and a manual-test section each, and this file was
    // green for every day of it.
    //
    // Plain strings only. `elsewhere` says the work is here and the README is not where
    // it is described, which no file in the tree can argue with.
    const recordedAsUnbuilt = Object.entries(SPECS_IN_THE_README).filter(
      ([, claim]) => typeof claim === "string",
    );

    const unanswered = recordedAsUnbuilt
      .filter(([spec]) => !(spec in SPEC_EVIDENCE))
      .map(([spec]) => spec);

    expect(
      unanswered,
      `A specification is recorded above as owing the README nothing, and ` +
        `ui/src/lib/spec-evidence.ts does not say what in the tree would contradict ` +
        `that. Name the file whose presence means the code landed — a prediction is the ` +
        `useful case, because it is what reddens this on the commit that builds it — or ` +
        `write down why no file can settle it, which is the honest answer for a ` +
        `documentation pass and a security re-audit.`,
    ).toEqual([]);

    // The hatch this shape would otherwise open. Anyone reddened by the rule below can
    // turn it off by wrapping the same sentence in `elsewhere()`, so the wrapper has to
    // cost something a stale placeholder cannot pay: naming the document that describes
    // the work instead. "Written down and not built" names none and fails here; a real
    // referral names a file, and the file has to be in the tree.
    const unreferred = Object.entries(SPECS_IN_THE_README)
      .filter(
        (pair): pair is [string, DescribedElsewhere] =>
          typeof pair[1] === "object" && pair[1] !== null && "elsewhere" in pair[1],
      )
      .filter(([, claim]) => {
        const named = [...claim.elsewhere.matchAll(/\b((?:docs\/)?[A-Z][A-Z0-9-]*\.md)\b/g)];
        return !named.some(([, path]) => existsSync(join(REPO, path!)));
      })
      .map(([spec]) => spec);

    expect(
      unreferred,
      `A specification is answered with \`elsewhere\` and the reason names no document ` +
        `in this repository. That answer means the work landed and is described ` +
        `somewhere a product tour is not — so say where, because without a file to ` +
        `point at it is indistinguishable from the placeholder the rule below exists ` +
        `to catch, wearing a different wrapper.`,
    ).toEqual([]);

    const contradicted = recordedAsUnbuilt
      .map(([spec]) => [spec, SPEC_EVIDENCE[spec]!] as const)
      .filter((pair): pair is readonly [string, SpecProof] => typeof pair[1] !== "string")
      .filter(([, evidence]) => inTheTree(evidence))
      .map(([spec, evidence]) => `${spec} — ${evidence.proof} is here: ${evidence.built}`);

    expect(
      contradicted,
      `A specification is recorded above as owing the README no line, and the file that ` +
        `proves it landed is in the tree:\n\n  ${contradicted.join("\n  ")}\n\n` +
        `The README is the file a stranger reads first, so a feature missing from it is ` +
        `a feature they will not find. Write the section, then replace the sentence ` +
        `above with a phrase only that section would contain.`,
    ).toEqual([]);
  });

  it("says_no_specification_is_unrun_except_the_ones_the_tree_agrees_are", () => {
    // The half the rule above cannot reach. A prose answer is accepted unconditionally,
    // which is right for "it ran and owes no section" and wrong for "nobody has run it" —
    // the second is a claim about the world, and it is the one that goes stale. It did:
    // `33-docs-sweep.md` was recorded here as "written down on 2026-08-19 and not run" in
    // the changeset that is its output, while the changelog's table beside it already
    // described the pass as having corrected entries. Two prose answers, contradicting
    // each other, neither falsifiable.
    //
    // So a sentence of that shape now has to name a specification in `NOT_YET_RUN`, which
    // sits beside the anchors and is asked about the tree below.
    const UNRUN = /\bnot (?:run|built)\b|\bhas not (?:happened|run)\b|\bnobody has (?:run|performed)\b/i;
    const claiming = Object.entries(SPECS_IN_THE_README)
      .filter(([, claim]) => typeof claim === "string" && UNRUN.test(claim))
      .map(([spec]) => spec)
      .sort();
    const listed = [...NOT_YET_RUN].filter((spec) => spec in SPECS_IN_THE_README).sort();

    expect(
      claiming,
      `The README table says a specification has not run, and \`NOT_YET_RUN\` in ` +
        `ui/src/lib/spec-evidence.ts does not name it — or names one this table has ` +
        `stopped saying that about. The sentence and the list are the same claim, and a ` +
        `claim kept in two places is a claim that can disagree with itself, which is ` +
        `what happened to 33-docs-sweep.md.`,
    ).toEqual(listed);

    const disproved = listed
      .map((spec) => [spec, SPEC_EVIDENCE[spec]] as const)
      .filter((pair): pair is readonly [string, SpecProof] => typeof pair[1] === "object")
      .filter(([, evidence]) => inTheTree(evidence))
      .map(([spec, evidence]) => `${spec} — ${evidence.proof} is here: ${evidence.built}`);

    expect(
      disproved,
      `A specification is recorded as never having run and the file that would prove it ` +
        `ran is in the tree:\n\n  ${disproved.join("\n  ")}\n\nThat is the placeholder ` +
        `this pair of lists exists to end. Say what it produced, and where a reader is ` +
        `told about it.`,
    ).toEqual([]);
  });

  it("the_anchors_behind_that_rule_are_all_still_in_the_tree", () => {
    // Without this the rule turns itself off in silence: a renamed proof reads as a
    // specification that never landed, which is the answer a stale placeholder wants.
    // Held only where the README already carries the claim — for one still recorded as
    // unbuilt the anchor is a prediction, and an absent file is the state the rule
    // watches for rather than a defect. That case is unguarded and says so here: a
    // prediction renamed before its code lands stays quiet, and nothing can see it.
    for (const [spec, evidence] of Object.entries(SPEC_EVIDENCE)) {
      expect(
        existsSync(join(REPO, "docs", "v1", "specs", spec)),
        `spec-evidence.ts keys on ${spec}, which is not in docs/v1/specs — an anchor ` +
          `for a specification nobody can open holds nothing.`,
      ).toBe(true);

      if (typeof evidence === "string") continue;
      const claim = SPECS_IN_THE_README[spec];
      if (!(claim instanceof RegExp) && !Array.isArray(claim)) continue;

      expect(
        existsSync(join(REPO, evidence.proof)),
        `${evidence.proof} is gone, and it is what says ${spec} landed: ` +
          `${evidence.built}. Either the work was removed — in which case the README's ` +
          `section for it goes too — or the file moved and the anchor has to follow it.`,
      ).toBe(true);

      if (evidence.holds) {
        expect(
          readFileSync(join(REPO, evidence.proof), "utf8"),
          `${evidence.proof} no longer matches ${evidence.holds.source}, so it has ` +
            `stopped being evidence that ${spec} landed: ${evidence.built}.`,
        ).toMatch(evidence.holds);
      }
    }
  });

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

    const status = section("## Status").replace(/\n[ \t]*/g, " ");
    expect(status).toMatch(/\*\*Linux and Windows\.\*\*/);
    expect(status).toMatch(/out of scope for v1\.0/);
  });
});
