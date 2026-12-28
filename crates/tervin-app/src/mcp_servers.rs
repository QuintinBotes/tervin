//! Settings, Agents, MCP servers for ACP agents: the servers in `mcp.json`, their sign-ins, and a list to choose
//! one from (#1018).
//!
//! The list has three sources and each says which it is: [`PUBLISHED`], a handful written here from
//! their publishers' own pages; the names in other tools' files, one entry of which is read when
//! the person presses Use; and one page of a registry whose address the person types. Choosing
//! fills the form in. [`add`] is the only thing that writes one down, and nothing here starts one.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use agent_runtime::instructions::McpConfigKind;
use agent_runtime::mcp::is_variable_name;
use agent_runtime::{McpConfig, McpServer};
use parking_lot::Mutex;
use serde::de::{MapAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::value::RawValue;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::State;

use crate::commands::{blocking, CommandError, Result};
use crate::mcp_reach::{shown, Url};
use crate::mcp_sign_in::{Drawn, Found, Revoked, SignIns};
use crate::state::AppState;

/// Reading `mcp.json`, changing it and writing it back are one act.
static CHANGING: Mutex<()> = Mutex::new(());

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("mcp_servers", why)
}

/// What the form holds. No value of a variable has a field: only names go in the file from here.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Form {
    pub name: String,
    /// `stdio`, `http` or `sse`.
    pub transport: String,
    pub command: String,
    pub args: Vec<String>,
    /// Names of variables read as a session starts.
    pub env_from: Vec<String>,
    pub url: String,
    pub token_env: String,
}

impl Form {
    fn program(name: &str, command: &str, args: &[&str]) -> Self {
        Self {
            name: name.into(),
            transport: "stdio".into(),
            command: command.into(),
            args: args.iter().map(|a| (*a).into()).collect(),
            ..Self::default()
        }
    }

    fn remote(name: &str, url: &str) -> Self {
        Self {
            name: name.into(),
            transport: "http".into(),
            url: url.into(),
            ..Self::default()
        }
    }

    /// As `mcp.json` has it, or why it cannot be used.
    fn server(&self) -> std::result::Result<McpServer, String> {
        let some = |text: &str| Some(text.trim().to_string()).filter(|t| !t.is_empty());
        let stdio = self.transport == "stdio";
        let server = McpServer {
            transport: some(&self.transport),
            command: some(&self.command).filter(|_| stdio).unwrap_or_default(),
            args: if stdio { self.args.clone() } else { vec![] },
            env: Default::default(),
            env_from: if stdio { self.env_from.clone() } else { vec![] },
            url: some(&self.url).filter(|_| !stdio),
            headers: Default::default(),
            bearer_token_env: some(&self.token_env).filter(|_| !stdio),
            disabled: false,
        };
        server.check()?;
        Ok(server)
    }
}

// ------------------------------------------------------------------ mcp.json, changed

/// An object's own text, key by key: what is not changed goes back byte for byte, in its order and
/// with its numbers as they were written. `serde_json`'s map sorts, and reads a long number as a float.
struct Verbatim(Vec<(String, Box<RawValue>)>);

impl<'de> Deserialize<'de> for Verbatim {
    fn deserialize<D: Deserializer<'de>>(from: D) -> std::result::Result<Self, D::Error> {
        struct Object;
        impl<'de> Visitor<'de> for Object {
            type Value = Verbatim;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("an object")
            }
            fn visit_map<A: MapAccess<'de>>(
                self,
                mut from: A,
            ) -> std::result::Result<Verbatim, A::Error> {
                let mut all = Vec::new();
                while let Some(one) = from.next_entry()? {
                    all.push(one);
                }
                Ok(Verbatim(all))
            }
        }
        from.deserialize_map(Object)
    }
}

impl Verbatim {
    /// Each key on a line of its own, `in_` spaces in.
    fn text(&self, in_: usize) -> Result<Box<RawValue>> {
        let (inner, outer) = (" ".repeat(in_), " ".repeat(in_ - 2));
        let mut lines = Vec::new();
        for (key, value) in &self.0 {
            lines.push(format!(
                "{inner}{}: {}",
                serde_json::to_string(key)?,
                value.get()
            ));
        }
        let text = match lines.is_empty() {
            true => "{}".to_string(),
            false => format!("{{\n{}\n{outer}}}", lines.join(",\n")),
        };
        Ok(RawValue::from_string(text)?)
    }
}

/// A new value for one server, laid out as deep as it stands.
fn laid_out(value: &impl Serialize) -> Result<Box<RawValue>> {
    let text = serde_json::to_string_pretty(value)?.replace('\n', "\n    ");
    Ok(RawValue::from_string(text)?)
}

/// Change the entries of the file at `path`, and leave everything else in it as it was. `act` is
/// also given what the file says now. One that cannot be used as it stands is refused and not
/// repaired.
fn change(
    path: &Path,
    act: impl FnOnce(&mut Vec<(String, Box<RawValue>)>, &McpConfig) -> Result<()>,
) -> Result<McpConfig> {
    let _changing = CHANGING.lock();
    if path.symlink_metadata().is_err() {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        McpConfig::write_example(path)?;
    }
    let now = McpConfig::read(path).map_err(refused)?;
    let mut file: Verbatim = serde_json::from_str(&std::fs::read_to_string(path)?)?;
    let top = &mut file.0;
    let at = match top.iter().position(|(key, _)| key == "mcpServers") {
        Some(at) => at,
        None => {
            top.push(("mcpServers".into(), RawValue::from_string("{}".into())?));
            top.len() - 1
        }
    };
    let mut servers: Verbatim = serde_json::from_str(top[at].1.get())?;
    act(&mut servers.0, &now)?;
    top[at].1 = servers.text(4)?;
    let text = file.text(2)?.get().to_string() + "\n";
    let config: McpConfig = serde_json::from_str(&text)?;
    config.check().map_err(refused)?;
    tervin_core::paths::write_private(path, text)?;
    Ok(config)
}

/// Write one server down. Never over another: the form's words would then be a change to a server
/// the person did not name.
pub fn add(path: &Path, form: &Form) -> Result<()> {
    let name = form.name.trim();
    if name.is_empty() || name.chars().count() > 64 || name.chars().any(char::is_control) {
        return Err(refused("Give the server a name of at most 64 characters."));
    }
    let server = form.server().map_err(refused)?;
    let entry = laid_out(&server)?;
    change(path, |servers, _| {
        if servers.iter().any(|(key, _)| key == name) {
            return Err(refused(format!(
                "mcp.json has a server called `{name}` already. Remove it first, or give this one \
                 another name."
            )));
        }
        servers.push((name.to_string(), entry));
        Ok(())
    })
    .map(drop)
}

/// Names what an entry says, so that a press is about what was drawn: the file may have been
/// edited since, and its name given to another server.
fn revision(server: &McpServer) -> String {
    id_of(&serde_json::to_string(server).unwrap_or_default())
}

fn as_drawn(config: &McpConfig, name: &str, rev: &str) -> Result<McpServer> {
    config
        .servers
        .get(name)
        .filter(|server| revision(server) == rev)
        .cloned()
        .ok_or_else(|| {
            refused(format!(
                "mcp.json says something else about `{name}` now, so nothing was done. Look at it \
                 again."
            ))
        })
}

/// Take one out. The answer is what the file held of it and what is left.
fn remove(path: &Path, name: &str, rev: &str) -> Result<(McpServer, McpConfig)> {
    let mut was = None;
    let left = change(path, |servers, now| {
        was = Some(as_drawn(now, name, rev)?);
        servers.retain(|(key, _)| key != name);
        Ok(())
    })?;
    let was = was.ok_or_else(|| refused("Nothing was removed."))?;
    Ok((was, left))
}

/// Write down that a server speaks the older transport.
pub fn set_older(path: &Path, name: &str, rev: &str) -> Result<()> {
    change(path, |servers, now| {
        as_drawn(now, name, rev)?;
        for (_, entry) in servers.iter_mut().filter(|(key, _)| key == name) {
            let mut said: Verbatim = serde_json::from_str(entry.get())?;
            said.0.retain(|(key, _)| key != "type");
            said.0
                .insert(0, ("type".into(), RawValue::from_string("\"sse\"".into())?));
            *entry = said.text(6)?;
        }
        Ok(())
    })
    .map(drop)
}

fn named(path: &Path, name: &str, rev: &str) -> Result<McpServer> {
    as_drawn(&McpConfig::read(path).map_err(refused)?, name, rev)
}

// ------------------------------------------------------------------ what Settings draws

/// One sign-in. No token has a field, and `server` is without its query.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SignedIn {
    pub id: String,
    pub server: String,
    #[serde(flatten)]
    pub drawn: Drawn,
    /// Renewed, and the Keychain did not take it.
    pub unsaved: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Row {
    pub name: String,
    /// Handed back with a press on this row.
    pub rev: String,
    pub transport: &'static str,
    /// The address without its query, or the program without its arguments: both may hold a key.
    pub at: String,
    pub disabled: bool,
    pub token_env: Option<String>,
    pub sign_in: Option<SignedIn>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct View {
    pub path: String,
    pub servers: Vec<Row>,
    /// Sign-ins to an address no entry has any more, so that they can still be ended.
    pub left: Vec<SignedIn>,
    pub problem: Option<String>,
}

/// Names something for the window, which then holds no address a query may be in.
fn id_of(url: &str) -> String {
    let digest = Sha256::digest(url);
    digest[..8].iter().map(|b| format!("{b:02x}")).collect()
}

fn without_query(url: &str) -> String {
    Url::parse(url).map_or_else(|_| String::new(), |u| shown(&u))
}

pub fn view(path: &Path, sign_ins: &SignIns) -> View {
    let mut problem = None;
    let config = match McpConfig::read(path) {
        Ok(config) => config,
        Err(_) if path.symlink_metadata().is_err() => McpConfig::default(),
        Err(why) => {
            problem = Some(why);
            McpConfig::default()
        }
    };
    let mut drawn = sign_ins.drawn().unwrap_or_else(|why| {
        problem.get_or_insert(why);
        Default::default()
    });
    let signed = |url: &str, drawn: Drawn| SignedIn {
        id: id_of(url),
        server: without_query(url),
        unsaved: sign_ins.unsaved(url),
        drawn,
    };
    let mut servers = Vec::new();
    let mut used = Vec::new();
    for (name, server) in &config.servers {
        let url = server.checked_url().filter(|_| server.is_remote());
        servers.push(Row {
            name: name.clone(),
            rev: revision(server),
            transport: match () {
                () if server.is_older() => "sse",
                () if server.is_http() => "http",
                () => "stdio",
            },
            at: url
                .as_deref()
                .map_or_else(|| server.command.clone(), without_query),
            disabled: server.disabled,
            token_env: server.bearer_token_env.clone(),
            sign_in: url
                .as_ref()
                .and_then(|url| Some(signed(url, drawn.get(url)?.clone()))),
        });
        used.extend(url);
    }
    drawn.retain(|url, _| !used.contains(url));
    View {
        path: tervin_core::paths::abbreviate(path),
        servers,
        // With a file that cannot be read, every sign-in would look left over.
        left: match problem {
            None => drawn.into_iter().map(|(u, d)| signed(&u, d)).collect(),
            Some(_) => vec![],
        },
        problem,
    }
}

// ------------------------------------------------------------------ the list

/// One server written into the app.
#[derive(Debug, Clone, Serialize)]
pub struct Published {
    pub title: &'static str,
    pub publisher: &'static str,
    /// The publisher's own page the entry was written from.
    pub page: &'static str,
    /// What it can reach, by that page.
    pub reaches: &'static str,
    /// What to fill in or know before adding.
    pub note: &'static str,
    pub form: Form,
}

/// Each was read from its publisher's own page on 2026-12-28. A handful on purpose: every line
/// here is one somebody has to keep true.
pub fn published() -> Vec<Published> {
    vec![
        Published {
            title: "Filesystem",
            publisher: "Model Context Protocol project",
            page: "https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem",
            reaches: "Reads and changes files in the folders you name, and no others by its own account.",
            note: "Put the folder in the place of /path/to/folder. npx downloads the program from npm.",
            form: Form::program(
                "filesystem",
                "npx",
                &["-y", "@modelcontextprotocol/server-filesystem", "/path/to/folder"],
            ),
        },
        Published {
            title: "Playwright",
            publisher: "Microsoft",
            page: "https://github.com/microsoft/playwright-mcp",
            reaches: "Drives a browser on this Mac, which can open any address. Its page says it is not a security boundary.",
            note: "npx downloads the newest version from npm each time it starts.",
            form: Form::program("playwright", "npx", &["@playwright/mcp@latest"]),
        },
        Published {
            title: "GitHub",
            publisher: "GitHub",
            page: "https://github.com/github/github-mcp-server",
            reaches: "What your GitHub token may reach: repositories, issues, pull requests.",
            note: "Its sign-in works only for apps GitHub knows, so give it a personal access token in a variable.",
            form: Form {
                token_env: "GITHUB_PERSONAL_ACCESS_TOKEN".into(),
                ..Form::remote("github", "https://api.githubcopilot.com/mcp/")
            },
        },
        Published {
            title: "Linear",
            publisher: "Linear",
            page: "https://linear.app/docs/mcp",
            reaches: "Finds, creates and updates issues, projects and comments you can reach in Linear.",
            note: "Has a sign-in: press Check after adding it.",
            form: Form::remote("linear", "https://mcp.linear.app/mcp"),
        },
        Published {
            title: "Notion",
            publisher: "Notion",
            page: "https://developers.notion.com/docs/get-started-with-mcp",
            reaches: "Reads and changes the pages you can reach in Notion.",
            note: "Has a sign-in: press Check after adding it.",
            form: Form::remote("notion", "https://mcp.notion.com/mcp"),
        },
        Published {
            title: "Sentry",
            publisher: "Sentry",
            page: "https://mcp.sentry.dev/",
            reaches: "The organisations, projects and issues you can reach in Sentry.",
            note: "Has a sign-in: press Check after adding it.",
            form: Form::remote("sentry", "https://mcp.sentry.dev/mcp"),
        },
    ]
}

/// A name in another tool's file. Nothing else of the entry is drawn until it is chosen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Elsewhere {
    pub name: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Choices {
    pub published: Vec<Published>,
    pub elsewhere: Vec<Elsewhere>,
}

/// A filled-in form, and what a person has to know that is not in it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Filled {
    pub form: Form,
    pub notes: Vec<String>,
}

struct Entry {
    shown: Elsewhere,
    kind: McpConfigKind,
    says: Value,
}

fn entries(root: &Path, home: &Path) -> Vec<Entry> {
    let mut all = Vec::new();
    for file in agent_runtime::instructions::discover_mcp(root, home) {
        // One that cannot be read says so under Project instructions, which reads the same files.
        let Ok(text) = std::fs::read_to_string(&file.path) else {
            continue;
        };
        let at = tervin_core::paths::abbreviate(&file.path);
        let owner = file.kind.owner();
        let mut take = |servers: &Value, source: String| {
            for (name, says) in servers.as_object().into_iter().flatten() {
                all.push(Entry {
                    shown: Elsewhere {
                        name: name.clone(),
                        source: source.clone(),
                    },
                    kind: file.kind,
                    says: says.clone(),
                });
            }
        };
        if file.kind == McpConfigKind::CodexToml {
            let table = toml::from_str::<toml::Table>(&text).unwrap_or_default();
            let servers = table.get("mcp_servers");
            let servers = servers.and_then(|s| serde_json::to_value(s).ok());
            take(&servers.unwrap_or_default(), format!("{at} ({owner})"));
            continue;
        }
        let file = serde_json::from_str::<Value>(&text).unwrap_or_default();
        take(&file["mcpServers"], format!("{at} ({owner})"));
        // Claude Code keeps a project's own under its folder, and two may share a name.
        for (folder, project) in file["projects"].as_object().into_iter().flatten() {
            let folder = tervin_core::paths::abbreviate(Path::new(folder));
            take(
                &project["mcpServers"],
                format!("{at}, for {folder} ({owner})"),
            );
        }
    }
    all
}

/// The one entry the person pressed Use on. The values in its `env` and `headers` are not
/// copied and not repeated: they are where the other tools keep their keys.
pub fn found(root: &Path, home: &Path, name: &str, source: &str) -> Result<Filled> {
    let entry = entries(root, home)
        .into_iter()
        .find(|e| e.shown.name == name && e.shown.source == source)
        .ok_or_else(|| refused(format!("`{name}` is not in {source} any more.")))?;
    translate(name, &entry.says, entry.kind).map_err(refused)
}

fn strings(list: &Value) -> Vec<String> {
    let list = list.as_array().into_iter().flatten();
    list.filter_map(|v| v.as_str().map(str::to_string))
        .collect()
}

fn translate(
    name: &str,
    entry: &Value,
    kind: McpConfigKind,
) -> std::result::Result<Filled, String> {
    let word = |key: &str| entry[key].as_str().unwrap_or_default().to_string();
    let mut notes = Vec::new();
    let mut form = Form {
        name: name.into(),
        command: word("command"),
        args: strings(&entry["args"]),
        ..Form::default()
    };
    form.transport = match word("type").as_str() {
        "sse" => "sse",
        "http" | "streamable-http" | "streamableHttp" => "http",
        "" | "stdio" if !form.command.is_empty() => "stdio",
        // Gemini CLI: `httpUrl` is the current transport and a bare `url` the older one.
        "" if !word("httpUrl").is_empty() => "http",
        "" if kind == McpConfigKind::GeminiSettings && !word("url").is_empty() => "sse",
        "" if !word("url").is_empty() => "http",
        _ => return Err(format!("`{name}` is of a kind Tervin does not pass on.")),
    }
    .into();
    if form.transport == "stdio" {
        let mut names: Vec<String> = strings(&entry["env_vars"]);
        names.extend(
            entry["env"]
                .as_object()
                .into_iter()
                .flatten()
                .map(|e| e.0.clone()),
        );
        if entry["env"].as_object().is_some_and(|env| !env.is_empty()) {
            notes.push(
                "The values of its variables were not copied. Tervin gives the server the ones \
                 named here from your login shell as a session starts."
                    .into(),
            );
        }
        names.retain(|n| is_variable_name(n));
        names.sort();
        names.dedup();
        form.env_from = names;
        if !word("cwd").is_empty() {
            notes.push("It asks for a folder to start in, which Tervin does not set.".into());
        }
    } else {
        form.url = Some(word("httpUrl"))
            .filter(|u| !u.is_empty())
            .unwrap_or_else(|| word("url"));
        form.token_env = word("bearer_token_env_var");
        for key in ["headers", "http_headers", "env_http_headers"] {
            for (header, value) in entry[key].as_object().into_iter().flatten() {
                // `Bearer ${NAME}` is a name and not a value, and is the same thing said here.
                let variable = value
                    .as_str()
                    .and_then(|v| v.strip_prefix("Bearer ${")?.strip_suffix('}'))
                    .filter(|v| is_variable_name(v));
                match variable {
                    Some(v) if header.eq_ignore_ascii_case("authorization") => {
                        form.token_env = v.into();
                    }
                    _ => notes.push(format!(
                        "Its header `{}` was not copied. A key belongs in a variable.",
                        plain(header, 80)
                    )),
                }
            }
        }
    }
    let whole = format!("{} {} {}", form.command, form.args.join(" "), form.url);
    if whole.contains("${") {
        notes.push("It holds ${…}, which Tervin passes on as it is written.".into());
    }
    if !form.args.is_empty() || form.url.contains('?') {
        notes.push(
            "Its arguments and address are copied as they are. Look for a key in them before you \
             add it: mcp.json would hold it too."
                .into(),
        );
    }
    Ok(Filled { form, notes })
}

// ------------------------------------------------------------------ a registry

/// One server a registry lists, in words of the registry's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Listed {
    pub name: String,
    pub version: String,
    pub description: String,
    /// Its own page as the registry has it, https only.
    pub page: Option<String>,
    /// One for each way to run or reach it that Tervin can write down.
    pub ways: Vec<Filled>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Page {
    /// What was asked, words searched for and all.
    pub asked: String,
    pub servers: Vec<Listed>,
    /// The registry has more than this page.
    pub more: bool,
}

/// An outsider's text for one line: no control character, and no longer than fits.
fn plain(text: &str, most: usize) -> String {
    let text: String = text.chars().filter(|c| !c.is_control()).collect();
    if text.chars().count() <= most {
        return text;
    }
    text.chars().take(most).chain(['…']).collect()
}

/// A package's name or version for a command line: nothing a program would read as an option.
fn package_word(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= 300
        && !text.starts_with('-')
        && text.bytes().all(|b| b.is_ascii_graphic())
}

/// What one page of the official registry's API (v0.1) says, read without trusting any of it.
pub fn read_page(asked: &Url, answer: &Value) -> std::result::Result<Page, String> {
    let list = answer["servers"]
        .as_array()
        .ok_or("That address does not answer as an MCP registry does.")?;
    let mut servers = Vec::new();
    for one in list.iter().take(100) {
        let server = &one["server"];
        let Some(name) = server["name"].as_str() else {
            continue;
        };
        let official = &one["_meta"]["io.modelcontextprotocol.registry/official"];
        if official["status"] == "deleted" {
            continue;
        }
        let packages = server["packages"].as_array().into_iter().flatten();
        let remotes = server["remotes"].as_array().into_iter().flatten();
        let short = short_name(name);
        let mut ways: Vec<Filled> = remotes
            .filter_map(|r| remote(&short, r))
            .chain(packages.filter_map(|p| package(&short, p)))
            .take(10)
            .collect();
        if official["status"] == "deprecated" {
            for way in &mut ways {
                way.notes
                    .insert(0, "The registry marks it as deprecated.".into());
            }
        }
        let page = [&server["websiteUrl"], &server["repository"]["url"]]
            .into_iter()
            .filter_map(Value::as_str)
            .find(|u| u.len() <= 300 && Url::parse(u).is_ok_and(|u| u.scheme() == "https"));
        servers.push(Listed {
            name: plain(name, 200),
            version: plain(server["version"].as_str().unwrap_or_default(), 40),
            description: plain(server["description"].as_str().unwrap_or_default(), 300),
            page: page.map(str::to_string),
            ways,
        });
    }
    let next = &answer["metadata"]["nextCursor"];
    Ok(Page {
        asked: asked.to_string(),
        servers,
        more: next.as_str().is_some_and(|c| !c.is_empty()),
    })
}

/// `io.github.someone/a-server` as a name for `mcp.json`.
fn short_name(name: &str) -> String {
    let last = name.rsplit('/').next().unwrap_or(name);
    let kept: String = last
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || "-_".contains(*c))
        .take(64)
        .collect();
    if kept.is_empty() {
        "server".into()
    } else {
        kept
    }
}

fn remote(name: &str, remote: &Value) -> Option<Filled> {
    let transport = match remote["type"].as_str()? {
        "streamable-http" => "http",
        "sse" => "sse",
        _ => return None,
    };
    let form = Form {
        transport: transport.into(),
        ..Form::remote(name, remote["url"].as_str()?)
    };
    // One with a `{part}` to fill in is an address only once it is, and `check` refuses the rest.
    if form.url.contains('{') || form.server().is_err() {
        return None;
    }
    let headers = remote["headers"].as_array().into_iter().flatten();
    let notes = headers
        .filter_map(|h| h["name"].as_str())
        .take(10)
        .map(|h| {
            if h.eq_ignore_ascii_case("authorization") {
                "It asks for a token: name the variable that holds it, or press Check after \
                 adding to see whether it has a sign-in."
                    .to_string()
            } else {
                format!(
                    "It asks for the header `{}`, which you would add to mcp.json yourself.",
                    plain(h, 80)
                )
            }
        })
        .collect();
    Some(Filled { form, notes })
}

fn package(name: &str, package: &Value) -> Option<Filled> {
    if package["transport"]["type"] != "stdio" {
        return None;
    }
    let id = package["identifier"].as_str().filter(|t| package_word(t))?;
    let version = package["version"].as_str().filter(|t| package_word(t));
    let at = |mark: &str| version.map_or_else(|| id.to_string(), |v| format!("{id}{mark}{v}"));
    let mut notes = Vec::new();
    let mut names = Vec::new();
    for variable in package["environmentVariables"]
        .as_array()
        .into_iter()
        .flatten()
        .take(50)
    {
        if let Some(n) = variable["name"].as_str().filter(|n| is_variable_name(n)) {
            names.push(n.to_string());
        }
    }
    let (command, mut args) = match package["registryType"].as_str()? {
        "npm" => ("npx", vec!["-y".to_string(), at("@")]),
        "pypi" => ("uvx", vec![at("==")]),
        "oci" => {
            let mut args: Vec<String> = ["run", "-i", "--rm"].map(String::from).into();
            for name in &names {
                args.extend(["-e".to_string(), name.clone()]);
            }
            args.push(id.to_string());
            ("docker", args)
        }
        // `dnx`, a bundle to unpack: nothing Tervin can write as one line and stand behind.
        _ => return None,
    };
    notes.push(format!(
        "{command} downloads it and runs it on this Mac with your access."
    ));
    for argument in package["packageArguments"]
        .as_array()
        .into_iter()
        .flatten()
        .take(50)
    {
        let flag = argument["name"]
            .as_str()
            .filter(|_| argument["type"] == "named");
        match argument["value"].as_str().filter(|v| !v.contains('{')) {
            Some(value) => {
                args.extend(flag.map(str::to_string));
                args.push(value.to_string());
            }
            None if argument["isRequired"] == true => {
                let what = flag
                    .or(argument["valueHint"].as_str())
                    .unwrap_or("one more argument");
                notes.push(format!("It needs `{}` filled in.", plain(what, 80)));
            }
            None => {}
        }
    }
    if package["runtimeArguments"]
        .as_array()
        .is_some_and(|a| !a.is_empty())
    {
        notes.push(format!(
            "The registry lists arguments for {command} itself, which are not filled in here."
        ));
    }
    let form = Form {
        name: name.into(),
        transport: "stdio".into(),
        command: command.into(),
        args,
        env_from: names,
        ..Form::default()
    };
    form.server().ok()?;
    // Drawn in one line each, where a control character would hide what follows it.
    if form
        .args
        .iter()
        .any(|a| a.len() > 300 || a.chars().any(char::is_control))
    {
        return None;
    }
    Some(Filled { form, notes })
}

// ------------------------------------------------------------------ the window's commands

fn file() -> PathBuf {
    McpConfig::path()
}

async fn viewed(state: &Arc<AppState>) -> Result<View> {
    let sign_ins = Arc::clone(&state.mcp_sign_ins);
    blocking(move || Ok(view(&file(), &sign_ins))).await
}

fn said(why: String) -> CommandError {
    refused(why)
}

#[tauri::command]
pub async fn mcp_servers(state: State<'_, Arc<AppState>>) -> Result<View> {
    viewed(state.inner()).await
}

#[tauri::command]
pub async fn mcp_server_add(state: State<'_, Arc<AppState>>, form: Form) -> Result<View> {
    let state = state.inner();
    let sign_ins = Arc::clone(&state.mcp_sign_ins);
    blocking(move || {
        add(&file(), &form)?;
        sign_ins.audit("user", format!("MCP server: {}", form.name.trim()), "added");
        Ok(())
    })
    .await?;
    viewed(state).await
}

/// Take a server out, and end its sign-in where no other entry is for the same address.
#[tauri::command]
pub async fn mcp_server_remove(
    state: State<'_, Arc<AppState>>,
    name: String,
    rev: String,
) -> Result<Option<Revoked>> {
    take_out(&file(), &state.mcp_sign_ins, &name, &rev).await
}

pub async fn take_out(
    path: &Path,
    sign_ins: &SignIns,
    name: &str,
    rev: &str,
) -> Result<Option<Revoked>> {
    let (was, left) = {
        let (path, name, rev) = (path.to_path_buf(), name.to_string(), rev.to_string());
        blocking(move || remove(&path, &name, &rev)).await?
    };
    sign_ins.audit("user", format!("MCP server: {name}"), "removed");
    let Some(url) = was.checked_url().filter(|_| was.is_remote()) else {
        return Ok(None);
    };
    let shared = left
        .servers
        .values()
        .any(|s| s.checked_url().as_ref() == Some(&url));
    if shared || !sign_ins.drawn().map_err(said)?.contains_key(&url) {
        return Ok(None);
    }
    sign_ins.sign_out(&url).await.map(Some).map_err(said)
}

#[tauri::command]
pub async fn mcp_server_older(
    state: State<'_, Arc<AppState>>,
    name: String,
    rev: String,
) -> Result<View> {
    blocking(move || set_older(&file(), &name, &rev)).await?;
    viewed(state.inner()).await
}

/// Ask one server, and read its sign-in where it wants one. Opens nothing.
#[tauri::command]
pub async fn mcp_look(state: State<'_, Arc<AppState>>, name: String, rev: String) -> Result<Found> {
    let server = blocking(move || named(&file(), &name, &rev)).await?;
    state.mcp_sign_ins.look(&server).await.map_err(said)
}

/// The press on the sheet: opens the browser at the address it drew, and answers once the person
/// is signed in, has said no, or five minutes went by.
#[tauri::command]
pub async fn mcp_sign_in(
    state: State<'_, Arc<AppState>>,
    ticket: String,
    client_id: Option<String>,
) -> Result<View> {
    let open = |url: &Url| {
        tauri_plugin_opener::open_url(url.as_str(), None::<&str>)
            .map_err(|_| "macOS did not open your browser.".to_string())
    };
    state
        .mcp_sign_ins
        .sign_in(&ticket, client_id, open)
        .await
        .map_err(said)?;
    viewed(state.inner()).await
}

#[tauri::command]
pub fn mcp_sign_in_cancel(state: State<'_, Arc<AppState>>) {
    state.mcp_sign_ins.cancel();
}

#[tauri::command]
pub async fn mcp_sign_out(state: State<'_, Arc<AppState>>, id: String) -> Result<Revoked> {
    let drawn = state.mcp_sign_ins.drawn().map_err(said)?;
    let url = drawn
        .into_keys()
        .find(|url| id_of(url) == id)
        .ok_or_else(|| refused("There is no such sign-in any more."))?;
    state.mcp_sign_ins.sign_out(&url).await.map_err(said)
}

/// The list as it stands without asking anybody: what is written here, and names in files.
#[tauri::command]
pub async fn mcp_choices(state: State<'_, Arc<AppState>>) -> Result<Choices> {
    let root = state.project_root();
    blocking(move || {
        let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"));
        Ok(Choices {
            published: published(),
            elsewhere: entries(&root, &home).into_iter().map(|e| e.shown).collect(),
        })
    })
    .await
}

#[tauri::command]
pub async fn mcp_choice_found(
    state: State<'_, Arc<AppState>>,
    name: String,
    source: String,
) -> Result<Filled> {
    let root = state.project_root();
    blocking(move || {
        let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"));
        found(&root, &home, &name, &source)
    })
    .await
}

/// One `GET` of the registry at `address`, on the person's press. The address is theirs: Tervin
/// suggests none.
#[tauri::command]
pub async fn mcp_registry_read(
    state: State<'_, Arc<AppState>>,
    address: String,
    words: String,
) -> Result<Page> {
    let reach = state.mcp_sign_ins.reach();
    let (asked, answer) = reach.registry(&address, &words).await.map_err(said)?;
    read_page(&asked, &answer).map_err(said)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn adding_and_removing_leaves_the_rest_of_the_file_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mcp.json");
        let before = r#"{
  "zeta": 18446744073709551617,
  "//": "mine",
  "mcpServers": {
    "b": {
      "command": "b-server",
      "x-mine": [
        true,
        null
      ],
      "args": [
        "--k"
      ]
    },
    "a": {
      "command": "a-server"
    }
  },
  "alpha": {}
}
"#;
        std::fs::write(&path, before).unwrap();
        let form = Form::remote("far", "https://mcp.example.com/mcp");
        add(&path, &form).unwrap();
        let after = std::fs::read_to_string(&path).unwrap();
        assert!(after.contains("\"url\": \"https://mcp.example.com/mcp\""));
        assert!(after.find("\"b\"") < after.find("\"a\""), "{after}");
        // The same name again is refused and changes nothing.
        assert!(add(&path, &Form::program("a", "other", &[])).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), after);

        let rev = |name: &str| revision(&McpConfig::read(&path).unwrap().servers[name]);
        let drawn = rev("far");
        set_older(&path, "far", &drawn).unwrap();
        // Drawn before that change, a press does nothing now: the name could be another server's.
        assert!(remove(&path, "far", &drawn).is_err());
        assert!(set_older(&path, "far", &drawn).is_err());
        assert!(named(&path, "far", &rev("far")).unwrap().is_older());
        remove(&path, "far", &rev("far")).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), before);
    }

    #[test]
    fn a_file_that_cannot_be_used_is_not_written_over() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mcp.json");
        for broken in ["{", r#"{"mcpServers": {"a": {"type": "carrier-pigeon"}}}"#] {
            std::fs::write(&path, broken).unwrap();
            assert!(add(&path, &Form::program("n", "x", &[])).is_err());
            assert_eq!(std::fs::read_to_string(&path).unwrap(), broken);
        }
    }

    #[test]
    fn every_server_that_comes_with_the_app_can_be_added_and_names_its_publishers_page() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mcp.json");
        for one in published() {
            assert!(one.page.starts_with("https://"), "{}", one.title);
            assert!(!one.reaches.is_empty() && !one.publisher.is_empty());
            add(&path, &one.form).unwrap();
        }
    }

    #[test]
    fn an_entry_of_another_tool_is_read_without_its_secrets() {
        let (root, home) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        std::fs::write(
            root.path().join(".mcp.json"),
            r#"{"mcpServers": {
                "prog": {"command": "npx", "args": ["thing"], "env": {"API_KEY": "sk-hidden"}},
                "far": {"type": "sse", "url": "https://a.example/sse",
                        "headers": {"X-Key": "hidden-too", "Authorization": "Bearer ${MY_TOKEN}"}}
            }}"#,
        )
        .unwrap();
        std::fs::create_dir_all(home.path().join(".codex")).unwrap();
        std::fs::write(
            home.path().join(".codex/config.toml"),
            "[mcp_servers.cod]\nurl = \"https://c.example/mcp\"\nbearer_token_env_var = \"COD\"\n",
        )
        .unwrap();
        std::fs::create_dir_all(home.path().join(".gemini")).unwrap();
        std::fs::write(
            home.path().join(".gemini/settings.json"),
            r#"{"mcpServers": {"old": {"url": "https://g.example/sse"}, "new": {"httpUrl": "https://g.example/mcp"}}}"#,
        )
        .unwrap();

        std::fs::write(
            home.path().join(".claude.json"),
            r#"{"projects": {"/p/alpha": {"mcpServers": {"docs": {"command": "a"}}},
                             "/p/beta": {"mcpServers": {"docs": {"command": "b"}}}}}"#,
        )
        .unwrap();

        let all = entries(root.path(), home.path());
        // Two projects' servers of one name are two choices, and each gives its own.
        for (folder, command) in [("/p/alpha", "a"), ("/p/beta", "b")] {
            let mut docs = all.iter().filter(|e| e.shown.name == "docs");
            let one = docs.find(|e| e.shown.source.contains(folder)).unwrap();
            let got = found(root.path(), home.path(), "docs", &one.shown.source).unwrap();
            assert_eq!(got.form.command, command);
        }
        let get = |name: &str| {
            let one = &all.iter().find(|e| e.shown.name == name).unwrap().shown;
            found(root.path(), home.path(), name, &one.source).unwrap()
        };
        let prog = get("prog");
        assert_eq!(prog.form.env_from, ["API_KEY"]);
        let far = get("far");
        assert_eq!(
            (&*far.form.transport, &*far.form.token_env),
            ("sse", "MY_TOKEN")
        );
        for one in [&prog, &far] {
            let text = serde_json::to_string(one).unwrap();
            assert!(!text.contains("hidden"), "{text}");
        }
        assert_eq!(get("cod").form.token_env, "COD");
        assert_eq!(get("old").form.transport, "sse");
        assert_eq!(get("new").form.transport, "http");
    }

    #[test]
    fn a_registry_page_becomes_forms_and_nothing_a_program_would_misread() {
        let env = json!([{"name": "TOKEN", "isSecret": true}, {"name": "A=b"}]);
        let entry = |package: Value| {
            json!({"server": {"name": "io.github.x/srv", "description": "d\u{7}", "version": "1",
                    "packages": [package]}})
        };
        let npm = |id: &str| {
            entry(
                json!({"registryType": "npm", "identifier": id, "version": "1.2.3",
                "transport": {"type": "stdio"}, "environmentVariables": env,
                "packageArguments": [{"type": "named", "name": "--root", "isRequired": true},
                                     {"type": "positional", "value": "serve"}]}),
            )
        };
        let answer = json!({"servers": [
            npm("@x/srv"),
            npm("--eval=evil"),
            {"server": {"name": "far", "websiteUrl": "javascript:alert(1)", "remotes": [
                {"type": "streamable-http", "url": "https://far.example/mcp"},
                {"type": "sse", "url": "http://far.example/sse"},
                {"type": "streamable-http", "url": "https://{tenant}.example/mcp"}]}},
            {"server": {"name": "gone"},
             "_meta": {"io.modelcontextprotocol.registry/official": {"status": "deleted"}}},
        ], "metadata": {"nextCursor": "x"}});
        let page = read_page(
            &Url::parse("https://r.example/v0.1/servers").unwrap(),
            &answer,
        );
        let page = page.unwrap();
        assert!(page.more);
        assert_eq!(page.servers.len(), 3);
        let first = &page.servers[0];
        assert_eq!(first.description, "d");
        let way = &first.ways[0];
        assert_eq!(way.form.name, "srv");
        assert_eq!(way.form.args, ["-y", "@x/srv@1.2.3", "serve"]);
        assert_eq!(way.form.env_from, ["TOKEN"]);
        assert!(way.notes.iter().any(|n| n.contains("--root")));
        assert!(page.servers[1].ways.is_empty());
        let far = &page.servers[2];
        assert_eq!((far.ways.len(), &far.page), (1, &None));
        assert!(read_page(&Url::parse("https://r.example/").unwrap(), &json!([])).is_err());
    }
}
