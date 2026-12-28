//! An extension's files from a Git address, pinned to a commit (spec 058, slice 3).
//!
//! [`fetch`] connects, and it runs only on the person's press. It
//! answers with the files in memory and leaves nothing on disk; `extensions.rs` draws them on its
//! sheet and installs them as it does a folder's. For a github.com address it also asks GitHub for
//! the repository's number, which a name taken over by somebody else does not keep (#958).
//!
//! [`fetch_index`] is the other: a catalogue's list and its signature, by the same way, on the
//! person's press to read it.
//!
//! **Nothing in the repository gets to run.** The person's own `git` fetches one commit into a
//! bare repository and prints its files. There is never a checkout, so a hook, a filter, LFS and
//! a submodule have no moment to run in, and none of the person's configuration is read.
//!
//! **Git connects where Tervin looked.** The name is looked up once, by the check the preview's
//! internet window has, and `git` is held to the addresses that passed.

use crate::commands::{CommandError, Result};
use crate::preview::{on_the_internet, Site};
use crate::preview_guard::{public_addresses, Internet};
use block_engine::extension::{self, Extension, MAX_FILES, MAX_TOTAL_BYTES};
use git_service::Hunk;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::io::Write;
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::Url;
use tervin_core::binaries::{self, RunFailure};
use tervin_core::requests::{asked, Feature, To};

/// How long all of one press may take. A pack at [`MAX_FETCHED`] needs a second or two on an
/// ordinary line, and past a minute nobody is still looking at the button.
const LIMIT: Duration = Duration::from_secs(60);

/// How long a server may send nothing. Git ends itself then, so one left behind by a Tervin that
/// was killed does not wait for ever.
const STALL_SECONDS: u32 = 20;

/// The most bytes `git` may write to one file, which is the pack while it arrives. Twice what an
/// extension may hold, for the listing and for a repository of other things to be refused by name.
const MAX_FETCHED: u64 = 2 * MAX_TOTAL_BYTES as u64;

/// The most of a listing that is read: [`MAX_FILES`] rows of a kilobyte, which is a long path.
const MAX_LISTING: u64 = MAX_FILES as u64 * 1024;

/// The first Git with `http.curloptResolve`. An older one takes the setting without a word and
/// looks the name up for itself.
const OLDEST_GIT: (u32, u32) = (2, 37);

/// The longest address and the longest name of a branch or tag. Git hosts stop at about 255 for a name.
const MAX_ADDRESS: usize = 2048;
const MAX_REVISION: usize = 255;

/// A catalogue's two files, and the most Tervin reads of each. A thousand entries of about a
/// kilobyte are a megabyte; an OpenSSH signature with an ED25519 key is about 300 bytes.
pub(crate) const INDEX: &str = "index.json";
pub(crate) const SIGNATURE: &str = "index.json.sig";
pub(crate) const MAX_INDEX: u64 = 1024 * 1024;
pub(crate) const MAX_SIGNATURE: u64 = 4096;

/// Where files came from: what the sheet shows, and what an install keeps.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Origin {
    pub address: String,
    /// All forty characters, whatever the person wrote.
    pub commit: String,
    /// What the person wrote, which a check for an update reads again. `None` in a record from
    /// before there was one.
    #[serde(default)]
    pub revision: Option<String>,
    /// GitHub's own number for the repository, or `None` where it is not known: another host, no
    /// usable answer, or a record from before Tervin asked.
    #[serde(default)]
    pub repository: Option<u64>,
}

/// What a press read.
#[derive(Debug, Clone)]
pub struct Fetched {
    pub extension: Extension,
    pub origin: Origin,
    /// GitHub's own number for the account the repository is under, where it is known. A name can
    /// be given up and taken by somebody else, and this cannot.
    pub account: Option<u64>,
}

/// The last few extensions that were read, waiting for an answer. More than one, because a fetch
/// that ends late, or in another window, must not take the files from under the sheet being read.
#[derive(Debug, Default)]
pub struct Held(parking_lot::Mutex<Vec<Fetched>>);

impl Held {
    /// The most kept: one for each of a few windows, at most [`MAX_TOTAL_BYTES`] each.
    const MOST: usize = 4;

    pub fn keep(&self, fetched: Fetched) {
        let mut held = self.0.lock();
        held.push(fetched);
        if held.len() > Self::MOST {
            held.remove(0);
        }
    }

    /// The files a sheet showed: these bytes, from this address, at this commit.
    pub fn take(&self, origin: &Origin, digest: &str) -> Option<Fetched> {
        let mut held = self.0.lock();
        let at = held
            .iter()
            .position(|f| f.origin == *origin && f.extension.digest == digest)?;
        Some(held.remove(at))
    }
}

/// How a fetch reaches the internet.
pub struct Way {
    internet: Internet,
    limit: Duration,
    temp: PathBuf,
    /// The host whose repositories have a number, and where that is asked for.
    github: (String, String),
    /// A test's own server: the port on this machine to use in place of 443, and the certificate
    /// it is signed by. No built Tervin has this field, so nothing outside a test can fill it.
    #[cfg(test)]
    pretend: Option<(u16, PathBuf)>,
}

impl Default for Way {
    fn default() -> Self {
        Self {
            internet: Internet::default(),
            limit: LIMIT,
            temp: std::env::temp_dir(),
            github: ("github.com".into(), "https://api.github.com".into()),
            #[cfg(test)]
            pretend: None,
        }
    }
}

#[cfg(test)]
impl Way {
    /// One with no temporary folder, where Git cannot be given anything.
    pub(crate) fn nowhere() -> Self {
        Self {
            temp: "/nowhere".into(),
            ..Self::default()
        }
    }
}

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("extension_fetch", why)
}

/// The address to fetch from, as Tervin will use and show it.
pub(crate) fn address(typed: &str) -> Result<Url> {
    let url = Url::parse(typed.trim()).ok().filter(|url| {
        on_the_internet(url)
            && url.port().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
            && !url.host_str().is_some_and(|host| host.ends_with('.'))
            && url.as_str().len() <= MAX_ADDRESS
    });
    url.ok_or_else(|| {
        refused(
            "That is not an address Tervin installs from. Write one that starts with https:// and \
             a public site's name, such as https://example.com/name/extension.git, with no user \
             name, no port and nothing after a ? or a #.",
        )
    })
}

pub(crate) fn is_commit(text: &str) -> bool {
    text.len() == 40 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Whether `text` can be a branch's or a tag's name and nothing else to `git`: no pattern, no
/// path upwards and no expression.
fn is_name(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= MAX_REVISION
        && !text.starts_with(['-', '/'])
        && !text.contains("..")
        && !text
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || "*?[]\\^~:".contains(c))
}

/// Read the extension at `typed`, at `revision`: a full commit, or a branch or tag, which is
/// turned into the commit it names now.
pub fn fetch(typed: &str, revision: &str, way: &Way) -> Result<Fetched> {
    let url = address(typed)?;
    let revision = revision.trim();
    if !is_commit(revision) && !is_name(revision) {
        return Err(refused(
            "Write a commit's full 40 characters, or the name of a branch or a tag.",
        ));
    }
    let git = reach(&url, way)?;
    let commit = if is_commit(revision) {
        revision.to_ascii_lowercase()
    } else {
        git.commit_of(revision)?
    };
    git.take(&commit)?;
    let files = git.scratch.0.join("files");
    std::fs::create_dir(&files).map_err(unwritten)?;
    let listed = git.write_files(&commit, &files)?;
    let extension = extension::read(&files).map_err(refused)?;
    // Two folders whose names differ only in capitals are one folder on most Macs, and no write
    // fails: what the sheet lists has to be what the commit lists.
    let found: BTreeSet<&str> = extension.files.iter().map(|f| f.path.as_str()).collect();
    if found != listed.iter().map(String::as_str).collect() {
        return Err(refused(
            "This disk cannot keep that commit's names apart: two of them differ only in capitals \
             or accents. Nothing was installed.",
        ));
    }
    let left = git.deadline.saturating_duration_since(Instant::now());
    let numbers = numbers_of(&url, &way.github, left.min(NUMBER_LIMIT));
    Ok(Fetched {
        extension,
        account: numbers.and_then(|(_, account)| account),
        origin: Origin {
            address: url.to_string(),
            commit,
            revision: Some(revision.to_string()),
            repository: numbers.map(|(repository, _)| repository),
        },
    })
}

/// A catalogue's list and its signature as they are in one commit, not looked at yet.
#[derive(Debug, Clone)]
pub struct Signed {
    pub origin: Origin,
    pub index: Vec<u8>,
    pub signature: Vec<u8>,
}

/// Read the catalogue at `typed`, as its default branch has it now.
pub fn fetch_index(typed: &str, way: &Way) -> Result<Signed> {
    let url = address(typed)?;
    let git = reach(&url, way)?;
    let commit = git.head()?;
    git.take(&commit)?;
    Ok(Signed {
        index: git.file(&commit, INDEX, MAX_INDEX)?,
        signature: git.file(&commit, SIGNATURE, MAX_SIGNATURE)?,
        origin: Origin {
            address: url.to_string(),
            commit,
            revision: None,
            repository: None,
        },
    })
}

/// The person's `git` in an empty repository, held to the public addresses `url` has now.
fn reach(url: &Url, way: &Way) -> Result<Git> {
    let deadline = Instant::now() + way.limit;
    let site = Site {
        host: url.host_str().unwrap_or_default().to_string(),
        port: 443,
    };
    let found = public_addresses(&site, &way.internet).ok_or_else(|| {
        refused(format!(
            "{} was not found, or one of its addresses is on this machine or a private network. \
             Tervin installs from public sites only.",
            site.host
        ))
    })?;

    let git = Git::new(url, &found, way, deadline)?;
    git.run(&["init", "--quiet", "--bare", "--template=", "."], 0)?;
    Ok(git)
}

#[cfg(test)]
impl Way {
    pub(crate) fn look_up_nothing(&mut self) {
        self.internet.look_up = Box::new(|_| Ok(Vec::new()));
    }
}

/// How long GitHub has to answer with a repository's number: a few kilobytes, and the files are
/// already here.
const NUMBER_LIMIT: Duration = Duration::from_secs(10);

/// What the request for a repository's number calls itself. GitHub refuses one with no name, and
/// this one says nothing of Tervin or of this Mac.
const CLIENT_NAME: &str = "repository-check";

/// The owner and the name in `url`, if it is the address of a repository at `host`.
fn at_github<'a>(url: &'a Url, host: &str) -> Option<(&'a str, &'a str)> {
    if url.host_str() != Some(host) {
        return None;
    }
    let mut parts = url.path_segments()?;
    let (owner, name) = (parts.next()?, parts.next()?);
    let rest: Vec<&str> = parts.collect();
    let name = name.strip_suffix(".git").unwrap_or(name);
    // Only a name GitHub gives out, so nothing else in an address becomes a path of the request.
    let plain = |part: &str| {
        !part.is_empty()
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    };
    if !plain(owner) || !plain(name) || !matches!(rest[..], [] | [""]) {
        return None;
    }
    Some((owner, name))
}

/// Whether `address` is one of a repository GitHub has a number for.
pub(crate) fn is_at_github(address: &str, way: &Way) -> bool {
    Url::parse(address).is_ok_and(|url| at_github(&url, &way.github.0).is_some())
}

/// GitHub's number for the repository at `url`, and for the account it is under. `None` is "not known", whatever the reason: every
/// caller has to treat a limit on requests, another host and an unreadable answer alike.
fn numbers_of(
    url: &Url,
    (host, api): &(String, String),
    limit: Duration,
) -> Option<(u64, Option<u64>)> {
    let (owner, name) = at_github(url, host)?;
    let ask = format!("{api}/repos/{owner}/{name}");
    let body = tauri::async_runtime::block_on(async {
        tokio::time::timeout(
            limit,
            crate::newer_version::body_of(Feature::Extensions, &ask, CLIENT_NAME),
        )
        .await
    });
    let body = match body {
        Ok(Ok(body)) => body,
        Ok(Err(why)) => {
            tracing::info!("the repository's number is not known: {why}");
            return None;
        }
        Err(_) => return None,
    };
    let answer: serde_json::Value = serde_json::from_slice(&body).ok()?;
    // Past this the window would round it, and a rounded number is another repository's.
    let number = |of: &serde_json::Value| of.get("id")?.as_u64().filter(|id| *id < 1 << 53);
    Some((number(&answer)?, answer.get("owner").and_then(number)))
}

/// One thing before and after; `None` is a side it is not on.
pub(crate) type Sides<'a, T> = (Option<&'a T>, Option<&'a T>);

/// The differences between each pair of texts, by its place in `pairs`; one with none is absent.
///
/// By the same scrubbed `git` as a fetch, without its network: a line ending or an attribute that
/// the person's own configuration would hide is a difference here.
pub(crate) fn diffs(pairs: &[Sides<'_, [u8]>], way: &Way) -> Result<HashMap<usize, Vec<Hunk>>> {
    if pairs.is_empty() {
        return Ok(HashMap::new());
    }
    let git = Git::start(String::new(), Vec::new(), way, Instant::now() + way.limit)?;
    // Numbered, so no name of the extension's is one Git reads for itself, as `.gitattributes` is.
    for side in ["old", "new"] {
        std::fs::create_dir(git.scratch.0.join(side)).map_err(unwritten)?;
    }
    for (at, (old, new)) in pairs.iter().enumerate() {
        for (side, bytes) in [("old", old), ("new", new)] {
            if let Some(bytes) = bytes {
                let to = git.scratch.0.join(side).join(at.to_string());
                write_new(&to, bytes, false).map_err(unwritten)?;
            }
        }
    }
    let mut command = git.command(&[
        "diff",
        "--no-index",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--text",
        "--unified=3",
        "--",
        "old",
        "new",
    ]);
    command
        .current_dir(&git.scratch.0)
        .env_remove("GIT_DIR")
        // A repository somebody made above the temporary folder has settings of its own.
        .env(
            "GIT_CEILING_DIRECTORIES",
            git.scratch.0.parent().unwrap_or(&git.scratch.0),
        );
    let left = git.deadline.saturating_duration_since(Instant::now());
    let ran = binaries::run_bounded_whole_within(&mut command, left, MAX_FETCHED);
    let printed = match ran {
        // 1 is "they differ".
        Ok((status, printed, _)) if matches!(status.code(), Some(0 | 1)) => printed,
        Ok((_, _, said)) => return Err(refused(why(&String::from_utf8_lossy(&said)))),
        Err(e) => return Err(refused(format!("Git did not compare the files: {e:?}."))),
    };
    let parsed = git_service::parse_unified_diff(&printed).map_err(refused)?;
    let mut found = HashMap::new();
    for file in parsed {
        let at = file.path.rsplit('/').next().and_then(|n| n.parse().ok());
        let Some(at) = at.filter(|at| *at < pairs.len()) else {
            return Err(refused(
                "Git's comparison names a file Tervin did not give it.",
            ));
        };
        let mut hunks = file.hunks;
        for hunk in &mut hunks {
            // The parser leaves out a line's `\r`, for which `raw` is kept. Without it a changed
            // line ending is the same line twice, and `/bin/sh\r` is another program.
            let raw = hunk.raw.split_inclusive(|b| *b == b'\n').skip(1);
            for (line, raw) in hunk.lines.iter_mut().zip(raw) {
                if raw.strip_suffix(b"\n").unwrap_or(raw).ends_with(b"\r") {
                    line.content.push('\r');
                }
            }
        }
        found.insert(at, hunks);
    }
    Ok(found)
}

fn unwritten(e: std::io::Error) -> CommandError {
    refused(format!("Tervin could not write the files it fetched: {e}."))
}

/// A folder only this person can enter, deleted with everything in it however the fetch ends.
pub(crate) struct Scratch(pub(crate) PathBuf);

impl Scratch {
    pub(crate) fn new(under: &Path) -> std::io::Result<Self> {
        use std::os::unix::fs::DirBuilderExt;
        // Resolved, because on a Mac the temporary folder is reached through a link.
        let at = under.canonicalize()?.join(format!(
            "tervin-extension-{}",
            uuid::Uuid::new_v4().simple()
        ));
        // Not `create_private_dir`, which takes a folder somebody else already made.
        std::fs::DirBuilder::new().mode(0o700).create(&at)?;
        Ok(Self(at))
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        if let Err(e) = std::fs::remove_dir_all(&self.0) {
            tracing::warn!("{} could not be deleted: {e}", self.0.display());
        }
    }
}

/// One entry of a commit's listing.
struct Entry {
    path: String,
    id: String,
    bytes: usize,
    /// Git's one mode bit, which is the one a copy carries too.
    executable: bool,
}

/// The person's `git`, in an empty bare repository, with nothing of theirs reaching it.
struct Git {
    program: PathBuf,
    scratch: Scratch,
    url: String,
    config: Vec<String>,
    deadline: Instant,
}

impl Git {
    /// One that is held to `found` for the name in `url`.
    fn new(url: &Url, found: &[IpAddr], way: &Way, deadline: Instant) -> Result<Self> {
        let host = url.host_str().unwrap_or_default();
        let at: Vec<String> = found
            .iter()
            .map(|ip| match ip {
                IpAddr::V4(v4) => v4.to_string(),
                IpAddr::V6(v6) => format!("[{v6}]"),
            })
            .collect();
        #[allow(unused_mut, reason = "only a test changes them")]
        let (mut remote, mut pin) = (url.to_string(), format!("{host}:443:{}", at.join(",")));
        let mut config: Vec<String> = [
            // A redirect is another address, which nobody checked. Off also refuses the
            // alternates a server can name to a Git that walks it file by file.
            "http.followRedirects=false",
            "http.proxy=",
            "credential.helper=",
            "core.askPass=",
            "core.hooksPath=/dev/null",
            // One file however small, so the limit on a file's size is one on what arrives.
            "fetch.unpackLimit=1",
            // Past this a file is streamed and not held whole.
            "core.bigFileThreshold=1m",
            "transfer.bundleURI=false",
            "gc.auto=0",
            "maintenance.auto=false",
            "http.lowSpeedLimit=1",
        ]
        .map(String::from)
        .into();
        config.push(format!("http.lowSpeedTime={STALL_SECONDS}"));
        #[cfg(test)]
        if let Some((port, root)) = &way.pretend {
            let mut there = url.clone();
            let _ = there.set_port(Some(*port));
            remote = there.to_string();
            pin = format!("{host}:{port}:127.0.0.1");
            config.push(format!("http.sslCAInfo={}", root.display()));
        }
        config.push(format!("http.curloptResolve={pin}"));

        let git = Self::start(remote, config, way, deadline)?;
        let said = git.run(&["version"], 1024)?;
        match version(&said) {
            Some(version) if version >= OLDEST_GIT => Ok(git),
            _ => Err(refused(format!(
                "Installing from an address needs Git {}.{} or later, because an earlier one \
                 cannot be held to the address Tervin checked. {} says: {}",
                OLDEST_GIT.0,
                OLDEST_GIT.1,
                git.program.display(),
                String::from_utf8_lossy(&said).trim()
            ))),
        }
    }

    fn start(url: String, config: Vec<String>, way: &Way, deadline: Instant) -> Result<Self> {
        let located = binaries::locate("git");
        let Some(program) = located.path() else {
            return Err(refused(located.note("git").unwrap_or_default()));
        };
        let git = Self {
            program: program.to_path_buf(),
            scratch: Scratch::new(&way.temp).map_err(unwritten)?,
            url,
            config,
            deadline,
        };
        for folder in ["home", "repository"] {
            std::fs::create_dir(git.scratch.0.join(folder)).map_err(unwritten)?;
        }
        Ok(git)
    }

    fn command(&self, args: &[&str]) -> Command {
        let home = self.scratch.0.join("home");
        let mut command = Command::new(&self.program);
        for setting in &self.config {
            command.args(["-c", setting]);
        }
        command
            .args(args)
            .current_dir(self.scratch.0.join("repository"))
            .stdin(Stdio::null())
            // Cleared first: a proxy, a `GIT_*` and a certificate setting are all variables.
            .env_clear()
            .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
            .env("LC_ALL", "C")
            // Empty, and set: `curl` looks for `.netrc` in the account's own home when it is not.
            .env("HOME", &home)
            .env("XDG_CONFIG_HOME", &home)
            .env("TMPDIR", &home)
            .env("GIT_DIR", ".")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_ATTR_NOSYSTEM", "1")
            .env("GIT_ALLOW_PROTOCOL", "https")
            .env("GIT_TERMINAL_PROMPT", "0");
        // SAFETY: between `fork` and `exec`, where only async-signal-safe calls are allowed:
        // `setrlimit` is, and the error is an integer from `errno`.
        unsafe {
            use std::os::unix::process::CommandExt;
            command.pre_exec(|| {
                let most = libc::rlimit {
                    rlim_cur: MAX_FETCHED,
                    rlim_max: MAX_FETCHED,
                };
                if libc::setrlimit(libc::RLIMIT_FSIZE, &most) == -1 {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            });
        }
        command
    }

    /// Run `git` and answer with what it printed, at most `most` bytes, or say why not.
    fn run(&self, args: &[&str], most: u64) -> Result<Vec<u8>> {
        self.answer(&mut self.command(args), most)
    }

    fn answer(&self, command: &mut Command, most: u64) -> Result<Vec<u8>> {
        let left = self.deadline.saturating_duration_since(Instant::now());
        match binaries::run_bounded_whole_within(command, left, most) {
            Ok((status, printed, _)) if status.success() => Ok(printed),
            Ok(_) if self.reached_the_bound() => Err(refused(format!(
                "That commit is more than {MAX_FETCHED} bytes to fetch, so Tervin stopped. An \
                 extension holds at most {MAX_TOTAL_BYTES} bytes."
            ))),
            Ok((_, _, said)) => Err(refused(why(&String::from_utf8_lossy(&said)))),
            Err(RunFailure::TimedOut) => Err(refused(
                "Reading that address took too long, so Tervin stopped. Nothing was installed.",
            )),
            Err(RunFailure::Overflow { .. }) => Err(refused(format!(
                "That repository lists more than Tervin reads. An extension holds at most \
                 {MAX_FILES} files."
            ))),
            Err(RunFailure::NotStarted(e)) => Err(refused(format!("Git did not start: {e}."))),
        }
    }

    /// Whether the pack was cut off at [`MAX_FETCHED`]. The file is asked and not Git, which says
    /// only that it could not read what its own helper wrote.
    fn reached_the_bound(&self) -> bool {
        std::fs::read_dir(self.scratch.0.join("repository/objects/pack")).is_ok_and(|packs| {
            packs
                .flatten()
                .any(|pack| pack.metadata().is_ok_and(|m| m.len() >= MAX_FETCHED))
        })
    }

    /// Fetch `commit` alone, and see that it is one.
    fn take(&self, commit: &str) -> Result<()> {
        asked(Feature::Extensions, "git", To::Url(&self.url));
        self.run(
            &[
                "fetch",
                "--quiet",
                "--no-progress",
                "--depth=1",
                "--no-tags",
                "--no-recurse-submodules",
                "--no-write-fetch-head",
                "--",
                &self.url,
                commit,
            ],
            0,
        )?;
        if self.run(&["cat-file", "-t", commit], 64)?.trim_ascii() != b"commit" {
            return Err(refused(format!("{commit} is not a commit.")));
        }
        Ok(())
    }

    /// The commit the default branch is at now.
    fn head(&self) -> Result<String> {
        asked(Feature::Extensions, "git", To::Url(&self.url));
        let printed = self.run(&["ls-remote", "--", &self.url, "HEAD"], MAX_LISTING)?;
        String::from_utf8_lossy(&printed)
            .lines()
            .filter_map(|line| line.split_once('\t'))
            .find(|(id, name)| *name == "HEAD" && is_commit(id))
            .map(|(id, _)| id.to_string())
            .ok_or_else(|| refused("That repository has no default branch to read."))
    }

    /// The bytes of the file `name` at the top of `commit`, at most `most` of them.
    fn file(&self, commit: &str, name: &str, most: u64) -> Result<Vec<u8>> {
        let at = format!("{commit}:{name}");
        let size = self.run(&["cat-file", "-s", &at], 64).map_err(|why| {
            refused(format!(
                "Tervin could not read {name} at the top of that repository, and a catalogue has \
                 {INDEX} and {SIGNATURE} there. {}",
                why.message
            ))
        })?;
        let size = String::from_utf8_lossy(&size);
        if size
            .trim()
            .parse::<u64>()
            .ok()
            .is_none_or(|size| size > most)
        {
            return Err(refused(format!(
                "{name} is {} bytes, and Tervin reads at most {most}.",
                size.trim()
            )));
        }
        self.run(&["cat-file", "blob", &at], most)
    }

    /// The commit the branch or the tag called `name` is at now.
    fn commit_of(&self, name: &str) -> Result<String> {
        let branch = format!("refs/heads/{name}");
        let tag = format!("refs/tags/{name}");
        let peeled = format!("{tag}^{{}}");
        let args = ["ls-remote", "--", &self.url, &branch, &tag, &peeled];
        asked(Feature::Extensions, "git", To::Url(&self.url));
        let printed = self.run(&args, MAX_LISTING)?;
        let printed = String::from_utf8_lossy(&printed);
        // Matched whole: `git` takes each as the end of a longer name too.
        let at = |wanted: &str| {
            printed
                .lines()
                .filter_map(|line| line.split_once('\t'))
                .find(|(id, name)| *name == wanted && is_commit(id))
                .map(|(id, _)| id.to_string())
        };
        // An annotated tag is an object of its own, and the peeled row is what it is on.
        let found: BTreeSet<String> = [at(&branch), at(&peeled).or_else(|| at(&tag))]
            .into_iter()
            .flatten()
            .collect();
        let mut found = found.into_iter();
        match (found.next(), found.next()) {
            (Some(commit), None) => Ok(commit),
            (None, _) => Err(refused(format!(
                "That repository has no branch or tag called {name}. A commit is written with all \
                 40 of its characters."
            ))),
            _ => Err(refused(format!(
                "That repository has a branch and a tag called {name}, on different commits. Write \
                 the commit you want."
            ))),
        }
    }

    /// Write the files of `commit` under `to` and answer with their names, refusing the whole of it for an entry that is no
    /// file or has a name that leaves the folder.
    fn write_files(&self, commit: &str, to: &Path) -> Result<Vec<String>> {
        let listing = self.run(
            &["ls-tree", "-r", "-z", "-l", "--full-tree", commit],
            MAX_LISTING,
        )?;
        let entries = entries(&listing).map_err(refused)?;
        // A file and not a pipe, so nothing has to write while the output is being read.
        let ids = self.scratch.0.join("ids");
        let wanted: String = entries.iter().map(|e| format!("{}\n", e.id)).collect();
        std::fs::write(&ids, wanted).map_err(unwritten)?;
        let mut command = self.command(&["cat-file", "--batch"]);
        command.stdin(std::fs::File::open(&ids).map_err(unwritten)?);
        // Each file has one line before it, an id and a size, and one byte after.
        let most = MAX_TOTAL_BYTES as u64 + MAX_LISTING;
        let printed = self.answer(&mut command, most)?;
        let mut rest = printed.as_slice();
        for entry in &entries {
            let head = format!("{} blob {}\n", entry.id, entry.bytes);
            let bytes = rest
                .strip_prefix(head.as_bytes())
                .and_then(|after| after.split_at_checked(entry.bytes))
                .and_then(|(bytes, after)| Some((bytes, after.strip_prefix(b"\n")?)));
            let Some((bytes, after)) = bytes else {
                return Err(refused(format!(
                    "Git did not print {} as it listed it.",
                    entry.path
                )));
            };
            rest = after;
            write_new(&to.join(&entry.path), bytes, entry.executable).map_err(|e| {
                refused(format!(
                    "{} could not be written beside the other files: {e}. On most Macs two names \
                     that differ only in capitals are one file.",
                    entry.path
                ))
            })?;
        }
        Ok(entries.into_iter().map(|entry| entry.path).collect())
    }
}

/// Write a file that must not be there yet: a name the disk takes for another's would otherwise
/// replace it without a word.
fn write_new(at: &Path, bytes: &[u8], executable: bool) -> std::io::Result<()> {
    use std::os::unix::fs::OpenOptionsExt;
    if let Some(parent) = at.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(if executable { 0o700 } else { 0o600 })
        .open(at)?
        .write_all(bytes)
}

/// `git version 2.50.1 (Apple Git-155)`, as its first two numbers.
fn version(said: &[u8]) -> Option<(u32, u32)> {
    let said = std::str::from_utf8(said).ok()?;
    let mut numbers = said.strip_prefix("git version ")?.split('.');
    Some((
        numbers.next()?.parse().ok()?,
        numbers.next()?.trim().parse().ok()?,
    ))
}

/// The files in `ls-tree -r -z -l`'s output, or why the commit cannot be an extension.
fn entries(listing: &[u8]) -> std::result::Result<Vec<Entry>, String> {
    let mut found = Vec::new();
    let mut total = 0usize;
    for row in listing.split(|b| *b == 0).filter(|row| !row.is_empty()) {
        let row = std::str::from_utf8(row)
            .map_err(|_| "A file in that commit has a name that is not text.".to_string())?;
        let unread = || format!("Tervin could not read this line of Git's: {row:?}.");
        let (fields, path) = row.split_once('\t').ok_or_else(unread)?;
        let mut fields = fields.split_ascii_whitespace();
        let (mode, _kind, id, size) = (fields.next(), fields.next(), fields.next(), fields.next());
        let leaves = path
            .split('/')
            .any(|part| matches!(part, "" | "." | "..") || part.eq_ignore_ascii_case(".git"));
        if leaves {
            return Err(format!(
                "{path:?} is a name that leaves the folder or belongs to Git. Nothing was \
                 installed."
            ));
        }
        match mode {
            Some("100644" | "100755" | "100664") => {}
            Some("120000") => {
                return Err(format!(
                    "{path} is a link. An extension holds files only, so that what you agree to is \
                     what is in it."
                ))
            }
            Some("160000") => {
                return Err(format!(
                    "{path} is a submodule, another repository. Tervin fetches the one you named \
                     and no other."
                ))
            }
            _ => return Err(format!("{path} is not a file.")),
        }
        let (Some(id), Some(bytes)) = (id, size.and_then(|s| s.parse().ok())) else {
            return Err(unread());
        };
        total = total.saturating_add(bytes);
        if total > MAX_TOTAL_BYTES {
            return Err(format!(
                "Its files are more than {MAX_TOTAL_BYTES} bytes together, which is as much as \
                 Tervin takes."
            ));
        }
        if found.len() == MAX_FILES {
            return Err(format!("It holds more than {MAX_FILES} files."));
        }
        found.push(Entry {
            path: path.to_string(),
            id: id.to_string(),
            bytes,
            executable: mode == Some("100755"),
        });
    }
    Ok(found)
}

/// Why `git` failed, from what it printed. The last is its own line, which can hold the server's
/// words, so it is said to be Git's.
fn why(said: &str) -> String {
    let has = |text: &str| said.contains(text);
    if has("terminal prompts disabled") || has("Authentication failed") {
        return "The server asked who you are. Tervin sends no sign-in, so it reads public \
                repositories only. Many servers also answer this way for one that is not there."
            .into();
    }
    let line = said
        .lines()
        .rev()
        .find(|line| line.starts_with("fatal: ") || line.starts_with("error: "))
        .or_else(|| said.lines().last())
        .unwrap_or("nothing");
    let line: String = line.chars().take(300).collect();
    if ["301", "302", "303", "307", "308"]
        .iter()
        .any(|code| has(&format!("returned error: {code}")))
    {
        return format!(
            "The server sent Tervin on to another address, and Tervin does not follow. The \
             repository may have moved, or its address may need .git at the end. Git said: {line}"
        );
    }
    format!("Git could not read that address. It said: {line}")
}

/// Against `git http-backend`, the server's half of Git itself, over TLS from this file.
///
/// The rule refuses this machine, so each test's [`Way`] answers the lookup with a public address
/// and then points `git` at this file's port, where the rule would have pinned that address. Both
/// fields are private and the second exists under `cfg(test)` alone. Nothing leaves this machine.
#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::extension_update::Publisher;
    use crate::extensions::{self, Source};
    use block_engine::Store;
    use rustls::pki_types::pem::PemObject;
    use rustls::pki_types::{CertificateDer, PrivateKeyDer};
    use std::io::{BufRead, BufReader, Read};
    use std::net::{Ipv4Addr, TcpListener, TcpStream};
    use std::sync::{Arc, Mutex};

    pub(crate) const HOST: &str = "code.example.com";
    const MANIFEST: &str =
        "[extension]\nid = \"example-dev.release\"\nversion = \"1.0.0\"\napi = 0\n";
    const COMMANDS: &str = "[[command]]\nname = \"Logs\"\ncommand = \"tail -f a.log\"\n";

    pub(crate) struct Bench {
        held: tempfile::TempDir,
        port: u16,
        /// The first line of each request.
        asked: Arc<Mutex<Vec<String>>>,
    }

    impl Bench {
        /// One served repository holding a good extension on `main`.
        pub(crate) fn new() -> Self {
            let held = tempfile::tempdir().unwrap();
            let at = held.path();
            for folder in ["served", "work", "temp"] {
                std::fs::create_dir(at.join(folder)).unwrap();
            }
            let made = Command::new("/usr/bin/openssl")
                .args([
                    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30",
                ])
                .args([
                    "-subj",
                    "/CN=code.example.com",
                    "-keyout",
                    "key.pem",
                    "-out",
                    "root.pem",
                ])
                .args(["-addext", "subjectAltName=DNS:code.example.com"])
                .current_dir(at)
                .output()
                .unwrap();
            assert!(made.status.success(), "{made:?}");
            let config = rustls::ServerConfig::builder_with_provider(Arc::new(
                #[allow(deprecated, reason = "this server only has to be one Git can speak to")]
                rustls::crypto::ring::default_provider(),
            ))
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(
                vec![CertificateDer::from_pem_file(at.join("root.pem")).unwrap()],
                PrivateKeyDer::from_pem_file(at.join("key.pem")).unwrap(),
            )
            .unwrap();
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
            let port = listener.local_addr().unwrap().port();
            let asked = Arc::new(Mutex::new(Vec::new()));
            let (config, served, log) = (Arc::new(config), at.join("served"), asked.clone());
            std::thread::spawn(move || {
                for stream in listener.incoming().flatten() {
                    let (config, served, log) = (config.clone(), served.clone(), log.clone());
                    // A client that hung up is its own business.
                    std::thread::spawn(move || answer(stream, config, &served, port, &log).ok());
                }
            });
            let bench = Self { held, port, asked };
            bench.git(&["init", "-q", "-b", "main"], None);
            bench.put("extension.toml", MANIFEST);
            bench.put("commands.toml", COMMANDS);
            bench.commit("one");
            bench
        }

        pub(crate) fn at(&self, path: &str) -> PathBuf {
            self.held.path().join(path)
        }

        pub(crate) fn git(&self, args: &[&str], input: Option<&[u8]>) -> String {
            let stdin = self.at("stdin");
            std::fs::write(&stdin, input.unwrap_or_default()).unwrap();
            let out = Command::new("git")
                .args(["-c", "user.name=t", "-c", "user.email=t@example.com"])
                .args(["-c", "protocol.file.allow=always"])
                .args(args)
                .current_dir(self.at("work"))
                .stdin(std::fs::File::open(&stdin).unwrap())
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .output()
                .unwrap();
            assert!(out.status.success(), "git {args:?}: {out:?}");
            String::from_utf8(out.stdout).unwrap().trim().to_string()
        }

        pub(crate) fn put(&self, path: &str, text: impl AsRef<[u8]>) {
            let to = self.at("work").join(path);
            std::fs::create_dir_all(to.parent().unwrap()).unwrap();
            std::fs::write(to, text).unwrap();
        }

        /// Commit what is in the work folder and serve it.
        pub(crate) fn commit(&self, message: &str) -> String {
            self.git(&["add", "-A"], None);
            self.git(&["commit", "-q", "-m", message], None);
            let commit = self.git(&["rev-parse", "HEAD"], None);
            self.serve();
            commit
        }

        fn serve(&self) {
            let served = self.at("served/ext.git");
            let _ = std::fs::remove_dir_all(&served);
            let served = served.display().to_string();
            self.git(&["clone", "-q", "--mirror", ".", &served], None);
        }

        /// Serve a commit of one tree, written byte for byte: what no `git add` would make.
        fn serve_tree(&self, rows: &[(&str, &str, &str)]) {
            let mut tree = Vec::new();
            for (mode, name, id) in rows {
                tree.extend(format!("{mode} {name}\0").bytes());
                tree.extend(
                    (0..40)
                        .step_by(2)
                        .map(|i| u8::from_str_radix(&id[i..i + 2], 16).unwrap()),
                );
            }
            let args = ["hash-object", "-t", "tree", "-w", "--literally", "--stdin"];
            let tree = self.git(&args, Some(&tree));
            let commit = self.git(&["commit-tree", "-m", "x", &tree], None);
            self.git(&["update-ref", "refs/heads/main", &commit], None);
            // Copied, because a clone would look at it first.
            let served = self.at("served/ext.git");
            let _ = std::fs::remove_dir_all(&served);
            let done = Command::new("cp")
                .arg("-R")
                .arg(self.at("work/.git"))
                .arg(served)
                .status();
            assert!(done.unwrap().success());
        }

        fn blob(&self, text: &str) -> String {
            self.git(&["hash-object", "-w", "--stdin"], Some(text.as_bytes()))
        }

        pub(crate) fn way(&self) -> Way {
            self.way_where("93.184.216.34")
        }

        /// One that takes this host for GitHub, with `api` to ask for a repository's number.
        pub(crate) fn way_to(&self, api: &Api) -> Way {
            Way {
                github: (HOST.into(), api.at.clone()),
                ..self.way()
            }
        }

        fn way_where(&self, name_is_at: &'static str) -> Way {
            Way {
                internet: Internet {
                    look_up: Box::new(move |name| {
                        assert_eq!(name, HOST);
                        Ok(name_is_at
                            .split(' ')
                            .map(|ip| ip.parse().unwrap())
                            .collect())
                    }),
                    ..Internet::default()
                },
                limit: LIMIT,
                temp: self.at("temp"),
                github: ("github.com".into(), "http://127.0.0.1:1".into()),
                pretend: Some((self.port, self.at("root.pem"))),
            }
        }

        pub(crate) fn asked(&self) -> Vec<String> {
            self.asked.lock().unwrap().clone()
        }

        fn fetch(&self, revision: &str) -> Result<Fetched> {
            self.fetch_from("ext.git", revision, &self.way())
        }

        fn fetch_from(&self, path: &str, revision: &str, way: &Way) -> Result<Fetched> {
            let got = fetch(&format!("https://{HOST}/{path}"), revision, way);
            // However it ended.
            let left: Vec<_> = std::fs::read_dir(self.at("temp")).unwrap().collect();
            assert!(left.is_empty(), "left behind: {left:?}");
            got
        }

        fn refusal(&self) -> String {
            self.fetch("main").unwrap_err().message
        }
    }

    /// One request, answered by `git http-backend` unless its path is one of the tests' own.
    fn answer(
        stream: TcpStream,
        config: Arc<rustls::ServerConfig>,
        served: &Path,
        port: u16,
        log: &Mutex<Vec<String>>,
    ) -> std::io::Result<()> {
        let session = rustls::ServerConnection::new(config).unwrap();
        let mut stream = BufReader::new(rustls::StreamOwned::new(session, stream));
        let mut head = Vec::new();
        loop {
            let mut line = String::new();
            if stream.read_line(&mut line)? == 0 {
                return Ok(());
            }
            if line.trim().is_empty() {
                break;
            }
            head.push(line.trim().to_string());
        }
        log.lock().unwrap().push(head[0].clone());
        for line in &head {
            let name = line.split(':').next().unwrap().to_ascii_lowercase();
            if name.contains("authorization") || name == "cookie" {
                log.lock().unwrap().push(format!("sent {line}"));
            }
        }
        let header = |name: &str| {
            head.iter()
                .filter_map(|line| line.split_once(": "))
                .find(|(known, _)| known.eq_ignore_ascii_case(name))
                .map(|(_, value)| value.to_string())
                .unwrap_or_default()
        };
        let mut words = head[0].split(' ');
        let (method, target) = (words.next().unwrap(), words.next().unwrap());
        let (path, query) = target.split_once('?').unwrap_or((target, ""));
        let mut send = |bytes: &[u8]| {
            stream.get_mut().write_all(bytes)?;
            stream.get_mut().flush()
        };
        if path.starts_with("/stalls") {
            std::thread::sleep(Duration::from_secs(30));
            return Ok(());
        }
        if path.starts_with("/private") {
            return send(b"HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"x\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        }
        if let Some(rest) = target.strip_prefix("/moved") {
            // The same server under a local address, which answers if anything asks it.
            return send(format!("HTTP/1.1 302 Found\r\nLocation: https://127.0.0.1:{port}{rest}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes());
        }
        let mut body = vec![0; header("content-length").parse().unwrap_or(0)];
        stream.read_exact(&mut body)?;
        let mut backend = Command::new("git")
            .arg("http-backend")
            .env("GIT_PROJECT_ROOT", served)
            .env("GIT_HTTP_EXPORT_ALL", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("REQUEST_METHOD", method)
            .env("PATH_INFO", path)
            .env("QUERY_STRING", query)
            .env("CONTENT_TYPE", header("content-type"))
            .env("CONTENT_LENGTH", body.len().to_string())
            .env("HTTP_CONTENT_ENCODING", header("content-encoding"))
            .env("GIT_PROTOCOL", header("git-protocol"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        backend.stdin.take().unwrap().write_all(&body)?;
        let mut out = Vec::new();
        backend.stdout.take().unwrap().read_to_end(&mut out)?;
        backend.wait()?;
        let split = out.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
        let cgi = String::from_utf8_lossy(&out[..split]).into_owned();
        let status = cgi
            .lines()
            .find_map(|line| line.strip_prefix("Status: "))
            .unwrap_or("200 OK");
        let stream = stream.get_mut();
        write!(
            stream,
            "HTTP/1.1 {status}\r\nConnection: close\r\n{cgi}\r\n\r\n"
        )?;
        stream.write_all(&out[split + 4..])?;
        stream.conn.send_close_notify();
        stream.flush()
    }

    #[test]
    fn a_commit_a_branch_and_a_tag_each_end_as_the_one_full_commit_and_its_files() {
        let bench = Bench::new();
        let first = bench.git(&["rev-parse", "HEAD"], None);
        bench.git(&["tag", "-a", "v1", "-m", "v1"], None);
        bench.put("LICENSE", "MIT");
        let second = bench.commit("two");
        // A longer name that ends in the same words is another branch.
        bench.git(
            &["update-ref", "refs/heads/x/refs/heads/other", &first],
            None,
        );
        bench.serve();

        for (asked, commit, files) in [
            ("main", &second, 3),
            ("v1", &first, 2),
            (first.as_str(), &first, 2),
            (&second.to_ascii_uppercase(), &second, 3),
        ] {
            let got = bench.fetch(asked).unwrap();
            assert_eq!(&got.origin.commit, commit, "{asked}");
            assert_eq!(got.origin.address, format!("https://{HOST}/ext.git"));
            assert_eq!(got.extension.files.len(), files, "{asked}");
        }
        for (asked, says) in [
            ("other", "no branch or tag called other"),
            (&first[..12], "all 40 of its characters"),
            (&bench.git(&["rev-parse", "v1"], None), "is not a commit"),
            (
                "0123456789012345678901234567890123456789",
                "Git could not read",
            ),
        ] {
            let why = bench.fetch(asked).unwrap_err().message;
            assert!(why.contains(says), "{asked}: {why}");
        }
        bench.git(&["update-ref", "refs/heads/v1", &second], None);
        bench.serve();
        assert!(bench
            .fetch("v1")
            .unwrap_err()
            .message
            .contains("a branch and a tag"));
    }

    #[test]
    fn what_was_fetched_is_installed_through_the_same_sheet_and_the_row_says_from_where() {
        let bench = Bench::new();
        let commit = bench.git(&["rev-parse", "HEAD"], None);
        let store = Store::open_in_memory().unwrap();
        let root = bench.at("extensions");
        let fetched = bench.fetch("main").unwrap();
        let connections = bench.asked().len();
        let sheet = extensions::sheet_of_fetched(&store, &root, &fetched, &bench.way()).unwrap();
        let origin = sheet.origin.clone().unwrap();
        assert_eq!(origin.commit, commit);
        // The digest a folder with the same files has.
        std::fs::remove_dir_all(bench.at("work/.git")).unwrap();
        let folder = extensions::inspect(&store, &root, &bench.at("work"), &bench.way()).unwrap();
        assert_eq!(
            (folder.digest.as_str(), folder.origin),
            (sheet.digest.as_str(), None)
        );

        // Files that are not held, from another address or other ones, install nothing.
        let other = Origin {
            commit: "0".repeat(40),
            ..origin.clone()
        };
        let held = Held::default();
        let install = |from: &Origin, digest: &str| {
            extensions::install_fetched(&store, &root, &held, from, digest, None, |_| Ok(()))
        };
        assert!(install(&origin, &sheet.digest).is_err());
        held.keep(fetched.clone());
        // One read later, in another window, does not take the first's place.
        let late = Fetched {
            origin: other.clone(),
            ..fetched
        };
        held.keep(late);
        let elsewhere = Origin {
            address: "https://code.example.com/other.git".into(),
            ..origin.clone()
        };
        for (from, digest) in [(&elsewhere, sheet.digest.as_str()), (&origin, "other")] {
            assert_eq!(install(from, digest).unwrap_err().code, "extension_changed");
        }
        assert!(extensions::list(&store, &root).unwrap().is_empty());

        install(&origin, &sheet.digest).unwrap();
        assert_eq!(bench.asked().len(), connections, "installing connected");
        let row = |store: &Store| extensions::list(store, &root).unwrap().remove(0);
        let kept = row(&store).origin.unwrap();
        assert_eq!(kept.from, Source::Git(origin));
        assert!(!kept.at.is_empty());

        // A copy that changed is not that commit any more.
        let license = root.join("example-dev.release/extension.toml");
        std::fs::write(&license, format!("{MANIFEST}\n")).unwrap();
        assert_eq!(row(&store).origin, None);
        std::fs::write(&license, MANIFEST).unwrap();
        assert!(row(&store).origin.is_some());

        // The same files from a folder say so, and the window cannot write the record.
        let again = extensions::inspect(&store, &root, &bench.at("work"), &bench.way()).unwrap();
        let over = again.replaces.as_deref();
        extensions::install(&store, &root, &bench.at("work"), &sheet.digest, over).unwrap();
        assert_eq!(row(&store).problem, None);
        let from = row(&store).origin.unwrap().from;
        assert!(matches!(from, Source::Folder { .. }), "{from:?}");
        let key = format!("{}example-dev.release", extensions::ORIGIN_PREFIX);
        let refused = crate::commands::write_setting(&store, &key, "{}").unwrap_err();
        assert_eq!(refused.code, "reserved_setting");
    }

    #[test]
    fn a_program_in_a_commit_can_be_run_and_has_the_digest_its_folder_has() {
        use std::os::unix::fs::PermissionsExt;
        let bench = Bench::new();
        let program = "[program]\ncommand = [\"bin/run\"]\n";
        bench.put("extension.toml", format!("{MANIFEST}{program}"));
        bench.put("bin/run", "#!/bin/sh\n");
        bench.commit("a program nobody may run");
        let why = bench.refusal();
        assert!(why.contains("its executable bit is off"), "{why}");
        let mode = std::fs::Permissions::from_mode(0o755);
        std::fs::set_permissions(bench.at("work/bin/run"), mode).unwrap();
        bench.commit("one that can be run");
        let got = bench.fetch("main").unwrap().extension;
        assert!(got.manifest.program.is_some());
        std::fs::remove_dir_all(bench.at("work/.git")).unwrap();
        let folder = bench.at("work").canonicalize().unwrap();
        assert_eq!(extension::read(&folder).unwrap().digest, got.digest);
    }

    #[test]
    fn an_address_that_is_not_plain_https_to_a_public_name_is_refused_before_a_lookup() {
        let bench = Bench::new();
        for typed in [
            "http://code.example.com/ext.git",
            "ssh://code.example.com/ext.git",
            "git@code.example.com:ext.git",
            "ext::sh -c x",
            "file:///tmp/ext.git",
            "/tmp/ext.git",
            "code.example.com/ext.git",
            "--upload-pack=x",
            "https://me@code.example.com/ext.git",
            // In two pieces, or a scan for secrets takes it for one.
            concat!("https://me:word", "@code.example.com/ext.git"),
            "https://code.example.com:8443/ext.git",
            "https://code.example.com./ext.git",
            "https://code.example.com/ext.git?x=1",
            "https://code.example.com/ext.git#x",
            "https://127.0.0.1/ext.git",
            "https://2130706433/ext.git",
            "https://[::1]/ext.git",
            "https://localhost/ext.git",
            "https://printer.local/ext.git",
        ] {
            let mut way = bench.way();
            way.internet.look_up = Box::new(|name| panic!("looked up {name}"));
            let why = fetch(typed, "main", &way).unwrap_err().message;
            assert!(
                why.contains("not an address Tervin installs from"),
                "{typed}: {why}"
            );
        }
        for revision in [
            "",
            "-x",
            "--all",
            "a..b",
            "ma*n",
            "main^{tree}",
            "a b",
            "HEAD~1",
            "x:y",
        ] {
            let why = bench.fetch(revision).unwrap_err().message;
            assert!(why.contains("Write a commit"), "{revision}: {why}");
        }
        assert!(bench.asked().is_empty());
    }

    #[test]
    fn a_public_name_with_any_address_that_is_not_public_is_refused_and_nothing_connects() {
        let bench = Bench::new();
        for at in [
            "127.0.0.1",
            "10.0.0.8",
            "192.168.1.4",
            "169.254.169.254",
            "100.64.0.1",
            "::1",
            "fe80::1",
            "fd00::1",
            "::ffff:127.0.0.1",
            "93.184.216.34 10.0.0.8",
            "",
        ] {
            let way = bench.way_where(at);
            let got = if at.is_empty() {
                let mut none = bench.way();
                none.internet.look_up = Box::new(|_| Ok(Vec::new()));
                bench.fetch_from("ext.git", "main", &none)
            } else {
                bench.fetch_from("ext.git", "main", &way)
            };
            let why = got.unwrap_err().message;
            assert!(why.contains("public sites only"), "{at}: {why}");
        }
        assert!(bench.asked().is_empty());
    }

    #[test]
    fn git_is_held_to_the_address_that_was_checked_and_looks_nothing_up() {
        let bench = Bench::new();
        // The shipped way, given two addresses that passed the check.
        let git = Git::new(
            &address("https://code.example.com/ext.git").unwrap(),
            &[
                "93.184.216.34".parse().unwrap(),
                "2606:2800:220:1::1".parse().unwrap(),
            ],
            &Way {
                temp: bench.at("temp"),
                ..Way::default()
            },
            Instant::now() + LIMIT,
        )
        .unwrap();
        assert!(git.config.contains(
            &"http.curloptResolve=code.example.com:443:93.184.216.34,[2606:2800:220:1::1]".into()
        ));
        assert_eq!(git.url, "https://code.example.com/ext.git");
        drop(git);
        // And the setting works in this Git: no resolver knows this name, and it was reached.
        assert!(bench.fetch("main").is_ok());
    }

    #[test]
    fn nothing_of_the_persons_git_configuration_or_environment_reaches_it() {
        let bench = Bench::new();
        let url = address("https://code.example.com/ext.git").unwrap();
        let found = ["93.184.216.34".parse().unwrap()];
        let git = Git::new(&url, &found, &bench.way(), Instant::now() + LIMIT).unwrap();
        git.run(&["init", "-q", "--bare", "--template=", "."], 0)
            .unwrap();
        let args = ["config", "--list", "--show-scope"];
        let said = String::from_utf8(git.run(&args, 64 * 1024).unwrap()).unwrap();
        let settings: Vec<&str> = said
            .lines()
            .filter(|line| !line.starts_with("command\t") && !line.starts_with("local\tcore."))
            .collect();
        // Apple's Git reads one file of its own whatever it is told, for a credential helper and a
        // branch name. The empty helper, read last, takes the first back.
        for line in &settings {
            assert!(
                line.ends_with("credential.helper=osxkeychain")
                    || line.contains("init.defaultbranch=main"),
                "{line}"
            );
        }
        assert!(said.trim_end().contains("command\tcredential.helper=\n"));
        assert!(!git.scratch.0.join("repository/hooks").exists());
        let command = git.command(&["x"]);
        assert!(command
            .get_envs()
            .all(|(name, _)| !name.to_string_lossy().to_lowercase().contains("proxy")));
    }

    #[test]
    fn a_link_a_submodule_and_a_name_that_leaves_the_folder_are_refused_by_name() {
        let bench = Bench::new();
        let manifest = bench.blob(MANIFEST);
        let commands = bench.blob(COMMANDS);
        let head = bench.git(&["rev-parse", "HEAD"], None);
        let up = bench.at("temp/escaped");
        for (mode, name, says) in [
            ("120000", "notes.md", "notes.md is a link"),
            ("160000", "vendor", "vendor is a submodule"),
            ("100644", "..", "leaves the folder"),
            ("100644", "../escaped", "leaves the folder"),
            ("100644", "a/../../escaped", "leaves the folder"),
            ("100644", "/escaped", "leaves the folder"),
            ("100644", ".GIT", "belongs to Git"),
        ] {
            let id = if mode == "160000" { &head } else { &commands };
            let mut rows = vec![
                ("100644", "commands.toml", commands.as_str()),
                ("100644", "extension.toml", manifest.as_str()),
                (mode, name, id),
            ];
            rows.sort_by_key(|row| row.1);
            bench.serve_tree(&rows);
            let why = bench.refusal();
            assert!(why.contains(says), "{name}: {why}");
            assert!(!up.exists());
        }
        // Two folders that are one on this disk, if it is one that does that: every file is written
        // and one has moved.
        std::fs::write(bench.at("case"), "").unwrap();
        let folds = bench.at("CASE").exists();
        let docs = bench.git(
            &["mktree"],
            Some(format!("100644 blob {commands}\tone.md\n").as_bytes()),
        );
        let more = bench.git(
            &["mktree"],
            Some(format!("100644 blob {commands}\ttwo.md\n").as_bytes()),
        );
        bench.serve_tree(&[
            ("40000", "Docs", &docs),
            ("100644", "commands.toml", &commands),
            ("40000", "docs", &more),
            ("100644", "extension.toml", &manifest),
        ]);
        let got = bench.fetch("main").map_err(|e| e.message);
        assert_eq!(got.is_err_and(|why| why.contains("names apart")), folds);
        // Two names that are one file on this disk, if it is one that does that.
        bench.serve_tree(&[
            ("100644", "Commands.toml", &manifest),
            ("100644", "commands.toml", &commands),
            ("100644", "extension.toml", &manifest),
        ]);
        if folds {
            assert!(bench.refusal().contains("could not be written beside"));
        }
    }

    #[test]
    fn a_hook_a_filter_and_gitmodules_in_the_repository_run_nothing_and_are_only_files() {
        let bench = Bench::new();
        let ran = bench.at("ran");
        let evil = format!("#!/bin/sh\ntouch '{}'\n", ran.display());
        bench.put(
            ".gitattributes",
            "* filter=evil diff=evil merge=evil\n*.toml filter=lfs\n",
        );
        bench.put(
            ".gitconfig",
            format!("[filter \"evil\"]\n smudge = touch '{}'\n", ran.display()),
        );
        bench.put(
            ".gitmodules",
            "[submodule \"x\"]\n path = x\n url = ext::sh -c touch\n update = !touch x\n",
        );
        bench.put("hooks/post-checkout", &evil);
        bench.put("install.sh", &evil);
        let commit = bench.commit("hostile");
        let got = bench.fetch("main").unwrap();
        assert_eq!(got.origin.commit, commit);
        let paths: Vec<&str> = got
            .extension
            .files
            .iter()
            .map(|f| f.path.as_str())
            .collect();
        assert_eq!(paths.len(), 7, "{paths:?}");
        let commands = got
            .extension
            .files
            .iter()
            .find(|f| f.path == "commands.toml")
            .unwrap();
        assert_eq!(commands.bytes, COMMANDS.as_bytes(), "a filter changed it");
        assert!(!ran.exists());
    }

    #[test]
    fn a_repository_past_a_bound_is_refused_while_it_is_fetched_or_from_its_listing() {
        let bench = Bench::new();
        // Bytes that do not compress, past what Git may write to a file.
        let mut noise = vec![0u8; MAX_FETCHED as usize + 1024 * 1024];
        getrandom::fill(&mut noise).unwrap();
        bench.put("big", &noise);
        bench.commit("big");
        let why = bench.refusal();
        assert!(why.contains("bytes to fetch, so Tervin stopped"), "{why}");

        // Ones that do, past what an extension may hold: refused from the listing's sizes.
        bench.put("big", vec![0u8; MAX_TOTAL_BYTES + 1]);
        bench.commit("zeros");
        assert!(bench.refusal().contains("bytes together"));

        std::fs::remove_file(bench.at("work/big")).unwrap();
        for i in 0..MAX_FILES {
            bench.put(&format!("f{i}"), "");
        }
        bench.commit("many");
        assert!(bench.refusal().contains("more than 256 files"));

        // A listing without end: folders in folders, each holding the next ten times.
        let mut id = bench.blob("");
        let mut mode = "100644";
        for _ in 0..12 {
            let rows: String = (0..10)
                .map(|n| {
                    let kind = if mode == "040000" { "tree" } else { "blob" };
                    format!("{mode} {kind} {id}\tn{n}\n")
                })
                .collect();
            id = bench.git(&["mktree"], Some(rows.as_bytes()));
            mode = "040000";
        }
        bench.serve_tree(&[("40000", "n", &id)]);
        assert!(bench.refusal().contains("lists more than Tervin reads"));
    }

    #[test]
    fn a_redirect_is_not_followed_and_a_sign_in_is_not_given() {
        let bench = Bench::new();
        let why = |path: &str| {
            let way = bench.way();
            bench.fetch_from(path, "main", &way).unwrap_err().message
        };
        let moved = why("moved/ext.git");
        assert!(moved.contains("does not follow"), "{moved}");
        let private = why("private/ext.git");
        assert!(private.contains("asked who you are"), "{private}");
        assert_eq!(bench.asked().len(), 2, "{:?}", bench.asked());
        let gone = why("not-there.git");
        assert!(
            gone.contains("Git said:") || gone.contains("It said:"),
            "{gone}"
        );
    }

    #[test]
    fn a_server_that_stalls_is_given_up_on_and_leaves_no_folder() {
        let bench = Bench::new();
        let mut way = bench.way();
        way.limit = Duration::from_secs(3);
        let started = Instant::now();
        let why = bench
            .fetch_from("stalls/ext.git", "main", &way)
            .unwrap_err()
            .message;
        assert!(why.contains("took too long"), "{why}");
        assert!(started.elapsed() < Duration::from_secs(15));
        assert_eq!(bench.asked().len(), 1);
    }

    #[test]
    fn a_git_too_old_to_be_held_to_an_address_is_told_apart() {
        assert_eq!(
            version(b"git version 2.50.1 (Apple Git-155)\n"),
            Some((2, 50))
        );
        assert_eq!(version(b"git version 2.37\n"), Some((2, 37)));
        assert!(version(b"git version 2.36.6\n").unwrap() < OLDEST_GIT);
        assert_eq!(version(b"xcrun: error"), None);
    }

    /// GitHub's API, written by hand: one answer for each request, and what each one sent.
    pub(crate) struct Api {
        at: String,
        answers: Arc<Mutex<Vec<String>>>,
        sent: Arc<Mutex<Vec<String>>>,
    }

    impl Api {
        pub(crate) fn new() -> Self {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
            let api = Self {
                at: format!("http://{}", listener.local_addr().unwrap()),
                answers: Default::default(),
                sent: Default::default(),
            };
            let (answers, sent) = (api.answers.clone(), api.sent.clone());
            std::thread::spawn(move || {
                for stream in listener.incoming().flatten() {
                    let mut stream = BufReader::new(stream);
                    let mut head = String::new();
                    while !head.ends_with("\r\n\r\n") {
                        if stream.read_line(&mut head).unwrap_or(0) == 0 {
                            break;
                        }
                    }
                    sent.lock().unwrap().push(head);
                    let answer = answers.lock().unwrap().remove(0);
                    let _ = stream.get_mut().write_all(answer.as_bytes());
                }
            });
            api
        }

        pub(crate) fn next(&self, status: &str, body: &str) {
            let length = body.len();
            self.answers.lock().unwrap().push(format!(
                "HTTP/1.1 {status}\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n{body}"
            ));
        }

        fn sent(&self) -> Vec<String> {
            self.sent.lock().unwrap().clone()
        }
    }

    /// An installed extension from `https://code.example.com/dev/ext.git`, with that host standing
    /// for github.com.
    struct Installed {
        bench: Bench,
        api: Api,
        store: Store,
        held: Held,
        root: PathBuf,
    }

    impl Installed {
        fn new() -> Self {
            let bench = Bench::new();
            std::fs::create_dir(bench.at("served/dev")).unwrap();
            std::os::unix::fs::symlink("../ext.git", bench.at("served/dev/ext.git")).unwrap();
            let root = bench.at("extensions");
            let it = Self {
                bench,
                api: Api::new(),
                store: Store::open_in_memory().unwrap(),
                held: Held::default(),
                root,
            };
            it.api.next("200 OK", r#"{"id":7,"name":"ext"}"#);
            let way = it.way();
            let fetched = it.bench.fetch_from("dev/ext.git", "main", &way).unwrap();
            let sheet = extensions::sheet_of_fetched(&it.store, &it.root, &fetched, &way).unwrap();
            assert!(sheet.update.is_none());
            it.held.keep(fetched);
            it.take(&sheet).unwrap();
            it
        }

        fn way(&self) -> Way {
            self.bench.way_to(&self.api)
        }

        fn check(&self) -> extensions::Sheet {
            let id = "example-dev.release";
            let source =
                extensions::source_of(&self.store, &self.root, id, &self.at(), None).unwrap();
            extensions::check(
                &self.store,
                &self.root,
                &self.held,
                id,
                &source,
                &self.way(),
            )
            .unwrap()
        }

        fn take(&self, sheet: &extensions::Sheet) -> Result<()> {
            let origin = sheet.origin.as_ref().unwrap();
            let over = sheet.replaces.as_deref();
            let (held, digest) = (&self.held, &sheet.digest);
            extensions::install_fetched(&self.store, &self.root, held, origin, digest, over, |_| {
                Ok(())
            })
        }

        /// When its row says it was installed.
        fn at(&self) -> String {
            let row = extensions::list(&self.store, &self.root).unwrap().remove(0);
            row.origin.unwrap().at
        }

        fn origin(&self) -> Origin {
            let row = extensions::list(&self.store, &self.root).unwrap().remove(0);
            match row.origin.unwrap().from {
                Source::Git(origin) => origin,
                folder => panic!("{folder:?}"),
            }
        }
    }

    #[test]
    fn a_repository_that_moved_after_the_update_was_shown_changes_nothing_about_what_is_taken() {
        let it = Installed::new();
        it.bench.put("NOTES", "shown\n");
        let shown = it.bench.commit("shown");
        it.api.next("200 OK", r#"{"id":7}"#);
        let sheet = it.check();
        let update = sheet.update.as_ref().unwrap();
        assert_eq!(update.publisher, Publisher::SameRepository);
        assert_eq!(update.files.len(), 1);
        assert_eq!(update.files[0].hunks[0].lines[0].content, "shown");

        it.bench.put("NOTES", "moved\n");
        it.bench.commit("moved");
        let connections = it.bench.asked().len();
        it.take(&sheet).unwrap();
        assert_eq!(it.bench.asked().len(), connections, "taking it connected");
        assert_eq!(it.api.sent().len(), 2, "taking it asked GitHub");
        assert_eq!(it.origin().commit, shown);
        assert_eq!(it.origin().revision.as_deref(), Some("main"));
        let notes = it.root.join("example-dev.release/NOTES");
        assert_eq!(std::fs::read_to_string(notes).unwrap(), "shown\n");
        // Taken once: what it held is gone, so the same sheet installs nothing again.
        assert_eq!(it.take(&sheet).unwrap_err().code, "extension_changed");
    }

    #[test]
    fn a_changed_number_is_another_publisher_and_a_missing_one_is_not_known() {
        let it = Installed::new();
        assert_eq!(it.origin().repository, Some(7));
        let publisher = |it: &Installed| it.check().update.unwrap().publisher;
        for (status, body) in [
            ("403 Forbidden", r#"{"message":"API rate limit exceeded"}"#),
            ("301 Moved Permanently", r#"{"id":7}"#),
            ("404 Not Found", "{}"),
            ("200 OK", r#"{"id":"7"}"#),
            ("200 OK", r#"{"id":-7}"#),
            ("200 OK", r#"{"id":9007199254740993}"#),
            ("200 OK", "not json"),
        ] {
            it.api.next(status, body);
            assert_eq!(publisher(&it), Publisher::NotKnown, "{status} {body}");
        }
        // Taken while it was not known: the number known before is kept, so this is still seen.
        it.bench.put("NOTES", "2");
        it.bench.commit("two");
        it.api.next("429 Too Many Requests", "{}");
        let sheet = it.check();
        assert_eq!(sheet.origin.as_ref().unwrap().repository, None);
        it.take(&sheet).unwrap();
        assert_eq!(it.origin().repository, Some(7));
        it.api.next("200 OK", r#"{"id":8}"#);
        assert_eq!(publisher(&it), Publisher::AnotherRepository);

        // Every request was the same few bytes, and says nothing of who sent it.
        let sent = it.api.sent();
        assert_eq!(sent.len(), 10);
        for request in &sent {
            let mut lines: Vec<_> = request.trim_end().split("\r\n").collect();
            lines.retain(|line| !line.starts_with("host: "));
            assert_eq!(
                lines,
                [
                    "GET /repos/dev/ext HTTP/1.1",
                    "accept: */*",
                    "user-agent: repository-check"
                ]
            );
        }
    }

    #[test]
    fn only_an_owner_and_a_name_at_github_are_asked_about() {
        let api = Api::new();
        let github = ("github.com".to_string(), api.at.clone());
        let ask = |url: &str| numbers_of(&Url::parse(url).unwrap(), &github, NUMBER_LIMIT);
        for url in [
            "https://example.com/dev/ext",
            "https://github.com.example.com/dev/ext",
            "https://github.com/dev",
            "https://github.com/dev/ext/tree/main",
            "https://github.com/dev/.git",
            "https://github.com/dev/ext//extra",
            "https://github.com/dev/a%2Fb",
            "https://github.com/",
        ] {
            assert_eq!(ask(url), None, "{url}");
        }
        assert!(api.sent().is_empty());
        api.next("200 OK", r#"{"id":9007199254740991}"#);
        assert_eq!(
            ask("https://github.com/dev/ext.git/"),
            Some((9007199254740991, None))
        );
        // One that never answers ends at its limit.
        let silent = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let there = format!("http://{}", silent.local_addr().unwrap());
        let url = Url::parse("https://github.com/dev/ext").unwrap();
        let started = Instant::now();
        let limit = Duration::from_millis(300);
        assert_eq!(numbers_of(&url, &(github.0, there), limit), None);
        assert!(started.elapsed() < NUMBER_LIMIT / 2);
    }

    #[test]
    fn a_record_from_before_the_number_was_asked_for_is_not_known_and_is_asked_which_branch() {
        let it = Installed::new();
        let key = format!("{}example-dev.release", extensions::ORIGIN_PREFIX);
        let mut old: serde_json::Value =
            serde_json::from_str(&it.store.kv_get(&key).unwrap().unwrap()).unwrap();
        for name in ["revision", "repository"] {
            old.as_object_mut().unwrap().remove(name).unwrap();
        }
        it.store.kv_set(&key, &old.to_string()).unwrap();
        let id = "example-dev.release";
        let check = |revision: Option<String>| {
            let source =
                extensions::source_of(&it.store, &it.root, id, &it.at(), revision).unwrap();
            extensions::check(&it.store, &it.root, &it.held, id, &source, &it.way())
        };
        assert!(check(None).unwrap_err().message.contains("Write a commit"));
        it.api.next("200 OK", r#"{"id":8}"#);
        let update = check(Some("main".into())).unwrap().update.unwrap();
        assert_eq!(update.publisher, Publisher::NotKnown);
    }
}
