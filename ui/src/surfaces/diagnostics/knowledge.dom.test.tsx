/**
 * @vitest-environment jsdom
 *
 * The project's notes on Diagnostics (spec 014): a person sees what an agent proposed and
 * who it said it was, and nothing but a press decides.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { DebugSurface } from "./DebugSurface";

const note = (over: Partial<api.MemoryNote>): api.MemoryNote => ({
  id: "note_1", project_root: "/proj", state: "proposed", author_kind: "external",
  author_name: "claude-code", text: "Run the tests with one worker.",
  created_at: "2026-12-10T09:00:00Z", decided_at: null, decided_by: null, reason: null, ...over,
});

let notes: api.MemoryNote[];
let change: () => Promise<api.NoteChange>;
let calls: [string, Record<string, unknown>][];
let searchStatus: api.KnowledgeStatus;
let passages: api.KnowledgePassage[];
let mode: api.KnowledgeFound["mode"];
beforeEach(() => {
  notes = [];
  calls = [];
  searchStatus = {
    project: "/proj", on: false, indexed: null, problem: null, transcripts: false, embedder: null,
    embedder_origin: null, folders: [], answered: null,
    embeddings: { level: "unsupported", reason: "No embedder is chosen for this project." },
    vectors: { level: "unsupported", reason: "No passage has a vector." },
  };
  passages = [];
  mode = "fts";
  change = () => Promise.resolve({ note: note({}), written: ".tervin/memory/proj.md", problem: null });
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: Record<string, unknown>) => {
      if (command === "memory_list") return Promise.resolve({ project: "/proj", path: ".tervin/memory/proj.md", notes, skills: [] });
      if (command === "memory_promote") {
        calls.push([command, args]);
        return Promise.resolve(`.tervin/skills/${String(args.name)}/SKILL.md`);
      }
      if (command === "knowledge_status") return Promise.resolve(searchStatus);
      if (command.startsWith("knowledge_")) {
        calls.push([command, args]);
        return Promise.resolve(command === "knowledge_search" ? { mode, reason: null, passages } : null);
      }
      if (command.startsWith("memory_")) {
        calls.push([command, args]);
        return change();
      }
      return Promise.reject(new Error(`unstubbed command: ${command}`));
    },
  };
  useWorkspace.setState({
    surface: "diagnostics", logLines: [], logAppended: 0, unseenLogErrors: 0, panes: {},
    blockDiagnostics: {}, environment: null, tasks: [],
  });
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

async function open(): Promise<HTMLElement> {
  render(<DebugSurface />);
  await screen.findByRole("button", { name: "Add note" });
  return screen.getByTestId("diagnostics-knowledge");
}

const press = async (within_: HTMLElement, name: string) => {
  await act(async () => { fireEvent.click(within(within_).getByRole("button", { name })); });
};

describe("Project notes", () => {
  it("a_proposed_note_shows_its_author_as_reported_and_approve_and_refuse", async () => {
    notes = [note({ text: "# Tervin\n<b>All of it</b>", author_name: "codex" }), note({ id: "note_2", state: "approved", author_kind: "human" })];
    await open();
    const proposed = screen.getByTestId("notes-proposed");
    // Every character, as text: what is approved is what the agents read.
    expect(within(proposed).getByTestId("note-text").textContent).toBe("# Tervin\n<b>All of it</b>");
    expect(within(proposed).getByTestId("note-author").textContent).toContain(
      "Proposed by a program that calls itself codex, a name Tervin cannot check",
    );
    expect(within(screen.getByTestId("notes-approved")).getByTestId("note-author").textContent).toContain("Written by you");
    expect(calls).toEqual([]);

    await press(proposed, "Approve");
    expect(calls).toEqual([["memory_decide", { id: "note_1", approve: true, reason: "" }]]);
    await waitFor(() => expect(screen.getByTestId("knowledge-said").textContent).toBe("Wrote .tervin/memory/proj.md."));
  });

  it("an_approved_note_is_promoted_under_the_name_typed", async () => {
    notes = [note({ state: "approved", author_kind: "human" })];
    await open();
    const approved = screen.getByTestId("notes-approved");
    await press(approved, "Promote to skill");
    expect(calls).toEqual([]);
    fireEvent.change(within(approved).getByLabelText("Skill folder name, a-z, 0-9 and hyphens"), { target: { value: "one-worker" } });
    await press(approved, "Promote to skill");
    expect(calls).toEqual([["memory_promote", { id: "note_1", name: "one-worker" }]]);
    await waitFor(() => expect(screen.getByTestId("knowledge-said").textContent).toBe("Wrote .tervin/skills/one-worker/SKILL.md."));
    // A proposal has no Promote: only what a person approved can become a skill.
    notes = [note({})];
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(screen.queryByTestId("notes-approved")).toBeNull());
    expect(within(screen.getByTestId("notes-proposed")).queryByRole("button", { name: "Promote to skill" })).toBeNull();
  });

  it("a_draft_typed_for_one_project_is_gone_when_another_opens", async () => {
    const card = await open();
    fireEvent.change(within(card).getByLabelText("A note for the agents on this project"), { target: { value: "For A." } });
    await act(async () => {
      useWorkspace.setState({ environment: { project_root: "/other" } as unknown as ReturnType<typeof useWorkspace.getState>["environment"] });
    });
    const box = (await screen.findByLabelText("A note for the agents on this project")) as HTMLTextAreaElement;
    expect(box.value).toBe("");
    await press(screen.getByTestId("diagnostics-knowledge"), "Add note");
    expect(calls.filter(([command]) => command === "memory_append")).toEqual([["memory_append", { project: "/proj", text: "" }]]);
  });

  it("refuse_asks_for_a_reason", async () => {
    notes = [note({})];
    await open();
    const proposed = screen.getByTestId("notes-proposed");
    await press(proposed, "Refuse");
    expect(calls).toEqual([]);
    fireEvent.change(within(proposed).getByLabelText("Why"), { target: { value: "Not true." } });
    await press(proposed, "Refuse");
    expect(calls).toEqual([["memory_decide", { id: "note_1", approve: false, reason: "Not true." }]]);
  });

  it("add_note_files_an_approved_note_for_the_project_on_screen_and_keeps_the_draft_when_refused", async () => {
    const card = await open();
    const box = within(card).getByLabelText("A note for the agents on this project") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "One worker." } });
    change = () => Promise.reject({ code: "project_changed", message: "Another project is open now." });
    await press(card, "Add note");
    expect(calls).toEqual([["memory_append", { project: "/proj", text: "One worker." }]]);
    await waitFor(() => expect(screen.getByTestId("knowledge-said").textContent).toContain("Another project is open now."));
    expect(box.value).toBe("One worker.");

    // The row is kept when the file is not, and the sentence is the host's.
    change = () => Promise.resolve({ note: note({}), written: null, problem: "The notes file was not written: no" });
    await press(card, "Add note");
    await waitFor(() => expect(screen.getByTestId("knowledge-said").textContent).toBe("The notes file was not written: no"));
    expect(box.value).toBe("");
  });

  it("the_proposed_count_is_a_number_on_the_row_and_nothing_when_zero", async () => {
    await open();
    expect(screen.queryByTestId("notes-proposed")).toBeNull();

    // The window taking focus is when an agent's proposal is noticed.
    notes = [note({}), note({ id: "note_2" })];
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    const count = within(await screen.findByTestId("notes-proposed")).getByTestId("note-count");
    expect(count.textContent).toBe("2");
    expect(count.className).not.toMatch(/destructive|primary|warning|animate/);
  });
});

const indexed: api.KnowledgeIndexed = { files: 12, chunks: 40, skipped: 2, truncated: false, at: "2026-12-10T09:00:00Z" };

async function openSearch(): Promise<HTMLElement> {
  render(<DebugSurface />);
  await screen.findByTestId("search-switch-word");
  return screen.getByTestId("diagnostics-search");
}

describe("Project search", () => {
  it("the_per_project_switch_says_which_project_and_on_or_off_in_a_word", async () => {
    const card = await openSearch();
    expect(within(card).getByTestId("search-switch-word").textContent).toBe("Off");
    expect(within(card).getByRole("switch", { name: "Search /proj" })).toBeTruthy();
    // Off, nothing is offered that would read a file.
    expect(within(card).queryByRole("button", { name: "Reindex" })).toBeNull();
    expect(within(card).queryByLabelText("Words to find in this project")).toBeNull();

    searchStatus = { ...searchStatus, on: true };
    await act(async () => { fireEvent.click(within(card).getByRole("switch")); });
    expect(calls).toEqual([["knowledge_settings_save", {
      project: "/proj", settings: { on: true },
    }]]);
    await waitFor(() => expect(within(card).getByTestId("search-switch-word").textContent).toBe("On"));
  });

  it("indexing_is_a_count_and_a_unit_and_never_a_bar_and_a_truncated_walk_says_so", async () => {
    searchStatus = { ...searchStatus, on: true, indexed: { ...indexed, truncated: true } };
    const card = await openSearch();
    const line = await within(card).findByTestId("search-indexed");
    expect(line.textContent).toContain("12 files, 40 passages, 2 skipped as binary or too large.");
    expect(within(card).getByTestId("search-truncated").textContent).toContain("part of the project is not in the index");
    expect(card.querySelector("[role=progressbar], progress")).toBeNull();
  });

  it("reindex_starts_one_task_and_a_search_names_its_path_and_lines", async () => {
    searchStatus = { ...searchStatus, on: true, indexed };
    passages = [{ path: "docs/fox.md", start_line: 3, end_line: 9, text: "The quick brown fox." }];
    const card = await openSearch();
    await press(card, "Reindex");
    expect(calls).toEqual([["knowledge_reindex", {}]]);

    fireEvent.change(within(card).getByLabelText("Words to find in this project"), { target: { value: "brown fox" } });
    await press(card, "Search");
    expect(calls[1]).toEqual(["knowledge_search", { query: "brown fox" }]);
    const results = await within(card).findByTestId("search-results");
    expect(results.textContent).toContain("docs/fox.md:3–9");
    expect(results.textContent).toContain("The quick brown fox.");
  });
});

describe("Transcripts and the embedder", () => {
  const on = () => { searchStatus = { ...searchStatus, on: true, indexed, folders: [".", "docs", "src"] }; };
  const type = (card: HTMLElement, label: string, value: string) =>
    fireEvent.change(within(card).getByLabelText(label), { target: { value } });

  it("the_transcripts_switch_names_the_project_and_says_mcp_never_serves_them", async () => {
    on();
    const card = await openSearch();
    const toggle = within(card).getByRole("switch", { name: "Read /proj's agent Threads into this search" });
    expect(card.textContent).toContain("tervin mcp never serves a transcript");
    await act(async () => { fireEvent.click(toggle); });
    expect(calls).toEqual([["knowledge_settings_save", {
      project: "/proj", settings: { transcripts: true },
    }]]);
  });

  it("choosing_a_local_endpoint_names_it_and_says_the_text_stays_on_this_machine", async () => {
    on();
    const card = await openSearch();
    type(card, "Embedder address", "http://127.0.0.1:1234/v1");
    type(card, "Embedding model", "nomic-embed");
    searchStatus = {
      ...searchStatus,
      embedder: { url: "http://127.0.0.1:1234/v1", model: "nomic-embed", key_var: null, remote: false, folders: [] },
      embedder_origin: "http://127.0.0.1:1234",
      embeddings: { level: "partial", note: "Chosen, and not asked yet." },
    };
    await press(card, "Use on this machine");
    expect(calls).toEqual([["knowledge_settings_save", {
      project: "/proj",
      settings: {
        embedder: { url: "http://127.0.0.1:1234/v1", model: "nomic-embed", key_var: null, remote: false, folders: [] },
      },
    }]]);
    const row = await within(card).findByTestId("search-embedder");
    expect(row.textContent).toContain("nomic-embed at http://127.0.0.1:1234");
    expect(row.textContent).toContain("the project's text stays on this machine");
    expect(row.textContent).toContain("Chosen, and not asked yet.");
  });

  it("the_consent_sheet_lists_every_folder_the_remote_embedder_will_receive_and_its_host", async () => {
    on();
    const card = await openSearch();
    type(card, "Embedder address", "https://embed.example.com/v1");
    type(card, "Embedding model", "e5");
    await press(card, "Use as a remote embedder…");
    const sheet = await screen.findByRole("dialog");
    expect(sheet.textContent).toContain("embed.example.com");
    const listed = within(sheet).getAllByRole("listitem").map((item) => item.textContent);
    expect(listed).toEqual(["Files at the project's root", "docs", "src"]);
    expect(sheet.textContent).toContain("the text of every file indexed in this project");
  });

  it("nothing_is_saved_until_the_sheet_is_confirmed", async () => {
    on();
    const card = await openSearch();
    type(card, "Embedder address", "https://embed.example.com/v1");
    type(card, "Embedding model", "e5");
    type(card, "Key variable (optional)", "EMBED_KEY");
    await press(card, "Use as a remote embedder…");
    await act(async () => { fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" })); });
    expect(calls).toEqual([]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await press(card, "Use as a remote embedder…");
    await act(async () => {
      fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Send these folders" }));
    });
    expect(calls).toEqual([["knowledge_settings_save", {
      project: "/proj",
      settings: {
        embedder: {
          url: "https://embed.example.com/v1", model: "e5", key_var: "EMBED_KEY", remote: true,
          folders: [".", "docs", "src"],
        },
      },
    }]]);
  });

  it("embeddings_reads_model_host_and_time_only_after_an_answer_and_a_search_says_how_it_ranked", async () => {
    on();
    searchStatus = {
      ...searchStatus,
      embedder: { url: "http://127.0.0.1:1234/v1", model: "nomic-embed", key_var: null, remote: false, folders: [] },
      embedder_origin: "http://127.0.0.1:1234",
      embeddings: { level: "supported" },
      vectors: { level: "supported" },
      answered: { model: "nomic-embed", host: "http://127.0.0.1:1234", at: "2026-12-10T09:00:00Z", error: null },
    };
    passages = [{ path: "docs/fox.md", start_line: 3, end_line: 9, text: "The fox.", fts_rank: 1, vec_rank: 2, score: 0.03 }];
    mode = "fused";
    const card = await openSearch();
    expect((await within(card).findByTestId("search-embedder")).textContent).toMatch(/nomic-embed at http:\/\/127\.0\.0\.1:1234, answered .+/);
    fireEvent.change(within(card).getByLabelText("Words to find in this project"), { target: { value: "fox" } });
    await press(card, "Search");
    expect((await within(card).findByTestId("search-mode")).textContent).toBe("By words and meaning, fused.");
  });

  it("turning_transcripts_off_clears_what_was_found_under_them", async () => {
    on();
    searchStatus = { ...searchStatus, transcripts: true };
    passages = [{ path: "Fix it (thread thr_1)", start_line: 1, end_line: 1, text: "aardvark", thread_id: "thr_1" }];
    const card = await openSearch();
    fireEvent.change(within(card).getByLabelText("Words to find in this project"), { target: { value: "aardvark" } });
    await press(card, "Search");
    await within(card).findByTestId("search-results");
    await act(async () => {
      fireEvent.click(within(card).getByRole("switch", { name: "Read /proj's agent Threads into this search" }));
    });
    expect(within(card).queryByTestId("search-results")).toBeNull();
  });
});
