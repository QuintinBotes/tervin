/**
 * @vitest-environment jsdom
 *
 * The identity: who git would commit as, which project is open, and the rows that are
 * about Tervin rather than about what is in the window.
 *
 * ## What this menu is not
 *
 * Warp's account menu carries *Update and relaunch · What's new · Settings · Keyboard
 * shortcuts · Documentation · Feedback · View logs · Join Slack · Upgrade · Invite a friend
 * · Log out*. Four of those eleven are rows this product refuses on purpose: Tervin has no
 * account, no login, no telemetry and no paid tier, and the hosted half is refused
 * permanently rather than deferred. A row implying one would be a capability claimed by a
 * menu item, which is the cheapest way there is to break the honesty rule, and that is the
 * claim here worth a test of its own.
 *
 * A fifth, *Update and relaunch*, is absent for a different reason and it is not a refusal:
 * this tree is built from source and ships through no installer, so there is no release
 * channel for a check to read. The releases page is still a row, because past release notes
 * are a document rather than a channel.
 *
 * ## The name is git's answer and not an account
 *
 * `git config --get user.name` in the open project, which is what a commit made here would
 * be signed with, and worth drawing precisely because agents commit. Where git has no
 * answer, no name is drawn: a blank line where a name goes reads as a person whose name is
 * nothing.
 *
 * These were `appmenu.dom.test.tsx`'s claims. The application menu became this menu when
 * the v3 cluster landed, and the rows came with it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/react";
import * as api from "../lib/api";
import { keymapFor } from "../lib/keymap";
import { useWorkspace } from "../lib/store";
import { Identity } from "./Identity";

/** The identity, mounted with whatever the test put in the store. */
function mount(): RenderResult {
  return render(<Identity keymap={keymapFor({}, [])} />);
}

/** Its menu, open. */
async function open(view: RenderResult): Promise<HTMLElement> {
  fireEvent.click(view.container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!);
  return view.findByRole("menu");
}

beforeEach(() => {
  useWorkspace.setState({
    environment: {
      project_root: "/Users/dev/Projects/tervin",
      version: "2.2.0",
    } as api.ShellEnvironment,
    surface: "terminal",
    referenceOpen: false,
    notices: [],
  });
  vi.spyOn(api, "gitIdentity").mockResolvedValue({
    name: "Quintin Botes",
    email: "quintin@example.com",
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("who and where", () => {
  it("draws_the_name_git_would_commit_with_and_the_initial_from_it", async () => {
    const view = mount();

    await waitFor(() => expect(view.getByTestId("identity-user").textContent).toContain("Quintin Botes"));
    expect(view.getByTestId("identity-initial").textContent).toBe("Q");
  });

  it("names_the_project_under_it", async () => {
    const view = mount();

    // The project's leaf name, which is what every other surface in the product calls it.
    // It is here rather than beside the mark because the mark names the *application*: a
    // project name up there went stale the moment a pane walked out of the project.
    expect(view.getByTestId("identity-project").textContent).toBe("tervin");
  });

  it("draws_no_name_at_all_where_git_has_none_and_falls_back_to_the_projects_initial", async () => {
    vi.spyOn(api, "gitIdentity").mockResolvedValue({ name: null, email: null });
    const view = mount();

    // A clone on a machine with no global identity answers nothing, and so does a
    // directory that is not a repository. Neither is drawn as an empty name.
    await waitFor(() => expect(view.getByTestId("identity-initial").textContent).toBe("T"));
    expect(view.getByTestId("identity-project").textContent).toBe("tervin");
    // The disc and the project, and no third line: a name that could not be read is drawn
    // exactly as a name that is not set, which is the same absence from here.
    expect(view.getByTestId("identity-user").textContent).toBe("Ttervin");
  });
});

describe("what the menu is not", () => {
  it("offers_no_account_no_login_and_no_paid_tier", async () => {
    const view = mount();
    const menu = await open(view);
    const text = (menu.textContent ?? "").toLowerCase();

    // Four of Warp's eleven rows. Tervin has no account, no telemetry, no login and no
    // paid tier, and the hosted half is refused permanently rather than deferred, so a
    // row implying one would be a capability claimed by a menu item.
    for (const refused of ["log out", "sign in", "sign out", "upgrade to", "invite", "slack"]) {
      expect(text, `the menu offers "${refused}"`).not.toContain(refused);
    }
  });
});

describe("where the rest of the menu goes", () => {
  it("reaches_settings_the_keyboard_reference_and_the_log", async () => {
    const view = mount();

    // Matched at the start of the name rather than on the whole of it: each row draws its
    // chord beside the label, read off `keysFor`, so the accessible name carries a key
    // that a rebinding moves. Pinning it here would fail on a fact about the keymap.
    for (const [row, reached] of [
      [/^Settings/, () => useWorkspace.getState().surface === "settings"],
      [/^Keyboard shortcuts/, () => useWorkspace.getState().referenceOpen],
      [/^Debug log/, () => useWorkspace.getState().surface === "debug"],
    ] as const) {
      await open(view);
      fireEvent.click(await view.findByRole("menuitem", { name: row }));
      // Each destination is a state the shell already has, which is the point: this menu
      // is a home for routes rather than new machinery, and a row wired to nothing would
      // sit there silently instead.
      expect(reached(), `${row} reached nothing`).toBe(true);
      useWorkspace.setState({ surface: "terminal", referenceOpen: false });
    }
  });

  it("closes_on_escape_without_reaching_for_an_overlay_that_is_not_there", async () => {
    const view = mount();
    const menu = await open(view);

    fireEvent.keyDown(menu, { key: "Escape" });

    await waitFor(() => expect(view.queryByRole("menu")).toBeNull());
  });

  it("walks_its_rows_with_the_arrows_and_stops_before_the_footer_the_version_is_in", async () => {
    const view = mount();
    // Opened from the keyboard, which is a click with no pointer behind it: `detail` is 0
    // for Enter and Space on a button, and that is how the menu decides whether to take
    // the keyboard into the sheet.
    fireEvent.click(view.container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!, {
      detail: 0,
    });

    const rows = [...view.container.querySelectorAll<HTMLButtonElement>(".glow-kebab-row")];
    expect(rows.map((row) => row.textContent)).toHaveLength(6);
    expect(document.activeElement).toBe(rows[0]);

    // Six rows and a wrap, and the walk never leaves them: the version is a `<div>` in the
    // sheet's footer and not a row, so it is read where it is drawn rather than being a
    // seventh stop that does nothing when it is reached. `End` is the check that matters
    // here, because a footer written as a row is exactly what "the last thing in the menu"
    // would land on.
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(rows[rows.length - 1]);
    expect(document.activeElement!.textContent).toContain("Report an issue");
    expect(view.container.querySelector(".glow-kebab-footer")!.tagName).toBe("DIV");
    expect(
      view.container.querySelector('[data-testid="identity-version"]')!.closest("button"),
      "the build's version is a row a walk can land on",
    ).toBeNull();

    // And down from the last row is the first again rather than the footer.
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(rows[0]);
  });

  it("says_which_build_this_is_at_the_foot", async () => {
    const view = mount();
    await open(view);

    // A tree built from source has no installer receipt and no About box on the platform
    // to read it out of, so this and Settings are the two places the answer is written.
    expect((await view.findByTestId("identity-version")).textContent).toContain("2.2.0");
  });

  it("draws_the_product_mark_beside_that_version_and_names_it_nowhere", async () => {
    const view = mount();
    await open(view);

    // **This is the product's only drawing of the mark, so it is asserted where it is.**
    // The top bar's lockup is the design's wordmark image, which already has the T in it,
    // and the component would otherwise be a shipped file with no shipping reader. The
    // footer is where it belongs rather than where it was left: which application and
    // which build of it are one answer, and a person building from source has nowhere else
    // to read either.
    const footer = view.container.querySelector(".glow-kebab-footer")!;
    const mark = footer.querySelector("svg.tervin-mark");
    expect(mark, "the identity's footer no longer draws the mark").toBeTruthy();
    expect(mark!.getAttribute("width"), "the mark is not at the size 16 that section 15 pins").toBe(
      "16",
    );

    // Decorative, and the version's own element is where the mark's parent gets hovered:
    // the glow's rule reads the mark's parent rather than the glyph, so the two have to be
    // siblings for the pointer to light it.
    expect(mark!.getAttribute("aria-hidden")).toBe("true");
    expect(mark!.parentElement).toBe(
      view.container.querySelector('[data-testid="identity-version"]')!.parentElement,
    );
  });
});
