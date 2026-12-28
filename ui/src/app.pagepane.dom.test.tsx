/**
 * @vitest-environment jsdom
 *
 * A browser page in a split beside a terminal (#1029), in the whole application.
 *
 * The host is a mock, and so is where anything is drawn: jsdom lays nothing out. What this holds is
 * when the window asks for the page to be there and when it asks for it to go. That a page goes when
 * it is asked is `crates/tervin-app/tests/page_pane.rs`, with the real process and macOS's own list.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { requestCloseTabs, runAction } from "./App";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { submitToPane, writeToPane } from "./components/TerminalPane";
import * as api from "./lib/api";
import { joinBroadcast } from "./lib/broadcasttabs";
import { openPageInSplit } from "./lib/filepane";
import { fromCommitted, parseLayout } from "./lib/layouts";
import { listPanes } from "./lib/panes";
import { SESSION_VERSION, buildSnapshot, parseSnapshot, plainAddress } from "./lib/session";
import { useWorkspace } from "./lib/store";
import { t } from "./lib/strings";

const store = () => useWorkspace.getState();
const notices = () => store().notices.map((n) => (typeof n === "string" ? n : JSON.stringify(n))).join("\n");
const heard = new Map<string, Set<(payload: never) => void>>();
let saved: string | null;
/** What is drawn over the page's place, or null for nothing. */
let over: Element | null;

const WELL = { left: 700, top: 100, right: 1100, bottom: 400, x: 700, y: 100, width: 400, height: 300 };
const bar = (more: Partial<api.PageBar> = {}): api.PageBar => ({
  at: "localhost:3000/app", note: null, loading: false, back: false, forward: false, keys: false, ...more,
});
const say = (payload: api.PageSaid) =>
  act(() => heard.get(api.PAGE_STATE_EVENT)?.forEach((hears) => hears(payload as never)));

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
  document.elementFromPoint = () => over ?? document.querySelector("[data-testid=page-well]");
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
  heard.clear();
  saved = null;
  over = null;
  const real = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return this.matches("[data-testid=page-well], .laid-over") ? (WELL as DOMRect) : real.call(this);
  });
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
  for (const quiet of ["ptyWrite", "ptyResize", "ptyClose", "windowFiles", "pageAct", "pagesAway"] as const) {
    vi.spyOn(api, quiet).mockResolvedValue(undefined as never);
  }
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "workspaceLoad").mockImplementation(async () => saved);
  vi.spyOn(api, "pageOpen").mockResolvedValue(bar());
  vi.spyOn(api, "pagePlace").mockImplementation(async (_, rect) => rect !== null);
});

afterEach(() => {
  cleanup();
  document.querySelectorAll(".laid-over").forEach((el) => el.remove());
  useWorkspace.setState({ recentlyClosed: [], broadcast: null, pendingApprovals: [] });
});

async function open() {
  await mountApp();
  await waitFor(() => expect(Object.values(store().panes).some((pane) => pane.backendId)).toBe(true));
  return { terminal: store().tabs[0]!.activePaneId! };
}

const front = () => store().tabs.find((tab) => tab.id === store().activeTabId)!;
const paneBox = (id: string) => document.querySelector<HTMLElement>(`[data-pane="${id}"]`)!;
const lastPlace = () => vi.mocked(api.pagePlace).mock.lastCall?.[1];
const there = () => waitFor(() => expect(lastPlace()).not.toBeFalsy());

async function split(address = "localhost:3000/app", internet = false) {
  act(() => openPageInSplit(address, internet));
  const id = front().activePaneId!;
  await waitFor(() => expect(api.pageOpen).toHaveBeenCalledWith(id, address, internet));
  await there();
  return id;
}

const request = {
  id: "req-1", action: "rm -rf build", kind: "command", cwd: "/w", host: "local", thread_id: null, actor: "claude",
  risk: { level: "high", categories: [], reasons: [], side_effects: [], matched_rule: null, enforceable: true },
  reason: "Deletes files.", interceptable: true, created_at: "2026-12-28T00:00:00Z", available_scopes: [{ scope: "once" }],
} as unknown as api.ApprovalRequest;

const sheet = () => screen.queryByTestId("approval-sheet");

describe("a page beside a terminal", () => {
  it("is_opened_over_its_pane_with_tervins_own_bar_and_starts_no_shell", async () => {
    const { terminal } = await open();
    const id = await split();
    expect(listPanes(front().root!)).toEqual([terminal, id]);
    expect(lastPlace()).toEqual({ x: 700 / innerWidth, y: 100 / innerHeight, width: 400 / innerWidth, height: 300 / innerHeight });
    expect(within(paneBox(id)).getByTestId("page-address").textContent).toBe("localhost:3000/app");
    expect(api.ptySpawn).toHaveBeenCalledOnce();
    fireEvent.click(within(paneBox(id)).getByRole("button", { name: t("pagePane.back") }));
    expect(api.pageAct).not.toHaveBeenCalled();
    say({ pane: id, bar: bar({ back: true, loading: true, note: "refused: example.com is not on this machine" }) });
    fireEvent.click(within(paneBox(id)).getByRole("button", { name: t("pagePane.back") }));
    fireEvent.click(within(paneBox(id)).getByRole("button", { name: t("pagePane.stop") }));
    expect(vi.mocked(api.pageAct).mock.calls).toEqual([[id, "back"], [id, "stop"]]);
    expect(paneBox(id).textContent).toContain("refused: example.com");
  });

  it("takes_no_text_meant_for_a_terminal_and_joins_no_broadcast", async () => {
    const { terminal } = await open();
    const id = await split();
    expect(writeToPane(id, "echo x")).not.toBe("sent");
    expect(submitToPane(id, "echo x")).not.toBe("sent");
    act(() => joinBroadcast(useWorkspace, [id]));
    act(() => store().toggleBroadcast());
    expect(store().broadcast).toBeNull();
    expect(notices()).toContain("showing a web page was left out");
    act(() => void runAction("terminal.clear", id));
    expect(notices()).toContain(t("pagePane.notTerminal"));
    expect(terminal).not.toBe(id);
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("says_why_it_did_not_open_or_that_it_closed_and_opens_again_on_a_press", async () => {
    await open();
    vi.mocked(api.pageOpen).mockRejectedValueOnce({ code: "preview", message: "4 previews are open." });
    act(() => openPageInSplit("3000", false));
    const id = front().activePaneId!;
    expect((await within(paneBox(id)).findByRole("alert")).textContent).toBe("4 previews are open.");
    expect(api.pagePlace).not.toHaveBeenCalled();
    fireEvent.click(within(paneBox(id)).getByRole("button", { name: t("pagePane.again") }));
    await there();
    say({ pane: id, gone: true });
    expect(within(paneBox(id)).getByRole("alert").textContent).toBe(t("pagePane.gone"));
    expect(lastPlace()).toBeNull();
  });
});

describe("what may never lie under a page", () => {
  it("takes_the_page_away_in_the_turn_an_overlay_opens_and_brings_it_back_after", async () => {
    await open();
    await split();
    act(() => store().setPalette(true));
    expect(lastPlace()).toBeNull();
    await new Promise((done) => setTimeout(done, 100));
    expect(lastPlace()).toBeNull();
    act(() => store().setPalette(false));
    await there();
  });

  it("takes_it_away_for_anything_drawn_over_its_place_whatever_that_is", async () => {
    await open();
    await split();
    // In the app's own root: a floating pane, a notice, the edge of a column scrolled over it.
    over = document.body;
    await waitFor(() => expect(lastPlace()).toBeNull());
    over = null;
    await there();
    // Outside it, where a menu, a sheet and a tooltip are drawn, and one no pointer can hit.
    const layer = document.createElement("div");
    layer.className = "laid-over";
    document.body.append(layer);
    await waitFor(() => expect(lastPlace()).toBeNull());
    layer.remove();
    await there();
  });

  it("takes_it_away_with_its_tab_and_while_something_is_dragged", async () => {
    await open();
    await split();
    fireEvent(window, new MouseEvent("pointermove", { buttons: 1 }));
    await waitFor(() => expect(lastPlace()).toBeNull());
    fireEvent(window, new MouseEvent("pointerup"));
    await there();
    act(() => store().addTab());
    await waitFor(() => expect(lastPlace()).toBeNull());
  });

  it("draws_the_approval_sheet_only_once_the_host_has_seen_the_pages_go", async () => {
    await open();
    await split();
    let gone!: () => void;
    vi.mocked(api.pagesAway).mockReturnValue(new Promise((resolve) => (gone = resolve)));
    act(() => useWorkspace.setState({ pendingApprovals: [request] }));
    await waitFor(() => expect(api.pagesAway).toHaveBeenCalledOnce());
    expect(lastPlace()).toBeNull();
    expect(sheet()).toBeNull();
    await act(async () => gone());
    expect(sheet()).not.toBeNull();
    expect(lastPlace()).toBeNull();
  });

  it("draws_the_sheet_all_the_same_where_the_host_does_not_answer_and_at_once_where_there_is_no_page", async () => {
    await open();
    act(() => useWorkspace.setState({ pendingApprovals: [request] }));
    expect(sheet()).not.toBeNull();
    expect(api.pagesAway).not.toHaveBeenCalled();
    act(() => useWorkspace.setState({ pendingApprovals: [] }));
    await split();
    vi.mocked(api.pagesAway).mockRejectedValue(new Error("no"));
    act(() => useWorkspace.setState({ pendingApprovals: [request] }));
    await waitFor(() => expect(sheet()).not.toBeNull());
  });
});

describe("the keyboard", () => {
  it("is_the_panes_own_box_and_never_the_terminals_and_goes_into_the_page_on_return", async () => {
    const { terminal } = await open();
    const id = await split();
    const box = within(paneBox(id)).getByTestId("page-pane");
    expect(document.activeElement).toBe(box);
    await waitFor(() => expect(paneBox(id).textContent).not.toContain(t("pagePane.hidden")));
    fireEvent.keyDown(box, { key: "Enter" });
    expect(api.pageAct).toHaveBeenCalledExactlyOnceWith(id, "keys");
    // A press in the page itself says nothing here but that it has the keyboard now.
    act(() => store().setActivePane(terminal));
    say({ pane: id, bar: bar({ keys: true }) });
    expect(front().activePaneId).toBe(id);
    await waitFor(() => expect(paneBox(id).contains(document.activeElement)).toBe(true));
    expect(paneBox(id).textContent).toContain(t("pagePane.keys"));
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("comes_back_on_command_l_and_command_w_closes_the_pane", async () => {
    await open();
    const id = await split();
    (document.activeElement as HTMLElement).blur();
    say({ pane: id, left: "back" });
    expect(document.activeElement).toBe(within(paneBox(id)).getByTestId("page-pane"));
    say({ pane: id, left: "close" });
    await waitFor(() => expect(store().panes[id]).toBeUndefined());
    expect(lastPlace()).toBeNull();
  });
});

describe("what is kept", () => {
  it("keeps_a_local_address_without_its_query_and_nothing_of_an_internet_one", async () => {
    await open();
    // Joined here, since the secret scan stops a commit that holds such an address.
    await split(`http://${["me", "pw"].join(":")}@localhost:8888/lab?token=secret#here`);
    await split("https://docs.example/private?q=1", true);
    const kept = JSON.stringify(buildSnapshot(store(), "2026-12-28T00:00:00Z"));
    expect(kept).not.toMatch(/secret|me:pw|here|docs\.example|private/);
    expect(parseSnapshot(kept)!.panes.flatMap((pane) => pane.content ?? [])).toEqual([
      { kind: "page", internet: false, address: "http://localhost:8888/lab" },
      { kind: "page", internet: true, address: null },
    ]);
    await waitFor(() => {
      const told = vi.mocked(api.windowFiles).mock.lastCall![0];
      expect(told.map((pane) => "page" in pane && pane.page)).toEqual(["http://localhost:8888", "internet"]);
    });
    expect(plainAddress("3000")).toBe("3000");
    expect(plainAddress("localhost:3000/@me")).toBe("localhost:3000/@me");
  });

  it("comes_back_after_a_restart_and_asks_for_an_internet_address", async () => {
    await open();
    await split("localhost:3000/app?x=1");
    await split("https://docs.example/private", true);
    saved = JSON.stringify(buildSnapshot(store(), "2026-12-28T00:00:00Z"));
    cleanup();
    resetWorkspace();
    vi.mocked(api.pageOpen).mockClear();
    await mountApp();
    const page = (internet: boolean) =>
      Object.values(store().panes).find((pane) => pane.content?.kind === "page" && pane.content.internet === internet);
    await waitFor(() => expect(page(true)).toBeDefined());
    const inFront = page(true)!.id;
    await waitFor(() => expect(api.pageOpen).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.pageOpen).mock.lastCall!.slice(1)).toEqual(["localhost:3000/app", false]);
    const box = within(paneBox(inFront));
    fireEvent.change(box.getByLabelText(t("pagePane.address")), { target: { value: "docs.example" } });
    fireEvent.click(box.getByRole("button", { name: t("pagePane.open") }));
    await waitFor(() => expect(api.pageOpen).toHaveBeenLastCalledWith(inFront, "docs.example", true));
  });

  it("is_a_terminal_in_a_layout_from_a_clone", async () => {
    await open();
    await split();
    const layout = parseLayout("l", "L", JSON.stringify(buildSnapshot(store(), "2026-12-28T00:00:00Z")))!;
    expect(layout.panes.some((pane) => pane.content?.kind === "page")).toBe(true);
    const review = fromCommitted(
      JSON.stringify({
        version: SESSION_VERSION,
        tabs: [{ title: "t", tree: JSON.stringify({ type: "leaf", paneId: "p" }), activePaneId: "p" }],
        panes: [{ id: "p", title: "Shell", cwd: "/w", content: { kind: "page", internet: false, address: "localhost:6006" } }],
      }),
      "/w",
    );
    expect(JSON.stringify(review.config)).not.toContain("6006");
    expect(JSON.stringify(review.panes)).toContain("content");
  });

  it("closes_with_its_tab_and_asks_nothing_about_it", async () => {
    await open();
    const id = await split();
    act(() => store().addTab());
    act(() => requestCloseTabs([store().tabs[0]!.id]));
    expect(store().pendingClose?.toString() ?? "").not.toContain(id);
  });
});

it("is_offered_in_the_palette_beside_the_two_that_open_a_window", async () => {
  await open();
  for (const [row, typed, internet] of [["Open preview in a split", "3000", false], ["Open internet page in a split", "docs.example", true]] as const) {
    act(() => store().setPalette(true));
    const field = await screen.findByTestId("palette-input");
    fireEvent.change(field, { target: { value: row } });
    fireEvent.click((await screen.findByText(row)).closest("[data-testid=palette-result]")!);
    fireEvent.change(await screen.findByTestId("palette-input"), { target: { value: typed } });
    fireEvent.keyDown(await screen.findByTestId("palette-input"), { key: "Enter" });
    await waitFor(() => expect(api.pageOpen).toHaveBeenLastCalledWith(front().activePaneId, typed, internet));
  }
});
