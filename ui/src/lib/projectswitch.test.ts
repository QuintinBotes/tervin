/**
 * Every route into a new project root says so before it asks the host.
 *
 * **The host moves first and the window catches up.** `set_project_root` and
 * `follow_project_root` both write `state.project_root` inside the call, and a
 * `tervin://project` link is a report of a move the host has already made. Between the
 * host moving and `refreshEnvironment` or `adoptProject` landing, every surface is drawing
 * one project's rows while a command that writes would land on another's.
 *
 * A surface cannot see that gap by watching the root, because both values name the project
 * being left, which is the reading that cost task 8 a round: the Board compared
 * `environment.project_root` against its own snapshot of it, the two agreed, and Duplicate
 * on a stale card filed one project's Task into another. `projectSwitches` is the signal
 * that exists because nothing else in the store changes at the right moment.
 *
 * **This file is the one-list rule pointed at a signal rather than at a list.** Three
 * routes say it today and the failure worth catching is a fourth that does not: a route
 * that forgets leaves every surface reading this signal silently unprotected, and nothing
 * about that looks wrong in a diff. So the sources are read as text and every call that can
 * move the host has to be preceded by the mark.
 *
 * **What it cannot check.** That the mark is *early enough*: a call site could say it
 * after some other await and pass here. What closes that is the reason written at each
 * call site plus `surfaces/board/useboard.test.ts`'s own tests of the gap; this holds the
 * set of routes rather than the shape of one.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function source(name: string): string {
  return readFileSync(join(SRC, name), "utf8");
}

/**
 * The commands that move the host's project root, by the `api.ts` wrapper's name.
 *
 * Both are commands whose Rust body reaches `open_project`, which writes
 * `state.project_root`: `set_project_root` directly, and `follow_project_root` through
 * `follow_project` when the answer is not `None`.
 */
const MOVERS = ["setProjectRoot", "followProjectRoot"];

/** The files a route into a new root can live in. */
const ROUTES = ["App.tsx", "lib/store.ts"];

/** The characters of `text` before `index`, as a line number. */
function lineOf(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

describe("a project switch is announced before the host is asked", () => {
  it("a_route_into_a_new_root_says_so_before_it_asks_the_host", () => {
    const missing: string[] = [];
    let found = 0;
    for (const file of ROUTES) {
      const text = source(file);
      for (const mover of MOVERS) {
        const call = new RegExp(`\\bapi\\.${mover}\\(`, "g");
        for (let m = call.exec(text); m !== null; m = call.exec(text)) {
          found += 1;
          // The 800 characters before the call, which is generous: the mark and the call
          // are adjacent at all three sites and the widest comment between them runs to
          // nine lines. Generous rather than tight because the failure worth catching is
          // a route that never says it, not one that gained a paragraph.
          const before = text.slice(Math.max(0, m.index - 800), m.index);
          if (!/beginProjectSwitch\(\)/.test(before)) {
            missing.push(`${file}:${lineOf(text, m.index)} calls api.${mover}`);
          }
        }
      }
    }

    // Non-vacuity, and it is the assertion that matters most here: a regex that stopped
    // matching would agree with an empty `missing` for ever, which is a scan aimed only at
    // finding nothing. Two calls today, one per mover.
    expect(found, "no call that moves the host was found, so this scan checks nothing")
      .toBe(2);

    expect(
      missing,
      "A route moves the host's project root without saying the switch has begun. " +
        "Between that call and the window catching up, every surface is drawing one " +
        "project's rows while a write would land on another's, and no surface can see " +
        "it by watching the root, because both values name the project being left. Call " +
        "`beginProjectSwitch()` first.",
    ).toEqual([]);
  });

  it("an_adopted_project_link_says_so_too_even_though_it_asks_the_host_nothing", () => {
    // The third route, and the one no call to a mover can find: the host has already
    // moved and this is the report of it, so the window has been behind since before the
    // event was delivered. Matched on the branch rather than on a call, because there is
    // no call here to stand in front of.
    const app = source("components/openedlink.ts");
    const branch = app.indexOf('case "project":');
    expect(branch, "openedlink.ts no longer handles an opened project link").toBeGreaterThan(-1);
    const body = app.slice(branch, branch + 800);
    expect(
      /beginProjectSwitch\(\)/.test(body),
      "The opened-project link adopts a root the host is already on and does not say the " +
        "switch has begun. Its gap is wider than the picker's, not narrower.",
    ).toBe(true);
    expect(
      body.indexOf("beginProjectSwitch()") < body.indexOf("refreshEnvironment()"),
      "The link handler says the switch has begun after it has already started catching up.",
    ).toBe(true);
  });

  it("counts_the_switch_rather_than_flagging_it_so_nothing_can_be_left_stuck_on", () => {
    // A boolean would have to be cleared, and the clear is what a throw skips: a switch
    // that fails would leave every reading surface blank for the life of the window. A
    // counter is only ever bumped, so a reader compares it with what it last saw.
    const store = source("lib/store.ts");
    expect(store).toContain("projectSwitches: number;");
    expect(store).toMatch(
      /beginProjectSwitch: \(\) => set\(\(s\) => \(\{ projectSwitches: s\.projectSwitches \+ 1 \}\)\)/,
    );
    expect(
      store,
      "something clears the switch counter, which a failed switch would then skip",
    ).not.toMatch(/projectSwitches:\s*0,[\s\S]{0,40}\/\/ clear/);
  });
});
