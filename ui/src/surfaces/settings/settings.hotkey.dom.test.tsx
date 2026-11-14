/**
 * @vitest-environment jsdom
 *
 * The global hotkey field, driven the way a person drives it.
 *
 * Made against the whole mounted workspace rather than against `SettingsSurface` alone,
 * for the reason `settings.keybindings.dom.test.tsx` gives: recording a chord means
 * pressing keys the application is still listening for, and `App`'s capture-phase
 * handler answers the global bindings from any context. A recorder tested without it
 * would pass here and open a pane on the first real keystroke.
 *
 * The host is stubbed at `hotkeyStatus` and `hotkeySet`, which is the boundary rather
 * than the thing under test: what is on the far side is an operating system taking a
 * chord, and it cannot be asked in a test process with no window server.
 * `crates/tervin-app/tests/global_hotkey.rs` checks that every accelerator this field
 * can send parses on the host; nobody has pressed the key.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, type RenderResult } from "@testing-library/react";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "../../app.harness";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { formatChord } from "../../lib/keymap";

/** What the host says it has registered. Replaced per test to set the starting state. */
let hostStatus: api.HotkeyStatus;
/** Accelerators handed to the host, most recent last. `null` is the chord being given up. */
let requested: (string | null)[];
/** When set, the host refuses the next write with this message. */
let refuseWith: string | null;
/** The quick terminal's slot, held apart from the summon chord's as the host holds it. */
let quickStatus: api.HotkeyStatus;
let quickRequested: (string | null)[];
let quickRefuseWith: string | null;

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  hostStatus = { accelerator: null, registered: false, problem: null };
  requested = [];
  refuseWith = null;

  vi.spyOn(api, "hotkeyStatus").mockImplementation(async () => hostStatus);
  vi.spyOn(api, "hotkeySet").mockImplementation(async (accelerator) => {
    requested.push(accelerator);
    if (refuseWith !== null) throw new Error(refuseWith);
    // What the host answers with: registered is set from the system's answer, so a
    // stub that returned `registered: true` for a chord it refused would be modelling
    // a host this one is not.
    hostStatus =
      accelerator === null
        ? { accelerator: null, registered: false, problem: null }
        : { accelerator, registered: true, problem: null };
    return hostStatus;
  });
  quickStatus = { accelerator: null, registered: false, problem: null };
  quickRequested = [];
  quickRefuseWith = null;
  vi.spyOn(api, "quickTerminalStatus").mockImplementation(async () => quickStatus);
  vi.spyOn(api, "quickTerminalSetChord").mockImplementation(async (accelerator) => {
    quickRequested.push(accelerator);
    if (quickRefuseWith !== null) throw new Error(quickRefuseWith);
    quickStatus =
      accelerator === null
        ? { accelerator: null, registered: false, problem: null }
        : { accelerator, registered: true, problem: null };
    return quickStatus;
  });
  vi.spyOn(api, "settingsSet").mockImplementation(async () => {});
  vi.spyOn(api, "settingsGet").mockImplementation(async () => null);
  resetWorkspace();
});

afterEach(cleanup);

/** Open the workspace with Settings showing the keyboard section, as a user would. */
async function keyboardSection(): Promise<RenderResult> {
  const view = await mountApp();
  act(() => {
    useWorkspace.getState().setSurface("settings");
  });
  // Settings is fetched when it is opened, so the first frame is the empty fallback.
  // The suite's 30-second deadline also allows that first fetch to finish under load.
  await view.findByTestId("settings-nav-advanced", {}, { timeout: 30_000 });
  fireEvent.click(view.getByTestId("settings-nav-advanced"));
  fireEvent.click(view.getByTestId("settings-nav-keys"));
  // The status is asked on mount; without settling it the first assertion would be
  // made against "Reading the setting…" whatever the host answered.
  await act(async () => {});
  return view;
}

describe("the global hotkey", () => {
  it("a_fresh_profile_has_none_and_asks_the_host_for_nothing", async () => {
    const view = await keyboardSection();

    expect(view.getByTestId("hotkey-chord").textContent).toBe("Not set");
    // No Clear button beside "Not set": a disabled control there would be an
    // invitation to press something that cannot do anything.
    expect(view.queryByTestId("hotkey-clear")).toBeNull();
    // And nothing was registered on the way past. A field that took a chord to show
    // the user what one looks like would take it from another application.
    expect(requested).toEqual([]);
    expect(view.queryByTestId("hotkey-caveat")).toBeNull();
  });

  it("recording_a_chord_sends_the_accelerator_and_shows_what_the_system_took", async () => {
    const view = await keyboardSection();

    fireEvent.click(view.getByTestId("hotkey-record"));
    expect(view.getByTestId("hotkey-recording")).toBeTruthy();

    pressKey(document.body, "Space", { meta: true, alt: true });
    await act(async () => {});

    expect(requested).toEqual(["CommandOrControl+Alt+Space"]);
    const chord = view.getByTestId("hotkey-chord").textContent ?? "";
    expect(chord).toContain(formatChord("mod+alt+space"));
    expect(chord).toContain("registered with the system");
    // The recording ended, so the next keystroke reaches the workspace again.
    expect(view.getByTestId("hotkey-record").textContent).toBe("Record");
    // What acceptance does not prove, said where the chord is shown rather than left
    // for the user to discover by pressing it and getting nothing.
    expect(view.getByTestId("hotkey-caveat").textContent).toContain("not proof");
  });

  it("recording_the_hotkey_does_not_run_the_binding_the_chord_names", async () => {
    const view = await keyboardSection();

    // The control: ⌘T opens a pane from Settings, because `resolve` falls back to the
    // global bindings from any context. That is the situation to survive, and the
    // action takes the workspace to the Terminal surface with it, which is why the
    // section has to be reopened before the half this test is about.
    const before = Object.keys(useWorkspace.getState().panes).length;
    pressKey(document.body, "t", { meta: true });
    expect(Object.keys(useWorkspace.getState().panes).length).toBe(before + 1);
    expect(useWorkspace.getState().surface).toBe("terminal");

    act(() => useWorkspace.getState().setSurface("settings"));
    await view.findByTestId("settings-nav-advanced");
    fireEvent.click(view.getByTestId("settings-nav-advanced"));
    fireEvent.click(view.getByTestId("settings-nav-keys"));

    const opened = Object.keys(useWorkspace.getState().panes).length;
    fireEvent.click(view.getByTestId("hotkey-record"));
    pressKey(document.body, "t", { meta: true });
    await act(async () => {});

    expect(Object.keys(useWorkspace.getState().panes).length).toBe(opened);
    // The whole action, not just its pane: a handler that ran `pane.new` and swallowed
    // only the count would have moved the workspace off the section being read.
    expect(useWorkspace.getState().surface).toBe("settings");
    // And it was read as a name rather than merely swallowed: a handler that dropped
    // every key while recording would pass the count above and store nothing.
    expect(requested).toEqual(["CommandOrControl+KeyT"]);
  });

  it("a_chord_that_is_also_a_binding_is_taken_and_says_what_it_costs", async () => {
    const view = await keyboardSection();

    fireEvent.click(view.getByTestId("hotkey-record"));
    pressKey(document.body, "t", { meta: true });
    await act(async () => {});

    // Taken, not refused — the same doctrine as `reservedByTerminal`: the user is told
    // what they are taking, not stopped from taking it.
    expect(requested).toEqual(["CommandOrControl+KeyT"]);
    const note = view.getByTestId("hotkey-note");
    expect(note.textContent).toContain("New pane");
    expect(note.textContent).toContain("stops answering");
  });

  it("a_chord_with_no_modifier_is_refused_and_the_host_is_never_asked", async () => {
    const view = await keyboardSection();

    fireEvent.click(view.getByTestId("hotkey-record"));
    pressKey(document.body, "t");
    await act(async () => {});

    // Nothing sent. A bare key held system-wide stops reaching every application on
    // the machine, which is not a warning anybody can act on after the fact.
    expect(requested).toEqual([]);
    expect(view.getByTestId("hotkey-note").textContent).toContain("every");
    expect(view.getByTestId("hotkey-chord").textContent).toBe("Not set");
  });

  it("a_chord_the_system_refuses_leaves_the_one_that_works_in_force", async () => {
    hostStatus = {
      accelerator: "CommandOrControl+Alt+Space",
      registered: true,
      problem: null,
    };
    const view = await keyboardSection();

    refuseWith = "the system would not give Tervin this chord";
    fireEvent.click(view.getByTestId("hotkey-record"));
    pressKey(document.body, "t", { meta: true, shift: true });
    await act(async () => {});

    expect(requested).toEqual(["CommandOrControl+Shift+KeyT"]);
    expect(view.getByTestId("hotkey-note").textContent).toContain("would not give Tervin");
    // The field still describes the chord that answers. Showing the refused one as
    // though it were set is exactly the claim this product does not make.
    expect(view.getByTestId("hotkey-chord").textContent).toContain(
      formatChord("mod+alt+space"),
    );
    expect(view.getByTestId("hotkey-chord").textContent).toContain("registered");
  });

  it("a_stored_chord_the_system_would_not_take_is_shown_as_not_registered", async () => {
    hostStatus = {
      accelerator: "CommandOrControl+Alt+Space",
      registered: false,
      problem: "the system would not give Tervin this chord",
    };
    const view = await keyboardSection();

    const chord = view.getByTestId("hotkey-chord").textContent ?? "";
    // The chord the user chose is still shown — losing it over a refusal would erase
    // the setting — with the reason it is not in force beside it.
    expect(chord).toContain(formatChord("mod+alt+space"));
    expect(chord).toContain("not registered: the system would not give Tervin this chord");
    // And nothing claims it works: the caveat is about a registration that was taken.
    expect(view.queryByTestId("hotkey-caveat")).toBeNull();
  });

  it("clearing_the_hotkey_asks_the_host_to_give_the_chord_up", async () => {
    hostStatus = {
      accelerator: "CommandOrControl+Alt+Space",
      registered: true,
      problem: null,
    };
    const view = await keyboardSection();

    fireEvent.click(view.getByTestId("hotkey-clear"));
    await act(async () => {});

    // `null` rather than an empty accelerator: the host reads the two the same way, and
    // the command is what unregisters — a UI that only forgot the chord would leave the
    // operating system holding it for the life of the process.
    expect(requested).toEqual([null]);
    expect(view.getByTestId("hotkey-chord").textContent).toBe("Not set");
    expect(view.queryByTestId("hotkey-clear")).toBeNull();
  });

  it("a_stored_value_this_build_cannot_read_is_named_rather_than_drawn_blank", async () => {
    hostStatus = {
      accelerator: "CommandOrControl+Nonsense",
      registered: false,
      problem: "unparseable",
    };
    const view = await keyboardSection();

    const chord = view.getByTestId("hotkey-chord").textContent ?? "";
    expect(chord).toContain("CommandOrControl+Nonsense");
    expect(chord).toContain("this build cannot read it");
    // Still clearable, which is the way out of it.
    expect(view.queryByTestId("hotkey-clear")).not.toBeNull();
  });

  it("a_host_that_cannot_be_asked_offers_no_recorder", async () => {
    vi.spyOn(api, "hotkeyStatus").mockRejectedValue(new Error("no such command"));
    const view = await keyboardSection();

    expect(view.getByTestId("hotkey-chord").textContent).toContain("could not be asked");
    // No Record button. A recorder over a host that cannot answer would take a chord
    // and have nowhere to report whether it was taken.
    expect(view.queryByTestId("hotkey-record")).toBeNull();
  });

  it("each_chord_draws_its_own_status_and_a_refused_one_says_why", async () => {
    hostStatus = {
      accelerator: "CommandOrControl+Alt+Space",
      registered: true,
      problem: null,
    };
    // Stored, and refused by macOS at launch: something else holds it.
    quickStatus = {
      accelerator: "CommandOrControl+Alt+KeyT",
      registered: false,
      problem: "the system would not give Tervin this chord",
    };
    const view = await keyboardSection();

    // Each field answers for its own slot. The summon chord's success is not drawn as the
    // quick chord's state, nor the quick chord's refusal as the summon chord's.
    expect(view.getByTestId("hotkey-chord").textContent).toContain("registered with the system");
    const quick = view.getByTestId("quick-hotkey-chord").textContent ?? "";
    expect(quick).toContain(formatChord("mod+alt+t"));
    expect(quick).toContain("not registered: the system would not give Tervin this chord");
    expect(view.queryByTestId("quick-hotkey-caveat")).toBeNull();

    // The summon chord recorded for the quick terminal: the host refuses it with a
    // sentence, before anything is registered, and the field shows that sentence.
    quickRefuseWith =
      "CommandOrControl+Alt+Space is already the global hotkey. One chord cannot do two things; clear it there first.";
    fireEvent.click(view.getByTestId("quick-hotkey-record"));
    expect(view.getByTestId("quick-hotkey-recording")).toBeTruthy();
    pressKey(document.body, "Space", { meta: true, alt: true });
    await act(async () => {});

    expect(quickRequested).toEqual(["CommandOrControl+Alt+Space"]);
    expect(requested).toEqual([]);
    expect(view.getByTestId("quick-hotkey-note").textContent).toContain("already the global hotkey");
    // And the summon field is untouched by any of it.
    expect(view.queryByTestId("hotkey-note")).toBeNull();
    expect(view.getByTestId("hotkey-chord").textContent).toContain("registered with the system");
  });
});
