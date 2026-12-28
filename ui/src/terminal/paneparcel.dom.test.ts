/**
 * @vitest-environment jsdom
 *
 * A pane drawn again in another window (#980): two real `Terminal`s, one that read a program's
 * bytes and one that was given what the first had drawn. After that both read the same bytes, and
 * a mode, a row or a card that did not travel shows as a difference between them.
 */

import { SerializeAddon } from "@xterm/addon-serialize";
import { Terminal } from "@xterm/xterm";
import { beforeAll, describe, expect, it } from "vitest";
import { installBrowserGaps } from "../app.harness";
import type { BlockSummary } from "../lib/api";
import { attachGraphemes, type GraphemeMode } from "../lib/graphemes";
import { attachKittyKeyboard } from "../lib/kittykeyboard";
import { command, numbered, OSC, prompt, session } from "./fixtures/osc133";
import { attachHistory, historyCards, listenForMarks } from "./history";
import { packPane, unpackPane, type DrawnPane } from "./paneparcel";

beforeAll(installBrowserGaps);

const write = (term: Terminal, data: string) => new Promise<void>((resolve) => term.write(data, resolve));

let made = 0;

function drawn(cols = 80, rows = 10, scrollback = 1000) {
  const term = new Terminal({ cols, rows, scrollback, allowProposedApi: true });
  const id = `parcel-${made++}`;
  const serialize = new SerializeAddon();
  term.loadAddon(serialize);
  const kitty = attachKittyKeyboard(term).flags;
  const graphemes = attachGraphemes(term);
  const history = attachHistory(id, term, () => term.clear());
  listenForMarks(term, history);
  const pane: DrawnPane & { id: string; term: Terminal; graphemes: GraphemeMode } = {
    id,
    term,
    serialize,
    kitty,
    graphemes,
    history,
    marks: [],
    prompt: null,
    blockOpenedOnPrompt: null,
    startPairing: { marked: 0, evented: 0 },
    ends: { marked: 0, ordinalOf: new Map() },
    markedCommandOpen: false,
    noBlocksReason: null,
    unplacedBlocksReason: null,
  };
  return pane;
}

it("takes_the_aliases_its_shell_will_not_say_again_with_it", async () => {
  const from = { ...drawn(), aliases: new Map([["ll", "ls -l"]]) };
  expect(((await moved(from)) as { aliases?: Map<string, string> }).aliases?.get("ll")).toBe("ls -l");
});

/** Through JSON, as it crosses, into a terminal of another size. */
async function moved(from: ReturnType<typeof drawn>, scrollback = 1000) {
  const { state, screen } = packPane(from);
  const to = drawn(120, 40, scrollback);
  await unpackPane(to, JSON.parse(JSON.stringify(state)), screen);
  return to;
}

const rows = (term: Terminal) =>
  Array.from({ length: term.buffer.active.length }, (_, y) => term.buffer.active.getLine(y)!.translateToString(true));

const at = (term: Terminal) => {
  const { cursorX, cursorY, baseY, type } = term.buffer.active;
  return { cursorX, cursorY, baseY, type };
};

function expectAlike(one: Terminal, two: Terminal) {
  expect(rows(two)).toEqual(rows(one));
  expect(at(two)).toEqual(at(one));
}

const record = (id: string, cmd: string, over: Partial<BlockSummary> = {}): BlockSummary =>
  ({
    id,
    pane_id: "p",
    thread_id: null,
    command: cmd,
    cwd: "/",
    host: "local",
    project: null,
    started_at: "2026-12-27T10:00:00Z",
    duration_ms: null,
    exit_code: null,
    status: "running",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: null,
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
    ...over,
  }) as BlockSummary;

describe("a pane drawn again in another window", () => {
  it("has_every_row_of_the_scrollback_and_goes_on_from_the_same_place", async () => {
    const one = drawn();
    await write(one.term, `${numbered(60).join("\r\n")}\r\n${"wide ".repeat(30)}\r\nhalf a li`);
    const two = await moved(one);
    expectAlike(one.term, two.term);
    for (const pane of [one, two]) await write(pane.term, "ne\r\nand one more\r\n");
    expectAlike(one.term, two.term);
    expect(rows(two.term)).toContain("half a line");
  });

  it("keeps_a_full_screen_program_on_its_own_screen_and_the_shell_under_it", async () => {
    const one = drawn();
    await write(one.term, `${numbered(20).join("\r\n")}\r\n% vim\r\n\x1b[?1049h\x1b[2J\x1b[3;5Hin vim\x1b[8;1H-- INSERT --`);
    const two = await moved(one);
    expect(two.term.buffer.active.type).toBe("alternate");
    expectAlike(one.term, two.term);
    for (const pane of [one, two]) await write(pane.term, "\x1b[?1049l% ");
    expect(two.term.buffer.active.type).toBe("normal");
    expectAlike(one.term, two.term);
  });

  it("every_mode_a_program_set_is_set_in_the_window_it_arrives_in", async () => {
    const one = drawn();
    await write(
      one.term,
      "\x1b[?1049h\x1b[?1h\x1b[?2004h\x1b[?1004h\x1b[?1002h\x1b[?1006h\x1b[?25l\x1b[5 q\x1b[>5u\x1b[3;8r\x1b[5;1Hhere",
    );
    const two = await moved(one);
    expect(two.term.modes).toEqual(one.term.modes);
    const core = (term: Terminal) =>
      (term as unknown as { _core: { coreMouseService: { activeEncoding: string }; coreService: { isCursorHidden: boolean; decPrivateModes: object } } })._core;
    expect(core(two.term).coreMouseService.activeEncoding).toBe("SGR");
    expect(core(two.term).coreService.isCursorHidden).toBe(true);
    expect(core(two.term).coreService.decPrivateModes).toEqual(core(one.term).coreService.decPrivateModes);
    expect(two.kitty.replay("alternate")).toBe(one.kitty.replay("alternate"));
    expect(one.kitty.replay("alternate")).toContain("5u");
    // The scroll region is only visible in what scrolls: six lines inside rows 3 to 8.
    for (const pane of [one, two]) await write(pane.term, `\r\n${numbered(6).join("\r\n")}`);
    expectAlike(one.term, two.term);
  });

  it("a_pane_goes_on_measuring_as_it_did_and_a_reset_there_goes_where_it_would_have_here", async () => {
    const line = "👩‍💻|2️⃣|🇳🇱|";
    // How the session opened, then what a program asked for.
    for (const before of ["", "\x1b[?2027h", "\x1b[?2027h\x1b[?2027l"]) {
      const one = drawn();
      one.graphemes.begin(before !== "");
      await write(one.term, before + line);
      const two = await moved(one);
      expectAlike(one.term, two.term);
      for (const after of [line, `\x1bc${line}`]) {
        for (const pane of [one, two]) await write(pane.term, after);
        expectAlike(one.term, two.term);
      }
    }
  });

  it("a_character_whose_second_half_comes_after_the_move_is_still_one", async () => {
    for (const [half, rest] of [["👩\u200d", "💻|"], ["❤", "\ufe0f|"], ["e", "\u0301|"]] as const) {
      const one = drawn();
      await write(one.term, `\x1b[?2027h${half}`);
      const two = await moved(one);
      for (const pane of [one, two]) await write(pane.term, rest);
      expectAlike(one.term, two.term);
    }
  });

  it("a_line_filled_to_its_last_column_goes_on_below_and_loses_no_character", async () => {
    for (const region of ["", "\x1b[2;3r\x1b[2;1H", "\x1b[?1049h\x1b[2;3r\x1b[2;1H"]) {
      const one = drawn(8, 4);
      await write(one.term, `${region}12345678`);
      const two = await moved(one);
      for (const pane of [one, two]) await write(pane.term, "X");
      expectAlike(one.term, two.term);
      expect(rows(two.term).join("|")).toContain("12345678|X");
    }
  });

  it("draws_nothing_of_a_frame_the_program_has_not_finished", async () => {
    const one = drawn();
    await write(one.term, "\x1b[?2026hhalf a frame");
    const two = await moved(one);
    expect(two.term.modes.synchronizedOutputMode).toBe(true);
    await write(two.term, "\x1b[?2026l");
    expect(two.term.modes.synchronizedOutputMode).toBe(false);
  });

  it("brings_the_finished_commands_with_their_records_and_bookmarks", async () => {
    const one = drawn();
    await write(one.term, session([{ cmd: "seq 3", out: numbered(3) }, { cmd: "false", out: [], exit: 1 }]));
    one.history.bind(1, record("b1", "seq 3"));
    one.history.finish(record("b1", "seq 3", { status: "succeeded", exit_code: 0, bookmarked: true }));
    const before = JSON.parse(JSON.stringify(historyCards(one.id)));
    expect(before.length).toBeGreaterThan(0);
    const two = await moved(one);
    expect(JSON.parse(JSON.stringify(historyCards(two.id)))).toEqual(before);
    expect(historyCards(two.id).find((card) => card.block?.id === "b1")?.block?.bookmarked).toBe(true);
  });

  it("the_command_still_running_becomes_one_card_when_it_ends", async () => {
    const one = drawn();
    await write(one.term, `${prompt()}${command("make", ["compiling a"], null)}`);
    one.history.commandStart(1);
    one.history.bind(1, record("b1", "make"));
    const two = await moved(one);
    expect(two.history.running()).toBe(one.history.running());
    for (const pane of [one, two]) await write(pane.term, `compiling b\r\n${OSC("D;0")}${prompt()}`);
    const lines = (id: string) => historyCards(id).map((card) => card.lines.map((row) => row.map((run) => run.text).join("")));
    expect(lines(two.id)).toEqual(lines(one.id));
    expect(lines(two.id).flat()).toEqual(expect.arrayContaining(["compiling a", "compiling b"]));
    expectAlike(one.term, two.term);
  });

  it("keeps_the_prompt_and_the_command_marks_on_the_lines_they_were_on", async () => {
    const one = drawn();
    await write(one.term, `${numbered(30).join("\r\n")}\r\n% ls`);
    const line = one.term.buffer.active.baseY + one.term.buffer.active.cursorY;
    one.prompt = { marker: one.term.registerMarker(0)!, col: 2 };
    one.marks.push({ marker: one.term.registerMarker(-5)!, command: "seq 30" });
    one.startPairing = { marked: 4, evented: 3 };
    one.ends.marked = 2;
    const two = await moved(one);
    expect(two.prompt?.marker.line).toBe(line);
    expect(two.prompt?.col).toBe(2);
    expect(two.marks.map((m) => [m.marker.line, m.command])).toEqual([[line - 5, "seq 30"]]);
    // Level: the event for the fourth start is one this window never hears.
    expect(two.startPairing).toEqual({ marked: 4, evented: 4 });
    expect(two.ends.marked).toBe(2);
  });

  it("drops_a_mark_whose_line_the_other_window_keeps_no_room_for", async () => {
    const one = drawn();
    await write(one.term, `first\r\n`);
    one.marks.push({ marker: one.term.registerMarker(-1)!, command: "first" });
    await write(one.term, numbered(60).join("\r\n"));
    one.marks.push({ marker: one.term.registerMarker(-1)!, command: "last" });
    const two = await moved(one, 10);
    expect(two.marks.map((m) => m.command)).toEqual(["last"]);
    expect(rows(two.term)[two.marks[0]!.marker.line]).toBe("59");
  });
});
