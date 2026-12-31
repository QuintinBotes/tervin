//! A container around an agent: what docker has, the argv that puts docker in front
//! of the agent, and one short container that shows whether the hardening holds.
//!
//! Docker is a CLI and its JSON here, never a client crate. The CLI is what the user
//! has, its `-e NAME` is what keeps a value out of argv, and a crate would be a second
//! thing that has to agree with the installed daemon.
//!
//! Three claims are kept apart, because each is weaker than the next. [`probe`] reads
//! what docker says it has: a version, a runtime list, an image. That is configuration.
//! [`wrap`] is argv and runs nothing. Only [`observe`] starts a container and watches it
//! fail to write outside its mount with no capabilities, and only its answer may be
//! `Supported`.
//!
//! A container limits what a process can reach. It is not a gate: Tervin Rules still
//! answer what the agent asks, and nothing here may be drawn as an approval.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tervin_core::binaries::{self, Located};
use tervin_core::{CapabilityLevel, Isolation, ThreadId, Timestamp};

use crate::runtime::LaunchConfig;

pub const COULD_NOT_CHECK: &str = "could not check whether docker is installed";
pub const NOT_INSTALLED: &str = "docker is not installed: install Docker Desktop or OrbStack";
pub const DAEMON_NOT_ANSWERING: &str = "docker found, daemon not answering: start Docker Desktop";
pub const NO_IMAGE: &str = "No image set in Settings";
pub const RUNSC_NOT_REPORTED: &str = "runsc runtime not reported by docker";

/// What every surface says about where a container runs (A2 as decided): the socket is
/// local, and nothing establishes where the daemon behind it is.
pub const LOCAL_SOCKET: &str = "local socket; where its daemon runs is not checked";

/// The docker client's own destination and TLS selectors. Removed from every pinned call,
/// and never forwarded into a container: `--host` already wins over them (observed on
/// docker 29.8.2), and the removal is the defence that does not depend on that.
const CLIENT_VARIABLES: [&str; 4] = [
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH",
];

/// Both selectors set: Tervin picks neither (A2, round 3). No docker command is run to
/// name the client's version, so the disagreement is named as it was observed.
pub const BOTH_SELECTORS: &str = "DOCKER_HOST and DOCKER_CONTEXT are both set in Tervin's \
    environment, and docker's documentation and docker 29.8.2 (observed 2026-11-16) disagree \
    about which one it uses; unset one";

/// The start of every sentence for a destination that could not be read.
pub const DESTINATION_UNCHECKED: &str = "could not check docker's destination";

/// A whole `Read` probe: `docker context inspect`, `docker info` and `image inspect`,
/// which start no container. Ten seconds is `docker info` against a VM that is waking;
/// past it, a person looking at Settings has waited for an answer that is not coming.
pub const READ_DEADLINE: Duration = Duration::from_secs(10);

/// A whole check: the read above, then a version read and an observation of up to
/// thirty seconds each, cold. Every step takes the lesser of its own limit and what is
/// left, and each container's removal keeps `REMOVE_LIMIT` of it, so this is the bound.
pub const CHECK_DEADLINE: Duration = Duration::from_secs(75);

/// The labels every container Tervin names carries: what it is for, the Thread or the
/// fresh id it was started for, and the Tervin process that started it.
pub const PURPOSE_LABEL: &str = "org.tervin.purpose";
pub const THREAD_LABEL: &str = "org.tervin.thread";
pub const PID_LABEL: &str = "org.tervin.pid";

/// The image label Settings' build line writes: the digest of the `.tervin/Dockerfile` it
/// was composed for. Whoever ran the build wrote it, so it is a label and never proof of
/// what the image was built from.
pub const DOCKERFILE_LABEL: &str = "org.tervin.dockerfile-sha256";

/// The four names git reads an identity from. They cross by name so a commit made
/// inside the container is the user's, and no value is written anywhere.
const GIT_IDENTITY: [&str; 4] = [
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
];

/// Where the agent's home is inside the container. The root filesystem is read-only
/// and the user has no passwd entry, so without a named, writable home an agent that
/// keeps session state under `~` fails on its first write.
const CONTAINER_HOME: &str = "/home/agent";

/// Size of each scratch tmpfs, in MiB. A tmpfs is the VM's memory, and docker's default
/// is half of all of it, which lets one runaway write starve every other container.
/// 256 is room for an agent's caches and session files, which are megabytes. It is an
/// argued number: no real agent's scratch use was measured under it.
const TMPFS_MIB: u32 = 256;

/// Processes and threads the container may hold. The bound exists to stop a fork bomb
/// at the container's edge. 1024 because the kernel counts threads, and a build tool
/// with a worker per core on a ten-core machine holds a few hundred. Argued, not
/// measured against a real agent's build.
const PIDS_LIMIT: u32 = 1024;

/// `docker info` asks the daemon, which on macOS may be waking a VM. Ten seconds is
/// past a warm reply (under a second here) and short enough that a preview is not
/// held open by a daemon that will never answer.
const INFO_LIMIT: Duration = Duration::from_secs(10);

/// `docker image inspect` reads the local store and contacts no registry.
const INSPECT_LIMIT: Duration = Duration::from_secs(5);

/// One container start plus a `--version` or the observation script. A warm start
/// here is about a second; thirty covers a cold VM without making a stuck container
/// look like a slow one for minutes.
const RUN_LIMIT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Ro,
    Rw,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Mount {
    pub host: PathBuf,
    pub guest: PathBuf,
    pub mode: Mode,
}

impl Mount {
    /// A directory at the same path on both sides, so every path a protocol carries
    /// means the same thing to the agent and to Tervin.
    pub fn same_path(path: impl Into<PathBuf>, mode: Mode) -> Self {
        let host = path.into();
        Self {
            guest: host.clone(),
            host,
            mode,
        }
    }
}

/// Why docker cannot be given `path` exactly as one field of `--mount`, or `None`.
///
/// Docker reads `--mount`'s value as comma-separated fields, so a `,` would split the
/// path and a `"` would start quoting. Refused rather than quoted: refusal needs no claim
/// about docker's field reader that a test would have to pin. A `:` is ordinary here.
pub fn unpassable(path: &Path) -> Option<String> {
    let Some(text) = path.to_str() else {
        return Some(format!(
            "Tervin cannot pass this path to docker exactly: {} is not UTF-8",
            path.display()
        ));
    };
    let which = text.chars().find_map(|c| match c {
        ',' => Some("a comma".to_string()),
        '"' => Some("a double quote".to_string()),
        c if c.is_control() => Some(format!("the control character U+{:04X}", c as u32)),
        _ => None,
    })?;
    Some(format!(
        "Tervin cannot pass this path to docker exactly: {} holds {which}",
        path.display()
    ))
}

/// `path` with its longest existing ancestor made canonical and the rest appended, so a
/// location that does not exist yet is compared where it would be.
pub fn canonical_through_ancestor(path: &Path) -> PathBuf {
    let mut rest = Vec::new();
    let mut at = path;
    loop {
        if let Ok(real) = at.canonicalize() {
            return rest.iter().rev().fold(real, |p, part| p.join(part));
        }
        match (at.parent(), at.file_name()) {
            (Some(parent), Some(name)) => {
                rest.push(name.to_os_string());
                at = parent;
            }
            _ => return path.to_path_buf(),
        }
    }
}

/// The sentence naming how a mount reaches past what a worktree holds, or `None`. Such
/// a mount is the person's explicit choice and is named, not refused.
pub fn widens_reach(mount: &Mount) -> Option<&'static str> {
    use std::os::unix::fs::FileTypeExt;
    if std::fs::metadata(&mount.host).is_ok_and(|m| m.file_type().is_socket()) {
        return Some(
            "mounts a Unix socket: the container can ask whatever listens on it to act \
             outside the container, which this isolation does not limit",
        );
    }
    let ssh = dirs::home_dir()?.join(".ssh");
    let spellings = [mount.host.clone(), canonical_through_ancestor(&mount.host)];
    let ssh = [ssh.clone(), canonical_through_ancestor(&ssh)];
    spellings
        .iter()
        .any(|host| ssh.iter().any(|ssh| host.starts_with(ssh)))
        .then_some("mounts ~/.ssh or a path under it: the container can read the keys there")
}

/// The Claude configuration locations no mount may reach (T003 as decided): `~/.claude`,
/// `~/.claude.json`, and each directory a profile names by `CLAUDE_CONFIG_DIR`.
pub fn claude_config_locations(
    home: &Path,
    named: impl IntoIterator<Item = PathBuf>,
) -> Vec<PathBuf> {
    [home.join(".claude"), home.join(".claude.json")]
        .into_iter()
        .chain(named)
        .collect()
}

/// Why a mount is refused for reaching a Claude configuration location, or `None`.
///
/// Refused when its source equals, lies under, or contains one of `locations`, compared
/// by path components (so `~/.claude-other` is not under `~/.claude`) on the written and
/// the canonical spelling of both, so a link cannot carry a path past it. Not seen: a hard
/// link to a file inside a location, placed in a mounted directory.
pub fn reaches_a_config_location(mount: &Mount, locations: &[PathBuf]) -> Option<String> {
    locations.iter().find_map(|location| {
        reaches(mount, location).then(|| {
            format!(
                "the mount {} reaches {}, a Claude configuration location, which Tervin \
                 never mounts",
                mount.host.display(),
                location.display()
            )
        })
    })
}

/// Why a mount is refused for reaching the repository's git directory, or `None`: the
/// container never gets git (spec 008), so a mount of it, under it or holding it is refused
/// the same way a configuration location is (#551).
pub fn reaches_the_git_directory(mount: &Mount, git_dir: &Path) -> Option<String> {
    reaches(mount, git_dir).then(|| {
        format!(
            "the mount {} reaches {}, the repository's git directory, which Tervin never \
             mounts into a container",
            mount.host.display(),
            git_dir.display()
        )
    })
}

/// Whether `mount`'s source equals, lies under or contains `location`, by components and on
/// the written and the canonical spelling of both.
fn reaches(mount: &Mount, location: &Path) -> bool {
    let sources = [mount.host.clone(), canonical_through_ancestor(&mount.host)];
    let spellings = [location.to_path_buf(), canonical_through_ancestor(location)];
    sources.iter().any(|source| {
        spellings
            .iter()
            .any(|loc| source.starts_with(loc) || loc.starts_with(source))
    })
}

/// The network a container is given. There is no arm for the host network: an agent on
/// it reaches every listener on the machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Network {
    Bridge,
    /// The version read's: reading a version needs no network, and a binary that phones
    /// home to print one should not get to on a check.
    None,
}

impl Network {
    fn flag(self) -> &'static str {
        match self {
            Self::Bridge => "bridge",
            Self::None => "none",
        }
    }

    /// What a preview and a Ledger row say. Egress is named open because nothing
    /// limits it and nothing observed a limit.
    pub fn sentence(self) -> &'static str {
        match self {
            Self::Bridge => "network: bridge, egress open",
            Self::None => "network: none",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Image {
    /// The name the user gave.
    pub tag: String,
    /// The image's own id, `sha256:…`, as `docker image inspect` printed it. A
    /// container is started from this and not from the tag, so the image that runs is
    /// the one that was inspected even if the tag has moved since.
    pub digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Daemon {
    pub server_version: String,
    /// The daemon's `ID` as `docker info` reports it. Two answers with one `ID` came from
    /// one daemon; it says nothing about where that daemon runs.
    pub id: String,
}

/// The one socket a Plan's docker calls are pinned to, and the daemon that answered there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Destination {
    /// `unix:///…`, as docker reported its default endpoint.
    pub socket: String,
    pub daemon_id: String,
}

impl Destination {
    /// What the preview, Settings and the Ledger say about it.
    pub fn sentence(&self) -> String {
        format!(
            "{} ({LOCAL_SOCKET}), daemon {}",
            self.socket, self.daemon_id
        )
    }
}

/// Docker as one Plan reaches it: the client's path and its pinned destination.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Docker {
    pub path: PathBuf,
    pub destination: Destination,
}

impl Docker {
    /// A docker command pinned to the destination's socket, with the client's own
    /// selectors removed and nothing on standard input.
    pub fn command(&self) -> Command {
        let mut command = Command::new(&self.path);
        command.args(["--host", &self.destination.socket]);
        for name in CLIENT_VARIABLES {
            command.env_remove(name);
        }
        command.stdin(Stdio::null());
        command
    }
}

/// Everything one `docker run` is composed from. The preview and the argv read the
/// same value, so neither can list a mount the other does not.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Plan {
    pub tier: Isolation,
    pub docker: Docker,
    pub image: Image,
    pub mounts: Vec<Mount>,
    pub network: Network,
    /// The agent's name inside the image. The host's resolved path means nothing there.
    pub agent: String,
    pub uid: u32,
    pub gid: u32,
    /// The container's name, when something has to find it again to stop it.
    pub name: Option<String>,
    /// `--label` pairs, which the startup sweep reads to tell whose a container is.
    #[serde(default)]
    pub labels: Vec<(String, String)>,
    /// The guest working directory, `-w`: a mounted path the preview showed, never derived
    /// again from the launch's own `cwd` (008 round 2, `review-gate.md` item 3).
    pub workdir: PathBuf,
}

impl Plan {
    /// A plan for a short container of the probe's: no mount, run as this process.
    pub fn for_probe(docker: Docker, image: Image, agent: impl Into<String>) -> Self {
        Self {
            tier: Isolation::Container,
            docker,
            image,
            mounts: Vec::new(),
            network: Network::Bridge,
            agent: agent.into(),
            // SAFETY: neither call can fail or touches memory.
            uid: unsafe { libc::getuid() },
            gid: unsafe { libc::getgid() },
            name: None,
            labels: Vec::new(),
            workdir: PathBuf::from(CONTAINER_HOME),
        }
    }

    /// Add a mount, refused when docker cannot be given either path exactly.
    pub fn add_mount(&mut self, mount: Mount) -> Result<(), String> {
        if let Some(why) = unpassable(&mount.host).or_else(|| unpassable(&mount.guest)) {
            return Err(why);
        }
        self.mounts.push(mount);
        Ok(())
    }

    /// Name the container `tervin-<purpose>-<id>` and label it with both and with this
    /// process's id, so a sweep can tell whose it is and whether that process is alive.
    pub fn named(mut self, purpose: &str, id: &str) -> Self {
        self.name = Some(format!("tervin-{purpose}-{id}"));
        self.labels = vec![
            (PURPOSE_LABEL.into(), purpose.into()),
            (THREAD_LABEL.into(), id.into()),
            (PID_LABEL.into(), std::process::id().to_string()),
        ];
        self
    }

    /// A plan that mounts `worktree` read-write at its own path and nothing else, run
    /// as the directory's owner so what the agent writes is the user's on the host.
    pub fn for_worktree(
        tier: Isolation,
        docker: Docker,
        image: Image,
        agent: impl Into<String>,
        worktree: &Path,
    ) -> Result<Self, String> {
        use std::os::unix::fs::MetadataExt;
        if let Some(why) = unpassable(worktree) {
            return Err(why);
        }
        let owner = std::fs::metadata(worktree)
            .map_err(|e| format!("{} could not be read: {e}", worktree.display()))?;
        Ok(Self {
            tier,
            docker,
            image,
            mounts: vec![Mount::same_path(worktree, Mode::Rw)],
            network: Network::Bridge,
            agent: agent.into(),
            uid: owner.uid(),
            gid: owner.gid(),
            name: None,
            labels: Vec::new(),
            workdir: worktree.to_path_buf(),
        })
    }
}

/// Put the docker client in front of the agent. Pure: it builds argv and runs nothing.
///
/// `env` stays on the config, where the adapter applies it to the client, and each
/// name is passed as `-e NAME` so the client forwards it. No value from `env` is ever
/// an argument, which is what keeps a credential out of `ps`, the preview and the
/// Ledger.
pub fn wrap(mut config: LaunchConfig, plan: &Plan) -> LaunchConfig {
    let mut args: Vec<String> = [
        "--host",
        &plan.docker.destination.socket,
        "run",
        "--rm",
        "-i",
    ]
    .map(String::from)
    .into();
    let mut pair = |flag: &str, value: String| args.extend([flag.to_string(), value]);
    if let Some(name) = &plan.name {
        pair("--name", name.clone());
    }
    for (key, value) in &plan.labels {
        pair("--label", format!("{key}={value}"));
    }
    pair("--user", format!("{}:{}", plan.uid, plan.gid));
    pair("--cap-drop", "ALL".into());
    pair("--security-opt", "no-new-privileges".into());
    pair("--tmpfs", format!("/tmp:size={TMPFS_MIB}m"));
    pair("--tmpfs", format!("{CONTAINER_HOME}:size={TMPFS_MIB}m"));
    pair("--pids-limit", PIDS_LIMIT.to_string());
    // A launch must not reach a registry the preview did not name.
    pair("--pull", "never".into());
    pair("--network", plan.network.flag().into());
    for mount in &plan.mounts {
        // `--mount` and not `-v`, whose `:` separator a path can hold. The plan refused
        // any path holding what would split this value's fields.
        let mode = match mount.mode {
            Mode::Rw => "",
            Mode::Ro => ",readonly",
        };
        pair(
            "--mount",
            format!(
                "type=bind,source={},target={}{mode}",
                mount.host.display(),
                mount.guest.display()
            ),
        );
    }
    pair("-e", format!("HOME={CONTAINER_HOME}"));
    let mut names: Vec<&str> = GIT_IDENTITY
        .into_iter()
        .chain(["PORT", "TERVIN_PORT"])
        .collect();
    for (name, value) in &config.env {
        // An empty value is a removal: the client's own copy is removed by `apply_env`,
        // and forwarding the name would hand the container nothing under it anyway. A
        // docker variable is the client's and never the agent's; the preview refused a
        // profile that sets one, and this is the defence behind it.
        if !value.is_empty() && !name.starts_with("DOCKER_") && !names.contains(&name.as_str()) {
            names.push(name);
        }
    }
    for name in names {
        pair("-e", name.to_string());
    }
    pair("-w", plan.workdir.to_string_lossy().into_owned());
    args.push("--read-only".into());
    if plan.tier == Isolation::Gvisor {
        args.push("--runtime=runsc".into());
    }
    // The image's own ENTRYPOINT and CMD never run: what starts is what the plan names,
    // and the arguments after the image id are its own.
    args.extend([
        "--entrypoint".into(),
        plan.agent.clone(),
        plan.image.digest.clone(),
    ]);
    args.append(&mut config.extra_args);
    config.extra_args = args;
    config.binary = Some(plan.docker.path.to_string_lossy().into_owned());
    config.isolation = plan.tier;
    // The client's own selectors are removed from its environment: an empty value is a
    // removal (`apply_env`), so `--host` is the only destination it is given.
    config.env.retain(|(name, _)| !name.starts_with("DOCKER_"));
    config
        .env
        .extend(CLIENT_VARIABLES.map(|name| (name.to_string(), String::new())));
    config
}

/// What a probe read from docker, and what that entitles each tier to say.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Probe {
    pub docker: Located,
    /// The socket every later call is pinned to: docker's own default endpoint, accepted
    /// only as a `unix://` socket that exists.
    pub socket: Option<String>,
    /// Why no socket was pinned, when docker was found.
    pub destination_unmet: Option<String>,
    /// `None` when `docker info` did not answer.
    pub daemon: Option<Daemon>,
    pub runtimes: Vec<String>,
    /// The image the caller asked about, whether or not it is present.
    pub requested_image: Option<String>,
    /// `None` when no image was asked about or it is not in the local store.
    pub image: Option<Image>,
    /// The first line `<agent> --version` printed inside the image.
    pub agent_in_image: Option<String>,
    /// The agent that line was read for: it is that agent's and no other's.
    #[serde(default)]
    pub agent: Option<String>,
    /// What [`DOCKERFILE_LABEL`] says on the image, when it carries a digest there.
    #[serde(default)]
    pub dockerfile_label: Option<String>,
    /// Never `Supported`: a probe reads configuration. [`observe`] is what upgrades it.
    pub container: CapabilityLevel,
    pub gvisor: CapabilityLevel,
    pub checked_at: Timestamp,
}

impl Probe {
    /// A probe result from its observed parts, with each tier's level derived from
    /// them. Public so a caller can be tested against an answer docker did not give
    /// on the machine running the test.
    pub fn from_parts(
        docker: Located,
        daemon: Option<Daemon>,
        runtimes: Vec<String>,
        requested_image: Option<String>,
        image: Option<Image>,
        agent_in_image: Option<String>,
    ) -> Self {
        let mut probe = Self {
            docker,
            socket: None,
            destination_unmet: None,
            daemon,
            runtimes,
            requested_image,
            image,
            agent_in_image,
            agent: None,
            dockerfile_label: None,
            container: CapabilityLevel::Unknown,
            gvisor: CapabilityLevel::Unknown,
            checked_at: tervin_core::now(),
        };
        probe.container = level(&probe, Isolation::Container);
        probe.gvisor = level(&probe, Isolation::Gvisor);
        probe
    }

    /// This probe with the destination's answer, each tier's level derived again.
    pub fn at(mut self, socket: Result<String, String>) -> Self {
        (self.socket, self.destination_unmet) = match socket {
            Ok(socket) => (Some(socket), None),
            Err(why) => (None, Some(why)),
        };
        self.container = level(&self, Isolation::Container);
        self.gvisor = level(&self, Isolation::Gvisor);
        self
    }

    /// The destination later calls are pinned to: the socket and the daemon that answered.
    pub fn destination(&self) -> Option<Destination> {
        Some(Destination {
            socket: self.socket.clone()?,
            daemon_id: self.daemon.as_ref()?.id.clone(),
        })
    }

    /// Docker as a Plan composed from this probe reaches it.
    pub fn pinned(&self) -> Option<Docker> {
        Some(Docker {
            path: self.docker.path()?.to_path_buf(),
            destination: self.destination()?,
        })
    }
}

fn level(probe: &Probe, tier: Isolation) -> CapabilityLevel {
    match unmet(probe, tier) {
        // The two absences something answered about: the login shell said docker is
        // not there, or docker said it has no runsc. Every other sentence is a thing
        // not yet done or not yet known, which is a caveat and not an absence.
        Some(said) if said == NOT_INSTALLED || said == RUNSC_NOT_REPORTED => {
            CapabilityLevel::unsupported(said)
        }
        Some(said) => CapabilityLevel::partial(said),
        None => CapabilityLevel::partial(
            "docker answered and the image is present, which is configuration: no container \
             has been observed holding its hardening through this socket since Tervin started",
        ),
    }
}

/// The one sentence saying why a tier cannot be chosen, or `None` when the probe
/// found nothing in its way. The segment, the refusal and Settings all read this.
pub fn unmet(probe: &Probe, tier: Isolation) -> Option<String> {
    if tier == Isolation::Worktree {
        return None;
    }
    match &probe.docker {
        Located::Unproven { reason } => return Some(format!("{COULD_NOT_CHECK}: {reason}")),
        Located::NotInstalled => return Some(NOT_INSTALLED.into()),
        Located::OnPath(_) | Located::OnLoginPath(_) => {}
    }
    if let Some(why) = &probe.destination_unmet {
        return Some(why.clone());
    }
    if probe.daemon.is_none() {
        return Some(DAEMON_NOT_ANSWERING.into());
    }
    if tier == Isolation::Gvisor && !probe.runtimes.iter().any(|r| r == "runsc") {
        return Some(RUNSC_NOT_REPORTED.into());
    }
    match (&probe.requested_image, &probe.image) {
        (None, _) => Some(NO_IMAGE.into()),
        (Some(tag), None) => Some(format!(
            "image {tag} is not present locally: build it with `docker build -t {tag} .tervin`. \
             Tervin never pulls an image"
        )),
        (Some(_), Some(_)) => None,
    }
}

/// The server version and the runtime names out of a `docker info --format json`
/// reply. `None` for a reply that is not one or names no server: the client prints
/// its own half even when the daemon is down.
pub fn parse_info(reply: &[u8]) -> Option<(Daemon, Vec<String>)> {
    let info: serde_json::Value = serde_json::from_slice(reply).ok()?;
    let server_version = info.get("ServerVersion")?.as_str()?.to_string();
    if server_version.is_empty() {
        return None;
    }
    let id = info.get("ID")?.as_str()?.to_string();
    let mut runtimes: Vec<String> = info
        .get("Runtimes")
        .and_then(|r| r.as_object())
        .map(|r| r.keys().cloned().collect())
        .unwrap_or_default();
    runtimes.sort();
    Some((Daemon { server_version, id }, runtimes))
}

/// How long a removal is given. `docker rm -f` against a VM that is waking answers in a
/// few seconds; ten is the argued figure, and every deadline reserves it.
pub const REMOVE_LIMIT: Duration = Duration::from_secs(10);

/// How much of a short container's output is read. A version line or the observation's
/// four lines are bytes; 64 KiB is room for an image that prints a banner first.
const SHORT_OUTPUT_LIMIT: usize = 64 * 1024;

/// How much of what the image printed is kept. It is the image's text, which reaches the
/// preview and the Ledger, so it is one line and short; 200 bytes holds any version.
const PRINTED_LIMIT: usize = 200;

/// The version read: the launch's own flags with no mount and no network, the agent as
/// the entrypoint and `--version` its one argument, under a fresh name.
fn version_run(plan: &Plan) -> (Plan, LaunchConfig) {
    let mut plan = plan
        .clone()
        .named("version", &uuid::Uuid::new_v4().simple().to_string());
    plan.mounts.clear();
    plan.network = Network::None;
    plan.workdir = PathBuf::from(CONTAINER_HOME);
    let mut config = LaunchConfig::new(ThreadId::new(), CONTAINER_HOME);
    config.extra_args = vec!["--version".into()];
    let wrapped = wrap(config, &plan);
    (plan, wrapped)
}

/// The first line the image printed, at most [`PRINTED_LIMIT`] bytes with every control
/// character removed. It is what the image printed, and nothing makes it free of a secret.
pub fn printed_line(stdout: &[u8]) -> Option<String> {
    let first = stdout.split(|b| *b == b'\n').next().unwrap_or_default();
    let mut line = String::new();
    for c in String::from_utf8_lossy(first).chars() {
        if c.is_control() {
            continue;
        }
        if line.len() + c.len_utf8() > PRINTED_LIMIT {
            break;
        }
        line.push(c);
    }
    let line = line.trim().to_string();
    (!line.is_empty()).then_some(line)
}

/// What `<agent> --version` printed inside the image, or `None` when it printed nothing,
/// failed, or did not finish by `deadline`. The container is removed either way.
pub fn read_version(plan: &Plan, deadline: Instant) -> Option<String> {
    let (plan, wrapped) = version_run(plan);
    let (status, stdout) = run_short(&plan, &wrapped, deadline).ok()?;
    status.success().then(|| printed_line(&stdout)).flatten()
}

/// The lesser of `deadline` and `limit` from now: a step's own bound inside a call's.
fn step(deadline: Instant, limit: Duration) -> Instant {
    deadline.min(Instant::now() + limit)
}

/// Run a docker command by `deadline`, reading at most [`SHORT_OUTPUT_LIMIT`].
fn bounded(
    command: &mut Command,
    deadline: Instant,
) -> Result<(std::process::ExitStatus, Vec<u8>), String> {
    binaries::run_briefly_bounded(command, deadline, SHORT_OUTPUT_LIMIT)
}

fn exited(what: &str, status: std::process::ExitStatus) -> String {
    format!(
        "`docker {what}` exited with {}",
        status
            .code()
            .map_or("no status".to_string(), |c| c.to_string())
    )
}

/// Run one named short container by `deadline`, keeping [`REMOVE_LIMIT`] of it for the
/// removal that always follows: `--rm` removes a container whose process exits, not one
/// whose client was killed at the deadline. `Err` says what happened instead of an exit.
fn run_short(
    plan: &Plan,
    wrapped: &LaunchConfig,
    deadline: Instant,
) -> Result<(std::process::ExitStatus, Vec<u8>), String> {
    let run_by = deadline
        .checked_sub(REMOVE_LIMIT)
        .unwrap_or_else(Instant::now);
    let mut command = Command::new(&plan.docker.path);
    command.args(&wrapped.extra_args).stdin(Stdio::null());
    for (name, value) in &wrapped.env {
        if value.is_empty() {
            command.env_remove(name);
        }
    }
    let ran = bounded(&mut command, run_by);
    let name = plan.name.as_deref().unwrap_or_default();
    // A client the deadline killed may have left a create in flight at the daemon.
    let removed = match ran {
        Ok(_) => remove(&plan.docker, name, deadline),
        Err(_) => remove_settled(&plan.docker, name, deadline),
    };
    match (ran, removed) {
        (ran, Ok(())) => ran,
        (Ok(_), Err(why)) | (Err(why), Err(_)) => Err(format!(
            "container {name} could not be confirmed removed: {why}"
        )),
    }
}

/// `Ok` when the daemon answering on the pinned socket is the one the destination names.
pub fn check_destination(docker: &Docker, deadline: Instant) -> Result<(), String> {
    let socket = &docker.destination.socket;
    match info(docker, deadline) {
        Ok((daemon, _)) if daemon.id == docker.destination.daemon_id => Ok(()),
        Ok((daemon, _)) => Err(format!(
            "the docker daemon at {socket} is not the one the preview named (it answers \
             as {}, the preview named {}); preview again",
            daemon.id, docker.destination.daemon_id
        )),
        Err(why) => Err(format!(
            "the docker daemon at {socket} did not answer: {why}"
        )),
    }
}

/// Remove the container `name` and confirm it gone, by `deadline`: the daemon's `ID`
/// checked first, because "no such container" from another daemon reads as removed; then
/// `docker rm -f`; then a listing by exact name that answers and names nothing.
pub fn remove(docker: &Docker, name: &str, deadline: Instant) -> Result<(), String> {
    let within = deadline.saturating_duration_since(Instant::now()).as_secs();
    let unanswered = |why: String| match why.as_str() {
        binaries::COULD_NOT_CHECK_IN_TIME => format!("no answer within {within}s"),
        _ => why,
    };
    match info(docker, deadline) {
        Ok((daemon, _)) if daemon.id == docker.destination.daemon_id => {}
        Ok(_) => {
            return Err(format!(
                "the daemon at {} is not the one the launch used",
                docker.destination.socket
            ))
        }
        Err(why) => return Err(unanswered(why)),
    }
    let (status, _) =
        bounded(docker.command().args(["rm", "-f", name]), deadline).map_err(unanswered)?;
    if !status.success() {
        return Err(exited("rm -f", status));
    }
    let filter = format!("name=^/{name}$");
    let (status, listed) = bounded(
        docker.command().args([
            "container",
            "ls",
            "-a",
            "--filter",
            &filter,
            "--format",
            "{{.Names}}",
        ]),
        deadline,
    )
    .map_err(unanswered)?;
    if !status.success() {
        return Err(exited("container ls", status));
    }
    if String::from_utf8_lossy(&listed)
        .lines()
        .any(|line| line.trim() == name)
    {
        return Err(format!("{name} is still listed after `docker rm -f`"));
    }
    Ok(())
}

/// How long after a confirmed removal the name is looked for again, where the docker client
/// was killed rather than exited. A client killed after it asked the daemon to create the
/// container leaves the daemon finishing that create on its own time, after `rm -f` and the
/// listing that confirmed it: #229 caught three such creates at a load average near 80, each
/// within the 3 s its test waited. That test looked no longer, so a later one is not ruled
/// out; it is never started (its client died before `start`), and the startup sweep removes
/// it at the next launch by its label and its owner's pid.
pub const CREATE_SETTLE: Duration = Duration::from_secs(3);

/// [`remove`], for a container whose client was killed: confirmed absent, then looked for
/// again [`CREATE_SETTLE`] later, and removed again if a create the daemon was still
/// finishing has made it since. `Err` if it is still there after the second removal.
pub fn remove_settled(docker: &Docker, name: &str, deadline: Instant) -> Result<(), String> {
    remove_settled_after(docker, name, deadline, CREATE_SETTLE)
}

fn remove_settled_after(
    docker: &Docker,
    name: &str,
    deadline: Instant,
    settle: Duration,
) -> Result<(), String> {
    remove(docker, name, deadline)?;
    std::thread::sleep(settle.min(deadline.saturating_duration_since(Instant::now())));
    remove(docker, name, deadline)
}

/// `docker info` through the pinned socket: the daemon and its runtime names.
fn info(docker: &Docker, deadline: Instant) -> Result<(Daemon, Vec<String>), String> {
    let (status, reply) = bounded(
        docker.command().args(["info", "--format", "json"]),
        deadline,
    )?;
    if !status.success() {
        return Err(exited("info", status));
    }
    parse_info(&reply).ok_or_else(|| "its reply named no server".to_string())
}

/// The local image under `tag`, or `None` when the store has none. Never pulls:
/// `image inspect` reads the local store only.
pub fn inspect_image(docker: &Docker, tag: &str, deadline: Instant) -> Option<Image> {
    let (status, stdout) = bounded(
        docker
            .command()
            .args(["image", "inspect", "--format", "{{.Id}}", tag]),
        deadline,
    )
    .ok()?;
    let digest = String::from_utf8(stdout).ok()?.trim().to_string();
    (status.success() && !digest.is_empty()).then(|| Image {
        tag: tag.to_string(),
        digest,
    })
}

/// The digest [`DOCKERFILE_LABEL`] holds on the local image `id`. Anything that is not a
/// SHA-256 in hex is no digest: the label is the image's own text.
fn dockerfile_label(docker: &Docker, id: &str, deadline: Instant) -> Option<String> {
    let (status, stdout) = bounded(
        docker.command().args([
            "image",
            "inspect",
            "--format",
            "{{json .Config.Labels}}",
            id,
        ]),
        deadline,
    )
    .ok()?;
    let labels: serde_json::Value = serde_json::from_slice(&stdout).ok()?;
    let digest = labels.get(DOCKERFILE_LABEL)?.as_str()?;
    (status.success() && digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| digest.to_string())
}

/// Docker's own default endpoint, as docker reports it, accepted only as a `unix://`
/// socket that exists (A2 as decided). `env` is Tervin's own environment.
///
/// Both `DOCKER_HOST` and `DOCKER_CONTEXT` set is refused before anything runs. Otherwise
/// the CLI is asked, `docker context inspect` with no name, which resolves both variables,
/// `DOCKER_CONFIG` and the current context the way the person's own `docker` does, so
/// Tervin does not re-implement docker's order.
pub fn resolve_endpoint(
    docker: &Path,
    env: &dyn Fn(&str) -> Option<OsString>,
    deadline: Instant,
) -> Result<String, String> {
    let set = |name: &str| env(name).filter(|value| !value.is_empty());
    if set("DOCKER_HOST").is_some() && set("DOCKER_CONTEXT").is_some() {
        return Err(BOTH_SELECTORS.to_string());
    }
    let mut command = Command::new(docker);
    command
        .args([
            "context",
            "inspect",
            "--format",
            "{{.Endpoints.docker.Host}}",
        ])
        .stdin(Stdio::null());
    for name in ["DOCKER_HOST", "DOCKER_CONTEXT"] {
        match env(name) {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
    let (status, stdout) =
        bounded(&mut command, deadline).map_err(|why| format!("{DESTINATION_UNCHECKED}: {why}"))?;
    if !status.success() {
        return Err(format!(
            "{DESTINATION_UNCHECKED}: {}",
            exited("context inspect", status)
        ));
    }
    let endpoint = String::from_utf8_lossy(&stdout).trim().to_string();
    let Some(path) = endpoint.strip_prefix("unix://") else {
        let scheme = endpoint.split_once("://").map_or("no scheme", |(s, _)| s);
        return Err(format!(
            "docker's default endpoint is not a local socket ({scheme}); Tervin uses docker \
             only through one"
        ));
    };
    use std::os::unix::fs::FileTypeExt;
    if !std::fs::metadata(path).is_ok_and(|m| m.file_type().is_socket()) {
        return Err(format!(
            "docker's socket {path} is not present: start docker"
        ));
    }
    Ok(endpoint)
}

/// A docker lookup that did not happen is "could not check", never "not installed".
fn docker_lookup(found: Option<Located>) -> Located {
    found.unwrap_or_else(|| Located::Unproven {
        reason: "Tervin has not read the login shell's PATH yet; check again after a launch \
                 has"
        .to_string(),
    })
}

/// Ask docker what it has, by `deadline`. Starts no shell, and starts a container only
/// when `agent` is named: the version read, under the launch's own flags.
pub fn probe(image: Option<&str>, agent: Option<&str>, deadline: Instant) -> Probe {
    let docker = docker_lookup(binaries::locate_cached("docker", deadline));
    probe_with(
        docker,
        &|name| std::env::var_os(name),
        image,
        agent,
        deadline,
    )
}

/// [`probe`] after the lookup, with Tervin's environment given. Public so a test can stand
/// a docker in that answers as the machine running it does not.
pub fn probe_with(
    docker: Located,
    env: &dyn Fn(&str) -> Option<OsString>,
    image: Option<&str>,
    agent: Option<&str>,
    deadline: Instant,
) -> Probe {
    let requested = image.map(String::from);
    let bare = |docker: Located| {
        Probe::from_parts(docker, None, Vec::new(), requested.clone(), None, None)
    };
    let Some(path) = docker.path().map(Path::to_path_buf) else {
        return bare(docker);
    };
    let socket = match resolve_endpoint(&path, env, step(deadline, INFO_LIMIT)) {
        Ok(socket) => socket,
        Err(why) => return bare(docker).at(Err(why)),
    };
    let mut pinned = Docker {
        path,
        destination: Destination {
            socket: socket.clone(),
            daemon_id: String::new(),
        },
    };
    let Ok((daemon, runtimes)) = info(&pinned, step(deadline, INFO_LIMIT)) else {
        return bare(docker).at(Ok(socket));
    };
    pinned.destination.daemon_id = daemon.id.clone();
    let image = image.and_then(|tag| inspect_image(&pinned, tag, step(deadline, INSPECT_LIMIT)));
    let agent_in_image = image.as_ref().zip(agent).and_then(|(image, agent)| {
        let plan = Plan::for_probe(pinned.clone(), image.clone(), agent);
        read_version(&plan, step(deadline, RUN_LIMIT + REMOVE_LIMIT))
    });
    let mut probe = Probe::from_parts(
        docker,
        Some(daemon),
        runtimes,
        requested,
        image,
        agent_in_image,
    )
    .at(Ok(socket));
    probe.agent = agent.map(String::from);
    probe.dockerfile_label = probe
        .image
        .as_ref()
        .and_then(|image| dockerfile_label(&pinned, &image.digest, step(deadline, INSPECT_LIMIT)));
    probe
}

/// What one observation saw, when, and about what. Evidence about the moment it names,
/// never a current guarantee: it counts only for the same destination, tier, image id
/// and agent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Observation {
    pub level: CapabilityLevel,
    /// When the check returned, not when anything was drawn.
    pub observed_at: Timestamp,
    /// What was run.
    pub check: String,
    pub tier: Isolation,
    pub image_id: String,
    /// The agent the check was made for: the launch's, not the `sh` that ran it.
    pub agent: String,
    pub destination: Destination,
}

/// The flags an observation ran under, for a note that has to name them.
const HARDENING: &str = "--user, --cap-drop ALL, --security-opt no-new-privileges, \
                         --read-only and --pids-limit";

/// Start one container with a launch's own flags and watch the hardening hold.
///
/// `Supported` only when all of it was seen: a write inside the mount reached the host
/// owned by the plan's `uid:gid`, a write outside was refused, the process held no
/// capabilities, and the exit status was the script's own. Anything else is `Partial`
/// naming what did not hold. No flag is dropped to make an image start: an image that
/// cannot run under them stays unobserved and the note says so.
///
/// `scratch` is mounted in place of the plan's own mounts. What is being observed is
/// the flags and the image, and the user's worktree is not a place to write a probe.
/// The network is not part of the claim: the posture is open egress and says so.
pub fn observe(plan: &Plan, scratch: &Path, deadline: Instant) -> Observation {
    let tag = plan.image.tag.clone();
    let (run, wrapped) = observe_run(plan, scratch);
    let ran = run_short(&run, &wrapped, deadline);
    let written = scratch.join(INSIDE);
    let owner = {
        use std::os::unix::fs::MetadataExt;
        std::fs::metadata(&written).ok().map(|m| (m.uid(), m.gid()))
    };
    let _ = std::fs::remove_file(&written);
    let level = match ran {
        Ok((status, stdout)) => judge(&tag, status, &stdout, owner, (plan.uid, plan.gid)),
        Err(why) => CapabilityLevel::partial(format!(
            "a container of {tag} did not start and finish under {HARDENING} by its \
             deadline, so nothing was observed: {why}"
        )),
    };
    Observation {
        level,
        observed_at: tervin_core::now(),
        check: "observe".to_string(),
        tier: plan.tier,
        image_id: plan.image.digest.clone(),
        agent: plan.agent.clone(),
        destination: plan.docker.destination.clone(),
    }
}

const INSIDE: &str = "tervin-observe-inside";

fn observe_run(plan: &Plan, scratch: &Path) -> (Plan, LaunchConfig) {
    let mut plan = plan
        .clone()
        .named("observe", &uuid::Uuid::new_v4().simple().to_string());
    plan.mounts = vec![Mount::same_path(scratch, Mode::Rw)];
    plan.workdir = scratch.to_path_buf();
    plan.agent = "sh".into();
    let mut config = LaunchConfig::new(ThreadId::new(), scratch.to_string_lossy());
    config.extra_args = vec![
        "-c".into(),
        // 7 is the script's own last word: docker's failures to start are 125 to 127.
        format!(
            "echo a > {INSIDE}; \
             if echo b > /tervin-observe-outside; then echo outside=written; \
             else echo outside=refused; fi; \
             grep CapEff /proc/1/status; exit 7"
        ),
    ];
    let wrapped = wrap(config, &plan);
    (plan, wrapped)
}

/// What one observation's run shows: `Supported` only when every check held.
fn judge(
    tag: &str,
    status: std::process::ExitStatus,
    stdout: &[u8],
    owner: Option<(u32, u32)>,
    expected: (u32, u32),
) -> CapabilityLevel {
    if status.code() != Some(7) {
        return CapabilityLevel::partial(format!(
            "the check did not run to its end in {tag} (docker exited with {}): it needs \
             `sh` in the image and an image that starts under {HARDENING}",
            status
                .code()
                .map_or("no status".to_string(), |c| c.to_string())
        ));
    }
    let stdout = String::from_utf8_lossy(stdout);
    let caps = stdout
        .lines()
        .find_map(|line| line.strip_prefix("CapEff:"))
        .map(str::trim);
    let mut failed = Vec::new();
    match owner {
        None => failed.push("a write inside the mount did not reach the host".to_string()),
        Some(owner) if owner != expected => failed.push(format!(
            "a write inside the mount reached the host owned by {}:{}, not {}:{}",
            owner.0, owner.1, expected.0, expected.1
        )),
        Some(_) => {}
    }
    if !stdout.lines().any(|line| line == "outside=refused") {
        failed.push("a write outside the mount was not refused".to_string());
    }
    match caps {
        Some(caps) if !caps.is_empty() && caps.chars().all(|c| c == '0') => {}
        Some(caps) => failed.push(format!("the process held capabilities (CapEff {caps})")),
        None => failed.push("the process's capabilities could not be read".to_string()),
    }
    if failed.is_empty() {
        // Observed: this probe's own reading of the three checks above, in the container it
        // just ran (`a_container_cannot_write_outside_its_mount_and_holds_no_capabilities`).
        CapabilityLevel::Supported
    } else {
        CapabilityLevel::partial(format!("observed in {tag}: {}", failed.join("; ")))
    }
}

/// Why both container segments are unmet for a Claude profile (T002 as decided).
pub const CLAUDE_HELD_BACK: &str = "Container is not offered for Claude Code until a Claude in a \
    container has been observed asking for permission through Tervin. Use a profile for another \
    agent, or launch in a worktree.";

/// Why both container segments are unmet for a Muse profile: its adapter does not remove the
/// container its docker client starts, as the others' reapers do.
pub const MUSE_HELD_BACK: &str = "Container is not offered for Muse Code: Tervin cannot yet stop \
    a Muse container it started, and no Muse in a container has been observed asking for \
    permission through Tervin. Use a profile for another agent, or launch in a worktree.";

/// `Some` with the hold's sentence for a Muse profile ([`crate::muse::runs`]), or for a Claude
/// profile: runtime `claude-code` (the native adapter's id) or `claude-code-acp` whatever the binary, or a binary whose file name is
/// `claude` or `claude-code-acp` under any runtime. The narrower reading the decision took:
/// a wrapper with another name that runs Claude under another runtime is not recognised.
pub fn container_hold(runtime_id: &str, binary: &str) -> Option<&'static str> {
    let held_runtime = [crate::claude::RUNTIME_ID, crate::acp::CLAUDE_ACP_RUNTIME_ID];
    let name = Path::new(binary)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(binary);
    if crate::muse::runs(runtime_id, binary) {
        return Some(MUSE_HELD_BACK);
    }
    (held_runtime.contains(&runtime_id)
        || ["claude", crate::acp::CLAUDE_ACP_RUNTIME_ID].contains(&name))
    .then_some(CLAUDE_HELD_BACK)
}

/// What the permission gate does inside a container for `runtime_id`, when that differs
/// from outside: Claude Code's hook gate does not reach in (T025). Unreachable while
/// [`container_hold`] holds Claude back, and written so lifting it does not reopen this.
pub fn gate_note(runtime_id: &str) -> Option<&'static str> {
    (runtime_id == crate::claude::RUNTIME_ID).then_some(crate::claude::CONTAINER_GATE_NOTE)
}

// ------------------------------------------------- a launch's container (A1 as decided)

/// What cleanup needs to find a launch's container again: its name, the Thread it was
/// started for, the pinned docker it was started on, and the record that outlives this
/// process.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContainerIdentity {
    pub name: String,
    pub thread: ThreadId,
    pub docker: Docker,
    pub record: PathBuf,
}

impl ContainerIdentity {
    /// The sentence Stop and the reaper publish when the container was not seen gone.
    pub fn unconfirmed(&self, worktree: &str, why: &str) -> String {
        format!(
            "The docker client stopped; container {} could not be removed: {why}. It may still \
             be running with {worktree} mounted.",
            self.name
        )
    }
}

/// The docker client as the kernel reported it once it was spawned. A command line is
/// never evidence of whose process something is; these three are (A1 part 8).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClientIdentity {
    pub pid: u32,
    /// `pbi_start_tvsec` and `pbi_start_tvusec` from `proc_pidinfo(PROC_PIDTBSDINFO)`.
    pub start_sec: u64,
    pub start_usec: u64,
    /// The executable as `proc_pidpath` reported it.
    pub path: String,
}

/// What one read of a pid answered.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KernelRead {
    Running(ClientIdentity),
    /// Exited, waiting for its parent to reap it: runs nothing and sends nothing.
    Zombie,
    /// `ESRCH`.
    NoSuchProcess,
    /// Any other failure, said.
    Refused(String),
}

/// What a recorded client is now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ClientState {
    Gone,
    /// The pid answers with the recorded start time and path.
    Recorded,
    /// Nothing may be signalled, and why.
    Ambiguous(String),
}

/// The longest executable path a record keeps: `PATH_MAX` on macOS.
const PATH_MAX: usize = 1024;

/// When the process `pid` started, in seconds and microseconds, or why that is not known: it is not
/// running, or the kernel would not say. Its program is not asked for, because a process whose
/// file was deleted, as an update does, has none and runs on.
#[cfg(target_os = "macos")]
pub(crate) fn read_start(pid: u32) -> Result<(u64, u64), KernelRead> {
    let Ok(id) = i32::try_from(pid) else {
        return Err(KernelRead::Refused(format!("{pid} is not a process id")));
    };
    // SAFETY: `info` is plain data sized for the call, and the kernel writes at most
    // `size` bytes into it.
    let mut info: libc::proc_bsdinfo = unsafe { std::mem::zeroed() };
    let size = std::mem::size_of::<libc::proc_bsdinfo>() as i32;
    let got = unsafe {
        libc::proc_pidinfo(
            id,
            libc::PROC_PIDTBSDINFO,
            0,
            (&mut info as *mut libc::proc_bsdinfo).cast(),
            size,
        )
    };
    if got <= 0 {
        let error = std::io::Error::last_os_error();
        return Err(match error.raw_os_error() {
            Some(libc::ESRCH) => KernelRead::NoSuchProcess,
            _ => KernelRead::Refused(format!("proc_pidinfo({pid}) failed: {error}")),
        });
    }
    if got < size {
        return Err(KernelRead::Refused(format!(
            "proc_pidinfo({pid}) answered short"
        )));
    }
    if info.pbi_status == libc::SZOMB {
        return Err(KernelRead::Zombie);
    }
    Ok((info.pbi_start_tvsec, info.pbi_start_tvusec))
}

/// Read `pid` from the kernel: its start time, its state and its executable.
#[cfg(target_os = "macos")]
pub fn read_process(pid: u32) -> KernelRead {
    let (start_sec, start_usec) = match read_start(pid) {
        Ok(start) => start,
        Err(why) => return why,
    };
    let id = pid as i32;
    let mut buffer = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
    // SAFETY: the buffer is as long as the length passed.
    let len = unsafe { libc::proc_pidpath(id, buffer.as_mut_ptr().cast(), buffer.len() as u32) };
    if len <= 0 {
        let error = std::io::Error::last_os_error();
        return match error.raw_os_error() {
            Some(libc::ESRCH) => KernelRead::NoSuchProcess,
            _ => KernelRead::Refused(format!("proc_pidpath({pid}) failed: {error}")),
        };
    }
    buffer.truncate(len as usize);
    match String::from_utf8(buffer) {
        Ok(path) => KernelRead::Running(ClientIdentity {
            pid,
            start_sec,
            start_usec,
            path,
        }),
        Err(_) => KernelRead::Refused(format!("process {pid}'s executable path is not UTF-8")),
    }
}

/// Only macOS's calls are read, and macOS is the only platform claimed.
#[cfg(not(target_os = "macos"))]
pub(crate) fn read_start(pid: u32) -> Result<(u64, u64), KernelRead> {
    Err(read_process(pid))
}

#[cfg(not(target_os = "macos"))]
pub fn read_process(_pid: u32) -> KernelRead {
    KernelRead::Refused("a process's identity cannot be read on this platform".into())
}

/// What the recorded client is now, from one read of its pid. Gone, reissued and exited
/// are not signalled; a differing path, a refused read or no identity are ambiguous.
pub fn classify(recorded: Option<&ClientIdentity>, read: &KernelRead) -> ClientState {
    let Some(recorded) = recorded else {
        return ClientState::Ambiguous("the record holds no docker client".into());
    };
    match read {
        KernelRead::NoSuchProcess | KernelRead::Zombie => ClientState::Gone,
        KernelRead::Running(now)
            if (now.start_sec, now.start_usec) != (recorded.start_sec, recorded.start_usec) =>
        {
            ClientState::Gone
        }
        KernelRead::Running(now) if now.path != recorded.path => ClientState::Ambiguous(format!(
            "process {} started when the client did but runs {}, not {}",
            now.pid, now.path, recorded.path
        )),
        KernelRead::Running(_) => ClientState::Recorded,
        KernelRead::Refused(why) => ClientState::Ambiguous(why.clone()),
    }
}

/// The launch's outcome, as `attempt_launch` records it (A1 part 9).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Launched,
    Failed,
}

/// One container launch, on disk before its client is spawned (A1 part 7).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContainerRecord {
    pub container: String,
    pub docker: PathBuf,
    pub socket: String,
    pub daemon_id: String,
    pub task: String,
    pub thread: String,
    pub worktree: PathBuf,
    pub branch: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    pub owner_pid: u32,
    pub written_at: Timestamp,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome: Option<Outcome>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cleaned_at: Option<Timestamp>,
    /// Last, because TOML writes a table after every plain value.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client: Option<ClientIdentity>,
    /// Who held the Task before a handoff's launch, given it back when that launch is retired.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub handed_from: Option<tervin_core::work::Holder>,
}

impl ContainerRecord {
    /// The pinned docker the container was started on.
    pub fn pinned(&self) -> Docker {
        Docker {
            path: self.docker.clone(),
            destination: Destination {
                socket: self.socket.clone(),
                daemon_id: self.daemon_id.clone(),
            },
        }
    }
}

/// The largest record read. The three paths are each at most `PATH_MAX` (1024 bytes) and
/// at most 2 KiB as TOML, where a `"` or `\` is escaped to two bytes; the socket (at most
/// 104, `sun_path`), the ids, the name, the daemon `ID`, the port, the outcome and the
/// times stay under 1 KiB. 8 KiB holds that with room, and anything larger is not ours.
pub const RECORD_LIMIT: u64 = 8 * 1024;

/// Where the records live: one directory every build on this machine shares.
pub fn records_dir() -> PathBuf {
    tervin_core::paths::config_dir().join("containers")
}

/// A launch's record: `<task-id>.<thread-id>.toml`.
pub fn record_path(dir: &Path, task: &str, thread: &str) -> PathBuf {
    dir.join(format!("{task}.{thread}.toml"))
}

/// The records directory at `dir`, held open by descriptor below its parent, the
/// configuration directory, trusted as [`write_record`]'s base is: a link at `dir` is refused
/// rather than followed, and what is read or removed is in the directory opened (wave 1 code
/// review round 2, N2).
fn open_records(dir: &Path) -> std::io::Result<tervin_core::paths::CheckedDir> {
    tervin_core::paths::CheckedDir::open(dir.parent().unwrap_or(dir), dir)
}

/// Write `record` whole at `path`, in a directory only its owner can enter, with the
/// directory synced. Neither the records directory nor the record's own name is followed
/// when it is a link: what the record names decides what a release refuses, so it is never
/// written into a file Tervin did not make.
pub fn write_record(path: &Path, record: &ContainerRecord) -> Result<(), String> {
    let text = toml::to_string(record).map_err(|e| format!("could not compose: {e}"))?;
    let dir = path.parent().unwrap_or(Path::new("."));
    // The records directory's parent is the configuration directory, the trusted base.
    tervin_core::paths::write_private_within(dir.parent().unwrap_or(dir), path, text).map_err(|e| {
        format!(
            "the container record {} could not be written: {e}",
            path.display()
        )
    })
}

/// Read one record, refusing one larger than [`RECORD_LIMIT`] or whose Task id differs
/// from its file name's.
pub fn read_record(path: &Path) -> Result<ContainerRecord, String> {
    let records = open_records(path.parent().unwrap_or(Path::new(".")))
        .map_err(|e| format!("it could not be read: {e}"))?;
    read_record_in(&records, path)
}

/// [`read_record`] in a records directory already open: `path` names the file, and only its
/// last component is opened, inside `records`.
fn read_record_in(
    records: &tervin_core::paths::CheckedDir,
    path: &Path,
) -> Result<ContainerRecord, String> {
    use std::io::Read;
    let mut text = String::new();
    records
        .open_file(path.file_name().unwrap_or_default())
        .and_then(|file| file.take(RECORD_LIMIT + 1).read_to_string(&mut text))
        .map_err(|e| format!("it could not be read: {e}"))?;
    if text.len() as u64 > RECORD_LIMIT {
        return Err(format!("it is larger than {} KiB", RECORD_LIMIT / 1024));
    }
    let record: ContainerRecord =
        toml::from_str(&text).map_err(|e| format!("it is not a container record: {e}"))?;
    let named = path
        .file_name()
        .and_then(|n| n.to_str())
        .and_then(|n| n.split('.').next())
        .unwrap_or_default();
    if record.task != named {
        return Err(format!(
            "it names Task {} but its file name names {named}",
            record.task
        ));
    }
    Ok(record)
}

/// Remove a record and sync its directory, inside the records directory opened by descriptor.
pub fn remove_record(path: &Path) -> Result<(), String> {
    open_records(path.parent().unwrap_or(Path::new(".")))
        .and_then(|records| records.remove(path.file_name().unwrap_or_default()))
        .map_err(|e| {
            format!(
                "the container record {} could not be removed: {e}",
                path.display()
            )
        })
}

/// One file in the records directory.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RecordEntry {
    Record {
        path: PathBuf,
        record: Box<ContainerRecord>,
    },
    /// Named like a record and not readable as one: it quarantines the Task its name names.
    Unreadable {
        path: PathBuf,
        task: String,
        why: String,
    },
    /// A name Tervin never writes: whose it is cannot be told.
    Stray { path: PathBuf },
}

/// Every record in `dir`. A missing directory holds none; one that cannot be listed is
/// `Err`, which quarantines every claimed Task. A `write_private` temporary file is not
/// a record: the launch spawns nothing until the rename has returned.
pub fn read_records(dir: &Path) -> Result<Vec<RecordEntry>, String> {
    // A linked records directory is listed nowhere: its files are not ones Tervin wrote. The
    // directory is opened once, and listed and read through that descriptor.
    let records = match open_records(dir) {
        Ok(records) => records,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("{} could not be listed: {e}", dir.display())),
    };
    let names = records
        .names()
        .map_err(|e| format!("{} could not be listed: {e}", dir.display()))?;
    let mut found = Vec::new();
    for name in names {
        let path = dir.join(&name);
        let name = name.to_str().unwrap_or_default();
        if name.contains(".toml.tmp-") {
            continue;
        }
        let parts: Vec<&str> = name.split('.').collect();
        if parts.len() != 3 || parts[2] != "toml" || parts[0].is_empty() || parts[1].is_empty() {
            found.push(RecordEntry::Stray { path });
            continue;
        }
        let task = parts[0].to_string();
        found.push(match read_record_in(&records, &path) {
            Ok(record) => RecordEntry::Record {
                path,
                record: Box::new(record),
            },
            Err(why) => RecordEntry::Unreadable { path, task, why },
        });
    }
    Ok(found)
}

/// Read the client the kernel reports for `pid` and rewrite `record` with it, before the
/// adapter does anything else with the client (A1 part 8).
pub fn record_client(record: &Path, pid: u32) -> Result<ClientIdentity, String> {
    let fail = |why: String| format!("the docker client's identity could not be recorded: {why}");
    let client = match read_process(pid) {
        KernelRead::Running(client) => client,
        KernelRead::Zombie | KernelRead::NoSuchProcess => {
            return Err(fail(format!("process {pid} had already exited")))
        }
        KernelRead::Refused(why) => return Err(fail(why)),
    };
    if client.path.len() > PATH_MAX || client.path.chars().any(char::is_control) {
        return Err(fail(
            "its executable path is too long or holds a control character".into(),
        ));
    }
    let mut written = read_record(record).map_err(fail)?;
    written.client = Some(client.clone());
    write_record(record, &written).map_err(fail)?;
    Ok(client)
}

/// Rewrite `record` without its client, before a later client of the same record is
/// spawned, so a crash between that spawn and its `record_client` is never read as the
/// previous, finished client (A1 part 8).
pub fn clear_client(record: &Path) -> Result<(), String> {
    let mut written = read_record(record)?;
    written.client = None;
    write_record(record, &written)
}

/// Stop a client the record names, by its kernel identity alone: read again immediately
/// before the signal and sent only if pid, start time and path still match; then read
/// until it is gone, within `within` (A1 part 8). A command line is never read.
///
/// Two residuals stay, written in A1 part 8: a process carrying all three of the client's
/// values, and the client ending and its pid being issued again between the last read and
/// `kill`. Both need a coincidence inside one read-and-signal step on one thread.
pub fn stop_recorded_client(recorded: &ClientIdentity, within: Duration) -> Result<(), String> {
    match classify(Some(recorded), &read_process(recorded.pid)) {
        ClientState::Gone => return Ok(()),
        ClientState::Ambiguous(why) => return Err(why),
        ClientState::Recorded => {}
    }
    #[cfg(unix)]
    {
        let Ok(pid) = i32::try_from(recorded.pid) else {
            return Err(format!("{} is not a process id", recorded.pid));
        };
        // SAFETY: `kill` takes plain integers and touches no memory.
        unsafe {
            libc::kill(pid, libc::SIGKILL);
        }
    }
    let until = Instant::now() + within;
    while Instant::now() < until {
        if classify(Some(recorded), &read_process(recorded.pid)) == ClientState::Gone {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Err(format!("the docker client {} did not stop", recorded.pid))
}

/// The startup sweep, a second net under the records (A1, "Common to every option"):
/// remove each container labelled `org.tervin.purpose` whose `org.tervin.pid` names no
/// running process, or one started after the container was created. Anything it cannot
/// attribute is left and said. Reads only the socket it is given.
pub fn sweep(docker: &Docker, deadline: Instant) -> Vec<String> {
    let mut said = Vec::new();
    let listed = bounded(
        docker.command().args([
            "container",
            "ls",
            "-a",
            "--filter",
            &format!("label={PURPOSE_LABEL}"),
            "--format",
            &format!("{{{{.Names}}}}\t{{{{.Label \"{PID_LABEL}\"}}}}\t{{{{.CreatedAt}}}}"),
        ]),
        deadline,
    );
    let Ok((status, listed)) =
        listed.map_err(|why| said.push(format!("the sweep could not list containers: {why}")))
    else {
        return said;
    };
    if !status.success() {
        said.push(exited("container ls", status));
        return said;
    }
    for line in String::from_utf8_lossy(&listed).lines() {
        let mut fields = line.split('\t');
        let (Some(name), Some(pid), Some(created)) = (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        // `CreatedAt` reads `2026-11-16 17:05:46 +0100 CET`; the zone name is dropped.
        let created = jiff::Timestamp::strptime(
            "%Y-%m-%d %H:%M:%S %z",
            created.rsplit_once(' ').map_or(created, |(at, _)| at),
        )
        .map(Timestamp::from);
        let owner_gone = match (pid.parse::<u32>(), created) {
            (Ok(pid), Ok(created)) => match read_process(pid) {
                KernelRead::NoSuchProcess | KernelRead::Zombie => true,
                KernelRead::Running(p) => Timestamp::from_timestamp(p.start_sec as i64, 0)
                    .is_some_and(|started| started > created),
                KernelRead::Refused(_) => false,
            },
            _ => false,
        };
        if !owner_gone {
            said.push(format!(
                "{name}: left, its Tervin process is running or cannot be told"
            ));
            continue;
        }
        if let Err(why) = remove(docker, name, deadline) {
            said.push(format!("{name}: could not be removed: {why}"));
        }
    }
    said
}

type ReapedWatch = crate::runtime::Reaped;

/// From a container launch's spawn until its session is handed over, the client's stop
/// sender and its `reaped` observation, with the container's identity (A1 part 6).
pub struct LaunchGuard {
    container: ContainerIdentity,
    stop: Option<tokio::sync::oneshot::Sender<()>>,
    reaped: ReapedWatch,
}

/// A guard dropped before hand-over: what the reaper on `AppState` takes and finishes.
pub struct Abandoned {
    pub container: ContainerIdentity,
    stop: Option<tokio::sync::oneshot::Sender<()>>,
    reaped: ReapedWatch,
}

impl Abandoned {
    /// Stop the client and wait until its reaper published: the client reaped, and the
    /// container's removal observed or not. `Err` is the reaper's sentence.
    pub async fn finish(mut self) -> std::result::Result<(), String> {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
        crate::runtime::wait_for_reaped(&self.reaped)
            .await
            .map_err(|e| e.to_string())
    }
}

static ABANDONED: parking_lot::Mutex<Vec<Abandoned>> = parking_lot::Mutex::new(Vec::new());
static ABANDONED_NOTIFY: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Take every abandoned launch, for the reaper that owns them from then on.
pub fn take_abandoned() -> Vec<Abandoned> {
    std::mem::take(&mut *ABANDONED.lock())
}

/// Woken each time a launch is abandoned.
pub fn abandoned_notify() -> &'static tokio::sync::Notify {
    &ABANDONED_NOTIFY
}

impl LaunchGuard {
    /// Hold a spawned client. Its identity is recorded first; when it cannot be, the
    /// client is stopped and the launch fails with that sentence, through [`abort`].
    ///
    /// [`abort`]: LaunchGuard::abort
    pub async fn arm(
        container: ContainerIdentity,
        pid: Option<u32>,
        stop: tokio::sync::oneshot::Sender<()>,
        reaped: ReapedWatch,
    ) -> crate::runtime::Result<Self> {
        let record = container.record.clone();
        let guard = Self {
            container,
            stop: Some(stop),
            reaped,
        };
        let recorded = match pid {
            Some(pid) => tokio::task::spawn_blocking(move || record_client(&record, pid))
                .await
                .unwrap_or_else(|e| {
                    Err(format!(
                        "the docker client's identity could not be recorded: {e}"
                    ))
                }),
            None => Err("the docker client's identity could not be recorded: it has no pid".into()),
        };
        match recorded {
            Ok(_) => Ok(guard),
            Err(why) => Err(guard
                .abort(crate::runtime::RuntimeError::Protocol(why))
                .await),
        }
    }

    /// The failure path before hand-over: stop the client, wait for its reaper, which
    /// removes the container after the client is reaped. `cause` unchanged when the
    /// removal was observed; otherwise [`RuntimeError::ContainerUnconfirmed`].
    ///
    /// [`RuntimeError::ContainerUnconfirmed`]: crate::runtime::RuntimeError::ContainerUnconfirmed
    pub async fn abort(
        mut self,
        cause: crate::runtime::RuntimeError,
    ) -> crate::runtime::RuntimeError {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
        match crate::runtime::wait_for_reaped(&self.reaped).await {
            Ok(()) => cause,
            Err(removal) => crate::runtime::RuntimeError::ContainerUnconfirmed {
                container: Box::new(self.container.clone()),
                cause: cause.to_string(),
                removal: removal.to_string(),
            },
        }
    }

    /// The session takes the stop sender; the guard is disarmed. `None` only for a guard
    /// whose sender was already used, which `abort` and `hand_over` both consume.
    pub fn hand_over(mut self) -> Option<tokio::sync::oneshot::Sender<()>> {
        self.stop.take()
    }
}

impl Drop for LaunchGuard {
    fn drop(&mut self) {
        // `Drop` cannot await: the client, its observation and the container go to the
        // process-wide list the reaper on `AppState` drains, and are lost only if the
        // process ends, which the record covers.
        if let Some(stop) = self.stop.take() {
            ABANDONED.lock().push(Abandoned {
                container: self.container.clone(),
                stop: Some(stop),
                reaped: self.reaped.clone(),
            });
            ABANDONED_NOTIFY.notify_one();
        }
    }
}

/// How an adapter holds its client's stop sender from the spawn until hand-over: in a
/// [`LaunchGuard`] for a container launch, bare otherwise.
pub enum Armed {
    Guard(LaunchGuard),
    Plain(tokio::sync::oneshot::Sender<()>, ReapedWatch),
}

impl Armed {
    /// Arm a guard when the launch has a container, recording its client first.
    pub async fn new(
        container: Option<ContainerIdentity>,
        pid: Option<u32>,
        stop: tokio::sync::oneshot::Sender<()>,
        reaped: ReapedWatch,
    ) -> crate::runtime::Result<Self> {
        match container {
            Some(container) => Ok(Self::Guard(
                LaunchGuard::arm(container, pid, stop, reaped).await?,
            )),
            None => Ok(Self::Plain(stop, reaped)),
        }
    }

    /// The session takes the stop sender.
    pub fn hand_over(self) -> Option<tokio::sync::oneshot::Sender<()>> {
        match self {
            Self::Guard(guard) => guard.hand_over(),
            Self::Plain(stop, _) => Some(stop),
        }
    }

    /// A failure before hand-over: `cause`, once the client was stopped and reaped, and for a
    /// guarded launch its container removed. The caller then gives away what the launch held, so
    /// it is not answered while the process may still write (#844).
    pub async fn fail(self, cause: crate::runtime::RuntimeError) -> crate::runtime::RuntimeError {
        match self {
            Self::Guard(guard) => guard.abort(cause).await,
            Self::Plain(stop, reaped) => {
                let _ = stop.send(());
                let end = crate::runtime::wait_for_reaped(&reaped);
                cause
                    .once_ended(crate::runtime::ended_within(crate::runtime::END_WITHIN, end).await)
            }
        }
    }
}

/// What a client's reaper publishes and says, from the client's exit and, for a
/// container launch, the removal that follows it.
/// Which process a report names as the one that exited: for a container launch the child
/// Tervin spawned and reaped is the docker client, never the agent, which nobody observed.
pub fn exited_process(container: Option<&ContainerIdentity>, own: &'static str) -> &'static str {
    if container.is_some() {
        "the docker client"
    } else {
        own
    }
}

pub async fn reaped_and_said(
    container: Option<&ContainerIdentity>,
    worktree: &str,
    status: &std::io::Result<std::process::ExitStatus>,
) -> (std::result::Result<(), String>, String) {
    let process = if container.is_some() {
        "the docker client"
    } else {
        "agent process"
    };
    let mut detail = match status {
        Ok(s) if s.success() => format!("{process} exited"),
        Ok(s) => format!("{process} exited with status {s}"),
        Err(e) => format!("could not reap {process}: {e}"),
    };
    let published = match status {
        Ok(_) => after_client_reaped(container, worktree).await,
        Err(e) => Err(e.to_string()),
    };
    if let (Some(_), Err(why)) = (container, &published) {
        detail.push_str("; ");
        detail.push_str(why);
    }
    (published, detail)
}

/// What a container launch's reaper publishes once its client has been reaped: the
/// container removed and confirmed, or the sentence saying it was not (A1 part 4).
pub async fn after_client_reaped(
    container: Option<&ContainerIdentity>,
    worktree: &str,
) -> std::result::Result<(), String> {
    let Some(container) = container else {
        return Ok(());
    };
    let (docker, name) = (container.docker.clone(), container.name.clone());
    let removed = tokio::task::spawn_blocking(move || {
        remove_settled(&docker, &name, Instant::now() + REMOVE_LIMIT)
    })
    .await
    .unwrap_or_else(|e| Err(format!("the removal did not finish: {e}")));
    removed.map_err(|why| container.unconfirmed(worktree, &why))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SOCKET: &str = "unix:///tmp/tervin-test-docker.sock";

    fn pinned() -> Docker {
        Docker {
            path: "/usr/local/bin/docker".into(),
            destination: Destination {
                socket: SOCKET.into(),
                daemon_id: "daemon-a".into(),
            },
        }
    }

    fn plan(tier: Isolation) -> Plan {
        Plan {
            tier,
            docker: pinned(),
            image: Image {
                tag: "tervin/demo".into(),
                digest: "sha256:abc".into(),
            },
            mounts: vec![Mount::same_path("/w/thread", Mode::Rw)],
            network: Network::Bridge,
            agent: "claude".into(),
            uid: 501,
            gid: 20,
            name: None,
            labels: Vec::new(),
            workdir: "/w/thread".into(),
        }
    }

    fn config() -> LaunchConfig {
        let mut config = LaunchConfig::new(ThreadId::new(), "/w/thread");
        config.binary = Some("/opt/homebrew/bin/claude".into());
        config.extra_args = vec!["--profile-flag".into(), "value".into()];
        config
    }

    fn args(tier: Isolation, config: LaunchConfig) -> Vec<String> {
        wrap(config, &plan(tier)).extra_args
    }

    /// Whether `flag value` appears as two adjacent arguments.
    fn has_pair(args: &[String], flag: &str, value: &str) -> bool {
        args.windows(2).any(|w| w[0] == flag && w[1] == value)
    }

    fn forwarded(args: &[String]) -> Vec<&str> {
        args.windows(2)
            .filter(|w| w[0] == "-e")
            .map(|w| w[1].as_str())
            .collect()
    }

    #[test]
    fn the_wrapped_program_is_docker_and_the_profiles_arguments_follow_the_image() {
        let wrapped = wrap(config(), &plan(Isolation::Container));
        assert_eq!(wrapped.binary.as_deref(), Some("/usr/local/bin/docker"));
        assert_eq!(wrapped.isolation, Isolation::Container);
        assert_eq!(wrapped.extra_args[..3], ["--host", SOCKET, "run"]);
        let tail = &wrapped.extra_args[wrapped.extra_args.len() - 3..];
        assert_eq!(tail, ["sha256:abc", "--profile-flag", "value"]);
    }

    /// The two arguments before the image id and everything after it.
    fn around_the_image(args: &[String]) -> (&[String], &[String]) {
        let at = args
            .iter()
            .position(|a| a == "sha256:abc")
            .expect("the image id");
        (&args[at - 2..at], &args[at + 1..])
    }

    #[test]
    fn every_container_tervin_starts_names_its_entrypoint() {
        let launch = args(Isolation::Container, config());
        assert_eq!(
            around_the_image(&launch),
            (
                &["--entrypoint".to_string(), "claude".into()][..],
                &["--profile-flag".to_string(), "value".into()][..]
            )
        );
        let (_, read) = version_run(&plan(Isolation::Container));
        assert_eq!(
            around_the_image(&read.extra_args),
            (
                &["--entrypoint".to_string(), "claude".into()][..],
                &["--version".to_string()][..]
            )
        );
        let (_, check) = observe_run(&plan(Isolation::Container), Path::new("/scratch"));
        let (before, after) = around_the_image(&check.extra_args);
        assert_eq!(before, ["--entrypoint", "sh"]);
        assert_eq!(after[0], "-c");
        assert_eq!(after.len(), 2, "{after:?}");
    }

    #[test]
    fn what_the_image_printed_is_one_bounded_line() {
        let mut printed = b"agent 1.0 \x1b[31m\x07\t".to_vec();
        printed.extend(std::iter::repeat_n(b'x', 10 * 1024));
        printed.extend(b"\nsecond line\n");
        let line = printed_line(&printed).expect("a line");
        assert!(line.len() <= 200, "{} bytes", line.len());
        assert!(!line.chars().any(char::is_control), "{line:?}");
        assert!(line.starts_with("agent 1.0"), "{line:?}");
        assert!(!line.contains("second"));
        assert_eq!(printed_line(b"\x07\n"), None);
    }

    #[test]
    fn the_two_short_containers_are_named_and_labelled_for_the_sweep() {
        for (purpose, (plan, run)) in [
            ("version", version_run(&plan(Isolation::Container))),
            (
                "observe",
                observe_run(&plan(Isolation::Container), Path::new("/s")),
            ),
        ] {
            let name = plan.name.as_deref().expect("named");
            assert!(name.starts_with(&format!("tervin-{purpose}-")), "{name}");
            assert!(has_pair(&run.extra_args, "--name", name));
            for label in [
                format!("org.tervin.purpose={purpose}"),
                format!("org.tervin.pid={}", std::process::id()),
            ] {
                assert!(has_pair(&run.extra_args, "--label", &label), "{label}");
            }
        }
    }

    #[test]
    fn no_environment_value_ever_appears_in_the_arguments() {
        let mut config = config();
        config.env = vec![("ANTHROPIC_API_KEY".into(), "sk-secret".into())];
        let wrapped = wrap(config, &plan(Isolation::Container));
        let names = forwarded(&wrapped.extra_args);
        assert!(names.contains(&"ANTHROPIC_API_KEY"));
        assert!(!wrapped.extra_args.iter().any(|a| a.contains("sk-secret")));
        // The container's own home is a constant of this module and the one assignment.
        let assigned: Vec<_> = names.iter().filter(|n| n.contains('=')).collect();
        assert_eq!(assigned, [&"HOME=/home/agent"]);
        assert!(
            wrapped
                .env
                .contains(&("ANTHROPIC_API_KEY".to_string(), "sk-secret".to_string())),
            "the value stays on the config, for the client to inherit"
        );
    }

    #[test]
    fn an_empty_variable_is_a_removal_and_is_not_forwarded() {
        let mut config = config();
        config.env = vec![("CLAUDE_CONFIG_DIR".into(), String::new())];
        let args = args(Isolation::Container, config);
        assert!(!forwarded(&args).contains(&"CLAUDE_CONFIG_DIR"));
    }

    #[test]
    fn the_git_identity_and_the_port_cross_by_name() {
        let args = args(Isolation::Container, config().with_port(Some(50123)));
        let names = forwarded(&args);
        for name in [
            "GIT_AUTHOR_NAME",
            "GIT_AUTHOR_EMAIL",
            "GIT_COMMITTER_NAME",
            "GIT_COMMITTER_EMAIL",
            "PORT",
            "TERVIN_PORT",
        ] {
            assert_eq!(names.iter().filter(|n| **n == name).count(), 1, "{name}");
        }
        assert!(!args.iter().any(|a| a.contains("50123")));
    }

    #[test]
    fn every_hardening_flag_is_present_and_none_is_optional() {
        for tier in [Isolation::Container, Isolation::Gvisor] {
            let args = args(tier, config());
            for (flag, value) in [
                ("--cap-drop", "ALL"),
                ("--security-opt", "no-new-privileges"),
                ("--user", "501:20"),
                ("--pids-limit", "1024"),
                ("--pull", "never"),
                ("--network", "bridge"),
            ] {
                assert!(
                    has_pair(&args, flag, value),
                    "{flag} {value} under {tier:?}"
                );
            }
            assert!(args.iter().any(|a| a == "--read-only"));
            assert!(args.iter().any(|a| a == "--rm"));
            assert!(!args.iter().any(|a| a == "--privileged"));
        }
    }

    #[test]
    fn the_worktree_is_mounted_at_its_own_path_and_is_the_working_directory() {
        let args = args(Isolation::Container, config());
        assert!(has_pair(
            &args,
            "--mount",
            "type=bind,source=/w/thread,target=/w/thread"
        ));
        assert!(has_pair(&args, "-w", "/w/thread"));
    }

    #[test]
    fn the_working_directory_is_the_plans_and_never_the_configs() {
        let mut plan = plan(Isolation::Container);
        plan.workdir = "/w/thread/project".into();
        let args = wrap(LaunchConfig::new(ThreadId::new(), "/elsewhere"), &plan).extra_args;
        assert!(has_pair(&args, "-w", "/w/thread/project"), "{args:?}");
        assert!(!args.iter().any(|a| a == "/elsewhere"), "{args:?}");
    }

    #[test]
    fn a_mount_is_passed_with_mount_and_never_with_v() {
        let mut plan = plan(Isolation::Container);
        plan.mounts.push(Mount::same_path("/w/a:b", Mode::Ro));
        let args = wrap(config(), &plan).extra_args;
        assert!(has_pair(
            &args,
            "--mount",
            "type=bind,source=/w/a:b,target=/w/a:b,readonly"
        ));
        assert!(
            !args.iter().any(|a| a == "-v" || a == "--volume"),
            "{args:?}"
        );
    }

    #[test]
    fn a_mount_path_docker_cannot_be_given_exactly_is_refused_before_anything_runs() {
        let dir = tempfile::tempdir().unwrap();
        for bad in ["a,b", "a\"b", "a\nb", "a\u{7}b"] {
            let path = dir.path().join(bad);
            assert!(unpassable(&path).is_some(), "{bad:?}");
            std::fs::create_dir(&path).unwrap();
            let refused = Plan::for_worktree(
                Isolation::Container,
                pinned(),
                present().unwrap(),
                "claude",
                &path,
            );
            assert!(refused.is_err(), "{bad:?}");
            let mut plan = plan(Isolation::Container);
            let guest = Mount {
                host: dir.path().to_path_buf(),
                guest: path.clone(),
                mode: Mode::Ro,
            };
            assert!(
                plan.add_mount(guest).is_err(),
                "a guest path holding {bad:?}"
            );
        }
        assert_eq!(unpassable(Path::new("/w/a:b")), None);
    }

    #[test]
    fn a_mount_that_widens_reach_is_named() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("s.sock");
        let _listener = std::os::unix::net::UnixListener::bind(&socket).unwrap();
        let home = dirs::home_dir().unwrap();
        for host in [socket, home.join(".ssh"), home.join(".ssh/keys")] {
            let mount = Mount::same_path(&host, Mode::Ro);
            assert!(widens_reach(&mount).is_some(), "{}", host.display());
        }
        assert_eq!(widens_reach(&Mount::same_path(dir.path(), Mode::Rw)), None);
        assert_eq!(
            widens_reach(&Mount::same_path(home.join(".sshx"), Mode::Rw)),
            None
        );
    }

    #[test]
    fn a_mount_that_reaches_a_config_location_is_refused_by_either_spelling() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        for made in [".claude/sub", ".claude-other", "projects"] {
            std::fs::create_dir_all(home.join(made)).unwrap();
        }
        std::os::unix::fs::symlink(home.join(".claude"), home.join("link")).unwrap();
        // `.claude.json` does not exist: it is still where it would be.
        let locations = [home.join(".claude"), home.join(".claude.json")];
        for source in [
            home.join(".claude"),
            home.join(".claude/sub"),
            home.join(".claude.json"),
            home.clone(),
            PathBuf::from("/"),
            home.join("link"),
            home.join("link/sub"),
        ] {
            let mount = Mount::same_path(&source, Mode::Rw);
            assert!(
                reaches_a_config_location(&mount, &locations).is_some(),
                "{}",
                source.display()
            );
        }
        for source in [home.join(".claude-other"), home.join("projects")] {
            let mount = Mount::same_path(&source, Mode::Rw);
            assert_eq!(
                reaches_a_config_location(&mount, &locations),
                None,
                "{}",
                source.display()
            );
        }
    }

    #[test]
    fn stdin_is_kept_open_and_no_terminal_is_asked_for() {
        let args = args(Isolation::Container, config());
        assert!(args.iter().any(|a| a == "-i"));
        assert!(!args.iter().any(|a| a == "-t" || a == "-it" || a == "--tty"));
    }

    #[test]
    fn gvisor_adds_the_runsc_runtime_and_container_does_not() {
        let runsc = |tier| args(tier, config()).iter().any(|a| a == "--runtime=runsc");
        assert!(runsc(Isolation::Gvisor));
        assert!(!runsc(Isolation::Container));
    }

    #[test]
    fn nothing_is_mounted_that_the_plan_did_not_list() {
        let mut plan = plan(Isolation::Container);
        plan.mounts.push(Mount::same_path("/cfg", Mode::Ro));
        let args = wrap(config(), &plan).extra_args;
        let mounted: Vec<_> = args
            .windows(2)
            .filter(|w| ["-v", "--volume", "--mount"].contains(&w[0].as_str()))
            .map(|w| w[1].as_str())
            .collect();
        assert_eq!(
            mounted,
            [
                "type=bind,source=/w/thread,target=/w/thread",
                "type=bind,source=/cfg,target=/cfg,readonly"
            ]
        );
        assert!(!args.iter().any(|a| a.starts_with("--volumes-from")));
    }

    const TAG: &str = "tervin/demo";

    fn found() -> Located {
        Located::OnPath("/usr/local/bin/docker".into())
    }

    fn answering() -> Option<Daemon> {
        Some(Daemon {
            server_version: "29.8.2".into(),
            id: "daemon-a".into(),
        })
    }

    fn present() -> Option<Image> {
        Some(Image {
            tag: TAG.into(),
            digest: "sha256:abc".into(),
        })
    }

    /// A probe where docker answered with `runtimes` and the image is present.
    fn ready(runtimes: &[&str]) -> Probe {
        Probe::from_parts(
            found(),
            answering(),
            runtimes.iter().map(|r| r.to_string()).collect(),
            Some(TAG.into()),
            present(),
            None,
        )
    }

    fn bare(docker: Located) -> Probe {
        Probe::from_parts(docker, None, Vec::new(), Some(TAG.into()), None, None)
    }

    const TIERS: [Isolation; 2] = [Isolation::Container, Isolation::Gvisor];

    #[test]
    fn a_docker_that_could_not_be_checked_is_never_reported_as_not_installed() {
        let probe = bare(Located::Unproven {
            reason: "the login shell did not answer".into(),
        });
        let said = format!("{COULD_NOT_CHECK}: the login shell did not answer");
        for tier in TIERS {
            assert_eq!(unmet(&probe, tier), Some(said.clone()));
        }
        for level in [&probe.container, &probe.gvisor] {
            assert_eq!(level, &CapabilityLevel::partial(&said));
            assert!(!level.note().unwrap().contains("not installed"));
        }
    }

    #[test]
    fn a_docker_that_is_absent_says_what_to_install() {
        let probe = bare(Located::NotInstalled);
        for tier in TIERS {
            let sentence = unmet(&probe, tier).unwrap();
            assert!(
                sentence.contains("install Docker Desktop or OrbStack"),
                "{sentence}"
            );
        }
        assert_eq!(probe.container, CapabilityLevel::unsupported(NOT_INSTALLED));
    }

    #[test]
    fn a_found_docker_whose_daemon_does_not_answer_says_to_start_it() {
        let probe = bare(found());
        for tier in TIERS {
            assert_eq!(
                unmet(&probe, tier).as_deref(),
                Some("docker found, daemon not answering: start Docker Desktop")
            );
        }
    }

    #[test]
    fn no_image_set_is_said_in_those_words() {
        let probe = Probe::from_parts(found(), answering(), vec!["runc".into()], None, None, None);
        assert_eq!(
            unmet(&probe, Isolation::Container).as_deref(),
            Some("No image set in Settings")
        );
    }

    #[test]
    fn an_image_absent_locally_names_the_build_line_and_never_pulls() {
        let probe = Probe::from_parts(
            found(),
            answering(),
            vec!["runc".into()],
            Some(TAG.into()),
            None,
            None,
        );
        let sentence = unmet(&probe, Isolation::Container).unwrap();
        assert!(
            sentence.contains("docker build -t tervin/demo .tervin"),
            "{sentence}"
        );
        // Every `docker run` this module composes refuses to reach a registry.
        let (_, read) = version_run(&plan(Isolation::Container));
        assert!(has_pair(&read.extra_args, "--pull", "never"));
        assert!(has_pair(
            &args(Isolation::Container, config()),
            "--pull",
            "never"
        ));
    }

    #[test]
    fn gvisor_is_unmet_until_docker_lists_runsc() {
        // Captured on 2026-11-15 from `docker info --format json`, docker 29.8.2 under
        // OrbStack on macOS: re-indented, the daemon's ID replaced and two paths under
        // the home directory rewritten, nothing else changed. It lists no runsc. No
        // machine that registered one has produced a reply, so no second fixture exists
        // and the listed case below is a probe value, not a docker reply.
        let reply = include_bytes!("../tests/fixtures/docker_info.json");
        let (daemon, runtimes) = parse_info(reply).expect("a captured reply parses");
        assert_eq!(daemon.server_version, "29.8.2");
        assert_eq!(runtimes, ["io.containerd.runc.v2", "runc"]);
        let captured = Probe::from_parts(
            found(),
            Some(daemon),
            runtimes,
            Some(TAG.into()),
            present(),
            None,
        );
        assert_eq!(
            unmet(&captured, Isolation::Gvisor).as_deref(),
            Some("runsc runtime not reported by docker")
        );
        assert_eq!(unmet(&captured, Isolation::Container), None);
        assert_eq!(
            captured.gvisor,
            CapabilityLevel::unsupported(RUNSC_NOT_REPORTED)
        );

        assert_eq!(unmet(&ready(&["runc", "runsc"]), Isolation::Gvisor), None);
    }

    #[test]
    fn a_reply_that_names_no_server_is_not_an_answering_daemon() {
        assert_eq!(
            parse_info(b"{\"ServerVersion\":\"\",\"Runtimes\":null}"),
            None
        );
        assert_eq!(parse_info(b"Cannot connect to the Docker daemon"), None);
    }

    #[test]
    fn a_tier_is_partial_with_the_probes_note_until_a_container_was_observed() {
        let probe = ready(&["runc", "runsc"]);
        for level in [&probe.container, &probe.gvisor] {
            let CapabilityLevel::Partial { note } = level else {
                panic!("a probe alone never reports more than partial: {level:?}");
            };
            assert!(note.contains("no container has been observed"), "{note}");
        }
    }

    #[test]
    fn a_tier_that_is_not_supported_says_why() {
        let probes = [
            bare(Located::Unproven { reason: "r".into() }),
            bare(Located::NotInstalled),
            bare(found()),
            Probe::from_parts(found(), answering(), Vec::new(), None, None, None),
            ready(&["runc"]),
            ready(&["runc", "runsc"]),
        ];
        for probe in &probes {
            for level in [&probe.container, &probe.gvisor] {
                assert_ne!(level, &CapabilityLevel::Supported);
                assert!(
                    level.note().is_some_and(|said| !said.trim().is_empty()),
                    "{level:?} says nothing"
                );
            }
        }
    }

    // ------------------------------------------------ one deadline, one destination

    /// A stand-in `docker` that appends each call's arguments to `calls.log` beside it and
    /// answers as docker whose default endpoint is `endpoint`. `first` runs before that.
    fn stand_in(dir: &Path, endpoint: &str, first: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join("docker");
        let log = dir.join("calls.log");
        std::fs::write(
            &path,
            format!(
                "#!/bin/sh\necho \"$*\" >> '{log}'\n{first}\ncase \"$*\" in\n\
                 *'context inspect'*) echo '{endpoint}' ;;\n\
                 *'info --format json'*) echo '{{\"ServerVersion\":\"29.8.2\",\"ID\":\"daemon-a\",\"Runtimes\":{{\"runc\":{{}}}}}}' ;;\n\
                 *'image inspect'*) echo 'sha256:abc' ;;\n\
                 *' run '*) echo 'agent 1.0' ;;\n\
                 esac\n",
                log = log.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    fn calls(dir: &Path) -> Vec<String> {
        std::fs::read_to_string(dir.join("calls.log"))
            .unwrap_or_default()
            .lines()
            .map(String::from)
            .collect()
    }

    fn unset(_: &str) -> Option<OsString> {
        None
    }

    /// A real Unix socket in `dir`, which the endpoint check requires to exist.
    fn socket_in(dir: &Path) -> (std::os::unix::net::UnixListener, String) {
        let path = dir.join("d.sock");
        let listener = std::os::unix::net::UnixListener::bind(&path).unwrap();
        (listener, format!("unix://{}", path.display()))
    }

    /// Long enough that a short container's run is not starved by the removal's
    /// reserve; the stand-in answers at once, so nothing waits for it.
    fn soon() -> Instant {
        Instant::now() + REMOVE_LIMIT + Duration::from_secs(20)
    }

    #[test]
    fn a_probe_call_returns_inside_its_deadline_whatever_docker_does() {
        let dir = tempfile::tempdir().unwrap();
        let (_listener, endpoint) = socket_in(dir.path());
        for first in [
            "exec sleep 30",
            "exec yes",
            "case \"$*\" in *info*) exec sleep 30 ;; esac",
            "case \"$*\" in *'image inspect'*) exec yes ;; esac",
        ] {
            let docker = stand_in(dir.path(), &endpoint, first);
            let started = Instant::now();
            let probe = probe_with(
                Located::OnPath(docker),
                &unset,
                Some(TAG),
                Some("claude"),
                started + Duration::from_secs(2),
            );
            assert!(
                started.elapsed() < Duration::from_millis(2600),
                "{first}: {:?}",
                started.elapsed()
            );
            assert!(unmet(&probe, Isolation::Container).is_some(), "{first}");
        }
    }

    #[test]
    fn an_unread_login_path_is_could_not_check_and_starts_no_shell() {
        // `probe` looks docker up with `locate_cached`, which starts no shell and answers
        // `None` until a login-shell answer is cached; that `None` is this.
        let probe = probe_with(docker_lookup(None), &unset, Some(TAG), None, soon());
        for tier in TIERS {
            let said = unmet(&probe, tier).unwrap();
            assert!(said.starts_with(COULD_NOT_CHECK), "{said}");
            assert!(!said.contains("not installed"), "{said}");
        }
    }

    #[test]
    fn a_docker_lookup_that_cannot_answer_in_time_is_could_not_check_for_both_tiers() {
        let late = Located::Unproven {
            reason: binaries::COULD_NOT_CHECK_IN_TIME.into(),
        };
        let probe = probe_with(late, &unset, Some(TAG), None, soon());
        for tier in TIERS {
            assert_eq!(
                unmet(&probe, tier).as_deref(),
                Some("could not check whether docker is installed: could not check in time")
            );
        }
    }

    #[test]
    fn the_default_endpoint_is_the_one_docker_reports_and_only_a_unix_socket_is_accepted() {
        let dir = tempfile::tempdir().unwrap();
        let (_listener, endpoint) = socket_in(dir.path());
        let probe_of = |endpoint: &str, first: &str| {
            let docker = stand_in(dir.path(), endpoint, first);
            probe_with(Located::OnPath(docker), &unset, Some(TAG), None, soon())
        };
        let accepted = probe_of(&endpoint, "");
        assert_eq!(accepted.socket.as_deref(), Some(endpoint.as_str()));
        assert_eq!(unmet(&accepted, Isolation::Container), None);
        assert_eq!(
            accepted.destination(),
            Some(Destination {
                socket: endpoint.clone(),
                daemon_id: "daemon-a".into()
            })
        );
        for (refused, scheme) in [("tcp://10.0.0.1:2375", "tcp"), ("ssh://me@host", "ssh")] {
            let said = unmet(&probe_of(refused, ""), Isolation::Container).unwrap();
            assert!(
                said.contains("not a local socket") && said.contains(scheme),
                "{said}"
            );
        }
        let absent = format!("unix://{}", dir.path().join("gone.sock").display());
        let said = unmet(&probe_of(&absent, ""), Isolation::Container).unwrap();
        assert!(said.contains("is not present: start docker"), "{said}");
        let failed = probe_of(
            &endpoint,
            "case \"$*\" in *'context inspect'*) exit 1 ;; esac",
        );
        let said = unmet(&failed, Isolation::Gvisor).unwrap();
        assert!(said.starts_with(DESTINATION_UNCHECKED), "{said}");
    }

    #[test]
    fn both_docker_selectors_set_is_refused_and_names_both() {
        let dir = tempfile::tempdir().unwrap();
        let docker = stand_in(dir.path(), "unix:///nowhere.sock", "");
        let both = |name: &str| Some(OsString::from(format!("{name}-value")));
        let probe = probe_with(Located::OnPath(docker), &both, Some(TAG), None, soon());
        for tier in TIERS {
            let said = unmet(&probe, tier).unwrap();
            assert!(
                said.contains("DOCKER_HOST") && said.contains("DOCKER_CONTEXT"),
                "{said}"
            );
        }
        assert_eq!(calls(dir.path()), Vec::<String>::new(), "docker was run");
    }

    #[test]
    fn a_create_the_daemon_finishes_after_the_confirmed_removal_is_removed_on_the_second_look() {
        let dir = tempfile::tempdir().unwrap();
        let (_listener, endpoint) = socket_in(dir.path());
        let made = dir.path().join("made");
        std::fs::write(&made, "").unwrap();
        // The daemon as #229 saw it: `rm -f` removes the container and the listing confirms
        // it gone, then a create the killed client had already asked for lands 20 ms later.
        let first = format!(
            "case \"$*\" in\n\
             *'rm -f'*) rm -f '{made}' ;;\n\
             *'container ls'*) if [ -e '{made}' ]; then echo tervin-launch-x; fi\n\
               if [ ! -e '{made}.late' ]; then touch '{made}.late'; (sleep 0.02; touch '{made}') & fi\n\
               exit 0 ;;\n\
             esac",
            made = made.display()
        );
        let docker = stand_in(dir.path(), &endpoint, &first);
        let probe = probe_with(Located::OnPath(docker), &unset, Some(TAG), None, soon());
        let pinned = probe.pinned().unwrap();

        let settle = Duration::from_millis(200);
        assert_eq!(
            remove_settled_after(&pinned, "tervin-launch-x", soon(), settle),
            Ok(())
        );
        std::thread::sleep(Duration::from_millis(100));
        assert!(!made.exists(), "the late create is still there");
        let removals = calls(dir.path())
            .iter()
            .filter(|c| c.contains("rm -f"))
            .count();
        assert_eq!(removals, 2);
    }

    #[test]
    fn every_docker_call_carries_the_pinned_host_and_none_of_the_client_variables() {
        let dir = tempfile::tempdir().unwrap();
        let (_listener, endpoint) = socket_in(dir.path());
        let docker = stand_in(dir.path(), &endpoint, "");
        let probe = probe_with(
            Located::OnPath(docker),
            &unset,
            Some(TAG),
            Some("claude"),
            soon(),
        );
        assert_eq!(probe.agent_in_image.as_deref(), Some("agent 1.0"));
        let pinned = probe.pinned().unwrap();
        let mut plan = plan(Isolation::Container);
        plan.docker = pinned.clone();
        let _ = observe(&plan, dir.path(), soon());
        let _ = remove(&pinned, "tervin-launch-x", soon());
        let made = calls(dir.path());
        let (resolution, pinned_calls): (Vec<_>, Vec<_>) =
            made.iter().partition(|c| c.starts_with("context inspect"));
        assert_eq!(resolution.len(), 1, "{made:#?}");
        for kind in ["info", "image inspect", "run", "rm -f", "container ls"] {
            assert!(
                pinned_calls.iter().any(|c| c.contains(kind)),
                "no {kind} call: {made:#?}"
            );
        }
        let host = format!("--host {endpoint} ");
        for call in &pinned_calls {
            assert!(call.starts_with(&host), "{call}");
        }

        let removed: Vec<_> = pinned
            .command()
            .get_envs()
            .filter(|(_, value)| value.is_none())
            .map(|(name, _)| name.to_string_lossy().into_owned())
            .collect();
        for name in CLIENT_VARIABLES {
            assert!(removed.iter().any(|r| r == name), "{name} kept");
        }
        let mut config = config();
        config.env = vec![("DOCKER_HOST".into(), "tcp://elsewhere:2375".into())];
        let wrapped = wrap(config, &plan);
        assert!(!forwarded(&wrapped.extra_args)
            .iter()
            .any(|name| name.starts_with("DOCKER_")));
        for name in CLIENT_VARIABLES {
            assert!(
                wrapped.env.contains(&(name.to_string(), String::new())),
                "{name} not removed from the client"
            );
        }
        assert!(!wrapped.env.iter().any(|(_, v)| v.contains("elsewhere")));
    }

    #[test]
    fn the_startup_sweep_lists_and_removes_through_the_pinned_host() {
        let dir = tempfile::tempdir().unwrap();
        let (_listener, endpoint) = socket_in(dir.path());
        let docker = stand_in(
            dir.path(),
            &endpoint,
            // One labelled container whose Tervin process is gone, created in 2020.
            "case \"$*\" in *'container ls -a --filter label='*) \
             printf 'tervin-launch-x\\t999999\\t2020-01-01 00:00:00 +0000 UTC\\n'; exit 0 ;; esac",
        );
        let pinned = Docker {
            path: docker,
            destination: Destination {
                socket: endpoint.clone(),
                daemon_id: "daemon-a".into(),
            },
        };
        let said = sweep(&pinned, soon());
        assert!(said.is_empty(), "{said:?}");
        let made = calls(dir.path());
        assert!(
            made.iter().any(|c| c.contains("rm -f tervin-launch-x")),
            "{made:#?}"
        );
        for call in &made {
            assert!(call.starts_with(&format!("--host {endpoint} ")), "{call}");
        }
    }

    #[test]
    fn no_destination_sentence_says_this_machine() {
        let destination = pinned().destination;
        for said in [
            destination.sentence(),
            LOCAL_SOCKET.to_string(),
            BOTH_SELECTORS.to_string(),
        ] {
            for claim in [
                "this machine",
                "this Mac",
                "on this computer",
                "local daemon",
            ] {
                assert!(!said.contains(claim), "{said}");
            }
        }
        assert!(destination
            .sentence()
            .contains("local socket; where its daemon runs is not checked"));
    }

    // ---------------------------------------------- a launch's container, recorded

    fn identity(record: PathBuf) -> ContainerIdentity {
        ContainerIdentity {
            name: "tervin-launch-thr_1".into(),
            thread: ThreadId::from_external("thr_1"),
            docker: pinned(),
            record,
        }
    }

    fn record_for(task: &str) -> ContainerRecord {
        ContainerRecord {
            container: "tervin-launch-thr_1".into(),
            docker: "/usr/local/bin/docker".into(),
            socket: SOCKET.into(),
            daemon_id: "daemon-a".into(),
            task: task.into(),
            thread: "thr_1".into(),
            worktree: "/w/thread".into(),
            branch: "task/t-1".into(),
            port: Some(50123),
            owner_pid: std::process::id(),
            written_at: tervin_core::now(),
            outcome: None,
            error_code: None,
            cleaned_at: None,
            client: None,
            handed_from: None,
        }
    }

    #[test]
    fn container_unconfirmed_carries_the_identity_cleanup_needs() {
        let error = crate::runtime::RuntimeError::ContainerUnconfirmed {
            container: Box::new(identity("/r/task_1.thr_1.toml".into())),
            cause: "initialize timed out".into(),
            removal: "no answer within 10s".into(),
        };
        let said = error.to_string();
        for part in [
            "initialize timed out",
            "tervin-launch-thr_1",
            "no answer within 10s",
        ] {
            assert!(said.contains(part), "{said}");
        }
        let crate::runtime::RuntimeError::ContainerUnconfirmed { container, .. } = error else {
            unreachable!()
        };
        assert_eq!(container.thread.as_str(), "thr_1");
        assert_eq!(container.docker.destination.socket, SOCKET);
        assert_eq!(container.docker.destination.daemon_id, "daemon-a");
        assert_eq!(container.record, PathBuf::from("/r/task_1.thr_1.toml"));
    }

    #[test]
    fn a_client_is_gone_signalled_or_ambiguous_by_its_pid_start_time_and_path() {
        let recorded = ClientIdentity {
            pid: 8123,
            start_sec: 1_763_300_000,
            start_usec: 250,
            path: "/usr/local/bin/docker".into(),
        };
        let later = ClientIdentity {
            start_usec: 251,
            ..recorded.clone()
        };
        let python = ClientIdentity {
            path: "/usr/bin/python3".into(),
            ..recorded.clone()
        };
        let r = Some(&recorded);
        assert_eq!(classify(r, &KernelRead::NoSuchProcess), ClientState::Gone);
        assert_eq!(classify(r, &KernelRead::Running(later)), ClientState::Gone);
        assert_eq!(classify(r, &KernelRead::Zombie), ClientState::Gone);
        assert_eq!(
            classify(r, &KernelRead::Running(recorded.clone())),
            ClientState::Recorded
        );
        assert!(matches!(
            classify(r, &KernelRead::Running(python)),
            ClientState::Ambiguous(_)
        ));
        assert!(matches!(
            classify(r, &KernelRead::Refused("EPERM".into())),
            ClientState::Ambiguous(_)
        ));
        assert!(matches!(
            classify(None, &KernelRead::Running(recorded)),
            ClientState::Ambiguous(_)
        ));

        // And the kernel's own answer for a process that is running: this one.
        let KernelRead::Running(me) = read_process(std::process::id()) else {
            panic!("this process could not be read");
        };
        assert_eq!(me.path, std::env::current_exe().unwrap().to_string_lossy());
        assert_eq!(
            classify(Some(&me), &read_process(me.pid)),
            ClientState::Recorded
        );
    }

    #[test]
    fn a_temporary_record_file_is_not_a_record() {
        let dir = tempfile::tempdir().unwrap();
        let path = record_path(dir.path(), "task_1", "thr_1");
        write_record(&path, &record_for("task_1")).unwrap();
        std::fs::write(dir.path().join("task_2.thr_2.toml.tmp-4242"), "half").unwrap();
        let read = read_records(dir.path()).unwrap();
        assert_eq!(read.len(), 1, "{read:?}");
        let RecordEntry::Record { record, .. } = &read[0] else {
            panic!("{read:?}");
        };
        assert_eq!(
            **record,
            record_for("task_1").clone_with_time(record.written_at)
        );
    }

    impl ContainerRecord {
        fn clone_with_time(mut self, at: Timestamp) -> Self {
            self.written_at = at;
            self
        }
    }

    #[test]
    fn the_records_directory_reads_each_file_as_a_record_an_unreadable_one_or_a_stray() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let at = |task: &str| record_path(dir.path(), task, "thr_1");
        write_record(&at("task_ok"), &record_for("task_ok")).unwrap();
        std::fs::write(at("task_malformed"), "container = ").unwrap();
        std::fs::write(
            at("task_closed"),
            toml::to_string(&record_for("task_closed")).unwrap(),
        )
        .unwrap();
        std::fs::set_permissions(at("task_closed"), std::fs::Permissions::from_mode(0o0)).unwrap();
        let mut large = toml::to_string(&record_for("task_large")).unwrap();
        large.push_str(&format!("# {}\n", "x".repeat(9 * 1024)));
        std::fs::write(at("task_large"), large).unwrap();
        std::fs::write(
            at("task_other"),
            toml::to_string(&record_for("task_else")).unwrap(),
        )
        .unwrap();
        let mut odd = toml::to_string(&record_for("task_word")).unwrap();
        odd = format!("outcome = \"maybe\"\n{odd}");
        std::fs::write(at("task_word"), odd).unwrap();
        std::fs::write(dir.path().join("notes.txt"), "mine").unwrap();

        let read = read_records(dir.path()).unwrap();
        let unreadable: std::collections::BTreeSet<_> = read
            .iter()
            .filter_map(|entry| match entry {
                RecordEntry::Unreadable { task, .. } => Some(task.as_str()),
                _ => None,
            })
            .collect();
        assert_eq!(
            unreadable,
            [
                "task_closed",
                "task_large",
                "task_malformed",
                "task_other",
                "task_word"
            ]
            .into()
        );
        assert!(read
            .iter()
            .any(|e| matches!(e, RecordEntry::Record { record, .. } if record.task == "task_ok")));
        assert!(read
            .iter()
            .any(|e| matches!(e, RecordEntry::Stray { path } if path.ends_with("notes.txt"))));
        std::fs::set_permissions(at("task_closed"), std::fs::Permissions::from_mode(0o600))
            .unwrap();
    }

    #[test]
    fn a_record_is_neither_written_nor_read_through_a_link() {
        // Wave 1 code review, round 1, finding 3, for the records: `config` stands for
        // `config_dir()`, and `owner` for a directory of someone's own outside it.
        let dir = tempfile::tempdir().unwrap();
        let (config, owner) = (dir.path().join("config"), dir.path().join("owner"));
        std::fs::create_dir_all(&config).unwrap();
        std::fs::create_dir_all(&owner).unwrap();
        let theirs = toml::to_string(&record_for("task_1")).unwrap();
        std::fs::write(owner.join("kept.toml"), &theirs).unwrap();

        // The records directory is a link, to a directory holding a valid record by the name
        // a launch would use (round 2, N2).
        let linked = config.join("containers");
        std::os::unix::fs::symlink(&owner, &linked).unwrap();
        std::fs::write(owner.join("task_1.thr_1.toml"), &theirs).unwrap();
        let at = record_path(&linked, "task_1", "thr_1");
        let refused = write_record(&at, &record_for("task_1"))
            .expect_err("a record was written through a linked directory");
        assert!(refused.contains("symbolic link"), "{refused}");
        let refused = read_records(&linked).expect_err("a linked directory was listed");
        assert!(refused.contains("symbolic link"), "{refused}");
        let refused = read_record(&at).expect_err("a record was read through a linked directory");
        assert!(refused.contains("symbolic link"), "{refused}");
        let refused =
            remove_record(&at).expect_err("a record was removed through a linked directory");
        assert!(refused.contains("symbolic link"), "{refused}");
        assert_eq!(
            std::fs::read_to_string(owner.join("task_1.thr_1.toml")).unwrap(),
            theirs
        );
        std::fs::remove_file(owner.join("task_1.thr_1.toml")).unwrap();
        std::fs::remove_file(&linked).unwrap();

        // A record's own name is a link to a valid record elsewhere.
        let records = config.join("containers");
        std::fs::create_dir(&records).unwrap();
        let at = record_path(&records, "task_1", "thr_1");
        std::os::unix::fs::symlink(owner.join("kept.toml"), &at).unwrap();
        let refused = write_record(&at, &record_for("task_1"))
            .expect_err("a record was written through a link");
        assert!(refused.contains("symbolic link"), "{refused}");
        assert!(
            read_record(&at).is_err(),
            "the link's target was read as a record"
        );
        assert!(matches!(
            read_records(&records).unwrap().as_slice(),
            [RecordEntry::Unreadable { task, .. }] if task == "task_1"
        ));

        assert_eq!(
            std::fs::read_to_string(owner.join("kept.toml")).unwrap(),
            theirs
        );
        assert_eq!(std::fs::read_dir(&owner).unwrap().count(), 1);
    }

    #[tokio::test]
    async fn a_failed_launch_whose_process_was_not_seen_to_end_says_so() {
        use crate::runtime::RuntimeError;
        let failed = |published: Option<std::result::Result<(), String>>| async {
            let (stop, _stopped) = tokio::sync::oneshot::channel();
            let (reaped_tx, reaped) = tokio::sync::watch::channel(None);
            if let Some(published) = published {
                reaped_tx.send(Some(published)).unwrap();
            }
            drop(reaped_tx);
            let armed = Armed::new(None, Some(1), stop, reaped).await.unwrap();
            armed.fail(RuntimeError::Protocol("no".into())).await
        };
        assert!(matches!(
            failed(Some(Ok(()))).await,
            RuntimeError::Protocol(_)
        ));
        // Nor is one waited for without end that nothing can kill.
        let still_there = std::future::pending();
        let waited = crate::runtime::ended_within(Duration::from_millis(20), still_there).await;
        assert!(waited.is_err());
        // Its status could not be read, and the task that would have read it is gone.
        for unseen in [Some(Err("wait failed".to_string())), None] {
            let error = failed(unseen).await;
            assert!(
                matches!(&error, RuntimeError::ProcessUnconfirmed { cause, .. } if cause.contains("no")),
                "{error}"
            );
        }
    }

    #[tokio::test]
    async fn an_abandoned_guard_hands_its_client_and_container_to_the_list_the_reaper_drains() {
        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        let (reaped_tx, reaped) = tokio::sync::watch::channel(None);
        // Stands in for an adapter's reaper task: it publishes only once told to stop.
        tokio::spawn(async move {
            let _ = stopped.await;
            let _ = reaped_tx.send(Some(Ok(())));
        });
        let guard = LaunchGuard {
            container: identity("/r/task_9.thr_9.toml".into()),
            stop: Some(stop),
            reaped: reaped.clone(),
        };
        drop(guard);
        let mut taken = take_abandoned();
        assert_eq!(taken.len(), 1);
        let abandoned = taken.pop().unwrap();
        assert_eq!(abandoned.container.name, "tervin-launch-thr_1");
        assert!(
            reaped.borrow().is_none(),
            "nothing stopped the client before the reaper took it"
        );
        assert_eq!(abandoned.finish().await, Ok(()));
        assert!(take_abandoned().is_empty());
    }

    #[test]
    fn a_claude_profile_is_held_back_from_containers_by_runtime_or_binary() {
        for (runtime, binary) in [
            ("claude-code", "/opt/agents/claude-work"),
            ("claude-code", "claude"),
            ("claude-code-acp", "/usr/local/bin/claude-agent-acp"),
            ("custom-acp", "/usr/local/bin/claude"),
            ("custom-acp", "/opt/bin/claude-code-acp"),
        ] {
            assert_eq!(
                container_hold(runtime, binary),
                Some(CLAUDE_HELD_BACK),
                "{runtime} {binary}"
            );
        }
        for (runtime, binary) in [
            ("codex", "/usr/local/bin/codex"),
            ("custom-acp", "/opt/bin/claude-other"),
            ("gemini-acp", "gemini"),
        ] {
            assert_eq!(container_hold(runtime, binary), None, "{runtime} {binary}");
        }
    }

    #[test]
    fn a_muse_profile_is_held_back_from_containers_whatever_its_binary() {
        for binary in ["muse", "/opt/agents/muse-work"] {
            assert_eq!(container_hold("muse", binary), Some(MUSE_HELD_BACK));
        }
        assert_eq!(
            container_hold("codex", "/opt/bin/muse"),
            Some(MUSE_HELD_BACK)
        );
    }
}
