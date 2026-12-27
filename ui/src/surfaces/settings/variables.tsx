/**
 * Sets of variables a terminal tab can be opened with (#984).
 *
 * A secret is read from the form once, on its way to the Keychain, so it is in no React state; the
 * host answers with names. That every program in the tab can read it is said above the list.
 */

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { openWithVariables } from "../../lib/variablesets";
import { ITEM, LIST, LabelledInput, NOTE, TEXTAREA } from "./bodyparts";
import { Group } from "./controls";

interface Draft {
  /** The set as it was read, which the host compares: another window may have changed it since. */
  was: api.VariableSet | null;
  name: string;
  lines: string;
  /** `held` is a name whose value is in the Keychain already, so it may be left empty. */
  secrets: { key: string; name: string; held: boolean }[];
}

const draftOf = (set: api.VariableSet): Draft => ({
  was: set,
  name: set.name,
  lines: Object.entries(set.variables ?? {}).map(([k, v]) => `${k}=${v}`).join("\n"),
  secrets: (set.secrets ?? []).map((name) => ({ key: name, name, held: true })),
});

export function VariablesSection() {
  const [sets, setSets] = useState<api.VariableSet[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = () => api.variableSets().then(setSets, (e) => setProblem(describeError(e)));
  useEffect(() => void load(), []);

  async function attempt(act: () => Promise<string | null>) {
    setProblem(null);
    try {
      const left = await act();
      await load();
      // Done, and something it should have taken out of the Keychain is still there.
      setProblem(left);
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const form = new FormData(event.currentTarget);
    const variables = new Map<string, string>();
    for (const [i, line] of draft.lines.split("\n").entries()) {
      if (!line.trim()) continue;
      const at = line.indexOf("=");
      const name = line.slice(0, at).trim();
      if (at < 1 || variables.has(name)) {
        // By its number: the line may be a password somebody pasted without its name.
        setProblem(t(at < 1 ? "settings.variables.line" : "settings.variables.twice", { n: i + 1 }));
        return;
      }
      variables.set(name, line.slice(at + 1));
    }
    const typed: Record<string, string> = {};
    for (const secret of draft.secrets) {
      const value = String(form.get(secret.key) ?? "");
      if (value) typed[secret.name.trim()] = value;
    }
    const secrets = draft.secrets.map((secret) => secret.name.trim());
    void attempt(async () => {
      const set = { id: draft.was?.id ?? "", name: draft.name, variables: Object.fromEntries(variables), secrets };
      const left = await api.variableSetSave(set, typed, draft.was);
      setDraft(null);
      return left;
    });
  }

  return (
    <Group label={t("settings.label.variables")} hint={t("settings.variables.hint")}>
      <div className="flex min-w-0 flex-col gap-3">
        <p className={`m-0 ${NOTE}`} data-testid="variables-who-reads">{t("settings.variables.whoReads")}</p>
        {sets && sets.length > 0 && (
          <div className={LIST}>
            {sets.map((set) => (
              <div key={set.id} className={ITEM} data-testid="variable-set">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm">{set.name}</span>
                  <span className={`${NOTE} font-mono break-all`}>
                    {[
                      ...Object.keys(set.variables ?? {}),
                      ...(set.secrets ?? []).map((name) => t("settings.variables.secretName", { name })),
                    ].join(", ")}
                  </span>
                </div>
                <Button size="sm" variant="ghost" aria-label={t("settings.variables.open.named", { name: set.name })} onClick={() => openWithVariables(set)}>
                  {t("settings.variables.open")}
                </Button>
                <Button size="sm" variant="ghost" aria-label={t("settings.variables.edit.named", { name: set.name })} onClick={() => { setProblem(null); setDraft(draftOf(set)); }}>
                  {t("settings.variables.edit")}
                </Button>
                <Button size="sm" variant="ghost" aria-label={t("settings.variables.delete.named", { name: set.name })} onClick={() => void attempt(async () => { const left = await api.variableSetDelete(set.id); if (draft?.was?.id === set.id) setDraft(null); return left; })}>
                  {t("settings.variables.delete")}
                </Button>
              </div>
            ))}
          </div>
        )}
        {!draft && (
          <div className="flex">
            <Button size="sm" variant="outline" onClick={() => { setProblem(null); setDraft({ was: null, name: "", lines: "", secrets: [] }); }}>
              {t("settings.variables.new")}
            </Button>
          </div>
        )}
        {draft && (
          // Another set is another form, so a value typed for one is never saved with the next.
          <form key={draft.was?.id} className="flex max-w-[68ch] min-w-0 flex-col gap-3" onSubmit={save}>
            <LabelledInput label={t("settings.variables.name")} testId="variable-set-name" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
            <label className={`flex min-w-0 flex-col gap-1 ${NOTE}`}>
              {t("settings.variables.plain")}
              <textarea rows={4} data-testid="variable-set-lines" spellCheck={false} className={`${TEXTAREA} text-foreground`} value={draft.lines} onChange={(e) => setDraft({ ...draft, lines: e.target.value })} />
            </label>
            {draft.secrets.map((secret, i) => (
              <div key={secret.key} className="flex flex-wrap items-end gap-2">
                {secret.held ? (
                  <span className="font-mono text-sm">{secret.name}</span>
                ) : (
                  <LabelledInput
                    mono
                    label={t("settings.variables.secret")}
                    placeholder="DEPLOY_TOKEN"
                    value={secret.name}
                    onChange={(name) => setDraft({ ...draft, secrets: draft.secrets.map((s, at) => (at === i ? { ...s, name } : s)) })}
                  />
                )}
                <label className={`flex flex-col gap-1 ${NOTE}`}>
                  {t(secret.held ? "settings.variables.replace" : "settings.variables.value")}
                  <Input type="password" name={secret.key} data-testid="variable-set-secret" autoComplete="off" spellCheck={false} />
                </label>
                <Button type="button" size="sm" variant="ghost" onClick={() => setDraft({ ...draft, secrets: draft.secrets.filter((_, at) => at !== i) })}>
                  {t("settings.variables.takeOut")}
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setDraft({ ...draft, secrets: [...draft.secrets, { key: crypto.randomUUID(), name: "", held: false }] })}>
                {t("settings.variables.addSecret")}
              </Button>
              <Button type="submit" size="sm">{t("settings.variables.save")}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>{t("settings.variables.cancel")}</Button>
            </div>
          </form>
        )}
        {problem && <p role="alert" className="m-0 text-sm text-destructive select-text">{problem}</p>}
      </div>
    </Group>
  );
}
