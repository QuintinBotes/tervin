//! Checkpoints: a Thread worktree's files as a commit in a store of Tervin's own, and putting
//! them back (spec 017).
//!
//! **Nothing of the project's is written.** The store is a bare repository Tervin creates
//! outside the project, with no alternates, so objects, the index and the one ref go there;
//! the worktree's own `HEAD`, index, branches and stash are never touched. The only `git`
//! run against the project is a contained `ls-files`, which decides what a checkpoint holds:
//! every file git tracks there or would list as untracked, ignored ones excepted, so a
//! checkpoint holds exactly the files the person's own `git status` can see. A submodule is
//! asked the same question of its own; a repository only cloned inside is left alone.
//!
//! **No program runs.** The store's `git` reads no global or system configuration, takes
//! attributes from the empty tree, so no filter and no line-ending rule turns the bytes into
//! something else on the way in or out, and runs [`contained`], so no hook either.
//!
//! **A restore loses nothing.** It first takes a checkpoint of the worktree as it is, then
//! moves the files from that checkpoint to the chosen one with `git checkout
//! --no-overwrite-ignore`, on the store's own `HEAD`, which writes only inside the worktree,
//! never through a link, refuses before writing anything when a file changed since that
//! checkpoint or a file no checkpoint holds is in the way, and leaves every other alone. What was there before is the checkpoint the restore answers with.

use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::os::unix::ffi::OsStrExt as _;
use std::path::Path;
use std::time::Duration;

use serde::Serialize;

use crate::{contained, git, output_within, path_arg, GitError, GitService, Result, AS_STORED};

/// The one ref in a store: the newest checkpoint, each one's parent the one before it.
const CHAIN: &str = "refs/tervin/checkpoints";

/// git's empty tree, as the source of every attribute: no `filter`, `text` or `eol` applies.
const EMPTY_TREE: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/// Per `git`. A checkpoint is taken before a prompt goes out, so the person is waiting on it.
const LIMIT: Duration = Duration::from_secs(60);

/// The `.invalid` rule `merge_squash` follows, so a machine with no identity still records one.
pub(crate) const AUTHOR: [(&str, &str); 4] = [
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

/// How much one Thread's store may hold before Tervin stops adding to it by itself. An agent
/// that rewrites one large untracked file per command would otherwise fill the disk a copy at
/// a time; a source tree's checkpoints are megabytes, so this is only ever met by such files.
pub const STORE_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// How old a lock in a store is before it is a killed `git`'s: every `git` here is stopped at
/// [`LIMIT`], so one that is several times as old belongs to nothing that is running.
const STALE_LOCK: Duration = Duration::from_secs(5 * 60);

/// How a checkpoint taken after a command is named. A prompt's is never folded into one of
/// these, though the files are the same: the person looks for it by the prompt.
const AFTER: &str = "After ";

/// In a checkpoint's message, one line per submodule whose files it holds, in hex because a path
/// is bytes. An empty submodule leaves no file to tell it from one that was never looked at.
const COVERS: &str = "Covers: ";

/// The refs that say which commands a checkpoint was taken after.
const BLOCKS: &str = "refs/tervin/blocks/";

/// The checkpoint taken after one command finished.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BlockCheckpoint {
    pub block_id: String,
    pub sha: String,
    /// The files were exactly those of the commit checked out there.
    pub clean: bool,
    /// Nothing had changed since the checkpoint before, so it is that one again.
    pub unchanged: bool,
}

/// What [`GitService::capture`] recorded.
struct Captured {
    sha: String,
    tree: String,
    /// The submodules whose files it holds, an empty one's none included.
    submodules: Vec<Vec<u8>>,
    unchanged: bool,
}

/// What a checkpoint of a worktree holds.
#[derive(Default)]
struct Members {
    files: Vec<Vec<u8>>,
    submodules: Vec<Vec<u8>>,
}

impl GitService {
    /// Record `worktree`'s files in `store` under `label`, creating the store the first time.
    /// The answer is the checkpoint, which is the newest one again when nothing changed since.
    /// Refused, with no file stored, when the store would hold more than `room` bytes.
    pub fn checkpoint(
        &self,
        store: &Path,
        worktree: &Path,
        label: &str,
        room: u64,
    ) -> Result<String> {
        Ok(self
            .capture(store, worktree, label, Some(room), &|_| true, &|_| {
                String::new()
            })?
            .sha)
    }

    /// [`Self::checkpoint`], recorded as the one taken after each of `blocks` finished, and
    /// named by `command`, the last of them.
    pub fn checkpoint_after(
        &self,
        store: &Path,
        worktree: &Path,
        command: &str,
        blocks: &[String],
        room: u64,
    ) -> Result<Vec<BlockCheckpoint>> {
        if let Some(id) = blocks.iter().find(|id| {
            id.is_empty()
                || !id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        }) {
            return Err(GitError::Refused(format!("{id} cannot name a checkpoint.")));
        }
        let label = format!("{AFTER}{command}");
        // Equal ids are equal files. Unequal ones prove nothing (a filter, a submodule), and
        // then nothing is said.
        let is_head = |tree: &str| {
            self.run_bytes_within(
                worktree,
                &["rev-parse", "--verify", "--quiet", "HEAD^{tree}"],
                &[worktree],
                LIMIT,
            )
            .and_then(text)
            .is_ok_and(|head| head == tree)
        };
        let clean = std::cell::Cell::new(false);
        // With the checkpoint in one transaction, so there is never one no command is named by.
        let refs = |taken: &Captured| {
            clean.set(is_head(&taken.tree));
            let at = format!(
                "{BLOCKS}{}/{}",
                if taken.unchanged { "same" } else { "new" },
                if clean.get() { "clean" } else { "dirty" }
            );
            blocks
                .iter()
                .map(|id| format!("update {at}/{id} {}\n", taken.sha))
                .collect()
        };
        let taken = self.capture(store, worktree, &label, Some(room), &|_| true, &refs)?;
        let clean = clean.get();
        Ok(blocks
            .iter()
            .map(|id| BlockCheckpoint {
                block_id: id.clone(),
                sha: taken.sha.clone(),
                clean,
                unchanged: taken.unchanged,
            })
            .collect())
    }

    /// Every command a checkpoint in `store` was taken after, in no order.
    pub fn block_checkpoints(&self, store: &Path) -> Result<Vec<BlockCheckpoint>> {
        if !held(store)? {
            return Ok(Vec::new());
        }
        let args = [
            "for-each-ref",
            "--format=%(refname) %(objectname)",
            BLOCKS.trim_end_matches('/'),
        ];
        let raw = text(shadow(self, store, None, &args, None, &[])?)?;
        Ok(raw
            .lines()
            .filter_map(|line| {
                let (name, sha) = line.split_once(' ')?;
                let mut parts = name.strip_prefix(BLOCKS)?.split('/');
                let unchanged = parts.next()? == "same";
                let clean = parts.next()? == "clean";
                Some(BlockCheckpoint {
                    block_id: parts.next()?.to_string(),
                    sha: sha.to_string(),
                    clean,
                    unchanged,
                })
            })
            .collect())
    }

    /// What each of the checkpoints `shas` changed from the one before it, in git's own words ("2 files changed, 3 insertions(+)"). The first has nothing before it and is absent.
    pub fn checkpoint_changes(
        &self,
        store: &Path,
        shas: &[&str],
    ) -> Result<HashMap<String, String>> {
        if shas.is_empty() || !held(store)? {
            return Ok(HashMap::new());
        }
        let mut args = vec![
            "log",
            "--no-walk",
            "--no-show-signature",
            "--no-renames",
            "--shortstat",
            "--format=%x00%H %P",
        ];
        args.extend(shas);
        args.push("--");
        let raw = text(shadow(self, store, None, &args, None, &[])?)?;
        Ok(raw
            .split('\0')
            .filter_map(|entry| {
                let (ids, stat) = entry.split_once('\n')?;
                let (sha, parent) = ids.split_once(' ')?;
                let stat = stat.trim();
                (!parent.is_empty() && !stat.is_empty())
                    .then(|| (sha.to_string(), stat.to_string()))
            })
            .collect())
    }

    /// The files a checkpoint of `worktree` holds: what git tracks there or lists as untracked,
    /// ignored ones excepted, and the same of each submodule `wants` says yes to.
    fn members(&self, worktree: &Path, wants: &dyn Fn(&[u8]) -> bool) -> Result<Members> {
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
        let mut links = HashMap::new();
        let mut gitlinks: Option<HashSet<Vec<u8>>> = None;
        let mut members = Members::default();
        for path in records(&listed) {
            // A repository only cloned inside: its files are its own git's, and are left alone.
            // And a tracked file whose directory is now a link is gone from here: what is
            // through the link is somewhere else.
            let parent = Path::new(OsStr::from_bytes(path)).parent();
            if path.ends_with(b"/") || parent.is_some_and(|p| linked(worktree, p, &mut links)) {
                continue;
            }
            if !is_dir(worktree, path) {
                members.files.push(path.to_vec());
                continue;
            }
            // Only where the project says so: a tracked file replaced by a clone is not one.
            if gitlinks.is_none() {
                gitlinks = Some(self.gitlinks(worktree)?);
            }
            if !gitlinks.as_ref().is_some_and(|all| all.contains(path)) {
                continue;
            }
            // A submodule. Without a `.git` of its own, git there would answer for the project.
            let sub = worktree.join(OsStr::from_bytes(path));
            if !wants(path) || std::fs::symlink_metadata(sub.join(".git")).is_err() {
                continue;
            }
            let inside = |p: &[u8]| [path, b"/", p].concat();
            match self.members(&sub, &|p| wants(&inside(p))) {
                Ok(found) => {
                    members.files.extend(found.files.iter().map(|p| inside(p)));
                    let nested = found.submodules.iter().map(|p| inside(p));
                    members.submodules.extend(nested);
                    members.submodules.push(path.to_vec());
                }
                // Its own repository is gone, so nothing can say which files are ignored.
                Err(GitError::NotARepository(_)) => {}
                Err(e) => return Err(e),
            }
        }
        Ok(members)
    }

    /// The submodules the project's own index names in `worktree`.
    fn gitlinks(&self, worktree: &Path) -> Result<HashSet<Vec<u8>>> {
        let staged =
            self.run_bytes_within(worktree, &["ls-files", "-z", "--stage"], &[worktree], LIMIT)?;
        Ok(records(&staged)
            .filter(|entry| entry.starts_with(b"160000 "))
            .filter_map(|entry| Some(entry.splitn(2, |b| *b == b'\t').nth(1)?.to_vec()))
            .collect())
    }

    /// `refs` answers with more lines for the `update-ref` that moves the chain.
    fn capture(
        &self,
        store: &Path,
        worktree: &Path,
        label: &str,
        room: Option<u64>,
        submodule: &dyn Fn(&[u8]) -> bool,
        refs: &dyn Fn(&Captured) -> String,
    ) -> Result<Captured> {
        // Read first, so a directory that is no repository leaves no store behind.
        let Members {
            files: members,
            mut submodules,
        } = self.members(worktree, submodule)?;
        submodules.sort();
        let covers: Vec<String> = submodules.iter().map(|p| covers(p)).collect();
        let covers = covers.join("\n");
        open_store(store)?;
        let wanted: Vec<&[u8]> = members.iter().map(Vec::as_slice).collect();
        let keep: HashSet<&[u8]> = wanted.iter().copied().collect();
        let had = shadow(self, store, Some(worktree), &["ls-files", "-z"], None, &[])?;
        if let Some(room) = room {
            within(self, store, worktree, &had, &keep, room)?;
        }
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

        let update = |taken: Captured, chain: String| -> Result<Captured> {
            let lines = chain + &refs(&taken);
            if !lines.is_empty() {
                let args = ["update-ref", "--no-deref", "--stdin"];
                shadow(self, store, None, &args, Some(lines.as_bytes()), &[])?;
            }
            Ok(taken)
        };
        let newest = newest(self, store)?;
        if let Some(newest) = &newest {
            if newest.tree == tree
                && newest.covers == covers
                && (label.starts_with(AFTER) || !newest.label.starts_with(AFTER))
            {
                let taken = Captured {
                    sha: newest.sha.clone(),
                    tree,
                    submodules,
                    unchanged: true,
                };
                return update(taken, String::new());
            }
        }
        let parent = newest.as_ref().map(|newest| newest.sha.as_str());
        let mut args = vec!["commit-tree", "--no-gpg-sign", &tree, "-m", label];
        if !covers.is_empty() {
            args.extend(["-m", &covers]);
        }
        if let Some(parent) = parent {
            args.extend(["-p", parent]);
        }
        let commit = text(shadow(self, store, None, &args, None, &AUTHOR)?)?;
        // Moved only from the value just read, and never through a symbolic ref.
        let was = parent.map_or_else(|| "0".repeat(commit.len()), str::to_string);
        let chain = format!("update {CHAIN} {commit} {was}\n");
        let taken = Captured {
            sha: commit,
            tree,
            submodules,
            unchanged: false,
        };
        update(taken, chain)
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
    /// checkpoint taken of them first, which a restore of it puts back. `writing` is called once
    /// nothing is left to refuse it but `git`, just before the first file is written.
    pub fn restore_checkpoint(
        &self,
        store: &Path,
        worktree: &Path,
        sha: &str,
        writing: &dyn Fn(),
    ) -> Result<String> {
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
        // A submodule this checkpoint did not look at (it was added since, or the checkpoint is
        // older than Tervin capturing them) is left out of both sides, so its files stay.
        let args = ["ls-tree", "-r", "-z", "--name-only", "--full-tree", sha];
        let target = shadow(self, store, None, &args, None, &[])?;
        let args = [
            "log",
            "--no-walk",
            "--no-show-signature",
            "--format=%b",
            sha,
        ];
        let covered = text(shadow(self, store, None, &args, None, &[])?)?;
        let holds = |sub: &[u8]| {
            covered.lines().any(|line| line == covers(sub))
                || records(&target).any(|p| {
                    p.strip_prefix(sub)
                        .is_some_and(|rest| rest.starts_with(b"/"))
                })
        };
        // No limit on its size: refusing it would refuse the restore the person asked for.
        let label = format!("Before restoring {short}");
        let taken = self.capture(store, worktree, &label, None, &holds, &|_| String::new())?;
        let before = taken.sha;
        if before == sha {
            return Ok(before);
        }
        let kept = |e: GitError| {
            GitError::Refused(format!(
                "{e} Checkpoint {before} holds the files as they were before this restore, and \
                 restoring it puts them back."
            ))
        };
        let blocked = in_the_way(self, store, worktree, &before, sha, &taken.submodules);
        if let Some(path) = blocked.map_err(kept)? {
            return Err(GitError::Refused(format!(
                "Nothing was restored: {path} is in the way, and no checkpoint holds it. Move it, \
                 then restore again."
            )));
        }
        let args = ["update-ref", "--no-deref", "HEAD", &before];
        shadow(self, store, None, &args, None, &[]).map_err(kept)?;
        writing();
        // `checkout` and not `read-tree`, which overwrites an ignored file: one saved since the
        // question above was asked is in no checkpoint either.
        let args = [
            "checkout",
            "--quiet",
            "--no-overwrite-ignore",
            "--detach",
            sha,
            "--",
        ];
        shadow(self, store, Some(worktree), &args, None, &[]).map_err(kept)?;
        // It exits 0 having failed to write a file, so what is there now is asked.
        let args = ["ls-files", "-z", "--modified"];
        let missed = shadow(self, store, Some(worktree), &args, None, &[]).map_err(kept)?;
        if let Some(path) = records(&missed).next() {
            return Err(kept(GitError::Refused(format!(
                "Not every file was put back: {} could not be written.",
                String::from_utf8_lossy(path)
            ))));
        }
        Ok(before)
    }
}

/// Refuse a checkpoint that would leave `store` holding more than `room` bytes. The files are
/// counted at their size on disk and the store at its own, which is compressed, so this
/// refuses early rather than late. A checkpoint of no new content is never refused; the ref it
/// adds is a few bytes per command.
fn within(
    service: &GitService,
    store: &Path,
    worktree: &Path,
    had: &[u8],
    wanted: &HashSet<&[u8]>,
    room: u64,
) -> Result<()> {
    let known: HashSet<&[u8]> = records(had).collect();
    let args = ["ls-files", "-z", "--modified"];
    let changed = shadow(service, store, Some(worktree), &args, None, &[])?;
    let size = |path: &[u8]| {
        std::fs::symlink_metadata(worktree.join(OsStr::from_bytes(path))).map_or(0, |m| m.len())
    };
    let new: Vec<(u64, &[u8])> = wanted
        .iter()
        .copied()
        .filter(|p| !known.contains(p))
        .chain(records(&changed).filter(|p| wanted.contains(p)))
        .map(|p| (size(p), p))
        .collect();
    let adding: u64 = new.iter().map(|(bytes, _)| bytes).sum();
    let Some((_, largest)) = new.iter().max() else {
        return Ok(());
    };
    let counted = text(shadow(
        service,
        store,
        None,
        &["count-objects", "-v"],
        None,
        &[],
    )?)?;
    let kept: u64 = counted
        .lines()
        .filter_map(|line| line.split_once(": "))
        .filter(|(name, _)| matches!(*name, "size" | "size-pack"))
        .filter_map(|(_, kib)| kib.parse::<u64>().ok())
        .sum::<u64>()
        * 1024;
    if kept.saturating_add(adding) <= room {
        return Ok(());
    }
    let mb = |bytes: u64| bytes.div_ceil(1024 * 1024);
    Err(GitError::Refused(format!(
        "it would add {} MB to the {} MB already kept for this copy of the repo, and Tervin stops \
         at {} MB. The largest file is {}.",
        mb(adding),
        mb(kept),
        mb(room),
        String::from_utf8_lossy(largest)
    )))
}

/// What is on disk where `sha` would write and in no checkpoint: an ignored file or link, a
/// directory holding one, or a repository of its own that is none of `submodules`.
/// Everything else on disk in the way is in `before`, so the restore can be undone.
fn in_the_way(
    service: &GitService,
    store: &Path,
    worktree: &Path,
    before: &str,
    sha: &str,
    submodules: &[Vec<u8>],
) -> Result<Option<String>> {
    let names = |rev: &str| -> Result<Vec<u8>> {
        let args = ["ls-tree", "-r", "-z", "--name-only", "--full-tree", rev];
        shadow(service, store, None, &args, None, &[])
    };
    let (had, wanted) = (names(before)?, names(sha)?);
    let had: HashSet<&[u8]> = records(&had).collect();
    let mut links = HashMap::new();
    for path in records(&wanted).filter(|p| !had.contains(p)) {
        let path = Path::new(OsStr::from_bytes(path));
        for (depth, part) in path
            .ancestors()
            .filter(|a| !a.as_os_str().is_empty())
            .enumerate()
        {
            // What a link leads to is not in the worktree; the link itself is asked about.
            if part
                .parent()
                .is_some_and(|up| linked(worktree, up, &mut links))
            {
                continue;
            }
            let Ok(found) = std::fs::symlink_metadata(worktree.join(part)) else {
                continue;
            };
            let name = part.as_os_str().as_bytes();
            let blocked = if !found.is_dir() {
                (!had.contains(name)).then(|| part.to_path_buf())
            } else if depth == 0 {
                unheld(worktree, part, &had)?
            } else {
                let own = std::fs::symlink_metadata(worktree.join(part).join(".git")).is_ok();
                (own && !submodules.iter().any(|s| s == name)).then(|| part.to_path_buf())
            };
            if let Some(blocked) = blocked {
                return Ok(Some(blocked.display().to_string()));
            }
        }
    }
    Ok(None)
}

/// A file under the directory `dir` that is not in `had`, where there is one.
fn unheld(worktree: &Path, dir: &Path, had: &HashSet<&[u8]>) -> Result<Option<std::path::PathBuf>> {
    for entry in std::fs::read_dir(worktree.join(dir))? {
        let entry = entry?;
        let path = dir.join(entry.file_name());
        let found = if entry.file_type()?.is_dir() {
            unheld(worktree, &path, had)?
        } else {
            (!had.contains(path.as_os_str().as_bytes())).then_some(path)
        };
        if found.is_some() {
            return Ok(found);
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
    let mut list = git(store);
    list.env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(["config", "--no-includes", "--name-only", "--list", "--file"])
        .arg(store.join("config"));
    let out = output_within(store, list, None, LIMIT)?;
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
        // A `git` killed while it held one would otherwise end this Thread's checkpoints.
        for lock in ["index.lock", "refs/tervin/checkpoints.lock"] {
            let lock = store.join(lock);
            let stale = std::fs::symlink_metadata(&lock)
                .and_then(|m| m.modified())
                .is_ok_and(|at| at.elapsed().is_ok_and(|age| age > STALE_LOCK));
            if stale {
                std::fs::remove_file(&lock)?;
            }
        }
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
    let mut init = git(parent);
    init.env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(["init", "--bare", "--quiet", "--template="])
        .arg(path_arg(store)?);
    crate::check_write(&["init"], output_within(parent, init, None, LIMIT)?)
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

struct Newest {
    sha: String,
    tree: String,
    label: String,
    covers: String,
}

fn newest(service: &GitService, store: &Path) -> Result<Option<Newest>> {
    let args = [
        "for-each-ref",
        "--format=%(objectname) %(tree) %(contents:subject)%0a%(contents:body)",
        CHAIN,
    ];
    let raw = text(shadow(service, store, None, &args, None, &[])?)?;
    let (first, covers) = raw.split_once('\n').unwrap_or((&raw, ""));
    let mut fields = first.splitn(3, ' ').map(str::to_string);
    Ok(match (fields.next(), fields.next(), fields.next()) {
        (Some(sha), Some(tree), label) => Some(Newest {
            sha,
            tree,
            label: label.unwrap_or_default(),
            covers: covers.trim().to_string(),
        }),
        _ => None,
    })
}

/// The line of a checkpoint's message that says it holds the files of `submodule`.
fn covers(submodule: &[u8]) -> String {
    let hex: String = submodule.iter().map(|b| format!("{b:02x}")).collect();
    format!("{COVERS}{hex}")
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

/// Whether `dir`, or a directory above it, is a link. `known` holds what was already asked.
fn linked<'a>(worktree: &Path, dir: &'a Path, known: &mut HashMap<&'a Path, bool>) -> bool {
    if dir.as_os_str().is_empty() {
        return false;
    }
    if let Some(answer) = known.get(dir) {
        return *answer;
    }
    let answer = dir.parent().is_some_and(|up| linked(worktree, up, known))
        || std::fs::symlink_metadata(worktree.join(dir)).is_ok_and(|m| m.is_symlink());
    known.insert(dir, answer);
    answer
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
            .checkpoint(&store(&data), &tree, "Before a prompt", STORE_BYTES)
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
        let first = svc()
            .checkpoint(&store(&data), &tree, "one", STORE_BYTES)
            .unwrap();
        assert_eq!(
            svc()
                .checkpoint(&store(&data), &tree, "again", STORE_BYTES)
                .unwrap(),
            first
        );
        std::fs::write(tree.join("a.txt"), "two\n").unwrap();
        let second = svc()
            .checkpoint(&store(&data), &tree, "two", STORE_BYTES)
            .unwrap();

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
            .checkpoint(&store(&data), &tree, "Before a prompt", STORE_BYTES)
            .unwrap();
        // What the agent then did.
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
        std::fs::write(tree.join("agent.txt"), "agent's file\n").unwrap();
        std::fs::remove_file(tree.join("mine.txt")).unwrap();
        std::fs::write(tree.join("noise.log"), "ignored after\n").unwrap();
        let before = project(&repo, &tree);

        let undo = svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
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
            .restore_checkpoint(&store(&data), &tree, &undo, &|| {})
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
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::fs::remove_dir_all(tree.join("d")).unwrap();
        std::os::unix::fs::symlink(outside.path(), tree.join("d")).unwrap();

        svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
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
        svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
        let head = repo.read_git(&["rev-parse", "HEAD"]);

        let err = svc()
            .restore_checkpoint(&store(&data), &tree, &head, &|| {})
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

        let err = svc()
            .checkpoint(&store(&data), &tree, "x", STORE_BYTES)
            .unwrap_err();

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
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();

        svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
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
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        git_in(&tree, &["rm", "-q", "--cached", "local.txt"]);
        std::fs::write(tree.join("local.txt"), "mine\n").unwrap();

        let err = svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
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
        svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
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

        let err = svc()
            .checkpoint(&store(&data), &tree, "x", STORE_BYTES)
            .unwrap_err();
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
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
        std::fs::write(tree.join("locked/z.txt"), "agent z\n").unwrap();
        let mode = |m| {
            std::fs::set_permissions(tree.join("locked"), std::fs::Permissions::from_mode(m))
                .unwrap()
        };
        mode(0o555);

        let err = svc().restore_checkpoint(&store(&data), &tree, &start, &|| {});
        mode(0o755);
        let err = err.unwrap_err().to_string();

        let undo = svc().checkpoints(&store(&data), 1).unwrap().remove(0).sha;
        assert!(
            err.contains(&format!("Checkpoint {undo} holds the files")),
            "{err}"
        );
        svc()
            .restore_checkpoint(&store(&data), &tree, &undo, &|| {})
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
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        let mode = std::fs::metadata(data.path().join("checkpoints"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o700);
        for sha in ["x", &start[..8], "HEAD", &format!("{start}^{{tree}}")] {
            let err = svc()
                .restore_checkpoint(&store(&data), &tree, sha, &|| {})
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
        let start = svc().checkpoint(&store(&data), &tree, "start", STORE_BYTES);
        std::env::remove_var("XDG_CONFIG_HOME");
        let start = start.unwrap();
        std::fs::write(tree.join("xdgprobe.txt"), "agent\n").unwrap();

        svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
            .unwrap();

        assert_eq!(
            std::fs::read(tree.join("xdgprobe.txt")).unwrap(),
            b"mine\r\n"
        );
    }

    /// A submodule `lib` in the project, checked out in the agent's worktree.
    fn with_submodule() -> (
        TempRepo,
        TempRepo,
        tempfile::TempDir,
        std::path::PathBuf,
        tempfile::TempDir,
    ) {
        let library = TempRepo::new();
        library.write(".gitignore", "*.o\n");
        library.commit_file("lib.c", "one\n", "lib");
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        let from = library.path().to_str().unwrap();
        let allow = "protocol.file.allow=always";
        repo.git(&["-c", allow, "submodule", "--quiet", "add", from, "lib"]);
        repo.git(&["commit", "-qm", "add lib"]);
        let (dir, tree) = agent_worktree(&repo);
        let args = ["-c", allow, "submodule", "--quiet", "update", "--init"];
        git_in(&tree, &args);
        (library, repo, dir, tree, tempfile::tempdir().unwrap())
    }

    #[test]
    fn a_submodules_uncommitted_and_untracked_files_are_put_back_too() {
        if !have_git() {
            return;
        }
        let (_library, _repo, _dir, tree, data) = with_submodule();
        std::fs::write(tree.join("lib/lib.c"), "uncommitted\n").unwrap();
        std::fs::write(tree.join("lib/mine.c"), "untracked\n").unwrap();
        std::fs::write(tree.join("lib/x.o"), "ignored there\n").unwrap();
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        assert!(!files(&store(&data), &start).contains(&"lib/x.o".to_string()));
        std::fs::write(tree.join("lib/lib.c"), "agent\n").unwrap();
        std::fs::remove_file(tree.join("lib/mine.c")).unwrap();
        let head = std::fs::read(tree.join("lib/.git")).unwrap();

        let undo = svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
            .unwrap();

        assert_eq!(read(&tree, "lib/lib.c").as_deref(), Some("uncommitted\n"));
        assert_eq!(read(&tree, "lib/mine.c").as_deref(), Some("untracked\n"));
        assert_eq!(read(&tree, "lib/x.o").as_deref(), Some("ignored there\n"));
        assert_eq!(std::fs::read(tree.join("lib/.git")).unwrap(), head);
        svc()
            .restore_checkpoint(&store(&data), &tree, &undo, &|| {})
            .unwrap();
        assert_eq!(read(&tree, "lib/lib.c").as_deref(), Some("agent\n"));
        assert_eq!(read(&tree, "lib/mine.c"), None);
    }

    #[test]
    fn a_checkpoint_from_before_a_submodule_was_checked_out_leaves_its_files_alone() {
        if !have_git() {
            return;
        }
        let (_library, _repo, _dir, tree, data) = with_submodule();
        git_in(&tree, &["submodule", "--quiet", "deinit", "-f", "lib"]);
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        let args = ["-c", "protocol.file.allow=always", "submodule", "--quiet"];
        git_in(&tree, &[&args[..], &["update", "--init"]].concat());
        std::fs::write(tree.join("lib/mine.c"), "untracked\n").unwrap();
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();

        svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
            .unwrap();

        assert_eq!(read(&tree, "a.txt").as_deref(), Some("base\n"));
        assert_eq!(read(&tree, "lib/lib.c").as_deref(), Some("one\n"));
        assert_eq!(read(&tree, "lib/mine.c").as_deref(), Some("untracked\n"));
    }

    #[test]
    fn a_checkpoint_past_the_limit_writes_nothing_and_a_restore_is_never_refused_for_size() {
        if !have_git() {
            return;
        }
        let (_repo, _dir, tree, data) = fixture();
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        std::fs::write(tree.join("big.bin"), vec![7u8; 3 << 20]).unwrap();
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
        let limit = 1 << 20;

        let err = svc()
            .checkpoint(&store(&data), &tree, "over", limit)
            .unwrap_err()
            .to_string();

        assert!(err.contains("stops at 1 MB"), "{err}");
        assert!(err.contains("The largest file is big.bin."), "{err}");
        assert_eq!(svc().checkpoints(&store(&data), 10).unwrap().len(), 1);
        // The untracked file no checkpoint could be taken of is kept by the restore's own.
        let undo = svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
            .unwrap();
        assert_eq!(read(&tree, "a.txt").as_deref(), Some("base\n"));
        assert_eq!(read(&tree, "big.bin"), None);
        svc()
            .restore_checkpoint(&store(&data), &tree, &undo, &|| {})
            .unwrap();
        assert_eq!(
            std::fs::read(tree.join("big.bin")).unwrap(),
            vec![7u8; 3 << 20]
        );
        // Nothing new to keep is never over: the checkpoint is the one already there.
        svc().checkpoint(&store(&data), &tree, "same", 0).unwrap();
    }

    #[test]
    fn a_commands_checkpoint_says_clean_only_for_heads_own_files_and_unchanged_only_when_it_is() {
        if !have_git() {
            return;
        }
        let (repo, _dir, tree, data) = fixture();
        let after = |ids: &[&str]| {
            let ids: Vec<String> = ids.iter().map(|id| id.to_string()).collect();
            svc()
                .checkpoint_after(&store(&data), &tree, "“x”", &ids, STORE_BYTES)
                .unwrap()
        };
        let first = after(&["blk_1"]).remove(0);
        assert!(first.clean && !first.unchanged, "{first:?}");
        std::fs::write(tree.join("a.txt"), "edited\n").unwrap();
        std::fs::write(tree.join("new.txt"), "untracked\n").unwrap();
        let before = project(&repo, &tree);
        // Two that finished before one capture share it.
        let both = after(&["blk_2", "blk_3"]);
        assert_eq!(both[0].sha, both[1].sha);
        assert!(!both[0].clean && !both[0].unchanged, "{both:?}");
        let same = after(&["blk_4"]).remove(0);
        assert!(!same.clean && same.unchanged && same.sha == both[0].sha);
        assert_eq!(project(&repo, &tree), before, "the project was written");
        // A commit changes no file, and the files are then the commit's.
        git_in(&tree, &["add", "-A"]);
        git_in(&tree, &["commit", "-qm", "agent"]);
        let committed = after(&["blk_5"]).remove(0);
        assert!(committed.clean && committed.unchanged, "{committed:?}");

        let mut read = svc().block_checkpoints(&store(&data)).unwrap();
        read.sort_by(|a, b| a.block_id.cmp(&b.block_id));
        let mut wrote = vec![first.clone()];
        wrote.extend(both.clone());
        wrote.extend([same, committed]);
        assert_eq!(read, wrote);
        let changes = svc()
            .checkpoint_changes(&store(&data), &[&first.sha, &both[0].sha])
            .unwrap();
        assert_eq!(changes.get(&first.sha), None, "nothing came before it");
        assert_eq!(
            changes.get(&both[0].sha).map(String::as_str),
            Some("2 files changed, 2 insertions(+), 1 deletion(-)")
        );
        // The next prompt is listed by its own name, though no file changed since.
        svc()
            .checkpoint(&store(&data), &tree, "Before “go”", STORE_BYTES)
            .unwrap();
        let labels: Vec<String> = svc()
            .checkpoints(&store(&data), 10)
            .unwrap()
            .into_iter()
            .map(|c| c.label)
            .collect();
        assert_eq!(labels, ["Before “go”", "After “x”", "After “x”"]);
        // Restoring a command's checkpoint is restoring any other.
        svc()
            .restore_checkpoint(&store(&data), &tree, &first.sha, &|| {})
            .unwrap();
        assert_eq!(self::read(&tree, "a.txt").as_deref(), Some("base\n"));

        let odd = ["../../heads/x".to_string()];
        let err = svc()
            .checkpoint_after(&store(&data), &tree, "x", &odd, STORE_BYTES)
            .unwrap_err();
        assert!(matches!(err, GitError::Refused(_)), "got {err:?}");
    }

    #[test]
    fn a_tracked_directory_replaced_by_a_link_is_still_checkpointed_and_put_back() {
        if !have_git() {
            return;
        }
        let (_repo, _dir, tree, data) = fixture();
        std::fs::create_dir(tree.join("d")).unwrap();
        std::fs::write(tree.join("d/f.txt"), "inside\n").unwrap();
        git_in(&tree, &["add", "d"]);
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("f.txt"), "elsewhere\n").unwrap();
        std::fs::remove_dir_all(tree.join("d")).unwrap();
        std::os::unix::fs::symlink(outside.path(), tree.join("d")).unwrap();

        let linked = svc()
            .checkpoint(&store(&data), &tree, "linked", STORE_BYTES)
            .unwrap();
        assert!(files(&store(&data), &linked).contains(&"d".to_string()));
        let undo = svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
            .unwrap();

        assert_eq!(read(&tree, "d/f.txt").as_deref(), Some("inside\n"));
        assert_eq!(
            std::fs::read_to_string(outside.path().join("f.txt")).unwrap(),
            "elsewhere\n"
        );
        // And back: the directory goes for the link, but not with a file nothing holds.
        std::fs::write(tree.join("d/noise.log"), "ignored\n").unwrap();
        let err = svc()
            .restore_checkpoint(&store(&data), &tree, &undo, &|| {})
            .unwrap_err();
        assert!(
            err.to_string().contains("d/noise.log is in the way"),
            "{err}"
        );
        std::fs::remove_file(tree.join("d/noise.log")).unwrap();
        svc()
            .restore_checkpoint(&store(&data), &tree, &undo, &|| {})
            .unwrap();
        assert!(std::fs::symlink_metadata(tree.join("d"))
            .unwrap()
            .is_symlink());
    }

    #[test]
    fn a_file_saved_while_a_restore_is_starting_is_not_overwritten() {
        if !have_git() {
            return;
        }
        let (_repo, _dir, tree, data) = fixture();
        std::fs::write(tree.join(".gitignore"), "*.log\nlocal.txt\n").unwrap();
        std::fs::write(tree.join("local.txt"), "old\n").unwrap();
        git_in(&tree, &["add", "-f", "local.txt"]);
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        git_in(&tree, &["rm", "-q", "-f", "--cached", "local.txt"]);
        std::fs::remove_file(tree.join("local.txt")).unwrap();

        // After the question what is in the way was asked, and before anything is written.
        let save = || std::fs::write(tree.join("local.txt"), "mine\n").unwrap();
        svc()
            .restore_checkpoint(&store(&data), &tree, &start, &save)
            .unwrap_err();

        assert_eq!(read(&tree, "local.txt").as_deref(), Some("mine\n"));
    }

    #[test]
    fn an_empty_submodule_is_put_back_empty() {
        if !have_git() {
            return;
        }
        let (_library, _repo, _dir, tree, data) = with_submodule();
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        std::fs::remove_file(tree.join("lib/lib.c")).unwrap();
        std::fs::remove_file(tree.join("lib/.gitignore")).unwrap();

        let undo = svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
            .unwrap();
        assert_eq!(read(&tree, "lib/lib.c").as_deref(), Some("one\n"));
        svc()
            .restore_checkpoint(&store(&data), &tree, &undo, &|| {})
            .unwrap();

        assert_eq!(read(&tree, "lib/lib.c"), None);
        assert!(tree.join("lib/.git").exists());
    }

    #[test]
    fn a_clone_where_a_tracked_file_was_is_neither_read_nor_written() {
        if !have_git() {
            return;
        }
        let (_repo, _dir, tree, data) = fixture();
        let clone = |at: &str| {
            std::fs::create_dir(tree.join(at)).unwrap();
            git_in(&tree.join(at), &["init", "-q"]);
            std::fs::write(tree.join(at).join("theirs.txt"), "theirs\n").unwrap();
        };
        std::fs::create_dir(tree.join("vendor")).unwrap();
        std::fs::write(tree.join("vendor/old.txt"), "old\n").unwrap();
        let start = svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        // The project's index still names this one, as a file.
        std::fs::remove_file(tree.join("old.txt")).unwrap();
        clone("old.txt");
        let taken = svc()
            .checkpoint(&store(&data), &tree, "cloned", STORE_BYTES)
            .unwrap();
        assert!(!files(&store(&data), &taken)
            .iter()
            .any(|f| f.starts_with("old.txt")));
        std::fs::remove_dir_all(tree.join("old.txt")).unwrap();
        std::fs::remove_dir_all(tree.join("vendor")).unwrap();
        clone("vendor");

        let err = svc()
            .restore_checkpoint(&store(&data), &tree, &start, &|| {})
            .unwrap_err();

        assert!(err.to_string().contains("vendor is in the way"), "{err}");
        assert_eq!(read(&tree, "vendor/old.txt"), None);
        assert_eq!(
            read(&tree, "vendor/theirs.txt").as_deref(),
            Some("theirs\n")
        );
    }

    #[test]
    fn a_checkpoint_its_command_cannot_be_recorded_with_is_not_kept() {
        if !have_git() {
            return;
        }
        use std::os::unix::fs::PermissionsExt as _;
        let (_repo, _dir, tree, data) = fixture();
        let after = |id: &str| {
            svc().checkpoint_after(&store(&data), &tree, "x", &[id.to_string()], STORE_BYTES)
        };
        after("blk_1").unwrap();
        std::fs::write(tree.join("a.txt"), "changed\n").unwrap();
        let names = store(&data).join("refs/tervin/blocks/new");
        let mode =
            |m| std::fs::set_permissions(&names, std::fs::Permissions::from_mode(m)).unwrap();
        mode(0o555);
        let refused = after("blk_2");
        mode(0o755);

        refused.unwrap_err();
        assert_eq!(svc().checkpoints(&store(&data), 10).unwrap().len(), 1);
    }

    #[test]
    fn a_full_store_takes_no_more_files_however_small() {
        if !have_git() {
            return;
        }
        let (_repo, _dir, tree, data) = fixture();
        svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        std::fs::write(tree.join("empty"), "").unwrap();
        svc()
            .checkpoint(&store(&data), &tree, "more", 0)
            .unwrap_err();
    }

    #[test]
    fn a_lock_a_killed_git_left_ends_no_checkpoint_and_a_fresh_one_is_respected() {
        if !have_git() {
            return;
        }
        let (_repo, _dir, tree, data) = fixture();
        svc()
            .checkpoint(&store(&data), &tree, "start", STORE_BYTES)
            .unwrap();
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
        let lock = std::fs::File::create(store(&data).join("index.lock")).unwrap();
        svc()
            .checkpoint(&store(&data), &tree, "held", STORE_BYTES)
            .unwrap_err();

        lock.set_modified(std::time::SystemTime::now() - STALE_LOCK * 2)
            .unwrap();
        svc()
            .checkpoint(&store(&data), &tree, "after", STORE_BYTES)
            .unwrap();
        assert_eq!(svc().checkpoints(&store(&data), 10).unwrap().len(), 2);
    }

    /// `TERVIN_MEASURE_CHECKPOINT=1 cargo test -p git-service --release measure_ -- --nocapture`,
    /// for the row in docs/PERFORMANCE.md.
    #[test]
    fn measure_a_checkpoint_of_this_repository() {
        if std::env::var_os("TERVIN_MEASURE_CHECKPOINT").is_none() {
            return;
        }
        let tree = Path::new(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .nth(2)
            .unwrap();
        let data = tempfile::tempdir().unwrap();
        for (n, label) in ["first", "unchanged", "unchanged again"].iter().enumerate() {
            let began = std::time::Instant::now();
            svc()
                .checkpoint_after(
                    &store(&data),
                    tree,
                    label,
                    &[format!("blk_{n}")],
                    STORE_BYTES,
                )
                .unwrap();
            println!("{label}: {:?}", began.elapsed());
        }
    }
}
