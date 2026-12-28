/**
 * The settings rows every window keeps a copy of, and how one is changed and read again (#1022).
 *
 * A window sends what it changed and the host merges it into the row, so an old copy here never
 * reaches the store. A row is read again only while no write of it from this window is under way,
 * so what the person just chose is not replaced on screen by what was stored before it.
 */

import * as api from "./api";

interface Row {
  /** The last write asked for, until it has answered. */
  last: Promise<void> | null;
  /** Counts what makes a read of the row that began earlier an old one. */
  moved: number;
}

const rows = new Map<string, Row>();
let allMoved = 0;

function rowOf(key: string): Row {
  let row = rows.get(key);
  if (!row) rows.set(key, (row = { last: null, moved: 0 }));
  return row;
}

/** Send a write of this row after the ones asked for before it. */
export function writeRow(key: string, send: () => Promise<void>): Promise<void> {
  const row = rowOf(key);
  row.moved++;
  const write = row.last ? row.last.then(send) : send();
  const last = write
    .catch(() => {})
    .then(() => {
      if (row.last === last) row.last = null;
    });
  row.last = last;
  return write;
}

export const changeRow = (key: string, change: api.RowChange): Promise<void> =>
  writeRow(key, () => api.settingsMerge(key, change));

/** Something else wrote this row, or without a key any of them, so a read under way is too old. */
export function rowMoved(key?: string): void {
  if (key === undefined) allMoved++;
  else rowOf(key).moved++;
}

/** The row as it is stored, once no write of this window's is under way. `get` where a command reads it. */
export async function readRow<T = string | null>(
  key: string,
  get = () => api.settingsGet(key) as Promise<T>,
): Promise<T> {
  const row = rowOf(key);
  for (;;) {
    while (row.last) await row.last;
    const before = row.moved + allMoved;
    try {
      const raw = await get();
      if (before === row.moved + allMoved) return raw;
    } catch (e) {
      if (before === row.moved + allMoved) throw e;
    }
  }
}

/** What moved between two copies of a list. `by` is the field that says an entry is the same one, or null for the whole entry. */
export function listChange<T>(by: (keyof T & string) | null, before: T[], after: T[], front = false): api.RowChange {
  const same = (a: T, b: T) => (by === null ? a === b : a[by] === b[by]);
  const put = after.filter((entry) => {
    const was = before.find((b) => same(b, entry));
    return was === undefined || JSON.stringify(was) !== JSON.stringify(entry);
  });
  const drop = before.filter((entry) => !after.some((a) => same(a, entry)));
  return { list: { by, put, drop, front } };
}
