/**
 * @vitest-environment jsdom
 *
 * Install on a host, through the steprunner's consent (spec 004, US4, T030). The lines are
 * listed in full before Run, and `startStepRun` is the only thing that submits them.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import * as api from "../../lib/api";
import * as steprunner from "../../lib/steprunner";
import { useWorkspace } from "../../lib/store";
import { HostPluginRows } from "./hostplugins";

const URL = "https://github.com/QuintinBotes/claude-plugins.git";

function read(codexHas: boolean): api.HostPlugins {
  const cells: api.PluginCell[] = [
    { host: "claude", version: "0.4.1", enabled: true, marketplace: "quintinbotes", source_url: URL, skills: [], family: null, review: [] },
  ];
  if (codexHas) {
    cells.push({ host: "codex", version: "0.4.1", enabled: true, marketplace: "quintinbotes", source_url: null, skills: [], family: null, review: [] });
  }
  return {
    hosts: [
      { host: "claude", answer: { kind: "listed" } },
      { host: "codex", answer: { kind: "listed" } },
    ],
    rows: [{ name: "orbit", cells }],
    muse_marketplaces: [],
    muse_skills: null,
    codex_skills: null,
    read_at: "2026-12-17T09:41:07Z",
  };
}

const HASH = `sha256:${"0f".repeat(32)}`;
const LINES = [`codex plugin marketplace add ${URL}`, "codex plugin add orbit@quintinbotes"];

let finish: (outcome: steprunner.StepRunOutcome) => void = () => {};
let started: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  useWorkspace.setState({
    tabs: [{ id: "t1", activePaneId: "p1" }] as unknown as ReturnType<typeof useWorkspace.getState>["tabs"],
    activeTabId: "t1",
    panes: { p1: { cwd: "/proj" } } as unknown as ReturnType<typeof useWorkspace.getState>["panes"],
    stepRun: null,
    notices: [],
  });
  started = vi.spyOn(steprunner, "startStepRun").mockImplementation((request) => {
    const outcome = new Promise<steprunner.StepRunOutcome>((resolve) => {
      finish = (o) => {
        useWorkspace.setState({
          stepRun: {
            id: "run-1",
            name: request.name,
            paneId: request.paneId,
            steps: request.steps,
            at: "at" in o ? o.at : request.steps.length,
            phase: "finished",
            done: [],
            outcome: o,
            origin: null,
            startedAt: 0,
            endedAt: 1,
          },
        });
        resolve(o);
      };
    });
    return { id: "run-1", cancel: () => {}, outcome };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openInstall() {
  const list = vi.spyOn(api, "hostPlugins").mockResolvedValue(read(false));
  const view = render(<HostPluginRows />);
  const row = await view.findByTestId("host-plugin-orbit");
  fireEvent.click(within(row).getByRole("button", { name: "Install on Codex" }));
  return { view, list };
}

describe("install on a host", () => {
  it("every_step_line_is_visible_before_run_is_enabled", async () => {
    const { view } = await openInstall();
    const consent = view.getByTestId("host-install-consent");
    const shown = within(consent).getAllByTestId("host-install-line").map((l) => l.textContent);
    expect(shown).toEqual(LINES);
    expect(consent.textContent).toContain("untrusted until you trust them in codex");
    expect((within(consent).getByRole("button", { name: "Run" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("nothing_is_submitted_until_run", async () => {
    await openInstall();
    expect(started).not.toHaveBeenCalled();
  });

  it("the_steps_sent_equal_the_lines_listed", async () => {
    const { view } = await openInstall();
    fireEvent.click(view.getByRole("button", { name: "Run" }));
    expect(started).toHaveBeenCalledTimes(1);
    const request = started.mock.calls[0][0] as steprunner.StepRunRequest;
    expect(request.steps.map((s) => s.command)).toEqual(LINES);
    expect(request.name).toBe("Install orbit on Codex");
    expect(request.paneId).toBe("p1");
    expect(request.origin ?? null).toBeNull();
    expect(request.trigger ?? null).toBeNull();
  });

  it("a_halted_step_reads_the_halt_sentence_and_no_later_step_was_sent", async () => {
    const { view } = await openInstall();
    fireEvent.click(view.getByRole("button", { name: "Run" }));
    await act(async () => finish({ kind: "failed", at: 0, status: "failed" as api.BlockStatus, exitCode: 1 }));
    const said = view.getByTestId("host-install-outcome").textContent ?? "";
    expect(said).toContain("Install orbit on Codex stopped at");
    expect(said).toContain("The 1 step after it was not submitted.");
  });

  it("after_the_sequence_the_row_is_read_again", async () => {
    const { view, list } = await openInstall();
    list.mockResolvedValue(read(true));
    fireEvent.click(view.getByRole("button", { name: "Run" }));
    await act(async () => finish({ kind: "completed" }));
    expect(list).toHaveBeenCalledTimes(2);
    const row = await view.findByTestId("host-plugin-orbit");
    expect(within(row).getAllByTestId("host-plugin-cell")).toHaveLength(2);
    expect(within(row).queryByRole("button", { name: "Install on Codex" })).toBeNull();
  });

  it("no_install_is_offered_while_the_hosts_are_read_again", async () => {
    // Review finding 5: an offer drawn from the old answer must not be pressable while the
    // new one, which may say the host has the plugin now, is on its way.
    const { view, list } = await openInstall();
    let answerAgain: (r: api.HostPlugins) => void = () => {};
    list.mockReturnValue(new Promise((resolve) => (answerAgain = resolve)));
    fireEvent.click(view.getByRole("button", { name: "Run" }));
    await act(async () => finish({ kind: "completed" }));
    const install = within(view.getByTestId("host-plugin-orbit")).getByRole("button", { name: "Install on Codex" });
    expect((install as HTMLButtonElement).disabled).toBe(true);
    await act(async () => answerAgain(read(true)));
    expect(within(view.getByTestId("host-plugin-orbit")).queryByRole("button", { name: "Install on Codex" })).toBeNull();
  });

  async function openOnMuse(over: Partial<api.HostPlugins>, button: string) {
    const base = read(false);
    vi.spyOn(api, "hostPlugins").mockResolvedValue({
      ...base,
      hosts: [...base.hosts, { host: "muse", answer: { kind: "listed" } }],
      ...over,
    });
    const view = render(<HostPluginRows />);
    const row = await view.findByTestId("host-plugin-orbit");
    fireEvent.click(within(row).getByRole("button", { name: button }));
    return view;
  }

  it("the_git_url_is_on_screen_even_where_muse_has_the_marketplace_and_the_add_is_left_out", async () => {
    const view = await openOnMuse(
      { muse_marketplaces: [{ name: "quintinbotes", url: URL }] },
      "Install on Muse",
    );
    const consent = view.getByTestId("host-install-consent");
    const shown = within(consent).getAllByTestId("host-install-line").map((l) => l.textContent);
    expect(shown).toHaveLength(2);
    expect(shown[0]).toContain(URL.replaceAll(".", "\\."));
    expect(shown[1]).toBe("muse plugins install orbit@quintinbotes");
  });

  it("activate_on_muse_sends_the_approve_lines_listed_and_shows_what_each_runs", async () => {
    const held = [{ id: "plugin:orbit:hook:h1", hash: HASH, runs: "PreToolUse: node guard.mjs" }];
    const cell: api.PluginCell = {
      host: "muse",
      version: "0.4.1",
      enabled: true,
      marketplace: null,
      source_url: null,
      skills: [],
      family: "claude-compatible",
      review: held,
    };
    const view = await openOnMuse({ rows: [{ name: "orbit", cells: [cell] }] }, "Activate on Muse");
    expect(view.getByTestId("host-plugin-held").textContent).toContain("PreToolUse: node guard.mjs");
    expect(started).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Run" }));
    const request = started.mock.calls[0][0] as steprunner.StepRunRequest;
    expect(request.steps.map((s) => s.command)).toEqual([
      `muse plugins inspect orbit --json | grep -F ${HASH}`,
      "muse plugins approve plugin:orbit:hook:h1",
    ]);
  });
});
