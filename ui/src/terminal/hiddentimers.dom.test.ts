// @vitest-environment jsdom
import { Terminal } from "@xterm/xterm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepZeroTimersPrompt } from "./hiddentimers";

const native = { set: window.setTimeout, clear: window.clearTimeout };
let hidden = true;
/** What WebKit does to a hidden page: no timer comes due. */
const heldBack = vi.fn(() => 7);

beforeEach(() => {
  hidden = true;
  heldBack.mockClear();
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  window.setTimeout = heldBack as unknown as typeof window.setTimeout;
  keepZeroTimersPrompt();
});
afterEach(() => {
  vi.restoreAllMocks();
  window.setTimeout = native.set;
  window.clearTimeout = native.clear;
});
const turn = () => new Promise((done) => native.set.call(window, done, 50));

it("output_is_parsed_to_its_end_while_the_page_is_hidden_and_its_timers_are_held_back", async () => {
  const term = new Terminal({ allowProposedApi: true });
  const parsed = vi.fn();
  for (let i = 0; i < 400; i++) term.write("x".repeat(20_000), parsed);
  await vi.waitFor(() => expect(parsed).toHaveBeenCalledTimes(400), { timeout: 20_000, interval: 20 });
}, 30_000);

it("a_timer_cleared_while_the_page_is_hidden_does_not_run", async () => {
  const ran = vi.fn();
  const id = window.setTimeout(ran, 0);
  window.setTimeout(ran, 0, "kept");
  window.clearTimeout(id);
  await turn();
  expect(ran.mock.calls).toEqual([["kept"]]);
});

it("a_timer_with_a_delay_or_on_a_page_that_is_seen_is_the_browsers_own", () => {
  window.setTimeout(() => {}, 20);
  hidden = false;
  window.setTimeout(() => {}, 0);
  expect(heldBack).toHaveBeenCalledTimes(2);
});
