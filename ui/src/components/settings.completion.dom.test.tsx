/**
 * @vitest-environment jsdom
 *
 * The one setting in Tervin that lets it run the user's programs.
 *
 * Completion normally asks the user's own shell, and asking costs nothing but time.
 * `--help` parsing is the exception: turning it on means Tervin executes a binary out
 * of `PATH` to find out what its flags are. `COMPETITIVE-SPEC.md` §3.2 rejected that as
 * a default for exactly that reason, so what is asserted here is the refusal — a fresh
 * profile reads off, nothing is written until the user writes it, and the copy beside
 * the switch states the cost rather than describing the feature.
 *
 * The settings database is the only thing stubbed, the same two spies
 * `settings.keybindings.dom.test.tsx` uses: `settingsGet` answers from a map that starts
 * empty, which is what a fresh profile is, and `settingsSet` records what was written so
 * the payload can be read rather than inferred from the switch.
 */

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { SettingsPanel } from "./SettingsPanel";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";

/** Settings written, by key, most recent last. */
let saved: [string, string][];
/** What the settings database answers with. Empty is a fresh profile. */
let stored: Record<string, string>;

beforeEach(() => {
  saved = [];
  stored = {};
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
    stored[key] = value;
  });
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored[key] ?? null);
});

afterEach(cleanup);

/** Open Settings on the shell section, where completion's own row lives. */
async function shellSection() {
  const view = render(<SettingsPanel />);
  fireEvent.click(view.getByTestId("settings-nav-shell"));
  // The section reads the stored setting on mount; without flushing that, every
  // assertion below would be made against the value before the database answered.
  await act(async () => {});
  return view;
}

/** The switch itself, found by the label a user reads. */
function toggle(view: ReturnType<typeof render>): HTMLInputElement {
  const label = view.getByText("Run the command with --help when the shell offers nothing");
  const input = label.closest("label")?.querySelector("input");
  if (!input) throw new Error("the --help parsing row has no switch");
  return input as HTMLInputElement;
}

describe("--help parsing in Settings", () => {
  it("reads_off_on_a_fresh_profile_and_writes_nothing_by_itself", async () => {
    // Rendered without flushing first, on purpose: the switch has to read off *before*
    // the database has answered as well as after. That is also the state a profile
    // whose settings cannot be read at all is left in, and it is the one where showing
    // "on" would tell a user their programs are being run when nothing runs them.
    const view = render(<SettingsPanel />);
    fireEvent.click(view.getByTestId("settings-nav-shell"));
    expect(toggle(view).checked).toBe(false);

    await act(async () => {});

    expect(toggle(view).checked).toBe(false);
    // Nothing at all is written on the way in. A default row would make "off" and
    // "never asked" the same database state, and this is the setting where the
    // difference is worth keeping: one of them can still be offered, once.
    expect(saved).toEqual([]);
  });

  it("states_what_turning_it_on_costs_rather_than_what_it_does", async () => {
    const view = await shellSection();
    const copy = view.container.textContent ?? "";

    // The sentence a user has to be able to read before answering. Not "completes flags
    // for more commands" — the cost, in the words that name the action.
    expect(copy).toContain(
      "Parse --help for commands your shell has no completions for. Off by default: " +
        "this runs the program to read its flags. Tervin does not do that unless you " +
        "turn it on.",
    );
    // And the bounds, so "runs the program" is not left to the imagination: what is
    // run, when, and what is refused outright.
    expect(copy).toContain("only when your shell had nothing to offer");
    expect(copy).toContain("never for a path like ./configure");
  });

  it("stores_the_users_answer_under_the_key_the_backend_reads", async () => {
    const view = await shellSection();

    fireEvent.click(toggle(view));
    await waitFor(() => expect(saved).toEqual([["completion.help_parsing", "true"]]));
    // The key is spelled once on each side of the IPC boundary and there is no shared
    // source for it; `commands.rs` holds the other half, asserted by
    // `the_help_parsing_setting_is_off_until_it_is_stored`.
    expect(api.HELP_PARSING_KEY).toBe("completion.help_parsing");

    fireEvent.click(toggle(view));
    await waitFor(() =>
      expect(saved.at(-1)).toEqual(["completion.help_parsing", "false"]),
    );
    expect(toggle(view).checked).toBe(false);
  });

  it("shows_on_only_when_the_stored_setting_says_so", async () => {
    // A returning profile that turned it on. The switch is the state of the database,
    // not of this session.
    stored[api.HELP_PARSING_KEY] = "true";
    expect(toggle(await shellSection()).checked).toBe(true);
    cleanup();

    // And a profile that turned it back off, which is a stored value rather than an
    // absent one. The backend accepts exactly one spelling for on — anything else runs
    // nothing — so a switch that read "there is a row here" as "on" would be showing a
    // permission the thing that acts on it does not have.
    for (const answered of ["false", "off", "0", ""]) {
      stored[api.HELP_PARSING_KEY] = answered;
      expect(toggle(await shellSection()).checked).toBe(false);
      cleanup();
    }
  });

  it("goes_back_to_off_when_the_write_fails", async () => {
    // The backend reads the stored value on every completion, so a switch left showing
    // "on" after the write failed would be describing a permission nothing granted —
    // and the user would be told programs are being run when none are.
    vi.spyOn(api, "settingsSet").mockRejectedValue({
      code: "db_error",
      message: "database is locked",
    });
    const view = await shellSection();

    fireEvent.click(toggle(view));

    await waitFor(() => expect(toggle(view).checked).toBe(false));
    expect(useWorkspace.getState().notices.at(-1)).toContain("database is locked");
  });
});
