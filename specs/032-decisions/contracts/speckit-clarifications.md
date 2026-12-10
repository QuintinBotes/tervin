# Contract: what Save writes into a spec-kit spec.md (US2)

Source of the grammar: `.claude/skills/speckit-clarify/SKILL.md:187-189`.

Inputs: the feature's `spec.md` bytes whose `spec_hash` equals `file_sha256`; the list of that
feature's `speckit-marker` decisions with `written_to_file_at IS NULL`, in `created_at` order;
today's local date `D`.

Output: the same bytes with only these lines inserted, everything else unchanged:

1. If no line equals `## Clarifications`, insert `## Clarifications` followed by a blank line:
   - after the `## Context` section, immediately before the next line beginning `## `, where a
     line `## Context` exists; else
   - immediately before the first line beginning `## User Scenarios & Testing`; else
   - at the end of the file, preceded by a blank line if the file does not end in one.
2. If no `### Session D` exists under it, append `### Session D` and a blank line after the last
   `### Session` block of the section (or directly under the heading when there is none).
3. Under `### Session D`, append one line per decision: `- Q: <marker text verbatim> → A: <answer>`
   (U+2192 arrow, single spaces).

Never written: the requirement line holding the marker, any other section, any other file.
The marker stays in place; 001's parser reads it resolved because its bullet now exists.
