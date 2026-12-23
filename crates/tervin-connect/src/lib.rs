//! Every outside service Tervin may reach on a person's behalf, and what it observed of each.
//!
//! A connector is a row of data, not an object with a lifecycle: the hosts it reaches, the
//! fields it sends, the variable its secret is read from, and a note saying what is unproven
//! until a test has answered. [`registry`] is the one list of them; the capability walk in
//! `tervin-app/tests/capability_surface.rs` and the Integrations rows both read it, so a
//! connector cannot be drawn without being walked.
//!
//! Nothing here runs on its own. A request is sent only from a person's press (a test) or a
//! switched-on notification cell, and every module that reaches the network is a row in
//! `nothing_leaves_this_machine.rs`'s `OUTBOUND` and in `SECURITY.md`'s table.
//!
//! **Secrets are variable names.** A token's value is read through the login shell at the
//! moment of one request ([`read_variable`]), handed to that request, and dropped. No type
//! here that holds one derives `Debug`, `Clone` or `Serialize`.

// Outside tests, a panic here would take the whole window down; see tervin-app's
// `tests/production_panics.rs`.
#![cfg_attr(
    not(test),
    deny(
        clippy::unwrap_used,
        clippy::expect_used,
        clippy::panic,
        clippy::todo,
        clippy::unimplemented,
        clippy::allow_attributes_without_reason
    )
)]

use std::time::Duration;
use tervin_core::binaries::LoginVar;
use tervin_core::{CapabilityLevel, Timestamp};

pub mod github;
mod http;
pub mod slack;
pub mod trackers;

/// How long a test waits for an answer.
///
/// A person is waiting with a button pressed, and ten seconds is the bound the login-shell
/// read already holds them to (`binaries::LOGIN_PATH_TIMEOUT`). Past it the row says "no
/// answer in 10 s", which is not a failure: nothing was refused, nothing was learned.
pub const TEST_TIMEOUT: Duration = Duration::from_secs(10);

/// One outside service.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Connector {
    /// The `kind` an `integrations` row and an IPC call name it by.
    pub id: &'static str,
    pub display: &'static str,
    /// Every host a request from it goes to. Empty when the person names the host.
    pub hosts: &'static [&'static str],
    /// An example of the host the person names, for a service each account reaches at its own.
    pub host_example: Option<&'static str>,
    /// What a request carries, field by field, as the row lists it before a press.
    pub sends: &'static [&'static str],
    /// The variable its secret is read from when the person has named none.
    pub variable: &'static str,
    /// What stays unproven until a test answered.
    pub note: &'static str,
}

/// The one list of connectors this build can test.
pub fn registry() -> &'static [Connector] {
    const ALL: &[Connector] = &[
        github::CONNECTOR,
        slack::CONNECTOR,
        trackers::TABLE[0].connector,
        trackers::TABLE[1].connector,
        trackers::TABLE[2].connector,
        trackers::TABLE[3].connector,
        trackers::TABLE[4].connector,
        trackers::TABLE[5].connector,
        trackers::TABLE[6].connector,
    ];
    ALL
}

/// What a test observed, in the words the row draws, and when.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Observation {
    pub words: String,
    pub at: Timestamp,
    /// Whether the far end answered as the connector expects. A refusal is an observation
    /// too, and never `Connected`.
    pub ok: bool,
}

/// What a connector can claim: `Partial` with its note until a test answered, and
/// `Supported` only while an answer that succeeded is held.
pub fn declared(connector: &Connector, observed: Option<&Observation>) -> CapabilityLevel {
    match observed {
        Some(observation) if observation.ok => CapabilityLevel::Supported,
        _ => CapabilityLevel::partial(connector.note),
    }
}

/// A variable as the login shell answered for it. `Set` holds a secret, so this derives
/// nothing that would print it.
pub enum Variable {
    NotSet,
    Empty,
    Set(String),
    /// Set, to something that cannot be sent: why, never the value.
    Unusable(String),
    /// The shell did not answer, so nothing was established.
    CouldNotCheck(String),
}

/// Read `name` for one request: Tervin's own environment first, then the login shell.
///
/// An empty value in Tervin's environment is a removal, as the provider test treats one, so
/// the login shell is asked.
pub fn read_variable(
    name: &str,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> Result<LoginVar, String>,
) -> Variable {
    // A stored row is checked again: the store refuses such a name, and this is the read.
    if !is_variable_name(name) {
        return Variable::CouldNotCheck(format!("{name:?} is not a variable's name"));
    }
    if let Some(value) = env(name).filter(|value| !value.is_empty()) {
        return match tervin_core::binaries::usable_key(value.as_bytes()) {
            Ok(value) => Variable::Set(value),
            Err(why) => Variable::Unusable(why.to_string()),
        };
    }
    match login(name) {
        Ok(LoginVar::Unset) => Variable::NotSet,
        Ok(LoginVar::Set(value)) => Variable::Set(value),
        Ok(LoginVar::Unusable(why)) if why == EMPTY => Variable::Empty,
        Ok(LoginVar::Unusable(why)) => Variable::Unusable(why),
        Err(reason) => Variable::CouldNotCheck(reason),
    }
}

/// `usable_key`'s reason for an empty value, which the row words on its own.
const EMPTY: &str = "is set to an empty value";

/// The row's sentence about a variable, which never holds its value.
pub fn variable_words(name: &str, variable: &Variable) -> String {
    match variable {
        Variable::NotSet => format!("{name} is not set in your environment"),
        Variable::Empty => format!("{name} is set to an empty value"),
        Variable::Set(_) => format!("{name} is set"),
        Variable::Unusable(why) => format!("{name} {why}"),
        Variable::CouldNotCheck(reason) => {
            format!("{name} could not be checked: your login shell {reason}")
        }
    }
}

/// Whether `name` can be a variable's name, checked before it is saved or read.
pub fn is_variable_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// The proxy a request does *not* go through, named so the row can say so.
///
/// Every connector's client is built with no proxy, as the provider test's is: the button
/// names one destination, and the request goes there. A person whose environment sets one
/// is told the test went round it rather than left to assume it went through.
pub fn proxy_note(env: impl Fn(&str) -> Option<String>) -> Option<String> {
    ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"]
        .into_iter()
        .find(|name| env(name).is_some_and(|value| !value.is_empty()))
        .map(|name| format!("{name} is set; this request goes direct and not through it"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn observed(ok: bool) -> Observation {
        Observation {
            words: "answered".into(),
            at: tervin_core::now(),
            ok,
        }
    }

    #[test]
    fn a_connector_is_partial_with_a_note_until_an_observation_is_held() {
        for connector in registry() {
            match declared(connector, None) {
                CapabilityLevel::Partial { note } => assert!(!note.trim().is_empty()),
                other => panic!("{} declared {other:?} before any test", connector.id),
            }
            assert!(
                matches!(
                    declared(connector, Some(&observed(false))),
                    CapabilityLevel::Partial { .. }
                ),
                "{} claimed support from a refusal",
                connector.id
            );
        }
    }

    #[test]
    fn supported_only_while_an_observation_is_held() {
        let github = &registry()[0];
        assert_eq!(
            declared(github, Some(&observed(true))),
            CapabilityLevel::Supported
        );
        assert_ne!(declared(github, None), CapabilityLevel::Supported);
    }

    #[test]
    fn the_registry_is_the_one_list_of_connectors() {
        let ids: Vec<&str> = registry().iter().map(|c| c.id).collect();
        assert_eq!(
            ids,
            [
                "github", "slack", "jira", "linear", "asana", "monday", "clickup", "trello",
                "gitlab"
            ]
        );
        for connector in registry() {
            assert!(
                !connector.hosts.is_empty() || connector.host_example.is_some(),
                "{} reaches no host",
                connector.id
            );
            assert!(
                !connector.sends.is_empty(),
                "{} lists no field",
                connector.id
            );
            assert!(is_variable_name(connector.variable));
        }
    }

    fn never(_: &str) -> Option<String> {
        None
    }

    #[test]
    fn an_unset_variable_reads_not_set_in_your_environment() {
        let read = read_variable("GITHUB_TOKEN", never, |_| Ok(LoginVar::Unset));
        assert_eq!(
            variable_words("GITHUB_TOKEN", &read),
            "GITHUB_TOKEN is not set in your environment"
        );
    }

    #[test]
    fn an_empty_value_reads_set_to_an_empty_value() {
        let read = read_variable("GITHUB_TOKEN", never, |_| {
            Ok(LoginVar::Unusable(EMPTY.to_string()))
        });
        assert!(matches!(read, Variable::Empty));
        assert_eq!(
            variable_words("GITHUB_TOKEN", &read),
            "GITHUB_TOKEN is set to an empty value"
        );
    }

    #[test]
    fn a_login_shell_that_does_not_answer_is_could_not_be_checked_and_not_unset() {
        let read = read_variable("GITHUB_TOKEN", never, |_| {
            Err("did not answer within 10s".to_string())
        });
        assert!(matches!(read, Variable::CouldNotCheck(_)));
        let words = variable_words("GITHUB_TOKEN", &read);
        assert!(words.contains("could not be checked"), "{words}");
        assert!(!words.contains("not set"), "{words}");
    }

    #[test]
    fn the_value_is_never_in_the_words() {
        let read = read_variable(
            "GITHUB_TOKEN",
            |_| Some("ghp_secret".into()),
            |_| panic!("the login shell was asked for a variable Tervin already had"),
        );
        assert!(matches!(&read, Variable::Set(v) if v == "ghp_secret"));
        assert!(!variable_words("GITHUB_TOKEN", &read).contains("ghp_secret"));
    }

    #[test]
    fn a_stored_name_that_is_not_a_variable_is_never_looked_up() {
        // Review finding 15: the store checks a name on save, and a row written some other
        // way is checked again here, before either environment is asked.
        let read = read_variable(
            "BAD-NAME",
            |_| panic!("Tervin's environment was asked"),
            |_| panic!("the login shell was asked"),
        );
        assert!(matches!(read, Variable::CouldNotCheck(_)));
    }

    #[test]
    fn a_proxy_is_named_and_never_used() {
        assert_eq!(proxy_note(never), None);
        let note = proxy_note(|name| (name == "HTTPS_PROXY").then(|| "http://p:3128".into()))
            .expect("named");
        assert!(note.starts_with("HTTPS_PROXY is set"), "{note}");
        assert!(
            !note.contains("p:3128"),
            "a proxy URL can hold a password: {note}"
        );
    }
}
