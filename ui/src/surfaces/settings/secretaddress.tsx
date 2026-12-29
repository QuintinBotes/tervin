/**
 * The secrets an agent may use by a local address and is never given (#916, #1028): each with its
 * one site, the paste and what it allows, what it was last used for, Forget and Remove.
 *
 * What is pasted is read from the form once and the field emptied, so it is in no React state, and
 * the host answers only whether it holds one.
 */

import { useEffect, useState, type ReactNode } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LabelledInput, NOTE } from "./bodyparts";
import { Group } from "./controls";
import { t } from "../../lib/strings";
import { formatClock } from "../../lib/time";

/** A use changes nothing else in the window, so it is asked for while this is on screen. */
const ASK_AGAIN_MS = 5000;

const EMPTY: api.SecretAddress = { name: "", host: "", address_env: "" };

export function SecretAddressGroup() {
  const agents = useWorkspace((s) => s.agents);
  const refreshAgents = useWorkspace((s) => s.refreshAgents);
  const threads = useWorkspace((s) => Object.values(s.threads).map((th) => `${th.id} ${th.state}`).join());
  const [state, setState] = useState<api.SecretAddressState[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [draft, setDraft] = useState(EMPTY);
  const [picked, setPicked] = useState("");

  // Again when the profiles change, because a profile that changed is a value forgotten, and when a
  // Thread starts or ends, because the count of those that may use it is drawn.
  useEffect(() => {
    let live = true;
    const ask = () =>
      void api.secretAddressState().then(
        (answer) => { if (live) setState(answer); },
        (e) => { if (live) setProblem(describeError(e)); },
      );
    ask();
    const again = setInterval(ask, ASK_AGAIN_MS);
    return () => { live = false; clearInterval(again); };
  }, [agents, threads]);

  // One that starts no program has nothing to give an address to.
  const profiles = (agents?.profiles ?? []).filter((p) => !p.endpoint);
  const profile = profiles.find((p) => p.id === picked) ?? profiles[0];

  async function tell(asked: Promise<api.SecretAddressState[]>) {
    setProblem(null);
    try {
      setState(await asked);
      await refreshAgents();
      return true;
    } catch (e) {
      setProblem(describeError(e));
      // A Remove that could not be saved has forgotten the value all the same.
      await api.secretAddressState().then(setState, () => {});
      return false;
    }
  }

  if (!profile) return null;
  return (
    <Group label={t("settings.label.secretAddress")} hint={t("settings.secretAddress.hint")}>
      <div className="flex min-w-0 flex-col gap-4" data-testid="secret-address">
        {profiles.flatMap((p) =>
          (p.secret_addresses ?? []).map((route) => (
            <SecretRow
              key={`${p.id} ${route.host}`}
              profile={p}
              route={route}
              known={state !== null}
              state={state?.find((s) => s.profile === p.id && s.host === route.host)}
              tell={tell}
            />
          )),
        )}
        {/* Another profile, or this one changed under the field, empties it: a value pasted for one
            site is never sent as if it had been pasted for the next. */}
        <PasteForm
          key={JSON.stringify(profile)}
          host={draft.host}
          label={t("settings.secretAddress.value")}
          onPaste={(value) =>
            void tell(api.secretAddressSet(profile, draft, value)).then((kept) => {
              if (kept) setDraft(EMPTY);
            })
          }
        >
          <p className="m-0 text-sm font-medium">{t("settings.secretAddress.add")}</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className={`flex flex-col gap-1 ${NOTE}`}>
              {t("settings.secretAddress.profile")}
              <select
                className="h-8 rounded-lg border border-border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                value={profile.id}
                onChange={(e) => setPicked(e.target.value)}
              >
                {profiles.map((p, at) => (
                  <option key={`${p.id}-${at}`} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
            <LabelledInput
              mono
              label={t("settings.secretAddress.name")}
              placeholder="EXAMPLE_TOKEN"
              value={draft.name}
              onChange={(name) => setDraft({ ...draft, name: name.trim() })}
            />
            <LabelledInput
              mono
              label={t("settings.secretAddress.host")}
              placeholder="api.example.com"
              value={draft.host}
              onChange={(host) => setDraft({ ...draft, host: host.trim() })}
            />
            <LabelledInput
              mono
              label={t("settings.secretAddress.address")}
              placeholder="EXAMPLE_URL"
              value={draft.address_env}
              onChange={(address_env) => setDraft({ ...draft, address_env: address_env.trim() })}
            />
          </div>
        </PasteForm>
        <p className={`m-0 ${NOTE}`}>{t("settings.secretAddress.partial")}</p>
        {problem && <p role="alert" className="m-0 text-sm text-destructive select-text">{problem}</p>}
      </div>
    </Group>
  );
}

function SecretRow({
  profile,
  route,
  known,
  state,
  tell,
}: {
  profile: api.AgentProfile;
  route: api.SecretAddress;
  /** Whether the host has answered at all: until then nothing is said to be unused. */
  known: boolean;
  state: api.SecretAddressState | undefined;
  tell: (asked: Promise<api.SecretAddressState[]>) => Promise<boolean>;
}) {
  const last = state?.last;
  const title = useWorkspace((s) => (last ? s.threads[last.thread]?.title : undefined));
  const which = t("settings.secretAddress.row", { host: route.host, profile: profile.name });
  return (
    <section aria-label={which} className="flex min-w-0 flex-col gap-2 border-b pb-4" data-testid="secret-address-row">
      <p className="m-0 text-sm font-medium [overflow-wrap:anywhere]">{which}</p>
      <p className="m-0 text-sm select-text [overflow-wrap:anywhere]">
        {t("settings.secretAddress.route", { ...route, profile: profile.name })}
      </p>
      {state?.held ? (
        <p className="m-0 text-sm" data-testid="secret-address-held">
          {t("settings.secretAddress.held", { n: state.threads })}
        </p>
      ) : (
        <PasteForm
          key={JSON.stringify(profile)}
          host={route.host}
          label={t("settings.secretAddress.valueFor", { host: route.host })}
          onPaste={(value) => void tell(api.secretAddressSet(profile, route, value))}
        />
      )}
      <p className={`m-0 [overflow-wrap:anywhere] ${NOTE}`}>
        {last
          ? t("settings.secretAddress.last", {
              method: last.method,
              time: formatClock(last.at),
              thread: title ?? last.thread,
              outcome: last.outcome ?? t("settings.secretAddress.noOutcome"),
            })
          : known && t("settings.secretAddress.unused")}
      </p>
      <div className="flex gap-2">
        {state?.held && (
          <Button size="sm" variant="outline" onClick={() => void tell(api.secretAddressForget(profile.id, route.host))}>
            {t("settings.secretAddress.forget")}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => void tell(api.secretAddressRemove(profile.id, route.host))}>
          {t("settings.secretAddress.remove")}
        </Button>
      </div>
    </section>
  );
}

function PasteForm({
  host,
  label,
  onPaste,
  children,
}: {
  host: string;
  label: string;
  onPaste: (value: string) => void;
  children?: ReactNode;
}) {
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const value = String(new FormData(form).get("secret") ?? "");
        form.reset();
        if (value.trim()) onPaste(value);
      }}
    >
      {children}
      {/* What the paste approves, beside the field and in the words of the route it sends. */}
      {host && <p className={`m-0 ${NOTE}`}>{t("settings.secretAddress.allows", { host })}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <label className={`flex flex-col gap-1 ${NOTE}`}>
          {label}
          {/* Another site typed after the paste empties it: the value was pasted for the first. */}
          <Input key={host} type="password" name="secret" autoComplete="off" spellCheck={false} />
        </label>
        <Button type="submit" size="sm" variant="outline">{t("settings.secretAddress.hold")}</Button>
      </div>
    </form>
  );
}
