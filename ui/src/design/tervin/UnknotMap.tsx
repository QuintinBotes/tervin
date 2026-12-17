import type { UnknotMap } from "@/lib/api";
import { t } from "@/lib/strings";

// Seven characters match the short commit in Unknot's row header.
function short(commit: string | null) {
  return commit?.slice(0, 7) || t("unknot.noCommit");
}

export function mapSource(map: UnknotMap) {
  return t("unknot.map", { version: map.version, commit: short(map.mapped_commit) });
}

export function MapHeader({ map }: { map: UnknotMap }) {
  return (
    <div className="text-xs">
      <div>{mapSource(map)}</div>
      {map.stale && (
        <strong>{t("unknot.stale", { mapped: short(map.mapped_commit), head: short(map.head) })}</strong>
      )}
    </div>
  );
}
