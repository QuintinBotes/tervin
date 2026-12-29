/**
 * One argument of a workflow or a saved prompt: a field that takes any text, and under it the
 * values it offers.
 *
 * The values are a fixed list from the file, or the lines of a command the file names. That command
 * may have arrived with a clone, so nothing runs it but the press under the whole of it, its folder
 * and what Tervin Rules says of it. The host runs only what was shown here.
 */

import { useId, useState, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Literal, Runs } from "@/design/tervin/Literal";
import * as api from "../lib/api";
import { describeError } from "../lib/store";
import { t } from "../lib/strings";

const QUIET = "text-xs text-muted-foreground";

/** A character `sh`, `bash` or `zsh` acts on. A value goes into the line as it is, unquoted. */
const SHELL_READS = /[\s;&|<>$`"'\\*?#~(){}[\]!^=%]/;

export function ArgumentField({
  parameter: p,
  value,
  onChange,
  source,
  testId,
  inputRef,
  onSubmit,
  onBack,
}: {
  parameter: api.WorkflowParameter;
  value: string;
  onChange: (value: string) => void;
  /** Absent where the values go in quoted, and there is no command to list more of them. */
  source?: api.ArgumentSource;
  testId: string;
  inputRef?: Ref<HTMLInputElement>;
  onSubmit: () => void;
  onBack: () => void;
}) {
  const id = useId();
  const [offer, setOffer] = useState<api.ChoicesOffer | null>(null);
  const [listed, setListed] = useState<api.ArgumentChoices | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function ask<T>(asked: Promise<T>, then: (answer: T) => void) {
    setBusy(true);
    setProblem(null);
    try {
      then(await asked);
    } catch (e) {
      // What was shown may be what is out of date, so the next press reads it again.
      setOffer(null);
      setProblem(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  const choices = listed?.choices ?? p.choices ?? [];
  const needle = value.trim().toLowerCase();
  const matching = choices.filter((c) => c.toLowerCase().includes(needle));
  // Narrowed by typing. A value picked from the list, or one that is not in it, hides nothing.
  const shown = choices.includes(value) || matching.length === 0 ? choices : matching;
  // Only of a value that came from a list, or may have, and only on its way to a shell.
  const caution =
    source?.kind === "workflow" && value && (p.choices_command || choices.includes(value))
      ? value.startsWith("-")
        ? t("argument.flag")
        : SHELL_READS.test(value)
          ? t("argument.shell")
          : null
      : null;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={QUIET}>{p.name}</label>
      {p.description && <span className={QUIET}>{p.description}</span>}
      <Input
        id={id}
        ref={inputRef}
        data-testid={testId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onSubmit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onBack();
          }
        }}
        placeholder={p.default ?? ""}
        spellCheck={false}
      />
      {shown.length > 0 && (
        <div
          role="group"
          aria-label={t("argument.choices", { name: p.name })}
          className="flex max-h-40 min-w-0 flex-col overflow-auto rounded-md border p-1"
        >
          {shown.map((choice) => (
            <button
              key={choice}
              type="button"
              data-testid={`${testId}-choice`}
              aria-pressed={choice === value}
              onClick={() => onChange(choice)}
              className="min-w-0 rounded-sm px-2 py-1 text-left font-mono text-xs break-all outline-none hover:bg-accent focus-visible:bg-accent aria-pressed:bg-accent"
            >
              <Runs text={choice} />
            </button>
          ))}
        </div>
      )}
      {caution && <span className="text-xs text-foreground" data-testid={`${testId}-caution`}>{caution}</span>}
      {listed && (
        <span className={QUIET} role="status">
          {t("argument.listed", { n: listed.choices.length })}
          {listed.left_out > 0 && ` ${t("argument.leftOut", { n: listed.left_out })}`}
          {listed.truncated && ` ${t("argument.truncated")}`}
        </span>
      )}

      {source && p.choices_command && !offer && (
        <div className="flex min-w-0">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            data-testid={`${testId}-offer`}
            onClick={() => void ask(api.argumentChoicesOffer(source, p.name), setOffer)}
          >
            {t(listed ? "argument.again" : "argument.offer")}
          </Button>
        </div>
      )}
      {source && offer && (
        <div className="flex min-w-0 flex-col gap-1.5 rounded-md border p-2" data-testid={`${testId}-command`}>
          <pre className="m-0 rounded-md border bg-muted p-1.5 text-xs break-all whitespace-pre-wrap">
            <Literal text={offer.command} />
          </pre>
          <span className={QUIET}>
            {t("argument.folder")} <Literal text={offer.cwd} />
          </span>
          <span className="text-xs text-foreground">
            {offer.allowed ? t("argument.allowed") : t("argument.refused", { reason: offer.reason })}
          </span>
          <div className="flex gap-2">
            {offer.allowed && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                data-testid={`${testId}-run`}
                onClick={() =>
                  void ask(api.argumentChoicesRun(source, p.name, offer.command, offer.cwd), (answer) => {
                    setListed(answer);
                    setOffer(null);
                  })
                }
              >
                {t(busy ? "argument.running" : "argument.run")}
              </Button>
            )}
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setOffer(null)}>
              {t("argument.cancel")}
            </Button>
          </div>
        </div>
      )}
      {problem && <span role="alert" className="text-xs text-foreground select-text">{problem}</span>}
    </div>
  );
}
