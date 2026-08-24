/**
 * Lint, and deliberately almost none of it.
 *
 * This exists for one rule. `PlanSurface` gained a `useEffect` below its two early
 * returns, and the workspace stopped rendering: React counts hooks by call order, so a
 * hook after a conditional `return` runs on one render and not the next, and the second
 * render is torn down with *"Rendered more hooks than during the previous render"*. Every
 * test in the file covering that surface passed while it was unrenderable, because all of
 * them mounted with the same props and none ever took an early return and then not.
 * `react-hooks/rules-of-hooks` catches that at the point of writing, in the file, before
 * anything is run.
 *
 * ## Why it is not a general linter
 *
 * A style linter here would be a fourth opinion about a codebase that already has three
 * — `tsc`, `cargo clippy`, and the machine-checked rules in `ui/src/design` — and the
 * first thing it would do is disagree with several thousand lines nobody is going to
 * reread. Formatting is not what went wrong. **Correctness rules that a type checker
 * cannot see** are, and that is the whole of what is switched on:
 *
 * - `rules-of-hooks` — **error.** A hook in a branch is a crash, not a preference.
 * - `exhaustive-deps` — **warn**, and the distinction is deliberate. A missing dependency
 *   is sometimes a bug and sometimes the point: this codebase has effects that
 *   deliberately watch one field and not the object holding it, because the object is
 *   rebuilt on every store write. Those already carry
 *   `// eslint-disable-next-line react-hooks/exhaustive-deps` and an argument. Until now
 *   those comments named a rule from a linter that was not installed and never ran; they
 *   mean something as of this file.
 *
 * Nothing else is enabled. `typescript-eslint` is here for the parser rather than for its
 * rules — `tsc` already answers everything its recommended set would, and answers it
 * across `tests/e2e` too.
 *
 * ## What is not linted
 *
 * `ui-dist`, `target`, `node_modules` and `artifacts` are build output. `scripts/` and
 * the Vite and WDIO configs are Node programs with no hooks in them, and are left out so
 * a run over the UI stays fast enough to be worth putting in front of a commit.
 */
import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default [
  {
    ignores: [
      "ui-dist/**",
      "target/**",
      "node_modules/**",
      "artifacts/**",
      "**/*.d.ts",
    ],
  },
  {
    files: ["ui/src/**/*.{ts,tsx}", "tests/e2e/**/*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        ecmaFeatures: { jsx: true },
      },
      globals: { ...globals.browser, ...globals.es2022 },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      // The one this file exists for. A hook after a conditional return is a crash the
      // moment the condition changes between renders, and no type checker can see it.
      "react-hooks/rules-of-hooks": "error",
      // A warning on purpose — see the note above. Some of the omissions here are
      // deliberate and argued at the call site.
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  // `js.configs.recommended`'s own rules are not enabled: `tsc` already rejects
  // everything in it that matters for this code, and switching it on would report
  // thousands of lines nobody is going to reread. Imported so the intent to keep it off
  // is explicit rather than an omission somebody later reads as an oversight.
  { files: ["eslint.config.js"], ...js.configs.recommended },
];
