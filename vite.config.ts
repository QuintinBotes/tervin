import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// The UI lives in ui/ and builds to ui-dist/, which tauri.conf.json points at.
export default defineConfig({
  root: "ui",
  plugins: [react(), tailwindcss()],
  // `@/` is where the shadcn CLI writes its imports (`components.json`), and it has to be
  // one answer for the build, for Vitest and for `tsc` (`paths` in `tsconfig.json`).
  resolve: { alias: { "@": fileURLToPath(new URL("ui/src", import.meta.url)) } },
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
    // Node 26 has its own `localStorage` global on by default, and it shadows the one
    // jsdom installs: on Node 26 every dom test that touches storage threw at
    // `localStorage.setItem`, 110 files of them. This spelling is the one both Node 22,
    // which CI runs, and Node 26 accept; `--no-webstorage` is refused by Node 22.
    execArgv: ["--no-experimental-webstorage"],
  },
  build: {
    outDir: "../ui-dist",
    emptyOutDir: true,
    // Tauri ships a current WebView; targeting it avoids needless transpilation.
    target: "es2022",
    // Off for a shipped build, on when somebody asks — and the reason is a measurement
    // rather than a preference.
    //
    // `sourcemap: true` put 5.2 MB of `.map` files into `ui-dist`, which is 77.8% of it,
    // and **a release WKWebView never fetches one**. That was observed rather than
    // assumed: a Swift harness serving the real `ui-dist` through a `WKURLSchemeHandler`
    // — the same mechanism wry uses on macOS — logged every URL WebKit asked for across
    // six runs, three with `isInspectable = false` and three with it true and the
    // inspector never opened. Every run asked for `index.html`, the entry `.js`, the
    // `.css` and two woff2 faces. Zero runs asked for any `.map`. So they are bytes in
    // the download and in the `.app`, and buy nothing at runtime.
    //
    // They are not deleted, because the case they exist for is real: reading a minified
    // stack from a build somebody else is running. `TERVIN_SOURCEMAPS=1 pnpm build`
    // brings them back, which is the same shape as every other opt-in in this
    // repository — the expensive thing is available and is not the default.
    sourcemap: process.env.TERVIN_SOURCEMAPS === "1",
    // On, so that the chunk table in `docs/PERFORMANCE.md` has something to read.
    //
    // Nothing in the application fetches it. Tauri serves `index.html`, and this file
    // exists for the measurement rather than for the runtime. Vite's console summary is
    // not enough on its own: it rounds to two decimals and names output files rather than
    // the modules that produced them, and what the table records is which *surface* left
    // the entry chunk. `ui-dist/.vite/manifest.json` answers that directly, and
    // `app.codesplit.test.ts` reads the same file when a build is present.
    //
    // A few KB of JSON inside the `.app`, which buys a number somebody can take again.
    manifest: true,
    // Two pages: the workspace, and the quick terminal's window, which `crates/tervin-app/
    // src/quick.rs` loads as `quick.html`. A page of its own rather than the workspace with
    // a flag, so the quick window runs none of `App`'s listeners; see `ui/src/quick.tsx`.
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("ui/index.html", import.meta.url)),
        quick: fileURLToPath(new URL("ui/quick.html", import.meta.url)),
      },
    },
  },
});
