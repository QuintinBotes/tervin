//! The files a project brings that Muse Code may load once it trusts the workspace: found and
//! hashed, never run (spec 003 US4.2).
//!
//! [`FILES`], [`TREES`] and [`SAPLING`] are what Muse Code 1.5.5's documentation, help and
//! shipped text name (`specs/muse-trust/plan.md` has the source of each). They are read in every folder from
//! the one Muse starts in up to the repository's root: its rules are looked for in each, and its
//! `.mcp.json` only at the root. That can be more than Muse reads. Muse publishes no full list,
//! so whoever shows this one says so.
//!
//! **Anything that could not be read whole is a problem, and a listing with a problem is never
//! one a person can agree to.**

use crate::skills::{field, hex, read_file, MAX_BYTES_PER_LISTING, MAX_SKILL_FILE_BYTES};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::ErrorKind::{NotADirectory, NotFound};
use std::path::{Path, PathBuf};

const FILES: [&str; 5] = [
    "AGENTS.md",
    "CLAUDE.md",
    ".claude/CLAUDE.md",
    ".muse/hooks.json",
    ".mcp.json",
];
const TREES: [&str; 3] = [".agents", ".claude/skills", ".codex/skills"];
/// Muse runs `sl` in a trusted workspace, and `sl` runs the hooks these name.
const SAPLING: [&str; 2] = [".sl", ".hg"];

/// Most entries looked at, folders included: `skills::MAX_ENTRIES_PER_DIR`'s bound, over the
/// whole listing, because each one is a row for a person to read. It also ends a loop of links.
const MAX_ENTRIES: usize = 2000;
/// How deep a tree is followed: skills are read six folders down, and `.agents/` holds plugins
/// that hold skills of their own.
const MAX_DEPTH: usize = 16;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ProjectFile {
    /// From the repository's root, `/`-separated.
    pub path: String,
    /// Where its bytes are, from the repository's root, when a link on the way led elsewhere.
    pub link: Option<String>,
    pub bytes: u64,
    /// SHA-256 of its bytes, lowercase hex.
    pub digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ProjectFiles {
    pub files: Vec<ProjectFile>,
    /// Why this listing cannot be agreed to. Empty for one that can.
    pub problems: Vec<String>,
    /// Where the paths above start from; empty where none was found.
    pub repository: String,
    /// Over every path, link and digest above. The folder itself is not in it, so a checkout of
    /// the same files has the same one.
    pub digest: String,
}

impl ProjectFiles {
    /// Whether a person can agree to this: every file was read, and there is one.
    pub fn agreeable(&self) -> bool {
        self.problems.is_empty() && !self.files.is_empty()
    }
}

/// Read what Muse may load when it is started in `folder`.
pub fn read(folder: &Path) -> ProjectFiles {
    let mut walk = Walk {
        root: PathBuf::new(),
        files: Vec::new(),
        problems: Vec::new(),
        entries: 0,
        budget: MAX_BYTES_PER_LISTING,
    };
    match std::fs::canonicalize(folder) {
        Err(e) => walk
            .problems
            .push(format!("The folder could not be read: {}.", e.kind())),
        Ok(folder) => match repository(&folder) {
            Err(why) => walk.problems.push(why),
            Ok(root) => {
                walk.root.clone_from(&root);
                for level in folder.ancestors().take_while(|at| at.starts_with(&root)) {
                    walk.level(level);
                }
            }
        },
    }
    walk.files.sort_by(|a, b| a.path.cmp(&b.path));
    let mut sha = Sha256::new();
    for file in &walk.files {
        field(&mut sha, file.path.as_bytes());
        // A link that leads to an empty name and no link are two facts.
        field(&mut sha, &[u8::from(file.link.is_some())]);
        field(&mut sha, file.link.as_deref().unwrap_or("").as_bytes());
        field(&mut sha, file.digest.as_bytes());
    }
    ProjectFiles {
        files: walk.files,
        problems: walk.problems,
        repository: walk.root.display().to_string(),
        digest: hex(&sha.finalize()),
    }
}

/// The nearest folder at or above `folder` that holds a `.git`, where Muse stops looking up.
///
/// A `.git` that is no repository is refused rather than stopped at or passed: git walks on past
/// it, so Muse could read a folder higher than this would.
fn repository(folder: &Path) -> Result<PathBuf, String> {
    for at in folder.ancestors() {
        let git = at.join(".git");
        let unread = |e: std::io::Error| format!(".git could not be read: {}.", e.kind());
        let dir = match std::fs::symlink_metadata(&git) {
            Err(e) if matches!(e.kind(), NotFound | NotADirectory) => continue,
            Err(e) => return Err(unread(e)),
            // A worktree's or a submodule's: a file that names the folder.
            Ok(meta) if meta.is_file() => {
                let text = short_text(&git).map_err(unread)?;
                match text.strip_prefix("gitdir: ") {
                    Some(to) => at.join(to),
                    None => return Err(NO_REPOSITORY.into()),
                }
            }
            Ok(_) => git,
        };
        return if is_git_dir(&dir) {
            Ok(at.to_path_buf())
        } else {
            Err(NO_REPOSITORY.into())
        };
    }
    Err(
        "This folder is not in a Git repository, so Tervin cannot tell how far up Muse looks for \
         files."
            .into(),
    )
}

const NO_REPOSITORY: &str =
    "This folder's .git is not a repository, so Tervin cannot tell how far \
    up Muse looks for files.";

/// What git asks of a repository's folder: a `HEAD` that names a branch or a commit, and the
/// `objects` and `refs` it or, for a worktree's, the shared one its `commondir` names holds.
fn is_git_dir(dir: &Path) -> bool {
    let head = short_text(&dir.join("HEAD")).is_ok_and(|head| {
        head.strip_prefix("ref: ")
            .is_some_and(|to| to.trim_start().starts_with("refs/"))
            || (matches!(head.len(), 40 | 64) && head.bytes().all(|b| b.is_ascii_hexdigit()))
    });
    let shared = match short_text(&dir.join("commondir")) {
        Ok(to) => dir.join(to),
        Err(e) if e.kind() == NotFound => dir.to_path_buf(),
        Err(_) => return false,
    };
    head && shared.join("objects").is_dir() && shared.join("refs").is_dir()
}

/// One of git's own one-line files, without its line end. Each holds a path or a hash, so one
/// over the longest path there can be, several times over, is not one; and only a regular file is
/// opened, because a pipe would hold the read for ever.
fn short_text(path: &Path) -> std::io::Result<String> {
    use std::io::Read;
    const MOST: u64 = 8 * 1024;
    let meta = std::fs::metadata(path)?;
    if !meta.is_file() || meta.len() > MOST {
        return Err(std::io::ErrorKind::InvalidData.into());
    }
    let mut text = String::new();
    std::fs::File::open(path)?
        .take(MOST)
        .read_to_string(&mut text)?;
    Ok(text.trim_end_matches(['\n', '\r']).to_string())
}

struct Walk {
    root: PathBuf,
    files: Vec<ProjectFile>,
    problems: Vec<String>,
    entries: usize,
    budget: u64,
}

impl Walk {
    fn level(&mut self, folder: &Path) {
        for name in FILES.iter().chain(&TREES) {
            let path = folder.join(name);
            match std::fs::symlink_metadata(&path) {
                Err(e) if matches!(e.kind(), NotFound | NotADirectory) => {}
                Err(e) => self.problem(&path, &format!("could not be read: {}", e.kind())),
                Ok(_) => self.visit(&path, 0),
            }
        }
        for name in SAPLING {
            let path = folder.join(name);
            if std::fs::symlink_metadata(&path).is_ok() {
                self.problem(
                    &path,
                    "is a Sapling or Mercurial repository, whose own hooks Muse can run in a \
                     trusted workspace",
                );
            }
        }
    }

    /// `path` from the repository's root, or `None` for a name a person cannot read as it is.
    fn shown(&self, path: &Path) -> Option<String> {
        let shown = path.strip_prefix(&self.root).ok()?.to_str()?;
        let plain = |c: char| {
            !c.is_control()
                && !matches!(c, '\u{061C}' | '\u{200B}'..='\u{200F}' | '\u{2028}'..='\u{202E}'
                    | '\u{2060}'..='\u{206F}' | '\u{FEFF}')
        };
        shown.chars().all(plain).then(|| shown.to_string())
    }

    fn problem(&mut self, path: &Path, what: &str) {
        let shown = self
            .shown(path)
            .unwrap_or_else(|| format!("{:?}", path.strip_prefix(&self.root).unwrap_or(path)));
        self.problems.push(format!("{shown} {what}."));
    }

    fn visit(&mut self, path: &Path, depth: usize) {
        self.entries += 1;
        if self.entries > MAX_ENTRIES {
            if self.entries == MAX_ENTRIES + 1 {
                self.problems.push(format!(
                    "There are more than {MAX_ENTRIES} files and folders, past what Tervin reads."
                ));
            }
            return;
        }
        let Some(shown) = self.shown(path) else {
            return self.problem(path, "has a name that does not show as it is");
        };
        if depth > MAX_DEPTH {
            return self.problem(
                path,
                &format!("is more than {MAX_DEPTH} folders deep, past what Tervin reads"),
            );
        }
        // What is read is the resolved path, held to the project, so no link along the way counts.
        let real = match std::fs::canonicalize(path) {
            Ok(real) => real,
            Err(e) => return self.problem(path, &format!("could not be read: {}", e.kind())),
        };
        if !real.starts_with(&self.root) {
            return self.problem(path, "leads out of the project");
        }
        let Some(at) = self.shown(&real) else {
            return self.problem(path, "leads to a name that does not show as it is");
        };
        // A link anywhere on the way, a folder's included, moves where the bytes are.
        let link = (at != shown).then_some(at);
        if real.is_dir() {
            let names: Result<Vec<_>, _> = std::fs::read_dir(&real).and_then(|all| {
                // One past the bound, so the bound is what says there are more.
                let all = all.take(MAX_ENTRIES + 1);
                all.map(|entry| Ok(entry?.file_name())).collect()
            });
            match names {
                Ok(names) => {
                    for name in names {
                        self.visit(&path.join(name), depth + 1);
                    }
                }
                Err(e) => self.problem(path, &format!("could not be read: {}", e.kind())),
            }
            return;
        }
        match read_file(&real, MAX_SKILL_FILE_BYTES, false, false, &mut self.budget) {
            Ok((bytes, digest, _)) => self.files.push(ProjectFile {
                path: shown,
                link,
                bytes,
                digest: hex(&digest),
            }),
            Err(why) => self.problem(path, &why),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::symlink;

    fn project() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap().join("project");
        fs::create_dir_all(root.join(".git/objects")).unwrap();
        fs::create_dir_all(root.join(".git/refs")).unwrap();
        fs::write(root.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
        (dir, root)
    }

    fn write(path: PathBuf, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn paths(read: &ProjectFiles) -> Vec<&str> {
        read.files.iter().map(|f| f.path.as_str()).collect()
    }

    #[test]
    fn every_place_muse_names_is_listed_from_the_start_up_to_the_repositorys_root() {
        let (_dir, root) = project();
        for path in [
            "AGENTS.md",
            ".mcp.json",
            ".codex/skills/a/SKILL.md",
            "crates/CLAUDE.md",
            "crates/app/.agents/skills/b/SKILL.md",
            "crates/app/.claude/CLAUDE.md",
            "crates/app/.claude/skills/c/run.sh",
            "crates/app/.muse/hooks.json",
        ] {
            write(root.join(path), path);
        }
        // Not Muse's, and not above the folder it starts in.
        write(root.join("crates/app/.claude/settings.json"), "{}");
        write(root.join("crates/other/AGENTS.md"), "other");
        write(
            root.parent().unwrap().join("AGENTS.md"),
            "above the repository",
        );
        let read = read(&root.join("crates/app"));
        assert_eq!(read.problems, [""; 0]);
        assert_eq!(
            paths(&read),
            [
                ".codex/skills/a/SKILL.md",
                ".mcp.json",
                "AGENTS.md",
                "crates/CLAUDE.md",
                "crates/app/.agents/skills/b/SKILL.md",
                "crates/app/.claude/CLAUDE.md",
                "crates/app/.claude/skills/c/run.sh",
                "crates/app/.muse/hooks.json",
            ]
        );
        assert!(read.agreeable());
        let sha: String = hex(&Sha256::digest(b"AGENTS.md"));
        assert_eq!(read.files[2].digest, sha);
    }

    #[test]
    fn a_changed_added_removed_or_renamed_file_is_another_digest() {
        let (_dir, root) = project();
        let mut seen = std::collections::HashSet::new();
        let mut changed = |what: &str| {
            assert!(seen.insert(read(&root).digest), "{what} kept the digest");
        };
        write(root.join(".agents/skills/a/SKILL.md"), "one");
        changed("the first");
        write(root.join(".agents/skills/a/SKILL.md"), "two");
        changed("a changed byte");
        write(root.join(".mcp.json"), "{}");
        changed("an added file");
        fs::rename(root.join(".agents/skills/a"), root.join(".agents/skills/b")).unwrap();
        changed("a renamed folder");
        fs::remove_dir_all(root.join(".agents")).unwrap();
        changed("a removed file");
    }

    #[test]
    fn a_link_is_followed_inside_the_project_and_refused_out_of_it() {
        let (dir, root) = project();
        write(root.join("AGENTS.md"), "rules");
        symlink("AGENTS.md", root.join("CLAUDE.md")).unwrap();
        write(root.join("shared/a/SKILL.md"), "skill");
        fs::create_dir_all(root.join(".agents")).unwrap();
        symlink("../shared", root.join(".agents/skills")).unwrap();
        let inside = read(&root);
        assert_eq!(inside.problems, [""; 0]);
        assert_eq!(
            paths(&inside),
            [".agents/skills/a/SKILL.md", "AGENTS.md", "CLAUDE.md"]
        );
        assert_eq!(inside.files[2].link.as_deref(), Some("AGENTS.md"));
        // A folder's link is told too, and leading it elsewhere is another list of the same bytes.
        assert_eq!(inside.files[0].link.as_deref(), Some("shared/a/SKILL.md"));
        write(root.join("other/a/SKILL.md"), "skill");
        fs::remove_file(root.join(".agents/skills")).unwrap();
        symlink("../other", root.join(".agents/skills")).unwrap();
        assert_ne!(read(&root).digest, inside.digest);

        let secret = dir.path().join("secret");
        fs::write(&secret, "not the project's").unwrap();
        symlink(&secret, root.join(".mcp.json")).unwrap();
        // The folder on the way is a link too.
        fs::create_dir(dir.path().join("muse")).unwrap();
        fs::write(dir.path().join("muse/hooks.json"), "{}").unwrap();
        symlink(dir.path().join("muse"), root.join(".muse")).unwrap();
        symlink("nowhere", root.join(".agents/gone")).unwrap();
        let out = read(&root);
        assert!(!out.agreeable());
        assert_eq!(out.problems.len(), 3, "{:?}", out.problems);
        for path in [
            ".mcp.json leads out",
            ".muse/hooks.json leads out",
            ".agents/gone could",
        ] {
            assert!(out.problems.iter().any(|p| p.starts_with(path)), "{path}");
        }
        assert!(!paths(&out).contains(&".mcp.json"));
    }

    #[test]
    fn what_cannot_be_read_whole_is_never_agreeable() {
        type Break = fn(&Path);
        let breaks: [(&str, Break); 11] = [
            ("over the", |root| {
                let big = fs::File::create(root.join(".agents/big")).unwrap();
                big.set_len(MAX_SKILL_FILE_BYTES + 1).unwrap();
            }),
            ("not a regular file", |root| {
                let pipe = root.join(".agents/pipe");
                let made = std::process::Command::new("/usr/bin/mkfifo")
                    .arg(pipe)
                    .status();
                assert!(made.unwrap().success());
            }),
            ("does not show as it is", |root| {
                fs::write(root.join(".agents/a\u{202E}b"), "").unwrap();
            }),
            ("past what Tervin reads", |root| {
                symlink(".", root.join(".agents/loop")).unwrap();
            }),
            ("Sapling or Mercurial", |root| {
                fs::create_dir(root.join(".hg")).unwrap();
            }),
            ("not in a Git repository", |root| {
                fs::remove_dir_all(root.join(".git")).unwrap();
            }),
            ("not a repository", |root| {
                fs::remove_file(root.join(".git/HEAD")).unwrap();
            }),
            ("not a repository", |root| {
                fs::write(root.join(".git/HEAD"), "nonsense").unwrap();
            }),
            ("not a repository", |root| {
                fs::remove_dir(root.join(".git/refs")).unwrap();
            }),
            ("not a repository", |root| {
                fs::remove_dir_all(root.join(".git")).unwrap();
                fs::write(root.join(".git"), "elsewhere").unwrap();
            }),
            (".git could not be read", |root| {
                fs::remove_dir_all(root.join(".git")).unwrap();
                let huge = fs::File::create(root.join(".git")).unwrap();
                huge.set_len(1 << 40).unwrap();
            }),
        ];
        for (says, break_it) in breaks {
            let (_dir, root) = project();
            write(root.join(".agents/skills/a/SKILL.md"), "one");
            assert!(read(&root).agreeable());
            break_it(&root);
            let read = read(&root);
            assert!(!read.agreeable(), "{says}");
            assert!(
                read.problems.iter().any(|p| p.contains(says)),
                "{says}: {:?}",
                read.problems
            );
        }
        let (_dir, root) = project();
        assert!(!read(&root).agreeable(), "nothing to agree to");
    }

    #[test]
    fn a_checkout_of_the_same_files_has_the_same_digest() {
        let (dir, root) = project();
        write(root.join("AGENTS.md"), "rules");
        let other = dir.path().join("worktree");
        let own = root.join(".git/worktrees/w");
        write(own.join("HEAD"), "ref: refs/heads/w\n");
        write(own.join("commondir"), "../..\n");
        write(other.join(".git"), &format!("gitdir: {}\n", own.display()));
        write(other.join("AGENTS.md"), "rules");
        let (ours, theirs) = (read(&root), read(&other));
        assert!(ours.agreeable() && theirs.agreeable(), "{theirs:?}");
        assert_eq!(ours.digest, theirs.digest);
    }
}
