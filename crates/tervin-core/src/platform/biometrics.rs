//! Asking the person in front of the machine to prove they are in front of it.
//!
//! One gate uses this and it is the sharpest one Tervin has: with
//! `security.touch_id_high_risk` on, a High or Critical approval is held until the
//! machine's own biometric prompt is answered. macOS answers through
//! `LocalAuthentication`; Windows would answer through `UserConsentVerifier`, which is
//! Windows Hello and is a different framework with the same shape; Linux has no
//! equivalent Tervin uses, and that absence is a row with a reason rather than a hidden
//! control.
//!
//! ## Three answers, not two
//!
//! [`Verdict`] has an arm for *nothing could ask*, and keeping it separate from *the
//! person said no* is the whole reason this is an enum rather than a `bool`. A machine
//! with no enrolled biometric, a sensor locked out after too many attempts, or a
//! framework that never replied are all failures of the question; a cancelled prompt or
//! a finger that did not match is an answer to it. They lead to the same place — nothing
//! runs, no audit row is written, the request is still waiting — and the sentence the
//! person reads has to be different, because only one of them names something they can
//! fix.
//!
//! ## Why this is the platform seam and not the injection point
//!
//! A fingerprint needs a finger, so no test binary can produce one, and the suite drives
//! this gate by installing a double. That double must not be able to answer
//! [`Biometrics::availability`]: a Settings row claiming this machine has a sensor
//! because a test said so is exactly the fake feature parity the honesty rule exists to
//! catch. So the injectable trait — `macos::touch_id::Sensor` — has the one method a
//! double may honestly answer, and this trait, with both, has one implementation per
//! platform and no way to replace it.

/// Whether this machine could prompt, asked without prompting.
///
/// Read by the surface that draws the control, so the row is an observation rather than
/// a declaration. Answering it must put nothing on screen and wait for nobody:
/// `canEvaluatePolicy` on macOS is that question, and a Windows implementation has
/// `UserConsentVerifier.CheckAvailabilityAsync` for it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Availability {
    /// It would prompt if it were asked to.
    Ready,
    /// It would not, and what the platform said about why.
    ///
    /// The platform's own sentence rather than one of Tervin's, because the reasons are
    /// the platform's to enumerate and a translation table here would go stale silently
    /// — a new reason would arrive as the wrong old one.
    Unavailable(String),
}

/// What came back from the prompt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    /// The person in front of the machine confirmed it.
    Confirmed,
    /// They did not: cancelled, or the biometric did not match. Nothing is wrong with
    /// the machine and nothing needs fixing — the decision simply was not confirmed.
    Refused(String),
    /// Nothing was asked, because nothing could ask. Carries what the platform said,
    /// which is the half somebody can act on.
    Unavailable(String),
}

/// The machine's own biometric prompt.
///
/// Two questions, and the split between them is the point: one can be asked at any time
/// and puts nothing on screen, the other interrupts somebody. A surface that drew a
/// control by asking the second would be prompting to find out whether it could prompt.
pub trait Biometrics: Send + Sync {
    /// Whether a prompt would appear, without making one appear.
    fn availability(&self) -> Availability;

    /// Prompt, and block until there is an answer or the implementation's own timeout
    /// passes.
    ///
    /// `reason` is the sentence the platform puts in its prompt, and it is a verb phrase
    /// because both platforms prefix it with the application's name. It names the action,
    /// not just its risk level: the prompt is the last thing between a person and the
    /// thing happening, and one naming only a level would be asking for consent to
    /// something it had not described.
    ///
    /// Blocking, deliberately. The caller is a permission resolution that has already
    /// stopped, and an `async` signature here would spread a colour through
    /// `resolve_request` for a call that has nothing else to do while it waits. An
    /// implementation is responsible for its own bound: a reply that never arrives must
    /// not hold the calling thread for the rest of the process's life.
    fn confirm(&self, reason: &str) -> Verdict;
}
