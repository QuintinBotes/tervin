/**
 * Types for the one function `build-npm-packages.mjs` exports.
 *
 * The script is plain ESM and stays that way — it runs on a release runner with nothing
 * but node, and a build step between the tag and the packages would be one more thing
 * that can fail at the worst moment. This file is what lets the test import it under
 * `pnpm typecheck` without the module being `any`.
 */

/** One entry of `npm pack --json`'s result, in the shape this script reads. */
export interface PackResult {
  filename: string;
  id?: string;
  name?: string;
  version?: string;
  files?: { path: string; size: number; mode: number }[];
}

/**
 * The one result out of `npm pack --json`, whichever shape npm printed.
 *
 * `null` when the output carries no result — the caller dies with npm's own words rather
 * than publishing under a filename nobody produced.
 */
export function packResult(raw: string): PackResult | null;
