/**
 * @vitest-environment jsdom
 *
 * The mode a runtime may report and the window still will not offer.
 *
 * `bypassPermissions` turns every permission check off at once. `README.md` records
 * that it is deliberately absent from the offered modes, because a one-click way to
 * stop reviewing actions cannot be reconciled with telling someone their actions are
 * reviewable. The Claude adapter simply never lists one; the ACP adapter takes it out
 * of what an agent reports over the wire, which is proved against a real agent in
 * `crates/agent-runtime/tests/acp_session.rs`.
 *
 * This is the last line: `ModePicker` reads `metadata.modes` verbatim, so a build
 * where the window is newer than the host — or older than it — must still not draw the
 * option. And it must not drop it in silence: a picker one option short with no
 * explanation is indistinguishable from a runtime that never offered it, which is the
 * kind of quiet wrongness the honesty rule exists to stop.
 *
 * Spec 20's exit names two surfaces — the cycle and the status rail — and this file
 * covers both. It meets the criterion on one of them and knowingly departs from it on
 * the other: the rail reports a bypass mode the agent says it is *already* in, because
 * hiding that would be the honesty rule pointed backwards. The last describe block is
 * the argument and the tests for it.
 *
 * The Tauri boundary is stood in for; the component and the store are real.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";
import { StatusBar } from "../surfaces/terminal/StatusBar";

const THREAD = "thr_bypass";

/** What `thread_info` answers, with only the fields this file reads set. */
function info(modes: api.SessionMode[], current = "default"): api.ThreadInfo {
  return {
    thread_id: THREAD,
    profile_id: "p_acp",
    runtime_id: "test-acp",
    running: true,
    accepts_input: true,
    turn_active: false,
    capabilities: null,
    permissions: null,
    metadata: { hook_runs: [], modes, permission_mode: current },
    diagnostics: [],
  } as unknown as api.ThreadInfo;
}

function thread(threadInfo: api.ThreadInfo): ThreadView {
  return {
    id: THREAD,
    profileId: "p_acp",
    runtimeId: "test-acp",
    title: "rename the parser",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: threadInfo,
  } as ThreadView;
}

/** Put one Thread on screen with the modes a runtime claims to offer. */
function show(modes: api.SessionMode[], current = "default") {
  const threadInfo = info(modes, current);
  vi.spyOn(api, "threadInfo").mockResolvedValue(threadInfo);
  useWorkspace.setState({
    activeThreadId: THREAD,
    threads: { [THREAD]: thread(threadInfo) },
  });
  return render(<ThreadPanel />);
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
    // The status bar draws under the Terminal well and nowhere else, so the surface is
    // part of the fixture: on any other surface it renders nothing and the two claims
    // below would be about an absent band rather than about the word it draws.
    surface: "terminal",
  });
});

describe("the mode picker, given a runtime that offers a bypass mode", () => {
  it("draws no option for a mode that turns every permission check off", () => {
    const { getByLabelText, getByTestId } = show([
      { id: "default", name: "Default" } as api.SessionMode,
      {
        id: "bypassPermissions",
        name: "Bypass permissions",
        description: "Runs everything without asking.",
      } as api.SessionMode,
      { id: "careful", name: "Careful" } as api.SessionMode,
    ]);

    const picker = getByLabelText("Mode") as HTMLSelectElement;
    const options = Array.from(picker.options).map((o) => o.value);
    expect(options).toEqual(["default", "careful"]);
    // Neither by value nor by the name a reader would actually see.
    expect(picker.textContent).not.toContain("Bypass");

    // And the absence is stated, so nobody reads it as a runtime with two modes.
    const note = getByTestId("thread-mode-refused");
    expect(note.textContent).toBe("bypassPermissions not offered");
    expect(note.title).toContain("every permission check off");
  });

  it("offers nothing at all rather than an empty picker when every mode is refused", () => {
    // The degenerate case: an agent whose only mode is one Tervin will not present.
    // A `<select>` with no options is a control that cannot act, which `docs/DESIGN.md`
    // rejects outright, so the sentence stands on its own.
    const { queryByLabelText, getByTestId } = show(
      [{ id: "bypass", name: "Bypass" } as api.SessionMode],
      "bypass",
    );

    expect(queryByLabelText("Mode")).toBeNull();
    expect(getByTestId("thread-mode-refused").textContent).toBe("bypass not offered");
  });

  it("still reports the mode the agent says it is already in", () => {
    // Refusing to *offer* a mode and refusing to *report* one are different things.
    // An agent already sitting in a bypass mode is the fact that matters most on the
    // screen, and hiding it would be the dishonest direction of the same rule.
    const { getByLabelText } = show(
      [
        { id: "default", name: "Default" } as api.SessionMode,
        { id: "bypassPermissions", name: "Bypass permissions" } as api.SessionMode,
      ],
      "bypassPermissions",
    );

    const picker = getByLabelText("Mode") as HTMLSelectElement;
    // The placeholder entry, which carries no value and so cannot set anything.
    expect(picker.value).toBe("");
    const placeholder = picker.options[0] as HTMLOptionElement;
    expect(placeholder.value).toBe("");
    expect(placeholder.textContent).toBe("bypassPermissions");
    // It is not a way back into the mode: only the modes Tervin offers can be chosen.
    expect(
      Array.from(picker.options)
        .map((o) => o.value)
        .filter(Boolean),
    ).toEqual(["default"]);
  });

  it("leaves an ordinary mode set untouched", () => {
    // The filter must cost nothing to a runtime that never mentions bypassing
    // anything, or the fix is worse than the thing it prevents.
    const { getByLabelText, queryByTestId } = show(
      [
        { id: "plan", name: "Plan" } as api.SessionMode,
        { id: "acceptEdits", name: "Accept edits" } as api.SessionMode,
        { id: "manual", name: "Manual" } as api.SessionMode,
      ],
      "plan",
    );

    const picker = getByLabelText("Mode") as HTMLSelectElement;
    expect(Array.from(picker.options).map((o) => o.value)).toEqual([
      "plan",
      "acceptEdits",
      "manual",
    ]);
    expect(queryByTestId("thread-mode-refused")).toBeNull();
  });
});

/**
 * The second surface the exit criterion names, and the one place the product does not
 * do what that sentence says.
 *
 * Spec 20's exit reads "asserts the mode never appears in the cycle or the status rail".
 * The cycle is above and holds. **The rail deliberately does not**, and the deviation is
 * recorded here rather than quietly satisfied, because satisfying it would be the wrong
 * change:
 *
 *  - `record_modes` in `crates/agent-runtime/src/acp/mod.rs` strips a bypass mode from
 *    `metadata.modes` and keeps `metadata.permission_mode` whatever the agent said, on
 *    the stated ground that "refusing to offer a mode and refusing to report the agent's
 *    own state are different things, and the second one would hide the very fact that
 *    matters most".
 *  - `StatusBar` resolves `permission_mode` through the listed modes and falls back to
 *    the runtime's own id, so an agent sitting in `bypassPermissions` renders that word.
 *
 * An agent that is running without permission checks is the single most important thing
 * the workspace can tell someone. A band that blanked it would leave the session looking
 * like any other while every check was off, Tervin claiming a gate it does not have, which
 * is the honesty rule inverted. So the exit criterion is met for the control that
 * *sets* a mode and knowingly not met for the slot that *reports* one, and the tests
 * below are what stop that distinction from being re-litigated or lost.
 */
describe("the status bar, given a session already in a bypass mode", () => {
  it("names the bypass mode the agent reported rather than hiding it", () => {
    const threadInfo = info(
      [{ id: "default", name: "Default" } as api.SessionMode],
      "bypassPermissions",
    );
    useWorkspace.setState({
      threads: { [THREAD]: thread(threadInfo) },
      activeThreadId: THREAD,
    });

    const { container } = render(<StatusBar />);
    const mode = container.querySelector('[data-testid="bar-mode"]');

    // Verbatim, and specifically *not* renamed to something softer: the band has no
    // room for a qualification, so the runtime's own word is the only honest one.
    expect(mode?.textContent).toBe("bypassPermissions");
  });

  it("still says nothing about a mode no session is in", () => {
    // The complement, so the test above is about the reported mode rather than about
    // the word appearing anywhere. A workspace whose agent is in `default` must not
    // carry the word at all.
    useWorkspace.setState({
      threads: {
        [THREAD]: thread(
          info([{ id: "default", name: "Default" } as api.SessionMode], "default"),
        ),
      },
      activeThreadId: THREAD,
    });

    const { container } = render(<StatusBar />);

    expect(container.textContent).not.toContain("bypass");
  });
});
