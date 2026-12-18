import type { UnknotMap, UnknotReach, UnknotStatus } from "@/lib/api";

export const map: UnknotMap = {
  version: "0.4.0", mapped_commit: "abc123456789", head: "abc123456789", stale: false,
};

export function status(over: Partial<UnknotStatus> = {}): UnknotStatus {
  return { map, mode: null, active_run: null, campaigns: [], slices: [], ...over };
}

export function reach(path: string, over: Partial<UnknotReach> = {}): UnknotReach {
  return {
    map, path, outside_map: false, importers: ["module:a.ts"], edge_count: 1,
    cut: false, hub: null, expanded: null, ...over,
  };
}
