//! What a pane's programs run in: its Python environment, its Node version and its Kubernetes
//! context, for the pane's header (#1010).
//!
//! The pane's own shell says the names and paths, in a mark it signs at every prompt
//! ([`terminal_core::RunsIn`]). What is read here is read when the window asks, off the prompt, and
//! **nothing is run**: a `node` found on a PATH can be a cloned project's, so its version is taken
//! from where the file is, and where that does not say, no version is.
//!
//! These are labels. Tervin Rules are not given them, and a pane with another shell or another
//! machine at its prompt has none: [`block_engine::BlockBuilder::runs_in`].
//!
//! A kubeconfig holds credentials. One value is taken out of it, only for a pane that draws it, and
//! neither the rest nor an error that could quote it is kept, logged or sent on.

use crate::commands::{CommandError, Result};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Read;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex};
use tauri::State;
use tervin_core::PaneId;

/// A kubeconfig with a hundred clusters and their certificates is about half of this.
const MAX_KUBECONFIG_BYTES: u64 = 1024 * 1024;

/// Longer than the name a cloud gives a context, an AWS one with its account and region included.
const MAX_LABEL_CHARS: usize = 200;

/// Files whose context is remembered. A person has a few; past this all are forgotten and read again.
const MAX_REMEMBERED: usize = 32;

/// One label, and what it was taken from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Seen {
    pub text: String,
    pub from: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct PaneRunsIn {
    pub python: Option<Seen>,
    pub node: Option<Seen>,
    pub kube: Option<Seen>,
}

/// What this pane's shell said its programs run in. The kubeconfig is opened only where `kube` asks.
#[tauri::command]
pub async fn pane_runs_in(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    kube: bool,
) -> Result<PaneRunsIn> {
    let state = Arc::clone(&state);
    // A home folder can be on a disk that is slow to answer.
    tauri::async_runtime::spawn_blocking(move || of(&state, &PaneId::from_external(pane_id), kube))
        .await
        .map_err(|e| CommandError::new("pane_runs_in", e))
}

pub fn of(state: &AppState, id: &PaneId, kube: bool) -> PaneRunsIn {
    let (said, cwd) = {
        let panes = state.panes.read();
        let Some(pane) = panes
            .get(id)
            .filter(|pane| !pane.exited && pane.supervisor_lost.is_none())
        else {
            return PaneRunsIn::default();
        };
        let Some(said) = pane.builder.runs_in() else {
            return PaneRunsIn::default();
        };
        (said.clone(), pane.builder.cwd().to_string())
    };
    PaneRunsIn {
        python: python(&said.venv, &said.conda),
        node: node(&said.node),
        kube: kube
            .then(|| kube_context(&said.kube, Path::new(&cwd)))
            .flatten(),
    }
}

/// `text` with nothing in it that is not drawn as it is, and not longer than a label can be.
fn label(text: &str) -> String {
    text.chars()
        .take(MAX_LABEL_CHARS)
        .map(|c| match block_engine::extension::plain_char(c) {
            true => c,
            false => char::REPLACEMENT_CHARACTER,
        })
        .collect()
}

/// Both names where the shell has both. Which one's `python` comes first is PATH's to say, and
/// drawing one alone would be Tervin saying it.
fn python(venv: &str, conda: &str) -> Option<Seen> {
    let set: Vec<_> = [("VIRTUAL_ENV", venv), ("CONDA_DEFAULT_ENV", conda)]
        .into_iter()
        .filter(|(_, value)| !value.is_empty())
        .collect();
    (!set.is_empty()).then(|| Seen {
        text: label(
            &set.iter()
                .map(|(_, value)| environment_name(value))
                .collect::<Vec<_>>()
                .join(" · "),
        ),
        from: set
            .iter()
            .map(|(name, value)| format!("{name}={}", label(value)))
            .collect::<Vec<_>>()
            .join("\n"),
    })
}

/// The folder an environment is in, with the one above it where every project uses that name.
fn environment_name(value: &str) -> String {
    let mut parts = value.rsplit('/').filter(|part| !part.is_empty());
    let name = parts.next().unwrap_or(value);
    match parts.next() {
        Some(above) if matches!(name, ".venv" | "venv" | ".env" | "env") => {
            format!("{above}/{name}")
        }
        _ => name.to_string(),
    }
}

fn node(path: &str) -> Option<Seen> {
    // A relative one is found from the folder the pane is in, which can be a cloned project.
    let path = Path::new(path).is_absolute().then_some(path)?;
    let real = std::fs::canonicalize(path).ok()?;
    Some(Seen {
        text: node_version(&real)?,
        from: label(&real.display().to_string()),
    })
}

/// The version in the path of a `node`, as nvm, fnm, asdf, mise, volta, nodenv and Homebrew lay
/// one out: `…/node/v22.3.0/bin/node`. The folder above must be named for Node, because another
/// program can carry a `node` inside a version folder of its own.
///
/// A shim or `/usr/local/bin/node` has no version in its path, and none is said.
fn node_version(real: &Path) -> Option<String> {
    let dir = real.strip_prefix("/").ok()?.parent()?;
    if real.file_name()? != "node" || dir.file_name()? != "bin" {
        return None;
    }
    let names: Vec<_> = dir
        .parent()?
        .iter()
        .rev()
        .map(|part| part.to_str().unwrap_or_default())
        .collect();
    // fnm puts one folder, `installation`, between the version and `bin`.
    let names = match names.split_first() {
        Some((&"installation", rest)) => rest,
        _ => &names[..],
    };
    let (version, above) = names.split_first()?;
    // `22.3.0_1` is Homebrew's second build of 22.3.0.
    let version = version.strip_prefix('v').unwrap_or(version);
    let version = version.split('_').next()?;
    let numbers: Vec<_> = version.split('.').collect();
    let whole = |n: &&str| !n.is_empty() && n.len() < 6 && n.bytes().all(|b| b.is_ascii_digit());
    let owner = above.iter().find(|name| **name != "versions")?;
    let owner = owner.strip_prefix('.').unwrap_or(owner);
    // `node@22` is Homebrew's. Not every name that begins so: `node-red` has versions of its own.
    let owner = owner.split('@').next()?;
    let nodes = ["node", "nodejs", "node-versions", "nodenv", "nvm"].contains(&owner);
    (numbers.len() == 3 && numbers.iter().all(whole) && nodes).then(|| format!("v{version}"))
}

/// The context `kubectl` would use with `files`: the first that sets one, passing over a file that is
/// not there. Nothing where any of them cannot be read: `kubectl` then uses none.
fn kube_context(files: &str, cwd: &Path) -> Option<Seen> {
    let mut first = None;
    for file in files.split(':').filter(|file| !file.is_empty()) {
        let path = cwd.join(file);
        let context = current_context(&path).ok()?;
        first = first.or_else(|| {
            Some(Seen {
                text: label(&context?),
                from: label(&path.display().to_string()),
            })
        });
    }
    first
}

/// Why is not said: an error about this file can quote it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Unread;

/// The one value that is taken out of the file.
#[derive(Deserialize)]
struct Kubeconfig {
    #[serde(rename = "current-context")]
    current_context: Option<String>,
}

/// What tells a file from the one that was read: another file under the name, or a write to it.
type Stamp = (u64, u64, i64, i64, u64);
type Remembered = HashMap<PathBuf, (Stamp, Option<String>)>;

/// So that a file that has not changed is not read again at every prompt.
static READ: LazyLock<Mutex<Remembered>> = LazyLock::new(Default::default);

fn current_context(path: &Path) -> std::result::Result<Option<String>, Unread> {
    // `<(…)` names a handle of the shell's, and that number here is one of Tervin's own.
    if path.starts_with("/dev") || path.starts_with("/proc") {
        return Err(Unread);
    }
    // A pipe would otherwise hold this thread until something wrote to it.
    let file = match std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NONBLOCK)
        .open(path)
    {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(Unread),
    };
    let meta = file
        .metadata()
        .ok()
        .filter(|meta| meta.is_file() && meta.len() <= MAX_KUBECONFIG_BYTES)
        .ok_or(Unread)?;
    let stamp = (
        meta.dev(),
        meta.ino(),
        meta.ctime(),
        meta.ctime_nsec(),
        meta.len(),
    );
    let remembered = || READ.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((then, context)) = remembered().get(path) {
        if *then == stamp {
            return Ok(context.clone());
        }
    }
    let mut bytes = Vec::new();
    file.take(MAX_KUBECONFIG_BYTES)
        .read_to_end(&mut bytes)
        .map_err(|_| Unread)?;
    // An empty file is a document with nothing in it, and so is one of only comments.
    let context = serde_norway::from_slice::<Option<Kubeconfig>>(&bytes)
        .map_err(|_| Unread)?
        .and_then(|config| config.current_context)
        .filter(|context| !context.is_empty());
    let mut remembered = remembered();
    if remembered.len() >= MAX_REMEMBERED {
        remembered.clear();
    }
    remembered.insert(path.to_path_buf(), (stamp, context.clone()));
    Ok(context)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CONFIG: &str = "apiVersion: v1\nkind: Config\ncurrent-context: \"staging\"\nusers:\n\
                          - name: me\n  user:\n    token: not-for-anybody\n";

    fn context(files: &str, cwd: &Path) -> Option<String> {
        kube_context(files, cwd).map(|seen| seen.text)
    }

    #[test]
    fn a_node_version_is_read_from_the_path_of_a_version_manager_and_no_other() {
        for (path, version) in [
            ("/h/.nvm/versions/node/v22.3.0/bin/node", Some("v22.3.0")),
            (
                "/h/.local/share/fnm/node-versions/v20.11.1/installation/bin/node",
                Some("v20.11.1"),
            ),
            (
                "/h/.asdf/installs/nodejs/18.20.4/bin/node",
                Some("v18.20.4"),
            ),
            (
                "/h/.local/share/mise/installs/node/22.3.0/bin/node",
                Some("v22.3.0"),
            ),
            (
                "/h/.volta/tools/image/node/22.3.0/bin/node",
                Some("v22.3.0"),
            ),
            ("/h/.nodenv/versions/22.3.0/bin/node", Some("v22.3.0")),
            ("/h/.local/share/nvm/v22.3.0/bin/node", Some("v22.3.0")),
            (
                "/opt/homebrew/Cellar/node@22/22.23.1_1/bin/node",
                Some("v22.23.1"),
            ),
            // No version is there to read.
            ("/usr/local/bin/node", None),
            ("/h/.volta/bin/volta-shim", None),
            ("/h/.asdf/shims/node", None),
            // Another program's version, and a name that is not a version.
            ("/opt/editor/3.1.4/bin/node", None),
            ("/opt/node-red/3.1.4/bin/node", None),
            ("/h/.nvm/versions/node/latest/bin/node", None),
            ("/h/.nvm/versions/node/v22.3/bin/node", None),
            ("/node", None),
        ] {
            assert_eq!(node_version(Path::new(path)).as_deref(), version, "{path}");
        }
    }

    #[test]
    fn a_node_that_is_a_link_is_read_where_it_leads_and_a_relative_one_is_not_looked_for() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("node-versions/v21.0.1/installation/bin");
        std::fs::create_dir_all(&real).unwrap();
        std::fs::write(real.join("node"), "").unwrap();
        // How fnm changes the version a shell has without changing its PATH.
        std::os::unix::fs::symlink(real.parent().unwrap(), dir.path().join("shell")).unwrap();
        let link = dir.path().join("shell/bin/node");
        assert_eq!(node(link.to_str().unwrap()).unwrap().text, "v21.0.1");
        assert_eq!(node("./node"), None);
        assert_eq!(node(""), None);
    }

    #[test]
    fn a_python_environment_is_named_by_its_folder_and_both_are_said_where_both_are_set() {
        let text = |venv, conda| python(venv, conda).map(|seen| seen.text);
        assert_eq!(text("", ""), None);
        assert_eq!(text("/w/app/.venv", "").as_deref(), Some("app/.venv"));
        assert_eq!(text("/h/envs/data/", "").as_deref(), Some("data"));
        assert_eq!(text("", "base").as_deref(), Some("base"));
        assert_eq!(
            text("/w/app/.venv", "/h/envs/ml").as_deref(),
            Some("app/.venv · ml")
        );
        // Nothing that moves the text around it, and nothing without an end.
        assert_eq!(
            text("/h/a\u{202e}b\n", "").as_deref(),
            Some("a\u{fffd}b\u{fffd}")
        );
        assert_eq!(text(&"x".repeat(5000), "").unwrap().len(), MAX_LABEL_CHARS);
    }

    #[test]
    fn the_context_follows_kubectls_rule_for_several_files() {
        let dir = tempfile::tempdir().unwrap();
        let write = |name: &str, text: &str| std::fs::write(dir.path().join(name), text).unwrap();
        write("a", CONFIG);
        write("b", "current-context: prod\n");
        write("none", "clusters: []\ncurrent-context: ''\n");
        write("empty", "");
        write("json", r#"{"kind":"Config","current-context":"from-json"}"#);
        write("broken", "current-context: [\n");
        let read = |files: &str| context(files, dir.path());

        // Relative ones are from the pane's folder, as `kubectl` reads them.
        assert_eq!(read("a:b").as_deref(), Some("staging"));
        assert_eq!(read("b:a").as_deref(), Some("prod"));
        assert_eq!(read(":missing:none:empty:b").as_deref(), Some("prod"));
        assert_eq!(read("json").as_deref(), Some("from-json"));
        assert_eq!(read("missing"), None);
        assert_eq!(read(""), None);
        // `kubectl` reads every one of them, and stops at an error in any.
        assert_eq!(read("broken:b"), None);
        assert_eq!(read("b:broken"), None);
    }

    #[test]
    fn a_context_changed_by_anybody_is_read_again_and_a_pipe_is_not_waited_on() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("config");
        let named = file.to_str().unwrap();
        std::fs::write(&file, "current-context: aaaa\n").unwrap();
        assert_eq!(context(named, dir.path()).as_deref(), Some("aaaa"));
        assert_eq!(context(named, dir.path()).as_deref(), Some("aaaa"));
        // The same length, straight after.
        std::fs::write(&file, "current-context: bbbb\n").unwrap();
        assert_eq!(context(named, dir.path()).as_deref(), Some("bbbb"));

        let too_long = format!(
            "current-context: a\n#{}",
            "x".repeat(MAX_KUBECONFIG_BYTES as usize)
        );
        std::fs::write(&file, too_long).unwrap();
        assert_eq!(context(named, dir.path()), None);

        let pipe = dir.path().join("pipe");
        let name = std::ffi::CString::new(pipe.to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
        assert_eq!(context(pipe.to_str().unwrap(), dir.path()), None);
        assert_eq!(context("/dev/fd/3", dir.path()), None);
    }
}
