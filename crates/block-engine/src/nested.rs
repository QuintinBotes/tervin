//! Recognising the command that hands a pane to somewhere else.
//!
//! Entering SSH, a `docker exec` shell or a bare `zsh` produces no signal Tervin
//! can read. The far side has no integration hook, so no OSC 7 and no OSC 133
//! arrive to notice the change by, and waiting for a byte that is never sent is
//! how a detector ends up quietly wrong. What the shell does state, exactly, is
//! the command it is about to run: `tervin.zsh` sends it base64-encoded in OSC
//! 7373 `cmd=` at `preexec`, and it reaches Blocks as [`CommandMeta::command`].
//! Deciding from that text is a decision about something the shell said.
//!
//! [`CommandMeta::command`]: terminal_core::CommandMeta::command
//!
//! `Some(_)` means the pane is now driven from the other side: after this
//! command the prompt a user types at belongs to a shell Tervin did not launch.
//! A command that merely *runs* somewhere else and returns — `ssh build-server
//! uptime`, `docker exec api ls` — is deliberately `None`, because the local
//! shell keeps its prompt and its hook, so the Block around it still forms
//! correctly and there is nothing to warn about.
//!
//! What this refuses to recognise matters as much as what it does. `nvm use`, a
//! venv `activate` and `conda activate` change the current shell without
//! replacing it, so the hook that is already loaded stays loaded. `tmux` and
//! `screen` start a shell that re-reads the user's rc with this pane's
//! environment, which is where the injected integration lives. Each of those
//! carries a test named for the reason, so a later reader does not repair an
//! omission that is a decision.
//!
//! Two limits are worth stating rather than hiding. A remote command that is
//! itself interactive (`ssh -t build-server tmux attach`) is not recognised: the
//! command line does not say which programs sit at a prompt, and claiming it
//! does would be a guess. And a compound line (`cd /srv && ssh prod`) is not
//! classified, because whether the second half runs at all depends on the first
//! half's exit status, which the text does not state.
//!
//! Nothing here touches the filesystem. An SSH destination is returned as the
//! token the user typed; resolving an alias against `~/.ssh/config` belongs to
//! `tervin-app`, which has the `session-manager` dependency this crate does not.

use serde::{Deserialize, Serialize};

/// The kind of environment a command line hands the pane to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NestedKind {
    /// Another host, reached over SSH.
    Ssh,
    /// Another host, reached with mosh: it draws a screen of its own and passes no mark on.
    Mosh,
    /// A container on this machine: `docker`, `podman`, toolbox, distrobox.
    Container,
    /// A pod in a Kubernetes cluster.
    Cluster,
    /// A second shell process in the same pane, on the same machine.
    Subshell,
    /// A shell running as another user: `su`, `sudo -i`.
    Elevated,
}

/// What a command line says about where it is about to run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NestedEnvironment {
    pub kind: NestedKind,
    /// The host, container, image or user the command line names, as typed —
    /// minus an SSH `user@` prefix, which names who connects rather than where.
    /// `None` when the line names nothing: `zsh`, `nix-shell`, `toolbox enter`.
    pub target: Option<String>,
    /// The shell the far side will run, when the command line names one:
    /// `docker exec -it api sh` says `sh`. `None` means the far side chooses —
    /// an SSH login shell, `sudo -i` running root's shell — so Tervin does not
    /// know which shell it is and must not claim one.
    pub shell: Option<String>,
}

/// Shell names this classifier knows. Recognition here means only "this token
/// names a shell": whether Tervin has an integration hook for it is
/// `shell-integration`'s question, and a shell it has no hook for is precisely
/// the case that has to be stated rather than hidden.
const SHELL_NAMES: [&str; 8] = ["sh", "bash", "zsh", "fish", "dash", "ash", "ksh", "nu"];

/// Classify one submitted command line.
///
/// Returns `None` for the overwhelming majority of commands, which is the point:
/// only a line that leaves the pane's prompt in someone else's hands is a
/// boundary worth reporting.
pub fn classify(command: &str) -> Option<NestedEnvironment> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return None;
    }

    let tokens = match shell_words::split(trimmed) {
        Ok(tokens) => tokens,
        // Unbalanced quotes, which users type constantly mid-thought. Whitespace
        // splitting still recovers the leading program and its options, and the
        // quoted part is always further right than the destination.
        Err(_) => trimmed.split_whitespace().map(str::to_string).collect(),
    };
    classify_tokens(&tokens)
}

/// Classify a command line that is already split, program first.
///
/// The pane's own launch command arrives as argv — `["ssh", "-t", "-o",
/// "SendEnv=LC_TERVIN", "build-server"]` — and joining it back into one string for
/// [`classify`] to re-split would be a second quoting decision taken by a different
/// rule from the one that produced it. A destination with a space in it is not a
/// thing, but an `-o` value with one is, and that is enough for the two answers to
/// differ.
pub fn classify_argv(argv: &[String]) -> Option<NestedEnvironment> {
    classify_tokens(argv)
}

/// Programs that take a pane to another machine, and `fg`, which may bring one back.
const REACHES_ANOTHER_HOST: [&str; 7] = [
    "ssh",
    "slogin",
    "autossh",
    "mosh",
    "mosh-client",
    "telnet",
    "fg",
];

/// Whether a line could put another machine at the pane's prompt while it runs (#932).
///
/// Wider than [`classify`] on purpose. That one says a thing to the person and refuses to
/// guess; this one only takes away what may be allowed for this machine until the line ends,
/// so `cd /srv && ssh prod`, `gcloud compute ssh vm` and a stray `echo ssh` are all yes. A
/// script, a shell function or a program that starts `ssh` under a name of its own is not seen.
pub(crate) fn may_reach_another_host(line: &str) -> bool {
    line.split(|c: char| c.is_whitespace() || ";&|(){}<>`'\"$=\\".contains(c))
        .any(reaches_another_host)
}

/// [`may_reach_another_host`] for a command already split. An argument is read as a line only
/// where a shell will: an agent's prompt that mentions `ssh` starts none.
pub(crate) fn argv_may_reach_another_host(argv: &[String]) -> bool {
    let shell = argv.iter().any(|word| is_shell(word));
    argv.iter()
        .any(|word| reaches_another_host(word) || shell && may_reach_another_host(word))
}

/// Programs that can put a shell that is not this one, and is on this machine, at the prompt.
const STARTS_A_SHELL: [&str; 24] = [
    "docker",
    "podman",
    "nerdctl",
    "container",
    "orb",
    "lima",
    "limactl",
    "colima",
    "vagrant",
    "multipass",
    "kubectl",
    "oc",
    "toolbox",
    "distrobox",
    "nix",
    "nix-shell",
    "devbox",
    "poetry",
    "pipenv",
    "tmux",
    "screen",
    "chroot",
    "su",
    "sudo",
];

/// Whether a line could put any shell but the pane's own at its prompt while it runs (#1010).
///
/// As wide as [`may_reach_another_host`] and for its reason: this takes a label away until the line
/// ends, so `docker build` and `bash script.sh` are yes too.
pub(crate) fn may_start_a_shell(line: &str) -> bool {
    line.split(|c: char| c.is_whitespace() || ";&|(){}<>`'\"$=\\".contains(c))
        .any(|word| {
            reaches_another_host(word) || is_shell(word) || STARTS_A_SHELL.contains(&basename(word))
        })
}

fn reaches_another_host(word: &str) -> bool {
    REACHES_ANOTHER_HOST.contains(&basename(word))
}

fn classify_tokens(tokens: &[String]) -> Option<NestedEnvironment> {
    let rest = skip_assignments(tokens);
    let (program, args) = rest.split_first()?;

    match basename(program) {
        "ssh" => classify_ssh(args),
        "mosh" => classify_mosh(args),
        "docker" | "podman" => classify_container_cli(args),
        "kubectl" => classify_kubectl(args),
        "toolbox" | "distrobox" => classify_toolbox(args),
        "nix-shell" => classify_nix_shell(args),
        "su" => classify_su(args),
        "sudo" | "doas" => classify_sudo(args),
        // `exec zsh` replaces the pane's shell outright, which is the strongest
        // form of the thing this module looks for. The tail is strictly shorter
        // than the input, so the recursion ends.
        "exec" => classify_tokens(args),
        name if is_shell(name) => classify_bare_shell(name, args),
        _ => None,
    }
}

fn classify_ssh(args: &[String]) -> Option<NestedEnvironment> {
    // ssh(1)'s option letters that take a value. A letter outside this set is a
    // switch of its own (`-t`, `-4`, `-v`), so the token after it is still the
    // destination rather than an option's argument.
    const VALUE_FLAGS: &str = "BbcDEeFIiJLlmOopQRSWw";

    let mut i = 0;
    while let Some(tok) = args.get(i) {
        let Some(cluster) = tok.strip_prefix('-') else {
            break;
        };
        if cluster.is_empty() {
            // A bare `-` is not a destination and not an option; nothing here
            // can be said about the line.
            return None;
        }
        i += 1;
        if let Some(pos) = cluster.find(|c: char| VALUE_FLAGS.contains(c)) {
            // `-p2222` carries its value in the same token; only `-p 2222`,
            // where the value letter ends the cluster, reaches into the next.
            if pos + 1 == cluster.len() {
                i += 1;
            }
        }
    }

    let destination = args.get(i)?;
    // `deploy@build-server` names who connects and where; only the where is the
    // host a Block belongs to.
    let host = destination
        .trim_start_matches("ssh://")
        .rsplit('@')
        .next()
        .unwrap_or(destination.as_str());
    if host.is_empty() {
        return None;
    }

    match args.get(i + 1) {
        // No remote command: the far side runs a login shell and the pane's
        // prompt is now over there.
        None => Some(NestedEnvironment {
            kind: NestedKind::Ssh,
            target: Some(host.to_string()),
            shell: None,
        }),
        Some(remote) if ends_at_a_prompt(remote, args.get(i + 2..).unwrap_or_default()) => {
            Some(NestedEnvironment {
                kind: NestedKind::Ssh,
                target: Some(host.to_string()),
                shell: Some(basename(remote).to_string()),
            })
        }
        // One remote command, then the local prompt returns. The Block already
        // forms correctly around it.
        Some(_) => None,
    }
}

/// A line whose options were not read is a machine without a name rather than no machine: taken for
/// this one, what is typed there would be judged as typed here.
fn classify_mosh(args: &[String]) -> Option<NestedEnvironment> {
    let line = tervin_core::mosh::read(args);
    if line.only_prints || (line.read && line.host.is_none()) {
        return None;
    }
    let shell = match line.command.split_first() {
        None => None,
        Some((run, rest)) if ends_at_a_prompt(run, rest) => Some(basename(run).to_string()),
        // One command there, then the local prompt returns, as after `ssh`.
        Some(_) if line.read => return None,
        Some(_) => None,
    };
    let host = line.host.filter(|_| line.read);
    Some(NestedEnvironment {
        kind: NestedKind::Mosh,
        target: host
            .and_then(|host| host.rsplit('@').next())
            .filter(|host| !host.is_empty())
            .map(str::to_string),
        shell,
    })
}

fn classify_container_cli(args: &[String]) -> Option<NestedEnvironment> {
    // docker's global options before the subcommand: `-H` and `--log-level`
    // take a value, the TLS and debug switches do not.
    let start = first_operand(
        args,
        "Hl",
        &["debug", "tls", "tlsverify", "help", "version"],
    );
    let subcommand = args.get(start)?;
    let rest = args.get(start + 1..)?;

    match subcommand.as_str() {
        // `-e`, `-u` and `-w` take a value; `-i`, `-t` and `-d` do not.
        "exec" => container_operand(rest, "euw"),
        // `run` names an image rather than a container, and its option list is
        // long: the same operand scan is used because the value-taking letters
        // are what stands between the flags and the image name.
        "run" => container_operand(rest, "acehlmpuvw"),
        _ => None,
    }
}

/// Shared tail of `docker exec` and `docker run`: skip options, take the
/// container or image, and require a shell as the command — anything else runs
/// and returns, leaving the pane's own shell in charge.
fn container_operand(args: &[String], short_values: &str) -> Option<NestedEnvironment> {
    let at = first_operand(
        args,
        short_values,
        &[
            "interactive",
            "tty",
            "detach",
            "privileged",
            "rm",
            "init",
            "read-only",
            "no-healthcheck",
            "publish-all",
            "help",
        ],
    );
    let target = args.get(at)?;
    let command = args.get(at + 1)?;
    if !ends_at_a_prompt(command, args.get(at + 2..).unwrap_or_default()) {
        return None;
    }
    Some(NestedEnvironment {
        kind: NestedKind::Container,
        target: Some(target.clone()),
        shell: Some(basename(command).to_string()),
    })
}

fn classify_kubectl(args: &[String]) -> Option<NestedEnvironment> {
    // Global options may precede the subcommand: `kubectl -n prod exec …`.
    let start = first_operand(args, "n", KUBECTL_SWITCHES);
    if args.get(start).map(String::as_str) != Some("exec") {
        return None;
    }
    let rest = args.get(start + 1..)?;

    // `-n` and `-c` take a value; `-i` and `-t` do not.
    let at = first_operand(rest, "nc", KUBECTL_SWITCHES);
    let pod = rest.get(at).filter(|tok| tok.as_str() != "--")?;

    // Everything after the `--` separator is the command run inside the pod.
    let separator = rest.iter().position(|tok| tok.as_str() == "--")?;
    let command = rest.get(separator + 1)?;
    if !ends_at_a_prompt(command, rest.get(separator + 2..).unwrap_or_default()) {
        return None;
    }
    Some(NestedEnvironment {
        kind: NestedKind::Cluster,
        target: Some(pod.clone()),
        shell: Some(basename(command).to_string()),
    })
}

/// kubectl's long options that are switches. Everything else long is assumed to
/// take a value, because kubectl has a handful of the former and dozens of the
/// latter — guessing the other way would swallow the pod name far more often.
const KUBECTL_SWITCHES: &[&str] = &["stdin", "tty", "quiet", "insecure-skip-tls-verify", "help"];

fn classify_toolbox(args: &[String]) -> Option<NestedEnvironment> {
    if args.first().map(String::as_str) != Some("enter") {
        return None;
    }
    // `toolbox enter` with no name enters the default container, which the tool
    // names rather than the user, so there is nothing to report as the target.
    let name = args
        .iter()
        .skip(1)
        .find(|tok| !tok.starts_with('-'))
        .cloned();
    Some(NestedEnvironment {
        kind: NestedKind::Container,
        target: name,
        shell: None,
    })
}

fn classify_nix_shell(args: &[String]) -> Option<NestedEnvironment> {
    // `--run` and `--command` execute one thing inside the environment and exit.
    // Everything else — including a `shell.nix` operand — ends at a prompt.
    if args
        .iter()
        .any(|tok| tok == "--run" || tok == "--command" || tok == "--exec")
    {
        return None;
    }
    Some(NestedEnvironment {
        kind: NestedKind::Subshell,
        target: None,
        shell: None,
    })
}

fn classify_su(args: &[String]) -> Option<NestedEnvironment> {
    let mut shell = None;
    let mut i = 0;

    while let Some(tok) = args.get(i) {
        if let Some(rest) = tok.strip_prefix("--shell=") {
            shell = Some(basename(rest).to_string());
            i += 1;
            continue;
        }
        match tok.as_str() {
            // One command as another user, then the prompt comes back.
            "-c" | "--command" => return None,
            "-s" | "--shell" => {
                shell = args.get(i + 1).map(|s| basename(s).to_string());
                i += 2;
                continue;
            }
            // `su -` is the login form, not a malformed option.
            "-" => {
                i += 1;
                continue;
            }
            _ => {}
        }
        if tok.starts_with('-') {
            i += 1;
            continue;
        }
        break;
    }

    // `su` with no user switches to root by definition, so naming root states
    // what su does rather than guessing what the user meant.
    let target = args.get(i).cloned().unwrap_or_else(|| "root".to_string());
    Some(NestedEnvironment {
        kind: NestedKind::Elevated,
        target: Some(target),
        shell,
    })
}

fn classify_sudo(args: &[String]) -> Option<NestedEnvironment> {
    // sudo(8)'s value-taking option letters. Its long options are mostly
    // switches, so unlike the container CLIs an unknown one is assumed to be a
    // switch here.
    const VALUE_FLAGS: &str = "CDghpRTUu";
    const LONG_VALUES: [&str; 8] = [
        "group",
        "prompt",
        "chdir",
        "close-from",
        "host",
        "other-user",
        "type",
        "role",
    ];

    let mut user: Option<String> = None;
    let mut runs_a_shell = false;
    let mut i = 0;

    while let Some(tok) = args.get(i) {
        if tok == "--" {
            i += 1;
            break;
        }
        if let Some(long) = tok.strip_prefix("--") {
            let (name, inline) = match long.split_once('=') {
                Some((name, value)) => (name, Some(value.to_string())),
                None => (long, None),
            };
            i += 1;
            match name {
                // The two forms that end at a prompt instead of running a command.
                "login" | "shell" => runs_a_shell = true,
                "user" => {
                    user = inline.or_else(|| {
                        let value = args.get(i).cloned();
                        i += 1;
                        value
                    });
                }
                other if LONG_VALUES.contains(&other) && inline.is_none() => i += 1,
                _ => {}
            }
            continue;
        }
        let Some(cluster) = tok.strip_prefix('-') else {
            break;
        };
        i += 1;
        for (pos, c) in cluster.char_indices() {
            if c == 'i' || c == 's' {
                runs_a_shell = true;
                continue;
            }
            if VALUE_FLAGS.contains(c) {
                let attached = cluster.get(pos + c.len_utf8()..).unwrap_or_default();
                let value = if attached.is_empty() {
                    let value = args.get(i).cloned();
                    i += 1;
                    value
                } else {
                    Some(attached.to_string())
                };
                if c == 'u' {
                    user = value;
                }
                // The rest of the token was that option's value.
                break;
            }
        }
    }

    // sudo runs as root unless `-u` says otherwise: that is sudo's definition,
    // not an inference about the line.
    let as_user = || Some(user.clone().unwrap_or_else(|| "root".to_string()));

    if runs_a_shell {
        return Some(NestedEnvironment {
            kind: NestedKind::Elevated,
            target: as_user(),
            shell: None,
        });
    }

    let program = args.get(i)?;
    let rest = args.get(i + 1..)?;
    match basename(program) {
        "su" => classify_su(rest),
        name if is_shell(name) => classify_bare_shell(name, rest).map(|nested| NestedEnvironment {
            kind: NestedKind::Elevated,
            target: as_user(),
            ..nested
        }),
        // `sudo docker exec -it api sh` is a container handoff that happens to
        // need root. The slice passed on is strictly shorter, so this ends.
        _ => classify_tokens(args.get(i..)?),
    }
}

fn classify_bare_shell(name: &str, args: &[String]) -> Option<NestedEnvironment> {
    for tok in args {
        match tok.strip_prefix('-') {
            // `-c` runs one command and exits. It is checked as a cluster member
            // because `sh -lc …` is written that way.
            Some(flag) if flag.contains('c') => return None,
            Some(_) => continue,
            // A script operand: the shell runs the file and exits.
            None => return None,
        }
    }
    Some(NestedEnvironment {
        kind: NestedKind::Subshell,
        target: None,
        shell: Some(name.to_string()),
    })
}

/// Index of the first operand in `args`, skipping the options before it.
///
/// `short_values` lists the option letters that take a value, because `-it` and
/// `-u root` have to be told apart before the next token can be read as a
/// container name. Long options default to taking a value, with `switches`
/// naming the exceptions: the container CLIs have a handful of boolean long
/// options and dozens of value-taking ones, so the other default would swallow
/// the operand far more often than it saved.
fn first_operand(args: &[String], short_values: &str, switches: &[&str]) -> usize {
    let mut i = 0;
    while let Some(tok) = args.get(i) {
        if tok == "--" || !tok.starts_with('-') || tok == "-" {
            break;
        }
        i += 1;
        if let Some(long) = tok.strip_prefix("--") {
            match long.split_once('=') {
                // `--user=root` carries its value in the same token.
                Some(_) => continue,
                None if switches.contains(&long) => continue,
                None => i += 1,
            }
            continue;
        }
        let cluster = tok.trim_start_matches('-');
        if let Some(pos) = cluster.find(|c: char| short_values.contains(c)) {
            // `-uroot` carries its value; only a value letter that ends the
            // cluster reaches into the next token.
            if pos + 1 == cluster.len() {
                i += 1;
            }
        }
    }
    i
}

/// Drop leading `VAR=value` assignments, which belong to the command rather than
/// being the command: `TERM=xterm ssh host` is still an SSH handoff.
fn skip_assignments(tokens: &[String]) -> &[String] {
    let mut i = 0;
    while let Some(tok) = tokens.get(i) {
        match tok.split_once('=') {
            Some((key, _))
                if !key.is_empty()
                    && !key.starts_with('-')
                    && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') =>
            {
                i += 1;
            }
            _ => break,
        }
    }
    tokens.get(i..).unwrap_or_default()
}

fn basename(token: &str) -> &str {
    token.rsplit('/').next().unwrap_or(token)
}

fn is_shell(token: &str) -> bool {
    SHELL_NAMES.contains(&basename(token))
}

/// True when `command` and the `rest` of its arguments start a shell that stops at
/// a prompt, rather than one that runs something and returns.
///
/// The remote half of every handoff here is a command line in its own right, and
/// naming a shell is not the same as ending at one: `ssh build-server bash -c 'make
/// deploy'` and `docker exec -it api bash -c 'ls /srv'` run once and hand the prompt
/// straight back, which is the case the module documentation says must be `None`.
/// Without this the pane announced that Blocks had stopped forming for the duration
/// of a `make`, and raised a modal install offer for a host nobody was sitting on.
///
/// [`classify_bare_shell`] is the authority rather than a second copy of its rule:
/// the question "does this shell invocation end at a prompt" has one answer and one
/// place that knows the option letters it turns on.
fn ends_at_a_prompt(command: &str, rest: &[String]) -> bool {
    is_shell(command) && classify_bare_shell(basename(command), rest).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kind(command: &str) -> Option<NestedKind> {
        classify(command).map(|nested| nested.kind)
    }

    fn target(command: &str) -> Option<String> {
        classify(command).and_then(|nested| nested.target)
    }

    fn shell(command: &str) -> Option<String> {
        classify(command).and_then(|nested| nested.shell)
    }

    #[test]
    fn ssh_names_the_host_the_pane_is_handed_to_not_the_user_or_the_port() {
        let nested = classify("ssh -p 2222 deploy@build-server").expect("ssh is a handoff");
        assert_eq!(nested.kind, NestedKind::Ssh);
        assert_eq!(nested.target.as_deref(), Some("build-server"));
        // Which shell the far side runs is the far side's decision.
        assert_eq!(nested.shell, None);
    }

    #[test]
    fn ssh_options_that_take_a_value_are_not_mistaken_for_the_host() {
        for command in [
            "ssh -i ~/.ssh/id_ed25519 build-server",
            "ssh -o StrictHostKeyChecking=no build-server",
            "ssh -oStrictHostKeyChecking=no build-server",
            "ssh -l deploy -p 2222 build-server",
            "ssh -p2222 build-server",
            "ssh -4tvv -J bastion build-server",
        ] {
            assert_eq!(
                target(command).as_deref(),
                Some("build-server"),
                "{command}"
            );
        }
    }

    #[test]
    fn ssh_running_one_remote_command_leaves_the_local_prompt_in_charge() {
        // The local shell's hook still brackets this, so the Block forms
        // correctly and there is no boundary to report.
        assert_eq!(kind("ssh build-server uptime"), None);
        assert_eq!(kind("ssh build-server systemctl restart api"), None);
        // Asking for a shell over there is the opposite case.
        assert_eq!(shell("ssh build-server bash").as_deref(), Some("bash"));
    }

    #[test]
    fn docker_exec_names_the_container_and_the_shell_it_starts() {
        let nested = classify("docker exec -it api sh").expect("docker exec is a handoff");
        assert_eq!(nested.kind, NestedKind::Container);
        assert_eq!(nested.target.as_deref(), Some("api"));
        assert_eq!(nested.shell.as_deref(), Some("sh"));
    }

    #[test]
    fn container_options_that_take_a_value_are_not_mistaken_for_the_container() {
        assert_eq!(
            target("docker exec -it -u root -w /srv api /bin/bash").as_deref(),
            Some("api")
        );
        assert_eq!(
            target("docker exec --user=root --workdir /srv api zsh").as_deref(),
            Some("api")
        );
        assert_eq!(target("podman exec -it api sh").as_deref(), Some("api"));
    }

    #[test]
    fn docker_run_hands_the_pane_to_the_image_it_starts_a_shell_in() {
        let nested = classify("docker run -it --rm -v $PWD:/w -w /w alpine sh")
            .expect("an interactive image shell is a handoff");
        assert_eq!(nested.kind, NestedKind::Container);
        assert_eq!(nested.target.as_deref(), Some("alpine"));
        assert_eq!(nested.shell.as_deref(), Some("sh"));
    }

    #[test]
    fn a_remote_shell_given_dash_c_runs_one_command_and_hands_the_prompt_straight_back() {
        // The expensive version of the mistake `a_shell_given_dash_c_runs_one_command`
        // already forbids locally. `ssh build-server bash -c 'make deploy'` runs for a
        // minute and returns, and while it ran the pane announced that Blocks had
        // stopped forming and put a modal offer to install a hook on `build-server`
        // over the workspace — a question about a machine nobody was sitting on, whose
        // answer is then remembered for that host.
        assert_eq!(kind("ssh build-server bash -c 'make deploy'"), None);
        assert_eq!(kind("ssh -t build-server zsh -lc 'cargo test'"), None);
        assert_eq!(kind("docker exec -it api bash -c 'ls /srv'"), None);
        assert_eq!(kind("docker run --rm alpine sh -c 'apk info'"), None);
        assert_eq!(
            kind("kubectl exec -it pod-1 -- sh -c 'cat /etc/hosts'"),
            None
        );
        // A script operand is the same story on the far side as it is here.
        assert_eq!(kind("docker exec -it api sh /entrypoint.sh"), None);

        // And the interactive forms are still handoffs, so the rule above narrowed
        // nothing it should not have.
        assert_eq!(shell("ssh build-server bash").as_deref(), Some("bash"));
        assert_eq!(shell("ssh build-server zsh -l").as_deref(), Some("zsh"));
        assert_eq!(
            shell("docker exec -it api /bin/bash").as_deref(),
            Some("bash")
        );
        assert_eq!(shell("kubectl exec -it pod-1 -- sh").as_deref(), Some("sh"));
    }

    #[test]
    fn mosh_is_the_machine_it_names_and_never_this_one() {
        for line in [
            "mosh prod",
            "mosh you@prod",
            "mosh -p 60001 --ssh='ssh -p 2222' you@prod",
            "/opt/homebrew/bin/mosh --predict=never prod",
            "exec mosh prod",
        ] {
            assert_eq!(kind(line), Some(NestedKind::Mosh), "{line}");
            assert_eq!(target(line).as_deref(), Some("prod"), "{line}");
        }
        assert_eq!(shell("mosh prod -- zsh").as_deref(), Some("zsh"));
        // Somewhere else, and Tervin does not say where.
        for line in [
            "mosh --new prod",
            "mosh --local prod",
            "mosh --new x prod ls",
        ] {
            assert_eq!(kind(line), Some(NestedKind::Mosh), "{line}");
            assert_eq!(target(line), None, "{line}");
        }
        for line in ["mosh --version", "mosh", "mosh prod -- uptime"] {
            assert_eq!(kind(line), None, "{line}");
        }
        // Even then no answer about this machine stands until the line ends.
        for line in [
            "mosh prod -- uptime",
            "cd /srv && mosh prod",
            "mosh-client 10.0.0.4 60001",
        ] {
            assert!(may_reach_another_host(line), "{line}");
        }
    }

    #[test]
    fn a_launch_command_is_classified_from_its_own_argv_rather_than_from_a_rejoin() {
        // What a pane opened as an SSH connection is started with, verbatim from
        // `session_manager::resolve`. The pane has no local shell to report the line,
        // so this is the only statement of where its prompt is.
        let argv: Vec<String> = ["ssh", "-t", "-o", "SendEnv=LC_TERVIN", "build-server"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let nested = classify_argv(&argv).expect("an ssh pane is a handoff");
        assert_eq!(nested.kind, NestedKind::Ssh);
        assert_eq!(nested.target.as_deref(), Some("build-server"));

        // The programs a pane is otherwise opened on are not handoffs, and must not
        // become ones: a tmux pane's shell re-reads this pane's environment, and an
        // agent CLI has no prompt at all.
        for argv in [
            vec!["tmux", "new-session"],
            vec!["claude"],
            vec!["screen", "-r"],
        ] {
            let argv: Vec<String> = argv.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_argv(&argv), None, "{argv:?}");
        }
    }

    #[test]
    fn a_container_command_that_is_not_a_shell_is_not_a_handoff() {
        // `docker exec api ls` prints and returns; the pane's own shell never
        // stopped being in charge.
        assert_eq!(kind("docker exec api ls"), None);
        assert_eq!(kind("docker run --rm builder make test"), None);
        assert_eq!(kind("docker ps"), None);
    }

    #[test]
    fn kubectl_exec_into_a_pod_is_a_cluster_handoff() {
        let nested = classify("kubectl exec -n prod pod-1 -- /bin/bash").expect("a pod shell");
        assert_eq!(nested.kind, NestedKind::Cluster);
        assert_eq!(nested.target.as_deref(), Some("pod-1"));
        assert_eq!(nested.shell.as_deref(), Some("bash"));

        // The namespace may come before the subcommand, and a container may be
        // named; neither is the pod.
        assert_eq!(
            target("kubectl -n prod exec -it -c api pod-1 -- sh").as_deref(),
            Some("pod-1")
        );
    }

    #[test]
    fn a_bare_shell_replaces_the_panes_shell_and_is_a_subshell() {
        for name in SHELL_NAMES {
            let nested = classify(name).unwrap_or_else(|| panic!("{name} is a new shell"));
            assert_eq!(nested.kind, NestedKind::Subshell, "{name}");
            assert_eq!(nested.shell.as_deref(), Some(name), "{name}");
            assert_eq!(nested.target, None, "{name}");
        }
        assert_eq!(kind("/bin/zsh -l"), Some(NestedKind::Subshell));
    }

    #[test]
    fn a_shell_given_dash_c_runs_one_command_and_is_not_a_new_shell() {
        assert_eq!(kind("bash -c 'echo hi'"), None);
        assert_eq!(kind("sh -lc 'make build'"), None);
        // A script operand is the same story: it runs the file and exits.
        assert_eq!(kind("bash scripts/testbed.sh"), None);
    }

    #[test]
    fn su_names_the_user_it_switches_to_and_defaults_to_the_root_su_defines() {
        assert_eq!(target("su - deploy").as_deref(), Some("deploy"));
        assert_eq!(kind("su - deploy"), Some(NestedKind::Elevated));
        assert_eq!(target("su").as_deref(), Some("root"));
        assert_eq!(shell("su -s /bin/zsh deploy").as_deref(), Some("zsh"));
        // One command as another user, then the prompt returns.
        assert_eq!(kind("su -c 'systemctl restart api' deploy"), None);
    }

    #[test]
    fn sudo_is_a_handoff_only_when_it_ends_at_a_prompt() {
        assert_eq!(kind("sudo -i"), Some(NestedKind::Elevated));
        assert_eq!(kind("sudo -s"), Some(NestedKind::Elevated));
        assert_eq!(kind("sudo su -"), Some(NestedKind::Elevated));
        assert_eq!(kind("sudo bash"), Some(NestedKind::Elevated));
        assert_eq!(shell("sudo bash").as_deref(), Some("bash"));
        assert_eq!(target("sudo -u deploy -i").as_deref(), Some("deploy"));
        // An ordinary elevated command is the rules engine's business, not a
        // boundary: the pane's shell keeps the prompt.
        assert_eq!(kind("sudo rm -rf build"), None);
        assert_eq!(kind("sudo systemctl restart api"), None);
    }

    #[test]
    fn sudo_in_front_of_another_handoff_classifies_what_it_actually_runs() {
        let nested = classify("sudo docker exec -it api sh").expect("still a container handoff");
        assert_eq!(nested.kind, NestedKind::Container);
        assert_eq!(nested.target.as_deref(), Some("api"));
    }

    #[test]
    fn toolbox_and_distrobox_enter_name_the_container_when_the_line_does() {
        assert_eq!(kind("toolbox enter"), Some(NestedKind::Container));
        assert_eq!(target("toolbox enter"), None);
        assert_eq!(
            target("distrobox enter ubuntu-24").as_deref(),
            Some("ubuntu-24")
        );
        assert_eq!(kind("toolbox list"), None);
    }

    #[test]
    fn nix_shell_ends_at_a_prompt_unless_it_is_told_to_run_something() {
        assert_eq!(kind("nix-shell"), Some(NestedKind::Subshell));
        assert_eq!(kind("nix-shell -p ripgrep"), Some(NestedKind::Subshell));
        assert_eq!(kind("nix-shell shell.nix"), Some(NestedKind::Subshell));
        assert_eq!(kind("nix-shell --run 'cargo test'"), None);
    }

    #[test]
    fn nvm_use_is_not_a_new_shell_and_must_not_be_classified_as_one() {
        // `nvm` is a shell function. It rewrites PATH in the shell that is
        // already running, so the integration hook loaded in this pane is still
        // the one in charge and Blocks keep forming.
        assert_eq!(kind("nvm use 20"), None);
        assert_eq!(kind("nvm install --lts"), None);
    }

    #[test]
    fn a_sourced_activate_script_is_not_a_new_shell() {
        // `source` and `.` run the script in the current shell process. No new
        // shell starts, so nothing re-reads an rc file and nothing is lost.
        assert_eq!(kind("source .venv/bin/activate"), None);
        assert_eq!(kind(". .venv/bin/activate"), None);
        assert_eq!(kind("conda activate ml"), None);
        assert_eq!(kind("deactivate"), None);
    }

    #[test]
    fn tmux_and_screen_start_a_shell_that_inherits_this_panes_integration() {
        // A shell started under either re-reads the user's rc with this pane's
        // environment, which is where the injected integration lives. Attaching
        // to a server that was started elsewhere is the exception, and a bare
        // `tmux` does not say which of the two it will do — so this stays
        // unclassified rather than guessed.
        assert_eq!(kind("tmux"), None);
        assert_eq!(kind("tmux attach -t work"), None);
        assert_eq!(kind("screen -r"), None);
    }

    #[test]
    fn ordinary_commands_are_not_classified() {
        for command in [
            "cargo build",
            "vim src/main.rs",
            "git status",
            "ls -la",
            "npm run app",
            "kubectl get pods",
            "",
            "   ",
        ] {
            assert_eq!(kind(command), None, "{command:?}");
        }
    }

    #[test]
    fn a_compound_command_line_is_left_unclassified_rather_than_guessed() {
        // Whether the ssh runs at all depends on the exit status of what came
        // before it, which the command text does not state.
        assert_eq!(kind("cd /srv && ssh prod"), None);
        assert_eq!(kind("echo 'ssh prod'"), None);
    }

    #[test]
    fn leading_environment_assignments_do_not_hide_the_handoff() {
        assert_eq!(
            target("TERM=xterm-256color ssh build-server").as_deref(),
            Some("build-server")
        );
    }

    #[test]
    fn an_unbalanced_quote_still_classifies_the_program_that_starts_the_line() {
        // Users type mid-thought. A line that will not parse must not become a
        // silently different answer.
        assert_eq!(
            target("ssh -o 'StrictHostKeyChecking=no build-server").as_deref(),
            Some("build-server")
        );
    }

    #[test]
    fn exec_replacing_the_pane_shell_is_still_a_subshell() {
        assert_eq!(kind("exec zsh"), Some(NestedKind::Subshell));
        assert_eq!(shell("exec /bin/fish").as_deref(), Some("fish"));
    }
}
