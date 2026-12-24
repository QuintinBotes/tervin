/**
 * @vitest-environment jsdom
 *
 * Spec 049, US3: one find over the finished commands and the grid. The cards come from a real
 * `Terminal` releasing real OSC 133 bytes; the column is the one the pane draws.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import * as api from "../lib/api";
import { findStatus } from "../components/SearchOverlay";
import { attachHistory, historyCards, listenForMarks, setCurrentFind } from "./history";
import { HistoryColumn } from "./HistoryColumn";
import { cardMatches, commandsMatched, firstStop, nextStop, type FindStop } from "./historyfind";
import { numbered, session } from "./fixtures/osc133";

beforeAll(() => {
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let n = 0;

async function released(commands: { cmd: string; out: string[] }[]) {
  const paneId = `find-${n++}`;
  const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
  listenForMarks(term, attachHistory(paneId, term));
  await new Promise<void>((resolve) => term.write(session(commands), resolve));
  return paneId;
}

const COMMANDS = [
  { cmd: "npm test", out: [...numbered(40), "FAIL checkout needle", "Tests: 1 failed"] },
  { cmd: "ls", out: ["a", "b"] },
  { cmd: "grep -r needle .", out: ["src/x.ts: needle"] },
];

describe("spec 049: find over cards and the grid", () => {
  it("find_counts_matches_in_cards_and_on_screen_and_says_which", async () => {
    const pane = await released(COMMANDS);
    const matches = cardMatches(historyCards(pane), "needle", {});
    expect(commandsMatched(matches)).toBe(2);
    expect(findStatus({ found: true, commands: 2, onScreen: true, inPart: 0 })).toBe("in 2 commands and on screen");
    expect(findStatus({ found: true, commands: 1, onScreen: false, inPart: 0 })).toBe("in 1 command");
    expect(findStatus({ found: true, commands: 0, onScreen: true, inPart: 0 })).toBe("match");
    expect(findStatus({ found: false, commands: 0, onScreen: false, inPart: 0 })).toBe("no match");
    // Output it did not look at is said beside either answer.
    expect(findStatus({ found: false, commands: 0, onScreen: false, inPart: 1 })).toBe("no match, 1 long command searched in part");
    expect(findStatus({ found: true, commands: 1, onScreen: false, inPart: 2 })).toBe("in 1 command, 2 long commands searched in part");
    // Case and whole word are honoured as the grid's search honours them.
    expect(cardMatches(historyCards(pane), "NEEDLE", { caseSensitive: true })).toEqual([]);
    expect(commandsMatched(cardMatches(historyCards(pane), "need", { wholeWord: true }))).toBe(0);
  });

  it("stepping_runs_oldest_card_to_newest_then_the_grid", async () => {
    const pane = await released(COMMANDS);
    const cards = historyCards(pane);
    const matches = cardMatches(cards, "needle", {});
    // A new query lands on the grid, which is on screen.
    let stop: FindStop | null = firstStop(matches, true);
    expect(stop).toEqual({ kind: "grid" });
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      stop = nextStop(matches, stop, true, true);
      const key = stop?.kind === "card" ? stop.key : null;
      const card = cards.find((c) => c.key === key);
      seen.push(card ? card.prompt.map((r) => r.map((x) => x.text).join("")).join("") : "grid");
    }
    // The `grep` card matches twice: no record reached it, so it draws its prompt row too,
    // and the command line names the needle.
    expect(seen).toEqual(["% npm test", "% grep -r needle .", "% grep -r needle .", "grid"]);
    // With no grid match, a new query lands on the newest command, not the oldest.
    expect(firstStop(matches, false)).toMatchObject({ kind: "card", key: cards[2]!.key });
  });

  it("stepping_reaches_a_folded_card_and_opens_it", async () => {
    vi.spyOn(api, "on").mockResolvedValue(() => {});
    const pane = await released([{ cmd: "npm test", out: ["FAIL checkout needle", ...numbered(41)] }]);
    render(<HistoryColumn paneId={pane} columnRef={() => {}} onEscape={() => {}} />);
    // The prompt row and 42 lines of output, so 33 are folded, and the match is the first.
    expect(screen.getByRole("button", { name: "Show 33 more lines" })).toBeTruthy();
    const card = historyCards(pane)[0]!;
    const [match] = cardMatches([card], "needle", {});
    expect(match!.line).toBeLessThan(33);
    act(() => setCurrentFind(pane, match!));
    expect(screen.getByRole("button", { name: "Show fewer lines" }).getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector('[data-match="current"]')?.textContent).toBe("FAIL checkout needle");
  });
});
