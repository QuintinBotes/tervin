# Spec 037, US1: the policy file follows the classifier (2026-11-14)

A plan before code, because it changes `crates/rules-engine/src/policy.rs`. Nothing below is
written yet. What is written, and under review with it, is the classifier change in
`crates/rules-engine/src/classify.rs` (uncommitted): subshells, groups, `!`, process substitution,
upper-case program names, git's global options, and interpreters that run inline code are now
parsed rather than read as a first word.

## Why the policy file has to move

1. **A regression the classifier change introduced, since removed without this file.** `Segment.program` is again the name as typed and the classifier matches on `Segment.name` (`tests/program_rules.rs`), so point 1 below is history and only point 2 still needs `policy.rs`. As first written:
   **A regression the classifier change introduced.** `Segment.program` is now the lower-cased base
   name. `Pattern::Program` compares exactly (`policy.rs:96`, `&s.program == program`), so a user's
   rule naming `R` or `Rscript` matched `R script.R` before and matches nothing now. A deny rule
   that silently stops matching is a loosening, which is the one direction a hardening change may
   not move.
2. **The always-ask rules read raw text.** "Force push", "Hard reset" and "Git clean"
   (`policy.rs:~835-855`) are regexes over the command line: `git\s+push\b.*(--force\b|--mirror\b|\s-f\b)`
   and its two neighbours. They miss `git -C ../x push --force`, `git push -uf`, `git push origin
   +main`, `GIT push --force` and `git -C repo reset --hard`. These rules matter beyond the level:
   an always-ask rule is asked even when a grant covers the command.

## The change

- **`Pattern::Program`** compares through the classifier's own `program_name` on both sides, so a
  rule and a segment are normalised by one function. A rule written `R` matches `R`, `r` and
  `/usr/local/bin/R`. It can only match more than before the classifier change, never less.
- **The three git rules** stop being regexes over text and become a match on expanded segments:
  program `git`, subcommand from `Segment::git_subcommand()`, and the same force test the
  classifier uses (`--force`, `--force-with-lease`? no: see the question below; `--mirror`, a short
  cluster holding `f`, a refspec starting `+`). This needs a pattern the type does not have. Two
  ways:
  - (a) a new `Pattern` variant, `Git { subcommand, forced }`. It is serialised, so it is a change
    to what a rules file may contain and to the editor in spec 006.
  - (b) keep `Pattern::Regex` in the type and in users' files, and give the three default rules a
    private matcher: `default_rules()` builds them with an internal variant that is never
    serialised and never offered in the editor.
  **Proposed: (b).** It changes no file format and no IPC shape; the defaults are Tervin's own and
  can be exact. A user's regex rule keeps meaning what it says.

## Revision 2, after review round 1 (2026-11-14)

Round 1 is on record in `2026-11-14-r1-review-round1.md`: NO-GO for the classifier diff, for this
plan and for the write-path diff. What it changes here:

| Finding | Disposition |
|---|---|
| Option (b) hides what a default rule matches: `rules_list` would show a regex that does not describe the rule (P2) | **Accepted. (b) is withdrawn; (a) is the plan.** A rule Settings cannot describe truthfully is the honesty rule broken in the policy file |
| Question 3's premise was wrong: `--force\b` already matches `--force-with-lease`, because the hyphen after `force` is a word boundary | **Accepted.** Leaving the lease form out would remove an ask that exists today. The new rule asks for it, and a test pins that it asked before and asks after |
| Process substitution rewrites the host segment's text to `cat /dev/fd/63`, so a stored Allow regex such as `^cat <` stops covering `cat <(true)` | Accepted as a tightening: the command asks where it was allowed. Recorded in the classifier's tests; whether to match rules on the original text is the classifier fix's to report |
| Grant keys do not change (`find_grant` normalises whitespace only) | Noted; question 2 is closed |
| `git commit -c core.editor=vim` is rated lower than before | The old reading was a false positive (`-c` after `commit` names a commit to reuse, not configuration). Kept, with a test that pins both sides |

**The change, as (a).** One new serialised variant:

```rust
/// A git subcommand with a mark that makes it destructive, read from expanded segments.
Git { subcommand: String, mark: GitMark }   // GitMark: Force | Hard
```

`Force` on `push` is `--force`, `--force-with-lease`, `--force-if-includes`, `--mirror`, a short
cluster holding `f`, or a refspec starting `+`; on `clean` it is `--force` or a short cluster
holding `f`. `Hard` on `reset` is `--hard`. Each is the classifier's own test, called and not
copied, so the level and the rule cannot disagree about what a force push is. The three defaults
become `Git` rules; `Pattern::Regex` stays in the type and in every stored file and means what it
says.

What (a) costs, and each needs an answer before code:

1. **A stored rules file.** The variant is additive, so a file written today still reads. A file
   holding a `Git` rule does not read in a build older than this one. Whether the defaults are ever
   written to a person's file, or only built in memory, decides whether that can happen without
   anyone adding a rule by hand: to be read from `policy.rs` and `state.rs` and stated.
2. **The IPC shape.** `rules_list` returns `Pattern`, so the webview receives a kind it does not
   know. `ui/src` needs a sentence for it ("git push, forced") before the Rust lands, in one change.
3. **The editor in spec 006** is not built; when it is, `Git` is offered as a kind with two fields.

`Pattern::Program` needs no change: the regression that motivated it was removed inside
`classify.rs`.

## Revision 3, after review round 2 (2026-11-14)

Round 2 is on record in `2026-11-14-r1-review-round2.md`. The serialised variant was found sound
in principle and the plan NO-GO as written, on one P1 and four corrections of fact:

| Finding | Disposition |
|---|---|
| The replacement "Git clean" rule matched only `f` or `--force`. Today's regex also matches `d` and `x`, so `git clean -dx` under `clean.requireForce=false` asks today and would not have (P1) | **Accepted.** No mark may match less than the regex it replaces. `GitMark` gains `Clean`, which is any of `--force`, `-d`, `-x`, `-X` or a short cluster holding `f`, `d`, `x` or `X`. A test runs every form the old regex matched through the new rule |
| No rules file is read or written today: `AppState` builds the defaults in memory (`state.rs:1152`) and `rules_add` adds to the in-memory engine only (`commands.rs:3287`) | Accepted. Cost 1 is therefore about the future loader, not a file that exists: when persistence is built it must say what one unreadable rule does to the rest. Given an unknown variant, `Vec<PolicyRule>` fails as a whole today |
| `rules_list` already carries the pattern as `Record<string, unknown>` (`ui/src/lib/api.ts:524`), and Settings draws the effect, name and reason but no pattern (`ui/src/surfaces/settings/rules.tsx:164`) | Accepted. Cost 2 is a renderer that does not exist yet: the sentence for a `Git` rule needs its own row text and its own test, in the same change |
| The editor's two fields are `subcommand` and `mark`, with the valid pairs fixed | Accepted: `push`/`Force`, `reset`/`Hard`, `clean`/`Clean`. Any other pair is refused when a rule is built |
| The test list still expected a rule `R` to match `r` | Accepted, removed below. `Pattern::Program` is unchanged and compares the name as typed |

The same rule applies to the two others: `Force` on `push` and `Hard` on `reset` each match every
line their regex matches today, and that is a test, not an argument.

## Revision 4, after review round 3 (2026-11-15)

Round 3 (`2026-11-14-r1-review-round3.md`) showed that no set of parsed marks can match every line the three old regexes match: `git push --force-with-lease=refs/heads/main:deadbeef`, `git reset --harder`, `git clean --dry-run`, and even `echo 'git push --force'`, because the regexes read unanchored raw text. Preserving every old match is this plan's own requirement, so revision 4 takes the reviewer's first option:

**The three regex rules stay exactly as they are.** Three `Git` rules are added beside them, each asking for what its regex misses (`git -C x push --force`, `-uf`, `+refspec`, `git -C repo reset --hard`, `git -C repo clean -fdx`). A line asks if either matches. Nothing that asks today stops asking, by construction, and the old false positives stay false positives. `rules_list` returns six default ask rules, each drawn as what it is.

## Tests, each failing before the change

- `no_git_rule_matches_less_than_the_regex_it_replaces`: a table of every form the three old
  regexes match (`git clean -dx`, `-fd`, `-x`, `--force`; `git reset --hard`; `git push --force`,
  `--force-with-lease`, `--mirror`, `-f`), each asked about by the new rule under a workspace grant.
- `the_force_push_rule_sees_through_git_s_own_options_and_short_clusters`: the five forms above ask
  even under a workspace grant for the same text; `git push -u origin main` and `git -C x status` do
  not match.
- `a_push_with_a_lease_asked_before_and_asks_now`: `git push --force-with-lease` against the old
  regex and the new rule.
- `a_git_rule_is_listed_as_what_it_matches`: `rules_list` returns the `Git` variant, and the
  interface's sentence for it names the subcommand and the mark.
- `the_hard_reset_and_clean_rules_see_through_c`: `git -C repo reset --hard`, `git -C repo clean -fdx`.
- The existing policy tests pass unchanged.

## Questions for the review

1. Is there any rule or grant that matched before the classifier change and does not now, other
   than the `Pattern::Program` case? Check `explain.rs:283`, `blast.rs`, and every reader of
   `ParsedCommand.program` in `crates/tervin-app` and `ui/src`.
2. Does lifting `(…)`, `<(…)` and nested `$(…)` change the *normalised command text* a stored grant
   is keyed on (`policy.rs:745-761`), so that an existing "this workspace" grant stops or starts
   matching?
3. `--force-with-lease` is not in today's regex. Should it be asked about? It overwrites history
   too, with a check.
4. Does anything in the classifier diff rate a command *lower* than before? One lowered level is a
   finding whatever else it fixes.
5. Is (b) honest: can a person reading Settings tell that the three defaults match more than their
   displayed pattern says?

## Review brief (adversarial, read-only)

**Round 1 ran on 2026-11-14** (the owner ran it; `2026-11-14-r1-review-round1.md`): NO-GO on all
three. The fixes for the classifier and the write paths are being written against that record, and
this plan was revised above. Round 2 ran the same day (`2026-11-14-r1-review-round2.md`): NO-GO again
on all three, answered in revision 3 above and in a second set of fixes. **Round 3 is owed** before
any line of `policy.rs` changes. The round 1 brief:

1. **The classifier diff** (`git diff -- crates/rules-engine/src/classify.rs`). A command the diff
   now rates lower than before is a P1. Look for a disguise of a recursive delete of the home
   directory, or of a force push, that is still Low: quoting, a backslash before a newline,
   here-documents, the prefixes `command`, `builtin`, `exec`, `nohup` and `time`, `case` arms,
   look-alike Unicode letters, brace expansion, ANSI-C quoting. Look for a panic or unbounded
   recursion on deeply nested or unbalanced input. Look for a false positive that would make
   ordinary work ask constantly.
2. **This plan.** Answer its five questions against `policy.rs`, `explain.rs`, `blast.rs` and the
   readers of `ParsedCommand.program`. Say whether option (b) is sound.
3. **The write-path diff** (`git diff -- crates/tervin-app/src/commands.rs crates/tervin-app/tests`).
   Is there still a way for a committed symlink, a race between the check and the write, a hard
   link, or a path holding `..` to make `fs_write_text`, `plan_save` or `notebook_save` write
   outside the project? Does the home-directory refusal in `navigation_for` hold for a symlink to
   home, a trailing slash, and a path differing only in case on APFS?

Report: findings P1 to P3, each with file:line and a concrete input, then GO or NO-GO for the
classifier diff, for this plan, and for the write-path diff.
