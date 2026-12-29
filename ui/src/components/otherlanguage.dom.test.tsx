/**
 * @vitest-environment jsdom
 *
 * What the window does is the same in every language (#1039). Each of these once compared a
 * translated heading, or the host's English, with the other.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { heldFor, holdHost, useHostRead } from "../lib/hostread";
import { LINES } from "../lib/languages/nl";
import { useWorkspace } from "../lib/store";
import { speak, STRINGS, t } from "../lib/strings";
import { SwitchRow } from "../surfaces/settings/controls";
import { IntegrationsPanel } from "../surfaces/settings/integrations";
import { GitPanel } from "./GitPanel";
import { HostProject } from "./HostProject";
import { KeptSignIns } from "./KeptSignIns";

const file = (path: string, stage: api.StageState): api.FileStatus => ({
  path, stage, original_path: null, index_change: "modified", worktree_change: null,
});
const status = {
  root: "/repo", branch: "main", head_sha: null, detached: false, upstream: null, ahead: 0, behind: 0,
  operation_in_progress: null, files: [file("in.txt", "staged"), file("out.txt", "unstaged")],
} as unknown as api.RepoStatus;

beforeEach(() => {
  speak({ tag: "nl", lines: LINES, unread: () => false });
  expect(t("gitPanel.staged")).not.toBe(STRINGS["gitPanel.staged"]);
});

afterEach(() => {
  cleanup();
  speak(null);
  vi.restoreAllMocks();
  useHostRead.setState({}, true);
  useWorkspace.setState({ gitStatus: null, keptSignIns: null, tabs: [], panes: {}, activeTabId: null } as never);
});

it("everything_can_be_staged_and_unstaged", () => {
  const stage = vi.spyOn(api, "gitStage").mockResolvedValue();
  const unstage = vi.spyOn(api, "gitUnstage").mockResolvedValue();
  useWorkspace.setState({ gitStatus: status, refreshGit: async () => {} } as never);
  render(<GitPanel />);
  fireEvent.click(screen.getByRole("button", { name: t("gitPanel.stageAll") }));
  fireEvent.click(screen.getByRole("button", { name: t("gitPanel.unstageAll") }));
  expect(stage).toHaveBeenCalledWith("/repo", ["out.txt"]);
  expect(unstage).toHaveBeenCalledWith("/repo", ["in.txt"]);
});

it("a_staged_change_on_a_host_opens_what_is_staged", async () => {
  const read = vi.spyOn(api, "remoteRead").mockRejectedValue("not read here");
  useWorkspace.setState({
    tabs: [{ id: "t", activePaneId: "p" }], activeTabId: "t",
    panes: { p: { id: "p", remote: true, sshProfile: "box", tmuxCc: { connectionId: "c", kept: "s" } } },
  } as never);
  holdHost("s", {
    at: "host", view: "changes", agreement: "yes",
    status: { found: { kind: "status", status, prefix: "" }, notes: [], at: "2026-12-28T10:00:00Z" },
  });
  expect(heldFor(useHostRead.getState(), "s").at).toBe("host");
  render(<HostProject view="changes"><p /></HostProject>);
  fireEvent.click(screen.getByText("in.txt"));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  expect(read.mock.calls[0]![2]).toMatchObject({ kind: "diff", path: "in.txt", staged: true });
});

it("forgetting_is_offered_where_the_hosts_reason_names_it", async () => {
  vi.spyOn(api, "browserProfileStatus").mockResolvedValue({ there: true } as Awaited<ReturnType<typeof api.browserProfileStatus>>);
  render(<KeptSignIns address="a.test" problem="Nothing was changed. “Forget everything” deletes it." />);
  expect(await screen.findByRole("button", { name: t("keptSignIns.forget") })).toBeTruthy();
});

it("a_test_that_got_no_answer_is_not_drawn_as_failed", async () => {
  vi.spyOn(api, "integrationList").mockResolvedValue([{
    kind: "slack", display: "Slack", tracker: false, host: null, host_example: null, hosts: [], sends: [],
    variable: "SLACK", variable_words: "SLACK", variable_set: true, connected: false,
    last_test: { at: "2026-12-28T10:00:00Z", words: "slack.com gave no answer in 10 s", ok: false },
  } as unknown as api.IntegrationRow]);
  render(<IntegrationsPanel />);
  expect(await screen.findByText(t("integrations.noAnswer"))).toBeTruthy();
  expect(screen.queryByText(t("integrations.failed"))).toBeNull();
});

it("two_switches_named_in_another_alphabet_are_described_apart", () => {
  render(
    <>
      <SwitchRow label="Звук" hint="Первый" on={false} onChange={() => {}} />
      <SwitchRow label="Язык" hint="Второй" on={false} onChange={() => {}} />
    </>,
  );
  const ids = screen.getAllByRole("switch").map((one) => one.getAttribute("aria-describedby"));
  expect(ids[0]).toBeTruthy();
  expect(new Set(ids).size).toBe(2);
});
