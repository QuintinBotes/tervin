/**
 * Consent to one host-composed launch. Every edit retires its preview immediately; an
 * older fetch must never re-enable Launch against choices it did not describe.
 */
import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { Button } from "../design/glow/Button";
import { Field } from "../design/glow/Field";
import { Modal } from "../design/glow/Modal";
import { Select, type SelectRow } from "../design/glow/Select";
import { Segmented } from "../design/glow/Segmented";
import "./launch.css";

// Task 12's 150ms coalesces typing before a preview performs a network fetch.
const PREVIEW_DELAY_MS = 150;

interface LaunchModalProps {
  taskId: string | null;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
  /**
   * The Task the host filed, and the Role it was launched under where the preview named
   * one.
   *
   * **The Role travels because nothing else carries its name.** A `Task` has a `role_id`
   * and the board's listing has nothing else; the only place a Role's *name* exists on this
   * side is `LaunchPreview.roles`, which is this component's alone. Ruling R5 will not draw
   * an id as a label — an empty or invented label is a claim — so without this argument the
   * one link between a Task's Role and the Thread it launched has no word to carry.
   *
   * Resolved against `task.role_id`, which is the host's record of what was launched,
   * rather than against the draft's `roleId`, which is what was asked for. `null` where the
   * Task names no Role, and where it names one this window's preview did not list.
   */
  onLaunched: (task: api.Task, role: api.LaunchRole | null) => void;
  /** A failed attempt may still have started a Thread; reread the Board's facts. */
  onFailure?: () => void;
}

const row = (id: string, label: string): SelectRow => ({
  id, label, initial: label.slice(0, 1), colour: "var(--tervin-muted)",
});

/**
 * The efforts a launch may name: the chosen model's own levels when it has any, otherwise the
 * runtime's. The rule `ThreadPanel`'s `effortsFor` draws and the host's `choice_refusal`
 * enforces, so the modal never offers a level the preview would refuse.
 */
const effortsFor = (profile: api.LaunchProfile | undefined, model: string | null) => {
  const own = profile?.models.find((entry) => entry.value === model)?.efforts ?? [];
  return own.length > 0 ? own : (profile?.efforts ?? []);
};

/**
 * What a container preview's detail says, row by row, from the host's retained Plan. The level
 * is evidence with its time or the host's own caveat; never "approved", "gated" or "safe".
 */
function detailRows(d: api.IsolationDetail): [string, string][] {
  const level = d.evidence
    ? `${d.level.level === "supported" ? "every check held" : d.level.level === "partial" ? d.level.note : d.level.level}, observed at ${new Date(d.evidence.observed_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} through ${d.evidence.destination}`
    : d.level.level === "partial" ? `configured, not yet observed: ${d.level.note}` : "configured, not yet observed";
  return [
    ["Image", `${d.image} (${d.digest})`],
    ["Docker", d.destination],
    ["Network", d.network],
    ["Agent in the image", `${d.agent}${d.agent_in_image ? `, which printed: ${d.agent_in_image}` : ""}`],
    ["Git", d.git],
    ...(d.gate_note ? [["Gate", d.gate_note] as [string, string]] : []),
    ...d.widened.map((w): [string, string] => ["Widens reach", w]),
    ["Isolation level", level],
  ];
}

/** Each distinct reason a tier is unmet, once, prefixed with the tiers it holds back. */
function unmetReasons(options: api.LaunchPreview["isolation_options"]): string[] {
  const byReason = new Map<string, string[]>();
  for (const entry of options) {
    if (entry.unmet) byReason.set(entry.unmet, [...(byReason.get(entry.unmet) ?? []), entry.label]);
  }
  return [...byReason].map(([reason, labels]) => `${labels.join(" and ")}: ${reason}`);
}

export function LaunchModal({ taskId, returnFocusTo, onClose, onLaunched, onFailure }: LaunchModalProps) {
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const switches = useWorkspace((s) => s.projectSwitches);
  const scope = `${switches}\u0000${project ?? ""}`;
  const [openedAt, setOpenedAt] = useState({ taskId, scope });
  const [draft, setDraft] = useState<api.LaunchDraft>({ taskId: taskId ?? "" });
  const [preview, setPreview] = useState<api.LaunchPreview | null>(null);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);
  const submitting = useRef(false);
  // Reset while rendering, so a new Task never paints another Task's launch choices.
  // A project switch closes the local dialog until its owner removes the old Task.
  if (taskId !== openedAt.taskId) {
    setOpenedAt({ taskId, scope });
    setDraft({ taskId: taskId ?? "" });
    setPreview(null);
    setPreviewKey(null);
    setProblem(null);
    setLaunching(false);
    submitting.current = false;
  }
  const active = taskId !== null && openedAt.scope === scope;
  const key = JSON.stringify(draft);
  const current = active && previewKey === key && preview !== null;
  const sameProject = () => {
    const now = useWorkspace.getState();
    return now.projectSwitches === switches && (now.environment?.project_root ?? null) === project;
  };

  useEffect(() => {
    const mine = ++generation.current;
    if (!active) return;
    const timer = setTimeout(() => {
      void api.launchPreview(draft).then((answer) => {
        if (mine !== generation.current) return;
        setPreview(answer);
        setPreviewKey(key);
        setProblem(null);
      }).catch((error: unknown) => {
        if (mine !== generation.current) return;
        setProblem(describeError(error));
      });
    }, PREVIEW_DELAY_MS);
    return () => { clearTimeout(timer); generation.current += 1; };
  }, [active, draft, key, retry, scope]);

  // Docker is read when the modal opens, which starts no container, so the tiers say what
  // docker answers now rather than what it answered when Settings last asked. The preview
  // that follows reads that answer; a read that fails leaves the host's own sentence.
  useEffect(() => {
    if (!active) return;
    let live = true;
    void api.isolationProbe({ kind: "read" }).catch(() => undefined).then(() => {
      if (live) setRetry((n) => n + 1);
    });
    return () => { live = false; };
  }, [active, openedAt.taskId]);

  // Every field, including selectors, shares this invalidation. It runs before the next
  // effect, so even an answer resolved in the input event's own tick is already stale.
  const change = (patch: Partial<api.LaunchDraft>) => {
    generation.current += 1;
    setPreviewKey(null);
    setProblem(null);
    setDraft((before) => ({ ...before, ...patch }));
  };
  const close = () => { if (!submitting.current) onClose(); };
  const launch = async () => {
    if (!current || !preview || preview.launch_unmet || submitting.current || !sameProject()) return;
    submitting.current = true;
    setLaunching(true);
    setProblem(null);
    const mine = generation.current;
    try {
      const task = await api.taskLaunch({ ...draft, previewId: preview.preview_id });
      if (mine !== generation.current || !sameProject()) return;
      onLaunched(
        task,
        preview.roles.find((entry) => entry.id === task.role_id) ?? null,
      );
      onClose();
    } catch (error: unknown) {
      if (mine !== generation.current || !sameProject()) return;
      // A failed attempt consumes the host's preview. Keep its own words on screen and
      // require a new observation before retrying rather than reusing that consent.
      setProblem(describeError(error));
      setPreviewKey(null);
      onFailure?.();
    } finally {
      if (mine === generation.current) {
        submitting.current = false;
        setLaunching(false);
      }
    }
  };
  const profile = preview?.profiles.find((entry) => entry.id === (draft.profileId ?? preview.profile_id));
  const model = draft.model ?? preview?.model ?? null;
  const efforts = effortsFor(profile, model);
  // Which list applies cannot be known before a model is named, and only then is there a
  // sentence to say; a runtime with no levels anywhere draws no row at all.
  const perModelEfforts = (profile?.models ?? []).some((entry) => (entry.efforts?.length ?? 0) > 0);
  const unmet = launching ? "The launch attempt is still returning." :
    problem ?? (!current ? "Waiting for the launch preview." : preview?.launch_unmet ?? null);

  return <Modal open={active} title="Start agent run" subtitle={preview ? `${preview.task_key} · ${preview.task_title}` : undefined}
    onClose={close} returnFocusTo={returnFocusTo}
    footer={<>
      <div className="launch-action">{launching
        ? <Button variant="ghost" onClick={close} disabled={true} disabledReason="The launch attempt is still returning.">Cancel</Button>
        : <Button variant="ghost" onClick={close}>Cancel</Button>}</div>
      {/* Launch creates an isolated attempt after this explicit review; it is not the
          Board's irreversible delete. The primary therefore marks the requested action,
          as the launch design specifies, while Cancel remains the reversible exit. */}
      <div className="launch-action">{unmet !== null
        ? <Button variant="primary" size="modal" onClick={() => { void launch(); }} disabled={true} disabledReason={unmet}>Launch agent</Button>
        : <Button variant="primary" size="modal" onClick={() => { void launch(); }}>Launch agent</Button>}</div>
    </>}>
    <p className="meta">Opening this preview fetches the configured remote before naming the base commit.</p>
    {problem && <p className="launch-problem" role="alert">{problem}</p>}
    {problem && !launching && <Button variant="ghost" onClick={() => { setProblem(null); setPreviewKey(null); setRetry((n) => n + 1); }}>Read preview again</Button>}
    {launching ? <p role="status">Starting the reviewed launch attempt…</p> : <>
      {!current && !problem && <p role="status">Reading the launch preview…</p>}
      {!preview && <div className="launch-choice"><Field kind="text" label="Base branch" value={draft.baseBranch ?? ""}
        onChange={(baseBranch) => change({ baseBranch })} placeholder="main or another local branch" spellCheck={false} /></div>}
      {preview && <>
        <div className="launch-fields">
          <label className="launch-choice">Agent profile
            <Select label="Agent profile" placeholder="Select an agent profile" value={draft.profileId ?? preview.profile_id}
              groups={[{ label: "Profiles", rows: preview.profiles.map((entry) => ({
                ...row(entry.id, entry.name),
                note: entry.note ?? entry.runtime_id,
                ...(entry.lifecycle_unmet !== null ? { unavailable: entry.lifecycle_unmet } :
                  (entry.located?.kind === "not_installed" || entry.located?.kind === "unproven") && entry.note !== null
                    ? { unavailable: entry.note } : {}),
              })) }]}
              onChange={(profileId) => change({ profileId, model: undefined, effort: undefined })} />
          </label>
          <label className="launch-choice">Model
            {(profile?.models ?? []).length === 0 ? (
              // An empty picker is a silent disabled control: it opens onto nothing and
              // says nothing, which is the defect this product rejects by name. Where a
              // runtime publishes no list, its own sentence goes where the picker would be;
              // the profile's note is a PATH or lifecycle sentence and stays on its line.
              <p className="glow-reason">{profile?.models_absent ?? "This runtime publishes no model list. The launch uses the profile's own model, or the runtime's default."}</p>
            ) : (
<Select label="Model" placeholder="Select a model" value={draft.model ?? preview.model} searchable
              groups={[{ label: profile?.name ?? "Models", rows: (profile?.models ?? []).map((entry) => ({ ...row(entry.value, entry.label), note: entry.note ?? undefined })) }]}
              onChange={(next) => change(draft.effort && !effortsFor(profile, next).some((entry) => entry.value === draft.effort)
                ? { model: next, effort: undefined } : { model: next })} />
                      )}
          </label>
          {efforts.length > 0 ? (
            <label className="launch-choice">{t("thread.effort.label")}
              <Select label="Effort" placeholder="Select an effort" value={draft.effort ?? preview.effort ?? ""}
                groups={[{ label: profile?.name ?? "Efforts", rows: efforts.map((entry) => ({ ...row(entry.value, entry.label), note: entry.note ?? undefined })) }]}
                onChange={(effort) => change({ effort })} />
            </label>
          ) : perModelEfforts && !model ? (
            <label className="launch-choice">{t("thread.effort.label")}
              <p className="glow-reason">{t("thread.effort.perModel")}</p>
            </label>
          ) : null}
          <label className="launch-choice">Role recorded on the Task
            {preview.roles.length === 0 ? (
              // Same rule as the model picker above: no rows means a sentence, never an
              // empty panel. The sentence was true of Tervin and is now true of the
              // project: the preview reads `Store::roles(project_root)`, which is scoped at
              // schema 5, and Settings → Advanced → Roles is the route that fills it. It
              // said "nothing in this tree creates one yet" until the `role_*` commands
              // landed, which is the half that had to move with them — an absence naming a
              // way out is the rule, and the way out exists now.
              <p className="glow-reason">No roles are defined in this project, so this launch records none. Settings → Advanced → Roles defines one.</p>
            ) : (
<Select label="Role" placeholder="Select a role" value={draft.roleId ?? preview.role_id}
              groups={[{ label: "Roles", rows: preview.roles.map((entry) => ({ ...row(entry.id, entry.name), colour: entry.colour })) }]}
              onChange={(roleId) => change({ roleId })} />
                      )}
          </label>
          <label className="launch-choice">Base branch
            <Select label="Base branch" placeholder="Select a base branch" value={draft.baseBranch ?? preview.base_branch}
              groups={[{ label: "Local branches", rows: preview.base_choices.map((name) => row(name, name)) }]}
              onChange={(baseBranch) => change({ baseBranch })} />
          </label>
        </div>
        <div className="launch-choice"><Field kind="text" label="Branch" value={draft.branch ?? preview.branch} onChange={(branch) => change({ branch })} spellCheck={false} /></div>
        <div className="launch-choice"><span>Isolation</span><Segmented value={draft.isolation ?? preview.isolation}
          options={preview.isolation_options.map((entry) => ({ id: entry.value, label: entry.label, ...(entry.unmet ? { unmet: "Unavailable" } : {}) }))}
          onChange={(isolation) => change({ isolation: isolation as api.Isolation })} />
          {unmetReasons(preview.isolation_options).map((line) => (
            // A segment cannot hold a sentence, so the probe's own reason is said here,
            // once per distinct reason, naming the tiers it holds back.
            <p className="glow-reason" key={line}>{line}</p>
          ))}
          {preview.isolation_note && <p className="meta">{preview.isolation_note}</p>}</div>
        {profile?.conversational && <p className="meta">Conversational: this runtime writes no files.</p>}
        {profile && <p className="meta" data-located={profile.located?.kind}>
          {profile.runtime_id}
          {(profile.located?.kind === "on_path" || profile.located?.kind === "on_login_path") && ` · ${profile.located.value}`}
          {profile.note && ` · ${profile.note}`}
        </p>}
        {current && <div className="launch-preview">
          <p className="meta">{preview.fetch_note}</p>
          <dl><dt>Base commit</dt><dd>{preview.base_sha}</dd><dt>Worktree</dt><dd>{preview.worktree}</dd>
            <dt>Mounts</dt><dd>{preview.mounts.length ? preview.mounts.join("\n") : "None"}</dd>
            {preview.isolation_detail && detailRows(preview.isolation_detail).map(([term, said]) => (
              <div key={`${term}${said}`} style={{ display: "contents" }}><dt>{term}</dt><dd>{said}</dd></div>
            ))}
            <dt>Cost basis</dt><dd>{preview.cost_basis}</dd><dt>Merge approval</dt><dd>{preview.approval_note}</dd></dl>
          <details open><summary>Prompt sent to the agent</summary><pre>{preview.prompt}</pre></details>
        </div>}
      </>}
    </>}
  </Modal>;
}
