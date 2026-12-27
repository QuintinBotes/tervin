/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import { followPointer } from "./focusfollows";
import { leaf, splitPane } from "./panes";
import { useWorkspace, type Pane } from "./store";

const pane = (id: string) =>
  ({ id, title: "Shell", cwd: "/f", threadId: null, exited: false, exitCode: null, bell: false }) as Pane;
const initial = useWorkspace.getState();
let stop = () => {};

beforeEach(() => {
  document.body.innerHTML =
    '<div data-pane="a"><div class="xterm"><textarea></textarea></div></div><div data-pane="b"><i></i></div><input>';
  useWorkspace.setState(
    {
      ...initial,
      panes: { a: pane("a"), b: pane("b") },
      tabs: [
        { id: "t", title: "Shell", titlePinned: false, root: splitPane(leaf("a"), "a", "row", "b"), activePaneId: "a", zoomedPaneId: null },
      ],
      activeTabId: "t",
      surface: "terminal",
    },
    true,
  );
  stop = followPointer();
});
afterEach(() => stop());

const focused = () => useWorkspace.getState().tabs[0]!.activePaneId;
function moveTo(id: string, x: number, buttons = 0) {
  document
    .querySelector(`[data-pane="${id}"] *`)!
    .dispatchEvent(new MouseEvent("mousemove", { bubbles: true, screenX: x, screenY: 5, buttons }));
}

it("the_keyboard_goes_to_the_pane_the_pointer_moves_into_until_it_is_switched_off", () => {
  moveTo("a", 1);
  moveTo("b", 2);
  expect(focused()).toBe("b");
  stop();
  moveTo("a", 3);
  expect(focused()).toBe("b");
});

it("a_layout_that_moves_under_a_still_pointer_changes_nothing", () => {
  // The first move there has ever been has nothing to be measured against.
  moveTo("b", 1);
  moveTo("b", 1);
  expect(focused()).toBe("a");
});

it("a_drag_changes_nothing", () => {
  moveTo("a", 1);
  moveTo("b", 2, 1);
  expect(focused()).toBe("a");
});

it("nothing_moves_under_an_overlay_a_menu_or_a_text_box_in_use", () => {
  moveTo("a", 1);
  useWorkspace.setState({ paletteOpen: true });
  moveTo("b", 2);
  expect(focused()).toBe("a");
  useWorkspace.setState({ paletteOpen: false });

  document.body.insertAdjacentHTML("beforeend", '<div role="menu"></div>');
  moveTo("b", 3);
  expect(focused()).toBe("a");
  document.querySelector('[role="menu"]')!.remove();

  document.querySelector("input")!.focus();
  moveTo("b", 4);
  expect(focused()).toBe("a");

  // The terminal's own text box is where the keyboard already is.
  document.querySelector("textarea")!.focus();
  moveTo("b", 5);
  expect(focused()).toBe("b");
});
