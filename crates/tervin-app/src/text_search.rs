//! The window's search through the text of the open project's files (#983).
//!
//! `file_index::grep` does the reading. What is here is the seam: which project, the channel
//! what is found goes over, and the way to stop one.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock};

use file_index::grep::{self, Hit, Pattern, Report};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::State;

use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct TextSearch {
    /// The window's own name for this search, which is what stops it.
    pub id: String,
    pub query: String,
    pub regex: bool,
    pub case_sensitive: bool,
    pub limit: usize,
}

/// What was found since the last of these.
#[derive(Debug, Clone, Serialize)]
pub struct Found {
    /// Sent with the hits: the open project can change while a search runs, and a path below
    /// it would then name another file.
    pub root: PathBuf,
    pub files: usize,
    pub hits: Vec<Hit>,
}

type Stops = Mutex<HashMap<String, Arc<AtomicBool>>>;

/// The searches that are running, by id.
static STOPS: LazyLock<Stops> = LazyLock::new(Stops::default);

/// Flags kept before the ones nobody holds are let go: far more than the stops that can be
/// waiting for their search to start, at a hundred bytes each.
const MAX_STOPS: usize = 1024;

/// The flag of the search called `id`, made by whichever of its start and its stop comes
/// first: the two are separate calls, and nothing says they arrive in order.
fn stop_flag(stops: &Stops, id: &str) -> Arc<AtomicBool> {
    let mut stops = stops.lock();
    // A stop that crossed its search's end leaves a flag nobody holds, and so does one still
    // ahead of its start. The window makes the first seldom, so by this many they are old.
    if stops.len() > MAX_STOPS {
        stops.retain(|_, flag| Arc::strong_count(flag) > 1);
    }
    stops.entry(id.to_string()).or_default().clone()
}

#[tauri::command]
pub async fn text_search(
    state: State<'_, Arc<AppState>>,
    request: TextSearch,
    on_found: Channel<Found>,
) -> Result<Report> {
    let root = state.project_root();
    blocking(move || {
        search(&STOPS, root, &request, |found| {
            // A window that has gone cannot be told; its search ends at its own bounds.
            let _ = on_found.send(found);
        })
    })
    .await
}

/// All of [`text_search`] but the state and the channel.
fn search(
    stops: &Stops,
    root: PathBuf,
    request: &TextSearch,
    mut tell: impl FnMut(Found),
) -> Result<Report> {
    let stop = stop_flag(stops, &request.id);
    let answer = Pattern::new(&request.query, request.regex, request.case_sensitive)
        .map(|pattern| {
            grep::search(&root, &pattern, request.limit, &stop, |files, hits| {
                tell(Found {
                    root: root.clone(),
                    files,
                    hits,
                })
            })
        })
        .map_err(|why| {
            CommandError::new("bad_pattern", format!("Not a regular expression: {why}."))
        });
    stops.lock().remove(&request.id);
    answer
}

#[tauri::command]
pub fn text_search_stop(id: String) {
    stop_flag(&STOPS, &id).store(true, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(id: &str, query: &str) -> TextSearch {
        TextSearch {
            id: id.into(),
            query: query.into(),
            regex: true,
            case_sensitive: false,
            limit: 100,
        }
    }

    #[test]
    fn a_stop_ends_the_search_it_names_even_when_it_arrives_first() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.txt"), "quokka\n").unwrap();
        let stops = Stops::default();
        stop_flag(&stops, "one").store(true, Ordering::Relaxed);

        let run = |id: &str| {
            let mut hits = 0;
            let report = search(&stops, dir.path().into(), &asked(id, "quok+a"), |found| {
                assert_eq!(found.root, dir.path());
                hits += found.hits.len();
            })
            .unwrap();
            (report.stopped, hits)
        };
        assert_eq!(run("two"), (None, 1));
        assert_eq!(run("one"), (Some(grep::Stopped::Asked), 0));
        assert!(stops.lock().is_empty(), "an ended search leaves nothing");

        // Nor does it matter how many others were stopped before it began.
        for n in 0..100 {
            stop_flag(&stops, &n.to_string()).store(true, Ordering::Relaxed);
        }
        assert_eq!(run("0"), (Some(grep::Stopped::Asked), 0));
    }

    #[test]
    fn a_pattern_that_does_not_parse_is_refused_with_its_reason() {
        let stops = Stops::default();
        let refused = search(&stops, "/nowhere".into(), &asked("one", "a("), |_| {
            panic!("nothing is searched")
        });
        let said = serde_json::to_string(&refused.unwrap_err()).unwrap();
        assert!(
            said.contains("Not a regular expression: unclosed group."),
            "{said}"
        );
        assert!(stops.lock().is_empty());
    }
}
