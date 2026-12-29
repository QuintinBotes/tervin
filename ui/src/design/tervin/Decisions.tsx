/**
 * History's Decisions view: every sealed Run, who ran it, what happened, and the gate it went
 * through, with the seal's Check and Export in the view's own header.
 *
 * **Presentational.** Every word and every action comes from `useLedger()` in
 * `surfaces/ledger`; this lives here because Tailwind reads this folder and not that one. The
 * empty states stay in `surfaces/ledger/LedgerSurface.tsx`, where `empty.dom.test.tsx` reads them.
 */

import type { KeyboardEvent, ReactNode } from "react";
import {
  Ban, Check, CircleAlert, CircleDashed, Eye, LoaderCircle, Minus, Square, X, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { useLedger } from "@/surfaces/ledger/useLedger";
import { CoveredText } from "./Covered";
import { FilterChip } from "./History";

type Ledger = ReturnType<typeof useLedger>;
type Row = Ledger["rows"][number];

const GATE_ICON: Record<string, LucideIcon> = {
  enforced_allow: Check,
  enforced_deny: Ban,
  enforced_unanswered: CircleDashed,
  observed: Eye,
  ungated: Minus,
};

/** The outcome's glyph, keyed on the hook's settled state; nothing here is live. */
const OUTCOME_ICON: Record<string, LucideIcon> = { done: Check, failed: X, clarifying: Square, held: CircleDashed };

/** The seal's state as a glyph beside its words; the words carry it, the glyph repeats it. */
function SealGlyph({ seal }: { seal: Ledger["seal"] }) {
  if (seal.pill === "running") {
    return <LoaderCircle aria-hidden data-live="" className="size-3.5 text-primary data-[live]:animate-spin" />;
  }
  const Icon = seal.pill === "done" ? Check : seal.tone === "tone-amber" ? CircleAlert : CircleDashed;
  return <Icon aria-hidden className="size-3.5" />;
}

export function DecisionsView({
  ledger,
  empty,
  noMatch,
}: {
  ledger: Ledger;
  /** The empty ledger's sentence, drawn by the surface. */
  empty: ReactNode;
  noMatch: ReactNode;
}) {
  if (ledger.unread) {
    return <p className="m-0 text-sm" data-testid="ledger-unread">{ledger.unread}</p>;
  }
  const intact = ledger.seal.pill === "done";
  const broken = ledger.seal.tone === "tone-amber";
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1.5 rounded-xl border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span
            data-testid="ledger-seal-state"
            title={ledger.seal.why}
            className={cn(
              "inline-flex items-center gap-1.5 font-mono text-sm",
              intact && "text-success",
              broken && "text-destructive",
            )}
          >
            <SealGlyph seal={ledger.seal} />
            {ledger.seal.state}
          </span>
          <span id="ledger-seal-detail" className="font-mono text-xs text-muted-foreground">{ledger.seal.detail}</span>
          <span className="flex-1" />
          <Button
            variant="outline"
            data-testid="ledger-check"
            disabled={ledger.checkButton.disabled}
            aria-describedby={ledger.checkButton.disabled ? "ledger-seal-detail" : undefined}
            onClick={ledger.checkButton.onClick}
          >
            {ledger.checkButton.children}
          </Button>
          <Button variant="outline" data-testid="ledger-export" disabled aria-describedby="ledger-export-why">
            {ledger.exportButton.children}
          </Button>
        </div>
        <span id="ledger-export-why" className="text-xs text-muted-foreground">{ledger.exportButton.disabledReason}</span>
        <span className="text-xs text-muted-foreground" data-testid="ledger-line">{ledger.line}</span>
        <span className="text-xs text-muted-foreground" data-testid="ledger-caveat">{ledger.caveat}</span>
      </div>

      <div role="group" aria-label={ledger.controlsLabel} className="flex flex-wrap items-center gap-2">
        <Input
          value={ledger.query}
          onChange={ledger.onQueryChange}
          placeholder={ledger.searchPlaceholder}
          aria-label={ledger.searchLabel}
          spellCheck={false}
          autoComplete="off"
          data-testid="ledger-search"
          className="h-8 max-w-[40ch] flex-[1_1_220px]"
        />
        {ledger.filters.map((filter) => (
          <FilterChip key={filter.id} label={filter.label} hint={filter.why}
            selected={filter.selected} onPress={filter.onPress} />
        ))}
        {ledger.count !== null && <span className="text-xs text-muted-foreground" data-testid="ledger-count">{ledger.count}</span>}
      </div>

      {ledger.result && (
        <p
          data-testid={ledger.result.testId}
          className={cn("m-0 text-sm", ledger.result.testId === "ledger-intact" ? "text-success" : "text-destructive")}
        >
          {ledger.result.text}
        </p>
      )}
      {ledger.reading && <p className="m-0 text-xs text-muted-foreground" data-testid="ledger-reading">{ledger.reading}</p>}
      {empty}
      {ledger.hasRuns && (
        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
          <div className="overflow-x-auto">
            <table aria-label={ledger.tableLabel} className="w-full border-collapse text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  {ledger.columns.map((name) => (
                    <th key={name} className="border-b px-3 py-2 font-medium whitespace-nowrap">{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ledger.rows.map((row) => <DecisionRow key={row.id} row={row} stop={ledger.stopRowAction} />)}
              </tbody>
            </table>
          </div>
          {noMatch}
          <p className="m-0 border-t px-3 py-2 text-xs text-muted-foreground" data-testid="ledger-stoppable-explanation">
            {ledger.stoppableWhy}
          </p>
        </div>
      )}
    </div>
  );
}

function DecisionRow({ row, stop }: { row: Row; stop: Ledger["stopRowAction"] }) {
  const select = row.onSelect;
  const onKeyDown = select
    ? (event: KeyboardEvent) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        select();
      }
    : undefined;
  const GateIcon = GATE_ICON[row.gate.gate] ?? CircleAlert;
  const OutcomeIcon = OUTCOME_ICON[row.end.state] ?? CircleDashed;
  const cell = "px-3 py-2 align-middle";
  return (
    <tr
      tabIndex={select ? 0 : undefined}
      onClick={select}
      onKeyDown={onKeyDown}
      className={cn("border-b last:border-b-0", select && "cursor-default hover:bg-muted focus-visible:bg-muted focus-visible:outline-none")}
    >
      <td className={cell}>
        <span title={row.who.why} className="inline-flex items-baseline gap-2">
          <span data-who className={cn("max-w-[24ch] overflow-hidden text-ellipsis whitespace-nowrap", row.who.role && "text-muted-foreground")}>
            {row.who.name}
          </span>
          {row.who.role && <span data-who-role className="text-xs text-muted-foreground">{row.who.role}</span>}
          {row.threadButton && (
            <span onClick={stop} onKeyDown={stop}>
              <Button
                variant="ghost"
                size="xs"
                data-testid={row.threadButton.testId}
                title={row.threadButton.title}
                onClick={row.threadButton.onClick}
              >
                {row.threadButton.children}
              </Button>
            </span>
          )}
        </span>
      </td>
      <td className={cell}>
        <span title={row.does}>
          <span className="block max-w-[64ch] font-mono [overflow-wrap:anywhere] whitespace-pre-wrap" title={row.intentWhy}>
            {row.intent}
          </span>
          {row.refusal && (
            <span data-slot="refusal" title={row.refusal.why} className="block max-w-[64ch] text-xs [overflow-wrap:anywhere] text-muted-foreground">
              {row.refusal.text}
            </span>
          )}
          {row.rewritten !== null && (
            <span data-slot="rewritten" className="block max-w-[64ch] text-xs [overflow-wrap:anywhere] text-muted-foreground">
              <CoveredText text={row.rewritten} />
            </span>
          )}
          <span data-slot="seal" title={row.seal.why} className="font-mono text-xs text-muted-foreground">{row.seal.short}</span>
        </span>
      </td>
      <td className={cn(cell, "text-right")}>
        <span className="font-mono text-xs text-muted-foreground tabular-nums" title={row.at.full}>{row.at.short}</span>
      </td>
      <td className={cn(cell, "text-right")}>
        <span className="font-mono text-xs tabular-nums">{row.duration}</span>
      </td>
      <td className={cn(cell, "text-right")}>
        <span className="tabular-nums" title={row.end.why}>
          <span data-slot="outcome" className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", row.end.state === "failed" && "text-destructive")}>
            <OutcomeIcon aria-hidden className="size-3.5 flex-none" />
            {row.end.word}
          </span>
        </span>
      </td>
      <td className={cell}>
        <span title={row.gate.why} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <GateIcon aria-hidden className="size-3.5 flex-none text-muted-foreground" />
          {row.gate.word}
        </span>
      </td>
    </tr>
  );
}
