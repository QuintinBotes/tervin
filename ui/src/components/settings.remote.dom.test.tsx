/**
 * @vitest-environment jsdom
 *
 * The undo for an answer about a remote host, which is the only reason a permanent
 * answer is offered at all.
 *
 * "Never for this host" and "Install" are both forever otherwise: the offer is raised
 * from a pane, and a pane that has been answered never asks again. So the row here has
 * to exist, and it has to do two things — take the answer back, and hand over the text
 * that removes what was installed.
 *
 * The uninstall is *shown*, not performed, and that is the claim worth testing. Tervin
 * opens no connection of its own: the install went in through a pane that was already
 * open on that host, which is what keeps `SECURITY.md`'s "no passphrase beyond what your
 * own ssh asked for" true, and there may well be no such pane now. A button here that
 * appeared to uninstall would be a control claiming a capability the product refuses.
 *
 * Only the settings database and the plan renderer are stood in for, in the shapes
 * `crates/tervin-app/src/commands.rs` defines. What the uninstall text does is asserted
 * in `crates/shell-integration/tests/remote_install.rs`, against a real filesystem.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { SettingsPanel } from "./SettingsPanel";
import * as api from "../lib/api";
import { useWorkspace, type RemoteIntegrationAnswer } from "../lib/store";

const PLAN: api.RemoteIntegrationPlan = {
  shell: "zsh",
  script_path: "$HOME/.local/share/tervin/tervin.zsh",
  rc_path: "${ZDOTDIR:-$HOME}/.zshrc",
  install_script: "# install\n",
  uninstall_script: "# Tervin shell integration for zsh — remove.\nset -e\nrm -f ...\n",
  install_text: "printf %s 'aW5zdGFsbA==' | base64 -d | sh\n",
  uninstall_text: "printf %s 'cmVtb3Zl' | base64 -d | sh\n",
  local_script_path: "/tmp/tervin/shell/tervin.zsh",
  local_loader: '[ -f "/tmp/tervin/shell/tervin.zsh" ] && . "/tmp/tervin/shell/tervin.zsh"',
  marker_requirement:
    "The shell at this prompt read its startup files before the install ran, so nothing changes in the session you are in. The hook also stays inert until a connection carries `LC_TERVIN`.",
};

const INSTALLED: RemoteIntegrationAnswer = {
  kind: "ssh",
  target: "build-server",
  answer: "installed",
  shell: "zsh",
  at: "2026-08-12T10:00:00.000Z",
};

let saved: [string, string][];
let copied: string[];

beforeEach(() => {
  saved = [];
  copied = [];
  useWorkspace.setState({ environment: undefined, notices: [], remoteIntegrationHosts: [] });
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
  vi.spyOn(api, "settingsGet").mockImplementation(async () => null);
  vi.spyOn(api, "remoteIntegrationPlan").mockImplementation(async (shell) => ({
    ...PLAN,
    shell,
  }));
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async (text: string) => void copied.push(text) },
    configurable: true,
  });
});

afterEach(cleanup);

/** Open Settings on the shell section, where the remembered answers live. */
async function shellSection() {
  const view = render(<SettingsPanel />);
  fireEvent.click(view.getByTestId("settings-nav-shell"));
  await act(async () => {});
  return view;
}

describe("hosts and containers you have answered about", () => {
  it("says_what_it_would_hold_when_nothing_has_been_answered", async () => {
    const view = await shellSection();

    // Drawn empty rather than hidden, for the reason the clipboard host list is: a
    // control that only exists once it has something in it cannot be found by anyone
    // looking for the thing they answered.
    expect(view.container.textContent).toContain("Nothing answered yet");
    expect(view.container.textContent).toContain(
      "Nothing here was contacted to build this list",
    );
  });

  it("reports_what_tervin_did_rather_than_what_the_far_side_ended_up_in", async () => {
    useWorkspace.setState({ remoteIntegrationHosts: [INSTALLED] });
    const view = await shellSection();

    expect(view.container.textContent).toContain("build-server");
    // The script was sent. Whether that host now reports prompt boundaries is settled
    // by a mark arriving in a pane, not by this row.
    expect(view.container.textContent).toContain("install script sent for zsh");
    expect(view.container.textContent).not.toContain("installed on");
  });

  it("hands_over_the_uninstall_text_rather_than_pretending_it_can_run_it", async () => {
    useWorkspace.setState({ remoteIntegrationHosts: [INSTALLED] });
    const view = await shellSection();

    fireEvent.click(view.getByTestId("remote-host-uninstall-build-server"));
    await act(async () => {});

    // The whole script, and where to run it — this is the same "show it before it runs"
    // bargain the offer sheet makes, on the way back out.
    expect(view.getByTestId("remote-uninstall-script").textContent).toBe(
      PLAN.uninstall_script,
    );
    expect(view.container.textContent).toContain("Run this on build-server");
    expect(view.container.textContent).toContain("Tervin opens no connection of its own");

    fireEvent.click(view.getByText("Copy the line"));
    await act(async () => {});
    // The one-line form of exactly that script, which is what a prompt of any shell can
    // be given in one paste.
    expect(copied).toEqual([PLAN.uninstall_text]);
  });

  it("offers_no_uninstall_for_an_answer_that_installed_nothing", async () => {
    useWorkspace.setState({
      remoteIntegrationHosts: [
        { kind: "container", target: "api", answer: "declined", shell: null, at: INSTALLED.at },
      ],
    });
    const view = await shellSection();

    expect(view.container.textContent).toContain("declined — not offered again");
    // Nothing was installed, so there is nothing to take off. A button here would send
    // someone to remove a fence that was never written.
    expect(view.queryByTestId("remote-host-uninstall-api")).toBeNull();
    expect(view.getByTestId("remote-host-forget-api")).toBeTruthy();
  });

  it("forgetting_an_answer_writes_the_shorter_list_where_a_restart_reads_it", async () => {
    useWorkspace.setState({ remoteIntegrationHosts: [INSTALLED] });
    const view = await shellSection();

    fireEvent.click(view.getByTestId("remote-host-forget-build-server"));
    await act(async () => {});

    expect(useWorkspace.getState().remoteIntegrationHosts).toEqual([]);
    // In the store is not enough: the next pane that reaches that host is a different
    // run, and an answer only forgotten in memory would come back with it.
    expect(saved.at(-1)).toEqual(["remoteIntegrationHosts", "[]"]);
    expect(view.container.textContent).toContain("Nothing answered yet");
  });
});
