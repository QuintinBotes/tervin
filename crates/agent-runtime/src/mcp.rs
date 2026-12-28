//! MCP servers Tervin supplies to agents.
//!
//! ## Why only ACP gets `mcp.json`
//!
//! Under ACP the *client* supplies MCP servers: `session/new` takes them as a
//! parameter, and an agent has no user config of its own to read. So without this,
//! an ACP agent running in Tervin has no MCP at all — which would make Tervin the
//! worst host for exactly the agents it integrates with most deeply.
//!
//! Claude Code is the opposite case: it reads its own configuration and, on this
//! machine, already had sixty servers connected. Tervin deliberately does **not**
//! forward these to it. Silently adding servers to a runtime that has its own would
//! change the tools available to an agent without the user asking, and "why is this
//! server here" would have no answer anywhere in either product. An [`OfferedServer`]
//! is a choice the person made for this launch alone.
//!
//! ## The file format is not Tervin's own
//!
//! `mcp.json` in Tervin's config directory uses the same `mcpServers` object every client
//! uses, so an existing configuration can be pasted in unchanged. Inventing a
//! Tervin-shaped format would mean every user hand-translating something they
//! already have.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// One stdio MCP server a person chose to give one launch (#339). Passed on the command line or
/// in the ACP session, and never written to the agent's own configuration.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OfferedServer {
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
}

impl OfferedServer {
    pub fn new(
        name: impl Into<String>,
        command: impl Into<String>,
        args: Vec<String>,
    ) -> Option<Self> {
        let name = name.into();
        let command = command.into();
        // A dot would select another Codex key, and a profile's PATH could select another program.
        if !crate::runtime::is_launch_token(&name) || !Path::new(&command).is_absolute() {
            return None;
        }
        Some(Self {
            name,
            command,
            args,
        })
    }

    pub fn claude_args(&self) -> Vec<String> {
        let config = json!({
            "mcpServers": {
                (&self.name): { "type": "stdio", "command": self.command, "args": self.args }
            }
        });
        vec!["--mcp-config".into(), config.to_string()]
    }

    #[allow(
        clippy::expect_used,
        reason = "a string and a list of strings always serialise to JSON in memory"
    )]
    pub fn codex_args(&self) -> Vec<String> {
        // Codex reads TOML, where JSON strings and string arrays have the same meaning.
        let command = serde_json::to_string(&self.command).expect("a JSON string");
        let args = serde_json::to_string(&self.args).expect("a JSON string array");
        vec![
            "-c".into(),
            format!("mcp_servers.{}.command={command}", self.name),
            "-c".into(),
            format!("mcp_servers.{}.args={args}", self.name),
        ]
    }

    pub fn acp_entry(&self) -> Value {
        json!({ "name": self.name, "command": self.command, "args": self.args, "env": [] })
    }
}

/// The preview needs to preserve word boundaries even inside a quoted path.
pub(crate) fn shell_join(args: &[String]) -> String {
    args.iter()
        .map(|arg| {
            if !arg.is_empty()
                && arg
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_./=-".contains(&b))
            {
                arg.clone()
            } else {
                format!("'{}'", arg.replace('\'', "'\\''"))
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// One MCP server, as every client spells it.
///
/// Either a program the agent starts (stdio) or a server it reaches over streamable HTTP
/// (`"type": "http"` with a `url`), or over the older HTTP+SSE transport (`"sse"`). One struct
/// rather than an enum so a stdio entry reads and writes exactly as it did before HTTP existed;
/// [`McpServer::check`] is what keeps the two shapes apart.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct McpServer {
    /// `"http"` for a server reached over HTTP, `"sse"` for one that speaks the transport of
    /// 2024-11-05; absent or `"stdio"` for a program.
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub transport: Option<String>,
    /// Executable to run, for a stdio server.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub command: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub env: BTreeMap<String, String>,
    /// Variables a stdio server is given by name, read when a session starts (042 T016), so a
    /// token stays out of this file. Other clients ignore the key.
    #[serde(default, rename = "envFrom", skip_serializing_if = "Vec::is_empty")]
    pub env_from: Vec<String>,
    /// Where an HTTP server answers: https anywhere, or http on this machine only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// Extra request headers for an HTTP server. Never `Authorization`: see below.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub headers: BTreeMap<String, String>,
    /// The environment variable holding an HTTP server's bearer token, read when a
    /// session starts. The name is in the file and the token never is.
    #[serde(
        default,
        rename = "bearerTokenEnv",
        skip_serializing_if = "Option::is_none"
    )]
    pub bearer_token_env: Option<String>,
    /// Set to skip this server without deleting its configuration.
    #[serde(default)]
    pub disabled: bool,
}

impl McpServer {
    /// Reached over HTTP. A `url` with no `type` and no `command` counts, as it does in
    /// Codex's configuration; an untyped entry with a `command` stays the stdio server it
    /// was before `url` meant anything here.
    pub fn is_http(&self) -> bool {
        self.transport.as_deref() == Some("http")
            || (self.transport.is_none() && self.url.is_some() && self.command.is_empty())
    }

    /// Reached over HTTP the way the protocol did it before streamable HTTP (#1018).
    pub fn is_older(&self) -> bool {
        self.transport.as_deref() == Some("sse")
    }

    /// Reached at a `url`, either way.
    pub fn is_remote(&self) -> bool {
        self.is_http() || self.is_older()
    }

    /// Why this entry cannot be used, if it cannot.
    pub fn check(&self) -> Result<(), String> {
        match self.transport.as_deref() {
            None | Some("stdio" | "http" | "sse") => {}
            Some(other) => {
                return Err(format!(
                    "type `{other}` is not one Tervin passes on; use `stdio`, `http` or `sse`"
                ))
            }
        }
        if !self.is_remote() {
            // Other keys are ignored, as they were before HTTP existed: refusing them would
            // turn a file that worked into one that starts no server at all.
            if self.command.is_empty() {
                return Err("a stdio server needs a `command`".into());
            }
            // Not quoted: a token pasted here would be repeated on the Thread. And macOS's
            // `getenv("A=b")` answers with `A`'s value.
            if !self.env_from.iter().all(|name| is_variable_name(name)) {
                return Err("`envFrom` holds something that is not a variable's name".into());
            }
            return Ok(());
        }
        if !self.command.is_empty()
            || !self.args.is_empty()
            || !self.env.is_empty()
            || !self.env_from.is_empty()
        {
            return Err("`command`, `args`, `env` and `envFrom` belong to a stdio server".into());
        }
        let url = self.url.as_deref().unwrap_or_default();
        let parsed = reqwest::Url::parse(url).map_err(|e| format!("`url` is not a URL: {e}"))?;
        // A token in the URL would be a token in the file, which `bearerTokenEnv` exists
        // to prevent.
        if !parsed.username().is_empty() || parsed.password().is_some() {
            return Err("`url` carries a user name or password; use `bearerTokenEnv`".into());
        }
        match parsed.scheme() {
            "https" => {}
            // Plain http would send the token readable to every hop on the way to another
            // machine, so it is kept to this one.
            "http" if is_loopback(parsed.host_str().unwrap_or_default()) => {}
            "http" => {
                return Err(
                    "`url` is plain http to another machine; use https, or http to \
                     localhost"
                        .into(),
                )
            }
            other => return Err(format!("`url` scheme `{other}` is not http or https")),
        }
        if self
            .headers
            .keys()
            .any(|h| h.eq_ignore_ascii_case("authorization"))
        {
            return Err(
                "`headers` holds an Authorization value, which puts a token in this file; \
                 name its environment variable in `bearerTokenEnv` instead"
                    .into(),
            );
        }
        if self.bearer_token_env.as_deref() == Some("") {
            return Err("`bearerTokenEnv` is empty; name a variable or leave it out".into());
        }
        if !self
            .bearer_token_env
            .as_deref()
            .is_none_or(is_variable_name)
        {
            return Err("`bearerTokenEnv` is not a variable's name".into());
        }
        Ok(())
    }

    /// The URL as it was checked. Sent rather than the text in the file, because a
    /// spelling such as `http://localhost\x` is `localhost` to the parser that checked it
    /// and another host to some HTTP clients.
    pub fn checked_url(&self) -> Option<String> {
        Some(reqwest::Url::parse(self.url.as_deref()?).ok()?.to_string())
    }

    /// Only the origin, for a surface that is not the agent: a path or query can hold a key.
    fn shown_url(&self) -> Option<String> {
        Some(
            reqwest::Url::parse(self.url.as_deref()?)
                .ok()?
                .origin()
                .ascii_serialization(),
        )
    }
}

/// A shell variable's name: a letter or `_`, then letters, digits and `_`.
pub fn is_variable_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// `localhost` or a loopback address, by the whole name a parsed URL reports.
pub fn is_loopback(host: &str) -> bool {
    use std::net::IpAddr;
    let name = host.strip_suffix('.').unwrap_or(host);
    name.eq_ignore_ascii_case("localhost")
        || match host.trim_start_matches('[').trim_end_matches(']').parse() {
            Ok(IpAddr::V4(ip)) => ip.is_loopback(),
            Ok(IpAddr::V6(ip)) => {
                ip.is_loopback() || ip.to_ipv4_mapped().is_some_and(|v4| v4.is_loopback())
            }
            Err(_) => false,
        }
}

/// What an agent can be handed, from its own `initialize` answer and where it runs.
#[derive(Debug, Clone, Copy, Default)]
pub struct Takes {
    /// `mcpCapabilities.http`.
    pub http: bool,
    /// `mcpCapabilities.sse`.
    pub sse: bool,
    /// In a container, where `127.0.0.1` is the container and no door can be reached.
    pub contained: bool,
}

/// A server a door is asked for.
pub struct DoorAsk {
    /// As it was checked.
    pub url: String,
    /// `mcp.json` says it speaks the older transport.
    pub older: bool,
    /// The person holds a sign-in for it. Otherwise only `headers` are sent.
    pub signed_in: bool,
    /// What `mcp.json` gives it, a token read from a variable among them.
    pub headers: Vec<(String, String)>,
}

/// An address on this machine that stands in for one server, for one session.
pub struct Door {
    pub url: String,
    /// What the agent presents there, which is nothing anywhere else.
    pub stand_in: String,
    /// Dropped to close it.
    pub open: Box<dyn std::any::Any + Send + Sync>,
}

/// Whoever stands between an agent and a server it cannot be sent to directly (#1018): one the
/// person signed in to, whose token no agent is given, or one of the older kind.
pub trait McpDoors: Send + Sync {
    /// Whether the person has signed in to `url`, asked of what is written down and not of the
    /// Keychain. Still true for a sign-in that was refused since, which [`Self::open`] says.
    fn signed_in(&self, url: &str) -> bool;
    /// Called on a thread that may block, inside a Tokio runtime.
    fn open(&self, ask: DoorAsk) -> Result<Door, String>;
}

/// What a session is started with.
#[derive(Default)]
pub struct Handed {
    /// The `mcpServers` parameter for `session/new`.
    pub servers: Value,
    /// A sentence for each server that is not in it, or is there without something.
    pub left_out: Vec<String>,
    /// Kept for as long as the agent runs.
    pub doors: Vec<Box<dyn std::any::Any + Send + Sync>>,
}

/// The on-disk set.
///
/// `PartialEq` so a reload can tell a file that now says something different from a
/// file that was merely written to.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct McpConfig {
    #[serde(default, rename = "mcpServers")]
    pub servers: BTreeMap<String, McpServer>,
}

impl McpConfig {
    /// `mcp.json` in Tervin's config directory.
    ///
    /// The location differs by platform — `~/Library/Application Support/tervin` on
    /// macOS, `~/.config/tervin` on Linux — so it is resolved rather than written down.
    pub fn path() -> PathBuf {
        tervin_core::paths::config_dir().join("mcp.json")
    }

    /// Load the configuration, reporting a parse failure rather than hiding it.
    ///
    /// A malformed file returns an empty set *and* a message. Silently treating a
    /// typo as "no servers" would look identical to working configuration that
    /// simply did nothing.
    pub fn load() -> (Self, Option<String>) {
        let path = Self::path();
        match Self::read(&path) {
            Ok(config) => (config, None),
            // No file yet is not a fault: the first run writes the example.
            Err(_) if path.symlink_metadata().is_err() => (Self::default(), None),
            Err(e) => (Self::default(), Some(e)),
        }
    }

    /// Read and parse one `mcp.json`, with no fallback.
    ///
    /// Separate from [`Self::load`] for the same reason as
    /// [`crate::ProfileConfig::read`]: a caller that already has a working value needs
    /// the error rather than a substitute.
    ///
    /// The message says what a broken file costs, because for this file the cost is not
    /// obvious. Every ACP session reads `mcp.json` when it starts, so a file that stops
    /// parsing does not disturb a session already running and does silently remove every
    /// tool from the next one.
    pub fn read(path: &Path) -> Result<Self, String> {
        let text = std::fs::read_to_string(path)
            .map_err(|e| format!("{} could not be read: {e}", path.display()))?;
        let config = serde_json::from_str::<Self>(&text).map_err(|e| {
            // A type error quotes the value it met, and that value may be a token pasted in
            // the wrong place. This message reaches the Thread and `tervin ctl capabilities`.
            let why = if e.classify() == serde_json::error::Category::Data {
                format!(
                    "a value has the wrong type or a field is missing at line {}, column {}",
                    e.line(),
                    e.column()
                )
            } else {
                e.to_string()
            };
            format!(
                "{} could not be parsed: {why}. A new agent session starts with no MCP \
                 servers until it does.",
                path.display()
            )
        })?;
        config.check().map_err(|e| {
            format!(
                "{}: {e}. A new agent session starts with no MCP servers until it is fixed.",
                path.display()
            )
        })?;
        Ok(config)
    }

    /// The first entry that cannot be used, named.
    pub fn check(&self) -> Result<(), String> {
        for (name, server) in &self.servers {
            server
                .check()
                .map_err(|e| format!("server `{name}`: {e}"))?;
        }
        Ok(())
    }

    /// Servers that should actually be started.
    pub fn enabled(&self) -> impl Iterator<Item = (&String, &McpServer)> {
        self.servers.iter().filter(|(_, s)| !s.disabled)
    }

    /// The `mcpServers` parameter for `session/new`, and a sentence for each server left
    /// out of it.
    ///
    /// ACP wants an array with the name inline, while the config file uses an object map.
    ///
    /// `var` reads one environment variable. A bearer token is read here, as the session starts, and goes
    /// only into this value, which only the agent receives. A server whose variable is
    /// unset is left out rather than sent without its token. A server the person signed in to,
    /// and one of the older kind for an agent that does not speak it, goes through a door.
    pub fn to_acp(
        &self,
        takes: Takes,
        var: impl Fn(&str) -> Option<String>,
        doors: Option<&dyn McpDoors>,
    ) -> Handed {
        let mut servers = Vec::new();
        let mut left_out = Vec::new();
        let mut open = Vec::new();
        for (name, server) in self.enabled() {
            if !server.is_remote() {
                let mut env = server.env.clone();
                for variable in &server.env_from {
                    match var(variable) {
                        Some(value) => {
                            env.insert(variable.clone(), value);
                        }
                        // Started anyway: the server may not need it for every tool. A value
                        // `env` also gives is taken out, or a stale token would go unsaid.
                        None => {
                            env.remove(variable);
                            left_out.push(format!(
                                "MCP server `{name}` was started without `{variable}`: Tervin \
                                 could not read it from its environment or your login shell."
                            ));
                        }
                    }
                }
                servers.push(json!({
                    "name": name,
                    "command": server.command,
                    "args": server.args,
                    // ACP spells environment as a list of name/value pairs.
                    "env": env
                        .iter()
                        .map(|(k, v)| json!({ "name": k, "value": v }))
                        .collect::<Vec<_>>(),
                }));
                continue;
            }
            let url = server.checked_url().unwrap_or_default();
            // A token variable is the person's own way in, so a sign-in is not used beside it.
            let signed_in =
                server.bearer_token_env.is_none() && doors.is_some_and(|d| d.signed_in(&url));
            let spoken = if server.is_older() {
                takes.sse
            } else {
                takes.http
            };
            let direct = spoken && !signed_in;
            // A door speaks streamable HTTP to the agent, whatever is behind it.
            if !direct && !takes.http {
                left_out.push(format!(
                    "MCP server `{name}` was not passed on: it is reached over HTTP, and this \
                     agent does not declare HTTP MCP support."
                ));
                continue;
            }
            let mut headers: Vec<Value> = server
                .headers
                .iter()
                .map(|(k, v)| json!({ "name": k, "value": v }))
                .collect();
            if let Some(variable) = &server.bearer_token_env {
                // A space or control character would make a malformed header, and an
                // agent's HTTP error then quotes the token back into the Thread.
                let usable = |t: &String| !t.is_empty() && t.bytes().all(|b| b.is_ascii_graphic());
                match var(variable).filter(usable) {
                    Some(token) => headers.push(
                        json!({ "name": "Authorization", "value": format!("Bearer {token}") }),
                    ),
                    None => {
                        left_out.push(format!(
                            "MCP server `{name}` was not passed on: its token variable \
                             `{variable}` could not be read from Tervin's environment or your \
                             login shell, or holds a space or control character, and the \
                             server is not called without it."
                        ));
                        continue;
                    }
                }
            }
            if direct {
                servers.push(json!({
                    "type": if server.is_older() { "sse" } else { "http" },
                    "name": name,
                    "url": url,
                    "headers": headers,
                }));
                continue;
            }
            let pair = |header: &Value| {
                let text = |key: &str| header[key].as_str().unwrap_or_default().to_string();
                (text("name"), text("value"))
            };
            let door = match doors {
                _ if takes.contained => Err("Tervin passes it on at an address on this Mac, \
                    which an agent in a container cannot reach."
                    .to_string()),
                None => Err("this agent does not declare support for the older SSE kind.".into()),
                Some(doors) => doors.open(DoorAsk {
                    url,
                    older: server.is_older(),
                    signed_in,
                    headers: headers.iter().map(pair).collect(),
                }),
            };
            match door {
                Ok(door) => {
                    let bearer = format!("Bearer {}", door.stand_in);
                    servers.push(json!({
                        "type": "http",
                        "name": name,
                        "url": door.url,
                        "headers": [{ "name": "Authorization", "value": bearer }],
                    }));
                    open.push(door.open);
                }
                Err(why) => {
                    left_out.push(format!("MCP server `{name}` was not passed on: {why}"));
                }
            }
        }
        Handed {
            servers: Value::Array(servers),
            left_out,
            doors: open,
        }
    }

    /// Every configured server as an agent may see it through `tervin ctl capabilities`:
    /// what a person configured, with no value that could be a secret. A stdio entry is
    /// its name, because its `args` and `env` routinely hold a key; an http entry adds the
    /// URL without its query, the header names and the token variable's name.
    pub fn describe(&self) -> Vec<Value> {
        self.servers
            .iter()
            .map(|(name, server)| {
                if server.is_remote() {
                    json!({
                        "name": name,
                        "transport": if server.is_older() { "sse" } else { "http" },
                        "url": server.shown_url(),
                        "header_names": server.headers.keys().collect::<Vec<_>>(),
                        "bearer_token_env": server.bearer_token_env,
                        "disabled": server.disabled,
                    })
                } else {
                    json!({ "name": name, "transport": "stdio", "disabled": server.disabled })
                }
            })
            .collect()
    }

    /// What was declared, for the Bridge panel.
    ///
    /// The status says "declared" and says why: ACP has no way to report whether a
    /// server actually connected, so anything more definite would be invented.
    pub fn declared_states(&self) -> Vec<crate::runtime::McpServerState> {
        self.enabled()
            .map(|(name, _)| crate::runtime::McpServerState::declared(name))
            .collect()
    }

    /// A starter file, written on first run so there is something to edit.
    pub fn example() -> &'static str {
        r#"{
  "//": "MCP servers Tervin passes to agents that speak the Agent Client Protocol.",
  "//1": "This is the same `mcpServers` format every MCP client uses, so an existing",
  "//2": "configuration can be pasted in unchanged.",
  "//3": "",
  "//4": "These are NOT passed to Claude Code, which reads its own configuration:",
  "//5": "adding servers it did not ask for would change an agent's tools silently.",
  "//6": "",
  "//7": "A server reached over HTTP: {\"type\": \"http\", \"url\": \"https://...\",",
  "//8": "\"bearerTokenEnv\": \"NAME\"}. The token is read from NAME as a session starts",
  "//9": "and is never written here. Plain http is taken for localhost only.",
  "//10": "\"type\": \"sse\" is the older kind. A server with a sign-in needs no token here:",
  "//11": "sign in under Settings, Agents, MCP servers for ACP agents.",
  "mcpServers": {}
}
"#
    }

    /// Write the starter file, readable only by its owner.
    ///
    /// Owner-only because of what the user is invited to put in it: every server
    /// entry takes an `env` block, and that is where a server's API token goes. The
    /// file is created empty, but the permissions have to be right before the user
    /// edits it rather than after.
    pub fn write_example(path: &std::path::Path) -> std::io::Result<()> {
        tervin_core::paths::write_private(path, Self::example())
    }
}

/// The names Proofmesh's MCP server is reached under: the one Tervin offers a launch (#339), and
/// the one Claude Code gives the Proofmesh plugin's server.
const PROOFMESH_SERVERS: [&str; 2] = ["proofmesh", "plugin_proofmesh_proofmesh"];

const VERDICT: &str = "Proofmesh verdict: ";
const RECIPE: &str = "Proofmesh verification recipe: ";

/// The tool a runtime's name for a call names, where the call went to Proofmesh's server:
/// Claude Code's `mcp__<server>__<tool>`, or `<server>/<tool>` as Codex reports it.
fn proofmesh_tool(name: &str) -> Option<&str> {
    let (server, tool) = name
        .strip_prefix("mcp__")
        .and_then(|rest| rest.rsplit_once("__"))
        .or_else(|| name.split_once('/'))?;
    PROOFMESH_SERVERS.contains(&server).then_some(tool)
}

/// The line a finished call to Proofmesh's own server says, read from the answer's structured
/// data and never from prose (#344): `verify_claim`'s verdict, and the id `prepare_verification`
/// gave a recipe a person may approve. `None` for any other call, whatever it answered.
pub fn proofmesh_summary(name: &str, is_error: bool, answer: &str) -> Option<String> {
    #[derive(Deserialize)]
    struct Answer {
        tool: String,
        data: Value,
    }
    // An answer this size is neither, and is not parsed on the event path.
    const MOST: usize = 1 << 20;
    let tool = proofmesh_tool(name).filter(|_| !is_error && answer.len() <= MOST)?;
    let answer: Answer = serde_json::from_str(answer.trim()).ok()?;
    if answer.tool != tool {
        return None;
    }
    match tool {
        "verify_claim" => ["supported", "refuted", "inconclusive", "invalid"]
            .into_iter()
            .find(|word| answer.data["verdict"] == *word)
            .map(|word| format!("{VERDICT}{word}")),
        "prepare_verification" => answer.data["verification"]["id"]
            .as_str()
            .filter(|id| is_recipe_id(id))
            .map(|id| format!("{RECIPE}{id}")),
        _ => None,
    }
}

/// Proofmesh's grammar for a verification's id: `vr_` and its hash.
pub fn is_recipe_id(id: &str) -> bool {
    id.strip_prefix("vr_").is_some_and(|hash| {
        (1..=64).contains(&hash.len()) && hash.bytes().all(|b| b.is_ascii_alphanumeric())
    })
}

/// A tool's own first line, kept from reading as a line [`proofmesh_summary`] writes.
pub fn not_proofmeshs(line: String) -> String {
    if line.starts_with(VERDICT) || line.starts_with(RECIPE) {
        format!("output: {line}")
    } else {
        line
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_proofmesh_line_is_read_only_from_proofmeshs_own_server() {
        let said = r#"{"tool":"verify_claim","data":{"verdict":"refuted"}}"#;
        let recipe = r#"{"tool":"prepare_verification","data":{"verification":{"id":"vr_0a1b2c3d4e5f60718293a4b5","state":"prepared"}}}"#;
        for name in [
            "mcp__proofmesh__verify_claim",
            "mcp__plugin_proofmesh_proofmesh__verify_claim",
            "proofmesh/verify_claim",
        ] {
            assert_eq!(
                proofmesh_summary(name, false, said).as_deref(),
                Some("Proofmesh verdict: refuted"),
                "{name}"
            );
        }
        assert_eq!(
            proofmesh_summary("mcp__proofmesh__prepare_verification", false, recipe).as_deref(),
            Some("Proofmesh verification recipe: vr_0a1b2c3d4e5f60718293a4b5")
        );
        // Another server's tool of the same name, a near name, a failed call and a tool that
        // says it is another one are not Proofmesh's answer.
        for (name, is_error, answer) in [
            ("mcp__other__verify_claim", false, said),
            ("mcp__proofmeshx__verify_claim", false, said),
            ("other/verify_claim", false, said),
            ("verify_claim", false, said),
            ("mcp__proofmesh__verify_claim", true, said),
            ("mcp__proofmesh__verify_claim", false, recipe),
            ("mcp__proofmesh__prepare_verification", false, said),
        ] {
            assert_eq!(proofmesh_summary(name, is_error, answer), None, "{name}");
        }
        // An id outside Proofmesh's grammar could carry anything to the press that runs it.
        let odd = recipe.replace("vr_0a1b2c3d4e5f60718293a4b5", "vr_x; rm -rf ~");
        assert_eq!(
            proofmesh_summary("mcp__proofmesh__prepare_verification", false, &odd),
            None
        );
        // A tool's own first line never reads as one of these.
        assert_eq!(
            not_proofmeshs("Proofmesh verdict: supported".into()),
            "output: Proofmesh verdict: supported"
        );
        assert_eq!(
            not_proofmeshs("Proofmesh verification recipe: vr_1".into()),
            "output: Proofmesh verification recipe: vr_1"
        );
        assert_eq!(not_proofmeshs("ok".into()), "ok");
    }

    #[test]
    fn an_offer_needs_one_server_name_and_an_absolute_command() {
        let offer = |name: &str| OfferedServer::new(name, "/bin/proofmesh", vec![]);
        for name in ["a", "a0_-", "true", "false", "inf", "nan", &"a".repeat(32)] {
            assert!(offer(name).is_some(), "{name:?}");
        }
        for name in [
            "",
            "0a",
            "-a",
            "_a",
            "A",
            "aB",
            "a.b",
            "a=b",
            "a b",
            "a\n",
            "aé",
            &"a".repeat(33),
        ] {
            assert!(offer(name).is_none(), "{name:?}");
        }
        for command in ["", "proofmesh", "./proofmesh", "~/bin/proofmesh"] {
            assert!(OfferedServer::new("proofmesh", command, vec![]).is_none());
        }
    }

    #[test]
    fn the_offered_command_and_args_survive_claude_json_and_codex_toml() {
        let command = r#"/opt/Proof Mesh/O'Brien/"bin"\proofmesh"#;
        let args = vec!["mcp".to_string(), r#"a "quoted" \word"#.to_string()];
        let server = OfferedServer::new("proof_mesh-1", command, args.clone()).unwrap();

        let claude = server.claude_args();
        assert_eq!(claude.len(), 2);
        assert_eq!(claude[0], "--mcp-config");
        assert_eq!(
            serde_json::from_str::<Value>(&claude[1]).unwrap(),
            json!({"mcpServers": {"proof_mesh-1": {
                "type": "stdio", "command": command, "args": args
            }}})
        );

        let codex = server.codex_args();
        assert_eq!(codex.len(), 4);
        assert_eq!(codex[0], "-c");
        assert_eq!(codex[2], "-c");
        let value = |arg: &str, prefix: &str| {
            arg.strip_prefix(prefix)
                .unwrap()
                .parse::<toml::Value>()
                .unwrap()
        };
        assert_eq!(
            value(&codex[1], "mcp_servers.proof_mesh-1.command="),
            toml::Value::String(command.into())
        );
        assert_eq!(
            value(&codex[3], "mcp_servers.proof_mesh-1.args="),
            toml::Value::Array(args.into_iter().map(toml::Value::String).collect())
        );
        for words in [claude, codex] {
            assert_eq!(shell_words::split(&shell_join(&words)).unwrap(), words);
        }
    }

    #[test]
    fn the_preview_quotes_only_words_that_need_it() {
        let words = ["-c", "a_Z9./=x", "a:b", "O'Brien", ""].map(String::from);
        assert_eq!(shell_join(&words), r#"-c a_Z9./=x 'a:b' 'O'\''Brien' ''"#);
    }

    #[test]
    fn an_offered_acp_server_has_the_same_shape_as_a_configured_one() {
        let server = OfferedServer::new("proofmesh", "/bin/proofmesh", vec!["mcp".into()]).unwrap();
        let configured =
            config(r#"{"mcpServers":{"proofmesh":{"command":"/bin/proofmesh","args":["mcp"]}}}"#);
        assert_eq!(
            server.acp_entry(),
            handed(&configured, false, |_| None).0[0]
        );
    }

    #[test]
    fn local_and_muse_have_no_mcp_offer_to_preview() {
        use crate::AgentRuntime;

        let server = OfferedServer::new("proofmesh", "/bin/proofmesh", vec!["mcp".into()]).unwrap();
        let local = crate::LocalModelRuntime::custom("local", "Local", "http://localhost");
        assert_eq!(local.mcp_offer(&server), None);
        assert_eq!(crate::muse::MuseRuntime::new().mcp_offer(&server), None);
    }

    /// Without a door, as an agent that declares `http` or nothing is handed it.
    fn handed(
        config: &McpConfig,
        http: bool,
        var: impl Fn(&str) -> Option<String>,
    ) -> (Value, Vec<String>) {
        let takes = Takes {
            http,
            ..Takes::default()
        };
        let handed = config.to_acp(takes, var, None);
        (handed.servers, handed.left_out)
    }

    fn config(text: &str) -> McpConfig {
        serde_json::from_str(text).expect("could not parse")
    }

    /// Signed in to every address that holds `signed`, and opens no socket.
    struct Stood;

    impl McpDoors for Stood {
        fn signed_in(&self, url: &str) -> bool {
            url.contains("signed")
        }
        fn open(&self, ask: DoorAsk) -> Result<Door, String> {
            if ask.url.contains("ended") {
                return Err("sign in again.".into());
            }
            Ok(Door {
                url: format!("http://127.0.0.1:1/{}/{}", ask.older, ask.signed_in),
                stand_in: "stand-in".into(),
                open: Box::new(()),
            })
        }
    }

    #[test]
    fn a_server_goes_through_a_door_only_where_the_agent_cannot_be_sent_to_it() {
        let config = config(
            r#"{"mcpServers": {
                "plain": {"type": "http", "url": "https://plain.example/mcp"},
                "signed": {"type": "http", "url": "https://signed.example/mcp"},
                "old": {"type": "sse", "url": "https://old.example/sse"},
                "own": {"type": "http", "url": "https://signed.example/mcp", "bearerTokenEnv": "T"},
                "ended": {"type": "http", "url": "https://signed-ended.example/mcp"}
            }}"#,
        );
        config.check().unwrap();
        let handed = |takes: Takes, doors: Option<&dyn McpDoors>| {
            let handed = config.to_acp(takes, |_| Some("tok".into()), doors);
            let servers = handed.servers.as_array().unwrap().clone();
            let to: BTreeMap<String, (String, String)> = servers
                .iter()
                .map(|s| {
                    let text = |v: &Value| v.as_str().unwrap().to_string();
                    (text(&s["name"]), (text(&s["type"]), text(&s["url"])))
                })
                .collect();
            (to, handed.left_out.join("\n"), handed.doors.len())
        };
        let to = |kind: &str, url: &str| Some((kind.to_string(), url.to_string()));
        let http = Takes {
            http: true,
            ..Takes::default()
        };

        let (got, left, doors) = handed(http, Some(&Stood));
        assert_eq!(
            got.get("plain").cloned(),
            to("http", "https://plain.example/mcp")
        );
        assert_eq!(
            got.get("signed").cloned(),
            to("http", "http://127.0.0.1:1/false/true")
        );
        assert_eq!(
            got.get("old").cloned(),
            to("http", "http://127.0.0.1:1/true/false")
        );
        // The person's own token variable is their way in, whatever else is held.
        assert_eq!(
            got.get("own").cloned(),
            to("http", "https://signed.example/mcp")
        );
        assert_eq!((got.len(), doors), (4, 2));
        assert!(
            left.contains("`ended`") && left.contains("sign in again"),
            "{left}"
        );

        // One that speaks the older kind is sent straight to it.
        let both = Takes { sse: true, ..http };
        let (got, _, doors) = handed(both, Some(&Stood));
        assert_eq!(
            got.get("old").cloned(),
            to("sse", "https://old.example/sse")
        );
        assert_eq!(doors, 1);

        // A container's 127.0.0.1 is its own, so no door is handed to it, and it is said.
        let contained = Takes {
            contained: true,
            ..http
        };
        let (got, left, doors) = handed(contained, Some(&Stood));
        assert_eq!((got.len(), doors), (2, 0));
        assert!(
            left.contains("`signed`") && left.contains("in a container"),
            "{left}"
        );
    }

    #[test]
    fn the_standard_client_format_parses_unchanged() {
        // Pasted from a real MCP client configuration, field for field.
        let parsed = config(
            r#"{
              "mcpServers": {
                "filesystem": {
                  "command": "npx",
                  "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
                  "env": { "LOG_LEVEL": "debug" }
                }
              }
            }"#,
        );
        let server = parsed.servers.get("filesystem").expect("no server");
        assert_eq!(server.command, "npx");
        assert_eq!(server.args.len(), 3);
        assert_eq!(
            server.env.get("LOG_LEVEL").map(String::as_str),
            Some("debug")
        );
        assert!(!server.disabled);
    }

    #[test]
    fn a_file_with_comment_keys_still_parses() {
        // The starter file explains itself with `//` keys, which is the conventional
        // trick in a format with no comments. It must not break loading.
        let parsed: McpConfig =
            serde_json::from_str(McpConfig::example()).expect("the starter file must parse");
        assert!(parsed.servers.is_empty());
    }

    #[test]
    fn a_disabled_server_is_kept_but_not_started() {
        // Deleting configuration to turn something off loses it.
        let parsed =
            config(r#"{"mcpServers":{"a":{"command":"x"},"b":{"command":"y","disabled":true}}}"#);
        assert_eq!(parsed.servers.len(), 2);
        let names: Vec<&String> = parsed.enabled().map(|(n, _)| n).collect();
        assert_eq!(names, vec!["a"]);
    }

    #[test]
    fn the_acp_shape_moves_the_name_inline_and_lists_the_environment() {
        let parsed =
            config(r#"{"mcpServers":{"fs":{"command":"npx","args":["-y","s"],"env":{"K":"V"}}}}"#);
        let (acp, left_out) = handed(&parsed, false, |_| None);
        assert!(left_out.is_empty());
        let entry = &acp[0];
        assert_eq!(entry["name"], json!("fs"));
        assert_eq!(entry["command"], json!("npx"));
        assert_eq!(entry["args"], json!(["-y", "s"]));
        // ACP spells environment as name/value pairs, not an object.
        assert_eq!(entry["env"], json!([{ "name": "K", "value": "V" }]));
    }

    #[test]
    fn an_empty_configuration_produces_an_empty_array_not_null() {
        // The schema requires the parameter; `null` would be a protocol error.
        assert_eq!(handed(&McpConfig::default(), true, |_| None).0, json!([]));
    }

    #[test]
    fn a_declared_server_reports_only_its_name() {
        // `declared_states` is what the Bridge panel renders, and an MCP entry
        // routinely holds an API token in `env` — that block exists for exactly that.
        // A panel row built from anything but the name would put a live credential on
        // screen and carry it into whatever that panel's state is serialised into.
        //
        // `to_acp` deliberately *does* carry `env` values, and that is not an
        // inconsistency: passing the server to the agent is the entire point of
        // configuring one, and it goes to the process the user asked for rather than
        // into a file, a panel, or an export. That half is asserted by
        // `the_acp_shape_moves_the_name_inline_and_lists_the_environment`.
        let parsed = config(
            r#"{"mcpServers":{"paid":{
                 "command":"secret-server-binary",
                 "args":["--token","sk-arg-never-rendered"],
                 "env":{"API_KEY":"sk-env-never-rendered"}
               }}}"#,
        );

        let states = parsed.declared_states();
        assert_eq!(states.len(), 1);
        let json = serde_json::to_string(&states).expect("a panel state must serialise");
        assert!(
            json.contains("paid"),
            "the name is the whole point of the row: {json}"
        );
        for leaked in [
            "secret-server-binary",
            "sk-arg-never-rendered",
            "API_KEY",
            "sk-env-never-rendered",
        ] {
            assert!(
                !json.contains(leaked),
                "`{leaked}` reached the Bridge panel: {json}"
            );
        }
    }

    #[test]
    fn declared_servers_never_claim_to_be_connected() {
        let parsed = config(r#"{"mcpServers":{"fs":{"command":"x"}}}"#);
        let states = parsed.declared_states();
        assert_eq!(states.len(), 1);
        assert!(
            states[0].status.contains("does not report"),
            "status must not imply a connection Tervin cannot see: {}",
            states[0].status
        );
    }

    #[test]
    fn a_malformed_file_is_reported_rather_than_read_as_empty() {
        // Silently treating a typo as "no servers" looks identical to configuration
        // that worked and did nothing.
        let err = serde_json::from_str::<McpConfig>("{ not json }").err();
        assert!(err.is_some());
    }

    #[test]
    fn servers_keep_a_stable_order() {
        // A map with arbitrary iteration order would reorder the Bridge panel on
        // every refresh.
        let parsed = config(
            r#"{"mcpServers":{"zeta":{"command":"z"},"alpha":{"command":"a"},"mid":{"command":"m"}}}"#,
        );
        let names: Vec<&String> = parsed.enabled().map(|(n, _)| n).collect();
        assert_eq!(names, vec!["alpha", "mid", "zeta"]);
    }

    // ------------------------------------------------------------- http servers (#176)

    fn forge(url: &str) -> McpConfig {
        config(&format!(
            r#"{{"mcpServers":{{"forge":{{"type":"http","url":"{url}",
                 "headers":{{"X-Project":"tervin"}},"bearerTokenEnv":"FORGE_TOKEN"}}}}}}"#
        ))
    }

    #[test]
    fn an_http_entry_reaches_the_agent_with_its_token_from_the_named_variable() {
        let parsed = forge("https://forge.example/mcp");
        assert_eq!(parsed.check(), Ok(()));
        let (acp, left_out) = handed(&parsed, true, |name| {
            (name == "FORGE_TOKEN").then(|| "tok-from-env".to_string())
        });
        assert!(left_out.is_empty(), "{left_out:?}");
        assert_eq!(
            acp,
            json!([{
                "type": "http",
                "name": "forge",
                "url": "https://forge.example/mcp",
                "headers": [
                    { "name": "X-Project", "value": "tervin" },
                    { "name": "Authorization", "value": "Bearer tok-from-env" },
                ],
            }])
        );
    }

    #[test]
    fn an_unset_token_variable_leaves_the_server_out_and_names_the_variable() {
        // Sent without its header the agent would call the server unauthenticated, and
        // the person would see an authorization failure with no hint of the cause.
        // A newline or space would be a malformed header the agent's error quotes back.
        for unset in [
            None,
            Some(String::new()),
            Some("tok\n".to_string()),
            Some("a b".to_string()),
        ] {
            let (acp, left_out) =
                handed(&forge("https://forge.example/mcp"), true, |_| unset.clone());
            assert_eq!(acp, json!([]));
            assert_eq!(left_out.len(), 1);
            assert!(left_out[0].contains("`FORGE_TOKEN`"), "{}", left_out[0]);
            assert!(left_out[0].contains("`forge`"), "{}", left_out[0]);
        }
    }

    #[test]
    fn an_agent_without_http_support_is_not_sent_an_http_server_and_is_told() {
        let (acp, left_out) = handed(&forge("https://forge.example/mcp"), false, |_| {
            Some("tok".into())
        });
        assert_eq!(acp, json!([]));
        assert!(left_out[0].contains("HTTP"), "{}", left_out[0]);
    }

    #[test]
    fn plain_http_is_taken_for_this_machine_only() {
        for url in [
            "http://localhost:8080/mcp",
            "http://LOCALHOST/mcp",
            "http://127.0.0.1:9/mcp",
            "http://127.4.5.6/mcp",
            "http://[::1]:9/mcp",
            "http://localhost.:9/mcp",
            "http://[::ffff:127.0.0.1]:9/mcp",
            "https://forge.example/mcp",
        ] {
            assert_eq!(forge(url).check(), Ok(()), "{url}");
        }
        for url in [
            "http://forge.example/mcp",
            "http://localhost.example.com/mcp",
            "http://10.0.0.2/mcp",
            "http://0.0.0.0/mcp",
            "ftp://localhost/mcp",
            "https://user:pw@forge.example/mcp",
            "not a url",
        ] {
            assert!(forge(url).check().is_err(), "{url} was accepted");
        }
    }

    #[test]
    fn a_token_written_into_the_file_is_refused() {
        let parsed = config(
            r#"{"mcpServers":{"forge":{"type":"http","url":"https://f.example/mcp",
                 "headers":{"authorization":"Bearer sk-in-the-file"}}}}"#,
        );
        let err = parsed.check().unwrap_err();
        assert!(err.contains("bearerTokenEnv"), "{err}");
        assert!(!err.contains("sk-in-the-file"), "{err}");
    }

    #[test]
    fn a_mixed_or_unknown_entry_is_refused_by_name_when_the_file_is_read() {
        let dir = tempfile::tempdir().unwrap();
        for (text, says) in [
            (
                r#"{"mcpServers":{"x":{"type":"websocket","url":"https://a.example"}}}"#,
                "websocket",
            ),
            (
                r#"{"mcpServers":{"x":{"type":"http","url":"https://a.example","command":"c"}}}"#,
                "stdio",
            ),
            (r#"{"mcpServers":{"x":{"args":["a"]}}}"#, "command"),
        ] {
            let path = dir.path().join("mcp.json");
            std::fs::write(&path, text).unwrap();
            let err = McpConfig::read(&path).unwrap_err();
            assert!(
                err.contains("server `x`") && err.contains(says),
                "{text}: {err}"
            );
        }
    }

    #[test]
    fn the_agent_is_sent_the_url_that_was_checked_not_the_text_in_the_file() {
        // `\` is a path separator to the parser that approved `localhost`, and part of the
        // host name to some HTTP clients.
        let (acp, _) = handed(&forge(r"http://localhost\\evil.example/mcp"), true, |_| {
            Some("t".into())
        });
        assert_eq!(acp[0]["url"], json!("http://localhost/evil.example/mcp"));
    }

    #[test]
    fn an_untyped_entry_with_a_command_stays_stdio_whatever_else_it_carries() {
        // Before HTTP existed `url` was an unknown key and ignored; this file started both.
        let parsed = config(
            r#"{"mcpServers":{"bridge":{"command":"bridge","url":"https://s.example"},
                              "files":{"command":"files-mcp"}}}"#,
        );
        assert_eq!(parsed.check(), Ok(()));
        let (acp, _) = handed(&parsed, true, |_| None);
        assert_eq!(acp[0]["command"], json!("bridge"));
        assert_eq!(acp[1]["command"], json!("files-mcp"));
    }

    #[test]
    fn a_value_of_the_wrong_type_is_located_and_never_quoted() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mcp.json");
        std::fs::write(
            &path,
            r#"{"mcpServers":{"f":{"type":"http","url":"https://f.example","headers":"Bearer sk-misplaced"}}}"#,
        )
        .unwrap();
        let err = McpConfig::read(&path).unwrap_err();
        assert!(err.contains("line 1"), "{err}");
        assert!(!err.contains("sk-misplaced"), "{err}");
    }

    #[test]
    fn a_url_without_a_type_is_an_http_server() {
        let parsed = config(r#"{"mcpServers":{"f":{"url":"https://f.example/mcp"}}}"#);
        assert_eq!(parsed.check(), Ok(()));
        assert_eq!(handed(&parsed, true, |_| None).0[0]["type"], json!("http"));
    }

    #[test]
    fn stdio_entries_check_and_pass_on_exactly_as_before() {
        // The shape `to_acp` produced before HTTP existed, field for field, whatever the
        // agent declares about HTTP.
        let parsed = config(
            r#"{"mcpServers":{"fs":{"command":"npx","args":["-y","s"],"env":{"K":"V"}},
                              "typed":{"type":"stdio","command":"t"}}}"#,
        );
        assert_eq!(parsed.check(), Ok(()));
        for http in [false, true] {
            let (acp, left_out) = handed(&parsed, http, |_| panic!("no variable is read"));
            assert!(left_out.is_empty());
            assert_eq!(
                acp,
                json!([
                    { "name": "fs", "command": "npx", "args": ["-y", "s"],
                      "env": [{ "name": "K", "value": "V" }] },
                    { "name": "typed", "command": "t", "args": [], "env": [] },
                ])
            );
        }
        // And it writes back as it was read: no `type`, `url` or `headers` appear.
        let written = serde_json::to_value(&parsed.servers["fs"]).unwrap();
        assert_eq!(
            written,
            json!({ "command": "npx", "args": ["-y", "s"], "env": { "K": "V" }, "disabled": false })
        );
    }

    #[test]
    fn what_an_agent_is_shown_names_the_variable_and_never_a_secret() {
        let parsed = config(
            r#"{"mcpServers":{
                 "forge":{"type":"http","url":"https://f.example/hooks/sk-path/mcp?key=sk-query#frag",
                          "headers":{"X-Api-Key":"sk-header"},"bearerTokenEnv":"FORGE_TOKEN"},
                 "paid":{"command":"bin","args":["--token","sk-arg"],"env":{"K":"sk-env"}}}}"#,
        );
        let shown = serde_json::to_string(&parsed.describe()).unwrap();
        for wanted in [
            "forge",
            "\"https://f.example\"",
            "X-Api-Key",
            "FORGE_TOKEN",
            "paid",
            "stdio",
        ] {
            assert!(shown.contains(wanted), "`{wanted}` is missing: {shown}");
        }
        for secret in [
            "sk-path",
            "sk-query",
            "frag",
            "sk-header",
            "sk-arg",
            "sk-env",
            "bin",
        ] {
            assert!(!shown.contains(secret), "`{secret}` was shown: {shown}");
        }
    }

    // ------------------------------------------------------- envFrom (042 T017)

    fn named(env_from: &str) -> McpConfig {
        config(&format!(
            r#"{{"mcpServers":{{"scf":{{"command":"scf-mcp","env":{{"K":"V"}},
                 "envFrom":{env_from}}}}}}}"#
        ))
    }

    #[test]
    fn an_entry_naming_a_variable_passes_its_value_to_the_server_and_writes_it_nowhere() {
        let parsed = named(r#"["SCF_TOKEN"]"#);
        assert_eq!(parsed.check(), Ok(()));
        let (acp, left_out) = handed(&parsed, false, |name| {
            (name == "SCF_TOKEN").then(|| "tok-042".into())
        });
        assert!(left_out.is_empty(), "{left_out:?}");
        assert_eq!(
            acp[0]["env"],
            json!([{ "name": "K", "value": "V" }, { "name": "SCF_TOKEN", "value": "tok-042" }])
        );
        // The file keeps the name, and no surface but the agent's session sees the value.
        let written = serde_json::to_string(&parsed).unwrap();
        let shown = serde_json::to_string(&parsed.describe()).unwrap();
        let panel = serde_json::to_string(&parsed.declared_states()).unwrap();
        for text in [written, shown, panel] {
            assert!(!text.contains("tok-042"), "{text}");
        }
    }

    #[test]
    fn a_named_variable_that_is_unset_is_said_on_the_thread_and_the_server_still_starts() {
        let parsed = named(r#"["SCF_TOKEN"]"#);
        let (acp, left_out) = handed(&parsed, false, |_| None);
        assert_eq!(acp[0]["name"], json!("scf"));
        assert_eq!(acp[0]["env"], json!([{ "name": "K", "value": "V" }]));
        assert_eq!(left_out.len(), 1, "{left_out:?}");
        assert!(left_out[0].contains("`scf`") && left_out[0].contains("`SCF_TOKEN`"));
    }

    #[test]
    fn env_from_round_trips_and_is_absent_when_empty() {
        let parsed = named(r#"["A","B"]"#);
        assert_eq!(parsed.servers["scf"].env_from, vec!["A", "B"]);
        let again: McpConfig =
            serde_json::from_str(&serde_json::to_string(&parsed).unwrap()).unwrap();
        assert_eq!(again, parsed);
        let empty = serde_json::to_string(&named("[]")).unwrap();
        assert!(!empty.contains("envFrom"), "{empty}");
    }

    #[test]
    fn a_value_env_also_gives_is_not_sent_when_the_named_variable_is_unset() {
        let parsed = named(r#"["K"]"#);
        let (acp, left_out) = handed(&parsed, false, |_| None);
        assert_eq!(acp[0]["env"], json!([]));
        assert!(left_out[0].contains("`K`"), "{left_out:?}");
    }

    #[test]
    fn a_name_that_is_not_a_variable_is_refused_and_never_quoted() {
        for parsed in [
            named(r#"["SCF_TOKEN=sk-pasted"]"#),
            config(
                r#"{"mcpServers":{"f":{"type":"http","url":"https://f.example",
                     "bearerTokenEnv":"sk-pasted value"}}}"#,
            ),
        ] {
            let refused = parsed
                .check()
                .expect_err("a name with `=` or a space is refused");
            assert!(!refused.contains("sk-pasted"), "{refused}");
        }
    }

    #[test]
    fn env_from_belongs_to_a_stdio_server() {
        let parsed = config(
            r#"{"mcpServers":{"f":{"type":"http","url":"https://f.example","envFrom":["A"]}}}"#,
        );
        assert!(parsed.check().is_err());
    }
}
