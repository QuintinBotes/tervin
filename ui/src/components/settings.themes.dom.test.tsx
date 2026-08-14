/**
 * @vitest-environment jsdom
 *
 * The theme editor: what it flags, what it refuses to block, and what it stores.
 *
 * Spec 05.5 asks for a theme that can be "created, applied, exported and re-imported",
 * and states the one rule the interface must not get wrong: "a theme failing contrast is
 * flagged, not blocked". That sentence is the reason the first two tests exist and are
 * separate. A warning is easy to render and easy to render *instead of* saving, and the
 * second failure is the one a screenshot cannot tell from the first.
 *
 * What is mocked and why. `@tauri-apps/plugin-dialog` and the two theme commands are the
 * host: an OS file dialog and a real disk write are outside the webview by definition,
 * and the disk half is tested for real, on real files, in `commands.rs`. Everything
 * between them is live — the draft, the validator, the registry, the contrast
 * measurement, and the settings write the next launch reads back.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { SettingsPanel } from "./SettingsPanel";
import { ThemeEditor } from "./ThemeEditor";
import { THEMES, findTheme, registerCustomThemes } from "../design/themes";
import { draftFrom, themeFileText, themeFromDraft } from "../design/theme-file";
import type { Theme } from "../design/themes";

const chooseFile = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: chooseFile }));

beforeEach(() => {
  // Every test starts with no custom themes, in both copies of the list: the registry is
  // module state and would otherwise carry the previous test's theme into this one.
  registerCustomThemes([]);
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE }, customThemes: [] });
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  chooseFile.mockReset();
});

afterEach(cleanup);

/** A theme whose terminal foreground is nearly its background: legible to nobody. */
function unreadableDraft() {
  const draft = draftFrom(findTheme("tervin-dark"), "unreadable", "Unreadable");
  draft.surface.terminalBg = "#101010";
  draft.surface.terminalFg = "#151515";
  draft.ansi.blue = "#121212";
  return draft;
}

function themeOf(draft: ReturnType<typeof unreadableDraft>): Theme {
  const built = themeFromDraft(draft);
  if ("problem" in built) throw new Error(built.problem);
  return built.theme;
}

/** The editor opened on a copy of a shipped theme, as "New theme" opens it. */
function openEditor(base = findTheme("tervin-dark"), editing = false) {
  return render(<ThemeEditor base={base} editing={editing} onClose={() => {}} />);
}

describe("a theme that fails the contrast check", () => {
  it("is flagged with the pair and the ratio, not with a verdict on the theme", () => {
    const view = openEditor(themeOf(unreadableDraft()));

    const warning = view.getByTestId("theme-contrast-warning");
    // The pair, so the author knows which colour to change — a bare "low contrast" says
    // nothing about a theme with twenty of them.
    expect(warning.textContent).toContain("ink on terminal background");
    // The measurement, printed as a contrast checker prints one.
    expect(warning.textContent).toMatch(/\d\.\d\d:1/);
    // And the threshold it is measured against, named rather than implied.
    expect(warning.textContent).toContain("WCAG AA");
  });

  it("is a warning that stays silent on the fifteen themes that ship", () => {
    // The claim that makes the warning worth reading. Ranked as one list under WCAG AA,
    // every shipped theme has pairs below it — a terminal palette's bright and dim slots
    // sit under 4.5:1 in every palette anyone has published — so a report built that way
    // would flag all fifteen and mean nothing by the sixteenth.
    for (const theme of THEMES) {
      const view = render(<ThemeEditor base={theme} editing={false} onClose={() => {}} />);
      const flagged = view.queryByTestId("theme-contrast-warning");
      // Nocturne is the one exception and it is a real one, recorded in
      // `contrast.test.ts`: its brightBlack measures 2.90, under WCAG AA large, which is
      // where a program's output stops being readable rather than merely being quiet.
      if (theme.id === "nocturne") {
        expect(flagged?.textContent).toContain("brightBlack");
      } else {
        expect(flagged, `${theme.id} was flagged`).toBeNull();
      }
      cleanup();
    }
  });

  it("reports what it measured even when nothing is flagged, including ansi black", () => {
    const view = openEditor(findTheme("tervin-dark"));
    const measured = view.getByTestId("theme-contrast-measured").textContent ?? "";

    // The three chrome pairs, by name and by ratio.
    expect(measured).toContain("ink on panel");
    expect(measured).toContain("muted on panel");
    expect(measured).toMatch(/\d\.\d\d:1/);
    // And `ansi black`, which is near 1:1 in every dark theme ever shipped. Kept in the
    // report and out of the warning: dropping the number would hide a measurement, and
    // ranking it with the rest would put a warning on almost every theme in existence.
    expect(measured).toContain("ansi black");
    expect(measured).toContain("a fill rather than a text colour");
  });

  it("still saves, because the spec says flag and not block", () => {
    const view = openEditor(themeOf(unreadableDraft()));

    const save = view.getByTestId("theme-save") as HTMLButtonElement;
    // Asserted before it is pressed: a disabled control with a warning beside it is the
    // silent dead end DESIGN.md rejects, and it would look identical in a screenshot.
    expect(save.disabled).toBe(false);
    expect(save.getAttribute("aria-disabled")).toBeNull();
    // Said out loud in the warning too. The reader has to know the theme will save
    // before deciding whether to change it.
    expect(view.getByTestId("theme-contrast-warning").textContent).toContain(
      "warning, not a block",
    );

    fireEvent.click(save);

    // Saved under the id the editor suggested for a copy, and applied: a new theme is a
    // copy of the one it started from, so it cannot take that theme's id.
    const stored = useWorkspace.getState().customThemes;
    expect(stored.map((t) => t.id)).toEqual(["unreadable-copy"]);
    expect(useWorkspace.getState().appearance.themeId).toBe("unreadable-copy");
  });
});

describe("a theme the user writes", () => {
  it("survives being saved, so the next launch resolves it", async () => {
    const view = openEditor();
    fireEvent.change(view.getByTestId("theme-name"), { target: { value: "Midnight Lab" } });
    fireEvent.change(view.getByTestId("theme-colour-brightMagenta"), {
      target: { value: "#d9a4e0" },
    });
    fireEvent.click(view.getByTestId("theme-save"));

    // The registry, which is what colours a running terminal: `findTheme` is called from
    // TerminalPane and from the store, both outside React.
    expect(findTheme("midnight-lab").ansi.brightMagenta).toBe("#d9a4e0");

    // And the settings row `loadAppearance` reads at startup, under the key it reads.
    // This is the half of "quit and relaunch" a jsdom test can actually assert.
    await waitFor(() => expect(api.settingsSet).toHaveBeenCalled());
    const write = vi
      .mocked(api.settingsSet)
      .mock.calls.find(([key]) => key === "customThemes");
    expect(write, "nothing was written under the key the next launch reads").toBeTruthy();
    const persisted = JSON.parse(write![1]) as Theme[];
    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.id).toBe("midnight-lab");
    expect(Object.keys(persisted[0]!.ansi)).toHaveLength(16);
  });

  it("re-answers a program's light/dark question when the theme in force flips", async () => {
    // DEC mode 2031: a program that asked to be told which way round the terminal is.
    // The answer is derived from the theme, so an edit that flips the applied theme's own
    // tag changes it — and nothing else reports that. `setAppearance` is what normally
    // re-reports, and a save that moves no id never calls it, so a TUI would be left
    // drawing dark text on the light background it had just been given.
    const dark = themeOf(draftFrom(findTheme("tervin-dark"), "flips", "Flips"));
    registerCustomThemes([dark]);
    useWorkspace.setState({
      customThemes: [dark],
      appearance: { ...DEFAULT_APPEARANCE, themeId: "flips" },
    });
    const reported = vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);

    const view = render(<ThemeEditor base={dark} editing onClose={() => {}} />);
    fireEvent.change(view.getByTestId("theme-appearance"), { target: { value: "light" } });
    fireEvent.click(view.getByTestId("theme-save"));

    await waitFor(() => expect(reported).toHaveBeenCalledWith(false));
  });

  it("is refused by name when it takes the id of a shipped theme", () => {
    const view = openEditor();
    fireEvent.change(view.getByTestId("theme-id"), { target: { value: "nocturne" } });
    fireEvent.click(view.getByTestId("theme-save"));

    expect(view.getByTestId("theme-message").textContent).toContain("nocturne");
    expect(useWorkspace.getState().customThemes).toEqual([]);
    // The shipped theme is untouched: taking its id is refused precisely so there is
    // always a way back to a theme that is known to be readable.
    expect(findTheme("nocturne").name).toBe("Nocturne");
  });

  it("appears in the picker beside the fifteen that ship, and can be reopened", () => {
    const theme = themeOf(unreadableDraft());
    registerCustomThemes([theme]);
    useWorkspace.setState({
      customThemes: [theme],
      appearance: { ...DEFAULT_APPEARANCE, themeId: theme.id },
    });
    const settings = render(<SettingsPanel />);

    // In the same grid as the shipped themes rather than in a list of its own: a theme
    // the user wrote is a theme.
    expect(settings.getAllByText("Unreadable").length).toBeGreaterThan(0);
    expect(settings.getAllByText("Nocturne").length).toBeGreaterThan(0);

    // And there is a route back into it. Without one, a saved theme is a file the user
    // can no longer change from inside Tervin.
    fireEvent.click(settings.getByTestId("theme-edit"));
    expect(settings.getByTestId("theme-editor").textContent).toContain("Editing Unreadable");
    // The id is fixed once saved, because it is the file name and the stored key.
    expect((settings.getByTestId("theme-id") as HTMLInputElement).readOnly).toBe(true);
  });

  it("offers no editor for a shipped theme, which nothing may write through", () => {
    const settings = render(<SettingsPanel />);
    // `tervin-dark` is applied. New theme copies it; there is no Edit, because the
    // fifteen are module constants and editing one would change it under every
    // workspace that had chosen it, with nothing on disk to explain why.
    expect(settings.queryByTestId("theme-edit")).toBeNull();
    fireEvent.click(settings.getByTestId("theme-new"));
    expect(settings.getByTestId("theme-editor").textContent).toContain(
      "New theme from Tervin Dark",
    );
  });
});

describe("exporting and re-importing", () => {
  it("writes the file the host names, and says where it went", async () => {
    const exported = vi
      .spyOn(api, "themeExport")
      .mockResolvedValue("/somewhere/tervin/themes/midnight-lab.json");

    const view = openEditor();
    fireEvent.change(view.getByTestId("theme-id"), { target: { value: "midnight-lab" } });
    fireEvent.click(view.getByTestId("theme-export"));

    await waitFor(() => expect(exported).toHaveBeenCalled());
    // The document handed to the host is the theme file, with all sixteen colours in it.
    const written = JSON.parse(exported.mock.calls[0]![0]) as Theme;
    expect(written.id).toBe("midnight-lab");
    expect(Object.keys(written.ansi)).toHaveLength(16);

    // The path is the host's answer, not a path composed in the UI: the config directory
    // is platform-dependent, and a sentence naming the wrong one is worse than none.
    await waitFor(() =>
      expect(view.getByTestId("theme-message").textContent).toContain(
        "/somewhere/tervin/themes/midnight-lab.json",
      ),
    );
  });

  it("loads a theme file back into the editor without saving it behind the user", async () => {
    const original = themeOf(draftFrom(findTheme("nocturne"), "carried", "Carried Over"));
    chooseFile.mockResolvedValue("/Users/dev/Downloads/carried.json");
    vi.spyOn(api, "themeImport").mockResolvedValue(themeFileText(original));

    const view = openEditor();
    fireEvent.click(view.getByTestId("theme-import"));

    await waitFor(() =>
      expect((view.getByTestId("theme-name") as HTMLInputElement).value).toBe("Carried Over"),
    );
    expect((view.getByTestId("theme-id") as HTMLInputElement).value).toBe("carried");
    expect((view.getByTestId("theme-colour-brightCyan") as HTMLInputElement).value).toBe(
      original.ansi.brightCyan,
    );

    // Nothing is stored yet, and the message says so. An import that saved on arrival
    // would put a file somebody sent you into the picker before you had looked at it.
    expect(useWorkspace.getState().customThemes).toEqual([]);
    expect(view.getByTestId("theme-message").textContent).toContain("Nothing is saved");

    fireEvent.click(view.getByTestId("theme-save"));
    expect(useWorkspace.getState().customThemes.map((t) => t.id)).toEqual(["carried"]);
  });

  it("says what is wrong with a file that is not a theme rather than applying half of it", async () => {
    chooseFile.mockResolvedValue("/Users/dev/Downloads/almost.json");
    const missing = JSON.parse(themeFileText(findTheme("nocturne"))) as Record<
      string,
      Record<string, string>
    >;
    delete missing.ansi!.brightWhite;
    vi.spyOn(api, "themeImport").mockResolvedValue(JSON.stringify(missing));

    const view = openEditor();
    const before = (view.getByTestId("theme-name") as HTMLInputElement).value;
    fireEvent.click(view.getByTestId("theme-import"));

    await waitFor(() =>
      expect(view.getByTestId("theme-message").textContent).toContain("ansi.brightWhite"),
    );
    // The draft is untouched: a partial load would leave the editor holding a theme that
    // is neither the file's nor the one that was being written.
    expect((view.getByTestId("theme-name") as HTMLInputElement).value).toBe(before);
  });

  it("treats a dismissed dialog as nothing happening", async () => {
    chooseFile.mockResolvedValue(null);
    const imported = vi.spyOn(api, "themeImport");

    const view = openEditor();
    fireEvent.click(view.getByTestId("theme-import"));

    await waitFor(() => expect(chooseFile).toHaveBeenCalled());
    expect(imported).not.toHaveBeenCalled();
    expect(view.queryByTestId("theme-message")).toBeNull();
  });
});

describe("deleting a theme", () => {
  it("takes two presses, and moves a workspace that was using it back to a shipped theme", () => {
    const theme = themeOf(unreadableDraft());
    registerCustomThemes([theme]);
    useWorkspace.setState({
      customThemes: [theme],
      appearance: { ...DEFAULT_APPEARANCE, themeId: theme.id },
    });

    const view = render(<ThemeEditor base={theme} editing onClose={() => {}} />);
    fireEvent.click(view.getByTestId("theme-delete"));
    // Still there: the first press asks, it does not act.
    expect(useWorkspace.getState().customThemes).toHaveLength(1);

    fireEvent.click(view.getByTestId("theme-delete-confirm"));
    expect(useWorkspace.getState().customThemes).toEqual([]);
    // Not left naming a theme that no longer exists. `findTheme` would fall back to the
    // default anyway, but the picker would show nothing selected and the stored id would
    // be a lie about what is on screen.
    expect(useWorkspace.getState().appearance.themeId).toBe("tervin-dark");
  });
});

describe("the preview", () => {
  it("writes the draft's colours onto its own element, not onto the document", () => {
    const view = openEditor();
    fireEvent.change(view.getByTestId("theme-colour-accent"), { target: { value: "#7fd4c8" } });

    const preview = view.getByTestId("theme-preview");
    expect(preview.style.getPropertyValue("--tervin-accent")).toBe("#7fd4c8");
    // The workspace underneath keeps the theme it had. A preview on the document root
    // would repaint every pane on every keystroke, and would leave the workspace in a
    // half-written theme if the editor were closed.
    expect(document.documentElement.style.getPropertyValue("--tervin-accent")).not.toBe(
      "#7fd4c8",
    );
  });

  it("holds the last whole theme while a colour is half-typed, and says so", () => {
    const view = openEditor();
    fireEvent.change(view.getByTestId("theme-colour-accent"), { target: { value: "#7f" } });

    const preview = view.getByTestId("theme-preview");
    expect(preview.style.getPropertyValue("--tervin-accent")).toBe(
      findTheme("tervin-dark").surface.accent,
    );
    expect(view.getByTestId("theme-preview-stale")).toBeTruthy();
    // Measuring `#7f` would mean guessing what it meant, so the report says it cannot.
    expect(view.getByTestId("theme-contrast-unmeasurable")).toBeTruthy();

    // And saving names the field rather than storing a theme with a broken colour.
    fireEvent.click(view.getByTestId("theme-save"));
    expect(view.getByTestId("theme-message").textContent).toContain("surface.accent");
    expect(useWorkspace.getState().customThemes).toEqual([]);
  });
});
