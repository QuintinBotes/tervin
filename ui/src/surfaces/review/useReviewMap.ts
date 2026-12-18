import { useEffect, useMemo, useState } from "react";
import * as api from "../../lib/api";
import { describeError, errorCode } from "../../lib/store";
import { useHostRead } from "./useHostRead";

type Result = api.UnknotReach | { problem: string; project: boolean };

async function read(path: string): Promise<Result> {
  try {
    return await api.unknotReach(path);
  } catch (error) {
    return { problem: describeError(error), project: errorCode(error) === "unknot_not_initialized" };
  }
}

/** Overlap and the diff arrive independently. A path in both, or moved to the open
 * file by a click, still costs only one neighbourhood read until Refresh. */
export function useReviewMap(changes: string[], overlap: string[]) {
  const status = useHostRead(api.unknotStatus);
  const requests = useMemo(() => status.value && new Map<string, Promise<Result>>(), [status.value]);
  const [results, setResults] = useState(new Map<string, Result>());
  const [missing, setMissing] = useState<string | null>(null);

  useEffect(() => {
    setResults(new Map());
    setMissing(null);
    if (!requests) return;
    let live = true;
    // Each reach starts several processes. A long diff must not start them all at once.
    async function load(cache: Map<string, Promise<Result>>) {
      for (const path of new Set([...overlap, ...changes])) {
        const pending = cache.get(path) ?? read(path);
        cache.set(path, pending);
        const result = await pending;
        if (!live) return;
        if ("problem" in result && result.project) {
          setMissing(result.problem);
          return;
        }
        setResults((previous) => new Map(previous).set(path, result));
      }
    }
    void load(requests);
    return () => { live = false; };
  }, [requests, changes, overlap]);

  return { status: status.value, again: status.again, problem: status.problem ?? missing, results };
}
