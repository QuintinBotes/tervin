import { useMemo } from "react";
import { circuitBreakerRunLog, type BreakerLogEntry } from "../../lib/api";
import { t } from "../../lib/strings";
import { useHostRead } from "../review/useHostRead";

/** What an entry is about, in its own words. What a command printed (`tail`) is left to the Block. */
const SAID = ["id", "hypothesis", "claim", "classification", "result", "verdict", "cites", "undocumented", "pattern", "command"];

function words(entry: BreakerLogEntry): string {
  const parts = SAID.map((key) => entry[key]).filter((value): value is string => typeof value === "string" && value !== "");
  const moved = [entry.from, entry.to].filter((state) => typeof state === "string").join(" → ");
  const exit = typeof entry.exit === "number" ? t("runs.exit", { exit: entry.exit }) : "";
  return [moved, ...parts, exit].filter(Boolean).join("; ");
}

/**
 * The log of the circuit-breaker session that was open during one Run (spec 022 T025). `null`
 * where the host makes no such claim, and then nothing is drawn: an absence here is not "no
 * session".
 */
export function useRunBreaker(run: string | null) {
  const read = useHostRead(useMemo(() => (run ? () => circuitBreakerRunLog(run) : null), [run]));
  if (read.problem) return { problem: t("breaker.circuitBreakersSessionCouldNot", { problem: read.problem }), rows: [] };
  if (!read.value) return null;
  return {
    problem: null,
    rows: read.value.map((entry, at) => ({
      key: at,
      event: typeof entry.event === "string" ? entry.event : "",
      at: typeof entry.at === "string" ? entry.at : "",
      text: words(entry),
    })),
  };
}
