/**
 * Settings, Model providers (spec 009): one row per provider the host returned, in its order.
 *
 * JSX only. Every sentence and pill is `useProviders.ts`'s, and the rows, their runtimes and
 * the buttons each row offers are the host's: this file holds no list of providers and
 * decides nothing about what a row may test. A row with nothing to test draws no button,
 * rather than a disabled one, because its sentence already says why.
 *
 * Drawn with the setting row this branch has (`controls.tsx`'s geometry). The design's own
 * section box, row and pill geometry (D:281-298) arrive with the redesign.
 */

import type { ReactNode } from "react";
import type * as api from "../../lib/api";
import { Button } from "../../design/glow/Button";
import { Pill } from "../../design/glow/Pill";
import { t } from "../../lib/strings";
import {
  actionOf,
  buttonLabelFor,
  localCheckedFor,
  localPillFor,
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
      className="row setting-row"
      data-testid={`provider-row-${row.provider}`}
      style={{
        gap: "var(--sp-7)",
        alignItems: "flex-start",
        padding: "var(--sp-6) 0",
      }}
    >
      <div className="col grow" style={{ gap: "var(--sp-2)", minWidth: 0 }}>
        <span style={{ fontSize: "var(--text-body)" }}>{row.name}</span>
        <span className="meta selectable" data-testid="provider-sub" title={stamp ?? undefined}>
          {sub}
        </span>
        <span className="meta" data-testid="provider-runtimes">
          {runtimesLine(row)}
        </span>
        {onTest && row.tests.length > 0 && (
          <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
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
          <span className="meta selectable" data-testid="provider-refusal">
            {t("providers.refused", { error: refusal })}
          </span>
        )}
        {children}
      </div>
      <Pill state={pill.state} label={pill.label} register="machine" />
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
    <div className="col" data-testid="providers-panel">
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
          {row.provider === "local" ? local : null}
        </ProviderRowView>
      ))}
      {own && (
        <p className="meta" data-testid="providers-own-configuration">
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
      <p className="meta selectable" data-testid="providers-error">
        {t("providers.error", { error })}
      </p>
    );
  }
  if (!status) {
    return (
      <p className="meta" data-testid="providers-reading">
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
