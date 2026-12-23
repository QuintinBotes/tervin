/**
 * Layout faults seen on 2026-12-22 by walking the real window, each held by a measurement.
 *
 * jsdom lays nothing out, so every one of these passed the unit suite while it was wrong on
 * the screen. None of them needs the window to hold the keyboard, so this file runs on a
 * locked Mac.
 *
 * Local only: vim and a scripted OSC 777 line in panes of the throwaway profile. No agent.
 */
import { spawnSync } from "node:child_process";
import { ipc, waitForWorkspace } from "./ipc";
import { blockOutput, openTerminalSurface, paneIds, runInNamedPane, typeInNamedPane, waitForBlock } from "./pane";
import { setCssWidth, settle } from "./visual";

/** The window's own minimum, and the tallest that CI's 768-point display shows. */
const HEIGHT = 760;

/** A ⌘ chord, dispatched in the page: a real key press needs the window to hold the keyboard. */
const press = (key: string, code: string, shift = false) =>
  browser.execute(
    (k: string, c: string, shiftKey: boolean) =>
      void document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: k, code: c, metaKey: true, shiftKey, bubbles: true, cancelable: true }),
      ),
    key,
    code,
    shift,
  );

/** Close every pane but one: the specs share one window, and count its panes. */
async function onePane(): Promise<void> {
  for (let open = await paneIds(); open.length > 1; ) {
    await press("w", "KeyW");
    const had = open.length;
    await browser.waitUntil(async () => {
      // Asked first when something still runs in the pane, such as the stand-in agent's sleep.
      const sure = $('[data-testid="close-confirm"]');
      if (await sure.isExisting()) await sure.click();
      return (open = await paneIds()).length < had;
    }, {
      timeoutMsg: `⌘W closed none of ${had} panes`,
    });
  }
}

describe("what the window draws, measured", () => {
  before(async () => {
    await waitForWorkspace();
    await openTerminalSurface();
    await onePane();
  });

  after(async () => {
    await press("1", "Digit1");
    await onePane();
  });

  it("a_full_screen_programs_last_row_is_above_the_bars", async function () {
    // vim draws its command line on the last row. The bars that say recording is paused were
    // drawn over it, so what a person typed after `:` could not be seen.
    if (spawnSync("vim", ["--version"]).status !== 0) return this.skip();
    const pane = (await paneIds())[0]!;
    await typeInNamedPane(pane, "vim -u NONE\n");
    const bar = $(`[data-pane="${pane}"] [data-testid="alt-screen-paused"]`);
    await bar.waitForExist({ timeout: 20_000, timeoutMsg: "vim never took the grid" });
    try {
      const gap = () =>
        browser.execute((id: string) => {
          const well = document.querySelector(`[data-pane="${id}"]`)!;
          const screen = well.querySelector(".xterm-screen")!.getBoundingClientRect();
          const strip = well.querySelector('[data-testid="alt-screen-paused"]')!.parentElement!;
          return strip.getBoundingClientRect().top - screen.bottom;
        }, pane);
      await browser.waitUntil(async () => (await gap()) >= 0, {
        timeout: 10_000,
        timeoutMsg: "the bars cover the grid's last row",
      });
    } finally {
      await typeInNamedPane(pane, ":q!\n");
      await bar.waitForExist({ reverse: true, timeout: 20_000 });
    }
  });

  it("the_rails_icons_are_under_its_mark", async () => {
    await setCssWidth(900, HEIGHT);
    await settle();
    const offsets = await browser.execute(() => {
      const centre = (e: Element) => {
        const r = e.getBoundingClientRect();
        return r.left + r.width / 2;
      };
      const rail = document.querySelector('[data-testid="sidebar"]')!;
      const mark = centre(rail.querySelector('[role="img"]')!);
      return [...rail.querySelectorAll("button svg")].map((svg) => Math.abs(centre(svg) - mark));
    });
    expect(offsets.length).toBeGreaterThan(4);
    expect(Math.max(...offsets)).toBeLessThan(1);
  });

  it("showing_the_file_explorer_leaves_the_shell_running", async () => {
    // The pane was remounted, which closes its shell and whatever ran in it; a new one took its place.
    const pane = (await paneIds())[0]!;
    await runInNamedPane(pane, "KEPT=still-here");
    const explorer = $('[data-testid="explorer-column"]');
    await press("E", "KeyE", true);
    await explorer.waitForExist();
    await runInNamedPane(pane, 'echo "shell $KEPT"');
    const block = await waitForBlock('echo "shell $KEPT"');
    await browser.waitUntil(async () => (await blockOutput(block.id)).includes("shell"));
    expect(await blockOutput(block.id)).toContain("shell still-here");
    await press("E", "KeyE", true);
    await explorer.waitForExist({ reverse: true });
  });

  it("a_narrow_pane_header_says_the_agents_state_in_full", async () => {
    await setCssWidth(1000, HEIGHT);
    await press("d", "KeyD");
    await browser.waitUntil(async () => (await paneIds()).length === 2, { timeoutMsg: "the pane did not split" });
    await settle();
    const pane = (await paneIds())[0]!;
    const said = (event: string) =>
      `printf '\\033]777;notify;warp://cli-agent;{"v":1,"agent":"claude","event":"${event}","session_id":"walk-1","cwd":"/tmp","query":"walk"}\\007'`;
    // Slept between, as a real agent's two hooks are apart; a trailing sleep keeps it running.
    await typeInNamedPane(pane, `${said("session_start")}; sleep 1; ${said("prompt_submit")}; sleep 30\n`);
    const header = $(`[data-pane="${pane}"] [data-testid="pane-head-agent"]`);
    await browser.waitUntil(async () => (await header.isExisting()) && (await header.getText()).includes("Running"), {
      timeout: 20_000,
      timeoutMsg: "the pane's header never said an agent is running in it",
    });
    const cut = await browser.execute((id: string) => {
      const box = document.querySelector(`[data-pane="${id}"] [data-testid="pane-head-agent"]`)!;
      const words = [...box.querySelectorAll("span")].filter((e) => e.textContent === "Running").at(-1)!;
      return words.getBoundingClientRect().right - box.getBoundingClientRect().right;
    }, pane);
    expect(cut).toBeLessThanOrEqual(0.5);
  });

  it("a_diff_in_review_can_be_read_to_its_end", async () => {
    // The card clips its own corners, so it shrank to 126px of its 559 and nothing scrolled.
    await setCssWidth(1280, HEIGHT);
    await press("4", "Digit4");
    const card = $('[data-testid="review-detail"] article');
    await card.waitForExist({ timeout: 20_000, timeoutMsg: "Review drew no file of the fixture's changes" });
    await settle();
    const read = await browser.execute(() => {
      const detail = document.querySelector('[data-testid="review-detail"]')!;
      const cut = [...detail.querySelectorAll("article")].map((a) => a.scrollHeight - a.clientHeight);
      return { cut: Math.max(...cut), height: detail.clientHeight };
    });
    expect(read.cut).toBeLessThanOrEqual(1);
    expect(read.height).toBeGreaterThanOrEqual(400);
  });

  it("an_empty_column_is_a_place_to_drop_a_card_all_the_way_down", async () => {
    // It was as tall as its title, so a card could be dropped on the word and nowhere else.
    await ipc("task_create", {
      expectedProject: (await ipc<{ project_key: string }>("environment")).project_key,
      draft: { title: "A card to move", body: "", roleId: null },
      criteria: [],
    });
    await press("2", "Digit2");
    await $('[data-testid="board-column-review"]').waitForExist();
    const heights = await browser.execute(() =>
      [...document.querySelectorAll("[data-board-column]")].map((e) => e.getBoundingClientRect().height),
    );
    expect(Math.min(...heights)).toBeGreaterThan(400);
    await press("1", "Digit1");
  });

  it("settings_does_not_scroll_sideways", async () => {
    // The Warden row's note is a path, and one long word pushed the page wider than itself.
    await setCssWidth(1000, HEIGHT);
    await press(",", "Comma");
    await $('[data-testid="settings-theme-light"]').waitForExist({ timeout: 20_000 });
    // And a provider's test button is a sentence, which did the same.
    await $('[data-testid="settings-nav-providers"]').click();
    await $('[data-testid^="provider-test-"]').waitForExist({ timeout: 20_000 });
    await settle();
    const wide = await browser.execute(() =>
      [...document.querySelectorAll("main, main *")]
        .filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth)
        .map((e) => `${e.className}: ${e.scrollWidth} > ${e.clientWidth}`),
    );
    expect(wide).toEqual([]);
  });

  it("the_rules_in_connections_are_the_hairline_and_not_the_ink", async () => {
    await press("1", "Digit1");
    await browser.execute(
      () =>
        void document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "O", code: "KeyO", metaKey: true, shiftKey: true, bubbles: true, cancelable: true }),
        ),
    );
    const row = $('[role="dialog"][aria-label="Connections"] [data-testid="connections-saved-empty"]');
    await row.waitForExist({ timeout: 20_000 });
    const drawn = await browser.execute(() => {
      const panel = document.querySelector('[role="dialog"][aria-label="Connections"]')!;
      const hairline = document.createElement("i");
      hairline.style.color = "var(--border)";
      panel.append(hairline);
      const want = getComputedStyle(hairline).color;
      hairline.remove();
      const ruled = [...panel.querySelectorAll(".border-b")].map((e) => getComputedStyle(e).borderBottomColor);
      return { want, ruled };
    });
    await $('[role="dialog"][aria-label="Connections"]').$("button=Close").click();
    expect(drawn.ruled.length).toBeGreaterThan(0);
    expect([...new Set(drawn.ruled)]).toEqual([drawn.want]);
  });

  it("a_button_that_says_border_and_no_colour_draws_the_hairline", async () => {
    // The Role not chosen in the launch dialog was the brighter of the two, and a spec's row was ringed in ink.
    const drawn = await browser.execute(() => {
      const button = document.createElement("button");
      button.className = "border";
      button.style.color = "var(--foreground)";
      const hairline = document.createElement("i");
      hairline.style.color = "var(--border)";
      document.querySelector("main")!.append(button, hairline);
      const got = { button: getComputedStyle(button).borderTopColor, want: getComputedStyle(hairline).color };
      button.remove();
      hairline.remove();
      return got;
    });
    expect(drawn.button).toBe(drawn.want);
  });

  it("a_note_in_the_composers_pickers_is_clear_of_the_tick_and_inside_the_menu", async () => {
    // The menu was held to its trigger's width, so an endpoint's address ran under the tick.
    await press("1", "Digit1");
    await $('[data-testid="composer-box"]').click();
    await $('[aria-label="Agent profile"]').waitForDisplayed();
    await browser.execute(() => {
      const button = document.querySelector('[aria-label="Agent profile"]')!;
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
        const Kind = type.startsWith("p") ? PointerEvent : MouseEvent;
        button.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, button: 0 }));
      }
    });
    await $('[data-slot="select-item"]').waitForDisplayed();
    await settle();
    const past = await browser.execute(() =>
      [...document.querySelectorAll('[data-slot="select-item"]')].flatMap((row) =>
        // 28 is the tick's place at the end of a row: 16 wide, 8 from the edge, 4 clear.
        [...row.querySelectorAll("span.text-xs")].map(
          (note) => note.getBoundingClientRect().right - (row.getBoundingClientRect().right - 28),
        ),
      ),
    );
    await browser.execute(() =>
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    expect(past.length).toBeGreaterThan(0);
    expect(Math.max(...past)).toBeLessThanOrEqual(0.5);
  });

  it("a_tab_that_was_behind_while_the_window_got_shorter_still_draws_its_pane", async function () {
    // It has to be taller than the minimum first, and CI's display shows no taller window.
    if ((await browser.execute(() => window.screen.availHeight)) < 1000) return this.skip();
    // The pane came back blank, prompt and all, until the next resize. Last in the file: it leaves a second tab.
    await press("1", "Digit1");
    await setCssWidth(1280, 1000);
    const before = await paneIds();
    await press("t", "KeyT");
    await browser.waitUntil(async () => (await paneIds()).some((id) => !before.includes(id)), {
      timeoutMsg: "no new tab opened",
    });
    await settle();
    const openTab = (last: boolean) =>
      browser.execute((end: boolean) => {
        const tabs = [...document.querySelectorAll<HTMLElement>('[data-testid="pane-tab-strip"] [role="tab"]')];
        tabs.at(end ? -1 : 0)!.click();
      }, last);
    await openTab(false);
    await settle();
    await setCssWidth(1280, HEIGHT);
    await settle();
    await openTab(true);
    await browser.waitUntil(
      () =>
        browser.execute(() => {
          const screen = [...document.querySelectorAll(".xterm-screen")].find((e) => e.getClientRects().length > 0)!;
          const pane = screen.closest("[data-pane]")!;
          return screen.getBoundingClientRect().top < pane.getBoundingClientRect().bottom;
        }),
      { timeout: 5_000, timeoutMsg: "the pane's grid is below the pane" },
    );
  });

  it("more_tabs_than_fit_scroll_and_do_not_run_over_the_controls_beside_them", async () => {
    await setCssWidth(1000, HEIGHT);
    for (let n = 0; n < 14; n++) await press("t", "KeyT");
    await settle();
    const read = await browser.execute(() => {
      const strip = document.querySelector('[data-testid="pane-tab-strip"]')!;
      const box = strip.getBoundingClientRect();
      const tab = strip.querySelector('[role="tab"][aria-selected="true"]')!.getBoundingClientRect();
      const wider = strip.scrollWidth > strip.clientWidth;
      return { wider, clips: getComputedStyle(strip).overflowX, past: Math.max(tab.right - box.right, box.left - tab.left) };
    });
    expect(read.wider).toBe(true);
    expect(read.clips).toBe("auto");
    expect(read.past).toBeLessThanOrEqual(0.5);
  });
});
