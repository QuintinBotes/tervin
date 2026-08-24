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
 * app does not have. This is the change-surface half only, which is the half that works
 * against a repository shaped like this one.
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
});
