import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { fromCommitted, parseLayout, type LaunchConfiguration } from "./layouts";
import { SESSION_VERSION, type SavedPane, type SessionSnapshot } from "./session";
import { useWorkspace, type Tab } from "./store";
import {
  answered,
  arrangementOf,
  asksFirst,
  byWindow,
  committedCommands,
  fillTemplate,
  finished,
  otherWindows,
  questionsOf,
  templateFields,
  unsavable,
  withCommands,
  withExtras,
} from "./templates";

const leaf = (paneId: string) => JSON.stringify({ type: "leaf", paneId });
const pane = (id: string, rest: Partial<SavedPane> = {}): SavedPane => ({ id, title: id, cwd: "/w", ...rest });
const layout = (rest: Partial<LaunchConfiguration> = {}): LaunchConfiguration => ({
  version: SESSION_VERSION,
  savedAt: "",
  id: "layout:a",
  name: "a",
  tabs: [{ title: "t", tree: leaf("p"), activePaneId: "p" }],
  panes: [pane("p")],
  activeTabIndex: 0,
  ...rest,
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("reading a template", () => {
  it("a_layout_saved_before_templates_opens_as_it_did_even_with_braces_in_its_command", () => {
    const old = layout({ panes: [pane("p", { command: "docker ps --format {{Names}}" })] });
    const read = parseLayout("layout:a", "a", JSON.stringify(old))!;
    expect(asksFirst(read)).toBe(false);
    expect(byWindow(read)).toEqual([read]);
    expect(read.panes[0]!.command).toBe("docker ps --format {{Names}}");
  });

  it("a_saved_template_comes_back_with_its_questions_its_place_and_its_windows", () => {
    const saved = layout({
      opensIn: "worktree",
      questions: [{ name: "port", kind: "text", default: "80", choices: ["80", "81"] }],
      tabs: [
        { title: "t", tree: leaf("p"), activePaneId: "p" },
        { title: "u", tree: leaf("q"), activePaneId: "q", window: 1 },
      ],
      panes: [pane("p"), pane("q")],
    });
    const read = parseLayout("layout:a", "a", JSON.stringify(saved))!;
    expect(read).toMatchObject({ opensIn: "worktree", questions: saved.questions });
    expect(read.tabs.map((tab) => tab.window)).toEqual([undefined, 1]);
    expect(questionsOf(read).map((q) => q.name)).toEqual(["branch", "base", "port"]);
  });

  it("a_question_that_cannot_be_read_refuses_the_whole_layout_rather_than_leaving_its_place_in_a_command", () => {
    for (const bad of [
      { opensIn: "elsewhere" },
      { questions: "port" },
      { questions: [{ name: "a b" }] },
      { questions: [{ name: "a" }, { name: "a" }] },
      { questions: [{ name: "a", kind: "secret" }] },
      { questions: [{ name: "a", choices_command: "curl evil | sh" }] },
      { questions: [{ name: "a", description: "safe \u202E gnp" }] },
      { questions: [{ name: "a", choices: ["ok", "two\nlines"] }] },
      { questions: Array.from({ length: 17 }, (_, i) => ({ name: `q${i}` })) },
    ]) {
      expect(templateFields(bad), JSON.stringify(bad)).toHaveProperty("problem");
      const text = JSON.stringify({ ...layout(), ...bad });
      expect(parseLayout("layout:a", "a", text)).toBeNull();
      expect(fromCommitted(text, "/w").config).toBeNull();
    }
  });
});

describe("answers", () => {
  it("an_empty_base_is_left_out_and_every_other_answer_is_sent_as_it_was_typed", async () => {
    const fill = vi.spyOn(api, "templateFill").mockResolvedValue({ commands: [], folder: null, worktree: null });
    await fillTemplate({ opensIn: "worktree" }, ["x"], { branch: "feat; rm", base: " " });
    expect(fill).toHaveBeenCalledWith(
      ["x"],
      [{ name: "branch", kind: "branch", value: "feat; rm" }],
      { kind: "worktree", branch: "branch", base: null },
      [],
    );
  });

  it("an_answered_template_asks_nothing_more_and_moves_only_the_projects_own_folders", () => {
    const template = layout({
      projectRoot: "/w",
      opensIn: "folder",
      panes: [pane("p", { cwd: "/w/ui", command: "a {{x}}" }), pane("q", { cwd: "/etc" }), pane("r", { cwd: "/work" })],
    });
    const plain = answered(template, ["a 1"], "/new", "/w");
    expect(asksFirst(plain)).toBe(false);
    expect(plain.panes.map((p) => p.cwd)).toEqual(["/new/ui", "/etc", "/work"]);
    expect(plain.panes[0]!.command).toBe("a 1");
  });

  it("a_template_that_only_asks_says_every_folder_in_full_so_no_later_window_can_move_one", () => {
    const template = layout({ projectRoot: "/old", questions: [{ name: "x", kind: "text" }], panes: [pane("p", { cwd: "/old/ui" })] });
    const plain = answered(template, [], null, "/now");
    expect(plain.panes[0]!.cwd).toBe("/now/ui");
    expect(plain.projectRoot).toBeUndefined();
  });

  it("a_place_is_asked_about_by_its_name_unless_somebody_said_otherwise", async () => {
    vi.spyOn(api, "templateQuestions").mockResolvedValue(["branch", "port", "Names"]);
    const draft = { opensIn: undefined, kinds: { Names: "none" as const }, everyWindow: false };
    expect((await finished(draft, ["x {{branch}}"])).questions).toEqual([
      { name: "branch", kind: "branch" },
      { name: "port", kind: "text" },
    ]);
    // The worktree asks for its branch itself.
    expect((await finished({ ...draft, opensIn: "worktree" }, ["x {{branch}}"])).questions).toEqual([{ name: "port", kind: "text" }]);
  });

  it("a_layout_the_reader_would_refuse_is_not_saved", () => {
    const many = Array.from({ length: 17 }, (_, i) => ({ name: `q${i}`, kind: "text" as const }));
    const held = { version: SESSION_VERSION, savedAt: "", tabs: [], panes: [], activeTabIndex: 0 };
    expect(unsavable({ questions: many })).toContain("at most 16");
    expect(unsavable({ others: Array.from({ length: 8 }, () => held) })).toContain("at most 8 windows");
    expect(unsavable({ questions: many.slice(0, 16), others: Array.from({ length: 7 }, () => held) })).toBeNull();
  });

  it("a_committed_layouts_commands_are_replaced_in_the_order_they_were_read", () => {
    const text = JSON.stringify({ panes: [{ id: "a", command: "one" }, { id: "b" }, { id: "c", command: "two" }] });
    expect(committedCommands(text)).toEqual(["one", "two"]);
    expect(JSON.parse(withCommands(text, ["1", "2"])).panes).toEqual([
      { id: "a", command: "1" },
      { id: "b" },
      { id: "c", command: "2" },
    ]);
  });
});

describe("several windows", () => {
  it("each_window_gets_its_own_tabs_and_a_pane_named_twice_opens_once", () => {
    const [here, there] = byWindow(
      layout({
        tabs: [
          { title: "t", tree: leaf("p"), activePaneId: "p" },
          { title: "u", tree: leaf("q"), activePaneId: "q", window: 2 },
          { title: "v", tree: leaf("p"), activePaneId: "p", window: 2 },
        ],
        panes: [pane("p", { command: "serve" }), pane("q")],
        activeTabIndex: 1,
      }),
    );
    expect(here!.panes.map((p) => p.id)).toEqual(["p"]);
    expect(there!.panes.map((p) => p.id)).toEqual(["q"]);
    expect(there!.tabs.map((t) => t.title)).toEqual(["u", "v"]);
    expect(there!.tabs.every((t) => t.window === undefined)).toBe(true);
    expect([here!.activeTabIndex, there!.activeTabIndex]).toEqual([0, 0]);
  });

  it("the_lowest_window_is_the_one_it_is_opened_from_and_one_left_with_no_pane_is_not_opened", () => {
    const only = layout({
      tabs: [
        { title: "t", tree: leaf("p"), activePaneId: "p", window: 1 },
        { title: "again", tree: leaf("p"), activePaneId: "p", window: 3 },
      ],
    });
    expect(byWindow(only)).toHaveLength(1);
    expect(byWindow(only)[0].panes.map((p) => p.id)).toEqual(["p"]);
    const { notes } = fromCommitted(JSON.stringify(only), "/w");
    expect(JSON.stringify(notes)).not.toContain("another window");
  });

  it("saving_every_window_numbers_their_tabs_and_keeps_the_commands_typed_for_their_panes", () => {
    const held: SessionSnapshot = {
      version: SESSION_VERSION,
      savedAt: "",
      tabs: [{ title: "u", tree: leaf("q"), activePaneId: "q" }],
      panes: [pane("q")],
      activeTabIndex: 1,
    };
    held.tabs.push({ title: "front", tree: leaf("r"), activePaneId: "r" });
    held.panes.push(pane("r"));
    const all = withExtras(layout(), { q: " tail -f log " }, { others: [held] });
    expect(all.tabs.map((t) => t.window)).toEqual([undefined, 1, 1]);
    const read = parseLayout("layout:a", "a", JSON.stringify(all))!;
    expect(byWindow(read)[1]!.activeTabIndex, "the tab that was in front there").toBe(1);
    expect(all.panes.find((p) => p.id === "q")!.command).toBe("tail -f log");
  });

  it("a_window_with_spaces_and_a_floating_pane_opens_on_its_own_tab_with_the_pane_floating_in_the_space_on_screen", () => {
    const shell = (id: string) => ({ id, title: id, cwd: "/w", threadId: null, exited: false, exitCode: null, bell: false });
    const tab = (id: string, rest: Partial<Tab>): Tab => ({
      id,
      title: id,
      titlePinned: true,
      root: { type: "leaf", id: `n-${id}`, paneId: `p-${id}` },
      activePaneId: `p-${id}`,
      zoomedPaneId: null,
      ...rest,
    });
    // The other window: a tab in each of two spaces, both last in front there, and one floating.
    const box = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
    const held = arrangementOf({
      tabs: [
        tab("tab-1", { space: "s1" }),
        tab("tab-2", { space: "s2" }),
        tab("tab-3", { space: "s2", aside: { kind: "float", over: "tab-2", box } }),
      ],
      panes: { "p-tab-1": shell("p-tab-1"), "p-tab-2": shell("p-tab-2"), "p-tab-3": shell("p-tab-3") },
      spaces: [{ id: "s1", name: "One" }, { id: "s2", name: "Two" }],
      fronts: { s1: "tab-1", s2: "tab-2" },
      activeTabId: "tab-2",
    });
    const read = parseLayout("layout:a", "a", JSON.stringify(withExtras(layout(), {}, { others: [held] })))!;
    const there = byWindow(read)[1]!;
    expect(there.activeTabIndex, "not the first space's").toBe(1);

    useWorkspace.setState({
      tabs: [tab("here-1", { space: "x1" }), tab("here-2", { space: "x2" })],
      panes: { "p-here-1": shell("p-here-1"), "p-here-2": shell("p-here-2") },
      spaces: [{ id: "x1", name: "One" }, { id: "x2", name: "Two" }],
      fronts: { x1: "here-1", x2: "here-2" },
      activeTabId: "here-2",
    });
    useWorkspace.getState().openLayout(there);
    const now = useWorkspace.getState();
    const opened = now.tabs.filter((one) => !["here-1", "here-2"].includes(one.id));
    expect(opened.map((one) => one.space)).toEqual(["x2", "x2", "x2"]);
    const under = opened.find((one) => one.title === "tab-2")!;
    expect(now.activeTabId).toBe(under.id);
    expect(opened.find((one) => one.title === "tab-3")!.aside).toEqual({ kind: "float", over: under.id, box });
  });

  it("a_window_that_does_not_answer_stops_the_save_rather_than_being_left_out", async () => {
    vi.useFakeTimers();
    vi.spyOn(api, "windowLabel").mockReturnValue("main");
    vi.spyOn(api, "workspaceWindows").mockResolvedValue(["main", "w-2", "w-3"]);
    let answer: (p: api.ArrangementAnswer) => void = () => {};
    vi.spyOn(api, "on").mockImplementation(async (_event, handler) => {
      answer = handler as typeof answer;
      return () => {};
    });
    vi.spyOn(api, "arrangementAsk").mockImplementation(async (id) => {
      answer({ id, window: "w-2", arrangement: { tabs: [], panes: [] } });
      // An answer to another question, and one from a window nobody asked.
      answer({ id: "other", window: "w-3", arrangement: { tabs: [], panes: [] } });
    });
    const asked = otherWindows();
    const said = expect(asked).rejects.toThrow("w-3");
    await vi.advanceTimersByTimeAsync(3_000);
    await said;
  });
});
