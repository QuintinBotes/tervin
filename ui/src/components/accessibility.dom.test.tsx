/**
 * @vitest-environment jsdom
 *
 * What VoiceOver can reach in the workspace, and what the system motion setting removes.
 *
 * `18-macos-integration.md` 18.6 asks for two things, and they are checked in two
 * different ways here because only one of them is observable in this lane.
 *
 * **Reachability is observable.** Every claim below about names, roles, live regions and
 * focus order is measured on the real mounted workspace: accessible names come from
 * Testing Library's role queries, which run the accessible-name algorithm rather than
 * reading `textContent`, so a control named only by an `aria-label` and one named only
 * by its own text are both found, and a control named by neither fails.
 *
 * **Motion is not.** jsdom evaluates a media query only when its text is `all` or
 * `screen` (`MediaList-impl.js:128`), so no `prefers-reduced-motion` block is ever part
 * of a computed style here — and `getComputedStyle(el).transitionDuration` answers `0s`
 * for every element in the document whatever the stylesheet says, verified before this
 * file was written. An assertion that "no element reports a duration above the floor"
 * would therefore pass against a stylesheet with the reduce block deleted, which makes
 * it worse than no test. What is asserted instead is the pair that actually decides the
 * outcome in a browser: the shipped `base.css` declares the floor for every element with
 * `!important` under the real media query, and nothing in the workspace declares motion
 * that could outrank it — no `!important` motion after that block in any stylesheet the
 * mounted workspace loads, none in an inline style, and no Web Animations call from
 * JavaScript. The painted frame belongs to spec 22's screenshots, where it can be seen.
 *
 * The wider accessibility pass is spec 20's. This file covers the half 18.6 names: the
 * workspace chrome around the terminal, and the system reduced-motion setting.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import type * as api from "../lib/api";
import { useWorkspace, type Surface, type ThreadView } from "../lib/store";

/** Every surface the bar switches between, which is every place a control can be. */
const SURFACES: Surface[] = ["terminal", "plan", "agents", "review", "history"];

/**
 * The shipped stylesheet, found from the working directory.
 *
 * The same two candidates `topbar.dom.test.tsx` tries, and for the same reason: jsdom
 * rewrites `import.meta.url`, and vitest's root is `ui/` while the command is normally
 * run from the repository root.
 */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/**
 * The roles a person operates, which is the set that has to answer to a name.
 *
 * Static text needs none — it is read where it sits — and a decorative element needs
 * one least of all. What must never be nameless is something that can be pressed,
 * typed into or chosen from: "button" announced with no name is a control a screen
 * reader user can find and cannot identify.
 */
const OPERABLE_ROLES = [
  "button",
  "checkbox",
  "combobox",
  "link",
  "radio",
  "slider",
  "spinbutton",
  "switch",
  "textbox",
];

/** Enough of an element to find it in the source when a test names it. */
function describeElement(el: Element): string {
  const testid = el.getAttribute("data-testid");
  return [
    el.tagName.toLowerCase(),
    testid ? `[data-testid="${testid}"]` : null,
    el.className ? `.${String(el.className).split(/\s+/).join(".")}` : null,
  ]
    .filter(Boolean)
    .join("");
}

/**
 * Every operable element inside `scope` that answers to no name.
 *
 * The difference of two role queries rather than a name computed here: the query with a
 * `name` option runs the accessible-name algorithm, and re-implementing that in a test
 * would measure this file rather than the workspace.
 */
function unnamedControls(scope: HTMLElement): string[] {
  const nameless: string[] = [];
  for (const role of OPERABLE_ROLES) {
    const all = within(scope).queryAllByRole(role);
    // A letter or a digit, not merely a non-blank string: the tab strip's close control
    // is a `✕`, the profile menu's disclosure is a `▾`, and a name made only of those
    // is announced as the symbol's own dictionary entry — "multiplication x" — which
    // identifies nothing. This is the check that catches a glyph standing in for a word.
    const named = new Set(within(scope).queryAllByRole(role, { name: /[\p{L}\p{N}]/u }));
    for (const el of all) {
      if (!named.has(el)) nameless.push(`${role} ${describeElement(el)}`);
    }
  }
  return nameless;
}

/** A region of the shell, by the role and name it is meant to carry. */
function namedRegion(role: string, name: string): HTMLElement {
  const found = within(document.body).queryAllByRole(role, { name });
  if (found.length !== 1) {
    throw new Error(`expected exactly one ${role} named "${name}", found ${found.length}`);
  }
  return found[0]!;
}

/** A Thread as the store holds one, stopped and waiting on the user. */
function waitingThread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_waiting",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "rename the migration",
    state: "waiting_for_permission",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/** A running task, so the Deck's background group is on screen too. */
function task(over: Partial<api.Task> = {}): api.Task {
  return {
    id: "tsk_1",
    kind: "project_index",
    title: "Index /Users/dev/proj",
    state: "running",
    started_at: new Date().toISOString(),
    ...over,
  };
}

/**
 * A permission request waiting on an answer, in the shape `rules_pending` returns.
 *
 * Interceptable, so the sheet draws its full set of decisions — the case with the most
 * controls in it is the one where an unreachable control costs the most.
 */
function pendingRequest(): api.ApprovalRequest {
  return {
    id: "req-1",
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
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  };
}

/** A repository with `changed` tracked files modified, so the Review badge is drawn. */
function repo(changed: number): api.RepoStatus {
  return {
    root: "/Users/dev/Projects/tervin",
    branch: "v1",
    head_sha: "3f2ad19",
    detached: false,
    upstream: "origin/v1",
    ahead: 1,
    behind: 0,
    files: Array.from({ length: changed }, (_, i) => ({
      path: `crates/tervin-core/src/f${i}.rs`,
      original_path: null,
      stage: "unstaged" as const,
      index_change: null,
      worktree_change: "modified" as const,
    })),
    dirty: changed > 0,
    operation_in_progress: null,
  };
}

/** The workspace with something in every zone that has a control in it. */
function fillTheWorkspace(): void {
  act(() => {
    useWorkspace.setState({
      threads: {
        thr_waiting: waitingThread(),
        // A second Thread that is working rather than waiting, so both counts the bar
        // draws are non-zero: the waiting chip and the Agents badge are different
        // derivations and a workspace with one Thread in it exercises only one.
        thr_working: waitingThread({
          id: "thr_working",
          title: "run the migration",
          state: "editing",
        }),
      },
      activeThreadId: "thr_waiting",
      tasks: [task()],
      gitStatus: repo(3),
      notices: ["The directory dialog was refused, so no project was opened."],
    });
    useWorkspace.getState().setSurface("agents");
  });
}

beforeAll(() => {
  installBrowserGaps();
  // Two more of the gaps `installBrowserGaps` documents: jsdom lays nothing out, so it
  // implements neither. The Thread timeline scrolls itself to the newest event on
  // mount, which is a real behaviour with nowhere to happen here.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  // Wide enough that the Agents surface keeps both columns: a narrow window puts the
  // Deck behind a button, and a control that is not drawn cannot be measured.
  setWindowWidth(1400);
  const sheet = document.createElement("style");
  sheet.textContent = baseCss();
  document.head.append(sheet);

  // The preference this slice is about, answered the way a Mac with Reduce motion on
  // would answer it. Nothing in the app reads it today — the mechanism is the media
  // query in `base.css`, not a branch in JavaScript — and that is exactly why it is
  // installed: the claims below are made *under* the preference, so a future component
  // that decided to animate after asking would be measured with the answer it will get.
  const base = window.matchMedia;
  (window as unknown as { matchMedia: typeof window.matchMedia }).matchMedia = (
    query: string,
  ) => {
    const answer = base(query);
    return {
      ...answer,
      media: query,
      matches: query.includes("prefers-reduced-motion: reduce"),
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    } as MediaQueryList;
  };
});

beforeEach(resetWorkspace);

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("what a screen reader can reach in the workspace", () => {
  it("every_control_in_the_workspace_chrome_answers_to_a_name", async () => {
    await mountApp();
    fillTheWorkspace();

    // Zone by zone rather than over the document, so a failure names the region that
    // grew the nameless control rather than only the control. The surface area is
    // walked once per surface: only one is in the DOM's flow at a time — the others are
    // `display: none` or unmounted — so a single pass would measure whichever surface
    // happened to be on screen and report the rest as clean.
    for (const surface of SURFACES) {
      act(() => useWorkspace.getState().setSurface(surface));
      const zones: [string, HTMLElement][] = [
        ["the command bar", namedRegion("banner", "Command bar")],
        ["the notice rail", namedRegion("log", "Notices")],
        [`the ${surface} surface`, namedRegion("main", "Surface")],
        ["the status rail", namedRegion("contentinfo", "Workspace status")],
      ];
      for (const [zone, scope] of zones) {
        expect({ surface, zone, nameless: unnamedControls(scope) }).toEqual({
          surface,
          zone,
          nameless: [],
        });
      }
    }
  });

  it("the_rotor_finds_the_deck_and_the_thread_by_name", async () => {
    await mountApp();
    fillTheWorkspace();

    // Headings are how VoiceOver's rotor moves through a long surface. The Deck's
    // groups say what each run of rows is, and the Thread says which Thread the panel
    // on the right is about — which is the question the surface exists to answer.
    const headings = within(document.body)
      .queryAllByRole("heading")
      .map((h) => h.textContent);
    expect(headings).toContain("Waiting on you · 1");
    expect(headings).toContain("Background · 1");
    expect(headings).toContain("rename the migration");

    // And the timeline is reachable as a place rather than as a run of unnamed rows.
    expect(namedRegion("region", "Thread timeline")).toBeTruthy();
  });

  it("a_waiting_agent_is_announced_and_not_only_drawn", async () => {
    const { queryByTestId } = await mountApp();

    // Present before there is anything to say. A live region that arrives together
    // with its first sentence is a new node rather than a change, and nothing was
    // watching it yet.
    const region = queryByTestId("waiting-announcement");
    expect(region).not.toBeNull();
    expect(region!.getAttribute("aria-live")).toBe("polite");
    expect(region!.getAttribute("role")).toBe("status");
    expect(region!.textContent).toBe("");
    // And it is not a second copy of the chip on screen: the chip is still absent
    // while nothing is waiting.
    expect(queryByTestId("waiting-chip")).toBeNull();

    act(() => useWorkspace.setState({ threads: { thr_waiting: waitingThread() } }));

    // The same sentence in both, because they are one derivation. A region saying a
    // different number from the chip beside it would leave no way to tell which one
    // the workspace means.
    expect(queryByTestId("waiting-announcement")!.textContent).toBe("1 agent waiting on you");
    expect(queryByTestId("waiting-chip")!.textContent).toBe("1 agent waiting on you");

    act(() => useWorkspace.setState({ threads: {} }));
    expect(queryByTestId("waiting-announcement")!.textContent).toBe("");
  });

  it("the_notice_rail_is_a_live_region_that_was_already_being_watched", async () => {
    const { queryByTestId } = await mountApp();

    // Startup with no backend behind it raises notices of its own, and this claim is
    // about the empty rail: it has to be in the document *before* the first sentence
    // arrives, which is precisely the state a rail rendered on demand never has.
    act(() => useWorkspace.setState({ notices: [] }));

    const rail = queryByTestId("notice-rail");
    expect(rail).not.toBeNull();
    // `log`, not `status`: the rail is appended to, and `status` carries an implicit
    // `aria-atomic`, which would re-read every notice on screen for each new one.
    expect(rail!.getAttribute("role")).toBe("log");
    expect(rail!.getAttribute("aria-live")).toBe("polite");
    expect(rail!.querySelectorAll('[data-testid="notice"]')).toHaveLength(0);

    act(() => useWorkspace.getState().pushNotice("No pane is focused, so there is none to close."));

    // Inside the region that was already there, which is what makes it an announcement.
    const notices = queryByTestId("notice-rail")!.querySelectorAll('[data-testid="notice"]');
    expect(notices).toHaveLength(1);
    expect(notices[0]!.textContent).toContain("No pane is focused");
  });

  it("the_screen_reader_switch_turns_on_the_terminals_own_live_region", async () => {
    // The setting existed in the model and applied to xterm, and no control in the
    // product wrote it — a capability that was there and unreachable, which is the same
    // defect as a control that does nothing, pointing the other way. Driven through the
    // real control in Settings rather than through the store, because the store was
    // never the missing half.
    await mountApp();
    expect(document.querySelector(".xterm-accessibility")).toBeNull();

    act(() => useWorkspace.getState().setSettings(true));
    const toggle = document.querySelector<HTMLInputElement>('[data-testid="screen-reader-mode"]');
    expect(toggle).not.toBeNull();
    act(() => toggle!.click());

    expect(useWorkspace.getState().appearance.screenReaderMode).toBe(true);
    // xterm's own accessibility buffer, which is the thing the switch is for: a live
    // region holding the lines the grid drew. Asserted on the terminal that is actually
    // running in this workspace rather than on the option that was set on it.
    const buffer = document.querySelector(".xterm-accessibility");
    expect(buffer).not.toBeNull();
  });

  it("the_surface_badges_say_what_they_count_rather_than_only_how_many", async () => {
    await mountApp();
    fillTheWorkspace();

    const bar = namedRegion("banner", "Command bar");
    const named = (name: string) => within(bar).queryAllByRole("button", { name });
    // "Review, 3 changed files" rather than "Review 3", which is a number next to a
    // word and could be anything. The tooltip and the name come from one derivation,
    // so a pointer and a screen reader are told the same thing.
    expect(named("Review, 3 changed files")).toHaveLength(1);
    expect(named("Agents, 1 Thread running now")).toHaveLength(1);
    // And a surface with nothing to count is named by its label alone: no Thread here
    // has proposed a plan, so the Plan button carries no number to explain.
    expect(named("Plan")).toHaveLength(1);
  });
});

describe("the approval sheet under the keyboard", () => {
  beforeEach(() => {
    act(() => useWorkspace.setState({ pendingApprovals: [pendingRequest()] }));
  });

  /** Everything in the sheet the keyboard can land on, in the order Tab walks them. */
  function ring(): HTMLElement[] {
    const sheet = document.querySelector<HTMLElement>('[data-testid="approval-sheet"]');
    if (!sheet) throw new Error("the approval sheet is not on screen");
    return Array.from(
      sheet.querySelectorAll<HTMLElement>("button, textarea, input, select, [tabindex]"),
    ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex >= 0);
  }

  function tab(shift = false): void {
    const sheet = document.querySelector<HTMLElement>('[data-testid="approval-sheet"]')!;
    act(() => {
      sheet.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: shift,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  }

  it("the_tab_order_reaches_the_action_then_deny_then_approve", async () => {
    await mountApp();

    const names = ring().map((el) => el.getAttribute("data-testid") ?? el.textContent);
    // The action first, because it is the thing being decided about and it is editable;
    // then the refusal; then the approvals, widest scope last. Asserted as an order
    // rather than as a membership test: a sheet where Approve came before the command
    // it approves would pass a "reaches every control" check and still read wrong.
    const action = names.indexOf("approval-action");
    const deny = names.indexOf("Deny");
    const approve = names.indexOf("Approve once");
    expect(action).toBeGreaterThanOrEqual(0);
    expect(deny).toBeGreaterThan(action);
    expect(approve).toBeGreaterThan(deny);
  });

  it("tab_does_not_walk_out_of_the_sheet_into_the_terminal_underneath", async () => {
    await mountApp();

    const controls = ring();
    const first = controls[0]!;
    const last = controls[controls.length - 1]!;

    // The sheet holds focus on open, so the first Tab enters the ring at its start.
    expect(document.activeElement).toBe(
      document.querySelector('[data-testid="approval-sheet"]'),
    );
    tab();
    expect(document.activeElement).toBe(first);

    // From the last control forwards, back to the first — never to the pane behind the
    // sheet, where Return would run a command instead of answering a question about
    // running one.
    act(() => last.focus());
    tab();
    expect(document.activeElement).toBe(first);

    // And the same in reverse.
    act(() => first.focus());
    tab(true);
    expect(document.activeElement).toBe(last);
  });
});

describe("motion under the system setting", () => {
  /** Every rule in the shipped sheet, paired with the media query it sits under. */
  function rules(): { media: string; rule: CSSStyleRule; index: number }[] {
    const style = document.createElement("style");
    style.textContent = baseCss();
    document.head.append(style);
    const out: { media: string; rule: CSSStyleRule; index: number }[] = [];
    let index = 0;
    const walk = (list: CSSRuleList, media: string) => {
      for (const rule of Array.from(list)) {
        if (rule instanceof CSSMediaRule) walk(rule.cssRules, rule.media.mediaText);
        else if (rule instanceof CSSStyleRule) out.push({ media, rule, index: index++ });
      }
    };
    walk(style.sheet!.cssRules, "");
    style.remove();
    return out;
  }

  /** The motion properties, longhand: what the reduce block sets and what could fight it. */
  const MOTION = [
    "transition",
    "transition-duration",
    "animation",
    "animation-duration",
    "animation-iteration-count",
  ];

  it("the_shipped_stylesheet_zeroes_every_transition_when_the_system_asks_for_less_motion", () => {
    const reduce = rules().filter((r) => r.media === "(prefers-reduced-motion: reduce)");
    // The block exists at all — this is the assertion that fails if someone deletes it,
    // and the one a computed-style check could not make in this environment.
    expect(reduce.length).toBeGreaterThan(0);

    const universal = reduce.find(
      (r) =>
        r.rule.selectorText
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s === "*").length === 1,
    );
    expect(universal).toBeDefined();

    // Every element, with `!important`, which is what beats an inline style: the
    // workspace writes its own `style` attributes everywhere, and an author rule
    // without the flag would lose to every one of them.
    for (const property of ["animation-duration", "transition-duration", "scroll-behavior"]) {
      expect({
        property,
        value: universal!.rule.style.getPropertyValue(property),
        priority: universal!.rule.style.getPropertyPriority(property),
      }).toEqual({
        property,
        value: property === "scroll-behavior" ? "auto" : "0.01ms",
        priority: "important",
      });
    }
  });

  it("nothing_in_the_stylesheet_declares_motion_the_system_setting_cannot_overrule", () => {
    const all = rules();
    const reduceAt = Math.max(
      ...all.filter((r) => r.media === "(prefers-reduced-motion: reduce)").map((r) => r.index),
    );

    // An `!important` motion declaration after the reduce block would win on order at
    // equal specificity, and the preference would then be honoured everywhere except
    // the one place someone had felt strongly about.
    const survivors = all
      .filter((r) => r.index > reduceAt)
      .filter((r) => MOTION.some((p) => r.rule.style.getPropertyPriority(p) === "important"))
      .map((r) => r.rule.selectorText);
    expect(survivors).toEqual([]);

    // The bell is the one animation in the product, and it is declared under the
    // opposite preference rather than left to be shortened to nothing: an animation
    // that fades a border out in 0.01ms would leave the mark timed by its attribute
    // alone, which is what `base.css` says it wants.
    const pulses = all.filter((r) => r.rule.style.getPropertyValue("animation").includes("bell"));
    expect(pulses.length).toBeGreaterThan(0);
    for (const pulse of pulses) {
      expect(pulse.media).toBe("(prefers-reduced-motion: no-preference)");
    }
  });

  it("no_stylesheet_shouts_a_motion_declaration_the_setting_cannot_overrule", async () => {
    await mountApp();
    fillTheWorkspace();
    act(() => useWorkspace.setState({ pendingApprovals: [pendingRequest()] }));

    // The two assertions above check the sheet Tervin ships, and Tervin's is not the
    // only one in the document: the modules under test bring their own — xterm's
    // arrives with `TerminalPane`. `!important` beats a plain declaration whatever the
    // order the sheets loaded in, so the reduce block reaches those too; what it cannot
    // beat is another `!important`, where the outcome turns into a question of which
    // sheet came last. So the check is over every sheet the mounted workspace has, not
    // over Tervin's alone.
    const shouted: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      const walk = (list: CSSRuleList, media: string) => {
        for (const rule of Array.from(list)) {
          if (rule instanceof CSSMediaRule) walk(rule.cssRules, rule.media.mediaText);
          else if (rule instanceof CSSStyleRule) {
            if (media === "(prefers-reduced-motion: reduce)") continue;
            for (const property of MOTION) {
              if (rule.style.getPropertyPriority(property) === "important") {
                shouted.push(`${rule.selectorText} { ${property}: … !important }`);
              }
            }
          }
        }
      };
      walk(sheet.cssRules, "");
    }
    expect(shouted).toEqual([]);

    // And no element carries an `!important` motion declaration of its own, which is
    // the one declaration an author stylesheet cannot outrank. React's style objects
    // cannot express the flag — it assigns through the CSSOM, which drops it — so this
    // is a guard against a raw `style` attribute rather than a likely mistake, and it
    // costs one pass over a mounted workspace.
    const shouting: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("[style]"))) {
      for (const property of MOTION) {
        if (el.style.getPropertyPriority(property) === "important") {
          shouting.push(`${describeElement(el)} { ${property}: … !important }`);
        }
      }
    }
    expect(shouting).toEqual([]);
  });

  it("nothing_in_the_workspace_drives_motion_from_javascript", async () => {
    // The other way round the stylesheet: the Web Animations API answers to no media
    // query, so an element animated through it would keep moving with Reduce motion on.
    // jsdom implements no `animate`, which is why this defines one rather than spying
    // on it — a component calling it would throw here today, and this turns that into a
    // named failure instead of an unrelated crash.
    const animate = vi.fn(() => ({ cancel: () => {}, finish: () => {} }));
    Object.defineProperty(Element.prototype, "animate", {
      value: animate,
      configurable: true,
      writable: true,
    });

    await mountApp();
    fillTheWorkspace();
    act(() => useWorkspace.getState().setSurface("terminal"));
    act(() => useWorkspace.getState().setSurface("agents"));

    expect(animate).not.toHaveBeenCalled();
  });
});
