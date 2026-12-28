# Dictation on this Mac (#1037)

**Protected surface touched**: the IPC command surface, five new commands in `dictation.rs`.

## The form, and why

The system's own Dictation (`startDictation:`) was the smaller one and does not meet the issue. Tervin
cannot read whether its microphone is on, cannot close it at a password question, and cannot tell whether
that language goes to Apple. So: Apple's Speech framework in Tervin's process, with
`requiresOnDeviceRecognition`. Apple honours that flag only where `supportsOnDeviceRecognition` is true,
so a language without it is refused before the microphone opens. No request, no model download by Tervin,
no new crate: the few classes are declared by hand, as `LAContext` is in `macos::touch_id`, and both
frameworks are loaded at the first press and not at launch.

## The commands

- `dictation_start(session, pane_id?, language)`: the window names the session. Asks macOS's two
  questions if they were never answered and answers with the language it will listen for. Opens nothing.
- `dictation_open(session)`: opens the microphone, after the window's mark says that it is on.
- `dictation_stop(session, keep)`: closes the microphone. `keep` asks for the last words. Answers whether
  there was such a session.
- `dictation_type(pane_id, text)`: types the words with no Return, or refuses where the shell's last report
  is not a prompt, where the pane hides what it reads, and any control character.
- `dictation_languages()`: what macOS can recognise, and which of it on this Mac.

One event, `dictation://said`, to the window that started it: the words so far, the microphone is off, or
the end with why and the words.

## What the host holds, whatever the window does

One microphone for the whole app, and one session. It closes at two minutes, at a password question in the
pane it is for, when that pane ends, when the window closes or loads again, and when a permission arrives
after the press was taken back. At a password question, a lost pane or a closed window the words are dropped
in the host and never sent to the window.

## What the window holds

The switch (`appearance.dictation`, off, refused in `settings.toml`), the target, Escape, a second press,
and leaving the target. The words are put once, at the end: at the end of the composer's draft, or at a
pane's prompt through `writeAtPrompt` and `dictation_type`, and only where the shell says it is at its prompt. A pane that runs a
program is refused: a word can be a key there, and "1" answers an agent's question. The composer's Type
is the way to those, after the person has read the words.

## Not verified by a test

Real speech, both permission questions, and the two frameworks beyond their classes and method signatures.
