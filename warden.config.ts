import { defineConfig } from '@warden/core';

/**
 * Warden's view of Tervin, written 2026-08-22.
 *
 * Warden's defaults describe a Next-style web app: modules under `apps/` or
 * `src/features/`, risk words like `checkout` and `payment`, Playwright tiers against a
 * base URL. Tervin is a macOS desktop application — ten Rust crates and one React app,
 * tested by `cargo test --workspace` and `vitest`, with no browser and no routes. Left
 * unconfigured, `warden analyze` said so itself: no changed file sits under any module
 * path, so the selective tier had no tags for any diff this repository can produce.
 *
 * So this file exists to make Warden's answer about Tervin rather than about a web app it
 * is not. What it does NOT do is claim Tervin runs Warden's tiers: nothing in CI invokes
 * `warden run`, and the a11y, performance and visual tiers need a base URL that a desktop
 * app does not have.
 *
 * That last sentence was the whole of this file until 2026-09-06, and half of it has
 * stopped being true. There is a browser now, in the only sense Warden needs one: the e2e
 * build embeds a W3C WebDriver server, and Warden's `webdriver` engine speaks to it over
 * the same loopback port `tests/e2e/` drives. So the blocks below say where that server
 * is, where the store this repository's runs go into lives, and where its one journey is
 * written. What is still absent is still absent: nothing here runs `warden run`, and the
 * a11y, performance and visual tiers have no base URL to point at.
 */
export default defineConfig({
  scope: {
    // A changed file under one of these contributes its first two path segments as a
    // module, so `crates/rules-engine/src/policy.rs` becomes `crates/rules-engine` and
    // `ui/src/components/ThreadPanel.tsx` becomes `ui/src`. Those are the units a person
    // here would actually name.
    modulePaths: ['crates/', 'ui/src/'],

    // Not `auth`/`payment`/`checkout`/`admin` — Tervin has none of them. What carries
    // risk here is the gate that decides whether an agent's command runs, the classifier
    // it consults, the audit trail behind it, the PTY and daemon that own real processes,
    // and the IPC surface between the window and the host.
    highRiskPatterns: ['rules-engine', 'ctl', 'daemon', 'pty', 'commands.rs', 'capability'],

    // Changing these reaches every crate above them, so a diff that touches one is not a
    // local change however small it looks. `tervin-core` is the vocabulary every other
    // crate compiles against by design.
    sharedPaths: ['crates/tervin-core/', 'ui/src/lib/', 'crates/terminal-core/'],
  },

  browser: {
    // Not Playwright, which drives a browser Tervin does not have. `tauri-plugin-wdio-webdriver`
    // is compiled into the `e2e` build and serves W3C WebDriver from inside the running
    // application, so the engine that speaks the protocol straight at a port is the only
    // one that can reach this window at all. See tests/e2e/wdio.conf.ts.
    engine: 'webdriver',
    webdriver: {
      // The port `scripts/warden.mjs` launches the app on, and loopback because Warden
      // refuses a config that would send page text to anything else.
      endpoint: 'http://127.0.0.1:4444',
    },
    // The size the window opens at, from `crates/tervin-app/tauri.conf.json`. A frame taken
    // at any other size is a picture of a window nobody gets by default.
    viewport: { width: 1440, height: 900 },
    // Not a phone. Warden's second viewport exists to check that a layout survives being
    // made small, and the smallest this application can be made is its own minimum, which
    // the same file pins at 1280 by 760. A 375px viewport would be a measurement of a
    // window macOS will not let the user create, and the answer it produced would be about
    // a rectangle rather than about Tervin.
    mobileViewport: { width: 1280, height: 760 },
  },

  dashboard: {
    // Under `/artifacts`, which `.gitignore` already covers whole: a store holds this
    // machine's runs and belongs to the machine rather than to the repository.
    dbPath: 'artifacts/warden/warden.sqlite',
  },

  cuj: {
    // Beside the requirements rather than under `tests/`, because a journey is a claim
    // about the product and not one of its test files.
    dir: '.warden/cuj',
  },
});
