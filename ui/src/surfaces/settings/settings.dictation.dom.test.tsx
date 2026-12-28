/**
 * @vitest-environment jsdom
 *
 * Settings, Appearance: dictation (#1037).
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, appearanceFromStored, useWorkspace } from "../../lib/store";
import { Dictation } from "./dictation";

let languages: MockInstance<typeof api.dictationLanguages>;

beforeEach(() => {
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  languages = vi.spyOn(api, "dictationLanguages").mockResolvedValue([
    { tag: "en-US", onThisMac: true },
    { tag: "af-ZA", onThisMac: false },
  ]);
  useWorkspace.setState({ appearance: DEFAULT_APPEARANCE, notices: [] });
});
afterEach(cleanup);

it("is_off_asks_macos_nothing_until_it_is_on_and_says_who_else_gets_the_microphone", async () => {
  const { container } = render(<Dictation />);
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
  expect(languages).not.toHaveBeenCalled();
  expect(container.textContent).toContain("a program in a pane, an agent included, can use it too");
  fireEvent.click(screen.getByRole("switch"));
  expect(useWorkspace.getState().appearance.dictation).toBe(true);
  expect(await screen.findByText(/One more language is left out/)).toBeTruthy();
});

it("a_stored_value_that_is_not_a_plain_yes_leaves_it_off", () => {
  expect(appearanceFromStored({ dictation: "true", dictationLanguage: 3 })).toMatchObject({
    dictation: false,
    dictationLanguage: "",
  });
});

it("a_language_that_is_no_language_is_drawn_as_it_was_written", () => {
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, dictation: true, dictationLanguage: "not a tag" } });
  render(<Dictation />);
  expect(screen.getByRole("combobox").textContent).toContain("not a tag");
});

it("a_language_from_the_file_that_this_mac_does_not_have_is_drawn_as_that", async () => {
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, dictation: true, dictationLanguage: "af-ZA" } });
  render(<Dictation />);
  expect(await screen.findByText(/One more language is left out/)).toBeTruthy();
  expect(screen.getByRole("combobox").textContent).toContain("(not on this Mac)");
});
