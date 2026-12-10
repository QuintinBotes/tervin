/**
 * What the log feed keeps, what it says about it, and what it refuses to hide.
 *
 * Two of these are about honesty rather than about lists. `runtime.unclassified` is the
 * event Tervin recorded and could not read, and the pointer to its stashed body is the
 * only way anybody ever finds out what it was — a feed that showed the summary and
 * dropped the pointer would be the surface for diagnosing an adapter with the evidence
 * thrown away. And a filter is only safe if every line it removes is counted, so
 * `filterLines` and `hiddenCount` are asserted together, as one arithmetic: kept plus
 * hidden is the total, for each of the three controls.
 *
 * The event shapes are the real ones. `TervinEvent` is the `serde` mirror of
 * `crates/tervin-core/src/events.rs` and `payload.type` is that file's `#[serde(tag =
 * "type")]`, so the last test here reads the Rust source and fails if a kind this module
 * classifies stops being a kind the Rust side emits. Nothing is stubbed: the module is
 * pure, which is why it is a module.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as api from "./api";
import {
  MAX_LOG_LINES,
  NO_LOG_FILTER,
  appendLogLine,
  filterLines,
  hiddenCount,
  lineFromEvent,
  lineFromPaneExit,
  lineFromPairingReset,
  lineFromSupervisorLost,
  linesFromDiagnostics,
  sourcesPresent,
  type LogLine,
} from "./logfeed";

/** An event as the host emits one, with the two fields a case is about overridden. */
function event(
  type: string,
  over: {
    summary?: string;
    pointer?: string | null;
    payload?: Record<string, unknown>;
  } = {},
): api.TervinEvent {
  const pointer = over.pointer === undefined ? "evt_1/raw" : over.pointer;
  return {
    id: "evt_1",
    thread_id: "thr_1",
    ts: "2026-08-12T09:14:02Z",
    agent: {
      runtime_id: "claude_code",
      display_name: "Claude Code",
      tier: "structured_agent",
    },
    project: null,
    cwd: null,
    summary: over.summary ?? "",
    raw:
      pointer === null
        ? null
        : { kind: "claude_code/stream", pointer, byte_len: 412, redacted: false },
    links: [],
    payload: { type, ...over.payload },
  };
}

/** A line, for the filter arithmetic, where only the filtered fields matter. */
function line(over: Partial<LogLine> = {}): LogLine {
  return {
    at: "2026-08-12T09:14:02Z",
    source: "thread",
    severity: "info",
    text: "command.started: cargo test --workspace",
    raw: null,
    ...over,
  };
}

describe("an event Tervin could not classify", () => {
  it("becomes_a_line_that_still_carries_the_pointer_to_its_raw_payload", () => {
    const unclassified = lineFromEvent(
      event("runtime.unclassified", {
        summary: "Unrecognised runtime message: stream_event",
        pointer: "evt_9/raw",
      }),
    );

    // The pointer is what `api.eventRawPayload` is called with, so this is the whole
    // difference between a line saying something happened and a line you can act on.
    expect(unclassified.raw).toBe("evt_9/raw");
    expect(unclassified.text).toContain("runtime.unclassified");
    expect(unclassified.text).toContain("Unrecognised runtime message: stream_event");
    // A gap in Tervin's reading of the runtime, not a failure of the user's work.
    expect(unclassified.severity).toBe("warning");
  });

  it("carries_no_pointer_rather_than_an_empty_one_when_the_adapter_stashed_no_body", () => {
    expect(lineFromEvent(event("runtime.unclassified", { pointer: null })).raw).toBeNull();
  });
});

describe("an event's severity", () => {
  it("is_the_one_the_parser_declared_when_the_event_declares_a_severity", () => {
    const detected = lineFromEvent(
      event("diagnostic.detected", {
        summary: "unused variable: `n`",
        payload: { severity: "warning" },
      }),
    );

    expect(detected.severity).toBe("warning");
  });

  it("falls_back_to_the_kind_when_a_declared_severity_is_not_one_of_the_four", () => {
    const detected = lineFromEvent(
      event("diagnostic.detected", { payload: { severity: "fatal" } }),
    );

    // `diagnostic.detected` is not in the table, so this is the recorded-and-not-judged
    // default rather than a word nobody recognises put where four are expected.
    expect(detected.severity).toBe("info");
  });

  it("is_error_only_for_the_kind_that_reports_something_going_wrong", () => {
    expect(lineFromEvent(event("thread.failed")).severity).toBe("error");
    // A denial is the gate working. Someone filtering for errors is looking for things
    // that broke, not for decisions that were taken.
    expect(lineFromEvent(event("permission.denied")).severity).toBe("warning");
    expect(lineFromEvent(event("command.started")).severity).toBe("info");
    // A kind this build has never seen is recorded, not judged.
    expect(lineFromEvent(event("runtime.something.new")).severity).toBe("info");
  });
});

describe("a pane's lifecycle", () => {
  it("says_no_status_was_reported_rather_than_reporting_a_zero_it_did_not_see", () => {
    const killed = lineFromPaneExit("pane_2", null, "2026-08-12T09:15:00Z");

    expect(killed.text).toContain("no status reported");
    expect(killed.text).not.toContain("status 0");
    expect(killed.severity).toBe("warning");
  });

  it("reads_a_clean_exit_as_information_and_a_non_zero_status_as_a_warning", () => {
    expect(lineFromPaneExit("pane_2", 0, "2026-08-12T09:15:00Z").severity).toBe("info");
    // `grep` exits 1 for finding nothing, which is why this is not an error — and it is
    // the thing someone opens the feed for, which is why it is not information either.
    const failed = lineFromPaneExit("pane_2", 1, "2026-08-12T09:15:00Z");
    expect(failed.severity).toBe("warning");
    expect(failed.text).toContain("status 1");
  });

  it("never_reports_a_lost_supervisor_as_a_process_that_exited", () => {
    const lost = lineFromSupervisorLost(
      "pane_2",
      "the socket closed.",
      "2026-08-12T09:16:00Z",
    );

    // The process may still be running; this window can only report that it stopped
    // being able to see. Saying "exited" here would offer a rerun of a live build.
    expect(lost.text).not.toContain("exited with");
    expect(lost.text).toContain("nothing was observed exiting");
    expect(lost.severity).toBe("error");
    expect(lost.source).toBe("pty");
  });
});

describe("a pane's command-start pairing", () => {
  it.each([
    [
      "start-marks",
      "command starts",
      "terminal marks without matching Block events",
      "released the rows they marked and kept the count, so those Blocks are drawn no card here",
    ],
    [
      "start-events",
      "command starts",
      "Block events without matching terminal marks",
      "kept the count, so the marks still to be parsed are spent against those events rather " +
        "than given to a later command",
    ],
    [
      "end-marks",
      "command ends",
      "terminal marks without matching Block events",
      "released the rows they marked and kept the count, so those Blocks are closed with no " +
        "observed end rather than with a later command's row",
    ],
    [
      "end-events",
      "command ends",
      "Block events without matching terminal marks",
      "kept the count, so the end marks still to be parsed are spent against those events " +
        "rather than given to a later command",
    ],
  ] as const)(
    "reports_unpaired_%s_and_what_the_recovery_actually_does_with_them",
    (direction, counted, pending, kept) => {
      const line = lineFromPairingReset("pane_2", 1025, direction, "2026-09-07T09:16:00Z");
      expect(line).toEqual({
        at: "2026-09-07T09:16:00Z",
        source: "pty",
        severity: "warning",
        text: `pane pane_2: counted 1025 ${counted} from ${pending}; ${kept}.`,
        raw: null,
      });
      // The count is of the queue that overflowed, and never of the other one. A pane that
      // crossed the tripwire on its end marks used to report "command starts", which is a
      // number it had not counted: the same kind of untrue sentence as the one below.
      if (direction.startsWith("end")) expect(line.text).not.toContain("command starts");
      // Never the sentence this replaced. "Headers at the cursor" named as the recovery's
      // cost the one thing the recovery exists to prevent: the cursor in the state this
      // fires in is a later command's row, so the reader was being promised a card in the
      // wrong place rather than the missing card they actually get.
      expect(line.text).not.toContain("at the cursor");
    },
  );
});

describe("an adapter diagnostic", () => {
  it("keeps_the_severity_the_adapter_gave_it_and_names_the_runtime_that_raised_it", () => {
    const lines = linesFromDiagnostics("codex", [
      { severity: "error", message: "no model reported", at: "2026-08-12T09:10:00Z" },
      { severity: "hint", message: "resume is per turn", at: "2026-08-12T09:10:01Z" },
    ]);

    expect(lines.map((l) => l.severity)).toEqual(["error", "hint"]);
    // The message is about the adapter and does not name it, which is useless with
    // three agents running.
    expect(lines[0]!.text).toBe("codex: no model reported");
    expect(lines.every((l) => l.source === "adapter")).toBe(true);
  });
});

describe("the sources a reader is offered", () => {
  it("omits_a_source_that_has_produced_nothing_rather_than_listing_it_empty", () => {
    const lines = [
      lineFromEvent(event("command.started")),
      lineFromPaneExit("pane_1", 0, "2026-08-12T09:15:00Z"),
    ];

    // `adapter` has raised nothing, so it is absent. Listing it at zero would be
    // indistinguishable on screen from a source that is broken.
    expect(sourcesPresent(lines)).toEqual(["thread", "pty"]);
    expect(sourcesPresent([])).toEqual([]);
  });

  it("stops_offering_a_source_once_the_ring_has_evicted_every_line_of_it", () => {
    const lines = [line({ source: "pty" }), line({ source: "thread" })];

    expect(sourcesPresent(lines.slice(1))).toEqual(["thread"]);
  });
});

describe("a filter accounts for every line it removes", () => {
  const lines = [
    line({ severity: "error", source: "thread", text: "thread.failed: the turn ended" }),
    line({ severity: "info", source: "thread", text: "command.started: cargo test" }),
    line({ severity: "warning", source: "pty", text: "pane 1: process exited with status 1" }),
    line({ severity: "info", source: "adapter", text: "codex: no model reported" }),
  ];

  it("keeps_every_line_when_nothing_is_filtered", () => {
    const kept = filterLines(lines, NO_LOG_FILTER);

    expect(kept).toHaveLength(lines.length);
    expect(hiddenCount(lines, kept)).toBe(0);
  });

  it("counts_the_lines_a_severity_filter_excluded_so_the_two_numbers_agree", () => {
    const kept = filterLines(lines, { ...NO_LOG_FILTER, severity: "info" });

    expect(kept).toHaveLength(2);
    // The state word says "info", so exactly info is shown: a filter that also showed
    // errors would be the control saying one thing and doing another.
    expect(kept.every((l) => l.severity === "info")).toBe(true);
    expect(kept.length + hiddenCount(lines, kept)).toBe(lines.length);
    expect(hiddenCount(lines, kept)).toBe(2);
  });

  it("counts_the_lines_a_source_filter_excluded_so_the_two_numbers_agree", () => {
    const kept = filterLines(lines, { ...NO_LOG_FILTER, source: "thread" });

    expect(kept).toHaveLength(2);
    expect(kept.length + hiddenCount(lines, kept)).toBe(lines.length);
    expect(hiddenCount(lines, kept)).toBe(2);
  });

  it("counts_the_lines_a_text_filter_excluded_so_the_two_numbers_agree", () => {
    const kept = filterLines(lines, { ...NO_LOG_FILTER, text: "CARGO" });

    // Matched without regard to case, and on the whole line — the kind leads the text
    // so that typing `command.` narrows to commands.
    expect(kept).toHaveLength(1);
    expect(kept.length + hiddenCount(lines, kept)).toBe(lines.length);
    expect(hiddenCount(lines, kept)).toBe(3);
  });

  it("hides_everything_the_three_controls_disagree_about_and_still_counts_it", () => {
    const kept = filterLines(lines, { severity: "info", source: "pty", text: "" });

    // No line is both, and the reader is told four lines are hidden rather than shown
    // an empty pane with no explanation.
    expect(kept).toHaveLength(0);
    expect(hiddenCount(lines, kept)).toBe(lines.length);
  });

  it("ignores_a_text_filter_that_is_only_whitespace_rather_than_matching_nothing", () => {
    expect(filterLines(lines, { ...NO_LOG_FILTER, text: "   " })).toHaveLength(lines.length);
  });
});

describe("the ring", () => {
  it("drops_its_oldest_line_rather_than_growing_past_its_bound", () => {
    let lines: LogLine[] = [];
    for (let n = 0; n < MAX_LOG_LINES + 10; n++) {
      lines = appendLogLine(lines, line({ text: `line ${n}` }));
    }

    expect(lines).toHaveLength(MAX_LOG_LINES);
    // Oldest first, newest last: "the bottom" is the newest line, which is what the
    // surface's pinned-to-the-bottom rule assumes.
    expect(lines[0]!.text).toBe("line 10");
    expect(lines[lines.length - 1]!.text).toBe(`line ${MAX_LOG_LINES + 9}`);
  });

  it("keeps_two_identical_lines_because_they_are_two_things_that_happened", () => {
    const repeated = line({ text: "pane 1: process exited with status 1" });

    expect(appendLogLine([repeated], repeated)).toHaveLength(2);
  });

  it("returns_a_new_array_so_a_subscriber_comparing_by_identity_sees_the_change", () => {
    const before: LogLine[] = [];
    const after = appendLogLine(before, line());

    expect(after).not.toBe(before);
    expect(before).toHaveLength(0);
  });
});

describe("the kinds this module names", () => {
  it("are_kinds_the_rust_side_actually_emits", () => {
    const repo = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
    const events = readFileSync(
      join(repo, "crates", "tervin-core", "src", "events.rs"),
      "utf8",
    );
    const emitted = new Set(
      [...events.matchAll(/#\[serde\(rename = "([a-z_]+\.[a-z_]+)"\)\]/g)].map((m) => m[1]!),
    );

    // A table keyed on a string is a table that can quietly stop matching anything. The
    // failure it would cause is silent: `thread.failed` renamed on the Rust side would
    // make every failure read as `info` in the one surface built to find failures.
    expect(emitted.size).toBeGreaterThan(10);
    for (const kind of [
      "thread.failed",
      "runtime.unclassified",
      "permission.denied",
      "diagnostic.detected",
    ]) {
      expect(emitted.has(kind), `${kind} is not a kind events.rs emits`).toBe(true);
    }
  });
});
