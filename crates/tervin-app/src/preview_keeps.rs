//! What an internet window keeps when it keeps sign-ins (#1038, spec 059): taken out of the page's
//! own store, which keeps nothing on disk, and put back into the next window's.
//!
//! In the window's own process alone. Cookies with an end date and local storage are kept, and
//! nothing else is: WebKit hands out no other kind (`specs/059-browser-profile/seen.md`). They go
//! from WebKit into the seal as one property list and are in no type of Tervin's between.

use std::cell::{Cell, RefCell};
use std::collections::BTreeSet;
use std::ptr::NonNull;
use std::rc::Rc;
use std::time::{Duration, Instant};

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObjectProtocol};
use objc2::{msg_send, sel};
use objc2_foundation::{
    ns_string, NSArray, NSData, NSDate, NSDictionary, NSError, NSHTTPCookie, NSPropertyListFormat,
    NSPropertyListMutabilityOptions, NSPropertyListSerialization, NSRunLoop, NSSet, NSString,
};
use objc2_web_kit::{WKWebsiteDataRecord, WKWebsiteDataStore, WKWebsiteDataTypeLocalStorage};

use crate::profile_seal::Seal;

/// Between two times it is sealed: a page that loads again and again is not a write each time.
const EVERY: Duration = Duration::from_secs(60);

/// How long WebKit may take to be given what was kept, before the window opens.
const GIVE_WAIT: Duration = Duration::from_secs(20);

/// How long the last look may take, with the person waiting for the window to go.
const LAST_WAIT: Duration = Duration::from_secs(5);

const FORMAT: NSPropertyListFormat = NSPropertyListFormat::BinaryFormat_v1_0;

/// What was taken out of the store, on its way to the seal.
pub(crate) struct Taken {
    plain: Vec<u8>,
    sites: Vec<String>,
}

pub(crate) type Outcome = Result<Taken, String>;

/// A window's hold on the profile.
pub(crate) struct Keeping {
    seal: Seal,
    store: Retained<WKWebsiteDataStore>,
    /// WebKit's network process, which holds what is in the store: another one holds nothing.
    network: Cell<i32>,
    last: Cell<Option<Instant>>,
    due: Cell<Option<Instant>>,
    ended: Cell<bool>,
}

/// Turn the main thread's loop until `done`, or until `limit` has passed.
fn wait_for(limit: Duration, done: impl Fn() -> bool) -> bool {
    let end = Instant::now() + limit;
    while !done() {
        if Instant::now() >= end {
            return false;
        }
        NSRunLoop::currentRunLoop().runUntilDate(&NSDate::dateWithTimeIntervalSinceNow(0.02));
    }
    true
}

fn local_storage() -> Retained<NSSet<NSString>> {
    // SAFETY: a constant of WebKit's, set before any code of ours runs.
    NSSet::from_slice(&[unsafe { WKWebsiteDataTypeLocalStorage }])
}

/// WebKit's network process for `store`, or 0 where there is none yet.
fn network_of(store: &WKWebsiteDataStore) -> i32 {
    // SAFETY: [`Keeping::start`] has looked that a store has it, and it answers a `pid_t`.
    let pid: i32 = unsafe { msg_send![store, _networkProcessIdentifier] };
    pid.max(0)
}

impl Keeping {
    /// Put what was kept into `store`, before any page is loaded in it.
    pub(crate) fn start(
        seal: Seal,
        plain: &[u8],
        store: &Retained<WKWebsiteDataStore>,
    ) -> Result<Self, String> {
        if !store.respondsToSelector(sel!(fetchDataOfTypes:completionHandler:))
            || !store.respondsToSelector(sel!(restoreData:completionHandler:))
            // Not a published one. Without it an emptied store could not be told from a full one.
            || !store.respondsToSelector(sel!(_networkProcessIdentifier))
        {
            return Err("this macOS's WebKit lacks something that keeping sign-ins needs".into());
        }
        if !plain.is_empty() {
            give(store, plain)?;
        }
        Ok(Self {
            seal,
            network: Cell::new(network_of(store)),
            store: store.clone(),
            last: Cell::default(),
            due: Cell::default(),
            ended: Cell::default(),
        })
    }

    /// A page finished loading: seal soon, and no more than once in [`EVERY`].
    pub(crate) fn loaded(&self) {
        if self.network.get() == 0 {
            self.network.set(network_of(&self.store));
        }
        if self.due.get().is_none() && !self.ended.get() {
            let now = Instant::now();
            self.due.set(Some(
                self.last.get().map_or(now, |last| now.max(last + EVERY)),
            ));
        }
    }

    /// For a test: end this store's own network process, as a crash of it would.
    #[cfg(debug_assertions)]
    pub(crate) fn lose_the_network(&self) {
        let pid = self.network.get();
        if pid > 0 {
            // SAFETY: a process WebKit started for this one alone.
            unsafe { libc::kill(pid, libc::SIGKILL) };
        }
    }

    /// When [`Self::look`] has something to do.
    pub(crate) fn due(&self) -> Option<Instant> {
        self.due.get()
    }

    /// Where it is time, take what the store holds and hand it to `done`, which is called later.
    pub(crate) fn look(&self, done: impl FnOnce(Outcome) + 'static) {
        if self.due.get().is_none_or(|due| Instant::now() < due) {
            return;
        }
        self.due.set(None);
        self.last.set(Some(Instant::now()));
        take(&self.store, done);
    }

    /// Seal what was taken, and answer the sites in it. An error is a sentence for the title, and
    /// what was kept before is still there.
    pub(crate) fn keep(&self, taken: Outcome) -> Result<Vec<String>, String> {
        if self.network.get() != network_of(&self.store) {
            // An empty store is not to be sealed over a full one.
            self.ended.set(true);
            return Err("WebKit restarted, so open this window again to keep more".into());
        }
        let Taken { plain, sites } = taken?;
        self.seal.keep(&plain)?;
        Ok(sites)
    }

    /// Once more, as the window goes.
    pub(crate) fn keep_last(&self) {
        if self.ended.get() {
            return;
        }
        let taken: Rc<RefCell<Option<Outcome>>> = Rc::default();
        let told = taken.clone();
        take(&self.store, move |outcome| {
            told.borrow_mut().replace(outcome);
        });
        wait_for(LAST_WAIT, || taken.borrow().is_some());
        let taken = taken.borrow_mut().take();
        // Nobody is left to read why it could not be: the last time it was sealed stands.
        let _ = taken.map(|taken| self.keep(taken));
    }
}

/// `plain` as [`take`] made it, into `store`.
fn give(store: &WKWebsiteDataStore, plain: &[u8]) -> Result<(), String> {
    let no = || "what was kept is not in a form Tervin reads".to_string();
    // SAFETY: a null format is one not asked for, and the store is used on the main thread, which
    // is the only one that has one. The bytes were authenticated, so the types are what `take`
    // wrote; each is looked at all the same.
    unsafe {
        let kept = NSPropertyListSerialization::propertyListWithData_options_format_error(
            &NSData::with_bytes(plain),
            NSPropertyListMutabilityOptions::Immutable,
            std::ptr::null_mut(),
        )
        .map_err(|_| no())?;
        let kept = kept.downcast_ref::<NSDictionary>().ok_or_else(no)?;
        let cookies = kept.objectForKey(ns_string!("cookies")).ok_or_else(no)?;
        let mut whole = Vec::new();
        for one in cookies.downcast_ref::<NSArray>().ok_or_else(no)?.iter() {
            let one = one.downcast_ref::<NSDictionary>().ok_or_else(no)?;
            let one = one.cast_unchecked::<NSString, AnyObject>();
            whole.push(NSHTTPCookie::cookieWithProperties(one).ok_or_else(no)?);
        }
        let local = kept.objectForKey(ns_string!("local")).ok_or_else(no)?;
        let local = local.downcast_ref::<NSData>().ok_or_else(no)?;

        let (cookies_in, local_in) = (Rc::new(Cell::new(false)), Rc::new(Cell::new(None)));
        let told = cookies_in.clone();
        let done = RcBlock::new(move || told.set(true));
        store
            .httpCookieStore()
            .setCookies_completionHandler(&NSArray::from_retained_slice(&whole), Some(&done));
        let told = local_in.clone();
        let done = RcBlock::new(move |error: *mut NSError| told.set(Some(error.is_null())));
        store.restoreData_completionHandler(local, &done);
        let both = wait_for(GIVE_WAIT, || cookies_in.get() && local_in.get().is_some());
        if !both || local_in.get() != Some(true) {
            return Err("WebKit would not take back what was kept".into());
        }
    }
    Ok(())
}

/// A block WebKit calls once, from a closure that can be called once.
fn once<T: 'static>(then: impl FnOnce(T) + 'static) -> impl Fn(T) + 'static {
    let then = Cell::new(Some(then));
    move |value| {
        if let Some(then) = then.take() {
            then(value);
        }
    }
}

/// Take the cookies with an end date and the local storage out of `store`, then the names of the
/// sites they are of, and hand them to `done`.
fn take(store: &Retained<WKWebsiteDataStore>, done: impl FnOnce(Outcome) + 'static) {
    let of = store.clone();
    let cookies = once(move |cookies: NonNull<NSArray<NSHTTPCookie>>| {
        let mut sites = BTreeSet::new();
        // SAFETY: WebKit's array lives for the length of the call.
        let kept: Vec<_> = unsafe { cookies.as_ref() }
            .iter()
            // One a site marked "until the browser closes" is not kept (FR-006).
            .filter(|cookie| !cookie.isSessionOnly())
            .filter_map(|cookie| {
                let properties = cookie.properties()?;
                let site = cookie.domain().to_string();
                sites.insert(site.trim_start_matches('.').to_string());
                Some(properties)
            })
            .collect();
        let kept = NSArray::from_retained_slice(&kept);
        let from = of.clone();
        let local = RcBlock::new(once_two(move |data: *mut NSData, error: *mut NSError| {
            // SAFETY: as above.
            let data = unsafe { data.as_ref() }.filter(|_| error.is_null());
            let Some(plain) = data.and_then(|local| list(&kept, local)) else {
                return done(Err("WebKit did not hand out what the sites stored".into()));
            };
            let named = once(move |records: NonNull<NSArray<WKWebsiteDataRecord>>| {
                // SAFETY: as above.
                for record in unsafe { records.as_ref() }.iter() {
                    sites.insert(unsafe { record.displayName() }.to_string());
                }
                done(Ok(Taken {
                    plain,
                    sites: sites.into_iter().collect(),
                }));
            });
            // SAFETY: as in `give`.
            unsafe {
                from.fetchDataRecordsOfTypes_completionHandler(
                    &local_storage(),
                    &RcBlock::new(named),
                );
            }
        }));
        // SAFETY: as in `give`.
        unsafe { of.fetchDataOfTypes_completionHandler(&local_storage(), &local) };
    });
    // SAFETY: as in `give`.
    unsafe {
        store
            .httpCookieStore()
            .getAllCookies(&RcBlock::new(cookies));
    }
}

/// [`once`] for a block of two arguments.
fn once_two<A: 'static, B: 'static>(then: impl FnOnce(A, B) + 'static) -> impl Fn(A, B) + 'static {
    let then = once(move |(a, b)| then(a, b));
    move |a, b| then((a, b))
}

/// The property list that is sealed, or `None` where something in it cannot be written.
fn list(cookies: &NSArray<NSDictionary<NSString, AnyObject>>, local: &NSData) -> Option<Vec<u8>> {
    let kept = NSDictionary::<NSString, AnyObject>::from_slices(
        &[ns_string!("cookies"), ns_string!("local")],
        &[cookies, local],
    );
    // SAFETY: looked at first, because writing one that is not a property list raises.
    unsafe {
        if !NSPropertyListSerialization::propertyList_isValidForFormat(&kept, FORMAT) {
            return None;
        }
        NSPropertyListSerialization::dataWithPropertyList_format_options_error(&kept, FORMAT, 0)
            .ok()
            .map(|data| data.to_vec())
    }
}
