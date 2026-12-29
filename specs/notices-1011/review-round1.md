# Review of the built change (#1011), round 1

One read-only Codex review of commit `f3220cd2`. Verdict: **changes required**. Every line says what was done about it.
"Fixed" is the commit that adds this file. There was no second review.

| # | Level | Finding | What was done |
|---|-------|---------|---------------|
| 1 | P1 | A muted project matched no folder: a consent key was stored where a path was compared | Fixed: the canonical folder of the main checkout. `a_mute_holds_back_its_own_tab_or_project_and_a_press_leads_only_to_what_is_there`, `a_muted_project_is_its_folder_and_its_worktrees_and_nothing_beside_it` |
| 2 | P1 | A Thread was matched by its project's name and not by its folder | Fixed: its folder and the repository it was launched from. Same test |
| 3 | P1 | `settings_set` could write the muted projects and the sound past their own commands | Fixed: both keys are refused. `settings_set_refuses_every_key_another_command_owns` |
| 4 | P2 | A request from outside lost the pane it was for | Fixed: the request's notice carries it. No test of the notice itself: it needs an application |
| 5 | P2 | One window could speak for another window's pane | Fixed. First test of 1 |
| 6 | P2 | A muted tab could notify while it moved to another window, or just after a restore | Move: fixed, the mute is kept by pane. Same test. Restore: **narrowed**. The window says the tab is muted when the pane has its session, some milliseconds after the program can speak |
| 7 | P2 | A press on a notice of a pane whose shell ended said that it was gone | Fixed: the host's record of the pane decides. Same test |
| 8 | P2 | A notice held for quiet hours could not be taken back once twenty newer ones pushed it from the list | Fixed: what is held is kept apart. No test: it needs an application |
| 9 | P2 | Mute could mute a project another window had just opened | Fixed: the name on the button is compared. `mutes_the_open_one_and_lets_a_named_one_through_again` |
| 10 | P2 | A pane closing at the moment of a press could open the quick terminal | Fixed: one lookup decides, and it is only ever shown |
| 11 | P2 | Matching a project could delay an approval by a git command | **Narrowed**: no git command runs any more, a worktree's `.git` file is read. A folder on a disk that does not answer still holds the notice up |
| 12 | P2 | Two windows overwrote each other's sound and volume | Fixed: only the changed one is sent, and the page reads again when its window comes forward |
| 13 | P2 | A volume was offered for the alert sound that stands in | Fixed. `says_why_a_chosen_file_cannot_be_played` |
| 14 | P2 | A refused file's path reached the page | Fixed |
| 15 | P2 | A large sound was prepared on the main thread | **Narrowed**: at most 6 MB, was 20. `NSSound` is still made on the main thread |
| 16 | P2 | A sound could start after quiet hours or a mute began | Fixed: both are asked again after macOS has answered |
| 17 | P2 | A Role filter hid the Thread a press opened | There before; fixed for this press. `a_press_opens_the_thread_and_says_so_where_there_is_nothing_to_go_to` |
| 18 | P2 | "Open thread" on a banner only brings Tervin forward, and a quick terminal's banner opens the main window | There before. Not fixed; reported |
| 19 | P2 | Changing quiet hours while a held request is answered can put its banner back | There before (#976). Not fixed; reported |
| 20 | P3 | The list kept a request's folder in memory | Fixed |
| 21 | P3 | A muted program's notice counts for the ten seconds between two banners | Not fixed; reported |
| 22 | P3 | An open list did not show a new notice | Fixed: the host says when it lists one |
| 23 | P3 | A sound that starts and then fails is not noticed | Not fixed; reported |
| 24 | P3 | The callback on macOS's thread took what may not cross threads | Fixed |
