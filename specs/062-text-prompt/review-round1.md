# Design and correctness review — #1032

**I would block this change.** The ordinary submission path is promising, but several edge cases violate the guarantees the feature depends on. One of the advertised operations also appears to fail unconditionally.

I reviewed `55c99b81..HEAD`, the specification, plan, shell hooks, reused helpers, and both test files. This was a static, read-only review. I changed nothing and ran no build or tests. The real-shell observations below are those recorded in the plan, unless explicitly described as inferred behaviour.

## P1 — Release blockers

### 1. A restored password prompt can give the field the keyboard automatically

**Introduced by this change. FR-008.**

`ui/src/components/TerminalPane.tsx:5207,5391,6996–7000`  
`ui/src/terminal/commandfield.ts:153–156,202–206`

The field remembers a password through `passwordRead()`. Only the live secure-input event calls it. Both session reattachment and arrival from another window restore the secure-input state through `markPaneSecureInput()` alone.

Concrete sequence:

1. A daemon-held shell is waiting at `read -s` or `sudo`.
2. Reopen Tervin and reattach while that question is outstanding. The attach response says `secure_input: true`.
3. The question ends, and the shell draws its next signed prompt.
4. The field's private `password` flag is still false. It can take focus automatically after the ordinary pause.

A late password character can appear visibly in the textarea.

There is a second route through the same defect. Moving a pane after a password question discards the old field keeper and its password history.

**Required fix:** Every observation of secure input must arm the same sticky keyboard guard, including restored state. Preserve that guard across pane transfers.

### 2. A delayed paste can put a password visibly into the field

**Introduced by this change. FR-008.**

`ui/src/components/TerminalPane.tsx:2189–2193,2216–2222`  
`ui/src/terminal/commandfield.ts:245–248,285–305`

`field.takes` checks visibility, availability of the textarea and whether a submission is pending. It ignores which editor owns the keyboard and whether the password guard is armed.

Concrete sequence:

1. At a password question, request Paste through the pane menu.
2. The asynchronous clipboard read is outstanding.
3. The question times out or is cancelled. A fresh prompt appears, and the field is drawn without taking focus.
4. The clipboard promise resolves. `pasteIntoPane()` chooses the field because `takes` is true.

The password is inserted visibly. `insert()` also focuses the textarea temporarily, which clears the password guard through `keyboardIsIn("field")`.

This is independent of finding 1. It can happen even when the live password event was received correctly.

**Required fix:** Bind an asynchronous paste to the input destination and prompt state at initiation. Cancel it if that destination changes. Programmatic focus during insertion must not count as deliberate entry into the field.

### 3. Other writers can reach the pane during submission

**Introduced by the new submission path, using pre-existing write mechanisms. FR-004.**

`crates/tervin-app/src/ctl/command_line.rs:147–169`  
`crates/tervin-app/src/ctl.rs:311–322,3496–3508`  
`crates/tervin-app/src/state.rs:2523–2546`  
`ui/src/components/TerminalPane.tsx:6328,6341–6359`

The host acquires `pane_order()` for the final check and write. It releases it before waiting for `taken()`. The initial clearing request and its acknowledgement are outside that critical section too.

Concrete sequence:

1. Submit `make` from the field.
2. The shell receives the clearing keys.
3. Before the final write, an authorised `tervin ctl send-text` fills the same pane with `echo later`.
4. The field's final write contains another set of clearing keys, which can erase that input.

Alternatively, the external fill can arrive after the final write, while the shell is still deciding whether to accept the command. Those bytes remain available to whatever reads next.

The UI guard cannot cover external writers. Even within the UI, ordinary terminal replies with `byUser === false` and the binary event path bypass it.

The test at `terminal-commandfield.dom.test.tsx:224–242` exercises only a subset of the window's writers. It cannot establish the host-wide guarantee.

**Required fix:** Give the submission exclusive input ownership of that pane from the first clearing request through the terminal outcome. Enforce it at the common write boundary, with an explicit policy for terminal-generated replies. Avoid holding the current global lock for several seconds across all panes.

### 4. Hiding the field releases its input guard before the answer

**Introduced by this change. FR-004.**

`ui/src/terminal/commandfield.ts:148–151,168–173,210–219`  
`ui/src/components/TerminalPane.tsx:7305–7318`

```ts
get sending(): boolean {
  return this.view.busy && this.view.there;
}
```

The submission remains outstanding when `go()` hides the field, but `sending` immediately becomes false.

Concrete sequence:

1. Submit a command whose finish widget takes two seconds.
2. While the answer is pending, switch the setting off or add the pane to a broadcast.
3. `allow(false)` removes the field.
4. Click the terminal and press Return. The input guard now permits it.

Submission ownership needs to survive disappearance of the textarea, changes of setting, and changes of focus.

### 5. A changed zsh binding can turn multiline submission into ordinary Returns

**New multiline failure mode built on a pre-existing hook limitation. FR-002, FR-003.**

`crates/shell-integration/assets/tervin.zsh:167–182,360–391,416–418`  
`crates/tervin-app/src/ctl.rs:217–222,346–357`  
`crates/tervin-app/src/ctl/command_line.rs:158–165`

The hook establishes that the take key exists during `precmd`. Its clearing widget subsequently confirms that it emptied the line. It does not confirm that the separate take key is still bound.

Consider a zsh configuration whose `zle-line-init` changes the binding of `^[[7374~` to `beep`, leaving the clearing key alone. That happens after the prompt hook checked the keys.

The field can still appear, and the clearing handshake can succeed. Now submit:

```sh
printf 'first\n'
printf 'second\n'
printf 'third\n'
```

The final write contains a token, a length, and the text with literal carriage returns. Without the take widget consuming that frame, the line editor can interpret those carriage returns as command submissions. Fragments can execute separately. The expected acknowledgement never comes.

The previous single-line protocol explicitly relied on the absence of Return when the take binding disappeared (`ctl.rs:344–345`). The new multiline encoding removes that safeguard.

**Required fix:** Establish that the receiving widget has actually taken ownership of the input before sending a payload containing executable line separators. The clearing acknowledgement alone is insufficient.

### 6. “Nothing ran” is stronger than the zsh refusal proves

**Pre-existing hook behaviour, newly exposed as a field guarantee. FR-003.**

`crates/shell-integration/assets/tervin.zsh:226–254`  
`crates/tervin-app/src/ctl/command_line.rs:169–172`  
`ui/src/lib/strings.ts:4585–4586`

The hook invokes the person's `accept-line` widget and their finish widget before comparing `BUFFER` with the submitted line.

For example, consider an `accept-line` widget that evaluates the submitted buffer itself and then empties it. Submit `printf 'ONCE\n'`.

The widget runs the command. The final comparison sees a changed buffer, empties it, and reports `refused`. Tervin displays **“Nothing ran.”**

That statement is false. A person relying on it may repeat an operation that already happened.

The existing test at `command_field.rs:159–171` covers a widget that replaces the buffer without executing anything. That is a narrower case.

**Required fix:** Either establish a protocol that excludes execution by those widgets or report an uncertain outcome whenever their behaviour makes a negative execution claim impossible.

### 7. A pending submission can lose the draft that must survive an unknown answer

**Introduced by this change. FR-004.**

`ui/src/design/tervin/CommandField.tsx:71–100,136`  
`ui/src/terminal/commandfield.ts:272–276,312–326`

`readOnly` stops ordinary textarea editing. It does not disable the component's own keyboard handlers.

Concrete sequence:

1. Submit `deploy`.
2. While the field says “Waiting for your shell”, press Ctrl-C.
3. The handler calls `field.clear()` directly.
4. The IPC request times out and returns `unknown`.

The warning survives, but the submitted text has disappeared. Shift-Return can also invoke `insert()` during the wait, so the retained text can differ from what was submitted.

**Required fix:** Freeze all draft mutations during submission and retain an immutable copy of the submitted text until its outcome is settled.

### 8. Moving a pane to another window silently discards its draft

**Introduced by this feature's omission from the existing transfer path. Data loss.**

`ui/src/components/TerminalPane.tsx:2411–2418,7230–7232`  
`ui/src/terminal/paneparcel.ts:124–166`  
`ui/src/lib/windowmove.ts:186–193,254–269`

Write an unsent three-line command, then move that pane into another existing window.

The transfer includes the terminal screen, prompt, cards and other pane state. It contains no command-field draft. On successful transfer, the source pane is removed and `field.dispose()` erases the only copy.

The same applies to text retained after an unknown submission result.

The owner agreed to discard unsent text when Tervin closes. Moving a live pane is a different operation.

**Required fix:** Preserve the draft in memory during the move, or refuse to move a pane with unsent or unsettled text and explain why.

### 9. The setting changes keyboard behaviour even when off

**Introduced by this change. FR-001.**

`ui/src/lib/keymap.ts:455–457,995–1006,1653–1656`  
`ui/src/App.tsx:1491–1521,4883–4884`

The new global ⌘L binding is installed unconditionally.

For example, an existing user-defined sequence starting with ⌘L, such as ⌘L followed by B, previously entered prefix handling. The new stock single-chord binding is now resolved first. Its action returns `unhandled` when the field is absent, but the dispatcher returns without trying the sequence prefix.

An existing custom global ⌘L binding can also be shadowed because custom rows follow the stock table.

The off-state test calls `runAction()` directly. That bypasses the key resolution where this regression occurs.

**Required fix:** Make the binding participate in resolution only when the feature can claim it. Test the actual keyboard dispatcher with previously valid custom bindings and sequences.

## P2 — User-visible defects

### 10. “Edit in the shell” rejects every nonempty valid line

**Introduced by this change.**

`ui/src/terminal/commandfield.ts:339–348`  
`ui/src/components/TerminalPane.tsx:1739–1755`

Type `git log` and press ⌘L or click **Edit in the shell**.

`inShell()` sets `busy: true` before calling `toShell()`. That calls `onTheShellsLine()`, which checks `handles.field.sending`. The field is visible and busy, so the helper returns `"noShell"` without calling `api.dictationType()`.

This is deterministic from the code. I expect the new test at `terminal-commandfield.dom.test.tsx:405–415` to fail at its `dictationType` expectation.

The field's own transfer needs an authorised way through the guard that excludes competing writers.

### 11. Tab invokes the unrestricted completion path

**Introduced by this change.**

`ui/src/design/tervin/CommandField.tsx:85–88`  
`ui/src/components/TerminalPane.tsx:3892–3903,7770`  
`ui/src/components/CompletionMenu.tsx:170–178`  
`ui/src/lib/api.ts:5519–5520`  
`crates/tervin-app/src/commands.rs:13234–13239`

The existing Tab completion path passes `whileTyping: true`, which disables help-program execution and confines the completion shell's network access.

The field opens the menu without an answer. The menu then calls `shellComplete()` with its default `whileTyping: false`.

For example, type `scp build:/reports/` and press Tab. The repository documents that zsh's completion for this can invoke `ssh build`. The new path permits the network access that the existing Tab path prevents. It can also invoke the optional `--help` fallback.

This matters for the privacy review because the unsent line leaves the field for completion under different restrictions from the existing Tab feature.

Use the confined completion path for field Tab and make the setting's description accurate.

### 12. An old readiness response can bypass the half-second pause

**Introduced by this change. FR-008.**

`ui/src/terminal/commandfield.ts:124–146,191–206`  
`ui/src/components/TerminalPane.tsx:6855–6872`

Concrete sequence:

1. A readiness request for prompt A is outstanding.
2. The person presses Ctrl-C in the terminal while the field is absent.
3. The shell draws prompt B. `prompt()` schedules the new half-second delay.
4. The delayed `ready` response for A arrives before that timer expires.

Neither `key()` while the field is absent nor `prompt()` invalidates the outstanding request's `turn`. The old response sees an empty prompt and `wanted === true`, so it can draw and focus the field immediately.

Tie readiness to the specific prompt and invalidate outstanding requests on every relevant key or prompt transition.

### 13. Filling from a command card can put the keyboard back in the wrong editor

**Introduced by changing the existing fill destination.**

`ui/src/components/TerminalPane.tsx:1720–1725,4005–4012`

Use a card's fill action while the field is present.

`writeToPane()` now inserts the command into the textarea. `fillEmptyPrompt()` then explicitly focuses xterm. Pressing Return submits the shell's empty line instead of the visible draft. Typing another character hides the field and begins a different line in the shell.

Focus the editor that actually received the text.

## What appears sound

- **Default state:** `commandField` defaults to false. I found no readiness IPC call on the ordinary disabled path. The keyboard regression above remains.
- **Unsigned prompts:** The existing signed-mark filtering is retained. The host also checks local standing, shell capability, secure input and foreground ownership. Those are useful checks, although readiness remains a snapshot.
- **Unknown outcomes:** The normal token-matching path distinguishes an unanswered submission from acceptance. I found no automatic resubmission loop.
- **Agent access and attribution:** I found no new `tervin ctl` verb that reads or fills the textarea, no explicit draft persistence or logging, and no agent dispatch filed by `give()`. Accepted commands still enter ordinary shell history and Block recording, as intended.
- **Bash multiline refusal:** Refusing multiple lines before clearing the shell is consistent with the real Bash observations in the plan.

## Test coverage and release decision

The real-PTY tests are valuable, particularly the checks for exact zsh text, history and delayed acknowledgement. The largest remaining coverage gap is the interaction between the real shell protocol and the window's asynchronous state changes.

Before release, I would require regression tests for restored secure input, delayed clipboard delivery, competing host writers, disappearance during a pending submission, a take-key change after the prompt report, draft survival, and disabled-setting key resolution. The existing successful Edit in the shell test also needs to be reconciled with the implementation.

The most important design change is to make ownership of pane input and the meaning of shell acknowledgements explicit. A visible textarea and a successful clearing handshake cannot establish either guarantee on their own.

**NO-GO**

---

# What was done with each finding

| # | Done | Test |
|---|---|---|
| 1 | Fixed. A pane taken back, or arrived from another window, counts as one that read a password | `a_pane_taken_back_is_treated_as_one_that_read_a_password` |
| 2 | Fixed. A paste is dropped, with a notice, if the field came or went while the clipboard was read; text put in by Tervin does not count as the person going there | `a_paste_asked_for_at_a_password_question_does_not_land_in_the_field` |
| 3 | Fixed on the host, at the one door for pane input | `nothing_else_reaches_the_pane_while_its_shell_takes_a_line` |
| 4, 7 | Fixed | `what_may_have_run_cannot_be_changed_or_lost_while_it_is_on_its_way` |
| 5 | Fixed without touching the hook: the key is asked with a frame it must refuse | `lines_are_not_sent_to_a_zsh_whose_key_went_after_its_prompt` |
| 6 | Fixed in what is said: the sentence no longer claims that nothing ran | none; it is a sentence |
| 8 | Fixed. The draft goes with the pane | `a_draft_goes_with_its_pane_to_another_window` |
| 9 | Fixed. With the setting off the key is unbound | `its_key_is_the_persons_own_while_the_setting_is_off` |
| 10 | Was true of the reviewed commit, and found by the test the review names before the verdict came | `editing_in_the_shell_fills_the_line_and_runs_nothing` |
| 11 | Fixed. Tab asks as every other Tab does | `tab_asks_for_what_completes_the_line_the_caret_is_on` |
| 12 | Fixed | `an_answer_about_an_earlier_prompt_does_not_shorten_the_pause` |
| 13 | Fixed. A card's line is not put into a draft either | `goes_into_the_text_field_with_the_keyboard_and_onto_no_draft_there` |
