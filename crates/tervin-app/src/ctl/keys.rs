//! A caller's own key on an acting request (#925), so that asking again after an answer that never
//! arrived gives that answer back rather than acting twice.
//!
//! What is kept is a hash of the request and the answer it was given, never the request. Nothing
//! here reaches a handler, so a repeat cannot approve, send or ask anything.
//!
//! In memory, and let go with the socket: once Tervin restarts or external control is switched off,
//! a repeat acts as a first request does, which `docs/AGENTS.md` says.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

use super::{audit, clean, error, refused_unread, CtlDeps};

/// Room for a UUID, or a job's name and number, and not for a line somebody meant to run.
const MOST_KEY_BYTES: usize = 128;

/// Long enough to outlast a lost connection and a job started again, and as long as
/// `request-status` remembers how a held request ended, though that also lets go past a number.
const KEPT_FOR: Duration = Duration::from_secs(60 * 60);

/// Keys one caller may have at once: about one a minute for the hour each is kept. Each caller has
/// its own, so none can use up another's.
const MOST_KEPT: usize = 64;

struct Kept {
    request: [u8; 32],
    /// The answer and when it was given, or `None` while the request is still being handled.
    answered: Option<(Instant, Value)>,
}

/// The keys of one listener, under who used each.
#[derive(Default)]
pub(crate) struct Keys(Mutex<HashMap<(String, String), Kept>>);

/// The right to act once under a key; [`Keys::answered`] takes it back.
pub(crate) struct Ticket((String, String));

#[derive(Debug, PartialEq)]
enum Begun {
    Act,
    Repeat(Value),
    Running,
    Different,
    Full,
}

impl Keys {
    fn begin(&self, at: &(String, String), request: [u8; 32], now: Instant) -> Begun {
        let mut kept = self.0.lock();
        kept.retain(|_, k| {
            k.answered
                .as_ref()
                .is_none_or(|(at, _)| now.duration_since(*at) < KEPT_FOR)
        });
        if let Some(known) = kept.get(at) {
            return match &known.answered {
                _ if known.request != request => Begun::Different,
                Some((_, answer)) => Begun::Repeat(answer.clone()),
                None => Begun::Running,
            };
        }
        // Refused rather than letting the oldest go, whose repeat would then act again.
        if kept.keys().filter(|(caller, _)| *caller == at.0).count() >= MOST_KEPT {
            return Begun::Full;
        }
        let entry = Kept {
            request,
            answered: None,
        };
        kept.insert(at.clone(), entry);
        Begun::Act
    }

    /// Keep what a request was answered. Called before the answer is sent, because one that is
    /// lost on the way is what a key is for.
    pub(crate) fn answered(&self, ticket: &Ticket, answer: &Value) {
        if let Some(kept) = self.0.lock().get_mut(&ticket.0) {
            kept.answered = Some((Instant::now(), answer.clone()));
        }
    }

    /// Whether a request under `key` is to be handled: its ticket, or the answer it gets instead.
    ///
    /// `fields` is the request with its nonce taken off, and `caller` is what [`caller`] found.
    pub(crate) fn admit(
        &self,
        deps: &CtlDeps,
        caller: String,
        key: &Value,
        fields: &Map<String, Value>,
    ) -> Result<Ticket, Value> {
        let word = |name: &str| fields.get(name).and_then(Value::as_str).unwrap_or_default();
        let (verb, tool) = (word("verb"), clean(word("tool")));
        if !crate::cli::takes_a_key(verb) {
            return Err(error(
                "A key is taken only for a verb that acts, and not for one whose answer holds what a \
                 page or a sidecar said; `capabilities` shows which. Nothing was done.",
            ));
        }
        let refuse = |why: String| Err(refused_unread(deps, &tool, verb, why));
        let Some(key) = key
            .as_str()
            .filter(|key| (1..=MOST_KEY_BYTES).contains(&key.len()))
            .filter(|key| key.bytes().all(|b| b.is_ascii_graphic()))
        else {
            return refuse(format!(
                "A key is 1 to {MOST_KEY_BYTES} printable ASCII characters with no space. Nothing \
                 was done."
            ));
        };
        // A `Map` keeps its fields sorted, so the order they were sent in is not a difference.
        let request: [u8; 32] = Sha256::digest(Value::Object(fields.clone()).to_string()).into();
        let at = (caller, key.to_string());
        match self.begin(&at, request, Instant::now()) {
            Begun::Act => Ok(Ticket(at)),
            Begun::Repeat(mut answer) => {
                self.record(deps, &tool, verb, key, "its first answer was given again");
                answer["repeated"] = json!(true);
                Err(answer)
            }
            Begun::Running => {
                self.record(deps, &tool, verb, key, "the first is still being answered");
                // Not `ok: false`, which every caller reads as "it was not done".
                Err(json!({
                    "ok": true,
                    "in_progress": true,
                    "repeated": true,
                    "detail": "The first request with this key is still being answered, so nothing \
                               was done for this one. Ask again with the same key for its answer.",
                }))
            }
            Begun::Different => refuse(
                "This key was used for a different request, so this one was not done.".to_string(),
            ),
            Begun::Full => refuse(format!(
                "Tervin already keeps {MOST_KEPT} keys for this caller, each for an hour, so this \
                 request was not done. Send it without a key, or later."
            )),
        }
    }

    /// The two rows a repeat leaves, as every acting request does. They name the verb and the key
    /// and not the line, whose own rows the first request wrote.
    fn record(&self, deps: &CtlDeps, tool: &str, verb: &str, key: &str, what: &str) {
        let actor = deps
            .context(tool, (deps.project_root)().display().to_string())
            .actor;
        let why = format!("A repeat under the key “{key}”: {what}, and nothing was done.");
        audit(deps, &actor, verb, "repeated", &why);
    }
}

/// Who a key belongs to, from what Tervin itself found when it admitted the caller and never from
/// the name a tool gives: a sidecar's launch, the pane its process descends from, or every other
/// program together, which only the wide access mode answers. Programs in one pane share its keys,
/// because nothing tells them apart for sure.
pub(crate) fn caller(deps: &CtlDeps, pane: Option<String>) -> String {
    match (&deps.nonces.sidecar, pane) {
        // Hashed, so the nonce is not held in one more place than it is today.
        (Some((_, nonce)), _) => format!("sidecar {:x?}", Sha256::digest(nonce)),
        (None, Some(pane)) => format!("pane {pane}"),
        (None, None) => "not traced to a pane".to_string(),
    }
}

/// The word an envelope is sent under: `{"verb":"keyed","key":"…","request":{…}}`.
///
/// Not a field on the request, which a Tervin from before keys would ignore, and act on every
/// repeat. This it cannot read, so it refuses it and does nothing.
pub(crate) const KEYED: &str = "keyed";

/// Leave the request an envelope holds in its place and give back its key; `None` for a line that
/// is not one. A nonce is taken from either.
pub(crate) fn unwrap(line: &mut Value) -> Result<Option<Value>, &'static str> {
    if line["verb"] != KEYED {
        return Ok(None);
    }
    let wrong =
        "`keyed` takes a `key` and a `request`, which is the request it names. Nothing was \
                 done.";
    let Value::Object(mut fields) = line.take() else {
        return Err(wrong);
    };
    let (Some(key), Some(Value::Object(mut request))) =
        (fields.remove("key"), fields.remove("request"))
    else {
        return Err(wrong);
    };
    if let Some(nonce) = fields.remove("nonce") {
        request.insert("nonce".to_string(), nonce);
    }
    *line = Value::Object(request);
    Ok(Some(key))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_keyed_request_is_one_a_tervin_without_keys_refuses_rather_than_does() {
        let request = json!({ "verb": "open-tab", "tool": "t" });
        let mut sent = super::super::with_key(request.clone(), Some("k".into()));
        // What an older listener does with it: this build's own parser knows the word no better.
        assert!(serde_json::from_value::<super::super::Request>(sent.clone()).is_err());
        assert_eq!(unwrap(&mut sent), Ok(Some(json!("k"))));
        assert_eq!(sent, request);
        assert!(unwrap(&mut json!({ "verb": "keyed", "key": "k" })).is_err());
        assert_eq!(unwrap(&mut json!({ "verb": "list-panes" })), Ok(None));
        assert_eq!(unwrap(&mut json!(["not", "a", "request"])), Ok(None));
    }

    fn at(caller: &str, key: &str) -> (String, String) {
        (caller.to_string(), key.to_string())
    }

    #[test]
    fn a_key_acts_once_and_belongs_to_the_caller_that_used_it() {
        let (keys, now) = (Keys::default(), Instant::now());
        let mine = at("pane a", "k");
        assert_eq!(keys.begin(&mine, [1; 32], now), Begun::Act);
        assert_eq!(keys.begin(&mine, [1; 32], now), Begun::Running);
        assert_eq!(keys.begin(&mine, [2; 32], now), Begun::Different);
        keys.answered(&Ticket(mine.clone()), &json!({ "ok": true }));
        let again = keys.begin(&mine, [1; 32], now);
        assert_eq!(again, Begun::Repeat(json!({ "ok": true })));
        assert_eq!(keys.begin(&mine, [2; 32], now), Begun::Different);
        // Another caller's use of the same word is its own first.
        assert_eq!(keys.begin(&at("pane b", "k"), [2; 32], now), Begun::Act);
    }

    #[test]
    fn a_full_caller_is_refused_and_another_is_not_and_an_hour_makes_room() {
        let (keys, now) = (Keys::default(), Instant::now());
        for n in 0..MOST_KEPT {
            let one = at("pane a", &n.to_string());
            assert_eq!(keys.begin(&one, [0; 32], now), Begun::Act);
            // The last is still running, and outlives the hour.
            if n + 1 < MOST_KEPT {
                keys.answered(&Ticket(one), &json!({}));
            }
        }
        let next = at("pane a", "next");
        assert_eq!(keys.begin(&next, [0; 32], now), Begun::Full);
        assert_eq!(keys.begin(&at("pane b", "k"), [0; 32], now), Begun::Act);
        let later = Instant::now() + KEPT_FOR;
        assert_eq!(keys.begin(&next, [0; 32], later), Begun::Act);
        let running = at("pane a", &(MOST_KEPT - 1).to_string());
        assert_eq!(keys.begin(&running, [0; 32], later), Begun::Running);
    }
}
