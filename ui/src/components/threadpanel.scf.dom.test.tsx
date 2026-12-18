/**
 * @vitest-environment jsdom
 *
 * A followed SCF run (spec 042 US2) is SCF's: the composer, Stop and every approval control
 * are absent, each replaced by one sentence. `crates/tervin-app/tests/forge_stream.rs` holds
 * what the host writes into the Thread; this holds what the panel offers on it.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

function followed(): ThreadView {
  return {
    id: "thr_scf",
    profileId: null,
    runtimeId: "scf",
    title: "SCF run r-1 at scf.test",
    state: "disconnected",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
  } as unknown as ThreadView;
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);
  useWorkspace.setState({
    threads: { thr_scf: followed() },
    activeThreadId: "thr_scf",
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

function said(id: string, summary: string, payload: api.TervinEvent["payload"]): api.TervinEvent {
  return {
    id,
    thread_id: "thr_scf",
    ts: "2026-12-17T09:41:00Z",
    agent: { runtime_id: "scf", display_name: "SCF", tier: "structured" },
    project: null,
    cwd: null,
    summary,
    raw: null,
    links: [],
    payload,
  };
}

describe("a followed SCF run", () => {
  it("draws_gated_by_scf_a_gap_and_a_lost_stream_as_the_host_wrote_them_and_never_tervins_gate", () => {
    useWorkspace.setState({
      threads: {
        thr_scf: {
          ...followed(),
          events: [
            said("e1", "gated by SCF: push to main refused", {
              type: "permission.denied", action: "push to main refused", authority: "provider_native", reason: "gated by SCF",
            }),
            said("e2", "SCF sent no event 7. This Thread may be incomplete.", { type: "runtime.unclassified", source_type: "scf.gap" }),
            said("e3", "Tervin lost the stream at 09:41. The run may still be going in SCF.", { type: "runtime.unclassified", source_type: "scf.lost" }),
          ],
        },
      },
    });
    const { container } = render(<ThreadPanel />);
    const text = container.textContent ?? "";
    expect(text).toContain("gated by SCF: push to main refused");
    expect(text).toContain("SCF sent no event 7");
    expect(text).toContain("The run may still be going in SCF.");
    expect(text).not.toMatch(/denied by Tervin|approved by Tervin|Tervin denied/i);
    expect(text).not.toMatch(/\bfailed\b/i);
  });

  it("the_composer_stop_and_approval_controls_are_replaced_by_one_sentence", () => {
    const { getByTestId, queryByRole, queryByTestId, container } = render(<ThreadPanel />);
    expect(getByTestId("scf-notice").textContent).toContain("This run is SCF's. Steer it in SCF.");
    expect(container.querySelector("textarea")).toBeNull();
    expect(queryByTestId("thread-end-confirm")).toBeNull();
    expect(queryByRole("button", { name: /^(stop|end thread|interrupt|approve|allow|deny)$/i })).toBeNull();
  });

  it("stopping_following_asks_the_host_to_stop_and_touches_nothing_in_scf", async () => {
    const unfollow = vi.spyOn(api, "scfUnfollow").mockResolvedValue(true);
    const stop = vi.spyOn(api, "threadStop");
    const { getByRole } = render(<ThreadPanel />);
    fireEvent.click(getByRole("button", { name: "Stop following" }));
    await waitFor(() => expect(unfollow).toHaveBeenCalledWith("thr_scf"));
    expect(stop).not.toHaveBeenCalled();
  });
});
