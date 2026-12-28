/**
 * @vitest-environment jsdom
 *
 * What a pane runs in, beside its folder and branch (#1010), through a real pane and the host's own
 * event. What a real shell says, and what is read for it, is held in
 * `crates/shell-integration/tests/real_shells.rs` and `crates/tervin-app/tests/pane_runs_in.rs`.
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ReadoutSwitches } from "../lib/store";
import { TerminalPane } from "../components/TerminalPane";

const PANES = ["one", "two"];
const PROD = "arn:aws:eks:eu-west-1:123456789012:cluster/payments-prod";
const NOTHING: api.PaneRunsIn = { python: null, node: null, kube: null };

// Kept across tests, because `runsin.ts` listens once for the life of the window.
const heard: Record<string, ((payload: unknown) => void)[]> = {};
let answers: Record<string, api.PaneRunsIn> = {};
const asked = vi.fn<(paneId: string, kube: boolean) => void>();

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  global.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  global.matchMedia ??= (media: string) => ({
    matches: false,
    media,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  });
});

beforeEach(async () => {
  window.localStorage.setItem("tervin.renderer.force", "dom");
  for (const quiet of ["ptyResize", "ptyClose", "uiLog", "ptyWrite"] as const) {
    vi.spyOn(api, quiet).mockResolvedValue(undefined as never);
  }
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "on").mockImplementation((async (name: string, listener: (payload: unknown) => void) => {
    (heard[name] ??= []).push(listener);
    return () => {};
  }) as never);
  let opened = 0;
  vi.spyOn(api, "ptySpawn").mockImplementation(
    async () =>
      ({ pane_id: `backend_${PANES[opened++]}`, shell: "zsh", integration_installed: true, integration_note: null }) as never,
  );
  asked.mockReset();
  answers = {
    backend_one: {
      python: { text: "app/.venv", from: "VIRTUAL_ENV=/w/app/.venv" },
      node: { text: "v22.3.0", from: "/h/.nvm/versions/node/v22.3.0/bin/node" },
      kube: { text: PROD, from: "/h/.kube/config" },
    },
    backend_two: NOTHING,
  };
  vi.spyOn(api, "paneRunsIn").mockImplementation(async (paneId, kube) => {
    asked(paneId, kube);
    return answers[paneId]!;
  });
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: Object.fromEntries(
      PANES.map((id) => [id, { id, title: "zsh", cwd: "/", remote: false, exited: false }]),
    ),
    tabs: [{ id: "t", title: "zsh", root: { type: "leaf", paneId: "one" }, activePaneId: "one" }],
    activeTabId: "t",
  } as never);
  for (const id of PANES) {
    render(
      <div data-testid={id}>
        <TerminalPane paneId={id} active={id === "one"} onFocus={() => {}} />
      </div>,
    );
    await waitFor(() => expect(useWorkspace.getState().panes[id]?.backendId).toBe(`backend_${id}`));
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const turn = (on: Partial<ReadoutSwitches>) =>
  act(async () =>
    useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, readouts: { ...DEFAULT_APPEARANCE.readouts, ...on } } }),
  );
const reported = (paneId: string) =>
  act(async () => {
    for (const listener of heard["pane://runs-in"] ?? []) listener({ paneId });
  });
/** The three, as pane `id` draws them. */
const drawn = (id: string) =>
  ["python", "node", "kube"].map(
    (kind) => screen.getByTestId(id).querySelector(`[data-testid=pane-head-${kind}]`)?.textContent ?? null,
  );

it("each_is_hidden_until_its_own_switch_is_on_and_then_drawn_in_the_pane_it_is_of", async () => {
  await reported("backend_one");
  expect(drawn("one")).toEqual([null, null, null]);
  expect(asked).not.toHaveBeenCalled();

  await turn({ python: true });
  expect(drawn("one")).toEqual(["py app/.venv", null, null]);
  // The kubeconfig is not opened for a pane that does not draw it.
  expect(asked.mock.calls.every(([, kube]) => !kube)).toBe(true);
  await turn({ node: true });
  expect(drawn("one")).toEqual([null, "node v22.3.0", null]);
  await turn({ kube: true });
  // The end is kept: it is what says production.
  expect(drawn("one")).toEqual([null, null, "k8s arn:aws:ek…cluster/payments-prod"]);
  expect(screen.getByTestId("pane-head-kube").title).toContain(PROD);
  // The other pane's shell said nothing, and is given nothing of this one's.
  expect(drawn("two")).toEqual([null, null, null]);
});

it("a_context_changed_from_one_pane_is_asked_for_again_in_the_others", async () => {
  await turn({ python: true, kube: true });
  answers.backend_one = { ...answers.backend_one!, kube: { text: "staging", from: "/h/.kube/config" } };
  await reported("backend_two");
  expect(drawn("one")).toEqual(["py app/.venv", null, "k8s staging"]);
});

it("a_label_goes_when_the_host_stops_answering_and_when_the_shell_ends", async () => {
  await turn({ node: true });
  answers.backend_one = NOTHING;
  await reported("backend_one");
  expect(drawn("one")).toEqual([null, null, null]);

  answers.backend_one = { ...NOTHING, node: { text: "v22.3.0", from: "" } };
  await reported("backend_one");
  expect(drawn("one")).toEqual([null, "node v22.3.0", null]);
  await act(async () =>
    useWorkspace.setState((s) => ({ panes: { ...s.panes, one: { ...s.panes.one!, exited: true } } })),
  );
  expect(drawn("one")).toEqual([null, null, null]);
});

it("a_label_goes_when_the_supervisor_does_and_a_late_answer_does_not_replace_a_newer_one", async () => {
  await turn({ node: true });
  const slow: ((seen: api.PaneRunsIn) => void)[] = [];
  vi.spyOn(api, "paneRunsIn").mockImplementation(() => new Promise((done) => slow.push(done)));
  await reported("backend_one");
  await reported("backend_one");
  const node = (text: string) => ({ ...NOTHING, node: { text, from: "" } });
  await act(async () => slow[1]!(node("v24.0.0")));
  await act(async () => slow[0]!(node("v18.0.0")));
  expect(drawn("one")).toEqual([null, "node v24.0.0", null]);

  await act(async () =>
    useWorkspace.setState((s) => ({ panes: { ...s.panes, one: { ...s.panes.one!, supervisorLost: "gone" } } })),
  );
  expect(drawn("one")).toEqual([null, null, null]);
});
