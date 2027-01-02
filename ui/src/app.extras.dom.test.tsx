/**
 * @vitest-environment jsdom
 *
 * A project's switches, as the window keeps to them (#1070).
 *
 * Whose switches they are and what may be stored is the host's, held in `project_extras.rs`. Its
 * answers are stood in for here, and so are Orbit's runs and the Tasks in review.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SURFACES, runAction } from "./App";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace } from "./app.harness";
import * as api from "./lib/api";
import { isOff, useExtras } from "./lib/extras";
import { approvalSheetOpen, deferralTarget, useWorkspace, waitingItems, type ThreadView } from "./lib/store";
import { ExtrasSection } from "./surfaces/settings/extras";
import { Composer } from "./surfaces/terminal/Composer";

const ALL = ["screen:board", "screen:agents", "screen:review", "screen:messageBox"];
const SERVICES = ["service:slack", "service:github", "service:scf"];
const store = () => useWorkspace.getState();

/** The host's answer with these off. */
const without = (...off: string[]): api.ProjectExtras => ({
  project: "/work/shop",
  readable: true,
  screens: ALL.map((id) => ({ id, on: !off.includes(id) })),
  services: SERVICES.map((id) => ({ id, on: !off.includes(id) })),
});

const host = (...off: string[]) => vi.spyOn(api, "projectExtrasGet").mockResolvedValue(without(...off));

/** Every listener the window has, so that a test can be the host. */
function events() {
  const heard = new Map<string, Set<(payload: unknown) => void>>();
  vi.spyOn(api, "on").mockImplementation((name, handler) => {
    const at = heard.get(name) ?? new Set();
    heard.set(name, at.add(handler as (payload: unknown) => void));
    return Promise.resolve(() => void at.delete(handler as (payload: unknown) => void));
  });
  return (name: string) => act(async () => heard.get(name)?.forEach((handler) => handler({})));
}

const thread = (over: Partial<ThreadView> = {}): ThreadView =>
  ({
    id: "t1",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "claude-1",
    state: "waiting_for_permission",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    ...over,
  }) as ThreadView;

const request = (over: Partial<api.ApprovalRequest> = {}) =>
  ({
    id: "r1",
    thread_id: "t1",
    action: "git push",
    cwd: "/work/shop",
    host: null,
    actor: "agent",
    risk: { level: "high", reasons: [], categories: [], side_effects: [], matched_rule: null, enforceable: true },
    reason: "",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [],
    ...over,
  }) as unknown as api.ApprovalRequest;

const orbit = (question: string) =>
  [{ run_id: "run1", task_id: "k1", open_questions: [{ id: "q1", question, asked_at: null }] }] as api.OrbitRunView[];
const verdict = (title: string, queued: api.MergeState | null = null) =>
  ({ gate: null, task: { id: `task ${title}`, title }, queued }) as unknown as api.GateReview;

const places = () =>
  within(screen.getByRole("navigation", { name: "Places" }))
    .getAllByRole("button")
    .map((row) => row.textContent ?? "");

beforeEach(() => {
  installBrowserGaps();
  resetWorkspace();
  useExtras.setState({ now: null, first: false });
  useWorkspace.setState({ surface: "terminal", hiddenWaiting: [], agentsRoleFilter: null, pendingApprovals: [], threads: {} });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a screen that is off", () => {
  it("is_in_neither_the_sidebar_nor_the_palette_with_what_is_nested_in_it", async () => {
    host("screen:board", "screen:agents", "screen:review");
    await mountApp();
    await waitFor(() => expect(places().join(" ")).not.toMatch(/Board|Agents|Review/));
    expect(places().join(" ")).toMatch(/Terminal/);

    act(() => useWorkspace.setState({ threads: { t1: thread({ state: "completed" }) } }));
    act(() => store().setPalette(true));
    const rows = (query: string) => {
      fireEvent.change(screen.getByTestId("palette-input"), { target: { value: query } });
      return screen.queryAllByTestId("palette-result").map((row) => row.textContent ?? "");
    };
    expect(rows("specs").join()).not.toMatch(/Specs/);
    expect(rows("stashes").join()).not.toMatch(/Stashes/);
    expect(rows("open thread").join()).not.toMatch(/claude-1/);
    expect(rows("settings").join()).toMatch(/Settings/);

    act(() => useExtras.setState({ now: without() }));
    expect(rows("specs").join()).toMatch(/Specs/);
    expect(rows("stashes").join()).toMatch(/Stashes/);
    expect(rows("open thread").join()).toMatch(/claude-1/);
  });

  it("a_place_is_not_drawn_at_a_launch_before_its_switch_was_read", async () => {
    let answer = (_: api.ProjectExtras) => {};
    vi.spyOn(api, "projectExtrasGet").mockImplementation(() => new Promise((done) => (answer = done)));
    useExtras.setState({ first: true }); // As main.tsx does.
    await mountApp();
    const places = within(screen.getByTestId("sidebar"));
    expect(places.getByText("Terminal")).toBeTruthy();
    expect(places.queryByText("Board")).toBeNull();

    await act(async () => answer(without("screen:review")));
    expect(places.getByText("Board")).toBeTruthy();
    expect(places.queryByText("Review")).toBeNull();
  });

  it("a_hidden_screens_chord_reaches_the_terminal", async () => {
    host("screen:board", "screen:messageBox");
    await mountApp();
    await waitFor(() => expect(isOff("surface.board")).toBe(true));
    const pane = document.querySelector(".xterm-helper-textarea") ?? document.body;
    expect(pressKey(pane, "2", { meta: true }).reachedTarget).toBe(true);
    expect(store().surface).toBe("terminal");
    // Its menu hangs from the box that is not drawn, and would take the keyboard from the pane.
    expect(runAction("agent.profile", null)).toBe(false);
    expect(store().profileMenuOpen).toBe(false);
    // One that is on is still Tervin's.
    expect(pressKey(pane, "4", { meta: true }).reachedTarget).toBe(false);
    expect(store().surface).toBe("review");
  });

  it("the_more_menu_opens_the_page_that_switches_them_back_on", async () => {
    host("screen:board");
    await mountApp();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(await screen.findByTestId("more-extras"));
    // Settings is fetched when it is opened, which took a busy CI machine longer than the usual second.
    expect(await screen.findByTestId("extra-screen:board", {}, { timeout: 10_000 })).toBeTruthy();
    expect(store().surface).toBe("settings");
  });

  it("can_never_be_the_terminal_or_settings_whatever_the_host_says", () => {
    useExtras.setState({
      now: { ...without(), screens: SURFACES.map(({ id }) => ({ id: `screen:${id}`, on: false })) },
    });
    // The mark in the one list and the predicate name the same ones.
    expect(SURFACES.filter(({ id }) => isOff(`surface.${id}`)).map(({ id }) => id)).toEqual(
      SURFACES.filter(({ optional }) => optional).map(({ id }) => id),
    );
    expect(isOff("surface.terminal") || isOff("surface.settings") || isOff("settings.open")).toBe(false);
  });

  it("draws_everything_where_the_host_does_not_answer", async () => {
    vi.spyOn(api, "projectExtrasGet").mockRejectedValue(new Error("no"));
    useExtras.setState({ now: without(...ALL) });
    await mountApp();
    await waitFor(() => expect(places().join(" ")).toMatch(/Board.*Agents.*Review/));
  });

  it("is_read_again_when_another_window_switches_one", async () => {
    const tell = events();
    const get = host();
    await mountApp();
    await waitFor(() => expect(places().join(" ")).toMatch(/Board/));
    get.mockResolvedValue(without("screen:board"));
    await tell(api.PROJECT_EXTRAS_EVENT);
    expect(places().join(" ")).not.toMatch(/Board/);
  });
});

describe("what waits behind a screen that is off", () => {
  it("a_hidden_screen_is_still_reached_by_what_waits", async () => {
    host("screen:agents", "screen:review");
    await mountApp();
    await waitFor(() => expect(places().join(" ")).not.toMatch(/Agents/));
    act(() => useWorkspace.setState({ threads: { t1: thread() }, pendingApprovals: [request()], deferredApprovalId: "r1" }));
    act(() => store().showWaiting(waitingItems(store())[0]!));
    expect(store().surface).toBe("agents");
    // Drawn and marked while the person stands on it, and gone again after.
    expect(screen.getAllByRole("button", { current: "page" })[0]!.textContent).toMatch(/Agents/);
    act(() => store().setSurface("terminal"));
    expect(places().join(" ")).not.toMatch(/Agents/);
  });

  it("an_orbit_question_and_a_verdict_are_counted_with_their_screens_off", async () => {
    const tell = events();
    host("screen:agents", "screen:review");
    const runs = vi.spyOn(api, "orbitRuns").mockResolvedValue(orbit("Which database?"));
    const gates = vi.spyOn(api, "gateList").mockResolvedValue([verdict("Fix the form"), verdict("Being merged", "merging")]);
    await mountApp();
    const slot = () => screen.getByTestId("waiting-slot");
    await waitFor(() => expect(slot().textContent).toContain("2 things are waiting on you"));
    expect(screen.getByTestId("waiting-announcement").textContent).toBe("2 things are waiting on you");
    expect(slot().textContent).toContain("Orbit · questionWhich database?");
    expect(slot().textContent).toContain("A Task in Review · reviewFix the form");

    fireEvent.click(within(slot()).getByText("Fix the form"));
    expect(store().surface).toBe("review");
    gates.mockResolvedValue([]);
    await tell(api.MERGE_EVENT);
    await waitFor(() => expect(slot().textContent).not.toContain("Fix the form"));

    act(() => store().setAgentsRoleFilter({ id: "coder", name: "Coder" }));
    fireEvent.click(within(slot()).getByText("Which database?"));
    expect(store().surface).toBe("agents");
    expect(store().agentsRoleFilter).toBeNull();

    runs.mockResolvedValue([]);
    await tell("board://orbit");
    await waitFor(() => expect(slot().textContent).toContain("Nothing is waiting on you"));
  });

  it("is_the_project_in_fronts_and_never_the_one_before", async () => {
    host("screen:agents");
    const runs = vi.spyOn(api, "orbitRuns").mockResolvedValue(orbit("Which database?"));
    await mountApp();
    await waitFor(() => expect(waitingItems(store())).toHaveLength(1));
    runs.mockReturnValue(new Promise(() => {}));
    act(() => store().beginProjectSwitch());
    expect(waitingItems(store())).toHaveLength(0);
  });

  it("is_not_asked_for_while_the_screens_are_on", async () => {
    host();
    const runs = vi.spyOn(api, "orbitRuns").mockResolvedValue(orbit("Which database?"));
    await mountApp();
    await waitFor(() => expect(useExtras.getState().now).not.toBeNull());
    expect(runs).not.toHaveBeenCalled();
    expect(waitingItems(store())).toHaveLength(0);
  });
});

describe("the Role filter on Agents", () => {
  const coder = { id: "coder", name: "Coder", glyph: "coder", colour: "#fff" } as ThreadView["role"];
  const filter = { id: "coder", name: "Coder" };

  it("is_cleared_on_the_way_to_a_request_it_leaves_out_and_kept_for_one_it_draws", () => {
    useWorkspace.setState({ threads: { t1: thread() }, pendingApprovals: [request()], agentsRoleFilter: filter });
    store().showWaiting(waitingItems(store())[0]!);
    expect(store().surface).toBe("agents");
    expect(store().agentsRoleFilter).toBeNull();

    useWorkspace.setState({ threads: { t1: thread({ role: coder }) }, agentsRoleFilter: filter });
    store().showWaiting(waitingItems(store())[0]!);
    expect(store().agentsRoleFilter).toEqual(filter);
  });

  it("puts_no_sheet_aside_for_a_request_that_agents_does_not_draw", () => {
    const held = request({ thread_id: null });
    useWorkspace.setState({ surface: "agents", pendingApprovals: [held], deferredApprovalId: "r1" });
    expect(deferralTarget(store(), held)).toBe("queue");
    expect(approvalSheetOpen(store())).toBe(false);
    store().setAgentsRoleFilter(filter);
    expect(deferralTarget(store(), held)).toBeNull();
    expect(approvalSheetOpen(store())).toBe(true);
  });
});

describe("the message box that is off", () => {
  beforeEach(() => {
    useExtras.setState({ now: without("screen:messageBox") });
    useWorkspace.setState({ activeThreadId: "t1", composerDrafts: {}, queuedPrompts: {}, stagedAttachments: [] });
  });

  it("a_letter_arrives_with_the_message_box_off", async () => {
    vi.spyOn(api, "agentLetters").mockResolvedValue([
      { id: 1, thread_id: "t1", to: "claude-1", author: "Codex", text: "Tests pass.", at: "", sending: false, unsure: false },
    ]);
    useWorkspace.setState({ threads: { t1: thread() } });
    render(<Composer />);
    const letters = within(await screen.findByRole("region", { name: "Messages from other agents" }));
    expect(letters.getByText("Tests pass.")).toBeTruthy();
    expect(letters.getByRole("button", { name: "Send" })).toBeTruthy();
    expect(screen.queryByTestId("composer")).toBeNull();
  });

  it("a_held_prompt_is_shown_and_is_sent_when_the_turn_ends", async () => {
    const info = (turn_active: boolean) =>
      ({ thread_id: "t1", running: true, accepts_input: true, turn_active, metadata: { modes: [] } }) as unknown as api.ThreadInfo;
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(false));
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    useWorkspace.setState({
      threads: { t1: thread({ state: "executing", info: info(true) }) },
      queuedPrompts: { t1: [{ id: "q", text: "then run the tests", attachments: [] }] },
    });
    render(<Composer />);
    expect(screen.queryByTestId("composer")).toBeNull();
    expect(screen.getByTestId("composer-queued-prompt").textContent).toBe("then run the tests");
    expect(screen.getByTestId("composer-queued-cancel")).toBeTruthy();
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByTestId("composer-queue")).toBeNull());
  });

  it("is_drawn_while_it_holds_words_or_an_attachment_that_nobody_could_see_otherwise", () => {
    useWorkspace.setState({ threads: { t1: thread() }, composerDrafts: { t1: "half a thought" } });
    render(<Composer />);
    expect(screen.getByTestId("composer")).toBeTruthy();
    act(() => store().setComposerDraft("t1", ""));
    expect(screen.queryByTestId("composer")).toBeNull();
  });
});

describe("Settings, This project", () => {
  // Asked of each agent's own program, so a test that is not about it gets none.
  beforeEach(() => void vi.spyOn(api, "projectExtrasAgents").mockResolvedValue([]));

  it("names_the_folder_the_four_screens_and_the_three_services_and_sends_one_change_with_the_folder_that_is_shown", async () => {
    useExtras.setState({ now: without("screen:board") });
    const get = host();
    const set = vi.spyOn(api, "projectExtrasSet").mockResolvedValue(without());
    render(<ExtrasSection />);
    expect(screen.getByText("/work/shop")).toBeTruthy();
    const switches = screen.getAllByRole("switch");
    expect(switches.map((one) => [one.getAttribute("aria-label"), one.getAttribute("aria-checked")])).toEqual([
      ["Board", "false"],
      ["Agents", "true"],
      ["Review", "true"],
      ["Message box", "true"],
      ["Slack", "true"],
      ["GitHub", "true"],
      ["SCF", "true"],
    ]);
    fireEvent.click(switches[0]!);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(set).toHaveBeenCalledExactlyOnceWith("/work/shop", "screen:board", true);
    expect(screen.getByRole("switch", { name: "Board" }).getAttribute("aria-checked")).toBe("true");
  });

  it("says_why_a_change_was_refused_and_when_there_is_nothing_to_switch_or_to_read", async () => {
    useExtras.setState({ now: { ...without(), readable: false } });
    host();
    const said = vi.fn();
    useWorkspace.setState({ pushNotice: said });
    vi.spyOn(api, "projectExtrasSet").mockRejectedValue({ code: "project_changed", message: "Another project was opened." });
    render(<ExtrasSection />);
    expect(document.body.textContent).toContain("could not be read, so every screen is on");
    expect(document.body.textContent).toContain("so Tervin asks none of these");
    fireEvent.click(screen.getByRole("switch", { name: "Agents" }));
    await waitFor(() => expect(said).toHaveBeenCalledWith(expect.stringContaining("Another project was opened.")));
    act(() => useExtras.setState({ now: { ...without(), project: null } }));
    expect(screen.queryAllByRole("switch")).toEqual([]);
    expect(document.body.textContent).toContain("No project is open");
  });

  it("says_what_the_three_services_cover_and_switches_one_for_the_folder_that_is_shown", async () => {
    useExtras.setState({ now: without("service:slack") });
    host();
    const set = vi.spyOn(api, "projectExtrasSet").mockResolvedValue(without());
    render(<ExtrasSection />);
    const said = document.body.textContent;
    expect(said).toContain("It covers these three and nothing else.");
    expect(said).toContain("That includes an agent waiting for your answer.");
    expect(said).toContain("has to be sent or given back first");
    expect(said).not.toMatch(/nothing (is sent|leaves)/i);
    expect(screen.getByRole("switch", { name: "Slack" }).getAttribute("aria-checked")).toBe("false");
    await act(async () => fireEvent.click(screen.getByRole("switch", { name: "SCF" })));
    expect(set).toHaveBeenCalledExactlyOnceWith("/work/shop", "service:scf", false);
  });

  const row = (over: Partial<api.AgentSwitch>): api.AgentSwitch => ({
    id: "plugin:claude:orbit@q", name: "orbit", from: "q", on: true, fixed: null, seen: null, ...over,
  });
  const group = (over: Partial<api.AgentSwitches>): api.AgentSwitches => ({
    host: "claude", kind: "plugin", rows: [row({})], problem: null, ...over,
  });

  it("tells_what_is_asked_from_what_was_loaded_and_from_what_cannot_be_told", async () => {
    useExtras.setState({ now: without() });
    vi.spyOn(api, "projectExtrasAgents").mockResolvedValue([
      group({
        rows: [
          row({ on: false, seen: true }),
          row({ id: "plugin:claude:stack@s", name: "stack", from: "s", seen: false }),
          row({ id: "plugin:claude:twin@a", name: "twin", from: "a" }),
          row({ id: "plugin:claude:publish-guard@g", name: "publish-guard", fixed: "kept", seen: true }),
        ],
      }),
      group({
        kind: "mcp",
        problem: "~/.claude.json could not be read",
        rows: [row({ id: "mcp:claude:a.b", name: "a.b", from: null, on: false, fixed: "name" })],
      }),
      group({ host: "codex", rows: [row({ id: "plugin:codex:orbit@q" })] }),
    ]);
    render(<ExtrasSection />);
    const plugins = await screen.findByTestId("extras-claude-plugin");
    expect(plugins.textContent).toContain("3 of 4 on");
    const text = (id: string) => screen.getByTestId(`extra-${id}`).textContent;
    expect(text("plugin:claude:orbit@q")).toContain("loaded at the last start");
    expect(text("plugin:claude:stack@s")).toContain("not loaded at the last start");
    expect(text("plugin:claude:twin@a")).toContain("cannot tell which");
    expect(plugins.textContent).toContain("Always on: publish-guard.");
    expect(within(plugins).queryByRole("switch", { name: "publish-guard", hidden: true })).toBeNull();
    const servers = screen.getByTestId("extras-claude-mcp").textContent;
    expect(servers).toContain("could not be read");
    expect(servers).toContain("No start was seen here");
    expect(servers).toContain("Off, and cannot be switched because of the name: a.b.");
    expect(screen.getByTestId("extras-codex-plugin").textContent).toContain("does not tell Tervin what it loaded");
    expect(document.body.textContent).toContain("Not covered: an agent you start in a terminal");
    // The one plugin two hosts have is two switches, each described by its own sentence.
    const described = screen.getAllByRole("switch", { name: "orbit", hidden: true }).map((one) => one.getAttribute("aria-describedby"));
    expect(new Set(described).size).toBe(2);
  });

  it("moves_a_switch_once_the_host_took_it_and_not_where_it_refused", async () => {
    useExtras.setState({ now: without() });
    host();
    useWorkspace.setState({ pushNotice: vi.fn() });
    const ask = vi.spyOn(api, "projectExtrasAgents").mockResolvedValue([group({})]);
    const set = vi.spyOn(api, "projectExtrasSet").mockRejectedValueOnce({ code: "x", message: "no" }).mockResolvedValue(without());
    render(<ExtrasSection />);
    await screen.findByTestId("extras-claude-plugin");
    const orbit = () => screen.getByRole("switch", { name: "orbit", hidden: true });
    await act(async () => fireEvent.click(orbit()));
    expect(orbit().getAttribute("aria-checked")).toBe("true");
    await act(async () => fireEvent.click(orbit()));
    expect(set).toHaveBeenLastCalledWith("/work/shop", "plugin:claude:orbit@q", false);
    await waitFor(() => expect(orbit().getAttribute("aria-checked")).toBe("false"));
    expect(ask).toHaveBeenCalledOnce();
  });

  it("draws_what_another_window_switched", async () => {
    const tell = events();
    useExtras.setState({ now: without() });
    host();
    const ask = vi.spyOn(api, "projectExtrasAgents").mockResolvedValue([group({})]);
    render(<ExtrasSection />);
    await screen.findByTestId("extras-claude-plugin");
    ask.mockResolvedValue([group({ rows: [row({ on: false })] })]);
    await tell(api.PROJECT_EXTRAS_EVENT);
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "orbit", hidden: true }).getAttribute("aria-checked")).toBe("false"),
    );
  });

  it("says_why_there_is_no_list", async () => {
    useExtras.setState({ now: without() });
    vi.spyOn(api, "projectExtrasAgents").mockRejectedValue(new Error("the reader stopped"));
    render(<ExtrasSection />);
    await waitFor(() => expect(document.body.textContent).toContain("This list may not be complete: the reader stopped"));
  });
});
