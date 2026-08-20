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
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_BINDINGS, formatChord } from "./keymap";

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
 */
const SPECS_IN_THE_README: Record<string, RegExp | string> = {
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
  "23-e2e-verification.md":
    "the end-to-end harness and the visual baselines. They are how this repository " +
    "checks itself, which belongs in docs/TESTING.md and not in a product tour.",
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
  "28-thread-truth.md":
    "the Thread panel telling the truth about plans, a prepared handoff and reasoning. " +
    "The README's Threads paragraph already names a plan as part of the event stream " +
    "and stays correct; the route and its conditions are docs/AGENTS.md's to describe.",
  "29-explorer-and-notifications.md":
    "written down on 2026-08-18 and not built. A README line for it would describe a " +
    "file explorer nobody can open, which is the fake feature parity this file's own " +
    "promise refuses.",
  // Slice 30.2 only: the README's status notice and Homebrew section record the
  // 2026-08-19 run of the formula route and what it found. The rest of the spec — the
  // update check, the man page and completions, the one-command publish — has not
  // landed, and each gets its line when it does.
  "30-reach.md": /run as a route on 2026-08-19/,
  "31-power-terminal.md":
    "written down on 2026-08-19 and not built. A README line for it would describe a " +
    "tmux control mode nobody can attach, which is the fake feature parity this " +
    "file's own promise refuses.",
  // Built, so the README owes a section — and the pattern is the sentence that section
  // exists to carry rather than its heading. What a reader most needs from the zellij
  // paragraphs is not the list of verbs, which the palette shows them anyway: it is that
  // the thing Tervin does not do is zellij's bound and not a Tervin gap, phrased so that
  // "so when will you build it?" has an answer. A heading regex would have gone on
  // passing after that clause was trimmed out.
  "35-zellij.md": /until zellij ships one/,
  "32-automation.md":
    "written down on 2026-08-19 and not built. A README line for it would describe an " +
    "external control surface nobody can call, which is the fake feature parity this " +
    "file's own promise refuses.",
  "33-docs-sweep.md":
    "written down on 2026-08-19 and not run. A README line for it would claim a " +
    "documentation pass that has not happened; the sweep is what earns sentences, and " +
    "it writes them into the files it corrects, not a row about itself.",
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
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    const bound = new Set(DEFAULT_BINDINGS.map((binding) => formatChord(binding.keys)));

    // The named keys are alternatives rather than an afterthought: `[A-Za-z0-9/]` alone
    // reads ⇧⌘Space as ⇧⌘S, which is a different and really-bound chord, so a wrong
    // spelling of the vi-mode chord would have passed on the strength of Saved commands.
    // The arrows are here for the same reason — ⌥⌘← and ⌘⌥← are one glyph swap apart and
    // only one of them is what `formatChord` prints.
    const printed = [
      ...new Set(README.match(/[⌃⌥⇧⌘]+(?:Space|Esc|↵|⇥|⌫|⌦|[A-Za-z0-9/←→↑↓])/gu) ?? []),
    ];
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

    const missing = Object.entries(SPECS_IN_THE_README)
      .filter(([, claim]) => claim instanceof RegExp && !claim.test(FLAT))
      .map(([spec]) => spec);

    expect(
      missing,
      `A specification landed and the README does not carry the claim recorded for it. ` +
        `Either the feature is described somewhere this pattern does not reach — in ` +
        `which case fix the pattern — or the README is describing a product that is ` +
        `missing the half this spec built.`,
    ).toEqual([]);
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
