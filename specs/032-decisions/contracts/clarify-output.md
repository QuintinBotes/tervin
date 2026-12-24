# Contract: what a Clarify Thread is asked to return (US4)

The prompt (shown in the launch modal before any send) names the feature's `spec.md`,
`/speckit-clarify`'s question rules (`.claude/skills/speckit-clarify/SKILL.md:131-157`, from the copy
installed for the routed host) and this JSON shape for the last assistant message:

```json
{ "questions": [ {
    "question": "string",
    "options": [ { "label": "A", "description": "string", "consequences": "string" } ],
    "recommendation": { "option": "A", "reason": "string" },
    "changes": "implementation | proof | authority | scope",
    "evidence": ["path:line"]
} ] }
```

The prompt says the rows show the whole queue at once, departing from the skill's one at a time
(`SKILL.md:143`).

Reading: each element becomes a `spec_questions` row with `source: "clarify"` and the rest in
`detail`. A message that does not parse to this shape becomes one raw row whose text is the
message, and no question is made from a guess. More than five are all kept and the row says
spec-kit asks five.
