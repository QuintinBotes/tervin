/**
 * @vitest-environment jsdom
 *
 * Roles: the first route in the product that creates one, and the three things it is
 * careful about.
 *
 * **What is stood in for, and what is not.** The three commands are stubbed in the shapes
 * `crates/tervin-app/src/work.rs` defines, because a jsdom process has no Tauri host and
 * the boundary is the one thing that cannot be real here. Nothing behind them is
 * simulated: what the host actually refuses, which project a save lands in, and what a
 * delete costs are asserted against a real SQLite board in
 * `crates/tervin-app/tests/roles_and_what_a_delete_costs.rs`. This file asserts what the
 * *section* does with those answers — which is where the honesty rule is at risk, because
 * every one of the three is a number or an absence the interface could round off.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

/** A stored Role in the shape `RoleView` arrives in, with every column filled. */
function view(over: Partial<api.Role> = {}, usage: api.RoleUsage = { live: 0, archived: 0 }) {
  return {
    role: {
      id: "role_1",
      project_root: "/Users/q/Projects/tervin",
      name: "Tester",
      colour: "#3CC9A7",
      glyph: "tester",
      default_mode: "single_agent",
      instructions: "Run the suite before you answer.",
      handoff_rules: ["hand to Reviewer"],
      subagent_policy: "none",
      tools: ["read", "edit", "shell", "web", "mcp", "subagent"],
      permission: "as_rules",
      skills: [],
      created_at: "2026-09-19T10:00:00Z",
      updated_at: "2026-09-19T10:00:00Z",
      ...over,
    } as api.Role,
    usage,
    unreadable_rules: [],
  } satisfies api.RoleView;
}

beforeEach(() => {
  useWorkspace.setState({ panes: {}, tabs: [], notices: [], workspaceDirOpen: false });
  vi.spyOn(api, "roleList").mockResolvedValue([]);
  vi.spyOn(api, "roleSave").mockImplementation(async (draft) =>
    view({ id: draft.id ?? "role_new", name: draft.name, colour: draft.colour }),
  );
  vi.spyOn(api, "roleDelete").mockResolvedValue({ live: 0, archived: 0 });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Settings, open on the Roles section under Advanced. */
async function rolesSection() {
  const rendered = render(<SettingsSurface />);
  fireEvent.click(rendered.getByTestId("settings-nav-roles"));
  await act(async () => {});
  return rendered;
}

/** The one control that opens a new Role's form, whether the list is empty or not. */
function newRole(rendered: ReturnType<typeof render>) {
  return rendered.getByRole("button", { name: "New role" });
}

describe("what the Roles section says before anything exists", () => {
  it("names_the_control_that_fills_the_list_rather_than_reporting_a_blank", async () => {
    const rendered = await rolesSection();
    const empty = await rendered.findByTestId("roles-empty");
    expect(empty.textContent).toContain("No Roles are defined in this project");
    // The way out, and it is a control on the same screen rather than a specification: a
    // Role is a row somebody creates here, unlike a Spec, which is a committed file.
    expect(empty.textContent).toContain("New role");
  });

  it("a_read_that_failed_is_not_drawn_as_a_project_with_no_roles", async () => {
    // The distinction `rules.tsx` draws for the audit log, one section along. "No Roles
    // are defined in this project" is a claim about the project, and a read that never
    // answered is no evidence for it — the board still has whatever it has.
    vi.mocked(api.roleList).mockRejectedValue(new Error("database is locked"));
    const rendered = await rolesSection();
    const unread = await rendered.findByTestId("roles-unread");
    expect(unread.textContent).toContain("could not read");
    expect(unread.textContent).toContain("database is locked");
    expect(rendered.queryByTestId("roles-empty")).toBeNull();
  });
});

describe("what a Role's row says about what holds it", () => {
  it("states_the_live_and_archived_counts_separately_and_says_when_they_were_counted", async () => {
    // Archiving a Task leaves its Role on it and the board's own listing hides archived
    // cards, so one total would say "3 Tasks" about a board showing one. Both numbers, and
    // the clause saying the pair is as of this read rather than as of now.
    vi.mocked(api.roleList).mockResolvedValue([view({}, { live: 1, archived: 2 })]);
    const rendered = await rolesSection();
    const row = await rendered.findByTestId("role-role_1");
    expect(row.textContent).toContain("1 Task on the board");
    expect(row.textContent).toContain("2 archived Tasks");
    expect(row.textContent).toContain("counted when this list was read");
  });

  it("draws_no_tile_and_says_so_for_a_role_written_before_tervin_kept_one", async () => {
    // R5 and R12 together. `custom` is the shape somebody picked when none of the other
    // four fitted; using it for "we could not say" is the one thing the five may not be
    // used for, and drawing nothing at all would be an absence nobody can read.
    vi.mocked(api.roleList).mockResolvedValue([
      view({ id: "role_old", glyph: null, project_root: "" }),
    ]);
    const rendered = await rolesSection();
    const row = await rendered.findByTestId("role-role_old");
    expect(rendered.getByTestId("role-no-tile-role_old").textContent).toBe("no tile");
    expect(row.querySelector("[data-role]")).toBeNull();
    // And the other half of the same row: an empty project root is offered everywhere,
    // which is a fact about reach rather than about this project.
    expect(rendered.getByTestId("role-unbound-role_old").textContent).toContain(
      "offered in every project",
    );
  });

  it("the_tile_is_drawn_in_the_roles_accent", async () => {
    // One colour per Role (005 T024): the shape is the design's, the colour the Role's own.
    vi.mocked(api.roleList).mockResolvedValue([view({ glyph: "reviewer", colour: "#FF9F1C" })]);
    const rendered = await rolesSection();
    const row = await rendered.findByTestId("role-role_1");
    expect(row.querySelector<HTMLElement>('[data-role="reviewer"]')!.style.color).toBe("rgb(255, 159, 28)");
    expect(row.querySelector('[data-testid="role-swatch"]')).toBeNull();
  });
});

describe("creating and editing a Role", () => {
  it("sends_every_column_the_form_carries_and_never_the_project_or_the_creation_time", async () => {
    // The shape that makes the store's "four-field payload emptied two columns" defect
    // unrepresentable: one command, one draft, every column a person can set. The three
    // the host owns are absent, and absent is the assertion — a webview that could name a
    // project root could write into another project's board.
    const rendered = await rolesSection();
    fireEvent.click(newRole(rendered));
    fireEvent.change(rendered.getByTestId("role-name"), { target: { value: "  Refactorer  " } });
    fireEvent.change(rendered.getByTestId("role-colour"), { target: { value: "#7C5CFF" } });
    fireEvent.click(rendered.getByText("Custom"));
    fireEvent.change(rendered.getByTestId("role-instructions"), {
      target: { value: "Leave the public interface alone." },
    });
    fireEvent.change(rendered.getByTestId("role-handoff"), {
      target: { value: "hand to Reviewer\n\n  hand to Tester  " },
    });
    fireEvent.change(rendered.getByTestId("role-subagent"), { target: { value: "none" } });
    fireEvent.click(rendered.getByTestId("role-save"));

    await waitFor(() => expect(api.roleSave).toHaveBeenCalled());
    const sent = vi.mocked(api.roleSave).mock.calls[0]![0];
    expect(sent).toEqual({
      name: "Refactorer",
      colour: "#7C5CFF",
      glyph: "custom",
      defaultMode: "single_agent",
      instructions: "Leave the public interface alone.",
      // Blank lines dropped and each rule trimmed: one per line is the form's contract
      // and an empty rule is a line somebody left behind, not a rule.
      handoffRules: ["hand to Reviewer", "hand to Tester"],
      subagentPolicy: "none",
      // A new Role starts with every kind, as a Role written before tools existed holds.
      tools: ["read", "edit", "shell", "web", "mcp", "subagent"],
      permission: "as_rules",
      // A new Role names no skill until somebody picks one.
      skills: [],
    });
    expect("id" in sent).toBe(false);
    expect("opened" in sent).toBe(false);
    expect("projectRoot" in sent).toBe(false);
    expect("createdAt" in sent).toBe(false);
  });

  it("saves_the_permission_level_chosen_and_names_a_strict_one_on_its_row", async () => {
    vi.mocked(api.roleList).mockResolvedValue([view({ permission: "ask" })]);
    const rendered = await rolesSection();
    const row = await rendered.findByTestId("role-role_1");
    expect(row.textContent).toContain("asks before changes");
    fireEvent.click(rendered.getByTestId("role-edit-role_1"));
    fireEvent.click(rendered.getByRole("button", { name: "Plan only" }));
    expect(rendered.getByTestId("role-level").textContent).toContain("Every change is denied");
    fireEvent.click(rendered.getByTestId("role-save"));
    await waitFor(() => expect(api.roleSave).toHaveBeenCalled());
    expect(vi.mocked(api.roleSave).mock.calls[0]![0].permission).toBe("plan");
  });

  it("an_edit_carries_the_id_and_the_role_it_opened_so_the_host_keeps_a_later_save", async () => {
    vi.mocked(api.roleList).mockResolvedValue([view()]);
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-edit-role_1"));
    fireEvent.change(rendered.getByTestId("role-name"), { target: { value: "Tester II" } });
    fireEvent.click(rendered.getByTestId("role-save"));

    await waitFor(() => expect(api.roleSave).toHaveBeenCalled());
    const sent = vi.mocked(api.roleSave).mock.calls[0]![0];
    expect(sent.id).toBe("role_1");
    // #292: what the form opened on, so a field this edit left alone keeps another window's
    // later save of it.
    expect(sent.opened).toEqual(view().role);
    expect(sent.name).toBe("Tester II");
    // The form opened on the stored values rather than on blanks: an edit that sent an
    // empty `instructions` because the box was never filled would erase somebody's text.
    expect(sent.instructions).toBe("Run the suite before you answer.");
    expect(sent.handoffRules).toEqual(["hand to Reviewer"]);
  });

  it("an_unreadable_handoff_rule_is_quoted_back_on_the_rule", async () => {
    // Spec 012 T014: the host's words for a line `coordinator::parse_rule` cannot read, the
    // ones the launch preview's sentence ends with, drawn under the rules while the line
    // is still in the box.
    vi.mocked(api.roleList).mockResolvedValue([
      {
        ...view({ handoff_rules: ["to Reviewer when tests pass", "hand it over"] }),
        unreadable_rules: ["hand it over"],
      },
    ]);
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-edit-role_1"));
    expect(rendered.getByTestId("role-handoff-unreadable").textContent).toBe(
      "1 rule not understood: 'hand it over'",
    );
    fireEvent.change(rendered.getByTestId("role-handoff"), {
      target: { value: "to Reviewer when tests pass" },
    });
    expect(rendered.queryByTestId("role-handoff-unreadable")).toBeNull();
  });

  it("a_save_refused_as_changed_keeps_what_was_typed_and_reads_the_list_again", async () => {
    // #292: another window changed a field this edit changed too.
    vi.mocked(api.roleList).mockResolvedValue([view()]);
    vi.mocked(api.roleSave).mockRejectedValue({ code: "role_changed", message: "This Role was changed" });
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-edit-role_1"));
    fireEvent.change(rendered.getByTestId("role-instructions"), { target: { value: "Mine." } });
    vi.mocked(api.roleList).mockResolvedValue([view({ name: "Renamed elsewhere" })]);
    fireEvent.click(rendered.getByTestId("role-save"));

    expect((await rendered.findByTestId("role-problem")).textContent).toContain("was changed");
    expect((rendered.getByTestId("role-instructions") as HTMLTextAreaElement).value).toBe("Mine.");
    expect(await rendered.findByText("Renamed elsewhere")).toBeTruthy();
  });

  it("a_form_opened_in_one_project_closes_when_the_window_switches_to_another", async () => {
    // #402: the host binds a save to the window's project at the moment Save is pressed,
    // so a draft of X's unbound Role left open across a switch would be bound to Y.
    const inProject = (root: string) =>
      useWorkspace.setState((s) => ({
        environment: { ...(s.environment ?? {}), project_root: root } as api.ShellEnvironment,
      }));
    inProject("/projects/x");
    vi.mocked(api.roleList).mockResolvedValue([view({ project_root: "" })]);
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-edit-role_1"));
    expect(rendered.getByTestId("role-save")).toBeTruthy();

    vi.mocked(api.roleList).mockResolvedValue([]);
    await act(async () => inProject("/projects/y"));

    expect(rendered.queryByTestId("role-save")).toBeNull();
    // And the list is Y's, read again, rather than X's left on screen.
    expect(await rendered.findByTestId("roles-empty")).toBeTruthy();
    expect(api.roleSave).not.toHaveBeenCalled();
  });

  it("refuses_a_new_role_with_no_tile_before_the_host_is_asked", async () => {
    // The form can see this one, so it says so without a round trip. The host refuses it
    // too, and that is the rule — this is the control agreeing with it, which is why the
    // sentence names `Custom` rather than reporting a missing field.
    const rendered = await rolesSection();
    fireEvent.click(newRole(rendered));
    fireEvent.change(rendered.getByTestId("role-name"), { target: { value: "Refactorer" } });
    fireEvent.change(rendered.getByTestId("role-colour"), { target: { value: "#7C5CFF" } });
    fireEvent.click(rendered.getByTestId("role-save"));
    await act(async () => {});

    expect(api.roleSave).not.toHaveBeenCalled();
    expect(rendered.getByTestId("role-problem").textContent).toContain("Pick a tile");
    expect(rendered.getByTestId("role-problem").textContent).toContain("Custom");
  });

  it("offers_no_tile_only_to_the_role_that_already_has_none", async () => {
    // So nothing can newly acquire the absence that means "written before the column".
    vi.mocked(api.roleList).mockResolvedValue([
      view({ id: "role_old", glyph: null, project_root: "" }),
      view({ id: "role_1", name: "Tester", glyph: "tester" }),
    ]);
    const rendered = await rolesSection();

    fireEvent.click(await rendered.findByTestId("role-edit-role_old"));
    expect(rendered.queryByText("No tile")).toBeTruthy();

    fireEvent.click(rendered.getByTestId("role-edit-role_1"));
    expect(rendered.queryByText("No tile")).toBeNull();

    fireEvent.click(newRole(rendered));
    expect(rendered.queryByText("No tile")).toBeNull();
  });

  it("draws_the_hosts_refusal_where_the_form_is_rather_than_swallowing_it", async () => {
    // A colour the swatch cannot draw, refused on the write. The interface deliberately
    // does not check it: one answer to "is this a colour Tervin can draw", and it is the
    // one that runs for every writer.
    vi.mocked(api.roleSave).mockRejectedValue(
      new Error('"rebeccapurple" is not a colour this build can draw.'),
    );
    const rendered = await rolesSection();
    fireEvent.click(newRole(rendered));
    fireEvent.change(rendered.getByTestId("role-name"), { target: { value: "Refactorer" } });
    fireEvent.change(rendered.getByTestId("role-colour"), { target: { value: "rebeccapurple" } });
    fireEvent.click(rendered.getByText("Custom"));
    fireEvent.click(rendered.getByTestId("role-save"));

    const problem = await rendered.findByTestId("role-problem");
    expect(problem.textContent).toContain("is not a colour this build can draw");
    // The form is still open on what was typed, so the value can be corrected rather than
    // retyped from nothing.
    expect(rendered.getByTestId("role-colour").getAttribute("value")).toBe("rebeccapurple");
  });
});

describe("what the instructions box admits about itself", () => {
  it("the_instructions_note_says_they_are_composed_into_the_prompt", async () => {
    // `launch_prompt` ends with the Role's instructions verbatim, so the box says where its
    // text goes and where the record of it is.
    const rendered = await rolesSection();
    fireEvent.click(newRole(rendered));
    const note = rendered.getByTestId("role-instructions-note").textContent ?? "";
    expect(note).toBe(
      "Composed into the launch prompt you consent to; the Ledger's sealed prompt is the record of what ran.",
    );
    // The handoff rules make the same admission and name their one reader, the launch
    // preview's pattern sentence (spec 012, T012), which acts on nothing.
    expect(rendered.getByTestId("role-handoff-note").textContent).toContain("not enforced");
    expect(rendered.getByTestId("role-handoff-note").textContent).toContain("the launch preview reads them");
  });
});

describe("a Role's tools, and where they are held", () => {
  it("a_roles_tools_are_switches_that_say_on_or_off_in_a_word_and_read_says_why_it_is_held", async () => {
    // Spec 012, US3: a switch per kind, its state in a word as well as its position, and
    // `read` held on with the host's reason beside it rather than a silent disabled control.
    vi.mocked(api.roleList).mockResolvedValue([view({ tools: ["read", "shell"] })]);
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-edit-role_1"));

    const held = { read: true, edit: false, shell: true, web: false, mcp: false, subagent: false };
    for (const [kind, on] of Object.entries(held)) {
      const row = rendered.getByTestId(`role-tool-${kind}`);
      const control = within(row).getByRole("switch", { name: kind });
      expect(control.getAttribute("aria-checked"), kind).toBe(String(on));
      expect(row.textContent, kind).toContain(on ? "On" : "Off");
    }
    const read = rendered.getByTestId("role-tool-read");
    expect(within(read).getByRole("switch").hasAttribute("data-disabled")).toBe(true);
    expect(read.textContent).toContain("Always on");
    expect(read.textContent).toContain("read files without asking Tervin");

    fireEvent.click(within(rendered.getByTestId("role-tool-edit")).getByRole("switch"));
    fireEvent.click(rendered.getByTestId("role-save"));
    await waitFor(() => expect(api.roleSave).toHaveBeenCalled());
    expect(vi.mocked(api.roleSave).mock.calls[0]![0].tools).toEqual(["read", "edit", "shell"]);
  });

  it("the_tools_say_where_they_are_held_and_the_subagent_note_names_the_switch", async () => {
    // Spec 012 T019: a call is checked against the set where the host asks Tervin, and only
    // there, so the note says that and points at the preview rather than reading as a gate
    // everywhere (CLAUDE.md, never present an observation as a gate).
    const rendered = await rolesSection();
    fireEvent.click(newRole(rendered));
    const note = rendered.getByTestId("role-tools-note").textContent ?? "";
    expect(note).not.toContain("Not enforced yet");
    expect(note).toContain("where the agent asks Tervin");
    expect(note).toContain("the launch preview says how");
    // #721: allowing them would let ExitPlanMode take Claude Code out of plan mode, so they
    // stay refused under a narrower set, and the editor says so.
    expect(note).toContain("With any kind off, a call Tervin cannot sort into one of these is refused too, Claude Code's TodoWrite and ExitPlanMode among them");
    const subagent = rendered.getByTestId("role-subagent-note").textContent ?? "";
    expect(subagent).toContain("read by nothing");
    expect(subagent).not.toContain("which it does not yet");
    expect(subagent).toContain("The subagent switch under Tools");
    const read = rendered.getByTestId("role-tool-read").textContent ?? "";
    expect(read).not.toContain("once a Role's tools are enforced");
  });
});

describe("deleting a Role", () => {
  it("asks_first_and_states_both_numbers_it_would_cost", async () => {
    // R13: the schema already decided this is an unassign rather than a refusal, so the
    // consent moves in front of the delete. Both numbers, because the archived ones are
    // Tasks the reader cannot go and look at.
    vi.mocked(api.roleList).mockResolvedValue([view({}, { live: 2, archived: 1 })]);
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-delete-role_1"));

    const confirm = rendered.getByTestId("role-confirm-role_1");
    expect(confirm.textContent).toContain("2 Tasks on the board");
    expect(confirm.textContent).toContain("1 archived Task");
    expect(confirm.textContent).toContain("Each keeps its branch, its status and its history");
    // Nothing has happened yet, which is the whole point of the step.
    expect(api.roleDelete).not.toHaveBeenCalled();
  });

  it("reports_what_the_delete_counted_and_not_what_was_predicted", async () => {
    // The two counts are two answers to two questions asked at two moments, and the host
    // keeps two methods for exactly this. Another window files a card against the Role
    // while the confirmation is open; the sentence afterwards is about what happened.
    vi.mocked(api.roleList).mockResolvedValue([view({}, { live: 1, archived: 1 })]);
    vi.mocked(api.roleDelete).mockResolvedValue({ live: 2, archived: 1 });
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-delete-role_1"));
    fireEvent.click(rendered.getByTestId("role-delete-confirm-role_1"));

    const said = await rendered.findByTestId("role-deleted");
    expect(said.textContent).toContain("Tester is gone");
    expect(said.textContent).toContain("2 Tasks on the board");
    // And the difference is named rather than quietly replaced, because the reader was
    // shown the other number one press ago.
    expect(said.textContent).toContain("The list had said 1 on the board and 1 archived");
  });

  it("says_nothing_about_a_recount_when_the_delete_cost_what_it_said_it_would", async () => {
    vi.mocked(api.roleList).mockResolvedValue([view({}, { live: 1, archived: 0 })]);
    vi.mocked(api.roleDelete).mockResolvedValue({ live: 1, archived: 0 });
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-delete-role_1"));
    fireEvent.click(rendered.getByTestId("role-delete-confirm-role_1"));

    const said = await rendered.findByTestId("role-deleted");
    expect(said.textContent).toContain("1 Task on the board");
    expect(said.textContent).not.toContain("The list had said");
  });

  it("draws_a_refused_delete_where_the_list_is_rather_than_inside_a_form_nobody_opened", async () => {
    // A Role another window already deleted, or one that moved project. The refusal has
    // to land somewhere on screen: a message rendered inside the editor would be a
    // refusal nobody is shown, which is worse than the delete having failed.
    vi.mocked(api.roleList).mockResolvedValue([view()]);
    vi.mocked(api.roleDelete).mockRejectedValue(
      new Error("There is no Role role_1 on this project's board."),
    );
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-delete-role_1"));
    fireEvent.click(rendered.getByTestId("role-delete-confirm-role_1"));

    const refusal = await rendered.findByTestId("role-refusal");
    expect(refusal.textContent).toContain("There is no Role role_1 on this project's board.");
    expect(rendered.queryByTestId("role-deleted")).toBeNull();
  });

  it("a_cancelled_confirmation_deletes_nothing", async () => {
    vi.mocked(api.roleList).mockResolvedValue([view({}, { live: 3, archived: 0 })]);
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-delete-role_1"));
    fireEvent.click(rendered.getByText("Cancel"));
    await act(async () => {});

    expect(api.roleDelete).not.toHaveBeenCalled();
    expect(rendered.queryByTestId("role-confirm-role_1")).toBeNull();
    expect(rendered.queryByTestId("role-deleted")).toBeNull();
  });
});

describe("the editor's four defects (spec 005, US5)", () => {
  it("a_new_forms_tile_hint_never_mentions_a_shape_kept_before", async () => {
    // A new form has no glyph yet, which is not the state of a Role saved before Tervin kept
    // one: the sentence about that Role is for that Role alone.
    const rendered = await rolesSection();
    fireEvent.click(newRole(rendered));
    const tile = rendered.getByTestId("role-glyph").textContent ?? "";
    expect(tile).not.toContain("written before");
    expect(tile).not.toContain("kept a shape");
    expect(tile).toContain("The shape is the design's");
  });

  it("an_empty_list_draws_exactly_one_new_role_control", async () => {
    const rendered = await rolesSection();
    await rendered.findByTestId("roles-empty");
    expect(rendered.getAllByRole("button", { name: "New role" })).toHaveLength(1);
  });

  it("the_word_roles_is_a_heading_once", async () => {
    // The Advanced row is named Roles and opens onto this section; a second "Roles" inside
    // it names the same thing twice.
    vi.mocked(api.roleList).mockResolvedValue([view()]);
    const rendered = await rolesSection();
    await rendered.findByTestId("role-role_1");
    const exact = rendered.getAllByText((_, element) =>
      element !== null &&
      element.children.length === 0 &&
      element.textContent?.trim() === "Roles",
    );
    expect(exact).toHaveLength(1);
  });

  it("every_field_label_is_drawn_in_the_label_register_and_names_its_control", async () => {
    const rendered = await rolesSection();
    fireEvent.click(newRole(rendered));
    const register = rendered.getByText("Name").className;
    for (const label of ["Tile", "Default mode", "Tools", "Instructions", "Handoff rules · one per line"]) {
      expect(rendered.getByText(label).className, label).toBe(register);
    }
    // Each label is its control's name, so a screen reader hears the field it is in.
    expect(rendered.getByRole("group", { name: "Tile" })).toBeTruthy();
    expect(rendered.getByRole("group", { name: "Default mode" })).toBeTruthy();
    expect(rendered.getByRole("group", { name: "Tools" })).toBeTruthy();
    expect(rendered.getByRole("textbox", { name: /^Instructions/ })).toBeTruthy();
  });
});

describe("the skills a Role names (spec 038, part A)", () => {
  function skill(name: string, scope: api.SkillScope): api.Skill {
    return {
      name,
      description: `The ${name} skill.`,
      folder: scope === "user" ? `/h/.claude/skills/${name}` : `/p/.claude/skills/${name}`,
      scope,
      dir: ".claude/skills",
      read_by: ["claude-code"],
      files: [],
      script_count: 0,
      frontmatter: "",
      digest: "",
    };
  }
  const found = (skills: api.Skill[]): api.SkillsView => ({
    discovered: { skills, problems: [], searched: [], project_digest: "", project_whole: true },
    hosts: [],
    project_root: "/p",
    project_key: "/p",
  });

  it("saving_a_roles_colour_keeps_the_skills_it_names", async () => {
    // Round 2, A-1: the field is required, so the form sends what it read, a name whose
    // folder has gone included.
    vi.spyOn(api, "skillsList").mockResolvedValue(found([skill("pdf", "user")]));
    vi.mocked(api.roleList).mockResolvedValue([view({ skills: ["pdf", "gone"] })]);
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-edit-role_1"));
    await act(async () => {});
    fireEvent.change(rendered.getByTestId("role-colour"), { target: { value: "#7C5CFF" } });
    fireEvent.click(rendered.getByTestId("role-save"));
    await waitFor(() => expect(api.roleSave).toHaveBeenCalled());
    expect(vi.mocked(api.roleSave).mock.calls[0]![0].skills).toEqual(["pdf", "gone"]);
  });

  it("the_picker_offers_the_users_own_skills_and_no_project_skill", async () => {
    vi.spyOn(api, "skillsList").mockResolvedValue(
      found([skill("pdf", "user"), skill("review", "user"), skill("deploy", "project")]),
    );
    vi.mocked(api.roleList).mockResolvedValue([view({ skills: ["review"] })]);
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-edit-role_1"));
    await act(async () => {});
    const picker = rendered.getByLabelText("Add a skill") as HTMLSelectElement;
    const offered = [...picker.options].map((o) => o.value).filter(Boolean);
    // Yours, and not one already named; never the project's.
    expect(offered).toEqual(["pdf"]);
    expect(rendered.getByTestId("role-skills").textContent).toContain(
      "A project's skills are not offered",
    );
    fireEvent.change(picker, { target: { value: "pdf" } });
    fireEvent.click(rendered.getByRole("button", { name: "Remove review" }));
    fireEvent.click(rendered.getByTestId("role-save"));
    await waitFor(() => expect(api.roleSave).toHaveBeenCalled());
    expect(vi.mocked(api.roleSave).mock.calls[0]![0].skills).toEqual(["pdf"]);
  });

  it("with_no_skill_of_yours_left_to_add_the_form_says_so_instead_of_a_dead_picker", async () => {
    vi.spyOn(api, "skillsList").mockResolvedValue(found([skill("pdf", "user")]));
    vi.mocked(api.roleList).mockResolvedValue([view({ skills: ["pdf"] })]);
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-edit-role_1"));
    await act(async () => {});
    expect(rendered.queryByLabelText("Add a skill")).toBeNull();
    expect(rendered.getByTestId("role-skills").textContent).toContain(
      "No other skill of yours was found to add.",
    );
  });

  it("a_named_skill_not_on_disk_is_drawn_not_found", async () => {
    vi.spyOn(api, "skillsList").mockResolvedValue(found([skill("pdf", "user")]));
    vi.mocked(api.roleList).mockResolvedValue([view({ skills: ["pdf", "gone"] })]);
    const rendered = await rolesSection();
    fireEvent.click(await rendered.findByTestId("role-edit-role_1"));
    await act(async () => {});
    const named = within(rendered.getByTestId("role-skills"));
    expect(named.getByTestId("role-skill-gone").textContent).toContain("not found");
    expect(named.getByTestId("role-skill-pdf").textContent).not.toContain("not found");
  });
});
