/**
 * @vitest-environment jsdom
 *
 * The zellij rows: who gets them, and what stands between one and the session.
 *
 * These are the only palette rows that *act*. Every other row fills a prompt, opens a
 * surface or opens a pane, and `palette.git.dom.test.tsx` asserts that on the bytes. A
 * zellij pane has no prompt for a line to land on — what is on screen is zellij, and a
 * `zellij action` is an argv on a socket — so the consent moves to Tervin Rules, and
 * these tests are about that gate holding.
 *
 * **A row is offered only where it means something.** The session is read off the pane's
 * own launch spec: `session_manager::resolve` builds `zellij attach <name> --create`,
 * which is what `zellij_attach_creates_the_session_if_it_is_gone` pins on the Rust side,
 * and `zellijSessionOf` is the one place the window reads it back. A row drawn for a
 * pane running anything else would be an action aimed at whatever session was attached
 * last. The cost of reading it there rather than guessing is that a `zellij attach` a
 * person typed at a prompt gets no rows — that pane has no launch spec — which is why
 * the capability note names the route and not the state.
 *
 * **A denial denies, and that is the claim the slice exists to make.** Not "the gate
 * ran": `api.zellijAction` is the only way anything reaches the session, so the
 * assertion is that it was never called. Four ways for the answer to be no are held
 * here, because each is a different branch of `runZellijVerb` and any of them failing
 * open sends an argv to somebody's session: a policy `deny`, a request answered Deny in
 * the sheet, an *edited* command the sheet offers and a verb cannot honour, and a word
 * from the host this build has no case for.
 *
 * **An answer given where this window cannot see it still arrives.** A request held for
 * approval can be answered from the macOS banner or the menu-bar Deck, which come back
 * on `rules://resolved` rather than through `resolveApproval` — so the last test drives
 * that event and asserts the row it was blocking actually runs. It did not, for a while:
 * the wait settled on nothing and the verb was silently dropped.
 *
 * **What ran is what was gated.** The line comes back from the host, rendered from the
 * argv it will run (`session_manager::zellij::command_line`), and the palette hands that
 * exact string to `rules_evaluate` and the same verb to `zellij_action`. Nothing here
 * composes a command line, which is why there is nothing to drift.
 *
 * The wire format has a test on each side of the boundary. Here: the objects the window
 * sends. In Rust: `the_json_the_window_sends_is_the_verb_the_host_runs`, which decodes
 * exactly these. Nothing in the tree crosses that boundary — the arrangement
 * `ipc.registered.test.ts` describes, and the reason both halves are written down.
 *
 * Everything is real except the Tauri boundary: the real palette inside the real `App`,
 * the real store with its real approval machinery, the real approval sheet, and the api
 * module spied on so what crossed can be read back exactly.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
  type RenderResult,
} from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { paneObservability } from "./TerminalPane";

/** The session every test here acts on. */
const SESSION = "dev";

/**
 * What `session_manager::resolve` builds for a zellij attach.
 *
 * Not invented for this test: this is the argv `MultiplexerSession::to_launch` writes,
 * and `zellij_attach_creates_the_session_if_it_is_gone` asserts that exact vector against
 * the real resolver. It has to be the exact vector rather than "`--create` is in there":
 * `zellijSessionOf` reads `args[1]` as the session name, so a reorder to
 * `["attach", "--create", "dev"]` would leave a looser Rust assertion green, leave this
 * file green — it holds its own copy of the shape — and remove every zellij row from the
 * product with nothing failing.
 */
const ZELLIJ_SPEC: api.LaunchSpec = {
  program: "zellij",
  args: ["attach", SESSION, "--create"],
  cwd: null,
  env: [],
  description: `Attach to zellij session ${SESSION}`,
};

/** The tabs the session reports, as `query-tab-names` writes them: one per line. */
const TABS = ["shell", "build"];

/** How many requests this file has raised, so each one gets an id of its own. */
let requests = 0;

/**
 * A permission request as the rules engine raises one for a command a person ran.
 *
 * The id is unique per request rather than a constant, and that is not tidiness: a
 * `waitForApproval` subscription outlives the test that made it when the test fails
 * before its answer arrives, and two tests sharing an id means the second one's answer
 * settles the first one's wait — which sent a verb no test asked for and reported the
 * failure against the wrong test.
 */
function request(action: string): api.ApprovalRequest {
  return {
    id: `req_zellij_${(requests += 1)}`,
    action,
    kind: "command",
    cwd: "/tmp/project",
    host: "local",
    thread_id: null,
    actor: "user",
    risk: {
      level: "moderate",
      categories: ["process"],
      reasons: ["Runs a process outside Tervin."],
      side_effects: [],
      matched_rule: null,
      // True, and it is the whole difference between this route and `command_inspect`:
      // Tervin decides whether the argv is sent, so a denial here denies.
      enforceable: true,
    },
    reason: "Runs a process outside Tervin.",
    interceptable: true,
    created_at: "2026-08-20T10:00:00+02:00",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  };
}

/** Everything `connections` answers with; none of it is this file's question. */
const CONNECTIONS: api.Connections = {
  shells: [],
  ssh_hosts: [],
  ssh_warnings: [],
  multiplexers: [],
  serial: [],
  wsl: [],
  tmux_control_mode: { level: "unknown" },
  zellij: { level: "unknown" },
};

/** A palette row as it is drawn: the category column, the label, and any hint. */
function paletteRows(
  view: RenderResult,
): { category: string; label: string; hint: string | null }[] {
  return view.queryAllByTestId("palette-result").map((row) => {
    const spans = [...row.querySelectorAll("span")];
    return {
      category: spans[0]?.textContent ?? "",
      label: spans[1]?.textContent ?? "",
      hint: spans.length === 3 ? (spans[2]!.textContent ?? "") : null,
    };
  });
}

/** Open the palette and type, the way somebody looking for a row by name does. */
function search(view: RenderResult, query: string): void {
  act(() => useWorkspace.getState().setPalette(true));
  fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
}

/** Wait for the row with this label, naming what was drawn instead when it never comes. */
async function rowLabelled(view: RenderResult, label: string): Promise<void> {
  await waitFor(() => {
    if (!paletteRows(view).some((row) => row.label === label)) {
      throw new Error(
        `no row labelled “${label}”; the palette drew ` +
          paletteRows(view)
            .map((r) => `${r.category}: ${r.label}`)
            .join(" | "),
      );
    }
  });
}

/** Press the row with this label, which is what a person does with the mouse. */
function press(view: RenderResult, label: string): void {
  const row = view
    .queryAllByTestId("palette-result")
    .find((element) => [...element.querySelectorAll("span")][1]?.textContent === label);
  if (!row) throw new Error(`no row labelled “${label}” to press`);
  fireEvent.click(row);
}

/**
 * Mount the workspace with a zellij pane focused, the way opening the session does.
 *
 * Through `openConnection` rather than by writing a pane into the store, so the pane is
 * built by the code that builds one — `connectionPane`, from the host's own launch spec.
 */
async function workspaceAttachedToZellij(): Promise<RenderResult> {
  const view = await mountApp();
  const first = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!first) throw new Error("the workspace opened with no pane");
  await waitFor(() => expect(paneObservability(first)).toEqual({ kind: "observed" }));

  await act(async () => {
    await useWorkspace
      .getState()
      .openConnection({ kind: "multiplexer", program: "zellij", session: SESSION }, "zellij · dev");
  });
  await waitFor(() =>
    expect(
      Object.values(useWorkspace.getState().panes).some((pane) => pane.program === "zellij"),
    ).toBe(true),
  );
  return view;
}

/** Every notice on the rail, as one string, for asserting what was said. */
function noticeText(): string {
  return useWorkspace.getState().notices.join("\n");
}

/**
 * Every handler the window subscribed, by event name.
 *
 * Real subscriptions rather than a stub returning nothing, because one test here is
 * about an event: an approval answered from the macOS banner arrives on
 * `rules://resolved` and never touches `resolveApproval`, so the only way to drive that
 * path is to deliver the event the host would have sent.
 */
let listeners: Map<string, Set<(payload: unknown) => void>>;

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  useWorkspace.setState({ layouts: null, connections: null });

  vi.spyOn(api, "connectionLaunchSpec").mockResolvedValue(ZELLIJ_SPEC);
  vi.spyOn(api, "connections").mockResolvedValue(CONNECTIONS);
  vi.spyOn(api, "sshKeyStatus").mockResolvedValue([]);
  vi.spyOn(api, "gitBranches").mockResolvedValue([]);
  vi.spyOn(api, "gitLog").mockResolvedValue([]);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
  vi.spyOn(api, "pathComplete").mockResolvedValue([]);
  vi.spyOn(api, "workspaceList").mockResolvedValue([]);
  vi.spyOn(api, "workspaceLoad").mockResolvedValue(null);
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
  listeners = new Map();
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  // The host renders the line from the argv it will run. Spelled out here rather than
  // computed, so a test that expects it is not agreeing with itself about the shape.
  vi.spyOn(api, "zellijActionLine").mockImplementation((session, verb) => {
    const args =
      verb.kind === "new_tab"
        ? ["new-tab", ...(verb.name === null ? [] : ["--name", verb.name])]
        : verb.kind === "new_pane"
          ? ["new-pane"]
          : verb.kind === "rename_tab"
            ? ["rename-tab", verb.name]
            : ["go-to-tab-name", verb.name];
    return Promise.resolve(`zellij --session ${session} action ${args.join(" ")}`);
  });
  vi.spyOn(api, "zellijQueryTabs").mockResolvedValue(TABS);
  vi.spyOn(api, "zellijAction").mockResolvedValue("");
  vi.spyOn(api, "rulesEvaluate").mockResolvedValue({
    decision: { decision: "allow", reason: "Allowed by policy." },
    expansion: null,
  });
  vi.spyOn(api, "rulesPending").mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the zellij rows", () => {
  it("are_offered_only_while_the_focused_pane_is_attached_to_a_session", async () => {
    const view = await mountApp();
    const shellPane = useWorkspace.getState().tabs[0]!.activePaneId!;
    await waitFor(() => expect(paneObservability(shellPane)).toEqual({ kind: "observed" }));

    // A shell pane. Nothing about zellij is offered, and the read that would name the
    // tabs is not made either — a palette that asked the zellij server about a pane
    // running `zsh` would be a round trip per opening for a row it cannot draw.
    search(view, "zellij");
    await waitFor(() => expect(api.gitBranches).toHaveBeenCalled());
    expect(paletteRows(view).filter((row) => row.label.startsWith("zellij:"))).toEqual([]);
    expect(api.zellijQueryTabs).not.toHaveBeenCalled();
    act(() => useWorkspace.getState().setPalette(false));

    // The same window, one pane later.
    await act(async () => {
      await useWorkspace
        .getState()
        .openConnection(
          { kind: "multiplexer", program: "zellij", session: SESSION },
          "zellij · dev",
        );
    });

    search(view, "zellij");
    // **Wait for a row the tab query produces, not one the palette draws by itself.**
    // `New tab`, `New pane` and `Rename tab` are static and arrive with the palette; the
    // two `Go to tab` rows exist only once `zellijQueryTabs` has resolved and the list has
    // re-rendered. Waiting for the static row and reading straight after is a race, and it
    // is one this machine wins and a CI runner does not: the first Linux run of this suite
    // read the three static rows and expected five.
    await rowLabelled(view, "zellij: Go to tab build");
    const offered = paletteRows(view).filter((row) => row.label.startsWith("zellij:"));
    expect(offered.map((row) => row.label).sort()).toEqual([
      "zellij: Go to tab build",
      "zellij: Go to tab shell",
      "zellij: New pane",
      "zellij: New tab",
      "zellij: Rename tab",
    ]);
    // Every row names the session it acts on. "New tab" alone does not say where.
    expect(offered.every((row) => row.hint === `session ${SESSION}`)).toBe(true);
    expect(api.zellijQueryTabs).toHaveBeenCalledWith(SESSION);

    // The pane's client exits. The session may well still be running under zellij's own
    // server — sessions outlive their clients — but this pane is no longer a view of it,
    // and a row saying "this session" would be claiming an attachment that ended.
    const zellijPane = Object.values(useWorkspace.getState().panes).find(
      (pane) => pane.program === "zellij",
    )!;
    act(() => useWorkspace.getState().markPaneExited(zellijPane.id, 0));
    search(view, "zellij");
    await waitFor(() =>
      expect(paletteRows(view).filter((row) => row.label.startsWith("zellij:"))).toEqual([]),
    );
  });

  it("a_denied_zellij_action_never_reaches_the_host", async () => {
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: {
        decision: "deny",
        reason: "This workspace does not allow starting processes from the palette.",
      },
      expansion: null,
    });
    const view = await workspaceAttachedToZellij();

    search(view, "zellij new tab");
    await rowLabelled(view, "zellij: New tab");
    press(view, "zellij: New tab");

    // The gate was asked about the host's own rendering of the argv, in the pane's
    // directory, as the user — `trigger` is null because a person pressed the row.
    await waitFor(() => expect(api.rulesEvaluate).toHaveBeenCalled());
    const [line, cwd, trigger] = vi.mocked(api.rulesEvaluate).mock.calls[0]!;
    expect(line).toBe(`zellij --session ${SESSION} action new-tab`);
    expect(trigger).toBeNull();
    // The directory is the zellij pane's own, so a rule scoped to a directory is matched
    // against the place the action was taken from rather than wherever the window was
    // started. Read off the pane rather than restated, since that is the claim.
    const attached = Object.values(useWorkspace.getState().panes).find(
      (pane) => pane.program === "zellij",
    )!;
    expect(cwd).toBe(attached.cwd);

    // The claim. Not "the gate ran": nothing reached the session, because the one call
    // that could have reached it was never made.
    await waitFor(() => expect(noticeText()).toContain("This workspace does not allow"));
    expect(api.zellijAction).not.toHaveBeenCalled();
    // And the refusal names the command it refused, so the rail is not a shrug.
    expect(noticeText()).toContain(`zellij --session ${SESSION} action new-tab`);
  });

  it("a_request_answered_with_deny_sends_nothing_to_the_session", async () => {
    const pending = request(`zellij --session ${SESSION} action new-pane`);
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: { decision: "require_approval", request: pending },
      expansion: null,
    });
    // What the engine's pending set answers once the request is in it. Without this read
    // the sheet never mounts, and the wait would be a wait on a question nobody was
    // shown.
    vi.mocked(api.rulesPending).mockResolvedValue([pending]);
    vi.spyOn(api, "rulesResolve").mockResolvedValue({ result: "denied", command: null });

    const view = await workspaceAttachedToZellij();
    search(view, "zellij new pane");
    await rowLabelled(view, "zellij: New pane");
    press(view, "zellij: New pane");

    // The question reaches a person, with the command on it — the whole line, which is
    // the same string the gate was given.
    const sheet = await waitFor(() => view.getByTestId("approval-sheet"));
    expect(within(sheet).getByTestId("approval-action").textContent).toContain(
      `zellij --session ${SESSION} action new-pane`,
    );
    expect(api.zellijAction).not.toHaveBeenCalled();

    fireEvent.click(within(sheet).getByText("Don't run it"));

    await waitFor(() => expect(api.rulesResolve).toHaveBeenCalled());
    await waitFor(() => expect(noticeText()).toContain("was denied"));
    expect(api.zellijAction).not.toHaveBeenCalled();
  });

  it("an_allowed_action_carries_exactly_the_verb_the_gate_was_shown_a_line_for", async () => {
    const view = await workspaceAttachedToZellij();

    search(view, "zellij go to tab build");
    await rowLabelled(view, "zellij: Go to tab build");
    press(view, "zellij: Go to tab build");

    await waitFor(() => expect(api.zellijAction).toHaveBeenCalled());
    const [session, verb] = vi.mocked(api.zellijAction).mock.calls[0]!;
    expect(session).toBe(SESSION);
    expect(verb).toEqual({ kind: "go_to_tab_name", name: "build" });

    // One action, one gate, and the same verb on both sides of it: the line the rules
    // engine was asked about was rendered from this verb by the host, so nothing was
    // approved that differs from what ran.
    expect(api.rulesEvaluate).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.rulesEvaluate).mock.calls[0]![0]).toBe(
      `zellij --session ${SESSION} action go-to-tab-name build`,
    );
    expect(vi.mocked(api.zellijActionLine).mock.calls[0]![1]).toEqual(verb);
    expect(noticeText()).not.toContain("did not run");
  });

  it("renaming_a_tab_asks_for_the_name_in_the_palette_and_sends_it_as_one_argument", async () => {
    const view = await workspaceAttachedToZellij();

    search(view, "zellij rename");
    await rowLabelled(view, "zellij: Rename tab");
    press(view, "zellij: Rename tab");

    // The palette stays open with the question in it: there is nowhere else to type a
    // name, and a second overlay would take the keyboard from the one that has it.
    expect(useWorkspace.getState().paletteOpen).toBe(true);
    const asking = view.getByTestId("palette-ask");
    expect(asking.textContent).toContain(`zellij session ${SESSION}`);
    // An empty box sends nothing, and says so rather than declining in silence.
    expect(asking.textContent).toContain("Nothing is sent while the box is empty");
    fireEvent.keyDown(view.getByTestId("palette-input"), { key: "Enter" });
    expect(api.zellijActionLine).not.toHaveBeenCalled();

    const input = view.getByTestId("palette-input");
    fireEvent.change(input, { target: { value: "run all tests" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(api.zellijAction).toHaveBeenCalled());
    // A name with spaces in it is one argument, and it is one argument in the line the
    // gate read as well — the quoting is the host's, from the same argv.
    expect(vi.mocked(api.zellijAction).mock.calls[0]![1]).toEqual({
      kind: "rename_tab",
      name: "run all tests",
    });
    expect(useWorkspace.getState().paletteOpen).toBe(false);
  });

  it("an_edited_command_line_is_refused_by_name_and_sends_nothing", async () => {
    const pending = request(`zellij --session ${SESSION} action new-pane`);
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: { decision: "require_approval", request: pending },
      expansion: null,
    });
    vi.mocked(api.rulesPending).mockResolvedValue([pending]);
    // What the host answers when the sheet's "Run edited command" is pressed: the
    // decision is not an approval of the request, it is a request to gate a different
    // line. Every other caller in the product can honour that by re-evaluating the new
    // text; this one cannot, because what it sends is an argv built from a verb.
    vi.spyOn(api, "rulesResolve").mockResolvedValue({
      result: "re_evaluate",
      command: `zellij --session ${SESSION} action new-tab --name mine`,
    });

    const view = await workspaceAttachedToZellij();
    search(view, "zellij new pane");
    await rowLabelled(view, "zellij: New pane");
    press(view, "zellij: New pane");

    const sheet = await waitFor(() => view.getByTestId("approval-sheet"));
    // The sheet's command box is editable, which is what makes this branch reachable at
    // all: a person can type over the line and press the button that appears.
    fireEvent.change(within(sheet).getByTestId("approval-action"), {
      target: { value: `zellij --session ${SESSION} action new-tab --name mine` },
    });
    fireEvent.click(within(sheet).getByText("Run edited command"));

    await waitFor(() => expect(noticeText()).toContain("The edited command was not run"));
    // The claim. Not "it noticed": the edited line was not run, and neither was the
    // original — answering "run this instead" by running the other one is the failure
    // this branch exists to refuse, and it is worse than doing nothing.
    expect(api.zellijAction).not.toHaveBeenCalled();
    // And the refusal says which line it declined to send, so the rail is not a shrug.
    expect(noticeText()).toContain(`zellij --session ${SESSION} action new-pane`);
  });

  it("an_answer_this_build_has_no_case_for_sends_nothing_to_the_session", async () => {
    const pending = request(`zellij --session ${SESSION} action new-tab`);
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: { decision: "require_approval", request: pending },
      expansion: null,
    });
    vi.mocked(api.rulesPending).mockResolvedValue([pending]);
    // `unknown` is the rules engine's own word for a request it is not holding — one
    // answered somewhere else first, or an engine whose pending set was rebuilt. It is
    // neither an approval nor a denial, and `UNCONFIRMED` and `UNAVAILABLE` land in the
    // same branch. Read as an approval, any of them would send an argv nobody agreed to.
    vi.spyOn(api, "rulesResolve").mockResolvedValue({ result: "unknown", command: null });

    const view = await workspaceAttachedToZellij();
    search(view, "zellij new tab");
    await rowLabelled(view, "zellij: New tab");
    press(view, "zellij: New tab");

    const sheet = await waitFor(() => view.getByTestId("approval-sheet"));
    fireEvent.click(within(sheet).getByText("Allow once"));

    await waitFor(() => expect(noticeText()).toContain("“unknown”"));
    expect(api.zellijAction).not.toHaveBeenCalled();
    // The word is the host's, carried through rather than translated. A build that
    // mapped an unrecognised word onto one it knows would be recording a guess as an
    // answer somebody gave.
    expect(noticeText()).toContain("not an answer this build can act on");
  });

  it("a_verb_approved_from_the_notification_banner_still_reaches_the_session", async () => {
    const pending = request(`zellij --session ${SESSION} action new-pane`);
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: { decision: "require_approval", request: pending },
      expansion: null,
    });
    vi.mocked(api.rulesPending).mockResolvedValue([pending]);

    const view = await workspaceAttachedToZellij();
    search(view, "zellij new pane");
    await rowLabelled(view, "zellij: New pane");
    press(view, "zellij: New pane");

    await waitFor(() => view.getByTestId("approval-sheet"));
    expect(api.zellijAction).not.toHaveBeenCalled();

    // Answered on the banner, or in the menu-bar Deck — neither of which is this window,
    // so `rules_resolve` was called by the host and the only thing that comes back here
    // is this event. `resolveApproval` never runs on this path, and for a while that
    // meant the waiting row simply never fired: the verb was dropped, nothing was said,
    // and the subscription stayed attached.
    vi.mocked(api.rulesPending).mockResolvedValue([]);
    await emit(api.APPROVAL_RESOLVED_EVENT, {
      requestId: pending.id,
      result: "approved",
      command: pending.action,
      notice: null,
    } satisfies api.ApprovalResolved);

    await waitFor(() => expect(api.zellijAction).toHaveBeenCalled());
    expect(vi.mocked(api.zellijAction).mock.calls[0]![1]).toEqual({ kind: "new_pane" });
    // And the question is off the screen, because the host's set no longer holds it.
    expect(view.queryByTestId("approval-sheet")).toBeNull();
  });

  it("nothing_is_sent_when_the_line_the_gate_would_read_cannot_be_worked_out", async () => {
    // The host is what renders the line, so a failure there is a failure to know what
    // would run. Carrying on would mean gating one description of an action and
    // performing another; the honest end is that nothing was sent and the rail says so.
    vi.mocked(api.zellijActionLine).mockRejectedValue(new Error("the host did not answer"));
    const view = await workspaceAttachedToZellij();

    search(view, "zellij new tab");
    await rowLabelled(view, "zellij: New tab");
    press(view, "zellij: New tab");

    await waitFor(() => expect(noticeText()).toContain("did not run it"));
    expect(api.rulesEvaluate).not.toHaveBeenCalled();
    expect(api.zellijAction).not.toHaveBeenCalled();
  });
});
