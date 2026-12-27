/**
 * @vitest-environment jsdom
 *
 * What the window sends of a pane while `tervin ctl wait-text` runs (#986): nothing before the
 * host says a wait began, the screen as it changes while one does, and nothing after.
 */

import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { Terminal } from "@xterm/xterm";
import * as api from "../lib/api";
import { attachScreen, screenIsShared, takeScreenBack, watchScreen } from "./sharedscreen";

beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => vi.restoreAllMocks());

function terminal(): Terminal {
  const term = new Terminal({ cols: 20, rows: 4, allowProposedApi: true });
  term.open(document.body.appendChild(document.createElement("div")));
  return term;
}
const write = (term: Terminal, text: string) => new Promise<void>((done) => term.write(text, done));
/** Longer than the time between two screens. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 400));

function host(answer: () => boolean = () => true): string[] {
  const seen: string[] = [];
  vi.spyOn(api, "ctlAttachScreen").mockResolvedValue(undefined);
  vi.spyOn(api, "ctlTakeScreenBack").mockResolvedValue(true);
  vi.spyOn(api, "ctlWatchedScreen").mockImplementation(async (_pane, screen) => {
    seen.push(screen.lines.join("\n"));
    return answer();
  });
  return seen;
}

it("a_screen_is_sent_only_while_a_wait_runs_and_once_for_a_burst", async () => {
  const seen = host();
  const term = terminal();
  const notice = vi.fn();
  await attachScreen("p1", term);
  await write(term, "one");
  await pause();
  expect(seen).toEqual([]);

  watchScreen({ paneId: "p1", watching: true }, term, notice);
  expect(seen).toEqual(["one"]);
  expect(notice).toHaveBeenCalledOnce();
  for (const word of [" two", " three", " four"]) await write(term, word);
  await pause();
  expect(seen).toEqual(["one", "one two three four"]);

  watchScreen({ paneId: "p1", watching: false }, term, notice);
  await write(term, "!");
  await pause();
  expect(seen).toHaveLength(2);
  expect(screenIsShared("p1")).toBe(false);
});

it("a_host_with_no_wait_left_is_sent_no_more", async () => {
  const seen = host(() => false);
  const term = terminal();
  watchScreen({ paneId: "p2", watching: true }, term, () => {});
  await write(term, "a");
  await pause();
  await write(term, "b");
  await pause();
  expect(seen).toHaveLength(1);
});

it("an_attach_can_be_taken_back_until_it_lapses", async () => {
  host();
  const term = terminal();
  await attachScreen("p3", term);
  expect(screenIsShared("p3")).toBe(true);
  expect(await takeScreenBack("p3")).toBe(true);
  expect(api.ctlTakeScreenBack).toHaveBeenCalledWith("p3");
  expect(screenIsShared("p3")).toBe(false);

  await attachScreen("p3", term);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5 * 60 * 1000);
  expect(screenIsShared("p3")).toBe(false);
});
