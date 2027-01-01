/** @vitest-environment jsdom */
/**
 * Settings, Agent tools, under the `stack` plugin row (spec 026 US4): the stack's own lines,
 * drawn as its report.
 */
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import * as pane from "../../components/TerminalPane";
import { StackSection } from "./stack";

const status = (over: Partial<api.StackStatus> = {}): api.StackStatus => ({
  install: "/plugins/stack", version: "0.6.3", note: null,
  graph: { lines: ["graph: missing", "use: search - no graph has been built for this checkout."], note: null },
  tools: [
    { name: "rtk", state: "installed", path: "/opt/homebrew/bin/rtk", version: "rtk 1.2.0", note: null },
    { name: "graphify", state: "unproven", path: null, version: null, note: "`graphify` was not found on the PATH Tervin was started with, and your login shell's PATH could not be read (timed out), so Tervin cannot tell whether it is installed." },
  ],
  partners: [
    { prefix: "ok", line: "ok: codex (codex-cli 0.178.0)" },
    { prefix: "off", line: "off: muse not allowed in this config (STACK_PARTNERS=codex)" },
  ],
  partners_from: "STACK_PARTNERS is read from your login shell.",
  observed: [],
  ...over,
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("doctor_lines_keep_their_own_prefix_and_the_exit_is_drawn_as_observed", async () => {
  vi.spyOn(api, "stackStatus").mockResolvedValue(status());
  const doctor = vi.spyOn(api, "stackDoctor").mockResolvedValue({
    version: "0.6.3", config: "/home/.claude", exit: 1, note: null,
    lines: [
      { prefix: "heading", text: "== doctor: this machine" },
      { prefix: "ok", text: "ok: jq" },
      { prefix: "missing", text: "MISSING: gitleaks: run stack-setup" },
      { prefix: "over_budget", text: "OVER BUDGET: 16000 tokens" },
      { prefix: "other", text: "doctor: something is missing or over budget (above)" },
    ],
  });
  render(<StackSection />);
  await screen.findByText("graph: missing");
  // Not run when Settings opens: it starts a login shell.
  expect(doctor).not.toHaveBeenCalled();
  expect(screen.getByTestId("stack-health").textContent).toContain(
    "stack-doctor reads your Claude config, your git config and your PATH. It changes nothing, by its own description; Tervin did not verify that.");
  fireEvent.click(screen.getByRole("button", { name: "Run stack-doctor" }));
  const lines = await screen.findAllByTestId("stack-doctor-line");
  expect(lines.map((l) => l.textContent)).toEqual([
    "== doctor: this machine", "ok: jq", "MISSING: gitleaks: run stack-setup", "OVER BUDGET: 16000 tokens",
    "doctor: something is missing or over budget (above)",
  ]);
  expect(lines.map((l) => l.getAttribute("data-prefix"))).toEqual(["heading", "ok", "missing", "over_budget", "other"]);
  for (const line of lines.slice(1)) expect(line.className).toContain("font-normal");
  expect(screen.getByTestId("stack-doctor-exit").textContent).toBe("exit 1, observed");
  expect(screen.getByText("per stack-doctor, stack 0.6.3")).toBeTruthy();
});

it("a_partner_is_partial_until_a_run_tervin_started_was_seen", async () => {
  vi.spyOn(api, "stackStatus").mockResolvedValue(status());
  render(<StackSection />);
  const rows = await screen.findAllByTestId("stack-partner-line");
  expect(rows.map((r) => r.textContent)).toEqual([
    "ok: codex (codex-cli 0.178.0)", "off: muse not allowed in this config (STACK_PARTNERS=codex)"]);
  expect(screen.getByTestId("stack-partner-partial").textContent).toContain("configured and allowed, not yet observed from Tervin");
  expect(screen.getByTestId("stack-partners").textContent).toContain("STACK_PARTNERS is read from your login shell.");
  expect(screen.getByTestId("stack-partners").textContent).toContain("Muse answers have not been observed from Tervin");
  cleanup();

  vi.spyOn(api, "stackStatus").mockResolvedValue(status({ observed: [["codex", "2026-12-17"]] }));
  render(<StackSection />);
  await screen.findAllByTestId("stack-partner-line");
  expect(screen.queryByTestId("stack-partner-partial")).toBeNull();
  expect(screen.getByTestId("stack-partners").textContent).toContain("codex has been observed working from Tervin, on 2026-12-17");
});

it("a_line_that_names_a_command_is_offered_as_fill_a_pane_and_never_run", async () => {
  vi.spyOn(api, "stackStatus").mockResolvedValue(status());
  vi.spyOn(api, "stackDoctor").mockResolvedValue({
    version: "0.6.3", config: "/home/.claude", exit: 1, note: null,
    lines: [
      { prefix: "missing", text: "MISSING: plugin ponytail@quintinbotes: CLAUDE_CONFIG_DIR=/home/.claude claude plugin install ponytail@quintinbotes" },
      { prefix: "ok", text: "ok: gitleaks" },
      { prefix: "ok", text: "ok: node (/opt/homebrew/bin/node)" },
    ],
  });
  const fill = vi.spyOn(pane, "writeToPane").mockReturnValue("written");
  const { container } = render(<StackSection paneId="pane-1" />);
  await screen.findByText("graph: missing");
  fireEvent.click(screen.getByRole("button", { name: "Run stack-doctor" }));
  await screen.findAllByTestId("stack-doctor-line");
  const fills = screen.getAllByRole("button", { name: "Fill a pane" });
  expect(fills.length).toBe(1);
  fireEvent.click(fills[0]!);
  await waitFor(() => expect(fill).toHaveBeenCalledExactlyOnceWith(
    "pane-1", "CLAUDE_CONFIG_DIR=/home/.claude claude plugin install ponytail@quintinbotes"));
  // Typed, never submitted: the text carries no line break.
  expect(fill.mock.calls[0]![1]).not.toMatch(/[\r\n]/);
  expect(container.textContent).not.toContain("Run it");
});

it("a_doctor_that_printed_nothing_still_shows_how_it_ended", async () => {
  vi.spyOn(api, "stackStatus").mockResolvedValue(status());
  vi.spyOn(api, "stackDoctor").mockResolvedValue({
    version: "0.6.3", config: "/home/.claude", exit: null, lines: [],
    note: "stack-doctor printed more than 256 KiB and was stopped",
  });
  render(<StackSection />);
  await screen.findByText("graph: missing");
  fireEvent.click(screen.getByRole("button", { name: "Run stack-doctor" }));
  expect((await screen.findByTestId("stack-doctor-note")).textContent).toBe("stack-doctor printed more than 256 KiB and was stopped");
  expect(screen.getByTestId("stack-doctor-exit")).toBeTruthy();
});
