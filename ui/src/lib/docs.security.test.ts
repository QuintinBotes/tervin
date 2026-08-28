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
 *
 * ## The surfaces the review after it added
 *
 * Spec 34 re-ran that method over what the gap programme built — a control socket, a
 * scripting dictionary, an update check, saved endpoints, tmux control mode — and the
 * document gained a paragraph for each. Those paragraphs are held here the same way,
 * with one addition the earlier ones did not need: two of them state that something is
 * **not** gated, and an absence is the claim a reader is least able to check. So
 * `read_block` and `open_tab` are read back as functions and asserted to reach no
 * rules evaluation, and `send_text` is asserted to reach one — the asymmetry the
 * document describes, in the direction that would be a defect if it moved either way.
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
const CTL = read("crates/tervin-app/src/ctl.rs");
const SCRIPTING = read("crates/tervin-app/src/macos.rs");
const SDEF = read("crates/tervin-app/Tervin.sdef");
const UPDATE = read("crates/tervin-app/src/update.rs");
const PROFILE = read("crates/agent-runtime/src/profile.rs");
const TMUX_HOST = read("crates/tervin-app/src/tmux_cc.rs");
const TMUX_PROTOCOL = read("crates/session-manager/src/tmux_control.rs");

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
 * One top-level Rust function's text, from its signature to the next item.
 *
 * Used only where the document's claim is that a function reaches something, or reaches
 * nothing — `read_block` and `open_tab` are stated to pass no rules evaluation, and
 * `send_text` to pass one. A file-wide search cannot tell those three apart, because
 * every one of them lives in `ctl.rs` and the string is there either way.
 *
 * The end is the next top-level item rather than a brace count, which is enough here
 * and fails loudly rather than quietly: an item that stopped being top level would
 * shrink the slice to nothing and take the assertions with it, so the length is
 * checked by the callers' own `toContain`.
 */
function rustFn(source: string, name: string): string {
  const start = source.search(new RegExp(`\\n(?:pub(?:\\(crate\\))? )?(?:async )?fn ${name}\\(`));
  expect(start, `ctl.rs no longer defines a top-level fn ${name}`).toBeGreaterThan(-1);
  const body = source.slice(start + 1);
  const after = body.search(/\n(?:pub(?:\(crate\))? )?(?:async )?fn |\nimpl |\nstruct |\n\/\/ -/);
  return after === -1 ? body : body.slice(0, after);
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
  // Spec 34's surfaces. Every one of these is a sentence about a route that runs with
  // nobody at the keyboard, which is the kind this table exists for: a reader has no
  // way to tell a gated verb from an ungated one by reading the prose.
  {
    where: "## Local attack surface",
    claim: "one switch, off by default, over two transports",
    test: "the_ctl_socket_does_not_exist_until_the_setting_turns_it_on",
    source: "crates/tervin-app/tests/external_control.rs",
  },
  {
    where: "## Local attack surface",
    claim: "one switch, off by default, over two transports",
    test: "a_new_tab_a_script_asks_for_is_refused_until_external_control_is_switched_on",
    source: "crates/tervin-app/tests/scripting_dictionary.rs",
  },
  {
    where: "## Local attack surface",
    claim: "one switch, off by default, over two transports",
    test: "a_run_workflow_a_script_asks_for_is_refused_until_external_control_is_switched_on",
    source: "crates/tervin-app/tests/scripting_dictionary.rs",
  },
  {
    where: "## Local attack surface",
    claim: "the control socket is 0600 in a 0700 directory, set by the bind",
    test: "the_control_socket_is_owner_only_in_an_owner_only_directory",
    source: "crates/tervin-app/tests/external_control.rs",
  },
  {
    where: "## Local attack surface",
    claim: "a payload that could run itself is refused whole",
    test: "a_control_character_that_would_run_the_line_is_refused_like_a_return",
    source: "crates/tervin-app/tests/external_control.rs",
  },
  {
    where: "## Local attack surface",
    claim: "a submitted command is the whole line the rules read",
    test: "a_submit_replaces_whatever_was_left_at_the_prompt_rather_than_joining_it",
    source: "crates/tervin-app/tests/external_control.rs",
  },
  {
    where: "## Local attack surface",
    claim: "nothing from outside reaches a pane at a password prompt",
    test: "text_from_outside_never_reaches_a_pane_reading_a_password",
    source: "crates/tervin-app/tests/external_control.rs",
  },
  {
    where: "## Local attack surface",
    claim: "open-tab is held by the containment rule and the audit",
    test: "open_tab_outside_the_project_and_home_is_refused_and_never_reaches_the_window",
    source: "crates/tervin-app/tests/external_control.rs",
  },
  {
    where: "## Local attack surface",
    claim: "the dictionary is exactly what the sdef declares",
    test: "each_registered_class_is_one_the_dictionary_names_and_vice_versa",
    source: "crates/tervin-app/tests/scripting_dictionary.rs",
  },
  {
    where: "## Local attack surface",
    claim: "nothing a script can address runs a command",
    test: "nothing_a_script_reaches_can_run_anything",
    source: "crates/tervin-app/tests/scripting_dictionary.rs",
  },
  {
    where: "## Local attack surface",
    claim: "an over-length update reply is refused rather than read",
    test: "a_reply_too_large_to_be_a_release_is_refused_rather_than_read",
    source: "crates/tervin-app/tests/update_check.rs",
  },
  {
    where: "## Local attack surface",
    claim: "a redirect off the host the check asked is refused, and a same-host one is followed",
    test: "a_redirect_to_another_host_is_refused_and_nothing_reaches_it",
    source: "crates/tervin-app/tests/update_check.rs",
  },
  {
    where: "## Local attack surface",
    claim: "a renamed repository still answers, so the policy is not refuse-everything",
    test: "a_redirect_that_stays_on_the_host_is_followed_so_a_rename_still_answers",
    source: "crates/tervin-app/tests/update_check.rs",
  },
  {
    where: "## Local attack surface",
    claim: "a key typed into Settings never reaches agents.toml",
    test: "a_key_typed_into_settings_never_reaches_agents_toml",
    source: "crates/tervin-app/src/commands.rs",
  },
  {
    where: "## Local attack surface",
    claim: "a value written into a profile's env by hand is kept, in an owner-only file",
    test: "a_value_hand_written_into_a_profiles_env_is_kept_and_the_file_stays_owner_only",
    source: "crates/agent-runtime/src/profile.rs",
  },
  {
    where: "## Local attack surface",
    claim: "a control-mode connection routes output only where it mapped a pane",
    test: "output_from_a_pane_this_connection_never_mapped_reaches_no_sink",
    source: "crates/tervin-app/tests/tmux_control_mode.rs",
  },
  {
    where: "## Local attack surface",
    claim: "the end of a control stream claims nothing about any process",
    test: "a_detach_ends_control_mode_without_claiming_any_process_exited",
    source: "crates/tervin-app/tests/tmux_control_mode.rs",
  },
  {
    where: "## Local attack surface",
    claim: "no Block forms in a control-mode pane, and the note says so",
    test: "the_connections_payload_carries_the_control_mode_note_never_a_bare_level",
    source: "crates/tervin-app/tests/tmux_control_mode.rs",
  },
  {
    where: "## Local attack surface",
    claim: "an unclassified control line is kept rather than dropped",
    test: "an_unclassified_control_line_is_recorded_rather_than_dropped",
    source: "crates/tervin-app/tests/tmux_control_mode.rs",
  },
  {
    where: "## Local attack surface",
    claim: "another client does not decide how long a record is",
    test: "a_long_control_line_from_another_client_is_recorded_bounded_and_marked",
    source: "crates/tervin-app/tests/tmux_control_mode.rs",
  },
  {
    where: "## Local attack surface",
    claim: "a control byte in an unclassified control line is quoted, not written out",
    test: "an_escape_in_an_unclassified_control_line_is_quoted_rather_than_written_out",
    source: "crates/tervin-app/src/tmux_cc.rs",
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
    // It used to point at a page that held the five and is no longer in the tree, so the
    // list moved into the entry rather than being dropped: an accepted advisory named as
    // a count instead of an id is exactly what this rule refuses.
    expect(KNOWN_GAPS.match(/GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}/g) ?? []).toHaveLength(5);
    // The two whose reach is the argument for accepting them at all: one in the e2e
    // harness a developer runs, one under the build tool. Named rather than counted,
    // in the entry itself now that the page they were on is gone.
    for (const advisory of ["GHSA-jmr9-qjv8-65gv", "GHSA-2v37-7h3g-55p8"]) {
      expect(
        KNOWN_GAPS,
        `SECURITY.md accepts the advisories the audit step does not read, and ` +
          `${advisory} is no longer named beside that acceptance.`,
      ).toContain(advisory);
    }
    expect(read(".github/workflows/ci.yml")).toContain("pnpm audit --prod");
  });

  it("the_external_control_switch_is_one_answer_and_both_transports_read_it", () => {
    const external = passage(
      LOCAL_SURFACE,
      "### Driving Tervin from outside it",
      "**Filesystem permissions",
    );

    // Both routes named, and the two meanings of "off" with them: an absent socket on
    // one, a refusal in words on the other. A document that named only `tervin ctl`
    // would describe the state the product was in before the second check landed, when
    // a script could open a tab while Settings said the surface was off.
    expect(external).toContain("`tervin ctl`");
    expect(external).toContain("AppleScript");
    expect(external).toContain("Apple event");
    expect(external).toContain("ships off");

    // The switch is one stored answer, and the Apple route asks it per verb because it
    // cannot be asked at registration. So the guard has to appear once per verb: a verb
    // added without one is the defect, and it would read as nothing at all here.
    const verbs = [...SCRIPTING.matchAll(/pub const VERB_[A-Z_]+: &str = "([^"]+)";/g)].map(
      (m) => m[1]!,
    );
    const declared = /pub const COMMANDS: \[\(&str, &str\); (\d+)\]/.exec(SCRIPTING);
    expect(declared, "macos.rs no longer declares COMMANDS as a fixed-size array").not.toBeNull();
    expect(verbs).toHaveLength(Number(declared![1]));

    expect(CTL).toContain("pub fn is_enabled(");
    const guards = read("crates/tervin-app/src/lib.rs").match(/ctl::is_enabled\(/g) ?? [];
    expect(
      guards.length,
      `SECURITY.md says every verb the dictionary declares asks the switch itself, and ` +
        `lib.rs has ${guards.length} such checks for ${verbs.length} verbs. A verb ` +
        `registered without one is a door the Bridge toggle does not close, which is ` +
        `what this counts. A caller that is not a verb fails here too, deliberately: ` +
        `it reads the same switch and is worth looking at before the number moves.`,
    ).toBe(verbs.length);
  });

  it("the_control_sockets_modes_are_the_ones_its_own_bind_sets", () => {
    const socket = passage(
      LOCAL_SURFACE,
      "**Filesystem permissions are the whole of the socket's authentication.**",
      "**Two verbs are ungated",
    );

    // Both numbers, and both set here rather than inherited: the directory is remade by
    // the bind because the one `ensure_dirs` made can be swept away between launch and
    // toggle when the socket lives under the temp directory.
    //
    // Read as a named constant rather than as the literal `from_mode(0o600)` this used
    // to match. The number gained a second reader — `ControlSocket::access_control`
    // reports what restricts the socket, and a Windows implementation owes the same of
    // its security descriptor — so it is declared once and used, and a literal at the
    // call site would have been the reported number and the applied number typed twice.
    // The pair is checked at both ends: this holds the declaration against the
    // application, and `the_socket_reports_the_access_control_it_actually_applied` stats
    // the file on disk and holds it against the report.
    expect(CTL).toMatch(/const SOCKET_MODE: u32 = 0o600;/);
    expect(CTL).toContain("from_mode(SOCKET_MODE)");
    expect(CTL).toMatch(/const DIR_MODE: u32 = 0o700;/);
    expect(CTL).toContain("create_private_dir(dir)");
    expect(socket).toContain("`0600`");
    expect(socket).toContain("`0700`");

    // And the claim the bits do *not* support. What a connection proves is that the
    // caller runs as this user; the tool it names is its own word for itself.
    expect(socket).toContain("self-report");
    expect(CTL).toContain("ActionContext::external");
  });

  it("the_verbs_the_document_calls_ungated_are_the_ones_that_reach_no_rules_evaluation", () => {
    // The document says three different things about three verbs of one socket, and a
    // reader cannot check any of them. `read_block` discloses what the caller could read
    // from the database anyway; `open_tab` is held by containment and the audit and not
    // by the rules, even though what it ends in is a shell; a submitted `send-text` is
    // gated. Each is read back out of the function itself, because the strings are all
    // in `ctl.rs` either way and a file-wide search cannot tell them apart.
    const readBlock = rustFn(CTL, "read_block");
    const openTab = rustFn(CTL, "open_tab");
    const sendText = rustFn(CTL, "send_text");

    expect(readBlock).toContain("deps.store.get_block(");
    expect(readBlock).not.toContain(".evaluate(");
    expect(openTab).toContain("contained_by(");
    expect(openTab).toContain("audit(");
    expect(
      openTab,
      `ctl::open_tab now evaluates something. SECURITY.md states plainly that it is ` +
        `not gated by Tervin Rules and says why — if that changed, the paragraph is ` +
        `now understating what the verb does, which is the good direction to move in ` +
        `and the wrong document to leave behind.`,
    ).not.toContain(".evaluate(");
    expect(sendText).toContain("deps.rules.evaluate(");

    const ungated = passage(
      LOCAL_SURFACE,
      "**Two verbs are ungated because a gate would change nothing.**",
      "**`send-text` fills a prompt",
    );
    expect(ungated).toContain("`list-panes`");
    expect(ungated).toContain("`read-block`");
    expect(ungated).toContain("SQLite");

    const tab = passage(
      LOCAL_SURFACE,
      "**`open-tab` is held by the containment rule and by the audit, and not by Tervin Rules.**",
      "**The dictionary declares",
    );
    expect(tab).toContain("shell");
    expect(tab).toContain("audit rows");
  });

  it("the_refusal_at_an_unechoed_prompt_is_stated_for_both_forms_and_asked_first", () => {
    const sendText = rustFn(CTL, "send_text");
    const asked = sendText.indexOf("(deps.secure_input)(");
    const gated = sendText.indexOf("deps.rules.evaluate(");
    expect(asked, "ctl::send_text no longer asks whether the pane is echoing").toBeGreaterThan(-1);
    expect(
      asked,
      `The unechoed-read check moved after the rules evaluation. SECURITY.md says the ` +
        `submit is refused before the rules are consulted, and the reason is that an ` +
        `allow is the verdict that does the damage: the trailing return an allowed ` +
        `command earns is itself the answer at a \`read\`.`,
    ).toBeLessThan(gated);

    // Refused whole, both forms, rather than the submit alone — the naive half-fix.
    expect(sendText).toContain("SECURE_INPUT_REFUSAL");
    const prompt = passage(
      LOCAL_SURFACE,
      "**Both forms are refused at a pane whose pty has stopped echoing.**",
      "**`open-tab` is held",
    );
    expect(prompt).toContain("password prompt");
    expect(prompt).toContain("*before* the rules are consulted");

    // Every other control byte, refused by class rather than by a list of names.
    expect(CTL).toContain("text.chars().find(|c| c.is_control())");
    expect(LOCAL_SURFACE).toContain("`0x0F`");
  });

  it("the_dictionary_the_document_describes_is_the_one_the_bundle_declares", () => {
    const verbs = [...SCRIPTING.matchAll(/pub const VERB_[A-Z_]+: &str = "([^"]+)";/g)].map(
      (m) => m[1]!,
    );
    const properties = [
      ...(
        /pub const PROPERTIES: \[\(&str, &str\); (\d+)\] = \[([\s\S]*?)\];/.exec(SCRIPTING)?.[2] ??
        ""
      ).matchAll(/\("([^"]+)"/g),
    ].map((m) => m[1]!);
    const propertyCount = /pub const PROPERTIES: \[\(&str, &str\); (\d+)\]/.exec(SCRIPTING);
    expect(propertyCount).not.toBeNull();
    expect(properties).toHaveLength(Number(propertyCount![1]));
    expect(verbs.length).toBeGreaterThan(0);

    // The document names the whole surface, and a member added to either list has to be
    // written into it — the `SURFACES` defect one layer over, where a copy fell a member
    // behind and the missing one was the surface nobody could find.
    const dictionary = passage(
      LOCAL_SURFACE,
      "**The dictionary declares two verbs and three read-only properties,",
      "### The update check",
    );
    for (const name of [...verbs, ...properties]) {
      const missing = `SECURITY.md does not name \`${name}\`, which the sdef declares`;
      expect(dictionary, missing).toContain(`\`${name}\``);
    }

    // And the other direction: the sdef declares nothing the document does not name.
    // `do script` is the verb this dictionary exists in order not to have, so the file
    // is asked for its command list rather than searched for the string — the sdef's
    // own header explains the absence and therefore contains the words.
    const declared = [...SDEF.matchAll(/<command name="([^"]+)"/g)].map((m) => m[1]!);
    expect(declared.sort()).toEqual([...verbs].sort());
    expect(dictionary).toContain("`do script`");
    expect(dictionary).toContain("`write text`");
    expect(dictionary).toContain("nothing a script can address runs a command");

    // The properties answer with the switch off, which is why the paragraph beside them
    // has to say so: they disclose and cannot act.
    expect(SCRIPTING).toContain("These answer whether or not external control is switched on");
    expect(LOCAL_SURFACE).toContain("The three properties answer whether or not the switch is on");

    // And the gap that goes with all of it. The key is what makes an Apple event arrive
    // at all, it lives in a file only a bundle has, and so the last link is a manual
    // walk — an entry that would rot silently the day something could open a bundle and
    // drive it, which is the day the claim above stops being the strongest one available.
    expect(read("crates/tervin-app/Info.plist")).toContain("NSAppleScriptEnabled");
    expect(KNOWN_GAPS).toContain("NSAppleScriptEnabled");
    // It named the manual pass that would close this. That page is no longer in the tree,
    // so what is held is the claim itself: the entry has to still say nothing has
    // observed it, which is the sentence that changes on the day something does.
    expect(KNOWN_GAPS).toContain("has been observed by nothing");
  });

  it("the_update_replys_bound_is_the_constant_the_check_enforces", () => {
    const bound = constant(UPDATE, "MAX_REPLY_BYTES");
    const update = passage(
      LOCAL_SURFACE,
      "**The update check is one `GET` behind a consent, and its reply is bounded.**",
      "**A saved model endpoint",
    );
    expect(update).toContain(`${bound / 1024} KiB`);

    // Both halves, because neither refuses the other's case: counting cannot refuse a
    // peer that declares 32 MiB and sends nothing, and a declared length cannot refuse
    // a chunked flood that declares nothing at all.
    expect(UPDATE).toContain("content_length()");
    expect(UPDATE).toContain(".chunk()");
    expect(update).toContain("declared length");

    // The one thing a reader must not be able to conclude from an over-length reply.
    expect(update).toContain("never as up to date");
  });

  it("a_saved_endpoint_has_no_field_the_documents_exception_could_hide_in", () => {
    const struct = PROFILE.slice(PROFILE.indexOf("pub struct SavedEndpoint {"));
    const fields = struct.slice(0, struct.indexOf("\n}"));
    expect(fields).toContain("pub api_key_env:");
    expect(
      fields,
      `SavedEndpoint has a field a key could be written into. SECURITY.md says the ` +
        `type has none, which is what makes "the name and never the value" a property ` +
        `of the shape rather than of every write path that touches it.`,
    ).not.toContain("pub api_key:");

    const endpoint = passage(
      LOCAL_SURFACE,
      "**A saved model endpoint records a variable's name and never its value.**",
      "**tmux control mode puts",
    );
    expect(endpoint).toContain("`agents.toml`");
    expect(endpoint).toContain("`0600`");

    // The one exception, in all three places it has to be: the mode, the file's own
    // header — which is the only one the user reads — and Known gaps.
    expect(PROFILE).toContain("write_private(path");
    expect(PROFILE).toContain("This file is owner-only.");
    expect(endpoint).toContain("`env`");
    expect(KNOWN_GAPS).toContain("`AgentProfile::env`");
  });

  it("the_control_mode_paragraphs_state_the_limits_the_code_actually_has", () => {
    const tmux = passage(
      LOCAL_SURFACE,
      "**tmux control mode puts a second program's state on your screen.**",
      "**A control line Tervin cannot classify",
    );

    // A second client of the same server can retitle a tab, and a title you typed
    // outranks it — the rule an OSC 2 title already follows.
    expect(read("ui/src/lib/store.ts")).toContain("titlePinned");
    expect(tmux).toContain("OSC 2");
    expect(tmux).toContain("pinned");

    // No Block forms there, which is the capability note's own words rather than this
    // document's: a claim about a limit is worth nothing if the product does not make it
    // where the user is choosing.
    expect(TMUX_PROTOCOL).toContain("Block capture in");
    expect(tmux).toContain("No Block forms in a control-mode pane");
    expect(tmux).toContain("`BlockBuilder`");

    const unclassified = passage(
      LOCAL_SURFACE,
      "**A control line Tervin cannot classify is kept, and kept bounded.**",
      "### A project's",
    );
    expect(unclassified).toContain(`${constant(TMUX_HOST, "UNCLASSIFIED_LOG_CHARS")} characters`);
    expect(TMUX_HOST).toContain("tracing::debug!");
    expect(unclassified).toContain("`debug`");

    // The gap that goes with it: kept is not the same as seen.
    expect(KNOWN_GAPS).toContain("TERVIN_LOG=debug");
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
    expect(CONFIRMATIONS.length).toBeGreaterThanOrEqual(30);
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
