/**
 * The tests line (spec 048 T075): the newest Block with a `TestSummary` in a Thread, read with
 * `blocksQuery` and no host change, drawn the same on Review, an Agents finished row and a
 * Board card.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { t } from "../../lib/strings";
import { useWorkspace } from "../../lib/store";

/** How far back a Thread's Blocks are read for a test result: newest first, one query. */
const TEST_LOOKBACK = 50;

export interface TestsLine {
  failed: boolean;
  text: string;
  /** The command the result came from: the run can predate the agent's latest edit. */
  from: string;
  /** Open the Block in History, offered only where something failed. */
  show: (() => void) | null;
}

export function testsLine(block: api.BlockSummary | null): TestsLine | null {
  const tests = block?.tests;
  if (!block || !tests) return null;
  return {
    failed: tests.failed > 0,
    text: t("review.tests", { passed: tests.passed, failed: tests.failed })
      + (tests.skipped > 0 ? t("review.tests.skipped", { n: tests.skipped }) : ""),
    from: t("review.tests.from", { command: block.command }),
    show: tests.failed > 0 ? () => useWorkspace.getState().showBlock(block) : null,
  };
}

/** The newest Block with test results in one Thread, or null. */
export function lastTests(threadId: string): Promise<api.BlockSummary | null> {
  return api
    .blocksQuery({ thread_id: threadId, sort: "newest_first", limit: TEST_LOOKBACK })
    .then((blocks) => blocks.find((block) => block.tests !== null) ?? null);
}

/**
 * {@link lastTests} for each Thread named, read again when the set changes or `token` does.
 * A failed read draws no line, which claims nothing either way.
 */
export function useLastTests(threadIds: readonly string[], token?: unknown): Record<string, api.BlockSummary | null> {
  const key = threadIds.join("\u0000");
  const [found, setFound] = useState<Record<string, api.BlockSummary | null>>({});
  useEffect(() => {
    if (key === "") return;
    let live = true;
    void Promise.all(
      key.split("\u0000").map(async (id) => [id, await lastTests(id).catch(() => null)] as const),
    ).then((pairs) => {
      if (live) setFound(Object.fromEntries(pairs));
    });
    return () => { live = false; };
  }, [key, token]);
  return found;
}
