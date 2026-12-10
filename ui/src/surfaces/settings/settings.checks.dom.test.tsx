/**
 * @vitest-environment jsdom
 *
 * Checks in Settings, Advanced (spec 001, T023).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

beforeEach(() => {
  useWorkspace.setState({
    panes: {},
    tabs: [],
    notices: [],
    workspaceDirOpen: false,
    environment: { project_root: "/proj", project_key: "/proj" } as api.ShellEnvironment,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open(rows: api.ProjectGateRow[]) {
  vi.spyOn(api, "projectGatesList").mockResolvedValue(rows);
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-checks"));
  await act(async () => {});
  return view;
}

const said = (label: string) => (screen.getByLabelText(new RegExp(`^${label}`)) as HTMLInputElement).value;
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), { target: { value } });

describe("the project's checks", () => {
  it("are_listed_in_order_and_each_says_when_its_program_was_not_found", async () => {
    const note = "`nope` is not installed.";
    await open([
      { name: "lint", command: "pnpm lint", note: null },
      { name: "scan", command: "nope --all", note },
    ]);
    expect(said("Check 1, command")).toBe("pnpm lint");
    expect(screen.getByTestId("check-0").textContent).not.toContain("not installed");
    expect(screen.getByTestId("check-1").textContent).toContain(note);
    // The note was about the command that was saved.
    type("Check 2, command", "pnpm scan");
    expect(screen.getByTestId("check-1").textContent).not.toContain("not installed");
  });

  it("are_saved_whole_in_the_order_drawn_for_the_project_they_were_read_for", async () => {
    await open([
      { name: "lint", command: "pnpm lint", note: null },
      { name: "test", command: "pnpm test", note: null },
    ]);
    expect(screen.queryByTestId("checks-save")).toBeNull();
    fireEvent.click(screen.getByLabelText("Run check 2 earlier"));
    fireEvent.click(screen.getByTestId("check-add"));
    type("Check 3, name", "build");
    type("Check 3, command", "pnpm build");
    fireEvent.click(screen.getByLabelText("Remove check 2"));
    const gates = [
      { name: "test", command: "pnpm test" },
      { name: "build", command: "pnpm build" },
    ];
    const save = vi
      .spyOn(api, "projectGatesSave")
      .mockRejectedValueOnce({ code: "bad_check", message: "A check needs a name." })
      .mockResolvedValueOnce(gates.map((gate) => ({ ...gate, note: null })));
    await act(async () => fireEvent.click(screen.getByTestId("checks-save")));
    const read = [
      { name: "lint", command: "pnpm lint" },
      { name: "test", command: "pnpm test" },
    ];
    expect(save).toHaveBeenCalledWith("/proj", read, gates);
    expect(screen.getByTestId("checks-problem").textContent).toBe("A check needs a name.");
    expect(said("Check 2, name")).toBe("build");

    await act(async () => fireEvent.click(screen.getByTestId("checks-save")));
    expect(screen.queryByTestId("checks-problem")).toBeNull();
    expect(screen.queryByTestId("checks-save")).toBeNull();
    // The next Save is against what this one wrote.
    fireEvent.click(screen.getByLabelText("Remove check 2"));
    save.mockResolvedValueOnce([{ ...gates[0]!, note: null }]);
    await act(async () => fireEvent.click(screen.getByTestId("checks-save")));
    expect(save).toHaveBeenLastCalledWith("/proj", gates, gates.slice(0, 1));
  });
});
