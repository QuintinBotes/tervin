/**
 * @vitest-environment jsdom
 *
 * Dictation (#1037): where the words go, when they go nowhere, and what the mark says. The host is
 * a stand-in that says what `dictation.rs` says; **no speech was recognised and no microphone was
 * opened** by any of this. The host's half is in that file's own tests.
 */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";
import * as pane from "../components/TerminalPane";
import { DictationMark } from "../shell/DictationMark";
import { DictateButton } from "../surfaces/terminal/DictateButton";
import * as api from "./api";
import { dictationKey, dictationTarget, toggleDictation, useDictation, type DictationTarget } from "./dictation";
import { DEFAULT_APPEARANCE, NEW_THREAD_DRAFT, useWorkspace, type Pane, type Tab } from "./store";
import { t } from "./strings";

let host: (said: api.DictationSaid) => void = () => {};
let open: MockInstance<typeof api.dictationStart>;
let close: MockInstance<typeof api.dictationStop>;
let typed: MockInstance<typeof pane.writeToPane>;
let atPrompt = true;

const COMPOSER: DictationTarget = { kind: "composer", threadId: null };
const PANE: DictationTarget = { kind: "pane", paneId: "p1" };
const plain = { id: "p1", name: "zsh", threadId: null, exited: false } as Pane;

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done))));
const now = () => useDictation.getState().now;
const draft = () => useWorkspace.getState().composerDrafts[NEW_THREAD_DRAFT] ?? "";
const notices = () => useWorkspace.getState().notices;
const say = (said: Record<string, unknown>) =>
  act(() => host({ session: now()!.session, ...said } as api.DictationSaid));
const press = async (target: DictationTarget) => {
  act(() => toggleDictation(target));
  await settle();
};
const ended = (text: string | null, kind = "done") => say({ kind: "ended", why: { kind }, text });

beforeEach(() => {
  atPrompt = true;
  // Asked once for the life of the window, so `host` is the first test's for every one after it.
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    if (event === "dictation://said") host = handler as typeof host;
    return Promise.resolve(() => {});
  });
  open = vi.spyOn(api, "dictationStart").mockResolvedValue("en-US");
  close = vi.spyOn(api, "dictationStop").mockResolvedValue(undefined);
  typed = vi.spyOn(pane, "writeToPane").mockReturnValue("written");
  vi.spyOn(pane, "paneAtItsPrompt").mockImplementation(() => atPrompt);
  vi.spyOn(pane, "backendPaneId").mockReturnValue("host-1");
  useDictation.setState({ now: null });
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE, dictation: true },
    surface: "terminal",
    activeThreadId: null,
    composerDrafts: {},
    notices: [],
    panes: { p1: plain, p2: { ...plain, id: "p2" } },
    tabs: [{ id: "t1", activePaneId: "p1" } as Tab],
    activeTabId: "t1",
  });
});
afterEach(cleanup);

it("is_off_until_the_person_turns_it_on_and_then_opens_only_on_a_press", async () => {
  expect(DEFAULT_APPEARANCE.dictation).toBe(false);
  useWorkspace.setState({ appearance: DEFAULT_APPEARANCE });
  render(<DictateButton />);
  expect(screen.queryByTestId("composer-dictate")).toBeNull();
  await press(COMPOSER);
  expect(open).not.toHaveBeenCalled();
  expect(notices()).toEqual([t("dictation.off")]);

  act(() => useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, dictation: true } }));
  await settle();
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("composer-dictate"));
  await settle();
  expect(open).toHaveBeenCalledTimes(1);
});

it("the_words_wait_in_the_composer_after_what_was_typed_and_nothing_is_sent", async () => {
  const sent = vi.spyOn(api, "threadStart");
  useWorkspace.setState({ composerDrafts: { [NEW_THREAD_DRAFT]: "Please" } });
  await press(COMPOSER);
  say({ kind: "heard", text: "list the" });
  expect(draft()).toBe("Please");
  await press(COMPOSER);
  expect(close).toHaveBeenCalledWith(expect.any(String), true);
  ended("list the files");
  expect(draft()).toBe("Please list the files");
  expect(now()).toBeNull();
  expect(sent).not.toHaveBeenCalled();
  expect(typed).not.toHaveBeenCalled();
});

it("words_for_a_pane_are_one_line_through_the_one_door_with_no_return", async () => {
  await press(PANE);
  expect(open).toHaveBeenCalledWith(expect.any(String), "host-1", "");
  ended("list the\nfiles\r");
  expect(typed).toHaveBeenCalledTimes(1);
  expect(typed.mock.calls[0]![0]).toBe("p1");
  expect(typed.mock.calls[0]![1].trim()).toBe("list the files");
  expect(typed.mock.calls[0]![1]).not.toMatch(/[\r\n]/);
});

it("a_pane_that_reads_a_password_or_runs_a_program_opens_no_microphone", async () => {
  useWorkspace.setState({ panes: { p1: { ...plain, secureInput: true } } });
  await press(PANE);
  atPrompt = false;
  useWorkspace.setState({ panes: { p1: plain } });
  await press(PANE);
  expect(open).not.toHaveBeenCalled();
  expect(notices()).toEqual([t("dictation.password"), t("dictation.noPrompt")]);
});

it("a_password_question_while_listening_closes_it_and_types_nothing", async () => {
  await press(PANE);
  act(() => useWorkspace.setState({ panes: { p1: { ...plain, secureInput: true } } }));
  await settle();
  expect(close).toHaveBeenCalledWith(expect.any(String), false);
  expect(now()).toBeNull();
  expect(typed).not.toHaveBeenCalled();
});

it("a_program_that_started_before_the_last_words_came_is_typed_nothing", async () => {
  await press(PANE);
  await press(PANE);
  atPrompt = false;
  ended("yes");
  expect(typed).not.toHaveBeenCalled();
  expect(notices()).toEqual([t("dictation.noPrompt")]);
});

it("escape_closes_it_throws_the_words_away_and_reaches_nothing_else", async () => {
  const escape = new KeyboardEvent("keydown", { key: "Escape" });
  expect(dictationKey(escape)).toBe(false);
  await press(COMPOSER);
  const { session } = now()!;
  let release = () => {};
  close.mockReturnValue(new Promise<void>((done) => (release = done)));
  expect(dictationKey(new KeyboardEvent("keydown", { key: "a" }))).toBe(false);
  act(() => void expect(dictationKey(escape)).toBe(true));
  expect(close).toHaveBeenCalledWith(session, false);
  // Still marked: the host has not said it is closed.
  expect(now()).not.toBeNull();
  // The end the host was already sending.
  act(() => host({ session, kind: "ended", why: { kind: "limit" }, text: "list the files" }));
  expect(draft()).toBe("");
  release();
  await settle();
  expect(now()).toBeNull();
});

it.each([
  ["another pane", () => useWorkspace.setState({ tabs: [{ id: "t1", activePaneId: "p2" } as Tab] }), PANE],
  ["another surface", () => useWorkspace.setState({ surface: "board" }), PANE],
  ["another agent", () => useWorkspace.setState({ activeThreadId: "th1" }), COMPOSER],
])("going_to_%s_closes_it_and_the_words_stay_with_their_target", async (_where, go, target) => {
  await press(target);
  act(go);
  await settle();
  expect(close).toHaveBeenCalledWith(expect.any(String), true);
  ended("list the files");
  if (target.kind === "pane") expect(typed.mock.calls.map((call) => call[0])).toEqual(["p1"]);
  else expect(draft()).toBe("list the files");
});

it("a_press_taken_back_while_macos_asks_closes_what_the_answer_opened", async () => {
  let allow = (_: string) => {};
  open.mockReturnValue(new Promise((done) => (allow = done)));
  await press(COMPOSER);
  expect(now()?.phase).toBe("asking");
  const { session } = now()!;
  await press(COMPOSER);
  expect(now()).toBeNull();
  close.mockClear();
  allow("en-US");
  await settle();
  expect(close).toHaveBeenCalledWith(session, false);
  expect(now()).toBeNull();
});

it("a_refusal_is_said_in_the_hosts_words", async () => {
  open.mockRejectedValue({ code: "dictation", message: "macOS does not let Tervin use the microphone." });
  await press(COMPOSER);
  expect(now()).toBeNull();
  expect(notices()).toEqual(["macOS does not let Tervin use the microphone."]);
});

it("words_of_another_session_are_not_put_anywhere", async () => {
  await press(COMPOSER);
  act(() => host({ session: "an older one", kind: "ended", why: { kind: "done" }, text: "old" }));
  expect(draft()).toBe("");
  expect(now()).not.toBeNull();
});

it("the_mark_says_the_microphone_is_on_with_a_glyph_and_a_word_until_the_host_closed_it", async () => {
  render(<DictationMark />);
  expect(screen.queryByTestId("dictation-mark")).toBeNull();
  await press(PANE);
  const mark = () => screen.getByTestId("dictation-mark");
  expect(mark().textContent).toContain(t("dictation.mark.on"));
  expect(mark().textContent).toContain("zsh · en-US");
  expect(mark().querySelector("svg")).not.toBeNull();
  say({ kind: "heard", text: "list the" });
  expect(mark().textContent).toContain("list the");
  // What is heard is not read aloud, or the microphone would hear it.
  expect(screen.getByRole("status").textContent).toBe(t("dictation.mark.on"));
  fireEvent.click(screen.getByText(t("dictation.mark.stop")));
  expect(mark().dataset.phase).toBe("on");
  say({ kind: "closed" });
  expect(mark().textContent).toContain(t("dictation.mark.closing"));
  ended("list the files");
  expect(screen.queryByTestId("dictation-mark")).toBeNull();
});

it("the_chord_dictates_where_the_keyboard_is", () => {
  document.body.innerHTML = '<div data-testid="composer"><textarea></textarea></div><input>';
  expect(dictationTarget(document.querySelector("textarea"), "p1")).toEqual(COMPOSER);
  expect(dictationTarget(document.querySelector("input"), "p1")).toEqual(PANE);
  expect(dictationTarget(null, null)).toBeNull();
  document.body.innerHTML = "";
});
