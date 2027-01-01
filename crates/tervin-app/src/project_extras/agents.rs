//! The plugins, MCP servers and skills an agent Tervin starts in a project goes without (#1070).
//!
//! Every launch asks [`without`], and `every_launch_is_asked_about_its_projects_switches` holds
//! that. What a host has installed is asked of the host at the launch and never kept, so nothing
//! here can be out of date; a project with nothing off asks nobody.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use agent_runtime::leave_out::{is_guard, is_plain, is_plugin, CodexConfig, LeaveOut, OWN_SERVER};
use agent_runtime::runtime::{LaunchConfig, SessionMetadata};
use agent_runtime::{AgentProfile, McpConfig, Servers};
use block_engine::Store;
use parking_lot::Mutex;
use serde::Serialize;

use super::{folder, standing, Base, Row};
use crate::host_plugins::{Host, Installed, HOST_LIST_TIMEOUT};

const CLAUDE: &str = agent_runtime::claude::RUNTIME_ID;
const CODEX: &str = "codex";

/// How long a launch waits for a list. Claude Code's took 0.2 s and Codex's 0.5 s on 2027-01-01;
/// one that is stuck costs the launch this once, and the Thread says what was not left out.
const LAUNCH_LIST: Duration = Duration::from_secs(4);

/// Whose servers and plugins a switch is for, as its id has it.
fn host_of(runtime: &str) -> &'static str {
    match runtime {
        CLAUDE => "claude",
        CODEX => "codex",
        // Every other agent is handed its servers by Tervin, from `mcp.json`.
        _ => "tervin",
    }
}

/// Whether `extra` names something of an agent's that can be switched. Not one that holds an agent
/// back, nor Tervin's own server, and no name that a launch could not say.
pub(super) fn can_switch(extra: &str) -> bool {
    let mut parts = extra.splitn(3, ':');
    let parts = (parts.next(), parts.next(), parts.next());
    match parts {
        (Some("plugin"), Some("claude" | "codex"), Some(id)) => is_plugin(id) && !is_guard(id),
        (Some("mcp"), Some("claude" | "codex"), Some(name)) => is_plain(name) && name != OWN_SERVER,
        (Some("mcp"), Some("tervin"), Some(name)) => is_name(name) && name != OWN_SERVER,
        // One with a `:` is a plugin's, and goes with its plugin.
        (Some("skill"), Some("codex"), Some(name)) => is_name(name) && !name.contains(':'),
        _ => false,
    }
}

fn is_name(name: &str) -> bool {
    !name.trim().is_empty() && name.len() <= 200 && !name.chars().any(char::is_control)
}

/// `config` with what its project has off left out. Call it last: it reads the environment and the
/// program the agent is started with. `project` is a directory in the project; a worktree of
/// Tervin's is its repository's.
pub async fn without(
    store: &Arc<Store>,
    config: LaunchConfig,
    runtime: &str,
    project: &Path,
) -> LaunchConfig {
    let (store, runtime, project) = (Arc::clone(store), runtime.to_string(), project.to_owned());
    let mut config = config;
    let read = config.clone();
    let leave = tokio::task::spawn_blocking(move || off(&store, &read, &runtime, &project)).await;
    config.leave_out = leave.unwrap_or_else(|_| unread("Tervin's reader stopped"));
    config
}

/// [`without`], for a caller that may block.
pub fn without_now(
    store: &Store,
    mut config: LaunchConfig,
    runtime: &str,
    project: &Path,
) -> LaunchConfig {
    config.leave_out = off(store, &config, runtime, project);
    config
}

/// Nothing is left out, and the Thread says why.
fn unread(why: &str) -> Option<LeaveOut> {
    Some(LeaveOut {
        notes: vec![format!(
            "This project's switches could not be read ({why}), so nothing was left out of this \
             session."
        )],
        ..LeaveOut::default()
    })
}

/// Whether an agent in `project` is to go without this one.
pub fn is_off(store: &Store, project: &Path, extra: &str) -> bool {
    let Some(folder) = folder(project) else {
        return false;
    };
    let (_, row, _) = standing(store, &folder);
    row.except.iter().any(|one| one == extra) == (row.base == Base::All)
}

fn off(store: &Store, config: &LaunchConfig, runtime: &str, project: &Path) -> Option<LeaveOut> {
    let folder = folder(project)?;
    if runtime == CLAUDE {
        // What an earlier start had says nothing of this one, which can end before it says anything.
        SEEN.lock().remove(&folder);
    }
    let (_, row, readable) = standing(store, &folder);
    if !readable {
        return unread("they are not in a form this build knows");
    }
    let host = host_of(runtime);
    let named = |kind: &str| -> Vec<String> {
        let before = format!("{kind}:{host}:");
        let mine = row.except.iter().filter(|extra| can_switch(extra));
        mine.filter_map(|extra| extra.strip_prefix(&before).map(str::to_string))
            .collect()
    };
    let (plugins, servers, skills) = (named("plugin"), named("mcp"), named("skill"));
    if row.base == Base::All {
        let leave = LeaveOut {
            plugins,
            servers: Servers::These(servers),
            skills,
            notes: vec![],
        };
        return (leave != LeaveOut::default()).then_some(leave);
    }
    let mut leave = LeaveOut {
        servers: Servers::AllBut(servers),
        ..LeaveOut::default()
    };
    // A container has an installation of its own, and nothing is left out there; the adapter says so.
    let contained = config.container.is_some();
    let (Some(asked), false) = (host_named(host), contained) else {
        return Some(leave);
    };
    let binary = config.binary.as_deref().unwrap_or(asked.binary());
    let program = agent_runtime::path::spawn_name_for(binary, &config.env);
    let installed = Installed {
        host: asked,
        program: &program,
        env: &config.env,
        args: &config.extra_args,
        cwd: Path::new(&config.cwd),
        limit: LAUNCH_LIST,
    };
    let (has_plugins, has_skills) = both(&installed);
    let mut but = |what: &str, on: Vec<String>, has: Result<Vec<String>, String>| match has {
        Ok(has) => has.into_iter().filter(|one| !on.contains(one)).collect(),
        Err(why) => {
            leave.notes.push(format!(
                "{what} could not be listed ({why}), so none of them was left out of this session."
            ));
            Vec::new()
        }
    };
    let plugins = but("The plugins", plugins, has_plugins);
    let skills = but("Codex's skills", skills, has_skills);
    leave.plugins = plugins.into_iter().filter(|id| !is_guard(id)).collect();
    leave.skills = skills;
    Some(leave)
}

fn host_named(host: &str) -> Option<Host> {
    match host {
        "claude" => Some(Host::Claude),
        "codex" => Some(Host::Codex),
        _ => None,
    }
}

type Listed = Result<Vec<String>, String>;

/// A host's plugins, and for Codex its skills, asked side by side.
fn both(installed: &Installed) -> (Listed, Listed) {
    if installed.host != Host::Codex {
        return (installed.plugins(), Ok(Vec::new()));
    }
    std::thread::scope(|scope| {
        let skills = scope.spawn(|| installed.skills());
        let plugins = installed.plugins();
        let stopped = |_| Err("Tervin's reader stopped".to_string());
        (plugins, skills.join().unwrap_or_else(stopped))
    })
}

/// What Claude Code said it loaded at the last launch in a project, by name. For as long as Tervin
/// is open: what an earlier Tervin saw says little of what is installed now.
static SEEN: Mutex<BTreeMap<String, Seen>> = Mutex::new(BTreeMap::new());

#[derive(Debug, Clone, Default)]
struct Seen {
    plugins: Vec<String>,
    servers: Vec<String>,
}

/// Keep what a session said it loaded. Only Claude Code says it. **Blocking.**
pub fn saw(runtime: &str, project: &Path, said: &SessionMetadata) {
    // No tool at all is a session that has not said anything yet.
    let (CLAUDE, Some(folder), false) = (runtime, folder(project), said.tools.is_empty()) else {
        return;
    };
    let seen = Seen {
        plugins: said.plugins.clone(),
        servers: said.mcp_servers.iter().map(|s| s.name.clone()).collect(),
    };
    SEEN.lock().insert(folder, seen);
}

/// Why a row has no switch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Fixed {
    /// It holds an agent back, or is Tervin's own.
    Kept,
    /// Its name cannot be written in a launch.
    Name,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AgentSwitch {
    pub id: String,
    pub name: String,
    /// The marketplace a plugin is from.
    pub from: Option<String>,
    /// What is asked for at a launch.
    pub on: bool,
    pub fixed: Option<Fixed>,
    /// Whether the last launch had it, where that is known.
    pub seen: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AgentGroup {
    /// `claude`, `codex`, or `tervin` for the servers Tervin hands to every other agent.
    pub host: &'static str,
    /// `plugin`, `mcp` or `skill`.
    pub kind: &'static str,
    pub rows: Vec<AgentSwitch>,
    /// Why the list is not whole.
    pub problem: Option<String>,
}

/// What the agents Tervin starts could have in the project at `root`. Empty with no project.
/// **Blocking**, for as long as a host takes to list what it has.
pub fn listed(store: &Store, root: &Path, profiles: &[AgentProfile]) -> Vec<AgentGroup> {
    let Some(folder) = folder(root) else {
        return Vec::new();
    };
    let (_, row, _) = standing(store, &folder);
    let seen = SEEN.lock().get(&folder).cloned();
    let mut groups = Vec::new();
    for (host, runtime) in [("claude", CLAUDE), ("codex", CODEX)] {
        let installs = installs(profiles, runtime);
        if installs.is_empty() {
            continue;
        }
        let asked: Vec<(Listed, Listed)> = std::thread::scope(|scope| {
            let running: Vec<_> = (installs.iter())
                .map(|(binary, env, args)| {
                    scope.spawn(move || {
                        both(&Installed {
                            host: host_named(host).unwrap_or(Host::Claude),
                            program: &agent_runtime::path::spawn_name_for(binary, env),
                            env,
                            args,
                            cwd: root,
                            limit: HOST_LIST_TIMEOUT,
                        })
                    })
                })
                .collect();
            let stopped = || Err("Tervin's reader stopped".to_string());
            (running.into_iter())
                .map(|one| one.join().unwrap_or_else(|_| (stopped(), stopped())))
                .collect()
        });
        let (plugins, skills): (Vec<Listed>, Vec<Listed>) = asked.into_iter().unzip();
        let servers = (installs.iter())
            .map(|(_, env, args)| match host {
                "claude" => claude_servers(env, root),
                _ => CodexConfig::read(env, args, root)
                    .map(|read| read.servers.into_iter().map(|one| one.name).collect()),
            })
            .collect();
        groups.push(group(&row, host, "plugin", plugins, seen.as_ref()));
        groups.push(group(&row, host, "mcp", servers, seen.as_ref()));
        if host == "codex" {
            groups.push(group(&row, host, "skill", skills, None));
        }
    }
    let (mcp, problem) = McpConfig::load();
    let names = mcp.enabled().map(|(name, _)| name.clone()).collect();
    let mut tervin = group(&row, "tervin", "mcp", vec![Ok(names)], None);
    tervin.problem = problem;
    groups.push(tervin);
    groups.retain(|group| !group.rows.is_empty() || group.problem.is_some());
    groups
}

/// A program, its variables and its arguments.
type Install = (String, Vec<(String, String)>, Vec<String>);

/// The separate installations the profiles of one runtime start, an account each.
fn installs(profiles: &[AgentProfile], runtime: &str) -> Vec<Install> {
    let mut seen = BTreeSet::new();
    (profiles.iter())
        .filter(|profile| profile.runtime_id == runtime)
        .map(|profile| {
            (
                profile.binary.clone(),
                profile.resolved_env(),
                profile.args.clone(),
            )
        })
        .filter(|(binary, env, args)| {
            let of = |name: &str| env.iter().find(|(key, _)| key == name).cloned();
            seen.insert((
                binary.clone(),
                of("CLAUDE_CONFIG_DIR"),
                of("CODEX_HOME"),
                args.clone(),
            ))
        })
        .collect()
}

/// The names of the MCP servers Claude Code has for `root`, in the files its `mcp add` writes. What
/// a plugin or claude.ai brings is in neither.
fn claude_servers(env: &[(String, String)], root: &Path) -> Listed {
    let set = |name: &str| {
        let found = env
            .iter()
            .find(|(key, value)| key == name && !value.is_empty());
        found.map(|(_, value)| PathBuf::from(value))
    };
    let home = set("CLAUDE_CONFIG_DIR").or_else(dirs::home_dir);
    let mut names = Vec::new();
    let read = |path: PathBuf| -> Result<serde_json::Value, String> {
        match std::fs::read(&path) {
            Ok(text) => serde_json::from_slice(&text).ok(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(serde_json::Value::Null),
            Err(_) => None,
        }
        .ok_or_else(|| {
            let path = tervin_core::paths::abbreviate(&path);
            format!("{path} could not be read")
        })
    };
    let mut add = |from: &serde_json::Value| {
        let servers = from["mcpServers"].as_object().into_iter().flatten();
        names.extend(servers.map(|(name, _)| name.clone()));
    };
    if let Some(home) = home {
        let own = read(home.join(".claude.json"))?;
        add(&own);
        add(&own["projects"][&*root.to_string_lossy()]);
    }
    add(&read(root.join(".mcp.json"))?);
    Ok(names)
}

fn group(
    row: &Row,
    host: &'static str,
    kind: &'static str,
    lists: Vec<Listed>,
    seen: Option<&Seen>,
) -> AgentGroup {
    let before = format!("{kind}:{host}:");
    // One that was switched is drawn even where it is gone, or nobody could switch it back.
    let switched = row.except.iter().filter(|extra| can_switch(extra));
    let mut names: BTreeSet<String> = switched
        .filter_map(|extra| extra.strip_prefix(&before).map(str::to_string))
        .collect();
    let mut problem = None;
    for list in lists {
        match list {
            Ok(list) => names.extend(list),
            Err(why) => problem = Some(why),
        }
    }
    let short = |id: &str| match kind {
        "plugin" => id.split('@').next().unwrap_or_default().to_string(),
        _ => id.to_string(),
    };
    let twins = |name: &str| names.iter().filter(|id| short(id) == name).count() > 1;
    let rows = (names.iter())
        .map(|name| {
            let id = format!("{before}{name}");
            let plain = short(name);
            let fixed = if can_switch(&id) {
                None
            } else if is_guard(name) || name == OWN_SERVER {
                Some(Fixed::Kept)
            } else {
                Some(Fixed::Name)
            };
            // Claude Code is given the servers a plain project has, so one it cannot be given is out.
            let out = host == "claude" && kind == "mcp" && row.base == Base::Plain;
            let on = match fixed {
                None => row.is_on(&id),
                Some(Fixed::Kept) => true,
                Some(Fixed::Name) => !out,
            };
            let loaded = seen.map(|seen| match kind {
                "plugin" => seen.plugins.contains(&plain),
                _ => seen.servers.contains(&plain),
            });
            AgentSwitch {
                from: (kind == "plugin")
                    .then(|| name.split_once('@').map(|(_, from)| from.to_string()))
                    .flatten(),
                on,
                fixed,
                // Claude Code says a plugin's name and not its marketplace.
                seen: loaded.filter(|loaded| !loaded || !twins(&plain)),
                name: plain,
                id,
            }
        })
        .collect();
    AgentGroup {
        host,
        kind,
        rows,
        problem,
    }
}

#[cfg(test)]
mod tests {
    use super::super::{set, PREFIX, SINCE};
    use super::*;
    use tervin_core::ThreadId;

    struct Place {
        store: Arc<Store>,
        root: PathBuf,
        dir: tempfile::TempDir,
    }

    impl Place {
        /// A project nobody used before, which is a plain one.
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let store = Arc::new(Store::open(&dir.path().join("workspace.db")).unwrap());
            store.kv_set(SINCE, "now").unwrap();
            let root = dir.path().join("shop");
            std::fs::create_dir_all(root.join(".git")).unwrap();
            let root = root.canonicalize().unwrap();
            Self { store, root, dir }
        }

        fn key(&self) -> String {
            format!("{PREFIX}{}", self.root.display())
        }

        fn row(&self, row: &str) {
            self.store.kv_set(&self.key(), row).unwrap();
        }

        fn switch(&self, extra: &str, on: bool) {
            let folder = folder(&self.root).unwrap();
            let board = tervin_work::Store::open_in_memory().unwrap();
            set(&self.store, &board, &self.root, &folder, extra, on).unwrap();
        }

        /// A launch of a stand-in program that prints `plugins` for a list and answers
        /// `skills/list` as Codex does, and notes each time it is run.
        fn launch(&self, plugins: &str) -> LaunchConfig {
            use std::os::unix::fs::PermissionsExt;
            let program = self.dir.path().join("agent");
            let log = self.dir.path().join("ran");
            let script = format!(
                r#"#!/bin/sh
echo "$PWD $ACCOUNT $*" >> '{}'
case "$*" in
  *app-server*)
    read line
    echo '{{"jsonrpc":"2.0","id":0,"result":{{}}}}'
    read line
    read line
    printf '{{"jsonrpc":"2.0","id":1,"result":{{"data":[{{"cwd":"%s","errors":[],"skills":[{{"name":"mine","scope":"user","enabled":true}},{{"name":"theirs","scope":"repo","enabled":true}},{{"name":"off","scope":"user","enabled":false}},{{"name":"pdf:read","scope":"user","enabled":true}}]}}]}}}}\n' "$PWD"
    cat > /dev/null ;;
  *) echo '{plugins}' ;;
esac
"#,
                log.display()
            );
            std::fs::write(&program, script).unwrap();
            std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
            let mut config = LaunchConfig::new(ThreadId::new(), self.root.to_str().unwrap());
            config.binary = Some(program.display().to_string());
            config.env = vec![
                ("PATH".into(), "/usr/bin:/bin".into()),
                ("ACCOUNT".into(), "work".into()),
            ];
            config
        }

        fn ran(&self) -> String {
            std::fs::read_to_string(self.dir.path().join("ran")).unwrap_or_default()
        }

        fn off(&self, config: &LaunchConfig, runtime: &str) -> Option<LeaveOut> {
            without_now(&self.store, config.clone(), runtime, &self.root).leave_out
        }
    }

    const PLUGINS: &str = r#"[{"id":"orbit@q","version":"1","enabled":true},{"id":"stack@s","version":"1","enabled":true},{"id":"publish-guard@elsewhere","version":"1","enabled":true},{"id":"asleep@q","version":"1","enabled":false}]"#;

    #[tokio::test(flavor = "multi_thread")]
    async fn in_a_plain_project_everything_is_left_out_but_what_was_switched_on() {
        let place = Place::new();
        let config = place.launch(PLUGINS);
        place.switch("plugin:claude:stack@s", true);
        place.switch("mcp:claude:github", true);
        // Another host's, and no business of this one.
        place.switch("mcp:codex:docs", true);
        let asked = without(&place.store, config.clone(), CLAUDE, &place.root).await;
        assert_eq!(
            asked.leave_out,
            Some(LeaveOut {
                plugins: vec!["orbit@q".into()],
                servers: Servers::AllBut(vec!["github".into()]),
                ..LeaveOut::default()
            })
        );
        // The account the agent is started with was asked, where it is started.
        let asked = format!("{} work plugin list --json\n", place.root.display());
        assert_eq!(place.ran(), asked);
        // An agent Tervin hands its servers to has no plugins to ask about.
        let other = place.off(&config, "grok").unwrap();
        assert_eq!(other.servers, Servers::AllBut(vec![]));
        assert_eq!(place.ran(), asked);
    }

    #[test]
    fn codex_goes_without_the_skills_that_are_no_plugins_too() {
        let place = Place::new();
        let config = place.launch(
            r#"{"installed":[{"name":"pdf","marketplaceName":"o","version":"1","enabled":true}]}"#,
        );
        place.switch("skill:codex:theirs", true);
        let leave = place.off(&config, CODEX).unwrap();
        assert_eq!(leave.plugins, ["pdf@o"]);
        assert_eq!(leave.skills, ["mine"]);
        assert!(leave.notes.is_empty(), "{leave:?}");
    }

    #[test]
    fn a_project_used_before_leaves_out_what_was_switched_off_and_asks_nobody() {
        let place = Place::new();
        let config = place.launch(PLUGINS);
        place.row(r#"{"v":1,"base":"all","except":[]}"#);
        assert_eq!(place.off(&config, CLAUDE), None);
        place.switch("plugin:claude:orbit@q", false);
        place.switch("mcp:claude:github", false);
        let leave = place.off(&config, CLAUDE).unwrap();
        assert_eq!(leave.plugins, ["orbit@q"]);
        assert_eq!(leave.servers, Servers::These(vec!["github".into()]));
        assert_eq!(place.off(&config, CODEX), None);
        assert_eq!(place.ran(), "");
    }

    #[test]
    fn what_holds_an_agent_back_is_neither_switched_nor_left_out_by_a_row_that_names_it() {
        let place = Place::new();
        let folder = folder(&place.root).unwrap();
        for extra in [
            "plugin:claude:publish-guard@any",
            "plugin:codex:circuit-breaker@any",
            "plugin:claude:Circuit-Breaker@any",
            "mcp:claude:tervin",
            "mcp:codex:tervin",
            "mcp:tervin:tervin",
            "plugin:claude:no-marketplace",
            "plugin:claude:a b@c",
            "mcp:claude:claude.ai Gmail",
            "mcp:codex:a.b",
            "skill:claude:x",
            "skill:codex:plugin:x",
            "rules",
        ] {
            let board = tervin_work::Store::open_in_memory().unwrap();
            let refused = set(&place.store, &board, &place.root, &folder, extra, false);
            assert_eq!(
                refused.unwrap_err().code,
                "project_extra_unknown",
                "{extra}"
            );
        }
        place.row(
            r#"{"v":1,"base":"all","except":["plugin:claude:publish-guard@m","mcp:claude:tervin"]}"#,
        );
        assert_eq!(place.off(&place.launch(PLUGINS), CLAUDE), None);
    }

    #[test]
    fn a_list_that_cannot_be_read_and_a_row_that_cannot_are_said_in_the_thread() {
        let place = Place::new();
        let leave = place.off(&place.launch("no list"), CLAUDE).unwrap();
        assert!(leave.plugins.is_empty());
        assert!(leave.notes[0].contains("could not be listed"), "{leave:?}");
        place.row("nonsense");
        let leave = place.off(&place.launch(PLUGINS), CLAUDE).unwrap();
        assert!(leave.notes[0].contains("could not be read"), "{leave:?}");
    }

    #[test]
    fn a_row_says_what_is_asked_what_was_seen_and_what_cannot_be_told() {
        let place = Place::new();
        place.row(r#"{"v":1,"base":"all","except":["plugin:claude:orbit@q","mcp:claude:gone"]}"#);
        let (_, row, _) = standing(&place.store, place.root.to_str().unwrap());
        let seen = Seen {
            plugins: vec!["orbit".into(), "twin".into()],
            servers: vec![],
        };
        let list = ["orbit@q", "twin@a", "twin@b", "stack@s", "publish-guard@x"];
        let list = || vec![Ok(list.map(String::from).to_vec())];
        let drawn = |seen: Option<&Seen>| -> Vec<_> {
            let group = group(&row, "claude", "plugin", list(), seen);
            let all = group.rows.into_iter();
            all.map(|r| (r.name, r.from.unwrap(), r.on, r.fixed, r.seen))
                .collect()
        };
        let one =
            |name: &str, from: &str, on, fixed, seen| (name.into(), from.into(), on, fixed, seen);
        assert_eq!(
            drawn(Some(&seen)),
            [
                one("orbit", "q", false, None, Some(true)),
                one("publish-guard", "x", true, Some(Fixed::Kept), Some(false)),
                one("stack", "s", true, None, Some(false)),
                one("twin", "a", true, None, None),
                one("twin", "b", true, None, None),
            ]
        );
        assert!(drawn(None).iter().all(|row| row.4.is_none()));
        // One that is gone can still be switched back.
        let servers = group(&row, "claude", "mcp", vec![Err("no".into())], None);
        assert_eq!(servers.rows[0].name, "gone");
        assert_eq!(servers.problem.as_deref(), Some("no"));
    }

    /// A start that ends before it says anything is no evidence for the one before it.
    #[test]
    fn what_the_last_start_had_is_forgotten_as_the_next_begins() {
        let place = Place::new();
        place.row(r#"{"v":1,"base":"all","except":[]}"#);
        let folder = folder(&place.root).unwrap();
        SEEN.lock().insert(folder.clone(), Seen::default());
        let config = || LaunchConfig::new(tervin_core::ThreadId::new(), "/");
        without_now(&place.store, config(), CODEX, &place.root);
        assert!(SEEN.lock().contains_key(&folder));
        without_now(&place.store, config(), CLAUDE, &place.root);
        assert!(!SEEN.lock().contains_key(&folder));
    }

    /// Claude Code's own file is read where the profile keeps it, and for this project alone.
    #[test]
    fn claude_codes_servers_are_the_accounts_the_projects_and_the_repositorys() {
        let place = Place::new();
        let home = place.dir.path().join("account");
        std::fs::create_dir(&home).unwrap();
        let text = serde_json::json!({
            "mcpServers": { "mine": {} },
            "projects": { place.root.to_str().unwrap(): { "mcpServers": { "here": {} } },
                "/elsewhere": { "mcpServers": { "not": {} } } },
        });
        std::fs::write(home.join(".claude.json"), text.to_string()).unwrap();
        std::fs::write(
            place.root.join(".mcp.json"),
            r#"{"mcpServers":{"shared":{}}}"#,
        )
        .unwrap();
        let env = [("CLAUDE_CONFIG_DIR".to_string(), home.display().to_string())];
        assert_eq!(
            claude_servers(&env, &place.root).unwrap(),
            ["mine", "here", "shared"]
        );
    }

    /// Each place that makes a launch, a relaunch, a resume, a fork, a Task, a Clarify and the
    /// arena's judge, asks what its project has off before it starts anything. One taken back from
    /// a holder is not a launch: its agent read its settings when it was started.
    #[test]
    fn every_launch_is_asked_about_its_projects_switches() {
        fn sources(dir: &Path, into: &mut Vec<PathBuf>) {
            for entry in std::fs::read_dir(dir).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    sources(&path, into);
                } else if path.extension().is_some_and(|e| e == "rs") {
                    into.push(path);
                }
            }
        }
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut files = Vec::new();
        sources(&src, &mut files);
        let mut made = BTreeMap::new();
        for path in files {
            let text = std::fs::read_to_string(&path).unwrap();
            let text = text.split("#[cfg(test)]\nmod ").next().unwrap();
            let count = |what: &str| text.matches(what).count();
            let launches = count("LaunchConfig::new(");
            if launches > 0 {
                let asks = count("agents::without(") + count("agents::without_now(");
                let name = path.strip_prefix(&src).unwrap().display().to_string();
                made.insert(name, (launches, asks));
            }
        }
        let expected = [
            ("clarify.rs", (1, 1)),
            // The composer's, forks and relaunches included, and a resume.
            ("commands.rs", (2, 2)),
            // Taking back.
            ("holds.rs", (1, 0)),
            ("work.rs", (1, 1)),
            ("work/judge.rs", (1, 1)),
        ];
        let expected = expected.map(|(name, counts)| (name.to_string(), counts));
        assert_eq!(made, BTreeMap::from(expected));
    }
}
