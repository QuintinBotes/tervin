/**
 * @vitest-environment jsdom
 *
 * What the Threads column draws that is not an agent, and how much of it a reader passes.
 *
 * Moved from `components/agentdeck.chrome.dom.test.tsx`, whose first two claims are these.
 * The column is a list somebody scans, and everything above the first card is something
 * they scan past. Neither fact is a rendering defect: every control worked, and every
 * other test on this surface passed while both were true. They are facts about the
 * *arrangement*.
 *
 * - **The list's own controls had a band each.** The filter box appears at five Threads
 *   and the clearing control at one stored Thread, and on separate rows the ordinary
 *   workspace opened the list with two full-width bands before the first agent. They are
 *   the same kind of control: neither is about a card, and both are about the list.
 * - **Each keeps its own threshold.** Merging the two bands must not have merged the two
 *   conditions, and a band with nothing in it is not drawn at all.
 *
 * Both are asserted structurally, because that is what the arrangement is. The words are
 * unchanged and a claim about them would pass either way.
 *
 * The file's other two claims went to `surfaces/agents/agents.table.dom.test.tsx`, where
 * the Agents surface answers for them: its table carries one kebab per row rather than the
 * three hover-revealed controls the Deck drew, which is the same argument those tests were
 * written under carried further. This column carries one kebab per card for the same
 * reason, and Plan is not one of its rows.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { ThreadsColumn } from "./ThreadsColumn";

/** A Thread as the column receives one. */
function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_deck",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "fix the flaky auth test",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/**
 * Six cards, every one of them stored.
 *
 * Six rather than five because the filter box's threshold is five and a list sitting
 * exactly on a threshold is a test that passes on the boundary and says nothing about
 * either side of it. `storedOnly` is what puts the clearing control on screen, so this is
 * the workspace in which both of the list's own controls are drawn at once, which is the
 * only one where their arrangement can be compared.
 */
function busy(): Record<string, ThreadView> {
  return Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [
      `thr_${i}`,
      thread({ id: `thr_${i}`, title: `thread number ${i}`, storedOnly: true }),
    ]),
  );
}

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    surface: "terminal",
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    costPoints: {},
    tasks: [],
    keybindings: {},
    threadsLoaded: "loaded",
  });
});

describe("the column's own chrome, above the list", () => {
  it("puts_the_list_s_two_controls_in_one_band_rather_than_a_band_each", () => {
    useWorkspace.setState({ threads: busy() });
    const view = render(<ThreadsColumn />);

    const filter = view.getByTestId("threads-filter");
    const forgetAll = view.getByTestId("threads-forget-all");

    // The claim: one band. Asserted as a shared parent rather than by counting rows,
    // because the count would have to be told which rows are chrome and which are group
    // headings, and a test that has to be told that is a test that can be told wrong.
    expect(
      filter.parentElement,
      "the filter box and the clearing control are back in separate bands",
    ).toBe(forgetAll.parentElement);

    // And the band is above the list rather than inside it: the first group heading comes
    // after it, which is what makes it chrome rather than a card.
    const column = view.getByRole("region", { name: "Threads" });
    const order = [...column.querySelectorAll<HTMLElement>("[data-testid]")].map((el) =>
      el.getAttribute("data-testid"),
    );
    expect(order.indexOf("threads-filter")).toBeLessThan(order.indexOf("threads-group-working"));
    expect(order.indexOf("threads-forget-all")).toBeLessThan(
      order.indexOf("threads-group-working"),
    );
  });

  it("keeps_each_control_on_the_threshold_that_already_decided_whether_to_draw_it", () => {
    // Merging two bands into one must not have merged the two conditions. A single stored
    // Thread is under the filter's threshold of five and over the clearing control's of
    // one, so exactly one of the pair belongs on screen, and the band is still drawn
    // because it has something in it.
    useWorkspace.setState({ threads: { thr_deck: thread({ storedOnly: true }) } });
    const view = render(<ThreadsColumn />);

    expect(view.queryByTestId("threads-filter")).toBeNull();
    expect(view.queryByTestId("threads-forget-all")).not.toBeNull();

    // And nothing at all where neither has anything to do, which is the rule this band
    // inherits from the two it replaced: a bar that is always present and usually empty
    // is furniture between the reader and the cards.
    cleanup();
    useWorkspace.setState({ threads: { thr_deck: thread() } });
    const quiet = render(<ThreadsColumn />);
    expect(quiet.queryByTestId("threads-filter")).toBeNull();
    expect(quiet.queryByTestId("threads-forget-all")).toBeNull();
  });
});

describe("Clear history's confirmation", () => {
  it("counts_every_recorded_thread_and_not_only_the_page_the_column_holds", async () => {
    // #359. The column holds the 60 most recent rows; Clear history deletes all of them, so
    // a count of the column said 60 and then deleted 61.
    useWorkspace.setState({ threads: busy() });
    vi.spyOn(api, "threadsRecent").mockResolvedValue(
      Array.from({ length: 61 }, (_, i) => ({ id: `thr_${i}` })) as unknown as api.StoredThread[],
    );
    const view = render(<ThreadsColumn />);
    fireEvent.click(view.getByTestId("threads-forget-all"));
    expect(await view.findByText(/Forget 61 recorded Threads\?/)).not.toBeNull();
  });
});
