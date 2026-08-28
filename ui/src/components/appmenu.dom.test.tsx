/**
 * @vitest-environment jsdom
 *
 * The application menu, and the one row in it that is a claim about a capability.
 *
 * Warp's account menu opens with **Update and relaunch**. Tervin cannot relaunch itself
 * into a new version — it arrives by `brew`, by the `curl` installer or by dragging a
 * `.dmg`, and `crates/tervin-app/src/update.rs` contains no code that writes a file at
 * all — so copying that label would be a capability claimed by a menu item. What is here
 * instead is the comparison the check actually made and the command for the route, and
 * the claims below are mostly about the difference between those two things.
 *
 * Driven through the real workspace rather than through a component mounted alone,
 * because two of them cannot be made anywhere else: what the upgrade control writes has
 * to cross `ptyWrite` from a pane that really exists, and the menu's disabled state has
 * to be observed against a window that really has no focused pane.
 *
 * **What this lane cannot say.** The check itself is Rust's — the consent gate, the one
 * request, and every sentence a report carries are composed and tested in
 * `crates/tervin-app/tests/update_check.rs`, against a real listener that counts
 * connections. Nothing here asserts a sentence's wording beyond printing what arrived,
 * and `api.updateCheck` is stubbed: the claim is about what this menu does with an
 * answer, never about what the answer is.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { paneObservability } from "./TerminalPane";

/** The id the stubbed `ptySpawn` hands back, which is what `ptyWrite` must name. */
const BACKEND_PANE = "backend-pane-1";

/** What the Rust side answers when this copy came through a route it recognised. */
const THROUGH_BREW: api.UpdateReport = {
  current: "1.0.2",
  latest: "1.0.3",
  newer: true,
  sentence:
    "v1.0.3 is available, you run v1.0.2. This copy runs out of the Homebrew Cellar, " +
    "so the upgrade is `brew upgrade tervin`.",
  upgrade_commands: ["brew upgrade tervin"],
};

/** And when it could not tell, which is the answer that lists every route. */
const ROUTE_UNKNOWN: api.UpdateReport = {
  current: "1.0.2",
  latest: "1.0.3",
  newer: true,
  sentence:
    "v1.0.3 is available, you run v1.0.2. Tervin cannot tell how this copy was " +
    "installed, so every route is listed: the curl installer, `brew upgrade tervin` " +
    "if it came through Homebrew, or download the new .dmg from the releases page.",
  upgrade_commands: [
    "curl -fsSL https://raw.githubusercontent.com/QuintinBotes/tervin/main/packaging/install.sh | sh",
    "brew upgrade tervin",
    "Download the new .dmg: https://github.com/QuintinBotes/tervin/releases/latest",
  ],
};

/** Nothing to upgrade to, which is the state the menu must draw no affordance for. */
const UP_TO_DATE: api.UpdateReport = {
  current: "1.0.2",
  latest: "1.0.2",
  newer: false,
  sentence: "You run v1.0.2, which is the latest release.",
  upgrade_commands: [],
};

/** Settings written, most recent last. */
let saved: [string, string][];

beforeAll(() => {
  installBrowserGaps();
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  saved = [];

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: BACKEND_PANE,
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The pane the window opened for itself. */
function activePaneId(): string {
  const state = useWorkspace.getState();
  const tab = state.tabs.find((x) => x.id === state.activeTabId);
  const paneId = tab?.activePaneId;
  if (!paneId) throw new Error("the workspace has no focused pane");
  return paneId;
}

/**
 * Mount the workspace with a pane that can actually be written to, and with first run
 * out of the way.
 *
 * The wait is `openWorkspace`'s in `app.sendtext.dom.test.tsx`: `writeToPane` answers
 * false until the pane has a session behind it, so a test that pressed the upgrade
 * control the moment a tab existed would be asserting against a refusal.
 *
 * The dismissal is not tidying. `settingsGet` answers null for everything this file does
 * not stub, so every mount here is a first run — and first run is in `overlayOpen`, which
 * puts `App`'s key handler in the `overlay` context where Escape resolves to
 * `overlay.close` and is consumed on `window` in capture before this menu's own handler
 * can see it. That is correct behaviour, and it is also not the state anybody opens this
 * menu in: the flow's scrim covers the dock.
 */
async function openWorkspace(): Promise<RenderResult> {
  const view = await mountApp();
  await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
  act(() => useWorkspace.setState({ onboardingOpen: false }));
  return view;
}

/** Open the menu and wait for the card. */
async function openMenu(view: RenderResult): Promise<HTMLElement> {
  fireEvent.click(await view.findByTestId("app-menu-button"));
  return view.findByTestId("app-menu");
}

/** The consent switch as the database holds it, before the window is mounted. */
function consent(on: boolean): void {
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) =>
    key === api.UPDATE_CHECK_KEY ? (on ? "true" : "false") : null,
  );
}

/** What `writeToPane` sent, decoded back from the bytes it wrote. */
function written(): string[] {
  const write = api.ptyWrite as unknown as ReturnType<typeof vi.fn>;
  return write.mock.calls.map((call) => new TextDecoder().decode(call[1] as Uint8Array));
}

describe("what the application menu says about updates", () => {
  it("asks_nothing_of_github_while_the_switch_is_off_and_says_so_rather_than_nothing", async () => {
    consent(false);
    const check = vi.spyOn(api, "updateCheck").mockResolvedValue(THROUGH_BREW);
    const view = await openWorkspace();
    const menu = await openMenu(view);

    // The sentence, not an absence. Drawing nothing here would leave "nobody has asked"
    // looking exactly like "there is nothing newer", and the second of those is a claim
    // the check never made.
    const off = await view.findByTestId("app-menu-update-off");
    expect(off.textContent).toContain("has not asked");
    expect(menu.querySelector('[data-testid="app-menu-update"]')).toBeNull();

    // And the gate held on this side too. The Rust gate would have refused anyway —
    // `update::check` reads the stored answer before any client exists — but a menu that
    // relied on that would be one that opens a socket every time it is pressed on a build
    // whose gate had been changed.
    expect(check).not.toHaveBeenCalled();
  });

  it("stores_consent_without_exercising_it", async () => {
    consent(false);
    const check = vi.spyOn(api, "updateCheck").mockResolvedValue(THROUGH_BREW);
    const view = await openWorkspace();
    await openMenu(view);

    fireEvent.click(await view.findByTestId("app-menu-allow"));

    await waitFor(() => expect(saved).toEqual([[api.UPDATE_CHECK_KEY, "true"]]));
    // Consenting to a capability and exercising it are two decisions, which is the
    // arrangement Settings → About already has. A check that ran here would make the
    // switch a request button wearing a switch's label.
    expect(check).not.toHaveBeenCalled();
    expect(await view.findByTestId("app-menu-check")).toBeTruthy();
  });

  it("draws_no_update_affordance_when_the_check_found_nothing_newer", async () => {
    consent(true);
    vi.spyOn(api, "updateCheck").mockResolvedValue(UP_TO_DATE);
    const view = await openWorkspace();
    const menu = await openMenu(view);

    // The comparison the report made, and nothing under it. This is the state the whole
    // "only when there is something to draw" rule protects: a permanent Update row lives
    // here, greyed or not, and teaches the eye to skip the block that will one day carry
    // a version number.
    const current = await view.findByTestId("app-menu-update-current");
    expect(current.textContent).toBe(UP_TO_DATE.sentence);
    expect(menu.querySelector('[data-testid="app-menu-update"]')).toBeNull();
    expect(menu.querySelector('[data-testid="app-menu-update-type"]')).toBeNull();
  });

  it("shows_both_versions_and_hands_over_the_command_for_the_route", async () => {
    consent(true);
    vi.spyOn(api, "updateCheck").mockResolvedValue(THROUGH_BREW);
    const view = await openWorkspace();
    await openMenu(view);

    // The Rust side's own sentence, verbatim: it is what names both versions and the
    // route, and this component composes no comparison of its own.
    const sentence = await view.findByTestId("app-menu-update-sentence");
    expect(sentence.textContent).toBe(THROUGH_BREW.sentence);

    // The control is the command. A label saying anything else would be a second name
    // for the thing that is about to be typed.
    const button = (await view.findByTestId("app-menu-update-type")) as HTMLButtonElement;
    expect(button.textContent).toBe("brew upgrade tervin");
    expect(button.disabled).toBe(false);
  });

  it("types_the_command_at_the_prompt_and_appends_no_carriage_return", async () => {
    consent(true);
    vi.spyOn(api, "updateCheck").mockResolvedValue(THROUGH_BREW);
    const view = await openWorkspace();
    await openMenu(view);

    fireEvent.click(await view.findByTestId("app-menu-update-type"));

    // The claim that separates this row from Warp's. The bytes on the wire are the
    // command and nothing after it, so what happens next is a person reading their own
    // prompt and pressing Return — not an upgrade Tervin performed.
    await waitFor(() => expect(written()).toContain("brew upgrade tervin"));
    for (const bytes of written()) {
      expect(bytes, "a carriage return was appended to a command in a prompt").not.toContain(
        "\r",
      );
    }
  });

  it("offers_no_command_when_the_report_could_not_identify_the_route", async () => {
    consent(true);
    vi.spyOn(api, "updateCheck").mockResolvedValue(ROUTE_UNKNOWN);
    const view = await openWorkspace();
    const menu = await openMenu(view);

    // Every route the report listed, as text. The sentence above has just said Tervin
    // cannot tell which one this copy came through; a button picking one of them would
    // contradict it — and one of the three is not a command at all.
    const routes = [...menu.querySelectorAll('[data-testid="app-menu-update-route"]')].map(
      (el) => el.textContent,
    );
    expect(routes).toEqual(ROUTE_UNKNOWN.upgrade_commands);
    expect(menu.querySelector('[data-testid="app-menu-update-type"]')).toBeNull();
  });

  it("dims_the_command_with_the_reason_when_there_is_no_prompt_to_type_it_at", async () => {
    consent(true);
    vi.spyOn(api, "updateCheck").mockResolvedValue(THROUGH_BREW);
    const view = await openWorkspace();
    // The window with no pane in it: a real state — every tab closed — and the one in
    // which the control has nothing behind it.
    act(() => useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null }));
    await openMenu(view);

    const button = (await view.findByTestId("app-menu-update-type")) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    // Dim and not silent, which is `DESIGN.md`'s instant reject: the title says what is
    // missing rather than leaving a control that looks broken.
    expect(button.title).toContain("No pane is focused");
    // And the command is still legible on the face of it, because the label is the text
    // rather than a verb — what is lost while it is dim is the press, not the answer.
    expect(button.textContent).toBe("brew upgrade tervin");
  });

  it("shows_a_failed_check_as_a_failure_and_never_as_up_to_date", async () => {
    consent(true);
    vi.spyOn(api, "updateCheck").mockRejectedValue({
      code: "update_check",
      message:
        "The releases API could not be reached, so whether a newer release exists is " +
        "unknown: dns error",
    });
    const view = await openWorkspace();
    const menu = await openMenu(view);

    const failed = await view.findByTestId("app-menu-update-failed");
    // The Rust sentence verbatim. It says what is unknown, which is the entire
    // difference between a check that failed and a claim of being current.
    expect(failed.textContent).toContain("unknown");
    expect(menu.querySelector('[data-testid="app-menu-update-current"]')).toBeNull();
    expect(menu.querySelector('[data-testid="app-menu-update"]')).toBeNull();
  });

  it("asks_once_per_window_rather_than_once_per_press", async () => {
    consent(true);
    const check = vi.spyOn(api, "updateCheck").mockResolvedValue(UP_TO_DATE);
    const view = await openWorkspace();

    await openMenu(view);
    fireEvent.click(await view.findByTestId("app-menu-button"));
    await openMenu(view);

    // The menu is opened to find Settings far more often than to find out about a
    // release, and every open is a request to GitHub if this is wrong.
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  });
});

describe("what the application menu is not", () => {
  it("offers_no_account_no_login_and_no_paid_tier", async () => {
    consent(false);
    const view = await openWorkspace();
    const menu = await openMenu(view);
    const text = (menu.textContent ?? "").toLowerCase();

    // Four of Warp's eleven rows. Tervin has no account, no telemetry, no login and no
    // paid tier, and `COMPETITIVE-SPEC.md` section 5 refuses the hosted half permanently
    // rather than deferring it — so a row implying one would be a capability claimed by
    // a menu item, which is the cheapest way there is to break the honesty rule.
    for (const refused of ["log out", "sign in", "sign out", "upgrade to", "invite", "slack"]) {
      expect(text, `the menu offers "${refused}"`).not.toContain(refused);
    }
  });

  it("never_offers_to_perform_the_upgrade_itself", async () => {
    consent(true);
    vi.spyOn(api, "updateCheck").mockResolvedValue(THROUGH_BREW);
    const view = await openWorkspace();
    const menu = await openMenu(view);
    const text = (menu.textContent ?? "").toLowerCase();

    // The label this menu exists to not have, and the sentence that stands in its place.
    expect(text).not.toContain("relaunch");
    expect(text).not.toContain("install now");
    expect(text).toContain("tervin does not upgrade itself");
  });
});

describe("where the rest of the menu goes", () => {
  it("reaches_settings_the_keyboard_reference_and_the_log", async () => {
    consent(false);
    const view = await openWorkspace();

    for (const [row, reached] of [
      ["app-menu-settings", () => useWorkspace.getState().settingsOpen],
      ["app-menu-keyboard", () => useWorkspace.getState().referenceOpen],
      ["app-menu-log", () => useWorkspace.getState().surface === "debug"],
    ] as const) {
      await openMenu(view);
      fireEvent.click(await view.findByTestId(row));
      // Each destination is a state the shell already has, which is the point: this menu
      // is a home for routes rather than new machinery, and a row wired to nothing would
      // sit there silently instead.
      expect(reached(), `${row} reached nothing`).toBe(true);
      act(() => useWorkspace.setState({ settingsOpen: false, referenceOpen: false }));
    }
  });

  it("closes_on_escape_without_reaching_for_an_overlay_that_is_not_there", async () => {
    consent(false);
    const view = await openWorkspace();
    const menu = await openMenu(view);

    fireEvent.keyDown(menu, { key: "Escape" });

    await waitFor(() => expect(view.queryByTestId("app-menu")).toBeNull());
  });
});
