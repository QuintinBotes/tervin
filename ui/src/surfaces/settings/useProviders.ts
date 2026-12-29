/**
 * Model providers: every word and pill the panel draws, decided from the host's answer.
 *
 * `providers.tsx` is JSX; the sentences are here so a test can put a value into them (spec
 * 009). Two rules carry the honesty of the panel and both are in this file:
 *
 * - **Connected and Signed in come only from a reply in this window, with its time.** A
 *   variable that is set, a name saved in a profile and a CLI on PATH each earn `Not
 *   tested`, because none of them is an answer from anybody.
 * - **"No key" needs both of its halves observed**: the host said the variable is unset
 *   where it looked (Tervin's environment and the login shell), and the CLI is on neither
 *   PATH. A 401, a shell that did not answer and an unread PATH each say what Tervin could
 *   not establish instead.
 *
 * Nothing here holds a list of providers. The rows are the host's, in the host's order.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { formatClock } from "../../lib/time";

/** The four inks a provider pill is drawn in. None of them is a live state. */
export type ProviderPillState = "done" | "clarifying" | "failed" | "draft";

/**
 * The seven words a provider pill may carry, and the colour each is drawn in.
 *
 * None of these states glows: `clarifying` is amber and still, `draft` is muted. A provider
 * row is a record of an answer, never an activity in progress.
 */
export const PROVIDER_PILLS = {
  Connected: "done",
  "Signed in": "done",
  Partial: "clarifying",
  "Not reached": "clarifying",
  "No key": "failed",
  "Not tested": "draft",
  "Nothing answering": "draft",
} as const satisfies Record<string, ProviderPillState>;

export type ProviderPillLabel = keyof typeof PROVIDER_PILLS;

export interface ProviderPill {
  label: ProviderPillLabel;
  state: ProviderPillState;
}

function pill(label: ProviderPillLabel): ProviderPill {
  return { label, state: PROVIDER_PILLS[label] };
}

/** The words a pill is drawn with. The label itself is what the code compares. */
export const pillWord = (label: ProviderPillLabel): string => t(`providers.pill.${label}`);

/** The CLI was looked for on both PATHs and is on neither: an observation, not a guess. */
function cliObservedAbsent(row: api.ProviderRow): boolean {
  return row.cli?.located?.kind === "not_installed";
}

/** A reply that arrived, with the time it arrived. Without the time it is not drawn. */
function replied(result: api.TestResult | null): result is api.TestResult {
  return result !== null && result.checked_at !== "";
}

export function pillFor(row: api.ProviderRow, result: api.TestResult | null): ProviderPill {
  if (!replied(result)) return pill("Not tested");
  switch (result.outcome) {
    case "answered":
      return pill("Connected");
    case "signed_in":
      return pill("Signed in");
    case "refused":
    case "undecided":
    case "not_signed_in":
      return pill("Not reached");
    case "variable_unset":
      return pill(cliObservedAbsent(row) ? "No key" : "Not tested");
    case "variable_unusable":
    case "could_not_check":
      return pill("Not tested");
  }
}

/** What the row says before anyone has pressed anything. */
function statusSentence(row: api.ProviderRow): string {
  const parts: string[] = [];
  const cli = row.cli;
  if (cli) {
    const located = cli.located;
    if (located === null) parts.push(t("providers.cli.unread", { binary: cli.binary }));
    else if (located.kind === "not_installed") parts.push(t("providers.cli.absent", { binary: cli.binary }));
    else if (located.kind === "unproven") {
      parts.push(
        t("providers.cli.unproven", {
          binary: cli.binary,
          reason: located.value.reason,
        }),
      );
    } else parts.push(t("providers.cli.manages", { binary: cli.binary }));
  }
  const variable = row.variable;
  if (variable) {
    const namedBy =
      variable.named_by.length > 0
        ? t("providers.variable.namedBy", {
            profiles: variable.named_by.map((id) => `'${id}'`).join(", "),
          })
        : "";
    parts.push(
      t(variable.set ? "providers.variable.set" : "providers.variable.notSet", {
        name: variable.name,
        namedBy,
      }),
    );
  }
  return parts.join(" ");
}

function requestPlan(row: api.ProviderRow) {
  return row.tests.find((plan) => plan.kind === "request");
}

function cliCommand(row: api.ProviderRow): string {
  const plan = row.tests.find((p) => p.kind === "cli");
  return plan?.kind === "cli" ? plan.command : (row.cli?.binary ?? row.name);
}

/** What one press established, in the words of whoever established it. */
function resultSentence(row: api.ProviderRow, result: api.TestResult): string {
  const time = formatClock(result.checked_at);
  const host = requestPlan(row)?.host ?? row.name;
  const name = row.variable?.name ?? "";
  const reason = result.reason ?? "";
  switch (result.outcome) {
    case "answered": {
      const said = t(result.more ? "providers.result.answeredMore" : "providers.result.answered", {
        host,
        models: result.models,
        time,
      });
      return result.from === "login_shell" ? `${said} ${t("providers.result.fromLoginShell")}` : said;
    }
    case "refused":
      return t("providers.result.refused", { host, time });
    case "undecided":
      return t("providers.result.undecided", { host, reason, time });
    case "signed_in":
      return t("providers.result.signedIn", { command: cliCommand(row), time });
    case "not_signed_in":
      return t("providers.result.notSignedIn", {
        command: cliCommand(row),
        time,
      });
    case "variable_unset":
      return cliObservedAbsent(row) && row.cli
        ? t("providers.result.noKey", { binary: row.cli.binary })
        : t("providers.result.unset", { name });
    case "variable_unusable":
      return t("providers.result.unusable", {
        name,
        reason,
        where: t(
          result.from === "login_shell"
            ? "providers.result.unusable.loginShell"
            : "providers.result.unusable.tervin",
        ),
      });
    case "could_not_check":
      return result.kind === "cli"
        ? t("providers.result.couldNotCheckCli", {
            command: cliCommand(row),
            reason,
          })
        : t("providers.result.couldNotCheckVariable", { name, reason });
  }
}

export function subFor(row: api.ProviderRow, result: api.TestResult | null): string {
  return replied(result) ? resultSentence(row, result) : statusSentence(row);
}

/**
 * The Local row: what answered, what refused and what could not be read, in that order,
 * from the cached discovery's `presence` and `observation` (spec 007's three answers).
 *
 * An answering endpoint is named by the product its reply proved, otherwise by its address;
 * the configured label ("LM Studio" on port 1234) is what Tervin looked for and is used
 * only for a row that refused, where it claims nothing about what answered.
 */
export function localSubFor(row: api.ProviderRow, discoveredAt: string | null): string {
  if (discoveredAt === null) return t("providers.local.notRun");
  if (row.endpoints.length === 0) return t("providers.local.none");
  const where = (e: api.EndpointRow) => e.address ?? e.name;
  const parts: string[] = [];
  for (const e of row.endpoints.filter((e) => e.presence.kind === "observed")) {
    const models = e.observation?.models ?? 0;
    const product = e.observation?.product;
    parts.push(
      product
        ? t("providers.local.answeredNamed", {
            product,
            address: where(e),
            models,
          })
        : t("providers.local.answered", { address: where(e), models }),
    );
  }
  const refused = row.endpoints.filter((e) => e.presence.kind === "absent");
  if (refused.length > 0) {
    parts.push(
      t("providers.local.refused", {
        names: refused.map((e) => e.name).join(", "),
      }),
    );
  }
  for (const e of row.endpoints) {
    if (e.presence.kind === "unproven") {
      parts.push(
        t("providers.local.undecided", {
          address: where(e),
          reason: e.presence.reason,
        }),
      );
    }
  }
  for (const e of row.endpoints) {
    const variable = e.observation?.unset_key_variable;
    if (variable) parts.push(t("providers.local.unsetKey", { variable, address: where(e) }));
  }
  return parts.join(" ");
}

/**
 * When the discovery the Local row is drawn from was taken, as "Checked HH:MM."; empty before
 * one. The host's time for the cached discovery, so a row asked again with nothing newer keeps
 * the time of what it shows rather than taking the time it was redrawn.
 */
export function localCheckedFor(discoveredAt: string | null): string {
  return discoveredAt === null ? "" : t("providers.local.checked", { time: formatClock(discoveredAt) });
}

/**
 * Connected when every probed address answered, Partial when some did. When none did,
 * Nothing answering only if every one refused: an address that could not be read is not
 * an absence, so a row holding one is Not reached instead.
 */
export function localPillFor(row: api.ProviderRow, discoveredAt: string | null): ProviderPill {
  if (discoveredAt === null || row.endpoints.length === 0) return pill("Not tested");
  const answered = row.endpoints.filter((e) => e.presence.kind === "observed").length;
  if (answered === row.endpoints.length) return pill("Connected");
  if (answered > 0) return pill("Partial");
  return row.endpoints.some((e) => e.presence.kind === "unproven")
    ? pill("Not reached")
    : pill("Nothing answering");
}

/** Which runtimes a row serves, or that none in this build does (Meta before spec 003). */
export function runtimesLine(row: api.ProviderRow): string {
  return row.runtimes.length > 0
    ? t("providers.runtimes", { ids: row.runtimes.join(", ") })
    : t("providers.runtimes.none", { name: row.name });
}

/** The agents placed under no row, said once beneath them; `null` when there are none. */
export function ownConfigurationLine(names: string[]): string | null {
  return names.length > 0 ? t("providers.ownConfiguration", { names: names.join(", ") }) : null;
}

/** The action a plan's button sends. The host checks it against the row before anything runs. */
export function actionOf(plan: api.TestPlan): api.TestAction {
  return plan.kind === "request" ? "request" : "cli_status";
}

/** A button says what it will send, to which host, carrying which variable, before the press. */
/** Why a row's buttons wait, said beside them while a press is answered. */
export function pendingReason(row: api.ProviderRow): string {
  return t("providers.button.pending", { name: row.name });
}

export function buttonLabelFor(plan: api.TestPlan, row: api.ProviderRow): string {
  if (plan.kind === "cli") return t("providers.button.cli", { command: plan.command });
  // Tervin's environment lacks it, so a press may read the login shell (plan Q5).
  const fromLoginShell = row.variable !== null && !row.variable.set;
  return t(fromLoginShell ? "providers.button.requestLoginShell" : "providers.button.request", {
    host: plan.host,
    path: plan.path,
    variable: plan.variable,
  });
}

/**
 * The panel's reads and its one act.
 *
 * `providers_status` is asked at mount and again whenever a discovery reaches this window,
 * since the host draws the Local row from the discovery it cached; composing the rows sends
 * nothing. A test is sent only from a button, and its answer is kept here, per provider, for
 * as long as this panel is mounted: nothing in Rust keeps one, so a new window starts with
 * every row Not tested.
 */
export function useProviders() {
  const discovery = useWorkspace((s) => s.agentsDiscovery);
  const [status, setStatus] = useState<api.ProvidersStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Partial<Record<api.ProviderId, api.TestResult>>>({});
  const [pending, setPending] = useState<api.ProviderId | null>(null);
  const [refusals, setRefusals] = useState<Partial<Record<api.ProviderId, string>>>({});
  useEffect(() => {
    let live = true;
    api.providersStatus().then(
      (answer) => {
        if (!live) return;
        setStatus(answer);
        setError(null);
      },
      (e) => {
        if (live) setError(describeError(e));
      },
    );
    return () => {
      live = false;
    };
  }, [discovery]);

  const test = (provider: api.ProviderId, action: api.TestAction) => {
    setPending(provider);
    setRefusals(({ [provider]: _, ...rest }) => rest);
    api
      .providerTest(provider, action)
      .then(
        (result) => setResults((was) => ({ ...was, [provider]: result })),
        (e) => setRefusals((was) => ({ ...was, [provider]: describeError(e) })),
      )
      .finally(() => setPending((was) => (was === provider ? null : was)));
  };

  return { status, error, results, pending, refusals, test };
}
