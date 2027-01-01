//! The outside services Tervin asks for a project: Slack, GitHub through `gh`, and SCF (#1070).
//!
//! Everything that asks one holds a [`MayAsk`], which is given its project where the thing arose
//! and reads the switch again just before the request. It fails closed, unlike the screens: a row
//! that cannot be read and a place that cannot be told both mean that nothing is asked.
//!
//! Only these three. A tracker is only ever tested, and `git`, a model's endpoint or an agent's
//! own traffic is under no switch here.

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::Arc;

use block_engine::Store;

use super::{standing, whose_under, Whose};

pub const SLACK: &str = "service:slack";
pub const GITHUB: &str = "service:github";
pub const SCF: &str = "service:scf";

pub(super) const ALL: [&str; 3] = [SLACK, GITHUB, SCF];

fn name(service: &str) -> &'static str {
    match service {
        SLACK => "Slack",
        GITHUB => "GitHub",
        _ => "SCF",
    }
}

/// Whether one service may be asked about one thing: the projects that thing is of, as they were
/// told where it arose, and never the project in front when it is sent.
#[derive(Clone)]
pub struct MayAsk {
    store: Arc<Store>,
    service: &'static str,
    /// None, and `told`, is what happened in no project, such as in the home folder.
    projects: BTreeSet<String>,
    told: bool,
}

impl std::fmt::Debug for MayAsk {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} for {:?}", name(self.service), self.projects)
    }
}

impl MayAsk {
    /// For the project `dir` is in.
    pub fn of(store: &Arc<Store>, dir: &Path, service: &'static str) -> Self {
        Self::about(store, [dir], service)
    }

    /// For something that happened in each of `places`, which are directories on this Mac. One that
    /// cannot be told is passed over where another can.
    pub fn about<'a>(
        store: &Arc<Store>,
        places: impl IntoIterator<Item = &'a Path>,
        service: &'static str,
    ) -> Self {
        let home = dirs::home_dir();
        let mut may = Self {
            store: Arc::clone(store),
            service,
            projects: BTreeSet::new(),
            told: false,
        };
        for dir in places {
            match whose_under(dir, home.as_deref()) {
                Whose::Project(folder) => may.projects.insert(folder),
                Whose::Nobody => true,
                Whose::Unknown => continue,
            };
            may.told = true;
        }
        may
    }

    /// The switch as it is now, or the sentence saying why nothing is asked.
    pub fn now(&self) -> Result<(), String> {
        let name = name(self.service);
        if !self.told {
            return Err(format!(
                "Tervin cannot tell which project this is for, so it does not ask {name}."
            ));
        }
        for folder in &self.projects {
            let (_, row, readable) = standing(&self.store, folder);
            if !readable {
                return Err(format!(
                    "What was saved for this project could not be read, so Tervin does \
                     not ask {name}. Switch it on in Settings, This project."
                ));
            }
            if !row.is_on(self.service) {
                return Err(format!(
                    "{name} is off for this project, so Tervin does not ask it. Switch it on in \
                     Settings, This project."
                ));
            }
        }
        Ok(())
    }
}
