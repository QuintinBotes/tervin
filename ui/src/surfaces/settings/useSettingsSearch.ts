/**
 * The search in Settings (#985): over the rows' labels and explanations, read off the page.
 *
 * Nothing here names a row. While there is something in the field every group is mounted out of
 * sight, and what is searched is the text of the elements `design/tervin/Settings.tsx` marks,
 * so a row somebody adds is found without being added here.
 */

import { useEffect, useRef, useState } from "react";

export interface FoundRow {
  label: string;
  line: string;
  /** Where on the page it is: the section, then what has to be opened. */
  where: string;
  row: HTMLElement;
}

const said = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";

/** What a `<label>` around its own field says, without what is in the field. */
function nameOf(label: Element): string {
  const words = label.cloneNode(true) as Element;
  for (const field of words.querySelectorAll("input, textarea, select, button")) field.remove();
  return said(words);
}

/**
 * Whether `row` is put away by something the page itself holds. Landing on a row shows the page
 * and opens its group, and can show nothing else, so such a row is not one to land on.
 */
function putAway(row: HTMLElement, page: HTMLElement): boolean {
  for (let el: HTMLElement | null = row; el && el !== page; el = el.parentElement) {
    if (el.hasAttribute("hidden") && !el.hasAttribute("data-settings-group")) return true;
  }
  return false;
}

/** Every row drawn under `page`, and every field a plain `<label>` is drawn around. */
export function rowsOn(page: HTMLElement): FoundRow[] {
  const found: FoundRow[] = [];
  for (const labelled of page.querySelectorAll<HTMLElement>("[data-settings-label], label:not([data-settings-row])")) {
    const marked = labelled.hasAttribute("data-settings-label");
    if (!marked && !labelled.querySelector("input, textarea, select, button")) continue;
    const row = marked ? labelled.closest<HTMLElement>("[data-settings-row]") : labelled;
    const label = marked ? said(labelled) : nameOf(labelled);
    if (!row || !label || putAway(row, page)) continue;
    // A row can hold rows of its own; their explanations are theirs.
    const line = [...row.querySelectorAll("[data-settings-line]")]
      .filter((el) => el.closest("[data-settings-row]") === row)
      .map(said)
      .join(" ");
    const where = [
      said(row.closest("section")?.querySelector("h2")),
      // The fold's own summary is inside its `details`, and is where the row is already.
      row.tagName === "SUMMARY" ? "" : said(row.closest("details")?.querySelector("summary [data-settings-label]")),
      said(row.closest("[data-settings-group]")?.previousElementSibling?.querySelector("[data-settings-label]")),
    ];
    found.push({ label, line, where: where.filter(Boolean).join(" › "), row });
  }
  return found;
}

/** The rows whose label and explanation hold every word of `query`, in the page's order. */
export function rowsMatching(rows: FoundRow[], query: string): FoundRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(({ label, line }) => {
    const text = `${label} ${line}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export interface SettingsSearch {
  query: string;
  setQuery: (query: string) => void;
  searching: boolean;
  found: FoundRow[];
  go: (row: FoundRow) => void;
}

export function useSettingsSearch(openGroup: (id: string) => void): SettingsSearch {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundRow[]>([]);
  const landing = useRef<HTMLElement | null>(null);
  const searching = query.trim() !== "";

  useEffect(() => {
    if (!searching) return;
    const page = document.querySelector<HTMLElement>("[data-settings-page]");
    if (!page) return;
    const read = () => setFound(rowsMatching(rowsOn(page), query));
    read();
    // Most groups draw their rows once the host has answered.
    const watch = new MutationObserver(read);
    watch.observe(page, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [searching, query]);

  // After the render that puts the page back: a hidden row cannot be scrolled to or focused.
  useEffect(() => {
    const row = landing.current;
    if (searching || !row) return;
    landing.current = null;
    // Focusable only while it holds the focus, so a press on any other row does nothing new.
    const added = row.tagName !== "SUMMARY";
    if (added) {
      row.tabIndex = -1;
      row.addEventListener("blur", () => row.removeAttribute("tabindex"), { once: true });
    }
    row.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: "center" });
  });

  return {
    query,
    setQuery,
    searching,
    found: searching ? found : [],
    go: ({ row }) => {
      const fold = row.closest("details");
      if (fold && row.tagName !== "SUMMARY") fold.open = true;
      const group = row.closest("[data-settings-group]")?.getAttribute("data-settings-group");
      if (group) openGroup(group);
      landing.current = row;
      setQuery("");
    },
  };
}
