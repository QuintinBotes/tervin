# The interface in other languages

`ui/src/lib/strings.ts` holds every sentence of the interface in English, and is the only list of
keys. A language is one file under `ui/src/lib/languages/` laid over it. What has no line there is
shown in English. The person chooses in Settings › Appearance › Language; "Same as this Mac" is the
default, and a language Tervin has no file for is English.

## What is translated, and what is not

Translated: every sentence that goes through `t()`. Numbers and dates written by the shared helpers
in `lib/time.ts` follow the language too.

Not translated, on purpose:

- What a program, an agent or a model said, commands, paths, keys, setting names in files, product
  names, and Tervin's own nouns.
- Text sent to an agent. A key that holds such a text has no line in any language, and the script
  names it as missing: `inspector.deny.reason`, `agentsmd.prompt`, `assistant.prompt`.
- What is drawn into the terminal's own grid, `tervin`'s command line and `tervin ctl`.
- **What Tervin's Rust side says**: errors, notices, the reasons Tervin Rules gives, capability
  notes, the macOS notifications and the menu bar. These stay English. The setting says so.
- What was already said. A notice that is on screen when the language changes keeps its words.

## The files of a language

For Dutch, tag `nl`:

| File | What it is |
| --- | --- |
| `nl.ts` | `LINES`, the sentences, typed so that a key English lacks does not compile; and `READ`, below |
| `nl.english.json` | per key a short hash of the English it was translated from. The app does not load it |
| `nl.glossary.md` | the words chosen, and the tone. Written first |

Besides those files a language needs three words in the code: a row in `LANGUAGES` in
`ui/src/lib/language.ts`, its tag in the list in `crates/tervin-app/src/settings_file.rs`, and its
tag in [USER-GUIDE.md](../../../../docs/USER-GUIDE.md). A test fails while the first two disagree with the files.

## Adding a language

1. Write the glossary. Decide the form of address, which developers' words stay English, and one
   word for each of the terms `nl.glossary.md` lists. A second translator, or the same one after a
   break, chooses other words without it.
2. Make `xx.ts` with an empty `LINES` and an empty `READ` (copy the head of `nl.ts`).
3. `node scripts/languages.mjs todo xx` prints what is missing as JSON. Translate it in portions and
   lay each one in with `node scripts/languages.mjs put xx portion.json`. A portion with a wrong
   line is refused whole, and each wrong line is named.
4. Add the rows named above and run `pnpm exec vitest run ui/src/lib/languages ui/src/lib/language`.

Rules for a line:

- Every `{name}` of the English, and no other. They may change places.
- A plural keeps its variable and takes the arms the language has: `one` and `other` for Dutch,
  German and Afrikaans; `one`, `few`, `many`, `other` for Polish; `other` alone for Chinese.
  `Intl.PluralRules` picks the arm. French and Spanish have `many` for whole millions, and may leave
  it out, because `other` answers for an arm that is not there.
- Signs and chords (`⌘K`, `›`, `…`, `·`) as in the English. No HTML.
- "observed" never becomes "approved", "refused" never becomes "failed". A sentence `mayNotShorten`
  names keeps every clause.
- A sentence that is put together from two keys is found by its neighbours in `strings.ts`: read the
  keys around it before you choose the word order.

Only the first part of the Mac's language is compared, except for Chinese: `zh-Hans` answers for
`zh`, `zh-CN`, `zh-SG` and `zh-Hans-…`, and `zh-TW`, `zh-HK`, `zh-MO` and `zh-Hant-…` get English.
A file for Traditional needs a row in `LANGUAGES` and a branch in `languageFor`. A language chosen
by hand is matched on its whole tag.

## When English changes

`node scripts/languages.mjs` names, per language, the keys that are missing, those whose English
changed since they were translated, and those that are wrong.

A missing line or an ordinary stale one is named and fails nothing: English changes daily, and a
builder does not have to know Dutch. The test suite fails for three things only:

- a line that is broken: a placeholder, a sign or a key that is not in the English any more;
- a **safety** sentence whose English changed, because the translation may now say something false;
- a `READ` row for a sentence that is not the one the speaker read.

If you cannot translate it, `node scripts/languages.mjs drop nl` takes the stale and broken lines out
and English shows there until somebody does.

## Safety sentences and the mark

A sentence about approvals, Tervin Rules, secrets or what leaves this Mac is a safety sentence.
`languages/safety.ts` decides that on the English words, so a new one is covered without a list.
Until a speaker has read it, the sheet, dialog, approval card or page it is on has one quiet line,
"Machine translation, not yet read by a speaker.", with a button that shows the English of those
sentences.

There is no such line in a toast, a menu, a tooltip outside those places, or the Thread panel.

When somebody who speaks the language has read the lines `node scripts/languages.mjs unread nl`
prints:

```sh
node scripts/languages.mjs read nl gate.stoppable gate.unstoppable
```

That writes the key in `READ` with a mark of both sentences, and the line goes away for it. A later
change to either sentence makes the mark stale and the test fails. `READ` starts empty, and only a
person who read the sentence adds to it: a model that translated it has not read it in this sense.
