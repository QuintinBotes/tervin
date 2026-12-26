/**
 * A secret an agent may use by a local address and is never given (#916): the one route, the paste
 * and what it allows, and Forget.
 *
 * What is pasted is read from the form once and the field emptied, so it is in no React state, and
 * the host answers only whether it holds one.
 */

import { useEffect, useState, type FormEvent } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LabelledInput, NOTE } from "./bodyparts";
import { Group } from "./controls";
import { t } from "../../lib/strings";

const EMPTY: api.SecretAddress = { name: "", host: "", address_env: "" };

export function SecretAddressGroup() {
  const agents = useWorkspace((s) => s.agents);
  const refreshAgents = useWorkspace((s) => s.refreshAgents);
  const threads = useWorkspace((s) => Object.values(s.threads).map((th) => `${th.id} ${th.state}`).join());
  const [state, setState] = useState<api.SecretAddressState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [draft, setDraft] = useState(EMPTY);
  const [picked, setPicked] = useState("");

  // Again when the profiles change, because a profile that changed is a value forgotten, and when a
  // Thread starts or ends, because the count of those that may use it is drawn.
  useEffect(() => {
    let live = true;
    api.secretAddressState().then(
      (answer) => { if (live) setState(answer); },
      (e) => { if (live) setProblem(describeError(e)); },
    );
    return () => { live = false; };
  }, [agents, threads]);

  // One that starts no program has nothing to give an address to.
  const profiles = (agents?.profiles ?? []).filter((p) => !p.endpoint);
  const routed = profiles.find((p) => p.secret_address);
  const profile = routed ?? profiles.find((p) => p.id === picked) ?? profiles[0];
  const route = routed?.secret_address ?? draft;
  const held = routed !== undefined && state?.held_for === routed.id;

  async function tell(asked: Promise<api.SecretAddressState>) {
    setProblem(null);
    try {
      setState(await asked);
      await refreshAgents();
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  function paste(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = String(new FormData(form).get("secret") ?? "");
    form.reset();
    if (value.trim() && profile) void tell(api.secretAddressSet(profile.id, route, value));
  }

  if (!profile) return null;
  return (
    <Group label={t("settings.label.secretAddress")} hint={t("settings.secretAddress.hint")}>
      <div className="flex min-w-0 flex-col gap-3" data-testid="secret-address">
        {routed && (
          <p className="m-0 text-sm select-text">
            {t("settings.secretAddress.route", { ...route, profile: routed.name })}
          </p>
        )}
        {held ? (
          <p className="m-0 text-sm" data-testid="secret-address-held">
            {t("settings.secretAddress.held", { n: state?.threads ?? 0 })}
          </p>
        ) : (
          // Another profile, or this one changed under the field, empties it: a value pasted for one
          // site is never sent as if it had been pasted for the next.
          <form key={JSON.stringify(profile)} className="flex flex-col gap-3" onSubmit={paste}>
            {!routed && (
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
            )}
            {/* What the paste approves, beside the field and in the words of the route it sends. */}
            {route.host && <p className={`m-0 ${NOTE}`}>{t("settings.secretAddress.allows", { host: route.host })}</p>}
            <div className="flex flex-wrap items-end gap-2">
              <label className={`flex flex-col gap-1 ${NOTE}`}>
                {t("settings.secretAddress.value")}
                <Input type="password" name="secret" autoComplete="off" spellCheck={false} />
              </label>
              <Button type="submit" size="sm" variant="outline">{t("settings.secretAddress.hold")}</Button>
            </div>
          </form>
        )}
        {routed && (
          <div className="flex gap-2">
            {held && (
              <Button size="sm" variant="outline" onClick={() => void tell(api.secretAddressForget())}>
                {t("settings.secretAddress.forget")}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => void tell(api.secretAddressRemove(routed.id))}>
              {t("settings.secretAddress.remove")}
            </Button>
          </div>
        )}
        <p className={`m-0 ${NOTE}`}>{t("settings.secretAddress.partial")}</p>
        {problem && <p role="alert" className="m-0 text-sm text-destructive select-text">{problem}</p>}
      </div>
    </Group>
  );
}
