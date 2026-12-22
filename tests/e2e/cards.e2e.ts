/**
 * Finished commands as cards, in the real window (spec 049).
 *
 * The unit lane drives a real xterm with recorded bytes and a stubbed host. What it cannot say
 * is what a real shell, the real store and WebKit's own layout make of it together: that a page
 * of stored output reaches the card over the real command, that a selection crosses two cards,
 * that the lines above load as the column is scrolled and the ones being read stay put, and what
 * comes back after a `SIGKILL` with a live daemon underneath.
 *
 * Every command runs in the throwaway profile. Nothing here is timed: a figure taken beside the
 * other builds this machine runs would be a figure about them.
 */
import { spawnSync } from "node:child_process";
import { Key } from "webdriverio";
import { daemonCommand, relaunchApp } from "./app";
import { ipc, waitForWorkspace } from "./ipc";
import {
  blockOutput,
  keepOnlyOnePane,
  openScratchPane,
  openTerminalSurface,
  runInNamedPane,
  typeInNamedPane,
  waitForBlock,
} from "./pane";

interface Card {
  name: string;
  lines: string[];
  buttons: string[];
  text: string;
}

/** The cards a pane is drawing, oldest first. */
async function cards(pane: string): Promise<Card[]> {
  return await browser.execute(
    (id) =>
      Array.from(document.querySelectorAll(`[data-pane="${id}"] .history-column > article`)).map((card) => ({
        name: card.getAttribute("aria-label") ?? "",
        lines: Array.from(card.querySelectorAll("[data-line]")).map((line) => line.textContent ?? ""),
        buttons: Array.from(card.querySelectorAll("button")).map((button) => button.textContent ?? ""),
        text: card.textContent ?? "",
      })),
    pane,
  );
}

/** Wait for the card whose accessible name starts with `command`, as `want` describes it. */
async function cardOf(pane: string, command: string, want: (card: Card) => boolean = () => true): Promise<Card> {
  let seen: Card[] = [];
  await browser
    .waitUntil(
      async () => {
        seen = await cards(pane);
        return seen.some((card) => card.name.startsWith(command) && want(card));
      },
      { timeout: 40_000 },
    )
    .catch(() => {
      const found = seen.map((c) => ({ name: c.name, lines: c.lines.length, last: c.lines.at(-1), buttons: c.buttons }));
      throw new Error(`no card for \`${command}\` as asked. The pane draws: ${JSON.stringify(found)}`);
    });
  return seen.filter((card) => card.name.startsWith(command) && want(card)).at(-1)!;
}

/** Press a control of a command's card by the words on it. */
async function press(pane: string, command: string, words: string): Promise<void> {
  const pressed = await browser.execute(
    (id, name, label) => {
      const card = Array.from(document.querySelectorAll(`[data-pane="${id}"] .history-column > article`))
        .filter((c) => c.getAttribute("aria-label")?.startsWith(name))
        .at(-1);
      const button = Array.from(card?.querySelectorAll("button") ?? []).find((b) => b.textContent?.startsWith(label));
      button?.click();
      return Boolean(button);
    },
    pane,
    command,
    words,
  );
  if (!pressed) throw new Error(`the card for \`${command}\` has no control reading "${words}"`);
}

const numbered = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

/** What `block_output` answers for a Block, as lines. */
async function storedLines(command: string): Promise<string[]> {
  const text = await blockOutput((await waitForBlock(command)).id);
  const lines = text.split("\n").map((line) => line.replace(/\r$/, ""));
  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
}

describe("Finished commands in the real window", () => {
  let pane = "";

  before(async () => {
    await waitForWorkspace();
    await openTerminalSurface();
    pane = await openScratchPane();
  });

  it("draws_a_command_as_a_card_that_folds_and_opens_on_what_the_store_holds", async () => {
    await runInNamedPane(pane, "seq 45");
    // The status comes on an event of its own, and until it does the card says none was reported.
    const folded = await cardOf(pane, "seq 45, exit 0, ", (c) => c.buttons.includes("Show 35 more lines"));
    expect(folded.lines).toEqual(numbered(36, 45));
    await press(pane, "seq 45", "Show 35 more lines");
    const open = await cardOf(pane, "seq 45", (c) => c.lines.length > 10);
    expect(open.lines).toEqual(await storedLines("seq 45"));
    await press(pane, "seq 45", "Show fewer lines");
  });

  it("keeps_the_colours_and_a_last_line_with_no_newline", async () => {
    const command = `printf '\\033[31mred\\033[0m plain\\nlast'`;
    await runInNamedPane(pane, command);
    const card = await cardOf(pane, "printf", (c) => c.lines.length === 2);
    expect(card.lines[0]).toBe("red plain");
    expect(card.lines[1]).toMatch(/^last/);
    const colour = await browser.execute((id) => {
      const spans = Array.from(document.querySelectorAll<HTMLElement>(`[data-pane="${id}"] [data-line] span`));
      return spans.find((span) => span.textContent === "red")?.style.color ?? "";
    }, pane);
    expect(colour).not.toBe("");
  });

  it("copies_a_selection_across_two_cards_with_the_line_breaks_the_output_had", async () => {
    await runInNamedPane(pane, "seq 2");
    await cardOf(pane, "seq 2,", (c) => c.lines.length === 2);
    await runInNamedPane(pane, "echo second");
    await cardOf(pane, "echo second", (c) => c.lines.length === 1);
    // The Selection API and a `copy` event, not a pointer: this driver's pointer selects
    // nothing in WebKit (`docs/PERFORMANCE.md`, form C row 3).
    const copied = await browser.execute((id) => {
      const column = document.querySelector(`[data-pane="${id}"] .history-column`)!;
      const last = Array.from(column.querySelectorAll(":scope > article")).slice(-2);
      const lines = last.flatMap((card) => Array.from(card.querySelectorAll("[data-line]")));
      const range = document.createRange();
      range.setStart(lines[0]!, 0);
      range.setEnd(lines[lines.length - 1]!, lines[lines.length - 1]!.childNodes.length);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      const clipboard = new DataTransfer();
      column.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: clipboard }));
      selection.removeAllRanges();
      return clipboard.getData("text/plain");
    }, pane);
    expect(copied).toBe("1\n2\n$ echo second\nsecond");
  });

  it("reads_the_lines_above_as_the_column_is_scrolled_and_keeps_the_readers_place", async () => {
    await runInNamedPane(pane, "seq 5000");
    await cardOf(pane, "seq 5000", (c) => c.buttons.includes("Show 4990 more lines"));
    await press(pane, "seq 5000", "Show 4990 more lines");
    // The last page, which is all that is loaded: 2,000 lines, and the rest are counted.
    const opened = await cardOf(pane, "seq 5000", (c) => c.lines.length === 2000);
    expect(opened.lines[0]).toBe("3001");
    expect(opened.buttons).toContain("Show earlier lines, 3000 above");

    // Scrolled to the first line loaded, by the scroller itself: the page above comes unasked.
    const place = await browser.execute((id) => {
      const column = document.querySelector<HTMLElement>(`[data-pane="${id}"] .history-column`)!;
      const line = Array.from(column.querySelectorAll<HTMLElement>("[data-line]")).find((l) => l.textContent === "3001")!;
      column.scrollTop += line.getBoundingClientRect().top - column.getBoundingClientRect().top - 40;
      return line.getBoundingClientRect().top;
    }, pane);
    await cardOf(pane, "seq 5000", (c) => c.lines.length === 4000);
    const after = await browser.execute((id) => {
      const lines = Array.from(document.querySelectorAll<HTMLElement>(`[data-pane="${id}"] [data-line]`));
      return lines.find((l) => l.textContent === "3001")!.getBoundingClientRect().top;
    }, pane);
    expect(Math.abs(after - place)).toBeLessThan(2);

    // Left far behind, it folds and lets the pages go. An opened card below it is what puts it
    // that far: this pane has too few others above for its own top to leave the view.
    const toTheBottom = () =>
      browser.execute((id) => {
        const column = document.querySelector<HTMLElement>(`[data-pane="${id}"] .history-column`)!;
        column.scrollTop = column.scrollHeight;
      }, pane);
    await runInNamedPane(pane, "seq 400");
    await cardOf(pane, "seq 400", (c) => c.buttons.includes("Show 390 more lines"));
    await toTheBottom();
    await press(pane, "seq 400", "Show 390 more lines");
    await cardOf(pane, "seq 400", (c) => c.lines.length === 400);
    await toTheBottom();
    await cardOf(pane, "seq 5000", (c) => c.lines.length === 10);
  });

  it("names_the_size_of_output_too_long_to_count_and_reads_it_when_opened", async () => {
    // 9.2 MB: past the 8 MiB a card reads unasked, and past the inline head in the row.
    const command = "yes 0123456789012345678901234567890123456789 | head -n 230000";
    await runInNamedPane(pane, command);
    const card = await cardOf(pane, "yes 0123", (c) => c.buttons.some((b) => b.startsWith("Show the full output (")));
    expect(card.lines).toHaveLength(10);
    await press(pane, "yes 0123", "Show the full output (");
    const opened = await cardOf(pane, "yes 0123", (c) => c.lines.length > 10);
    // A page of the 230,000: how many of its 2,000 lines are drawn turns on zsh's own blanked
    // end mark, which the store counts as a line.
    const above = Number(/Show earlier lines, (\d+) above/.exec(opened.text)?.[1]);
    expect(above + opened.lines.length).toBe(230_000);
    expect(opened.lines.length).toBeGreaterThan(1_990);
    // It stays open, with the opened card above it folding because it is now far away.
    await cardOf(pane, "seq 400", (c) => c.lines.length === 10);
    await browser.pause(3_000);
    expect((await cardOf(pane, "yes 0123")).lines).toHaveLength(opened.lines.length);
    await press(pane, "yes 0123", "Show fewer lines");
  });

  it("finds_a_line_that_is_stored_and_not_loaded", async () => {
    await runInNamedPane(pane, "seq 1 4000 | sed 's/^7$/needle-in-the-store/'");
    await cardOf(pane, "seq 1 4000", (c) => c.buttons.includes("Show 3990 more lines"));
    await $(`[data-pane="${pane}"] .xterm-helper-textarea`).click();
    await browser.keys([Key.Command, "f"]);
    const field = $('[role="search"] input');
    await field.waitForDisplayed({ timeout: 10_000, timeoutMsg: "⌘F did not open the find bar" });
    await field.setValue("needle-in-the-store");
    await browser.waitUntil(
      async () =>
        await browser.execute(
          () => document.querySelector('[data-match="current"]')?.textContent === "needle-in-the-store",
        ),
      { timeout: 40_000, timeoutMsg: "the match in the unloaded lines was never drawn" },
    );
    await browser.keys([Key.Escape]);
  });

  it("gives_the_whole_pane_to_vim_and_says_what_was_not_captured", async () => {
    await runInNamedPane(pane, "vim -u NONE -N");
    const hidden = () =>
      browser.execute(
        (id) => document.querySelector<HTMLElement>(`[data-pane="${id}"] .history-column`)?.hidden ?? null,
        pane,
      );
    await browser.waitUntil(async () => (await hidden()) === true, { timeout: 40_000, timeoutMsg: "vim did not take the pane" });
    await typeInNamedPane(pane, ":q!\n");
    await browser.waitUntil(async () => (await hidden()) === false, { timeout: 40_000, timeoutMsg: "the cards did not come back" });
    const card = await cardOf(pane, "vim", (c) => c.text.includes("A full-screen program used this terminal."));
    expect(card.name).toMatch(/^vim -u NONE -N, exit 0, /);
  });

  it("gives_the_whole_pane_to_less_and_htop_and_brings_the_cards_back", async () => {
    // htop is not on every machine; one that is absent has nothing to say here.
    const installed = (program: string) => spawnSync("/bin/zsh", ["-lc", `command -v ${program}`]).status === 0;
    for (const [program, command] of [["less", "seq 500 | less"], ["htop", "htop"]] as const) {
      if (!installed(program)) continue;
      await runInNamedPane(pane, command);
      const hidden = () =>
        browser.execute(
          (id) => document.querySelector<HTMLElement>(`[data-pane="${id}"] .history-column`)?.hidden ?? null,
          pane,
        );
      await browser.waitUntil(async () => (await hidden()) === true, { timeout: 40_000, timeoutMsg: `${program} did not take the pane` });
      await typeInNamedPane(pane, "q");
      await browser.waitUntil(async () => (await hidden()) === false, { timeout: 40_000, timeoutMsg: `the cards did not come back after ${program}` });
      await cardOf(pane, command, (c) => c.text.includes("A full-screen program used this terminal."));
    }
  });

  it("keeps_every_row_of_a_command_the_window_was_resized_under", async () => {
    const size = await browser.getWindowSize();
    const older = (await cardOf(pane, "seq 2,")).lines;
    const command = "for i in $(seq 1 300); do echo row-$i; sleep 0.01; done";
    try {
      await runInNamedPane(pane, command);
      // Narrower and shorter, then back, while it prints: the first re-wraps the grid and the
      // second changes its height.
      await browser.setWindowSize(size.width - 300, size.height - 200);
      await browser.pause(1_000);
      await browser.setWindowSize(size.width, size.height);
      await cardOf(pane, "for i in", (c) => c.buttons.includes("Show 290 more lines"));
      await press(pane, "for i in", "Show 290 more lines");
      const open = await cardOf(pane, "for i in", (c) => c.lines.length > 10);
      expect(open.lines).toEqual(Array.from({ length: 300 }, (_, i) => `row-${i + 1}`));
      expect((await cardOf(pane, "seq 2,")).lines).toEqual(older);
    } finally {
      await browser.setWindowSize(size.width, size.height);
    }
  });
});

describe("Finished commands across a killed window", () => {
  const environment = () => ipc<{ supervisor: { kind: string; reason: string | null } }>("environment");

  before(async () => {
    const started = daemonCommand("start");
    if (started.code !== 0) throw new Error(`\`tervin daemon start\` failed:\n${started.output}`);
    await relaunchApp();
    await waitForWorkspace();
    await openTerminalSurface();
    const { supervisor } = await environment();
    if (supervisor.kind !== "daemon") throw new Error(`the panes are held by "${supervisor.kind}": ${supervisor.reason}`);
  });

  after(async () => {
    daemonCommand("stop");
    // See `reattach.e2e.ts`: a window attached to a supervisor that is gone takes no keystroke.
    await relaunchApp();
    await waitForWorkspace();
  });

  it("puts_the_replay_in_one_card_and_loses_none_of_it_to_the_next_command", async () => {
    let pane = await keepOnlyOnePane();
    await runInNamedPane(pane, "seq 10000");
    const session = (await waitForBlock("seq 10000")).pane_id;
    await browser.waitUntil(
      async () => {
        const saved = await ipc<string | null>("workspace_load", { id: "last-session" });
        return saved?.includes(session) ?? false;
      },
      { timeout: 40_000, timeoutMsg: "no save carried the pane's session" },
    );

    await relaunchApp("SIGKILL");
    await waitForWorkspace();
    await openTerminalSurface();
    pane = await keepOnlyOnePane();
    await browser.waitUntil(async () => (await $$(`[data-pane="${pane}"] .xterm-helper-textarea`).length) === 1, { timeout: 40_000 });
    await runInNamedPane(pane, "echo after-the-kill");
    await cardOf(pane, "echo after-the-kill");
    const drawn = await cards(pane);
    const replay = drawn.filter((c) => c.name === "Output the pane supervisor replayed");
    expect(replay).toHaveLength(1);
    const fold = replay[0]!.buttons.find((b) => b.startsWith("Show "));
    console.log(`the replay's card: ${fold ?? "no fold"}, over ${replay[0]!.lines.length} lines`);
    await press(pane, "Output the pane supervisor replayed", "Show ");
    const open = await cardOf(pane, "Output the pane supervisor replayed", (c) => c.lines.length > 10);
    const printed = open.lines.filter((line) => /^\d+$/.test(line)).map(Number);
    console.log(`rows of the replay on the card: ${printed.length}, from ${printed[0]} to ${printed.at(-1)}`);
    expect(printed.at(-1)).toBe(10_000);
    // Unbroken from the oldest row the supervisor still had: none went with the clear.
    expect(printed).toEqual(numbered(printed[0]!, 10_000).map(Number));
    expect(printed.length).toBeGreaterThan(1_000);
  });
});

describe("Finished commands after a relaunch", () => {
  it("restores_them_as_one_card_drawn_once", async () => {
    await waitForWorkspace();
    await openTerminalSurface();
    let pane = await keepOnlyOnePane();
    const marker = `kept-${Date.now().toString(36)}`;
    await runInNamedPane(pane, `echo ${marker}`);
    await cardOf(pane, `echo ${marker}`);
    await browser.waitUntil(
      async () => {
        const saved = await ipc<string | null>("workspace_load", { id: "last-session" });
        const panes = saved ? ((JSON.parse(saved) as { panes?: { id: string }[] }).panes ?? []) : [];
        for (const { id } of panes) {
          const body = await ipc<string | null>("scrollback_load", { paneKey: id, program: null });
          if (body?.includes(marker)) return true;
        }
        return false;
      },
      { timeout: 60_000, timeoutMsg: "the pane's output was never saved" },
    );
    await relaunchApp();
    await waitForWorkspace();
    await openTerminalSurface();
    pane = await keepOnlyOnePane();
    const restored = await cardOf(pane, "Restored from the last session");
    const all = await cards(pane);
    expect(all.filter((c) => c.name === "Restored from the last session")).toHaveLength(1);
    // The command line and its output, once each.
    if (restored.buttons.some((b) => b.startsWith("Show "))) await press(pane, "Restored from the last session", "Show ");
    const open = await cardOf(pane, "Restored from the last session", (c) => c.lines.some((l) => l === marker));
    expect(open.lines.filter((l) => l === marker)).toHaveLength(1);
  });
});
