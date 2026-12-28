//! The microphone and Apple's recogniser, for [`super`].
//!
//! Declared by hand and not taken from `objc2-speech` and `objc2-avf-audio`, for the reason
//! `macos::touch_id` gives: neither is in the lock file, and what is used fits on one page. The
//! frameworks are loaded at the first use, so a Tervin nobody dictates to never has them in it.

use std::panic::AssertUnwindSafe;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;

use block2::{DynBlock, RcBlock};
use objc2::rc::{autoreleasepool, Allocated, Retained};
use objc2::runtime::{Bool, NSObject};
use objc2::{extern_class, extern_methods, AnyThread};
use objc2_foundation::{NSArray, NSBundle, NSError, NSLocale, NSSet, NSString};

use super::{closest, Hear, Language, Microphone, News};

/// How long macOS's question may stand. Each is a person reading a dialog.
const ANSWER: Duration = Duration::from_secs(120);

/// `AVMediaTypeAudio`.
const AUDIO: &str = "soun";

/// The recogniser's own unit: about a twentieth of a second of sound at 48 kHz.
const FRAMES: u32 = 2048;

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
    struct SFSpeechRecognitionTask;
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
extern_class!(
    #[unsafe(super(NSObject))]
    struct AVAudioEngine;
);
extern_class!(
    #[unsafe(super(NSObject))]
    struct AVAudioNode;
);
extern_class!(
    #[unsafe(super(NSObject))]
    struct AVAudioFormat;
);
extern_class!(
    #[unsafe(super(NSObject))]
    struct AVAudioPCMBuffer;
);

type OnResult = DynBlock<dyn Fn(*mut SFSpeechRecognitionResult, *mut NSError)>;
type OnSound = DynBlock<dyn Fn(*mut AVAudioPCMBuffer, *mut NSObject)>;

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

        #[unsafe(method(recognitionTaskWithRequest:resultHandler:))]
        #[unsafe(method_family = none)]
        fn start(
            &self,
            request: &SFSpeechAudioBufferRecognitionRequest,
            on_result: &OnResult,
        ) -> Retained<SFSpeechRecognitionTask>;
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

        #[unsafe(method(appendAudioPCMBuffer:))]
        fn append(&self, sound: &AVAudioPCMBuffer);

        #[unsafe(method(endAudio))]
        fn end_audio(&self);
    );
}

impl SFSpeechRecognitionTask {
    extern_methods!(
        #[unsafe(method(cancel))]
        fn cancel(&self);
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

impl AVAudioEngine {
    extern_methods!(
        #[unsafe(method(new))]
        #[unsafe(method_family = new)]
        fn new() -> Retained<Self>;

        #[unsafe(method(inputNode))]
        fn input(&self) -> Retained<AVAudioNode>;

        #[unsafe(method(prepare))]
        fn prepare(&self);

        #[unsafe(method(startAndReturnError:_))]
        fn start(&self) -> Result<(), Retained<NSError>>;

        #[unsafe(method(isRunning))]
        fn is_running(&self) -> bool;

        #[unsafe(method(stop))]
        fn stop(&self);
    );
}

impl AVAudioNode {
    extern_methods!(
        #[unsafe(method(outputFormatForBus:))]
        fn format(&self, bus: usize) -> Retained<AVAudioFormat>;

        #[unsafe(method(installTapOnBus:bufferSize:format:block:))]
        fn tap(&self, bus: usize, frames: u32, format: &AVAudioFormat, on_sound: &OnSound);

        #[unsafe(method(removeTapOnBus:))]
        fn untap(&self, bus: usize);
    );
}

impl AVAudioFormat {
    extern_methods!(
        #[unsafe(method(sampleRate))]
        fn rate(&self) -> f64;

        #[unsafe(method(channelCount))]
        fn channels(&self) -> u32;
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

/// AppKit's own word for a mistake is an exception, which would take every terminal with it.
fn caught<R>(run: impl FnOnce() -> R) -> Result<R, String> {
    // The pool too: these threads are not AppKit's, so nothing else empties one.
    let run = || autoreleasepool(|_| run());
    objc2::exception::catch(AssertUnwindSafe(run)).map_err(|exception| {
        let why = exception.map_or_else(|| "no reason".to_string(), |e| e.to_string());
        format!("macOS refused to start listening: {why}")
    })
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

fn permitted() -> Result<(), String> {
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
    caught(|| {
        known()
            .into_iter()
            .map(|tag| Language {
                on_this_mac: recogniser(&tag).is_some_and(|r| r.supports_on_device()),
                tag,
            })
            .collect()
    })
}

/// The Mac's languages, in the order the person put them.
fn preferred() -> Vec<String> {
    let listed: Retained<NSArray<NSString>> = NSLocale::preferredLanguages();
    listed.iter().map(|tag| tag.to_string()).collect()
}

pub fn open(
    language: &str,
    wanted: &dyn Fn() -> bool,
    hear: Hear,
) -> Result<(Arc<dyn Microphone>, String), String> {
    if let Some(why) = not_ours_to_ask() {
        return Err(why);
    }
    load()?;
    caught(|| listen(language, wanted, hear))?
}

fn listen(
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
    let recogniser = recogniser(&tag)
        .ok_or_else(|| format!("macOS would not start speech recognition for {tag}."))?;
    if !recogniser.supports_on_device() {
        return Err(format!(
            "macOS cannot recognise {tag} on this Mac and would send the sound to Apple, so the microphone was \
             not opened. Choose another language in Settings, Dictation, or add this one in System Settings, \
             Keyboard, Dictation, and try again once macOS has downloaded it."
        ));
    }
    permitted()?;
    if !recogniser.is_available() {
        return Err("macOS says speech recognition is not available now. Try again later.".into());
    }

    let request = SFSpeechAudioBufferRecognitionRequest::new();
    request.set_partial(true);
    request.set_on_device_only(true);
    // Read back, because the whole promise is this one flag.
    if !request.on_device_only() {
        return Err(
            "macOS did not agree to keep the sound on this Mac, so the microphone was not opened."
                .into(),
        );
    }

    let engine = AVAudioEngine::new();
    let input = engine.input();
    let format = input.format(0);
    if format.rate() <= 0.0 || format.channels() == 0 {
        return Err("macOS found no microphone on this Mac.".into());
    }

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
    let into = request.clone();
    let on_sound = RcBlock::new(move |sound: *mut AVAudioPCMBuffer, _: *mut NSObject| {
        // SAFETY: as above.
        if let Some(sound) = unsafe { sound.as_ref() } {
            into.append(sound);
        }
    });

    // The last look before it opens: the questions above can stand for minutes.
    if !wanted() {
        return Err("Dictation was stopped before the microphone opened.".into());
    }
    let task = recogniser.start(&request, &on_result);
    input.tap(0, FRAMES, &format, &on_sound);
    let open = Open {
        engine,
        input,
        request,
        task,
        _recogniser: recogniser,
    };
    open.engine.prepare();
    // An error here drops `open`, which closes what was started.
    open.engine.start().map_err(|e| {
        format!(
            "macOS did not open the microphone: {}",
            e.localizedDescription()
        )
    })?;
    Ok((Arc::new(open), tag))
}

struct Open {
    engine: Retained<AVAudioEngine>,
    input: Retained<AVAudioNode>,
    request: Retained<SFSpeechAudioBufferRecognitionRequest>,
    task: Retained<SFSpeechRecognitionTask>,
    /// A task ends when its recogniser is let go of.
    _recogniser: Retained<SFSpeechRecognizer>,
}

// SAFETY: Apple's sample hands sound to the request on the audio thread while the main thread stops
// the engine and ends the request, so these are used from more than one thread by design. Nothing
// here reads or writes a field after it is made: every use is a message to the object.
unsafe impl Send for Open {}
// SAFETY: as above.
unsafe impl Sync for Open {}

impl Open {
    fn shut(&self) {
        let _ = caught(|| {
            self.engine.stop();
            self.input.untap(0);
            self.request.end_audio();
        });
    }
}

impl Microphone for Open {
    fn is_open(&self) -> bool {
        self.engine.is_running()
    }

    fn finish(&self) {
        self.shut();
    }

    fn close(&self) {
        self.shut();
        let _ = caught(|| self.task.cancel());
    }
}

impl Drop for Open {
    fn drop(&mut self) {
        self.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::runtime::AnyClass;
    use objc2::{sel, ClassType};

    /// Read out of the runtime's tables. Nothing is called, so no question can appear and no
    /// microphone can open.
    #[test]
    fn macos_has_every_method_this_file_names() {
        load().unwrap();
        let on_instances: &[(&AnyClass, &[objc2::runtime::Sel])] = &[
            (
                SFSpeechRecognizer::class(),
                &[
                    sel!(initWithLocale:),
                    sel!(isAvailable),
                    sel!(supportsOnDeviceRecognition),
                    sel!(recognitionTaskWithRequest:resultHandler:),
                ],
            ),
            (
                SFSpeechAudioBufferRecognitionRequest::class(),
                &[
                    sel!(setRequiresOnDeviceRecognition:),
                    sel!(requiresOnDeviceRecognition),
                    sel!(setShouldReportPartialResults:),
                    sel!(appendAudioPCMBuffer:),
                    sel!(endAudio),
                ],
            ),
            (SFSpeechRecognitionTask::class(), &[sel!(cancel)]),
            (
                SFSpeechRecognitionResult::class(),
                &[
                    sel!(bestTranscription),
                    sel!(isFinal),
                    sel!(speechRecognitionMetadata),
                ],
            ),
            (SFTranscription::class(), &[sel!(formattedString)]),
            (
                AVAudioEngine::class(),
                &[
                    sel!(inputNode),
                    sel!(prepare),
                    sel!(startAndReturnError:),
                    sel!(isRunning),
                    sel!(stop),
                ],
            ),
            (
                AVAudioNode::class(),
                &[
                    sel!(outputFormatForBus:),
                    sel!(installTapOnBus:bufferSize:format:block:),
                    sel!(removeTapOnBus:),
                ],
            ),
            (
                AVAudioFormat::class(),
                &[sel!(sampleRate), sel!(channelCount)],
            ),
        ];
        for (class, methods) in on_instances {
            for method in *methods {
                assert!(class.instance_method(*method).is_some(), "{class} {method}");
            }
        }
        for (class, method) in [
            (SFSpeechRecognizer::class(), sel!(supportedLocales)),
            (SFSpeechRecognizer::class(), sel!(authorizationStatus)),
            (SFSpeechRecognizer::class(), sel!(requestAuthorization:)),
            (
                AVCaptureDevice::class(),
                sel!(authorizationStatusForMediaType:),
            ),
            (
                AVCaptureDevice::class(),
                sel!(requestAccessForMediaType:completionHandler:),
            ),
        ] {
            assert!(class.class_method(method).is_some(), "{class} {method}");
        }
        // The types of the ones whose wrong answer would matter most, held to the runtime's own.
        let recogniser = SFSpeechRecognizer::class();
        recogniser
            .verify_sel::<(), Bool>(sel!(supportsOnDeviceRecognition))
            .unwrap();
        let request = SFSpeechAudioBufferRecognitionRequest::class();
        request
            .verify_sel::<(Bool,), ()>(sel!(setRequiresOnDeviceRecognition:))
            .unwrap();
        request
            .verify_sel::<(), Bool>(sel!(requiresOnDeviceRecognition))
            .unwrap();
        AVAudioFormat::class()
            .verify_sel::<(), f64>(sel!(sampleRate))
            .unwrap();
        AVAudioFormat::class()
            .verify_sel::<(), u32>(sel!(channelCount))
            .unwrap();
        AVAudioNode::class()
            .verify_sel::<(usize, u32, *const AVAudioFormat, *const OnSound), ()>(
                sel!(installTapOnBus:bufferSize:format:block:),
            )
            .unwrap();
    }
}
