/**
 * The crate graph exists twice, and this is what stops the copies drifting.
 *
 * `docs/ARCHITECTURE.md` opens with it because that document is about why the
 * boundaries are where they are, and `CLAUDE.md` repeats it because an agent reads
 * that file at the start of every session and needs to know which crate a change
 * belongs in before it opens anything. Two summaries of one tree is a duplication with
 * a reason; two summaries that disagree is a reader sent to the wrong crate.
 *
 * They had already drifted. The pane supervisor landed in `terminal-core`, `CLAUDE.md`'s
 * line gained the daemon, and `docs/ARCHITECTURE.md`'s did not — so the document with
 * the whole "The pane supervisor" section in it was also the one whose diagram said the
 * crate did PTYs and scanning and nothing else. Nothing caught that, because a diagram
 * is prose to every check in this repository.
 *
 * So this reads both blocks and holds them to each other and to the tree: the same ten
 * crates, and the same sentence about what each one is for. What it deliberately does
 * not check is the `ui/` row — it is not a crate, and the two files describe it at
 * different resolutions on purpose, since only one of them is read by someone about to
 * write TypeScript.
 *
 * What it cannot claim is that a responsibility is *true*. A line saying `git-service`
 * does hunk-level diffs is checked by `git-service`'s own tests, not from here.
 *
 * It also holds the event count, which is the same shape of defect one document down.
 * `docs/ARCHITECTURE.md` said "the 27 event names" while `EventPayload::kind()` returned
 * thirty-two, and it said so through two passes whose whole job was to make the
 * documentation true — the number had wrapped across a line break, so every grep for
 * `27 event names` came back empty and the sentence read as one nobody had written. The
 * fix is not a corrected number. A number written beside "event names" is now read back
 * out of `crates/tervin-core/src/events.rs` and compared, and the paragraph that used to
 * count the events *outside* the specified vocabulary names them instead: that list is
 * not held in this repository, so a count of it is a claim nothing here can check, which
 * is exactly how it stayed wrong.
 *
 * The first version of that rule read Markdown and nothing else, and there was a second
 * copy of the number in Rust: `crates/agent-runtime/src/handoff.rs` opened with "the same
 * 27 events" and went on saying it after the document had been corrected. The survey that
 * found it predicted the outcome in the same sentence that recorded it — "a guard that
 * reads only `*.md` would leave it" — so the scan below reads the doc comments under
 * `crates/` as well. A count of this vocabulary is a fact about `events.rs`, and where it
 * is written should not decide whether anything checks it.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI —
 * the same reason `docs.evidence.test.ts` and `ci.coverage.test.ts` sit beside it.
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");

/** Every directory under `crates/` that is actually a crate. */
function cratesOnDisk(): string[] {
  const root = join(REPO, "crates");
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "Cargo.toml")))
    .map((entry) => entry.name)
    .sort();
}

/**
 * The crate rows of the first fenced block under `heading`, as crate → responsibility.
 *
 * One parser for both files, because the two blocks are the same diagram drawn with
 * different furniture: `ARCHITECTURE.md` uses box glyphs to show the dependency
 * direction and `CLAUDE.md` writes the path. Stripping both down to a name and the rest
 * of the line is what makes "the same responsibility" a comparison rather than a
 * judgement.
 *
 * Rows naming something that is not a crate — `ui/`, and any future one — are dropped
 * here rather than filtered by the callers, so a row added to one file and not the
 * other still fails on the crate set below.
 */
function graphIn(file: string, heading: string): Map<string, string> {
  const text = readFileSync(join(REPO, file), "utf8");
  const start = text.indexOf(`\n${heading}`);
  expect(start, `${file} no longer has a section headed "${heading}"`).toBeGreaterThan(-1);

  const after = text.slice(start);
  const fence = /```\n([\s\S]*?)```/.exec(after);
  expect(fence, `${file}'s "${heading}" section no longer opens with a fenced block`).not.toBeNull();

  const known = new Set(cratesOnDisk());
  const rows = new Map<string, string>();
  for (const raw of fence![1]!.split("\n")) {
    // Box glyphs and the `crates/` prefix are furniture; what is left is a name and,
    // after two or more spaces, the sentence about it.
    const line = raw.replace(/^[\s│├└─]+/, "").replace(/^crates\//, "");
    const match = /^([a-z][a-z0-9-]*)\/?\s{2,}(\S.*?)\s*$/.exec(line);
    if (!match) continue;
    const [, name, responsibility] = match;
    if (!known.has(name!)) continue;
    expect(rows.has(name!), `${file} names ${name} twice in its crate graph`).toBe(false);
    rows.set(name!, responsibility!);
  }
  return rows;
}

const ARCHITECTURE = graphIn("docs/ARCHITECTURE.md", "## The shape");
const CLAUDE = graphIn("CLAUDE.md", "## Layout");

/**
 * Every `.rs` module under a crate's `src`, as a path relative to `crates/`.
 *
 * The tree rather than a manifest: `mod` declarations would miss a module reached
 * through a `#[path]` attribute, and the question here is what a reader will find when
 * they open the directory.
 */
function modulesOnDisk(prefix = "", found: string[] = []): string[] {
  const root = join(REPO, "crates", prefix);
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const next = prefix ? `${prefix}/${entry.name}` : entry.name;
    // Only `src`; a crate's `tests/` are named in the document by the claim they make,
    // and `docs.evidence.test.ts` is what holds those references to real definitions.
    if (entry.isDirectory()) {
      if (prefix === "" || prefix.includes("/src")) modulesOnDisk(next, found);
      else if (entry.name === "src") modulesOnDisk(next, found);
    } else if (entry.name.endsWith(".rs") && prefix.includes("src")) {
      found.push(next);
    }
  }
  return found;
}

/**
 * The modules `v0.1.0` shipped, in tree order.
 *
 * Read out of `git ls-tree -r v0.1.0 --name-only` rather than retyped. It is written
 * down for the reason `docs.changelog.test.ts` writes its released entries down: reading
 * the tag at test time is the better check and does not survive CI, where
 * `actions/checkout` fetches one commit and no tags, so the check would skip in the one
 * place it most needs to run.
 *
 * Pinning it is what scopes the check below to *new* work. `osc.rs` and `pty.rs` are
 * described in `## Terminal correctness` by what they do rather than by their filenames,
 * and rewriting fifty-seven of those into a filename table would be a file listing —
 * which is exactly what a document about *why* must not become.
 */
const SHIPPED_IN_0_1_0 = [
  "agent-runtime/src/acp/mod.rs",
  "agent-runtime/src/acp/normalize.rs",
  "agent-runtime/src/acp/protocol.rs",
  "agent-runtime/src/claude/hooks.rs",
  "agent-runtime/src/claude/mod.rs",
  "agent-runtime/src/claude/normalize.rs",
  "agent-runtime/src/claude/transcript.rs",
  "agent-runtime/src/codex/mod.rs",
  "agent-runtime/src/codex/normalize.rs",
  "agent-runtime/src/codex/runtime.rs",
  "agent-runtime/src/handoff.rs",
  "agent-runtime/src/lib.rs",
  "agent-runtime/src/local/mod.rs",
  "agent-runtime/src/mcp.rs",
  "agent-runtime/src/profile.rs",
  "agent-runtime/src/registry.rs",
  "agent-runtime/src/runtime.rs",
  "block-engine/src/builder.rs",
  "block-engine/src/lib.rs",
  "block-engine/src/model.rs",
  "block-engine/src/parse.rs",
  "block-engine/src/query.rs",
  "block-engine/src/saved.rs",
  "block-engine/src/store.rs",
  "file-index/src/fuzzy.rs",
  "file-index/src/lib.rs",
  "git-service/src/diff.rs",
  "git-service/src/lib.rs",
  "git-service/src/model.rs",
  "rules-engine/src/classify.rs",
  "rules-engine/src/lib.rs",
  "rules-engine/src/policy.rs",
  "session-manager/src/agent.rs",
  "session-manager/src/lib.rs",
  "session-manager/src/probe.rs",
  "session-manager/src/ssh.rs",
  "shell-integration/src/aliases.rs",
  "shell-integration/src/injection.rs",
  "shell-integration/src/lib.rs",
  "terminal-core/src/lib.rs",
  "terminal-core/src/osc.rs",
  "terminal-core/src/pty.rs",
  "terminal-core/src/registry.rs",
  "terminal-core/src/signals.rs",
  "tervin-app/src/agent_blocks.rs",
  "tervin-app/src/commands.rs",
  "tervin-app/src/lib.rs",
  "tervin-app/src/main.rs",
  "tervin-app/src/pane_agents.rs",
  "tervin-app/src/state.rs",
  "tervin-core/src/capability.rs",
  "tervin-core/src/events.rs",
  "tervin-core/src/ids.rs",
  "tervin-core/src/lib.rs",
  "tervin-core/src/paths.rs",
  "tervin-core/src/risk.rs",
  "tervin-core/src/thread.rs",
];

describe("the crate graph in ARCHITECTURE.md and the one in CLAUDE.md", () => {
  it("lists_every_crate_in_the_tree_and_no_crate_that_is_not_there", () => {
    const onDisk = cratesOnDisk();
    // Both directions matter. A missing row is a crate a reader will not be told about;
    // an extra row is a reader sent to a directory that does not exist.
    expect([...ARCHITECTURE.keys()].sort(), "docs/ARCHITECTURE.md's crate graph").toEqual(onDisk);
    expect([...CLAUDE.keys()].sort(), "CLAUDE.md's crate graph").toEqual(onDisk);
  });

  it("names_the_same_responsibility_for_every_crate_in_both_files", () => {
    const disagreements = [...ARCHITECTURE.entries()]
      .filter(([crate, responsibility]) => CLAUDE.get(crate) !== responsibility)
      .map(([crate, responsibility]) => `${crate}\n  ARCHITECTURE.md: ${responsibility}\n  CLAUDE.md:       ${CLAUDE.get(crate) ?? "(no row)"}`);

    expect(
      disagreements,
      `The two crate graphs describe the same crate differently. Decide which line is ` +
        `true and write it in both: a reader who is told a crate does one thing here ` +
        `and another thing there has to open the crate to find out, which is the work ` +
        `the diagram exists to save.`,
    ).toEqual([]);
  });

  it("every_module_added_since_the_first_release_is_named_in_the_document", () => {
    const added = modulesOnDisk()
      .filter((module) => !SHIPPED_IN_0_1_0.includes(module))
      .sort();
    expect(added.length, "nothing has been added since v0.1.0, which cannot be right").toBeGreaterThan(
      10,
    );

    const text = readFileSync(join(REPO, "docs", "ARCHITECTURE.md"), "utf8");
    // A submodule directory counts as naming its files: `terminal-core/src/daemon/` is
    // how the supervisor section refers to its four, and splitting one decision across
    // four filenames would make the document longer and say less. Only a directory
    // *below* `src` earns that — `agent-runtime/src/` names nothing in particular, and
    // treating it as a mention made this check pass for a module it had never heard of.
    const undescribed = added.filter((module) => {
      const parts = module.split("/");
      const file = parts[parts.length - 1]!;
      const submodule = parts.length > 3 ? `${parts.slice(0, -1).join("/")}/` : null;
      return !text.includes(file) && !(submodule !== null && text.includes(submodule));
    });

    expect(
      undescribed,
      `A module has been added since v0.1.0 and ARCHITECTURE.md has never heard of it. ` +
        `The document is about why, so the entry is the decision that produced the ` +
        `module — or a sentence saying it needed none, which still names it. Both of ` +
        `the two this check was written for were load-bearing: instructions.rs carries ` +
        `the Readership model whose Unknown arm is the honesty rule in a type, and ` +
        `connection_profiles.rs is "do not drop what you cannot classify" applied to a ` +
        `stored row. Neither was findable by searching for what it does.`,
    ).toEqual([]);
  });

  it("says_which_crate_holds_the_pane_daemon", () => {
    // The row that actually drifted, held by name rather than by the general rule
    // above: the two files agreeing on a line that has forgotten the daemon would pass
    // the comparison and still send a reader looking for the supervisor in `tervin-app`.
    // `## The pane supervisor` is where the reasoning is, and this is the pointer to it.
    expect(ARCHITECTURE.get("terminal-core")).toMatch(/daemon/);
    expect(CLAUDE.get("terminal-core")).toMatch(/daemon/);
  });
});

/**
 * ARCHITECTURE.md as one line, with the blockquote markers that would split a phrase
 * removed.
 *
 * The rules below read this and not the lines, for the reason `docs-consistency.test.ts`
 * reads a flattened document: the count that went stale was written "the 27\nevent
 * names", so it was never findable as a phrase at all. A rule a paragraph reflow can
 * switch off is not a rule.
 */
function architectureFlat(): string {
  return readFileSync(join(REPO, "docs", "ARCHITECTURE.md"), "utf8")
    .split("\n")
    .map((line) => line.replace(/^\s*(?:>\s?)+/, ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

/** `crates/tervin-core/src/events.rs`, which is where the vocabulary is defined. */
function eventsSource(): string {
  return readFileSync(join(REPO, "crates", "tervin-core", "src", "events.rs"), "utf8");
}

/**
 * The phrases that count the *whole* vocabulary, as source strings for one `RegExp` each.
 *
 * Anchored, and deliberately only two, because "two events" is a true and common
 * sentence about a pair — `block-engine`'s store says exactly that about `patch.applied`
 * and `file.changed` — so a scan for a number in front of the word would go red on prose
 * that is right. What these match is a claim about all of them: a count beside "event
 * names", which is the form `docs/ARCHITECTURE.md` uses, and "the same N events", which
 * is the form `handoff.rs` used. A count written some third way is not caught. The answer
 * to that is to write it in one of these two shapes, not to loosen the match until it
 * fires on a sentence about a pair.
 */
const COUNTS_THE_VOCABULARY = ["(\\S+)\\s+event names", "the same\\s+(\\S+)\\s+events\\b"];

/** Whatever a passage wrote where a count of the whole vocabulary belongs. */
function vocabularyCountsIn(prose: string): string[] {
  return COUNTS_THE_VOCABULARY.flatMap((pattern) =>
    [...prose.matchAll(new RegExp(pattern, "g"))].map((match) => match[1]!),
  );
}

/** Every `.rs` file under `crates/`, as a path relative to the repository root. */
function rustSources(prefix = "crates", found: string[] = []): string[] {
  for (const entry of readdirSync(join(REPO, prefix), { withFileTypes: true })) {
    const next = `${prefix}/${entry.name}`;
    // `target/` is build output — a stale copy of a corrected sentence lives there for
    // as long as nobody runs `cargo clean`, and failing on it would be failing on a
    // file no reader will ever open.
    if (entry.isDirectory()) {
      if (entry.name !== "target") rustSources(next, found);
    } else if (entry.name.endsWith(".rs")) {
      found.push(next);
    }
  }
  return found;
}

/**
 * A Rust file's comments as one line, with the markers stripped.
 *
 * Comments only, so a string literal or an identifier cannot be read as prose, and one
 * line for the reason `architectureFlat` gives: the count that survived two passes had
 * wrapped, and a rule a reflow can switch off is not a rule.
 */
function rustProse(file: string): string {
  return readFileSync(join(REPO, ...file.split("/")), "utf8")
    .split("\n")
    .map((line) => /^\s*\/\/[!/]?\s?(.*)$/.exec(line)?.[1] ?? "")
    .join(" ")
    .replace(/\s+/g, " ");
}

/**
 * Every wire name `EventPayload::kind()` returns, in the order its arms are written.
 *
 * `kind()` rather than the enum, because `kind()` is what the store writes and what the
 * UI switches on: its arms are the vocabulary as everything downstream sees it. Two
 * functions in the file are called `kind` and have the same signature — `TervinEvent`'s
 * only forwards to this one — so the impl block is the anchor rather than the name.
 */
function eventNamesInSource(): string[] {
  const source = eventsSource();
  const impl = source.indexOf("impl EventPayload {");
  expect(impl, "crates/tervin-core/src/events.rs has no `impl EventPayload` block").toBeGreaterThan(-1);
  const fn = source.indexOf("pub fn kind", impl);
  expect(fn, "`EventPayload::kind` is gone, so the vocabulary has moved and these rules have not").toBeGreaterThan(impl);

  // The arms are indented eight spaces and the match's own brace four, so the first
  // closing brace at four columns is the end of the function — enough to bound the list
  // without balancing braces, and it fails loudly rather than quietly if the shape moves.
  const body = source.slice(fn, source.indexOf("\n    }", fn));
  const names = [...body.matchAll(/=>\s*"([a-z][a-z_]*\.[a-z_]+)"/g)].map((match) => match[1]!);

  // A floor, not the count. If the parse above stops matching, every rule below passes
  // on an empty list and the guard is worse than absent; twenty is far under anything
  // the vocabulary has held and is deliberately not a second copy of the number under
  // test, which is the thing this file exists to avoid.
  expect(names.length, "no event names were parsed out of `EventPayload::kind`").toBeGreaterThan(20);
  expect(new Set(names).size, "`EventPayload::kind` returns one name from two arms").toBe(names.length);
  return names;
}

/**
 * The events whose own doc comment says they are outside the specified vocabulary.
 *
 * Derived rather than listed, because a list here would be the typed number again in
 * another costume. The marker is the sentence the variant carries — today only
 * `thread.state` says it — and the pairing with `#[serde(rename = ...)]` is what turns a
 * variant into the wire name a document would write.
 */
function eventsMarkedOutsideTheVocabulary(): string[] {
  const pattern = /Not in the specified list[\s\S]{0,400}?#\[serde\(rename = "([a-z][a-z_]*\.[a-z_]+)"\)\]/g;
  return [...eventsSource().matchAll(pattern)].map((match) => match[1]!);
}

/**
 * Every event `events.rs` stops to explain by name in its own prose.
 *
 * Backticked and matched against what `kind()` returns, so `handoff.rs` in a sentence is
 * a filename and `reasoning.progress` is an event. An event that earns a paragraph in the
 * crate that defines the vocabulary is one somebody has already decided needs explaining,
 * and the document that explains the vocabulary is where a reader will go looking for it.
 */
function eventNamesExplainedInSource(): string[] {
  const known = new Set(eventNamesInSource());
  const written = [...rustProse("crates/tervin-core/src/events.rs").matchAll(/`([a-z][a-z_]*\.[a-z_]+)`/g)];
  return [...new Set(written.map((match) => match[1]!))].filter((name) => known.has(name));
}

/**
 * Suffixes that make a backticked `x.y` a filename rather than an event name.
 *
 * `agent`, `file`, `test` and `git` are event namespaces and also words a filename
 * begins with, so `agent.rs` would otherwise read as an event nothing emits. A short
 * closed list is checkable; "does this look like a file" is not.
 */
const FILE_SUFFIXES = new Set([
  "rs", "ts", "tsx", "js", "json", "md", "toml", "css", "html", "sh", "rb", "yml", "yaml", "lock", "sock", "db", "plist",
]);

/** Every event name a document writes, as opposed to every dotted token in it. */
function eventNamesWrittenIn(file: string, namespaces: Set<string>): string[] {
  const text = readFileSync(join(REPO, ...file.split("/")), "utf8");
  const tokens = [...text.matchAll(/`([a-z][a-z_]*\.[a-z_]+)`/g)].map((match) => match[1]!);
  return [...new Set(tokens)].filter((token) => {
    const [namespace, suffix] = token.split(".");
    return namespaces.has(namespace!) && !FILE_SUFFIXES.has(suffix!);
  });
}

/**
 * Numbers written as words, so spelling one out is not a way past a scan for digits.
 *
 * One to ninety-nine, which is every count of this vocabulary anybody will write in a
 * sentence: past that a writer reaches for the numeral, and a rule that guesses at where
 * prose stops is a rule that fails on the sentence it was not imagining.
 */
const SPELLED_OUT =
  /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?)$/i;

describe("the event vocabulary as ARCHITECTURE.md describes it", () => {
  it("writes_the_event_count_the_source_actually_has", () => {
    const names = eventNamesInSource();
    const beside = vocabularyCountsIn(architectureFlat());

    expect(
      beside.length,
      `docs/ARCHITECTURE.md no longer says "event names" anywhere, so this rule is ` +
        `reading nothing. If the sentence moved, move the rule with it; if it was ` +
        `deleted, the crate that holds the vocabulary is now described without saying ` +
        `what it holds.`,
    ).toBeGreaterThan(0);

    const spelled = beside.filter((token) => SPELLED_OUT.test(token));
    expect(
      spelled,
      `A count of the event names is spelled out, and this rule reads digits. Write it ` +
        `as a numeral so it can be checked, or leave the number out — a sentence with ` +
        `no count in it cannot be wrong.`,
    ).toEqual([]);

    const wrong = beside.filter((token) => /^\d+$/.test(token) && Number(token) !== names.length);
    expect(
      wrong,
      `docs/ARCHITECTURE.md counts the event names and \`EventPayload::kind\` returns ` +
        `${names.length} of them. The number is measured now rather than typed, so the ` +
        `answer is to write ${names.length} — and if an event was just added, the ` +
        `vocabulary section is where the reason for it belongs as well.`,
    ).toEqual([]);
  });

  it("names_the_events_beyond_the_vocabulary_and_invents_none", () => {
    const names = eventNamesInSource();
    const namespaces = new Set(names.map((name) => name.split(".")[0]!));
    const written = eventNamesWrittenIn("docs/ARCHITECTURE.md", namespaces);

    const invented = written.filter((name) => !names.includes(name));
    expect(
      invented,
      `docs/ARCHITECTURE.md names an event \`EventPayload::kind\` does not return. ` +
        `Either the name was renamed in the source and the document kept the old one, ` +
        `or the document is describing an event that was never built — and the second ` +
        `is the honesty rule, not a typo.`,
    ).toEqual([]);

    // What the paragraph owes, taken from the three places that can be asked for it
    // rather than from a list typed here: the source marks `thread.state` as outside the
    // specified vocabulary in its own doc comment, `CLAUDE.md` makes
    // `runtime.unclassified` a rule an agent has to follow, and `events.rs` stops to
    // explain `reasoning.progress` twice in prose — once for what it carries and once
    // for why `is_notable` leaves it out. An event important enough for any of the three
    // is important enough for the document that explains why the vocabulary has it.
    //
    // The third source is what this rule was missing. `reasoning.progress` is neither
    // marked nor a rule in the brief, so the first two required nothing of it, and it
    // was named in no document in the repository while the source carried the whole
    // reason for its shape.
    const required = [
      ...new Set([
        ...eventsMarkedOutsideTheVocabulary(),
        ...eventNamesWrittenIn("CLAUDE.md", namespaces),
        ...eventNamesExplainedInSource(),
      ]),
    ];
    expect(required.length, "neither the source nor CLAUDE.md named an event, which cannot be right").toBeGreaterThan(0);

    const unexplained = required.filter((name) => !written.includes(name));
    expect(
      unexplained,
      `An event that the source or CLAUDE.md singles out is not named in ` +
        `docs/ARCHITECTURE.md. CLAUDE.md is the brief and this is the document it ` +
        `points at, so an event that is a rule there with no reason written here is a ` +
        `reader sent to look for one — and an event whose own source stops to explain ` +
        `it is one somebody has already decided needs explaining.`,
    ).toEqual([]);
  });

  it("states_no_count_of_the_specified_list_it_cannot_read", () => {
    // "Two events exist beyond the specified 27" was true when written and false for
    // three releases, and no check in this repository could have said so: the specified
    // list is a product document that was never committed here, so the number had
    // nothing to be compared against. A count of it is not a fact this tree holds.
    const counted = [...architectureFlat().matchAll(/specified\s+(?:list\s+of\s+)?(\S+)/g)]
      .map((match) => match[0])
      .filter((phrase) => {
        const token = phrase.split(/\s+/).pop()!.replace(/[.,;:)]+$/, "");
        return /^\d+$/.test(token) || SPELLED_OUT.test(token);
      });

    expect(
      counted,
      `docs/ARCHITECTURE.md counts the specified event vocabulary. That list is not in ` +
        `this repository, so nothing here can tell whether the number is still right — ` +
        `which is how "27" survived two documentation passes. Name the events the ` +
        `paragraph is about instead; the names are checked against the source above.`,
    ).toEqual([]);
  });
});

/**
 * The same count, one layer down, where the first version of this rule could not see it.
 *
 * Scoped to `crates/` on purpose rather than widened to every file in the tree. Two
 * places quote the stale "27" deliberately — this file's own header and
 * `docs/v1/research/docs-drift.md`, the survey that found it — and a rule that goes red
 * on the record of a defect is a rule that deletes its own evidence.
 */
describe("the event vocabulary as the crates themselves describe it", () => {
  it("carries_no_count_of_the_vocabulary_that_the_source_has_outgrown", () => {
    const names = eventNamesInSource();
    const files = rustSources();

    // A floor and not the count, for the same reason `eventNamesInSource` gives about
    // its own: if the walk stops finding files, every check below passes on an empty
    // list and the guard is worse than absent. Ten crates held 156 modules and tests
    // when this was written, and forty is far under anything a shrinking tree would
    // reach before somebody noticed.
    expect(files.length, "no Rust sources were found under crates/").toBeGreaterThan(40);

    const spelled: string[] = [];
    const wrong: string[] = [];
    for (const file of files) {
      for (const token of vocabularyCountsIn(rustProse(file))) {
        if (SPELLED_OUT.test(token)) spelled.push(`${file}: "${token}"`);
        else if (/^\d+$/.test(token) && Number(token) !== names.length) wrong.push(`${file}: "${token}"`);
      }
    }

    expect(
      spelled,
      `A Rust doc comment counts the event vocabulary in words, and this rule reads ` +
        `digits. Write it as a numeral so it can be checked, or leave the number out — ` +
        `a sentence with no count in it cannot go stale.`,
    ).toEqual([]);

    expect(
      wrong,
      `A Rust doc comment counts the event vocabulary and \`EventPayload::kind\` returns ` +
        `${names.length}. \`handoff.rs\` opened with "the same 27 events" for three ` +
        `releases after the number stopped being true, and it kept saying so through the ` +
        `pass that corrected the document, because the rule above reads Markdown. Write ` +
        `${names.length} — or, if the sentence is about some particular events rather ` +
        `than all of them, name those events instead of counting them, which is what the ` +
        `vocabulary section of ARCHITECTURE.md had to do for the same reason.`,
    ).toEqual([]);
  });
});
