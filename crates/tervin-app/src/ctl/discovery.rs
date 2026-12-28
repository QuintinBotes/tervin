//! How an agent in a pane finds the control surface (#560).
//!
//! An agent started in a Tervin pane had no way to learn that `tervin ctl` exists: the binary
//! is not on PATH in a source build, and nothing in the pane named the socket. Two things fix
//! that. Every pane is started with [`BIN_VAR`] and [`SOCKET_VAR`] beside `TERVIN_PANE`, so
//! `$TERVIN_BIN ctl capabilities` works from any shell or agent in it; and `capabilities`
//! answers what can be done and what is off, from the same table the manual page is rendered
//! from, so a verb added to `tervin ctl` is listed without anyone editing this file.
//!
//! The socket is named whether or not external control is on. A pane opened before the switch
//! is turned on would otherwise never learn it, and `capabilities` is what says it is off.

use serde_json::{json, Value};

/// This pane's id, as `list-panes` prints it. Also set by the PTY layer; see [`pane_env`].
pub const PANE_VAR: &str = "TERVIN_PANE";
/// The `tervin` binary that started the pane.
pub const BIN_VAR: &str = "TERVIN_BIN";
/// Where `ctl.sock` is served while external control is on.
pub const SOCKET_VAR: &str = "TERVIN_CTL_SOCKET";

/// The page written for an agent, named in every `capabilities` answer.
pub const GUIDE: &str = "docs/AGENT-GUIDE.md";

/// The version of what `tervin ctl` and `tervin mcp` answer, for a script to check before it
/// reads a field (#912).
///
/// It moves when an answer loses or retypes a field, and `docs/AGENT-GUIDE.md` lists what else
/// moves it; a field, verb or tool that is added does not. `tests/fixtures/contract-<n>.json`
/// records the fields of each version, and only the current one is served.
pub const CONTRACT: u32 = 1;

/// What every pane is started with, for an agent in it to find the surface.
///
/// The binary is left out when this process cannot name its own executable, rather than
/// guessed at: a wrong path would fail in the agent with nothing saying why.
///
/// `TERVIN_PANE` is written again here, after a profile's own pairs, because the guide tells
/// an agent to send to it: a profile naming another pane's id would aim the agent there.
pub fn pane_env(pane_id: &str) -> Vec<(String, String)> {
    let mut env = vec![
        (PANE_VAR.to_string(), pane_id.to_string()),
        (
            SOCKET_VAR.to_string(),
            super::socket_path().display().to_string(),
        ),
    ];
    if let Ok(exe) = std::env::current_exe() {
        env.push((BIN_VAR.to_string(), exe.display().to_string()));
    }
    env
}

/// What is narrower than a verb's name suggests, and why. Each is in force whenever the verb
/// is answered; the switch that turns the whole surface off is [`report`]'s `serving`.
const LIMITS: &[(&str, &str)] = &[
    (
        "send-text",
        "Refused whole in a pane reading input it does not echo, such as a password prompt.",
    ),
    (
        "send-text",
        "--submit passes Tervin Rules as an external tool; a command that needs an approval \
         is put to the person, and only the window grants it.",
    ),
    (
        "run-command",
        "A word of the command line, not of the socket: it sends send-text with submit, then \
         wait-block, and both of their limits hold. A program speaking the socket sends the two.",
    ),
    (
        "read-block",
        "What a command printed is never served, by the owner's decision of 2026-12-10.",
    ),
    (
        "list-blocks",
        "What a command printed is never served, by the owner's decision of 2026-12-10.",
    ),
    (
        "read-screen",
        "Only after the person attaches the pane from its menu: one attach serves one read or \
         one wait-text, \
         within five minutes, and never the scrollback. Refused in a pane reading a password.",
    ),
    (
        "wait-text",
        "Spends the same attach as read-screen and answers only whether a line matched. At most \
         300 seconds and never past five minutes from the attach; ended by the person taking the \
         screen back, by a password prompt, and with the pane. A pattern is at most 256 \
         characters. It shares wait-block's sixteen places.",
    ),
    (
        "try-command",
        "Answers as send-text --submit would be decided, with nothing sent, held or recorded; \
         a grant the person gives later, or a rule added later, can change the answer.",
    ),
    (
        "read-thread",
        "Prompt text and agent replies are withheld unless the person widens them; \
         disclosure says which are.",
    ),
    ("open-tab", "Only inside the open project or your home."),
    (
        "split-pane",
        "Only beside the pane you were started in, which Tervin reads from your process and not \
         from an id; refused from tmux, from a sidecar and in the quick terminal. The folder \
         meets open-tab's rule. At most four such panes open at once, counting those a pane you \
         made made. The window refuses it in a tab that follows a tmux session, and says so to \
         the person: the reply says it was handed over, never that it opened.",
    ),
    (
        "answer",
        "Only deny is taken: a grant from outside is off, by the owner's decision of \
         2026-11-07; the person grants in the window.",
    ),
    (
        "wait-block",
        "Waits at most 600 seconds, and at most sixteen waits are answered at once.",
    ),
    (
        "wait-thread",
        "Waits at most 600 seconds, and shares wait-block's sixteen places. Only a Thread this \
         run of Tervin launched or sees in a pane; not_reported names what its agent does not ordinarily say.",
    ),
    (
        "watch",
        "At most eight watchers at once. The connection takes nothing after the request: \
         closing your side, or sending more, ends the watch.",
    ),
    (
        "watch",
        "Facts only: which request, Block or pane, and how it ended; never what was printed.",
    ),
    (
        "send-key",
        "Only the named keys it lists, at most 32 at once. enter and ctrl-d are put to the \
         person; at a pane reading a password only ctrl-c and ctrl-z are sent.",
    ),
    (
        "focus-window",
        "Among Tervin's windows only: it never comes in front of another application. While the \
         person is typing, which is any key in the last three seconds, it waits four seconds for \
         them to stop and is then refused; ask again. Not the quick terminal's pane.",
    ),
    (
        "list-settings",
        "Only what settings.toml may hold. set: false says nothing is stored for it; what \
         is in force then, a default or a Ghostty configuration's value, the window knows. The \
         patterns that cover secrets are withheld.",
    ),
    (
        "get-setting",
        "Reads one of list-settings' names. What settings.toml refuses is refused here, with the \
         reason. A chord with nothing stored answers set: false, and so does an action there is not.",
    ),
    (
        "close-pane",
        "Refused, not put to the person, where something runs or Tervin cannot see whether \
         it does, unless a rule the person wrote allows it.",
    ),
    (
        "close-tab",
        "Held to close-pane's rule for every pane in the tab, and refused until the window \
         has said which panes share it.",
    ),
    (
        "notify",
        "Titled with your tool's name in Tervin's frame; a banner only behind the person's \
         switch for program notifications.",
    ),
    (
        "contribute",
        "Only with a live sidecar nonce. Tervin supplies the name and refuses the whole \
         contribution if any field is unknown or over its limit.",
    ),
    (
        "read-form",
        "Only the nonce of the launch that asked for the form can read its answer.",
    ),
    (
        "set-status",
        "One line per pane, cut at 80 characters and drawn under your tool's name; it is \
         not a Thread's status and changes nothing the person decides.",
    ),
    (
        "browser-act",
        "Only from a Thread Tervin launched, by its token, and only in the one preview the \
         person let that Thread use, on the site it was opened on. Typing and an address you \
         give are put to the person every time; a password or one-time-code field is the \
         person's to type in. Replies say what Tervin dispatched, never what the page did, and \
         what the page wrote comes back labelled as the page's.",
    ),
    (
        "browser-read",
        "Only from a Thread Tervin launched, by its token. Each read is put to the person in \
         Tervin and handed over once, only to the Thread that asked, if they attach it and the \
         page still shows the document it was taken from; no rule or ctl verb attaches it. What \
         the page wrote comes back labelled as the page's.",
    ),
    (
        "message-agent",
        "Only from a program in a pane or a Thread Tervin launched, and the person is shown which. It \
         waits for the person's Send and is lost when Tervin closes. Only to a Thread Tervin runs: an \
         agent started in a pane reads its terminal. At most 4,000 characters; four of yours, and \
         eight for one Thread, may wait.",
    ),
    (
        "list-agents",
        "Only the Thread the person made the assistant, by its token, and not while the access mode \
         is the wide one. A question's words are withheld unless the person widens agent replies. A form an MCP server asks the person to fill in is not listed.",
    ),
    (
        "propose-split",
        "Only the person's assistant. Always put to the person, whatever the rules allow; ask \
         request-status what they said. The folder meets open-tab's rule.",
    ),
    (
        "propose-stop",
        "Only the person's assistant, about another Thread that Tervin runs and sees in a turn. Always put to the \
         person. It interrupts a turn and never ends a Thread or answers what one asks.",
    ),
    (
        "agent-team",
        "For Claude Code's agent teams, and refused unless the person switched that on in \
         Settings, Bridge.",
    ),
    (
        "launch-task",
        "Only where a rule the person wrote with match: control allows launch-task <task>, \
         in the open project; never put to the person. The launch is the Launch dialog's with \
         every field at its default, and its Run names your tool.",
    ),
];

/// The `capabilities` answer: every `tervin ctl` verb, whether it is answered now and why
/// not, what each one leaves out, and the parity table.
///
/// `serving` is whether a running Tervin is answering on the socket. The server always says
/// yes; the client says no when nothing answered, so the same table reaches an agent in both
/// cases with the reason beside every verb.
pub fn report(serving: bool) -> Value {
    let verbs: Vec<Value> = crate::cli::CTL
        .verbs
        .iter()
        .map(|verb| {
            let limits: Vec<&str> = LIMITS
                .iter()
                .filter(|(name, _)| *name == verb.verb)
                .map(|(_, limit)| *limit)
                .collect();
            let mut row = json!({
                "verb": verb.verb,
                "usage": format!(
                    "tervin {} {}{}",
                    crate::cli::WORD_CTL,
                    verb.verb,
                    crate::cli::verb_suffix(verb)
                ),
                "does": verb.sentence,
                "on": serving,
                "limits": limits,
            });
            if !serving {
                row["off_because"] = json!(super::NOT_SERVING);
            }
            row
        })
        .collect();
    json!({
        "ok": serving,
        "serving": serving,
        "contract": CONTRACT,
        "socket": super::socket_path().display().to_string(),
        "binary": std::env::current_exe().ok().map(|p| p.display().to_string()),
        "pane_env": { "pane": PANE_VAR, "binary": BIN_VAR, "socket": SOCKET_VAR },
        "verbs": verbs,
        "parity": super::parity::rows(),
        "mcp": mcp(),
        "guide": GUIDE,
    })
}

/// The MCP servers a person configured for agents, as `mcp.json` holds them now, so an
/// agent sees what the person sees in the file without a value that could be a secret.
fn mcp() -> Value {
    let path = agent_runtime::McpConfig::path();
    let (config, error) = agent_runtime::McpConfig::load();
    json!({
        "path": tervin_core::paths::abbreviate(&path),
        "passed_to": "agents that speak the Agent Client Protocol, as each session starts",
        "servers": config.describe(),
        "error": error,
    })
}

/// `tervin ctl capabilities` with nothing serving: the table, every verb off, and why.
///
/// On stdout, beside the reason `connect` put on stderr, because the answer an agent needs
/// most is what it would have and how to get it, and that is exactly the case nothing serves.
pub(super) fn not_serving() -> i32 {
    println!("{}", report(false));
    crate::cli::EXIT_NOT_RUNNING
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_limit_names_a_verb_tervin_ctl_answers() {
        let verbs: Vec<&str> = crate::cli::CTL.verbs.iter().map(|v| v.verb).collect();
        for (verb, _) in LIMITS {
            assert!(
                verbs.contains(verb),
                "a limit names `{verb}`, which is not a verb"
            );
        }
    }

    #[test]
    fn every_verb_is_listed_and_each_says_why_it_is_off_when_nothing_serves() {
        let off = report(false);
        let listed: Vec<&str> = off["verbs"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v["verb"].as_str().unwrap())
            .collect();
        let verbs: Vec<&str> = crate::cli::CTL.verbs.iter().map(|v| v.verb).collect();
        assert_eq!(listed, verbs);
        for verb in off["verbs"].as_array().unwrap() {
            assert_eq!(verb["on"], false, "{verb}");
            assert_eq!(verb["off_because"], super::super::NOT_SERVING, "{verb}");
        }
        let on = report(true);
        assert!(on["verbs"]
            .as_array()
            .unwrap()
            .iter()
            .all(|v| v["on"] == true && v.get("off_because").is_none()));
        let answer = on["verbs"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["verb"] == "answer")
            .unwrap();
        assert!(answer["limits"][0].as_str().unwrap().contains("Only deny"));
        assert_eq!(
            answer["usage"],
            "tervin ctl answer [--key <key>] <request-id> <outcome>"
        );
    }

    #[test]
    fn a_pane_is_told_where_the_socket_is_and_which_binary_to_run() {
        let env = pane_env("pane-7");
        let get = |name: &str| env.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone());
        assert_eq!(
            get(SOCKET_VAR),
            Some(super::super::socket_path().display().to_string())
        );
        assert_eq!(get(PANE_VAR).as_deref(), Some("pane-7"));
        let bin = get(BIN_VAR).expect("the binary was not named");
        assert!(std::path::Path::new(&bin).is_file(), "{bin}");
    }
}
