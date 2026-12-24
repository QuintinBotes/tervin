/**
 * @vitest-environment jsdom
 *
 * The two appearance settings Tervin refuses, and the proof the refusal is true.
 *
 * Spec 05.4 asks for window opacity and background blur beside inactive-pane dimming,
 * and allows this outcome in its own words: "if it cannot be done without violating
 * that, dimming alone is enough — say so rather than shipping something the design
 * system rejects". Both features arrive through one door. tauri 2.11.5 documents
 * `windowEffects` as requiring a transparent window, and on macOS
 * `WindowBuilder::transparent` is compiled out unless the `macos-private-api` feature
 * is on — the feature the `macOSPrivateApi` config flag enables, and whose own
 * documentation warns it prevents App Store acceptance. There is no runtime setter, so
 * that flag is build-wide.
 *
 * Two claims are asserted, and they only mean something together. The first is that
 * Settings says so where a Warp user goes looking for the slider, rather than leaving a
 * gap that reads as an oversight. The second is that the sentence is *true*: the window
 * config carries no `transparent`, and the tauri dependency carries no private-API
 * feature. A refusal stated in the interface while the build quietly enabled the flag
 * would be the honesty rule broken in the direction that is hardest to notice.
 *
 * The second test reads the real files rather than a fixture, the way
 * `design/dim.test.ts` reads the real stylesheet — a fixture would assert that a copy
 * of the config is clean, which is not the claim.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SettingsSurface } from "./SettingsSurface";

afterEach(cleanup);

/**
 * `crates/tervin-app/`, from this file.
 *
 * Via `fileURLToPath` rather than `new URL("./", import.meta.url).pathname`, which is
 * what the node-environment tests use: under jsdom the global `URL` is jsdom's own, and
 * it resolves the relative base to `/` — the path then silently points at the root of
 * the filesystem instead of at the crate.
 */
const APP = join(dirname(fileURLToPath(import.meta.url)), "../../../../crates/tervin-app");

describe("window opacity and background blur", () => {
  it("are_refused_in_writing_where_the_slider_would_be", () => {
    // Appearance is the section Settings opens on, so no navigation: this is what a
    // user comparing Tervin to Warp sees.
    const view = render(<SettingsSurface />);
    const row = view.getByTestId("window-translucency");

    // The verdict in the label, in the shape the dimming control above it uses — a
    // setting's state belongs beside its name, not two lines down.
    expect(row.textContent).toContain("Window opacity and background blur · not offered");

    // And the reason, in three parts. Each is a separate assertion because each is a
    // separate thing a well-meaning edit could trim away, leaving a bare refusal.
    expect(row.textContent).toContain("private API");
    expect(row.textContent).toContain("macOSPrivateApi");
    // The half that matters most, because it is the one that could be built: fading
    // the terminal inside an opaque window is easy, looks like opacity in a
    // screenshot, and shows Tervin's background rather than the desktop.
    expect(row.textContent).toContain("would show Tervin's background, not the desktop");

    // And the verdict in the column every control in the panel lines up in, which is
    // what turns three paragraphs of evidence into an answer. "Refused, not missing" is
    // the distinction the three assertions above are the evidence for: a reader who
    // stops at the first line has still been told which of the two this is.
    const column = row.lastElementChild as HTMLElement;
    expect((column.firstElementChild as HTMLElement).className).toContain("max-w-[200px]");
    expect(column.textContent).toContain("Refused, not missing");
    expect(column.textContent).toContain("compile-time switch this build lacks");

    // Under the dimming control rather than above it or elsewhere in the section.
    // The claim is about where someone looks, so position is part of it.
    const dim = view.getByTestId("inactive-pane-dim");
    expect(dim.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("leave_nothing_to_press_rather_than_a_control_that_does_nothing", () => {
    const row = render(<SettingsSurface />).getByTestId("window-translucency");

    // A greyed slider would be the silent disabled control DESIGN.md rejects, and a
    // live one would be worse. The row is the whole statement.
    expect(row.querySelector("input")).toBeNull();
    expect(row.querySelector("button")).toBeNull();
    expect(row.querySelector("select")).toBeNull();
  });

  it("are_absent_from_the_build_the_refusal_describes", () => {
    const conf = JSON.parse(readFileSync(join(APP, "tauri.conf.json"), "utf8"));

    // Every spelling tauri accepts for the private-API flag: `serde` renames the field
    // to `macOSPrivateApi` and aliases `macos-private-api`, and the docs elsewhere
    // write `macosPrivateApi`. Asserting only the one the docs use would let the other
    // two through, and tauri would honour them.
    for (const spelling of ["macOSPrivateApi", "macos-private-api", "macosPrivateApi"]) {
      expect(conf.app?.[spelling], `tauri.conf.json enables ${spelling}`).toBeUndefined();
    }

    // Per window, because that is where `transparent` and `windowEffects` are set and
    // a second window could acquire either without the first changing.
    for (const window of conf.app?.windows ?? []) {
      expect(window.transparent, `window ${window.label} is transparent`).toBeUndefined();
      for (const spelling of ["windowEffects", "window-effects"]) {
        expect(window[spelling], `window ${window.label} sets ${spelling}`).toBeUndefined();
      }
    }

    // The compile-time half. The config flag turns the cargo feature on, but the
    // feature can also be written straight into the manifest, and then the private API
    // is linked into every build with nothing in `tauri.conf.json` to show for it.
    const cargo = readFileSync(join(APP, "Cargo.toml"), "utf8");
    const dependency = cargo.match(/^tauri\s*=.*$/m)?.[0];
    expect(dependency, "no tauri dependency line in tervin-app/Cargo.toml").toBeTruthy();
    expect(dependency).not.toContain("macos-private-api");
  });
});
