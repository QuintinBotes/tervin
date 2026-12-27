/**
 * @vitest-environment jsdom
 *
 * #956: what a program put on a pane or a Task, where it belongs. The groups are what the host
 * sends on its two events, stubbed at the IPC boundary; the words a program may not use are
 * refused there and are held by `sidecar.rs`'s tests, not here.
 */

import { Profiler } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { resetWorkspace } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { PaneContributed, TaskContributed } from "./Contributed";

let send: Map<string, (now: api.ContributionsSnapshot) => void>;
let seq = 0;
let failed: string | null;

const group = (sidecar: string, over: Partial<api.SidecarGroup>): api.SidecarGroup => ({
  sidecar,
  status: null,
  badges: [],
  rows: [],
  forms: [],
  ended: null,
  ...over,
});
const badge = (target: string, text: string, tone: api.SidecarBadge["tone"] = "neutral") => ({ target, text, tone });
const row = (id: string, target: string | null) => ({ list: "l", id, target, main: `row ${id}`, sub: null, tag: null });
const extensions = (...groups: api.SidecarGroup[]) =>
  act(async () => send.get(api.EXTENSION_CONTRIBUTIONS_EVENT)!({ seq: ++seq, groups }));
const sidecars = (...groups: api.SidecarGroup[]) =>
  act(async () => send.get(api.SIDECAR_CONTRIBUTIONS_EVENT)!({ seq: ++seq, groups }));

function pane(id: string, backendId: string): void {
  useWorkspace.setState((s) => ({
    panes: {
      ...s.panes,
      [id]: { id, title: "Shell", cwd: ".", threadId: null, exited: false, exitCode: null, bell: false, backendId },
    },
  }));
}
const heads = () => screen.queryAllByTestId("pane-head-contributed");
/** What is drawn, without what only a screen reader is given. */
const drawn = (el: Element) => [...el.children].filter((c) => !c.classList.contains("sr-only")).map((c) => c.textContent);

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
  send = new Map();
  failed = null;
  vi.spyOn(api, "on").mockImplementation(((event: string, handler: never, onFailed: () => void) => {
    if (event === failed) onFailed();
    else send.set(event, handler);
    return Promise.resolve(() => void send.delete(event));
  }) as typeof api.on);
  vi.spyOn(api, "sidecarContributions").mockResolvedValue({ seq: 0, groups: [] });
  vi.spyOn(api, "extensionContributions").mockResolvedValue({ seq: 0, groups: [] });
  pane("a", "pane-a");
  pane("b", "pane-b");
});
afterEach(cleanup);

describe("a pane's header", () => {
  it("draws_a_badge_on_its_own_pane_under_the_programs_name_until_it_is_gone", async () => {
    // A window that opened after it was sent reads it.
    vi.spyOn(api, "extensionContributions").mockResolvedValue({
      seq: 0,
      groups: [group("dev.cluster", { badges: [badge("pane-a", "dev")] })],
    });
    await act(async () => void render(<><PaneContributed paneId="a" /><PaneContributed paneId="b" /></>));
    expect(heads().map(drawn)).toEqual([["dev.clusterdev"]]);
    expect(heads()[0]!.title).toBe("From the extension dev.cluster: dev");
    await extensions(group("dev.cluster", { badges: [badge("pane-b", "prod")] }));
    expect(heads().map((h) => h.title)).toEqual(["From the extension dev.cluster: prod"]);
    // Its run ended: the host sends a list without it.
    await extensions();
    expect(heads()).toEqual([]);
    // A sidecar of the project is drawn the same way.
    await sidecars(group("indexer", { badges: [badge("pane-a", "3 todo")], ended: null }));
    expect(heads()[0]!.title).toBe("From sidecar indexer: 3 todo");
  });

  it("draws_two_by_name_and_says_the_rest_to_a_pointer_and_a_screen_reader", async () => {
    await act(async () => void render(<PaneContributed paneId="a" />));
    await extensions(...["d", "c", "b"].map((name) => group(name, { badges: [badge("pane-a", `${name}!`)] })));
    await sidecars(group("a", { badges: [badge("pane-a", "a!")] }));
    const [head] = heads();
    expect(drawn(head!)).toEqual(["aa!", "bb!", "+2"]);
    for (const name of ["a", "b", "c", "d"]) {
      expect(head!.title).toContain(`${name}: ${name}!`);
      expect(head!.querySelector(".sr-only")!.textContent).toContain(`${name}: ${name}!`);
    }
    // Nothing to press, and nothing announced on a change.
    expect(head!.querySelector("button, a, [tabindex], [role=status], [aria-live]")).toBeNull();
  });

  it("a_warning_is_a_shape_and_a_word_and_never_the_attention_or_a_verdict_colour", async () => {
    const { container } = render(<><PaneContributed paneId="a" /><TaskContributed taskId="t1" /></>);
    await act(async () => {});
    await sidecars(group("x", { badges: [badge("pane-a", "old", "warn"), badge("t1", "old", "warn")] }));
    expect(heads()[0]!.title).toBe("From sidecar x, as a warning: old");
    expect(container.querySelectorAll("svg.lucide-triangle-alert")).toHaveLength(2);
    expect(container.innerHTML).not.toMatch(/(text|bg|border)-(attention|success|destructive|primary)/);
    const source = readFileSync(join(__dirname, "Contributed.tsx"), "utf8");
    expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML|style=\{|href=|src=/);
  });

  it("an_invisible_character_that_splits_a_word_is_drawn", async () => {
    await act(async () => void render(<PaneContributed paneId="a" />));
    await extensions(group("x", { badges: [badge("pane-a", "app\u200broved")] }));
    expect(heads()[0]!.querySelector('[aria-label="code point U+200B"]')).not.toBeNull();
    expect(heads()[0]!.title).toBe("From the extension x: app[U+200B]roved");
  });

  it("an_older_list_that_arrives_later_brings_nothing_back", async () => {
    let answer!: (now: api.ContributionsSnapshot) => void;
    vi.spyOn(api, "extensionContributions").mockReturnValue(new Promise((done) => (answer = done)));
    await act(async () => void render(<PaneContributed paneId="a" />));
    const old = [group("x", { badges: [badge("pane-a", "old")] })];
    const event = send.get(api.EXTENSION_CONTRIBUTIONS_EVENT)!;
    await act(async () => event({ seq: 9, groups: [] }));
    await act(async () => event({ seq: 8, groups: old }));
    await act(async () => answer({ seq: 7, groups: old }));
    expect(heads()).toEqual([]);
  });

  it("shows_nothing_where_it_could_not_be_told_when_it_goes", async () => {
    failed = api.EXTENSION_CONTRIBUTIONS_EVENT;
    const groups = [group("x", { badges: [badge("pane-a", "dev")] })];
    vi.spyOn(api, "extensionContributions").mockResolvedValue({ seq: 1, groups });
    await act(async () => void render(<PaneContributed paneId="a" />));
    expect(heads()).toEqual([]);
  });

  it("a_change_on_one_pane_draws_no_other_and_nothing_around_it", async () => {
    const draws = { a: 0, b: 0, around: 0 };
    const Around = () => {
      draws.around += 1;
      return (
        <>
          <Profiler id="a" onRender={() => (draws.a += 1)}><PaneContributed paneId="a" /></Profiler>
          <Profiler id="b" onRender={() => (draws.b += 1)}><PaneContributed paneId="b" /></Profiler>
        </>
      );
    };
    await act(async () => void render(<Around />));
    await extensions(group("x", { badges: [badge("pane-a", "1"), badge("pane-b", "0")] }));
    const before = { ...draws };
    for (let i = 2; i < 12; i++) {
      await extensions(group("x", { badges: [badge("pane-a", `${i}`), badge("pane-b", "0")] }));
    }
    expect(draws).toEqual({ ...before, a: before.a + 10 });
  });
});

describe("a Task's card", () => {
  it("draws_a_sidecars_badge_and_its_first_rows_and_counts_the_rest", async () => {
    const { container } = render(<TaskContributed taskId="t1" />);
    await act(async () => {});
    await sidecars(
      group("indexer", {
        badges: [badge("t1", "3 todo")],
        rows: [row("1", "t1"), row("2", "t1"), row("3", "t1"), row("4", "t1"), row("5", "t2"), row("6", null)],
      }),
    );
    expect(container.textContent).toContain("From sidecar indexer: 3 todo");
    const lines = [...container.querySelectorAll("li")];
    expect(lines.map((l) => l.textContent)).toEqual(["row 1", "row 2", "row 3", "1 more in Settings, Sidecars"]);
    expect(container.querySelector("button, a, [tabindex]")).toBeNull();
    await sidecars(group("indexer", { rows: [row("5", "t2")] }));
    expect(container.innerHTML).toBe("");
  });
});
