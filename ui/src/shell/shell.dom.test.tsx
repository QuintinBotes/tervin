/**
 * @vitest-environment jsdom
 *
 * The frame the window draws around whatever surface is up.
 *
 * The v3 shell is a CSS grid: a 56px bar across the top, then a rail and the surface
 * beside it. That replaced a footer dock, a status rail along the bottom of the window, a
 * rounded frame around the panes and a notice rail between the two, and this file is what
 * says the replacement is the arrangement the design draws rather than the old one moved.
 *
 * **Every claim here is about the frame and none is about a surface.** What is inside the
 * surface area is `children`, so the shell can be mounted with a sentence in it and none of
 * the twelve surfaces, no terminal and no IPC. That is what makes this file fast, and it is
 * also the honest boundary: the shell's job is where things are, not what they say.
 *
 * The two widths are read out of `glow.css` rather than restated, because the rail declares
 * them and a second copy here would be a number that agrees with the product until somebody
 * moves it. What the shell is asserted to do is name the rail's column `auto`, which is the
 * whole of how one declaration stays one.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Shell } from "./Shell";
import { TopBar } from "./TopBar";
import * as api from "../lib/api";
import { SURFACES, runAction } from "../App";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { keymapFor } from "../lib/keymap";
import { installBrowserGaps } from "../app.harness";
import { leaf } from "../lib/panes";

/**
 * The Glow stylesheet, as text.
 *
 * The two candidate roots `design/chrome.test.ts` tries, and for the same reason: jsdom
 * rewrites `import.meta.url`, and vitest's root is `ui/` while the command is normally run
 * from the repository root.
 */
const GLOW_CSS = ((): string => {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
})();

/** A `width` out of a rule in `glow.css`, so the rail's two widths are read once. */
function railWidth(selector: string): number {
  const found = new RegExp(
    `\\n${selector.replace(/[.]/g, "\\.")}\\s*\\{[^}]*?width:\\s*(\\d+)px`,
  ).exec(GLOW_CSS.replace(/\/\*[\s\S]*?\*\//g, ""));
  if (!found) throw new Error(`glow.css declares no width for ${selector}`);
  return Number(found[1]);
}

beforeEach(() => {
  // `matchesChord` branches on the platform and jsdom reports an empty `navigator.platform`,
  // which is the branch where the primary modifier is Control. macOS is the only platform
  // Tervin claims, so the chords below are written in ⌘ and the platform is pinned to match.
  installBrowserGaps();
  useWorkspace.setState({
    surface: "terminal",
    railExpanded: false,
    railMoreOpen: false,
    unseenLogErrors: 0,
    appearance: DEFAULT_APPEARANCE,
    notices: [],
    dismissedNotices: [],
    clipboardRequests: [],
    toasts: [],
    tabs: [],
    panes: {},
    activeTabId: null,
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    tasks: [],
    gitStatus: null,
    agents: null,
    keybindings: {},
    customKeybindings: [],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mountShell() {
  const keymap = keymapFor({}, []);
  return render(
    <Shell keymap={keymap} waitingCount={0}>
      <p data-testid="a-surface">whatever is up</p>
    </Shell>,
  );
}

describe("the shell's grid", () => {
  it.each([null, "claude-opus-4-5"])(
    "keeps_the_ordered_label_groups_and_project_initial_in_a_narrow_bar_with_model_%s",
    async (model) => {
      // jsdom does not lay out grid or flex, even inside a fixed-width mount. Asserting
      // clientWidth or a DOMRect here would compare zeros and prove nothing. This checks
      // the real bar's nesting and labels; columns.test.ts holds their stylesheet rules,
      // and shell-width.e2e.ts measures the actual 1440 to 1280 loss in WebKit.
      vi.spyOn(api, "gitIdentity").mockResolvedValue({ name: "Quintin Botes", email: null });
      const root = "/Users/dev/Projects/tervin";
      useWorkspace.setState({
        environment: { project_root: root } as api.ShellEnvironment,
        agents: {
          profiles: [{
            id: "work", name: "Work account", runtime_id: "claude-code", binary: "claude",
            args: [], env: {}, model, permission_mode: null, badge: null, sensitive: false,
          }],
          profiles_path: "/Users/dev/.tervin/agents.toml", tiers: {}, model_selection: {},
          default_profile: "work", launch_options: {}, mcp_path: "/Users/dev/.tervin/mcp.json",
        },
        activeProfileId: "work",
        profileMenuOpen: false,
        gitStatus: {
          root, branch: "main", head_sha: "3f2ad19", detached: false, upstream: null,
          ahead: 0, behind: 0, files: [], dirty: true, operation_in_progress: null,
        },
        panes: {
          pane_1: {
            id: "pane_1", title: "Shell", cwd: root, threadId: null,
            exited: false, exitCode: null, bell: false,
          },
        },
        tabs: [{
          id: "tab_1", title: "Tab", titlePinned: false, root: leaf("pane_1"),
          activePaneId: "pane_1", zoomedPaneId: null,
        }],
        activeTabId: "tab_1",
      });

      // 1280 is the configured minimum, the window where the reported loss occurred.
      const view = render(
        <div style={{ width: 1280 }}>
          <TopBar keymap={keymapFor({}, [])} waitingCount={0} />
        </div>,
      );
      await waitFor(() => expect(screen.getByTestId("identity-user").textContent).toContain("Quintin Botes"));
      const cluster = view.container.querySelector(".glow-topbar-right")!;
      const facts = cluster.querySelector(".glow-topbar-facts")!;
      const launch = facts.querySelector(".glow-topbar-launch")!;
      const agent = launch.querySelector(".glow-topbar-agent")!;
      const identity = screen.getByTestId("identity-user").closest(".glow-kebab-wrap")!;
      expect(facts.parentElement).toBe(cluster);
      expect(launch.parentElement).toBe(facts);
      expect(identity.parentElement).toBe(cluster);
      expect(cluster.lastElementChild).toBe(identity);
      expect([...launch.children]).toEqual([agent, screen.getByTestId("git-chip")]);
      expect(screen.getByTestId("default-agent-chip").parentElement).toBe(agent);
      expect(screen.getByTestId("default-agent-runtime").textContent).toBe("claude-code");
      expect(screen.getByTestId("default-agent-name").textContent).toBe("Work account");
      expect(screen.queryByTestId("default-agent-model")?.textContent ?? null).toBe(model);
      expect(screen.getByTestId("git-chip-branch").textContent).toBe("main");
      // Tests locate facts by id; these classes connect the rendered facts to the
      // stylesheet's ordering rules without making test ids part of the design API.
      for (const [id, className] of [
        ["default-agent-runtime", "glow-topbar-runtime"],
        ["default-agent-name", "glow-topbar-agent-name"],
        ["git-chip-branch", "glow-topbar-branch"],
      ] as const) {
        expect(screen.getByTestId(id).classList.contains(className)).toBe(true);
      }
      if (model !== null) {
        expect(screen.getByTestId("default-agent-model").classList.contains("glow-topbar-model")).toBe(true);
      }
      const project = screen.getByTestId("identity-project");
      expect(project.textContent).toBe("tervin");
      expect(project.title).toBe(root);
      expect(project.firstElementChild?.textContent).toBe("t");
      expect(project.querySelector(".truncate")?.textContent).toBe("ervin");
    },
  );

  it("is_a_fifty_six_pixel_bar_over_a_rail_and_the_surface_beside_it", () => {
    mountShell();

    const shell = screen.getByTestId("shell");
    // The bar's height is the token rather than a literal, because `--topbar-h` is
    // `--h-56` and no surface may change it. Read off the inline style, which is where a
    // grid template has to be written for the rail's width to follow a preference.
    expect(shell.style.gridTemplateRows).toBe("var(--topbar-h) 1fr");

    // One column, and `minmax(0, 1fr)` rather than the implicit `auto` track it was. An
    // implicit track cannot go below its items' min-content, and the bar's min-content was
    // 1620, so the shell was 1620 wide in a 1280 window and in a 1440 one alike. `1fr` is
    // `minmax(auto, 1fr)` and carries the same floor, which is why the shell body's surface
    // column is written the long way too.
    expect(shell.style.gridTemplateColumns).toBe("minmax(0, 1fr)");

    const body = screen.getByTestId("shell-body");
    // `auto` and not a number: the rail declares its own two widths and this column is
    // whatever the rail came out as. A second copy of 64 here would be the number that
    // stops agreeing the day somebody moves the other one.
    expect(body.style.gridTemplateColumns).toBe("auto minmax(0, 1fr)");

    // And the order: the bar, then the rail, then the surface area.
    expect(shell.firstElementChild).toBe(screen.getByRole("banner"));
    expect(body.firstElementChild).toBe(screen.getByRole("navigation", { name: "Surfaces" }));
    expect(screen.getByTestId("surface-area").contains(screen.getByTestId("a-surface"))).toBe(true);
  });

  it("draws_the_rail_at_sixty_four_and_two_hundred_and_twenty_and_nothing_between", () => {
    // The two widths are the rail's own declaration. Asserted here because the shell is
    // the only thing that mounts it, and because "64 or 220, never a third" is the claim
    // that stops somebody making the column draggable.
    expect(railWidth(".glow-rail")).toBe(64);
    expect(railWidth(".glow-rail.is-expanded")).toBe(220);

    mountShell();
    const rail = screen.getByRole("navigation", { name: "Surfaces" });
    expect(rail.className).not.toContain("is-expanded");

    act(() => useWorkspace.setState({ railExpanded: true }));
    expect(rail.className).toContain("is-expanded");
  });
});

describe("the rail's chevron", () => {
  it("remembers_the_width_by_writing_the_rail_expanded_setting", async () => {
    // The preference is its own settings row, the pattern `inspectorOpen` and
    // `listColumnWidth` already follow. Asserted through the write rather than through the
    // store alone: a rail that expanded and forgot by the next launch is the defect.
    const api = await import("../lib/api");
    const wrote = vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);

    mountShell();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Expand the rail" }));
    });

    expect(useWorkspace.getState().railExpanded).toBe(true);
    expect(wrote).toHaveBeenCalledWith("railExpanded", "true");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Collapse the rail" }));
    });
    expect(useWorkspace.getState().railExpanded).toBe(false);
    expect(wrote).toHaveBeenCalledWith("railExpanded", "false");
  });
});

describe("the one rendering of one list", () => {
  /** The rail's surface buttons by accessible name, More's own control left out. */
  function railLabels(): (string | null)[] {
    const rail = screen.getByRole("navigation", { name: "Surfaces" });
    // The item list rather than the whole nav: the chevron at the foot is a control of the
    // rail rather than a surface on it, and it carries a label of its own.
    return [...rail.querySelectorAll(".glow-rail-items button:not(.glow-rail-more)")].map((b) =>
      b.getAttribute("aria-label"),
    );
  }
  const PRIMARY = SURFACES.filter((surface) => surface.primary);
  const FOLDED = SURFACES.filter((surface) => !surface.primary);

  it("draws_the_six_primary_surfaces_and_folds_the_other_six_under_more", () => {
    mountShell();

    // The six are named rather than derived, once, here: this is the owner's choice of
    // what a working session moves between, and a flag flipped by accident should fail
    // somewhere that says which surfaces were meant.
    expect(PRIMARY.map((surface) => surface.id)).toEqual([
      "terminal", "board", "agents", "specs", "review", "settings",
    ]);
    // On the Terminal with More closed, which is a fresh launch.
    expect(railLabels()).toEqual(PRIMARY.map((surface) => surface.label));

    act(() => fireEvent.click(screen.getByRole("button", { name: "More surfaces" })));
    // Nothing is removed: open, the rail holds all twelve, the folded six after the rest.
    expect(railLabels()).toEqual([...PRIMARY, ...FOLDED].map((surface) => surface.label));
    expect(railLabels()).toHaveLength(SURFACES.length);
  });

  it("draws_no_second_navigation_in_the_top_bar", () => {
    mountShell();
    // The tab row repeated five of the rail's surfaces a few hundred pixels from it. A
    // `tab` anywhere in the frame would be that row back.
    expect(within(screen.getByRole("banner")).queryAllByRole("tab")).toEqual([]);
    expect(within(screen.getByRole("banner")).queryByRole("tablist")).toBeNull();
  });

  it("marks_the_surface_you_are_on_exactly_once_whether_more_is_open_or_closed", () => {
    mountShell();

    // One name and a loop rather than `it.each`, because the documents cite this test by
    // name and a generated suffix is a name nothing in the source spells.
    for (const railMoreOpen of [false, true]) {
      act(() => useWorkspace.setState({ railMoreOpen }));

      for (const surface of SURFACES) {
        act(() => useWorkspace.getState().setSurface(surface.id));

        // A folded surface with More closed is the case that could mark nothing: the item
        // that would carry the mark is one the rail was not drawing.
        const current = screen
          .getByRole("navigation", { name: "Surfaces" })
          .querySelectorAll("[aria-current]");
        const where = `${surface.id} with More ${railMoreOpen ? "open" : "closed"}`;
        expect(current, `the rail marks ${where} once`).toHaveLength(1);
        expect(current[0]!.getAttribute("aria-label"), where).toBe(surface.label);
      }
    }
  });

  it("remembers_whether_more_is_open_by_writing_the_rail_more_open_setting", async () => {
    const wrote = vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
    mountShell();

    const more = screen.getByRole("button", { name: "More surfaces" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    await act(async () => {
      fireEvent.click(more);
    });
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(wrote).toHaveBeenCalledWith("railMoreOpen", "true");

    await act(async () => {
      fireEvent.click(more);
    });
    expect(useWorkspace.getState().railMoreOpen).toBe(false);
    expect(wrote).toHaveBeenCalledWith("railMoreOpen", "false");
  });

  it("says_on_more_what_a_folded_surface_is_waiting_with_while_it_is_closed", () => {
    // Debug is folded and carries a badge for errors nobody has looked at. Folding it
    // must not be a way to stop hearing about them.
    act(() => useWorkspace.setState({ unseenLogErrors: 2, railExpanded: true }));
    mountShell();

    const rail = screen.getByRole("navigation", { name: "Surfaces" });
    const more = rail.querySelector(".glow-rail-more")!;
    expect(more.getAttribute("aria-label")).toBe(
      "More surfaces, Debug, 2 errors logged since you last opened Debug",
    );
    expect(more.querySelector(".glow-rail-badge")!.textContent).toBe("2");

    act(() => fireEvent.click(more));
    // Open, Debug says it itself and More says nothing, so the two are never both drawn.
    expect(more.getAttribute("aria-label")).toBe("More surfaces");
    expect(more.querySelector(".glow-rail-badge")).toBeNull();
    expect(rail.querySelector('[aria-label^="Debug, 2 "] .glow-rail-badge')!.textContent).toBe("2");
  });

  it("moves_the_mark_when_the_chord_for_a_surface_is_dispatched", () => {
    // ⌘1 to ⌘0 and the two shifted chords, resolved from the keymap rather than written
    // out: a chord in this file would keep its shape after somebody rebound the action,
    // and then this test would be about a key that does something else.
    const keymap = keymapFor({}, []);
    mountShell();

    for (const surface of SURFACES) {
      const chord = keymap.keysFor(`surface.${surface.id}`);
      expect(chord, `surface.${surface.id} is bound to no chord`).not.toBeNull();
      expect(chord, `surface.${surface.id} is not on a numeric chord`).toMatch(/^(⇧)?⌘[0-9]$/);

      act(() => void runAction(`surface.${surface.id}`, null));

      expect(useWorkspace.getState().surface).toBe(surface.id);
      const current = screen
        .getByRole("navigation", { name: "Surfaces" })
        .querySelector("[aria-current]");
      expect(current?.getAttribute("aria-label")).toBe(surface.label);
    }
  });
});

describe("what the shell mounts once", () => {
  it("puts_the_toast_host_in_the_document_before_there_is_anything_to_say", () => {
    mountShell();

    // Mounted empty rather than with its first sentence, which is the notice rail's own
    // argument carried over: a live region that arrives together with the thing it is
    // announcing is a new node rather than a change, and a screen reader watching for
    // changes was not yet watching this one.
    const host = screen.getByTestId("toast-host");
    expect(host.getAttribute("role")).toBe("log");
    expect(host.getAttribute("aria-live")).toBe("polite");
    expect(host.textContent).toBe("");

    act(() => void useWorkspace.getState().pushNotice("Copied."));
    expect(screen.getByTestId("toast-host").textContent).toContain("Copied.");
  });

  it("draws_the_keyboard_hint_bar_under_the_surface_area_when_the_setting_is_on", () => {
    mountShell();
    expect(screen.queryByTestId("key-hints")).toBeNull();

    act(() =>
      useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, keyHints: true } }),
    );

    const hints = screen.getByTestId("key-hints");
    const area = screen.getByTestId("surface-area");
    // Under it and inside the same column, not across the window: the bar teaches keys
    // that act on what is in front of you, and the rail is beside that rather than above
    // it.
    expect(area.parentElement).toBe(hints.parentElement);
    expect(area.compareDocumentPosition(hints) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("quiet chrome, in the top bar", () => {
  const supervisor = (lost: string | null) =>
    ({ supervisor: { kind: "daemon", socket: "/tmp/tervin.sock", reason: "", lost } }) as unknown as api.ShellEnvironment;
  const quiet = (quietChrome: boolean) =>
    act(() => useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, quietChrome } }));

  it("is_on_for_a_workspace_that_has_never_been_asked", () => {
    expect(DEFAULT_APPEARANCE.quietChrome).toBe(true);
  });

  it("hides_a_daemon_dot_that_reports_nothing_wrong_and_draws_it_again_when_switched_off", () => {
    act(() => useWorkspace.setState({ environment: supervisor(null) }));
    mountShell();
    expect(screen.queryByTestId("health-dot")).toBeNull();

    quiet(false);
    expect(screen.getByTestId("health-dot").getAttribute("aria-label")).toBe("Daemon connected");
  });

  it("never_hides_a_lost_daemon", () => {
    // The lost-supervisor invariant one level up: a preference about how busy the bar
    // looks may not be the reason nobody was told the window cannot reach its panes.
    act(() => useWorkspace.setState({ environment: supervisor("the socket closed") }));
    mountShell();
    expect(screen.getByTestId("health-dot").getAttribute("aria-label")).toBe(
      "Daemon lost: the socket closed",
    );
  });

  it("keeps_both_live_regions_the_bell_and_the_palette_pill_while_quiet", () => {
    render(
      <Shell keymap={keymapFor({}, [])} waitingCount={2}>
        <p>whatever is up</p>
      </Shell>,
    );
    // The two sentences a screen reader is told and no sighted user needs, and the one
    // that says an agent is waiting has to be there with its text.
    expect(screen.getByTestId("waiting-announcement").getAttribute("aria-live")).toBe("polite");
    expect(screen.getByTestId("waiting-announcement").textContent).not.toBe("");
    expect(screen.getByTestId("finished-announcement").getAttribute("aria-live")).toBe("polite");
    expect(screen.getByTestId("bell")).toBeTruthy();
    expect(screen.getByTestId("search-field")).toBeTruthy();
  });
});

describe("where a launch lands", () => {
  it("opens_on_the_terminal_rather_than_the_board", () => {
    // The store's own initial state, which is what every launch starts from: no surface
    // is persisted, so this is the surface of a restored window as well as a first one.
    expect(useWorkspace.getInitialState().surface).toBe("terminal");
  });
});

