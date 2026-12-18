/**
 * @vitest-environment jsdom
 *
 * The universal input decision, built: one composer, two explicit routes, and the
 * route moved by nothing but the user's own toggle. docs/UNIVERSAL-INPUT.md is the
 * decision; these are its testable clauses.
 *
 * Moved with the composer out of the Agents surface and under the well, where the pane a
 * fill lands in is the one directly above the box. Every claim is the one it was; what
 * changed is which surface has to be on screen for it, and the answer is now none.
 *
 * The claims here are about the wire and about the switch. Routed at the terminal,
 * what crosses `ptyWrite` is exactly the composer's text — through `writeToPane`, the
 * same single door every picker submits through — and never a carriage return or a
 * newline, so the Return is not one Tervin sends; what the shell does with typed text is
 * the user's own key bindings'. Several lines are refused whole rather than trimmed, because a newline written
 * to a pane runs the line before it. And the route itself never moves on the strength
 * of what is typed: no heuristic ships, so only a click on the control or ⌘I in the
 * composer moves it.
 *
 * The boundary asserted is the one call the product makes to the backend, which is
 * where every picker's byte claims are made in this suite; the PTY process itself is
 * absent here as in every jsdom lane, and the desktop lane under `tests/e2e` is where
 * a real shell sits behind that call.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../../app.harness";
import * as api from "../../lib/api";
import { NEW_THREAD_DRAFT, useWorkspace } from "../../lib/store";
import { paneObservability } from "../../components/TerminalPane";

/** The id the stubbed `ptySpawn` hands back, which is what `ptyWrite` must name. */
const BACKEND_PANE = "backend-pane-1";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

beforeAll(() => {
  installBrowserGaps();
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  feed = null;

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  // Rejected rather than resolved, so a misroute that reaches the agent path fails
  // this suite twice: the spy records the call, and the composer turns the rejection
  // into a visible notice.
  vi.spyOn(api, "threadStart").mockRejectedValue(new Error("no agent backend in this lane"));
  vi.spyOn(api, "threadSend").mockRejectedValue(new Error("no agent backend in this lane"));
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The workspace's only pane, by the id the UI made — which is what the store keys on. */
function activePaneId(): string {
  const paneId = Object.keys(useWorkspace.getState().panes)[0];
  if (!paneId) throw new Error("the workspace opened no pane");
  return paneId;
}

/** Every write that crossed the boundary, decoded — and the raw bytes beside it. */
function writes(): { target: string; bytes: Uint8Array; text: string }[] {
  const write = api.ptyWrite as unknown as ReturnType<typeof vi.fn>;
  return write.mock.calls.map((call) => ({
    target: call[0] as string,
    bytes: call[1] as Uint8Array,
    text: new TextDecoder().decode(call[1] as Uint8Array),
  }));
}

/**
 * Mount the workspace with its pane attached. The composer is under the well, so there
 * is no surface to switch to: that is the move this file records.
 *
 * The pane first: `writeToPane` answers only for a session a supervisor handed back, so a
 * fill claim made before the attach would be measuring an unreachable pane rather than
 * the route.
 */
async function openComposer(): Promise<RenderResult> {
  const view = await mountApp();
  await waitFor(() => expect(feed).not.toBeNull());
  await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
  // At rest the composer is one line; focusing it is what opens the route pair and the band.
  fireEvent.focus(view.container.querySelector('[data-testid="composer-box"]')!);
  return view;
}

/** The composer's textarea, never xterm's own hidden one. */
function composer(container: HTMLElement): HTMLTextAreaElement {
  const input = container.querySelector<HTMLTextAreaElement>('[data-testid="composer-box"]');
  if (!input) throw new Error("the Terminal surface rendered no composer");
  return input;
}

/** The primary button, whatever it currently claims pressing it does. */
function sendButton(container: HTMLElement): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>('[data-testid="composer-send"]');
  if (!button) throw new Error("the composer has no primary control");
  return button;
}

/**
 * One route option, read the way a screen reader reads it.
 *
 * The pair is a toggle group, so the state is `aria-pressed` on a button and the option is
 * found by its visible name. Scoped to the composer's own group: the dock draws one too.
 */
function routeButton(container: HTMLElement, route: "agent" | "terminal"): HTMLElement {
  const label = route === "agent" ? "Agent" : "Terminal";
  const button = [
    ...container.querySelectorAll<HTMLElement>('[data-testid="composer-route"] button'),
  ].find((option) => option.textContent === label);
  if (!button) throw new Error(`the composer has no visible ${route} route control`);
  return button;
}

/** Which destination the control claims, which must always be exactly one. */
function pressedRoute(container: HTMLElement): "agent" | "terminal" {
  const agent = routeButton(container, "agent").getAttribute("aria-pressed") === "true";
  const terminal = routeButton(container, "terminal").getAttribute("aria-pressed") === "true";
  if (agent === terminal) {
    throw new Error(`the route control claims ${agent ? "both destinations" : "neither destination"}`);
  }
  return agent ? "agent" : "terminal";
}

describe("one composer, two explicit routes", () => {
  it("a_line_routed_at_the_terminal_fills_the_prompt_and_never_carries_a_return", async () => {
    const { container } = await openComposer();

    fireEvent.click(routeButton(container, "terminal"));
    expect(pressedRoute(container)).toBe("terminal");
    // The button says what a click does before it is clicked. "Send" here would be a
    // claim about a wire this route stays off.
    expect(sendButton(container).textContent).toBe("Type into the pane");

    const box = composer(container);
    fireEvent.change(box, { target: { value: "echo hello from the composer" } });
    // ⌘⏎, the same keystroke the agent route sends with — the route control is what
    // changed its destination, not the hand movement.
    const { reachedTarget } = pressKey(box, "Enter", { meta: true });
    // Read by the composer itself, which the window handler deliberately declines.
    expect(reachedTarget).toBe(true);

    // The whole claim, byte by byte: the pane's own session, the text exactly as
    // written, and no `\r` or `\n` anywhere. That is what Tervin sent, and all this
    // asserts: the Return is the user's to send at the prompt the text was typed into.
    expect(writes()).toEqual([
      { target: BACKEND_PANE, bytes: expect.anything(), text: "echo hello from the composer" },
    ]);
    for (const byte of writes()[0]!.bytes) {
      expect(byte, "a fill carried a line ending").not.toBe(0x0d);
      expect(byte, "a fill carried a line ending").not.toBe(0x0a);
    }
    // Nothing went to any agent on the side.
    expect(api.threadStart).not.toHaveBeenCalled();
    expect(api.threadSend).not.toHaveBeenCalled();
    // The text moved to the pane, so the draft no longer holds it, and the prompt it
    // landed in is on screen: the composer is under the well, so the line the user must
    // read before consenting to it with Return is directly above the box they typed it
    // in. No surface changed, which is the half of this claim that moved.
    expect(useWorkspace.getState().composerDrafts[NEW_THREAD_DRAFT] ?? "").toBe("");
    expect(useWorkspace.getState().surface).toBe("terminal");
  });

  it("fills_the_pane_while_an_agent_call_is_still_in_flight_rather_than_going_dead", async () => {
    // The composer's `busy` flag is about one call to the host — `threadStart` spawning
    // an agent process, which is seconds — and the terminal route's button stays enabled
    // right through it, because a fill asks no runtime's permission and the predicate
    // says so. `send()` checked `busy` first anyway, so pressing that live button did
    // nothing, changed nothing and said nothing: the silent inert control DESIGN.md
    // rejects, reached by ⌘I during any agent start.
    const { container } = await openComposer();

    // Never settles, which is the only way to hold `busy` still enough to press
    // something during it.
    vi.mocked(api.threadStart).mockImplementation(() => new Promise(() => {}));

    const box = composer(container);
    fireEvent.change(box, { target: { value: "explain the OSC scanner" } });
    pressKey(box, "Enter", { meta: true });
    await waitFor(() => expect(api.threadStart).toHaveBeenCalled());

    // ⌘I, mid-start, and then the button as the user finds it: enabled.
    const flip = pressKey(box, "i", { meta: true });
    expect(flip.reachedTarget).toBe(true);
    expect(pressedRoute(container)).toBe("terminal");
    fireEvent.change(box, { target: { value: "ls -la" } });
    const send = sendButton(container);
    expect(send.textContent).toBe("Type into the pane");
    expect(send.disabled).toBe(false);

    fireEvent.click(send);

    // The claim is the bytes, not the absence of a complaint: an enabled control that
    // raised a notice instead of filling would be a different defect, not a fix.
    await waitFor(() =>
      expect(writes()).toEqual([
        { target: BACKEND_PANE, bytes: expect.anything(), text: "ls -la" },
      ]),
    );
    // And the agent call the flag belongs to was not disturbed: one start, still out.
    expect(api.threadStart).toHaveBeenCalledTimes(1);
  });

  it("the_route_never_moves_except_by_the_users_own_toggle", async () => {
    const { container } = await openComposer();
    const box = composer(container);

    // The rest position, stated by the control itself.
    expect(pressedRoute(container)).toBe("agent");

    // The most command-shaped text there is moves nothing: no heuristic ships, so
    // reading intent from the line is a capability the control does not have.
    fireEvent.change(box, { target: { value: "git push --force origin main" } });
    expect(pressedRoute(container)).toBe("agent");

    // ⌘I is the user's own toggle, and it is the composer that reads it — the
    // keystroke works exactly where the control is visible.
    const flip = pressKey(box, "i", { meta: true });
    expect(flip.reachedTarget).toBe(true);
    expect(pressedRoute(container)).toBe("terminal");

    // Prose does not move it back any more than a command moved it forward.
    fireEvent.change(box, { target: { value: "please explain what this repository does" } });
    expect(pressedRoute(container)).toBe("terminal");

    // The click is the other half of the same switch.
    fireEvent.click(routeButton(container, "agent"));
    expect(pressedRoute(container)).toBe("agent");

    // And through all of it, nothing crossed either wire: no bytes reached the pane,
    // no prompt reached an agent. Typing is typing.
    expect(writes()).toEqual([]);
    expect(api.threadStart).not.toHaveBeenCalled();
  });

  it("keeps_the_route_and_the_send_in_one_band_and_reserves_no_empty_row", async () => {
    // The composition the pair's own clause turns on, stated once so it is not rebuilt by
    // accident. The design's whole composer is 64px and one row; ours was four rows and
    // about two hundred, because it launches Threads and the design's prototype does not.
    // The shape the owner settled is two: the prompt, and one band under it.
    //
    // **This test used to require the isolation switch in the band and now requires it
    // out.** The claim it was written for — every control in the one band — was checked in
    // jsdom, which performs no layout, and photographed at 1440x900 in Glow the band was
    // three flex lines and 72px tall: the items measured 828 against a band of 696. The
    // design solves that by putting the isolation field on the status strip
    // (`Tervin.dc.html:266`) rather than by shrinking anything, and the strip is not this
    // surface's file. So the switch sits on the launch line below, beside the sentence
    // that states its consequence with the path in full, and what the band promises is the
    // design's own arrangement: the route at one end, the primary at the other, one row.
    //
    // **And nothing under the band is drawn empty.** Two sentences earned rows of their
    // own before this — the directory a send lands in, and the absence where an agent
    // profile would be — and neither may become a `title`, because a fact that exists only
    // in a tooltip is one a keyboard reader never reaches. What is refused is a row
    // standing there with nothing in it, which is what the assertion below measures.
    const { container } = await openComposer();

    const band = container.querySelector<HTMLElement>('[data-testid="composer-band"]');
    expect(band, "the composer drew no band").not.toBeNull();

    // The route and the primary, in the one element and at its two ends.
    for (const testid of ["composer-route", "composer-send"]) {
      const control = container.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
      expect(control, `the composer has no ${testid}`).not.toBeNull();
      expect(band!.contains(control!), `${testid} is outside the band`).toBe(true);
    }

    // The switch is found by the name a screen reader reads it by, because it draws no
    // text of its own. It is still on screen with the send — the capability did not move
    // into a menu — and it is on the line under the band rather than in it. Scoped to the
    // composer: the dock draws a switch of its own for auto-follow.
    const composerRoot = container.querySelector<HTMLElement>('[data-testid="composer"]')!;
    const share = composerRoot.querySelector<HTMLElement>('[role="switch"]');
    expect(share, "the composer drew no share switch").not.toBeNull();
    expect(band!.contains(share!), "the switch is back in the band").toBe(false);
    const launch = container.querySelector<HTMLElement>('[data-testid="composer-launch"]');
    expect(launch!.contains(share!)).toBe(true);
    // And its words travel with it: separated across two elements it is announced as
    // "switch, on" with nothing saying of what.
    expect(launch!.textContent).toContain("Share the project directory");

    // And the prompt is the row above rather than a member of the band.
    expect(band!.contains(composer(container))).toBe(false);

    /** Every element under the band, and whether it says anything. */
    const under = () => {
      const children = [...composerRoot.children] as HTMLElement[];
      return children.slice(children.indexOf(band!) + 1);
    };

    // On the agent route the launch line is the one line under the band, and it names a
    // directory rather than standing empty.
    expect(under().map((el) => el.getAttribute("data-testid"))).toEqual(["composer-launch"]);
    for (const line of under()) expect(line.textContent?.trim()).not.toBe("");

    // On the terminal route the destination has nothing to say and the whole line goes,
    // rather than leaving the row behind it — and with it the switch, because this send
    // fills a pane, starts nothing, and a switch that changes nothing about the press
    // beside it is the silent control the design system rejects.
    fireEvent.click(routeButton(container, "terminal"));
    expect(under().map((el) => el.getAttribute("data-testid"))).toEqual([
      "composer-route-note",
    ]);
    expect(composerRoot.querySelector('[role="switch"]')).toBeNull();
    for (const line of under()) expect(line.textContent?.trim()).not.toBe("");
  });

  it("keeps_the_pair_on_screen_with_the_box_whatever_the_route_and_whatever_is_typed", async () => {
    // The clause the rest of this file rests on and that nothing named: *no send happens
    // whose destination was not on screen*. It held only implicitly, as the thing every
    // other test here had to find the control in order to press. A pair that appeared on
    // hover, or only on the agent route, or only while a Thread was selected, would pass
    // every one of those and break the decision.
    const { container } = await openComposer();

    const both = () => [
      ...container.querySelectorAll<HTMLElement>('[data-testid="composer-route"] button'),
    ].map((option) => option.textContent);

    expect(both()).toEqual(["Agent", "Terminal"]);
    expect(pressedRoute(container)).toBe("agent");

    // On the other route.
    fireEvent.click(routeButton(container, "terminal"));
    expect(both()).toEqual(["Agent", "Terminal"]);

    // With text in the box, and with the box empty again.
    fireEvent.change(composer(container), { target: { value: "git status" } });
    expect(both()).toEqual(["Agent", "Terminal"]);
    fireEvent.change(composer(container), { target: { value: "" } });
    expect(both()).toEqual(["Agent", "Terminal"]);

    // And with a Thread selected, which is the state the panel drew a different composer
    // for. The group carries the name a screen reader reads it by throughout.
    await act(async () => {
      useWorkspace.setState({
        threads: {
          thr_one: {
            id: "thr_one",
            profileId: "p1",
            runtimeId: "claude-code",
            title: "a running Thread",
            state: "executing",
            events: [],
            capabilities: null,
            permissions: null,
            paneId: null,
            info: null,
          },
        },
        activeThreadId: "thr_one",
      });
    });
    expect(both()).toEqual(["Agent", "Terminal"]);
    expect(
      container.querySelector('[data-testid="composer-route"]')?.getAttribute("aria-label"),
    ).toBe("Send to");
  });

  it("several_lines_routed_at_the_terminal_are_refused_whole_and_send_nothing", async () => {
    const { container } = await openComposer();

    fireEvent.click(routeButton(container, "terminal"));
    const box = composer(container);
    // The second line is the payload a stripped or split newline would hand to the
    // shell: the first Return the pane sees would run it.
    fireEvent.change(box, { target: { value: "echo one\necho two" } });
    act(() => useWorkspace.setState({ notices: [] }));

    fireEvent.click(sendButton(container));

    // Refused whole: no bytes at all, not the first line, not the text minus its
    // newlines — and the refusal is said rather than left as a click that did nothing.
    expect(writes()).toEqual([]);
    expect(
      useWorkspace.getState().notices.some((notice) => notice.includes("nothing was filled")),
    ).toBe(true);
    // The user's text is still theirs to fix; a refusal that also cleared the box
    // would be a second decision nobody asked for.
    expect(composer(container).value).toBe("echo one\necho two");
  });
});
