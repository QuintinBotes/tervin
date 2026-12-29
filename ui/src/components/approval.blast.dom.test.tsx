/**
 * @vitest-environment jsdom
 *
 * What the approval sheet says about where a command is pointed.
 *
 * The risk level cannot answer the question a person actually has in front of an Approve
 * button. `rm -rf node_modules` inside the worktree an agent was handed and the same line
 * two directories up classify identically — same program, same flags, same level — and
 * they are not the same decision. `crates/rules-engine/src/blast.rs` computes the
 * difference; these tests are about whether the sheet tells the truth with it.
 *
 * Two claims, and the second is the one that is easy to lose:
 *
 *  1. A path that leaves the worktree is shown, as written *and* resolved, with a phrase
 *     saying where it landed.
 *  2. The **widenings** are shown whether or not there are any paths, and above them.
 *     They are the reason the list is a floor rather than a ceiling. A sheet that renders
 *     three tidy rows and omits "and a glob in this line expands to something Tervin
 *     never saw" is claiming a precision the host explicitly refused to claim — which is
 *     worse than showing nothing, because a reader who takes in three rows has already
 *     decided by the time they find out.
 *
 * Nothing here asserts a count of anything, and there is none to assert: `BlastRadius`
 * carries no number on purpose.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { answerStillReaches, useWorkspace } from "../lib/store";
import { ApprovalSheet } from "./ApprovalSheet";

/** A held request, with whatever radius the case under test needs. */
function requestWith(blast: api.BlastRadius | undefined): api.ApprovalRequest {
  return {
    id: "req-blast",
    action: "rm -rf ../other/src",
    kind: "command",
    cwd: "/Users/dev/proj/wt/thr1",
    host: "local",
    thread_id: "thr1",
    actor: "claude-code",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    blast,
    reason: "Deletes files.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
  };
}

function show(blast: api.BlastRadius | undefined): HTMLElement {
  useWorkspace.setState({ pendingApprovals: [requestWith(blast)], notices: [] });
  return render(<ApprovalSheet />).container;
}

afterEach(cleanup);
beforeEach(() => {
  useWorkspace.setState({ pendingApprovals: [], notices: [] });
});

describe("Where the sheet says a command is pointed", () => {
  it("a_path_that_leaves_the_worktree_is_shown_as_written_and_as_resolved", () => {
    // Both spellings, because they answer different questions. `../other/src` is the
    // line the person is reading; `/Users/dev/proj/wt/other/src` is where that actually
    // lands, which is the thing they cannot work out at a glance.
    const container = show({
      named: [
        {
          text: "../other/src",
          resolved: "/Users/dev/proj/wt/other/src",
          reach: "inside_project",
          recursive: true,
        },
      ],
      widenings: [],
    });

    const paths = container.querySelector('[data-testid="approval-blast-paths"]');
    expect(paths, "the sheet drew no paths for a request that named one").not.toBeNull();
    const text = paths?.textContent ?? "";
    expect(text).toContain("../other/src");
    expect(text).toContain("/Users/dev/proj/wt/other/src");
    // The host's own phrase, not a second wording invented here.
    expect(text).toContain(api.REACH_LABEL.inside_project);
  });

  it("a_widening_is_shown_even_when_no_path_could_be_placed_at_all", () => {
    // The case that matters most and renders least: a line made entirely of
    // substitutions places nothing and may name the whole disk. A section that only
    // drew when there were paths would be silent exactly here.
    const container = show({
      named: [],
      widenings: [{ kind: "substitution", text: "$TARGET" }],
    });

    const said = container.querySelector('[data-testid="approval-widening-substitution"]');
    expect(said, "a line Tervin could not place said nothing at all").not.toBeNull();
    expect(said?.textContent ?? "").toContain("$TARGET");
  });

  it("the_widenings_are_read_before_the_paths_they_qualify", () => {
    // Order is the claim. A reader who takes in the path list first has already decided
    // by the time they reach "and a glob in this line expands to something Tervin never
    // saw" — so the qualification has to arrive before the thing it qualifies.
    const container = show({
      named: [
        {
          text: "./build",
          resolved: "/Users/dev/proj/wt/thr1/build",
          reach: "inside_worktree",
          recursive: true,
        },
      ],
      widenings: [{ kind: "recursive", program: "rm" }],
    });

    const widening = container.querySelector('[data-testid="approval-widening-recursive"]');
    const paths = container.querySelector('[data-testid="approval-blast-paths"]');
    expect(widening).not.toBeNull();
    expect(paths).not.toBeNull();
    expect(
      widening!.compareDocumentPosition(paths!) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the paths must come after the sentence that qualifies them",
    ).toBeTruthy();
  });

  it("a_request_with_nothing_to_say_about_paths_draws_no_section_at_all", () => {
    // `git push origin main`. A heading over an empty list is furniture around a fact
    // Tervin does not have, and it teaches the reader that the section is usually empty
    // — which is exactly when they stop looking at it.
    const container = show({ named: [], widenings: [] });
    expect(container.querySelector('[data-testid="approval-blast-paths"]')).toBeNull();
    expect(container.textContent).not.toContain("Where this is pointed");
  });

  it("a_request_from_a_build_that_had_no_blast_radius_draws_nothing_rather_than_claiming_safety", () => {
    // `blast` is optional on the wire. An absent one must not render as "this command
    // touches nothing", which is what an empty list under a confident heading says.
    const container = show(undefined);
    expect(container.textContent).not.toContain("Where this is pointed");
  });

  it("an_edit_says_its_reach_was_not_worked_out_though_the_host_sends_an_empty_radius", () => {
    // The host fills the field for every request (#512), so only `kind` tells an edit
    // from a command line that named nothing.
    useWorkspace.setState({
      pendingApprovals: [{ ...requestWith({ named: [], widenings: [] }), kind: "file_write" }],
      notices: [],
    });
    const { container } = render(<ApprovalSheet />);
    expect(container.querySelector('[data-testid="approval-reaches"]')?.textContent).toContain(
      "did not work this out",
    );
  });

  it("only_a_path_that_stayed_inside_the_worktree_is_drawn_quietly", () => {
    // The tone carries the whole signal at a glance, so it has to follow the reach and
    // not the risk level — which is `high` in both of these cases.
    const inside = show({
      named: [
        {
          text: "./build",
          resolved: "/Users/dev/proj/wt/thr1/build",
          reach: "inside_worktree",
          recursive: false,
        },
      ],
      widenings: [],
    });
    expect(
      inside.querySelector('[data-testid="approval-blast-paths"] [data-reach="outside"]'),
      "a path inside the worktree was drawn as a warning",
    ).toBeNull();
    cleanup();

    const outside = show({
      named: [
        {
          text: "/etc/hosts",
          resolved: "/etc/hosts",
          reach: "system_root",
          recursive: false,
        },
      ],
      widenings: [],
    });
    expect(
      outside.querySelector('[data-testid="approval-blast-paths"] [data-reach="outside"]'),
      "a path in a system directory was drawn as though it were ordinary",
    ).not.toBeNull();
  });

  it("the_one_sentence_that_matters_is_drawn_only_when_it_is_true", () => {
    // A line that appears on every approval is a line nobody reads by the third one, so
    // the lead has to be absent for the ordinary case and present for the one it is for.
    const inside = show({
      named: [
        {
          text: "./build",
          resolved: "/Users/dev/proj/wt/thr1/build",
          reach: "inside_worktree",
          recursive: false,
        },
      ],
      widenings: [],
    });
    expect(inside.querySelector('[data-testid="approval-leaves-worktree"]')).toBeNull();
    cleanup();

    const outside = show({
      named: [
        {
          text: "../other/src",
          resolved: "/Users/dev/proj/wt/other/src",
          reach: "inside_project",
          recursive: false,
        },
      ],
      widenings: [],
    });
    expect(
      outside.querySelector('[data-testid="approval-leaves-worktree"]'),
      "a command aimed at another Thread's checkout said nothing at the top",
    ).not.toBeNull();
  });

  it("every_reach_the_host_can_send_has_a_phrase_on_this_side", () => {
    // The union and the table are two lists that must not disagree. A reach with no
    // entry renders `undefined` beside a path, in a sheet whose whole job is to be read.
    const every: api.Reach[] = [
      "inside_worktree",
      "inside_project",
      "inside_home",
      "elsewhere",
      "system_root",
    ];
    for (const reach of every) {
      expect(api.REACH_LABEL[reach], `no phrase for ${reach}`).toBeTruthy();
    }
    expect(Object.keys(api.REACH_LABEL).sort()).toEqual([...every].sort());
  });
});

describe("Whether an answer can still reach the agent", () => {
  /** A held request with whatever deadline the case under test needs. */
  function held(holds_until: string | null): api.ApprovalRequest {
    return { ...requestWith(undefined), holds_until };
  }

  it("a_request_the_agent_still_waits_on_says_nothing_about_being_too_late", () => {
    // The strong case: an ACP agent blocked on `session/request_permission`, or Claude
    // Code's `can_use_tool` bridge. Neither has a deadline, and a line implying urgency
    // over one would push somebody into approving without reading.
    useWorkspace.setState({ pendingApprovals: [held(null)], notices: [] });
    const { container } = render(<ApprovalSheet />);
    expect(container.querySelector('[data-testid="approval-too-late"]')).toBeNull();
  });

  it("a_hook_request_whose_seconds_have_passed_says_the_answer_will_not_reach_it", () => {
    // Claude Code's `PreToolUse` hook gives the client five seconds and then treats the
    // hook as a non-blocking error, which means the tool runs. A person reading a queue
    // arrives after that. Offering Approve as though it would still stop the action is
    // the untruth `ArbiterDecision::Unanswered` was added to end, one layer up.
    useWorkspace.setState({
      pendingApprovals: [held(new Date(Date.now() - 60_000).toISOString())],
      notices: [],
    });
    const { container } = render(<ApprovalSheet />);
    const said = container.querySelector('[data-testid="approval-too-late"]');
    expect(said, "an expired hold said nothing").not.toBeNull();
    expect(said?.textContent ?? "").toContain("stopped waiting");
  });

  it("the_top_of_the_sheet_stops_saying_a_refusal_refuses_once_the_deadline_has_passed", () => {
    const top = (holds_until: string | null) => {
      useWorkspace.setState({ pendingApprovals: [held(holds_until)], notices: [] });
      const { container, unmount } = render(<ApprovalSheet />);
      const said = container.textContent ?? "";
      const gate = container.querySelector('[data-testid="approval-gate"]')?.textContent;
      unmount();
      return { said, gate };
    };
    const open = top(new Date(Date.now() + 60_000).toISOString());
    expect(open.said).toContain("Refusing actually refuses");
    expect(open.gate).toBe("can be stopped");

    const past = top(new Date(Date.now() - 60_000).toISOString());
    expect(past.said).not.toContain("Refusing actually refuses");
    expect(past.said).toContain("its deadline has passed");
    expect(past.gate).toBe("cannot be stopped");
  });

  it("a_sheet_left_open_past_the_deadline_says_so_without_anything_else_changing", () => {
    vi.useFakeTimers();
    try {
      useWorkspace.setState({
        pendingApprovals: [held(new Date(Date.now() + 3_000).toISOString())],
        notices: [],
      });
      const { container } = render(<ApprovalSheet />);
      expect(container.textContent).toContain("Refusing actually refuses");
      act(() => void vi.advanceTimersByTime(3_010));
      expect(container.textContent).not.toContain("Refusing actually refuses");
      expect(container.textContent).toContain("stopped waiting");
    } finally {
      vi.useRealTimers();
    }
  });

  it("an_expired_request_keeps_its_buttons_because_the_decision_is_still_worth_taking", () => {
    // Not disabled and not removed. Answering is recorded, creates any grant that was
    // asked for, and meets the agent's retry — what it cannot do is stop the attempt
    // that already went. A disabled button would throw away all of that to communicate
    // one half of it.
    useWorkspace.setState({
      pendingApprovals: [held(new Date(Date.now() - 60_000).toISOString())],
      notices: [],
    });
    const { container } = render(<ApprovalSheet />);
    const approve = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Allow once",
    );
    expect(approve, "the sheet stopped offering an answer").toBeDefined();
    expect(approve?.disabled).toBe(false);
  });

  it("a_deadline_that_cannot_be_read_is_treated_as_still_reachable", () => {
    // Of the two ways to be wrong, telling somebody their answer arrived too late when
    // it did not is the one that stops them answering at all.
    expect(answerStillReaches(held("not a timestamp"), Date.now())).toBe(true);
    expect(answerStillReaches(held(null), Date.now())).toBe(true);
  });

  it("the_deadline_is_read_at_the_instant_asked_about_rather_than_from_a_clock", () => {
    // `now` is a parameter so the claim is testable without waiting, and so two surfaces
    // asking at the same moment cannot disagree.
    const at = Date.parse("2026-01-01T00:00:10Z");
    const request = held("2026-01-01T00:00:10Z");
    expect(answerStillReaches(request, at)).toBe(true);
    expect(answerStillReaches(request, at + 1)).toBe(false);
  });
});
