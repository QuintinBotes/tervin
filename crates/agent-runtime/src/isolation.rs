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
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tervin_core::binaries::{self, Located};
use tervin_core::{CapabilityLevel, Isolation, ThreadId};

use crate::runtime::LaunchConfig;

pub const COULD_NOT_CHECK: &str = "could not check whether docker is installed";
pub const NOT_INSTALLED: &str = "docker is not installed: install Docker Desktop or OrbStack";
pub const DAEMON_NOT_ANSWERING: &str = "docker found, daemon not answering: start Docker Desktop";
pub const NO_IMAGE: &str = "No image set in Settings";
pub const RUNSC_NOT_REPORTED: &str = "runsc runtime not reported by docker";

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

/// The network a container is given. One arm, so the host network cannot be asked
/// for: an agent on it reaches every listener on the machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Network {
    Bridge,
}

impl Network {
    fn flag(self) -> &'static str {
        match self {
            Self::Bridge => "bridge",
        }
    }

    /// What a preview and a Ledger row say. Egress is named open because nothing
    /// limits it and nothing observed a limit.
    pub fn sentence(self) -> &'static str {
        match self {
            Self::Bridge => "network: bridge, egress open",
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
}

impl Plan {
    /// A plan that mounts `worktree` read-write at its own path and nothing else, run
    /// as the directory's owner so what the agent writes is the user's on the host.
    pub fn for_worktree(
        tier: Isolation,
        docker: impl Into<PathBuf>,
        image: Image,
        agent: impl Into<String>,
        worktree: &Path,
    ) -> std::io::Result<Self> {
        use std::os::unix::fs::MetadataExt;
        let owner = std::fs::metadata(worktree)?;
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
        // shortcut: a path holding `:` would be read by docker as a separator. Tervin's
        // worktree paths never hold one; move to `--mount` before a user-named path
        // can reach here unchecked.
        let mode = match mount.mode {
            Mode::Rw => "",
            Mode::Ro => ":ro",
        };
        pair(
            "-v",
            format!("{}:{}{mode}", mount.host.display(), mount.guest.display()),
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
    args.extend([plan.image.digest.clone(), plan.agent.clone()]);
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

fn version_args(image: &Image, agent: &str) -> Vec<String> {
    // No network: reading a version needs none, and a binary that phones home to
    // print one should not get to on a probe nobody was shown.
    [
        "run",
        "--rm",
        "--pull",
        "never",
        "--network",
        "none",
        &image.digest,
        agent,
        "--version",
    ]
    .map(String::from)
    .into()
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
        let stdout = stdout_of(&path, &version_args(image, agent), RUN_LIMIT)?;
        let line = String::from_utf8_lossy(&stdout)
            .lines()
            .next()?
            .trim()
            .to_string();
        (!line.is_empty()).then_some(line)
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
pub fn observe(plan: &Plan, scratch: &Path) -> CapabilityLevel {
    const INSIDE: &str = "tervin-observe-inside";
    let tag = plan.image.tag.clone();
    let mut plan = plan.clone();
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
    let ran = binaries::run_briefly_for_status(
        Command::new(&plan.docker).args(&wrapped.extra_args),
        RUN_LIMIT,
    );
    let written = scratch.join(INSIDE);
    let inside = written.exists();
    let _ = std::fs::remove_file(&written);

    let Some((status, stdout)) = ran else {
        // The client was killed at the limit, which does not stop a container.
        if let Some(name) = &plan.name {
            let _ = Command::new(&plan.docker).args(["rm", "-f", name]).output();
        }
        return CapabilityLevel::partial(format!(
            "a container of {tag} did not start and finish within {}s under {HARDENING}, \
             so nothing was observed",
            RUN_LIMIT.as_secs()
        ));
    };
    if status.code() != Some(7) {
        return CapabilityLevel::partial(format!(
            "the check did not run to its end in {tag} (docker exited with {}): it needs \
             `sh` in the image and an image that starts under {HARDENING}",
            status
                .code()
                .map_or("no status".to_string(), |c| c.to_string())
        ));
    }
    let stdout = String::from_utf8_lossy(&stdout);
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
    fn the_wrapped_program_is_docker_and_the_agent_is_its_last_argument_before_the_profiles_own() {
        let wrapped = wrap(config(), &plan(Isolation::Container));
        assert_eq!(wrapped.binary.as_deref(), Some("/usr/local/bin/docker"));
        assert_eq!(wrapped.isolation, Isolation::Container);
        assert_eq!(wrapped.extra_args.first().map(String::as_str), Some("run"));
        let tail = &wrapped.extra_args[wrapped.extra_args.len() - 4..];
        assert_eq!(tail, ["sha256:abc", "claude", "--profile-flag", "value"]);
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
        assert!(has_pair(&args, "-v", "/w/thread:/w/thread"));
        assert!(has_pair(&args, "-w", "/w/thread"));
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
        assert_eq!(mounted, ["/w/thread:/w/thread", "/cfg:/cfg:ro"]);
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
        let image = present().unwrap();
        assert!(has_pair(&version_args(&image, "claude"), "--pull", "never"));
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
