//! A project's saved isolation defaults (spec 008, A3 as decided): `config_dir()/isolation.toml`,
//! one table per project, keyed by its canonical root.
//!
//! A file and not the board, so no other build sharing the board is made to refuse it. Reading
//! has three answers, and unusable is never read as absent: a saved Container that cannot be
//! read must not become an effective Worktree default. Saving holds one lock across reading the
//! file, changing this project's table and writing it whole, so two saves in one process are
//! applied one after the other. Two builds saving at once are still last-writer-wins for the
//! whole file; the lock does not claim otherwise.
//!
//! The store has no tier rule: it keeps what Settings chose, lower or higher. What a launch
//! takes from it, and what a `.tervin/` file may add, is decided in `tier` below, which the
//! preview calls.

use std::path::{Path, PathBuf};

use agent_runtime::isolation::Mount;
use serde::{Deserialize, Serialize};
use tervin_core::Isolation;

/// Where the person chose the image from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImageSource {
    /// A tag typed in Settings.
    Settings,
    /// The image built from `.tervin/Dockerfile`, used only while the file's bytes are the
    /// ones the person consented to.
    Dockerfile,
}

/// One project's saved defaults, as the file holds them and as IPC carries them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectIsolation {
    /// Required: a table without it is unusable, never a Worktree default.
    pub default_tier: Isolation,
    #[serde(default)]
    pub image: Option<String>,
    /// The id `docker image inspect` printed when the image was chosen. A launch runs this id,
    /// and a tag that names another one since is refused until it is chosen again.
    #[serde(default)]
    pub image_id: Option<String>,
    #[serde(default)]
    pub image_source: Option<ImageSource>,
    /// The `.tervin/Dockerfile` digest the person consented to, re-read at save and at launch.
    #[serde(default)]
    pub consented_digest: Option<String>,
    /// As the person wrote them; the preview canonicalises each source.
    #[serde(default)]
    pub extra_mounts: Vec<Mount>,
}

/// What reading the file found for one project.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Saved {
    /// No file, or no table for this project: no saved defaults.
    #[default]
    Absent,
    Read {
        defaults: ProjectIsolation,
    },
    /// The file exists and cannot be used, with why. Never read as absent.
    Unusable {
        path: PathBuf,
        reason: String,
    },
}

impl Saved {
    pub fn defaults(&self) -> Option<&ProjectIsolation> {
        match self {
            Saved::Read { defaults } => Some(defaults),
            _ => None,
        }
    }
}

/// `config_dir()/isolation.toml`.
pub fn path() -> PathBuf {
    tervin_core::paths::config_dir().join("isolation.toml")
}

const HEADER: &str =
    "# Isolation defaults, one table per project root, written by Tervin's Settings.\n";

/// One save at a time in this process: a `static` because two `AppState`s in one test
/// process write the same file.
static SAVE: parking_lot::Mutex<()> = parking_lot::const_mutex(());

/// The file whole. A link at `path` is refused, never read: its target's TOML is not
/// something Tervin wrote, so it is unusable rather than this project's defaults.
fn whole(path: &Path) -> Result<Option<toml::Table>, String> {
    match tervin_core::paths::open_not_following(path).and_then(std::io::read_to_string) {
        Ok(text) => text
            .parse::<toml::Table>()
            .map(Some)
            .map_err(|e| format!("it is not valid TOML: {}", e.message())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// The defaults saved for the project at `root`.
pub fn read(path: &Path, root: &Path) -> Saved {
    let unusable = |reason: String| Saved::Unusable {
        path: path.to_path_buf(),
        reason,
    };
    let table = match whole(path) {
        Ok(Some(table)) => table,
        Ok(None) => return Saved::Absent,
        Err(why) => return unusable(why),
    };
    match table.get(&crate::work::project_key(root)) {
        None => Saved::Absent,
        Some(value) => match value.clone().try_into::<ProjectIsolation>() {
            Ok(defaults) => Saved::Read { defaults },
            Err(e) => unusable(e.message().to_string()),
        },
    }
}

/// Replace the project's table with `defaults`, keeping every other project's as it was.
/// A file that cannot be read is not overwritten: it may hold another project's defaults.
pub fn save(path: &Path, root: &Path, defaults: &ProjectIsolation) -> Result<(), String> {
    let _one = SAVE.lock();
    let mut table = whole(path)
        .map_err(|why| {
            format!(
                "{} could not be read, so it was not overwritten: {why}. Fix or remove it, then save again.",
                path.display()
            )
        })?
        .unwrap_or_default();
    let value = toml::Value::try_from(defaults).map_err(|e| e.to_string())?;
    table.insert(crate::work::project_key(root), value);
    let text = toml::to_string(&table).map_err(|e| e.to_string())?;
    // Within its own directory, so a link at the name is refused and never written through.
    let dir = path.parent().unwrap_or(Path::new("."));
    tervin_core::paths::write_private_within(dir, path, format!("{HEADER}{text}"))
        .map_err(|e| format!("{} could not be written: {e}", path.display()))
}

/// Whether `.tervin/Dockerfile`, read now, is the file the person consented to: `None` when no
/// consent is recorded, `Some(Err)` with why when it is not the consented bytes.
pub fn consent(root: &Path, defaults: &ProjectIsolation) -> Option<Result<(), String>> {
    let consented = defaults.consented_digest.as_deref()?;
    Some(match block_engine::workspace_dir::dockerfile(root) {
        None => Err("`.tervin/Dockerfile` is no longer there".to_string()),
        Some(Err(problem)) => Err(problem.sentence()),
        Some(Ok(file)) if file.digest == consented => Ok(()),
        Some(Ok(_)) => Err(
            "`.tervin/Dockerfile` changed after you consented to it; read it again in Settings"
                .to_string(),
        ),
    })
}

/// The image a container launch runs when one is saved: the pinned id, while the tag still
/// names it and, for a Dockerfile's image, while the file is the one consented to. `None` when
/// no image is saved or docker found none under the tag, so the probe's own sentence stands.
pub fn image(
    saved: &Saved,
    probe: &agent_runtime::isolation::Probe,
    root: &Path,
) -> Option<Result<agent_runtime::isolation::Image, String>> {
    let defaults = saved.defaults()?;
    let tag = defaults.image.as_deref()?;
    if defaults.image_source == Some(ImageSource::Dockerfile) {
        match consent(root, defaults) {
            Some(Ok(())) => {}
            Some(Err(why)) => {
                return Some(Err(format!(
                    "{why}, so the image built from it is not used"
                )))
            }
            None => {
                return Some(Err(
                    "`.tervin/Dockerfile` has not been consented to, so the image built from it \
                     is not used: read it in Settings"
                        .into(),
                ))
            }
        }
    }
    if probe.requested_image.as_deref() != Some(tag) {
        return Some(Err(format!(
            "the saved image {tag} has not been read from docker since it was chosen: open \
             Settings, Isolation defaults"
        )));
    }
    let found = probe.image.as_ref()?;
    Some(match &defaults.image_id {
        Some(id) if *id == found.digest => Ok(found.clone()),
        _ => Err(format!(
            "the tag {tag} now names a different image than the one you chose; choose it again \
             in Settings"
        )),
    })
}

fn rank(tier: Isolation) -> u8 {
    match tier {
        Isolation::Worktree => 0,
        Isolation::Container => 1,
        Isolation::Gvisor => 2,
    }
}

fn word(tier: Isolation) -> &'static str {
    match tier {
        Isolation::Worktree => "Worktree",
        Isolation::Container => "Container",
        Isolation::Gvisor => "gVisor",
    }
}

/// The tier a launch takes, the preview's line saying what set it, and why it cannot launch.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tier {
    pub tier: Isolation,
    pub line: Option<String>,
    pub unmet: Option<String>,
}

/// The precedence rule (008 T037). The tier chosen in the launch modal is the tier: it is the
/// person's own act. Otherwise the highest of the Task's tier, the saved default and what a
/// consented `.tervin/Dockerfile` proposes (Container), so a file in the repository can only
/// raise the tier. Saved defaults that cannot be read are never read as none.
pub fn tier(chosen: Option<Isolation>, task: Isolation, saved: &Saved, root: &Path) -> Tier {
    let defaults = saved.defaults();
    if let Some(chosen) = chosen {
        let line = match saved {
            Saved::Unusable { path, reason } => Some(format!(
                "The saved isolation defaults in {} could not be read ({reason}); this launch \
                 uses the tier you chose.",
                path.display()
            )),
            Saved::Read { defaults } if rank(chosen) < rank(defaults.default_tier) => {
                Some(format!(
                    "Lowered from {}, this project's saved default, by your choice for this launch.",
                    word(defaults.default_tier)
                ))
            }
            _ => None,
        };
        return Tier {
            tier: chosen,
            line,
            unmet: None,
        };
    }
    if let Saved::Unusable { path, reason } = saved {
        return Tier {
            tier: task,
            line: None,
            unmet: Some(format!(
                "The saved isolation defaults in {} could not be read: {reason}. Fix or remove \
                 the file, or choose a tier for this launch.",
                path.display()
            )),
        };
    }
    let mut tier = task;
    let mut line = None;
    if let Some(saved) = defaults.map(|d| d.default_tier) {
        if rank(saved) > rank(tier) {
            tier = saved;
            line = Some(format!("{}, this project's saved default.", word(saved)));
        }
    }
    let proposal = defaults
        .filter(|d| d.image_source == Some(ImageSource::Dockerfile))
        .and_then(|d| consent(root, d));
    match proposal {
        Some(Ok(())) if rank(Isolation::Container) > rank(tier) => {
            tier = Isolation::Container;
            line = Some(
                "Raised to Container by `.tervin/Dockerfile`, whose bytes you consented to.".into(),
            );
        }
        Some(Ok(())) if rank(Isolation::Container) < rank(tier) => {
            line = Some(format!(
                "`.tervin/Dockerfile` proposes Container, below {}; a file in the repository \
                 cannot lower the tier.",
                word(tier)
            ));
        }
        Some(Err(why)) => {
            line = Some(format!("{why}, so its proposal is not used."));
        }
        _ => {}
    }
    Tier {
        tier,
        line,
        unmet: None,
    }
}
