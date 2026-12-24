/**
 * The terminal font a user picks has to survive leaving the Settings panel.
 *
 * This crosses every layer the workspace has: a keystroke reaches the React
 * store, the store writes through `settings_set` over IPC to SQLite, and the
 * panel is unmounted and rebuilt from that state. A regression anywhere along
 * that path — a dropped IPC command, a store patch that does not merge, a panel
 * that reinitialises from defaults — fails here.
 *
 * Local only: no network, and the profile it writes to is the throwaway HOME
 * that wdio.conf.ts hands the app.
 */
import { Key } from "webdriverio";

const TEST_FONT = '"Tervin E2E Mono", ui-monospace, monospace';

/** Cmd+, on macOS — the `settings.open` binding in ui/src/lib/keymap.ts. */
async function openSettings() {
  await browser.keys([Key.Command, ","]);
  const dialog = await $('[data-testid="settings-surface"]');
  await dialog.waitForDisplayed({
    timeoutMsg: "Cmd+, did not open the Settings panel",
  });
  return dialog;
}

/**
 * Open the fold the terminal's font sits in, and leave it open if it already is.
 *
 * Settings is one scrolling page since spec 048, and the terminal's look is folded under
 * one row of Appearance (`Fold` in `ui/src/design/tervin/Settings.tsx`). A `<details>`
 * keeps its body mounted while closed, so the field exists either way and only an open
 * fold shows it; a press on an open one would close it, so the state is read first.
 */
async function openTerminalLook() {
  const fold = await $('[data-testid="settings-fold-terminal-look"]');
  await fold.waitForExist({ timeoutMsg: "Settings drew no fold for the terminal's look" });
  if (!(await fold.getProperty("open"))) await fold.$("summary").click();
}

describe("Settings — terminal font", () => {
  before(async () => {
    // The window paints before the shell and the block database are ready, and a
    // keystroke sent into that gap is dropped. Waiting on the workspace root is
    // the observable signal that the app is listening.
    await $("#root").waitForExist({ timeout: 60_000 });
    await browser.waitUntil(
      async () => Number(await $("#root").getProperty("childElementCount")) > 0,
      { timeout: 60_000, timeoutMsg: "the workspace never rendered" },
    );
  });

  it("applies a typed font to the preview and keeps it after the panel closes", async () => {
    await openSettings();

    await openTerminalLook();

    const input = await $('[data-testid="terminal-font-input"]');
    await input.waitForDisplayed();
    await input.setValue(TEST_FONT);

    // The success state a user actually sees: the specimen line below the field
    // is rendered with the font that was typed.
    //
    // Read through `getComputedStyle` rather than `getCSSProperty`, which returns
    // the value through WebdriverIO's CSS parser: that lowercases the family and
    // keeps only the first one, so `"Tervin E2E Mono"` comes back as
    // `tervin e2e mono` and an exact comparison fails on a correct app.
    await browser.waitUntil(
      async () => {
        const family = await browser.execute(() => {
          const el = document.querySelector('[data-testid="terminal-font-preview"]');
          return el ? getComputedStyle(el).fontFamily : "";
        });
        return String(family).includes("Tervin E2E Mono");
      },
      {
        timeout: 10_000,
        timeoutMsg: "the preview never picked up the typed font",
      },
    );

    // Leaving unmounts the surface, so coming back rebuilds every field from the
    // workspace state rather than from what is still on screen. There is no Close
    // button since phase 2b: Settings is a surface, and the way out is another one.
    await browser.keys([Key.Command, "1"]);
    await $('[data-testid="settings-surface"]').waitForDisplayed({
      reverse: true,
      timeoutMsg: "the Settings surface stayed on screen after Cmd+1",
    });

    await openSettings();
    await openTerminalLook();
    const reopened = await $('[data-testid="terminal-font-input"]');
    await reopened.waitForDisplayed();
    await expect(reopened).toHaveValue(TEST_FONT);
  });

  after(async () => {
    // Left on screen, this surface holds the window for the rest of the run and the next
    // spec fails with "no terminal pane had keyboard focus" for a reason that has nothing
    // to do with it. The specs share one long-lived application, so the surface is put
    // back to the well whether or not this one left it there.
    const surface = $('[data-testid="settings-surface"]');
    if (await surface.isExisting()) {
      await browser.keys([Key.Command, "1"]);
      await surface.waitForDisplayed({
        reverse: true,
        timeoutMsg: "the Settings surface would not give the window back",
      });
    }
  });
});
