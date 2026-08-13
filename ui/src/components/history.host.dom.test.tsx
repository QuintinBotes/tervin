/**
 * @vitest-environment jsdom
 *
 * Filtering History by the machine a command ran on.
 *
 * The claim is about the boundary and not about the component's state, so this does not
 * spy on `lib/api`. It installs `window.__TAURI_INTERNALS__` — the object the Tauri
 * client calls through, absent in jsdom — and records the command name and payload that
 * would cross to Rust. Spying on `api.blocksQuery` would pass just as happily if the
 * wrapper sent the wrong command or dropped the field on the way.
 *
 * `block_hosts_all` is answered here rather than stubbed away, because what the control
 * does when the answer has one entry is half of what is being asserted: a machine that
 * has never had a remote Block gets no control at all.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HistorySurface } from "./HistorySurface";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";

/** One call that crossed the IPC boundary. */
type Call = { cmd: string; args: Record<string, unknown> };

let calls: Call[] = [];
let hosts: string[] = [];

/** The filter of the most recent `blocks_query`, or nothing if none was issued. */
function lastFilter(): Record<string, unknown> | undefined {
  const query = [...calls].reverse().find((c) => c.cmd === "blocks_query");
  return query?.args.filter as Record<string, unknown> | undefined;
}

beforeAll(() => {
  // jsdom implements neither, and the panel calls both to keep a list pinned.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  calls = [];
  hosts = [];
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "block_hosts_all":
          return Promise.resolve(hosts);
        case "block_tags_all":
          return Promise.resolve([]);
        case "blocks_query":
          return Promise.resolve([]);
        default:
          return Promise.reject(new Error(`unstubbed command: ${cmd}`));
      }
    },
  };
  useWorkspace.setState({
    blocks: [],
    runningBlocks: {},
    finishedBlocks: {},
    appearance: DEFAULT_APPEARANCE,
    notices: [],
  });
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

/**
 * Mount History and wait for the vocabulary and the debounced first query.
 *
 * Real timers rather than fake ones: `findBy*` polls on its own schedule, and a mocked
 * clock that Testing Library does not know about stops that poll ever advancing. The
 * debounce is 140ms, well inside `waitFor`'s default patience.
 */
async function mount() {
  const view = render(<HistorySurface narrow={false} />);
  await waitFor(() => expect(lastFilter()).toBeDefined());
  return view;
}

describe("the History host filter", () => {
  it("sends the chosen host to blocks_query", async () => {
    hosts = ["build-server-07", "local"];
    await mount();

    const select = await screen.findByLabelText("Host");
    fireEvent.change(select, { target: { value: "build-server-07" } });

    await waitFor(() => expect(lastFilter()?.host).toBe("build-server-07"));
    // The rest of the filter is still built: a host is a narrowing, not a reset.
    expect(lastFilter()?.limit).toBe(300);
  });

  it("goes back to every host when the choice is cleared", async () => {
    hosts = ["build-server-07", "local"];
    await mount();

    const select = await screen.findByLabelText("Host");
    fireEvent.change(select, { target: { value: "build-server-07" } });
    await waitFor(() => expect(lastFilter()?.host).toBe("build-server-07"));

    fireEvent.change(select, { target: { value: "" } });

    // Null and not the empty string: `BlockFilter.host` is an `Option<String>` on the
    // Rust side, and `""` there would be a host nothing has ever been recorded on.
    await waitFor(() => expect(lastFilter()?.host).toBeNull());
  });

  it("offers every machine a Block was recorded on, in the order it was given", async () => {
    // Newest-used first, decided by the store. The surface must not re-sort it: the
    // machine you were on an hour ago is the one you are looking for.
    hosts = ["staging-02", "build-server-07", "local"];
    await mount();

    const select = (await screen.findByLabelText("Host")) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual([
      "",
      "staging-02",
      "build-server-07",
      "local",
    ]);
  });

  it("is absent on a machine that has never recorded a remote Block", async () => {
    // One host is no choice at all — every Block is on it, so the control could only
    // ever select everything. Absent rather than present-and-useless.
    hosts = ["local"];
    await mount();

    expect(screen.queryByLabelText("Host")).toBeNull();
    // And the query that did go out asks for every host, rather than pinning itself to
    // the only name in the vocabulary.
    expect(lastFilter()?.host).toBeNull();
  });

  it("is absent before anything has been captured", async () => {
    hosts = [];
    await mount();
    expect(screen.queryByLabelText("Host")).toBeNull();
  });
});
