//! The text field at a pane's foot (#1032), from the host's side: what it is asked and what it does
//! with a line, against a real zsh and bash on a real terminal. Here for [`injected`], and because
//! one of the claims is about what `tervin ctl` cannot do.

use super::*;
use tervin_app::ctl::command_line::{could, give, Never, Refused, Said};

/// What the store has for the newest card of `pane`: the command, and whether an agent ran it.
fn newest(ws: &Workspace, pane: &PaneId) -> (String, bool) {
    let deadline = Instant::now() + TIMEOUT;
    loop {
        let filter = block_engine::BlockFilter {
            pane_id: Some(pane.clone()),
            ..Default::default()
        };
        let blocks = ws.state.store.query_blocks(&filter).unwrap();
        if let Some(block) = blocks.first() {
            let agent = ws.state.store.an_agent_ran(&block.id).unwrap();
            return (block.command.clone(), agent);
        }
        assert!(Instant::now() < deadline, "no card");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// T001. bash reads each line as a command of its own, with a prompt and history expansion
/// between them, so there several are refused and nothing of them runs.
#[test]
fn a_text_of_several_lines_runs_once_and_exactly_as_written() {
    let _lock = one_at_a_time();
    let text = "printf '%s|' 'a\nb' \"q  x\" !! é漢\n  ll x\nif true; then\n\t\
                echo 'TWI'CE >> ~/runs  \nfi # done ";
    for (program, rc) in [
        (
            "zsh",
            "setopt interactivecomments; bindkey -e; alias ll='echo ALI''ASED'",
        ),
        // Return bound to another thing, and a terminal set otherwise before zsh sets it.
        (
            "zsh",
            "setopt interactivecomments; bindkey -v; bindkey '^M' self-insert; bindkey '^J' \
             self-insert; alias ll='echo ALI''ASED'; stty -icrnl",
        ),
        ("bash", "alias ll='echo ALI''ASED'"),
    ] {
        let at = format!("{program}, {rc:?}");
        let ws = Workspace::open();
        let Some((pane, output)) = injected(&ws, program, rc) else {
            continue;
        };
        at_its_prompt(&ws, &output, &at);
        assert_eq!(could(&ws.state, &pane), Said::Ready, "{at}");
        let said = give(&ws.state, &pane, text);
        if program == "bash" {
            assert_eq!(said, Said::Refused(Refused::Lines), "{at}");
            std::thread::sleep(GRACE);
            assert!(!snapshot(&output).contains("ALIASED"), "{at}: it ran");
            // Nothing was pressed there either, so it still takes a line.
            assert_eq!(could(&ws.state, &pane), Said::Ready, "{at}");
            continue;
        }
        assert_eq!(said, Said::Ran, "{at}: {}", snapshot(&output));
        wait_for_output(&output, "a\r\nb|q  x|!!|é漢|ALIASED x\r\n");
        at_its_prompt(&ws, &output, &at);
        let runs = std::fs::read_to_string(ws.home().join("runs")).unwrap();
        assert_eq!(runs, "TWICE\n", "{at}");
        // One card, of exactly that text, and it is the person's.
        assert_eq!(newest(&ws, &pane), (text.to_string(), false), "{at}");
    }
}

/// T001. As one entry, and out of it where the person's settings say so of a blank in front.
#[test]
fn a_line_from_the_field_is_in_the_shells_own_history() {
    let _lock = one_at_a_time();
    for (program, rc, lines) in [
        (
            "zsh",
            "setopt histignorespace",
            vec!["echo 'IN'-HIST  !! ", "echo 'one\ntwo'"],
        ),
        (
            "bash",
            "HISTCONTROL=ignorespace",
            vec!["echo 'IN'-HIST  !! "],
        ),
    ] {
        let ws = Workspace::open();
        let Some((pane, output)) = injected(&ws, program, rc) else {
            continue;
        };
        at_its_prompt(&ws, &output, program);
        let hidden = " echo 'OUT'-OF-IT";
        let list = "fc -ln 1 > ~/kept";
        for line in lines.iter().copied().chain([hidden, list]) {
            let said = give(&ws.state, &pane, line);
            assert_eq!(said, Said::Ran, "{program}, {line}: {}", snapshot(&output));
            at_its_prompt(&ws, &output, program);
        }
        let kept = std::fs::read_to_string(ws.home().join("kept")).unwrap();
        for line in lines {
            // zsh lists a line break in an entry as `\n`.
            let line = line.replace('\n', "\\n");
            assert_eq!(kept.matches(&line).count(), 1, "{program}: {kept}");
        }
        assert!(!kept.contains("OUT"), "{program}: {kept}");
    }
}

/// What cannot arrive as it was written is refused before anything is sent.
#[test]
fn a_text_that_cannot_be_sent_exactly_is_refused_and_not_repaired() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    // A widget that has the terminal give a Return as a Return while zsh reads.
    let rc = "zle-line-init() { stty -icrnl -inlcr < $TTY }; zle -N zle-line-init";
    let Some((pane, output)) = injected(&ws, "zsh", rc) else {
        return;
    };
    at_its_prompt(&ws, &output, "zsh");
    for (text, why) in [
        ("echo 'A'-B\necho 'A'-B", Refused::LineBreaks),
        ("echo 'A'-B\r", Refused::Control),
        ("echo 'A'-B\u{1e}", Refused::Control),
        ("echo 'A'-B\u{1b}[A", Refused::Control),
        ("echo 'A'-B\u{9b}A", Refused::Control),
    ] {
        assert_eq!(give(&ws.state, &pane, text), Said::Refused(why), "{text:?}");
    }
    let long = format!("echo 'A'-B {}", "x ".repeat(20_000));
    let said = give(&ws.state, &pane, &long);
    assert_eq!(said, Said::Refused(Refused::TooLong));
    std::thread::sleep(GRACE);
    assert!(!snapshot(&output).contains("A-B"), "{}", snapshot(&output));
    // One line needs none of that.
    assert_eq!(give(&ws.state, &pane, "echo 'A'-B"), Said::Ran);
    wait_for_output(&output, "A-B\r\n");
}

/// The key can go after the prompt said it was there. Each line would then be a Return at the prompt.
#[test]
fn lines_are_not_sent_to_a_zsh_whose_key_went_after_its_prompt() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let rc = "zle-line-init() { bindkey '^[[7374~' beep }; zle -N zle-line-init";
    let Some((pane, output)) = injected(&ws, "zsh", rc) else {
        return;
    };
    at_its_prompt(&ws, &output, rc);
    let said = give(&ws.state, &pane, "echo 'A'-1\necho 'A'-2\necho 'A'-3");
    assert_eq!(said, Said::Refused(Refused::NotEmptied));
    // And what was asked with is not left on the line for the person's own command to join.
    ws.state.pane_write(&pane, b"echo 'MY'-OWN\r").unwrap();
    wait_for_output(&output, "\r\nMY-OWN\r\n");
    assert!(!snapshot(&output).contains("A-"), "{}", snapshot(&output));
}

/// FR-004. From the keys that empty the line to the shell's answer, nothing else arrives.
#[test]
fn nothing_else_reaches_the_pane_while_its_shell_takes_a_line() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let mut client = ws.serve();
    // Long enough to write in the middle of, and short enough to be answered for.
    let rc = "zle-line-finish() { sleep 1 }; zle -N zle-line-finish";
    let Some((pane, output)) = injected(&ws, "zsh", rc) else {
        return;
    };
    at_its_prompt(&ws, &output, rc);
    let (state, at) = (Arc::clone(&ws.state), pane.clone());
    let giving = std::thread::spawn(move || give(&state, &at, "read x; echo \"got[$x]\""));
    std::thread::sleep(Duration::from_millis(500));
    // An agent's fill is refused, and says so.
    let reply = client.call(json!({
        "verb": "send-text", "pane_id": pane.as_str(), "text": "echo later",
    }));
    assert_eq!(reply["ok"], json!(false), "{reply}");
    // What the window writes, an answer to a program's question for one, goes on after it.
    ws.state.pane_write(&pane, b"kept\r").unwrap();
    assert_eq!(giving.join().unwrap(), Said::Ran);
    wait_for_output(&output, "got[kept]");
    assert!(
        !snapshot(&output).contains("later"),
        "{}",
        snapshot(&output)
    );
}

/// T003. Not said to have run, and not sent a second time by a second press while it is open.
#[test]
fn a_line_the_shell_did_not_answer_for_is_never_said_to_have_run() {
    let _lock = one_at_a_time();
    let line = "echo 'ONE'-RUN";
    let ws = Workspace::open();
    let slow = "zle-line-finish() { sleep 4 }; zle -N zle-line-finish";
    let Some((pane, output)) = injected(&ws, "zsh", slow) else {
        return;
    };
    at_its_prompt(&ws, &output, "slow");
    assert_eq!(give(&ws.state, &pane, line), Said::Unknown);
    assert_eq!(could(&ws.state, &pane), Said::NotNow);
    let again = give(&ws.state, &pane, line);
    assert_eq!(again, Said::Refused(Refused::NotNow));
    wait_for_output(&output, "ONE-RUN\r\n");
    std::thread::sleep(GRACE);
    assert_eq!(snapshot(&output).matches("ONE-RUN\r\n").count(), 1);

    // One that a widget of theirs made another line ran nothing, and is not said to have.
    let ws = Workspace::open();
    let changed = "zle-line-finish() { BUFFER=\"echo 'JOIN'-CHANGED\" }; zle -N zle-line-finish";
    let Some((pane, output)) = injected(&ws, "zsh", changed) else {
        return;
    };
    at_its_prompt(&ws, &output, "changed");
    let said = give(&ws.state, &pane, line);
    assert_eq!(said, Said::Refused(Refused::Changed));
    at_its_prompt(&ws, &output, "changed");
    let seen = snapshot(&output);
    assert!(
        !seen.contains("ONE-RUN") && !seen.contains("JOIN-CHANGED"),
        "{seen}"
    );
}

/// T002, the host's half: any doubt is a no, and a line sent all the same is refused whole.
#[test]
fn a_pane_that_is_not_at_a_fresh_prompt_takes_no_line_from_the_field() {
    let _lock = one_at_a_time();
    let line = "echo 'NEVER'-RUN";
    for program in ["zsh", "bash"] {
        let ws = Workspace::open();
        let Some((pane, output)) = injected(&ws, program, "") else {
            continue;
        };
        at_its_prompt(&ws, &output, program);
        for (typed, seen, ends) in [
            // A program that reads lines, one that hides what it reads, one that reads keys.
            ("cat\r", None, "\x03"),
            (
                "printf 'ask%s' ing; read -s x\r",
                Some("asking"),
                "secret\r",
            ),
            ("printf 'pag%s' ing; seq 200 | less\r", Some("paging"), "q"),
            // A half line, whose rest the shell waits for.
            ("echo 'half\r", None, "\x03"),
        ] {
            ws.state.pane_write(&pane, typed.as_bytes()).unwrap();
            if let Some(seen) = seen {
                wait_for_output(&output, seen);
            }
            std::thread::sleep(GRACE);
            let at = format!("{program}, {typed:?}");
            assert_eq!(could(&ws.state, &pane), Said::NotNow, "{at}");
            let said = give(&ws.state, &pane, line);
            assert_eq!(said, Said::Refused(Refused::NotNow), "{at}");
            ws.state.pane_write(&pane, ends.as_bytes()).unwrap();
            at_its_prompt(&ws, &output, &at);
            assert_eq!(could(&ws.state, &pane), Said::Ready, "{at}: after it");
        }
        assert!(!snapshot(&output).contains("NEVER-RUN"), "{program}");
        // A program that started and that the marks do not tell of yet: the kernel knows.
        ws.state.set_secure_input(&pane, true);
        assert_eq!(could(&ws.state, &pane), Said::NotNow, "{program}");
    }

    let ws = Workspace::open();
    let taken = "bindkey '^[[7374~' beep";
    if let Some((pane, output)) = injected(&ws, "zsh", taken) {
        at_its_prompt(&ws, &output, taken);
        assert_eq!(could(&ws.state, &pane), Said::Never(Never::KeyTaken));
        assert_eq!(give(&ws.state, &pane, line), Said::Never(Never::KeyTaken));
    }
    // A shell that says nothing of itself.
    let (silent, _) = ws.open_silent_shell();
    assert_eq!(could(&ws.state, &silent), Said::Never(Never::OtherShell));
}

/// T003. The socket has no word for the field, and what went through it is written down nowhere as a
/// tool's: no audit row, and a card that names nobody but the person.
#[test]
fn no_agent_can_read_or_send_the_field() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let mut client = ws.serve();
    let Some((pane, output)) = injected(&ws, "zsh", "") else {
        return;
    };
    at_its_prompt(&ws, &output, "zsh");
    for verb in [
        "command-line",
        "command_line",
        "command-field",
        "read-field",
    ] {
        let reply = client.call(json!({
            "verb": verb, "pane_id": pane.as_str(), "text": "echo 'BY'-AGENT",
        }));
        assert_eq!(reply["ok"], json!(false), "{verb}: {reply}");
    }
    let line = "echo 'BY'-HAND";
    assert_eq!(give(&ws.state, &pane, line), Said::Ran);
    wait_for_output(&output, "BY-HAND\r\n");
    assert_eq!(newest(&ws, &pane), (line.to_string(), false));
    let audit = format!("{:?}", ws.state.store.recent_audit(100).unwrap());
    assert!(!audit.contains("'BY'-HAND"), "{audit}");
    assert!(!snapshot(&output).contains("BY-AGENT"));
}
