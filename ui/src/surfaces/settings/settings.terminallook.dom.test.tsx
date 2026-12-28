/**
 * @vitest-environment jsdom
 *
 * The rows of #977 write the fields a pane reads, and a value the file set between two rows of a
 * menu is shown rather than drawn as nothing.
 */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { installBrowserGaps } from "../../app.harness";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { TerminalLook, TerminalMouse } from "./terminallook";

beforeAll(installBrowserGaps);
beforeEach(() => {
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  useWorkspace.setState({ appearance: DEFAULT_APPEARANCE });
});
afterEach(cleanup);

const appearance = () => useWorkspace.getState().appearance;

it("each_row_writes_its_own_field", () => {
  render(<TerminalLook />);
  fireEvent.change(screen.getByLabelText("Terminal letter spacing"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Smallest contrast"), { target: { value: "4.5" } });
  fireEvent.change(screen.getByLabelText("Space beside terminal text"), { target: { value: "4" } });
  fireEvent.change(screen.getByLabelText("Space above and below terminal text"), { target: { value: "30" } });
  fireEvent.click(screen.getByRole("switch", { name: "Margin around full-screen programs" }));
  fireEvent.click(screen.getByRole("switch", { name: "Compact finished commands" }));
  expect(appearance()).toEqual({
    ...DEFAULT_APPEARANCE,
    letterSpacing: 2,
    minimumContrast: 4.5,
    terminalPaddingX: 4,
    terminalPaddingY: 30,
    fullScreenPadding: false,
    compactCommands: true,
  });
});

it("the_mouse_rows_write_theirs", () => {
  render(<TerminalMouse />);
  fireEvent.click(screen.getByRole("switch", { name: "The pane under the pointer takes the keyboard" }));
  fireEvent.click(screen.getByRole("button", { name: "Right-click" }));
  expect(appearance()).toEqual({ ...DEFAULT_APPEARANCE, focusFollowsMouse: true, pasteOnClick: "right" });
});

it("a_menu_shows_a_value_the_file_set_that_is_not_one_of_its_rows", () => {
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, fontWeight: 350, interfaceZoom: 1.15 } });
  render(<TerminalLook />);
  expect(screen.getByLabelText("Terminal font weight").textContent).toContain("350");
  expect(screen.getByLabelText("Interface size").textContent).toContain("115%");
});
