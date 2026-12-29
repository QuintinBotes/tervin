# T001: what was seen

2026-12-28, macOS 27.3.1 (26C91). A throwaway Swift program, not in this repository, run three times from one build:
once to set and seal, once to open and read, once to delete the key. The page came from a local test server on
loopback. No real site was used.

**It works.** A cookie and local storage set in one process came back in a second one, through one encrypted file
whose key was in the Keychain.

## In the second process

| Set in the first | Second process |
|---|---|
| Cookie with an end date, `HttpOnly`, `SameSite=Lax` | Sent to the server with the first request. Its marks were kept |
| Cookie with an end date, `Secure`, `HttpOnly`, `SameSite=Strict`, for another site | Read back from the cookie store with its marks. Never sent, since no such site exists |
| Cookie without an end date | Not kept, on purpose (FR-006) |
| Local storage of the page | Read by the page |
| Local storage of a frame from another site inside that page | Read by the frame |
| IndexedDB | Refused by WebKit: "This API does not support fetching" |

The page's data was handed out as 206 bytes in which the value could be read in clear, so the seal is what hides it.
The sealed file held none of the names or values. With one bit changed it did not open. `restoreData:` answered
an error for bytes that are not its own.

The Keychain added, read and deleted the item with no question, from one build of one program. macOS was told to
refuse instead of asking. The item had a name of its own and is gone: a read after the delete found nothing.

## On disk meanwhile

- The store said it is not persistent. While the page was open, neither the program nor WebKit's page and network
  processes had a file open for writing, other than the trial's own output.
- WebKit made folders and two files under the program's name: its own list of tracking rules
  (`~/Library/WebKit/<name>/ContentRuleLists/`) and that list's version in a preferences file. The folders in the
  temporary and cache directories were empty.
- Neither file held a site's name, a cookie or a stored value, in UTF-8 or UTF-16.

No window was shown and the program in front stayed the same.

## Not tried

- macOS 26.
- Any real site, and so which sites stay signed in.
- What macOS shows when a program with another identity asks for the item, or the same program after a rebuild.
- Memory written out by macOS itself (swap, a crash report), and folders not named after the program.
- Cookies a site keeps per containing page (`Partitioned`), and more than a few hundred bytes of local storage.
- The first run compared the page's own server only over plain `http` on loopback.
