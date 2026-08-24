/**
 * What in the tree proves a specification landed.
 *
 * `SPECS_IN_THE_CHANGELOG` and `SPECS_IN_THE_README` both accept two kinds of answer per
 * specification: a `RegExp` the document has to satisfy, or a prose string saying why the
 * document owes the reader nothing. The `RegExp` is checked. **The prose string is not,
 * and cannot be** — there is no property of a sentence that says whether it is still true
 * — so once a specification is recorded as unbuilt, no amount of building it will redden
 * either guard.
 *
 * That is not a hypothetical. It happened four times on one branch. `29` landed as a file
 * explorer with a chord and a gitignore toggle while the changelog still said "a file
 * explorer nobody can open"; `30`, `31` and `32` landed as an update check, tmux control
 * mode and a gated control socket while all three still read "announces nothing until code
 * lands". Every guard was green for all of it, because a placeholder is an accepted answer
 * that no assertion can fail.
 *
 * This table is the missing half: for each specification, **the file whose presence in the
 * tree means the code arrived**. A "not built" answer is then a claim about the tree rather
 * than a sentence about somebody's intention, and a claim about the tree is something a
 * test can hold. The idiom is `roadmap-status.test.ts`'s `OVERTAKEN`, one file over — a
 * proof path, an optional pattern the file must still carry, and a clause naming what
 * landed — because that rule is the same rule aimed at `docs/HANDOFF.md`: a document
 * asking for work that is done.
 *
 * ## Why a module rather than a copy inside each test
 *
 * Both guards have the same hole and would need the same anchors. "Two lists cannot
 * disagree if there is one" is this repository's own rule about `SURFACES`, and it was
 * written down after a second copy of a list fell a member behind. As of this pass only
 * `docs.changelog.test.ts` reads this table; `docs.readme.test.ts` has the identical hole
 * and can read the same entries without a second set being maintained beside it.
 *
 * ## The two answers, and why a string is one of them
 *
 * A [`SpecProof`] names the anchor. A plain string is the other honest answer: **no file
 * can settle this one**, and the string says why. A documentation pass and a security
 * re-audit both change files that already existed, so nothing's presence separates the
 * pass having run from it never having been scheduled — and inventing an anchor for one
 * would be a check that cannot fire dressed up as a check that can.
 *
 * ## What this cannot catch, stated rather than discovered later
 *
 * An anchor for a specification that has **not** landed is a prediction — the path the
 * code is expected to arrive at. That is the useful case, since it is what makes the next
 * placeholder redden by itself. It is also the case nothing here can verify: a prediction
 * whose path is never taken, or is renamed before the code lands, stays silent for exactly
 * as long as the specification stays unbuilt. The companion test in `docs.changelog.test.ts`
 * therefore holds anchors for specifications already recorded as landed, where a rename is
 * a rule going quiet, and holds nothing about the rest, where an absent file is the state
 * the rule exists to watch for.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI.
 */

/**
 * The specifications nobody has run yet, which is the only claim a document is allowed to
 * make about one having not happened.
 *
 * `SPECS_IN_THE_README` answers a specification with a sentence when the README owes it no
 * line, and two very different sentences take that shape: "it ran, and its output is
 * corrections rather than a section" and "nobody has run it". Only the second is a claim
 * about the world, and it is the one that rots — `33-docs-sweep.md` was recorded as
 * "written down on 2026-08-19 and not run" in the very changeset that is its output, while
 * `docs.changelog.test.ts`'s table beside it already said the pass corrects entries rather
 * than adding one. Two tables, two answers, and nothing could say which was true, because
 * both were prose.
 *
 * So the claim moves here, next to the anchors, where the tree can be asked about it: a
 * specification named below must have no [`SpecProof`] whose file is present, and a
 * sentence claiming non-occurrence must name a specification below. Writing the placeholder
 * therefore costs a line in this file, which is the one place that already knows what would
 * contradict it.
 *
 * One guard reads it today, for the same reason only one read `SPEC_EVIDENCE` when it was
 * written: the other table has no sentence of this shape in it yet.
 */
export const NOT_YET_RUN: readonly string[] = [
  // Written down on 2026-08-19. SECURITY.md is where its findings land, and nothing in the
  // tree can anchor a re-audit of code that already shipped — which is why the rule that
  // reads this list also asks that no anchor exists.
  "34-security-review.md",
  // Written 2026-08-22 from the owner's first session with the built application.
  // Unlike the entry above these four DO carry anchors, and the anchors are
  // predictions: each names a file that does not exist yet, so the second assertion
  // below stays quiet until the code lands and then reddens on the commit that lands
  // it. That is the whole mechanism — a placeholder that expires by itself.
];

/** The file that means a specification's code is in the tree, and what arrived with it. */
export interface SpecProof {
  /** Repository-relative path to the file whose presence means the code landed. */
  proof: string;
  /**
   * What that file must still contain.
   *
   * Needed wherever the path predates the specification — `FileExplorer.tsx` and
   * `ssh.rs` both existed before the work that is being anchored on them — because
   * existence proves nothing about a file that was already there. Omitted where the file
   * itself arrived with the work.
   */
  holds?: RegExp;
  /** What landed, in the words a failure message can hand to whoever has to write the entry. */
  built: string;
}

/**
 * Specification file name → the anchor, or why no file is one.
 *
 * Keyed on the file name in `docs/v1/specs/` so a rename fails rather than drifting, and
 * held to that directory by a test. Only two groups are listed: every specification a
 * document currently records as owing no entry, which is where the rule does its work, and
 * the recently landed ones whose anchors this pass established. A specification already
 * recorded with a `RegExp` in both guards is being checked by those guards directly, and an
 * anchor for it would assert nothing they do not.
 */
export const SPEC_EVIDENCE: Record<string, SpecProof | string> = {
  "12-docs-truth.md":
    "a pass over prose for claims that are false. Every file it touched already existed, " +
    "so no file's presence separates the pass having run from it never having been " +
    "scheduled.",
  "13-security-sweep.md":
    "a re-audit of shipped code. What it changed is anchored by the thing it changed, " +
    "and a sweep that found nothing leaves the tree exactly as it was.",
  "22-token-baseline.md":
    "a repair of the design tokens, filed under the Paper Chrome entry rather than one " +
    "of its own. Code did land; what the guards record is where a reader is told about " +
    "it, and no file's presence decides that.",
  "24-docs-describe-what-exists.md":
    "the pass that wrote the Unreleased section. Its output is the document doing the " +
    "checking, so there is nothing outside it to point at.",
  "29-explorer-and-notifications.md": {
    // The two files the explorer is drawn from both predate this work, so neither says
    // anything by existing. This one arrived with it: the lazy per-directory fetch had no
    // test at all before, which is why a green suite was not checking it.
    proof: "ui/src/components/explorer.expand.dom.test.tsx",
    holds: /expanding_a_directory_reads_that_directory/,
    built:
      "the explorer column with its own chord, git's own ignore rules behind an Ignored " +
      "toggle, and a tree that reads a directory when you open it",
  },
  "30-reach.md": {
    proof: "crates/tervin-app/src/update.rs",
    holds: /CONSENT_KEY: &str = "updates\.check"/,
    built:
      "an update check that is off until consented to, names both versions and your own " +
      "install route, and downloads nothing",
  },
  "31-power-terminal.md": {
    proof: "crates/session-manager/src/tmux_control.rs",
    // The note, not the module: `capability()` returning `Unknown` for everything would
    // leave the file in place and the feature gone.
    holds: /Stage one, exercised against tmux/,
    built:
      "tmux control mode at stage one, OSC 9;4 progress shown as the program stated it, " +
      "two-chord and parameterized bindings, a scrollback control, a `.terminal` import, " +
      "a Unicode picker and a palette from an image",
  },
  "32-automation.md": {
    proof: "crates/tervin-app/src/ctl.rs",
    holds: /SOCKET_NAME: &str = "ctl\.sock"/,
    built:
      "a gated `tervin ctl` socket, an AppleScript dictionary, Blocks proven over a real " +
      "sshd, one input box with a visible route, per-stanza port forwards, a measured " +
      "memory reduction and a written plugin decision",
  },
  "33-docs-sweep.md":
    "the pass this table was built during. A specification whose output is the guards " +
    "cannot be anchored by one of them.",
  "34-security-review.md":
    "a re-audit, the same shape as the earlier sweep: what it changes is anchored by the " +
    "thing it changed.",
  // The four below are predictions, which is the point: each names the file that will
  // exist when the code lands, so the commit that builds it is the commit that reddens
  // the "not built" answer above. Written 2026-08-22 from the owner's first session with
  // the built application.
  // The second prediction that was wrong, and it stayed quiet for two days because of
  // it. It named `ui/src/lib/project-root.ts`, on the reading that "one answer to which
  // project this is" would be a UI module. The work landed on 2026-08-22 and put the
  // answer in Rust instead — `project_root_for` beside the `enclosing_project` walk it
  // reuses, so choosing a project and following one cannot disagree — with the store
  // holding only the adoption path. So the predicted file never appeared, the guard
  // never reddened, and the tree went on saying a specification had not run four days
  // after it had. That is the failure mode of a prediction, and the fix is the same one
  // 39 needed: anchor on what was built.
  "36-project-root.md": {
    proof: "crates/tervin-app/src/state.rs",
    holds: /fn project_root_for\(/,
    built:
      "one answer to which project the window is in, followed from the focused pane and " +
      "read by the tag, the explorer, the status bar and a Thread's launch directory alike",
  },
  "37-agent-surface-truth.md": {
    proof: "ui/src/lib/severity.ts",
    holds: /refus/i,
    built:
      "a refusal that does not look like a usage update, a reasoning control that either " +
      "works or says why it cannot, a control that states its reason when pressed, and a " +
      "Thread that survives a restart or says it did not",
  },
  "38-feels-native.md": {
    proof: "ui/src/lib/drag.ts",
    holds: /setPointerCapture/,
    built:
      "a divider that tracks the pointer, a resizable explorer column, and a tree that " +
      "reads as a tree rather than a table of records",
  },
  // The prediction that was wrong, kept as a note because being wrong is what it was
  // for. It named `docs/HANDOFF-FORMAT.md`, on the reading that a handoff would become a
  // document with a format worth writing down. The specification asked for that to be
  // *decided* rather than assumed, and the decision went the other way: a handoff stays a
  // composer prefill, because the Plan surface means "a plan the agent proposed" and a
  // briefing for the next agent is not one. So there is no such file and there should not
  // be, and the anchor moves to something the work did produce.
  "39-say-what-it-does.md": {
    proof: "ui/src/design/base.css",
    holds: /\.empty-surface\b/,
    built:
      "a handoff that says what it is before what is in it and sends nothing before Send, " +
      "an empty surface placed as one, controls named after what they do rather than after " +
      "the invariant they uphold, and a Tasks surface that says which repository brought " +
      "its rows",
  },
  "35-zellij.md": {
    proof: "crates/session-manager/src/zellij.rs",
    holds: /pub fn args_for\(/,
    built:
      "zellij's four verbs, each rendered from the argv Tervin will run, and a " +
      "`layout.kdl` that opens as tabs",
  },
};
