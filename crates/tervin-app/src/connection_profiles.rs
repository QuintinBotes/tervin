//! Connections the user has named, and where they are kept.
//!
//! A saved connection is the first thing in `session-manager` that Tervin has to
//! remember. [`Connections::discover`] keeps nothing: it re-reads `~/.ssh/config`,
//! `/etc/shells`, tmux, zellij and `/dev` on every call, which is right for a list
//! of what exists on the machine and useless for a list of what the user has
//! chosen to keep.
//!
//! It lives in the workspace database's key-value table — the one behind
//! `settings_get`/`settings_set` — rather than in a fourth config file. The
//! database is already opened at startup, already pruned, already backed up with
//! the session; a new dotfile would be a fourth thing to find, to migrate and to
//! explain.
//!
//! ## Rows this version cannot read are not deleted
//!
//! The stored value is a JSON array, and every read parses it one element at a
//! time. A row that fails — written by a later version, or hand-edited — is
//! reported as a sentence and is *carried through the next write untouched*. The
//! obvious implementation reads `Vec<ConnectionProfile>` and writes back what it
//! read, which silently deletes anything it did not understand the first time
//! somebody renames an unrelated profile. Dropping what cannot be classified is
//! the failure mode the honesty rule names, and it applies to stored rows as much
//! as to events.

use block_engine::Store;
use serde::Serialize;
use serde_json::Value;
use session_manager::{ConnectionProfile, LaunchSpec, ShellProfile};

/// The settings key the array is stored under.
///
/// Namespaced like the other keys in that table (`appearance`, `listColumnWidth`)
/// rather than given a table of its own: this is a short list of user choices, not
/// a queryable entity, and a schema migration for it would be ceremony.
pub const STORE_KEY: &str = "connectionProfiles";

/// A saved connection, together with what it would run right now.
///
/// The spec is resolved on read rather than stored, so a row previews the command
/// the current config produces — see [`ConnectionProfile::to_launch`]. `remote`
/// comes from [`session_manager::SessionKind::is_remote`] rather than being
/// decided again in the UI, because two copies of that rule is how a pane ends up
/// treated as local while it is on someone else's machine.
#[derive(Debug, Clone, Serialize)]
pub struct SavedConnection {
    pub profile: ConnectionProfile,
    pub spec: LaunchSpec,
    pub remote: bool,
}

/// Everything in the saved list, including what could not be read.
#[derive(Debug, Clone, Default, Serialize)]
pub struct SavedConnections {
    pub profiles: Vec<SavedConnection>,
    /// One sentence per row that did not parse. Rendered verbatim.
    ///
    /// Never empty *and* silent: a stored connection that has stopped working is
    /// exactly the thing a user would otherwise notice by its absence.
    pub unreadable: Vec<String>,
}

/// Read the saved list, resolving each row into the command it runs.
pub fn load(store: &Store, shells: &[ShellProfile]) -> Result<SavedConnections, String> {
    match read_rows(store)? {
        Rows::Array(rows) => Ok(assemble(rows, Vec::new(), shells)),
        Rows::Unreadable(complaint) => Ok(SavedConnections {
            profiles: Vec::new(),
            unreadable: vec![complaint],
        }),
    }
}

/// Add a connection, or replace the one with the same id.
///
/// Returns the whole list, because the caller is a UI that has just changed it and
/// would otherwise have to ask again — and because the answer includes whether
/// anything else in the list is unreadable, which the caller cannot know.
pub fn save(
    store: &Store,
    profile: ConnectionProfile,
    shells: &[ShellProfile],
) -> Result<SavedConnections, String> {
    if let Some(problem) = profile.problem() {
        return Err(problem);
    }

    let mut rows = writable(store)?;
    let value = serde_json::to_value(&profile).map_err(|e| e.to_string())?;
    match rows.iter().position(|row| id_of(row) == Some(&profile.id)) {
        // Replaced in place: a rename keeps a connection where the user last saw it
        // rather than moving it to the bottom of the list.
        Some(index) => rows[index] = value,
        None => rows.push(value),
    }
    write_rows(store, &rows)?;
    Ok(assemble(rows, Vec::new(), shells))
}

/// Forget one connection.
///
/// An id that is not there is not an error: two windows can delete the same row,
/// and the second one asking for a state that already holds is not a failure.
pub fn delete(
    store: &Store,
    id: &str,
    shells: &[ShellProfile],
) -> Result<SavedConnections, String> {
    let mut rows = writable(store)?;
    rows.retain(|row| id_of(row) != Some(id));
    write_rows(store, &rows)?;
    Ok(assemble(rows, Vec::new(), shells))
}

/// The stored value: an array of rows, or a reason it is not one.
enum Rows {
    Array(Vec<Value>),
    Unreadable(String),
}

/// The raw array as stored.
///
/// Kept as `Value`s rather than parsed profiles for the reason in the module
/// header: these are what gets written back, so a row this version cannot read
/// still survives a write.
fn read_rows(store: &Store) -> Result<Rows, String> {
    let Some(raw) = store.kv_get(STORE_KEY).map_err(|e| e.to_string())? else {
        return Ok(Rows::Array(Vec::new()));
    };
    Ok(match serde_json::from_str::<Vec<Value>>(&raw) {
        Ok(rows) => Rows::Array(rows),
        Err(e) => Rows::Unreadable(format!(
            "Your saved connections could not be read ({e}), so none are offered. Nothing \
             has been deleted."
        )),
    })
}

/// The rows, or a refusal — for the two paths that are about to write.
///
/// A value that did not parse cannot be edited: replacing it with a list built from
/// the part this version understood, which is none of it, would delete the user's
/// connections as a side effect of saving an unrelated one. So a write refuses and
/// says so, and the stored value stays where it is until somebody looks at it.
fn writable(store: &Store) -> Result<Vec<Value>, String> {
    match read_rows(store)? {
        Rows::Array(rows) => Ok(rows),
        Rows::Unreadable(complaint) => Err(format!(
            "{complaint} Saving now would replace them, so nothing was saved."
        )),
    }
}

fn write_rows(store: &Store, rows: &[Value]) -> Result<(), String> {
    let text = serde_json::to_string(rows).map_err(|e| e.to_string())?;
    store.kv_set(STORE_KEY, &text).map_err(|e| e.to_string())
}

fn id_of(row: &Value) -> Option<&str> {
    row.get("id").and_then(Value::as_str)
}

/// Turn stored rows into what the UI renders, one row at a time.
fn assemble(
    rows: Vec<Value>,
    mut unreadable: Vec<String>,
    shells: &[ShellProfile],
) -> SavedConnections {
    let mut profiles = Vec::new();
    for row in rows {
        match serde_json::from_value::<ConnectionProfile>(row.clone()) {
            Ok(profile) => {
                let spec = profile.to_launch(shells);
                profiles.push(SavedConnection {
                    remote: profile.kind.is_remote(),
                    profile,
                    spec,
                });
            }
            Err(e) => unreadable.push(match row.get("label").and_then(Value::as_str) {
                // Named where it can be, because "one of your connections" sends
                // somebody looking through all of them.
                Some(label) => format!(
                    "The saved connection \"{label}\" could not be read ({e}), so it is not \
                     offered. It has been left as it is."
                ),
                None => format!(
                    "A saved connection could not be read ({e}), so it is not offered. It has \
                     been left as it is."
                ),
            }),
        }
    }
    SavedConnections {
        profiles,
        unreadable,
    }
}
