//! Refusing a waiting request from the person's own phone (#929, `specs/060-answer-from-phone`).
//!
//! A phone pairs, signs in, lists and refuses. It cannot allow: [`Act`] has no such act, and
//! [`Hands::refuse`], the one way from here to a request, takes no answer to choose. Nothing in this
//! module holds a command, a reason, a title or a folder, because [`Waiting`] has no room for one.
//!
//! The stored [`Row`] is the truth and is read again at every act, so what one window, or another
//! Tervin on the same database, switches off or forgets is gone for a page already open. The rest is
//! in memory and ends with Tervin. `phone_door.rs` is the listener and `phone_passkey.rs` the check.

use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use block_engine::Store;
use parking_lot::Mutex;
use rules_engine::{ActionKind, ApprovalOutcome};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::State;
use tervin_core::{RequestId, RiskLevel, ThreadId, Timestamp};
use tokio::sync::Notify;

use crate::commands::{blocking, resolve_told, CommandError, Result};
use crate::macos::notify::program::clean_to;
use crate::phone_passkey::{
    answered, challenge_of, made, url64, Answer, Made, Passkey, Site, USER,
};
use crate::recorder::audit_row;
use crate::state::AppState;

/// The `kv` row, which `settings_set` refuses: the switch opens a port, and the phone in it may
/// refuse an agent.
pub const KEY: &str = "phone";

/// Long enough to pick up the phone, open the address and type eight digits.
const CODE_STANDS: i64 = 2 * 60;
const MOST_WRONG_CODES: u8 = 5;

/// One passkey prompt. The page asks for the prompt as soon as it has the challenge.
const CHALLENGE_STANDS: i64 = 60;
/// Anybody who can open the page can ask for one, so past this the oldest go.
const MOST_CHALLENGES: usize = 64;

const SESSION_STANDS: i64 = 10 * 60;
const PAIRING_STANDS: i64 = 30 * 24 * 60 * 60;

const MOST_WRONG_ANSWERS: usize = 5;
const WRONG_ANSWERS_WITHIN: i64 = 10 * 60;

/// A phone's name is typed on the phone, and is read in the audit and on a button.
const LONGEST_NAME: usize = 40;
/// An agent's name is the person's own word for it, and a row on a phone is one line.
const LONGEST_PROGRAM: usize = 60;

/// How long a refusal waits to read the record again before it goes by the last reading. A database
/// that is free answers in a few milliseconds, and an agent's hook may wait only seconds.
const READ_FIRST: Duration = Duration::from_millis(250);

/// How long answers already begun may take once the door closes.
const LAST_ANSWERS: Duration = Duration::from_secs(1);

const SHUT: &str =
    "The phone's door closed itself: five passkey answers in ten minutes were wrong. \
     Turn it on again to open it.";
const FORGET_AGAIN: &str =
    "This phone is shut out until Tervin closes, and Tervin could not write \
     that down. Press Forget again.";
const NOT_PAIRED: &str = "No phone is paired. On your Mac, open Tervin, Settings, Phone.";
const CLOSED: &str = "The phone's door is closed on your Mac.";
const SIGN_IN_AGAIN: &str = "Sign in again.";
const TOO_LATE: &str = "That took too long, or was used already. Try again.";
const NOT_READ: &str = "Tervin could not read its own record of your phone, so it did nothing.";

type Said<T> = std::result::Result<T, String>;

fn no<T>(why: &str) -> Said<T> {
    Err(why.to_string())
}

// ------------------------------------------------------------------------------ what is stored

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
struct Row {
    on: bool,
    /// The port macOS picked the first time, kept because the person's `tailscale serve` names it.
    port: Option<u16>,
    /// This Mac's name on the tailnet, which is the page's site and the passkey's.
    host: Option<String>,
    command: Option<String>,
    /// Why the door closed itself.
    shut: bool,
    phone: Option<Paired>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Paired {
    name: String,
    /// The passkey, both parts in base64url. Neither is a secret: the key only checks.
    id: String,
    key: String,
    /// Its counter at the last sign-in, and whether it may sync: see [`Passkey`].
    count: u32,
    syncs: bool,
    /// The name it was paired at. A passkey answers at no other.
    host: String,
    paired_at: Timestamp,
    /// The last sign-in, which is the only sight Tervin has of a phone reaching it.
    seen_at: Option<Timestamp>,
}

impl Row {
    /// The phone that may act now, or what to tell a phone.
    fn usable(&self, now: Timestamp) -> Said<&Paired> {
        let Some(phone) = &self.phone else {
            return no(NOT_PAIRED);
        };
        if self.host.as_ref() != Some(&phone.host) {
            return no(
                "This Mac's name on Tailscale changed, so this pairing no longer works. \
                       Forget the phone on your Mac and pair it again.",
            );
        }
        if !stands(phone.paired_at, now, PAIRING_STANDS) {
            return no(
                "This phone was paired more than 30 days ago. Forget it on your Mac and \
                       pair it again.",
            );
        }
        Ok(phone)
    }
}

/// Whether `from` is less than `seconds` ago. A clock set back to before it is not.
fn stands(from: Timestamp, now: Timestamp, seconds: i64) -> bool {
    (0..seconds * 1000).contains(&(now.timestamp_millis() - from.timestamp_millis()))
}

// ------------------------------------------------------------------------------ the way to Tervin

/// One held request, as much of it as a phone is told. Every field is one the owner allowed: there
/// is none for the command, its reason, the Thread's title, a folder or a branch.
#[derive(Debug, Clone)]
pub struct Waiting {
    pub request: RequestId,
    pub thread: ThreadId,
    pub program: String,
    pub kind: ActionKind,
    pub risk: RiskLevel,
    pub since: Timestamp,
    pub until: Option<Timestamp>,
}

/// What came of refusing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Refusal {
    /// The agent was told no.
    Refused,
    /// It is on record as refused, and the agent had stopped waiting a moment before.
    Late,
    /// Nothing was waiting on it any more, and nothing was done.
    Gone,
}

type Refuse = Box<dyn Fn(&RequestId, &str) -> Refusal + Send + Sync>;

/// What the phone's side can do in Tervin, whole.
pub struct Hands {
    pub waiting: Box<dyn Fn() -> Vec<Waiting> + Send + Sync>,
    /// Refuse this request, as this phone.
    pub refuse: Refuse,
}

/// Told of a refusal: the request, who refused, and whether the audit has both its rows.
pub type Tell = Box<dyn Fn(&RequestId, &str, bool) + Send + Sync>;

/// Who the audit says it was. The name is the phone's own word for itself, so what frames it is
/// taken out of it.
fn actor(name: &str) -> String {
    format!("paired phone “{name}”")
}

impl Hands {
    pub fn for_state(state: &Arc<AppState>, tell: Tell) -> Self {
        let (lists, refuses) = (Arc::clone(state), Arc::clone(state));
        Self {
            waiting: Box::new(move || waiting(&lists)),
            refuse: Box::new(move |request, name| {
                let state = &refuses;
                let pending = state.rules.pending_requests();
                if !(pending.iter()).any(|r| r.id == *request && refusable(state, r)) {
                    return Refusal::Gone;
                }
                let actor = actor(name);
                let asked = audit_row(
                    None,
                    &actor,
                    &format!("phone refuse {request}"),
                    "requested",
                    None,
                );
                // Queued and not waited for: the refusal does not wait for the database.
                let asked = state.recorder.start(move |rows| rows.record(asked).is_ok());
                let mut heard = true;
                let answer = resolve_told(
                    state,
                    request.as_str(),
                    ApprovalOutcome::Deny {
                        reason: Some("Refused from the person's paired phone.".to_string()),
                    },
                    &actor,
                    &mut heard,
                );
                let asked = asked.wait() == Some(true);
                if answer["result"] != "denied" {
                    return Refusal::Gone;
                }
                tell(request, &actor, asked && answer["recorded"] == true);
                if heard {
                    Refusal::Refused
                } else {
                    Refusal::Late
                }
            }),
        }
    }
}

/// Whether refusing `request` now stops something: an agent is blocked on it. Not for one Tervin
/// only observes, or one whose agent has stopped waiting.
fn refusable(state: &AppState, request: &rules_engine::ApprovalRequest) -> bool {
    request.interceptable && request.thread_id.is_some() && state.holds.is_waiting(&request.id)
}

fn waiting(state: &AppState) -> Vec<Waiting> {
    let names = crate::commands::runtime_display_names(&state.agents.read());
    (state.rules.pending_requests().into_iter())
        .filter(|request| refusable(state, request))
        .filter_map(|request| {
            let thread = request.thread_id?;
            let runtime = (state.store.get_thread(&thread).ok().flatten())
                .map(|thread| thread.agent.runtime_id);
            let program = runtime.and_then(|id| names.get(&id).cloned());
            Some(Waiting {
                request: request.id,
                thread,
                program: program.map_or_else(
                    || "An agent".to_string(),
                    |name| clean_to(&name, LONGEST_PROGRAM),
                ),
                kind: request.kind,
                risk: request.risk.level,
                since: request.created_at,
                until: request.holds_until,
            })
        })
        .collect()
}

// ------------------------------------------------------------------------------ what a phone says

/// Everything a phone can ask for. There is no act that allows anything, and a word this does not
/// know refuses the whole request.
#[derive(Debug, Deserialize)]
#[serde(tag = "act", rename_all = "snake_case", deny_unknown_fields)]
pub enum Act {
    /// The code the Mac shows, for the challenge a new passkey is made over.
    PairStart {
        code: String,
    },
    PairFinish {
        name: String,
        made: Made,
    },
    SignInStart {},
    SignInFinish {
        answer: Answer,
    },
    List {
        session: String,
    },
    RefuseStart {
        session: String,
        request: u64,
    },
    /// What is refused is what the challenge was filed for, and is not said again.
    RefuseFinish {
        session: String,
        answer: Answer,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Purpose {
    Pair,
    SignIn,
    Refuse(RequestId),
}

/// One use, one purpose, and a minute to answer it in. The purpose is read from here and never from an answer.
struct Challenge {
    text: String,
    purpose: Purpose,
    made: Timestamp,
}

struct Pairing {
    code: String,
    made: Timestamp,
    wrong: u8,
}

/// A phone that knew the code, until the person says at the Mac whether it is theirs.
struct Asking {
    id: String,
    name: String,
    login: Option<String>,
    passkey: Passkey,
    host: String,
}

struct Session {
    token: String,
    /// Whose it is, so another pairing's is never taken for it.
    passkey: String,
    made: Timestamp,
}

struct Open {
    port: u16,
    host: String,
    stop: Arc<Notify>,
    serving: tokio::task::JoinHandle<()>,
}

#[derive(Default)]
struct Desk {
    open: Option<Open>,
    /// Why there is no open port though the switch is on.
    problem: Option<String>,
    /// The door closed itself, whether or not that could be written down.
    shut: bool,
    pairing: Option<Pairing>,
    asking: Option<Asking>,
    session: Option<Session>,
    challenges: Vec<Challenge>,
    wrong: Vec<Timestamp>,
    /// The record as it was last read, for a refusal that cannot wait to read it again.
    last_read: Option<Row>,
    /// The counter of the paired passkey since it last signed in.
    count: u32,
    /// Passkeys forgotten since Tervin opened, in case the row could not be written.
    forgotten: Vec<String>,
    /// "Thread 2": numbered as they are first shown, and nothing else about them.
    threads: HashMap<ThreadId, usize>,
    requests: HashMap<RequestId, u64>,
    numbered: u64,
}

impl Desk {
    /// Everything a phone has got hold of, for a Forget and a closed door.
    fn drop_all(&mut self) {
        self.pairing = None;
        self.asking = None;
        self.session = None;
        self.challenges.clear();
    }

    fn challenge(&mut self, purpose: Purpose, now: Timestamp) -> Said<String> {
        let text = url64(&random()?);
        if self.challenges.len() >= MOST_CHALLENGES {
            self.challenges.remove(0);
        }
        self.challenges.push(Challenge {
            text: text.clone(),
            purpose,
            made: now,
        });
        Ok(text)
    }

    /// Take the challenge an answer names, for good, whatever comes of the answer.
    fn take(&mut self, client_data: &str, now: Timestamp) -> Said<Challenge> {
        let late = || TOO_LATE.to_string();
        let text = challenge_of(client_data).map_err(|_| late())?;
        let at = (self.challenges.iter().position(|c| c.text == text)).ok_or_else(late)?;
        let taken = self.challenges.remove(at);
        // Making a passkey for the first time asks more of a person than using one.
        let seconds = match taken.purpose {
            Purpose::Pair => CODE_STANDS,
            _ => CHALLENGE_STANDS,
        };
        stands(taken.made, now, seconds)
            .then_some(taken)
            .ok_or_else(late)
    }

    fn signed_in(&self, session: &str, phone: &Paired, now: Timestamp) -> Said<()> {
        let good = self.session.as_ref().is_some_and(|s| {
            s.token == session && s.passkey == phone.id && stands(s.made, now, SESSION_STANDS)
        });
        if good {
            Ok(())
        } else {
            no(SIGN_IN_AGAIN)
        }
    }
}

fn random() -> Said<[u8; 32]> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| "The system gave no randomness.".to_string())?;
    Ok(bytes)
}

// ------------------------------------------------------------------------------ the phone's side

fn read(store: &Store) -> Said<(Option<String>, Row)> {
    let text = store.kv_get(KEY).map_err(|e| e.to_string())?;
    // One this build cannot read is no phone and no open door.
    let row = (text.as_deref())
        .and_then(|text| serde_json::from_str(text).ok())
        .unwrap_or_default();
    Ok((text, row))
}

pub struct Phone {
    store: Arc<Store>,
    hands: OnceLock<Hands>,
    desk: Mutex<Desk>,
    /// One switch, pairing or Forget at a time, over the awaits in between.
    changing: tokio::sync::Mutex<()>,
}

impl Phone {
    pub fn new(store: Arc<Store>) -> Self {
        Self {
            store,
            hands: OnceLock::new(),
            desk: Mutex::default(),
            changing: tokio::sync::Mutex::default(),
        }
    }

    /// Once, before the door is opened.
    pub fn give(&self, hands: Hands) {
        let _ = self.hands.set(hands);
    }

    fn stored(&self) -> Said<(Option<String>, Row)> {
        read(&self.store)
    }

    fn change(&self, f: impl Fn(&mut Row)) -> Said<Row> {
        loop {
            let (before, mut row) = self.stored()?;
            f(&mut row);
            let text = serde_json::to_string(&row).map_err(|e| e.to_string())?;
            let swapped = self.store.kv_swap(KEY, before.as_deref(), &text);
            if swapped.map_err(|e| e.to_string())? {
                return Ok(row);
            }
        }
    }

    /// The row, where the door may answer at all. `hurried` is a refusal's last step: it has read the
    /// row within the minute, to ask for its challenge, and goes by that where the database is busy.
    fn open_row(&self, hurried: bool) -> Said<Row> {
        let read = if hurried {
            let store = Arc::clone(&self.store);
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || drop(tx.send(read(&store))));
            rx.recv_timeout(READ_FIRST).ok()
        } else {
            Some(read(&self.store))
        };
        let mut desk = self.desk.lock();
        let row = match read {
            Some(read) => read.map_err(|_| NOT_READ.to_string())?.1,
            None => desk.last_read.clone().ok_or(NOT_READ)?,
        };
        desk.last_read = Some(row.clone());
        if !row.on || desk.shut {
            return no(CLOSED);
        }
        Ok(row)
    }

    /// The one site the page is served at and a passkey answers at. From memory: it is asked before
    /// anything is known of a caller.
    pub fn host(&self) -> Option<String> {
        let desk = self.desk.lock();
        let open = desk.open.as_ref().filter(|_| !desk.shut);
        open.map(|open| open.host.clone())
    }

    fn audit(&self, actor: &str, action: &str, outcome: &str) {
        let written = self.store.append_audit(
            None,
            actor,
            action,
            "completed",
            None,
            Some("tervin"),
            None,
            None,
            Some(outcome),
        );
        if let Err(e) = written {
            tracing::warn!("an audit row about the paired phone was not written: {e}");
        }
    }

    /// Do what a phone asked, or say why not. `login` is Tailscale's word for who is calling, which
    /// any program on this Mac can write too, so it is shown at the Mac and decides nothing.
    pub fn act(&self, act: Act, login: Option<&str>, now: Timestamp) -> Said<Value> {
        let said = self.done(act, login, now);
        // After the desk is let go: a refusal beside this one must not wait for the database.
        if said.as_ref().is_err_and(|why| why == SHUT) {
            let written = self.change(|row| {
                row.on = false;
                row.shut = true;
            });
            if let Err(e) = written {
                tracing::warn!("the phone's door closed, and that could not be written down: {e}");
            }
            self.audit("tervin", "phone door", SHUT);
        }
        said
    }

    fn done(&self, act: Act, login: Option<&str>, now: Timestamp) -> Said<Value> {
        let row = self.open_row(matches!(act, Act::RefuseFinish { .. }))?;
        let host = row.host.clone().ok_or(CLOSED)?;
        let mut desk = self.desk.lock();
        match act {
            Act::PairStart { code } => {
                let pairing = (desk.pairing.as_mut())
                    .filter(|p| stands(p.made, now, CODE_STANDS))
                    .ok_or(
                        "Press Pair a phone on your Mac first. A code is good for two minutes.",
                    )?;
                let typed: String = code.chars().filter(|c| !c.is_whitespace()).collect();
                if typed != pairing.code {
                    pairing.wrong += 1;
                    if pairing.wrong >= MOST_WRONG_CODES {
                        desk.pairing = None;
                        return no(
                            "That was the fifth wrong code, so pairing ended. Press Pair a \
                                   phone on your Mac for a new one.",
                        );
                    }
                    return no("That is not the code on your Mac.");
                }
                desk.pairing = None;
                let challenge = desk.challenge(Purpose::Pair, now)?;
                let user = url64(USER.as_bytes());
                Ok(json!({ "challenge": challenge, "host": host, "user": user }))
            }
            Act::PairFinish { name, made: given } => {
                let challenge = desk.take(&given.client_data, now)?;
                if challenge.purpose != Purpose::Pair {
                    return no(TOO_LATE);
                }
                let passkey = made(&Site(&host), &challenge.text, &given)
                    .map_err(|wrong| format!("Tervin did not take that passkey ({wrong:?})."))?;
                let name = clean_to(&name.replace(['“', '”'], ""), LONGEST_NAME);
                desk.asking = Some(Asking {
                    id: url64(&random()?),
                    name: if name.is_empty() {
                        "Phone".into()
                    } else {
                        name
                    },
                    login: login.map(|l| clean_to(l, LONGEST_PROGRAM)),
                    passkey,
                    host,
                });
                Ok(json!({}))
            }
            Act::SignInStart {} => {
                self.usable(&desk, &row, now)?;
                let challenge = desk.challenge(Purpose::SignIn, now)?;
                Ok(json!({ "challenge": challenge, "host": host }))
            }
            Act::SignInFinish { answer } => {
                let phone = self.usable(&desk, &row, now)?;
                let purpose = self.verified(&mut desk, &host, phone, &answer, now)?;
                if purpose != Purpose::SignIn {
                    return no(TOO_LATE);
                }
                let token = url64(&random()?);
                let count = desk.count;
                desk.session = Some(Session {
                    token: token.clone(),
                    passkey: phone.id.clone(),
                    made: now,
                });
                drop(desk);
                // Only what Settings says of it, so a database that is busy does not stop a sign-in.
                let _ = self.change(|row| {
                    if let Some(now_paired) = row.phone.as_mut().filter(|p| p.id == phone.id) {
                        now_paired.seen_at = Some(now);
                        now_paired.count = count;
                    }
                });
                self.audit(
                    &actor(&phone.name),
                    "phone sign in",
                    "Signed in with its passkey.",
                );
                Ok(json!({ "session": token, "name": phone.name }))
            }
            Act::List { session } => {
                desk.signed_in(&session, self.usable(&desk, &row, now)?, now)?;
                // Its names are in the database, which a refusal must not wait behind.
                drop(desk);
                let waiting = (self.hands()?.waiting)();
                let mut desk = self.desk.lock();
                let rows: Vec<Value> = waiting.iter().map(|w| desk.row(w)).collect();
                desk.requests
                    .retain(|id, _| waiting.iter().any(|w| w.request == *id));
                Ok(json!({ "rows": rows }))
            }
            Act::RefuseStart { session, request } => {
                desk.signed_in(&session, self.usable(&desk, &row, now)?, now)?;
                let id = (desk.requests.iter())
                    .find_map(|(id, n)| (*n == request).then(|| id.clone()))
                    .ok_or("Tervin does not know that request any more. Load the list again.")?;
                let challenge = desk.challenge(Purpose::Refuse(id), now)?;
                Ok(json!({ "challenge": challenge, "host": host }))
            }
            Act::RefuseFinish { session, answer } => {
                let phone = self.usable(&desk, &row, now)?;
                desk.signed_in(&session, phone, now)?;
                let Purpose::Refuse(request) =
                    self.verified(&mut desk, &host, phone, &answer, now)?
                else {
                    return no(TOO_LATE);
                };
                drop(desk);
                let result = (self.hands()?.refuse)(&request, &phone.name);
                Ok(json!({ "result": result }))
            }
        }
    }

    fn hands(&self) -> Said<&Hands> {
        self.hands
            .get()
            .ok_or_else(|| "Tervin is still opening. Try again.".to_string())
    }

    fn usable<'a>(&self, desk: &Desk, row: &'a Row, now: Timestamp) -> Said<&'a Paired> {
        let phone = row.usable(now)?;
        if desk.forgotten.contains(&phone.id) {
            return no(NOT_PAIRED);
        }
        Ok(phone)
    }

    /// What a held challenge was for, once the paired passkey has answered it with the person
    /// verified. One that fails is counted. One for a challenge that is used, late or unknown is
    /// not: it can hold nothing that is right, and a slow person must not close their own door.
    fn verified(
        &self,
        desk: &mut Desk,
        host: &str,
        phone: &Paired,
        answer: &Answer,
        now: Timestamp,
    ) -> Said<Purpose> {
        let challenge = desk.take(&answer.client_data, now)?;
        let read = |text: &str| {
            use base64::Engine;
            base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(text)
                .map_err(|_| NOT_READ.to_string())
        };
        let passkey = Passkey {
            id: read(&phone.id)?,
            key: read(&phone.key)?,
            count: desk.count.max(phone.count),
            syncs: phone.syncs,
        };
        // Signing in, the person picks the passkey. Refusing, the page names the one that signed in.
        let chosen = challenge.purpose == Purpose::SignIn;
        let wrong = match answered(&Site(host), &challenge.text, &passkey, answer, chosen) {
            Ok(count) => {
                desk.count = count;
                return Ok(challenge.purpose);
            }
            Err(wrong) => wrong,
        };
        tracing::info!("a passkey answer from a phone was refused: {wrong:?}");
        desk.wrong
            .retain(|at| stands(*at, now, WRONG_ANSWERS_WITHIN));
        desk.wrong.push(now);
        if desk.wrong.len() < MOST_WRONG_ANSWERS {
            return no("Tervin did not take that answer.");
        }
        desk.shut = true;
        desk.wrong.clear();
        desk.drop_all();
        if let Some(open) = &desk.open {
            open.stop.notify_one();
        }
        no(SHUT)
    }

    // -------------------------------------------------------------------------- the Mac's side

    /// Listen on this Mac alone, at the kept port where there is one. `another` takes a new port
    /// where that one is taken, which is for a press: the person's `tailscale serve` names the old.
    async fn open(self: &Arc<Self>, host: String, another: bool) -> Said<()> {
        self.close().await;
        let kept = self.stored()?.1.port;
        let listener = match (crate::phone_door::bind(kept.unwrap_or(0)).await, kept) {
            (Err(_), Some(_)) if another => crate::phone_door::bind(0).await,
            (found, _) => found,
        };
        let listener = listener.map_err(|e| match kept {
            Some(port) if !another => format!(
                "Port {port} on this Mac could not be opened ({e}). Another program may be using \
                 it. Turn this off and on again for another port, and then run the new line."
            ),
            _ => format!("Tervin could not open a port on this Mac: {e}."),
        })?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let stop = Arc::new(Notify::new());
        let serving = tokio::spawn(crate::phone_door::serve(
            listener,
            Arc::clone(self),
            Arc::clone(&stop),
            LAST_ANSWERS,
        ));
        let mut desk = self.desk.lock();
        desk.shut = false;
        desk.problem = None;
        desk.wrong.clear();
        desk.open = Some(Open {
            port,
            host,
            stop,
            serving,
        });
        Ok(())
    }

    /// Once this returns nothing listens, so the same port can be opened again.
    async fn close(&self) {
        let open = {
            let mut desk = self.desk.lock();
            desk.drop_all();
            desk.open.take()
        };
        if let Some(open) = open {
            open.stop.notify_one();
            let _ = open.serving.await;
        }
    }

    /// Turn it on at `host`, or off.
    pub async fn switch(self: &Arc<Self>, on: Option<(String, String)>) -> Said<()> {
        let _changing = self.changing.lock().await;
        let Some((host, command)) = on else {
            // Closed first, so a row that cannot be written leaves no open port behind.
            self.close().await;
            self.desk.lock().problem = None;
            return self.change(|row| row.on = false).map(drop);
        };
        self.open(host.clone(), true).await?;
        let port = self.port();
        let written = self.change(|row| {
            row.on = true;
            row.shut = false;
            row.port = port;
            row.host = Some(host.clone());
            row.command = Some(command.clone());
        });
        if written.is_err() {
            self.close().await;
        }
        written.map(drop)
    }

    /// At launch, where the switch was left on.
    pub async fn resume(self: &Arc<Self>) {
        let _changing = self.changing.lock().await;
        let Ok((
            _,
            Row {
                on: true,
                host: Some(host),
                ..
            },
        )) = self.stored()
        else {
            return;
        };
        if let Err(why) = self.open(host, false).await {
            tracing::warn!("the phone's door did not open: {why}");
            self.desk.lock().problem = Some(why);
        }
    }

    fn port(&self) -> Option<u16> {
        let desk = self.desk.lock();
        (desk.open.as_ref())
            .filter(|open| !open.serving.is_finished())
            .map(|open| open.port)
    }

    /// Show a code. One phone at a time: a paired one is forgotten first.
    pub fn pair(&self, now: Timestamp) -> Said<()> {
        let row = self.open_row(false)?;
        if self.port().is_none() {
            return no(CLOSED);
        }
        if row.phone.is_some() {
            return no("One phone at a time. Forget the paired phone first.");
        }
        let [a, b, c, d, e, f, g, h, ..] = random()?;
        let eight = [a, b, c, d, e, f, g, h];
        let mut desk = self.desk.lock();
        desk.drop_all();
        desk.pairing = Some(Pairing {
            // Eight digits and five tries: one chance in twenty million.
            code: format!("{:08}", u64::from_be_bytes(eight) % 100_000_000),
            made: now,
            wrong: 0,
        });
        Ok(())
    }

    /// The person's answer to "Is this yours?", about the very phone they were shown.
    pub fn yours(&self, id: &str, yes: bool, now: Timestamp) -> Said<()> {
        let asking = {
            let mut desk = self.desk.lock();
            match desk.asking.take() {
                Some(asking) if asking.id == id => asking,
                other => {
                    desk.asking = other;
                    return no("That phone is no longer waiting to be paired. Pair it again.");
                }
            }
        };
        let who = actor(&asking.name);
        if !yes {
            self.audit(
                "user",
                &format!("phone pair {who}"),
                "Not theirs, so not paired.",
            );
            return Ok(());
        }
        let phone = Paired {
            name: asking.name,
            id: url64(&asking.passkey.id),
            key: url64(&asking.passkey.key),
            count: asking.passkey.count,
            syncs: asking.passkey.syncs,
            host: asking.host,
            paired_at: now,
            seen_at: None,
        };
        let row = self.change(|row| {
            if row.phone.is_none() {
                row.phone = Some(phone.clone());
            }
        })?;
        if row.phone.as_ref() != Some(&phone) {
            return no("Another phone was paired meanwhile. Forget it first.");
        }
        {
            let mut desk = self.desk.lock();
            desk.forgotten.retain(|id| *id != phone.id);
            desk.count = 0;
        }
        self.audit("user", &format!("phone pair {who}"), "Paired for 30 days.");
        Ok(())
    }

    /// End the pairing, at once for a page that is open.
    pub fn forget(&self) -> Said<()> {
        let was = self.stored().ok().and_then(|(_, row)| row.phone);
        {
            let mut desk = self.desk.lock();
            desk.drop_all();
            desk.forgotten
                .extend(was.iter().map(|phone| phone.id.clone()));
        }
        self.change(|row| row.phone = None)
            .map_err(|e| format!("{FORGET_AGAIN} It said: {e}"))?;
        if let Some(phone) = was {
            self.audit(
                "user",
                &format!("phone forget {}", actor(&phone.name)),
                "Forgotten. Its passkey no longer works.",
            );
        }
        Ok(())
    }

    pub fn status(&self, now: Timestamp) -> Said<PhoneStatus> {
        let (_, row) = self.stored()?;
        let port = self.port();
        let desk = self.desk.lock();
        let forgotten = |phone: &Paired| desk.forgotten.contains(&phone.id);
        let line = (row.command.as_ref().zip(port))
            .map(|(command, port)| format!("{command} serve --bg {port}"));
        Ok(PhoneStatus {
            on: row.on && !desk.shut,
            port,
            problem: (desk.shut || row.shut)
                .then(|| SHUT.to_string())
                .or_else(|| desk.problem.clone())
                .or_else(|| {
                    // Another Tervin on this database may hold the port, and this one cannot see.
                    (row.on && port.is_none())
                        .then(|| "Nothing listens in this window's Tervin.".to_string())
                }),
            address: row.host.as_ref().map(|host| format!("https://{host}/")),
            line,
            code: (desk.pairing.as_ref())
                .filter(|p| stands(p.made, now, CODE_STANDS))
                .map(|p| p.code.clone()),
            asking: desk.asking.as_ref().map(|a| Asked {
                id: a.id.clone(),
                name: a.name.clone(),
                login: a.login.clone(),
            }),
            phone: (row.phone.as_ref()).map(|phone| PhoneShown {
                name: phone.name.clone(),
                paired_at: phone.paired_at,
                seen_at: phone.seen_at,
                // Still shown, with its button: what is left is to write the Forget down.
                ended: if forgotten(phone) {
                    Some(FORGET_AGAIN.to_string())
                } else {
                    row.usable(now).err()
                },
            }),
        })
    }
}

impl Desk {
    /// The whole of what a phone is told of one request.
    fn row(&mut self, waiting: &Waiting) -> Value {
        let next = self.threads.len() + 1;
        let thread = *self.threads.entry(waiting.thread.clone()).or_insert(next);
        let request = *(self.requests.entry(waiting.request.clone())).or_insert_with(|| {
            self.numbered += 1;
            self.numbered
        });
        json!({
            "request": request,
            "name": format!("Thread {thread}"),
            "program": waiting.program,
            "kind": waiting.kind,
            "risk": waiting.risk,
            "since": waiting.since,
            "until": waiting.until,
        })
    }
}

// ------------------------------------------------------------------------------ the commands

#[derive(Debug, Serialize)]
pub struct PhoneStatus {
    pub on: bool,
    /// The port that is open now, if one is.
    pub port: Option<u16>,
    pub problem: Option<String>,
    pub address: Option<String>,
    /// The line for the person to run. Tervin never runs it.
    pub line: Option<String>,
    pub code: Option<String>,
    pub asking: Option<Asked>,
    pub phone: Option<PhoneShown>,
}

#[derive(Debug, Serialize)]
pub struct Asked {
    pub id: String,
    pub name: String,
    /// What Tailscale's header said, which is no proof.
    pub login: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PhoneShown {
    pub name: String,
    pub paired_at: Timestamp,
    pub seen_at: Option<Timestamp>,
    /// Why it can no longer sign in.
    pub ended: Option<String>,
}

fn told(why: String) -> CommandError {
    CommandError::new("phone", why)
}

async fn on_the_phone(
    state: &Arc<AppState>,
    f: impl FnOnce(&Phone, Timestamp) -> Said<()> + Send + 'static,
) -> Result<PhoneStatus> {
    let phone = Arc::clone(&state.phone);
    blocking(move || {
        let now = tervin_core::now();
        f(&phone, now).map_err(told)?;
        phone.status(now).map_err(told)
    })
    .await
}

#[tauri::command]
pub async fn phone_status(state: State<'_, Arc<AppState>>) -> Result<PhoneStatus> {
    on_the_phone(&state, |_, _| Ok(())).await
}

/// Open or close the door. Opening asks Tailscale for this Mac's name, and changes nothing there.
#[tauri::command]
pub async fn phone_switch(state: State<'_, Arc<AppState>>, on: bool) -> Result<PhoneStatus> {
    let at = match on {
        true => {
            let mac = blocking(|| session_manager::tailscale::this_mac().map_err(told)).await?;
            Some((mac.name, mac.command))
        }
        false => None,
    };
    state.phone.switch(at).await.map_err(told)?;
    on_the_phone(&state, |_, _| Ok(())).await
}

#[tauri::command]
pub async fn phone_pair(state: State<'_, Arc<AppState>>) -> Result<PhoneStatus> {
    on_the_phone(&state, Phone::pair).await
}

#[tauri::command]
pub async fn phone_pair_answer(
    state: State<'_, Arc<AppState>>,
    id: String,
    yes: bool,
) -> Result<PhoneStatus> {
    on_the_phone(&state, move |phone, now| phone.yours(&id, yes, now)).await
}

#[tauri::command]
pub async fn phone_forget(state: State<'_, Arc<AppState>>) -> Result<PhoneStatus> {
    on_the_phone(&state, |phone, _| phone.forget()).await
}

/// Join it to the window, and open the door where the switch was left on.
pub fn start(state: &Arc<AppState>, app: tauri::AppHandle) {
    use tauri::Emitter;
    let tell = move |request: &RequestId, actor: &str, recorded: bool| {
        let notice = (!recorded).then(|| {
            format!(
                "The {actor} refused a request, and Tervin could not write all of that to the \
                 audit log. The refusal stands."
            )
        });
        let _ = app.emit(
            crate::commands::APPROVAL_RESOLVED_EVENT,
            json!({
                "requestId": request,
                "result": "denied",
                "command": Value::Null,
                "notice": notice,
                "via": actor,
            }),
        );
    };
    state.phone.give(Hands::for_state(state, Box::new(tell)));
    let phone = Arc::clone(&state.phone);
    tauri::async_runtime::spawn(async move { phone.resume().await });
}
