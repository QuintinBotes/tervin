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
 *     read it, which is the field-plumbed-and-never-drawn shape `HANDOFF.md` warns
 *     about — six bugs in a day, all of them a field nobody set or nobody read.
 *  2. §3 — a refused interrupt is reported. It was swallowed in both places that offer
 *     one, so the turn went on running and the person who stopped it was told nothing.
 *  3. §5 — a permission decision in flight says so instead of only greying six buttons.
 *  4. §3 — an unreadable policy list, an unreadable audit log and an unreadable history
 *     retention setting say they were not read, rather than drawing an empty state: a
 *     claim about a gate, a claim about an append-only record and a control that
 *     vanishes, none of which a failed read is evidence for.
 *
 * §5's other row — the pane menu's dim Copy item — is in `terminal-select.dom.test.tsx`,
 * beside the rest of that menu's coverage and the real xterm buffer it needs.
 *
 * The Tauri boundary is the one thing that cannot be real in jsdom, so `api` is stood in
 * for; everything below it — the store's own actions, the real components — is not.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";
import { ApprovalSheet } from "./ApprovalSheet";
import { ContextInspector } from "./ContextInspector";
import { SettingsPanel } from "./SettingsPanel";
import { PromptHistory } from "./PromptHistory";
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
    settingsOpen: true,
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
    expect(rows[1]!.querySelector(".dot-red")).not.toBeNull();
    expect(rows[0]!.querySelector(".dot-amber")).not.toBeNull();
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

    fireEvent.click(getByRole("button", { name: "Approve once" }));

    // The window this test exists for. Six controls are dim and the decision is on the
    // wire; without the sentence the sheet is indistinguishable from one that has
    // stopped responding, at the moment somebody is waiting to learn whether an action
    // they were asked about is going ahead.
    await waitFor(() => expect(getByTestId("approval-deciding")).not.toBeNull());
    expect((getByRole("button", { name: "Deny" }) as HTMLButtonElement).disabled).toBe(true);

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
  /** Settings, open on the Tervin Rules section, with the mount fetches flushed. */
  async function rulesSection() {
    const view = render(<SettingsPanel />);
    fireEvent.click(view.getByTestId("settings-nav-rules"));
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
    // The exact sentence that must not appear. "Nothing recorded yet" about an
    // append-only record is a statement of fact, and a read that failed is no evidence
    // for it — this is the honesty rule at the smallest scale it operates at.
    expect(view.container.textContent).not.toContain("Nothing recorded yet");
    expect(view.getByTestId("audit-unread").textContent).toContain("could not read the audit log");
  });

  it("says_nothing_about_a_read_that_worked", async () => {
    // The other half. A panel that always carries a caveat teaches people to skip it.
    vi.spyOn(api, "rulesList").mockResolvedValue([]);
    vi.spyOn(api, "auditRecent").mockResolvedValue([]);

    const view = await rulesSection();

    await waitFor(() => expect(api.auditRecent).toHaveBeenCalled());
    expect(view.queryByTestId("rules-unread")).toBeNull();
    expect(view.queryByTestId("audit-unread")).toBeNull();
    expect(view.container.textContent).toContain("Nothing recorded yet");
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

    const view = render(<SettingsPanel />);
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
    // The distinction that decides whether a reader should worry: this panel failed to
    // read the setting, which is not the setting failing.
    expect(said).toContain("could not read how long agent history is kept");
    expect(said).toContain("still in force");
    expect(said).toContain("database is locked");
    // And the retention buttons stay absent, because none of them can honestly show
    // which period is selected.
    expect(view.queryByRole("button", { name: "forever" })).toBeNull();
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
