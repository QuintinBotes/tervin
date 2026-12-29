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
use std::os::unix::fs::OpenOptionsExt;
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::ptr::null_mut;
use std::rc::Rc;
use std::time::{Duration, Instant};

use block2::{DynBlock, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, NSObject, NSObjectProtocol, ProtocolObject, Sel};
use objc2::{
    define_class, msg_send, sel, ClassType, DefinedClass, MainThreadMarker, MainThreadOnly,
};
use objc2_app_kit::{
    NSApplication, NSBackingStoreType, NSEvent, NSEventType, NSImage, NSMenu, NSMenuItem, NSPanel,
    NSWindowAnimationBehavior, NSWindowCollectionBehavior, NSWindowOrderingMode, NSWindowStyleMask,
};
use objc2_foundation::{
    ns_string, NSActivityOptions, NSArray, NSData, NSDate, NSDictionary, NSError, NSNumber,
    NSPoint, NSProcessInfo, NSRect, NSRunLoop, NSSize, NSString, NSURLAuthenticationChallenge,
    NSURLAuthenticationMethodServerTrust, NSURLCredential, NSURLSessionAuthChallengeDisposition,
    NSUTF8StringEncoding, NSURL,
};
use objc2_web_kit::{
    WKContentRuleList, WKContentRuleListStore, WKFrameInfo, WKMediaCaptureType, WKNavigation,
    WKNavigationAction, WKNavigationActionPolicy, WKNavigationDelegate, WKNavigationResponse,
    WKNavigationResponsePolicy, WKOpenPanelParameters, WKPermissionDecision, WKPreferences,
    WKSecurityOrigin, WKUIDelegate, WKUserScript, WKUserScriptInjectionTime, WKWebView,
    WKWebViewConfiguration, WKWebsiteDataStore,
};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopProxy};
use tauri::Url;
use wry::{DragDropEvent, WebViewBuilderExtMacos, WebViewExtMacOS};

use crate::preview::{
    bar, internet_place, internet_refusal, internet_title, may_navigate, on_the_internet,
    on_this_machine, place, refusal, title, Reach, Site, KEEPS_SIGN_INS, NOTHING_KEPT,
};
use crate::preview_control::{self as control, Message, Observer, PageBar, PaneAct, Reply, Said};
use crate::preview_guard::{self, Guard, Internet, Lets};
use crate::preview_keeps::{closed, while_tervin_waits, Keeping, Outcome};
use crate::profile_seal::Seal;

/// The first frame. Wide enough for a desktop layout's first breakpoint (1024) with a
/// scrollbar, and short enough to sit on a 13-inch screen beside the Dock.
const FIRST_SIZE: (f64, f64) = (1100.0, 760.0);

/// The height of Tervin's own bar above the page, in points: one line of the system's text
/// and a button, as a window's toolbar is.
const BAR_HEIGHT: f64 = 32.0;

/// What the bar of a window that keeps sign-ins says.
const KEEPS: &str = "Keeps sign-ins. No agent can use this window.";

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

/// Turned off as well in an internet window, and it does not open unless these are. A worker
/// that outlives its page loads with no page to ask about a certificate, and macOS then
/// answers for itself. The last is the same switch as above, which a local window tries.
const OFF_ON_THE_INTERNET: [&str; 4] = [
    "PeerConnectionEnabled",
    "ServiceWorkersEnabled",
    "SharedWorkerEnabled",
    "WebTransportEnabled",
];

/// And these where this macOS has them: a report sent to a site a day after the click, loads
/// of pages nobody has asked for, and sheets of the system's own that a page could put up.
const OFF_IF_THERE: [&str; 6] = [
    "PrivateClickMeasurementEnabled",
    "SpeculationRulesPrefetchEnabled",
    "RemotePlaybackEnabled",
    "NotificationsEnabled",
    "WebAuthenticationEnabled",
    "WebShareEnabled",
];

/// `WKNavigationActionPolicyAllow` that hands the address to no other app, however the site
/// says it is linked to one. WebKit's own and private (`_WKNavigationActionPolicyAllowWithoutTryingAppLink`).
const ALLOW_IN_THIS_WINDOW: WKNavigationActionPolicy = WKNavigationActionPolicy(3);

/// What the view tells the window, which owns the title.
enum Told {
    /// The top frame is now showing this address.
    At(String),
    /// Something the page asked for was refused.
    Refused(String),
    /// This host's certificate is not one macOS trusts without fetching anything.
    Unproven(String),
    /// The page asked for did not come, and what is shown is what was there before.
    Unreached,
    /// A line from the main app's channel, read.
    Control(control::Told),
    /// WebKit answered. The session, or the document under a press, may have changed.
    Finished {
        session: u64,
        seq: u64,
        document: Option<u64>,
        /// Past this the app has stopped waiting, and a click or typing is not done.
        deadline_ms: Option<u64>,
        finish: Finish,
    },
    /// A line from the channel that is none of its kinds, and the refusal to send back.
    Unreadable(Reply),
    /// The main app's end of the channel closed: it has exited, or let the preview go.
    ChannelEnded,
    /// The person pressed Stop in the bar.
    StopPressed,
    /// The person pressed Forget everything in the bar of a window that keeps sign-ins.
    ForgetPressed,
    /// A page finished loading.
    Loaded,
    /// What the store holds, taken out of it to be sealed.
    Taken(Outcome),
    /// The page's panel has the keyboard, or has let it go.
    Keys(bool),
    /// ⌘L or, where true, ⌘W in a page that is in a pane.
    Left(bool),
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

define_class!(
    /// The window of a page that is drawn in one of Tervin's panes (#1029): no title and no edge,
    /// and a press in it gives it the keyboard without making this process the app in front.
    #[unsafe(super(NSPanel))]
    #[thread_kind = MainThreadOnly]
    #[ivars = EventLoopProxy<Told>]
    struct PagePanel;

    impl PagePanel {
        /// A window without a title bar says no to this by itself, and the page could not be typed in.
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_have_the_keyboard(&self) -> bool {
            true
        }

        #[unsafe(method(canBecomeMainWindow))]
        fn can_be_main(&self) -> bool {
            false
        }

        #[unsafe(method(becomeKeyWindow))]
        fn has_the_keyboard(&self) {
            let () = unsafe { msg_send![super(self), becomeKeyWindow] };
            let _ = self.ivars().send_event(Told::Keys(true));
        }

        #[unsafe(method(resignKeyWindow))]
        fn let_the_keyboard_go(&self) {
            let () = unsafe { msg_send![super(self), resignKeyWindow] };
            let _ = self.ivars().send_event(Told::Keys(false));
        }

        #[unsafe(method(backToTervin:))]
        fn back_to_tervin(&self, _sender: Option<&NSObject>) {
            let _ = self.ivars().send_event(Told::Left(false));
        }

        #[unsafe(method(closeThePane:))]
        fn close_the_pane(&self, _sender: Option<&NSObject>) {
            let _ = self.ivars().send_event(Told::Left(true));
        }
    }
);

impl PagePanel {
    fn new(tell: EventLoopProxy<Told>, mtm: MainThreadMarker) -> Retained<Self> {
        let panel = Self::alloc(mtm).set_ivars(tell);
        let first = NSRect::new(
            NSPoint::new(0.0, 0.0),
            NSSize::new(FIRST_SIZE.0, FIRST_SIZE.1),
        );
        let panel: Retained<Self> = unsafe {
            msg_send![super(panel),
                initWithContentRect: first,
                styleMask: NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel,
                backing: NSBackingStoreType::Buffered,
                defer: false
            ]
        };
        unsafe { panel.setReleasedWhenClosed(false) };
        // This process is never the app in front, and a panel goes by itself where that is so.
        panel.setHidesOnDeactivate(false);
        panel.setHasShadow(false);
        panel.setMovable(false);
        // A panel fades and grows as it comes and goes, and is still on the screen while it does.
        panel.setAnimationBehavior(NSWindowAnimationBehavior::None);
        let () = unsafe { msg_send![&*panel, setRestorable: false] };
        // Over a Tervin that fills the screen too, and no stop of its own for ⌘` or Mission Control.
        panel.setCollectionBehavior(
            NSWindowCollectionBehavior::MoveToActiveSpace
                | NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::Transient
                | NSWindowCollectionBehavior::IgnoresCycle,
        );
        // For a screen reader, which reads a window's title where none is drawn.
        panel.setTitle(ns_string!("Web page in a Tervin pane"));
        panel
    }

    /// `NSFloatingWindowLevel`: one above Tervin's window, which a press on it raises over
    /// everything at its own level, and below every menu, dialog and notice.
    const IN_FRONT: isize = 3;

    fn put(&self, frame: [f64; 4], over: i64, front: bool) {
        let [x, y, width, height] = frame;
        let frame = NSRect::new(NSPoint::new(x, y), NSSize::new(width, height));
        let level = if front { Self::IN_FRONT } else { 0 };
        let moved = self.frame() != frame;
        if moved {
            self.setFrame_display(frame, true);
        }
        if self.isVisible() && self.level() == level && !moved {
            return;
        }
        self.setLevel(level);
        #[cfg(debug_assertions)]
        if rehearsal::behind() {
            self.orderBack(None);
            return;
        }
        if front {
            self.orderFrontRegardless();
        } else {
            self.orderWindow_relativeTo(NSWindowOrderingMode::Above, over as isize);
        }
    }

    /// Off the screen, and with it whatever the page has open: a list, a date's calendar.
    fn take_off(&self) {
        for window in NSApplication::sharedApplication(self.mtm()).windows() {
            window.orderOut(None);
        }
        self.orderOut(None);
    }
}

/// What the page's view is in.
enum Frame {
    Window(tao::window::Window),
    Pane(Retained<PagePanel>),
}

impl Frame {
    /// A panel draws no title: the bar in Tervin's pane says what a title would.
    fn set_title(&self, title: &str) {
        if let Frame::Window(window) = self {
            window.set_title(title);
        }
    }
}

impl wry::raw_window_handle::HasWindowHandle for PagePanel {
    fn window_handle(
        &self,
    ) -> Result<wry::raw_window_handle::WindowHandle<'_>, wry::raw_window_handle::HandleError> {
        use wry::raw_window_handle::{
            AppKitWindowHandle, HandleError, RawWindowHandle, WindowHandle,
        };
        let content = self.contentView().ok_or(HandleError::Unavailable)?;
        let content = std::ptr::NonNull::from(&*content).cast();
        // SAFETY: the panel keeps its content view for as long as it lives.
        Ok(unsafe {
            WindowHandle::borrow_raw(RawWindowHandle::AppKit(AppKitWindowHandle::new(content)))
        })
    }
}

struct Walls {
    reach: Reach,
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
            let allowed = may_navigate(&to, &self.ivars().reach);
            if !allowed {
                self.tell(Told::Refused(to));
            }
            answer.call((match self.ivars().reach {
                _ if !allowed || download => WKNavigationActionPolicy::Cancel,
                Reach::Local(_) => WKNavigationActionPolicy::Allow,
                Reach::Internet => ALLOW_IN_THIS_WINDOW,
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

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn failed(
            &self,
            _view: &WKWebView,
            _navigation: Option<&WKNavigation>,
            error: &NSError,
        ) {
            if did_not_come(&error.domain().to_string(), error.code()) {
                self.tell(Told::Unreached);
            }
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, _view: &WKWebView, _navigation: Option<&WKNavigation>) {
            self.tell(Told::Loaded);
            #[cfg(debug_assertions)]
            {
                rehearsal::press(_view);
                rehearsal::use_menu(_view);
            }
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
            // Anything that would prove who the person is, a password or a certificate, is
            // cancelled.
            let space = challenge.protectionSpace();
            if *space.authenticationMethod() != *unsafe { NSURLAuthenticationMethodServerTrust } {
                answer.call((
                    NSURLSessionAuthChallengeDisposition::CancelAuthenticationChallenge,
                    null_mut(),
                ));
                return;
            }
            // A server proving who it is is checked here, with nothing fetched.
            match trusted_without_the_network(&space) {
                Some(credential) => answer.call((
                    NSURLSessionAuthChallengeDisposition::UseCredential,
                    Retained::as_ptr(&credential).cast_mut(),
                )),
                None => {
                    // Never answered. Any answer, a refusal most of all, has macOS judge the
                    // certificate again with fetching on, at an address the server chose and
                    // from a process no proxy covers (`spikes.md`). WebKit stops the program
                    // if it sees the block let go unanswered, so it is kept for good.
                    std::mem::forget(answer.copy());
                    self.tell(Told::Unproven(space.host().to_string()));
                }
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

        /// The same for Forget everything.
        #[unsafe(method(forgetAll:))]
        fn forget_pressed(&self, _sender: Option<&NSObject>) {
            self.tell(Told::ForgetPressed);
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

/// macOS's verdict on a server's certificate with fetching turned off: left to itself it
/// fetches a missing issuer from the address the certificate names, from a process the guard
/// does not cover.
fn trusted_without_the_network(
    space: &objc2_foundation::NSURLProtectionSpace,
) -> Option<Retained<NSURLCredential>> {
    unsafe {
        let trust: *mut libc::c_void = msg_send![space, serverTrust];
        #[cfg(debug_assertions)]
        rehearsal::trust_the_tests_own_root(trust);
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

/// Whether every preview this Mac opens has its guard: from macOS 14, one that cannot be given it
/// does not open (`guarded`).
pub(crate) fn every_preview_guarded() -> bool {
    macos_major().is_some_and(|major| major >= GUARDED_FROM)
}

pub(crate) fn macos_major() -> Option<u32> {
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
///
/// What is in `must` is off or the answer is an error; what is in `try_too` is off where this
/// macOS has it.
fn turn_off(
    preferences: &WKPreferences,
    must: &[&'static str],
    try_too: &[&'static str],
) -> Result<(), String> {
    let no = |what: &str| format!("this macOS will not turn {what} off");
    let class: &AnyClass = WKPreferences::class();
    if !class.metaclass().responds_to(sel!(_features))
        || !class.responds_to(sel!(_setEnabled:forFeature:))
        || !class.responds_to(sel!(_isEnabledForFeature:))
    {
        return Err(no(must[0]));
    }
    let mut found = HashSet::new();
    unsafe {
        let features: Retained<NSArray<NSObject>> = msg_send![class, _features];
        for feature in features.iter() {
            let key: Retained<NSString> = msg_send![&*feature, key];
            let key = key.to_string();
            let Some(name) = must.iter().chain(try_too).find(|name| key == **name) else {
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
    match must.iter().find(|name| !found.contains(*name)) {
        Some(name) => Err(no(name)),
        None => Ok(()),
    }
}

/// The rules as WebKit reads them: nothing over http or a socket, but for these sites, or
/// but for names over https.
///
/// `data:`, `blob:` and `about:` are left alone, since nothing is sent to load them.
fn rules(reach: &Reach) -> String {
    let block = ["^https?://", "^wss?://"].map(|filter| (filter.to_string(), "block"));
    let rest: Vec<(String, &str)> = match reach {
        Reach::Local(sites) => sites
            .iter()
            .flat_map(Site::filters)
            .map(|filter| (filter, "ignore-previous-rules"))
            .collect(),
        Reach::Internet => {
            // A letter in the host is what an address written as numbers never has, once
            // WebKit has put it in its one spelling. No `@` fits, so no user name does.
            let name = "[a-z0-9._-]*[a-z][a-z0-9._-]*";
            ["https", "wss"]
                .into_iter()
                .flat_map(|scheme| ["/", ":[0-9]+/"].map(|end| format!("^{scheme}://{name}{end}")))
                .map(|filter| (filter, "ignore-previous-rules"))
                // macOS sends these round the proxy, so the names are held here.
                .chain(
                    ["localhost", "[a-z0-9._-]*[.]localhost"]
                        .map(|name| (format!("^[a-z]+://{name}[.]?[:/]"), "block")),
                )
                .collect()
        }
    };
    let list: Vec<_> = block
        .into_iter()
        .chain(rest)
        .map(|(filter, action)| {
            serde_json::json!({"trigger": {"url-filter": filter}, "action": {"type": action}})
        })
        .collect();
    serde_json::Value::from(list).to_string()
}

fn random_start() -> u32 {
    let mut bytes = [0u8; 4];
    let _ = getrandom::fill(&mut bytes);
    u32::from_ne_bytes(bytes) | 1
}

fn random_name() -> Result<String, String> {
    let mut name = [0u8; 16];
    getrandom::fill(&mut name).map_err(|e| format!("could not choose a random name: {e}"))?;
    Ok(name.iter().map(|b| format!("{b:02x}")).collect())
}

/// Compile the rules and hand them to the view's configuration.
fn use_rules(
    configuration: &WKWebViewConfiguration,
    rules: &str,
    mtm: MainThreadMarker,
) -> Result<(), String> {
    // WebKit keeps what it compiles in a file. A folder of this process's own, removed once
    // the list is in, because a preview keeps nothing.
    let name = random_name()?;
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
    window: Frame,
    view: wry::WebView,
    /// The view holds both of its delegates weakly.
    _delegate: Retained<Delegate>,
    guarded: bool,
    /// Only a preview the main app opened has one, and not in a pane, which no agent drives.
    bar: Option<Bar>,
    /// A window that keeps sign-ins, which has a bar too.
    keeping: Option<Keeping>,
}

/// What a bar's button says, what it calls, and how wide it is.
type Press = (&'static str, Sel, f64);

fn stop() -> Press {
    ("Stop", sel!(stopDriving:), 84.0)
}
/// Wide enough for the second press's words.
const FORGET: &str = "Forget everything";
fn forget() -> Press {
    (FORGET, sel!(forgetAll:), 250.0)
}
const FORGET_AGAIN: &str = "Press again to forget everything";

/// How long the second press of [`FORGET`] may take. A press that long after is a new first one.
const PRESS_AGAIN: Duration = Duration::from_secs(5);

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
    fn put(
        window: &tao::window::Window,
        target: &Delegate,
        words: &str,
        (press, action, wide): Press,
    ) -> Result<Bar, String> {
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
            let said: *mut AnyObject =
                msg_send![class(c"NSTextField")?, labelWithString: &*NSString::from_str(words)];
            let stop: *mut AnyObject = msg_send![
                class(c"NSButton")?,
                buttonWithTitle: &*NSString::from_str(press),
                target: target,
                action: action
            ];
            if said.is_null() || stop.is_null() {
                return Err("could not make the bar".to_string());
            }
            // Width-sizable and pinned to the top; the button also to the right edge.
            const WIDE: usize = 2;
            const FROM_RIGHT: usize = 1;
            const FROM_TOP: usize = 8;
            let () = msg_send![said, setFrame: NSRect::new(NSPoint::new(12.0, top + 7.0), NSSize::new(whole.size.width - wide - 36.0, 18.0))];
            let () = msg_send![said, setAutoresizingMask: WIDE | FROM_TOP];
            let () = msg_send![stop, setFrame: NSRect::new(NSPoint::new(whole.size.width - wide - 12.0, top + 3.0), NSSize::new(wide, 26.0))];
            let () = msg_send![stop, setAutoresizingMask: FROM_RIGHT | FROM_TOP];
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

    fn name_button(&self, words: &str) {
        let () = unsafe { msg_send![self.stop, setTitle: &*NSString::from_str(words)] };
    }
}

/// The internet, or what a test puts in its place.
fn internet() -> Internet {
    #[cfg(debug_assertions)]
    if let Some(pretend) = rehearsal::pretend_internet() {
        return pretend;
    }
    Internet::default()
}

/// Whether a page that failed to load is one the network did not bring. The others are the
/// delegate's own refusals, said already, and a page left for another before it came.
fn did_not_come(domain: &str, code: isize) -> bool {
    const CANCELLED: isize = -999;
    domain == "NSURLErrorDomain" && code != CANCELLED
}

/// `kept` is what the title says an internet window keeps.
fn title_of(
    reach: &Reach,
    shown: &Url,
    refused: Option<&str>,
    guarded: bool,
    kept: &str,
) -> String {
    match reach {
        Reach::Local(_) => title(shown, refused, guarded),
        Reach::Internet => internet_title(shown, refused, kept),
    }
}

/// `steered` where the app can ask for what is on the page, `pane` where it draws it in one,
/// `kept` where the window keeps sign-ins: the profile, open, and what is in it.
fn prepare(
    event_loop: &EventLoop<Told>,
    url: &Url,
    reach: Reach,
    tell: EventLoopProxy<Told>,
    steered: bool,
    pane: bool,
    kept: Option<(Seal, Vec<u8>)>,
) -> Result<Ready, String> {
    let with_bar = (steered && !pane) || kept.is_some();
    let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
    let configuration = unsafe { WKWebViewConfiguration::new(mtm) };
    let store = unsafe { WKWebsiteDataStore::nonPersistentDataStore(mtm) };
    let preferences = unsafe { configuration.preferences() };

    let guarded = guarded(macos_major(), can_guard(&store))?;
    if !guarded && reach == Reach::Internet {
        return Err("internet windows need macOS 14 or later".to_string());
    }
    if guarded {
        let lets = match &reach {
            Reach::Local(sites) => Lets::Sites(sites.clone()),
            Reach::Internet => Lets::Internet(internet()),
        };
        let guard = preview_guard::start(lets, close_for_good)
            .map_err(|e| format!("could not start the guard: {e}"))?;
        use_guard(&store, &guard)?;
        match reach {
            Reach::Local(_) => turn_off(&preferences, &OFF[..1], &OFF[1..])?,
            Reach::Internet => {
                let too = [&OFF[1..], &OFF_IF_THERE].concat();
                turn_off(&preferences, &OFF_ON_THE_INTERNET, &too)?;
            }
        }
        let rules = rules(&reach);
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
    let keeping = kept
        .map(|(seal, plain)| Keeping::start(seal, &plain, &store))
        .transpose()?;
    let says = match keeping {
        Some(_) => KEEPS_SIGN_INS,
        None => NOTHING_KEPT,
    };

    let window = if pane {
        Frame::Pane(PagePanel::new(tell.clone(), mtm))
    } else {
        let window = tao::window::WindowBuilder::new()
            .with_title(title_of(&reach, url, None, guarded, says))
            .with_inner_size(tao::dpi::LogicalSize::new(FIRST_SIZE.0, FIRST_SIZE.1))
            .with_visible(false)
            .build(event_loop)
            .map_err(|e| format!("could not open a window: {e}"))?;
        if reach == Reach::Internet {
            use tao::platform::macos::WindowExtMacOS;
            // macOS writes a window's title down to open it again after a restart.
            let window = window.ns_window() as *mut AnyObject;
            let () = unsafe { msg_send![window, setRestorable: false] };
        }
        Frame::Window(window)
    };
    // No `with_ipc_handler` and no custom protocol, on purpose: see `preview.rs`'s head.
    // And no address: nothing loads before the delegates below are in.
    let builder = wry::WebViewBuilder::new()
        .with_webview_configuration(configuration)
        // A file let go over the page is an upload with no chooser, and one promised by
        // another app arrives with no path at all, so every drag is kept from WebKit.
        .with_drag_drop_handler(|_: DragDropEvent| true);
    // Below the bar where there is one, and resized with the window as a whole-window view is.
    let below = |top: f64| wry::Rect {
        position: tao::dpi::LogicalPosition::new(0.0, top).into(),
        size: tao::dpi::LogicalSize::new(FIRST_SIZE.0, FIRST_SIZE.1 - top).into(),
    };
    let sizable = |view: &wry::WebView| {
        const SIZABLE: usize = 2 | 16;
        let () = unsafe { msg_send![&*view.webview(), setAutoresizingMask: SIZABLE] };
    };
    let view = match &window {
        Frame::Pane(panel) => builder
            .with_bounds(below(0.0))
            .build_as_child(&**panel)
            .inspect(sizable),
        Frame::Window(window) if with_bar => builder
            .with_bounds(below(BAR_HEIGHT))
            .build_as_child(window)
            .inspect(sizable),
        Frame::Window(window) => builder.build(window),
    }
    .map_err(|e| format!("could not make the page's view: {e}"))?;

    let on_the_internet = reach == Reach::Internet;
    let delegate = Delegate::new(Walls { reach, tell }, mtm);
    let (ui, navigation) = (
        ProtocolObject::from_ref(&*delegate),
        ProtocolObject::from_ref(&*delegate),
    );
    let web_view = view.webview();
    unsafe {
        // wry turns this on for every view it makes, and a page that fills the screen covers
        // the title and the bar that say what it is. By the older name, which every macOS has.
        let preferences = web_view.configuration().preferences();
        let () = msg_send![&*preferences, _setFullScreenEnabled: false];
        // wry adds no script to a view with no handler. Cleared all the same, so that a wry
        // that starts to gives the page nothing. The content rules stay in place.
        let controller = web_view.configuration().userContentController();
        controller.removeAllUserScripts();
        if steered {
            let script = WKUserScript::initWithSource_injectionTime_forMainFrameOnly(
                WKUserScript::alloc(mtm),
                &NSString::from_str(KEEP_CONSOLE),
                WKUserScriptInjectionTime::AtDocumentStart,
                true,
            );
            controller.addUserScript(&script);
        }
        // A firm click hands the link to Quick Look, which loads it outside this view.
        web_view.setAllowsLinkPreview(false);
        web_view.setUIDelegate(Some(ui));
        web_view.setNavigationDelegate(Some(navigation));
        #[cfg(debug_assertions)]
        rehearsal::stay_awake(&web_view);
        let ours = |object: Option<Retained<NSObject>>| {
            object.is_some_and(|object| std::ptr::eq(Retained::as_ptr(&object).cast(), &*delegate))
        };
        if !ours(msg_send![&*web_view, UIDelegate])
            || !ours(msg_send![&*web_view, navigationDelegate])
            || web_view.allowsLinkPreview()
        {
            return Err("the view would not take the preview's delegates".to_string());
        }
        let fills_the_screen: bool = msg_send![&*preferences, _fullScreenEnabled];
        if fills_the_screen {
            return Err("this macOS will not turn full screen off".to_string());
        }
    }
    put_menu(on_the_internet, pane, mtm);
    let bar = match &window {
        Frame::Window(window) if keeping.is_some() => {
            Some(Bar::put(window, &delegate, KEEPS, forget())?)
        }
        Frame::Window(window) if with_bar => {
            let put = Bar::put(window, &delegate, &bar(None), stop())?;
            put.say(&bar(None), false);
            Some(put)
        }
        _ => None,
    };
    Ok(Ready {
        window,
        view,
        _delegate: delegate,
        guarded,
        bar,
        keeping,
    })
}

/// Read the main app's channel on a thread of its own, and hand each line to the loop. With
/// `pane_only`, which is an internet page's, a line about anything but its pane is dropped here:
/// what asks for the page's words, or acts on it, has no way past this.
fn listen(channel: &UnixStream, tell: EventLoopProxy<Told>, pane_only: bool) -> Result<(), String> {
    let reading = channel
        .try_clone()
        .map_err(|e| format!("could not read the channel: {e}"))?;
    std::thread::spawn(move || {
        for line in BufReader::new(reading).lines() {
            let Ok(line) = line else { break };
            let told = match control::read(&line) {
                Ok(told) if pane_only && !matches!(told.message, Message::Pane { .. }) => {
                    Told::Unreadable(refused("an internet page answers nothing about itself"))
                }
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

// The recorder has to share the page's console. The page can write or forge every
// row, which is why the answer is labelled the page's.
const KEEP_CONSOLE: &str = r#"
(() => {
    const rows = [];
    Object.defineProperty(console, Symbol.for("tervin-preview"), { value: () => rows.slice() });
    for (const level of ["log", "info", "warn", "error", "debug"]) {
        const write = console[level].bind(console);
        console[level] = (...args) => {
            try {
                const line = level + " " + args.map(String).join(" ");
                // A character may take two UTF-16 units. Don't cut one in half.
                rows.push(Array.from(line.slice(0, 1000)).slice(0, 500).join(""));
                if (rows.length > 1000) rows.shift();
            } catch {} // A value's toString can throw. The original call still goes through.
            return write(...args);
        };
    }
})();
"#;

const READ_CONSOLE: &str = r#"console[Symbol.for("tervin-preview")]?.() ?? []"#;

// Read in Tervin's own script world, where the page cannot replace the getter.
const READ_TEXT: &str = r#"return document.body ? document.body.innerText : "";"#;

// The press lands on whatever is at the point, so the point must be the element's.
const CENTRE: &str = r#"
const e = document.querySelector(target);
if (!e) return null;
e.scrollIntoView({block: "center", inline: "center"});
const box = e.getBoundingClientRect();
if (!box.width || !box.height) return null;
const x = box.left + box.width / 2, y = box.top + box.height / 2;
const hit = document.elementFromPoint(x, y);
if (!hit || !(hit === e || e.contains(hit))) return {covered: true};
return {x, y};
"#;

// Focus first: a page can make the field a password field on focus. The keys go to the
// innermost focused element, which a shadow root can hide behind the one named.
const FOCUS: &str = r#"
const e = document.querySelector(target);
if (!e) return null;
e.focus();
let active = document.activeElement;
while (active && active.shadowRoot && active.shadowRoot.activeElement) {
    active = active.shadowRoot.activeElement;
}
const editable = !!active && (active.matches("input, textarea") || active.isContentEditable);
return {
    type: active?.getAttribute("type") ?? "",
    autocomplete: active?.getAttribute("autocomplete") ?? "",
    focused: editable && (active === e || e.contains(active) || !!e.shadowRoot?.contains(active))
};
"#;

const WAIT: &str = r#"
const end = performance.now() + milliseconds;
while (true) {
    if (document.body && document.body.innerText.includes(text)) return true;
    const left = end - performance.now();
    if (left <= 0) return false;
    await new Promise(resolve => setTimeout(resolve, Math.min(200, left)));
}
"#;

const NETWORK: &str = r#"
performance.getEntriesByType("navigation").concat(performance.getEntriesByType("resource"))
    .map(entry => ({kind: entry.initiatorType, address: entry.name}))
"#;

struct Field {
    declared_type: String,
    autocomplete: String,
    focused: bool,
}

enum Finish {
    Click {
        target: String,
        at: Option<NSPoint>,
    },
    Type {
        target: String,
        text: String,
        field: Option<Field>,
    },
    Save(Result<Vec<u8>, String>),
    NetworkInPage,
    Answer(Reply),
}

fn centre(value: &AnyObject) -> Option<NSPoint> {
    let point = value.downcast_ref::<NSDictionary>()?;
    let number = |key: &NSString| {
        Some(
            point
                .objectForKey(key)?
                .downcast_ref::<NSNumber>()?
                .doubleValue(),
        )
    };
    Some(NSPoint::new(
        number(ns_string!("x"))?,
        number(ns_string!("y"))?,
    ))
}

/// JavaScript strings can contain unpaired surrogates. NSString's UTF8String can
/// then be null, even for an otherwise ordinary console row.
fn page_string(value: &AnyObject) -> Option<String> {
    let string = value.downcast_ref::<NSString>()?;
    string
        .canBeConvertedToEncoding(NSUTF8StringEncoding)
        .then(|| string.to_string())
}

fn word(object: &NSDictionary, key: &NSString) -> Option<String> {
    page_string(&*object.objectForKey(key)?)
}

fn field(value: &AnyObject) -> Option<Field> {
    let field = value.downcast_ref::<NSDictionary>()?;
    Some(Field {
        declared_type: word(field, ns_string!("type"))?,
        autocomplete: word(field, ns_string!("autocomplete"))?,
        focused: field
            .objectForKey(ns_string!("focused"))?
            .downcast_ref::<NSNumber>()?
            .boolValue(),
    })
}

/// Build from the parts we can hand on. Even a local URL can carry a password or a
/// query, and a resource with no host can contain its whole body in its address.
fn network_row(entry: &AnyObject) -> Option<String> {
    let entry = entry.downcast_ref::<NSDictionary>()?;
    let kind = word(entry, ns_string!("kind"))?;
    // The fallback reads in the page's world. Don't take an address in place of a kind.
    if kind.is_empty() || !kind.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return None;
    }
    let url = Url::parse(&word(entry, ns_string!("address"))?).ok()?;
    let host = url.host_str()?;
    if on_this_machine(&url) {
        let port = url.port_or_known_default()?;
        Some(format!(
            "{kind} {}://{host}:{port}{}",
            url.scheme(),
            url.path()
        ))
    } else {
        Some(format!("{kind} {host}"))
    }
}

fn page_rows(value: Option<&AnyObject>, row: fn(&AnyObject) -> Option<String>) -> Finish {
    let Some(entries) = value.and_then(AnyObject::downcast_ref::<NSArray>) else {
        return Finish::Answer(refused("could not read the page's rows"));
    };
    Finish::Answer(control::rows(
        entries.iter().filter_map(|entry| row(&entry)).collect(),
    ))
}

fn refused(reason: impl Into<String>) -> Reply {
    Reply::Refused {
        reason: reason.into(),
    }
}

/// WebKit takes a block it can copy. Only its first call owns the answer. In particular,
/// a selector WebKit could not read is treated like one that found nothing.
fn completion(
    answer: impl FnOnce(Option<&AnyObject>) + 'static,
) -> RcBlock<dyn Fn(*mut AnyObject, *mut NSError)> {
    let pending = Cell::new(Some(answer));
    RcBlock::new(move |value: *mut AnyObject, error: *mut NSError| {
        if let Some(answer) = pending.take() {
            answer(if error.is_null() {
                unsafe { value.as_ref() }
            } else {
                None
            });
        }
    })
}

/// The page cannot replace querySelector or the field's getters in this world. Only
/// fixed source goes in the function body, even for an ill-formed selector.
fn ask(
    view: &WKWebView,
    body: &str,
    arguments: &NSDictionary<NSString, AnyObject>,
    answer: impl FnOnce(Option<&AnyObject>) + 'static,
) -> Result<(), String> {
    let class = AnyClass::get(c"WKContentWorld").ok_or("WebKit has no separate script world")?;
    let done = completion(answer);
    unsafe {
        let world: Retained<AnyObject> =
            msg_send![class, worldWithName: ns_string!("tervin-preview")];
        let () = msg_send![view,
            callAsyncJavaScript: &*NSString::from_str(body),
            arguments: arguments,
            inFrame: None::<&WKFrameInfo>,
            inContentWorld: &*world,
            completionHandler: &*done
        ];
    }
    Ok(())
}

/// WebKit draws just the page, including when another window covers it. Only the
/// encoded bytes leave the completion block, so no AppKit object crosses threads.
fn snapshot(view: &WKWebView, done: impl FnOnce(Finish) + 'static) {
    let pending = Cell::new(Some(done));
    let taken = RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
        if let Some(done) = pending.take() {
            let bytes = match unsafe { image.as_ref() } {
                Some(image) if error.is_null() => png(image),
                _ => Err("WebKit could not take a picture of the page".into()),
            };
            done(Finish::Save(bytes));
        }
    });
    unsafe {
        let () = msg_send![view, takeSnapshotWithConfiguration: None::<&AnyObject>, completionHandler: &*taken];
    }
}

fn png(image: &NSImage) -> Result<Vec<u8>, String> {
    let tiff = image
        .TIFFRepresentation()
        .ok_or("could not get the picture as TIFF")?;
    let class = AnyClass::get(c"NSBitmapImageRep").ok_or("AppKit has no bitmap reader")?;
    const PNG: usize = 4;
    unsafe {
        let bitmap: Option<Retained<AnyObject>> = msg_send![class, imageRepWithData: &*tiff];
        let bitmap = bitmap.ok_or("could not read the picture as a bitmap")?;
        let properties = NSDictionary::<NSString, AnyObject>::new();
        let data: Option<Retained<NSData>> =
            msg_send![&*bitmap, representationUsingType: PNG, properties: &*properties];
        Ok(data
            .filter(|data| !data.is_empty())
            .ok_or("could not encode the picture as PNG")?
            .to_vec())
    }
}

fn save(bytes: Vec<u8>) -> Result<Reply, String> {
    let path = std::env::temp_dir().join(format!("tervin-capture-{}.png", random_name()?));
    let path = path
        .to_str()
        .ok_or("could not read the temporary directory's name")?;
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)
        .map_err(|e| format!("could not create the picture: {e}"))?;
    if let Err(e) = file.write_all(&bytes) {
        let _ = std::fs::remove_file(path);
        return Err(format!("could not write the picture: {e}"));
    }
    Ok(Reply::Picture {
        observer: Observer::Page,
        path: path.into(),
    })
}

fn selector(target: &str) -> Retained<NSDictionary<NSString, AnyObject>> {
    NSDictionary::from_slices(&[ns_string!("target")], &[&*NSString::from_str(target)])
}

fn read_in_page(
    view: &WKWebView,
    source: &str,
    row: fn(&AnyObject) -> Option<String>,
    done: impl FnOnce(Finish) + 'static,
) {
    let read = completion(move |value| done(page_rows(value, row)));
    unsafe {
        view.evaluateJavaScript_completionHandler(&NSString::from_str(source), Some(&read));
    }
}

fn start(
    view: &WKWebView,
    message: Message,
    done: impl FnOnce(Finish) + 'static,
) -> Result<(), String> {
    match message {
        Message::Click { target } => ask(view, CENTRE, &selector(&target), move |value| {
            let covered = value
                .and_then(AnyObject::downcast_ref::<NSDictionary>)
                .is_some_and(|box_| box_.objectForKey(ns_string!("covered")).is_some());
            done(if covered {
                Finish::Answer(refused(format!(
                    "{target} is covered by another element, so it was not pressed"
                )))
            } else {
                Finish::Click {
                    target,
                    at: value.and_then(centre),
                }
            });
        }),
        Message::Type { target, text } => ask(view, FOCUS, &selector(&target), move |value| {
            done(Finish::Type {
                target,
                text,
                field: value.and_then(field),
            });
        }),
        Message::WaitForText { text, seconds } => {
            let limit = NSNumber::numberWithDouble(control::wait(seconds).as_secs_f64() * 1000.0);
            let arguments = NSDictionary::<NSString, AnyObject>::from_slices(
                &[ns_string!("text"), ns_string!("milliseconds")],
                &[&*NSString::from_str(&text), &*limit],
            );
            ask(view, WAIT, &arguments, move |value| {
                // The script always answers true or false; no answer means the document it ran
                // in went away, often before the loop has heard of the next one.
                let found = value.and_then(AnyObject::downcast_ref::<NSNumber>);
                done(Finish::Answer(match found {
                    Some(found) if found.boolValue() => Reply::Found,
                    Some(_) => Reply::TimedOut,
                    None => refused(
                        "the page left the document before it answered, so the answer would be stale",
                    ),
                }));
            })
        }
        Message::Console => {
            read_in_page(view, READ_CONSOLE, page_string, done);
            Ok(())
        }
        Message::Network => ask(
            view,
            &format!("return ({NETWORK})"),
            &NSDictionary::new(),
            move |value| {
                // Even a page with no subresources has its navigation. If WebKit
                // shows us neither here, try once in the page's world.
                let entries = value.and_then(AnyObject::downcast_ref::<NSArray>);
                done(if entries.is_none_or(|entries| entries.is_empty()) {
                    Finish::NetworkInPage
                } else {
                    page_rows(value, network_row)
                });
            },
        ),
        Message::Capture => {
            snapshot(view, done);
            Ok(())
        }
        // In memory, never a file: the person attaches what is held (spec 034 US3).
        Message::Screenshot => {
            snapshot(view, move |finish| {
                done(match finish {
                    Finish::Save(Ok(bytes)) => Finish::Answer(Reply::Png {
                        observer: Observer::Page,
                        png_base64: base64::Engine::encode(
                            &base64::engine::general_purpose::STANDARD,
                            bytes,
                        ),
                    }),
                    Finish::Save(Err(e)) => Finish::Answer(refused(e)),
                    other => other,
                })
            });
            Ok(())
        }
        Message::Snapshot => ask(view, READ_TEXT, &NSDictionary::new(), move |value| {
            done(Finish::Answer(match value.and_then(page_string) {
                Some(text) => control::page_text(text),
                None => refused("could not read the page's text"),
            }))
        }),
        Message::Navigate { .. }
        | Message::Driving { .. }
        | Message::Stop
        | Message::Document
        | Message::Pane { .. } => Err("that message is not a page action".into()),
    }
}

fn window_number(view: &WKWebView) -> Result<isize, String> {
    view.window()
        .map(|window| window.windowNumber())
        .ok_or_else(|| "the page has no window".into())
}

/// The web view is flipped. AppKit's conversion accounts for that and for the bar
/// above it. The window itself would drop the press when it isn't key (T003).
fn click(view: &WKWebView, at: NSPoint) -> Result<Reply, String> {
    let number = window_number(view)?;
    let zoom = unsafe { view.pageZoom() };
    let location = view.convertPoint_toView(NSPoint::new(at.x * zoom, at.y * zoom), None);
    let event = |kind: NSEventType, pressure: f32| -> Result<Retained<NSEvent>, String> {
        let event: Option<Retained<NSEvent>> = unsafe {
            msg_send![NSEvent::class(),
                mouseEventWithType: kind,
                location: location,
                modifierFlags: 0usize,
                timestamp: NSProcessInfo::processInfo().systemUptime(),
                windowNumber: number,
                context: None::<&AnyObject>,
                eventNumber: 0isize,
                clickCount: 1isize,
                pressure: pressure
            ]
        };
        event.ok_or_else(|| "could not make the mouse event".into())
    };
    let down = event(NSEventType::LeftMouseDown, 1.0)?;
    let up = event(NSEventType::LeftMouseUp, 0.0)?;
    view.mouseDown(&down);
    view.mouseUp(&up);
    Ok(Reply::Dispatched)
}

/// T003 saw keyDown: and keyUp: reach the page as trusted events even behind another
/// window. Use that route alone so a key WebKit inserts is never inserted twice.
/// Stops at `deadline_ms`: what was typed by then is said as done, so a late answer records it.
fn type_text(view: &WKWebView, text: &str, deadline_ms: Option<u64>) -> Result<Reply, String> {
    let number = window_number(view)?;
    let event = |kind: NSEventType, key: &NSString| -> Result<Retained<NSEvent>, String> {
        let event: Option<Retained<NSEvent>> = unsafe {
            msg_send![NSEvent::class(),
                keyEventWithType: kind,
                location: NSPoint::new(0.0, 0.0),
                modifierFlags: 0usize,
                timestamp: NSProcessInfo::processInfo().systemUptime(),
                windowNumber: number,
                context: None::<&AnyObject>,
                characters: key,
                charactersIgnoringModifiers: key,
                isARepeat: false,
                keyCode: 0u16
            ]
        };
        event.ok_or_else(|| "could not make the key event".into())
    };
    for (typed, character) in text.chars().enumerate() {
        if control::past(deadline_ms) {
            if typed == 0 {
                return Err(control::TOO_LATE.into());
            }
            break;
        }
        let key = NSString::from_str(character.encode_utf8(&mut [0; 4]));
        let down = event(NSEventType::KeyDown, &key)?;
        let up = event(NSEventType::KeyUp, &key)?;
        view.keyDown(&down);
        view.keyUp(&up);
    }
    Ok(Reply::Dispatched)
}

impl Finish {
    fn apply(
        self,
        view: &WKWebView,
        deadline_ms: Option<u64>,
        retry: impl FnOnce(Finish) + 'static,
    ) -> Option<Reply> {
        let result = match self {
            Self::Click { at: Some(at), .. } => click(view, at),
            Self::Type {
                field: Some(field),
                target,
                text,
            } => {
                if control::is_secret_field(&field.declared_type, &field.autocomplete) {
                    Err("that field is yours to type in".into())
                } else if !field.focused {
                    Err(format!("could not focus {target}"))
                } else {
                    type_text(view, &text, deadline_ms)
                }
            }
            Self::Click { target, at: None }
            | Self::Type {
                target,
                field: None,
                ..
            } => Err(format!("no element on the page matches {target}")),
            Self::Save(bytes) => bytes.and_then(save),
            Self::NetworkInPage => {
                read_in_page(view, NETWORK, network_row, retry);
                return None;
            }
            Self::Answer(reply) => Ok(reply),
        };
        Some(result.unwrap_or_else(refused))
    }
}

fn report(
    tell: &EventLoopProxy<Told>,
    session: u64,
    seq: u64,
    document: Option<u64>,
    deadline_ms: Option<u64>,
) -> impl FnOnce(Finish) + 'static {
    let tell = tell.clone();
    move |finish| {
        let _ = tell.send_event(Told::Finished {
            session,
            seq,
            document,
            deadline_ms,
            finish,
        });
    }
}

/// An immediate reply belongs to the loop. Otherwise only WebKit's completion can
/// give it one, after the loop has heard any intervening Stop or navigation.
fn act(
    view: &wry::WebView,
    reach: &Reach,
    told: control::Told,
    generation: u64,
    tell: &EventLoopProxy<Told>,
) -> Option<Reply> {
    if let Err(refused) = control::check(&told, generation) {
        return Some(refused);
    }
    // The address the web view shows, pushed history included; the loop adds the document.
    if told.message == Message::Document {
        return Some(match view.url() {
            Ok(address) => Reply::Shown { address },
            Err(e) => refused(format!("could not read the address the page shows: {e}")),
        });
    }
    if let Message::Navigate { to } = &told.message {
        if control::past(told.deadline_ms) {
            return Some(refused(control::TOO_LATE));
        }
        // The address as `check` read it, so what was checked is what is loaded.
        return Some(match control::destination(to) {
            Ok(to) if may_navigate(to.as_str(), reach) => match view.load_url(to.as_str()) {
                Ok(()) => Reply::Dispatched,
                Err(e) => refused(format!("the page could not be asked to go there: {e}")),
            },
            Ok(to) => refused(refusal(to.as_str())),
            Err(refused) => refused,
        });
    }
    // Every answer is about the document it began on: one that has since gone is stale.
    let done = report(
        tell,
        told.session,
        told.seq,
        Some(generation),
        told.deadline_ms,
    );
    start(&view.webview(), told.message, done)
        .err()
        .map(refused)
}

/// An item's words, the system's own action for it, and its key with ⌘.
type Item = (&'static str, Sel, &'static str);

/// The menu bar, and with it every ⌘ key: macOS reads the keys off its items (034 T032).
/// Each action goes to this process or to what has the focus in it. None is Tervin's code,
/// and none loads anything but the last three, which WebKit answers in an internet window:
/// its pages have no other way back.
///
/// In a pane there is no window to hide, quit or close: ⌘L goes back to Tervin, whose bar the
/// address is in, and ⌘W closes the pane, as in a terminal beside it. Both are the panel's own.
fn menus(on_the_internet: bool, pane: bool) -> Vec<(&'static str, Vec<Item>)> {
    let mut menus = vec![
        (
            "Tervin Preview",
            vec![
                ("Hide Tervin Preview", sel!(hide:), "h"),
                ("Quit Tervin Preview", sel!(terminate:), "q"),
            ],
        ),
        (
            "Edit",
            vec![
                ("Undo", sel!(undo:), "z"),
                // A capital is the key with Shift.
                ("Redo", sel!(redo:), "Z"),
                ("Cut", sel!(cut:), "x"),
                ("Copy", sel!(copy:), "c"),
                ("Paste", sel!(paste:), "v"),
                ("Select All", sel!(selectAll:), "a"),
            ],
        ),
        (
            "Window",
            vec![
                ("Minimise", sel!(performMiniaturize:), "m"),
                ("Close", sel!(performClose:), "w"),
            ],
        ),
    ];
    if on_the_internet || pane {
        menus.insert(
            2,
            (
                "Page",
                vec![
                    ("Back", sel!(goBack:), "["),
                    ("Forward", sel!(goForward:), "]"),
                    ("Reload", sel!(reload:), "r"),
                ],
            ),
        );
    }
    if pane {
        menus.remove(0);
        menus.pop();
        menus.push((
            "Pane",
            vec![
                ("Back to Tervin", sel!(backToTervin:), "l"),
                ("Close Pane", sel!(closeThePane:), "w"),
            ],
        ));
    }
    menus
}

/// The tag on every item of Tervin's. What macOS adds has none, which is 0.
const OURS: isize = 1;

define_class!(
    /// A menu that takes Tervin's items and no other. macOS adds its own to any Edit and
    /// Window menu and documents no way to refuse them all; one, AutoFill, offers the page the
    /// person's passwords, contacts and cards.
    #[unsafe(super(NSMenu))]
    #[thread_kind = MainThreadOnly]
    struct OursOnly;

    impl OursOnly {
        #[unsafe(method(insertItem:atIndex:))]
        fn insert(&self, item: &NSMenuItem, at: isize) {
            if item.tag() == OURS {
                let () = unsafe { msg_send![super(self), insertItem: item, atIndex: at] };
            }
        }
    }
);

impl OursOnly {
    fn titled(title: &str, mtm: MainThreadMarker) -> Retained<Self> {
        let menu = Self::alloc(mtm).set_ivars(());
        unsafe { msg_send![super(menu), initWithTitle: &*NSString::from_str(title)] }
    }

    fn take(&self, title: &str, action: Option<Sel>, key: &str) -> Retained<NSMenuItem> {
        let item = unsafe {
            NSMenuItem::initWithTitle_action_keyEquivalent(
                NSMenuItem::alloc(self.mtm()),
                &NSString::from_str(title),
                action,
                &NSString::from_str(key),
            )
        };
        item.setTag(OURS);
        self.addItem(&item);
        item
    }
}

fn put_menu(on_the_internet: bool, pane: bool, mtm: MainThreadMarker) {
    let whole = OursOnly::titled("", mtm);
    for (title, items) in menus(on_the_internet, pane) {
        let menu = OursOnly::titled(title, mtm);
        for (title, action, key) in items {
            menu.take(title, Some(action), key);
        }
        whole.take(title, None, "").setSubmenu(Some(&menu));
    }
    NSApplication::sharedApplication(mtm).setMainMenu(Some(&whole));
}

/// Keep macOS from slowing this process down (App Nap) while its page is covered or quiet: a page
/// asked to go has 250 ms before it is ended, and its lease rests on a timer.
fn stay_quick() {
    // The Mac itself may still sleep.
    let held = NSProcessInfo::processInfo().beginActivityWithOptions_reason(
        NSActivityOptions::UserInitiatedAllowingIdleSystemSleep,
        ns_string!("a page in a pane leaves the screen when it is asked"),
    );
    // For as long as the process runs.
    std::mem::forget(held);
}

/// Open the page and stay until its window closes. `control` is the main app's channel,
/// when the app opened it. An internet window says on it that it opened, or why not, and
/// then closes it: it is never read, so nothing can be asked of the page. In a pane (#1029) the
/// channel stays, since the page has to be told where to be, and that is all it is read for.
///
/// With `keeps` it is the internet window that keeps sign-ins (spec 059), and `Some(true)` makes
/// the profile first. Its channel stays as well, and nothing it is told there does anything: it
/// says on it what Settings shows, and closes when Tervin has.
pub fn show(
    url: Url,
    reach: Reach,
    control: Option<UnixStream>,
    pane: bool,
    keeps: Option<bool>,
) -> i32 {
    #[cfg_attr(
        not(debug_assertions),
        allow(unused_mut, reason = "only a rehearsal changes it")
    )]
    let mut event_loop = EventLoopBuilder::<Told>::with_user_event().build();
    if pane {
        use tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS};
        // No place in the Dock, and never the app in front: that stays Tervin.
        event_loop.set_activation_policy(ActivationPolicy::Accessory);
        event_loop.set_activate_ignoring_other_apps(false);
        stay_quick();
    }
    #[cfg(debug_assertions)]
    rehearsal::stay_behind(&mut event_loop);
    let tell = event_loop.create_proxy();
    let steered = control
        .as_ref()
        .filter(|_| matches!(reach, Reach::Local(_)));
    // First: with no profile to keep things in there is no window.
    let gone = || control.as_ref().is_some_and(closed);
    let kept = keeps
        .map(|make| while_tervin_waits(move || Seal::open(make), gone))
        .transpose();
    let opened = kept
        .and_then(|kept| {
            prepare(
                &event_loop,
                &url,
                reach.clone(),
                tell.clone(),
                steered.is_some(),
                pane,
                kept,
            )
        })
        .and_then(|ready| {
            if keeps.is_some() && gone() {
                return Err("Tervin has closed".into());
            }
            let listened = steered.is_some() || pane || keeps.is_some();
            if let Some(channel) = control.as_ref().filter(|_| listened) {
                listen(channel, tell.clone(), reach == Reach::Internet)?;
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
    // A page in a pane stays off the screen until it is told where the pane is.
    if let Frame::Window(window) = &ready.window {
        window.set_visible(true);
    }
    say(&mut channel, &Said::Ready);
    if reach == Reach::Internet && !pane && keeps.is_none() {
        channel = None;
    }

    let mut shown = url;
    let mut said = HashSet::new();
    // Whether what the title last said is that a site did not prove who it is.
    let mut unproven = false;
    // The session driving this window, and the document now shown: a navigation counts one.
    let mut driving: Option<u64> = None;
    // Not from zero, so two windows' document numbers do not coincide.
    let mut generation = u64::from(random_start());
    // Actions handed to WebKit and not yet answered. WebKit drops a script's answer when its
    // document goes, so a new document answers them, and each is answered once.
    let mut pending: Vec<(u64, u64)> = Vec::new();
    // For a page in a pane: until when it may be on the screen, and what its bar says.
    let mut until: Option<Instant> = None;
    let unguarded = (!ready.guarded).then(|| "this page may load from the internet".to_string());
    let mut shows = PageBar {
        note: unguarded.clone(),
        ..PageBar::default()
    };
    let mut told_shows = None;
    // What the title says is kept, and until when a second press of Forget everything counts.
    let mut kept = match &ready.keeping {
        Some(_) => KEEPS_SIGN_INS.to_string(),
        None => NOTHING_KEPT.to_string(),
    };
    let mut forgetting: Option<Instant> = None;
    event_loop.run(move |event, _, control_flow| {
        if let Some(keeping) = &ready.keeping {
            if matches!(event, Event::LoopDestroyed) {
                // Every way the window goes comes past here, but for its process being ended.
                if let Err(why) = keeping.keep_last() {
                    say(&mut channel, &Said::NotKept { why });
                }
                return;
            }
            let tell = tell.clone();
            keeping.look(move |taken| drop(tell.send_event(Told::Taken(taken))));
            if forgetting.is_some_and(|until| Instant::now() >= until) {
                forgetting = None;
                if let Some(bar) = &ready.bar {
                    bar.name_button(FORGET);
                }
            }
        }
        // A pane has the first of these, and a window that keeps sign-ins the others.
        let wake = [
            until,
            forgetting,
            ready.keeping.as_ref().and_then(Keeping::due),
        ];
        *control_flow =
            (wake.into_iter().flatten().min()).map_or(ControlFlow::Wait, ControlFlow::WaitUntil);
        if let Frame::Pane(panel) = &ready.window {
            if until.is_some_and(|until| Instant::now() >= until) {
                until = None;
                panel.take_off();
            }
            if matches!(event, Event::MainEventsCleared) {
                let view = ready.view.webview();
                unsafe {
                    shows.loading = view.isLoading();
                    shows.back = view.canGoBack();
                    shows.forward = view.canGoForward();
                }
                if told_shows.as_ref() != Some(&shows) {
                    say(&mut channel, &Said::Page(shows.clone()));
                    told_shows = Some(shows.clone());
                }
                return;
            }
        }
        let mut answer = |session, seq, reply| {
            say(
                &mut channel,
                &Said::Reply {
                    session,
                    seq,
                    reply,
                    document: Some(generation),
                },
            );
        };
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *control_flow = ControlFlow::Exit,
            Event::UserEvent(Told::At(at)) => {
                generation += 1;
                unproven = false;
                shows.note = unguarded.clone();
                for (session, seq) in pending.drain(..) {
                    say(
                        &mut channel,
                        &Said::Reply {
                            session,
                            seq,
                            reply: refused("the action names a stale document"),
                            document: Some(generation),
                        },
                    );
                }
                if let Ok(at) = Url::parse(&at) {
                    let of_its_kind = match reach {
                        Reach::Local(_) => on_this_machine(&at),
                        Reach::Internet => on_the_internet(&at),
                    };
                    if of_its_kind {
                        shown = at;
                        shows.at = match reach {
                            Reach::Local(_) => place(&shown),
                            Reach::Internet => internet_place(&shown),
                        };
                        let title = title_of(&reach, &shown, None, ready.guarded, &kept);
                        ready.window.set_title(&title);
                    }
                }
            }
            // A local preview says nothing here, as before. Where a certificate was the reason
            // the title says that already, and the load it held ends as one that never came.
            Event::UserEvent(Told::Unreached) => {
                if !unproven {
                    shows.note = Some("the page could not be reached".to_string());
                }
                if reach == Reach::Internet && !unproven {
                    let title = title_of(&reach, &shown, None, ready.guarded, &kept);
                    ready
                        .window
                        .set_title(&format!("{title} · the page could not be reached"));
                }
            }
            Event::UserEvent(why @ (Told::Refused(_) | Told::Unproven(_))) => {
                unproven = matches!(why, Told::Unproven(_));
                let refused = match (why, &reach) {
                    (Told::Unproven(host), _) => {
                        format!("{host} did not prove who it is with a certificate this Mac trusts")
                    }
                    (Told::Refused(to), Reach::Local(_)) => refusal(&to),
                    (Told::Refused(to), Reach::Internet) => internet_refusal(&to),
                    _ => return,
                };
                let title = title_of(&reach, &shown, Some(&refused), ready.guarded, &kept);
                ready.window.set_title(&title);
                shows.note = Some(format!("refused: {refused}"));
                // Once each: a page asks for what it is refused again and again. Where an
                // internet page went is said in its window and written nowhere.
                if reach != Reach::Internet && !said.contains(&refused) {
                    eprintln!("tervin preview: refused: {refused}");
                    said.insert(refused);
                }
            }
            Event::UserEvent(Told::Control(control::Told {
                message: Message::Pane { act },
                deadline_ms,
                ..
            })) => {
                let Frame::Pane(panel) = &ready.window else {
                    return;
                };
                let view = ready.view.webview();
                unsafe {
                    match act {
                        PaneAct::Place { frame, over, front } => {
                            until = Some(Instant::now() + control::PLACE_LEASE);
                            panel.put(frame, over, front);
                        }
                        PaneAct::Away { mark } => {
                            until = None;
                            panel.take_off();
                            say(&mut channel, &Said::Off { mark });
                        }
                        PaneAct::Back => drop(view.goBack()),
                        PaneAct::Forward => drop(view.goForward()),
                        PaneAct::Reload => drop(view.reload()),
                        PaneAct::StopLoading => view.stopLoading(),
                        // Not off the screen, where nobody would see what they type into.
                        // Nor late: the person may be typing in a terminal by now.
                        PaneAct::Keys if panel.isVisible() && !control::past(deadline_ms) => {
                            panel.makeKeyWindow();
                            panel.makeFirstResponder(Some(&view));
                        }
                        PaneAct::Keys => {}
                    }
                }
            }
            Event::UserEvent(Told::Keys(on)) => shows.keys = on,
            Event::UserEvent(Told::Left(close)) => say(&mut channel, &Said::Left { close }),
            // A read the person is about to be asked to attach, whoever is driving (034 US3).
            Event::UserEvent(Told::Control(told)) if told.session == control::ATTACHED => {
                let (session, seq) = (told.session, told.seq);
                if !control::attachable(&told.message) {
                    answer(
                        session,
                        seq,
                        refused("only a read is answered outside a session"),
                    );
                } else {
                    match act(&ready.view, &reach, told, generation, &tell) {
                        Some(reply) => answer(session, seq, reply),
                        None => pending.push((session, seq)),
                    }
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
                    let (session, seq) = (told.session, told.seq);
                    match act(&ready.view, &reach, told, generation, &tell) {
                        Some(reply) => answer(session, seq, reply),
                        None => pending.push((session, seq)),
                    }
                }
            },
            Event::UserEvent(Told::Finished {
                session,
                seq,
                document,
                deadline_ms,
                finish,
            }) => {
                let Some(at) = pending.iter().position(|p| *p == (session, seq)) else {
                    // Answered already, when its document went.
                    return;
                };
                let ended = session != control::ATTACHED && driving != Some(session);
                if ended || document.is_some_and(|d| d != generation) {
                    pending.remove(at);
                    answer(session, seq, refused("the action names a stale document"));
                } else if control::past(deadline_ms) {
                    // Nobody waits for it: not done, nor a picture written (044 D9).
                    pending.remove(at);
                    answer(session, seq, refused(control::TOO_LATE));
                } else {
                    let retry = report(&tell, session, seq, document, deadline_ms);
                    if let Some(reply) = finish.apply(&ready.view.webview(), deadline_ms, retry) {
                        pending.remove(at);
                        answer(session, seq, reply);
                    }
                }
            }
            Event::UserEvent(Told::Unreadable(reply)) => answer(0, 0, reply),
            Event::UserEvent(Told::StopPressed) => {
                if let Some(session) = driving {
                    say(&mut channel, &Said::StoppedHere { session });
                    *control_flow = ControlFlow::Exit;
                }
            }
            Event::UserEvent(Told::Loaded) => {
                if let Some(keeping) = &ready.keeping {
                    keeping.loaded();
                    if let Some(due) = keeping.due() {
                        *control_flow = ControlFlow::WaitUntil(due);
                    }
                    #[cfg(debug_assertions)]
                    if let Some(bar) = &ready.bar {
                        rehearsal::press_forget(bar.stop);
                        rehearsal::lose_the_network(keeping);
                    }
                }
            }
            Event::UserEvent(Told::Taken(taken)) => {
                let Some(keeping) = &ready.keeping else {
                    return;
                };
                let words = match keeping.keep(taken) {
                    Ok(sites) => {
                        say(&mut channel, &Said::Sites { sites });
                        kept = KEEPS_SIGN_INS.to_string();
                        KEEPS.to_string()
                    }
                    Err(why) => {
                        kept = format!("new sign-ins are not kept: {why}");
                        format!("New sign-ins are not kept: {why}")
                    }
                };
                if let Some(bar) = &ready.bar {
                    // The title says it from the next page on: now it may be saying why the
                    // last address was refused.
                    bar.say(&words, true);
                }
            }
            // Twice, because it cannot be undone. Tervin does it, and ends this process first.
            Event::UserEvent(Told::ForgetPressed) => {
                if forgetting.take().is_none() {
                    let until = Instant::now() + PRESS_AGAIN;
                    forgetting = Some(until);
                    *control_flow = ControlFlow::WaitUntil(until);
                    if let Some(bar) = &ready.bar {
                        bar.name_button(FORGET_AGAIN);
                    }
                    return;
                }
                if let Some(bar) = &ready.bar {
                    bar.say("Forgetting everything", false);
                }
                say(&mut channel, &Said::ForgetAll);
            }
            // Nothing else could end this one either, and it seals what it has as it goes.
            Event::UserEvent(Told::ChannelEnded) if ready.keeping.is_some() => {
                *control_flow = ControlFlow::Exit;
            }
            // Its pane went with Tervin, and nothing would ever take it off the screen again.
            Event::UserEvent(Told::ChannelEnded) if pane => *control_flow = ControlFlow::Exit,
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

    /// Whether a test wants its page under every other window.
    pub fn behind() -> bool {
        named().is_some()
    }

    /// Not in front of whatever the person at this Mac is typing in.
    pub fn stay_behind(event_loop: &mut EventLoop<Told>) {
        use tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS};
        if named().is_some() {
            event_loop.set_activation_policy(ActivationPolicy::Accessory);
            event_loop.set_activate_ignoring_other_apps(false);
        }
    }

    /// A test's window is behind every other, where WebKit puts its page to sleep within
    /// seconds, and a page asleep reaches nothing whatever the walls are.
    pub fn stay_awake(view: &WKWebView) {
        let stay = sel!(_setWindowOcclusionDetectionEnabled:);
        if named().is_some() && view.respondsToSelector(stay) {
            let () = unsafe { msg_send![view, _setWindowOcclusionDetectionEnabled: false] };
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

    /// The internet as a test has it, or none: `TERVIN_PREVIEW_PRETEND` is the port on this
    /// machine every dial goes to, then `name=address` for each name, with `>` between the
    /// answers to one lookup and the next. The guard's checks stand between the two as they
    /// always do; a name not given is not found, and nothing is ever sent off this machine.
    pub fn pretend_internet() -> Option<Internet> {
        named()?;
        let given = std::env::var("TERVIN_PREVIEW_PRETEND").ok()?;
        let mut words = given.split_whitespace();
        let port: u16 = words.next()?.parse().ok()?;
        let names: Vec<(String, Vec<Vec<std::net::IpAddr>>)> = words
            .filter_map(|word| {
                let (name, answers) = word.split_once('=')?;
                let answers = answers
                    .split('>')
                    .map(|one| one.split(',').filter_map(|ip| ip.parse().ok()).collect())
                    .collect();
                Some((name.to_string(), answers))
            })
            .collect();
        let asked = std::sync::Mutex::new(std::collections::HashMap::<String, usize>::new());
        Some(Internet {
            look_up: Box::new(move |name| {
                let (_, answers) = names
                    .iter()
                    .find(|(known, _)| known == name)
                    .ok_or(std::io::ErrorKind::NotFound)?;
                let mut asked = asked.lock().unwrap_or_else(|e| e.into_inner());
                let times = asked.entry(name.to_string()).or_default();
                let answer = answers[(*times).min(answers.len() - 1)].clone();
                *times += 1;
                Ok(answer)
            }),
            dial: crate::preview_guard::dialling_only(port),
        })
    }

    /// The one root a test's servers are signed by, from `TERVIN_PREVIEW_ROOT`, in place of
    /// the ones macOS trusts. The judging is macOS's all the same.
    pub fn trust_the_tests_own_root(trust: *mut libc::c_void) {
        #[link(name = "Security", kind = "framework")]
        extern "C" {
            fn SecCertificateCreateWithData(
                allocator: *const libc::c_void,
                data: *const libc::c_void,
            ) -> *mut NSObject;
            fn SecTrustSetAnchorCertificates(
                trust: *mut libc::c_void,
                anchors: *const libc::c_void,
            ) -> i32;
        }
        let root = named().and_then(|_| std::env::var("TERVIN_PREVIEW_ROOT").ok());
        let Some(root) = root.and_then(|path| std::fs::read(path).ok()) else {
            return;
        };
        if trust.is_null() {
            return;
        }
        let root = NSData::with_bytes(&root);
        unsafe {
            let root = SecCertificateCreateWithData(
                std::ptr::null(),
                Retained::as_ptr(&root).cast::<libc::c_void>(),
            );
            if let Some(root) = Retained::from_raw(root) {
                let roots = NSArray::from_retained_slice(&[root]);
                SecTrustSetAnchorCertificates(trust, Retained::as_ptr(&roots).cast());
            }
        }
    }

    /// For `menu`, say what the menu bar holds once macOS has had its turn at it. For `⌘q`,
    /// press that through the application, as a key from the keyboard goes.
    pub fn use_menu(view: &WKWebView) {
        let app = NSApplication::sharedApplication(view.mtm());
        match named().as_deref() {
            Some("menu") => {
                for menu in app.mainMenu().iter().flat_map(|bar| bar.itemArray()) {
                    for item in menu.submenu().iter().flat_map(|menu| menu.itemArray()) {
                        let (within, title, key) =
                            (menu.title(), item.title(), item.keyEquivalent());
                        let action = item.action().map(|action| action.name().to_string_lossy());
                        let action = action.unwrap_or_default();
                        eprintln!("menu: {within} > {title} | {key} | {action}");
                    }
                }
            }
            Some("⌘q") => {
                const COMMAND: usize = 1 << 20;
                let key = ns_string!("q");
                let event: Option<Retained<NSEvent>> = unsafe {
                    msg_send![NSEvent::class(),
                        keyEventWithType: NSEventType::KeyDown,
                        location: NSPoint::new(0.0, 0.0),
                        modifierFlags: COMMAND,
                        timestamp: NSProcessInfo::processInfo().systemUptime(),
                        windowNumber: window_number(view).unwrap_or_default(),
                        context: None::<&AnyObject>,
                        characters: key,
                        charactersIgnoringModifiers: key,
                        isARepeat: false,
                        keyCode: 0u16
                    ]
                };
                if let Some(event) = event {
                    app.sendEvent(&event);
                }
            }
            _ => {}
        }
    }

    /// For `forget`, press the bar's button twice, as a person does.
    pub fn press_forget(button: *mut AnyObject) {
        if named().as_deref() == Some("forget") {
            for _ in 0..2 {
                let () = unsafe { msg_send![button, performClick: None::<&NSObject>] };
            }
        }
    }

    /// For `no network`, as WebKit's network process crashing with the page open.
    pub fn lose_the_network(keeping: &Keeping) {
        if named().as_deref() == Some("no network") {
            keeping.lose_the_network();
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
    fn a_page_the_network_did_not_bring_is_told_from_one_refused_or_left() {
        assert!(did_not_come("NSURLErrorDomain", -1003));
        assert!(!did_not_come("NSURLErrorDomain", -999));
        assert!(!did_not_come("WebKitErrorDomain", 102));
    }

    #[test]
    fn only_a_local_network_row_has_a_path_and_none_has_a_query_or_fragment() {
        let row = |address: &str| {
            let entry = NSDictionary::<NSString, NSString>::from_slices(
                &[ns_string!("kind"), ns_string!("address")],
                &[ns_string!("fetch"), &NSString::from_str(address)],
            );
            network_row(&entry)
        };
        assert_eq!(
            row("http://user:pass@[::1]:8080/x?token=abc#here").as_deref(),
            Some("fetch http://[::1]:8080/x")
        );
        assert_eq!(
            row("https://localhost/a").as_deref(),
            Some("fetch https://localhost:443/a")
        );
        assert_eq!(
            row("https://example.com:8443/path?q=1#here").as_deref(),
            Some("fetch example.com")
        );
        assert_eq!(row("data:text/plain,body"), None);
    }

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
            serde_json::from_str(&rules(&Reach::Local(vec![site("3000"), site("[::1]:80")])))
                .unwrap();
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
