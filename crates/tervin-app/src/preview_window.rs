//! The preview's window: what is put round a page before it loads anything.
//!
//! Spec 044, security design D1 and D2. The view is made empty. The guard, the rules and
//! the delegate are put in and read back, and only then is an address given to it; if one
//! cannot be, no window opens. Three walls stand between a page and the network, because
//! each misses something another holds (`specs/044-agent-driven-browser/spikes.md`):
//!
//! - [`crate::preview_guard`], a proxy, holds every name and every address that is not
//!   this Mac's. macOS sends this Mac's own addresses round it.
//! - A content rule list holds those, by what the address says.
//! - WebRTC, which asks neither, is turned off.

use std::cell::Cell;
use std::collections::HashSet;
use std::ffi::{c_char, CStr, CString};
use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::ptr::null_mut;
use std::rc::Rc;
use std::time::{Duration, Instant};

use block2::{DynBlock, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{
    define_class, msg_send, sel, ClassType, DefinedClass, MainThreadMarker, MainThreadOnly,
};
use objc2_foundation::{
    ns_string, NSArray, NSDate, NSError, NSPoint, NSRect, NSRunLoop, NSSize, NSString,
    NSURLAuthenticationChallenge, NSURLAuthenticationMethodServerTrust, NSURLCredential,
    NSURLSessionAuthChallengeDisposition, NSURL,
};
use objc2_web_kit::{
    WKContentRuleList, WKContentRuleListStore, WKFrameInfo, WKMediaCaptureType, WKNavigation,
    WKNavigationAction, WKNavigationActionPolicy, WKNavigationDelegate, WKNavigationResponse,
    WKNavigationResponsePolicy, WKOpenPanelParameters, WKPermissionDecision, WKPreferences,
    WKSecurityOrigin, WKUIDelegate, WKWebView, WKWebViewConfiguration, WKWebsiteDataStore,
};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopProxy};
use tauri::Url;
use wry::{DragDropEvent, WebViewBuilderExtMacos, WebViewExtMacOS};

use crate::preview::{bar, may_navigate, on_this_machine, refusal, title, Site};
use crate::preview_control::{self as control, Message, Reply, Said};
use crate::preview_guard::{self, Guard};

/// The first frame. Wide enough for a desktop layout's first breakpoint (1024) with a
/// scrollbar, and short enough to sit on a 13-inch screen beside the Dock.
const FIRST_SIZE: (f64, f64) = (1100.0, 760.0);

/// The height of Tervin's own bar above the page, in points: one line of the system's text
/// and a button, as a window's toolbar is.
const BAR_HEIGHT: f64 = 32.0;

/// How long WebKit may take to compile a handful of rules.
const RULES_WAIT: Duration = Duration::from_secs(10);

/// What in WebKit reaches something without asking the guard or the rules. The first is
/// the one that was seen doing it, and a window does not open unless it is off; the rest
/// are Apple's services, or a question put to the person, that a preview has no use for.
const OFF: [&str; 5] = [
    "PeerConnectionEnabled",
    "WebTransportEnabled",
    "ScreenCaptureEnabled",
    "GeolocationAPIEnabled",
    "SpeechRecognitionEnabled",
];

/// What the view tells the window, which owns the title.
enum Told {
    /// The top frame is now showing this address.
    At(String),
    /// Something the page asked for was refused.
    Refused(String),
    /// A line from the main app's channel, read.
    Control(control::Told),
    /// A line from the channel that is none of its kinds, and the refusal to send back.
    Unreadable(Reply),
    /// The main app's end of the channel closed: it has exited, or let the preview go.
    ChannelEnded,
    /// The person pressed Stop in the bar.
    StopPressed,
}

/// The guard stopped. A local page's own loads do not pass through it, so nothing but this
/// process ending stops them. Ended from the guard's own thread and not through the window's
/// loop, which a slow start or a full stderr can hold up.
fn close_for_good() {
    let (said, heard) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        eprintln!("tervin preview: the guard stopped, so the page was closed.");
        let _ = said.send(());
    });
    let _ = heard.recv_timeout(Duration::from_millis(500));
    unsafe { libc::_exit(crate::cli::EXIT_FAILED) }
}

struct Walls {
    sites: Vec<Site>,
    tell: EventLoopProxy<Told>,
}

define_class!(
    /// Both of the view's delegates, in place of wry's: wry's says yes to every camera and
    /// microphone and opens a file chooser for any page, and offers no way to change it.
    ///
    /// What is absent is a refusal too. With nothing here to make a window, `window.open`
    /// gets none; with nothing to draw a dialog, `alert` and `confirm` return at once.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Walls]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl WKUIDelegate for Delegate {
        #[unsafe(method(webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:))]
        fn camera_or_microphone(
            &self,
            _view: &WKWebView,
            _origin: &WKSecurityOrigin,
            _frame: &WKFrameInfo,
            _kind: WKMediaCaptureType,
            answer: &DynBlock<dyn Fn(WKPermissionDecision)>,
        ) {
            answer.call((WKPermissionDecision::Deny,));
        }

        #[unsafe(method(webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:))]
        fn upload(
            &self,
            _view: &WKWebView,
            _wanted: &WKOpenPanelParameters,
            _frame: &WKFrameInfo,
            answer: &DynBlock<dyn Fn(*mut NSArray<NSURL>)>,
        ) {
            answer.call((null_mut(),));
        }
    }

    unsafe impl WKNavigationDelegate for Delegate {
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn navigation(
            &self,
            _view: &WKWebView,
            action: &WKNavigationAction,
            answer: &DynBlock<dyn Fn(WKNavigationActionPolicy)>,
        ) {
            let (to, download) = unsafe {
                let url = action.request().URL().and_then(|url| url.absoluteString());
                (
                    url.map(|url| url.to_string()).unwrap_or_default(),
                    // Absent before macOS 11.3, where a download is decided by the response.
                    action.respondsToSelector(sel!(shouldPerformDownload))
                        && action.shouldPerformDownload(),
                )
            };
            let allowed = may_navigate(&to, &self.ivars().sites);
            if !allowed {
                self.tell(Told::Refused(to));
            }
            answer.call((if allowed && !download {
                WKNavigationActionPolicy::Allow
            } else {
                WKNavigationActionPolicy::Cancel
            },));
        }

        #[unsafe(method(webView:decidePolicyForNavigationResponse:decisionHandler:))]
        fn response(
            &self,
            _view: &WKWebView,
            response: &WKNavigationResponse,
            answer: &DynBlock<dyn Fn(WKNavigationResponsePolicy)>,
        ) {
            // What cannot be shown could only be downloaded.
            answer.call((if unsafe { response.canShowMIMEType() } {
                WKNavigationResponsePolicy::Allow
            } else {
                WKNavigationResponsePolicy::Cancel
            },));
        }

        #[unsafe(method(webView:didCommitNavigation:))]
        fn arrived(&self, view: &WKWebView, _navigation: Option<&WKNavigation>) {
            if let Some(at) = unsafe { view.URL() }.and_then(|url| url.absoluteString()) {
                self.tell(Told::At(at.to_string()));
            }
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, _view: &WKWebView, _navigation: Option<&WKNavigation>) {
            #[cfg(debug_assertions)]
            rehearsal::press(_view);
        }

        #[unsafe(method(webView:didReceiveAuthenticationChallenge:completionHandler:))]
        fn sign_in(
            &self,
            _view: &WKWebView,
            challenge: &NSURLAuthenticationChallenge,
            answer: &DynBlock<
                dyn Fn(NSURLSessionAuthChallengeDisposition, *mut NSURLCredential),
            >,
        ) {
            // A server proving who it is is checked here, with nothing fetched. Anything that
            // would prove who the person is, a password or a certificate, is cancelled.
            let space = challenge.protectionSpace();
            let trusted = (*space.authenticationMethod()
                == *unsafe { NSURLAuthenticationMethodServerTrust })
            .then(|| trusted_without_the_network(&space))
            .flatten();
            match trusted {
                Some(credential) => answer.call((
                    NSURLSessionAuthChallengeDisposition::UseCredential,
                    Retained::as_ptr(&credential).cast_mut(),
                )),
                None => answer.call((
                    NSURLSessionAuthChallengeDisposition::CancelAuthenticationChallenge,
                    null_mut(),
                )),
            }
        }
    }

    impl Delegate {
        /// The bar's Stop, pressed by the person. A view of the window's own and not the
        /// page's, so no script can press it.
        #[unsafe(method(stopDriving:))]
        fn stop_pressed(&self, _sender: Option<&NSObject>) {
            self.tell(Told::StopPressed);
        }

        /// What the rules refused, which the page sees only as a load that failed. WebKit's
        /// own and private: where it is not called, the refusal stands and goes unsaid.
        #[unsafe(method(_webView:contentRuleListWithIdentifier:performedAction:forURL:))]
        fn rules_refused(
            &self,
            _view: &WKWebView,
            _list: &NSString,
            _action: &NSObject,
            url: &NSURL,
        ) {
            if let Some(url) = url.absoluteString() {
                self.tell(Told::Refused(url.to_string()));
            }
        }
    }
);

impl Delegate {
    fn new(walls: Walls, mtm: MainThreadMarker) -> Retained<Self> {
        let delegate = Self::alloc(mtm).set_ivars(walls);
        unsafe { msg_send![super(delegate), init] }
    }

    fn tell(&self, what: Told) {
        // The loop has gone only when the window has, and then nobody reads it.
        let _ = self.ivars().tell.send_event(what);
    }
}

#[link(name = "Security", kind = "framework")]
extern "C" {
    fn SecTrustSetNetworkFetchAllowed(trust: *mut libc::c_void, allowed: u8) -> i32;
    fn SecTrustEvaluateWithError(trust: *mut libc::c_void, error: *mut *mut libc::c_void) -> bool;
}

/// macOS's verdict on a server's certificate with fetching turned off: left to itself it may
/// fetch a missing issuer, or ask about revocation, at an address the certificate names, from
/// a process the guard does not cover.
fn trusted_without_the_network(
    space: &objc2_foundation::NSURLProtectionSpace,
) -> Option<Retained<NSURLCredential>> {
    unsafe {
        let trust: *mut libc::c_void = msg_send![space, serverTrust];
        if trust.is_null()
            || SecTrustSetNetworkFetchAllowed(trust, 0) != 0
            || !SecTrustEvaluateWithError(trust, null_mut())
        {
            return None;
        }
        msg_send![NSURLCredential::class(), credentialForTrust: trust]
    }
}

#[link(name = "Network", kind = "framework")]
extern "C" {
    fn nw_endpoint_create_host(host: *const c_char, port: *const c_char) -> *mut NSObject;
}

/// The three calls macOS 14 brought. Looked up and not linked: linked, they would stop the
/// whole of Tervin starting on the macOS before it.
fn network(name: &CStr) -> Option<*mut libc::c_void> {
    let found = unsafe { libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr()) };
    (!found.is_null()).then_some(found)
}

type Connect = unsafe extern "C" fn(*mut NSObject, *mut NSObject) -> *mut NSObject;
type SetPassword = unsafe extern "C" fn(*mut NSObject, *const c_char, *const c_char);

fn connect_calls() -> Option<(Connect, SetPassword)> {
    let connect = network(c"nw_proxy_config_create_http_connect")?;
    let password = network(c"nw_proxy_config_set_username_and_password")?;
    // The signatures are in `<Network/proxy_config.h>`, with ARC's objects as pointers.
    Some(unsafe {
        (
            std::mem::transmute::<*mut libc::c_void, Connect>(connect),
            std::mem::transmute::<*mut libc::c_void, SetPassword>(password),
        )
    })
}

/// Whether this macOS can put a proxy on a view.
fn can_guard(store: &WKWebsiteDataStore) -> bool {
    store.respondsToSelector(sel!(setProxyConfigurations:)) && connect_calls().is_some()
}

/// The first macOS that can give a view a proxy.
const GUARDED_FROM: u32 = 14;

/// Whether the window is guarded. Below 14 it cannot be, and a local window is the one it
/// always was, whose title says the page may load from the internet. From 14 on a guard that
/// cannot be put up is no window.
fn guarded(macos: Option<u32>, can: bool) -> Result<bool, String> {
    match macos {
        _ if can => Ok(true),
        Some(major) if major < GUARDED_FROM => Ok(false),
        _ => Err("macOS would not give the page a proxy".to_string()),
    }
}

fn macos_major() -> Option<u32> {
    let mut text = [0u8; 32];
    let mut length = text.len();
    let read = unsafe {
        libc::sysctlbyname(
            c"kern.osproductversion".as_ptr(),
            text.as_mut_ptr().cast(),
            &mut length,
            null_mut(),
            0,
        )
    };
    let text = CStr::from_bytes_until_nul(&text).ok()?.to_str().ok()?;
    (read == 0).then(|| text.split('.').next()?.parse().ok())?
}

/// Send what the view loads to the guard, and nothing anywhere else.
fn use_guard(store: &WKWebsiteDataStore, guard: &Guard) -> Result<(), String> {
    let no = || "macOS would not take the guard as a proxy".to_string();
    let (connect, set_password) = connect_calls().ok_or_else(no)?;
    let text = |s: &str| CString::new(s).map_err(|_| no());
    let port = text(&guard.port.to_string())?;
    let (user, password) = (text(preview_guard::USER)?, text(&guard.password)?);
    unsafe {
        let endpoint = Retained::from_raw(nw_endpoint_create_host(
            c"127.0.0.1".as_ptr(),
            port.as_ptr(),
        ))
        .ok_or_else(no)?;
        let endpoint = Retained::as_ptr(&endpoint).cast_mut();
        let proxy = Retained::from_raw(connect(endpoint, null_mut())).ok_or_else(no)?;
        let proxy_ptr = Retained::as_ptr(&proxy).cast_mut();
        set_password(proxy_ptr, user.as_ptr(), password.as_ptr());
        let proxies = NSArray::from_retained_slice(&[proxy]);
        let () = msg_send![store, setProxyConfigurations: &*proxies];
        let held: Option<Retained<NSArray<NSObject>>> = msg_send![store, proxyConfigurations];
        match held {
            Some(held)
                if held.len() == 1
                    && std::ptr::eq(Retained::as_ptr(&held.objectAtIndex(0)), proxy_ptr) =>
            {
                Ok(())
            }
            _ => Err(no()),
        }
    }
}

/// Turn off what neither the guard nor the rules can see, and read it back.
///
/// `_features` is WebKit's own and private, and there is no public way to turn WebRTC off.
fn turn_off(preferences: &WKPreferences) -> Result<(), String> {
    let no = |what: &str| format!("this macOS will not turn {what} off");
    let class: &AnyClass = WKPreferences::class();
    if !class.metaclass().responds_to(sel!(_features))
        || !class.responds_to(sel!(_setEnabled:forFeature:))
        || !class.responds_to(sel!(_isEnabledForFeature:))
    {
        return Err(no(OFF[0]));
    }
    let mut found = HashSet::new();
    unsafe {
        let features: Retained<NSArray<NSObject>> = msg_send![class, _features];
        for feature in features.iter() {
            let key: Retained<NSString> = msg_send![&*feature, key];
            let Some(name) = OFF.iter().find(|name| key.to_string() == **name) else {
                continue;
            };
            let () = msg_send![preferences, _setEnabled: false, forFeature: &*feature];
            let on: bool = msg_send![preferences, _isEnabledForFeature: &*feature];
            if on {
                return Err(no(name));
            }
            found.insert(*name);
        }
    }
    if found.contains(OFF[0]) {
        Ok(())
    } else {
        Err(no(OFF[0]))
    }
}

/// The rules as WebKit reads them: nothing over http or a socket, but for these sites.
///
/// `data:`, `blob:` and `about:` are left alone, since nothing is sent to load them.
fn rules(sites: &[Site]) -> String {
    let block = ["^https?://", "^wss?://"]
        .into_iter()
        .map(|filter| (filter.to_string(), "block"));
    let allow = sites
        .iter()
        .flat_map(Site::filters)
        .map(|filter| (filter, "ignore-previous-rules"));
    let list: Vec<_> = block
        .chain(allow)
        .map(|(filter, action)| {
            serde_json::json!({"trigger": {"url-filter": filter}, "action": {"type": action}})
        })
        .collect();
    serde_json::Value::from(list).to_string()
}

/// Compile the rules and hand them to the view's configuration.
fn use_rules(
    configuration: &WKWebViewConfiguration,
    rules: &str,
    mtm: MainThreadMarker,
) -> Result<(), String> {
    // WebKit keeps what it compiles in a file. A folder of this process's own, removed once
    // the list is in, because a preview keeps nothing.
    let mut name = [0u8; 16];
    getrandom::fill(&mut name).map_err(|e| e.to_string())?;
    let name: String = name.iter().map(|b| format!("{b:02x}")).collect();
    let folder: PathBuf = std::env::temp_dir().join(format!("tervin-preview-{name}"));
    // Made here and not found: what is removed below is only ever this process's own.
    std::fs::create_dir(&folder).map_err(|e| format!("nowhere to keep the rules: {e}"))?;
    let outcome: Rc<Cell<Option<bool>>> = Rc::default();
    unsafe {
        let at = NSURL::fileURLWithPath(&NSString::from_str(&folder.to_string_lossy()));
        let store = WKContentRuleListStore::storeWithURL(Some(&at), mtm)
            .ok_or("macOS gave nowhere to keep the rules")?;
        let (told, controller) = (outcome.clone(), configuration.userContentController());
        let done = RcBlock::new(move |list: *mut WKContentRuleList, _: *mut NSError| {
            if let Some(list) = list.as_ref() {
                controller.addContentRuleList(list);
            }
            told.set(Some(!list.is_null()));
        });
        store.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler(
            Some(ns_string!("tervin-preview")),
            Some(&NSString::from_str(rules)),
            Some(&done),
        );
    }
    let end = Instant::now() + RULES_WAIT;
    while outcome.get().is_none() && Instant::now() < end {
        NSRunLoop::currentRunLoop().runUntilDate(&NSDate::dateWithTimeIntervalSinceNow(0.02));
    }
    let _ = std::fs::remove_dir_all(&folder);
    match outcome.get() {
        Some(true) => Ok(()),
        _ => Err("WebKit would not take the rules that keep the page here".to_string()),
    }
}

/// The window and the view, with every wall up and nothing loaded.
struct Ready {
    window: tao::window::Window,
    view: wry::WebView,
    /// The view holds both of its delegates weakly.
    _delegate: Retained<Delegate>,
    guarded: bool,
    /// Only a preview the main app opened has one: there is nobody else to name.
    bar: Option<Bar>,
}

/// Tervin's own bar above the page (spec 044 FR-011): who is driving it, and Stop. Views
/// of the window's, outside the web view's frame, so the page can neither draw over them
/// nor press them (`plan.md`, T003's fourth answer). The window holds both.
struct Bar {
    said: *mut AnyObject,
    stop: *mut AnyObject,
}

impl Bar {
    /// A label and a button along the top of the window's content view, kept there as it
    /// is resized. The page's view was made below them.
    fn put(window: &tao::window::Window, target: &Delegate) -> Result<Bar, String> {
        use tao::platform::macos::WindowExtMacOS;
        let class = |name: &CStr| AnyClass::get(name).ok_or("AppKit has no such view");
        unsafe {
            let content: *mut AnyObject =
                msg_send![window.ns_window() as *mut AnyObject, contentView];
            if content.is_null() {
                return Err("the window has no content view".to_string());
            }
            let whole: NSRect = msg_send![content, bounds];
            let top = whole.size.height - BAR_HEIGHT;
            let said: *mut AnyObject = msg_send![class(c"NSTextField")?, labelWithString: &*NSString::from_str(&bar(None))];
            let stop: *mut AnyObject = msg_send![
                class(c"NSButton")?,
                buttonWithTitle: ns_string!("Stop"),
                target: target,
                action: sel!(stopDriving:)
            ];
            if said.is_null() || stop.is_null() {
                return Err("could not make the bar".to_string());
            }
            // Width-sizable and pinned to the top; the button also to the right edge.
            const WIDE: usize = 2;
            const FROM_RIGHT: usize = 1;
            const FROM_TOP: usize = 8;
            let () = msg_send![said, setFrame: NSRect::new(NSPoint::new(12.0, top + 7.0), NSSize::new(whole.size.width - 120.0, 18.0))];
            let () = msg_send![said, setAutoresizingMask: WIDE | FROM_TOP];
            let () = msg_send![stop, setFrame: NSRect::new(NSPoint::new(whole.size.width - 96.0, top + 3.0), NSSize::new(84.0, 26.0))];
            let () = msg_send![stop, setAutoresizingMask: FROM_RIGHT | FROM_TOP];
            let () = msg_send![stop, setHidden: true];
            let () = msg_send![content, addSubview: said];
            let () = msg_send![content, addSubview: stop];
            Ok(Bar { said, stop })
        }
    }

    fn say(&self, words: &str, stop: bool) {
        unsafe {
            let () = msg_send![self.said, setStringValue: &*NSString::from_str(words)];
            let () = msg_send![self.stop, setHidden: !stop];
        }
    }
}

fn prepare(
    event_loop: &EventLoop<Told>,
    url: &Url,
    sites: Vec<Site>,
    tell: EventLoopProxy<Told>,
    with_bar: bool,
) -> Result<Ready, String> {
    let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
    let configuration = unsafe { WKWebViewConfiguration::new(mtm) };
    let store = unsafe { WKWebsiteDataStore::nonPersistentDataStore(mtm) };
    let preferences = unsafe { configuration.preferences() };

    let guarded = guarded(macos_major(), can_guard(&store))?;
    if guarded {
        let guard = preview_guard::start(sites.clone(), close_for_good)
            .map_err(|e| format!("could not start the guard: {e}"))?;
        use_guard(&store, &guard)?;
        turn_off(&preferences)?;
        let rules = rules(&sites);
        #[cfg(debug_assertions)]
        let rules = rehearsal::rules(rules);
        use_rules(&configuration, &rules, mtm)?;
    }
    unsafe {
        // Both ask Apple or the network about what is on the page, from outside the view.
        preferences.setFraudulentWebsiteWarningEnabled(false);
        configuration.setAllowsAirPlayForMediaPlayback(false);
        configuration.setWebsiteDataStore(&store);
    }
    #[cfg(debug_assertions)]
    rehearsal::pretend_camera(&preferences);

    let window = tao::window::WindowBuilder::new()
        .with_title(title(url, None, guarded))
        .with_inner_size(tao::dpi::LogicalSize::new(FIRST_SIZE.0, FIRST_SIZE.1))
        .with_visible(false)
        .build(event_loop)
        .map_err(|e| format!("could not open a window: {e}"))?;
    // No `with_ipc_handler` and no custom protocol, on purpose: see `preview.rs`'s head.
    // And no address: nothing loads before the delegates below are in.
    let builder = wry::WebViewBuilder::new()
        .with_webview_configuration(configuration)
        // A file let go over the page is an upload with no chooser, and one promised by
        // another app arrives with no path at all, so every drag is kept from WebKit.
        .with_drag_drop_handler(|_: DragDropEvent| true);
    let view = if with_bar {
        // Below the bar, and resized with the window as a whole-window view is.
        let below = builder
            .with_bounds(wry::Rect {
                position: tao::dpi::LogicalPosition::new(0.0, BAR_HEIGHT).into(),
                size: tao::dpi::LogicalSize::new(FIRST_SIZE.0, FIRST_SIZE.1 - BAR_HEIGHT).into(),
            })
            .build_as_child(&window);
        if let Ok(view) = &below {
            const SIZABLE: usize = 2 | 16;
            let () = unsafe { msg_send![&*view.webview(), setAutoresizingMask: SIZABLE] };
        }
        below
    } else {
        builder.build(&window)
    }
    .map_err(|e| format!("could not make the page's view: {e}"))?;

    let delegate = Delegate::new(Walls { sites, tell }, mtm);
    let (ui, navigation) = (
        ProtocolObject::from_ref(&*delegate),
        ProtocolObject::from_ref(&*delegate),
    );
    let web_view = view.webview();
    unsafe {
        // A firm click hands the link to Quick Look, which loads it outside this view.
        web_view.setAllowsLinkPreview(false);
        web_view.setUIDelegate(Some(ui));
        web_view.setNavigationDelegate(Some(navigation));
        let ours = |object: Option<Retained<NSObject>>| {
            object.is_some_and(|object| std::ptr::eq(Retained::as_ptr(&object).cast(), &*delegate))
        };
        if !ours(msg_send![&*web_view, UIDelegate])
            || !ours(msg_send![&*web_view, navigationDelegate])
            || web_view.allowsLinkPreview()
        {
            return Err("the view would not take the preview's delegates".to_string());
        }
    }
    let bar = with_bar.then(|| Bar::put(&window, &delegate)).transpose()?;
    Ok(Ready {
        window,
        view,
        _delegate: delegate,
        guarded,
        bar,
    })
}

/// Read the main app's channel on a thread of its own, and hand each line to the loop.
fn listen(channel: &UnixStream, tell: EventLoopProxy<Told>) -> Result<(), String> {
    let reading = channel
        .try_clone()
        .map_err(|e| format!("could not read the channel: {e}"))?;
    std::thread::spawn(move || {
        for line in BufReader::new(reading).lines() {
            let Ok(line) = line else { break };
            let told = match control::read(&line) {
                Ok(told) => Told::Control(told),
                Err(refused) => Told::Unreadable(refused),
            };
            if tell.send_event(told).is_err() {
                return;
            }
        }
        let _ = tell.send_event(Told::ChannelEnded);
    });
    Ok(())
}

/// One line to the main app. A channel that will not take it has closed, which the reader
/// hears too.
fn say(channel: &mut Option<UnixStream>, said: &Said) {
    if let (Some(channel), Ok(mut line)) = (channel.as_mut(), serde_json::to_vec(said)) {
        line.push(b'\n');
        let _ = channel.write_all(&line);
    }
}

/// What the preview does with one message of the session now driving it.
fn act(view: &wry::WebView, sites: &[Site], told: &control::Told, generation: u64) -> Reply {
    if let Err(refused) = control::check(told, generation) {
        return refused;
    }
    match &told.message {
        // The address as `check` read it, so what was checked is what is loaded.
        Message::Navigate { to } => match control::destination(to) {
            Ok(to) if may_navigate(to.as_str(), sites) => match view.load_url(to.as_str()) {
                Ok(()) => Reply::Dispatched,
                Err(e) => Reply::Refused {
                    reason: format!("the page could not be asked to go there: {e}"),
                },
            },
            Ok(to) => Reply::Refused {
                reason: refusal(to.as_str()),
            },
            Err(refused) => refused,
        },
        // 044 T013 to T018 build these, each behind Rules in the main app.
        _ => Reply::Refused {
            reason: "this preview does not do that yet".to_string(),
        },
    }
}

/// Open the page and stay until its window closes. `control` is the main app's channel,
/// when the app opened it.
pub fn show(url: Url, sites: Vec<Site>, control: Option<UnixStream>) -> i32 {
    #[cfg_attr(
        not(debug_assertions),
        allow(unused_mut, reason = "only a rehearsal changes it")
    )]
    let mut event_loop = EventLoopBuilder::<Told>::with_user_event().build();
    #[cfg(debug_assertions)]
    rehearsal::stay_behind(&mut event_loop);
    let tell = event_loop.create_proxy();
    let reach = sites.clone();
    let opened =
        prepare(&event_loop, &url, sites, tell.clone(), control.is_some()).and_then(|ready| {
            if let Some(channel) = &control {
                listen(channel, tell)?;
            }
            ready
                .view
                .load_url(url.as_str())
                .map_err(|e| format!("could not open the page: {e}"))?;
            Ok(ready)
        });
    let mut channel = control;
    let ready = match opened {
        Ok(ready) => ready,
        Err(problem) => {
            eprintln!("tervin preview: {problem}");
            // The app that opened it is waiting to hear, and tells the person why.
            say(&mut channel, &Said::Failed { reason: problem });
            return crate::cli::EXIT_FAILED;
        }
    };
    ready.window.set_visible(true);
    say(&mut channel, &Said::Ready);

    let mut shown = url;
    let mut said = HashSet::new();
    // The session driving this window, and the document now shown: a navigation counts one.
    let mut driving: Option<u64> = None;
    let mut generation = 0u64;
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *control_flow = ControlFlow::Exit,
            Event::UserEvent(Told::At(at)) => {
                generation += 1;
                if let Ok(at) = Url::parse(&at) {
                    if on_this_machine(&at) {
                        shown = at;
                        ready.window.set_title(&title(&shown, None, ready.guarded));
                    }
                }
            }
            Event::UserEvent(Told::Refused(to)) => {
                let refused = refusal(&to);
                ready
                    .window
                    .set_title(&title(&shown, Some(&refused), ready.guarded));
                // Once each: a page asks for what it is refused again and again.
                if !said.contains(&refused) {
                    eprintln!("tervin preview: refused: {refused}");
                    said.insert(refused);
                }
            }
            Event::UserEvent(Told::Control(told)) => match (&told.message, driving) {
                (Message::Driving { by: Some(by) }, None) => {
                    driving = Some(told.session);
                    if let Some(shown) = &ready.bar {
                        shown.say(&bar(Some(by)), true);
                    }
                }
                // What is not from the session driving it is from one that has ended.
                (_, now) if now != Some(told.session) => {}
                (Message::Driving { by: None }, _) => {
                    driving = None;
                    if let Some(shown) = &ready.bar {
                        shown.say(&bar(None), false);
                    }
                }
                // The window closes, and with it whatever the agent set going in the page.
                (Message::Stop, _) => *control_flow = ControlFlow::Exit,
                _ => {
                    let reply = act(&ready.view, &reach, &told, generation);
                    say(
                        &mut channel,
                        &Said::Reply {
                            session: told.session,
                            seq: told.seq,
                            reply,
                            document: Some(generation),
                        },
                    );
                }
            },
            Event::UserEvent(Told::Unreadable(reply)) => {
                say(
                    &mut channel,
                    &Said::Reply {
                        session: 0,
                        seq: 0,
                        reply,
                        document: None,
                    },
                );
            }
            Event::UserEvent(Told::StopPressed) => {
                if let Some(session) = driving {
                    say(&mut channel, &Said::StoppedHere { session });
                    *control_flow = ControlFlow::Exit;
                }
            }
            Event::UserEvent(Told::ChannelEnded) => {
                channel = None;
                driving = None;
                let gone = "Tervin has closed, so no agent can drive this page";
                if let Some(shown) = &ready.bar {
                    shown.say(gone, false);
                }
                eprintln!("tervin preview: {gone}.");
            }
            _ => {}
        }
    })
}

/// What `tests/preview_guard.rs` needs of the real process and a person never does. Read in
/// a debug build only, and none of it takes a wall down.
#[cfg(debug_assertions)]
mod rehearsal {
    use super::*;

    fn named() -> Option<String> {
        std::env::var("TERVIN_PREVIEW_REHEARSAL").ok()
    }

    /// Not in front of whatever the person at this Mac is typing in.
    pub fn stay_behind(event_loop: &mut EventLoop<Told>) {
        use tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS};
        if named().is_some() {
            event_loop.set_activation_policy(ActivationPolicy::Accessory);
            event_loop.set_activate_ignoring_other_apps(false);
        }
    }

    /// Rules WebKit will not take.
    pub fn rules(real: String) -> String {
        match named().as_deref() {
            Some("unguarded") => "not rules".to_string(),
            _ => real,
        }
    }

    /// WebKit's own pretend camera, so that asking for one is never asking for a real one.
    /// `MediaDevicesEnabled` is what an `Info.plist` with a camera sentence would turn on.
    pub fn pretend_camera(preferences: &WKPreferences) {
        if named().is_none() {
            return;
        }
        unsafe {
            let features: Retained<NSArray<NSObject>> =
                msg_send![WKPreferences::class(), _features];
            for feature in features.iter() {
                let key: Retained<NSString> = msg_send![&*feature, key];
                let on = match key.to_string().as_str() {
                    "MediaDevicesEnabled" | "MockCaptureDevicesEnabled" => true,
                    "GetUserMediaRequiresFocus" => false,
                    _ => continue,
                };
                let () = msg_send![preferences, _setEnabled: on, forFeature: &*feature];
            }
        }
    }

    /// Press the page's `#rehearsal` button, if it has one. WebKit takes a script from the
    /// host for a press by the person, which a file chooser insists on.
    pub fn press(view: &WKWebView) {
        if named().is_some() {
            unsafe {
                view.evaluateJavaScript_completionHandler(
                    ns_string!("document.getElementById('rehearsal')?.click()"),
                    None,
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mac_that_should_take_a_guard_and_will_not_opens_no_window() {
        assert_eq!(guarded(Some(15), true), Ok(true));
        assert_eq!(guarded(Some(13), false), Ok(false));
        assert!(guarded(Some(14), false).is_err());
        assert!(guarded(None, false).is_err());
    }

    #[test]
    fn the_rules_let_a_page_reach_its_sites_and_nothing_else_over_the_network() {
        let site = |typed: &str| Site::of(&crate::preview::address(typed).unwrap()).unwrap();
        let list: serde_json::Value =
            serde_json::from_str(&rules(&[site("3000"), site("[::1]:80")])).unwrap();
        let allowed: Vec<&str> = list
            .as_array()
            .unwrap()
            .iter()
            .filter(|rule| rule["action"]["type"] == "ignore-previous-rules")
            .map(|rule| rule["trigger"]["url-filter"].as_str().unwrap())
            .collect();
        assert_eq!(
            allowed,
            [
                "^http://localhost:3000/",
                "^https://localhost:3000/",
                "^ws://localhost:3000/",
                "^wss://localhost:3000/",
                // An address leaves out the port its scheme implies.
                "^http://\\[::1\\]/",
                "^https://\\[::1\\]:80/",
                "^ws://\\[::1\\]/",
                "^wss://\\[::1\\]:80/",
            ]
        );
        // The blocks come first: a rule can only undo one before it.
        assert_eq!(list[0]["action"]["type"], "block");
        assert_eq!(list[1]["action"]["type"], "block");
    }
}
