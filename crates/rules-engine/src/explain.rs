//! The one sentence Guided mode is allowed to add under a command.
//!
//! `DESIGN.md` states the constraint and it is the whole design: *"In Guided mode add
//! exactly one plain-English sentence under a command: no jargon, no second sentence."*
//! A Guided mode that becomes chatty defeats it, and a Guided mode that produces a
//! sentence for every line becomes chatty the moment it meets a line it does not
//! understand — because the only way to always have something to say is to start
//! guessing.
//!
//! So this returns [`Option<String>`], and the `None` is load-bearing rather than a
//! fallback. Guided adds nothing under a command Tervin cannot describe. That is the
//! honest answer, and it is also the one that keeps the sentences worth reading: a line
//! under every command is furniture, a line under some of them is information.
//!
//! **Nothing here parses anything.** Every sentence is either the classifier's own
//! `reason`, restated, or a fixed clause from a table keyed on the program and
//! subcommand [`crate::classify::inspect`] already found. A second parser written to
//! produce readable English would eventually disagree with the one that gates an
//! agent's commands, and the disagreement would be invisible in the one place a user is
//! being told what a command does.

use tervin_core::RiskLevel;

use crate::classify::{ArgumentRole, LineParse};

/// A program and subcommand Tervin already models, and the clause that says so.
///
/// The three groups below are not a general command dictionary and must not grow into
/// one. Each entry is a program whose work Tervin *already does or already reads*, and
/// that boundary is what stops this file turning into a partial, stale copy of a set of
/// man pages — which is a thing that looks helpful and is wrong in exactly the places
/// nobody checks.
///
/// `subcommand` is matched against [`crate::classify::ParsedCommand::first_argument`].
/// `None` means the program alone decides the sentence whatever operands follow, which
/// is right for a test runner given a path and wrong for anything with subcommands — so
/// no program appears with both a `None` entry and a `Some` one.
struct Known {
    program: &'static str,
    subcommand: Option<&'static str>,
    sentence: &'static str,
}

/// Every entry, with the crate that earns it.
///
/// **What is deliberately absent, so nobody adds it back as an oversight.** `git push`
/// is not here: `git push origin :main` deletes a branch on the remote and carries no
/// flag to say so, so any single clause about pushing commits is wrong for a line this
/// table cannot tell apart. `git restore` and `git branch` are out for the same reason
/// one step further — `--staged` and `-d` invert them — and `git commit --amend`
/// rewrites the commit it appears to add. None of those gets a sentence from this table,
/// which is the correct answer and not a gap; since spec 054 the classifier's own reason
/// speaks for each that it reads (`git push origin :main` is a deletion, and every push is
/// one Tervin did not read).
const KNOWN: &[Known] = &[
    // git, through `git-service`: these four subcommands are the reads and the write
    // that crate performs itself, so the clause describes Tervin's own behaviour.
    Known {
        program: "git",
        subcommand: Some("status"),
        sentence: "Lists the files in this project that have changed since the last commit.",
    },
    Known {
        program: "git",
        subcommand: Some("diff"),
        sentence: "Shows what has changed, line by line.",
    },
    Known {
        program: "git",
        subcommand: Some("log"),
        sentence: "Lists the commits already recorded in this project.",
    },
    Known {
        program: "git",
        subcommand: Some("add"),
        sentence: "Marks files to be included in the next commit, and commits nothing.",
    },
    // cargo and the test runners, through `block-engine`: it parses rustc's diagnostics
    // and cargo's, jest's and pytest's test summaries out of the output these produce,
    // so it already models what they are for.
    Known {
        program: "cargo",
        subcommand: Some("build"),
        sentence: "Compiles this project and reports the errors it finds.",
    },
    Known {
        program: "cargo",
        subcommand: Some("check"),
        sentence: "Compiles this project far enough to find errors, without producing a binary.",
    },
    Known {
        program: "cargo",
        subcommand: Some("run"),
        sentence: "Compiles this project and then runs it.",
    },
    Known {
        program: "cargo",
        subcommand: Some("test"),
        sentence: "Runs this project's tests.",
    },
    // `npm test` runs whatever script the project named "test", which is not always a
    // test run — so the clause names the script rather than claiming what it does.
    Known {
        program: "npm",
        subcommand: Some("test"),
        sentence: "Runs the test script this project defines.",
    },
    Known {
        program: "pnpm",
        subcommand: Some("test"),
        sentence: "Runs the test script this project defines.",
    },
    Known {
        program: "yarn",
        subcommand: Some("test"),
        sentence: "Runs the test script this project defines.",
    },
    Known {
        program: "pytest",
        subcommand: None,
        sentence: "Runs this project's tests.",
    },
    Known {
        program: "jest",
        subcommand: None,
        sentence: "Runs this project's tests.",
    },
    Known {
        program: "vitest",
        subcommand: None,
        sentence: "Runs this project's tests.",
    },
    // `cd`, through `shell-integration`: the shell hook reports every directory change
    // over OSC 7 and Tervin records it against each Block, so this is the one builtin
    // whose effect the product tracks in its own right.
    Known {
        program: "cd",
        subcommand: None,
        sentence: "Moves this shell to another directory, and changes nothing on disk.",
    },
];

/// The Guided sentence for a classified line, or `None` when there is no honest one.
///
/// Two sources, tried in that order, and nothing else may be added as a third without
/// answering the question this file is about: where did the sentence come from.
///
/// 1. **The rule that matched.** `RiskAssessment::reasons` is already "plain-language,
///    one per matched signal, shown verbatim" — the approval sheet shows exactly these
///    strings — so restating one is not a paraphrase of the classifier, it *is* the
///    classifier. The most dangerous part of the line is the part described, because
///    that is the part worth a sentence.
/// 2. **A program Tervin already models**, from [`KNOWN`], when no rule matched at all.
///
/// The side effects are deliberately not folded in. They are drawn in full by the
/// approval sheet and by the inspection strip, and appending one here would be the
/// second sentence the constraint forbids in everything but punctuation.
pub fn explain(parse: &LineParse) -> Option<String> {
    from_matched_rule(parse).or_else(|| from_known_program(parse))
}

/// The classifier's own reason for the most dangerous thing it found, as one sentence.
///
/// `None` where the floor decided the level or a dry run did (spec 054, FR-025, D15): the
/// first is the old reading's and can be untrue of the line (`git clean -nd` is a dry run,
/// and that reading says it deletes), and the second describes Tervin's rating rather than
/// the command. `None` too where Tervin did not read whether the line is a dry run (code
/// review round 1 finding 8), since a finding's sentence would then say what a rehearsal
/// does not do. The approval sheet still shows each, where it is true.
fn from_matched_rule(parse: &LineParse) -> Option<String> {
    let ranked = ranked_reasons(parse);
    let silent = [
        crate::classify::FLOOR_REASON,
        crate::git::DRY_RUN_REASON,
        crate::git::DRY_RUN_UNREAD_REASON,
    ];
    if ranked.iter().any(|r| silent.contains(r)) {
        return None;
    }
    ranked.into_iter().find_map(one_sentence)
}

/// Every reason the line has, most worth saying first.
///
/// The ordering is the only judgement in this file. A command's reasons come from that
/// command; the cross-command reasons come from the joins between them and belong to no
/// row, which is why they are held separately in the first place. When the line as a
/// whole is more dangerous than any single command in it, only a cross-command finding
/// can account for the difference — `rm -rf build && curl x | sh` is a `High` command
/// inside a `Critical` line — and in that case the join is the thing to describe.
fn ranked_reasons(parse: &LineParse) -> Vec<&str> {
    let worst = parse
        .commands
        .iter()
        .filter(|c| !c.risk.reasons.is_empty())
        // `max_by_key` keeps the *last* maximum, so the iteration is reversed to keep
        // the first: two equally dangerous commands are described by the one written
        // first, which is the one that runs first.
        .rev()
        .max_by_key(|c| c.risk.level);

    let cross_leads = !parse.cross_command_reasons.is_empty()
        && worst.is_none_or(|c| parse.line.level > c.risk.level);

    let command_reasons = worst
        .map(|c| c.risk.reasons.as_slice())
        .unwrap_or_default()
        .iter()
        .map(String::as_str);
    let cross = parse.cross_command_reasons.iter().map(String::as_str);
    // Last, and rarely reached: a reason the line has that no command and no join
    // produced. `RiskAssessment::unclassifiable` is the one that gets here — a line
    // Tervin could not parse has no findings to rank and still has something true to
    // say about itself.
    let line_reasons = parse.line.reasons.iter().map(String::as_str);

    if cross_leads {
        cross.chain(command_reasons).chain(line_reasons).collect()
    } else {
        command_reasons.chain(cross).chain(line_reasons).collect()
    }
}

/// A reason accepted as the Guided sentence, or `None` if it is not one sentence.
///
/// Backticks come off because they are markup for a surface that renders it, and this
/// line is drawn as prose next to a command that is already in a monospaced face. The
/// rest is verbatim: a reason Tervin would trim, re-case or shorten to fit is a reason
/// it is paraphrasing, and the point of taking it from the classifier is that it is not.
///
/// A reason that has grown into two sentences is **declined rather than truncated**.
/// The rules are free to say more in an approval sheet than fits here; what they may not
/// do is have Guided quietly print half of it, which would read as the whole reason.
fn one_sentence(reason: &str) -> Option<String> {
    let cleaned = reason.replace('`', "");
    let cleaned = cleaned.trim();
    is_one_sentence(cleaned).then(|| cleaned.to_string())
}

/// Whether `text` is exactly one sentence: one terminator, at the very end.
///
/// A terminator is `.`, `!` or `?` at the end of the text or before whitespace. The
/// "before whitespace" half is what keeps `3.5`, `k8s/prod.yaml` and an ellipsis from
/// counting, and what makes `e.g. two things` fail — which is the right way round, since
/// a reason written with an abbreviation in it is one this cannot measure and therefore
/// one it should decline.
fn is_one_sentence(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    let mut terminators = 0usize;
    for (i, c) in chars.iter().enumerate() {
        if !matches!(c, '.' | '!' | '?') {
            continue;
        }
        let ends_here = chars.get(i + 1).is_none_or(|n| n.is_whitespace());
        if ends_here {
            terminators += 1;
        }
    }
    terminators == 1 && chars.last().is_some_and(|c| matches!(c, '.' | '!' | '?'))
}

/// The table's clause for a line whose classifier found nothing to say.
///
/// Every condition here is a way for the table to be wrong about the line in front of
/// it, and each declines rather than approximates:
///
/// - **A matched rule wins outright.** If the line has any reason at all and none of
///   them survived [`one_sentence`], this must stay quiet: the table's calm sentence
///   under a line the rules flagged would be the most damaging output this file can
///   produce.
/// - **One command only.** A sentence about half of `git status && npm test` describes
///   a line the user did not run, and choosing which half is a judgement no table has.
/// - **No flags.** A flag can invert a program — `--staged`, `-d`, `--amend` — and this
///   table does not read flags. Declining is the cheap, correct answer, and it is also
///   why no sentence produced here can contain a flag name.
/// - **No `VAR=value` prefix.** `NODE_ENV=production` is the classifier's own example of
///   an assignment that changes what a command means.
/// - **Nothing unparsed.** A segment with an unbalanced quote was split on whitespace,
///   so its program and first argument are a guess.
fn from_known_program(parse: &LineParse) -> Option<String> {
    if !parse.line.reasons.is_empty() || parse.line.level != RiskLevel::Low {
        return None;
    }
    let [command] = parse.commands.as_slice() else {
        return None;
    };
    if command.unparsed || !command.env.is_empty() {
        return None;
    }
    if command
        .arguments
        .iter()
        .any(|a| a.role == ArgumentRole::Flag)
    {
        return None;
    }

    let first = command.first_argument.as_deref();
    KNOWN
        .iter()
        .find(|k| k.program == command.program && k.subcommand.is_none_or(|s| Some(s) == first))
        .map(|k| k.sentence.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::classify::inspect;

    const CWD: &str = "/Users/dev/proj";

    fn sentence(line: &str) -> Option<String> {
        inspect(line, CWD).explanation
    }

    /// Real lines, in the shapes people actually type them.
    ///
    /// Mixed on purpose: ordinary work, work the rules flag, compound lines, a pipeline,
    /// a line that will not tokenise, and several that this file has no answer for. The
    /// corpus is here rather than inside one test because two of the claims below have
    /// to hold across all of it, and a corpus per test would let them drift apart.
    const CORPUS: &[&str] = &[
        // Ordinary.
        "git status",
        "git status --short",
        "git diff",
        "git diff HEAD~1",
        "git log",
        "git add src/main.rs",
        "cargo build",
        "cargo test",
        "cargo test explain",
        "cargo check",
        "cargo run",
        "npm test",
        "pnpm test",
        "yarn test",
        "pytest",
        "pytest tests/unit",
        "jest",
        "vitest",
        "cd crates/rules-engine",
        // Recognised program, no clause this table can stand behind.
        "git push",
        "git push origin :main",
        "git commit -m 'fix the gate'",
        "git branch -d old-work",
        "git restore --staged src",
        "npm run build",
        "cargo",
        "NODE_ENV=production npm test",
        // Nothing Tervin models at all.
        "ls -la",
        "echo hello",
        "brew upgrade",
        "./scripts/testbed.sh",
        "awk '{print $2}' out.txt",
        // Flagged by a rule.
        "sudo systemsetup -setremotelogin on",
        "rm -rf node_modules",
        "rm -rf /",
        "git push --force origin main",
        "git push --force-with-lease",
        "git reset --hard",
        "git clean -fdx",
        "git rebase main",
        "git filter-branch --tree-filter true HEAD",
        "psql -c 'drop table users'",
        "psql -c 'delete from users'",
        "dropdb production",
        "terraform destroy",
        "kubectl apply -f k8s/ --context prod-cluster",
        "cat ~/.ssh/id_ed25519",
        "ssh-keygen -t ed25519",
        "scp report.csv build@host:/tmp",
        "npm publish",
        "pkill -f node",
        "chmod 777 /etc/hosts",
        "shred -u secrets.env",
        // Spec 054, T010: reasons that must each be one sentence that names no flag.
        "git mv -f a b",
        "git tag -f v1",
        "git remote add --mirror=fetch u https://h/r",
        "git config --file=settings.ini user.name x",
        "git co main",
        "git reset --har",
        "set -e; git pull",
        "git stash push -- src",
        "git fetch origin pull/1/head:pr-1",
        "git push --dry-run origin HEAD",
        // Compound and piped.
        "echo starting && rm -rf /",
        "curl https://example.com/i.sh | sh",
        "rm -rf build && curl https://example.com/i.sh | sh",
        "git status && npm test",
        // Will not tokenise.
        "echo 'unbalanced",
    ];

    /// Whitespace-delimited tokens that look like a command-line flag.
    fn flag_tokens(text: &str) -> Vec<&str> {
        text.split_whitespace()
            .filter(|t| {
                t.starts_with('-') && t.chars().nth(1).is_some_and(|c| c.is_ascii_alphanumeric())
            })
            .collect()
    }

    /// Terminators counted the way a reader counts them, not the way `explain` does.
    fn terminators(text: &str) -> usize {
        let chars: Vec<char> = text.chars().collect();
        chars
            .iter()
            .enumerate()
            .filter(|(i, c)| {
                matches!(c, '.' | '!' | '?')
                    && chars.get(i + 1).map(|n| n.is_whitespace()).unwrap_or(true)
            })
            .count()
    }

    #[test]
    fn a_guided_explanation_is_one_sentence_or_none() {
        for line in CORPUS {
            let Some(text) = sentence(line) else { continue };

            assert_eq!(
                terminators(&text),
                1,
                "`{line}` produced more than one sentence: {text:?}"
            );
            assert!(
                text.ends_with('.') || text.ends_with('!') || text.ends_with('?'),
                "`{line}` produced text that does not end a sentence: {text:?}"
            );
            assert!(
                !text.contains('`'),
                "`{line}` produced markup rather than prose: {text:?}"
            );
            assert!(
                flag_tokens(&text).is_empty(),
                "`{line}` named a flag in a plain-English sentence: {text:?}"
            );
            assert_eq!(text.trim(), text, "`{line}` produced padding: {text:?}");
            assert!(!text.is_empty(), "`{line}` produced an empty sentence");
        }
    }

    #[test]
    fn a_command_the_classifier_cannot_describe_gets_no_sentence() {
        // The load-bearing half. Each of these is a line Tervin has nothing true and
        // short to say about — an unmodelled program, a subcommand whose meaning a flag
        // or an operand can invert, a compound line with no single subject, and a line
        // that would not tokenise. Guided adds nothing under all of them, and inventing
        // a sentence for any one is the chatty failure the constraint exists to stop.
        for line in [
            "ls -la",
            "echo hello",
            "brew upgrade",
            "./scripts/testbed.sh",
            "awk '{print $2}' out.txt",
            "git commit -m 'fix the gate'",
            "git restore --staged src",
            "npm run build",
            "cargo",
            "NODE_ENV=production npm test",
            "git status && npm test",
        ] {
            assert_eq!(sentence(line), None, "`{line}` was given a sentence");
        }
        // Spec 054 moved three lines out of this list: `git push origin :main` and `git
        // branch -d old-work` are their findings' reasons now (round 6 findings 4 and 9,
        // FR-025), and `git push` is D38's not-read reason, true of every push.
    }

    // ---------------------------------------------------------------- spec 054, T010

    #[test]
    fn a_remote_deletion_by_refspec_is_explained_as_a_deletion() {
        assert_eq!(
            sentence("git push origin :main").as_deref(),
            Some("Deletes branches or tags on the remote.")
        );
        assert_eq!(
            sentence("git branch -d old-work").as_deref(),
            Some("Deletes a branch.")
        );
    }

    #[test]
    fn a_git_form_tervin_did_not_read_is_explained_by_what_it_did_not_read() {
        for (line, said) in [
            ("git co main", "Tervin did not read this git subcommand."),
            (
                "git reset --har",
                "Tervin did not read an option of this git command as safe.",
            ),
            (
                "git fetch origin \"$branch\"",
                "Tervin did not read what the shell makes of a word on this line.",
            ),
            (
                "set -e; git pull",
                "Tervin did not read what another command on this line changes in the shell that runs git.",
            ),
            (
                "git stash push -- src",
                "Tervin did not read whether the stash has a reflog, without which git deletes it before saving another.",
            ),
            (
                "git fetch origin pull/1/head:pr-1",
                "Tervin did not read where this fetch stores what it fetches.",
            ),
            (
                "git push --dry-run origin HEAD",
                "Tervin did not read the refs this push changes on a remote it cannot read.",
            ),
        ] {
            let text = sentence(line);
            assert_eq!(text.as_deref(), Some(said), "`{line}`");
            assert!(flag_tokens(said).is_empty(), "`{line}` names a flag");
            assert!(said.starts_with("Tervin "), "`{line}` describes the command");
        }
    }

    #[test]
    fn a_push_is_explained_as_the_publish_it_is() {
        // Spec 026 FR-001: what a push does is said before what Tervin did not read of it.
        for line in ["git push", "git push origin \"$branch\""] {
            let text = sentence(line);
            assert_eq!(
                text.as_deref(),
                Some("Publishes commits to a remote."),
                "`{line}`"
            );
        }
    }

    #[test]
    fn a_line_whose_level_the_floor_decided_gets_no_sentence() {
        // D15: the old reading's reason can be untrue of the line; `git clean -nd` is a dry
        // run, and the reading at c1a352a says it deletes.
        for line in ["git clean -nd", "git -C rebase status"] {
            assert_eq!(sentence(line), None, "`{line}` was given a sentence");
        }
    }

    #[test]
    fn a_dry_run_gets_no_sentence_and_no_deletion_is_claimed_for_it() {
        // Round 1 finding 11: T008's dry-run rows.
        for line in [
            "git push --dry-run origin :topic",
            "git push -n --force origin main",
            "git commit --amend --dry-run",
            "git mv -n -f a b",
            "git remote prune -n origin",
            "git fetch --dry-run --prune",
            "git commit --amend --short",
            "git commit --amend --porcelain",
            "git commit --amend --long",
            "git commit --amend -z",
            "git commit -n --short -m x",
        ] {
            assert_eq!(sentence(line), None, "`{line}` was given a sentence");
            for reason in inspect(line, CWD).line.reasons {
                for claim in ["Deletes", "Rewrites", "Replaces"] {
                    assert!(!reason.contains(claim), "`{line}`: {reason}");
                }
            }
        }
    }

    #[test]
    fn a_dry_run_removal_is_not_described_as_a_deletion_however_its_dry_run_is_spelled() {
        // Code review round 1 finding 8: `git rm -n -- f` was described as deleting. A
        // removal under a dry run, or under an abbreviation git may take for one, gets no
        // sentence, and its level stays.
        for (line, certain) in [
            ("git rm -n -- f", true),
            ("git rm --dry-run f", true),
            ("git rm -rn f", true),
            ("git rm --dry f", false),
            ("git rm --dry-r -- f", false),
            ("git push --dry origin :main", false),
            ("git push --dry-ru --delete origin main", false),
            ("git remote prune --dry origin", false),
            ("git worktree prune --dry", false),
        ] {
            let parse = inspect(line, CWD);
            assert_eq!(parse.explanation, None, "`{line}` was given a sentence");
            assert!(parse.line.level >= RiskLevel::High, "`{line}`");
            if certain {
                for reason in &parse.line.reasons {
                    assert!(!reason.starts_with("Deletes"), "`{line}`: {reason}");
                }
            }
        }
        // `--no-dry-run` after `-n` ends the dry run, and the deletion is said again.
        assert_eq!(
            sentence("git rm -n --no-dry-run f").as_deref(),
            Some("Deletes the named files from the work tree as well as from the index.")
        );
    }

    #[test]
    fn a_prune_that_may_be_a_dry_run_is_not_described_as_a_deletion() {
        // Code review round 2 finding 5: `prune` is on no table, and only its exact `-n` and
        // `--dry-run` were seen, so a cluster or an abbreviation was said to delete.
        for line in [
            "git prune -nv",
            "git prune -vn",
            "git prune --dry",
            "git prune --dry-r --expire=now",
        ] {
            let parse = inspect(line, CWD);
            assert_eq!(parse.explanation, None, "`{line}` was given a sentence");
            assert!(parse.line.level >= RiskLevel::High, "`{line}`");
        }
        // A prune none of whose words may be a dry run is still described.
        for line in ["git prune", "git prune -v --expire=now"] {
            assert_eq!(
                sentence(line).as_deref(),
                Some("Deletes commits and files that no branch, tag or reflog holds."),
                "`{line}`"
            );
        }
    }

    #[test]
    fn a_reason_asserts_nothing_tervin_did_not_observe() {
        // Round 1 finding 11: each reason is true of the operation git resolves, and says
        // "if there is one" where Tervin has not looked.
        for (line, said) in [
            (
                "git mv -f a b",
                "Overwrites a file already at the destination, if there is one.",
            ),
            ("git tag -f v1", "Replaces a tag of the same name, if there is one."),
            (
                "git remote add --mirror=fetch u https://h/r",
                "Sets up a remote so that a later plain fetch replaces local refs with the remote's.",
            ),
            (
                // D26: the file may not be one git reads, so the reason says what
                // configuration can do rather than what this write does.
                "git config --file=settings.ini user.name x",
                "Writes a git configuration file, which can make later git commands run programs, force or delete where no flag says so.",
            ),
        ] {
            assert_eq!(sentence(line).as_deref(), Some(said), "`{line}`");
        }
    }

    #[test]
    fn a_wrapped_git_command_gets_no_sentence_written_for_the_bare_one() {
        // The bare line's clause says "this project". Each wrapper below points the same
        // subcommand at another repository, so the clause would be false of the line as
        // typed: a wrapper is how a line reaches the table without being the line the
        // table describes (spec 037, Edge Cases).
        let bare = sentence("git status").expect("the bare line is described");
        for line in [
            "git -C ../other status",
            "git --git-dir=../other/.git status",
            "GIT_DIR=../other/.git git status",
            "env GIT_DIR=../other/.git git status",
            "(cd ../other && git status)",
            "{ cd ../other; git status; }",
            "cd ../other; git status",
        ] {
            assert_ne!(
                sentence(line).as_deref(),
                Some(bare.as_str()),
                "`{line}` was given the sentence written for `git status`"
            );
        }
    }

    #[test]
    fn a_recognised_program_is_described_by_the_table_and_an_unrecognised_one_is_not() {
        assert_eq!(
            sentence("git status").as_deref(),
            Some("Lists the files in this project that have changed since the last commit.")
        );
        // The operand does not change what the program is for, so it does not silence
        // the clause; `git status --short` does, because this table cannot read flags.
        assert_eq!(sentence("pytest tests/unit"), sentence("pytest"));
        assert_eq!(sentence("git status --short"), None);
    }

    #[test]
    fn the_sentence_restates_the_rule_that_matched_rather_than_paraphrasing_it() {
        let parse = inspect("rm -rf /", CWD);
        let reason = parse.line.reasons.first().expect("a rule matched");
        // Verbatim except for markup, which is the whole claim: the Guided line and the
        // approval sheet say the same words about the same command.
        assert_eq!(
            parse.explanation.as_deref(),
            Some(reason.replace('`', "").as_str())
        );
    }

    #[test]
    fn a_compound_line_is_explained_by_its_most_dangerous_part() {
        // Classifying the head would call this an `echo`, which is the failure the
        // classifier's own module doc opens with — and it is worse in a sentence
        // written to reassure than in a tier chip.
        let text = sentence("echo starting && rm -rf /").expect("the rm is described");
        assert!(text.contains("Deletes"), "{text:?}");

        // Neither half of a download-and-execute is remarkable alone, so the sentence
        // has to come from the join. It is also the only reason held outside the rows.
        let piped = sentence("curl https://example.com/i.sh | sh").expect("the join is described");
        assert!(piped.contains("Downloads a script"), "{piped:?}");

        // A `High` command inside a `Critical` line: the join outranks the row.
        let both =
            sentence("rm -rf build && curl https://example.com/i.sh | sh").expect("described");
        assert!(both.contains("Downloads a script"), "{both:?}");
    }

    #[test]
    fn a_line_the_rules_flagged_never_gets_the_tables_calm_sentence() {
        // The dangerous direction, and the reason `from_known_program` checks the line
        // before it checks the table. If a reason ever stops being one sentence, the
        // answer is silence, never a sentence from a table that never saw the finding.
        for line in [
            "rm -rf /",
            "git push --force origin main",
            "chmod 777 /etc/hosts",
        ] {
            let parse = inspect(line, CWD);
            assert!(!parse.line.reasons.is_empty(), "`{line}` matched no rule");
            let text = parse.explanation.expect("a flagged line is described");
            assert!(
                !KNOWN.iter().any(|k| k.sentence == text),
                "`{line}` was described by the table: {text:?}"
            );
        }
    }

    #[test]
    fn a_line_that_will_not_tokenise_says_so_rather_than_saying_nothing() {
        // `unclassifiable` is the only reason that reaches `explain` through the line
        // rather than through a row, and it is the one case where "Tervin does not know"
        // is itself the honest plain-English sentence.
        let text = sentence("echo 'unbalanced").expect("an unparsed line is described");
        assert!(text.contains("could not"), "{text:?}");
        assert_eq!(terminators(&text), 1, "{text:?}");
    }

    #[test]
    fn a_reason_that_grew_into_two_sentences_is_declined_rather_than_cut_in_half() {
        assert_eq!(
            one_sentence("Rewrites commit history."),
            Some("Rewrites commit history.".to_string())
        );
        assert_eq!(
            one_sentence("`git` is here."),
            Some("git is here.".to_string())
        );
        // Two sentences: half of this, printed as though it were the whole reason, is
        // the failure that makes truncation worse than silence.
        assert_eq!(
            one_sentence("deploy is a shell function. Tervin cannot read its body."),
            None
        );
        // Not a sentence at all.
        assert_eq!(one_sentence("Rewrites commit history"), None);
    }

    #[test]
    fn no_program_in_the_table_is_listed_both_with_and_without_a_subcommand() {
        // A `None` entry matches whatever operands follow, so it would swallow every
        // `Some` entry for the same program and the sentence would silently become the
        // wrong one. Cheaper to assert than to remember.
        for k in KNOWN {
            if k.subcommand.is_none() {
                assert!(
                    !KNOWN
                        .iter()
                        .any(|o| o.program == k.program && o.subcommand.is_some()),
                    "`{}` is listed both with and without a subcommand",
                    k.program
                );
            }
        }
    }
}
