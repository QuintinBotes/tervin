/**
 * @vitest-environment jsdom
 *
 * A tab template (#982): nothing opens and nothing runs before the press, everything the press does
 * is on screen first, and each command goes through the step runner.
 *
 * The pane is stood in for, as in `commandfile.dom.test.tsx`. What the host makes of an answer is
 * `tab_templates.rs`'s, against real shells and a real repository. The runner and the store are real.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import type { LaunchConfiguration } from "../lib/layouts";
import { SESSION_VERSION } from "../lib/session";
import { DEFAULT_APPEARANCE, overlayOpen, useWorkspace } from "../lib/store";

const pane = vi.hoisted(() => ({
  atPrompt: true,
  observe: (_id: string) => ({ kind: "observed" }) as { kind: string; reason?: string },
  submit: vi.fn(async (_pane: string, _line: string) => {}),
}));
vi.mock("./TerminalPane", () => ({
  paneAtPrompt: () => pane.atPrompt,
  stepPaneAccess: { observe: (id: string) => pane.observe(id), submit: pane.submit, backendId: () => "backend" },
}));
const { TabTemplates } = await import("./TabTemplates");
const { openChosenTab, openWindowOpening } = await import("./templatestart");

const leaf = (paneId: string) => JSON.stringify({ type: "leaf", paneId });
const TEMPLATE: LaunchConfiguration = {
  version: SESSION_VERSION,
  savedAt: "",
  id: "layout:dev",
  name: "Dev",
  projectRoot: "/w",
  opensIn: "folder",
  questions: [{ name: "port", kind: "text", default: "80" }],
  tabs: [
    { title: "one", tree: leaf("a"), activePaneId: "a" },
    { title: "two", tree: leaf("b"), activePaneId: "b", window: 1 },
  ],
  panes: [
    { id: "a", title: "Server", cwd: "/w/api", command: "serve {{port}}" },
    { id: "b", title: "Log", cwd: "/w", command: "tail {{port}}" },
  ],
  activeTabIndex: 0,
};
const FILLED: api.TemplateFilled = {
  commands: ["serve '80'", "tail '80'"],
  folder: { root: "/new", answers: [] },
  worktree: null,
};

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  pane.atPrompt = true;
  pane.observe = () => ({ kind: "observed" });
  pane.submit.mockClear();
  useWorkspace.setState({
    tabTemplate: null,
    tabs: [],
    panes: {},
    activeTabId: null as never,
    notices: [],
    pendingApprovals: [],
    layouts: { configurations: [TEMPLATE], unreadable: [] },
    appearance: DEFAULT_APPEARANCE,
  });
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  vi.spyOn(api, "windowNew").mockResolvedValue(undefined);
  vi.spyOn(api, "templateFill").mockResolvedValue(FILLED);
  vi.spyOn(api, "templateWorktreeCut").mockResolvedValue({ root: "/real/w-feat", answers: [] });
  vi.spyOn(api, "gitBranches").mockResolvedValue([]);
  vi.spyOn(api, "rulesPending").mockResolvedValue([]);
  vi.spyOn(api, "rulesEvaluate").mockImplementation(
    async (command) => ({ decision: { decision: "allow" }, origin: 3, expanded: command }) as unknown as api.EvaluationResult,
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const notices = () => JSON.stringify(useWorkspace.getState().notices);
const opened = () => Object.values(useWorkspace.getState().panes);
const press = async (view: ReturnType<typeof render>) => {
  await act(async () => {
    fireEvent.click(view.getByTestId("template-go"));
    await new Promise((r) => setTimeout(r, 20));
  });
};

describe("a tab template", () => {
  it("opening_one_from_anywhere_asks_and_opens_nothing", () => {
    useWorkspace.getState().openLayout(TEMPLATE);
    const s = useWorkspace.getState();
    expect(s.tabTemplate).toBe(TEMPLATE);
    expect(s.tabs).toEqual([]);
    expect(api.windowNew).not.toHaveBeenCalled();
    expect(overlayOpen(s), "a Return meant for the form would reach the shell").toBe(true);
  });

  it("shows_every_command_of_every_window_with_the_answers_in_it_before_anything_opens", async () => {
    const view = render(<TabTemplates template={TEMPLATE} />);
    expect((view.getByTestId("template-value-port") as HTMLInputElement).value).toBe("80");
    await press(view);
    expect(view.getAllByTestId("template-command").map((c) => c.textContent)).toEqual(FILLED.commands);
    expect(view.getByTestId("tab-template").textContent).toContain("/new/api");
    expect(view.getByTestId("template-go").textContent).toBe("Open and run 2 commands");
    expect(opened()).toEqual([]);
    expect(api.windowNew).not.toHaveBeenCalled();
    expect(pane.submit).not.toHaveBeenCalled();
  });

  it("the_folders_that_were_read_stay_when_the_project_moves_and_a_press_does_not_carry_over", async () => {
    const env = (project_root: string) => ({ environment: { project_root } }) as never;
    useWorkspace.setState(env("/a"));
    const mine = { ...TEMPLATE, projectRoot: "/old", panes: TEMPLATE.panes.map((p) => ({ ...p, cwd: "/old/api" })) };
    vi.mocked(api.templateFill).mockResolvedValue({ ...FILLED, folder: null });
    const view = render(<TabTemplates template={mine} />);
    const review = view.getByTestId("template-go");
    await press(view);
    expect(review.isConnected).toBe(false);
    act(() => useWorkspace.setState(env("/b")));
    expect(view.getByTestId("tab-template").textContent).toContain("/a/api");
    expect(view.getByTestId("tab-template").textContent).not.toContain("/b/api");
    useWorkspace.setState({ environment: null });
  });

  it("the_press_runs_the_line_that_was_drawn_through_the_rules_and_hands_the_other_window_its_own", async () => {
    const view = render(<TabTemplates template={TEMPLATE} />);
    await press(view);
    await press(view);
    await waitFor(() => expect(pane.submit).toHaveBeenCalledTimes(1));
    expect(opened()).toMatchObject([{ cwd: "/new/api", fallbackCwd: "/new" }]);
    expect(opened()[0]!.pendingCommand).toBeUndefined();
    expect(pane.submit.mock.calls[0]!.slice(0, 2)).toEqual([opened()[0]!.id, "serve '80'\r"]);
    expect(api.rulesEvaluate).toHaveBeenCalled();
    const handed = JSON.parse(vi.mocked(api.windowNew).mock.calls[0]![0]!);
    expect(handed).toMatchObject({ start: true, root: "/new", layout: { panes: [{ id: "b", command: "tail '80'" }] } });
    expect(notices()).toBe("[]");
  });

  it("a_rule_that_refuses_a_command_stops_it_and_the_reason_is_said", async () => {
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: { decision: "deny", reason: "Denied by a rule." },
      origin: 3,
      expanded: "x",
    } as unknown as api.EvaluationResult);
    const view = render(<TabTemplates template={TEMPLATE} />);
    await press(view);
    await press(view);
    await waitFor(() => expect(notices()).toContain("Denied by a rule."));
    expect(pane.submit).not.toHaveBeenCalled();
  });

  it("an_answer_the_host_refuses_opens_nothing_and_keeps_what_was_typed", async () => {
    vi.mocked(api.templateFill).mockRejectedValue({ code: "template_answer", message: "`port` holds a quote." });
    const view = render(<TabTemplates template={TEMPLATE} />);
    fireEvent.change(view.getByTestId("template-value-port"), { target: { value: "8'0" } });
    await press(view);
    expect(view.getByTestId("template-problem").textContent).toContain("holds a quote");
    expect((view.getByTestId("template-value-port") as HTMLInputElement).value).toBe("8'0");
    expect(opened()).toEqual([]);
  });

  it("a_pane_on_another_machine_is_offered_its_command_and_not_run", async () => {
    const remote = {
      ...TEMPLATE,
      tabs: [TEMPLATE.tabs[0]!],
      panes: [{ ...TEMPLATE.panes[0]!, program: "ssh", args: ["box"], remote: true }],
    };
    vi.mocked(api.templateFill).mockResolvedValue({ ...FILLED, commands: ["serve '80'"] });
    const view = render(<TabTemplates template={remote} />);
    await press(view);
    await press(view);
    expect(opened()[0]!.pendingCommand).toBe("serve '80'");
    expect(pane.submit).not.toHaveBeenCalled();
  });

  it("a_worktree_is_named_before_it_is_made_and_made_only_by_the_press", async () => {
    const place = { repo: "/w", path: "/w-feat", branch: "feat", base: null, commit: "c0ffee" };
    vi.mocked(api.templateFill).mockResolvedValue({ commands: [], folder: null, worktree: place });
    useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, newTabOpens: "worktree" } });
    const terminal = vi.fn();
    expect(openChosenTab(terminal)).toBe(true);
    const view = render(<TabTemplates template={useWorkspace.getState().tabTemplate!} />);
    await press(view);
    expect(view.getByTestId("template-worktree").textContent).toContain("/w-feat");
    expect(api.templateWorktreeCut).not.toHaveBeenCalled();
    await press(view);
    expect(api.templateWorktreeCut).toHaveBeenCalledExactlyOnceWith(place, []);
    expect(opened()).toMatchObject([{ cwd: "/real/w-feat" }]);
    expect(terminal).not.toHaveBeenCalled();
  });

  it("a_worktree_that_could_not_be_made_leaves_the_panel_up_with_the_reason", async () => {
    vi.mocked(api.templateFill).mockResolvedValue({
      commands: [],
      folder: null,
      worktree: { repo: "/w", path: "/w-feat", branch: "feat", base: null, commit: "c0ffee" },
    });
    vi.mocked(api.templateWorktreeCut).mockRejectedValue({ code: "git", message: "git said no" });
    const view = render(<TabTemplates template={{ ...TEMPLATE, opensIn: "worktree", questions: undefined }} />);
    await press(view);
    await press(view);
    expect(view.getByTestId("template-problem").textContent).toContain("git said no");
    expect(opened()).toEqual([]);
    expect(api.windowNew).not.toHaveBeenCalled();
  });
});

describe("what is not started", () => {
  const one = (rest: object): LaunchConfiguration => ({
    ...TEMPLATE,
    tabs: [TEMPLATE.tabs[0]!],
    panes: [{ ...TEMPLATE.panes[0]!, ...rest }],
  });

  it("a_command_with_a_character_drawn_as_an_escape_is_counted_out_and_offered", async () => {
    vi.mocked(api.templateFill).mockResolvedValue({ ...FILLED, commands: ["serve \u2800 80"] });
    const view = render(<TabTemplates template={one({})} />);
    await press(view);
    expect(view.getByTestId("template-offered").textContent).toContain("Not run");
    expect(view.getByTestId("template-go").textContent).toBe("Open");
    await press(view);
    expect(opened()[0]!.pendingCommand).toBe("serve \u2800 80");
    expect(pane.submit).not.toHaveBeenCalled();
  });

  it("a_command_whose_shell_did_not_start_says_so_and_is_not_waited_for", async () => {
    pane.observe = () => ({ kind: "no-shell" });
    vi.mocked(api.templateFill).mockResolvedValue({ ...FILLED, commands: ["serve '80'"] });
    const view = render(<TabTemplates template={one({})} />);
    await press(view);
    await press(view);
    const id = opened()[0]!.id;
    act(() => {
      useWorkspace.getState().setPaneConnecting(id, true);
      useWorkspace.getState().setPaneConnecting(id, false);
    });
    await waitFor(() => expect(notices()).toContain("did not start"), { timeout: 3_000 });
    expect(pane.submit).not.toHaveBeenCalled();
  });

  it("a_panel_closed_while_the_worktree_was_being_made_opens_nothing_in_it", async () => {
    vi.mocked(api.templateFill).mockResolvedValue({
      commands: ["serve '80'"],
      folder: null,
      worktree: { repo: "/w", path: "/w-feat", branch: "feat", base: null, commit: "c0ffee" },
    });
    let made: (at: api.DirectoryAnswers) => void = () => {};
    vi.mocked(api.templateWorktreeCut).mockReturnValue(new Promise((done) => (made = done)));
    const view = render(<TabTemplates template={{ ...one({}), opensIn: "worktree" }} />);
    await press(view);
    await press(view);
    view.unmount();
    await act(async () => made({ root: "/w-feat", answers: [] }));
    expect(opened()).toEqual([]);
    expect(notices()).toContain("/w-feat was made and is still there");
  });
});

describe("what New tab opens", () => {
  it("is_a_terminal_until_a_person_chooses_otherwise", () => {
    expect(openChosenTab(vi.fn())).toBe(false);
  });

  it("a_layout_that_is_gone_gives_a_terminal_and_says_so", async () => {
    useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, newTabOpens: "layout:gone" } });
    const terminal = vi.fn();
    expect(openChosenTab(terminal)).toBe(true);
    await waitFor(() => expect(terminal).toHaveBeenCalledTimes(1));
    expect(notices()).toContain("gone");
  });
});

describe("a window opened for a layout", () => {
  beforeEach(() => {
    vi.spyOn(api, "windowLabel").mockReturnValue("main-2");
  });

  const plain: LaunchConfiguration = {
    ...TEMPLATE,
    opensIn: undefined,
    questions: undefined,
    tabs: [TEMPLATE.tabs[0]!],
    panes: [{ ...TEMPLATE.panes[0]!, command: "serve 80" }],
  };

  it("offers_the_commands_of_a_layout_nobody_reviewed_and_runs_none", async () => {
    vi.spyOn(api, "windowOpeningTake").mockResolvedValue(JSON.stringify({ layout: plain }));
    expect((await openWindowOpening()).opened).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    expect(opened()[0]!.pendingCommand).toBe("serve 80");
    expect(pane.submit).not.toHaveBeenCalled();
  });

  it("runs_the_commands_the_press_in_the_other_window_had_shown", async () => {
    vi.spyOn(api, "windowOpeningTake").mockResolvedValue(JSON.stringify({ layout: plain, start: true, root: "/new" }));
    await openWindowOpening();
    await waitFor(() => expect(pane.submit).toHaveBeenCalledTimes(1));
    expect(pane.submit.mock.calls[0]![1]).toBe("serve 80\r");
  });

  it("starts_where_it_was_told_when_it_was_given_only_a_folder", async () => {
    vi.spyOn(api, "windowOpeningTake").mockResolvedValue(JSON.stringify({ cwd: "/w/src" }));
    expect(await openWindowOpening()).toEqual({ opened: false, cwd: "/w/src" });
  });

  it("an_opening_that_could_not_be_read_is_said_and_not_taken_for_none", async () => {
    vi.spyOn(api, "windowOpeningTake").mockRejectedValue({ code: "x", message: "No answer." });
    expect((await openWindowOpening()).opened).toBe(false);
    expect(notices()).toContain("No answer.");
  });
});
