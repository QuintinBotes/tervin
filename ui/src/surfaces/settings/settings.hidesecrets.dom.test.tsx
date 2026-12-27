/**
 * @vitest-environment jsdom
 *
 * Settings, Appearance: covering keys and passwords on screen (#981). The sentences are the
 * issue's own terms, so a rewording that drops one fails here.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { HideSecrets } from "./hidesecrets";

beforeEach(() => {
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  useWorkspace.setState({ appearance: DEFAULT_APPEARANCE, notices: [] });
});
afterEach(cleanup);

const look = () => useWorkspace.getState().appearance;

it("it_is_off_and_says_what_it_does_not_do", () => {
  const { container } = render(<HideSecrets />);
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
  const said = container.textContent!;
  expect(said).toContain("The program did print the value");
  expect(said).toContain("it is still recorded");
  expect(said).toContain("a pattern can miss one");
  expect(said).not.toMatch(/protect|secure|safe/i);
  fireEvent.click(screen.getByRole("switch"));
  expect(look().hideSecrets).toBe(true);
});

it("patterns_are_kept_one_per_line_when_the_field_is_left_and_a_bad_one_is_named", () => {
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, hideSecrets: true } });
  const { container } = render(<HideSecrets />);
  const field = screen.getByTestId("hide-secret-patterns");
  fireEvent.change(field, { target: { value: "corp-\\d+\n\n(\ncorp-\\d+" } });
  expect(look().hideSecretPatterns).toEqual([]);
  fireEvent.blur(field);
  expect(look().hideSecretPatterns).toEqual(["corp-\\d+", "("]);
  expect(container.textContent).toContain(t("cover.pattern.invalid", { pattern: "(" }));
});
