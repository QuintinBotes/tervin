//! Which app a web address opens in (#1003).
//!
//! The address comes from anybody and the app only from the person: a rule names an application
//! they picked. The address is parsed once, and what is matched is what is handed over, as one
//! argument of an argument vector and never through a shell.

use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use tauri::{State, Url};

/// The `kv` row holding the rules. Not mirrored in `settings.toml`: a file a program can write must
/// not name a program Tervin starts.
pub const KEY: &str = "web_links";

/// Held over a read and its write, so two windows cannot each drop the other's rule.
static CHANGING: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Rule {
    site: String,
    /// The application bundle.
    app: PathBuf,
}

/// One rule, as Settings draws it.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct RuleRow {
    pub site: String,
    pub name: String,
    pub app: String,
    /// Whether the app was there when this was read.
    pub found: bool,
}

/// What a site's text means. `under` is a `*.` in front: the host and every host below it.
struct Site {
    under: bool,
    host: String,
    port: Option<u16>,
    /// With no slash at its end, so the whole site is an empty path.
    path: String,
}

impl Site {
    fn read(text: &str) -> Option<Self> {
        let (under, rest) = match text.strip_prefix("*.") {
            Some(rest) => (true, rest),
            None => (false, text),
        };
        if rest.contains(|c: char| c.is_whitespace() || c.is_control() || "*@?#\\".contains(c)) {
            return None;
        }
        // By the parser that reads the address, so both spell a host one way.
        let url = Url::parse(&format!("https://{rest}")).ok()?;
        Some(Self {
            under,
            host: url.host_str()?.to_string(),
            port: url.port(),
            path: url.path().trim_end_matches('/').to_string(),
        })
    }

    fn holds(&self, url: &Url) -> bool {
        let Some(host) = url.host_str() else {
            return false;
        };
        let host_fits = host == self.host
            || (self.under
                && host
                    .strip_suffix(&self.host)
                    .is_some_and(|above| above.ends_with('.')));
        let path_fits = url
            .path()
            .strip_prefix(&self.path)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'));
        host_fits && path_fits && self.port.is_none_or(|port| url.port() == Some(port))
    }

    /// The more exact of two that hold wins, so the order of the rules means nothing.
    fn exactness(&self) -> (bool, usize, bool, usize) {
        (
            !self.under,
            self.host.len(),
            self.port.is_some(),
            self.path.len(),
        )
    }

    fn text(&self) -> String {
        let star = if self.under { "*." } else { "" };
        let port = self.port.map(|p| format!(":{p}")).unwrap_or_default();
        format!("{star}{}{port}{}", self.host, self.path)
    }
}

/// The address, when it is one a browser is for.
fn web_address(url: &str) -> Option<Url> {
    Url::parse(url)
        .ok()
        .filter(|url| matches!(url.scheme(), "http" | "https"))
}

fn rule_for<'a>(rules: &'a [Rule], url: &Url) -> Option<&'a Rule> {
    rules
        .iter()
        .filter_map(|rule| Some((Site::read(&rule.site)?, rule)))
        .filter(|(site, _)| site.holds(url))
        .max_by_key(|(site, _)| site.exactness())
        .map(|(_, rule)| rule)
}

fn read(store: &block_engine::Store) -> Result<Vec<Rule>> {
    match store.kv_get(KEY).map_err(CommandError::from)? {
        None => Ok(Vec::new()),
        Some(text) => serde_json::from_str(&text).map_err(|e| {
            CommandError::new(
                "web_links",
                format!("The rules for web addresses could not be read: {e}"),
            )
        }),
    }
}

fn is_application(app: &Path) -> bool {
    app.is_absolute()
        && app.extension().is_some_and(|ext| ext == "app")
        && app.join("Contents/Info.plist").is_file()
}

fn name_of(app: &Path) -> String {
    app.file_stem()
        .unwrap_or(app.as_os_str())
        .to_string_lossy()
        .into_owned()
}

fn rows(rules: &[Rule]) -> Vec<RuleRow> {
    rules
        .iter()
        .map(|rule| RuleRow {
            site: rule.site.clone(),
            name: name_of(&rule.app),
            app: rule.app.display().to_string(),
            found: is_application(&rule.app),
        })
        .collect()
}

fn set(store: &block_engine::Store, site: &str, app: Option<&str>) -> Result<Vec<RuleRow>> {
    let refuse = |why: &str| Err(CommandError::new("web_link_rule", why));
    let typed = site.trim();
    let typed = typed
        .strip_prefix("https://")
        .or_else(|| typed.strip_prefix("http://"))
        .unwrap_or(typed);
    let Some(site) = Site::read(typed).map(|site| site.text()) else {
        return refuse(
            "Type a site, such as github.com, *.example.com for every site under it, or \
             github.com/acme for one part of it.",
        );
    };
    let app = match app.map(PathBuf::from) {
        Some(app) if !is_application(&app) => {
            return refuse("That is not an application, so the rule was not saved.")
        }
        app => app,
    };
    let _one = CHANGING.lock();
    let mut rules = read(store)?;
    rules.retain(|rule| rule.site != site);
    rules.extend(app.map(|app| Rule { site, app }));
    rules.sort_by(|a, b| a.site.cmp(&b.site));
    let text = serde_json::to_string(&rules).map_err(|e| CommandError::new("web_links", e))?;
    store.kv_set(KEY, &text).map_err(CommandError::from)?;
    Ok(rows(&rules))
}

/// The rules, and whether each one's app is still there.
#[tauri::command]
pub async fn web_link_rules(state: State<'_, Arc<AppState>>) -> Result<Vec<RuleRow>> {
    let store = state.store.clone();
    blocking(move || Ok(rows(&read(&store)?))).await
}

/// Open `site` in `app` from now on, or with no app by no rule.
#[tauri::command]
pub async fn web_link_rule_set(
    state: State<'_, Arc<AppState>>,
    site: String,
    app: Option<String>,
) -> Result<Vec<RuleRow>> {
    let store = state.store.clone();
    blocking(move || set(&store, &site, app.as_deref())).await
}

/// `open` with the app and the address as two arguments. The address begins with its scheme, so it
/// is no option, and from `/` there is no file of that name it could be taken for.
fn opener(app: &Path, url: &Url) -> Command {
    let mut command = Command::new("/usr/bin/open");
    command
        .arg("-a")
        .arg(app)
        .arg(url.as_str())
        .current_dir("/")
        .stdin(Stdio::null());
    command
}

fn start(app: &Path, url: &Url) -> std::result::Result<(), String> {
    let done = opener(app, url).output().map_err(|e| e.to_string())?;
    if done.status.success() {
        return Ok(());
    }
    Err(String::from_utf8_lossy(&done.stderr).trim().to_string())
}

/// Open `url` by its rule, or answer false where there is none and the default browser is the answer.
///
/// `ask` is put a sentence when the app cannot take it, and `browser` is used only on its yes.
fn open_by_rule(
    rules: &[Rule],
    url: &str,
    start: impl Fn(&Path, &Url) -> std::result::Result<(), String>,
    ask: impl Fn(&str) -> bool,
    browser: impl Fn(&Url) -> Result<()>,
) -> Result<bool> {
    let Some(url) = web_address(url) else {
        return Ok(false);
    };
    let Some(rule) = rule_for(rules, &url) else {
        return Ok(false);
    };
    let name = name_of(&rule.app);
    let why = if is_application(&rule.app) {
        match start(&rule.app, &url) {
            Ok(()) => return Ok(true),
            Err(why) => format!("{name} did not open the address. {why}"),
        }
    } else {
        format!("{name} is not at {} any more.", rule.app.display())
    };
    if ask(&format!(
        "{why}\n\nYour rule for {} in Settings opens it there. Open it in your default browser?",
        rule.site
    )) {
        browser(&url)?;
    }
    Ok(true)
}

/// Open a web address in the app a rule names. `false`: no rule, so the caller opens it as always.
#[tauri::command]
pub async fn web_link_open(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    url: String,
) -> Result<bool> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    let state = Arc::clone(&state);
    blocking(move || {
        open_by_rule(
            &read(&state.store)?,
            &url,
            start,
            |why| {
                window
                    .dialog()
                    .message(why)
                    .parent(&window)
                    .title("The address was not opened")
                    .kind(MessageDialogKind::Warning)
                    .buttons(MessageDialogButtons::OkCancelCustom(
                        "Open in default browser".into(),
                        "Cancel".into(),
                    ))
                    .blocking_show()
            },
            |url| {
                tauri_plugin_opener::open_url(url.as_str(), None::<&str>)
                    .map_err(|e| CommandError::new("open_failed", e))
            },
        )
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn rule(site: &str, app: &str) -> Rule {
        Rule {
            site: site.into(),
            app: app.into(),
        }
    }

    fn chosen(rules: &[Rule], url: &str) -> Option<String> {
        rule_for(rules, &web_address(url)?).map(|rule| name_of(&rule.app))
    }

    #[test]
    fn the_most_exact_rule_takes_the_address_and_a_lookalike_takes_none() {
        let rules = [
            rule("*.example.com", "/A/Wide.app"),
            rule("github.com/acme", "/A/Work.app"),
            rule("github.com", "/A/Home.app"),
            rule("docs.example.com", "/A/Docs.app"),
            rule("localhost:3000", "/A/Dev.app"),
        ];
        for (url, app) in [
            ("https://github.com/", Some("Home")),
            ("https://GitHub.com/acme/repo?q=1#x", Some("Work")),
            ("http://github.com/acme", Some("Work")),
            ("https://github.com/acme-evil/x", Some("Home")),
            ("https://github.com:443/x", Some("Home")),
            ("https://a.b.example.com/", Some("Wide")),
            ("https://example.com/", Some("Wide")),
            ("https://docs.example.com/", Some("Docs")),
            ("http://localhost:3000/x", Some("Dev")),
            ("http://localhost:3001/x", None),
            ("https://notgithub.com/", None),
            ("https://evilexample.com/", None),
            ("https://github.com.evil.test/", None),
            ("https://github.com@evil.test/", None),
            ("https://evil.test/github.com", None),
            ("https://gist.github.com/", None),
        ] {
            assert_eq!(chosen(&rules, url).as_deref(), app, "{url}");
        }
    }

    #[test]
    fn only_a_web_address_is_opened_by_a_rule() {
        let rules = [rule("github.com", "/A/Home.app")];
        for url in [
            "file://github.com/etc/passwd",
            "ftp://github.com/",
            "javascript:github.com",
            "mailto:me@github.com",
            "-a Terminal",
            "github.com",
            "",
        ] {
            let opened = open_by_rule(
                &rules,
                url,
                |_, _| panic!("{url} was handed to an app"),
                |_| panic!("{url} raised a question"),
                |_| panic!("{url} was handed to the browser"),
            );
            assert!(!opened.unwrap(), "{url}");
        }
    }

    #[test]
    fn a_hostile_address_is_one_argument_and_no_shell_is_named() {
        let url =
            web_address("https://github.com/$(touch pwned);'x' \"y\" --args -a Terminal").unwrap();
        let command = opener(Path::new("/A/My Browser.app"), &url);
        assert_eq!(command.get_program(), "/usr/bin/open");
        let args: Vec<_> = command.get_args().map(|a| a.to_str().unwrap()).collect();
        assert_eq!(args.len(), 3);
        assert_eq!(&args[..2], ["-a", "/A/My Browser.app"]);
        assert!(args[2].starts_with("https://github.com/") && !args[2].contains([' ', '"']));
    }

    fn application(dir: &Path, name: &str) -> PathBuf {
        let app = dir.join(format!("{name}.app"));
        std::fs::create_dir_all(app.join("Contents")).unwrap();
        std::fs::write(app.join("Contents/Info.plist"), "").unwrap();
        app
    }

    #[test]
    fn an_app_that_is_gone_or_refuses_is_said_and_the_browser_opens_only_on_a_yes() {
        let dir = tempfile::tempdir().unwrap();
        let here = Rule {
            site: "github.com".into(),
            app: application(dir.path(), "Here"),
        };
        let gone = rule("github.com", "/nowhere/Gone.app");
        for (rule, starts, said) in [
            (&here, Ok(()), None),
            (
                &here,
                Err("No.".to_string()),
                Some("Here did not open the address. No."),
            ),
            (
                &gone,
                Ok(()),
                Some("Gone is not at /nowhere/Gone.app any more."),
            ),
        ] {
            for yes in [true, false] {
                let (asked, browsed) = (RefCell::new(None), RefCell::new(false));
                let handled = open_by_rule(
                    std::slice::from_ref(rule),
                    "https://github.com/x",
                    |_, _| starts.clone(),
                    |why| {
                        *asked.borrow_mut() = Some(why.to_string());
                        yes
                    },
                    |_| {
                        *browsed.borrow_mut() = true;
                        Ok(())
                    },
                );
                // Handled either way: the window must not open it a second time after a no.
                assert!(handled.unwrap());
                let asked = asked.into_inner();
                assert_eq!(asked.is_some(), said.is_some());
                assert!(asked
                    .unwrap_or_default()
                    .starts_with(said.unwrap_or_default()));
                assert_eq!(browsed.into_inner(), yes && said.is_some());
            }
        }
    }

    #[test]
    fn a_rule_is_stored_only_for_a_site_and_an_application() {
        let store = block_engine::Store::open_in_memory().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let app = application(dir.path(), "Here");
        let app = app.to_str().unwrap();
        for site in [
            "",
            "  ",
            "*",
            "a b",
            "me@github.com",
            "github.com?x=1",
            "a*.com",
        ] {
            assert!(set(&store, site, Some(app)).is_err(), "{site:?}");
        }
        for app in ["Safari", "/bin/sh", "/nowhere/Gone.app", ""] {
            assert!(set(&store, "github.com", Some(app)).is_err(), "{app:?}");
        }
        assert_eq!(store.kv_get(KEY).unwrap(), None);

        let stored = set(&store, " https://GitHub.com/ ", Some(app)).unwrap();
        assert_eq!(
            (stored[0].site.as_str(), stored[0].name.as_str()),
            ("github.com", "Here")
        );
        assert!(stored[0].found);
        assert_eq!(set(&store, "github.com", Some(app)).unwrap().len(), 1);
        assert!(set(&store, "github.com", None).unwrap().is_empty());
        assert!(crate::commands::write_setting(&store, KEY, "[]").is_err());
    }
}
