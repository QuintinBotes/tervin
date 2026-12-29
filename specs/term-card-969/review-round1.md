# Review, round 1 (Codex, gpt-6.3-astra, read-only, of the built diff): NO-GO

The one review this change gets. What each finding was and what was done.

| # | Finding | Introduced | Done |
|---|---|---|---|
| P1 | `block_export` wrote output stored in part (a disk that filled) with no word of it | yes | fixed: the byte count is checked and the file says there may be more |
| P2 | `write_export` trimmed the destination, so `report.txt ` was written over `report.txt` | no | fixed for all three exports |
| P2 | `sudo` was offered for `printf -v`, a builtin | yes | fixed: the list is what zsh and bash print as theirs |
| P2 | An alias defined in the pane after Tervin read the shell's is not known | yes | stands: nothing tells Tervin of it; said where `sudoLine` is |
| P2 | A line could be typed into a program whose record had not arrived | yes | fixed: the command's own start mark is asked first |
| P2 | A superseded pattern could answer the next one | yes | fixed (#970) |
| P2 | Inverting after a step gave "Match 2" of 1 | yes | fixed (#970) |
| P2 | Filtering replaced the card's rows and read past its bound | yes | fixed (#970) |
| P2 | A filtered card hid the line the pane's own find stood on | yes | fixed (#970) |
| P3 | An agent's excerpt was said to have reached the capture limit | yes | fixed: the sentence is true of both |
| P3 | A worker's failure stayed on screen over later answers | yes | fixed (#970) |
| P3 | Copies of several commands could be out of order within one second | yes | fixed |
| P3 | Copy output refused output of spaces alone | yes | fixed |
