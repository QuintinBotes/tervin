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
    //
    // What it reaches, as history and then as the walk that followed. Measured on 2026-09-06:
    // a screenshot and a page read answered, and a click resolved through `execute/sync` came
    // back as a missing control, because this server answers a DOM node with `null`. Warden's
    // `webdriver-engine` branch then resolved controls by the XPath route instead, and on
    // `455a347` the agent walked 8 of 8 journey steps against the tab row (docs/TESTING.md).
    // The journey now names the sidebar's buttons and has not been run since they moved;
    // `.warden/cuj/surfaces.yaml` says so and carries the measurement.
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
    // The store below is a real one this machine writes, so the block says so. Nothing in
    // the CLI reads this flag today and the dashboard's snapshot takes its store from
    // `WARDEN_STORE`, which is what `scripts/warden.mjs` hands it; what a `false` here
    // would say is that the path beside it is a placeholder, and it is not.
    enabled: true,
    // Under `/artifacts`, which `.gitignore` already covers whole: a store holds this
    // machine's runs and belongs to the machine rather than to the repository.
    dbPath: 'artifacts/warden/warden.sqlite',
  },

  cuj: {
    // `warden run`'s CUJ gate returns before it lists anything when this is false, so the
    // journey beside this file would be read by nothing the day this repository starts
    // running that command. `warden agent --cuj` takes the path on the command line and
    // never consults this, which is how the journey is exercised today.
    enabled: true,
    // Beside the requirements rather than under `tests/`, because a journey is a claim
    // about the product and not one of its test files.
    dir: '.warden/cuj',
  },
});
