//! The ignore files that decide what a walk leaves out, read with a bound (#996).
//!
//! The `ignore` crate parses the patterns and matches them. What it does not offer is a say
//! in how its walker opens the files they come from: it opens whatever is at the name, follows
//! a link there and reads to the end. A `.gitignore` that was a link to `/dev/zero` filled the
//! memory, and one that was a FIFO never answered, both as soon as a folder was opened. So its
//! walker is told to read none, and they are read here, in the order it uses.
//!
//! **There is no gap between the check and the reading.** The descriptor is opened refusing a
//! link and without waiting, and what it turned out to be, and its size, are asked of that
//! descriptor. The look at the name before it only saves the opening of a file that is not
//! there. A file swapped in between costs at most [`MAX_RULES_BYTES`] of reading.
//!
//! The person's own global file (`core.excludesFile`) is still the crate's to read. No project
//! can change it, and it is very often a link into a folder of dotfiles.

use crate::grep;
use ignore::gitignore::{Gitignore, GitignoreBuilder};
use ignore::Match;
use std::path::{Path, PathBuf};

/// Largest ignore file read. The long ones people publish are a few kilobytes; this many bytes
/// of one-letter patterns compile in well under a second.
pub(crate) const MAX_RULES_BYTES: u64 = 256 * 1024;

/// The rules one directory adds.
struct Level {
    /// `.ignore`, `.gitignore` and `.git/info/exclude`: the first with a rule for a path has it.
    files: [Option<Gitignore>; 3],
}

impl Level {
    fn read(dir: &Path, dot_ignore: bool) -> Self {
        Self {
            files: [
                dot_ignore.then(|| patterns(dir, dir, ".ignore")).flatten(),
                patterns(dir, dir, ".gitignore"),
                git_dir(dir).and_then(|git| patterns(dir, &git.join("info"), "exclude")),
            ],
        }
    }
}

/// Every rule that applies in the directory a walk is in.
pub(crate) struct Rules {
    /// The outermost directory first, so the nearest rule is the last.
    levels: Vec<Level>,
    global: Gitignore,
    /// Whether `.ignore` counts. It is ripgrep's, and git has never read one.
    dot_ignore: bool,
}

impl Rules {
    pub(crate) fn new(dot_ignore: bool) -> Self {
        Self {
            levels: Vec::new(),
            global: Gitignore::global().0,
            dot_ignore,
        }
    }

    /// The rules of the directories above `dir`, up to the root of the disk.
    pub(crate) fn above(dir: &Path) -> Self {
        let mut rules = Self::new(true);
        let mut above: Vec<&Path> = dir.ancestors().skip(1).collect();
        above.reverse();
        for dir in above {
            rules.enter(dir);
        }
        rules
    }

    /// Add the rules of `dir`, which is in the directory entered last.
    pub(crate) fn enter(&mut self, dir: &Path) {
        self.levels.push(Level::read(dir, self.dot_ignore));
    }

    pub(crate) fn depth(&self) -> usize {
        self.levels.len()
    }

    /// Back out to where `depth` directories had been entered.
    pub(crate) fn leave_to(&mut self, depth: usize) {
        self.levels.truncate(depth);
    }

    /// What the rules say of `path`, which is in the directory entered last. `as_given` is the
    /// same path as the walk spells it, which is the one the global file is asked about.
    pub(crate) fn matched(&self, path: &Path, as_given: &Path, is_dir: bool) -> Match<()> {
        // Each kind of file outranks the next wherever it is, and within a kind the nearest.
        for kind in 0..3 {
            for level in self.levels.iter().rev() {
                let Some(rules) = &level.files[kind] else {
                    continue;
                };
                let said = rules.matched(path, is_dir);
                if !said.is_none() {
                    return said.map(|_| ());
                }
            }
        }
        self.global.matched(as_given, is_dir).map(|_| ())
    }
}

/// The patterns of the file `name` in `at`, for the paths below `dir`.
fn patterns(dir: &Path, at: &Path, name: &str) -> Option<Gitignore> {
    let bytes = read(at, name)?;
    let mut builder = GitignoreBuilder::new(dir);
    for (n, line) in bytes.split(|b| *b == b'\n').enumerate() {
        // A line that is not text, or not a pattern, costs itself and not the ones around it.
        let Ok(line) = std::str::from_utf8(line.strip_suffix(b"\r").unwrap_or(line)) else {
            continue;
        };
        let line = if n == 0 {
            line.trim_start_matches('\u{feff}')
        } else {
            line
        };
        let _ = builder.add_line(None, line);
    }
    builder.build().ok().filter(|rules| !rules.is_empty())
}

fn read(dir: &Path, name: &str) -> Option<Vec<u8>> {
    let path = dir.join(name);
    path.symlink_metadata().ok()?;
    let read = grep::read(dir, name, MAX_RULES_BYTES);
    if read.is_err() {
        tracing::warn!(
            "{} was not read: it is a link, not a regular file, too large, or not readable",
            path.display()
        );
    }
    read.ok()
}

/// The directory holding `info/exclude` for the repository that `dir` is the top of. In a
/// linked worktree `.git` is a file naming a directory whose `commondir` names it.
fn git_dir(dir: &Path) -> Option<PathBuf> {
    let git = dir.join(".git");
    if !git.metadata().ok()?.is_file() {
        return Some(git);
    }
    let first_line = |dir: &Path, name| {
        let text = String::from_utf8(read(dir, name)?).ok()?;
        text.lines().next().map(str::to_string)
    };
    let own = PathBuf::from(first_line(dir, ".git")?.strip_prefix("gitdir: ")?);
    let common = first_line(&own, "commondir")?;
    Some(if common.starts_with('.') {
        own.join(common)
    } else {
        PathBuf::from(common)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{walk, GitIgnores, MAX_DEPTH};
    use std::collections::BTreeSet;
    use std::fs;
    use std::time::Duration;

    fn put(path: &Path, bytes: &[u8]) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    fn listed(root: &Path) -> BTreeSet<PathBuf> {
        let found = walk(root).entries;
        found.iter().map(|e| PathBuf::from(&e.path)).collect()
    }

    /// What the crate's own walker lists: how a project was listed before #996.
    fn listed_by_the_crate(root: &Path) -> BTreeSet<PathBuf> {
        ignore::WalkBuilder::new(root)
            .max_depth(Some(MAX_DEPTH))
            .require_git(false)
            .build()
            .flatten()
            .filter_map(|e| Some(e.path().strip_prefix(root).ok()?.to_path_buf()))
            .filter(|p| !p.as_os_str().is_empty())
            .collect()
    }

    /// A project with every kind of rule, in a folder that has rules of its own.
    fn ordinary() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let at = |rel: &str| dir.path().join(rel);
        put(
            &at(".gitignore"),
            b"/project/from_above/\n*.above\n!kept.above\n",
        );
        put(&at(".ignore"), b"above_ignore\n");
        put(
            &at("project/.gitignore"),
            b"\xef\xbb\xbftarget/\r\n*.log\r\n!keep.log\r\n/only_here\nsrc/*.gen\n\xff\xfe\nspace \n!.shown\n!.hid/\n[bad\n**/deep/**\n",
        );
        put(&at("project/.ignore"), b"!run.log\nvendor/\n");
        put(&at("project/.git/info/exclude"), b"excluded\n!x.log\n");
        put(
            &at("project/sub/.gitignore"),
            b"!*.log\nkeep.log\nonly_sub\n",
        );
        put(&at("project/sub/.ignore"), b"!vendor/\n");
        put(&at("project/sub/repo/.git/info/exclude"), b"inner\n");
        for place in [
            "project",
            "project/sub",
            "project/sub/repo",
            "project/src",
            "project/target",
        ] {
            for name in [
                "a.txt",
                "a.log",
                "keep.log",
                "run.log",
                "x.log",
                "a.above",
                "kept.above",
                "only_here",
                "only_sub",
                "excluded",
                "inner",
                "space",
                "above_ignore",
                "a.gen",
                ".env",
                ".shown",
                ".hid/a",
                "vendor/a",
                "from_above/a",
                "deep/a/b",
                "target_/a",
            ] {
                put(&at(place).join(name), b"x");
            }
        }
        dir
    }

    #[test]
    fn an_ordinary_project_lists_exactly_what_the_crate_lists() {
        let dir = ordinary();
        let this = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        for root in [
            dir.path().to_path_buf(),
            dir.path().join("project"),
            // Opened below the rules that decide, and inside a folder they leave out.
            dir.path().join("project/sub"),
            dir.path().join("project/target"),
            this,
        ] {
            let ours = listed(&root);
            assert!(
                ours.len() > 5,
                "{} lists too little to compare",
                root.display()
            );
            assert_eq!(ours, listed_by_the_crate(&root), "{}", root.display());
        }
    }

    #[test]
    fn a_linked_worktree_reads_the_exclude_file_of_its_repository() {
        let dir = tempfile::tempdir().unwrap();
        let main = dir.path().join("main/.git");
        let own = main.join("worktrees/w");
        put(&main.join("info/exclude"), b"excluded\n");
        put(&own.join("commondir"), b"../..\n");
        let tree = dir.path().join("w");
        put(
            &tree.join(".git"),
            format!("gitdir: {}\n", own.display()).as_bytes(),
        );
        put(&tree.join("excluded"), b"x");
        put(&tree.join("a.txt"), b"x");
        assert_eq!(listed(&tree), BTreeSet::from([PathBuf::from("a.txt")]));
        assert_eq!(listed(&tree), listed_by_the_crate(&tree));
    }

    #[test]
    fn the_explorer_marks_exactly_what_the_crate_marks() {
        let dir = ordinary();
        let repo = dir.path().join("project").canonicalize().unwrap();
        let mut theirs = ignore::WalkBuilder::new(&repo)
            .hidden(false)
            .ignore(false)
            .build_matchers()
            .remove(0);
        let mut marked = 0;
        for place in ["", "src", "target", "sub", "sub/deep", "sub/deep/a"] {
            let ours = GitIgnores::for_directory(&repo.join(place));
            for item in fs::read_dir(repo.join(place)).unwrap().flatten() {
                let is_dir = item.file_type().unwrap().is_dir();
                let path = Path::new(place).join(item.file_name());
                let said = ours.ignores(&item.file_name(), is_dir);
                assert_eq!(said, theirs.matched(&path, is_dir).is_ignore(), "{path:?}");
                marked += usize::from(said);
            }
        }
        assert!(marked > 10, "too few rows are marked to compare");
    }

    /// Run on a thread of its own, so that a read that never ends fails the test and stops
    /// nothing. No test here reads `/dev/zero`: failing one would take the memory with it.
    fn within_a_time_limit<T: Send + 'static>(ask: impl FnOnce() -> T + Send + 'static) -> T {
        let (tell, told) = std::sync::mpsc::channel();
        std::thread::spawn(move || tell.send(ask()));
        told.recv_timeout(Duration::from_secs(30))
            .expect("an ignore file held it up")
    }

    /// The places an ignore file is read from for a project at `outer/project`.
    const PLACES: [&str; 7] = [
        ".gitignore",
        ".ignore",
        "project/.gitignore",
        "project/.ignore",
        "project/.git/info/exclude",
        "project/sub/.gitignore",
        "project/sub/.ignore",
    ];

    /// Put something at each place in turn that would leave out `secret`, and check that it
    /// does not, that the good rules around it hold, and that the explorer agrees.
    fn is_not_read(spoil: impl Fn(&Path)) {
        for place in PLACES {
            let dir = tempfile::tempdir().unwrap();
            let project = dir.path().join("project");
            fs::create_dir_all(project.join(".git/info")).unwrap();
            for name in ["sub/secret", "sub/a.txt", "sub/good", "other/good", "a.txt"] {
                put(&project.join(name), b"x");
            }
            // A rule beside the spoilt file that still counts.
            let good = if place.ends_with(".gitignore") || place.ends_with("exclude") {
                "project/.ignore"
            } else {
                "project/.gitignore"
            };
            put(&dir.path().join(good), b"good\n");
            spoil(&dir.path().join(place));

            let expected: BTreeSet<PathBuf> = ["a.txt", "other", "sub", "sub/a.txt", "sub/secret"]
                .map(PathBuf::from)
                .into();
            let root = project.clone();
            assert_eq!(
                within_a_time_limit(move || listed(&root)),
                expected,
                "{place}"
            );
            let marked = within_a_time_limit(move || {
                GitIgnores::for_directory(&project.join("sub")).ignores("secret".as_ref(), false)
            });
            assert!(!marked, "{place}");
        }
    }

    #[test]
    fn an_ignore_file_with_that_rule_does_leave_the_file_out() {
        // What `is_not_read` rests on: the same rule in an ordinary file counts everywhere.
        for place in PLACES {
            let dir = tempfile::tempdir().unwrap();
            let project = dir.path().join("project");
            put(&project.join("sub/secret"), b"x");
            put(&dir.path().join(place), b"secret\n");
            assert!(
                !listed(&project).contains(Path::new("sub/secret")),
                "{place}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn an_ignore_file_that_never_answers_holds_nothing_up() {
        is_not_read(|at| {
            let made = std::process::Command::new("mkfifo")
                .arg(at)
                .status()
                .unwrap();
            assert!(made.success());
        });
    }

    #[cfg(unix)]
    #[test]
    fn an_ignore_file_that_is_a_link_is_not_read() {
        let rules = tempfile::tempdir().unwrap();
        put(&rules.path().join("rules"), b"secret\n");
        is_not_read(|at| std::os::unix::fs::symlink(rules.path().join("rules"), at).unwrap());
    }

    #[test]
    fn an_ignore_file_over_the_bound_is_not_read_and_one_at_it_is() {
        let of = |bytes: u64| {
            let mut text = b"secret\n#".to_vec();
            text.resize(bytes as usize, b'x');
            text
        };
        is_not_read(|at| put(at, &of(MAX_RULES_BYTES + 1)));
        let dir = tempfile::tempdir().unwrap();
        put(&dir.path().join(".gitignore"), &of(MAX_RULES_BYTES));
        assert!(patterns(dir.path(), dir.path(), ".gitignore").is_some());
    }
}
