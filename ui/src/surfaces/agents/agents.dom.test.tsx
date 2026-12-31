/**
 * @vitest-environment jsdom
 *
 * The three agent surfaces, mounted, under every chrome and under every mono face the
 * product offers.
 *
 * Spec 20.10.3 is the restyle of `ThreadPanel`, the agent list and the inspector, and it
 * carries the one measurement instruction the rest of 20.10 does not: *the timeline's
 * fixed widths are re-measured here against the new mono face.* That splits in two, and
 * the two halves cannot be proved in the same place.
 *
 * The third surface is `AgentsSurface` rather than the Deck, which is what the Agents
 * surface is composed from now. Its own columns are the Glow table's and carry no pixel
 * width at all, which is the strongest form of the claim below rather than an exemption
 * from it: a column with no fixed width cannot be overrun by a face the user picks.
 *
 * **The widths are measured in `design/columns.test.ts`**, out of the advances in the
 * bundled `woff2`, because jsdom performs no layout and can therefore never say a
 * string fits. That file covers the timeline's clock and event-kind columns, the Deck's
 * surviving runtime column, the inspector's change marker and the diff gutter.
 *
 * **What is proved here is that the mono face cannot reach any of them.** The interface
 * is drawn in IBM Plex Sans, which Tervin bundles; `--font-mono` is the *terminal's*
 * face, written on the root from the appearance setting, and it is the one typeface a
 * user can change out from under a fixed column. So the assertion is structural rather
 * than metric: for each of the nine faces the picker can produce, these surfaces render
 * identical markup, and no box with a fixed pixel width contains anything drawn in
 * `--font-mono` without also truncating. A column whose content is in a face nobody can
 * change is a column one measurement settles; a column whose content is in the user's
 * face is one that cannot be measured at all.
 *
 * The other three claims are the restyle itself: the event row reaches one rule at both
 * of the two places the product draws it, the permission card reaches its own, and
 * neither surface branches on the chrome — Paper Chrome's own rule, *a component never
 * branches on theme, only tokens do*.
 *
 * **What this cannot say.** Nothing is laid out and no `var()` is resolved, so the
 * values read back below are the unexpanded declarations that won the cascade. Whether
 * two columns actually overlap on a screen at 1440px is a screenshot's question and
 * spec 22 owns it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView, applyTheme, type Theme } from "../../lib/store";
import { ContextInspector } from "../../components/ContextInspector";
import { ThreadPanel } from "../../components/ThreadPanel";
import { AgentsSurface } from "./AgentsSurface";
import { reach, status } from "@/design/unknot.testkit";
import { PAGE_CSS } from "../../design/pagesheets.testkit";

/** The two themes a window is drawn in. System resolves to one of them. */
const THEMES: Theme[] = ["dark", "light"];

/** A source file, from either working directory vitest may be started in. */
function source(relative: string): string {
  for (const root of ["ui/src", "src"]) {
    const path = resolve(process.cwd(), root, relative);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`${relative} was not found from ${process.cwd()}`);
}


/**
 * Every mono face the product can end up drawing the terminal in.
 *
 * Read out of the picker rather than copied, because a list that agrees with Settings
 * until somebody adds a face is exactly the change these assertions exist to survive.
 * The default chain is in the set as well: it is what an install that has never opened
 * Settings is running, and it is the only entry with more than one family in it.
 *
 * Spec 20.6 asks for this picker to drop to four faces and it still offers eight. That
 * is not this slice's to change and it is deliberately not worked around here — the
 * assertion covers whatever the picker offers today, so it keeps holding through the
 * slice that narrows it.
 */
function offeredMonoFaces(): string[] {
  // `surfaces/settings/appearance.tsx` since phase 2c, where it was
  // `components/SettingsPanel.tsx` until 2c's retirement task deleted that file; and the
  // picker's own input is a Glow `Field` now, so the id arrives as `testId` rather than as
  // a `data-testid` attribute the call site writes.
  const settings = source("surfaces/settings/appearance.tsx");
  const list = /testId="terminal-font-input"[\s\S]*?\{\[([\s\S]*?)\]\.map\(\(font\)/.exec(
    settings,
  );
  if (!list) throw new Error("the terminal-font picker's face list was not readable");
  const faces = [...list[1]!.matchAll(/"([^"]+)"/g)].map(
    ([, face]) => `"${face!}", ui-monospace, monospace`,
  );
  // Eight buttons is what ships; a regex that had quietly stopped matching would
  // otherwise leave this walking one face and passing.
  expect(faces.length, "the terminal-font picker offers no faces").toBeGreaterThan(5);
  return [DEFAULT_APPEARANCE.fontFamily, ...faces];
}

const MONO_FACES = offeredMonoFaces();

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_agents_1",
    profileId: "profile_1",
    runtimeId: "claude-code",
    title: "Add hunk-level revert to the Review surface",
    state: "waiting_for_permission",
    events: [
      {
        id: "ev_1",
        ts: "2026-01-01T09:41:07.000Z",
        summary: "sqlx migrate run --database-url $DATABASE_URL",
        payload: { type: "permission.requested" },
      } as unknown as api.TervinEvent,
      {
        id: "ev_2",
        ts: "2026-01-01T09:41:09.000Z",
        summary: "Reading crates/rules-engine/src/lib.rs",
        payload: { type: "context.attached", description: "file: crates/rules-engine/src/lib.rs" },
      } as unknown as api.TervinEvent,
      {
        id: "ev_3",
        ts: "2026-01-01T09:41:11.000Z",
        summary: "The runtime stopped",
        payload: { type: "thread.failed", reason: "exit 1\nthe adapter closed its pipe" },
      } as unknown as api.TervinEvent,
    ],
    capabilities: capabilities(),
    permissions: null,
    // A session with a working directory, because the directory is drawn in the
    // terminal's own face, in the panel header and again on the agents surface's rows,
    // and it is one of the strings these claims are about. A null `info` here would leave
    // the mono sweep below with nothing on the agents surface to find.
    info: {
      thread_id: "thr_agents_1",
      profile_id: "profile_1",
      runtime_id: "claude-code",
      running: false,
      accepts_input: true,
      turn_active: false,
      metadata: { cwd: "/Users/dev/proj/crates/rules-engine" },
      permissions: {
        tervin_can_intercept: true,
        explanation: "Tervin Rules answer every request this session makes.",
      },
      capabilities: capabilities(),
      diagnostics: [],
    } as unknown as api.ThreadInfo,
    paneId: null,
    ...over,
  };
}

/**
 * A full capability report, so the strip under the timeline actually draws.
 *
 * Every field, because `CapabilityStrip` reads the level object and a partial fixture
 * crashes it — which is the type doing its job: `Partial` is not a thing an adapter can
 * send. One of each shape, so the strip renders a supported, a partial and an
 * unsupported entry rather than fifteen of the same word.
 */
function capabilities(): api.Capabilities {
  const supported = { level: "supported" } as const;
  return {
    tier: "enhanced_cli",
    plan_mode: supported,
    resume: supported,
    fork: { level: "unknown" }, hold: { level: "unknown" }, compact: { level: "unknown" },
    tool_events: supported,
    file_edits: supported,
    native_permission_bridge: { level: "partial", note: "Hooks answer deny or defer only." },
    mcp: supported,
    hooks: supported,
    subagents: { level: "unknown" },
    reasoning_text: { level: "unknown" },
    image_input: { level: "unsupported", reason: "The CLI takes no image input." },
    cost_reporting: supported,
    model_selection: supported,
    remote_execution: { level: "unsupported", reason: "Runs locally only." },
    multi_turn: supported,
    concurrent_turns: { level: "unsupported", reason: "One turn at a time per session." },
    steer: { level: "unknown" },
    channel_relay: { level: "unknown" },
    skills: { level: "unknown" },
    interrupt: supported,
  };
}

function request(): api.ApprovalRequest {
  return {
    id: "req-agents",
    action: "sqlx migrate run --database-url $DATABASE_URL",
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: "thr_agents_1",
    actor: "claude",
    risk: {
      level: "high",
      categories: ["database_write"],
      reasons: ["Alters a schema in a production database"],
      side_effects: ["The schema is migrated forward"],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Writes to a database named by an environment variable.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  } as unknown as api.ApprovalRequest;
}

/**
 * Store state that puts all three surfaces on screen with something in them.
 *
 * Deterministic in every field a rendering can reach, because two of the claims below
 * compare two renderings character by character. The timestamps in `thread()` are fixed
 * for the same reason: the timeline draws a clock, and `Date.now()` in the fixture
 * would make every comparison fail a second at a time.
 */
function seed(): void {
  useWorkspace.setState({
    // Not "agents": `inspectorVisible` draws no column on the surface that already is
    // the Thread, so seeding there would mount an inspector with nothing in it and
    // every claim about the permission card would pass against an absence.
    surface: "terminal",
    appearance: DEFAULT_APPEARANCE,
    systemAppearance: null,
    threads: { thr_agents_1: thread() },
    activeThreadId: "thr_agents_1",
    pendingApprovals: [request()],
    deferredApprovalId: "req-agents",
    inspectorOpen: true,
    inspectorForceClosed: false,
    inspectorPin: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    agents: {
      profiles: [
        {
          id: "profile_1",
          name: "Claude Code",
          runtime_id: "claude-code",
          binary: "claude",
          args: [],
          env: {},
          secrets_from_env: [],
          model: null,
          permission_mode: null,
          badge: null,
          sensitive: false,
        },
      ],
      default_profile: "profile_1",
      // Keyed by runtime id, which is what the composer's model and effort pickers
      // read. Present rather than empty so the composer draws its full row of
      // controls: an absent key renders a shorter tree, and a shorter tree is a
      // weaker comparison in the two claims below that diff one rendering against
      // another.
      launch_options: {
        "claude-code": {
          models: [{ id: "opus", label: "Opus" }],
          efforts: [],
          modes: [{ id: "default", label: "Default" }],
        },
      },
      tiers: {},
      profiles_path: "/Users/dev/.config/tervin/agents.toml",
      mcp_path: "/Users/dev/.config/tervin/mcp.json",
    } as unknown as api.AgentsOverview,
    tasks: [
      {
        id: "task_1",
        kind: "index",
        title: "Indexing /Users/dev/proj",
        state: "succeeded",
        started_at: "2026-01-01T09:40:00.000Z",
        detail: "812 files",
        progress: null,
      } as unknown as api.BackgroundTask,
    ],
    gitStatus: {
      files: [{ path: "crates/rules-engine/src/lib.rs", worktree_change: "modified", index_change: null }],
    } as unknown as api.RepoStatus,
    notices: [],
    environment: undefined,
  });
}

beforeAll(() => {
  // jsdom implements neither and the timeline scrolls its last row into view.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};

  const sheet = document.createElement("style");
  sheet.textContent = PAGE_CSS;
  document.head.append(sheet);
});

beforeEach(seed);

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  // The chrome and the mono face are written on the document root, which outlives a
  // `cleanup()`. Left behind, one test's face would decide what the next one renders.
  document.documentElement.removeAttribute("style");
});

/** The three surfaces this slice restyles, each mounted on its own. */
const SURFACES: Array<[name: string, element: React.ReactNode]> = [
  ["thread panel", <ThreadPanel key="t" />],
  ["agents surface", <AgentsSurface key="a" />],
  ["inspector", <ContextInspector key="i" />],
];

/**
 * Mount one surface with a chrome and a terminal face applied, exactly as `App` does.
 *
 * `applyTheme` writes the root's classes and `--font-mono` is set the way `App`'s
 * effect sets it — from `appearance.fontFamily` — so a surface that reads either is
 * reading what it would read in the product.
 */
function mount(element: React.ReactNode, theme: Theme, fontFamily: string) {
  applyTheme({ ...DEFAULT_APPEARANCE, theme }, null);
  document.documentElement.style.setProperty("--font-mono", fontFamily);
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, theme, fontFamily } });
  return render(<>{element}</>);
}

/** Every element under `root`, itself included. */
function descendants(root: HTMLElement): HTMLElement[] {
  return [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))];
}

/**
 * Whether an element is drawn in the terminal's own face.
 *
 * Two ways to get there and both are checked: the `.mono` class, and a rule naming
 * `--font-mono` directly, which is what `.command-echo` and `.well-mark` do. jsdom
 * resolves no `var()`, so the declaration comes back as the literal `var(--font-mono)`
 * — which is precisely the string this is looking for.
 */
function inTheTerminalFace(el: HTMLElement): boolean {
  // `font-mono` is the redrawn spelling (spec 048); jsdom has no Tailwind sheet to resolve it.
  if (el.classList.contains("mono") || el.classList.contains("font-mono")) return true;
  return getComputedStyle(el).fontFamily.includes("--font-mono");
}

/** Whether an element clips its own overflow, by class or by rule. */
function clips(el: HTMLElement): boolean {
  if (el.classList.contains("truncate") || el.classList.contains("overflow-hidden")) return true;
  const style = getComputedStyle(el);
  return style.overflow === "hidden" || style.overflowX === "hidden";
}

/** A `width: <number>` written inline, in pixels, or null where there is none. */
function fixedWidth(el: HTMLElement): number | null {
  const width = el.style.width;
  if (!width || !width.endsWith("px")) return null;
  const px = Number.parseFloat(width);
  return Number.isFinite(px) ? px : null;
}

/** A short, stable name for a failure message: the tag, its classes and its text. */
function describeElement(el: HTMLElement): string {
  const classes = el.className ? `.${el.className.trim().split(/\s+/).join(".")}` : "";
  return `${el.tagName.toLowerCase()}${classes} "${(el.textContent ?? "").slice(0, 40)}"`;
}

describe("the mono face the user chooses cannot reach a fixed column", () => {
  it("draws_the_same_markup_under_every_mono_face_the_picker_offers", () => {
    // The surfaces draw how long ago the fixture's fixed timestamps were, so a minute that
    // ticks over between two renderings is a difference the face did not make (#490).
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const [name, element] of SURFACES) {
      const renderings = MONO_FACES.map((face) => {
        const { container } = mount(element, "dark", face);
        const html = container.innerHTML;
        cleanup();
        return { face, html };
      });

      const first = renderings[0]!;
      for (const other of renderings.slice(1)) {
        expect(
          other.html,
          `The ${name} renders differently under ${other.face} than under ` +
            `${first.face}. Nothing in these surfaces may branch on the terminal's ` +
            `font: it is a user setting, and a layout that changes with it is a ` +
            `layout no measurement can settle.`,
        ).toBe(first.html);
      }
    }
  });

  it("never_puts_the_terminal_face_inside_a_fixed_width_box_that_does_not_truncate", () => {
    // The claim that makes `design/columns.test.ts` sufficient. Its measurements are
    // taken in the bundled Plex Sans, and they are only an answer for a column whose
    // content is drawn in a face Tervin ships. A fixed-width box holding text in
    // `--font-mono` is a box measured against a face that changes when somebody opens
    // Settings — so either the box truncates, or the face must not be in it.
    const offenders: string[] = [];
    let boxes = 0;
    let monoElements = 0;

    for (const [name, element] of SURFACES) {
      const { container } = mount(element, "dark", DEFAULT_APPEARANCE.fontFamily);
      for (const el of descendants(container.firstElementChild as HTMLElement)) {
        if (inTheTerminalFace(el)) monoElements++;
      }
      for (const box of descendants(container.firstElementChild as HTMLElement)) {
        if (fixedWidth(box) === null) continue;
        boxes++;
        if (clips(box)) continue;
        for (const el of descendants(box)) {
          if (inTheTerminalFace(el)) {
            offenders.push(`${name}: ${describeElement(el)} inside ${describeElement(box)}`);
          }
        }
      }
      cleanup();
    }

    // Both halves of the sweep have to have found something, or an empty result would
    // mean the fixture stopped rendering rather than that the rule holds. The surfaces
    // draw the timeline's two columns and the inspector's marker; and the terminal's face
    // is genuinely in these surfaces (the header's working directory, the agents
    // surface's command echo, the thread id and the changed-file paths), so a walk
    // finding no mono at all has stopped looking.
    expect(boxes, "no fixed-width box was found in any agent surface").toBeGreaterThan(4);
    expect(monoElements, "no text in the terminal's face was found to check").toBeGreaterThan(3);

    expect(
      offenders,
      `A box with a fixed pixel width holds text in the terminal's own face and does ` +
        `not truncate. Changing the terminal font then changes how wide that text is ` +
        `drawn, inside a column that cannot grow and does not clip — so it paints ` +
        `across whatever is beside it, and no measurement of a bundled face can rule ` +
        `it out. Truncate the box, or take the face off the text inside it.`,
    ).toEqual([]);
  });

  it("draws_the_timeline_columns_in_the_interface_face_rather_than_the_terminal_one", () => {
    // The two columns spec 20.10.3 names, asserted directly rather than left to the
    // sweep above — these are the ones the instruction is about, and a sweep that
    // stopped finding them (a renamed testid, an empty timeline) would go green.
    const { container } = mount(<ThreadPanel />, "dark", '"Berkeley Mono", ui-monospace, monospace');
    const rows = container.querySelectorAll<HTMLElement>('[data-testid="thread-event"]');
    expect(rows.length, "the timeline drew no rows to measure").toBeGreaterThan(0);

    for (const row of rows) {
      const columns = Array.from(row.querySelectorAll<HTMLElement>("span")).filter(
        (span) => fixedWidth(span) !== null,
      );
      // The clock and the kind, on every row.
      expect(columns.length, `a timeline row drew ${columns.length} fixed columns`).toBe(2);
      for (const column of columns) {
        expect(
          inTheTerminalFace(column),
          `${describeElement(column)} is drawn in the terminal's face. The timeline's ` +
            `columns are fixed pixel widths measured against the bundled IBM Plex ` +
            `Sans; a face the user picks makes those numbers unmeasurable.`,
        ).toBe(false);
      }
    }
  });
});

describe("the timeline row is one rule at both of the places it is drawn", () => {
  it("reaches_the_same_marker_padding_and_rhythm_in_the_thread_panel_and_the_inspector", () => {
    const rows: Array<[where: string, el: HTMLElement]> = [];

    const panel = mount(<ThreadPanel />, "dark", DEFAULT_APPEARANCE.fontFamily);
    rows.push(["thread panel", panel.container.querySelector<HTMLElement>('[data-testid="thread-event"]')!]);
    const inspector = render(<ContextInspector />);
    rows.push([
      "inspector",
      inspector.container.querySelector<HTMLElement>('[data-testid="inspector-activity-row"]')!,
    ]);

    // Redrawn (spec 048): the geometry is a set of utility classes, and jsdom has no
    // Tailwind sheet to read it back through. So the claim is made on the classes: both
    // rows wear exactly the same ones, and they include the 2px marker.
    const [panelRow, inspectorRow] = rows.map(([, row]) => row);
    expect(panelRow?.className, "the two event rows wear different geometries").toBe(
      inspectorRow?.className,
    );
    for (const [where, row] of rows) {
      expect(row, `${where} drew no event row`).toBeTruthy();
      expect(row.classList.contains("border-l-2"), `${where}'s event row does not wear the marker`)
        .toBe(true);

      // And nothing inline beats the classes after they arrive.
      for (const property of ["padding", "borderLeftWidth", "borderLeftStyle", "marginBottom"]) {
        expect(
          row.style[property as "padding"],
          `${where}'s event row writes ${property} inline, which beats the rule.`,
        ).toBe("");
      }
    }
  });

  it("leaves_only_the_marker_colour_at_the_call_site_because_it_is_the_events_own", () => {
    // The half a rule cannot carry: the colour is the event's kind, which changes per
    // row. Two kinds, two colours, from the one `borderForKind` both surfaces call.
    const { container } = mount(<ThreadPanel />, "dark", DEFAULT_APPEARANCE.fontFamily);
    const permission = container.querySelector<HTMLElement>('[data-event-kind="permission.requested"]')!;
    const failed = container.querySelector<HTMLElement>('[data-event-kind="thread.failed"]')!;

    expect(permission.style.borderLeftColor).toBe("var(--foreground)");
    expect(failed.style.borderLeftColor).toBe("var(--destructive)");
    // And nothing else about the border, which is the rule's.
    for (const row of [permission, failed]) {
      expect(row.style.borderLeftWidth, "a call site writes the marker's width again").toBe("");
      expect(row.style.padding, "a call site writes the row's padding again").toBe("");
    }
  });

  it("declares_the_row_once_in_the_stylesheet_and_nowhere_in_a_component", () => {
    // The static half. A second `2px solid` marker written inline is how the two
    // geometries diverged the first time, and it is invisible to the DOM assertions
    // above until somebody renders the surface that has it. Redrawn (spec 048), the row
    // is one class string written in each file, so both files must carry the same one.
    const ROW = "mb-0.5 border-l-2 px-2 py-1";
    for (const file of ["components/ThreadPanel.tsx", "components/ContextInspector.tsx"]) {
      expect(source(file), `${file} no longer writes the shared event-row classes`).toContain(
        `"${ROW}"`,
      );
    }

    for (const file of ["components/ThreadPanel.tsx", "components/ContextInspector.tsx"]) {
      expect(
        /borderLeft: `2px solid/.test(source(file)),
        `${file} writes an event row's marker inline again.`,
      ).toBe(false);
    }
  });
});

describe("the permission card is a component rather than an inline style object", () => {
  it("takes_the_inner_card_corner_rather_than_the_control_one", () => {
    // Paper Chrome's radius sentence is 5 controls, 6 inner cards, 8 panels, 10
    // overlays. This shipped at 5 — a button's corner on a card inside the thread
    // card — and the reason one pixel is worth a test is that the next inner card
    // copies whatever this one did.
    const { container } = mount(<ContextInspector />, "dark", DEFAULT_APPEARANCE.fontFamily);
    const card = container.querySelector<HTMLElement>('[data-testid="inspector-permission"]')!;
    expect(card, "the inspector drew no permission card").toBeTruthy();
    // Redrawn (spec 048): the inner card's corner is `rounded-md`, the rung under the
    // thread card's `rounded-lg`, and its 1px edge is the bare `border`.
    expect(card.classList.contains("rounded-md")).toBe(true);
    expect(card.classList.contains("border")).toBe(true);
    expect(card.style.borderRadius, "the call site writes a corner of its own").toBe("");
    expect(card.style.borderWidth, "the card's edge width is at the call site again").toBe("");
  });

  it("colours_its_edge_with_the_risk_level_including_the_level_that_is_low", () => {
    // The one thing the rule deliberately does not own, and the difference from the
    // approval sheet: there is no risk-free permission card, so `low` names the neutral
    // line rather than leaving the colour off. Both arms are exercised, because an
    // expression with an unreachable arm is how the four names in
    // `design/tokens.test.ts` stop matching what renders.
    for (const [level, expected] of [
      ["critical", "var(--destructive)"],
      ["high", "var(--foreground)"],
      ["low", "var(--border)"],
    ] as const) {
      const pending = request();
      useWorkspace.setState({ pendingApprovals: [{ ...pending, risk: { ...pending.risk, level } }] });
      const { container } = mount(<ContextInspector />, "dark", DEFAULT_APPEARANCE.fontFamily);
      const card = container.querySelector<HTMLElement>('[data-testid="inspector-permission"]')!;
      expect(card.style.borderColor, `a ${level}-risk request`).toBe(expected);
      cleanup();
    }
  });

  it("shows_the_variable_and_never_what_it_expands_to", () => {
    // Carried here because this is the file that mounts the card under a real
    // environment: the process running these tests has env vars, and the one change
    // anybody would call an improvement — resolving the variable so the reader sees
    // what will really run — puts a credential on screen and into every screenshot.
    process.env.DATABASE_URL = "postgres://user:hunter2@db.internal:5432/prod";
    try {
      const { container } = mount(<ContextInspector />, "dark", DEFAULT_APPEARANCE.fontFamily);
      const echo = container.querySelector<HTMLElement>('[data-testid="inspector-command"]')!;
      expect(echo.textContent).toBe("sqlx migrate run --database-url $DATABASE_URL");
      expect(container.innerHTML).not.toContain("hunter2");
    } finally {
      delete process.env.DATABASE_URL;
    }
  });
});

describe("no agent surface branches on the theme", () => {
  it("renders_the_same_markup_under_both_themes", () => {
    // Paper Chrome's one component rule. Every difference between the chromes is a
    // token, so the tree these surfaces build must not know which chrome is on, and a
    // ternary on the theme is the shape that breaks it, which reads as reasonable at
    // the call site and is invisible in any single-chrome test.
    //
    // **Every chrome `themes.ts` ships, and every pair of them.** This compared Paper with
    // Graphite while those were the two, and went on comparing exactly those two after Glow
    // arrived, so the chrome a new workspace starts on was the one this claim never opened.
    // Since spec 048 there are two themes, so the pairs are one.
    for (const [name, element] of SURFACES) {
      const markup = new Map<string, string>();
      for (const theme of THEMES) {
        const view = mount(element, theme, DEFAULT_APPEARANCE.fontFamily);
        markup.set(theme, view.container.innerHTML);
        cleanup();
      }

      for (const [index, theme] of THEMES.entries()) {
        for (const other of THEMES.slice(index + 1)) {
          expect(
            markup.get(other),
            `The ${name} renders different markup under ${theme} than under ` +
              `${other}. A component never branches on the chrome; only tokens do.`,
          ).toBe(markup.get(theme));
        }
      }
    }
  });
});

/**
 * The three groups the design draws (spec 048, T062).
 *
 * Each claim is about what a person can do from a row: answer, stop, review. A button that
 * appears where the runtime cannot honour it is the claim this file is most about.
 */
describe("Agents grouped as Waiting on you, Running and Finished", () => {
  function agent(id: string, over: Partial<ThreadView> = {}): ThreadView {
    return {
      id,
      profileId: "p",
      runtimeId: "claude-code",
      title: `task of ${id}`,
      state: "executing",
      events: [],
      capabilities: null,
      permissions: null,
      paneId: null,
      info: null,
      ...over,
    };
  }

  function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
    return {
      id: "req",
      action: "git push --force-with-lease",
      kind: "command",
      cwd: "/Users/dev/shop-api",
      host: "local",
      thread_id: "ask",
      actor: "claude-code",
      risk: {
        level: "high",
        categories: [],
        reasons: [],
        side_effects: [],
        matched_rule: null,
        enforceable: true,
      },
      reason: "force push can overwrite commits on the remote branch.",
      interceptable: true,
      created_at: new Date().toISOString(),
      available_scopes: [{ scope: "once" }],
      ...over,
    };
  }

  function show(threads: ThreadView[], pending: api.ApprovalRequest[] = []) {
    useWorkspace.setState({
      threads: Object.fromEntries(threads.map((t) => [t.id, t])),
      pendingApprovals: pending,
      threadsLoaded: "loaded",
      activeThreadId: null,
      deferredApprovalId: null,
      tasks: [],
      agents: null,
    });
    return render(<AgentsSurface />).container;
  }

  const groupOf = (container: HTMLElement, name: string) =>
    container.querySelector(`section[aria-label="${name}"]`);

  it("the_waiting_card_draws_the_reach_rows_from_the_same_read_as_the_approval_card", async () => {
    const resolved = "/project/b.ts";
    const read = vi.spyOn(api, "unknotReach").mockResolvedValue(reach(resolved));
    const named: api.NamedPath[] = [{ text: "b.ts", resolved, reach: "inside_project", recursive: false }];
    const view = show([agent("ask", { state: "waiting_for_permission" })], [
      request({ blast: { named, widenings: [] } }),
    ]);
    const card = within(within(view).getByTestId("approval-inbox-row"));
    await card.findByText("imported by module:a.ts");
    card.getByText("per unknot 0.4.0 at abc1234");
    expect(read.mock.calls).toEqual([[resolved]]);
  });

  it("an_active_unknot_run_names_unknots_mcp_rule_and_never_tervins", async () => {
    const read = vi.spyOn(api, "unknotStatus").mockResolvedValue(status({ active_run: "run-1" }));
    const view = show([agent("run"), agent("other"), agent("ask", { state: "waiting_for_permission" })], [request()]);
    const sentence = "inside an Unknot run, MCP servers outside Unknot's mcp.allowed_servers are denied by Unknot's hooks";
    for (const row of within(view).getAllByTestId("agents-row")) {
      await within(row).findByText(sentence);
      expect(row.textContent).not.toContain("denied by Tervin");
    }
    within(within(view).getByTestId("approval-inbox-row")).getByText(sentence);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("an_agent_in_its_own_copy_of_the_repo_is_named_by_the_project_and_not_the_copy", () => {
    const events = [{ project: "shop-api", payload: { type: "thread.started" } }] as unknown as ThreadView["events"];
    const info = { metadata: { cwd: "/data/worktrees/thr_0bee8d6147884cb3bd7283dc5b1cfc93" } } as unknown as ThreadView["info"];
    const row = show([agent("run", { state: "editing", events, info })]).querySelector('[data-testid="agents-row"]')!;
    expect(row.textContent).toContain("claude-code · shop-api");
    expect(row.textContent).not.toContain("thr_0bee");
  });

  it("agents_are_grouped_as_waiting_running_and_finished", () => {
    const view = show(
      [
        agent("ask", { state: "waiting_for_permission" }),
        agent("run", { state: "editing" }),
        agent("done", { state: "completed" }),
        agent("broke", { state: "failed" }),
      ],
      [request()],
    );
    const waiting = view.querySelector('[data-testid="approval-inbox"]')!;
    expect(waiting.textContent).toContain("git push --force-with-lease");
    expect(groupOf(view, "Running")!.textContent).toContain("task of run");
    expect(groupOf(view, "Finished")!.textContent).toContain("task of done");
    expect(groupOf(view, "Finished")!.textContent).toContain("task of broke");
    // The waiting agent is its request's card and is not a row as well.
    expect(view.querySelectorAll('[data-testid="agents-row"]')).toHaveLength(3);
  });

  it("an_agent_whose_request_is_held_is_not_running_as_well", () => {
    // Claude Code's hook asks while the Thread's own state still says it is executing.
    const running = (over: Partial<api.ApprovalRequest>) => {
      const view = show([agent("ask", { state: "executing" })], [request(over)]);
      const drawn = groupOf(view, "Running") !== null;
      cleanup();
      return drawn;
    };
    expect(running({})).toBe(false);
    // Tervin only watched this one, or its clock has run out: the agent did go on.
    expect(running({ interceptable: false })).toBe(true);
    expect(running({ holds_until: new Date(Date.now() - 1000).toISOString() })).toBe(true);
  });

  it("the_waiting_glyph_stands_only_beside_a_count_above_zero", () => {
    const glyph = (view: HTMLElement) => view.querySelector('[data-testid="approval-inbox"] h2 svg');
    expect(glyph(show([agent("run")]))).toBeNull();
    cleanup();
    expect(glyph(show([agent("ask")], [request()]))).not.toBeNull();
  });

  it("an_open_orbit_question_is_a_waiting_row_that_says_parked_and_nothing_is_running", async () => {
    vi.spyOn(api, "orbitRuns").mockResolvedValue([{
      task_id: "task_a", run_id: "orb-20261217-044000-a1b2c3", mode: "supervised", state: "BLOCKED",
      pill: "waiting_on_you", open_questions: [{ id: "q-1", question: "Which cache should the reader use?", asked_at: "2026-12-17T04:41:00Z" }],
      cost_usd: null, problem: null, live: false, resume_offered: false, verify: null, overridden_tree: null,
    }]);
    const view = show([]);
    const row = await waitFor(() => {
      const found = view.querySelector('[data-testid="agents-orbit-question"]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(row.closest('[data-testid="approval-inbox"]')).not.toBeNull();
    expect(row.textContent).toContain("Which cache should the reader use?");
    expect(row.textContent).toContain("Orbit run orb-20261217-044000-a1b2c3, BLOCKED since");
    expect(row.textContent).toContain("Orbit run, parked until you answer; nothing is running");
    expect(view.querySelector('[data-testid="agents-inbox-empty"]')).toBeNull();
    // Nothing is running, so nothing is offered that would stop or answer an agent.
    expect([...row.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Stop");
  });

  it("an_open_orbit_question_is_answered_in_place_through_orbit_decide", async () => {
    // Spec 032 US3: the answer goes to Orbit, which records it first; the sentence names
    // what Orbit recorded it as.
    vi.spyOn(api, "orbitRuns").mockResolvedValue([{
      task_id: "task_a", run_id: "orb-1", mode: "supervised", state: "BLOCKED",
      pill: "waiting_on_you",
      open_questions: [{ id: "q-1", question: "Which cache?", asked_at: null, text_sha256: "d1" }],
      cost_usd: null, problem: null, live: false, resume_offered: false, verify: null, overridden_tree: null,
    }]);
    const resolve = vi.spyOn(api, "questionResolve").mockResolvedValue({
      decision: { answer: "disk", chosen_option: "disk", decided_at: "2026-12-18T10:42:00Z", foreign_id: "dec-answer-q-1", unblocks: ["AC-1"], written_to_file: false },
      spec: null,
      reread_problem: null,
    });
    const view = show([]);
    const row = await waitFor(() => {
      const found = view.querySelector('[data-testid="agents-orbit-question"]');
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    expect(row.textContent).toContain("Answer it here; orbit decide records it for run orb-1.");
    const resolveButton = within(row).getByRole("button", { name: "Resolve" });
    expect((resolveButton as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      fireEvent.change(within(row).getByLabelText("Answer to: Which cache?"), { target: { value: "disk" } });
    });
    await act(async () => fireEvent.click(within(row).getByRole("button", { name: "Resolve" })));
    expect(resolve).toHaveBeenCalledWith({ source: "orbit", questionRef: "orb-1#q-1", shownSha256: "d1", answer: "disk" });
    expect(useWorkspace.getState().notices).toContain("Recorded by orbit as dec-answer-q-1.");
  });

  it("each_group_says_its_count", () => {
    const view = show(
      [agent("a", { state: "editing" }), agent("b", { state: "reading" }), agent("c", { state: "completed" })],
    );
    const counts = [...view.querySelectorAll('[data-testid="agents-group-count"]')].map((el) => el.textContent);
    expect(counts).toEqual(["0", "2", "1"]);
  });

  it("a_waiting_approval_is_answered_in_place", () => {
    const decisionPath = useWorkspace.getState().resolveApproval;
    const resolveApproval = vi.fn().mockResolvedValue(true);
    useWorkspace.setState({ resolveApproval });
    const view = show([agent("ask", { state: "waiting_for_permission" })], [request()]);
    const card = view.querySelector('[data-testid="approval-inbox-row"]')!;
    expect(card.textContent).toContain("Flagged because force push can overwrite commits on the remote branch.");
    expect(card.textContent).toContain("Waiting for approval");
    fireEvent.click(within(card as HTMLElement).getByRole("button", { name: "Allow once" }));
    expect(resolveApproval).toHaveBeenCalledWith("req", { outcome: "approve", scope: { scope: "once" } });
    // Buttons, and no key cap: the chords wait for a review (`review-approval.md`).
    expect(card.querySelector("kbd, [data-slot=kbd]")).toBeNull();
    useWorkspace.setState({ resolveApproval: decisionPath });
  });

  it("a_question_is_drawn_as_an_absence_of_answers_with_the_way_to_the_terminal", () => {
    const view = show([
      agent("q", {
        state: "awaiting_input",
        events: [
          { id: "e", ts: new Date().toISOString(), summary: "", payload: { type: "agent.message", text: "Which migration runs first?" } } as unknown as api.TervinEvent,
        ],
      }),
    ]);
    const card = view.querySelector('[data-testid="agents-question"]')!;
    expect(card.textContent).toContain("Waiting for an answer");
    expect(card.textContent).toContain("Which migration runs first?");
    expect(card.textContent).toContain("Tervin holds no open question");
    expect([...card.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Answer in terminal"]);
  });

  /** A Thread that waits on the questions its runtime sent (spec 003), then what came after. */
  const askedBy = (...payloads: Record<string, unknown>[]) =>
    agent("muse", {
      state: "awaiting_input",
      runtimeId: "muse",
      events: payloads.map((payload, i) => ({ id: `e${i}`, ts: new Date().toISOString(), summary: "", payload }) as unknown as api.TervinEvent),
    });
  const branch = { type: "question.asked", question_id: "u-1/q-1", header: "Branch", question: "Which branch should I use?", options: ["main", "dev"], selection: "single" };
  const cardOf = (view: HTMLElement) => view.querySelector<HTMLElement>('[data-testid="agents-question"]')!;

  const DIGEST = "ab".repeat(32);
  const decided = (answer: string): api.QuestionResolved => ({
    decision: { answer, chosen_option: answer, decided_at: "2026-12-31T10:00:00Z", foreign_id: null, unblocks: [], written_to_file: false },
    spec: null,
    reread_problem: null,
  });
  /** What `question_resolve` is sent for `labels` picked on `question`. */
  const reply = (question: string, ...labels: string[]) => ({
    source: "agent", questionRef: `muse#${question}`, shownSha256: DIGEST, answer: labels.join(", "), labels,
  });
  /** The card once the host said whether each question can be answered. */
  const drawn = async (view: ThreadView) => {
    const card = cardOf(show([view]));
    await act(async () => {});
    return card;
  };
  beforeEach(() => {
    vi.spyOn(api, "agentQuestion").mockResolvedValue({ text_sha256: DIGEST });
  });

  it("a_muse_question_offers_its_options_and_a_press_answers_it", async () => {
    const answer = vi.spyOn(api, "questionResolve").mockRejectedValueOnce(new Error("Muse refused the answer")).mockResolvedValue(decided("main"));
    vi.spyOn(api, "threadQuestionEngaged").mockResolvedValue();
    const card = await drawn(askedBy(branch));
    expect(api.agentQuestion).toHaveBeenCalledExactlyOnceWith("muse#u-1/q-1");
    expect(card.textContent).toContain("Which branch should I use?");
    expect(within(card).getByTestId("agents-asked").textContent).toMatch(/^muse/);
    expect(card.textContent).not.toContain("holds no open question");
    await act(async () => fireEvent.click(within(card).getByRole("button", { name: "dev" })));
    expect(answer).toHaveBeenCalledExactlyOnceWith(reply("u-1/q-1", "dev"));
    expect(within(card).getByRole("alert").textContent).toContain("Muse refused the answer");
    // Not taken, so it can be pressed again; and what was sent is never called an answer Muse has.
    await act(async () => fireEvent.click(within(card).getByRole("button", { name: "main" })));
    expect(answer).toHaveBeenLastCalledWith(reply("u-1/q-1", "main"));
    expect(within(card).getByRole("status").textContent).toContain("has not confirmed it yet");
    expect((within(card).getByRole("button", { name: "dev" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a_question_the_host_says_nobody_can_answer_draws_why_and_no_option", async () => {
    vi.mocked(api.agentQuestion).mockRejectedValue({ code: "no_thread", message: "The agent that asked this is no longer running here, so it cannot be answered." });
    const engaged = vi.spyOn(api, "threadQuestionEngaged").mockResolvedValue();
    const card = await drawn(askedBy(branch));
    expect(card.textContent).toContain("Which branch should I use?");
    expect(within(card).getByRole("status").textContent).toContain("no longer running here");
    expect(within(card).queryByRole("button", { name: "main" })).toBeNull();
    expect(card.textContent).not.toContain("may end it unanswered");
    expect(card.textContent).not.toContain("Waiting for an answer");
    fireEvent.pointerDown(within(card).getByRole("group"));
    expect(engaged).not.toHaveBeenCalled();
  });

  it("a_question_is_asked_about_again_when_its_session_goes_and_its_options_go_with_it", async () => {
    const running = { ...askedBy(branch), info: { running: true } as api.ThreadInfo };
    const card = await drawn(running);
    expect(within(card).getByRole("button", { name: "main" })).toBeTruthy();
    vi.mocked(api.agentQuestion).mockRejectedValue(new Error("no longer running here"));
    // The host still knows the Thread and says its agent stopped.
    await act(async () => useWorkspace.setState({ threads: { muse: { ...running, info: { running: false } as api.ThreadInfo } } }));
    expect(within(card).queryByRole("button", { name: "main" })).toBeNull();
    expect(card.textContent).toContain("no longer running here");
  });

  it("no_option_can_be_pressed_before_the_host_said_the_question_is_open", () => {
    vi.mocked(api.agentQuestion).mockReturnValue(new Promise(() => {}));
    const card = cardOf(show([askedBy(branch)]));
    expect((within(card).getByRole("button", { name: "main" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("an_answer_held_for_the_other_question_says_nothing_was_sent", async () => {
    vi.spyOn(api, "questionResolve").mockResolvedValue({ decision: null, spec: null, reread_problem: null });
    vi.spyOn(api, "threadQuestionEngaged").mockResolvedValue();
    const card = await drawn(askedBy(branch, { ...branch, question_id: "u-1/q-2", question: "Which name?", options: ["x"] }));
    await act(async () => fireEvent.click(within(card).getByRole("button", { name: "dev" })));
    expect(within(card).getByRole("status").textContent).toBe("Picked: dev. Nothing is sent until the other questions have an answer.");
    // Not sent, so it can still be changed.
    await act(async () => fireEvent.click(within(card).getByRole("button", { name: "main" })));
    expect(within(card).getByRole("status").textContent).toContain("Picked: main.");
    // The other one's answer takes it along, and it no longer says that nothing was sent.
    vi.mocked(api.questionResolve).mockResolvedValue(decided("x"));
    vi.mocked(api.agentQuestion).mockRejectedValue(new Error("Answered at 10:00, and the agent has that answer."));
    await act(async () => fireEvent.click(within(card).getByRole("button", { name: "x" })));
    expect(card.textContent).not.toContain("Nothing is sent");
    expect(card.textContent).toContain("Answered at 10:00");
  });

  it("an_answer_the_agent_has_and_the_board_has_not_is_said_after_its_card_went", async () => {
    let fail: (why: unknown) => void = () => {};
    vi.spyOn(api, "questionResolve").mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    vi.spyOn(api, "threadQuestionEngaged").mockResolvedValue();
    const card = await drawn(askedBy(branch));
    fireEvent.click(within(card).getByRole("button", { name: "dev" }));
    act(() => useWorkspace.setState({ threads: {}, notices: [] }));
    await act(async () => fail({ code: "board_unwritable", message: "The agent has this answer, and Tervin could not record it." }));
    expect(useWorkspace.getState().notices.join()).toContain("could not record it");
  });

  it("a_question_whose_id_holds_a_line_break_is_still_asked_about_whole", async () => {
    await drawn(askedBy({ ...branch, question_id: "u-1/q\n1" }));
    expect(api.agentQuestion).toHaveBeenCalledExactlyOnceWith("muse#u-1/q\n1");
  });

  it("a_question_that_takes_several_is_sent_once_with_every_label_picked", async () => {
    const answer = vi.spyOn(api, "questionResolve").mockResolvedValue(decided("a, c"));
    vi.spyOn(api, "threadQuestionEngaged").mockResolvedValue();
    const card = await drawn(askedBy({ ...branch, options: ["a", "b", "c"], selection: "multiple" }));
    const send = within(card).getByRole("button", { name: "Send answer" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    for (const label of ["c", "a", "b", "b"]) fireEvent.click(within(card).getByRole("button", { name: label }));
    expect(answer).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(send));
    expect(answer).toHaveBeenCalledExactlyOnceWith(reply("u-1/q-1", "a", "c"));
  });

  it("a_question_is_engaged_once_on_the_first_press_in_its_card_and_never_on_display", async () => {
    const engaged = vi.spyOn(api, "threadQuestionEngaged").mockResolvedValue();
    for (const start of [fireEvent.focus, fireEvent.keyDown, fireEvent.pointerDown]) {
      const card = await drawn(askedBy(branch));
      expect(engaged, "a card nobody touched reported an interaction").not.toHaveBeenCalled();
      start(within(card).getByRole("button", { name: "main" }));
      fireEvent.pointerDown(within(card).getByRole("button", { name: "dev" }));
      expect(engaged).toHaveBeenCalledExactlyOnceWith("muse", "u-1/q-1");
      engaged.mockClear();
      cleanup();
    }
  });

  it("a_timed_out_question_says_timed_out_unanswered_and_offers_no_answer", async () => {
    const engaged = vi.spyOn(api, "threadQuestionEngaged").mockResolvedValue();
    const card = await drawn(askedBy(branch, { type: "question.closed", question_id: "u-1/q-1", outcome: "timedOut" }));
    expect(card.textContent).toContain("Which branch should I use?");
    expect(card.textContent).toContain("timed out, unanswered");
    expect(within(card).queryByRole("button", { name: "main" })).toBeNull();
    fireEvent.pointerDown(within(card).getByRole("group"));
    expect(engaged, "a settled question has no countdown left to stop").not.toHaveBeenCalled();
  });

  it("starting_on_one_question_leaves_the_clock_of_another_running", async () => {
    const engaged = vi.spyOn(api, "threadQuestionEngaged").mockResolvedValue();
    const card = await drawn(askedBy(branch, { ...branch, question_id: "u-2/q-1", question: "Which name?", options: ["x"] }));
    expect(card.textContent).toContain("answered together, once each has an answer");
    fireEvent.pointerDown(within(card).getByRole("button", { name: "x" }));
    expect(engaged).toHaveBeenCalledExactlyOnceWith("muse", "u-2/q-1");
  });

  it("a_prompt_sent_while_a_question_is_open_does_not_end_the_question", () => {
    const card = cardOf(show([askedBy(branch, { type: "user.prompted", text: "and one more thing" })]));
    expect(within(card).getByRole("button", { name: "main" })).toBeTruthy();
    cleanup();
    const again = cardOf(show([askedBy(branch, { type: "thread.started" })]));
    expect(within(again).queryByRole("button", { name: "main" })).toBeNull();
  });

  it("a_question_already_answered_is_not_offered_again", () => {
    const card = cardOf(show([askedBy(branch, { type: "question.answered", question_id: "u-1/q-1", answers: ["dev"] })]));
    expect(within(card).queryByRole("button", { name: "main" })).toBeNull();
  });

  it("a_waiting_request_shows_the_stages_its_runtime_split_the_command_into", () => {
    const view = show([agent("ask", { state: "waiting_for_permission" })],
      [{ ...request(), stages: [{ argv: ["git", "push"], complete: true, suggested_prefix: "git push" }] }]);
    const stages = view.querySelector('[data-testid="approval-inbox-row"] [data-testid="approval-stages"]')!;
    expect(stages.textContent).toContain("Tervin writes no such rule");
  });

  it("an_observed_agent_has_no_stop_button_and_says_why", () => {
    const view = show([
      agent("seen", {
        state: "executing",
        paneId: "backend-pane-1",
        capabilities: { interrupt: { level: "supported" } } as api.Capabilities,
      }),
    ]);
    const row = view.querySelector('[data-testid="agents-row"]')!;
    expect(row.textContent).toContain("Observed");
    expect(row.textContent).toContain("Not started by Tervin");
    expect(row.textContent).toContain("Tervin can see this agent's commands but cannot pause or stop them.");
    expect(row.querySelector('[data-testid="agents-stop"]')).toBeNull();
    expect(row.textContent).not.toContain("approved");
  });

  it("a_containerised_claude_thread_reads_observed_in_the_gate_cell_with_the_reason_in_its_tooltip", () => {
    // The session's own words: `CONTAINER_GATE_NOTE` in crates/agent-runtime/src/claude/mod.rs.
    const explanation = "Tervin's hook runs on the host and does not reach inside the container";
    const permissions = { mode: "default", tervin_can_intercept: false, explanation, denials: [] };
    const view = show([
      agent("contained", {
        state: "executing",
        runtimeId: "claude-code",
        permissions,
        placement: { kind: "isolated", tier: "container", worktree: { path: "/trees/one" } } as ThreadView["placement"],
      }),
      agent("gated", { state: "executing", permissions: { ...permissions, tervin_can_intercept: true } }),
      // Not answered yet, which is not a gate that was found missing.
      agent("silent", { state: "executing", permissions: null }),
    ]);
    const cell = (title: string) =>
      [...view.querySelectorAll('[data-testid="agents-row"]')]
        .find((row) => row.querySelector('[data-testid="agents-title"]')!.textContent === title)!
        .querySelector('[data-testid="agents-status"]')!;
    expect(cell("task of contained").textContent).toContain("Observed");
    expect(cell("task of contained").getAttribute("title")).toBe(explanation);
    expect(cell("task of gated").textContent).not.toContain("Observed");
    expect(cell("task of silent").textContent).not.toContain("Observed");
  });

  it("stop_is_offered_only_where_the_runtime_can_be_interrupted", () => {
    const interrupt = vi.spyOn(api, "threadInterrupt").mockResolvedValue(undefined);
    const view = show([
      agent("can", { state: "editing", capabilities: { interrupt: { level: "supported" } } as api.Capabilities }),
      agent("partial", { state: "editing", capabilities: { interrupt: { level: "partial", note: "x" } } as api.Capabilities }),
      agent("silent", { state: "editing" }),
      agent("over", { state: "completed", capabilities: { interrupt: { level: "supported" } } as api.Capabilities }),
    ]);
    const stops = [...view.querySelectorAll('[data-testid="agents-row"]')].filter((row) =>
      row.querySelector('[data-testid="agents-stop"]'),
    );
    expect(stops.map((row) => row.querySelector('[data-testid="agents-title"]')!.textContent)).toEqual([
      "task of can",
      "task of partial",
    ]);
    fireEvent.click(stops[0]!.querySelector('[data-testid="agents-stop"]')!);
    expect(interrupt).toHaveBeenCalledWith("can");
  });

  it("a_partial_interrupt_offers_stop_and_says_its_note", () => {
    const interrupt = vi.spyOn(api, "threadInterrupt").mockResolvedValue(undefined);
    const note = "Tervin sends `session/cancel`; no ACP agent has been seen ending a turn on it.";
    const view = show([
      agent("partial", { state: "editing", capabilities: { interrupt: { level: "partial", note } } as api.Capabilities }),
      agent("can", { state: "editing", capabilities: { interrupt: { level: "supported" } } as api.Capabilities }),
    ]);
    const rows = [...view.querySelectorAll('[data-testid="agents-row"]')];
    const partial = rows.find((row) => row.textContent?.includes("task of partial"))!;
    const can = rows.find((row) => row.textContent?.includes("task of can"))!;
    // Text on the row, not only a title on the button.
    expect(partial.querySelector('[data-testid="agents-stop-note"]')?.textContent).toBe(note);
    expect(can.querySelector('[data-testid="agents-stop-note"]')).toBeNull();
    fireEvent.click(partial.querySelector('[data-testid="agents-stop"]')!);
    expect(interrupt).toHaveBeenCalledWith("partial");
  });

  it("a_finished_agent_with_changes_offers_review_changes", () => {
    // "With changes" is as far as Tervin can say: it gave this agent a worktree of its own,
    // which Review reads. No count of changed files is claimed.
    const view = show([
      agent("placed", {
        state: "completed",
        placement: { kind: "isolated", tier: "worktree", worktree: {} as never },
      }),
      agent("shared", { state: "completed", placement: { kind: "shared", path: "/repo", reason: "no commits" } }),
    ]);
    const rows = [...view.querySelectorAll('[data-testid="agents-row"]')];
    const offered = rows.filter((row) => row.querySelector('[data-testid="agents-review"]'));
    expect(offered.map((row) => row.querySelector('[data-testid="agents-title"]')!.textContent)).toEqual(["task of placed"]);
    fireEvent.click(offered[0]!.querySelector('[data-testid="agents-review"]')!);
    expect(useWorkspace.getState().surface).toBe("review");
  });

  it("a_finished_agent_draws_its_last_test_result_and_running_ones_do_not", async () => {
    // Spec 048 T075: the same source as Review's line, one read per finished agent.
    const read = vi.spyOn(api, "blocksQuery").mockImplementation(async (filter) =>
      filter.thread_id === "done"
        ? [{ id: "b9", command: "cargo test", tests: { runner: "cargo", passed: 4, failed: 2, skipped: 0 } } as never]
        : [],
    );
    const view = show([agent("done", { state: "completed" }), agent("run")]);
    const line = await within(view).findByTestId("tests-line");
    expect(line.textContent).toContain("Tests: 4 passed, 2 failed");
    expect(within(view).getAllByTestId("tests-line")).toHaveLength(1);
    expect(read.mock.calls.map(([filter]) => filter.thread_id)).toEqual(["done"]);
    fireEvent.click(within(line).getByRole("button", { name: "Show failed test" }));
    expect(useWorkspace.getState().historyBlockId).toBe("b9");
  });

  it("a_tasks_terminal_opens_in_its_worktree_under_its_title", async () => {
    // The Agents row's door to the tab the Board card opens (spec 051, US8): offered where
    // Tervin placed the agent in a worktree of its own, a login shell there under the
    // Thread's title, which is the task it was given, and not bound to the Thread.
    vi.spyOn(api, "fsListDir").mockResolvedValue([]);
    useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null });
    const view = show([
      agent("placed", {
        state: "editing",
        placement: {
          kind: "isolated",
          tier: "worktree",
          worktree: { path: "/wt/placed", cwd: "/wt/placed", repo: "/repo", branch: "terv-placed" },
        },
      }),
      agent("shared", { state: "editing", placement: { kind: "shared", path: "/repo", reason: "no commits" } }),
    ]);
    const rows = [...view.querySelectorAll('[data-testid="agents-row"]')];
    const offered = rows.filter((row) => row.querySelector('[data-testid="agents-terminal"]'));
    expect(offered.map((row) => row.querySelector('[data-testid="agents-title"]')!.textContent)).toEqual(["task of placed"]);

    fireEvent.click(offered[0]!.querySelector('[data-testid="agents-terminal"]')!);

    await waitFor(() => expect(useWorkspace.getState().tabs).toHaveLength(1));
    const s = useWorkspace.getState();
    const tab = s.tabs[0]!;
    expect([tab.title, tab.titlePinned]).toEqual(["task of placed", true]);
    expect(s.panes[tab.activePaneId!]!.cwd).toBe("/wt/placed");
    expect(s.panes[tab.activePaneId!]!.threadId).toBeNull();
    expect(s.surface).toBe("terminal");
  });

  it("background_tasks_are_a_count_with_no_total", () => {
    useWorkspace.setState({
      threads: {},
      pendingApprovals: [],
      tasks: [
        {
          id: "walk",
          title: "Index the project",
          state: "running",
          started_at: new Date().toISOString(),
          progress: { done: 1200, unit: "files" },
        } as unknown as ReturnType<typeof useWorkspace.getState>["tasks"][number],
      ],
    });
    const view = render(<AgentsSurface />).container;
    expect(view.querySelector('[data-testid="deck-task-progress"]')!.textContent).toBe(`${(1200).toLocaleString()} files`);
    expect(view.querySelector('[role="progressbar"], progress')).toBeNull();
    expect(view.querySelector('[data-testid="deck-task"]')!.textContent).not.toMatch(/ of \d/);
  });
});
