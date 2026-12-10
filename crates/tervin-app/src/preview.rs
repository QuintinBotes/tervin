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
//! What it holds, and what it does not. Navigation is to this machine only, in every
//! frame. Nothing is kept: the data store is non-persistent and there is no import.
//! `window.open` and downloads are refused. What it does not hold is traffic: a page
//! here may still load an image or a script from the internet, and the window's title
//! says so rather than claiming "loopback only" of more than navigation.

use tauri::Url;

/// The first frame. Wide enough for a desktop layout's first breakpoint (1024) with a
/// scrollbar, and short enough to sit on a 13-inch screen beside the Dock.
#[cfg(target_os = "macos")]
const FIRST_SIZE: (f64, f64) = (1100.0, 760.0);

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

/// Whether the page may go there, asked for every frame.
///
/// `about:` is a step a frame takes on its way somewhere and not a destination. `file:`,
/// `data:` and every host that is not this machine are refused.
pub fn may_navigate(to: &str) -> bool {
    Url::parse(to).is_ok_and(|url| url.scheme() == "about" || on_this_machine(&url))
}

/// The window's title: Tervin's words and the address, never the page's own title.
///
/// A page writes its title, so showing it here would let a page name the window it is
/// in. The address is the one thing in this bar the page cannot choose freely.
pub fn title(shown: &Url, refused: Option<&str>) -> String {
    let place = match shown.port() {
        Some(port) => format!("{}:{port}", shown.host_str().unwrap_or_default()),
        None => shown.host_str().unwrap_or_default().to_string(),
    };
    let mut title = format!(
        "Tervin preview · {place}{} · nothing is kept · this page may load from the internet",
        shown.path()
    );
    if let Some(refused) = refused {
        title.push_str(&format!(" · refused: {refused} is not on this machine"));
    }
    title
}

/// What a refused address is called in the title: its host, or the scheme when it has none.
fn name_of(to: &str) -> String {
    match Url::parse(to) {
        Ok(url) => url
            .host_str()
            .map(str::to_string)
            .unwrap_or_else(|| format!("a {}: address", url.scheme())),
        Err(_) => "that address".to_string(),
    }
}

/// `tervin preview open <address>`. Answers before the app starts, for `ctl`'s reason
/// and one more: the process this runs in must never hold a Tauri context.
pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    if first != crate::cli::WORD_PREVIEW {
        return None;
    }
    let typed = match rest {
        [verb, typed] if verb == crate::cli::VERB_PREVIEW_OPEN => typed,
        _ => {
            eprint!("{}", crate::cli::word_usage(&crate::cli::PREVIEW));
            return Some(crate::cli::EXIT_USAGE);
        }
    };
    match address(typed) {
        Ok(url) => Some(show(url)),
        Err(problem) => {
            eprintln!("tervin preview: {problem}");
            Some(crate::cli::EXIT_FAILED)
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn show(_url: Url) -> i32 {
    eprintln!("tervin preview: built for macOS only so far.");
    crate::cli::EXIT_FAILED
}

/// What a webview callback tells the window, which owns the title.
#[cfg(target_os = "macos")]
enum Told {
    /// The top frame is now showing this address.
    At(String),
    /// Some frame asked to go here and was refused.
    Refused(String),
}

#[cfg(target_os = "macos")]
fn show(url: Url) -> i32 {
    use tao::event::{Event, WindowEvent};
    use tao::event_loop::{ControlFlow, EventLoopBuilder};

    let event_loop = EventLoopBuilder::<Told>::with_user_event().build();
    let window = match tao::window::WindowBuilder::new()
        .with_title(title(&url, None))
        .with_inner_size(tao::dpi::LogicalSize::new(FIRST_SIZE.0, FIRST_SIZE.1))
        .build(&event_loop)
    {
        Ok(window) => window,
        Err(e) => {
            eprintln!("tervin preview: could not open a window: {e}");
            return crate::cli::EXIT_FAILED;
        }
    };

    let refusals = event_loop.create_proxy();
    let loads = event_loop.create_proxy();
    // No `with_ipc_handler` and no custom protocol, on purpose: see the module's head.
    let webview = wry::WebViewBuilder::new()
        .with_url(url.as_str())
        .with_incognito(true)
        .with_navigation_handler(move |to| {
            let allowed = may_navigate(&to);
            if !allowed {
                eprintln!("tervin preview: refused {to}: not on this machine");
                // The loop has gone only when the window has, and then nobody reads it.
                let _ = refusals.send_event(Told::Refused(to));
            }
            allowed
        })
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_download_started_handler(|_, _| false)
        // The top frame's own address, which the navigation handler cannot tell from a
        // frame's: it is asked about every frame and is not told which.
        .with_on_page_load_handler(move |_, at| {
            let _ = loads.send_event(Told::At(at));
        })
        .build(&window);
    let webview = match webview {
        Ok(webview) => webview,
        Err(e) => {
            eprintln!("tervin preview: could not make the page's view: {e}");
            return crate::cli::EXIT_FAILED;
        }
    };

    let mut shown = url;
    event_loop.run(move |event, _, control_flow| {
        // Held by the loop so the view lives as long as the window does.
        let _ = &webview;
        *control_flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *control_flow = ControlFlow::Exit,
            Event::UserEvent(Told::At(at)) => {
                if let Ok(at) = Url::parse(&at) {
                    if on_this_machine(&at) {
                        shown = at;
                        window.set_title(&title(&shown, None));
                    }
                }
            }
            Event::UserEvent(Told::Refused(to)) => {
                window.set_title(&title(&shown, Some(&name_of(&to))));
            }
            _ => {}
        }
    })
}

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
        assert!(!title(&dressed, None).contains("example.com"));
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

    #[test]
    fn a_page_may_go_only_to_this_machine_in_any_frame() {
        assert!(may_navigate("http://localhost:3000/next"));
        assert!(may_navigate("http://[::1]:3000/"));
        assert!(may_navigate("about:blank"));
        for to in [
            "https://example.com/",
            "file:///etc/passwd",
            "data:text/html,<p>hi</p>",
            "javascript:alert(1)",
            "tauri://localhost/",
            "ipc://localhost/pty_write",
            "not an address",
        ] {
            assert!(!may_navigate(to), "{to:?} was allowed");
        }
    }

    #[test]
    fn the_title_is_tervins_words_and_the_address_and_names_a_refusal() {
        let shown = address("3000").unwrap();
        assert_eq!(
            title(&shown, None),
            "Tervin preview · localhost:3000/ · nothing is kept · this page may load from the internet"
        );
        assert!(title(&shown, Some(&name_of("https://example.com/x")))
            .ends_with("refused: example.com is not on this machine"));
        assert!(title(&shown, Some(&name_of("file:///etc/passwd")))
            .ends_with("refused: a file: address is not on this machine"));
    }
}
