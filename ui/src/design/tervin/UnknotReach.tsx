import { useCallback, useState } from "react";
import { ChevronRight } from "lucide-react";
import * as api from "@/lib/api";
import { t } from "@/lib/strings";
import { useHostRead } from "@/surfaces/review/useHostRead";
import { MapHeader, mapSource } from "./UnknotMap";

export function NamedReaches({ blast }: { blast?: api.BlastRadius }) {
  // Different spellings in one command can resolve to the same file.
  const paths = new Map<string, api.NamedPath>();
  for (const path of blast?.named ?? []) {
    if (path.reach === "inside_worktree" || path.reach === "inside_project") paths.set(path.resolved, path);
  }
  if (!paths.size) return null;
  // Reserve the space while reading so Allow cannot move under an approaching pointer.
  return (
    <section aria-label={t("unknot.reaches")} className="flex h-28 flex-none flex-col gap-1 overflow-auto text-xs [overflow-wrap:anywhere]">
      <strong>{t("unknot.reaches")}</strong>
      {[...paths.values()].map((path) => <NamedReach key={path.resolved} path={path} />)}
    </section>
  );
}

function NamedReach({ path }: { path: api.NamedPath }) {
  const read = useCallback(() => api.unknotReach(path.resolved), [path.resolved]);
  const { value, problem, loading } = useHostRead(read);
  return (
    <div>
      <div className="font-mono">{path.text}</div>
      {loading && <div>{t("unknot.reading")}</div>}
      {problem && <div>{problem}</div>}
      {value && <UnknotReach reach={value} path={path.resolved} />}
    </div>
  );
}

export function UnknotReach({ reach, path, review }: { reach: api.UnknotReach; path: string; review?: boolean }) {
  const { map, importers, hub, cut } = reach;
  return (
    <div className="flex flex-col gap-0.5 border-l pl-3 text-xs [overflow-wrap:anywhere]">
      <MapHeader map={map} />
      {reach.outside_map ? <div>{t("unknot.outside")}</div> : (
        <>
          <div>{importers.length === 1
            ? t("unknot.importer", { id: importers[0]! })
            : t("unknot.importers", { n: importers.length })}</div>
          {hub && <div>{t("unknot.hub", hub)}</div>}
          {cut && <div>{t("unknot.cut", { n: importers.length })}</div>}
          {importers.map((id) => (
            <Importer key={id} path={path} id={id} sub={review ? mapSource(map) : null} />
          ))}
        </>
      )}
    </div>
  );
}

function Importer({ path, id, sub }: { path: string; id: string; sub: string | null }) {
  const [open, setOpen] = useState(false);
  const read = useCallback(() => api.unknotReach(path, id), [path, id]);
  const { value, problem, loading } = useHostRead(open ? read : null);
  return (
    <div>
      <button type="button" className="flex items-center gap-1 text-left hover:underline"
        aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight aria-hidden className={open ? "size-3 rotate-90" : "size-3"} />
        <span className="font-mono">{id}</span>
      </button>
      {sub && <div className="pl-4">{sub}</div>}
      {loading && <div>{t("unknot.reading")}</div>}
      {problem && <div>{problem}</div>}
      {value && (
        <div className="ml-4 border-l pl-2">
          <MapHeader map={value.map} />
          {!value.expanded?.provenance && <div>{t("unknot.outside")}</div>}
          {value.expanded?.provenance?.map((fact, i) => {
            const confidence = t("unknot.confidence", { value: fact.confidence });
            return (
              <div key={i}>
                <span className="font-mono">{fact.source_ref}</span>{" "}
                <span>{fact.extractor}</span>{" "}
                <span>{fact.source_type}</span>
                {fact.source_type === "inference"
                  ? <small className="block text-xs">{confidence}</small>
                  : <span className="ml-1">{confidence}</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
