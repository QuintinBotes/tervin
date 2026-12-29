/**
 * @vitest-environment jsdom
 *
 * Expert removes explanation. It removes no safety confirmation, and it cannot.
 *
 * Spec 19.4 asks for a test of exactly this claim, and says why: *"a level that quietly
 * disables checks is `bypassPermissions` under another name, which the product refuses"*.
 * `README.md`'s "The one promise" makes the same refusal in prose. Prose does not fail
 * a build.
 *
 * The strongest testable form of the claim is static and negative: **no safety-bearing
 * confirmation reads the disclosure level at all.** A confirmation that never sees the
 * level cannot be skipped by it, whatever a future edit does to the level's meaning —
 * which is a stronger guarantee than rendering one sheet at three levels and finding it
 * unchanged, because that only measures the sheet somebody remembered to render.
 *
 * So both are here. The static scan is the guarantee; the render below it is the evidence
 * that the scan is scanning something real, and it drives the sheet a user actually meets
 * at High risk through all three levels.
 *
 * **The roster cannot go stale**, which is the failure this shape of test usually has: a
 * list of five files written once, and the sixth confirmation added two months later that
 * nobody adds to it. A confirmation is a surface that records a safety answer, and every
 * one of them reaches one of five store actions to do it. The completeness test below
 * finds every file that touches one of those five and fails until it is named here — so a
 * new confirmation fails this file before it can quietly read the level.
 *
 * What this does not claim: that the confirmations are *correct*, or that Rust enforces
 * them. `crates/rules-engine` owns whether a denial denies, and `approvals.dom.test.tsx`
 * owns whether a decision reaches it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { DISCLOSURE_LEVELS } from "../lib/disclosure";
import { ApprovalSheet } from "./ApprovalSheet";

/**
 * `ui/src`, found from either root the suite is run from.
 *
 * Not from `import.meta.url`, which the neighbouring static scans use: this file is
 * jsdom, so that URL is an `http://localhost` one and its `pathname` is `/src/…`. The
 * same lookup `shell/statusbar.dom.test.tsx` uses to find the stylesheet.
 */
function uiSrc(): string {
  for (const candidate of ["ui/src", "src"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(join(path, "components", "ApprovalSheet.tsx"))) return path;
  }
  throw new Error(`ui/src was not found from ${process.cwd()}`);
}

const UI_SRC = uiSrc();

/**
 * The store actions that record a safety answer.
 *
 * Every confirmation in the product ends at one of these. They are the handle the
 * completeness check gets on "is this a confirmation" without needing to understand what
 * a component draws: a surface that answers a permission request, a clipboard request
 * raised by OSC 52, consent to a committed `.tervin/` directory, or the question asked
 * before a tab with running work is closed.
 */
const DECISION_PATHS = [
  "resolveApproval",
  "answerClipboardRequest",
  "answerClipboardRead",
  "answerWorkspaceDir",
  "setPendingClose",
];

/**
 * A confirmation surface, and how much of its file is the confirmation.
 *
 * `scopes: null` means the whole file is on the safety path and none of it may read the
 * level. Where a file legitimately mentions the level elsewhere — `App.tsx` draws the
 * status rail's slot, `store.ts` owns the field and its setter — only the named regions
 * are scanned, and a missing name fails rather than passing vacuously.
 */
interface Confirmation {
  file: string;
  scopes: string[] | null;
  /** What the user is being asked, so a failure reads as a product fact. */
  asks: string;
}

const CONFIRMATIONS: Confirmation[] = [
  {
    file: "components/ApprovalSheet.tsx",
    scopes: null,
    asks: "whether an agent may run a command the rules flagged, Touch ID included",
  },
  {
    // The queue's rules. `components/ApprovalInbox.tsx` drew the same questions oldest
    // first and was on this list beside the hook while phase 2c had both on disk; 2c's
    // retirement task deleted it, and what is left is the one confirmation rather than one
    // named twice.
    file: "surfaces/agents/useAgents.ts",
    scopes: null,
    asks: "the same permission requests as the Agents surface's inbox, ordered by reach",
  },
  {
    // Spec 048 phase 3: the same request, drawn in the pane where the command would run.
    file: "design/tervin/ApprovalCard.tsx",
    scopes: null,
    asks: "the same permission request, in the pane whose Thread asked",
  },
  {
    file: "design/tervin/TokenLimit.tsx",
    scopes: null,
    asks: "whether an agent at its Task's token limit goes on or stops (#111)",
  },
  {
    file: "components/ContextInspector.tsx",
    scopes: null,
    asks: "the same permission request, from the inspector",
  },
  {
    file: "components/WorkspaceDirectory.tsx",
    scopes: null,
    asks: "whether a committed .tervin/ directory may take effect on this machine",
  },
  {
    file: "lib/steprunner.ts",
    scopes: null,
    asks: "a workflow's approvals, answered a step at a time",
  },
  {
    file: "App.tsx",
    scopes: ["CloseDialog", "ClipboardRequestRow"],
    asks: "whether to close a tab with running work, and whether a program may read or write the clipboard",
  },
  {
    file: "shell/ClipboardReadRow.tsx",
    scopes: null,
    asks: "whether a program gets the clipboard's text, and whether a host may ask for it",
  },
  {
    file: "lib/store.ts",
    scopes: DECISION_PATHS,
    asks: "every answer above, on its way to being recorded",
  },
];

/**
 * Ways a source file can reach the disclosure level.
 *
 * The bare word is deliberately **not** one of them. "Disclosure" is ordinary English in
 * this codebase — "the honesty disclosure", "a disclosure rather than a decoration" —
 * and a scan that matched prose would have to be loosened until it caught nothing. These
 * match the vocabulary: the module, the store field, the setter, the exported names, and
 * a level written as a literal.
 */
const READS_THE_LEVEL: [RegExp, string][] = [
  [/from\s+["'][^"']*\/disclosure["']/, "imports the disclosure vocabulary"],
  [/\.disclosure\b/, "reads the store's disclosure field"],
  [/\bsetDisclosure\b/, "writes the disclosure level"],
  [/\bDisclosureLevel\b/, "names the disclosure type"],
  [/\bDISCLOSURE_[A-Z_]+\b/, "names a disclosure constant"],
  [/\b(parseDisclosure|isDisclosureLevel|disclosureRail\w*)\b/, "calls the disclosure vocabulary"],
  [/["'](guided|expert)["']/i, "compares against a disclosure level by name"],
];

/**
 * Comments removed, so prose about disclosure is not read as code that reads the level.
 *
 * `//` is left alone when it follows a colon, which keeps a `https://` inside a string
 * from truncating the rest of its line. Nothing else about strings is understood, and
 * nothing needs to be: the cost of a mistake here is a line not scanned, and the lines
 * that matter are property accesses and imports rather than string contents.
 */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

/**
 * The named region of a file: a top-level function, or a member of an object literal.
 *
 * Every occurrence, because `store.ts` declares each action twice — once in the interface
 * and once in the implementation — and both are worth scanning. A region runs to the next
 * sibling declaration at the same indentation, which needs no brace matching and cannot
 * be confused by a brace inside a template string.
 */
function regions(source: string, name: string): string[] {
  const lines = source.split("\n");
  const starts = /^(export\s+)?(async\s+)?function\s/;
  const members = /^ {2}[A-Za-z_$][\w$]*\s*[:(]/;
  const found: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const topLevel = new RegExp(`^(export\\s+)?(async\\s+)?function\\s+${name}\\b`).test(line);
    const member = new RegExp(`^ {2}${name}\\s*[:(]`).test(line);
    if (!topLevel && !member) continue;

    const sibling = topLevel ? starts : members;
    let end = i + 1;
    while (end < lines.length && !sibling.test(lines[end] ?? "")) end++;
    found.push(lines.slice(i, end).join("\n"));
  }
  return found;
}

/** Every non-test source file under `ui/src`, as paths relative to it. */
function sourceFiles(dir = UI_SRC, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...sourceFiles(join(dir, entry.name), rel));
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

describe("Expert and the confirmations it does not touch", () => {
  it("expert_mode_removes_no_safety_confirmation", () => {
    const violations: string[] = [];

    for (const surface of CONFIRMATIONS) {
      const source = withoutComments(readFileSync(join(UI_SRC, surface.file), "utf8"));
      const parts =
        surface.scopes === null
          ? [source]
          : surface.scopes.flatMap((name) => {
              const found = regions(source, name);
              // A scope that matches nothing is a rename, and a rename that silently
              // stopped being scanned is exactly how this test would rot into a pass.
              expect(found.length, `${surface.file} has no ${name}`).toBeGreaterThan(0);
              return found;
            });

      for (const part of parts) {
        for (const [pattern, what] of READS_THE_LEVEL) {
          if (pattern.test(part)) {
            violations.push(`${surface.file} (asks ${surface.asks}) ${what}`);
          }
        }
      }
    }

    // Named rather than counted: the point of a failure here is to say which
    // confirmation a level reached, since that is the sentence that has to be answered.
    expect(violations).toEqual([]);
  });

  it("a_new_confirmation_cannot_be_added_without_being_named_here", () => {
    const named = new Set(CONFIRMATIONS.map((c) => c.file));
    const unnamed: string[] = [];

    for (const file of sourceFiles()) {
      if (named.has(file)) continue;
      const source = withoutComments(readFileSync(join(UI_SRC, file), "utf8"));
      const path = DECISION_PATHS.find((action) => new RegExp(`\\b${action}\\b`).test(source));
      if (path !== undefined) unnamed.push(`${file} reaches ${path}`);
    }

    // If this fails, the fix is to add the surface to `CONFIRMATIONS` — not to delete
    // the decision path from the list, which is the shortcut that turns this test into
    // a comment.
    expect(unnamed).toEqual([]);
  });

  it("a_high_risk_approval_asks_the_same_question_at_every_level", () => {
    // The static scan says the sheet cannot see the level. This says what that means on
    // screen: the same request, the same controls, the same words, three times.
    vi.spyOn(api, "rulesPending").mockResolvedValue([]);

    const drawn = DISCLOSURE_LEVELS.map((level) => {
      useWorkspace.setState({ disclosure: level });
      const { container } = render(<ApprovalSheet />);
      const text = container.textContent ?? "";
      const buttons = [...container.querySelectorAll("button")].map((b) => b.textContent);
      cleanup();
      return { level, text, buttons };
    });

    const first = drawn[0];
    if (first === undefined) throw new Error("no disclosure levels were rendered");
    // A sheet that rendered nothing at every level would pass a comparison and prove
    // nothing, so the fixture is asserted to be on screen first.
    expect(first.text).toContain("rm -rf build");
    // The refusal, in the redesign's words: the button says what the press writes rather
    // than naming the outcome enum, and the fixture is `interceptable` so it is this arm
    // of the pair and not "Record a refusal". Asserted at all so that a sheet which drew
    // no decisions could not pass the three-way comparison below by being equally empty
    // at every level.
    expect(first.buttons).toContain("Don't run it");

    for (const other of drawn.slice(1)) {
      expect(other.buttons, `${other.level} offers different decisions`).toEqual(first.buttons);
      expect(other.text, `${other.level} says something different`).toBe(first.text);
    }
  });
});

/** A high-risk request waiting on an answer, in the shape `rules_pending` returns. */
function pendingRequest(): api.ApprovalRequest {
  return {
    id: "req-safety",
    action: "rm -rf build",
    kind: "command",
    cwd: "/tmp/project",
    host: "local",
    thread_id: null,
    actor: "claude",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: ["build/ is deleted"],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files under the project root.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  };
}

beforeEach(() => {
  useWorkspace.setState({ pendingApprovals: [pendingRequest()], notices: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
