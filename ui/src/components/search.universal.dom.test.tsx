/**
 * @vitest-environment jsdom
 *
 * Universal search: the overlay, the chord that opens it, and the keyboard guard.
 *
 * The load-bearing claim is the first one, and it is a correctness claim rather than a
 * polish one. `overlayOpen` is the single guard that takes the keyboard off the pane, and
 * the mechanism it drives is `TerminalPane`'s focus effect: a pane that keeps focus under
 * this box calls `term.focus()` back over the query field, and what gets typed into a
 * search box goes to a shell instead. So the test presses the real chord in a real pane,
 * reads which element actually holds the keyboard afterwards, and presses Return there.
 *
 * The rest are about honesty in the results, which is most of what this overlay is:
 *
 * - **A group says what kind it is and how many it found.** The host answers source by
 *   source and never ranks across them, so the sections are the shape of the answer
 *   rather than a decoration on it — and a row has to sit under the heading naming its
 *   own kind, which is asserted by reading rows out of each group's own container.
 * - **A row types its command and sends no Return.** `CLAUDE.md`, asserted on the
 *   bytes: what `writeToPane` sent is the command with no newline after it.
 * - **A source that could not be asked prints its reason.** `sessions` is always
 *   unavailable and `commits` is unavailable outside a repository, and both must read as
 *   "not searched" with the host's sentence rather than as zero matches — the difference
 *   between "there is none" and "nobody looked" is the whole reason `SourceReport` exists.
 * - **Every group has a written empty state.** Spec 17.4: an empty list that says nothing
 *   is the dead end `docs/DESIGN.md` rejects.
 *
 * Everything is real except the Tauri boundary: the real overlay inside the real `App`,
 * a real pane with a real xterm behind it, the real store and the real keymap, with
 * `api.searchAll` answering the shapes the host's own tests build and `api.ptyWrite`
 * spied so the bytes a row sent can be read back exactly.
 */

import { storedPage } from "../storedpage.harness";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  type RenderResult,
} from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  noTextMatches,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import * as api from "../lib/api";
import { overlayOpen, useWorkspace } from "../lib/store";
import { paneObservability } from "./TerminalPane";

/** A Block as the host returns one, with only the fields a row reads made interesting. */
function block(id: string, command: string, extra: Partial<api.BlockSummary> = {}) {
  return {
    id,
    pane_id: "pane_1",
    thread_id: null,
    command,
    cwd: "/work/tervin",
    host: "local",
    project: "tervin",
    started_at: "2026-08-12T09:00:00+02:00",
    duration_ms: 1200,
    exit_code: 0,
    status: "succeeded" as api.BlockStatus,
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 400,
    output_truncated: false,
    git_branch: "v1",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
    ...extra,
  };
}

/** One prompt hit, which is the only row that opens a surface rather than filling a pane. */
const PROMPT: api.PromptHit = {
  event_id: "ev_1",
  thread_id: "th_1",
  kind: "user.prompted",
  text: "Why does the retry loop give up after four attempts?",
  ts: "2026-08-11T14:00:00+02:00",
  runtime_id: "claude-code",
  project: "tervin",
};

const FILE: api.Completion = {
  path: "crates/agent-runtime/src/retry.rs",
  is_dir: false,
  score: 120,
  positions: [],
};

const COMMIT: api.Commit = {
  sha: "9f2c1ab34d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a",
  short_sha: "9f2c1ab",
  subject: "Rewrite the retry loop",
  author_name: "Dana Okafor",
  author_email: "dana@example.com",
  date: "2026-08-11T16:20:00+02:00",
  external: true,
};

/**
 * The sentence the host sends for the one source that can never answer.
 *
 * Copied from `commands.rs` on purpose rather than shortened: what this file asserts is
 * that the sentence reaches the screen intact, so a paraphrase here would be asserting
 * about a string this product does not send.
 */
const NO_SESSIONS =
  "Tervin keeps no session records, so there is nothing here to search. A Block " +
  "carries the id of the session it ran in and nothing stores what that session was.";

/** What the commits source says when the open directory is not a repository. */
const NO_REPOSITORY =
  "/work/notes is not a git repository, so there are no commits to search.";

/** A source that answered, in the shape `SearchResults::answered` builds. */
function answered(
  source: api.SearchSource,
  matches: number,
  partial: string | null = null,
): api.SourceReport {
  return { source, matches, unavailable: null, partial };
}

/** A source that could not be asked, carrying the sentence saying why. */
function unavailable(source: api.SearchSource, why: string): api.SourceReport {
  return { source, matches: 0, unavailable: why, partial: null };
}

/**
 * One hit of every kind, with the reports that account for them.
 *
 * `hits` is source by source in the order of `sources`, which is what the host promises
 * and what the grouping reads.
 */
function results(): api.SearchResults {
  return {
    hits: [
      { kind: "block", block: block("b1", "npm run build") },
      { kind: "block", block: block("b2", "cargo test -p agent-runtime", { status: "failed" }) },
      { kind: "prompt", prompt: PROMPT },
      { kind: "file", file: FILE },
      { kind: "commit", commit: COMMIT },
    ],
    sources: [
      answered("blocks", 2),
      answered("prompts", 1),
      answered("files", 1),
      answered("commits", 1),
      unavailable("sessions", NO_SESSIONS),
    ],
  };
}

/** Every source read in full and nothing matching, which is the ordinary empty answer. */
function nothingMatched(): api.SearchResults {
  return {
    hits: [],
    sources: [
      answered("blocks", 0),
      answered("prompts", 0),
      answered("files", 0),
      answered("commits", 0),
      unavailable("sessions", NO_SESSIONS),
    ],
  };
}

/** Open the overlay the way the chord does, from inside a pane. */
function openSearch(view: RenderResult): void {
  const input = view.container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to open it from");
  pressKey(input, "f", { meta: true, shift: true });
}

/** Type a query and wait for the answer it produced to be on screen. */
async function search(view: RenderResult, query: string): Promise<void> {
  fireEvent.change(view.getByTestId("universal-search-input"), { target: { value: query } });
  await waitFor(() => {
    if (view.queryAllByTestId(/^universal-search-group-/).length === 0) {
      throw new Error("no group is drawn yet, so the host has not answered");
    }
  });
}

/** The rows drawn under one group's heading, read out of that group's own container. */
function rowsUnder(view: RenderResult, source: api.SearchSource): string[] {
  const group = view.getByTestId(`universal-search-group-${source}`);
  return [...group.querySelectorAll("[data-testid='universal-search-result']")].map(
    (row) => row.querySelector("span")?.textContent ?? "",
  );
}

/** What `writeToPane` sent, decoded back from the bytes it wrote. */
function written(): string[] {
  return vi
    .mocked(api.ptyWrite)
    .mock.calls.map((call) => new TextDecoder().decode(call[1] as Uint8Array));
}

/**
 * Mount the workspace and wait until its pane can actually send.
 *
 * Not "the spawn was called": until the backend id lands, `writeToPane` drops everything,
 * and an assertion about what a row sent would pass against a pane that could not have
 * sent it.
 */
async function openWorkspace(): Promise<RenderResult> {
  const view = await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to fill");
  await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
  return view;
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses; width is not this file's question.
  setWindowWidth(1400);
  // jsdom implements neither, and the Agents surface a prompt row opens scrolls its
  // transcript on mount. Stubbed rather than guarded in the component: both exist in
  // every real browser and in the WebView Tervin ships.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "textSearch").mockImplementation(noTextMatches);
  vi.spyOn(api, "searchAll").mockResolvedValue(results());
  vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([]));
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend_pane",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockReturnValue(undefined);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
});

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("universal search", () => {
  it("the_overlay_takes_the_keyboard_from_the_pane", async () => {
    const view = await openWorkspace();
    expect(overlayOpen(useWorkspace.getState())).toBe(false);

    openSearch(view);

    // The chord is dispatched by the window handler, so it never reaches the pane, and
    // the box is in the single guard — which is what stops `TerminalPane` from focusing
    // its terminal back over the query field the next time that effect runs.
    expect(useWorkspace.getState().universalSearchOpen).toBe(true);
    expect(overlayOpen(useWorkspace.getState())).toBe(true);

    const box = view.getByTestId("universal-search-input");
    const pane = view.container.querySelector(".terminal-surface .xterm-helper-textarea")!;
    // Base UI hands focus to the field on the next frame rather than in the open tick.
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(pane).not.toBe(document.activeElement);

    // Return where the keyboard actually is. Nothing crossed to the pty: no command was
    // submitted, and no bare Return either.
    vi.mocked(api.ptyWrite).mockClear();
    pressKey(document.activeElement!, "Enter");
    expect(written()).toEqual([]);

    // And a key aimed straight at the pane is answered by the overlay instead of by the
    // program in it. This is the assertion the guard is actually load-bearing for: with
    // the box outside `overlayOpen`, `keyContextFor` resolves this keystroke in the
    // `terminal` scope, where Escape is deliberately unbound — so it reaches the shell,
    // and the box stays on screen with no keyboard way out of it.
    expect(pressKey(pane, "Escape").reachedTarget).toBe(false);
    expect(useWorkspace.getState().universalSearchOpen).toBe(false);
    expect(overlayOpen(useWorkspace.getState())).toBe(false);
  });

  it("results_are_grouped_and_labelled_by_kind_with_a_count_each", async () => {
    const view = await openWorkspace();
    openSearch(view);
    await search(view, "retry");

    // Every source the host reported has a section, and the order is the interface's own
    // — `GROUP_ORDER` in `UniversalSearch.tsx`, which is the redesign's reading order:
    // what ran, what was asked, the two stores about the repository, the panes on screen,
    // then the group that is permanently unavailable. Scrollback is the one that is not
    // the host's at all: it is searched in this process, because a pane's buffer never
    // leaves its xterm instance.
    expect(
      view.queryAllByTestId(/^universal-search-group-/).map((g) => g.dataset.testid),
    ).toEqual([
      "universal-search-group-blocks",
      "universal-search-group-prompts",
      "universal-search-group-files",
      "universal-search-group-text",
      "universal-search-group-commits",
      "universal-search-group-scrollback",
      "universal-search-group-sessions",
    ]);

    // Each heading names the kind under it, and each count comes from that source's own
    // report rather than from the rows — so a section that drew nothing still says how
    // many the host found.
    for (const [source, heading, count] of [
      ["blocks", "Blocks", "2 matches"],
      ["prompts", "Prompts", "1 match"],
      ["files", "Files", "1 match"],
      ["commits", "Commits", "1 match"],
      ["sessions", "Sessions", "not searched"],
    ] as const) {
      const group = view.getByTestId(`universal-search-group-${source}`);
      expect(group.querySelector("[data-slot=search-group-heading]")?.textContent).toBe(heading);
      expect(view.getByTestId(`universal-search-count-${source}`).textContent).toBe(count);
    }

    // A row sits under the heading naming its own kind. Read out of each group's own
    // container, so a label found anywhere on screen cannot stand in for one found here.
    expect(rowsUnder(view, "blocks")).toEqual([
      "npm run build",
      "cargo test -p agent-runtime",
    ]);
    expect(rowsUnder(view, "prompts")).toEqual([PROMPT.text]);
    expect(rowsUnder(view, "files")).toEqual([FILE.path]);
    expect(rowsUnder(view, "commits")).toEqual([COMMIT.subject]);
    expect(rowsUnder(view, "sessions")).toEqual([]);
  });

  it("the_group_order_is_the_interfaces_rather_than_the_order_the_answer_arrived_in", async () => {
    // The same answer with its reports reversed. The host is entitled to report its
    // sources in whatever order it finished them in — `search_all` runs them
    // concurrently — and before `GROUP_ORDER` that order was the reading order, so two
    // identical queries could draw the box two different ways round.
    //
    // This is the assertion the fixed order is worth having: with cross-ranking refused,
    // position is the only thing left to scan by, and a group that moves cannot be
    // scanned by position.
    const backwards = results();
    vi.mocked(api.searchAll).mockResolvedValue({
      hits: backwards.hits,
      sources: [...backwards.sources].reverse(),
    });

    const view = await openWorkspace();
    openSearch(view);
    await search(view, "retry");

    expect(
      view.queryAllByTestId(/^universal-search-group-/).map((g) => g.dataset.testid),
    ).toEqual([
      "universal-search-group-blocks",
      "universal-search-group-prompts",
      "universal-search-group-files",
      "universal-search-group-text",
      "universal-search-group-commits",
      "universal-search-group-scrollback",
      "universal-search-group-sessions",
    ]);

    // And each group still holds its own rows, which is the half that would catch an
    // ordering applied to the sections and not to the rows the arrow keys walk.
    expect(rowsUnder(view, "prompts")).toEqual([PROMPT.text]);
    expect(rowsUnder(view, "files")).toEqual([FILE.path]);
  });

  it("a_block_row_types_its_command_and_sends_no_return", async () => {
    const view = await openWorkspace();
    openSearch(view);
    await search(view, "retry");
    vi.mocked(api.ptyWrite).mockClear();

    // The second Block, taken with the keyboard: one Down off the first row, then Return.
    const box = view.getByTestId("universal-search-input");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });

    // The command, and nothing after it. A trailing newline would be a Return Tervin
    // sent, which is what `CLAUDE.md`'s picker rule is about.
    expect(written()).toEqual(["cargo test -p agent-runtime"]);
    expect(written()[0]).not.toContain("\n");
    expect(written()[0]).not.toContain("\r");

    // Filled where it can be read before Return is pressed, and the box is gone.
    expect(useWorkspace.getState().surface).toBe("terminal");
    expect(useWorkspace.getState().universalSearchOpen).toBe(false);
  });

  it("a_prompt_row_opens_the_thread_it_belongs_to_and_writes_nothing", async () => {
    const view = await openWorkspace();
    openSearch(view);
    await search(view, "retry");
    vi.mocked(api.ptyWrite).mockClear();

    // The prompt row is the one row here that opens a surface instead of filling a pane:
    // a prompt is not a command line, and there is nothing about it to put on a prompt.
    const group = view.getByTestId("universal-search-group-prompts");
    const row = group.querySelector("[data-testid='universal-search-result']");
    await act(async () => {
      fireEvent.click(row!);
    });

    await waitFor(() => expect(useWorkspace.getState().surface).toBe("agents"));
    expect(api.threadEvents).toHaveBeenCalledWith(PROMPT.thread_id, 5000, expect.any(Array));
    expect(useWorkspace.getState().activeThreadId).toBe(PROMPT.thread_id);
    expect(written()).toEqual([]);
  });

  it("a_source_that_cannot_answer_prints_its_reason_instead_of_reading_as_zero", async () => {
    // A workspace opened outside a repository: the commits source cannot be asked at all,
    // and sessions never can be. Both must say so rather than reporting an absence in a
    // store nothing read.
    vi.mocked(api.searchAll).mockResolvedValue({
      hits: [{ kind: "block", block: block("b1", "npm run build") }],
      sources: [
        answered("blocks", 1),
        answered("prompts", 0),
        answered("files", 0),
        unavailable("commits", NO_REPOSITORY),
        unavailable("sessions", NO_SESSIONS),
      ],
    });

    const view = await openWorkspace();
    openSearch(view);
    await search(view, "retry");

    for (const [source, sentence] of [
      ["commits", NO_REPOSITORY],
      ["sessions", NO_SESSIONS],
    ] as const) {
      // The host's own sentence, intact and word for word — `toContain` rather than
      // `toBe` because one of the two carries a clause after it, and the claim here is
      // that the host's reason survives whole, not that nothing may be added to it.
      expect(view.getByTestId(`universal-search-unavailable-${source}`).textContent).toContain(
        sentence,
      );
      // And not a section that read as a search which found nothing: no count of zero,
      // and none of the "nothing matches" prose the fully-read sources get.
      expect(view.getByTestId(`universal-search-count-${source}`).textContent).toBe(
        "not searched",
      );
      expect(view.queryByTestId(`universal-search-empty-${source}`)).toBeNull();
    }

    // The sources that *were* read still say zero, which is the fact this is told apart
    // from: a store that was searched and held nothing.
    expect(view.getByTestId("universal-search-count-prompts").textContent).toBe("0 matches");
    expect(view.getByTestId("universal-search-empty-prompts")).not.toBeNull();

    // And the third fact, which is the one the host cannot state: commits are missing
    // because of where this window is pointed, and sessions are missing because there is
    // no store to point at. Drawn the same way, the second reads as the first — as
    // something the reader could put right by opening the right folder.
    const NO_TABLE = "There is no table behind these";
    expect(
      view.getByTestId("universal-search-unavailable-sessions").textContent,
      "the permanently unavailable source does not say that it is permanent",
    ).toContain(NO_TABLE);
    expect(
      view.getByTestId("universal-search-unavailable-commits").textContent,
      "a source unavailable because of where the window is pointed claims to be permanent",
    ).not.toContain(NO_TABLE);
  });

  it("every_group_has_a_written_empty_state", async () => {
    vi.mocked(api.searchAll).mockResolvedValue(nothingMatched());

    const view = await openWorkspace();
    openSearch(view);
    await search(view, "zzz");

    // No group is a silent dead end: each one either says what it searched and what would
    // put something in it, or says why it could not be asked.
    for (const group of view.queryAllByTestId(/^universal-search-group-/)) {
      const prose = group.querySelector("[data-slot=empty]")?.textContent ?? "";
      expect(prose.length, `${group.dataset.testid} draws no sentence at all`)
        .toBeGreaterThan(40);
    }

    // The four that were read name the query and say what would produce a match, rather
    // than reporting the absence and stopping.
    expect(view.getByTestId("universal-search-empty-blocks").textContent).toContain(
      "shell integration",
    );
    expect(view.getByTestId("universal-search-empty-prompts").textContent).toContain(
      "reasoning is deliberately left out",
    );
    expect(view.getByTestId("universal-search-empty-files").textContent).toContain(
      ".gitignore",
    );
    expect(view.getByTestId("universal-search-empty-commits").textContent).toContain(
      "the start of a sha",
    );
    for (const source of ["blocks", "prompts", "files", "commits"] as const) {
      expect(view.getByTestId(`universal-search-empty-${source}`).textContent).toContain(
        "“zzz”",
      );
    }
  });

  it("a_bounded_source_says_what_its_count_does_not_rule_out", async () => {
    // `partial` is the narrower fact and it is drawn whether or not anything matched: a
    // commit log read only to its bound has the same gap behind a count of one as behind
    // a count of none.
    const bounded = "Only the 500 most recent commits were searched, not the whole history.";
    vi.mocked(api.searchAll).mockResolvedValue({
      hits: [{ kind: "commit", commit: COMMIT }],
      sources: [
        answered("blocks", 0),
        answered("prompts", 0),
        answered("files", 0),
        answered("commits", 1, bounded),
        unavailable("sessions", NO_SESSIONS),
      ],
    });

    const view = await openWorkspace();
    openSearch(view);
    await search(view, "retry");

    expect(view.getByTestId("universal-search-partial-commits").textContent).toBe(bounded);
    // Beside a section that did find something, not instead of it.
    expect(rowsUnder(view, "commits")).toEqual([COMMIT.subject]);
    expect(view.queryByTestId("universal-search-partial-blocks")).toBeNull();
  });

  it("arrowing_onto_a_row_below_the_fold_scrolls_it_into_view", async () => {
    // 17.4 asks for keyboard navigation, and a selection that moves without the list
    // following it is not that. Five sources at twenty apiece plus five scrollback rows
    // per pane render inside a 72vh scrolling box, so the selection leaves the visible
    // area long before it reaches the end — and Return then fills the pane with a command
    // nobody read, which is exactly what "fills and does not run" is protecting.
    //
    // jsdom does no layout, so what is asserted is the call and the element it was made
    // on rather than a pixel. `CompletionMenu` is the precedent and does the same thing
    // for the same reason.
    const many = Array.from({ length: 20 }, (_, i) => block(`b${i}`, `cargo test case-${i}`));
    vi.mocked(api.searchAll).mockResolvedValue({
      hits: many.map((b) => ({ kind: "block" as const, block: b })),
      sources: [
        answered("blocks", many.length),
        answered("prompts", 0),
        answered("files", 0),
        answered("commits", 0),
        unavailable("sessions", NO_SESSIONS),
      ],
    });

    const view = await openWorkspace();
    openSearch(view);
    await search(view, "cargo");
    const rows = view.getAllByTestId("universal-search-result");
    expect(rows).toHaveLength(many.length);

    // Recorded rather than stubbed, and only for this test: the `beforeAll` stub is what
    // keeps every other test in this file from tripping over jsdom's missing method.
    const scrolled: Element[] = [];
    const stub = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      const box = view.getByTestId("universal-search-input");
      for (let i = 0; i < 12; i++) fireEvent.keyDown(box, { key: "ArrowDown" });

      // The row the selection landed on, and the one Return would activate.
      const selected = view.getAllByTestId("universal-search-result")[12]!;
      expect(selected.textContent).toContain("case-12");
      expect(scrolled[scrolled.length - 1]).toBe(selected);

      // And back up, so the claim is about following the selection rather than about
      // scrolling downwards once.
      for (let i = 0; i < 9; i++) fireEvent.keyDown(box, { key: "ArrowUp" });
      const backUp = view.getAllByTestId("universal-search-result")[3]!;
      expect(backUp.textContent).toContain("case-3");
      expect(scrolled[scrolled.length - 1]).toBe(backUp);
    } finally {
      Element.prototype.scrollIntoView = stub;
    }
  });

  it("one_query_is_sent_per_pause_rather_than_one_per_keystroke", async () => {
    const view = await openWorkspace();
    openSearch(view);

    // Five characters, each a real change event. Four sources in one pass — two FTS5
    // queries, a rank over the whole file index and a `git log` — is not work to do per
    // character, which is why the box waits.
    const box = view.getByTestId("universal-search-input");
    for (const query of ["r", "re", "ret", "retr", "retry"]) {
      fireEvent.change(box, { target: { value: query } });
    }
    await search(view, "retry");

    expect(api.searchAll).toHaveBeenCalledTimes(1);
    // The filters travel with every query, and an untouched control sends nothing set —
    // which is what the host reads as "ask every source". What each one does when it *is*
    // set is `search.filters.dom.test.tsx`.
    expect(api.searchAll).toHaveBeenCalledWith("retry", 20, {
      project: null,
      branch: null,
      host: null,
      agent: null,
      since: null,
      until: null,
      statuses: [],
      tags: [],
      errors_only: false,
      kinds: [],
    });
  });
});
