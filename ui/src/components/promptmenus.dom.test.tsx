/**
 * @vitest-environment jsdom
 *
 * The slash menu and the kinds behind `@` in both composers, and a Thread's task list and
 * Markdown (#987). What crosses the boundary, `thread_send` and `thread_export`, is the claim;
 * no agent is behind it here.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import * as clipboard from "../lib/clipboard";
import { watchStarts } from "../lib/attach";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { Composer } from "../surfaces/terminal/Composer";
import { ThreadPanel } from "./ThreadPanel";

const { chooseDestination } = vi.hoisted(() => ({ chooseDestination: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: chooseDestination }));

function thread(id: string, commands: string[], extra: Record<string, unknown> = {}, info: Record<string, unknown> = {}) {
  return {
    id,
    profileId: "p",
    runtimeId: "codex",
    title: id,
    state: "awaiting_input",
    events: [],
    capabilities: null,
    permissions: { mode: "auto", tervin_can_intercept: true, explanation: "gated", denials: [] },
    paneId: null,
    info: {
      thread_id: id,
      profile_id: "p",
      runtime_id: "codex",
      running: true,
      accepts_input: true,
      turn_active: false,
      capabilities: null,
      metadata: { hook_runs: [], modes: [], tervin_hook_events: [], skills: [], slash_commands: commands, cwd: "/p" },
      permissions: null,
      diagnostics: [],
      ...info,
    },
    ...extra,
  } as unknown as ThreadView;
}

function hold(...threads: ThreadView[]) {
  useWorkspace.setState({
    threads: Object.fromEntries(threads.map((t) => [t.id, t])),
    activeThreadId: threads[0]!.id,
  });
  vi.spyOn(api, "threadInfo").mockImplementation((id) =>
    Promise.resolve(threads.find((t) => t.id === id)?.info ?? null),
  );
}

const COMPOSERS = [
  ["the terminal's composer", () => render(<Composer />)],
  ["the Thread panel", () => render(<ThreadPanel />)],
] as const;

const box = () => {
  const boxes = document.querySelectorAll<HTMLTextAreaElement>("textarea");
  return boxes[boxes.length - 1]!;
};
const type = (text: string) =>
  act(async () => void fireEvent.change(box(), { target: { value: text, selectionStart: text.length, selectionEnd: text.length } }));
const press = (key: string, extra = {}) => act(async () => void fireEvent.keyDown(box(), { key, ...extra }));
const options = () => [...document.querySelectorAll('[role="option"]')].map((row) => row.textContent);

let send: ReturnType<typeof vi.spyOn>;

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  chooseDestination.mockReset();
  // Every command below is one this window saw start, but where a test says otherwise.
  vi.spyOn(api, "on").mockImplementationOnce((_event, handler) => {
    handler({ id: "b1", pane_id: "thread:t" } as never);
    return Promise.resolve(() => {});
  });
  watchStarts();
  vi.spyOn(api, "pathComplete").mockResolvedValue([]);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "threadsRecent").mockResolvedValue([]);
  vi.spyOn(api, "gitGraph").mockResolvedValue({ tips: [], rows: [], capped: false });
  vi.spyOn(api, "workflows").mockResolvedValue({ workflows: [] } as unknown as api.WorkflowList);
  send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    composerDrafts: {},
    queuedPrompts: {},
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
    environment: null,
  });
});

describe.each(COMPOSERS)("in %s", (_name, mount) => {
  it("a_slash_lists_what_this_agent_reported_and_choosing_one_fills_the_box_and_sends_nothing", async () => {
    hold(thread("thr_a", ["compact", "review", "re\u202eview"]), thread("thr_b", ["not-this-one"]));
    mount();
    await type("/");
    expect(options()).toEqual(["/compact", "/review"]);
    expect(screen.getByTestId("slash-menu").textContent).toContain("1 not listed");
    await press("ArrowDown");
    await press("Enter");
    expect(box().value).toBe("/review ");
    expect(screen.queryByTestId("slash-menu")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("a_slash_offers_nothing_where_the_agent_reported_nothing_or_no_longer_takes_a_prompt", async () => {
    hold(thread("thr_a", []));
    mount();
    await type("/");
    expect(screen.queryByTestId("slash-menu")).toBeNull();
    cleanup();
    hold(thread("thr_a", ["compact"], {}, { running: false, accepts_input: false }));
    mount();
    await type("/");
    expect(screen.queryByTestId("slash-menu")).toBeNull();
  });

  it("a_picked_command_is_shown_with_its_size_and_the_text_shown_is_the_text_sent", async () => {
    vi.spyOn(api, "blocksQuery").mockResolvedValue([
      { id: "b1", pane_id: "p1", command: "cargo test", exit_code: 1, status: "failed" } as unknown as api.BlockSummary,
    ]);
    vi.spyOn(api, "blockOutput").mockResolvedValue("one \u202efailed\n");
    hold(thread("thr_a", []));
    mount();
    await type("why @cargo");
    await waitFor(() => expect(screen.getAllByTestId("at-source")).toHaveLength(1));
    await press("Enter");
    const staged = await screen.findByTestId("staged-text");
    expect(box().value).toBe("why ");
    expect(send).not.toHaveBeenCalled();
    const shown = staged.querySelector("pre")!.textContent!;
    expect(shown).toContain("one <U+202E>failed");
    expect(staged.querySelector("summary")!.textContent).toMatch(/cargo test · \d+ B/);

    await press("Enter", { metaKey: true });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const [to, , attachments] = send.mock.calls[0] as Parameters<typeof api.threadSend>;
    expect(to).toBe("thr_a");
    expect(attachments).toEqual([expect.objectContaining({ kind: "text", text: shown })]);
  });

  it("rows_that_arrive_late_leave_the_highlight_on_the_row_it_was_on", async () => {
    let arrive: (rows: api.BlockSummary[]) => void = () => {};
    vi.spyOn(api, "blocksQuery").mockReturnValue(new Promise((done) => (arrive = done)));
    vi.spyOn(api, "threadsRecent").mockResolvedValue([
      { id: "old", task_title: "build it", agent: { display_name: "Codex" } } as api.StoredThread,
    ]);
    vi.spyOn(api, "threadExport").mockResolvedValue({ markdown: "# C\n\n---\n\nwords\n", path: null, bytes: 1 });
    hold(thread("thr_a", []));
    mount();
    await type("say @build");
    await waitFor(() => expect(options()).toHaveLength(1));
    await waitFor(() => expect(api.blocksQuery).toHaveBeenCalled());
    await act(async () =>
      arrive([{ id: "b1", pane_id: "p1", command: "build", exit_code: 0, status: "succeeded" } as unknown as api.BlockSummary]),
    );
    await waitFor(() => expect(options()).toHaveLength(2));
    await press("Enter");
    expect((await screen.findByTestId("staged-text")).textContent).toContain("build it");
  });

  it("return_presses_this_boxs_row_and_not_one_of_another_list", async () => {
    const elsewhere = document.createElement("button");
    elsewhere.setAttribute("role", "option");
    const pressed = vi.fn();
    elsewhere.addEventListener("mousedown", pressed);
    document.body.prepend(elsewhere);
    hold(thread("thr_a", ["compact"]));
    mount();
    await type("/");
    await press("Enter");
    elsewhere.remove();
    expect(pressed).not.toHaveBeenCalled();
    expect(box().value).toBe("/compact ");
  });

  it("text_after_the_word_is_kept_when_the_caret_moved_while_the_pick_was_read", async () => {
    let arrive: (output: string) => void = () => {};
    vi.spyOn(api, "blocksQuery").mockResolvedValue([
      { id: "b1", pane_id: "p1", command: "build", exit_code: 0, status: "succeeded" } as unknown as api.BlockSummary,
    ]);
    vi.spyOn(api, "blockOutput").mockReturnValue(new Promise((done) => (arrive = done)));
    hold(thread("thr_a", []));
    mount();
    const draft = "Explain @build without changes";
    const field = box();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(field, draft);
      field.setSelectionRange(14, 14);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await waitFor(() => expect(options()).toHaveLength(1));
    await press("Enter");
    field.setSelectionRange(draft.length, draft.length);
    await act(async () => arrive("out"));
    await waitFor(() => expect(box().value).toBe("Explain  without changes"));
  });

  it("a_slash_asks_again_what_the_agent_offers_now", async () => {
    hold(thread("thr_a", ["review"]));
    mount();
    await act(async () => {});
    const withdrawn = thread("thr_a", []);
    vi.spyOn(api, "threadInfo").mockResolvedValue(withdrawn.info);
    await type("/");
    await waitFor(() => expect(screen.queryByTestId("slash-menu")).toBeNull());
  });

  it("a_command_from_before_this_window_is_not_offered_and_the_menu_says_where_it_is", async () => {
    vi.spyOn(api, "blocksQuery").mockResolvedValue([
      { id: "stored", pane_id: "p1", command: "cargo test", exit_code: 0, status: "succeeded" } as unknown as api.BlockSummary,
    ]);
    hold(thread("thr_a", []));
    mount();
    await type("@cargo");
    expect((await screen.findByTestId("at-older")).textContent).toContain("are in History");
    expect(options()).toEqual([]);
  });

  it("a_covered_value_in_a_command_is_not_drawn_in_the_list", async () => {
    useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, hideSecrets: true } });
    vi.spyOn(api, "blocksQuery").mockResolvedValue([
      { id: "b1", pane_id: "thread:t", command: "export API_TOKEN=notarealvalue", exit_code: 0, status: "succeeded" } as unknown as api.BlockSummary,
    ]);
    hold(thread("thr_a", []));
    mount();
    await type("@export");
    const row = await screen.findByTestId("at-source");
    expect(row.outerHTML).not.toContain("notarealvalue");
    expect(row.textContent).toContain("export API_TOKEN=[covered]");
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE });
  });

  it("a_kind_that_could_not_be_read_is_named_and_not_drawn_as_none", async () => {
    vi.spyOn(api, "gitGraph").mockRejectedValue(new Error("not a repository"));
    hold(thread("thr_a", []));
    mount();
    await type("@");
    expect((await screen.findByTestId("at-unread")).textContent).toContain("Could not read commits: not a repository");
  });
});

describe("under a Thread's header", () => {
  const list = {
    id: "e1",
    thread_id: "thr_a",
    ts: "2026-12-27T14:02:00Z",
    summary: "",
    payload: { type: "plan.proposed", steps: [{ description: "Read \u202eit", status: "completed" }, { description: "Fix", status: "pending" }] },
  };

  it("the_task_list_is_a_count_in_words_and_says_when_the_agent_stopped_updating_it", () => {
    hold(thread("thr_a", [], { events: [list], state: "executing" }, { turn_active: true }));
    render(<ThreadPanel />);
    const drawn = screen.getByTestId("agent-tasks");
    expect(drawn.textContent).toContain("1 done, 1 to do.");
    expect(drawn.textContent).not.toMatch(/\d+\s*(\/|of|%)\s*\d*/);
    expect(drawn.textContent).not.toContain("\u202e");
    expect(drawn.querySelector('progress, [role="progressbar"], [role="meter"]')).toBeNull();
    expect(drawn.textContent).not.toContain("not updating");
    act(() => hold(thread("thr_a", [], { events: [list] })));
    expect(screen.getByTestId("agent-tasks").textContent).toContain("so it is not updating this list");
  });

  it("a_runtime_that_reported_no_list_draws_none", () => {
    hold(thread("thr_a", []));
    render(<ThreadPanel />);
    expect(screen.queryByTestId("agent-tasks")).toBeNull();
  });

  it("copy_and_save_use_the_hosts_text_and_a_dismissed_dialog_writes_nothing", async () => {
    hold(thread("thr_a", []));
    const exported = vi
      .spyOn(api, "threadExport")
      .mockImplementation((_id, path) => Promise.resolve({ markdown: path ? null : "# T\n", path, bytes: 4 }));
    const wrote = vi.spyOn(clipboard, "writeClipboard").mockResolvedValue(true);
    render(<ThreadPanel />);
    const click = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

    await click("Copy as Markdown");
    expect(wrote).toHaveBeenCalledWith("# T\n");
    expect(screen.getByTestId("thread-export-said").textContent).toContain("Copied 4 bytes");

    wrote.mockResolvedValue(false);
    await click("Copy as Markdown");
    expect(screen.getByTestId("thread-export-said").textContent).toContain("nothing was copied");

    exported.mockClear();
    chooseDestination.mockResolvedValue(null);
    await click("Save as Markdown");
    expect(exported).not.toHaveBeenCalled();
    expect(screen.queryByTestId("thread-export-said")).toBeNull();

    chooseDestination.mockResolvedValue("/chosen/a.md");
    await click("Save as Markdown");
    expect(exported).toHaveBeenCalledWith("thr_a", "/chosen/a.md");
    expect(screen.getByTestId("thread-export-said").textContent).toContain("Wrote 4 bytes to /chosen/a.md");
  });
});
