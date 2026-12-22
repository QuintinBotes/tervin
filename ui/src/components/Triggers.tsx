/**
 * Triggers: the list, the one being edited, and the box that tries a pattern out.
 *
 * ## The sample box asks the engine, and never a JavaScript `RegExp`
 *
 * The whole question this surface answers is "what will this pattern do to my output",
 * and the only thing that can answer it is the thing that will run. Rust's `regex` has
 * no backreferences and no lookaround, and JavaScript has no inline `(?i)` — so a
 * preview built here would reject patterns that work, accept patterns that do not, and
 * be confidently wrong about both. Every check below is `triggers_test`, which compiles
 * the pattern with the real engine and feeds the sample to the same `TriggerScanner` a
 * pane's output goes through. The line numbers and spans it returns are the ones a real
 * match would carry.
 *
 * ## The list is a draft; what is in force is what the host says is in force
 *
 * Editing a row changes nothing about the output arriving in a pane until Save. Those
 * are drawn as two different numbers on purpose: a panel that showed the row you just
 * typed as though it were already matching would be claiming a capability that arrives
 * one round trip later.
 *
 * ## A pattern that will not compile refuses the save here
 *
 * `triggers_save` accepts one and reports it by name — correctly, because it is handed a
 * set and the honest thing to do with a set is store it and say which of it is running.
 * This panel is stricter for a reason it has and the command does not: the text is on
 * screen and unsaved, so nothing is lost by waiting, and a trigger that is switched on
 * and matching nothing is precisely the state this surface exists to make impossible.
 * The Save control is not disabled for it — it is pressed, and it answers with the
 * engine's own sentence about the pattern.
 *
 * ## Four of the five actions are controls, and the fifth is a fact
 *
 * `notify`, `capture`, `run` and `start_thread` are performed, so they are offered.
 * `highlight` is performed nowhere in this build — the mark a match leaves is the hairline
 * `BlocksPanel` draws over the note `capture` writes — so a checkbox for it would be a
 * control that changes nothing, and it is stated instead. A trigger that already carries
 * one, which a committed `.tervin/triggers.toml` can, keeps it and is drawn with what it
 * actually amounts to.
 *
 * `notify` was in that second group until the rail stopped saying one line per match
 * whatever the trigger asked for. It is a control now because it decides something.
 *
 * ## The project's own triggers are listed and not editable
 *
 * They belong to a file in a repository and Tervin does not write `.tervin/`. They match
 * exactly as the user's own do, because matching runs nothing; what waits for that
 * directory's answer is the two actions that leave the pane, and each row says so.
 *
 * ## This is the editor; the Tasks surface is where a trigger is watched
 *
 * Two screens draw the same stored set, which is how one of them ends up stale. The
 * division is the one spec 21.8 draws between the connections overlay and the Hosts tab,
 * in the same words: **Settings → Triggers is the editor; the Tasks surface is where a
 * trigger is watched.** You add, edit, test and remove one here; you see what has
 * matched, and what is waiting for a decision, there. Neither renders a sentence about a
 * trigger of its own — {@link describeTriggerActions} is in `lib/triggers.ts` and both
 * call it, so a row here and a row there cannot describe one trigger two ways.
 */

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import * as api from "../lib/api";
import { describeError, errorCode, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import {
  describeTriggerActions,
  layOver,
  projectHold,
  TRIGGER_ACTION_LABEL,
} from "../lib/triggers";

/**
 * How long the pattern field sits unchanged before the pattern goes to the engine.
 *
 * Without it every keystroke is a round trip, and half of a regular expression being
 * typed is invalid — so the field would spend most of its life showing a compile error
 * for a pattern nobody had finished. 120 ms is the rung the other as-you-type surfaces
 * here already use (`CommandHistory` 90, `PromptHistory` 140): long enough to sit out a
 * word, short enough that stopping reads as an answer rather than a delay.
 */
const PATTERN_CHECK_MS = 120;

/** How often the project's triggers and what stands for them are read again: as often as the
 * host looks for an answer given elsewhere, so a row is not behind it for longer than that. */
const PROJECT_REREAD_MS = 2000;

/** What a trigger is called when it is added and before it is named. */
const NEW_TRIGGER_NAME = "New trigger";

/**
 * The order actions are stored in, whichever order the boxes were ticked in.
 *
 * Two triggers asking for the same things store the same list, which is what keeps the
 * unsaved-changes line honest: without it, ticking a box and unticking it again would
 * leave a reordered list that reads as an edit nobody made.
 */
const ACTION_ORDER: api.TriggerAction["action"][] = [
  "highlight",
  "notify",
  "capture",
  "run",
  "start_thread",
];

/**
 * What the one action this editor does not offer actually amounts to today.
 *
 * Stated rather than drawn as a switch. "Do not claim a capability it does not have" cuts
 * both ways here: a tick box beside `highlight` would say Tervin marks a line in a pane,
 * and nothing does.
 */
const NOT_OFFERED: Record<"highlight", string> = {
  highlight:
    t("triggers.notOffered.highlight"),
};

export function Triggers() {
  const s = useWorkspace();
  /** The host's last answer: what is in force, the project's set, and the caps. */
  const [set, setSet] = useState<api.TriggerSet | null>(null);
  /** The user's own set, as edited here. Nothing in it is running until Save. */
  const [draft, setDraft] = useState<api.Trigger[]>([]);
  /** The same list as the host last stored it, which is what "unsaved" is measured against. */
  const [stored, setStored] = useState<api.Trigger[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  /** What the last Add or Save did, or refused to do, in the panel's own words. */
  const [status, setStatus] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  /** A Save on its way, which a second must not race: both would carry one revision. */
  const saving = useRef(false);

  useEffect(() => {
    let live = true;
    api
      .triggersList()
      .then((next) => {
        if (!live) return;
        setSet(next);
        setDraft(next.triggers);
        setStored(next.triggers);
      })
      .catch((e) => live && setUnavailable(describeError(e)));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    // The project's half changes with nothing pressed here: its files, the answer about
    // them given in another window, and the host loading the approved ones (#444). The
    // user's own half and its revision stay, because the draft is edited over them.
    const again = setInterval(() => {
      api
        .triggersList()
        .then(({ project, project_consent, problems, in_force }) =>
          setSet((was) => was && { ...was, project, project_consent, problems, in_force }),
        )
        .catch(() => {
          // What is shown stands until a read answers; the first read is the one that says why.
        });
    }, PROJECT_REREAD_MS);
    return () => clearInterval(again);
  }, []);

  if (unavailable) {
    return (
      <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground max-w-[62ch]" data-testid="trigger-unavailable">
        Your triggers could not be read: {unavailable}
      </div>
    );
  }
  if (!set) {
    return <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground max-w-[62ch]">Reading your triggers…</div>;
  }

  // Bound once the answer is in hand, so the handlers below read the caps rather than
  // asserting that the state they were declared under is still there.
  const caps = set;
  const editing = draft.find((t) => t.id === editingId) ?? null;
  // Compared as text because the comparison is over a value that came from JSON and goes
  // back as JSON; a field-by-field check here would be a third description of the same
  // shape, drifting behind the other two.
  const unsaved = JSON.stringify(draft) !== JSON.stringify(stored);
  const enabled = draft.filter((t) => t.enabled).length;

  /**
   * True only on evidence: at least one pane is open and every one of them has said it
   * is not recording command boundaries. No panes at all says nothing — the next one
   * opened may report — and claiming otherwise would be the guess this rule exists to
   * refuse.
   */
  const panes = Object.values(s.panes);
  const noBlocksAnywhere = panes.length > 0 && panes.every((p) => p.noBlocksReason);

  function replace(id: string, change: Partial<api.Trigger>) {
    setDraft((rows) => rows.map((r) => (r.id === id ? { ...r, ...change } : r)));
  }

  function add() {
    if (draft.length >= caps.max_stored) {
      setStatus(
        `Tervin stores up to ${caps.max_stored} triggers and this list already has ` +
          `${draft.length}. Nothing was added.`,
      );
      return;
    }
    const trigger: api.Trigger = {
      id: crypto.randomUUID(),
      name: NEW_TRIGGER_NAME,
      pattern: "",
      enabled: true,
      // Saying so, and nothing else. The smallest action there is, and the one a person
      // writing their first trigger is expecting — a new trigger that matched in total
      // silence would be indistinguishable from a pattern that does not work.
      actions: [{ action: "notify" }],
      source: "global",
    };
    setDraft((rows) => [...rows, trigger]);
    setEditingId(trigger.id);
    setStatus(null);
  }

  function remove(id: string) {
    setDraft((rows) => rows.filter((r) => r.id !== id));
    if (editingId === id) setEditingId(null);
  }

  async function save() {
    if (saving.current) {
      setStatus("The last Save is still being stored. Press Save again once it is.");
      return;
    }
    saving.current = true;
    try {
      await saveOnce();
    } finally {
      saving.current = false;
    }
  }

  async function saveOnce() {
    setStatus(null);
    // The engine's answer for every trigger that is switched on, one round trip each.
    // A switched-off trigger is not compiled by `CompiledTriggers::compile` and is not a
    // problem there either, so its pattern is not asked about here — half a pattern
    // parked with the switch off is a legitimate thing to keep.
    for (const trigger of draft) {
      if (!trigger.enabled) continue;
      // A box ticked and the field beside it left empty. Refused here for the reason a
      // pattern that will not compile is refused here: the text is on screen and unsaved,
      // so nothing is lost by waiting. `CompiledTriggers::compile` refuses the same two
      // faults on the other side, which is what covers a committed `.tervin/triggers.toml`
      // — this is so the person who ticked the box finds out before they leave the field.
      const blank = halfWritten(trigger);
      if (blank) {
        setEditingId(trigger.id);
        setStatus(`Nothing was saved. ${blank}`);
        return;
      }
      let problem: string | null;
      try {
        problem = (await api.triggersTest(trigger.pattern, "")).problem;
      } catch (e) {
        setStatus(`Nothing was saved. ${describeError(e)}`);
        return;
      }
      if (problem) {
        // Opened, because the refusal is about text that has to be edited to clear it.
        setEditingId(trigger.id);
        setStatus(`Nothing was saved. ${aboutTrigger(problem, trigger.name)}`);
        return;
      }
    }

    try {
      const submitted = draft;
      const next = await api.triggersSave(submitted, caps.revision);
      setSet(next);
      setStored(next.triggers);
      // Edits made while it was on its way stay, over what was stored.
      setDraft((current) => layOver(submitted, current, next.triggers));
      setStatus(
        `Saved. ${next.in_force} trigger${next.in_force === 1 ? "" : "s"} matching output now.`,
      );
    } catch (e) {
      if (errorCode(e) === "triggers_changed") {
        // Laid over what the other window stored and left unsaved, so the person sees the
        // two together before saving.
        try {
          const theirs = await api.triggersList();
          setSet(theirs);
          setStored(theirs.triggers);
          setDraft((current) => layOver(stored, current, theirs.triggers));
          setStatus(
            `${describeError(e)} The list now shows theirs with your changes over it; check it, then Save.`,
          );
        } catch (reread) {
          setStatus(`${describeError(e)} ${describeError(reread)}`);
        }
        return;
      }
      // Includes the four refusals `triggers_save` names — a duplicate id, a trigger
      // with no name, a set past the stored cap, and one wearing the project's mark —
      // each of which already says that nothing was saved.
      setStatus(describeError(e));
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Field
        label={t("triggers.label.yourTriggers")}
        // The safety claim is the whole of what this row is for: a regular expression run
        // over every pane's output reads as something that acts, and it does not. Two
        // clauses went and neither was that. "With escape sequences already off" is on
        // the Pattern field itself, where somebody writing one needs it and where it
        // says what `^` and `$` then mean; "a trigger that asks for none of it matches in
        // silence" is stated over the boxes that decide it, one field down.
        hint={t("triggers.own.hint")}
      >
        {set.unreadable && (
          <div className="text-foreground text-pretty" data-testid="trigger-unreadable">
            {set.unreadable}
          </div>
        )}

        <div className="text-xs text-muted-foreground text-pretty" data-testid="trigger-in-force">
          {set.in_force} matching output now, of {set.triggers.length} stored here and{" "}
          {set.project.length} in this project. Up to {set.max_enabled} switched-on triggers
          compile at once; up to {set.max_stored} are stored.
        </div>

        {enabled > set.max_enabled && (
          <div className="text-foreground text-pretty" data-testid="trigger-over-cap">
            {enabled} of these are switched on and {set.max_enabled} compile at once. Saving
            this list leaves the rest named and matching nothing.
          </div>
        )}

        {/* `.field-list`, the same frame every other list in the Settings dialog takes:
            this section renders inside that panel, and spec 20.10.6 swept the other
            twelve. The rule owns the hairline between rows, so the last trigger no
            longer carries one under it with nothing beneath. */}
        <div className="overflow-hidden rounded-lg border divide-y">
          {draft.length === 0 ? (
            <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground max-w-[62ch]" data-testid="triggers-own-empty">
              You have no triggers. <strong>Add a trigger</strong> below writes a pattern
              and nothing else: nothing runs and nothing is sent until an action asks for
              it.
            </div>
          ) : (
            draft.map((trigger) => (
              <TriggerRow
                key={trigger.id}
                trigger={trigger}
                problem={problemFor(set, trigger.id)}
                open={trigger.id === editingId}
                noBlocksAnywhere={noBlocksAnywhere}
                onToggle={(on) => replace(trigger.id, { enabled: on })}
                onOpen={() => setEditingId(trigger.id === editingId ? null : trigger.id)}
                onRemove={() => remove(trigger.id)}
              />
            ))
          )}
        </div>

        <div className="flex min-w-0 items-center gap-1.5">
          <Button variant="outline" data-testid="trigger-add" onClick={add}>
            Add a trigger
          </Button>
          {/* Never disabled. A control that greys out has to be guessed at, and the one
              thing worth knowing here is *why* a set will not save — which is a sentence,
              not a shade. */}
          <Button variant="default" data-testid="trigger-save" onClick={() => void save()}>
            Save
          </Button>
          {unsaved && (
            <span className="text-xs text-muted-foreground" data-testid="trigger-unsaved">
              Changes here are not saved, and are matching nothing until they are.
            </span>
          )}
        </div>

        {status && (
          <div className="text-pretty" data-testid="trigger-status">
            {status}
          </div>
        )}
      </Field>

      {editing && (
        <TriggerEditor
          trigger={editing}
          noBlocksAnywhere={noBlocksAnywhere}
          onChange={(change) => replace(editing.id, change)}
        />
      )}

      <ProjectTriggers
        triggers={set.project}
        consent={set.project_consent}
        problemFor={(id) => problemFor(set, id)}
        onOpenDirectory={() => {
          // The one control that changes the answer is in that panel, and it is a panel
          // rather than a dialog for the reason its own header gives. Nothing closes:
          // Settings is a surface, so the panel is an overlay over it the way it is an
          // overlay over any other, and dismissing it leaves this section on screen.
          s.setWorkspaceDirOpen(true);
        }}
      />
    </div>
  );
}

/** One of the user's own triggers: what fires it, what it asks for, and its state. */
function TriggerRow({
  trigger,
  problem,
  open,
  noBlocksAnywhere,
  onToggle,
  onOpen,
  onRemove,
}: {
  trigger: api.Trigger;
  problem: string | null;
  open: boolean;
  noBlocksAnywhere: boolean;
  onToggle: (on: boolean) => void;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const anchor = noBlocksAnywhere ? missingBlockNote(trigger) : null;
  return (
    <div
      className="flex min-w-0 flex-col gap-0.5 p-1.5"
      data-testid={`trigger-row-${trigger.id}`}
    >
      <div className="flex min-w-0 gap-1.5 items-baseline">
        <input className="size-4 flex-none accent-primary"
          type="checkbox"
          checked={trigger.enabled}
          aria-label={`${trigger.name} is switched on`}
          data-testid={`trigger-enabled-${trigger.id}`}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <span className="overflow-hidden text-ellipsis whitespace-nowrap min-w-[9rem] max-w-[9rem]">
          {trigger.name}
        </span>
        <code className="font-mono min-w-0 overflow-hidden text-ellipsis whitespace-nowrap min-h-0 flex-1 select-text">
          {trigger.pattern}
        </code>
        <span className="text-xs text-muted-foreground min-w-0 overflow-hidden text-ellipsis whitespace-nowrap max-w-[16rem]">
          {describeTriggerActions(trigger)}
        </span>
        <Button variant="outline" size="sm" data-testid={`trigger-edit-${trigger.id}`} onClick={onOpen}>
          {open ? "Close" : "Edit"}
        </Button>
        <Button variant="outline" size="sm" data-testid={`trigger-remove-${trigger.id}`} onClick={onRemove}>
          Remove
        </Button>
      </div>

      {/* The host's own sentence about a trigger that is stored and not running. Under
          the row rather than in a list of its own, because the thing to do about it is
          on this line. */}
      {problem && (
        <div className="text-xs text-foreground" data-testid={`trigger-problem-${trigger.id}`}>
          {problem}
        </div>
      )}
      {anchor && (
        <div className="text-xs text-foreground" data-testid={`trigger-anchor-${trigger.id}`}>
          {anchor}
        </div>
      )}
    </div>
  );
}

/**
 * One trigger's fields, and the sample box that says what its pattern would match.
 *
 * The pattern and the sample are one question, so they are one call: `triggers_test`
 * compiles the pattern and scans the sample in the same pass, which is what makes the
 * message under the field and the matches under the box incapable of disagreeing.
 */
function TriggerEditor({
  trigger,
  noBlocksAnywhere,
  onChange,
}: {
  trigger: api.Trigger;
  noBlocksAnywhere: boolean;
  onChange: (change: Partial<api.Trigger>) => void;
}) {
  const [sample, setSample] = useState("");
  /** The engine's last answer, and the two things it was an answer about. */
  const [probe, setProbe] = useState<{
    pattern: string;
    sample: string;
    result: api.TriggerTest;
  } | null>(null);

  useEffect(() => {
    let live = true;
    const asked = { pattern: trigger.pattern, sample };
    const handle = setTimeout(() => {
      api
        .triggersTest(asked.pattern, asked.sample)
        .then((result) => live && setProbe({ ...asked, result }))
        .catch(
          (e) =>
            live &&
            setProbe({
              ...asked,
              result: {
                // A bridge that refused is not a pattern that did not compile, and the
                // field must not report the second when the first happened.
                problem: `Tervin could not put this pattern to the engine: ${describeError(e)}`,
                matches: [],
                suppressed: 0,
                sample_truncated: false,
              },
            }),
        );
    }, PATTERN_CHECK_MS);
    return () => {
      live = false;
      clearTimeout(handle);
    };
  }, [trigger.pattern, sample]);

  // Only ever drawn against the pattern and sample it was an answer about. A list of
  // matches under a pattern that has been edited since is a claim about a pattern nobody
  // is looking at, and switching to another trigger would otherwise leave the last one's
  // compile error sitting under a field it has nothing to do with. The cost is that the
  // result goes blank for a moment while typing, which is the honest state to be in.
  const answer =
    probe && probe.pattern === trigger.pattern && probe.sample === sample ? probe.result : null;

  const runs = trigger.actions.find((a) => a.action === "run");
  const thread = trigger.actions.find((a) => a.action === "start_thread");
  const kept = trigger.actions.filter(
    (a): a is { action: "highlight" } => a.action === "highlight",
  );

  function setAction(kind: api.TriggerAction["action"], next: api.TriggerAction | null) {
    const rest = trigger.actions.filter((a) => a.action !== kind);
    const actions = (next ? [...rest, next] : rest).sort(
      (a, b) => ACTION_ORDER.indexOf(a.action) - ACTION_ORDER.indexOf(b.action),
    );
    onChange({ actions });
  }

  return (
    <Field
      label={`Editing “${trigger.name}”`}
      hint={t("triggers.editing.hint")}
    >
      <label className="flex min-w-0 flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">Name</span>
        <Input
          value={trigger.name}
          data-testid="trigger-name"
          aria-label={t("triggers.field.triggerName")}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </label>

      <label className="flex min-w-0 flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">
          Pattern. Matched one line at a time, escape sequences already stripped, so{" "}
          <code className="font-mono">^</code> and <code className="font-mono">$</code> are the ends
          of the line.
        </span>
        <Input
          className="font-mono"
          value={trigger.pattern}
          data-testid="trigger-pattern"
          aria-label={t("triggers.field.pattern")}
          spellCheck={false}
          onChange={(e) => onChange({ pattern: e.target.value })}
        />
      </label>

      {answer?.problem && (
        <div
          className="text-destructive text-pretty whitespace-pre-wrap"
          data-testid="trigger-pattern-problem"
        >
          {answer.problem}
        </div>
      )}

      <label className="flex min-w-0 flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">
          Sample output. Paste what a pane printed: this text is scanned by the engine a
          pane runs, with no pane, no file and no process behind it.
        </span>
        <textarea
          className="w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 font-mono"
          rows={5}
          value={sample}
          data-testid="trigger-sample"
          aria-label={t("triggers.field.sampleOutput")}
          spellCheck={false}
          placeholder={t("triggers.placeholder.sample")}
          onChange={(e) => setSample(e.target.value)}
        />
      </label>

      <TestResult probe={answer} sample={sample} />

      <div className="flex min-w-0 flex-col gap-2">
        {/* Silence is a legitimate thing to want and a confusing thing to arrive at by
            accident, which is why the state is stated rather than prevented — an
            argument for saying it, not a second sentence a reader needs. */}
        <span className="text-xs text-muted-foreground">
          What a match does, chosen here. A trigger that asks for none of it matches in
          silence.
        </span>

        <div className="flex min-w-0 flex-col gap-0.5">
          <label className="flex min-w-0 items-center gap-1.5 cursor-pointer">
            <input className="size-4 flex-none accent-primary"
              type="checkbox"
              checked={trigger.actions.some((a) => a.action === "notify")}
              data-testid="trigger-action-notify"
              onChange={(e) => setAction("notify", e.target.checked ? { action: "notify" } : null)}
            />
            <span>Say so in the notice rail</span>
          </label>
          {/* The worked case went and the behaviour stayed: a pattern that fires on every
              warning of a build would otherwise leave a row per warning above the pane
              that printed them, which is why the rail counts on one line instead. */}
          <span className="text-xs text-muted-foreground max-w-[68ch]">
            One line naming this trigger and the line it matched, counted up rather than
            repeated while it goes on matching.
          </span>
        </div>

        <div className="flex min-w-0 flex-col gap-0.5">
          <label className="flex min-w-0 items-center gap-1.5 cursor-pointer">
            <input className="size-4 flex-none accent-primary"
              type="checkbox"
              checked={trigger.actions.some((a) => a.action === "capture")}
              data-testid="trigger-action-capture"
              onChange={(e) => setAction("capture", e.target.checked ? { action: "capture" } : null)}
            />
            <span>Note the match on the Block</span>
          </label>
          {/* The note is worded so that typing this trigger's name into History finds the
              run, which is a property of the note rather than of the box being ticked.
              What could not go is the limit: matching happens everywhere and this action
              does not, and a row that did not say so would claim it did. */}
          <span className="text-xs text-muted-foreground max-w-[68ch]">
            Writes the matched line onto the Block the command ran in. It needs a Block: a
            pane with no shell integration, or one opened straight onto another machine, is
            matched and has nothing to write a note on.
          </span>
          {noBlocksAnywhere && (
            <span className="text-xs text-foreground" data-testid="trigger-anchor-warning">
              No open pane is forming Blocks right now, so a note has nothing to land on.
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-0.5">
          <label className="flex min-w-0 items-center gap-1.5 cursor-pointer">
            <input className="size-4 flex-none accent-primary"
              type="checkbox"
              checked={runs !== undefined}
              data-testid="trigger-action-run"
              onChange={(e) =>
                setAction("run", e.target.checked ? { action: "run", command: "" } : null)
              }
            />
            <span>Run a command</span>
          </label>
          {/* It waits because until the command finishes the pane belongs to that command
              and not to a prompt — the reason for the wait, which the wait itself is what
              a reader has to know. Every other clause here is a bound on what gets run
              and stays whole. */}
          <span className="text-xs text-muted-foreground max-w-[68ch]">
            Waits for the matched command to finish, then puts it to Tervin Rules as an
            unattended actor: typed at the prompt only if a rule or a person allows it. A
            trigger already running something does not start it again, and a match in a
            pane with no command boundaries is refused by name.
          </span>
          {runs?.action === "run" && (
            <Input
              className="font-mono"
              value={runs.command}
              data-testid="trigger-run-command"
              aria-label={t("triggers.field.commandToRun")}
              spellCheck={false}
              placeholder={t("triggers.placeholder.command")}
              onChange={(e) => setAction("run", { action: "run", command: e.target.value })}
            />
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-0.5">
          <label className="flex min-w-0 items-center gap-1.5 cursor-pointer">
            <input className="size-4 flex-none accent-primary"
              type="checkbox"
              checked={thread !== undefined}
              data-testid="trigger-action-thread"
              onChange={(e) =>
                setAction(
                  "start_thread",
                  e.target.checked
                    ? { action: "start_thread", prompt: "", attach_output: false }
                    : null,
                )
              }
            />
            <span>Start a Thread about the match</span>
          </label>
          {/* It waits because the output it attaches does not exist until the command
              ends. That is the reason for the wait rather than a fact about the Thread. */}
          <span className="text-xs text-muted-foreground max-w-[68ch]">
            Waits for the matched command to finish, then starts one Thread with your
            prompt and that command's output attached.
          </span>
          {thread?.action === "start_thread" && (
            <>
              <textarea className="w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                rows={2}
                value={thread.prompt}
                data-testid="trigger-thread-prompt"
                aria-label={t("triggers.field.promptForTheThread")}
                placeholder={t("triggers.placeholder.prompt")}
                onChange={(e) =>
                  setAction("start_thread", { ...thread, prompt: e.target.value })
                }
              />
              <label className="flex min-w-0 items-center gap-1.5 cursor-pointer">
                <input className="size-4 flex-none accent-primary"
                  type="checkbox"
                  checked={thread.attach_output}
                  data-testid="trigger-thread-attach"
                  onChange={(e) =>
                    setAction("start_thread", { ...thread, attach_output: e.target.checked })
                  }
                />
                <span>Attach the output of the command that matched</span>
              </label>
              {/* Why the refusal is total rather than a smaller version of the same
                  action: a prompt with no failure in it is a different and much smaller
                  thing wearing the same name. The refusal is the half that has to be on
                  screen, beside the consent it belongs to. */}
              <span className="text-xs text-muted-foreground max-w-[68ch]">
                The only thing on this page that sends anything off this machine, and the
                only consent there is for it. Without it no Thread is started at all.
              </span>
            </>
          )}
        </div>

        {kept.length > 0 && (
          <div className="flex min-w-0 flex-col gap-0.5" data-testid="trigger-actions-not-offered">
            <span className="text-xs text-muted-foreground">
              This trigger also asks to {kept.map((a) => TRIGGER_ACTION_LABEL[a.action]).join(" and ")}.
            </span>
            {kept.map((a) => (
              <span key={a.action} className="text-xs text-muted-foreground max-w-[68ch]">
                {NOT_OFFERED[a.action]}
              </span>
            ))}
          </div>
        )}
      </div>
    </Field>
  );
}

/** What the engine said about the pattern and the sample, in its own terms. */
function TestResult({ probe, sample }: { probe: api.TriggerTest | null; sample: string }) {
  if (!probe || probe.problem) return null;
  if (sample === "") {
    return (
      <div className="text-xs text-muted-foreground" data-testid="trigger-test-result">
        Paste output above to see which of its lines this pattern matches.
      </div>
    );
  }
  if (probe.matches.length === 0) {
    return (
      <div className="text-xs text-muted-foreground" data-testid="trigger-test-result">
        The pattern compiled and matched no line of this sample, which is a different
        answer from a pattern that could not be compiled.
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-0.5" data-testid="trigger-test-result">
      <div className="text-xs text-muted-foreground">
        {probe.matches.length} matching line{probe.matches.length === 1 ? "" : "s"}. The
        numbers are the ones a Block numbers, counting from the first line of output.
      </div>
      {probe.matches.map((hit, i) => {
        const [before, matched, after] = splitMatch(hit);
        return (
          <div
            key={i}
            className="flex min-w-0 gap-1.5 items-baseline"
            data-testid="trigger-match"
          >
            <span className="text-xs text-muted-foreground tabular-nums w-[3rem] text-right flex-none">
              {hit.line}
            </span>
            <code className="font-mono min-h-0 min-w-0 flex-1 select-text overflow-hidden text-ellipsis whitespace-nowrap">
              {before}
              <span data-testid="trigger-match-span" className="font-semibold text-primary underline">
                {matched}
              </span>
              {after}
            </code>
            {hit.truncated && <span className="text-xs text-muted-foreground">line cut to what the scanner reads</span>}
          </div>
        );
      })}
      {probe.suppressed > 0 && (
        <div className="text-xs text-foreground" data-testid="trigger-suppressed">
          {probe.suppressed} further matches were found and not listed. A pattern that
          reaches that in a pasted sample reaches it against real output too.
        </div>
      )}
      {probe.sample_truncated && (
        <div className="text-xs text-foreground" data-testid="trigger-sample-truncated">
          Only the head of this sample was scanned. The rest is longer than Tervin tests
          in one go, so nothing is claimed about it either way.
        </div>
      )}
    </div>
  );
}

/**
 * The project's committed triggers, read-only, with what the answer about that directory
 * covers for each of them.
 */
function ProjectTriggers({
  triggers,
  consent,
  problemFor,
  onOpenDirectory,
}: {
  triggers: api.Trigger[];
  consent: api.TriggerConsent;
  problemFor: (id: string) => string | null;
  onOpenDirectory: () => void;
}) {
  return (
    <Field
      label={t("triggers.label.thisProjectSOwn")}
      hint={t("triggers.project.hint")}
    >
      <div className="overflow-hidden rounded-lg border divide-y">
        {triggers.length === 0 ? (
          <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground max-w-[62ch]" data-testid="triggers-project-empty">
            This project has no committed triggers. They are a{" "}
            <code>.tervin/triggers.toml</code> in the repository, which Tervin reads and
            never writes. <strong>Open the project directory</strong> shows where it goes.
          </div>
        ) : (
          triggers.map((trigger) => (
            <ProjectTriggerRow
              key={trigger.id}
              trigger={trigger}
              consent={consent}
              problem={problemFor(trigger.id)}
            />
          ))
        )}
      </div>

      <div className="flex min-w-0 items-center gap-1.5">
        <Button variant="outline" data-testid="trigger-open-project-dir" onClick={onOpenDirectory}>
          Open the project directory
        </Button>
        <span className="text-xs text-muted-foreground">{describeConsent(consent)}</span>
      </div>
    </Field>
  );
}

/** One committed trigger, as read, with what the answer about `.tervin/` covers for it. */
function ProjectTriggerRow({
  trigger,
  consent,
  problem,
}: {
  trigger: api.Trigger;
  consent: api.TriggerConsent;
  problem: string | null;
}) {
  const held = projectHold(trigger, consent);
  return (
    <div
      className="flex min-w-0 flex-col gap-0.5 p-1.5"
      data-testid={`trigger-project-row-${trigger.id}`}
    >
      <div className="flex min-w-0 gap-1.5 items-baseline">
        <span className="overflow-hidden text-ellipsis whitespace-nowrap min-w-[9rem] max-w-[9rem]">
          {trigger.name}
        </span>
        <code className="font-mono min-w-0 overflow-hidden text-ellipsis whitespace-nowrap min-h-0 flex-1 select-text">
          {trigger.pattern}
        </code>
        <span className="text-xs text-muted-foreground min-w-0 overflow-hidden text-ellipsis whitespace-nowrap max-w-[16rem]">
          {describeTriggerActions(trigger)}
        </span>
        {!trigger.enabled && (
          <Badge variant="outline" title={t("triggers.title.offInFile")}>
            off in the file
          </Badge>
        )}
      </div>

      {/* The command lines and the prompt in full, for the reason the `.tervin/` panel
          gives: what is being decided about is text somebody else wrote, and a row
          saying "runs a command" would be half a decision. */}
      {trigger.actions.map((action, i) =>
        action.action === "run" ? (
          <code key={i} className="font-mono text-xs text-muted-foreground select-text text-pretty">
            Runs: {action.command}
          </code>
        ) : action.action === "start_thread" ? (
          <code key={i} className="font-mono text-xs text-muted-foreground select-text text-pretty">
            Starts a Thread: {action.prompt}
            {/* Marked either way. Without the opt-in this action starts nothing at all —
                a refusal rather than a smaller version of the same thing — and a row
                that simply left the clause off would read as the ordinary case. */}
            {action.attach_output
              ? " (matched command's output attached)"
              : " (no output attached, so nothing starts)"}
          </code>
        ) : null,
      )}

      {problem && (
        <div className="text-xs text-foreground" data-testid={`trigger-project-problem-${trigger.id}`}>
          {problem}
        </div>
      )}

      {held && (
        <div
          className="text-xs text-foreground text-pretty"
          data-testid={`trigger-project-hold-${trigger.id}`}
        >
          {held}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ helpers

/**
 * The sentence the engine wrote about a pattern, with a trigger's own name as its
 * subject.
 *
 * `triggers_test` reports a pattern that has no name yet as {@link api.PATTERN_UNDER_TEST},
 * which reads correctly in the editor — "this trigger" is the one on screen — and does
 * not in a refusal that has to say *which* of several rows it is about. The prefix is
 * swapped rather than the sentence rewritten, and a sentence that does not start with it
 * is passed through whole: the engine's wording is the part worth keeping, so a change on
 * the Rust side degrades this to a colon rather than to a mangled message.
 */
function aboutTrigger(problem: string, name: string): string {
  return problem.startsWith(api.PATTERN_UNDER_TEST)
    ? `“${name}”${problem.slice(api.PATTERN_UNDER_TEST.length)}`
    : `“${name}”: ${problem}`;
}

/** The host's sentence about a stored trigger that is not running, or null. */
function problemFor(set: api.TriggerSet, id: string): string | null {
  return set.problems.find((p) => p.id === id)?.sentence ?? null;
}

/**
 * The sentence for an action this trigger asks for and gives nothing to act on, or null.
 *
 * The two the engine refuses to compile, in this panel's own words and one field earlier.
 * Both are silent failures at the far end: an empty command line is one line of shell
 * input, so it passes every check the dispatcher makes and presses Return at the prompt
 * of whichever pane matched; an empty prompt asks the agent nothing while still sending
 * whatever the trigger attached.
 */
function halfWritten(trigger: api.Trigger): string | null {
  for (const action of trigger.actions) {
    if (action.action === "run" && action.command.trim() === "") {
      return (
        `“${trigger.name}” asks to run a command and its command line is empty. An ` +
        `empty command line presses Return at the prompt of whichever pane matched.`
      );
    }
    if (action.action === "start_thread" && action.prompt.trim() === "") {
      return (
        `“${trigger.name}” asks to start a Thread and its prompt is empty. The prompt ` +
        `is the whole of what would be sent.`
      );
    }
  }
  return null;
}

/**
 * What this trigger cannot anchor while no open pane is forming Blocks, or null.
 *
 * Said on the row rather than left to fail at dispatch. All three of these need a Block:
 * two need it for the output or the line it is written against, and `run` needs it
 * because a Block closing is the only thing that tells Tervin the pane has come back to a
 * prompt — there is no foreground-process knowledge anywhere in the product, so a command
 * typed without one would go to whatever is reading that tty.
 */
function missingBlockNote(trigger: api.Trigger): string | null {
  const wants: string[] = [];
  if (trigger.actions.some((a) => a.action === "capture")) wants.push("the note on the Block");
  if (trigger.actions.some((a) => a.action === "start_thread" && a.attach_output)) {
    wants.push("the output it attaches to a Thread");
  }
  if (trigger.actions.some((a) => a.action === "run")) {
    wants.push("the prompt it would type its command at");
  }
  if (wants.length === 0) return null;
  return (
    `No open pane is forming Blocks, so ${wants.join(", ")} ` +
    `${wants.length === 1 ? "has" : "have"} nothing to anchor to. A match is still reported.`
  );
}

/** What stands for this project's `.tervin/`, said beside the control that changes it. */
function describeConsent(consent: api.TriggerConsent): string {
  if (consent.state === "given") return t("triggers.consent.given");
  if (consent.state === "stale") {
    return t("triggers.consent.stale");
  }
  if (consent.state === "other_files") return t("triggers.consent.otherFiles");
  return t("triggers.consent.none");
}

/**
 * A matched line in three pieces: before the match, the match, and after it.
 *
 * `start` and `end` are byte offsets — the engine measures a span in bytes of UTF-8, and
 * JavaScript measures a string in UTF-16 code units. Slicing the string with them
 * directly puts the mark in the wrong place on any line carrying a character above
 * U+007F before the match, which is every line of a program that prints an arrow.
 */
function splitMatch(hit: api.TriggerHit): [string, string, string] {
  const bytes = new TextEncoder().encode(hit.text);
  const decoder = new TextDecoder();
  return [
    decoder.decode(bytes.subarray(0, hit.start)),
    decoder.decode(bytes.subarray(hit.start, hit.end)),
    decoder.decode(bytes.subarray(hit.end)),
  ];
}

/**
 * The same label-and-hint block the rest of Settings uses.
 *
 * A copy of fifteen lines of layout rather than an import, because Settings imports this
 * file: taking `Field` back out of `surfaces/settings/controls.tsx` would make the two
 * modules a cycle, and a cycle for a label and a paragraph is the more expensive of the
 * two mistakes.
 */
function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div>
        <div className="text-[15px] font-semibold">{label}</div>
        {hint && (
          <div className="text-xs text-muted-foreground max-w-[68ch] mt-0.5">
            {hint}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}
