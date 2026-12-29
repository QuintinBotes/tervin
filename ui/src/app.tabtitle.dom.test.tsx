/**
 * @vitest-environment jsdom
 *
 * What a tab is called, and who is allowed to decide.
 *
 * Tab titles were frozen at creation: every tab read "Shell" forever, while the OSC 0
 * and OSC 2 sequences that every shell already sends were parsed into
 * `ShellSignal::Title` and then dropped by the only thing that saw them. So a pane
 * running `vim` and a pane sitting at a prompt were indistinguishable in the strip.
 *
 * Three sources now decide, and the order between them is the behaviour worth testing:
 *
 *   - a name someone typed, which is pinned and outranks everything;
 *   - the title of the pane the tab is focused on, which follows focus rather than
 *     picking a winner between two shells in a split;
 *   - the tab's own name, for a pane whose program has never said anything.
 *
 * The event is delivered here to whatever actually subscribed to `pane://title`, so a
 * handler that stopped filtering on the pane id — the mistake that made `pane://cwd`
 * silently do nothing for as long as it existed — fails here rather than passing on a
 * fixture. `pty_spawn` has no Rust behind it in this lane and answers in the shape the
 * backend defines; the arrangement is `app.tabclose.dom.test.tsx`'s, for the reason
 * given there.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { tabDisplayTitle, useWorkspace, type Pane } from "./lib/store";
import { leaf, serialise } from "./lib/panes";
import { SESSION_VERSION, buildSnapshot } from "./lib/session";

/** Every handler currently subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;
/** The directory each spawned pane was opened in, in spawn order. */
let spawnedIn: string[];

/** The directory `App`'s own `makePane` gives a fresh pane when nothing is known. */
const FIRST_PANE = ".";
/** The id the backend hands back for that pane. */
const FIRST_BACKEND = `backend-${FIRST_PANE}`;

function backend(): void {
  listeners = new Map();
  spawnedIn = [];

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    const key = request.cwd ?? "";
    spawnedIn.push(key);
    return {
      pane_id: `backend-${key}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });

  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await settle();
}

/**
 * Let the browser catch up.
 *
 * The pane starts its shell from a pair of frame callbacks, so this drains the timer
 * queue rather than waiting a duration. A ceiling, not an expectation.
 */
async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** Wait until `count` panes have spawned, or fail saying how far it got. */
async function panesReady(count: number): Promise<void> {
  for (let i = 0; i < 60 && spawnedIn.length < count; i++) await settle(1);
  if (spawnedIn.length < count) {
    throw new Error(`only ${spawnedIn.length} of ${count} panes called pty_spawn`);
  }
  // One more round for the `.then` that records the backend's pane id.
  await settle();
}

/** What each tab in the strip reads, left to right. */
function stripTitles(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[data-testid="surface-area"] [role="tab"] .truncate')].map(
    (el) => el.textContent ?? "",
  );
}

/** The nth tab's button. */
function tabAt(container: HTMLElement, index: number): HTMLElement {
  const tabs = [...container.querySelectorAll<HTMLElement>('[data-testid="surface-area"] [role="tab"]')];
  const tab = tabs[index];
  if (!tab) throw new Error(`no tab at index ${index}; the strip has ${tabs.length}`);
  return tab;
}

/** The rename field, or null when nothing is being renamed. */
function renameField(container: HTMLElement): HTMLInputElement | null {
  return container.querySelector<HTMLInputElement>('input[aria-label="Tab name"]');
}

/** Double-click a tab, type a name, and answer with `key`. */
async function renameTo(container: HTMLElement, index: number, name: string, key: string) {
  await act(async () => {
    fireEvent.doubleClick(tabAt(container, index));
  });
  const field = renameField(container);
  if (!field) throw new Error("double-clicking the tab opened no rename field");
  await act(async () => {
    fireEvent.change(field, { target: { value: name } });
    fireEvent.keyDown(field, { key });
  });
  await settle(1);
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

// `App` listens on `window` with capture, so a surviving instance would answer the
// next test's keys as well as its own.
afterEach(cleanup);

describe("a title the program in the pane sets", () => {
  it("names_the_tab_the_pane_is_in", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    expect(stripTitles(container)).toEqual(["Shell"]);

    await emit("pane://title", { paneId: FIRST_BACKEND, title: "build" });
    expect(stripTitles(container)).toEqual(["build"]);

    // And it keeps following: the shell rewrites the title at the next prompt, and the
    // tab going back to what the shell says is the whole of the unpinned behaviour.
    //
    // `proj` and not `~/proj`, because what the shell says at a prompt is a path and a
    // tab wears its last segment — the strip is otherwise a row of identical
    // `user@host:~/…` labels. `store.tabtitle.test.ts` holds the shapes; what is being
    // tested here is that the tab still follows.
    await emit("pane://title", { paneId: FIRST_BACKEND, title: "~/proj" });
    expect(stripTitles(container)).toEqual(["proj"]);
  });

  it("wears_the_directory_and_names_the_whole_path_on_hover", async () => {
    // The report this shortening answers, in the form it arrived: zsh's stock
    // `%n@%m:%~`, which every tab in a strip would otherwise wear the first forty
    // characters of. Nothing is stored differently — the tooltip reads the pane's
    // `oscTitle` back out whole, which is the only thing cutting the path loses.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await emit("pane://title", {
      paneId: FIRST_BACKEND,
      title: "quintinbotes@Quintins-MacBook-Pro:~/Projects/tervin",
    });
    expect(stripTitles(container)).toEqual(["tervin"]);

    const label = tabAt(container, 0).querySelector(".truncate");
    expect(label?.getAttribute("title")).toBe(
      "quintinbotes@Quintins-MacBook-Pro:~/Projects/tervin",
    );
  });

  it("goes_back_to_the_tabs_own_name_when_the_program_clears_it", async () => {
    // `printf '\033]0;\007'` is a program putting the title back, not renaming the tab
    // to nothing. A tab with an empty label is unclickable in practice and says less
    // than "Shell" does.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await emit("pane://title", { paneId: FIRST_BACKEND, title: "build" });
    await emit("pane://title", { paneId: FIRST_BACKEND, title: "" });
    expect(stripTitles(container)).toEqual(["Shell"]);
  });

  it("is_ignored_when_it_names_a_pane_this_one_is_not", async () => {
    // The backend names a pane by the id it generated in `pty_spawn`; the store keys
    // panes by the id the UI made before the shell existed. A listener that stopped
    // comparing them would retitle every tab in the workspace from whichever pane
    // spoke last, and nothing else in the suite would notice.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await emit("pane://title", { paneId: "backend-some-other-pane", title: "not mine" });
    expect(stripTitles(container)).toEqual(["Shell"]);
  });

  it("names_every_pane_in_a_split_and_does_not_flicker_with_focus", async () => {
    // Two panes in one tab, retitling independently. A strip that showed the most
    // recent title would flicker between them while both are at a prompt. The design names
    // a split by both of its panes (`shop-api, shop-web`), in tree order, so moving focus
    // changes nothing about the name either.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    const second: Pane = {
      id: "pane-second",
      title: "Shell",
      cwd: "/second",
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
    };
    await act(async () => {
      useWorkspace.getState().addPane(second);
    });
    await panesReady(2);

    await emit("pane://title", { paneId: FIRST_BACKEND, title: "first" });
    await emit("pane://title", { paneId: "backend-/second", title: "second" });
    expect(stripTitles(container)).toEqual(["first, second"]);

    const firstPaneId = Object.keys(useWorkspace.getState().panes).find((id) => id !== second.id);
    if (!firstPaneId) throw new Error("the workspace lost the pane it started with");
    await act(async () => {
      useWorkspace.getState().setActivePane(firstPaneId);
    });
    expect(stripTitles(container)).toEqual(["first, second"]);
  });
});

describe("a name someone typed", () => {
  it("survives_the_next_title_the_program_sets", async () => {
    // The reason renaming pins at all. Without it a rename would last until the next
    // prompt, which is to say a fraction of a second.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await emit("pane://title", { paneId: FIRST_BACKEND, title: "build" });
    await renameTo(container, 0, "deploy", "Enter");
    expect(stripTitles(container)).toEqual(["deploy"]);
    expect(renameField(container)).toBeNull();

    await emit("pane://title", { paneId: FIRST_BACKEND, title: "build" });
    expect(stripTitles(container)).toEqual(["deploy"]);
  });

  it("is_not_taken_when_the_rename_is_cancelled", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await emit("pane://title", { paneId: FIRST_BACKEND, title: "build" });
    await renameTo(container, 0, "deploy", "Escape");

    expect(renameField(container)).toBeNull();
    expect(stripTitles(container)).toEqual(["build"]);
    // And Escape must not have pinned it either — a cancelled rename that quietly
    // froze the title would be worse than one that took.
    await emit("pane://title", { paneId: FIRST_BACKEND, title: "test" });
    expect(stripTitles(container)).toEqual(["test"]);
  });

  it("hands_the_keyboard_back_to_the_tab_when_the_field_closes_at_a_keypress", async () => {
    // The field replaces the whole tab button rather than sitting inside it, so closing
    // it left `document.activeElement` on `<body>` — from where the strip answers no
    // arrow keys and Tab restarts at the top of the document. For somebody using the
    // keyboard alone that is the rename having ended somewhere else entirely.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await renameTo(container, 0, "deploy", "Enter");
    // The tab, found again after the render that closed the field: React draws a new
    // button, so the claim is about which tab holds the keyboard and not about a node.
    expect(document.activeElement).toBe(tabAt(container, 0));

    // And Escape, which writes nothing and still has to land somewhere.
    await renameTo(container, 0, "discarded", "Escape");
    expect(document.activeElement).toBe(tabAt(container, 0));
  });

  it("is_given_back_to_the_pane_by_renaming_to_nothing", async () => {
    // The only way out of a pin. A control with no undo is one people stop using.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await renameTo(container, 0, "deploy", "Enter");
    await emit("pane://title", { paneId: FIRST_BACKEND, title: "build" });
    expect(stripTitles(container)).toEqual(["deploy"]);

    await renameTo(container, 0, "   ", "Enter");
    expect(stripTitles(container)).toEqual(["build"]);
  });

  it("replaces_the_tab_rather_than_nesting_a_field_inside_a_button", async () => {
    // A `<button>` may not contain interactive content, and this is the case where
    // that stops being pedantry: a text field inside a control that answers Space by
    // activating would end the rename halfway through a name with a space in it.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await act(async () => {
      fireEvent.doubleClick(tabAt(container, 0));
    });
    const field = renameField(container);
    expect(field).not.toBeNull();
    expect(field!.closest("button")).toBeNull();

    await act(async () => {
      fireEvent.change(field!, { target: { value: "two words" } });
      fireEvent.keyDown(field!, { key: "Enter" });
    });
    expect(stripTitles(container)).toEqual(["two words"]);
  });
});

describe("finding the rename at all", () => {
  it("opens_the_same_field_from_a_right_click_as_from_a_double_click", async () => {
    // The defect this answers is not a broken rename — the rename worked. It is that the
    // only route to it was a double-click nothing named, which for everybody who had not
    // been told is a capability the product does not have.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await act(async () => {
      fireEvent.contextMenu(tabAt(container, 0), { clientX: 40, clientY: 40 });
    });
    const menu = document.querySelector('[data-testid="tab-menu"]');
    if (!menu) throw new Error("right-clicking a tab opened no menu");
    const rename = [...menu.querySelectorAll("button")].find(
      (b) => b.textContent === "Rename tab",
    );
    if (!rename) throw new Error("the tab menu offers no rename");

    await act(async () => {
      fireEvent.click(rename);
    });

    // The same field, and seeded the same way — with what the tab currently reads, so a
    // tab wearing its pane's title starts from that title rather than from blank.
    const field = renameField(container);
    if (!field) throw new Error("the menu's rename opened no field");
    expect(field.value).toBe("Shell");
    await act(async () => {
      fireEvent.change(field, { target: { value: "deploy" } });
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(stripTitles(container)).toEqual(["deploy"]);
    // And it pins, exactly as the double-click's does: one rename in the file, reached
    // two ways.
    expect(useWorkspace.getState().tabs[0]!.titlePinned).toBe(true);
    // The menu is gone once it has been answered.
    expect(document.querySelector('[data-testid="tab-menu"]')).toBeNull();
  });

  it("leaves_the_menu_without_renaming_when_it_is_dismissed", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await act(async () => {
      fireEvent.contextMenu(tabAt(container, 0), { clientX: 40, clientY: 40 });
    });
    expect(document.querySelector('[data-testid="tab-menu"]')).not.toBeNull();

    // Escape, pressed where focus is, which a menu opened by the pointer does not take.
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });
    expect(document.querySelector('[data-testid="tab-menu"]')).toBeNull();
    await act(async () => {
      fireEvent.contextMenu(tabAt(container, 0), { clientX: 40, clientY: 40 });
    });

    // A click anywhere else, which is how every menu on this platform is dismissed.
    await act(async () => {
      window.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(document.querySelector('[data-testid="tab-menu"]')).toBeNull();
    expect(renameField(container)).toBeNull();
    expect(useWorkspace.getState().tabs[0]!.titlePinned).toBe(false);
  });
});

describe("a pinned name after a restart", () => {
  it("comes_back_pinned_from_a_saved_session", async () => {
    // The claim the pin is for: quit, relaunch, and the tab is still called what it was
    // called — and still immune to the first title the fresh shell sets.
    backend();
    const snapshot = JSON.stringify({
      version: SESSION_VERSION,
      savedAt: "2026-08-12T00:00:00.000Z",
      tabs: [
        {
          title: "deploy",
          titlePinned: true,
          tree: serialise(leaf("saved-pane")),
          activePaneId: "saved-pane",
        },
      ],
      panes: [{ id: "saved-pane", title: "Shell", cwd: "/proj" }],
      activeTabIndex: 0,
    });
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(snapshot);

    const restored = await useWorkspace.getState().restoreSession((saved) => ({
      id: `fresh-${saved.id}`,
      title: saved.title,
      cwd: saved.cwd,
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
    }));
    expect(restored).toBe(true);

    const shown = () => {
      const s = useWorkspace.getState();
      return tabDisplayTitle(s.tabs[0]!, s.panes);
    };
    expect(useWorkspace.getState().tabs[0]!.titlePinned).toBe(true);
    expect(shown()).toBe("deploy");

    // The fresh shell in the restored pane names itself, and the tab does not move.
    await act(async () => {
      useWorkspace.getState().setPaneTitle("fresh-saved-pane", "~/proj");
    });
    expect(shown()).toBe("deploy");
  });
});

describe("a tab's colour (#572)", () => {
  it("is_given_from_the_tab_menu_drawn_in_the_palette_and_named_in_words", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await act(async () => {
      fireEvent.contextMenu(tabAt(container, 0), { clientX: 40, clientY: 40 });
    });
    const blue = [...document.querySelectorAll('[data-testid="tab-menu"] button')].find(
      (b) => b.textContent === "Colour: blue",
    );
    if (!blue) throw new Error("the tab menu offers no colour");
    await act(async () => {
      fireEvent.click(blue);
    });

    expect(useWorkspace.getState().tabs[0]!.colour).toBe("blue");
    const mark = tabAt(container, 0).querySelector<HTMLElement>("[data-tab-colour]");
    // A colour is never the only statement: the mark carries its name.
    expect(mark?.getAttribute("aria-label")).toBe("Colour: blue");
    expect(mark?.style.background).not.toBe("");
    // The title is untouched by it.
    expect(stripTitles(container)).toEqual(["Shell"]);

    // And it can be taken away again from the same menu.
    await act(async () => {
      fireEvent.contextMenu(tabAt(container, 0), { clientX: 40, clientY: 40 });
    });
    const none = [...document.querySelectorAll('[data-testid="tab-menu"] button')].find(
      (b) => b.textContent === "No colour",
    );
    await act(async () => {
      fireEvent.click(none!);
    });
    expect(useWorkspace.getState().tabs[0]!.colour).toBeUndefined();
    expect(tabAt(container, 0).querySelector("[data-tab-colour]")).toBeNull();
  });

  it("is_saved_with_the_session_and_comes_back_and_a_bad_value_is_dropped", async () => {
    backend();
    const tab = (id: string, colour: unknown) => ({
      title: id,
      tree: serialise(leaf(id)),
      activePaneId: id,
      colour,
    });
    const snapshot = JSON.stringify({
      version: SESSION_VERSION,
      savedAt: "2026-12-13T00:00:00.000Z",
      tabs: [tab("a", "green"), tab("b", "#ff00ff")],
      panes: [
        { id: "a", title: "Shell", cwd: "/a" },
        { id: "b", title: "Shell", cwd: "/b" },
      ],
      activeTabIndex: 0,
    });
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(snapshot);

    const restored = await useWorkspace.getState().restoreSession((saved) => ({
      id: `fresh-${saved.id}`,
      title: saved.title,
      cwd: saved.cwd,
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
    }));
    expect(restored).toBe(true);
    const tabs = useWorkspace.getState().tabs;
    expect(tabs.map((t) => t.colour)).toEqual(["green", undefined]);

    const written = buildSnapshot(useWorkspace.getState(), "now");
    expect(written.tabs.map((t) => t.colour)).toEqual(["green", undefined]);
  });
});

describe("a tab group (#572)", () => {
  function plain(cwd: string): Pane {
    return {
      id: `pane-${cwd}`,
      title: "Shell",
      cwd,
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
    };
  }

  async function fromMenu(container: HTMLElement, index: number, label: string) {
    await act(async () => {
      fireEvent.contextMenu(tabAt(container, index), { clientX: 40, clientY: 40 });
    });
    const row = [...document.querySelectorAll('[data-testid="tab-menu"] button')].find(
      (b) => b.textContent === label,
    );
    if (!row) throw new Error(`the tab menu offers no "${label}"`);
    await act(async () => {
      fireEvent.click(row);
    });
  }

  const groups = () => useWorkspace.getState().tabs.map((t) => t.group);
  const chip = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-tab-group="api"]');

  it("is_named_from_the_tab_menu_joined_collapsed_to_its_name_and_left", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    for (const cwd of ["/b", "/c"]) {
      await act(async () => {
        useWorkspace.getState().addTab();
        useWorkspace.getState().addPane(plain(cwd));
      });
    }
    await panesReady(3);

    await fromMenu(container, 0, "Group…");
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Group name"]');
    if (!field) throw new Error("Group… opened no field");
    await act(async () => {
      fireEvent.change(field, { target: { value: "api" } });
      fireEvent.keyDown(field, { key: "Enter" });
    });
    // The last tab joins from the menu and is moved beside the group's other tab.
    await fromMenu(container, 2, "Group: api");
    expect(groups()).toEqual(["api", "api", undefined]);
    expect(chip(container)?.getAttribute("aria-expanded")).toBe("true");

    // Collapsed with the keyboard on the ungrouped tab, both members leave the strip.
    const outside = useWorkspace.getState().tabs[2]!.id;
    await act(async () => useWorkspace.getState().setActiveTab(outside));
    await act(async () => {
      fireEvent.click(chip(container)!);
    });
    expect(chip(container)?.getAttribute("aria-expanded")).toBe("false");
    expect(chip(container)?.textContent).toContain("2 tabs");
    expect(stripTitles(container)).toHaveLength(1);
    await act(async () => {
      fireEvent.click(chip(container)!);
    });
    expect(stripTitles(container)).toHaveLength(3);

    // Leaving moves it past the group's last tab, so the group stays one run.
    const leaving = useWorkspace.getState().tabs[0]!.id;
    await fromMenu(container, 0, "Leave group");
    expect(groups()).toEqual(["api", undefined, undefined]);
    expect(useWorkspace.getState().tabs[1]!.id).toBe(leaving);
  });

  /** Open the palette by its chord, type `query`, and press Return on the row it finds first. */
  async function fromPalette(container: HTMLElement, query: string, label: string, answer?: string) {
    pressKey(document.activeElement ?? document.body, "k", { meta: true });
    const box = () => document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!;
    await settle();
    expect(document.activeElement).toBe(box());
    await act(async () => {
      fireEvent.change(box(), { target: { value: query } });
    });
    const first = document.querySelector('[data-testid="palette-result"]');
    expect(first?.textContent).toContain(label);
    await act(async () => {
      fireEvent.keyDown(box(), { key: "Enter" });
    });
    if (answer !== undefined) {
      await act(async () => {
        fireEvent.change(box(), { target: { value: answer } });
      });
      await act(async () => {
        fireEvent.keyDown(box(), { key: "Enter" });
      });
    }
    await settle();
    expect(box()).toBeNull();
    expect(container.querySelector('[data-testid="tab-menu"]')).toBeNull();
  }

  it("is_made_joined_collapsed_reached_and_left_from_the_palette_and_still_shows_who_waits", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    for (const cwd of ["/b", "/c", "/d"]) {
      await act(async () => {
        useWorkspace.getState().addTab();
        useWorkspace.getState().addPane(plain(cwd));
      });
    }
    await panesReady(4);
    const [a, b, c, d] = useWorkspace.getState().tabs.map((t) => t.id) as [string, string, string, string];
    const active = () => useWorkspace.getState().activeTabId;
    const front = (id: string) => act(async () => useWorkspace.getState().setActiveTab(id));

    await front(a);
    await fromPalette(container, "group this tab", "Group this tab…", "api");
    await front(b);
    await fromPalette(container, "move this tab to group", "Move this tab to group: api");
    await front(c);
    await fromPalette(container, "group this tab", "Group this tab…", "web");
    expect(groups()).toEqual(["api", "api", "web", undefined]);

    // From the ungrouped tab, "the others" is every group; an expand names the state it is in.
    await front(d);
    await fromPalette(container, "collapse the other", "Collapse the other groups");
    expect(stripTitles(container)).toHaveLength(1);
    await fromPalette(container, "expand group: web", "Expand group: web");
    expect(stripTitles(container)).toHaveLength(2);
    await fromPalette(container, "collapse group: web", "Collapse group: web");
    expect(stripTitles(container)).toHaveLength(1);

    // An agent in the collapsed group stops to ask: its tab is drawn, and it is announced.
    const paneOf = (tabId: string) => useWorkspace.getState().tabs.find((t) => t.id === tabId)!.activePaneId!;
    await act(async () =>
      useWorkspace.setState({
        threads: {
          thr_1: {
            id: "thr_1",
            profileId: "p1",
            runtimeId: "claude-code",
            title: "claude-1",
            state: "awaiting_input",
            events: [],
            capabilities: null,
            permissions: null,
            info: null,
            windowPaneId: paneOf(b),
          },
        },
      }),
    );
    expect(stripTitles(container)).toHaveLength(2);
    expect(document.querySelector('[data-testid="waiting-announcement"]')?.textContent).toBe(
      "1 agent is waiting on you",
    );
    expect(document.querySelector('[data-testid="waiting-slot"]')?.textContent).toContain("claude-1");

    await fromPalette(container, "go to group: api", "Go to group: api");
    expect(active()).toBe(a);
    await fromPalette(container, "leave group", "Leave group");
    expect(useWorkspace.getState().tabs.find((t) => t.id === a)!.group).toBeUndefined();
  });

  it("never_hides_the_selected_tab", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    const only = useWorkspace.getState().tabs[0]!.id;
    await act(async () => {
      useWorkspace.getState().setTabGroup(only, "api");
      useWorkspace.getState().setGroupCollapsed("api", true);
    });
    expect(stripTitles(container)).toHaveLength(1);
  });

  it("joining_its_own_group_changes_nothing_and_moving_to_a_new_one_keeps_the_old_one_whole", async () => {
    backend();
    await mountApp();
    await panesReady(1);
    for (const cwd of ["/b", "/c"]) {
      await act(async () => {
        useWorkspace.getState().addTab();
        useWorkspace.getState().addPane(plain(cwd));
      });
    }
    const ids = useWorkspace.getState().tabs.map((t) => t.id);
    const [a, b, c] = ids as [string, string, string];
    await act(async () => {
      for (const id of ids) useWorkspace.getState().setTabGroup(id, "api");
    });
    // Return on an unchanged name: no reorder, and a lone collapsed tab stays collapsed.
    await act(async () => useWorkspace.getState().setTabGroup(a, "api"));
    expect(useWorkspace.getState().tabs.map((t) => t.id)).toEqual([a, b, c]);
    await act(async () => useWorkspace.getState().setTabGroup(b, "web"));
    expect(useWorkspace.getState().tabs.map((t) => t.id)).toEqual([a, c, b]);
    await act(async () => {
      useWorkspace.getState().setGroupCollapsed("web", true);
      useWorkspace.getState().setTabGroup(b, "web");
    });
    expect(useWorkspace.getState().tabs[2]!.groupCollapsed).toBe(true);
  });

  it("a_menu_with_many_groups_stays_inside_the_window_and_scrolls", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    const first = useWorkspace.getState().tabs[0]!.id;
    await act(async () => {
      for (let i = 0; i < 30; i++) {
        useWorkspace.getState().addTab();
        useWorkspace.getState().addPane(plain(`/g${i}`));
        const s = useWorkspace.getState();
        s.setTabGroup(s.activeTabId!, `g${i}`);
      }
      useWorkspace.getState().setActiveTab(first);
    });
    await act(async () => {
      fireEvent.contextMenu(tabAt(container, 0), { clientX: 40, clientY: 400 });
    });
    const menu = document.querySelector<HTMLElement>('[data-testid="tab-menu"]')!;
    expect(parseFloat(menu.style.top)).toBeGreaterThanOrEqual(8);
    expect(menu.style.overflowY).toBe("auto");
  });

  it("a_group_change_alone_is_saved", async () => {
    backend();
    const save = vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);
    await mountApp();
    await panesReady(1);
    const debounce = () => act(() => new Promise((r) => setTimeout(r, 1400)));
    await debounce();
    save.mockClear();
    await act(async () =>
      useWorkspace.getState().setTabGroup(useWorkspace.getState().tabs[0]!.id, "api"),
    );
    await debounce();
    expect(save.mock.calls.some(([, , json]) => json.includes('"group":"api"'))).toBe(true);
  });

  it("a_tab_hidden_by_joining_a_collapsed_group_gives_the_keyboard_to_the_group", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    for (const cwd of ["/b", "/c"]) {
      await act(async () => {
        useWorkspace.getState().addTab();
        useWorkspace.getState().addPane(plain(cwd));
      });
    }
    await act(async () => {
      useWorkspace.getState().setTabGroup(useWorkspace.getState().tabs[1]!.id, "api");
      useWorkspace.getState().setGroupCollapsed("api", true);
    });
    await fromMenu(container, 0, "Group…");
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Group name"]')!;
    await act(async () => {
      fireEvent.change(field, { target: { value: "api" } });
      fireEvent.keyDown(field, { key: "Enter" });
    });
    await settle();
    expect(document.activeElement).toBe(chip(container));
  });

  it("is_saved_with_the_session_collapsed_or_not_and_a_bad_value_is_dropped", async () => {
    backend();
    const tab = (id: string, extra: Record<string, unknown>) => ({
      title: id,
      tree: serialise(leaf(id)),
      activePaneId: id,
      ...extra,
    });
    const snapshot = JSON.stringify({
      version: SESSION_VERSION,
      savedAt: "2026-12-16T00:00:00.000Z",
      tabs: [
        tab("a", { group: "api", groupCollapsed: true }),
        tab("b", { group: 7, groupCollapsed: true }),
        tab("c", { group: "  " }),
      ],
      panes: ["a", "b", "c"].map((id) => ({ id, title: "Shell", cwd: `/${id}` })),
      activeTabIndex: 0,
    });
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(snapshot);

    const restored = await useWorkspace.getState().restoreSession((saved) => ({
      id: `fresh-${saved.id}`,
      title: saved.title,
      cwd: saved.cwd,
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
    }));
    expect(restored).toBe(true);
    const tabs = useWorkspace.getState().tabs;
    expect(tabs.map((t) => [t.group, t.groupCollapsed])).toEqual([
      ["api", true],
      [undefined, undefined],
      [undefined, undefined],
    ]);

    const written = buildSnapshot(useWorkspace.getState(), "now");
    expect(written.tabs.map((t) => [t.group, t.groupCollapsed])).toEqual([
      ["api", true],
      [undefined, undefined],
      [undefined, undefined],
    ]);
  });
});
