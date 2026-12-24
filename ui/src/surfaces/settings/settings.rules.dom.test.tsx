/**
 * @vitest-environment jsdom
 *
 * Tervin Rules edited from Settings (spec 006): the list says whose each rule is, the form
 * adds a deny rule and nothing else, Remove is offered only on the person's own, and a built-in
 * rule that asks is switched off only past a warning. "Try a command" answers for the line on
 * screen only, and a project's `.tervin/policy.yaml` asks for approval before its allows count.
 *
 * The surface and the store are the real ones; the host is mocked here, so what is held is
 * what the window sends and draws. What the host does with it is
 * `crates/tervin-app/tests/rules_edited_from_the_window.rs`, against a real engine and
 * database.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { SettingsSurface } from "./SettingsSurface";

const BUILT_IN: api.PolicyRule = {
  id: "b1",
  name: "Privilege escalation",
  pattern: { match: "program", program: "sudo" },
  effect: "require_approval",
  reason: "Runs with elevated privileges and can affect the whole system.",
  enabled: true,
  source: "built_in",
  category: "sudo",
};

const CLEAN: api.PolicyRule = {
  ...BUILT_IN,
  id: "b2",
  name: "Git clean",
  pattern: { match: "regex", pattern: "git clean" },
  category: "deleting_files",
};

const DELETE: api.PolicyRule = {
  ...CLEAN,
  id: "b3",
  name: "Recursive or forced delete",
  pattern: { match: "classified" },
};

const BLOCKS: api.PolicyRule = { ...BUILT_IN, id: "b4", name: "Never this", effect: "deny" };

const ALL = [BUILT_IN, CLEAN, DELETE, BLOCKS];

const MINE: api.PolicyRule = {
  id: "u1",
  name: "No recursive deletes",
  pattern: { match: "prefix", prefix: "rm -rf" },
  effect: "deny",
  reason: "Recursive deletes are run by hand here.",
  enabled: true,
  source: "user",
};

beforeEach(() => {
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE } });
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "rulesList").mockResolvedValue([...ALL, MINE]);
  vi.spyOn(api, "auditRecent").mockResolvedValue([]);
  vi.spyOn(api, "agentsDiscovery").mockResolvedValue({ discovered: [], import_candidates: [] });
  vi.spyOn(api, "rulesProject").mockResolvedValue({ state: "absent", root: "/p", path: "/p/.tervin/policy.yaml", problem: null });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open() {
  const view = render(<SettingsSurface />);
  await view.findByTestId("settings-rules");
  return view;
}

function type(view: ReturnType<typeof render>, testId: string, value: string) {
  fireEvent.change(view.getByTestId(testId), { target: { value } });
}

describe("your rules", () => {
  it("the_table_lists_each_rule_with_its_pattern_effect_and_whose_it_is", async () => {
    const view = await open();
    const builtIn = view.getByTestId("settings-rule-b1");
    expect(builtIn.textContent).toContain("sudo (any use)");
    expect(builtIn.textContent).toContain("Ask every time");
    expect(view.getByTestId("settings-rule-b1-whose").textContent).toBe("Built in");
    // The delete rule is the classifier's, which a standing approval answers before.
    const classified = view.getByTestId("settings-rule-b3").textContent;
    expect(classified).toContain("Ask unless you approved it");
    expect(classified).not.toContain("Ask every time");
    const mine = view.getByTestId("settings-rule-u1");
    expect(mine.textContent).toContain("rm -rf*");
    expect(mine.textContent).toContain("Always deny");
    expect(view.getByTestId("settings-rule-u1-whose").textContent).toBe("Yours");
  });

  it("a_built_in_git_rule_is_listed_as_what_it_matches_and_a_persons_own_as_its_pattern", async () => {
    const pattern: api.PolicyRule["pattern"] = { match: "regex", pattern: "git\\s+reset" };
    vi.mocked(api.rulesList).mockResolvedValue([
      { ...CLEAN, id: "built_in.force_push", name: "Git push" },
      { ...CLEAN, id: "built_in.hard_reset", name: "Hard reset", pattern },
      { ...CLEAN, id: "built_in.git_clean", name: "Git clean" },
      { ...CLEAN, id: "built_in.publish", name: "Package publishing" },
      { ...MINE, id: "u2", name: "Mine", pattern },
    ]);
    const view = await open();
    // The host asks git's own reader beside the pattern, so the pattern alone would understate it.
    for (const id of ["force_push", "hard_reset", "git_clean"]) {
      expect(view.getByTestId(`settings-rule-built_in.${id}`).textContent).toContain(
        "and every spelling Tervin reads as the same git command",
      );
    }
    expect(view.getByTestId("settings-rule-built_in.hard_reset").textContent).toContain("/git\\s+reset/");
    for (const id of ["built_in.publish", "u2"]) {
      expect(view.getByTestId(`settings-rule-${id}`).textContent).not.toContain("every spelling");
    }
  });

  it("a_built_in_rule_that_asks_offers_a_switch_and_one_that_blocks_offers_nothing", async () => {
    const view = await open();
    const builtIn = view.getByTestId("settings-rule-b1");
    expect(within(builtIn).queryAllByRole("button")).toEqual([]);
    expect(within(builtIn).getAllByRole("switch")).toHaveLength(1);
    const blocks = view.getByTestId("settings-rule-b4");
    expect(within(blocks).queryAllByRole("button")).toEqual([]);
    expect(within(blocks).queryAllByRole("switch")).toEqual([]);
    const mine = view.getByTestId("settings-rule-u1");
    expect(within(mine).getAllByRole("button")).toHaveLength(1);
    expect(within(mine).queryAllByRole("switch")).toEqual([]);
  });

  it("switching_a_rule_off_warns_first_and_keeping_it_changes_nothing", async () => {
    const send = vi.spyOn(api, "rulesSwitch").mockResolvedValue(undefined);
    const view = await open();
    fireEvent.click(view.getByTestId("settings-rule-b1-switch"));
    const warning = await view.findByTestId("settings-rules-off");
    expect(warning.textContent).toContain(
      "Tervin will let these run without asking you: Privilege escalation.",
    );
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(within(warning).getByText("Keep asking"));
    await waitFor(() => expect(view.queryByTestId("settings-rules-off")).toBeNull());
    expect(send).not.toHaveBeenCalled();

    fireEvent.click(view.getByTestId("settings-rule-b1-switch"));
    await view.findByTestId("settings-rules-off");
    vi.mocked(api.rulesList).mockResolvedValue([{ ...BUILT_IN, enabled: false }]);
    await act(async () => {
      fireEvent.click(view.getByTestId("settings-rules-off-confirm"));
    });
    expect(send).toHaveBeenCalledWith(["b1"], false);
    await waitFor(() =>
      expect(view.getByTestId("settings-rule-b1").textContent).toContain("Switched off"),
    );
  });

  it("a_category_switches_every_rule_in_it_and_back_on_without_a_warning", async () => {
    const send = vi.spyOn(api, "rulesSwitch").mockResolvedValue(undefined);
    const view = await open();
    // Only a category with a rule to switch is drawn.
    expect(view.queryByTestId("settings-rules-category-network")).toBeNull();
    fireEvent.click(view.getByTestId("settings-rules-category-deleting_files"));
    await view.findByTestId("settings-rules-off");
    vi.mocked(api.rulesList).mockResolvedValue([{ ...CLEAN, enabled: false }, DELETE]);
    await act(async () => {
      fireEvent.click(view.getByTestId("settings-rules-off-confirm"));
    });
    expect(send).toHaveBeenLastCalledWith(["b2", "b3"], false);

    const some = view.getByTestId("settings-rules-category-deleting_files");
    expect(some.getAttribute("aria-checked")).toBe("false");
    expect(view.container.textContent).toContain("Some of these are switched off below.");
    await act(async () => {
      fireEvent.click(some);
    });
    expect(send).toHaveBeenLastCalledWith(["b2", "b3"], true);
    expect(view.queryByTestId("settings-rules-off")).toBeNull();
  });

  it("a_change_is_drawn_in_both_lists_of_rules", async () => {
    vi.spyOn(api, "rulesRemove").mockResolvedValue(true);
    const view = await open();
    // Two lists, each with a read of its own.
    await waitFor(() => expect(view.getAllByText("No recursive deletes")).toHaveLength(2));
    vi.mocked(api.rulesList).mockResolvedValue([BUILT_IN]);
    await act(async () => {
      fireEvent.click(view.getByTestId("settings-rule-u1-remove"));
    });
    await waitFor(() => expect(view.queryByText("No recursive deletes")).toBeNull());
  });

  it("a_rule_added_from_an_approval_is_drawn_in_settings_already_open", async () => {
    vi.mocked(api.rulesList).mockResolvedValue(ALL);
    const view = await open();
    expect(view.queryByTestId("settings-rule-u1")).toBeNull();
    vi.spyOn(api, "rulesAdd").mockResolvedValue(MINE);
    vi.spyOn(api, "rulesResolve").mockRejectedValue({ code: "ipc", message: "lost" });
    await act(async () => {
      const added = useWorkspace.getState().alwaysDeny({ id: "q", action: "rm -rf x" } as api.ApprovalRequest);
      vi.mocked(api.rulesList).mockResolvedValue([...ALL, MINE]);
      await added;
    });
    expect(await view.findByTestId("settings-rule-u1")).not.toBeNull();
  });

  it("add_rule_sends_a_deny_draft_with_no_id_and_no_source", async () => {
    const add = vi.spyOn(api, "rulesAdd").mockResolvedValue({ ...MINE, id: "u2" });
    const view = await open();
    type(view, "settings-rule-name", "No shred");
    fireEvent.click(within(view.getByTestId("settings-rule-kind")).getByText("Program"));
    type(view, "settings-rule-pattern", "shred");
    await act(async () => {
      fireEvent.click(view.getByTestId("settings-rule-add"));
    });

    expect(add).toHaveBeenCalledWith({
      name: "No shred",
      pattern: { match: "program", program: "shred" },
      effect: "deny",
      reason: null,
    });
    const sent = add.mock.calls[0]?.[0] as unknown as Record<string, unknown>;
    expect("id" in sent).toBe(false);
    expect("source" in sent).toBe(false);
  });

  it("the_form_says_it_only_denies_and_offers_no_effect_to_choose", async () => {
    const view = await open();
    const form = view.getByTestId("settings-rule-form");
    expect(form.textContent).toContain("Always deny.");
    expect(within(form).queryByText("Allow")).toBeNull();
    expect(within(form).queryByText("Ask every time")).toBeNull();
    expect(within(form).queryAllByRole("combobox")).toEqual([]);
  });

  it("a_refusal_shows_the_hosts_words", async () => {
    vi.spyOn(api, "rulesAdd").mockRejectedValue({
      code: "rule_regex",
      message:
        "The pattern is not a regular expression this engine can read: regex parse error: unclosed group",
    });
    const view = await open();
    type(view, "settings-rule-name", "Unclosed");
    fireEvent.click(within(view.getByTestId("settings-rule-kind")).getByText("Regex"));
    type(view, "settings-rule-pattern", "git (push");
    await act(async () => {
      fireEvent.click(view.getByTestId("settings-rule-add"));
    });

    const refusal = await view.findByTestId("settings-rule-refusal");
    expect(refusal.textContent).toContain("unclosed group");
    // What was typed stays, so the person can correct it.
    expect((view.getByTestId("settings-rule-pattern") as HTMLInputElement).value).toBe("git (push");
  });

  it("remove_asks_nothing_and_the_row_leaves_only_after_the_host_answers", async () => {
    let answer: (removed: boolean) => void = () => {};
    const remove = vi
      .spyOn(api, "rulesRemove")
      .mockReturnValue(new Promise<boolean>((resolve) => (answer = resolve)));
    const view = await open();

    fireEvent.click(view.getByTestId("settings-rule-u1-remove"));
    expect(remove).toHaveBeenCalledWith("u1");
    // No confirmation was asked for, and the row is still the engine's until it answers.
    expect(view.queryByRole("dialog")).toBeNull();
    expect(view.getByTestId("settings-rule-u1")).toBeTruthy();

    vi.mocked(api.rulesList).mockResolvedValue([BUILT_IN]);
    await act(async () => answer(true));
    await waitFor(() => expect(view.queryByTestId("settings-rule-u1")).toBeNull());
  });

  it("the_contract_is_said_beside_the_form", async () => {
    const view = await open();
    const said = view.getByTestId("settings-rules-contract").textContent ?? "";
    expect(said).toContain("Another Tervin that is already open reads the change when it next starts");
    expect(said).toContain("a request already waiting for you is still yours to answer");
  });
});

const PREVIEW: api.RulePreview = {
  decision: "ask",
  reason: "Runs with elevated privileges and can affect the whole system.",
  rule: "Privilege escalation",
  check: null,
  risk: { level: "high", categories: [], reasons: [], side_effects: [], matched_rule: null, enforceable: false },
  sentence: null,
  expansion: null,
};

describe("try a command", () => {
  it("trying_a_command_shows_ask_the_reason_and_the_rule_and_says_nothing_ran", async () => {
    const preview = vi.spyOn(api, "rulesPreview").mockResolvedValue(PREVIEW);
    const view = await open();
    type(view, "settings-rules-try-line", "sudo ls");
    fireEvent.click(view.getByTestId("settings-rules-try-go"));
    const answer = await view.findByTestId("settings-rules-try-answer");
    expect(preview).toHaveBeenCalledWith("sudo ls", null);
    expect(view.getByTestId("settings-rules-try-decision").textContent).toBe("Would ask you");
    expect(answer.textContent).toContain("Privilege escalation");
    expect(view.getByTestId("settings-rules-try").textContent).toContain("Nothing runs");
  });

  it("an_answer_is_never_drawn_under_another_line", async () => {
    let answer: (p: api.RulePreview) => void = () => {};
    vi.spyOn(api, "rulesPreview").mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const view = await open();
    type(view, "settings-rules-try-line", "sudo ls");
    fireEvent.click(view.getByTestId("settings-rules-try-go"));
    type(view, "settings-rules-try-line", "git status");
    await act(async () => answer(PREVIEW));
    expect(view.queryByTestId("settings-rules-try-answer")).toBeNull();
  });
});

describe("the project's policy file", () => {
  const ALLOWS: api.PolicyRule = {
    ...MINE,
    id: "project:policy.yaml#1@/p",
    effect: "allow",
    source: "project",
    within: "/p",
  };

  it("with_no_file_the_row_says_tervin_never_writes_it", async () => {
    const view = await open();
    const row = await view.findByTestId("settings-rules-project");
    expect(row.textContent).toContain("Tervin never writes it");
    expect(view.queryByTestId("settings-rules-project-approve")).toBeNull();
  });

  it("a_file_that_allows_shows_its_bytes_and_approves_that_digest_only", async () => {
    vi.spyOn(api, "rulesProject").mockResolvedValue({
      state: "read",
      root: "/p",
      path: "/p/.tervin/policy.yaml",
      text: "rules: [allow cargo test]",
      digest: "d1",
      rules: [ALLOWS],
      approved: false,
      problem: null,
    });
    const approve = vi.spyOn(api, "rulesProjectAnswer").mockResolvedValue({
      state: "read",
      root: "/p",
      path: "/p/.tervin/policy.yaml",
      text: "rules: [allow cargo test]",
      digest: "d1",
      rules: [ALLOWS],
      approved: true,
      problem: null,
    });
    const view = await open();
    expect((await view.findByTestId("settings-rules-project-text")).textContent).toBe("rules: [allow cargo test]");
    expect(view.getByTestId("settings-rules-project").textContent).toContain("1 rule that allow");
    fireEvent.click(view.getByTestId("settings-rules-project-approve"));
    await view.findByTestId("settings-rules-project-withdraw");
    expect(approve).toHaveBeenCalledWith("/p", "d1");
    expect(view.queryByTestId("settings-rules-project-text")).toBeNull();
  });

  it("an_approval_refused_as_stale_shows_the_file_as_it_is_now", async () => {
    const read = (digest: string, text: string): api.ProjectPolicy => ({
      state: "read",
      root: "/p",
      path: "/p/.tervin/policy.yaml",
      text,
      digest,
      rules: [ALLOWS],
      approved: false,
      problem: null,
    });
    vi.spyOn(api, "rulesProject")
      .mockResolvedValueOnce(read("d1", "old bytes"))
      .mockResolvedValue(read("d2", "new bytes"));
    vi.spyOn(api, "rulesProjectAnswer").mockRejectedValue({ code: "consent_stale", message: "changed" });
    const view = await open();
    expect((await view.findByTestId("settings-rules-project-text")).textContent).toBe("old bytes");
    fireEvent.click(view.getByTestId("settings-rules-project-approve"));
    await view.findByTestId("settings-rules-project-refusal");
    await waitFor(() => expect(view.getByTestId("settings-rules-project-text").textContent).toBe("new bytes"));
  });

  it("a_project_rule_is_listed_as_this_projects_and_offers_no_remove", async () => {
    vi.mocked(api.rulesList).mockResolvedValue([...ALL, { ...ALLOWS, effect: "deny" }]);
    const view = await open();
    const whose = await view.findByTestId("settings-rule-project:policy.yaml#1@/p-whose");
    expect(whose.textContent).toBe("Project p");
    expect(within(view.getByTestId("settings-rule-project:policy.yaml#1@/p")).queryAllByRole("button")).toEqual([]);
  });
});

describe("the audit log (spec 016 E9)", () => {
  const decided = (over: Partial<api.AuditRecord>): api.AuditRecord => ({
    id: "a1", ts: "2026-12-17T10:00:00Z", thread_id: "t1", actor: "user", action: "sudo ls",
    phase: "decided", decision: "approved", authority: "tervin", scope: "once", risk: null, detail: null,
    ...over,
  });

  it("the_window_reads_the_sentence_the_host_writes", () => {
    const root = [".", ".."].map((up) => resolve(process.cwd(), up)).find((dir) => {
      try { return readFileSync(resolve(dir, "crates/tervin-app/src/commands.rs")).length > 0; } catch { return false; }
    })!;
    const host = readFileSync(resolve(root, "crates/tervin-app/src/commands.rs"), "utf8");
    expect(host).toContain(`pub const TOUCH_ID_CONFIRMED: &str = "${api.TOUCH_ID_CONFIRMED}";`);
  });

  it("touch_id_is_named_only_where_the_decided_row_records_it", async () => {
    vi.mocked(api.auditRecent).mockResolvedValue([
      decided({ id: "confirmed", detail: api.TOUCH_ID_CONFIRMED }),
      decided({ id: "plain" }),
      // A denial whose reason happens to read the same: no fingerprint was asked for it.
      decided({ id: "denied", decision: "denied", scope: null, detail: api.TOUCH_ID_CONFIRMED }),
    ]);
    const view = await open();
    await waitFor(() => expect(view.getAllByText("sudo ls")).toHaveLength(3));
    const marks = view.getAllByTestId("audit-touch-id");
    expect(marks).toHaveLength(1);
    expect(marks[0]!.textContent).toBe("Touch ID");
  });

  it("the_answer_time_is_drawn_only_where_both_audit_rows_exist", async () => {
    vi.mocked(api.auditRecent).mockResolvedValue([
      decided({ id: "answered", ts: "2026-12-17T10:00:42Z", asked_at: "2026-12-17T10:00:30Z" }),
      // The host found no single request to pair it with.
      decided({ id: "unpaired", ts: "2026-12-17T10:00:40Z" }),
      // An answer the person did not give.
      decided({ id: "undelivered", decision: "undelivered", asked_at: "2026-12-17T10:00:30Z" }),
    ]);
    const view = await open();
    await waitFor(() => expect(view.getAllByText("sudo ls")).toHaveLength(3));
    const times = view.getAllByTestId("audit-answer-time");
    expect(times).toHaveLength(1);
    expect(times[0]!.textContent).toBe("answered in 12s");
  });
});
