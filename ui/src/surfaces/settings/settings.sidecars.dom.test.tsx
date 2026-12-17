/**
 * @vitest-environment jsdom
 *
 * Spec 041 T008: the Sidecars group in Settings, Advanced. Every row is the host's
 * `sidecar::list`, stubbed at the IPC boundary; what is drawn is the shipped component.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { t } from "../../lib/strings";
import { SidecarsSection } from "./sidecars";
import { groupsOf } from "./useSettings";

const OFF =
  "Sidecars speak over the control socket. Turn on external control under Settings, in Bridge.";

function row(over: Partial<api.SidecarRow> = {}): api.SidecarRow {
  return {
    name: "indexer",
    command: "bin/index --watch 'two words'",
    cwd: null,
    restart: "on_failure",
    running: false,
    note: "Not started.",
    stopped: null,
    unmet: [],
    files: [{ path: "bin/index", sha256: "ab".repeat(32) }],
    ...over,
  };
}

function list(rows: api.SidecarRow[], over: Partial<api.SidecarList> = {}): api.SidecarList {
  return {
    project: "/work/project",
    shown: "~/work/project",
    digest: "d".repeat(64),
    problem: null,
    rows,
    capability:
      "Partial: tested with scripts and a real socket; a sidecar has not been observed running in the built app.",
    not_covered:
      "Files from this repository that a sidecar's command line names are listed with their SHA-256, and a change to one stops it. Files the program reads after it starts are not checked.",
    ...over,
  };
}

async function show(listed: api.SidecarList) {
  vi.spyOn(api, "sidecarList").mockResolvedValue(listed);
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(<SidecarsSection />);
  });
  await waitFor(() => expect(api.sidecarList).toHaveBeenCalled());
  return view;
}

beforeEach(() => vi.restoreAllMocks());
afterEach(cleanup);

describe("Sidecars in Settings", () => {
  it("is_a_group_under_advanced", () => {
    expect(groupsOf("advanced").map((g) => g.id)).toContain("sidecars");
  });

  it("a_sidecar_row_shows_its_full_command_line", async () => {
    const view = await show(list([row()]));
    await waitFor(() => expect(view.getByText("bin/index --watch 'two words'")).toBeTruthy());
    expect(view.container.textContent).toContain("bin/index");
    expect(view.container.textContent).toContain("ab".repeat(4));
  });

  it("each_unmet_condition_is_named_on_the_row_and_start_is_not_offered", async () => {
    const view = await show(list([row({ unmet: [OFF, "You have not consented."] })]));
    await waitFor(() => expect(view.container.textContent).toContain(OFF));
    expect(view.container.textContent).toContain("You have not consented.");
    expect(view.queryByRole("button", { name: /Start/ })).toBeNull();
  });

  it("start_sends_back_what_the_row_showed", async () => {
    const listed = list([row()]);
    const start = vi.spyOn(api, "sidecarStart").mockResolvedValue({ state: "running" });
    const view = await show(listed);
    const button = await waitFor(() => view.getByRole("button", { name: "Start indexer" }));
    await act(async () => fireEvent.click(button));
    expect(start).toHaveBeenCalledWith(listed, listed.rows[0]);
  });

  it("a_stopped_sidecar_says_whether_the_file_changed_or_it_kept_failing", async () => {
    const changed = "Stopped because .tervin/ changed since it was started. Read it again to start it.";
    const failing = "Stopped: it failed five times in ten minutes, so Tervin stopped restarting it.";
    const view = await show(
      list([row({ name: "a", stopped: changed, note: changed }), row({ name: "b", stopped: failing, note: failing })]),
    );
    await waitFor(() => expect(view.container.textContent).toContain(changed));
    expect(view.container.textContent).toContain(failing);
  });

  it("the_log_is_drawn_as_the_sidecars_own_words", async () => {
    vi.spyOn(api, "sidecarLog").mockResolvedValue("<b>not markup</b>\nline two");
    const view = await show(list([row({ running: true, note: "Running." })]));
    const button = await waitFor(() => view.getByRole("button", { name: "Log of indexer" }));
    await act(async () => fireEvent.click(button));
    const log = await waitFor(() => view.getByTestId("sidecar-log-indexer"));
    expect(log.textContent).toContain("<b>not markup</b>");
    expect(log.querySelector("b")).toBeNull();
    expect(view.container.textContent).toContain("indexer's own words");
  });

  it("the_section_says_sidecars_are_partial_and_what_was_not_observed", async () => {
    const view = await show(list([row()]));
    await waitFor(() => expect(view.container.textContent).toContain("Partial"));
    expect(view.container.textContent).toContain("not been observed running in the built app");
  });

  it("the_consent_sheet_says_the_sidecars_network_traffic_is_not_watched", () => {
    expect(t("workspace.reach.sidecars")).toContain("network");
    expect(t("workspace.reach.sidecars")).toContain("does not watch");
  });

  it("a_file_that_cannot_be_used_is_said_and_lists_no_sidecar", async () => {
    const view = await show(list([], { problem: "sidecars.toml could not be read: sidecar 1 and sidecar 2 are both named \"a\"" }));
    await waitFor(() => expect(view.container.textContent).toContain("both named"));
    expect(view.queryByRole("button", { name: /Start/ })).toBeNull();
  });
});

describe("review round 2", () => {
  it("reads_the_rows_again_while_the_group_is_open", async () => {
    vi.useFakeTimers();
    try {
      const listed = vi.spyOn(api, "sidecarList").mockResolvedValue(list([row()]));
      await act(async () => {
        render(<SidecarsSection />);
      });
      const first = listed.mock.calls.length;
      await act(async () => {
        vi.advanceTimersByTime(2100);
      });
      expect(listed.mock.calls.length).toBeGreaterThan(first);
    } finally {
      vi.useRealTimers();
    }
  });
});
