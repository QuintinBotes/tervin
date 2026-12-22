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
  Without this, writing an allow would bring the question back.
- A control-socket verb (`match: control`) is decided by its own rule at any rating but Critical.
  Such a rule is the only way to allow `launch-task` or `send-key` ahead, and it names one request
  byte for byte.
- Policy sets already approved keep their approval. No stored format changes.

## What this costs

An allow rule over a command now decides only lines Tervin would have let through anyway, apart
from naming the rule in the audit. Somebody whose approved `.tervin/policy.yaml` allows, say,
`rm -rf build` is asked again.

## Tests

`an_allow_rule_never_decides_a_line_the_classifier_asks_about`,
`an_allow_rule_decides_a_high_line_only_where_its_check_is_switched_off`,
`a_project_allow_decides_only_when_vouched_for_and_never_a_line_that_asks`; the control rule's own
tests are unchanged. Tests that used `rm -rf build` to show an allow working now use a line the
classifier does not ask about and read the name of the rule that decided.
