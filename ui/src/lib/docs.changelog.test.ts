/**
 * An entry in the changelog is filed under the release that shipped it.
 *
 * `v0.1.0` was tagged with twenty-one entries sitting above the `## 0.1.0` heading, under
 * `## Unreleased`, describing the work that build is made of. A reader deciding whether to
 * install it was therefore told that everything in it was unreleased — the honesty rule
 * pointed the other way for once, understating rather than overstating, and it is the same
 * defect either way: the file said something about what exists that was not true.
 *
 * Two of those sentences said it outright and are gone: *"Everything below is unreleased."*
 * and an orphan mid-way through the SSH-keys entry beginning *"No version has been
 * tagged"*. Both were written before the tag existed and neither survived it.
 *
 * ## Why a released version's contents are pinned here
 *
 * [`SHIPPED_IN_0_1_0`] is the list, written out. Pinning a set of headings is usually how
 * a test becomes an obstacle rather than a check, and the exception is exactly this one: a
 * released version's entries are the one part of a changelog that never legitimately
 * changes again, because they describe a build somebody already has. Anything added from
 * now on belongs under `## Unreleased`.
 *
 * The alternative was to read `git show v0.1.0:CHANGELOG.md` and compare against the real
 * tag, which is the better test and does not survive CI: `actions/checkout` fetches one
 * commit and no tags, so the check would skip in the one place it most needs to run. It
 * was run by hand at the time of the move, and the set below is what it returned.
 *
 * ## What `## Unreleased` is held to
 *
 * A list of headings asserted against itself proves only that somebody edited two files,
 * so nothing here pins the *wording* of an entry. What is held is the four ways this
 * section can be wrong rather than merely unfinished:
 *
 * - **It is grouped by what a reader would look for, never by spec number.** The numbering
 *   is an implementation detail of how the work was scheduled, and a heading carrying one
 *   sends a reader to a document they do not have.
 * - **Every specification that landed has an entry.** This used to rest on review alone,
 *   and the phrase it rested on — "`## Unreleased` describes the commits" — is not
 *   something a reader can check. [`SPECS_IN_THE_CHANGELOG`] is what makes it checkable:
 *   a spec is either named by a heading here or written down as needing none.
 * - **It never claims a capability the capability model reports as absent.** This is the
 *   honesty rule in prose, which is the easier half to break and the harder half to
 *   notice. It used to be asserted for exactly one capability — Codex's
 *   `native_permission_bridge` — while every other absence in the model went unchecked.
 *   It now runs over every `Unsupported` capability of every adapter, and separately over
 *   the instance that was in fact wrong: the three `Partial` Notification Center rows say
 *   in their own notes that delivery cannot be observed outside the built bundle, and the
 *   macOS entry described the banners without it. The two halves are checked differently
 *   on purpose, because `Unsupported` and `Partial` are different claims — see
 *   [`unsupportedCapabilities`]. Both read the level from the source rather than trusting
 *   it, so the day one is genuinely earned they stop enforcing a sentence that has become
 *   false.
 * - **A "not built" answer stops being accepted the moment the code is in the tree.** The
 *   rule above accepts two kinds of answer, and only one of them is checked: a `RegExp` is
 *   held to the document, and a prose string is held to nothing, because there is no
 *   property of a sentence that says whether it is still true. So a specification recorded
 *   as unbuilt stayed recorded that way through its own commit, four times — the explorer,
 *   the update check, tmux control mode and the control socket all landed while this table
 *   still said they had not, with every guard green. `spec-evidence.ts` is the missing
 *   half: it names, per specification, the file whose presence means the code arrived, so
 *   the placeholder becomes a claim about the tree instead of a sentence about somebody's
 *   intention.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SPEC_EVIDENCE, type SpecProof } from "./spec-evidence";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const CHANGELOG = readFileSync(join(REPO, "CHANGELOG.md"), "utf8");

const source = (path: string): string => readFileSync(join(REPO, path), "utf8");

/** The `## Unreleased` section, from its heading to the next version's. */
function unreleased(): string {
  const start = CHANGELOG.indexOf("\n## Unreleased");
  expect(start, "CHANGELOG.md has no Unreleased section").toBeGreaterThan(-1);
  const rest = CHANGELOG.slice(start + "\n## Unreleased".length);
  const end = rest.indexOf("\n## ");
  return end === -1 ? rest : rest.slice(0, end);
}

const UNRELEASED = unreleased();

/**
 * How `## Unreleased` accounts for each specification in `docs/v1/specs/`.
 *
 * A `RegExp` is a heading the section has to carry; a string is why it carries none.
 * The keys are asserted against the directory, so a specification that lands with no
 * entry fails here rather than being noticed by whoever next reads the file end to end.
 *
 * Deliberately matched against headings only. What a heading covers is a judgement — one
 * entry legitimately describes two specs' worth of work, and one spec legitimately lands
 * as three entries — and a check that tried to hold the bullets underneath would be
 * pinning prose that is still being written.
 */
const SPECS_IN_THE_CHANGELOG: Record<string, RegExp | string> = {
  "00-hardening-audit.md": /### The webview asks the OS for less/,
  "01-terminal-hygiene.md": /### Tabs have a bell, a close, a title and an order/,
  "02-keybindings.md": /### Every keybinding is editable/,
  "03-completion.md": /### Completion comes from your own shell/,
  "04-blocks-remote.md": /### Blocks over SSH and inside nested shells/,
  "05-profiles-appearance.md": /### Themes you can edit, profiles you can save/,
  "06-workflows.md": /### A project's own `\.tervin\/`/,
  "07-triggers.md": /### Triggers watch a pane's output/,
  "08-input-parity.md": /### Scrollback you can move a cursor over/,
  "09-daemon.md": /### Panes that outlive the window/,
  "10-linux.md": /### macOS is the platform, and Linux is deferred/,
  "11-agent-ux.md": /### An agent that is busy says so/,
  "12-docs-truth.md":
    "a pass for claims that are false, which corrects entries rather than adding one. " +
    "An entry announcing that the documentation is now accurate would be the only " +
    "kind of entry this project cannot check.",
  "13-security-sweep.md":
    "a re-audit of code that already shipped. What it changed is filed under the entry " +
    "for the thing it changed; a sweep that found nothing has nothing to announce.",
  "14-terminal-baseline.md": /### A pane can move without ending its shell/,
  "15-ia-rail-inspector.md": /### The workspace has five zones/,
  "16-tasks-and-deck.md": /### Threads run in parallel, each in its own worktree/,
  "17-universal-search.md": /### One search across Blocks, prompts, files, commits/,
  "18-macos-integration.md": /### macOS integration/,
  "19-onboarding-disclosure.md": /### Onboarding, and how much Tervin explains/,
  "20-design-pass.md": /### Paper Chrome/,
  "21-new-surfaces.md": /### Debug and Tasks/,
  "22-token-baseline.md":
    "a repair of the design tokens Paper Chrome is drawn from, filed under Paper Chrome " +
    "because that is the change a reader saw.",
  "23-e2e-verification.md": /### The assembled application is tested now/,
  "24-docs-describe-what-exists.md":
    "the pass that wrote this section. A specification whose output is the changelog " +
    "cannot also be an entry in it.",
  "25-install-routes.md": /### `npx tervin` is not published/,
  "27-local-runtimes.md": /### A model endpoint survives a relaunch/,
  "28-thread-truth.md": /### The Thread panel shows what the stream actually carries/,
  // These four are why the rule below this table exists. All four sat here as prose
  // saying they were written down and not built — "a file explorer nobody can open",
  // "announces nothing until code lands" — for the whole time their code was in the
  // tree, and no assertion could ever have said so.
  "29-explorer-and-notifications.md": /### A file explorer column, opened by a chord/,
  "30-reach.md": /### Tervin can check whether a newer version exists/,
  "31-power-terminal.md": /### tmux control mode, a program's own progress number/,
  "32-automation.md": /### Tervin can be driven from outside itself/,
  "35-zellij.md": /### zellij sessions take four actions/,
  "36-project-root.md":
    "written 2026-08-22 from the owner's first real session and not yet built; announces nothing until code lands.",
  "37-agent-surface-truth.md": /### A control is offered only where it can act, and a refusal looks like one/,
  "38-feels-native.md": /### Resizing that tracks the pointer, and a file tree that reads like one/,
  "39-say-what-it-does.md":
    "written 2026-08-22 from the owner's first real session and not yet built; announces nothing until code lands.",
  "33-docs-sweep.md":
    "a documentation pass over the gap programme; corrects entries rather than adding " +
    "one, same rule as 12-docs-truth.",
  "34-security-review.md":
    "a re-audit, same rule as 13-security-sweep: what it changes is filed under the " +
    "entry for the thing it changed.",
};

/**
 * Every capability an adapter reports as `Unsupported`, per runtime.
 *
 * Both spellings, because both are in use: `codex/runtime.rs` writes the variant with
 * its field, and the others go through the `unsupported` constructor.
 *
 * `Unsupported` and not `Partial`, and the difference is the whole design of the check.
 * `Unsupported` means no sentence about that capability can be true, so the word
 * appearing beside the runtime's name is enough to fail. `Partial` means it does this
 * much with that caveat — Claude Code's permission bridge is `Partial` and the entry
 * describing it is correct — so the question there is whether the *caveat* travelled,
 * which is a different sentence per capability and is asserted one instance at a time
 * below. Treating the two alike flagged Claude Code's gate, which is real, and would
 * have been loosened until it caught nothing.
 *
 * A closure named once and used for half the fields — `let cannot_act = || …` in the
 * local adapter — reaches those fields through a call rather than through this pattern,
 * so the list is a floor. It is the fields written out that a changelog sentence is most
 * likely to be about, which is what this is for.
 */
function unsupportedCapabilities(path: string): string[] {
  const found = [
    ...source(path).matchAll(/(\w+):\s*CapabilityLevel::(?:Unsupported|unsupported)\b/g),
  ].map(([, field]) => field!);
  return [...new Set(found)];
}

/**
 * How a capability's absence would be phrased in a changelog entry.
 *
 * `null` where no sentence in a changelog could plausibly claim it: nobody writes "and
 * it reports its tier". The keys are held to `Capabilities`, so a new capability has to
 * be given a word here — or an explicit `null` — before it can be described anywhere.
 */
const CAPABILITY_IN_PROSE: Record<string, RegExp | null> = {
  tier: null,
  plan_mode: /\bplan mode\b/i,
  resume: /\bresum(?:e|es|ed|ing)\b/i,
  tool_events: null,
  file_edits: null,
  native_permission_bridge: /\bgat(?:e|es|ed|ing)\b/i,
  mcp: null,
  hooks: null,
  subagents: /\bsubagents?\b/i,
  // "shows the agent's reasoning" is a sentence somebody will write, and for the runtime
  // most people use it would be false — Claude Code reports how much it thought and
  // never a word of it. The pattern is deliberately the *promise* rather than the noun:
  // a changelog may say a Thread has a reasoning counter without claiming the text.
  reasoning_text: /\b(?:show|shows|showing|display|displays)\b[^.]{0,40}\breasoning\b/i,
  image_input: null,
  cost_reporting: null,
  model_selection: null,
  remote_execution: null,
  multi_turn: null,
  concurrent_turns: /\bconcurrent turns?\b/i,
  interrupt: null,
};

/** The runtimes, as the adapter that declares them and the name prose calls them. */
const RUNTIMES: [string, string, RegExp][] = [
  ["Codex", "crates/agent-runtime/src/codex/runtime.rs", /codex/i],
  ["Claude Code", "crates/agent-runtime/src/claude/mod.rs", /claude code/i],
  ["ACP", "crates/agent-runtime/src/acp/mod.rs", /\bACP\b/],
  ["a local model", "crates/agent-runtime/src/local/mod.rs", /local model/i],
];

/**
 * Whether the file that proves a specification landed is here, and still proves it.
 *
 * `holds` is what separates a file that arrived with the work from one that was already
 * there under a different name — `tmux_control.rs` would still exist with control mode
 * ripped out of it, and existence alone would go on answering yes.
 */
function inTheTree(evidence: SpecProof): boolean {
  const path = join(REPO, evidence.proof);
  if (!existsSync(path)) return false;
  return evidence.holds ? evidence.holds.test(readFileSync(path, "utf8")) : true;
}

/** Every `- ` bullet in the file, flattened, since a claim wraps across lines. */
const BULLETS = CHANGELOG.split(/\n(?=[-*] )/).map((b) => b.replace(/\s+/g, " "));

/** Whether the clause leading up to `index` denies rather than asserts. */
function denied(bullet: string, index: number): boolean {
  // A window of characters is not enough: "Codex is not offered another runtime's
  // aliases. Tervin Rules gate every command it runs" carries a "not" belonging to the
  // sentence before, and reads as exoneration when the claim is the plainest possible.
  const clause = bullet.slice(0, index).split(/[.;:!?]\s/).pop() ?? "";
  return /\b(cannot|can not|can't|never|not|no|nothing|without)\b/i.test(clause);
}

/** Every `###` entry, keyed by the `##` version heading it sits under. */
function entriesByVersion(text: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  let version: string | null = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) {
      version = line.slice(3).trim();
      found.set(version, []);
    } else if (line.startsWith("### ") && version !== null) {
      found.get(version)!.push(line.slice(4).trim());
    }
  }
  return found;
}

const BY_VERSION = entriesByVersion(CHANGELOG);

/**
 * The twenty-one entries that describe the first public build, in file order.
 *
 * Read out of `git show v0.1.0:CHANGELOG.md` rather than retyped, so this is what the tag
 * actually contains and not what somebody remembered it containing.
 */
const SHIPPED_IN_0_1_0 = [
  "A sticky header says which command you are reading",
  "Search every command you have ever run",
  "Fixed: two defects in the test suite from an earlier conflict resolution",
  "SSH keys: knowing before it asks",
  "Codex, read over `codex exec --json`",
  "Saved commands, with the parts that change named",
  "`cd` knows where you have been",
  "Fixed: a pane's directory never updated after it opened",
  "Commands an agent ran are Blocks now",
  "Programs in a pane are told when the theme changes",
  "The workspace comes back when you reopen it",
  "Agents you start yourself are now part of the workspace",
  "Every component is reachable, and tested where it mounts",
  "The permission gates became real",
  "One adapter for every ACP agent",
  "Local models",
  "Moving work between agents",
  "History",
  "Prompt editing",
  "Layout",
  "Fixed",
];

describe("the changelog files work under the release that shipped it", () => {
  it("every_entry_that_shipped_in_the_first_public_build_is_filed_under_it", () => {
    expect(
      BY_VERSION.get("0.1.0"),
      `The 0.1.0 section no longer holds exactly the entries the tag shipped. Every one ` +
        `of them describes something in a build that is already installed, so it belongs ` +
        `under 0.1.0 and nowhere else; work done since the tag goes under Unreleased.`,
    ).toEqual(SHIPPED_IN_0_1_0);
  });

  it("unreleased_never_holds_an_entry_a_released_version_already_shipped", () => {
    // The move failing halfway, or being made as a copy, both land here. Either one tells
    // a reader that something they can install is still to come.
    const released = new Set(
      [...BY_VERSION].filter(([version]) => version !== "Unreleased").flatMap(([, e]) => e),
    );
    const misfiled = (BY_VERSION.get("Unreleased") ?? []).filter((entry) => released.has(entry));

    expect(
      misfiled,
      `An entry is under Unreleased and also under a version that shipped. A reader ` +
        `takes Unreleased as the list of what they do not have yet.`,
    ).toEqual([]);
  });

  it("no_entry_is_filed_under_the_spec_number_that_scheduled_it", () => {
    // Three shapes, because the number arrives three ways in this repository's own prose:
    // "Spec 07", the slice form "24.3b", and the section sign the other documents cite
    // with. A heading is the whole test — the numbering is allowed in a body sentence
    // explaining where a decision is written down, and is never how work is grouped.
    const numbered = [...CHANGELOG.matchAll(/^### (.+)$/gm)]
      .map((match) => match[1]!.trim())
      .filter((heading) => /\bspec\b\s*\d|§\s*\d|\b\d+\.\d+[a-z]?\b/i.test(heading));

    expect(
      numbered,
      `A changelog entry is titled by the spec that scheduled it. Spec numbers mean ` +
        `something to whoever ordered the work and nothing to whoever reads this file, ` +
        `so entries group by what a reader would look for.`,
    ).toEqual([]);
  });

  it("every_specification_that_landed_has_an_entry_or_a_reason_it_has_none", () => {
    const specs = readdirSync(join(REPO, "docs", "v1", "specs"))
      .filter((name) => name.endsWith(".md"))
      .sort();
    expect(specs.length, "docs/v1/specs holds no specifications").toBeGreaterThan(20);

    expect(
      Object.keys(SPECS_IN_THE_CHANGELOG).sort(),
      `docs/v1/specs gained or lost a specification. Name the heading Unreleased owes ` +
        `it, or write down why it owes none — a documentation pass and a security sweep ` +
        `genuinely do not have an entry, and saying so is a different thing from an ` +
        `entry nobody wrote.`,
    ).toEqual(specs);

    const unwritten = Object.entries(SPECS_IN_THE_CHANGELOG)
      .filter(([, entry]) => entry instanceof RegExp && !entry.test(UNRELEASED))
      .map(([spec]) => spec);

    expect(
      unwritten,
      `A specification landed and Unreleased has no heading for it. Unreleased is what a ` +
        `reader takes as the list of what they do not have yet, so work missing from it ` +
        `is work they will not know arrived.`,
    ).toEqual([]);
  });

  it("no_spec_stays_recorded_as_unbuilt_once_the_file_that_proves_it_is_in_the_tree", () => {
    // The recurrence this closes: a prose answer in the table above is accepted
    // unconditionally, so building the thing it says was not built changes nothing here.
    // 29, 30, 31 and 32 each shipped against a placeholder still describing them as
    // planned, and the guard was green for all four.
    const recordedAsUnbuilt = Object.entries(SPECS_IN_THE_CHANGELOG).filter(
      ([, entry]) => typeof entry === "string",
    );

    const unanswered = recordedAsUnbuilt
      .filter(([spec]) => !(spec in SPEC_EVIDENCE))
      .map(([spec]) => spec);

    expect(
      unanswered,
      `A specification is recorded above as owing Unreleased no entry, and ` +
        `ui/src/lib/spec-evidence.ts does not say what in the tree would contradict that. ` +
        `Name the file whose presence means the code landed — the anchor may be a ` +
        `prediction, and a prediction is the point, because it is what reddens this on the ` +
        `commit that builds it — or write down why no file can settle it, which is the ` +
        `honest answer for a documentation pass and a security re-audit.`,
    ).toEqual([]);

    const contradicted = recordedAsUnbuilt
      .map(([spec]) => [spec, SPEC_EVIDENCE[spec]!] as const)
      .filter((pair): pair is readonly [string, SpecProof] => typeof pair[1] !== "string")
      .filter(([, evidence]) => inTheTree(evidence))
      .map(([spec, evidence]) => `${spec} — ${evidence.proof} is here: ${evidence.built}`);

    expect(
      contradicted,
      `A specification is recorded above as needing no entry, and the file that proves it ` +
        `landed is in the tree:\n\n  ${contradicted.join("\n  ")}\n\n` +
        `Unreleased is read as the list of what the next build holds. Write the entry for ` +
        `what arrived, grouped by what a reader would look for, and replace the sentence ` +
        `above with the heading it has to carry.`,
    ).toEqual([]);
  });

  it("the_anchors_behind_that_rule_are_all_still_in_the_tree", () => {
    // Without this the rule turns itself off in silence: a renamed proof reads as a
    // specification that never landed, which is exactly the answer a stale placeholder
    // wants. Held only for the specifications this file already records as built — for one
    // still recorded as unbuilt the anchor is a prediction, and an absent file is the state
    // the rule exists to watch rather than a defect. That case is unguarded and says so:
    // a prediction renamed before its code lands stays quiet, and nothing here can see it.
    for (const [spec, evidence] of Object.entries(SPEC_EVIDENCE)) {
      expect(
        existsSync(join(REPO, "docs", "v1", "specs", spec)),
        `spec-evidence.ts keys on ${spec}, which is not in docs/v1/specs — an anchor for a ` +
          `specification nobody can open holds nothing.`,
      ).toBe(true);

      if (typeof evidence === "string") continue;
      if (!(SPECS_IN_THE_CHANGELOG[spec] instanceof RegExp)) continue;

      expect(
        existsSync(join(REPO, evidence.proof)),
        `${evidence.proof} is gone, and it is what says ${spec} landed: ${evidence.built}. ` +
          `Either the work was removed — in which case the entry above goes too — or the ` +
          `file moved and the anchor has to follow it.`,
      ).toBe(true);

      if (evidence.holds) {
        expect(
          source(evidence.proof),
          `${evidence.proof} no longer matches ${evidence.holds.source}, so it has stopped ` +
            `being evidence that ${spec} landed: ${evidence.built}.`,
        ).toMatch(evidence.holds);
      }
    }
  });

  it("no_entry_claims_a_capability_the_model_reports_as_unsupported", () => {
    // The levels are read rather than assumed: this test holds prose to the type, so it
    // has to stop holding a sentence the moment the type says the sentence is true. The
    // day Codex grows a permission bridge, an entry saying so is the news rather than a
    // false claim, and this stands down for it by itself.
    const fields = /pub struct Capabilities \{([\s\S]*?)\n\}/.exec(
      source("crates/tervin-core/src/capability.rs"),
    )?.[1];
    expect(fields, "capability.rs no longer declares Capabilities where this looks").toBeDefined();
    const declared = [...fields!.matchAll(/pub (\w+):/g)].map(([, name]) => name!);

    expect(
      Object.keys(CAPABILITY_IN_PROSE).sort(),
      `Capabilities gained or lost a field. Say how a changelog sentence would claim it ` +
        `— or that no sentence could, which is the honest answer for most of them. ` +
        `Leaving it out is how this check came to cover one capability out of fifteen.`,
    ).toEqual([...declared].sort());

    const claiming: string[] = [];
    for (const [runtime, adapter, named] of RUNTIMES) {
      for (const capability of unsupportedCapabilities(adapter)) {
        const phrase = CAPABILITY_IN_PROSE[capability];
        if (!phrase) continue;
        for (const bullet of BULLETS) {
          if (!named.test(bullet)) continue;
          for (const match of bullet.matchAll(new RegExp(phrase.source, phrase.flags + "g"))) {
            if (denied(bullet, match.index!)) continue;
            claiming.push(`${runtime}.${capability}: ${bullet.slice(0, 160)}`);
          }
        }
      }
    }

    expect(
      claiming,
      `A changelog bullet names a runtime and one of its capabilities with nothing ` +
        `denying it, while that runtime's adapter reports the capability as Partial or ` +
        `Unsupported. Documentation is held to the capability model as hard as code is: ` +
        `the reason the level exists is already written in the adapter, so use those ` +
        `words rather than softer ones.`,
    ).toEqual([]);
  });

  it("no_entry_describes_a_notification_as_delivered_while_every_row_says_it_is_partial", () => {
    // The second instance, and the one that was actually wrong. All three Notification
    // Center rows are `Partial`, and each note says the same thing: macOS gives a
    // process with no application bundle no notification centre, so delivery is
    // observable from the built bundle alone. The entry described banners grouping and
    // carrying buttons and said none of it.
    const macos = source("crates/tervin-app/src/macos.rs");
    const rows = /fn notification_rows\(\) -> Vec<MacosRow> \{([\s\S]*?)\n\}/.exec(macos)?.[1];
    expect(rows, "macos.rs no longer builds notification_rows where this looks").toBeDefined();

    const caveated = [...rows!.matchAll(/MacosRow::caveated\(\s*\n\s*"(\w+)"/g)].map(([, id]) => id!);
    expect(
      caveated.length,
      "no notification row is Partial any more, which is either an upgrade worth an " +
        "entry of its own or a level that was quietly promoted",
    ).toBeGreaterThan(0);

    const entry = /### macOS integration\n([\s\S]*?)\n### /.exec(UNRELEASED)?.[1];
    expect(entry, "Unreleased no longer has a macOS integration entry").toBeDefined();

    // The caveat in the notes, not a paraphrase of it: a reader who is told a banner
    // groups finished Threads and not that no test has ever seen one arrive has been
    // told the capable half of a `Partial`.
    expect(
      entry!.replace(/\s+/g, " "),
      `The macOS entry describes Notification Center without the limit every one of its ` +
        `rows carries: delivery is observed from the built Tervin.app alone, because a ` +
        `process with no application bundle gets no notification centre from macOS. ` +
        `${caveated.length} rows say so in their own note, and the entry is where a ` +
        `reader would otherwise conclude the banners are proven.`,
    ).toMatch(/built `?Tervin\.app`? alone|from the built `?Tervin\.app`? only/);
  });

  it("an_entry_is_written_once_rather_than_under_two_headings", () => {
    // Two headings for one piece of work is what a section assembled from a commit log
    // produces, and it reads as twice the work having happened. Scoped per version, since
    // two releases may each carry a group of the same shape — and the check above, which
    // reads a repeated title as an entry filed twice, is why this version's group of
    // defects is named for the release it followed rather than "Fixed" a second time.
    const repeated = [...BY_VERSION].flatMap(([version, entries]) =>
      entries
        .filter((entry, index) => entries.indexOf(entry) !== index)
        .map((entry) => `${version}: ${entry}`),
    );

    expect(repeated, `A changelog heading appears twice under one version.`).toEqual([]);
  });

  it("the_changelog_never_says_nothing_has_been_tagged", () => {
    // Both sentences were true when they were written and were falsified by `git tag`,
    // which is the failure mode a changelog is most prone to: prose about the state of
    // the project, aging inside a file that is otherwise about individual changes.
    for (const claim of ["Everything below is unreleased", "No version has been tagged"]) {
      expect(
        CHANGELOG,
        `CHANGELOG.md says "${claim}", and v0.1.0 is tagged. A sentence about what has ` +
          `been published belongs where it can be checked, not in a section heading's ` +
          `preamble where it outlives the fact it described.`,
      ).not.toContain(claim);
    }

    // Without this, a path mistake would compare an empty string against every claim and
    // report all three tests clean for a file it never read.
    expect(BY_VERSION.has("Unreleased"), "CHANGELOG.md has no Unreleased section").toBe(true);
    expect(CHANGELOG.length).toBeGreaterThan(10_000);
  });
});
