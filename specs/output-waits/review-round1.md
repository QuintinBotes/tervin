# Review, round 1

One read-only correctness review of the built diff by Codex (`gpt-6.3-astra`), of source only. Verdict:
NO-GO, one P1, seven P2, two P3. No second review was asked for.

| # | Finding | What was done |
|---|---|---|
| 1 | P1. A window that answers and draws nothing is let a batch more at each lapsed lease, which adds up past xterm's limit | Fixed. The host takes the lease again itself and asks the window with a message, not with output. `a_window_that_answers_and_draws_nothing_is_sent_nothing_more` |
| 2 | P2. A hold sent to the daemon waits behind the request the daemon is answering | Narrowed. The one that could take for ever, closing a program that had closed its terminal, no longer does (6). Left: some 30 MB would have to arrive during one slow spawn. A loss is then said in the notice |
| 3 | P2. In the daemon's queue a busy pane makes a quiet one wait | Fixed. Only a pane with over 64 KiB in the queue waits. `a_quiet_pane_beside_a_busy_one_is_not_made_to_wait_with_it` |
| 4 | P2. Several panes' reads under way, with many titles in them, can pass the 8 MiB bound | Bound raised to 32 MiB. No test of its own |
| 5 | P2. A client reading one large frame slowly is ended as one that stopped | Fixed. Frames are written in pieces and each counts. `a_client_that_reads_one_large_frame_slowly_is_not_taken_for_one_that_stopped` |
| 6 | P2, there before and made wider. Closing a program that had closed its terminal blocks the registry, and now every pane's output | Fixed at both locks. `closing_a_program_that_closed_its_terminal_ends_it_and_holds_nobody_up` |
| 7 | P2, there before. The window's exit line can be drawn before the last output | In part: the line now goes behind output held for the image decoder. Left: the exit is an event apart from the output's channel, and a large last message is fetched by the page on its own |
| 8 | P2. Up to 16 withheld bytes are counted as parsed | Left. They are at most 16 bytes against a mark of 16 MiB, and are written with the next output |
| 9 | P3. Channel numbers are random per window, so two could be the same | Left: one in four thousand million for each pair |
| 10 | P3. A test drops what came before the answer to its spawn | Fixed |
