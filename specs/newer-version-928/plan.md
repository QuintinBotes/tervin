# Tervin says when a newer version exists (#928)

A notice only: nothing is downloaded, installed or replaced.

## The request

`GET https://api.github.com/repos/QuintinBotes/tervin/releases/latest`, from the host, with the HTTP
client `tervin-app` already has. The address is a constant. No proxy, no redirect, no retry, no
cookie, no token, no body. Two headers are fixed: `Accept: */*` and `User-Agent: release-check`,
which GitHub requires in some form and which carries neither this build's version nor the machine.
At most 1 MiB and 10 seconds. Any status but 200 is a failed check, a redirect included: it would
name an address Tervin did not choose. If the repository moves, the check says it failed.

**What is read:** `tag_name`, and only where it is exactly `v` and three numbers. Nothing else in
the reply is kept, shown or logged.

## When

Off until the switch in Settings, Advanced, About is on. While on, the host looks every ten minutes
at one stored row and asks at most once in 24 hours, counted from the last time it asked, answered
or not, and across restarts, by this Mac's clock; a clock set back starts
the day again and sends nothing. Releases came days apart at their fastest, so asking more often would
only tell GitHub more often that this machine is on. Check now, which is a person's press, is not
held to the day. Neither route sends anything while the switch is off.

The row is claimed (`kv_swap`) before the request goes, so two Tervin processes on one database send
one automatic request, and a crash in the middle does not ask again. The row is read again as the
request goes, and the answer is written only over that claim, so an answer that arrives after the switch went off is dropped.

## The answers

| Answer | When |
|---|---|
| not checked yet | nothing has been asked since the switch went on |
| newer | the release's number is higher than this build's |
| none newer | equal, or this build's is higher, which is said as "ahead" and never as out of date |
| could not check | no connection, a status, too large, too slow, a reply or a version that cannot be read, or a check that never finished, each with its reason |

The row keeps the release's number and not the comparison, so a build updated since is compared
again by its own number. A build from source can hold newer code than its number says; the notice
says that Tervin compares numbers only.

## The protected surface: three IPC commands

- `newer_version_read`: the switch, this build's version, when it last asked, and the answer.
- `newer_version_switch { on }`: writes the switch and sends nothing.
- `newer_version_check`: one request, refused while the switch is off. No argument, so the window
  cannot choose the address.

`settings_set` refuses the row's key, and `settings.toml` has no way to it. **No schema change**: one
row in `kv`.

## The notice

In About beside the version, and one line beside the version in the More menu when a newer release
is known. Not the attention colour, no toast, no banner, no sidebar row. It shows the parsed number,
the fixed releases address as text, the README's build commands, and what a restart ends:

- Threads do not carry on (README, "A Thread does not survive the window"). Quitting closes the
  agents' connection and does not wait for their processes, so the notice does not say they ended;
- port forwards, gates, sidecars, reviews and partner runs are stopped (`RunEvent::Exit` in `lib.rs`);
- shells in panes end, unless `tervin daemon` holds them;
- a build whose daemon protocol differs cannot use the running daemon, and stopping that daemon ends
  the shells it holds (`ClientError::VersionSkew`).

## Not done

Downloading or installing, a channel of prereleases, release notes, a notification.
