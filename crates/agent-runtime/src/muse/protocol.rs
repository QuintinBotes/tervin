//! The MSP v1 answers this adapter reads, parsed in the shapes Muse Code 1.5.5 sent.
//!
//! Each type below was checked against bytes the installed host wrote to a real pipe
//! (`specs/003-muse-runtime/research.md` R6 and R11), and those bytes are the fixture the tests
//! read. Read loosely where the schema calls a member optional or open: an absent field
//! stays absent rather than becoming a default the host never sent.

use crate::runtime::LaunchChoice;
use serde::Deserialize;
use serde_json::Value;

/// The stable-surface fingerprint the parsers here were recorded against.
///
/// Read from `initialize` on Muse Code 1.5.5 (1.5.5-R11585.1) on 2026-12-26. The schema
/// calls a different one "a warning condition, not an error", so a host that reports
/// another continues and says so ([`InitializeResult::drift`]).
pub const TESTED_FINGERPRINT: &str =
    "sha256:3021e84b1e324a9e5b68e24ad3434460aaee7c2c767f0bfe8fc862901f4b54d1";

/// The release the gate was seen to hold on, once (research R12). Another may keep the schema
/// and change what its profile asks about.
pub const TESTED_VERSION: &str = "1.5.5";
const TESTED_SCHEMA_VERSION: &str = "1";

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
    /// How this host differs from the one Tervin was tested on (spec US1.5), or `None`.
    pub fn drift(&self) -> Option<String> {
        let differs = |what: &str, installed: &str, tested: &str| {
            (installed != tested)
                .then(|| format!("{what} {installed} differs from the tested {tested}"))
        };
        let version = differs("version", &self.server_info.version, TESTED_VERSION);
        let schema = differs("schema", &self.schema.fingerprint, TESTED_FINGERPRINT);
        let numbered = self.schema.version.to_string();
        let numbered = differs("schema version", &numbered, TESTED_SCHEMA_VERSION);
        let said: Vec<String> = version.into_iter().chain(numbered).chain(schema).collect();
        (!said.is_empty()).then(|| said.join(" and "))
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

/// The one approval mode a Muse session is started in.
///
/// `promptUnmatched` asks the client about every stage no saved rule allows, which is
/// what puts a stage in front of Tervin Rules. The other three are refused, each with a
/// sentence true of what it does (spec US2.5).
pub const APPROVAL_MODE: &str = "promptUnmatched";

/// The mode a launch asks for, from `LaunchConfig.permission_mode`, or why it is refused.
pub fn approval_mode(requested: Option<&str>) -> Result<&'static str, String> {
    let refused = match requested.map(str::trim).filter(|m| !m.is_empty()) {
        None | Some(APPROVAL_MODE) => return Ok(APPROVAL_MODE),
        Some("allowAll") => "Muse allowAll would run every stage without asking Tervin".into(),
        Some("onRequest") => {
            "Muse onRequest would let its own pre-filter pass stages without asking Tervin".into()
        }
        Some("denyUnmatched") => "Muse denyUnmatched would refuse every stage no saved rule \
                                  allows, without presenting it to Tervin"
            .into(),
        // `ApprovalMode` is closed, and the CLI's `on-request` is another vocabulary.
        Some(other) => format!(
            "Muse has no approval mode `{other}`; a Muse Thread starts in {APPROVAL_MODE}, \
             which asks Tervin about every stage no saved rule allows"
        ),
    };
    Err(refused)
}

/// `approval/request`'s params, the members this adapter reads.
///
/// `currentRequirementId` and `subject` are kept as sent: the first is echoed unchanged
/// on `approval/decide`, and the second is an open union whose unknown kinds are shown
/// whole rather than parsed into a shape Tervin guessed.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalRequest {
    pub session_id: String,
    pub approval_id: String,
    pub available_choices: Vec<ApprovalChoice>,
    pub current_requirement_id: Value,
    pub subject: Value,
    #[serde(default)]
    pub tool_name: Option<String>,
    #[serde(default)]
    pub item_id: Option<String>,
    #[serde(default)]
    pub protected_write: bool,
}

/// One choice Muse offers. Tervin sends one of these and never builds its own.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalChoice {
    pub choice_id: String,
    /// Open: `approved`, `approvedForSession`, `approvedPolicyAmendment`, `denied`, …
    pub decision: String,
    /// Open: `once`, `session`, `localPersistent`.
    pub scope: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub accepts_feedback: bool,
}

impl ApprovalRequest {
    /// `approval/decide`'s params for Tervin's answer, or why there is nothing to send.
    ///
    /// Matched on the exact `decision` and `scope` words, never on a choice id, a prefix or
    /// a position: an allowance is `approved` for `once`, so no answer Tervin sends outlives
    /// the request a person read, and a refusal is `denied` for `once`, or else an
    /// `abort` for `once`, which allows nothing either.
    /// `deniedPolicyAmendment` and every word Tervin does not know are never picked.
    pub fn decide(
        &self,
        allow: bool,
        reason: Option<&str>,
        command_id: &str,
    ) -> Result<Value, String> {
        // A choice for longer than once would outlive the request a person read.
        let offered = |decision: &str| {
            self.available_choices
                .iter()
                .find(|c| c.decision == decision && c.scope == "once")
        };
        let choice = if allow {
            offered("approved").ok_or("Muse offered no choice that allows this once")?
        } else {
            offered("denied")
                // Muse 1.5.5 offers a shell command's "Reject" as `abort` and no `denied`.
                .or_else(|| offered("abort"))
                .ok_or("Muse offered no refusal")?
        };
        let mut params = serde_json::json!({
            "commandId": command_id,
            "sessionId": self.session_id,
            "approvalId": self.approval_id,
            "choiceId": choice.choice_id,
            "requirementId": self.current_requirement_id,
        });
        let feedback = reason.map(str::trim).filter(|r| !r.is_empty());
        if let (false, true, Some(feedback)) = (allow, choice.accepts_feedback, feedback) {
            params["feedback"] = Value::from(feedback);
        }
        Ok(params)
    }
}

/// The subject kinds the schema names, the same seven in 1.4.20 and 1.5.5 (research R11). The union is open, and a kind
/// outside these is one whose body nothing in Tervin has read.
pub const SUBJECT_KINDS: [&str; 7] = [
    "shell",
    "fileAccess",
    "network",
    "unixSocket",
    "process",
    "tool",
    "computerUseTakeover",
];

/// What a Muse subject asks for when it is not a command line, for the rules engine to
/// rate from its kind (spec 003 FR-012), or `None` for a `shell` subject with a command,
/// which is rated as the command it is.
///
/// One constructor, read by the adapter for the timeline and by the arbiter for the gate.
/// A `shell` subject without a `command` (the schema does not require one, research R8)
/// is opaque, and its JSON is never read as a shell line.
pub fn rated_subject<'a>(kind: &'a str, subject: &'a Value) -> Option<rules_engine::Subject<'a>> {
    use rules_engine::Subject;
    let field = |key: &str| subject.get(key).and_then(Value::as_str);
    Some(match kind {
        "shell" if field("command").is_some() => return None,
        "fileAccess" => Subject::File {
            kind,
            access: field("access"),
            path: field("path"),
        },
        "network" => Subject::Network {
            kind,
            host: field("host"),
        },
        "computerUseTakeover" => Subject::ScreenControl { kind },
        kind => Subject::Opaque { kind },
    })
}

/// A `shell` subject's stages (`ApprovalStage`), for the person to read beside the command.
/// Empty for every other kind, and where Muse sent none.
pub fn stages(subject: &Value) -> Vec<rules_engine::CommandStage> {
    let words = |v: &Value| -> Vec<String> {
        let list = v.as_array().into_iter().flatten();
        list.filter_map(|w| w.as_str().map(String::from)).collect()
    };
    let sent = (subject["kind"] == "shell").then(|| subject["stages"].as_array());
    sent.flatten()
        .into_iter()
        .flatten()
        .map(|stage| rules_engine::CommandStage {
            argv: words(&stage["argv"]),
            complete: stage["argvComplete"] == true,
            position: stage["position"].as_u64(),
            resolution: stage["resolution"]["kind"]
                .as_str()
                .filter(|kind| *kind != "unresolved")
                .map(String::from),
            suggested_prefix: stage["suggestedPrefix"]["label"].as_str().map(String::from),
        })
        .collect()
}

/// The schema's name for an approval or question error, for the row that records it.
pub fn error_name(code: i64) -> &'static str {
    match code {
        -32050 => "approvalNotFound",
        -32051 => "approvalAlreadyResolved",
        -32052 => "approvalChoiceInvalid",
        -32053 => "approvalRequirementStale",
        -32054 => "approvalReviewerUnavailable",
        -32055 => "userInputNotFound",
        -32056 => "userInputAlreadySettled",
        -32057 => "userInputAnswerInvalid",
        -32058 => "approvalBrokerUnavailable",
        -32059 => "approvalResolving",
        _ => "an error Tervin does not know",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// An `approval/request` in the schema's shape (`ApprovalRequestParams`, research R5).
    /// Not observed: no session has asked Tervin anything yet (T002).
    fn shell_request(choices: Value) -> ApprovalRequest {
        serde_json::from_value(json!({
            "sessionId": "s-1", "approvalId": "a-1", "itemId": "i-1", "turnId": "t-1",
            "taskId": "k-1", "toolCallId": "c-1", "toolName": "shell", "rawArgs": "{}",
            "judgeEscalated": false, "protectedWrite": false, "sourceRange": "r",
            "viewCursor": "v-1",
            "currentRequirementId": {"approvalId": "a-1", "sourceIndex": 1},
            "subject": {"kind": "shell", "command": "touch side-effect", "stages": []},
            "availableChoices": choices,
        }))
        .unwrap()
    }

    fn every_choice() -> Value {
        json!([
            {"choiceId": "x-session", "decision": "approvedForSession", "scope": "session", "label": "Allow for session"},
            {"choiceId": "x-rule", "decision": "approvedPolicyAmendment", "scope": "localPersistent", "label": "Always allow"},
            {"choiceId": "x-ws", "decision": "approvedForWorkspace", "scope": "once", "label": "Workspace"},
            {"choiceId": "x-sess-approved", "decision": "approved", "scope": "session", "label": "Allow (session)"},
            {"choiceId": "x-once", "decision": "approved", "scope": "once", "label": "Allow once"},
            {"choiceId": "x-amend", "decision": "deniedPolicyAmendment", "scope": "localPersistent", "label": "Always deny", "acceptsFeedback": true},
            {"choiceId": "x-deny", "decision": "denied", "scope": "once", "label": "Deny", "acceptsFeedback": true},
        ])
    }

    #[test]
    fn allow_picks_the_approved_once_choice_and_never_a_session_or_policy_choice() {
        let sent = shell_request(every_choice())
            .decide(true, None, "cmd-1")
            .unwrap();
        assert_eq!(sent["choiceId"], "x-once");
        assert_eq!(
            sent.get("feedback"),
            None,
            "an allowance carries no feedback"
        );

        // Without the exact pair on offer, nothing is sent: no prefix, no first choice.
        let only_standing = json!([
            {"choiceId": "x-session", "decision": "approvedForSession", "scope": "session", "label": "s"},
            {"choiceId": "x-sess-approved", "decision": "approved", "scope": "session", "label": "s"},
            {"choiceId": "x-ws", "decision": "approvedForWorkspace", "scope": "once", "label": "w"},
            {"choiceId": "x-deny", "decision": "denied", "scope": "once", "label": "d"},
        ]);
        let refused = shell_request(only_standing).decide(true, None, "cmd-1");
        assert!(refused.unwrap_err().contains("allows this once"));
    }

    #[test]
    fn deny_picks_the_denied_choice_and_echoes_the_requirement_id() {
        let request = shell_request(every_choice());
        let sent = request.decide(false, Some("no"), "cmd-2").unwrap();
        assert_eq!(
            sent["choiceId"], "x-deny",
            "deniedPolicyAmendment is not denied"
        );
        assert_eq!(
            sent,
            json!({
                "commandId": "cmd-2", "sessionId": "s-1", "approvalId": "a-1",
                "choiceId": "x-deny",
                "requirementId": {"approvalId": "a-1", "sourceIndex": 1},
                "feedback": "no",
            })
        );
    }

    #[test]
    fn a_request_with_no_denied_choice_has_no_answer_and_says_muse_offered_no_refusal() {
        let no_refusal = json!([
            {"choiceId": "x-once", "decision": "approved", "scope": "once", "label": "Allow once"},
            {"choiceId": "x-amend", "decision": "deniedPolicyAmendment", "scope": "localPersistent", "label": "Always deny"},
        ]);
        assert_eq!(
            shell_request(no_refusal).decide(false, Some("no"), "cmd-3"),
            Err("Muse offered no refusal".to_string())
        );
    }

    #[test]
    fn a_refusal_for_the_session_is_passed_over_for_one_that_refuses_once() {
        let session =
            json!({"choiceId": "s", "decision": "denied", "scope": "session", "label": "Never"});
        let once =
            json!({"choiceId": "o", "decision": "abort", "scope": "once", "label": "Reject"});
        let sent = shell_request(json!([session, once])).decide(false, None, "c");
        assert_eq!(sent.unwrap()["choiceId"], "o");
        let sent = shell_request(json!([session])).decide(false, None, "c");
        assert_eq!(sent, Err("Muse offered no refusal".to_string()));
    }

    #[test]
    fn a_reject_offered_only_as_abort_is_sent_and_never_for_an_allowance() {
        // What Muse 1.5.5 offered for `touch` on `:ask-me`, seen live on 2026-12-29.
        let offered = json!([
            {"choiceId": "allow_once", "decision": "approved", "scope": "once", "label": "Allow once"},
            {"choiceId": "allow_local_prefix", "decision": "approvedPolicyAmendment", "scope": "localPersistent", "label": "Always allow"},
            {"choiceId": "abort", "decision": "abort", "scope": "once", "label": "Reject", "acceptsFeedback": true},
        ]);
        let sent = shell_request(offered)
            .decide(false, Some("no"), "c")
            .unwrap();
        assert_eq!(
            (&sent["choiceId"], &sent["feedback"]),
            (&json!("abort"), &json!("no"))
        );

        let both = json!([
            {"choiceId": "abort", "decision": "abort", "scope": "once", "label": "Reject"},
            {"choiceId": "x-deny", "decision": "denied", "scope": "once", "label": "Deny"},
        ]);
        let sent = shell_request(both).decide(false, None, "c").unwrap();
        assert_eq!(sent["choiceId"], "x-deny");

        let only = json!([{"choiceId": "abort", "decision": "abort", "scope": "once"}]);
        assert!(shell_request(only).decide(true, None, "c").is_err());
    }

    #[test]
    fn feedback_is_sent_only_when_the_choice_accepts_it() {
        let silent =
            json!([{"choiceId": "x-deny", "decision": "denied", "scope": "once", "label": "Deny"}]);
        let sent = shell_request(silent)
            .decide(false, Some("a rule refused it"), "c")
            .unwrap();
        assert_eq!(sent.get("feedback"), None);

        let sent = shell_request(every_choice())
            .decide(false, None, "c")
            .unwrap();
        assert_eq!(sent.get("feedback"), None, "no reason, no feedback");
        let sent = shell_request(every_choice())
            .decide(false, Some("  "), "c")
            .unwrap();
        assert_eq!(sent.get("feedback"), None, "a blank reason is no reason");
    }

    #[test]
    fn only_prompt_unmatched_is_a_mode_tervin_starts_and_the_others_are_refused_with_the_sentence()
    {
        assert_eq!(approval_mode(None), Ok("promptUnmatched"));
        assert_eq!(approval_mode(Some(" ")), Ok("promptUnmatched"));
        assert_eq!(
            approval_mode(Some("promptUnmatched")),
            Ok("promptUnmatched")
        );
        for (mode, sentence) in [
            ("allowAll", "Muse allowAll would run every stage without asking Tervin"),
            (
                "onRequest",
                "Muse onRequest would let its own pre-filter pass stages without asking Tervin",
            ),
            (
                "denyUnmatched",
                "Muse denyUnmatched would refuse every stage no saved rule allows, without presenting it to Tervin",
            ),
        ] {
            assert_eq!(approval_mode(Some(mode)), Err(sentence.to_string()), "{mode}");
        }
        // The top-level CLI's vocabulary is not MSP's (research R2), so it is not mapped.
        let unknown = approval_mode(Some("on-request")).unwrap_err();
        assert!(unknown.contains("`on-request`"), "{unknown}");
    }

    /// Two lines `muse serve --provider echo` wrote on 2026-12-26, in answer to
    /// `initialize` and then `model/list` on an empty configuration (research R11).
    const RECORDED: &str = include_str!("../../tests/fixtures/muse_1.5.5/serve_echo.recv.jsonl");

    /// The five-row `model/list` answer 1.4.20 gave on 2026-11-16 (research R6). An empty
    /// configuration has an empty catalogue, so 1.5.5's rows are not recorded; the schema's
    /// `ModelCatalogEntry` still has every member these rows are read by.
    const CATALOGUE: &str = include_str!("../../tests/fixtures/muse_1.4.20/model_list.recv.jsonl");

    fn catalogue() -> Value {
        serde_json::from_str::<Value>(CATALOGUE).unwrap()["result"].clone()
    }

    fn result(line: usize) -> Value {
        let message: Value = serde_json::from_str(RECORDED.lines().nth(line).unwrap()).unwrap();
        assert_eq!(message["id"], json!(line + 1), "answers arrive in order");
        message["result"].clone()
    }

    #[test]
    fn the_recorded_initialize_answer_parses_and_is_the_tested_schema() {
        let init: InitializeResult = serde_json::from_value(result(0)).unwrap();
        assert_eq!(init.server_info.name, "muse");
        assert_eq!(init.server_info.version, "1.5.5");
        assert_eq!(init.schema.version, 1);
        assert_eq!(init.schema.fingerprint, TESTED_FINGERPRINT);
        assert_eq!(init.server_info.version, TESTED_VERSION);
        assert_eq!(init.drift(), None);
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
            init.drift(),
            Some(format!(
                "schema {other} differs from the tested {TESTED_FINGERPRINT}"
            ))
        );
    }

    #[test]
    fn another_release_on_the_same_schema_is_said_to_differ() {
        let mut answer = result(0);
        answer["serverInfo"]["version"] = json!("1.5.6");
        let init: InitializeResult = serde_json::from_value(answer).unwrap();
        assert_eq!(
            init.drift().as_deref(),
            Some("version 1.5.6 differs from the tested 1.5.5")
        );
        let mut answer = result(0);
        answer["schema"]["version"] = json!(2);
        let init: InitializeResult = serde_json::from_value(answer).unwrap();
        assert_eq!(
            init.drift().as_deref(),
            Some("schema version 2 differs from the tested 1")
        );
    }

    #[test]
    fn the_recorded_catalogue_is_one_choice_per_row_with_no_efforts_where_variants_are_unknown() {
        let list: ModelList = serde_json::from_value(catalogue()).unwrap();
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
        let empty: ModelList = serde_json::from_value(result(1)).unwrap();
        assert_eq!(
            empty.source_note().as_deref(),
            Some("Muse reported no models (catalogue: bundledCatalog).")
        );
        let mut fake = catalogue();
        fake["source"] = json!("fakeCatalog");
        let fake: ModelList = serde_json::from_value(fake).unwrap();
        assert_eq!(
            fake.source_note().as_deref(),
            Some("Catalogue: fakeCatalog, not the provider's own.")
        );
    }
}
