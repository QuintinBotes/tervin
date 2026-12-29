/**
 * @vitest-environment jsdom
 *
 * What the host is told of where each pane is, which is what a program's banner says it came
 * from (#151): on a spawn, on a session taken back, after a pane or a tab moves, and never
 * anything a program in the pane wrote.
 *
 * `crates/tervin-app/tests/notification_policy.rs` covers what the banner does with it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace, type Pane } from "./lib/store";

let told: ReturnType<typeof vi.fn>;
let handlers: Map<string, ((payload: unknown) => void)[]>;

const spawned = (id: string) => ({
  pane_id: id,
  shell: "zsh",
  integration_installed: true,
  integration_note: null,
});

async function settle(ticks = 8): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((r) => setTimeout(r, 1));
  });
}

// A terminal's handle outlives its component and is found again by the pane's id, so an id
// used twice would hand one test's shell to the next.
let made = 0;

function pane(cwd: string, over: Partial<Pane> = {}): Pane {
  return {
    id: `pane-${(made += 1)}-${cwd}`,
    title: "Shell",
    cwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    ...over,
  };
}

/** The window's own id for the pane in `cwd`. */
const inDir = (cwd: string) =>
  Object.values(useWorkspace.getState().panes).find((p) => p.cwd === cwd)!.id;

/** The last list the host was given. */
const last = () => told.mock.calls.at(-1)?.[0] as api.PanePlace[];

/** Until the host has been told of this many: a pane is told of once it has a session. */
const toldOf = (count: number) => waitFor(() => expect(last()).toHaveLength(count));

/** The first pane, one opened from an SSH profile beside it, and one in a second tab. */
async function three(): Promise<{ first: string; second: string }> {
  await mountApp();
  await toldOf(1);
  const s = useWorkspace.getState();
  await act(async () =>
    s.splitFocusedPane(
      "row",
      pane("/ssh", { program: "ssh", args: ["box"], remote: true, sshProfile: "box" }),
    ),
  );
  await toldOf(2);
  let second = "";
  await act(async () => {
    second = useWorkspace.getState().addTab();
    useWorkspace.getState().addPane(pane("/other"), second);
  });
  await toldOf(3);
  return { first: useWorkspace.getState().tabs[0]!.id, second };
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
  handlers = new Map();
  told = vi.fn(() => Promise.resolve());
  vi.spyOn(api, "panePlacesSet").mockImplementation(told as typeof api.panePlacesSet);
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    handlers.set(event, [...(handlers.get(event) ?? []), handler as (p: unknown) => void]);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => spawned(`backend-${request.cwd}`));
});

afterEach(cleanup);

describe("where a pane is, as the host is told it", () => {
  it("names_the_tab_and_pane_of_every_session_and_only_the_one_opened_from_an_ssh_profile", async () => {
    await three();

    expect(last()).toEqual([
      { paneId: "backend-.", tab: 1, pane: 1 },
      { paneId: "backend-/ssh", tab: 1, pane: 2, sshProfile: "box" },
      { paneId: "backend-/other", tab: 2, pane: 1 },
    ]);
  });

  it("is_told_again_when_a_tab_or_a_pane_moves_or_closes", async () => {
    const { first, second } = await three();
    await act(async () => useWorkspace.getState().moveTab(first, 1));
    expect(last().map((p) => [p.paneId, p.tab, p.pane])).toEqual([
      ["backend-/other", 1, 1],
      ["backend-.", 2, 1],
      ["backend-/ssh", 2, 2],
    ]);

    await act(async () => useWorkspace.getState().movePaneToTab(inDir("/ssh"), second));
    await settle();
    expect(last().find((p) => p.paneId === "backend-/ssh")).toEqual({
      paneId: "backend-/ssh",
      tab: 1,
      pane: 2,
      sshProfile: "box",
    });

    await act(async () => useWorkspace.getState().removePane(inDir("/other")));
    expect(last().some((p) => p.paneId === "backend-/other")).toBe(false);
    expect(last().find((p) => p.paneId === "backend-/ssh")!.pane).toBe(1);
  });

  it("is_told_of_a_session_taken_back_rather_than_started", async () => {
    vi.spyOn(api, "ptyAttach").mockImplementation(async (id) => ({
      pane_id: id,
      alive: true,
      secure_input: false,
    }));
    await mountApp();
    await toldOf(1);
    await act(async () =>
      useWorkspace
        .getState()
        .splitFocusedPane(
          "row",
          pane("/kept", { attachId: "kept", program: "ssh", remote: true, sshProfile: "box" }),
        ),
    );
    await waitFor(() =>
      expect(last()).toContainEqual({ paneId: "kept", tab: 1, pane: 2, sshProfile: "box" }),
    );
  });

  it("is_told_nothing_a_program_in_the_pane_wrote", async () => {
    await three();
    const before = last();

    await act(async () => {
      for (const paneId of before.map((p) => p.paneId)) {
        for (const h of handlers.get("pane://title") ?? []) h({ paneId, title: "tab 9, prod" });
        for (const h of handlers.get("pane://cwd") ?? []) h({ paneId, cwd: "/prod", host: "prod" });
      }
    });
    await settle();

    expect(last()).toEqual(before);
    expect(JSON.stringify(told.mock.calls)).not.toContain("prod");
  });
});
