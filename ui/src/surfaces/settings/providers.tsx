/**
 * Settings, Model providers (spec 009): one row per provider the host returned, in its order.
 *
 * JSX only. Every sentence and pill is `useProviders.ts`'s, and the rows, their runtimes and
 * the buttons each row offers are the host's: this file holds no list of providers and
 * decides nothing about what a row may test. A row with nothing to test draws no button,
 * rather than a disabled one, because its sentence already says why.
 *
 * Drawn with Settings' own rows and button (`controls.tsx`), filed under Agent tools. The
 * pill is an outlined Badge whose word is the statement; its colour only repeats it.
 */

import { useState, type ReactNode } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { t } from "../../lib/strings";
import { NOTE } from "./bodyparts";
import { BusyButton, SettingsButton as Button } from "./controls";
import {
  type ProviderPillState,
  actionOf,
  buttonLabelFor,
  localCheckedFor,
  localPillFor,
  pillWord,
  localSubFor,
  ownConfigurationLine,
  pendingReason,
  pillFor,
  runtimesLine,
  subFor,
  useProviders,
} from "./useProviders";
import { AddLocalModel } from "./agents";
import { LookAgain } from "./terminal";

/** The pill's ink per state. None glows and none animates: a row is a record of an answer. */
const PILL_TONE: Record<ProviderPillState, string> = {
  done: "text-success",
  clarifying: "text-foreground",
  failed: "text-destructive",
  draft: "text-muted-foreground",
};

export interface ProvidersPanelProps {
  status: api.ProvidersStatus;
  /** The last answer per provider, received in this window. Nothing in Rust keeps one. */
  results: Partial<Record<api.ProviderId, api.TestResult>>;
  /** When the discovery the Local row is drawn from reached this window; null before one. */
  discoveredAt: string | null;
  /** Absent: no button is drawn, rather than one a press would do nothing with. */
  onTest?: (provider: api.ProviderId, action: api.TestAction) => void;
  /** The provider whose press is being answered; its buttons wait and say why. */
  pending?: api.ProviderId | null;
  /** Why a press was not run, per provider: the host refused it. */
  refusals?: Partial<Record<api.ProviderId, string>>;
  /** What the Local row carries beneath it: Look again and the Add a model endpoint form. */
  local?: ReactNode;
}

function ProviderRowView({
  row,
  result,
  discoveredAt,
  onTest,
  pending,
  refusal,
  children,
}: {
  row: api.ProviderRow;
  result: api.TestResult | null;
  discoveredAt: string | null;
  onTest: ProvidersPanelProps["onTest"];
  pending: boolean;
  refusal: string | undefined;
  children?: ReactNode;
}) {
  const isLocal = row.provider === "local";
  const pill = isLocal ? localPillFor(row, discoveredAt) : pillFor(row, result);
  const sub = isLocal
    ? [localSubFor(row, discoveredAt), localCheckedFor(discoveredAt)].filter(Boolean).join(" ")
    : subFor(row, result);
  // The full stamp of whatever the sub is dated by, for a reader who needs more than HH:MM.
  const stamp = isLocal ? discoveredAt : result?.checked_at;
  return (
    <div
      className="flex min-w-0 items-start gap-4 border-t py-3"
      data-testid={`provider-row-${row.provider}`}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-medium">{row.name}</span>
        <span className={cn(NOTE, "select-text")} data-testid="provider-sub" title={stamp ?? undefined}>
          {sub}
        </span>
        <span className={NOTE} data-testid="provider-runtimes">
          {runtimesLine(row)}
        </span>
        {onTest && row.tests.length > 0 && (
          // A test's label is the whole request, a sentence, so it wraps rather than widen the page.
          <div className="flex flex-wrap items-center gap-2 [&_button]:h-auto [&_button]:max-w-full [&_button]:shrink [&_button]:text-left [&_button]:whitespace-normal">
            {row.tests.map((plan) =>
              pending ? (
                <Button
                  key={plan.kind}
                  variant="ghost"
                  size="inline"
                  testId={`provider-test-${row.provider}-${plan.kind}`}
                  onClick={() => {}}
                  disabled
                  disabledReason={pendingReason(row)}
                >
                  {buttonLabelFor(plan, row)}
                </Button>
              ) : (
                <Button
                  key={plan.kind}
                  variant="ghost"
                  size="inline"
                  testId={`provider-test-${row.provider}-${plan.kind}`}
                  onClick={() => onTest(row.provider, actionOf(plan))}
                >
                  {buttonLabelFor(plan, row)}
                </Button>
              ),
            )}
          </div>
        )}
        {refusal && (
          <span className={cn(NOTE, "select-text")} data-testid="provider-refusal">
            {t("providers.refused", { error: refusal })}
          </span>
        )}
        {children}
      </div>
      <Badge variant="outline" data-testid="provider-pill" className={cn("font-mono", PILL_TONE[pill.state])}>
        {pillWord(pill.label)}
      </Badge>
    </div>
  );
}

/**
 * Muse's models, read on a press and never when Settings opens, because reading them starts
 * `muse serve` (spec 003 FR-005). What that does and does not mean is drawn before the press.
 */
function MuseModels() {
  const options = useWorkspace((s) => s.agents?.launch_options.muse);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const models = options?.models.length ?? 0;
  const said = models > 0 ? t("providers.muse.read", { models }) : read ? options?.models_absent : null;
  const press = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.runtimeReadModels("muse");
      const { launch_options } = await api.agentsOverview();
      // Only the choices: a whole refresh would select a default agent discovery had cleared.
      useWorkspace.setState((s) => (s.agents ? { agents: { ...s.agents, launch_options } } : {}));
      setRead(true);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-w-0 flex-col items-start gap-1" data-testid="muse-models">
      <span className={NOTE}>{t("providers.muse.why")}</span>
      <BusyButton
        variant="ghost"
        size="inline"
        testId="muse-read-models"
        busy={busy}
        busyReason={t("providers.muse.busy")}
        onClick={() => void press()}
      >
        {t("providers.muse.button")}
      </BusyButton>
      {said && <span className={cn(NOTE, "select-text")}>{said}</span>}
      {error && (
        <span role="alert" className={cn(NOTE, "select-text")}>
          {t("providers.muse.failed", { error })}
        </span>
      )}
    </div>
  );
}

export function ProvidersPanel({
  status,
  results,
  discoveredAt,
  onTest,
  pending = null,
  refusals = {},
  local,
}: ProvidersPanelProps) {
  const own = ownConfigurationLine(status.own_configuration);
  return (
    <div className="flex min-w-0 flex-col" data-testid="providers-panel">
      {status.rows.map((row) => (
        <ProviderRowView
          key={row.provider}
          row={row}
          result={results[row.provider] ?? null}
          discoveredAt={discoveredAt}
          onTest={onTest}
          pending={pending === row.provider}
          refusal={refusals[row.provider]}
        >
          {row.provider === "local" ? local : row.runtimes.includes("muse") ? <MuseModels /> : null}
        </ProviderRowView>
      ))}
      {own && (
        <p className={cn(NOTE, "mt-2")} data-testid="providers-own-configuration">
          {own}
        </p>
      )}
    </div>
  );
}

/** The section as Settings mounts it: the host's rows, or what stands in until they arrive. */
export function ProvidersSection() {
  const { status, error, results, pending, refusals, test } = useProviders();
  if (error) {
    return (
      <p className={cn(NOTE, "select-text")} data-testid="providers-error">
        {t("providers.error", { error })}
      </p>
    );
  }
  if (!status) {
    return (
      <p className={NOTE} data-testid="providers-reading">
        {t("providers.reading")}
      </p>
    );
  }
  return (
    <ProvidersPanel
      status={status}
      results={results}
      discoveredAt={status.discovered_at}
      onTest={test}
      pending={pending}
      refusals={refusals}
      local={
        <>
          <LookAgain />
          <AddLocalModel />
        </>
      }
    />
  );
}
