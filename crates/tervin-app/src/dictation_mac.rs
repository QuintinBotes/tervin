//! The microphone and Apple's recogniser, for [`super`].
//!
//! Declared by hand and not taken from `objc2-speech` and `objc2-avf-audio`, for the reason
//! `macos::touch_id` gives: neither is in the lock file, and what is used fits on one page. The
//! frameworks are loaded at the first use, so a Tervin nobody dictates to never has them in it.
//! What may throw is in `dictation_ears.m`, which says why.

use std::ffi::{c_char, c_void, CStr};
use std::ptr::NonNull;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;

use block2::{DynBlock, RcBlock};
use objc2::rc::{autoreleasepool, Allocated, Retained};
use objc2::runtime::{Bool, NSObject};
use objc2::{extern_class, extern_methods, AnyThread};
use objc2_foundation::{NSArray, NSBundle, NSError, NSLocale, NSSet, NSString};

use parking_lot::Mutex;

use super::{closest, Hear, Language, Microphone, News};

/// How long macOS's question may stand. Each is a person reading a dialog.
const ANSWER: Duration = Duration::from_secs(120);

/// `AVMediaTypeAudio`.
const AUDIO: &str = "soun";

extern_class!(
    #[unsafe(super(NSObject))]
    struct SFSpeechRecognizer;
);
extern_class!(
    #[unsafe(super(NSObject))]
    struct SFSpeechAudioBufferRecognitionRequest;
);
extern_class!(
    #[unsafe(super(NSObject))]
    struct SFSpeechRecognitionResult;
);
extern_class!(
    #[unsafe(super(NSObject))]
    struct SFTranscription;
);
extern_class!(
    #[unsafe(super(NSObject))]
    struct AVCaptureDevice;
);

type OnResult = DynBlock<dyn Fn(*mut SFSpeechRecognitionResult, *mut NSError)>;

extern "C-unwind" {
    fn tervin_dictation_open(
        recogniser: &SFSpeechRecognizer,
        request: &SFSpeechAudioBufferRecognitionRequest,
        heard: &OnResult,
        why: *mut c_char,
        room: usize,
    ) -> *mut c_void;
    fn tervin_dictation_shut(ears: *mut c_void, cancel: bool);
    fn tervin_dictation_running(ears: *mut c_void) -> bool;
    fn tervin_dictation_free(ears: *mut c_void);
}

impl SFSpeechRecognizer {
    extern_methods!(
        #[unsafe(method(supportedLocales))]
        fn supported_locales() -> Retained<NSSet<NSLocale>>;

        #[unsafe(method(authorizationStatus))]
        fn authorization_status() -> isize;

        #[unsafe(method(requestAuthorization:))]
        fn request_authorization(answer: &DynBlock<dyn Fn(isize)>);

        #[unsafe(method(initWithLocale:))]
        #[unsafe(method_family = init)]
        fn init_with_locale(this: Allocated<Self>, locale: &NSLocale) -> Option<Retained<Self>>;

        #[unsafe(method(isAvailable))]
        fn is_available(&self) -> bool;

        #[unsafe(method(supportsOnDeviceRecognition))]
        fn supports_on_device(&self) -> bool;
    );
}

impl SFSpeechAudioBufferRecognitionRequest {
    extern_methods!(
        #[unsafe(method(new))]
        #[unsafe(method_family = new)]
        fn new() -> Retained<Self>;

        #[unsafe(method(setRequiresOnDeviceRecognition:))]
        fn set_on_device_only(&self, on: bool);

        #[unsafe(method(requiresOnDeviceRecognition))]
        fn on_device_only(&self) -> bool;

        #[unsafe(method(setShouldReportPartialResults:))]
        fn set_partial(&self, on: bool);
    );
}

impl SFSpeechRecognitionResult {
    extern_methods!(
        #[unsafe(method(bestTranscription))]
        fn best(&self) -> Retained<SFTranscription>;

        #[unsafe(method(isFinal))]
        fn is_final(&self) -> bool;

        /// Present on the result that closes an utterance.
        #[unsafe(method(speechRecognitionMetadata))]
        fn metadata(&self) -> Option<Retained<NSObject>>;
    );
}

impl SFTranscription {
    extern_methods!(
        #[unsafe(method(formattedString))]
        fn text(&self) -> Retained<NSString>;
    );
}

impl AVCaptureDevice {
    extern_methods!(
        #[unsafe(method(authorizationStatusForMediaType:))]
        fn authorization_status(kind: &NSString) -> isize;

        #[unsafe(method(requestAccessForMediaType:completionHandler:))]
        fn request_access(kind: &NSString, answer: &DynBlock<dyn Fn(Bool)>);
    );
}

fn load() -> Result<(), String> {
    for name in ["Speech", "AVFoundation", "AVFAudio"] {
        let path = format!("/System/Library/Frameworks/{name}.framework");
        let loaded = NSBundle::bundleWithPath(&NSString::from_str(&path))
            // SAFETY: a framework of the system's, at its one fixed path.
            .is_some_and(|bundle| unsafe { bundle.load() });
        if !loaded {
            return Err(format!(
                "This version of macOS has no {name} framework, which dictation needs."
            ));
        }
    }
    Ok(())
}

/// Why macOS would not ask on Tervin's behalf, or would end this process for asking.
///
/// macOS puts the question in the name of the application it holds responsible, which for a program
/// started in a terminal is that terminal. One whose own `Info.plist` lacks the two sentences is not
/// asked about: macOS stops the process instead.
fn not_ours_to_ask() -> Option<String> {
    let bundle = NSBundle::mainBundle();
    let says = |key: &str| {
        bundle
            .objectForInfoDictionaryKey(&NSString::from_str(key))
            .is_some()
    };
    let named = says("NSMicrophoneUsageDescription") && says("NSSpeechRecognitionUsageDescription");
    // SAFETY: it takes nothing and cannot fail. launchd is 1, and starts what Finder or the Dock opens.
    let opened_by_macos = unsafe { libc::getppid() } == 1;
    (!named || !opened_by_macos).then(|| {
        "Dictation works in the built Tervin.app, opened from Finder or the Dock. This Tervin was started \
         by another program, and macOS would ask for the microphone in that program's name."
            .to_string()
    })
}

const SETTINGS: &str = "System Settings, Privacy & Security";

fn permitted(wanted: &dyn Fn() -> bool) -> Result<(), String> {
    let (tell, told) = mpsc::channel();
    // 0 is "never asked" in both, and 3 is yes.
    if SFSpeechRecognizer::authorization_status() == 0 {
        let tell = tell.clone();
        let answer = RcBlock::new(move |_: isize| {
            let _ = tell.send(());
        });
        SFSpeechRecognizer::request_authorization(&answer);
        let _ = told.recv_timeout(ANSWER);
    }
    if SFSpeechRecognizer::authorization_status() != 3 {
        return Err(format!(
            "macOS does not let Tervin recognise speech. Allow it in {SETTINGS}, Speech Recognition."
        ));
    }
    // Taken back during the first question, so there is no second.
    if !wanted() {
        return Err("Dictation was stopped before the microphone opened.".into());
    }
    let audio = NSString::from_str(AUDIO);
    if AVCaptureDevice::authorization_status(&audio) == 0 {
        let answer = RcBlock::new(move |_: Bool| {
            let _ = tell.send(());
        });
        AVCaptureDevice::request_access(&audio, &answer);
        let _ = told.recv_timeout(ANSWER);
    }
    if AVCaptureDevice::authorization_status(&audio) != 3 {
        return Err(format!(
            "macOS does not let Tervin use the microphone. Allow it in {SETTINGS}, Microphone."
        ));
    }
    Ok(())
}

fn known() -> Vec<String> {
    let mut tags: Vec<String> = SFSpeechRecognizer::supported_locales()
        .iter()
        .map(|locale| locale.localeIdentifier().to_string().replace('_', "-"))
        .collect();
    tags.sort();
    tags
}

fn recogniser(tag: &str) -> Option<Retained<SFSpeechRecognizer>> {
    let locale = NSLocale::initWithLocaleIdentifier(NSLocale::alloc(), &NSString::from_str(tag));
    SFSpeechRecognizer::init_with_locale(SFSpeechRecognizer::alloc(), &locale)
}

pub fn languages() -> Result<Vec<Language>, String> {
    load()?;
    Ok(autoreleasepool(|_| {
        known()
            .into_iter()
            .map(|tag| Language {
                on_this_mac: recogniser(&tag).is_some_and(|r| r.supports_on_device()),
                tag,
            })
            .collect()
    }))
}

/// The Mac's languages, in the order the person put them.
fn preferred() -> Vec<String> {
    let listed: Retained<NSArray<NSString>> = NSLocale::preferredLanguages();
    listed.iter().map(|tag| tag.to_string()).collect()
}

/// Ask macOS everything there is to ask, and answer with a microphone that is not open yet.
pub fn prepare(
    language: &str,
    wanted: &dyn Fn() -> bool,
    hear: Hear,
) -> Result<(Arc<dyn Microphone>, String), String> {
    if let Some(why) = not_ours_to_ask() {
        return Err(why);
    }
    load()?;
    // These threads are not AppKit's, so nothing else empties what the calls below leave.
    autoreleasepool(|_| ready(language, wanted, hear))
}

fn on_this_mac(tag: &str) -> Result<Retained<SFSpeechRecognizer>, String> {
    let recogniser = recogniser(tag)
        .ok_or_else(|| format!("macOS would not start speech recognition for {tag}."))?;
    if !recogniser.supports_on_device() {
        return Err(format!(
            "macOS cannot recognise {tag} on this Mac and would send the sound to Apple, so the microphone was \
             not opened. Choose another language in Settings, Dictation, or add this one in System Settings, \
             Keyboard, Dictation, and try again once macOS has downloaded it."
        ));
    }
    Ok(recogniser)
}

fn ready(
    language: &str,
    wanted: &dyn Fn() -> bool,
    hear: Hear,
) -> Result<(Arc<dyn Microphone>, String), String> {
    let own = language.is_empty();
    let asked = if own {
        preferred().into_iter().next().unwrap_or_default()
    } else {
        language.to_string()
    };
    let tag = closest(&asked, own, &known()).ok_or_else(|| {
        format!("macOS has no speech recognition for {asked}. Choose another language in Settings, Dictation.")
    })?;
    let recogniser = on_this_mac(&tag)?;
    permitted(wanted)?;
    if !recogniser.is_available() {
        return Err("macOS says speech recognition is not available now. Try again later.".into());
    }
    let ears = Ears {
        recogniser,
        tag: tag.clone(),
        hear,
        at: Mutex::new(At::Ready),
    };
    Ok((Arc::new(ears), tag))
}

/// Where one microphone is. It only ever goes down this list.
enum At {
    Ready,
    Open(NonNull<c_void>),
    /// Closed, with the recogniser on its last words.
    Finishing(NonNull<c_void>),
    Closed,
}

/// Every step is taken with `at` held, so a close and an open that cross end closed, and nothing of
/// the engine's is asked twice or from two threads.
struct Ears {
    recogniser: Retained<SFSpeechRecognizer>,
    tag: String,
    hear: Hear,
    at: Mutex<At>,
}

// SAFETY: the recogniser is only messaged, and only with `at` held; so are the pointers in it.
unsafe impl Send for Ears {}
// SAFETY: as above.
unsafe impl Sync for Ears {}

impl Microphone for Ears {
    fn open(&self) -> Result<(), String> {
        let mut at = self.at.lock();
        if !matches!(*at, At::Ready) {
            return Err("Dictation was stopped before the microphone opened.".into());
        }
        autoreleasepool(|_| {
            // Again, now that the questions are answered: that can have taken minutes.
            on_this_mac(&self.tag)?;
            let request = SFSpeechAudioBufferRecognitionRequest::new();
            request.set_partial(true);
            request.set_on_device_only(true);
            // Read back, because the whole promise is this one flag.
            if !request.on_device_only() {
                return Err("macOS did not agree to keep the sound on this Mac, so the microphone was not opened.".into());
            }
            *at = At::Open(start(&self.recogniser, &request, self.hear.clone())?);
            Ok(())
        })
    }

    fn is_open(&self) -> bool {
        match *self.at.lock() {
            // SAFETY: `at` holds the one reference, until it is freed below.
            At::Open(ears) => unsafe { tervin_dictation_running(ears.as_ptr()) },
            _ => false,
        }
    }

    fn finish(&self) {
        let mut at = self.at.lock();
        *at = match *at {
            At::Open(ears) => {
                // SAFETY: as in `is_open`.
                unsafe { tervin_dictation_shut(ears.as_ptr(), false) };
                At::Finishing(ears)
            }
            At::Finishing(ears) => At::Finishing(ears),
            At::Ready | At::Closed => At::Closed,
        };
    }

    fn close(&self) {
        let mut at = self.at.lock();
        if let At::Open(ears) | At::Finishing(ears) = *at {
            // SAFETY: as in `is_open`, and `Closed` is written before anyone can ask again.
            unsafe {
                tervin_dictation_shut(ears.as_ptr(), true);
                tervin_dictation_free(ears.as_ptr());
            }
        }
        *at = At::Closed;
    }
}

impl Drop for Ears {
    fn drop(&mut self) {
        self.close();
    }
}

fn start(
    recogniser: &SFSpeechRecognizer,
    request: &SFSpeechAudioBufferRecognitionRequest,
    hear: Hear,
) -> Result<NonNull<c_void>, String> {
    let on_result = RcBlock::new(
        move |result: *mut SFSpeechRecognitionResult, error: *mut NSError| {
            // SAFETY: each is nil or an object macOS keeps for the length of this call.
            let (result, error) = unsafe { (result.as_ref(), error.as_ref()) };
            if let Some(result) = result {
                hear(News::Words {
                    text: result.best().text().to_string(),
                    pause: result.metadata().is_some(),
                    last: result.is_final(),
                });
            } else if let Some(error) = error {
                hear(News::Failed(error.localizedDescription().to_string()));
            }
        },
    );
    let mut why = [0 as c_char; 512];
    // SAFETY: the objects outlive the call, which keeps its own references to what it needs after,
    // and `why` is ended with a NUL within its length.
    unsafe {
        let ears =
            tervin_dictation_open(recogniser, request, &on_result, why.as_mut_ptr(), why.len());
        NonNull::new(ears)
            .ok_or_else(|| CStr::from_ptr(why.as_ptr()).to_string_lossy().into_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::runtime::AnyClass;
    use objc2::{msg_send, sel, ClassType};

    /// Read out of the runtime's tables. Nothing is called, so no question can appear and no
    /// microphone can open.
    #[test]
    fn macos_has_every_method_this_file_names() {
        load().unwrap();
        let recogniser = SFSpeechRecognizer::class();
        let request = SFSpeechAudioBufferRecognitionRequest::class();
        let result = SFSpeechRecognitionResult::class();
        let on_instances: &[(&AnyClass, objc2::runtime::Sel)] = &[
            (recogniser, sel!(initWithLocale:)),
            (recogniser, sel!(isAvailable)),
            (request, sel!(setShouldReportPartialResults:)),
            (result, sel!(bestTranscription)),
            (result, sel!(isFinal)),
            (result, sel!(speechRecognitionMetadata)),
            (SFTranscription::class(), sel!(formattedString)),
        ];
        for (class, method) in on_instances {
            assert!(class.instance_method(*method).is_some(), "{class} {method}");
        }
        let device = AVCaptureDevice::class();
        for (class, method) in [
            (recogniser, sel!(supportedLocales)),
            (recogniser, sel!(authorizationStatus)),
            (recogniser, sel!(requestAuthorization:)),
            (device, sel!(authorizationStatusForMediaType:)),
            (device, sel!(requestAccessForMediaType:completionHandler:)),
        ] {
            assert!(class.class_method(method).is_some(), "{class} {method}");
        }
        // The promise is these three, so their types are held to the runtime's own too.
        recogniser
            .verify_sel::<(), Bool>(sel!(supportsOnDeviceRecognition))
            .unwrap();
        request
            .verify_sel::<(Bool,), ()>(sel!(setRequiresOnDeviceRecognition:))
            .unwrap();
        request
            .verify_sel::<(), Bool>(sel!(requiresOnDeviceRecognition))
            .unwrap();
    }

    /// The recogniser is an object that has no such method, which is thrown before there is an
    /// engine, so no microphone is near this.
    #[test]
    fn what_a_framework_throws_is_a_reason_and_not_the_end_of_tervin() {
        let nothing = NSObject::new();
        // SAFETY: only messaged, and the first message is the one that throws.
        let (recogniser, request) = unsafe {
            let object = Retained::as_ptr(&nothing);
            (&*object.cast(), &*object.cast())
        };
        let why = start(recogniser, request, Arc::new(|_| {})).unwrap_err();
        assert!(why.contains("unrecognized selector"), "{why}");
        let _: usize = unsafe { msg_send![&*nothing, hash] };
    }
}
