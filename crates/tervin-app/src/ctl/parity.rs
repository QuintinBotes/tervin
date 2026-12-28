//! What a person can do in a pane, and what an agent outside does instead (#561).
//!
//! The agent surface is a set of verbs, and a set says nothing about what it is missing. This
//! table is the other half: one row per thing a person does in a pane, each naming the `ctl`
//! verb an agent uses, the work in progress that will give it one, or the recorded refusal and
//! its reason. It is held from both ends, the way `SURFACES` is: every pane action in
//! `ui/src/lib/keymap.ts` has to be in a row, every verb a row names has to be one `tervin ctl`
//! answers, and `docs/AGENT-GUIDE.md` has to carry the table exactly as [`markdown`] renders it.
//! `capabilities` serves it, so an agent is told what it cannot do and why without reading
//! the source.

use serde_json::{json, Value};

/// What an agent outside has for one thing a person does.
pub enum Agent {
    /// A `tervin ctl` verb, with its flags when they are the point.
    Verb(&'static str),
    /// Being built: the issue that gives it a verb.
    InProgress(u32),
    /// Not offered, and why.
    Refused(&'static str),
}

/// One thing a person does in a pane.
pub struct Row {
    pub person: &'static str,
    /// The keymap actions this row answers for. Empty for what no chord does.
    pub actions: &'static [&'static str],
    pub agent: Agent,
}

/// The arrangement is the person's: a move rearranges what they are reading. `split-pane` is the
/// one exception, beside the caller's own pane (owner, 2026-12-27).
const LAYOUT: &str = "The arrangement of panes is the person's: an agent moving or resizing \
     them would move what the person is reading. split-pane opens one pane beside the agent's \
     own, and nothing else changes the arrangement.";

/// The scrollback stays the person's: only the screen is served, and only on an attach.
const SCROLLBACK: &str = "The scrollback is not served to an agent. read-screen \
     gives the screen once the person attaches the pane; list-blocks and read-block give each \
     command's facts.";

pub static PARITY: &[Row] = &[
    Row {
        person: "See the open panes",
        actions: &[],
        agent: Agent::Verb("list-panes"),
    },
    Row {
        person: "Type at the prompt, or fill it from a picker",
        actions: &[
            "commands.history",
            "commands.describe",
            "commands.saved",
            "directory.jump",
            "completion.open",
            "terminal.sendText",
        ],
        agent: Agent::Verb("send-text"),
    },
    Row {
        person: "Run a command",
        actions: &[],
        agent: Agent::Verb("send-text --submit"),
    },
    Row {
        person: "Run a command and wait for how it ended",
        actions: &[],
        agent: Agent::Verb("run-command"),
    },
    Row {
        person: "Try a command against Tervin Rules without running it",
        actions: &[],
        agent: Agent::Verb("try-command"),
    },
    Row {
        person: "Run a command that needs an approval",
        actions: &[],
        agent: Agent::Verb("send-text --submit, then request-status"),
    },
    Row {
        person: "Press a key: Ctrl-C, Enter in a program, an arrow",
        actions: &[],
        agent: Agent::Verb("send-key"),
    },
    Row {
        person: "See how a command ended",
        actions: &[],
        agent: Agent::Verb("wait-block"),
    },
    Row {
        person: "See that an agent finished its turn, or is waiting for you",
        actions: &[],
        agent: Agent::Verb("wait-thread"),
    },
    Row {
        person: "Move between the commands of a pane",
        actions: &["block.prev", "block.next"],
        agent: Agent::Verb("list-blocks"),
    },
    Row {
        person: "Notice a command ending, a pane exiting, a request answered",
        actions: &[],
        agent: Agent::Verb("watch"),
    },
    Row {
        person: "Read what a command printed",
        actions: &[],
        agent: Agent::Refused(
            "What a command printed is withheld from every reader outside, by the owner's \
             decision of 2026-12-10.",
        ),
    },
    Row {
        person: "Read the screen",
        actions: &["terminal.selectAll"],
        agent: Agent::Verb("read-screen (once the person attaches the pane)"),
    },
    Row {
        person: "See some text come on the screen",
        actions: &[],
        agent: Agent::Verb("wait-text (once the person attaches the pane)"),
    },
    Row {
        person: "Search the scrollback",
        actions: &["search.open", "search.next", "search.prev", "scrollback.vi"],
        agent: Agent::Refused(SCROLLBACK),
    },
    Row {
        person: "Search Blocks and files everywhere",
        actions: &["search.everywhere"],
        agent: Agent::Refused(
            "tervin ctl has no search verb. An agent running tervin mcp can search file and \
             note text through its knowledge tool, which is off until the person turns it on.",
        ),
    },
    Row {
        person: "Paste from the paste history",
        actions: &["paste.history"],
        agent: Agent::Refused(
            "The paste history is what the person copied, and nothing they did not attach is \
             handed outside. An agent types its own text with send-text.",
        ),
    },
    Row {
        person: "Open a tab",
        actions: &["terminal.new", "tab.new"],
        agent: Agent::Verb("open-tab"),
    },
    Row {
        person: "Open a tab in a new Git worktree",
        actions: &["tab.worktree"],
        agent: Agent::Refused(
            "It makes a branch and a folder after the person has read both. An agent in a pane has \
             git worktree add, which Tervin Rules sees.",
        ),
    },
    Row {
        person: "Open a window",
        actions: &["window.new"],
        agent: Agent::Refused(
            "Windows are the person's to arrange; open-tab gives an agent a new shell in the \
             window that is open.",
        ),
    },
    Row {
        person: "Split a pane, or open one beside another",
        actions: &[
            "pane.new",
            "pane.split.right",
            "pane.split.down",
            "pane.duplicate",
        ],
        agent: Agent::Verb("split-pane (only beside its own pane)"),
    },
    Row {
        person: "Resize, zoom, swap, move, float or dock panes and tabs",
        actions: &[
            "pane.zoom",
            "pane.resize.left",
            "pane.resize.right",
            "pane.resize.up",
            "pane.resize.down",
            "pane.equalize",
            "pane.swap",
            "pane.move.left",
            "pane.move.right",
            "pane.move.up",
            "pane.move.down",
            "pane.detach",
            "pane.float",
            "pane.dock.left",
            "pane.dock.right",
            "pane.dock.bottom",
            "pane.tab.new",
            "pane.tab.join",
            "pane.tab.leave",
            "pane.window",
            "tab.window",
            "tab.move.prev",
            "tab.move.next",
        ],
        agent: Agent::Refused(LAYOUT),
    },
    Row {
        person: "Focus a pane",
        actions: &[
            "pane.focus.next",
            "pane.focus.prev",
            "pane.focus.left",
            "pane.focus.right",
            "pane.focus.up",
            "pane.focus.down",
            "pane.focus.waiting",
            "pane.focus.beside",
        ],
        agent: Agent::Verb("focus-pane"),
    },
    Row {
        person: "Focus a tab",
        actions: &[
            "tab.next",
            "tab.prev",
            "tab.goto",
            "tab.cycle.next",
            "tab.cycle.prev",
        ],
        agent: Agent::Verb("focus-tab"),
    },
    Row {
        person: "See the open windows, and which panes are in each",
        actions: &[],
        agent: Agent::Verb("list-windows"),
    },
    Row {
        person: "Bring another window forward",
        actions: &[],
        agent: Agent::Verb("focus-window (not while the person is typing)"),
    },
    Row {
        person: "Read a setting",
        actions: &[],
        agent: Agent::Verb("get-setting (only what settings.toml may hold)"),
    },
    Row {
        person: "Change a setting",
        actions: &[],
        agent: Agent::Refused("Settings are the person's to change, in Settings or in settings.toml."),
    },
    Row {
        person: "Make a space, or go to another one",
        actions: &["space.new", "space.next", "space.prev"],
        agent: Agent::Refused(
            "Which space is on screen is the person's, so nothing outside makes one or changes \
             it: focus-pane and focus-tab reach only the space on screen.",
        ),
    },
    Row {
        person: "Close a pane",
        actions: &["pane.close"],
        agent: Agent::Verb("close-pane"),
    },
    Row {
        person: "Close a tab",
        actions: &["tab.close"],
        agent: Agent::Verb("close-tab"),
    },
    Row {
        person: "Rename a pane",
        actions: &[],
        agent: Agent::Verb("rename-pane"),
    },
    Row {
        person: "Rename a tab",
        actions: &[],
        agent: Agent::Verb("rename-tab"),
    },
    Row {
        person: "Put a tab in a group",
        actions: &[],
        agent: Agent::Verb("group-tab"),
    },
    Row {
        person: "Collapse a tab group",
        actions: &[],
        agent: Agent::Verb("collapse-group"),
    },
    Row {
        person: "Expand a tab group",
        actions: &[],
        agent: Agent::Verb("expand-group"),
    },
    Row {
        person: "Raise a notice on a pane",
        actions: &[],
        agent: Agent::Verb("notify"),
    },
    Row {
        person: "See a sidecar status, badge, row, form or finding",
        actions: &[],
        agent: Agent::Verb("contribute <json> (sidecars only)"),
    },
    Row {
        person: "Answer a sidecar form",
        actions: &[],
        agent: Agent::Verb("read-form <form-id> (only the sidecar that asked)"),
    },
    Row {
        person: "Read a program's status on its pane's header",
        actions: &[],
        agent: Agent::Verb("set-status"),
    },
    Row {
        person: "Start an agent on a task",
        actions: &[],
        agent: Agent::Verb("launch-task"),
    },
    Row {
        person: "Write to an agent Tervin started",
        actions: &[],
        agent: Agent::Verb("message-agent (the person sends it)"),
    },
    Row {
        person: "See every agent and what each waits on",
        actions: &[],
        agent: Agent::Verb("list-agents (only the person's assistant)"),
    },
    Row {
        person: "Open a pane beside any other",
        actions: &[],
        agent: Agent::Verb("propose-split (only the person's assistant; the person decides)"),
    },
    Row {
        person: "Stop an agent's turn",
        actions: &[],
        agent: Agent::Verb("propose-stop (only the person's assistant; the person decides)"),
    },
    Row {
        person: "Click, type and read in a preview",
        actions: &[],
        agent: Agent::Verb("browser-act"),
    },
    Row {
        person: "Show an agent a preview it does not drive",
        actions: &[],
        agent: Agent::Verb("browser-read"),
    },
    Row {
        person: "Send what is typed to every pane in the tab",
        actions: &["input.broadcast"],
        agent: Agent::Refused(
            "Broadcast is one consent for many panes. send-text reaches one pane per request, \
             each gated, so an agent sends to each pane it means.",
        ),
    },
    Row {
        person: "Clear the scrollback",
        actions: &["terminal.clear"],
        agent: Agent::Refused(
            "Clearing erases what the person may be reading. `clear` sent with send-text \
             --submit clears the screen through the shell, as any command does.",
        ),
    },
    Row {
        person: "Undo or redo a split, a move, a resize or a close",
        actions: &["pane.undo", "pane.redo"],
        agent: Agent::Refused(
            "The history is of what the person did to their panes, and stepping it moves what \
             they are reading. An agent asks to close a pane it made with close-pane.",
        ),
    },
    Row {
        person: "Reopen a closed tab or pane",
        actions: &["tab.reopen"],
        agent: Agent::Refused(
            "Reopening brings back what the person closed, in their window. open-tab gives an \
             agent a new shell of its own.",
        ),
    },
    Row {
        person: "Label the links, paths and hashes on screen",
        actions: &["terminal.hints"],
        agent: Agent::Refused(
            "Hints read what is on the screen, which is served only when the person attaches \
             the pane. list-blocks and read-block give each command's facts.",
        ),
    },
    Row {
        person: "Write a command in the text field, or on the shell's line",
        actions: &["terminal.commandField"],
        agent: Agent::Refused(
            "The field is the person's own line: nothing an agent has can read or fill it. \
             send-text and run-command are the way to a pane.",
        ),
    },
    Row {
        person: "Change the font size",
        actions: &["terminal.zoomIn", "terminal.zoomOut", "terminal.zoomReset"],
        agent: Agent::Refused("The font size is the person's display setting."),
    },
    Row {
        person: "Copy the selection with its lines joined",
        actions: &["terminal.copyJoined"],
        agent: Agent::Refused(
            "The selection and the clipboard are the person's. read-screen gives the text of a \
             pane the person attached.",
        ),
    },
    Row {
        person: "Show a covered value on screen",
        actions: &["terminal.showCovered"],
        agent: Agent::Refused(
            "The cover is over what the person's screen draws. read-screen gives the text of a \
             pane the person attached as the program printed it.",
        ),
    },
    Row {
        person: "Turn mouse reporting off for a pane",
        actions: &["terminal.mouse"],
        agent: Agent::Refused("Which program hears the person's mouse is the person's choice."),
    },
    Row {
        person: "Approve a held request",
        // A press on the card; no chord approves (spec 048 T047, #175).
        actions: &[],
        agent: Agent::Refused(
            "Only the window grants, by the owner's decision of 2026-11-07. answer takes deny, \
             and a submitted command that needs approval is put to the person.",
        ),
    },
    Row {
        person: "Refuse a held request",
        actions: &["approval.deny"],
        agent: Agent::Verb("answer <request-id> deny"),
    },
];

/// The keymap actions that count as something a person does in a pane: every action under
/// these prefixes, and the one approval chord.
#[cfg(test)]
const PANE_PREFIXES: [&str; 13] = [
    "pane.",
    "space.",
    "tab.",
    "window.",
    "terminal.",
    "block.",
    "search.",
    "commands.",
    "directory.",
    "paste.",
    "completion.",
    "input.",
    "scrollback.",
];

impl Agent {
    fn cell(&self) -> String {
        match self {
            Agent::Verb(verb) => format!("`tervin ctl {verb}`"),
            Agent::InProgress(issue) => format!("in progress (#{issue})"),
            Agent::Refused(reason) => format!("refused: {reason}"),
        }
    }
}

/// The table as `capabilities` serves it.
pub fn rows() -> Value {
    PARITY
        .iter()
        .map(|row| {
            let agent = match row.agent {
                Agent::Verb(verb) => json!({ "verb": verb }),
                Agent::InProgress(issue) => json!({ "in_progress": issue }),
                Agent::Refused(reason) => json!({ "refused": reason }),
            };
            json!({ "person": row.person, "agent": agent })
        })
        .collect()
}

/// The table as `docs/AGENT-GUIDE.md` carries it.
pub fn markdown() -> String {
    let mut out = String::from("| A person in a pane | An agent outside |\n| --- | --- |\n");
    for row in PARITY {
        out.push_str(&format!("| {} | {} |\n", row.person, row.agent.cell()));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEYMAP: &str = include_str!("../../../../ui/src/lib/keymap.ts");
    const GUIDE: &str = include_str!("../../../../docs/AGENT-GUIDE.md");

    /// Every `id: "…"` the keymap declares.
    fn keymap_ids() -> Vec<&'static str> {
        KEYMAP
            .split("id: \"")
            .skip(1)
            .filter_map(|rest| rest.split('"').next())
            .collect()
    }

    fn in_pane(id: &str) -> bool {
        id.starts_with("approval.") || PANE_PREFIXES.iter().any(|p| id.starts_with(p))
    }

    #[test]
    fn every_row_names_a_verb_that_exists_or_a_reason_or_the_issue_building_it() {
        let verbs: Vec<&str> = crate::cli::CTL.verbs.iter().map(|v| v.verb).collect();
        for row in PARITY {
            match row.agent {
                Agent::Verb(verb) => {
                    for named in verb.split(", then ") {
                        let word = named.split(' ').next().unwrap_or_default();
                        assert!(
                            verbs.contains(&word),
                            "`{}` names `{word}`, which tervin ctl does not answer",
                            row.person
                        );
                    }
                }
                Agent::Refused(reason) => assert!(
                    reason.trim().len() > 20 && reason.ends_with('.'),
                    "`{}` is refused without a reason a reader can act on",
                    row.person
                ),
                // Accepted as it stands: the verbs are being built on feat-agent-verbs, and
                // the row becomes a Verb when they land.
                Agent::InProgress(issue) => assert!(issue > 0),
            }
        }
    }

    #[test]
    fn every_pane_action_a_person_has_is_in_exactly_one_row() {
        let ids = keymap_ids();
        assert!(
            ids.contains(&"pane.split.right"),
            "the keymap is no longer read"
        );
        for id in ids.iter().copied().filter(|id| in_pane(id)) {
            let rows = PARITY.iter().filter(|r| r.actions.contains(&id)).count();
            assert_eq!(
                rows, 1,
                "`{id}` is something a person does in a pane and is in {rows} parity rows; \
                 add it to the row that says what an agent does instead"
            );
        }
        for row in PARITY {
            for action in row.actions {
                assert!(
                    ids.contains(action),
                    "`{}` names `{action}`, which the keymap no longer has",
                    row.person
                );
            }
        }
    }

    #[test]
    fn the_agent_guide_carries_the_table_exactly() {
        let start = "<!-- parity:start -->\n";
        let from = GUIDE.find(start).expect("the guide has no parity table") + start.len();
        let to = GUIDE[from..]
            .find("<!-- parity:end -->")
            .expect("the parity table is not closed")
            + from;
        assert_eq!(
            &GUIDE[from..to],
            markdown(),
            "docs/AGENT-GUIDE.md's table differs from ctl/parity.rs"
        );
    }
}
