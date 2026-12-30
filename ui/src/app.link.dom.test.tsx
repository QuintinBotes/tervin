/**
 * @vitest-environment jsdom
 *
 * What the window does when a `tervin://` link named something.
 *
 * Slice 18.5. Everything a link is *allowed* to cause is the host's and is asserted
 * against the real parser in `crates/tervin-app/tests/url_scheme.rs` — the verbs, the
 * refusals, the containment check, the fact that nothing on that path can start a
 * process. What is left for the window is the half that was missing for a while and is
 * invisible when it is: the host emits `link://opened` and, without a subscriber, a
 * project link left the two halves of the application describing different projects —
 * `@path` completion and triggers resolving against the new root while the identity
 * button, Review and the Blocks list still drew the old one — and a Thread link did
 * nothing at all beyond raising the window.
 *
 * The refreshes are the claim rather than the subscription, which is why each one is
 * counted. A handler that subscribed and re-read nothing would pass any assertion about
 * the event having been heard.
 *
 * The second describe is the same counting one level down. Slice 36.2 moved what the
 * handler does *after* the event into `adoptProject`, which the picker and a followed
 * `cd` also take, so the caches a new project rebuilds are decided in one place; the
 * counts above go on asserting that this route still reaches all of them.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { storedPage } from "./storedpage.harness";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";
import { SETTINGS_SECTIONS, groupsOf } from "./surfaces/settings/useSettings";

/** Every handler currently subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;
/** How many times each host call the four refreshes make was asked. */
let calls: Record<string, number>;

/** The Thread a link names, as `thread_events` serves its record. */
const RECORDED_EVENTS = [
  {
    id: "evt-1",
    thread_id: "thr_recorded",
    ts: "2026-01-01T00:00:00Z",
    agent: { runtime_id: "claude-code", profile_id: "claude-code", tier: "structured" },
    summary: "Thread started",
    payload: { type: "thread.started" },
    links: [],
  },
  {
    id: "evt-2",
    thread_id: "thr_recorded",
    ts: "2026-01-01T00:00:01Z",
    agent: { runtime_id: "claude-code", profile_id: "claude-code", tier: "structured" },
    summary: "Rewrite the OSC scanner",
    payload: { type: "user.prompted", text: "Rewrite the OSC scanner" },
    links: [],
  },
] as unknown as api.TervinEvent[];

function count(name: string): number {
  return calls[name] ?? 0;
}

function backend(): void {
  listeners = new Map();
  calls = {};

  const counted = <T,>(name: string, answer: T) => async () => {
    calls[name] = count(name) + 1;
    return answer;
  };

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  // The four the link path has to make, each answering something a surface draws.
  vi.spyOn(api, "environment").mockImplementation(
    counted("environment", {
      shell: "/bin/zsh",
      project_root: "/tmp/linked-project",
      notices: [],
    } as unknown as api.ShellEnvironment),
  );
  vi.spyOn(api, "gitStatus").mockImplementation(counted("gitStatus", null));
  vi.spyOn(api, "blocksQuery").mockImplementation(counted("blocksQuery", []));
  vi.spyOn(api, "workspaceDir").mockImplementation(
    counted("workspaceDir", null as unknown as api.WorkspaceDirectory),
  );

  vi.spyOn(api, "threadEvents").mockImplementation(
    counted("threadEvents", storedPage(RECORDED_EVENTS)),
  );

  vi.spyOn(api, "agentsOverview").mockResolvedValue({
    profiles: [],
    default_profile: null,
    launch_options: {},
    tiers: {}, model_selection: {},
    profiles_path: "/tmp/agents.toml",
    mcp_path: "/tmp/mcp.json",
  });
  vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
    discovered: [],
    import_candidates: [],
  });
  vi.spyOn(api, "rulesPending").mockResolvedValue([]);
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
}

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await act(async () => {
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

beforeAll(() => {
  installBrowserGaps();
  // jsdom has no layout, so it implements none of this. The Thread timeline scrolls to
  // its end on every change, which is the first thing a link-opened Thread does.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a request held for a person", () => {
  const held: api.ApprovalRequest[] = [{
    id: "req_1", action: "rm -rf build", kind: "command", cwd: "/tmp", host: "local", thread_id: "thr_1",
    actor: "claude-code", reason: "Deletes files", interceptable: true, created_at: new Date().toISOString(),
    risk: { level: "high", categories: [], reasons: [], side_effects: [], matched_rule: null, enforceable: true },
    available_scopes: [{ scope: "once" }],
  }];
  const waiting = () => useWorkspace.getState().pendingApprovals.map((r) => r.id);

  it("a_request_held_before_the_window_listened_is_read_when_it_starts", async () => {
    // Asked only once the window listens, so nothing held in between is missed.
    vi.mocked(api.rulesPending).mockImplementation(async () =>
      listeners.has(api.CTL_REQUESTS_EVENT) ? held : [],
    );
    await mountApp();
    await vi.waitFor(() => expect(waiting()).toEqual(["req_1"]));
  });

  it("a_request_the_host_says_it_holds_is_read_with_no_event_from_the_agent", async () => {
    await mountApp();
    expect(waiting()).toEqual([]);
    vi.mocked(api.rulesPending).mockResolvedValue(held);
    await emit("ctl://requests", { notice: null });
    expect(waiting()).toEqual(["req_1"]);
  });
});

describe("a tervin:// link that arrives while the window is open", () => {
  it("re_reads_every_surface_that_was_describing_the_previous_project", async () => {
    await mountApp();
    const before = {
      environment: count("environment"),
      gitStatus: count("gitStatus"),
      blocksQuery: count("blocksQuery"),
      workspaceDir: count("workspaceDir"),
    };

    // The host has already changed the root by the time this arrives — the payload is a
    // report, not a request — so what is asserted is that the window caught up.
    await emit(api.LINK_OPENED_EVENT, {
      kind: "project",
      path: "/tmp/linked-project",
    } satisfies api.LinkOpened);

    // Each one named, because each covers a different surface: the identity button and
    // `@path` completion, Review, the Blocks list, and the committed `.tervin/` listing.
    // A single count would let three of the four go missing.
    expect(count("environment")).toBe(before.environment + 1);
    expect(count("gitStatus")).toBe(before.gitStatus + 1);
    expect(count("blocksQuery")).toBe(before.blocksQuery + 1);
    expect(count("workspaceDir")).toBe(before.workspaceDir + 1);
    expect(useWorkspace.getState().environment?.project_root).toBe("/tmp/linked-project");
  });

  it("opens_a_thread_from_the_event_store_and_shows_it", async () => {
    await mountApp();
    expect(useWorkspace.getState().activeThreadId).toBeNull();

    await emit(api.LINK_OPENED_EVENT, {
      kind: "thread",
      threadId: "thr_recorded",
    } satisfies api.LinkOpened);

    // Read out of the event store rather than found in memory: a link naming a Thread
    // that ended weeks ago is the reason to have a link to one at all.
    expect(count("threadEvents")).toBe(1);
    const s = useWorkspace.getState();
    expect(s.activeThreadId).toBe("thr_recorded");
    expect(s.surface).toBe("agents");
    expect(s.threads["thr_recorded"]?.events).toHaveLength(RECORDED_EVENTS.length);
  });

  it("starts_nothing_when_it_opens_a_thread_whose_session_has_ended", async () => {
    // The one thing this whole slice exists to make impossible, asserted from the
    // window's side as well as the host's: a link opens a record. It does not spawn, and
    // it does not resume — the Thread comes back with no session behind it, which is
    // what stops the composer offering to continue it.
    const spawn = vi.spyOn(api, "threadStart");
    await mountApp();

    await emit(api.LINK_OPENED_EVENT, {
      kind: "thread",
      threadId: "thr_recorded",
    } satisfies api.LinkOpened);

    expect(spawn).not.toHaveBeenCalled();
    const opened = useWorkspace.getState().threads["thr_recorded"];
    expect(opened?.capabilities).toBeNull();
    expect(opened?.permissions).toBeNull();
  });
});

describe("a tervin:// link to a tab, a layout or a page of Settings (#1003)", () => {
  /** What the host holds for this window, taken one at a time. */
  let held: api.LinkOpened[];
  const LAYOUT = {
    version: 1,
    savedAt: "",
    tabs: [{ title: "API", tree: JSON.stringify({ type: "leaf", paneId: "a" }), activePaneId: "a" }],
    panes: [{ id: "a", title: "API", cwd: "/w/api", command: "make serve" }],
    activeTabIndex: 0,
  };
  const waiting = (link: api.LinkOpened) => {
    held.push(link);
    return emit(api.LINK_WAITING_EVENT, null);
  };
  const store = () => useWorkspace.getState();

  beforeEach(() => {
    held = [];
    vi.spyOn(api, "linkNext").mockImplementation(async () => held.shift() ?? null);
    vi.spyOn(api, "workspaceList").mockResolvedValue([["layout:1", "Work day"]]);
    vi.spyOn(api, "workspaceLoad").mockImplementation(async (id) => (id === "layout:1" ? JSON.stringify(LAYOUT) : null));
    vi.spyOn(api, "templateFill").mockResolvedValue({ commands: ["make serve"], folder: null, worktree: null });
    vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined as never);
  });

  it("a_tab_is_a_plain_shell_also_when_the_default_profile_starts_an_agent", async () => {
    await mountApp();
    act(() =>
      useWorkspace.setState({
        terminalProfiles: {
          default_profile: "agent",
          profiles: [{ id: "agent", name: "Agent", program: "claude", args: ["--go"], env: {}, cwd: null }],
        } as never,
      }),
    );
    await waiting({ kind: "tab", path: "/w/linked" });
    const pane = Object.values(store().panes).find((p) => p.cwd === "/w/linked")!;
    expect(pane).toBeDefined();
    expect(pane.program ?? null).toBeNull();
    expect(pane.args).toBeUndefined();
  });

  it("a_link_that_is_slow_to_show_is_not_overtaken_by_the_next", async () => {
    await mountApp();
    let answer: () => void = () => {};
    vi.spyOn(store(), "openStoredThread").mockReturnValue(new Promise<void>((done) => (answer = done)));
    await waiting({ kind: "thread", threadId: "thr_recorded" });
    await waiting({ kind: "settings", page: "keys" });
    expect(store().surface).not.toBe("settings");
    await act(async () => answer());
    await vi.waitFor(() => expect(store().surface).toBe("settings"));
  });

  it("a_dialog_a_surface_keeps_to_itself_holds_a_link_back_too", async () => {
    await mountApp();
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    const tabs = store().tabs.length;
    await waiting({ kind: "tab", path: "/w/linked" });
    dialog.remove();
    expect(store().tabs).toHaveLength(tabs);
    expect(store().notices.join()).toContain("A link was not opened");
  });

  it("the_press_opens_the_layout_and_offers_its_command_without_running_it", async () => {
    const view = await mountApp();
    let fill: (answer: api.TemplateFilled) => void = () => {};
    vi.mocked(api.templateFill).mockReturnValue(new Promise((done) => (fill = done)));
    await waiting({ kind: "layout", layoutId: "layout:1" });
    const sheet = await view.findByTestId("tab-template");
    // While it is read there is no button for a held key to turn into Open.
    expect(view.queryByTestId("template-go")).toBeNull();
    await act(async () => fill({ commands: ["make serve"], folder: null, worktree: null }));
    expect(sheet.textContent).toContain("Not run");
    const go = view.getByTestId("template-go");
    expect(go.textContent).toBe("Open");
    await act(async () => go.click());
    expect(Object.values(store().panes).find((p) => p.cwd === "/w/api")?.pendingCommand).toBe("make serve");
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("a_link_tervin_was_launched_with_is_shown_once_the_window_is_ready", async () => {
    held.push({ kind: "tab", path: "/w/linked" });
    await mountApp();
    await vi.waitFor(() => expect(Object.values(store().panes).map((p) => p.cwd)).toContain("/w/linked"));
    // Beside what the window opened with, and not in its place.
    expect(store().tabs).toHaveLength(2);
    expect(store().surface).toBe("terminal");
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("a_layout_with_no_question_is_still_shown_whole_and_opens_only_on_the_press", async () => {
    const view = await mountApp();
    const before = Object.keys(store().panes);
    await waiting({ kind: "layout", layoutId: "layout:1" });
    const sheet = await view.findByTestId("tab-template");
    await vi.waitFor(() => expect(sheet.textContent).toContain("make serve"));
    expect(sheet.textContent).toContain("/w/api");
    expect(Object.keys(store().panes)).toEqual(before);
    // A Return typed as the sheet appears must not be the press.
    await vi.waitFor(() => expect(sheet.contains(document.activeElement)).toBe(true));
    expect(document.activeElement?.textContent).toBe("Cancel");
    await act(async () => (document.activeElement as HTMLElement).click());
    expect(store().tabTemplate).toBeNull();
    expect(Object.keys(store().panes)).toEqual(before);
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("a_link_never_changes_a_sheet_that_is_already_open", async () => {
    await mountApp();
    const open = { ...LAYOUT, id: "layout:2", name: "Being read" };
    act(() => useWorkspace.setState({ tabTemplate: open }));
    await waiting({ kind: "layout", layoutId: "layout:1" });
    expect(store().tabTemplate).toBe(open);
    expect(store().notices.join()).toContain("A link was not opened");
  });

  it("a_settings_link_shows_the_group_it_names_and_changes_nothing", async () => {
    const write = vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
    const view = await mountApp();
    write.mockClear();
    await waiting({ kind: "settings", page: "keys" });
    // Settings is fetched when it is opened, which took a loaded runner more than the default second.
    const row = await view.findByTestId("settings-nav-keys", {}, { timeout: 30_000 });
    await vi.waitFor(() => expect(row.getAttribute("aria-expanded")).toBe("true"));
    expect(row.closest("details")?.open).toBe(true);
    expect(store().settingsPage).toBeNull();
    expect(write).not.toHaveBeenCalled();
  });

  it("the_host_accepts_exactly_the_pages_settings_has", () => {
    const host = readFileSync(join(process.cwd(), "crates/tervin-app/src/commands.rs"), "utf8");
    const list = host.match(/pub const SETTINGS_PAGES: &\[&str\] = &\[([\s\S]*?)\];/)![1]!;
    const pages = SETTINGS_SECTIONS.flatMap(({ id }) => [id, ...groupsOf(id).map((group) => group.id)]);
    expect([...list.matchAll(/"(\w+)"/g)].map((m) => m[1]).sort()).toEqual([...pages].sort());
  });
});

describe("the one adoption path every route into a new project takes", () => {
  it("rebuilds_git_blocks_and_the_dot_tervin_listing_for_the_root_it_was_handed", async () => {
    // The counts above are the claim about the link handler; this is the claim about
    // what it delegates to. `chooseProject`, that handler and — slice 36.3 — a pane
    // whose cwd left the project all arrive at a root the host has already moved to,
    // and the set of caches rebuilt afterwards decides which directory the surfaces
    // then describe. Three copies of that list is three chances for one to fall a
    // cache behind.
    await mountApp();
    const before = {
      environment: count("environment"),
      gitStatus: count("gitStatus"),
      blocksQuery: count("blocksQuery"),
      workspaceDir: count("workspaceDir"),
    };

    await act(async () => {
      await useWorkspace.getState().adoptProject("/tmp/adopted-project");
    });

    expect(count("gitStatus")).toBe(before.gitStatus + 1);
    expect(count("blocksQuery")).toBe(before.blocksQuery + 1);
    expect(count("workspaceDir")).toBe(before.workspaceDir + 1);
    // Not re-read, and that is the decision rather than an omission: `environment` stats
    // the shell-integration files for four shells, resolves a completion driver over the
    // search path and reads the supervisor, and a directory change moved none of it. The
    // two callers that can come back with a new notice ask for it themselves, first.
    expect(count("environment")).toBe(before.environment);
    // The path it was handed — the mocked environment answers `/tmp/linked-project`, so
    // this fails if the root is read back out of a snapshot instead. Following a `cd`
    // has no snapshot to read it from.
    expect(useWorkspace.getState().environment?.project_root).toBe("/tmp/adopted-project");
  });

  it("invents_no_environment_when_the_first_read_has_not_landed", async () => {
    // Adoption can beat the startup read: nothing mounted here, so there is no snapshot
    // to patch. The root is the only field this knows, and hanging it off a fabricated
    // shell, supervisor and integration list would be Tervin describing a machine it has
    // not asked about yet. Left absent instead — the read in flight brings the host's own
    // root, which is already this one — and the caches are rebuilt regardless.
    await act(async () => {
      await useWorkspace.getState().adoptProject("/tmp/adopted-project");
    });

    expect(useWorkspace.getState().environment ?? null).toBeNull();
    expect(count("gitStatus")).toBe(1);
    expect(count("blocksQuery")).toBe(1);
    expect(count("workspaceDir")).toBe(1);
  });
});
