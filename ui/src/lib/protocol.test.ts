import { describe, expect, it } from "vitest";
import { protocolLine } from "./protocol";

const at = "2026-11-05T00:00:00Z";

describe("the protocol line a Thread draws", () => {
  it("names_the_version_the_agent_answered", () => {
    expect(
      protocolLine({ family: "acp", requested: "1", negotiated: "1", last_session_at: at }),
    ).toBe("Speaks ACP v1, as the agent answered when this session started.");
  });

  it("never_prints_a_version_the_agent_did_not_answer", () => {
    expect(
      protocolLine({ family: "acp", requested: "1", negotiated: null, last_session_at: at }),
    ).toBeNull();
    expect(protocolLine(null)).toBeNull();
    expect(protocolLine(undefined)).toBeNull();
  });
});
