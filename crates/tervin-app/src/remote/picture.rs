//! One picture, copied to the host a pane is on, for the agent there to read (#979).
//!
//! The person pastes it into the pane and is shown a sheet: which host, which file there, how large,
//! and the line that is run. One press sends that and nothing else, on a kept shell's kind of
//! connection ([`super::shell::ssh`]): the person's own config, a host key this machine knows, and
//! nothing forwarded. A file that is there already is never written over.

use sha2::{Digest as _, Sha256};

use super::shell::{quoted, unreached, way};
use super::*;

/// How long a copy may take, the sign-in included. 20 MB, the largest picture, is a minute and a
/// half at 2 Mbit/s, and somebody is waiting for the path.
const COPY_LIMIT: Duration = Duration::from_secs(120);

/// Makes the file `$1` from standard input. `set -C` makes it only where there is none, and what
/// it made stays open until the last byte. One that is not `$2` bytes long is taken away again: a
/// connection that dropped, or a full disk.
///
/// No quote, backslash or `!`, which `host_argv` refuses: the login shell may not be POSIX. Nothing
/// here needs one, because `$1` is a name of [`made_here`]'s and `$2` a number.
const SCRIPT: &str = "umask 077; set -C; made=no; \
    { made=yes; cat >&3; } 3> $1; \
    if [ $made = no ]; then echo tervin: not made; \
    elif [ $(wc -c < $1) -eq $2 ]; then echo tervin: copied; \
    else rm -f $1; echo tervin: short; fi";

/// Everything one press will do, shown before it. The window hands back what it showed, and
/// [`copy`] composes it again and refuses where the two differ.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sheet {
    pub alias: String,
    /// What `ssh` resolves the alias to.
    pub resolved: String,
    /// The fingerprints this machine holds for the host, one line each.
    pub host_keys: Vec<String>,
    /// The file on the host.
    pub path: String,
    pub bytes: usize,
    /// The picture's own digest, so that no other one of its size is sent under this sheet.
    pub sha256: String,
    /// What `ssh` hands the host's login shell.
    pub command_line: String,
    /// What crosses, a sentence each.
    pub crosses: Vec<String>,
}

/// What a press would do with this picture, a file with that `extension`. Reads this
/// machine's ssh config and known-hosts files and connects to nothing.
pub fn sheet(alias: &str, extension: &str, picture: &[u8], ssh: &Ssh) -> Result<Sheet> {
    let name = uuid::Uuid::new_v4().simple();
    compose(
        alias,
        &format!("/tmp/tervin-{name}.{extension}"),
        picture,
        ssh,
    )
}

/// A path [`sheet`] made: nothing the window says decides where on a host a file goes.
fn made_here(path: &str) -> bool {
    let name = path
        .strip_prefix("/tmp/tervin-")
        .and_then(|rest| rest.strip_suffix(".png").or(rest.strip_suffix(".jpg")));
    name.is_some_and(|id| id.len() == 32 && id.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f')))
}

fn compose(alias: &str, path: &str, picture: &[u8], ssh: &Ssh) -> Result<Sheet> {
    let bytes = picture.len();
    session_manager::tmux_control::host_argv(alias, None, &[])
        .map_err(|e| CommandError::new("host_refused", e))?;
    if !made_here(path) {
        return Err(CommandError::new(
            "picture_path",
            "That is not a file name Tervin gave.",
        ));
    }
    let way = way(alias, ssh)?;
    let mut crosses = vec![
        format!("The picture, to a new file on {alias} that only your account there can read. A file with that name is never written over."),
        format!("Tervin does not delete it. {alias} may empty /tmp by itself."),
        "Nothing else: no key, no other file, and no environment variable that your ssh config does \
         not name. The connection forwards no agent, no X11 and no port."
            .to_string(),
    ];
    crosses.extend(way.beside);
    Ok(Sheet {
        alias: alias.to_string(),
        resolved: way.resolved,
        host_keys: way.host_keys,
        path: path.to_string(),
        bytes,
        sha256: Sha256::digest(picture)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect(),
        command_line: words(path, &bytes.to_string()).map(sh_quote).join(" "),
        crosses,
    })
}

fn words<'a>(path: &'a str, bytes: &'a str) -> [&'a str; 6] {
    ["sh", "-c", SCRIPT, "sh", path, bytes]
}

/// Copy `picture` as `shown` says. Blocking.
pub fn copy(shown: &Sheet, picture: Vec<u8>, ssh: &Ssh) -> Result<()> {
    let alias = &shown.alias;
    if &compose(alias, &shown.path, &picture, ssh)? != shown {
        return Err(CommandError::new(
            "sheet_changed",
            format!(
                "What {alias} resolves to, its host key or the picture changed after this was \
                 shown, so nothing was sent. Paste it again."
            ),
        ));
    }
    let (from, mut to) = std::io::pipe().map_err(|e| CommandError::new("picture_copy", e))?;
    // On a thread of its own, because a host that reads slowly keeps the write waiting. It ends when
    // `ssh` does: this end is closed with the command.
    std::thread::spawn(move || {
        let _ = to.write_all(&picture);
    });
    let ssh = Ssh {
        wait: ssh.wait.or(Some(COPY_LIMIT)),
        ..ssh.clone()
    };
    let bytes = shown.bytes.to_string();
    let answer = ssh.output_from(alias, &words(&shown.path, &bytes), from.into())?;
    let said = String::from_utf8_lossy(&answer.stderr);
    match reported(&String::from_utf8_lossy(&answer.stdout)) {
        Some("copied") => Ok(()),
        Some("not made") => Err(CommandError::new(
            "picture_copy",
            format!("{alias} did not make {}: {}.", shown.path, quoted(&said)),
        )),
        Some("short") => Err(CommandError::new(
            "picture_copy",
            format!(
                "Only part of the picture reached {alias}, so the file was taken away again: {}.",
                quoted(&said)
            ),
        )),
        // What `ssh` itself answers where there was no connection.
        _ if answer.status.code() == Some(255) => Err(unreached(alias, &said)),
        _ => Err(CommandError::new(
            "picture_copy",
            format!(
                "Tervin did not hear that the picture arrived on {alias}: {}. It may be at {}.",
                quoted(&said),
                shown.path
            ),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The script as the host's `sh` runs it, given `input`, for a file of `size` bytes.
    fn run(path: &Path, input: &[u8], size: usize) -> String {
        let mut child = Command::new("/bin/sh")
            .args(["-c", SCRIPT, "sh"])
            .arg(path)
            .arg(size.to_string())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let _ = child.stdin.take().unwrap().write_all(input);
        let out = child.wait_with_output().unwrap();
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    #[test]
    fn a_file_that_is_there_is_not_written_over_and_half_a_picture_is_not_left() {
        use std::os::unix::fs::PermissionsExt as _;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.png");

        assert_eq!(run(&path, b"half", 9), "tervin: short");
        assert!(!path.exists());

        assert_eq!(run(&path, b"\0whole\xff\n", 8), "tervin: copied");
        assert_eq!(std::fs::read(&path).unwrap(), b"\0whole\xff\n");
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);

        assert_eq!(run(&path, b"another", 7), "tervin: not made");
        assert_eq!(std::fs::read(&path).unwrap(), b"\0whole\xff\n");

        // Nor through a link to a file that is not there yet.
        let (link, target) = (dir.path().join("l.png"), dir.path().join("t.png"));
        std::os::unix::fs::symlink(&target, &link).unwrap();
        assert_eq!(run(&link, b"another", 7), "tervin: not made");
        assert!(!target.exists());
    }

    #[test]
    fn a_path_the_window_made_up_is_refused() {
        let id = "0123456789abcdef0123456789abcdef";
        assert!(made_here(&format!("/tmp/tervin-{id}.png")));
        for path in [
            "/home/you/.ssh/authorized_keys".to_string(),
            format!("/tmp/tervin-{id}"),
            format!("/tmp/tervin-../{id}.png"),
            format!("/tmp/tervin-{id}.png/../x.png"),
        ] {
            assert!(!made_here(&path), "{path}");
        }
    }
}
