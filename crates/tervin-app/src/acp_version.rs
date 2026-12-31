//! Which version of the Agent Client Protocol a profile is asked for, and what was seen of it
//! (spec 033 US3).
//!
//! Version 1 stands unless a person confirmed version 2 for a profile as it then was. The record
//! beside it is history: it says when a session opened and when one of the agent's questions was
//! first answered, and it never raises what Tervin claims about the agent.

use crate::commands::{CommandError, Result};
use crate::state::AppState;
use agent_runtime::acp::{protocol::PROTOCOL_VERSION, v2};
use agent_runtime::{AgentProfile, ProtocolFamily, ProtocolSeen};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

/// One row for each ACP runtime. [`crate::mcp_server::SEEN_KEY`] stands under it with a layout of
/// its own; no runtime has that id.
pub const SEEN_PREFIX: &str = "protocol.seen.";

/// The most a runtime's row keeps. A profile whose arguments are edited leaves the old ones behind,
/// and the newest are the ones a row on screen can still match.
const MOST_KEPT: usize = 32;

/// What one version of one program answered under one profile. Another program's answer is never
/// this one's, so an edited profile starts with nothing seen.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Seen {
    profile: String,
    program: Vec<String>,
    version: String,
    first_session_at: tervin_core::Timestamp,
    last_session_at: tervin_core::Timestamp,
    first_answer_at: Option<tervin_core::Timestamp>,
}

/// An ACP profile's row in Settings.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AcpProfile {
    pub profile_id: String,
    pub runtime_id: String,
    /// The version a new session asks for.
    pub version: u32,
    /// What starts it, as a shell would read it, so no argument is taken for two. The runtime's id
    /// where the profile leaves the program to it.
    pub program: String,
    /// The last session that opened at that version, absent where none has.
    pub last_session_at: Option<tervin_core::Timestamp>,
    pub first_answer_at: Option<tervin_core::Timestamp>,
}

fn program(profile: &AgentProfile) -> Vec<String> {
    let binary = match profile.binary.trim().is_empty() {
        true => &profile.runtime_id,
        false => &profile.binary,
    };
    let mut program = vec![binary.clone()];
    program.extend(profile.args.iter().cloned());
    program
}

/// The program a record is about. With the profile's own `PATH`, which decides what a bare name
/// starts, and no other variable: one can hold a secret.
fn recorded(profile: &AgentProfile) -> Vec<String> {
    let mut of = program(profile);
    of.extend(profile.env.get("PATH").map(|path| format!("PATH={path}")));
    of
}

fn asked(profile: &AgentProfile) -> u32 {
    profile.acp_protocol.unwrap_or(PROTOCOL_VERSION)
}

fn speaks_acp(state: &AppState, runtime_id: &str) -> bool {
    let runtime = state.agents.read().get(runtime_id);
    runtime.is_some_and(|runtime| runtime.protocol() == Some(ProtocolFamily::Acp))
}

fn read(store: &block_engine::Store, runtime_id: &str) -> Vec<Seen> {
    let kept = store.kv_get(&format!("{SEEN_PREFIX}{runtime_id}"));
    // One that cannot be read says nothing was seen, which claims the least.
    (kept.ok().flatten())
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default()
}

/// Keep what a session's handshake, and later its first answer, showed.
pub fn record(store: &block_engine::Store, profile: &AgentProfile, now: &ProtocolSeen) {
    static ONE_AT_A_TIME: parking_lot::Mutex<()> = parking_lot::Mutex::new(());
    let (ProtocolFamily::Acp, Some(version)) = (now.family, &now.negotiated) else {
        return;
    };
    let _writing = ONE_AT_A_TIME.lock();
    let mut seen = read(store, &profile.runtime_id);
    let mine = |s: &Seen| {
        s.profile == profile.id && s.program == recorded(profile) && s.version == *version
    };
    let mut entry = match seen.iter().position(mine) {
        Some(at) => seen.remove(at),
        None => Seen {
            profile: profile.id.clone(),
            program: recorded(profile),
            version: version.clone(),
            first_session_at: now.last_session_at,
            last_session_at: now.last_session_at,
            first_answer_at: None,
        },
    };
    entry.last_session_at = entry.last_session_at.max(now.last_session_at);
    // Two sessions can overlap, and the later one's be told first.
    entry.first_answer_at = (entry.first_answer_at.into_iter())
        .chain(now.first_answer_at)
        .min();
    seen.push(entry);
    let over = seen.len().saturating_sub(MOST_KEPT);
    seen.drain(..over);
    let written = serde_json::to_string(&seen)
        .map_err(|e| e.to_string())
        .and_then(|json| {
            let key = format!("{SEEN_PREFIX}{}", profile.runtime_id);
            store.kv_set(&key, &json).map_err(|e| e.to_string())
        });
    if let Err(e) = written {
        tracing::warn!("an agent's protocol version could not be recorded: {e}");
    }
}

/// Every profile of an ACP agent, with what was seen of the version it asks for now.
pub fn rows(state: &AppState, profiles: &[AgentProfile]) -> Vec<AcpProfile> {
    let acp = |p: &&AgentProfile| speaks_acp(state, &p.runtime_id);
    (profiles.iter().filter(acp))
        .map(|profile| {
            let version = asked(profile);
            let seen = read(&state.store, &profile.runtime_id)
                .into_iter()
                .find(|s| {
                    s.profile == profile.id
                        && s.program == recorded(profile)
                        && s.version == version.to_string()
                });
            AcpProfile {
                profile_id: profile.id.clone(),
                runtime_id: profile.runtime_id.clone(),
                version,
                program: shell_words::join(program(profile)),
                last_session_at: seen.as_ref().map(|s| s.last_session_at),
                first_answer_at: seen.and_then(|s| s.first_answer_at),
            }
        })
        .collect()
}

/// Ask a profile's agent for `version` from its next session on. `shown` is the profile the sheet
/// was drawn from: what was not read is not confirmed.
pub fn choose(
    state: &Arc<AppState>,
    id: &str,
    version: u32,
    shown: &AgentProfile,
) -> Result<Vec<AcpProfile>> {
    if !matches!(version, PROTOCOL_VERSION | v2::VERSION) {
        return Err(CommandError::new(
            "acp_version",
            format!("Tervin speaks ACP 1 and 2, not {version}. Nothing was changed."),
        ));
    }
    // Held to the end of the save, so no edit lands between the comparison and the write.
    let _changing = state.secret_address.changing();
    let mut next = state.profiles.read().clone();
    let profile = (next.profiles.iter_mut())
        .find(|profile| profile.id == id && *profile == shown)
        .ok_or_else(crate::secret_address::profiles_changed)?;
    if !speaks_acp(state, &profile.runtime_id) {
        return Err(CommandError::new(
            "acp_version",
            format!(
                "{} does not speak the Agent Client Protocol under Tervin. Nothing was changed.",
                profile.name
            ),
        ));
    }
    let action = format!(
        "{} (`{id}`) asks for ACP {version}: {}",
        profile.name,
        shell_words::join(program(profile))
    );
    profile.acp_protocol = (version != PROTOCOL_VERSION).then_some(version);
    crate::secret_address::put_in_force(state, next)?;
    let row = crate::recorder::audit_row(None, "user", &action, "acp_version_chosen", None);
    state.recorder.queue(move |rows| rows.audit(row));
    Ok(rows(state, &state.profiles.read().profiles))
}

/// The profiles a window sent, each asking for what the host already had it ask for. The window
/// cannot set a version, and one that was confirmed for another program is not carried to this one.
pub fn keep_confirmed(live: &[AgentProfile], mut sent: Vec<AgentProfile>) -> Vec<AgentProfile> {
    for profile in &mut sent {
        let same = |old: &&AgentProfile| {
            old.id == profile.id
                && old.runtime_id == profile.runtime_id
                && program(old) == program(profile)
                && old.env == profile.env
                && old.secrets_from_env == profile.secrets_from_env
        };
        profile.acp_protocol = live.iter().find(same).and_then(|old| old.acp_protocol);
    }
    sent
}

/// The version a launch prepared from `prepared` may ask for: the one it was prepared with, while
/// the profile in force still has it confirmed for the same program.
pub fn still_confirmed(live: &[AgentProfile], prepared: &AgentProfile) -> Option<u32> {
    let now = keep_confirmed(live, vec![prepared.clone()]).pop()?;
    prepared.acp_protocol.and(now.acp_protocol)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile(id: &str, args: &[&str], version: Option<u32>) -> AgentProfile {
        AgentProfile {
            id: id.into(),
            name: id.into(),
            runtime_id: "gemini-acp".into(),
            binary: "gemini".into(),
            args: args.iter().map(|a| a.to_string()).collect(),
            acp_protocol: version,
            ..AgentProfile::default_claude()
        }
    }

    fn session(version: &str, answered: bool) -> ProtocolSeen {
        let now = tervin_core::now();
        ProtocolSeen {
            family: ProtocolFamily::Acp,
            requested: Some(version.into()),
            negotiated: Some(version.into()),
            first_answer_at: answered.then_some(now),
            last_session_at: now,
        }
    }

    #[test]
    fn a_window_cannot_set_the_version_and_an_edited_program_loses_it() {
        let live = [profile("a", &["--acp"], Some(2)), profile("b", &[], None)];
        let sent = vec![
            AgentProfile {
                name: "renamed".into(),
                ..profile("a", &["--acp"], None)
            },
            profile("b", &[], Some(2)),
            profile("new", &[], Some(2)),
        ];
        let kept: Vec<_> = (keep_confirmed(&live, sent).iter())
            .map(|p| p.acp_protocol)
            .collect();
        assert_eq!(kept, [Some(2), None, None]);
        let edited = keep_confirmed(&live, vec![profile("a", &["--other"], Some(2))]);
        assert_eq!(edited[0].acp_protocol, None);
    }

    #[test]
    fn a_launch_prepared_before_version_2_was_taken_back_asks_for_1() {
        let (one, two) = (profile("a", &[], None), profile("a", &[], Some(2)));
        let ask =
            |live: &AgentProfile, prepared| still_confirmed(std::slice::from_ref(live), prepared);
        assert_eq!(ask(&two, &two), Some(2));
        assert_eq!(ask(&one, &two), None);
        assert_eq!(ask(&two, &one), None, "it was shown as version 1");
        assert_eq!(ask(&profile("a", &["--other"], Some(2)), &two), None);
    }

    #[test]
    fn what_one_program_answered_is_never_anothers() {
        let store = block_engine::Store::open_in_memory().unwrap();
        let one = profile("a", &["--acp"], None);
        record(&store, &one, &session("1", false));
        record(&store, &one, &session("1", true));
        record(&store, &one, &session("1", false));
        record(&store, &one, &session("2", false));
        record(
            &store,
            &profile("a", &["--other"], None),
            &session("1", false),
        );

        let seen = read(&store, "gemini-acp");
        assert_eq!(seen.len(), 3, "{seen:?}");
        let answered = seen.iter().filter(|s| s.first_answer_at.is_some());
        let answered: Vec<_> = answered.collect();
        assert_eq!(
            answered.len(),
            1,
            "a later session took the answer away, or lent it"
        );
        assert_eq!(
            (answered[0].version.as_str(), &answered[0].program[1]),
            ("1", &"--acp".into())
        );
    }
}
