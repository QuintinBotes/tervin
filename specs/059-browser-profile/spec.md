# Feature Specification: A browser profile that keeps sign-ins

**Feature Branch**: `designs-1228` (cut from `origin/v3-p4-models` at `d7773235`)
**Created**: 2026-12-28
**Status**: The owner accepted every recommended answer on 2026-12-28. T001 worked (`seen.md`); how it is built is in `plan.md`.
**Input**: issue #1038. It builds on the internet window (#940, `specs/browser-internet-940/plan.md`) and on
`specs/044-agent-driven-browser/security-design.md`, whose rules stand except where this file says otherwise.

## In short

Today an internet window forgets everything when it closes. This adds a second kind, opened by its own name, that
remembers who you are signed in as. You choose it each time you open a window. You can empty it or delete it.
Agents get none of it, and nothing is imported from another browser.

The finding that shapes the design: WebKit's own way of remembering writes ordinary files under your account. Every
agent on this Mac runs as you, so it could read them. "Agents get none of it" would then be a promise about Tervin
and not a fact. So the recommended form is **sealed**: the window works in memory, and what it keeps is one
encrypted file whose key is in the Keychain. That keeps less than Safari does, and needs a trial first.

## What the owner has already decided

| When | Answer |
|---|---|
| 2026-12-27/28 | A browser that keeps sign-ins is wanted, with a security design first |
| 044 | No import of cookies or profiles, "above all". An internet window reaches public `https` addresses only (D1). Signed in means every action asks (D4) |

## What a person sees and does

1. In the command palette they pick **Open a web page and stay signed in**. The present row, which keeps nothing,
   stays first.
2. The first time, a sheet says: what is kept (cookies, and what sites store in the page), where (one encrypted
   file on this Mac), that agents cannot use this window, and that a program running as them is kept out by the
   Keychain's question and not by a wall. **Make the profile** or **Cancel**.
3. Touch ID is asked where the Mac has it. The window opens. Its bar says **Keeps sign-ins**, in words.
4. They sign in. At each finished page load, at most once a minute, and at close, the profile is sealed again.
5. Next time the site knows them, as far as the site allows it.
6. **Forget everything** is in the window's bar and in Settings, Browser. It ends the window, deletes the file and
   deletes the key. Settings also shows when the profile was last used and which sites have something in it, but
   only while it is open, because that list is itself inside the sealed file.
7. A window that keeps sign-ins never turns into one that does not, or the reverse.

## What is already in the tree

| Fact | Where |
|---|---|
| Two reaches, local and internet, chosen at opening | `crates/tervin-app/src/preview.rs:102`, address check `:108` |
| Every preview uses a store that keeps nothing | `crates/tervin-app/src/preview_window.rs:690` |
| The window is not restored after a restart | `preview_window.rs:736` |
| Peer connections, service workers and passkeys among others are switched off | `preview_window.rs:70`, `:81`, `:90` |
| The page is in its own process and reaches the network through a guard on loopback | `crates/tervin-app/src/preview_guard.rs:95` |
| Only Tervin's window can open an internet window | command at `crates/tervin-app/src/commands.rs:11154`; `only_the_windows_own_command_opens_an_internet_window`, `crates/tervin-app/tests/preview_drive.rs:355` |
| No agent can open, list, read or act on one | `crates/tervin-app/tests/preview_internet.rs:757`; and is never told of one, `crates/tervin-app/tests/external_control.rs:7410` |
| Keychain items are written, read and deleted | `crates/tervin-app/src/variable_sets.rs:408-446` |
| Touch ID is asked, with an answer for "not there" | `crates/tervin-app/src/macos.rs:3208-3346` |

## Approaches

| | What is kept | Who can read it | Verdict |
|---|---|---|---|
| A. WebKit's own named store (`dataStoreForIdentifier:`, macOS 14) | Everything a browser keeps | Any program running as the person. [WebKit's source](https://raw.githubusercontent.com/WebKit/WebKit/main/Source/WebKit/UIProcess/WebsiteData/Cocoa/WebsiteDataStoreCocoa.mm) puts it in a folder under `~/Library/WebKit`; I saw no encryption there | Not recommended |
| **B. Sealed** | Cookies with an end date, and local storage. **Not** IndexedDB or caches | Whoever can get the key from the Keychain | **Recommended**, after trial T001 |
| C. Share or import Safari's or Chrome's | Everything | | Refused by 044 |

B is limited by what WebKit hands out. `fetchDataOfTypes:` and `restoreData:` came with macOS 26, by the SDK header.
In [WebKit's source today](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/API/Cocoa/WKWebsiteDataStore.mm)
they take local storage and refuse every other type by name. Cookies are read and set one by one through the cookie
store. A site that keeps its sign-in in IndexedDB will ask again each time, and Tervin says so.

If T001 fails, the work stops and comes back to the owner. It does not fall back to A.

## Requirements

- **FR-001** The window uses a store that keeps nothing on disk, as now. What is kept goes only through the seal.
- **FR-002** The file is encrypted and authenticated, with a fresh random key in the Keychain that does not sync.
  File mode 0600, written beside and renamed, so a crash leaves the old one or the new one.
- **FR-003** Only the window's own process opens the seal. The main app never holds a cookie.
- **FR-004** One window at a time holds the profile, by a lock. A second is told so and does not open without it.
- **FR-005** Every way an agent has to reach a preview refuses this window, and does not say that it exists.
- **FR-006** Cookies a site marked "until the browser closes" are not kept.
- **FR-007** If the file does not open (changed, damaged, or no key), it is not used. The person is told and offered
  **Forget everything**. It is never silently replaced by an empty one.
- **FR-008** Forget deletes the key first, then the file. If either fails, the sheet names what is left.
- **FR-009** No address, site name or cookie reaches a log, the audit, the Ledger or a crash report. The audit has
  "profile opened", "emptied" and "deleted", with no site.
- **FR-010** Below macOS 26 the row is not offered, and Settings says why.

## Threats, and what answers each

| Threat | Answer | What is left |
|---|---|---|
| An agent asks Tervin to open, read or drive the window | FR-005 | Nothing known |
| An agent reads the file | It is encrypted | A copy it takes is useless without the key |
| An agent asks the Keychain for the key | macOS asks the person | Tervin's build has no paid signature, so its identity changes at each rebuild and macOS asks again (SECURITY.md, "Why unsigned"). A person used to that question may press Allow. **This is a narrowing, not a wall** |
| An agent starts Tervin's own binary to open the seal | The window's process opens only for a parent that holds its channel and is the same binary, as today, plus Touch ID | On a Mac without Touch ID only the first half stands |
| An agent reads the process's memory, or watches the screen | Not answered here | macOS decides; an agent with screen or accessibility permission can see any window |
| A hostile page | Same guard, same switches, own process | A flaw in WebKit reaches the profile while it is open |
| A site signed in to is asked to act by another page | Same browser rules as Safari; pop-ups stay refused | As in any browser |
| A backup or a synced folder holds the file | Sealed, and the key does not travel | On another Mac it cannot be opened |
| Two windows save over each other | FR-004 | |
| Tervin is ended while the window is open | The last save stands | Up to a minute of changes is lost |

## What it will honestly not do

- It is not a full browser. Sites that need a pop-up, a passkey, a name-and-password box or a download do not work.
- **Google sign-in will not work.** Google has refused it in embedded web views [since 2021](https://developers.googleblog.com/upcoming-security-changes-to-googles-oauth-20-authorization-endpoint-in-embedded-webviews/).
- It cannot keep a sign-in the site itself ends.
- It does not hide the profile from a program the person lets into their Keychain.
- It gives agents nothing. "Unless a person says so" is **not** in this version. When it comes it goes through 044's
  steps: a new session, every action asked, the Thread marked as having read the internet.

## The smallest first slice

One profile, opened from the palette, cookies and local storage sealed, Forget everything, no agent access.
**Touches a protected surface:** two or three IPC commands. Plan and Codex review before building.

| Task | Test that holds it |
|---|---|
| T001 Trial, thrown away after: set a cookie and local storage in one process, seal, open in a second, read them back on macOS 26 and 27; look on disk for what WebKit wrote meanwhile | Written result in `seen.md`; then `a_sealed_profile_brings_back_a_cookie_and_local_storage_in_a_new_process` |
| T002 The seal: key in the Keychain, file, rename, lock | `a_changed_profile_file_is_refused_and_never_replaced_by_an_empty_one`; `the_profile_file_holds_no_cookie_a_reader_could_find` |
| T003 Open the window with it, Touch ID first | `a_refused_touch_id_opens_no_profile`; `a_second_window_never_opens_a_profile_in_use` |
| T004 Agents stay out | `no_agent_can_open_list_read_or_act_on_a_window_that_keeps_sign_ins`, beside the present one |
| T005 Forget everything | `forgetting_deletes_the_key_and_the_file_and_names_what_is_left` |
| T006 The palette row, the bar's words, the Settings row, SECURITY.md | `a_window_that_keeps_sign_ins_says_so_in_words` |
| T007 The plain internet window still keeps nothing | the present `an_internet_page_is_refused_the_camera_a_file_and_a_window_of_its_own_and_keeps_nothing` stays green |

**Success:** a person signs in to a real site that keeps its sign-in in a cookie, quits Tervin, opens the window
and is still signed in; after Forget everything they are not. Neither the file nor the audit shows the site's name.

## Questions for the owner

| # | Question | Recommended |
|---|---|---|
| Q1 | Keep sign-ins in one encrypted file, even though some sites will still ask you to sign in each time? If a trial shows it cannot work, I come back to you instead of using plain files | Yes |
| Q2 | Keep agents out of this window completely in this version, with no way to let one in? | Yes |
| Q3 | Ask for Touch ID every time you open it, on a Mac that has it? | Yes |
| Q4 | Just one profile, not several? | Yes |
| Q5 | Empty it by itself after 30 days without use? | Yes |

## Not verified

- Nothing was run. That a sealed cookie and local storage come back, that a store which keeps nothing writes nothing
  to disk, and which real sites then stay signed in, all wait for T001.
- WebKit's source on `main` is not the WebKit in macOS 26 or 27, which may differ.
- What macOS shows when another program asks for this Keychain item was not observed.
