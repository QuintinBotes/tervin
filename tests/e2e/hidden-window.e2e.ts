/**
 * The e2e window keeps drawing when nobody can see it (#387).
 *
 * WebKit marks a page `hidden` once its window is covered, or the session is locked, and a
 * hidden page runs no `requestAnimationFrame` callback. Every enter transition then stays on
 * its first frame: the palette sat at `opacity: 0`, never counted as displayed, and a run with
 * another app in front failed a dozen scenarios with "⌘K did not open the palette" and no word
 * of why. The e2e build turns WebKit's occlusion detection off (`window.rs`,
 * `keep_drawing_while_hidden`), so the page stays visible to itself wherever the window is.
 *
 * Seen failing without that call and passing with it on 2026-12-10, both with the session
 * locked, which hides every window: `hidden` and 0 frames, then `visible` and 62. With the
 * window frontmost this passes either way, so it holds the fix only on a run nobody watches,
 * which is the run it is for.
 */
import { Key } from "webdriverio";
import { waitForWorkspace } from "./ipc";
import { openTerminalSurface } from "./pane";
import { focusAPane } from "./visual";

describe("The e2e window, wherever it is on screen", () => {
  before(async () => {
    await waitForWorkspace();
    await openTerminalSurface();
  });

  it("runs animation frames and opens the palette", async () => {
    const page = await browser.execute(
      () =>
        new Promise<{ visibility: string; frames: number }>((resolve) => {
          let frames = 0;
          let counting = true;
          const tick = () => {
            frames++;
            // Stopped, so the window every later spec shares is not left running a loop.
            if (counting) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
          setTimeout(() => {
            counting = false;
            resolve({ visibility: document.visibilityState, frames });
          }, 1000);
        }),
    );
    expect(page.visibility).toBe("visible");
    expect(page.frames).toBeGreaterThan(0);

    // ⌘K reaches the palette from a pane holding the keyboard.
    await focusAPane();
    await browser.keys([Key.Command, "k"]);
    const input = $('[data-testid="palette-input"]');
    await input.waitForDisplayed({ timeout: 10_000, timeoutMsg: "⌘K did not open the palette" });
    await browser.keys([Key.Escape]);
    await input.waitForDisplayed({ reverse: true, timeoutMsg: "Escape left the palette open" });
  });
});
