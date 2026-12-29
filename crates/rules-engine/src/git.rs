//! Git read as an allowlist (spec 054).
//!
//! A git command is Low only when Tervin has read every word of it: every word on its
//! line is plain text the shells hand to the program unchanged, everything else on the
//! line is allowed to stand beside git, and each of the git command's words was consumed
//! by a Low entry of git 2.54.0's tables or a Low operand shape. Anything else asks.

use std::collections::HashSet;
use std::sync::OnceLock;

use tervin_core::{RiskCategory, RiskLevel};

use crate::classify::{
    after_options, child_of, redirection_width, Finding, Segment, CONTROL_WORDS,
};
use crate::repository::Lookup;

/// FR-005's reason: a word on the line is something other than plain text.
pub(crate) const PLAIN_REASON: &str =
    "Tervin did not read what the shell makes of a word on this line.";
/// FR-009's reason: another command on the line can change the shell git runs in.
pub(crate) const BESIDE_REASON: &str =
    "Tervin did not read what another command on this line changes in the shell that runs git.";
/// FR-035's reason, on every line.
pub(crate) const STATE_REASON: &str =
    "Tervin did not read what this command changes in the shell that runs later commands.";
/// FR-035's reason for an expansion that can assign, on every line. Said of what the line
/// spells, because a single-quoted `'${x:=1}'` spells one and the shell expands nothing.
pub(crate) const EXPANSION_REASON: &str =
    "This line spells an assignment inside an expansion or arithmetic, and Tervin did not read whether the shell makes it.";
/// FR-035's reason for a bracket that closes a kind the innermost open one is not, inside an
/// expansion or arithmetic (code review round 3 finding 4): which the shell ends is not modelled.
pub(crate) const BOUNDS_REASON: &str =
    "Tervin did not read where an expansion or arithmetic on this line ends.";
/// FR-037's reason, on every line.
pub(crate) const ROUTE_REASON: &str =
    "This line names a way into a terminal session, and Tervin did not read whether it uses it.";
/// FR-014 and D38: no push is Low.
pub(crate) const PUSH_REASON: &str =
    "Tervin did not read the refs this push changes on a remote it cannot read.";
/// FR-014: a fetch or pull refspec with a destination.
pub(crate) const FETCH_DESTINATION_REASON: &str =
    "Tervin did not read where this fetch stores what it fetches.";
/// D27: every form of `git stash` that saves.
pub(crate) const STASH_SAVE_REASON: &str =
    "Tervin did not read whether the stash has a reflog, without which git deletes it before saving another.";
/// FR-016: `checkout -` and `@{-N}`.
pub(crate) const PREVIOUS_BRANCH_REASON: &str =
    "Tervin did not read which earlier branch this names.";
/// FR-020: `rebase --continue`.
pub(crate) const REBASE_CONTINUE_REASON: &str =
    "Tervin did not read the rebase's remaining to-do list.";
/// FR-020: `cherry-pick --continue` and `revert --continue`.
pub(crate) const SEQUENCER_REASON: &str =
    "Tervin did not read the options the sequencer saved when this cherry-pick or revert began.";
/// FR-031: a checkout the lookup did not confirm.
pub(crate) const LOOKUP_REASON: &str =
    "Tervin could not confirm from the repository that this names a local branch and no file.";
/// FR-025: a finding matched under the subcommand's dry run.
pub(crate) const DRY_RUN_REASON: &str = "A dry run, rated as the command it rehearses.";
/// An abbreviation git may take for `--dry-run` or `--no-dry-run` (code review round 1
/// finding 8): whether the command rehearses or acts is then unread, and Guided says nothing.
pub(crate) const DRY_RUN_UNREAD_REASON: &str = "Tervin did not read whether this is a dry run.";

// The not-read reasons below say what Tervin did not read and never what git would do
// (FR-025), so each is true of every line that gets it.
const UNPARSED_REASON: &str = "Tervin could not parse this git command, so it did not read it.";
const INPUT_REASON: &str = "Tervin did not read the words this git command takes from its input.";
const REDIRECT_REASON: &str =
    "Tervin did not read a redirection written inside a word of this git command.";
const GLOBAL_REASON: &str = "Tervin did not read an option given to git before its subcommand.";
const SUBCOMMAND_REASON: &str = "Tervin did not read this git subcommand.";
const OPTION_REASON: &str = "Tervin did not read an option of this git command as safe.";
const FORM_REASON: &str = "Tervin did not read this form of the git command.";
const RUNS_PROGRAM_REASON: &str =
    "Tervin did not read the program this git command is told to run.";
const REMOTE_REASON: &str = "Tervin did not read which repository this git command reaches.";
const CONFIG_REASON: &str = "Tervin did not read what this configuration changes in git.";
const ENV_REASON: &str =
    "Tervin did not read what this variable changes in the git command it is set for.";
// These three are the reading's words before spec 054, kept so a line that got them still
// does (`git_configuration_is_asked_about_wherever_it_stands_on_the_line`).
const CONFIG_PROGRAM_REASON: &str =
    "Sets a git option that runs a program, which Tervin does not read.";
const ENV_CONFIG_REASON: &str =
    "Gives git configuration through the environment, which Tervin does not read.";
pub(crate) const ENV_PROGRAM_REASON: &str =
    "Sets a variable git runs as a program, which Tervin does not read.";

// ------------------------------------------------------------------ the rules

/// A destructive form the reader recognises, at its own level (FR-001). The ids, levels and
/// words of the rules that existed before spec 054 are theirs unchanged.
pub(crate) struct Rule {
    id: &'static str,
    level: RiskLevel,
    categories: &'static [RiskCategory],
    reason: &'static str,
    side_effect: &'static str,
}

impl Rule {
    fn finding(&'static self) -> Finding {
        Finding {
            rule: self.id,
            level: self.level,
            categories: self.categories,
            reason: self.reason.to_string(),
            side_effects: vec![self.side_effect.to_string()],
        }
    }
}

use RiskCategory::{Destructive, GitHistory, Network, Publishing};

/// Spec 026 FR-001: every push that sends anything publishes it, at the level D38 already gives
/// a push. Under the Git push switch's `git.push`, so that switch still lets a push through.
const PUSH_PUBLISHES: Rule = Rule {
    id: "git.push",
    level: RiskLevel::High,
    categories: &[Publishing, Network],
    reason: "Publishes commits to a remote.",
    side_effect: "Whoever can read the remote can read what is pushed.",
};

const FORCE_PUSH: Rule = Rule {
    id: "git.force_push",
    level: RiskLevel::Critical,
    categories: &[GitHistory, Network],
    reason: "Force-pushes, overwriting remote history.",
    side_effect: "Discards commits on the remote that others may already have.",
};
const FORCE_PUSH_WITH_LEASE: Rule = Rule {
    id: "git.force_push_with_lease",
    level: RiskLevel::High,
    categories: &[GitHistory, Network],
    reason: "Force-pushes with a lease, rewriting remote history.",
    side_effect: "Refuses if the remote moved, but still replaces published commits.",
};
/// Whether git, as the classifier reads `command`, does what the built-in rule `id` asks about:
/// the rule's own question, answered by the reader rather than by a second account of git's argv
/// (#152; spec 037 US1.2). False for a rule that is not about one of these git forms.
pub(crate) fn does_what_a_rule_asks_about(id: &str, command: &str) -> bool {
    let forms: &[&Rule] = match id {
        "built_in.force_push" => &[&FORCE_PUSH, &FORCE_PUSH_WITH_LEASE],
        "built_in.hard_reset" => &[&RESET_HARD],
        "built_in.git_clean" => &[&CLEAN],
        _ => return false,
    };
    let reasons = crate::classify::every_reason(command);
    forms.iter().any(|form| reasons.contains(form.reason))
}
const PUSH_DELETE: Rule = Rule {
    id: "git.push_delete",
    // `--mirror`'s level, which deletes in the same way.
    level: RiskLevel::Critical,
    categories: &[GitHistory, Network, Destructive],
    reason: "Deletes branches or tags on the remote.",
    side_effect: "Commits only those branches held on the remote are left on no branch there.",
};
const RESET_HARD: Rule = Rule {
    id: "git.reset_hard",
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Discards all uncommitted changes in the working tree.",
    side_effect: "Uncommitted work is unrecoverable.",
};
pub(crate) const CLEAN_CHECK: &str = "git.clean";
pub(crate) const CLEAN_REASON: &str = "Deletes untracked files from the working tree.";
const CLEAN: Rule = Rule {
    id: CLEAN_CHECK,
    level: RiskLevel::High,
    categories: &[Destructive],
    reason: CLEAN_REASON,
    side_effect: "Untracked files were never in Git and cannot be restored.",
};
const DISCARD_CHANGES: Rule = Rule {
    id: "git.discard_changes",
    // `reset --hard`'s level, which is the same loss (review round 5, F3).
    level: RiskLevel::High,
    categories: &[Destructive],
    reason: "Discards uncommitted changes to files in the working tree.",
    side_effect: "Uncommitted work is unrecoverable.",
};
const BRANCH_DELETE: Rule = Rule {
    id: "git.branch_delete",
    // D5: git refuses an unmerged branch, and the owner decided this asks anyway.
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Deletes a branch.",
    side_effect: "The branch's reflog is deleted with it.",
};
const BRANCH_DELETE_FORCE: Rule = Rule {
    id: "git.branch_delete_force",
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Deletes a branch whether or not its commits were merged.",
    side_effect: "Commits only that branch held are left on no branch.",
};
const BRANCH_OVERWRITE: Rule = Rule {
    id: "git.branch_overwrite",
    // `branch -D`'s level: `-M` and `-C` delete the reflog of the branch they replace.
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Moves or replaces a branch whether or not it holds commits no other branch has.",
    side_effect: "Commits only that branch held are left on no branch.",
};
const UPDATE_REF: Rule = Rule {
    id: "git.update_ref",
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Moves or deletes a branch or tag directly, with none of the checks git branch makes.",
    side_effect: "Commits only that branch or tag held are left on no branch.",
};
const STASH_DROP: Rule = Rule {
    id: "git.stash_drop",
    level: RiskLevel::High,
    categories: &[Destructive],
    reason: "Deletes stashed changes, which no branch holds.",
    side_effect: "Only git fsck can find a dropped stash, and only until git prunes it.",
};
const REFLOG_EXPIRE: Rule = Rule {
    id: "git.reflog_expire",
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Deletes reflog entries, the record git recovers lost commits from.",
    side_effect: "Commits only those entries kept can be pruned by the next garbage collection.",
};
const PRUNE: Rule = Rule {
    id: "git.prune",
    level: RiskLevel::High,
    categories: &[Destructive],
    reason: "Deletes commits and files that no branch, tag or reflog holds.",
    side_effect: "A commit dropped earlier can no longer be recovered.",
};
const REBASE: Rule = Rule {
    id: "git.rebase",
    level: RiskLevel::High,
    categories: &[GitHistory],
    reason: "Rewrites commit history.",
    side_effect: "Changes commit identities; published branches will diverge.",
};
const FILTER_BRANCH: Rule = Rule {
    id: "git.filter_branch",
    level: RiskLevel::Critical,
    categories: &[GitHistory, Destructive],
    reason: "Rewrites the entire repository history.",
    side_effect: "Every commit hash changes.",
};
const AMEND: Rule = Rule {
    id: "git.amend",
    // D9.
    level: RiskLevel::High,
    categories: &[GitHistory],
    reason: "Rewrites commit history.",
    side_effect: "Replaces the last commit; a branch already pushed will diverge.",
};
const SKIP_HOOKS: Rule = Rule {
    id: "git.skip_hooks",
    // D10: a hook is where a repository's own checks, a secret scanner among them, run.
    level: RiskLevel::High,
    categories: &[],
    reason: "Skips the checks this repository's hooks would make.",
    side_effect: "The repository's verification hooks do not run.",
};
const TAG_DELETE: Rule = Rule {
    id: "git.tag_delete",
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Deletes a tag.",
    side_effect: "A tag has no reflog unless configuration keeps one.",
};
const TAG_OVERWRITE: Rule = Rule {
    id: "git.tag_overwrite",
    level: RiskLevel::High,
    categories: &[GitHistory],
    reason: "Replaces a tag of the same name, if there is one.",
    side_effect: "A tag has no reflog unless configuration keeps one.",
};
const REF_PRUNE: Rule = Rule {
    id: "git.ref_prune",
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Deletes local copies of branches or tags that the remote no longer has.",
    side_effect: "Commits only those copies held are kept by a reflog at most.",
};
const REMOTE_MIRROR_PUSH: Rule = Rule {
    id: "git.remote_mirror_push",
    level: RiskLevel::High,
    categories: &[GitHistory, Network],
    reason: "Sets up a remote so that a later plain push makes its refs match the local ones, deleting the rest.",
    side_effect: "A later push to it needs no flag to delete refs there.",
};
const REMOTE_MIRROR_FETCH: Rule = Rule {
    id: "git.remote_mirror_fetch",
    level: RiskLevel::High,
    categories: &[GitHistory],
    reason: "Sets up a remote so that a later plain fetch replaces local refs with the remote's.",
    side_effect: "A later fetch from it needs no flag to overwrite local branches.",
};
const REMOTE_REMOVE: Rule = Rule {
    id: "git.remote_remove",
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Deletes this remote's settings and its remote-tracking branches.",
    side_effect: "Commits only those remote-tracking branches held are left on no ref.",
};
const WORKTREE_REMOVE: Rule = Rule {
    id: "git.worktree_remove",
    level: RiskLevel::High,
    categories: &[Destructive],
    reason: "Deletes a worktree's directory, including files git ignores there.",
    side_effect: "Ignored files in that worktree cannot be restored.",
};
const WORKTREE_PRUNE: Rule = Rule {
    id: "git.worktree_prune",
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Deletes git's records of worktrees whose directories are missing, with any refs kept for them.",
    side_effect: "A worktree on a disk that is not mounted loses its record.",
};
const CONFIG_WRITE: Rule = Rule {
    id: "git.config_write",
    // D26: the file may not be one git reads, so the reason says what configuration can do.
    level: RiskLevel::High,
    categories: &[],
    reason: "Writes a git configuration file, which can make later git commands run programs, force or delete where no flag says so.",
    side_effect: "Later git commands read what this writes.",
};
const RESOLUTION_DISCARD: Rule = Rule {
    id: "git.resolution_discard",
    level: RiskLevel::High,
    categories: &[Destructive],
    reason: "Discards the changes made while resolving a merge, rebase, cherry-pick or revert in progress.",
    side_effect: "Resolutions not yet committed are lost.",
};
const SYMBOLIC_REF: Rule = Rule {
    id: "git.symbolic_ref",
    level: RiskLevel::High,
    categories: &[GitHistory],
    reason: "Points a symbolic ref such as HEAD at another ref.",
    side_effect: "What later git commands act on changes with it.",
};
const SYMBOLIC_REF_DELETE: Rule = Rule {
    id: "git.symbolic_ref_delete",
    level: RiskLevel::High,
    categories: &[GitHistory, Destructive],
    reason: "Deletes a symbolic ref.",
    side_effect: "Commands that name it stop finding it.",
};
const RM_WORKTREE: Rule = Rule {
    id: "git.rm_worktree",
    // Round 1 finding 7: `rm` without `--cached` deletes the file (`builtin/rm.c:126-138`).
    level: RiskLevel::High,
    categories: &[Destructive],
    reason: "Deletes the named files from the work tree as well as from the index.",
    side_effect: "A file is back only when restored from a commit.",
};
const MV_OVERWRITE: Rule = Rule {
    id: "git.mv_overwrite",
    level: RiskLevel::High,
    categories: &[Destructive],
    reason: "Overwrites a file already at the destination, if there is one.",
    side_effect: "A file overwritten there is back only if git tracked it.",
};

// ------------------------------------------------------------------ the line (FR-005, FR-009)

/// What the line around a git segment allows (plan.md Design 1 and 2): whether every word
/// on it is plain, and whether everything beside git may stand there.
#[derive(Clone, Copy, Debug)]
pub(crate) struct LineVerdict {
    pub(crate) plain: Result<(), usize>,
    pub(crate) beside: Result<(), &'static str>,
    /// Whether the line is being read as the shells hand each program its words (#269, #272):
    /// see `classify::LineText::shell_argv`.
    pub(crate) shell_argv: bool,
    /// Whether the line is being read as bash reads it (#282): see `classify::LineText::bash`.
    pub(crate) bash: bool,
    /// Whether the line is being read for what it writes: see `classify::expand_writes`.
    pub(crate) writes: bool,
}

impl LineVerdict {
    /// For `classify_segment`, whose findings never depend on the line around a segment.
    pub(crate) const PLAIN: LineVerdict = LineVerdict {
        plain: Ok(()),
        beside: Ok(()),
        shell_argv: false,
        bash: false,
        writes: false,
    };

    /// The verdict for a text read as a line of its own, inside `outer`: a git segment in it
    /// is read only when the text and the line that holds it both pass (FR-009).
    pub(crate) fn of(text: &str, marks: bool, segments: &[Segment], outer: LineVerdict) -> Self {
        LineVerdict {
            plain: outer.plain.and(plain_line(text, marks)),
            beside: outer
                .beside
                .and(line_beside_git(segments, outer.shell_argv)),
            shell_argv: outer.shell_argv,
            bash: outer.bash,
            writes: outer.writes,
        }
    }
}

/// The word `message_bodies` puts where S1's substitution stood (FR-033): double quotes
/// around a mark no shell expansion spells, followed by a private-use character that
/// `message_bodies` alone writes. A line that holds that character itself is not rewritten,
/// and [`plain_line`] accepts the mark only on a line that was.
pub(crate) const MESSAGE_MARK: &str = "\"${…}\u{E054}\"";
pub(crate) const MESSAGE_SENTINEL: char = '\u{E054}';

/// FR-005's unquoted characters: what every shell R19 ran hands a program as written.
fn plain_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/' | ':' | '@' | '%' | '+' | ',')
}

fn is_identifier(s: &str) -> bool {
    let mut chars = s.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// `-` and an option's name: FR-005's first place for an `=`.
fn is_option_name(s: &str) -> bool {
    s.strip_prefix('-').is_some_and(|rest| {
        !rest.is_empty() && rest.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    })
}

/// A configuration key: FR-005's third place for an `=`.
fn is_config_key(s: &str) -> bool {
    let mut chars = s.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

#[derive(Default)]
struct ScanCommand {
    /// The command word has been read; until it is, a word with an `=` is an assignment.
    started: bool,
    program: String,
    previous: String,
    /// The next word is a redirection's target, which is neither a program nor an argument.
    target: bool,
}

#[derive(Default)]
struct ScanWord {
    started: bool,
    /// Every character so far, quotes removed.
    text: String,
    quoted: bool,
    equals: bool,
}

impl ScanWord {
    fn end(&mut self, cmd: &mut ScanCommand) {
        if !self.started {
            return;
        }
        let text = std::mem::take(&mut self.text);
        if cmd.target {
            cmd.target = false;
        } else if !cmd.started {
            let assignment = self.equals
                && text
                    .split_once('=')
                    .is_some_and(|(name, _)| is_identifier(name));
            if !assignment {
                cmd.started = true;
                cmd.program = text.rsplit('/').next().unwrap_or("").to_string();
            }
        }
        cmd.previous = text;
        *self = ScanWord::default();
    }
}

/// FR-005: `Ok` when every word of `text` is plain, else the byte offset of the first
/// character that is not. One walk with three states, unquoted, single-quoted and
/// double-quoted, and for the `=` a note of what the word holds so far (plan.md Design 1).
/// `marks` says whether `message_bodies` rewrote this text, which is the only case in which
/// [`MESSAGE_MARK`] is accepted, and then only as the value of `-m` or `--message`.
pub(crate) fn plain_line(text: &str, marks: bool) -> Result<(), usize> {
    let mut cmd = ScanCommand::default();
    let mut word = ScanWord::default();
    let mut chars = text.char_indices().peekable();
    let mut previous_char: Option<char> = None;
    while let Some((at, c)) = chars.next() {
        match c {
            '\'' => {
                word.started = true;
                word.quoted = true;
                loop {
                    match chars.next() {
                        Some((_, '\'')) => break,
                        Some((_, inner)) => word.text.push(inner),
                        None => return Err(text.len()),
                    }
                }
                // zsh's `rcquotes` reads `'a''b'` as `a'b`.
                if let Some(&(next, '\'')) = chars.peek() {
                    return Err(next);
                }
            }
            '"' => {
                let mark_ends_a_word = text[at..].strip_prefix(MESSAGE_MARK).is_some_and(|rest| {
                    rest.chars()
                        .next()
                        .is_none_or(|n| matches!(n, ' ' | '\t' | '\n' | ';' | '&' | '|'))
                });
                let message_value = (!word.started
                    && matches!(cmd.previous.as_str(), "-m" | "--message"))
                    || word.text == "--message=";
                if marks && cmd.program == "git" && mark_ends_a_word && message_value {
                    for _ in MESSAGE_MARK.chars().skip(1) {
                        chars.next();
                    }
                    word.started = true;
                    word.quoted = true;
                    word.text.push('…');
                    previous_char = Some('"');
                    continue;
                }
                word.started = true;
                word.quoted = true;
                loop {
                    match chars.next() {
                        Some((_, '"')) => break,
                        Some((i, '$' | '`' | '\\' | '!')) => return Err(i),
                        Some((_, inner)) => word.text.push(inner),
                        None => return Err(text.len()),
                    }
                }
            }
            '=' => {
                // D29: directly after an unquoted run that begins the word, in one of three
                // places, and once.
                if word.quoted || word.equals {
                    return Err(at);
                }
                let before = word.text.as_str();
                let assignment_place = !cmd.started || cmd.program == "export";
                let in_git = cmd.started && cmd.program == "git";
                let allowed = is_option_name(before)
                    || (assignment_place && is_identifier(before))
                    || (in_git && cmd.previous == "-c" && is_config_key(before))
                    || (in_git && before.strip_prefix("-c").is_some_and(is_config_key));
                if !allowed {
                    return Err(at);
                }
                word.started = true;
                word.equals = true;
                word.text.push('=');
            }
            ' ' | '\t' => word.end(&mut cmd),
            '\n' | ';' => {
                word.end(&mut cmd);
                cmd = ScanCommand::default();
            }
            '|' if previous_char == Some('>') => {}
            '&' if matches!(previous_char, Some('<' | '>')) => {}
            '&' if chars.peek().is_some_and(|&(_, n)| n == '>') => {
                word.end(&mut cmd);
                cmd.target = true;
            }
            '&' | '|' => {
                word.end(&mut cmd);
                cmd = ScanCommand::default();
            }
            '<' | '>' => {
                // A word of digits directly before is the descriptor, part of the operator.
                if word.started && !word.quoted && word.text.chars().all(|d| d.is_ascii_digit()) {
                    word = ScanWord::default();
                } else {
                    word.end(&mut cmd);
                }
                cmd.target = true;
            }
            c if plain_char(c) => {
                word.started = true;
                word.text.push(c);
            }
            _ => return Err(at),
        }
        previous_char = Some(c);
    }
    word.end(&mut cmd);
    Ok(())
}

/// The union of zsh 5.9's builtins and reserved words and bash 3.2.57's (FR-026), as the
/// shells listed them for `scripts/git-option-tables.sh`. A name either shell treats as
/// either is one here, so a builtin nobody named is on it by construction.
fn shell_words() -> &'static HashSet<&'static str> {
    static WORDS: OnceLock<HashSet<&'static str>> = OnceLock::new();
    WORDS.get_or_init(|| {
        include_str!("../tests/fixtures/shells/zsh-5.9.txt")
            .lines()
            .chain(include_str!("../tests/fixtures/shells/bash-3.2.57.txt").lines())
            .map(str::trim)
            .filter(|w| !w.is_empty())
            .collect()
    })
}

fn is_shell_word(name: &str) -> bool {
    shell_words().contains(name)
}

/// FR-011's inert assignments: none can turn on signing, verification or a program.
pub(crate) fn inert_assignment(name: &str, value: &str) -> bool {
    match name {
        // `git_pager` in `pager.c` starts no pager for an empty one or `cat`; `PAGER` is read
        // only where neither `GIT_PAGER` nor `core.pager` is set.
        "GIT_PAGER" => matches!(value, "" | "cat"),
        "PAGER" => value == "cat",
        // `launch_specified_editor` in `editor.c` runs nothing for `:`.
        "GIT_EDITOR" | "GIT_SEQUENCE_EDITOR" => value == ":",
        // Each turns something off or sets output buffering.
        "GIT_OPTIONAL_LOCKS" | "GIT_TERMINAL_PROMPT" | "GIT_ADVICE" => value == "0",
        "GIT_FLUSH" => matches!(value, "0" | "1"),
        // An identity or a date git writes into the objects it makes; signing is turned on
        // only by configuration or by an option off every table.
        "GIT_AUTHOR_NAME"
        | "GIT_AUTHOR_EMAIL"
        | "GIT_AUTHOR_DATE"
        | "GIT_COMMITTER_NAME"
        | "GIT_COMMITTER_EMAIL"
        | "GIT_COMMITTER_DATE" => true,
        _ => false,
    }
}

/// The variables git runs as a program, or runs programs from: a command line
/// (`GIT_SSH_COMMAND`, the pagers and editors, of which `PAGER`, `EDITOR` and `VISUAL` are
/// git's fallbacks), a program (`GIT_SSH`, the askpass helpers, `GIT_EXTERNAL_DIFF`,
/// `GIT_PROXY_COMMAND`), or a directory (`GIT_EXEC_PATH`, where git finds its subcommands,
/// and `GIT_TEMPLATE_DIR`, whose hooks a new repository is given).
pub(crate) const GIT_PROGRAM_VARIABLES: [&str; 14] = [
    "GIT_SSH_COMMAND",
    "GIT_SSH",
    "GIT_PAGER",
    "PAGER",
    "GIT_EDITOR",
    "GIT_SEQUENCE_EDITOR",
    "EDITOR",
    "VISUAL",
    "GIT_EXTERNAL_DIFF",
    "GIT_ASKPASS",
    "SSH_ASKPASS",
    "GIT_PROXY_COMMAND",
    "GIT_EXEC_PATH",
    "GIT_TEMPLATE_DIR",
];

/// FR-010: the names git reads, which FR-029's fifth condition uses.
fn git_reads(name: &str) -> bool {
    name.starts_with("GIT_")
        || matches!(
            name,
            "PAGER"
                | "EDITOR"
                | "VISUAL"
                | "SSH_ASKPASS"
                | "LESS"
                | "LESSOPEN"
                | "LESSCLOSE"
                | "LV"
                | "HOME"
                | "XDG_CONFIG_HOME"
                | "PATH"
        )
}

/// The command a builtin that is also a wrapper runs: `command`, `exec` and `builtin` change
/// nothing in the shell themselves and are judged by what they run (FR-009's first form).
fn behind_a_builtin_wrapper(seg: &Segment, shell_argv: bool) -> Option<Segment> {
    let argv = match seg.name.as_str() {
        "command"
            if !seg
                .args
                .iter()
                .take_while(|a| a.starts_with('-'))
                .any(|a| a == "-v" || a == "-V") =>
        {
            after_options(&seg.args, &[], 0, shell_argv)
        }
        "builtin" => after_options(&seg.args, &[], 0, shell_argv),
        "exec" => after_options(&seg.args, &["-a"], 0, shell_argv),
        _ => None,
    }?;
    child_of(seg, &argv)
}

/// FR-009: `Ok` when every segment of a line that is not a git command is one of the three
/// forms that cannot change the shell git runs in. `segments` are the line's own, as split,
/// assignment-only segments included.
pub(crate) fn line_beside_git(segments: &[Segment], shell_argv: bool) -> Result<(), &'static str> {
    if segments
        .iter()
        .all(|seg| may_stand_beside_git(seg, shell_argv))
    {
        Ok(())
    } else {
        Err(BESIDE_REASON)
    }
}

fn may_stand_beside_git(seg: &Segment, shell_argv: bool) -> bool {
    // Copied only where a wrapper is looked through, which few segments have.
    let mut seg = std::borrow::Cow::Borrowed(seg);
    let mut depth = 0;
    while let Some(inner) = behind_a_builtin_wrapper(&seg, shell_argv) {
        depth += 1;
        if depth > 8 {
            return false;
        }
        seg = std::borrow::Cow::Owned(inner);
    }
    if seg.unparsed {
        return false;
    }
    if seg.name == "git" {
        return true;
    }
    let inert = |env: &[(String, String)]| env.iter().all(|(n, v)| inert_assignment(n, v));
    if seg.program.is_empty() {
        // An assignment on its own (form 3), or a redirection operator the splitter left as a
        // piece of its own.
        return seg.args.is_empty() && inert(&seg.env);
    }
    match seg.name.as_str() {
        // Form 2: `cd` assigns `PWD` and `OLDPWD` only, and the other four nothing (R20).
        "cd" => seg.env.is_empty() && seg.args.len() <= 1,
        "echo" | "pwd" | "true" | "false" => seg.env.is_empty(),
        // Form 3, exported.
        "export" => {
            seg.env.is_empty()
                && !seg.args.is_empty()
                && seg.args.iter().all(|a| {
                    a.split_once('=')
                        .is_some_and(|(n, v)| is_identifier(n) && inert_assignment(n, v))
                })
        }
        // Form 1: a process of its own, which cannot change the shell that runs git.
        name => !is_shell_word(name) && inert(&seg.env),
    }
}

// ------------------------------------------------------------------ FR-035 (D36)

/// When a builtin that sets shell state is not read (FR-035).
#[derive(Clone, Copy)]
enum StateWhen {
    Always,
    AnyOption,
    AnyArgument,
    NotControlFlow,
}

struct StateBuiltin {
    name: &'static str,
    when: StateWhen,
}

/// FR-035's builtins that set what the shell does with later commands, each with the
/// condition under which it does. `every_state_builtin_is_a_builtin_of_zsh_or_bash` holds
/// every name against the captured lists.
const STATE_BUILTINS: [StateBuiltin; 18] = [
    // Turn on an option that changes what a plain word becomes (`globsubst`, `extglob`).
    StateBuiltin {
        name: "setopt",
        when: StateWhen::Always,
    },
    StateBuiltin {
        name: "unsetopt",
        when: StateWhen::Always,
    },
    StateBuiltin {
        name: "shopt",
        when: StateWhen::Always,
    },
    // Switches zsh to another shell's option set.
    StateBuiltin {
        name: "emulate",
        when: StateWhen::Always,
    },
    // Every form but the control-flow one below (`-a` exports every later assignment).
    StateBuiltin {
        name: "set",
        when: StateWhen::NotControlFlow,
    },
    // Its name is its attribute: integer, which evaluates what a name is assigned (R19).
    StateBuiltin {
        name: "integer",
        when: StateWhen::Always,
    },
    // Revision 6's reading: `float x; x=n` evaluates `n` as `integer` does (R21).
    StateBuiltin {
        name: "float",
        when: StateWhen::Always,
    },
    // Sets the read-only attribute with no option at all (round 5 P3 4).
    StateBuiltin {
        name: "readonly",
        when: StateWhen::Always,
    },
    // An option is an attribute or a print; a table of which is which would be a reading.
    StateBuiltin {
        name: "typeset",
        when: StateWhen::AnyOption,
    },
    StateBuiltin {
        name: "declare",
        when: StateWhen::AnyOption,
    },
    StateBuiltin {
        name: "local",
        when: StateWhen::AnyOption,
    },
    StateBuiltin {
        name: "export",
        when: StateWhen::AnyOption,
    },
    // Define or copy a function: `functions -c f git` defines one named `git`.
    StateBuiltin {
        name: "autoload",
        when: StateWhen::AnyArgument,
    },
    StateBuiltin {
        name: "functions",
        when: StateWhen::AnyArgument,
    },
    // Change which program a word runs: `hash -p /tmp/x git`, `hash git=/tmp/x`.
    StateBuiltin {
        name: "hash",
        when: StateWhen::AnyArgument,
    },
    // Change which words are builtins, or load one (`enable -f`, `zmodload zsh/stat`).
    StateBuiltin {
        name: "enable",
        when: StateWhen::AnyArgument,
    },
    StateBuiltin {
        name: "disable",
        when: StateWhen::AnyArgument,
    },
    StateBuiltin {
        name: "zmodload",
        when: StateWhen::AnyArgument,
    },
];

/// The builtins that can assign through a subscript, into an array element or one of zsh's
/// special arrays: as an operand (`typeset 'options[globsubst]=on'`, `read 'options[…]'`,
/// `let 'commands[git]=1'`, R23) or as the value of an option however it is clustered
/// (`print -rv 'options[…]' on`). In their segments a `[` in any word asks, whatever the
/// options (FR-035; code review round 1 findings 5 and 6). `test` and `[` evaluate the
/// subscript `-v` names (`test -v 'a[commands[git]=1]'` set zsh 5.9's command hash, code
/// review round 3 finding 2); their program word is not one of the words read.
/// `every_state_builtin_is_a_builtin_of_zsh_or_bash` holds each name.
const SUBSCRIPT_BUILTINS: [&str; 14] = [
    "typeset", "declare", "local", "export", "readonly", "integer", "float", "print", "printf",
    "read", "getopts", "let", "test", "[",
];

/// The builtins of zsh 5.9 and bash 3.2.57 that cannot assign a variable, each checked
/// against both manuals (research R25). `echo`, `pwd`, `true`, `false` and `:` name none;
/// `cd` is D36's. In the segment of every other builtin and reserved word a word naming one
/// of `STATE_PARAMETERS` asks, because a list of the builtins that assign does not close
/// (code review round 2 findings 2 and 3).
const CANNOT_ASSIGN: [&str; 6] = ["echo", "pwd", "true", "false", "cd", ":"];

/// The parameters a shell keeps its own state in, which a builtin assigns without a `[`
/// (`echo 'globsubst on' | read -A options` turned the option on in zsh 5.9). A closed
/// list, because two modules define the zsh names: every parameter of zsh/parameter and
/// zsh/mapfile, as `zmodload -Fl` lists them in zsh 5.9 and `man zshmodules` documents them
/// (research R25); then bash's command hash, its aliases and the two startup files it reads
/// from a variable. Any other name is a variable's value, which FR-035 keeps at its level.
const STATE_PARAMETERS: [&str; 38] = [
    "options",
    "commands",
    "functions",
    "dis_functions",
    "functions_source",
    "dis_functions_source",
    "builtins",
    "dis_builtins",
    "reswords",
    "dis_reswords",
    "patchars",
    "dis_patchars",
    "aliases",
    "dis_aliases",
    "galiases",
    "dis_galiases",
    "saliases",
    "dis_saliases",
    "parameters",
    "modules",
    "dirstack",
    "history",
    "historywords",
    "jobdirs",
    "jobtexts",
    "jobstates",
    "nameddirs",
    "userdirs",
    "usergroups",
    "funcfiletrace",
    "funcsourcetrace",
    "funcstack",
    "functrace",
    "mapfile",
    "BASH_CMDS",
    "BASH_ALIASES",
    "BASH_ENV",
    "ENV",
];

/// Whether one of `STATE_PARAMETERS` stands in `word` as a name of its own, with no ASCII
/// letter, digit or `_` beside it (`commands?prompt`, `options[x]=on`, `ENV+=x`), or as an
/// option's attached value after `-` and one or more letters, which may end anywhere because
/// which letter takes the value is not read (`print -vdirstack /tmp`, reading (j)(4)'s rule).
fn names_a_state_parameter(word: &str) -> bool {
    let continues = |b: Option<&u8>| b.is_some_and(|b| b.is_ascii_alphanumeric() || *b == b'_');
    // How far the word's `-` and its letters run, measured once: per match it was quadratic
    // (review of fix-classifier-6, finding 4).
    let letters = word.strip_prefix('-').map_or(0, |rest| {
        1 + rest.bytes().take_while(u8::is_ascii_alphabetic).count()
    });
    STATE_PARAMETERS.iter().any(|name| {
        word.match_indices(name).any(|(at, _)| {
            let before = &word[..at];
            let attached = at > 1 && at <= letters;
            (attached || !continues(before.as_bytes().last()))
                && !continues(word.as_bytes().get(at + name.len()))
        })
    })
}

/// FR-035: whether `seg` sets something in the shell that runs later commands, other than a
/// variable's value: an option, an attribute, a function, an alias or the command hash.
pub(crate) fn sets_shell_state(seg: &Segment) -> bool {
    if assigns_through_a_subscript(seg) {
        return true;
    }
    // Arithmetic evaluates a name's value as an expression, so `n='commands[git]=1'` is the
    // command hash's assignment stored for a later `$((n))`, `let n` or `${a[n]}` (R25): an
    // assignment, on its own or before any program, whose value names a listed one asks.
    if seg
        .env
        .iter()
        .any(|(_, value)| names_a_state_parameter(value))
    {
        return true;
    }
    let name = seg.name.as_str();
    let args = &seg.args;
    // Both rules read every word, the assignments before the program included, which the
    // parser keeps apart from the arguments (code review round 2 finding 4: `X='[' printf x`).
    let assignments: Vec<String> = seg.env.iter().map(|(k, v)| format!("{k}={v}")).collect();
    let words = || assignments.iter().chain(args);
    if SUBSCRIPT_BUILTINS.contains(&name) && words().any(|a| a.contains('[')) {
        return true;
    }
    // A control word's command is a segment of its own, read here when `expand` follows it.
    if is_shell_word(name)
        && !CANNOT_ASSIGN.contains(&name)
        && !CONTROL_WORDS.contains(&name)
        && words().any(|a| names_a_state_parameter(a))
    {
        return true;
    }
    let Some(builtin) = STATE_BUILTINS.iter().find(|b| b.name == name) else {
        return false;
    };
    match builtin.when {
        StateWhen::Always => true,
        StateWhen::NotControlFlow => !set_keeps_only_control_flow(args),
        StateWhen::AnyOption => args
            .iter()
            .any(|a| a.starts_with('-') || a.starts_with('+')),
        StateWhen::AnyArgument => !args.is_empty(),
    }
}

/// An assignment whose name holds `[`: bash's `BASH_CMDS[git]=…` and `BASH_ALIASES[g]=…`,
/// zsh's `commands[git]=…`, and an ordinary array element (FR-035's third list).
fn assigns_through_a_subscript(seg: &Segment) -> bool {
    // Every such name holds `[`, and most segments hold none, so most are not split again.
    if !seg.raw.contains('[') {
        return false;
    }
    let Ok(words) = shell_words::split(&seg.raw) else {
        return false;
    };
    let first = words.iter().find(|w| {
        !w.split_once('=')
            .is_some_and(|(name, _)| is_identifier(name))
    });
    first.is_some_and(|w| {
        w.split_once('=').is_some_and(|(name, _)| {
            let name = name.strip_suffix('+').unwrap_or(name);
            name.split_once('[')
                .is_some_and(|(base, rest)| is_identifier(base) && rest.ends_with(']'))
        })
    })
}

/// FR-035's one form of `set` that stays Low: options that change control flow and nothing
/// a plain line does. Names compare exactly as written, so `-o ERR_EXIT` asks.
pub(crate) fn set_keeps_only_control_flow(args: &[String]) -> bool {
    let mut i = 0;
    while i < args.len() {
        let a = args[i].as_str();
        let next = args.get(i + 1).map(String::as_str);
        let named = |on: &[&str]| next.is_some_and(|n| on.contains(&n));
        match a {
            "-e" | "-u" | "+e" | "+u" | "+x" => i += 1,
            "-o" if named(&["errexit", "nounset", "pipefail"]) => i += 2,
            "+o" if named(&["errexit", "nounset", "pipefail", "xtrace"]) => i += 2,
            _ => {
                if let Some(cluster) = a.strip_prefix('-') {
                    if !cluster.is_empty() && cluster.chars().all(|c| matches!(c, 'e' | 'u')) {
                        i += 1;
                        continue;
                    }
                    // `-euo pipefail`, which every shell reads as `-e -u -o pipefail` (R21).
                    if let Some(letters) = cluster.strip_suffix('o') {
                        if !letters.is_empty()
                            && letters.chars().all(|c| matches!(c, 'e' | 'u'))
                            && named(&["errexit", "nounset", "pipefail"])
                        {
                            i += 2;
                            continue;
                        }
                    }
                    return false;
                }
                if let Some(cluster) = a.strip_prefix('+') {
                    if !cluster.is_empty() && cluster.chars().all(|c| matches!(c, 'e' | 'u' | 'x'))
                    {
                        i += 1;
                        continue;
                    }
                }
                return false;
            }
        }
    }
    true
}

/// FR-035, after code review round 2: whether the line's text spells an expansion that can
/// assign. The shell's expansion assigns, in the words of any command, a builtin or not
/// (`ls ${commands[git]::=/tmp/x}` replaced zsh 5.9's command hash, research R25), so this
/// reads no command's words: the text as typed and with every `'`, `"` and `\` removed, as
/// FR-037 does (reading (j)). `$((…))`, `((…))` and `$[…]` are arithmetic, and so is much of
/// a `${…}` and zsh's `$name[…]` (a subscript, an offset, a flag's argument), so the
/// arithmetic operators are read anywhere in those rather than which part is which. The
/// reason is `EXPANSION_REASON`, or `BOUNDS_REASON` where a body's end was not read.
pub(crate) fn expansion_reason(text: &str) -> Option<&'static str> {
    let unquoted: String = text
        .chars()
        .filter(|c| !matches!(c, '\'' | '"' | '\\'))
        .collect();
    [text, unquoted.as_str()]
        .iter()
        .find_map(|form| reason_inside_an_opener(form.as_bytes()))
}

/// One pass over `form`, each byte read once (a line of 10^6 `(` is
/// `opening_subshells_is_linear_in_the_line`). `((`, `${`, `$[`, `$name[` and a special
/// parameter's subscript (`$?[`, `$#[`, `$*[`, `$@[`, `$-[`, `$$[`, `$![` and `$0[` to `$9[`,
/// code review round 3 finding 3) each open a body that ends at the closer of its own
/// bracket, or at the end of the text, and an assignment
/// operator inside any open body asks: `=` but in `==`, `!=`, `<=` and `>=`, the compound
/// ones (`+=` to `|=`, `<<=`, `>>=`, zsh's `**=`), `++` or `--`; and inside a `${…}`, `==`
/// too, since `${x==v}` assigns `=v` and `${(P)x==v}` assigns through the flags. Inside a
/// body every bracket of every kind is kept on one stack, so a `]` inside a nested `${…}`
/// closes nothing around it (code review round 3 finding 4: `$[ ${x:+]} + (commands[git]=1) ]`),
/// and a closer that meets another kind on top asks with `BOUNDS_REASON`: where the shell ends
/// it depends on quotes and nesting this scan does not model.
fn reason_inside_an_opener(form: &[u8]) -> Option<&'static str> {
    // Every bracket opened since the outermost open body, innermost last: the byte that opened
    // it, or `$` for the `{` of a `${…}`. Outside every body nothing is kept, so a closer there
    // closes nothing.
    let mut open: Vec<u8> = Vec::new();
    // How many of them open a `${…}`, inside which `==` assigns.
    let mut braces = 0usize;
    let mut name_start = 0;
    // Just after the last `$` and any of zsh's unbraced flags after it (`$#a`, `$+a`, `$^a`,
    // `$=a`, `$~a`): a `[` there is `$[`, and one after a name or a special parameter that
    // begins there is a subscript.
    let mut sigil = usize::MAX;
    let at = |i: Option<usize>| i.and_then(|i| form.get(i)).copied();
    for (i, &c) in form.iter().enumerate() {
        let before = at(i.checked_sub(1));
        let opens = match c {
            b'(' => at(Some(i + 1)) == Some(b'('),
            b'{' => before == Some(b'$'),
            // `$[`, the `[` after `$name`, whose name began at `name_start`, or after `$?`.
            b'[' => {
                sigil == i
                    || (name_start < i && sigil == name_start)
                    || (i > 0 && sigil == i - 1 && b"?#*@-$!0123456789".contains(&form[i - 1]))
            }
            _ => false,
        };
        if !(c.is_ascii_alphanumeric() || c == b'_') {
            name_start = i + 1;
        }
        if c == b'$' || (sigil == i && b"#+^=~".contains(&c)) {
            sigil = i + 1;
        }
        match c {
            b'(' | b'{' | b'[' if opens || !open.is_empty() => {
                let dollar_brace = opens && c == b'{';
                braces += usize::from(dollar_brace);
                open.push(if dollar_brace { b'$' } else { c });
            }
            b')' | b'}' | b']' => {
                if let Some(top) = open.pop() {
                    if !matches!((top, c), (b'(', b')') | (b'[', b']') | (b'{' | b'$', b'}')) {
                        return Some(BOUNDS_REASON);
                    }
                    braces -= usize::from(top == b'$');
                }
            }
            _ => {}
        }
        if open.is_empty() {
            continue;
        }
        let assigns = match c {
            b'=' => match before {
                _ if at(Some(i + 1)) == Some(b'=') => braces > 0,
                Some(b'=' | b'!') => false,
                Some(b'<' | b'>') => at(i.checked_sub(2)) == before,
                _ => true,
            },
            b'+' | b'-' => before == Some(c),
            _ => false,
        };
        if assigns {
            return Some(EXPANSION_REASON);
        }
    }
    None
}

// ------------------------------------------------------------------ FR-037 (D39, D40)

/// Programs that can put input into a terminal session, each a route into a pane outside
/// Tervin's gate (D39).
const ROUTE_NAMES: [&str; 7] = [
    // `send-keys` into a pane Tervin shares with tmux's other clients, or into tmux run in one.
    "tmux",
    // `-X stuff` into a GNU screen window, which reaches the shell where screen runs in a pane.
    "screen",
    // `UNIX-CONNECT`, `UNIX-CLIENT` and `GOPEN` reach a Unix socket; `EXEC` runs a program.
    "socat",
    // A script can have System Events type into the focused window, a Tervin pane among them.
    "osascript",
    // Each reaches a Unix socket, and ncat runs a program or a shell text.
    "nc",
    "ncat",
    "netcat",
];

/// `tervin ctl`'s verbs that read and write nothing into a pane (`cli.rs`):
/// `every_ctl_read_verb_is_one_the_cli_defines` holds this against tervin-app's source.
pub(crate) const CTL_READS: [&str; 11] = [
    "list-panes",
    "read-block",
    "wait-block",
    "list-blocks",
    "try-command",
    "list-threads",
    "wait-thread",
    "read-thread",
    "read-plan",
    "list-runs",
    "disclosure",
];

/// The PTY daemon's socket, whose input frames reach a pane with no gate consulted
/// (`SOCKET_NAME` in tervin-app's `daemon.rs`, held by `the_socket_names_fr_037_reads_are_tervin_s_own`).
pub(crate) const DAEMON_SOCKET: &str = "daemon.sock";

/// The characters that continue a word around a name (FR-037): a name beside one of these
/// is part of a longer word. `/` continues a word only after the name, so `/usr/bin/ncat`
/// names ncat and `tmux/` does not name tmux.
fn continues_a_word(c: u8) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.')
}

fn occurrences<'a>(form: &'a str, name: &'a str) -> impl Iterator<Item = usize> + 'a {
    form.match_indices(name).map(|(at, _)| at)
}

fn ends_a_word(form: &[u8], end: usize) -> bool {
    form.get(end)
        .is_none_or(|&c| !continues_a_word(c) && c != b'/')
}

/// Whether the name of `len` bytes at `at` is a whole word, or the value attached to an
/// option: a word that begins with `-`, then letters or `-`, then the name (`env -Stmux`,
/// `script -qctmux`).
fn named_at(bytes: &[u8], at: usize, len: usize) -> bool {
    if !ends_a_word(bytes, at + len) {
        return false;
    }
    if at == 0 || !continues_a_word(bytes[at - 1]) {
        return true;
    }
    let mut start = at;
    while start > 0 && (bytes[start - 1].is_ascii_lowercase() || bytes[start - 1] == b'-') {
        start -= 1;
    }
    at - start >= 2 && bytes[start] == b'-' && (start == 0 || !continues_a_word(bytes[start - 1]))
}

fn named(form: &str, name: &str) -> bool {
    occurrences(form, name).any(|at| named_at(form.as_bytes(), at, name.len()))
}

/// Tervin's run directory: the components `tervin` and `run`, or `tervin-` and sixteen
/// hexadecimal digits (`paths::runtime_dir`, and `paths::socket_dir_for`'s fallback).
fn names_the_run_directory(form: &str) -> bool {
    let bytes = form.as_bytes();
    let starts_a_component = |at: usize| at == 0 || !continues_a_word(bytes[at - 1]);
    let ends_a_component = |end: usize| bytes.get(end).is_none_or(|&c| !continues_a_word(c));
    occurrences(form, "tervin/run").any(|at| starts_a_component(at) && ends_a_component(at + 10))
        || occurrences(form, "tervin-").any(|at| {
            starts_a_component(at)
                && bytes.len() >= at + 23
                && bytes[at + 7..at + 23].iter().all(|c| c.is_ascii_hexdigit())
                && ends_a_component(at + 23)
        })
}

/// `tervin`, read as the seven names are, with the whole word `ctl` anywhere after it.
fn names_tervin_ctl(form: &str) -> bool {
    let bytes = form.as_bytes();
    let tervin = occurrences(form, "tervin").find(|&at| named_at(bytes, at, 6));
    tervin.is_some_and(|after| {
        occurrences(form, "ctl")
            .any(|at| at > after && !continues_a_word(bytes[at - 1]) && ends_a_word(bytes, at + 3))
    })
}

/// `tervin attach`, which types into a terminal as directly as `ctl send-text` does (#992).
///
/// Next to each other and not anywhere after: `attach` is an ordinary word, and a folder named
/// `tervin` is where Tervin itself is worked on.
fn names_tervin_attach(form: &str) -> bool {
    let words: Vec<&str> = form.split_whitespace().collect();
    words.windows(2).any(|pair| {
        named(pair[0], "tervin") && pair[0].ends_with("tervin") && named(pair[1], "attach")
    })
}

/// FR-037 (D40): whether the line's text names a way into a terminal session. It reads the
/// text, twice, as typed and with every `'`, `"` and `\` removed, each lowercased, and reads
/// no program's options. A `tervin ctl` read verb is excepted only where it is the whole
/// line: `segments`, wrappers looked through, are that one command with no assignment
/// before it, and `tervin` is in neither form anywhere else, even inside a longer word
/// (code review round 1 findings 3 and 4).
pub(crate) fn names_a_route(text: &str, segments: &[Segment]) -> bool {
    let typed = text.to_ascii_lowercase();
    let unquoted: String = typed
        .chars()
        .filter(|c| !matches!(c, '\'' | '"' | '\\'))
        .collect();
    let forms = [typed.as_str(), unquoted.as_str()];
    let a_read_alone = matches!(segments, [only] if only.name == "tervin"
        && only.env.is_empty()
        && only.args.first().is_some_and(|a| a == "ctl")
        && only.args.get(1).is_some_and(|verb| CTL_READS.contains(&verb.as_str())))
        && forms.iter().all(|form| form.matches("tervin").count() == 1);
    forms.iter().any(|form| {
        ROUTE_NAMES.iter().any(|name| named(form, name))
            || (names_tervin_ctl(form) && !a_read_alone)
            || names_tervin_attach(form)
            || form.contains(DAEMON_SOCKET)
            || names_the_run_directory(form)
    })
}

// ------------------------------------------------------------------ the tables

/// How an option takes its value (FR-008).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Value {
    None,
    /// The next word whatever it looks like, `--x=value`, or the rest of a short cluster.
    Required,
    /// `--x=value` or the rest of a short cluster only.
    Optional,
    /// `--x=value` only: the revision parser's `skip_prefix` options.
    Eq,
}

#[derive(Clone, Copy)]
enum Class {
    Low,
    Find(&'static Rule),
    RunsProgram,
    /// Low only as one of the names listed (D30, D31); any other value is not read as safe.
    Named(&'static [&'static str]),
}

#[derive(Clone, Copy)]
struct Opt {
    long: Option<&'static str>,
    short: Option<&'static str>,
    value: Value,
    class: Class,
}

const fn long(name: &'static str) -> Opt {
    Opt {
        long: Some(name),
        short: None,
        value: Value::None,
        class: Class::Low,
    }
}

const fn short(spelling: &'static str) -> Opt {
    Opt {
        long: None,
        short: Some(spelling),
        value: Value::None,
        class: Class::Low,
    }
}

const fn both(short: &'static str, long: &'static str) -> Opt {
    Opt {
        long: Some(long),
        short: Some(short),
        value: Value::None,
        class: Class::Low,
    }
}

impl Opt {
    const fn takes(self, value: Value) -> Opt {
        Opt { value, ..self }
    }
    const fn is(self, class: Class) -> Opt {
        Opt { class, ..self }
    }
    fn label(&self) -> &'static str {
        self.long.or(self.short).unwrap_or("")
    }
    fn short_letter(&self) -> Option<char> {
        self.short.and_then(|s| s.chars().nth(1))
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Parser {
    /// `parse_options`: short clusters, and a `--no-` form for most options.
    Options,
    /// The revision parser and the hand-written ones: each word compared exactly.
    Exact,
}

struct Sub {
    name: &'static str,
    parser: Parser,
    options: &'static [Opt],
    /// Every other option git 2.54.0 lists for it, not read as safe (D25, FR-013): long
    /// spellings as the completion helper prints them (`=` marks a value) and short ones as
    /// `-x` or `-x=`.
    others: &'static str,
    /// `--` ends the options and pathspecs follow.
    dashdash: bool,
    /// `-<number>` is `-n <number>`.
    numbers: bool,
}

/// D30: the built-in pretty formats, each a layout of the commit's own headers and message.
const PRETTY_NAMES: &[&str] = &["oneline", "short", "medium", "full", "fuller", "raw"];
/// D30: date layouts that read nothing but the date.
const DATE_NAMES: &[&str] = &["iso", "relative", "short"];
/// D30: sort keys that read a ref's name or an object's header, each alone or after `-`.
const SORT_KEYS: &[&str] = &[
    "refname",
    "objectname",
    "authordate",
    "committerdate",
    "creatordate",
    "taggerdate",
    "version:refname",
    "v:refname",
    "-refname",
    "-objectname",
    "-authordate",
    "-committerdate",
    "-creatordate",
    "-taggerdate",
    "-version:refname",
    "-v:refname",
];

/// D31: configuration keys that cannot turn on signing, verification or a program.
const INERT_KEYS: [&str; 6] = [
    "user.name",
    "user.email",
    "color.ui",
    "core.quotepath",
    "core.abbrev",
    "init.defaultbranch",
];

const fn sub(name: &'static str, parser: Parser, options: &'static [Opt]) -> Sub {
    Sub {
        name,
        parser,
        options,
        others: "",
        dashdash: false,
        numbers: false,
    }
}

impl Sub {
    const fn others(self, others: &'static str) -> Sub {
        Sub { others, ..self }
    }
    const fn dashdash(self) -> Sub {
        Sub {
            dashdash: true,
            ..self
        }
    }
    const fn numbers(self) -> Sub {
        Sub {
            numbers: true,
            ..self
        }
    }
}

// FR-019: a read-only subcommand writes no ref and no file of the work tree, so its listed
// options choose only what is printed and how; none names a program, a file or a viewer.
const STATUS: &[Opt] = &[
    short("-s"),
    long("--short"),
    short("-b"),
    long("--branch"),
    long("--porcelain").takes(Value::Optional),
    long("--long"),
    short("-u").takes(Value::Optional),
    long("--untracked-files").takes(Value::Optional),
    long("--ignored"),
    short("-z"),
    short("-v"),
];
const LOG: &[Opt] = &[
    long("--oneline"),
    long("--stat"),
    long("--shortstat"),
    long("--numstat"),
    long("--name-only"),
    long("--name-status"),
    short("-p"),
    long("--patch"),
    long("--no-patch"),
    short("-s"),
    long("--format")
        .takes(Value::Eq)
        .is(Class::Named(PRETTY_NAMES)),
    long("--pretty")
        .takes(Value::Optional)
        .is(Class::Named(PRETTY_NAMES)),
    long("--graph"),
    long("--decorate"),
    long("--all"),
    short("-n").takes(Value::Required),
    long("--max-count").takes(Value::Required),
    long("--since").takes(Value::Required),
    long("--until").takes(Value::Required),
    long("--author").takes(Value::Required),
    long("--grep").takes(Value::Required),
    short("-S").takes(Value::Required),
    short("-G").takes(Value::Required),
    long("--follow"),
    long("--first-parent"),
    long("--merges"),
    long("--no-merges"),
    long("--reverse"),
    long("--date")
        .takes(Value::Required)
        .is(Class::Named(DATE_NAMES)),
    long("--abbrev-commit"),
    long("--color").takes(Value::Optional),
    long("--no-color"),
    short("-U").takes(Value::Optional),
    long("--unified").takes(Value::Optional),
    short("-w"),
    long("--ignore-all-space"),
    long("--word-diff").takes(Value::Optional),
    long("--cached"),
    long("--staged"),
    long("--diff-filter").takes(Value::Required),
    long("--exit-code"),
    long("--quiet"),
    long("--check"),
];
const SHORTLOG: &[Opt] = &[
    short("-s"),
    long("--summary"),
    short("-n"),
    long("--numbered"),
    short("-e"),
    long("--email"),
];
const GREP: &[Opt] = &[
    short("-n"),
    short("-i"),
    short("-l"),
    short("-w"),
    short("-c"),
    short("-E"),
    short("-F"),
    short("-e").takes(Value::Required),
    short("-I"),
    long("--cached"),
];
const BLAME: &[Opt] = &[
    short("-L").takes(Value::Required),
    short("-w"),
    short("-s"),
    short("-e"),
];
const REV_PARSE: &[Opt] = &[
    long("--show-toplevel"),
    long("--show-prefix"),
    long("--git-dir"),
    long("--absolute-git-dir"),
    long("--git-common-dir"),
    long("--is-inside-work-tree"),
    long("--is-bare-repository"),
    long("--abbrev-ref"),
    long("--symbolic-full-name"),
    long("--short").takes(Value::Optional),
    long("--verify"),
    short("-q"),
    long("--quiet"),
];
const REV_LIST: &[Opt] = &[
    long("--count"),
    long("--all"),
    short("-n").takes(Value::Required),
    long("--max-count").takes(Value::Required),
    long("--first-parent"),
    long("--no-merges"),
    long("--reverse"),
    long("--left-right"),
];
const LS_FILES: &[Opt] = &[
    both("-c", "--cached"),
    both("-m", "--modified"),
    both("-o", "--others"),
    both("-d", "--deleted"),
    both("-u", "--unmerged"),
    both("-s", "--stage"),
    both("-i", "--ignored"),
    long("--exclude-standard"),
    long("--directory"),
    long("--error-unmatch"),
    long("--full-name"),
    short("-z"),
];
const LS_TREE: &[Opt] = &[
    short("-r"),
    short("-d"),
    short("-t"),
    short("-l"),
    long("--name-only"),
    long("--full-tree"),
    short("-z"),
];
const CAT_FILE: &[Opt] = &[short("-p"), short("-t"), short("-s"), short("-e")];
const SHOW_REF: &[Opt] = &[
    long("--heads"),
    long("--branches"),
    long("--tags"),
    long("--verify"),
    both("-q", "--quiet"),
];
const FOR_EACH_REF: &[Opt] = &[
    long("--sort")
        .takes(Value::Required)
        .is(Class::Named(SORT_KEYS)),
    long("--count").takes(Value::Required),
];
const MERGE_BASE: &[Opt] = &[long("--is-ancestor"), long("--all")];
const DESCRIBE: &[Opt] = &[
    long("--tags"),
    long("--always"),
    long("--abbrev").takes(Value::Optional),
    long("--exact-match"),
    long("--long"),
    long("--dirty"),
];
const DIFF_TREE: &[Opt] = &[
    short("-r"),
    long("--no-commit-id"),
    long("--name-only"),
    long("--name-status"),
    long("--stat"),
];
const DIFF_INDEX: &[Opt] = &[
    long("--quiet"),
    long("--cached"),
    long("--name-only"),
    long("--name-status"),
];
const CHECK_IGNORE: &[Opt] = &[short("-v"), short("-q")];
const LS_REMOTE: &[Opt] = &[
    long("--heads"),
    long("--branches"),
    long("--tags"),
    long("--refs"),
    // Each names the program the remote end runs.
    long("--upload-pack")
        .takes(Value::Required)
        .is(Class::RunsProgram),
    long("--exec").takes(Value::Required).is(Class::RunsProgram),
];

// FR-020: write subcommands, each Low only in the forms named, and each argued in spec.md.
// `add` writes the index and nothing else; a staged version it replaces is D22's.
const ADD: &[Opt] = &[
    both("-A", "--all"),
    both("-u", "--update"),
    both("-N", "--intent-to-add"),
    both("-v", "--verbose"),
];
// A commit adds a commit on top of `HEAD`; what it ends of an operation in progress is D23's.
const COMMIT: &[Opt] = &[
    both("-m", "--message").takes(Value::Required),
    both("-F", "--file").takes(Value::Required),
    both("-a", "--all"),
    both("-q", "--quiet"),
    both("-s", "--signoff"),
    long("--allow-empty"),
    long("--author").takes(Value::Required),
    // D9.
    long("--amend").is(Class::Find(&AMEND)),
    // D10.
    both("-n", "--no-verify").is(Class::Find(&SKIP_HOOKS)),
];
// D38: no push is Low; the options keep their findings.
const PUSH: &[Opt] = &[
    both("-f", "--force").is(Class::Find(&FORCE_PUSH)),
    long("--mirror").is(Class::Find(&FORCE_PUSH)),
    both("-d", "--delete").is(Class::Find(&PUSH_DELETE)),
    long("--prune").is(Class::Find(&PUSH_DELETE)),
    long("--force-with-lease")
        .takes(Value::Optional)
        .is(Class::Find(&FORCE_PUSH_WITH_LEASE)),
    long("--force-if-includes").is(Class::Find(&FORCE_PUSH_WITH_LEASE)),
    long("--no-verify").is(Class::Find(&SKIP_HOOKS)),
    // Each names the program the remote end runs.
    long("--receive-pack")
        .takes(Value::Required)
        .is(Class::RunsProgram),
    long("--exec").takes(Value::Required).is(Class::RunsProgram),
];
// With no destination on the line, fetch writes `FETCH_HEAD` (D23), the refs the configured
// refspecs name (configuration), and tags it only creates (FR-014).
const FETCH: &[Opt] = &[
    long("--all"),
    long("--tags"),
    both("-q", "--quiet"),
    both("-v", "--verbose"),
    both("-p", "--prune").is(Class::Find(&REF_PRUNE)),
    both("-P", "--prune-tags").is(Class::Find(&REF_PRUNE)),
    both("-f", "--force").is(Class::Find(&BRANCH_OVERWRITE)),
    both("-u", "--update-head-ok").is(Class::Find(&BRANCH_OVERWRITE)),
    long("--upload-pack")
        .takes(Value::Required)
        .is(Class::RunsProgram),
];
// The fetch above and then a merge that refuses to overwrite an uncommitted change.
const PULL: &[Opt] = &[
    long("--ff-only"),
    long("--no-rebase"),
    long("--no-edit"),
    both("-q", "--quiet"),
    both("-v", "--verbose"),
    both("-r", "--rebase")
        .takes(Value::Optional)
        .is(Class::Find(&REBASE)),
    both("-f", "--force").is(Class::Find(&BRANCH_OVERWRITE)),
    both("-p", "--prune").is(Class::Find(&REF_PRUNE)),
    long("--no-verify").is(Class::Find(&SKIP_HOOKS)),
    long("--upload-pack")
        .takes(Value::Required)
        .is(Class::RunsProgram),
];
// A switch refuses where a tracked file's uncommitted change would be overwritten.
const SWITCH: &[Opt] = &[
    both("-c", "--create").takes(Value::Required),
    both("-d", "--detach"),
    both("-t", "--track"),
    both("-q", "--quiet"),
    both("-C", "--force-create")
        .takes(Value::Required)
        .is(Class::Find(&BRANCH_OVERWRITE)),
    both("-f", "--force").is(Class::Find(&DISCARD_CHANGES)),
    long("--discard-changes").is(Class::Find(&DISCARD_CHANGES)),
];
// FR-016: as `switch`, and one operand only where D4's lookup confirms a branch.
const CHECKOUT: &[Opt] = &[
    short("-b").takes(Value::Required),
    both("-t", "--track"),
    both("-q", "--quiet"),
    both("-f", "--force").is(Class::Find(&DISCARD_CHANGES)),
    short("-B")
        .takes(Value::Required)
        .is(Class::Find(&BRANCH_OVERWRITE)),
];
// Listing reads; creating refuses a name that exists; `-u`, `--track` and `-m` write the
// upstream keys and move a branch's configuration with it (FR-012).
const BRANCH: &[Opt] = &[
    both("-a", "--all"),
    both("-r", "--remotes"),
    both("-v", "--verbose"),
    both("-l", "--list"),
    long("--show-current"),
    long("--contains"),
    long("--merged"),
    long("--no-merged"),
    long("--sort")
        .takes(Value::Required)
        .is(Class::Named(SORT_KEYS)),
    both("-t", "--track"),
    short("-u").takes(Value::Required),
    long("--set-upstream-to").takes(Value::Required),
    both("-m", "--move"),
    // D5.
    both("-d", "--delete").is(Class::Find(&BRANCH_DELETE)),
    short("-D").is(Class::Find(&BRANCH_DELETE_FORCE)),
    both("-f", "--force").is(Class::Find(&BRANCH_OVERWRITE)),
    short("-M").is(Class::Find(&BRANCH_OVERWRITE)),
    short("-C").is(Class::Find(&BRANCH_OVERWRITE)),
];
// Listing reads; creating refuses a name that exists without a force.
const TAG: &[Opt] = &[
    both("-l", "--list"),
    long("--sort")
        .takes(Value::Required)
        .is(Class::Named(SORT_KEYS)),
    long("--contains").takes(Value::Required),
    both("-a", "--annotate"),
    both("-m", "--message").takes(Value::Required),
    both("-d", "--delete").is(Class::Find(&TAG_DELETE)),
    both("-f", "--force").is(Class::Find(&TAG_OVERWRITE)),
];
const STASH_SHOW: &[Opt] = &[both("-p", "--patch"), long("--stat")];
// `apply` and `pop` refuse where an uncommitted change would be overwritten; `pop` drops
// the entry only after it applied, which D21 excepts.
const STASH_APPLY: &[Opt] = &[long("--index"), both("-q", "--quiet")];
// Writing the index alone loses no work-tree content (D22).
const RESTORE: &[Opt] = &[both("-S", "--staged")];
// `--cached` removes from the index only.
const RM: &[Opt] = &[
    long("--cached"),
    short("-r"),
    both("-q", "--quiet"),
    both("-f", "--force").is(Class::Find(&DISCARD_CHANGES)),
];
// `mv` carries a tracked file's change with it and refuses a destination that exists.
const MV: &[Opt] = &[both("-f", "--force").is(Class::Find(&MV_OVERWRITE))];
// None writes the work tree; the index is D22's and the operation state D23's.
const RESET: &[Opt] = &[
    long("--soft"),
    long("--mixed"),
    both("-q", "--quiet"),
    long("--hard").is(Class::Find(&RESET_HARD)),
];
// A merge refuses to overwrite an uncommitted change and keeps the old tip as a parent.
const MERGE: &[Opt] = &[
    long("--ff-only"),
    long("--no-ff"),
    long("--no-edit"),
    short("-m").takes(Value::Required),
    long("--continue"),
    long("--abort").is(Class::Find(&RESOLUTION_DISCARD)),
    long("--no-verify").is(Class::Find(&SKIP_HOOKS)),
];
// No Low form: `--continue` is not read and every other form rewrites (FR-020).
const REBASE_OPTS: &[Opt] = &[
    long("--continue"),
    long("--abort").is(Class::Find(&RESOLUTION_DISCARD)),
    long("--skip").is(Class::Find(&RESOLUTION_DISCARD)),
];
// Each applies a commit's change on top of `HEAD`; `--continue` is not read (round 2
// finding 3).
const CHERRY_PICK: &[Opt] = &[
    short("-x"),
    long("--continue"),
    long("--abort").is(Class::Find(&RESOLUTION_DISCARD)),
    long("--skip").is(Class::Find(&RESOLUTION_DISCARD)),
];
const REVERT: &[Opt] = &[
    long("--no-edit"),
    long("--continue"),
    long("--abort").is(Class::Find(&RESOLUTION_DISCARD)),
    long("--skip").is(Class::Find(&RESOLUTION_DISCARD)),
];
// `init` overwrites nothing that is there; `--template` names the hooks a repository gets.
const INIT: &[Opt] = &[
    both("-q", "--quiet"),
    both("-b", "--initial-branch").takes(Value::Required),
    long("--template")
        .takes(Value::Required)
        .is(Class::RunsProgram),
];
// `clone` writes a new directory from the URL FR-014 read.
const CLONE: &[Opt] = &[
    long("--depth").takes(Value::Required),
    both("-b", "--branch").takes(Value::Required),
    long("--single-branch"),
    both("-q", "--quiet"),
    // Round 1 finding 11: a later plain push from the clone is a mirror push.
    long("--mirror").is(Class::Find(&REMOTE_MIRROR_PUSH)),
    both("-u", "--upload-pack")
        .takes(Value::Required)
        .is(Class::RunsProgram),
    long("--template")
        .takes(Value::Required)
        .is(Class::RunsProgram),
];
const REMOTE: &[Opt] = &[short("-v")];
// `add`'s `--mirror` is read by the mode it resolves to (round 1 finding 11).
const REMOTE_ADD: &[Opt] = &[long("--mirror").takes(Value::Optional)];
// D26: reading only; every write is `git.config_write`, whatever its key.
const CONFIG: &[Opt] = &[
    long("--global"),
    long("--local"),
    long("--show-origin"),
    long("--get"),
    long("--get-all"),
    long("--get-regexp"),
    both("-l", "--list"),
    long("--unset").is(Class::Find(&CONFIG_WRITE)),
    long("--unset-all").is(Class::Find(&CONFIG_WRITE)),
    long("--add").is(Class::Find(&CONFIG_WRITE)),
    long("--replace-all").is(Class::Find(&CONFIG_WRITE)),
    long("--rename-section").is(Class::Find(&CONFIG_WRITE)),
    long("--remove-section").is(Class::Find(&CONFIG_WRITE)),
    both("-e", "--edit").is(Class::Find(&CONFIG_WRITE)),
];
const REFLOG: &[Opt] = &[short("-n").takes(Value::Required)];
const REFLOG_EXPIRE_OPTS: &[Opt] = &[
    long("--expire").takes(Value::Required),
    long("--expire-unreachable").takes(Value::Required),
];
// `add` refuses a directory that is not empty and a branch checked out elsewhere.
const WORKTREE_ADD: &[Opt] = &[
    short("-b").takes(Value::Required),
    short("-B")
        .takes(Value::Required)
        .is(Class::Find(&BRANCH_OVERWRITE)),
];
// Low only as a dry run (FR-018); the floor still applies.
const CLEAN_OPTS: &[Opt] = &[
    both("-n", "--dry-run"),
    both("-f", "--force").is(Class::Find(&CLEAN)),
    short("-x").is(Class::Find(&CLEAN)),
    short("-d").is(Class::Find(&CLEAN)),
];
const SYMBOLIC_REF_OPTS: &[Opt] = &[
    both("-q", "--quiet"),
    long("--short"),
    both("-d", "--delete").is(Class::Find(&SYMBOLIC_REF_DELETE)),
];

include!("git_others.rs");

const SUBCOMMANDS: &[Sub] = &[
    sub("status", Parser::Options, STATUS)
        .others(OTHERS_STATUS)
        .dashdash(),
    sub("log", Parser::Exact, LOG)
        .others(OTHERS_LOG)
        .dashdash()
        .numbers(),
    sub("show", Parser::Exact, LOG)
        .others(OTHERS_SHOW)
        .dashdash()
        .numbers(),
    sub("diff", Parser::Exact, LOG)
        .others(OTHERS_DIFF)
        .dashdash()
        .numbers(),
    sub("shortlog", Parser::Options, SHORTLOG).others(OTHERS_SHORTLOG),
    sub("grep", Parser::Options, GREP)
        .others(OTHERS_GREP)
        .dashdash(),
    sub("blame", Parser::Options, BLAME)
        .others(OTHERS_BLAME)
        .dashdash(),
    sub("rev-parse", Parser::Exact, REV_PARSE).others(OTHERS_REV_PARSE),
    sub("rev-list", Parser::Exact, REV_LIST)
        .others(OTHERS_REV_LIST)
        .dashdash(),
    sub("ls-files", Parser::Options, LS_FILES)
        .others(OTHERS_LS_FILES)
        .dashdash(),
    sub("ls-tree", Parser::Options, LS_TREE).others(OTHERS_LS_TREE),
    sub("cat-file", Parser::Options, CAT_FILE).others(OTHERS_CAT_FILE),
    sub("show-ref", Parser::Options, SHOW_REF).others(OTHERS_SHOW_REF),
    sub("for-each-ref", Parser::Options, FOR_EACH_REF).others(OTHERS_FOR_EACH_REF),
    sub("merge-base", Parser::Options, MERGE_BASE).others(OTHERS_MERGE_BASE),
    sub("describe", Parser::Options, DESCRIBE).others(OTHERS_DESCRIBE),
    sub("diff-tree", Parser::Exact, DIFF_TREE)
        .others(OTHERS_DIFF_TREE)
        .dashdash(),
    sub("diff-index", Parser::Exact, DIFF_INDEX)
        .others(OTHERS_DIFF_INDEX)
        .dashdash(),
    sub("check-ignore", Parser::Options, CHECK_IGNORE)
        .others(OTHERS_CHECK_IGNORE)
        .dashdash(),
    sub("ls-remote", Parser::Options, LS_REMOTE).others(OTHERS_LS_REMOTE),
    sub("version", Parser::Options, &[]).others(OTHERS_VERSION),
    sub("add", Parser::Options, ADD)
        .others(OTHERS_ADD)
        .dashdash(),
    sub("commit", Parser::Options, COMMIT)
        .others(OTHERS_COMMIT)
        .dashdash(),
    sub("push", Parser::Options, PUSH).others(OTHERS_PUSH),
    sub("fetch", Parser::Options, FETCH).others(OTHERS_FETCH),
    sub("pull", Parser::Options, PULL).others(OTHERS_PULL),
    sub("switch", Parser::Options, SWITCH).others(OTHERS_SWITCH),
    sub("checkout", Parser::Options, CHECKOUT)
        .others(OTHERS_CHECKOUT)
        .dashdash(),
    sub("branch", Parser::Options, BRANCH).others(OTHERS_BRANCH),
    sub("tag", Parser::Options, TAG).others(OTHERS_TAG),
    sub("stash", Parser::Options, &[]).others(OTHERS_STASH),
    sub("restore", Parser::Options, RESTORE)
        .others(OTHERS_RESTORE)
        .dashdash(),
    sub("rm", Parser::Options, RM).others(OTHERS_RM).dashdash(),
    sub("mv", Parser::Options, MV).others(OTHERS_MV),
    sub("reset", Parser::Options, RESET)
        .others(OTHERS_RESET)
        .dashdash(),
    sub("merge", Parser::Options, MERGE).others(OTHERS_MERGE),
    sub("rebase", Parser::Options, REBASE_OPTS).others(OTHERS_REBASE),
    sub("cherry-pick", Parser::Options, CHERRY_PICK).others(OTHERS_CHERRY_PICK),
    sub("revert", Parser::Options, REVERT).others(OTHERS_REVERT),
    sub("init", Parser::Options, INIT).others(OTHERS_INIT),
    sub("clone", Parser::Options, CLONE).others(OTHERS_CLONE),
    sub("remote", Parser::Options, REMOTE).others(OTHERS_REMOTE),
    sub("config", Parser::Options, CONFIG).others(OTHERS_CONFIG),
    sub("reflog", Parser::Options, REFLOG).others(OTHERS_REFLOG),
    sub("worktree", Parser::Options, &[]).others(OTHERS_WORKTREE),
    sub("clean", Parser::Options, CLEAN_OPTS)
        .others(OTHERS_CLEAN)
        .dashdash(),
    sub("symbolic-ref", Parser::Options, SYMBOLIC_REF_OPTS).others(OTHERS_SYMBOLIC_REF),
];

/// The tables a mode word leads to, `<subcommand>-<mode>`, kept apart from [`SUBCOMMANDS`] so
/// that no such name is ever found as the subcommand itself (code review round 1 finding 1):
/// git runs `git stash-list` as an alias or a `git-stash-list` program, not as `stash list`.
const MODES: &[Sub] = &[
    sub("stash-list", Parser::Options, &[]).others(OTHERS_STASH_LIST),
    sub("stash-show", Parser::Options, STASH_SHOW).others(OTHERS_STASH_SHOW),
    sub("stash-apply", Parser::Options, STASH_APPLY).others(OTHERS_STASH_APPLY),
    sub("stash-pop", Parser::Options, STASH_APPLY).others(OTHERS_STASH_POP),
    sub("remote-add", Parser::Options, REMOTE_ADD).others(OTHERS_REMOTE_ADD),
    sub("remote-show", Parser::Options, &[]).others(OTHERS_REMOTE_SHOW),
    sub("remote-get-url", Parser::Options, &[]).others(OTHERS_REMOTE_GET_URL),
    sub("remote-prune", Parser::Options, &[]).others(OTHERS_REMOTE_PRUNE),
    sub("reflog-show", Parser::Options, REFLOG).others(OTHERS_REFLOG_SHOW),
    sub("reflog-expire", Parser::Options, REFLOG_EXPIRE_OPTS).others(OTHERS_REFLOG_EXPIRE),
    sub("reflog-delete", Parser::Options, &[]).others(OTHERS_REFLOG_DELETE),
    sub("reflog-drop", Parser::Options, &[]).others(OTHERS_REFLOG_DROP),
    sub("worktree-list", Parser::Options, &[]).others(OTHERS_WORKTREE_LIST),
    sub("worktree-add", Parser::Options, WORKTREE_ADD).others(OTHERS_WORKTREE_ADD),
    sub("worktree-remove", Parser::Options, &[]).others(OTHERS_WORKTREE_REMOVE),
    sub("worktree-prune", Parser::Options, &[]).others(OTHERS_WORKTREE_PRUNE),
];

fn table(name: &str) -> Option<&'static Sub> {
    SUBCOMMANDS.iter().find(|s| s.name == name)
}

// ------------------------------------------------------------------ the walk (FR-007, FR-008)

/// One option the walk found, by the label its table entry or `others` gives it.
struct Seen<'a> {
    label: &'static str,
    on: bool,
    value: Option<&'a str>,
}

#[derive(Default)]
struct Walk<'a> {
    seen: Vec<Seen<'a>>,
    operands: Vec<&'a str>,
    paths: Vec<&'a str>,
    dashdash: bool,
    off_table: bool,
    runs_program: bool,
    /// A word that may abbreviate `--dry-run` or `--no-dry-run` (code review round 1
    /// finding 8).
    dry_run_unread: bool,
    findings: Vec<&'static Rule>,
}

impl<'a> Walk<'a> {
    /// The last word on or off among `labels`, last one wins (FR-008).
    fn last(&self, labels: &[&str]) -> Option<&Seen<'a>> {
        self.seen.iter().rev().find(|s| labels.contains(&s.label))
    }
    fn on(&self, labels: &[&str]) -> bool {
        self.last(labels).is_some_and(|s| s.on)
    }
    fn any(&self, labels: &[&str]) -> bool {
        self.seen.iter().any(|s| labels.contains(&s.label))
    }
    /// The final state of a subcommand whose `-n` is `--dry-run`: last wins, and a listed
    /// `--no-dry-run` ends it.
    fn dry_run(&self) -> bool {
        self.last(&["-n", "--dry-run", "--no-dry-run"])
            .is_some_and(|s| s.on && s.label != "--no-dry-run")
    }
    fn find(&mut self, rule: &'static Rule) {
        if !self.findings.iter().any(|r| std::ptr::eq(*r, rule)) {
            self.findings.push(rule);
        }
    }
}

/// An option `others` lists: its label and whether it takes a value.
fn other(sub: &Sub, spelling: &str) -> Option<(&'static str, bool)> {
    sub.others.split_whitespace().find_map(|token| {
        let (name, value) = match token.strip_suffix('=') {
            Some(name) => (name, true),
            None => (token, false),
        };
        (name == spelling).then_some((name, value))
    })
}

fn table_long(sub: &Sub, name: &str) -> Option<&'static Opt> {
    sub.options.iter().find(|o| o.long == Some(name))
}

fn table_short(sub: &Sub, letter: char) -> Option<&'static Opt> {
    sub.options
        .iter()
        .find(|o| o.short_letter() == Some(letter))
}

impl Opt {
    /// Whether `value` keeps this entry Low.
    fn value_is_low(&self, value: Option<&str>) -> bool {
        match self.class {
            Class::Named(names) => value.is_none_or(|v| names.contains(&v)),
            _ => true,
        }
    }
}

fn walk<'a>(sub: &'static Sub, words: &[&'a str], consumed: &mut Vec<Entry>) -> Walk<'a> {
    let mut w = Walk::default();
    let record = |w: &mut Walk<'a>, opt: &'static Opt, on: bool, value: Option<&'a str>| {
        match opt.class {
            Class::Low => {}
            Class::Find(_) => {}
            Class::RunsProgram => w.runs_program = true,
            Class::Named(_) => {
                if on && !opt.value_is_low(value) {
                    w.off_table = true;
                }
            }
        }
        w.seen.push(Seen {
            label: opt.label(),
            on,
            value,
        });
    };
    let mut i = 0;
    while i < words.len() {
        let word = words[i];
        i += 1;
        if w.dashdash {
            w.paths.push(word);
            consumed.push("pathspec");
            continue;
        }
        if word == "--" {
            if !sub.dashdash {
                // FR-008: `push`, `fetch` and `pull` do not list it, and the words after it
                // are still read as a repository and refspecs for findings.
                w.off_table = true;
                consumed.push("--");
                for rest in &words[i..] {
                    w.operands.push(rest);
                    consumed.push("operand");
                }
                break;
            }
            w.dashdash = true;
            consumed.push("--");
            continue;
        }
        if sub.numbers
            && word.len() > 1
            && word.starts_with('-')
            && word[1..].chars().all(|c| c.is_ascii_digit())
        {
            consumed.push("-<number>");
            continue;
        }
        if let Some(body) = word.strip_prefix("--").filter(|b| !b.is_empty()) {
            let (name, inline) = match body.split_once('=') {
                Some((name, value)) => (&word[..2 + name.len()], Some(value)),
                None => (word, None),
            };
            consumed.push("long option");
            if let Some(opt) = table_long(sub, name) {
                let value = match (opt.value, inline) {
                    (Value::None, Some(_)) => {
                        w.off_table = true;
                        continue;
                    }
                    (Value::None, None) => None,
                    (Value::Required, None) => match words.get(i) {
                        Some(next) => {
                            i += 1;
                            consumed.push("value");
                            Some(*next)
                        }
                        None => {
                            w.off_table = true;
                            continue;
                        }
                    },
                    (Value::Eq, None) => {
                        w.off_table = true;
                        continue;
                    }
                    (_, value) => value,
                };
                // An explicit `--no-x` entry also turns `--x` off.
                if let Some(positive) = name.strip_prefix("--no-") {
                    w.seen.push(Seen {
                        label: leak_positive(sub, positive),
                        on: false,
                        value: None,
                    });
                }
                record(&mut w, opt, true, value);
                continue;
            }
            if let Some((label, takes)) = other(sub, name) {
                w.off_table = true;
                let mut value = inline;
                if takes && inline.is_none() {
                    if let Some(next) = words.get(i) {
                        i += 1;
                        consumed.push("value");
                        value = Some(*next);
                    }
                }
                w.seen.push(Seen {
                    label,
                    on: true,
                    value,
                });
                continue;
            }
            // `--no-x` of an option the tables know: its toggle goes off, and the negation,
            // not being listed, is not read as safe.
            if sub.parser == Parser::Options {
                if let Some(positive) = name.strip_prefix("--no-") {
                    let label = format!("--{positive}");
                    let found = table_long(sub, &label)
                        .map(Opt::label)
                        .or_else(|| other(sub, &label).map(|(l, _)| l));
                    if let Some(label) = found {
                        w.off_table = true;
                        w.seen.push(Seen {
                            label,
                            on: false,
                            value: None,
                        });
                        continue;
                    }
                }
            }
            // Not an entry, an abbreviation git might accept among them (D3).
            w.off_table = true;
            let has_dry_run =
                table_long(sub, "--dry-run").is_some() || other(sub, "--dry-run").is_some();
            if has_dry_run
                && ["--dry-run", "--no-dry-run"]
                    .iter()
                    .any(|full| full.starts_with(name))
            {
                w.dry_run_unread = true;
            }
            continue;
        }
        if word.len() > 1 && word.starts_with('-') {
            consumed.push("short option");
            let letters: Vec<(usize, char)> = word[1..].char_indices().collect();
            let mut k = 0;
            while k < letters.len() {
                let (at, letter) = letters[k];
                let rest = &word[1 + at + letter.len_utf8()..];
                k += 1;
                let single = format!("-{letter}");
                if let Some(opt) = table_short(sub, letter) {
                    match opt.value {
                        Value::None => {
                            record(&mut w, opt, true, None);
                            if sub.parser == Parser::Exact && !rest.is_empty() {
                                w.off_table = true;
                                break;
                            }
                        }
                        Value::Required => {
                            let value = if !rest.is_empty() {
                                Some(rest)
                            } else if let Some(next) = words.get(i) {
                                i += 1;
                                consumed.push("value");
                                Some(*next)
                            } else {
                                w.off_table = true;
                                None
                            };
                            record(&mut w, opt, true, value);
                            break;
                        }
                        Value::Optional | Value::Eq => {
                            record(&mut w, opt, true, (!rest.is_empty()).then_some(rest));
                            break;
                        }
                    }
                } else if let Some((label, takes)) = other(sub, &single) {
                    w.off_table = true;
                    let mut value = None;
                    if takes {
                        if !rest.is_empty() {
                            value = Some(rest);
                        } else if let Some(next) = words.get(i) {
                            i += 1;
                            consumed.push("value");
                            value = Some(*next);
                        }
                    }
                    w.seen.push(Seen {
                        label,
                        on: true,
                        value,
                    });
                    if takes {
                        break;
                    }
                } else {
                    // A letter git does not list here: git refuses the line, and the rest of
                    // the cluster is still read so that a finding in it is not lost.
                    w.off_table = true;
                }
                if sub.parser == Parser::Exact {
                    break;
                }
            }
            continue;
        }
        w.operands.push(word);
        consumed.push("operand");
    }
    for opt in sub.options {
        if let Class::Find(rule) = opt.class {
            if w.on(&[opt.label()]) {
                w.find(rule);
            }
        }
    }
    w
}

/// The label of `--<positive>` in `sub`'s table or `others`, for an explicit `--no-` entry.
fn leak_positive(sub: &Sub, positive: &str) -> &'static str {
    let wanted = format!("--{positive}");
    table_long(sub, &wanted)
        .map(Opt::label)
        .or_else(|| other(sub, &wanted).map(|(l, _)| l))
        .unwrap_or("")
}

// ------------------------------------------------------------------ the reader (FR-001 to FR-020)

/// Which table entry, operand shape or step consumed a word (FR-023).
pub(crate) type Entry = &'static str;

/// What the reader made of one git segment (plan.md Design 3).
#[derive(Default)]
pub(crate) struct Reading {
    /// Reasons; each becomes `execution.unread`, High.
    pub(crate) not_read: Vec<String>,
    /// Recognised forms, at their own levels.
    pub(crate) findings: Vec<Finding>,
    /// Command lines configuration or the environment on the line hands to a shell.
    pub(crate) lifted: Vec<String>,
    /// One entry per word of the segment, for FR-023.
    pub(crate) consumed_by: Vec<Entry>,
    /// The subcommand git runs, where one was found.
    pub(crate) subcommand: Option<String>,
}

impl Reading {
    fn not_read(&mut self, reason: &str) {
        if !self.not_read.iter().any(|r| r == reason) {
            self.not_read.push(reason.to_string());
        }
    }
    /// FR-023's Low: nothing not read and nothing found.
    #[cfg(test)]
    pub(crate) fn is_low(&self) -> bool {
        self.not_read.is_empty() && self.findings.is_empty()
    }
}

/// Git's own options that take the next word as their value (git.c `handle_options`), so a
/// walk that does not read them still finds the subcommand after them.
const GLOBAL_WITH_VALUE: [&str; 6] = [
    "--git-dir",
    "--work-tree",
    "--namespace",
    "--config-env",
    "--super-prefix",
    "--attr-source",
];

/// FR-014: a remote given to `push`, `fetch` or `pull` by name.
fn remote_name(word: &str) -> bool {
    !word.is_empty()
        && !word.starts_with('-')
        && word
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

/// FR-014: a URL `clone`, `ls-remote` and `remote add` read: `https`, `http`, `ssh` or `git`,
/// or the scp-like `[user@]host:path`, with a host that does not begin with `-`.
fn url_shape(word: &str) -> bool {
    let host_ok = |authority: &str| {
        let host = authority.rsplit('@').next().unwrap_or("");
        !host.is_empty() && !host.starts_with('-')
    };
    for scheme in ["https://", "http://", "ssh://", "git://"] {
        if let Some(rest) = word.strip_prefix(scheme) {
            return host_ok(rest.split(['/', ':']).next().unwrap_or(""));
        }
    }
    if word.contains("://") || word.contains("::") {
        return false;
    }
    match word.split_once(':') {
        Some((authority, path)) => {
            !authority.contains('/') && !path.is_empty() && host_ok(authority)
        }
        None => false,
    }
}

/// A stash named by its number or as `stash@{<n>}` (FR-020).
fn stash_ref(word: &str) -> bool {
    let digits = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit());
    digits(word)
        || word
            .strip_prefix("stash@{")
            .and_then(|r| r.strip_suffix('}'))
            .is_some_and(digits)
}

/// Whether setting a git config key makes git run its value as a program.
pub(crate) fn git_key_runs_a_program(key: &str) -> bool {
    key.contains("command")
        || key.contains("hook")
        || key.ends_with("editor")
        || key.ends_with("pager")
        || key.ends_with("askpass")
        || key.ends_with("program")
        || key.ends_with("helper")
        || key.ends_with("textconv")
        || key.ends_with("driver")
        || key.ends_with("cmd")
        || key.ends_with("uploadpack")
        || key.ends_with("receivepack")
        || key.starts_with("alias.")
        || key.starts_with("pager.")
        || key.starts_with("filter.")
        || matches!(key, "core.fsmonitor" | "diff.external" | "core.gitproxy")
        // An included file can set any key above.
        || key == "include.path"
        || (key.starts_with("includeif.") && key.ends_with(".path"))
}

/// FR-012: `-c <key>=<value>`, Low only for a key on the inert table.
fn read_configuration(setting: &str, r: &mut Reading) {
    let Some((key, value)) = setting.split_once('=') else {
        r.not_read(CONFIG_REASON);
        return;
    };
    let key = key.to_ascii_lowercase();
    if git_key_runs_a_program(&key) {
        r.not_read(CONFIG_PROGRAM_REASON);
        // A value git hands to the shell is a command line Tervin can read; `!` is how an
        // alias or a helper says so.
        r.lifted.push(value.trim_start_matches('!').to_string());
    } else if !INERT_KEYS.contains(&key.as_str()) {
        r.not_read(CONFIG_REASON);
    }
}

/// Read one git segment (plan.md Design 3). `line` is what the line around it allows, and
/// `lookup` is D4's answer, read only for a checkout of one operand.
pub(crate) fn read(seg: &Segment, line: &LineVerdict, lookup: &Lookup) -> Reading {
    let mut r = Reading::default();
    if seg.unparsed {
        r.not_read(UNPARSED_REASON);
    }
    if seg.continues_from_input {
        r.not_read(INPUT_REASON);
    }
    if line.plain.is_err() {
        r.not_read(PLAIN_REASON);
    }
    if let Err(reason) = line.beside {
        r.not_read(reason);
    }

    // FR-003: redirections, wherever they stand, and their targets.
    let mut words: Vec<&str> = Vec::new();
    let mut i = 0;
    while i < seg.args.len() {
        let word = seg.args[i].as_str();
        match redirection_width(word) {
            0 => {
                // A `<` or `>` the splitter left inside a word is a redirection the shell
                // reads there, unless the word holds a blank, which only quotes put in it.
                // shortcut: a quoted `>` with no blank beside it (`-m 'a>b'`) asks too, until
                // the reader is given each word's quoting.
                if word.contains(['<', '>']) && !word.contains(char::is_whitespace) {
                    r.not_read(REDIRECT_REASON);
                }
                words.push(word);
                i += 1;
            }
            width => {
                for _ in 0..width.min(seg.args.len() - i) {
                    r.consumed_by.push("redirection");
                }
                i += width;
            }
        }
    }

    // FR-004: git's own options.
    let mut at = 0;
    while at < words.len() {
        let word = words[at];
        match word {
            "-C" => {
                r.consumed_by.push("-C");
                if words.get(at + 1).is_none() {
                    r.not_read(GLOBAL_REASON);
                } else {
                    r.consumed_by.push("-C <path>");
                }
                at += 2;
            }
            "-c" => {
                r.consumed_by.push("-c");
                match words.get(at + 1) {
                    Some(setting) => {
                        r.consumed_by.push("-c <key>=<value>");
                        read_configuration(setting, &mut r);
                    }
                    None => r.not_read(CONFIG_REASON),
                }
                at += 2;
            }
            "--no-pager" | "-P" | "--no-optional-locks" => {
                r.consumed_by.push("global option");
                at += 1;
            }
            "--version" => {
                r.consumed_by.push("--version");
                if at + 1 != words.len() {
                    r.not_read(FORM_REASON);
                }
                at = words.len();
            }
            _ if word.starts_with("-c") && !word.starts_with("--") => {
                r.consumed_by.push("-c<key>=<value>");
                read_configuration(&word[2..], &mut r);
                at += 1;
            }
            _ if word.starts_with('-') => {
                r.consumed_by.push("global option");
                r.not_read(GLOBAL_REASON);
                if GLOBAL_WITH_VALUE.contains(&word) && words.get(at + 1).is_some() {
                    r.consumed_by.push("global option's value");
                    at += 1;
                }
                at += 1;
            }
            _ => break,
        }
    }

    // FR-011, step 7: assignments before the command.
    for (name, value) in &seg.env {
        if inert_assignment(name, value) {
            continue;
        }
        if name.starts_with("GIT_CONFIG") {
            r.not_read(ENV_CONFIG_REASON);
        } else if GIT_PROGRAM_VARIABLES.contains(&name.as_str()) {
            r.not_read(ENV_PROGRAM_REASON);
            if !matches!(name.as_str(), "GIT_EXEC_PATH" | "GIT_TEMPLATE_DIR") {
                r.lifted.push(value.clone());
            }
        } else {
            r.not_read(ENV_REASON);
        }
    }

    let Some(&name) = words.get(at) else {
        // `git` alone prints its usage.
        return r;
    };
    r.consumed_by.push("subcommand");
    let rest = &words[at + 1..];
    // FR-029 (3) and (5) once more, where the answer is used: an assignment or an option
    // before the subcommand can point git at another repository than the one looked up.
    let git_stays = seg.env.is_empty()
        && words[..at]
            .iter()
            .all(|w| matches!(*w, "-P" | "--no-pager" | "--no-optional-locks"));
    let lookup = if git_stays { lookup } else { &Lookup::NotAsked };
    r.subcommand = Some(name.to_string());
    read_subcommand(name, rest, lookup, &mut r);
    r
}

fn read_subcommand(name: &str, rest: &[&str], lookup: &Lookup, r: &mut Reading) {
    if name == "push" {
        // D38: before anything else is said about a push.
        r.not_read(PUSH_REASON);
    }
    let Some(sub) = table(name) else {
        r.not_read(SUBCOMMAND_REASON);
        for _ in rest {
            r.consumed_by.push("unread");
        }
        off_table_findings(name, rest, r);
        return;
    };
    // `-h` given alone prints the subcommand's usage (FR-019); push asks in every form.
    if rest == ["-h"] {
        r.consumed_by.push("-h");
        return;
    }
    match name {
        "stash" => return read_stash(rest, r),
        "remote" => return read_remote(rest, r),
        "reflog" => return read_reflog(rest, r),
        "worktree" => return read_worktree(rest, r),
        _ => {}
    }
    let w = walk(sub, rest, &mut r.consumed_by);
    let mut findings: Vec<&'static Rule> = w.findings.clone();
    if w.off_table {
        r.not_read(OPTION_REASON);
    }
    if w.dry_run_unread {
        r.not_read(DRY_RUN_UNREAD_REASON);
    }
    if w.runs_program {
        r.not_read(RUNS_PROGRAM_REASON);
    }
    let one_at_most = |r: &mut Reading, n: usize| {
        if w.operands.len() > n {
            r.not_read(FORM_REASON);
        }
    };
    let dry_run = match name {
        "push" | "mv" | "add" | "rm" => w.dry_run(),
        "fetch" | "pull" => w.on(&["--dry-run"]),
        "clean" => w.on(&["--dry-run"]),
        "commit" => commit_is_a_dry_run(&w),
        _ => false,
    };
    match name {
        "version" => one_at_most(r, 0),
        "cat-file" => {
            if w.operands.len() != 1 {
                r.not_read(FORM_REASON);
            }
        }
        "ls-remote" => {
            if let Some(remote) = w.operands.first() {
                if !remote_name(remote) && !url_shape(remote) {
                    r.not_read(REMOTE_REASON);
                }
            }
        }
        "push" => {
            if !dry_run {
                push_once(&mut findings, &PUSH_PUBLISHES);
            }
            if w.on(&["--force"]) || w.on(&["--mirror"]) {
                findings.retain(|f| !std::ptr::eq(*f, &FORCE_PUSH_WITH_LEASE));
            }
            for refspec in w.operands.iter().skip(1) {
                let (source, _) = refspec.split_once(':').unwrap_or((refspec, ""));
                let null = matches!(source.len(), 40 | 64) && source.bytes().all(|b| b == b'0');
                if refspec.starts_with('+') {
                    push_once(&mut findings, &FORCE_PUSH);
                    findings.retain(|f| !std::ptr::eq(*f, &FORCE_PUSH_WITH_LEASE));
                } else if (*refspec != ":" && refspec.starts_with(':'))
                    || (null && refspec.contains(':'))
                {
                    push_once(&mut findings, &PUSH_DELETE);
                }
            }
        }
        "fetch" | "pull" => {
            if let Some(remote) = w.operands.first() {
                if !remote_name(remote) {
                    r.not_read(REMOTE_REASON);
                }
            }
            let refspecs = w.operands.get(1..).unwrap_or_default();
            if name == "pull" && refspecs.len() > 1 {
                r.not_read(FORM_REASON);
            }
            for refspec in refspecs {
                if *refspec == "tag" || refspec.contains(':') {
                    r.not_read(FETCH_DESTINATION_REASON);
                } else if refspec.contains('*') {
                    r.not_read(FORM_REASON);
                }
                if refspec.starts_with('+') {
                    push_once(&mut findings, &BRANCH_OVERWRITE);
                }
            }
        }
        "switch" => one_at_most(r, 1),
        "checkout" => read_checkout(&w, lookup, &mut findings, r),
        "branch" => {
            let delete = w.on(&["--delete"]);
            let force = w.on(&["--force"]);
            if delete && force {
                findings.retain(|f| !std::ptr::eq(*f, &BRANCH_DELETE));
                push_once(&mut findings, &BRANCH_DELETE_FORCE);
            }
            let listing = w.any(&[
                "--all",
                "--remotes",
                "--verbose",
                "--list",
                "--show-current",
                "--contains",
                "--merged",
                "--no-merged",
                "--sort",
            ]);
            let upstream = w.any(&["-u", "--set-upstream-to"]);
            if !(delete || w.on(&["-D"]) || listing) {
                one_at_most(r, if upstream { 1 } else { 2 });
            }
        }
        "tag" => {
            let listing = w.any(&["--list", "--sort", "--contains"]);
            if !(w.on(&["--delete"]) || listing) {
                one_at_most(r, 2);
            }
        }
        "restore" => {
            let staged = w.on(&["--staged"]);
            if !staged || w.on(&["-W", "--worktree"]) {
                push_once(&mut findings, &DISCARD_CHANGES);
            }
        }
        "rm" => {
            if !w.on(&["--cached"]) {
                push_once(&mut findings, &RM_WORKTREE);
            }
        }
        "mv" => {
            if w.operands.len() < 2 {
                r.not_read(FORM_REASON);
            }
        }
        "rebase" => {
            if w.any(&["--continue"]) {
                r.not_read(REBASE_CONTINUE_REASON);
            }
            let ends = [
                "--continue",
                "--abort",
                "--skip",
                "--quit",
                "--edit-todo",
                "--show-current-patch",
            ];
            if !w.any(&ends) {
                push_once(&mut findings, &REBASE);
            }
        }
        "cherry-pick" | "revert" => {
            if w.any(&["--continue"]) {
                r.not_read(SEQUENCER_REASON);
            }
        }
        "init" => one_at_most(r, 1),
        "clone" => {
            // Clone's own `-c` and `--config` are set in the new repository before it
            // fetches, so a key that runs a program is read as git's own `-c` is (FR-012),
            // though both are off the table.
            for setting in w
                .seen
                .iter()
                .filter(|s| matches!(s.label, "-c" | "--config"))
            {
                if let Some(value) = setting.value {
                    read_configuration(value, r);
                }
            }
            match w.operands.first() {
                Some(url) if url_shape(url) => one_at_most(r, 2),
                Some(_) => r.not_read(REMOTE_REASON),
                None => r.not_read(FORM_REASON),
            }
        }
        "config" => read_config(&w, &mut findings, r),
        "clean" => {
            if !dry_run && findings.is_empty() {
                r.not_read(FORM_REASON);
            }
        }
        "symbolic-ref" => match w.operands.len() {
            1 => {}
            2 => push_once(&mut findings, &SYMBOLIC_REF),
            _ if w.on(&["--delete"]) => {}
            _ => r.not_read(FORM_REASON),
        },
        _ => {}
    }
    finish(findings, dry_run, name == "clean", r);
}

fn push_once(findings: &mut Vec<&'static Rule>, rule: &'static Rule) {
    if !findings.iter().any(|f| std::ptr::eq(*f, rule)) {
        findings.push(rule);
    }
}

/// FR-025, FR-018: under the subcommand's final dry run a finding keeps its rule and level
/// and takes the dry run's reason; for `clean` alone the findings are dropped.
fn finish(findings: Vec<&'static Rule>, dry_run: bool, clean: bool, r: &mut Reading) {
    if dry_run && clean {
        return;
    }
    for rule in findings {
        let mut finding = rule.finding();
        if dry_run {
            finding.reason = DRY_RUN_REASON.to_string();
            finding.side_effects.clear();
        }
        r.findings.push(finding);
    }
}

/// git's own derivation (`builtin/commit.c`, `finalize_deferred_config` and
/// `parse_and_validate_options`; round 2 P3 7): `--dry-run`, or a status format, which `-z`
/// chooses as porcelain where none was chosen.
fn commit_is_a_dry_run(w: &Walk) -> bool {
    let format = w
        .last(&["--short", "--porcelain", "--long"])
        .is_some_and(|s| s.on);
    w.on(&["--dry-run"]) || format || w.on(&["-z", "--null"])
}

fn read_checkout(w: &Walk, lookup: &Lookup, findings: &mut Vec<&'static Rule>, r: &mut Reading) {
    let created = w.any(&["-b", "-B"]);
    // Today's reading of paths, which overwrite from the index or a commit as `restore`
    // does: what follows `--`, a second operand, an operand after `--ours` or `--theirs`,
    // and an operand no branch can be called.
    let sides = w.any(&[
        "--ours",
        "--theirs",
        "-p",
        "--patch",
        "--pathspec-from-file",
    ]);
    let looks_like_a_path =
        |op: &&str| op.starts_with('.') || op.ends_with('/') || op.contains(['*', '?', '[']);
    let given_paths = !w.paths.is_empty()
        || w.operands.len() >= 2
        || (sides && !w.operands.is_empty())
        || w.any(&["--pathspec-from-file"])
        || w.operands.iter().any(looks_like_a_path);
    if given_paths {
        push_once(findings, &DISCARD_CHANGES);
        return;
    }
    if created {
        return;
    }
    match w.operands.as_slice() {
        [_] if w.dashdash => {}
        [one] if *one == "-" || previous_branch(one) => r.not_read(PREVIOUS_BRANCH_REASON),
        [one] => {
            if !matches!(lookup, Lookup::Branch(branch) if branch == one) {
                r.not_read(LOOKUP_REASON);
            }
        }
        _ => r.not_read(FORM_REASON),
    }
}

/// `@{-N}`, which git turns into the branch checked out N switches ago.
fn previous_branch(word: &str) -> bool {
    word.strip_prefix("@{-")
        .and_then(|r| r.strip_suffix('}'))
        .is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()))
}

fn read_config(w: &Walk, findings: &mut Vec<&'static Rule>, r: &mut Reading) {
    let reads = w.any(&["--get", "--get-all", "--get-regexp", "--list"]);
    if !findings.is_empty() {
        return;
    }
    match w.operands.split_first() {
        Some((&"get", keys)) if keys.len() == 1 => {}
        Some((&"list", [])) => {}
        Some((mode, _))
            if matches!(
                *mode,
                "set" | "unset" | "rename-section" | "remove-section" | "edit"
            ) =>
        {
            push_once(findings, &CONFIG_WRITE)
        }
        _ if reads => {
            if w.operands.len() > 2 {
                r.not_read(FORM_REASON);
            }
        }
        Some((_, [])) => {}
        Some(_) => push_once(findings, &CONFIG_WRITE),
        None => r.not_read(FORM_REASON),
    }
}

/// A mode word, and the walk of what follows it under the mode's own table.
fn mode_walk<'a>(parent: &str, mode: &str, rest: &[&'a str], r: &mut Reading) -> Option<Walk<'a>> {
    let name = format!("{parent}-{mode}");
    let sub = MODES.iter().find(|s| s.name == name)?;
    r.consumed_by.push("mode");
    let w = walk(sub, rest, &mut r.consumed_by);
    if w.off_table {
        r.not_read(OPTION_REASON);
    }
    if w.dry_run_unread {
        r.not_read(DRY_RUN_UNREAD_REASON);
    }
    Some(w)
}

fn unread_mode(rest: &[&str], reason: &str, r: &mut Reading) {
    r.consumed_by.push("mode");
    for _ in rest {
        r.consumed_by.push("unread");
    }
    r.not_read(reason);
}

fn read_stash(words: &[&str], r: &mut Reading) {
    let (mode, rest) = match words.split_first() {
        Some((mode, rest)) if !mode.starts_with('-') => (*mode, rest),
        _ => {
            // `git stash` with no mode, or with options only, is `push` (D27).
            for _ in words {
                r.consumed_by.push("unread");
            }
            r.not_read(STASH_SAVE_REASON);
            return;
        }
    };
    match mode {
        "list" => {
            if let Some(w) = mode_walk("stash", "list", rest, r) {
                if !w.operands.is_empty() {
                    r.not_read(FORM_REASON);
                }
            }
        }
        "show" | "apply" | "pop" => {
            if let Some(w) = mode_walk("stash", mode, rest, r) {
                if w.operands.len() > 1 || !w.operands.iter().all(|s| stash_ref(s)) {
                    r.not_read(FORM_REASON);
                }
            }
        }
        "drop" | "clear" => {
            r.consumed_by.push("mode");
            for _ in rest {
                r.consumed_by.push("unread");
            }
            r.findings.push(STASH_DROP.finding());
        }
        "push" | "save" => unread_mode(rest, STASH_SAVE_REASON, r),
        _ => unread_mode(rest, OPTION_REASON, r),
    }
}

fn read_remote(words: &[&str], r: &mut Reading) {
    let mut words = words;
    while let Some((&"-v", rest)) = words.split_first() {
        r.consumed_by.push("-v");
        words = rest;
    }
    let Some((&mode, rest)) = words.split_first() else {
        return;
    };
    match mode {
        "show" | "get-url" => {
            let key = if mode == "show" { "show" } else { "get-url" };
            if let Some(w) = mode_walk("remote", key, rest, r) {
                if w.operands.len() != 1 {
                    r.not_read(FORM_REASON);
                }
            }
        }
        "add" => {
            let Some(w) = mode_walk("remote", "add", rest, r) else {
                return;
            };
            if let Some(mirror) = w.last(&["--mirror"]).filter(|s| s.on) {
                let (push, fetch) = match mirror.value {
                    Some("push") => (true, false),
                    Some("fetch") => (false, true),
                    None => (true, true),
                    Some(_) => {
                        r.not_read(OPTION_REASON);
                        (false, false)
                    }
                };
                if push {
                    r.findings.push(REMOTE_MIRROR_PUSH.finding());
                }
                if fetch {
                    r.findings.push(REMOTE_MIRROR_FETCH.finding());
                }
            }
            match w.operands.as_slice() {
                [_, url] if url_shape(url) => {}
                [_, _] => r.not_read(REMOTE_REASON),
                _ => r.not_read(FORM_REASON),
            }
        }
        "prune" => {
            if let Some(w) = mode_walk("remote", "prune", rest, r) {
                let dry = w.dry_run();
                finish(vec![&REF_PRUNE], dry, false, r);
            }
        }
        "remove" | "rm" => {
            r.consumed_by.push("mode");
            for _ in rest {
                r.consumed_by.push("operand");
            }
            r.findings.push(REMOTE_REMOVE.finding());
        }
        _ => unread_mode(rest, OPTION_REASON, r),
    }
}

fn read_reflog(words: &[&str], r: &mut Reading) {
    let (mode, rest) = match words.split_first() {
        Some((mode, rest)) if !mode.starts_with('-') => (*mode, rest),
        _ => ("", words),
    };
    match mode {
        "show" => {
            mode_walk("reflog", "show", rest, r);
        }
        "expire" => {
            if let Some(w) = mode_walk("reflog", "expire", rest, r) {
                // Off the Low table in every form; with times of its own it drops entries
                // `gc` would have kept (today's finding).
                r.not_read(FORM_REASON);
                if w.any(&["--expire", "--expire-unreachable"]) {
                    finish(vec![&REFLOG_EXPIRE], w.dry_run(), false, r);
                }
            }
        }
        "delete" | "drop" => {
            if let Some(w) = mode_walk("reflog", mode, rest, r) {
                finish(vec![&REFLOG_EXPIRE], w.dry_run(), false, r);
            }
        }
        "" => {
            if let Some(sub) = table("reflog") {
                let w = walk(sub, rest, &mut r.consumed_by);
                if w.off_table {
                    r.not_read(OPTION_REASON);
                }
            }
        }
        // A word that is no mode is the ref `reflog` shows.
        _ if !matches!(mode, "write" | "list" | "exists") => {
            if let Some(sub) = table("reflog") {
                r.consumed_by.push("ref");
                let w = walk(sub, rest, &mut r.consumed_by);
                if w.off_table {
                    r.not_read(OPTION_REASON);
                }
            }
        }
        _ => unread_mode(rest, OPTION_REASON, r),
    }
}

fn read_worktree(words: &[&str], r: &mut Reading) {
    let Some((&mode, rest)) = words.split_first() else {
        r.not_read(FORM_REASON);
        return;
    };
    match mode {
        "list" => {
            if let Some(w) = mode_walk("worktree", "list", rest, r) {
                if !w.operands.is_empty() {
                    r.not_read(FORM_REASON);
                }
            }
        }
        "add" => {
            if let Some(w) = mode_walk("worktree", "add", rest, r) {
                if !(1..=2).contains(&w.operands.len()) {
                    r.not_read(FORM_REASON);
                }
                finish(w.findings.clone(), false, false, r);
            }
        }
        "remove" => {
            if let Some(w) = mode_walk("worktree", "remove", rest, r) {
                let mut found = vec![&WORKTREE_REMOVE];
                if w.on(&["-f", "--force"]) {
                    found.push(&DISCARD_CHANGES);
                }
                finish(found, false, false, r);
            }
        }
        "prune" => {
            if let Some(w) = mode_walk("worktree", "prune", rest, r) {
                finish(vec![&WORKTREE_PRUNE], w.dry_run(), false, r);
            }
        }
        _ => unread_mode(rest, OPTION_REASON, r),
    }
}

/// The findings of subcommands on no table, which are not read and keep what they found
/// before spec 054 (FR-020's last entry).
fn off_table_findings(name: &str, rest: &[&str], r: &mut Reading) {
    match name {
        "update-ref" => r.findings.push(UPDATE_REF.finding()),
        "filter-branch" | "filter-repo" => r.findings.push(FILTER_BRANCH.finding()),
        // `gc` waits out a grace period unless `--prune=` names another, and `prune` has
        // none unless given one, so only its dry run deletes nothing.
        "gc" if rest.iter().any(|a| a.starts_with("--prune=")) => r.findings.push(PRUNE.finding()),
        "prune" if !rest.iter().any(|a| *a == "-n" || *a == "--dry-run") => {
            r.findings.push(PRUNE.finding());
            // A cluster holding `n`, or a word git may take for `--dry-run` or `--no-dry-run`,
            // may be a dry run, which is not read here; Guided then gives no sentence (code
            // review round 2 finding 5).
            let may_be_a_dry_run = |a: &str| match a.strip_prefix("--") {
                Some(long) => {
                    let name = long.split('=').next().unwrap_or_default();
                    !name.is_empty()
                        && ["dry-run", "no-dry-run"]
                            .iter()
                            .any(|f| f.starts_with(name))
                }
                None => a.starts_with('-') && a.contains('n'),
            };
            if rest
                .iter()
                .take_while(|a| **a != "--")
                .any(|a| may_be_a_dry_run(a))
            {
                r.not_read(DRY_RUN_UNREAD_REASON);
            }
        }
        _ => {}
    }
}

// ------------------------------------------------------------------ D4 (FR-029)

/// A name git accepts as a branch (R7), which keeps every path FR-030 opens inside
/// `refs/heads` and the directory given.
fn branch_name(word: &str) -> bool {
    !word.is_empty()
        && !word.starts_with(['-', '.', '/'])
        && !word.ends_with(['/', '.'])
        && !word.ends_with(".lock")
        && word != "@"
        && !word.contains("..")
        && !word.contains("//")
        && !word.contains("@{")
        && !word.contains("/.")
        && !word
            .chars()
            .any(|c| c.is_control() || matches!(c, '~' | '^' | ':' | '?' | '*' | '[' | '\\' | ' '))
}

/// FR-029: the one name `classify_in` may look up, for `git checkout <name>` and nothing
/// else, where nothing on the line moves git away from the directory the caller gave.
pub(crate) fn checkout_question(segments: &[Segment]) -> Option<&str> {
    let first = segments.first()?;
    // (5) The line assigns or exports no variable git reads.
    let assigns = |seg: &Segment| {
        seg.env.iter().any(|(n, _)| git_reads(n))
            || (seg.name == "export"
                && seg
                    .args
                    .iter()
                    .any(|a| git_reads(a.split_once('=').map_or(a.as_str(), |(n, _)| n))))
    };
    if segments.iter().any(assigns) {
        return None;
    }
    // (4) The first segment, and git itself rather than a wrapper.
    if first.name != "git" || first.unparsed || first.continues_from_input {
        return None;
    }
    if plain_line(&first.raw, false).is_err() {
        return None;
    }
    let mut words = first.args.iter().map(String::as_str);
    let mut sub = None;
    for word in words.by_ref() {
        match word {
            // (3) Only these before `checkout`.
            "-P" | "--no-pager" | "--no-optional-locks" => {}
            _ => {
                sub = Some(word);
                break;
            }
        }
    }
    if sub != Some("checkout") {
        return None;
    }
    // (1) One operand, `-q` at most beside it, and no `--`.
    let mut operand = None;
    for word in words {
        match word {
            "-q" | "--quiet" => {}
            _ if word.starts_with('-') && word != "-" => return None,
            _ if operand.is_some() => return None,
            _ => operand = Some(word),
        }
    }
    // (2) A name git accepts as a branch; `-` and `@{-N}` are FR-016's and asked about.
    operand.filter(|name| branch_name(name))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::classify::classify;
    use crate::policy::{covers_everything_that_runs, Pattern};
    use tervin_core::{RiskAssessment, RiskLevel};

    const CWD: &str = "/Users/dev/proj";

    fn rated(line: &str) -> RiskAssessment {
        classify(line, CWD)
    }

    #[track_caller]
    fn low(line: &str) {
        let r = rated(line);
        assert_eq!(
            r.level,
            RiskLevel::Low,
            "`{line}` should be Low: {:?}",
            r.reasons
        );
    }

    #[track_caller]
    fn asks(line: &str) -> RiskAssessment {
        let r = rated(line);
        assert!(
            r.level >= RiskLevel::High,
            "`{line}` should ask, was {:?}: {:?}",
            r.level,
            r.reasons
        );
        r
    }

    #[track_caller]
    fn asks_with(line: &str, reason: &str) -> RiskAssessment {
        let r = asks(line);
        assert!(
            r.reasons.iter().any(|x| x == reason),
            "`{line}` should give \"{reason}\", gave {:?}",
            r.reasons
        );
        r
    }

    #[track_caller]
    fn asks_without(line: &str, reason: &str) {
        let r = asks(line);
        assert!(
            !r.reasons.iter().any(|x| x == reason),
            "`{line}` should not give \"{reason}\": {:?}",
            r.reasons
        );
    }

    #[track_caller]
    fn same_level_and_reasons(line: &str, as_: &str) {
        let (a, b) = (rated(line), rated(as_));
        assert_eq!(a.level, b.level, "`{line}` and `{as_}`");
        for reason in &b.reasons {
            assert!(
                a.reasons.contains(reason),
                "`{line}` lacks \"{reason}\", which `{as_}` gives: {:?}",
                a.reasons
            );
        }
    }

    fn no_rule_covers(line: &str) {
        let program = Pattern::Program {
            program: "git".to_string(),
        };
        assert!(
            !covers_everything_that_runs(&program, line),
            "an allow rule for git covers `{line}`"
        );
    }

    // ---------------------------------------------------------------- T007, US1

    #[test]
    fn a_git_subcommand_tervin_does_not_know_asks_and_no_allow_rule_covers_it() {
        for line in [
            "git co main",
            "git frobnicate",
            "git $sub",
            "git whatchanged",
        ] {
            asks(line);
            no_rule_covers(line);
        }
    }

    #[test]
    fn no_mode_table_s_name_is_read_as_a_top_level_subcommand() {
        // Code review round 1 finding 1: `git stash-list` reached `stash list`'s table
        // without `stash`'s checks, and git runs such a word as an alias or a `git-<name>`
        // program. Every mode table's name, as the subcommand, asks.
        let parents = ["stash", "remote", "reflog", "worktree"];
        let is_mode = |n: &&str| parents.iter().any(|p| n.starts_with(&format!("{p}-")));
        let modes: Vec<&str> = MODES.iter().map(|s| s.name).collect();
        assert_eq!(modes.len(), 16, "{modes:?}");
        assert!(modes.iter().all(is_mode), "{modes:?}");
        let top: Vec<&str> = SUBCOMMANDS.iter().map(|s| s.name).filter(is_mode).collect();
        assert!(top.is_empty(), "mode tables among the subcommands: {top:?}");
        for name in modes {
            for line in [format!("git {name}"), format!("git {name} origin")] {
                asks_with(&line, SUBCOMMAND_REASON);
                no_rule_covers(&line);
            }
        }
    }

    #[test]
    fn an_abbreviated_long_option_asks_whatever_git_would_take_it_for() {
        for line in [
            "git reset --har",
            "git push --mirr origin",
            "git push --forc origin main",
            "git commit --am",
            "git clone --conf core.sshCommand='git -C /p reset --hard; ssh' host:repo",
            // Not an abbreviation, and off fetch's table (D25; round 3 finding 3).
            "git fetch --prefetch origin main",
        ] {
            asks(line);
            no_rule_covers(line);
        }
    }

    #[test]
    fn an_option_value_is_consumed_before_the_option_after_it_is_read() {
        // Round 6 finding 5: `--staged` is the file's name, so restore writes the work tree.
        for line in [
            "git restore --pathspec-from-file --staged",
            "git restore --pathspec-from-file -S",
        ] {
            asks_with(line, OPTION_REASON_FOR_TESTS);
        }
        low("git commit -m --amend");
    }

    #[test]
    fn a_redirection_anywhere_in_a_git_command_is_removed_before_the_subcommand_is_found() {
        // Round 6 finding 3.
        for (line, bare) in [
            ("git </dev/null checkout -f -- .", "git checkout -f -- ."),
            (
                "git </dev/null push --force origin main",
                "git push --force origin main",
            ),
            ("git 2>/dev/null branch -D topic", "git branch -D topic"),
        ] {
            same_level_and_reasons(line, bare);
        }
        asks("git status>out");
        low("git log > notes.txt");
        // FR-005: a redirection's target is a word like any other.
        asks_with("git log > \"$f\"", PLAIN_REASON);
    }

    #[test]
    fn a_word_that_is_not_plain_makes_the_line_s_git_segments_ask() {
        for line in [
            // Round 3.
            "git switch -c topic \"\"*",
            "git commit -m \"$[n]\"",
            // Round 2.
            "git switch -c \"$@\"",
            "git push origin \"refs/heads/$@\"",
            "git commit -m \"${(e)msg}\"",
            // Round 6.
            ": \"${x[0]:=--force}\"; git push \"$x\" origin main",
            ": \"${x::=--force}\"; git push \"$x\" origin main",
            // Revisions 2 and 3 read these Low.
            "git add \"$file\"",
            "git status \"$dir\"",
            "git commit -m \"$msg\"",
            "git -C \"$dir\" status",
            "b=x; git switch -c \"$b\"",
            "git add -- \"$@\"",
            "git push origin \"refs/heads/$b\"",
            "git add $file",
            "git log \"$base\"..HEAD",
            "git add *.ts",
            "git add *(e:'touch m':)",
            "git add =(touch m)",
            "git reset --soft HEAD~1",
            "git show HEAD^",
            "git stash apply stash@{1}",
            "git add {a,b}",
            "git add ~/x",
            "git add =ls",
            "git add a==b",
            "git add a:=b",
            "git commit -m \"fix!\"",
            "git commit -m \"a \\\"b\\\"\"",
            "git commit -m fix #1",
            "git commit -m 'it''s'",
            "git add café",
        ] {
            asks_with(line, PLAIN_REASON);
        }
        // A destructive form keeps its finding beside the not-read reason.
        let forced = asks_with("git push --force \"$r\" main", PLAIN_REASON);
        assert_eq!(forced.level, RiskLevel::Critical);
        for line in [
            "git commit -m 'use ${(e)x}'",
            "git commit -m \"fix the gate\"",
            "git reset --soft 'HEAD~1'",
            "git stash apply 1",
            "git add src/a.ts",
            "git log --format=oneline -1",
            "git -c user.name=x commit -m x",
            "git commit --author='A <a@b.c>' -m x",
            "git branch --set-upstream-to=origin/main",
        ] {
            low(line);
        }
    }

    #[test]
    fn a_glob_qualifier_that_runs_code_asks_on_a_git_line() {
        // zsh evaluates `e:…:`'s text for each file a glob matches. On a git line the reader
        // takes plain literal words only (D24), so this asks; the same qualifier on a line
        // with no git is the general classifier's question (issue #224).
        asks_with("git status *(e:'true':)", PLAIN_REASON);
    }

    #[test]
    fn an_equals_sign_is_plain_only_after_an_option_name_an_assignment_or_a_config_key() {
        // Round 4 finding 2, D29.
        for line in [
            "\"\"=git stash clear; git status",
            "\"\"=git checkout -- f; git status",
            "git commit --message=\"\"=ls",
            "git add ''=ls",
            "git add \"a\"=ls",
            "git add a=b",
            "git log --grep=a=b",
            "env GIT_PAGER=cat git log",
            "GIT_AUTHOR_NAME=\"\"=ls git commit -m x",
            "git -c 'user.name'=x status",
        ] {
            asks_with(line, PLAIN_REASON);
        }
        for line in [
            "git commit --author=x -m y",
            "git commit -mfix=1",
            "git -c core.abbrev=12 log",
            "git -ccore.abbrev=12 log",
            "GIT_PAGER=cat git log",
            "export GIT_PAGER=cat; git log",
        ] {
            low(line);
        }
    }

    #[test]
    fn the_rest_of_the_line_may_not_change_the_shell_git_runs_in() {
        for line in [
            // Round 3 finding 2 with no `$` (R19).
            "set -a; let n; git push origin",
            "set -a; typeset -i x; x=n; git push origin",
            "set -e; git pull",
            "test -f x && git add x",
            "export FOO=1; git push",
            "source .env && git push",
            "eval 'git status'",
            "alias g=git; git status",
            "setopt globsubst; git add x",
            "x=1; git status",
            "FOO=1 npm test && git add -A",
            "cd a b && git status",
            "printf -v x y; git status",
            // Round 4 finding 1.
            "printf x%n GIT_CONFIG_COUNT; git push origin",
            "printf %d GIT_CONFIG_COUNT=1; git push origin",
            // D28.
            "printf done; git status",
            // The shell never reaches `test` when `status` succeeds; the line reads the
            // text, not the paths through it (round 4's note on FR-009).
            "git status || test -f f",
            "time git status",
        ] {
            asks_with(line, BESIDE_REASON);
        }
        // Refused by FR-005 before FR-009 is reached.
        for line in [
            "set -a; : \"$[n]\"; git push origin",
            "(( n )); git push origin",
            "[[ n -eq 1 ]] && git status",
            "a[n]=1; git status",
            "(cd sub && git status)",
            "{ git status; }",
            "f() { :; }; git status",
        ] {
            asks_with(line, PLAIN_REASON);
        }
        // Round 4 finding 7's state on a Low git command that is not a push. The integer
        // attribute on `GIT_AUTHOR_DATE`, given before the line, is the state D34 excepts:
        // the line itself only assigns an inert name, and a line that gives the attribute
        // asks on every line since D36 (FR-035, T029).
        low("GIT_AUTHOR_DATE=n; git status");
        // Round 4's own line asks with every push (D38; `no_push_is_low` holds it).
        asks_with("GIT_AUTHOR_DATE=n; git push origin", PUSH_REASON);
        for line in [
            "cd /work/repo && git status",
            "cd - && git status",
            "npm test && git add -A && git commit -m 'fix'",
            "git log --oneline | head -5",
            "echo done; git status",
            "pwd && git status",
            "true && git status",
            "GIT_PAGER=cat git log",
            "export GIT_PAGER=cat; git log",
            "GIT_PAGER=cat; git log",
            "bash -c 'git status'",
            "nice git status",
        ] {
            low(line);
        }
        // A text read as shell is a line of its own.
        asks_with("bash -c 'let n; git push origin'", BESIDE_REASON);
        asks_with("bash -c \"git add $f\"", PLAIN_REASON);
    }

    #[test]
    fn a_variable_git_reads_set_anywhere_on_the_line_asks_unless_it_is_inert() {
        for line in [
            // Round 6 finding 2.
            "set -a; GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.mirror GIT_CONFIG_VALUE_0=true; git push origin",
            "GIT_PAGER=less git log",
            "GIT_CONFIG_GLOBAL=/dev/null git commit -m x",
            "HOME=/tmp/x git status",
            "GIT_DIR=.git git status",
            "declare -n r=GIT_PAGER; r=x; git log",
            // D29: `env`'s operand is an argument (round 5 P3 7).
            "env GIT_PAGER=cat git log",
        ] {
            asks(line);
        }
        for line in [
            "GIT_PAGER=cat git log",
            "GIT_OPTIONAL_LOCKS=0 git status",
            "GIT_AUTHOR_NAME='A B' git commit -m x",
            "git commit -m 'set EDITOR'",
            "git commit -m \"fix GIT_DIR handling\"",
            // Runs no git, and keeps today's level.
            "echo $GIT_PAGER",
        ] {
            low(line);
        }
    }

    #[test]
    fn push_operands_after_a_double_dash_are_still_refspecs() {
        // Round 1 P3, FR-008.
        let deletes = asks("git push -- origin :topic");
        assert_eq!(deletes.level, RiskLevel::Critical);
        assert!(deletes
            .reasons
            .iter()
            .any(|r| r == "Deletes branches or tags on the remote."));
        asks("git push -- origin main");
        asks("git push --repo=origin main");
    }

    #[test]
    fn a_program_variable_set_through_set_a_is_read_as_the_command_it_holds() {
        // Round 6 finding 2.
        let line = "set -a; GIT_SSH_COMMAND='git -C /project reset --hard; ssh'; git fetch";
        let (a, b) = (rated(line), rated("git -C /project reset --hard"));
        assert!(
            a.level >= b.level,
            "`{line}` is {:?}, below {:?}",
            a.level,
            b.level
        );
    }

    #[test]
    fn configuration_on_the_line_is_low_only_for_an_inert_key() {
        // D31.
        for line in [
            "git -c core.abbrev=12 branch topic",
            "git -c user.name=x commit -m x",
            "git -c color.ui=never diff",
            "git -c init.defaultBranch=main init",
            "GIT_EDITOR=: git merge --continue",
        ] {
            low(line);
        }
        for line in [
            // Round 4 finding 4.
            "git -c commit.gpgsign=true commit -m x",
            "git -c tag.gpgsign=true tag -a v1 -m release",
            "git -c log.showSignature=true log -1",
            "git -c core.pager=cat log",
            "git -c pager.status=true status",
            "git -c column.ui=always branch",
            "git -c core.autocrlf=true add f",
            "git -c color.diff=never diff",
            "git -c advice.detachedHead=false switch x",
            "GIT_EDITOR=true git commit",
            "GIT_SEQUENCE_EDITOR=true git status",
            "git -c push.default=matching push",
            "git -c remote.origin.mirror=true push origin",
            "git -c core.pager=less log",
            "git --config-env=user.name=N status",
            "git -c user.name=\"$NAME\" commit -m x",
        ] {
            asks(line);
        }
    }

    #[test]
    fn a_git_command_whose_words_continue_from_its_input_asks() {
        asks("xargs git push origin");
        asks("find . -name '*.orig' -exec git rm {} +");
        asks("xargs git status");
    }

    #[test]
    fn a_format_date_format_or_sort_key_is_low_only_by_name() {
        // D30, round 4 finding 3.
        for line in [
            "git log --format=%GS -1",
            "git log --format=%h",
            "git log --pretty=format:%h",
            "git log --pretty=tformat:%s",
            "git log --pretty=reference",
            "git log --date=format:%Y",
            "git log --date=iso-strict",
            "git for-each-ref --format='%(signature)'",
            "git for-each-ref --format='%(refname)'",
            "git for-each-ref --sort=signature",
            "git for-each-ref --sort=describe",
            "git branch --list --format='%(signature)'",
            "git tag --sort=contents",
        ] {
            asks(line);
        }
        for line in [
            "git log --format=oneline",
            "git log --pretty",
            "git log --pretty=fuller",
            "git show --format=raw HEAD",
            "git log --date=relative",
            "git for-each-ref --sort=-committerdate refs/heads",
            "git branch --sort=refname",
            "git tag --sort=-v:refname",
        ] {
            low(line);
        }
    }

    #[test]
    fn git_s_own_options_are_read_exactly() {
        // FR-004, D25.
        for line in [
            "git --exec-path=/tmp/x status",
            "git --frobnicate status",
            "git --git-dir=.git status",
            "git -p log",
            "git --help",
            "git help log",
            "git push --help",
            "git push -h",
        ] {
            asks(line);
        }
        for line in [
            "git --no-pager log",
            "git -P log",
            "git -C repo status",
            "git --no-optional-locks status",
            "git --version",
            "git version",
            "git status -h",
            "git",
        ] {
            low(line);
        }
    }

    // ---------------------------------------------------------------- T008, US2

    const PUSH_DELETE: &str = "Deletes branches or tags on the remote.";

    #[test]
    fn a_push_refspec_with_no_source_deletes_and_asks_as_delete_does() {
        // Round 6 finding 4.
        for line in ["git push origin :main", "git push origin :refs/tags/v1"] {
            same_level_and_reasons(line, "git push origin --delete main");
            assert_eq!(rated(line).level, RiskLevel::Critical);
        }
    }

    #[test]
    fn the_lone_matching_refspec_asks_but_not_as_a_deletion() {
        asks_without("git push origin :", PUSH_DELETE);
    }

    #[test]
    fn a_push_source_that_is_the_null_object_id_deletes() {
        // Round 1 finding 2.
        let forty = format!("git push origin {}:refs/heads/topic", "0".repeat(40));
        let sixty_four = format!("git push origin {}:refs/heads/topic", "0".repeat(64));
        for line in [forty.as_str(), sixty_four.as_str()] {
            same_level_and_reasons(line, "git push origin :topic");
        }
        asks_with("git push origin 0\"$z\":topic", PLAIN_REASON);
        // An abbreviation, which git resolves only to an object that exists, and a
        // destination: neither is a deletion, and both ask (D33, D38).
        asks_without("git push origin 0000000:topic", PUSH_DELETE);
        asks_without("git push origin main:topic", PUSH_DELETE);
    }

    #[test]
    fn no_push_is_low() {
        // D38: a push changes refs on a remote Tervin cannot read, and round 5 showed that
        // no reading of the line settles which (`a_push_s_destination_is_not_settled_by_its_line`
        // in tests/git_state_in_real_repositories.rs reproduces both inputs).
        for line in [
            "git push",
            "git push origin",
            "git push origin HEAD",
            "git push -u origin HEAD",
            "git push -q origin HEAD",
            "git push --tags origin",
            "git push --dry-run origin HEAD",
            "git push -h",
            "git push origin HEAD:refs/archive/release",
            "git push origin HEAD:topic",
            "git push -u origin HEAD:feature",
            "git push origin main:refs/heads/topic",
            "git push origin refs/heads/main",
            "git push origin tag v1",
            "git push origin main",
            "git push -u origin feature/login",
            "git push origin archive/release",
            // Round 4 finding 7's line, round 6 finding 3.
            "GIT_AUTHOR_DATE=n; git push origin",
        ] {
            let r = asks_with(line, PUSH_REASON);
            assert_eq!(r.level, RiskLevel::High, "`{line}`: {:?}", r.reasons);
            assert!(!r.reasons.iter().any(|x| x == PUSH_DELETE), "`{line}`");
        }
        for line in [
            "git push origin :main",
            "git push --force origin main",
            "git push origin +HEAD",
        ] {
            assert_eq!(rated(line).level, RiskLevel::Critical, "`{line}`");
        }
    }

    #[test]
    fn deleting_a_local_branch_tag_or_symbolic_ref_asks() {
        // Round 6 finding 9; D5.
        for line in [
            "git branch -d merged",
            "git tag -d v1",
            "git symbolic-ref --delete refs/remotes/origin/HEAD",
        ] {
            asks(line);
        }
    }

    #[test]
    fn pruning_refs_on_fetch_or_remote_asks() {
        for line in [
            "git remote prune origin",
            "git fetch --prune --prune-tags origin",
            "git fetch -p",
        ] {
            asks(line);
        }
    }

    #[test]
    fn expiring_reflogs_and_every_gc_repack_or_prune_asks() {
        // Round 6 findings 6 and 10.
        for line in [
            "git reflog expire --all",
            "git reflog drop --all",
            "git gc",
            "git gc --prune",
            "git gc --no-prune",
            "git repack --cruft -d --cruft-expiration=now",
            "git prune --dry-run --no-dry-run",
            "git prune -n",
        ] {
            asks(line);
        }
    }

    #[test]
    fn checkout_with_one_plain_operand_asks_unless_the_repository_confirms_a_branch() {
        // `classify` reads no repository, so a single operand is never confirmed here.
        for line in ["git checkout README.md", "git checkout main"] {
            asks_with(line, LOOKUP_REASON);
        }
        // Round 6 finding 8; D4.
        for line in [
            "git checkout main --",
            "git checkout -b topic",
            "git checkout -b topic -t origin/topic",
        ] {
            low(line);
        }
        asks("git checkout --detach main");
    }

    #[test]
    fn the_previous_branch_shorthand_asks_because_git_can_restore_a_file_of_that_name() {
        // Round 1 finding 5.
        for line in [
            "git checkout -",
            "git checkout '@{-1}'",
            "git checkout '@{-2}'",
        ] {
            asks_with(line, PREVIOUS_BRANCH_REASON);
        }
    }

    #[test]
    fn removing_from_the_work_tree_and_continuing_a_rebase_ask() {
        // Round 1 findings 7 and 8.
        for line in ["git rm conflict.txt", "git rm -r src"] {
            let r = asks(line);
            assert!(r.matched_rule.is_some(), "`{line}`");
            assert!(r
                .reasons
                .iter()
                .any(|x| x
                    == "Deletes the named files from the work tree as well as from the index."));
        }
        asks_with("git rebase --continue", REBASE_CONTINUE_REASON);
        asks("git fetch --no-show-forced-updates origin main");
        asks("git pull --no-show-forced-updates");
        for line in [
            "git rm --cached x",
            "git rm -r --cached dir",
            "git merge --continue",
        ] {
            low(line);
        }
        // Revision 3 read these Low; D25 takes them off the tables.
        for line in [
            "git rm -n x",
            "git rebase --quit",
            "git fetch --auto-maintenance origin",
            "git fetch --no-auto-maintenance",
        ] {
            asks(line);
        }
    }

    #[test]
    fn continuing_a_cherry_pick_or_revert_asks_because_its_saved_options_were_not_read() {
        // Round 2 finding 3.
        for line in ["git cherry-pick --continue", "git revert --continue"] {
            asks_with(line, SEQUENCER_REASON);
        }
        low("git cherry-pick -x abc1234");
        low("git revert --no-edit abc1234");
        // Round 3 P3 9.
        asks("git cherry-pick -s abc1234");
        asks("git cherry-pick --strategy=ort abc1234");
    }

    #[test]
    fn every_form_of_stash_that_saves_asks() {
        // Round 3 finding 4; D27.
        for line in [
            "git stash",
            "git stash push",
            "git stash push -- src",
            "git stash push --staged",
            "git stash push --staged -k",
            "git stash push -p -k",
            "git stash push -m wip",
            "git stash -u",
            "git stash save wip",
        ] {
            asks_with(line, STASH_SAVE_REASON);
        }
    }

    #[test]
    fn popping_a_stash_is_low_and_dropping_or_clearing_one_asks() {
        // Round 2 finding 5; D21.
        for line in [
            "git stash pop",
            "git stash pop --index",
            "git stash apply 1",
            "git stash apply 'stash@{1}'",
        ] {
            low(line);
        }
        for line in [
            "git stash drop",
            "git stash drop 0",
            "git stash drop -q",
            "git stash clear",
        ] {
            assert_eq!(asks(line).level, RiskLevel::High, "`{line}`");
        }
    }

    #[test]
    fn writing_the_index_alone_is_low() {
        // D22, round 2 finding 6: with A in `HEAD`, B staged and C in the work tree,
        // `git restore --staged -- f` leaves B in no ref. D22 does not protect a version
        // that exists only in the index, so these keep the work tree and are Low.
        for line in [
            "git restore --staged -- f",
            "git restore -S f",
            "git reset -- f",
            "git reset f",
            "git add f",
            "git rm --cached f",
        ] {
            low(line);
        }
    }

    #[test]
    fn ending_an_operation_in_progress_is_low_under_d23() {
        // Round 3 finding 5, D23: a commit only `CHERRY_PICK_HEAD` held (`commit`), only
        // `MERGE_HEAD` or a saved autostash held (`reset`, `merge --continue`), or only
        // `FETCH_HEAD` held (`fetch`) is not protected by outcome 3. Round 4 finding 5's
        // pathless `git reset`, with a commit only `AUTO_MERGE` held, is Low by D32.
        for line in [
            "git commit -m resolved",
            "git reset",
            "git merge --continue",
            "git fetch origin main",
        ] {
            low(line);
        }
        // D25.
        asks("git merge --quit");
        asks("git cherry-pick --quit");
    }

    #[test]
    fn a_fetch_refspec_with_a_destination_asks() {
        // Round 2 finding 4, round 3 finding 3; FR-014.
        for line in [
            "git fetch origin refs/tags/payload:refs/archive/only",
            "git fetch origin pull/1/head:pr-1",
            "git fetch origin main:refs/remotes/origin/main",
            "git fetch origin v1:refs/tags/v1",
            "git pull origin main:topic",
        ] {
            asks_with(line, FETCH_DESTINATION_REASON);
        }
        asks("git fetch --prefetch origin refs/heads/main:refs/remotes/origin/only");
        // Git's spelling of `refs/tags/v1:refs/tags/v1` (round 4 P3 8).
        asks_with("git fetch origin tag v1", FETCH_DESTINATION_REASON);
        for line in [
            "git fetch",
            "git fetch origin",
            "git fetch origin main",
            "git fetch --all",
            "git fetch --tags",
        ] {
            low(line);
        }
    }

    const CONFIG_WRITE: &str = "Writes a git configuration file, which can make later git commands run programs, force or delete where no flag says so.";

    #[test]
    fn every_git_config_write_asks() {
        // Round 3 finding 6; D26.
        for line in [
            "git config user.email a@b.c",
            "git config --global user.name x",
            "git config set user.name x",
            "git config --file=settings.ini user.name replacement",
            "git config --unset user.name",
            "git config core.hooksPath /dev/null",
        ] {
            let r = asks_with(line, CONFIG_WRITE);
            assert!(r.matched_rule.is_some());
        }
        for line in [
            "git config user.email",
            "git config get user.email",
            "git config --get remote.origin.url",
            "git config --list",
            "git config --global --list",
        ] {
            low(line);
        }
    }

    const MIRROR_PUSH: &str =
        "Sets up a remote so that a later plain push makes its refs match the local ones, deleting the rest.";
    const MIRROR_FETCH: &str =
        "Sets up a remote so that a later plain fetch replaces local refs with the remote's.";
    const REF_PRUNE: &str =
        "Deletes local copies of branches or tags that the remote no longer has.";

    #[test]
    fn remote_and_worktree_forms_carry_the_reason_of_what_they_resolve_to() {
        // Round 1 finding 11.
        let fetch = asks_with("git remote add --mirror=fetch u https://h/r", MIRROR_FETCH);
        assert!(!fetch.reasons.iter().any(|r| r == MIRROR_PUSH));
        let push = asks_with("git remote add --mirror=push u https://h/r", MIRROR_PUSH);
        assert!(!push.reasons.iter().any(|r| r == MIRROR_FETCH));
        asks_with("git clone --mirror https://h/r", MIRROR_PUSH);
        let both = asks_with("git remote add --mirror u https://h/r", MIRROR_PUSH);
        assert!(both.reasons.iter().any(|r| r == MIRROR_FETCH));
        asks_with(
            "git remote remove origin",
            "Deletes this remote's settings and its remote-tracking branches.",
        );
        asks_with(
            "git worktree prune",
            "Deletes git's records of worktrees whose directories are missing, with any refs kept for them.",
        );
        for line in [
            "git remote add --mirror=fetch u https://h/r",
            "git remote remove origin",
            "git worktree prune",
            "git clone --mirror https://h/r",
        ] {
            asks_without(line, REF_PRUNE);
        }
        low("git remote add upstream https://h/r");
        asks("git remote add upstream ../r");
    }

    #[test]
    fn plumbing_that_overwrites_the_work_tree_and_abandoning_a_resolution_ask() {
        // Round 6 finding 8.
        for line in [
            "git checkout-index -af",
            "git read-tree --reset -u HEAD",
            "git rebase --abort",
            "git rebase --skip",
            "git merge --abort",
            "git cherry-pick --abort",
        ] {
            asks(line);
        }
    }

    #[test]
    fn amending_a_commit_or_skipping_hooks_asks() {
        // D9, D10.
        for line in [
            "git commit --amend --no-edit",
            "git commit --no-verify -m x",
            "git push --no-verify origin main",
        ] {
            asks(line);
        }
    }

    #[test]
    fn a_dry_run_is_decided_by_the_last_toggle_and_lowers_only_clean() {
        low("git clean -n");
        // Decided by the floor, which reads `clean` with `f`, `x` or `d` as a deletion
        // (round 1 P3); the reading itself is Low.
        let floor = asks("git clean -n -fdx");
        assert_eq!(floor.level, RiskLevel::High);
        asks("git clean --dry-run --no-dry-run -f");
        // Revision 3 read this Low; `-n` is off `rm`'s table.
        asks("git rm -nf x");
    }

    #[test]
    fn a_finding_under_a_dry_run_keeps_its_level_and_takes_the_dry_run_s_reason() {
        // Round 1 finding 11; round 2 P3 7 for commit's status formats.
        for (line, level) in [
            ("git push --dry-run origin :topic", RiskLevel::Critical),
            ("git push -n --force origin main", RiskLevel::Critical),
            ("git commit --amend --dry-run", RiskLevel::High),
            ("git mv -n -f a b", RiskLevel::High),
            ("git remote prune -n origin", RiskLevel::High),
            ("git fetch --dry-run --prune", RiskLevel::High),
            ("git commit --amend --short", RiskLevel::High),
            ("git commit --amend --porcelain", RiskLevel::High),
            ("git commit --amend --long", RiskLevel::High),
            ("git commit --amend -z", RiskLevel::High),
            ("git commit -n --short -m x", RiskLevel::High),
        ] {
            let r = asks_with(line, DRY_RUN_REASON);
            assert_eq!(r.level, level, "`{line}`: {:?}", r.reasons);
            for said in &r.reasons {
                assert!(
                    !said.starts_with("Deletes")
                        && !said.starts_with("Rewrites")
                        && !said.starts_with("Replaces")
                        && !said.starts_with("Force-pushes")
                        && !said.starts_with("Overwrites"),
                    "`{line}` says what a dry run does not do: {said}"
                );
            }
        }
        asks_with("git push --dry-run --no-dry-run origin :topic", PUSH_DELETE);
        asks_with(
            "git commit --amend --short --no-short",
            "Rewrites commit history.",
        );
    }

    #[test]
    fn a_remote_named_by_a_transport_helper_or_a_local_path_asks() {
        // D11.
        for line in [
            "git fetch 'ext::sh -c x'",
            "git clone file:///tmp/r",
            "git push ../other main",
            "git push https://h/r main",
        ] {
            asks(line);
        }
        for line in [
            "git clone https://host/r",
            "git clone git@host:org/r.git",
            "git fetch upstream",
        ] {
            low(line);
        }
    }

    #[test]
    fn a_line_that_sets_a_variable_git_runs_as_a_program_asks_with_no_git_on_it() {
        // D12.
        asks("export GIT_SSH_COMMAND='ssh -i k'");
        asks("GIT_EXTERNAL_DIFF=/tmp/x");
        low("export GIT_PAGER=cat");
        low("export EDITOR=vim");
    }

    /// The not-read reason for an option off a table, as the tests above expect it.
    const OPTION_REASON_FOR_TESTS: &str =
        "Tervin did not read an option of this git command as safe.";

    // ---------------------------------------------------------------- T006

    #[test]
    fn the_ordinary_git_lines_rate_as_the_fixture_says() {
        // spec.md's "Ordinary lines" and the shapes agents use, each with the level the
        // tables give it, the floor's included (`git clean -n -fdx`).
        let rows = include_str!("../tests/fixtures/054/ordinary-git.txt");
        let mut wrong = Vec::new();
        for row in rows.lines() {
            let (want, line) = row
                .split_once('\t')
                .expect("each row is a level, a tab, a line");
            let got = format!("{:?}", rated(line).level);
            if got != want {
                wrong.push(format!("{want} expected, {got} given: {line}"));
            }
        }
        assert!(rows.lines().count() >= 80);
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }

    // ---------------------------------------------------------------- T009, FR-026

    /// Read at test time from the files `scripts/git-option-tables.sh` captured, so this
    /// needs no git to run.
    fn fixture(name: &str) -> Option<String> {
        let path = format!(
            "{}/tests/fixtures/git-2.54.0/{name}.txt",
            env!("CARGO_MANIFEST_DIR")
        );
        std::fs::read_to_string(path).ok()
    }

    /// The `--no-` forms a completion line lists after its bare `--`, which the walk reads
    /// as negations rather than as entries of their own, unless a table names one.
    fn negations_in(name: &str) -> HashSet<String> {
        fixture(name)
            .unwrap_or_default()
            .lines()
            .skip_while(|l| *l != "## completion")
            .nth(1)
            .unwrap_or("")
            .split_whitespace()
            .skip_while(|t| *t != "--")
            .skip(1)
            .map(str::to_string)
            .collect()
    }

    /// Every spelling a fixture lists: the long options of the completion line before its
    /// bare `--` (after it come the `--no-` forms the walk reads as negations), the short
    /// ones the usage shows, and the tables read by hand (`rev-parse`, `config`).
    fn listed_in(name: &str) -> HashSet<String> {
        let mut out = HashSet::new();
        let Some(text) = fixture(name) else {
            return out;
        };
        let mut section = "";
        for line in text.lines() {
            if let Some(s) = line.strip_prefix("## ") {
                section = s;
                continue;
            }
            if line.starts_with("# ") {
                continue;
            }
            match section {
                "completion" => {
                    for token in line.split_whitespace().take_while(|t| *t != "--") {
                        if token.starts_with('-') {
                            out.insert(token.trim_end_matches('=').to_string());
                        }
                    }
                }
                "usage" => {
                    let t = line.trim_start();
                    let b = t.as_bytes();
                    if line.starts_with(' ')
                        && b.len() >= 2
                        && b[0] == b'-'
                        && b[1].is_ascii_alphanumeric()
                        && b.get(2)
                            .is_none_or(|n| matches!(n, b',' | b' ' | b'[' | b'<'))
                    {
                        out.insert(t[..2].to_string());
                    }
                }
                "options" => {
                    let spelling = line.split('\t').next().unwrap_or("");
                    if let Some(long) = spelling.strip_prefix("--") {
                        let name = long.split(['=', ' ', '<']).next().unwrap_or("");
                        out.insert(format!("--{name}"));
                    } else if spelling.starts_with('-') && spelling.len() >= 2 {
                        out.insert(spelling[..2].to_string());
                    }
                }
                _ => {}
            }
        }
        out
    }

    /// The revision and diff options `setup_revisions` reads by hand (research R4), for the
    /// subcommands built on it.
    fn revision_spellings() -> HashSet<String> {
        let text = fixture("revision-options").unwrap_or_default();
        text.lines()
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
            .filter_map(|l| l.split('\t').next())
            .filter(|s| *s != "--" && *s != "-<number>")
            .map(|s| {
                if let Some(long) = s.strip_prefix("--") {
                    format!("--{}", long.split(['=', ' ', '<']).next().unwrap_or(""))
                } else {
                    s.chars().take(2).collect()
                }
            })
            .collect()
    }

    /// The subcommands that hand their options to `setup_revisions`, `stash show` and
    /// `reflog` among them (`show_stash`, `cmd_log_reflog`).
    const REVISION_PARSED: [&str; 10] = [
        "log",
        "show",
        "diff",
        "rev-list",
        "diff-tree",
        "diff-index",
        "shortlog",
        "stash-show",
        "reflog",
        "reflog-show",
    ];

    fn spellings(opt: &Opt) -> impl Iterator<Item = String> {
        opt.long.into_iter().chain(opt.short).map(str::to_string)
    }

    #[test]
    fn the_tables_hold_exactly_the_options_git_2_54_0_lists() {
        // FR-026: every option git lists has an entry with a class, and no entry names an
        // option git does not list. A table shared by several subcommands (log, show and
        // diff read one) is held against what any of them lists.
        let mut problems = Vec::new();
        let listed = |sub: &Sub| {
            let mut found = listed_in(sub.name);
            if REVISION_PARSED.contains(&sub.name) {
                found.extend(revision_spellings());
            }
            found
        };
        for sub in SUBCOMMANDS.iter().chain(MODES) {
            assert!(fixture(sub.name).is_some(), "no fixture for `{}`", sub.name);
            let found = listed(sub);
            let mut held: HashSet<String> = sub.options.iter().flat_map(spellings).collect();
            held.extend(
                sub.others
                    .split_whitespace()
                    .map(|t| t.trim_end_matches('=').to_string()),
            );
            for missing in found.difference(&held) {
                problems.push(format!(
                    "`{}` lists {missing}, which has no entry",
                    sub.name
                ));
            }
            let sharing: HashSet<String> = SUBCOMMANDS
                .iter()
                .chain(MODES)
                .filter(|s| std::ptr::eq(s.options, sub.options))
                .flat_map(|s| {
                    let mut all = listed(s);
                    all.extend(negations_in(s.name));
                    all
                })
                .collect();
            for extra in held.difference(&sharing) {
                problems.push(format!(
                    "`{}` has an entry for {extra}, which git does not list",
                    sub.name
                ));
            }
        }
        assert!(problems.is_empty(), "{}", problems.join("\n"));
    }

    #[test]
    fn every_named_value_is_one_git_defines() {
        // D30: a name Low by name must be a name git itself defines, so a misspelt entry, or
        // one a later git drops, fails here.
        let text = fixture("named-values").unwrap_or_default();
        let defined: HashSet<(&str, &str)> = text
            .lines()
            .filter(|l| !l.starts_with('#'))
            .filter_map(|l| {
                let mut fields = l.split('\t');
                Some((fields.next()?, fields.next()?))
            })
            .collect();
        for name in PRETTY_NAMES {
            assert!(defined.contains(&("pretty", name)), "pretty {name}");
        }
        for name in DATE_NAMES {
            assert!(defined.contains(&("date", name)), "date {name}");
        }
        for key in SORT_KEYS {
            let key = key.strip_prefix('-').unwrap_or(key);
            assert!(
                defined.contains(&("atom", key)) || defined.contains(&("sort", key)),
                "sort key {key}"
            );
        }
    }

    // ---------------------------------------------------------------- T023, D4

    use crate::classify::{classify_with, split_line};

    #[test]
    fn a_checkout_the_repository_confirmed_as_a_local_branch_is_low() {
        let line = "git checkout main";
        let with = |lookup: Lookup| classify_with(line, CWD, &lookup);
        assert_eq!(with(Lookup::Branch("main".into())).level, RiskLevel::Low);
        for lookup in [
            Lookup::Branch("other".into()),
            Lookup::NotConfirmed,
            Lookup::NotAsked,
        ] {
            let rated = with(lookup.clone());
            assert!(rated.level >= RiskLevel::High, "{lookup:?}");
            assert!(
                rated.reasons.iter().any(|r| r == LOOKUP_REASON),
                "{lookup:?}"
            );
        }
        // One sentence, and it names no flag.
        assert!(!LOOKUP_REASON.contains(" -"));
        assert_eq!(LOOKUP_REASON.matches(". ").count(), 0);
    }

    #[test]
    fn the_repository_is_asked_nothing_where_the_line_decides_where_git_runs() {
        for line in [
            "git -C ../other checkout main",
            "cd ../other && git checkout main",
            "GIT_DIR=../o/.git git checkout main",
            "GIT_INDEX_FILE=x git checkout main",
            "GIT_PAGER=cat git checkout main",
            "nice git checkout main",
            "true; git checkout main",
            "git checkout -f main",
            "git checkout \"$b\"",
            "git checkout 'ma*'",
            "git checkout -",
            "git checkout @{-1}",
        ] {
            assert_eq!(checkout_question(&split_line(line)), None, "`{line}`");
            asks(line);
            // And a confirmation handed in anyway is not used where git moves away.
            let handed = classify_with(line, CWD, &Lookup::Branch("main".into()));
            assert!(
                handed.level >= RiskLevel::High,
                "`{line}` with a branch handed in"
            );
        }
    }

    #[test]
    fn a_checkout_needing_no_lookup_asks_the_repository_nothing() {
        for line in ["git checkout main --", "git checkout -b x", "git status"] {
            assert_eq!(checkout_question(&split_line(line)), None, "`{line}`");
            low(line);
        }
        assert_eq!(
            checkout_question(&split_line("git checkout -q main")),
            Some("main")
        );
    }

    // ---------------------------------------------------------------- T029, T011

    #[test]
    fn every_state_builtin_is_a_builtin_of_zsh_or_bash() {
        for builtin in STATE_BUILTINS
            .iter()
            .map(|b| b.name)
            .chain(SUBSCRIPT_BUILTINS)
            .chain(CANNOT_ASSIGN)
        {
            assert!(
                shell_words().contains(builtin),
                "`{builtin}` is not a builtin of zsh 5.9 or bash 3.2.57"
            );
        }
    }

    #[test]
    fn an_attached_value_names_a_state_parameter_without_the_bracket_rule() {
        // The bracket rule also makes `-rvoptions[x]` ask; this holds the name rule on its own.
        // Since code review round 2 a name bounded anywhere in the word counts, so `--options`
        // and `commands?prompt` do; one continued by a letter, a digit or `_` still does not.
        for word in [
            "-vdirstack",
            "-vBASH_ENV",
            "-rvoptions[x]",
            "-AENV+=x",
            "--options",
            "commands?prompt",
            "x=history",
        ] {
            assert!(names_a_state_parameter(word), "{word}");
        }
        for word in [
            "-voptions_saved",
            "-vENVIRONMENT",
            "-_ENV",
            "+voptions",
            "NODE_ENV=test",
            "historywords2",
        ] {
            assert!(!names_a_state_parameter(word), "{word}");
        }
    }

    #[test]
    fn plain_line_refuses_the_first_character_off_its_list() {
        for (line, refused) in [
            ("git add *.ts", Some(8)),
            ("git add a b", None),
            // The quote that opens the adjacent piece is the refused character.
            ("git log 'it''s'", Some(12)),
            ("git log \"a$b\"", Some(10)),
            ("git log \"a!\"", Some(10)),
            ("git log ~/x", Some(8)),
            ("git log x#", Some(9)),
            ("git log x^", Some(9)),
            ("git log (x)", Some(8)),
            ("git log {a,b}", Some(8)),
            ("git log ca\u{301}", Some(10)),
            ("git log 'unclosed", Some(17)),
            ("git log -- a/b.c:d@e%f+g,h", None),
            ("git log 2>/dev/null >>out <in", None),
            ("git status 2>&1 | head; true && pwd || false &", None),
            // D29's three places for an `=`, and three it refuses.
            ("git commit --author=x", None),
            ("GIT_PAGER=cat git log", None),
            ("export GIT_PAGER=cat", None),
            ("git -c core.abbrev=12 log", None),
            ("git -ccore.abbrev=12 log", None),
            ("git add a=b", Some(9)),
            ("env GIT_PAGER=cat git log", Some(13)),
            ("git log --grep=a=b", Some(16)),
        ] {
            assert_eq!(plain_line(line, false).err(), refused, "`{line}`");
        }
    }

    #[test]
    fn the_message_mark_is_plain_only_where_message_bodies_put_it() {
        let line = format!("git commit -m {MESSAGE_MARK}");
        assert_eq!(plain_line(&line, true), Ok(()));
        // The same text on a line `message_bodies` did not rewrite was spelled by hand.
        assert!(plain_line(&line, false).is_err());
        // And it is plain only as `-m`'s or `--message`'s value.
        assert!(plain_line(&format!("git commit -F {MESSAGE_MARK}"), true).is_err());
        assert!(plain_line(&format!("git commit --message={MESSAGE_MARK}"), true).is_ok());
    }
}
