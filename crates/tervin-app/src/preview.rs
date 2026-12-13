//! `tervin preview open <address>`: a page on this machine, in a process of its own.
//!
//! Spec 034. The preview is a second process and not a second window of the workspace,
//! and that is the whole design. Up to Tauri 2.11.5, a page in any webview of Tervin's own
//! process could ask the Channel transport for replies meant for the main window, which is
//! how terminal bytes arrive, and no capability file stood in the way of that request;
//! 2.11.6 scopes them to their webview. A process that never starts Tauri has no such
//! transport on any version: this one registers no IPC handler and no custom protocol, so
//! the page has nothing of Tervin's to call.
//!
//! What it holds. A page reaches the address its window was opened for, and any other on
//! this machine only where the person named it with `--also`: every frame, every load, by
//! whatever route (`preview_window.rs`, spec 044). Nothing is kept: the data store is
//! non-persistent and there is no import. `window.open`, downloads, uploads, the camera,
//! the microphone and sign-in prompts are refused, and nobody is asked. On a macOS before
//! 14 the loads are not held, and the window's title says so.

use tauri::Url;

/// Turn what was typed into the address to open, or the sentence that refuses it.
///
/// `3000`, `localhost:3000` and `http://127.0.0.1:3000/app` are the three things a
/// person types after starting a dev server, so all three are read.
pub fn address(typed: &str) -> Result<Url, String> {
    let typed = typed.trim();
    let spelled = if !typed.is_empty() && typed.bytes().all(|b| b.is_ascii_digit()) {
        format!("http://localhost:{typed}/")
    } else if typed.contains("://") {
        typed.to_string()
    } else {
        format!("http://{typed}")
    };
    let url = Url::parse(&spelled).map_err(|e| format!("`{typed}` is not an address: {e}"))?;
    if on_this_machine(&url) {
        Ok(url)
    } else {
        Err(format!(
            "`{typed}` is not on this machine. The preview opens localhost, 127.0.0.1 and \
             [::1] only; open anything else in your browser."
        ))
    }
}

/// Whether an address is a page served from this machine.
pub fn on_this_machine(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        // `[::1]` keeps its brackets: `host_str` reports an IPv6 host as the URL wrote it.
        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
}

/// One address a window may reach: a host as the URL wrote it, and a port.
///
/// The exact one. Two dev servers on one machine are two sites, because a form posted to
/// the second changes things there; and `127.0.0.1:3000` and `[::1]:3000` may be two
/// programs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Site {
    pub host: String,
    pub port: u16,
}

impl Site {
    pub fn of(url: &Url) -> Option<Site> {
        on_this_machine(url).then_some(())?;
        Some(Site {
            host: url.host_str()?.to_string(),
            port: url.port_or_known_default()?,
        })
    }

    /// The start of every URL on this site, in the spelling of WebKit's content rules. A
    /// URL leaves out the port its scheme implies, so each scheme has a filter of its own.
    pub fn filters(&self) -> impl Iterator<Item = String> + '_ {
        let host = self
            .host
            .replace('.', "\\.")
            .replace('[', "\\[")
            .replace(']', "\\]");
        [("http", 80), ("https", 443), ("ws", 80), ("wss", 443)]
            .into_iter()
            .map(move |(scheme, implied)| match self.port {
                port if port == implied => format!("^{scheme}://{host}/"),
                port => format!("^{scheme}://{host}:{port}/"),
            })
    }
}

impl std::fmt::Display for Site {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}:{}", self.host, self.port)
    }
}

/// Whether the page may go there, asked for every frame.
///
/// `about:` is a step a frame takes on its way somewhere and not a destination. `file:`,
/// `data:` and every address this window was not opened for are refused.
pub fn may_navigate(to: &str, sites: &[Site]) -> bool {
    Url::parse(to).is_ok_and(|url| {
        url.scheme() == "about" || Site::of(&url).is_some_and(|site| sites.contains(&site))
    })
}

/// The window's title: Tervin's words and the address, never the page's own title.
///
/// A page writes its title, so showing it here would let a page name the window it is
/// in. The address is the one thing in this bar the page cannot choose freely.
pub fn title(shown: &Url, refused: Option<&str>, guarded: bool) -> String {
    let place = match shown.port() {
        Some(port) => format!("{}:{port}", shown.host_str().unwrap_or_default()),
        None => shown.host_str().unwrap_or_default().to_string(),
    };
    let mut title = format!("Tervin preview · {place}{} · nothing is kept", shown.path());
    if !guarded {
        title.push_str(" · this page may load from the internet");
    }
    if let Some(refused) = refused {
        title.push_str(&format!(" · refused: {refused}"));
    }
    title
}

/// What was refused and why: its host, or its scheme when it has none. Never the rest of
/// the address, where a page or a person may have put a secret.
pub fn refusal(to: &str) -> String {
    let url = Url::parse(to).ok();
    if let Some(site) = url.as_ref().and_then(Site::of) {
        return format!("{site} was not opened with this window (--also {site} allows it)");
    }
    let name = match &url {
        Some(url) => url
            .host_str()
            .map(str::to_string)
            .unwrap_or_else(|| format!("a {}: address", url.scheme())),
        None => "that address".to_string(),
    };
    format!("{name} is not on this machine")
}

/// The address to open and every site the window may reach, from what was typed after
/// `open`. `None` is a line that does not read, which is answered with the usage.
fn opened(typed: &[String]) -> Option<Result<(Url, Vec<Site>), String>> {
    let (mut page, mut also) = (None, Vec::new());
    let mut words = typed.iter();
    while let Some(word) = words.next() {
        if word == crate::cli::ALSO_FLAG {
            also.push(words.next()?);
        } else if word.starts_with('-') || page.replace(word).is_some() {
            return None;
        }
    }
    let page = page?;
    Some((|| {
        let url = address(page)?;
        let mut sites = Vec::new();
        for url in std::iter::once(Ok(url.clone())).chain(also.into_iter().map(|a| address(a))) {
            sites.extend(Site::of(&url?));
        }
        Ok((url, sites))
    })())
}

/// `tervin preview open <address>`. Answers before the app starts, for `ctl`'s reason
/// and one more: the process this runs in must never hold a Tauri context.
pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    if first != crate::cli::WORD_PREVIEW {
        return None;
    }
    let opened = match rest.split_first() {
        Some((verb, typed)) if verb == crate::cli::VERB_PREVIEW_OPEN => opened(typed),
        _ => None,
    };
    match opened {
        Some(Ok((url, sites))) => Some(show(url, sites)),
        Some(Err(problem)) => {
            eprintln!("tervin preview: {problem}");
            Some(crate::cli::EXIT_FAILED)
        }
        None => {
            eprint!("{}", crate::cli::word_usage(&crate::cli::PREVIEW));
            Some(crate::cli::EXIT_USAGE)
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn show(_url: Url, _sites: Vec<Site>) -> i32 {
    eprintln!("tervin preview: built for macOS only so far.");
    crate::cli::EXIT_FAILED
}

#[cfg(target_os = "macos")]
use crate::preview_window::show;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_port_a_host_and_a_whole_address_all_open_this_machine() {
        let opened = |typed: &str| address(typed).map(|url| url.to_string());
        assert_eq!(opened("3000"), Ok("http://localhost:3000/".to_string()));
        assert_eq!(
            opened("localhost:5173"),
            Ok("http://localhost:5173/".to_string())
        );
        assert_eq!(
            opened("https://127.0.0.1:8443/app?x=1"),
            Ok("https://127.0.0.1:8443/app?x=1".to_string())
        );
        assert_eq!(opened("[::1]:8080"), Ok("http://[::1]:8080/".to_string()));
        // A name before the `@` is a user name and not a host: this is localhost, and
        // the title shows the host and never the user name, so it cannot pass as another.
        let dressed = address("http://example.com:80@localhost:3000/").unwrap();
        assert_eq!(dressed.host_str(), Some("localhost"));
        assert!(!title(&dressed, None, true).contains("example.com"));
    }

    #[test]
    fn an_address_off_this_machine_is_refused_before_any_window_opens() {
        for typed in [
            "example.com",
            "https://example.com",
            "http://localhost.example.com:3000",
            "http://127.0.0.1.example.com",
            "file:///etc/passwd",
            "",
        ] {
            assert!(address(typed).is_err(), "{typed:?} was opened");
        }
    }

    fn site(typed: &str) -> Site {
        Site::of(&address(typed).unwrap()).unwrap()
    }

    #[test]
    fn a_page_may_go_only_to_this_machine_in_any_frame() {
        let sites = [site("3000"), site("[::1]:3000")];
        assert!(may_navigate("http://localhost:3000/next", &sites));
        assert!(may_navigate("http://[::1]:3000/", &sites));
        assert!(may_navigate("about:blank", &sites));
        for to in [
            "https://example.com/",
            "file:///etc/passwd",
            "data:text/html,<p>hi</p>",
            "javascript:alert(1)",
            "tauri://localhost/",
            "ipc://localhost/pty_write",
            "not an address",
        ] {
            assert!(!may_navigate(to, &sites), "{to:?} was allowed");
        }
    }

    #[test]
    fn a_page_may_go_to_another_port_only_where_the_person_named_it() {
        let reach = |line: &[&str]| {
            let typed: Vec<String> = line.iter().map(|w| w.to_string()).collect();
            opened(&typed).map(|read| read.map(|(url, sites)| (url.to_string(), sites)))
        };
        let (url, sites) = reach(&["3000"]).unwrap().unwrap();
        assert_eq!(url, "http://localhost:3000/");
        assert!(!may_navigate("http://localhost:4000/", &sites));
        // Another name for this machine is another site, and so is another scheme's port.
        assert!(!may_navigate("http://127.0.0.1:3000/", &sites));
        assert!(!may_navigate("http://localhost/", &sites));

        let (_, sites) = reach(&["3000", "--also", "4000"]).unwrap().unwrap();
        assert!(may_navigate("http://localhost:4000/", &sites));
        assert_eq!(
            reach(&["--also", "4000", "3000"]).unwrap().unwrap().1,
            sites
        );

        // Allowing an address off this machine is refused as opening one is.
        assert!(reach(&["3000", "--also", "example.com"]).unwrap().is_err());
        for line in [
            &["3000", "--also"][..],
            &["3000", "4000"],
            &["3000", "--other"],
            &["--also", "4000"],
            &[],
        ] {
            assert!(reach(line).is_none(), "{line:?} was read");
        }
    }

    #[test]
    fn the_title_is_tervins_words_and_the_address_and_names_a_refusal() {
        let shown = address("3000").unwrap();
        assert_eq!(
            title(&shown, None, true),
            "Tervin preview · localhost:3000/ · nothing is kept"
        );
        // Where no guard could be put up, the window says what that leaves.
        assert!(title(&shown, None, false).ends_with("this page may load from the internet"));
        let refused = |to: &str| title(&shown, Some(&refusal(to)), true);
        assert!(refused("https://example.com/x?secret")
            .ends_with("refused: example.com is not on this machine"));
        assert!(refused("file:///etc/passwd")
            .ends_with("refused: a file: address is not on this machine"));
        assert!(refused("http://localhost:4000/x?secret").ends_with(
            "refused: localhost:4000 was not opened with this window \
             (--also localhost:4000 allows it)"
        ));
    }
}
