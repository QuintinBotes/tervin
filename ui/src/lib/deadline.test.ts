/**
 * The three deadline kinds, and the two things this derivation may never do.
 *
 * A unit test rather than a mounted one, because the claim is about the split and not about
 * where it is drawn: two surfaces read this and a third will, and a rule proved through one
 * of them is a rule the other two inherit by luck.
 *
 * The two refusals are asserted directly. **No countdown**: the word a request is under does
 * not change while the clock runs, only when the deadline passes, so nothing here can be
 * read as a number ticking down. **No average**: a row holding one open request and one that
 * has passed takes the passed one's word rather than anything between them.
 */

import { describe, expect, it } from "vitest";
import type * as api from "./api";
import { deadlineFor, deadlineKind } from "./deadline";

/** A held request as the host sends one, with or without the hook's deadline on it. */
function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req",
    action: "rm -rf ./build",
    kind: "command",
    cwd: "/repo",
    host: "local",
    thread_id: "thr_one",
    actor: "claude-code",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
    ...over,
  } as api.ApprovalRequest;
}

const NOW = Date.parse("2026-01-01T00:00:10Z");

describe("which deadline a held request is under", () => {
  it("says_an_agent_waits_for_as_long_as_you_take_where_nothing_holds_the_call", () => {
    // `holds_until` absent is the ACP gate and the `can_use_tool` bridge, both of which
    // block on the answer. It is the only thing on a request that separates the two kinds,
    // because the request carries no runtime name.
    const kind = deadlineKind(request({ holds_until: null }), NOW);
    expect(kind.word).toBe("waits for your answer");
    expect(kind.why).toBe("The agent waits for as long as you take.");
  });

  it("names_claude_codes_hook_and_the_three_and_a_half_seconds_it_holds_for", () => {
    const kind = deadlineKind(
      request({ holds_until: new Date(NOW + 3_000).toISOString() }),
      NOW,
    );
    expect(kind.word).toBe("held about 3.5 seconds");
    expect(kind.why).toContain("3.5 seconds");
  });

  it("says_the_answer_no_longer_stops_it_rather_than_counting_anything_down", () => {
    const kind = deadlineKind(
      request({ holds_until: new Date(NOW - 60_000).toISOString() }),
      NOW,
    );
    expect(kind.word).toBe("too late to stop it");
    // And the sentence behind it is the one that keeps the decision worth taking: it is
    // still recorded, still creates any grant asked for, and still meets the retry.
    expect(kind.why).toContain("still recorded");
  });

  it("draws_the_same_word_at_every_moment_before_the_deadline_rather_than_a_countdown", () => {
    // The refusal, stated as the thing a countdown would break: three readings a second
    // apart inside the hook's window are the same word, and none of them is a number.
    const held = request({ holds_until: new Date(NOW + 3_000).toISOString() });
    const words = [NOW, NOW + 1_000, NOW + 2_000].map((at) => deadlineKind(held, at).word);
    expect(new Set(words).size, "the word moved while the clock ran").toBe(1);
    expect(words[0]).not.toMatch(/\d+\s*s\b/);
  });

  it("gives_a_row_holding_two_requests_the_deadline_of_the_one_already_past", () => {
    // Never an average across the two kinds, which would describe neither. The weakest of
    // the things waiting decides, because that is the one whose answer no longer stops
    // anything, and the order the two arrive in does not change the answer.
    const open = request({ id: "open", holds_until: null });
    const gone = request({ id: "gone", holds_until: new Date(NOW - 60_000).toISOString() });
    expect(deadlineFor([open, gone], NOW)!.word).toBe("too late to stop it");
    expect(deadlineFor([gone, open], NOW)!.word).toBe("too late to stop it");
  });

  it("prefers_the_hook_over_an_open_wait_where_both_are_still_answerable", () => {
    const open = request({ id: "open", holds_until: null });
    const hook = request({ id: "hook", holds_until: new Date(NOW + 3_000).toISOString() });
    expect(deadlineFor([open, hook], NOW)!.word).toBe("held about 3.5 seconds");
  });

  it("says_nothing_at_all_where_nothing_is_waiting", () => {
    // Null rather than a fourth word: a column of deadlines that said "none" against every
    // agent simply working is a column nobody reads.
    expect(deadlineFor([], NOW)).toBeNull();
  });

  it("treats_a_stamp_it_cannot_read_as_one_that_still_reaches", () => {
    // `answerStillReaches`'s own direction, inherited rather than restated: of the two ways
    // to be wrong, telling somebody their answer arrived too late when it did not is the
    // one that stops them answering at all.
    expect(deadlineKind(request({ holds_until: "not a date" }), NOW).word).toBe(
      "held about 3.5 seconds",
    );
  });
});
