/**
 * @vitest-environment jsdom
 *
 * The ligature setting, and the boundary it is not allowed to claim.
 *
 * `fontLigatures` was passed to the xterm constructor and needed
 * `as ConstructorParameters<typeof Terminal>[0]` to compile, because xterm 5.5 has
 * no such option — the property appears zero times in `@xterm/xterm/lib/xterm.js`.
 * So the toggle was read by nobody on the terminal side and the cast is what hid
 * that. The addon that would implement it (`@xterm/addon-ligatures`) cannot be
 * added either: it reads font files off disk through `font-finder`, and there is
 * no `fs` inside a WebView.
 *
 * The setting is not inert, though — `App` writes `--mono-ligatures` and `base.css`
 * applies it to `.mono`, so it really does change Tervin's own monospaced text.
 * That makes this a labelling problem rather than a dead control, and these tests
 * fix the label in place: the variable moves (the toggle does something), and the
 * terminal preview stays unligated whatever the toggle says (it does not do *that*).
 *
 * The first test mounts the whole application rather than asserting on the effect
 * in isolation, because the claim is about the chain — setting → effect → custom
 * property → `.mono` — and every link of it is where this could go quiet again.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace } from "./app.harness";
import { useWorkspace } from "./lib/store";
import { SettingsSurface } from "./surfaces/settings/SettingsSurface";

beforeAll(installBrowserGaps);

beforeEach(resetWorkspace);

afterEach(() => {
  cleanup();
  // The custom property is set on `documentElement`, which no `cleanup()` touches.
  document.documentElement.style.removeProperty("--mono-ligatures");
});

/** Read the property the same way the cascade does. */
function monoLigatures(): string {
  return document.documentElement.style.getPropertyValue("--mono-ligatures").trim();
}

describe("the ligature setting", () => {
  it("changes the interface mono variable, so the toggle is not inert", async () => {
    await mountApp();
    // The default is off, and the effect writes the off value too — an unset
    // property would mean the branch had simply never run.
    expect(monoLigatures()).toBe("none");

    await act(async () => {
      useWorkspace.getState().setAppearance({ ligatures: true });
    });
    expect(monoLigatures()).toBe("common-ligatures");

    await act(async () => {
      useWorkspace.getState().setAppearance({ ligatures: false });
    });
    expect(monoLigatures()).toBe("none");
  });

  it("previews the terminal font with the grid's switch, not the interface's", () => {
    useWorkspace.setState({
      appearance: { ...useWorkspace.getState().appearance, ligatures: true },
    });
    const view = render(<SettingsSurface />);

    // The interface switch alone leaves the grid unligated (#564), so its preview too.
    expect(view.getByTestId("terminal-font-preview").style.fontVariantLigatures).toBe(
      "none",
    );
    act(() => useWorkspace.getState().setAppearance({ gridLigatures: true }));
    expect(view.getByTestId("terminal-font-preview").style.fontVariantLigatures).toBe(
      "common-ligatures",
    );
    expect(view.getByTestId("grid-ligatures").textContent).toContain("On in the terminal grid");
  });

  it("says which text it reaches, and where the grid's stops", () => {
    const view = render(<SettingsSurface />);
    const text = view.getByTestId("settings-surface").textContent ?? "";

    expect(text).toContain("Ligatures in the interface");
    expect(text).toContain("a ligature your font has for anything else is not drawn");
    // The old label. It named no surface at all, which is what let it read as a
    // terminal setting while sitting between "Blinking cursor" and "Copy on select".
    expect(text).not.toContain("Font ligatures");
  });

  it("is previewed by the same variable it sets, not by a separate imitation", () => {
    const view = render(<SettingsSurface />);
    const preview = view.getByTestId("interface-ligature-preview");

    // Asserted on the attribute rather than the parsed property: jsdom's CSS
    // implementation does not resolve `var()`, and a preview that hardcoded
    // `common-ligatures` would pass a parsed-value check while being able to
    // disagree with the running interface.
    expect(preview.getAttribute("style")).toContain("var(--mono-ligatures)");
  });
});
