/**
 * @vitest-environment jsdom
 *
 * The gaps the indication sweep closed.
 *
 * Spec 11.6 audits every asynchronous state transition in `ui/src` for whether the
 * interface says it is happening; `docs/INDICATION.md` is the list and this file is the
 * evidence for the rows it marks "fixed here". Each test is one of those rows and names
 * the failure it prevents, because a table of verdicts nothing re-runs decays into a
 * table of claims.
 *
 * The claims:
 *
 *  1. §6 — a runtime that reports a problem about itself has it drawn. `ThreadInfo`
 *     carried `diagnostics` across the IPC boundary into `api.ts` and no component ever
 *     read it, which is the field-plumbed-and-never-drawn shape §1 names — six bugs in
 *     a day, all of them a field nobody set or nobody read.
 *  2. §3 — a refused interrupt is reported. It was swallowed in both places that offer
 *     one, so the turn went on running and the person who stopped it was told nothing.
 *  3. §5 — a permission decision in flight says so instead of only greying six buttons.
 *  4. §3 — an unreadable policy list, an unreadable audit log and an unreadable history
 *     retention setting say they were not read, rather than drawing an empty state: a
 *     claim about a gate, a claim about an append-only record and a control that
 *     vanishes, none of which a failed read is evidence for.
 *  5. §6 — a Block whose output carried compiler warnings says so. `warning_count` was
 *     parsed, stored and returned by `blocks_query` beside `error_count`, and only the
 *     errors were ever drawn: a build that ended 0 with twelve warnings in it rendered
 *     identically to a clean one. Added by 20.1's re-run of the sweep against thirteen
 *     specs of newer code.
 *
 * §5's other row — the pane menu's dim Copy item — is in `terminal-select.dom.test.tsx`,
 * beside the rest of that menu's coverage and the real xterm buffer it needs.
 *
 * The Tauri boundary is the one thing that cannot be real in jsdom, so `api` is stood in
 * for; everything below it — the store's own actions, the real components — is not.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";
import { ApprovalSheet } from "./ApprovalSheet";
import { ContextInspector } from "./ContextInspector";
import { SettingsSurface } from "../surfaces/settings/SettingsSurface";
import { PromptsAbout } from "../surfaces/history/PromptsAbout";
import { PromptHistory } from "./PromptHistory";
import { BlocksPanel } from "./BlocksPanel";
import { runAction } from "../App";

const THREAD = "thr_ind";

/** One entry as `RuntimeDiagnostic` serialises it. */
function diagnostic(
  severity: api.Severity,
  message: string,
): api.ThreadInfo["diagnostics"][number] {
  return { severity, message, at: "2026-08-15T09:41:00Z" };
}

/** What `thread_info` answers for a live session, with only the fields under test set. */
function info(over: Partial<api.ThreadInfo> = {}): api.ThreadInfo {
  return {
    thread_id: THREAD,
    profile_id: "p1",
    runtime_id: "claude-code",
    running: true,
    accepts_input: true,
    turn_active: false,
    capabilities: null,
    permissions: null,
    metadata: { hook_runs: [], modes: [] },
    diagnostics: [],
    ...over,
  } as unknown as api.ThreadInfo;
}

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: THREAD,
    profileId: "p1",
    runtimeId: "claude-code",
    title: "rename the parser",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: info(),
    ...over,
  } as ThreadView;
}

/** A permission request in the shape `rules_pending` returns. */
function pendingRequest(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req-ind",
    action: "rm -rf build",
    kind: "command",
    cwd: "/tmp/project",
    host: "local",
    thread_id: null,
    actor: "claude",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: ["build/ is deleted"],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files under the project root.",
    interceptable: true,
    created_at: "2026-08-15T09:41:00Z",
    available_scopes: [{ scope: "once" }],
    ...over,
  };
}

/** One finished command in the shape `blocks_query` returns. */
function block(over: Partial<api.BlockSummary> = {}): api.BlockSummary {
  return {
    id: "blk_ind",
    pane_id: "pane_ind",
    thread_id: null,
    command: "cargo build",
    cwd: "/tmp/project",
    host: "local",
    project: "project",
    started_at: "2026-08-15T09:41:00Z",
    duration_ms: 4200,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 2048,
    output_truncated: false,
    git_branch: "v1",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "Finished dev [unoptimized + debuginfo] target(s)",
    ...over,
  };
}

/**
 * A promise a test resolves by hand.
 *
 * Every claim here is about the window *between* a click and its answer, which is
 * exactly the window a resolved mock has none of.
 */
function deferred<T>(): { promise: Promise<T>; settle: (value: T) => void } {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  vi.restoreAllMocks();
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    surface: "terminal",
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    agentsUnclassified: null,
    notices: [],
    pendingApprovals: [],
    deferredApprovalId: null,
    inspectorPin: null,
    inspectorOpen: true,
    inspectorForceClosed: false,
    stagedAttachments: [],
    queuedPrompts: {},
    // Blocks are a SQLite query and the running set is the live registry; both are
    // cleared here so a Block left by an earlier test cannot be read as this one's.
    blocks: [],
    runningBlocks: {},
  });
});

afterEach(cleanup);

describe("what the runtime says about itself", () => {
  it("a_runtime_diagnostic_reaches_the_reader_rather_than_only_the_ipc_boundary", async () => {
    // What `claude` writes to stderr, and what the adapter records when a protocol line
    // is too large to keep. Both are the runtime failing, not the user's code failing,
    // and both used to end at `api.ts`.
    vi.spyOn(api, "threadInfo").mockResolvedValue(
      info({
        diagnostics: [
          diagnostic("warning", "claude: MCP server 'github' exited with status 1"),
          diagnostic("error", "Discarded a 12 MB protocol line, which exceeds the 8 MB limit."),
        ],
      }),
    );
    useWorkspace.setState({
      activeThreadId: THREAD,
      threads: {
        [THREAD]: thread({
          info: info({
            diagnostics: [
              diagnostic("warning", "claude: MCP server 'github' exited with status 1"),
              diagnostic(
                "error",
                "Discarded a 12 MB protocol line, which exceeds the 8 MB limit.",
              ),
            ],
          }),
        }),
      },
    });

    const { getByTestId, getAllByTestId } = render(<ThreadPanel />);

    const rows = getAllByTestId("thread-diagnostic");
    expect(rows).toHaveLength(2);
    // The runtime's own words, verbatim. A summary composed here would be Tervin
    // paraphrasing a failure it does not understand.
    expect(getByTestId("thread-diagnostics").textContent).toContain(
      "claude: MCP server 'github' exited with status 1",
    );
    expect(getByTestId("thread-diagnostics").textContent).toContain(
      "Discarded a 12 MB protocol line, which exceeds the 8 MB limit.",
    );
    // Severity is carried through rather than flattened: an error and a warning about
    // the same session are not the same news.
    expect(rows[1]!.querySelector('[role="img"][aria-label="error"]')).not.toBeNull();
    expect(rows[0]!.querySelector('[role="img"][aria-label="warning"]')).not.toBeNull();
  });

  it("ordinary_runtime_chatter_is_counted_rather_than_drawn_as_a_problem", () => {
    // Codex forwards its whole stderr as `info`, which is a tracing log. Drawing each
    // line would bury the two severities that mean something — and colouring a tracing
    // line amber would report a healthy session as a broken one.
    useWorkspace.setState({
      activeThreadId: THREAD,
      threads: {
        [THREAD]: thread({
          info: info({
            diagnostics: [
              diagnostic("info", "codex: loading config from ~/.codex/config.toml"),
              diagnostic("info", "codex: using model gpt-5-codex"),
              diagnostic("warning", "3 line(s) from codex were not recognised."),
            ],
          }),
        }),
      },
    });
    vi.spyOn(api, "threadInfo").mockResolvedValue(info());

    const { getByTestId, getAllByTestId } = render(<ThreadPanel />);

    expect(getAllByTestId("thread-diagnostic")).toHaveLength(1);
    expect(getByTestId("thread-diagnostic").textContent).toContain(
      "3 line(s) from codex were not recognised.",
    );
    // Plural, and the count is the whole of what it claims: the lines exist, and
    // nothing here says any of them is a problem.
    expect(getByTestId("thread-diagnostics-quiet").textContent).toBe(
      "2 other lines from this runtime",
    );
  });

  it("says_how_many_problems_it_did_not_draw", () => {
    // The strip is bounded because it sits above the composer. Bounded is fine;
    // bounded and silent is the defect this whole sweep is about.
    const many = Array.from({ length: 7 }, (_, i) =>
      diagnostic("warning", `claude: hook ${i} failed`),
    );
    useWorkspace.setState({
      activeThreadId: THREAD,
      threads: { [THREAD]: thread({ info: info({ diagnostics: many }) }) },
    });
    vi.spyOn(api, "threadInfo").mockResolvedValue(info());

    const { getAllByTestId, getByTestId } = render(<ThreadPanel />);

    expect(getAllByTestId("thread-diagnostic")).toHaveLength(4);
    expect(getByTestId("thread-diagnostics-undrawn").textContent).toContain("3 more problems");
  });
});

describe("interrupting a turn", () => {
  it("a_refused_interrupt_is_reported_rather_than_leaving_the_turn_running_in_silence", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info());
    const interrupt = vi
      .spyOn(api, "threadInterrupt")
      .mockRejectedValue(new Error("no session with that id"));
    useWorkspace.setState({
      activeThreadId: THREAD,
      threads: { [THREAD]: thread() },
    });

    const { getByRole } = render(<ThreadPanel />);
    await act(async () => {
      fireEvent.click(getByRole("button", { name: "Interrupt" }));
    });

    expect(interrupt).toHaveBeenCalledWith(THREAD);
    // Two claims in the sentence, and both matter: the request failed, and — the part a
    // person needs in order to act — the turn is therefore still going.
    const notices = useWorkspace.getState().notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("was not interrupted");
    expect(notices[0]).toContain("still running");
    expect(notices[0]).toContain("no session with that id");
  });

  it("the_chord_reports_a_refused_interrupt_too_rather_than_only_the_button", async () => {
    // ⌘. is the second call site and had its own swallowed `catch`. It is the worse of
    // the two: a chord is pressed, released and believed, and nothing else corrects it
    // — an interrupt that never reached the runtime produces no event.
    const interrupt = vi
      .spyOn(api, "threadInterrupt")
      .mockRejectedValue(new Error("the agent is not answering"));
    useWorkspace.setState({ activeThreadId: THREAD, threads: { [THREAD]: thread() } });

    // Handled either way, because an unhandled `agent.stop` would send ⌘. to whatever
    // is running in the pane. That contract is `app.keys.dom.test.tsx`'s; what is
    // asserted here is that handling it does not mean swallowing its failure.
    expect(runAction("agent.stop", null)).toBe(true);
    await waitFor(() => expect(useWorkspace.getState().notices).toHaveLength(1));

    expect(interrupt).toHaveBeenCalledWith(THREAD);
    expect(useWorkspace.getState().notices[0]).toContain("still running");
    expect(useWorkspace.getState().notices[0]).toContain("the agent is not answering");
  });
});

describe("a permission decision in flight", () => {
  it("the_sheet_says_a_decision_is_being_recorded_instead_of_only_going_dead", async () => {
    const held = deferred<{ result: string; command: string }>();
    vi.spyOn(api, "rulesResolve").mockReturnValue(
      held.promise as ReturnType<typeof api.rulesResolve>,
    );
    vi.spyOn(api, "rulesPending").mockResolvedValue([]);
    useWorkspace.setState({ pendingApprovals: [pendingRequest()] });

    const { getByRole, getByTestId, queryByTestId } = render(<ApprovalSheet />);
    // Nothing before the click: a sheet that always claims to be working is as
    // uninformative as one that never does.
    expect(queryByTestId("approval-deciding")).toBeNull();

    // "Allow once" and "Don't run it" are the sheet's two decisions in the redesign's
    // words. Looked up by name and not by testid, because what this test is about is a
    // control a person can see going dim, and the name is what they read on it.
    fireEvent.click(getByRole("button", { name: "Allow once" }));

    // The window this test exists for. Six controls are dim and the decision is on the
    // wire; without the sentence the sheet is indistinguishable from one that has
    // stopped responding, at the moment somebody is waiting to learn whether an action
    // they were asked about is going ahead.
    await waitFor(() => expect(getByTestId("approval-deciding")).not.toBeNull());
    expect((getByRole("button", { name: "Don't run it" }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    await act(async () => {
      held.settle({ result: "approved", command: "rm -rf build" });
    });
  });

  it("the_inspector_card_says_the_same_thing_for_the_same_window", async () => {
    const held = deferred<{ result: string; command: string }>();
    vi.spyOn(api, "rulesResolve").mockReturnValue(
      held.promise as ReturnType<typeof api.rulesResolve>,
    );
    vi.spyOn(api, "rulesPending").mockResolvedValue([]);
    useWorkspace.setState({
      threads: { [THREAD]: thread() },
      activeThreadId: THREAD,
      pendingApprovals: [pendingRequest({ thread_id: THREAD })],
    });

    const { getByTestId, queryByTestId } = render(<ContextInspector />);
    expect(queryByTestId("inspector-deciding")).toBeNull();

    fireEvent.click(getByTestId("inspector-approve"));

    // The card offers two controls and both go dim together, so it has the same window
    // and needs the same sentence — the two renderings of one request must not disagree
    // about whether anything is happening.
    await waitFor(() => expect(getByTestId("inspector-deciding")).not.toBeNull());
    expect((getByTestId("inspector-deny") as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      held.settle({ result: "approved", command: "rm -rf build" });
    });
  });
});

describe("Tervin Rules in Settings", () => {
  /**
   * Settings, open on the Tervin Rules section, with the mount fetches flushed.
   *
   * One press. Tervin Rules is the body of the design's Policy section rather than a row
   * filed under another one: what an agent may run is the question Policy is named for,
   * and the disclosure level is drawn above it.
   */
  async function rulesSection() {
    const view = render(<SettingsSurface />);
    await act(async () => {});
    return view;
  }

  it("an_unreadable_policy_list_says_so_rather_than_reading_as_no_rules", async () => {
    vi.spyOn(api, "rulesList").mockRejectedValue(new Error("database is locked"));
    vi.spyOn(api, "auditRecent").mockResolvedValue([]);

    const view = await rulesSection();

    await waitFor(() => expect(view.getByTestId("rules-unread")).not.toBeNull());
    const said = view.getByTestId("rules-unread").textContent ?? "";
    expect(said).toContain("could not read its policy rules");
    // And it declines to make the claim the empty list would have made. What is in
    // force is the engine's business; this panel only failed to read a copy of it.
    expect(said).toContain("nothing about which rules are in force");
    expect(said).toContain("database is locked");
  });

  it("an_unreadable_audit_log_never_claims_nothing_was_recorded", async () => {
    vi.spyOn(api, "rulesList").mockResolvedValue([]);
    vi.spyOn(api, "auditRecent").mockRejectedValue(new Error("database is locked"));

    const view = await rulesSection();

    await waitFor(() => expect(view.getByTestId("audit-unread")).not.toBeNull());
    // The exact sentence that must not appear. "No audit entry" about a
    // record is a statement of fact, and a read that failed is no evidence
    // for it — this is the honesty rule at the smallest scale it operates at.
    expect(view.container.textContent).not.toContain("No audit entry");
    expect(view.getByTestId("audit-unread").textContent).toContain("could not read the audit log");
  });

  it("an_audit_log_not_read_yet_never_claims_nothing_was_recorded", async () => {
    vi.spyOn(api, "rulesList").mockResolvedValue([]);
    let answer!: (rows: api.AuditRecord[]) => void;
    vi.spyOn(api, "auditRecent").mockReturnValue(new Promise((done) => { answer = done; }));

    const view = await rulesSection();

    expect(view.container.textContent).not.toContain("No audit entry");
    expect(view.container.textContent).toContain("Reading the audit log");
    answer([]);
    await waitFor(() => expect(view.container.textContent).toContain("No audit entry"));
  });

  it("a_decision_that_could_not_be_saved_is_said_even_when_the_log_cannot_be_read", async () => {
    // #441. Said whether or not the log can be read: what kept it out may keep it shut.
    const row = (id: string, decision: string, unrecorded: string) => ({
      id,
      ts: "2026-12-10T10:00:00Z",
      thread_id: null,
      actor: "tervin",
      action: `rm -rf ${id}`,
      phase: "decided",
      decision,
      authority: "tervin",
      scope: null,
      risk: null,
      detail: null,
      unrecorded,
    });
    vi.spyOn(api, "rulesList").mockResolvedValue([]);
    vi.spyOn(api, "auditRecent").mockRejectedValue(new Error("no such table"));
    vi.spyOn(api, "auditUnrecorded").mockResolvedValue([
      row("lost", "allowed", "database is locked"),
    ]);

    const view = await rulesSection();

    const said = (await view.findByTestId("audit-unsaved")).textContent ?? "";
    expect(said).toContain("could not save these");
    expect(said).toContain("database is locked");
    expect(said).toContain("rm -rf lost");
    expect(view.getByTestId("audit-unread").textContent).toContain("no such table");
  });

  it("says_nothing_about_a_read_that_worked", async () => {
    // The other half. A panel that always carries a caveat teaches people to skip it.
    vi.spyOn(api, "rulesList").mockResolvedValue([]);
    vi.spyOn(api, "auditRecent").mockResolvedValue([]);

    const view = await rulesSection();

    await waitFor(() => expect(api.auditRecent).toHaveBeenCalled());
    expect(view.queryByTestId("rules-unread")).toBeNull();
    expect(view.queryByTestId("audit-unread")).toBeNull();
    expect(view.queryByTestId("audit-unsaved")).toBeNull();
    await waitFor(() => expect(view.container.textContent).toContain("No audit entry"));
  });
});

describe("controls that cannot act", () => {
  it("the_mode_picker_says_why_it_is_dead_rather_than_describing_a_mode_it_cannot_set", () => {
    // The picker is drawn for a Thread that has ended — a decision this file does not
    // relitigate; `LaunchPickers` above it explains why a control that vanishes is
    // worse. What it must not do is sit there dim carrying a sentence about how the
    // agent handles permissions, which reads as a working control that ignores clicks.
    const ended = info({ running: false, accepts_input: false });
    ended.metadata = {
      hook_runs: [],
      permission_mode: "acceptEdits",
      modes: [{ id: "acceptEdits", name: "Accept edits", description: "The agent applies edits without asking." }],
    } as unknown as api.SessionMetadata;
    vi.spyOn(api, "threadInfo").mockResolvedValue(ended);
    useWorkspace.setState({
      activeThreadId: THREAD,
      threads: { [THREAD]: thread({ state: "completed", info: ended }) },
    });

    const { getByLabelText, getByTestId } = render(<ThreadPanel />);

    const picker = getByLabelText("Mode") as HTMLSelectElement;
    expect(picker.disabled).toBe(true);
    // Names the state and the way forward, rather than the mode's own description.
    expect(picker.title).toContain("no running process");
    expect(picker.title).not.toContain("applies edits without asking");
    // And it is beside the control, not only in the `title`: a browser is not obliged
    // to open a tooltip over a disabled element, so a sentence living only there is one
    // the reader who needs it may never reach.
    expect(getByTestId("thread-mode-inert").textContent).toBe(
      "no running process to set it on",
    );
  });

  it("installing_shell_integration_says_it_is_installing_instead_of_only_going_dim", async () => {
    const held = deferred<Record<string, unknown>>();
    vi.spyOn(api, "shellIntegrationInstall").mockReturnValue(held.promise);
    vi.spyOn(api, "environment").mockResolvedValue({} as api.ShellEnvironment);
    useWorkspace.setState({
      environment: {
        aliases: { aliases: {}, functions: [], global_aliases: {}, shell: "zsh", notes: [], enumerated: true },
        integration: [
          {
            shell: "zsh",
            script_written: true,
            script_path: "/tmp/tervin.zsh",
            installed: false,
            rc_path: null,
            proposed_line: "source /tmp/tervin.zsh",
            mechanism: "rc_line",
          },
        ],
      } as unknown as api.ShellEnvironment,
    });

    const view = render(<SettingsSurface />);
    // Two presses: the shell-integration hook is none of the design's eight sections, so
    // it is a group under Advanced.
    fireEvent.click(view.getByTestId("settings-nav-shell"));

    const install = view.getByTestId("shell-install-zsh") as HTMLButtonElement;
    expect(install.textContent).toBe("Install");

    fireEvent.click(install);

    // The window: a subprocess writes to a file the user owns and the environment is
    // re-read. Long enough that a button which only dimmed read as a click that never
    // registered — and long enough to invite a second one at a half-written rc file.
    await waitFor(() =>
      expect((view.getByTestId("shell-install-zsh") as HTMLButtonElement).textContent).toBe(
        "Installing…",
      ),
    );
    expect((view.getByTestId("shell-install-zsh") as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      held.settle({});
    });
  });
});

describe("agent history retention", () => {
  it("both_retention_explanations_distinguish_saved_pane_output_from_command_output", async () => {
    vi.spyOn(api, "promptsSearch").mockResolvedValue([]);
    vi.spyOn(api, "historyRetention").mockResolvedValue({ days: 30, default_days: 30 });

    const history = render(<PromptHistory />);
    await history.findByText(
      "This covers agent history, saved pane output and the audit log. Commands, and the output " +
        "recorded in their blocks, are kept.",
    );
    history.unmount();

    const about = render(<PromptsAbout />);
    fireEvent.click(about.getByRole("button", { name: "About prompt history" }));
    const text = about.container.textContent;
    expect(text).toContain(
      "Commands, and the output recorded in their blocks, are kept.",
    );
    expect(text).toContain("the rest of the agent history, saved pane output and the audit log expire");
  });

  it("a_change_that_was_saved_and_then_failed_to_prune_shows_the_setting_in_force", async () => {
    vi.spyOn(api, "promptsSearch").mockResolvedValue([]);
    const read = vi.spyOn(api, "historyRetention").mockResolvedValue({ days: 0, default_days: 30 });
    vi.spyOn(api, "historySetRetention").mockImplementation(async () => {
      read.mockResolvedValue({ days: 7, default_days: 30 });
      throw new Error("database is locked");
    });

    const view = render(<PromptHistory />);
    const week = await view.findByRole("button", { name: "7d" });
    expect(week.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(week);

    await waitFor(() => expect(week.getAttribute("aria-pressed")).toBe("true"));
  });

  it("an_unreadable_retention_setting_says_so_rather_than_removing_the_control", async () => {
    // The row is the only place the retention period can be seen or changed, and it
    // used to be conditional on a read whose failure was swallowed — so the control,
    // the current value, and the sentence saying Blocks are not covered by it all went
    // away together, silently. A control that vanishes is a silent disabled control
    // minus the clue that it exists.
    vi.spyOn(api, "promptsSearch").mockResolvedValue([]);
    vi.spyOn(api, "historyRetention").mockRejectedValue(new Error("database is locked"));

    const view = render(<PromptHistory />);

    await waitFor(() => expect(view.getByTestId("history-retention-unread")).not.toBeNull());
    const said = view.getByTestId("history-retention-unread").textContent ?? "";
    // The distinction that decides whether a reader should worry.
    expect(said).toContain("could not read how long agent history is kept");
    expect(said).toContain("Nothing is deleted");
    expect(said).toContain("database is locked");
    // And the buttons are there with none marked: a value that cannot be read (#505) is
    // replaced by choosing one.
    for (const name of ["7d", "30d", "90d", "365d", "forever"]) {
      expect(view.getByRole("button", { name }).getAttribute("aria-pressed")).toBe("false");
    }
  });

  it("draws_the_control_and_no_caveat_when_the_setting_reads", async () => {
    vi.spyOn(api, "promptsSearch").mockResolvedValue([]);
    vi.spyOn(api, "historyRetention").mockResolvedValue({
      days: 30,
      default_days: 30,
    } as api.RetentionInfo);

    const view = render(<PromptHistory />);

    await waitFor(() => expect(view.getByRole("button", { name: "30d" })).not.toBeNull());
    expect(view.queryByTestId("history-retention-unread")).toBeNull();
    expect(view.getByRole("button", { name: "30d" }).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("what a finished command said about itself", () => {
  it("a_block_whose_output_carried_warnings_says_so_rather_than_looking_clean", () => {
    // `block-engine` counts errors and warnings out of the same parse, stores both, and
    // `blocks_query` returns both. The row drew the errors and had never drawn the
    // warnings — so this Block, which exited 0 with twelve compiler warnings in it, was
    // pixel-for-pixel a clean one.
    useWorkspace.setState({
      blocks: [
        block({
          id: "blk_warned",
          command: "cargo build",
          exit_code: 0,
          status: "succeeded",
          error_count: 0,
          warning_count: 12,
        }),
      ],
    });

    const view = render(<BlocksPanel />);

    // The count, not a word standing in for it: "23 passed, 1 failed", never "Almost
    // there!". Twelve is a different fact from one and the row says which.
    expect(view.getByTestId("block-warnings").textContent).toBe("12 warnings");
    // In the foreground ink and never red. The exit code beside this already says the
    // command succeeded, and a red chip on a Block that worked is the interface
    // contradicting the shell.
    expect(view.getByTestId("block-warnings").className).not.toContain("text-destructive");
    expect(view.queryByTestId("block-errors")).toBeNull();
  });

  it("errors_and_warnings_are_two_chips_rather_than_one_total", () => {
    // Folding them together would be Tervin summarising a severity the compiler was
    // explicit about, and "14 problems" is the one thing neither number means.
    useWorkspace.setState({
      blocks: [
        block({
          id: "blk_both",
          command: "cargo test",
          exit_code: 101,
          status: "failed",
          error_count: 2,
          warning_count: 12,
        }),
      ],
    });

    const view = render(<BlocksPanel />);

    expect(view.getByTestId("block-errors").textContent).toBe("2 errors");
    expect(view.getByTestId("block-warnings").textContent).toBe("12 warnings");
  });

  it("a_block_with_no_diagnostics_draws_neither_chip", () => {
    // "0 warnings" on every row is a column rather than an answer, and it would claim
    // that a parse Tervin ran over regex-matched output is exhaustive.
    useWorkspace.setState({
      blocks: [block({ id: "blk_clean", error_count: 0, warning_count: 0 })],
    });

    const view = render(<BlocksPanel />);

    expect(view.queryByTestId("block-warnings")).toBeNull();
    expect(view.queryByTestId("block-errors")).toBeNull();
  });

  it("a_block_with_a_single_warning_does_not_say_1_warnings", () => {
    // The copy rule, and the reason a change about warnings touched the errors chip:
    // that chip read "1 errors", and a new chip beside it could only copy that or
    // disagree with its neighbour on one row.
    useWorkspace.setState({
      blocks: [
        block({ id: "blk_one", error_count: 1, warning_count: 1, status: "failed" }),
      ],
    });

    const view = render(<BlocksPanel />);

    expect(view.getByTestId("block-warnings").textContent).toBe("1 warning");
    expect(view.getByTestId("block-errors").textContent).toBe("1 error");
  });
});

// Walked up from the working directory rather than taken from `import.meta.url`: this
// file runs in jsdom, where the module url is the dev server's
// `http://…/src/components/` and its pathname is not a path on disk. The walk is
// because the suite is run from both the repository root and `ui/`, and a fixed number
// of `..` is right for one of those and silently wrong for the other.
const REPO = (() => {
  let dir = process.cwd();
  for (let up = 0; up < 6; up += 1) {
    if (existsSync(join(dir, "docs", "INDICATION.md"))) return dir;
    dir = dirname(dir);
  }
  throw new Error(`no repository root above ${process.cwd()}`);
})();

/**
 * §7's ticker row and §8's refusal of a progress bar, which since spec 31 are one claim.
 *
 * No bar is drawn and none ever was, but the reason the document gave for that stopped
 * being true: a program speaking OSC 9;4 states a percentage about itself, so "nothing
 * Tervin runs can be asked how far through it is" is no longer the argument. What holds
 * the line now is whose claim the number is — a figure with the program named beside it
 * is the program's, and a filled track is Tervin's, drawn at Tervin's geometry and moving
 * under Tervin's hand with nothing on it saying whose count it was.
 *
 * `app.progress.dom.test.tsx` covers the number, from the event to the tab and the row.
 * Here is the half §8 asserts and that file does not: that no bar came with it.
 */
describe("a program that states its own progress", () => {
  /** A pane mid-command whose program has stated `progress` over OSC 9;4. */
  function running(progress: Pane["progress"]): void {
    useWorkspace.setState({
      panes: {
        pane_ind: {
          id: "pane_ind",
          title: "Shell",
          cwd: "/tmp/project",
          threadId: null,
          exited: false,
          exitCode: null,
          bell: false,
          ...(progress ? { progress } : {}),
        },
      },
      runningBlocks: {
        blk_live: {
          blockId: "blk_live",
          paneId: "pane_ind",
          command: "curl -O https://example.invalid/release.tar",
          startedAt: Date.now(),
        },
      },
    });
  }

  /**
   * Everything about an element that could encode a proportion: the inline style this
   * codebase sizes with, the classes a stylesheet could size from, the presentational
   * width attribute, and what jsdom computes out of all of it. Text is deliberately not
   * in here — the number is text, and text is the whole of the design.
   */
  function geometry(root: HTMLElement): string[] {
    return [...root.querySelectorAll("*")].map((el) =>
      [
        el.tagName,
        el.getAttribute("class") ?? "",
        el.getAttribute("style") ?? "",
        el.getAttribute("width") ?? "",
        getComputedStyle(el).width,
      ].join("|"),
    );
  }

  /** Every non-test source file under `dir`, recursively. */
  function sources(dir: string): string[] {
    const found: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) found.push(...sources(path));
      else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")) found.push(path);
    }
    return found;
  }

  it("draws_the_percentage_the_program_stated_and_names_the_program_as_its_source", () => {
    running({ state: "percent", percent: 42 });

    const view = render(<BlocksPanel />);

    expect(view.container.textContent).toContain("42%");
    // The attribution is the whole defence of showing the figure at all. Unattributed,
    // 42% on a row Tervin drew reads as Tervin's estimate of a command it is only
    // watching, and Tervin has no estimate of it.
    const attributed = [...view.container.querySelectorAll("[title]")]
      .map((el) => el.getAttribute("title") ?? "")
      .filter((title) => title.includes("42%"));
    expect(attributed).toEqual(["The program reports 42% done, by its own count"]);
  });

  it("draws_no_track_beside_the_number", () => {
    running({ state: "percent", percent: 93 });

    const view = render(<BlocksPanel />);

    // The two elements the platform provides are named as well as the role, so that "we
    // did not write a div" is no defence: `<progress>` is a bar without one.
    expect(view.container.querySelector('[role="progressbar"]')).toBeNull();
    expect(view.container.querySelector("progress, meter")).toBeNull();
    expect(view.container.querySelector("[aria-valuenow]")).toBeNull();
  });

  it("sizes_nothing_on_the_row_by_the_number_the_program_stated", () => {
    // A track needs no role to be one — a div at 93% width is a bar to everyone looking
    // at it — so the assertion is geometric. The same row at two figures has to lay out
    // identically, which a fill of any kind fails and a string of text passes.
    running({ state: "percent", percent: 7 });
    const low = render(<BlocksPanel />).container;
    const lowShape = geometry(low);
    const lowText = low.textContent ?? "";
    cleanup();

    running({ state: "percent", percent: 93 });
    const high = render(<BlocksPanel />).container;

    expect(lowShape).toEqual(geometry(high));
    // …while the number itself did move between the two, so a row that had stopped
    // drawing progress at all cannot pass the comparison above by having nothing left
    // to differ in.
    expect(lowText).toContain("7%");
    expect(high.textContent ?? "").toContain("93%");
  });

  it("no_component_outside_the_criteria_meter_renders_a_bar_element", () => {
    // §8's refusal is a claim about `ui/src` rather than about the one row the tests
    // above render. The scan is for the element and not for the feature: a bar drawn for
    // an agent turn, a background task or an updater download would be the same refusal
    // broken, and none of those would touch a Block's row.
    //
    // **One file is exempt, named with what it may write and why.** The exemption is per
    // pattern rather than per file, so it is not licensed to draw the thing the scan is
    // actually about. The Glow `Bar`, the acceptance-criteria meter, was the second until
    // phase 8 deleted the Glow library; nothing draws a criteria meter now.
    //
    // `Timeline` is a **scrub control**, and the attribute it needs is the one a
    // `role="slider"` cannot be without. What §8 refuses is a picture of how far work has
    // got, drawn by Tervin over something it is only watching. A playhead is the opposite
    // relationship: the number is a position *the reader set*, dragging it does not undo
    // anything, and what it changes is which moment of a recorded run the graph beside it
    // renders. Refusing the attribute here would leave the control unreachable from a
    // screen reader while changing nothing about the claim the document makes. It is
    // exempt from the current-value attribute alone; the progressbar role, `<progress>` and
    // `<meter>` would still fail there.
    const EXEMPT: Record<string, RegExp> = {
      "ui/src/design/tervin/Timeline.tsx": /aria-valuenow/g,
    };
    const bar = /role=["']progressbar|<progress[\s/>]|<meter[\s/>]|aria-valuenow/;

    /**
     * What is left of a line once everything its file is allowed to write is taken out.
     *
     * **Not "does the allowed pattern match this line", which was the first spelling and
     * exempted a whole line for one word in it.** `<div role="progressbar"
     * aria-valuenow={n} />` fits on one line, and under a per-line test the
     * `aria-valuenow` `Timeline` is allowed would have carried the progressbar role beside
     * it straight through. Removing the allowed matches and scanning the remainder is the
     * difference between an exemption for an attribute and an exemption for whatever a
     * line happens to contain.
     */
    const remainder = (line: string, allowed: RegExp | undefined): string =>
      allowed === undefined ? line : line.replace(allowed, "");

    const findings = (relative: string, text: string, allowed: RegExp | undefined): string[] =>
      text
        .split("\n")
        .flatMap((line, i) => (bar.test(remainder(line, allowed)) ? [`${relative}:${i + 1}`] : []));

    const offenders = sources(join(REPO, "ui", "src")).flatMap((file) => {
      const relative = file.slice(REPO.length + 1);
      return findings(relative, readFileSync(file, "utf8"), EXEMPT[relative]);
    });

    expect(
      offenders,
      "docs/INDICATION.md §8 refuses a progress bar over work in flight anywhere in the " +
        "interface, and the argument it makes is about whose claim a number is, not about " +
        "how the bar is built. Draw the figure with the producer named beside it instead.",
    ).toEqual([]);

    // The negative case, and it is the one the first spelling failed. A progressbar role on
    // the same line as the attribute `Timeline` is allowed is still a bar, and it is caught
    // by name rather than being carried through by the exemption beside it.
    expect(
      findings(
        "control.tsx",
        '<div role="progressbar" aria-valuenow={n} />\n<div aria-valuenow={n} />',
        EXEMPT["ui/src/design/tervin/Timeline.tsx"],
      ),
    ).toEqual(["control.tsx:1"]);

    // And each exemption is real rather than one for a file that stopped drawing what it
    // was written for: an exemption nothing exercises is how a refusal quietly loses its
    // scope.
    for (const [relative, allowed] of Object.entries(EXEMPT)) {
      // Asked as "did removing what this file may write change anything", not as
      // `allowed.test(...)`: these patterns carry the `g` flag so that `replace` takes every
      // match on a line, and a `g` regex's `test` advances its own `lastIndex` between
      // calls, which is a stateful answer to a question that should not have state in it.
      const text = readFileSync(join(REPO, relative), "utf8");
      expect(
        remainder(text, allowed) !== text,
        `${relative} is exempt from the scan above and writes nothing the exemption ` +
          `covers. Delete the entry, or restore the control it was written for.`,
      ).toBe(true);
    }
  });
});

/**
 * §5 claims to list *every* disabled control, so the count is asserted rather than
 * written down.
 *
 * The document says of this number and the store-action count that they are "kept
 * current rather than left as a snapshot, because §2 and §5 each claim to list *all* of
 * what they count and a table that has quietly stopped being complete is worse than one
 * that says so". That was a promise with nothing behind it, and it broke: spec 20.4 added
 * two `disabled={…}` sites to `SettingsPanel.tsx` — the chrome pair and the `Choice`
 * primitive they go through — and the table went on saying 37 and "All 37 are below"
 * while the tree held 39. Neither new control was silent, so nothing looked wrong; the
 * inventory had simply stopped being one.
 *
 * The grep is the document's own, from §1, run against the tree rather than paraphrased.
 */
describe("the disabled-control inventory", () => {
  /**
   * The directories the census covers.
   *
   * **`shell/` was outside it and that is how the inventory lost a control.** The scan read
   * `ui/src/components` alone, which was every component there was when it was written; the
   * v3 shell put seven of them under `ui/src/shell`, and the identity's three rows that
   * leave the window moved with them. Nothing failed: the count simply fell by one and the
   * table went on claiming to list everything. A census whose scope is where the code used
   * to live is a census that goes quiet exactly when the code moves.
   *
   * **`surfaces/` was outside it and it happened again, larger.** Phase 2c re-composed seven
   * surfaces into `ui/src/surfaces/`, and 2c's retirement task then deleted the components
   * they replaced: every disabled control on those surfaces left the census with the file it
   * had been counted in, and the ones drawn in its place had never been in it. The scope is
   * the three directories now, and it is a recursive walk rather than one `readdir` per
   * directory, because `surfaces/` is a folder per surface. A census that has to be widened
   * by hand every time a directory appears is the defect twice.
   *
   * `design/` is deliberately outside it. A primitive's `disabled` is a prop it was handed,
   * and the rule this section is about is that a *control on screen* says why it is dim;
   * counting a primitive here would be counting the mechanism as though it were a site.
   */
  const SCANNED = [
    join(REPO, "ui", "src", "components"),
    join(REPO, "ui", "src", "shell"),
    join(REPO, "ui", "src", "surfaces"),
  ];
  const INDICATION = join(REPO, "docs", "INDICATION.md");

  /** Every `disabled={…}` site the document's §1 grep would return, `file:line`. */
  function disabledSites(): string[] {
    const sites: string[] = [];
    const walk = (dir: string, where: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name),
      )) {
        const rel = `${where}/${entry.name}`;
        if (entry.isDirectory()) {
          walk(join(dir, entry.name), rel);
          continue;
        }
        if (!entry.name.endsWith(".tsx") || entry.name.includes(".test.")) continue;
        const lines = readFileSync(join(dir, entry.name), "utf8").split("\n");
        lines.forEach((line, i) => {
          if (line.includes("disabled={")) sites.push(`${rel}:${i + 1}`);
        });
      }
    };
    for (const dir of SCANNED) walk(dir, dir.slice(join(REPO, "ui", "src").length + 1));
    return sites;
  }

  it("has_a_row_in_the_document_for_every_disabled_control_in_the_tree", () => {
    const doc = readFileSync(INDICATION, "utf8");
    const sites = disabledSites();

    // Every place the number is printed: the summary in §1, §5's own restatement, and
    // §5's "All N are below", which is the sentence that actually claims completeness.
    const stated = [...doc.matchAll(/(\d+) `disabled=\{…\}` expressions/g)].map((m) =>
      Number(m[1]),
    );
    const all = [...doc.matchAll(/All (\d+) are below/g)].map((m) => Number(m[1]));

    // Each pattern is required to match, for the reason `design-doc.test.ts` gives about
    // its own: a reword that puts the claim out of reach would otherwise pass silently,
    // and a scan that reads nothing and reports nothing is the failure being fixed.
    expect(stated.length, "§1 and §5 no longer print a `disabled={…}` count").toBeGreaterThan(1);
    expect(all, "§5 no longer claims to list all of them").toHaveLength(1);

    const printed = [...stated, ...all];
    expect(
      printed,
      `docs/INDICATION.md §5 claims to list every disabled control. The tree has ` +
        `${sites.length}:\n  ${sites.join("\n  ")}\nUpdate the counts and add a row ` +
        `saying how the new one says it is dim, or the table is an inventory that has ` +
        `stopped inventorying.`,
    ).toEqual(printed.map(() => sites.length));
  });
});
