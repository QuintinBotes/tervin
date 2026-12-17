/**
 * @vitest-environment jsdom
 *
 * Settings, Agent tools: Orbit's doctor rows (spec 018, T023).
 */

import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { OrbitDoctorRows } from "./orbit";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("orbit_doctor_rows_show_each_failing_check_and_unproven_is_never_not_installed", async () => {
  const check = (id: string, status: string, fix: string | null): api.OrbitDoctorCheck => ({
    id, area: "repo", status, summary: `${id} summary`, missing: null, fix,
  });
  const asked = vi.spyOn(api, "orbitDoctor").mockResolvedValueOnce({
    version: "0.4.1", ok: false,
    checks: [check("git", "pass", null), check("config", "fail", "Run orbit init."), check("codex", "warn", "Sign in to Codex.")],
    failing: [check("config", "fail", "Run orbit init."), check("codex", "warn", "Sign in to Codex.")],
    problem: null,
  });
  const view = render(<OrbitDoctorRows />);
  // The doctor spawns orbit, so it runs on a press and not on opening Settings.
  expect(asked).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Check Orbit" }));
  await waitFor(() => expect(view.getAllByTestId("orbit-doctor-row")).toHaveLength(3));
  const rows = view.getAllByTestId("orbit-doctor-row").map((r) => r.textContent!);
  expect(rows[1]).toContain("config summary");
  expect(rows[1]).toContain("Run orbit init.");
  expect(rows[2]).toContain("Sign in to Codex.");
  expect(view.getByTestId("orbit-doctor").textContent).toContain("0.4.1");

  // Where orbit's presence could not be established, the binary's own sentence is said.
  const unproven = "Tervin could not establish whether orbit is installed: the login shell did not answer.";
  asked.mockResolvedValueOnce({ version: null, ok: null, checks: [], failing: [], problem: unproven });
  fireEvent.click(view.getByRole("button", { name: "Check Orbit" }));
  await waitFor(() => expect(view.getByTestId("orbit-doctor").textContent).toContain(unproven));
  expect(view.queryAllByTestId("orbit-doctor-row")).toHaveLength(0);
  expect(view.getByTestId("orbit-doctor").textContent).not.toMatch(/not installed/i);
});
