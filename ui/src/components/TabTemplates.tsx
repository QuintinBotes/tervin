/**
 * A tab template: its questions, then everything it would open and start, then the press (#982).
 *
 * Nothing opens, starts or is written before Open. The answers go to the host, which puts them into
 * the commands as values, and what is drawn is what it answered.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { open as chooseFolder } from "@tauri-apps/plugin-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Literal } from "@/design/tervin/Literal";
import * as api from "../lib/api";
import type { LaunchConfiguration } from "../lib/layouts";
import type { SavedPane } from "../lib/session";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { withNodes } from "../lib/withnodes";
import {
  answered,
  asksFirst,
  asksNewBranch,
  byWindow,
  commandsOf,
  fillTemplate,
  kindOf,
  placesIn,
  QUESTION_KINDS,
  questionsOf,
  starts,
  type Question,
  type QuestionKind,
  type TemplateDraft,
  type TemplateFields,
} from "../lib/templates";
import { ArgumentField } from "./ArgumentField";
import { openAnswered } from "./templatestart";

const QUIET = "text-xs text-muted-foreground";

/** What a question can offer from this machine: its branches, or the hosts its ssh config names. */
function useOffers(questions: Question[]): Partial<Record<QuestionKind, string[]>> {
  const [offers, setOffers] = useState<Partial<Record<QuestionKind, string[]>>>({});
  const wants = (kind: QuestionKind) => questions.some((q) => q.kind === kind);
  const [branch, host] = [wants("branch"), wants("host")];
  useEffect(() => {
    let live = true;
    const offer = (kind: QuestionKind, from: Promise<string[]>) =>
      // The field takes any answer, so a list that could not be read costs the list and says so.
      from.then(
        (choices) => live && setOffers((was) => ({ ...was, [kind]: choices })),
        (e: unknown) => live && useWorkspace.getState().pushNotice(describeError(e)),
      );
    if (branch) void offer("branch", api.gitBranches().then((all) => all.map((b) => b.name)));
    if (host) void offer("host", api.connections().then((all) => all.ssh_hosts.map((h) => h.alias)));
    return () => {
      live = false;
    };
  }, [branch, host]);
  return offers;
}

/** One field for each question. `values` is the caller's, so Back keeps what was typed. */
export function TemplateQuestions({
  fields,
  values,
  onChange,
  onSubmit,
  onBack,
}: {
  fields: TemplateFields;
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
  onSubmit: () => void;
  onBack: () => void;
}) {
  const questions = questionsOf(fields);
  const offers = useOffers(questions);
  const first = useRef<HTMLInputElement | null>(null);
  useEffect(() => first.current?.focus(), []);

  async function pick(name: string) {
    try {
      const folder = await chooseFolder({ directory: true, multiple: false });
      if (typeof folder === "string") onChange({ ...values, [name]: folder });
    } catch (e) {
      useWorkspace.getState().pushNotice(describeError(e));
    }
  }

  return (
    <>
      {questions.map((q, i) => {
        const fresh = asksNewBranch(fields, q);
        const built = fields.opensIn && ["folder", "branch", "base"].includes(q.name);
        const description =
          q.description ??
          (fresh ? t("template.newBranch") : built && q.name === "base" ? t("template.base") : null);
        return (
          <div key={q.name} className="flex min-w-0 flex-col gap-1">
            <ArgumentField
              parameter={{
                name: q.name,
                default: q.default ?? null,
                description,
                choices: fresh ? [] : (q.choices ?? offers[q.kind] ?? []),
              }}
              value={values[q.name] ?? ""}
              onChange={(value) => onChange({ ...values, [q.name]: value })}
              testId={`template-value-${q.name}`}
              inputRef={i === 0 ? first : undefined}
              onSubmit={onSubmit}
              onBack={onBack}
            />
            {q.kind === "folder" && (
              <div>
                <Button variant="outline" size="sm" onClick={() => void pick(q.name)}>
                  {t("template.pickFolder")}
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

/** The defaults a template's own file or form gave, as the fields start. */
export const startingValues = (fields: TemplateFields): Record<string, string> =>
  Object.fromEntries(questionsOf(fields).map((q) => [q.name, q.default ?? ""]));

/** The worktree a press makes, said before it is made. */
export function WorktreeNote({ place }: { place: api.WorktreePlace }) {
  return (
    <p className="m-0 text-xs" data-testid="template-worktree">
      {withNodes(t("template.worktree.whole"), {
        "{path}": <Literal text={place.path} />,
        "{branch}": <Literal text={place.branch} />,
        "{base}": place.base === null ? t("template.worktree.head") : <Literal text={place.base} />,
        "{commit}": <Literal text={place.commit.slice(0, 10)} />,
      })}
    </p>
  );
}

/** What a press starts, and when, under the list of it. */
export const startsSentence = (commands: number): string =>
  commands === 0 ? t("template.startsNothing") : t("template.starts");

export const openLabel = (commands: number): string =>
  commands === 0 ? t("template.open") : t("template.openAndStart", { n: commands });

export function TabTemplates({ template }: { template: LaunchConfiguration }) {
  const [values, setValues] = useState(() => startingValues(template));
  const [filled, setFilled] = useState<api.TemplateFilled | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => useWorkspace.setState({ tabTemplate: null });
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  /** Run `work` with the panel held, and keep its refusal where the person is looking. */
  async function hold(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  // The project the folders are read against, kept from the review on: a link or a `cd` can move
  // the window's while this is being read.
  const [project, setProject] = useState<string | null>(null);
  const review = () =>
    hold(async () => {
      const now = useWorkspace.getState().environment?.project_root ?? null;
      const next = await fillTemplate(template, commandsOf(template), values);
      setProject(now);
      setFilled(next);
    });

  // Only a link brings a layout with no question here (#1003): there is nothing to fill in, so what
  // it would open is shown at once, and there is no step to go back to. Its commands are offered in
  // their terminals and not run, as when it is opened from the palette.
  const asks = asksFirst(template);
  useEffect(() => {
    if (!asks) void review();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const place = filled?.worktree ?? null;
  const root = filled?.folder?.root ?? place?.path ?? null;
  const config = filled && answered(template, filled.commands, root, project);
  const runs = (pane: SavedPane) => asks && starts(pane);
  const commands = config?.panes.filter(runs).length ?? 0;

  const open = () =>
    hold(async () => {
      if (!filled || !config) return;
      if (!place) {
        close();
        openAnswered(config, asks, root ?? project);
        return;
      }
      // The path git answered with, which on macOS can be spelled another way than the one shown.
      const at = (await api.templateWorktreeCut(place, [])).root;
      if (!live.current) {
        useWorkspace.getState().pushNotice(t("template.worktree.leftUnopened", { path: at }));
        return;
      }
      close();
      openAnswered(answered(template, filled.commands, at, null), true, at);
    });

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && close()}>
      <DialogContent
        aria-modal="true"
        data-testid="tab-template"
        className="max-h-[85vh] w-[640px] max-w-[92vw] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 p-0 sm:max-w-[92vw]"
      >
        <DialogHeader className="border-b px-4 py-3 pr-10">
          <DialogTitle className="text-[15px] font-semibold">
            <Literal mono={false} text={template.name} />
          </DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 py-3">
          {!config && (
            <TemplateQuestions
              fields={template}
              values={values}
              onChange={setValues}
              onSubmit={() => void review()}
              onBack={close}
            />
          )}
          {place && <WorktreeNote place={place} />}
          {config &&
            byWindow(config).map((held, w) => (
              <div key={w} className="flex min-w-0 flex-col gap-2">
                {w > 0 && <span className={QUIET}>{t("template.window", { n: w + 1 })}</span>}
                {held.panes.map((pane) => (
                  <div key={pane.id} data-testid="template-pane" className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs">
                      <Literal mono={false} text={pane.name ?? pane.title} />
                      <span className="text-muted-foreground">
                        {" "}
                        {t("template.in")} <Literal text={pane.cwd} />
                      </span>
                    </span>
                    {pane.program && (
                      <span className={QUIET}>
                        {t("template.runs")} <Literal text={[pane.program, ...(pane.args ?? [])].join(" ")} />
                      </span>
                    )}
                    {pane.command && (
                      <pre className="m-0 rounded-md border bg-muted p-1.5 text-xs break-all whitespace-pre-wrap">
                        <Literal text={pane.command} testId="template-command" />
                      </pre>
                    )}
                    {pane.command && !runs(pane) && (
                      <span className={QUIET} data-testid="template-offered">
                        {t("template.offered")}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ))}
          {problem && (
            <p role="alert" data-testid="template-problem" className="m-0 text-xs select-text">
              <Literal mono={false} text={problem} />
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/50 px-4 py-3">
          {config && <span className={`${QUIET} min-w-0 flex-1`}>{startsSentence(commands)}</span>}
          <Button
            variant="outline"
            onClick={() => {
              setProblem(null);
              if (filled && asks) setFilled(null);
              else close();
            }}
          >
            {t(filled && asks ? "template.back" : "template.cancel")}
          </Button>
          {/* Keyed: a press that began on Review must not end on Open. With nothing to fill in, Review
              is only there to try again after a refusal. */}
          {(filled || asks || problem) && (
            <Button
              key={filled ? "open" : "review"}
              data-testid="template-go"
              onClick={() => void (filled ? open() : review())}
            >
              {filled ? openLabel(commands) : t("template.review")}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The part of the save form that makes an arrangement a template, or gives it every window.
 *
 * The places for an answer are found by the host, by the scanner that will fill them, and again when
 * it is saved. `children` is what the form says of a command when the arrangement asks nothing.
 */
export function TemplateEditor({
  commands,
  value,
  onChange,
  onEveryWindow,
  children,
}: {
  commands: Record<string, string>;
  value: TemplateDraft;
  onChange: (value: TemplateDraft) => void;
  onEveryWindow: (on: boolean) => void;
  children: ReactNode;
}) {
  const [names, setNames] = useState<string[]>([]);
  const [windows, setWindows] = useState(1);
  const lines = JSON.stringify(Object.values(commands));
  useEffect(() => {
    let live = true;
    // Save asks again and says why where it cannot: this list is only what is drawn meanwhile.
    placesIn(JSON.parse(lines) as string[], value.opensIn).then((found) => live && setNames(found), () => {});
    return () => {
      live = false;
    };
  }, [lines, value.opensIn]);
  useEffect(() => {
    api.workspaceWindows().then((labels) => setWindows(labels.length), () => {});
  }, []);

  const asks = value.opensIn !== undefined || names.some((name) => kindOf(value, name) !== "none");
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Choice
        label={t("template.opensIn")}
        value={value.opensIn ?? "saved"}
        options={(["saved", "folder", "worktree"] as const).map((id) => [id, t(`template.opensIn.${id}`)])}
        onChange={(next) =>
          onChange({ ...value, opensIn: next === "saved" ? undefined : (next as "folder" | "worktree") })
        }
      />
      {names.map((name) => (
        <Choice
          key={name}
          label={`{{${name}}}`}
          value={kindOf(value, name)}
          options={[
            ...QUESTION_KINDS.map((kind): [string, string] => [kind, t(`template.kind.${kind}`)]),
            ["none", t("template.kind.none")],
          ]}
          onChange={(kind) =>
            onChange({ ...value, kinds: { ...value.kinds, [name]: kind as QuestionKind | "none" } })
          }
        />
      ))}
      {windows > 1 && (
        <label className="flex min-w-0 items-center gap-2 text-xs">
          <Switch checked={value.everyWindow} onCheckedChange={onEveryWindow} aria-label={t("template.everyWindow")} />
          {t("template.everyWindow")}
        </label>
      )}
      <span className={QUIET}>{t("template.editorHint", { example: "{{name}}" })}</span>
      {!asks && children}
    </div>
  );
}

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}): ReactNode {
  return (
    <div className="flex min-w-0 items-center gap-2 text-xs">
      <span className="w-32 min-w-0 truncate text-muted-foreground">{label}</span>
      <Select
        value={value}
        items={Object.fromEntries(options)}
        onValueChange={(next) => next !== null && next !== value && onChange(next)}
      >
        <SelectTrigger size="sm" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([id, text]) => (
            <SelectItem key={id} value={id}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
