/**
 * @vitest-environment jsdom
 *
 * Review Voice in Settings, Advanced (spec 020 US6). The payloads are the shapes the real
 * 1.30.0 bundle printed for the host's tests (`tests/review_voice_store.rs`), typed by hand.
 */

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

const out = (stdout: string, over: Partial<api.VoiceOutput> = {}): api.VoiceOutput =>
  ({ exit: 0, stdout, stderr: "", stoppedAfterSecs: null, problem: null, ...over });

const RULE = {
  rule: "Do not raise correctness findings", confidence: 0.75, blockedBecause: null,
  evidence: { ownerSignals: 3, contradictingSignals: 0, eventIds: ["ev-1", "ev-2", "ev-3"] },
};
const policy = (version: number, over: object = {}) => ({
  policyId: `id-${version}`, scopeType: "global", scopeKey: "default", version, active: false,
  approvedAt: null, provenance: [RULE], ...over,
});
const status = (policies: object[]): api.VoiceStatus => ({
  bundle: { node: "/n/node", path: "/b/review-voice.mjs", version: "1.30.0", nodeNote: null },
  absent: null, store: "/d/review-voice.db", noStore: null,
  status: out("review runs      3"), policies: out(JSON.stringify({ policies })),
});

let read: ReturnType<typeof vi.spyOn>, press: ReturnType<typeof vi.spyOn>, saved: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  useWorkspace.setState({ panes: {}, tabs: [], notices: [], workspaceDirOpen: false,
    environment: { project_root: "/proj", project_key: "/proj" } as api.ShellEnvironment });
  vi.spyOn(api, "settingsGet").mockResolvedValue("/b/review-voice.mjs");
  saved = vi.spyOn(api, "settingsSet").mockResolvedValue(undefined as never);
  press = vi.spyOn(api, "reviewVoicePolicy").mockResolvedValue(out(""));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function open(view: api.VoiceStatus) {
  read = vi.spyOn(api, "reviewVoiceStatus").mockResolvedValue(view);
  render(<SettingsSurface />);
  fireEvent.click(screen.getByTestId("settings-nav-reviewVoice"));
  await act(async () => {});
  return screen.getByTestId("settings-review-voice");
}
const click = async (name: string) => { fireEvent.click(screen.getByRole("button", { name })); await act(async () => {}); };
const READ = "Read review-voice's store";

describe("review voice", () => {
  it("opening_runs_nothing_and_the_store_is_read_only_on_its_press", async () => {
    const panel = await open(status([]));
    expect(read).not.toHaveBeenCalled();
    await click(READ);
    expect(read).toHaveBeenCalledTimes(1);
    expect(press).not.toHaveBeenCalled();
    expect(panel.textContent).toContain("review runs      3");
    expect(panel.textContent).toContain("review-voice has stored no policy.");
  });

  it("saving_the_path_saves_it_under_the_key_the_host_reads_and_runs_nothing", async () => {
    await open(status([]));
    fireEvent.change(screen.getByLabelText("Path to review-voice.mjs"), { target: { value: " /new/review-voice.mjs " } });
    await click("Save");
    expect(saved).toHaveBeenCalledWith(api.REVIEW_VOICE_BUNDLE_KEY, "/new/review-voice.mjs");
    expect(read).not.toHaveBeenCalled();
    const host = readFileSync("crates/tervin-app/src/review_voice.rs", "utf8");
    expect(host).toContain(`BUNDLE_KEY: &str = "${api.REVIEW_VOICE_BUNDLE_KEY}"`);
  });

  it("only_a_pending_version_has_approve_and_its_rule_says_the_evidence", async () => {
    const panel = await open(status([
      policy(1, { approvedAt: "2026-11-19" }), policy(2, { active: true, approvedAt: "2026-11-20" }), policy(3, { contentYaml: "suppressions:\n  - rule_id: correctness:diff" }),
    ]));
    await click(READ);
    expect(screen.getAllByRole("button", { name: /^Approve/ })).toHaveLength(1);
    expect(panel.textContent).toContain("3 from you, 0 against, confidence 0.75, events ev-1, ev-2, ev-3");
    // The rule's own sentence can name a severity review-voice does not match on.
    expect(panel.textContent).toContain("whatever the severity:suppressions:\n  - rule_id: correctness:diff");
    expect(panel.textContent).toContain("approved earlier, not active");
    await click("Approve global v3");
    expect(press).toHaveBeenCalledWith({ kind: "approve", policyId: "id-3" });
  });

  it("a_version_with_no_provenance_is_drawn_and_two_rows_that_read_alike_have_no_approve", async () => {
    const panel = await open(status([
      policy(1, { scopeType: "path", scopeKey: "src/**", provenance: null }),
      policy(1, { policyId: "other", scopeType: "path", scopeKey: "src/**" }),
    ]));
    await click(READ);
    expect(panel.textContent).toContain("recorded no rules for this version");
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(panel.textContent).toContain("by its id other");
  });

  it("propose_rules_runs_once_and_draws_what_was_stored_and_what_was_not", async () => {
    const panel = await open(status([]));
    await click(READ);
    press.mockResolvedValue(out(JSON.stringify({
      policies: [{ policyId: "id-1", version: 1, scope: "global" }],
      blocked: [{ ruleId: "style:diff", scope: "global", blockedBecause: "only 1 corroborating signals; 3 are needed" }],
    })));
    await click("Propose rules");
    expect(press.mock.calls).toEqual([[{ kind: "calibrate" }]]);
    expect(panel.textContent).toContain("global: stored as pending v1");
    expect(panel.textContent).toContain("style:diff not stored: only 1 corroborating signals; 3 are needed");
  });

  it("a_refusal_is_drawn_in_review_voices_words_with_its_exit", async () => {
    const panel = await open(status([policy(3)]));
    await click(READ);
    press.mockResolvedValue(out("", { exit: 1, stderr: "No policy id-3." }));
    await click("Approve global v3");
    expect(panel.textContent).toContain("review-voice exited 1. No policy id-3.");
  });

  it("with_no_store_or_no_bundle_the_hosts_sentence_is_all_there_is", async () => {
    const none = { bundle: null, store: null, noStore: null, status: null, policies: null, absent: "`node` was not found." };
    const panel = await open(none);
    await click(READ);
    expect(panel.textContent).toContain("`node` was not found.");
    expect(screen.queryByRole("button", { name: "Propose rules" })).toBeNull();
  });
});
