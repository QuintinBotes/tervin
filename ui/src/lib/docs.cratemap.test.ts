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
