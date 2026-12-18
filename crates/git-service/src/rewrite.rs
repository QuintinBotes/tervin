//! Stashes and an interactive rebase (spec 013 US4), the two things Review does that can
//! lose work.
//!
//! **Refuse rather than guess.** A stash is named by its commit and never by its position,
//! which moves when another is pushed, and is listed and read with no replacement ref in
//! force. A rebase runs only the command line that was shown, and that line holds
//! everything it depends on: the target, the tip, the branch and every step. It is worked
//! out again before it runs, and git checks the tip and the branch once more after it has
//! taken its own lock. Anything dropped or rewritten stays reachable by the id the answer
//! carries.

use std::collections::HashSet;
use std::os::unix::ffi::OsStrExt as _;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::{check_write, GitError, GitService, Result, StageState, AS_STORED, DIFF};

/// One entry of `git stash list`, newest first. The whole repository's, whichever
/// checkout it was made in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Stash {
    pub sha: String,
    /// RFC3339.
    pub date: String,
    pub subject: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RebaseVerb {
    Pick,
    /// Into the commit kept before it.
    Squash,
    /// Kept, under another message.
    Reword,
    Drop,
}

/// What a person chose for one commit.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct RebaseStep {
    pub sha: String,
    pub verb: RebaseVerb,
    /// The new message, for [`RebaseVerb::Reword`].
    #[serde(default)]
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RebaseRow {
    pub sha: String,
    pub subject: String,
    pub message: String,
}

/// The commits a rebase would replay, oldest first, and the one command that does it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RebasePlan {
    /// The branch checked out, as `refs/heads/…`, which the rebase rewrites.
    pub branch: String,
    /// Its tip, which brings everything back afterwards.
    pub head_sha: String,
    pub target_sha: String,
    pub rows: Vec<RebaseRow>,
    /// What running these steps runs; absent where [`Self::problem`] says why they cannot.
    pub command_line: Option<String>,
    pub problem: Option<String>,
}

/// What a rebase left.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Rebased {
    /// The branch's tip before it ran.
    pub before: String,
    /// git's words where it stopped partway, at a conflict or a message it could not change;
    /// the rebase is then in progress.
    pub stopped: Option<String>,
}

/// More than this is drawn as a list nobody reads.
const MOST_COMMITS: usize = 200;

/// The flags that make a rebase do what its steps say whatever the person's configuration
/// adds: no stash made and reapplied, no other branch moved, no step reordered.
const REBASE: [&str; 7] = [
    "rebase",
    "-i",
    "--no-autostash",
    "--no-update-refs",
    "--no-autosquash",
    "--no-rebase-merges",
    "--empty=drop",
];

fn refused(why: impl Into<String>) -> GitError {
    GitError::Refused(why.into())
}

/// `text` as one word of a shell command.
fn word(text: &str) -> String {
    if !text.is_empty()
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "/._-".contains(c))
    {
        return text.to_string();
    }
    format!("'{}'", text.replace('\'', r"'\''"))
}

/// The sequence editor: it writes the steps, after checking that git's own record of the
/// rebase it has just begun names the tip and the branch they were shown for. Where it
/// does not, the editor fails and git gives the rebase up with nothing replayed.
fn sequence_editor(head: &str, branch: &str, todo: &[String]) -> String {
    let lines: Vec<String> = todo.iter().map(|line| format!("\"{line}\"")).collect();
    let held =
        |file: &str| format!("\"$(cat \"$(git rev-parse --git-path rebase-merge/{file})\")\"");
    format!(
        "f() {{ test {} = {head} && test {} = {} && printf \"%s\\n\" {} > \"$1\"; }}; f",
        held("orig-head"),
        held("head-name"),
        word(branch),
        lines.join(" "),
    )
}

/// A commit's whole message, in the one spelling the plan and the rebase both read it in.
const MESSAGE: [&str; 5] = ["-c", "log.showSignature=false", "show", "-s", "--format=%B"];

impl GitService {
    pub fn stash_list(&self, root: &Path) -> Result<Vec<Stash>> {
        // The position is not read: `log.date` can have git print a date in its place.
        let raw = self.run_exact(root, &["stash", "list", "-z", "--format=%H%x00%cI%x00%gs"])?;
        let text = String::from_utf8_lossy(&raw);
        let fields: Vec<&str> = text.split('\0').collect();
        Ok(fields
            .as_chunks::<3>()
            .0
            .iter()
            .map(|[sha, date, subject]| Stash {
                sha: sha.to_string(),
                date: date.to_string(),
                subject: subject.to_string(),
            })
            .collect())
    }

    /// Where `sha` is in the list now, or a refusal for anything that is not in it.
    fn stash_at(&self, root: &Path, sha: &str) -> Result<usize> {
        self.stash_list(root)?
            .iter()
            .position(|s| s.sha == sha)
            .ok_or_else(|| {
                refused(format!(
                    "{sha} is not a stash here any more. Read the stashes again."
                ))
            })
    }

    /// The patch a stash holds, its untracked files included.
    ///
    /// Read from the stash's commits: `git stash show` given a prefix prints freed memory
    /// in the paths (git 2.54).
    pub fn stash_show(&self, root: &Path, sha: &str) -> Result<Vec<crate::FileDiff>> {
        self.stash_at(root, sha)?;
        let (base, staged) = (format!("{sha}^1"), format!("{sha}^2"));
        let between = |from: &str, to: &str| {
            let mut args = DIFF.to_vec();
            args.extend(["--find-renames", "--end-of-options", from, to, "--"]);
            crate::parse_unified_diff(&self.run_exact(root, &args)?)
        };
        let mut files = between(&base, sha)?;
        let untracked = format!("{sha}^3");
        if self
            .run_exact(root, &["rev-parse", "--verify", "-q", &untracked])
            .is_ok()
        {
            let empty = self.run_input(root, &["hash-object", "-t", "tree", "--stdin"], b"")?;
            files.extend(between(String::from_utf8_lossy(&empty).trim(), &untracked)?);
        }
        // Apply stages what was staged, so what that holds beyond the files is shown too.
        let unlike: HashSet<String> = between(&staged, sha)?.into_iter().map(|f| f.path).collect();
        files.extend(
            between(&base, &staged)?
                .into_iter()
                .filter(|file| unlike.contains(&file.path))
                .map(|mut file| {
                    file.path.push_str(" (as staged)");
                    file
                }),
        );
        Ok(files)
    }

    /// `git stash apply --index`, so what was staged is staged again. The stash stays.
    pub fn stash_apply(&self, root: &Path, sha: &str) -> Result<()> {
        self.refuse_partial_clone(root)?;
        self.stash_at(root, sha)?;
        let args = ["stash", "apply", "--index", sha];
        check_write(&args, self.run_write_env(root, &args, &AS_STORED)?)
    }

    /// Apply, and drop only once git has applied all of it.
    pub fn stash_pop(&self, root: &Path, sha: &str) -> Result<()> {
        self.stash_apply(root, sha)?;
        self.stash_drop(root, sha)
    }

    /// Take a stash off the list. Its commit stays until git prunes it, and
    /// `git stash store <sha>` puts it back.
    pub fn stash_drop(&self, root: &Path, sha: &str) -> Result<()> {
        let at = self.stash_at(root, sha)?;
        self.stash_drop_at(root, at, sha)
    }

    /// git drops a stash by position alone, so one pushed or dropped in another pane since
    /// the list was read would have it drop a different one. What it says it dropped is
    /// what stood there before it took its lock, so the list is read again instead, and
    /// whatever is gone that was not asked for is put back.
    fn stash_drop_at(&self, root: &Path, at: usize, sha: &str) -> Result<()> {
        let since = std::time::SystemTime::now();
        let before = self.stash_list(root)?;
        let args = ["stash", "drop", &format!("stash@{{{at}}}")];
        let output = self.run_write(root, &args)?;
        let after: HashSet<String> = self.stash_list(root)?.into_iter().map(|s| s.sha).collect();
        let mut lost: Vec<(String, String)> = before
            .into_iter()
            .filter(|s| s.sha != sha && !after.contains(&s.sha))
            .map(|s| (s.sha, s.subject))
            .collect();
        let dropped = !after.contains(sha);
        if output.status.success() && !dropped && lost.is_empty() {
            // One pushed after the list was read, so only its commit is left to find.
            lost = self.unlisted_stashes(root, since)?;
        }
        for (lost, subject) in &lost {
            let store = ["stash", "store", "-m", subject, lost];
            check_write(&store, self.run_write(root, &store)?)?;
        }
        check_write(&args, output)?;
        if dropped {
            return Ok(());
        }
        Err(refused(
            "The stashes changed while this one was being dropped, so it was not. Read them again.",
        ))
    }

    /// The stashes made from `since` on that nothing refers to any more.
    fn unlisted_stashes(
        &self,
        root: &Path,
        since: std::time::SystemTime,
    ) -> Result<Vec<(String, String)>> {
        let since = since
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_secs());
        let fsck = [
            "fsck",
            "--unreachable",
            "--connectivity-only",
            "--no-progress",
        ];
        let found = self.run_exact(root, &fsck)?;
        let commits: String = String::from_utf8_lossy(&found)
            .lines()
            .filter_map(|line| line.strip_prefix("unreachable commit "))
            .map(|sha| format!("{sha}\n"))
            .collect();
        if commits.is_empty() {
            return Ok(Vec::new());
        }
        let format = "--format=%H%x00%P%x00%ct%x00%s";
        let args = ["log", "-z", "--no-walk=unsorted", format, "--stdin"];
        let raw = self.run_input(root, &args, commits.as_bytes())?;
        let text = String::from_utf8_lossy(&raw);
        let fields: Vec<&str> = text.split('\0').collect();
        Ok(fields
            .as_chunks::<4>()
            .0
            .iter()
            // A stash is a commit of two parents or three, its second the index's.
            .filter(|[_, parents, made, _]| {
                parents.contains(' ') && made.parse().is_ok_and(|made: u64| made >= since)
            })
            .map(|[sha, _, _, subject]| (sha.to_string(), subject.to_string()))
            .collect())
    }

    /// Every path the commits listed in `shas` change, separated by NUL.
    pub(crate) fn touched_by(&self, root: &Path, shas: &[u8]) -> Result<Vec<u8>> {
        let args = [
            "diff-tree",
            "--stdin",
            "-r",
            "-z",
            "--name-only",
            "--no-commit-id",
            "--no-renames",
        ];
        self.run_input(root, &args, shas)
    }

    /// Refused where one of `paths` (NUL between them) is on disk and in no index: git
    /// takes a file it was told to ignore for one it may overwrite, and the one on disk is
    /// the only copy.
    pub(crate) fn refuse_overwriting(&self, root: &Path, paths: &[u8]) -> Result<()> {
        let tracked = self.run_exact(root, &["ls-files", "-z"])?;
        let tracked: HashSet<&[u8]> = tracked.split(|b| *b == 0).collect();
        for path in paths.split(|b| *b == 0) {
            if path.is_empty() || tracked.contains(path) {
                continue;
            }
            let ends = path
                .iter()
                .enumerate()
                .filter(|(_, b)| **b == b'/')
                .map(|(at, _)| at)
                .chain([path.len()]);
            for end in ends {
                let part = &path[..end];
                let on_disk = root.join(std::ffi::OsStr::from_bytes(part));
                match on_disk.symlink_metadata() {
                    Err(_) => break,
                    // Git's own to replace.
                    Ok(_) if tracked.contains(part) => break,
                    Ok(found) if end < path.len() && found.is_dir() => {}
                    Ok(_) => {
                        return Err(refused(format!(
                            "{} is on disk and not in git here, and this would write over it. Move it aside first.",
                            String::from_utf8_lossy(part)
                        )))
                    }
                }
            }
        }
        Ok(())
    }

    /// What rebasing `root`'s branch onto `target` (a full id) would replay, and the
    /// command `steps` make of it. With no steps, every commit is picked.
    pub fn rebase_plan(
        &self,
        root: &Path,
        target: &str,
        steps: Option<&[RebaseStep]>,
    ) -> Result<RebasePlan> {
        self.refuse_partial_clone(root)?;
        let status = self.status(root)?;
        if let Some(operation) = &status.operation_in_progress {
            return Err(refused(format!(
                "{operation} here. Finish it under Conflicts first."
            )));
        }
        let branch = self
            .run(root, &["symbolic-ref", "-q", "HEAD"])
            .map(|b| b.trim_end_matches('\n').to_string())
            .map_err(|_| refused("This checkout is on no branch, so there is none to rebase."))?;
        if status
            .files
            .iter()
            .any(|f| !matches!(f.stage, StageState::Untracked | StageState::Ignored))
        {
            return Err(refused(
                "This checkout has changes that are in no commit. Commit or stash them before a rebase.",
            ));
        }
        // With either, the commits drawn and the commits replayed could be different ones.
        let replaced = self.run(root, &["for-each-ref", "--count=1", "refs/replace"])?;
        let grafts = self.run(root, &["rev-parse", "--git-path", "info/grafts"])?;
        if !replaced.trim().is_empty() || root.join(grafts.trim_end_matches('\n')).exists() {
            return Err(refused(
                "This repository replaces or grafts commits, so Tervin does not rebase it.",
            ));
        }
        let head_sha = self.resolve_commit(root, "HEAD")?;
        let range = format!("{target}..{head_sha}");
        let raw = self.run_exact(
            root,
            &[
                "log",
                "-z",
                "--reverse",
                "--topo-order",
                "--format=%H%x00%P%x00%s%x00%B",
                "--end-of-options",
                &range,
                "--",
            ],
        )?;
        let text = String::from_utf8_lossy(&raw);
        let fields: Vec<&str> = text.split('\0').collect();
        let mut rows = Vec::new();
        for [sha, parents, subject, message] in fields.as_chunks::<4>().0 {
            if parents.contains(' ') {
                return Err(refused(format!(
                    "“{subject}” is a merge, which Tervin does not replay. Rebase this branch with git in a pane."
                )));
            }
            rows.push(RebaseRow {
                sha: sha.to_string(),
                subject: subject.to_string(),
                message: message.trim_end().to_string(),
            });
        }
        if rows.is_empty() {
            return Err(refused(
                "This branch has no commit its target does not have, so there is nothing to rebase.",
            ));
        }
        if rows.len() > MOST_COMMITS {
            return Err(refused(format!(
                "This branch is {} commits past its target; Tervin rebases up to {MOST_COMMITS}.",
                rows.len()
            )));
        }
        let shas: String = rows.iter().map(|row| format!("{}\n", row.sha)).collect();
        let mut written = self.touched_by(root, shas.as_bytes())?;
        written.extend(self.run_exact(
            root,
            &[
                "diff-tree",
                "-r",
                "-z",
                "--name-only",
                "--no-renames",
                "--end-of-options",
                &head_sha,
                target,
            ],
        )?);
        self.refuse_overwriting(root, &written)?;
        let picks: Vec<RebaseStep>;
        let steps = match steps {
            Some(steps) => steps,
            None => {
                picks = rows
                    .iter()
                    .map(|row| RebaseStep {
                        sha: row.sha.clone(),
                        verb: RebaseVerb::Pick,
                        message: String::new(),
                    })
                    .collect();
                &picks
            }
        };
        if !steps.iter().map(|s| &s.sha).eq(rows.iter().map(|r| &r.sha)) {
            return Err(refused(
                "The commits on this branch changed since they were shown. Read the plan again.",
            ));
        }
        let mut plan = RebasePlan {
            branch,
            head_sha,
            target_sha: target.to_string(),
            rows,
            command_line: None,
            problem: None,
        };
        match self.todo(root, steps)? {
            Err(problem) => plan.problem = Some(problem),
            Ok(todo) => {
                let editor = sequence_editor(&plan.head_sha, &plan.branch, &todo);
                plan.command_line = Some(format!(
                    "GIT_SEQUENCE_EDITOR={} GIT_EDITOR=true git {} {target}",
                    word(&editor),
                    REBASE.join(" ")
                ));
            }
        }
        Ok(plan)
    }

    /// The steps as git's own todo, or why they are not one.
    fn todo(
        &self,
        root: &Path,
        steps: &[RebaseStep],
    ) -> Result<std::result::Result<Vec<String>, String>> {
        let mut todo = Vec::new();
        let mut kept = false;
        for step in steps {
            let sha = &step.sha;
            match step.verb {
                RebaseVerb::Pick => todo.push(format!("pick {sha}")),
                RebaseVerb::Drop => todo.push(format!("drop {sha}")),
                RebaseVerb::Squash if !kept => {
                    return Ok(Err(
                        "The first commit kept has none before it to be squashed into.".into(),
                    ))
                }
                RebaseVerb::Squash => todo.push(format!("squash {sha}")),
                RebaseVerb::Reword if step.message.trim().is_empty() => {
                    return Ok(Err("A reworded commit needs a message.".into()))
                }
                // Not git's `reword`, whose editor would have to outlive a conflict. The
                // messages are objects, so the step needs no file; and it checks that HEAD
                // is the pick, one commit past the label before it and with its message,
                // because git drops a pick the target already has and an amend would then
                // rewrite whatever came before it.
                RebaseVerb::Reword => {
                    let mut show = MESSAGE.to_vec();
                    show.push(sha);
                    let was = self.blob_id(root, &self.run_exact(root, &show)?, None)?;
                    let now = self.blob_id(root, step.message.as_bytes(), None)?;
                    todo.push(format!("label tervin-{sha}"));
                    todo.push(format!("pick {sha}"));
                    todo.push(format!(
                        "exec git rev-parse HEAD^ refs/rewritten/tervin-{sha} | uniq -d | grep -q . && git {} HEAD | git hash-object --stdin | grep -qx {was} && git cat-file blob {now} | git commit --amend --cleanup=whitespace -qF -",
                        MESSAGE.join(" ")
                    ));
                }
            }
            kept |= step.verb != RebaseVerb::Drop;
        }
        Ok(if kept {
            Ok(todo)
        } else {
            Err("Dropping every commit would leave nothing to rebase.".into())
        })
    }

    /// Run `steps`, where they still come to exactly the command line that was shown.
    pub fn rebase_run(
        &self,
        root: &Path,
        target: &str,
        steps: &[RebaseStep],
        shown: &str,
    ) -> Result<Rebased> {
        let plan = self.rebase_plan(root, target, Some(steps))?;
        if plan.command_line.as_deref() != Some(shown) {
            return Err(refused(plan.problem.unwrap_or_else(|| {
                "The branch or its target changed since this was shown. Read the plan again.".into()
            })));
        }
        let todo = self.todo(root, steps)?.map_err(refused)?;
        let reworded: HashSet<&str> = steps
            .iter()
            .filter(|s| s.verb == RebaseVerb::Reword)
            .map(|s| s.message.as_str())
            .collect();
        for message in reworded {
            let args = ["hash-object", "-w", "--no-filters", "--stdin"];
            self.run_input(root, &args, message.as_bytes())?;
        }
        let editor = sequence_editor(&plan.head_sha, &plan.branch, &todo);
        let args = [&REBASE[..], &[target]].concat();
        let output = self.run_write_env(
            root,
            &args,
            &[
                AS_STORED[0],
                AS_STORED[1],
                ("GIT_SEQUENCE_EDITOR", &editor),
                ("GIT_EDITOR", "true"),
            ],
        )?;
        let before = plan.head_sha;
        match check_write(&args, output) {
            Ok(()) => Ok(Rebased {
                before,
                stopped: None,
            }),
            Err(e) if self.operation(root).is_some_and(|(op, _)| op == "rebase") => Ok(Rebased {
                before,
                stopped: Some(match e {
                    GitError::CommandFailed { stderr, stdout, .. } => {
                        format!("{stdout}{stderr}").trim().to_string()
                    }
                    other => other.to_string(),
                }),
            }),
            Err(e) => Err(e),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{agent_worktree, git_in, have_git, svc, TempRepo};
    use std::path::PathBuf;
    use std::process::Command;

    fn out(dir: &Path, args: &[&str]) -> String {
        let out = Command::new("git")
            .current_dir(dir)
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}: {out:?}");
        String::from_utf8(out.stdout)
            .unwrap()
            .trim_end()
            .to_string()
    }

    fn read(dir: &Path, name: &str) -> String {
        std::fs::read_to_string(dir.join(name)).unwrap()
    }

    /// `a.txt` changed and stashed, with nothing else in the way.
    fn stashed(content: &str) -> TempRepo {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        push(&repo, content);
        repo
    }

    fn push(repo: &TempRepo, content: &str) {
        repo.write("a.txt", content);
        repo.git(&["stash", "push", "-q", "-m", content.trim()]);
    }

    fn shas(repo: &TempRepo) -> Vec<String> {
        let list = svc().stash_list(repo.path()).unwrap();
        list.into_iter().map(|s| s.sha).collect()
    }

    #[test]
    fn stash_list_show_apply_pop_and_drop_each_do_one_thing() {
        if !have_git() {
            return;
        }
        let repo = stashed("one\n");
        repo.git(&["config", "log.date", "relative"]);
        repo.write("new.txt", "untracked\n");
        repo.write("a.txt", "two\n");
        repo.git(&["stash", "push", "-q", "-u", "-m", "two"]);
        let list = svc().stash_list(repo.path()).unwrap();
        assert_eq!(list.len(), 2);
        assert!(list[0].subject.ends_with("two") && list[1].subject.ends_with("one"));
        let shown = svc().stash_show(repo.path(), &list[0].sha).unwrap();
        let paths: Vec<&str> = shown.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, ["a.txt", "new.txt"]);
        assert_eq!(read(repo.path(), "a.txt"), "base\n", "neither read wrote");

        svc().stash_apply(repo.path(), &list[0].sha).unwrap();
        assert_eq!(read(repo.path(), "a.txt"), "two\n");
        assert_eq!(shas(&repo).len(), 2, "apply keeps the stash");
        repo.git(&["reset", "-q", "--hard"]);
        repo.git(&["clean", "-qf"]);

        svc().stash_pop(repo.path(), &list[1].sha).unwrap();
        assert_eq!(read(repo.path(), "a.txt"), "one\n");
        assert_eq!(shas(&repo), [list[0].sha.clone()]);

        svc().stash_drop(repo.path(), &list[0].sha).unwrap();
        assert!(shas(&repo).is_empty());
        // And what the answer says brings it back does.
        repo.git(&["stash", "store", &list[0].sha]);
        assert_eq!(shas(&repo), [list[0].sha.clone()]);
        for gone in [&list[1].sha, &"0".repeat(40), &"--help".to_string()] {
            assert!(svc().stash_apply(repo.path(), gone).is_err());
            assert!(svc().stash_pop(repo.path(), gone).is_err());
            assert!(svc().stash_drop(repo.path(), gone).is_err());
            assert!(svc().stash_show(repo.path(), gone).is_err());
        }
    }

    #[test]
    fn a_stash_that_does_not_apply_whole_is_never_dropped() {
        if !have_git() {
            return;
        }
        // Onto a commit that conflicts, and over an edit that is in no commit.
        for committed in [true, false] {
            let repo = stashed("stashed\n");
            let sha = shas(&repo).remove(0);
            repo.write("a.txt", "in the way\n");
            if committed {
                repo.git(&["commit", "-qam", "in the way"]);
            }
            assert!(svc().stash_pop(repo.path(), &sha).is_err());
            assert_eq!(shas(&repo), [sha]);
            let now = read(repo.path(), "a.txt");
            assert!(now.contains("in the way"), "{now}");
        }
    }

    #[test]
    fn a_stash_pushed_or_dropped_meanwhile_never_costs_another_stash() {
        if !have_git() {
            return;
        }
        let repo = stashed("one\n");
        let one = shas(&repo).remove(0);
        // Listed at 0, then another pane pushes: position 0 is now somebody else's.
        push(&repo, "two\n");
        let held: HashSet<String> = shas(&repo).into_iter().collect();
        let err = svc().stash_drop_at(repo.path(), 0, &one).unwrap_err();
        assert!(err.to_string().contains("so it was not"), "{err}");
        assert_eq!(shas(&repo).into_iter().collect::<HashSet<_>>(), held);
        let list = svc().stash_list(repo.path()).unwrap();
        assert!(list.iter().any(|s| s.subject.ends_with("two")), "{list:?}");
        // By its id, whatever its position.
        svc().stash_drop(repo.path(), &one).unwrap();
        assert!(!shas(&repo).contains(&one));
        assert_eq!(shas(&repo).len(), 1);
    }

    #[test]
    fn a_replacement_ref_never_swaps_the_stash_that_was_shown() {
        if !have_git() {
            return;
        }
        let repo = stashed("one\n");
        push(&repo, "two\n");
        let list = shas(&repo);
        repo.git(&["replace", &list[0], &list[1]]);
        let shown = svc().stash_show(repo.path(), &list[0]).unwrap();
        assert!(shown[0].hunks[0].lines.iter().any(|l| l.content == "two"));
        svc().stash_apply(repo.path(), &list[0]).unwrap();
        assert_eq!(read(repo.path(), "a.txt"), "two\n");
    }

    /// `main`, and `agent` three commits ahead in a worktree of its own.
    fn three_ahead() -> (TempRepo, tempfile::TempDir, PathBuf) {
        let repo = TempRepo::new();
        repo.commit_file("base.txt", "0\n", "base");
        let (dir, tree) = agent_worktree(&repo);
        for name in ["first", "second", "third"] {
            std::fs::write(tree.join(format!("{name}.txt")), format!("{name}\n")).unwrap();
            git_in(&tree, &["add", "."]);
            git_in(&tree, &["commit", "-qm", name]);
        }
        (repo, dir, tree)
    }

    fn target(repo: &TempRepo) -> String {
        repo.read_git(&["rev-parse", "main"])
    }

    fn steps(plan: &RebasePlan, verbs: &[RebaseVerb]) -> Vec<RebaseStep> {
        plan.rows
            .iter()
            .zip(verbs)
            .map(|(row, verb)| RebaseStep {
                sha: row.sha.clone(),
                verb: *verb,
                message: format!("{} again\n\n# 1 is not a comment", row.subject),
            })
            .collect()
    }

    /// The steps and the line they are shown as.
    fn shown(repo: &TempRepo, tree: &Path, verbs: &[RebaseVerb]) -> (Vec<RebaseStep>, String) {
        let plan = svc().rebase_plan(tree, &target(repo), None).unwrap();
        let steps = steps(&plan, verbs);
        let plan = svc()
            .rebase_plan(tree, &target(repo), Some(&steps))
            .unwrap();
        (steps, plan.command_line.unwrap())
    }

    fn subjects(tree: &Path) -> Vec<String> {
        out(tree, &["log", "--format=%s", "main..HEAD"])
            .lines()
            .map(str::to_string)
            .collect()
    }

    use RebaseVerb::{Drop, Pick, Reword, Squash};

    #[test]
    fn the_rebase_plan_lists_target_to_branch_oldest_first() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree) = three_ahead();
        let plan = svc().rebase_plan(&tree, &target(&repo), None).unwrap();
        let rows: Vec<&str> = plan.rows.iter().map(|r| r.message.as_str()).collect();
        assert_eq!(rows, ["first", "second", "third"]);
        assert_eq!(plan.branch, "refs/heads/agent");
        assert_eq!(plan.head_sha, out(&tree, &["rev-parse", "HEAD"]));
    }

    #[test]
    fn dropping_the_middle_of_three_commits_leaves_two_and_its_tip_still_brings_it_back() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree) = three_ahead();
        // Settings that would otherwise add to or reorder what is run.
        repo.git(&["config", "rebase.autoSquash", "true"]);
        repo.git(&["config", "rebase.missingCommitsCheck", "error"]);
        let (steps, line) = shown(&repo, &tree, &[Pick, Drop, Pick]);
        let ran = svc()
            .rebase_run(&tree, &target(&repo), &steps, &line)
            .unwrap();
        assert_eq!(ran.stopped, None);
        assert_eq!(subjects(&tree), ["third", "first"]);
        assert!(!tree.join("second.txt").exists());
        git_in(&tree, &["branch", "back", &ran.before]);
        assert_eq!(
            out(&tree, &["show", "back:second.txt"]),
            "second",
            "nothing is gone that the answer does not name"
        );
    }

    #[test]
    fn squash_and_reword_say_exactly_what_was_typed() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree) = three_ahead();
        repo.commit_file("main.txt", "x\n", "main moved");
        let (steps, line) = shown(&repo, &tree, &[Reword, Pick, Squash]);
        let ran = svc()
            .rebase_run(&tree, &target(&repo), &steps, &line)
            .unwrap();
        assert_eq!(ran.stopped, None);
        assert_eq!(subjects(&tree), ["second", "first again"]);
        assert_eq!(
            out(&tree, &["log", "-1", "--format=%B", "HEAD~1"]),
            "first again\n\n# 1 is not a comment"
        );
        let squashed = out(&tree, &["log", "-1", "--format=%B"]);
        assert!(squashed.contains("second") && squashed.contains("third"));
        assert!(tree.join("third.txt").exists() && tree.join("main.txt").exists());
    }

    #[test]
    fn the_command_line_shown_is_the_one_run() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree) = three_ahead();
        // A branch name a shell would read as something else.
        git_in(&tree, &["branch", "-m", "it's$HOME"]);
        let (steps, line) = shown(&repo, &tree, &[Pick, Drop, Pick]);
        let by_hand = Command::new("sh")
            .current_dir(&tree)
            .args(["-c", &line])
            .output()
            .unwrap();
        assert!(by_hand.status.success(), "{by_hand:?}");
        assert_eq!(subjects(&tree), ["third", "first"]);
        // Its one use is spent: the branch it was for is gone.
        assert!(svc()
            .rebase_run(&tree, &target(&repo), &steps, &line)
            .is_err());
    }

    #[test]
    fn a_rebase_after_anything_moved_replays_nothing() {
        if !have_git() {
            return;
        }
        type Move = fn(&TempRepo, &Path);
        let moves: [(&str, Move); 6] = [
            ("a commit on the branch", |_, tree| {
                std::fs::write(tree.join("late.txt"), "late\n").unwrap();
                git_in(tree, &["add", "."]);
                git_in(tree, &["commit", "-qm", "late"]);
            }),
            ("another branch at the same tip", |_, tree| {
                git_in(tree, &["checkout", "-q", "-b", "scratch"]);
            }),
            ("a detached HEAD", |_, tree| {
                git_in(tree, &["checkout", "-q", "--detach"]);
            }),
            ("a moved target", |repo, _| {
                repo.commit_file("main.txt", "x\n", "main moved");
            }),
            ("an edit in no commit", |_, tree| {
                std::fs::write(tree.join("first.txt"), "edited\n").unwrap();
            }),
            ("a replacement ref", |repo, tree| {
                let head = out(tree, &["rev-parse", "HEAD"]);
                repo.git(&["replace", &head, "main"]);
            }),
        ];
        for (what, move_it) in moves {
            let (repo, _dir, tree) = three_ahead();
            let (steps, line) = shown(&repo, &tree, &[Pick, Drop, Pick]);
            move_it(&repo, &tree);
            let state = || {
                (
                    out(&tree, &["--no-replace-objects", "rev-parse", "HEAD"]),
                    out(&tree, &["status", "--porcelain"]),
                    out(&tree, &["--no-replace-objects", "rev-parse", "agent"]),
                )
            };
            let before = state();
            let err = svc()
                .rebase_run(&tree, &target(&repo), &steps, &line)
                .unwrap_err();
            assert!(matches!(err, GitError::Refused(_)), "{what}: {err}");
            assert_eq!(state(), before, "{what}");
        }
    }

    #[test]
    fn git_itself_gives_up_a_rebase_whose_tip_or_branch_moved_after_the_last_check() {
        if !have_git() {
            return;
        }
        for commit in [true, false] {
            let (repo, _dir, tree) = three_ahead();
            let (_, line) = shown(&repo, &tree, &[Pick, Drop, Pick]);
            if commit {
                git_in(&tree, &["commit", "-q", "--allow-empty", "-m", "late"]);
            } else {
                git_in(&tree, &["checkout", "-q", "-b", "scratch"]);
            }
            let head = out(&tree, &["rev-parse", "HEAD"]);
            let ran = Command::new("sh")
                .current_dir(&tree)
                .args(["-c", &line])
                .output()
                .unwrap();
            assert!(!ran.status.success());
            assert_eq!(out(&tree, &["rev-parse", "HEAD"]), head);
            assert!(tree.join("second.txt").exists());
            assert_eq!(svc().status(&tree).unwrap().operation_in_progress, None);
        }
    }

    #[test]
    fn a_rebase_that_cannot_be_replayed_as_steps_is_refused() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree) = three_ahead();
        let plan = svc().rebase_plan(&tree, &target(&repo), None).unwrap();
        for verbs in [
            [Drop, Drop, Drop],
            [Squash, Pick, Pick],
            [Drop, Squash, Pick],
        ] {
            let plan = svc()
                .rebase_plan(&tree, &target(&repo), Some(&steps(&plan, &verbs)))
                .unwrap();
            assert!(plan.problem.is_some() && plan.command_line.is_none());
        }
        let mut blank = steps(&plan, &[Reword, Pick, Pick]);
        blank[0].message = " \n".into();
        let blank = svc()
            .rebase_plan(&tree, &target(&repo), Some(&blank))
            .unwrap();
        assert!(blank.problem.is_some());

        repo.commit_file("main.txt", "x\n", "main moved");
        git_in(&tree, &["merge", "-q", "--no-edit", "main"]);
        let onto = out(&tree, &["rev-parse", "main~1"]);
        let err = svc().rebase_plan(&tree, &onto, None).unwrap_err();
        assert!(err.to_string().contains("is a merge"), "{err}");
        let err = svc()
            .rebase_plan(&tree, &out(&tree, &["rev-parse", "HEAD"]), None)
            .unwrap_err();
        assert!(err.to_string().contains("nothing to rebase"), "{err}");
    }

    #[test]
    fn a_conflict_leaves_the_rebase_for_conflicts_and_abort_puts_the_branch_back() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree) = three_ahead();
        repo.commit_file("second.txt", "main's own\n", "main side");
        let head = out(&tree, &["rev-parse", "HEAD"]);
        let (steps, line) = shown(&repo, &tree, &[Pick, Pick, Reword]);
        let ran = svc()
            .rebase_run(&tree, &target(&repo), &steps, &line)
            .unwrap();
        assert!(ran.stopped.unwrap().contains("CONFLICT"));
        assert_eq!(ran.before, head);
        let found = svc().conflicts(&tree).unwrap();
        assert_eq!(found.files[0].path, "second.txt");
        svc()
            .operation_abort(&tree, &found.operation.unwrap().token.unwrap())
            .unwrap();
        assert_eq!(out(&tree, &["rev-parse", "HEAD"]), head);

        // And continued instead, the reword after the conflict still happens.
        svc()
            .rebase_run(&tree, &target(&repo), &steps, &line)
            .unwrap();
        let file = svc().conflicts(&tree).unwrap().files.remove(0);
        svc()
            .resolve(
                &tree,
                "second.txt",
                &file.snapshot,
                &crate::Resolution::Theirs,
            )
            .unwrap();
        let token = svc().conflicts(&tree).unwrap().operation.unwrap().token;
        svc().operation_continue(&tree, &token.unwrap()).unwrap();
        assert_eq!(subjects(&tree), ["third again", "second", "first"]);
    }

    #[test]
    fn a_reworded_commit_the_target_already_has_never_rewords_the_targets_own() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree) = three_ahead();
        repo.git(&["cherry-pick", "-x", "agent~2"]);
        let main = target(&repo);
        let (steps, line) = shown(&repo, &tree, &[Reword, Pick, Pick]);
        let ran = svc().rebase_run(&tree, &main, &steps, &line).unwrap();
        assert!(ran.stopped.is_some(), "it stops rather than guesses");
        assert_eq!(out(&tree, &["rev-parse", "HEAD"]), main);
    }

    #[test]
    fn a_reworded_commit_the_target_has_word_for_word_never_rewords_the_targets_own() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree) = three_ahead();
        repo.commit_file("main.txt", "x\n", "main moved");
        repo.git(&["cherry-pick", "agent~2"]);
        let main = target(&repo);
        let (steps, line) = shown(&repo, &tree, &[Reword, Pick, Pick]);
        let ran = svc().rebase_run(&tree, &main, &steps, &line).unwrap();
        assert!(ran.stopped.is_some(), "it stops rather than guesses");
        assert_eq!(out(&tree, &["rev-parse", "HEAD"]), main);
    }

    #[test]
    fn a_rebase_never_writes_over_an_ignored_file() {
        if !have_git() {
            return;
        }
        // What the target tracks, and what the branch once did.
        for on_target in [true, false] {
            let (repo, _dir, tree) = three_ahead();
            if on_target {
                repo.commit_file("local.env", "tracked\n", "tracks it");
            } else {
                std::fs::write(tree.join("local.env"), "tracked\n").unwrap();
                git_in(&tree, &["add", "."]);
                git_in(&tree, &["commit", "-qm", "tracks it"]);
                git_in(&tree, &["rm", "-q", "local.env"]);
                git_in(&tree, &["commit", "-qm", "untracks it"]);
            }
            let plan = svc().rebase_plan(&tree, &target(&repo), None).unwrap();
            let steps = steps(&plan, &vec![Pick; plan.rows.len()]);
            std::fs::write(repo.path().join(".git/info/exclude"), "local.env\n").unwrap();
            std::fs::write(tree.join("local.env"), "the only copy\n").unwrap();
            let err = svc()
                .rebase_run(&tree, &target(&repo), &steps, &plan.command_line.unwrap())
                .unwrap_err();
            assert!(err.to_string().contains("local.env"), "{err}");
            assert_eq!(read(&tree, "local.env"), "the only copy\n");
        }
    }

    #[test]
    fn a_stash_shows_what_was_staged_where_the_files_say_otherwise() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        repo.write("a.txt", "staged\n");
        repo.git(&["add", "a.txt"]);
        repo.write("a.txt", "base\n");
        repo.write("b.txt", "new\n");
        repo.git(&["stash", "push", "-q", "-u"]);
        let shown = svc().stash_show(repo.path(), &shas(&repo)[0]).unwrap();
        let staged = shown
            .iter()
            .find(|f| f.path == "a.txt (as staged)")
            .unwrap();
        assert!(staged.hunks[0].lines.iter().any(|l| l.content == "staged"));
    }

    #[test]
    fn a_stash_nothing_lists_any_more_is_found_by_its_commit() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        let since = std::time::SystemTime::now();
        push(&repo, "two\n");
        let sha = shas(&repo).remove(0);
        repo.git(&["stash", "drop", "-q"]);
        let found = svc().unlisted_stashes(repo.path(), since).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].0, sha);
    }
}
