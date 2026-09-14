//! Who git would put on a commit made here.
//!
//! `git config --get user.name` and `--get user.email`, run in the repository, which is
//! the only answer that is true for *this* checkout: an `includeIf` on a directory, a
//! `--local` override for a work repository, and a global default all resolve there and
//! nowhere else. Reading `~/.gitconfig` directly would be Tervin's own opinion of what
//! git would do, and the crate's whole reason for shelling out is that it has none.
//!
//! **Absent is an answer.** A repository where nobody has set an identity yields `None`
//! for both, and that is not the same as an empty string: a caller drawing an empty name
//! would render a person whose name is nothing, where `None` renders no person at all. It
//! is also what a directory that is not a repository gives, and the two are deliberately
//! not distinguished here, for the reason `git_status` gives about `null`: git answering
//! "no such key" and git answering "not a repository" are both "there is no name to
//! draw", and a caller that had to tell them apart would be asking a question nothing on
//! this path can act on.
//!
//! Nothing here is a claim about the person at the keyboard. It is a claim about what
//! `git commit` would write, which is the one fact the interface needs and the one this
//! crate can observe.

use std::path::Path;
use std::process::Command;

use serde::{Deserialize, Serialize};

/// The name and email git would attribute a commit in this repository to.
///
/// Both `Option`, and both are frequently `None` on purpose: a fresh clone on a machine
/// with no global identity has neither, and the first commit there is the moment git
/// says so.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Identity {
    pub name: Option<String>,
    pub email: Option<String>,
}

/// What `git commit` in `root` would sign the commit with, as far as git will say.
pub fn identity(root: &Path) -> Identity {
    identity_from(root, &[])
}

/// [`identity`] with extra environment for the `git` it runs.
///
/// The seam exists for one test and is worth the extra function. `--get user.name` reads
/// the system, global and local files in that order, so a repository with no identity of
/// its own still answers with whatever is in the developer's `~/.gitconfig`, which means
/// the assertion "a repository with no configuration reports neither" cannot be made on a
/// real repository without saying where git may look. `GIT_CONFIG_GLOBAL` and
/// `GIT_CONFIG_SYSTEM` are how git is told, and they belong to the test rather than to the
/// product: suppressing the global file in shipping code would report `None` for almost
/// every user, since a global identity is where almost every identity lives.
fn identity_from(root: &Path, env: &[(&str, &str)]) -> Identity {
    Identity {
        name: config(root, "user.name", env),
        email: config(root, "user.email", env),
    }
}

/// One configuration key, or `None` where git had nothing to say.
///
/// Every failure is `None` rather than an error: git is missing, the directory is not a
/// repository, the key is unset, or the value is blank. The caller draws a name or draws
/// nothing, and there is no fifth thing an error could make it do.
fn config(root: &Path, key: &str, env: &[(&str, &str)]) -> Option<String> {
    let mut command = Command::new("git");
    command
        // The same two the rest of this crate sets: a credential prompt inside a chrome
        // refresh would wedge the window, and a status read must not take the index lock.
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .current_dir(root)
        .args(["config", "--get", key]);
    for (name, value) in env {
        command.env(name, value);
    }

    let output = command.output().ok()?;
    if !output.status.success() {
        return None;
    }
    // `--get` prints the value and a newline. A key set to whitespace is treated as unset,
    // because a name made of spaces draws as a blank and a blank is what `None` is for.
    let value = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if value.is_empty() {
        None
    } else {
        Some(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A real repository in a temporary directory, made with the `git` on this machine.
    ///
    /// The same shape `lib.rs`'s tests use, kept local rather than shared: that one commits
    /// files and this one only writes configuration, and a fixture serving both would grow
    /// arguments for the half each caller does not want.
    struct Repo {
        dir: tempfile::TempDir,
    }

    impl Repo {
        fn new() -> Self {
            let repo = Self {
                dir: tempfile::tempdir().unwrap(),
            };
            repo.git(&["init", "--initial-branch=main"]);
            repo
        }

        fn path(&self) -> &Path {
            self.dir.path()
        }

        /// A `git` that cannot see this machine's own configuration.
        ///
        /// `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_SYSTEM` at `/dev/null` are what stop the
        /// developer's `~/.gitconfig` from deciding the result: without them, `git init`
        /// would inherit `init.defaultBranch` and `user.name` from whoever is running the
        /// suite, and the absence test below would pass on a fresh CI machine and fail on
        /// every laptop that has ever made a commit.
        fn git(&self, args: &[&str]) {
            let out = Command::new("git")
                .current_dir(self.path())
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_SYSTEM", "/dev/null")
                .args(args)
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "git {args:?} failed: {}",
                String::from_utf8_lossy(&out.stderr)
            );
        }
    }

    /// The same suppression, for the `git` the function under test runs.
    const NO_MACHINE_CONFIG: [(&str, &str); 2] = [
        ("GIT_CONFIG_GLOBAL", "/dev/null"),
        ("GIT_CONFIG_SYSTEM", "/dev/null"),
    ];

    #[test]
    fn a_repository_with_an_identity_reports_the_name_and_the_email_it_would_commit_with() {
        if !crate::GitService::new().is_available() {
            return;
        }
        let repo = Repo::new();
        repo.git(&["config", "user.name", "Tervin Test"]);
        repo.git(&["config", "user.email", "test@tervin.local"]);

        // The public function, with no environment of its own: a value set in the
        // repository's own config file wins over the system and the global ones, so this
        // is deterministic on a machine that has an identity and on one that does not.
        let found = identity(repo.path());

        assert_eq!(found.name.as_deref(), Some("Tervin Test"));
        assert_eq!(found.email.as_deref(), Some("test@tervin.local"));
    }

    #[test]
    fn a_repository_with_no_identity_reports_neither_rather_than_an_empty_name() {
        if !crate::GitService::new().is_available() {
            return;
        }
        let repo = Repo::new();

        // Told where git may look, because otherwise this asserts something about the
        // machine running the suite rather than about the repository.
        let found = identity_from(repo.path(), &NO_MACHINE_CONFIG);

        assert_eq!(found.name, None);
        assert_eq!(found.email, None);
    }

    #[test]
    fn a_directory_that_is_not_a_repository_reports_neither() {
        let dir = tempfile::tempdir().unwrap();

        let found = identity_from(dir.path(), &NO_MACHINE_CONFIG);

        assert_eq!(found, Identity::default());
    }
}
