# A High line always asks, whatever an allow rule says

Issue #101, spec 006 T027. The owner's answer of 2026-12-22: "No, always ask".

## The change

`RulesEngine::decide` in `crates/rules-engine/src/policy.rs`, step 4. An allow rule was held back
only on a line rated Critical. It is now held back on any line the classifier asks about, which is
High and Critical (`RiskAssessment::requires_confirmation`). The request says which rule it did not
honour, and the rating. A project's allow is not named, as before: that would ask its vouch, which
reads the database (#654).

## What stays as it was

- Deny rules, ask rules and grants are read before allow rules. "Allow for this task" on a High line
  is a person's answer to that line and still stands for its scope.
- A check the person switched off in Settings does not ask, so an allow rule there changes nothing.
  Without this, writing an allow would bring the question back, which it did for a Critical check
  before this change (`sudo ls` with `built_in.sudo` off).
- A control-socket verb (`match: control`) is decided by its own rule at any rating but Critical.
  Such a rule is the only way to allow `launch-task` or `send-key` ahead, and it names one request
  byte for byte.
- Policy sets already approved keep their approval. No stored format changes.

## More than command lines

The owner's answer was about commands. The same restriction covers every other action the engine
rates High, such as an agent's `Read .env`, a line it cannot read and a screen-control act, because
Critical already does and because a rule that let a credential be read ahead while asking about
`rm -rf build` would hold back the smaller thing. It is the stricter reading, and it is one
condition to narrow.

## Review, 2026-12-22

One read-only Codex review: NO-GO, with no P1. P2, an allow bringing back a switched-off question:
fixed. P2, more than command lines: kept, for the reason above. P3, a test that did not name the
deciding rule, and two sentences in the documents: fixed. The fixes were read by the coordinator and
not reviewed again.

## What this costs

An allow rule over a command now decides only lines Tervin would have let through anyway, apart
from naming the rule in the audit. Somebody whose approved `.tervin/policy.yaml` allows, say,
`rm -rf build` is asked again.

## Tests

`an_allow_rule_never_decides_a_line_the_classifier_asks_about`,
`an_allow_rule_decides_a_line_that_asks_only_where_its_check_is_switched_off`,
`a_project_allow_decides_only_when_vouched_for_and_never_a_line_that_asks`; the control rule's own
tests are unchanged. Tests that used `rm -rf build` to show an allow working now use a line the
classifier does not ask about and read the name of the rule that decided.
