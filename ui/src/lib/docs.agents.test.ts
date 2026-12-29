/**
 * What `docs/AGENTS.md` says about a runtime is what the runtime's own source says.
 *
 * The document is the one a person reads *before* deciding which agent to run, so its
 * failure mode is not a broken link — `docs.references.test.ts` covers those — but a
 * sentence that was true of the product a month ago. Four of its subjects are the kind
 * that drift silently, because each is a claim about a value written somewhere in Rust:
 *
 * - the sentence a PATH lookup writes when it *could not tell* whether a binary is
 *   installed, which is a named constant precisely so two copies cannot disagree;
 * - the number of answers that lookup has, and the number a runtime can give about an
 *   instruction file, both of which are enum variants;
 * - the permission modes offered at launch, which are a fixed array with one member
 *   deliberately missing from it;
 * - `concurrent_turns`, a capability whose whole job is to be told apart from running
 *   several Threads at once, and which every adapter reports for a different reason.
 *
 * So each test below reads the source rather than a copy of it, and fails when the
 * product changes rather than when the prose is rewritten. Where it does pin wording, it
 * pins the sentence that carries the distinction — never the paragraph around it.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readAsWritten } from "./aswritten.testkit";
import { join } from "node:path";
// The section names are catalogue keys, so a name read out of the table is resolved
// through `t` before it is compared with what the document writes. `prose.test.ts` and
// `columns.test.ts` both do the same, for the same reason: a key compared against a
// sentence matches nothing and reports every reference as broken.
import { t, type StringKey } from "./strings";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const AGENTS = readFileSync(join(REPO, "docs/AGENTS.md"), "utf8");

const source = (path: string): string => (/\.tsx?$/.test(path) ? readAsWritten(join(REPO, path)) : readFileSync(join(REPO, path), "utf8"));

/** The document split at its `##` headings, keyed by heading text. */
function sections(text: string): Map<string, string> {
  const found = new Map<string, string>();
  let heading: string | null = null;
  let body: string[] = [];
  for (const line of text.split("\n")) {
    // `###` deliberately does not open a new section: a subsection is part of what its
    // parent says, and a test asking whether a subject is covered should see all of it.
    if (line.startsWith("## ")) {
      if (heading) found.set(heading, body.join("\n"));
      heading = line.slice(3).trim();
      body = [];
    } else if (heading) {
      body.push(line);
    }
  }
  if (heading) found.set(heading, body.join("\n"));
  return found;
}

const SECTIONS = sections(AGENTS);

/** The section whose heading contains `fragment`, or a failure naming what is there. */
function section(fragment: string): string {
  const found = [...SECTIONS].find(([heading]) => heading.includes(fragment));
  expect(
    found,
    `docs/AGENTS.md has no "## …${fragment}…" section. It has: ${[...SECTIONS.keys()].join(", ")}`,
  ).toBeTruthy();
  return found![1];
}

/** Blank-line-separated paragraphs, list items kept with the paragraph they belong to. */
function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** The one paragraph containing `needle`, asserted to be exactly one. */
function paragraphWith(text: string, needle: string): string {
  const found = paragraphs(text).filter((p) => flat(p).includes(needle));
  expect(found.length, `expected exactly one paragraph mentioning "${needle}"`).toBe(1);
  return found[0]!;
}

/**
 * The same prose with its line wrapping taken out.
 *
 * Every document here is hard-wrapped at 90 columns, so a sentence a test asserts on is
 * usually broken by a newline somewhere in the middle — and which word it breaks after
 * changes whenever a word two lines up does. A test that failed on a reflow would be a
 * test that punished editing, so the wrapping is removed before anything is matched.
 */
function flat(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** Bullet items at the top level of a section. */
function bullets(text: string): string[] {
  return text.split("\n").filter((line) => /^- /.test(line));
}

/** The variant names of a Rust enum, read out of its declaration. */
function variantsOf(path: string, name: string): string[] {
  const text = source(path);
  const start = text.indexOf(`pub enum ${name} {`);
  expect(start, `${path} declares no \`pub enum ${name}\``).toBeGreaterThan(-1);
  const body = text.slice(start, text.indexOf("\n}", start));
  // Variants are the capitalised identifiers at the head of a line; doc comments and
  // field types below them are indented further or start lower-case.
  return [...body.matchAll(/^\s{4}([A-Z][A-Za-z0-9]*)\s*[({,]/gm)].map((m) => m[1]!);
}

describe("docs/AGENTS.md describes the runtimes the source describes", () => {
  it("the sentence for a PATH lookup that could not tell is the one the source writes", () => {
    // `ABSENCE_NOT_ESTABLISHED` exists because the claim has to be recognised somewhere
    // else, and the two tests that hold a reason string to it live in `session-manager`
    // and `tervin-app`, not here. What this test holds is the document to that same
    // constant, so the prose cannot drift from the value those tests pin.
    const declared = /ABSENCE_NOT_ESTABLISHED: &str = "([^"]+)"/.exec(
      source("crates/tervin-core/src/binaries.rs"),
    );
    expect(declared, "binaries.rs no longer declares ABSENCE_NOT_ESTABLISHED").toBeTruthy();

    expect(section("Finding the agent")).toContain(declared![1]!);
  });

  it("the document gives every answer a PATH lookup can give", () => {
    const variants = variantsOf("crates/tervin-core/src/binaries.rs", "Located");
    expect(variants).toEqual(["OnPath", "OnLoginPath", "NotInstalled", "Unproven"]);

    const found = section("Finding the agent");
    expect(bullets(found)).toHaveLength(variants.length);
    // The one a released Tervin actually hits: found through the login shell and not on
    // Tervin's own PATH. It is a fact about how the bundle was launched, and a document
    // that let it read as a fault would be reproducing the original bug in prose.
    expect(flat(found)).toMatch(/opened from Finder always looks like/);
  });

  it("the document gives every answer a runtime can give about an instruction file", () => {
    const variants = variantsOf("crates/agent-runtime/src/instructions.rs", "Readership");
    expect(variants).toEqual(["Native", "AfterTrust", "Ignored", "Injectable", "Unknown"]);

    const found = section("instruction files");
    expect(bullets(found)).toHaveLength(variants.length);
    // `Injectable` is deliberately not `in_force()`, and the two are one word apart in
    // the reading that matters: the runtime *could* be given the file, and has not been.
    //
    // The sentence itself, not a pattern that would settle for any "not" near "in force".
    // The looser spelling this replaces — `not .*in force` over the flattened section —
    // matched a different paragraph entirely ("The list is not the point… The same
    // `CLAUDE.md` is in force"), so deleting the sentence it exists to pin left it green.
    // A check for the distinction that cannot fail on the distinction is worth nothing.
    expect(
      flat(found),
      `The sentence separating "Tervin could pass this in" from "this is in force" is ` +
        `gone from the instruction-files section. It is the whole of the Injectable arm: ` +
        `without it the reader is told Tervin can pass a file in and left to assume it ` +
        `did.`,
    ).toContain(`"Tervin could pass this in" is not "this is in force". Until you ask, it has not been.`);
  });

  it("the instruction files section says discovery reads names and not contents", () => {
    // The promise `instructions.rs` makes in its own header. A discovery pass that
    // slurped every instruction file would put project text into memory nobody asked
    // for, and a document that omitted the promise would leave a reader unable to know.
    expect(flat(section("instruction files"))).toMatch(/reads names and sizes, never contents/);
  });

  it("concurrent turns is told apart from running several Threads at once", () => {
    // The capability's own doc comment draws this line, because the two questions have
    // different answers: three Threads run simultaneously in `parallel_threads.rs`,
    // while one session refuses a second turn on every runtime here.
    const comment = source("crates/tervin-core/src/capability.rs");
    expect(comment).toMatch(/Not the same question as running several Threads at once/);

    const found = section("One turn at a time");
    const paragraph = paragraphWith(found, "`concurrent_turns`");
    expect(flat(paragraph)).toContain("one session");
    expect(flat(paragraph)).toMatch(/not the question of running several Threads at once/);
  });

  it("every runtime the document says refuses a second turn reports that it does", () => {
    // Read from the adapters rather than trusted: the day one of them starts accepting a
    // mid-turn prompt, this stops enforcing a sentence that has become false.
    const adapters: [string, string][] = [
      ["ACP", "crates/agent-runtime/src/acp/mod.rs"],
      ["Codex", "crates/agent-runtime/src/codex/runtime.rs"],
      ["local endpoint", "crates/agent-runtime/src/local/mod.rs"],
    ];
    const found = section("One turn at a time");
    for (const [name, path] of adapters) {
      expect(source(path), `${path} no longer refuses a second turn`).toMatch(
        /concurrent_turns: CapabilityLevel::(unsupported\(|Unsupported \{)/,
      );
      expect(found.toLowerCase(), `the section does not say what ${name} does`).toContain(
        name.toLowerCase(),
      );
    }

    // Claude Code is the exception the composer is built around: it reports the same
    // capability and its reason is not a refusal, so nothing is held and the prompt goes
    // through. A document that lumped it in would describe a queue that does not exist.
    expect(source("crates/agent-runtime/src/claude/mod.rs")).toMatch(
      /concurrent_turns: CapabilityLevel::unsupported\(\s*"A session is one conversation/,
    );
    expect(flat(found)).toMatch(/Claude Code reports it unsupported as well[^.]*not a refusal/);
  });

  it("the start modes the document names are the four the adapter offers", () => {
    const claude = source("crates/agent-runtime/src/claude/mod.rs");
    const declared = /PERMISSION_MODES: \[&str; \d+\] = \[([^\]]+)\]/.exec(claude);
    expect(declared, "claude/mod.rs no longer declares PERMISSION_MODES").toBeTruthy();
    const ids = [...declared![1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
    expect(ids).not.toContain("bypassPermissions");

    // The labels a user reads, taken from the same list the live session offers.
    const labels = [...claude.matchAll(/SessionMode::new\("([^"]+)", "([^"]+)"\)/g)].map(
      (m) => m[2]!,
    );
    expect(labels).toHaveLength(ids.length);

    const found = section("Choosing a model");
    const offered = paragraphWith(found, "modes are offered");
    for (const label of labels) {
      expect(flat(offered), `the document does not offer the ${label} mode`).toContain(label);
    }
    // Stated as an absence with its reason, which is the only honest way to leave it out:
    // a one-click way to disable every check cannot be reconciled with telling somebody
    // their actions are reviewable.
    expect(flat(paragraphWith(found, "bypassPermissions"))).toMatch(
      /deliberately not among them/,
    );
  });

  it("a trigger that starts a Thread is described with the opt-in field the source reads", () => {
    // `attach_output` is the consent, and it is per action. A document naming a field
    // that had been renamed would send a reader to a `.tervin/triggers.toml` key that
    // does nothing, which is the same defect as a control that does nothing.
    expect(source("crates/block-engine/src/trigger.rs")).toMatch(
      /StartThread \{ prompt: String, attach_output: bool \}/,
    );

    const found = section("trigger is a way a Thread starts");
    expect(found).toContain("`attach_output`");
    // Not a smaller version of the same action. Without the opt-in nothing starts at all,
    // and that is the difference between a refusal and a silent degradation.
    expect(flat(found)).toMatch(/starts nothing at all/);
    // The other consent: a pattern that arrived with a `git clone`.
    expect(found).toContain("`.tervin/`");
  });

  it("every Settings reference in the document names a section Settings has", () => {
    // The section table is the Settings surface's hook since phase 2c, where it was
    // `components/SettingsPanel.tsx`'s `SECTIONS` until 2c's retirement task deleted that
    // file.
    //
    // Two shapes rather than one, because Settings has two levels and the document writes
    // both the same way. `SettingsSection` is a rail row; `SettingsGroup` is a page inside
    // one, and Bridge is a group under Advanced rather than a rail row of its own. A reader
    // sent to "Settings > Bridge" gets there either way, so both are names Settings has.
    //
    // The names arrive as catalogue keys or as literals, so both spellings are read: a scan
    // that took only the literals would find a third of them and pass, with every reference
    // to the rest reported as pointing at nothing.
    const panel = source("ui/src/surfaces/settings/useSettings.ts");
    const tables = [
      ...panel.matchAll(
        /const \w+: (?:SettingsSection\[\]|Record<SettingsSectionId, SettingsGroup\[\]>) = [[{]([\s\S]*?)\n[\]}];/g,
      ),
    ];
    // The sections, and the groups each files, since spec 048 phase 6 made Settings one page.
    expect(tables.length, "useSettings.ts no longer declares the section and group tables").toBe(2);
    const labels = tables.flatMap((table) =>
      [...table[1]!.matchAll(/name: (?:t\("([^"]+)"\)|"([^"]+)")/g)].map((m) =>
        m[1] !== undefined ? t(m[1] as StringKey) : m[2]!,
      ),
    );
    expect(labels).toContain("Bridge");

    // Both separators are in use in this document, and both mean the same walk through
    // the panel. What is checked is the first label after "Settings", because the deeper
    // path ("… › Add an ACP agent") is a control rather than a section.
    for (const match of AGENTS.matchAll(/Settings\s*[›→]\s*/g)) {
      const after = AGENTS.slice(match.index! + match[0].length);
      const named = labels.find((label) => after.startsWith(label));
      expect(
        named,
        `docs/AGENTS.md sends a reader to Settings › ${after.slice(0, 24)}…, which is not a section`,
      ).toBeTruthy();
    }
  });

  it("the runtime table still points at a Bridge panel that exists", () => {
    // The row for a tool with no protocol says the Bridge panel says so, which was a
    // forward reference to a surface three specs had written exit criteria against and
    // nobody had built. It is built now, and this is what keeps the reference resolving.
    const table = section("Which runtime to pick");
    expect(flat(table)).toMatch(/Bridge panel says so/);
    expect(source("ui/src/surfaces/settings/agents.tsx")).toMatch(
      /export function BridgeSection\(\)/,
    );
  });

  it("each subject this document was missing now has more than a mention", () => {
    // A heading and one line is how a document comes to look complete while answering
    // nothing. Four paragraphs is roughly what each of these needs to be usable: what it
    // is, what it costs, what it refuses, and where the control is.
    for (const fragment of [
      "trigger is a way a Thread starts",
      "Finding the agent",
      "Choosing a model",
      "One turn at a time",
      "instruction files",
    ]) {
      expect(
        paragraphs(section(fragment)).length,
        `"${fragment}" is a heading with almost nothing under it`,
      ).toBeGreaterThanOrEqual(4);
    }
  });
});
