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

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tervin_core::binaries::{self, Located};
use tervin_core::{CapabilityLevel, Isolation, ThreadId};

use crate::runtime::LaunchConfig;

pub const COULD_NOT_CHECK: &str = "could not check whether docker is installed";
pub const NOT_INSTALLED: &str = "docker is not installed: install Docker Desktop or OrbStack";
pub const DAEMON_NOT_ANSWERING: &str = "docker found, daemon not answering: start Docker Desktop";
pub const NO_IMAGE: &str = "No image set in Settings";
pub const RUNSC_NOT_REPORTED: &str = "runsc runtime not reported by docker";

/// The labels every container Tervin names carries: what it is for, the Thread or the
/// fresh id it was started for, and the Tervin process that started it.
pub const PURPOSE_LABEL: &str = "org.tervin.purpose";
pub const THREAD_LABEL: &str = "org.tervin.thread";
pub const PID_LABEL: &str = "org.tervin.pid";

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
fn canonical_through_ancestor(path: &Path) -> PathBuf {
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
    let sources = [mount.host.clone(), canonical_through_ancestor(&mount.host)];
    locations.iter().find_map(|location| {
        let spellings = [location.clone(), canonical_through_ancestor(location)];
        let reaches = sources.iter().any(|source| {
            spellings
                .iter()
                .any(|loc| source.starts_with(loc) || loc.starts_with(source))
        });
        reaches.then(|| {
            format!(
                "the mount {} reaches {}, a Claude configuration location, which Tervin \
                 never mounts",
                mount.host.display(),
                location.display()
            )
        })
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
}

/// Everything one `docker run` is composed from. The preview and the argv read the
/// same value, so neither can list a mount the other does not.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Plan {
    pub tier: Isolation,
    pub docker: PathBuf,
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
}

impl Plan {
    /// A plan for a short container of the probe's: no mount, run as this process.
    pub fn for_probe(docker: impl Into<PathBuf>, image: Image, agent: impl Into<String>) -> Self {
        Self {
            tier: Isolation::Container,
            docker: docker.into(),
            image,
            mounts: Vec::new(),
            network: Network::Bridge,
            agent: agent.into(),
            // SAFETY: neither call can fail or touches memory.
            uid: unsafe { libc::getuid() },
            gid: unsafe { libc::getgid() },
            name: None,
            labels: Vec::new(),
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
        docker: impl Into<PathBuf>,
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
            docker: docker.into(),
            image,
            mounts: vec![Mount::same_path(worktree, Mode::Rw)],
            network: Network::Bridge,
            agent: agent.into(),
            uid: owner.uid(),
            gid: owner.gid(),
            name: None,
            labels: Vec::new(),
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
    let mut args: Vec<String> = ["run", "--rm", "-i"].map(String::from).into();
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
        // and forwarding the name would hand the container nothing under it anyway.
        if !value.is_empty() && !names.contains(&name.as_str()) {
            names.push(name);
        }
    }
    for name in names {
        pair("-e", name.to_string());
    }
    pair("-w", config.cwd.clone());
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
    config.binary = Some(plan.docker.to_string_lossy().into_owned());
    config.isolation = plan.tier;
    config
}

/// What a probe read from docker, and what that entitles each tier to say.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Probe {
    pub docker: Located,
    /// `None` when `docker info` did not answer.
    pub daemon: Option<Daemon>,
    pub runtimes: Vec<String>,
    /// The image the caller asked about, whether or not it is present.
    pub requested_image: Option<String>,
    /// `None` when no image was asked about or it is not in the local store.
    pub image: Option<Image>,
    /// The first line `<agent> --version` printed inside the image.
    pub agent_in_image: Option<String>,
    /// Never `Supported`: a probe reads configuration. [`observe`] is what upgrades it.
    pub container: CapabilityLevel,
    pub gvisor: CapabilityLevel,
    pub checked_at: chrono::DateTime<chrono::Utc>,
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
            daemon,
            runtimes,
            requested_image,
            image,
            agent_in_image,
            container: CapabilityLevel::Unknown,
            gvisor: CapabilityLevel::Unknown,
            checked_at: chrono::Utc::now(),
        };
        probe.container = level(&probe, Isolation::Container);
        probe.gvisor = level(&probe, Isolation::Gvisor);
        probe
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
             has been observed holding its hardening on this machine since Tervin started",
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
        Located::Unproven { .. } => return Some(COULD_NOT_CHECK.into()),
        Located::NotInstalled => return Some(NOT_INSTALLED.into()),
        Located::OnPath(_) | Located::OnLoginPath(_) => {}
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
    let mut runtimes: Vec<String> = info
        .get("Runtimes")
        .and_then(|r| r.as_object())
        .map(|r| r.keys().cloned().collect())
        .unwrap_or_default();
    runtimes.sort();
    Some((Daemon { server_version }, runtimes))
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
    let ran = binaries::run_briefly_bounded(
        Command::new(&plan.docker)
            .args(&wrapped.extra_args)
            .stdin(Stdio::null()),
        run_by,
        SHORT_OUTPUT_LIMIT,
    );
    let name = plan.name.as_deref().unwrap_or_default();
    match (ran, remove(&plan.docker, name, deadline)) {
        (ran, Ok(())) => ran,
        (Ok(_), Err(why)) | (Err(why), Err(_)) => Err(format!(
            "container {name} could not be confirmed removed: {why}"
        )),
    }
}

/// Remove the container `name` and confirm it gone, by `deadline`: `docker rm -f`, then a
/// listing by exact name that answers and names nothing. `Err` says what was seen.
pub fn remove(docker: &Path, name: &str, deadline: Instant) -> Result<(), String> {
    // shortcut: sent under Tervin's own environment, so a `docker context use` between the
    // run and this call sends it to another daemon, where "no such container" reads as
    // removed. T051 pins the socket and checks the daemon's ID before it.
    let within = deadline.saturating_duration_since(Instant::now()).as_secs();
    let call = |args: &[&str]| {
        binaries::run_briefly_bounded(
            Command::new(docker).args(args).stdin(Stdio::null()),
            deadline,
            SHORT_OUTPUT_LIMIT,
        )
        .map_err(|why| match why.as_str() {
            binaries::COULD_NOT_CHECK_IN_TIME => format!("no answer within {within}s"),
            _ => why,
        })
    };
    let exited = |what: &str, status: std::process::ExitStatus| {
        format!(
            "`docker {what}` exited with {}",
            status
                .code()
                .map_or("no status".to_string(), |c| c.to_string())
        )
    };
    let (status, _) = call(&["rm", "-f", name])?;
    if !status.success() {
        return Err(exited("rm -f", status));
    }
    let filter = format!("name=^/{name}$");
    let (status, listed) = call(&[
        "container",
        "ls",
        "-a",
        "--filter",
        &filter,
        "--format",
        "{{.Names}}",
    ])?;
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

fn stdout_of(docker: &Path, args: &[String], limit: Duration) -> Option<Vec<u8>> {
    let (status, stdout) =
        binaries::run_briefly_for_status(Command::new(docker).args(args), limit)?;
    status.success().then_some(stdout)
}

/// The local image under `tag`, or `None` when the store has none. Never pulls:
/// `image inspect` reads the local store only.
pub fn inspect_image(docker: &Path, tag: &str) -> Option<Image> {
    let args = ["image", "inspect", "--format", "{{.Id}}", tag].map(String::from);
    let stdout = stdout_of(docker, &args, INSPECT_LIMIT)?;
    let digest = String::from_utf8(stdout).ok()?.trim().to_string();
    (!digest.is_empty()).then(|| Image {
        tag: tag.to_string(),
        digest,
    })
}

/// Ask docker what it has. Blocking, and bounded by the three limits above.
///
/// Runs at most one container, to read the agent's version inside the image, and
/// only when both were named and the image is present.
pub fn probe(image: Option<&str>, agent: Option<&str>) -> Probe {
    let docker = binaries::locate("docker");
    let requested = image.map(String::from);
    let Some(path) = docker.path().map(Path::to_path_buf) else {
        return Probe::from_parts(docker, None, Vec::new(), requested, None, None);
    };
    let info = ["info", "--format", "json"].map(String::from);
    let Some((daemon, runtimes)) =
        stdout_of(&path, &info, INFO_LIMIT).and_then(|reply| parse_info(&reply))
    else {
        return Probe::from_parts(docker, None, Vec::new(), requested, None, None);
    };
    let image = image.and_then(|tag| inspect_image(&path, tag));
    let agent_in_image = image.as_ref().zip(agent).and_then(|(image, agent)| {
        let plan = Plan::for_probe(&path, image.clone(), agent);
        read_version(&plan, Instant::now() + RUN_LIMIT + REMOVE_LIMIT)
    });
    Probe::from_parts(
        docker,
        Some(daemon),
        runtimes,
        requested,
        image,
        agent_in_image,
    )
}

/// The flags an observation ran under, for a note that has to name them.
const HARDENING: &str = "--user, --cap-drop ALL, --security-opt no-new-privileges, \
                         --read-only and --pids-limit";

/// Start one container with a launch's own flags and watch the hardening hold.
///
/// `Supported` only when all of it was seen: a write inside the mount reached the
/// host, a write outside was refused, the process held no capabilities, and the exit
/// status was the script's own. Anything else is `Partial` naming what did not hold.
/// No flag is dropped to make an image start: an image that cannot run under them
/// stays unobserved and the note says so.
///
/// `scratch` is mounted in place of the plan's own mounts. What is being observed is
/// the flags and the image, and the user's worktree is not a place to write a probe.
/// The network is not part of the claim: the posture is open egress and says so.
pub fn observe(plan: &Plan, scratch: &Path, deadline: Instant) -> CapabilityLevel {
    let tag = plan.image.tag.clone();
    let (plan, wrapped) = observe_run(plan, scratch);
    let ran = run_short(&plan, &wrapped, deadline);
    let written = scratch.join(INSIDE);
    let inside = written.exists();
    let _ = std::fs::remove_file(&written);
    match ran {
        Ok((status, stdout)) => judge(&tag, status, &stdout, inside),
        Err(why) => CapabilityLevel::partial(format!(
            "a container of {tag} did not start and finish under {HARDENING} by its \
             deadline, so nothing was observed: {why}"
        )),
    }
}

const INSIDE: &str = "tervin-observe-inside";

fn observe_run(plan: &Plan, scratch: &Path) -> (Plan, LaunchConfig) {
    let mut plan = plan
        .clone()
        .named("observe", &uuid::Uuid::new_v4().simple().to_string());
    plan.mounts = vec![Mount::same_path(scratch, Mode::Rw)];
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
    inside: bool,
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
    if !inside {
        failed.push("a write inside the mount did not reach the host".to_string());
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
        CapabilityLevel::Supported
    } else {
        CapabilityLevel::partial(format!("observed in {tag}: {}", failed.join("; ")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(tier: Isolation) -> Plan {
        Plan {
            tier,
            docker: "/usr/local/bin/docker".into(),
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
        assert_eq!(wrapped.extra_args.first().map(String::as_str), Some("run"));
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
        assert_eq!(
            wrapped.env,
            [("ANTHROPIC_API_KEY".to_string(), "sk-secret".to_string())],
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
                "/usr/local/bin/docker",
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
        for tier in TIERS {
            assert_eq!(unmet(&probe, tier).as_deref(), Some(COULD_NOT_CHECK));
        }
        for level in [&probe.container, &probe.gvisor] {
            assert_eq!(level, &CapabilityLevel::partial(COULD_NOT_CHECK));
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
}
