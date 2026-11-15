/**
 * The readouts, and the two controls the status bar carried.
 *
 * The status bar under the terminal well was removed in spec 048's phase 3, and every field
 * it drew went somewhere stated:
 *
 * - The pane's own facts (shell, transport, directory, branch with ahead and behind, the
 *   agent's state, its mode and its isolation, broadcast and a pending key prefix) are in
 *   that pane's header: `PaneHead` in `components/TerminalPane.tsx`, drawn by
 *   `design/tervin/PaneHeader.tsx`, read through `./panefacts.ts`.
 * - "no Blocks" and "Blocks not drawn" are problems, in the sidebar's problem row.
 * - A remote pane's host and whether its session ended are the pane's own strip and the
 *   problem row.
 * - Agents running and waiting are the waiting slot's and the Agents surface's.
 * - The readouts nobody is asked to act on (the two tool versions, the model, the cost, the
 *   disclosure level and the machine load) are [`Readouts`], drawn in the focused pane's
 *   header only while quiet chrome is off. Phase 6 gives them their own switches.
 * - Background tasks, the way back from a reveal and the inspector toggle are at the right
 *   end of the terminal's tab band: [`BackgroundTasks`], [`ReturnLink`], [`InspectorToggle`].
 *
 * Every field is derived on render from the store, and a field with nothing behind it draws
 * no element at all.
 */

import { useEffect, useState } from "react";
import { formatTokens, formatUsd, railCost, withChord } from "../../App";
import * as api from "../../lib/api";
import { Button } from "../../design/glow";
import { disclosureRailLabel, disclosureRailTitle } from "../../lib/disclosure";
import { t } from "../../lib/strings";
import {
  inspectorVisible,
  runningTasks,
  TOO_NARROW_FOR_INSPECTOR,
  useKeymap,
  useWorkspace,
} from "../../lib/store";

/**
 * The readouts for the session in front of you, off by default.
 *
 * The pane's own Thread first, and the focused Thread where the pane runs none: a model and
 * a cost belonging to some other session beside this pane's facts would change subject
 * halfway along the line.
 */
export function Readouts({ paneId }: { paneId: string | null }) {
  const s = useWorkspace();
  const paneThread = (() => {
    const id = paneId ? s.panes[paneId]?.threadId : null;
    return id ? (s.threads[id] ?? null) : null;
  })();
  const thread = paneThread ?? (s.activeThreadId ? (s.threads[s.activeThreadId] ?? null) : null);
  const meta = thread?.info?.metadata;
  // What the session has actually reported spending. Null for a runtime that has reported
  // nothing, which is not the same as free: there is no `$0.00` anywhere here.
  const cost = railCost(thread);

  return (
    <span
      className="row"
      data-testid="readouts"
      style={{
        flex: "0 1 auto",
        minWidth: 0,
        gap: "var(--sp-5)",
        fontVariantNumeric: "tabular-nums",
        color: "var(--terminal-muted)",
        overflow: "hidden",
        whiteSpace: "nowrap",
      }}
    >
      <ToolVersions />

      {meta?.model && (
        <span
          className="truncate"
          data-testid="bar-model"
          title={`The model this session reports using: ${meta.model}`}
        >
          {meta.model}
        </span>
      )}

      {cost && (
        <span
          className="truncate"
          data-testid="bar-cost"
          title={
            cost.breakdown.length > 0
              ? `Reported by this session:\n${cost.breakdown.join("\n")}`
              : [
                  cost.tokens !== null ? `${cost.tokens.toLocaleString()} tokens` : null,
                  cost.usd !== null ? formatUsd(cost.usd) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
          }
        >
          {[
            cost.tokens !== null ? `${formatTokens(cost.tokens)} tok` : null,
            cost.usd !== null ? formatUsd(cost.usd) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      )}

      {/* Drawn for all three levels: the person who needs it is the one who chose Expert
          weeks ago and is now wondering where the explanations went. */}
      <span className="truncate" data-testid="bar-disclosure" title={disclosureRailTitle(s.disclosure)}>
        {disclosureRailLabel(s.disclosure)}
      </span>

      <MachineLoad />
    </span>
  );
}

/**
 * Background work in flight, absent entirely when there is none.
 *
 * One task is named; several are counted and the tooltip lists them. No number beside
 * either: neither producer can be asked partway through, so neither has a total.
 */
export function BackgroundTasks() {
  const s = useWorkspace();
  const tasks = runningTasks(s);
  if (tasks.length === 0) return null;
  const only = tasks.length === 1 ? tasks[0]! : null;
  const phrase = only
    ? only.progress
      ? `${only.title} · ${only.progress.done.toLocaleString()} ${only.progress.unit}`
      : only.title
    : `${tasks.length} background tasks`;
  return (
    <span
      className="meta truncate"
      data-testid="bar-tasks"
      // Tabular, because an index walk redraws this count several times a second and
      // proportional figures would shift the controls beside it on every tick.
      style={{ flex: "0 1 auto", minWidth: 0, fontVariantNumeric: "tabular-nums" }}
      title={[...tasks.map((task) => task.title), t("app.rail.tasks")].join("\n")}
    >
      {phrase}
    </span>
  );
}

/**
 * The runtime and the package manager the design draws at the left of the strip.
 *
 * **Read once, and that is a statement about what a version is rather than a saving.** The
 * two figures beside these are measurements and change while you watch them; a version
 * changes when somebody installs a different one, which they do from a shell in a session
 * this window is not watching. So there is no timer here and no `visibilitychange`
 * listener: one `invoke` when the band mounts, and the host keeps the answer for the life
 * of the process. What invalidates it is restarting Tervin, and the host's cache is
 * deliberate about one case — an answer that says Tervin *could not check* is not kept, so
 * a login-shell probe that timed out during launch is asked again rather than frozen into
 * the band for the session. The band mounts when the Terminal surface is drawn, so coming
 * back to Terminal is when that retry happens.
 *
 * **Nothing at all until the host has answered**, which is the band's rule everywhere: a
 * field holding a dash is a gap in a line read left to right.
 *
 * **Three sentences and never two.** `not installed` is an observation — the login shell
 * answered and neither PATH has this program. `version unknown` is "Tervin could not
 * check", and the reason behind it is in the tooltip: a shell that would not answer, a
 * program that would not answer, or one that answered in a shape that is not a version.
 * Printing the first of those on the evidence of the second is Tervin's own short PATH
 * worded as the user's mistake, which is the defect `tervin_core::binaries` exists to
 * remove.
 *
 * No tone on either absence. A `node` this machine does not have is not a fault Tervin
 * observed, and a band that drew it amber would be Tervin having an opinion about what the
 * user ought to have installed.
 */
function ToolVersions() {
  const [chain, setChain] = useState<api.Toolchain | null>(null);

  useEffect(() => {
    let live = true;
    api
      .toolchain()
      .then((next) => {
        if (live) setChain(next);
      })
      .catch((e: unknown) => {
        // The IPC boundary itself, not a refusal from the host. It is still an answer
        // Tervin does not have, so it lands in the arm that says so rather than leaving
        // the two fields absent as though nothing had been asked.
        if (live) setChain(unreadable(e));
      });
    return () => {
      live = false;
    };
  }, []);

  if (!chain) return null;

  const node = toolField("node", chain.node);
  const pnpm = toolField("pnpm", chain.pnpm);

  return (
    <>
      {/* Written out rather than drawn from a list, because `design/columns.test.ts`
          finds this band's fields by reading this file for a literal `data-testid="bar-…"`
          and holds each one it finds to truncating with a title. Two fields drawn by one
          component from a prop are invisible to that scan — which is the arrangement the
          two load figures are stuck with and have to assert for themselves. These two are
          not stuck with it. */}
      <span
        className="truncate"
        data-testid="bar-node"
        style={node.figure ? { flex: "none" } : undefined}
        title={node.title}
      >
        {node.text}
      </span>
      <span
        className="truncate"
        data-testid="bar-pnpm"
        style={pnpm.figure ? { flex: "none" } : undefined}
        title={pnpm.title}
      >
        {pnpm.text}
      </span>
    </>
  );
}

/**
 * One version field: what it says, what its tooltip says, and whether it may shrink.
 *
 * **`figure` is the elision decision and it turns on the state, not on the field.** A
 * version is a measurement in the sense that matters here: `node v22…` could be 22.11.0 or
 * 22.9.1 and the reader has no way to tell, which is exactly the defect
 * `a_resting_figure_holds_its_width_so_a_measurement_is_never_ellipsed` was written for one
 * field along. So a field carrying a version holds its width and the prose beside it
 * shrinks first. A field carrying a *sentence* — not installed, version unknown — is prose
 * itself, and an ellipsis through prose still reads as prose, so it takes the shrink like
 * every other slot. `.truncate` stays on the element either way, and the whole value is in
 * the `title` either way.
 *
 * The version text is the program's own, unaltered: `node --version` prints `v22.11.0` and
 * `pnpm --version` prints `10.32.1`, and the `v` on one and not the other is theirs. A
 * band that normalised it would be inventing a version string rather than reporting one.
 */
function toolField(
  name: string,
  tool: api.ToolVersion,
): { text: string; title: string; figure: boolean } {
  switch (tool.state) {
    case "version":
      return { text: `${name} ${tool.text}`, title: tool.note, figure: true };
    case "not_installed":
      return { text: `${name} not installed`, title: tool.reason, figure: false };
    case "unknown":
      // Not "not installed", and not a blank. The word is about the *version* because
      // that is the thing Tervin does not have; whether the program is there is a
      // separate question and the tooltip is where its answer is.
      return { text: `${name} version unknown`, title: tool.reason, figure: false };
    default:
      // **Unreachable by the type and reachable in fact, which is why it is here.** The
      // union above is written by hand and the host's enum is written in Rust; nothing
      // compiles the two against each other, so a renamed variant or a fourth arm arrives
      // here as a shape this function has never seen. Without this the switch falls out
      // returning `undefined`, `.figure` throws inside render, and a status field takes
      // the band down with it.
      //
      // "Do not drop what you cannot classify": the honest sentence for a payload the
      // interface cannot read is that the version is unknown, and the raw payload goes in
      // the tooltip so whoever looks can see what actually arrived.
      return {
        text: `${name} version unknown`,
        title: `Tervin's interface does not recognise what the host said about \`${name}\`, so it cannot report a version. The host sent: ${JSON.stringify(tool)}`,
        figure: false,
      };
  }
}

/** What a failed `invoke` says, in the shape an answer from the host arrives in. */
function unreadable(e: unknown): api.Toolchain {
  const reason = `Tervin could not ask this machine which versions are installed: ${
    e instanceof Error ? e.message : String(e)
  }`;
  return { node: { state: "unknown", reason }, pnpm: { state: "unknown", reason } };
}

/**
 * How often the machine is asked what it is doing.
 *
 * The design updates these two each second. A reading is two subprocesses on the host —
 * `ps` over the whole process table and `vm_stat` — measured at 27ms together on a
 * ten-core machine, so a reading a second is a continuous 2.7% of one core spent
 * measuring, which is a status bar that moves the number it reports. At five seconds
 * that cost is a twentieth of it.
 *
 * Five rather than two for a reason that is about the figure and not only about the
 * cost: `ps` reports a decaying average over up to a minute of real time, so asking
 * faster redraws an estimate that has not finished moving. Five seconds is inside the
 * time a person spends noticing a build has gone slow and outside the time the
 * underlying average takes to answer at all.
 */
export const MACHINE_POLL_MS = 5000;

/**
 * The two figures the design draws at the right of the strip, and the claim each one
 * expands into.
 *
 * **A share is an attribution, and Tervin may only make the one it observed.** The host
 * walks the process tree down from this window, so what is counted is every pane this
 * window opened and every agent started in one; where that walk can have missed
 * something — panes held by a daemon, a line of `ps` that could not be read — the host
 * says so and this says "at least" instead of stating a total. Where nothing Tervin
 * started is running there is no share element at all, because `0%` reads as a
 * measurement of something that is there.
 *
 * **It draws nothing at all until the first reading arrives**, which is the band's rule
 * everywhere else: a slot holding `—` is a gap in a line read left to right, and a slot
 * holding the last figure it had is a measurement of a moment that has passed.
 *
 * Mounted from inside the band, which is drawn under the Terminal well and nowhere else,
 * so the timer exists exactly while the figures are on screen. It stops again while the
 * window is hidden: a window behind another one is a window nobody is reading this line
 * in, and the reading would still cost what it costs.
 *
 * No colour on either figure, where the design draws one cyan and one violet. Accent as
 * text has one exception in this product and it is a file path; two numbers that are the
 * same kind of fact as the rest of the line are drawn the same way as the rest of the
 * line.
 */
function MachineLoad() {
  const [load, setLoad] = useState<api.SystemLoad | null>(null);
  // Hover expands both, as the design's own strip does. Scoped to the pair rather than
  // to the whole band: the band is a line somebody crosses with the pointer on the way
  // to the inspector button, and text that grows under a moving pointer moves the thing
  // being aimed at.
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setInterval> | undefined;

    function readNow() {
      api
        .systemLoad()
        .then((next) => {
          if (live) setLoad(next);
        })
        .catch((e: unknown) => {
          // Not a refusal from the platform — this is the IPC boundary itself failing,
          // which is a different sentence and still a sentence. The last figure is
          // dropped rather than left on screen: it was true five seconds ago and says
          // nothing about now.
          if (live) setLoad(unreachable(e));
        });
    }

    function start() {
      if (timer !== undefined) return;
      readNow();
      timer = setInterval(readNow, MACHINE_POLL_MS);
    }
    function stop() {
      if (timer === undefined) return;
      clearInterval(timer);
      timer = undefined;
    }

    // Read on the way back rather than waiting out the interval, so a window brought
    // forward does not show a figure taken before it was hidden.
    const onVisibility = () => (document.hidden ? stop() : start());
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      live = false;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (!load) return null;

  // Both halves refuse together whenever it is the process table that failed, which is
  // every refusal the host has today. One sentence then, rather than the same sentence
  // twice in a line that is one line.
  if (
    load.cpu.state === "refused" &&
    load.memory.state === "refused" &&
    load.cpu.reason === load.memory.reason
  ) {
    return (
      <span className="truncate" data-testid="bar-load-refused" title={load.cpu.reason}>
        {load.cpu.reason}
      </span>
    );
  }

  return (
    // No test id of its own, and that is a rule rather than an omission:
    // `design/columns.test.ts` reads this file for `bar-*` ids and holds each of them to
    // truncating with a `title`, because each of them is a field. This is not a field, it
    // is where the pointer is noticed, and the two fields inside it carry both.
    <span
      style={{
        display: "flex",
        // The band's own gap, so the pair reads as two fields of it rather than as a
        // group that was added later.
        gap: "var(--sp-7)",
        minWidth: 0,
        // **The group holds its width exactly while the figures inside it do.**
        //
        // This used to shrink unconditionally, with the reason "otherwise the pair refuses
        // to shrink and the fields to its left are the ones the ellipsis reaches first" —
        // which had the rule backwards and was invisible until the band ran out of room.
        // The two `Figure`s are `flex: none` at rest; a parent that shrinks below them does
        // not ellipse them, it lets them *overflow it*, and what they overflow into is the
        // inspector button. Photographed at 1440 with both side columns open, the band is
        // 708px: this box was squeezed to 82.8px for 112.6px of content and `RAM 64%` was
        // drawn from 546.9 to 595.2, under a button starting at 581.4.
        //
        // So at rest the group is as rigid as its contents and the prose beside it gives
        // way, which is the same sentence `Figure` already carries. Expanded it is prose
        // itself — "34%, Tervin at least 8% of 34%" — and shrinks like everything else.
        flex: expanded ? undefined : "none",
      }}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
    >
      <Figure label="CPU" testId="bar-cpu" reading={load.cpu} expanded={expanded} kind="cpu" />
      <Figure label="RAM" testId="bar-ram" reading={load.memory} expanded={expanded} kind="memory" />
    </span>
  );
}

/** What a failed `invoke` says, in the shape a refusal from the host arrives in. */
function unreachable(e: unknown): api.SystemLoad {
  const reason = `Tervin could not ask this machine for its load: ${
    e instanceof Error ? e.message : String(e)
  }`;
  return { cpu: { state: "refused", reason }, memory: { state: "refused", reason } };
}

/** The machine's own figure, in whole percent, which is what the design draws. */
function machinePercent(value: number): string {
  return `${Math.round(value)}%`;
}

/**
 * A share, which is printed to two places while it is below one percent.
 *
 * The honesty rule decides the exception rather than the design: a shell pane sitting at
 * a hundredth of a core is a process that is running, and rounding it to `0%` is the
 * zero an absent share exists to avoid, one field along.
 */
function sharePercent(value: number): string {
  if (value >= 1) return `${Math.round(value)}%`;
  return `${value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}%`;
}

/**
 * One figure: the machine's, and on hover what part of it Tervin started.
 *
 * The expansion is the design's sentence — `34%, agents 8% of 34%` — with the subject
 * corrected to what is actually counted. The set is every process this window started,
 * which is its panes and whatever is running in them, so "agents" would be a claim about
 * a `vim` as much as about a Claude. "at least" is the floor and is never printed for a
 * walk that found everything.
 *
 * **Its test id is a prop, so `design/columns.test.ts` does not see these two fields.**
 * That scan reads this file for a literal `data-testid="bar-…"` and holds each one it
 * finds to truncating with a title; two fields drawn by one component are written once
 * and are invisible to it. The rule still applies and is asserted instead by
 * `both_figures_truncate_and_keep_the_whole_claim_reachable` in `statusbar.dom.test.tsx`,
 * over the rendered band rather than over the source.
 */
function Figure({
  label,
  testId,
  reading,
  expanded,
  kind,
}: {
  label: string;
  testId: string;
  reading: api.LoadReading;
  expanded: boolean;
  kind: "cpu" | "memory";
}) {
  if (reading.state === "refused") {
    return (
      <span className="truncate" data-testid={testId} title={reading.reason}>
        {reading.reason}
      </span>
    );
  }

  const machine = machinePercent(reading.percent);
  const share = reading.share;
  const mine = share ? sharePercent(share.percent) : null;
  const words =
    share && mine
      ? `${label} ${machine}, Tervin ${share.floor ? "at least " : ""}${mine} of ${machine}`
      : `${label} ${machine}`;

  const measures =
    kind === "cpu"
      ? `${machine} of this machine's processors are in use.`
      : `${machine} of this machine's memory is in use: active, wired and compressed.`;
  // The denominator is written out here as well as in the expansion, because the
  // expansion is the field that truncates: "34%, Tervin 8%…" at a narrow window would
  // have dropped the "of 34%", which is the part that makes the share a claim rather
  // than a number.
  const counted = `${share?.processes} ${share?.processes === 1 ? "process" : "processes"}`;
  const attributed =
    share && mine
      ? kind === "cpu"
        ? `${mine} of that ${machine} is the ${counted} Tervin started: this window's panes and whatever is running in them. Tervin's own window is not among them.`
        : `${mine} of that ${machine} is the resident memory of the ${counted} Tervin started. Resident memory counts a page in every process that has it mapped, so what those processes share is counted more than once.`
      : "Nothing Tervin started is running, so none of this figure is Tervin's.";

  return (
    <span
      className="truncate"
      data-testid={testId}
      // **At rest this figure does not shrink, and that is the honesty rule pointed at a
      // measurement.** Every slot in this band is `.truncate`, which is right for a path
      // or a mode name — an ellipsis through prose still reads as prose. A measurement
      // ellipsed is not a shortened measurement, it is a different number: photographed at
      // 1440 with both side columns open, these two read `CPU 5…` and `RAM 7…`, which
      // could be five per cent or fifty and gives the reader no way to tell. `CPU 34%` is
      // seven characters and the band can always afford them; the prose beside it shrinks
      // first, which is what `flex: none` here arranges.
      //
      // Expanded it takes the shrink like everything else, because then it *is* prose —
      // "34%, Tervin at least 8% of 34%" — and `.truncate` stays on the element so the
      // band's rule still holds over it. The whole claim is in the title either way.
      style={expanded ? undefined : { flex: "none" }}
      // The whole claim, always, whether or not the figure is expanded: the expansion is
      // a pointer gesture and this line is read by people and by screen readers who are
      // making no gesture at all.
      title={[measures, attributed, share?.floor].filter(Boolean).join("\n")}
    >
      {expanded ? words : `${label} ${machine}`}
    </span>
  );
}

/**
 * The way back to wherever a reveal came from.
 *
 * **It replaces the route out rather than joining it.** After crossing from a Thread you are
 * standing on that Thread's own pane, so an `Open the Thread` beside a `Back to …` would be
 * two controls with one destination and only one of them says where you came from. The
 * store's `returnPlace` is written by a reveal and cleared by the user moving of their own
 * accord, so this is drawn exactly while a way back is a true offer; `ThreadPanel` draws the
 * other end.
 */
export function ReturnLink() {
  const s = useWorkspace();
  // The terminal's band stays mounted, hidden, behind every other surface; the way back
  // belongs to the surface in front, which draws its own (`thread-return`).
  if (!s.returnPlace || s.surface !== "terminal") return null;

  return (
    <Button
      variant="ghost"
      size="band"
      testId="bar-return"
      onClick={() => s.returnFromReveal()}
      // "the surface, the Thread and the pane you came from" rather than "that were in front
      // of you before you came here": the three things restored are the claim.
      title={t("app.rail.back")}
    >
      {s.returnPlace.label}
    </Button>
  );
}

/**
 * The band's third control, and the context inspector's only on-screen affordance.
 *
 * **The band draws up to three controls and every other field in it is text.** This one is
 * always there; `ThreadState` above becomes a button exactly while the focused pane is
 * running a Thread the window still holds, and `ReturnLink` is drawn exactly while a reveal
 * left somewhere to return to. All three are conditions about what the store has, so the
 * ordinary band under a shell pane is this button and a line of facts. A field that is a
 * fact stays a `<span>`, because a fact you can press is a fact that looks like it does
 * something.
 *
 * The inspector shipped reachable by `⌘B` and by one row of the palette: a chord a
 * first-run user has not been told, and a list they have to know to open.
 *
 * **Labelled with what pressing it does, never with the state it is in.** A control
 * reading `inspector` beside an inspector that is already open reads as a label for the
 * column rather than as a way to close it. `aria-pressed` carries the state for anything
 * that cannot see the column itself.
 *
 * **It says why before it is pressed, not only after.** `toggleInspector` refuses below
 * the width threshold and pushes the sentence to the notices; the same sentence is this
 * button's tooltip in that state, from the same constant. A control that changes its
 * label and does nothing is a defect, and the reason has to be readable before someone
 * spends a click finding out. Left enabled rather than disabled, because the store is
 * what explains and a disabled control explains nothing to the person who wanted to know
 * why.
 *
 * **One refusal here where the rail had two.** `toggleInspector` also refuses on the
 * Agents surface, where the inspector would be the same Thread twice. That state has no
 * site on this band: the band is drawn under the Terminal well and the Agents surface has
 * no terminal well, so a branch for it would be a sentence that can never be read.
 *
 * The Glow ghost button at the `band` rung, which is the library's 28px control and arrived
 * for this band. It was `.btn btn-xs` for one task, because the smallest Glow rung was
 * `inline` at 32 and a 32px control in a 28px band with `overflow: hidden` is clipped top
 * and bottom; the rung is on the scale, so what changed is that the library has it rather
 * than that the band grew.
 */
export function InspectorToggle({ keymap }: { keymap: ReturnType<typeof useKeymap> }) {
  const s = useWorkspace();
  const visible = inspectorVisible(s);
  const refusal = s.inspectorForceClosed ? TOO_NARROW_FOR_INSPECTOR : null;

  // Whether this control has been pressed while it could not act.
  //
  // The reason is reachable two other ways and neither is the moment it is wanted. The
  // `title` needs a hover, which is a pointer resting on a control the reader has already
  // decided to press, and `toggleInspector` pushes a notice, which is a row somewhere
  // else that a busy session may have scrolled or that the reader may already have
  // cleared.
  //
  // So the reason also lands beside the control, on the press, and stays while the
  // refusal holds. Not shown before the press: a sentence under an ordinary-looking
  // button is furniture, and the control is correct to be pressable, since it is `⌘B`'s
  // own affordance and the store is what explains.
  const [askedAndRefused, setAskedAndRefused] = useState(false);
  // The condition can end without another press, because the window widens, and a
  // sentence outliving its reason is the defect one level along.
  useEffect(() => {
    if (!refusal) setAskedAndRefused(false);
  }, [refusal]);

  // Drawn with the Terminal surface only: the band it sits in stays mounted, hidden, while
  // another surface is in front, and Agents has no inspector to toggle.
  if (s.surface !== "terminal") return null;

  return (
    <>
      <Button
        variant="ghost"
        size="band"
        testId="bar-inspector"
        pressed={visible}
        title={refusal ?? withChord(keymap, "The context inspector", "inspector.toggle")}
        // Announced to a screen reader as the control's own description, so the reason
        // arrives with the control rather than as a row somewhere else on the page.
        describedBy={askedAndRefused ? "bar-inspector-refusal" : undefined}
        onClick={() => {
          if (refusal) setAskedAndRefused(true);
          s.toggleInspector();
        }}
      >
        {visible ? "hide inspector" : "show inspector"}
      </Button>
      {askedAndRefused && refusal && (
        <span
          id="bar-inspector-refusal"
          className="meta selectable"
          data-testid="bar-inspector-refusal"
          // `role="status"` rather than `alert`: this is the answer to something the
          // reader just did, not an interruption.
          role="status"
        >
          {refusal}
        </span>
      )}
    </>
  );
}
