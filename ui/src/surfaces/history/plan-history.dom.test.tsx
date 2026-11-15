/**
 * @vitest-environment jsdom
 *
 * Plan, History and the project's instruction list, mounted under every chrome.
 *
 * Spec 20.10.5 is the fifth of the restyle slices, and it is where two product-wide
 * changes get judged rather than assumed. Eleven of the forty-one `.label` call sites
 * are on these three surfaces, so spec 20.6's move of that rule to 10.5px uppercase mono
 * is read here for the first time at real strings; and both of these surfaces are dense
 * tabular readouts, which is where the same spec's `font-variant-numeric` sweep either
 * holds or does not.
 *
 * **The split between this file and `design/columns.test.ts` is the same one
 * `components/agents.dom.test.tsx` records.** Nothing here is laid out. jsdom performs
 * no layout and resolves no `var()`, so a claim about whether a string *fits* has to be
 * a measurement of the bundled `woff2`, and it lives there. What is provable here is
 * what the tree is made of and what won the cascade: which element wears which rule,
 * that a call site has not beaten a rule inline, and that neither surface renders
 * differently because of which chrome is on.
 *
 * The numerals are asserted in two halves and the halves cannot be merged. The named
 * list below is the set that *updates in place*: a running count, a clock, a duration,
 * which is a semantic property no scan can see. The sweep after it is mechanical and
 * narrower on purpose: a leaf whose whole text is a number with at most a short unit is
 * a cell in a column, and it is the shape that arrives later without anybody noticing.
 * A numeral inside a sentence is deliberately neither: "project root · 16.1 kB" lines up
 * with nothing, so tabular figures there would be a change nothing on screen can show.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../../lib/api";
import { CHROMES, applyChrome } from "../../design/themes";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../../lib/store";
import { dayLabel } from "../../lib/time";
import { HistorySurface } from "./HistorySurface";
import { SpecsSurface, forgetPlanRevisions } from "../specs/SpecsSurface";
import { ProjectInstructions } from "../../components/ProjectInstructions";

/** A source file, from either working directory vitest may be started in. */
function source(relative: string): string {
  for (const root of ["ui/src", "src"]) {
    const path = resolve(process.cwd(), root, relative);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`${relative} was not found from ${process.cwd()}`);
}

/**
 * A source file with its comments blanked, offsets and line numbers preserved.
 *
 * Every scan below is over what the component *draws*, and both of the sites this slice
 * moved carry the value they moved away from in the comment explaining why, so a scan
 * that read comments would fail these files against their own documentation. The same
 * treatment `design/motion.test.ts` gives `base.css`, for the same reason.
 */
function shipped(relative: string): string {
  return source(relative)
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead: string) => lead + " ".repeat(m.length - lead.length));
}

const BASE_CSS = source("design/base.css");

const THREAD_ID = "thr_plan";

/**
 * The plan event the surface reconstructs its column from.
 *
 * A fixed timestamp, because the header draws a clock out of it and two of the claims
 * below compare one rendering against another character by character.
 */
function planProposed(): api.TervinEvent {
  return {
    id: "evt_plan",
    thread_id: THREAD_ID,
    ts: "2026-01-01T09:41:07.000Z",
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "1" },
    project: "proj",
    cwd: "/Users/dev/proj",
    summary: "Proposed a plan",
    raw: null,
    links: [],
    payload: {
      type: "plan.proposed",
      steps: [
        { description: "Run the pending migration", touches: ["migrations/003.sql"] },
        { description: "Re-run the integration suite", touches: [] },
      ],
      raw_text: "1. Run the pending migration\n2. Re-run the integration suite",
    },
  } as unknown as api.TervinEvent;
}

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: THREAD_ID,
    profileId: "p1",
    runtimeId: "claude-code",
    title: "apply the pending migration",
    state: "waiting_for_permission",
    events: [planProposed()],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: {
      thread_id: THREAD_ID,
      profile_id: "p1",
      runtime_id: "claude-code",
      running: true,
      accepts_input: true,
      turn_active: false,
      metadata: {},
      permissions: null,
      capabilities: null,
      diagnostics: [],
    } as unknown as api.ThreadInfo,
    ...over,
  };
}

/** A Block, with the awkward fields fixed so a rendering is reproducible. */
function block(over: Partial<api.BlockSummary> = {}): api.BlockSummary {
  return {
    id: "blk_1",
    pane_id: "pane_1",
    thread_id: null,
    command: "cargo test --workspace",
    cwd: "/Users/dev/proj",
    host: "local",
    project: "proj",
    started_at: "2026-01-01T09:40:00.000Z",
    duration_ms: 1234,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 4096,
    output_truncated: true,
    git_branch: "main",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "test result: ok. 470 passed",
    ...over,
  };
}

const BLOCKS = [
  block(),
  block({ id: "blk_2", command: "npm run build", status: "failed", exit_code: 1, error_count: 2, duration_ms: 88_000 }),
  block({ id: "blk_3", command: "git status", duration_ms: 12, output_truncated: false }),
];

/** What `project_instructions` answers with: two files, an MCP config, one adoptable. */
function instructions(): api.ProjectInstructions {
  return {
    project_root: "/Users/dev/proj",
    discovered: {
      files: [
        { path: "/p/AGENTS.md", kind: "agents", scope: { scope: "project_root" }, bytes: 16078 },
        { path: "/p/.github/copilot-instructions.md", kind: "copilot_instructions", scope: { scope: "nested" as const, relative_dir: ".github" }, bytes: 512 },
      ],
      mcp: [
        { path: "/p/.mcp.json", kind: "project_mcp_json", servers: ["ripgrep", "sqlite"], error: null },
      ],
      truncated: false,
    },
    adoptable: [{ name: "ripgrep", source: ".mcp.json", conflicts: false }],
  } as unknown as api.ProjectInstructions;
}

beforeAll(() => {
  // jsdom implements neither, and the Block list scrolls its newest row into view.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};

  const sheet = document.createElement("style");
  sheet.textContent = BASE_CSS;
  document.head.append(sheet);
});

beforeEach(() => {
  // The view is store state since spec 048, so a test that moved it would open the next one there.
  useWorkspace.setState({ historyView: "commands" });
  // The surface keeps a session's revisions outside React so a surface switch does not
  // lose them; every case here mounts against the same Thread and would inherit the last
  // one's edit.
  forgetPlanRevisions();

  // The IPC boundary rather than the api module, for the reason
  // `history.host.dom.test.tsx` records: History's own effects go through the Tauri
  // client, and a spy on the wrapper would pass even if the wrapper sent nothing.
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (cmd: string) => {
      switch (cmd) {
        case "block_hosts_all":
          return Promise.resolve(["local"]);
        case "block_tags_all":
          return Promise.resolve([]);
        case "blocks_query":
          return Promise.resolve(BLOCKS);
        default:
          return Promise.reject(new Error(`unstubbed command: ${cmd}`));
      }
    },
  };
  vi.spyOn(api, "projectInstructions").mockResolvedValue(instructions());

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    systemAppearance: null,
    threads: { [THREAD_ID]: thread() },
    activeThreadId: THREAD_ID,
    pendingApprovals: [],
    blocks: BLOCKS,
    // Two commands still running, so the header draws both numbers it has to keep
    // apart, since a Block is written when it finishes, so a running one is in neither the
    // query nor the count it produced.
    runningBlocks: {
      pane_1: { blockId: "live-build", paneId: "pane_1", command: "cargo build", startedAt: 0 },
      pane_2: { blockId: "live-test", paneId: "pane_2", command: "vitest", startedAt: 0 },
    },
    finishedBlocks: {},
    listColumnWidth: 320,
    environment: undefined,
    notices: [],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  // The chrome is written on the document root, which outlives `cleanup()`.
  document.documentElement.removeAttribute("style");
});

/** The four renderings this slice restyles. History is two surfaces behind one tab. */
const SURFACES: Array<[name: string, element: React.ReactNode]> = [
  ["plan", <SpecsSurface key="p" />],
  ["history", <HistorySurface key="h" />],
  ["instructions", <ProjectInstructions key="i" />],
];

/** Mount one surface with a chrome applied, exactly as `App` applies it. */
function mount(element: React.ReactNode, chromeId: string) {
  applyChrome(CHROMES.find((c) => c.id === chromeId)!);
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, chromeId } });
  return render(<>{element}</>);
}

/** Mount, and wait until every asynchronous read this surface makes has landed. */
async function settled(element: React.ReactNode, chromeId: string) {
  const view = mount(element, chromeId);
  await waitFor(() => {
    expect(view.container.textContent, "a surface never finished loading").not.toContain(
      "Looking for instruction files",
    );
  });
  return view;
}

/** Every element under `root`, itself included. */
function descendants(root: HTMLElement): HTMLElement[] {
  return [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))];
}

/** A short, stable name for a failure message: the tag, its classes and its text. */
function describeElement(el: HTMLElement): string {
  const classes = el.className ? `.${el.className.trim().split(/\s+/).join(".")}` : "";
  return `${el.tagName.toLowerCase()}${classes} "${(el.textContent ?? "").slice(0, 40)}"`;
}

/** Whether an element, or anything above it inside the surface, asks for tabular figures. */
function tabular(el: HTMLElement, root: HTMLElement): boolean {
  for (let at: HTMLElement | null = el; at; at = at.parentElement) {
    if (at.classList.contains("tabular")) return true;
    if (at === root) break;
  }
  return false;
}

describe("no surface in this slice branches on the chrome", () => {
  it("renders_the_same_markup_under_every_pair_of_chromes", async () => {
    // Paper Chrome's one component rule: every difference between the chromes is a
    // token, so the tree must not know which is on. A ternary on `chromeId` reads as
    // reasonable at the call site and is invisible to any single-chrome test.
    //
    // **Every chrome `themes.ts` ships and every pair of them.** This compared Paper with
    // Graphite while there were two, and went on comparing exactly those two after Glow
    // arrived, which left the chrome a new workspace starts on out of the one claim this
    // describe block makes. Rendered once each and compared pairwise, so the cost is one
    // render per chrome rather than one per pair.
    for (const [name, element] of SURFACES) {
      const markup = new Map<string, string>();
      for (const chrome of CHROMES) {
        const view = await settled(element, chrome.id);
        // React gives each mount distinct ids. Canonicalise ids and their references
        // together so a broken label association still changes the compared markup.
        const ids = new Map<string, string>();
        const markupWithStableIds = view.container.innerHTML.replace(/_r_[a-z0-9]+_/g, (id) => {
          if (!ids.has(id)) ids.set(id, `react-id-${ids.size}`);
          return ids.get(id)!;
        });
        markup.set(chrome.id, markupWithStableIds);
        cleanup();
      }

      for (const [index, chrome] of CHROMES.entries()) {
        for (const other of CHROMES.slice(index + 1)) {
          expect(
            markup.get(other.id),
            `The ${name} surface renders different markup under ${other.id} than under ${chrome.id}.`,
          ).toBe(markup.get(chrome.id));
        }
      }
    }
  });

  it("renders_history_prompts_view_under_every_chrome_as_well", async () => {
    // The second half of History, behind its own tab: `PromptsAbout` carries two of the
    // twelve `.label` sites and the second `<em>`, and a surface reached by a click is
    // one a chrome sweep walks past.
    for (const chrome of CHROMES) {
      const view = await settled(<HistorySurface />, chrome.id);
      // The palette's route to it: prompt search has no tab since spec 048.
      act(() => useWorkspace.getState().showHistory("prompts"));
      await waitFor(() => expect(view.container.textContent).toContain("About prompt history"));
      cleanup();
    }
  });
});

describe("the section label, at the twelve call sites this slice owns", () => {
  it("draws_every_one_of_them_in_the_chromes_own_meta_face", async () => {
    // `.label` is `--font-meta`, which is IBM Plex Mono followed by the terminal chain,
    // deliberately not `--font-mono`, so a section heading does not change shape when
    // somebody changes their terminal font. jsdom resolves no `var()`, so what comes
    // back is the literal declaration that won the cascade, which is the question here:
    // whether the rule reached the element, or a call site set a face of its own.
    const seen: string[] = [];
    for (const [name, element] of SURFACES) {
      const view = await settled(element, "graphite");
      const labels = view.container.querySelectorAll<HTMLElement>(".label");
      expect(labels.length, `${name} drew no section label`).toBeGreaterThan(0);
      for (const label of labels) {
        seen.push(label.textContent ?? "");
        expect(
          getComputedStyle(label).fontFamily,
          `${name}: ${describeElement(label)} is not drawn in the chrome's meta face`,
        ).toBe("var(--font-meta)");
        expect(
          label.style.fontSize,
          `${name}: ${describeElement(label)} sets a size of its own, which beats the rung`,
        ).toBe("");
      }
      cleanup();
    }

    // The census rather than a count, so a label that disappeared and a label that
    // arrived cannot cancel out. The other two of the twelve this slice owns are in
    // History's prompts view, which is behind a tab. "Running" is not one of them; it
    // belongs to the Block list History mounts, and it draws only while something is
    // running, which the fixture arranges.
    //
    // Two of the Plan surface's three went with its supporting column and one arrived
    // with the redesign. "Expected to touch" and "Step" titled a pane that showed the
    // selected step; the files it named are chips on the row now and the description was
    // always the row's own text. "specs" is the surface kicker `SurfaceHeader` draws, and
    // it is a `.label` rather than a rule of its own precisely so that this census sees
    // it: the kicker is the section-label role in a new position, not a new role. It read
    // "plan" until phase 2b moved this component on to the Specs surface; the kicker is
    // the surface's name, not the component's.
    //
    // History made the same trade Plan did, one surface later: "Commands" was a
    // `.panel-header` label over the list, and the surface it titled now opens with
    // `SurfaceHeader`, whose kicker is "history". The word did not move; the panel
    // header under a surface title was the title said twice, and which of the two
    // histories is on screen is the view switch's job, where the word is a tab and not
    // a section label.
    //
    // The twelfth is the day kicker over each session group. It used to carry
    // `.section-label`, a copy of this rule under a name this census never read, so a
    // group heading escaped it until the two rules were unified. Computed with `dayLabel`
    // rather than written as a literal, because the fixture's timestamp is fixed and the
    // word it produces depends on the day this suite happens to run.
    //
    // The eleven above, at the top of this file and in `design/columns.test.ts`, is a
    // different count and stays eleven: that scan reads literal text between JSX tags
    // and cannot see `{group.day}`, so the twelfth call site is invisible to it before
    // and after this change. Two honest counts of the same product, not one drifting
    // out of step with the other.
    const dayKicker = dayLabel(BLOCKS[0]!.started_at);
    expect(seen.sort(), "the section labels on these three surfaces have moved").toEqual(
      [
        "About these results",
        "Could be adopted",
        "Instructions in force",
        "MCP servers",
        "Running",
        "Slowest here",
        dayKicker,
        "history",
        // The Specs surface draws two: the kicker over its title, and the label over the
        // project's spec files. The second arrived in phase 3 with the half of that
        // surface that reads `.tervin/specs/`, and it is a section label in the ordinary
        // sense: a name over a region, in the same role every other word in this list is
        // in. The other labels that region draws are behind a selection and so are not
        // here, for the reason the note below the assertion gives about "As the agent
        // wrote it".
        "spec files",
        "specs",
      ].sort(),
    );

    // And the one this slice owns that no surface draws when it opens. "As the agent
    // wrote it" captions the document under the steps taken out of it, so reaching it
    // costs a click, and a label behind an interaction is exactly the one a sweep walks
    // past, which is the argument `renders_history_prompts_view_under_every_chrome_as_well`
    // makes for History's second tab.
    const plan = await settled(<SpecsSurface />, "graphite");
    act(() => {
      (plan.container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });
    const caption = Array.from(plan.container.querySelectorAll<HTMLElement>(".label")).find(
      (el) => el.textContent === "As the agent wrote it",
    );
    expect(caption, "the document under the steps lost its caption").toBeTruthy();
    expect(getComputedStyle(caption!).fontFamily).toBe("var(--font-meta)");
    expect(caption!.style.fontSize, "the caption sets a size of its own").toBe("");
  });
});

describe("the meta numerals these surfaces redraw in place", () => {
  it("sets_the_running_count_and_the_block_count_in_tabular_figures", async () => {
    // The one the exit criterion is about. Both numbers move while the header is on
    // screen: a command finishing takes one off `running` and adds one to the count
    // beside it, and in proportional figures the whole line reflows to do it.
    const view = await settled(<HistorySurface />, "graphite");
    await waitFor(() => expect(view.container.textContent).toContain("running"));

    const header = Array.from(view.container.querySelectorAll<HTMLElement>(".meta")).find(
      (el) => /\d+ Blocks? · \d+ running/.test(el.textContent ?? ""),
    );
    expect(header, "History's header no longer names the two counts").toBeTruthy();
    expect(
      header!.classList.contains("tabular"),
      `${describeElement(header!)} redraws two counts without tabular figures.`,
    ).toBe(true);
  });

  it("sets_the_plans_clock_and_its_step_ordinals_in_tabular_figures", async () => {
    const view = await settled(<SpecsSurface />, "graphite");

    const clock = Array.from(view.container.querySelectorAll<HTMLElement>(".meta")).find(
      (el) => (el.textContent ?? "").startsWith("proposed "),
    );
    expect(clock, "the plan header no longer says when the plan was proposed").toBeTruthy();
    expect(clock!.classList.contains("tabular"), "the plan's clock is not tabular").toBe(true);

    // The ordinals are a column, and they are drawn in the interface face rather than
    // the terminal's; `design/columns.test.ts` is what measures them, and it can only
    // do that because the face is one this repository ships.
    const ordinals = Array.from(view.container.querySelectorAll<HTMLElement>(".meta.dim.tabular"));
    expect(ordinals.length, "the plan drew no step ordinals").toBe(2);
    for (const ordinal of ordinals) {
      expect(ordinal.classList.contains("mono"), "a step ordinal is in the terminal's face").toBe(false);
      expect(ordinal.style.width, "a step ordinal's column is a fixed width").toBe("");
      expect(ordinal.style.minWidth, "a step ordinal's column is not a floor").toBe("24px");
    }
  });

  it("leaves_no_bare_numeral_in_a_column_without_them", async () => {
    // The mechanical half. A leaf whose whole text is a number, optionally with a short
    // unit, is a cell in a column rather than a number in a sentence: a Block count, a
    // duration, a size, which is the shape that arrives later and lines up with
    // nothing. A numeral inside a sentence is deliberately not swept: it has nothing
    // above or below it to line up with.
    const offenders: string[] = [];
    let cells = 0;

    for (const [name, element] of SURFACES) {
      const view = await settled(element, "graphite");
      const root = view.container.firstElementChild as HTMLElement;
      for (const el of descendants(root)) {
        if (el.childElementCount > 0) continue;
        const text = (el.textContent ?? "").trim();
        if (!/^[\d.,:]+\s*[A-Za-z]{0,3}$/.test(text) || !/\d/.test(text)) continue;
        cells++;
        if (!tabular(el, root)) offenders.push(`${name}: ${describeElement(el)}`);
      }
      cleanup();
    }

    // These surfaces genuinely draw them: five fact-list values, five slowest
    // durations, two step ordinals, so a sweep finding none has stopped rendering
    // rather than proved the rule.
    expect(cells, "no numeric cell was found on any of the three surfaces").toBeGreaterThan(6);
    expect(
      offenders,
      `A numeric cell is drawn without tabular figures. It sits in a column with other ` +
        `numbers, or it is replaced in place as the value changes, and in proportional ` +
        `figures a 1 is narrower than an 8, so the column steps and the line reflows.`,
    ).toEqual([]);
  });
});

describe("History's summary is the fact list rather than a sixth key column", () => {
  it("draws_a_real_definition_list_at_the_one_pinned_key_width", async () => {
    const view = await settled(<HistorySurface />, "graphite");

    const list = view.container.querySelector<HTMLElement>("dl.fact-list");
    expect(list, "History's summary is not a fact list").toBeTruthy();
    // Four always, and Truncated when there is one; the fixture has one.
    const keys = list!.querySelectorAll("dt");
    expect(Array.from(keys).map((k) => k.textContent)).toEqual([
      "Blocks",
      "Failures",
      "With test results",
      "Output stored",
      "Truncated",
    ]);
    expect(list!.querySelectorAll("dd").length).toBe(keys.length);

    // Read back through the cascade: a key column written inline again would fail here
    // where a class check would not. `flex-basis` is the longhand the rule sets, and a
    // longhand holding no `var()` is one jsdom reports faithfully.
    for (const key of keys) {
      expect(
        getComputedStyle(key).width,
        `${describeElement(key as HTMLElement)} sets a key column of its own`,
      ).toBe("118px");
      expect((key as HTMLElement).style.width, "a fact key writes its width inline").toBe("");
    }
  });

  it("keeps_the_amber_on_a_value_the_rule_would_otherwise_outrank", async () => {
    // `.fact-list dd` sets a colour and beats `.tone-amber`, a class and a type against
    // a class alone, so a tone written on the `dd` would be silently lost, and the one
    // thing on this panel that says a number is worth looking at would stop saying it.
    const view = await settled(<HistorySurface />, "graphite");

    // The defect stated as its own assertion, because the selector below only reports
    // an absence: a tone written on the `dd` renders, reads as ink-2, and looks exactly
    // like the four facts that are not worth looking at.
    const toned = Array.from(view.container.querySelectorAll<HTMLElement>("dd")).filter((dd) =>
      /(^|\s)tone-/.test(dd.className),
    );
    expect(
      toned.map(describeElement),
      `A fact's tone is on the <dd>. \`.fact-list dd\` sets a colour at (0,1,1) and ` +
        `\`.tone-amber\` is (0,1,0), so the rule wins and the state colour is dropped ` +
        `with nothing failing. Put the tone on a span inside the value.`,
    ).toEqual([]);

    // One failed Block in the fixture and one truncated, so both amber facts are drawn.
    const amber = view.container.querySelectorAll<HTMLElement>("dd .tone-amber");
    expect(amber.length, "neither amber fact was drawn").toBe(2);
    for (const el of amber) {
      expect(el.classList.contains("tabular"), "an amber fact lost its tabular figures").toBe(true);
    }
  });
});

describe("the plan as the agent wrote it", () => {
  it("draws_both_renderings_of_it_in_one_treatment", async () => {
    // The same string is drawn twice, under the steps taken out of it and on its own
    // when the parser recognised none, and the two had become two different things: one
    // a slab at a button's corner and the other a bare `<pre>`, which matches the
    // `monospace` generic exactly and therefore falls back to the *webview's* default
    // fixed font at its default fixed size rather than to anything in this design system.
    // Both are `<textarea>` now, for the same reason: this surface is where a plan gets
    // edited, and the box under the steps is the only view of the document once they have
    // been taken out, so a read-only one there meant the plan could not be edited at
    // all. The treatment asserted below is what this test is about; the element carrying
    // it is not.
    //
    // The steps are taken out to reach it, where the redesign put it. It used to be the
    // supporting column's, drawn beside whichever step was selected; that column is gone
    // and the box is under the list, so the route to it is the control that produces the
    // list. The fixture's plan numbers its own work, which is what makes that control
    // appear at all.
    const withSteps = await settled(<SpecsSurface />, "graphite");
    act(() => {
      (withSteps.container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });
    const beside = Array.from(
      withSteps.container.querySelectorAll<HTMLElement>('[data-testid="plan-step-document"]'),
    );
    expect(beside.length, "the steps view drew no raw plan under the list").toBe(1);
    cleanup();
    // The steps just taken out are in the session's revision map, keyed by Thread and by
    // the plan's own timestamp, and the fixture's timestamp is fixed, so the second
    // mount below would restore them and never draw the document on its own. The map
    // working exactly as designed, and the reason this helper is exported.
    forgetPlanRevisions();

    // The list's rendering is a `<textarea>` now rather than a second `<pre>`: a plan
    // written as a document is edited on this surface, so the box that holds it has to
    // accept typing. Both still take `RAW_PLAN`, which is the point of the assertion
    // below: one treatment, whichever element carries it.

    // The same plan with nothing the parser recognises, which is the other rendering.
    useWorkspace.setState({
      threads: {
        [THREAD_ID]: thread({
          events: [
            {
              ...planProposed(),
              payload: {
                type: "plan.proposed",
                steps: [],
                raw_text: "I will run the migration and then re-run the suite.",
              },
            } as unknown as api.TervinEvent,
          ],
        }),
      },
    });
    const withoutSteps = await settled(<SpecsSurface />, "graphite");
    // A `<textarea>` rather than a `<pre>`: a plan written as a document is edited on
    // this surface, so the box holding it has to accept typing. The treatment asserted
    // below is unchanged, which is what this test is about; the element carrying it is
    // not.
    const alone = Array.from(
      withoutSteps.container.querySelectorAll<HTMLElement>('[data-testid="plan-document"]'),
    );
    expect(alone.length, "the list drew no raw plan when nothing parsed").toBe(1);

    for (const [where, el] of [["beside a step", beside[0]!], ["on its own", alone[0]!]] as const) {
      expect(el.classList.contains("mono"), `the raw plan ${where} is in no declared face`).toBe(true);
      expect(el.style.borderRadius, `the raw plan ${where} is not at the inner-card corner`)
        .toBe("var(--radius-chip)");
      expect(
        el.style.fontSize,
        `The raw plan ${where} is sized by the terminal's own preference. \`⌘=\` moves ` +
          `that between 9 and 32, so zooming a pane resizes an agent's prose in a ` +
          `chrome panel.`,
      ).toBe("var(--text-body)");
    }
  });

  it("takes_no_size_from_the_terminals_zoom_anywhere_on_these_surfaces", async () => {
    // The static counterpart, which catches the site a fixture does not happen to
    // render. `--font-mono-size` is right for captured output and for a command echoed
    // back; none of these three surfaces draws either.
    for (const file of [
      "surfaces/specs/SpecsSurface.tsx",
      "surfaces/history/HistorySurface.tsx",
      "components/ProjectInstructions.tsx",
    ]) {
      expect(
        shipped(file).includes("--font-mono-size"),
        `${file} sizes chrome text by the terminal's own font-size preference.`,
      ).toBe(false);
    }
  });
});

describe("the instruction list", () => {
  it("lines_its_rows_up_with_the_header_that_names_them", async () => {
    // A `.panel-header` insets its label by `--sp-6`; these rows were at `--sp-2`, so
    // every filename began seven pixels left of the word above it. The same misalignment
    // spec 20.10.2 took off the Block row and 20.10.4 off the file explorer.
    const view = await settled(<ProjectInstructions />, "graphite");
    const rows = Array.from(view.container.querySelectorAll<HTMLElement>(".row")).filter(
      (row) => row.querySelector(".mono"),
    );
    expect(rows.length, "the instruction list drew no rows").toBeGreaterThan(2);
    for (const row of rows) {
      expect(
        row.style.padding.endsWith("var(--sp-6)"),
        `${describeElement(row)} is inset by something other than the panel padding`,
      ).toBe(true);
    }
  });

  it("floors_the_kind_column_rather_than_fixing_it_because_the_face_is_the_users", async () => {
    // These labels are `.mono`, the terminal's face, which a user picks in Settings,
    // so a fixed width here would be a column no measurement settles and no `overflow`
    // rule clips. A floor cannot clip: a label wider than it pushes its own description
    // right instead of painting across it.
    const view = await settled(<ProjectInstructions />, "graphite");
    const kinds = Array.from(view.container.querySelectorAll<HTMLElement>(".mono")).filter(
      (el) => el.style.minWidth !== "",
    );
    expect(kinds.length, "the instruction list drew no kind column").toBe(3);
    for (const kind of kinds) {
      expect(kind.style.minWidth, "the kind column is off the measured width").toBe("182px");
      expect(kind.style.width, "the kind column is a fixed width again").toBe("");
    }

    // And the rem measurement it replaced is gone: `11rem` was the one number in this
    // product derived from the user agent's default font size rather than from a scale.
    expect(shipped("components/ProjectInstructions.tsx")).not.toContain("rem\"");
  });

  it("offers_the_runtime_picker_at_a_size_the_stylesheet_actually_defines", async () => {
    // It wore `input input-sm`, and `base.css` declares neither: a control claiming a
    // size nothing gives it. The element rule is what has always drawn it.
    const view = await settled(<ProjectInstructions />, "graphite");
    const select = view.getByLabelText("Runtime to report readership for");
    expect(select.className, "the runtime picker names a class the stylesheet does not have")
      .toBe("");

    // Asserted against the stylesheet rather than through the cascade, because the rule
    // that draws it is `padding: var(--sp-4) var(--sp-5)`, a shorthand jsdom cannot
    // expand, so it reports `0` whether the rule reached the element or not. What is
    // checkable here is that the two classes it wore still name nothing.
    const css = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const name of [".input", ".input-sm"]) {
      expect(
        new RegExp(`(^|[\\s,])\\${name}[\\s,{]`, "m").test(css),
        `base.css declares ${name} now, so the class the picker dropped means something.`,
      ).toBe(false);
    }
    expect(css, "the element rule that actually draws the picker is gone")
      .toMatch(/input,\s*\n\s*textarea,\s*\n\s*select \{/);
  });
});

describe("what the Plan surface says the agent is doing", () => {
  /**
   * The sentence under the plan, for a Thread in one state.
   *
   * Every case here keeps `running: true`, which is the fixture's default and the point.
   * Claude Code's session is one long-lived process, so `running` is true from launch to
   * shutdown and answers nothing about whether a turn is in flight.
   */
  async function guidanceFor(state: string): Promise<string> {
    useWorkspace.setState({
      threads: { [THREAD_ID]: thread({ state: state as ThreadView["state"] }) },
    });
    const view = await settled(<SpecsSurface />, "graphite");
    const line = Array.from(view.container.querySelectorAll<HTMLElement>(".meta")).find((el) =>
      (el.textContent ?? "").startsWith("The agent"),
    );
    expect(line, `the Plan surface says nothing about the agent in ${state}`).toBeTruthy();
    return line!.textContent ?? "";
  }

  it("does_not_report_an_idle_agent_as_working_on_something_else", async () => {
    // The defect the plan-file route made the common case. That plan arrives under
    // `Planning`, the turn then ends at `Completed`, and `running` is still true, so
    // the only test in the sentence's condition was "is this Thread waiting for a
    // permission", which a plan written to a file never is. Every reader of every such
    // plan was told the agent had moved on and was working, while it sat idle waiting
    // for them to read it.
    // The document arm, because this fixture's plan has no steps, and it names the
    // control on this screen: the textarea feeds `edited`, so *Send revised plan* is what
    // sends the revision, not a hand edit of the file the agent is asked to re-read.
    expect(await guidanceFor("completed")).toBe(
      "The agent has stopped and nothing here is gated. Edit the plan above and send the revision back as a prompt.",
    );
  });

  it("still_says_the_agent_has_moved_on_when_it_actually_has", async () => {
    // The other half, and why the fix is a state and not the removal of a sentence:
    // a Thread that proposed a plan and carried on editing really has moved past it,
    // and "Approve and continue" there sends a turn into a live run.
    expect(await guidanceFor("executing")).toContain("is working");
  });

  it("keeps_the_waiting_sentence_for_the_one_state_that_is_waiting", async () => {
    expect(await guidanceFor("waiting_for_permission")).toContain("The agent is waiting");
  });
});
