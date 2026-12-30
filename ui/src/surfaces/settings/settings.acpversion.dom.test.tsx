/**
 * @vitest-environment jsdom
 *
 * The ACP version of a profile (spec 033 US3): 1 until somebody read what 2 means and asked for it.
 */

import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { AcpVersionGroup } from "./acpversion";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

const profile: api.AgentProfile = {
  id: "gemini",
  name: "Gemini CLI",
  runtime_id: "gemini-acp",
  binary: "gemini",
  args: ["--acp"],
  env: {},
  sensitive: false,
};

const refreshAgents = vi.fn(async () => {});

const show = (row: Partial<api.AcpProfile>, held = profile) => {
  const seen = { profile_id: held.id, runtime_id: held.runtime_id, version: 1, program: "gemini '--acp two'", last_session_at: null, first_answer_at: null };
  useWorkspace.setState({
    agents: { profiles: [held], default_profile: null, acp: [{ ...seen, ...row }] } as unknown as api.AgentsOverview,
    refreshAgents,
    notices: [],
  });
  return render(<AcpVersionGroup />);
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  refreshAgents.mockClear();
});

it("a_version_nobody_has_seen_is_unverified_and_a_date_stands_beside_one_that_was", () => {
  const { getByTestId, unmount } = show({});
  expect(getByTestId("acp-version-row").textContent).toContain("No session has been recorded at this version.");
  expect(getByTestId("acp-version-row").textContent).toContain("Unverified");
  unmount();

  const opened = show({ last_session_at: "2026-12-30T12:00:00Z" });
  const row = opened.getByTestId("acp-version-row").textContent!;
  expect(row).toContain("Observed");
  expect(row).toContain("nothing it asked has been answered");
  expect(row).toContain("2026");
});

it("version_2_is_asked_for_only_after_the_sheet_and_with_the_profile_it_showed", async () => {
  const choose = vi.spyOn(api, "agentAcpVersion").mockResolvedValue([]);
  const view = show({});
  fireEvent.click(view.getByRole("button", { name: "Request ACP 2 for Gemini CLI" }));
  expect(choose).not.toHaveBeenCalled();

  const sheet = view.getByTestId("acp-version-sheet").textContent!;
  expect(sheet).toContain("Your approvals then cover only what the agent asks about.");
  expect(sheet).toContain("Nothing confirms that a refusal stopped anything.");
  expect(sheet).toContain("closes the connection before starting a session and does not retry");
  expect(sheet).toContain("gemini '--acp two'");

  fireEvent.click(view.getByRole("button", { name: "Request ACP 2" }));
  await waitFor(() => expect(choose).toHaveBeenCalledExactlyOnceWith(profile, 2));
  await waitFor(() => expect(refreshAgents).toHaveBeenCalledOnce());
});

it("keeping_version_1_asks_for_nothing_and_going_back_takes_one_press", async () => {
  const choose = vi.spyOn(api, "agentAcpVersion").mockRejectedValue({ code: "profiles_changed", message: "Nothing was saved." });
  const view = show({});
  fireEvent.click(view.getByRole("button", { name: "Request ACP 2 for Gemini CLI" }));
  fireEvent.click(view.getByRole("button", { name: "Keep ACP 1" }));
  expect(view.queryByTestId("acp-version-sheet")).toBeNull();
  expect(choose).not.toHaveBeenCalled();
  view.unmount();

  const at2 = { ...profile, acp_protocol: 2 };
  const back = show({ version: 2 }, at2);
  fireEvent.click(back.getByRole("button", { name: "Request ACP 1 for Gemini CLI" }));
  await waitFor(() => expect(choose).toHaveBeenCalledExactlyOnceWith(at2, 1));
  // One the host refused is said, and the profiles are read again.
  await waitFor(() => expect(refreshAgents).toHaveBeenCalledOnce());
  expect(JSON.stringify(useWorkspace.getState().notices)).toContain("Nothing was saved.");
});
