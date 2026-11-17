/**
 * @vitest-environment jsdom
 *
 * Two list controls that were legal to look at and wrong to use.
 *
 * Moved from `components/agentdeck.rename.dom.test.tsx` with the Thread list. Both claims
 * are the ones they were; what changed is where the rename is reached from, which is the
 * card's kebab rather than a button revealed on hover, and what the keyboard is given back
 * to when the field closes, which is the card itself.
 *
 * Both are structural rather than textual, which is why neither was caught by the tests
 * that already read this surface: `agentdeck.groups.dom.test.tsx` asserts the fields a
 * row draws and `agentdeck.surface.dom.test.tsx` asserts where a press lands, and a
 * control can satisfy both while being unreachable to anyone not using a pointer.
 *
 * **The rename field was inside the row's own button.** HTML forbids an interactive
 * descendant of a `<button>`, and assistive technology folds a button's subtree into its
 * accessible name — so the field's `aria-label` was discarded, and a reader who pressed
 * the Rename button beside the row was put into something the screen reader could only
 * describe as part of a label. The pointer path worked the whole time, because `autoFocus`
 * moves DOM focus directly and does not care what the field is nested in. That is what
 * made it survive: every way of checking it by hand passed.
 *
 * **The filter box was drawn from the list's length and the query filtered regardless.**
 * Narrow the Deck to one stored row, forget it, and the list drops under the threshold:
 * the box goes, the query stays in force, and the sentence left on screen names a
 * **Clear** button that is no longer drawn. `empty.dom.test.tsx` records that route and
 * cannot see this — it mounts the surface with the box present.
 *
 * So both tests below assert the shape a reader depends on rather than the words: that
 * the field is not a descendant of a button, and that the way out of a filter is on
 * screen at the moment the sentence promises it.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { ThreadsColumn } from "./ThreadsColumn";

/** A Thread as the Deck receives one: a row it can rank, name and filter. */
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

/** `n` rows that differ only in id and title, for the cases that are about the count. */
function threads(n: number): Record<string, ThreadView> {
  return Object.fromEntries(
    Array.from({ length: n }, (_, i) => [
      `thr_${i}`,
      thread({ id: `thr_${i}`, title: `thread number ${i}` }),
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

/**
 * Open one card's menu and press Rename.
 *
 * The three row controls the Deck revealed on hover are one kebab now, which is what the
 * design draws and what stops a column of a dozen agents being a column of a dozen
 * buttons. Scoped to a card where the id is given, because the claim about focus is about
 * which card the keyboard comes back to.
 */
async function openRename(cardId?: string): Promise<void> {
  const scope = cardId
    ? document.querySelector<HTMLElement>(`[data-threads-card="${cardId}"]`)!
    : document.body;
  fireEvent.click(scope.querySelector<HTMLElement>('[aria-label="More actions"]')!);
  // The stock menu mounts its sheet in a portal after the press, so the row is waited for.
  const rename = await waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (item) => item.textContent === "Rename",
    );
    if (!found) throw new Error("the menu has not opened");
    return found;
  });
  fireEvent.click(rename);
  // And its closing waited for too: a sheet still unmounting keeps the keyboard inside it.
  await waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
  // And the field holding the keyboard, because typing has to go into it.
  await waitFor(() =>
    expect(document.activeElement?.getAttribute("data-testid")).toBe("threads-rename-input"),
  );
}

describe("renaming a Thread from the column", () => {
  it("opens_a_field_that_is_not_inside_the_row_button", async () => {
    useWorkspace.setState({ threads: { thr_deck: thread() } });
    const { getByTestId, getByLabelText } = render(<ThreadsColumn />);

    await openRename();

    const field = getByTestId("threads-rename-input");
    // The claim, and it is made on the nesting rather than on the accessible name for a
    // reason worth writing down: jsdom does not implement the presentational-children
    // rule, so `getByLabelText` finds this field either way and a test written against
    // the name would have passed against the defect. `closest` walks ancestors including
    // the element itself, so a field that is once again a child of the row's button — or
    // of any other one — is what fails here.
    expect(field.closest("button")).toBeNull();
    // The label is still asserted, because the nesting is only half of it: the fix is
    // worth nothing if the field stops carrying a name once it is a sibling.
    expect(getByLabelText("Rename fix the flaky auth test")).toBe(field);
  });

  it("commits_the_name_the_host_stored_and_abandons_it_on_escape", async () => {
    // The host trims and bounds and answers with what it wrote, so the row is set from
    // that answer. Stubbed here because the point of this test is the field's three
    // answers, not the write behind one of them.
    const rename = vi.spyOn(api, "threadRename").mockResolvedValue("auth flake");
    useWorkspace.setState({ threads: { thr_deck: thread() } });
    const { getByTestId } = render(<ThreadsColumn />);

    await openRename();
    fireEvent.change(getByTestId("threads-rename-input"), { target: { value: "auth flake" } });
    fireEvent.keyDown(getByTestId("threads-rename-input"), { key: "Enter" });

    await waitFor(() => expect(rename).toHaveBeenCalledWith("thr_deck", "auth flake"));
    await waitFor(() =>
      expect(useWorkspace.getState().threads.thr_deck!.title).toBe("auth flake"),
    );

    // Escape is the other answer, and it has to reach `setRenaming(null)` without the
    // blur that follows it writing anything: a field that committed on the way out would
    // make Escape a slower Enter.
    await openRename();
    fireEvent.change(getByTestId("threads-rename-input"), { target: { value: "discarded" } });
    fireEvent.keyDown(getByTestId("threads-rename-input"), { key: "Escape" });

    expect(rename).toHaveBeenCalledTimes(1);
    expect(useWorkspace.getState().threads.thr_deck!.title).toBe("auth flake");
  });

  it("gives_the_keyboard_back_to_the_row_when_the_field_closes_at_a_keypress", async () => {
    // A field that takes focus has to give it back, and this one had nowhere to give it
    // to: the Rename button that opens it is unmounted while it is open — it gives up its
    // width to the field — so Return and Escape both left `document.activeElement` on
    // `<body>`. From there the Deck answers no keys and Tab restarts at the top of the
    // document, which for somebody using the keyboard alone is the rename having ended
    // somewhere else entirely.
    vi.spyOn(api, "threadRename").mockResolvedValue("auth flake");
    useWorkspace.setState({ threads: { thr_deck: thread() } });
    const { getByTestId } = render(<ThreadsColumn />);

    await openRename();
    fireEvent.keyDown(getByTestId("threads-rename-input"), { key: "Enter" });

    // The card itself, which is the focusable element the rename was reached from: the
    // menu row that opened the field is inside a sheet that closed with it. Asserted by
    // containment rather than by identity, because the node React draws after the field
    // closes is a new one and pinning the old one would assert nothing true.
    const row = document.querySelector<HTMLElement>('[data-threads-card="thr_deck"]')!;
    await waitFor(() => expect(row.contains(document.activeElement)).toBe(true));
    expect(document.activeElement!.getAttribute("data-slot")).toBe("card");

    // And Escape, which closes without writing anything and still has to land somewhere.
    await openRename();
    fireEvent.keyDown(getByTestId("threads-rename-input"), { key: "Escape" });
    await waitFor(() => expect(row.contains(document.activeElement)).toBe(true));
  });

  it("leaves_the_keyboard_where_a_click_put_it_when_the_field_closes_by_losing_focus", async () => {
    // The other half, and the reason the return is claimed by Return and Escape rather
    // than by the blur they cause: a blur is also what clicking another control produces,
    // and pulling focus back to the row after one would take the keyboard away from the
    // thing the user had just pressed.
    vi.spyOn(api, "threadRename").mockResolvedValue("auth flake");
    useWorkspace.setState({ threads: { thr_deck: thread(), thr_two: thread({ id: "thr_two" }) } });
    render(<ThreadsColumn />);

    await openRename("thr_deck");
    // Moving focus is the whole gesture: jsdom fires the field's own `blur` from it, the
    // same way a browser does when a click lands on another control.
    // The other card itself rather than a control inside it: a kebab trigger takes focus
    // back when its own sheet closes, so focusing one would be measuring that instead of
    // the blur this claim is about.
    const elsewhere = document.querySelector<HTMLElement>(
      '[data-threads-card="thr_two"] [data-slot="card"]',
    )!;
    act(() => elsewhere.focus());

    await waitFor(() =>
      expect(document.querySelector('[data-testid="threads-rename-input"]')).toBeNull(),
    );
    expect(document.activeElement).toBe(elsewhere);
  });
});

describe("the column's filter box", () => {
  it("stays_on_screen_while_a_query_is_narrowing_a_list_below_the_threshold", () => {
    useWorkspace.setState({
      threads: { ...threads(4), thr_stored: thread({ id: "thr_stored", title: "stored row" }) },
    });
    const { getByTestId, queryByTestId } = render(<ThreadsColumn />);

    fireEvent.change(getByTestId("threads-filter"), { target: { value: "stored" } });
    expect(getByTestId("threads-filter-count").textContent).toBe("1 of 5");

    // Forgetting the one row the query matched, which is what the card's own Kill
    // button does: five rows become four, and the query goes on filtering.
    act(() => useWorkspace.setState({ threads: threads(4) }));

    const empty = getByTestId("threads-nomatch");
    expect(empty.textContent).toContain("No Thread matches");
    // The sentence names Clear. This is the assertion that it is a control on screen
    // rather than a word in a paragraph.
    expect(queryByTestId("threads-filter-clear")).not.toBeNull();

    fireEvent.click(getByTestId("threads-filter-clear"));
    expect(queryByTestId("threads-nomatch")).toBeNull();
    // And with nothing left to narrow, a list of four goes back to having no box: the
    // threshold is still the rule, and the query was the exception to it.
    expect(queryByTestId("threads-filter")).toBeNull();
  });
});
