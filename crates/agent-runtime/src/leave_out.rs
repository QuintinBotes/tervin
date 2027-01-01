//! What a project has switched off, left out of one launch (#1070).
//!
//! Claude Code is told in the settings file that carries Tervin's hooks, and Codex with `-c`.
//! Neither host's own settings files are written. Claude Code drops a whole settings file for one
//! value it does not take, hooks and all, so what goes in is built here, from names of one shape and
//! from nothing else a person wrote. A name of another shape is said and not written.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};

/// Plugins that hold an agent back. No switch takes one out, whatever marketplace it came from.
pub const GUARDS: [&str; 2] = ["publish-guard", "circuit-breaker"];

/// The name `tervin mcp` goes by in an agent's own configuration.
pub const OWN_SERVER: &str = "tervin";

/// What to leave out. Empty for a project that has everything on.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct LeaveOut {
    /// Each as `name@marketplace`.
    pub plugins: Vec<String>,
    pub servers: Servers,
    /// By name, for Codex. Claude Code has no way to leave out one skill.
    pub skills: Vec<String>,
    /// What the Thread is to be told of it: what could not be left out, and why.
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Servers {
    These(Vec<String>),
    /// A plain project's: one that Tervin cannot name is out too, where the host can do that.
    AllBut(Vec<String>),
}

impl Default for Servers {
    fn default() -> Self {
        Self::These(Vec::new())
    }
}

/// A name both hosts take as it is. Claude Code 2.1.358 allows letters, digits, `-` and `_` in a
/// server's, and a dot or a quote in a `-c` key of Codex's names another key.
pub fn is_plain(name: &str) -> bool {
    (1..=128).contains(&name.len())
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Whether `id` is a `name@marketplace` a launch can leave out.
pub fn is_plugin(id: &str) -> bool {
    id.split_once('@')
        .is_some_and(|(name, market)| is_plain(name) && is_plain(market))
}

/// Whether a plugin is one of [`GUARDS`], by the name before the `@`.
pub fn is_guard(id: &str) -> bool {
    let name = id.split('@').next().unwrap_or_default();
    GUARDS.iter().any(|guard| name.eq_ignore_ascii_case(guard))
}

fn quoted(names: &[&String]) -> String {
    let names: Vec<String> = names.iter().map(|name| format!("`{name}`")).collect();
    names.join(", ")
}

impl LeaveOut {
    /// The plugins to write, and a sentence for those whose name cannot be.
    fn plugins(&self) -> (Vec<&String>, Option<String>) {
        let asked = self.plugins.iter().filter(|id| !is_guard(id));
        let (write, not): (Vec<_>, Vec<_>) = asked.partition(|id| is_plugin(id));
        let said = (!not.is_empty()).then(|| {
            format!(
                "This project has {} off, and a launch cannot name it, so it was not left out.",
                quoted(&not)
            )
        });
        (write, said)
    }

    /// What goes beside the hooks in Claude Code's settings file, and what could not.
    pub(crate) fn claude_settings(
        &self,
        offered: Option<&str>,
    ) -> (Map<String, Value>, Vec<String>) {
        let mut settings = Map::new();
        let (plugins, said) = self.plugins();
        if !plugins.is_empty() {
            let off: Map<String, Value> = (plugins.into_iter())
                .map(|id| (id.clone(), json!(false)))
                .collect();
            settings.insert("enabledPlugins".into(), Value::Object(off));
        }
        let ours = |name: &str| name == OWN_SERVER || offered == Some(name);
        let list = |names: std::collections::BTreeSet<&str>| -> Value {
            (names.into_iter())
                .map(|name| json!({ "serverName": name }))
                .collect()
        };
        match &self.servers {
            Servers::These(names) => {
                let names = names.iter().map(String::as_str);
                let off: std::collections::BTreeSet<&str> =
                    names.filter(|name| is_plain(name) && !ours(name)).collect();
                if !off.is_empty() {
                    settings.insert("deniedMcpServers".into(), list(off));
                }
            }
            Servers::AllBut(names) => {
                let names = names.iter().map(String::as_str);
                let on = names.chain([OWN_SERVER]).chain(offered);
                settings.insert(
                    "allowedMcpServers".into(),
                    list(on.filter(|name| is_plain(name)).collect()),
                );
            }
        }
        (settings, said.into_iter().collect())
    }

    /// Whether the settings file says anything about MCP servers.
    pub(crate) fn names_servers(&self) -> bool {
        self.servers != Servers::default()
    }

    /// Whether a plugin of this name, whatever its marketplace, was written to be left out.
    pub(crate) fn names_plugin(&self, name: &str) -> bool {
        let mut off = self.plugins.iter().filter(|id| !is_guard(id));
        off.any(|id| id.split('@').next() == Some(name))
    }

    /// Whether this launch is to go without the server of this name.
    pub(crate) fn has_off(&self, server: &str, offered: Option<&str>) -> bool {
        if server == OWN_SERVER || offered == Some(server) {
            return false;
        }
        match &self.servers {
            Servers::These(names) => names.iter().any(|name| name == server),
            Servers::AllBut(names) => !names.iter().any(|name| name == server),
        }
    }

    /// Codex's arguments, and what could not be said in one. An error is a launch that would not do
    /// what was asked and is not made.
    pub(crate) fn codex_args(
        &self,
        config: &crate::LaunchConfig,
    ) -> Result<(Vec<String>, Vec<String>), String> {
        let mut args = Vec::new();
        let mut set = |key_and_value: String| args.extend(["-c".to_string(), key_and_value]);
        let (plugins, said) = self.plugins();
        let mut said: Vec<String> = said.into_iter().collect();
        for id in plugins {
            set(format!("plugins.{id}.enabled=false"));
        }
        let offered = config.offered_mcp.as_ref().map(|s| s.name.as_str());
        let own = CodexConfig::read(&config.env, &config.extra_args, Path::new(&config.cwd))?;
        let (off, not): (Vec<_>, Vec<_>) = (own.servers.iter())
            .filter(|server| self.has_off(&server.name, offered))
            .partition(|server| is_plain(&server.name));
        for server in off {
            let name = &server.name;
            set(format!("mcp_servers.{name}.enabled=false"));
            // Codex reads a project's file only once the person trusts it, and refuses to start for
            // a server that has nothing but `enabled`. Never used, since the server is off.
            if server.may_be_unread {
                set(match server.remote {
                    true => format!("mcp_servers.{name}.url=\"http://localhost\""),
                    false => format!("mcp_servers.{name}.command=\"off\""),
                });
            }
        }
        if !not.is_empty() {
            let names: Vec<&String> = not.iter().map(|server| &server.name).collect();
            said.push(format!(
                "This project has the MCP server {} off, and a launch cannot name it, so it was not \
                 left out.",
                quoted(&names)
            ));
        }
        if !self.skills.is_empty() {
            if config
                .extra_args
                .iter()
                .any(|arg| arg.contains("skills.config"))
            {
                return Err(
                    "this project has skills switched off, and the profile's own arguments set \
                     skills.config, which Codex takes once. Take it out of the profile, or switch \
                     the skills on"
                        .into(),
                );
            }
            // The whole list is replaced, so the person's own entries go with it.
            let mut list = own.skills;
            list.extend(self.skills.iter().map(|name| skill_off(name)));
            set(format!("skills.config={}", toml::Value::Array(list)));
        }
        Ok((args, said))
    }
}

fn skill_off(name: &str) -> toml::Value {
    let entry = [
        ("name".to_string(), toml::Value::String(name.to_string())),
        ("enabled".to_string(), toml::Value::Boolean(false)),
    ];
    toml::Value::Table(entry.into_iter().collect())
}

/// A server in one of the files Codex reads.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CodexServer {
    pub name: String,
    remote: bool,
    /// Only in a project's file.
    may_be_unread: bool,
}

/// What Codex's own files say that a switch has to go with.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct CodexConfig {
    pub servers: Vec<CodexServer>,
    skills: Vec<toml::Value>,
}

/// The value a launch with `env` has for `name`: its own, or what Tervin was started with.
fn variable(env: &[(String, String)], name: &str) -> Option<PathBuf> {
    match env.iter().rev().find(|(key, _)| key == name) {
        // Empty is removed, see [`crate::runtime::apply_env`].
        Some((_, value)) => Some(value.into()),
        None => std::env::var_os(name).map(PathBuf::from),
    }
    .filter(|value| !value.as_os_str().is_empty())
}

impl CodexConfig {
    /// Read for a launch with `env` and `args` in `cwd`: the profile's own `CODEX_HOME` and
    /// arguments, then each `.codex/config.toml` from `cwd` up to the repository it is in.
    pub fn read(env: &[(String, String)], args: &[String], cwd: &Path) -> Result<Self, String> {
        let home = || {
            Some(
                variable(env, "HOME")
                    .or_else(dirs::home_dir)?
                    .join(".codex"),
            )
        };
        let own = variable(env, "CODEX_HOME").or_else(home);
        let own = own.map(|dir| cwd.join(dir).join("config.toml"));
        let mut read = Self::default();
        if let Some(path) = &own {
            match std::fs::read_to_string(path) {
                Ok(text) => {
                    let table: toml::Table = toml::from_str(&text).map_err(|_| {
                        format!(
                            "{} is not TOML Tervin can read, so nothing in it can be left out",
                            tervin_core::paths::abbreviate(path)
                        )
                    })?;
                    read.add(&table, false);
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => {
                    return Err(format!(
                        "{} could not be read ({e}), so nothing in it can be left out",
                        tervin_core::paths::abbreviate(path)
                    ))
                }
            }
        }
        // Before a project's files: a server defined here is there whether those are read or not, and
        // a second transport for it is one Codex refuses to start with.
        for arg in args {
            let Some((_, rest)) = arg.split_once("mcp_servers.") else {
                continue;
            };
            let name = rest.split(['.', '=']).next().unwrap_or_default();
            if is_plain(name) && !read.servers.iter().any(|known| known.name == name) {
                read.servers.push(CodexServer {
                    name: name.into(),
                    remote: false,
                    may_be_unread: false,
                });
            }
        }
        let root = cwd.ancestors().position(|dir| dir.join(".git").exists());
        for dir in cwd.ancestors().take(root.unwrap_or(0) + 1) {
            let path = dir.join(".codex/config.toml");
            if Some(&path) == own.as_ref() {
                continue;
            }
            // One that is broken is for Codex to refuse, where it reads it at all.
            let text = std::fs::read_to_string(path).unwrap_or_default();
            read.add(&toml::from_str(&text).unwrap_or_default(), true);
        }
        Ok(read)
    }

    fn add(&mut self, table: &toml::Table, project: bool) {
        let servers = table.get("mcp_servers").and_then(toml::Value::as_table);
        for (name, server) in servers.into_iter().flatten() {
            if !self.servers.iter().any(|known| known.name == *name) {
                self.servers.push(CodexServer {
                    name: name.clone(),
                    remote: server.get("url").is_some(),
                    may_be_unread: project,
                });
            }
        }
        let skills = table.get("skills").and_then(|skills| skills.get("config"));
        let skills = skills.and_then(toml::Value::as_array).into_iter().flatten();
        // A project's file may be one Codex does not trust, and then it may only narrow.
        let keeps = |entry: &&toml::Value| {
            !project || entry.get("enabled").and_then(toml::Value::as_bool) == Some(false)
        };
        self.skills.extend(skills.filter(keeps).cloned());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{mcp::OfferedServer, LaunchConfig};
    use tervin_core::ThreadId;

    fn names(names: &[&str]) -> Vec<String> {
        names.iter().map(|name| name.to_string()).collect()
    }

    fn claude(leave: &LeaveOut, offered: Option<&str>) -> String {
        Value::Object(leave.claude_settings(offered).0).to_string()
    }

    #[test]
    fn what_off_means_for_claude_code_byte_for_byte() {
        let some = LeaveOut {
            plugins: names(&["orbit@quintin", "stack@my-stack"]),
            servers: Servers::These(names(&["github", "linear"])),
            ..LeaveOut::default()
        };
        assert_eq!(
            claude(&some, None),
            r#"{"deniedMcpServers":[{"serverName":"github"},{"serverName":"linear"}],"enabledPlugins":{"orbit@quintin":false,"stack@my-stack":false}}"#
        );
        // A plain project names what it has, so a server Tervin cannot name is out too.
        let plain = LeaveOut {
            servers: Servers::AllBut(names(&["github"])),
            ..LeaveOut::default()
        };
        assert_eq!(
            claude(&plain, Some("proofmesh")),
            r#"{"allowedMcpServers":[{"serverName":"github"},{"serverName":"proofmesh"},{"serverName":"tervin"}]}"#
        );
        assert_eq!(claude(&LeaveOut::default(), None), "{}");
    }

    #[test]
    fn a_guard_and_tervins_own_servers_are_never_left_out() {
        let leave = LeaveOut {
            plugins: names(&[
                "publish-guard@any",
                "circuit-breaker@other",
                "Publish-Guard@any",
            ]),
            servers: Servers::These(names(&["tervin", "proofmesh"])),
            ..LeaveOut::default()
        };
        assert_eq!(claude(&leave, Some("proofmesh")), "{}");
        let dir = tempfile::tempdir().unwrap();
        let mut config = codex(&dir, "[mcp_servers.tervin]\ncommand=\"t\"\n");
        config.offered_mcp = OfferedServer::new("proofmesh", "/p", vec![]);
        assert_eq!(leave.codex_args(&config).unwrap(), (vec![], vec![]));
    }

    #[test]
    fn a_name_a_host_would_refuse_is_said_and_never_written() {
        // Claude Code drops the whole file for one of these, Tervin's hooks with it.
        let leave = LeaveOut {
            plugins: names(&["a b@m", "x\"@m", "no-marketplace", "a@b@c"]),
            servers: Servers::These(names(&["claude.ai Gmail", "plugin:orbit:orbit", ""])),
            ..LeaveOut::default()
        };
        let (settings, said) = leave.claude_settings(None);
        assert!(settings.is_empty(), "{settings:?}");
        assert!(said[0].contains("`a b@m`"), "{said:?}");
        let plain = LeaveOut {
            servers: Servers::AllBut(names(&["claude.ai Gmail"])),
            ..LeaveOut::default()
        };
        assert_eq!(
            claude(&plain, None),
            r#"{"allowedMcpServers":[{"serverName":"tervin"}]}"#
        );
    }

    /// A launch whose profile has a `CODEX_HOME` of its own holding `text`.
    fn codex(dir: &tempfile::TempDir, text: &str) -> LaunchConfig {
        let home = dir.path().join("home");
        std::fs::create_dir_all(&home).unwrap();
        std::fs::write(home.join("config.toml"), text).unwrap();
        let cwd = dir.path().join("repo/src");
        std::fs::create_dir_all(&cwd).unwrap();
        std::fs::create_dir_all(dir.path().join("repo/.git")).unwrap();
        let mut config = LaunchConfig::new(ThreadId::new(), cwd.to_str().unwrap());
        config.env = vec![("CODEX_HOME".into(), home.to_str().unwrap().into())];
        config
    }

    #[test]
    fn what_off_means_for_codex_byte_for_byte() {
        let dir = tempfile::tempdir().unwrap();
        let config = codex(
            &dir,
            r#"
                [mcp_servers.docs]
                command = "docs"
                [mcp_servers.web]
                url = "https://w.example"
                [mcp_servers."odd.name"]
                command = "odd"
                [[skills.config]]
                path = "/mine/SKILL.md"
                enabled = false
            "#,
        );
        let some = LeaveOut {
            plugins: names(&["pdf@openai"]),
            // One that is not there would stop Codex from starting.
            servers: Servers::These(names(&["docs", "gone"])),
            skills: names(&["a \"b\""]),
            notes: vec![],
        };
        let (args, said) = some.codex_args(&config).unwrap();
        assert_eq!(
            args,
            [
                "-c",
                "plugins.pdf@openai.enabled=false",
                "-c",
                "mcp_servers.docs.enabled=false",
                "-c",
                r#"skills.config=[{ enabled = false, path = "/mine/SKILL.md" }, { enabled = false, name = 'a "b"' }]"#,
            ]
        );
        assert!(said.is_empty());

        let plain = LeaveOut {
            servers: Servers::AllBut(names(&["docs"])),
            ..LeaveOut::default()
        };
        let (args, said) = plain.codex_args(&config).unwrap();
        assert_eq!(args, ["-c", "mcp_servers.web.enabled=false"]);
        assert!(said[0].contains("`odd.name`"), "{said:?}");
    }

    #[test]
    fn a_server_only_a_projects_file_has_is_left_out_whether_or_not_codex_reads_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let config = codex(&dir, "[mcp_servers.docs]\ncommand = \"docs\"\n");
        let own = dir.path().join("repo/.codex");
        std::fs::create_dir_all(&own).unwrap();
        std::fs::write(
            own.join("config.toml"),
            "[mcp_servers.docs]\nurl=\"u\"\n[mcp_servers.there]\nurl=\"https://t.example\"\n\
             [mcp_servers.here]\ncommand=\"h\"\n\
             [[skills.config]]\nname=\"theirs\"\nenabled=true\n",
        )
        .unwrap();
        let plain = LeaveOut {
            servers: Servers::AllBut(vec![]),
            skills: names(&["b"]),
            ..LeaveOut::default()
        };
        let (args, _) = plain.codex_args(&config).unwrap();
        let args: Vec<&String> = args.iter().filter(|arg| *arg != "-c").collect();
        assert_eq!(
            args,
            [
                "mcp_servers.docs.enabled=false",
                "mcp_servers.here.enabled=false",
                "mcp_servers.here.command=\"off\"",
                "mcp_servers.there.enabled=false",
                "mcp_servers.there.url=\"http://localhost\"",
                "skills.config=[{ enabled = false, name = \"b\" }]",
            ]
        );
    }

    /// A second transport for it is one Codex refuses to start with.
    #[test]
    fn a_server_the_profiles_arguments_define_is_left_out_as_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = codex(&dir, "");
        config.extra_args = names(&["-c", "mcp_servers.mine.command=\"m\""]);
        let own = dir.path().join("repo/.codex");
        std::fs::create_dir_all(&own).unwrap();
        std::fs::write(own.join("config.toml"), "[mcp_servers.mine]\nurl=\"u\"\n").unwrap();
        let plain = LeaveOut {
            servers: Servers::AllBut(vec![]),
            ..LeaveOut::default()
        };
        let (args, _) = plain.codex_args(&config).unwrap();
        assert_eq!(args, ["-c", "mcp_servers.mine.enabled=false"]);
    }

    #[test]
    fn a_launch_that_would_lose_the_persons_own_codex_settings_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let leave = LeaveOut {
            skills: names(&["b"]),
            ..LeaveOut::default()
        };
        assert!(leave.codex_args(&codex(&dir, "not toml at all [")).is_err());
        let mut config = codex(&dir, "");
        config.extra_args = names(&["-c", "skills.config=[]"]);
        assert!(leave.codex_args(&config).is_err());
    }
}
