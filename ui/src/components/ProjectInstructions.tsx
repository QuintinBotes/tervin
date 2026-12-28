/**
 * What other tools have already written into this project, and whether the runtime
 * you are about to use will actually obey it.
 *
 * The list is not the point. Every terminal and editor can find `AGENTS.md`. The
 * point is the second column: the same `CLAUDE.md` is in force for Claude Code and
 * ignored by Codex, and the same `AGENTS.md` is read natively by both while a local
 * model reads nothing at all. Presenting one list without saying who reads what is
 * how a user comes to believe an instruction file is governing an agent that has
 * never seen it.
 *
 * So the runtime is a selector, not a detail, and it defaults to the runtime of the
 * active Thread rather than to a fixed choice.
 */

import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import * as api from "../lib/api";
import { Button } from "@/components/ui/button";
import { toAPromptBox } from "../lib/attach";
import { NEW_THREAD_DRAFT, describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

/** Human labels for the file kinds. */
const KIND_LABEL: Record<api.InstructionKind, string> = {
  agents: "AGENTS.md",
  claude_md: "CLAUDE.md",
  claude_local: "CLAUDE.local.md",
  cursor_rules: "Cursor rules",
  copilot_instructions: "Copilot instructions",
  gemini_md: "GEMINI.md",
  windsurf_rules: "Windsurf rules",
  cline_rules: "Cline rules",
};

const MCP_LABEL: Record<api.McpConfigKind, string> = {
  project_mcp_json: ".mcp.json",
  claude_json: "Claude Code",
  codex_toml: "Codex",
  gemini_settings: "Gemini CLI",
};

/**
 * The column the file kind is drawn in, so the descriptions beside them line up.
 *
 * It was `minWidth: "11rem"` — the one measurement in this product derived from the
 * user agent's default font size rather than from a scale, which is 176px on a webview
 * nobody has changed and something else on one somebody has. A floor rather than a
 * width, because these labels are drawn in `--font-mono`, the *terminal's* face: a
 * fixed column measured against a face the user picks in Settings is a column no
 * measurement settles, and a floor cannot clip whatever the face turns out to be.
 *
 * What 182 buys is the alignment. Every label in `KIND_LABEL` and `MCP_LABEL` fits it
 * in a monospaced face up to 0.65em, which is above the range the picker's eight faces
 * sit in — so the second column starts on one edge down the list instead of stepping
 * right on the row that happens to say "Copilot instructions".
 * `design/columns.test.ts` measures both tables and states the ceiling.
 *
 * It was 168, which bought the same 0.646em against a 13px body. The body rung is 14 with
 * the Glow type scale and this column is spent on it, so the same twenty characters need
 * 182: `0.65 × 20 × 14`. A column left at 168 would have tolerated 0.6em and clipped
 * nothing in the bundled face, which is exactly why it had to move: the failure it
 * guards against is a face this repository cannot open.
 */
const KIND_COLUMN = 182;

/**
 * The runtimes worth offering, with the local model standing in for the family.
 *
 * `local-11434` rather than a product: a built-in endpoint's id is now its address,
 * and any member of the family — a built-in or one the user added — gives the same
 * answer, so which one stands here decides nothing but what the option's `value` is.
 */
const RUNTIMES: { id: string; label: string }[] = [
  { id: "claude-code", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "muse", label: "Muse" },
  { id: "gemini", label: "Gemini CLI" },
  { id: "cursor-agent", label: "Cursor" },
  { id: "local-11434", label: "A local model" },
];

const hasAgentsMd = (found: api.ProjectInstructions) =>
  found.discovered.files.some((file) => file.kind === "agents" && file.scope.scope === "project_root");

/**
 * Put a request for a first AGENTS.md in the composer, after whatever is there, and send nothing
 * (#1017). The project is read again here: one may have been written since it was last looked at.
 */
export async function askForAgentsMd(): Promise<void> {
  try {
    const found = await api.projectInstructions();
    if (hasAgentsMd(found)) return useWorkspace.getState().pushNotice(t("agentsmd.exists"));
    toAPromptBox();
    const now = useWorkspace.getState();
    const draft = now.composerDrafts[now.activeThreadId ?? NEW_THREAD_DRAFT] ?? "";
    now.setHandoff(draft ? `${draft}\n\n${t("agentsmd.prompt")}` : t("agentsmd.prompt"));
    now.setSurface("agents");
  } catch (e) {
    useWorkspace.getState().pushNotice(describeError(e));
  }
}

const HEADER = "flex h-10 flex-none items-center gap-2.5 border-b px-4";
const HEADER_NOTE =
  "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground";
const DETAIL =
  "min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground";

export function ProjectInstructions() {
  const s = useWorkspace();
  const [data, setData] = useState<api.ProjectInstructions | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Default to whatever the active Thread is actually running, because that is the
  // answer the user came here for. Falls back to Claude Code only when nothing is
  // running rather than pretending a choice was made.
  const activeRuntime = s.activeThreadId
    ? s.threads[s.activeThreadId]?.runtimeId
    : undefined;
  const [runtime, setRuntime] = useState<string>(activeRuntime ?? "claude-code");
  useEffect(() => {
    if (activeRuntime) setRuntime(activeRuntime);
  }, [activeRuntime]);

  useEffect(() => {
    let live = true;
    api
      .projectInstructions()
      .then((d) => live && setData(d))
      .catch((e) => live && setError(describeError(e)));
    return () => {
      live = false;
    };
    // Re-read when the project changes: instruction files belong to a directory.
  }, [s.environment?.project_root]);

  const paired = useMemo(() => {
    if (!data) return [];
    return data.discovered.files.map((file) => ({
      file,
      readership: readershipIn(file, data.discovered.files, runtime),
    }));
  }, [data, runtime]);

  if (error) {
    return <div data-slot="empty-row" className="tv px-4 py-1 text-xs text-muted-foreground">Could not read the project: {error}</div>;
  }
  if (!data) {
    return <div data-slot="empty-row" className="tv px-4 py-1 text-xs text-muted-foreground">Looking for instruction files…</div>;
  }

  const { discovered, adoptable } = data;
  const known = RUNTIMES.some((r) => r.id === runtime);

  return (
    <div className="tv flex min-h-0 min-w-0 flex-col gap-4">
      <div className={HEADER}>
        <span className="text-xs font-medium text-muted-foreground">Instructions in force</span>
        <span className={HEADER_NOTE}>{data.project_root}</span>
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Reading as</span>
        {/* Native: the choice is a handful of runtimes, and a native select keeps the
            keyboard and the accessible name the panel already had. */}
        <select
          className="h-8 rounded-lg border border-border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          value={runtime}
          onChange={(e) => setRuntime(e.target.value)}
          aria-label="Runtime to report readership for"
        >
          {RUNTIMES.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
          {/* A runtime Tervin has no table entry for still needs to be selectable,
              because the honest "unknown" answer is the useful one for it. */}
          {!known && <option value={runtime}>{runtime}</option>}
        </select>
      </div>

      {!hasAgentsMd(data) && (
        <div className="flex min-w-0 items-center gap-2 px-4">
          <Button variant="outline" size="sm" data-testid="agentsmd-ask" onClick={() => void askForAgentsMd()}>
            {t("agentsmd.ask")}
          </Button>
          <span className="min-w-0 text-xs text-muted-foreground">{t("agentsmd.note")}</span>
        </div>
      )}

      {discovered.files.length === 0 ? (
        <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground" data-testid="instructions-empty">
          No instruction files here.{" "}
          {discovered.truncated
            ? "The nested search was capped; there may be others deeper in the tree. Most agents read an AGENTS.md at the project root."
            : "An AGENTS.md you commit at the project root is read by most agents, including Claude Code and Codex; Tervin lists what is there and writes none of it."}
        </div>
      ) : (
        <div className="flex min-w-0 flex-col">
          {paired.map(({ file, readership }) => (
            <div key={file.path} className="flex min-w-0 flex-col">
              <div className="flex min-w-0 items-baseline gap-2 px-4 py-1">
                <span className="font-mono" style={{ minWidth: KIND_COLUMN }}>
                  {KIND_LABEL[file.kind]}
                </span>
                <span className={DETAIL}>
                  {/* The directory, not just the filename: three nested CLAUDE.md
                      files are otherwise three identical rows. */}
                  {scopeLabel(file.scope)} · {formatBytes(file.bytes)}
                  {file.kind === "claude_local" && " · personal, not committed"}
                </span>
                <ReadershipTag readership={readership} />
              </div>
              {file.kind === "agents" && file.scope.scope === "project_root" && (
                <span className="px-4 pb-1 text-xs text-muted-foreground" data-testid="agents-md-per-host">
                  {agentsMdPerHost(file, discovered.files)}
                </span>
              )}
            </div>
          ))}
          {discovered.truncated && (
            <div className="px-4 py-1 text-xs text-muted-foreground">
              The nested search was capped, so there may be more than this.
            </div>
          )}
        </div>
      )}

      {discovered.mcp.length > 0 && (
        <div className="flex min-w-0 flex-col">
          {/* The qualification lives in the explanation beside the heading, which is what
              a header's second half is for; no fact was dropped to shorten it. */}
          <div className={HEADER}>
            <span className="text-xs font-medium text-muted-foreground">MCP servers</span>
            <span className={HEADER_NOTE}>
              Configured in other tools' files. Names only: Tervin does not read a
              server's command or environment here.
            </span>
          </div>
          {discovered.mcp.map((cfg) => (
            <div key={cfg.path} className="flex min-w-0 items-center gap-2 px-4 py-1">
              <span className="font-mono" style={{ minWidth: KIND_COLUMN }}>
                {MCP_LABEL[cfg.kind]}
              </span>
              <span className={DETAIL}>
                {cfg.error
                  ? // Surfaced rather than hidden: a runtime that silently ignores its
                    // own broken config leaves a user with nothing to go on.
                    `could not be parsed: ${cfg.error}`
                  : cfg.servers.length === 0
                    ? "no servers configured"
                    : cfg.servers.join(", ")}
              </span>
            </div>
          ))}
        </div>
      )}

      {adoptable.length > 0 && (
        <div className="flex min-w-0 flex-col gap-1">
          <div className={HEADER}>
            <span className="text-xs font-medium text-muted-foreground">Could be adopted</span>
            <span className={HEADER_NOTE}>
              Tervin supplies MCP servers to ACP agents, which have no config of their
              own. Copying one adds tools to an agent, so nothing is adopted
              automatically: choose it under Settings, Agents, MCP servers for ACP agents.
            </span>
          </div>
          {adoptable.map((c) => (
            <div key={c.name} className="flex min-w-0 items-center gap-2 px-4">
              {/* No floor here: a server's name is the user's own string, so a column
                  measured against Tervin's vocabulary would say nothing about it. */}
              <span className="font-mono">{c.name}</span>
              <span className={DETAIL}>
                from {c.source}
                {c.conflicts && " · Tervin already has this name"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * What each of the three hosts does with a root `AGENTS.md`, in one line: the file reads as
 * shared by all of them, and it is the one Claude drops beside a `CLAUDE.md`.
 */
function agentsMdPerHost(file: api.InstructionFile, files: api.InstructionFile[]): string {
  const reads = (runtime: string) =>
    ["native", "after_trust"].includes(readershipIn(file, files, runtime).readership);
  const beside = files.find(
    (f) => (f.kind === "claude_md" || f.kind === "claude_local") && f.scope.scope === "project_root",
  );
  const claude = reads("claude-code")
    ? "read"
    : `ignored, ${beside ? KIND_LABEL[beside.kind] : "CLAUDE.md"} is present`;
  return (
    `Claude: ${claude}. Codex: ${reads("codex") ? "read" : "ignored"}. ` +
    `Muse: ${reads("muse") ? "read after workspace trust" : "ignored"}.`
  );
}

/**
 * The readership badge.
 *
 * `native` carries its evidence in a title, because a claim about what someone
 * else's program reads should be auditable rather than asserted.
 */
function ReadershipTag({ readership }: { readership: api.Readership }) {
  switch (readership.readership) {
    case "native":
      return (
        <Badge variant="outline" className="text-success" title={readership.evidence}>
          in force
        </Badge>
      );
    case "after_trust":
      return (
        <Badge variant="outline" title={readership.evidence}>
          after trust
        </Badge>
      );
    case "ignored":
      return (
        <Badge
          variant="outline"
          className="text-muted-foreground"
          title={readership.evidence ?? "This runtime does not read this file."}
        >
          not read
        </Badge>
      );
    case "injectable":
      return (
        <Badge
          variant="outline"
          title="This runtime reads no instruction files, so Tervin can pass the text in. Not automatic: it changes what the agent was told."
        >
          Tervin can pass in
        </Badge>
      );
    case "unknown":
      return (
        <Badge
          variant="outline"
          title="Tervin has no verified entry for this runtime. It may read this file or ignore it, and guessing would be worse than saying so."
        >
          unknown
        </Badge>
      );
  }
}

/**
 * The readership table, mirrored from `crates/agent-runtime/src/instructions.rs`.
 *
 * Duplicated deliberately rather than fetched per runtime: the panel switches
 * runtime on a click and a round trip per click would make it feel broken. The Rust
 * side stays authoritative, and `instructions.readership.test.ts` asserts the two
 * agree so a change on one side cannot drift silently.
 */
export function readershipFor(
  kind: api.InstructionKind,
  runtimeId: string,
): api.Readership {
  const native = (evidence: string): api.Readership => ({
    readership: "native",
    evidence,
  });
  const ignored: api.Readership = { readership: "ignored" };

  switch (runtimeId) {
    case "claude-code":
    case "claude-code-acp":
      // One discovery mechanism covering both filenames. Verified in the shipped
      // 2.1.352 binary, which contains
      // "Claude Code hardcodes CLAUDE.md / AGENTS.md discovery".
      return kind === "agents" || kind === "claude_md" || kind === "claude_local"
        ? native(
            "Claude Code hardcodes CLAUDE.md / AGENTS.md discovery (verified in 2.1.352)",
          )
        : ignored;
    case "codex":
      return kind === "agents"
        ? native("Codex reads AGENTS.md as its instruction file")
        : ignored;
    case "muse":
      return kind === "agents" || kind === "claude_md"
        ? {
            readership: "after_trust",
            evidence:
              "Muse reads AGENTS.md, or CLAUDE.md where no AGENTS.md is beside it, and only after " +
              "you trust the workspace in Muse (observed in 1.5.5)",
          }
        : ignored;
    case "gemini":
    case "gemini-acp":
      return kind === "gemini_md"
        ? native("Gemini CLI reads GEMINI.md as its context file")
        : ignored;
    case "cursor-agent":
      return kind === "cursor_rules"
        ? native("Cursor reads .cursorrules and .cursor/rules/")
        : ignored;
    case "copilot-acp":
      return kind === "copilot_instructions"
        ? native("Copilot reads .github/copilot-instructions.md")
        : ignored;
    default:
      // Conversational endpoints: they receive a prompt and nothing else, so every
      // file is Tervin's to pass or withhold. This was four product names, which
      // meant an endpoint the user added themselves answered "unknown" — and
      // "unknown" suppresses injection, so it was the one endpoint Tervin passed
      // nothing to.
      return isModelEndpointId(runtimeId)
        ? { readership: "injectable" }
        : { readership: "unknown" };
  }
}

/**
 * `readershipFor` with the rules that depend on where a file is and what is beside it: Claude
 * Code loads a root `AGENTS.md` only where the project has no root `CLAUDE.md` or
 * `CLAUDE.local.md`, and Muse a root `CLAUDE.md` only where it has no root `AGENTS.md`.
 * Mirrors `Discovered::for_runtime`, which says why Muse is unknown outside the root.
 */
export function readershipIn(
  file: api.InstructionFile,
  files: api.InstructionFile[],
  runtimeId: string,
): api.Readership {
  const atRoot = (f: api.InstructionFile) => f.scope.scope === "project_root";
  if (
    (runtimeId === "claude-code" || runtimeId === "claude-code-acp") &&
    file.kind === "agents" &&
    atRoot(file) &&
    files.some((f) => (f.kind === "claude_md" || f.kind === "claude_local") && atRoot(f))
  ) {
    return {
      readership: "ignored",
      evidence:
        "Claude Code loads AGENTS.md on its own only where the project has no CLAUDE.md or " +
        "CLAUDE.local.md (since 2.1.277; verified in 2.1.352). A CLAUDE.md that imports " +
        "@AGENTS.md, or Claude's instructionFiles setting, still loads it, and Tervin reads neither",
    };
  }
  const own = readershipFor(file.kind, runtimeId);
  if (runtimeId !== "muse" || own.readership !== "after_trust") return own;
  if (!atRoot(file)) return { readership: "unknown" };
  if (file.kind === "claude_md" && files.some((f) => f.kind === "agents" && atRoot(f))) {
    return {
      readership: "ignored",
      evidence:
        "Muse reads one file per folder, and AGENTS.md comes before CLAUDE.md (observed in 1.5.5)",
    };
  }
  return own;
}

/**
 * Whether a runtime id names a model endpoint rather than an agent.
 *
 * Mirrors `agent_runtime::local::is_model_endpoint_id`. Both shapes are minted by
 * Tervin: `local-<port>` for a built-in endpoint, `<slug>-model` for one added under
 * Settings. `-acp` loses first — "Local helper" is registered as `local-helper-acp`,
 * and it is a structured agent that may already read the file being considered.
 *
 * `readership-matrix.json` carries both shapes and the colliding `-acp` id, so this
 * copy and the Rust one cannot disagree without a test failing.
 *
 * It does not cover an id somebody typed into `agents.toml` themselves — `studio` is
 * neither shape — and that runtime therefore reads as "unknown" here. The Rust doc on
 * `is_model_endpoint_id` records why that is left alone: it is an understatement rather
 * than a wrong claim, nothing in Tervin injects a file on the strength of it, and
 * correcting it means this function takes another argument and the fixture is
 * regenerated.
 */
function isModelEndpointId(runtimeId: string): boolean {
  if (runtimeId.endsWith("-acp")) return false;
  return runtimeId.startsWith("local-") || runtimeId.endsWith("-model");
}

function scopeLabel(scope: api.InstructionScope): string {
  switch (scope.scope) {
    case "user":
      return "your home directory, so every project";
    case "project_root":
      return "project root";
    case "nested":
      return scope.relative_dir;
  }
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "empty";
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} kB`;
}
