# Commit hashes before and after the 2026-11-14 history rewrite

Before branch `v3-p4-models` was first pushed, its 264 unpushed commits were rewritten with
`git filter-repo` to take two private strings out of file contents and commit messages: the home
directory path of the machine they were written on, now written `~`, and the name of a private
Claude configuration directory, now written `~/.claude`. Nothing else changed: the trees differ
from the originals in those strings alone (twelve lines in seven files), and the commit count,
order, authors, dates and messages are otherwise as they were.

Every commit after `origin/main` therefore has a new hash. `git filter-repo` rewrote the hashes
cited inside commit messages, and every hash cited in a tracked Markdown file was translated in
the commit that adds this table. A hash quoted anywhere else (a review transcript, an issue, a
note outside the repository) is an old one, and this table gives its new name.

| Old | New | Date and subject |
|---|---|---|
| `54dcda26ad` | `3142224c90` | 2026-09-01 The v3 specification, its decision log, the design prompt and the live list |
| `8b93c1ffd9` | `2902581de8` | 2026-09-01 The explorer's search never reports an absence it did not establish |
| `7da53c6691` | `3246ff26f4` | 2026-09-01 Decisions 23 to 36 and the accepted defaults, so implementation asks nothing |
| `0a92be2cb5` | `6212896a9a` | 2026-09-01 The specification is reorganised around the design system, the surfaces and one work model |
| `4aa0144716` | `86fc46c0bc` | 2026-09-01 Decision 37: the terminal well is decorations first, measured, then one instance per Block |
| `654b302588` | `a5d78094ed` | 2026-09-01 The implementation prompt names every path, the branch, and what to read in Forge |
| `6551412a79` | `97bc9e2ca7` | 2026-09-01 Specifications and research notes are not read as claims about the shipped product |
| `c5f9b5c7a9` | `e2b0eaa7a9` | 2026-09-01 The distribution surface goes: Homebrew, the release and pages workflows, the site |
| `e7e9c3c0b2` | `72e9b457d2` | 2026-09-01 The renderer research note, and the third design update |
| `3db0cee52a` | `af88136f58` | 2026-09-02 The supply-chain count catches up to the lockfile |
| `8e3f446e0f` | `6cedebf9c4` | 2026-09-02 The Claude Design output arrives and is the pixel authority |
| `9298e8745f` | `5222de9aa8` | 2026-09-02 The phase 1 plan, its four inventories, and the design-test census for phase 2 |
| `1df5ba1e5f` | `8b357cd4f4` | 2026-09-02 The onboarding flow goes, and first run is an ordinary launch |
| `2bbda2a606` | `5b4f8c4120` | 2026-09-02 The phase 2 plans in four parts, and the two surveys they argue from |
| `776c6f20f0` | `f0139151e9` | 2026-09-02 Comments that named the onboarding survey now name what remains |
| `ecdf8b25ea` | `0bbdbe447a` | 2026-09-02 Theme import from terminals and images goes, and the palette reader with it |
| `99dc8bdb36` | `78b4d3ded1` | 2026-09-02 The remote installer goes, and the consent rule names one exception |
| `cb94f40785` | `e73d7e1e30` | 2026-09-02 The remote installer's strings go with it |
| `b0748b302b` | `cebf5b63b5` | 2026-09-02 One displaced em-dash goes |
| `0040cf52b3` | `34a7ea6435` | 2026-09-02 Update checking goes, and the network table has six rows |
| `6982c72991` | `6133d6b648` | 2026-09-02 The Unicode picker goes |
| `4af650e91a` | `427a88fd98` | 2026-09-02 Serial ports and zellij go, and tmux keeps the multiplexer row |
| `ea2453f0a6` | `d64a124877` | 2026-09-02 ROADMAP.md says it is superseded |
| `f2e0d9cad6` | `b0fd842c73` | 2026-09-02 A store action nothing calls goes, and ten comments are put right |
| `7aed80a5c7` | `8b82fe70f9` | 2026-09-02 Phase 1 is green: the counts are re-recorded and the documents say what left |
| `1f8ddd505c` | `e445769709` | 2026-09-02 The palette-import leftovers go |
| `757c2b593c` | `a83905b8b2` | 2026-09-02 The documents say what left, exactly |
| `8823de4d9a` | `aeacbaec57` | 2026-09-02 Comments that named a deleted consumer name what is there |
| `86bfacbfc5` | `012d336578` | 2026-09-02 Merge v3-phase-1: the nine deletions of the v3 specification's section 12 |
| `d72d0cc286` | `8fe7320b32` | 2026-09-02 Glow is the third chrome and the default, and the token table says what the flat chromes fill in |
| `d1e830d9cc` | `8e8ba8eb3b` | 2026-09-02 The census paragraphs say what their arrays hold, and the chrome guard covers all three |
| `f43a659442` | `9e612d7439` | 2026-09-02 The flat chromes' old dim is described without a ratio nobody can re-derive |
| `8f92ea141f` | `5a4564074e` | 2026-09-02 One geometry for three chromes: six heights, five radii, the Glow type scale |
| `ef6b2f9039` | `18c770228c` | 2026-09-02 The e2e suite reads the corner by its new name, and the bar reads the rung |
| `02badabfc3` | `114de3a32d` | 2026-09-02 Motion is a table with a 400ms ceiling, and a loop runs only on something live |
| `80d58dfb85` | `f1c07ea9cd` | 2026-09-02 The live-state selectors are one list in one module, and the ceiling reads each animation |
| `4ad3141b47` | `da9cad518d` | 2026-09-02 The Glow primitives: twelve components, each with every state and a test of it |
| `b746065353` | `db0930ba51` | 2026-09-02 The design file's own numbers, read as the hex they are, and five counts that were estimates |
| `aec078e611` | `79198a8a55` | 2026-09-02 The Glow composites: select, modal, toast, table, tabs, rail, top bar, stat chip, graph, timeline, chart and diff |
| `79f9eecd81` | `2fa9c18b54` | 2026-09-02 The live list names phase 2's four parts |
| `5f81565455` | `3d53e491b3` | 2026-09-02 The graph reads its own view, the diff keeps its badge, and two scans stop exempting a line |
| `9c20c92fdc` | `c59dc1bf13` | 2026-09-02 Home and End belong to the caret while the search box has the keyboard |
| `196d23f93f` | `468128aa14` | 2026-09-02 The leftovers the phase 2a reviews deferred: the e2e helper's motion claims, and the explorer commit's code em-dashes |
| `06e54b6ac4` | `1a3d7fb17c` | 2026-09-02 Phase 2a's documents say what shipped: three chromes, one geometry, the motion table and the Glow library |
| `ef76755137` | `ad2c5a8dfb` | 2026-09-02 Phase 2a is green: the design system, the three chromes, and the documents that describe them |
| `bfac10b31c` | `9da7f3d891` | 2026-09-02 The documents describe the tree that shipped, every chrome is asserted, and the stop rule reaches a descendant |
| `5cf3f00c71` | `6915e61ac1` | 2026-09-02 Three sentences one file over from the corrected ones, and the agents suite asserts every chrome |
| `42f0b2907f` | `6fe3aacf9e` | 2026-09-02 The last comments that count two chromes or a 30px bound, and a hover claim that was false under Glow |
| `6edee058f5` | `7860d64791` | 2026-09-02 Merge v3-phase-2a: the Glow design system, three chromes, one geometry, the motion table and the component library |
| `fc6147b4a5` | `3f68a6a622` | 2026-09-02 Twelve surfaces in one list, and every chord and document that names them moves with it |
| `cd4ac86baf` | `81a8d8631f` | 2026-09-02 The surface default says what the code does, the absence list holds ids, and no added line carries an em dash |
| `2e444141a6` | `dd3ef88c7f` | 2026-09-02 Two documents say the tab flag has no reader yet, and the complement check is a floor |
| `394086c6f8` | `945f262f0b` | 2026-09-03 The status bar under the well carries the pane's facts, and draws nothing it did not observe |
| `144904dfe9` | `cf2f3f1d15` | 2026-09-03 The shell is a 56px bar, a rail of twelve and the surface, and the dock and the frame go |
| `ee04c89da0` | `1701524b80` | 2026-09-03 The toast stack has the bound the notice rail had, and five readers of deleted names catch up |
| `ad9c8e0933` | `d8a97a7198` | 2026-09-03 The queue's deferral at Agents with a force-closed inspector is asserted, and one comment names the bar |
| `6919260d29` | `9f372d4402` | 2026-09-03 The top bar's right cluster: what a launch will use, the branch, tokens where reported, the daemon's state, what is waiting, and who you are |
| `07baf2fd11` | `7ad12dc9e5` | 2026-09-03 The menu keeps the promise its role makes, the census walks the shell, and the chip that asked for something leaves the sheet |
| `3cea54f07d` | `2246511eaf` | 2026-09-03 The top bar's derived control count follows the right cluster it now has |
| `66ac0e321a` | `53e9beecd0` | 2026-09-03 The mark is the two-bar T, and the app icons are regenerated from it |
| `9674afe92b` | `383f4ceb30` | 2026-09-03 The wordmark keys its own ground out, and the mark moves to the identity's footer |
| `ac3793fc2b` | `6e124440af` | 2026-09-03 The wordmark's alpha is the brightest channel itself, as the rule says |
| `55ab2fd152` | `a16d678480` | 2026-09-03 The layout tree names the frame, and no surface nests a control inside a control |
| `0e5d7574ae` | `63b5ba09d9` | 2026-09-03 Phase 2b's documents say what shipped: the shell, the rail, the bar's cluster, the status bar, the mark |
| `3add102934` | `8d97499a5a` | 2026-09-03 Phase 2b is green: the shell is the design's, and the documents say so |
| `c6fcc55b7e` | `a59fdc2321` | 2026-09-06 The sentences say what the shell does, the orphaned badge rule goes, and the sparkline takes the design's gradient |
| `40977f1af9` | `b38ce8d0ff` | 2026-09-06 The repository's agent policy: what Claude keeps, what Codex may touch, and the commands that prove work done |
| `86975f1317` | `0752330414` | 2026-09-06 The token superset's docblock counts the non-colours the scan holds |
| `1fca098221` | `875f25c3bb` | 2026-09-06 One clock and one change marker, where there were six and three |
| `34c7b9c868` | `576cd0c24a` | 2026-09-06 Merge v3-phase-2b: the shell, the rail of twelve, the top bar's cluster, the status bar and the mark |
| `b747b6b121` | `96c3b2513d` | 2026-09-06 Task 1's landing is recorded: the vitest floor and the live list |
| `9f33ad204e` | `dfb118f977` | 2026-09-06 Review is a tab row over the Changes tab, and its rules live in one hook |
| `b36e84ca62` | `c582f452f2` | 2026-09-06 The Review surface's landing is recorded: the vitest floor and the live list |
| `e95ff3ce4b` | `0264acdc91` | 2026-09-06 Ledger is a Table under its seal, and its wording test is unchanged |
| `f170804ee4` | `8b898b2021` | 2026-09-06 The Ledger surface's landing is recorded: the vitest floor and the live list |
| `4a33fb2aa2` | `9994ccb301` | 2026-09-06 Settings is a surface with the design's sections |
| `84286f5958` | `5fa8a63b1a` | 2026-09-06 Everything that reads Settings reads the new surface, and the documents say so |
| `576c114625` | `f9ef907be7` | 2026-09-06 The controls in Settings are Glow's, and the derivations are the hook's |
| `cdcd74958f` | `740b7120b3` | 2026-09-06 The Settings surface's landing is recorded: the vitest floor and the live list |
| `4957c7cda9` | `30cbf5811b` | 2026-09-06 History is a switch, chips and session panels over one hook |
| `cfb3e0d2f4` | `3a8fa7b0f5` | 2026-09-06 Debug is chips over a log Table and a diagnostics Panel, and its rules live in one hook |
| `f57266ee43` | `cec5d14fbd` | 2026-09-06 History reads the shared roles it re-declared, and its prose reads as sentences |
| `cf8bc95b00` | `76a8ee03ed` | 2026-09-06 Debug's filter descriptions sit on the Chip's own title, and the earlier body's numbers are corrected |
| `d82affcac1` | `57d5f6ba39` | 2026-09-06 Debug's prose reads as sentences where a dash was avoided |
| `959879bf15` | `b8826064f8` | 2026-09-06 The History and Debug surfaces' landing is recorded: the vitest floor and the live list |
| `acf4583fb3` | `2e616a29cf` | 2026-09-06 The Timeline's Play plays, the route's guarantee is the true one, and the folder imports no component |
| `c57c247bea` | `e899d80a4b` | 2026-09-06 Terminal is three columns: Threads, the well, and the dock |
| `e69f743b67` | `d4fd41500a` | 2026-09-06 Settings' agent profiles read the profile helpers from lib/profiles |
| `768f59c86b` | `f042cfd67c` | 2026-09-06 The Terminal surface's landing is recorded: the vitest floor and the live list |
| `515ba3db1c` | `3296b8069f` | 2026-09-06 Agents is an inbox over a table, and a deadline is a kind |
| `6e3da5597b` | `861e5d34b4` | 2026-09-06 The Agents surface's absences are the hook's, and a deadline is one module |
| `4e7e3741ee` | `7950203929` | 2026-09-06 The Agents hook stops returning a count nothing reads |
| `47b40be6f8` | `3fde5af8e4` | 2026-09-06 The reachable test's loop is the branch's own again |
| `eb76eb8799` | `761eef98b4` | 2026-09-06 The Agents surface's landing is recorded: the vitest floor and the live list |
| `c2233ee30c` | `6946615e9d` | 2026-09-06 The app icon's corners are clear |
| `d36ad04191` | `2c07d9c5c4` | 2026-09-06 Surfaces load when opened, and the bundle's first evaluation is measured |
| `fe605a0b6a` | `a90a030995` | 2026-09-06 The React reading is a test, the entry chunk is read as well as named |
| `17ac8dde52` | `71a41a8443` | 2026-09-06 The Agents surface joins the lazy set, and the sizes are read again |
| `aba3071291` | `6446470f45` | 2026-09-06 The tests that mount the Agents surface wait for its chunk |
| `00764a850e` | `cb9379d8f8` | 2026-09-06 The shell is never wider than its window, and the bar gives way in the design's order |
| `0d9b2229e3` | `0dd050859f` | 2026-09-06 The timeline's playhead layer never leaves its track |
| `572ed86493` | `e75d9dbf71` | 2026-09-06 Five corrections from review round 1: the dot's real width, a test count, an inert rule |
| `abf45e2f63` | `8cc0fc8d71` | 2026-09-06 Warden reads this tree: a wdio reporter, the requirements, the journey, the config |
| `f1aafab255` | `381b1335be` | 2026-09-06 The requirements name the scenarios they hold, and the journey clicks a fixed name |
| `104778db08` | `455a34705c` | 2026-09-06 The pipeline builds what it launches, and empties what it re-derives |
| `a8127f7448` | `98c9b3a4b5` | 2026-09-06 One command gives Warden a picture of this tree, and says what it cannot see |
| `21107a680c` | `ea350f42ce` | 2026-09-06 Eight warnings, four shapes: none of them wanted a wider array |
| `2a4a34ac56` | `17637d459c` | 2026-09-06 The old surface vocabulary is retired, and every reader has moved |
| `a10bd05449` | `9238203ffd` | 2026-09-06 One Empty census, and one doc comment per Glow prop |
| `83b5adc32b` | `514ff2f759` | 2026-09-06 One count per Glow paragraph, and the disclosure pair is a union |
| `9d02b91f63` | `0230e3f632` | 2026-09-06 The documents name where each retired rule went |
| `57d2103759` | `96352802f9` | 2026-09-07 Review's and Ledger's tests say it in sentences, and the observed suffix is the hook's |
| `cbedab9f59` | `935adaaebe` | 2026-09-07 The documents describe this tree rather than the one before the rebase |
| `ae47c8b655` | `e464ce3dfa` | 2026-09-07 A notice's Dismiss carries the name the harness dismisses it by |
| `108179d8cf` | `237ffbb688` | 2026-09-07 Review round 1: the surface routes are derived, a binding has no window scope, inFlight is tested |
| `118f4f8409` | `3e6fef42a1` | 2026-09-07 The collapse claim says what it measured, because the pixels alone did not |
| `2f73bcaa27` | `69c6d048fc` | 2026-09-06 The visual harness names the surfaces the one list names |
| `5ee4c28073` | `f78688ee2f` | 2026-09-07 A restored pane is drawn when somebody looks at the well, and the count waits for that |
| `5f29e06311` | `14a10e6f9c` | 2026-09-06 The dock's Live pill is a mode, and only the fleet may make it pulse |
| `a47ef7b25b` | `e47bf65d56` | 2026-09-06 Escape does not close a surface, and the harness stops asking it to |
| `5c19f3bd5f` | `1cd8007820` | 2026-09-07 Phase 2c's sweep: the live list, the Warden section, and both floors |
| `3b2cdc29ce` | `889fac85ef` | 2026-09-07 Merge v3-phase-2c: the seven surfaces re-composed from Glow, the code-split, the retirement, and Warden's picture of the tree |
| `3d364000b1` | `a2707a1f84` | 2026-09-07 The agent's pictures are forced to dom, because a WKWebView snapshot cannot read webgl |
| `35e84a2a10` | `ec5089cac8` | 2026-09-07 The renderer pin comes back off, so an ordinary launch is not left on dom |
| `4555cfad71` | `cbaca7c9f1` | 2026-09-07 A fallback record naming the retired rung is a step down, not a blank record |
| `6b8415d52c` | `9e70ed2f0a` | 2026-09-07 xterm.js 6.0, and the ladder is webgl then dom |
| `0d2f716590` | `2482ee5a6f` | 2026-09-07 The pipeline clears all four renderer keys, not only the one it wrote |
| `9bbf9b8420` | `1c0e9e5b68` | 2026-09-07 The renderer harness clears all four keys through one helper, not three by hand |
| `991f2e416e` | `3bf54bdb19` | 2026-09-07 Form A: the well is a glass panel and each Block is a card drawn with decorations |
| `d50f57796b` | `51b2d29a87` | 2026-09-07 The card's view is read off what xterm did, not off what it was asked for |
| `ca8e5d47ce` | `0ad373439d` | 2026-09-07 Form B: one instance per finished Block, the live shell last |
| `a461cd645f` | `2562df9e78` | 2026-09-07 A pointer inside a card is answered by that card, and a card says what it could not draw |
| `7ff4b84a3e` | `8e32420f65` | 2026-09-07 The Option-click comment names where its fact is stated |
| `1e802db723` | `13a101cecd` | 2026-09-07 Form A measured: seven rows in PERFORMANCE.md |
| `50df1f93cc` | `421f65fb84` | 2026-09-07 The window goes back the way it was found, and a refusal is a refusal |
| `3b442a786c` | `905d3cae98` | 2026-09-07 A card opens on the row the shell marked, not the row the event found |
| `c32fcf44bf` | `0a5fb36cf4` | 2026-09-07 The bound's docblock says where its guarantee ends |
| `dffcbf8474` | `839af3359b` | 2026-09-07 The pairing counts every command start, and is cleared once the replay is parsed |
| `a6c0f79257` | `3481e914fa` | 2026-09-07 Form B measured, and both forms run from Settings for the owner to choose |
| `64badfdcbc` | `3e04042359` | 2026-09-07 Row 3 re-taken after finding 9, and three limits written where they bite |
| `00884217ed` | `ffaa370704` | 2026-09-07 A burst past eight commands lost every prompt row, and the pairing no longer resets on depth |
| `45dfab27cc` | `8eb65a6abc` | 2026-09-07 The well's timings re-taken on an unlocked screen |
| `1d493d5bc1` | `509c5e7cee` | 2026-09-07 The palette's card covers a v3 pane's well, so that frame stops measuring it |
| `89d5141f66` | `74323887b7` | 2026-09-07 The comparison narrative reads the re-taken rows |
| `04e4c18434` | `4f475ff9c1` | 2026-09-07 The tripwire cases carry a bound of their own, because five seconds was an estimate |
| `2cd17ee18e` | `e28a534667` | 2026-09-07 The cluster gives up the project name first, the runtime id second, and the branch last |
| `bab1ce3958` | `5ef9f49e1b` | 2026-09-07 The harness refuses a binary built without the e2e feature, and names the cure |
| `ade4c31a83` | `9f49c92adf` | 2026-09-07 A Block longer than the scrollback keeps its card and says so, in both forms |
| `9fdb8ece75` | `1e6f8e2d33` | 2026-09-07 The vitest floor is re-recorded at 4875, and the TODO carries the day's eight landings |
| `af097e0e93` | `b04d26a4cc` | 2026-09-13 A Block a full-screen program took the grid during keeps its card |
| `7b2141b240` | `0cbd8a6e9b` | 2026-09-13 The re-anchor, the end markers and the probe that never fired, measured on an unlocked screen |
| `6351e742cb` | `6219801202` | 2026-09-13 A pumped flush's callbacks are not a frame, and row 2 said they were |
| `42c0da0520` | `c3c26734b3` | 2026-09-13 The row the owner decides on says which way each run went, and form A names its own absence |
| `8276354e66` | `9288c1d9d6` | 2026-09-13 The walk probes are armed by evidence, or row 2 says what it did not measure |
| `0be7778a01` | `79af9c0943` | 2026-09-13 A Block whose end row the tripwire released is drawn no card |
| `12e555f822` | `b80b0cae00` | 2026-09-13 The backlog line counts the queue that overflowed, and says which |
| `13b55ce4fe` | `3795aaa0e3` | 2026-09-13 A finish event spends its end row whichever way it then leaves |
| `3617eeffef` | `af0641cfe3` | 2026-09-13 A Block's last row is the shell's own end mark, not the cursor at the event |
| `ac31478c65` | `d20804160f` | 2026-09-13 Form B's copy to the cursor is named, at the code and where a reader looks |
| `d1f050ec60` | `5d3fb10fbe` | 2026-09-13 A card that has been sealed is not sealed again over the next command |
| `dd53c96254` | `33d8bd7f1a` | 2026-09-13 The pairing tripwire keeps its accounting, and its sentence is true |
| `e0b8926cd0` | `9b009e20e3` | 2026-09-13 A trimmed row is told from an erased one by the buffer's own first line |
| `499207d218` | `9fff6375a6` | 2026-09-13 A released end draws no card, with nothing after the comma |
| `110c0486b2` | `b8d58ff64b` | 2026-09-13 Row 2 has a walk at a drained pane, and reading (9) is published as unreconciled |
| `a586efcf0f` | `7c5c9ecb14` | 2026-09-13 The drain bound is measured, and the row records what its clock could resolve |
| `1ebc246d27` | `91121885ac` | 2026-09-13 A decoration xterm has disposed can stay on the list the refresh walk iterates |
| `03937354c1` | `24aea799a5` | 2026-09-13 Row 2's population is attributed, and most of what its walk visits is disposed |
| `2133d21460` | `55ce3995d8` | 2026-09-13 The upstream report for the decoration disposal defect, with a reproduction |
| `040413a671` | `3437713417` | 2026-09-13 The leak is a step rather than a rising cost, and four routes out of it recover nothing |
| `0a698707d2` | `58acc659c6` | 2026-09-13 The floor is 4902, and the TODO carries the day the review reopened |
| `19b5125e87` | `b9035c9949` | 2026-09-13 The twelve visual baselines are recorded against the shell as it now is |
| `15db4d611f` | `4ef031687d` | 2026-09-13 A card that asks for more than the whole budget still gets the budget |
| `372172d967` | `fab73c354e` | 2026-09-13 Row 2's two form A findings are repaired, and reading (4)'s bullet was stale |
| `73066d03f5` | `f05d277f52` | 2026-09-13 A Block whose start row nothing marked takes no row at all |
| `62d3b781d6` | `a2e1b3bf0f` | 2026-09-13 The strip at the foot of the well was xterm's viewport, painted a literal black |
| `d31e03a9b9` | `4439347dfa` | 2026-09-13 The list catches up with three landings, and says so rather than quietly closing the gap |
| `af06e251e1` | `a9bc99f95c` | 2026-09-13 Phase 3 has a plan, and it closes twelve questions the specification leaves open |
| `8851169249` | `029d5a6dfd` | 2026-09-13 The marks carry four of the five positions, and the case that refutes a third of the design |
| `bc77cca622` | `883107124a` | 2026-09-13 The list says where 2d stands and what waits on a person |
| `8a95104203` | `e744a9d9b0` | 2026-09-13 Ordinals are the start channel's alone, and a finish is routed through its Block |
| `ddd5c4bc19` | `13098e8bc3` | 2026-09-13 Positions come from the shell's marks, and the two channels meet at an ordinal |
| `eef46601dd` | `47183c7481` | 2026-09-13 A replay resumes every counter at one ordinal, not only the start channel's |
| `34c895a61c` | `76b4bfe41d` | 2026-09-13 Two of the owner's decisions become rules, and the glass panel is not going to be built |
| `24cc1cf357` | `7e23e8456a` | 2026-09-13 Form B is deleted, and the numbers that chose form A stay |
| `44a7c062f0` | `6bff7a8282` | 2026-09-14 Merge v3-phase-2d: xterm 6.0, the well built twice and measured, and form A chosen |
| `47e0fd79d2` | `db2cc8dfb4` | 2026-09-13 The background task's id says which task it is |
| `c01c38fb91` | `a5ad9ebf61` | 2026-09-14 The work vocabulary is tervin-core's, and a spec has five states |
| `0b3953ec73` | `ab4d001dab` | 2026-09-14 The em-dash check was blind to every file a task creates |
| `65f695e194` | `e3ebbd2318` | 2026-09-14 A spec file is read, and what it cannot classify it keeps |
| `9999373e2b` | `c21533857b` | 2026-09-14 The ledger records which task and which spec, and every row written before it still verifies |
| `3e18220197` | `70f67e726c` | 2026-09-14 Choosing a CLI and a model: what the binaries answer, not what the comments say |
| `3c2e8d5902` | `33c9d25292` | 2026-09-14 The capture notice names the surfaces this tree actually builds |
| `78f2dedf38` | `6f8ec6b3bc` | 2026-09-14 tervin-work holds the board's vocabulary and its rows |
| `47241fc992` | `f38535f481` | 2026-09-14 The plan review moves into the Specs folder, and takes its vocabulary with it |
| `93b712d6e3` | `9b61bbc60b` | 2026-09-14 Specs is a surface over the files, and what it could not parse it shows |
| `1bb9542509` | `437ba7dbad` | 2026-09-14 A Spec is identified by its project, an approval names a document, and the paths beside the path are checked too |
| `1a1bc44bff` | `e33bf5110b` | 2026-09-14 The save's two defences get one test each, so neither claims the other's coverage |
| `4ab8bd1d2a` | `d5f1aaa464` | 2026-09-14 The transition table is one table, read from both sides |
| `9c148cb6d0` | `f878172b16` | 2026-09-14 A plan is filed once, an edit writes what it names, and a commented-out edge is still a removed edge |
| `3bd7e50d25` | `e7d5ade3c1` | 2026-09-14 A version number that any build could have written is spent |
| `f40ff48e5e` | `264973ab94` | 2026-09-14 The decoy has to be able to pose the question, and now it says so when it stops |
| `ec33f5fbaf` | `55f865d000` | 2026-09-14 The local row said element zero when the profile's model wins first |
| `206828cbfa` | `21dde034ea` | 2026-09-14 The host moves first, so a switch is announced before it is asked for |
| `5cfbb1c239` | `87c72364b4` | 2026-09-14 Filing a Task and its criteria in one call is the IPC line's, not this surface's |
| `606355514e` | `dbda2c622e` | 2026-09-14 A delete is asked about, a copy keeps its criteria, and the board is of one project |
| `e3c5455a4d` | `1540c5398e` | 2026-09-14 Board is three columns over the transition table |
| `402446117a` | `c963f71e15` | 2026-09-14 A card is dragged with pointer events, and a refused column says why |
| `9c259d822f` | `8836f4d2a3` | 2026-09-14 Putting a card back where it came from is not an arrival |
| `2e938a5d55` | `a3c8ccf981` | 2026-09-14 A worktree is cut from a named base, and a squashed merge says why it failed |
| `915da6f268` | `29bc9da7cf` | 2026-09-16 A task's port is allocated from a range that says why it is that range |
| `6cfd29199b` | `f4634e8665` | 2026-09-18 The launch is composed, and the row records the attempt rather than the intention |
| `da228d65f1` | `acc2db0907` | 2026-09-18 A verdict has three endings and none of them is a seal |
| `2cca4bec5a` | `5ef0284c3c` | 2026-09-18 A trace is assembled from what exists, and says what it could not read |
| `de49523238` | `39daa08ce0` | 2026-09-18 The documents describe the tree phase 3 leaves |
| `5adb88fc10` | `c45b520e28` | 2026-09-19 The phase answers its own whole-branch review |
| `7c9a85cc85` | `e40f1cb53b` | 2026-09-19 The menu bar mark is the mark the product ships |
| `7a395744b0` | `e91103d629` | 2026-09-19 The Terminal is the surface the design draws, and the well's accent stops lying |
| `e4fc89e1e1` | `cd509442d1` | 2026-09-19 The frame stops carrying what the design does not draw, and a pill learns it has two registers |
| `42898ec07c` | `17cbc43c21` | 2026-09-19 The composer is two rows, a role's ink is the role's, and a document that counted stopped guessing |
| `99199e5596` | `1d1e6cfc37` | 2026-09-19 The well is its column, and a measurement stops being ellipsed into a different number |
| `60a0070678` | `bc9997434e` | 2026-09-19 A pane says when it cannot draw the Blocks it is recording, and a Role can exist |
| `adfdf4a4f5` | `7525980f39` | 2026-09-20 The design file is the one the owner is editing |
| `66ef05c293` | `d915c483d5` | 2026-09-20 The Block header stops offering a fold this architecture cannot perform |
| `f4c9fd590f` | `0f17f74782` | 2026-09-26 The design was re-checked rather than assumed, and it has not moved |
| `6e72644135` | `7188093986` | 2026-09-26 The component sheet is the one the owner is editing |
| `63773ffe22` | `d4e002a130` | 2026-09-26 A photograph of a UI change no longer costs a rebuild of the host |
| `f4d0a10449` | `4a5c3a9696` | 2026-09-26 The list records what the first photographs with a live Thread found |
| `830ef2ec01` | `7ff6be3bad` | 2026-11-07 The remaining v3 work is 33 spec-kit specs, each read against the tree |
| `f95511b841` | `f595b2602f` | 2026-11-07 A handoff packet keeps each command's own output and every failure |
| `76733972b6` | `16aaa2ae0b` | 2026-11-07 Tervin Rules read a wrapped command as the command it runs, and a request can demand a person |
| `87608c12b3` | `cb4dd61775` | 2026-11-07 An ACP agent on another protocol is refused, and Claude's hook blocks when Tervin cannot answer |
| `ee0cd8749b` | `e8b45c2e90` | 2026-11-07 Codex runs over its app-server, and each command it asks to run outside its sandbox comes to a person |
| `5b7237b86d` | `12b56af03d` | 2026-11-07 The approval sheet offers only what a request takes, and a held hook says it is denied |
| `8dd2cf6aa7` | `1c671c703b` | 2026-11-07 The TODO records what of specs 027 to 033 landed, and what found its way in alongside |
| `18e7e5daa3` | `6df294bcfb` | 2026-11-07 Two owner decisions are recorded: ctl may allow behind a confirmation, and ACP 2 comes per agent |
| `d4d0eba81d` | `df84b93c5a` | 2026-11-07 A refusal read from a handoff packet stays the packet's claim on every later hop |
| `f859cdaa42` | `0f25e828d9` | 2026-11-07 The handoff redesign records what it needs from the agent interface |
| `44b3a81cbd` | `d03358b5af` | 2026-11-07 A plan: every sent prompt names its event, and a failed send says how far it got |
| `60de91066c` | `314db0cf75` | 2026-11-07 A sent prompt names the one event it produced, and a failed send says how far it got |
| `3d211e8970` | `cae43c6f5e` | 2026-11-07 The Orbit goal for spec 028's handoff send |
| `12f92343de` | `02ec2c529c` | 2026-11-07 The Claude Code goal for spec 028's handoff send, with Codex and Muse reviewing |
| `205f16f3c1` | `2797edb1b1` | 2026-11-07 028 stage 1: Tervin keeps the packet it prepared, and a packet fits or says why not |
| `3cf1a10701` | `a3642bce53` | 2026-11-07 028 stage 1, after Muse's review: one read for the packet, and every loss in `cut` |
| `c7b0c7d0c0` | `1ed07f82f9` | 2026-11-07 The Codex app-server claims a turn in one step, and a dropped send releases it |
| `558a93e697` | `c11d0d5829` | 2026-11-07 028 stage 2: a packet is sent byte for byte, with a receipt only when it went |
| `0456bbfe1f` | `2ab0a43c76` | 2026-11-07 028 stage 3: "a packet Tervin built" is said only on a receipt's word |
| `e585f0ba24` | `af00139099` | 2026-11-07 028 stage 2, after Muse's review: a failed send says only what is known, and the command is driven |
| `321e08bf91` | `3a0ef1be1b` | 2026-11-08 028 stage 4: Hand off opens the packet in its own window, and the build's feedback is filed |
| `a64cd883e6` | `cadfb835d3` | 2026-11-08 028 stage 3, after Muse's review: a forged receipt sentence is escaped, and edited wins |
| `a9fa13e5f3` | `82f82d8c6f` | 2026-11-08 028 stage 4, after Muse's review: the window cannot change under a send, and a late packet waits |
| `370afdc391` | `37a89ec292` | 2026-11-08 028: the redesign records every review finding of the four stages and where it went |
| `dfda638e29` | `acbc460348` | 2026-11-08 028: Muse's confirming review of stage 4 is GO; its one new P3 is recorded |
| `102d41f8cd` | `3e1c02094d` | 2026-11-08 028: every list item in a packet is escaped, and a packet's task outranks a launch title |
| `3ec49bb212` | `da722bb49a` | 2026-11-08 028: a refused action keeps its exact words across hops |
| `c3e76cf4df` | `67fd821845` | 2026-11-08 028 stage 4: clearing Thread history closes the window, and "Sending to" names where it went |
| `67777cdacc` | `bf0dfd13d3` | 2026-11-08 028: every agent name is one escaped line, and the window never swaps or drops a choice silently |
| `8935a150b4` | `fda73f309d` | 2026-11-08 028 stage 5: every test line says who saw it |
| `acec0b6bef` | `40e240645a` | 2026-11-13 028 stage 5 follow-up: no Thread event closes a terminal's Block, and a dead agent's commands end |
| `a525d3b4f7` | `bdc08e670b` | 2026-11-13 028 stage 5: Tervin claims a kill only when it made one |
| `18b4be3f9e` | `728367e006` | 2026-11-13 028 stage 6: a packet ends by naming its format, and only the format is read back |
| `1baf776bd9` | `d3d6494fbb` | 2026-11-13 028 stage 6: an unknown packet format is said only when one is named |
| `b7ba3617ae` | `56f91627c5` | 2026-11-14 028 stage 7: a Stint packet is shown as Stint's |
| `7001d81ccc` | `be48840b71` | 2026-11-14 028 stage 7 follow-up: no Stint string starts a line of its own |
| `29adc2abbc` | `6bc56256a4` | 2026-11-14 028: handover after stage 7 |
