/**
 * @vitest-environment jsdom
 *
 * The renderer, as the interface reports it and as the interface changes it.
 *
 * Tervin's renderer fallback ladder was the one load-bearing invariant with no user-facing
 * route out. `chooseRenderer`, `markRendererAttempt` and `clearRendererAttempt` are wired
 * into the pane and into startup, so a run that dies before painting does step down. The
 * three exports that step back up — `rendererFellBack`, `resetRendererFallback` and
 * `forceRenderer` — were imported by nothing, so a machine that crashed once stayed on the
 * slow renderer permanently and nothing on screen said why. A slow terminal looks the same
 * whichever renderer drew it, which is what kept it invisible.
 *
 * The claims below run against a real xterm in a real pane, and the useful part is the
 * one jsdom does for free: it has no GPU, so `term.loadAddon(new WebglAddon())` throws
 * `WebGL2 not supported` from inside `loadAddon`, which is where the pane's `catch` is.
 * That is the refusal a real machine with a hostile driver produces, arriving on the real
 * path, so one test pins `webgl` and then asserts the panel says DOM.
 *
 * **This paragraph used to say the opposite, and the version that changed it is why.**
 * Under `@xterm/addon-webgl@0.18.0` the addon accepted `loadAddon` in jsdom and threw
 * from a colour-change listener several calls later, outside any `catch` the pane could
 * put around construction, so WebGL was deliberately never attempted here and the
 * asked-for-versus-attached claim was staged with the canvas rung instead. 0.19.0, the
 * release published from xterm.js's 6.0.0 tag, throws during activation; the canvas rung
 * went with the same tag. Both halves of that were observed here rather than read: the
 * throw is caught in this file and the pane goes on writing and re-theming after it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { chooseRenderer, pinnedRenderer, rendererFellBack } from "./lib/renderer";
import { SettingsSurface } from "./surfaces/settings/SettingsSurface";
import { useWorkspace } from "./lib/store";

const ATTEMPT = "tervin.renderer.attempt";
const FORCE = "tervin.renderer.force";
const FELL_BACK = "tervin.renderer.fellBack";
const FELL_BACK_FROM = "tervin.renderer.fellBackFrom";

/** Panes that have called `pty_spawn`, in order. */
let spawned: string[];

function backend(): void {
  spawned = [];
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    spawned.push(request.cwd ?? "");
    return {
      pane_id: `backend-${spawned.length}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
}

/**
 * Let the browser catch up.
 *
 * A pane attaches its renderer inside a pair of frame callbacks, so this drains the timer
 * queue rather than waiting a duration. A ceiling, not an expectation.
 */
async function settle(ticks = 6): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** Wait until `count` panes have started a shell, which is two frames after they attach. */
async function panesReady(count = 1): Promise<void> {
  for (let i = 0; i < 60 && spawned.length < count; i++) await settle(1);
  if (spawned.length < count) {
    throw new Error(`expected ${count} pane(s) to spawn, saw ${spawned.length}`);
  }
  await settle();
}

/** Open Settings on Appearance, where the renderer lives, the way a user reaches it. */
async function openSettings(container: HTMLElement): Promise<HTMLElement> {
  act(() => {
    useWorkspace.getState().setSurface("settings");
  });
  // Settings is fetched when it is opened, so the frame straight after the switch is the
  // `Suspense` boundary's empty fallback rather than the surface. Waited for by the
  // surface's own marker, under the test's own budget: what outlasted waitFor's one second
  // was the first render, not the fetch. At a load average near 50 the chunk had resolved
  // within 60ms of the switch and the surface was drawn 1.06 to 1.24s after it.
  await waitFor(
    () => expect(container.querySelector('[data-testid="settings-surface"]')).not.toBeNull(),
    { timeout: 30_000 },
  );
  const dialog = container.querySelector<HTMLElement>('[data-testid="settings-surface"]');
  if (!dialog) throw new Error("Settings did not open");
  return dialog;
}

function text(dialog: HTMLElement, testId: string): string {
  return dialog.querySelector(`[data-testid="${testId}"]`)?.textContent ?? "";
}

function press(dialog: HTMLElement, testId: string): void {
  const control = dialog.querySelector(`[data-testid="${testId}"]`);
  if (!control) throw new Error(`Settings has no ${testId}`);
  fireEvent.click(control);
}

/**
 * Choose one of the renderer's three options, by the word drawn on it.
 *
 * The row is a stock `ToggleGroup` since spec 048's phase 7, and an item carries no test
 * id: the component addresses an option by the name it announces, which is what a reader
 * picks it by. `Automatic` is the third, and it is a choice like the other two rather than
 * the absence of one.
 */
function pin(dialog: HTMLElement, label: string): void {
  const option = [...dialog.querySelectorAll('[data-slot="toggle-group-item"]')].find(
    (el) => el.textContent === label,
  );
  if (!option) throw new Error(`Settings offers no ${label} renderer`);
  fireEvent.click(option);
}

function notices(container: HTMLElement): string {
  return [...container.querySelectorAll('[data-testid="notice"]')]
    .map((n) => n.textContent ?? "")
    .join("\n");
}

beforeAll(installBrowserGaps);

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  backend();
  // The harness's own pin, restated per test because two of these change it. `dom` is
  // what jsdom can actually draw with.
  localStorage.setItem(FORCE, "dom");
  localStorage.removeItem(ATTEMPT);
  localStorage.removeItem(FELL_BACK);
  localStorage.removeItem(FELL_BACK_FROM);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("what Settings says about the renderer", () => {
  it("names_the_renderer_that_attached_rather_than_the_one_that_was_asked_for", async () => {
    // The honesty rule at its narrowest. WebGL is what was chosen and what the pane asked
    // xterm for; jsdom has no GPU, so the addon refused during activation and xterm's
    // built-in DOM renderer is what is drawing. A panel that read the choice would say
    // WebGL and be wrong on exactly the machines where the answer is worth having.
    localStorage.setItem(FORCE, "webgl");
    expect(chooseRenderer().mode).toBe("webgl");

    const { container } = await mountApp();
    await panesReady();

    expect(text(await openSettings(container), "renderer-in-use")).toBe("Drawing with DOM.");
  });

  it("says_which_renderer_a_previous_run_stopped_responding_on", async () => {
    // A run that died before painting, staged the only way it can be: the marker it left
    // behind. Naming the renderer it left is the difference between an explanation and a
    // shrug, and it is not recoverable from the landing rung: a fallback recorded as
    // `dom` may have come from `webgl`, from `dom` itself, or from a retired rung.
    localStorage.removeItem(FORCE);
    localStorage.setItem(ATTEMPT, "webgl");

    const { container } = await mountApp();
    await panesReady();

    const said = text(await openSettings(container), "renderer-fell-back");
    expect(said).toContain("stopped responding while using WebGL");
    expect(said).toContain("stepped down to DOM");
  });

  it("reports nothing rather than the choice when no pane has attached one yet", () => {
    // Settings on its own, with no workspace behind it. `chooseRenderer` would answer
    // here — it always answers — and printing that answer would be the exact substitution
    // this whole field exists to avoid: configuration standing in for observation.
    const { container } = render(<SettingsSurface />);

    expect(container.querySelector('[data-testid="renderer-in-use"]')?.textContent).toBe(
      "No pane has attached a renderer yet, so there is nothing to report.",
    );
  });

  it("shows no step-down notice when there was no step down", async () => {
    // A panel that always carries the sentence teaches the reader to skip the one line
    // that will matter later.
    const { container } = await mountApp();
    await panesReady();

    expect(text(await openSettings(container), "renderer-fell-back")).toBe("");
  });
});

describe("the controls that were never wired", () => {
  it("trying_the_fast_renderer_again_clears_the_record_so_the_next_launch_uses_webgl", async () => {
    localStorage.removeItem(FORCE);
    localStorage.setItem(ATTEMPT, "webgl");
    const { container } = await mountApp();
    await panesReady();
    const dialog = await openSettings(container);
    expect(rendererFellBack()).toEqual({ from: "webgl", to: "dom" });

    press(dialog, "renderer-retry-fast");

    expect(rendererFellBack()).toBeNull();
    expect(chooseRenderer().mode).toBe("webgl");
    // The sentence goes with the record, and the panel says what changed — nothing on
    // screen moves otherwise, because the panes already open keep what they attached.
    expect(text(dialog, "renderer-fell-back")).toBe("");
    expect(notices(container)).toContain("Panes opened from now on try WebGL again");
  });

  it("says_the_pin_still_decides_when_the_fallback_is_cleared_underneath_one", async () => {
    // A pin outranks the record, so with one in force this button changes nothing about
    // which renderer the next pane opens with. Claiming otherwise would make it a control
    // that lies about its own effect, which is worse than one that does nothing.
    localStorage.removeItem(FORCE);
    localStorage.setItem(ATTEMPT, "webgl");
    const { container } = await mountApp();
    await panesReady();
    const dialog = await openSettings(container);
    pin(dialog, "DOM");

    press(dialog, "renderer-retry-fast");

    expect(rendererFellBack()).toBeNull();
    expect(chooseRenderer().mode).toBe("dom");
    expect(notices(container)).toContain("still pinned to DOM");
  });

  it("pinning_a_renderer_is_what_the_next_pane_opens_with", async () => {
    const { container } = await mountApp();
    await panesReady();
    const dialog = await openSettings(container);

    pin(dialog, "WebGL");

    expect(pinnedRenderer()).toBe("webgl");
    expect(chooseRenderer().mode).toBe("webgl");
    // Said rather than left to be noticed: the pane on screen does not change renderer,
    // so without this the control looks inert.
    expect(notices(container)).toContain("Renderer pinned to WebGL");
  });

  it("returning_to_automatic_takes_the_pin_and_the_step_down_back_together", async () => {
    localStorage.removeItem(FORCE);
    localStorage.setItem(ATTEMPT, "webgl");
    const { container } = await mountApp();
    await panesReady();
    const dialog = await openSettings(container);
    pin(dialog, "DOM");
    expect(pinnedRenderer()).toBe("dom");

    pin(dialog, "Automatic");

    expect(pinnedRenderer()).toBeNull();
    expect(rendererFellBack()).toBeNull();
    // The sentence has to go with the record, or the panel keeps describing a step that
    // no longer applies to anything.
    expect(text(dialog, "renderer-fell-back")).toBe("");
    expect(chooseRenderer().mode).toBe("webgl");
  });
});

describe("the attempt marker", () => {
  it("a_pane_opened_after_startup_does_not_leave_a_crash_marker_behind_it", async () => {
    // Every pane records an attempt before it builds a renderer, and `main.tsx` cleared
    // exactly one of them — the first, two frames after mount. So opening a second tab an
    // hour into a session left a marker nothing would ever clear, and the next launch read
    // it as a crash and stepped down to a slower renderer that nothing had gone wrong
    // with. The pane that writes the marker is the one that can say it survived.
    const { container } = await mountApp();
    await panesReady();

    await act(async () => {
      const s = useWorkspace.getState();
      // A tab and a pane inside it, which is what the `+` button does — `addTab` alone
      // makes an empty tab, and an empty tab mounts no renderer to record an attempt for.
      const tabId = s.addTab();
      s.addPane(
        {
          id: "pane-second-tab",
          title: "Shell",
          cwd: "/",
          threadId: null,
          exited: false,
          exitCode: null,
          bell: false,
        },
        tabId,
      );
      s.setActiveTab(tabId);
    });
    await panesReady(2);
    // Both panes are on the page: the first tab's stays mounted when a second is shown,
    // which is what makes a later pane's attempt marker outlive the run that set it.
    expect(container.querySelectorAll("[data-pane]").length).toBe(2);

    expect(localStorage.getItem(ATTEMPT)).toBeNull();
    // The consequence, which is the thing that actually broke. The pin exists only so
    // jsdom is not asked for a GPU it has none of; the claim is about an unpinned
    // machine's next launch, so it is read the way one would read it.
    localStorage.removeItem(FORCE);
    expect(chooseRenderer()).toEqual({ mode: "webgl", reason: null });
  });

  it("a_split_tab_does_not_record_a_crash_that_neither_pane_had", async () => {
    // Both halves of a split mount in one React commit, and each asks which renderer to
    // use before either has painted. While the marker held the renderer name alone, the
    // second pane read the first's as a dead run's: it stepped down, wrote a fallback
    // record on a machine where nothing had gone wrong, and left Settings → Appearance
    // reporting a GPU crash to a user who never had one. Nothing clears that record, so
    // every launch after the first split drew with the slower renderer.
    //
    // Staged on an install that has already stepped down once, because that is what
    // decides the renderer here: jsdom has no GPU, and driving WebGL would be testing
    // its absence rather than testing Tervin.
    localStorage.removeItem(FORCE);
    localStorage.setItem(FELL_BACK, "dom");
    localStorage.setItem(FELL_BACK_FROM, "webgl");
    const { container } = await mountApp();
    await panesReady();

    await act(async () => {
      useWorkspace.getState().splitFocusedPane("row", {
        id: "pane-split-sibling",
        title: "Shell",
        cwd: "/",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      });
    });
    await panesReady(2);
    expect(container.querySelectorAll("[data-pane]").length).toBe(2);

    // The record says what it said before the split, and nobody was told otherwise.
    expect(rendererFellBack()).toEqual({ from: "webgl", to: "dom" });
    expect(notices(container)).not.toContain("stopped responding");
  });
});
