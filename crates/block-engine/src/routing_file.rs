//! `.tervin/routing.toml`: rules a repository proposes for which agent a Task goes to (spec 002).
//!
//! ```toml
//! [[rule]]
//! id = "docs"
//! keywords = ["docs", "readme"]
//! categories = ["docs"]
//! agent = "codex"     # a runtime id, never a profile id
//! enabled = true      # the default
//! ```
//!
//! This module reads the file's text and returns values. It picks nothing: the rules decide
//! only once the person has consented to these bytes, ahead of their own, and only among the
//! person's own profiles (`agent_runtime::routing`). A rule may name a runtime and nothing a
//! profile carries (a binary, an environment, a permission mode), so the five keys are all it
//! may hold, and a file whose rules cannot all be used is unusable whole.

use serde::{Deserialize, Serialize};

/// One `[[rule]]`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rule {
    pub id: String,
    #[serde(default)]
    pub categories: Vec<String>,
    #[serde(default)]
    pub keywords: Vec<String>,
    /// A runtime id.
    pub agent: String,
    #[serde(default = "enabled_by_default")]
    pub enabled: bool,
}

fn enabled_by_default() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    #[serde(default)]
    rule: Vec<Rule>,
}

/// Whether a rule's id, category or agent is a plain word: ASCII letters, digits, `-`, `_` and
/// `.`. Each is written into a sentence the host speaks in its own voice, so a rule may not
/// spell punctuation that ends the quotation it sits in. No length bound: Settings derives a
/// runtime id from a display name of any length. The one word test, for `agents.toml`'s rules
/// and a repository's alike.
pub fn plain(word: &str) -> bool {
    !word.is_empty()
        && word
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// The rules in file order, or why the file is unusable.
pub fn parse(text: &str) -> Result<Vec<Rule>, String> {
    let file: File = toml::from_str(text).map_err(|e| e.to_string())?;
    let mut seen = std::collections::HashSet::new();
    for rule in &file.rule {
        let words = std::iter::once(&rule.id)
            .chain(&rule.categories)
            .chain(std::iter::once(&rule.agent));
        if let Some(word) = words.into_iter().find(|w| !plain(w)) {
            return Err(format!(
                "rule {:?}: {word:?} is not a plain word (letters, digits, -, _ and .)",
                rule.id
            ));
        }
        if !seen.insert(rule.id.as_str()) {
            return Err(format!("two rules have the id {:?}", rule.id));
        }
    }
    Ok(file.rule)
}
