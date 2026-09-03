/**
 * @vitest-environment jsdom
 *
 * The three rows that leave the window, on a build that cannot leave it.
 *
 * Its own file because the absence is arranged by `vi.mock`, which is hoisted and applies
 * to every test in the module: there is no way to have the opener present for one case
 * and gone for the next inside one file, and a file that mocked it for all of them would
 * be one where nothing could assert the ordinary path.
 *
 * The state is real rather than invented. `@tauri-apps/plugin-opener` is imported
 * dynamically everywhere it is used in this tree, because it is a Tauri plugin and there is
 * no host behind it in a webview that failed to bring one up, and `ui/src/lib/strings.ts`
 * has carried a sentence for it since the document viewer landed. What is asserted here is
 * that the answer is *drawn*: three rows in this menu do nothing but hand a URL to a
 * browser, so a build with no opener has three controls with nothing behind them, and
 * `DESIGN.md` lists a silent disabled control among its instant rejects.
 *
 * Dim with the reason, not absent. A row that is not there says nothing about why it is
 * not there, and these three are the only rows in the menu that leave the window, so
 * removing them would quietly turn a menu that reaches the documentation into one that
 * never did.
 *
 * These were `appmenu.noopener.dom.test.tsx`'s claims, unchanged. The application menu
 * became the identity's menu when the v3 cluster landed and the rows went with it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Identity } from "./Identity";
import * as api from "../lib/api";
import { keymapFor } from "../lib/keymap";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";

// A build that does not carry the plugin at all: the import rejects, which is exactly
// what `loadOpener`'s `.catch(() => null)` is written for.
vi.mock("@tauri-apps/plugin-opener", () => {
  throw new Error("no opener in this build");
});

beforeEach(() => {
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    environment: {
      version: "1.0.2",
      home: "/Users/dev",
      project_root: "/Users/dev/tervin",
    } as api.ShellEnvironment,
    notices: [],
  });
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "gitIdentity").mockResolvedValue({ name: null, email: null });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The identity, with its menu open. */
function open() {
  const view = render(<Identity keymap={keymapFor({}, [])} />);
  view.container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!.click();
  return view;
}

describe("the identity menu on a build with no opener", () => {
  it("dims_every_row_that_leaves_the_window_and_says_why_at_the_foot", async () => {
    const view = open();

    for (const row of ["Documentation", "Release notes", "Report an issue"]) {
      const button = (await view.findByRole("menuitem", { name: row })) as HTMLButtonElement;
      await waitFor(() => expect(button.disabled, `${row} is still offered`).toBe(true));
    }

    // The reason is on screen, not in three tooltips. `docs/INDICATION.md` §5 says why
    // that matters: a browser dispatches no pointer events to a disabled control, so the
    // one reader who needs the sentence is the one a `title` cannot reach. The Kebab puts
    // it at the foot of the sheet and joins it to the first dimmed row with
    // `aria-describedby`, which is the half proximity alone cannot buy.
    await waitFor(() =>
      expect(view.container.querySelector(".glow-kebab-reason")?.textContent).toContain(
        "no opener",
      ),
    );
    const first = (await view.findByRole("menuitem", {
      name: "Documentation",
    })) as HTMLButtonElement;
    expect(first.getAttribute("aria-describedby")).toBe(
      view.container.querySelector(".glow-kebab-reason")?.id,
    );
  });

  it("leaves_the_rows_that_stay_in_the_window_alone", async () => {
    const view = open();

    // The other half of the claim, and the reason it is worth asserting: the opener is
    // one fact about the build, and reading it as a reason to dim Settings would be a
    // refusal spreading past what it is about.
    // At the start of the name: these three draw a chord beside the label, and it is read
    // off `keysFor` so a rebinding must not fail this file.
    for (const row of [/^Settings/, /^Keyboard shortcuts/, /^Debug log/]) {
      const button = (await view.findByRole("menuitem", { name: row })) as HTMLButtonElement;
      expect(button.disabled, `${row} was dimmed by something that is not about it`).toBe(false);
    }
  });
});
