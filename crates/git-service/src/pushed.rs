//! The branches this clone last saw `origin` hold, and what a pull request from one of them would
//! bring (#1016).
//!
//! It reads this clone alone and asks `origin` nothing, so every answer is as of the last fetch or
//! push, and whoever draws one says so.

use std::path::Path;

use serde::Serialize;

use crate::{GitError, GitService, Result};

/// How many commits are read and named. Past a hundred a person reads the graph, and the count is
/// still whole.
const COMMITS_NAMED: usize = 100;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OriginBranches {
    /// The branch the checkout is on, pushed or not.
    pub here: Option<String>,
    pub pushed: Vec<String>,
}

/// What `origin` has of one branch that it does not have of another.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Bringing {
    /// The commit `origin` was last seen to have the branch at.
    pub head: String,
    /// Commits on the branch of the same name here that `origin` was not seen to have.
    pub unpushed: u64,
    /// `None` where this clone has not seen the base on `origin`, so nothing can be counted.
    pub count: Option<u64>,
    /// The subjects of the newest of them, newest first.
    pub commits: Vec<String>,
    /// What a pull request could say, from those commits: a start for the person to change.
    pub title: String,
    pub body: String,
}

fn at_origin(branch: &str) -> String {
    format!("refs/remotes/origin/{branch}")
}

impl GitService {
    /// Refused where `origin` is pushed to another address than it is fetched from: git files what
    /// it pushed there under the same names, so they would say what the wrong repository holds.
    pub fn origin_branches(&self, root: &Path) -> Result<OriginBranches> {
        let fetched = self.run(root, &["remote", "get-url", "--", "origin"])?;
        let pushed_to = self.push_urls(root, "origin")?;
        if pushed_to
            .iter()
            .any(|url| url != fetched.trim_end_matches('\n'))
        {
            return Err(GitError::Refused(
                "origin is pushed to another address than it is fetched from, so this clone cannot say which branches are where. Open the pull request on GitHub.".into(),
            ));
        }
        let listed = self.run_lossy(
            root,
            &[
                "for-each-ref",
                "--format=%(symref)%09%(refname:strip=3)",
                "refs/remotes/origin",
            ],
        )?;
        Ok(OriginBranches {
            here: self.head_branch(root),
            // `origin/HEAD` is a symbolic ref and no branch.
            pushed: listed
                .lines()
                .filter_map(|line| line.strip_prefix('\t'))
                // A name git holds in other bytes would be asked about as one it is not.
                .filter(|name| !name.contains(char::REPLACEMENT_CHARACTER))
                .map(str::to_string)
                .collect(),
        })
    }

    /// What commits say, as they are stored and with nothing in it that a text box would drop.
    fn printed(&self, root: &Path, args: &[&str]) -> Result<String> {
        Ok(String::from_utf8_lossy(&self.run_exact(root, args)?)
            .replace("\r\n", "\n")
            .chars()
            .filter(|c| matches!(c, '\n' | '\t') || !c.is_control())
            .collect())
    }

    /// What a pull request from `branch` into `base` would bring, both as `origin` was last seen to
    /// hold them.
    pub fn bringing(&self, root: &Path, branch: &str, base: &str) -> Result<Bringing> {
        let head = self.resolve_commit(root, &at_origin(branch))?;
        let count = |from: &str, not: &str| -> Result<u64> {
            String::from_utf8_lossy(
                &self.run_exact(root, &["rev-list", "--count", from, &format!("^{not}")])?,
            )
            .trim()
            .parse()
            .map_err(|_| std::io::Error::other("git did not answer with a count").into())
        };
        let unpushed = match self.resolve_commit(root, &format!("refs/heads/{branch}")) {
            Ok(local) => count(&local, &head)?,
            Err(_) => 0,
        };
        let mut found = Bringing {
            unpushed,
            count: None,
            commits: Vec::new(),
            title: branch.to_string(),
            body: String::new(),
            head,
        };
        let Ok(base) = self.resolve_commit(root, &at_origin(base)) else {
            return Ok(found);
        };
        let total = count(&found.head, &base)?;
        found.count = Some(total);
        let subjects = self.printed(
            root,
            &[
                "log",
                "--no-show-signature",
                "--format=%s",
                &format!("-{COMMITS_NAMED}"),
                &found.head,
                &format!("^{base}"),
            ],
        )?;
        found.commits = subjects.lines().map(str::to_string).collect();
        if let [only] = found.commits.as_slice() {
            found.title = only.clone();
            let body = self.printed(
                root,
                &[
                    "log",
                    "--no-show-signature",
                    "--format=%b",
                    &found.head,
                    &format!("^{base}"),
                ],
            )?;
            found.body = body.trim().to_string();
        } else {
            let mut lines: Vec<String> = found
                .commits
                .iter()
                .rev()
                .map(|s| format!("- {s}"))
                .collect();
            let older = total.saturating_sub(lines.len() as u64);
            if older > 0 {
                lines.insert(0, format!("- {older} earlier commits"));
            }
            found.body = lines.join("\n");
        }
        Ok(found)
    }
}

#[cfg(test)]
mod tests {
    use crate::tests::{have_git, svc, TempRepo};

    /// A clone that last saw `origin` hold `main` and `work`, two commits ahead of it.
    fn clone() -> TempRepo {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        repo.git(&[
            "remote",
            "add",
            "origin",
            "https://github.com/owner/repo.git",
        ]);
        repo.git(&["update-ref", "refs/remotes/origin/main", "main"]);
        repo.git(&[
            "symbolic-ref",
            "refs/remotes/origin/HEAD",
            "refs/remotes/origin/main",
        ]);
        repo.git(&["switch", "-q", "-c", "work"]);
        repo.commit_file("a.txt", "two\n", "Second\n\nWhy it is so.");
        repo.git(&["update-ref", "refs/remotes/origin/work", "work"]);
        repo
    }

    #[test]
    fn the_branches_are_the_ones_origin_was_seen_to_hold_and_not_the_local_ones() {
        if !have_git() {
            return;
        }
        let repo = clone();
        repo.git(&["switch", "-q", "-c", "mine"]);
        let found = svc().origin_branches(repo.path()).unwrap();
        assert_eq!(found.here.as_deref(), Some("mine"));
        assert_eq!(found.pushed, ["main", "work"]);

        // Two names git tells apart and a drawn one does not. Packed, as a disk here refuses the file.
        let head = repo.read_git(&["rev-parse", "main"]);
        let mut packed = format!("{head} refs/remotes/origin/topic-").into_bytes();
        packed.extend(b"\xff\n");
        std::fs::write(repo.path().join(".git/packed-refs"), packed).unwrap();
        assert_eq!(
            svc().origin_branches(repo.path()).unwrap().pushed,
            ["main", "work"]
        );

        repo.git(&[
            "remote",
            "set-url",
            "--push",
            "origin",
            "https://github.com/me/repo.git",
        ]);
        let said = svc().origin_branches(repo.path()).unwrap_err().to_string();
        assert!(said.contains("another address"), "{said}");
    }

    #[test]
    fn the_draft_is_of_the_pushed_commits_and_the_ones_that_are_not_are_counted() {
        if !have_git() {
            return;
        }
        let repo = clone();
        repo.commit_file("a.txt", "three\n", "Not pushed");
        let one = svc().bringing(repo.path(), "work", "main").unwrap();
        assert_eq!((one.count, one.unpushed), (Some(1), 1));
        assert_eq!(
            (one.title.as_str(), one.body.as_str()),
            ("Second", "Why it is so.")
        );

        repo.git(&["update-ref", "refs/remotes/origin/work", "work"]);
        let two = svc().bringing(repo.path(), "work", "main").unwrap();
        assert_eq!((two.count, two.unpushed), (Some(2), 0));
        assert_eq!(
            (two.title.as_str(), two.body.as_str()),
            ("work", "- Second\n- Not pushed")
        );
        assert_eq!(two.commits, ["Not pushed", "Second"]);

        repo.commit_file("a.txt", "four\n", "Release\rnotes");
        repo.git(&["update-ref", "refs/remotes/origin/work", "work"]);
        repo.git(&["update-ref", "refs/remotes/origin/main", "work~1"]);
        // Another commit put in its place on this machine alone is not what `origin` has.
        repo.git(&["replace", "work", "main"]);
        let odd = svc().bringing(repo.path(), "work", "main").unwrap();
        assert_eq!((odd.count, odd.title.as_str()), (Some(1), "Releasenotes"));

        let unseen = svc().bringing(repo.path(), "work", "release").unwrap();
        assert_eq!((unseen.count, unseen.title.as_str()), (None, "work"));
        assert!(svc().bringing(repo.path(), "gone", "main").is_err());
    }
}
