/**
 * Consent to one host-composed launch. Every edit retires its preview immediately; an
 * older fetch must never re-enable Launch against choices it did not describe.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { listed, t } from "../lib/strings";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { HostPlace } from "@/components/HostNote";
import { ProofmeshFresh } from "@/components/ProofmeshFresh";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Picker, type PickerRow } from "@/design/tervin/Picker";
import { RoleIcon } from "@/design/tervin/roles";
import { levelWord } from "@/lib/rolelevel";

// Task 12's 150ms coalesces typing before a preview performs a network fetch.
const PREVIEW_DELAY_MS = 150;

interface LaunchModalProps {
  taskId: string | null;
  /**
   * A Grill (spec 018): the same consent, a read-only Thread. An arena (spec 031): the same
   * prompt to two or more agents, each in its own worktree. A handoff (spec 012 US4): the next
   * agent, sent the packet drawn here, or several, which is an arena. Absent is a work launch.
   */
  purpose?: "grill" | "arena" | "handoff";
  /** The kept shell whose folder the Task belongs to, on another machine (spec 057): where it runs is not a choice. */
  there?: { session: string; ticket: string; host: string; folder: string };
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
  /**
   * The Task the host filed. The Role it launched under is the host's to carry: it writes
   * it onto the Thread and announces it on `thread://launched` (spec 005).
   */
  onLaunched: (task: api.Task, lanes?: api.LaneLaunched[]) => void;
  /** A failed attempt may still have started a Thread; reread the Board's facts. */
  onFailure?: () => void;
}

const row = (id: string, label: string): PickerRow => ({ id, label });

/** The "Where it runs" row for this machine: an id no ssh alias can take (it has a space). */
const HERE = "this machine";

/** A Role's default mode as the picker names it (the Roles editor's two words). */
const MODE_WORD: Record<api.ExecutionMode, string> = {
  single_agent: "single agent",
  supervised_multi_agent: "supervised",
};

/** A labelled text field, its label joined to the input by id. */
function TextField({ label, value, onChange, placeholder }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string;
}) {
  const id = useId();
  return <div className="flex min-w-0 flex-col gap-1.5">
    <label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</label>
    <Input id={id} value={value} placeholder={placeholder} spellCheck={false}
      onChange={(event) => onChange(event.target.value)} />
  </div>;
}

/** One launch choice: its caption, then the picker or the sentence standing in for one. */
function Choice({ caption, children }: { caption: string; children: ReactNode }) {
  return <div data-slot="launch-choice" className="flex min-w-0 flex-col gap-1.5">
    <span className="text-xs font-medium text-muted-foreground">{caption}</span>
    {children}
  </div>;
}

/** A disabled control is never silent: its reason is drawn beside it and joined by id. */
function Action({ reason, children, ...props }: {
  reason: string | null; children: ReactNode; onClick: () => void;
  variant?: "default" | "ghost"; size?: "default" | "lg";
}) {
  const id = useId();
  return <div className="flex min-w-0 flex-col items-end gap-1">
    <Button {...props} disabled={reason !== null} aria-describedby={reason !== null ? id : undefined}>{children}</Button>
    {reason !== null && <span id={id} className="max-w-[40ch] text-right text-xs text-muted-foreground">{reason}</span>}
  </div>;
}

/**
 * The efforts a launch may name: the chosen model's own levels when it has any, otherwise the
 * runtime's. The rule `ThreadPanel`'s `effortsFor` draws and the host's `choice_refusal`
 * enforces, so the modal never offers a level the preview would refuse.
 */
const effortsFor = (profile: api.LaunchProfile | undefined, model: string | null) => {
  const own = profile?.models.find((entry) => entry.value === model)?.efforts ?? [];
  return own.length > 0 ? own : (profile?.efforts ?? []);
};

/** Who runs the launch: the profile, its model and its effort. `lane` names an arena's. */
function AgentChoices({ preview, draft, lane = "", onChange }: {
  preview: api.LaunchPreview; draft: api.LaneDraft; lane?: string; onChange: (patch: api.LaneDraft) => void;
}) {
  const profile = preview.profiles.find((entry) => entry.id === (draft.profileId ?? preview.profile_id));
  const model = draft.model ?? preview.model;
  // An adapter's "Profile default" row names no model, and the host launches no Task without one.
  const models = (profile?.models ?? []).filter((entry) => entry.value.trim() !== "");
  const efforts = effortsFor(profile, model);
  // Which list applies cannot be known before a model is named, and only then is there a
  // sentence to say; a runtime with no levels anywhere draws no row at all.
  const perModelEfforts = models.some((entry) => (entry.efforts?.length ?? 0) > 0);
  return <>
    <Choice caption={t("launchModal.agentProfile")}>
      <Picker label={t("launchModal.agentProfile2", { lane })} placeholder={t("launchModal.selectAnAgentProfile")} value={draft.profileId ?? preview.profile_id}
        groups={[{ label: t("launchModal.profiles"), rows: preview.profiles.map((entry) => ({
          ...row(entry.id, entry.name),
          note: entry.note ?? entry.runtime_id,
          ...(entry.lifecycle_unmet !== null ? { unavailable: entry.lifecycle_unmet } :
            // What this Mac has is no answer about a host, which says itself what it lacks.
            !preview.host && (entry.located?.kind === "not_installed" || entry.located?.kind === "unproven") && entry.note !== null
              ? { unavailable: entry.note } : {}),
        })) }]}
        onChange={(profileId) => onChange({ profileId, model: undefined, effort: undefined })} />
    </Choice>
    <Choice caption={t("launchModal.model")}>
      {models.length === 0 ? (
        // An empty picker is a silent disabled control: it opens onto nothing and
        // says nothing. Where a runtime publishes no list, its own sentence goes where
        // the picker would be; the profile's note is a PATH or lifecycle sentence and
        // stays on its line.
        <p className="text-xs text-muted-foreground">{profile?.models_absent ?? t("launchModal.thisRuntimePublishesNoModel")}</p>
      ) : (
        <Picker label={t("launchModal.model2", { lane })} placeholder={t("launchModal.selectAModel")} value={model} searchable
          groups={[{ label: profile?.name ?? t("launchModal.models"), rows: models.map((entry) => ({ ...row(entry.value, entry.label), note: entry.note ?? undefined })) }]}
          onChange={(next) => onChange(draft.effort && !effortsFor(profile, next).some((entry) => entry.value === draft.effort)
            ? { model: next, effort: undefined } : { model: next })} />
      )}
      {/* The profile's own model is a row the host adds, so the runtime's missing list is still said. */}
      {models.length > 0 && profile?.models_absent && <p className="text-xs text-muted-foreground">{profile.models_absent}</p>}
    </Choice>
    {efforts.length > 0 ? (
      <Choice caption={t("thread.effort.label")}>
        <Picker label={t("launchModal.effort", { lane })} placeholder={t("launchModal.selectAnEffort")} value={draft.effort ?? preview.effort ?? ""}
          groups={[{ label: profile?.name ?? t("launchModal.efforts"), rows: efforts.map((entry) => ({ ...row(entry.value, entry.label), note: entry.note ?? undefined })) }]}
          onChange={(effort) => onChange({ effort })} />
      </Choice>
    ) : perModelEfforts && !model ? (
      <Choice caption={t("thread.effort.label")}>
        <p className="text-xs text-muted-foreground">{t("thread.effort.perModel")}</p>
      </Choice>
    ) : null}
  </>;
}

/** What the host found of one launch's agent: where its program is, which route, which tools. */
function AgentFacts({ preview, draft, current }: { preview: api.LaunchPreview; draft: api.LaneDraft; current: boolean }) {
  const profile = preview.profiles.find((entry) => entry.id === (draft.profileId ?? preview.profile_id));
  const path = profile?.located?.kind === "on_path" || profile?.located?.kind === "on_login_path" ? profile.located.value : null;
  // The version is discovery's, and only of this very program on this machine: another install,
  // a host's or an image's own, answers for itself.
  const here = preview.isolation === "worktree" && !preview.host;
  const found = useWorkspace((s) => s.agentsDiscovery)?.discovered
    .find((one) => one.runtime_id === profile?.runtime_id && one.path === path && one.version !== null);
  return <>
    {profile?.conversational && <p className="text-xs text-muted-foreground">{t("launchModal.conversationalThisRuntimeWritesNo")}</p>}
    {profile && <p className="text-xs text-muted-foreground" data-located={profile.located?.kind}>
      {here && found && path !== null
        ? t("launch.runsOn", { runtime: found.display_name, version: found.version!, path })
        : `${profile.runtime_id}${path !== null ? ` · ${path}` : ""}`}
      {profile.note && ` · ${profile.note}`}
      {profile.permission_mode && ` ${t("launchModal.permissionMode", { permissionMode: profile.permission_mode })}`}
    </p>}
    {/* Which agent and why (spec 002), as the host wrote it, and only while the preview
        answers the draft on screen: a pick the host has not answered yet shows none. */}
    {current && preview.route && <div data-testid="launch-route" className="flex flex-col gap-1 font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
      <p>{preview.route.sentence}</p>
      {preview.route.warnings.map((warning) => <p key={warning}>{warning}</p>)}
    </div>}
  </>;
}

/**
 * What a container preview's detail says, row by row, from the host's retained Plan. The level
 * is evidence with its time or the host's own caveat; never "approved", "gated" or "safe".
 */
function detailRows(d: api.IsolationDetail): [string, string][] {
  const level = d.evidence
    ? t("launchModal.observedAtThrough", { level: d.level.level === "supported" ? t("launchModal.everyCheckHeld") : d.level.level === "partial" ? d.level.note : d.level.level, evidence: new Date(d.evidence.observed_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), destination: d.evidence.destination })
    : d.level.level === "partial" ? t("launchModal.configuredNotYetObserved", { note: d.level.note }) : t("launchModal.configuredNotYetObserved2");
  return [
    [t("launchModal.image"), `${d.image} (${d.digest})`],
    [t("launchModal.docker"), d.destination],
    [t("launchModal.network"), d.network],
    [t("launchModal.agentInTheImage"), `${d.agent}${d.agent_in_image ? t("launchModal.whichPrinted", { agentInImage: d.agent_in_image }) : ""}`],
    [t("launchModal.git"), d.git],
    ...(d.gate_note ? [[t("launchModal.gate"), d.gate_note] as [string, string]] : []),
    ...d.widened.map((w): [string, string] => [t("launchModal.widensReach"), w]),
    [t("launchModal.isolationLevel"), level],
  ];
}

/** Each distinct reason a tier is unmet, once, prefixed with the tiers it holds back. */
const chosenRole = (preview: api.LaunchPreview, draft: api.LaunchDraft) =>
  preview.roles.find((entry) => entry.id === (draft.roleId ?? preview.role_id));

// The Role picker's face shows only a name, so the sentence says what the level now is.
function termsSentence(preview: api.LaunchPreview, draft: api.LaunchDraft): string {
  const role = chosenRole(preview, draft);
  const tier = preview.isolation_options.find((entry) => entry.value === preview.isolation)?.label ?? preview.isolation;
  const held = role ? t("launchModal.nowRunsIn", { name: role.name, levelWord: levelWord(role.permission) ?? t("launchModal.asTheRulesSay"), tier }) : t("launchModal.noRoleIn", { tier });
  return t("launchModal.thePermissionLevelPermissionMode", { held });
}

function unmetReasons(options: api.LaunchPreview["isolation_options"]): string[] {
  const byReason = new Map<string, string[]>();
  for (const entry of options) {
    if (entry.unmet) byReason.set(entry.unmet, [...(byReason.get(entry.unmet) ?? []), entry.label]);
  }
  return [...byReason].map(([reason, labels]) => `${listed(labels)}: ${reason}`);
}

export function LaunchModal({ taskId, purpose, there, returnFocusTo, onClose, onLaunched, onFailure }: LaunchModalProps) {
  const opened = (id: string | null): api.LaunchDraft => ({ taskId: id ?? "", ...(purpose === "grill" || purpose === "handoff" ? { purpose } : {}) });
  // A handoff is to one agent until the person adds another.
  const seated = (): api.LaneDraft[] => (purpose === "handoff" ? [] : [{}]);
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  // Read from the person's ssh config, which contacts no host; a pattern stanza names none.
  const sshHosts = useWorkspace((s) => s.connections?.ssh_hosts);
  const hostAliases = (sshHosts ?? []).filter((entry) => !entry.is_pattern).map((entry) => entry.alias);
  const switches = useWorkspace((s) => s.projectSwitches);
  // A folder on another machine is not this window's project, and does not close with it.
  const session = there?.session;
  const ticket = there?.ticket;
  const scope = session ?? `${switches}\u0000${project ?? ""}`;
  const [openedAt, setOpenedAt] = useState({ taskId, purpose, scope });
  const [draft, setDraft] = useState<api.LaunchDraft>(() => opened(taskId));
  /** Lanes B on, an arena's: lane A is the draft's own agent, so every other field is one field. */
  const [others, setOthers] = useState<api.LaneDraft[]>(seated);
  const arena = purpose === "arena" || (purpose === "handoff" && others.length > 0);
  const [preview, setPreview] = useState<api.LaunchPreview | null>(null);
  /** Every lane's preview, lane A's first, and how many the host allows. */
  const [seats, setSeats] = useState<{ lanes: api.LaunchPreview[]; max: number }>({ lanes: [], max: 2 });
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [retry, setRetry] = useState(0);
  // A refresh nobody asked for (docker's answer) can bring a different prompt for the same
  // fields, such as a Role edited in another window; Launch waits until that one is read.
  const [promptChanged, setPromptChanged] = useState(false);
  // The same for the Role's tools (spec 012 T022): a refresh must not widen the set unread.
  const [toolsChanged, setToolsChanged] = useState(false);
  // And for what bounds the agent besides its tools (#720): a level or tier changed in another
  // window reaches the launch only through this refresh.
  const [termsChanged, setTermsChanged] = useState(false);
  const shown = useRef<{ key: string; prompt: string; tools: string; terms: string } | null>(null);
  const termsView = useRef<HTMLDivElement>(null);
  const tileNote = useId();
  const promptView = useRef<HTMLPreElement>(null);
  const toolsView = useRef<HTMLParagraphElement>(null);
  const generation = useRef(0);
  const submitting = useRef(false);
  const probe = useRef(0);
  // Reset while rendering, so a new Task never paints another Task's launch choices.
  // A project switch closes the local dialog until its owner removes the old Task.
  // A purpose is part of what was opened: a Grill's consent is never a work launch's.
  if (taskId !== openedAt.taskId || purpose !== openedAt.purpose) {
    setOpenedAt({ taskId, purpose, scope });
    setDraft(opened(taskId));
    setOthers(seated());
    setPreview(null);
    setPreviewKey(null);
    setProblem(null);
    setLaunching(false);
    setPromptChanged(false);
    setToolsChanged(false);
    setTermsChanged(false);
    submitting.current = false;
  }
  const active = taskId !== null && openedAt.scope === scope;
  const asked = useMemo((): api.ArenaDraft => ({
    taskId: draft.taskId, roleId: draft.roleId, baseBranch: draft.baseBranch, isolation: draft.isolation,
    lanes: [{ profileId: draft.profileId, model: draft.model, effort: draft.effort }, ...others],
    ...(draft.purpose === "handoff" ? { handoff: true } : {}),
  }), [draft, others]);
  const key = JSON.stringify(arena ? asked : draft);
  const current = active && previewKey === key && preview !== null;
  const sameProject = () => {
    if (session) return true;
    const now = useWorkspace.getState();
    return now.projectSwitches === switches && (now.environment?.project_root ?? null) === project;
  };

  useEffect(() => {
    const mine = ++generation.current;
    if (!active) return;
    const timer = setTimeout(() => {
      // An arena's preview is lane A's, with the prompt and the refusal every lane shares.
      const read = arena
        ? api.arenaPreview(asked).then(({ lanes, max_lanes, preview_id, prompt, launch_unmet }) => ({
            answers: lanes.map((lane) => lane.preview), max: max_lanes,
            answer: { ...lanes[0]!.preview, preview_id, prompt, launch_unmet },
          }))
        : (session && ticket ? api.remoteBoardPreview(session, ticket, draft) : api.launchPreview(draft)).then((answer) => ({ answers: [answer], max: 1, answer }));
      void read.then(({ answers, max, answer }) => {
        if (mine !== generation.current) return;
        const tools = answers.map((one) => one.tools.line).join("\n");
        if (shown.current?.key === key && shown.current.prompt !== answer.prompt) setPromptChanged(true);
        if (shown.current?.key === key && shown.current.tools !== tools) setToolsChanged(true);
        // The worktree's id is new on every preview, so it is taken out of what is compared.
        const terms = answers.map((one) => {
          const thread = one.worktree.split("/").pop() || "\u0000";
          return JSON.stringify([one.profile_id, one.role_id, chosenRole(one, draft)?.permission ?? null,
            one.profiles.find((entry) => entry.id === one.profile_id)?.permission_mode ?? null,
            one.isolation, one.permission_note, one.limit_note, one.mounts, one.isolation_detail]).replaceAll(thread, "");
        }).join("\n");
        if (shown.current?.key === key && shown.current.terms !== terms) setTermsChanged(true);
        shown.current = { key, prompt: answer.prompt, tools, terms };
        setPreview(answer);
        setSeats((before) => ({ lanes: answers, max: Math.max(before.max, max) }));
        setPreviewKey(key);
        setProblem(null);
      }).catch((error: unknown) => {
        if (mine !== generation.current) return;
        setProblem(describeError(error));
      });
    }, PREVIEW_DELAY_MS);
    return () => { clearTimeout(timer); generation.current += 1; };
  }, [active, arena, asked, draft, key, retry, scope, session, ticket]);

  useEffect(() => {
    if (active && !useWorkspace.getState().connections) void useWorkspace.getState().refreshConnections();
  }, [active]);

  // Docker is read when the modal opens, which starts no container, so the tiers say what
  // docker answers now rather than what it answered when Settings last asked. The preview
  // that follows reads that answer; a read that fails leaves the host's own sentence.
  useEffect(() => {
    const mine = ++probe.current;
    if (!active || session) return;
    void api.isolationProbe({ kind: "read" }).catch(() => undefined).then(() => {
      if (mine === probe.current) setRetry((n) => n + 1);
    });
    return () => { probe.current += 1; };
  }, [active, openedAt.taskId, session]);

  // Every field, including selectors, shares this invalidation. It runs before the next
  // effect, so even an answer resolved in the input event's own tick is already stale.
  const retire = () => {
    generation.current += 1;
    setPreviewKey(null);
    setProblem(null);
    setPromptChanged(false);
    setToolsChanged(false);
    // The terms are not cleared by an edit: the picker's face never showed the new level, so
    // only reading it does.
  };
  const change = (patch: Partial<api.LaunchDraft>) => {
    retire();
    setDraft((before) => ({ ...before, ...patch }));
  };
  const changeLane = (at: number, patch: api.LaneDraft) => {
    if (at === 0) return change(patch);
    retire();
    setOthers((before) => before.map((lane, i) => (i === at - 1 ? { ...lane, ...patch } : lane)));
  };
  const seat = (count: number) => {
    retire();
    setOthers((before) => Array.from({ length: count - 1 }, (_, i) => before[i] ?? {}));
  };
  const close = () => { if (!submitting.current) onClose(); };
  const launch = async () => {
    if (!current || !preview || preview.launch_unmet || promptChanged || toolsChanged || termsChanged || submitting.current || !sameProject()) return;
    submitting.current = true;
    setLaunching(true);
    setProblem(null);
    // A preview still on its way, or one docker's answer would ask for, is of no use to a
    // launch that has been sent, and drawing it would take the launch's own answer off screen.
    const mine = ++generation.current;
    probe.current += 1;
    try {
      const previewId = preview.preview_id;
      const answer = arena ? await api.arenaLaunch({ ...asked, previewId }) : { task: await (there ? api.remoteBoardLaunch(there.session, there.ticket, { ...draft, previewId }) : api.taskLaunch({ ...draft, previewId })) };
      if (mine !== generation.current || !sameProject()) return;
      if ("lanes" in answer) onLaunched(answer.task, answer.lanes);
      else onLaunched(answer.task);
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
  const roleId = draft.roleId ?? preview?.role_id ?? "";
  const unmet = launching ? t("launchModal.theLaunchAttemptIsStill") :
    problem ?? (!current ? t("launchModal.waitingForTheLaunchPreview") : preview?.launch_unmet ??
      (promptChanged ? t("launchModal.thePromptChangedAfterThis") :
        toolsChanged ? t("launchModal.theRolesToolsChangedAfter") :
          termsChanged && preview ? termsSentence(preview, draft) : null));

  return <Dialog open={active} onOpenChange={(open) => { if (!open) close(); }}>
    <DialogContent aria-modal="true" finalFocus={returnFocusTo ? () => returnFocusTo : undefined}
      className="max-h-[85vh] w-[640px] max-w-[92vw] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 p-0 sm:max-w-[92vw]">
    <DialogHeader className="border-b px-4 py-3 pr-10">
      <DialogTitle className="text-[15px] font-semibold">{purpose === "grill" ? t("grill.row") : purpose === "handoff" ? t("launch.handoff.title") : arena ? t("launchModal.startArenaRun") : t("launchModal.startAgentRun")}</DialogTitle>
      {preview && <DialogDescription>{`${preview.task_key} · ${preview.task_title}`}</DialogDescription>}
      {there && <HostPlace host={there.host} folder={there.folder} />}
    </DialogHeader>
    <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 py-3">
    {problem && <p className="[overflow-wrap:anywhere] text-destructive" role="alert">{problem}</p>}
    {problem && !launching && <div><Button variant="outline" onClick={() => { shown.current = null; setProblem(null); setPreviewKey(null); setRetry((n) => n + 1); }}>{t("launchModal.readPreviewAgain")}</Button></div>}
    {launching ? <p role="status">{t("launchModal.startingTheReviewedLaunchAttempt")}</p> : <>
      {!current && !problem && <p role="status">{t("launchModal.readingTheLaunchPreview")}</p>}
      {!preview && !there && <TextField label={t("launchModal.baseBranch")} value={draft.baseBranch ?? ""}
        onChange={(baseBranch) => change({ baseBranch })} placeholder={t("launchModal.mainOrAnotherLocalBranch")} />}
      {preview && <>
        {(arena || purpose === "handoff") && <Choice caption={t("launchModal.lanes")}>
          <ToggleGroup aria-label={t("launchModal.lanes")} value={[String(others.length + 1)]} spacing={0} className="rounded-lg border bg-muted p-0.5"
            onValueChange={(next) => { if (next[0] !== undefined) seat(Number(next[0])); }}>
            {Array.from({ length: seats.max }, (_, i) => String(i + 1)).slice(purpose === "handoff" ? 0 : 1).map((count) => (
              <ToggleGroupItem key={count} value={count} size="sm"
                className="rounded-md px-3 text-xs data-[pressed]:bg-background data-[pressed]:text-foreground">{count}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          {purpose === "handoff" && <p className="text-xs text-muted-foreground">{t("launch.handoff.lanes")}</p>}
          {arena && <p className="text-xs text-muted-foreground">{t("launchModal.eachLaneIsASeparate")}</p>}
        </Choice>}
        <div ref={termsView} className="flex flex-col gap-4">
        {arena && asked.lanes.map((lane, at) => {
          const letter = String.fromCharCode(65 + at);
          // A lane added since the last answer is drawn from lane A's until the host answers for it.
          const one = seats.lanes[at] ?? preview;
          return <section key={letter} aria-label={t("launchModal.lane", { letter })} className="flex flex-col gap-2 rounded-lg border p-3">
            <h3 className="m-0 text-xs font-semibold">{t("launchModal.lane", { letter })}</h3>
            <div className="grid grid-cols-2 gap-4">
              <AgentChoices preview={one} draft={lane} lane={t("launchModal.lane2", { letter })} onChange={(patch) => changeLane(at, patch)} />
            </div>
            {current && <>
              <AgentFacts preview={one} draft={lane} current={current} />
              <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{one.tools.line}</p>
              {[one.permission_note, one.limit_note, t("launchModal.branchLine", { branch: one.branch }), ...one.mounts,
                ...(one.isolation_detail ? detailRows(one.isolation_detail).map(([term, said]) => `${term}: ${said}`) : [])].filter(Boolean).map((line) => (
                <p key={line} className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{line}</p>
              ))}
            </>}
          </section>;
        })}
        <div className="grid grid-cols-2 gap-4">
          {!arena && <AgentChoices preview={preview} draft={draft} onChange={change} />}
          {!there && <>
          <Choice caption={t("launchModal.roleRecordedOnTheTask")}>
            {preview.roles.length === 0 ? (
              // No rows means a sentence naming the way out, never an empty panel. The
              // preview reads `Store::roles(project_root)`, and Settings → Advanced → Roles
              // is the route that fills it.
              <p className="text-xs text-muted-foreground">{t("launchModal.noRolesAreDefinedIn")}</p>
            ) : (
              <ToggleGroup aria-label={t("launchModal.role")} data-slot="role-tiles" value={roleId ? [roleId] : []}
                className="flex flex-wrap gap-2 w-full"
                onValueChange={(next) => {
                  // "" and not undefined: the host reads an absent id as the Task's own Role, "" as none, which the launch records on the Task.
                  change({ roleId: next[0] ?? "" });
                }}>
                {preview.roles.map((entry) => {
                  const selected = entry.id === roleId;
                  return <ToggleGroupItem key={entry.id} value={entry.id} aria-label={entry.name} aria-describedby={`${tileNote}-${entry.id}`} data-slot="role-tile"
                    className="h-11 min-w-[120px] flex-1 justify-start gap-2 border px-2"
                    style={entry.colour ? {
                      backgroundColor: `color-mix(in srgb, ${entry.colour} ${selected ? 14 : 8}%, transparent)`,
                      borderColor: selected ? `color-mix(in srgb, ${entry.colour} 60%, transparent)` : undefined,
                    } : undefined}>
                    <span data-slot="role-swatch" aria-hidden className="size-3 flex-none rounded-sm" style={{ backgroundColor: entry.colour }} />
                    {entry.glyph !== null && <RoleIcon role={entry.glyph} colour={entry.colour} size={14} />}
                    <span className="flex min-w-0 flex-col text-left">
                      <span data-slot="role-name" className="overflow-hidden text-xs font-medium text-ellipsis whitespace-nowrap" title={entry.name}>{entry.name}</span>
                      {/* The tile's description, so a screen reader hears the level beside the name. */}
                      <span id={`${tileNote}-${entry.id}`} className="overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground">{[MODE_WORD[entry.default_mode], levelWord(entry.permission)].filter(Boolean).join(" · ")}</span>
                    </span>
                  </ToggleGroupItem>;
                })}
              </ToggleGroup>
            )}
            {!arena && preview.permission_note && <p className="text-xs text-muted-foreground">{preview.permission_note}</p>}
            {!arena && preview.limit_note && <p className="text-xs text-muted-foreground">{preview.limit_note}</p>}
            {/* Spec 038: a name left out of the prompt says why here, before the launch, and the
                Run records it; it does not stop the launch. */}
            {preview.skills.length > 0 && (
              <ul data-testid="launch-skills" className="flex flex-col text-xs text-muted-foreground">
                {preview.skills.map((skill) => (
                  <li key={skill.name}>
                    <span className="font-mono text-foreground">{skill.name}</span>
                    {" · "}
                    {skill.resolved ? t("launch.skills.named") : skill.reason}
                  </li>
                ))}
              </ul>
            )}
          </Choice>
          <Choice caption={t("launchModal.baseBranch")}>
            <Picker label={t("launchModal.baseBranch")} placeholder={t("launchModal.selectABaseBranch")} value={draft.baseBranch ?? preview.base_branch}
              groups={[{ label: t("launchModal.localBranches"), rows: preview.base_choices.map((name) => row(name, name)) }]}
              onChange={(baseBranch) => change({ baseBranch })} />
          </Choice>
          </>}
        </div>
        </div>
        {!arena && <>
        <TextField label={t("launchModal.branch")} value={draft.branch ?? preview.branch} onChange={(branch) => change({ branch })} />
        {/* A Grill and a handoff are this Mac's only, so neither offers a host to be refused. */}
        {!purpose && !there && <Choice caption={t("launchModal.whereItRuns")}>
          <Picker label={t("launchModal.whereItRuns")} placeholder={t("launchModal.thisMachine2")} value={draft.host?.alias ?? HERE}
            groups={[{ label: t("launchModal.thisMachine2"), rows: [row(HERE, t("launchModal.thisMachine2"))] },
              { label: t("launchModal.hostsInYourSshConfig"), rows: hostAliases.map((alias) => row(alias, alias)) }]}
            onChange={(alias) => change({ host: alias === HERE ? undefined : { alias, repo: draft.host?.repo ?? "" } })} />
          {draft.host && <TextField label={t("launchModal.repositoryPathOn", { alias: draft.host.alias })} value={draft.host.repo}
            placeholder="/home/you/project" onChange={(repo) => change({ host: { alias: draft.host!.alias, repo } })} />}
          {draft.host && <p className="text-xs text-muted-foreground">{t("launchModal.nothingIsSentToUntil", { alias: draft.host.alias })}</p>}
        </Choice>}
        </>}
        {!there && <Choice caption={t("launchModal.isolation")}>
          <ToggleGroup aria-label={t("launchModal.isolation")} value={[draft.isolation ?? preview.isolation]} spacing={0}
            className="rounded-lg border bg-muted p-0.5"
            onValueChange={(next) => {
              // A press on the chosen one would empty the group; a choice of one stays chosen.
              const picked = next[0] as api.Isolation | undefined;
              if (picked !== undefined && picked !== (draft.isolation ?? preview.isolation)) change({ isolation: picked });
            }}>
            {preview.isolation_options.map((entry) => (
              // A segment cannot hold a sentence, so an unmet one says "Unavailable" on its
              // face and keeps its own name and its reason for a screen reader.
              <ToggleGroupItem key={entry.value} value={entry.value} size="sm" disabled={Boolean(entry.unmet)}
                aria-label={entry.unmet ? `${entry.label}: ${entry.unmet}` : undefined}
                className="rounded-md px-3 text-xs data-[pressed]:bg-background data-[pressed]:text-foreground">
                {entry.unmet ? t("launchModal.unavailable") : entry.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {unmetReasons(preview.isolation_options).map((line) => (
            // The probe's own reason is said here, once per distinct reason, naming the
            // tiers it holds back.
            <p className="text-xs text-muted-foreground" key={line}>{line}</p>
          ))}
          {preview.isolation_note && <p className="text-xs text-muted-foreground">{preview.isolation_note}</p>}
          {!arena && current && preview.isolation !== "worktree" && preview.mounts.length > 0 && (
            <p data-testid="launch-mounts" className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{t("launchModal.mounts", { mounts: preview.mounts.join("; ") })}</p>
          )}
        </Choice>}
        {!arena && !there && <>
        <Choice caption={t("launchModal.codeGraph")}>
          <label className="flex items-center gap-2 text-xs">
            <Switch checked={Boolean(draft.proofmesh) && preview.proofmesh.available} disabled={!preview.proofmesh.available}
              onCheckedChange={(on) => change({ proofmesh: on })}
              aria-label={t("launchModal.giveThisAgentProofmeshsCode")} />
            <span>{t("launchModal.giveThisAgentProofmeshsCode")}</span>
          </label>
          <p className="text-xs text-muted-foreground">{preview.proofmesh.note}</p>
          {preview.proofmesh.available && <ProofmeshFresh />}
          {preview.proofmesh.adds && (
            <p data-testid="launch-proofmesh-adds" className="font-mono text-xs whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{t("launchModal.adds", { adds: preview.proofmesh.adds })}</p>
          )}
        </Choice>
        </>}
        {!arena && <AgentFacts preview={preview} draft={draft} current={current} />}
        {/* The coordinator's sentence and its warnings, under the runtime line (D:433's
            style): read here, chosen nowhere. */}
        {!arena && !there && <div data-testid="launch-pattern" className="flex flex-col gap-1 font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
          <p>{preview.pattern.sentence}</p>
          {preview.pattern.warnings.map((warning) => <p key={warning}>{warning}</p>)}
        </div>}
        {/* The Role's tools and how this runtime holds them, composed by the host (T021). */}
        {!arena && <p ref={toolsView} data-testid="launch-tools" className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{preview.tools.line}</p>}
        {preview.purpose_note && <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{preview.purpose_note}</p>}
        {current && <div className="flex flex-col gap-2 text-xs">
          <p className="text-muted-foreground">{preview.fetch_note}</p>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [&_dd]:whitespace-pre-wrap [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-muted-foreground">
            <dt>{t("launchModal.baseCommit")}</dt><dd>{preview.base_sha}</dd>
            {!arena && <><dt>{t("launchModal.worktree")}</dt><dd>{preview.worktree}</dd></>}
            {/* A container's are said above, beside the choice that decides them; an arena's, per lane. */}
            {!arena && (preview.isolation === "worktree" || preview.mounts.length === 0) && <>
              <dt>{t("launchModal.mounts2")}</dt><dd>{preview.mounts.length ? preview.mounts.join("\n") : t("launchModal.none")}</dd>
            </>}
            {preview.writes.length > 0 && <><dt>{t("launchModal.writesInTheWorktree")}</dt><dd>{preview.writes.join("\n")}</dd></>}
            {!arena && preview.isolation_detail && detailRows(preview.isolation_detail).map(([term, said]) => (
              <div key={`${term}${said}`} style={{ display: "contents" }}><dt>{term}</dt><dd>{said}</dd></div>
            ))}
            <dt>{t("launchModal.costBasis")}</dt><dd>{preview.cost_basis}</dd><dt>{t("launchModal.mergeApproval")}</dt><dd>{preview.approval_note}</dd></dl>
          {preview.host && <div data-testid="launch-host" className="flex flex-col gap-2">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-muted-foreground">
              <dt>{t("launchModal.host")}</dt><dd>{preview.host.alias}</dd><dt>{t("launchModal.repositoryThere")}</dt><dd>{preview.host.repo}</dd>
              <dt>{t("launchModal.tmuxSession")}</dt><dd>{preview.host.session}</dd><dt>{t("launchModal.commandLine")}</dt><dd className="font-mono">{preview.host.command_line}</dd>
            </dl>
            <ul className="flex flex-col gap-1 text-muted-foreground">
              {preview.host.crosses.map((line) => <li key={line}>{line}</li>)}
            </ul>
            {preview.host.capability.level === "partial" && <p className="text-muted-foreground">{t("launchModal.launchOnAHost", { note: preview.host.capability.note })}</p>}
            {/* Never collapsible: these are the bytes Launch sends, the prompt among them. */}
            <p className="text-muted-foreground">{t("launchModal.scriptSentToShOn", { alias: preview.host.alias })}</p>
            <pre className="font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">{preview.host.stdin}</pre>
          </div>}
          {/* Never collapsible: the text Launch sends is the text on screen. */}
          <p className="text-muted-foreground">{arena ? t("launchModal.promptSentToEveryLane") : t("launchModal.promptSentToTheAgent")}</p>
          <pre ref={promptView} className="font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">{preview.prompt}</pre>
        </div>}
      </>}
    </>}
    </div>
    <div className="flex flex-wrap items-start justify-end gap-2 border-t bg-muted/50 px-4 py-3">
      {promptChanged && current && <Button variant="outline" onClick={() => {
        promptView.current?.scrollIntoView?.({ block: "nearest" });
        setPromptChanged(false);
      }}>{t("launchModal.readTheNewPrompt")}</Button>}
      {!promptChanged && toolsChanged && current && <Button variant="outline" onClick={() => {
        (toolsView.current ?? termsView.current)?.scrollIntoView?.({ block: "nearest" });
        setToolsChanged(false);
      }}>{t("launchModal.readTheNewTools")}</Button>}
      {!promptChanged && !toolsChanged && termsChanged && current && <Button variant="outline" onClick={() => {
        termsView.current?.scrollIntoView?.({ block: "nearest" });
        setTermsChanged(false);
      }}>{t("launchModal.readTheNewRestrictions")}</Button>}
      <Action variant="ghost" onClick={close} reason={launching ? t("launchModal.theLaunchAttemptIsStill") : null}>{t("launchModal.cancel")}</Action>
      {/* Launch creates an isolated attempt after this explicit review; it is not the
          Board's irreversible delete. The primary therefore marks the requested action,
          while Cancel remains the reversible exit. */}
      <Action onClick={() => { void launch(); }} reason={unmet}>{arena ? t("launchModal.launchAgents", { others: others.length + 1 }) : t("launchModal.launchAgent")}</Action>
    </div>
    </DialogContent>
  </Dialog>;
}
