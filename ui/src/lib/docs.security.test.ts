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
 *
 * ## What the final sweep added, and why it is checked here rather than only by name
 *
 * The sweep wrote three kinds of sentence into the document, and each fails differently.
 * A *confirmation* — the permission bridge is upgraded only by evidence, a restore never
 * claims a live process — is worth nothing without the test that observed it, and
 * `docs.evidence.test.ts` only asks whether a cited name exists *somewhere*. What it
 * cannot ask is whether the citation is still beside the claim it was evidence for, so
 * [`CONFIRMATIONS`] pins each name to the section that makes the claim and to the file
 * that defines it. A *finding* — the two defects this sweep closed — is a claim about
 * code that changed, so the code is read back. And a *gap* is the entry that rots
 * quietest of all: it describes a thing that is still true, and the day it stops being
 * true nothing complains, so both new ones are held to the source they point at.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";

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

/**
 * One bolded or `###` passage of an already-flowed section, from its opening to the
 * next one.
 *
 * The document's paragraphs each open with a bolded sentence, so a passage is
 * addressable without giving it a heading of its own. Asserting on the whole section
 * would let a sentence about the remote install pass because the words happen to appear
 * three paragraphs away, under the daemon.
 */
function passage(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  expect(start, `SECURITY.md no longer has a passage opening "${from}"`).toBeGreaterThan(-1);
  const rest = text.slice(start);
  const end = rest.indexOf(to);
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * Every `.ts`/`.tsx` file under `ui/src`, as absolute paths.
 *
 * Used for one claim only — that no React element in this product is given an HTML
 * string — which is a property of the whole tree rather than of the two files that
 * would be the obvious places to look.
 */
function uiSources(dir: string = join(REPO, "ui", "src"), found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) uiSources(path, found);
    else if ([".ts", ".tsx"].includes(extname(entry.name))) found.push(path);
  }
  return found;
}

/**
 * A claim the document makes, the test that observed it, and where each lives.
 *
 * These are the confirmations spec 13 asked for in writing. A confirmation is the one
 * kind of sentence in this file that is *only* as good as its citation: "a capability is
 * upgraded by evidence" reads identically whether or not anything checks it, which is
 * exactly the shape the honesty rule exists to catch.
 *
 * `where` is pinned as well as `test`, because a test name that drifts into the wrong
 * section is a reader sent to evidence for a different claim — and `source` is pinned
 * because `docs.evidence.test.ts` asks only whether the name exists somewhere in the
 * repository, which a test moved between crates still satisfies while every sentence
 * naming its old home has silently become wrong about where to look.
 */
const CONFIRMATIONS: { where: string; claim: string; test: string; source: string }[] = [
  {
    where: "## The permission gates, precisely",
    claim: "A capability is upgraded by evidence",
    test: "the_permission_bridge_is_advertised_as_partial_until_proven",
    source: "crates/agent-runtime/src/claude/mod.rs",
  },
  {
    where: "## The permission gates, precisely",
    claim: "Every capability a runtime declares absent says why",
    test: "every_capability_a_runtime_declares_absent_says_why",
    source: "crates/tervin-app/tests/capability_surface.rs",
  },
  {
    // The walk's two escape hatches, pinned beside it. Both fail open in the same
    // direction — an adapter family dropped from the registry, or a field added to
    // `Capabilities` and not to the enumeration — and either leaves the claim above
    // reading exactly as it does now while covering less than it says.
    where: "## The permission gates, precisely",
    claim: "Every capability a runtime declares absent says why",
    test: "the_capability_walk_covers_every_adapter_the_app_registers",
    source: "crates/tervin-app/tests/capability_surface.rs",
  },
  {
    where: "## The permission gates, precisely",
    claim: "Every capability a runtime declares absent says why",
    test: "the_capability_panel_lists_every_field_the_type_declares",
    source: "crates/tervin-core/src/capability.rs",
  },
  {
    where: "## The permission gates, precisely",
    claim: "`bypassPermissions` is not offered",
    test: "bypass_permissions_is_not_an_offered_mode",
    source: "crates/agent-runtime/src/claude/mod.rs",
  },
  {
    where: "## The permission gates, precisely",
    claim: "`bypassPermissions` is not offered",
    test: "a_bypass_mode_the_agent_advertises_is_never_offered_and_never_set",
    source: "crates/agent-runtime/tests/acp_session.rs",
  },
  {
    where: "## The permission gates, precisely",
    claim: "Tervin only ever tightens",
    test: "tervin_never_returns_allow_so_it_can_only_tighten",
    source: "crates/agent-runtime/src/claude/hooks.rs",
  },
  {
    where: "## Data handling",
    claim: "Nothing leaves your machine that you did not attach",
    test: "every_outbound_network_call_site_is_named_and_justified",
    source: "crates/tervin-app/tests/nothing_leaves_this_machine.rs",
  },
  {
    where: "## Data handling",
    claim: "Nothing leaves your machine that you did not attach",
    test: "the_security_document_enumerates_exactly_the_call_sites_this_test_declares",
    source: "crates/tervin-app/tests/nothing_leaves_this_machine.rs",
  },
  {
    where: "## Local attack surface",
    claim: "A pane says its session is live only where a supervisor handed that pane back",
    test: "no_pane_looks_live_after_its_supervisor_goes",
    source: "crates/tervin-app/tests/daemon_failure_modes.rs",
  },
  {
    where: "## Local attack surface",
    claim: "A pane says its session is live only where a supervisor handed that pane back",
    test: "a_supervisor_that_went_before_anyone_was_watching_is_still_reported",
    source: "crates/tervin-app/tests/daemon_failure_modes.rs",
  },
  {
    where: "## Local attack surface",
    claim: "the socket is 0600 in a 0700 directory",
    test: "a_daemon_socket_is_owner_only_in_an_owner_only_directory",
    source: "crates/terminal-core/tests/daemon_server.rs",
  },
  {
    where: "## Local attack surface",
    claim: "the socket is 0600 in a 0700 directory",
    test: "everything_a_daemon_leaves_on_disk_is_readable_only_by_its_owner",
    source: "crates/tervin-app/tests/daemon_lifecycle.rs",
  },
  {
    where: "## Local attack surface",
    claim: "the daemon log is 0600 however old it is",
    test: "a_log_left_by_an_earlier_build_is_narrowed_rather_than_inherited",
    source: "crates/tervin-app/src/daemon.rs",
  },
  {
    where: "## Local attack surface",
    claim: "a hostile `.tervin/` is listed and nothing in it happens",
    test: "a_hostile_tervin_directory_is_listed_and_none_of_it_happens",
    source: "crates/block-engine/tests/hostile_workspace_dir.rs",
  },
  {
    where: "## Local attack surface",
    claim: "a backtracking pattern does not hang the matcher",
    test: "a_pattern_that_would_hang_a_backtracking_engine_finishes_on_the_hottest_path",
    source: "crates/block-engine/src/trigger.rs",
  },
  {
    where: "## Local attack surface",
    claim: "the install is shown before it is sent",
    test: "the_line_typed_into_a_pane_decodes_to_the_script_that_was_shown",
    source: "crates/shell-integration/src/remote.rs",
  },
  {
    where: "## Local attack surface",
    claim: "nothing of this machine goes with the install",
    test: "no_generated_script_carries_a_path_from_this_machine",
    source: "crates/shell-integration/src/remote.rs",
  },
];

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

  it("the_remote_install_is_described_as_shown_in_full_before_anything_is_sent", () => {
    const remote = passage(
      LOCAL_SURFACE,
      "**Installing that hook on the machine at the other end of a pane.**",
      "**Alias enumeration**",
    );

    // The command that renders it. Named in the document because "Tervin connects to
    // nothing" is otherwise a promise about code nobody can find, and it is a `pub fn`
    // rather than a `pub async fn`: this command has no I/O to await.
    expect(remote).toContain("`remote_integration_plan`");
    const commands = read("crates/tervin-app/src/commands.rs");
    expect(commands).toContain("pub fn remote_integration_plan(");
    expect(
      commands,
      "remote_integration_plan became async, which is what an install that reaches the " +
        "far side would look like. SECURITY.md says Tervin renders the script and never " +
        "connects to run it.",
    ).not.toContain("pub async fn remote_integration_plan(");

    // Shown and sent are the same string, which is the whole of the consent: the sheet
    // renders `install_script` and the button submits `install_text`, and Rust asserts
    // one decodes to the other. Two renderings of an install are two chances to
    // describe different ones.
    const sheet = read("ui/src/components/RemoteIntegration.tsx");
    expect(sheet).toContain("plan.install_script");
    expect(sheet).toContain("plan.install_text");

    // And the thing a reader would otherwise conclude from all of this: that declining
    // means nothing crosses the connection. It does not — the marker is sent to every
    // SSH host, which the document explains one section up and repeats here because
    // this is where somebody decides.
    expect(
      remote,
      "the remote-install passage does not say that LC_TERVIN is sent to a host Tervin " +
        "never installed anything on. An offer described without it reads as the thing " +
        "that decides what leaves this machine, and it is not.",
    ).toContain("`LC_TERVIN=1`");
  });

  it("the_markdown_viewer_has_no_html_string_for_a_sanitiser_to_have_missed", () => {
    // The claim is an absence, so it is checked as one across the whole tree rather
    // than in the two files anybody would think to look at. A `dangerouslySetInnerHTML=`
    // anywhere in `ui/src` makes the sentence in SECURITY.md false, and the failure
    // would otherwise be an XSS in the process holding the user's terminal.
    // This file is excluded from its own scan, because it has to write the string out
    // in order to look for it. Nothing else is: a second test asserting the absence
    // would be a second place to keep in step, and the one place that legitimately
    // spells it is here.
    const here = new URL(import.meta.url).pathname;
    const withHtml = uiSources().filter(
      (path) => path !== here && readFileSync(path, "utf8").includes("dangerouslySetInnerHTML="),
    );
    expect(
      withHtml,
      `A component is handed an HTML string. SECURITY.md says a document from a clone ` +
        `renders through a tree of plain values with no HTML anywhere on the path, ` +
        `which is what removes the class rather than filtering instances of it.`,
    ).toEqual([]);

    expect(LOCAL_SURFACE).toContain("`dangerouslySetInnerHTML` is not called");
    expect(read("ui/src/lib/markdown.ts")).toContain("no HTML string");
  });

  it("the_two_findings_this_sweep_records_name_the_code_that_closed_them", () => {
    const found = passage(LOCAL_SURFACE, "### What the final sweep found", "## Why unsigned");

    // A `.tervin/` member is confined to `.tervin/` after resolution. The refusal is its
    // own variant so that it is reported by name rather than folded into "unreadable",
    // and all four halves are named: the link out of the project, the link at a file the
    // clone never brought, the in-project link this boundary gives up, and `.tervin/`
    // itself being the link.
    expect(read("crates/block-engine/src/workspace_dir.rs")).toContain("OutsideDirectory");
    expect(found).toContain("`fs/read_text_file`");
    for (const test of [
      "a_member_linked_outside_the_project_is_refused_by_name_rather_than_read",
      "a_member_linked_to_a_file_the_clone_never_brought_is_not_read",
      "a_member_linked_elsewhere_in_the_project_is_reported_rather_than_read",
      "a_tervin_directory_that_is_itself_a_link_out_of_the_project_reads_nothing",
    ]) {
      expect(found).toContain(test);
    }

    // An Allow rule is held to every segment the classifier would judge separately.
    // Deny and RequireApproval deliberately still match the whole line, so the guard is
    // named beside the fix: narrowing those would be this change in reverse.
    expect(read("crates/rules-engine/src/policy.rs")).toContain("fn covers_everything_that_runs");
    expect(found).toContain("an_allow_rule_matching_the_head_does_not_pass_the_tail_it_never_read");
    expect(found).toContain("a_tightening_rule_still_reads_a_line_it_is_not_at_the_front_of");
    expect(found).toContain("a_safe_head_does_not_hide_a_dangerous_tail_from_a_trigger");
  });

  it("the_gaps_this_sweep_added_still_describe_the_code_they_point_at", () => {
    // A gap is the entry that rots quietest: it describes something that is true today,
    // and the day it stops being true nothing complains. So each is read back.

    // One regex path is not the `regex` crate's. The contrast the entry draws is
    // asserted on both sides, because a gap that says "unlike everywhere else" is only
    // a gap while everywhere else is still the other way.
    expect(read("ui/src/components/SearchOverlay.tsx")).toContain("new RegExp(");
    expect(read("crates/block-engine/src/trigger.rs")).toContain(".size_limit(");
    expect(KNOWN_GAPS).toContain("SearchOverlay.tsx");
    expect(KNOWN_GAPS).toContain("`new RegExp`");

    // And the smaller half of the same entry: a rule's pattern is compiled inside the
    // match rather than once when the rule is loaded.
    expect(read("crates/rules-engine/src/policy.rs")).toContain("regex::Regex::new(pattern)");
    expect(KNOWN_GAPS).toContain("`Pattern::Regex`");

    // The advisories `pnpm audit --prod` does not read. The entry does not restate the
    // five — a list in two places is a list that disagrees — so what is pinned is that
    // the page it sends the reader to still holds them, and that the lane still narrows
    // its subject rather than its threshold.
    expect(KNOWN_GAPS).toContain("`pnpm audit --prod`");
    expect(KNOWN_GAPS).toContain("`docs/TESTING.md` §2");
    const testing = read("docs/TESTING.md");
    for (const advisory of ["GHSA-jmr9-qjv8-65gv", "GHSA-2v37-7h3g-55p8"]) {
      expect(
        testing,
        `SECURITY.md sends a reader to docs/TESTING.md for the advisories the audit ` +
          `step does not read, and ${advisory} is no longer named there.`,
      ).toContain(advisory);
    }
    expect(read(".github/workflows/ci.yml")).toContain("pnpm audit --prod");
  });

  it("each_confirmation_names_a_test_beside_the_claim_it_backs", () => {
    const missing: string[] = [];
    for (const { where, claim, test, source } of CONFIRMATIONS) {
      if (!flow(section(where)).includes(test)) missing.push(`${where} → ${claim} → ${test}`);
      if (!read(source).includes(`fn ${test}(`)) missing.push(`${source} → ${test}`);
    }

    expect(
      missing,
      `A confirmation in SECURITY.md has lost the test that observed it, or the test ` +
        `has moved and the document still points at its old home. Every line here is a ` +
        `claim spec 13 asked to be backed by evidence rather than by review, and a ` +
        `sentence with nothing behind it reads exactly like one with something behind ` +
        `it — which is the failure the honesty rule is about.`,
    ).toEqual([]);

    // Without this, a table emptied by a bad edit would pass by checking nothing.
    expect(CONFIRMATIONS.length).toBeGreaterThanOrEqual(15);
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
