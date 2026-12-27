/** @vitest-environment jsdom */
/**
 * The partner sheet and a partner run's rows (spec 026 US5, US7, US8).
 *
 * Everything the sheet draws is what `stack-partner` printed or what Tervin observed; what a
 * partner wrote in `last.json` is drawn as its own report on every row.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { PartnerSheet } from "../../components/PartnerSheet";

const sheet = (over: Partial<api.PartnerSheet> = {}): api.PartnerSheet => ({
  slug: "tsk-1-20261217-101500",
  argv: ["/stack/bin/stack-partner", "review", "codex", "--slug", "tsk-1-20261217-101500", "--base", "main"],
  line: "/stack/bin/stack-partner review codex --slug tsk-1-20261217-101500 --base main",
  branch: null,
  sends_to: "OpenAI, through codex",
  sends: ["the diff main...HEAD"],
  allowed_by: { prefix: "ok", line: "ok: codex (codex-cli 0.178.0)" },
  partners_from: "STACK_PARTNERS is read from your login shell.",
  confirm: true,
  refusal: null,
  ledger: "stack-partner records this run in /home/.claude/stack/partner-ledger.jsonl",
  requested: ["--sandbox read-only (requested by stack-partner)"],
  mark: "what the sheet was drawn from",
  ...over,
});

const run = (over: Partial<api.PartnerRun> = {}): api.PartnerRun => ({
  task_id: "task-a", mode: "review", agent: "codex", slug: "tsk-1-20261217-101500",
  line: sheet().line, started_at: new Date(Date.now() - 65_000).toISOString(),
  running: false, stopped: false, exit: 0, sentence: null, printed: [], state_dir: null,
  looked: null, answer: null, observed: null, sends_to: "OpenAI, through codex", ...over,
});

beforeEach(() => {
  vi.spyOn(api, "onPartnerChanged").mockResolvedValue(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function mount(mode: api.PartnerMode = "review") {
  return render(<PartnerSheet taskId="task-a" mode={mode} base="main" returnFocusTo={null} onClose={() => {}} />);
}

it("the_sheet_draws_the_whole_command_line_and_where_the_code_goes", async () => {
  vi.spyOn(api, "partnerAnswer").mockResolvedValue(null);
  const check = vi.spyOn(api, "partnerCheck").mockResolvedValue(sheet());
  const launch = vi.spyOn(api, "partnerLaunch").mockResolvedValue();
  mount();
  await waitFor(() => expect(screen.getByTestId("partner-command").textContent).toBe(sheet().line));
  expect(check).toHaveBeenCalled();
  const dialog = screen.getByRole("dialog").textContent!;
  expect(dialog).toContain("OpenAI, through codex");
  expect(dialog).toContain("the diff main...HEAD");
  expect(dialog).toContain("ok: codex (codex-cli 0.178.0)");
  expect(dialog).toContain("STACK_PARTNERS is read from your login shell.");
  expect(dialog).toContain("partner-ledger.jsonl");
  expect(dialog).toContain("--sandbox read-only (requested by stack-partner)");
  fireEvent.click(screen.getByRole("button", { name: "Send to the partner" }));
  await act(async () => {});
  expect(launch).toHaveBeenCalledWith("task-a", {
    draft: expect.objectContaining({ mode: "review", agent: "codex", base: "main" }),
    slug: sheet().slug,
    line: sheet().line,
    mark: sheet().mark,
  });
});

it("off_missing_or_skipped_leaves_no_confirm_and_says_why_in_the_wrappers_words", async () => {
  vi.spyOn(api, "partnerAnswer").mockResolvedValue(null);
  for (const [prefix, line] of [
    ["off", "off: codex not allowed in this config (STACK_PARTNERS=unset)"],
    ["MISSING", "MISSING: codex is not installed"],
    ["skipped", "skipped: codex was unavailable earlier in this session (quota)"],
  ] as const) {
    vi.spyOn(api, "partnerCheck").mockResolvedValue(sheet({ allowed_by: { prefix, line }, confirm: false }));
    mount();
    await waitFor(() => expect(screen.getByTestId("partner-allowed-by").textContent).toBe(line));
    expect(screen.queryByRole("button", { name: "Send to the partner" })).toBeNull();
    cleanup();
  }
});

it("a_rules_deny_opens_no_sheet_and_names_the_rule", async () => {
  vi.spyOn(api, "partnerAnswer").mockResolvedValue(null);
  vi.spyOn(api, "partnerCheck").mockResolvedValue(
    sheet({ confirm: false, refusal: "Tervin Rules stopped it: never send code to codex" }),
  );
  mount();
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Tervin Rules stopped it: never send code to codex"));
  expect(screen.queryByTestId("partner-command")).toBeNull();
  expect(screen.queryByRole("button", { name: "Send to the partner" })).toBeNull();
});

it("a_running_partner_has_elapsed_time_and_stop_and_no_bar", async () => {
  vi.spyOn(api, "partnerAnswer").mockResolvedValue(run({ running: true, exit: null }));
  vi.spyOn(api, "partnerCheck").mockResolvedValue(sheet());
  const stop = vi.spyOn(api, "partnerStop").mockResolvedValue();
  mount();
  await waitFor(() => expect(screen.getByTestId("partner-running").textContent).toMatch(/codex is running through stack-partner, for 1m 0[5-9]s\./));
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.queryByRole("button", { name: "Send to the partner" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(stop).toHaveBeenCalledWith("task-a", "tsk-1-20261217-101500");
});

it("every_row_from_last_json_says_self_reported", async () => {
  vi.spyOn(api, "partnerCheck").mockResolvedValue(sheet());
  const answers: api.PartnerAnswer[] = [
    { kind: "findings", findings: [{ severity: "high", file: "src/a.rs", line: 3, failing_case: "an empty list panics", evidence: "unwrap on first()" }] },
    { kind: "result", status: "done", summary: "cached the reader", files_changed: ["src/a.rs"], checks_run: [{ command: "cargo test", passed: true }], open_questions: [] },
  ];
  for (const answer of answers) {
    vi.spyOn(api, "partnerAnswer").mockResolvedValue(run({ answer, sentence: "codex returned 1 candidate finding. It does not count until it is verified." }));
    mount();
    const rows = await screen.findAllByTestId("partner-reported");
    expect(rows.length).toBe(answer.kind === "findings" ? 1 : 5);
    for (const row of rows) expect(row.textContent).toMatch(/^codex, through stack-partner \(self-reported\): /);
    if (answer.kind === "result") {
      const check = rows.find((r) => r.textContent!.includes("cargo test"))!;
      expect(check.textContent).toContain("cargo test: reported passed");
      expect(check.className).not.toMatch(/success|green/);
    }
    cleanup();
  }
});

it("a_reported_and_an_observed_path_list_that_differ_name_the_paths", async () => {
  vi.spyOn(api, "partnerCheck").mockResolvedValue(sheet());
  vi.spyOn(api, "partnerAnswer").mockResolvedValue(run({
    mode: "implement",
    answer: { kind: "result", status: "done", summary: "s", files_changed: ["src/a.rs", "src/b.rs"], checks_run: [], open_questions: [] },
    observed: {
      branch: "partner/codex/tsk-1", worktree: "/state/worktrees/p-tsk-1",
      cut_by: "branch cut by stack-partner from abc1234, not by a Tervin launch",
      sentence: "1 commit ahead of main", paths: ["src/a.rs", "src/c.rs"],
      differ: "observed but not reported: src/c.rs; reported but not observed: src/b.rs",
    },
  }));
  mount("implement");
  await waitFor(() => expect(screen.getByTestId("partner-differ").textContent).toBe(
    "observed but not reported: src/c.rs; reported but not observed: src/b.rs"));
  expect(screen.getByTestId("partner-observed").textContent).toContain("src/c.rs");
});

it("a_finished_run_leads_with_its_exit_sentence_and_quotes_the_wrapper", async () => {
  vi.spyOn(api, "partnerCheck").mockResolvedValue(sheet());
  const printed = ["partner: codex review of main..HEAD", "findings: 0 (candidates: verify each before it counts)",
    "run: 20261217T101500Z-a1b2c3d4 (once you have verified the findings: stack-partner accept 20261217T101500Z-a1b2c3d4, or reject 20261217T101500Z-a1b2c3d4 --reason <code>)"];
  vi.spyOn(api, "partnerAnswer").mockResolvedValue(run({
    sentence: "codex returned 0 candidate findings. None counts until it is verified.", printed,
    answer: { kind: "findings", findings: [] },
  }));
  mount();
  const lead = await screen.findByTestId("partner-sentence");
  const panel = screen.getByTestId("partner-run");
  expect(panel.firstElementChild).toBe(lead);
  expect(lead.textContent).toBe("codex returned 0 candidate findings. None counts until it is verified.");
  expect(panel.textContent).toContain("stack-partner printed");
  const lines = screen.getAllByTestId("partner-printed").map((l) => l.textContent);
  expect(lines).toEqual(printed);
});

it("a_space_typed_between_two_scope_globs_is_kept", async () => {
  vi.spyOn(api, "partnerAnswer").mockResolvedValue(null);
  const check = vi.spyOn(api, "partnerCheck").mockResolvedValue(sheet());
  mount("implement");
  const scope = screen.getByRole("textbox", { name: "Scope (globs, space-separated)" }) as HTMLInputElement;
  fireEvent.change(scope, { target: { value: "src/*" } });
  fireEvent.change(scope, { target: { value: "src/* " } });
  expect(scope.value).toBe("src/* ");
  fireEvent.change(scope, { target: { value: "src/* tests/*" } });
  await waitFor(() => expect(check).toHaveBeenLastCalledWith("task-a", expect.objectContaining({ scopes: ["src/*", "tests/*"] })));
});

it("when_a_run_ends_the_sheet_is_read_again_for_a_new_launch", async () => {
  let current = run({ running: true, exit: null });
  vi.spyOn(api, "partnerAnswer").mockImplementation(async () => current);
  let changed = () => {};
  vi.spyOn(api, "onPartnerChanged").mockImplementation(async (f) => { changed = f; return () => {}; });
  const check = vi.spyOn(api, "partnerCheck").mockResolvedValue(sheet());
  mount();
  await waitFor(() => expect(screen.getByTestId("partner-running")).toBeTruthy());
  await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  current = run();
  await act(async () => { changed(); });
  await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
});
