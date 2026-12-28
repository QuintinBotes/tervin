//! The `scp` command that copies one file or folder to a host, or from it (#1012).
//!
//! Tervin composes the words and runs none of them. The person reads the line, and it is their
//! own Return in a pane that starts it, so `scp`'s questions and progress are theirs to see.
//!
//! `-s` asks for the SFTP protocol by name. Under it a remote path is a path and not a line for
//! the account's shell there, and an `scp` too old to know the flag refuses to start.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CopyWay {
    ToHost,
    FromHost,
}

/// What a person asked to copy. `name` is what it is called on this Mac, and is read only on the
/// way from a host; empty takes the name it has there.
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
    pub argv: Vec<String>,
    pub notes: Vec<String>,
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
    if [local, remote, name]
        .iter()
        .any(|s| s.chars().any(char::is_control))
    {
        return Err(
            "A path here holds a line break or another control character, which cannot be typed \
             at a prompt safely."
                .to_string(),
        );
    }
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
            Ok(CopyPlan { argv, notes })
        }
        CopyWay::FromHost => {
            let source = remote.trim_end_matches('/');
            if source.is_empty() {
                return Err(format!("Say which file or folder on {alias} to copy."));
            }
            if !local.is_dir() {
                return Err(format!("{} is not a folder on this Mac.", local.display()));
            }
            let name = match name.as_str() {
                "" => source.rsplit('/').next().unwrap_or_default(),
                given => given,
            };
            if matches!(name, "" | "." | ".." | "~") || name.contains('/') {
                return Err("Give it a plain name for this Mac.".to_string());
            }
            let to = local.join(name);
            // `symlink_metadata`, so a link that leads nowhere counts: scp would write through it.
            match std::fs::symlink_metadata(&to) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(format!("{} could not be looked at: {e}", to.display())),
                Ok(_) => {
                    return Err(format!(
                        "{} already exists, and scp would replace it or write into it without a \
                         question. Give the copy another name.",
                        to.display()
                    ))
                }
            }
            // It takes a file as well, and from here nothing says which of the two this is.
            argv.push("-r".to_string());
            argv.push(format!("{alias}:{}", literal(source)));
            argv.push(to.display().to_string());
            Ok(CopyPlan {
                argv,
                notes: vec![
                    format!(
                        "Nothing on this Mac is called {} now. scp does not ask, so a file made \
                         there before it starts to write is replaced.",
                        to.display()
                    ),
                    "If it is a folder, scp follows links inside it, so what they point at on the \
                     host is copied too. Two names in it that differ only in capitals become one \
                     file on a disk that does not tell them apart, as most Macs' do not."
                        .to_string(),
                ],
            })
        }
    }
}

/// An absolute path without a closing slash: absolute, so neither a leading dash nor a colon in a
/// name can be read as an option or a host.
fn on_this_mac(typed: &str, home: Option<&Path>) -> Result<PathBuf, String> {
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
        for (remote, name) in [
            ("/srv/report.csv", ""),
            ("/srv/x", "report.csv"),
            ("gone", ""),
        ] {
            let why =
                plan(&request(CopyWay::FromHost, dir.path(), remote, name), None).unwrap_err();
            assert!(why.contains("already exists"), "{why}");
        }
        let free = plan(
            &request(
                CopyWay::FromHost,
                dir.path(),
                "/srv/report.csv",
                "theirs.csv",
            ),
            None,
        )
        .unwrap();
        assert_eq!(free.argv[..4], ["scp", "-s", "-r", "prod:/srv/report.csv"]);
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
