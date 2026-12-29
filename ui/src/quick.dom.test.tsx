/**
 * @vitest-environment jsdom
 *
 * The quick terminal's window, mounted the way `quick.html` mounts it.
 *
 * `App` is replaced by a module that throws when it is evaluated, so the first test is a
 * claim about the whole import graph rather than about one file's import lines: if
 * anything reachable from `quick.tsx` imports `App`, the import below fails. That is the
 * defect this window exists to avoid. A second `App` would subscribe to every trigger,
 * `ctl open-tab` and the session flush, and act on each a second time.
 *
 * The host is stubbed at `api.on`, `ptySpawn` and `environment`, which is the IPC boundary.
 * Whether the real window appears over another application is not observed here.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "./lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "./lib/store";
import { t } from "./lib/strings";

vi.mock("./App", () => {
  throw new Error("the quick terminal's window imported App");
});

type Handler = (payload: unknown) => void;
let listeners: Map<string, Handler[]>;
let spawned: api.SpawnRequest[];

beforeAll(() => {
  // What jsdom lacks and a pane needs, as `app.harness.tsx` supplies it. Not imported from
  // there, because the harness imports `App`.
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  (window as unknown as { matchMedia: unknown }).matchMedia = (media: string) => ({
    media,
    matches: false,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
  localStorage.setItem("tervin.renderer.force", "dom");
});

beforeEach(() => {
  listeners = new Map();
  spawned = [];
  useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null, bootstrapped: false, appearance: DEFAULT_APPEARANCE });
  vi.spyOn(api, "on").mockImplementation(async (event, handler) => {
    listeners.set(event, [...(listeners.get(event) ?? []), handler as Handler]);
    return () => {};
  });
  vi.spyOn(api, "environment").mockImplementation(
    async () => ({ home: "/Users/someone" }) as api.ShellEnvironment,
  );
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    spawned.push(request);
    return {
      pane_id: "backend-quick",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
});

afterEach(cleanup);

/** Drain timers and frame callbacks until `until` holds, or give up after a ceiling. */
async function settle(until: () => boolean): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 3000 && !until(); i++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  });
}

function emit(event: string, payload: unknown): void {
  act(() => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
}

async function mountQuick(): Promise<string> {
  const { QuickTerminal } = await import("./quick");
  render(<QuickTerminal />);
  // Two waits, because React renders an update made inside `act` when that `act` ends: the
  // pane is put in the store by the first, and mounted and spawned after it.
  await settle(() => Object.keys(useWorkspace.getState().panes).length > 0);
  await settle(() => spawned.length > 0);
  const [paneId] = Object.keys(useWorkspace.getState().panes);
  if (paneId === undefined) throw new Error("the quick window put no pane in the store");
  return paneId;
}

describe("the quick terminal's window", () => {
  it("a_setting_changed_in_a_workspace_window_or_in_settings_toml_is_in_force_here", async () => {
    let fontSize = 13;
    vi.spyOn(api, "settingsGet").mockImplementation(async (key) =>
      key === "appearance" ? JSON.stringify({ theme: "dark", fontSize }) : null,
    );
    await mountQuick();
    fontSize = 16;
    emit(api.SETTING_CHANGED_EVENT, { key: "appearance", emptiesPasteHistory: false });
    await settle(() => useWorkspace.getState().appearance.fontSize === 16);
    expect(useWorkspace.getState().appearance.fontSize).toBe(16);
    fontSize = 18;
    emit("config://reloaded", { file: "settings", applied: true, path: "", notice: null, recorder: "main" });
    await settle(() => useWorkspace.getState().appearance.fontSize === 18);
    expect(useWorkspace.getState().appearance.fontSize).toBe(18);
  });

  it("the_quick_window_mounts_one_pane_and_no_app", async () => {
    await mountQuick();

    expect(spawned).toHaveLength(1);
    // Home, not the workspace's project: the chord is pressed from any application.
    expect(spawned[0]?.cwd).toBe("/Users/someone");
    const state = useWorkspace.getState();
    expect(Object.keys(state.panes)).toHaveLength(1);
    // No tab, so the store's focus-follower never moves the workspace's project root,
    // and never bootstrapped, so `saveSession` refuses to write over the workspace's.
    expect(state.tabs).toEqual([]);
    expect(state.bootstrapped).toBe(false);
  });

  it("a_file_link_offers_no_split_in_a_window_that_has_no_tab_to_split", async () => {
    let say!: (bytes: Uint8Array) => void;
    vi.mocked(api.ptySpawn).mockImplementation(async (request, out) => {
      spawned.push(request);
      say = out;
      return { pane_id: "backend-quick", shell: "zsh", integration_installed: true, integration_note: null };
    });
    const paneId = await mountQuick();
    const { selectAllInPane, serialisePane } = await import("./components/TerminalPane");
    act(() => say(new TextEncoder().encode("/Users/someone/notes.md:3")));
    await settle(() => serialisePane(paneId)?.includes("notes.md:3") ?? false);
    act(() => void selectAllInPane(paneId));
    fireEvent.contextMenu(document.querySelector(".terminal-surface")!);
    expect(screen.getByText(t("pane.link.openInEditor"))).toBeTruthy();
    expect(screen.queryByText(t("viewer.split"))).toBeNull();
  });

  it("it_answers_only_its_own_panes_events", async () => {
    const paneId = await mountQuick();
    await settle(() => listeners.has("pane://title"));

    // A pane in the workspace window naming itself reaches this webview too, since the
    // host broadcasts to every window. It must not rename this pane.
    emit("pane://title", { paneId: "backend-in-the-workspace", title: "vim notes.md" });
    expect(useWorkspace.getState().panes[paneId]?.oscTitle).toBeUndefined();

    emit("pane://title", { paneId: "backend-quick", title: "htop" });
    expect(useWorkspace.getState().panes[paneId]?.oscTitle).toBe("htop");
  });

  it("a_question_in_the_pane_is_told_to_the_host_and_so_is_its_answer", async () => {
    const told: boolean[] = [];
    vi.spyOn(api, "quickTerminalHold").mockImplementation(async (open) => void told.push(open));
    await mountQuick();
    await settle(() => listeners.has("pane://title"));
    expect(told).toEqual([false]);

    // Two lines into a program that did not ask for bracketed paste: the pane asks first.
    const input = document.querySelector(".xterm-helper-textarea")!;
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(paste, { clipboardData: { getData: () => "ls\nrm -rf build\n" } });
    act(() => void input.dispatchEvent(paste));
    const dialog = document.querySelector('[role="dialog"][aria-label="Confirm paste"]');
    expect(dialog).not.toBeNull();
    expect(told).toEqual([false, true]);

    act(() => void (dialog as HTMLElement).click());
    expect(told).toEqual([false, true, false]);

    // The question before a covered value is copied is this window's too.
    act(() => useWorkspace.getState().setPendingCopy(() => useWorkspace.getState().setPendingCopy(null)));
    expect(told).toEqual([false, true, false, true]);
    act(() => useWorkspace.getState().pendingCopy!(false));
    expect(told).toEqual([false, true, false, true, false]);
  });

  it("a_trigger_fires_once_with_the_quick_window_open", async () => {
    await mountQuick();
    await settle(() => listeners.has("pane://title"));

    // The workspace window's `App` is the one listener for each of these. One here as
    // well would run a trigger's commands twice, open a `ctl open-tab` tab in a window
    // with no tabs, and flush a one-pane session over the workspace's.
    for (const event of [api.TRIGGER_FIRED_EVENT, api.CTL_OPEN_TAB_EVENT, api.WINDOW_HIDDEN_EVENT]) {
      expect(listeners.has(event), event).toBe(false);
    }
    // And the guard on the guard: the pane did subscribe, so an empty map is not what
    // made the line above pass.
    expect(listeners.size).toBeGreaterThan(0);
  });
});
