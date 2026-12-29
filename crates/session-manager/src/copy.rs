//! The `scp` command that copies a file or a folder to a host, or a file from it (#1012).
//!
//! Tervin composes the words and runs none of them. The person reads the line, and it is their
//! own Return in a pane that starts it, so `scp`'s questions and progress are theirs to see.
//!
//! `-s` asks for the SFTP protocol by name. Under it a remote path is a path and not a line for
//! the account's shell there, and an `scp` too old to know the flag refuses to start.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CopyWay {
    ToHost,
    FromHost,
}

/// What a person asked to copy. `name` is what the new folder on this Mac is called, and is read
/// only on the way from a host; empty names it after the file and the host.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyRequest {
    pub alias: String,
    pub way: CopyWay,
    pub local: String,
    pub remote: String,
    #[serde(default)]
    pub name: String,
}

/// The command, and what a person should know before running it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CopyPlan {
    /// The folder `/bin/mkdir` has to make before `argv` may start. It refuses a name that is
    /// taken, which `scp` has no way to do.
    pub make: Option<String>,
    pub argv: Vec<String>,
    /// What gives a folder its own name once `argv` has worked. Empty for anything else.
    pub then: Vec<String>,
    pub notes: Vec<String>,
    /// Every name a folder's copy brings, folders with a closing slash. Empty for anything else,
    /// whose name is in the line.
    pub names: Vec<String>,
    /// What is in that folder and stays there, because the person said it may.
    pub left_out: Vec<String>,
}

/// Compose the copy, or say why there is none. Looks at this Mac's disk and at nothing else.
pub fn plan(request: &CopyRequest, home: Option<&Path>) -> Result<CopyPlan, String> {
    let CopyRequest {
        alias,
        way,
        local,
        remote,
        name,
    } = request;
    // A `:` or an `@` in it would make `scp` read another host than the one shown.
    crate::tmux_control::host_argv(alias, None, &[]).map_err(|why| why.to_string())?;
    no_control(&[local, remote, name])?;
    let local = on_this_mac(local, home)?;
    let mut argv = vec!["scp".to_string(), "-s".to_string()];
    match way {
        CopyWay::ToHost => {
            let kind = std::fs::metadata(&local)
                .map_err(|e| format!("{} could not be read: {e}", local.display()))?;
            if !kind.is_dir() && !kind.is_file() {
                return Err(format!("{} is not a file or a folder.", local.display()));
            }
            let mut notes = vec![format!(
                "Tervin has not looked on {alias}. A file with that name there is replaced \
                 without a question."
            )];
            if kind.is_dir() {
                argv.push("-r".to_string());
                notes.push(
                    "scp follows links inside the folder, so what they point at is copied too."
                        .to_string(),
                );
            }
            argv.push(local.display().to_string());
            argv.push(format!("{alias}:{remote}"));
            Ok(CopyPlan {
                make: None,
                argv,
                then: Vec::new(),
                notes,
                names: Vec::new(),
                left_out: Vec::new(),
            })
        }
        CopyWay::FromHost => {
            let source = remote.trim_end_matches('/');
            let folder = new_folder(&local, alias, source, name)?;
            let file = source.rsplit('/').next().unwrap_or_default();
            // Under a name of its own until it is here: `scp` writes over a file somebody saves in
            // the new folder while it connects.
            let part = local.join(unused("copying"));
            // No `-r`: a folder's names are looked at first, in `copy_folder.rs`.
            argv.push(format!("{alias}:{}", literal(source)));
            argv.push(part.join(file).display().to_string());
            let part = part.display().to_string();
            Ok(CopyPlan {
                make: Some(part.clone()),
                argv,
                then: named(&part, &folder),
                notes: vec![
                    arrives(&part),
                    "This is for one file. For a folder, choose a folder above.".to_string(),
                ],
                names: Vec::new(),
                left_out: Vec::new(),
            })
        }
    }
}

/// What gives a whole copy its own name. `-n`, and in one folder: a name that is taken by then is
/// never replaced.
pub(crate) fn named(part: &str, folder: &Path) -> Vec<String> {
    ["/bin/mv", "-n", part, &folder.display().to_string()]
        .map(String::from)
        .into()
}

pub(crate) fn arrives(part: &str) -> String {
    format!(
        "It arrives in {part} and gets its own name once all of it is here, so nothing on this Mac \
         is replaced. If that name is taken by then, it stays under the first one, or goes inside \
         the folder that has it."
    )
}

/// A name nothing else has made: this process, the time and a count.
pub(crate) fn unused(kind: &str) -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let next = NEXT.fetch_add(1, Ordering::Relaxed);
    let now = UNIX_EPOCH.elapsed().unwrap_or_default().as_nanos();
    format!("tervin-{kind}-{}-{now}-{next}", std::process::id())
}

pub(crate) fn no_control(paths: &[&String]) -> Result<(), String> {
    match paths.iter().any(|s| s.chars().any(char::is_control)) {
        true => Err(
            "A path here holds a line break or another control character, which cannot be typed \
             at a prompt safely."
                .to_string(),
        ),
        false => Ok(()),
    }
}

/// The folder in `local` that a copy of `source` from `alias` goes into, which is not there yet.
pub(crate) fn new_folder(
    local: &Path,
    alias: &str,
    source: &str,
    name: &str,
) -> Result<PathBuf, String> {
    if source.is_empty() {
        return Err(format!("Say what on {alias} to copy."));
    }
    if !local.is_dir() {
        return Err(format!("{} is not a folder on this Mac.", local.display()));
    }
    let file = source.rsplit('/').next().unwrap_or_default();
    let name = match name {
        "" => format!("{file} from {alias}"),
        given => given.to_string(),
    };
    if [file, &name]
        .iter()
        .any(|n| matches!(*n, "" | "." | ".." | "~"))
        || name.contains('/')
    {
        return Err(
            "Give a name to copy there and a plain name for the new folder here.".to_string(),
        );
    }
    let folder = local.join(name);
    // `symlink_metadata`, so a link that leads nowhere counts: mkdir refuses that too.
    match std::fs::symlink_metadata(&folder) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(folder),
        Err(e) => Err(format!("{} could not be looked at: {e}", folder.display())),
        Ok(_) => Err(format!(
            "{} already exists. Give the new folder another name.",
            folder.display()
        )),
    }
}

/// An absolute path without a closing slash: absolute, so neither a leading dash nor a colon in a
/// name can be read as an option or a host.
pub(crate) fn on_this_mac(typed: &str, home: Option<&Path>) -> Result<PathBuf, String> {
    let path = match (typed.strip_prefix('~'), home) {
        (Some(rest), Some(home)) if rest.is_empty() || rest.starts_with('/') => {
            home.join(rest.trim_start_matches('/'))
        }
        _ => PathBuf::from(typed),
    };
    if !path.is_absolute() {
        return Err("Give the whole path on this Mac, from / or from ~.".to_string());
    }
    Ok(path.components().collect())
}

/// `scp` reads the path it fetches as a pattern, so a name with `[1]` in it would find another.
fn literal(path: &str) -> String {
    let mut out = String::new();
    for c in path.chars() {
        if matches!(c, '*' | '?' | '[' | ']' | '\\') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(way: CopyWay, local: &Path, remote: &str, name: &str) -> CopyRequest {
        CopyRequest {
            alias: "prod".to_string(),
            way,
            local: local.display().to_string(),
            remote: remote.to_string(),
            name: name.to_string(),
        }
    }

    #[test]
    fn a_copy_from_a_host_never_names_a_path_that_is_already_on_this_mac() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("report.csv"), "mine").unwrap();
        std::os::unix::fs::symlink("/nowhere/at/all", dir.path().join("gone")).unwrap();
        for (remote, name) in [("/srv/x", "report.csv"), ("/srv/x", "gone")] {
            let why =
                plan(&request(CopyWay::FromHost, dir.path(), remote, name), None).unwrap_err();
            assert!(why.contains("already exists"), "{why}");
        }
        let free = plan(
            &request(CopyWay::FromHost, dir.path(), "/srv/report.csv", ""),
            None,
        )
        .unwrap();
        let part = free.make.unwrap();
        let folder = dir.path().join("report.csv from prod");
        assert_eq!(
            free.then,
            ["/bin/mv", "-n", &part, &folder.display().to_string()]
        );
        // Never `-r`: a folder's names could become one file here.
        assert_eq!(
            free.argv,
            [
                "scp",
                "-s",
                "prod:/srv/report.csv",
                &format!("{part}/report.csv")
            ]
        );
    }

    #[test]
    fn what_cannot_be_copied_as_it_was_asked_is_refused_with_a_reason() {
        let dir = tempfile::tempdir().unwrap();
        for alias in ["-oProxyCommand=x", "a b", "you@prod", "prod:22", ""] {
            let mut asked = request(CopyWay::ToHost, dir.path(), "", "");
            asked.alias = alias.to_string();
            assert!(plan(&asked, None).is_err(), "{alias}");
        }
        for (remote, name) in [
            ("", ""),
            ("/", ""),
            ("a\nb", ""),
            ("~", ""),
            ("x/..", ""),
            ("x", "a/b"),
        ] {
            let asked = request(CopyWay::FromHost, dir.path(), remote, name);
            assert!(plan(&asked, None).is_err(), "{remote:?} {name:?}");
        }
        assert!(plan(
            &request(CopyWay::ToHost, Path::new("notes.txt"), "", ""),
            None
        )
        .is_err());
        let absent = dir.path().join("absent");
        assert!(plan(&request(CopyWay::ToHost, &absent, "", ""), None).is_err());
    }

    #[test]
    fn home_is_read_here_for_this_mac_and_by_the_host_for_the_host() {
        let home = tempfile::tempdir().unwrap();
        let asked = request(CopyWay::ToHost, Path::new("~/"), "~/in", "");
        let plan = plan(&asked, Some(home.path())).unwrap();
        assert_eq!(plan.argv[3], home.path().display().to_string());
        assert_eq!(plan.argv[4], "prod:~/in");
        assert!(plan.notes.iter().any(|n| n.contains("follows links")));
    }
}
