//! Every request that leaves this Mac from Tervin (#1019): when, where to, for what, how much.
//!
//! A list in memory for as long as Tervin runs: nothing is written down and nothing is sent. It is
//! neither the audit trail nor the ledger. Of an address only the scheme, host and port are kept,
//! because a path, a query, a user name or an error's own words can hold a key.
//!
//! `tervin-app/tests/nothing_leaves_this_machine.rs` holds that every place that sends lists itself.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, PoisonError};

use serde::Serialize;
use url::{Host, Url};

use crate::Timestamp;

/// Rows kept for each feature. For each and not in all, so that a page's hundreds of connections
/// cannot push out the one request a week somebody looks for. A day of any feature but a page or
/// an agent's own MCP traffic is well under it, and all of them full is a megabyte or two.
pub const KEPT: usize = 200;

macro_rules! features {
    ($($name:ident $label:literal,)*) => {
        /// What a request was for: one for each place in Tervin that sends.
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
        #[serde(rename_all = "snake_case")]
        pub enum Feature { $($name,)* }

        impl Feature {
            pub const ALL: &'static [Feature] = &[$(Feature::$name,)*];

            /// As the person reads it.
            pub fn label(self) -> &'static str {
                match self { $(Feature::$name => $label,)* }
            }
        }
    };
}

features! {
    ModelEndpoint "Model endpoints",
    ModelIdentify "Which model server it is",
    ModelTest "Model provider test",
    ProjectSearch "Project search",
    AgentRegistry "ACP agent registry",
    Connectors "Connectors",
    NewerVersion "Newer version check",
    Extensions "Extensions",
    WebPage "Attached web pages",
    Preview "Pages in an internet window",
    SecretAddress "Secret addresses",
    McpAgent "MCP servers given to an agent",
    McpDoor "MCP servers through Tervin",
    McpSignIn "MCP sign-in",
    McpReach "MCP lookups",
    GitFetch "Git fetch",
    GitPush "Git push",
    GitHub "GitHub, through gh",
    HostProbe "Host checks",
    SshPane "SSH and mosh panes",
    SshForward "SSH forwards",
    HostTmux "tmux on a host",
    HostNames "Names in a host's folder",
    HostWork "Tasks and shells on a host",
    Orbit "Orbit",
    Partner "Partner runs",
    ReviewQueue "Review Voice queue",
    ReviewVoice "Review Voice reviews",
    Scf "SCF",
    ScfRunner "SCF runner",
}

/// Who carried it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum By {
    Tervin,
    /// Tervin, with a proxy named in its environment that this may have gone through.
    TervinMaybeProxied,
    /// A page in a preview, through Tervin's proxy.
    Page,
    /// Another program Tervin asked. Tervin did not see the request.
    Program {
        name: &'static str,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Ended {
    /// No answer yet.
    Open,
    /// The other end began to answer, whatever it said.
    Answered,
    /// No connection was made, so nothing of the request went.
    NoConnection,
    TimedOut,
    /// It ended without an answer Tervin could use.
    Failed,
    /// An answer began and its body stopped part way.
    CutOff,
    /// Tervin gave up on it, or a person did.
    Stopped,
    /// Another program was asked, and Tervin did not see what it did.
    Asked,
}

#[derive(Debug, Clone, Serialize)]
pub struct Request {
    pub id: u64,
    pub at: Timestamp,
    pub feature: Feature,
    /// `None` where Tervin does not know.
    pub to: Option<String>,
    pub by: By,
    pub ended: Ended,
    /// The body, in bytes, once an answer shows that it went; `None` is not counted. Never headers
    /// or TLS.
    pub sent: Option<u64>,
    /// The body Tervin read, the same way.
    pub received: Option<u64>,
}

/// Where a request goes, as the caller has it.
#[derive(Debug, Clone, Copy)]
pub enum To<'a> {
    /// A URL, or a Git remote in any of the forms Git takes.
    Url(&'a str),
    At(&'static str, &'a str, u16),
    /// A host's name in the person's own ssh config.
    Alias(&'a str),
    Unknown,
}

#[derive(Default)]
struct Kept {
    rows: VecDeque<Request>,
    gone: u64,
}

struct Log {
    next: u64,
    /// In the order of [`Feature::ALL`].
    features: Vec<Kept>,
}

static LOG: Mutex<Log> = Mutex::new(Log {
    next: 0,
    features: Vec::new(),
});

static LOOPBACK_TOO: AtomicBool = AtomicBool::new(false);

/// For a test, whose servers are all on this machine. `nothing_leaves_this_machine.rs` fails if
/// anything in the app calls this.
#[doc(hidden)]
pub fn list_loopback_too() {
    LOOPBACK_TOO.store(true, Ordering::Relaxed);
}

/// Whether `host` is this machine by name or address, without looking anything up.
pub fn is_loopback(host: &str) -> bool {
    use std::net::IpAddr;
    let name = host.strip_suffix('.').unwrap_or(host);
    name.eq_ignore_ascii_case("localhost")
        || match name.trim_start_matches('[').trim_end_matches(']').parse() {
            Ok(IpAddr::V4(ip)) => ip.is_loopback(),
            Ok(IpAddr::V6(ip)) => {
                ip.is_loopback() || ip.to_ipv4_mapped().is_some_and(|v4| v4.is_loopback())
            }
            Err(_) => false,
        }
}

/// A place as it may be shown.
#[derive(Debug, PartialEq)]
enum Place {
    There(String),
    /// Loopback, or a folder.
    Here(Option<String>),
    Unknown,
}

/// The longest name DNS has. It bounds a row, and so the whole list.
const LONGEST_HOST: usize = 253;

fn place(to: To<'_>) -> Place {
    let named = |host: &str, shown: String| {
        // An alias and a `HostName` are whatever a person's file says, a path or an account too.
        let is_name = |b: u8| b.is_ascii_alphanumeric() || b".-_:".contains(&b);
        if host.is_empty() || host.len() > LONGEST_HOST || !host.bytes().all(is_name) {
            return Place::Unknown;
        }
        match is_loopback(host) {
            true => Place::Here(Some(shown)),
            false => Place::There(shown),
        }
    };
    match to {
        To::Unknown => Place::Unknown,
        To::Alias(alias) => {
            let host = alias.rsplit_once('@').map_or(alias, |(_, host)| host);
            named(host, host.to_string())
        }
        To::At(scheme, host, port) => {
            let bare = host.trim_start_matches('[').trim_end_matches(']');
            let shown = match bare.contains(':') {
                true => format!("{scheme}://[{bare}]:{port}"),
                false => format!("{scheme}://{bare}:{port}"),
            };
            named(bare, shown)
        }
        To::Url(text) => {
            if let Ok(url) = Url::parse(text) {
                if url.scheme() == "file" {
                    return Place::Here(None);
                }
                if let Some(host) = url.host() {
                    let port = url.port_or_known_default();
                    let port = port.map(|port| format!(":{port}")).unwrap_or_default();
                    let shown = format!("{}://{host}{port}", url.scheme());
                    return match host {
                        Host::Domain(name) => named(name, shown),
                        Host::Ipv4(ip) => named(&ip.to_string(), shown),
                        Host::Ipv6(ip) => named(&ip.to_string(), shown),
                    };
                }
            }
            if text.contains("://") {
                return Place::Unknown;
            }
            // Git's own short form, `person@host:folder`; a colon after a slash is a folder's.
            let start = text.split('/').next().unwrap_or_default();
            if !start.contains(':') {
                return Place::Here(None);
            }
            // Only before the first colon is an `@` the end of an account; after it, it is the folder's.
            let account = start.split(':').next().and_then(|first| first.rfind('@'));
            let host = account.map_or(start, |at| &start[at + 1..]);
            let (host, rest) = match host.strip_prefix('[').and_then(|h| h.split_once(']')) {
                Some(inside) => inside,
                None => host.split_once(':').unwrap_or((host, "")),
            };
            // `helper::address` is a program of the person's, which goes where it goes.
            if rest.starts_with(':') && !start.contains('[') {
                return Place::Unknown;
            }
            match host.contains(':') {
                true => named(host, format!("ssh://[{host}]")),
                false => named(host, format!("ssh://{host}")),
            }
        }
    }
}

/// A listed request, until it ends. Dropped with no answer, it was stopped.
#[derive(Debug)]
pub struct Listed {
    feature: Feature,
    /// `None` is one that is not listed.
    id: Option<u64>,
    /// The size of its body, which is what was sent only once an answer begins.
    size: Option<u64>,
}

fn add(feature: Feature, by: By, to: Option<String>, ended: Ended, size: Option<u64>) -> Listed {
    let received = matches!(by, By::Tervin | By::TervinMaybeProxied).then_some(0);
    let mut log = LOG.lock().unwrap_or_else(PoisonError::into_inner);
    let id = log.next;
    log.next += 1;
    if log.features.is_empty() {
        log.features.resize_with(Feature::ALL.len(), Kept::default);
    }
    if let Some(kept) = log.features.get_mut(feature as usize) {
        if kept.rows.len() >= KEPT {
            kept.rows.pop_front();
            kept.gone += 1;
        }
        kept.rows.push_back(Request {
            id,
            // Read with the lock held, so that the newest number is the latest time.
            at: crate::now(),
            feature,
            to,
            by,
            ended,
            sent: None,
            received,
        });
    }
    Listed {
        feature,
        id: Some(id),
        size,
    }
}

/// A request that is about to go, with the size of its body.
pub fn start(feature: Feature, by: By, to: To<'_>, size: Option<u64>) -> Listed {
    list(feature, by, to, Ended::Open, size)
}

fn list(feature: Feature, by: By, to: To<'_>, ended: Ended, size: Option<u64>) -> Listed {
    let to = match place(to) {
        Place::There(to) => Some(to),
        // A proxy is asked for a loopback address too, and it may be anywhere.
        Place::Here(Some(to))
            if by == By::TervinMaybeProxied || LOOPBACK_TOO.load(Ordering::Relaxed) =>
        {
            Some(to)
        }
        Place::Here(_) => {
            return Listed {
                feature,
                id: None,
                size,
            }
        }
        Place::Unknown => None,
    };
    add(feature, by, to, ended, size)
}

/// Another program was asked to reach `to`.
pub fn asked(feature: Feature, name: &'static str, to: To<'_>) -> Listed {
    list(feature, By::Program { name }, to, Ended::Asked, None)
}

impl Listed {
    fn change(&self, change: impl FnOnce(&mut Request)) {
        let Some(id) = self.id else { return };
        let mut log = LOG.lock().unwrap_or_else(PoisonError::into_inner);
        let Some(kept) = log.features.get_mut(self.feature as usize) else {
            return;
        };
        // Not found is one that has gone since.
        if let Ok(at) = kept.rows.binary_search_by_key(&id, |row| row.id) {
            if let Some(row) = kept.rows.get_mut(at) {
                change(row);
            }
        }
    }

    pub fn ended(&self, ended: Ended) {
        self.change(|row| {
            row.ended = ended;
            match ended {
                Ended::Answered => row.sent = self.size,
                Ended::NoConnection => row.sent = self.size.map(|_| 0),
                // Some of it may have gone and some not, and nothing here knows how much.
                _ => {}
            }
        });
    }

    /// It went more than once, so the size of its body is not what was sent.
    pub fn repeated(&self) {
        self.change(|row| row.sent = None);
    }

    /// `more` bytes of the answer's body were read.
    pub fn received(&self, more: usize) {
        self.change(|row| {
            let more = u64::try_from(more).unwrap_or(u64::MAX);
            row.received = Some(row.received.unwrap_or(0).saturating_add(more));
        });
    }
}

impl Drop for Listed {
    fn drop(&mut self) {
        self.change(|row| {
            if row.ended == Ended::Open {
                row.ended = Ended::Stopped;
            }
        });
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct FeatureKept {
    pub feature: Feature,
    pub label: &'static str,
    /// How many of its older rows are no longer kept.
    pub gone: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct Requests {
    /// Newest first.
    pub requests: Vec<Request>,
    /// Those that have listed anything.
    pub features: Vec<FeatureKept>,
    pub kept: usize,
}

pub fn read() -> Requests {
    let log = LOG.lock().unwrap_or_else(PoisonError::into_inner);
    let mut requests: Vec<Request> = log
        .features
        .iter()
        .flat_map(|kept| kept.rows.iter().cloned())
        .collect();
    let features = Feature::ALL
        .iter()
        .zip(&log.features)
        .filter(|(_, kept)| !kept.rows.is_empty())
        .map(|(feature, kept)| FeatureKept {
            feature: *feature,
            label: feature.label(),
            gone: kept.gone,
        })
        .collect();
    drop(log);
    requests.sort_unstable_by_key(|row| std::cmp::Reverse(row.id));
    Requests {
        requests,
        features,
        kept: KEPT,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows(feature: Feature) -> Vec<Request> {
        let mut all = read().requests;
        all.retain(|row| row.feature == feature);
        all
    }

    #[test]
    fn only_a_scheme_a_host_and_a_port_are_kept_of_an_address() {
        let there = |text: &str| Place::There(text.to_string());
        let who = "me:sk-secret";
        let with_password = format!("https://{who}@api.example.com/v1/key-abc?token=t#f");
        for (given, shown) in [
            (with_password.as_str(), "https://api.example.com:443"),
            ("http://10.0.0.8:8080/x", "http://10.0.0.8:8080"),
            ("https://[2001:db8::1]/x", "https://[2001:db8::1]:443"),
            ("ssh://git@example.com:2222/me/x", "ssh://example.com:2222"),
            ("git@github.com:me/private.git", "ssh://github.com"),
            ("github.com:me/private.git", "ssh://github.com"),
            ("git@[2001:db8::1]:me/x.git", "ssh://[2001:db8::1]"),
            ("git@code.example:repo@private/x", "ssh://code.example"),
            ("code.example:repo@private/x", "ssh://code.example"),
        ] {
            assert_eq!(place(To::Url(given)), there(shown), "{given}");
        }
        // What cannot be read is said to be unknown, and never quoted.
        for given in ["https://me:sk/secret@host", "ext::sh -c secret", "x://"] {
            assert_eq!(place(To::Url(given)), Place::Unknown, "{given}");
        }
        for given in ["/srv/x.git", "../x", "./a:b", "file:///srv/x", "x"] {
            assert_eq!(place(To::Url(given)), Place::Here(None), "{given}");
        }
        assert_eq!(place(To::At("tcp", "::2", 22)), there("tcp://[::2]:22"));
        assert_eq!(place(To::Alias("prod")), there("prod"));
        assert_eq!(place(To::Alias("me@prod")), there("prod"));
        // Whatever a person's ssh file holds, a row is a host or nothing.
        let long = "a".repeat(LONGEST_HOST + 1);
        for odd in ["box/path?token=abc", "me@build.example/private", "", &long] {
            assert_eq!(place(To::Alias(odd)), Place::Unknown, "{odd}");
            assert_eq!(place(To::At("tcp", odd, 22)), Place::Unknown, "{odd}");
        }
    }

    #[test]
    fn what_stays_on_this_mac_is_not_listed_unless_a_proxy_may_have_taken_it() {
        for near in [
            "http://127.0.0.1:1234/v1",
            "http://localhost:1/",
            "http://localhost.:1/",
            "me@127.0.0.1.:x.git",
            "me@127.0.0.1:repo@private/x.git",
            "http://[::1]:1/",
            "http://[::ffff:127.0.0.1]:1/",
            "me@localhost:x.git",
            "/srv/x.git",
        ] {
            drop(start(Feature::Partner, By::Tervin, To::Url(near), Some(0)));
        }
        assert!(rows(Feature::Partner).is_empty());

        let near = To::Url("http://127.0.0.1:1234/v1");
        drop(start(
            Feature::Partner,
            By::TervinMaybeProxied,
            near,
            Some(3),
        ));
        let listed = rows(Feature::Partner);
        assert_eq!(listed[0].to.as_deref(), Some("http://127.0.0.1:1234"));
        assert_eq!(listed[0].by, By::TervinMaybeProxied);
    }

    #[test]
    fn a_row_says_how_it_ended_and_counts_only_what_was_counted() {
        let to = To::Url("https://example.com/");
        let one = start(Feature::Scf, By::Tervin, to, Some(12));
        let row = &rows(Feature::Scf)[0];
        assert_eq!((row.ended, row.sent), (Ended::Open, None));
        one.ended(Ended::Answered);
        one.received(5);
        one.received(7);
        drop(one);
        let row = &rows(Feature::Scf)[0];
        assert_eq!(
            (row.ended, row.sent, row.received),
            (Ended::Answered, Some(12), Some(12))
        );

        // How much of it had gone by then is not known.
        drop(start(Feature::Scf, By::Tervin, to, Some(12)));
        let row = &rows(Feature::Scf)[0];
        assert_eq!((row.ended, row.sent), (Ended::Stopped, None));
        start(Feature::Scf, By::Tervin, to, Some(12)).ended(Ended::NoConnection);
        assert_eq!(rows(Feature::Scf)[0].sent, Some(0));

        drop(asked(Feature::Scf, "scf-cli", to));
        let row = &rows(Feature::Scf)[0];
        assert_eq!(
            (row.ended, row.sent, row.received),
            (Ended::Asked, None, None)
        );
        assert_eq!(rows(Feature::Scf).len(), 4, "one row for each request");
    }

    #[test]
    fn a_busy_feature_pushes_out_only_its_own_oldest_rows_and_says_how_many() {
        let to = To::Url("https://example.com/");
        drop(start(Feature::NewerVersion, By::Tervin, to, Some(0)));
        let first = start(Feature::Preview, By::Page, to, None);
        for _ in 0..KEPT + 4 {
            drop(start(Feature::Preview, By::Page, to, None));
        }
        // Its row has gone, and no other takes the answer.
        first.ended(Ended::Failed);
        assert_eq!(rows(Feature::Preview).len(), KEPT);
        assert!(rows(Feature::Preview)
            .iter()
            .all(|r| r.ended == Ended::Stopped));
        assert_eq!(rows(Feature::NewerVersion).len(), 1);
        let read = read();
        let gone = |f| read.features.iter().find(|k| k.feature == f).unwrap().gone;
        assert_eq!(
            (gone(Feature::Preview), gone(Feature::NewerVersion)),
            (5, 0)
        );
        assert!(read.requests.windows(2).all(|two| two[0].id > two[1].id));
    }
}
