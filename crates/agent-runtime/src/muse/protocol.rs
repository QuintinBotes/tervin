//! The MSP v1 answers this adapter reads, parsed in the shapes Muse Code 1.4.20 sent.
//!
//! Each type below was checked against bytes the installed host wrote to a real pipe
//! (`specs/003-muse-runtime/research.md` R6), and those bytes are the fixture the tests
//! read. Read loosely where the schema calls a member optional or open: an absent field
//! stays absent rather than becoming a default the host never sent.

use crate::runtime::LaunchChoice;
use serde::Deserialize;
use serde_json::Value;

/// The stable-surface fingerprint the parsers here were recorded against.
///
/// Read from `initialize` on Muse Code 1.4.20 (1.4.20-R8619.1) on 2026-11-16. The schema
/// calls a different one "a warning condition, not an error", so a host that reports
/// another continues and says so ([`InitializeResult::schema_drift`]).
pub const TESTED_FINGERPRINT: &str =
    "sha256:283b1b125dcc9172928fb5d6711a92a353796d030a7c186988ed527a13cf07f0";

/// `initialize`'s result, the members this adapter uses.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitializeResult {
    pub server_info: ServerInfo,
    pub schema: SchemaInfo,
    /// `durable` or `ephemeral`; open, so kept as sent.
    #[serde(default)]
    pub session_durability: Option<String>,
    /// For spec 008's Isolation row, verbatim. Absent means the host predates it.
    #[serde(default)]
    pub sandbox_availability: Option<String>,
    /// Sent only with `unavailable`, and never inferred when it is not sent.
    #[serde(default)]
    pub sandbox_unavailable_reason: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct ServerInfo {
    pub name: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct SchemaInfo {
    pub version: u32,
    pub fingerprint: String,
}

impl InitializeResult {
    /// The Thread panel's drift line (spec US1.5), or `None` on the tested schema.
    pub fn schema_drift(&self) -> Option<String> {
        let installed = &self.schema.fingerprint;
        (installed != TESTED_FINGERPRINT)
            .then(|| format!("schema {installed} differs from {TESTED_FINGERPRINT}"))
    }
}

/// `model/list`'s result.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelList {
    /// `providerCatalog`, `fakeCatalog`, `bundledCatalog` and others; open.
    pub source: String,
    pub models: Vec<ModelRow>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelRow {
    pub model_id: String,
    pub display_label: String,
    #[serde(default)]
    pub cost: Option<ModelCost>,
    #[serde(default)]
    pub is_default: bool,
    /// An ordered list of efforts, or the string `"unknown"`.
    #[serde(default)]
    pub variants: Value,
}

/// Per-1M-token prices as decimal strings, which the host says are never reformatted.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct ModelCost {
    pub input: String,
    pub cached: String,
    pub output: String,
    #[serde(default)]
    pub currency: Option<String>,
}

impl ModelList {
    /// One launch choice per row, in the host's order.
    pub fn launch_choices(&self) -> Vec<LaunchChoice> {
        self.models
            .iter()
            .map(|row| {
                // `"unknown"` is the host saying it cannot name them, so the control is
                // hidden rather than filled with the eight tiers of the vocabulary.
                let efforts = row
                    .variants
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(|tier| LaunchChoice::new(tier, tier))
                    .collect();
                let choice =
                    LaunchChoice::new(&row.model_id, &row.display_label).with_efforts(efforts);
                match &row.cost {
                    Some(c) => choice.with_note(format!(
                        "Per 1M tokens: {} input, {} cached input, {} output{}.",
                        c.input,
                        c.cached,
                        c.output,
                        c.currency
                            .as_deref()
                            .map(|cur| format!(" ({cur})"))
                            .unwrap_or_default()
                    )),
                    None => choice,
                }
            })
            .collect()
    }

    /// The row the catalogue marks as its default. The schema allows none.
    pub fn default_model(&self) -> Option<&str> {
        self.models
            .iter()
            .find(|row| row.is_default)
            .map(|row| row.model_id.as_str())
    }

    /// What the picker says about where the list came from, when that is worth saying.
    pub fn source_note(&self) -> Option<String> {
        if self.models.is_empty() {
            return Some(format!(
                "Muse reported no models (catalogue: {}).",
                self.source
            ));
        }
        (self.source != "providerCatalog")
            .then(|| format!("Catalogue: {}, not the provider's own.", self.source))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Two lines `muse serve --provider echo` wrote on 2026-11-16, in answer to
    /// `initialize` and then `model/list` (research R6).
    const RECORDED: &str = include_str!("../../tests/fixtures/muse_1.4.20/serve_echo.recv.jsonl");

    fn result(line: usize) -> Value {
        let message: Value = serde_json::from_str(RECORDED.lines().nth(line).unwrap()).unwrap();
        assert_eq!(message["id"], json!(line + 1), "answers arrive in order");
        message["result"].clone()
    }

    #[test]
    fn the_recorded_initialize_answer_parses_and_is_the_tested_schema() {
        let init: InitializeResult = serde_json::from_value(result(0)).unwrap();
        assert_eq!(init.server_info.name, "muse");
        assert_eq!(init.server_info.version, "1.4.20");
        assert_eq!(init.schema.version, 1);
        assert_eq!(init.schema.fingerprint, TESTED_FINGERPRINT);
        assert_eq!(init.schema_drift(), None);
        assert_eq!(init.session_durability.as_deref(), Some("durable"));
        assert_eq!(init.sandbox_availability.as_deref(), Some("unavailable"));
        // The host sent no reason, and none is made up for it.
        assert_eq!(init.sandbox_unavailable_reason, None);
    }

    #[test]
    fn a_different_fingerprint_continues_and_says_installed_differs_from_tested() {
        let mut answer = result(0);
        let other = format!("sha256:{}", "a".repeat(64));
        answer["schema"]["fingerprint"] = json!(other);
        let init: InitializeResult = serde_json::from_value(answer).unwrap();
        assert_eq!(
            init.schema_drift(),
            Some(format!("schema {other} differs from {TESTED_FINGERPRINT}"))
        );
    }

    #[test]
    fn the_recorded_catalogue_is_one_choice_per_row_with_no_efforts_where_variants_are_unknown() {
        let list: ModelList = serde_json::from_value(result(1)).unwrap();
        let choices = list.launch_choices();
        let values: Vec<&str> = choices.iter().map(|c| c.value.as_str()).collect();
        assert_eq!(
            values,
            [
                "muse-wonder-1.0",
                "muse-wonder-full-1.0",
                "muse-ember-1.0",
                "muse-spark-1.3",
                "muse-spark-1.2"
            ]
        );
        for choice in &choices {
            assert_eq!(
                choice.label, choice.value,
                "displayLabel equals modelId here"
            );
            // Every row said `"variants": "unknown"`, so no effort control is offered.
            assert!(choice.efforts.is_empty(), "{choice:?}");
            // Every row said `"cost": null`, so no price is shown.
            assert_eq!(choice.note, None, "{choice:?}");
        }
        assert_eq!(list.default_model(), Some("muse-wonder-1.0"));
        assert_eq!(
            list.source_note(),
            None,
            "a provider catalogue needs no label"
        );
    }

    #[test]
    fn named_efforts_are_offered_and_a_cost_is_carried_verbatim() {
        // Not observed on 1.4.20, where every row was `unknown` and `null`: the shapes
        // are the schema's `ModelReasoningEffortVariants` and `ModelCost`.
        let list: ModelList = serde_json::from_value(json!({
            "providerId": "meta", "profileId": null, "source": "providerCatalog",
            "models": [{
                "modelId": "m", "displayLabel": "M", "providerId": "meta",
                "variants": ["low", "high"], "isDefault": false,
                "cost": {"input": "1.50", "cached": "0.150", "output": "6", "currency": "USD"}
            }]
        }))
        .unwrap();
        let choice = &list.launch_choices()[0];
        let efforts: Vec<&str> = choice.efforts.iter().map(|e| e.value.as_str()).collect();
        assert_eq!(efforts, ["low", "high"]);
        assert_eq!(
            choice.note.as_deref(),
            Some("Per 1M tokens: 1.50 input, 0.150 cached input, 6 output (USD).")
        );
        assert_eq!(
            list.default_model(),
            None,
            "the schema allows no default row"
        );
    }

    #[test]
    fn an_empty_or_unusual_catalogue_says_where_it_came_from() {
        let empty: ModelList = serde_json::from_value(
            json!({"providerId": "meta", "profileId": null, "source": "bundledCatalog", "models": []}),
        )
        .unwrap();
        assert_eq!(
            empty.source_note().as_deref(),
            Some("Muse reported no models (catalogue: bundledCatalog).")
        );
        let mut fake = result(1);
        fake["source"] = json!("fakeCatalog");
        let fake: ModelList = serde_json::from_value(fake).unwrap();
        assert_eq!(
            fake.source_note().as_deref(),
            Some("Catalogue: fakeCatalog, not the provider's own.")
        );
    }
}
