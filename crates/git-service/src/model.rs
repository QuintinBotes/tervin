//! Git types shared by the review workspace and the status rail.

use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Whether a change is staged, unstaged, or untracked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StageState {
    Staged,
    Unstaged,
    /// Both an index change and a further worktree change exist for one path.
    Both,
    Untracked,
    Ignored,
    /// A merge conflict: the path needs resolution before anything else.
    Conflicted,
}

/// What happened to a path.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChangeKind {
    Added,
    Modified,
    Deleted,
    Renamed,
    Copied,
    TypeChanged,
    Untracked,
    Unmerged,
}

impl ChangeKind {
    fn from_code(c: char) -> Self {
        match c {
            'A' => Self::Added,
            'M' => Self::Modified,
            'D' => Self::Deleted,
            'R' => Self::Renamed,
            'C' => Self::Copied,
            'T' => Self::TypeChanged,
            'U' => Self::Unmerged,
            _ => Self::Modified,
        }
    }

    /// Single-letter marker for the changed-file tree.
    pub fn marker(&self) -> &'static str {
        match self {
            Self::Added => "A",
            Self::Modified => "M",
            Self::Deleted => "D",
            Self::Renamed => "R",
            Self::Copied => "C",
            Self::TypeChanged => "T",
            Self::Untracked => "?",
            Self::Unmerged => "!",
        }
    }
}

/// One changed path.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileStatus {
    pub path: String,
    /// Set for renames and copies.
    pub original_path: Option<String>,
    pub stage: StageState,
    /// Change recorded in the index.
    pub index_change: Option<ChangeKind>,
    /// Change present in the working tree.
    pub worktree_change: Option<ChangeKind>,
}

impl FileStatus {
    /// The change to show in a one-line summary, preferring the worktree.
    pub fn primary_change(&self) -> ChangeKind {
        self.worktree_change
            .or(self.index_change)
            .unwrap_or(ChangeKind::Modified)
    }
}

/// Repository state.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RepoStatus {
    pub root: String,
    pub branch: Option<String>,
    pub head_sha: Option<String>,
    /// True when HEAD is not on a branch, which changes what a commit means.
    pub detached: bool,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub files: Vec<FileStatus>,
    /// True when any tracked file differs from HEAD.
    pub dirty: bool,
    /// True when a merge, rebase, or cherry-pick is in progress.
    pub operation_in_progress: Option<String>,
}

impl RepoStatus {
    pub fn staged_count(&self) -> usize {
        self.files
            .iter()
            .filter(|f| matches!(f.stage, StageState::Staged | StageState::Both))
            .count()
    }

    pub fn unstaged_count(&self) -> usize {
        self.files
            .iter()
            .filter(|f| matches!(f.stage, StageState::Unstaged | StageState::Both))
            .count()
    }

    pub fn conflicted_count(&self) -> usize {
        self.files
            .iter()
            .filter(|f| f.stage == StageState::Conflicted)
            .count()
    }
}

/// One line inside a diff hunk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffLine {
    pub kind: DiffLineKind,
    pub content: String,
    /// Line number in the old file, absent for additions.
    pub old_lineno: Option<u32>,
    /// Line number in the new file, absent for deletions.
    pub new_lineno: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiffLineKind {
    Context,
    Added,
    Removed,
    /// `\ No newline at end of file`.
    NoNewline,
}

/// A contiguous changed region.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Hunk {
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    /// The function or section context git puts after the `@@` marker.
    pub section: Option<String>,
    pub lines: Vec<DiffLine>,
    /// The hunk as git printed it, header line included, every line with its own ending:
    /// what [`FileDiff::patch_for_hunks`] applies back. Not sent to the interface, which
    /// draws `lines`.
    #[serde(skip)]
    pub raw: Vec<u8>,
    /// What names this hunk to `git_apply_hunks`, never its index (#156): SHA-256 of the
    /// repository, the file's header and `raw`. Read with `--full-index`, the header's
    /// `index` line names both whole sides, so any change to the file changes every digest
    /// of it. Empty where Review cannot apply the diff (an untracked file).
    #[serde(default)]
    pub digest: String,
}

/// A file's diff.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileDiff {
    pub path: String,
    pub old_path: Option<String>,
    pub kind: ChangeKind,
    /// Binary files have no renderable hunks; the UI says so instead of showing
    /// an empty diff.
    pub binary: bool,
    pub hunks: Vec<Hunk>,
    pub added_lines: u32,
    pub removed_lines: u32,
    /// Raw `diff --git` header lines, kept so a patch can be reconstructed
    /// byte-for-byte for hunk-level apply.
    pub raw_header: Vec<String>,
}

impl FileDiff {
    /// Give each hunk its [`Hunk::digest`], for a diff read from `repo`.
    pub(crate) fn name_hunks(&mut self, repo: &Path) {
        let header = &self.raw_header;
        for hunk in &mut self.hunks {
            let mut hasher = Sha256::new();
            hasher.update(repo.as_os_str().as_encoded_bytes());
            hasher.update(b"\0");
            for line in header {
                hasher.update(line.as_bytes());
                hasher.update(b"\n");
            }
            hasher.update(b"\0");
            hasher.update(&hunk.raw);
            hunk.digest = hasher
                .finalize()
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect();
        }
    }

    /// The hunks `digests` name, in file order, or `None` when one names no hunk of this
    /// diff: the file changed since the diff the digest came from was read.
    pub fn select(&self, digests: &[String]) -> Option<Vec<usize>> {
        if digests.iter().any(|d| {
            !self
                .hunks
                .iter()
                .any(|h| !h.digest.is_empty() && &h.digest == d)
        }) {
            return None;
        }
        Some(
            (0..self.hunks.len())
                .filter(|&i| digests.contains(&self.hunks[i].digest))
                .collect(),
        )
    }

    /// Rebuild an applyable patch containing only the selected hunks.
    ///
    /// Used by hunk-level accept and revert. Each hunk's lines go back exactly as git printed
    /// them. Its `@@` start on the side `git apply` takes its first guess from (the new side,
    /// or the old one with `reverse`) is moved to where the hunk sits once only the selected
    /// hunks before it are applied: git looks there first, and a start that assumes the
    /// omitted hunks were applied can land on an identical block elsewhere (#156). The file's
    /// header goes back without `old mode` and `new mode`: a hunk is lines, and the
    /// executable bit changed beside it is a change of its own, which `git add -p` also asks
    /// about separately.
    pub fn patch_for_hunks(&self, indices: &[usize], reverse: bool) -> Option<Vec<u8>> {
        if self.binary {
            return None;
        }
        // `rename from` and `copy from` in the header move the whole file, with the hunks left out.
        let moves = self
            .raw_header
            .iter()
            .any(|l| l.starts_with("rename from ") || l.starts_with("copy from "));
        if moves && (0..self.hunks.len()).any(|i| !indices.contains(&i)) {
            return None;
        }
        let mut out = Vec::new();
        for line in &self.raw_header {
            if line.starts_with("old mode ") || line.starts_with("new mode ") {
                continue;
            }
            out.extend_from_slice(line.as_bytes());
            out.push(b'\n');
        }
        let mut any = false;
        // Lines the selected hunks so far add to the image `git apply` reads.
        let mut shift = 0i64;
        for (i, hunk) in self.hunks.iter().enumerate() {
            if !indices.contains(&i) {
                continue;
            }
            any = true;
            let (from, from_lines, to_lines) = if reverse {
                (hunk.new_start, hunk.new_lines, hunk.old_lines)
            } else {
                (hunk.old_start, hunk.old_lines, hunk.new_lines)
            };
            // git's own spelling: a side with no lines starts at the line before it.
            let at = i64::from(from) - i64::from(from_lines > 0) + shift;
            let to = at + i64::from(to_lines > 0);
            shift += i64::from(to_lines) - i64::from(from_lines);
            let (old, new) = if reverse {
                (to, i64::from(hunk.new_start))
            } else {
                (i64::from(hunk.old_start), to)
            };
            // From the closing `@@` on, the section and every line, as git printed them.
            let close = hunk.raw.get(2..)?.windows(2).position(|w| w == b"@@")? + 2;
            out.extend_from_slice(
                format!("@@ -{old},{} +{new},{} ", hunk.old_lines, hunk.new_lines).as_bytes(),
            );
            out.extend_from_slice(&hunk.raw[close..]);
        }
        if any {
            Some(out)
        } else {
            None
        }
    }
}

impl FileDiff {
    /// The new side's whole blob id, from the `--full-index` header's `index <a>..<b>` line.
    pub fn postimage_id(&self) -> Option<&str> {
        let ids = self
            .raw_header
            .iter()
            .find_map(|l| l.strip_prefix("index "))?;
        let (_, new) = ids.split_once("..")?;
        new.split(' ').next().filter(|id| !id.is_empty())
    }
}

/// `file` with `hunks` (in file order) reverted, or `None` where a hunk's new side is not
/// the bytes at its place in `file`. Each side's lines carry their own endings, as git
/// printed them; `\ No newline at end of file` takes the ending off the line before it.
pub(crate) fn reverse_hunks(file: &[u8], hunks: &[&Hunk]) -> Option<Vec<u8>> {
    let lines: Vec<&[u8]> = file.split_inclusive(|&b| b == b'\n').collect();
    let mut out = Vec::with_capacity(file.len());
    let mut next = 0usize;
    for hunk in hunks {
        let (old, new) = sides(&hunk.raw)?;
        // git's own spelling: a side with no lines starts at the line before it.
        let start = (hunk.new_start as usize).checked_sub(usize::from(hunk.new_lines > 0))?;
        let end = start.checked_add(new.len())?;
        if start < next || end > lines.len() || lines[start..end] != new[..] {
            return None;
        }
        out.extend(lines[next..start].concat());
        out.extend(old.concat());
        next = end;
    }
    out.extend(lines[next..].concat());
    Some(out)
}

/// One side of a hunk, line by line.
type Side<'a> = Vec<&'a [u8]>;

/// A hunk's old and new lines, from its raw bytes.
fn sides(raw: &[u8]) -> Option<(Side<'_>, Side<'_>)> {
    let (mut old, mut new) = (Vec::new(), Vec::new());
    let mut last = 0u8;
    for line in raw.split_inclusive(|&b| b == b'\n').skip(1) {
        // `diff.suppressBlankEmpty` prints an empty context line as a bare newline.
        let (&mark, text) = match line {
            b"\n" => (&b' ', line),
            _ => line.split_first()?,
        };
        match mark {
            b' ' => {
                old.push(text);
                new.push(text);
            }
            b'-' => old.push(text),
            b'+' => new.push(text),
            b'\\' => {
                let trim = |side: &mut Side<'_>| -> Option<()> {
                    let line = side.last_mut()?;
                    *line = line.strip_suffix(b"\n")?;
                    Some(())
                };
                if last != b'+' {
                    trim(&mut old)?;
                }
                if last != b'-' {
                    trim(&mut new)?;
                }
            }
            _ => return None,
        }
        if mark != b'\\' {
            last = mark;
        }
    }
    Some((old, new))
}

/// Which set of changes to diff.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiffMode {
    /// Working tree against the index.
    Unstaged,
    /// Index against HEAD.
    Staged,
    /// Working tree against HEAD — everything uncommitted.
    WorkingTree,
    /// Two commits as stored, independent of the checkout and index.
    Range { base: String, candidate: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Branch {
    pub name: String,
    pub is_head: bool,
    pub upstream: Option<String>,
    pub last_commit_sha: Option<String>,
    pub last_commit_subject: Option<String>,
    pub last_commit_date: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Worktree {
    pub path: String,
    pub branch: Option<String>,
    pub head_sha: Option<String>,
    pub is_current: bool,
    pub locked: bool,
    /// True when the worktree's branch has no commit yet, so the directory is
    /// empty and holds none of the project.
    ///
    /// This is not a rare corner. `git worktree add -b` in a repository with no
    /// commits does not fail: git infers `--orphan` and hands back an empty
    /// checkout. Handing that to an agent as if it were a copy of the project is
    /// exactly the kind of claim Tervin does not make, so the state is carried
    /// rather than smoothed over.
    pub unborn: bool,
}

/// Whether git's object id stands for "no commit".
///
/// `worktree list --porcelain` prints an all-zero id for an unborn branch. The
/// test is "every character is zero" rather than a comparison against forty
/// zeros because a SHA-256 repository prints sixty-four of them, and both spell
/// the same absent commit.
pub(crate) fn is_null_oid(sha: &str) -> bool {
    !sha.is_empty() && sha.chars().all(|c| c == '0')
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Commit {
    pub sha: String,
    pub short_sha: String,
    pub subject: String,
    pub author_name: String,
    pub author_email: String,
    pub date: String,
    /// True when the commit was not made through Tervin.
    ///
    /// Agent-created and externally-created commits must be visibly distinct
    /// from the user's own.
    pub external: bool,
}

pub(crate) fn change_kind_from_code(c: char) -> ChangeKind {
    ChangeKind::from_code(c)
}
