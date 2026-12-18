//! The ACP registry's index, read as data and never as an installed agent.
//!
//! The ACP project publishes a curated list of agents at
//! `cdn.agentclientprotocol.com/registry/v1/latest/registry.json`: `{version, agents,
//! extensions}`, each agent naming how it is distributed (`npx`, `uvx`, or a `binary`
//! archive per platform). Spec 033 US5 fills "Add an ACP agent" from it. This module is
//! the parse alone. Fetching the index is an outbound site and waits for its review
//! (`specs/033-protocol-currency/reviews/us5-registry.md`), so nothing here reaches the
//! network, and nothing here adds, downloads or runs anything.
//!
//! Read loosely on purpose. The index is somebody else's file that changes daily: a
//! missing field is `""` rather than a failed parse of every other entry, and a
//! distribution kind this build does not know is kept whole as [`Distribution::Other`]
//! rather than dropped, so a picker can say "Tervin does not know this kind" instead of
//! showing a shorter list as though it were the whole one.

use serde_json::Value;
use std::collections::BTreeMap;

/// The index as read.
#[derive(Debug, Clone, PartialEq)]
pub struct RegistryIndex {
    /// The index format's own version, `"1.0.0"` when this was written.
    pub version: String,
    pub entries: Vec<RegistryEntry>,
    /// Members of `agents` that were not objects, kept as they came.
    pub unreadable: Vec<Value>,
}

/// One agent the registry lists. Nothing about it was observed by Tervin.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct RegistryEntry {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub repository: String,
    pub license: String,
    pub license_url: String,
    pub icon: String,
    pub website: Option<String>,
    pub authors: Vec<String>,
    /// Every kind the entry offers; one agent may be both an `npx` package and a binary.
    pub distributions: Vec<Distribution>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Distribution {
    Npx(Package),
    Uvx(Package),
    /// Keyed by the registry's platform name, such as `darwin-aarch64`.
    Binary(BTreeMap<String, BinaryTarget>),
    Other {
        kind: String,
        raw: Value,
    },
}

/// A package a runner fetches when it first runs.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Package {
    pub package: String,
    pub args: Vec<String>,
    /// Shown to the person picking; never copied into a profile on its own.
    pub env: BTreeMap<String, String>,
}

/// One platform's archive.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct BinaryTarget {
    pub archive: String,
    pub cmd: String,
    pub args: Vec<String>,
    pub env: BTreeMap<String, String>,
    /// Optional in the index: some entries publish none, and the picker says so.
    pub sha256: Option<String>,
}

/// Read an index. Fails only when the text is not JSON or has no `agents` list.
pub fn parse_index(text: &str) -> Result<RegistryIndex, String> {
    let root: Value =
        serde_json::from_str(text).map_err(|e| format!("the registry index is not JSON: {e}"))?;
    let agents = root
        .get("agents")
        .and_then(Value::as_array)
        .ok_or("the registry index has no `agents` list")?;
    let mut entries = Vec::new();
    let mut unreadable = Vec::new();
    for agent in agents {
        if agent.is_object() {
            entries.push(entry(agent));
        } else {
            unreadable.push(agent.clone());
        }
    }
    Ok(RegistryIndex {
        version: string(&root, "version"),
        entries,
        unreadable,
    })
}

fn string(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or("").to_string()
}

fn strings(v: &Value, key: &str) -> Vec<String> {
    v.get(key)
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(String::from)
                .collect()
        })
        .unwrap_or_default()
}

fn env(v: &Value) -> BTreeMap<String, String> {
    v.get("env")
        .and_then(Value::as_object)
        .map(|m| {
            m.iter()
                .filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string())))
                .collect()
        })
        .unwrap_or_default()
}

fn package(v: &Value) -> Package {
    Package {
        package: string(v, "package"),
        args: strings(v, "args"),
        env: env(v),
    }
}

fn entry(agent: &Value) -> RegistryEntry {
    let distributions = agent
        .get("distribution")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .map(|(kind, raw)| match (kind.as_str(), raw.as_object()) {
            ("npx", Some(_)) => Distribution::Npx(package(raw)),
            ("uvx", Some(_)) => Distribution::Uvx(package(raw)),
            ("binary", Some(platforms)) => Distribution::Binary(
                platforms
                    .iter()
                    .map(|(platform, t)| {
                        let target = BinaryTarget {
                            archive: string(t, "archive"),
                            cmd: string(t, "cmd"),
                            args: strings(t, "args"),
                            env: env(t),
                            sha256: t.get("sha256").and_then(Value::as_str).map(String::from),
                        };
                        (platform.clone(), target)
                    })
                    .collect(),
            ),
            // A known name in a shape this build cannot read is as unknown as a new name.
            _ => Distribution::Other {
                kind: kind.clone(),
                raw: raw.clone(),
            },
        })
        .collect();
    RegistryEntry {
        id: string(agent, "id"),
        name: string(agent, "name"),
        version: string(agent, "version"),
        description: string(agent, "description"),
        repository: string(agent, "repository"),
        license: string(agent, "license"),
        license_url: string(agent, "license_url"),
        icon: string(agent, "icon"),
        website: agent
            .get("website")
            .and_then(Value::as_str)
            .map(String::from),
        authors: strings(agent, "authors"),
        distributions,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Copied verbatim from the live index on 2026-11-15 (`specs/033-protocol-currency/
    /// research.md` R14). The registry changes daily; this is one day's reading of it.
    const FIXTURE: &str = include_str!("../../tests/fixtures/acp_registry_2026-11-15.json");

    fn fixture() -> (RegistryIndex, Value) {
        let raw: Value = serde_json::from_str(FIXTURE).unwrap();
        (parse_index(FIXTURE).expect("the fixture parses"), raw)
    }

    fn entry<'a>(index: &'a RegistryIndex, id: &str) -> &'a RegistryEntry {
        index.entries.iter().find(|e| e.id == id).unwrap()
    }

    #[test]
    fn parses_every_entry_of_the_fixture() {
        let (index, raw) = fixture();
        assert_eq!(index.version, "1.0.0");
        assert_eq!(index.entries.len(), raw["agents"].as_array().unwrap().len());
        assert!(index.unreadable.is_empty());
        for (entry, raw) in index.entries.iter().zip(raw["agents"].as_array().unwrap()) {
            assert_eq!(entry.id, raw["id"].as_str().unwrap());
            assert!(!entry.name.is_empty(), "{} has no name", entry.id);
            // Every kind the fixture uses is one this build knows, and none is lost.
            assert_eq!(
                entry.distributions.len(),
                raw["distribution"].as_object().unwrap().len(),
                "{}",
                entry.id
            );
            assert!(
                !entry
                    .distributions
                    .iter()
                    .any(|d| matches!(d, Distribution::Other { .. })),
                "{} carries a kind this build reads as unknown",
                entry.id
            );
        }
        let gemini = entry(&index, "gemini");
        assert!(matches!(
            &gemini.distributions[..],
            [Distribution::Npx(p)] if p.package.starts_with("@google/gemini-cli@") && p.args == ["--acp"]
        ));
    }

    #[test]
    fn an_unknown_distribution_kind_is_kept_not_dropped() {
        let index = parse_index(
            &json!({"version":"1.0.0","agents":[{"id":"x","name":"X","distribution":{
                "docker": {"image": "example/x:1"},
                "npx": {"package": "x@1"}
            }}]})
            .to_string(),
        )
        .unwrap();
        let kinds = &index.entries[0].distributions;
        assert_eq!(kinds.len(), 2, "{kinds:?}");
        assert!(kinds.contains(&Distribution::Other {
            kind: "docker".into(),
            raw: json!({"image": "example/x:1"}),
        }));
    }

    #[test]
    fn a_missing_field_does_not_fail_the_whole_index() {
        let index = parse_index(
            &json!({"version":"1.0.0","agents":[
                {"id":"bare"},
                "not an agent",
                {"id":"whole","name":"Whole","version":"1","distribution":{"uvx":{"package":"w==1"}}}
            ]})
            .to_string(),
        )
        .unwrap();
        assert_eq!(index.entries.len(), 2);
        let bare = entry(&index, "bare");
        assert_eq!(bare.name, "");
        assert_eq!(bare.repository, "");
        assert!(bare.distributions.is_empty());
        assert_eq!(index.unreadable, vec![json!("not an agent")]);
        assert!(matches!(
            &entry(&index, "whole").distributions[..],
            [Distribution::Uvx(p)] if p.package == "w==1"
        ));

        // The live index has entries with no `repository`; each still parses.
        let (index, raw) = fixture();
        let without: Vec<&str> = raw["agents"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|a| a.get("repository").is_none())
            .map(|a| a["id"].as_str().unwrap())
            .collect();
        assert!(
            !without.is_empty(),
            "the fixture no longer has such an entry"
        );
        for id in without {
            assert_eq!(entry(&index, id).repository, "");
        }

        assert!(parse_index("not json").is_err());
        assert!(parse_index("{\"version\":\"1.0.0\"}").is_err());
    }

    #[test]
    fn a_binary_entry_carries_its_archive_and_sha256_per_platform() {
        let (index, raw) = fixture();
        let claude = entry(&index, "claude-acp");
        let targets = claude
            .distributions
            .iter()
            .find_map(|d| match d {
                Distribution::Binary(t) => Some(t),
                _ => None,
            })
            .expect("claude-acp ships a binary");
        let theirs = &raw["agents"]
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["id"] == "claude-acp")
            .unwrap()["distribution"]["binary"];
        assert_eq!(targets.len(), theirs.as_object().unwrap().len());
        for (platform, target) in targets {
            assert_eq!(
                target.archive,
                theirs[platform]["archive"].as_str().unwrap()
            );
            assert_eq!(target.cmd, theirs[platform]["cmd"].as_str().unwrap());
            assert_eq!(
                target.sha256.as_deref(),
                theirs[platform]["sha256"].as_str()
            );
        }
        // An archive with no digest is read as having none, not as an empty one.
        let cursor = entry(&index, "cursor");
        let Some(Distribution::Binary(targets)) = cursor.distributions.first() else {
            panic!("cursor ships a binary");
        };
        assert!(targets.values().all(|t| t.sha256.is_none()));
    }
}
