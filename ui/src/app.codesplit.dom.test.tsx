// @vitest-environment jsdom
/**
 * The two claims about the code split that are about behaviour rather than about the
 * module graph.
 *
 * `app.codesplit.test.ts` beside this file reads `App.tsx` and the built manifest, which is
 * where a claim about which chunk holds what belongs. Neither of the claims here can be
 * read out of a source file: what React does to a boundary's other children while one of
 * them is suspended, and what a reader gets when a chord names a surface whose chunk has
 * not arrived.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Suspense, lazy, useEffect, useState, type ReactElement } from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";

beforeAll(installBrowserGaps);

beforeEach(() => {
  resetWorkspace();
  // Wide enough that nothing closes a column on its own; this file makes no width claim.
  setWindowWidth(1600);
});

afterEach(cleanup);

/**
 * A child of the boundary that counts its own mounts and cleanups.
 *
 * Module-level counters rather than state, because what is being observed is precisely the
 * thing a rendered component cannot see about itself: whether React tore its effects down
 * while it was off screen.
 */
let mounts = 0;
let cleanups = 0;

function Keeper() {
  useEffect(() => {
    mounts++;
    return () => {
      cleanups++;
    };
  }, []);
  return <div data-testid="keeper">keeper</div>;
}

describe("what a suspended boundary does to the children beside the one that suspended", () => {
  it("a_suspended_boundary_hides_its_siblings_and_keeps_their_effects", async () => {
    // This is the reading that `App.tsx`, `CLAUDE.md` and `docs/ARCHITECTURE.md` all lean
    // on when they say the Terminal is a *sibling* of the boundary rather than a child of
    // it. Without it those documents assert a property of React that nothing in this
    // repository has looked at, which is the shape of claim the honesty rule is about.
    //
    // Observed on React 19.2.8 under jsdom. It is a characterisation test: it does not
    // fail on a mistake in Tervin, it fails when React changes what it does here, and that
    // is the event the three documents need to hear about, because the argument for the
    // arrangement is built on the answer rather than on the arrangement being tidy.
    //
    // Deliberately not `App` itself. The claim is about a boundary whose *other* child
    // suspends, and holding a real surface's chunk open mid-flight is not something the
    // app's own lazy factories can be asked to do.
    let release: (() => void) | null = null;
    const Slow = lazy(
      () =>
        new Promise<{ default: () => ReactElement }>((resolve) => {
          release = () => resolve({ default: () => <div data-testid="slow">slow</div> });
        }),
    );

    function Harness() {
      const [showSlow, setShowSlow] = useState(false);
      return (
        <>
          <button data-testid="go" onClick={() => setShowSlow(true)} />
          <Suspense fallback={null}>
            <Keeper />
            {showSlow && <Slow />}
          </Suspense>
        </>
      );
    }

    mounts = 0;
    cleanups = 0;
    const view = render(<Harness />);
    expect(mounts, "the keeper did not mount").toBe(1);
    expect(cleanups).toBe(0);

    act(() => view.getByTestId("go").click());

    // While the sibling is in flight. The keeper is still in the document and is still
    // mounted, which is the whole of the claim: React chose to hide it rather than to
    // delete it, and hiding does not run a cleanup.
    const hidden = document.querySelector<HTMLElement>('[data-testid="keeper"]');
    expect(hidden, "React deleted the boundary's other child instead of hiding it").not.toBeNull();
    expect(
      hidden!.style.display,
      "React left the boundary's other child visible; the fallback and the child would " +
        "then both be on screen, which is not what was observed on 19.2.8",
    ).toBe("none");
    expect(mounts, "React remounted the boundary's other child").toBe(1);
    expect(
      cleanups,
      "React tore down the effects of the boundary's other child. If this is now true, a " +
        "TerminalPane inside the boundary would lose its PTY rather than only its screen, " +
        "and CLAUDE.md, docs/ARCHITECTURE.md and App.tsx all say otherwise.",
    ).toBe(0);

    act(() => release!());
    await waitFor(() => expect(document.querySelector('[data-testid="slow"]')).not.toBeNull());

    // And after it arrives, still the same mount. The child was hidden and shown, not
    // taken away and rebuilt.
    expect(mounts).toBe(1);
    expect(cleanups).toBe(0);
    expect(document.querySelector<HTMLElement>('[data-testid="keeper"]')!.style.display).toBe("");
  });
});

describe("a chord that names a surface whose chunk has not arrived", () => {
  it("moves_the_workspace_first_and_draws_the_surface_when_its_chunk_lands", async () => {
    // The keyboard half of the split, which `app.keybindings.dom.test.tsx` does not cover:
    // its chord table reads `useWorkspace.getState().surface`, so it would pass against a
    // build where the chord moved the store and no surface ever drew.
    //
    // Debug because it is a lazy surface with a root element that is always rendered:
    // `debug-surface` is on the outermost div whatever the feed holds, so this waits for
    // the surface rather than for a state inside it.
    //
    // Diagnostics, which was Debug, has no default chord since spec 048, so the chord
    // here is one a person bound: ⇧⌘9, which is what it was. That also holds the other
    // half of "no default chord", that an override on such an action is a working key.
    useWorkspace.setState({ keybindings: { "surface.diagnostics": "mod+shift+9" } });
    const { container } = await mountApp();
    expect(useWorkspace.getState().surface).not.toBe("diagnostics");
    expect(container.querySelector('[data-testid="debug-surface"]')).toBeNull();

    // ⇧⌘9, from the override above. Pressed at the body, which is where a chord aimed at
    // no field resolves.
    pressKey(document.body, "9", { meta: true, shift: true });

    // The store moves on the keystroke, synchronously, and the surface is not on screen
    // yet: the frame in between is the `Suspense` boundary's empty fallback, which is the
    // honest absence the boundary was given `null` for.
    expect(
      useWorkspace.getState().surface,
      "the chord did not reach the Diagnostics surface at all",
    ).toBe("diagnostics");

    // And then it lands. `findBy` rather than a fixed wait, because what is being waited
    // for is a module arriving and nobody has timed that.
    const surface = await waitFor(() => {
      const found = container.querySelector('[data-testid="debug-surface"]');
      expect(found, "the Debug chunk never drew its surface").not.toBeNull();
      return found!;
    });
    expect(surface.isConnected).toBe(true);
  });
});
