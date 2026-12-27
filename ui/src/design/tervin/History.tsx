/**
 * History: what ran, what was launched, what was decided and what was asked.
 *
 * **Presentational.** Every word and every action comes from `useHistory()`, `useRuns()` and
 * `useLedger()` in their surface folders; this lives here because Tailwind reads this folder
 * and not those. The Commands list itself is still `components/BlocksPanel.tsx`, drawn inside
 * this frame: its rows are the old ones (spec 048, T080).
 */

import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMasked } from "@/lib/cover";
import { cn } from "@/lib/utils";
import type * as api from "@/lib/api";
import type { useHistory } from "@/surfaces/history/useHistory";
import { PageHeader } from "./PageHeader";
import { StateGlyph, type GlyphState } from "./StateGlyph";

type History = ReturnType<typeof useHistory>;

/** The header, the four tabs, and whichever view is open under them. */
export function HistoryFrame({
  views,
  view,
  onView,
  label,
  children,
}: {
  views: readonly { id: string; label: string }[];
  view: string;
  onView: (id: string) => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="tv flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
      <PageHeader title="History">
        <Tabs value={view} onValueChange={(next) => onView(String(next))}>
          <TabsList aria-label={label}>
            {views.map((v) => (
              <TabsTrigger key={v.id} value={v.id} className="px-3">
                {v.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </PageHeader>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto px-5 py-4">{children}</div>
    </div>
  );
}

/**
 * A filter that is on or off, with the count it would leave where it has one.
 *
 * A button with `aria-pressed`, so the state is said in the accessibility tree and drawn as a
 * fill and a border together, never as a colour alone.
 */
export function FilterChip({
  label,
  count,
  hint,
  selected,
  onPress,
}: {
  label: string;
  count?: string;
  hint?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      data-slot="filter-chip"
      aria-pressed={selected}
      title={hint}
      onClick={onPress}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap",
        selected ? "border-primary bg-accent text-foreground" : "text-muted-foreground hover:bg-muted",
      )}
    >
      {label}
      {count !== undefined ? " " : null}
      {count !== undefined && (
        <Badge variant="secondary" className="tabular-nums">
          {count}
        </Badge>
      )}
    </button>
  );
}

/** A text box that narrows a list, named for a screen reader by its label. */
export function SearchBox({
  label,
  value,
  placeholder,
  onChange,
  testId,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  testId?: string;
}) {
  return (
    <Input
      aria-label={label}
      value={value}
      placeholder={placeholder}
      spellCheck={false}
      autoComplete="off"
      data-testid={testId}
      onChange={(event) => onChange(event.target.value)}
      className="h-8 max-w-100 flex-[0_1_400px]"
    />
  );
}

/** The Commands view's toolbar: search, the chips, the host choice and the count. */
export function CommandsToolbar({ history, host }: { history: History; host: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={history.controlsLabel}
      data-testid="history-controls"
      // The class is the Glow host Select's: `history.css` hides its colour tile from here.
      className="history-controls flex flex-none flex-wrap items-center gap-2"
    >
      <SearchBox
        label={history.searchLabel}
        value={history.query}
        placeholder={history.searchPlaceholder}
        onChange={history.setQuery}
        testId="history-search"
      />
      {history.chips.map((chip) => (
        <FilterChip key={chip.id} label={chip.label} count={chip.count} hint={chip.hint}
          selected={chip.selected} onPress={chip.onPress} />
      ))}
      {host}
      <span className="overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground tabular-nums" data-testid="history-count">
        {history.count}
      </span>
      {history.detailNote && (
        <span className="overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground" data-testid="history-detail-where">
          {history.detailNote}
        </span>
      )}
    </div>
  );
}

/** One sitting at one pane: its day, its time range, its project and branch, and its rows. */
export function SessionCard({
  group,
  children,
}: {
  group: History["groups"][number];
  children: ReactNode;
}) {
  return (
    <section className="mb-3 overflow-hidden rounded-xl border bg-card" aria-label={`${group.day} ${group.range}`}>
      <div
        data-testid="history-session"
        title={group.hint}
        className="flex items-center gap-3 border-b px-3.5 py-2 text-xs text-muted-foreground"
      >
        <span className="font-medium text-foreground">{group.day}</span>
        <span className="tabular-nums" data-testid="history-session-range">{group.range}</span>
        <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap font-mono" title={group.name}>{group.name}</span>
        <span className="flex-none tabular-nums">{group.count}</span>
      </div>
      {children}
    </section>
  );
}

const BLOCK_GLYPH: Partial<Record<api.BlockStatus, GlyphState>> = {
  running: "running",
  succeeded: "finished",
  failed: "failed",
  interrupted: "stopped",
};

/** What the list adds up to, behind a disclosure so the list stays the larger reading. */
export function AboutCard({ history, nothing }: {
  history: History;
  /** The summary's sentence at zero, drawn by the surface, where the empty-state census reads it. */
  nothing: ReactNode;
}) {
  const masked = useMasked();
  const Chevron = history.aboutOpen ? ChevronDown : ChevronRight;
  return (
    <section className="flex-none rounded-xl border bg-card">
      <button
        type="button"
        data-testid="history-about"
        aria-expanded={history.aboutOpen}
        aria-controls="history-about-body"
        title={history.aboutTitle}
        onClick={history.toggleAbout}
        className="flex w-full items-center gap-1.5 px-3.5 py-2 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <Chevron aria-hidden className="size-3.5" />
        About these results
      </button>
      <div id="history-about-body" hidden={history.aboutHidden} className="max-h-[33vh] overflow-auto border-t px-3.5 py-3 text-sm">
        {history.summaryEmpty ? (
          nothing
        ) : (
          <div className="flex flex-col gap-4">
            <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3">
              {history.facts.map((fact) => (
                <div key={fact.label} title={fact.hint} className="flex flex-col gap-0.5">
                  <dt className="text-xs text-muted-foreground">{fact.label}</dt>
                  <dd className="m-0 font-medium tabular-nums">{fact.value}</dd>
                </div>
              ))}
            </dl>
            {history.hasSlowest && (
              <div data-testid="history-slowest" className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">Slowest here</span>
                {history.slowest.map((block) => {
                  const glyph = BLOCK_GLYPH[block.status];
                  return (
                    <div key={block.id} className="flex items-center gap-2">
                      <span className="w-24 flex-none text-xs">
                        {glyph ? <StateGlyph state={glyph} /> : block.status}
                      </span>
                      <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap font-mono text-xs" title={masked(block.command)}>{masked(block.command)}</span>
                      <span className="flex-none text-xs tabular-nums">{block.duration}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="text-xs text-muted-foreground text-pretty">
              Search runs over command text <em>and</em> output. A shell&apos;s history holds
              only what you typed, so the flag that fixed a build six months ago is findable
              here and nowhere else.
              <div className="mt-1">{history.notes}</div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/** The Prompts view: the prompt search and what it is, in one card. */
export function PromptsCard({ children }: { children: ReactNode }) {
  return (
    <section data-testid="history-prompts" className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card">
      {children}
    </section>
  );
}
