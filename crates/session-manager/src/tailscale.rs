//! The machines on the person's tailnet, from their own `tailscale` (#1012).
//!
//! One command, `tailscale status --json`, which asks the Tailscale service on this Mac. Nothing
//! here starts Tailscale, signs in or changes a setting, and a reason for having no list is said
//! rather than drawn as an empty one.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;
use tervin_core::binaries::{locate, run_bounded_whole_within, RunFailure};

/// The Mac app carries the command inside itself, and puts it on no PATH unless asked to.
const MAC_APP: &str = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";

/// The answer is a local service's, so a wait this long means it is not going to come.
const LIMIT: Duration = Duration::from_secs(5);

/// A machine is about 1 KiB of this, so it holds a tailnet of some thousands.
const MAX_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Machine {
    /// Its name on the tailnet, or its address where it has no name `ssh` can be given.
    pub address: String,
    /// Its address as well, where `address` is a name: the name is found only while this Mac uses
    /// Tailscale's DNS, and nothing in the answer says whether it does.
    pub ip: Option<String>,
    /// What Tailscale said of it, and `None` where it said nothing.
    pub online: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Machines {
    pub machines: Vec<Machine>,
    /// Machines in the answer with neither a name nor an address Tervin could read.
    pub unreadable: usize,
}

/// Ask once. The error is the sentence to show.
pub fn machines() -> Result<Machines, String> {
    ask(&program()?.0, LIMIT)
}

/// This Mac on the tailnet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ThisMac {
    pub name: String,
    /// What the person types to run Tailscale's own command on this Mac.
    pub command: String,
}

/// The same question as [`machines`], for the name a phone opens this Mac by (#929).
pub fn this_mac() -> Result<ThisMac, String> {
    let (program, command) = program()?;
    let name = own_name(&status(&program, LIMIT)?)?;
    Ok(ThisMac { name, command })
}

fn own_name(answer: &Value) -> Result<String, String> {
    running(answer)?;
    (answer.get("Self").and_then(name))
        .filter(|name| name.contains('.'))
        .map(|name| name.to_ascii_lowercase())
        .ok_or_else(|| {
            "Tailscale gave this Mac no name. MagicDNS has to be on in your Tailscale account."
                .to_string()
        })
}

fn program() -> Result<(PathBuf, String), String> {
    let located = locate("tailscale");
    let app = PathBuf::from(MAC_APP);
    match located.path() {
        Some(path) => Ok((path.to_path_buf(), "tailscale".to_string())),
        None if app.is_file() => Ok((app, MAC_APP.to_string())),
        None => Err(located
            .note("tailscale")
            .unwrap_or_else(|| "`tailscale` was not found.".to_string())),
    }
}

fn ask(program: &Path, limit: Duration) -> Result<Machines, String> {
    read(&status(program, limit)?)
}

fn status(program: &Path, limit: Duration) -> Result<Value, String> {
    let mut command = Command::new(program);
    command
        .args(["status", "--json"])
        // The app's one program is both the app and the command, and this says which is meant.
        .env("TAILSCALE_BE_CLI", "1")
        .stdin(Stdio::null());
    let (status, stdout, stderr) = run_bounded_whole_within(&mut command, limit, MAX_BYTES)
        .map_err(|failure| match failure {
            RunFailure::NotStarted(why) => format!("tailscale could not be started: {why}"),
            RunFailure::TimedOut => {
                format!(
                    "tailscale did not answer within {} seconds.",
                    limit.as_secs()
                )
            }
            RunFailure::Overflow { limit } => {
                format!("tailscale printed more than {limit} bytes, so none of it was read.")
            }
        })?;
    if let Ok(answer) = serde_json::from_slice::<Value>(&stdout) {
        return Ok(answer);
    }
    if status.success() {
        return Err("tailscale answered in a form Tervin does not know.".to_string());
    }
    let said = String::from_utf8_lossy(&stderr);
    let said: String = said
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("nothing")
        .chars()
        .filter(|c| !c.is_control())
        .take(200)
        .collect();
    Err(format!(
        "tailscale could not say. Is Tailscale running? It said: {said}"
    ))
}

fn running(answer: &Value) -> Result<(), String> {
    match answer.get("BackendState").and_then(Value::as_str) {
        Some("Running") => Ok(()),
        Some("NeedsLogin") => Err("Tailscale is signed out on this Mac.".to_string()),
        Some("NeedsMachineAuth") => {
            Err("Tailscale is waiting for an admin to approve this Mac.".to_string())
        }
        Some("Stopped") => Err("Tailscale is not connected on this Mac.".to_string()),
        Some("NoState" | "Starting") => {
            Err("Tailscale is still starting on this Mac. Ask again.".to_string())
        }
        _ => Err("tailscale answered in a form Tervin does not know.".to_string()),
    }
}

fn read(answer: &Value) -> Result<Machines, String> {
    running(answer)?;
    let peers = match answer.get("Peer") {
        // No other machine: Tailscale writes null.
        None | Some(Value::Null) => {
            return Ok(Machines {
                machines: Vec::new(),
                unreadable: 0,
            })
        }
        Some(peers) => peers
            .as_object()
            .ok_or("tailscale answered in a form Tervin does not know.")?,
    };
    let mut machines: Vec<Machine> = peers
        .values()
        .filter_map(|peer| {
            let (name, ip) = (name(peer), ip(peer));
            Some(Machine {
                address: name.clone().or_else(|| ip.clone())?,
                ip: name.and(ip),
                online: peer.get("Online").and_then(Value::as_bool),
            })
        })
        .collect();
    machines.sort_by(|a, b| {
        (b.online == Some(true), &a.address).cmp(&(a.online == Some(true), &b.address))
    });
    Ok(Machines {
        unreadable: peers.len() - machines.len(),
        machines,
    })
}

/// What `ssh` is given, so only what can be nothing but a host: it becomes an argument of its own.
fn name(peer: &Value) -> Option<String> {
    let name = peer.get("DNSName")?.as_str()?.trim_end_matches('.');
    let plain = name.starts_with(|c: char| c.is_ascii_alphanumeric())
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    plain.then(|| name.to_string())
}

fn ip(peer: &Value) -> Option<String> {
    let ips = peer.get("TailscaleIPs")?.as_array()?;
    ips.iter()
        .find_map(|ip| ip.as_str()?.parse::<std::net::IpAddr>().ok())
        .map(|ip| ip.to_string())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// A stand-in: `tailscale` is not on the machine this was written on, so the answers below
    /// are invented in the shape its source documents, and its real one was never read.
    fn tailscale(script: &str) -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tailscale");
        std::fs::write(
            &path,
            format!("#!/bin/sh\necho \"$@\" >> \"$0.asked\"\n{script}\n"),
        )
        .unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        (dir, path)
    }

    fn answer(script: &str) -> Result<Machines, String> {
        let (_dir, path) = tailscale(script);
        let got = ask(&path, Duration::from_secs(20));
        let asked = std::fs::read_to_string(path.with_extension("asked")).unwrap();
        assert_eq!(asked, "status --json\n", "one read and nothing else");
        got
    }

    #[test]
    fn machines_are_listed_with_what_tailscale_said_and_the_ones_online_first() {
        let got = answer(
            r#"cat <<'JSON'
{"BackendState":"Running","Self":{"DNSName":"mac.example.ts.net."},"Peer":{
 "a":{"HostName":"attic","DNSName":"attic.example.ts.net.","Online":false,"TailscaleIPs":["100.64.0.2"]},
 "b":{"HostName":"build","DNSName":"build.example.ts.net.","Online":true},
 "c":{"HostName":"phone","DNSName":"","TailscaleIPs":["100.64.0.4","fd7a::4"]},
 "d":{"HostName":"evil","DNSName":"-oProxyCommand=x","TailscaleIPs":["-oProxyCommand=x"]}}}
JSON"#,
        )
        .unwrap();
        let said: Vec<_> = got
            .machines
            .iter()
            .map(|m| (m.address.as_str(), m.online))
            .collect();
        assert_eq!(
            said,
            [
                ("build.example.ts.net", Some(true)),
                ("100.64.0.4", None),
                ("attic.example.ts.net", Some(false)),
            ]
        );
        let ips: Vec<_> = got.machines.iter().map(|m| m.ip.as_deref()).collect();
        assert_eq!(ips, [None, None, Some("100.64.0.2")]);
        // Named by neither, so counted and never handed to `ssh`.
        assert_eq!(got.unreadable, 1);
    }

    #[test]
    fn a_tailscale_that_has_no_list_says_why_and_is_not_an_empty_one() {
        for (script, says) in [
            (r#"echo '{"BackendState":"NeedsLogin"}'"#, "signed out"),
            (
                r#"echo '{"BackendState":"Stopped","Peer":null}'"#,
                "not connected",
            ),
            (r#"echo '{"BackendState":"New"}'"#, "does not know"),
            ("echo hello", "does not know"),
            (
                "echo 'failed to connect to local tailscaled' >&2; exit 1",
                "failed to connect",
            ),
        ] {
            let why = answer(script).unwrap_err();
            assert!(why.contains(says), "{script}: {why}");
        }
        assert!(answer(r#"echo '{"BackendState":"Running","Peer":null}'"#)
            .unwrap()
            .machines
            .is_empty());
    }

    #[test]
    fn this_macs_own_name_is_read_from_the_same_answer_and_a_missing_one_says_why() {
        let (_dir, path) = tailscale(
            r#"echo '{"BackendState":"Running","Self":{"DNSName":"Desk.example.ts.net."}}'"#,
        );
        let name = |path: &Path| own_name(&status(path, LIMIT).unwrap());
        assert_eq!(name(&path).unwrap(), "desk.example.ts.net");
        let asked = std::fs::read_to_string(path.with_file_name("tailscale.asked")).unwrap();
        assert_eq!(asked, "status --json\n", "nothing but the question");
        let (_dir, path) = tailscale(r#"echo '{"BackendState":"Running","Self":{"DNSName":""}}'"#);
        assert!(name(&path).unwrap_err().contains("MagicDNS"));
        let (_dir, path) = tailscale(r#"echo '{"BackendState":"Stopped"}'"#);
        assert!(name(&path).unwrap_err().contains("not connected"));
    }

    #[test]
    fn one_that_hangs_or_never_stops_printing_is_stopped() {
        let (_dir, path) = tailscale("sleep 60");
        let why = ask(&path, Duration::from_secs(1)).unwrap_err();
        assert!(why.contains("did not answer"), "{why}");
        let (_dir, path) = tailscale("yes");
        let why = ask(&path, Duration::from_secs(20)).unwrap_err();
        assert!(why.contains("more than"), "{why}");
    }
}
