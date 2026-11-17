/**
 * @vitest-environment jsdom
 *
 * Filtering History by the machine a command ran on.
 *
 * The claim is about the boundary and not about the component's state, so this does not
 * spy on `lib/api`. It installs `window.__TAURI_INTERNALS__`, the object the Tauri
 * client calls through and is absent in jsdom, and records the command name and payload
 * that would cross to Rust. Spying on `api.blocksQuery` would pass just as happily if the
 * wrapper sent the wrong command or dropped the field on the way.
 *
 * `block_hosts_all` is answered here rather than stubbed away, because what the control
 * does when the answer has one entry is half of what is being asserted: a machine that
 * has never had a remote Block gets no control at all.
 *
 * The second half of the surface's claim, *every command, every host*, is the column on
 * the row, and it is asserted through the same boundary: `blocks_query` answers with rows
 * carrying the hosts Rust would have written, including the empty string a Block gets when
 * OSC 7 never named a machine. That case is the one worth a test of its own. `""` is not
 * `local`; a Block that ran on the far side of an `ssh` that never loaded the hook records
 * exactly the same nothing, so drawing the local machine's name on it would be Tervin
 * naming a host it never saw.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HistorySurface } from "./HistorySurface";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import type { BlockSummary } from "../../lib/api";

/** One call that crossed the IPC boundary. */
type Call = { cmd: string; args: Record<string, unknown> };

let calls: Call[] = [];
let hosts: string[] = [];
let rows: BlockSummary[] = [];

/**
 * One row as `blocks_query` returns it.
 *
 * Written through the query rather than into `useWorkspace.blocks`, because
 * `refreshBlocks` overwrites that list with whatever comes back, so a fixture set directly
 * on the store is gone by the time the debounced first query resolves.
 */
function block(over: Partial<BlockSummary> = {}): BlockSummary {
  return {
    id: "blk_1",
    pane_id: "pane_1",
    thread_id: null,
    command: "cargo test",
    cwd: "/Users/dev/proj",
    host: "local",
    project: "proj",
    started_at: "2026-01-01T09:00:00.000Z",
    duration_ms: 1200,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 64,
    output_truncated: false,
    git_branch: "main",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "ok",
    ...over,
  };
}

/** The host each row drew, top to bottom. */
function hostColumn(): string[] {
  return screen.queryAllByTestId("block-host").map((cell) => cell.textContent ?? "");
}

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
  rows = [];
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "block_hosts_all":
          return Promise.resolve(hosts);
        case "block_tags_all":
          return Promise.resolve([]);
        case "blocks_query":
          // Every row, whatever the filter says. The host narrowing is SQL on the Rust
          // side, and answering it here would make this file assert its own stub.
          return Promise.resolve(rows);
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
  const view = render(<HistorySurface />);
  await waitFor(() => expect(lastFilter()).toBeDefined());
  return view;
}

/**
 * Opens the host Select and picks an option.
 *
 * Base UI ignores a click on an option that lands in the same instant the list opened,
 * which is how it tells a press-and-release from a click, so the list is opened and then
 * moved with the keyboard, which is the other way a person reaches an option.
 */
function chooseHost(select: HTMLElement, name: string): void {
  fireEvent.click(select);
  fireEvent.keyDown(select, { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name }));
}

describe("the History host filter", () => {
  it("sends the chosen host to blocks_query", async () => {
    hosts = ["build-server-07", "local"];
    await mount();

    const select = await screen.findByLabelText("Host");
    chooseHost(select, "build-server-07");

    await waitFor(() => expect(lastFilter()?.host).toBe("build-server-07"));
    // The rest of the filter is still built: a host is a narrowing, not a reset.
    expect(lastFilter()?.limit).toBe(300);
  });

  it("goes back to every host when the choice is cleared", async () => {
    hosts = ["build-server-07", "local"];
    await mount();

    const select = await screen.findByLabelText("Host");
    chooseHost(select, "build-server-07");
    await waitFor(() => expect(lastFilter()?.host).toBe("build-server-07"));

    chooseHost(select, "All hosts");

    // Null and not the empty string: `BlockFilter.host` is an `Option<String>` on the
    // Rust side, and `""` there would be a host nothing has ever been recorded on.
    await waitFor(() => expect(lastFilter()?.host).toBeNull());
  });

  it("offers every machine a Block was recorded on, in the order it was given", async () => {
    // Newest-used first, decided by the store. The surface must not re-sort it: the
    // machine you were on an hour ago is the one you are looking for.
    hosts = ["staging-02", "build-server-07", "local"];
    await mount();

    const select = await screen.findByLabelText("Host");
    fireEvent.click(select);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "All hosts",
      "staging-02",
      "build-server-07",
      "local",
    ]);
  });

  it("is absent on a machine that has never recorded a remote Block", async () => {
    // One host is no choice at all: every Block is on it, so the control could only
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

describe("the host column on a History row", () => {
  it("names the machine each Block was recorded on, and names the ones the filter offers", async () => {
    // The same command in two places, which is what the column is for: without it these
    // two rows differ only in a duration nobody can attribute.
    hosts = ["beta", "local"];
    rows = [
      block({ id: "blk_beta", host: "beta" }),
      block({ id: "blk_local", host: "local" }),
    ];
    await mount();

    await waitFor(() => expect(hostColumn()).toEqual(["beta", "local"]));

    // And the name drawn on the row is a name the control can act on. Two vocabularies
    // that looked alike and disagreed would be a column pointing at a filter setting
    // that returns nothing.
    const select = await screen.findByLabelText("Host");
    fireEvent.click(select);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toContain("beta");

    fireEvent.keyDown(select, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "beta" }));
    await waitFor(() => expect(lastFilter()?.host).toBe("beta"));
  });

  it("says unknown for a Block with no host, and offers no way to select unknown", async () => {
    // `store.rs` writes `''` for a Block captured before OSC 7 said anything and leaves
    // it out of `all_hosts`, so the column has a name for it and the control does not.
    // A sentinel option here would be a filter naming a machine nobody can identify.
    hosts = ["beta", "local"];
    rows = [block({ id: "blk_none", host: "" }), block({ id: "blk_beta", host: "beta" })];
    await mount();

    await waitFor(() => expect(hostColumn()).toEqual(["unknown", "beta"]));

    const select = await screen.findByLabelText("Host");
    fireEvent.click(select);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["All hosts", "beta", "local"]);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).not.toContain("unknown");

    // The word is a label and the row says so rather than leaving a reader to decide
    // whether Tervin means "here".
    const [cell] = screen.getAllByTestId("block-host");
    expect(cell!.getAttribute("title")).toContain("does not assume this one");
  });

  it("is absent on a machine that has never recorded a remote Block", async () => {
    // The column's threshold is the control's: one machine means every row carries the
    // same name, and a column that says `local` forty times distinguishes nothing.
    hosts = ["local"];
    rows = [block({ host: "local" })];
    await mount();

    await waitFor(() => expect(screen.getAllByText("cargo test").length).toBeGreaterThan(0));
    expect(hostColumn()).toEqual([]);
  });
});
