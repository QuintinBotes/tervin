/**
 * @vitest-environment jsdom
 *
 * Routines in Settings, Advanced (spec 030, US2).
 *
 * The two commands are stubbed in the shapes `crates/tervin-app/src/routines.rs` answers in,
 * because a jsdom process has no Tauri host. What the host refuses, and what a routine
 * launches, are asserted against a real board and a real agent in
 * `crates/tervin-app/tests/routines.rs`; this file asserts what the section says and sends.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

const UNMET = "A routine launches only an agent whose permission requests are held until somebody answers.";
const SUB = "Owner: Ada. Last fired 2026-11-17 02:00: 3 launched; 1 refused, T-9 first: It launches in a container.";

function list(over: Partial<api.RoutineList> = {}): api.RoutineList {
  return {
    project: "/projects/x",
    routines: [
      {
        id: "r1",
        name: "Nightly",
        schedule: { at: "02:00", days: ["mon", "tue"], profile_id: "acp" },
        unreadable: null,
        enabled: true,
        sub: SUB,
      },
    ],
    agents: [
      { id: "claude", name: "Claude Code", unmet: UNMET },
      { id: "acp", name: "Gemini", unmet: null },
    ],
    ...over,
  };
}

beforeEach(() => {
  useWorkspace.setState({ panes: {}, tabs: [], notices: [], workspaceDirOpen: false });
  vi.spyOn(api, "routineSave").mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function section(answer: api.RoutineList) {
  vi.spyOn(api, "routineList").mockResolvedValue(answer);
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-routines"));
  await act(async () => {});
  return view;
}

describe("a routine's row", () => {
  it("says_what_it_does_whose_it_is_and_what_its_last_fire_came_to_and_turns_off", async () => {
    const view = await section(list());
    const row = view.getByTestId("routine-r1");
    expect(row.textContent).toContain("schedule");
    expect(row.textContent).toContain("Nightly: at 02:00 on Mon, Tue, launch Tasks that are ready for an agent with Gemini.");
    expect(row.textContent).toContain(SUB);
    await act(async () => {
      fireEvent.click(within(row).getByRole("switch"));
    });
    expect(api.routineSave).toHaveBeenCalledWith("/projects/x", {
      id: "r1", name: "Nightly", at: "02:00", days: ["mon", "tue"], profileId: "acp", enabled: false,
    });
  });

  it("one_whose_schedule_does_not_read_says_so_and_offers_no_switch", async () => {
    const view = await section(
      list({ routines: [{ id: "r2", name: "Later", schedule: null, unreadable: "unknown field `event`", enabled: true, sub: "Owner: Ada. It has not fired." }] }),
    );
    const row = view.getByTestId("routine-r2");
    expect(row.textContent).toContain("unknown field `event`");
    expect(row.textContent).toContain("never fires");
    expect(within(row).queryByRole("switch")).toBeNull();
  });
});

describe("a new routine", () => {
  it("is_saved_switched_off_for_an_agent_that_qualifies_and_the_others_say_why_not", async () => {
    const view = await section(list({ routines: [] }));
    expect(view.getByTestId("routines-empty").textContent).toContain("No routines in this project");
    expect(view.getByTestId("routine-unmet-claude").textContent).toBe(`Claude Code: ${UNMET}`);
    expect(view.queryByRole("button", { name: "Claude Code" })).toBeNull();
    const form = within(view.getByTestId("routine-form"));
    fireEvent.change(form.getByLabelText("Name"), { target: { value: "Nightly" } });
    fireEvent.change(form.getByLabelText("Time, 24 hours"), { target: { value: "03:30" } });
    fireEvent.click(form.getByRole("button", { name: "Sat" }));
    await act(async () => {
      fireEvent.click(view.getByTestId("routine-save"));
    });
    expect(api.routineSave).toHaveBeenCalledWith("/projects/x", {
      name: "Nightly", at: "03:30", days: ["mon", "tue", "wed", "thu", "fri", "sat"], profileId: "acp", enabled: false,
    });
  });

  it("a_refusal_is_drawn_in_the_hosts_words_and_the_form_keeps_what_was_typed", async () => {
    const view = await section(list({ routines: [] }));
    vi.mocked(api.routineSave).mockRejectedValueOnce({ code: "routine_refused", message: "Choose at least one day." });
    const name = within(view.getByTestId("routine-form")).getByLabelText<HTMLInputElement>("Name");
    fireEvent.change(name, { target: { value: "Nightly" } });
    await act(async () => {
      fireEvent.click(view.getByTestId("routine-save"));
    });
    expect(view.getByTestId("routines-problem").textContent).toContain("Choose at least one day.");
    expect(name.value).toBe("Nightly");
  });

  it("changing_one_that_is_on_saves_it_switched_off_and_says_so_first", async () => {
    const view = await section(list());
    fireEvent.click(view.getByRole("button", { name: "Change Nightly" }));
    const form = within(view.getByTestId("routine-form"));
    expect(form.getByText("A change is saved switched off. Turn it on again from its row.")).toBeTruthy();
    fireEvent.change(form.getByLabelText("Time, 24 hours"), { target: { value: "04:00" } });
    await act(async () => {
      fireEvent.click(view.getByTestId("routine-save"));
    });
    expect(api.routineSave).toHaveBeenCalledWith("/projects/x", {
      id: "r1", name: "Nightly", at: "04:00", days: ["mon", "tue"], profileId: "acp", enabled: false,
    });
  });
});

it("a_read_that_failed_is_not_said_as_no_routines", async () => {
  vi.spyOn(api, "routineList").mockRejectedValue({ code: "board_unreadable", message: "the file is locked" });
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-routines"));
  await waitFor(() => expect(view.getByTestId("routines-unread").textContent).toContain("the file is locked"));
  expect(view.queryByTestId("routines-empty")).toBeNull();
});
