/**
 * What the host does with `settings_merge`, for tests that have no host.
 *
 * `RowChange::onto` in `settings_file.rs`, over the rows a test already answers `settingsGet` and
 * `settingsSet` with. `settingsrows.cases.json` is read by a test on each side, so the two agree.
 */

import { isDeepStrictEqual } from "node:util";
import { vi } from "vitest";
import * as api from "./lib/api";

type Fields = Record<string, unknown>;
const isFields = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);

function merge(into: unknown, from: unknown): unknown {
  if (!isFields(into) || !isFields(from)) return from;
  const out = { ...into };
  for (const [key, value] of Object.entries(from)) out[key] = merge(out[key], value);
  return out;
}

export function changed(raw: string | null, change: api.RowChange): string {
  let stored: unknown = null;
  try {
    stored = JSON.parse(raw ?? "null");
  } catch {
    // Holds nothing to keep.
  }
  // Over IPC an undefined field is no field.
  const sent = JSON.parse(JSON.stringify(change)) as api.RowChange;
  if ("fields" in sent) {
    const { set = {}, drop = [], drop_if = {}, absent = {} } = sent.fields;
    const row = { ...absent, ...(isFields(stored) ? stored : {}) };
    for (const field of drop) delete row[field];
    for (const field in drop_if) if (isDeepStrictEqual(row[field], drop_if[field])) delete row[field];
    return JSON.stringify(merge(row, set));
  }
  const { by, put = [], drop = [], front = false } = sent.list;
  const same = (a: unknown, b: unknown) =>
    by === null ? isDeepStrictEqual(a, b) : isDeepStrictEqual((a as Fields)[by], (b as Fields)[by]);
  const rows: unknown[] = Array.isArray(stored) ? [...stored] : [];
  const fresh: unknown[] = [];
  for (const entry of put) {
    const at = rows.findIndex((row) => same(row, entry));
    if (at === -1) fresh.push(entry);
    else rows[at] = entry;
  }
  const dropped = (row: unknown) => drop.some((gone) => same(row, gone));
  const first = rows.findIndex(dropped);
  rows.splice(front ? 0 : first === -1 ? rows.length : first, 0, ...fresh);
  return JSON.stringify(rows.filter((row) => !dropped(row)));
}

/** Answer `settingsMerge` from the test's own `settingsGet`, into its own `settingsSet`. */
export function mergeLikeTheHost(): void {
  vi.spyOn(api, "settingsMerge").mockImplementation(async (key, change) =>
    api.settingsSet(key, changed(await api.settingsGet(key).catch(() => null), change)),
  );
}
