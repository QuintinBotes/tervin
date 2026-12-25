//! The recorded shape of every answer `tervin ctl` and `tervin mcp` document (#912).
//!
//! `fixtures/contract-<n>.json` holds, for version `n` of the contract, each answer's fields and
//! the JSON types each one takes. The tests collect the answers from the real socket and the real
//! stdio and compare them here with the record whose number is `discovery::CONTRACT`, so a field
//! lost or retyped fails until that number moves, and a field added fails until it is recorded.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;
use tervin_app::ctl::discovery::CONTRACT;

/// Answer by answer, each field's path and its types: `blocks[].exit_code` to `null|number`.
type Shapes = BTreeMap<String, BTreeMap<String, String>>;

/// Fields that are null in every answer Tervin can give under that name.
const NEVER_FILLED: &[(&str, &str)] = &[
    // Filled only by an approval, which this surface cannot give.
    ("ctl answer, denied", "command"),
    ("ctl answer, denied", "origin"),
    ("ctl answer, unknown", "command"),
    ("ctl answer, unknown", "origin"),
    // Kept back whenever there is one, so that an agent does not read the person's alias.
    ("ctl try-command", "preview.expansion"),
];

/// The answers collected, by name. One name may hold several answers of one kind.
#[derive(Default)]
pub struct Answers(BTreeMap<String, Vec<Value>>);

impl Answers {
    pub fn add(&mut self, name: &str, answer: Value) {
        self.0.entry(name.to_string()).or_default().push(answer);
    }

    /// Whether an answer named `what`, or `what` and then its kind, was collected.
    pub fn names(&self, what: &str) -> bool {
        self.0.keys().any(|name| {
            name.strip_prefix(what)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with([' ', ',']))
        })
    }

    /// Compare with the record's answers whose name `mine` accepts; the other test holds the rest.
    pub fn hold(self, mine: impl Fn(&str) -> bool) {
        let seen: Shapes = self
            .0
            .iter()
            .map(|(name, answers)| {
                let mut fields = BTreeMap::new();
                let all: Vec<Option<&Value>> = answers.iter().map(Some).collect();
                shape("", &all, &mut fields);
                (name.clone(), fields)
            })
            .collect();
        // A type never seen is a type not held, so the samples have to carry a real value.
        let mut gaps = Vec::new();
        for (name, fields) in &seen {
            for (path, types) in fields {
                let only_null = types.split('|').all(|t| t == "null" || t == "absent");
                let no_rows = types.contains("array") && !fields.contains_key(&format!("{path}[]"));
                if (only_null || no_rows) && !NEVER_FILLED.contains(&(name.as_str(), path)) {
                    gaps.push(format!("{name}: `{path}` is only ever {types}"));
                }
            }
        }
        assert!(
            gaps.is_empty(),
            "the samples never fill these, so their types are not held:\n{}",
            gaps.join("\n")
        );

        let file = format!("contract-{CONTRACT}.json");
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
        let mut recorded: Shapes = std::fs::read(dir.join(&file))
            .ok()
            .map(|bytes| serde_json::from_slice(&bytes).expect("the record is not readable"))
            .unwrap_or_default();
        recorded.retain(|name, _| mine(name));
        if recorded == seen {
            return;
        }

        let mut broken = Vec::new();
        for (name, fields) in &recorded {
            for (path, types) in fields {
                match seen.get(name).and_then(|now| now.get(path)) {
                    Some(now) if now == types => {}
                    Some(now) => broken.push(format!("{name}: `{path}` was {types} and is {now}")),
                    None => broken.push(format!("{name}: `{path}` ({types}) is gone")),
                }
            }
        }
        // Left beside the build so a person can copy the lines into the record.
        let half = if mine("ctl ") { "ctl" } else { "mcp" };
        let out = std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("{half}-{file}"));
        std::fs::write(&out, serde_json::to_string_pretty(&seen).unwrap()).unwrap();
        assert!(
            broken.is_empty(),
            "answers changed under contract {CONTRACT}. Move `discovery::CONTRACT` and record the \
             new shapes in a file of the new number; do not edit {file}. Seen now: {}\n{}",
            out.display(),
            broken.join("\n")
        );
        panic!(
            "an answer gained a field {file} does not record. Adding one breaks nobody: add it to \
             the record and leave the number. Seen now: {}",
            out.display()
        );
    }
}

/// Every path under `values`, which all sit at `path` in answers of one name. A field some of them
/// lack is `absent` among its types, so losing it from one kind of answer still shows.
fn shape(path: &str, values: &[Option<&Value>], out: &mut BTreeMap<String, String>) {
    let types: BTreeSet<&str> = values
        .iter()
        .map(|value| match value {
            None => "absent",
            Some(Value::Null) => "null",
            Some(Value::Bool(_)) => "boolean",
            Some(Value::Number(_)) => "number",
            Some(Value::String(_)) => "string",
            Some(Value::Array(_)) => "array",
            Some(Value::Object(_)) => "object",
        })
        .collect();
    if !path.is_empty() {
        out.insert(
            path.to_string(),
            types.into_iter().collect::<Vec<_>>().join("|"),
        );
    }
    let objects: Vec<_> = values
        .iter()
        .filter_map(|v| v.and_then(Value::as_object))
        .collect();
    let keys: BTreeSet<&String> = objects.iter().flat_map(|o| o.keys()).collect();
    for key in keys {
        let at = if path.is_empty() {
            key.clone()
        } else {
            format!("{path}.{key}")
        };
        shape(
            &at,
            &objects.iter().map(|o| o.get(key)).collect::<Vec<_>>(),
            out,
        );
    }
    let rows: Vec<_> = values
        .iter()
        .filter_map(|v| v.and_then(Value::as_array))
        .flatten()
        .map(Some)
        .collect();
    if !rows.is_empty() {
        shape(&format!("{path}[]"), &rows, out);
    }
}
