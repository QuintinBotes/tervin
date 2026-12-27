//! End-to-end PTY tests against a real shell.
//!
//! The unit tests cover the escape-sequence tap in isolation. These cover the
//! thing that isolation cannot: that a real shell starts, that keystrokes written
//! to the PTY reach it, that its output comes back through the coalescing pump,
//! and that shell-integration markers survive the round trip.
//!
//! This is the path a screenshot cannot verify. Seeing a prompt only proves output
//! flows; it says nothing about whether input does.
//!
//! Several of the claims here are written in `harness::claims` rather than in this
//! file, because they are not claims about *this process*: they are claims about a
//! pane, and `tests/daemon_client.rs` makes the same ones about a pane opened
//! through the daemon socket. One copy, two transports.
//!
//! Which ones those are is worth stating, because "the PTY tests pass against the
//! client path" would be false read as *all* of them. Nine claims run twice: a shell
//! that takes input and answers, shell-integration markers, OSC 52, a large burst, the
//! alternate screen, a resize, an exit *status*, a control byte, and Escape into a
//! full-screen program. The last three were moved here from this file and `editors.rs`
//! after a review pointed out that nothing asserted a keystroke or an exit code
//! survived being framed — which are exactly the regressions a wire codec introduces,
//! and neither would show up as missing output.
//!
//! What stays in this file is either specific to the in-process path — the input gate,
//! where a shell's line editor discards what was written a moment too early, and
//! `PtySession`'s own answers about itself — or unverified through the socket and
//! deliberately still so: a bell byte, bracketed paste switched on mid-session, the
//! environment Tervin hands a child, and the pane/agent-session boundary. Those four
//! are about bytes and configuration on a path the nine above already cross, so a
//! second copy of each would cost more than it would catch. If one of them is ever the
//! thing a socket breaks, this paragraph is wrong and the claim moves.

mod harness;

use harness::{only_in_output, plain, run, InProcess, Pane};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::{
    program_status_changes, PrivateMode, ProgramStatus, ProgramStatusChange, ProgressState,
    PtyConfig, PtyEvent, PtySession, ShellSignal,
};
use tervin_core::PaneId;

/// How long to wait for a shell to produce expected output.
///
/// Generous: a login shell sources the user's rc files, which on a real machine
/// can mean version managers and completion frameworks.
const TIMEOUT: Duration = Duration::from_secs(20);

#[test]
fn a_real_shell_receives_input_and_returns_output() {
    harness::claims::a_real_shell_receives_input_and_returns_output(&InProcess);
}

#[test]
fn output_arrives_in_order_across_several_commands() {
    // The coalescer batches reads; batching must never reorder them.
    let lines: Vec<String> = ["one", "two", "three"]
        .iter()
        .map(|w| format!("echo {}\n", only_in_output(w)))
        .collect();
    let refs: Vec<&str> = lines.iter().map(String::as_str).collect();
    let collected = run(&InProcess, "/bin/sh", &[], &refs, |text| {
        text.contains("three")
    });
    let text = collected.plain();
    let one = text.find("one");
    let two = text.find("two");
    let three = text.find("three");
    assert!(
        one.is_some() && two.is_some() && three.is_some(),
        "not all output arrived. Got:\n{text}"
    );
    assert!(
        one < two && two < three,
        "output arrived out of order:\n{text}"
    );
}

/// Whether a shell this file drives is on the machine, and a line saying so if not.
///
/// The testing standard's rule: "Tests that need an absent binary return early rather
/// than failing. A contributor without `vim` installed should not see a red suite."
/// These two tests drive a real `zsh` because the bug they are about is a real line
/// editor calling `tcsetattr` with `TCSAFLUSH` — a stub shell would not reproduce it —
/// and until this existed the harness panicked with "could not open a pty" on any
/// machine without one. A stock Ubuntu container is such a machine, and that is a
/// contributor's laptop as easily as it is CI.
///
/// The skip is announced rather than silent. An absent shell means the claim below went
/// unchecked, and a test that quietly passes without checking anything is the failure
/// this whole file exists to catch, one level up.
fn shell_present(program: &str) -> bool {
    let found = std::process::Command::new("/usr/bin/env")
        .args(["sh", "-c", &format!("command -v {program}")])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);
    if !found {
        eprintln!("no {program} on this machine; the input-gate claims were not exercised");
    }
    found
}

#[test]
fn input_written_the_instant_a_pane_opens_is_not_eaten() {
    if !shell_present("zsh") {
        return;
    }
    // The bug the input gate exists for, and the one a sleep only hid. A shell's
    // line editor calls `tcsetattr` with `TCSAFLUSH` as it starts, which discards
    // input already queued — so writing a moment too early does not arrive late, it
    // does not arrive at all, and the command runs a character short.
    //
    // Tervin writes to panes programmatically as well as on keystrokes, so this is
    // a restored session or an agent-issued command losing its leading byte, not a
    // hypothetical. Written with no delay whatsoever, which is the whole point.
    let marker = only_in_output("tervin-first-byte-intact");
    let collected = run(
        &InProcess,
        "zsh",
        &[],
        &[&format!("echo {marker}\n")],
        |text| text.contains("tervin-first-byte-intact"),
    );
    let text = collected.plain();

    assert!(
        text.contains("tervin-first-byte-intact"),
        "the command never ran:\n{text}"
    );
    // `cho` is the exact signature of the loss, and it is not a failure the shell
    // reports usefully: it is simply a command that does not exist.
    assert!(
        !text.contains("cho tervin-first-byte-intact"),
        "the leading character was eaten before the shell could read it:\n{text}"
    );
}

#[test]
fn a_multi_line_write_before_the_gate_opens_runs_every_line_in_order() {
    if !shell_present("zsh") {
        return;
    }
    // The test above proves one line survives the window the input gate exists for.
    // A paste is the case that window was never asked about: it is a single `write`
    // carrying a whole body, and it is exactly what a restored session or an agent
    // replays into a pane the instant it opens.
    //
    // The gate holds input in one buffer and releases it under the same lock `write`
    // takes, so there is no path by which the first half goes early and the rest goes
    // late. That is the claim; a partial or reordered release would land here as a
    // missing marker or as two markers the wrong way round, which is a failure the
    // shell reports as nothing at all.
    //
    // zsh rather than `/bin/sh`, because ZLE is what makes the window exist: it is
    // the `tcsetattr(TCSAFLUSH)` on line-editor startup that discards queued input.
    let one = only_in_output("paste-gate-one");
    let two = only_in_output("paste-gate-two");
    let three = only_in_output("paste-gate-three");
    let body = format!("echo {one}\necho {two}\necho {three}\n");
    let collected = run(&InProcess, "zsh", &[], &[&body], |text| {
        text.contains("paste-gate-three")
    });
    let text = collected.plain();

    let first = text.find("paste-gate-one");
    let second = text.find("paste-gate-two");
    let third = text.find("paste-gate-three");
    assert!(
        first.is_some() && second.is_some() && third.is_some(),
        "a line of the paste never ran: one={first:?} two={second:?} three={third:?}\n{text}"
    );
    assert!(
        first < second && second < third,
        "the paste ran out of order:\n{text}"
    );
    // The signature of a half-eaten release, and the reason the whole-body case is
    // worth its own test: a body flushed mid-line loses a character at the seam
    // rather than a whole line, so every marker could still be present.
    assert!(
        !text.contains("cho paste-gate-"),
        "part of the paste was written before the line editor was ready:\n{text}"
    );
}

#[test]
fn a_two_line_paste_into_a_shell_without_bracketed_paste_runs_both_commands() {
    // The evidence behind a sentence Tervin shows the user. `pasteNeedsConfirmation`
    // in `ui/src/lib/links.ts` warns that "without bracketed paste the shell runs
    // each one as it arrives" — a claim about a real shell that nothing demonstrated,
    // and a warning is only honest if the thing it warns about happens.
    //
    // One `write` holding both lines, because that is the shape of a paste: the
    // newline is in the middle of the transfer, not between two of them.
    let one = only_in_output("paste-runs-one");
    let two = only_in_output("paste-runs-two");
    let pasted = format!("echo {one}\necho {two}\n");
    let collected = run(&InProcess, "/bin/sh", &[], &[&pasted], |text| {
        text.contains("paste-runs-two")
    });
    let text = collected.plain();

    // Stated rather than assumed. `/bin/sh` is chosen for being the shell that does
    // not turn bracketed paste on, and if that ever stops being true this test would
    // otherwise keep passing while proving something else.
    let bracketed = collected
        .chunks
        .iter()
        .flat_map(|c| c.mode_changes.iter())
        .any(|c| c.mode == PrivateMode::BracketedPaste && c.enabled);
    assert!(
        !bracketed,
        "this shell enabled bracketed paste, so the paste was framed and the \
         hazard under test did not exist"
    );

    let first = text.find("paste-runs-one");
    let second = text.find("paste-runs-two");
    assert!(
        first.is_some() && second.is_some(),
        "a line of an unframed two-line paste did not run: \
         one={first:?} two={second:?}\n{text}"
    );
    assert!(
        first < second,
        "the two lines ran, but not in the pasted order:\n{text}"
    );
}

#[test]
fn a_line_ending_in_ctrl_o_runs_in_a_real_zsh_without_a_return() {
    if !shell_present("zsh") {
        return;
    }
    // The evidence behind `writeToPane`'s refusal of control characters, which lives in
    // `ui/src/components/TerminalPane.tsx` and is held there by
    // `inserting_a_block_command_ending_in_ctrl_o_writes_nothing_and_says_why`, on this
    // same text: a picker refusing a byte is only a safeguard if the byte does something.
    // This is what it does. 0x0F is zsh's accept-line-and-down-history, so a "fill" that
    // ends in it runs, with no `\r` or `\n` anywhere in what was written.
    //
    // `-f` and `bindkey -e` so the keymap is zsh's own emacs one, the default, rather than
    // whatever this machine's rc files or an `EDITOR` naming vi would select. What this
    // does not show is any other keymap or shell; readline's operate-and-get-next is the
    // same byte, and the refusal is by class so that no one keymap has to be measured.
    let fill = "printf 'RAN%s' -BY-CTRL-O-\x0f";
    assert!(
        !fill.contains(['\r', '\n']),
        "the fill carries its own Return"
    );
    let collected = run(
        &InProcess,
        "zsh",
        &["-f", "-i"],
        &["bindkey -e\n", fill],
        |text| plain(text).contains("RAN-BY-CTRL-O-"),
    );
    // The echo of the typed line reads `printf 'RAN%s' -BY-CTRL-O-`; only running it
    // joins the two halves.
    assert!(
        collected.plain().contains("RAN-BY-CTRL-O-"),
        "a line ending in Ctrl-O did not run:\n{}",
        collected.plain()
    );
}

#[test]
fn a_recalled_paste_ending_in_a_carriage_return_runs_in_a_real_zsh() {
    if !shell_present("zsh") {
        return;
    }
    // The evidence behind Paste History's refusal, held in
    // `ui/src/components/pane-oneline.dom.test.tsx` by
    // `a_recalled_paste_holding_a_carriage_return_types_nothing_says_why_and_stays_open` on
    // this same text, the one pane-writes review round 1 recalled. A paste's own gate
    // counts U+000A and nothing else, so this was one line to it, and with bracketed paste
    // off it reached the PTY whole. U+000D is what the Return key sends.
    let recalled = "printf 'RAN%s' -FROM-HISTORY-\r";
    assert!(!recalled.contains('\n'), "the entry carries a line feed");
    let collected = run(
        &InProcess,
        "zsh",
        &["-f", "-i"],
        &["bindkey -e\n", recalled],
        |text| plain(text).contains("RAN-FROM-HISTORY-"),
    );
    assert!(
        collected.plain().contains("RAN-FROM-HISTORY-"),
        "a recalled line ending in a carriage return did not run:\n{}",
        collected.plain()
    );
}

/// The bytes the completion menu wrote before pane-writes review round 1 for one line and
/// one candidate, written to a real zsh after `prefix`, and Return; what the shell printed.
///
/// `en_US.UTF-8` so ZLE counts characters rather than bytes. `None` when this machine's
/// zsh would not take that locale, because the claim below is about a UTF-8 line editor
/// and under `C` the same DELs take bytes of the emoji instead, a different wrong answer.
fn line_after_erases(typed: &str, erases: &str, done: &str) -> Option<String> {
    let collected = run(
        &InProcess,
        "zsh",
        &["-f", "-i"],
        &[
            "bindkey -e\n",
            "export LC_ALL=en_US.UTF-8\n",
            // One character, counted by the shell: the precondition, said in the output.
            "print -r -- WIDTH-${#${:-\u{1F600}}}\n",
            typed,
            erases,
            "\r",
        ],
        |text| plain(text).contains(done),
    );
    let text = collected.plain();
    if !text.contains("WIDTH-1") {
        eprintln!("this zsh did not count an emoji as one character under en_US.UTF-8; not exercised:\n{text}");
        return None;
    }
    Some(text)
}

#[test]
fn two_erases_for_one_emoji_reach_the_space_before_it_in_a_real_zsh() {
    if !shell_present("zsh") {
        return;
    }
    // One of the three reasons the completion menu writes no DEL at all (the round 2 one is
    // `a_completion_suffix_lands_after_the_typed_word_in_a_real_zsh`'s binding), held in
    // `ui/src/components/pane-oneline.dom.test.tsx` by
    // `a_completion_replacing_a_word_after_an_emoji_types_nothing_and_says_why` on the
    // review's line, `echo 😀` completed to `X`. The menu counted the word in UTF-16 units,
    // two for one emoji, and wrote U+007F U+007F U+0058. A line editor erases a character
    // per DEL, so the second one took the space: `echo 😀` became `echoX`. The same here,
    // with `print` so the result can be read: the two halves joined.
    let Some(text) = line_after_erases("print -r -- ER''ASED \u{1F600}", "\x7f\x7fX", "ERASEDX")
    else {
        return;
    };
    assert!(
        text.contains("ERASEDX"),
        "two DELs after an emoji did not reach the space before it:\n{text}"
    );
}

#[test]
fn two_erases_for_a_control_character_drawn_in_two_cells_reach_the_space_before_it_in_a_real_zsh() {
    if !shell_present("zsh") {
        return;
    }
    // Why printable ASCII read off the screen is not the line, and a second reason the
    // completion menu writes no DEL at all: Ctrl-V Ctrl-A puts one U+0001 in ZLE's buffer and draws it as `^A`, two cells. A count
    // taken from the screen is two, and the second DEL takes the space before it. Held in
    // `ui/src/components/pane-oneline.dom.test.tsx` by
    // `a_completion_replacing_a_word_drawn_for_a_control_character_types_nothing_and_says_why`.
    let Some(text) = line_after_erases("print -r -- KE''PT \x16\x01", "\x7f\x7fX", "KEPTX") else {
        return;
    };
    assert!(
        text.contains("^A"),
        "the control character was not drawn as ^A:\n{text}"
    );
    assert!(
        text.contains("KEPTX"),
        "two DELs for the two cells of ^A did not reach the space before it:\n{text}"
    );
}

#[test]
fn a_completion_suffix_lands_after_the_typed_word_in_a_real_zsh() {
    if !shell_present("zsh") {
        return;
    }
    // What the completion menu writes since pane-writes review round 2: the rest of a
    // candidate that extends the typed word, and no DEL, so the line is the typed word with
    // the rest after it. Held in `ui/src/components/pane-oneline.dom.test.tsx` by
    // `a_completion_that_extends_the_word_types_only_the_rest_of_it`, on `git chec` and
    // `checkout`. With the review's binding in place, `bindkey '^?' backward-kill-word`,
    // under which the three DELs the menu used to write for `abc` took `echo` too: what is
    // written now does not depend on what DEL is bound to.
    let collected = run(
        &InProcess,
        "zsh",
        &["-f", "-i"],
        &[
            "bindkey -e\n",
            "bindkey '^?' backward-kill-word\n",
            "print -r -- LAND''ED-chec",
            "kout",
            "\r",
        ],
        |text| plain(text).contains("LANDED-checkout"),
    );
    // The echo of the typed line reads `LAND''ED-checkout`; only running it joins the
    // halves, so this is the line the shell ran and not the one it drew.
    assert!(
        collected.plain().contains("LANDED-checkout"),
        "the rest of the word did not land after what was typed:\n{}",
        collected.plain()
    );
}

#[test]
fn a_tab_sent_on_late_completes_the_word_in_a_real_zsh() {
    if !shell_present("zsh") {
        return;
    }
    // With completions on Tab, a Tab is held for up to a second while Tervin asks, and sent on
    // when there is nothing to draw (`ui/src/terminal/heldtab.ts`, #993). The shell must take it
    // as it would have then: by itself, after a pause, ahead of the Return pressed after it.
    let here = tempfile::tempdir().expect("a directory");
    std::fs::create_dir(here.path().join("only-folder")).expect("a folder in it");
    let enter = format!("cd {}\n", here.path().display());
    let mut pane = Pane::open(&InProcess, "zsh", &["-f", "-i"]);
    pane.send(b"bindkey -e; autoload -Uz compinit; compinit -u -D\n");
    pane.send(enter.as_bytes());
    pane.send(b"print -r -- LAND''ED-$? only-f");
    assert!(
        pane.wait_for(|p| p.plain().contains("only-f")),
        "{}",
        pane.plain()
    );
    std::thread::sleep(std::time::Duration::from_secs(1));
    pane.send(b"\t");
    pane.send(b"\r");
    assert!(
        pane.wait_for(|p| p.plain().contains("LANDED-0 only-folder")),
        "the late Tab did not complete the word before the Return ran it:\n{}",
        pane.plain()
    );
}

/// `typed`, then `fill` exactly as `writeToPane` sends it, the text and nothing else, written
/// to a real zsh under the person's own `binding`, then `after`; and whether zsh had turned
/// bracketed paste on, which is what xterm would have been reporting when the fill was sent.
fn line_after_a_typed_fill(
    binding: &str,
    typed: &str,
    fill: &str,
    after: &str,
    done: &str,
) -> (bool, String) {
    let collected = run(
        &InProcess,
        "zsh",
        &["-f", "-i"],
        &["bindkey -e\n", binding, typed, fill, after],
        |text| plain(text).contains(done),
    );
    (
        collected.saw_mode(PrivateMode::BracketedPaste, true),
        collected.plain(),
    )
}

#[test]
fn a_fill_typed_under_the_persons_own_backward_kill_word_binding_erases_as_that_binding_says_in_a_real_zsh(
) {
    if !shell_present("zsh") {
        return;
    }
    // An observation of the person's configuration, not a claim that Tervin prevents it.
    // Pane-and-file-writes review round 3, finding 1, first input: `echo abc` completed to
    // `abckkX`, whose suffix `kkX` is what the completion menu sends, held in
    // `ui/src/components/pane-oneline.dom.test.tsx` by
    // `a_completion_suffix_sends_exactly_the_validated_text_and_no_esc_whatever_xterms_paste_mode_reports`.
    // Typed under the person's own `bindkey k backward-kill-word`, each `k` erases a word, as
    // it would had they typed it: `abc`, then `ASED`, and `X` lands after `ER''`. No
    // lowercase `k` is typed after the binding but the fill's. The Return is the test reading
    // the line, standing in for the person's.
    let (mode_on, text) = line_after_a_typed_fill(
        "bindkey k backward-kill-word\n",
        "print -r -- ER''ASED abc",
        "kkX",
        "\r",
        "ERX",
    );
    // zsh's default, `zle_bracketed_paste`: xterm was reporting the mode on, and the fill
    // was still the bare text.
    assert!(mode_on, "zsh did not turn bracketed paste on:\n{text}");
    assert!(
        text.contains("ERX"),
        "the typed suffix was not read through the person's binding:\n{text}"
    );
}

#[test]
fn a_fill_typed_under_the_persons_own_accept_line_binding_runs_the_line_as_that_binding_says_in_a_real_zsh(
) {
    if !shell_present("zsh") {
        return;
    }
    // The same finding's second input, and the same kind of observation: `echo abc`
    // completed to `abck`, whose suffix `k` is what the menu sends. Under the person's own
    // `bindkey k accept-line` that `k` runs the line, exactly as their own `k` would; no
    // Return is written here at all. Tervin sent the text and nothing that submits it; what
    // the person bound `k` to is theirs.
    let (mode_on, text) = line_after_a_typed_fill(
        "bindkey k accept-line\n",
        "print -r -- RAN''-abc",
        "k",
        "",
        "RAN-abc",
    );
    assert!(mode_on, "zsh did not turn bracketed paste on:\n{text}");
    assert!(
        text.contains("RAN-abc") && !text.contains("RAN-abck"),
        "the typed `k` was not read through the person's binding:\n{text}"
    );
}

#[test]
fn a_fill_after_a_killed_nested_zsh_arrives_as_typed_text_in_bash_3_2_vi_mode() {
    if !shell_present("zsh") {
        return;
    }
    // Pane-and-file-writes review round 4, finding 1, on its own transition. A nested
    // `zsh -f -i` turns bracketed paste on and is killed with SIGKILL, so nothing turns it
    // off; bash 3.2 gets its prompt back with no bracketed paste of its own, and xterm still
    // reads the mode as on. A fill framed on that reading reached vi-mode Readline as
    // U+001B, which left insert mode, and the `dd` inside the frame deleted the line. What
    // `writeToPane` sends is the text and nothing else, held in
    // `ui/src/components/pane-oneline.dom.test.tsx` by
    // `a_fill_sends_exactly_the_validated_text_and_no_esc_whatever_xterms_paste_mode_reports`;
    // here those bytes arrive as `dd` typed in insert mode. No Return is written: running the
    // line is the person's.
    let mut pane = Pane::open(&InProcess, "/bin/bash", &["--norc", "--noprofile", "-i"]);
    pane.send(b"PS1='B32> '; set -o vi; echo V''ER-${BASH_VERSINFO[0]}.${BASH_VERSINFO[1]}\n");
    assert!(
        pane.wait_for_text("VER-"),
        "bash never answered:\n{}",
        pane.plain()
    );
    // The claim is about a bash with no bracketed paste of its own; a later one turns the
    // mode on at its own prompt and there is no stale reading to test.
    if !pane.plain().contains("VER-3.2") {
        eprintln!("/bin/bash is not 3.2 here; the stale-mode transition was not exercised");
        return;
    }
    assert!(
        !pane.saw_mode(PrivateMode::BracketedPaste, true),
        "bash 3.2 turned bracketed paste on itself:\n{}",
        pane.plain()
    );

    pane.send(b"zsh -f -i\n");
    assert!(
        pane.wait_for(|p| p.saw_mode(PrivateMode::BracketedPaste, true)),
        "the nested zsh did not turn bracketed paste on:\n{}",
        pane.plain()
    );
    // Typed only once ZLE is up, since it flushes input queued before it starts. Running it
    // turns the mode off and the next prompt turns it on again.
    pane.send(b"print -r -- Z''PID-$$\n");
    assert!(
        pane.wait_for(|p| zsh_pid(&p.plain()).is_some() && bracketed_paste_reading(p) == Some(true)),
        "the nested zsh did not say its pid and come back to a prompt:\n{}",
        pane.plain()
    );
    let pid = zsh_pid(&pane.plain()).unwrap();
    // From outside, as from another pane: a command run inside zsh would turn the mode off first.
    let killed = std::process::Command::new("/bin/kill")
        .args(["-KILL", &pid])
        .status()
        .expect("kill could not be run");
    assert!(killed.success(), "kill -KILL {pid} failed");

    let before = pane.plain().len();
    assert!(
        pane.wait_for(|p| after(p, before).contains("B32> ")),
        "bash did not come back to its prompt:\n{}",
        pane.plain()
    );
    // The stale reading round 4 found: the last word on the mode is the dead zsh's `h`.
    assert_eq!(
        bracketed_paste_reading(&pane),
        Some(true),
        "something turned bracketed paste off, so xterm would not be reporting it on:\n{}",
        pane.plain()
    );

    let prompt = pane.plain().len();
    pane.send(b"echo abc");
    assert!(
        pane.wait_for(|p| after(p, prompt).contains("echo abc")),
        "bash did not draw the typed line:\n{}",
        pane.plain()
    );
    pane.send(b"dd");
    assert!(
        pane.wait_for(|p| after(p, prompt).contains("echo abcdd")),
        "the fill did not arrive as `dd` typed at the end of the line:\n{}",
        pane.plain()
    );
}

/// The last word any program in `pane` said on bracketed paste, which is what xterm reports.
fn bracketed_paste_reading(pane: &Pane) -> Option<bool> {
    pane.modes
        .iter()
        .rev()
        .find(|(mode, _)| *mode == PrivateMode::BracketedPaste)
        .map(|&(_, on)| on)
}

/// What `pane` has drawn since its plain text was `from` bytes long.
fn after(pane: &Pane, from: usize) -> String {
    pane.plain().get(from..).unwrap_or_default().to_string()
}

/// The nested zsh's pid from its `ZPID-` line, read off the output rather than the echo.
fn zsh_pid(text: &str) -> Option<String> {
    let rest = &text[text.find("ZPID-")? + "ZPID-".len()..];
    let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
    (!digits.is_empty()).then_some(digits)
}

#[test]
fn bracketed_paste_switched_on_mid_session_is_seen_in_a_later_read() {
    // Half of the paste-safety answer. The other half is not here, and saying which
    // is which matters more than the assertion below.
    //
    // The gate is in the UI: `TerminalPane.tsx` asks xterm, through
    // `term.modes.bracketedPasteMode`, and that is the value
    // `pasteNeedsConfirmation` decides on. Nothing in this crate is read for that
    // decision. What this crate owns is the scanner, and the scanner's hard case is
    // a mode that arrives long after the pane opened — a program enabling bracketed
    // paste on a read of its own, hundreds of reads in, with unrelated output before
    // it. A scanner that only looked at the first read, or that lost its state
    // between reads, would still pass every unit test in `osc.rs` and be wrong here.
    let settled = only_in_output("before-bracketed-paste");
    let ready = only_in_output("after-bracketed-paste");
    // The sleep is what forces a chunk boundary between the two: the pump flushes on
    // its own idle interval, so a full second guarantees the mode change is scanned
    // on a different read from the output before it.
    let script = format!("echo {settled}; sleep 1; printf '\\033[?2004h'; echo {ready}\n");
    let collected = run(&InProcess, "/bin/sh", &[], &[&script], |text| {
        text.contains("after-bracketed-paste")
    });

    let settled_at = collected
        .chunks
        .iter()
        .position(|c| String::from_utf8_lossy(&c.bytes).contains("before-bracketed-paste"))
        .expect("the script never produced its first line");
    let enabled_at = collected
        .chunks
        .iter()
        .position(|c| {
            c.mode_changes
                .iter()
                .any(|m| m.mode == PrivateMode::BracketedPaste && m.enabled)
        })
        .unwrap_or_else(|| {
            panic!(
                "bracketed paste was never reported. Modes seen: {:?}",
                collected
                    .chunks
                    .iter()
                    .flat_map(|c| c.mode_changes.iter())
                    .collect::<Vec<_>>()
            )
        });

    assert!(
        enabled_at > settled_at,
        "the mode arrived on the same read as the output before it, so nothing here \
         says the scanner survives a later one (output chunk {settled_at}, mode chunk {enabled_at})"
    );

    // The offset has to index the chunk it was reported on, not the session. A
    // consumer cutting output at `end_offset` uses it against these bytes, and an
    // offset rebased onto the wrong batch would slice output at an arbitrary point.
    let chunk = &collected.chunks[enabled_at];
    let change = chunk
        .mode_changes
        .iter()
        .find(|m| m.mode == PrivateMode::BracketedPaste && m.enabled)
        .expect("found above");
    assert!(
        chunk.bytes[..change.end_offset].ends_with(b"\x1b[?2004h"),
        "end_offset {} does not sit one past the sequence in its own chunk: {:?}",
        change.end_offset,
        String::from_utf8_lossy(&chunk.bytes)
    );
}

#[test]
fn a_large_burst_of_output_arrives_intact() {
    harness::claims::a_large_burst_of_output_arrives_intact(&InProcess);
}

#[test]
fn shell_integration_markers_survive_the_round_trip() {
    harness::claims::shell_integration_markers_survive_the_round_trip(&InProcess);
}

#[test]
fn a_programs_own_progress_number_survives_the_round_trip() {
    harness::claims::a_programs_own_progress_number_survives_the_round_trip(&InProcess);
}

#[test]
fn every_state_the_protocol_defines_survives_a_real_terminal() {
    harness::claims::every_state_the_protocol_defines_survives_a_real_terminal(&InProcess);
}

/// The status reports in `pane`, each with the chunk it arrived in.
fn status_reports(pane: &harness::Pane) -> Vec<(&terminal_core::PtyChunk, usize)> {
    pane.chunks
        .iter()
        .flat_map(|chunk| {
            chunk
                .signals
                .iter()
                .enumerate()
                .filter(|(_, s)| matches!(s.signal, ShellSignal::ProgramStatus { .. }))
                .map(move |(index, _)| (chunk, index))
        })
        .collect()
}

#[test]
fn a_status_report_split_across_two_reads_yields_one_signal() {
    // The sleep is what forces a chunk boundary inside the sequence: the pump
    // flushes on a quiet moment, so the report's head and tail arrive apart.
    //
    // Its diagnostics go nowhere, because anything the shell writes between the two
    // halves is inside the report, and a report holding it is discarded whole. Under
    // a full workspace run a fork can fail at the process limit, and bash 3.2 then
    // writes `sh: fork: Resource temporarily unavailable` there at once: no signal,
    // and `SPLIT-DONE` still printed (#231).
    let script = format!(
        concat!(
            r#"printf '\033]7501;state=wor'; {{ sleep 1; }} 2>/dev/null; "#,
            r#"printf 'king:app=sync\033\\';"#,
            "echo {}\n",
        ),
        only_in_output("SPLIT-DONE"),
    );
    let pane = run(&InProcess, "/bin/sh", &[], &[&script], |text| {
        text.contains("SPLIT-DONE")
    });
    assert!(
        pane.plain().contains("SPLIT-DONE"),
        "the script never ran:\n{:?}",
        pane.text
    );

    let reports = status_reports(&pane);
    assert_eq!(
        reports.len(),
        1,
        "every signal: {:?}\nwhat the pane received: {:?}",
        pane.signals,
        pane.text
    );
    let (chunk, index) = reports[0];
    let signal = &chunk.signals[index];
    assert_eq!(
        signal.signal,
        ShellSignal::ProgramStatus {
            status: Some(ProgramStatus::Working)
        }
    );
    // Positioned as every other signal is: the end is one past the terminator in
    // the bytes it arrived with, and the head is named only if it is in them.
    assert!(chunk.bytes[..signal.end].ends_with(b"king:app=sync\x1b\\"));
    if let Some(start) = signal.start {
        assert_eq!(
            &chunk.bytes[start..signal.end],
            b"\x1b]7501;state=working:app=sync\x1b\\"
        );
    }
}

#[test]
fn a_status_report_leaves_the_bytes_around_it_untouched() {
    let script = "printf 'BEF''ORE\\033]7501;state=done\\033\\\\AFT''ER\\n'\n";
    let pane = run(&InProcess, "/bin/sh", &[], &[script], |text| {
        text.contains("AFTER")
    });
    // The scanner is non-destructive: the report's own bytes are still in the
    // stream for the renderer, between the text that was on either side of it.
    assert!(
        pane.text.contains("BEFORE\x1b]7501;state=done\x1b\\AFTER"),
        "the report or the text around it was altered:\n{:?}",
        pane.text
    );
    assert_eq!(status_reports(&pane).len(), 1);
}

#[test]
fn the_last_status_in_a_chunk_is_the_one_that_stands() {
    // One `printf`, so the three reports are one write. What the host announces
    // from a chunk is `program_status_changes`, so that is what is asked here.
    let script = format!(
        concat!(
            r#"printf '\033]7501;state=working\033\\\033]7501;state=blocked\033\\\033]7501;state=error\033\\';"#,
            "echo {}\n",
        ),
        only_in_output("LAST-DONE"),
    );
    let pane = run(&InProcess, "/bin/sh", &[], &[&script], |text| {
        text.contains("LAST-DONE")
    });
    assert_eq!(status_reports(&pane).len(), 3, "{:?}", pane.signals);

    let announced: Vec<ProgramStatusChange> = pane
        .chunks
        .iter()
        .flat_map(|chunk| program_status_changes(chunk.signals.iter().map(|s| &s.signal)))
        .collect();
    assert_eq!(
        announced.last(),
        Some(&ProgramStatusChange::Reported {
            status: ProgramStatus::Error
        }),
        "announced: {announced:?}"
    );
    assert!(
        announced.len() < 3,
        "a report superseded within its own chunk was announced anyway: {announced:?}"
    );
}

#[test]
fn a_program_repeating_synchronized_output_does_not_hold_the_pane_forever() {
    // DEC 2026 asks the terminal to hold a frame, and the hold is bounded. The bound
    // used to be measured from the latest `?2026h`, so a program that sent it again
    // before the bound ran out, and never cleared it, was never drawn. This one does
    // that for a second and a half, which is twelve bounds.
    let script = format!(
        concat!(
            r#"printf '\033[?2026h'; echo {};"#,
            r#" i=0; while [ $i -lt 30 ]; do printf '\033[?2026h'; sleep 0.05; i=$((i+1)); done;"#,
            " echo {}\n",
        ),
        only_in_output("SYNC-FIRST"),
        only_in_output("SYNC-LAST"),
    );
    let pane = run(&InProcess, "/bin/sh", &[], &[&script], |text| {
        text.contains("SYNC-LAST")
    });

    let chunk_holding = |needle: &str| {
        pane.chunks
            .iter()
            .position(|c| String::from_utf8_lossy(&c.bytes).contains(needle))
            .unwrap_or_else(|| panic!("{needle} never arrived:\n{:?}", pane.text))
    };
    assert!(
        chunk_holding("SYNC-FIRST") < chunk_holding("SYNC-LAST"),
        "the first line was held until the program finished, so the pane showed \
         nothing for as long as the program kept asking"
    );
}

#[test]
fn three_notification_sequences_yield_two_notifications_and_one_progress() {
    // The OSC 99 is split across two `printf`s on purpose: `d=0` holds the title until
    // the body arrives, and the two halves may land in different reads.
    let script = format!(
        concat!(
            r#"printf '\033]9;Build done\007';"#,
            r#"printf '\033]9;4;1;50\007';"#,
            r#"printf '\033]99;i=1:d=0;Tests\007';"#,
            r#"printf '\033]99;i=1:p=body;12 passed\007';"#,
            "echo {}\n",
        ),
        only_in_output("NOTIFY-DONE"),
    );
    let pane = run(&InProcess, "/bin/sh", &[], &[&script], |text| {
        text.contains("NOTIFY-DONE")
    });
    assert!(
        pane.plain().contains("NOTIFY-DONE"),
        "the script never ran:\n{:?}",
        pane.text
    );

    let seen: Vec<&ShellSignal> = pane
        .signals
        .iter()
        .filter(|s| {
            matches!(
                s,
                ShellSignal::Notification { .. } | ShellSignal::Progress { .. }
            )
        })
        .collect();
    assert_eq!(
        seen,
        vec![
            &ShellSignal::Notification {
                title: String::new(),
                body: "Build done".into()
            },
            &ShellSignal::Progress {
                progress: ProgressState::Percent { percent: 50 }
            },
            &ShellSignal::Notification {
                title: "Tests".into(),
                body: "12 passed".into()
            },
        ],
        "every signal: {:?}",
        pane.signals
    );
}

#[test]
fn an_osc_777_9_or_99_notification_is_that_signal_and_nothing_else() {
    // The window marks the pane's bell for a `Notification` and for nothing else here
    // (`ui/src/app.attention.dom.test.tsx`), so a second signal from one of these, an agent's
    // activity above all, would say something the program did not.
    let script = format!(
        concat!(
            r#"printf '\033]777;notify;Build;done\007';"#,
            r#"printf '\033]9;Build done\007';"#,
            r#"printf '\033]99;i=1;Build done\007';"#,
            "echo {}\n",
        ),
        only_in_output("NOTICES-DONE"),
    );
    let pane = run(&InProcess, "/bin/sh", &[], &[&script], |text| {
        text.contains("NOTICES-DONE")
    });
    let notice = |title: &str, body: &str| ShellSignal::Notification {
        title: title.into(),
        body: body.into(),
    };
    assert_eq!(
        pane.signals,
        vec![
            notice("Build", "done"),
            notice("", "Build done"),
            notice("Build done", ""),
        ]
    );
}

#[test]
fn a_bell_byte_reaches_the_renderer_untouched() {
    // The bell is the one control character Tervin deliberately does not act on here.
    // Everything else the tap recognises — OSC 133, OSC 7, OSC 0/2, OSC 52 — is lifted
    // out of the stream and delivered as a `ShellSignal`, so it would be reasonable to
    // assume BEL is consumed the same way. It is not, and the renderer is where it has
    // to arrive: xterm owns `onBell`, and a byte swallowed down here would leave the
    // visual bell wired to an event that never fires.
    //
    // `plain` is what makes this a claim about a *bare* BEL rather than about any 0x07
    // in the stream: it walks OSC and DCS sequences past their terminator, and shell
    // integration terminates every one of its own markers with 0x07. Asserting on the
    // raw text would be satisfied by a marker the tap was about to remove anyway.
    let script = format!("printf '\\a'; echo {}\n", only_in_output("BELL-DONE"));
    let collected = run(&InProcess, "/bin/sh", &[], &[&script], |text| {
        text.contains("BELL-DONE")
    });

    // Not the shell's own echo of the line: a PTY echoes `printf '\a'` as the eight
    // characters that were typed, backslash and `a` among them, and never as 0x07.
    let text = collected.plain();
    assert!(
        text.contains("BELL-DONE"),
        "the command never ran, so nothing rang:\n{text:?}"
    );
    assert!(
        text.contains('\u{7}'),
        "the bell was consumed before it reached the frontend path:\n{text:?}"
    );
}

#[test]
fn an_osc_52_write_becomes_a_request_and_an_osc_52_read_gets_no_answer() {
    harness::claims::an_osc_52_write_becomes_a_request_and_an_osc_52_read_gets_no_answer(
        &InProcess,
    );
}

#[test]
fn a_resize_reaches_the_child() {
    // The session's own record of the new size is asserted in `editors.rs`, where a
    // resize is done to a program that redraws; what this covers is the half a
    // client cannot see for itself — that the child was told.
    harness::claims::a_resize_reaches_the_child(&InProcess);
}

#[test]
fn a_child_that_exits_is_reported_with_its_status() {
    // A pane must not appear to be running after its process is gone, and must be able
    // to say how it went. Shared, because an exit is the one event on the daemon's
    // stream that carries a value rather than bytes — the one an encoder can lose with
    // no output going missing to show for it.
    harness::claims::a_child_that_exits_is_reported_with_its_status(&InProcess);

    // The other half, and the half only this transport has: a `PtySession` is an object
    // in this process that something asks. Through the socket there is no session to
    // ask — the event is the whole of the answer.
    let config = PtyConfig::command(
        PaneId::new(),
        "/bin/sh",
        vec!["-c".to_string(), "exit 3".to_string()],
        None,
    );
    let (tx, rx) = mpsc::channel();
    let session = PtySession::spawn(
        config,
        Arc::new(move |e| {
            let _ = tx.send(e);
        }),
    )
    .unwrap();

    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(250)) {
            Ok(PtyEvent::Exited { .. }) => break,
            Ok(_) => continue,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        }
    }

    assert!(!session.is_alive(), "session still reports as alive");
}

#[test]
fn a_pty_sessions_child_pid_is_the_shell_it_started() {
    // Spec 040, Part B: the id the daemon hands across is the pane's own child, which the
    // shell can say for itself (`$$`), and its parent is this process, which spawned it.
    let config = PtyConfig::command(
        PaneId::new(),
        "/bin/sh",
        vec!["-c".to_string(), "echo pid=$$; sleep 5".to_string()],
        None,
    );
    let (tx, rx) = mpsc::channel();
    let session = PtySession::spawn(
        config,
        Arc::new(move |e| {
            let _ = tx.send(e);
        }),
    )
    .unwrap();
    let child = session
        .child_process()
        .expect("the child is read at the spawn");

    let mut text = String::new();
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline && !text.contains('\n') {
        if let Ok(PtyEvent::Chunk(chunk)) = rx.recv_timeout(Duration::from_millis(250)) {
            text.push_str(&String::from_utf8_lossy(&chunk.bytes));
        }
    }
    assert!(
        text.contains(&format!("pid={}", child.pid)),
        "the shell said {text:?}, the session named {}",
        child.pid
    );
    let ppid = std::process::Command::new("ps")
        .args(["-o", "ppid=", "-p", &child.pid.to_string()])
        .output()
        .unwrap();
    assert_eq!(
        String::from_utf8_lossy(&ppid.stdout).trim(),
        std::process::id().to_string()
    );
    // Read again from the kernel, it is the same process: the start time matches.
    assert_eq!(terminal_core::process::read(child.pid), Some(child));
    let _ = session.kill();
}

#[test]
fn tervin_identifies_itself_to_the_child() {
    // Shell hooks key off TERM_PROGRAM, and truecolor must be advertised or
    // prompts fall back to 256 colours.
    let collected = run(
        &InProcess,
        "/bin/sh",
        &[],
        &["echo \"[$TERM_PROGRAM|$COLORTERM|$TERM]\"\n"],
        |text| text.contains("Tervin|"),
    );
    let text = collected.plain();
    assert!(
        text.contains("Tervin|truecolor|xterm-256color"),
        "got:\n{text}"
    );
}

#[test]
fn a_pane_is_not_a_continuation_of_an_agent_session() {
    // Tervin inherits these whenever it is launched from inside an agent session,
    // and a shell that inherits them is not the shell the user thinks they opened.
    // `claude` run in such a pane sees the marker, decides it is a child session,
    // and silently stops saving transcripts — which is how this was found.
    //
    // Set on this process so the child can only be clean if the pane scrubs them.
    // SAFETY: single-threaded at this point in the test; no other thread reads the
    // environment concurrently.
    unsafe {
        std::env::set_var("CLAUDE_CODE_CHILD_SESSION", "1");
        std::env::set_var("CLAUDECODE", "1");
        // The build tool that launched Tervin leaks these the same way.
        std::env::set_var("npm_lifecycle_event", "app");
        std::env::set_var("INIT_CWD", "/somewhere/else");
    }

    let marker = only_in_output("child-marker");
    let collected = run(
        &InProcess,
        "/bin/sh",
        &[],
        &[&format!(
            "echo {}${{CLAUDE_CODE_CHILD_SESSION:-none}}-${{CLAUDECODE:-none}}-${{npm_lifecycle_event:-none}}-${{INIT_CWD:-none}}\n",
            marker
        )],
        |text| text.contains("child-marker"),
    );
    let text = collected.plain();

    assert!(
        text.contains("child-marker") && text.contains("none-none-none-none"),
        "the pane inherited state from whatever launched Tervin:\n{text}"
    );
}

#[test]
fn a_pane_a_person_types_in_carries_no_tervin_agent() {
    // Spec 021 US2: Tervin marks the Threads it launches with `TERVIN_AGENT`, and a Tervin
    // started from inside one inherits it. A pane is a person's shell, never that agent's.
    // SAFETY: as above; nothing else in this file reads `TERVIN_AGENT`.
    unsafe {
        std::env::set_var("TERVIN_AGENT", "codex");
    }
    let marker = only_in_output("agent-marker");
    let collected = run(
        &InProcess,
        "/bin/sh",
        &[],
        &[&format!("echo {}${{TERVIN_AGENT:-none}}\n", marker)],
        |text| text.contains("agent-marker"),
    );
    let text = collected.plain();
    assert!(
        text.contains("agent-markernone"),
        "the pane carried the launching agent's marker:\n{text}"
    );
}

#[test]
fn a_pane_asked_for_tervin_agent_in_its_own_environment_still_carries_none() {
    // A pane's configured pairs come from the window (`pty_spawn`'s `env`); the marker is
    // Tervin's on its Threads only, so it is not one of them either.
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("marker");
    let mut config = PtyConfig::command(
        PaneId::new(),
        "/bin/sh",
        vec![
            "-c".to_string(),
            format!("printf %s \"${{TERVIN_AGENT-none}}\" > '{}'", out.display()),
        ],
        None,
    );
    config.env.push(("TERVIN_AGENT".into(), "codex".into()));
    let (tx, rx) = mpsc::channel();
    let _session = PtySession::spawn(
        config,
        Arc::new(move |e| {
            let _ = tx.send(e);
        }),
    )
    .unwrap();
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(250)) {
            Ok(PtyEvent::Exited { .. }) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
            _ => continue,
        }
    }
    assert_eq!(std::fs::read_to_string(&out).unwrap(), "none");
}

// ------------------------------------------- a child that closes its terminal

/// How long a pane whose child closed its descriptors is watched for end-of-file.
///
/// The reader marks a session dead within one read of end-of-file, which is
/// microseconds. Half a second is far past that and short enough not to slow the file.
const WATCHED: Duration = Duration::from_millis(500);

/// Spec 037 US7.4 held that a child which closes its terminal and keeps running leaves
/// the pump waiting on it with the child's mutex held, so closing that pane, or reaping,
/// stalls the registry. On macOS the state is not reachable, and this test pins why.
///
/// The child Tervin waits on is the session leader, and a session holds its controlling
/// terminal open through the session itself, so closing its three descriptors does not
/// close the terminal. Nor can a session leader let go of it: `TIOCNOTTY` on `/dev/tty`
/// answers `EINVAL` to a leader and succeeds for a process that is not one (seen
/// 2026-11-15 on Darwin 27.2, with `perl` under `script`). So the master reads no
/// end-of-file while that child runs, and the pump never waits on a live child.
///
/// If this fails, the stall is reachable: the pump must stop holding the child's mutex
/// across `wait`, and `TerminalRegistry::close` and `reap` must stop killing under their
/// lock. On Linux the premise is false, which is why the test is macOS's alone and why
/// Linux is not claimed.
#[cfg(target_os = "macos")]
#[test]
fn a_child_that_closes_its_descriptors_still_holds_its_terminal_open() {
    let registry = terminal_core::TerminalRegistry::new();
    let pane_id = PaneId::new();
    let (said, heard) = mpsc::channel();
    let (exited, exit) = mpsc::channel();
    let session = registry
        .spawn(
            PtyConfig::command(
                pane_id.clone(),
                "/bin/sh",
                vec![
                    "-c".to_string(),
                    "printf closing; exec </dev/null >/dev/null 2>&1; sleep 60".to_string(),
                ],
                None,
            ),
            Arc::new(move |event| match event {
                PtyEvent::Chunk(chunk) => {
                    let _ = said.send(chunk.bytes);
                }
                PtyEvent::Exited { exit_code, .. } => {
                    let _ = exited.send(exit_code);
                }
                _ => {}
            }),
        )
        .expect("could not open a pane");

    // The last thing the child writes before it lets go of all three descriptors, so
    // the watch below starts with the terminal already given up.
    let deadline = Instant::now() + TIMEOUT;
    let mut output = Vec::new();
    while !String::from_utf8_lossy(&output).contains("closing") {
        let left = deadline.saturating_duration_since(Instant::now());
        output.extend(
            heard
                .recv_timeout(left)
                .expect("the child never reached the point of closing its terminal"),
        );
    }
    std::thread::sleep(WATCHED);
    assert!(
        session.is_alive(),
        "the terminal reached end-of-file while the child that holds it was still running, \
         so a pump can now wait on a live child"
    );
    assert!(
        exit.try_recv().is_err(),
        "the child exited on its own, so nothing was held"
    );

    registry.close(&pane_id).expect("could not close the pane");
    let status = exit
        .recv_timeout(TIMEOUT)
        .expect("the pane was closed and its child was never reported as gone");
    assert_ne!(
        status,
        Some(0),
        "a killed child was reported as a clean exit"
    );
}
