import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The UI lives in ui/ and builds to ui-dist/, which tauri.conf.json points at.
export default defineConfig({
  root: "ui",
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    // A dropped HMR socket inside the webview should reconnect, not reload.
    watch: { ignored: ["**/target/**", "**/ui-dist/**"] },
  },
  test: {
    // Stated rather than left to the default, because `root` is `ui/` and the e2e
    // harness's own helpers are code that lives outside it. Without the second entry
    // a test under tests/e2e/ would be written, committed, and never run — the same
    // shape of hole as a tsconfig no script compiles.
    include: ["src/**/*.test.{ts,tsx}", "../tests/e2e/**/*.test.ts"],
    // `node` by default, because most tests here are pure logic and do not need a DOM.
    // A component test opts in with a `@vitest-environment jsdom` docblock — vitest 3
    // removed `environmentMatchGlobs`, and declaring it in the file is clearer anyway.
    environment: "node",
    globals: false,
    restoreMocks: true,
    // Thirty seconds, against vitest's default of five, and the number is about load
    // rather than about any one test. The slowest tests here do real work — the Debug
    // log test drives `MAX_LOG_LINES` events through React and costs 4891ms measured
    // alone on an idle machine, and the accessibility walk mounts every surface and
    // costs 3667ms. Both passed alone and failed in the full run, because 202 files
    // running in parallel oversubscribe the machine and the default five seconds was
    // never a budget anyone measured against this suite. `crates/` reached the same
    // number independently for the same reason: `UNDER_LOAD` in `help_parse.rs` and
    // `completion_notice.rs` is also thirty seconds.
    //
    // The cost of the ceiling is real and worth stating: a test that regresses from
    // five seconds to twenty now passes quietly. That is the trade — an intermittently
    // red suite trains people to re-run rather than read, and it hides the failures
    // that mean something. Per-test speed is not what this suite is watching.
    testTimeout: 30_000,
  },
  build: {
    outDir: "../ui-dist",
    emptyOutDir: true,
    // Tauri ships a current WebView; targeting it avoids needless transpilation.
    target: "es2022",
    sourcemap: true,
  },
});
