/**
 * Prompts kept for agents, with a workflow's arguments (#984).
 *
 * Choosing one puts its text in the Agents composer after whatever is there, and sends nothing: a
 * prompt written for one state of a repository usually needs a word changed for the next.
 */

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CommandDialog } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Runs } from "@/design/tervin/Literal";
import * as api from "../lib/api";
import { NEW_THREAD_DRAFT, describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { withNodes } from "../lib/withnodes";
import { ArgumentField } from "./ArgumentField";

const QUIET = "text-xs text-muted-foreground";
const AREA =
  "w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type Mode =
  | { kind: "list" }
  | { kind: "fill"; prompt: api.SavedPromptView }
  | { kind: "edit"; prompt: api.SavedPromptView | null };

export function SavedPrompts() {
  const s = useWorkspace();
  const [prompts, setPrompts] = useState<api.SavedPromptView[] | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => s.setSavedPrompts(false);

  const load = () =>
    api.savedPrompts().then(setPrompts, (e) => {
      setPrompts([]);
      setProblem(describeError(e));
    });
  useEffect(() => void load(), []);

  async function attempt(act: () => Promise<void>) {
    setProblem(null);
    try {
      await act();
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  const compose = (prompt: api.SavedPromptView, values: [string, string][]) =>
    attempt(async () => {
      const text = await api.savedPromptRender(prompt.name, values);
      const now = useWorkspace.getState();
      const draft = now.composerDrafts[now.activeThreadId ?? NEW_THREAD_DRAFT] ?? "";
      now.setHandoff(draft ? `${draft}\n\n${text}` : text);
      now.setSurface("agents");
      close();
    });

  const choose = (prompt: api.SavedPromptView) => {
    setProblem(null);
    if (prompt.parameters.length > 0) setMode({ kind: "fill", prompt });
    else void compose(prompt, []);
  };
  const back = () => {
    setProblem(null);
    setMode({ kind: "list" });
  };

  return (
    <CommandDialog label={t("prompts.label")} onClose={close} className="w-[700px]">
      <div className="flex h-10 flex-none items-center gap-2.5 border-b px-4">
        <span className="text-xs font-medium text-muted-foreground">
          {mode.kind === "fill" ? mode.prompt.name : t("prompts.label")}
        </span>
      </div>
      {problem && <p role="alert" className="m-0 px-3 pt-2 text-xs text-foreground select-text">{problem}</p>}
      {mode.kind === "fill" ? (
        <Fill prompt={mode.prompt} onBack={back} onSubmit={(values) => void compose(mode.prompt, values)} />
      ) : mode.kind === "edit" ? (
        <Edit
          prompt={mode.prompt}
          onBack={back}
          onSave={(prompt) =>
            void attempt(async () => {
              await api.savedPromptSave(prompt, mode.prompt?.name ?? null);
              await load();
              setMode({ kind: "list" });
            })
          }
        />
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-auto p-1.5">
            {prompts?.length === 0 && !problem ? (
              <div data-slot="empty" className="max-w-[62ch] p-4 text-sm text-muted-foreground">{withNodes(t("savedPrompts.nothingYetKeepOne"), {
                "{control}": <strong>{t("savedPrompts.keepAPrompt")}</strong>,
                "{example}": <code className="font-mono">{"Review {{area}}"}</code>,
              })}
              </div>
            ) : (
              prompts?.map((prompt) => (
                <div key={prompt.name} className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1 hover:bg-accent">
                  <button
                    type="button"
                    data-testid="saved-prompt"
                    onClick={() => choose(prompt)}
                    className="flex min-w-0 flex-1 flex-col rounded-sm text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span>{prompt.name}</span>
                    <span className={`${QUIET} max-w-full overflow-hidden text-ellipsis whitespace-nowrap`}>
                      {prompt.description ?? <Runs text={prompt.text.split("\n")[0]!} />}
                    </span>
                  </button>
                  {prompt.parameters.length > 0 && (
                    <Badge variant="outline">{t("prompts.toFill", { n: prompt.parameters.length })}</Badge>
                  )}
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={t("prompts.edit.named", { name: prompt.name })}
                    onClick={() => {
                      setProblem(null);
                      setMode({ kind: "edit", prompt });
                    }}
                  >
                    {t("prompts.edit")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={t("prompts.forget.named", { name: prompt.name })}
                    onClick={() =>
                      void attempt(async () => {
                        await api.savedPromptDelete(prompt.name);
                        await load();
                      })
                    }
                  >
                    {t("prompts.forget")}
                  </Button>
                </div>
              ))
            )}
          </div>
          <Foot note={t("prompts.note")}>
            <Button variant="outline" size="sm" onClick={() => setMode({ kind: "edit", prompt: null })}>{t("savedPrompts.keepAPrompt")}</Button>
            <Button variant="outline" size="sm" onClick={close}>{t("prompts.close")}</Button>
          </Foot>
        </>
      )}
    </CommandDialog>
  );
}

function Foot({ note, children }: { note?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-none items-center gap-2 border-t px-3 py-2">
      <span className={`min-w-0 flex-1 ${QUIET}`}>{note}</span>
      {children}
    </div>
  );
}

function Fill({
  prompt,
  onBack,
  onSubmit,
}: {
  prompt: api.SavedPromptView;
  onBack: () => void;
  onSubmit: (values: [string, string][]) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(prompt.parameters.map((p) => [p.name, p.default ?? ""])),
  );
  const first = useRef<HTMLInputElement | null>(null);
  useEffect(() => first.current?.focus(), []);
  const submit = () => onSubmit(prompt.parameters.map((p) => [p.name, values[p.name] ?? ""]));
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        {prompt.parameters.map((p, i) => (
          <ArgumentField
            key={p.name}
            parameter={p}
            value={values[p.name] ?? ""}
            onChange={(value) => setValues((v) => ({ ...v, [p.name]: value }))}
            source={{ kind: "prompt", name: prompt.name }}
            testId={`saved-prompt-value-${p.name}`}
            inputRef={i === 0 ? first : undefined}
            onSubmit={submit}
            onBack={onBack}
          />
        ))}
      </div>
      <Foot note={t("prompts.fill.note")}>
        <Button variant="outline" size="sm" onClick={onBack}>{t("prompts.back")}</Button>
        <Button size="sm" data-testid="saved-prompt-compose" onClick={submit}>{t("prompts.compose")}</Button>
      </Foot>
    </>
  );
}

/** The holes in `text`, for the form only: which ones count is the host's answer at the save. */
const holesIn = (text: string) => [
  ...new Set([...text.matchAll(/\{\{\s*([\p{L}\p{N}_-]+)\s*(?::[^{}]*)?\}\}/gu)].map((m) => m[1]!)),
];

/** What was typed for `hole`. Its own: a hole may be called `constructor`. */
const typedFor = (fields: Record<string, string>, hole: string) =>
  Object.hasOwn(fields, hole) ? fields[hole]! : "";

function Edit({
  prompt,
  onBack,
  onSave,
}: {
  prompt: api.SavedPromptView | null;
  onBack: () => void;
  onSave: (prompt: api.SavedPrompt) => void;
}) {
  const [name, setName] = useState(prompt?.name ?? "");
  const [text, setText] = useState(prompt?.text ?? "");
  const [description, setDescription] = useState(prompt?.description ?? "");
  const [lists, setLists] = useState<Record<string, string>>(() =>
    Object.fromEntries((prompt?.arguments ?? []).map((a) => [a.name, (a.choices ?? []).join("\n")])),
  );
  const [commands, setCommands] = useState<Record<string, string>>(() =>
    Object.fromEntries((prompt?.arguments ?? []).map((a) => [a.name, a.choices_command ?? ""])),
  );
  const holes = holesIn(text);

  function save() {
    onSave({
      name,
      text,
      ...(description.trim() ? { description: description.trim() } : {}),
      arguments: holes.flatMap((hole) => {
        // Its description and its default are the file's, and stay.
        const { choices: _c, choices_command: _r, ...kept } =
          prompt?.arguments?.find((a) => a.name === hole) ?? { name: hole };
        const choices = typedFor(lists, hole).split("\n").map((c) => c.trim()).filter(Boolean);
        const command = typedFor(commands, hole).trim();
        const argument: api.PromptArgument = {
          ...kept,
          ...(choices.length > 0 ? { choices } : {}),
          ...(command ? { choices_command: command } : {}),
        };
        return Object.keys(argument).length > 1 ? [argument] : [];
      }),
    });
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        <label className={`flex flex-col gap-1 ${QUIET}`}>
          {t("prompts.name")}
          <Input autoFocus data-testid="saved-prompt-name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className={`flex flex-col gap-1 ${QUIET}`}>
          {t("prompts.text")}
          <textarea
            rows={6}
            data-testid="saved-prompt-text"
            className={`${AREA} text-foreground`}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label className={`flex flex-col gap-1 ${QUIET}`}>
          {t("prompts.description")}
          <Input value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {holes.map((hole) => (
          <fieldset key={hole} className="m-0 flex min-w-0 flex-col gap-1.5 rounded-md border p-2">
            <legend className="px-1 font-mono text-xs">{hole}</legend>
            <label className={`flex flex-col gap-1 ${QUIET}`}>
              {t("prompts.choices")}
              <textarea
                rows={2}
                data-testid={`saved-prompt-choices-${hole}`}
                className={`${AREA} text-foreground`}
                value={typedFor(lists, hole)}
                onChange={(e) => setLists({ ...lists, [hole]: e.target.value })}
              />
            </label>
            <label className={`flex flex-col gap-1 ${QUIET}`}>
              {t("prompts.command")}
              <Input
                className="font-mono"
                spellCheck={false}
                value={typedFor(commands, hole)}
                onChange={(e) => setCommands({ ...commands, [hole]: e.target.value })}
              />
            </label>
          </fieldset>
        ))}
      </div>
      <Foot>
        <Button variant="outline" size="sm" onClick={onBack}>{t("prompts.back")}</Button>
        <Button
          size="sm"
          data-testid="saved-prompt-save"
          disabled={!name.trim() || !text.trim()}
          title={!name.trim() || !text.trim() ? t("prompts.save.needs") : undefined}
          onClick={save}
        >
          {t("prompts.save")}
        </Button>
      </Foot>
    </>
  );
}
