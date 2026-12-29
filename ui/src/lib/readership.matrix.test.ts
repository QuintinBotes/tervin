/**
 * The readership table exists twice, and this is what stops the copies drifting.
 *
 * `ProjectInstructions.tsx` carries a client-side copy because the panel switches
 * runtime on a click, and a round trip to Rust per click would make it feel broken.
 * `crates/agent-runtime/src/instructions.rs` is authoritative, and a Rust test writes
 * every (kind, runtime) answer into `readership-matrix.json`. Both sides assert
 * against that one file, so a change to either implementation alone fails here.
 *
 * If this test fails, the question is not "which side is right" but "was the change
 * intended". If it was: change the Rust table, regenerate with
 * `TERVIN_WRITE_READERSHIP_FIXTURE=1 cargo test -p agent-runtime the_readership_table_matches`,
 * and update the TypeScript to match.
 *
 * Why bother rather than just calling into Rust: a wrong `native` is the most
 * damaging answer either side can give, because it simultaneously tells the user a
 * file is in force and suppresses the path that would have passed it in.
 */

import { describe, expect, it } from "vitest";
import matrix from "./readership-matrix.json";
import { readershipFor, readershipIn } from "../components/ProjectInstructions";
import type { InstructionFile, InstructionKind, Readership } from "./api";

const KINDS: InstructionKind[] = [
  "agents",
  "claude_md",
  "claude_local",
  "cursor_rules",
  "copilot_instructions",
  "gemini_md",
  "windsurf_rules",
  "cline_rules",
];

type Fixture = Record<string, Record<string, Readership>>;
const fixture = matrix as Fixture;

describe("the readership table agrees with the Rust implementation", () => {
  it("covers every runtime and kind the Rust side generates", () => {
    // A fixture that has quietly lost rows would make the per-cell assertions below
    // pass while proving nothing.
    const runtimes = Object.keys(fixture);
    expect(runtimes.length).toBeGreaterThanOrEqual(15);
    for (const runtime of runtimes) {
      const row = fixture[runtime];
      expect(row, `${runtime} has no row`).toBeDefined();
      expect(Object.keys(row!).sort()).toEqual([...KINDS].sort());
    }
  });

  for (const runtime of Object.keys(fixture)) {
    for (const kind of KINDS) {
      it(`${runtime} / ${kind}`, () => {
        expect(readershipFor(kind, runtime)).toEqual(fixture[runtime]![kind]);
      });
    }
  }
});

describe("the properties that matter, asserted directly", () => {
  it("Claude Code reads AGENTS.md natively, so Tervin must never inject it", () => {
    // The single most consequential cell. Verified against the shipped 2.1.220
    // binary, which contains "Claude Code hardcodes CLAUDE.md / AGENTS.md
    // discovery". Getting this wrong means the agent is told the same thing twice.
    const r = readershipFor("agents", "claude-code");
    expect(r.readership).toBe("native");
    expect(r).not.toMatchObject({ readership: "injectable" });
  });

  it("Codex ignores CLAUDE.md while Claude Code obeys it", () => {
    // The distinction the whole panel exists to show: identical file, different
    // answer, and a single undifferentiated list would hide it.
    expect(readershipFor("claude_md", "codex").readership).toBe("ignored");
    expect(readershipFor("claude_md", "claude-code").readership).toBe("native");
  });

  it("an unrecognised runtime is unknown rather than guessed", () => {
    // Not `injectable`, which would inject into an agent that may already have read
    // the file, and not `ignored`, which would claim knowledge Tervin does not have.
    expect(readershipFor("agents", "some-agent-shipped-tomorrow").readership).toBe(
      "unknown",
    );
  });

  it("an id that merely contains a known name is not treated as that runtime", () => {
    // The failure mode of a substring match rather than an exact one.
    expect(readershipFor("agents", "claude-ish").readership).toBe("unknown");
    expect(readershipFor("agents", "not-codex-really").readership).toBe("unknown");
  });

  it("local model endpoints read nothing, so everything is injectable", () => {
    // The built-in four, now named by the address they are probed at rather than by
    // a product nobody has observed answering there.
    for (const id of ["local-1234", "local-11434", "local-8000", "local-8080"]) {
      expect(readershipFor("agents", id).readership).toBe("injectable");
      expect(readershipFor("claude_md", id).readership).toBe("injectable");
    }
  });

  it("an endpoint a user added reads nothing the way the built-in ones do", () => {
    // `agents_add_local_model` mints `<slug>-model`, and while the table listed four
    // products this answered "unknown" — which is not neutral: it suppresses
    // injection, so the endpoint whose owner configured it by hand was the one
    // Tervin would pass no instruction file to.
    expect(readershipFor("claude_md", "my-server-model").readership).toBe(
      "injectable",
    );
    expect(readershipFor("agents", "my-server-model").readership).toBe("injectable");
  });

  it("an ACP agent whose name begins with local is an agent, not an endpoint", () => {
    // The cost of getting the shape rule wrong. "Local helper" is registered as
    // `local-helper-acp`; it may already read AGENTS.md itself, and "injectable"
    // would hand it a second copy of a file it has.
    expect(readershipFor("agents", "local-helper-acp").readership).toBe("unknown");
  });

  it("a native answer always carries its evidence", () => {
    // A claim about what someone else's program reads should be auditable in the UI
    // rather than asserted, so the tag's tooltip has something to show.
    for (const runtime of Object.keys(fixture)) {
      for (const kind of KINDS) {
        const r = readershipFor(kind, runtime);
        if (r.readership === "native") {
          expect(r.evidence.length).toBeGreaterThan(10);
        }
      }
    }
  });
});

describe("Claude Code's AGENTS.md beside a CLAUDE.md", () => {
  // The one answer that depends on a sibling file, so the per-kind fixture cannot carry it.
  const at = (kind: InstructionKind, scope: InstructionFile["scope"]): InstructionFile => ({
    path: `/p/${kind}`,
    kind,
    scope,
    bytes: 1,
  });
  const root = { scope: "project_root" } as const;
  const agents = at("agents", root);

  it("is ignored, with the rule as its evidence, beside a root CLAUDE.md or CLAUDE.local.md", () => {
    for (const sibling of ["claude_md", "claude_local"] as const) {
      for (const runtime of ["claude-code", "claude-code-acp"]) {
        const r = readershipIn(agents, [agents, at(sibling, root)], runtime);
        expect(r.readership).toBe("ignored");
        expect(r.readership === "ignored" && r.evidence).toContain("instructionFiles");
        expect(r.readership === "ignored" && r.evidence).toContain("@AGENTS.md");
      }
    }
  });

  it("is what Muse reads, and a root CLAUDE.md only without it", () => {
    const claudeMd = at("claude_md", root);
    expect(readershipIn(agents, [agents, claudeMd], "muse").readership).toBe("after_trust");
    expect(readershipIn(claudeMd, [agents, claudeMd], "muse").readership).toBe("ignored");
    expect(readershipIn(claudeMd, [claudeMd], "muse").readership).toBe("after_trust");
    expect(readershipIn(at("claude_md", { scope: "user" }), [], "muse").readership).toBe("unknown");
  });

  it("is read alone, beside a nested CLAUDE.md, and by Codex", () => {
    const nested = at("claude_md", { scope: "nested", relative_dir: "crates/x" });
    expect(readershipIn(agents, [agents], "claude-code").readership).toBe("native");
    expect(readershipIn(agents, [agents, nested], "claude-code").readership).toBe("native");
    expect(readershipIn(agents, [agents, at("claude_md", root)], "codex").readership).toBe(
      "native",
    );
  });
});
