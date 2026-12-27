/** The search field in Settings' header, and the rows it found. What is found is `useSettingsSearch.ts`'s. */

import type { KeyboardEvent } from "react";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/strings";
import type { SettingsSearch } from "@/surfaces/settings/useSettingsSearch";

const RESULT = "settings-search-result";

/** Down and Up walk the field and the results as one list; Tab reaches each as well. */
function walk(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const surface = event.currentTarget.closest('[data-testid="settings-surface"]');
  const stops = [
    ...(surface?.querySelectorAll<HTMLElement>(
      `[data-testid="settings-search"], [data-testid="${RESULT}"]`,
    ) ?? []),
  ];
  const next = stops[stops.indexOf(event.currentTarget) + (event.key === "ArrowDown" ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

export function SettingsSearchField({ search }: { search: SettingsSearch }) {
  return (
    <Input
      type="search"
      aria-label={t("settings.search")}
      placeholder={t("settings.search")}
      data-testid="settings-search"
      spellCheck={false}
      className="w-60 max-w-[45%]"
      value={search.query}
      onChange={(event) => search.setQuery(event.target.value)}
      onKeyDown={(event) => {
        const first = search.found[0];
        if (event.key === "Enter" && first) {
          event.preventDefault();
          search.go(first);
        } else if (event.key === "Escape" && search.query) {
          event.preventDefault();
          search.setQuery("");
        } else walk(event);
      }}
    />
  );
}

export function SettingsSearchResults({ search }: { search: SettingsSearch }) {
  const { found } = search;
  return (
    <>
      <p role="status" data-testid="settings-search-count" className="m-0 pb-2 text-xs text-muted-foreground">
        {found.length === 0
          ? t("settings.search.none")
          : found.length === 1
            ? t("settings.search.one")
            : t("settings.search.count", { count: found.length })}
      </p>
      <ul className="m-0 flex list-none flex-col p-0" aria-label={t("settings.search.results")}>
        {found.map((row, i) => (
          <li key={i} className="border-t">
            <button
              type="button"
              data-testid={RESULT}
              className="flex w-full cursor-pointer flex-col gap-0.5 px-2 py-2.5 text-left outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => search.go(row)}
              onKeyDown={walk}
            >
              <span className="font-medium">{row.label}</span>
              {row.line && <span className="line-clamp-2 text-xs text-muted-foreground">{row.line}</span>}
              <span className="text-xs text-muted-foreground">{row.where}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
