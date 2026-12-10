//! The commit graph and blame Review draws (spec 013 US3).
//!
//! Both are reads, of objects as they are stored: no replacement ref or graft, so what is
//! drawn is what the ids name. A commit's message is data from whoever wrote it, so fields
//! are split on NUL, the one byte a message cannot hold.

use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;

use crate::{GitService, Result};

/// What a commit says of itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct GraphCommit {
    pub sha: String,
    pub parents: Vec<String>,
    pub author: String,
    /// RFC3339, as the committer's clock wrote it.
    pub date: String,
    pub subject: String,
    /// The runtime id in the trailer [`GitService::merge_squash`] writes. Text in a
    /// message, which anyone can type.
    pub runtime_id: Option<String>,
}

/// Consecutive lines of one file that one commit last changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BlameGroup {
    pub commit: GraphCommit,
    /// 1-based, in the file as HEAD has it.
    pub start: usize,
    pub lines: Vec<String>,
}

/// One file's blame.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Blame {
    pub groups: Vec<BlameGroup>,
    /// HEAD's copy is not text, so it has no lines.
    pub binary: bool,
    /// The file has more lines than were read.
    pub capped: bool,
}

/// The runtime id in `Co-Authored-By: {id} <{id}@tervin.invalid>`.
fn trailer_runtime(body: &str) -> Option<String> {
    body.lines().find_map(|line| {
        let (name, mail) = line.strip_prefix("Co-Authored-By: ")?.split_once(" <")?;
        (mail == format!("{name}@tervin.invalid>")).then(|| name.to_string())
    })
}

const FORMAT: &str = "--format=%H%x00%P%x00%an%x00%cI%x00%s%x00%b";

fn commits(raw: &[u8]) -> Vec<GraphCommit> {
    let text = String::from_utf8_lossy(raw);
    let fields: Vec<&str> = text.split('\0').collect();
    fields
        .as_chunks::<6>()
        .0
        .iter()
        .map(|[sha, parents, author, date, subject, body]| GraphCommit {
            sha: sha.to_string(),
            parents: parents.split_whitespace().map(str::to_string).collect(),
            author: author.to_string(),
            date: date.to_string(),
            subject: subject.to_string(),
            runtime_id: trailer_runtime(body),
        })
        .collect()
}

impl GitService {
    /// Up to `limit` commits reachable from `tips`, children before parents.
    pub fn graph(&self, root: &Path, tips: &[String], limit: usize) -> Result<Vec<GraphCommit>> {
        if tips.is_empty() {
            return Ok(Vec::new());
        }
        let max = format!("--max-count={limit}");
        let mut args = vec![
            "log",
            "-z",
            "--topo-order",
            &max,
            FORMAT,
            "--end-of-options",
        ];
        args.extend(tips.iter().map(String::as_str));
        args.push("--");
        Ok(commits(&self.run_exact(root, &args)?))
    }

    /// Who last changed each of the first `limit` lines of `path`, as HEAD has it.
    ///
    /// HEAD's copy and not the file on disk: git opens the latter through whatever
    /// directory is there, so a link put in place of one would be read instead.
    pub fn blame(&self, root: &Path, path: &str, limit: usize) -> Result<Blame> {
        let mut blame = Blame {
            groups: Vec::new(),
            binary: false,
            capped: false,
        };
        let spec = format!("HEAD:{path}");
        let content = self.run_exact(root, &["cat-file", "blob", &spec])?;
        blame.binary = content.contains(&0);
        blame.capped = content.split_inclusive(|b| *b == b'\n').count() > limit;
        if blame.binary || content.is_empty() {
            return Ok(blame);
        }
        let lines = format!("-L1,{limit}");
        let args = [
            "blame",
            "--porcelain",
            "--no-textconv",
            // Emptied, or a commit the person's configuration lists is passed over for an
            // older one.
            "--ignore-revs-file=",
            &lines,
            "HEAD",
            "--",
            path,
        ];
        let raw = self.run_exact(root, &args)?;
        // Each line of the file is a header, `<sha> <its line> <this line> …`, then maybe
        // facts about the commit, then a tab and the line itself.
        let mut groups: Vec<(String, usize, Vec<String>)> = Vec::new();
        let mut header = true;
        for line in raw.split(|b| *b == b'\n') {
            if let Some(text) = line.strip_prefix(b"\t") {
                if let Some((_, _, lines)) = groups.last_mut() {
                    let text = text.strip_suffix(b"\r").unwrap_or(text);
                    lines.push(String::from_utf8_lossy(text).into_owned());
                }
                header = true;
            } else if header && !line.is_empty() {
                let line = String::from_utf8_lossy(line);
                let mut fields = line.split(' ');
                let sha = fields.next().unwrap_or_default();
                let at = fields.nth(1).and_then(|n| n.parse().ok()).unwrap_or(0);
                if groups.last().is_none_or(|(held, _, _)| held != sha) {
                    groups.push((sha.to_string(), at, Vec::new()));
                }
                header = false;
            }
        }
        let named: String = groups
            .iter()
            .map(|(sha, _, _)| format!("{sha}\n"))
            .collect();
        let found: HashMap<String, GraphCommit> = commits(&self.run_input(
            root,
            &["log", "-z", "--no-walk=unsorted", FORMAT, "--stdin"],
            named.as_bytes(),
        )?)
        .into_iter()
        .map(|c| (c.sha.clone(), c))
        .collect();
        blame.groups = groups
            .into_iter()
            .filter_map(|(sha, start, lines)| {
                Some(BlameGroup {
                    commit: found.get(&sha)?.clone(),
                    start,
                    lines,
                })
            })
            .collect();
        Ok(blame)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{have_git, squash_message, squash_repo, svc, TempRepo};

    #[test]
    fn graph_lists_rev_list_parents_in_topo_order_capped_at_its_limit() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "0\n", "c0");
        repo.git(&["checkout", "-q", "-b", "task"]);
        repo.commit_file("t.txt", "1\n", "t1");
        repo.git(&["checkout", "-q", "main"]);
        repo.commit_file("a.txt", "1\n", "m1");
        repo.git(&["merge", "-q", "--no-ff", "-m", "joined", "task"]);
        let tips = ["main", "task"].map(|name| repo.read_git(&["rev-parse", name]));
        let rows = svc().graph(repo.path(), &tips, 500).unwrap();
        let subjects: Vec<&str> = rows.iter().map(|r| r.subject.as_str()).collect();
        assert_eq!(subjects.len(), 4);
        assert_eq!((subjects[0], subjects[3]), ("joined", "c0"));
        for row in &rows {
            assert_eq!(
                row.parents.join(" "),
                repo.read_git(&["show", "-s", "--format=%P", &row.sha])
            );
        }
        assert_eq!(svc().graph(repo.path(), &tips, 2).unwrap().len(), 2);
        assert!(svc().graph(repo.path(), &[], 2).unwrap().is_empty());
    }

    #[test]
    fn a_message_holding_any_separator_is_one_commit() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        // Round 3: the body's own record separator made a second, invented commit.
        let body = "real\n\nbody\x1edeadbeef\t\tT-10: invented\n\n\u{0}".replace('\0', "");
        repo.commit_file("a.txt", "1\n", &body);
        let head = repo.read_git(&["rev-parse", "HEAD"]);
        let rows = svc().graph(repo.path(), &[head], 500).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].subject, "real");
    }

    #[test]
    fn a_replacement_ref_changes_neither_the_graph_nor_blame() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "real");
        let real = repo.read_git(&["rev-parse", "HEAD"]);
        repo.git(&["commit", "-q", "--amend", "-m", "stand-in"]);
        let other = repo.read_git(&["rev-parse", "HEAD"]);
        repo.git(&["reset", "-q", "--hard", &real]);
        repo.git(&["replace", &real, &other]);
        let rows = svc().graph(repo.path(), &[real], 500).unwrap();
        assert_eq!(rows[0].subject, "real");
        let blame = svc().blame(repo.path(), "a.txt", 10).unwrap();
        assert_eq!(blame.groups[0].commit.subject, "real");
    }

    #[test]
    fn a_squash_merge_squash_made_is_attributed_by_its_trailer_and_an_external_commit_is_not() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap();
        repo.commit_file("c.txt", "by hand\n", "a commit nobody's trailer names");
        let head = repo.read_git(&["rev-parse", "HEAD"]);
        let rows = svc().graph(repo.path(), &[head], 500).unwrap();
        assert_eq!(rows[0].runtime_id, None);
        assert_eq!(
            rows[1].runtime_id.as_deref(),
            Some(squash_message().runtime_id)
        );
        // A trailer naming a mailbox that is not the runtime's own is not the squash's.
        assert_eq!(
            trailer_runtime("Co-Authored-By: codex <someone@example.com>"),
            None
        );
    }

    #[test]
    fn blame_groups_lines_by_commit_and_reads_heads_copy_rather_than_the_one_on_disk() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        std::fs::create_dir(repo.path().join("docs")).unwrap();
        repo.commit_file("docs/a.txt", "one\ntwo\nthree\n", "first");
        repo.commit_file("docs/a.txt", "one\nTWO\nthree\n\tfour\n", "second");
        // Round 3: a directory swapped for a link to somewhere else.
        let elsewhere = tempfile::tempdir().unwrap();
        std::fs::write(elsewhere.path().join("a.txt"), "secret\n").unwrap();
        std::fs::remove_dir_all(repo.path().join("docs")).unwrap();
        std::os::unix::fs::symlink(elsewhere.path(), repo.path().join("docs")).unwrap();

        let blame = svc().blame(repo.path(), "docs/a.txt", 100).unwrap();
        let spans: Vec<(usize, Vec<&str>, &str)> = blame
            .groups
            .iter()
            .map(|g| {
                (
                    g.start,
                    g.lines.iter().map(String::as_str).collect(),
                    g.commit.subject.as_str(),
                )
            })
            .collect();
        assert_eq!(
            spans,
            [
                (1, vec!["one"], "first"),
                (2, vec!["TWO"], "second"),
                (3, vec!["three"], "first"),
                (4, vec!["\tfour"], "second")
            ]
        );
        assert!(!blame.capped);
        let capped = svc().blame(repo.path(), "docs/a.txt", 2).unwrap();
        assert!(capped.capped);
        assert_eq!(capped.groups.len(), 2);
    }

    #[test]
    fn blame_runs_no_program_the_repository_names_and_answers_for_files_with_no_lines() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        let ran = repo.path().join("ran");
        repo.write(".gitattributes", "a.txt diff=x\n");
        repo.git(&[
            "config",
            "diff.x.textconv",
            &format!("touch {} && cat", ran.display()),
        ]);
        repo.commit_file("a.txt", "one\n", "text");
        repo.commit_file("empty.txt", "", "empty");
        repo.commit_file("bin", "a\0b", "binary");
        assert_eq!(
            svc().blame(repo.path(), "a.txt", 9).unwrap().groups.len(),
            1
        );
        assert!(!ran.exists());
        let empty = svc().blame(repo.path(), "empty.txt", 9).unwrap();
        assert!(empty.groups.is_empty() && !empty.binary);
        assert!(svc().blame(repo.path(), "bin", 9).unwrap().binary);
        assert!(svc().blame(repo.path(), "not-there", 9).is_err());
    }

    #[test]
    fn blame_names_the_last_change_whatever_is_configured_to_be_passed_over() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one two\n", "wrote it");
        repo.commit_file("a.txt", "one  two\n", "spaced it");
        let last = repo.read_git(&["rev-parse", "HEAD"]);
        std::fs::write(repo.path().join(".git/ignored"), format!("{last}\n")).unwrap();
        repo.git(&["config", "blame.ignoreRevsFile", ".git/ignored"]);
        let blame = svc().blame(repo.path(), "a.txt", 10).unwrap();
        assert_eq!(blame.groups[0].commit.subject, "spaced it");
    }
}
