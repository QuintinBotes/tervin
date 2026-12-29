//! Starting Tervin at login (#985), through macOS's own service.
//!
//! Nothing is stored. macOS keeps the registration, a person can take it away in System Settings
//! without Tervin hearing of it, and a row of Tervin's own would then be a second answer. What is
//! drawn is what `SMAppService` says when it is asked.

use crate::commands::{blocking, CommandError, Result};
use serde::Serialize;

/// macOS's answer about the login item.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LoginItem {
    pub on: bool,
    /// What macOS said, where it is more than on or off.
    pub said: Option<String>,
    /// Whether it can be asked for at all: a process that is no application has nothing to start.
    pub available: bool,
}

/// `SMAppServiceStatus`, from `SMAppService.h`.
const NOT_REGISTERED: isize = 0;
const ENABLED: isize = 1;
const REQUIRES_APPROVAL: isize = 2;
const NOT_FOUND: isize = 3;

/// What the row says for macOS's status, and for the error a change was refused with. The status
/// is read after the change, so a refused registration is never drawn as on.
fn answer(status: isize, refused: Option<String>) -> LoginItem {
    let from_status = match status {
        NOT_REGISTERED | ENABLED => None,
        REQUIRES_APPROVAL => Some(
            "macOS has the request and waits for you to allow Tervin in System Settings, \
             General, Login Items."
                .to_string(),
        ),
        // What a build macOS has never registered answers too, so it is not yet a refusal.
        NOT_FOUND => Some("macOS does not know Tervin as a login item.".to_string()),
        other => Some(format!(
            "macOS answered with a status Tervin does not know ({other})."
        )),
    };
    LoginItem {
        on: status == ENABLED,
        said: refused
            .map(|why| format!("macOS refused: {why}"))
            .or(from_status),
        available: true,
    }
}

fn unavailable(why: &str) -> LoginItem {
    LoginItem {
        on: false,
        said: Some(why.to_string()),
        available: false,
    }
}

/// Whether macOS starts Tervin at login, changed first when `on` is given.
#[tauri::command]
pub async fn login_item(on: Option<bool>) -> Result<LoginItem> {
    // Off the main thread: the service answers over XPC.
    blocking(move || Ok::<_, CommandError>(platform::ask(on))).await
}

#[cfg(target_os = "macos")]
mod platform {
    use super::{answer, unavailable, LoginItem};
    use objc2::msg_send;
    use objc2::rc::{autoreleasepool, Retained};
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2_foundation::{NSBundle, NSError};

    // Linked by hand for `touch_id`'s reason: one class and three selectors.
    #[link(name = "ServiceManagement", kind = "framework")]
    extern "C" {}

    pub fn ask(on: Option<bool>) -> LoginItem {
        // `cargo test` and `tauri dev` stop here, so neither can register anything.
        if NSBundle::mainBundle().bundleIdentifier().is_none() {
            return unavailable(
                "This is not the built Tervin.app, so macOS has no application to start at login.",
            );
        }
        // Looked up rather than bound, because it arrived in macOS 13.
        let Some(class) = AnyClass::get(c"SMAppService") else {
            return unavailable("Starting at login needs macOS 13 or later.");
        };
        autoreleasepool(|_| {
            // SAFETY: `+mainAppService` takes nothing and returns an object, and each selector
            // below is `SMAppService`'s with the types its header gives.
            unsafe {
                let service: Retained<AnyObject> = msg_send![class, mainAppService];
                let changed: std::result::Result<(), Retained<NSError>> = match on {
                    Some(true) => msg_send![&*service, registerAndReturnError: _],
                    Some(false) => msg_send![&*service, unregisterAndReturnError: _],
                    None => Ok(()),
                };
                let status: isize = msg_send![&*service, status];
                answer(
                    status,
                    changed.err().map(|e| e.localizedDescription().to_string()),
                )
            }
        })
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    pub fn ask(_: Option<bool>) -> super::LoginItem {
        super::unavailable("Tervin starts at login on macOS only.")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_refused_registration_is_drawn_off_with_macoss_own_words() {
        let got = answer(NOT_FOUND, Some("Operation not permitted".into()));
        assert!(!got.on);
        assert_eq!(
            got.said.as_deref(),
            Some("macOS refused: Operation not permitted")
        );
    }

    #[test]
    fn only_macoss_own_yes_is_drawn_as_on() {
        assert_eq!(answer(ENABLED, None).said, None);
        assert!(answer(ENABLED, None).on);
        for status in [NOT_REGISTERED, REQUIRES_APPROVAL, NOT_FOUND, 9] {
            assert!(!answer(status, None).on, "{status}");
        }
        assert!(answer(REQUIRES_APPROVAL, None)
            .said
            .unwrap()
            .contains("System Settings"));
    }

    /// The real entry point, asked only to read: a test binary has no bundle to register.
    #[test]
    fn a_process_that_is_no_application_asks_macos_for_nothing() {
        assert!(!platform::ask(None).available);
    }
}
