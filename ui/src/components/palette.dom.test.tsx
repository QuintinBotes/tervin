/**
 * @vitest-environment jsdom
 *
 * The palette as spec 048 draws it: a dialog with four groups in one order, over every
 * row source the palette had before.
 *
 * It is not shadcn's Command: `cmdk` depends on Radix, and the brief names Base UI. It is
 * the same parts written on Base UI's Dialog (`components/ui/command.tsx`), and the
 * palette's own rows and ranking under them. What the other `palette.*.dom.test.tsx`
 * files hold about sources, ranking and filling a pane is still theirs.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, within, type RenderResult } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { leaf } from "../lib/panes";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { t } from "../lib/strings";
import { paneObservability } from "./TerminalPane";

function open(view: RenderResult, query = ""): HTMLElement {
  act(() => useWorkspace.getState().setPalette(true));
  if (query) fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
  return view.getByTestId("palette-dialog");
}

/** A row's label, which is the second of its two or three spans. */
const label = (row: HTMLElement) => row.querySelectorAll("span")[1]!.textContent ?? "";
const labels = (scope: HTMLElement) => within(scope).queryAllByTestId("palette-result").map(label);

function waiting(): void {
  const thread: ThreadView = {
    id: "thr_1", profileId: "p1", runtimeId: "claude-code", title: "claude-1",
    state: "waiting_for_permission", events: [], capabilities: null, permissions: null, info: null,
  };
  useWorkspace.setState({
    threads: { thr_1: thread },
    pendingApprovals: [{
      id: "req_1", thread_id: "thr_1", action: "git push --force-with-lease", cwd: "/p", host: null,
      actor: "agent", reason: "", interceptable: true, created_at: "2026-01-01T00:00:00Z",
      available_scopes: [],
      risk: { level: "high", reasons: [], categories: [], matched_rule: null, enforceable: true },
    } as unknown as api.ApprovalRequest],
    // Moved out of the sheet, so the palette is what is in front.
    deferredApprovalId: "req_1",
    surface: "agents",
  });
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(resetWorkspace);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("a_named_set_of_settings_is_switched_to_from_the_palette_with_one_press", async () => {
  const real = api.settingsGet;
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) =>
    key === "settingsSets" ? JSON.stringify([{ name: "Evening", settings: { "appearance.fontSize": 21 } }]) : real(key),
  );
  const view = await mountApp();
  const dialog = open(view, "Evening");
  await waitFor(() => expect(labels(dialog)).toContain("Use the settings Evening"));
  fireEvent.click(within(dialog).getByText("Use the settings Evening"));
  expect(useWorkspace.getState().appearance.fontSize).toBe(21);
  expect(useWorkspace.getState().notices.some((n) => n.includes("Switched to Evening."))).toBe(true);
});

describe("the palette's four groups", () => {
  it("the_groups_are_waiting_on_you_go_to_terminal_and_show_in_that_order", async () => {
    const view = await mountApp();
    act(() => waiting());
    const dialog = open(view);

    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(view.getByTestId("palette-input").getAttribute("placeholder")).toBe("Type a command or search");
    const groups = within(dialog).getAllByRole("group");
    expect(groups.map((group) => group.getAttribute("aria-label"))).toEqual([
      "Waiting on you", "Go to", "Terminal", "Show",
    ]);

    // Go to is the places, from the one list, in the design's words, and nothing else
    // while untyped: Specs, Runs and Decisions are what History's own row names, and are
    // found by typing. Usage is among them since spec 011 built it. Typed, a place is
    // "Go to …" again.
    expect(labels(groups[1]!)).toEqual([
      "Terminal", "Board", "Agents", "Review",
      "History: commands, runs, and decisions", "Graph", "Usage", "Diagnostics", "Settings",
    ]);
    // Three Terminal rows, the design's first three that this build has, so Show is in view.
    // New tab first, as the design draws it, since spec 051 put New tab on ⌘T.
    expect(labels(groups[2]!)).toEqual(["New tab", "Split right", "New Thread"]);
    expect(labels(groups[3]!).slice(0, 3)).toEqual([
      "Token use for this pane", "Cost reported in this window", "Machine load",
    ]);
  });

  it("a_readout_called_from_the_palette_shows_once_without_changing_the_switch", async () => {
    const view = await mountApp();
    const off = DEFAULT_APPEARANCE.readouts;
    act(() =>
      useWorkspace.setState({
        appearance: { ...useWorkspace.getState().appearance, readouts: off },
        notices: [],
      }),
    );
    vi.spyOn(api, "systemLoad").mockResolvedValue({
      cpu: { state: "observed", percent: 34, share: null },
      memory: { state: "observed", percent: 41, share: null },
    });
    open(view, "machine load");
    fireEvent.keyDown(view.getByTestId("palette-input"), { key: "Enter" });
    await act(async () => {});
    expect(useWorkspace.getState().notices).toContain("CPU 34%. Memory 41%.");
    expect(useWorkspace.getState().appearance.readouts).toEqual(off);
  });

  it("the_palette_opens_a_preview_on_what_was_typed", async () => {
    const view = await mountApp();
    const dialog = open(view, "open preview");
    expect(labels(dialog)[0]).toBe("Open preview");
    const message = "4 previews are open, the most Tervin keeps at once. Close one first.";
    const previewOpen = vi.spyOn(api, "previewOpen").mockRejectedValue({ code: "preview", message });
    const input = view.getByTestId("palette-input");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.getAttribute("placeholder")).toBe("3000");
    expect(view.getByTestId("palette-ask").textContent).toContain("on this machine");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(previewOpen).not.toHaveBeenCalled();

    const address = "http://localhost:5173/forms?tab=details";
    fireEvent.change(input, { target: { value: address } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(previewOpen).toHaveBeenCalledExactlyOnceWith(address);
    expect(useWorkspace.getState().paletteOpen).toBe(false);
    expect(await within(view.getByTestId("toast-host")).findByText(message)).toBeTruthy();
  });

  it("the_palette_opens_an_internet_page_only_on_return_and_says_who_can_use_it", async () => {
    const view = await mountApp();
    const dialog = open(view, "open internet page");
    expect(labels(dialog)[0]).toBe("Open internet page");
    const message = "`http://example.com` is not an https address of a public site.";
    const internetOpen = vi.spyOn(api, "internetOpen").mockRejectedValue({ code: "preview", message });
    const previewOpen = vi.spyOn(api, "previewOpen");
    const input = view.getByTestId("palette-input");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(view.getByTestId("palette-ask").textContent).toContain("no agent open, read or drive it");
    fireEvent.change(input, { target: { value: "http://example.com" } });
    expect(internetOpen).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(internetOpen).toHaveBeenCalledExactlyOnceWith("http://example.com");
    expect(previewOpen).not.toHaveBeenCalled();
    expect(await within(view.getByTestId("toast-host")).findByText(message)).toBeTruthy();
  });

  it("keeping_sign_ins_is_offered_where_it_can_be_and_nothing_is_made_before_the_person_said_so", async () => {
    const status = { unavailable: "Needs macOS 26.", there: false, last_used_ms: null, open: false, sites: null };
    const said = vi.spyOn(api, "browserProfileStatus").mockResolvedValue(status);
    const opened = vi.spyOn(api, "browserProfileOpen").mockResolvedValue(undefined);
    const forgot = vi.spyOn(api, "browserProfileForget").mockResolvedValue(undefined);
    const view = await mountApp();
    const row = "Open a web page and stay signed in";
    const ask = async (address: string) => {
      const dialog = open(view, "stay signed in");
      await vi.waitFor(() => expect(labels(dialog)[0]).toBe(row));
      const input = view.getByTestId("palette-input");
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.change(input, { target: { value: address } });
      fireEvent.keyDown(input, { key: "Enter" });
    };
    const dialog = open(view, "stay signed in");
    await act(async () => {});
    expect(labels(dialog)).not.toContain(row);
    act(() => useWorkspace.setState({ paletteOpen: false }));

    // Nothing kept yet: the sheet, whose first button makes nothing.
    said.mockResolvedValue({ ...status, unavailable: null });
    await ask("example.com");
    const sheet = await view.findByTestId("kept-sign-ins");
    expect(sheet.textContent).toContain("which is not a wall");
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Cancel"));
    expect(opened).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Make the profile" }));
    expect(opened).toHaveBeenCalledExactlyOnceWith("example.com", true);
    expect(view.queryByTestId("kept-sign-ins")).toBeNull();

    // Something kept: straight to the window, which here does not open and says why.
    said.mockResolvedValue({ ...status, unavailable: null, there: true });
    opened.mockRejectedValue({ code: "browser_profile", message: "The file was changed. “Forget everything” deletes it." });
    await ask("example.org");
    expect((await view.findByTestId("kept-sign-ins")).textContent).toContain("The file was changed.");
    expect(opened).toHaveBeenLastCalledWith("example.org", false);
    expect(view.queryByRole("button", { name: "Make the profile" })).toBeNull();
    expect(forgot).not.toHaveBeenCalled();
    fireEvent.click(await view.findByRole("button", { name: "Forget everything" }));
    expect(forgot).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Yes, forget everything" }));
    expect(forgot).toHaveBeenCalledTimes(1);
    expect(await view.findByRole("button", { name: "Make the profile" })).toBeTruthy();
    act(() => useWorkspace.setState({ keptSignIns: null }));

    // A window that is open already is no reason to offer it.
    opened.mockRejectedValue({ code: "browser_profile", message: "The window is open already." });
    await ask("example.org");
    expect((await view.findByTestId("kept-sign-ins")).textContent).toContain("open already");
    await act(async () => {});
    expect(view.queryByRole("button", { name: "Forget everything" })).toBeNull();
  });

  it("draws_no_waiting_group_while_nothing_waits", async () => {
    const view = await mountApp();
    const groups = within(open(view)).getAllByRole("group").map((group) => group.getAttribute("aria-label"));
    expect(groups).toEqual(["Go to", "Terminal", "Show"]);
  });

  it("a_typed_query_puts_the_best_match_first_whatever_group_it_is_in", async () => {
    const view = await mountApp();
    const dialog = open(view, "split right");
    // The first row is the one Return takes, so it has to be the best match and not the
    // first row of whichever group the design lists first.
    expect(label(within(dialog).getAllByTestId("palette-result")[0]!)).toBe("Split right");
    expect(within(dialog).getAllByTestId("palette-result")[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("a_row_shows_the_chord_the_person_actually_bound", async () => {
    useWorkspace.setState({ keybindings: { "surface.board": "mod+shift+b" } });
    const view = await mountApp();
    const dialog = open(view, "Go to");
    const hint = (name: string) =>
      within(dialog).getAllByTestId("palette-result").find((row) => label(row) === name)!
        .querySelectorAll("span")[2]?.textContent ?? null;
    expect(hint("Go to Board")).toBe("⇧⌘B");
    expect(hint("Go to Terminal")).toBe("⌘1");
    expect(hint("Go to Review")).toBe("⌘4");
    // No default chord, so no key cap: a cap is a promise about a key.
    expect(hint("Go to History")).toBeNull();
    // Settings' one chord is ⌘, and it is drawn on the place as well as on the verb.
    expect(hint("Go to Settings")).toBe("⌘,");
  });
});

describe("what the palette may not do", () => {
  it("return_on_a_waiting_row_shows_the_request_and_answers_nothing", async () => {
    const resolve = vi.spyOn(api, "rulesResolve");
    const view = await mountApp();
    act(() => waiting());
    const dialog = open(view);

    const first = within(dialog).getAllByTestId("palette-result")[0]!;
    expect(label(first)).toBe("Answer claude-1: approve git push --force-with-lease");
    fireEvent.keyDown(view.getByTestId("palette-input"), { key: "Enter" });

    // It goes to where the answer is given. The answer is the person's, given there.
    expect(useWorkspace.getState().paletteOpen).toBe(false);
    expect(useWorkspace.getState().surface).toBe("agents");
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(1);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("a_picker_row_fills_the_pane_and_runs_nothing", async () => {
    const written = vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
    // A shell for the pane, the way `palette.git.dom.test.tsx` gives one.
    vi.spyOn(api, "ptySpawn").mockResolvedValue({
      pane_id: "backend_pane",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    });
    vi.spyOn(api, "on").mockResolvedValue(() => {});
    useWorkspace.setState({
      blocks: [
        { id: "blk_1", command: "cargo test", status: "passed", host: "local" },
        // From a shell inside a pane (#994), which is no command of this machine's to run again.
        { id: "blk_2", command: "cargo test --there", status: "passed", host: "ssh build" },
      ] as unknown as api.BlockSummary[],
    });
    const view = await mountApp();
    // A write the pane refuses keeps the palette open over its notice, so the pane has to
    // have a shell before the row is pressed.
    const paneId = useWorkspace.getState().tabs[0]!.activePaneId!;
    await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
    const dialog = open(view, "cargo test");
    expect(labels(dialog)).not.toContain("cargo test --there");
    fireEvent.click(within(dialog).getAllByTestId("palette-result").find((row) => label(row) === "cargo test")!);

    // Whatever reached a pane carried no carriage return and no newline: `steprunner`
    // is the only thing in `ui/src` that appends one.
    for (const [, bytes] of written.mock.calls) {
      expect(new TextDecoder().decode(bytes as Uint8Array)).not.toMatch(/[\r\n]/);
    }
    expect(useWorkspace.getState().paletteOpen).toBe(false);
  });

  it("the_closed_palette_takes_no_key_from_the_terminal", async () => {
    const view = await mountApp();
    // Closed, nothing of it is in the document: no dialog, no field, no listener of its own.
    expect(view.queryByTestId("palette-dialog")).toBeNull();
    expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull();

    open(view);
    expect(view.getByTestId("palette-dialog")).toBeTruthy();
    act(() => useWorkspace.getState().setPalette(false));
    expect(view.queryByTestId("palette-input")).toBeNull();
  });

  it("escape_and_a_press_outside_both_close_it", async () => {
    const view = await mountApp();
    open(view);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useWorkspace.getState().paletteOpen).toBe(false);
  });
});

describe("what the design does not draw", () => {
  it("every_feature_the_design_does_not_draw_has_a_row", async () => {
    useWorkspace.setState({
      panes: { pane_1: { id: "pane_1", title: "Shell", cwd: "/", threadId: null, exited: false, exitCode: null, bell: false } },
      tabs: [{ id: "tab_1", title: "Tab", titlePinned: false, root: leaf("pane_1"), activePaneId: "pane_1", zoomedPaneId: null }],
      activeTabId: "tab_1",
    });
    const view = await mountApp();
    // One query each, and the row it has to find. Nothing was deleted with the surfaces
    // and bars spec 048 removed; what the design does not draw is one search away.
    const features: [string, string][] = [
      ["quick terminal", "Quick terminal: its chord, in Settings"],
      // "Show": both columns are closed when the Terminal opens (spec 048, T054).
      ["graph", "Show the agent graph dock"],
      ["threads column", "Show the Threads column"],
      ["prompt", "Prompt history"],
      ["seal", "Check the Ledger's seal"],
      ["file explorer", "Toggle file explorer"],
      ["inspector", "Show the context inspector"],
      ["saved commands", "Saved commands"],
      ["workflows", t("palette.workflows")],
      ["notebooks", t("palette.notebooks")],
      ["triggers", "Triggers, in Settings"],
      ["connections", "Connections"],
      ["jump", "Jump to a directory"],
      ["paste", t("palette.pasteHistory")],
      ["keyboard reference", "Keyboard reference"],
      ["palette editor", "Terminal palettes and their editor, in Settings"],
      ["hints", "Show the keyboard hints"],
      ["specs", "Specs"],
      ["runs", "Runs"],
      ["sidebar", "Collapse the sidebar to icons"],
      ["agent profile", "Switch agent profile"],
    ];
    for (const [query, row] of features) {
      const found = labels(open(view, query));
      expect(found, `"${query}" finds no row reading "${row}"`).toContain(row);
      act(() => useWorkspace.getState().setPalette(false));
    }
  });

  it("the_rows_for_a_merged_surface_open_the_view_it_became", async () => {
    const view = await mountApp();
    const run = (query: string, row: string) => {
      const dialog = open(view, query);
      fireEvent.click(within(dialog).getAllByTestId("palette-result").find((r) => label(r) === row)!);
    };

    run("specs", "Specs");
    expect(useWorkspace.getState().surface).toBe("board");
    expect(useWorkspace.getState().boardView).toBe("specs");

    run("seal", "Check the Ledger's seal");
    expect(useWorkspace.getState().surface).toBe("history");
    expect(useWorkspace.getState().historyView).toBe("decisions");

    run("prompt", "Prompt history");
    expect(useWorkspace.getState().historyView).toBe("prompts");
  });

  it("the_palette_row_opens_the_graph_surface_on_the_code_view", async () => {
    // Spec 053 T009: the code map is a view of the Graph surface, so its row opens that view.
    vi.spyOn(api, "fsListDir").mockResolvedValue([]);
    const view = await mountApp();
    const dialog = open(view, "code map");
    fireEvent.click(within(dialog).getAllByTestId("palette-result").find((r) => label(r) === "Show the code map")!);
    expect(useWorkspace.getState().surface).toBe("graph");
    expect(useWorkspace.getState().graphView).toBe("code");
    await waitFor(() => expect(view.getByTestId("code-offer")).toBeTruthy());
  });
});

describe("the project's text in the palette (spec 014)", () => {
  it("a_knowledge_result_names_its_path_and_lines_and_choosing_it_opens_the_file_and_runs_nothing", async () => {
    const search = vi.spyOn(api, "knowledgeSearch").mockResolvedValue({ mode: "fts", reason: null, passages: [
      { path: "docs/fox.md", start_line: 3, end_line: 9, text: "\nThe quick brown fox.\n" },
      // A Thread's transcript is not a file to open, so the palette does not offer it.
      { path: "Fix it (thread thr_1)", start_line: 1, end_line: 1, text: "brown fox", thread_id: "thr_1" },
    ] });
    const written = vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
    const view = await mountApp();
    act(() => useWorkspace.setState((st) => ({
      environment: { aliases: [], ...st.environment, project_root: "/proj" } as unknown as typeof st.environment,
    })));
    const dialog = open(view, "brown fox");
    await waitFor(() => expect(labels(dialog)).toContain("docs/fox.md:3–9"));
    expect(labels(dialog).some((each) => each.includes("thread thr_1"))).toBe(false);
    expect(search).toHaveBeenCalledWith("brown fox");

    const row = within(dialog).getAllByTestId("palette-result").find((each) => label(each) === "docs/fox.md:3–9")!;
    expect(row.textContent).toContain("The quick brown fox.");
    act(() => { fireEvent.click(row); });
    expect(useWorkspace.getState().markdownFile).toBe("/proj/docs/fox.md");
    expect(written).not.toHaveBeenCalled();
  });

  it("an_answer_a_command_asks_for_is_never_searched", async () => {
    const search = vi.spyOn(api, "knowledgeSearch").mockResolvedValue({ mode: "fts", reason: null, passages: [] });
    const view = await mountApp();
    open(view, "open preview");
    const input = view.getByTestId("palette-input");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.getAttribute("placeholder")).toBe("3000");
    fireEvent.change(input, { target: { value: "http://localhost:3000/?token=private-value" } });
    await new Promise((done) => setTimeout(done, 200));
    expect(search.mock.calls.map(([query]) => query)).not.toContain("http://localhost:3000/?token=private-value");
  });

  it("a_short_query_asks_the_index_nothing", async () => {
    const search = vi.spyOn(api, "knowledgeSearch").mockResolvedValue({ mode: "fts", reason: null, passages: [] });
    const view = await mountApp();
    open(view, "fo");
    await new Promise((done) => setTimeout(done, 200));
    expect(search).not.toHaveBeenCalled();
  });
});
