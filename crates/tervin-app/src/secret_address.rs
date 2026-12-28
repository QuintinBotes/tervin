//! A local address that adds a secret, so an agent can use one it is never given (#916, option B of
//! `specs/secrets-by-placeholder-916/design.md`, first version).
//!
//! The person names a secret, one host and two variables on an agent profile, and pastes the value.
//! A profile may have several (#1028), one to a host, and nothing of one serves another. A Thread
//! they start by hand is then given, for each, a stand-in under the secret's name, and the address
//! of a listener on `127.0.0.1`. A `GET` or `HEAD` that holds the stand-in is made again from checked
//! parts, over HTTPS, to that host alone, with the value in `Authorization`.
//!
//! What it does not do is as much the design as what it does: a program running as the person can
//! find another copy of the value, and anything that reads the stand-in can use the address while
//! the launch lasts. `SECURITY.md`, "A secret an agent can use and not see", lists the rest.
//!
//! The value lives in [`Desk`] and nowhere else. No type that holds it can be printed or
//! serialised, and no answer, error, audit row or trace line here is made from it.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::ffi::OsString;
use std::net::Ipv4Addr;
use std::sync::{Arc, OnceLock, Weak};
use std::time::Duration;

use agent_runtime::listed;
use agent_runtime::profile::{AgentProfile, ProfileConfig, SecretAddress};
use agent_runtime::runtime::{AgentSession, LaunchConfig};
use parking_lot::Mutex;
use reqwest::header::{self, HeaderMap, HeaderName, HeaderValue};
use reqwest::{Method, StatusCode, Url};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;
use tervin_core::binaries::LoginVar;
use tervin_core::requests::Feature;
use tervin_core::ThreadId;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use crate::commands::{blocking, execution_identity, CommandError, Result};
use crate::state::AppState;

/// The start of every stand-in, so one met in a file or a log says what it is.
pub const STAND_IN: &str = "tervin-stand-in-";

/// Shorter than any token a service issues. A value of a few characters would also be found in
/// half of all answers, which would then all be withheld.
const SHORTEST_VALUE: usize = 8;

/// A request line and headers. hyper and Node both take about 16 KiB, and a tool's `GET` is under 2.
const LONGEST_HEAD: usize = 16 * 1024;

/// An answer is read whole before any of it is passed on, so it has to fit in memory: the owner's
/// design says 4 MiB.
pub const LONGEST_ANSWER: usize = 4 * 1024 * 1024;

/// How long a caller may take to say what it wants. The only honest one is on this Mac.
const HEAD_WAIT: Duration = Duration::from_secs(10);

/// How long the host has for the whole answer: 4 MiB in this is a line of 0.6 Mbit/s.
const ANSWER_WAIT: Duration = Duration::from_secs(60);

/// Secrets on one profile. Each asks the login shell about two names before every launch, and
/// opens a listener for as long as it lasts.
const MOST_ROUTES: usize = 8;

/// Login shells asked at once. Each runs all of the person's own start-up files.
const SHELLS_AT_ONCE: usize = 4;

/// Requests one address may have open at once. Each can hold [`LONGEST_ANSWER`].
const MOST_AT_ONCE: usize = 8;

/// How long a request made while the agent is still being started waits for that to finish. Nothing
/// is sent before it has: a launch that then fails must have used nothing. Short, because an agent
/// that cannot finish starting without the answer is waiting for itself.
const STARTING_WAIT: Duration = Duration::from_secs(10);

/// How often a listener asks whether its Thread is still there. The question is asked again before
/// each request, so this only bounds how long an idle port stays open.
const LOOK_AGAIN: Duration = Duration::from_secs(1);

/// What a caller's request may add to the one Tervin makes. Everything else is left out: a header
/// Tervin does not know could change what the request means.
const PASSED_ON: [HeaderName; 5] = [
    header::ACCEPT,
    header::ACCEPT_LANGUAGE,
    header::IF_MODIFIED_SINCE,
    header::IF_NONE_MATCH,
    header::USER_AGENT,
];

/// What comes back of the host's headers. `Set-Cookie` is not here: it may be a new credential.
const PASSED_BACK: [&str; 13] = [
    "cache-control",
    "content-disposition",
    "content-type",
    "date",
    "etag",
    "expires",
    "last-modified",
    "link",
    "location",
    "retry-after",
    "x-ratelimit-limit",
    "x-ratelimit-remaining",
    "x-ratelimit-reset",
];

/// Names that pick a model account or a model's address. The owner said "not now" to a model key
/// going through this: it would pass whole conversations through Tervin.
const FOR_A_MODEL: [&str; 7] = [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_BASE_URL",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CONFIG_DIR",
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
];

/// A pasted value. No `Debug`, `Display`, `Clone` or `Serialize`, so it cannot be printed, sent to
/// the window or copied by accident. It is ordinary memory and is not scrubbed.
#[derive(Deserialize)]
#[serde(transparent)]
pub struct Pasted(String);

/// A pasted value that a header can carry.
pub struct Usable(String);

impl Pasted {
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    /// Refused in words that do not repeat what was pasted.
    pub fn usable(self) -> Result<Usable> {
        let no = |why: String| Err(refused(format!("What was pasted was not kept: it {why}.")));
        let value = match tervin_core::binaries::usable_key(self.0.trim().as_bytes()) {
            Ok(value) => value,
            Err(why) => return no(why.into()),
        };
        if value.len() < SHORTEST_VALUE {
            return no(format!("is shorter than {SHORTEST_VALUE} characters"));
        }
        if !value.bytes().all(|b| b.is_ascii_graphic()) {
            return no("holds a space or a character that a header cannot carry".into());
        }
        Ok(Usable(value))
    }
}

/// How a question is put to the login shell: [`tervin_core::binaries::login_env_var`].
pub type Login = fn(&str) -> std::result::Result<LoginVar, String>;

/// The values held now, what each may be used for, and who may use it.
pub struct Desk {
    held: Mutex<OnDesk>,
    /// One change to the profiles or to what is held at a time, each whole. Taken before any
    /// other lock.
    changing: Mutex<()>,
    /// The client every request goes through and the login shell's answer, made at first use.
    through: OnceLock<(reqwest::Client, Login)>,
    store: Arc<block_engine::Store>,
}

#[derive(Default)]
struct OnDesk {
    /// At most one for a profile and a host.
    secrets: Vec<Held>,
    grants: HashMap<ThreadId, Vec<Grant>>,
    /// By profile and host. Kept after a Forget, and until the route itself is gone.
    used: BTreeMap<(String, String), (SecretAddress, LastUse)>,
    /// Launches that may still be given a right. A Stop takes one out, so a launch it overtook is
    /// given none.
    expected: HashSet<ThreadId>,
}

impl OnDesk {
    /// Drop the value of one profile for one host, and every right to it.
    fn forget(&mut self, profile: &str, host: &str) {
        self.secrets.retain(|held| !held.is_for(profile, host));
        for grants in self.grants.values_mut() {
            grants.retain(|grant| !(grant.profile == profile && grant.route.host == host));
        }
    }

    fn grant(&self, thread: &ThreadId, stand_in: &[u8; 32]) -> Option<&Grant> {
        let grant = |g: &&Grant| g.stand_in == *stand_in && g.stands();
        self.grants.get(thread)?.iter().find(grant)
    }

    /// Whether `what` has any value held now written in it.
    fn written_in(&self, what: &impl Serialize) -> Result<bool> {
        for held in &self.secrets {
            if written_out_holds(what, &held.value)? {
                return Ok(true);
            }
        }
        Ok(false)
    }
}

struct Held {
    route: SecretAddress,
    /// What was approved with the paste: this profile, whole, with this route and no other, so that
    /// a second secret on it is no change to the first.
    profile: AgentProfile,
    /// And as it ran then, which the variables it takes from Tervin's environment are part of.
    identity: String,
    value: String,
}

impl Held {
    fn is_for(&self, profile: &str, host: &str) -> bool {
        self.profile.id == profile && self.route.host == host
    }

    fn approves(&self, now: &AgentProfile) -> bool {
        let now_alone = with_this_alone(now, &self.route);
        now.secret_addresses.contains(&self.route)
            && self.profile == now_alone
            && self.identity == execution_identity(&now_alone)
    }
}

fn with_this_alone(profile: &AgentProfile, route: &SecretAddress) -> AgentProfile {
    AgentProfile {
        secret_addresses: vec![route.clone()],
        ..profile.clone()
    }
}

/// What a secret was last asked for, since Tervin opened: never the path or the query.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LastUse {
    pub at: tervin_core::Timestamp,
    pub thread: ThreadId,
    pub method: String,
    /// `None` until the site has answered.
    pub outcome: Option<String>,
}

/// One launch's right to use one secret.
struct Grant {
    profile: String,
    /// The digest of the stand-in, which itself is kept nowhere.
    stand_in: [u8; 32],
    route: SecretAddress,
    /// The session, once the launch has finished: nothing is sent before. Weak, so a Thread that
    /// is taken out ends this too.
    session: Option<Weak<dyn AgentSession>>,
    serving: tokio::task::AbortHandle,
}

impl Grant {
    /// Not over. By the process and not by whether another prompt is taken: between two turns of
    /// `codex exec` there is no agent, and nothing that may use this.
    fn stands(&self) -> bool {
        match &self.session {
            None => true,
            Some(session) => session.upgrade().is_some_and(|s| s.is_running()),
        }
    }
}

impl Drop for Grant {
    /// The listener goes and every connection it took with it.
    fn drop(&mut self) {
        self.serving.abort();
    }
}

/// What the window draws of one secret, that of `profile` for `host`: never the value.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SecretAddressState {
    pub profile: String,
    pub host: String,
    /// Whether a value is held now.
    pub held: bool,
    /// How many Threads can use it now.
    pub threads: usize,
    pub last: Option<LastUse>,
}

/// The one client: this host alone, so no redirect and no proxy; sent once, so no retry and no
/// connection kept to be tried again; nothing unpacked, so what is read is what was sent.
pub fn client() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .retry(reqwest::retry::never())
        .http1_only()
        .pool_max_idle_per_host(0)
        .no_gzip()
        .no_brotli()
        .no_deflate()
        .no_zstd()
        .referer(false)
        .connect_timeout(ANSWER_WAIT / 6)
        .timeout(ANSWER_WAIT)
}

impl Desk {
    pub fn new(store: Arc<block_engine::Store>) -> Self {
        Self {
            held: Mutex::default(),
            changing: Mutex::default(),
            through: OnceLock::new(),
            store,
        }
    }

    /// Before its first use: a client that trusts a test's own certificate, and a login shell that
    /// answers without starting one. Nothing in the app calls this.
    #[doc(hidden)]
    pub fn through(&self, client: reqwest::Client, login: Login) {
        assert!(self.through.set((client, login)).is_ok(), "already in use");
    }

    fn login(&self) -> Result<Login> {
        Ok(self.reach()?.1)
    }

    fn reach(&self) -> Result<&(reqwest::Client, Login)> {
        let no = || refused("Tervin could not set up HTTPS, so nothing was started.");
        if self.through.get().is_none() {
            let client = client().build().map_err(|_| no())?;
            let _ = self
                .through
                .set((client, tervin_core::binaries::login_env_var));
        }
        self.through.get().ok_or_else(no)
    }

    /// Each secret that is held or was used.
    pub fn state(&self) -> Vec<SecretAddressState> {
        let desk = self.held.lock();
        let held = |held: &Held| (held.profile.id.clone(), held.route.host.clone());
        let all: BTreeSet<_> = (desk.secrets.iter().map(held))
            .chain(desk.used.keys().cloned())
            .collect();
        let usable = |g: &Grant| g.session.is_some() && g.stands();
        all.into_iter()
            .map(|(profile, host)| SecretAddressState {
                held: desk.secrets.iter().any(|h| h.is_for(&profile, &host)),
                threads: (desk.grants.values().flatten())
                    .filter(|g| g.profile == profile && g.route.host == host && usable(g))
                    .count(),
                last: (desk.used.get(&(profile.clone(), host.clone())))
                    .map(|(_, last)| last.clone()),
                profile,
                host,
            })
            .collect()
    }

    /// Hold `value` for `route` of `profile` as it is now. What was held for that host before goes,
    /// and every right to it.
    pub fn hold(&self, profile: &AgentProfile, route: &SecretAddress, value: Usable) {
        let mut desk = self.held.lock();
        desk.forget(&profile.id, &route.host);
        let profile = with_this_alone(profile, route);
        desk.secrets.push(Held {
            identity: execution_identity(&profile),
            route: route.clone(),
            profile,
            value: value.0,
        });
    }

    /// Drop a value and every right to it. A request already sent cannot be called back.
    pub fn forget(&self, profile: &str, host: &str) {
        self.held.lock().forget(profile, host);
    }

    /// Held by whoever replaces the profiles or what is held, from what it read to what it wrote.
    pub fn changing(&self) -> parking_lot::MutexGuard<'_, ()> {
        self.changing.lock()
    }

    /// Forget each value whose profile is no longer exactly the one it was pasted for. Called
    /// before `profiles` are in force, so no launch sees them with the value still held.
    pub fn keep_if_unchanged(&self, profiles: &ProfileConfig) {
        let mut desk = self.held.lock();
        let same = |held: &&Held| {
            profiles
                .get(&held.profile.id)
                .is_some_and(|now| held.approves(now))
        };
        let gone: Vec<_> = (desk.secrets.iter().filter(|held| !same(held)))
            .map(|held| (held.profile.id.clone(), held.route.host.clone()))
            .collect();
        for (profile, host) in gone {
            desk.forget(&profile, &host);
        }
        // One use is not said of another secret that took its place.
        desk.used.retain(|(profile, _), (route, _)| {
            let now = profiles.get(profile);
            now.is_some_and(|now| now.secret_addresses.contains(route))
        });
    }

    /// A launch the person has just asked for, which [`Desk::issue`] may give a right unless a
    /// Stop comes first.
    pub fn expect(&self, thread: &ThreadId) {
        self.held.lock().expected.insert(thread.clone());
    }

    /// End a Thread's right to every secret, on connections already open too, and that of a launch
    /// of it still on its way.
    pub fn end(&self, thread: &ThreadId) {
        let mut desk = self.held.lock();
        desk.grants.remove(thread);
        desk.expected.remove(thread);
    }

    /// Refuse what the person asked for if it holds a value, before any of it is written down.
    pub fn refuse_copy_in(&self, profile: &AgentProfile, asked: &impl Serialize) -> Result<()> {
        let desk = self.held.lock();
        // Any value, not only this profile's: a Thread with one secret is not to be handed another.
        match !profile.secret_addresses.is_empty() && desk.written_in(asked)? {
            true => Err(in_text()),
            false => Ok(()),
        }
    }

    /// From here the right can be used, and lasts as long as `session` does.
    pub fn attach(&self, thread: &ThreadId, session: &Arc<dyn AgentSession>) {
        for grant in self
            .held
            .lock()
            .grants
            .get_mut(thread)
            .into_iter()
            .flatten()
        {
            grant.session = Some(Arc::downgrade(session));
        }
    }

    /// Give this launch a stand-in and an address for each of its profile's secrets, or refuse it.
    /// Nothing for a profile with none. Called just before the adapter starts, with the config it is
    /// started with, so what was approved is compared with what will run.
    pub async fn issue(
        self: &Arc<Self>,
        profile: &AgentProfile,
        config: &mut LaunchConfig,
    ) -> Result<()> {
        let thread = config.thread_id.clone();
        self.held.lock().grants.remove(&thread);
        let routes = &profile.secret_addresses;
        if routes.is_empty() {
            return Ok(());
        }
        checked(profile)?;
        if config.isolation != tervin_core::Isolation::Worktree || config.container.is_some() {
            return Err(elsewhere(profile));
        }
        let names: Vec<String> = routes
            .iter()
            .flat_map(|route| [route.name.clone(), route.address_env.clone()])
            .collect();
        let login = self.login()?;
        // Login shells, two for each secret: seconds, and they block.
        blocking(move || {
            for some in names.chunks(SHELLS_AT_ONCE) {
                std::thread::scope(|scope| {
                    let asked: Vec<_> = some
                        .iter()
                        .map(|name| scope.spawn(move || no_copy_of_its_own(name, login)))
                        .collect();
                    asked.into_iter().try_for_each(|answer| {
                        let died = |_| Err(refused("Tervin could not ask your login shell."));
                        answer.join().unwrap_or_else(died)
                    })
                })?;
            }
            Ok(())
        })
        .await?;

        let mut opened = Vec::new();
        for route in routes {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
                .await
                .map_err(|e| refused(format!("Tervin could not open a local address: {e}.")))?;
            let port = listener
                .local_addr()
                .map_err(|e| refused(format!("Tervin could not open a local address: {e}.")))?
                .port();
            let mut random = [0u8; 32];
            getrandom::fill(&mut random)
                .map_err(|_| refused("The system gave no randomness for a stand-in."))?;
            let digits: String = random.iter().map(|b| format!("{b:02x}")).collect();
            opened.push((route, listener, port, format!("{STAND_IN}{digits}")));
        }

        let mut desk = self.held.lock();
        for route in routes {
            let held = desk
                .secrets
                .iter()
                .find(|held| held.is_for(&profile.id, &route.host))
                .ok_or_else(|| {
                    CommandError::new(
                        "secret_address_empty",
                        format!(
                            "Profile `{}` uses {} for {} by a local address, and Tervin holds no \
                             value for it. Paste it in Settings, Agents, or remove it there, then \
                             start the Thread again.",
                            profile.name, route.name, route.host
                        ),
                    )
                })?;
            if !held.approves(profile) || held.route != *route {
                return Err(refused(format!(
                    "Profile `{}` changed after the value for {} was pasted, so the Thread was not \
                     started. Read the profile in Settings, Agents, then paste the value again.",
                    profile.name, route.name
                )));
            }
        }
        // Every value held, another profile's too: a Thread with one secret is not handed another.
        for held in &desk.secrets {
            no_copy_of_the_value(&held.value, config)?;
        }
        if !desk.expected.remove(&thread) {
            return Err(refused(
                "The Thread was stopped while it was being started, so it was not started.",
            ));
        }
        let mut grants = Vec::new();
        for (route, listener, port, stand_in) in opened {
            let digest: [u8; 32] = Sha256::digest(stand_in.as_bytes()).into();
            let serving = tokio::spawn(serve(
                Arc::clone(self),
                thread.clone(),
                digest,
                listener,
                port,
            ))
            .abort_handle();
            config.env.extend([
                (route.name.clone(), stand_in),
                (
                    route.address_env.clone(),
                    format!("http://{}:{port}", Ipv4Addr::LOCALHOST),
                ),
            ]);
            grants.push(Grant {
                profile: profile.id.clone(),
                stand_in: digest,
                route: route.clone(),
                session: None,
                serving,
            });
        }
        desk.grants.insert(thread, grants);
        Ok(())
    }

    /// The route, if `thread` still holds the right this stand-in stands for, and whether its
    /// launch has finished.
    fn standing(&self, thread: &ThreadId, stand_in: &[u8; 32]) -> Option<(SecretAddress, bool)> {
        let desk = self.held.lock();
        let grant = desk.grant(thread, stand_in)?;
        Some((grant.route.clone(), grant.session.is_some()))
    }

    /// The route, once the launch has finished.
    async fn started(
        &self,
        thread: &ThreadId,
        stand_in: &[u8; 32],
    ) -> std::result::Result<SecretAddress, (StatusCode, &'static str)> {
        let waited = tokio::time::Instant::now();
        loop {
            match self.standing(thread, stand_in).ok_or(NOT_YOURS)? {
                (route, true) => return Ok(route),
                _ if waited.elapsed() > STARTING_WAIT => {
                    return Err((
                        StatusCode::SERVICE_UNAVAILABLE,
                        "the agent is still starting. Nothing was sent.",
                    ))
                }
                _ => tokio::time::sleep(Duration::from_millis(50)).await,
            }
        }
    }

    /// The header that carries the value, for one request, if the right to it still stands. Puts
    /// `used` down as the last use of that secret, whose profile and host it answers with.
    fn spend(
        &self,
        thread: &ThreadId,
        stand_in: &[u8; 32],
        used: &LastUse,
    ) -> Option<(HeaderValue, (String, String))> {
        let mut desk = self.held.lock();
        let grant = (desk.grant(thread, stand_in)).filter(|grant| grant.session.is_some())?;
        // The one pasted for this very route: no other secret can go where this request goes.
        let ours = |held: &&Held| held.profile.id == grant.profile && held.route == grant.route;
        let value = &desk.secrets.iter().find(ours)?.value;
        let mut header = HeaderValue::from_str(&format!("Bearer {value}")).ok()?;
        header.set_sensitive(true);
        let key = (grant.profile.clone(), grant.route.host.clone());
        let route = grant.route.clone();
        desk.used.insert(key.clone(), (route, used.clone()));
        Some((header, key))
    }

    /// Whether an answer has any value held now in it, another site's and another profile's too.
    fn gives_away(&self, reply: &Reply) -> bool {
        let desk = self.held.lock();
        desk.secrets.iter().any(|held| {
            let value = held.value.as_bytes();
            holds(&reply.body, value)
                || (reply.headers.values()).any(|header| holds(header.as_bytes(), value))
        })
    }

    /// How the use `began` ended, unless the secret was removed or used again since.
    fn ended(&self, key: &(String, String), began: &LastUse, outcome: &str) {
        if let Some((_, last)) = self.held.lock().used.get_mut(key) {
            if last == began {
                last.outcome = Some(outcome.to_string());
            }
        }
    }

    /// One audit row about one request: the name, the host and the method, never the path or the
    /// query, which can hold a secret of their own.
    async fn record(
        &self,
        thread: &ThreadId,
        action: &str,
        phase: &'static str,
        outcome: Option<String>,
    ) -> bool {
        let (store, thread, action) = (self.store.clone(), thread.clone(), action.to_string());
        let written = blocking(move || {
            Ok(store.append_audit(
                Some(&thread),
                "agent",
                &action,
                phase,
                None,
                Some("tervin"),
                None,
                None,
                outcome.as_deref(),
            )?)
        })
        .await;
        if let Err(e) = &written {
            tracing::warn!(
                "a secret address's audit row was not written: {}",
                e.message
            );
        }
        written.is_ok()
    }
}

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("secret_address", why)
}

fn elsewhere(profile: &AgentProfile) -> CommandError {
    refused(format!(
        "Profile `{}` uses a secret by a local address, and only a Thread you start yourself in \
         the composer, or resume, may do that. It was not started without the secret. Use another \
         profile here.",
        profile.name
    ))
}

/// Refuse a profile with a route wherever a launch is not one the person starts by hand.
pub fn refuse_elsewhere(profile: &AgentProfile) -> Result<()> {
    match profile.secret_addresses.is_empty() {
        false => Err(elsewhere(profile)),
        true => Ok(()),
    }
}

// ------------------------------------------------------------------ what may be set up

/// Refuse a profile whose secrets Tervin cannot keep apart, or send where they are meant to go.
fn checked(profile: &AgentProfile) -> Result<()> {
    crate::holds::refuse_secret(profile)?;
    if profile.endpoint.is_some() || profile.binary.trim().is_empty() {
        return Err(refused(format!(
            "`{}` starts no program, so there is nothing to give an address to.",
            profile.name
        )));
    }
    let routes = &profile.secret_addresses;
    if routes.len() > MOST_ROUTES {
        return Err(refused(format!(
            "A profile can have at most {MOST_ROUTES} secrets by a local address."
        )));
    }
    for (at, route) in routes.iter().enumerate() {
        one_checked(profile, route)?;
        for other in &routes[..at] {
            if other.host == route.host {
                return Err(refused(format!(
                    "Profile `{}` already has a secret for {}. One profile has one secret for a \
                     site: remove that one first, or give another profile this one.",
                    profile.name, route.host
                )));
            }
            let taken = [&other.name, &other.address_env];
            if [&route.name, &route.address_env]
                .iter()
                .any(|n| taken.contains(n))
            {
                return Err(refused(format!(
                    "Two secrets of profile `{}` use the same variable name. Give each its own.",
                    profile.name
                )));
            }
        }
    }
    Ok(())
}

fn one_checked(profile: &AgentProfile, route: &SecretAddress) -> Result<()> {
    // Capitals only, which most tokens are not. What failed is never repeated: it may be the value.
    let is_name = |name: &str| {
        name.len() <= 64
            && name.starts_with(|c: char| c.is_ascii_uppercase())
            && name
                .bytes()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
    };
    if !is_name(&route.name) || !is_name(&route.address_env) || route.name == route.address_env {
        return Err(refused(
            "Give two different variable names in capitals, such as EXAMPLE_TOKEN and EXAMPLE_URL.",
        ));
    }
    for name in [&route.name, &route.address_env] {
        if FOR_A_MODEL.contains(&name.as_str()) {
            return Err(refused(format!(
                "{name} is for an agent's own model, which Tervin does not pass through a local \
                 address. Name a secret the agent's tools use."
            )));
        }
        if profile.env.contains_key(name) || profile.secrets_from_env.contains(name) {
            return Err(refused(format!(
                "Profile `{}` already sets {name}, so the agent would have two. Take it out of \
                 the profile first.",
                profile.name
            )));
        }
    }
    let host = &route.host;
    let plain = host
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'.');
    let labels = host.contains('.') && host.split('.').all(|label| !label.is_empty());
    let same = site(host).is_some_and(|url| {
        url.host_str() == Some(host) && url.domain().is_some() && url.path() == "/"
    });
    if !(plain && labels && same) {
        return Err(refused(
            "Give one host by its name, in small letters, such as api.example.com: no https://, no \
             port, no path and no number address.",
        ));
    }
    Ok(())
}

fn site(host: &str) -> Option<Url> {
    Url::parse(&format!("https://{host}/")).ok()
}

/// Refuse a name that already has a value where the agent could read it. Asked of Tervin's own
/// environment, which the agent inherits, and of the login shell, which it can start.
fn no_copy_of_its_own(name: &str, login: Login) -> Result<()> {
    let set_in = if std::env::var_os(name).is_some() {
        "the environment Tervin was started in"
    } else {
        match login(name) {
            Ok(LoginVar::Unset) => return Ok(()),
            Ok(LoginVar::Set(_) | LoginVar::Unusable(_)) => "your login shell",
            // The reason is Tervin's own words about the shell, and names no value.
            Err(why) => {
                return Err(refused(format!(
                    "Tervin could not check whether {name} is set in your login shell, so the \
                     Thread was not started: it {why}"
                )))
            }
        }
    };
    Err(refused(format!(
        "{name} is also set in {set_in}, where the agent can read it, so the Thread was not \
         started. Take it out there, or give the secret another name."
    )))
}

/// Refuse a launch that would hand the agent the value itself: in a variable of any name, an
/// argument or the prompt. A copy in a file is not looked for.
fn no_copy_of_the_value(value: &str, config: &LaunchConfig) -> Result<()> {
    let mut env: BTreeMap<OsString, OsString> = std::env::vars_os().collect();
    for (name, set) in &config.env {
        if set.is_empty() {
            env.remove(OsString::from(name).as_os_str());
        } else {
            env.insert(name.into(), set.into());
        }
    }
    let holds = |text: &OsString| holds(text.as_encoded_bytes(), value.as_bytes());
    if let Some((name, _)) = env.iter().find(|(_, set)| holds(set)) {
        return Err(refused(format!(
            "The variable {} holds the value you pasted, and the agent would be given it, so the \
             Thread was not started. Take it out, then start the Thread again.",
            name.to_string_lossy()
        )));
    }
    // Everything the adapter is handed, as text: arguments, the prompt and what is attached.
    match written_out_holds(config, value)? {
        true => Err(in_text()),
        false => Ok(()),
    }
}

fn in_text() -> CommandError {
    refused(
        "The profile's arguments, the prompt or an attachment holds the value you pasted, so \
         the Thread was not started. Take it out, then start the Thread again.",
    )
}

fn written_out_holds(what: &impl Serialize, value: &str) -> Result<bool> {
    let escaped = serde_json::to_string(value).unwrap_or_default();
    let written = serde_json::to_string(what)
        .map_err(|_| refused("Tervin could not check whether the value is written there."))?;
    Ok(written.contains(escaped.trim_matches('"')))
}

fn holds(text: &[u8], value: &[u8]) -> bool {
    text.windows(value.len()).any(|part| part == value)
}

// ------------------------------------------------------------------ the local address

/// What is said back to the caller. Never made from the value, an address or a header.
struct Reply {
    status: StatusCode,
    headers: HeaderMap,
    body: Vec<u8>,
    /// What a `HEAD` says the body would have been, which is all it says of one.
    length: Option<usize>,
}

type Said = std::result::Result<Reply, (StatusCode, &'static str)>;

/// Take callers until the right ends. Dropped by [`Grant`], and every open connection with it.
async fn serve(
    desk: Arc<Desk>,
    thread: ThreadId,
    stand_in: [u8; 32],
    listener: TcpListener,
    port: u16,
) {
    let mut calls = tokio::task::JoinSet::new();
    let mut look = tokio::time::interval(LOOK_AGAIN);
    // The launch puts the right down just after it starts this.
    look.tick().await;
    loop {
        tokio::select! {
            caller = listener.accept(), if calls.len() < MOST_AT_ONCE => match caller {
                Ok((caller, _)) => {
                    calls.spawn(answer(Arc::clone(&desk), thread.clone(), stand_in, port, caller));
                }
                // That caller went, or this process is out of descriptors: neither is the next's.
                Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
            },
            Some(_) = calls.join_next(), if !calls.is_empty() => {}
            _ = look.tick() => {
                if desk.standing(&thread, &stand_in).is_none() {
                    return;
                }
            }
        }
    }
}

/// One request on one connection, so nothing that follows it can be read as another.
async fn answer(
    desk: Arc<Desk>,
    thread: ThreadId,
    stand_in: [u8; 32],
    port: u16,
    mut caller: TcpStream,
) {
    let head = match tokio::time::timeout(HEAD_WAIT, read_head(&mut caller)).await {
        Ok(Some(head)) => head,
        Ok(None) | Err(_) => return,
    };
    let said = match ask(&head, port, &stand_in) {
        Ok(ask) => pass(&desk, &thread, &stand_in, ask).await,
        Err(no) => Err(no),
    };
    let reply = said.unwrap_or_else(|(status, why)| {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("text/plain; charset=utf-8"),
        );
        Reply {
            status,
            headers,
            body: format!("Tervin: {why}\n").into_bytes(),
            length: None,
        }
    });
    let _ = tokio::time::timeout(ANSWER_WAIT, async {
        caller.write_all(&written(&reply, &head)).await?;
        caller.shutdown().await?;
        // A body that was refused is still on its way, and closing over it would reset the
        // connection before the caller read why.
        let mut rest = [0u8; 1024];
        for _ in 0..64 {
            if caller.read(&mut rest).await? == 0 {
                break;
            }
        }
        std::io::Result::Ok(())
    })
    .await;
}

fn written(reply: &Reply, head: &[u8]) -> Vec<u8> {
    let mut out = format!("HTTP/1.1 {}\r\n", reply.status).into_bytes();
    for (name, value) in &reply.headers {
        out.extend_from_slice(name.as_str().as_bytes());
        out.extend_from_slice(b": ");
        out.extend_from_slice(value.as_bytes());
        out.extend_from_slice(b"\r\n");
    }
    let bodiless = matches!(
        reply.status,
        StatusCode::NO_CONTENT | StatusCode::NOT_MODIFIED
    );
    if !bodiless {
        let length = reply.length.unwrap_or(reply.body.len());
        out.extend_from_slice(format!("content-length: {length}\r\n").as_bytes());
    }
    out.extend_from_slice(b"connection: close\r\n\r\n");
    if !bodiless && !head.starts_with(b"HEAD ") {
        out.extend_from_slice(&reply.body);
    }
    out
}

/// Up to [`LONGEST_HEAD`], and whatever arrived with it, which [`ask`] refuses.
async fn read_head(caller: &mut TcpStream) -> Option<Vec<u8>> {
    let mut head = Vec::new();
    loop {
        if caller.read_buf(&mut head).await.ok()? == 0 {
            return None;
        }
        if holds(&head, b"\r\n\r\n") || head.len() > LONGEST_HEAD {
            return Some(head);
        }
    }
}

/// What a caller asked for, checked. No part of the request is copied across but these.
#[derive(Debug)]
struct Ask {
    method: Method,
    path: String,
    query: Option<String>,
    headers: HeaderMap,
}

const NOT_YOURS: (StatusCode, &str) = (
    StatusCode::UNAUTHORIZED,
    "this address needs the stand-in of a Thread that is running, as a bearer. Nothing was sent.",
);

fn ask(
    bytes: &[u8],
    port: u16,
    stand_in: &[u8; 32],
) -> std::result::Result<Ask, (StatusCode, &'static str)> {
    let bad = |why| Err((StatusCode::BAD_REQUEST, why));
    let mut headers = [httparse::EMPTY_HEADER; 64];
    let mut request = httparse::Request::new(&mut headers);
    let read = match request.parse(bytes) {
        Ok(httparse::Status::Complete(read)) if read <= LONGEST_HEAD => read,
        _ => return bad("this is not a request it can read. Nothing was sent."),
    };
    let all = |name: &str| -> Vec<&[u8]> {
        request
            .headers
            .iter()
            .filter(|h| h.name.eq_ignore_ascii_case(name))
            .map(|h| h.value)
            .collect()
    };

    // First, so a caller without the right learns nothing else.
    let presented = match all("authorization")[..] {
        [] => return Err(NOT_YOURS),
        [one] => one,
        _ => return bad("a request has one Authorization. Nothing was sent."),
    };
    let token = presented
        .split_at_checked(7)
        .filter(|(scheme, _)| scheme.eq_ignore_ascii_case(b"bearer "))
        .map(|(_, token)| token);
    // By digest, so the time a wrong one takes says nothing about the right one.
    if token.is_none_or(|token| Sha256::digest(token)[..] != stand_in[..]) {
        return Err(NOT_YOURS);
    }

    let method = match request.method {
        Some("GET") => Method::GET,
        Some("HEAD") => Method::HEAD,
        _ => {
            return Err((
                StatusCode::METHOD_NOT_ALLOWED,
                "only GET and HEAD are allowed. Nothing was sent.",
            ))
        }
    };
    let here = format!("{}:{port}", Ipv4Addr::LOCALHOST);
    if request.version != Some(1) || all("host")[..] != [here.as_bytes()] {
        return bad("the Host has to be this address, over HTTP/1.1. Nothing was sent.");
    }
    let has_body = bytes.len() > read
        || !all("transfer-encoding").is_empty()
        || !all("expect").is_empty()
        || all("content-length").iter().any(|length| *length != b"0");
    if has_body {
        return bad("a request may have no body. Nothing was sent.");
    }
    let means_something_else = |name: &str| {
        let name = name.to_ascii_lowercase();
        // `X-HTTP-Method-Override` and its spellings.
        name == "upgrade" || name.contains("method")
    };
    if request.headers.iter().any(|h| means_something_else(h.name)) {
        return bad("a header that changes what a request means is refused. Nothing was sent.");
    }

    let target = request.path.unwrap_or_default();
    let plain = target
        .bytes()
        .all(|b| b.is_ascii_graphic() && b != b'\\' && b != b'#');
    if !target.starts_with('/') || target.starts_with("//") || !plain {
        return bad(
            "give a path that starts with one `/`, and no other address. Nothing was sent.",
        );
    }
    let (path, query) = match target.split_once('?') {
        Some((path, query)) => (path, Some(query.to_string())),
        None => (target, None),
    };
    let mut passed = HeaderMap::new();
    for name in PASSED_ON {
        if let [one] = all(name.as_str())[..] {
            if let Ok(value) = HeaderValue::from_bytes(one) {
                passed.insert(name, value);
            }
        }
    }
    Ok(Ask {
        method,
        path: path.to_string(),
        query,
        headers: passed,
    })
}

/// The approved address with `path` and `query` set on it. Never joined to it: joining
/// `//other.example/x` would change the host.
fn target(host: &str, path: &str, query: Option<&str>) -> Option<Url> {
    let approved = site(host)?;
    let mut url = approved.clone();
    url.set_path(path);
    url.set_query(query);
    let whose = |url: &Url| (url.username().is_empty(), url.password().is_none());
    (url.origin() == approved.origin() && whose(&url) == (true, true)).then_some(url)
}

const WITHHELD: (StatusCode, &str) = (
    StatusCode::BAD_GATEWAY,
    "the answer held the secret itself, so it was withheld.",
);

const ENDED: (StatusCode, &str) = (
    StatusCode::UNAUTHORIZED,
    "the Thread's right to this ended while the site was answering.",
);

async fn pass(desk: &Arc<Desk>, thread: &ThreadId, stand_in: &[u8; 32], ask: Ask) -> Said {
    let route = desk.started(thread, stand_in).await?;
    // On its own, because a right that ends drops the caller's connection and this with it: what
    // was sent by then still gets its second audit row.
    let (desk, thread, stand_in) = (Arc::clone(desk), thread.clone(), *stand_in);
    tokio::spawn(async move { recorded(&desk, &thread, &stand_in, route, ask).await })
        .await
        .unwrap_or(Err(ENDED))
}

async fn recorded(
    desk: &Desk,
    thread: &ThreadId,
    stand_in: &[u8; 32],
    route: SecretAddress,
    ask: Ask,
) -> Said {
    let url = target(&route.host, &ask.path, ask.query.as_deref()).ok_or((
        StatusCode::BAD_REQUEST,
        "that path would change the address. Nothing was sent.",
    ))?;
    let (client, _) = desk.reach().map_err(|_| {
        (
            StatusCode::BAD_GATEWAY,
            "HTTPS could not be set up. Nothing was sent.",
        )
    })?;
    let action = format!(
        "secret address: {} {} with {}",
        ask.method, route.host, route.name
    );
    if !desk.record(thread, &action, "requested", None).await {
        return Err((
            StatusCode::SERVICE_UNAVAILABLE,
            "this could not be written to the audit log, so nothing was sent.",
        ));
    }
    let used = LastUse {
        at: tervin_core::now(),
        thread: thread.clone(),
        method: ask.method.to_string(),
        outcome: None,
    };
    // The last thing before it goes: nothing waits between this and the send.
    let mut key = None;
    let said = match desk.spend(thread, stand_in, &used) {
        None => Err(NOT_YOURS),
        Some((auth, spent)) => {
            key = Some(spent);
            let said = match send(client, url, ask, auth).await {
                Ok(reply) if desk.gives_away(&reply) => Err(WITHHELD),
                said => said,
            };
            // Stopped or forgotten while the site was answering.
            match desk.standing(thread, stand_in) {
                Some(_) => said,
                None => Err(ENDED),
            }
        }
    };
    let outcome = match &said {
        Ok(reply) => format!("HTTP {}", reply.status.as_u16()),
        Err((_, why)) => format!("Not passed on: {why}"),
    };
    if let Some(key) = key {
        desk.ended(&key, &used, &outcome);
    }
    desk.record(thread, &action, "completed", Some(outcome))
        .await;
    desk.standing(thread, stand_in).ok_or(ENDED)?;
    said
}

/// One request, sent once, and its whole answer read and looked at before any of it is passed on.
async fn send(client: &reqwest::Client, url: Url, ask: Ask, auth: HeaderValue) -> Said {
    let no = |why| Err((StatusCode::BAD_GATEWAY, why));
    let value = auth.as_bytes()["Bearer ".len()..].to_vec();
    let is_head = ask.method == Method::HEAD;
    let request = client
        .request(ask.method, url.clone())
        .headers(ask.headers)
        .header(header::ACCEPT_ENCODING, "identity")
        .header(header::AUTHORIZATION, auth);
    let sent = listed::send(Feature::SecretAddress, request).await;
    // Tervin's own words: the client's error names the address, path and query included.
    let mut answer =
        match sent {
            Ok(answer) => answer,
            Err(e) if e.is_timeout() => return no("the host gave no answer in time."),
            Err(e) if e.is_connect() => return no(
                "the host could not be reached, or its certificate was not accepted. Tervin uses \
                 no proxy here, so a network that needs one does not work.",
            ),
            Err(_) => return no("the connection to the host ended with no answer."),
        };
    let headers = answer.headers();
    if headers
        .iter()
        .any(|(name, set)| holds(name.as_str().as_bytes(), &value) || holds(set.as_bytes(), &value))
    {
        return Err(WITHHELD);
    }
    if answer.status().is_informational() {
        return no("the host answered with something that is not an answer to a request.");
    }
    if headers
        .get_all(header::CONTENT_ENCODING)
        .iter()
        .any(|how| !how.as_bytes().eq_ignore_ascii_case(b"identity"))
    {
        return no("the host sent a compressed answer, which Tervin cannot look through.");
    }
    let stays = |to: &HeaderValue| {
        let to = to.to_str().ok().and_then(|to| url.join(to).ok());
        to.is_some_and(|to| to.origin() == url.origin())
    };
    if !headers.get_all(header::LOCATION).iter().all(stays) {
        return no(
            "the host sent the request on to another address, which Tervin does not follow.",
        );
    }
    let mut reply = Reply {
        status: answer.status(),
        headers: HeaderMap::new(),
        body: Vec::new(),
        length: is_head
            .then(|| {
                headers
                    .get(header::CONTENT_LENGTH)?
                    .to_str()
                    .ok()?
                    .parse()
                    .ok()
            })
            .flatten(),
    };
    for name in PASSED_BACK {
        let name = HeaderName::from_static(name);
        for value in headers.get_all(&name) {
            reply.headers.append(name.clone(), value.clone());
        }
    }
    loop {
        match listed::chunk(&mut answer).await {
            Ok(Some(chunk)) if reply.body.len() + chunk.len() > LONGEST_ANSWER => {
                return no("the answer is longer than 4 MiB, so none of it was passed on.")
            }
            Ok(Some(chunk)) => reply.body.extend_from_slice(&chunk),
            Ok(None) => break,
            Err(_) => return no("the host's answer was cut off, so none of it was passed on."),
        }
    }
    if holds(&reply.body, &value) {
        return Err(WITHHELD);
    }
    Ok(reply)
}

// ------------------------------------------------------------------ the window's commands

/// `profiles` with `change` made to the secrets of the profile named.
fn with_routes(
    profiles: &ProfileConfig,
    profile_id: &str,
    change: impl FnOnce(&mut Vec<SecretAddress>),
) -> Result<(ProfileConfig, AgentProfile)> {
    let mut next = profiles.clone();
    let profile = next
        .profiles
        .iter_mut()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| refused("That profile is no longer in Settings."))?;
    change(&mut profile.secret_addresses);
    let profile = profile.clone();
    Ok((next, profile))
}

/// `profiles` with `route` among the secrets of the profile named, where it may be.
pub fn with_route(
    profiles: &ProfileConfig,
    profile_id: &str,
    route: &SecretAddress,
) -> Result<(ProfileConfig, AgentProfile)> {
    let (next, profile) = with_routes(profiles, profile_id, |routes| {
        // The same one again is a value pasted anew.
        if !routes.contains(route) {
            routes.push(route.clone());
        }
    })?;
    checked(&profile)?;
    Ok((next, profile))
}

/// What a save is told where it was made from profiles that are no longer the ones in force.
pub fn profiles_changed() -> CommandError {
    CommandError::new(
        "profiles_changed",
        "Nothing was saved: the agent profiles changed since they were shown here, in agents.toml or \
         in another window. Tervin reads them again. Look at them, then make your change again.",
    )
}

/// Write `next` down and put it in force. The caller holds [`Desk::changing`] since it read the
/// profiles `next` was made from.
///
/// Every save goes through here. The file is rebuilt whole from `next`, so one that says something
/// Tervin has not read is refused and left as it is (#1042); [`crate::config_watch`] then reads it.
/// One that cannot be read is `save`'s to refuse, and one that is gone is written again.
///
/// shortcut: an edit that lands between this look and the write is still lost; a lock the person's
/// editor also takes would be needed, and there is none.
pub fn put_in_force(state: &AppState, next: ProfileConfig) -> Result<std::path::PathBuf> {
    let path = ProfileConfig::path();
    if ProfileConfig::read(&path).is_ok_and(|on_disk| on_disk != *state.profiles.read()) {
        state
            .profiles_again
            .store(true, std::sync::atomic::Ordering::Release);
        return Err(profiles_changed());
    }
    let next = next.as_written();
    // shortcut: an edit saved between the comparison and this is lost, as no editor would take a
    // lock Tervin made; upgrade if the file ever has a second writer of Tervin's own.
    next.save()
        .map_err(|e| CommandError::new("save_profiles", e))?;
    state.secret_address.keep_if_unchanged(&next);
    *state.profiles.write() = next;
    Ok(path)
}

/// Put a route on a profile and hold the value for it. `seen` is the profile as it was on screen
/// when the value was pasted: what was not read is not approved.
pub fn set(
    state: &AppState,
    seen: &AgentProfile,
    route: SecretAddress,
    value: Pasted,
) -> Result<()> {
    let desk = &state.secret_address;
    let _changing = desk.changing();
    let profiles = state.profiles.read().clone();
    if profiles.get(&seen.id) != Some(seen) {
        return Err(refused(
            "That profile changed after it was drawn here, so nothing was saved or kept. Read it \
             again, then paste the value.",
        ));
    }
    let (next, profile) = with_route(&profiles, &seen.id, &route)?;
    // Looked at before the file is written: a value pasted into the wrong field would be in it.
    let value = value.usable()?;
    {
        let held = desk.held.lock();
        if written_out_holds(&profile, &value.0)? || held.written_in(&route)? {
            return Err(refused(
                "What was pasted is also written in the profile, in a name, an argument or a \
                 variable, where the agent would be given it. Nothing was saved or kept.",
            ));
        }
        let elsewhere = |h: &&Held| h.value == value.0 && h.route.host != route.host;
        if let Some(other) = held.secrets.iter().find(elsewhere) {
            return Err(refused(format!(
                "Tervin holds that same value for {}, and one site's secret does not go to \
                 another. Nothing was saved or kept.",
                other.route.host
            )));
        }
    }
    desk.forget(&seen.id, &route.host);
    put_in_force(state, next)?;
    desk.hold(&profile, &route, value);
    Ok(())
}

/// Forget the value for `host` and take its route off the profile.
pub fn remove(state: &AppState, profile_id: &str, host: &str) -> Result<()> {
    let _changing = state.secret_address.changing();
    state.secret_address.forget(profile_id, host);
    let (next, _) = with_routes(&state.profiles.read(), profile_id, |routes| {
        routes.retain(|route| route.host != host)
    })?;
    put_in_force(state, next)?;
    Ok(())
}

#[tauri::command]
pub fn secret_address_state(state: State<'_, Arc<AppState>>) -> Vec<SecretAddressState> {
    state.secret_address.state()
}

/// [`set`], from the window. The route is the one drawn beside the
/// field the value was pasted in, so what was read is what is approved.
#[tauri::command]
pub async fn secret_address_set(
    state: State<'_, Arc<AppState>>,
    seen: AgentProfile,
    route: SecretAddress,
    value: Pasted,
) -> Result<Vec<SecretAddressState>> {
    let state = state.inner().clone();
    blocking(move || {
        set(&state, &seen, route, value)?;
        Ok(state.secret_address.state())
    })
    .await
}

#[tauri::command]
pub async fn secret_address_forget(
    state: State<'_, Arc<AppState>>,
    profile_id: String,
    host: String,
) -> Result<Vec<SecretAddressState>> {
    let state = state.inner().clone();
    // At once, and again after any paste that was on its way in, which would put it back.
    state.secret_address.forget(&profile_id, &host);
    blocking(move || {
        let _changing = state.secret_address.changing();
        state.secret_address.forget(&profile_id, &host);
        Ok(state.secret_address.state())
    })
    .await
}

/// [`remove`], from the window.
#[tauri::command]
pub async fn secret_address_remove(
    state: State<'_, Arc<AppState>>,
    profile_id: String,
    host: String,
) -> Result<Vec<SecretAddressState>> {
    let state = state.inner().clone();
    state.secret_address.forget(&profile_id, &host);
    blocking(move || {
        remove(&state, &profile_id, &host)?;
        Ok(state.secret_address.state())
    })
    .await
}
