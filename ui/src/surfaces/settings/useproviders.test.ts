/**
 * What a Model providers row says, decided from the host's answer and nothing else.
 *
 * Spec 009's honesty claims live here, in the pure functions, because a sentence composed in
 * a component is one no test can put a value into. Two of them carry the feature: a pill
 * that says a provider was reached exists only after a reply with its time, and "No key" is
 * said only where both halves of it were observed (the variable unset where Tervin and the
 * login shell looked, and the CLI absent from both PATHs). Every other failure says what it
 * could not establish.
 *
 * Real wire shapes throughout, in the spelling `providers.rs` serialises.
 */

import { describe, expect, it } from "vitest";
import type * as api from "../../lib/api";
import {
  PROVIDER_PILLS,
  actionOf,
  buttonLabelFor,
  localPillFor,
  localSubFor,
  pillFor,
  subFor,
} from "./useProviders";

const AT = "2026-11-16T09:41:07Z";

function anthropic(over: Partial<api.ProviderRow> = {}): api.ProviderRow {
  return {
    provider: "anthropic",
    name: "Anthropic",
    runtimes: ["claude-code", "claude-code-acp"],
    variable: { name: "ANTHROPIC_API_KEY", set: true, named_by: [] },
    cli: { binary: "claude", located: { kind: "on_path", value: "/usr/local/bin/claude" } },
    tests: [
      { kind: "request", host: "api.anthropic.com", path: "/v1/models", variable: "ANTHROPIC_API_KEY" },
      { kind: "cli", command: "claude auth status --json" },
    ],
    endpoints: [],
    ...over,
  };
}

function result(over: Partial<api.TestResult>): api.TestResult {
  return {
    kind: "request",
    outcome: "answered",
    models: 6,
    more: false,
    reason: null,
    from: "tervin",
    checked_at: AT,
    ...over,
  };
}

const EVERY_OUTCOME: api.TestOutcome[] = [
  "answered",
  "refused",
  "undecided",
  "signed_in",
  "not_signed_in",
  "variable_unset",
  "variable_unusable",
  "could_not_check",
];

const LOCATED: (api.Located | null)[] = [
  null,
  { kind: "on_path", value: "/usr/local/bin/codex" },
  { kind: "on_login_path", value: "/opt/homebrew/bin/codex" },
  { kind: "not_installed" },
  { kind: "unproven", value: { reason: "`/bin/zsh` did not answer within 10s" } },
];

describe("the pill", () => {
  it("a_row_nobody_has_tested_says_not_tested_and_never_connected", () => {
    for (const located of LOCATED) {
      for (const set of [true, false]) {
        const row = anthropic({
          variable: { name: "ANTHROPIC_API_KEY", set, named_by: ["work"] },
          cli: { binary: "claude", located },
        });
        // A saved name, a set variable and an installed CLI earn nothing (SC-003).
        expect(pillFor(row, null).label).toBe("Not tested");
      }
    }
  });

  it("connected_and_signed_in_are_reachable_only_from_a_test_result_with_a_time", () => {
    const reached = new Set<string>();
    for (const outcome of EVERY_OUTCOME) {
      for (const checked_at of [AT, ""]) {
        for (const located of LOCATED) {
          const row = anthropic({ cli: { binary: "claude", located } });
          const label = pillFor(row, result({ outcome, checked_at })).label;
          if (label === "Connected" || label === "Signed in") {
            expect(checked_at, `${outcome} drew ${label} with no time`).not.toBe("");
            reached.add(`${outcome}:${label}`);
          }
        }
      }
    }
    // Each from exactly the one outcome that is a reply saying so.
    expect([...reached].sort()).toEqual(["answered:Connected", "signed_in:Signed in"]);
  });

  it("every_pill_is_one_of_the_seven", () => {
    expect(Object.keys(PROVIDER_PILLS).sort()).toEqual(
      [
        "Connected",
        "Signed in",
        "Partial",
        "Not reached",
        "No key",
        "Not tested",
        "Nothing answering",
      ].sort(),
    );
    for (const outcome of [...EVERY_OUTCOME, null]) {
      for (const located of LOCATED) {
        const row = anthropic({ cli: { binary: "claude", located } });
        const pill = pillFor(row, outcome ? result({ outcome }) : null);
        expect(PROVIDER_PILLS[pill.label]).toBe(pill.state);
      }
    }
    // None of the seven is drawn in a state the Pill component makes glow.
    for (const state of Object.values(PROVIDER_PILLS)) {
      expect(["running", "waiting", "executing"]).not.toContain(state);
    }
  });
});

describe("the sentence under a row", () => {
  it("a_401_reads_could_not_establish_with_the_status_and_never_no_key", () => {
    // Unset in Tervin's environment and the CLI absent: the two halves "No key" needs,
    // except the variable was found and the host said 401. That is not an absence of a key.
    const row = anthropic({
      variable: { name: "ANTHROPIC_API_KEY", set: false, named_by: [] },
      cli: { binary: "claude", located: { kind: "not_installed" } },
    });
    const answer = result({ outcome: "undecided", reason: "the provider answered 401 Unauthorized" });
    const sub = subFor(row, answer);
    expect(sub).toContain("Could not establish what is at api.anthropic.com");
    expect(sub).toContain("401");
    expect(sub).not.toMatch(/no key/i);
    expect(pillFor(row, answer).label).toBe("Not reached");
  });

  it("no_key_is_said_only_when_the_variable_is_unset_and_the_cli_was_observed_absent", () => {
    const codex = (located: api.Located | null): api.ProviderRow =>
      anthropic({
        provider: "openai",
        name: "OpenAI",
        variable: { name: "OPENAI_API_KEY", set: false, named_by: [] },
        cli: { binary: "codex", located },
        tests: [{ kind: "request", host: "api.openai.com", path: "/v1/models", variable: "OPENAI_API_KEY" }],
      });
    const unset = result({ outcome: "variable_unset", models: 0, from: null });

    const both = codex({ kind: "not_installed" });
    expect(pillFor(both, unset).label).toBe("No key");
    expect(subFor(both, unset)).toBe("No key set. codex not found on PATH either.");

    for (const located of LOCATED.filter((l) => l?.kind !== "not_installed")) {
      const row = codex(located);
      expect(pillFor(row, unset).label, JSON.stringify(located)).not.toBe("No key");
      expect(subFor(row, unset)).not.toMatch(/no key/i);
      expect(subFor(row, unset)).toContain("OPENAI_API_KEY is not set in your environment");
    }
    for (const outcome of EVERY_OUTCOME.filter((o) => o !== "variable_unset")) {
      expect(pillFor(both, result({ outcome })).label, outcome).not.toBe("No key");
    }

    // A login shell that did not answer established nothing about the variable.
    const silent = result({
      outcome: "could_not_check",
      reason: "`/bin/zsh` did not answer within 10s",
      from: null,
    });
    expect(subFor(both, silent)).toBe(
      "Could not check whether OPENAI_API_KEY is set: `/bin/zsh` did not answer within 10s.",
    );
    expect(pillFor(both, silent).label).toBe("Not tested");
  });

  it("an_unproven_cli_reads_could_not_check_with_its_reason", () => {
    const row = anthropic({
      cli: { binary: "claude", located: { kind: "unproven", value: { reason: "`/bin/zsh` did not answer within 10s" } } },
    });
    const sub = subFor(row, null);
    expect(sub).toContain("Could not check whether claude is installed: `/bin/zsh` did not answer within 10s.");
    expect(sub).not.toMatch(/not found|not installed/i);

    const unread = subFor(anthropic({ cli: { binary: "claude", located: null } }), null);
    expect(unread).toContain("Tervin has not read your login shell's PATH yet, so it did not look for claude.");
    expect(unread).not.toMatch(/not found|not installed/i);
  });

  it("a_cli_answer_reads_signed_in_and_names_the_command_that_said_so", () => {
    const row = anthropic();
    const answer = result({ kind: "cli", outcome: "signed_in", models: 0, from: null });
    expect(subFor(row, answer)).toMatch(/^claude auth status --json reports signed in, \d\d:\d\d\.$/);
    expect(pillFor(row, answer).label).toBe("Signed in");
    expect(subFor(row, answer)).not.toMatch(/reached|connected/i);
  });

  it("an_unusable_variable_says_why_and_never_quotes_the_value", () => {
    const row = anthropic();
    const answer = result({
      outcome: "variable_unusable",
      models: 0,
      reason: "holds more than one line",
      from: "login_shell",
    });
    expect(subFor(row, answer)).toBe(
      "ANTHROPIC_API_KEY in your login shell holds more than one line, so nothing was sent.",
    );
    expect(pillFor(row, answer).label).toBe("Not tested");
  });

  it("a_reply_with_more_says_listed_in_this_reply", () => {
    const row = anthropic();
    const once = subFor(row, result({ models: 20, more: true }));
    expect(once).toMatch(
      /^Reached api\.anthropic\.com, 20 models listed in this reply, \d\d:\d\d; the provider says there are more\.$/,
    );
    expect(subFor(row, result({ models: 1 }))).toMatch(/^Reached api\.anthropic\.com, 1 model listed, \d\d:\d\d\.$/);
    expect(subFor(row, result({ models: 6, from: "login_shell" }))).toMatch(
      /^Reached api\.anthropic\.com, 6 models listed, \d\d:\d\d\. The key was read from your login shell\.$/,
    );
  });

  it("before_a_test_the_row_says_who_manages_sign_in_and_where_the_variable_is_named", () => {
    const row = anthropic({ variable: { name: "ANTHROPIC_API_KEY", set: true, named_by: ["work", "ci"] } });
    expect(subFor(row, null)).toBe(
      "claude manages its own sign-in; Tervin does not read it. ANTHROPIC_API_KEY is set in " +
        "Tervin's environment, named by profile 'work', 'ci'.",
    );
    const unset = anthropic({ variable: { name: "ANTHROPIC_API_KEY", set: false, named_by: [] } });
    expect(subFor(unset, null)).toContain("ANTHROPIC_API_KEY is not set in Tervin's environment.");
  });
});

describe("the buttons", () => {
  it("a_row_with_both_tests_labels_each_button_with_what_it_will_do", () => {
    const row = anthropic();
    const [request, cli] = row.tests;
    expect(buttonLabelFor(request!, row)).toBe("Test: GET api.anthropic.com/v1/models with ANTHROPIC_API_KEY");
    expect(actionOf(request!)).toBe("request");
    expect(buttonLabelFor(cli!, row)).toBe("Test: claude auth status --json");
    expect(actionOf(cli!)).toBe("cli_status");

    // Where Tervin's environment lacks it, the press may read the login shell, and the
    // label says so before anything runs (plan Q5).
    const unset = anthropic({ variable: { name: "ANTHROPIC_API_KEY", set: false, named_by: [] } });
    expect(buttonLabelFor(unset.tests[0]!, unset)).toBe(
      "Test: GET api.anthropic.com/v1/models with ANTHROPIC_API_KEY, read from your login shell " +
        "if Tervin's environment does not have it",
    );
  });
});

function endpoint(
  name: string,
  presence: api.Presence,
  over: Partial<api.EndpointRow> = {},
): api.EndpointRow {
  const answered = presence.kind === "observed";
  return {
    runtime_id: `local-${name}`,
    name,
    address: presence.kind === "absent" ? null : `http://127.0.0.1:${name.length}000`,
    presence,
    observation: { models: answered ? 2 : 0, product: null, unset_key_variable: null },
    ...over,
  };
}

function local(endpoints: api.EndpointRow[]): api.ProviderRow {
  return {
    provider: "local",
    name: "Local",
    runtimes: endpoints.map((e) => e.runtime_id),
    variable: null,
    cli: null,
    tests: [],
    endpoints,
  };
}

const LM_STUDIO = endpoint("LM Studio", { kind: "observed" }, {
  address: "http://127.0.0.1:1234",
  observation: { models: 2, product: "LM Studio", unset_key_variable: null },
});
const OLLAMA = endpoint("Ollama", { kind: "absent" });
const SILENT = endpoint("127.0.0.1:8080", { kind: "unproven", reason: "operation timed out" }, {
  address: "http://127.0.0.1:8080",
});

describe("the Local row", () => {
  it("the_local_row_names_only_what_answered", () => {
    const row = local([OLLAMA, LM_STUDIO]);
    // Answered first, then refused, whatever order the probe returned them in. The refused
    // row carries no address (the host keeps it off the wire), so it is named by its label
    // and claims nothing about what answered there.
    expect(localSubFor(row, AT)).toBe(
      "LM Studio at http://127.0.0.1:1234 answered with 2 models. Not answering: Ollama.",
    );
    expect(localPillFor(row, AT).label).toBe("Partial");
  });

  it("a_row_where_nothing_answered_is_nothing_answering_and_muted", () => {
    const row = local([OLLAMA, endpoint("vLLM", { kind: "absent" })]);
    expect(localSubFor(row, AT)).toBe("Not answering: Ollama, vLLM.");
    const pill = localPillFor(row, AT);
    expect(pill.label).toBe("Nothing answering");
    expect(pill.state).toBe("draft");
  });

  it("every_address_answering_is_connected", () => {
    const row = local([LM_STUDIO, endpoint("Jan", { kind: "observed" })]);
    expect(localPillFor(row, AT).label).toBe("Connected");
  });

  it("an_undecided_address_reads_could_not_establish_and_is_not_an_absence", () => {
    const row = local([OLLAMA, SILENT, LM_STUDIO]);
    expect(localSubFor(row, AT)).toBe(
      "LM Studio at http://127.0.0.1:1234 answered with 2 models. Not answering: Ollama. " +
        "Could not establish what is at http://127.0.0.1:8080: operation timed out.",
    );
    // Nothing answered and one could not be read: that is not "nothing answering".
    const unread = local([OLLAMA, SILENT]);
    expect(localPillFor(unread, AT).label).toBe("Not reached");
    expect(localSubFor(unread, AT)).not.toContain("Not answering: 127.0.0.1:8080");
  });

  it("an_endpoint_is_named_by_the_product_its_reply_gave_and_otherwise_by_its_address", () => {
    const anonymous = endpoint("LM Studio", { kind: "observed" }, {
      address: "http://127.0.0.1:1234",
      observation: { models: 1, product: null, unset_key_variable: null },
    });
    // The configured label "LM Studio" is what Tervin looked for, not what answered.
    expect(localSubFor(local([anonymous]), AT)).toBe("http://127.0.0.1:1234 answered with 1 model.");
  });

  it("an_unset_key_variable_is_named_on_the_local_row", () => {
    const keyed = endpoint("corp", { kind: "unproven", reason: "401 Unauthorized" }, {
      address: "https://models.corp.example",
      observation: { models: 0, product: null, unset_key_variable: "CORP_KEY" },
    });
    expect(localSubFor(local([keyed]), AT)).toContain(
      "CORP_KEY is not set in the environment Tervin was launched in, so requests to " +
        "https://models.corp.example carry no key.",
    );
  });

  it("before_any_discovery_the_local_row_says_discovery_has_not_run", () => {
    const row = local([]);
    expect(localSubFor(row, null)).toBe("Discovery has not run in this window yet.");
    expect(localPillFor(row, null).label).toBe("Not tested");
    // An endpoint list with no discovery time behind it is not drawn as an answer either.
    expect(localPillFor(local([LM_STUDIO]), null).label).toBe("Not tested");
  });
});
