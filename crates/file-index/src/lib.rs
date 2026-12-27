//! A project file index, for path completion and search.
//!
//! Tervin needs to know what is in the project to complete `@paths`, answer the
//! palette, and populate a file tree. That means walking the tree — and doing it
//! the way developers expect:
//!
//! **`.gitignore` is honoured**, via ripgrep's `ignore` matcher rather than a
//! hand-rolled one, over files that [`rules`] reads with a bound. Gitignore semantics are genuinely intricate — negation,
//! directory-only patterns, precedence between nested files, `.git/info/exclude`,
//! the global `core.excludesFile` — and getting them subtly wrong shows up as
//! `node_modules` and `target` flooding every completion, which makes the feature
//! worse than not having it at all.
//!
//! **The walk is bounded.** A home directory or a monorepo can hold millions of
//! files. The index caps entries, depth, and wall-clock time, and reports when it
//! truncated rather than consuming memory until something gives.
//!
//! **Refresh is explicit and off the hot path.** Completion reads an immutable
//! snapshot; a rebuild replaces it atomically. Nothing that runs per keystroke
//! ever touches the filesystem.
//!
//! **What the files say is another question, and somebody is asked it first.** The index
//! above is of names. [`store`] holds a project's text, for searching it in words, and
//! only for a project a person switched that on for. [`grep`] reads the files as they are at
//! the moment it is asked, and keeps nothing.

// `panic = "abort"` in the release profile means a panic on any thread ends the
// whole window, so a production panic costs the session rather than one feature.
// Each one that remains carries an `#[allow]` whose `reason` is the argument for
// why it cannot fire; a new one has to make that argument or fail the build. What
// this list covers, and the one route it cannot, is written down in tervin-app's
// `tests/production_panics.rs`.
#![cfg_attr(
    not(test),
    deny(
        clippy::unwrap_used,
        clippy::expect_used,
        clippy::panic,
        clippy::todo,
        clippy::unimplemented,
        clippy::allow_attributes_without_reason
    )
)]

pub mod chunk;
pub mod fusion;
pub mod fuzzy;
pub mod grep;
mod rules;
pub mod store;
pub mod vectors;

pub use fuzzy::{rank, score, Match};

use ignore::Match as Said;
use parking_lot::{Mutex, RwLock};
use rules::Rules;
use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Most entries an index will hold.
///
/// Beyond this, completion has stopped being useful anyway — nobody scrolls a
/// half-million-item list — and the memory is better not spent.
pub const MAX_ENTRIES: usize = 200_000;

/// Deepest directory level walked.
pub const MAX_DEPTH: usize = 24;

/// How long a walk may run before it reports what it has.
///
/// A network mount or a pathological tree must not hang the index thread; a
/// partial index is far better than none.
pub const WALK_BUDGET: Duration = Duration::from_secs(20);

/// One indexed path.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    /// Path relative to the index root, always with `/` separators.
    pub path: String,
    pub is_dir: bool,
    /// Whether `path` names this file on disk. It does not where the name held a `\` or
    /// was not UTF-8: the display form then names another file, or none, so nothing may
    /// open the file by it. Not sent, since only this process opens files by it.
    #[serde(skip)]
    pub spelled_as_on_disk: bool,
}

/// An immutable snapshot of a project's files.
///
/// Handed out behind an `Arc` so a query never blocks a rebuild and a rebuild
/// never mutates what a query is reading.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Snapshot {
    pub root: PathBuf,
    pub entries: Vec<Entry>,
    /// True when the walk hit a limit, so the UI can say the results are partial.
    pub truncated: bool,
    /// How long the walk took, for the settings pane.
    pub duration_ms: u64,
}

impl Snapshot {
    pub fn file_count(&self) -> usize {
        self.entries.iter().filter(|e| !e.is_dir).count()
    }

    pub fn dir_count(&self) -> usize {
        self.entries.iter().filter(|e| e.is_dir).count()
    }
}

/// A completion result, with match positions for highlighting.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Completion {
    pub path: String,
    pub is_dir: bool,
    pub score: i32,
    /// Character indices in `path` that matched the query.
    pub positions: Vec<usize>,
}

/// What kind of entries a query wants.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Want {
    #[default]
    Any,
    /// Files only — what `@path` attachment wants.
    Files,
    /// Directories only — what completing `cd` wants.
    Dirs,
}

/// The project index.
///
/// Cheap to clone; all clones share one snapshot.
#[derive(Clone, Default)]
pub struct FileIndex {
    snapshot: Arc<RwLock<Arc<Snapshot>>>,
    /// How many rebuilds have been asked for, ever.
    ///
    /// A ticket book rather than a statistic: nothing reads the number, and what it is
    /// for is that a walk can tell afterwards whether it is still the newest request.
    /// See [`FileIndex::ticket`], which is the only thing that moves it.
    requested: Arc<AtomicU64>,
}

/// A rebuild's place in the order of requests, taken when the walk is asked for.
///
/// Taken by the caller rather than by the walk, because a walk can start long after it
/// was asked for: the startup walk is a thread of its own, and under load it began after
/// a project change's walk had taken a newer ticket, so the newer walk was dropped and
/// the index kept the project the window had left (`project_root_follows.rs`, 2026-11-19).
#[derive(Debug)]
pub struct Ticket(u64);

impl FileIndex {
    pub fn new() -> Self {
        Self::default()
    }

    /// The current snapshot. Never blocks on a walk.
    pub fn snapshot(&self) -> Arc<Snapshot> {
        self.snapshot.read().clone()
    }

    /// Walk `root` and replace the snapshot, unless a newer rebuild has been asked for.
    ///
    /// Blocking and potentially slow; call from a blocking pool, never from a UI
    /// path or an async runtime.
    ///
    /// Returns what this walk found on disk, which is the index in force unless a
    /// rebuild was requested while it was running. Two overlap readily: the startup
    /// walk runs on a thread of its own, and the project root now follows the focused
    /// pane, so a `cd` into another repository starts a second walk while the first is
    /// still going. The walk is deliberately outside the lock — a query must never
    /// block on one — so without a ticket the *last to finish* installs its snapshot
    /// rather than the last to be asked for. A large monorepo's walk landing after a
    /// small repository's leaves the window rooted at one project with the index
    /// holding the other's files, and `@path` completion then offers paths from a
    /// project nothing on screen names.
    pub fn rebuild(&self, root: &Path) -> Arc<Snapshot> {
        self.rebuild_with(self.ticket(), root)
    }

    /// The next place in the order of rebuilds, for a walk that will start later.
    pub fn ticket(&self) -> Ticket {
        Ticket(self.requested.fetch_add(1, Ordering::SeqCst) + 1)
    }

    /// [`FileIndex::rebuild`] in the place `ticket` holds: a walk asked for later replaces
    /// this one's result whichever of the two starts or finishes first.
    pub fn rebuild_with(&self, ticket: Ticket, root: &Path) -> Arc<Snapshot> {
        let ticket = ticket.0;
        let snapshot = Arc::new(walk(root));

        let mut current = self.snapshot.write();
        // Read under the write lock rather than before taking it. A third rebuild that
        // took its ticket while this one was waiting for the lock would otherwise be
        // judged against a number that had already moved on.
        if self.requested.load(Ordering::SeqCst) == ticket {
            *current = snapshot.clone();
        }
        snapshot
    }

    /// Complete a query against the index.
    ///
    /// `relative_to` scopes results to a subdirectory, which is how a pane's own
    /// cwd is honoured: completing inside `crates/` should not offer `ui/` paths
    /// first. Reads a snapshot only — no filesystem access.
    pub fn complete(
        &self,
        query: &str,
        want: Want,
        relative_to: Option<&str>,
        limit: usize,
    ) -> Vec<Completion> {
        let snapshot = self.snapshot();

        // A trailing slash means "list this directory", not "fuzzy-match it".
        if let Some(dir) = query.strip_suffix('/') {
            return list_dir(&snapshot, dir, want, relative_to, limit);
        }

        let prefix = relative_to
            .map(|p| p.trim_end_matches('/'))
            .filter(|p| !p.is_empty())
            .map(|p| format!("{p}/"));

        let candidates: Vec<&str> = snapshot
            .entries
            .iter()
            .filter(|e| want.accepts(e.is_dir))
            .filter(|e| match &prefix {
                // Scoped: only what lives under the requested directory.
                Some(p) => e.path.starts_with(p.as_str()),
                None => true,
            })
            .map(|e| e.path.as_str())
            .collect();

        let dirs: std::collections::HashSet<&str> = snapshot
            .entries
            .iter()
            .filter(|e| e.is_dir)
            .map(|e| e.path.as_str())
            .collect();

        fuzzy::rank(query, candidates, limit)
            .into_iter()
            .map(|(path, m)| Completion {
                is_dir: dirs.contains(path),
                path: path.to_string(),
                score: m.score,
                positions: m.positions,
            })
            .collect()
    }
}

impl Want {
    fn accepts(self, is_dir: bool) -> bool {
        match self {
            Self::Any => true,
            Self::Files => !is_dir,
            Self::Dirs => is_dir,
        }
    }
}

/// List the immediate children of a directory, directories first.
fn list_dir(
    snapshot: &Snapshot,
    dir: &str,
    want: Want,
    relative_to: Option<&str>,
    limit: usize,
) -> Vec<Completion> {
    // An empty directory query means the scope root.
    let base = if dir.is_empty() {
        relative_to.unwrap_or("").trim_end_matches('/').to_string()
    } else {
        dir.trim_end_matches('/').to_string()
    };
    let prefix = if base.is_empty() {
        String::new()
    } else {
        format!("{base}/")
    };

    let mut out: Vec<Completion> = snapshot
        .entries
        .iter()
        .filter(|e| want.accepts(e.is_dir))
        .filter(|e| {
            let Some(rest) = e.path.strip_prefix(prefix.as_str()) else {
                return false;
            };
            // Immediate children only.
            !rest.is_empty() && !rest.contains('/')
        })
        .map(|e| Completion {
            path: e.path.clone(),
            is_dir: e.is_dir,
            score: 0,
            positions: Vec::new(),
        })
        .collect();

    // Directories first, then alphabetical: the conventional listing order.
    out.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.path.cmp(&b.path)));
    out.truncate(limit);
    out
}

/// Walk a directory tree, honouring ignore files.
// The rule and its list moved to `tervin_core::paths` when a second walk turned out to
// need them and did not have them — `agent_runtime::instructions::discover`, which
// walks the same tree from the same root looking for `AGENTS.md`. Re-exported under the
// names this crate already used so the walker and its tests read as they did.
// `PROTECTED_HOME_DIRS` itself is imported by `protection_tests` rather than here: the
// walker asks `protects` and never reads the list, so a crate-level import of it is
// unused outside `cfg(test)` and `-D warnings` refuses the build.
use tervin_core::paths::protects;

/// Whether a directory holds anything at all.
///
/// Only ever called on a directory sitting at the depth cap, to tell one whose
/// contents were left unwalked from one that is simply empty.
fn has_any_child(path: &Path) -> bool {
    std::fs::read_dir(path).is_ok_and(|mut entries| entries.next().is_some())
}

fn walk(root: &Path) -> Snapshot {
    walk_bounded(root, MAX_ENTRIES, MAX_DEPTH)
}

/// The files and directories Tervin looks at below `root`: the one answer for the index of
/// names and for a search of what the files say.
fn walker(root: &Path, max_depth: usize) -> ignore::Walk {
    // Rules above and below are matched on the path without links: one that names a folder
    // above has to find it there.
    let real = root.canonicalize();
    let rules = Mutex::new(match &real {
        Ok(real) => Rules::above(real),
        Err(_) => Rules::new(true),
    });
    let above = rules.lock().depth();
    let given = root.to_path_buf();
    let real = real.unwrap_or_else(|_| given.clone());

    ignore::WalkBuilder::new(root)
        .max_depth(Some(max_depth))
        // Every ignore mechanism a developer expects to work is in `Rules`, and hidden files
        // are left out below, because a rule can let one in. The crate itself reads nothing.
        //
        // `.gitignore` is honoured even outside a git repository.
        //
        // The walker defaults to requiring git, which is right for ripgrep — a
        // stray `.gitignore` should not silently hide files from a grep. Here the
        // opposite holds: people open plain directories that still carry a
        // meaningful `.gitignore`, and a completion list flooded with `target/`
        // is the failure this index exists to prevent.
        .standard_filters(false)
        // Symlinks are not followed: a link back up the tree would make the walk
        // unbounded regardless of the depth cap.
        .follow_links(false)
        // Never walk *into* a directory the operating system protects.
        //
        // This is not an optimisation. On macOS, reading `~/Music` makes the system
        // ask the user for access to their media library — so indexing a broad root
        // like the home directory produced a burst of permission prompts about music,
        // photos, and the Desktop, from a terminal that has no business with any of
        // them. A tool that triggers a prompt the user cannot connect to anything they
        // did has spent trust it did not need to spend.
        //
        // Only *incidental* descent is blocked. Opening a project that genuinely lives
        // inside one of these folders still works — see `protects`.
        .filter_entry(move |entry| {
            let Ok(relative) = entry.path().strip_prefix(&given) else {
                return true;
            };
            let path = real.join(relative);
            let is_dir = entry.file_type().is_some_and(|t| t.is_dir());
            let said = {
                let mut rules = rules.lock();
                // An entry comes after everything in the one before it, so what was entered
                // deeper than its directory is finished with.
                rules.leave_to(above + entry.depth());
                if rules.depth() < above + entry.depth() {
                    rules.enter(path.parent().unwrap_or(&real));
                }
                rules.matched(&path, entry.path(), is_dir)
            };
            let left_out = match said {
                Said::Ignore(()) => true,
                Said::Whitelist(()) => false,
                Said::None => entry.file_name().as_encoded_bytes().starts_with(b"."),
            };
            !left_out && (!is_dir || !protects(&given, entry.path()))
        })
        .build()
}

/// The walk, with its two size bounds as arguments.
///
/// `walk` is the only caller outside tests, and it passes the real constants. The
/// bounds are parameters so a test can actually reach the truncation path: proving
/// a 200,000-entry cap by creating 200,001 real files costs far more than the proof
/// is worth, and a bound no test ever reaches is a bound a refactor can quietly
/// drop. `WALK_BUDGET` is deliberately not a parameter — reaching it needs a slow
/// filesystem rather than a small number, which is a different kind of test and one
/// this suite does not have.
fn walk_bounded(root: &Path, max_entries: usize, max_depth: usize) -> Snapshot {
    let started = Instant::now();
    let mut entries: Vec<Entry> = Vec::new();
    let mut truncated = false;

    if !root.is_dir() {
        return Snapshot {
            root: root.to_path_buf(),
            entries,
            truncated: false,
            duration_ms: started.elapsed().as_millis() as u64,
        };
    }

    for result in walker(root, max_depth) {
        // Checked before the entry is taken, not after the walk: the cap exists to
        // bound what this loop holds in memory, so a version that collected the
        // whole tree and trimmed it afterwards would produce the same snapshot
        // while defeating the point.
        if entries.len() >= max_entries {
            truncated = true;
            break;
        }
        if started.elapsed() > WALK_BUDGET {
            truncated = true;
            tracing::warn!(
                "file index walk of {} exceeded its budget; reporting {} entries",
                root.display(),
                entries.len()
            );
            break;
        }

        // An unreadable directory is normal — a permission-denied subtree must not
        // abort the whole walk.
        let Ok(entry) = result else { continue };

        let Ok(relative) = entry.path().strip_prefix(root) else {
            continue;
        };
        // Skip the root itself.
        if relative.as_os_str().is_empty() {
            continue;
        }

        let is_dir = entry.file_type().is_some_and(|t| t.is_dir());

        // A directory sitting at the depth cap was yielded but never read into, so
        // everything below it is missing. `truncated` is what stops the UI showing a
        // partial index as the whole project, so it has to cover the depth bound and
        // not only the entry count — otherwise a deep tree comes back short and
        // claims to be complete, which is the silent version of the same defect.
        //
        // The extra `read_dir` happens only at the boundary, which in production is
        // depth 24. It errs towards claiming truncation: a directory down there whose
        // children are all ignored would report partial results that are in fact
        // complete. The opposite error is the one that cannot be noticed.
        if is_dir && entry.depth() >= max_depth && has_any_child(entry.path()) {
            truncated = true;
        }

        // Lossy is acceptable: a path that is not valid UTF-8 cannot be typed into
        // a completion box anyway, and dropping it silently would be worse than
        // showing its lossy form.
        let lossy = relative.to_string_lossy();
        let spelled_as_on_disk = relative.to_str().is_some()
            && (std::path::MAIN_SEPARATOR == '\\' || !lossy.contains('\\'));
        let path = lossy.replace('\\', "/");
        entries.push(Entry {
            path,
            is_dir,
            spelled_as_on_disk,
        });
    }

    // Sorted so the snapshot is deterministic and directory listing scans
    // predictably.
    entries.sort_by(|a, b| a.path.cmp(&b.path));

    Snapshot {
        root: root.to_path_buf(),
        entries,
        truncated,
        duration_ms: started.elapsed().as_millis() as u64,
    }
}

/// Git's own ignore rules, asked one child at a time about one directory.
///
/// This is the explorer's question — which rows of a directory listing should
/// say "ignored" — and it is answered by ripgrep's matcher rather than a
/// hand-rolled one, because the module header's argument about how intricate
/// gitignore semantics are applies to a file tree exactly as it does to
/// completion. What is deliberate is which of that crate's two doors it comes
/// through: the walker enumerates what is *not* ignored, so a listing built by
/// diffing against it answers "does git ignore this" with "was this name
/// missing from a second enumeration" — and the three paragraphs below are the
/// three ways those two come apart. The matcher answers the one that was asked.
///
/// **Only git's own files are consulted.** `.ignore` is ripgrep's convention
/// and git has never read one, so a rule out of it marking a row "ignored" is a
/// statement about git that git does not make — and outside a repository it
/// makes it anyway, because `require_git` gates git's rules and not that file's.
/// The index walk still honours `.ignore`; it is fighting completion noise and
/// claims nothing about git, so the two answering differently is the point
/// rather than a defect.
///
/// **The matcher is rooted at the repository**, not at the directory being
/// listed, because a rule matches the path it names: `target/` matches `target`
/// and not `target/debug`. Rooted at the repository, the descent finds `target`
/// excluded and stops there, which is git's own rule — nothing under a
/// directory git excludes can be re-included. Rooted at `target`, every child
/// of it read as tracked.
///
/// **Absence is never the evidence.** Each child is asked about by name, so a
/// child whose type could not be read, and a child created after a walk had
/// already gone past, are no longer indistinguishable from a child git
/// excludes. An unanswerable question is `false`: this is only ever a claim
/// that something *was* observed.
///
/// Hidden is the caller's separate fact, read off the filename. `.gitignore`
/// and `.git` are both hidden and neither is ignored, and folding the two
/// together would badge every dot-file as forgotten by git.
pub struct GitIgnores {
    /// `None` when no repository contains the directory. Where there is no git
    /// there is nothing to ask and nothing is claimed, whatever `.gitignore`
    /// files happen to be lying around.
    rules: Option<Rules>,
    /// The listed directory, with no link in its path.
    dir: PathBuf,
    /// Git excludes the directory, or one it is in, and so everything in it.
    excluded: bool,
}

impl GitIgnores {
    /// Load the rules that apply to the children of `dir`.
    pub fn for_directory(dir: &Path) -> Self {
        let nothing = || GitIgnores {
            rules: None,
            dir: PathBuf::new(),
            excluded: false,
        };
        // Canonical on both sides or the prefix will not strip. A project
        // reached through a symlink is the ordinary case on macOS, where
        // `/tmp` is one and every temporary directory a test makes is under it.
        let Ok(dir) = dir.canonicalize() else {
            return nothing();
        };
        let Some(repo) = repository_root(&dir) else {
            return nothing();
        };
        let Ok(prefix) = dir.strip_prefix(&repo).map(Path::to_path_buf) else {
            return nothing();
        };

        // Hidden is not asked here: it is the caller's own fact, and answering it would
        // return one bool for two questions.
        let mut rules = Rules::new(false);
        let mut at = repo;
        let mut excluded = false;
        rules.enter(&at);
        for name in &prefix {
            at.push(name);
            if rules.matched(&at, &at, true).is_ignore() {
                excluded = true;
                break;
            }
            rules.enter(&at);
        }
        GitIgnores {
            rules: Some(rules),
            dir,
            excluded,
        }
    }

    /// True only where git's rules were observed to exclude `name`.
    ///
    /// `is_dir` is the child's own type with no symlink followed, which is how
    /// git reads it — `target/` does not match a link that points at a
    /// directory. A type that could not be read should arrive as `false`, which
    /// under-claims, the one direction this answer is allowed to be wrong in.
    pub fn ignores(&self, name: &OsStr, is_dir: bool) -> bool {
        let Some(rules) = &self.rules else {
            return false;
        };
        let path = self.dir.join(name);
        self.excluded || rules.matched(&path, &path, is_dir).is_ignore()
    }
}

/// The repository containing `dir`, found the way git finds one.
///
/// `.git` is a directory in a clone and a file in a linked worktree, so its
/// existence rather than its type is the test. Only `.git` counts: a `.jj`
/// repository with no git inside it is not one git has any rules about, and
/// what this module reports is read as a statement about git.
fn repository_root(dir: &Path) -> Option<PathBuf> {
    let mut at = Some(dir);
    while let Some(current) = at {
        if current.join(".git").exists() {
            return Some(current.to_path_buf());
        }
        at = current.parent();
    }
    None
}

/// Split composer input at the `@` that starts a path reference.
///
/// Returns the byte index of the `@` and the query after it, so the caller can
/// replace exactly that span when a completion is accepted.
///
/// Only a `@` at the start or after whitespace counts, so an email address does
/// not open a file picker mid-sentence.
pub fn at_path_query(input: &str, cursor: usize) -> Option<(usize, &str)> {
    let cursor = cursor.min(input.len());
    if !input.is_char_boundary(cursor) {
        return None;
    }
    let before = &input[..cursor];

    let at = before.rfind('@')?;
    // Must start a token.
    if at > 0 {
        let preceding = before[..at].chars().next_back()?;
        if !preceding.is_whitespace() {
            return None;
        }
    }

    let query = &before[at + 1..];
    // A space ends the reference.
    if query.contains(char::is_whitespace) {
        return None;
    }
    Some((at, query))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use std::ffi::OsString;

    /// A project tree containing the things that normally pollute an index.
    fn project() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();

        let write = |rel: &str| {
            let path = root.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, b"x").unwrap();
        };

        write("Cargo.toml");
        write("README.md");
        write("src/main.rs");
        write("src/lib.rs");
        write("src/agent/profile.rs");
        write("ui/src/app.tsx");
        write("docs/DESIGN.md");

        // The noise a real project has.
        write("target/debug/binary");
        write("node_modules/react/index.js");
        write(".env.local");
        write("build/out.js");

        std::fs::write(
            root.join(".gitignore"),
            "target/\nnode_modules/\nbuild/\n.env.local\n",
        )
        .unwrap();

        dir
    }

    fn indexed() -> (tempfile::TempDir, FileIndex) {
        let dir = project();
        let index = FileIndex::new();
        index.rebuild(dir.path());
        (dir, index)
    }

    #[test]
    fn indexes_project_files() {
        let (_dir, index) = indexed();
        let paths: Vec<String> = index
            .snapshot()
            .entries
            .iter()
            .map(|e| e.path.clone())
            .collect();

        for expected in [
            "Cargo.toml",
            "src/main.rs",
            "src/agent/profile.rs",
            "ui/src/app.tsx",
        ] {
            assert!(paths.contains(&expected.to_string()), "{expected} missing");
        }
    }

    #[test]
    fn honours_gitignore() {
        // The whole reason for using ripgrep's walker: a completion list full of
        // node_modules is worse than no completion at all.
        let (_dir, index) = indexed();
        let paths: Vec<String> = index
            .snapshot()
            .entries
            .iter()
            .map(|e| e.path.clone())
            .collect();

        for ignored in ["target", "node_modules", "build", ".env.local"] {
            assert!(
                !paths.iter().any(|p| p.starts_with(ignored)),
                "{ignored} was indexed despite .gitignore"
            );
        }
    }

    #[test]
    fn records_directories_as_well_as_files() {
        let (_dir, index) = indexed();
        let snapshot = index.snapshot();
        assert!(snapshot.dir_count() > 0, "no directories indexed");
        assert!(snapshot.file_count() > 0, "no files indexed");
        assert!(snapshot
            .entries
            .iter()
            .any(|e| e.is_dir && e.path == "src/agent"));
    }

    #[test]
    fn paths_are_relative_with_forward_slashes() {
        let (_dir, index) = indexed();
        for entry in &index.snapshot().entries {
            assert!(!entry.path.starts_with('/'), "{} is absolute", entry.path);
            assert!(!entry.path.contains('\\'), "{} has a backslash", entry.path);
        }
    }

    #[test]
    fn completes_a_fuzzy_query_to_the_right_file() {
        let (_dir, index) = indexed();
        let results = index.complete("prof", Want::Files, None, 5);
        assert!(!results.is_empty());
        assert_eq!(results[0].path, "src/agent/profile.rs");
        // Positions come back so the UI can highlight the match.
        assert_eq!(results[0].positions.len(), 4);
    }

    #[test]
    fn files_only_excludes_directories() {
        // `@path` attaches a file; offering a directory would attach nothing.
        let (_dir, index) = indexed();
        for result in index.complete("src", Want::Files, None, 20) {
            assert!(!result.is_dir, "{} is a directory", result.path);
        }
    }

    #[test]
    fn dirs_only_excludes_files() {
        // Completing `cd` must not offer a file.
        let (_dir, index) = indexed();
        let results = index.complete("src", Want::Dirs, None, 20);
        assert!(!results.is_empty());
        for result in &results {
            assert!(result.is_dir, "{} is a file", result.path);
        }
    }

    #[test]
    fn scoping_to_a_directory_excludes_everything_else() {
        // A pane's cwd matters: completing inside ui/ must not offer src/.
        let (_dir, index) = indexed();
        let results = index.complete("app", Want::Files, Some("ui"), 10);
        assert!(!results.is_empty());
        for result in &results {
            assert!(
                result.path.starts_with("ui/"),
                "{} escaped the scope",
                result.path
            );
        }
    }

    #[test]
    fn a_trailing_slash_lists_a_directory_instead_of_matching_it() {
        // `@src/` means "what is in src", not "fuzzy-match the word src".
        let (_dir, index) = indexed();
        let results = index.complete("src/", Want::Any, None, 20);

        assert!(!results.is_empty());
        for result in &results {
            assert!(result.path.starts_with("src/"));
            let rest = result.path.strip_prefix("src/").unwrap();
            assert!(
                !rest.contains('/'),
                "{} is not an immediate child",
                result.path
            );
        }
        // Directories before files.
        let first_file = results.iter().position(|r| !r.is_dir);
        let last_dir = results.iter().rposition(|r| r.is_dir);
        if let (Some(f), Some(d)) = (first_file, last_dir) {
            assert!(d < f, "directories should be listed before files");
        }
    }

    #[test]
    fn an_empty_query_returns_something_useful() {
        let (_dir, index) = indexed();
        let results = index.complete("", Want::Files, None, 5);
        assert_eq!(results.len(), 5, "an empty query should still list files");
    }

    #[test]
    fn a_query_matching_nothing_returns_nothing() {
        let (_dir, index) = indexed();
        assert!(index.complete("zzzqqqxxx", Want::Files, None, 5).is_empty());
    }

    #[test]
    fn respects_the_result_limit() {
        let (_dir, index) = indexed();
        assert!(index.complete("s", Want::Any, None, 2).len() <= 2);
    }

    #[test]
    fn an_index_of_a_missing_directory_is_empty_not_an_error() {
        let index = FileIndex::new();
        let snapshot = index.rebuild(Path::new("/nonexistent/tervin/project"));
        assert!(snapshot.entries.is_empty());
        assert!(!snapshot.truncated);
    }

    #[test]
    fn querying_before_any_rebuild_returns_nothing() {
        // Completion must be safe to call during startup.
        let index = FileIndex::new();
        assert!(index.complete("anything", Want::Any, None, 10).is_empty());
    }

    #[test]
    fn a_rebuild_replaces_the_snapshot_atomically() {
        let dir = project();
        let index = FileIndex::new();
        index.rebuild(dir.path());

        // Hold a snapshot across a rebuild: it must stay valid and unchanged.
        let held = index.snapshot();
        let before = held.entries.len();

        std::fs::write(dir.path().join("src/added.rs"), b"x").unwrap();
        index.rebuild(dir.path());

        assert_eq!(
            held.entries.len(),
            before,
            "a held snapshot must not mutate"
        );
        assert!(
            index.snapshot().entries.len() > before,
            "the new snapshot should include the added file"
        );
    }

    #[test]
    fn a_walk_that_lands_late_does_not_replace_the_project_asked_for_after_it() {
        // The failure this refuses, reached the way the app reaches it: the startup
        // walk of a large project is still going when a `cd` into a small one starts
        // and finishes a second walk. Both walks below are real walks of real
        // directories on real threads. What the test controls is only *when* each is
        // allowed to install, which it does by holding the write lock the code itself
        // takes — so the two threads are stopped exactly where two overlapping
        // rebuilds meet.
        let index = FileIndex::new();
        let first = project();
        let second = tempfile::tempdir().unwrap();
        std::fs::write(second.path().join("only.txt"), b"x").unwrap();

        // Twenty overlaps rather than one, and the number is about what the lock can
        // and cannot force. It can hold both walks until both have been asked for,
        // which is the overlap; it cannot decide which of the two waiters is woken
        // first, because `parking_lot`'s `RwLock` is not fair and nothing here should
        // want it to be. The claim is exactly that the wake order does not matter — so
        // one pass proves it for whichever order happened to occur, and a run without
        // the ticket check comes down to twenty coin flips.
        for round in 1..=20 {
            let held = index.snapshot.write();

            let earlier = index.clone();
            let earlier_root = first.path().to_path_buf();
            let earlier_walk = std::thread::spawn(move || earlier.rebuild(&earlier_root));
            // The ticket is taken as the first thing `rebuild` does, so the counter
            // moving is the earlier walk having been *asked for* — which is the
            // ordering the rule is about, and the only ordering this test needs.
            let before = (round - 1) * 2;
            while index.requested.load(Ordering::SeqCst) < before + 1 {
                std::thread::yield_now();
            }

            let later = index.clone();
            let later_root = second.path().to_path_buf();
            let later_walk = std::thread::spawn(move || later.rebuild(&later_root));
            while index.requested.load(Ordering::SeqCst) < before + 2 {
                std::thread::yield_now();
            }

            drop(held);
            let walked = earlier_walk.join().expect("the earlier walk panicked");
            later_walk.join().expect("the later walk panicked");

            assert_eq!(
                index.snapshot().root,
                second.path(),
                "round {round}: the index describes the project asked about first, \
                 not the one asked about last"
            );
            // And the earlier walk still answers for what it found, which is what its
            // caller reports: skipping the install is not the same as having walked
            // nothing.
            assert_eq!(walked.root, first.path());
        }
    }

    #[test]
    fn a_walk_asked_for_first_and_started_last_does_not_replace_the_later_request() {
        // The startup walk's shape: asked for when the state is built, started when its
        // thread gets to run. A project change in between is asked for later and must
        // win even though its walk starts, and finishes, first.
        let index = FileIndex::new();
        let startup = project();
        let changed = tempfile::tempdir().unwrap();
        std::fs::write(changed.path().join("only.txt"), b"x").unwrap();

        let asked_first = index.ticket();
        index.rebuild(changed.path());
        let walked = index.rebuild_with(asked_first, startup.path());

        assert_eq!(
            index.snapshot().root,
            changed.path(),
            "a walk asked for before the project change replaced it by starting after it"
        );
        assert_eq!(
            walked.root,
            startup.path(),
            "the late walk still reports what it found"
        );
    }

    #[test]
    fn does_not_follow_symlinks_out_of_the_tree() {
        // Two links, because they fail in different ways and only one of them is
        // caught by anything other than `follow_links(false)`.
        //
        // `loop` points at the walk root, so following it is a cycle and the walk
        // would never end on the depth cap alone. `escape` points sideways at a
        // directory that is not part of the project at all: following that one
        // terminates perfectly happily and quietly indexes somebody else's files
        // under a project-relative path, which is the failure the name of this test
        // is about.
        let dir = project();
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("private.txt"), b"x").unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.path(), dir.path().join("loop")).ok();
            std::os::unix::fs::symlink(outside.path(), dir.path().join("escape")).ok();
        }

        let index = FileIndex::new();
        let snapshot = index.rebuild(dir.path());

        // Reaching this line means the walk terminated. Each link is itself indexed,
        // as an ordinary non-directory entry — that is what an unfollowed symlink
        // looks like — and nothing may appear beneath either one.
        let through: Vec<&String> = snapshot
            .entries
            .iter()
            .map(|e| &e.path)
            .filter(|p| p.starts_with("loop/") || p.starts_with("escape/"))
            .collect();
        assert!(
            through.is_empty(),
            "the walk went through a symlink: {through:?}"
        );
        assert!(
            !snapshot.entries.iter().any(|e| e.path.contains("private")),
            "a file from outside the project was indexed"
        );
        // And the project itself is still indexed, so the assertions above are about
        // the links rather than about an empty snapshot.
        assert!(snapshot.entries.iter().any(|e| e.path == "src/main.rs"));
    }

    // ------------------------------------------------------------ the bounds

    /// A flat tree of exactly `files` entries, so a count is a fact rather than an
    /// estimate. No `.gitignore` and no hidden names, because the point here is the
    /// bound and not the ignore rules.
    fn flat_tree(files: usize) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..files {
            std::fs::write(dir.path().join(format!("f{i:03}.rs")), b"x").unwrap();
        }
        dir
    }

    #[test]
    fn a_walk_of_a_tree_larger_than_the_cap_holds_exactly_the_cap_and_says_so() {
        // The cap here is injected, not `MAX_ENTRIES`: 200,001 real files would cost
        // seconds of suite time to prove a `>=`. The numbers below are a test's
        // bounds and say nothing about the product's.
        //
        // What this catches is a cap that stopped bounding the snapshot — dropped,
        // inverted, or moved somewhere it no longer applies. What it cannot catch is
        // a cap applied *after* the whole tree was collected: the entry list and the
        // flag come out identical either way, and only the memory the walk held while
        // it ran differs. That is why the check sits where it does, with a comment
        // saying so; a reviewer moving it should know this test would still pass.
        const CAP: usize = 8;
        const FILES: usize = 25;

        let dir = flat_tree(FILES);
        let capped = walk_bounded(dir.path(), CAP, MAX_DEPTH);

        assert_eq!(
            capped.entries.len(),
            CAP,
            "a cap of {CAP} returned {} entries",
            capped.entries.len()
        );
        assert!(
            capped.truncated,
            "the walk hit its cap and reported a complete index"
        );

        // And the same tree walked without a meaningful cap returns all of it, so the
        // count above is the cap doing the work rather than a tree that was never
        // built or an ignore rule quietly eating it.
        let full = walk_bounded(dir.path(), MAX_ENTRIES, MAX_DEPTH);
        assert_eq!(
            full.entries.len(),
            FILES,
            "the tree itself is not what I built"
        );
        assert!(
            !full.truncated,
            "an uncapped walk of {FILES} entries truncated"
        );
    }

    #[test]
    fn a_tree_deeper_than_the_depth_cap_is_truncated_not_followed() {
        // `follow_links(false)` is what makes the symlink-cycle argument hold, and
        // this is the bound it defers to. A depth cap that stopped applying would let
        // any deep tree — a symlinked one included — run to whatever the entry cap is.
        const CAP: usize = 3;
        const LEVELS: usize = 8;

        let dir = tempfile::tempdir().unwrap();
        let mut deep = dir.path().to_path_buf();
        for level in 1..=LEVELS {
            deep = deep.join(format!("d{level}"));
        }
        std::fs::create_dir_all(&deep).unwrap();
        std::fs::write(deep.join("bottom.rs"), b"x").unwrap();

        let snapshot = walk_bounded(dir.path(), MAX_ENTRIES, CAP);

        let deepest = snapshot
            .entries
            .iter()
            .map(|e| e.path.split('/').count())
            .max()
            .unwrap_or(0);
        assert_eq!(
            deepest, CAP,
            "walked to depth {deepest} under a cap of {CAP}"
        );
        assert!(
            snapshot.entries.iter().any(|e| e.path == "d1/d2/d3"),
            "the walk stopped short of its own cap"
        );
        assert!(
            !snapshot
                .entries
                .iter()
                .any(|e| e.path.starts_with("d1/d2/d3/")),
            "something below the depth cap was indexed: {:?}",
            snapshot.entries.iter().map(|e| &e.path).collect::<Vec<_>>()
        );
        // The tree really is deeper than the cap — it is the walk that stopped, not
        // the filesystem that ran out.
        assert!(deep.join("bottom.rs").exists());
        assert!(
            snapshot.truncated,
            "a depth-capped walk returned an index that claims to be complete"
        );
    }

    // --------------------------------------------- gitignore, one directory

    /// `git init`, or `None` when there is no git to run — in which case the
    /// caller returns early: the behaviour inside a repository is the thing
    /// under test, and it cannot be observed without one.
    fn git_init(dir: &Path) -> Option<()> {
        match std::process::Command::new("git")
            .args(["init", "--quiet"])
            .current_dir(dir)
            .status()
        {
            Ok(status) => {
                assert!(status.success(), "git init failed in {}", dir.display());
                Some(())
            }
            Err(_) => None,
        }
    }

    /// Whether git itself calls `path` ignored, asked of the real binary.
    ///
    /// The claim under test is "git ignores this", so the second opinion is
    /// git's own. `check-ignore` exits 0 for an ignored path and 1 for one it
    /// tracks or could track; anything else is git failing to answer, and the
    /// caller must not read a verdict into it.
    fn git_says_ignored(repo: &Path, path: &Path) -> Option<bool> {
        let status = std::process::Command::new("git")
            .args(["check-ignore", "--quiet"])
            .arg(path)
            .current_dir(repo)
            .status()
            .ok()?;
        match status.code() {
            Some(0) => Some(true),
            Some(1) => Some(false),
            _ => None,
        }
    }

    /// Ask about a directory's children by name, the way the explorer does.
    fn ignored_children(dir: &Path) -> HashSet<OsString> {
        let rules = GitIgnores::for_directory(dir);
        let Ok(read) = std::fs::read_dir(dir) else {
            return HashSet::new();
        };
        read.flatten()
            .filter(|item| {
                let is_dir = item.file_type().is_ok_and(|t| t.is_dir());
                rules.ignores(&item.file_name(), is_dir)
            })
            .map(|item| item.file_name())
            .collect()
    }

    #[test]
    fn a_gitignored_directory_is_reported_ignored_and_a_tracked_one_is_not() {
        // The explorer's question: which of a directory's rows should say
        // "ignored". `project()` carries the real noise and a real .gitignore.
        let dir = project();
        if git_init(dir.path()).is_none() {
            return;
        }

        let ignored = ignored_children(dir.path());
        for name in ["target", "node_modules", "build"] {
            assert!(
                ignored.contains(OsStr::new(name)),
                "{name} is gitignored and read as tracked"
            );
        }
        for name in ["src", "ui", "docs", "Cargo.toml", "README.md"] {
            assert!(
                !ignored.contains(OsStr::new(name)),
                "{name} is not ignored and was reported as gitignored"
            );
        }
    }

    #[test]
    fn a_dotfile_is_not_ignored_because_hidden_and_ignored_are_separate_facts() {
        // The caller already reads hidden off the filename; collapsing the two
        // facts here would badge every dotfile as gitignored.
        let dir = project();
        if git_init(dir.path()).is_none() {
            return;
        }

        let ignored = ignored_children(dir.path());
        // Hidden but not ignored.
        assert!(
            !ignored.contains(OsStr::new(".gitignore")),
            ".gitignore is hidden, not ignored, and must not read as gitignored"
        );
        // Hidden and ignored — `project()`'s .gitignore names `.env.local`.
        assert!(
            ignored.contains(OsStr::new(".env.local")),
            ".env.local is gitignored and read as tracked"
        );
    }

    #[test]
    fn outside_a_git_repository_a_gitignore_marks_nothing() {
        // `project()` writes a .gitignore but no repository exists around it.
        // The index honours the file anyway — `require_git(false)`, against
        // completion noise — but this answer claims that *git* ignores
        // something, and with no repository git ignores nothing.
        let dir = project();
        assert!(
            ignored_children(dir.path()).is_empty(),
            "something read as gitignored outside any git repository"
        );
    }

    #[test]
    fn a_ripgrep_ignore_file_marks_nothing_because_git_never_reads_one() {
        // `.ignore` is ripgrep's convention. A rule out of it excluding a row
        // is a claim about git that git does not make, and the walker that used
        // to answer this made it both inside a repository and outside one,
        // where `require_git` gates git's rules and not that file's.
        let dir = tempfile::tempdir().unwrap();
        if git_init(dir.path()).is_none() {
            return;
        }
        std::fs::write(dir.path().join(".ignore"), "vendor/\n").unwrap();
        std::fs::create_dir_all(dir.path().join("vendor")).unwrap();
        // Content, so git's own answer is about a directory a clone carries
        // rather than about one git would not record either way.
        std::fs::write(dir.path().join("vendor/lib.rs"), b"x").unwrap();

        assert_eq!(
            git_says_ignored(dir.path(), &dir.path().join("vendor")),
            Some(false),
            "the premise moved: git now reads .ignore files"
        );
        assert!(
            !ignored_children(dir.path()).contains(OsStr::new("vendor")),
            "a .ignore rule made the tree say git ignores a directory git tracks"
        );
    }

    #[test]
    fn every_child_of_an_ignored_directory_is_ignored_too() {
        // git's rule: nothing under an excluded directory can be re-included,
        // and `git check-ignore` says so for each of these. A matcher rooted at
        // the directory being listed cannot see it, because the pattern
        // `target/` matches `target` and not `target/debug`.
        let dir = tempfile::tempdir().unwrap();
        if git_init(dir.path()).is_none() {
            return;
        }
        std::fs::write(dir.path().join(".gitignore"), "target/\n").unwrap();
        std::fs::create_dir_all(dir.path().join("target/debug")).unwrap();
        std::fs::write(dir.path().join("target/CACHEDIR.TAG"), b"x").unwrap();

        for child in ["debug", "CACHEDIR.TAG"] {
            assert_eq!(
                git_says_ignored(dir.path(), &dir.path().join("target").join(child)),
                Some(true),
                "the premise moved: git no longer ignores {child} inside an ignored directory"
            );
        }

        let ignored = ignored_children(&dir.path().join("target"));
        for child in ["debug", "CACHEDIR.TAG"] {
            assert!(
                ignored.contains(OsStr::new(child)),
                "{child} lives inside an ignored directory and read as tracked"
            );
        }
    }

    #[test]
    fn the_git_directory_itself_reads_as_hidden_not_ignored() {
        // No .gitignore names `.git`, and git does not report it ignored
        // either. If this fails, the fix is not to let a directory no
        // .gitignore mentions read as gitignored.
        let dir = project();
        if git_init(dir.path()).is_none() {
            return;
        }
        assert!(
            !ignored_children(dir.path()).contains(OsStr::new(".git")),
            ".git read as gitignored"
        );
    }

    #[test]
    fn a_parent_directorys_gitignore_applies_when_listing_a_subdirectory() {
        // The explorer asks one directory at a time, so most calls are rooted
        // below the .gitignore doing the work; rooting the matcher at the
        // repository is what carries a root rule down to a subdirectory.
        let dir = tempfile::tempdir().unwrap();
        if git_init(dir.path()).is_none() {
            return;
        }
        std::fs::write(dir.path().join(".gitignore"), "generated/\n").unwrap();
        std::fs::create_dir_all(dir.path().join("src/generated")).unwrap();
        std::fs::write(dir.path().join("src/generated/out.rs"), b"x").unwrap();
        std::fs::write(dir.path().join("src/main.rs"), b"x").unwrap();

        let ignored = ignored_children(&dir.path().join("src"));
        assert!(
            ignored.contains(OsStr::new("generated")),
            "a rule from the parent .gitignore was not applied one level down"
        );
        assert!(!ignored.contains(OsStr::new("main.rs")));
    }

    #[test]
    fn a_name_that_is_not_on_disk_is_not_reported_ignored() {
        // The shape this replaced diffed a listing against a walk, so a child
        // the walk never yielded — one it could not stat, one created while it
        // was running — arrived as ignored. Asking by name cannot do that: a
        // name with no rule against it answers false whether or not anything is
        // there. The rule that does exist still answers, so the two are told
        // apart rather than both being false for the same uninformative reason.
        let dir = tempfile::tempdir().unwrap();
        if git_init(dir.path()).is_none() {
            return;
        }
        std::fs::write(dir.path().join(".gitignore"), "target/\n").unwrap();

        let rules = GitIgnores::for_directory(dir.path());
        assert!(!rules.ignores(OsStr::new("appeared-mid-walk.rs"), false));
        assert!(!rules.ignores(OsStr::new("unreadable"), false));
        assert!(rules.ignores(OsStr::new("target"), true));
    }

    #[test]
    fn a_directory_that_is_not_there_marks_nothing() {
        // Nothing claimed rather than an error: the caller has a listing to
        // produce either way, and a path that cannot be canonicalised is not
        // evidence that git ignores anything.
        let rules = GitIgnores::for_directory(Path::new("/nonexistent/tervin/project"));
        assert!(!rules.ignores(OsStr::new("src"), true));
    }

    // ------------------------------------------------------------ @ parsing

    #[test]
    fn finds_an_at_path_query() {
        assert_eq!(at_path_query("look at @src/ma", 15), Some((8, "src/ma")));
        assert_eq!(at_path_query("@Cargo", 6), Some((0, "Cargo")));
        // A bare `@` opens the picker with everything.
        assert_eq!(at_path_query("@", 1), Some((0, "")));
    }

    #[test]
    fn ignores_an_at_that_does_not_start_a_token() {
        // An email address must not open a file picker.
        assert_eq!(at_path_query("mail dev@example.com", 20), None);
        assert_eq!(at_path_query("@scope/pkg", 10), Some((0, "scope/pkg")));
        assert_eq!(
            at_path_query("npm i @scope/pkg", 16),
            Some((6, "scope/pkg"))
        );
    }

    #[test]
    fn a_space_ends_an_at_reference() {
        assert_eq!(at_path_query("@src/main.rs and then", 21), None);
    }

    #[test]
    fn at_parsing_respects_the_cursor() {
        // Typing before an existing reference must complete the one being typed.
        let input = "@one @two";
        assert_eq!(at_path_query(input, 4), Some((0, "one")));
        assert_eq!(at_path_query(input, 9), Some((5, "two")));
    }

    #[test]
    fn at_parsing_is_safe_at_the_boundaries() {
        assert_eq!(at_path_query("", 0), None);
        assert_eq!(at_path_query("no at sign", 99), None);
        // A cursor inside a multi-byte character must not panic.
        assert_eq!(at_path_query("@日本語", 2), None);
    }

    #[test]
    fn indexing_this_repository_is_fast_enough_to_do_on_startup() {
        // The real thing, on a real tree with a real .gitignore.
        let repo = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(|p| p.parent())
            .map(Path::to_path_buf);
        let Some(repo) = repo.filter(|p| p.join("Cargo.toml").exists()) else {
            return;
        };

        let index = FileIndex::new();
        let snapshot = index.rebuild(&repo);

        assert!(snapshot.file_count() > 10, "indexed too little to be real");
        // `target/` and `node_modules/` are the whole reason for the ignore walker.
        for noise in ["target/", "node_modules/"] {
            assert!(
                !snapshot.entries.iter().any(|e| e.path.starts_with(noise)),
                "{noise} leaked into the index"
            );
        }
        assert!(
            snapshot.duration_ms < 10_000,
            "indexing took {}ms",
            snapshot.duration_ms
        );

        // And the thing it exists for: finding a real file by a squashed query.
        let hits = index.complete("sesman", Want::Files, None, 5);
        assert!(
            hits.iter().any(|h| h.path.contains("session-manager")),
            "did not find session-manager: {:?}",
            hits.iter().map(|h| &h.path).collect::<Vec<_>>()
        );
    }
}

#[cfg(test)]
mod protection_tests {
    use super::*;
    // The list the walker does not need but its tests do: they assert the refusal for
    // every name on it, so a name added in `tervin-core` is covered here without an
    // edit — which is the point of there being one list.
    use tervin_core::paths::PROTECTED_HOME_DIRS;

    fn home() -> PathBuf {
        dirs::home_dir().expect("no home directory")
    }

    #[test]
    fn indexing_the_home_directory_does_not_descend_into_protected_folders() {
        // The bug this exists for: a project root of `~` walked `~/Music`, and macOS
        // asked the user for access to their media library — from a terminal.
        let root = home();
        for name in PROTECTED_HOME_DIRS {
            assert!(
                protects(&root, &root.join(name)),
                "walking ~ must not descend into ~/{name}"
            );
        }
    }

    #[test]
    fn a_project_inside_a_protected_folder_is_still_indexed() {
        // Someone who opened `~/Documents/project` asked for it. One expected prompt
        // for a directory they named is not the same problem at all.
        let documents = home().join("Documents");
        let project = documents.join("project");
        assert!(
            !protects(&project, &documents),
            "opening a project inside Documents must still work"
        );
        // And its own subdirectories are unaffected.
        assert!(!protects(&project, &project.join("src")));
    }

    #[test]
    fn only_direct_children_of_home_are_protected() {
        // A directory that merely shares a name is not the protected one.
        let root = home();
        assert!(
            !protects(&root, &root.join("code").join("Music")),
            "~/code/Music is not the media library"
        );
        assert!(!protects(&root, &root.join("Projects")));
    }

    #[test]
    fn a_root_outside_the_home_directory_is_never_affected() {
        let root = PathBuf::from("/opt/work");
        assert!(!protects(&root, &root.join("Documents")));
        assert!(!protects(&root, Path::new("/etc")));
    }

    #[test]
    fn the_walk_of_a_home_directory_skips_protected_subtrees() {
        // End to end through the real walker, with a fake home-like layout. Uses the
        // real home so the protection logic is exercised rather than stubbed; the
        // assertion is only that nothing under a protected folder appears.
        let home = home();
        let snapshot = walk(&home);
        for entry in &snapshot.entries {
            let Ok(relative) = Path::new(&entry.path).strip_prefix(&home) else {
                continue;
            };
            let first = relative
                .components()
                .next()
                .map(|c| c.as_os_str().to_string_lossy().to_string())
                .unwrap_or_default();
            assert!(
                !PROTECTED_HOME_DIRS.contains(&first.as_str()),
                "the walk reached {}, which is inside a protected folder",
                entry.path
            );
        }
    }
}
