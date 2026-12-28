//! What a worktree holds that another machine's clone of its repository does not: for an agent
//! that moves there with its uncommitted work (spec 063). Nothing here writes in the worktree.

use std::collections::BTreeSet;
use std::path::Path;
use std::time::Duration;

use crate::model::{ChangeKind, StageState};
use crate::{is_object_id, parse_status, path_arg, utf8_records, GitError, GitService, Result};

/// A bundle holds every commit the other machine lacks, which for a stale clone can be years of
/// them. Longer than a status, and still an end.
const BUNDLE_LIMIT: Duration = Duration::from_secs(10 * 60);

/// A worktree's uncommitted work, by name. A path is in one list only, except `hidden`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Carried {
    pub head: String,
    /// In a commit, and different on disk.
    pub changed: Vec<String>,
    /// In no commit.
    pub new: Vec<String>,
    /// In a commit, and not on disk.
    pub removed: Vec<String>,
    /// Ignored, a whole folder as one name that ends in `/`.
    pub ignored: Vec<String>,
    /// On disk, and git was told not to look at them, so a change in one is not listed.
    pub hidden: Vec<String>,
    /// How many of the changes were staged.
    pub staged: usize,
    /// Whether the repository has submodules checked out.
    pub submodules: bool,
}

impl GitService {
    /// Refused, with what is in the way by name, where part of the work could not be carried: a
    /// merge or a rebase halfway, a conflict, a submodule with changes, a repository inside.
    pub fn carried(&self, root: &Path) -> Result<Carried> {
        let refused = |why: String| Err(GitError::Refused(why));
        if let Some((_, label)) = self.operation(root) {
            return refused(format!("{label}. Finish it or abort it first."));
        }
        let raw = self.run_bytes(
            root,
            &[
                "status",
                "--porcelain=v2",
                "--branch",
                "--no-renames",
                "--untracked-files=all",
                "--ignored=matching",
                "-z",
            ],
            &[root],
        )?;
        let status = parse_status(&raw)?;
        let Some(head) = status.head_sha else {
            return refused("This worktree has no commit yet.".into());
        };
        let mut work = Carried {
            head,
            ..Carried::default()
        };
        let modules = self.index(root, &mut work)?;
        let mut seen = BTreeSet::new();
        for file in status.files {
            let path = file.path;
            if file.stage == StageState::Ignored {
                work.ignored.push(path);
                continue;
            }
            if file.stage == StageState::Conflicted {
                return refused(format!("{path} has a conflict. Settle it first."));
            }
            if path.ends_with('/') {
                return refused(format!(
                    "{path} is a repository of its own, which is not carried."
                ));
            }
            if modules.contains(&path) {
                return refused(format!(
                    "The submodule {path} is at another commit than the one recorded. Commit that first."
                ));
            }
            if matches!(file.stage, StageState::Staged | StageState::Both) {
                work.staged += 1;
            }
            // A file staged as removed and there again is listed twice.
            if !seen.insert(path.clone()) {
                continue;
            }
            let added =
                file.index_change == Some(ChangeKind::Added) || file.stage == StageState::Untracked;
            match std::fs::symlink_metadata(root.join(&path)) {
                Ok(on_disk) if on_disk.is_dir() => work.removed.push(path),
                Ok(_) if added => work.new.push(path),
                Ok(_) => work.changed.push(path),
                Err(e) if absent(&e) => work.removed.push(path),
                Err(e) => return refused(format!("{path} could not be read: {e}")),
            }
        }
        Ok(work)
    }

    /// The submodules, each checked out one seen to hold no change of its own, which a status of
    /// the repository around it does not say. Fills in what git was told not to look at.
    fn index(&self, root: &Path, work: &mut Carried) -> Result<BTreeSet<String>> {
        let listed = self.run_bytes(root, &["ls-files", "-s", "-v", "-z"], &[root])?;
        let mut modules = BTreeSet::new();
        for record in utf8_records(&listed)? {
            // `<tag> <mode> <id> <stage>\t<path>`
            let Some((facts, path)) = record.split_once('\t') else {
                continue;
            };
            let on_disk = root.join(path);
            if facts.split(' ').nth(1) == Some("160000") {
                if on_disk.join(".git").exists() {
                    let raw =
                        self.run_bytes(&on_disk, &["status", "--porcelain", "-z"], &[&on_disk])?;
                    if !raw.is_empty() {
                        return Err(GitError::Refused(format!(
                            "The submodule {path} has changes, which are not carried. Commit or remove them first."
                        )));
                    }
                    work.submodules = true;
                }
                modules.insert(path.to_string());
            } else if facts.starts_with(|c: char| c == 'S' || c.is_ascii_lowercase())
                && std::fs::symlink_metadata(&on_disk).is_ok()
            {
                work.hidden.push(path.to_string());
            }
        }
        Ok(modules)
    }

    /// Those of `named`, commits another clone has, that are here too.
    pub fn commits_in_common(&self, root: &Path, named: &[String]) -> Result<Vec<String>> {
        let asked: Vec<&str> = (named.iter().map(String::as_str))
            .filter(|id| is_object_id(id))
            .collect();
        if asked.is_empty() {
            return Ok(Vec::new());
        }
        let input = format!("{}\n", asked.join("\n"));
        let said = self.run_input(root, &["cat-file", "--batch-check"], input.as_bytes())?;
        Ok(String::from_utf8_lossy(&said)
            .lines()
            .filter_map(|line| {
                let (id, rest) = line.split_once(' ')?;
                (rest.starts_with("commit ") || rest.starts_with("tag ")).then(|| id.to_string())
            })
            .collect())
    }

    /// How many commits `head` has that a clone holding `known` lacks.
    pub fn commits_beyond(&self, root: &Path, head: &str, known: &[String]) -> Result<u64> {
        let mut args = vec!["rev-list", "--count", head, "--not"];
        args.extend(known.iter().map(String::as_str));
        let said = self.run_exact(root, &args)?;
        let said = String::from_utf8_lossy(&said);
        said.trim().parse().map_err(|_| {
            GitError::Refused(format!("git did not count the commits: {}", said.trim()))
        })
    }

    /// Write those commits to `file`, for a clone that holds `known`. The worktree's HEAD is what
    /// is bundled, because a bundle takes a name and not an id.
    pub fn bundle_head(&self, root: &Path, file: &Path, known: &[String]) -> Result<()> {
        let mut args = vec!["bundle", "create", "-q", path_arg(file)?, "HEAD", "--not"];
        args.extend(known.iter().map(String::as_str));
        self.run_bytes_within(root, &args, &[root], BUNDLE_LIMIT)
            .map(drop)
    }
}

/// Nothing is at a path, also where what was a folder above it is now a file.
fn absent(e: &std::io::Error) -> bool {
    matches!(
        e.kind(),
        std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory
    )
}

#[cfg(test)]
mod tests {
    use crate::tests::{git_in, have_git, svc, TempRepo};

    #[test]
    fn work_is_listed_once_by_name_and_what_cannot_be_carried_is_refused_by_name() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        let write = |name: &str, text: &str| std::fs::write(repo.path().join(name), text).unwrap();
        write(".gitignore", ".env\nbuild/\n");
        for name in ["kept.txt", "changed.txt", "gone.txt", "hidden.txt"] {
            write(name, "one\n");
        }
        repo.git(&["add", "."]);
        repo.git(&["commit", "-q", "-m", "first"]);
        write("changed.txt", "two\n");
        write("a new.txt", "new\n");
        write(".env", "x\n");
        std::fs::create_dir(repo.path().join("build")).unwrap();
        write("build/out", "x\n");
        std::fs::remove_file(repo.path().join("gone.txt")).unwrap();
        repo.git(&["update-index", "--assume-unchanged", "hidden.txt"]);

        let work = svc().carried(repo.path()).unwrap();
        assert_eq!(work.changed, ["changed.txt"]);
        assert_eq!(work.new, ["a new.txt"]);
        assert_eq!(work.removed, ["gone.txt"]);
        assert_eq!(work.ignored, [".env", "build/"]);
        assert_eq!(work.hidden, ["hidden.txt"]);

        let inner = repo.path().join("inner");
        std::fs::create_dir(&inner).unwrap();
        git_in(&inner, &["init", "-q"]);
        let why = svc().carried(repo.path()).unwrap_err().to_string();
        assert!(why.contains("inner/"), "{why}");
    }
}
