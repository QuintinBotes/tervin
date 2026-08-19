//! An update check that tells the truth, and does nothing else.
//!
//! Spec 30.1. One `GET` to the GitHub releases API, off until the user turns it on,
//! answering with a sentence that names both versions and the upgrade command for the
//! route this copy actually came through — or says plainly that the route cannot be
//! told and lists all of them. Nothing is ever downloaded: an unsigned app replacing
//! itself is a security decision nobody made, and this module is shaped so it cannot
//! drift into making it — there is no code here that writes a file at all.
//!
//! ## The gate is on this side of the boundary
//!
//! [`check`] reads the stored consent itself, before any HTTP client exists, rather
//! than trusting the caller to have asked. The webview's toggle is a convenience; the
//! refusal is here, where a compromised or merely buggy frontend cannot reach around
//! it. `tests/update_check.rs` stands up a real listener and proves the off state
//! opens no connection.
//!
//! ## Why this is Rust and not a `fetch` in the webview
//!
//! `tauri.conf.json` pins `connect-src` to the app's own origin —
//! `capability_surface.rs` holds that — so page script cannot reach `api.github.com`,
//! and loosening the CSP for one request would hand every future XSS the same reach.
//! The one outbound call lives here instead, where the OUTBOUND enumeration in
//! `tests/nothing_leaves_this_machine.rs` names it and fails the build if it grows.

use std::path::Path;
use std::time::Duration;

use block_engine::Store;
use serde::Serialize;

/// Where the user's answer about update checks is stored.
///
/// Spelled the same way as `UPDATE_CHECK_KEY` in `ui/src/lib/api.ts`, which is the
/// only other place that uses it. There is no shared source for a settings key across
/// the two languages, so the pair is pinned to one literal on each side and held by a
/// test on each side — the arrangement `security.touch_id_high_risk` already has.
///
/// Absent means off, and nothing writes a default row, so "off" and "never asked"
/// stay distinguishable in the database while behaving identically: no request.
pub const CONSENT_KEY: &str = "updates.check";

/// The host the production check asks. Tests hand [`check`] a loopback URL instead,
/// which is what keeps the whole path — gate, socket, parse, sentence — provable
/// without this machine reaching GitHub.
pub const GITHUB_API: &str = "https://api.github.com";

/// The one route ever requested: this repository's latest release.
const RELEASES_ROUTE: &str = "/repos/QuintinBotes/tervin/releases/latest";

/// How long the whole check gets, connect included.
///
/// One small GET to a CDN-fronted API answers in well under a second when it answers
/// at all, and nothing here retries — the next attempt is the user pressing the
/// button again. Ten seconds is generous enough for a slow first TLS handshake and
/// short enough that a press against a broken network fails while the person who
/// pressed it is still looking at the row.
const CHECK_TIMEOUT: Duration = Duration::from_secs(10);

/// The one header this check sends beyond reqwest's defaults.
///
/// GitHub's API refuses a request with no User-Agent, so the caller has to be named;
/// what it is named is Tervin and the version doing the asking, which is already the
/// other half of the comparison. SECURITY.md's row for this file states that this is
/// the whole of what the request carries.
const USER_AGENT: &str = concat!("tervin/", env!("CARGO_PKG_VERSION"));

/// The three ways a Tervin gets onto a machine, as the README offers them. These are
/// what the sentence falls back to when the route cannot be told, so they are the
/// README's own lines rather than paraphrases of them.
pub const CURL_LINE: &str =
    "curl -fsSL https://raw.githubusercontent.com/QuintinBotes/tervin/main/packaging/install.sh | sh";
pub const BREW_LINE: &str = "brew upgrade tervin";
pub const DMG_LINE: &str =
    "Download the new .dmg: https://github.com/QuintinBotes/tervin/releases/latest";

/// How this running binary was installed, read from where it actually is.
///
/// Two arms and not three, which is the honesty rule applied to a path: a binary in
/// a Homebrew keg got there through Homebrew, because that layout is not something
/// the other routes produce — spec 30.2 ran the formula end to end and recorded it —
/// while a bundle in `/Applications` proves nothing, since the `curl` installer and
/// a dragged `.dmg` both leave one there. So Homebrew is detected and everything
/// else is `Unknown`, said plainly, with every route listed rather than one guessed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallRoute {
    /// The canonical executable path runs through `Cellar/tervin`, which is the keg
    /// the formula builds and the shim on PATH resolves into.
    Homebrew,
    /// Anything else. Not a route: the admission that the route was not observed.
    Unknown,
}

/// The route a canonicalized executable path is evidence for.
///
/// Keyed on the `Cellar/tervin` pair rather than on `/opt/homebrew`, because the
/// prefix moves — `/usr/local` on Intel, anywhere at all with `HOMEBREW_PREFIX` —
/// and the Cellar-then-keg layout is the invariant. The caller canonicalizes first:
/// what is on PATH from a formula install is a `bin/tervin` symlink whose target is
/// the keg, and the symlink's own path says nothing.
pub fn route_of(canonical_exe: Option<&Path>) -> InstallRoute {
    let Some(exe) = canonical_exe else {
        return InstallRoute::Unknown;
    };
    let parts: Vec<_> = exe.components().map(|c| c.as_os_str()).collect();
    if parts
        .windows(2)
        .any(|w| w[0] == "Cellar" && w[1] == "tervin")
    {
        InstallRoute::Homebrew
    } else {
        InstallRoute::Unknown
    }
}

/// [`route_of`] over this process's own executable.
///
/// A path that cannot be read or canonicalized yields `Unknown`, which downgrades to
/// the list-every-route sentence rather than to a guess — failing to observe is the
/// case `Unknown` exists for.
fn detected_route() -> InstallRoute {
    let exe = std::env::current_exe()
        .ok()
        .and_then(|p| p.canonicalize().ok());
    route_of(exe.as_deref())
}

/// What a completed check says. Everything a screen shows is composed here, so the
/// Rust tests hold the sentences and the UI only prints them.
#[derive(Debug, Clone, Serialize)]
pub struct UpdateReport {
    /// The version this build was compiled as.
    pub current: String,
    /// The release GitHub named, with any leading `v` kept off.
    pub latest: String,
    /// Whether `latest` is numerically ahead of `current`.
    pub newer: bool,
    /// The sentence the Settings row prints: both versions, and either the route this
    /// copy came through or the plain statement that it cannot be told.
    pub sentence: String,
    /// The upgrade command for the detected route, or every route when it is unknown.
    /// Empty when there is nothing to upgrade to — a command under an up-to-date
    /// sentence would be an instruction to do nothing.
    pub upgrade_commands: Vec<String>,
}

/// Everything that stops a check short of a report. Each arm says what is known —
/// which is, in every arm, *not* whether a newer release exists.
#[derive(Debug)]
pub enum UpdateError {
    /// The stored consent is absent, off, or unreadable. A failed read lands here
    /// too: a database error is not evidence the user turned anything on, and the
    /// wrong direction to guess is the one that opens a socket.
    NotConsented,
    /// The socket, TLS or HTTP layer failed before an answer arrived.
    Unreached(String),
    /// GitHub answered with something this build cannot read. Kept separate from
    /// `Unreached` because the repair differs: try again later, versus a Tervin too
    /// old (or an API too new) for the shape of the reply.
    Unreadable(String),
}

impl std::fmt::Display for UpdateError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            // "Nothing was sent" is the load-bearing half: this message is what the
            // UI shows if a check is reached without consent, and it must read as the
            // gate holding rather than as a network failure.
            Self::NotConsented => write!(
                f,
                "The update check is off, so nothing was sent. Settings → About is \
                 where it turns on."
            ),
            Self::Unreached(detail) => write!(
                f,
                "The releases API could not be reached, so whether a newer release \
                 exists is unknown: {detail}"
            ),
            Self::Unreadable(detail) => write!(
                f,
                "GitHub's answer could not be read, so whether a newer release \
                 exists is unknown: {detail}"
            ),
        }
    }
}

/// Three dot-separated integers, or `None`.
///
/// Deliberately not a semver implementation: this repository tags `vX.Y.Z` and
/// nothing else, and for anything shaped differently "could not be read" is an honest
/// answer where a lexicographic comparison would quietly rank 0.10 behind 0.9.
fn parse_version(text: &str) -> Option<[u64; 3]> {
    let mut parts = text.trim().trim_start_matches('v').split('.');
    let mut out = [0u64; 3];
    for slot in &mut out {
        *slot = parts.next()?.parse().ok()?;
    }
    parts.next().is_none().then_some(out)
}

/// Compose the report for a named latest release, against a route.
///
/// Public and pure so the sentences are testable without a socket; [`check`] is this
/// plus the gate and the request.
pub fn report(
    current: &str,
    latest: &str,
    route: InstallRoute,
) -> Result<UpdateReport, UpdateError> {
    let ours = parse_version(current).ok_or_else(|| {
        // Unreachable from `check` — CARGO_PKG_VERSION is always three integers — but
        // this function is public, and a caller's bad input deserves the same honesty.
        UpdateError::Unreadable(format!("this build's own version {current:?} is not X.Y.Z"))
    })?;
    let theirs = parse_version(latest).ok_or_else(|| {
        UpdateError::Unreadable(format!(
            "the release is tagged {latest:?}, which is not vX.Y.Z, so it cannot be \
             compared against this build"
        ))
    })?;

    let current = current.trim().trim_start_matches('v').to_string();
    let latest = latest.trim().trim_start_matches('v').to_string();
    let newer = theirs > ours;

    let (sentence, upgrade_commands) = if !newer {
        let sentence = if theirs == ours {
            format!("You run v{current}, which is the latest release.")
        } else {
            // A checkout built ahead of the tag is the everyday case in this
            // repository; saying "up to date" would be true and misleading at once.
            format!(
                "You run v{current}, which is ahead of the latest release v{latest} — \
                 this build is newer than anything the releases page offers."
            )
        };
        (sentence, Vec::new())
    } else {
        match route {
            InstallRoute::Homebrew => (
                format!(
                    "v{latest} is available, you run v{current}. This copy runs out \
                     of the Homebrew Cellar, so the upgrade is `{BREW_LINE}`."
                ),
                vec![BREW_LINE.to_string()],
            ),
            InstallRoute::Unknown => (
                format!(
                    "v{latest} is available, you run v{current}. Tervin cannot tell \
                     how this copy was installed, so every route is listed: the curl \
                     installer, `{BREW_LINE}` if it came through Homebrew, or \
                     download the new .dmg from the releases page."
                ),
                vec![
                    CURL_LINE.to_string(),
                    BREW_LINE.to_string(),
                    DMG_LINE.to_string(),
                ],
            ),
        }
    };

    Ok(UpdateReport {
        current,
        latest,
        newer,
        sentence,
        upgrade_commands,
    })
}

/// Ask the releases API which tag is latest. The only function in this crate that
/// opens an outbound connection, and it is only ever reached through [`check`]'s gate.
async fn latest_tag(base_url: &str) -> Result<String, UpdateError> {
    let client = reqwest::Client::builder()
        .timeout(CHECK_TIMEOUT)
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| UpdateError::Unreached(e.to_string()))?;

    let response = client
        .get(format!("{base_url}{RELEASES_ROUTE}"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| UpdateError::Unreached(e.to_string()))?;

    let status = response.status();
    if !status.is_success() {
        // 404 here means the repository has no release at all, which a fresh fork
        // would see; naming the status lets that read differently from a proxy's 403.
        return Err(UpdateError::Unreadable(format!("GitHub answered {status}")));
    }

    let body: serde_json::Value = response
        .json()
        .await
        .map_err(|e| UpdateError::Unreadable(e.to_string()))?;
    body.get("tag_name")
        .and_then(|tag| tag.as_str())
        .map(str::to_string)
        .ok_or_else(|| UpdateError::Unreadable("the reply carries no tag_name".to_string()))
}

/// The whole check: gate, one request, one sentence.
///
/// The consent read is the first statement and the client is built after it, so the
/// off state is not "a request that gets refused" but "no client, no socket, nothing
/// on the wire" — which is the claim `no_request_leaves_before_consent` proves
/// against a listener counting connections.
pub async fn check(store: &Store, base_url: &str) -> Result<UpdateReport, UpdateError> {
    let consented = store
        .kv_get(CONSENT_KEY)
        .ok()
        .flatten()
        .is_some_and(|v| v == "true");
    if !consented {
        return Err(UpdateError::NotConsented);
    }

    let latest = latest_tag(base_url).await?;
    report(env!("CARGO_PKG_VERSION"), &latest, detected_route())
}
