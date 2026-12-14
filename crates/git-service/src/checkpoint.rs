//! Checkpoints: a Thread worktree's files as a commit in a store of Tervin's own, and putting
//! them back (spec 017).
//!
//! **Nothing of the project's is written.** The store is a bare repository Tervin creates
//! outside the project, with no alternates, so objects, the index and the one ref go there;
//! the worktree's own `HEAD`, index, branches and stash are never touched. The only `git`
//! run against the project is a contained `ls-files`, which decides what a checkpoint holds:
//! every file git tracks there or would list as untracked, ignored ones excepted, so a
//! checkpoint holds exactly the files the person's own `git status` can see.
//!
//! **No program runs.** The store's `git` reads no global or system configuration, takes
//! attributes from the empty tree, so no filter and no line-ending rule turns the bytes into
//! something else on the way in or out, and runs [`contained`], so no hook either.
//!
//! **A restore loses nothing.** It first takes a checkpoint of the worktree as it is, then
//! moves the files from that checkpoint to the chosen one with `git read-tree -m -u`, which
//! writes only inside the worktree, never through a link, refuses before writing anything
//! when a file changed since that checkpoint or an ignored file is in the way, and leaves
//! ignored files alone. What was there before is the checkpoint the restore answers with.

use std::collections::HashSet;
use std::ffi::OsStr;
use std::os::unix::ffi::OsStrExt as _;
use std::path::Path;
use std::time::Duration;

use serde::Serialize;

use crate::{contained, git, path_arg, GitError, GitService, Result, AS_STORED};

/// The one ref in a store: the newest checkpoint, each one's parent the one before it.
const CHAIN: &str = "refs/tervin/checkpoints";

/// git's empty tree, as the source of every attribute: no `filter`, `text` or `eol` applies.
const EMPTY_TREE: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/// Per `git`. A checkpoint is taken before a prompt goes out, so the person is waiting on it.
const LIMIT: Duration = Duration::from_secs(60);

/// The `.invalid` rule `merge_squash` follows, so a machine with no identity still records one.
const AUTHOR: [(&str, &str); 4] = [
    ("GIT_AUTHOR_NAME", "Tervin"),
    ("GIT_AUTHOR_EMAIL", "checkpoint@tervin.invalid"),
    ("GIT_COMMITTER_NAME", "Tervin"),
    ("GIT_COMMITTER_EMAIL", "checkpoint@tervin.invalid"),
];

/// One checkpoint, newest first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Checkpoint {
    pub sha: String,
    /// RFC3339.
    pub date: String,
    /// What it was taken before, in Tervin's words.
    pub label: String,
}

impl GitService {
    /// Record `worktree`'s files in `store` under `label`, creating the store the first time.
    /// The answer is the checkpoint, which is the newest one again when nothing changed since.
    pub fn checkpoint(&self, store: &Path, worktree: &Path, label: &str) -> Result<String> {
        open_store(store)?;
        let listed = self.run_bytes_within(
            worktree,
            &[
                "ls-files",
                "-z",
                "--cached",
                "--others",
                "--exclude-standard",
                "--deduplicate",
            ],
            &[worktree],
            LIMIT,
        )?;
        // A directory here is another repository (a submodule, or one cloned inside); its
        // files are its own git's, and a restore leaves it where it is.
        let wanted: Vec<&[u8]> = records(&listed)
            .filter(|p| !p.ends_with(b"/") && !is_dir(worktree, p))
            .collect();
        let keep: HashSet<&[u8]> = wanted.iter().copied().collect();
        let had = shadow(self, store, Some(worktree), &["ls-files", "-z"], None, &[])?;
        // A file captured once and since ignored or deleted is not carried on.
        let gone: Vec<&[u8]> = records(&had).filter(|p| !keep.contains(p)).collect();
        if !gone.is_empty() {
            let args = ["update-index", "-z", "--force-remove", "--stdin"];
            shadow(self, store, Some(worktree), &args, Some(&nul(&gone)), &[])?;
        }
        let args = ["update-index", "-z", "--add", "--remove", "--stdin"];
        shadow(self, store, Some(worktree), &args, Some(&nul(&wanted)), &[])?;
        let tree = text(shadow(
            self,
            store,
            Some(worktree),
            &["write-tree"],
            None,
            &[],
        )?)?;

        let newest = newest(self, store)?;
        if let Some((sha, newest_tree)) = &newest {
            if *newest_tree == tree {
                return Ok(sha.clone());
            }
        }
        let parent = newest.as_ref().map(|(sha, _)| sha.as_str());
        let mut args = vec!["commit-tree", "--no-gpg-sign", &tree, "-m", label];
        if let Some(parent) = parent {
            args.extend(["-p", parent]);
        }
        let commit = text(shadow(self, store, None, &args, None, &AUTHOR)?)?;
        // Moved only from the value just read, and never through a symbolic ref.
        let update = [
            "update-ref",
            "--no-deref",
            CHAIN,
            &commit,
            parent.unwrap_or(""),
        ];
        shadow(self, store, None, &update, None, &[])?;
        Ok(commit)
    }

    /// The newest `limit` checkpoints in `store`, newest first. None where there is no store.
    pub fn checkpoints(&self, store: &Path, limit: usize) -> Result<Vec<Checkpoint>> {
        if !held(store)? || newest(self, store)?.is_none() {
            return Ok(Vec::new());
        }
        let count = limit.to_string();
        let raw = text(shadow(
            self,
            store,
            None,
            &[
                "log",
                "--first-parent",
                "--no-show-signature",
                "--format=%H%x00%cI%x00%s",
                "-n",
                &count,
                CHAIN,
                "--",
            ],
            None,
            &[],
        )?)?;
        Ok(raw
            .lines()
            .filter_map(|line| {
                let mut fields = line.split('\0');
                Some(Checkpoint {
                    sha: fields.next()?.to_string(),
                    date: fields.next()?.to_string(),
                    label: fields.next()?.to_string(),
                })
            })
            .collect())
    }

    /// Put `worktree`'s files back as checkpoint `sha` holds them. The answer is the
    /// checkpoint taken of them first, which a restore of it puts back.
    pub fn restore_checkpoint(&self, store: &Path, worktree: &Path, sha: &str) -> Result<String> {
        let id = matches!(sha.len(), 40 | 64) && sha.bytes().all(|b| b.is_ascii_hexdigit());
        let ours = id && held(store)? && newest(self, store)?.is_some() && {
            let chain = text(shadow(
                self,
                store,
                None,
                &["rev-list", "--first-parent", CHAIN, "--"],
                None,
                &[],
            )?)?;
            chain.lines().any(|line| line == sha)
        };
        if !ours {
            return Err(GitError::Refused(format!(
                "{sha} is not a checkpoint of this copy of the repo."
            )));
        }
        let short = sha.get(..8).unwrap_or(sha);
        let before = self.checkpoint(store, worktree, &format!("Before restoring {short}"))?;
        if before == sha {
            return Ok(before);
        }
        let kept = |e: GitError| {
            GitError::Refused(format!(
                "{e} Checkpoint {before} holds the files as they were before this restore, and \
                 restoring it puts them back."
            ))
        };
        if let Some(path) = in_the_way(self, store, worktree, &before, sha).map_err(kept)? {
            return Err(GitError::Refused(format!(
                "Nothing was restored: {path} is in the way, and git ignores it, so no checkpoint \
                 holds it. Move it, then restore again."
            )));
        }
        let args = ["read-tree", "-m", "-u", &before, sha];
        shadow(self, store, Some(worktree), &args, None, &[]).map_err(kept)?;
        Ok(before)
    }
}

/// A path `sha` would write that is on disk and in no checkpoint: an ignored file, which
/// `read-tree` would overwrite, or an ignored file or link where it needs a directory.
/// Everything else on disk in the way is in `before`, so the restore can be undone.
fn in_the_way(
    service: &GitService,
    store: &Path,
    worktree: &Path,
    before: &str,
    sha: &str,
) -> Result<Option<String>> {
    let names = |rev: &str| -> Result<Vec<u8>> {
        let args = ["ls-tree", "-r", "-z", "--name-only", "--full-tree", rev];
        shadow(service, store, None, &args, None, &[])
    };
    let (had, wanted) = (names(before)?, names(sha)?);
    let had: HashSet<&[u8]> = records(&had).collect();
    for path in records(&wanted).filter(|p| !had.contains(p)) {
        let path = Path::new(OsStr::from_bytes(path));
        for (depth, part) in path
            .ancestors()
            .filter(|a| !a.as_os_str().is_empty())
            .enumerate()
        {
            let Ok(found) = std::fs::symlink_metadata(worktree.join(part)) else {
                continue;
            };
            let needed_as_directory = depth > 0;
            if !(needed_as_directory && found.is_dir())
                && !had.contains(part.as_os_str().as_bytes())
            {
                return Ok(Some(part.display().to_string()));
            }
        }
    }
    Ok(None)
}

/// Whether `store` is there and is one Tervin made: not a link, which could lead into a
/// repository that is not Tervin's, the project's own among them, and holding nothing that
/// points git at other objects, other refs, attributes or a program.
fn held(store: &Path) -> Result<bool> {
    let refused =
        |why: String| GitError::Refused(format!("{why}, so Tervin keeps no checkpoint there."));
    for path in [store.parent(), Some(store)].into_iter().flatten() {
        if std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err(refused(format!("{} is a link", path.display())));
        }
    }
    if !store.is_dir() {
        return Ok(false);
    }
    for planted in [
        "commondir",
        "gitdir",
        "objects/info/alternates",
        "info/attributes",
        "hooks",
    ] {
        if std::fs::symlink_metadata(store.join(planted)).is_ok() {
            return Err(refused(format!("{} holds {planted}", store.display())));
        }
    }
    let out = git(store)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(["config", "--no-includes", "--name-only", "--list", "--file"])
        .arg(store.join("config"))
        .output()
        .map_err(|e| crate::spawn_failed(store, e))?;
    let keys = String::from_utf8_lossy(&out.stdout);
    match keys.lines().find(|key| !STORE_KEYS.contains(key)) {
        Some(key) => Err(refused(format!(
            "{}'s configuration sets {key}",
            store.display()
        ))),
        None if out.status.success() => Ok(true),
        None => Err(refused(format!(
            "{}'s configuration cannot be read",
            store.display()
        ))),
    }
}

/// What `git init --bare` writes, and all a store's configuration may hold.
const STORE_KEYS: [&str; 5] = [
    "core.repositoryformatversion",
    "core.filemode",
    "core.bare",
    "core.ignorecase",
    "core.precomposeunicode",
];

fn open_store(store: &Path) -> Result<()> {
    if held(store)? {
        return Ok(());
    }
    let parent = store
        .parent()
        .ok_or_else(|| GitError::Refused("A checkpoint store needs a directory.".into()))?;
    // Owner-only: a checkpoint holds every file of the worktree, whatever its own mode.
    {
        use std::os::unix::fs::{DirBuilderExt as _, PermissionsExt as _};
        std::fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(parent)?;
        std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700))?;
    }
    let out = git(parent)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(["init", "--bare", "--quiet", "--template="])
        .arg(path_arg(store)?)
        .output()
        .map_err(|e| crate::spawn_failed(parent, e))?;
    crate::check_write(&["init"], out)
}

/// A `git` in `store`, with `worktree` as its files where it has any.
fn shadow(
    service: &GitService,
    store: &Path,
    worktree: Option<&Path>,
    args: &[&str],
    input: Option<&[u8]>,
    env: &[(&str, &str)],
) -> Result<Vec<u8>> {
    let cwd = worktree.unwrap_or(store);
    let mut contained = contained(cwd, args, &[store], LIMIT)?;
    contained
        .command
        .env("GIT_DIR", store)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .env("GIT_ATTR_SOURCE", EMPTY_TREE)
        // The user's own attributes file is read from here when no configuration names one.
        .env("XDG_CONFIG_HOME", "/dev/null/none")
        .env("GIT_ATTR_NOSYSTEM", "1")
        .envs(AS_STORED)
        .envs(env.iter().copied());
    if let Some(worktree) = worktree {
        contained.command.env("GIT_WORK_TREE", worktree);
    }
    service.answer(cwd, args, contained, input, LIMIT)
}

/// The newest checkpoint and its tree.
fn newest(service: &GitService, store: &Path) -> Result<Option<(String, String)>> {
    let args = ["for-each-ref", "--format=%(objectname) %(tree)", CHAIN];
    let raw = text(shadow(service, store, None, &args, None, &[])?)?;
    Ok(raw
        .split_once(' ')
        .map(|(sha, tree)| (sha.to_string(), tree.to_string())))
}

fn records(raw: &[u8]) -> impl Iterator<Item = &[u8]> {
    raw.split(|b| *b == 0).filter(|p| !p.is_empty())
}

fn nul(paths: &[&[u8]]) -> Vec<u8> {
    paths
        .iter()
        .flat_map(|p| p.iter().chain([&0]))
        .copied()
        .collect()
}

fn is_dir(worktree: &Path, path: &[u8]) -> bool {
    std::fs::symlink_metadata(worktree.join(OsStr::from_bytes(path))).is_ok_and(|m| m.is_dir())
}

fn text(raw: Vec<u8>) -> Result<String> {
    Ok(String::from_utf8(raw)
        .map_err(|e| crate::non_utf8(e.as_bytes()))?
        .trim()
        .to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{agent_worktree, git_in, have_git, svc, TempRepo};
    use std::process::Command;

    /// A project with an ignore rule, a file tracked despite it, and an agent's worktree.
    fn fixture() -> (
        TempRepo,
        tempfile::TempDir,
        std::path::PathBuf,
        tempfile::TempDir,
    ) {
        let repo = TempRepo::new();
        repo.write(".gitignore", "*.log\n");
        repo.write("a.txt", "base\n");
        repo.write("old.txt", "old\n");
        repo.git(&["add", "."]);
        repo.write("kept.log", "tracked although ignored\n");
        repo.git(&["add", "-f", "kept.log"]);
        repo.git(&["commit", "-m", "base"]);
        let (dir, tree) = agent_worktree(&repo);
        (repo, dir, tree, tempfile::tempdir().unwrap())
    }

    fn store(data: &tempfile::TempDir) -> std::path::PathBuf {
        data.path().join("checkpoints").join("thr_1.git")
    }

    fn read(tree: &Path, name: &str) -> Option<String> {
        std::fs::read_to_string(tree.join(name)).ok()
    }

    fn files(store: &Path, sha: &str) -> Vec<String> {
        let out = Command::new("git")
            .env("GIT_DIR", store)
            .args(["ls-tree", "-r", "--name-only", sha])
            .output()
            .unwrap();
        String::from_utf8(out.stdout)
            .unwrap()
            .lines()
            .map(str::to_string)
            .collect()
    }

    /// Everything of the project's a checkpoint must leave as it was.
    fn project(repo: &TempRepo, tree: &Path) -> Vec<String> {
        let index = |dir: &Path| {
            let path = Command::new("git")
                .current_dir(dir)
                .args(["rev-parse", "--git-path", "index"])
                .output()
                .unwrap();
            let path = dir.join(String::from_utf8(path.stdout).unwrap().trim());
            format!("{:?}", std::fs::read(path).unwrap())
        };
        vec![
            repo.read_git(&["for-each-ref"]),
            repo.read_git(&["count-objects", "-v"]),
            repo.read_git(&["stash", "list"]),
            index(repo.path()),
            index(tree),
        ]
    }

    #[test]
    fn a_checkpoint_holds_what_git_status_sees_and_writes_nothing_of_the_projects() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree, data) = fixture();
        std::fs::write(tree.join("a.txt"), "edited\n").unwrap();
        std::fs::write(tree.join("new.txt"), "untracked\n").unwrap();
        std::fs::write(tree.join("noise.log"), "ignored\n").unwrap();
        std::fs::remove_file(tree.join("old.txt")).unwrap();
        let before = project(&repo, &tree);

        let sha = svc()
            .checkpoint(&store(&data), &tree, "Before a prompt")
            .unwrap();

        assert_eq!(project(&repo, &tree), before, "the project was written");
        assert_eq!(
            files(&store(&data), &sha),
            [".gitignore", "a.txt", "kept.log", "new.txt"]
        );
        let listed = svc().checkpoints(&store(&data), 10).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(
            (listed[0].sha.as_str(), listed[0].label.as_str()),
            (sha.as_str(), "Before a prompt")
        );
    }

    #[test]
    fn an_unchanged_worktree_adds_no_checkpoint_and_the_list_is_newest_first() {
        if !have_git() {
            return;
        }
        let (_repo, _dir, tree, data) = fixture();
        let first = svc().checkpoint(&store(&data), &tree, "one").unwrap();
        assert_eq!(
            svc().checkpoint(&store(&data), &tree, "again").unwrap(),
            first
        );
        std::fs::write(tree.join("a.txt"), "two\n").unwrap();
        let second = svc().checkpoint(&store(&data), &tree, "two").unwrap();

        let listed = svc().checkpoints(&store(&data), 10).unwrap();
        let shas: Vec<&str> = listed.iter().map(|c| c.sha.as_str()).collect();
        assert_eq!(shas, [second.as_str(), first.as_str()]);
        assert_eq!(svc().checkpoints(&store(&data), 1).unwrap().len(), 1);
    }

    #[test]
    fn a_restore_puts_the_files_back_leaves_ignored_ones_and_can_itself_be_undone() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree, data) = fixture();
        std::fs::write(tree.join("mine.txt"), "the person's own\n").unwrap();
        std::fs::write(tree.join("noise.log"), "ignored before\n").unwrap();
        let start = svc()
            .checkpoint(&store(&data), &tree, "Before a prompt")
            .unwrap();
        // What the agent then did.
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
        std::fs::write(tree.join("agent.txt"), "agent's file\n").unwrap();
        std::fs::remove_file(tree.join("mine.txt")).unwrap();
        std::fs::write(tree.join("noise.log"), "ignored after\n").unwrap();
        let before = project(&repo, &tree);

        let undo = svc()
            .restore_checkpoint(&store(&data), &tree, &start)
            .unwrap();

        assert_eq!(read(&tree, "a.txt").as_deref(), Some("base\n"));
        assert_eq!(
            read(&tree, "mine.txt").as_deref(),
            Some("the person's own\n")
        );
        assert_eq!(read(&tree, "agent.txt"), None);
        assert_eq!(read(&tree, "noise.log").as_deref(), Some("ignored after\n"));
        assert_eq!(
            project(&repo, &tree)[..4],
            before[..4],
            "the project was written"
        );

        // The restore's own checkpoint holds the agent's work, and restoring it is the undo.
        svc()
            .restore_checkpoint(&store(&data), &tree, &undo)
            .unwrap();
        assert_eq!(read(&tree, "a.txt").as_deref(), Some("agent\n"));
        assert_eq!(read(&tree, "agent.txt").as_deref(), Some("agent's file\n"));
        assert_eq!(read(&tree, "mine.txt"), None);
    }

    #[test]
    fn a_restore_never_writes_through_a_link_out_of_the_worktree() {
        if !have_git() {
            return;
        }
        let (_repo, _dir, tree, data) = fixture();
        std::fs::create_dir(tree.join("d")).unwrap();
        std::fs::write(tree.join("d/f.txt"), "inside\n").unwrap();
        let start = svc().checkpoint(&store(&data), &tree, "start").unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::fs::remove_dir_all(tree.join("d")).unwrap();
        std::os::unix::fs::symlink(outside.path(), tree.join("d")).unwrap();

        svc()
            .restore_checkpoint(&store(&data), &tree, &start)
            .unwrap();

        assert_eq!(
            std::fs::read_dir(outside.path()).unwrap().count(),
            0,
            "written outside"
        );
        assert!(!std::fs::symlink_metadata(tree.join("d"))
            .unwrap()
            .is_symlink());
        assert_eq!(read(&tree, "d/f.txt").as_deref(), Some("inside\n"));
    }

    #[test]
    fn a_restore_of_something_not_a_checkpoint_is_refused_and_changes_nothing() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree, data) = fixture();
        svc().checkpoint(&store(&data), &tree, "start").unwrap();
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
        let head = repo.read_git(&["rev-parse", "HEAD"]);

        let err = svc()
            .restore_checkpoint(&store(&data), &tree, &head)
            .unwrap_err();

        assert!(matches!(err, GitError::Refused(_)), "got {err:?}");
        assert_eq!(read(&tree, "a.txt").as_deref(), Some("agent\n"));
        assert_eq!(svc().checkpoints(&store(&data), 10).unwrap().len(), 1);
    }

    #[test]
    fn a_store_that_is_a_link_is_refused_before_anything_is_written() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree, data) = fixture();
        std::fs::create_dir(data.path().join("checkpoints")).unwrap();
        std::os::unix::fs::symlink(repo.path().join(".git"), store(&data)).unwrap();
        let before = project(&repo, &tree);

        let err = svc().checkpoint(&store(&data), &tree, "x").unwrap_err();

        assert!(matches!(err, GitError::Refused(_)), "got {err:?}");
        assert_eq!(project(&repo, &tree), before);
    }

    #[test]
    fn no_filter_or_line_ending_rule_changes_the_bytes_and_no_program_runs() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree, data) = fixture();
        let marker = data.path().join("ran");
        repo.git(&[
            "config",
            "filter.x.clean",
            &format!("touch {} && cat", marker.display()),
        ]);
        repo.git(&["config", "filter.x.smudge", "cat"]);
        std::fs::write(tree.join(".gitattributes"), "* text eol=crlf filter=x\n").unwrap();
        std::fs::write(tree.join("a.txt"), "one\ntwo\n").unwrap();
        let start = svc().checkpoint(&store(&data), &tree, "start").unwrap();
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();

        svc()
            .restore_checkpoint(&store(&data), &tree, &start)
            .unwrap();

        assert_eq!(std::fs::read(tree.join("a.txt")).unwrap(), b"one\ntwo\n");
        assert!(!marker.exists(), "a configured filter ran");
    }

    #[test]
    fn a_restore_refuses_rather_than_overwrite_an_ignored_file_no_checkpoint_holds() {
        // Review round 1, finding 1: `read-tree -m -u` overwrites ignored paths.
        if !have_git() {
            return;
        }
        let (repo, _dir, tree, data) = fixture();
        repo.write(".gitignore", "*.log\nlocal.txt\n");
        std::fs::write(tree.join(".gitignore"), "*.log\nlocal.txt\n").unwrap();
        std::fs::write(tree.join("local.txt"), "old\n").unwrap();
        git_in(&tree, &["add", "-f", "local.txt"]);
        let start = svc().checkpoint(&store(&data), &tree, "start").unwrap();
        git_in(&tree, &["rm", "-q", "--cached", "local.txt"]);
        std::fs::write(tree.join("local.txt"), "mine\n").unwrap();

        let err = svc()
            .restore_checkpoint(&store(&data), &tree, &start)
            .unwrap_err();

        assert!(err.to_string().contains("local.txt is in the way"), "{err}");
        assert_eq!(read(&tree, "local.txt").as_deref(), Some("mine\n"));
    }

    #[test]
    fn a_store_whose_configuration_or_layout_was_changed_is_refused() {
        // Review round 1, finding 2: a named hook in the store's configuration, or a
        // `commondir` naming another repository.
        if !have_git() {
            return;
        }
        let (repo, _dir, tree, data) = fixture();
        svc().checkpoint(&store(&data), &tree, "start").unwrap();
        let marker = data.path().join("ran");
        let config = store(&data).join("config");
        let clean = std::fs::read_to_string(&config).unwrap();
        std::fs::write(
            &config,
            format!(
                "{clean}[hook \"x\"]\n\tevent = reference-transaction\n\tcommand = touch {}\n",
                marker.display()
            ),
        )
        .unwrap();
        std::fs::write(tree.join("a.txt"), "changed\n").unwrap();

        let err = svc().checkpoint(&store(&data), &tree, "x").unwrap_err();
        assert!(err.to_string().contains("sets hook.x"), "{err}");
        assert!(!marker.exists());

        std::fs::write(&config, clean).unwrap();
        std::fs::write(
            store(&data).join("commondir"),
            repo.path().join(".git").display().to_string(),
        )
        .unwrap();
        let err = svc().checkpoints(&store(&data), 10).unwrap_err();
        assert!(err.to_string().contains("holds commondir"), "{err}");
    }

    #[test]
    fn a_failed_restore_names_the_checkpoint_that_undoes_it() {
        // Review round 1, finding 8.
        if !have_git() {
            return;
        }
        use std::os::unix::fs::PermissionsExt as _;
        let (_repo, _dir, tree, data) = fixture();
        std::fs::create_dir(tree.join("locked")).unwrap();
        std::fs::write(tree.join("locked/z.txt"), "z\n").unwrap();
        let start = svc().checkpoint(&store(&data), &tree, "start").unwrap();
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
        std::fs::write(tree.join("locked/z.txt"), "agent z\n").unwrap();
        let mode = |m| {
            std::fs::set_permissions(tree.join("locked"), std::fs::Permissions::from_mode(m))
                .unwrap()
        };
        mode(0o555);

        let err = svc().restore_checkpoint(&store(&data), &tree, &start);
        mode(0o755);
        let err = err.unwrap_err().to_string();

        let undo = svc().checkpoints(&store(&data), 1).unwrap().remove(0).sha;
        assert!(
            err.contains(&format!("Checkpoint {undo} holds the files")),
            "{err}"
        );
        svc()
            .restore_checkpoint(&store(&data), &tree, &undo)
            .unwrap();
        assert_eq!(read(&tree, "a.txt").as_deref(), Some("agent\n"));
        assert_eq!(read(&tree, "locked/z.txt").as_deref(), Some("agent z\n"));
    }

    #[test]
    fn the_store_is_the_owners_alone_and_a_restore_names_only_a_whole_id() {
        // Review round 1, findings 11 and 13.
        if !have_git() {
            return;
        }
        use std::os::unix::fs::PermissionsExt as _;
        let (_repo, _dir, tree, data) = fixture();
        let start = svc().checkpoint(&store(&data), &tree, "start").unwrap();
        let mode = std::fs::metadata(data.path().join("checkpoints"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o700);
        for sha in ["x", &start[..8], "HEAD", &format!("{start}^{{tree}}")] {
            let err = svc()
                .restore_checkpoint(&store(&data), &tree, sha)
                .unwrap_err();
            assert!(matches!(err, GitError::Refused(_)), "{sha}: {err:?}");
        }
    }

    #[test]
    fn the_users_own_attributes_file_changes_no_byte() {
        // Review round 1, finding 5: `GIT_ATTR_SOURCE` leaves `$XDG_CONFIG_HOME/git/attributes`.
        if !have_git() {
            return;
        }
        let (_repo, _dir, tree, data) = fixture();
        let xdg = tempfile::tempdir().unwrap();
        std::fs::create_dir(xdg.path().join("git")).unwrap();
        // Named for this test alone: the variable is the whole test process's.
        std::fs::write(
            xdg.path().join("git/attributes"),
            "xdgprobe.txt text eol=lf\n",
        )
        .unwrap();
        std::env::set_var("XDG_CONFIG_HOME", xdg.path());
        std::fs::write(tree.join("xdgprobe.txt"), "mine\r\n").unwrap();
        let start = svc().checkpoint(&store(&data), &tree, "start");
        std::env::remove_var("XDG_CONFIG_HOME");
        let start = start.unwrap();
        std::fs::write(tree.join("xdgprobe.txt"), "agent\n").unwrap();

        svc()
            .restore_checkpoint(&store(&data), &tree, &start)
            .unwrap();

        assert_eq!(
            std::fs::read(tree.join("xdgprobe.txt")).unwrap(),
            b"mine\r\n"
        );
    }
}
