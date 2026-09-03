/**
 * @vitest-environment jsdom
 *
 * A notice takes itself away, and the three cases where it must not.
 *
 * Asked for from the running app: notices sat on the rail until somebody pressed
 * Dismiss, so a "Copied." from an hour ago was still squeezing the terminal. The rail is
 * `flex: none` above zone 2, so every row it holds comes out of the only region that
 * shrinks.
 *
 * The care is all in what a timeout is *not*. `dismissNotice` records the sentence in
 * `dismissedNotices` and the backend refuses to raise a string it already holds, so
 * dismissing is the user saying they have read something and it is remembered. A clock
 * running out is nobody saying anything. If the timeout used that route, a notice that
 * expired unread could never be shown to that user again, which is the honesty rule
 * broken by a convenience.
 *
 * So the three claims below are the ones worth the file: the row goes on its own, it
 * goes through `clearNotice` so nothing is remembered, and it does not go while there is
 * any reason to think the sentence has not been read.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ToastHost } from "./shell/ToastHost";
import { useWorkspace } from "./lib/store";

/** What `document.visibilityState` answers, which jsdom fixes at "visible". */
function visibility(state: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", {
    value: state,
    configurable: true,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  visibility("visible");
  useWorkspace.setState({ notices: [], dismissedNotices: [], clipboardRequests: [], toasts: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Push a sentence into the host and draw it. */
function hostWith(...notices: string[]) {
  useWorkspace.setState({ notices });
  return render(<ToastHost />);
}

describe("a notice on the rail", () => {
  it("takes_itself_away_once_it_has_been_there_long_enough_to_read", () => {
    hostWith("Copied.");
    expect(screen.getAllByTestId("notice")).toHaveLength(1);

    act(() => void vi.advanceTimersByTime(5_000));

    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("does_not_record_it_as_read_so_the_same_sentence_can_be_raised_again", () => {
    // The claim this file exists for. `dismissNotice` writes to `dismissedNotices` and
    // the backend refuses a string it already holds, so a timeout taking that route
    // would silence the sentence permanently for a user who never saw it.
    hostWith("The clipboard refused the write, so nothing was copied.");

    act(() => void vi.advanceTimersByTime(10_000));

    expect(useWorkspace.getState().notices).toEqual([]);
    expect(useWorkspace.getState().dismissedNotices).toEqual([]);
  });

  it("records_it_as_read_when_the_dismiss_control_is_pressed", () => {
    // The other half, and what makes the assertion above a distinction rather than a
    // description: pressing Dismiss really does remember.
    hostWith("Copied.");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(useWorkspace.getState().notices).toEqual([]);
    expect(useWorkspace.getState().dismissedNotices).toEqual(["Copied."]);
  });

  it("stays_while_the_pointer_is_over_it", () => {
    // A sentence being read is not taken away mid-sentence.
    hostWith("Copied.");
    fireEvent.pointerEnter(screen.getByTestId("notice").firstElementChild!);

    act(() => void vi.advanceTimersByTime(60_000));

    expect(useWorkspace.getState().notices).toEqual(["Copied."]);
  });

  it("starts_the_clock_again_from_the_top_when_the_pointer_leaves", () => {
    hostWith("Copied.");
    const toast = screen.getByTestId("notice").firstElementChild!;
    fireEvent.pointerEnter(toast);
    act(() => void vi.advanceTimersByTime(60_000));
    fireEvent.pointerLeave(toast);

    // Not gone immediately, which is what resuming a spent remainder would do.
    act(() => void vi.advanceTimersByTime(2_000));
    expect(useWorkspace.getState().notices).toEqual(["Copied."]);

    act(() => void vi.advanceTimersByTime(4_000));
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("stays_while_a_keyboard_reader_is_inside_it", () => {
    // Focus and not only hover: somebody moving through the rail with the keyboard has
    // no pointer to hold still, and the Dismiss button in the row is focusable.
    hostWith("Copied.");
    fireEvent.focus(screen.getByRole("button", { name: "Dismiss" }));

    act(() => void vi.advanceTimersByTime(60_000));

    expect(useWorkspace.getState().notices).toEqual(["Copied."]);
  });

  it("does_not_run_the_clock_while_the_window_is_hidden", () => {
    // The case most worth keeping. A notice raised while you are in another application
    // is the one you most need to still be there, and a timer that ran in the background
    // would be certain to have eaten exactly that one.
    visibility("hidden");
    hostWith("Copied.");

    act(() => void vi.advanceTimersByTime(60_000));
    expect(useWorkspace.getState().notices).toEqual(["Copied."]);

    // And it starts when the window comes back, rather than never.
    visibility("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      vi.advanceTimersByTime(5_000);
    });
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("gives_a_longer_sentence_longer_before_it_goes", () => {
    // The rail carries "Copied." and two-line refusals, and one number cannot be right
    // for both. Asserted as an ordering rather than against a duration, because the
    // words-per-minute figure is a judgement and pinning it here would make this test a
    // second copy of it.
    const long =
      "The clipboard refused the write, so nothing was copied. The selection is still " +
      "there, and Command-C copies it. This is a permission the browser decides and not " +
      "a fact about what you selected, so trying again after focusing the window works.";
    hostWith(long);

    act(() => void vi.advanceTimersByTime(5_000));
    expect(useWorkspace.getState().notices, "a long notice went at the short floor").toEqual([
      long,
    ]);

    act(() => void vi.advanceTimersByTime(15_000));
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("leaves_a_question_alone_because_a_program_is_waiting_on_the_answer", () => {
    // Clipboard requests share the rail and are not notices: each is a program still
    // waiting. Nothing here may take one away, and the rail draws them above the
    // notices for the same reason.
    useWorkspace.setState({
      notices: ["Copied."],
      clipboardRequests: [
        {
          id: "req-1",
          paneId: "pane_1",
          host: "local",
          selection: "c",
          text: "some text a program wants to put on the clipboard",
          bytes: 48,
        },
      ],
    });
    render(<ToastHost />);

    act(() => void vi.advanceTimersByTime(60_000));

    expect(useWorkspace.getState().notices).toEqual([]);
    expect(useWorkspace.getState().clipboardRequests).toHaveLength(1);
  });
});
