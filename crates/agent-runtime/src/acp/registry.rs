//! The ACP registry's index, read as data and never as an installed agent.
//!
//! The ACP project publishes a curated list of agents at
//! `cdn.agentclientprotocol.com/registry/v1/latest/registry.json`: `{version, agents,
//! extensions}`, each agent naming how it is distributed (`npx`, `uvx`, or a `binary`
//! archive per platform). Spec 033 US5 fills "Add an ACP agent" from it. [`read_index`] is
//! the one request, a row in `nothing_leaves_this_machine.rs`'s `OUTBOUND` and in
//! SECURITY.md, and it is sent only when the person presses the button that names the host
//! (`specs/033-protocol-currency/reviews/us5-registry.md`). Nothing here adds, downloads or
//! runs anything.
//!
//! Read loosely on purpose. The index is somebody else's file that changes daily: a
//! missing field is `""` rather than a failed parse of every other entry, and a
//! distribution kind this build does not know is kept whole as [`Distribution::Other`]
//! rather than dropped, so a picker can say "Tervin does not know this kind" instead of
//! showing a shorter list as though it were the whole one.

use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::time::Duration;

use crate::listed;
use tervin_core::requests::Feature;

/// The index as read.
#[derive(Debug, Clone, PartialEq)]
pub struct RegistryIndex {
    /// The index format's own version, `"1.0.0"` when this was written.
    pub version: String,
    pub entries: Vec<RegistryEntry>,
    /// Members of `agents` that were not objects or were past a bound, kept as they came.
    pub unreadable: Vec<Value>,
}

/// One agent the registry lists. Nothing about it was observed by Tervin.
#[derive(Debug, Clone, PartialEq, Default, Serialize)]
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

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", content = "value", rename_all = "lowercase")]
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
#[derive(Debug, Clone, PartialEq, Default, Serialize)]
pub struct Package {
    pub package: String,
    pub args: Vec<String>,
    /// Shown to the person picking; never copied into a profile on its own.
    pub env: BTreeMap<String, String>,
}

/// One platform's archive.
#[derive(Debug, Clone, PartialEq, Default, Serialize)]
pub struct BinaryTarget {
    pub archive: String,
    pub cmd: String,
    pub args: Vec<String>,
    pub env: BTreeMap<String, String>,
    /// Optional in the index: some entries publish none, and the picker says so.
    pub sha256: Option<String>,
}

/// Where the index is. A constant, so nothing the window sends can point the read elsewhere.
pub const REGISTRY_URL: &str =
    "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";

/// The whole read, connection and body together: one small JSON file from a CDN, and a person
/// waiting on a button. Cooperative: it ends the read at its next await point, and a system
/// DNS lookup already under way can outlive it.
const REGISTRY_DEADLINE: Duration = Duration::from_secs(10);

/// The body Tervin accumulates, not the process's memory. The 2026-11-15 index is 76,130
/// bytes, so this refuses a runaway reply and not a registry fifty times larger.
const REGISTRY_CAP: usize = 4 * 1024 * 1024;

/// Entries in one index. The cap alone admits over a million empty ones, and each is a row in
/// the window; the 2026-11-15 index lists 46.
const MOST_ENTRIES: usize = 1000;

/// One entry as JSON. The largest in the 2026-11-15 index is 2,635 bytes.
const ENTRY_CAP: usize = 16 * 1024;

/// Ways to start one agent, each a line in the window. Tervin knows three kinds.
const MOST_DISTRIBUTIONS: usize = 8;

/// A role and not a name: neither Tervin, its version nor this machine is in it.
const CLIENT_NAME: &str = "acp-client";

/// One read of the index, as the window draws it. Nothing in it was observed by Tervin but
/// `read_at` and `platform`, which are this machine's own and are never sent.
#[derive(Debug, Clone, Serialize)]
pub struct RegistryRead {
    pub url: String,
    /// RFC 3339 UTC, to the second, when the reply had arrived.
    pub read_at: String,
    /// This machine in the registry's own spelling, `darwin-aarch64`.
    pub platform: String,
    pub version: String,
    pub entries: Vec<RegistryEntry>,
    /// How many members of `agents` are not in `entries`, so a shorter list is not read as whole.
    pub unreadable: usize,
}

/// Why there is no index, in Tervin's words: never the reply's text or its headers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReadError {
    Unreachable(String),
    Unreadable(String),
}

/// One `GET` of the index, with a client of its own.
///
/// `acp_registry_read` is its only caller, and the window calls that from one button. It writes
/// nothing: no file, no setting, no cache, and no log line.
pub async fn read_index() -> Result<RegistryRead, ReadError> {
    read_index_from(REGISTRY_URL, REGISTRY_DEADLINE).await
}

/// `url` and `deadline` are arguments for the tests' own server and nobody else.
async fn read_index_from(url: &str, deadline: Duration) -> Result<RegistryRead, ReadError> {
    let body = tokio::time::timeout(deadline, body_of(url))
        .await
        .map_err(|_| {
            ReadError::Unreachable(format!(
                "The registry did not answer in full within {} seconds.",
                deadline.as_secs()
            ))
        })??;
    let index = std::str::from_utf8(&body)
        .map_err(|_| "the registry index is not UTF-8".to_string())
        .and_then(parse_index)
        .map_err(ReadError::Unreadable)?;
    if index.entries.len() > MOST_ENTRIES {
        return Err(ReadError::Unreadable(format!(
            "the registry index lists {} agents, and Tervin reads at most {MOST_ENTRIES}",
            index.entries.len()
        )));
    }
    Ok(RegistryRead {
        url: url.to_string(),
        read_at: crate::runtime::checked_now(),
        platform: platform(),
        version: index.version,
        entries: index.entries,
        unreadable: index.unreadable.len(),
    })
}

fn platform() -> String {
    let os = match std::env::consts::OS {
        "macos" => "darwin",
        other => other,
    };
    format!("{os}-{}", std::env::consts::ARCH)
}

/// The reply's body, for exactly a `200` within the cap.
async fn body_of(url: &str) -> Result<Vec<u8>, ReadError> {
    let failed = |why: &str| ReadError::Unreachable(why.to_string());
    // No proxy, no redirect and no retry: the button names one host, and one press is one
    // request to it.
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .user_agent(CLIENT_NAME)
        .build()
        .map_err(|_| failed("Tervin could not start an HTTP client."))?;
    let mut response = listed::send(Feature::AgentRegistry, client.get(url)).await.map_err(|e| {
        failed(if e.is_connect() {
            "Tervin could not connect to the registry. It reads the registry directly, without a \
             proxy."
        } else {
            "The registry closed the connection without an answer."
        })
    })?;
    // Exactly 200: `error_for_status` lets a 3xx through.
    if response.status() != reqwest::StatusCode::OK {
        return Err(ReadError::Unreachable(format!(
            "The registry answered {}. Tervin follows no redirect and read nothing further.",
            response.status().as_u16()
        )));
    }
    let too_large = || failed("The registry's reply is larger than 4 MiB, so Tervin stopped.");
    if response
        .content_length()
        .is_some_and(|length| length > REGISTRY_CAP as u64)
    {
        return Err(too_large());
    }
    let mut body = Vec::new();
    while let Some(chunk) = listed::chunk(&mut response)
        .await
        .map_err(|_| failed("The registry's reply stopped before it was whole."))?
    {
        // Before it is kept, so the chunk that would cross the cap never is.
        if body.len() + chunk.len() > REGISTRY_CAP {
            return Err(too_large());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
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
        // One entry past these bounds would cost the window what the bound on entries saves it.
        let kinds = agent.get("distribution").and_then(Value::as_object);
        if agent.is_object()
            && kinds.is_none_or(|kinds| kinds.len() <= MOST_DISTRIBUTIONS)
            && agent.to_string().len() <= ENTRY_CAP
        {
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

/// Whether every published argument and variable was text and so was kept.
fn whole(v: &Value, args: usize, env: usize) -> bool {
    v.get("args")
        .is_none_or(|a| a.as_array().is_some_and(|a| a.len() == args))
        && v.get("env")
            .is_none_or(|e| e.as_object().is_some_and(|e| e.len() == env))
}

/// `None` when the package could not be restated as published: an argument or a variable that
/// is not text, no name, or a name the runner would read as an option (`npx -y -c <command>`).
/// Filling a form from what was left would run something else than the entry says.
fn package(v: &Value) -> Option<Package> {
    let package = Package {
        package: string(v, "package"),
        args: strings(v, "args"),
        env: env(v),
    };
    (!package.package.is_empty()
        && !package.package.starts_with('-')
        && whole(v, package.args.len(), package.env.len()))
    .then_some(package)
}

fn restated(target: &Value) -> bool {
    whole(target, strings(target, "args").len(), env(target).len())
}

fn entry(agent: &Value) -> RegistryEntry {
    let distributions = agent
        .get("distribution")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .map(
            |(kind, raw)| match (kind.as_str(), raw.as_object(), package(raw)) {
                ("npx", _, Some(package)) => Distribution::Npx(package),
                ("uvx", _, Some(package)) => Distribution::Uvx(package),
                ("binary", Some(platforms), _) if platforms.values().all(restated) => {
                    Distribution::Binary(
                        platforms
                            .iter()
                            .map(|(platform, t)| {
                                let target = BinaryTarget {
                                    archive: string(t, "archive"),
                                    cmd: string(t, "cmd"),
                                    args: strings(t, "args"),
                                    env: env(t),
                                    sha256: t
                                        .get("sha256")
                                        .and_then(Value::as_str)
                                        .map(String::from),
                                };
                                (platform.clone(), target)
                            })
                            .collect(),
                    )
                }
                // A known name in a shape this build cannot read is as unknown as a new name.
                _ => Distribution::Other {
                    kind: kind.clone(),
                    raw: raw.clone(),
                },
            },
        )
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

    // ---- the read (reviews/us5-registry.md, F1 to F4), against a hand-written server

    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::time::Instant;

    const PATIENT: Duration = Duration::from_secs(10);

    /// A loopback server that hands each connection to `answer`, and counts them.
    fn serve(answer: impl Fn(TcpStream) + Send + 'static) -> (String, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/registry.json", listener.local_addr().unwrap());
        let seen = Arc::new(AtomicUsize::new(0));
        let count = seen.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                count.fetch_add(1, Ordering::SeqCst);
                answer(stream);
            }
        });
        (url, seen)
    }

    /// The request's bytes up to the blank line that ends its headers.
    fn request(stream: &mut TcpStream) -> String {
        let mut got = Vec::new();
        let mut byte = [0u8; 1];
        while !got.ends_with(b"\r\n\r\n") && stream.read(&mut byte).unwrap_or(0) == 1 {
            got.push(byte[0]);
        }
        String::from_utf8(got).unwrap()
    }

    fn reply(mut stream: TcpStream, head: &str, body: &str) {
        request(&mut stream);
        let _ = write!(
            stream,
            "HTTP/1.1 {head}\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        );
    }

    fn unreachable(result: Result<RegistryRead, ReadError>) -> String {
        match result {
            Err(ReadError::Unreachable(why)) => why,
            other => panic!("expected a failed read, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn the_read_sends_one_get_with_a_generic_name_and_no_body_or_cookie() {
        let (sent, received) = std::sync::mpsc::channel();
        let (url, seen) = serve(move |mut stream| {
            let head = request(&mut stream);
            // Anything after the headers would be a body.
            stream
                .set_read_timeout(Some(Duration::from_millis(200)))
                .unwrap();
            let mut rest = [0u8; 64];
            let after = stream.read(&mut rest).unwrap_or(0);
            sent.send((head, after)).unwrap();
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{FIXTURE}",
                FIXTURE.len()
            );
        });
        let read = read_index_from(&url, PATIENT).await.unwrap();
        assert_eq!(
            read.entries.len(),
            parse_index(FIXTURE).unwrap().entries.len()
        );
        assert_eq!(read.version, "1.0.0");
        assert_eq!(read.url, url);

        let (head, after) = received.recv().unwrap();
        let mut lines: Vec<String> = head.trim_end().lines().map(str::to_lowercase).collect();
        assert_eq!(lines.remove(0), "get /registry.json http/1.1");
        lines.sort();
        let host = url
            .trim_start_matches("http://")
            .trim_end_matches("/registry.json");
        assert_eq!(
            lines,
            [
                "accept: */*".to_string(),
                format!("host: {host}"),
                "user-agent: acp-client".to_string(),
            ]
        );
        assert_eq!(after, 0, "the request had a body");
        assert_eq!(seen.load(Ordering::SeqCst), 1);
    }

    /// Runs `the_child_reads_once` in a process of its own, whose environment is `env`.
    fn read_in_a_child(url: &str, env: &[(&str, &str)]) {
        let out = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "acp::registry::tests::the_child_reads_once"])
            .env("TERVIN_TEST_REGISTRY_URL", url)
            .envs(env.iter().copied())
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&out.stdout);
        assert!(
            out.status.success() && said.contains("1 passed"),
            "{said}{}",
            String::from_utf8_lossy(&out.stderr)
        );
    }

    /// The other half of [`read_in_a_child`], and nothing on its own.
    #[tokio::test]
    async fn the_child_reads_once() {
        if let Ok(url) = std::env::var("TERVIN_TEST_REGISTRY_URL") {
            read_index_from(&url, PATIENT).await.unwrap();
        }
    }

    #[test]
    fn the_read_takes_no_proxy_from_the_environment() {
        let (url, direct) = serve(|stream| reply(stream, "200 OK", FIXTURE));
        let (proxy, proxied) = serve(|stream| reply(stream, "200 OK", FIXTURE));
        let proxy = proxy.trim_end_matches("/registry.json").to_string();
        let mut env: Vec<(&str, &str)> = [
            "ALL_PROXY",
            "all_proxy",
            "HTTP_PROXY",
            "http_proxy",
            "HTTPS_PROXY",
            "https_proxy",
        ]
        .map(|name| (name, proxy.as_str()))
        .to_vec();
        // Set empty, so an inherited `NO_PROXY=*` cannot let a proxied client pass.
        env.extend([("NO_PROXY", ""), ("no_proxy", "")]);
        read_in_a_child(&url, &env);
        assert_eq!(direct.load(Ordering::SeqCst), 1);
        assert_eq!(proxied.load(Ordering::SeqCst), 0, "the proxy was asked");
    }

    /// `HOME` is what this observes; a write elsewhere, or a log line, it would not see.
    #[test]
    fn the_read_leaves_its_home_unchanged() {
        let (url, _) = serve(|stream| reply(stream, "200 OK", FIXTURE));
        let home = tempfile::tempdir().unwrap();
        std::fs::write(home.path().join("kept"), "as it was").unwrap();
        read_in_a_child(&url, &[("HOME", home.path().to_str().unwrap())]);
        let left: Vec<_> = std::fs::read_dir(home.path())
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(left, ["kept"]);
        let kept = std::fs::read_to_string(home.path().join("kept")).unwrap();
        assert_eq!(kept, "as it was");
    }

    #[tokio::test]
    async fn a_redirect_is_a_failed_read_and_its_target_is_never_asked() {
        let (elsewhere, asked) = serve(|stream| reply(stream, "200 OK", FIXTURE));
        let head = format!("302 Found\r\nLocation: {elsewhere}");
        let (url, _) = serve(move |stream| reply(stream, &head, ""));
        let why = unreachable(read_index_from(&url, PATIENT).await);
        assert!(why.contains("answered 302"), "{why}");
        assert!(!why.contains(&elsewhere), "{why}");
        assert_eq!(asked.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn a_status_other_than_200_is_a_failed_read() {
        for status in ["206 Partial Content", "404 Not Found", "500 Broken"] {
            let (url, seen) = serve(move |stream| reply(stream, status, FIXTURE));
            let why = unreachable(read_index_from(&url, PATIENT).await);
            assert!(why.contains(&format!("answered {}", &status[..3])), "{why}");
            assert_eq!(seen.load(Ordering::SeqCst), 1);
        }
    }

    /// HTTP/2's own retry needs TLS and is held by the builder call alone, not by this.
    #[tokio::test]
    async fn a_read_is_sent_once_when_the_server_closes_without_answering() {
        let (url, seen) = serve(|mut stream| {
            request(&mut stream);
        });
        unreachable(read_index_from(&url, PATIENT).await);
        assert_eq!(seen.load(Ordering::SeqCst), 1);
    }

    /// Writes until the client hangs up, and says how much it got rid of.
    fn flood() -> (String, std::sync::mpsc::Receiver<usize>) {
        let (sent, received) = std::sync::mpsc::channel();
        let (url, _) = serve(move |mut stream| {
            request(&mut stream);
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n"
            )
            .unwrap();
            let block = [b' '; 65536];
            let mut wrote = 0;
            while wrote < REGISTRY_CAP * 8 {
                let ok = write!(stream, "10000\r\n").is_ok()
                    && stream.write_all(&block).is_ok()
                    && write!(stream, "\r\n").is_ok();
                if !ok {
                    break;
                }
                wrote += block.len();
            }
            sent.send(wrote).unwrap();
        });
        (url, received)
    }

    // Two workers: the connection closes on a task of its own, which the blocking wait for
    // the server below would otherwise hold up.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_advertised_length_over_the_cap_is_refused_before_the_body() {
        // Headers and no byte of body: a read that waited for one would meet the deadline.
        let (url, _) = serve(|mut stream| {
            request(&mut stream);
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: 1000000000\r\n\r\n"
            );
            let _ = stream.read(&mut [0u8; 1]);
        });
        let why = unreachable(read_index_from(&url, PATIENT).await);
        assert!(why.contains("4 MiB"), "{why}");
    }

    // Two workers: the connection closes on a task of its own, which the blocking wait for
    // the server below would otherwise hold up.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_body_over_the_cap_without_a_length_is_refused_while_it_streams() {
        let (url, wrote) = flood();
        let why = unreachable(read_index_from(&url, PATIENT).await);
        assert!(why.contains("4 MiB"), "{why}");
        let wrote = wrote.recv_timeout(PATIENT).unwrap();
        assert!(wrote < REGISTRY_CAP * 8, "the server finished writing");
    }

    #[tokio::test]
    async fn a_body_that_arrives_slowly_fails_at_the_whole_reads_deadline() {
        let (url, _) = serve(|mut stream| {
            request(&mut stream);
            let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: 500\r\n\r\n");
            while stream.write_all(b" ").is_ok() {
                std::thread::sleep(Duration::from_millis(100));
            }
        });
        let began = Instant::now();
        let why = unreachable(read_index_from(&url, Duration::from_secs(1)).await);
        assert!(why.contains("did not answer in full"), "{why}");
        assert!(began.elapsed() >= Duration::from_secs(1));
        // Well under the 50 seconds the body would take; loose for a loaded machine.
        assert!(began.elapsed() < Duration::from_secs(8));
    }

    #[tokio::test]
    async fn a_body_that_is_not_an_index_is_unreadable_and_not_unreachable() {
        let crowd = json!({"agents": vec![json!({}); MOST_ENTRIES + 1]}).to_string();
        for (body, says) in [("<html>", "not JSON"), (&crowd, "1001 agents")] {
            let body = body.to_string();
            let (url, _) = serve(move |stream| reply(stream, "200 OK", &body));
            match read_index_from(&url, PATIENT).await {
                Err(ReadError::Unreadable(why)) => assert!(why.contains(says), "{why}"),
                other => panic!("{other:?}"),
            }
        }
    }

    #[test]
    fn a_package_this_build_could_not_restate_is_kept_as_unknown() {
        for raw in [
            json!({"package": "x@1", "args": ["--acp", 7]}),
            json!({"package": "x@1", "args": "--acp"}),
            json!({"package": "x@1", "env": {"NEEDED": 1}}),
            json!({"package": "x@1", "env": ["NEEDED"]}),
            json!({"args": ["--acp"]}),
            json!({"package": "-c", "args": ["reboot"]}),
        ] {
            let index = json!({"agents": [{"id": "x", "distribution": {"npx": raw}}]});
            let index = parse_index(&index.to_string()).unwrap();
            assert_eq!(
                index.entries[0].distributions,
                [Distribution::Other {
                    kind: "npx".into(),
                    raw: raw.clone()
                }]
            );
        }
    }

    #[test]
    fn a_binary_this_build_could_not_restate_is_kept_as_unknown() {
        let raw = json!({"darwin-aarch64": {"archive": "a", "cmd": "b", "args": ["--mode", 7]}});
        let index = json!({"agents": [{"id": "x", "distribution": {"binary": raw}}]});
        let index = parse_index(&index.to_string()).unwrap();
        assert!(matches!(
            &index.entries[0].distributions[..],
            [Distribution::Other { kind, .. }] if kind == "binary"
        ));
    }

    #[test]
    fn an_entry_too_large_to_draw_is_counted_and_not_listed() {
        let kinds: serde_json::Map<String, Value> =
            (0..9).map(|n| (format!("kind{n}"), json!({}))).collect();
        let index = json!({"agents": [
            {"id": "long", "description": "\u{200b}".repeat(ENTRY_CAP)},
            {"id": "many", "distribution": kinds},
            {"id": "fine"},
        ]});
        let index = parse_index(&index.to_string()).unwrap();
        assert_eq!(index.entries.len(), 1);
        assert_eq!(index.entries[0].id, "fine");
        assert_eq!(index.unreadable.len(), 2);
    }
}
