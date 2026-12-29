//! Tab templates: a saved layout that asks before it opens (#982).
//!
//! The window holds the layout and draws the review. What is decided here is what an answer may be
//! and how it goes into a command line: an answer is a value and never shell text, so one that
//! cannot be written the same way for every shell is refused rather than escaped.
//!
//! [`template_fill`] writes nothing. [`template_worktree_cut`] is the press, and cuts only what
//! that answered. Nothing here removes a worktree.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use block_engine::{saved, workflow};
use git_service::GitService;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::{
    blocking, committed_directories, CommandError, DirectoryAnswers, Result, MAX_LAYOUT_DIRS,
};
use crate::state::AppState;

/// What a question asks for, which decides what may answer it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Text,
    Folder,
    Branch,
    Host,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Answer {
    pub name: String,
    pub kind: Kind,
    pub value: String,
}

/// Where a template opens, when that is not where it was saved. Each names the question that says.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum OpensIn {
    Folder {
        question: String,
    },
    Worktree {
        branch: String,
        base: Option<String>,
    },
}

/// A worktree that a press would cut, for the person to read before it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Place {
    pub repo: PathBuf,
    pub path: PathBuf,
    pub branch: String,
    /// The branch it starts from, or `None` for the commit checked out now.
    pub base: Option<String>,
    /// The commit that is, in full: a branch can move between the review and the press.
    pub commit: String,
}

#[derive(Debug, Serialize)]
pub struct Filled {
    /// The commands in the order they were given, each as it would be submitted.
    pub commands: Vec<String>,
    /// The folder that was chosen, and where the layout's own directories lead in it.
    pub folder: Option<DirectoryAnswers>,
    pub worktree: Option<Place>,
}

/// Stand where an answer goes while what is around it is read: one written bare, and one written in
/// quotes. Private-use code points, which no command has a reason to hold; one that does is refused.
const BARE: char = '\u{E982}';
const QUOTED: char = '\u{E983}';

/// What PowerShell reads as a quote beside the two every shell has.
const CURLY_QUOTES: [char; 8] = [
    '\u{2018}', '\u{2019}', '\u{201A}', '\u{201B}', '\u{201C}', '\u{201D}', '\u{201E}', '\u{201F}',
];

fn refused(message: impl std::fmt::Display) -> CommandError {
    CommandError::new("template_answer", message)
}

/// `answer` as a value, or why it is not one. A folder is resolved, so it is absolute and there.
fn value_of(answer: &Answer) -> Result<String> {
    let name = &answer.name;
    if answer.value.trim_matches(' ').is_empty() {
        return Err(refused(format!("`{name}` has no answer yet.")));
    }
    let value = workflow::choice(&answer.value).ok_or_else(|| {
        refused(format!(
            "The answer to `{name}` is not one plain line of text, so it was not used."
        ))
    })?;
    match answer.kind {
        Kind::Text => Ok(value.to_string()),
        Kind::Folder => {
            let folder = folder_at(value).map_err(|why| refused(format!("`{name}`: {why}")))?;
            // The path a link leads to is another text than the one that was read above.
            folder
                .to_str()
                .and_then(workflow::choice)
                .map(str::to_string)
                .ok_or_else(|| {
                    refused(format!(
                        "`{name}`: that folder's path holds characters that cannot be shown."
                    ))
                })
        }
        Kind::Branch | Kind::Host => {
            // Read as an option by `git` and `ssh`, and `ssh -oProxyCommand=` runs a program.
            if value.starts_with('-') {
                return Err(refused(format!(
                    "`{name}` starts with `-`, which would be read as an option."
                )));
            }
            if value.contains(char::is_whitespace) {
                return Err(refused(format!("`{name}` holds a space.")));
            }
            Ok(value.to_string())
        }
    }
}

fn folder_at(written: &str) -> std::result::Result<PathBuf, String> {
    let path = match (written.strip_prefix('~'), dirs::home_dir()) {
        (Some(""), Some(home)) => home,
        (Some(rest), Some(home)) if rest.starts_with('/') => home.join(&rest[1..]),
        _ => PathBuf::from(written),
    };
    if !path.is_absolute() {
        return Err(format!("{written} is not a whole path."));
    }
    let path = path
        .canonicalize()
        .map_err(|e| format!("{written} cannot be opened: {e}."))?;
    if !path.is_dir() {
        return Err(format!("{written} is not a folder."));
    }
    Ok(path)
}

/// Whether every shell reads `value` as one word with no quotes round it.
fn bare(value: &str) -> bool {
    value.starts_with(|c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '/' | '-'))
        && value.chars().all(|c| {
            c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '/' | '-' | '@' | ':' | '+')
        })
}

/// `value` as one word of a command line in sh, bash, zsh, fish and PowerShell.
///
/// Single quotes keep everything literal in all five, apart from the quote itself, the curly ones
/// that PowerShell takes for it and, in fish, a backslash. Those have no spelling the five share,
/// so a value with one does not go into a command.
fn word(name: &str, value: &str) -> Result<String> {
    if bare(value) {
        return Ok(value.to_string());
    }
    if value.contains(['\'', '\\']) || value.contains(CURLY_QUOTES) {
        return Err(refused(format!(
            "The answer to `{name}` holds a quote or a backslash, which shells do not write in one \
             way, so it cannot go into a command."
        )));
    }
    Ok(format!("'{value}'"))
}

/// Refuse a command that puts an answer where it would not stay one word.
///
/// An answer is a whole word, or joined to plain text such as `--branch=` or `:8080`: next to a `$` it
/// is a variable's name, before a `>` a number is a file descriptor, and inside double quotes a
/// single-quoted `$(...)` runs. Text after a quoted answer is refused because PowerShell starts a
/// new argument there. A backslash and a backtick are refused in the whole command, because the shells do
/// not agree on what either does to a quote after it, and so are `((` and `[[`, where bash
/// evaluates the text of a quoted word.
fn places_are_words(command: &str, words: &[(String, String)]) -> Result<()> {
    let marks: Vec<(String, String)> = words
        .iter()
        .map(|(name, word)| {
            let mark = if word.starts_with('\'') { QUOTED } else { BARE };
            (name.clone(), mark.to_string())
        })
        .collect();
    let marked = saved::render(command, &marks);
    if !marked.contains([BARE, QUOTED]) {
        return Ok(());
    }
    let no = |why: &str| {
        Err(refused(format!(
            "The command `{command}` {why}, so an answer cannot be put in it safely. Change the \
             template."
        )))
    };
    if command.contains([BARE, QUOTED]) {
        return no("holds a character that cannot be shown");
    }
    if command.contains(['\\', '`']) || command.contains(CURLY_QUOTES) {
        return no("holds a backslash, a backtick or a curly quote");
    }
    if command.contains("((") || command.contains("[[") {
        return no("holds `((` or `[[`");
    }
    let chars: Vec<char> = marked.chars().collect();
    let plain = |c: char| {
        c == BARE
            || c.is_ascii_alphanumeric()
            || matches!(c, '_' | '.' | '/' | '-' | '@' | ':' | '+')
    };
    let mut quote = None;
    for (i, &c) in chars.iter().enumerate() {
        match quote {
            _ if c == BARE || c == QUOTED => {
                if quote.is_some() {
                    return no("asks for an answer inside quotes");
                }
                let start = chars[..i]
                    .iter()
                    .rposition(|c| c.is_whitespace())
                    .map_or(0, |at| at + 1);
                let before = &chars[start..i];
                let after: Vec<char> = chars[i + 1..]
                    .iter()
                    .copied()
                    .take_while(|c| !c.is_whitespace() && !matches!(c, ';' | '|' | '&' | ')'))
                    .collect();
                // PowerShell reads one dash as the start of a parameter's name, up to the quote.
                let opens = match before {
                    [] => true,
                    ['-', '-', ..] => true,
                    ['-', ..] => c == BARE,
                    [first, ..] => {
                        *first == BARE
                            || first.is_ascii_alphanumeric()
                            || matches!(first, '.' | '/')
                    }
                };
                if !opens || !before.iter().all(|&c| c == '=' || plain(c)) {
                    return no("joins an answer to text that a shell can read as more than text");
                }
                if (c == QUOTED && !after.is_empty())
                    || !after.iter().all(|&c| c == QUOTED || plain(c))
                {
                    return no("has text right after an answer that cannot stay one word with it");
                }
            }
            Some(open) if c == open => quote = None,
            None if c == '\'' || c == '"' => quote = Some(c),
            _ => {}
        }
    }
    Ok(())
}

/// Each command with the answers in it. All of them, or the first reason there is none.
fn fill(commands: &[String], answers: &[(&Answer, String)]) -> Result<Vec<String>> {
    commands
        .iter()
        .map(|command| {
            let used = saved::parameters(command);
            let mut words = Vec::new();
            for (answer, value) in answers {
                if used.iter().any(|p| p.name == answer.name) {
                    words.push((answer.name.clone(), word(&answer.name, value)?));
                }
            }
            places_are_words(command, &words)?;
            Ok(saved::render(command, &words))
        })
        .collect()
}

/// Where a worktree on `branch` would go: beside the repository, so that a person finds it and
/// `git status` does not. Answers a place only where there is nothing yet.
fn place(git: &GitService, project: &Path, branch: &str, base: Option<&str>) -> Result<Place> {
    let repo = git.repo_root(project).ok_or_else(|| {
        refused(format!(
            "{} is not in a Git repository, so there is no worktree to make.",
            project.display()
        ))
    })?;
    if branch.starts_with(git_service::THREAD_BRANCH_PREFIX) {
        return Err(refused(format!(
            "Branches that start with `{}` are the ones Tervin makes for Threads.",
            git_service::THREAD_BRANCH_PREFIX
        )));
    }
    let branches = git.branches(&repo).map_err(CommandError::from)?;
    let known = |name: &str| branches.iter().any(|b| b.name == name);
    if known(branch) {
        return Err(refused(format!(
            "There is a branch named {branch} already. A new worktree needs a new branch."
        )));
    }
    if let Some(base) = base.filter(|base| !known(base)) {
        return Err(refused(format!(
            "This repository has no branch named {base}."
        )));
    }
    let commit = match base {
        // Named in full, so a tag of the same name is not what it starts from.
        Some(base) => git.commit_at(&repo, &format!("refs/heads/{base}")),
        None => git.head_commit(&repo),
    }
    .ok_or_else(|| refused("There is no commit yet for a worktree to start from."))?;
    let (Some(parent), Some(name)) = (repo.parent(), repo.file_name().and_then(|n| n.to_str()))
    else {
        return Err(refused(format!(
            "There is no place beside {} for a worktree.",
            repo.display()
        )));
    };
    let path = parent.join(format!("{name}-{}", branch.replace('/', "-")));
    // Not `exists`, which follows a link: git would check out where a dangling one leads.
    if path.symlink_metadata().is_ok() {
        return Err(refused(format!(
            "{} is there already. Choose another branch name.",
            path.display()
        )));
    }
    Ok(Place {
        repo,
        path,
        branch: branch.to_string(),
        base: base.map(str::to_string),
        commit,
    })
}

/// The core of [`template_fill`].
pub fn filled(
    git: &GitService,
    project: &Path,
    commands: &[String],
    answers: &[Answer],
    opens_in: Option<&OpensIn>,
    dirs: &[String],
) -> Result<Filled> {
    if commands.len() > MAX_LAYOUT_DIRS {
        return Err(refused(format!(
            "A template runs at most {MAX_LAYOUT_DIRS} commands."
        )));
    }
    let values: Vec<(&Answer, String)> = answers
        .iter()
        .map(|answer| Ok((answer, value_of(answer)?)))
        .collect::<Result<_>>()?;
    let of = |name: &str, kind: Kind| {
        values
            .iter()
            .find(|(a, _)| a.name == name && a.kind == kind)
            .map(|(_, value)| value.as_str())
            .ok_or_else(|| refused(format!("`{name}` has no answer yet.")))
    };
    let (mut folder, mut worktree) = (None, None);
    match opens_in {
        None => {}
        Some(OpensIn::Folder { question }) => {
            let root = PathBuf::from(of(question, Kind::Folder)?);
            let answers = committed_directories(&root, dirs)?;
            folder = Some(DirectoryAnswers { root, answers });
        }
        Some(OpensIn::Worktree { branch, base }) => {
            let base = base
                .as_deref()
                .map(|base| of(base, Kind::Branch))
                .transpose()?;
            worktree = Some(place(git, project, of(branch, Kind::Branch)?, base)?);
        }
    }
    Ok(Filled {
        commands: fill(commands, &values)?,
        folder,
        worktree,
    })
}

/// The core of [`template_worktree_cut`]: cut `shown`, or nothing where it is no longer the place.
pub fn cut(
    git: &GitService,
    project: &Path,
    shown: &Place,
    dirs: &[String],
) -> Result<DirectoryAnswers> {
    let branch = Answer {
        name: "branch".to_string(),
        kind: Kind::Branch,
        value: shown.branch.clone(),
    };
    let now = place(git, project, &value_of(&branch)?, shown.base.as_deref())?;
    if now != *shown {
        return Err(refused(
            "The open project, or the commit to start from, changed since this was shown, so no worktree \
             was made. Go back and review it again.",
        ));
    }
    let made = git
        .add_worktree_from(&shown.repo, &shown.path, &shown.branch, &shown.commit)
        .map_err(CommandError::from)?;
    let root = PathBuf::from(made.path);
    let answers = committed_directories(&root, dirs)?;
    Ok(DirectoryAnswers { root, answers })
}

/// The places for an answer in each command, by the scanner that fills them.
#[tauri::command]
pub async fn template_questions(commands: Vec<String>) -> Result<Vec<String>> {
    let mut names: Vec<String> = Vec::new();
    for parameter in commands.iter().flat_map(|c| saved::parameters(c)) {
        if !names.contains(&parameter.name) {
            names.push(parameter.name);
        }
    }
    Ok(names)
}

/// Put a person's answers into a template's commands and say where it would open. Writes nothing.
#[tauri::command]
pub async fn template_fill(
    state: State<'_, Arc<AppState>>,
    commands: Vec<String>,
    answers: Vec<Answer>,
    opens_in: Option<OpensIn>,
    dirs: Vec<String>,
) -> Result<Filled> {
    let state = Arc::clone(&state);
    blocking(move || {
        filled(
            &state.git,
            &state.project_root(),
            &commands,
            &answers,
            opens_in.as_ref(),
            &dirs,
        )
    })
    .await
}

/// Cut the worktree that was shown, and say where the layout's directories lead in it.
#[tauri::command]
pub async fn template_worktree_cut(
    state: State<'_, Arc<AppState>>,
    place: Place,
    dirs: Vec<String>,
) -> Result<DirectoryAnswers> {
    let state = Arc::clone(&state);
    blocking(move || cut(&state.git, &state.project_root(), &place, &dirs)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn answer(name: &str, kind: Kind, value: &str) -> Answer {
        Answer {
            name: name.into(),
            kind,
            value: value.into(),
        }
    }

    fn one(command: &str, kind: Kind, value: &str) -> Result<String> {
        let git = GitService::new();
        let answers = [answer("x", kind, value)];
        filled(
            &git,
            Path::new("/"),
            &[command.to_string()],
            &answers,
            None,
            &[],
        )
        .map(|f| f.commands[0].clone())
    }

    fn repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap().join("api");
        std::fs::create_dir_all(root.join("web")).unwrap();
        std::fs::write(root.join("web/a"), "a").unwrap();
        for args in [
            &["init", "-q", "-b", "main"][..],
            &["add", "."],
            &[
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "commit",
                "-qm",
                "one",
            ],
        ] {
            assert!(Command::new("git")
                .args(args)
                .current_dir(&root)
                .status()
                .unwrap()
                .success());
        }
        (dir, root)
    }

    /// Real shells, because the claim is about what they do with the line.
    #[test]
    fn an_answer_reaches_a_shell_as_one_word_and_runs_nothing() {
        for value in [
            "a b",
            "$(touch gone)",
            "x; touch gone",
            "x && touch gone",
            "*",
            "=ls",
            "~",
            "!!",
            "a|b>c",
            "{{x}}",
        ] {
            let line = one("printf '[%s]' {{x}}", Kind::Text, value).unwrap();
            for shell in ["/bin/sh", "/bin/bash", "/bin/zsh"] {
                if !Path::new(shell).exists() {
                    continue;
                }
                let dir = tempfile::tempdir().unwrap();
                let out = Command::new(shell)
                    .args(["-c", &line])
                    .current_dir(dir.path())
                    .output()
                    .unwrap();
                assert_eq!(
                    String::from_utf8_lossy(&out.stdout),
                    format!("[{value}]"),
                    "{shell}: {line}"
                );
                assert!(!dir.path().join("gone").exists(), "{shell} ran {value}");
            }
        }
    }

    #[test]
    fn an_answer_with_no_spelling_every_shell_shares_is_refused() {
        for value in ["it's", "a\\b", "'; touch gone; '", "O\u{2019}Brien; x"] {
            assert!(one("echo {{x}}", Kind::Text, value).is_err(), "{value}");
        }
    }

    #[test]
    fn an_answer_with_a_control_or_hidden_character_is_refused() {
        for value in ["a\nb", "a\rb", "a\u{1b}[A", "a\u{202e}b", "a\u{2028}b", ""] {
            assert!(one("echo {{x}}", Kind::Text, value).is_err(), "{value:?}");
        }
    }

    #[test]
    fn a_branch_or_a_host_that_would_be_read_as_an_option_is_refused() {
        for kind in [Kind::Branch, Kind::Host] {
            for value in ["-oProxyCommand=x", "--upload-pack=x", " -x", "a b"] {
                assert!(one("ssh {{x}}", kind, value).is_err(), "{kind:?} {value}");
            }
            assert_eq!(one("ssh {{x}}", kind, "feat/a").unwrap(), "ssh feat/a");
        }
    }

    #[test]
    fn a_command_that_asks_inside_quotes_is_refused_rather_than_filled() {
        for command in [
            "sh -c \"echo {{x}}\"",
            "echo '{{x}}'",
            "echo `echo {{x}}`",
            "echo \\{{x}}",
            "echo $'a\\'{{x}}'",
        ] {
            assert!(one(command, Kind::Text, "$(id)").is_err(), "{command}");
        }
        assert_eq!(
            one("echo \"a b\" {{x}}", Kind::Text, "c d").unwrap(),
            "echo \"a b\" 'c d'"
        );
    }

    #[test]
    fn an_answer_is_a_whole_word_or_joined_to_plain_text_only() {
        for command in [
            "echo ${{x}}",
            "echo a${{x}}",
            "echo {{x}}>out",
            "echo {{x}}=1",
            "cat <<{{x}}",
            "echo ~{{x}}",
            "[[ {{x}} -eq 1 ]]",
            "echo $(( {{x}} ))",
        ] {
            assert!(one(command, Kind::Text, "item").is_err(), "{command}");
        }
        for (command, value, line) in [
            ("ssh -p{{x}} box", "22", "ssh -p22 box"),
            ("open {{x}}:80/a", "box", "open box:80/a"),
            (
                "git switch --to={{x}}; ls",
                "a b",
                "git switch --to='a b'; ls",
            ),
            ("ssh {{x}}", "me@box", "ssh me@box"),
        ] {
            assert_eq!(one(command, Kind::Text, value).unwrap(), line);
        }
        // In PowerShell a quoted start ends the argument, and `-p'a b'` is a name and a value.
        assert!(one("open {{x}}:80", Kind::Text, "a b").is_err());
        assert!(one("ssh -p{{x}}", Kind::Text, "a b").is_err());
    }

    #[test]
    fn a_command_nobody_is_asked_about_is_left_as_it_was_written() {
        assert_eq!(
            one("docker ps --format '{{y}}'", Kind::Text, "v").unwrap(),
            "docker ps --format '{{y}}'"
        );
    }

    #[test]
    fn a_folder_is_a_whole_path_to_a_folder_that_is_there() {
        let dir = tempfile::tempdir().unwrap();
        let there = dir.path().canonicalize().unwrap();
        assert_eq!(
            one("cd {{x}}", Kind::Folder, there.to_str().unwrap()).unwrap(),
            format!("cd {}", word("x", there.to_str().unwrap()).unwrap())
        );
        std::fs::write(there.join("file"), "").unwrap();
        for value in ["web", "../", "/no/such/folder"] {
            assert!(one("cd {{x}}", Kind::Folder, value).is_err(), "{value}");
        }
        let file = there.join("file");
        assert!(one("cd {{x}}", Kind::Folder, file.to_str().unwrap()).is_err());
    }

    #[test]
    fn a_worktree_is_made_where_it_was_shown_and_only_by_the_press() {
        let (_dir, root) = repo();
        let git = GitService::new();
        let answers = [
            answer("branch", Kind::Branch, "feat/a"),
            answer("base", Kind::Branch, "main"),
        ];
        let opens = OpensIn::Worktree {
            branch: "branch".into(),
            base: Some("base".into()),
        };
        let shown = filled(&git, &root, &[], &answers, Some(&opens), &[])
            .unwrap()
            .worktree
            .unwrap();
        assert_eq!(shown.path, root.parent().unwrap().join("api-feat-a"));
        assert!(!shown.path.exists(), "showing it made it");

        let made = cut(&git, &root, &shown, &["web".into(), "gone".into()]).unwrap();
        assert_eq!(made.root, shown.path);
        assert!(shown.path.join("web/a").exists());
        assert!(matches!(
            &made.answers[..],
            [
                crate::commands::DirectoryAnswer::Resolved { .. },
                crate::commands::DirectoryAnswer::Refused { .. }
            ]
        ));
        // The branch and the folder are there now, so a second press makes nothing.
        assert!(cut(&git, &root, &shown, &[]).is_err());
    }

    #[test]
    fn a_worktree_starts_from_the_commit_that_was_shown_or_is_not_made() {
        let (_dir, root) = repo();
        let git = GitService::new();
        for base in [None, Some("main")] {
            let shown = place(&git, &root, "feat", base).unwrap();
            let moved = Command::new("git")
                .args(["-c", "user.name=t", "-c", "user.email=t@t"])
                .args(["commit", "-q", "--allow-empty", "-m", "two"])
                .current_dir(&root)
                .status()
                .unwrap();
            assert!(moved.success());
            assert!(cut(&git, &root, &shown, &[]).is_err(), "{base:?}");
            assert!(!shown.path.exists());
        }
    }

    #[test]
    fn a_worktree_is_not_made_in_another_project_or_over_anything() {
        let (_one, first) = repo();
        let (_two, second) = repo();
        let git = GitService::new();
        let shown = place(&git, &first, "feat", None).unwrap();
        assert!(cut(&git, &second, &shown, &[]).is_err());
        let mut elsewhere = shown.clone();
        elsewhere.path = second.join("in-here");
        assert!(cut(&git, &first, &elsewhere, &[]).is_err());

        std::os::unix::fs::symlink("/nowhere", &shown.path).unwrap();
        assert!(place(&git, &first, "feat", None).is_err());
        for branch in ["main", "tervin/x"] {
            assert!(place(&git, &first, branch, None).is_err(), "{branch}");
        }
        assert!(place(&git, &first, "new", Some("nope")).is_err());
        assert!(place(&git, Path::new("/"), "new", None).is_err());
    }
}
