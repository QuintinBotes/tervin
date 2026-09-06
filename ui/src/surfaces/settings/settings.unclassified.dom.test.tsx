/**
 * @vitest-environment jsdom
 *
 * Tervin's own blind spots, counted on a surface.
 *
 * Spec 11.2. Every adapter already keeps what it cannot classify — `CONTRIBUTING.md`
 * requires it — and nothing counted the result, so subagent `task_progress` was being
 * recorded and discarded at the same time for months. The claim asserted here is that
 * the number is on a surface a user can reach, attributed to the runtime that produced
 * it, and that the message behind it can be read as the runtime sent it.
 *
 * The honesty half is the second test and it is the one that constrains the design: a
 * runtime with nothing unclassified draws no row, because "0 unclassified" would claim
 * Tervin has looked at everything that runtime sends and it only knows that about one
 * that has sent something. Same argument as the completion row, which since spec 21.8 is
 * a field or two up the same tab.
 *
 * Two commands are stood in for, in the shapes `crates/tervin-app/src/commands.rs`
 * defines — a jsdom process has no Tauri host, so the IPC boundary is the one thing
 * that cannot be real here. What the store actually counts is asserted against a real
 * SQLite database in `crates/block-engine/src/store.rs`
 * (`each_runtimes_unclassified_events_are_counted_against_that_runtime`), and that the
 * two commands exist on the Rust side is asserted by `lib/ipc.registered.test.ts`. This
 * file asserts what the surface does with the answers.
 *
 * The store action is deliberately *not* stubbed: `refreshAgentsUnclassified` is what
 * decides whether a failed read empties the list, so the tests drive the real one.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

/** One runtime's row, in the shape `commands::agents_unclassified` returns. */
function row(over: Partial<api.UnclassifiedRuntime> = {}): api.UnclassifiedRuntime {
  return {
    runtime_id: "claude-code",
    runtime_name: "Claude Code",
    count: 3,
    // The adapter's own wording, from `claude/normalize.rs`. Composed in Rust, so a
    // sentence this component invented would be visibly different.
    newest_summary: "Unrecognised runtime message: rate_limit_event",
    newest_ts: new Date().toISOString(),
    raw_pointer: "evt_9",
    raw_redacted: false,
    ...over,
  };
}

beforeEach(() => {
  // A count left behind by one test would decide what the next one draws, and the
  // second test's whole claim is that nothing is drawn.
  useWorkspace.setState({ agentsUnclassified: null, notices: [] });
  vi.spyOn(api, "agentsUnclassified").mockResolvedValue([]);
  vi.spyOn(api, "eventRawPayload").mockResolvedValue(null);
});

afterEach(cleanup);

/**
 * Settings, open on Bridge, with the mount fetch flushed.
 *
 * Bridge and not Agents since spec 21.8: the count is a fact about the wire rather than
 * about which agent to run, and it moved there rather than being drawn in both.
 * `settings.bridge.dom.test.tsx` is what asserts the move — that it is in Bridge and
 * gone from Agents — so what these keep asserting is what the field itself does.
 */
async function bridgeSection() {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-advanced"));
  fireEvent.click(view.getByTestId("settings-nav-bridge"));
  await act(async () => {});
  return view;
}

describe("what each runtime sent that Tervin could not read", () => {
  it("counts_each_runtime_separately_and_names_it", async () => {
    // Two runtimes with different numbers, because a single total would say Tervin has
    // a blind spot without saying whose protocol moved — which is the question a person
    // opening this actually has.
    vi.mocked(api.agentsUnclassified).mockResolvedValue([
      row({ count: 12 }),
      row({
        runtime_id: "codex",
        runtime_name: "Codex",
        count: 1,
        newest_summary: "Unrecognised runtime message: item turn.diff",
        raw_pointer: "evt_3",
      }),
    ]);

    const view = await bridgeSection();
    const rows = view.getAllByTestId("unclassified-runtime");
    expect(rows).toHaveLength(2);

    expect(rows[0]!.getAttribute("data-runtime-id")).toBe("claude-code");
    expect(rows[0]!.textContent).toContain("Claude Code");
    expect(rows[0]!.textContent).toContain("12 messages");
    // The adapter's line reaches the reader rather than being replaced by a count.
    expect(rows[0]!.textContent).toContain("Unrecognised runtime message: rate_limit_event");

    expect(rows[1]!.getAttribute("data-runtime-id")).toBe("codex");
    // Singular, because "1 messages" is the tell that nobody read the row on screen.
    expect(rows[1]!.textContent).toContain("1 message");
    expect(rows[1]!.textContent).not.toContain("1 messages");
  });

  it("says_nothing_when_no_runtime_has_sent_anything_unclassified", async () => {
    // The honesty half. The backend answers with an empty list — every runtime it has
    // events for classified all of them — and the correct drawing is nothing at all.
    // A row per installed runtime reading "0" would be a capability claimed from
    // configuration: Tervin knows it modelled everything *this* runtime sent, not that
    // it models everything the runtime can send.
    const view = await bridgeSection();

    await waitFor(() => expect(api.agentsUnclassified).toHaveBeenCalled());
    expect(view.queryAllByTestId("unclassified-runtime")).toEqual([]);
    expect(view.container.textContent).not.toContain("Messages Tervin could not classify");
  });

  it("opens_the_stored_message_only_when_asked_and_shows_what_was_stored", async () => {
    // The other half of "kept rather than dropped": the body has to be reachable, or
    // the count is a number with nothing behind it. Not fetched on render — a section
    // that read every payload on open would pull the whole discard bucket over IPC to
    // draw four lines.
    const body = '{"type":"rate_limit_event","rate_limit":{"status":"throttled"}}';
    vi.mocked(api.agentsUnclassified).mockResolvedValue([row()]);
    vi.mocked(api.eventRawPayload).mockResolvedValue(body);

    const view = await bridgeSection();
    expect(api.eventRawPayload).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole("button", { name: "Show message" }));
    await waitFor(() => expect(view.getByTestId("unclassified-raw").textContent).toBe(body));
    // The pointer the row carried, not one composed here: they are the same string on
    // both sides of the boundary and nothing else joins them.
    expect(api.eventRawPayload).toHaveBeenCalledWith("evt_9");
    // Nothing was stripped, so nothing claims it was.
    expect(view.queryByTestId("unclassified-redacted")).toBeNull();

    fireEvent.click(view.getByRole("button", { name: "Hide message" }));
    expect(view.queryByTestId("unclassified-raw")).toBeNull();
  });

  it("marks_a_stored_message_that_was_redacted_before_showing_it", async () => {
    // `redacted` exists so an export can state what it stripped. A payload drawn
    // without the mark is claiming to be the runtime's message verbatim, which is the
    // quiet kind of wrong the honesty rule is about — so the mark is above the text,
    // not beside it.
    vi.mocked(api.agentsUnclassified).mockResolvedValue([row({ raw_redacted: true })]);
    vi.mocked(api.eventRawPayload).mockResolvedValue('{"token":"[redacted]"}');

    const view = await bridgeSection();
    fireEvent.click(view.getByRole("button", { name: "Show message" }));

    const mark = await view.findByTestId("unclassified-redacted");
    expect(mark.textContent).toContain("not what the runtime sent, in full");
    // Awaited, not read straight away: the mark is drawn from the row and the text
    // arrives over IPC, so reading the body synchronously here would be asserting
    // against whichever finished first.
    const raw = await view.findByTestId("unclassified-raw");
    expect(mark.compareDocumentPosition(raw) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("offers_no_control_for_an_event_whose_body_was_never_stored", async () => {
    // Events appended with no raw body are real — `pane_agents` and `tasks` both do it.
    // A "Show message" button there would open an empty sheet, and a disabled one is
    // the silent dead end DESIGN.md rejects, so the row states the absence instead.
    vi.mocked(api.agentsUnclassified).mockResolvedValue([
      row({ raw_pointer: null, raw_redacted: null }),
    ]);

    const view = await bridgeSection();
    const entry = view.getByTestId("unclassified-runtime");

    expect(entry.textContent).toContain("No message body was kept");
    expect(entry.querySelector("button")).toBeNull();
    expect(api.eventRawPayload).not.toHaveBeenCalled();
  });

  it("keeps_the_last_count_when_the_read_fails_rather_than_reporting_zero", async () => {
    // An empty list is the sentence "nothing was dropped", and a failed database read
    // is not evidence of that. The failure is said in the rail and the rows stay.
    useWorkspace.setState({ agentsUnclassified: [row({ count: 7 })] });
    vi.mocked(api.agentsUnclassified).mockRejectedValue({
      code: "db_error",
      message: "database is locked",
    });

    const view = await bridgeSection();

    await waitFor(() => expect(api.agentsUnclassified).toHaveBeenCalled());
    expect(view.getByTestId("unclassified-runtime").textContent).toContain("7 messages");
    expect(useWorkspace.getState().notices.at(-1)).toContain("database is locked");
  });
});
