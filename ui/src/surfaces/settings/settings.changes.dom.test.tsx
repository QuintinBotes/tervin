/**
 * @vitest-environment jsdom
 *
 * The settings history (#926), through the real store and the section Settings draws. The
 * host is the one thing faked: `settings_get` and `settings_set` over a map.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import * as api from "../../lib/api";
import { DEFAULT_BINDINGS } from "../../lib/keymap";
import { ONE_ADJUSTMENT_MS, SETTINGS_HISTORY_CAP } from "../../lib/settingshistory";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { ChangesSection } from "./changes";
import { mergeLikeTheHost } from "../../settingsrows.harness";

const rows = new Map<string, string>();
const store = () => useWorkspace.getState();
const history = () => store().settingsHistory!;
/** Past the window in which two steps of one slider are one change. */
const later = () => vi.setSystemTime(Date.now() + ONE_ADJUSTMENT_MS);
const items = () => screen.queryAllByTestId("settings-change");
const press = (row: HTMLElement) => fireEvent.click(within(row).getByRole("button"));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T09:00:00Z") });
  rows.clear();
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => rows.get(key) ?? null);
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => void rows.set(key, value));
  vi.spyOn(api, "systemAppearance").mockResolvedValue("dark");
  useWorkspace.setState({
    settingsHistory: null,
    appearance: DEFAULT_APPEARANCE,
    disclosure: "standard",
    keybindings: {},
    customKeybindings: [],
    notices: [],
  });
  await store().loadAppearance();
});

afterEach(async () => {
  cleanup();
  // The writes queue behind one another, so the last of them would land in the next test's rows.
  await new Promise((done) => setTimeout(done));
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the settings history", () => {
  it("lists_a_change_with_its_before_after_and_time_and_puts_it_back_as_a_change", () => {
    act(() => store().setAppearance({ copyOnSelect: !DEFAULT_APPEARANCE.copyOnSelect }));
    render(<ChangesSection />);
    const [was, became] = DEFAULT_APPEARANCE.copyOnSelect ? ["On", "Off"] : ["Off", "On"];
    expect(items()).toHaveLength(1);
    expect(items()[0]!.textContent).toContain("Copy on select");
    expect(items()[0]!.textContent).toContain(`${was} to ${became}`);
    expect(items()[0]!.querySelector("time")!.dateTime).toBe("2026-12-26T09:00:00.000Z");

    press(items()[0]!);
    expect(store().appearance.copyOnSelect).toBe(DEFAULT_APPEARANCE.copyOnSelect);
    expect(items()).toHaveLength(2);
    expect(items()[0]!.textContent).toContain(`${became} to ${was}`);
    // The pressed button is gone from its row, so the keyboard is on the sentence instead.
    expect(document.activeElement).toBe(screen.getByRole("status"));
    expect(screen.getByRole("status").textContent).toBe(`Copy on select is back to ${was}.`);
  });

  it("puts_back_a_readout_the_disclosure_level_and_a_shortcut_through_their_own_rows", async () => {
    const free = "mod+shift+alt+f9";
    act(() => {
      store().setAppearance({ readouts: { ...store().appearance.readouts, cost: true } });
      store().setDisclosure("expert");
      store().setKeybinding("palette.open", free);
      // Changed after the cost was: putting the cost back must leave it alone.
      store().setAppearance({ readouts: { ...store().appearance.readouts, load: true } });
    });
    render(<ChangesSection />);
    for (const name of ["Cost", "How much Tervin explains", "Shortcut:"]) {
      press(items().find((row) => row.textContent!.startsWith(name))!);
    }
    expect(store().appearance.readouts).toEqual({ tokens: false, cost: false, load: true, versions: false });
    expect(store().disclosure).toBe("standard");
    // Removed rather than written as today's default, as Reset does.
    expect("palette.open" in store().keybindings).toBe(false);
    await vi.waitFor(() => expect(rows.get("keybindings")).toBe("{}"));
    expect(rows.get("disclosureLevel")).toBe("standard");
  });

  it("does_not_overwrite_a_setting_that_changed_since", () => {
    act(() => store().setAppearance({ cursorStyle: "bar" }));
    render(<ChangesSection />);
    const button = within(items()[0]!).getByRole("button");
    later();
    act(() => store().setAppearance({ cursorStyle: "underline" }));
    expect(button.isConnected).toBe(false);
    const old = items()[1]!;
    expect(within(old).queryByRole("button")).toBeNull();
    expect(old.textContent).toContain("Changed again since. It is now underline.");
    expect(store().appearance.cursorStyle).toBe("underline");
  });

  it("reads_the_setting_again_at_the_press_and_says_it_moved", () => {
    act(() => store().setAppearance({ cursorStyle: "bar" }));
    render(<ChangesSection />);
    const button = within(items()[0]!).getByRole("button");
    const drawn = store();
    vi.spyOn(useWorkspace, "getState").mockReturnValue({
      ...drawn,
      appearance: { ...drawn.appearance, cursorStyle: "underline" },
      setAppearance: () => {
        throw new Error("wrote over a newer value");
      },
    });
    fireEvent.click(button);
    expect(screen.getByRole("status").textContent).toContain("has changed again since, to underline");
  });

  it("does_not_take_a_chord_from_the_action_that_has_it_now", () => {
    const chord = DEFAULT_BINDINGS.find((b) => b.id === "palette.open")!.keys;
    act(() => {
      store().setKeybinding("palette.open", "mod+shift+alt+f9");
      store().setKeybinding("pane.new", chord);
    });
    render(<ChangesSection />);
    press(items().find((row) => /f9/i.test(row.textContent!))!);
    expect(store().keybindings).toEqual({ "palette.open": "mod+shift+alt+f9", "pane.new": chord });
    expect(screen.getByRole("status").textContent).toContain("Nothing was changed.");
  });

  it("does_not_put_back_a_palette_that_is_gone", () => {
    act(() => useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, themeId: "deleted" } }));
    act(() => store().setAppearance({ themeId: DEFAULT_APPEARANCE.themeId }));
    render(<ChangesSection />);
    press(items()[0]!);
    expect(store().appearance.themeId).toBe(DEFAULT_APPEARANCE.themeId);
    expect(screen.getByRole("status").textContent).toContain("not installed any more");
  });

  it("writes_nothing_of_a_guarded_setting_or_a_secret_and_says_what_is_left_out", async () => {
    const secret = "sk-ant-not-for-the-history";
    act(() => {
      store().setAppearance({ clipboardWrites: "deny", pasteHistory: false, restoreSession: false });
      store().setKeybindings({ "agent.approve": "mod+shift+alt+f9", "agent.mode": "mod+shift+alt+f8" });
      store().addCustomKeybinding({ id: "c-1", keys: "mod+shift+alt+f7", action: "send-text", arg: secret } as never);
      useWorkspace.setState({ clipboardAllowedHosts: [secret] });
      store().setAppearance({ copyOnSelect: !DEFAULT_APPEARANCE.copyOnSelect });
    });
    await vi.waitFor(() => expect(rows.has("settingsHistory")).toBe(true));
    expect(JSON.parse(rows.get("settingsHistory")!).map((c: { setting: string }) => c.setting)).toEqual([
      "appearance.copyOnSelect",
    ]);
    // The secret did reach the host, in its own row, so its absence here is a finding.
    expect(rows.get("keybindings.custom")).toContain(secret);
    expect(rows.get("settingsHistory")).not.toContain(secret);
    render(<ChangesSection />);
    const said = screen.getByTestId("settings-changes-left-out").textContent!;
    for (const word of ["rules", "permissions", "external control", "connectors", "tokens"]) {
      expect(said).toContain(word);
    }
  });

  it("keeps_the_newest_and_no_more_than_the_cap", () => {
    act(() => {
      for (let i = 0; i <= SETTINGS_HISTORY_CAP; i++) store().setDisclosure(i % 2 ? "standard" : "expert");
    });
    expect(history()).toHaveLength(SETTINGS_HISTORY_CAP);
    expect(history()[0]!.after).toBe("expert");
  });

  it("holds_one_drag_as_one_change_and_a_later_step_as_another", () => {
    const from = DEFAULT_APPEARANCE.fontSize;
    act(() => {
      for (const step of [1, 2, 3]) store().setAppearance({ fontSize: from + step });
    });
    expect(history().map((c) => [c.before, c.after])).toEqual([[from, from + 3]]);
    // Put back at once: a change of its own rather than one that cancels the first.
    act(() => store().setAppearance({ fontSize: from }));
    expect(history()).toHaveLength(2);
    later();
    act(() => store().setAppearance({ fontSize: from + 1 }));
    expect(history()).toHaveLength(3);
  });

  it("comes_back_after_a_restart_and_records_a_saved_settings_file", async () => {
    act(() => store().setKeybinding("palette.open", "mod+shift+alt+f9"));
    await vi.waitFor(() => expect(rows.has("settingsHistory")).toBe(true));
    const kept = history();
    // Another launch: the store's defaults, then the rows. What it reads is not a change.
    useWorkspace.setState({ settingsHistory: null, keybindings: {} });
    await store().loadAppearance();
    expect(history()).toEqual(kept.map((c) => ({ ...c, before: undefined })));
    // `config://reloaded`: the host wrote the file's value into the row.
    rows.set("disclosureLevel", "guided");
    await store().loadAppearance();
    expect(history()[0]).toMatchObject({ setting: "disclosure", before: "standard", after: "guided" });
  });

  it("drops_a_stored_row_it_could_not_put_back_safely", async () => {
    const at = 1;
    rows.set(
      "settingsHistory",
      JSON.stringify([
        { setting: "appearance.clipboardWrites", before: "ask", after: "deny", at },
        { setting: "keybindings.agent.approve", before: "mod+a", after: "mod+b", at },
        { setting: "appearance.fontSize", before: "huge", after: 13, at },
        { setting: "disclosure", before: "silent", after: "standard", at },
        { setting: "disclosure", before: "guided", after: "standard", at },
        null,
      ]),
    );
    useWorkspace.setState({ settingsHistory: null });
    await store().loadAppearance();
    expect(history()).toEqual([{ setting: "disclosure", before: "guided", after: "standard", at }]);
  });

  it("leaves_a_history_it_could_not_read_alone_and_says_so", async () => {
    vi.mocked(api.settingsGet).mockImplementation(async (key) => {
      if (key === "settingsHistory") throw new Error("the store is locked");
      return null;
    });
    useWorkspace.setState({ settingsHistory: null });
    await store().loadAppearance();
    act(() => store().setDisclosure("expert"));
    expect(rows.has("settingsHistory")).toBe(false);
    render(<ChangesSection />);
    expect(screen.getByTestId("settings-changes-none").textContent).toContain("could not be read");
  });

  it("lists_a_font_typed_letter_by_letter_as_one_change", () => {
    const from = store().appearance.fontFamily;
    for (const typed of ["M", "Me", "Men", "Menl", "Menlo"]) store().setAppearance({ fontFamily: typed });
    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ before: from, after: "Menlo" });
  });
});
