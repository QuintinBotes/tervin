/**
 * @vitest-environment jsdom
 *
 * `@` addresses a live Thread, and the address is delivered rather than typed.
 *
 * Ruling R2 settled that the at sign means a Thread on the agent route and a path in a
 * shell; its second half was then declined on the grounds that a `ThreadView` has no stable
 * handle and a mention that inserts text and routes nothing is fake parity. The refusal was
 * overturned on 2026-09-19 after the design was rendered *populated*: its list is headed
 * *address a live Thread*, its rows are handles built from the Thread's own name, and we
 * have Thread names.
 *
 * **The claim that matters here is the last one in this file and the rest exist to support
 * it: a prompt carrying a mention is handed to that Thread's session.** The first
 * implementer was right about what would have been wrong — a list that fills the box and
 * changes nothing about where the prompt goes is a capability drawn rather than built — so
 * the assertion is on the one call that crosses the boundary, `thread_send`, and on *which*
 * Thread id it names. Everything above it is about being able to see and reach the address:
 * the rows, the collision two names can have, the absence R5 requires where no role is
 * known, and the keys the list takes while it is open.
 *
 * The boundary is `api`, which is where every claim in this suite about what leaves the
 * window is made. No agent process is behind it in jsdom.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../../lib/store";
import { Composer } from "./Composer";

/** A Thread the composer can address, with only the fields it reads set. */
function live(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "Claude Code",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  } as ThreadView;
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // The file half of the same picker answers nothing here, so every `role="option"` on the
  // page is a Thread row and the index the keyboard walks is this list's alone.
  vi.spyOn(api, "pathComplete").mockResolvedValue([]);
  vi.spyOn(api, "threadSend").mockResolvedValue([]);
  vi.spyOn(api, "threadInfo").mockResolvedValue(null as unknown as api.ThreadInfo);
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

/** The composer's textarea. */
function box(view: RenderResult): HTMLTextAreaElement {
  return view.container.querySelector<HTMLTextAreaElement>('[data-testid="composer-box"]')!;
}

/** Type into it the way a keystroke does, caret at the end. */
function type(view: RenderResult, text: string) {
  const field = box(view);
  fireEvent.change(field, { target: { value: text, selectionStart: text.length } });
}

/** The mention rows as a reader sees them: the handle, and the phrase at the right. */
function rows(view: RenderResult): { handle: string; detail: string; roles: number }[] {
  return [...view.container.querySelectorAll<HTMLElement>('[data-testid="composer-mention"]')].map(
    (row) => ({
      handle: row.querySelector('[data-slot="composer-mention-handle"]')!.textContent ?? "",
      detail: row.querySelector('[data-slot="composer-mention-detail"]')!.textContent ?? "",
      roles: row.querySelectorAll("[data-role]").length,
    }),
  );
}

/** What the line under the band says this press will do. */
function destination(view: RenderResult): string {
  return (
    view.container.querySelector<HTMLElement>('[data-testid="composer-destination"]')
      ?.textContent ?? ""
  );
}

describe("the list that addresses a live Thread", () => {
  it("opens_on_the_agent_route_only_and_lists_the_threads_a_prompt_can_reach", async () => {
    useWorkspace.setState({
      threads: {
        thr_a: live({ id: "thr_a", title: "Claude Code" }),
        thr_b: live({ id: "thr_b", title: "Gemini CLI", state: "awaiting_input" }),
        // Three Threads that are on screen somewhere and cannot be addressed, each for its
        // own reason. `completed` is not live; `storedOnly` is the memory of a Thread read
        // back from the database with no session behind it; and a row carrying `paneId` is a
        // session Tervin is observing rather than one it started, so it has no channel to
        // send a prompt down. Offering any of the three would be an address with nothing at
        // the end of it.
        thr_done: live({ id: "thr_done", title: "Finished Work", state: "completed" }),
        thr_stored: live({ id: "thr_stored", title: "Remembered Work", storedOnly: true }),
        thr_seen: live({ id: "thr_seen", title: "Observed Work", paneId: "pane_1" }),
      },
      activeThreadId: "thr_a",
    });
    const view = render(<Composer />);

    type(view, "@");
    await waitFor(() => expect(rows(view).length).toBeGreaterThan(0));
    expect(rows(view).map((row) => row.handle)).toEqual(["@claude-code", "@gemini-cli"]);
    // The design's own heading, and it is what makes the list readable as an address book
    // rather than as a second file list.
    expect(
      view.container.querySelector('[data-testid="composer-mentions"]')!.textContent,
    ).toContain("Address a live Thread");

    // Read back from disk and still held by the host, as after a reload of the window: it has
    // a session, whether anybody has opened it or not (#454).
    const stored = useWorkspace.getState().threads.thr_stored!;
    act(() =>
      useWorkspace.setState((st) => ({
        threads: { ...st.threads, thr_stored: { ...stored, info: { running: true } as ThreadView["info"] } },
      })),
    );
    expect(rows(view).map((row) => row.handle)).toContain("@remembered-work");

    // On the terminal route the at sign completes nothing at all — the whole picker is
    // agent-only and always has been — so a Thread list there would be the one list this
    // route must not get. R2's standing half.
    const terminal = [
      ...view.container.querySelectorAll<HTMLElement>('[data-testid="composer-route"] button'),
    ].find((option) => option.textContent === "Terminal")!;
    fireEvent.click(terminal);
    type(view, "@");
    expect(rows(view)).toEqual([]);
  });

  it("numbers_the_second_of_two_threads_whose_names_slugify_to_one_handle", async () => {
    // The design does this in its own sample data: `Tervin.dc.html` draws `@claude-code`
    // twice, once for a Coder that is running and once for a Planner waiting on you. Two
    // identical rows addressing two different sessions is the worst answer available — the
    // text they insert can only reach one of them, and the row that misses gives no sign —
    // and dropping the later Thread is the second worst, because a live Thread missing from
    // a list headed *address a live Thread* is an absence nothing states.
    useWorkspace.setState({
      threads: {
        thr_a: live({ id: "thr_a", title: "Claude Code" }),
        thr_b: live({ id: "thr_b", title: "claude  code" }),
        thr_c: live({ id: "thr_c", title: "Claude Code" }),
      },
      activeThreadId: "thr_a",
    });
    const view = render(<Composer />);
    type(view, "@");
    await waitFor(() => expect(rows(view).length).toBe(3));

    expect(rows(view).map((row) => row.handle)).toEqual([
      "@claude-code",
      "@claude-code-2",
      "@claude-code-3",
    ]);
    // And each row still says which Thread it is, in full, where the handle had to be
    // shortened to be an address.
    expect(
      [...view.container.querySelectorAll<HTMLElement>('[data-testid="composer-mention"]')].map(
        (row) => row.getAttribute("title"),
      ),
    ).toEqual(["Claude Code", "claude  code", "Claude Code"]);
  });

  it("a_mention_of_a_thread_with_a_role_says_the_role_and_the_state_and_one_without_says_the_state", async () => {
    // Ruling R5 and spec 005: `ThreadView.role` is the host's record of a board launch's
    // Role, and its tile is the record's glyph, never one read off the id (`reviewer` here
    // names a tile the record does not hold). A Thread without one draws the state alone:
    // a neutral grey tile would be a mark with nothing to mark.
    useWorkspace.setState({
      threads: {
        thr_a: live({ id: "thr_a", title: "Claude Code" }),
        thr_b: live({
          id: "thr_b",
          title: "Gemini CLI",
          state: "waiting_for_permission",
          role: { id: "reviewer", name: "Reviewer", glyph: "tester", colour: "#4ADE80" },
        }),
      },
      activeThreadId: "thr_a",
    });
    const view = render(<Composer />);
    type(view, "@");
    await waitFor(() => expect(rows(view).length).toBe(2));

    expect(rows(view)).toEqual([
      { handle: "@claude-code", detail: "Executing", roles: 0 },
      { handle: "@gemini-cli", detail: "Reviewer, waiting for permission", roles: 1 },
    ]);
    expect(view.container.querySelector<HTMLElement>('[data-role="tester"]')!.style.color).toBe("rgb(74, 222, 128)");
    expect(view.container.querySelector('[data-role="reviewer"]')).toBeNull();
  });

  it("filters_on_the_same_token_the_file_list_is_searching_for", async () => {
    // One `@` and two meanings, so the two halves of the picker cannot both be wrong at
    // once: a token a handle could be offers Threads, and a token holding a slash cannot be
    // a handle and offers files alone. Without this the list would sit over a path being
    // typed, claiming Threads that have nothing to do with it.
    useWorkspace.setState({
      threads: {
        thr_a: live({ id: "thr_a", title: "Claude Code" }),
        thr_b: live({ id: "thr_b", title: "Gemini CLI" }),
      },
      activeThreadId: "thr_a",
    });
    const view = render(<Composer />);

    type(view, "@gem");
    await waitFor(() => expect(rows(view).map((row) => row.handle)).toEqual(["@gemini-cli"]));

    type(view, "@ui/src/lib");
    await waitFor(() => expect(rows(view)).toEqual([]));
    // The picker itself is still open on the path; it is the Thread half that closed. The
    // wait is the completer's own 60ms debounce, which is there so a fast typist does not
    // queue a request per character.
    expect(view.container.querySelector('[data-testid="composer-mentions"]')).toBeNull();
    await waitFor(() => expect(api.pathComplete).toHaveBeenCalled());
  });

  it("a_picked_row_replaces_the_partial_mention_and_leaves_a_trailing_space", async () => {
    useWorkspace.setState({
      threads: { thr_b: live({ id: "thr_b", title: "Gemini CLI" }) },
      activeThreadId: null,
    });
    const view = render(<Composer />);
    type(view, "ask @gem");
    await waitFor(() => expect(rows(view).length).toBe(1));

    fireEvent.mouseDown(
      view.container.querySelector<HTMLElement>('[data-testid="composer-mention"]')!,
    );

    expect(box(view).value).toBe("ask @gemini-cli ");
    // And the list closes with the pick rather than staying open over the next word.
    expect(view.container.querySelector('[data-testid="composer-mentions"]')).toBeNull();
  });

  it("takes_the_arrows_and_return_while_it_is_open_and_gives_the_keyboard_back_on_escape", async () => {
    // The composer is a `<textarea>`, so `keyContextFor` already resolves a keystroke aimed
    // at it in the `composer` context and no pane ever sees one — this list is not in
    // `overlayOpen` and must not be, because that would put the window in the `overlay`
    // context where `escape` is bound to `overlay.close` on `window` in capture and Escape
    // would shut something else. What the list owes is the other half: while it is open, a
    // stroke it uses is consumed, so the arrows do not move the caret and Return does not
    // write a newline into the prompt.
    useWorkspace.setState({
      threads: {
        thr_a: live({ id: "thr_a", title: "Claude Code" }),
        thr_b: live({ id: "thr_b", title: "Gemini CLI" }),
      },
      activeThreadId: "thr_a",
    });
    const view = render(<Composer />);
    type(view, "@");
    await waitFor(() => expect(rows(view).length).toBe(2));

    const field = box(view);
    const selected = () =>
      [...view.container.querySelectorAll<HTMLElement>('[role="option"]')].findIndex(
        (row) => row.getAttribute("aria-selected") === "true",
      );

    expect(selected()).toBe(0);
    // `fireEvent` returns false for a cancelled event, which is `preventDefault` having been
    // called — the same thing that stops the stroke reaching anything behind the field.
    expect(fireEvent.keyDown(field, { key: "ArrowDown" })).toBe(false);
    expect(selected()).toBe(1);
    // And it stops at the end rather than wrapping onto a row that is not there.
    expect(fireEvent.keyDown(field, { key: "ArrowDown" })).toBe(false);
    expect(selected()).toBe(1);
    expect(fireEvent.keyDown(field, { key: "ArrowUp" })).toBe(false);
    expect(selected()).toBe(0);

    // Return takes the highlighted row and writes no newline.
    expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
    await waitFor(() => expect(box(view).value).toBe("@claude-code "));
    expect(box(view).value).not.toContain("\n");

    // Escape closes it, and the next Escape is not this list's to take: nothing is open, so
    // the stroke falls through the way an unhandled key has to.
    type(view, "@");
    await waitFor(() => expect(rows(view).length).toBe(2));
    expect(fireEvent.keyDown(field, { key: "Escape" })).toBe(false);
    expect(view.container.querySelector('[data-testid="composer-mentions"]')).toBeNull();
    expect(fireEvent.keyDown(field, { key: "Escape" })).toBe(true);
  });

  it("names_the_thread_a_mention_redirects_the_prompt_to_before_the_press", async () => {
    // The guard against a mention typed in the middle of prose sending a prompt somewhere
    // the reader did not mean. The list opens on any `@` the design opens it on and the
    // first mention in the text is the address, so what makes that safe rather than
    // surprising is that the one line a reader already reads to find out where a press goes
    // says the handle and the Thread's name in full.
    useWorkspace.setState({
      threads: {
        thr_a: live({ id: "thr_a", title: "Claude Code" }),
        thr_b: live({ id: "thr_b", title: "Gemini CLI" }),
      },
      activeThreadId: "thr_a",
    });
    const view = render(<Composer />);

    type(view, "look at the parser");
    expect(destination(view)).not.toContain("@");

    type(view, "ask @gemini-cli about the parser");
    expect(destination(view)).toContain("@gemini-cli");
    expect(destination(view)).toContain("Gemini CLI");
    expect(destination(view)).toContain("rather than to the Thread selected");

    // Addressing the Thread you already have selected changes nothing about the press, so
    // the sentence goes back to the one about the directory.
    type(view, "@claude-code keep going");
    expect(destination(view)).not.toContain("rather than to the Thread selected");
  });

  it("a_sent_prompt_reaches_the_addressed_thread_and_not_the_one_selected", async () => {
    // **The claim the whole feature turns on.** A mention that inserted text and left the
    // prompt going to the selected Thread would be the fake parity the first implementer
    // declined to build, and the only way to tell the two apart is the thread id on the one
    // call that crosses the boundary.
    useWorkspace.setState({
      threads: {
        thr_a: live({ id: "thr_a", title: "Claude Code" }),
        thr_b: live({ id: "thr_b", title: "Gemini CLI" }),
      },
      activeThreadId: "thr_a",
    });
    const view = render(<Composer />);
    type(view, "@gemini-cli look at the OSC scanner");

    // The button says Send rather than Start Thread: this press continues a session that
    // already exists, and it is not the selected one's.
    const send = view.container.querySelector<HTMLButtonElement>('[data-testid="composer-send"]')!;
    expect(send.textContent).toBe("Send");
    expect(send.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(send);
    });

    await waitFor(() => expect(api.threadSend).toHaveBeenCalledTimes(1));
    const [id, content, attachments] = vi.mocked(api.threadSend).mock.calls[0]!;
    expect(id, "the prompt went to the selected Thread instead of the addressed one").toBe(
      "thr_b",
    );
    // The text goes as written. Stripping the handle would mean the prompt the agent got was
    // not the prompt on screen, and a mention inside a sentence cannot be cut out of one.
    expect(content).toBe("@gemini-cli look at the OSC scanner");
    // And the handle is an address rather than a path: harvested as a file it would attach
    // a `gemini-cli` that does not exist, which the host reports as a notice every time.
    expect(attachments).toEqual([]);

    // No Thread was started on the side, the box is empty, and the window is looking at the
    // Thread the prompt went to — an answer arriving in a timeline nobody is on reads as a
    // press that did nothing.
    expect(useWorkspace.getState().activeThreadId).toBe("thr_b");
    expect(box(view).value).toBe("");
  });

  it("keeps_the_prompt_in_the_box_where_the_addressed_thread_refused_it", async () => {
    // A refusal is the runtime's own sentence and the text is still the user's to fix. The
    // alternative — clearing the box on a send that did not land — loses the prompt and says
    // so nowhere, which is the failure the queue exists to prevent one case over.
    vi.mocked(api.threadSend).mockRejectedValue(new Error("a turn is already running"));
    useWorkspace.setState({
      threads: {
        thr_a: live({ id: "thr_a", title: "Claude Code" }),
        thr_b: live({ id: "thr_b", title: "Gemini CLI" }),
      },
      activeThreadId: "thr_a",
    });
    const view = render(<Composer />);
    type(view, "@gemini-cli look at the OSC scanner");

    await act(async () => {
      fireEvent.click(
        view.container.querySelector<HTMLButtonElement>('[data-testid="composer-send"]')!,
      );
    });

    await waitFor(() =>
      expect(
        useWorkspace.getState().notices.some((notice) => notice.includes("already running")),
      ).toBe(true),
    );
    expect(box(view).value).toBe("@gemini-cli look at the OSC scanner");
    expect(useWorkspace.getState().activeThreadId).toBe("thr_a");
  });
});
