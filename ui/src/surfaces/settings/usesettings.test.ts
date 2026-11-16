/**
 * The arithmetic Settings does between the host's answer and what a section draws.
 *
 * Every one of these lived in the section that drew it, which is the shape the surfaces
 * template forbids one level up and forbids here for the same reason: a sentence composed
 * inside a component is a sentence no test can put a value into, so the only way to check
 * it is to mount a surface and read the rendered words back. That is a fine way to prove a
 * section *draws* the sentence and a poor way to prove the sentence is right about the
 * five inputs nobody thought of.
 *
 * So they are here, they are pure, and this file is what holds them. Real values
 * throughout: a real `MacosRow`, a real `TerminalProfile`, real `CapabilityLevel`s, and
 * the keymap's own tables rather than a fixture shaped to match. Nothing is stubbed,
 * because there is nothing external to stub: not one of these functions reads the store,
 * the host, or the document.
 */

import { describe, expect, it } from "vitest";
import type * as api from "../../lib/api";
import { DEFAULT_BINDINGS, PARAMETERIZED_ACTIONS, type CustomBinding } from "../../lib/keymap";
import { t } from "../../lib/strings";
import {
  EMPTY_DRAFT,
  RENDERER_NAMES,
  SETTINGS_SECTIONS,
  capabilityNote,
  collidingWith,
  describeProfile,
  discoveryKey,
  draftOf,
  groupsOf,
  idFromName,
  isNotification,
  labelFor,
  nextSection,
  notifyKey,
  profileFromDraft,
  rendererFellBackNote,
  rendererInUse,
  roleDeleteQuestion,
  roleDeletedLine,
  roleFormOf,
  roleFromForm,
  roleHeldLine,
  shadowedByGlobalHotkey,
  systemAppearanceNote,
  type RoleForm,
} from "./useSettings";

/** One discovered runtime, as `agents_discovery` sends it. */
function discovery(overrides: Partial<api.Discovery> = {}): api.Discovery {
  return {
    runtime_id: "codex",
    display_name: "Codex",
    available: true,
    presence: { kind: "observed" },
    checked_at: "2026-11-16T09:41:07Z",
    version: "1.2.0",
    path: "/opt/homebrew/bin/codex",
    notes: [],
    capabilities: {
      tier: "enhanced_cli",
      plan_mode: { level: "unknown" },
    } as unknown as api.Capabilities,
    ...overrides,
  };
}

/** One macOS capability row, as `macos_status` sends it. */
function macosRow(id: string, level: api.CapabilityLevel = { level: "supported" }): api.MacosRow {
  return { id, label: id, detail: "", level };
}

/** One stored terminal profile. */
function profile(overrides: Partial<api.TerminalProfile> = {}): api.TerminalProfile {
  return {
    id: "work",
    name: "Work · zsh",
    program: "/bin/zsh",
    args: ["-l"],
    cwd: "~/work",
    env: { PAGER: "less -R" },
    theme_id: "parchment",
    font_family: "Berkeley Mono",
    font_size: 14,
    ...overrides,
  };
}

describe("the section model", () => {
  it("names_every_section_and_every_group_out_of_the_catalogue", () => {
    // The convention, asserted rather than trusted: a name or a line written as a literal
    // in the model is copy that lives outside the one file this product keeps copy in,
    // and the group lines beside them were already keys. `t` throws on a key that is not
    // in the catalogue, so a resolved value is proof the key exists.
    for (const section of SETTINGS_SECTIONS) {
      expect(section.name.length, `${section.id} has no name`).toBeGreaterThan(0);
      expect(section.line.length, `${section.id} has no line`).toBeGreaterThan(0);
      expect(section.name, `${section.id}'s name is a key rather than a name`).not.toMatch(
        /^settings\./,
      );
    }
    for (const id of ["appearance", "policy", "advanced"] as const) {
      for (const group of groupsOf(id)) {
        expect(group.line.length, `${group.id} opens with no line`).toBeGreaterThan(0);
        expect(group.line).not.toMatch(/^settings\./);
      }
    }
  });

  it("says_what_a_phase_will_bring_on_every_section_that_is_not_built", () => {
    // The line and the absence under it have to agree. A line describing a live section
    // over an `Empty` saying the section is absent is the interface contradicting itself
    // on one screen, which is worse than either half alone.
    for (const section of SETTINGS_SECTIONS) {
      if (!section.absence) {
        expect(section.line, `${section.id} promises a phase and is built`).not.toMatch(
          /^Phase \d/,
        );
        continue;
      }
      expect(section.line, `${section.id} reads as a live section`).toMatch(/^Phase \d/);
      const route = section.absence.route;
      expect(route.kind).toBe("path");
      if (route.kind !== "path") continue;
      // The phase in the line and the phase in the route are the same phase.
      const inLine = /^Phase (\d)/.exec(section.line)![1];
      expect(route.because, `${section.id}'s line and route name different phases`).toContain(
        `phase ${inLine}`,
      );
    }
  });

  it("files_a_group_under_exactly_one_of_the_nine_and_none_under_the_five_that_are_absent", () => {
    const filed = SETTINGS_SECTIONS.flatMap((s) => groupsOf(s.id).map((g) => g.id));
    expect(new Set(filed).size, "a group is filed under more than one section").toBe(filed.length);
    // A section that says it is not built must not also file eight settings under it.
    for (const section of SETTINGS_SECTIONS) {
      if (!section.absence) continue;
      expect(groupsOf(section.id), `${section.id} is absent and files groups`).toEqual([]);
    }
  });

  it("walks_the_nine_with_the_arrows_and_clamps_at_both_ends", () => {
    const ids = SETTINGS_SECTIONS.map((s) => s.id);
    const first = ids[0]!;
    const last = ids[ids.length - 1]!;

    expect(nextSection(first, "ArrowDown")).toBe(ids[1]);
    expect(nextSection(first, "ArrowRight")).toBe(ids[1]);
    expect(nextSection(ids[1]!, "ArrowUp")).toBe(first);
    expect(nextSection(ids[1]!, "ArrowLeft")).toBe(first);
    expect(nextSection(first, "End")).toBe(last);
    expect(nextSection(last, "Home")).toBe(first);

    // Clamped rather than wrapped, and `null` rather than the id it is already on: the
    // surface moves the focus only when this answers, so returning the current section
    // would make every press at an end a focus call that changes nothing.
    expect(nextSection(last, "ArrowDown")).toBeNull();
    expect(nextSection(first, "ArrowUp")).toBeNull();
    expect(nextSection(first, "Home")).toBeNull();
    expect(nextSection(last, "End")).toBeNull();

    // And a key the nav does not claim is left alone, which is what keeps a keystroke
    // meant for the section beside it from being eaten by the rail.
    for (const key of ["a", "Enter", " ", "Tab", "Escape", "PageDown"]) {
      expect(nextSection(first, key), `${key} was claimed`).toBeNull();
    }
  });
});

describe("what a runtime said about itself", () => {
  it("returns_the_sentence_an_adapter_attached_and_writes_none_of_its_own", () => {
    expect(capabilityNote({ level: "partial", note: "read by nobody" })).toBe("read by nobody");
    expect(capabilityNote({ level: "unsupported", reason: "codex has no plan mode" })).toBe(
      "codex has no plan mode",
    );
    // Empty for the two that carry neither, deliberately: a column filled with "no note"
    // would be Settings writing a sentence the adapter did not.
    expect(capabilityNote({ level: "supported" })).toBe("");
    expect(capabilityNote({ level: "unknown" })).toBe("");
  });

  it("keys_a_discovered_row_by_its_position_so_two_answers_cannot_share_one", () => {
    // The walk probes every adapter and then every generic agent, and for a release both
    // passes answered to `codex`. React reconciles by key, so of two rows sharing one it
    // draws one and drops the other with nothing said.
    const rows = [discovery(), discovery()];
    const keys = rows.map((d, i) => discoveryKey(d, i));
    expect(new Set(keys).size).toBe(2);
    // And the bare id is not the key, because the bare id is the runtime's name and the
    // ledger and the tests read it as such.
    expect(keys).not.toContain("codex");
    expect(keys[0]).toContain("codex");
  });
});

describe("which half of the macOS table a row belongs to", () => {
  it("splits_on_the_id_the_host_calls_stable_and_not_on_the_group_it_arrived_in", () => {
    // The six Notification Center rows, by the prefix `macos.rs` gives them.
    for (const id of [
      "notify_approval",
      "notify_thread_end",
      "notify_long_command",
      "notify_program",
      "notify_time_sensitive",
      "notify_focus_filter",
    ]) {
      expect(isNotification(macosRow(id)), id).toBe(true);
    }
    for (const id of ["touch_id", "system_appearance", "accessibility", "dock_menu"]) {
      expect(isNotification(macosRow(id)), id).toBe(false);
    }
  });

  it("gives_a_switch_only_to_the_four_notifications_tervin_actually_posts", () => {
    expect(notifyKey("notify_long_command")).toBe("longCommand");
    expect(notifyKey("notify_approval")).toBe("approval");
    expect(notifyKey("notify_thread_end")).toBe("threadEnd");
    expect(notifyKey("notify_program")).toBe("program");
    // The two notification rows that are stated absences get none: a switch over a
    // capability this build does not have is the control that does nothing.
    expect(notifyKey("notify_time_sensitive")).toBeNull();
    expect(notifyKey("notify_focus_filter")).toBeNull();
    expect(notifyKey("touch_id")).toBeNull();
  });
});

describe("a terminal profile and the form that edits it", () => {
  it("round_trips_a_stored_profile_through_the_form_without_losing_a_field", () => {
    const back = profileFromDraft(draftOf(profile()));
    expect("problem" in back ? back.problem : "").toBe("");
    if ("problem" in back) return;
    expect(back.profile).toEqual(profile());
  });

  it("keeps_the_id_a_rename_would_otherwise_orphan_every_pane_from", () => {
    const draft = { ...draftOf(profile()), name: "Something else entirely" };
    const back = profileFromDraft(draft);
    if ("problem" in back) throw new Error(back.problem);
    // Generated once, when a profile is first saved, and never again: a saved session and
    // the config file refer to a profile by its id.
    expect(back.profile.id).toBe("work");
    expect(back.profile.name).toBe("Something else entirely");
  });

  it("makes_an_id_out_of_a_name_and_falls_back_rather_than_returning_an_empty_one", () => {
    expect(idFromName("Work · zsh")).toBe("work-zsh");
    expect(idFromName("  Logs  ")).toBe("logs");
    expect(idFromName("A/B (2)")).toBe("a-b-2");
    // A name with nothing id-shaped in it falls back to a timestamp rather than to an
    // empty string, which the host refuses.
    expect(idFromName("···")).toMatch(/^profile-\d+$/);
    expect(idFromName("日本語")).toMatch(/^profile-\d+$/);
  });

  it("refuses_what_the_form_itself_can_see_and_leaves_the_rest_to_the_host", () => {
    expect(profileFromDraft({ ...EMPTY_DRAFT, name: "   " })).toEqual({
      problem: t("settings.profile.needsName"),
    });
    const bad = profileFromDraft({ ...EMPTY_DRAFT, name: "Logs", env: "PAGER" });
    expect("problem" in bad && bad.problem).toContain("not an environment variable");
    // A comment and a blank line are neither a variable nor a refusal.
    const fine = profileFromDraft({
      ...EMPTY_DRAFT,
      name: "Logs",
      env: "# a note\n\nPAGER=less -R",
    });
    if ("problem" in fine) throw new Error(fine.problem);
    // Split on the *first* `=`, because a value is whatever follows, verbatim.
    expect(fine.profile.env).toEqual({ PAGER: "less -R" });
  });

  it("says_what_a_profile_opens_in_one_line_and_names_the_login_shell_when_it_names_none", () => {
    expect(describeProfile(profile())).toBe("/bin/zsh -l · in ~/work · PAGER");
    expect(describeProfile(profile({ program: null, args: [], cwd: null, env: {} }))).toBe(
      t("settings.profile.loginShell"),
    );
  });
});

describe("the sentences the appearance section reads back", () => {
  it("names_what_was_observed_of_the_system_and_says_so_when_nothing_has_been", () => {
    expect(systemAppearanceNote("light")).toBe("The system is currently light.");
    expect(systemAppearanceNote("dark")).toBe("The system is currently dark.");
    expect(systemAppearanceNote("unreadable")).toBe("The system is currently unreadable.");
    // `null` is startup and nothing else, and it says the reading has not happened rather
    // than guessing at an answer.
    expect(systemAppearanceNote(null)).toBe("The system setting has not been read yet.");
  });

  it("reports_no_renderer_one_renderer_and_several_as_three_different_facts", () => {
    expect(rendererInUse([])).toBe(t("settings.renderer.none"));
    expect(rendererInUse(["webgl"])).toBe("Drawing with WebGL.");
    // Not a defensive branch: a pane whose WebGL context is lost drops to the DOM
    // renderer on its own while its siblings carry on.
    const several = rendererInUse(["webgl", "dom"]);
    expect(several).toContain("WebGL and DOM");
    expect(several).toContain("falls to the DOM renderer on its own");
  });

  it("names_the_rung_a_fallback_stepped_down_from_only_when_one_was_recorded", () => {
    expect(rendererFellBackNote("webgl", "dom")).toBe(
      "A previous run stopped responding while using WebGL, so Tervin stepped down to DOM and has stayed there since.",
    );
    // An install that carried the record across an update has no origin, and neither has
    // one naming the canvas rung xterm.js 6.0.0 took away. Guessing the rung would be the
    // honesty rule failing in the one row it exists to keep.
    const noOrigin = rendererFellBackNote(null, "dom");
    expect(noOrigin).toContain("was not recorded");
    expect(noOrigin).not.toContain("while using");
  });

  it("writes_a_renderer_in_prose_because_webgl_is_a_key_and_not_a_name", () => {
    expect(RENDERER_NAMES.webgl).toBe("WebGL");
    expect(RENDERER_NAMES.dom).toBe("DOM");
    // Two rungs, and the table is the one place a third would have to be written down to
    // be drawn anywhere. `Object.keys` rather than an absence of `canvas`, so a rung
    // added without a name fails here as well as a rung removed without one.
    expect(Object.keys(RENDERER_NAMES).sort()).toEqual(["dom", "webgl"]);
  });
});

describe("what a chord would take from another binding", () => {
  it("names_the_rival_through_the_keymaps_own_conflict_audit", () => {
    // ⌘K is the command palette in the stock keymap, and binding it to something else is
    // a collision the keymap already knows how to find. Asserted through the shipped
    // table rather than a fixture, because a second answer to "is this a conflict" would
    // be free to disagree with the one `resolve` uses.
    const palette = DEFAULT_BINDINGS.find((b) => b.id === "palette.open")!;
    const rivals = collidingWith("pane.new", palette.keys, {}, []);
    expect(rivals).toContain("palette.open");

    // And a chord nothing holds collides with nothing.
    expect(collidingWith("pane.new", "mod+shift+alt+f9", {}, [])).toEqual([]);
  });

  it("labels_a_stock_action_from_the_table_and_a_users_own_from_what_they_wrote", () => {
    const palette = DEFAULT_BINDINGS.find((b) => b.id === "palette.open")!;
    expect(labelFor("palette.open", [])).toBe(palette.label);

    // A rival can be user-authored, and its generated id says nothing to anyone.
    const custom: CustomBinding[] = [
      {
        id: "c-1",
        action: PARAMETERIZED_ACTIONS[0]!.id,
        arg: "3",
        keys: "mod+shift+y",
        when: "global",
      } as CustomBinding,
    ];
    expect(labelFor("c-1", custom)).not.toBe("c-1");
    expect(labelFor("c-1", custom).length).toBeGreaterThan(1);

    // An id nothing holds is drawn as itself rather than as a blank.
    expect(labelFor("gone.forever", [])).toBe("gone.forever");
  });

  it("names_what_a_system_wide_chord_would_swallow_including_a_sequence_it_only_prefixes", () => {
    const custom: CustomBinding[] = [
      {
        id: "c-seq",
        action: "palette.open",
        keys: "mod+y mod+p",
        when: "global",
      } as CustomBinding,
    ];
    // The first chord is the one the operating system takes, and a sequence whose prefix
    // never arrives is dead whole, so it belongs in this list as much as a plain chord.
    expect(shadowedByGlobalHotkey("mod+y", {}, custom)).toContain("c-seq");
    expect(shadowedByGlobalHotkey("mod+p", {}, custom)).not.toContain("c-seq");
    // A chord this build cannot parse shadows nothing rather than everything.
    expect(shadowedByGlobalHotkey("not a chord at all", {}, custom)).toEqual([]);
  });
});

/** A stored Role, as `role_list` sends one. */
function role(over: Partial<api.Role> = {}): api.Role {
  return {
    id: "role_1",
    project_root: "/Users/q/Projects/tervin",
    name: "Tester",
    colour: "#3CC9A7",
    glyph: "tester",
    default_mode: "single_agent",
    instructions: "Run the suite before you answer.",
    handoff_rules: ["hand to Reviewer", "never to Planner"],
    subagent_policy: "one, for search",
    created_at: "2026-09-19T10:00:00Z",
    updated_at: "2026-09-19T10:00:00Z",
    ...over,
  };
}

describe("what Settings says about a Role and what deleting one would cost", () => {
  it("never_collapses_the_live_and_archived_counts_into_one_total", () => {
    // The store keeps two numbers because archiving a Task leaves its Role on it and the
    // board's listing hides archived cards. One total would say "51 Tasks" about a board
    // showing one, and the person would go looking for fifty cards that are not there.
    // Both sentences carry both numbers, at every combination including the zeros.
    for (const usage of [
      { live: 0, archived: 0 },
      { live: 1, archived: 0 },
      { live: 0, archived: 1 },
      { live: 2, archived: 3 },
    ]) {
      for (const said of [roleHeldLine(usage), roleDeleteQuestion(usage)]) {
        expect(said, `${usage.live}/${usage.archived}`).toContain(String(usage.live));
        expect(said).toContain(String(usage.archived));
        expect(said).toContain("archived");
        expect(said).toContain("on the board");
      }
    }
    // The plural is the catalogue's rather than a ternary over English grammar.
    expect(roleHeldLine({ live: 1, archived: 2 })).toContain("1 Task on the board");
    expect(roleHeldLine({ live: 1, archived: 2 })).toContain("2 archived Tasks");
  });

  it("marks_the_count_beside_a_role_as_the_moment_it_was_read", () => {
    // It is a prediction, and a prediction drawn as a fact about now is the thing the
    // host's two methods exist to keep apart.
    expect(roleHeldLine({ live: 1, archived: 0 })).toContain("counted when this list was read");
  });

  it("reports_what_a_delete_counted_and_names_the_prediction_only_when_they_differ", () => {
    // The authority is the number counted inside the transaction that did the delete. The
    // one the confirmation showed appears only where the board moved under it, because a
    // reader who was shown the other number one press ago is owed the difference.
    const same = roleDeletedLine("Tester", { live: 1, archived: 1 }, { live: 1, archived: 1 });
    expect(same).toContain("Tester is gone");
    expect(same).toContain("1 Task on the board");
    expect(same).not.toContain("The list had said");

    const moved = roleDeletedLine("Tester", { live: 1, archived: 1 }, { live: 2, archived: 1 });
    expect(moved).toContain("2 Tasks on the board");
    expect(moved).toContain("The list had said 1 on the board and 1 archived");

    // Either half moving is a difference, including the one the board hides.
    expect(
      roleDeletedLine("Tester", { live: 1, archived: 0 }, { live: 1, archived: 4 }),
    ).toContain("The list had said");
  });
});

describe("the Role form, between the row and the host", () => {
  it("opens_on_the_stored_row_so_an_edit_does_not_erase_what_it_never_showed", () => {
    const form = roleFormOf(role());
    expect(form.editing).toBe("role_1");
    expect(form.instructions).toBe("Run the suite before you answer.");
    // One rule per line, which is the form's contract and the only reason it is a string.
    expect(form.handoffRules).toBe("hand to Reviewer\nnever to Planner");
    expect(form.glyph).toBe("tester");
  });

  it("refuses_what_the_form_itself_can_see_and_leaves_the_colour_to_the_one_answer", () => {
    const blank = roleFromForm({ ...roleFormOf(role()), name: "   " });
    expect("problem" in blank && blank.problem).toContain("needs a name");

    // A colour the swatch cannot draw is *not* refused here. There is one answer to that
    // question and it runs on every writer; a copy in this file would be a second answer
    // free to disagree with the host's.
    const odd = roleFromForm({ ...roleFormOf(role()), colour: "rebeccapurple" });
    expect("draft" in odd && odd.draft.colour).toBe("rebeccapurple");
  });

  it("refuses_a_new_role_with_no_tile_and_lets_one_that_has_none_keep_it", () => {
    // `null` is this build's record that a row was written before it kept a shape. Nothing
    // new may look like that, and a row that already does must stay saveable — otherwise
    // renaming a pre-schema-5 Role forces somebody to invent a shape for it.
    const fresh: RoleForm = { ...roleFormOf(role()), editing: null, glyph: null };
    const refused = roleFromForm(fresh);
    expect("problem" in refused && refused.problem).toContain("Pick a tile");
    expect("problem" in refused && refused.problem).toContain("Custom");

    const legacy = roleFromForm({ ...roleFormOf(role({ glyph: null })), glyph: null });
    expect("draft" in legacy && legacy.draft.glyph).toBeNull();
    expect("draft" in legacy && legacy.draft.id).toBe("role_1");
  });

  it("names_none_of_the_three_columns_the_host_owns", () => {
    // `project_root`, `created_at` and `updated_at`. A webview able to name the first
    // could write into another project's board; one able to name the second would move a
    // Role's creation time forward on every edit.
    const built = roleFromForm(roleFormOf(role()));
    expect("draft" in built).toBe(true);
    if (!("draft" in built)) return;
    expect(Object.keys(built.draft).sort()).toEqual([
      "colour",
      "defaultMode",
      "glyph",
      "handoffRules",
      "id",
      "instructions",
      "name",
      "subagentPolicy",
    ]);
  });

  it("drops_a_blank_handoff_line_rather_than_storing_a_rule_that_says_nothing", () => {
    const built = roleFromForm({
      ...roleFormOf(role()),
      handoffRules: "  hand to Reviewer  \n\n\n  hand to Tester\n",
    });
    expect("draft" in built && built.draft.handoffRules).toEqual([
      "hand to Reviewer",
      "hand to Tester",
    ]);
  });
});
