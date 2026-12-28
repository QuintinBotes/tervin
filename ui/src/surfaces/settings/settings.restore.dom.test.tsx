/**
 * @vitest-environment jsdom
 *
 * Switching *Reopen last session* off deletes what it saved, which is plain text on this
 * machine, so what Settings says about that delete is what the host answered (#437).
 *
 * The real surface and the real store's saves; the four calls that reach the database are the
 * boundary.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { leaf } from "../../lib/panes";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane } from "../../lib/store";
import { t } from "../../lib/strings";
import { SettingsSurface } from "./SettingsSurface";
import { mergeLikeTheHost } from "../../settingsrows.harness";

/** Every write that reached the host, in order: a clear, or a pane's output. */
let writes: string[];

const PANE: Pane = {
  id: "pane_1",
  title: "Shell",
  cwd: "/fixture",
  threadId: null,
  exited: false,
  exitCode: null,
  bell: false,
};

/** A promise a test answers when it chooses. */
function answer<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const DELETED = t("settings.notice.sessionDeleted");
const notices = () => useWorkspace.getState().notices;
const save = () => useWorkspace.getState().saveSession(() => "output");

function mountSettings() {
  render(<SettingsSurface />);
}

const press = (name: string) => fireEvent.click(screen.getByRole("switch", { name }));
const switchOff = () => act(() => void press("Reopening the last session"));
const switchOn = () => act(() => void press("Starting with one empty pane"));

beforeEach(() => {
  writes = [];
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);
  vi.spyOn(api, "workspaceList").mockResolvedValue([]);
  vi.spyOn(api, "workspaceDelete").mockResolvedValue(undefined);
  vi.spyOn(api, "scrollbackSave").mockImplementation(async (key) => void writes.push(`save ${key}`));
  vi.spyOn(api, "scrollbackRetain").mockImplementation(async (keys) => {
    if (keys.length === 0) writes.push("clear");
    return 1;
  });
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    bootstrapped: true,
    notices: [],
    panes: { [PANE.id]: PANE },
    tabs: [
      { id: "t1", title: "Shell", titlePinned: false, root: leaf(PANE.id), activePaneId: PANE.id, zoomedPaneId: null },
    ],
    activeTabId: "t1",
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Switching off Reopen last session", () => {
  it("says_the_saved_output_was_deleted_once_the_delete_has_answered_and_not_before", async () => {
    const clear = answer<number>();
    vi.mocked(api.scrollbackRetain).mockReturnValueOnce(clear.promise);
    mountSettings();
    switchOff();

    await waitFor(() => expect(api.scrollbackRetain).toHaveBeenCalledWith([]));
    expect(notices()).not.toContain(DELETED);

    await act(async () => clear.resolve(3));
    await waitFor(() => expect(notices()).toContain(DELETED));
  });

  // #330: the switch is one setting, so a later window's session must not reopen it.
  it("deletes_every_windows_saved_layout_and_leaves_launch_configurations", async () => {
    vi.mocked(api.workspaceList).mockResolvedValue([
      ["last-session", "Last session"],
      ["last-session@main-2", "Last session"],
      ["layout:abc", "Mine"],
    ]);
    mountSettings();
    switchOff();

    await waitFor(() => expect(notices()).toContain(DELETED));
    expect(api.workspaceSave).toHaveBeenCalledWith("last-session", "Last session", "");
    expect(api.workspaceDelete).toHaveBeenCalledTimes(1);
    expect(api.workspaceDelete).toHaveBeenCalledWith("last-session@main-2");
  });

  it("deletes_mains_layout_when_switched_off_in_a_later_window", async () => {
    const internals = { metadata: { currentWebview: { label: "main-2" } } };
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = internals;
    try {
      vi.mocked(api.workspaceList).mockResolvedValue([
        ["last-session", "Last session"],
        ["last-session@main-2", "Last session"],
      ]);
      mountSettings();
      switchOff();

      await waitFor(() => expect(notices()).toContain(DELETED));
      expect(api.workspaceSave).toHaveBeenCalledWith("last-session@main-2", "Last session", "");
      expect(api.workspaceDelete).toHaveBeenCalledWith("last-session");
    } finally {
      delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    }
  });

  it.each([
    ["the output", () => vi.mocked(api.scrollbackRetain).mockRejectedValueOnce({ code: "x", message: "the disk is full" })],
    ["the layout", () => vi.mocked(api.workspaceSave).mockRejectedValueOnce({ code: "x", message: "the disk is full" })],
  ])("says_%s_was_not_deleted_when_the_delete_failed", async (_what, fail) => {
    fail();
    mountSettings();
    switchOff();

    await waitFor(() => expect(notices().join(" ")).toContain("the disk is full"));
    expect(notices().join(" ")).toContain("may still be on this Mac");
    expect(notices()).not.toContain(DELETED);
  });

  it("deletes_nothing_saved_after_it_is_switched_back_on", async () => {
    const clear = answer<number>();
    vi.mocked(api.scrollbackRetain).mockReturnValueOnce(clear.promise);
    mountSettings();
    switchOff();
    await waitFor(() => expect(api.scrollbackRetain).toHaveBeenCalledWith([]));

    switchOn();
    const fresh = save();
    await new Promise((r) => setTimeout(r, 10));
    // The clear is still on its way, and would take this row with it.
    expect(api.scrollbackSave).not.toHaveBeenCalled();

    writes.push("clear answered");
    clear.resolve(1);
    await fresh;
    expect(writes).toEqual(["clear answered", "save pane_1"]);
  });

  it("deletes_after_a_save_that_was_already_on_its_way", async () => {
    // Otherwise that save writes its row after the delete that says everything is gone.
    const row = answer<void>();
    vi.mocked(api.scrollbackSave).mockReturnValueOnce(row.promise);
    mountSettings();
    const early = save();
    await waitFor(() => expect(api.scrollbackSave).toHaveBeenCalled());

    switchOff();
    await new Promise((r) => setTimeout(r, 10));
    expect(writes).toEqual([]);

    row.resolve();
    await early;
    await waitFor(() => expect(notices()).toContain(DELETED));
    expect(writes).toEqual(["clear"]);
  });

  it("sends_a_save_at_once_while_an_earlier_one_is_still_on_its_way", async () => {
    // The last one is sent as the window goes, and a window that has gone sends nothing later.
    const row = answer<void>();
    vi.mocked(api.scrollbackSave).mockReturnValueOnce(row.promise);
    const earlier = save();
    await waitFor(() => expect(api.scrollbackSave).toHaveBeenCalled());
    const last = save();
    expect(api.workspaceSave).toHaveBeenCalledTimes(2);
    row.resolve();
    await Promise.all([earlier, last]);
  });

  it("deletes_nothing_when_it_is_back_on_before_the_delete_is_sent", async () => {
    const row = answer<void>();
    vi.mocked(api.scrollbackSave).mockReturnValueOnce(row.promise);
    mountSettings();
    const early = save();
    await waitFor(() => expect(api.scrollbackSave).toHaveBeenCalled());

    switchOff();
    switchOn();
    row.resolve();
    await early;
    await save();
    expect(writes).toEqual(["save pane_1"]);
    expect(notices()).toEqual([]);
  });

  it("stores_the_switch_as_it_was_last_set_however_slow_the_earlier_write", async () => {
    // Stored the other way round, the next launch reads it as off and deletes what was saved.
    const off = answer<void>();
    const stored: boolean[] = [];
    const record = (json: string) => void stored.push(JSON.parse(json).restoreSession);
    vi.mocked(api.settingsSet)
      .mockImplementationOnce(async (_key, json) => {
        await off.promise;
        record(json);
      })
      .mockImplementationOnce(async (_key, json) => record(json));
    mountSettings();
    switchOff();
    switchOn();
    await new Promise((r) => setTimeout(r, 10));
    off.resolve();
    await waitFor(() => expect(stored).toEqual([false, true]));
  });
});

describe("A switch of Reopen last session that was not stored", () => {
  it.each([
    ["on", false, switchOn],
    ["off", true, switchOff],
  ])("is_said_when_it_was_switched_%s", async (_to, restoreSession, flip) => {
    // #483: switched on and not stored, the next launch reads off and deletes what this
    // window saved meanwhile.
    useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, restoreSession } });
    vi.mocked(api.settingsSet).mockRejectedValue({ code: "x", message: "the disk is full" });
    mountSettings();
    flip();
    await waitFor(() =>
      expect(notices()).toContain(
        t("settings.notice.reopenNotStored", { reason: "the disk is full" }),
      ),
    );
  });

  it("is_not_said_of_a_setting_that_is_not_this_one", async () => {
    vi.mocked(api.settingsSet).mockRejectedValue({ code: "x", message: "the disk is full" });
    await act(async () => useWorkspace.getState().setAppearance({ fontSize: 15, restoreSession: true }));
    expect(api.settingsSet).toHaveBeenCalled();
    expect(notices()).toEqual([]);
  });
});
