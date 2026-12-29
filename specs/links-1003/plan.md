# Links open in the app you choose, and three more `tervin://` links (#1003): plan

Read in the code on 2026-12-28: a web address always goes to the default browser, and `tervin://` has
`project` and `thread` only. Both boxes are missing.

## New commands

| Command | Module | What it does |
|---|---|---|
| `web_link_rules` | `web_links.rs` | The rules, each with whether its app is still there |
| `web_link_rule_choose` | `web_links.rs` | The host asks for the app that opens a site, and stores the rule |
| `web_link_rule_remove` | `web_links.rs` | Removes a rule |
| `web_link_open` | `web_links.rs` | Opens an address by its rule; `false` when no rule matches |
| `link_next` | `opened_links.rs` | The next `tervin://` link held for the calling window |

## Web addresses

- A rule is a site and an application bundle a person picked in the open dialog. A site is a host
  (`github.com`), a host and those under it (`*.example.com`), and either with a port or a path in
  front (`github.com/acme`, whole segments). The most exact rule wins, so their order means nothing.
- The address is parsed once. Its parsed host is matched and that same parsed text is handed over, so
  `https://github.com@evil.example/` is `evil.example` to both. Only `http` and `https`.
- Started as `/usr/bin/open -a <bundle> <address>`, an argument vector, from `/`, never a shell.
- No rule: `false`, and the window opens the default browser as it did.
- The app is gone, or macOS would not open the address in it: a macOS alert says which and offers the
  default browser. An alert and not a sheet of Tervin's, because three places open addresses and the
  quick terminal's window has no overlays.
- `settings.toml` refuses `web_links` by name, as it does `editor_command`: a file a program can write
  must not name a program Tervin starts. The row is refused to `settings_set`.

## `tervin://tab/<path>`, `tervin://layout/<name>`, `tervin://settings/<page>`

- `Navigation` gets three variants, each naming something that exists. No variant carries a command,
  and a query and a fragment stay refused on every verb.
- `tab`: the containment a project link has (project or home, symlinks resolved, a directory). The home
  folder itself is allowed: a tab there makes nothing the project. The tab is a plain login shell and
  not the default profile, whose program can be an agent (review), and nothing is typed.
- `layout`: one saved layout of exactly that name; none or two is refused. The window always puts it in
  the sheet of #982, also a layout with no question and one with no command, with every folder, program
  and command shown. The focus starts on the button that closes, so a Return typed as it appears opens
  nothing. A layout with no question has its commands offered and not run, as when it is opened by hand.
  With anything else open no held link is shown, and a notice says so: a link must not change a sheet,
  or the pane a sheet would type into, under a press.
- `settings`: a page's id out of a list the host holds and a test compares with the page. It shows the
  page and changes nothing.
- A link that launches Tervin arrives before the window listens. Everything but a project is held in the
  host until the window asks, after its session is back. This also mends a Thread link at launch.

## Not in it

A layout committed in a project's `.tervin/`, which waits for that project's consent. Rules for `mailto:`.
A command that copies a link.
