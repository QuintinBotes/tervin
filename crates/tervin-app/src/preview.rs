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
//!
//! An *internet* window is the other kind (security design D1, step B): public `https`
//! names only and nothing on this machine. Only Tervin's own window opens one, on the
//! person's press, over a channel that closes once the window is up, so no agent can open,
//! list, read or act on it. One of these may keep sign-ins, sealed (spec 059): that is asked for
//! on the same channel, so its arguments are those of any other.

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

/// What a window may reach, chosen when it opens and never changed (D1): one that reached
/// both this machine and the internet would be a hostile page's way to a dev server.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Reach {
    Local(Vec<Site>),
    Internet,
}

/// Turn what was typed into the internet address to open, or the sentence that refuses it.
pub fn internet_address(typed: &str) -> Result<Url, String> {
    let typed = typed.trim();
    let too_long = |address: &str| address.len() > crate::preview_control::LONGEST_ADDRESS;
    let longer = || Err("That address is longer than Tervin opens.".to_string());
    if too_long(typed) {
        return longer();
    }
    let spelled = if typed.contains("://") {
        typed.to_string()
    } else {
        format!("https://{typed}")
    };
    let url = Url::parse(&spelled).map_err(|e| format!("`{typed}` is not an address: {e}"))?;
    // As the window will be given it, which can be longer than what was typed.
    if too_long(url.as_str()) {
        return longer();
    }
    if on_the_internet(&url) {
        Ok(url)
    } else {
        Err(format!(
            "`{typed}` is not an https address of a public site. An internet window opens \
             https and a site's name only: nothing on this machine or its network, no \
             address written as numbers, and no user name."
        ))
    }
}

/// Whether an address is `https` to a name that could be public. What the name means is
/// the guard's to find out, for each connection.
pub fn on_the_internet(url: &Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.host_str().is_some_and(public_name)
}

/// Whether a host is a name worth looking up: not an address, and not one that means this
/// machine or its network by what it is. `.local` is asked of the whole network, aloud.
pub fn public_name(host: &str) -> bool {
    let host = host.strip_suffix('.').unwrap_or(host).to_ascii_lowercase();
    let mut labels = host.rsplit('.');
    let last = labels.next().unwrap_or_default();
    labels.next().is_some()
        && host.split('.').all(|label| {
            !label.is_empty()
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        })
        // An address as numbers ends in a number, in every spelling a URL allows.
        && last.bytes().next().is_some_and(|b| b.is_ascii_alphabetic())
        && !matches!(last, "localhost" | "local" | "internal" | "arpa")
}

/// Whether the page may go there, asked for every frame.
///
/// `about:` is a step a frame takes on its way somewhere and not a destination. `file:`,
/// `data:` and every address this window was not opened for are refused.
pub fn may_navigate(to: &str, reach: &Reach) -> bool {
    Url::parse(to).is_ok_and(|url| {
        url.scheme() == "about"
            || match reach {
                Reach::Local(sites) => Site::of(&url).is_some_and(|site| sites.contains(&site)),
                Reach::Internet => on_the_internet(&url),
            }
    })
}

/// Where a page on this machine is, as its title and a pane's bar say it: the site and the
/// path, and neither the query nor the fragment, where a sign-in token can be.
pub fn place(shown: &Url) -> String {
    let host = shown.host_str().unwrap_or_default();
    match shown.port() {
        Some(port) => format!("{host}:{port}{}", shown.path()),
        None => format!("{host}{}", shown.path()),
    }
}

/// The window's title: Tervin's words and the address, never the page's own title.
///
/// A page writes its title, so showing it here would let a page name the window it is
/// in. The address is the one thing in this bar the page cannot choose freely.
pub fn title(shown: &Url, refused: Option<&str>, guarded: bool) -> String {
    let mut title = format!("Tervin preview · {} · nothing is kept", place(shown));
    if !guarded {
        title.push_str(" · this page may load from the internet");
    }
    if let Some(refused) = refused {
        title.push_str(&format!(" · refused: {refused}"));
    }
    title
}

/// The most of a host the title shows. A longer one is cut at the front, because its end is
/// the part that says whose it is and a window's title is cut at the end.
const HOST_SHOWN: usize = 60;

/// Where an internet page is, as its title and a pane's bar say it: the host alone, which `Url`
/// holds in punycode when it is not ASCII (D7).
pub fn internet_place(shown: &Url) -> String {
    let host = shown.host_str().unwrap_or_default();
    match host.len().checked_sub(HOST_SHOWN) {
        Some(over) if over > 0 => format!("…{}", &host[over..]),
        _ => host.to_string(),
    }
}

/// What an internet window's title says of one that keeps nothing, and of one that does.
pub const NOTHING_KEPT: &str = "nothing is kept";
pub const KEEPS_SIGN_INS: &str = "keeps sign-ins";

/// An internet window's title: Tervin's words and the host, and what it `kept`.
pub fn internet_title(shown: &Url, refused: Option<&str>, kept: &str) -> String {
    let host = internet_place(shown);
    let mut title = format!("{host} · Tervin internet window · {kept}");
    if let Some(refused) = refused {
        title.push_str(&format!(" · refused: {refused}"));
    }
    title
}

/// The preview's own bar, outside the page: who is driving it, in Tervin's words.
///
/// It takes no page title on purpose (D7): a page writes its title, and a bar that showed
/// it would let the page say who is driving.
pub fn bar(driving: Option<&str>) -> String {
    match driving {
        Some(by) => format!("{by} is driving this page"),
        None => "No agent is driving this page".to_string(),
    }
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

/// [`refusal`] in an internet window, where what is on this machine is what is refused.
pub fn internet_refusal(to: &str) -> String {
    let name = match Url::parse(to) {
        Ok(url) if matches!(url.scheme(), "https" | "http" | "wss" | "ws") => {
            let host = url.host_str().unwrap_or_default();
            if public_name(host) && matches!(url.scheme(), "http" | "ws") {
                return format!("{host} was asked for without https");
            }
            host.to_string()
        }
        Ok(url) => format!("a {}: address", url.scheme()),
        Err(_) => "that address".to_string(),
    };
    format!("{name} is not a public https address")
}

/// What was typed after `open`: the address to open, every site the window may reach, and
/// the descriptor of the main app's channel when the app started it, and whether the page is
/// drawn in a pane.
type Opened = Result<(Url, Vec<Site>, Option<i32>, bool), String>;

/// `None` is a line that does not read, which is answered with the usage.
fn opened(typed: &[String]) -> Option<Opened> {
    let (mut page, mut also, mut control, mut pane) = (None, Vec::new(), None, false);
    let mut words = typed.iter();
    while let Some(word) = words.next() {
        if word == crate::cli::ALSO_FLAG {
            also.push(words.next()?);
        } else if word == crate::cli::CONTROL_FD_FLAG && control.is_none() {
            control = Some(words.next()?.parse::<i32>().ok().filter(|fd| *fd >= 0)?);
        } else if word == crate::cli::IN_PANE_FLAG {
            pane = true;
        } else if word.starts_with('-') || page.replace(word).is_some() {
            return None;
        }
    }
    let page = page?;
    // Nobody at a prompt has a pane to put it in, nor a way to say where that is.
    if pane && control.is_none() {
        return None;
    }
    Some((|| {
        let url = address(page)?;
        let mut sites = Vec::new();
        for url in std::iter::once(Ok(url.clone())).chain(also.into_iter().map(|a| address(a))) {
            sites.extend(Site::of(&url?));
        }
        Ok((url, sites, control, pane))
    })())
}

/// The main app's channel, from the descriptor it was started with: a socket whose other
/// end is held by the process that started this one. A number typed at a prompt names a
/// terminal, a file or nothing, and is refused before any window opens.
fn channel(fd: i32) -> Result<std::os::unix::net::UnixStream, String> {
    use std::os::fd::FromRawFd;
    let refused = || format!("descriptor {fd} is not a channel from Tervin");
    // SAFETY: `fstat` only writes the struct it is given.
    let mut stat: libc::stat = unsafe { std::mem::zeroed() };
    if unsafe { libc::fstat(fd, &mut stat) } != 0 || stat.st_mode & libc::S_IFMT != libc::S_IFSOCK {
        return Err(refused());
    }
    #[cfg(target_os = "macos")]
    {
        let mut peer: libc::pid_t = 0;
        let mut length = std::mem::size_of::<libc::pid_t>() as libc::socklen_t;
        // SAFETY: `getsockopt` writes at most `length` bytes into `peer`.
        let read = unsafe {
            libc::getsockopt(
                fd,
                libc::SOL_LOCAL,
                libc::LOCAL_PEERPID,
                (&mut peer as *mut libc::pid_t).cast(),
                &mut length,
            )
        };
        if read != 0 || peer != unsafe { libc::getppid() } {
            return Err(refused());
        }
    }
    // SAFETY: the descriptor was handed to this process for this, and nothing else holds it.
    Ok(unsafe { std::os::unix::net::UnixStream::from_raw_fd(fd) })
}

/// Whether the process that started this one is Tervin's app: the same binary as this. A
/// narrowing and not a boundary, as every check of one program of the person's on another is.
#[cfg(target_os = "macos")]
fn started_by_tervin() -> bool {
    let mut path = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
    // SAFETY: `path` is a buffer of the size passed.
    let wrote =
        unsafe { libc::proc_pidpath(libc::getppid(), path.as_mut_ptr().cast(), path.len() as u32) };
    let Ok(wrote) = usize::try_from(wrote) else {
        return false;
    };
    use std::os::unix::ffi::OsStrExt;
    let parent = std::path::Path::new(std::ffi::OsStr::from_bytes(&path[..wrote]));
    std::env::current_exe().is_ok_and(|own| same_tervin(parent, &own))
}

#[cfg(not(target_os = "macos"))]
fn started_by_tervin() -> bool {
    false
}

fn same_tervin(parent: &std::path::Path, own: &std::path::Path) -> bool {
    let (Ok(parent), Ok(own)) = (parent.canonicalize(), own.canonicalize()) else {
        return false;
    };
    // A debug build's own tests stand in for the app, from the folders Cargo puts them in.
    let a_test = |dir: &std::path::Path| {
        ["deps", "build"]
            .iter()
            .any(|kept| parent.starts_with(dir.join(kept)))
    };
    parent == own || (cfg!(debug_assertions) && own.parent().is_some_and(a_test))
}

/// How long the app may take to say which address, which it writes as it starts this.
const ADDRESS_WAIT: std::time::Duration = std::time::Duration::from_secs(10);

/// Before the address on the channel: open the profile, or make it first.
pub(crate) const KEEP: &str = "keep";
pub(crate) const MAKE: &str = "make";

/// Which profile the first line asks for, `Some(true)` to make it, and the address.
fn kept_and_address(line: &str) -> (Option<bool>, &str) {
    match line.split_once(' ') {
        Some((KEEP, address)) => (Some(false), address),
        Some((MAKE, address)) => (Some(true), address),
        _ => (None, line),
    }
}

/// What an internet window is opened with: its address, the app's channel, whether it is in a
/// pane, and [`kept_and_address`]'s answer.
type Internet = (Url, std::os::unix::net::UnixStream, bool, Option<bool>);

/// `tervin preview internet --control-fd <n>`, which only the app runs. The address comes
/// over the channel: every program of the person's can read a process's arguments.
fn run_internet(typed: &[String]) -> Result<Internet, String> {
    use std::io::BufRead;
    let only_tervin = || {
        "an internet window is opened from Tervin's own window, by a press there. Nothing \
         else can open one."
            .to_string()
    };
    let (pane, typed) = match typed {
        [pane, rest @ ..] if pane == crate::cli::IN_PANE_FLAG => (true, rest),
        _ => (false, typed),
    };
    let [flag, fd] = typed else {
        return Err(only_tervin());
    };
    let fd = (flag == crate::cli::CONTROL_FD_FLAG)
        .then(|| fd.parse::<i32>().ok())
        .flatten()
        .ok_or_else(only_tervin)?;
    let channel = channel(fd).map_err(|_| only_tervin())?;
    if !started_by_tervin() {
        return Err(only_tervin());
    }
    let read = || -> std::io::Result<String> {
        channel.set_read_timeout(Some(ADDRESS_WAIT))?;
        let mut line = String::new();
        std::io::BufReader::new(channel.try_clone()?).read_line(&mut line)?;
        Ok(line)
    };
    let line = read().map_err(|e| format!("could not read the address: {e}"))?;
    // In a pane the channel stays, and one that is quiet has not closed.
    (channel.set_read_timeout(None)).map_err(|e| format!("could not use the channel: {e}"))?;
    let (keeps, address) = kept_and_address(&line);
    if pane && keeps.is_some() {
        return Err("a page in a pane keeps no sign-ins".to_string());
    }
    Ok((internet_address(address)?, channel, pane, keeps))
}

/// `tervin preview open <address>`. Answers before the app starts, for `ctl`'s reason
/// and one more: the process this runs in must never hold a Tauri context.
pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    if first != crate::cli::WORD_PREVIEW {
        return None;
    }
    if let Some((verb, typed)) = rest.split_first() {
        if verb == crate::cli::VERB_PREVIEW_INTERNET {
            return Some(match run_internet(typed) {
                Ok((url, channel, pane, keeps)) => {
                    show(url, Reach::Internet, Some(channel), pane, keeps)
                }
                Err(problem) => {
                    eprintln!("tervin preview: {problem}");
                    crate::cli::EXIT_FAILED
                }
            });
        }
    }
    let opened = match rest.split_first() {
        Some((verb, typed)) if verb == crate::cli::VERB_PREVIEW_OPEN => opened(typed),
        _ => None,
    };
    let opened = opened.map(|read| {
        read.and_then(|(url, sites, control, pane)| {
            Ok((url, sites, control.map(channel).transpose()?, pane))
        })
    });
    match opened {
        Some(Ok((url, sites, control, pane))) => {
            Some(show(url, Reach::Local(sites), control, pane, None))
        }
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
fn show(
    _url: Url,
    _reach: Reach,
    _control: Option<std::os::unix::net::UnixStream>,
    _pane: bool,
    _keeps: Option<bool>,
) -> i32 {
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
        let sites = Reach::Local(vec![site("3000"), site("[::1]:3000")]);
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
    fn an_internet_window_goes_to_https_names_and_nothing_on_this_machine() {
        // Refused here, where the person is told, and not in the window's own process.
        let most = crate::preview_control::LONGEST_ADDRESS;
        let long = |n: usize| internet_address(&format!("example.com/{}", "a".repeat(n)));
        assert!(long(most - "https://example.com/".len()).is_ok());
        assert!(long(most - "example.com/".len()).is_err());
        let opened = |typed: &str| internet_address(typed).map(|url| url.to_string());
        assert_eq!(
            opened(" docs.rs/wry "),
            Ok("https://docs.rs/wry".to_string())
        );
        assert_eq!(
            opened("https://example.com:8443/a?b=c"),
            Ok("https://example.com:8443/a?b=c".to_string())
        );
        for to in [
            "http://example.com",
            "3000",
            "localhost",
            "https://localhost./",
            "https://app.localhost/",
            "https://127.0.0.1/",
            "https://2130706433/",
            "https://0x7f.1/",
            "https://[::1]/",
            "https://93.184.216.34/",
            "https://router/",
            "https://printer.local/",
            "https://db.internal/",
            "https://1.0.0.127.in-addr.arpa/",
            "https://user@example.com/",
            "https://user:pw@example.com/",
            "https://example..com/",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,hi",
            "",
        ] {
            assert!(internet_address(to).is_err(), "{to:?} was opened");
            assert!(!may_navigate(to, &Reach::Internet), "{to:?} was allowed");
        }
        assert!(may_navigate("https://example.com/", &Reach::Internet));
        assert!(may_navigate("about:blank", &Reach::Internet));
        // And a local window still goes nowhere else.
        assert!(!may_navigate(
            "https://example.com/",
            &Reach::Local(vec![site("3000")])
        ));
    }

    #[test]
    fn an_internet_title_shows_the_end_of_the_host_in_punycode_and_no_path() {
        let title =
            |typed: &str| internet_title(&internet_address(typed).unwrap(), None, NOTHING_KEPT);
        assert_eq!(
            title("https://example.com/reset?code=1234"),
            "example.com · Tervin internet window · nothing is kept"
        );
        assert!(title("https://аpple.com/").starts_with("xn--"));
        let long = format!("accounts.google.com.{}evil.test", "a.".repeat(40));
        assert!(title(&long).starts_with('…'));
        assert!(title(&long).contains("evil.test · Tervin"));
        assert_eq!(
            internet_refusal("http://127.0.0.1:3000/x?secret"),
            "127.0.0.1 is not a public https address"
        );
        assert_eq!(
            internet_refusal("http://example.com/x?secret"),
            "example.com was asked for without https"
        );
    }

    #[test]
    fn a_window_that_keeps_sign_ins_says_so_in_words() {
        let shown = internet_address("https://example.com/").unwrap();
        assert_eq!(
            internet_title(&shown, None, KEEPS_SIGN_INS),
            "example.com · Tervin internet window · keeps sign-ins"
        );
    }

    #[test]
    fn a_profile_is_asked_for_before_the_address_and_by_no_address() {
        let of = |line| kept_and_address(line);
        assert_eq!(of("https://a.test/\n"), (None, "https://a.test/\n"));
        assert_eq!(of("keep https://a.test/"), (Some(false), "https://a.test/"));
        assert_eq!(of("make https://a.test/"), (Some(true), "https://a.test/"));
        // The app sends an address as it read it, in which a space is always written `%20`.
        let typed = internet_address("a.test/keep it").unwrap();
        assert_eq!(of(typed.as_str()), (None, "https://a.test/keep%20it"));
        assert!(internet_address("keep a.test").is_err());
    }

    #[test]
    fn only_the_same_binary_counts_as_tervin_starting_an_internet_window() {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| {
            let path = dir.path().join(name);
            std::fs::write(&path, "").unwrap();
            path
        };
        let own = at("tervin");
        assert!(same_tervin(&own, &own));
        assert!(!same_tervin(&at("python3"), &own));
        assert!(!same_tervin(std::path::Path::new(""), &own));
    }

    #[test]
    fn a_page_may_go_to_another_port_only_where_the_person_named_it() {
        let reach = |line: &[&str]| {
            let typed: Vec<String> = line.iter().map(|w| w.to_string()).collect();
            opened(&typed).map(|read| read.map(|(url, sites, ..)| (url.to_string(), sites)))
        };
        let (url, sites) = reach(&["3000"]).unwrap().unwrap();
        let sites = Reach::Local(sites);
        assert_eq!(url, "http://localhost:3000/");
        assert!(!may_navigate("http://localhost:4000/", &sites));
        // Another name for this machine is another site, and so is another scheme's port.
        assert!(!may_navigate("http://127.0.0.1:3000/", &sites));
        assert!(!may_navigate("http://localhost/", &sites));

        let (_, sites) = reach(&["3000", "--also", "4000"]).unwrap().unwrap();
        assert!(may_navigate(
            "http://localhost:4000/",
            &Reach::Local(sites.clone())
        ));
        assert_eq!(
            reach(&["--also", "4000", "3000"]).unwrap().unwrap().1,
            sites
        );

        // Allowing an address off this machine is refused as opening one is.
        assert!(reach(&["3000", "--also", "example.com"]).unwrap().is_err());
        // The app's channel is a number after the address, and changes nothing it may reach.
        let typed: Vec<String> = ["3000", "--control-fd", "7"].map(String::from).to_vec();
        let (_, with, control, _) = opened(&typed).unwrap().unwrap();
        assert_eq!(
            (with, control),
            (reach(&["3000"]).unwrap().unwrap().1, Some(7))
        );
        for line in [
            &["3000", "--also"][..],
            &["3000", "4000"],
            &["3000", "--other"],
            &["--also", "4000"],
            &["3000", "--control-fd"],
            &["3000", "--control-fd", "x"],
            &["3000", "--control-fd", "-1"],
            &["3000", "--control-fd", "3", "--control-fd", "4"],
            &[],
        ] {
            assert!(reach(line).is_none(), "{line:?} was read");
        }
    }

    /// The text of a source file before its tests, with comments taken out, so a sentence
    /// that names a call does not count as making it.
    fn production(source: &str) -> String {
        let code = source.split("#[cfg(test)]").next().unwrap_or_default();
        code.lines()
            .filter(|line| !line.trim_start().starts_with("//"))
            .collect::<Vec<_>>()
            .join("\n")
    }

    /// Every file the preview's process is made of, and the ones that start and steer it.
    const PREVIEW_FILES: [(&str, &str); 8] = [
        ("preview_keeps.rs", include_str!("preview_keeps.rs")),
        ("profile_seal.rs", include_str!("profile_seal.rs")),
        ("browser_profile.rs", include_str!("browser_profile.rs")),
        ("preview.rs", include_str!("preview.rs")),
        ("preview_window.rs", include_str!("preview_window.rs")),
        ("preview_guard.rs", include_str!("preview_guard.rs")),
        ("preview_control.rs", include_str!("preview_control.rs")),
        ("drive.rs", include_str!("drive.rs")),
    ];

    #[test]
    fn the_preview_registers_no_ipc_handler_and_no_custom_protocol() {
        for (name, source) in PREVIEW_FILES {
            let code = production(source);
            for call in [
                "with_ipc_handler",
                "with_custom_protocol",
                "with_asynchronous_custom_protocol",
                "setURLSchemeHandler",
                "addScriptMessageHandler",
            ] {
                assert!(!code.contains(call), "{name} calls {call}");
            }
        }
    }

    #[test]
    fn no_code_path_reads_another_browsers_profile_cookies_or_history() {
        for (name, source) in PREVIEW_FILES {
            let code = production(source).to_ascii_lowercase();
            for word in [
                "library/safari",
                "library/cookies",
                "library/application support/google",
                "library/application support/firefox",
                "library/webkit",
                "httpcookiestorage",
                "httpcookiestore",
                "defaultdatastore",
                "history.db",
                "cookies.binarycookies",
                "datastoreforidentifier",
            ] {
                // The one of the window's own store, which is in memory and starts empty.
                if (name, word) == ("preview_keeps.rs", "httpcookiestore") {
                    continue;
                }
                assert!(!code.contains(word), "{name} names {word}");
            }
        }
    }

    #[test]
    fn the_bar_names_who_is_driving_in_tervins_words_and_never_the_pages_title() {
        assert_eq!(
            bar(Some("Claude Code · Thread 3f2a")),
            "Claude Code · Thread 3f2a is driving this page"
        );
        assert_eq!(bar(None), "No agent is driving this page");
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
