//! `split-pane` (#924): a pane beside the caller's own, by the owner's answer of 2026-12-27.
//!
//! The one arrangement a script may change, and narrow on each side. The pane split is the one
//! the caller was started in, read from its process lineage and never from an id it states. It
//! takes a direction and a folder and nothing else, so nothing is typed. The keyboard stays where
//! the person had it. And one caller makes at most [`MOST_SPLITS`] panes, counted here, in the
//! host, because the window is told what to do and is not where a limit on a caller is kept.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use rules_engine::ControlEffect;
use serde_json::{Map, Value};

use super::acting::{acted, Act};
use super::{refused_unread, CtlDeps, WindowAct};

/// Most panes one caller may have open beside its own at once.
///
/// Each split halves a pane. At 200 columns by 50 rows, two halvings each way leave 50 by 12,
/// the smallest that still shows a prompt and a few lines of output; a fifth halving leaves 25
/// columns or 6 rows. It also bounds what a script in a loop can start: four shells, not four
/// hundred. A pane closed is a place given back.
pub const MOST_SPLITS: usize = 4;

/// How long a pane asked for counts before its shell has started: the window opens one in well
/// under a second, and one it refused, or a window that went, must not hold a place for good.
const OPENS_WITHIN: Duration = Duration::from_secs(30);

struct Split {
    /// The pane the first caller was in. A pane made here that splits in turn counts for the
    /// same one, or four panes could each make four more.
    root: String,
    /// The pane the window opened for it, once its shell has started.
    pane: Option<String>,
    at: Instant,
    /// Whether that shell did start, and not only its pane.
    runs: bool,
    /// For a pane opened for an agent team (#1027): the pane whose program asked, and the number that
    /// team knows it by. `root` is only whose cap it counts for.
    member: Option<(String, u32)>,
    /// Whether that team's command was sent to it: a pane is started once.
    sent: bool,
}

/// The panes made over the socket, by the token the window was handed for each.
///
/// shortcut: kept for this run of Tervin, so a pane the daemon held through a restart starts a
/// new count; store it when somebody is found working round it.
#[derive(Default)]
pub struct Splits {
    made: Mutex<HashMap<String, Split>>,
    /// How many panes were opened for teams, for the next one's number.
    members: AtomicU32,
}

fn root_of(made: &HashMap<String, Split>, pane: &str) -> String {
    made.values()
        .find(|s| s.pane.as_deref() == Some(pane))
        .map_or_else(|| pane.to_string(), |s| s.root.clone())
}

/// Why `caller` may make no more, or `None`. Forgets the panes that are gone.
///
/// `open` is asked with the map held: a list taken before could miss a pane whose shell started
/// since, and give its place away.
fn full(
    made: &mut HashMap<String, Split>,
    caller: &str,
    open: impl Fn() -> Vec<String>,
) -> Option<String> {
    let open = open();
    let root = root_of(made, caller);
    made.retain(|_, s| match &s.pane {
        Some(pane) => open.contains(pane),
        None => s.at.elapsed() < OPENS_WITHIN,
    });
    (made.values().filter(|s| s.root == root).count() >= MOST_SPLITS).then(|| {
        format!(
            "This caller already has {MOST_SPLITS} panes it made open, which is the most one \
             may have. Close one with `close-pane` first"
        )
    })
}

impl Splits {
    pub(super) fn full(&self, caller: &str, open: impl Fn() -> Vec<String>) -> Option<String> {
        full(&mut self.made.lock(), caller, open)
    }

    /// Hold a place for a pane beside `caller`, and the token the window hands back with it.
    /// `team` is an agent team's: its token, and the pane whose program asked.
    pub(super) fn reserve(
        &self,
        caller: &str,
        team: Option<(&str, &str)>,
        open: impl Fn() -> Vec<String>,
    ) -> Result<String, String> {
        let mut made = self.made.lock();
        if let Some(why) = full(&mut made, caller, open) {
            return Err(why);
        }
        let (token, member) = match team {
            None => (tervin_core::PaneId::new().to_string(), None),
            Some((token, owner)) => {
                let nth = self.members.fetch_add(1, Ordering::Relaxed) + 1;
                let number = super::stand_in::LEAD + nth;
                (token.to_string(), Some((owner.to_string(), number)))
            }
        };
        let split = Split {
            root: root_of(&made, caller),
            pane: None,
            runs: false,
            at: Instant::now(),
            member,
            sent: false,
        };
        made.insert(token.clone(), split);
        Ok(token)
    }

    /// `pane` is about to start its shell in the place `token` holds, in `cwd`; or why it may not.
    ///
    /// Asked before the shell starts. A place that ran out may have been given to another pane,
    /// and starting this one too would pass [`MOST_SPLITS`]. The folder was there when it was
    /// checked; a shell whose folder has gone since would start in the home folder and say nothing.
    pub fn opened(&self, token: &str, pane: &str, cwd: &str) -> Result<(), String> {
        if !std::path::Path::new(cwd).is_dir() {
            return Err(format!("{cwd}, the folder it was asked for, is gone."));
        }
        let mut made = self.made.lock();
        let Some(split) = made.get_mut(token) else {
            return Err(
                "it was asked for through `tervin ctl` too long ago, and its place was given up."
                    .to_string(),
            );
        };
        split.pane = Some(pane.to_string());
        Ok(())
    }

    /// What became of the shell of the pane `token` was handed for. One that did not start gives its
    /// place back.
    pub fn started(&self, token: &str, runs: bool) {
        let mut made = self.made.lock();
        if !runs {
            made.remove(token);
        } else if let Some(split) = made.get_mut(token) {
            split.runs = true;
        }
    }

    /// The pane numbered `number`, if `lead` had it opened for its team.
    pub(super) fn member(&self, lead: &str, number: u32) -> Option<String> {
        let made = self.made.lock();
        let split = made.values().find(|s| s.is_member(lead, number))?;
        split.pane.clone()
    }

    /// The number of the pane `token` was handed for, once its shell runs.
    pub(super) fn member_opened(&self, lead: &str, token: &str) -> Option<u32> {
        let made = self.made.lock();
        let split = made.get(token).filter(|split| split.runs)?;
        let (owner, number) = split.member.as_ref()?;
        (owner == lead).then_some(*number)
    }

    /// The numbers of `lead`'s team's panes that are open, oldest first.
    pub(super) fn members(&self, lead: &str, open: &[String]) -> Vec<u32> {
        let made = self.made.lock();
        let mut numbers: Vec<u32> = made
            .values()
            .filter(|s| s.pane.as_ref().is_some_and(|p| open.contains(p)))
            .filter_map(|s| s.member.as_ref())
            .filter(|(owner, _)| owner == lead)
            .map(|(_, number)| *number)
            .collect();
        numbers.sort_unstable();
        numbers
    }

    /// Whether `number` may be sent its command now; it then may not again.
    pub(super) fn claim_start(&self, lead: &str, number: u32) -> bool {
        self.set_sent(lead, number, true)
    }

    /// Its command did not get as far as the pane or the person, so it may be sent one again.
    pub(super) fn release_start(&self, lead: &str, number: u32) {
        self.set_sent(lead, number, false);
    }

    fn set_sent(&self, lead: &str, number: u32, to: bool) -> bool {
        let mut made = self.made.lock();
        made.values_mut()
            .find(|s| s.is_member(lead, number))
            .is_some_and(|s| std::mem::replace(&mut s.sent, to) != to)
    }
}

impl Split {
    fn is_member(&self, lead: &str, number: u32) -> bool {
        self.member
            .as_ref()
            .is_some_and(|(owner, n)| owner == lead && *n == number)
    }
}

const VERB: &str = crate::cli::VERB_SPLIT_PANE;

/// What a request with any other field is told, by the field's name.
const TAKES: &str = "takes a direction (`right` or `down`) and a folder, and nothing else";

/// The panes open now, by id.
pub(super) fn open_panes(deps: &CtlDeps) -> Vec<String> {
    (deps.panes)().into_iter().map(|p| p.id).collect()
}

/// `split-pane`: checked, put to Tervin Rules as itself, recorded, and handed to the window.
pub(super) fn split(deps: &CtlDeps, fields: &Map<String, Value>) -> Value {
    let word = |key: &str| fields.get(key).and_then(Value::as_str);
    let tool = super::clean(word("tool").unwrap_or(""));
    let refuse = |why: String| refused_unread(deps, &tool, VERB, why);
    // By name and whole: a caller that sent text, or a pane id, believes it did something.
    if let Some(other) = fields
        .keys()
        .find(|k| !matches!(k.as_str(), "direction" | "cwd" | "tool"))
    {
        let other: String = super::clean(other).chars().take(40).collect();
        return refuse(format!(
            "`{VERB}` {TAKES}, so `{other}` was refused and nothing was opened."
        ));
    }
    let down = match word("direction") {
        Some("right") => false,
        Some("down") => true,
        _ => return refuse(format!("`{VERB}` {TAKES}. Nothing was opened.")),
    };
    let Some(cwd) = word("cwd") else {
        return refuse(format!("`{VERB}` {TAKES}. Nothing was opened."));
    };
    let direction = if down { "down" } else { "right" };
    let asked = format!("{VERB} {direction} {}", super::clean(cwd));
    let folder: PathBuf = match super::open_folder(deps, cwd, "pane") {
        Ok(folder) => folder,
        Err(why) => return refused_unread(deps, &tool, &asked, why),
    };
    let Some(caller) = &deps.caller_pane else {
        return refused_unread(
            deps,
            &tool,
            &asked,
            format!(
                "`{VERB}` opens a pane beside the caller's own, and Tervin could not trace this \
                 caller to a pane it started: a program in tmux, a sidecar and a script outside \
                 Tervin are in none. Nothing was opened."
            ),
        );
    };
    let action = format!("{VERB} {direction} {}", folder.display());
    let Some(pane) = (deps.panes)().into_iter().find(|p| &p.id == caller) else {
        return refused_unread(
            deps,
            &tool,
            &action,
            format!("Pane {caller}, which this caller was started in, is no longer open."),
        );
    };
    let act = Act::Window {
        act: WindowAct::SplitPane {
            down,
            cwd: folder,
            token: String::new(),
        },
        rated_idle: false,
    };
    // "Handed to the window" is the whole claim, as it is for `open-tab`.
    let said = format!("Handed a pane {direction} of pane {caller} to the window.");
    acted(
        deps,
        &tool,
        &pane,
        &action,
        ControlEffect::Opens,
        act,
        &said,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(ids: &[&'static str]) -> impl Fn() -> Vec<String> {
        let ids: Vec<String> = ids.iter().map(|id| id.to_string()).collect();
        move || ids.clone()
    }

    #[test]
    fn a_pane_a_caller_made_counts_for_that_caller_and_a_closed_one_gives_its_place_back() {
        let splits = Splits::default();
        let first = splits.reserve("me", None, ids(&["me"])).unwrap();
        splits.opened(&first, "a", "/").unwrap();
        // From the pane it made, and still counted for the first.
        for n in ["b", "c", "d"] {
            let token = splits
                .reserve("a", None, ids(&["me", "a", "b", "c"]))
                .unwrap();
            splits.opened(&token, n, "/").unwrap();
        }
        let all = || ids(&["me", "a", "b", "c", "d"]);
        assert!(splits.reserve("a", None, all()).is_err());
        assert!(splits.reserve("me", None, all()).is_err());
        assert!(splits.reserve("c", None, all()).is_err());
        assert!(
            splits.reserve("another", None, all()).is_ok(),
            "one caller's cap is not another's"
        );
        assert!(splits
            .reserve("me", None, ids(&["me", "a", "b", "c"]))
            .is_ok());
    }

    #[test]
    fn a_place_whose_pane_never_opened_is_counted_and_then_given_back() {
        let splits = Splits::default();
        let late: Vec<_> = (0..MOST_SPLITS)
            .map(|_| splits.reserve("me", None, ids(&["me"])).unwrap())
            .collect();
        assert!(splits.reserve("me", None, ids(&["me"])).is_err());
        for split in splits.made.lock().values_mut() {
            split.at = Instant::now().checked_sub(OPENS_WITHIN).unwrap();
        }
        assert!(splits.reserve("me", None, ids(&["me"])).is_ok());
        // A pane that starts after its place was given away would be a fifth, so it does not.
        assert!(splits.opened(&late[0], "a", "/").is_err());
    }

    #[test]
    fn a_pane_that_starts_while_another_is_asked_for_keeps_its_place() {
        let splits = Splits::default();
        for pane in ["a", "b", "c"] {
            let token = splits
                .reserve("me", None, ids(&["me", "a", "b", "c"]))
                .unwrap();
            splits.opened(&token, pane, "/").unwrap();
        }
        let fourth = splits
            .reserve("me", None, ids(&["me", "a", "b", "c"]))
            .unwrap();
        // Its shell starts once the next one is being counted, at the latest moment it can.
        let open = Mutex::new(vec!["me", "a", "b", "c"]);
        std::thread::scope(|scope| {
            let asked = scope.spawn(|| {
                splits.reserve("me", None, || {
                    assert!(splits.made.try_lock().is_none(), "counted from an old list");
                    open.lock().iter().map(|id| id.to_string()).collect()
                })
            });
            open.lock().push("d");
            splits.opened(&fourth, "d", "/").unwrap();
            assert!(asked.join().unwrap().is_err());
        });
    }

    #[test]
    fn a_pane_whose_folder_went_after_it_was_checked_does_not_start() {
        let splits = Splits::default();
        let folder = tempfile::tempdir().unwrap();
        let cwd = folder.path().display().to_string();
        let token = splits.reserve("me", None, ids(&["me"])).unwrap();
        folder.close().unwrap();
        assert!(splits.opened(&token, "a", &cwd).is_err());
    }

    /// A member's own pane counts for its lead, and reaches none of its siblings.
    #[test]
    fn a_numbered_pane_is_reached_by_the_lead_alone_and_started_once() {
        let splits = Splits::default();
        let first = splits
            .reserve("me", Some(("t1", "me")), ids(&["me"]))
            .unwrap();
        assert_eq!(splits.member_opened("me", &first), None, "not open yet");
        splits.opened(&first, "a", "/").unwrap();
        assert_eq!(
            splits.member_opened("me", &first),
            None,
            "no shell in it yet"
        );
        splits.started(&first, true);
        let number = splits.member_opened("me", &first).unwrap();
        assert_eq!(splits.member("me", number).as_deref(), Some("a"));
        for other in ["a", "another"] {
            assert_eq!(splits.member(other, number), None);
            assert_eq!(splits.member_opened(other, &first), None);
            assert!(!splits.claim_start(other, number));
        }
        assert!(splits.claim_start("me", number));
        assert!(!splits.claim_start("me", number));
        splits.release_start("me", number);
        assert!(splits.claim_start("me", number));

        // A pane of `split-pane`'s has no number, and a closed one is not listed.
        let plain = splits.reserve("me", None, ids(&["me", "a"])).unwrap();
        splits.opened(&plain, "b", "/").unwrap();
        assert_eq!(splits.member_opened("me", &plain), None);
        let open = ids(&["me", "a", "b"])();
        assert_eq!(splits.members("me", &open), [number]);
        assert!(splits.members("me", &ids(&["me", "b"])()).is_empty());
    }

    /// The cap follows the pane that asked first of all; reach follows the one that asked.
    #[test]
    fn a_team_led_from_a_pane_another_opened_counts_for_that_one_and_is_reached_by_its_own_lead() {
        let splits = Splits::default();
        let plain = splits.reserve("a", None, ids(&["a"])).unwrap();
        splits.opened(&plain, "b", "/").unwrap();
        let team = splits
            .reserve("b", Some(("t", "b")), ids(&["a", "b"]))
            .unwrap();
        splits.opened(&team, "c", "/").unwrap();
        splits.started(&team, true);
        let number = splits.member_opened("b", &team).unwrap();
        assert_eq!(splits.member("b", number).as_deref(), Some("c"));
        assert_eq!(splits.member("a", number), None);
        assert_eq!(
            splits.made.lock()[&team].root,
            "a",
            "and it counts for the first"
        );

        // One whose shell did not start is nobody's, and gives its place back.
        let lost = splits
            .reserve("b", Some(("u", "b")), ids(&["a", "b", "c"]))
            .unwrap();
        splits.opened(&lost, "d", "/").unwrap();
        splits.started(&lost, false);
        assert_eq!(splits.member_opened("b", &lost), None);
        assert_eq!(splits.made.lock().len(), 2);
    }
}
