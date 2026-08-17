/**
 * `SECURITY.md` states numbers, and the code is where those numbers live.
 *
 * The document is read by somebody deciding whether to run this on a machine they care
 * about, which makes a stale bound in it worse than a stale bound anywhere else: nothing
 * about "512 members, 256 KiB per member" looks wrong once the constant behind it has
 * moved, and the reader has no way to tell. `docs.evidence.test.ts` beside this one
 * checks that a *named test* still exists; this checks that a *stated number* is still
 * the one enforced, which is the same failure in the half of the document that carries
 * no test names at all.
 *
 * It reads the constants out of the Rust rather than restating them here — a copy in a
 * test is a third place to keep in step, and the two that already exist are the problem.
 * The one thing written down twice on purpose is the numeral table: prose says "four
 * levels" where a constant says `4`, and something has to know they are the same.
 *
 * Only the sections this file's slice wrote are asserted on. The two it defers are
 * deferred to a named test rather than to a directory, which is the repair: this header
 * used to send the reader to "their own tests in `crates/tervin-app/tests`", and of the
 * two, `url_scheme.rs` reads source and `tauri.conf.json` and does not contain the string
 * `SECURITY.md` at all, while `nothing_leaves_this_machine.rs` held the *code* to a list
 * declared inside itself and never opened the document. So the network enumeration — the
 * "Three, as of this writing" and its three rows of module, destination and payload — was
 * checked by nothing, and a fourth call site would have failed the Rust test while the
 * document's "Three" silently became false. It is now
 * `the_security_document_enumerates_exactly_the_call_sites_this_test_declares`, in
 * `nothing_leaves_this_machine.rs`, which is where the list it has to agree with lives.
 *
 * `tervin://` is still deferred and still not read from a document: `url_scheme.rs`
 * asserts the parser's refusals against the parser. What SECURITY.md says about the
 * scheme is prose about those refusals, and pinning it here would be a second opinion on
 * a claim whose evidence is in one place already.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");

const read = (path: string): string => readFileSync(join(REPO, path), "utf8");

const SECURITY = read("SECURITY.md");
const WORKSPACE_DIR = read("crates/block-engine/src/workspace_dir.rs");
const DAEMON_SERVER = read("crates/terminal-core/src/daemon/server.rs");
const DAEMON_PROCESS = read("crates/tervin-app/src/daemon.rs");

/**
 * One `## `-level section's body, by its heading.
 *
 * Matched on the literal heading so that renaming a section fails here rather than
 * quietly emptying the text this file asserts against — an empty haystack passes every
 * `not.toContain` in the world.
 */
function section(heading: string): string {
  const start = SECURITY.indexOf(`\n${heading}\n`);
  expect(start, `SECURITY.md no longer has a section headed "${heading}"`).toBeGreaterThan(-1);
  const rest = SECURITY.slice(start + heading.length + 2);
  const end = rest.indexOf("\n## ");
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * A `const NAME: … = <product of integers>;`, evaluated.
 *
 * Two spellings, because a bound is written as a bare number or as a `Duration` and both
 * are the same claim: `256 * 1024` and `Duration::from_secs(7 * 24 * 60 * 60)`. Anything
 * else fails loudly rather than being parsed optimistically — a constant that has become
 * an expression is one somebody has to look at.
 */
function constant(source: string, name: string): number {
  const match = source.match(
    new RegExp(`const ${name}:[^=]+=\\s*(?:Duration::from_secs\\()?([0-9*\\s_]+)\\)?;`),
  );
  expect(match, `${name} is no longer a product of integers, or is gone`).not.toBeNull();
  return match![1]!
    .split("*")
    .map((part) => Number(part.trim().replace(/_/g, "")))
    .reduce((a, b) => a * b, 1);
}

/**
 * One passage with its line wrapping taken out.
 *
 * Every prose assertion below runs through this. A sentence in Markdown is broken
 * wherever the column ran out, so asserting on the raw text would make a reflow — which
 * changes nothing anybody reads — fail a test about what the document says.
 */
const flow = (text: string): string => text.replace(/\s+/g, " ");

/** How the prose spells a small number, because English does not use digits for these. */
const NUMERAL: Record<number, string> = {
  1: "one",
  2: "two",
  3: "three",
  4: "four",
  5: "five",
  6: "six",
  7: "seven",
  8: "eight",
  9: "nine",
};

const LOCAL_SURFACE = flow(section("## Local attack surface"));
const KNOWN_GAPS = section("## Known gaps");

describe("SECURITY.md against the code it describes", () => {
  it("the_bounds_stated_for_a_cloned_tervin_directory_are_the_ones_the_walk_enforces", () => {
    const members = constant(WORKSPACE_DIR, "MAX_MEMBERS");
    const bytes = constant(WORKSPACE_DIR, "MAX_MEMBER_BYTES");
    const depth = constant(WORKSPACE_DIR, "MAX_MEMBER_DEPTH");

    expect(LOCAL_SURFACE).toContain(`${members} members`);
    expect(LOCAL_SURFACE).toContain(`${bytes / 1024} KiB per member`);
    expect(LOCAL_SURFACE).toContain(`${NUMERAL[depth]} levels of nesting`);

    // The two properties the numbers are in service of. A document that kept the bounds
    // and dropped these would describe a walk that silently truncates.
    expect(LOCAL_SURFACE).toContain("`truncated`");
    expect(LOCAL_SURFACE).toContain("Directory symlinks are not followed");
  });

  it("the_non_memory_safe_dependency_is_named_in_the_document_and_still_in_the_manifest", () => {
    // Naming it is the whole of the mitigation, so the day it stops being true in the
    // manifest is the day the sentence has to go — in either direction.
    expect(read("crates/block-engine/Cargo.toml")).toContain("unsafe-libyaml-norway");
    expect(LOCAL_SURFACE).toContain("unsafe-libyaml-norway");
    expect(KNOWN_GAPS).toContain("unsafe-libyaml-norway");
  });

  it("the_daemons_socket_modes_and_lifetimes_are_the_ones_the_daemon_uses", () => {
    // 0600 on the socket and 0700 on the directory holding it are the authentication for
    // a socket that spawns processes. Prose writes them without the Rust `0o`.
    expect(DAEMON_SERVER).toContain("from_mode(0o600)");
    expect(LOCAL_SURFACE).toContain("`0600`");
    expect(LOCAL_SURFACE).toContain("`0700`");

    const detached = constant(DAEMON_PROCESS, "MAX_DETACHED") / (24 * 60 * 60);
    const idle = constant(DAEMON_PROCESS, "DEFAULT_IDLE_TIMEOUT") / 60;
    expect(LOCAL_SURFACE).toContain(`${NUMERAL[detached]} days`);
    expect(LOCAL_SURFACE).toContain(`${NUMERAL[idle]} minutes`);

    const replay = constant(DAEMON_SERVER, "MAX_REPLAY_BYTES");
    expect(LOCAL_SURFACE).toContain(`${replay / 1024} KiB`);
  });

  it("the_document_and_the_daemon_agree_that_nothing_starts_one_on_the_users_behalf", () => {
    // The opt-in is the reason a second process holding your shells is acceptable at
    // all. Both halves say it, and this is what stops one of them saying it alone.
    expect(DAEMON_PROCESS).toContain("It does not start itself.");
    expect(LOCAL_SURFACE).toContain("Nothing starts one on your behalf.");
    // And the single-instance answer is a live lock rather than a written-down pid.
    expect(DAEMON_SERVER).toContain("flock");
    expect(LOCAL_SURFACE).toContain("`<socket>.lock`");
  });

  it("triggers_are_described_as_running_through_the_gate_rather_than_around_it", () => {
    const at = LOCAL_SURFACE.indexOf("### Triggers, which act with nobody at the keyboard");
    expect(
      at,
      "the triggers subsection is gone from Local attack surface, and a trigger is the " +
        "one actor in this product that runs a command with nobody watching",
    ).toBeGreaterThan(-1);
    const triggers = LOCAL_SURFACE.slice(at);

    expect(triggers).toContain("Tervin Rules");
    // The actor is the trigger, not the user. The host composes this string, and a
    // document naming a different one would be describing a different audit row.
    expect(read("crates/tervin-app/src/commands.rs")).toContain('trigger “');
    expect(triggers).toContain("trigger “Rust error”");
    // `highlight` is accepted and performed nowhere, and the interface says so. The
    // document may not be the one place that rounds it up to a feature.
    expect(read("ui/src/lib/triggers.ts")).toContain("(not performed)");
    expect(triggers).toContain("performed nowhere in this build");
  });

  it("every_known_gap_says_what_would_close_it", () => {
    const entries = KNOWN_GAPS.split("\n- ").slice(1);
    // Seven is the number the section had to reach to stop being a list nobody reads;
    // the assertion is a floor, because the honest direction for this list is longer.
    expect(entries.length).toBeGreaterThanOrEqual(7);
    for (const entry of entries) {
      expect(
        flow(entry),
        "a known gap states a limitation and not what would resolve it, which is the " +
          "shape of an entry that has stopped being acted on",
      ).toContain("*Closed by*");
    }
  });
});
