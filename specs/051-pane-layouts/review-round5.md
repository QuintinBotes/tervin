# Spec 051 review, round 5 (T041 only)

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-051-review-brief-round5.txt` (codex-cli 0.169.0; 134,061 tokens) against 96cca9b on spec-051-pane-layouts. The final answer is recorded below unedited.

```

1. **A — CLOSED as a design amendment.** At [review-gate.md:449](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/review-gate.md:449), `cwd: "build\u2800"` and resolved `"/repos/shop/build\u2800"` must draw a bordered `U+2800` mark. A command containing it remains unchanged when typed. The named regression covers commands and both directory forms.

2. **B — OPEN, P2.** `pre-wrap` does not guarantee that every space occupies displayed width: trailing spaces hang, and overflowing spaces may have their advance widths visually collapsed. `break-spaces` expressly prevents this. [CSS Text §4.1.2](https://www.w3.org/TR/css-text-3/#white-space-phase-2)

   Concrete command: `"printf '%s' 'a" + " ".repeat(128) + "b'"`, displayed in a 40ch line. Its quoted spaces can overflow at the wrap and visually collapse while all 128 remain in the typed command.

   The tests specified at [review-gate.md:450](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/review-gate.md:450) improve on `textContent` alone: computed `white-space` detects ordinary collapsing styles. **They still do not distinguish preserved display from hanging/collapsed overflow under `pre-wrap`.** Require `break-spaces` and a rendering regression at a constrained width.

3. **Committed names after Open — sound for the stated scope.** The normative decision at [review-gate.md:454](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/review-gate.md:454) drops a pane name or title containing an escape-set character and uses “Shell”. Thus `name: "Logs\u202E"` cannot survive as that pane’s header or tab-strip name. Requiring the review to identify the affected pane and explain the substitution states the behavior honestly. This is a design requirement, not implemented behavior yet.

4. **Another missing character — U+FFFC OBJECT REPLACEMENT CHARACTER, category So; new P2.** It is neither default-ignorable nor otherwise in the amended escape set. [Unicode’s classification](https://www.unicode.org/reports/tr8/tr8-3.html#Object%20Replacement%20Character)

   Concrete input: `cwd: "build\ufffc"`, with a resolved answer `"/repos/shop/build\ufffc"`. The specified renderer leaves U+FFFC unchanged. On this machine, CoreText shapes it into Menlo glyph 3058: **zero ink bounds, empty outline, and a space-sized advance**. The bundled Inter and JetBrains Mono subsets lack this character. Together with [WebKit’s CoreText glyph mapping](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/graphics/coretext/GlyphPageCoreText.cpp), this establishes an unannotated blank destination under the specified rendering path. That presentation conclusion is inferred from the font and renderer evidence; T041 itself is unbuilt.

   Add U+FFFC to the presentation escapes and test written/resolved paths. U+1D159 is also outside the set, but this machine draws a visible fallback placeholder for it; I do **not** grade that candidate P2.

**NO-GO for T041:** B remains open, and U+FFFC supplies another concrete blank-character omission. No new P1 finding. Read-only inspection and in-memory probes only; no files changed or full suites run.

```
