/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { BoardSurface } from "./BoardSurface";

const FILED = { task: { key: "TERV-9" }, criteria: [] } as unknown as api.TaskCard;

beforeEach(() => {
  vi.spyOn(api, "taskList").mockResolvedValue([]);
  vi.spyOn(api, "specList").mockResolvedValue([
    { id: "spec_1", title: "Payments", status: "approved" } as api.SpecSummary,
    { id: "speckit:002-a", title: "A feature", status: "draft", speckit: {} } as api.SpecSummary,
  ]);
  vi.spyOn(api, "roleList").mockResolvedValue([
    { role: { id: "role_1", name: "Tester" } } as api.RoleView,
  ]);
  useWorkspace.setState({
    threads: {},
    boardView: "tasks",
    environment: { project_root: "/link", project_key: "/repo" } as api.ShellEnvironment,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openSheet() {
  render(<BoardSurface />);
  fireEvent.click(screen.getByRole("button", { name: "New task" }));
  return await screen.findByRole("dialog");
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const file = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "File task" }));
  });
};

async function pick(picker: string, option: string) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${picker}`) }));
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(`^${option}`) }));
}

describe("New task", () => {
  it("files_a_title_and_two_criteria_on_the_project_it_was_opened_on", async () => {
    const create = vi.spyOn(api, "taskCreate").mockResolvedValue(FILED);
    await openSheet();
    type("Title", "Retry the webhook");
    type("Acceptance criteria, one on each line", "It retries\n\n  It stops at three \n");
    await file();

    expect(create).toHaveBeenCalledWith(
      "/repo",
      {
        title: "Retry the webhook",
        specId: undefined,
        roleId: undefined,
      },
      [{ text: "It retries" }, { text: "It stops at three" }],
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Read once on open and once for the card just filed.
    expect(vi.mocked(api.taskList)).toHaveBeenCalledTimes(2);
  });

  it("files_under_the_spec_and_role_chosen_from_the_hosts_own_lists", async () => {
    const create = vi.spyOn(api, "taskCreate").mockResolvedValue(FILED);
    await openSheet();
    type("Title", "A");
    fireEvent.click(screen.getByRole("button", { name: /^Spec/ }));
    expect(
      (await screen.findAllByRole("option")).map((row) => row.querySelector("span")?.textContent),
    ).not.toContain("A feature");
    fireEvent.click(await screen.findByRole("option", { name: /^Payments/ }));
    await pick("Role", "Tester");
    await file();
    expect(create.mock.calls[0]![1]).toMatchObject({ specId: "spec_1", roleId: "role_1" });
  });

  it("the_role_select_draws_each_roles_tile_beside_its_name", async () => {
    vi.mocked(api.roleList).mockResolvedValue([
      { role: { id: "role_1", name: "Tester", glyph: "tester", colour: "#c03" } } as api.RoleView,
      { role: { id: "role_2", name: "Plain", glyph: null, colour: "#000" } } as api.RoleView,
    ]);
    await openSheet();
    fireEvent.click(screen.getByRole("button", { name: /^Role/ }));
    const tester = await screen.findByRole("option", { name: "Tester" });
    expect(tester.querySelector('[data-role="tester"]')).not.toBeNull();
    expect(tester.textContent).toContain("Tester");
    const plain = screen.getByRole("option", { name: "Plain" });
    expect(plain.querySelector("[data-role]")).toBeNull();
  });

  it("a_refused_filing_keeps_the_sheet_and_what_was_typed_and_says_why", async () => {
    vi.spyOn(api, "taskCreate").mockRejectedValue(new Error("A Task needs a title."));
    await openSheet();
    type("Acceptance criteria, one on each line", "Something");
    await file();
    expect(screen.getByRole("alert").textContent).toBe("A Task needs a title.");
    expect((screen.getByLabelText("Acceptance criteria, one on each line") as HTMLTextAreaElement).value).toBe(
      "Something",
    );
  });

  it("a_project_switch_closes_the_sheet", async () => {
    await openSheet();
    type("Title", "Half typed");
    // Asked about and refused, as a `cd` inside the project is.
    act(() => useWorkspace.getState().beginProjectSwitch());
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Half typed");
    act(() =>
      useWorkspace.setState({
        environment: { project_root: "/other", project_key: "/other" } as api.ShellEnvironment,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("is_not_offered_over_the_specs", () => {
    useWorkspace.setState({ boardView: "specs" });
    render(<BoardSurface />);
    expect(screen.queryByRole("button", { name: "New task" })).toBeNull();
  });
});
