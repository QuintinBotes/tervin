/**
 * The agents: their profiles, what was discovered on this machine, and the bridge that
 * carries a runtime's events.
 *
 * Drawn under Agent tools, beside Model providers (spec 009, `providers.tsx`), which holds
 * the model endpoints, Look again and Add a model endpoint; what is here is the agents
 * Tervin has observed, which is a different claim and is why the two are not one group.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AcpRegistry, ChosenEntry, lineFor, nameOf, wordsOf, type Chosen } from "./acpregistry";
import { CLIP, ITEM, LIST, LabelledInput, Mark, NOTE } from "./bodyparts";
import { KeepRunningGroup } from "./keeprunning";
import { McpServersGroup } from "./mcpservers";
import { SecretAddressGroup } from "./secretaddress";
import { ProjectInstructions } from "../../components/ProjectInstructions";
import { t } from "../../lib/strings";
import { tierLabel, tierRung } from "../../lib/threadstate";
import { addedProfileId, profileRows, runnerName, runnerOf, shadowedProfileNote } from "../../lib/profiles";
import { ChoiceRow, Group, NAME_COLUMN, SHELL_COLUMN, SettingRow, SwitchRow } from "./controls";
import { capabilityNote, discoveryKey } from "./useSettings";

/** The dot's word for a discovered row, from the pair and never from one field alone. */
function dotLabel(d: api.Discovery, runner: string | null): string {
  if (d.presence.kind === "unproven") return t("settings.discovered.unproven");
  if (d.presence.kind === "absent") return t("settings.discovered.notFound");
  if (runner && d.available) return t("settings.discovered.runnerFound", { runner });
  return d.available ? t("settings.discovered.found") : t("settings.discovered.foundNotReady");
}

function dotTitle(d: api.Discovery, runner: string | null): string {
  if (d.presence.kind === "unproven") return `${t("settings.discovered.unproven")}: ${d.presence.reason}`;
  if (runner && d.presence.kind === "absent") return t("settings.discovered.runnerAbsent.why", { runner, name: d.display_name });
  if (d.presence.kind === "absent") return `Tervin did not find ${d.display_name}. The note below says how to install it.`;
  if (runner && d.available) return t("settings.discovered.runnerFound.why", { runner, name: d.display_name });
  return d.available
    ? `Tervin found ${d.display_name} ready to start. Discovery runs no turn, so that is not proof it works.`
    : `Tervin found ${d.display_name}, and it is not ready. The note below says why.`;
}

/** `HH:MM` in this machine's time zone; the full stamp is the note's title. */
function clockTime(stamp: string): string {
  const at = new Date(stamp);
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

/** The `cb` Tervin asks for a phase (spec 022 FR-008), read again with every look at the machine. */
function BreakerRow() {
  const [found, setFound] = useState<api.BreakerFound | null>(null);
  useEffect(() => {
    let live = true;
    api.circuitBreakerFound().then(
      (answer) => { if (live) setFound(answer); },
      (error: unknown) => { if (live) setFound({ path: null, version: null, problem: describeError(error) }); },
    );
    return () => { live = false; };
  }, []);
  if (!found) return null;
  const word = found.path ? t("settings.discovered.found") : t("settings.breaker.none");
  return (
    <div className={LIST} data-testid="settings-breaker">
      <div className="px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Mark on={found.path !== null} yes={word} no={word} title={found.path ?? found.problem ?? word} />
          <span className={`${CLIP} flex-none`} style={{ width: NAME_COLUMN }}>circuit-breaker (cb)</span>
          <span className={`${NOTE} tabular-nums`}>{found.version ?? ""}</span>
        </div>
        {[found.path, found.problem, t("settings.breaker.link"), t("settings.breaker.evals")].map((note) => note && (
          <div key={note} className={`${NOTE} mt-0.5 pl-6`}>{note}</div>
        ))}
      </div>
    </div>
  );
}

/**
 * How often the routing row asks again, in milliseconds. Asked and not told: a deleted file, a
 * save in another window and a file put back as it was all change the answer, and the watcher
 * sends no event for any of them. Two seconds is soon enough for a person looking back from
 * their editor, and each answer is one small file read, made only while the row is drawn.
 */
const ROUTING_REREAD_MS = 2000;

/**
 * The person's routing rules (spec 002 T025): what is loaded and what is wrong with the file,
 * drawn from one answer. Read here and not from the store, because a refused save changes
 * nothing the store holds and is exactly when the count alone would mislead.
 */
function RoutingRules() {
  const agents = useWorkspace((s) => s.agents);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const [read, setRead] = useState<api.AgentsOverview | null>(null);
  /** The path the host last asked about, so a second press answers that question only. */
  const asked = useRef<string | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    // Each read starts after the last one answered, so none can land out of order. A failed one
    // draws no row rather than the last, which may no longer be true.
    const again = () =>
      void api
        .agentsOverview()
        .catch(() => null)
        .then((got) => {
          if (!live) return;
          setRead(got);
          timer = setTimeout(again, ROUTING_REREAD_MS);
        });
    again();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [agents]);
  const routing = read?.routing;
  if (!read || !routing) return null;
  const facts = [
    t("settings.routing.rules", { n: routing.rules }),
    ...(routing.off > 0 ? [t("settings.routing.off", { n: routing.off })] : []),
    ...(routing.default_runtime
      ? [t("settings.routing.default", { runtime: routing.default_runtime })]
      : []),
  ].join(", ");
  // The file can be a link to somewhere else, which only the host can see, so it is asked first.
  const open = async () => {
    try {
      const outcome = await api.openPath(asked.current ?? read.profiles_path, asked.current !== null);
      asked.current = outcome.kind === "needs_confirmation" ? outcome.path : null;
      if (outcome.kind === "needs_confirmation")
        pushNotice(t("settings.routing.outside", { reason: outcome.reason, path: outcome.path }));
    } catch (e) {
      asked.current = null;
      pushNotice(describeError(e));
    }
  };
  return (
    <div data-testid="settings-routing-rules">
      <SettingRow
        label={t("settings.label.routingRules")}
        why={`${read.profiles_path}: ${facts}`}
      >
        <Button variant="outline" size="sm" onClick={() => void open()}>
          {t("settings.routing.open")}
        </Button>
      </SettingRow>
      {routing.problem && (
        <p className="m-0 pb-3 text-xs text-pretty text-destructive select-text">
          {t("settings.routing.refused", { problem: routing.problem })}
        </p>
      )}
    </div>
  );
}

export function AgentsSection() {
  const s = useWorkspace();
  const agents = s.agents;
  // Arrives after the profiles above, and may never arrive at all. Everything read
  // from it therefore has to render sensibly while it is still null.
  const discovery = s.agentsDiscovery;
  // A model endpoint is drawn under Model providers' Local row (spec 009); this list keeps
  // the agents, so one probe is not reported in two places.
  const profiles = agents?.profiles ?? [];
  const agentRows = (discovery?.discovered ?? []).filter((d) => !d.endpoint);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Group
        label={t("settings.label.projectInstructions")}
        // The worked case for the right-hand column, which is that the same CLAUDE.md is in force for
        // Claude Code and ignored by Codex, so an undifferentiated list would let a
        // reader believe a file is governing an agent that has never seen it, is why
        // that column exists. The column itself is the argument, per file and per
        // runtime, and it is on screen beside every row.
        hint={t("settings.projectInstructions.hint")}
      >
        <ProjectInstructions />
      </Group>

      <Group
        label={t("settings.label.agentProfiles")}
        // Why aliases cannot be used, which is that Tervin launches agents as direct child processes
        // so their environment is set explicitly rather than inherited from a shell, is
        // the mechanism the two facts after it follow from. Both facts stay: the limit,
        // and that an ambient CLAUDE_CONFIG_DIR is cleared, which is what makes "fully
        // determines" true rather than a hope.
        hint={t("settings.agentProfiles.hint")}
      >
        {(agents?.profiles ?? []).length > 0 && (
          <div className={LIST}>
            {/* `profileRows` and not the list itself, for the reason written where it is
                defined: `agents.toml` is hand-editable and watched, so it can arrive with
                `[[profile]]` twice under one id, and a key that is only the id makes React
                draw one of the two rows and silently drop the other. This is the panel
                that names the file and says an edit that does not parse is reported. This is the
                one place a user comes to when their profiles are wrong, so it is the
                last place that may hide a row.

                The radio is the half that is this panel's alone. Two of them under one
                `name` with the same `checked` is a group with two selected members, and
                pressing the second would save a default that resolves back to the first:
                the setting would read as applied and nothing would have changed. */}
            {profileRows(agents!.profiles).map(({ profile: p, key, shadowed }) => (
              <div key={key} className={ITEM}>
                <input
                  type="radio"
                  name="default-profile"
                  disabled={shadowed}
                  // Never the checked one: the default resolves to the first profile under
                  // this id, which is the row above.
                  checked={!shadowed && agents?.default_profile === p.id}
                  onChange={() =>
                    void api
                      .agentsSaveProfiles(agents?.profiles ?? [], p.id)
                      .then(() => s.refreshAgents())
                      .catch((e) => s.pushNotice(describeError(e)))
                  }
                  aria-describedby={shadowed ? `shadowed-${key}` : undefined}
                  title={
                    shadowed
                      ? shadowedProfileNote(p.id, agents?.profiles_path)
                      : t("settings.title.useAsDefault")
                  }
                />
                {/* Truncated with the whole name in a `title`, because a profile is
                    named by whoever wrote `agents.toml`: no width is safe, and without
                    this a long name drew across the environment beside it. */}
                <span className={`${CLIP} flex-none`} title={p.name} style={{ width: NAME_COLUMN }}>
                  {p.name}
                </span>
                <code className={`${CLIP} min-h-0 flex-1 font-mono text-xs text-muted-foreground`}>
                  {[
                    ...Object.entries(p.env).map(([k, v]) => `${k}=${v}`),
                    // Named, never valued. There is no value to print: it is read from
                    // the environment at launch and is not written to agents.toml.
                    ...(p.secrets_from_env ?? []).map((k) => `${k}=<from environment>`),
                    // An endpoint profile launches no process, so it has neither of the
                    // two above and its `binary` is empty. The address is what it has,
                    // and a row that read only the other two drew a blank line.
                  ].join(" ") || p.binary || p.endpoint || ""}
                </code>
                {agents?.tiers?.[p.runtime_id] && (
                  <Badge variant="outline" title={tierLabel(agents.tiers[p.runtime_id]!)}>
                    {tierRung(agents.tiers[p.runtime_id]!)}
                  </Badge>
                )}
                {/* The reason as text, because the `title` on the refused radio is the
                    weakest of the three indications `docs/INDICATION.md` §5 allows and on
                    a disabled control may be none at all: a browser does not dispatch
                    pointer events to one, so the reader who needs the sentence is the
                    reader who cannot open it. The reason is joined to
                    the control by `aria-describedby`.

                    "duplicate id" leads it and the sentence follows, which is one element
                    rather than two saying the same thing: the two words are what a reader
                    scanning the list stops on, and the rest is what they need once they
                    have. Not a chip, because a config problem is not a state colour. */}
                {shadowed && (
                  <span className={`${NOTE} flex-none`} id={`shadowed-${key}`}>
                    duplicate id: {shadowedProfileNote(p.id, agents?.profiles_path)}
                  </span>
                )}
                {p.sensitive && <Badge variant="outline">shared account</Badge>}
              </div>
            ))}
          </div>
        )}
        {(agents?.profiles ?? []).some((p) => (p.secrets_from_env ?? []).length > 0) && (
          <div className={`${NOTE} mt-2`}>
            A variable shown as <code className="font-mono">&lt;from environment&gt;</code> is read
            from the environment Tervin was launched in; Tervin does not store its value.
            If it is not set there, the Thread does not start and says which is missing.
          </div>
        )}
        <div className={`${NOTE} mt-2`}>
          {/* The real path, from the backend: it differs by platform, and naming the
              wrong one sends the user looking somewhere that does not exist. */}
          Profiles live in <code className="font-mono">{agents?.profiles_path ?? "the Tervin config directory"}</code>,
          and an edit that does not parse is reported with the loaded profiles left in use.
          {" "}
          {/* Said separately because the two files reload differently, and one sentence
              covering both would claim for `mcp.json` something only `agents.toml` does.
              Nothing holds `mcp.json` in memory: every ACP session reads it itself. */}
          MCP servers for ACP agents live in{" "}
          <code className="font-mono">{agents?.mcp_path ?? "mcp.json"}</code>, read by each
          session as it starts.
        </div>
      </Group>

      <McpServersGroup />

      <SecretAddressGroup />

      <KeepRunningGroup />

      <RoutingRules />

      {(discovery?.import_candidates.length ?? 0) > 0 && (
        <Group
          label={t("settings.label.foundOnThisMachine")}
          // "Nothing is adopted automatically" is the claim; what adopting one then
          // decides is what the Add profile button beside each row does.
          hint={t("settings.foundAgents.hint")}
        >
          <div className={LIST}>
            {discovery!.import_candidates.map((c) => (
              <div key={c.profile.id} className={ITEM}>
                <span className={`${CLIP} flex-none`} title={c.profile.name} style={{ width: NAME_COLUMN }}>
                  {c.profile.name}
                </span>
                <span className={`${CLIP} ${NOTE} min-h-0 flex-1`}>{c.source}</span>
                <Button
                  size="sm"
                  onClick={() =>
                    void api
                      .agentsSaveProfiles(
                        [...(agents?.profiles ?? []), c.profile],
                        agents?.default_profile ?? null,
                      )
                      .then(() => s.refreshAgents())
                      .catch((e) => s.pushNotice(describeError(e)))
                  }
                >
                  Add profile
                </Button>
              </div>
            ))}
          </div>
        </Group>
      )}

      <AddAcpAgent />

      {/* Look again and Add a model endpoint are under Model providers' Local row since
          spec 009, with the endpoints themselves; this list keeps the agents. */}

      <Group label={t("settings.label.discoveredRuntimes")} hint={t("settings.discoveredRuntimes.hint")}>
        {/* Said rather than shown as an empty list: "nothing installed" and "not
            finished looking" are different answers, and only one of them is news. */}
        {discovery === null && (
          <div className={`${NOTE} p-2`}>
            Looking for installed agents…
          </div>
        )}
        {agentRows.length > 0 && (
          <div className={LIST}>
            {agentRows.map((d, index) => (
              <div key={discoveryKey(d, index)} className="px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  {/* A bare coloured dot claims whatever the reader takes it to mean, so it
                      is read from the pair and says which answer it is (review-gate C5):
                      `presence` is whether it is there, `available` whether discovery
                      found it ready, and the mark is on only for both. "Found" includes a
                      binary located and never run, so nothing here says it answered, and a
                      row Tervin could not check is never drawn as one with no binary. */}
                  <Mark
                    on={d.available}
                    yes={dotLabel(d, runnerOf(d, profiles))}
                    no={dotLabel(d, runnerOf(d, profiles))}
                    title={dotTitle(d, runnerOf(d, profiles))}
                  />
                  {/* Truncated as well, though the shipped vocabulary fits: the list
                      also holds an ACP agent registered from the form below, whose
                      display name is whatever the user typed. */}
                  <span
                    className={`${CLIP} flex-none`}
                    title={d.display_name}
                    style={{ width: NAME_COLUMN }}
                  >
                    {d.display_name}
                  </span>
                  {/* `npx --version` answers for npx, so its number never stands beside the
                      agent's name alone (spec 033 F9). */}
                  <span className={`${NOTE} tabular-nums`}>
                    {d.version && [runnerOf(d, profiles), d.version].filter(Boolean).join(" ")}
                  </span>
                  <div className="min-h-0 min-w-0 flex-1" />
                  {/* The one capability worth calling out in a list: whether a "Deny"
                      here actually stops anything. Not on a runner's row: what was found
                      there is npx, or its absence, and nothing has seen the agent it would fetch. */}
                  {!runnerOf(d, profiles) && d.capabilities.native_permission_bridge.level === "supported" && (
                    <Badge variant="outline" title={t("settings.title.tervinGates")}>
                      Tervin gates
                    </Badge>
                  )}
                  <Badge variant="outline">{tierLabel(d.capabilities.tier)}</Badge>
                </div>
                {/* The check time is the first note, because it dates every note under
                    it: a stale observation reads exactly like a current one without it.
                    Its title is the full stamp. */}
                {[t("settings.discovered.checked", { time: clockTime(d.checked_at) }), ...d.notes].map((note, line) => (
                  <div
                    key={note}
                    title={line === 0 ? d.checked_at : undefined}
                    className={`${NOTE} mt-0.5 pl-6`}
                  >
                    {note}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        {discovery !== null && <BreakerRow key={discovery.discovered[0]?.checked_at} />}
      </Group>
      {/* What a runtime sent that no adapter could read is counted in Bridge, not here.
          It is a fact about the wire rather than about which agent to run, and 21.8 asked
          for it there, moved rather than copied, because two places counting one query
          is how the one nobody looks at goes stale. */}

      {/* Last in the section, and written down rather than left as an absence.
          `bypassPermissions` is the one setting a reader arrives here already looking for
          (it is Claude Code's own mode name) and finding no row for it reads as a
          version that has not caught up rather than as a decision. The refusal is the
          product's and not one adapter's: `SessionMode::is_bypass` lives beside the type
          in `agent-runtime`, so an agent that reports the mode over ACP gets the same
          answer as the CLI that ships with one.

          Not a control, and never a disabled one. A greyed switch here would say the
          capability exists and is out of reach, which is the opposite of what is true. */}
      <SettingRow
        testId="bypass-permissions-refused"
        label={t("settings.label.bypasspermissions")}
        // Three enforcement facts and no reasoning: what Tervin takes out, that it says
        // so, and that setting it another way is refused. "Under every spelling" keeps
        // `bypass-permissions` and `bypass_all` on screen, because a refusal naming one
        // spelling reads as a refusal a rename gets around. Why they are the same offer
        // is self-evident once both are printed.
        why={t("settings.bypass.why")}
        refused={t("settings.bypass.refused")}
      />
    </div>
  );
}

/**
 * Bridge: what crosses between Tervin and a runtime, and what does not.
 *
 * The design puts this in Settings rather than on the rail, and the v3 palette
 * categorises *"Bridge: adapters and MCP tools"* under Settings alongside Rules. Three
 * specs had been writing exit criteria against a "Bridge panel" that was never built
 * (`03-completion.md`, `11-agent-ux.md`, and the previous spec 15's rail); this tab is
 * what satisfies them, and both facts they were waiting for **moved** here from the
 * sections that were holding them rather than being stated twice.
 *
 * Everything drawn is a count of something that happened. The adapter rows report what
 * each adapter says it can carry, which is a claim by the adapter, so the field says
 * so, and the two lists below are observations: a server a running session named, and
 * a message an adapter could not read. A runtime with none of either shows none, on the
 * rule both moved fields already carried: "0" would claim Tervin has looked at
 * everything that runtime can send, and it only knows that about what it has been sent.
 */
export function BridgeSection() {
  const s = useWorkspace();
  // Arrives after startup and may never arrive at all, so everything read off it has to
  // render sensibly while it is still null, the same contract the Agents section has.
  const discovery = s.agentsDiscovery;
  const profiles = s.agents?.profiles ?? [];
  const env = s.environment;
  const mcpPath = s.agents?.mcp_path ?? null;

  /**
   * MCP servers as sessions reported them, in the order the store holds the Threads.
   *
   * Read off `SessionMetadata` rather than off `mcp.json`, and that is the whole
   * difference between this list and a list of configuration: a server in the file that
   * never started is not on the bridge, and one an ACP agent brought with it is, whether
   * or not Tervin has ever seen the file that names it. `docs/INDICATION.md` records
   * `SessionMetadata.mcp_servers` as arriving and being shown nowhere; this is where it
   * lands.
   */
  const sessions = Object.values(s.threads)
    .map((t) => ({
      threadId: t.id,
      title: t.title,
      runtimeId: t.runtimeId,
      servers: t.info?.metadata.mcp_servers ?? [],
      tools: t.info?.metadata.tools.length ?? 0,
      // Whether the session that reported these is still there. A finished session's
      // servers are a record of what was on the bridge, not of what is, and the row has
      // to be able to say which, the same distinction the Deck draws.
      running: t.info?.running === true,
    }))
    .filter((t) => t.servers.length > 0);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Group label={t("settings.label.whatThisTabReports")}>
        {/* The pinned two-column list from spec 20.9, at the one width the component
            declares. Two standing statements rather than counts, because a count of
            something absent is exactly what the rest of this tab refuses to draw. */}
        <dl className="m-0 grid grid-cols-[118px_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs">
          <div className="contents">
            <dt className="text-muted-foreground">Observed</dt>
            <dd className="m-0">
              The lists below are things that happened, and a runtime with none of either
              is absent rather than shown as zero.
            </dd>
          </div>
          <div className="contents">
            <dt className="text-muted-foreground">MCP</dt>
            <dd className="m-0">
              Supported where a runtime supports it, and required nowhere: Tervin's own
              permission gate, plan and tool events do not travel over MCP.
            </dd>
          </div>
        </dl>
      </Group>

      <ExternalControl />
      <McpServer />
      <KnowledgeServer />
      <PassagesServer />

      <Group
        label={t("settings.label.adapters")}
        // Which lists hold the observations is answered by the lists themselves, two
        // rows down and labelled. What this row cannot lose is the word "declares" made
        // explicit: every other number on this tab is something that happened, and this
        // one is a runtime's own account of itself.
        hint={t("settings.adapters.hint")}
      >
        {/* Said rather than shown as an empty list, in the Agents section's own words:
            "nothing installed" and "not finished looking" are different answers. */}
        {discovery === null && (
          <div className={`${NOTE} p-2`}>
            Looking for installed agents…
          </div>
        )}
        {(discovery?.discovered ?? []).length > 0 && (
          <div className={LIST}>
            {discovery!.discovered.map((d, index) => (
              <div
                key={discoveryKey(d, index)}
                data-testid="bridge-adapter"
                data-runtime-id={d.runtime_id}
                className="px-3 py-2"
              >
                <div className="flex min-w-0 items-baseline gap-2">
                  {/* The same mark and the same four answers the Agents section's list
                      carries, read from the same pair, because nothing else on this row says
                      whether the runtime was found. The row's chip reports the adapter's MCP
                      level, which is a different fact: an adapter can declare `supported`
                      and not be found. */}
                  <Mark
                    on={d.available}
                    yes={dotLabel(d, runnerOf(d, profiles))}
                    no={dotLabel(d, runnerOf(d, profiles))}
                  />
                  {/* Truncated for the reason every name column in this panel is: the list
                      holds an ACP agent registered from the Agents section, whose display
                      name is whatever the user typed. */}
                  <span
                    className={`${CLIP} flex-none`}
                    title={d.display_name}
                    style={{ width: NAME_COLUMN }}
                  >
                    {d.display_name}
                  </span>
                  <Badge variant="outline">MCP {d.capabilities.mcp.level}</Badge>
                  {/* The adapter's own sentence, never one composed here. `partial` carries
                      a note and `unsupported` a reason (the type will not let either exist
                      without one) and `supported` and `unknown` carry neither, so the
                      column is empty rather than filled with a sentence Tervin invented. */}
                  <span className={`${NOTE} min-w-0 flex-1 select-text`}>
                    {capabilityNote(d.capabilities.mcp)}
                  </span>
                </div>
                {/* Whether a held prompt can be answered from a channel outside this window, in
                    the adapter's words (spec 030 US3.4). Drawn under the row as the MCP servers
                    list draws a server, and only where the adapter wrote a sentence. */}
                {capabilityNote(d.capabilities.channel_relay) && (
                  <div className={`${NOTE} mt-0.5 select-text pl-6`}>
                    Channel relay {d.capabilities.channel_relay.level}:{" "}
                    {capabilityNote(d.capabilities.channel_relay)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Group>

      <Group
        label={t("settings.label.mcpServers")}
        // That a session reporting none is absent rather than drawn as zero is one of
        // the two standing statements at the head of this tab, which is where it covers
        // every list below it rather than only this one.
        hint={t("settings.mcpSessions.hint")}
      >
        {sessions.length > 0 && (
          <div className={LIST}>
            {sessions.map((session) => (
              <div key={session.threadId} data-testid="bridge-mcp-session" className="px-3 py-2">
                <div className="flex min-w-0 items-baseline gap-2">
                  {/* The dot the other lists in this panel lead with, carrying the one
                      thing that is observable about the session from here: whether it is
                      still running. It is also what makes the indent under this row the
                      panel's own `--field-detail-indent` rather than a second number. */}
                  {/* The one observable thing about the session from here, and the rest
                      of the row is counts and a runtime id, none of which says whether
                      it is still going. */}
                  <Mark on={session.running} yes="running" no="ended" />
                  <span
                    className={`${CLIP} flex-none`}
                    title={session.title}
                    style={{ width: NAME_COLUMN }}
                  >
                    {session.title}
                  </span>
                  <span className={`${NOTE} flex-none tabular-nums`}>
                    {session.servers.length === 1 ? "1 server" : `${session.servers.length} servers`}
                    {" · "}
                    {/* The session's whole tool list, and named as such. A session does
                        not say which server provided which tool, so splitting the count
                        per server would be Tervin inventing an attribution. */}
                    {session.tools === 1 ? "1 tool in the session" : `${session.tools} tools in the session`}
                  </span>
                  <span className={`${CLIP} ${NOTE} min-h-0 flex-1`} title={session.runtimeId}>
                    {session.runtimeId}
                  </span>
                </div>
                {session.servers.map((server) => (
                  <div
                    key={server.name}
                    data-testid="bridge-mcp-server"
                    className="mt-0.5 flex min-w-0 items-baseline gap-2 pl-6"
                  >
                    {/* Named by whoever wrote the config the session read, so it clips. */}
                    <span
                      className={`${CLIP} ${NOTE} flex-none font-mono`}
                      title={server.name}
                      style={{ width: NAME_COLUMN }}
                    >
                      {server.name}
                    </span>
                    {/* Verbatim, and a word rather than a colour: Tervin has no table of
                        which statuses a runtime can report, so mapping one to green would
                        be a claim about a vocabulary it has not seen. */}
                    <Badge variant="outline">{server.status}</Badge>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        <div className={`${NOTE} mt-2`}>
          {/* Drawn whether or not the list above has anything in it: it is what this tab
              is for, not an apology for an empty list. The path is the backend's, because
              it differs by platform and naming the wrong one sends someone looking in a
              directory that does not exist. */}
          MCP servers for ACP agents are configured in{" "}
          <code className="font-mono">{mcpPath ?? "mcp.json"}</code>, which each session reads
          as it starts; a server appears above once a session has reported it.
        </div>
      </Group>

      {/* The completion degradation, moved here from Shell integration by spec 21.8 and
          not copied. The comment it travelled with is worth keeping: a shell Tervin has
          no driver for is a standing fact about this machine, so it belongs on a surface
          rather than in a message that appears while typing: the backend records the
          same sentence in the notice rail, de-duplicated, and this is the version a user
          who never opens the completion menu can still read. There is no control, because
          there is nothing to do.

          Only the shortfall is drawn. zsh, bash and fish render no field at all: saying
          "supported" because a driver exists would be a capability claimed from
          configuration, and whether a shell has anything registered is only known after
          one has been asked. */}
      {env?.completion && (
        <Group
          label={t("settings.label.completion")}
          // That this is said once here rather than each time the completion menu opens
          // is the argument for the field's existence, which the field's existence makes.
          hint={t("settings.completion.hint")}
        >
          <div className={LIST}>
            <div data-testid="completion-support" className={`${ITEM} items-baseline`}>
              <Mark on={false} yes="supported" no="not supported" />
              {/* The same column the shell-integration rows put a shell name in, which is
                  what `UndrivableShell` in `api.ts` says this half is drawn in: the two
                  halves arrive apart because they are drawn apart. */}
              <span style={{ width: SHELL_COLUMN }} className="flex-none">
                {env.completion.shell}
              </span>
              <span className={`${NOTE} min-w-0 flex-1 select-text`}>{env.completion.reason}</span>
            </div>
          </div>
        </Group>
      )}

      <UnclassifiedRuntimes />
    </div>
  );
}

/**
 * External control: the one control on the Bridge tab, and one switch for two routes.
 *
 * Off by default, and off means no socket rather than a socket that says no. The gate
 * is the point of this surface, so the copy leads with what turning it on exposes and
 * what stands between an outside command and the pane, not with what the feature can
 * do for you.
 *
 * Since slice 34.1d the copy names both ways in. The AppleScript dictionary's two verbs
 * read the same `ctl.enabled` this toggle writes (`ctl::SWITCHED_OFF` is what a script
 * gets back while it is off) and until then this row said "tervin ctl" while `new tab`
 * went through ungated. The three read-only properties are named too, and named as the
 * exception: they answer either way, which is a decision `macos::scripting`'s module doc
 * argues and this sentence is the user's half of.
 *
 * The checkbox is drawn from [`api.CtlStatus.enabled`], the switch itself, which is
 * the row both routes are gated on, and not from `listening`, which is an observation
 * about one of them. Until the dictionary read the same row those two answered the same
 * thing everywhere; now a bind that failed at launch is a state where the switch is on
 * and no socket is bound, and a box drawn from the socket read *off* there while `new
 * tab` still opened a tab. So the tick is the switch, the socket is a line under it, and
 * on-with-no-socket is written out rather than being the absence of a tick.
 */
/** Where the MCP server's switch lives. The host reads the same key. */
export const MCP_SERVER_KEY = "mcp.server_enabled";
/** The second switch: whether that server answers about a project's notes as well. */
export const KNOWLEDGE_KEY = "knowledge.serve_enabled";
/** The third: whether it hands over passages of a project's files. The host reads the same key. */
export const PASSAGES_KEY = "knowledge.passages_enabled";

/**
 * Tervin as an MCP server: the Ledger, handed to an agent that asks.
 *
 * **Its own switch, deliberately not External control's.** Turning on a socket that can
 * type at your prompt and turning on the handing of your command history to an agent are
 * two different decisions, and somebody who made the first must not discover they had
 * made the second. Two rows on one tab rather than one row with two meanings.
 *
 * Off until the host answers, and no control drawn from a guess: the same contract
 * `ExternalControl` above keeps, and for the same reason: a toggle over an unread state
 * claims one.
 */
function McpServer() {
  return (
    <HostSwitch
      settingKey={MCP_SERVER_KEY}
      label={t("settings.label.mcpServer")}
      // A consent surface, so it is trimmed by wording and never by fact. Two sentences
      // went and neither was one: the breakdown of what an agent can ask for, being the
      // command or the refusal, who asked, how it ended, what was stopping it, which
      // "what has run on this machine" already covers, and why this is a separate switch
      // from External control, which is the argument in this component's doc comment for
      // why there are two rows. Everything left is a bound on what turning it on gives
      // away, and `settings.mcpserver.dom.test.tsx` reads four of them back.
      hint={t("settings.mcpServer.hint")}
      switchLabel={t("settings.label.serveTheLedgerOver")}
      testId="mcp-server"
      asking="Asking the host whether the MCP server is on…"
      how={
        <>
          Add <code>tervin mcp</code> as an MCP server in your agent's configuration.
          Nothing listens until an agent starts it: no socket and no port, only that
          process's stdin and stdout.
        </>
      }
    />
  );
}

/** Whether that server hands out a project's notes: a third decision, so a third switch. */
function KnowledgeServer() {
  return (
    <HostSwitch
      settingKey={KNOWLEDGE_KEY}
      label={t("settings.label.knowledge")}
      hint={t("settings.knowledge.hint")}
      switchLabel={t("settings.label.serveKnowledge")}
      testId="mcp-knowledge"
      asking="Asking the host whether project notes are served…"
    />
  );
}

/** Whether that server hands over a project's text: the one route file contents take. */
function PassagesServer() {
  return (
    <HostSwitch
      settingKey={PASSAGES_KEY}
      label={t("settings.label.passages")}
      hint={t("settings.passages.hint")}
      switchLabel={t("settings.label.servePassages")}
      testId="mcp-passages"
      asking="Asking the host whether passages of project files are served…"
    />
  );
}

/** One consent the host reads for every request: off until it answers, and off on a guess. */
function HostSwitch({ settingKey, label, hint, switchLabel, testId, asking, how }: {
  settingKey: string;
  label: string;
  hint: string;
  switchLabel: string;
  testId: string;
  asking: string;
  how?: ReactNode;
}) {
  const [on, setOn] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    api
      .settingsGet(settingKey)
      .then((stored) => setOn(stored === "on"))
      .catch((e) => setProblem(describeError(e)));
  }, [settingKey]);

  async function set(next: boolean) {
    setOn(next);
    try {
      await api.settingsSet(settingKey, next ? "on" : "off");
    } catch (e) {
      // Put back rather than left showing the new state, the reason Touch ID's switch
      // does: the host reads the stored value on every connection, so a switch that
      // stayed on after the write failed would claim a server that is not there.
      setOn(!next);
      useWorkspace.getState().pushNotice(describeError(e));
    }
  }

  return (
    <Group label={label} hint={hint}>
      {problem !== null ? (
        <div className="select-text text-xs text-destructive" data-testid={`${testId}-problem`}>
          {problem}
        </div>
      ) : on === null ? (
        <div className={NOTE}>{asking}</div>
      ) : (
        <div className="flex min-w-0 flex-col gap-1">
          <SwitchRow
            on={on}
            onChange={(next) => void set(next)}
            label={switchLabel}
            testId={`${testId}-toggle`}
          />
          {on && how && (
            <div className={`${NOTE} select-text`} data-testid={`${testId}-how`}>
              {how}
            </div>
          )}
        </div>
      )}
    </Group>
  );
}

function ExternalControl() {
  /** Null until the host answers; no control is drawn from a guess. */
  const [status, setStatus] = useState<api.CtlStatus | null>(null);
  /** Why there is no control, when the status read itself failed. */
  const [problem, setProblem] = useState<string | null>(null);
  // Guarded by a ref rather than by state for StrictMode, the same shape as
  // `UnclassifiedRuntimes` above.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    // A failed read is said where the control would be, not on the rail: the rail is
    // for things that happened, and what happened here is that this field has no
    // answer to draw: a toggle over an unread state would claim one.
    api
      .ctlStatus()
      .then(setStatus)
      .catch((e) => setProblem(describeError(e)));
  }, []);
  // Another window can change the mode; read it again when this one comes forward, so the
  // row never shows a narrower answer than the host gives. A failed re-read keeps the last.
  useEffect(() => {
    const reread = () => void api.ctlStatus().then(setStatus, () => {});
    window.addEventListener("focus", reread);
    return () => window.removeEventListener("focus", reread);
  }, []);

  async function setEnabled(enabled: boolean) {
    try {
      setStatus(await api.ctlSet(enabled));
    } catch (e) {
      useWorkspace.getState().pushNotice(describeError(e));
    }
  }

  async function setTeams(enabled: boolean) {
    try {
      setStatus(await api.agentTeamsSet(enabled));
    } catch (e) {
      useWorkspace.getState().pushNotice(describeError(e));
    }
  }

  // Drawn from what the host reads back, not from the press: the host reads the row on every
  // request, and a row that did not take is the mode it still enforces. A row that did take
  // is drawn even if the read back fails, since the host enforces it from then on.
  async function setMode(mode: api.CtlMode) {
    try {
      await api.settingsSet(api.CTL_MODE_KEY, mode);
      setStatus((was) => (was ? { ...was, mode } : was));
      setStatus(await api.ctlStatus());
    } catch (e) {
      useWorkspace.getState().pushNotice(describeError(e));
    }
  }

  return (
    <Group
      label={t("settings.label.externalControl")}
      // The longest string in this panel and it stays long, because every clause in it is
      // a disclosure rather than an explanation: this is the sentence somebody reads
      // before ticking a box that opens a socket. What a trim could take was the wording:
      // "one switch for both ways in" describes the row's own shape, and the properties
      // no longer need "what a process running as you can already read" spelled out
      // beside "cannot act". Nothing about what the switch exposes has gone, and
      // `settings.bridge.dom.test.tsx` reads the verbs and the properties out of
      // `macos.rs` to make sure a new one cannot leave this copy a member behind.
      hint={t("settings.externalControl.hint")}
    >
      {problem !== null ? (
        // Written out rather than drawn as a toggle that sets nothing, which is the silent
        // disabled control this product refuses.
        <div className="select-text text-xs text-destructive" data-testid="ctl-problem">
          {problem}
        </div>
      ) : status === null ? (
        // No control yet: a checkbox drawn before the answer would claim a state
        // nobody has observed.
        <div className={NOTE}>Asking the host whether external control is on…</div>
      ) : (
        <div className="flex min-w-0 flex-col gap-1">
          <SwitchRow
            on={status.enabled}
            onChange={(v) => void setEnabled(v)}
            label={t("settings.label.allowExternalControl")}
            testId="ctl-toggle"
          />
          {status.listening && status.socket && (
            <div className={`${NOTE} select-text font-mono`} data-testid="ctl-socket">
              {status.socket}
            </div>
          )}
          {status.enabled && !status.listening && (
            // The switch is on and one of its two routes is missing. Said in full,
            // because the reader's next question is what still answers: the verbs do,
            // and a line that named only the absent socket would read as "nothing can
            // reach Tervin" while a script opens tabs.
            <div className="text-xs text-foreground" data-testid="ctl-no-socket">
              No socket is bound, so tervin ctl has nothing to connect to. The two
              AppleScript verbs still answer the programs the choice below admits. Switch
              this off to close them, or off and on again to retry the socket.
            </div>
          )}
          <ChoiceRow
            label={t("settings.label.ctlMode")}
            options={[
              { id: "spawned" as const, label: t("settings.ctlMode.spawned") },
              { id: "same-user" as const, label: t("settings.ctlMode.sameUser") },
            ]}
            value={status.mode}
            onChange={(mode) => void setMode(mode)}
            why={
              status.mode === "same-user"
                ? t("settings.ctlMode.sameUser.why")
                : t("settings.ctlMode.spawned.why")
            }
          />
          <SwitchRow
            on={status.agent_teams.enabled}
            onChange={(v) => void setTeams(v)}
            label={t("settings.label.agentTeams")}
            testId="agent-teams-toggle"
          />
          <div className={NOTE} data-testid="agent-teams-note">
            {t("settings.agentTeams.why")} {capabilityNote(status.agent_teams.level)}
          </div>
          {status.agent_teams.enabled && !status.listening && (
            <div className="text-xs text-foreground" data-testid="agent-teams-needs">
              {t("settings.agentTeams.needs")}
            </div>
          )}
        </div>
      )}
    </Group>
  );
}

/**
 * What each runtime has sent that no adapter could read, counted.
 *
 * `CONTRIBUTING.md` requires an adapter to keep what it cannot classify rather than
 * dropping it, and every adapter does, but a kept event nobody counts is only a
 * slower kind of silence. Subagent `task_progress` sat in that bucket for months:
 * *"the data was never missing, it was in the discard bucket."* This is the number
 * that makes the next one a glance instead of a bug report.
 *
 * Only the shortfall is drawn, for the reason the completion row gives: a runtime with
 * nothing unclassified renders no row, because "0 unclassified" would claim Tervin has
 * looked at everything that runtime sends, and it only knows that about one that has
 * sent something.
 *
 * Drawn in Bridge, which is where `21-new-surfaces.md` 21.8 puts a runtime diagnostic.
 * It moved there from the Agents section rather than being added a second time, because two
 * places counting the same thing is how one of them goes stale, and `11-agent-ux.md`'s
 * exit criterion, written against a "Bridge panel" that was never built, is met by the
 * tab.
 */
function UnclassifiedRuntimes() {
  const rows = useWorkspace((s) => s.agentsUnclassified);
  // Asked on mount rather than at startup: this number changes while the app runs, and
  // startup's copy would be however many events old the session is. Guarded by a ref
  // rather than by state because StrictMode runs effect → cleanup → effect inside one
  // commit, and a state flag still reads its old value there.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void useWorkspace.getState().refreshAgentsUnclassified();
  }, []);

  // Null is "not counted yet" and empty is "nothing was dropped". Neither is worth a
  // row, and the second is worth no sentence either: it is the ordinary case.
  if (!rows || rows.length === 0) return null;

  return (
    <Group
      label={t("settings.label.unclassified")}
      // What a growing number usually means, that a runtime changed its output format,
      // is a diagnosis, and the Show message button hands over the evidence to make it
      // with. The two facts that stay are the ones the honesty rule turns on: nothing was
      // dropped, and what is stored is what arrived rather than Tervin's reading of it.
      hint={t("settings.unclassified.hint")}
    >
      <div className={LIST}>
        {rows.map((row) => (
          <UnclassifiedRow key={row.runtime_id} row={row} />
        ))}
      </div>
    </Group>
  );
}

/** One runtime's count, with the newest message it sent readable underneath. */
function UnclassifiedRow({ row }: { row: api.UnclassifiedRuntime }) {
  const [shown, setShown] = useState(false);
  /** Undefined until asked; null when the store holds nothing under the pointer. */
  const [body, setBody] = useState<string | null | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);

  async function toggle() {
    if (shown) {
      setShown(false);
      return;
    }
    setShown(true);
    // Fetched once. The stored body cannot change, because `raw_payloads` is keyed on a
    // pointer that belongs to a single event, so a second read would only be a
    // second chance to fail.
    if (body !== undefined || !row.raw_pointer) return;
    try {
      setBody(await api.eventRawPayload(row.raw_pointer));
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  return (
    <div
      data-testid="unclassified-runtime"
      data-runtime-id={row.runtime_id}
      className="flex min-w-0 flex-col gap-1 px-3 py-2"
    >
      <div className="flex min-w-0 items-baseline gap-2">
        <span className={`${CLIP} flex-none`} title={row.runtime_name} style={{ width: NAME_COLUMN }}>
          {row.runtime_name}
        </span>
        <span className={`${NOTE} flex-none tabular-nums`}>
          {row.count === 1 ? "1 message" : `${row.count} messages`}
        </span>
        <span
          className={`${CLIP} ${NOTE} min-h-0 flex-1`}
          title={`Most recent, ${new Date(row.newest_ts).toLocaleString()}`}
        >
          {row.newest_summary}
        </span>
        {row.raw_pointer ? (
          <Button variant="ghost" size="sm" onClick={() => void toggle()}>
            {shown ? "Hide message" : "Show message"}
          </Button>
        ) : (
          // No control, because there is nothing behind one. A disabled button here
          // would be the silent dead end DESIGN.md rejects.
          <span className={`${NOTE} flex-none`}>
            No message body was kept
          </span>
        )}
      </div>

      {shown && (
        <div className="flex min-w-0 flex-col gap-1">
          {/* Stated above the text rather than beside it. The field exists so an export
              can say what it stripped, and a payload shown without the mark is claiming
              to be the runtime's message verbatim. */}
          {row.raw_redacted === true && (
            <div className="text-xs text-foreground" data-testid="unclassified-redacted">
              Parts of this message were removed before it was stored. What follows is
              not what the runtime sent, in full.
            </div>
          )}
          {problem && <div className="select-text text-xs text-destructive">{problem}</div>}
          {!problem && body === undefined && <div className={NOTE}>Reading…</div>}
          {!problem && body === null && (
            <div className={NOTE}>
              Nothing is stored under this event's pointer. Either the adapter kept no
              body with it, or retention has already removed it.
            </div>
          )}
          {/* `.command-echo`: machine text shown back verbatim, drawn in the well's
              material (`bg-terminal`) so it reads the same under either theme.

              The component already wraps rather than clips (`pre-wrap` and
              `overflow-wrap: anywhere`), which is what this needs: one long line of
              JSON must not push the panel sideways. The bound is what is left at the
              call site, because it is about this box rather than about the material. */}
          {typeof body === "string" && (
            <pre
              data-testid="unclassified-raw"
              className="m-0 max-h-60 select-text overflow-auto rounded-lg bg-terminal p-3 font-mono text-xs leading-normal break-words whitespace-pre-wrap text-terminal-foreground"
            >
              {body}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Register a model endpoint.
 *
 * Separate from adding an agent because it is a different kind of thing: a model
 * answers questions about the workspace and can carry context between agents, but it
 * cannot run a command or change a file. Presenting the two in one form would invite
 * the assumption that they are interchangeable.
 */
export function AddLocalModel() {
  const s = useWorkspace();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [keyEnv, setKeyEnv] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const canAdd = name.trim().length > 0 && url.trim().length > 0 && !busy;

  async function add() {
    setBusy(true);
    setResult(null);
    try {
      // No key is passed from here: this form collects a variable name, and the
      // value is resolved from Tervin's own environment at the far end. A session-
      // only key is still accepted by the command, and nothing in Settings sends one.
      const discovery = await api.agentsAddLocalModel(
        name.trim(),
        url.trim(),
        null,
        keyEnv.trim() || null,
      );
      // The notes already say what was found or why nothing answered, so they are
      // shown verbatim rather than reworded into something vaguer.
      setResult(discovery.notes.join(" "));
      if (discovery.available) {
        setName("");
        setUrl("");
        setKeyEnv("");
      }
      await s.refreshAgents();
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Group
      label={t("settings.label.addAModelEndpoint")}
      // The capability boundary is the clause that cannot go: a row headed "model" in a
      // product full of agents that run things has to say that this one does not. What
      // an address Tervin does not look at might be (a different port, another machine,
      // a proxy) is the reader's own situation rather than something to be told. The
      // `/v1` clause moved to the paragraph under the form, beside the other two facts
      // about what these three fields do with what is typed in them; it is behaviour of
      // the address field rather than a bound on what an endpoint can do, and keeping it
      // here is what put this row on the exemption list.
      hint={t("settings.modelEndpoint.hint")}
    >
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        {/* Each field's name is a `<label for>` now rather than a placeholder. A
            placeholder disappears the moment somebody types, so a form whose only names
            are placeholders is a form with no names at all once it has been filled in,
            which is the rule this form follows. */}
        <LabelledInput
          label={t("settings.field.name")}
          className="flex-none"
          value={name}
          placeholder={t("settings.placeholder.name")}
          onChange={setName}
        />
        <LabelledInput
          label={t("settings.field.endpointUrl")}
          className="min-w-[200px] flex-1"
          value={url}
          placeholder={t("settings.placeholder.endpointUrl")}
          onChange={setUrl}
        />
        {/* Not a password field, and `secret-name` is the type saying so. This asks for
            the name of an environment variable, and a masked box would say the opposite:
            that a secret is being typed and kept somewhere. Nothing typed here is a
            credential, so it is shown, and there is no code path in the component that
            could resolve one.

            `idle` rather than `resolved` or `unset`, which is the honest third state: the
            endpoint has not been saved, so nothing has looked the variable up, and drawing
            either of the other two would be reporting an observation nobody made. */}
        <LabelledInput
          label={t("settings.field.keyVariable")}
          mono
          className="w-[180px] flex-none"
          value={keyEnv}
          placeholder={t("settings.placeholder.keyVariable")}
          onChange={setKeyEnv}
        />
        {/* The reason a button is dim is on the page rather than in a tooltip: a disabled
            control receives no pointer events, so a `title` on it is unreachable. */}
        <Button
          disabled={!canAdd}
          aria-describedby={canAdd ? undefined : "add-model-reason"}
          onClick={() => void add()}
        >
          {busy ? "Checking…" : "Add"}
        </Button>
      </div>
      {/* The name and address are configuration and are written down; the key is a
          credential and is not. Saying which of the three fields reaches disk is what
          keeps the form from reading either as "nothing is saved" (it was, before
          `[[endpoint]]` existed) or as "your key is saved here", which it never is.

          The clause that went explained why a variable can be unset from Tervin's side
          when the shell exported it: an app opened from Finder is given none of a login
          shell's environment. That is the whole subject of `tervin_core::binaries` and it
          is why the Local row under Model providers names the variable rather than leaving
          the reader to guess, which is what this now says instead of explaining. */}
      {!canAdd && (
        <div id="add-model-reason" className={`${NOTE} mt-2`}>
          {busy ? "The endpoint is being checked." : "A name and an address are needed."}
        </div>
      )}
      <div className={`${NOTE} mt-2`}>
        The name and address are written to agents.toml, with <code>/v1</code> added if
        you leave it off, so the endpoint survives a restart. The third field is the name
        of an environment variable, not a key: its value is read from the environment
        Tervin was launched in and is never written to disk. If it is not set, the
        Local row under Model providers says so and names it.
      </div>
      {result && (
        <div className={`${NOTE} mt-2`}>
          {result}
        </div>
      )}
    </Group>
  );
}

/**
 * Register an agent Tervin has never heard of.
 *
 * This exists because Tervin integrates with a protocol rather than with vendors:
 * anything that speaks ACP gets plans, tool events, and a real permission gate from
 * a command line typed here. No release required, no adapter written.
 */
function AddAcpAgent() {
  const s = useWorkspace();
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  // The command is typed as one line, the way it would be run in a shell.
  const parts = wordsOf(command);
  const canAdd = name.trim().length > 0 && parts.length > 0 && !busy;
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const chosenLine = chosen && lineFor(chosen.distribution);
  const replaced =
    !busy && name.trim() && s.agents?.profiles.find((profile) => profile.id === addedProfileId(name));

  function choose(next: Chosen) {
    const line = lineFor(next.distribution);
    if (line !== null) {
      setName(nameOf(next.entry));
      setCommand(line);
    } else if (chosenLine !== null && command === chosenLine) {
      // An entry that fills nothing must not sit over the last one's command.
      setName("");
      setCommand("");
    }
    setChosen(next);
    setResult(null);
  }

  /** The confirmation for a runner: its own version, and that Add ran no package. */
  function runnerResult(discovery: api.Discovery, runner: string): string {
    const published = chosen?.distribution;
    const named =
      command === chosenLine && (published?.kind === "npx" || published?.kind === "uvx")
        ? published.value.package
        : t("settings.acp.thePackage");
    return t("settings.acp.addedRunner", {
      name: discovery.display_name,
      runner: discovery.version ? `${runner} ${discovery.version}` : runner,
      package: named,
    });
  }

  async function add() {
    setBusy(true);
    setResult(null);
    try {
      const discovery = await api.agentsAddAcp(name.trim(), parts[0]!, parts.slice(1));
      const runner = runnerName(discovery.path);
      setResult(
        discovery.available
          ? runner
            ? runnerResult(discovery, runner)
            : `Added ${discovery.display_name}${discovery.version ? ` (${discovery.version})` : ""}.`
          : // Registered, and Tervin could not run it. Discovery already knows which of
            // the two reasons applies (the binary is absent, or the login shell would
            // not say) and only one of those is the user's to fix. Repeating a flat
            // "not found on PATH" here would state an absence Tervin has not
            // established, which is the case `Located::Unproven` exists to keep open.
            `Added. ${discovery.notes[0] ?? t("settings.acp.unconfirmed")}`,
      );
      setName("");
      setCommand("");
      setChosen(null);
      await s.refreshAgents();
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Group
      label={t("settings.label.addAnAcpAgent")}
      // The gate is the claim and it is the strong kind: the agent asks Tervin before it
      // acts, so a refusal here can be stopped rather than only observed. The examples
      // went because the command field's own placeholder is one, and the sentence about
      // the list above went because this form's existence beneath it says the same thing.
      hint={t("settings.acpAgent.hint")}
    >
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        <LabelledInput
          label={t("settings.field.name")}
          className="flex-none"
          testId="add-acp-name"
          value={name}
          placeholder={t("settings.placeholder.name")}
          onChange={setName}
        />
        <LabelledInput
          label={t("settings.field.acpCommand")}
          className="min-w-[220px] flex-1"
          testId="add-acp-command"
          value={command}
          placeholder={t("settings.placeholder.acpCommand")}
          onChange={setCommand}
          onKeyDown={(e) => {
            if (e.key === "Enter" && canAdd) void add();
          }}
        />
        <Button
          data-testid="add-acp-submit"
          disabled={!canAdd}
          aria-describedby={canAdd ? undefined : "add-acp-reason"}
          onClick={() => void add()}
        >
          {busy ? "Adding…" : "Add"}
        </Button>
      </div>
      {replaced && (
        <div role="status" className={`${NOTE} mt-2`} data-testid="add-acp-replaces">
          {t("settings.acp.replaces", { name: replaced.name })}
        </div>
      )}
      {!canAdd && (
        <div id="add-acp-reason" className={`${NOTE} mt-2`}>
          {busy ? "The agent is being added." : "A name and a command are needed."}
        </div>
      )}
      {result && (
        <div className={`${NOTE} mt-2`} data-testid="add-acp-result">
          {result}
        </div>
      )}
      {/* Its sentence is about the published command, so it goes when the line is edited. */}
      {chosen && (chosenLine === null || command === chosenLine) && <ChosenEntry chosen={chosen} />}
      <AcpRegistry busy={busy} onChoose={choose} />
    </Group>
  );
}
