//! A checkout's conflicts, read as blocks and resolved one at a time (spec 013 US1).
//!
//! The first half is pure: a file's bytes to its blocks, a choice to new bytes, and the
//! patch between the two. The second is [`GitService`]'s: what is unmerged, and the writes.
//!
//! **A write is bound to what the person was shown.** A file is read once; its `snapshot`
//! is those bytes' id and its index stages, and a resolution naming any other snapshot is
//! refused. The patch is built from the same bytes with every line of the file as context,
//! so `git apply` refuses it if one byte moved after the read. Continue and Abort are bound
//! the same way to everything they would keep or throw away ([`Operation::token`]).
//!
//! Markers are git's default seven characters. A file where git could have written others,
//! or where it would convert the bytes on the way to the index or the working tree, is
//! listed with a problem and only its whole side is offered, which git itself writes.

use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::{check_write, GitError, GitService, StageState};

/// One `<<<<<<<` … `>>>>>>>` region, with each side's lines as git wrote them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ConflictBlock {
    /// Position among this file's blocks, from 0, in file order.
    pub index: usize,
    pub ours: String,
    /// The common ancestor's lines, present only when git wrote a `|||||||` section
    /// (`merge.conflictStyle diff3` or `zdiff3`). Absent is not "empty".
    pub base: Option<String>,
    pub theirs: String,
}

/// What a person chose for one block.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Choice {
    Ours,
    Theirs,
    /// Ours, then theirs.
    Both,
    /// The person's own text, written exactly as given.
    Edited {
        text: String,
    },
}

/// A file read for conflict markers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Parsed {
    Text(Vec<ConflictBlock>),
    /// A NUL byte or bytes that are not UTF-8. No block is parsed: a marker found in a
    /// binary file is a coincidence, and the whole file is ours or theirs.
    Binary,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Segment {
    Plain(String),
    Block { raw: String, block: ConflictBlock },
}

fn marker(line: &str, sign: &str) -> bool {
    let line = line.trim_end_matches(['\n', '\r']);
    line.strip_prefix(sign)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(' '))
}

fn segments(text: &str) -> Result<Vec<Segment>, String> {
    enum In {
        Plain,
        Ours,
        Base,
        Theirs,
    }
    let mut out = Vec::new();
    let mut plain = String::new();
    let mut raw = String::new();
    let (mut ours, mut base, mut theirs) = (String::new(), None::<String>, String::new());
    let mut state = In::Plain;
    let mut index = 0;
    for line in text.split_inclusive('\n') {
        match state {
            In::Plain if marker(line, "<<<<<<<") => {
                if !plain.is_empty() {
                    out.push(Segment::Plain(std::mem::take(&mut plain)));
                }
                raw.push_str(line);
                state = In::Ours;
            }
            In::Plain => plain.push_str(line),
            In::Ours | In::Base if marker(line, "<<<<<<<") => {
                return Err(format!(
                    "Block {} opens a second <<<<<<< before its >>>>>>>. Resolve this file outside Tervin.",
                    index + 1
                ));
            }
            In::Ours if marker(line, "|||||||") => {
                raw.push_str(line);
                base = Some(String::new());
                state = In::Base;
            }
            In::Ours | In::Base if marker(line, "=======") => {
                raw.push_str(line);
                state = In::Theirs;
            }
            In::Ours => {
                raw.push_str(line);
                ours.push_str(line);
            }
            In::Base => {
                raw.push_str(line);
                if let Some(base) = base.as_mut() {
                    base.push_str(line);
                }
            }
            In::Theirs if marker(line, ">>>>>>>") => {
                raw.push_str(line);
                out.push(Segment::Block {
                    raw: std::mem::take(&mut raw),
                    block: ConflictBlock {
                        index,
                        ours: std::mem::take(&mut ours),
                        base: base.take(),
                        theirs: std::mem::take(&mut theirs),
                    },
                });
                index += 1;
                state = In::Plain;
            }
            In::Theirs => {
                raw.push_str(line);
                theirs.push_str(line);
            }
        }
    }
    if !matches!(state, In::Plain) {
        return Err(format!(
            "Block {} has no closing >>>>>>> line. Resolve this file outside Tervin.",
            index + 1
        ));
    }
    if !plain.is_empty() {
        out.push(Segment::Plain(plain));
    }
    Ok(out)
}

fn text_of(bytes: &[u8]) -> Option<&str> {
    if bytes.contains(&0) {
        return None;
    }
    std::str::from_utf8(bytes).ok()
}

/// The blocks in a file's bytes, or why they cannot be read as blocks.
pub fn parse(bytes: &[u8]) -> Result<Parsed, String> {
    let Some(text) = text_of(bytes) else {
        return Ok(Parsed::Binary);
    };
    Ok(Parsed::Text(
        segments(text)?
            .into_iter()
            .filter_map(|segment| match segment {
                Segment::Block { block, .. } => Some(block),
                Segment::Plain(_) => None,
            })
            .collect(),
    ))
}

/// The whole file's text with block `index` replaced by `choice`, every other block
/// left with its markers.
pub fn resolve(bytes: &[u8], index: usize, choice: &Choice) -> Result<String, String> {
    let text =
        text_of(bytes).ok_or("This file is binary: choose ours or theirs for the whole file.")?;
    let mut found = false;
    let mut out = String::with_capacity(text.len());
    for segment in segments(text)? {
        match segment {
            Segment::Plain(plain) => out.push_str(&plain),
            Segment::Block { block, .. } if block.index == index => {
                found = true;
                match choice {
                    Choice::Ours => out.push_str(&block.ours),
                    Choice::Theirs => out.push_str(&block.theirs),
                    Choice::Both => {
                        out.push_str(&block.ours);
                        out.push_str(&block.theirs);
                    }
                    Choice::Edited { text } => out.push_str(text),
                }
            }
            Segment::Block { raw, .. } => out.push_str(&raw),
        }
    }
    if !found {
        return Err(format!("This file has no block {}.", index + 1));
    }
    Ok(out)
}

/// git's quoting for a path in a patch header, for the bytes that need it.
fn header_path(prefix: &str, path: &str) -> String {
    if !path
        .chars()
        .any(|c| c == '"' || c == '\\' || c.is_control())
    {
        return format!("{prefix}{path}");
    }
    let mut quoted = String::from("\"");
    quoted.push_str(prefix);
    for c in path.chars() {
        match c {
            '"' => quoted.push_str("\\\""),
            '\\' => quoted.push_str("\\\\"),
            '\n' => quoted.push_str("\\n"),
            '\t' => quoted.push_str("\\t"),
            c if c.is_control() => quoted.push_str(&format!("\\{:03o}", c as u32)),
            c => quoted.push(c),
        }
    }
    quoted.push('"');
    quoted
}

/// A patch that turns `old` into `new` as one hunk with every unchanged line as context.
///
/// Every line is context or a change, so `git apply` refuses it if a single byte of the
/// file differs from `old`: the check that the file is still the one the person was shown.
/// shortcut: the hunk is the whole file, so a very large conflicted file makes a patch of
/// its own size; a hunk around the block alone would need context bookkeeping nobody has
/// asked for yet.
pub fn whole_file_patch(path: &str, old: &str, new: &str) -> String {
    let old_lines: Vec<&str> = old.split_inclusive('\n').collect();
    let new_lines: Vec<&str> = new.split_inclusive('\n').collect();
    let prefix = old_lines
        .iter()
        .zip(&new_lines)
        .take_while(|(a, b)| a == b)
        .count();
    let suffix = old_lines[prefix..]
        .iter()
        .rev()
        .zip(new_lines[prefix..].iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let range = |n: usize| {
        if n == 0 {
            "0,0".to_string()
        } else {
            format!("1,{n}")
        }
    };
    let mut patch = format!(
        "diff --git {a} {b}\n--- {a}\n+++ {b}\n@@ -{} +{} @@\n",
        range(old_lines.len()),
        range(new_lines.len()),
        a = header_path("a/", path),
        b = header_path("b/", path),
    );
    let mut line = |sign: char, text: &str| {
        patch.push(sign);
        patch.push_str(text);
        if !text.ends_with('\n') {
            patch.push_str("\n\\ No newline at end of file\n");
        }
    };
    for text in &old_lines[..prefix] {
        line(' ', text);
    }
    for text in &old_lines[prefix..old_lines.len() - suffix] {
        line('-', text);
    }
    for text in &new_lines[prefix..new_lines.len() - suffix] {
        line('+', text);
    }
    for text in &old_lines[old_lines.len() - suffix..] {
        line(' ', text);
    }
    patch
}

/// How one unmerged file is settled.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Resolution {
    Block {
        index: usize,
        choice: Choice,
    },
    /// The whole file as it was on our side, which drops every change from theirs; a side
    /// that deleted the file deletes it.
    Ours,
    Theirs,
    /// The file as it is on disk now, resolved by hand somewhere else.
    AsItStands,
}

/// A path git lists as unmerged, read for conflict blocks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ConflictedFile {
    /// Repository-relative, as `git status` names it.
    pub path: String,
    /// The file and its index stages when read; a resolution must name it.
    pub snapshot: String,
    /// No block is parsed in a binary file.
    pub binary: bool,
    pub blocks: Vec<ConflictBlock>,
    /// Why this file's blocks cannot be resolved one at a time, when they cannot.
    pub problem: Option<String>,
    /// Whether taking one whole side is offered: not for a link or a submodule.
    pub whole: bool,
    /// Whether each side still has the file, or deleted it.
    pub ours_exists: bool,
    pub theirs_exists: bool,
    /// Nothing in it reads as a conflict any more; it only has to be marked resolved.
    pub settled: bool,
}

/// The operation that stopped here.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Operation {
    /// `status`'s words for it, "Merge in progress".
    pub label: String,
    /// What Continue and Abort must name: an id of everything they would keep or discard.
    /// `None` for an operation Tervin does not finish (a cherry-pick, a revert, a bisect).
    pub token: Option<String>,
    /// The commands a rebase's remaining steps name, which Continue runs.
    pub runs: Vec<String>,
}

/// What is unmerged in one checkout.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Conflicts {
    pub operation: Option<Operation>,
    pub files: Vec<ConflictedFile>,
    /// Every other tracked path that differs from HEAD, which Abort can discard.
    pub changed: Vec<String>,
}

/// A path's entry in one index stage: 1 the base, 2 ours, 3 theirs.
struct Stage {
    mode: String,
    oid: String,
    stage: u8,
}

fn refused(why: impl Into<String>) -> GitError {
    GitError::Refused(why.into())
}

/// What is at `path` under `root`, or `None` where nothing is. No link is followed, at the
/// file or at any directory above it.
fn lstat_in(root: &Path, path: &str) -> std::result::Result<Option<std::fs::Metadata>, String> {
    let mut at = root.to_path_buf();
    let mut found = None;
    for part in Path::new(path).components() {
        let Component::Normal(part) = part else {
            return Err(format!("{path} is not a path inside this checkout."));
        };
        at.push(part);
        match std::fs::symlink_metadata(&at) {
            Ok(m) if m.file_type().is_symlink() => {
                return Err(format!(
                    "{path} is, or is reached through, a symbolic link; resolve it with git."
                ))
            }
            Ok(m) => found = Some(m),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(format!("{path} cannot be read: {e}")),
        }
    }
    Ok(found)
}

/// The bytes of `path` under `root`, or `None` where nothing is there. The file opened is
/// checked against the one that is there afterwards, so a link put in the way meanwhile
/// cannot have another file read as this one.
fn read_in(root: &Path, path: &str) -> std::result::Result<Option<Vec<u8>>, String> {
    use std::io::Read as _;
    use std::os::unix::fs::MetadataExt as _;
    if lstat_in(root, path)?.is_none() {
        return Ok(None);
    }
    let unread = |e: std::io::Error| format!("{path} cannot be read: {e}");
    let mut file = std::fs::File::open(root.join(path)).map_err(unread)?;
    let id = |m: &std::fs::Metadata| (m.dev(), m.ino());
    if lstat_in(root, path)?.map(|m| id(&m)) != Some(id(&file.metadata().map_err(unread)?)) {
        return Err(format!("{path} moved while it was being read."));
    }
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).map_err(unread)?;
    Ok(Some(bytes))
}

/// `root`'s index under git's own lock, so that no other git changes it between a check
/// and the write that follows: a pane's `git add` is either seen by the check or refused.
pub(crate) struct HeldIndex<'a> {
    git: &'a GitService,
    root: &'a Path,
    index: PathBuf,
    lock: Option<PathBuf>,
}

impl<'a> HeldIndex<'a> {
    pub(crate) fn take(git: &'a GitService, root: &'a Path) -> crate::Result<Self> {
        let index = git.run(root, &["rev-parse", "--git-path", "index"])?;
        let index = root.join(index.trim_end_matches('\n'));
        let lock = index.with_extension("lock");
        match std::fs::File::create_new(&lock) {
            Ok(_) => Ok(Self {
                git,
                root,
                index,
                lock: Some(lock),
            }),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(refused(
                "Another git command is writing in this checkout. Try again once it is done.",
            )),
            Err(e) => Err(e.into()),
        }
    }

    /// `git update-index` with `args`, as the one change made under the lock.
    fn update(self, args: &[&str]) -> crate::Result<()> {
        let (git, root) = (self.git, self.root);
        self.with_copy(|next| {
            let args = [&["update-index"], args].concat();
            git.run_on_index(root, &args, next).map(|_| ())
        })
    }

    /// `work` on a copy of the index, which becomes the index unless `work` failed.
    pub(crate) fn with_copy(
        mut self,
        work: impl FnOnce(&Path) -> crate::Result<()>,
    ) -> crate::Result<()> {
        let next = self.index.with_extension("tervin");
        let written = std::fs::copy(&self.index, &next)
            .map_err(GitError::from)
            .and_then(|_| work(&next));
        // What a git killed while it wrote the copy leaves, which would refuse the next one.
        let _ = std::fs::remove_file(self.index.with_extension("tervin.lock"));
        if let Err(e) = written {
            let _ = std::fs::remove_file(&next);
            return Err(e);
        }
        // Through the lock's own name, so it is held until the index is the new one.
        if let Some(lock) = &self.lock {
            std::fs::rename(&next, lock)?;
            std::fs::rename(lock, &self.index)?;
        }
        // Another git may hold a lock of its own by now.
        self.lock = None;
        Ok(())
    }
}

impl Drop for HeldIndex<'_> {
    fn drop(&mut self) {
        if let Some(lock) = &self.lock {
            let _ = std::fs::remove_file(lock);
        }
    }
}

/// A file moved out of the way of what replaces it, until it is known to hold only what
/// the person saw.
struct SetAside<'a> {
    at: PathBuf,
    aside: PathBuf,
    expected: &'a [u8],
}

impl<'a> SetAside<'a> {
    fn take(at: PathBuf, expected: &'a [u8]) -> crate::Result<Self> {
        let mut name = at.file_name().unwrap_or_default().to_os_string();
        name.push(".before-tervin");
        let aside = at.with_file_name(name);
        if aside.symlink_metadata().is_ok() {
            return Err(refused(format!("{} is in the way.", aside.display())));
        }
        std::fs::rename(&at, &aside)?;
        let taken = Self {
            at,
            aside,
            expected,
        };
        if !taken.unchanged() {
            taken.put_back();
            return Err(refused(
                "The file changed since its conflicts were shown. Read them again.",
            ));
        }
        Ok(taken)
    }

    fn unchanged(&self) -> bool {
        std::fs::read(&self.aside).is_ok_and(|bytes| bytes == self.expected)
    }

    /// Never over a file written in its place since; then it stays where it is.
    fn put_back(&self) {
        if std::fs::hard_link(&self.aside, &self.at).is_ok() {
            let _ = std::fs::remove_file(&self.aside);
        }
    }

    /// Gone, unless an editor that had it open has written to it since.
    fn discard(self) -> crate::Result<()> {
        if !self.unchanged() {
            return Err(refused(format!(
                "The file was edited while it was being replaced. That edit is in {}.",
                self.aside.display()
            )));
        }
        Ok(std::fs::remove_file(&self.aside)?)
    }
}

/// Whether some line could be a conflict marker. Of one character is not asked about: git
/// can be set to write it, and a `<` on a line of its own is in files of every kind.
fn may_hold_a_marker(bytes: &[u8]) -> bool {
    bytes.split(|b| *b == b'\n').any(|line| {
        let rest = line.trim_ascii_end();
        let n = rest.iter().take_while(|b| **b == b'<').count();
        n >= 2 && matches!(rest.get(n), None | Some(b' '))
    })
}

impl GitService {
    /// What is unmerged in `root`, file by file, and the operation that left it so.
    ///
    /// Read again where something moved during the read, because what the token lets Abort
    /// discard has to be what the rest of the answer names.
    pub fn conflicts(&self, root: &Path) -> crate::Result<Conflicts> {
        for _ in 0..3 {
            let found = self.conflicts_once(root)?;
            let token = found.operation.as_ref().and_then(|o| o.token.as_ref());
            if token.is_none_or(|token| self.operation_token(root).is_ok_and(|now| now == *token)) {
                return Ok(found);
            }
        }
        Err(refused(
            "This checkout kept changing while it was being read.",
        ))
    }

    fn conflicts_once(&self, root: &Path) -> crate::Result<Conflicts> {
        let operation = match self.operation(root) {
            None => None,
            Some((command, label)) => Some(Operation {
                label: label.to_string(),
                token: match command {
                    "merge" | "rebase" => Some(self.operation_token(root)?),
                    _ => None,
                },
                runs: self.commands_to_come(root)?,
            }),
        };
        let status = self.status(root)?;
        let (unmerged, changed): (Vec<_>, Vec<_>) = status
            .files
            .into_iter()
            .filter(|f| !matches!(f.stage, StageState::Untracked | StageState::Ignored))
            .partition(|f| f.stage == StageState::Conflicted);
        Ok(Conflicts {
            operation,
            files: unmerged
                .iter()
                .map(|f| Ok(self.conflicted_file(root, &f.path)?.0))
                .collect::<crate::Result<_>>()?,
            changed: changed.into_iter().map(|f| f.path).collect(),
        })
    }

    fn commands_to_come(&self, root: &Path) -> crate::Result<Vec<String>> {
        let todo = self.git_dir(root)?.join("rebase-merge/git-rebase-todo");
        let todo = std::fs::read(todo).unwrap_or_default();
        Ok(String::from_utf8_lossy(&todo)
            .lines()
            .filter_map(|line| line.trim_start().split_once([' ', '\t']))
            .filter(|(verb, _)| matches!(*verb, "exec" | "x"))
            .map(|(_, command)| command.trim().to_string())
            .collect())
    }

    fn git_dir(&self, root: &Path) -> crate::Result<PathBuf> {
        let dir = self.run(root, &["rev-parse", "--absolute-git-dir"])?;
        Ok(PathBuf::from(dir.trim_end_matches('\n')))
    }

    /// One unmerged path and the bytes it was read from, or a refusal for a path that is
    /// not unmerged now.
    fn conflicted_file(&self, root: &Path, path: &str) -> crate::Result<(ConflictedFile, Vec<u8>)> {
        let stages = self.stages(root, path)?;
        if stages.is_empty() {
            return Err(refused(format!(
                "{path} is not an unmerged path in this checkout."
            )));
        }
        let linked = stages.iter().any(|s| !s.mode.starts_with("100"));
        let read = if linked {
            Err(format!(
                "{path} is a symbolic link or a submodule; resolve it with git."
            ))
        } else {
            read_in(root, path)
        };
        let on_disk = match &read {
            Ok(Some(bytes)) => self.blob_id(root, bytes, None)?,
            Ok(None) => "absent".into(),
            Err(_) => "unread".into(),
        };
        let exists = |n: u8| stages.iter().any(|s| s.stage == n);
        let mut file = ConflictedFile {
            path: path.to_string(),
            snapshot: stages.iter().fold(on_disk, |out, s| {
                format!("{out} {}:{}:{}", s.stage, s.mode, s.oid)
            }),
            binary: false,
            blocks: Vec::new(),
            problem: None,
            whole: read.is_ok(),
            ours_exists: exists(2),
            theirs_exists: exists(3),
            settled: false,
        };
        let bytes = match read {
            Err(why) => {
                file.problem = Some(why);
                return Ok((file, Vec::new()));
            }
            Ok(None) => {
                file.problem = Some(format!("{path} is not on disk."));
                return Ok((file, Vec::new()));
            }
            Ok(Some(bytes)) => bytes,
        };
        if !(file.ours_exists && file.theirs_exists) {
            file.problem = Some(format!(
                "One side deleted {path}; take the side that has it, or the deletion."
            ));
        } else if let Some(why) = self.converted(root, path)? {
            file.problem = Some(why);
        } else {
            match parse(&bytes) {
                Ok(Parsed::Binary) => {
                    file.binary = true;
                    file.settled = !may_hold_a_marker(&bytes);
                }
                Ok(Parsed::Text(blocks)) => {
                    let opened = bytes
                        .split(|b| *b == b'\n')
                        .filter(|l| l.starts_with(b"<<<<<<<"))
                        .count();
                    if opened != blocks.len() {
                        file.problem = Some(format!(
                            "{path} has conflict markers longer than seven characters, which Tervin does not read; resolve it with an editor."
                        ));
                    }
                    file.settled = !may_hold_a_marker(&bytes);
                    file.blocks = blocks;
                }
                Err(why) => file.problem = Some(why),
            }
        }
        Ok((file, bytes))
    }

    fn stages(&self, root: &Path, path: &str) -> crate::Result<Vec<Stage>> {
        let raw = self.run_exact(root, &["ls-files", "-u", "-z", "--", path])?;
        Ok(String::from_utf8_lossy(&raw)
            .split('\0')
            .filter_map(|record| {
                let mut meta = record.split('\t').next()?.split(' ');
                Some(Stage {
                    mode: meta.next()?.to_string(),
                    oid: meta.next()?.to_string(),
                    stage: meta.next()?.parse().ok()?,
                })
            })
            .collect())
    }

    /// The id these bytes have as a blob: as they are, or as `path` would be stored.
    pub(crate) fn blob_id(
        &self,
        root: &Path,
        bytes: &[u8],
        path: Option<&str>,
    ) -> crate::Result<String> {
        let as_path = path.map(|p| format!("--path={p}"));
        let args = [
            "hash-object",
            "--stdin",
            as_path.as_deref().unwrap_or("--no-filters"),
        ];
        let raw = self.run_input(root, &args, bytes)?;
        Ok(String::from_utf8_lossy(&raw).trim().to_string())
    }

    /// Why git could change this file's bytes on their way to the index or the working
    /// tree, or could have written markers of another length into it.
    fn converted(&self, root: &Path, path: &str) -> crate::Result<Option<String>> {
        let attrs = self.run_exact(
            root,
            &[
                "check-attr",
                "-z",
                "conflict-marker-size",
                "filter",
                "ident",
                "working-tree-encoding",
                "crlf",
                "eol",
                "--",
                path,
            ],
        )?;
        let attrs = String::from_utf8_lossy(&attrs);
        let fields: Vec<&str> = attrs.split('\0').collect();
        let by_attribute = fields.chunks(3).any(|f| match f {
            [_, "eol", value] => *value == "crlf",
            [_, _, value] => !matches!(*value, "unspecified" | "unset" | ""),
            _ => false,
        });
        let config = |key: &str| {
            self.run(root, &["config", "--get", key])
                .map(|v| v.trim().to_lowercase())
                .unwrap_or_default()
        };
        Ok((by_attribute
            || matches!(config("core.autocrlf").as_str(), "true" | "input")
            || config("core.eol") == "crlf")
            .then(|| format!(
                "{path} has attributes or configuration under which git converts its bytes or writes other markers; take one whole side, or resolve it with an editor."
            )))
    }

    /// Settle one block or the whole of an unmerged file, and say whether the file is now
    /// marked resolved. It is not while another block, or anything that may be a marker,
    /// is left in it.
    pub fn resolve(
        &self,
        root: &Path,
        path: &str,
        snapshot: &str,
        resolution: &Resolution,
    ) -> crate::Result<bool> {
        self.refuse_partial_clone(root)?;
        let held = HeldIndex::take(self, root)?;
        let (file, bytes) = self.conflicted_file(root, path)?;
        if file.snapshot != snapshot {
            return Err(refused(format!(
                "{path} changed since its conflicts were shown. Read them again."
            )));
        }
        match resolution {
            Resolution::Block { index, choice } => {
                if let Some(problem) = file.problem {
                    return Err(refused(problem));
                }
                self.resolve_in(held, path, &bytes, *index, choice)
            }
            Resolution::Ours | Resolution::Theirs if !file.whole => Err(refused(
                file.problem
                    .unwrap_or_else(|| format!("{path} is resolved with git.")),
            )),
            Resolution::Ours => {
                self.take_side(held, &file, &bytes, 2)?;
                Ok(true)
            }
            Resolution::Theirs => {
                self.take_side(held, &file, &bytes, 3)?;
                Ok(true)
            }
            Resolution::AsItStands => {
                if file.problem.is_some() || !file.settled {
                    return Err(refused(format!(
                        "{path} still has something in it that may be a conflict marker."
                    )));
                }
                // The bytes that were shown, so one saved since is left as a change.
                let as_path = format!("--path={path}");
                self.stage_bytes(held, path, &bytes, &as_path)?;
                Ok(true)
            }
        }
    }

    /// `path` resolved as `bytes`, with the mode our side of it has.
    fn stage_bytes(
        &self,
        held: HeldIndex,
        path: &str,
        bytes: &[u8],
        filters: &str,
    ) -> crate::Result<()> {
        let stages = self.stages(held.root, path)?;
        let mode = stages
            .iter()
            .find(|s| s.stage == 2)
            .map_or("100644", |s| s.mode.as_str());
        let id = self.run_input(held.root, &["hash-object", "-w", filters, "--stdin"], bytes)?;
        let id = String::from_utf8_lossy(&id);
        held.update(&["--cacheinfo", &format!("{mode},{},{path}", id.trim())])
    }

    fn resolve_in(
        &self,
        held: HeldIndex,
        path: &str,
        bytes: &[u8],
        index: usize,
        choice: &Choice,
    ) -> crate::Result<bool> {
        let root = held.root;
        let old = text_of(bytes)
            .ok_or_else(|| refused("This file is binary: choose ours or theirs for all of it."))?;
        let new = resolve(bytes, index, choice).map_err(refused)?;
        let stored = self.blob_id(root, new.as_bytes(), None)?;
        // `* text` or `eol=lf` would store other line endings than the ones chosen.
        if self.blob_id(root, new.as_bytes(), Some(path))? != stored {
            return Err(refused(format!(
                "git would store {path} with other line endings than these; take one whole side, or resolve it with an editor."
            )));
        }
        self.apply_patch(
            root,
            whole_file_patch(path, old, &new).as_bytes(),
            false,
            false,
        )?;
        if may_hold_a_marker(new.as_bytes()) {
            return Ok(false);
        }
        // Read again: what is staged is the file as the person chose it, or nothing is.
        let (_, on_disk) = self.conflicted_file(root, path)?;
        if on_disk != new.as_bytes() {
            return Err(refused(format!(
                "{path} changed while it was being resolved, so it was not marked resolved. Read the conflicts again."
            )));
        }
        self.stage_bytes(held, path, new.as_bytes(), "--no-filters")?;
        Ok(true)
    }

    /// The whole file from index stage `side`, or its deletion where that side deleted it.
    fn take_side(
        &self,
        held: HeldIndex,
        file: &ConflictedFile,
        bytes: &[u8],
        side: u8,
    ) -> crate::Result<()> {
        let (root, path) = (held.root, file.path.as_str());
        let stages = self.stages(root, path)?;
        let absent = file.snapshot.starts_with("absent ");
        let taken = stages.iter().find(|s| s.stage == side);
        // The other side's file is about to go: only as git wrote it, so an edit made to it
        // since, which is in no commit, is never deleted with it.
        if taken.is_none() && !absent {
            let on_disk = self.blob_id(root, bytes, Some(path))?;
            if !stages.iter().any(|s| s.oid == on_disk) {
                return Err(refused(format!(
                    "{path} was edited after the conflict, so Tervin does not delete it. Delete it with git if that is meant."
                )));
            }
        }
        let aside = match absent {
            true => None,
            false => Some(SetAside::take(root.join(path), bytes)?),
        };
        if taken.is_some() {
            // Without `--force`, so a file saved there meanwhile is not written over.
            let stage = format!("--stage={side}");
            if let Err(e) = self.run_exact(root, &["checkout-index", &stage, "--", path]) {
                if let Some(aside) = &aside {
                    aside.put_back();
                }
                return Err(e);
            }
        }
        if let Some(aside) = aside {
            aside.discard()?;
        }
        match taken {
            Some(s) => held.update(&["--cacheinfo", &format!("{},{},{path}", s.mode, s.oid)]),
            None => held.update(&["--force-remove", "--", path]),
        }
    }

    /// An id of everything Continue would commit and Abort would throw away: the operation's
    /// own record, HEAD, the index, and the content of every tracked file that differs.
    fn operation_token(&self, root: &Path) -> crate::Result<String> {
        let git_dir = self.git_dir(root)?;
        let mut held = Vec::new();
        for name in [
            "MERGE_HEAD",
            "rebase-merge/head-name",
            "rebase-merge/orig-head",
            "rebase-merge/onto",
            "rebase-merge/done",
            "rebase-merge/git-rebase-todo",
            "rebase-apply/orig-head",
            "rebase-apply/onto",
            "rebase-apply/next",
        ] {
            held.extend(std::fs::read(git_dir.join(name)).unwrap_or_default());
            held.push(0);
        }
        held.extend(self.run_bytes(root, &["rev-parse", "HEAD"], &[root])?);
        held.extend(self.tracked_work(root)?);
        self.blob_id(root, &held, None)
    }

    /// The index, and the content of every tracked file that differs from it.
    fn tracked_work(&self, root: &Path) -> crate::Result<Vec<u8>> {
        let status = ["status", "--porcelain=v2", "-z", "--untracked-files=no"];
        let mut held = self.run_bytes(root, &status, &[root])?;
        let mut diff = crate::DIFF.to_vec();
        diff.push("--binary");
        held.extend(self.run_bytes(root, &diff, &[root])?);
        for file in self.status(root)?.files {
            if file.stage == StageState::Conflicted {
                held.extend(read_in(root, &file.path).ok().flatten().unwrap_or_default());
                held.push(0);
            }
        }
        Ok(held)
    }

    /// An id of what no commit holds in `root`, so an answer given about it can be refused once
    /// it has changed. An untracked file counts by its size and times and is not read, because
    /// one can be of any size: writing the same bytes again reads as a change.
    pub fn work_id(&self, root: &Path) -> crate::Result<String> {
        use std::os::unix::{ffi::OsStrExt as _, fs::MetadataExt as _};
        let mut held = self.tracked_work(root)?;
        let list = ["ls-files", "--others", "--exclude-standard", "-z"];
        let listed = self.run_bytes(root, &list, &[root])?;
        for path in listed.split(|b| *b == 0).filter(|path| !path.is_empty()) {
            held.extend(path);
            held.push(0);
            let at = root.join(std::ffi::OsStr::from_bytes(path));
            if let Ok(m) = std::fs::symlink_metadata(at) {
                let times = (m.mtime(), m.mtime_nsec(), m.ctime(), m.ctime_nsec());
                held.extend(format!("{} {times:?}\0", m.len()).into_bytes());
            }
        }
        self.blob_id(root, &held, None)
    }

    /// `rebase` or `merge`, when `shown` is still exactly what is in progress.
    fn still(&self, root: &Path, shown: &str) -> crate::Result<&'static str> {
        self.refuse_partial_clone(root)?;
        let command = match self.operation(root) {
            Some((command @ ("rebase" | "merge"), _)) => command,
            Some((_, label)) => {
                return Err(refused(format!(
                    "{label}. Tervin finishes only a rebase or a merge; finish this one with git."
                )))
            }
            None => return Err(refused("No rebase or merge is in progress here.")),
        };
        if self.operation_token(root)? != shown {
            return Err(refused(
                "Something in this checkout changed since it was shown. Look at it again first.",
            ));
        }
        Ok(command)
    }

    /// `git rebase --continue` or `git merge --continue`, with the message git prepared.
    ///
    /// The person's hooks and signing run, as on any commit of theirs. `GIT_EDITOR=true`
    /// takes that message unedited: there is no terminal here for an editor to open in.
    pub fn operation_continue(&self, root: &Path, shown: &str) -> crate::Result<()> {
        let args = [self.still(root, shown)?, "--continue"];
        let record = |name: &str| {
            let at = self.git_dir(root).ok()?.join("rebase-merge").join(name);
            let id = std::fs::read_to_string(at).ok()?;
            Some(id.trim().to_string())
        };
        if let (Some(onto), Some(tip)) = (record("onto"), record("orig-head")) {
            let range = format!("{onto}..{tip}");
            let list = ["rev-list", "--no-merges", "--end-of-options", &range, "--"];
            let replayed = self.run_exact(root, &list)?;
            self.refuse_overwriting(root, &self.touched_by(root, &replayed)?)?;
        }
        check_write(
            &args,
            self.run_write_env(root, &args, &[("GIT_EDITOR", "true")])?,
        )
    }

    /// `git rebase --abort` or `git merge --abort`.
    pub fn operation_abort(&self, root: &Path, shown: &str) -> crate::Result<()> {
        let command = self.still(root, shown)?;
        let git_dir = self.git_dir(root)?;
        let back_to = match command {
            "rebase" => ["rebase-merge/orig-head", "rebase-apply/orig-head"]
                .iter()
                .find_map(|name| std::fs::read_to_string(git_dir.join(name)).ok()),
            _ => None,
        };
        let tree = self.resolve_commit(root, back_to.as_deref().map_or("HEAD", str::trim))?;
        let list = ["ls-tree", "-r", "-z", "--name-only", "--full-tree", &tree];
        self.refuse_overwriting(root, &self.run_exact(root, &list)?)?;
        let args = [command, "--abort"];
        check_write(&args, self.run_write(root, &args)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ONE: &str = "head\n<<<<<<< HEAD\nmine\n=======\nyours\n>>>>>>> topic\ntail\n";

    #[test]
    fn one_block_yields_ours_and_theirs() {
        let Parsed::Text(blocks) = parse(ONE.as_bytes()).unwrap() else {
            panic!("text read as binary");
        };
        assert_eq!(
            blocks,
            vec![ConflictBlock {
                index: 0,
                ours: "mine\n".into(),
                base: None,
                theirs: "yours\n".into(),
            }]
        );
    }

    #[test]
    fn a_diff3_block_also_yields_the_base() {
        let text = "<<<<<<< HEAD\nmine\n||||||| merged common ancestors\nwas\n=======\nyours\n>>>>>>> topic\n";
        let Parsed::Text(blocks) = parse(text.as_bytes()).unwrap() else {
            panic!("text read as binary");
        };
        assert_eq!(blocks[0].base.as_deref(), Some("was\n"));
        assert_eq!(blocks[0].ours, "mine\n");
        assert_eq!(blocks[0].theirs, "yours\n");
    }

    #[test]
    fn ours_theirs_both_or_edited_text_produce_exact_bytes() {
        let two = format!("{ONE}<<<<<<< HEAD\nsecond mine\n=======\nsecond yours\n>>>>>>> topic\n");
        let bytes = two.as_bytes();
        let rest = "<<<<<<< HEAD\nsecond mine\n=======\nsecond yours\n>>>>>>> topic\n";
        assert_eq!(
            resolve(bytes, 0, &Choice::Ours).unwrap(),
            format!("head\nmine\ntail\n{rest}")
        );
        assert_eq!(
            resolve(bytes, 0, &Choice::Theirs).unwrap(),
            format!("head\nyours\ntail\n{rest}")
        );
        assert_eq!(
            resolve(bytes, 0, &Choice::Both).unwrap(),
            format!("head\nmine\nyours\ntail\n{rest}")
        );
        assert_eq!(
            resolve(
                bytes,
                0,
                &Choice::Edited {
                    text: "both, merged by hand\n".into()
                }
            )
            .unwrap(),
            format!("head\nboth, merged by hand\ntail\n{rest}")
        );
        assert_eq!(
            resolve(bytes, 1, &Choice::Theirs).unwrap(),
            "head\n<<<<<<< HEAD\nmine\n=======\nyours\n>>>>>>> topic\ntail\nsecond yours\n"
        );
        assert!(
            resolve(bytes, 2, &Choice::Ours).is_err(),
            "a block that is not there"
        );
    }

    #[test]
    fn a_binary_file_is_whole_file_ours_or_theirs_and_no_block_is_parsed() {
        let mut bytes = ONE.as_bytes().to_vec();
        bytes.insert(3, 0);
        assert_eq!(parse(&bytes).unwrap(), Parsed::Binary);
        assert!(resolve(&bytes, 0, &Choice::Ours)
            .unwrap_err()
            .contains("whole file"));
        assert_eq!(
            parse(&[0xff, 0xfe, b'\n']).unwrap(),
            Parsed::Binary,
            "not UTF-8"
        );
    }

    #[test]
    fn an_unterminated_marker_is_refused_and_the_file_is_untouched() {
        let text = "<<<<<<< HEAD\nmine\n=======\nyours\n";
        let before = text.as_bytes().to_vec();
        assert!(parse(text.as_bytes()).unwrap_err().contains(">>>>>>>"));
        assert!(resolve(text.as_bytes(), 0, &Choice::Ours).is_err());
        assert_eq!(text.as_bytes(), before.as_slice());
        let nested = "<<<<<<< a\n<<<<<<< b\nx\n=======\ny\n>>>>>>> b\n";
        assert!(
            parse(nested.as_bytes()).is_err(),
            "a nested opening is not guessed at"
        );
    }

    #[test]
    fn a_patch_keeps_every_unchanged_line_as_context_and_names_a_missing_final_newline() {
        let patch = whole_file_patch("a b.txt", "x\n<<<\ny", "x\nz");
        assert_eq!(
            patch,
            "diff --git a/a b.txt b/a b.txt\n--- a/a b.txt\n+++ b/a b.txt\n@@ -1,3 +1,2 @@\n x\n-<<<\n-y\n\\ No newline at end of file\n+z\n\\ No newline at end of file\n"
        );
        assert!(whole_file_patch("q\"t", "a\n", "b\n")
            .starts_with("diff --git \"a/q\\\"t\" \"b/q\\\"t\"\n"));
    }

    #[test]
    fn a_file_set_aside_comes_back_whole_and_is_never_put_over_another() {
        let dir = tempfile::tempdir().unwrap();
        let at = dir.path().join("a.txt");
        let aside = dir.path().join("a.txt.before-tervin");
        // Saved after its conflicts were read.
        std::fs::write(&at, "saved since").unwrap();
        assert!(SetAside::take(at.clone(), b"shown").is_err());
        assert_eq!(std::fs::read(&at).unwrap(), b"saved since");
        assert!(!aside.exists());
        // Saved in its place while it was aside.
        let taken = SetAside::take(at.clone(), b"saved since").unwrap();
        std::fs::write(&at, "newer").unwrap();
        taken.put_back();
        assert_eq!(std::fs::read(&at).unwrap(), b"newer");
        assert_eq!(std::fs::read(&aside).unwrap(), b"saved since");
        // Edited by a program that already had it open.
        std::fs::write(&aside, "edited").unwrap();
        assert!(taken.discard().is_err());
        assert_eq!(std::fs::read(&aside).unwrap(), b"edited");
        // And one left over is never replaced.
        assert!(SetAside::take(at.clone(), b"newer").is_err());
        assert_eq!(std::fs::read(&aside).unwrap(), b"edited");
    }
}
