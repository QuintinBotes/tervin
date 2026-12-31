/**
 * @vitest-environment jsdom
 *
 * An agent's conversation in a split beside a terminal (#1029), in the whole application.
 *
 * The host is a mock, and the Threads and their events are data: what an agent does with a message
 * is not tested here. What the host does with what this window tells it is `window_files.rs` and
 * `ctl.rs`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App, { requestCloseTabs, runAction } from "./App";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "./app.harness";
import { sendToWindow, submitToPane, writeToPane } from "./components/TerminalPane";
import { ThreadPanel } from "./components/ThreadPanel";
import * as api from "./lib/api";
import { joinBroadcast } from "./lib/broadcasttabs";
import { openThreadInSplit } from "./lib/filepane";
import { fromCommitted, parseLayout } from "./lib/layouts";
import { listPanes } from "./lib/panes";
import { buildSnapshot, parseSnapshot, SESSION_VERSION } from "./lib/session";
import { approvalSheetOpen, overlayOpen, paneWantsYou, useWorkspace, waitingItems } from "./lib/store";
import { t } from "./lib/strings";

const T = "thread-1";
const store = () => useWorkspace.getState();
const notices = () => store().notices.map((n) => (typeof n === "string" ? n : JSON.stringify(n))).join("\n");
const heard = new Map<string, Set<(payload: never) => void>>();
let saved: string | null;
let stored: string[];
let parcel: ArrayBuffer | null;
let info: Partial<api.ThreadInfo> | null;
let events: { id: string; payload: Record<string, unknown> }[];

const live = (over: Partial<api.ThreadInfo> = {}) => ({
  thread_id: T, profile_id: "p1", runtime_id: "claude-code", running: true, accepts_input: true, turn_active: false,
  capabilities: null, permissions: null, metadata: { hook_runs: [], modes: [], cwd: "/w" }, diagnostics: [], ...over,
}) as unknown as api.ThreadInfo;

const request = (over: Partial<api.ApprovalRequest> = {}) => ({
  id: "req-1", action: "rm -rf build", kind: "command", cwd: "/w", host: "local", thread_id: T, actor: "claude",
  risk: { level: "high", categories: [], reasons: [], side_effects: [], matched_rule: null, enforceable: true },
  reason: "Deletes files.", interceptable: true, created_at: "2026-12-28T00:00:00Z", available_scopes: [{ scope: "once" }],
  ...over,
}) as unknown as api.ApprovalRequest;

const said = (id: string, text: string) => ({
  id, summary: text, ts: "2026-12-28T00:00:00Z", agent: { runtime_id: "claude-code", display_name: "Claude Code" }, links: [],
  payload: { type: "agent.message", text, is_reasoning: false },
});

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
  useWorkspace.setState({ composerDrafts: {}, queuedPrompts: {}, stagedAttachments: [], paneAttachments: {}, handoffWindow: null, threadsLoaded: "pending", activeThreadId: null, heldThreadEvents: {} });
  heard.clear();
  saved = null;
  parcel = null;
  stored = [T];
  info = live();
  events = [said("e1", "I read the parser.")];
  let shells = 0;
  vi.spyOn(api, "environment").mockResolvedValue({
    project_root: "/w", home: "/home/me", notices: [], aliases: [], shell: "zsh",
  } as unknown as api.ShellEnvironment);
  vi.spyOn(api, "on").mockImplementation(async (event, handler) => {
    const on = heard.get(event) ?? new Set();
    heard.set(event, on);
    on.add(handler as (payload: never) => void);
    return () => void on.delete(handler as (payload: never) => void);
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: `backend_${++shells}`, shell: "zsh", integration_installed: true, integration_note: null,
  }));
  for (const quiet of ["ptyWrite", "ptyResize", "ptyClose", "windowFiles", "threadInterrupt", "threadStop"] as const) {
    vi.spyOn(api, quiet).mockResolvedValue(undefined as never);
  }
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "workspaceLoad").mockImplementation(async () => saved);
  vi.spyOn(api, "threadsRecent").mockImplementation(async () =>
    stored.map((id) => ({
      id, agent: { runtime_id: "claude-code", display_name: "Claude Code" }, task_title: "rename the parser",
      state: "executing", cwd: "/w", has_plan: false, launch: null, resume_id: null, lineage: null, role: null,
    })) as unknown as api.StoredThread[],
  );
  vi.spyOn(api, "threadsTakeBack").mockResolvedValue([]);
  vi.spyOn(api, "threadInfo").mockImplementation(async () => info as api.ThreadInfo);
  vi.spyOn(api, "threadEvents").mockImplementation(async (id) =>
    ({ events: stored.includes(id) ? events : [], before: null, omitted: 0, unreadable: 0 }) as unknown as api.ThreadPage,
  );
  vi.spyOn(api, "threadSend").mockResolvedValue([]);
  vi.spyOn(api, "threadStart").mockRejectedValue(new Error("nothing here starts an agent"));
});

afterEach(() => {
  cleanup();
  useWorkspace.setState({ recentlyClosed: [], broadcast: null, threads: {}, pendingApprovals: [] });
});

async function open() {
  const view = await mountApp();
  await waitFor(() => expect(Object.values(store().panes).some((pane) => pane.backendId)).toBe(true));
  await waitFor(() => expect(store().threadsLoaded).toBe("loaded"));
  return { view, terminal: store().tabs[0]!.activePaneId! };
}

const talks = () => Object.values(store().panes).filter((pane) => pane.content);
const front = () => store().tabs.find((tab) => tab.id === store().activeTabId)!;
const paneBox = (id: string) => document.querySelector<HTMLElement>(`[data-pane="${id}"]`)!;
const boxIn = (id: string) =>
  waitFor(() => within(paneBox(id) ?? document.createElement("div")).getByTestId<HTMLTextAreaElement>("thread-composer"));

async function split() {
  act(() => openThreadInSplit(T));
  const id = front().activePaneId!;
  const box = await boxIn(id);
  await waitFor(() => expect(paneBox(id).textContent).toContain("I read the parser."));
  await waitFor(() => expect(store().threads[T]?.info?.accepts_input).toBe(true));
  return { id, box };
}

const write = (box: HTMLTextAreaElement, value: string) => fireEvent.change(box, { target: { value } });

describe("opening one", () => {
  it("shows_the_thread_beside_the_terminal_with_the_keyboard_and_starts_and_selects_nothing", async () => {
    const { terminal } = await open();
    const { id, box } = await split();
    expect(listPanes(front().root!)).toEqual([terminal, id]);
    expect(store().panes[id]).toMatchObject({ content: { kind: "thread", threadId: T }, threadId: null, title: "rename the parser" });
    expect(document.activeElement).toBe(box);
    expect(store().activeThreadId).toBeNull();
    expect(api.ptySpawn).toHaveBeenCalledOnce();
    expect(api.threadStart).not.toHaveBeenCalled();
    // What only makes sense for the next agent is not in it.
    expect(within(paneBox(id)).queryByTestId("composer-route-terminal")).toBeNull();
  });

  it("is_offered_for_each_thread_in_the_palette", async () => {
    await open();
    act(() => store().setPalette(true));
    fireEvent.change(await screen.findByTestId("palette-input"), { target: { value: "open in a split, rename" } });
    const row = (await screen.findByText(t("palette.threadInSplit", { title: "rename the parser" }))).closest("[data-testid=palette-result]")!;
    fireEvent.mouseEnter(row);
    fireEvent.click(row);
    await waitFor(() => expect(talks()).toHaveLength(1));
  });

  it("draws_what_the_agent_says_as_it_comes", async () => {
    await open();
    const { id } = await split();
    act(() => store().appendThreadEvent({ ...said("e2", "Now the tests."), thread_id: T } as never));
    await waitFor(() => expect(paneBox(id).textContent).toContain("Now the tests."));
  });

  it("a_thread_that_is_not_here_is_said_and_its_pane_kept_and_no_row_made_for_it", async () => {
    await open();
    act(() => openThreadInSplit("gone"));
    const id = front().activePaneId!;
    await waitFor(() => expect(paneBox(id).textContent).toContain(t("threadPane.missing")));
    expect(store().threads["gone"]).toBeUndefined();
    expect(store().panes[id]).toBeDefined();
  });

  it("a_thread_that_could_not_be_read_says_why_and_is_read_again_on_a_press", async () => {
    await open();
    stored = [];
    vi.mocked(api.threadEvents).mockRejectedValueOnce(new Error("The database is busy."));
    act(() => openThreadInSplit("older"));
    const id = front().activePaneId!;
    fireEvent.click(await within(paneBox(id)).findByText(t("threadPane.again")));
    await waitFor(() => expect(paneBox(id).textContent).toContain(t("threadPane.missing")));
  });
});

describe("a history that could not be read", () => {
  it("is_said_beside_what_was_heard_live_and_read_again_on_a_press", async () => {
    await open();
    act(() => store().appendThreadEvent({ ...said("e2", "Heard live."), thread_id: T } as never));
    vi.mocked(api.threadEvents).mockRejectedValueOnce(new Error("The database is busy."));
    act(() => openThreadInSplit(T));
    const id = front().activePaneId!;
    const again = await within(paneBox(id)).findByText(t("threadPane.again"));
    await waitFor(() => expect(paneBox(id).textContent).toContain("Heard live."));
    fireEvent.click(again);
    await waitFor(() => expect(paneBox(id).textContent).toContain("I read the parser."));
    expect(within(paneBox(id)).queryByText(t("threadPane.again"))).toBeNull();
  });
});

describe("answering there", () => {
  it("an_approval_of_a_thread_this_window_has_no_row_of_leads_to_the_pane_that_draws_it", async () => {
    const { terminal } = await open();
    act(() => openThreadInSplit("gone"));
    const id = front().activePaneId!;
    act(() => store().setActivePane(terminal));
    act(() => useWorkspace.setState({ pendingApprovals: [request({ thread_id: "gone" })] }));
    expect(approvalSheetOpen(store())).toBe(false);
    act(() => store().showWaiting(waitingItems(store())[0]!));
    expect(front().activePaneId).toBe(id);
    expect(within(paneBox(id)).getByTestId("approval-card")).toBeTruthy();
    act(() => store().setSurface("agents"));
    act(() => store().setActivePane(terminal));
    fireEvent.click(await screen.findByText(t("agents.openPane")));
    expect(store().surface).toBe("terminal");
    expect(front().activePaneId).toBe(id);
  });

  it("a_message_goes_to_its_thread_whatever_is_selected", async () => {
    await open();
    const { box } = await split();
    act(() => store().upsertThread({ ...store().threads[T]!, id: "other", title: "another" }));
    act(() => store().setActiveThread("other"));
    write(box, "go on");
    pressKey(box, "Enter", { meta: true });
    await waitFor(() => expect(box.value).toBe(""));
    expect(vi.mocked(api.threadSend).mock.calls).toEqual([[T, "go on", []]]);
  });

  it("one_draft_in_two_places_is_sent_once_and_what_is_typed_meanwhile_is_kept", async () => {
    await open();
    const { box } = await split();
    act(() => store().setActiveThread(T));
    const panel = render(<ThreadPanel />);
    const other = within(panel.container).getByTestId<HTMLTextAreaElement>("thread-composer");
    let answer!: (notices: string[]) => void;
    vi.mocked(api.threadSend).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    write(box, "go on");
    expect(other.value).toBe("go on");
    // The composer under the terminals is about the selected Thread, so it has this draft as well.
    const under = [...document.querySelectorAll("textarea")].filter(
      (one) => one !== box && one !== other && one.value === "go on",
    );
    expect(under).toHaveLength(1);
    for (const one of [box, other, ...under, box]) pressKey(one, "Enter", { meta: true });
    expect(api.threadSend).toHaveBeenCalledOnce();
    write(other, "go on, and then the docs");
    await act(async () => answer([]));
    expect(box.value).toBe("go on, and then the docs");
    vi.mocked(api.threadSend).mockResolvedValue([]);
    pressKey(box, "Enter", { meta: true });
    await waitFor(() => expect(api.threadSend).toHaveBeenCalledTimes(2));
  });

  it("starts_no_new_thread_where_the_agent_takes_no_message", async () => {
    await open();
    info = null;
    act(() => openThreadInSplit(T));
    const id = front().activePaneId!;
    const box = await boxIn(id);
    await waitFor(() => expect(store().threads[T]?.info).toBeNull());
    write(box, "go on");
    pressKey(box, "Enter", { meta: true });
    expect(paneBox(id).textContent).toContain(t("threadPane.deaf"));
    expect(within(paneBox(id)).getByTestId<HTMLButtonElement>("thread-send").disabled).toBe(true);
    expect(box.value).toBe("go on");
    expect(api.threadStart).not.toHaveBeenCalled();
    expect(api.threadSend).not.toHaveBeenCalled();
  });

  it("an_approval_is_answered_on_a_card_in_the_pane_and_no_dialog_covers_it", async () => {
    await open();
    const { id, box } = await split();
    const resolve = vi.spyOn(api, "rulesResolve").mockResolvedValue({ result: "approved" } as never);
    act(() => useWorkspace.setState({ pendingApprovals: [request()] }));
    expect(approvalSheetOpen(store())).toBe(false);
    const card = within(paneBox(id)).getByTestId("approval-card");
    // Only a terminal refuses typing meanwhile.
    expect(paneBox(id).textContent).not.toContain(t("approvalCard.keysHeld"));
    expect(document.activeElement).toBe(box);
    fireEvent.click(within(card).getByTestId("approval-card-allow"));
    await waitFor(() => expect(resolve).toHaveBeenCalledOnce());
    // One that no pane shows is the dialog's, as before.
    act(() => useWorkspace.setState({ pendingApprovals: [request({ thread_id: "other" })] }));
    expect(approvalSheetOpen(store())).toBe(true);
  });

  it("a_question_the_agent_asked_is_answered_in_the_pane", async () => {
    await open();
    const { id } = await split();
    const answer = vi.spyOn(api, "questionResolve").mockResolvedValue({ decision: null, spec: null, reread_problem: null });
    vi.spyOn(api, "agentQuestion").mockResolvedValue({ text_sha256: "ab" });
    vi.spyOn(api, "threadQuestionEngaged").mockResolvedValue(undefined as never);
    const asked = { type: "question.asked", question_id: "q", header: "Branch", question: "Which?", options: ["main", "dev"], selection: "single" };
    await act(async () =>
      useWorkspace.setState((s) => ({
        threads: { ...s.threads, [T]: { ...s.threads[T]!, state: "awaiting_input", events: [...s.threads[T]!.events, { ...said("e9", ""), payload: asked } as never] } },
      })),
    );
    fireEvent.click(within(within(paneBox(id)).getByTestId("agents-asked")).getByText("dev"));
    expect(answer).toHaveBeenCalledWith({ source: "agent", questionRef: `${T}#q`, shownSha256: "ab", answer: "dev", labels: ["dev"] });
  });

  it("a_waiting_thread_marks_its_pane_and_the_waiting_slot_leads_there", async () => {
    const { terminal } = await open();
    const { id } = await split();
    act(() => store().setActivePane(terminal));
    act(() => store().setThreadState(T, "waiting_for_permission"));
    expect(paneWantsYou(store(), id)).toBe(true);
    expect(paneWantsYou(store(), terminal)).toBe(false);
    act(() => store().showWaiting(waitingItems(store())[0]!));
    expect(front().activePaneId).toBe(id);
  });

  it("the_stop_chord_stops_the_agent_in_front_and_not_the_one_selected_elsewhere", async () => {
    const { terminal } = await open();
    const { id } = await split();
    act(() => store().upsertThread({ ...store().threads[T]!, id: "other", title: "another" }));
    act(() => store().setActiveThread("other"));
    act(() => void runAction("agent.stop", id));
    expect(vi.mocked(api.threadInterrupt).mock.calls).toEqual([[T]]);
    act(() => void runAction("agent.stop", terminal));
    expect(vi.mocked(api.threadInterrupt).mock.lastCall).toEqual(["other"]);
  });
});

describe("two of them side by side", () => {
  const O = "thread-2";
  async function both() {
    await open();
    const { id, box } = await split();
    act(() => store().upsertThread({ ...store().threads[T]!, id: O, title: "review the docs", state: "executing" }));
    act(() => openThreadInSplit(O));
    const other = front().activePaneId!;
    return { id, box, other, otherBox: await boxIn(other) };
  }

  it("what_is_attached_in_one_goes_with_its_own_message_and_a_slow_send_takes_nothing_newer", async () => {
    const { id, box, other, otherBox } = await both();
    const first = { kind: "selection", text: "one" };
    act(() => store().stageAttachment(first, T));
    expect(paneBox(id).textContent).toContain(t("thread.attachments.clear"));
    expect(paneBox(other).textContent).not.toContain(t("thread.attachments.clear"));
    write(otherBox, "hello");
    pressKey(otherBox, "Enter", { meta: true });
    await waitFor(() => expect(api.threadSend).toHaveBeenCalledWith(O, "hello", []));
    let answer!: (notices: string[]) => void;
    vi.mocked(api.threadSend).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    write(box, "look");
    pressKey(box, "Enter", { meta: true });
    expect(vi.mocked(api.threadSend).mock.lastCall).toEqual([T, "look", [first]]);
    const later = { kind: "selection", text: "one" };
    act(() => store().stageAttachment(later, T));
    act(() => store().stageAttachment(later, O));
    await act(async () => answer([]));
    expect(store().paneAttachments).toEqual({ [T]: [later], [O]: [later] });
  });

  it("a_picture_pasted_in_one_is_its_own_whatever_is_selected", async () => {
    const { box } = await both();
    act(() => store().setActiveThread(O));
    act(() => useWorkspace.setState({ agents: { profiles: [], image_input: { "claude-code": { level: "supported" } } } as never }));
    Image.prototype.decode = async () => {};
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "a.png", { type: "image/png" });
    file.arrayBuffer = async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    fireEvent.paste(box, { clipboardData: { files: [file], items: [{ kind: "file", type: "image/png", getAsFile: () => file }], types: ["Files"], getData: () => "" } });
    await waitFor(() => expect(store().paneAttachments[T]).toHaveLength(1));
    expect(store().stagedAttachments).toEqual([]);
  });

  it("a_draft_addressed_to_the_other_is_not_sent_to_this_one_and_says_so", async () => {
    const { id, box } = await both();
    write(box, "@review-the-docs have a look");
    pressKey(box, "Enter", { meta: true });
    expect(api.threadSend).not.toHaveBeenCalled();
    expect(paneBox(id).textContent).toContain(t("threadPane.astray", { title: "review the docs" }));
    expect(within(paneBox(id)).getByTestId<HTMLButtonElement>("thread-send").disabled).toBe(true);
    // Its own name is no other Thread, and no file.
    write(box, "@rename-the-parser go on");
    pressKey(box, "Enter", { meta: true });
    await waitFor(() => expect(api.threadSend).toHaveBeenCalledWith(T, "@rename-the-parser go on", []));
  });

  it("one_handoff_window_is_drawn_and_not_one_for_each", async () => {
    await both();
    const handoff = { snapshot_id: "s", prompt: "packet", cut: [], bundle: { ask_of_next: "", omissions: [], refusals: [], left_out: [], cut: [], plan: [], files_touched: [], commands: [], tests: [], problems: [] } };
    act(() =>
      store().setHandoffWindow({
        handoff, from: { id: T, title: "x" }, text: "packet", ask: "", askOwn: false, leftOut: "",
        builtWith: { ask: "", leftOut: "" }, target: null, sending: false, problem: null,
      } as never),
    );
    await waitFor(() => expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1));
    act(() => store().setHandoffWindow(null));
  });
});

describe("as a pane", () => {
  it("is_no_terminal_to_anything_that_writes_and_is_left_out_of_a_broadcast_by_name", async () => {
    const { terminal } = await open();
    const { id } = await split();
    vi.mocked(api.ptyWrite).mockClear();
    expect(writeToPane(id, "ls")).not.toBe("written");
    expect(submitToPane(id, "ls")).toBe(false);
    act(() => store().toggleBroadcast());
    expect(store().broadcast).toBeNull();
    expect(notices()).toContain("1 pane showing a conversation was left out: “rename the parser”");
    act(() => joinBroadcast(useWorkspace, [terminal]));
    expect(store().broadcast).toBeNull();
    act(() => void runAction("terminal.clear", id));
    expect(notices()).toContain(t("threadPane.notTerminal"));
    act(() => void runAction("search.open", id));
    expect(notices()).toContain(t("threadPane.noFind"));
    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(vi.mocked(api.windowFiles).mock.lastCall![0]).toEqual([{ id, cwd: "/w", thread: T }]);
  });

  it("closes_with_no_question_and_stops_nothing", async () => {
    await open();
    const { id } = await split();
    write(await boxIn(id), "not sent");
    pressKey(document.activeElement!, "w", { meta: true });
    expect(store().pendingClose).toBeNull();
    expect(talks()).toEqual([]);
    expect(store().threads[T]).toBeDefined();
    expect(api.threadInterrupt).not.toHaveBeenCalled();
    expect(api.threadStop).not.toHaveBeenCalled();
    act(() => void runAction("tab.reopen", null));
    await waitFor(() => expect(talks()).toHaveLength(1));
    expect((await boxIn(talks()[0]!.id)).value).toBe("not sent");
  });

  it("a_question_about_its_tab_says_what_closing_it_does_not_do_and_no_more", async () => {
    const { terminal } = await open();
    await split();
    act(() =>
      useWorkspace.setState({ runningBlocks: { b: { blockId: "b", paneId: terminal, command: "make", startedAt: 1 } as never } }),
    );
    act(() => requestCloseTabs([front().id]));
    expect(screen.getByRole("dialog").textContent).toContain(t("app.tabClose.conversation", { n: 1 }));
    expect(screen.getByRole("dialog").textContent).not.toContain("goes on");
    expect(overlayOpen(store())).toBe(true);
  });

  it("floats_docks_zooms_duplicates_and_goes_to_a_tab_as_the_same_thread", async () => {
    await open();
    const { id } = await split();
    for (const action of ["pane.float", "pane.float", "pane.dock.right", "pane.dock.right", "pane.zoom", "pane.zoom", "pane.detach"]) {
      act(() => void runAction(action, id));
      expect(store().panes[id]?.content, action).toEqual({ kind: "thread", threadId: T });
      await boxIn(id);
    }
    act(() => void runAction("pane.duplicate", id));
    expect(talks()).toHaveLength(2);
    expect(api.ptySpawn).toHaveBeenCalledOnce();
  });

  it("a_held_prompt_is_sent_when_the_turn_ends_though_the_pane_is_out_of_sight", async () => {
    await open();
    const { id } = await split();
    info = live({ turn_active: true });
    act(() => store().queuePrompt(T, "and then the docs", []));
    act(() => void runAction("pane.detach", id));
    act(() => store().setActiveTab(store().tabs[0]!.id));
    info = live();
    await waitFor(() => expect(api.threadSend).toHaveBeenCalledWith(T, "and then the docs", []), { timeout: 4000 });
  });
});

describe("in another window", () => {
  const move = () => {
    vi.spyOn(api, "paneMoveWindows").mockResolvedValue([]);
    vi.spyOn(api, "paneMoveListening").mockResolvedValue(false);
    vi.spyOn(api, "paneMoveBegin").mockResolvedValue({ id: 7, window: "main-2" });
    vi.spyOn(api, "paneMoveSend").mockImplementation(async (_id, sent) => {
      parcel = sent.slice().buffer;
    });
    vi.spyOn(api, "paneMoveGiveUp").mockResolvedValue(undefined);
    vi.spyOn(api, "paneMoveEmptied").mockResolvedValue(undefined);
    vi.spyOn(api, "paneMoveParcel").mockImplementation(async () => parcel!);
    vi.spyOn(api, "paneMoveTake").mockResolvedValue([]);
  };
  const otherWindow = async (drafts: Record<string, string> = {}) => {
    cleanup();
    heard.clear();
    resetWorkspace();
    useWorkspace.setState({ composerDrafts: drafts, threads: {}, threadsLoaded: "pending" });
    vi.mocked(api.paneMoveListening).mockClear().mockResolvedValue(true);
    render(<App />);
    await waitFor(() => expect(api.paneMoveListening).toHaveBeenCalled());
  };
  const arrive = () => act(() => heard.get("pane-move://arriving")?.forEach((on) => on(7 as never)));

  it("it_goes_with_its_draft_and_this_one_lets_go_of_both", async () => {
    move();
    await open();
    const { id, box } = await split();
    write(box, "not sent");
    await act(() => sendToWindow([{ paneId: id }], "main-2"));
    expect(store().panes[id]).toBeUndefined();
    expect(store().composerDrafts[T]).toBe("");
    await otherWindow();
    arrive();
    expect((await boxIn(id)).value).toBe("not sent");
    expect(api.threadStop).not.toHaveBeenCalled();
  });

  it("a_window_with_a_message_of_its_own_does_not_take_it", async () => {
    move();
    await open();
    const { id, box } = await split();
    write(box, "not sent");
    await act(() => sendToWindow([{ paneId: id }], "main-2"));
    await otherWindow({ [T]: "its own" });
    arrive();
    await waitFor(() => expect(api.paneMoveGiveUp).toHaveBeenCalledWith(7, t("windowMove.typedThere")));
    expect(store().composerDrafts[T]).toBe("its own");
    expect(talks()).toEqual([]);
  });

  const alone = async () => {
    move();
    const { terminal } = await open();
    const { id, box } = await split();
    act(() => store().removePane(terminal));
    write(box, "not sent");
    return { id };
  };

  it("the_last_pane_takes_its_draft_and_the_empty_window_closes", async () => {
    const { id } = await alone();
    // Selected as well, which is a box of this window's only while it has one to show.
    act(() => store().setActiveThread(T));
    await act(() => sendToWindow([{ paneId: id }], "main-2"));
    expect(store().tabs).toEqual([]);
    expect(api.paneMoveEmptied).toHaveBeenCalledOnce();
  });

  it("a_window_left_with_a_message_typed_since_stays_open_and_says_so", async () => {
    const { id } = await alone();
    vi.mocked(api.paneMoveSend).mockImplementation(async () => store().setComposerDraft(T, "not sent, and more"));
    await act(() => sendToWindow([{ paneId: id }], "main-2"));
    expect(store().tabs).toEqual([]);
    expect(api.paneMoveEmptied).not.toHaveBeenCalled();
    expect(store().composerDrafts[T]).toBe("not sent, and more");
    expect(notices()).toContain(t("windowMove.unsentKept"));
  });

  it("stays_while_something_is_attached_in_it", async () => {
    move();
    await open();
    const { id } = await split();
    act(() => store().stageAttachment({ kind: "selection", text: "x" }, T));
    await act(() => sendToWindow([{ paneId: id }], "main-2"));
    expect(api.paneMoveBegin).not.toHaveBeenCalled();
    expect(notices()).toContain(t("windowMove.attached"));
  });

  it("stays_while_this_window_holds_a_message_for_it", async () => {
    move();
    await open();
    info = live({ turn_active: true });
    const { id } = await split();
    act(() => store().queuePrompt(T, "later", []));
    await act(() => sendToWindow([{ paneId: id }], "main-2"));
    expect(api.paneMoveBegin).not.toHaveBeenCalled();
    expect(notices()).toContain(t("windowMove.sending"));
    expect(store().panes[id]).toBeDefined();
  });
});

describe("over a restart", () => {
  it("is_kept_by_its_id_and_never_by_what_was_said_or_typed", async () => {
    const { view } = await open();
    const { box } = await split();
    write(box, "SECRET-DRAFT");
    const snapshot = JSON.stringify(buildSnapshot(store(), "2026-12-28T00:00:00Z"));
    expect(snapshot).not.toContain("SECRET-DRAFT");
    expect(snapshot).not.toContain("I read the parser.");
    expect(JSON.parse(snapshot).version).toBe(SESSION_VERSION);

    view.unmount();
    resetWorkspace();
    useWorkspace.setState({ threads: {}, threadsLoaded: "pending", composerDrafts: {} });
    saved = snapshot;
    await mountApp();
    await waitFor(() => expect(talks()).toHaveLength(1));
    const [pane] = talks();
    expect(pane).toMatchObject({ content: { kind: "thread", threadId: T }, title: "rename the parser", threadId: null });
    await waitFor(() => expect(paneBox(pane!.id).textContent).toContain("I read the parser."));
    // The row is the one the list read, with what the list knows of it.
    expect(store().threads[T]?.storedOnly).toBe(true);
  });

  const layout = (content: unknown) =>
    JSON.stringify({
      version: SESSION_VERSION, savedAt: "", activeTabIndex: 0, projectRoot: "/old",
      tabs: [{ title: "t", tree: JSON.stringify({ type: "leaf", paneId: "p" }), activePaneId: "p" }],
      panes: [{ id: "p", title: "Shell", cwd: "/old", content }],
    });

  it("an_entry_without_an_id_is_a_terminal_and_a_layout_of_tervins_keeps_one_with", () => {
    for (const content of [{ kind: "thread" }, { kind: "thread", threadId: "" }, { kind: "thread", threadId: 7 }]) {
      expect(parseSnapshot(layout(content))!.panes[0]!.content).toBeUndefined();
    }
    expect(parseLayout("l", "l", layout({ kind: "thread", threadId: T }))!.panes[0]!.content).toEqual({ kind: "thread", threadId: T });
  });

  it("a_layout_that_came_with_a_clone_opens_nobodys_thread", () => {
    const committed = { version: SESSION_VERSION, tabs: [{ title: "t", tree: JSON.stringify({ type: "leaf", paneId: "p" }), activePaneId: "p" }], panes: [{ id: "p", title: "Shell", cwd: "/w", content: { kind: "thread", threadId: T } }] };
    const review = fromCommitted(JSON.stringify(committed), "/w");
    expect(JSON.stringify(review.config)).not.toContain(T);
    expect(JSON.stringify(review.panes)).toContain("content");
  });
});
