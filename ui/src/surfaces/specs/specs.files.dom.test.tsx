/**
 * @vitest-environment jsdom
 *
 * What the Specs surface says about the project's spec files.
 *
 * Section 6 of the v3 spec gives this surface one honesty clause and it is the first
 * claim below: *unparsed lines shown raw*. `block-engine`'s `spec_file.rs` keeps every
 * line it could not classify in `ParsedSpec::raw` for exactly this, and a surface that
 * dropped them would be quietly incomplete about somebody's own committed document while
 * looking complete.
 *
 * The rest are the same rule pointed at the other absences this region can have: a file
 * too large to read, a list that could not be read at all, an approval that was refused,
 * and a board with no Tasks on it. Each of those is a different fact, and none of them is
 * the empty list.
 *
 * The whole surface is rendered rather than `SpecFiles` alone, because the region and
 * the hook are the thing under test together: a view object written by hand here would
 * be a fixture of the answer.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { map, status } from "@/design/unknot.testkit";
import { unsavedHere } from "../../components/drafts";
import { installBrowserGaps, resetWorkspace } from "../../app.harness";
import * as api from "../../lib/api";
import { SpecsSurface, forgetPlanRevisions } from "./SpecsSurface";
import { useWorkspace, type ThreadView } from "../../lib/store";

/** What a disabled button says beside itself, which is an element on screen and not a tooltip. */
function reasonFor(container: HTMLElement, control: HTMLButtonElement): string {
  const id = control.getAttribute("aria-describedby");
  expect(id, "a disabled control with no reason pointed at").not.toBeNull();
  return container.querySelector(`#${CSS.escape(id!)}`)?.textContent ?? "";
}

function summary(over: Partial<api.SpecSummary> = {}): api.SpecSummary {
  return {
    id: "spec_1",
    project_root: "/proj",
    declared_id: null,
    hash: "digest-on-disk",
    approved_hash: null,
    slug: "work-model",
    title: "The work model and the board",
    status: "draft",
    path: "/proj/.tervin/specs/work-model.md",
    repos: ["tervin"],
    execution_mode: "single_agent",
    skill_profile: null,
    open_questions: 1,
    criteria_total: 2,
    criteria_met: 1,
    unparsed_lines: 0,
    problem: null,
    listing_truncated: false,
    updated_at: "2026-09-14T09:00:00Z",
    approved_at: null,
    ...over,
  };
}

function detail(over: Partial<api.SpecDetail> = {}): api.SpecDetail {
  return {
    summary: summary(),
    text: "## Requirements\n\nA Spec is a file with state in SQLite.\n",
    requirements: "A Spec is a file with state in SQLite.",
    criteria: [
      { text: "The parser reads every section", met: true, test_name: "a_file_with_every_section_parses" },
      { text: "Unclassified lines are kept", met: false, test_name: null },
    ],
    questions: [
      { id: "specq_1", text: "Should Runs share the Ledger's own command?", resolution: null, resolved_at: null, source: "tervin-spec", decision: null },
    ],
    constraints: "",
    decisions: "",
    raw: [],
    read_problem: null,
    frontmatter_problem: null,
    findings: [],
    task_count: 0,
    requirement_rows: [],
    trace: [],
    decided: [],
    ...over,
  };
}

/**
 * A Thread whose plan arrived as two numbered steps.
 *
 * The same shape `specs.document.dom.test.tsx` builds one file over: the plan is
 * reconstructed from the Thread's own `plan.proposed` event rather than stored, so a
 * fixture of the plan is a fixture of the event.
 */
function threadWithPlan(): ThreadView {
  return {
    id: "thr_plan",
    profileId: "p1",
    runtimeId: "claude",
    title: "Fix the tax rounding",
    state: "executing",
    events: [
      {
        id: "e1",
        thread_id: "thr_plan",
        ts: "2026-09-14T09:00:00Z",
        summary: "Plan proposed",
        payload: {
          type: "plan.proposed",
          steps: [
            { description: "Read the failing test", touches: [] },
            { description: "Fix the tax rounding", touches: ["src/inventory.py"] },
          ],
          raw_text: null,
        },
        links: [],
      },
    ] as never,
    capabilities: null,
    permissions: null,
    paneId: null,
    info: { running: true, thread_id: "thr_plan" } as never,
  } as unknown as ThreadView;
}

/** Mount the surface with the six commands answered, and wait for the list. */
async function mount(rows: api.SpecSummary[]) {
  vi.spyOn(api, "specList").mockResolvedValue(rows);
  const view = render(<SpecsSurface />);
  // By its rows: the section is drawn before the list has answered, and a test that
  // reached for a row after the section alone could find none.
  await waitFor(() => {
    for (const { slug } of rows) {
      expect(view.container.querySelector(`[data-testid="spec-row-${slug}"]`)).not.toBeNull();
    }
  });
  return view;
}

beforeAll(() => {
  installBrowserGaps();
});

beforeEach(() => {
  forgetPlanRevisions();
  resetWorkspace();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

const DECIDED: api.DecisionView = {
  answer: "No, section 6 keeps them apart.",
  chosen_option: null,
  decided_at: "2026-12-18T10:42:00Z",
  foreign_id: null,
  unblocks: [],
  written_to_file: false,
};

const FEATURE = summary({
  id: "speckit:002-payments",
  slug: "002-payments",
  title: "Payments",
  open_questions: 1,
  criteria_total: 2,
  criteria_met: 0,
  speckit: { status: "Draft", plan: false, tasks: true, checklists: false },
});

describe("a spec-kit feature in the list", () => {
  it("draws_its_path_and_what_its_directory_is_missing", async () => {
    const { container } = await mount([summary(), FEATURE]);
    const row = container.querySelector('[data-testid="spec-row-002-payments"]')!;
    for (const said of ["spec-kit", "specs/002-payments/spec.md", "Draft", "0 of 2 criteria met", "1 open question", "no plan yet"]) {
      expect(row.textContent).toContain(said);
    }
    expect(row.textContent).not.toContain("no tasks yet");
  });

  it("can_be_read_and_offers_no_editor_no_approval_and_no_save_with_nothing_to_save", async () => {
    vi.spyOn(api, "specRead").mockResolvedValue(
      detail({
        summary: FEATURE,
        text: "# Feature Specification: Payments",
        questions: [
          { id: "marker-0", text: "How often?", resolution: null, resolved_at: null, source: "speckit-marker", decision: null },
          { id: "marker-1", text: "Which card?", resolution: "Either.", resolved_at: null, source: "speckit-marker", decision: null },
        ],
        // Two of one kind, which React once drew under one key.
        findings: [
          { kind: "template", message: "Template not filled in.", blocks_approval: false },
          { kind: "template", message: "No acceptance criteria.", blocks_approval: false },
        ],
      }),
    );
    const complaint = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = await mount([FEATURE]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-002-payments"]')!);
    });
    const panel = container.querySelector('[data-testid="feature-detail"]')!;
    expect(panel.textContent).toContain("Template not filled in.");
    expect(panel.textContent).toContain("No acceptance criteria.");
    expect(complaint.mock.calls.filter(([said]) => String(said).includes("same key"))).toEqual([]);
    complaint.mockRestore();
    expect(panel.textContent).toContain("Resolved: Either.");
    expect(panel.querySelector("pre")!.textContent).toBe("# Feature Specification: Payments");
    // The one field answers the one open question.
    expect(panel.querySelectorAll("textarea")).toHaveLength(0);
    expect([...panel.querySelectorAll("input")].map((i) => i.getAttribute("aria-label"))).toEqual([
      "Resolution for: How often?",
    ]);
    expect(container.querySelector('[data-testid="spec-approve"]')).toBeNull();
    expect([...panel.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Resolve",
      "Clarify this spec",
      "Check the file again",
    ]);
  });

  const marker = (over: Partial<api.SpecQuestion> = {}): api.SpecQuestion => ({
    id: "002-payments#0123456789ab", text: "How often?", resolution: null, resolved_at: null,
    source: "speckit-marker", decision: null, ...over,
  });
  const answered = marker({ decision: { ...DECIDED, answer: "Twice" } });
  const shown = { ...FEATURE, hash: "h-shown" };
  const open = async (container: HTMLElement) => {
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-002-payments"]')!);
    });
    return container.querySelector('[data-testid="feature-detail"]')!;
  };

  it("says_an_answer_is_held_here_and_its_question_is_open_until_save", async () => {
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ summary: shown, questions: [marker()] }));
    const resolve = vi.spyOn(api, "questionResolve").mockResolvedValue({
      decision: answered.decision!, reread_problem: null,
      spec: detail({ summary: shown, questions: [answered] }),
    });
    const notices: string[] = [];
    useWorkspace.setState({ pushNotice: (text: string) => void notices.push(text) });
    const { container } = await mount([shown]);
    const panel = await open(container);
    expect(panel.querySelector('[data-testid="feature-save-answers"]')).toBeNull();
    fireEvent.change(panel.querySelector("input")!, { target: { value: "Twice" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    });
    expect(resolve).toHaveBeenCalledWith({
      source: "speckit-marker", questionRef: "002-payments#0123456789ab", expectedProject: "/proj", shownSha256: "h-shown", answer: "Twice",
    });
    expect(notices).toEqual(["Answered here, and open until Save writes it into spec.md. 1 still open."]);
    expect(panel.textContent).toContain("Twice. Still open; Save writes it into spec.md's Clarifications.");
    expect(panel.textContent).not.toMatch(/Resolved:|Decided here/);
    expect(panel.querySelector("input")).toBeNull();
    expect(panel.querySelector('[data-testid="feature-save-answers"]')!.textContent).toBe("Save 1 answer to spec.md");
  });

  it("saves_naming_the_file_it_showed_and_a_refused_save_stays_open_with_the_reason_beside_it", async () => {
    const read = vi.spyOn(api, "specRead").mockResolvedValue(
      detail({ summary: shown, questions: [answered, marker({ id: "002-payments#b", text: "Which card?" })] }),
    );
    const save = vi.spyOn(api, "clarificationsWrite");
    const notices: string[] = [];
    useWorkspace.setState({ pushNotice: (text: string) => void notices.push(text) });
    const { container } = await mount([shown]);
    const panel = await open(container);
    const press = () => act(async () => {
      fireEvent.click(panel.querySelector('[data-testid="feature-save-answers"]')!);
    });

    let refuse!: (e: Error) => void;
    save.mockReset().mockReturnValueOnce(new Promise((_, no) => { refuse = no; })).mockResolvedValue(1);
    await press();
    // Nothing else is written while a Save is out.
    fireEvent.change(panel.querySelector("input")!, { target: { value: "Visa" } });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Saving" }).disabled).toBe(true);
    await act(async () => refuse(new Error("spec.md changed since it was shown")));
    expect(save).toHaveBeenCalledWith("/proj", "speckit:002-payments", "h-shown");
    expect(panel.querySelector('[data-testid="feature-save-refusal"]')!.textContent).toContain(
      "spec.md changed since it was shown",
    );
    expect(panel.textContent).toContain("Still open;");
    expect(notices.join()).not.toContain("Saved");

    read.mockResolvedValue(detail({
      summary: { ...shown, open_questions: 0 },
      questions: [marker({ resolution: "Twice", decision: { ...answered.decision!, written_to_file: true } })],
      decided: [{ question: "How often?", source: "speckit-marker", decision: { ...answered.decision!, written_to_file: true }, task_key: null, asked: true }],
    }));
    await press();
    expect(notices.at(-1)).toBe("Saved 1 answer into spec.md.");
    expect(panel.querySelector('[data-testid="feature-save-refusal"]')).toBeNull();
    expect(panel.querySelector('[data-testid="feature-save-answers"]')).toBeNull();
    expect(panel.querySelector('[data-testid="spec-decided"]')!.textContent).toMatch(/Decided here at .*: Twice/);
    expect(panel.querySelector('[data-testid^="spec-question-"]'), "drawn once").toBeNull();
  });

  it("draws_the_files_own_answer_where_it_is_not_the_one_given_here", async () => {
    vi.spyOn(api, "specRead").mockResolvedValue(
      detail({ summary: shown, questions: [marker({ resolution: "Never", decision: answered.decision })] }),
    );
    const { container } = await mount([shown]);
    const panel = await open(container);
    expect(panel.textContent).toContain("Resolved: Never");
    expect(panel.textContent).not.toContain("Twice");
  });

  it("draws_its_fr_lines_in_the_traceability_panel_and_no_panel_without_one", async () => {
    vi.spyOn(api, "specRead").mockResolvedValue(
      detail({
        summary: FEATURE,
        trace: [{
          requirement_id: "FR-001", text: "It MUST retry.", criterion_ids: [], task_keys: [],
          test_keys: [], tag: "Open", sub: "no criterion names FR-001",
          execution_id: null,
        }],
      }),
    );
    const { container } = await mount([FEATURE]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-002-payments"]')!);
    });
    const panel = container.querySelector('[data-testid="feature-detail"] [data-testid="spec-trace"]')!;
    expect(panel.textContent).toContain("FR-001 It MUST retry.  ->  no criterion  ->  no Task  ->  not written");
  });

  it("imports_its_tasks_and_says_what_was_filed_and_what_was_not", async () => {
    const read = vi.spyOn(api, "specRead").mockResolvedValue(
      detail({
        summary: FEATURE,
        tasks_md: {
          lines: 4,
          unreadable: 1,
          imported: 1,
          differences: ["T002 (TERV-4): tasks.md says [ ], board says done."],
          to_tick: 1,
        },
      }),
    );
    const run = vi.spyOn(api, "speckitImport").mockResolvedValue({
      created: 2,
      already: 1,
      changed: 1,
      done_in_file: 1,
      not_imported: 1,
      replayed: false,
    });
    const notices: string[] = [];
    useWorkspace.setState({ pushNotice: (text: string) => void notices.push(text) });
    const { container } = await mount([FEATURE]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-002-payments"]')!);
    });
    const tasks = container.querySelector('[data-testid="feature-tasks"]')!;
    expect(tasks.textContent).toContain("4 tasks, 1 on the Board. 1 line not imported");
    expect(tasks.textContent).toContain("T002 (TERV-4): tasks.md says [ ], board says done.");

    await act(async () => {
      fireEvent.click(tasks.querySelector("button")!);
    });
    expect(run).toHaveBeenCalledWith("/proj", "speckit:002-payments");
    expect(notices).toEqual([
      "Filed 2 Tasks. 1 already on the Board. 1 of them changed in the file since, and left as imported. 1 already ticked in the file. 1 line not imported.",
    ]);
    expect(read).toHaveBeenCalledTimes(2);

    const save = vi.spyOn(api, "speckitSaveTicks").mockResolvedValue(1);
    await act(async () => {
      fireEvent.click(tasks.querySelectorAll("button")[1]!);
    });
    expect(save).toHaveBeenCalledWith("/proj", "speckit:002-payments");
    expect(notices.at(-1)).toBe("Ticked 1 line in tasks.md.");
  });

  it("the_issue_sheet_names_the_destination_and_every_body_and_sends_what_it_showed", async () => {
    vi.spyOn(api, "specRead").mockResolvedValue(
      detail({
        summary: FEATURE,
        tasks_md: { lines: 2, unreadable: 0, imported: 2, differences: [], to_tick: 0 },
      }),
    );
    const drafts = [
      {
        task_id: "t1",
        t_id: "T001",
        title: "[002] T001: Retry the charge",
        body: "- [ ] T001 Retry the charge\n\nspeckit: specs/002-payments/tasks.md#T001",
        labels: ["speckit"],
      },
    ];
    const read = vi.spyOn(api, "speckitIssues").mockResolvedValue({
      repo: "owner/repo",
      absent: null,
      problem: null,
      drafts,
      linked: [
        { task_id: "t2", t_id: "T002", issue: { number: 9, url: "u", closed: true } },
      ],
      held_back: [],
      labels_left_off: ["002-payments"],
      issues_read: 12,
    });
    const send = vi
      .spyOn(api, "speckitIssuesCreate")
      .mockResolvedValue({ created: [{ task_id: "t1", t_id: "T001", issue: { number: 10, url: "u", closed: false } }], problem: null });
    const notices: string[] = [];
    useWorkspace.setState({ pushNotice: (text: string) => void notices.push(text) });
    const { container } = await mount([FEATURE]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-002-payments"]')!);
    });
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="feature-issues"]')!);
    });
    expect(read).toHaveBeenCalledWith("/proj", "speckit:002-payments");
    expect(send).not.toHaveBeenCalled();
    const sheet = await screen.findByTestId("issues-sheet");
    expect(sheet.textContent).toContain("github.com/owner/repo");
    expect(sheet.textContent).toContain("speckit: specs/002-payments/tasks.md#T001");
    expect(sheet.textContent).toContain("1 already filed, of 12 issues read on GitHub.");
    expect(sheet.textContent).toContain("left off: 002-payments");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Create 1 issue on owner/repo" }));
    });
    expect(send).toHaveBeenCalledWith("/proj", "speckit:002-payments", { repo: "owner/repo", drafts });
    expect(notices).toEqual(["Filed 1 issue on owner/repo."]);
  });

  it("imports_for_the_project_of_the_list_it_was_chosen_from", async () => {
    vi.spyOn(api, "specRead").mockResolvedValue(
      detail({
        summary: { ...FEATURE, project_root: "/moved" },
        tasks_md: { lines: 1, unreadable: 0, imported: 0, differences: [], to_tick: 0 },
      }),
    );
    const run = vi.spyOn(api, "speckitImport").mockRejectedValue(new Error("This was drawn for /proj."));
    const { container } = await mount([FEATURE]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-002-payments"]')!);
    });
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="feature-tasks"] button')!);
    });
    expect(run).toHaveBeenCalledWith("/proj", "speckit:002-payments");
  });
});

describe("the spec files a project holds", () => {
  it("shows_the_lines_the_parser_could_not_classify_rather_than_leaving_them_out", async () => {
    // Section 6's clause for this surface. The file is somebody's own document and the
    // parser reads five headings; everything else is kept verbatim, and a region that
    // dropped it would be showing a complete-looking Spec with a section missing.
    const raw = ["## Threat model", "A hostile .tervin/ is untrusted input."];
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ raw, summary: summary({ unparsed_lines: 2 }) }));
    const { container } = await mount([summary({ unparsed_lines: 2 })]);

    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() => expect(container.querySelector('[data-testid="spec-raw"]')).not.toBeNull());

    const block = container.querySelector('[data-testid="spec-raw"]')!;
    for (const line of raw) expect(block.textContent).toContain(line);
    expect(block.textContent).toContain("could not say which part of the Spec these lines are");
    // And the row says it before the reader has opened anything, because a list is what
    // they are scanning.
    expect(container.querySelector('[data-testid="spec-row-work-model"]')!.textContent).toContain(
      "2 lines shown raw",
    );
  });

  it("names_a_file_it_could_not_read_and_says_why_rather_than_leaving_it_off_the_list", async () => {
    // A file left out of a list looks exactly like a file that is not there, which is the
    // one answer this must not give about somebody's committed Spec.
    const { container } = await mount([
      summary({
        slug: "huge",
        title: "huge",
        problem: "This file is 300000 bytes, which is too large to read",
      }),
    ]);
    const row = container.querySelector('[data-testid="spec-row-huge"]')!;
    expect(row.textContent).toContain("too large to read");
  });

  it("says_a_read_failed_rather_than_drawing_a_project_with_no_specs_in_it", async () => {
    // The two facts a single empty list would collapse: this project has no Specs, and
    // Tervin could not find out.
    vi.spyOn(api, "specList").mockRejectedValue(new Error("the board could not be opened"));
    const { container } = render(<SpecsSurface />);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="specs-problem"]')).not.toBeNull(),
    );
    expect(container.querySelector('[data-testid="specs-problem"]')!.textContent).toContain(
      "the board could not be opened",
    );
    expect(container.querySelector('[data-testid="specs-empty"]')).toBeNull();
  });

  it("draws_the_empty_state_only_once_the_read_has_answered", async () => {
    // Nothing is claimed before the answer. An empty state drawn while the first read is
    // in flight says this project has no Specs on the strength of not having looked.
    let answer: (rows: api.SpecSummary[]) => void = () => {};
    vi.spyOn(api, "specList").mockReturnValue(
      new Promise<api.SpecSummary[]>((resolve) => {
        answer = resolve;
      }),
    );
    const { container } = render(<SpecsSurface />);
    expect(container.querySelector('[data-testid="specs-empty"]')).toBeNull();

    await act(async () => {
      answer([]);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="specs-empty"]')).not.toBeNull(),
    );
    expect(container.querySelector('[data-testid="specs-empty"]')!.textContent).toContain(
      ".tervin/specs/",
    );
  });

  it("says_a_refused_approval_was_refused_and_why_rather_than_reporting_success", async () => {
    // The refusal is an answer and not a failure: the reader is looking at the open
    // question and can resolve it without leaving the screen, so the sentence stays on
    // screen beside the control that was refused.
    const open = detail();
    vi.spyOn(api, "specRead").mockResolvedValue(open);
    vi.spyOn(api, "specApprove").mockResolvedValue({
      approved: false,
      refused_because: "One open question has no resolution: Should Runs share the Ledger's own command?",
      promoted: 0,
      spec: open,
    });
    const { container } = await mount([summary()]);

    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() => expect(container.querySelector('[data-testid="spec-approve"]')).not.toBeNull());
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-approve"]')!);
    });

    await waitFor(() => expect(container.querySelector('[data-testid="spec-refusal"]')).not.toBeNull());
    expect(container.querySelector('[data-testid="spec-refusal"]')!.textContent).toContain(
      "Should Runs share the Ledger's own command?",
    );
  });

  it("writes_the_file_only_when_save_is_pressed_and_never_on_a_keystroke", async () => {
    // Spec section 8.2: the file is written by `spec_save` on an explicit Save and at no
    // other moment. `.tervin/` arrives with `git clone`, so an edit box that wrote as you
    // typed would be Tervin rewriting somebody's committed document unasked.
    const save = vi.spyOn(api, "specSave").mockResolvedValue(detail());
    vi.spyOn(api, "specRead").mockResolvedValue(detail());
    const { container } = await mount([summary()]);

    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() => expect(container.querySelector('[data-testid="spec-document"]')).not.toBeNull());

    const box = container.querySelector('[data-testid="spec-document"]') as HTMLTextAreaElement;
    await act(async () => {
      fireEvent.change(box, { target: { value: "## Requirements\n\nRevised.\n" } });
    });
    expect(save).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-save"]')!);
    });
    // With the file as it was read, so another editor's save since is refused (#246).
    expect(save).toHaveBeenCalledWith(
      "spec_1",
      "## Requirements\n\nRevised.\n",
      "## Requirements\n\nA Spec is a file with state in SQLite.\n",
    );
  });

  it("a_spec_put_back_to_its_old_text_while_it_saves_is_still_named_as_unsaved", async () => {
    // Quitting asks about what the host was told (#1025), and here the file gets the other text.
    vi.spyOn(api, "specSave").mockReturnValue(new Promise(() => {}));
    vi.spyOn(api, "specRead").mockResolvedValue(detail());
    const { container } = await mount([summary()]);
    fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    await waitFor(() => expect(container.querySelector('[data-testid="spec-document"]')).not.toBeNull());
    const box = container.querySelector('[data-testid="spec-document"]') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Revised.\n" } });
    fireEvent.click(container.querySelector('[data-testid="spec-save"]')!);
    fireEvent.change(box, { target: { value: detail().text } });
    await act(async () => void (await new Promise((done) => setTimeout(done, 5))));
    expect(unsavedHere()).toEqual(["/proj/.tervin/specs/work-model.md"]);
  });

  it("offers_no_save_while_the_box_still_holds_what_the_file_holds", async () => {
    // A control that is live over a file that already matches is a control that claims a
    // write is outstanding when none is. Dim with the reason beside it, rather than dim
    // and silent.
    vi.spyOn(api, "specRead").mockResolvedValue(detail());
    const { container } = await mount([summary()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() => expect(container.querySelector('[data-testid="spec-save"]')).not.toBeNull());

    const save = container.querySelector('[data-testid="spec-save"]') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    // Read off the element the button points a screen reader at rather than off a
    // tooltip: `Empty`'s sibling is the reason on screen, and a browser is not obliged to
    // open a tooltip over a disabled control at all.
    expect(reasonFor(container, save)).toContain("Nothing has been changed");
  });

  it("says_a_resolution_goes_to_the_board_rather_than_into_the_committed_file", async () => {
    // The other half of section 8.2's rule, and the one a reader would otherwise assume
    // wrongly: answering a question here does not edit the markdown anybody else pulls.
    const resolve = vi
      .spyOn(api, "questionResolve")
      .mockResolvedValue({ decision: DECIDED, spec: detail(), reread_problem: null });
    vi.spyOn(api, "specRead").mockResolvedValue(detail());
    const { container } = await mount([summary()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="spec-question-specq_1"]')).not.toBeNull(),
    );

    const question = container.querySelector('[data-testid="spec-question-specq_1"]')!;
    const box = question.querySelector("input") as HTMLInputElement;
    const button = question.querySelector("button") as HTMLButtonElement;
    // Blank is refused with the reason, rather than sending an answer that says nothing.
    expect(button.disabled).toBe(true);
    expect(reasonFor(container, button)).toContain("cannot be blank");

    await act(async () => {
      fireEvent.change(box, { target: { value: "No, section 6 keeps them apart." } });
    });
    const live = question.querySelector("button") as HTMLButtonElement;
    expect(live.title).toContain("The file is written only by Save");
    await act(async () => {
      fireEvent.click(live);
    });
    expect(resolve).toHaveBeenCalledWith({
      source: "tervin-spec",
      questionRef: "specq_1",
      shownSha256: "digest-on-disk",
      answer: "No, section 6 keeps them apart.",
    });
  });

  /** Open the Spec holding `questions`, and answer how to read it again holding others. */
  async function opened(questions: api.SpecQuestion[]) {
    const read = vi.spyOn(api, "specRead").mockResolvedValue(detail({ questions }));
    vi.spyOn(api, "specValidate").mockResolvedValue([]);
    const { container } = await mount([summary()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    const rows = () => [...container.querySelectorAll('[data-testid^="spec-question-"]')];
    await waitFor(() => expect(rows()).toHaveLength(questions.length));
    const readAgain = async (found: api.SpecQuestion[], decided: api.DecidedRow[] = []) => {
      read.mockResolvedValue(detail({ questions: found, decided }));
      await act(async () => {
        fireEvent.click(container.querySelector('[data-testid="spec-revalidate"]')!);
      });
    };
    return { container, rows, readAgain };
  }

  const asked = (id: string, text: string): api.SpecQuestion => ({
    id,
    text,
    resolution: null,
    resolved_at: null,
    source: "tervin-spec",
    decision: null,
  });

  it("offers_no_answer_to_a_question_the_file_holds_twice_until_one_is_reworded", async () => {
    // #450. Both bullets are one row on the board, so an answer typed beside the second
    // would land on the first once somebody reworded the second in another window.
    const { rows, readAgain } = await opened([asked("specq_1", "Q?"), asked("specq_1", "Q?")]);
    for (const row of rows()) {
      expect(row.querySelector("input, button"), "an answer nothing could place").toBeNull();
      expect(row.textContent).toContain("in the file more than once");
    }

    await readAgain([asked("specq_1", "Q?"), asked("specq_2", "R?")]);
    for (const row of rows()) expect(row.querySelector("input, button")).not.toBeNull();
  });

  it("draws_every_decision_in_a_section_with_no_control_and_none_where_there_is_none", async () => {
    const read = vi.spyOn(api, "specRead").mockResolvedValue(detail({
      decided: [
        { question: "Which cache?", source: "tervin-spec", decision: { ...DECIDED, answer: "Redis" }, task_key: null, asked: false },
        { question: "Disk or RAM?", source: "orbit", task_key: "TERV-7", asked: null,
          decision: { ...DECIDED, answer: "B", foreign_id: "dec-answer-q-8f50", unblocks: ["AC-2"] } },
      ],
    }));
    const { container } = await mount([summary()]);
    const open = () => act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await open();
    const section = container.querySelector('[data-testid="spec-decided"]')!;
    expect(section.textContent).toContain("decided on work-model");
    expect(section.textContent).toMatch(/Which cache\?Decided here at .*2026.*: Redis · the file no longer asks it/);
    expect(section.textContent).toMatch(/: B · recorded by orbit as dec-answer-q-8f50 · on TERV-7 · unblocks AC-2/);
    expect(section.querySelector("button, input, a")).toBeNull();

    read.mockResolvedValue(detail());
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-revalidate"]')!);
    });
    expect(container.querySelector('[data-testid="spec-decided"]')).toBeNull();
  });

  it("draws_a_question_decided_here_once_and_offers_no_second_answer", async () => {
    // Spec 032: a decided question is never answered twice from its row.
    const decided: api.SpecQuestion = {
      ...asked("specq_1", "Q?"),
      resolution: "Redis",
      resolved_at: "2026-12-18T10:42:00Z",
      decision: { ...DECIDED, answer: "Redis", decided_at: "2026-12-18T10:42:00Z" },
    };
    const { container, rows, readAgain } = await opened([asked("specq_1", "Q?")]);
    await readAgain([decided], [{
      question: "Q?", source: "tervin-spec", decision: decided.decision!, task_key: null, asked: true,
    }]);
    expect(rows(), "it is the Decided section's").toHaveLength(0);
    const section = container.querySelector('[data-testid="spec-decided"]')!;
    expect(section.textContent).toContain("Q?");
    expect(container.textContent!.split("Redis")).toHaveLength(2);
    expect(section.querySelector("input, button")).toBeNull();
  });

  it("draws_one_row_for_each_question_and_keeps_a_draft_with_the_question_it_answers", async () => {
    // #452. Two rows under one React key left a third on screen once they parted, with a
    // draft in a box no question was behind.
    const { rows, readAgain } = await opened([asked("specq_1", "Q?")]);
    fireEvent.change(rows()[0]!.querySelector("input")!, { target: { value: "Redis" } });

    await readAgain([asked("specq_1", "Q?"), asked("specq_1", "Q?")]);
    await readAgain([asked("specq_2", "R?"), asked("specq_1", "Q?")]);

    const drawn = rows().map((row) => [
      row.querySelector("span")!.textContent,
      row.querySelector("input")!.value,
    ]);
    expect(drawn).toEqual([
      ["R?", ""],
      ["Q?", "Redis"],
    ]);
  });

  it("draws_no_control_to_file_a_plan_when_no_thread_has_proposed_one", async () => {
    // Ruling R10 read the way round it is usually read. The gate is built now, so the
    // sentence names what fills the absence rather than saying the command is missing,
    // and there is still no dim button implying a plan is waiting somewhere.
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 0 }));
    const { container } = await mount([summary()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="spec-tasks-absent"]')).not.toBeNull(),
    );
    const said = container.querySelector('[data-testid="spec-tasks-absent"]')!.textContent ?? "";
    expect(said).toContain("No Tasks are filed under this Spec");
    expect(said).toContain("no Thread on screen has proposed one");
    expect(container.querySelector('[data-testid="spec-file-plan"]')).toBeNull();
  });

  it("files_the_steps_of_a_proposed_plan_as_tasks_under_the_selected_spec", async () => {
    // The plan gate. Every step the reader did not skip becomes a Task, the files it
    // expects to touch become that Task's body, and where they land is the host's answer
    // rather than a prediction this surface makes.
    const plan = threadWithPlan();
    useWorkspace.setState({ activeThreadId: plan.id, threads: { [plan.id]: plan } });
    const gate = vi.spyOn(api, "planGateApprove").mockResolvedValue({
      created: [],
      status: "backlog",
      replayed: false,
    } as unknown as api.PlanGateResult);
    const read = vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 0 }));
    const { container } = await mount([summary()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="spec-file-plan"]')).not.toBeNull(),
    );

    const button = container.querySelector('[data-testid="spec-file-plan"]') as HTMLButtonElement;
    expect(button.textContent).toContain("Approve task list");
    // The sentence beside it states the rule and does not predict which arm applies.
    const said = container.querySelector('[data-testid="spec-tasks-absent"]')!.textContent ?? "";
    expect(said).toContain("ready for an agent under an approved Spec");
    expect(said).toContain("in Backlog under one nobody has approved");

    read.mockResolvedValue(detail({ task_count: 2 }));
    await act(async () => {
      fireEvent.click(button);
    });
    await waitFor(() => expect(gate).toHaveBeenCalled());
    // The plan's identity travels with it: the Thread, the moment it proposed, and a
    // digest of the list it would file. Without the first two the host cannot tell a
    // second approval of one plan from a second plan; without the third a *revised* plan
    // carries the original's identity and replays its cards.
    expect(gate).toHaveBeenCalledWith(
      expect.stringMatching(/^thr_plan@2026-09-14T09:00:00Z#[0-9a-f]{8}$/) as unknown as string,
      "spec_1",
      [
        { title: "Read the failing test", body: "" },
        { title: "Fix the tax rounding", body: "src/inventory.py" },
      ],
    );
    // And the count is read back from the host rather than incremented here, because the
    // count is the host's answer about the board.
    await waitFor(() =>
      expect(
        container.querySelector('[data-testid="spec-tasks-absent"]')!.textContent,
      ).toContain("The cards themselves are on the Board"),
    );
  });

  it("does_not_invite_a_second_press_once_a_plan_has_been_filed", async () => {
    // The courtesy half of the idempotency. The guarantee is the host's: it records the
    // plan's identity and a second approval files nothing, which is the answer when the
    // two presses are in two windows. This is what stops the control asking for one.
    const plan = threadWithPlan();
    useWorkspace.setState({ activeThreadId: plan.id, threads: { [plan.id]: plan } });
    const gate = vi.spyOn(api, "planGateApprove").mockResolvedValue({
      created: [],
      status: "backlog",
      replayed: false,
    } as unknown as api.PlanGateResult);
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 0 }));
    const { container } = await mount([summary()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="spec-file-plan"]')).not.toBeNull(),
    );

    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-file-plan"]')!);
    });
    await waitFor(() => expect(gate).toHaveBeenCalledTimes(1));

    const after = container.querySelector('[data-testid="spec-file-plan"]') as HTMLButtonElement;
    expect(after.disabled).toBe(true);
    expect(reasonFor(container, after)).toContain("already been filed");
    // And pressing it again sends nothing, rather than a second approval the host would
    // have to recognise and refuse.
    await act(async () => {
      fireEvent.click(after);
    });
    expect(gate).toHaveBeenCalledTimes(1);
  });

  it("a_refresh_that_answers_after_another_spec_was_selected_does_not_move_the_editor", async () => {
    // **The second appearance of a class task 6 fixed on the selection path.** File a plan
    // under A, select B, edit B, then let A's refresh land. Unguarded, `selectedId` is B
    // and `detail` is A while B's draft survives, so the next Save sends B's text to A's
    // file.
    //
    // The interleaving is forced rather than raced: A's `specRead` is a promise this test
    // resolves by hand, so the order is fixed by the test and not by timing.
    const plan = threadWithPlan();
    useWorkspace.setState({ activeThreadId: plan.id, threads: { [plan.id]: plan } });
    vi.spyOn(api, "planGateApprove").mockResolvedValue({
      created: [],
      status: "backlog",
      replayed: false,
    } as unknown as api.PlanGateResult);

    const a = detail({ text: "A's document\n" });
    const b = detail({
      summary: summary({ id: "spec_2", slug: "the-board", title: "The board" }),
      text: "B's document\n",
    });
    let releaseA: (value: api.SpecDetail) => void = () => {};
    let refresh = false;
    vi.spyOn(api, "specRead").mockImplementation((id: string) => {
      if (id === "spec_2") return Promise.resolve(b);
      // The first read of A answers at once; the refresh after the filing is the one held
      // open, because that is the call the finding is about.
      if (!refresh) {
        refresh = true;
        return Promise.resolve(a);
      }
      return new Promise<api.SpecDetail>((resolve) => {
        releaseA = resolve;
      });
    });
    const save = vi.spyOn(api, "specSave").mockResolvedValue(b);

    const { container } = await mount([summary(), b.summary]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="spec-file-plan"]')).not.toBeNull(),
    );
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-file-plan"]')!);
    });

    // B is selected and edited while A's refresh is still open.
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-the-board"]')!);
    });
    await waitFor(() =>
      expect((container.querySelector("textarea") as HTMLTextAreaElement).value).toContain(
        "B's document",
      ),
    );
    const box = container.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      fireEvent.change(box, { target: { value: "B's document, edited\n" } });
    });

    // Now let A answer.
    await act(async () => {
      releaseA(a);
      await Promise.resolve();
    });

    const shown = (container.querySelector("textarea") as HTMLTextAreaElement).value;
    expect(shown, "A's refresh replaced the document the reader is typing in").toContain(
      "B's document, edited",
    );

    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-save"]')!);
    });
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(
      save,
      "the reader's edit of B was written to A's file",
    ).toHaveBeenCalledWith("spec_2", "B's document, edited\n", "B's document\n");
  });

  it("counts_criteria_as_a_fraction_of_what_somebody_wrote_and_draws_no_bar_from_it", async () => {
    // The only denominator on this surface, and it is a real one. Every other count here
    // is a count, and none of them is a track with a fill in it.
    const { container } = await mount([summary({ criteria_met: 1, criteria_total: 2 })]);
    const row = container.querySelector('[data-testid="spec-row-work-model"]')!;
    expect(row.textContent).toContain("1 of 2 criteria met");
    expect(row.querySelector(".glow-bar, progress, [role='progressbar']")).toBeNull();
  });

  it("says_the_status_in_a_word_rather_than_only_in_a_colour", async () => {
    const { container } = await mount([summary({ status: "clarifying" })]);
    expect(container.querySelector('[data-testid="spec-row-work-model"]')!.textContent).toContain(
      "clarifying",
    );
  });

  it("says_when_the_listing_was_cut_short_rather_than_presenting_part_of_it_as_all_of_it", async () => {
    const { container } = await mount([summary({ listing_truncated: true })]);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="specs-truncated"]')).not.toBeNull(),
    );
    expect(container.querySelector('[data-testid="specs-truncated"]')!.textContent).toContain(
      "more spec files than Tervin lists",
    );
  });

  it("keeps_the_plan_gate_beside_the_files_rather_than_replacing_it", async () => {
    // R8's whole claim about this task: the plan review is migrated, not deleted. With no
    // Thread selected the gate still says what is absent and how to reach a Thread.
    const { container } = await mount([summary()]);
    const gate = container.querySelector('[data-testid="specs-plan-gate"]')!;
    expect(gate).not.toBeNull();
    expect(gate.textContent).toContain("No Thread selected");
  });
});

/**
 * Spec 012 US1, T009: each proposed row carries the Role chosen on it into the filing,
 * and says what it does not yet have. The Roles are the project's, from `roleList`.
 */
describe("the proposed rows of a plan", () => {
  const REVIEWER = {
    role: {
      id: "role_rev",
      project_root: "/repo",
      name: "Reviewer",
      colour: "#7c3aed",
      glyph: "reviewer",
      default_mode: "single_agent",
      instructions: "",
      handoff_rules: [],
      subagent_policy: "",
      tools: ["read"],
      created_at: "2026-11-17T00:00:00Z",
      updated_at: "2026-11-17T00:00:00Z",
    },
    usage: { live: 0, archived: 0 },
  } as unknown as api.RoleView;

  async function openPlan(result: Partial<api.PlanGateResult> = {}) {
    const plan = threadWithPlan();
    useWorkspace.setState({ activeThreadId: plan.id, threads: { [plan.id]: plan } });
    vi.spyOn(api, "roleList").mockResolvedValue([REVIEWER]);
    const gate = vi.spyOn(api, "planGateApprove").mockResolvedValue({
      created: [],
      status: "backlog",
      replayed: false,
      ...result,
    } as unknown as api.PlanGateResult);
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 0 }));
    const view = await mount([summary()]);
    await act(async () => {
      fireEvent.click(view.container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() =>
      expect(view.container.querySelectorAll('[data-testid="spec-proposed-row"]').length).toBe(2),
    );
    return { ...view, gate };
  }

  const rows = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('[data-testid="spec-proposed-row"]')];

  async function chooseRole(container: HTMLElement, row: number, name: string) {
    const trigger = rows(container)[row]!.querySelector<HTMLButtonElement>("button")!;
    await act(async () => {
      fireEvent.click(trigger);
    });
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => (o.textContent ?? "").includes(name),
    )!;
    await act(async () => {
      fireEvent.click(option);
    });
  }

  it("a_row_with_a_role_draws_its_tile_and_name", async () => {
    const { container, gate } = await openPlan();
    await chooseRole(container, 1, "Reviewer");
    const row = rows(container)[1]!;
    expect(row.querySelector('[data-role="reviewer"]')).not.toBeNull();
    expect(row.textContent).toContain("Reviewer");
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-file-plan"]')!);
    });
    await waitFor(() => expect(gate).toHaveBeenCalled());
    expect(gate.mock.calls[0]![2]).toEqual([
      { title: "Read the failing test", body: "" },
      { title: "Fix the tax rounding", body: "src/inventory.py", roleId: "role_rev" },
    ]);
  });

  it("a_row_without_one_draws_no_tile_and_says_role_is_set_on_the_card", async () => {
    const { container } = await openPlan();
    const row = rows(container)[0]!;
    expect(row.querySelector("[data-role]")).toBeNull();
    expect(row.textContent).toContain("role is set on the card");
  });

  it("each_row_says_no_criteria_yet", async () => {
    const { container } = await openPlan();
    for (const row of rows(container)) expect(row.textContent).toContain("no criteria yet");
  });

  it("the_action_reads_approve_task_list_and_keeps_its_plan_filed_state", async () => {
    const { container, gate } = await openPlan();
    const button = container.querySelector('[data-testid="spec-file-plan"]') as HTMLButtonElement;
    expect(button.textContent).toBe("Approve task list");
    await act(async () => {
      fireEvent.click(button);
    });
    await waitFor(() => expect(gate).toHaveBeenCalledTimes(1));
    const after = container.querySelector('[data-testid="spec-file-plan"]') as HTMLButtonElement;
    expect(after.textContent).toBe("Plan filed");
    expect(after.disabled).toBe(true);
    expect(reasonFor(container, after)).toContain("already been filed");
  });

  it("a_replayed_filing_says_the_roles_chosen_were_not_applied", async () => {
    const notices: string[] = [];
    useWorkspace.setState({ pushNotice: (text: string) => void notices.push(text) });
    const { container, gate } = await openPlan({ replayed: true });
    await chooseRole(container, 0, "Reviewer");
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-file-plan"]')!);
    });
    await waitFor(() => expect(gate).toHaveBeenCalled());
    await waitFor(() =>
      expect(notices).toContain(
        "This plan was already filed. Its Tasks are on the Board. The Roles chosen on these rows were not applied; change Roles on the Board.",
      ),
    );
  });
});

describe("the Traceability panel (spec 023 US1)", () => {
  const ROW = (over: Partial<api.TraceRow>): api.TraceRow => ({
    requirement_id: "R1",
    text: "A requirement names its proof.",
    criterion_ids: [],
    task_keys: [],
    test_keys: [],
    tag: "Open",
    sub: "no criterion names R1",
    execution_id: null,
    ...over,
  });

  async function opened(trace: api.TraceRow[]) {
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ trace }));
    const { container } = await mount([summary()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() => expect(container.querySelector('[data-testid="spec-trace"]')).not.toBeNull());
    return container.querySelector('[data-testid="spec-trace"]')!;
  }

  it("the_traceability_panel_draws_one_mono_row_per_requirement_in_file_order_with_its_tag_and_sub", async () => {
    const panel = await opened([
      ROW({
        criterion_ids: ["C1"], task_keys: ["TERV-1"], test_keys: ["ui/src/x.test.ts::name"],
        tag: "Met", sub: "met 2026-12-16, recorded through `task_criteria_set`",
      }),
      ROW({ requirement_id: "R2", text: "Nothing names this.", sub: "no criterion names R2" }),
    ]);
    expect(panel.textContent).toContain("Traceability");
    const rows = [...panel.querySelectorAll('[data-testid="trace-row"]')];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("R1 A requirement names its proof.  ->  C1  ->  Task TERV-1  ->  ui/src/x.test.ts::name");
    expect(rows[0]!.textContent).toContain("Met");
    expect(rows[0]!.textContent).toContain("met 2026-12-16, recorded through `task_criteria_set`");
    expect(rows[0]!.querySelector(".font-mono")).not.toBeNull();
    expect(rows[1]!.textContent).toContain("R2 Nothing names this.  ->  no criterion  ->  no Task  ->  not written");
    expect(rows[1]!.textContent).toContain("Open");
  });

  it("a_file_with_no_ids_draws_the_one_sentence_saying_how_to_start", async () => {
    const panel = await opened([]);
    expect(panel.textContent).toContain(
      "No requirement in this file carries an id. Write `R1:` before a requirement and `(for: R1)` on the criterion that proves it.",
    );
    expect(panel.querySelectorAll('[data-testid="trace-row"]')).toHaveLength(0);
  });

  it("with_ids_and_no_task_every_task_position_reads_no_task", async () => {
    const panel = await opened([
      ROW({ criterion_ids: ["C1"], test_keys: ["k::a"], sub: "no Task names C1" }),
      ROW({ requirement_id: "R2", criterion_ids: ["C2"], sub: "no Task names C2" }),
    ]);
    for (const row of panel.querySelectorAll('[data-testid="trace-row"]')) {
      expect(row.textContent).toContain("->  no Task  ->");
    }
  });

  it("observed_passing_is_drawn_only_with_an_execution_id_in_the_sub", async () => {
    const observed = ROW({
      criterion_ids: ["C1"], task_keys: ["TERV-1"], test_keys: ["k::a"],
      tag: "Observed passing", sub: "per warden ingest EXEC-7 on 2026-12-14",
    });
    const withId = await opened([observed]);
    expect(withId.textContent).toContain("Observed passing");
    expect(withId.textContent).toContain("EXEC-7");
    cleanup();
    const withoutId = await opened([{ ...observed, sub: "no Warden store; `node scripts/warden.mjs` builds one" }]);
    expect(withoutId.textContent).not.toContain("Observed passing");
    expect(withoutId.textContent).toContain("Open");
  });

  it("no_tag_reads_satisfied", async () => {
    const panel = await opened([
      ROW({ tag: "Met", sub: "met 2026-12-16, recorded through `task_criteria_set`" }),
      ROW({ requirement_id: "R2" }),
    ]);
    expect(panel.textContent).not.toMatch(/satisfied/i);
  });
});

describe("Plan from an Unknot campaign", () => {
  const proposed = [
    { title: "UK-0001: Separate the reader", body: "From Unknot slice UK-0001 of CMP-1" },
    { title: "UK-0002: Retire the shim", body: "From Unknot slice UK-0002 of CMP-1" },
  ];
  async function choose() {
    const id = "CMP-1";
    const objective = "Simplify the reader";
    vi.spyOn(api, "unknotStatus").mockResolvedValue(status({ campaigns: [{ id, status: "planned", objective }] }));
    const read = vi.spyOn(api, "unknotCampaign").mockResolvedValue({
      map, id, objective, selected: null, alternatives: [], rationale: null,
      slices: [], proposed, plan_id: "unknot:CMP-1",
    });
    const gate = vi.spyOn(api, "planGateApprove").mockResolvedValue({ created: [], status: "backlog", replayed: false });
    await mount([]);
    fireEvent.click(await screen.findByRole("button", { name: "Plan from an Unknot campaign" }));
    fireEvent.click(await screen.findByRole("option", { name: "CMP-1" }));
    await screen.findByText(proposed[0]!.title);
    expect(read.mock.calls).toEqual([[id]]);
    return gate;
  }

  it("a_campaign_files_one_row_per_slice_titled_with_its_id", async () => {
    const spec = summary({ id: "campaign-spec", slug: "CMP-1", path: "/proj/.tervin/specs/CMP-1.md" });
    const write = vi.spyOn(api, "unknotCampaignSpec").mockResolvedValue(spec);
    const gate = await choose();
    expect(screen.getAllByText(/^UK-\d+:/).map((el) => el.textContent)).toEqual(proposed.map((p) => p.title));
    expect(write).not.toHaveBeenCalled();
    expect(gate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Write the Spec file" }));
    await screen.findByTestId("spec-row-CMP-1");
    expect(write.mock.calls).toEqual([["CMP-1"]]);
    fireEvent.click(screen.getByRole("button", { name: "File the 2 proposed Tasks" }));
    await waitFor(() => expect(gate.mock.calls).toEqual([["unknot:CMP-1", spec.id, proposed]]));
  });

  it("an_existing_file_is_named_in_the_refusal", async () => {
    const message = ".tervin/specs/CMP-1.md already exists";
    vi.spyOn(api, "unknotCampaignSpec").mockRejectedValue({ code: "already_exists", message });
    const gate = await choose();
    fireEvent.click(screen.getByRole("button", { name: "Write the Spec file" }));
    await screen.findByText(message);
    expect(gate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "File the 2 proposed Tasks" }));
    await waitFor(() => expect(gate.mock.calls).toEqual([["unknot:CMP-1", null, proposed]]));
  });
});

describe("Clarify on a spec-kit feature (spec 032 US4)", () => {
  const SHEET: api.ClarifySheet = {
    id: "sheet-1", feature: "002-payments", profile_id: "claude", profile: "Claude", model: null,
    profiles: [{ id: "claude", name: "Claude", unmet: null }, { id: "g", name: "Gemini", unmet: "It cannot be held." }],
    lines: ["Tervin refuses such a call before it runs.", "It claims no Task, so no card on the Board moves."],
    prompt: "Clarify the feature specified in specs/002-payments/spec.md.",
  };
  const ASKED: api.SpecQuestion = {
    id: "002-payments#clarify:0123456789ab", text: "Which card?", resolution: null, resolved_at: null,
    source: "clarify", decision: null,
    asked: { task_key: null, question: {
      changes: ["proof"], evidence: [], recommendation: "A", recommendation_reason: "it is common",
      options: [{ label: "A", description: "Visa", consequences: "one contract" }],
    } },
  };
  const feature = { ...FEATURE, hash: "h-shown" };
  const open = async (over: Partial<api.SpecDetail> = {}) => {
    const read = vi.spyOn(api, "specRead").mockResolvedValue(detail({ summary: feature, ...over }));
    const { container } = await mount([feature]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-002-payments"]')!);
    });
    return { container, read };
  };
  const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

  it("is_offered_only_on_a_spec_kit_feature_and_opens_the_sheet_instead_of_sending", async () => {
    vi.spyOn(api, "specGrills").mockResolvedValue([]);
    const sheet = vi.spyOn(api, "clarifySheet").mockResolvedValue(SHEET);
    const run = vi.spyOn(api, "clarifyRun").mockResolvedValue("thread_1");
    const { container, read } = await open();
    await press("Clarify this spec");
    expect(sheet).toHaveBeenCalledWith("speckit:002-payments", undefined);
    expect(run).not.toHaveBeenCalled();
    const drawn = container.querySelector('[data-testid="clarify-sheet"]')!;
    expect(drawn.querySelector("pre")!.textContent).toBe(SHEET.prompt);
    for (const line of ["Claude", ...SHEET.lines]) expect(drawn.textContent).toContain(line);

    await press("Cancel");
    expect(container.querySelector('[data-testid="clarify-sheet"]')).toBeNull();
    expect(run).not.toHaveBeenCalled();

    await press("Clarify this spec");
    const before = read.mock.calls.length;
    await press("Send and start");
    expect(run.mock.calls).toEqual([["sheet-1"]]);
    expect(read.mock.calls.length).toBeGreaterThan(before);
    cleanup();

    vi.spyOn(api, "specRead").mockResolvedValue(detail({}));
    const own = await mount([summary()]);
    await act(async () => {
      fireEvent.click(own.container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    expect(own.container.querySelector('[data-testid="spec-detail"]')).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Clarify this spec" })).toBeNull();
  });

  it("says_why_it_did_not_start_and_offers_it_again", async () => {
    vi.spyOn(api, "specGrills").mockResolvedValue([]);
    vi.spyOn(api, "clarifySheet").mockResolvedValue(SHEET);
    vi.spyOn(api, "clarifyRun").mockRejectedValue(new Error("the profile changed"));
    await open();
    await press("Clarify this spec");
    await press("Send and start");
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain("Clarify did not start: the profile changed");
    expect(screen.getByRole("button", { name: "Clarify this spec" })).toBeTruthy();
  });

  it("draws_what_it_asked_as_open_questions_and_names_the_option_that_was_picked", async () => {
    vi.spyOn(api, "specGrills").mockResolvedValue([
      { task_id: null, task_key: "Clarify", assumed: [], raw: [{ key: "", text: "<b>prose</b>", note: null }], problem: null, filed: 0 },
    ]);
    const decision = { ...DECIDED, answer: "A: Visa", chosen_option: "A" };
    const held = detail({ summary: feature, questions: [{ ...ASKED, decision }] });
    const resolve = vi.spyOn(api, "questionResolve").mockResolvedValue({ decision, reread_problem: null, spec: held });
    const { container } = await open({ questions: [ASKED] });
    const row = container.querySelector(`[data-testid="spec-question-${ASKED.id}"]`)!;
    expect(row.textContent).toContain("Asked by a Clarify of this feature");
    expect(row.textContent).not.toMatch(/orbit|Grill|criterion/);
    const raw = container.querySelector('[data-testid="spec-grill-raw"]')!;
    expect(raw.textContent).toContain("the rest of the Clarify's answer, as written");
    expect(raw.querySelector("pre")!.textContent).toBe("<b>prose</b>");
    await press("A");
    await press("Resolve");
    expect(resolve).toHaveBeenCalledWith({
      source: "clarify", questionRef: ASKED.id, expectedProject: "/proj", shownSha256: "h-shown", chosenOption: "A", answer: "A: Visa",
    });
    expect(container.textContent).toContain("Still open; Save writes it into spec.md's Clarifications.");
    expect(container.querySelector('[data-testid="feature-save-answers"]')!.textContent).toBe("Save 1 answer to spec.md");
    // Answered once: a second option would be drawn as chosen and never saved.
    expect(screen.queryByRole("button", { name: "A" })).toBeNull();
  });

  it("counts_what_was_asked_on_the_features_row_while_another_spec_is_open", async () => {
    vi.spyOn(api, "specGrills").mockResolvedValue([]);
    const ends: (() => void)[] = [];
    vi.spyOn(api, "on").mockImplementation(async (event, handler) => {
      if (event === "board://handoff") ends.push(handler as () => void);
      return () => {};
    });
    vi.spyOn(api, "specRead").mockResolvedValue(detail({}));
    const { container } = await mount([summary(), feature]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    vi.spyOn(api, "specList").mockResolvedValue([summary(), { ...feature, open_questions: 4 }]);
    await act(async () => ends.forEach((end) => end()));
    expect(container.querySelector('[data-testid="spec-row-002-payments"]')!.textContent).toContain("4 open questions");
  });
});

describe("what a Grill left on a Spec (spec 018)", () => {
  const grill = (over: Partial<api.GrillView> = {}): api.GrillView => ({
    task_id: "task_1",
    task_key: "TERV-1",
    assumed: [],
    raw: [],
    problem: null,
    filed: 0,
    ...over,
  });
  const LOGS = {
    id: "grill:task_1:aa",
    question: "Should the cache log its hits?",
    option: "no",
    reason: "logging can be added later",
  };
  const RAISED: api.SpecQuestion = {
    id: "grill:task_1:bb",
    text: "Which cache?",
    resolution: null,
    resolved_at: null,
    source: "orbit",
    decision: null,
    asked: {
      task_key: "TERV-1",
      question: {
        changes: ["proof"],
        evidence: ["src/cache.rs:12"],
        options: [
          { label: "memory", description: "keep it in memory", consequences: "lost on restart" },
          { label: "disk", description: "<b>write</b> it out", consequences: "survives" },
        ],
        recommendation: "disk",
        recommendation_reason: "survives a restart",
      },
    },
  };

  it("the_assumed_section_lists_each_safe_default_with_its_reason_and_an_overturn_action", async () => {
    const read = vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 1, questions: [] }));
    const grills = vi.spyOn(api, "specGrills").mockResolvedValue([grill({ assumed: [LOGS] })]);
    const overturn = vi.spyOn(api, "grillOverturn").mockResolvedValue(undefined);
    const { container } = await mount([summary()]);
    fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    const row = await waitFor(() => {
      const found = container.querySelector('[data-testid="spec-assumed-row"]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(row.textContent).toContain(LOGS.question);
    expect(row.textContent).toContain(`The Grill of TERV-1 answered this itself: no. ${LOGS.reason}`);

    read.mockResolvedValue(detail({ task_count: 1, questions: [{ ...RAISED, text: LOGS.question }] }));
    grills.mockResolvedValue([grill()]);
    fireEvent.click(screen.getByRole("button", { name: `Overturn: ${LOGS.question}` }));
    // An id and never the text: the host reads the item from the Grill's own message.
    await waitFor(() => expect(overturn).toHaveBeenCalledWith("task_1", LOGS.id));
    await waitFor(() => expect(container.querySelector('[data-testid="spec-assumed"]')).toBeNull());
    expect(container.querySelector(`[data-testid="spec-question-${RAISED.id}"]`)).not.toBeNull();
  });

  it("a_question_a_grill_raised_names_the_grill_and_an_option_fills_the_box_as_text", async () => {
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 1, questions: [RAISED] }));
    vi.spyOn(api, "specGrills").mockResolvedValue([]);
    const resolve = vi.spyOn(api, "questionResolve").mockRejectedValue(new Error("stop here"));
    const { container } = await mount([summary()]);
    fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    const row = await waitFor(() => {
      const found = container.querySelector(`[data-testid="spec-question-${RAISED.id}"]`);
      expect(found).not.toBeNull();
      return found!;
    });
    for (const said of ["orbit", "Asked by the Grill of TERV-1", "It recommends disk", "src/cache.rs:12", "unmet criterion"]) {
      expect(row.textContent).toContain(said);
    }
    // The agent's markup is words.
    expect(row.querySelector("b")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "disk" }));
    const box = screen.getByLabelText("Resolution for: Which cache?") as HTMLInputElement;
    expect(box.value).toBe("disk: <b>write</b> it out");
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    await waitFor(() =>
      expect(resolve).toHaveBeenLastCalledWith(
        expect.objectContaining({ source: "orbit", questionRef: RAISED.id, chosenOption: "disk" }),
      ),
    );
    // Written over, it is the person's own answer and no option of the agent's.
    fireEvent.change(box, { target: { value: "neither" } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Resolve" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    await waitFor(() => expect(resolve).toHaveBeenCalledTimes(2));
    expect(resolve.mock.lastCall![0]).not.toHaveProperty("chosenOption");
  });

  it("draws_what_is_not_a_question_as_written_and_why_nothing_was_read", async () => {
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 2 }));
    vi.spyOn(api, "specGrills").mockResolvedValue([
      grill({ raw: [{ key: "", text: "It seems <i>fine</i>.", note: "not the JSON" }] }),
      grill({ task_id: "task_2", task_key: "TERV-2", problem: "Its Grill has not finished an answer." }),
    ]);
    const { container } = await mount([summary()]);
    fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    await waitFor(() => expect(container.querySelectorAll('[data-testid="spec-grill-raw"]')).toHaveLength(2));
    const [said, unread] = container.querySelectorAll('[data-testid="spec-grill-raw"]');
    expect(said!.querySelector("pre")!.textContent).toBe("It seems <i>fine</i>.");
    expect(unread!.textContent).toContain("has not finished an answer");
  });

  it("reads_the_spec_again_once_where_this_read_filed_a_question", async () => {
    const read = vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 1, questions: [] }));
    vi.spyOn(api, "specGrills")
      .mockImplementationOnce(async () => {
        read.mockResolvedValue(detail({ task_count: 1, questions: [RAISED] }));
        return [grill({ filed: 1 })];
      })
      .mockResolvedValue([grill()]);
    const { container } = await mount([summary()]);
    fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    await waitFor(() =>
      expect(container.querySelector(`[data-testid="spec-question-${RAISED.id}"]`)).not.toBeNull(),
    );
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("two_tasks_grills_that_ask_the_same_words_are_each_answered_here", async () => {
    const other = { ...RAISED, id: "grill:task_2:bb", asked: { ...RAISED.asked!, task_key: "TERV-2" } };
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 2, questions: [RAISED, other] }));
    vi.spyOn(api, "specGrills").mockResolvedValue([]);
    const { container } = await mount([summary()]);
    fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    await waitFor(() => expect(screen.getAllByLabelText("Resolution for: Which cache?")).toHaveLength(2));
  });

  it("a_grill_that_ends_while_its_spec_is_open_is_drawn_without_a_press", async () => {
    const heard: (() => void)[] = [];
    vi.spyOn(api, "on").mockImplementation(async (name, handler) => {
      if (name === "board://handoff") heard.push(handler as () => void);
      return () => undefined;
    });
    const read = vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 1, questions: [] }));
    vi.spyOn(api, "specGrills").mockResolvedValue([grill()]);
    const { container } = await mount([summary()]);
    fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    // The list's, and the open Spec's once it is read.
    await waitFor(() => expect(heard.length).toBeGreaterThan(1));
    expect(container.querySelector(`[data-testid="spec-question-${RAISED.id}"]`)).toBeNull();
    read.mockResolvedValue(detail({ task_count: 1, questions: [RAISED] }));
    act(() => heard.forEach((ends) => ends()));
    await waitFor(() =>
      expect(container.querySelector(`[data-testid="spec-question-${RAISED.id}"]`)).not.toBeNull(),
    );
  });
});
