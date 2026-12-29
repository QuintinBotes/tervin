//! What the webview is allowed to do, asserted rather than reviewed.
//!
//! `capabilities/default.json` is compiled into the binary by `tauri-build`, and
//! nothing at runtime narrows it: a permission listed there is granted to the web
//! content for the life of the process. That makes it the one file in this repository
//! where a careless line is a security change, and also the one file where nothing
//! checks the *meaning* — an over-broad scope builds perfectly and ships.
//!
//! It carried `opener:allow-open-path` scoped to `{"path": "**"}`, which let the
//! webview hand any path on disk to the system's default application. A scope cannot
//! express "inside the project", because it is static JSON and the project root is
//! chosen at runtime, so the grant moved to `commands::open_path` — which runs where
//! the root is known and asks before leaving it.
//!
//! The other half of the same surface is the content security policy in
//! `tauri.conf.json`. `capabilities/default.json` decides which Tauri commands the web
//! content may call; the policy decides where it may send bytes on its own, without
//! going through a command at all. "Tervin never sends anything the user did not
//! attach" is a promise about the Rust side; `connect-src` is the only thing that
//! makes it true of the JavaScript side as well, and nothing else in the repository
//! reads it.
//!
//! What the policy cannot do belongs next to what it does: it governs subresource
//! fetches and form submissions, not top-level navigation. Nothing asserted here stops
//! the webview being navigated away to a remote page. `activateLink` hands external
//! urls to the system browser rather than the webview, and Tauri offers a navigation
//! handler that this app does not yet install — a gap, stated rather than implied.
//!
//! There are two capability files since the quick terminal (spec 035): `default.json` for
//! the workspace window and `quick.json` for the quick terminal's, each bound to one label
//! and audited here. Every check that reads a grant walks every file in the directory,
//! because `tauri-build` compiles every file in it.
//!
//! Deliberately a static check on the files' own text. It reads the same bytes
//! `tauri-build` reads, which is what makes it an assertion about the shipped binary
//! rather than about a copy of the intent.
//!
//! The last section is the other thing "capability" means in this repository: what a
//! *runtime* claims it can do. It lives here because it is a claim about the whole
//! workspace rather than about one crate — every adapter's answer, walked from the
//! registry the app itself builds — and this crate is the only one that can see them
//! all at once.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use tervin_core::CapabilityLevel;

/// Every permission this capability grants, with the reason it is here.
///
/// The list is the audit. A grant with no caller is either dead or a feature nobody
/// wired up, and both are worth failing a build over — the same argument
/// `components/reachable.test.ts` makes about components, applied to the surface that
/// has security consequences.
const AUDITED: &[(&str, &str)] = &[
    (
        "core:default",
        "the frontend baseline: invoke, the IPC channel, path and event plumbing",
    ),
    (
        "core:event:allow-listen",
        "api.on() in ui/src/lib/api.ts, which every pushed event goes through",
    ),
    (
        "core:event:allow-unlisten",
        "the unlisten function api.on() returns, called on unmount",
    ),
    (
        "core:window:allow-start-dragging",
        "data-tauri-drag-region on the top bar in ui/src/shell/TopBar.tsx",
    ),
    (
        "core:webview:allow-set-webview-zoom",
        "setInterfaceZoom in ui/src/lib/api.ts, for the Interface size setting (#977). It \
         scales a page and reads nothing. The command takes a webview's label, so a workspace \
         window could scale any other window of the app, the quick terminal's included",
    ),
    (
        "opener:allow-open-url",
        "activateLink in ui/src/components/TerminalPane.tsx, followTarget in \
         ui/src/components/MarkdownView.tsx, and the three rows that leave the window in \
         ui/src/shell/Identity.tsx. The second caller opens a link in a rendered \
         markdown document — including a .tervin/notebooks/ file, which arrives with a \
         clone and is readable without consent — so its urls come from a committed file \
         rather than from what a program printed. The scope is still right for it: \
         linkTarget in ui/src/lib/markdown.ts refuses every scheme but http, https and \
         mailto, and hands a relative path to commands::open_path instead. The third is \
         the narrowest of the three and worth saying why: the menu opens fixed https \
         constants this repository ships, so nothing a program printed and nothing a \
         cloned file carries can reach it — the url is never composed from input",
    ),
    (
        "dialog:allow-open",
        "chooseProject in ui/src/App.tsx and the theme-file picker in \
         ui/src/components/ThemeEditor.tsx. Both are choosers: the dialog returns a path \
         and reads nothing, so each widens what the user can point at and not what the \
         webview can reach on its own. What is then done with the path is a command with \
         a bound of its own, commands::theme_import, audited at the top of commands.rs",
    ),
    (
        "dialog:allow-save",
        "the export destination picker in ui/src/components/Workflows.tsx, \
         ui/src/components/Notebook.tsx and ui/src/terminal/cardactions.ts. A chooser in the \
         same sense — it returns a path and writes nothing — and the write it leads to is \
         commands::workflow_export or commands::notebook_export, whose contents are always a \
         document .tervin/ already holds, or commands::block_export, whose contents are one \
         recorded Block's",
    ),
];

/// Every permission the quick terminal's capability grants, with the reason it is here.
///
/// Its own list rather than a subset of [`AUDITED`] read off that one, because the reasons
/// differ: the quick window runs `ui/src/quick.tsx` and one `TerminalPane`, so a grant whose
/// only callers are elsewhere in the workspace has no business here.
const QUICK_AUDITED: &[(&str, &str)] = &[
    (
        "core:default",
        "the frontend baseline: invoke, the IPC channel, path and event plumbing",
    ),
    (
        "core:event:allow-listen",
        "api.on() in ui/src/lib/api.ts, which TerminalPane subscribes through",
    ),
    (
        "core:event:allow-unlisten",
        "the unlisten function api.on() returns, called when the pane unmounts",
    ),
    (
        "opener:allow-open-url",
        "activateLink in ui/src/components/TerminalPane.tsx, a link a program printed",
    ),
];

/// Each file under `capabilities/`, the one window it is bound to, and its audit.
///
/// `tauri-build` compiles every file in the directory, so a file missing from this table is
/// a grant nothing here reads; `every_capability_file_is_in_the_audit` fails on one.
/// A grant and the reason it is granted.
type Audit = &'static [(&'static str, &'static str)];

const CAPABILITY_FILES: &[(&str, &str, Audit)] = &[
    // Every workspace window: `main`, and the `main-2`, `main-3` ⇧⌘N opens (#330), with one
    // grant between them, so no window has a permission another lacks.
    ("default.json", "main,main-*", AUDITED),
    ("quick.json", "quick", QUICK_AUDITED),
];

/// The schemes the two callers can actually produce.
///
/// `http` and `https` from the url pattern in ui/src/lib/links.ts, `http` again for a
/// detected port, and `mailto` for an email match. `linkTarget` in ui/src/lib/markdown.ts
/// admits exactly the same three from a document's links and refuses the rest by name.
/// Anything else — `file:`, a custom scheme registered by some other application — is not
/// something Tervin asks for, so it is not something the webview may ask for.
const EXPECTED_URL_SCOPE: &[&str] = &["http://*", "https://*", "mailto:*"];

/// Where a grant's callers are, so the audit above cannot quietly stop describing them.
///
/// `every_granted_permission_has_a_caller` compares identifiers and nothing else, which
/// is how `opener:allow-open-url` came to have a second caller — a link in a rendered
/// markdown document — that neither the list nor the capability file mentioned. A
/// reviewer asking "what can reach the system browser" was reading a list with a route
/// missing from it, and nothing failed.
///
/// One entry, and the limit is honest rather than a start: `openUrl` is imported under
/// its own name everywhere it is used, so the files that call it can be found by reading
/// the source. `dialog:allow-open` and `dialog:allow-save` are `open` and `save` from one
/// module, both aliased at each call site (`chooseProject`, `chooseDestination`) — a text
/// search for them would find whatever a future caller decided to call it, or nothing at
/// all, and a check that can silently match nothing is worse than no check.
const CALLERS: &[(&str, &str)] = &[("opener:allow-open-url", "openUrl(")];

/// Files under `ui/src` that are the product rather than its tests.
///
/// Each one paired with the path the audit would write it as, which is the repository's
/// own spelling — `ui/src/components/MarkdownView.tsx` — rather than this machine's.
fn ui_sources() -> Vec<(PathBuf, String)> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../ui/src");
    let mut found = Vec::new();
    let mut stack = vec![root.clone()];
    while let Some(dir) = stack.pop() {
        let entries = std::fs::read_dir(&dir)
            .unwrap_or_else(|e| panic!("{} could not be read: {e}", dir.display()));
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
                continue;
            }
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or_default();
            // A test that mocks `@tauri-apps/plugin-opener` calls the same function name
            // and reaches no capability at all.
            if name.contains(".test.") {
                continue;
            }
            if name.ends_with(".ts") || name.ends_with(".tsx") {
                let inside = path
                    .strip_prefix(&root)
                    .expect("every path here was built from the root")
                    .to_string_lossy()
                    .into_owned();
                found.push((path, format!("ui/src/{inside}")));
            }
        }
    }
    assert!(
        !found.is_empty(),
        "{} held no sources — the scan is broken, and every check over it is vacuous",
        root.display()
    );
    found
}

#[test]
fn the_audit_names_every_file_that_reaches_a_granted_permission() {
    for (identifier, needle) in CALLERS {
        let reason = AUDITED
            .iter()
            .find(|(id, _)| id == identifier)
            .map(|(_, reason)| *reason)
            .unwrap_or_else(|| panic!("{identifier} is in CALLERS and not in AUDITED"));
        let description = capability()["description"]
            .as_str()
            .expect("the capability file has no description")
            .to_string();

        for (path, named) in ui_sources() {
            let text = std::fs::read_to_string(&path)
                .unwrap_or_else(|e| panic!("{} could not be read: {e}", path.display()));
            if !text.contains(needle) {
                continue;
            }
            assert!(
                reason.contains(&named),
                "{named} calls {needle} and the AUDITED entry for {identifier} does not \
                 name it. A second caller is a second thing that can reach this \
                 permission, and the list is the audit.",
            );
            assert!(
                description.contains(&named),
                "{named} calls {needle} and the description in {} does not name it. That \
                 field is where the reasoning lives, because JSON takes no comments.",
                capability_path().display()
            );
        }
    }
}

fn capabilities_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("capabilities")
}

fn capability_path() -> PathBuf {
    capabilities_dir().join("default.json")
}

fn capability() -> serde_json::Value {
    capability_at(&capability_path())
}

fn capability_at(path: &std::path::Path) -> serde_json::Value {
    let text = std::fs::read_to_string(path)
        .unwrap_or_else(|e| panic!("{} could not be read: {e}", path.display()));
    serde_json::from_str(&text)
        .unwrap_or_else(|e| panic!("{} is not valid JSON: {e}", path.display()))
}

/// Every `.json` under `capabilities/`, which is what `tauri-build` compiles in.
fn capability_files() -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(capabilities_dir())
        .expect("capabilities/ could not be read")
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .collect();
    files.sort();
    // Guard first: an empty read would make every loop over it vacuously true.
    assert!(
        files.len() >= 2,
        "found {files:?} under capabilities/; the scan is broken"
    );
    files
}

/// Each entry of a file's `permissions`, which Tauri accepts as either a bare identifier
/// or an object carrying a scope.
fn permissions_at(path: &std::path::Path) -> Vec<serde_json::Value> {
    capability_at(path)["permissions"]
        .as_array()
        .unwrap_or_else(|| panic!("{} has no permissions array", path.display()))
        .clone()
}

fn identifiers_at(path: &std::path::Path) -> BTreeSet<String> {
    permissions_at(path)
        .iter()
        .map(|entry| match entry {
            serde_json::Value::String(id) => id.clone(),
            other => other["identifier"]
                .as_str()
                .unwrap_or_else(|| panic!("a permission entry has no identifier: {other}"))
                .to_string(),
        })
        .collect()
}

#[test]
fn the_capability_file_grants_no_unbounded_path_glob() {
    for path in capability_files() {
        no_unbounded_path_glob(&path);
    }
}

fn no_unbounded_path_glob(path: &std::path::Path) {
    let permissions = permissions_at(path);
    // Guard first: an empty read would make every assertion below vacuously true and
    // report success while checking nothing at all.
    assert!(
        !permissions.is_empty(),
        "{} parsed to no permissions — the scan is broken",
        path.display()
    );

    assert!(
        !identifiers_at(path).contains("opener:allow-open-path"),
        "opener:allow-open-path is granted again. A capability scope is static and the \
         project root is not, so this grant cannot be narrowed to the project — it can \
         only be `**` or a fixed path. Use commands::open_path instead."
    );

    for entry in &permissions {
        let identifier = entry["identifier"].as_str().unwrap_or("<bare identifier>");
        for scope in entry["allow"].as_array().into_iter().flatten() {
            let Some(path) = scope["path"].as_str() else {
                continue;
            };
            assert!(
                path != "**" && path != "*",
                "{identifier} allows path {path:?}, which is every file the user can \
                 read. Name the paths, or move the decision to a command that knows \
                 the project root."
            );
        }
    }
}

#[test]
fn every_capability_file_is_in_the_audit_and_bound_to_its_one_window() {
    let mut bound: BTreeMap<String, String> = BTreeMap::new();
    for path in capability_files() {
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let (_, window, _) = CAPABILITY_FILES
            .iter()
            .find(|(file, _, _)| *file == name)
            .unwrap_or_else(|| {
                panic!(
                    "capabilities/{name} is compiled into the binary and is not in \
                     CAPABILITY_FILES, so nothing here audits what it grants"
                )
            });
        let windows: Vec<String> = capability_at(&path)["windows"]
            .as_array()
            .unwrap_or_else(|| panic!("{name} binds no windows"))
            .iter()
            .map(|w| w.as_str().unwrap_or_default().to_string())
            .collect();
        assert_eq!(windows.join(","), *window, "{name}");
        // Tauri merges every capability bound to a label, so one label in two files is a
        // window holding the union of both, which neither file says.
        if let Some(other) = bound.insert(window.to_string(), name.clone()) {
            panic!("{window} is bound by both {other} and {name}");
        }
    }
}

#[test]
fn every_granted_permission_has_a_caller() {
    for (file, _, audit) in CAPABILITY_FILES {
        let granted = identifiers_at(&capabilities_dir().join(file));
        let audited: BTreeSet<String> = audit.iter().map(|(id, _)| id.to_string()).collect();

        let unaudited: Vec<&String> = granted.difference(&audited).collect();
        assert!(
            unaudited.is_empty(),
            "{:?} is granted by {file} and is not in its audited list in this test. Add \
             it with the file and function that calls it, or take the grant out.",
            unaudited
        );

        let stale: Vec<&String> = audited.difference(&granted).collect();
        assert!(
            stale.is_empty(),
            "{:?} is listed for {file} but no longer granted there. Remove it so the list \
             keeps describing the file.",
            stale
        );
    }
}

#[test]
fn the_url_scope_admits_only_the_schemes_the_ui_produces() {
    for path in capability_files() {
        url_scope_is_the_ui_schemes(&path);
    }
}

fn url_scope_is_the_ui_schemes(path: &std::path::Path) {
    let permissions = permissions_at(path);
    let open_url = permissions
        .iter()
        .find(|entry| entry["identifier"].as_str() == Some("opener:allow-open-url"))
        .expect(
            "opener:allow-open-url is granted without a scope, or not at all. Without a \
             scope the plugin denies every url, so `openUrl` silently stops working; \
             with `opener:default` it would quietly allow tel: as well.",
        );

    let allowed: Vec<&str> = open_url["allow"]
        .as_array()
        .expect("opener:allow-open-url has no allow list")
        .iter()
        .map(|scope| {
            scope["url"]
                .as_str()
                .unwrap_or_else(|| panic!("a url scope entry has no url: {scope}"))
        })
        .collect();

    assert_eq!(allowed, EXPECTED_URL_SCOPE);
}

// ---------------------------------------------------------------------------
// The content security policy.
// ---------------------------------------------------------------------------

/// The policy a packaged build is served.
const PRODUCTION: &str = "csp";

/// The policy that applies while the app is pointed at the Vite dev server. It never
/// reaches a user, which is exactly why it is the one that drifts.
const DEVELOPMENT: &str = "devCsp";

/// Sources that name somewhere on this machine, and the reason each one is that.
///
/// Anything not on this list and not a quoted keyword is a host, and a host is a way
/// off the machine — which is the whole question this file exists to answer.
const LOCAL_SOURCES: &[(&str, &str)] = &[
    (
        "ipc:",
        "Tauri's own IPC scheme. The webview resolves it through a custom scheme \
         handler registered by this process, so a request on it is answered inside the \
         process rather than on the network",
    ),
    (
        "http://ipc.localhost",
        "the same IPC channel, spelled the way platforms that cannot register a custom \
         scheme spell it. RFC 6761 reserves .localhost for loopback, so even a request \
         that got as far as the resolver could not leave the machine",
    ),
];

/// What the development policy adds, and the whole of what it may add.
const DEV_ONLY_SOURCES: &[(&str, &str)] = &[
    (
        "http://localhost:5173",
        "the Vite dev server, which is build.devUrl in this same file",
    ),
    (
        "ws://localhost:5173",
        "its hot-reload socket, on the port vite.config.ts pins with strictPort",
    ),
];

/// Every source in either policy that relaxes it, and what stops working without it.
///
/// JSON takes no comments and Tauri's config schema rejects an unknown key, so a `"//"`
/// sibling in `tauri.conf.json` would fail the build rather than document it. The
/// reasons live here instead, which is where a reader with a question about the policy
/// is already standing, and which fails when a token is added without one.
///
/// `'unsafe-eval'` used to sit in the development policy and does not any more.
/// Nothing in the dev pipeline evaluates a string: Vite's dev client, the React
/// Refresh runtime shipped by `@vitejs/plugin-react`, and React's own development
/// build contain no `eval` and no `new Function`. It was removed rather than
/// explained, because a token nobody can name a use for is a token nobody is
/// defending.
const UNSAFE_SOURCES: &[(&str, &str, &str, &str)] = &[
    (
        PRODUCTION,
        "script-src",
        "'wasm-unsafe-eval'",
        "@xterm/addon-image decodes sixel and iTerm2 inline images with a WebAssembly \
         module it compiles from bytes inlined in its own bundle. Under script-src \
         'self' alone the webview refuses to compile it and every image a program \
         draws in the terminal silently fails to appear. TerminalPane.tsx loads that \
         addon on every renderer but dom, and nothing else in the bundle touches \
         WebAssembly, so this token buys inline images and nothing else.",
    ),
    (
        PRODUCTION,
        "style-src",
        "'unsafe-inline'",
        "xterm.js styles itself with two <style> elements it creates at runtime: one \
         holding the row dimensions, one holding the theme's foreground, cursor, bold \
         and italic rules, which it rewrites whenever applyAppearance in \
         TerminalPane.tsx changes term.options.theme. \
         Terminal.open() builds a DomRenderer before any addon can replace it, so both \
         appear on every pane. Blocked, the dom renderer loses its default foreground \
         colour, its cursor and its bold and italic rules — and dom is where the \
         webgl → canvas → dom fallback puts a machine whose GPU has already crashed. \
         The alternative is a nonce, and xterm has no way to stamp one onto elements \
         it creates itself.",
    ),
    (
        DEVELOPMENT,
        "script-src",
        "'unsafe-inline'",
        "@vitejs/plugin-react injects the React Refresh preamble into index.html as an \
         inline <script type=module>. Blocked, window.$RefreshReg$ is never defined and \
         the first transformed module throws \"can't detect preamble\", so the dev app \
         opens a blank window. A packaged build is served the production policy, which \
         has no such token.",
    ),
    (
        DEVELOPMENT,
        "script-src",
        "'wasm-unsafe-eval'",
        "the same inline images as the production policy: the dev server serves the \
         same addon, and images that work in a build but not in development are a bug \
         report nobody can reproduce.",
    ),
    (
        DEVELOPMENT,
        "style-src",
        "'unsafe-inline'",
        "the same two xterm elements, plus Vite's dev client, which serves every \
         stylesheet by creating a <style> element rather than linking one. Blocked, \
         the dev app starts with no styling at all.",
    ),
];

fn config_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tauri.conf.json")
}

fn policy(field: &str) -> String {
    let path = config_path();
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("{} could not be read: {e}", path.display()));
    let config: serde_json::Value = serde_json::from_str(&text)
        .unwrap_or_else(|e| panic!("{} is not valid JSON: {e}", path.display()));
    config["app"]["security"][field]
        .as_str()
        .unwrap_or_else(|| panic!("{} has no app.security.{field}", path.display()))
        .to_string()
}

/// `directive source source; directive source` split into directive and sources.
fn directives(field: &str) -> BTreeMap<String, Vec<String>> {
    let mut parsed = BTreeMap::new();
    for clause in policy(field).split(';') {
        let mut words = clause.split_whitespace();
        let Some(name) = words.next() else {
            continue;
        };
        // Directive names are case-insensitive; source expressions are not, so only
        // the name is folded.
        parsed.insert(
            name.to_ascii_lowercase(),
            words.map(|source| source.to_string()).collect(),
        );
    }

    // Guard first: a renamed field or a policy that stopped being one would make every
    // assertion below vacuously true and report success while checking nothing.
    assert!(
        !parsed.is_empty(),
        "app.security.{field} parsed to no directives — the scan is broken"
    );
    parsed
}

/// The sources in `directives` that name a host `local` does not vouch for.
///
/// Returned rather than asserted so a failure can name the directive too: `img-src
/// https://example.com` is a different mistake from the same host in `connect-src`,
/// and it is fixed in a different place.
fn hosts_reached(directives: &BTreeMap<String, Vec<String>>, local: &[&str]) -> Vec<String> {
    let mut reached = Vec::new();
    for (directive, sources) in directives {
        for source in sources {
            // 'self' is the document's own origin, which is the app's asset protocol in
            // a packaged build and the dev server under `tauri dev` — both on this
            // machine. Every other quoted expression ('none', 'unsafe-inline', a nonce,
            // a hash) names no host at all.
            if source.starts_with('\'') {
                continue;
            }
            // Bytes that are already inside the document. Neither opens a connection.
            if source == "data:" || source == "blob:" {
                continue;
            }
            if local.contains(&source.as_str()) {
                continue;
            }
            reached.push(format!("{directive} {source}"));
        }
    }
    reached
}

#[test]
fn the_production_csp_cannot_reach_off_this_machine() {
    let directives = directives(PRODUCTION);

    // The named claim first, so it stays exercised even if the sweep below is ever
    // narrowed. connect-src is what fetch, XHR, WebSocket, EventSource and sendBeacon
    // are checked against — every way the web content could send something by itself.
    let connect = directives.get("connect-src").unwrap_or_else(|| {
        panic!(
            "the production policy has no connect-src, so connections fall back to \
             default-src and this test is proving something weaker than its name"
        )
    });
    assert!(!connect.is_empty(), "connect-src has no sources at all");

    let local: Vec<&str> = LOCAL_SOURCES.iter().map(|(source, _)| *source).collect();
    let reached = hosts_reached(&directives, &local);
    assert!(
        reached.is_empty(),
        "the shipped policy lets the webview reach {reached:?}. Tervin sends nothing \
         the user did not attach, and this policy is where that stops being a promise \
         about the Rust side and becomes true of the JavaScript side."
    );

    // form-action is the one directive here that does not fall back to default-src:
    // leave it out and a submitted form posts wherever it likes, policy or no policy.
    // Nothing in ui/src renders a <form>, so 'none' costs nothing to hold.
    let form_action = directives
        .get("form-action")
        .map(|sources| sources.join(" "));
    assert_eq!(
        form_action.as_deref(),
        Some("'none'"),
        "form-action is missing or widened. A form submission is a way off this \
         machine that no other directive in this policy covers."
    );
}

/// The `connect-src` sources of one policy, as a set so two can be compared.
fn connect_sources(parsed: &BTreeMap<String, Vec<String>>, which: &str) -> BTreeSet<String> {
    parsed
        .get("connect-src")
        .unwrap_or_else(|| panic!("the {which} policy has no connect-src"))
        .iter()
        .cloned()
        .collect()
}

#[test]
fn the_development_csp_only_adds_the_vite_dev_server() {
    let development = directives(DEVELOPMENT);
    let production = directives(PRODUCTION);

    let added: BTreeSet<String> = connect_sources(&development, "development")
        .difference(&connect_sources(&production, "production"))
        .cloned()
        .collect();
    let expected: BTreeSet<String> = DEV_ONLY_SOURCES
        .iter()
        .map(|(source, _)| (*source).to_string())
        .collect();
    assert_eq!(
        added, expected,
        "development connect-src reaches somewhere production does not, and it is not \
         the dev server. A third origin here is a decision, not a detail: name it in \
         DEV_ONLY_SOURCES with what it is for."
    );

    let mut local: Vec<&str> = LOCAL_SOURCES.iter().map(|(source, _)| *source).collect();
    local.extend(DEV_ONLY_SOURCES.iter().map(|(source, _)| *source));
    let reached = hosts_reached(&development, &local);
    assert!(
        reached.is_empty(),
        "the development policy reaches {reached:?}. Development is where a host gets \
         added to try something and then stays."
    );
}

#[test]
fn every_unsafe_source_says_what_breaks_without_it() {
    let mut present: BTreeSet<(String, String, String)> = BTreeSet::new();
    for field in [PRODUCTION, DEVELOPMENT] {
        for (directive, sources) in directives(field) {
            for source in sources {
                // Matched on the whole word rather than an 'unsafe- prefix, because
                // 'wasm-unsafe-eval' does not start with one and is the token most
                // likely to be added without an argument for it.
                if source.contains("unsafe") {
                    present.insert((field.to_string(), directive.clone(), source));
                }
            }
        }
    }

    let documented: BTreeSet<(String, String, String)> = UNSAFE_SOURCES
        .iter()
        .map(|(field, directive, source, _)| {
            (
                (*field).to_string(),
                (*directive).to_string(),
                (*source).to_string(),
            )
        })
        .collect();

    assert_eq!(
        present, documented,
        "the relaxations in tauri.conf.json and the reasons in UNSAFE_SOURCES have \
         drifted apart. Each of these weakens the policy for the whole app, so each \
         one owes the next reader a sentence saying what stops working without it."
    );

    for (field, directive, source, reason) in UNSAFE_SOURCES {
        assert!(
            !reason.trim().is_empty(),
            "{field} {directive} {source} carries no reason. Nothing here can check \
             that the prose is true, but an empty one is checkable and is always wrong."
        );
    }
}

// ---------------------------------------------------------------------------
// What each runtime says it cannot do.
// ---------------------------------------------------------------------------

/// Every capability set the product can hand the interface, each with the name a
/// failure should print.
///
/// Walked from `RuntimeRegistry::new` rather than named adapter by adapter, because
/// that is the registry `AppState` builds at startup: an adapter added there is
/// covered here without anyone remembering to add it, and an adapter that stops being
/// registered stops being shipped. Naming the four by hand would be a fifth
/// hand-written list of the kind this whole file exists to do without.
fn declared_capability_sets() -> Vec<(String, tervin_core::Capabilities)> {
    // No arbiter: an arbiter changes what a *session* may do, never what an adapter
    // declares, and passing one here would suggest the answers depend on it.
    let registry = agent_runtime::RuntimeRegistry::new(None);
    let mut sets: Vec<(String, tervin_core::Capabilities)> = registry
        .adapters()
        .iter()
        .map(|runtime| (runtime.runtime_id().to_string(), runtime.capabilities()))
        .collect();

    // Tier 3 is deliberately not an adapter — a generic agent is a command in a pane,
    // owned by the application layer — so it is in no registry and has to be asked for
    // by name. It is still a capability set the Bridge panel draws.
    sets.push((
        "generic terminal".to_string(),
        tervin_core::Capabilities::generic_terminal(),
    ));
    // Spec 042: a followed SCF run is not an adapter either, since it launches nothing and
    // takes no input, and it is drawn with this set.
    sets.push(("scf follower".to_string(), tervin_app::scf::capabilities()));
    sets
}

#[test]
fn the_scf_follower_declares_input_stop_approval_and_steer_unsupported_with_a_sentence_naming_scf()
{
    use tervin_core::CapabilityLevel;
    let caps = tervin_app::scf::capabilities();
    for (label, level) in [
        ("multi_turn", &caps.multi_turn),
        ("interrupt", &caps.interrupt),
        ("native_permission_bridge", &caps.native_permission_bridge),
        ("steer", &caps.steer),
    ] {
        match level {
            CapabilityLevel::Unsupported { reason } => {
                assert!(
                    reason.contains("in SCF"),
                    "{label}'s reason does not send the person to SCF: {reason}"
                )
            }
            other => panic!("a followed SCF run claims {label}: {other:?}"),
        }
    }
}

#[test]
fn following_a_scf_stream_is_partial_with_what_was_not_observed() {
    match tervin_app::scf::capabilities().tool_events {
        tervin_core::CapabilityLevel::Partial { note } => {
            assert!(
                note.contains("never observed against a real SCF server"),
                "{note}"
            )
        }
        other => panic!("following SCF's stream is claimed {other:?} with no real server observed"),
    }
}

/// Spec 015: every connector is walked the way a runtime is. Before a test has answered, a
/// connector claims `Partial` with a note saying what is unproven, never `Supported`, and the
/// note is the sentence a row draws until then.
#[test]
fn every_connector_the_app_registers_declares_partial_with_a_note_until_observed() {
    let connectors = tervin_connect::registry();
    assert!(!connectors.is_empty(), "no connector was walked");
    for connector in connectors {
        match tervin_connect::declared(connector, None) {
            tervin_core::CapabilityLevel::Partial { note } => {
                // A service at a host of the person's own has none to name before they do.
                let place = connector.hosts.first().copied().unwrap_or("you name");
                assert!(
                    note.contains("Not tested") && note.contains(place),
                    "{}'s note does not say what is unproven and where: {note:?}",
                    connector.id
                );
            }
            other => panic!(
                "{} declared {other:?} before any test answered",
                connector.id
            ),
        }
    }
}

/// The runtime ids that must be in the walk for it to mean anything.
///
/// One per adapter family: the direct Claude Code integration, Codex, an ACP agent,
/// and a model endpoint. A registry that quietly stopped registering a family would
/// leave `every_capability_a_runtime_declares_absent_says_why` green while checking
/// three quarters of the product.
const FAMILIES: &[(&str, &str)] = &[
    ("claude-code", "the direct Claude Code adapter"),
    ("codex", "the Codex adapter"),
    ("muse", "the Muse Code adapter"),
    (
        "gemini-acp",
        "an agent reached over the Agent Client Protocol",
    ),
    // An address, not a product: built-in endpoints are `local-<port>` because four
    // products document `:8080` between them and Tervin has observed none of them.
    ("local-11434", "an OpenAI-compatible model endpoint"),
];

#[test]
fn the_capability_walk_covers_every_adapter_the_app_registers() {
    let sets = declared_capability_sets();
    let names: BTreeSet<&str> = sets.iter().map(|(name, _)| name.as_str()).collect();

    for (runtime_id, family) in FAMILIES {
        assert!(
            names.contains(runtime_id),
            "{runtime_id} — {family} — is not in the capability walk, so nothing \
             asserts what it declares absent. Present: {names:?}"
        );
    }
    assert!(
        names.contains("generic terminal"),
        "the Tier 3 baseline is not in the walk. It is not an adapter, so it is the \
         one set that has to be added by hand and the one that can be lost silently."
    );
}

#[test]
fn every_capability_a_runtime_declares_absent_says_why() {
    // The honesty rule, made mechanical. `Unsupported` requires a reason and `Partial`
    // requires a note — the doc comment on `CapabilityLevel` says so and the type does
    // not enforce it: `CapabilityLevel::unsupported("")` compiles. Four adapters each
    // check a handful of hand-picked fields; this walks every field of every set, so a
    // capability nobody remembered is answered anyway.
    //
    // `entries()` is what makes the walk exhaustive, and it is a hand-written list of
    // the struct's fields. That is checked where both live:
    // `the_capability_panel_lists_every_field_the_type_declares` in
    // `tervin-core/src/capability.rs` fails when a field is added to `Capabilities`
    // and not to `entries()`.
    //
    // What this does not cover, said rather than implied. `Unknown` is the fourth
    // answer — "not yet probed, or unknowable for this runtime" — and carries no
    // sentence at all, so nothing here can ask one of it; several adapters use it for
    // things the protocol genuinely cannot report, and turning those into `Unsupported`
    // would be claiming an observation nobody made. And a session refines its adapter's
    // answers as the handshake proves them (ACP's `resume` and `image_input`, Claude
    // Code's `native_permission_bridge`); those refinements need a live process, so
    // they are asserted in the adapters' own tests rather than here.
    let sets = declared_capability_sets();
    assert!(
        !sets.is_empty(),
        "no capability sets were collected — the walk is broken, and every assertion \
         below is vacuously true"
    );

    let mut explained = 0usize;
    for (runtime, caps) in &sets {
        let fields = caps.entries();
        assert!(
            !fields.is_empty(),
            "{runtime} enumerated no capabilities at all"
        );
        for (label, level) in fields {
            match level {
                CapabilityLevel::Unsupported { reason } => {
                    assert!(
                        !reason.trim().is_empty(),
                        "{runtime} declares {label} unsupported with no reason. The UI \
                         disables the control and shows this string, so an empty one is \
                         a control that is off and says nothing about why. Write what \
                         the user should do instead."
                    );
                    explained += 1;
                }
                CapabilityLevel::Partial { note } => {
                    assert!(
                        !note.trim().is_empty(),
                        "{runtime} declares {label} partial with no note. Partial means \
                         there is a caveat, and a caveat nobody states is a capability \
                         the user will read as whole."
                    );
                    explained += 1;
                }
                // Supported owes no sentence, and Unknown has nowhere to put one.
                CapabilityLevel::Supported | CapabilityLevel::Unknown => {}
            }
        }
    }

    assert!(
        explained > 0,
        "not one of the {} capability sets declared an absence or a caveat. Every \
         runtime has limits, so this is a broken walk rather than a perfect product.",
        sets.len()
    );
}

#[test]
fn no_runtime_declares_a_steer_before_a_session_has_observed_one() {
    // `steer` rises to `Supported` per session, on the host's own word that a steer
    // landed (spec 030 FR-002). A declaration made before any session ran cannot carry
    // that word, so every set the app hands the interface says absent or unproven, and
    // `every_capability_a_runtime_declares_absent_says_why` holds the sentence.
    for (runtime, caps) in declared_capability_sets() {
        assert!(
            !matches!(caps.steer, CapabilityLevel::Supported),
            "{runtime} declares steering supported with no session behind it"
        );
    }
}

#[test]
fn fork_is_offered_with_what_was_not_observed_and_every_other_says_what_to_do_instead() {
    // #915, #1017. The menu's Fork follows `is_usable`, so this decides where it is offered.
    // Codex's note says how far one was seen working. Claude Code's says none was checked here, until this
    // Tervin has watched one leave its original as it was (`agent-runtime/tests/claude_fork.rs`).
    for (runtime, caps) in declared_capability_sets() {
        match (runtime.as_str(), &caps.fork) {
            ("codex", CapabilityLevel::Partial { note }) => {
                assert!(note.contains("has not been observed"), "{note}")
            }
            ("claude-code", CapabilityLevel::Partial { note }) => {
                assert!(note.contains("none has been checked here"), "{note}")
            }
            ("codex" | "claude-code", other) => panic!("{runtime} declares fork {other:?}"),
            (_, CapabilityLevel::Unsupported { reason }) => assert!(
                [
                    "new Thread",
                    "another Thread",
                    "another run",
                    "another pane"
                ]
                .iter()
                .any(|instead| reason.contains(instead)),
                "{runtime} does not say what to do instead: {reason}"
            ),
            (_, other) => panic!("{runtime} declares fork {other:?} with none observed"),
        }
    }
}

#[test]
fn no_runtime_claims_to_shorten_a_conversation_outright_and_each_without_a_way_says_so() {
    // #1017. Each was seen doing it once (2026-12-29), which its note says and no more.
    for (runtime, caps) in declared_capability_sets() {
        match (runtime.as_str(), &caps.compact) {
            ("claude-code" | "codex", CapabilityLevel::Partial { note }) => {
                assert!(note.contains("one conversation"), "{runtime}: {note}")
            }
            ("claude-code" | "codex", other) => panic!("{runtime} declares {other:?}"),
            (_, CapabilityLevel::Unsupported { reason }) => assert!(!reason.is_empty()),
            (_, other) => panic!("{runtime} declares {other:?}"),
        }
    }
}

#[test]
fn a_host_the_table_cites_reads_partial_and_every_other_claims_no_skill() {
    // Spec 038, FR-006 and SC-003. Settings lists the skills found in the directories the table
    // cites, so a cited host is `Partial` and its note names those directories; a host with no
    // row claims none. `Supported` waits on a host's report of a skill it used.
    for (runtime, caps) in declared_capability_sets() {
        let rows: Vec<_> = agent_runtime::skills::HOST_SKILL_DIRS
            .iter()
            .filter(|row| row.runtime_id == runtime)
            .collect();
        let said = match (&caps.skills, rows.is_empty()) {
            (CapabilityLevel::Partial { note }, false) => note,
            (CapabilityLevel::Unsupported { reason }, true) => reason,
            (other, _) => panic!(
                "{runtime} declares skills {other:?} with {} rows in the table",
                rows.len()
            ),
        };
        for row in rows {
            assert!(
                said.contains(row.dir),
                "{runtime}'s note does not name {}, a directory its row cites: {said}",
                row.dir
            );
        }
    }
}

#[test]
fn no_runtime_offers_a_channel_relay_while_tervin_passes_no_channels() {
    // Nothing in Tervin passes `--channels` (spec 030 T043 is not built), so no set the app
    // hands the interface may read as a relay a press could turn on, whatever a binary's
    // `--help` lists; `every_capability_a_runtime_declares_absent_says_why` holds the reason.
    for (runtime, caps) in declared_capability_sets() {
        assert!(
            !caps.channel_relay.is_usable(),
            "{runtime} offers a channel relay that Tervin has no way to turn on"
        );
    }
}

#[test]
fn the_overview_carries_each_runtimes_own_model_selection_and_nothing_it_did_not_declare() {
    // The same registry `AppState` builds, which already registers an ACP agent
    // (`FAMILIES` holds that it does). The map is a copy of a declaration: nothing is
    // probed to build it and no level in it may differ from the adapter's own.
    let registry = agent_runtime::RuntimeRegistry::new(None);
    let adapters = registry.snapshot();
    let map = tervin_app::commands::model_selection_by_runtime(&adapters);

    assert_eq!(
        map.len(),
        adapters.len(),
        "a runtime id the registry does not hold, or two adapters under one id"
    );
    for adapter in &adapters {
        let id = adapter.runtime_id();
        assert_eq!(
            map.get(id),
            Some(&adapter.capabilities().model_selection),
            "{id}: the overview's copy is not what the adapter declares"
        );
    }

    // The entry the top bar reads to leave a model out: ACP has no model selector.
    match map.get("gemini-acp") {
        Some(CapabilityLevel::Unsupported { reason }) => assert!(
            !reason.trim().is_empty(),
            "the chip's title would end in nothing"
        ),
        other => panic!("an ACP agent must refuse a model with a reason, got {other:?}"),
    }
}

#[test]
fn the_pane_agent_path_declares_no_capabilities_of_its_own() {
    // The one route that produces a Thread without producing a capability set. An agent
    // running in a pane is observed through its own hooks: Tervin records what happened
    // and cannot send a prompt or answer a permission request, which is what
    // `ObservedNotice` in ui/src/components/ThreadPanel.tsx says in place of a
    // capability panel. Declaring a set for it would be answering questions about a
    // session Tervin does not drive.
    //
    // Asserted on the file's own text because there is no type to assert on — the same
    // reason the checks above read `capabilities/default.json` rather than a copy of
    // it. If a capability set is ever built here, this fails, and the fix is to add it
    // to `declared_capability_sets` so the walk answers for it too.
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/pane_agents.rs");
    let source = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("{} could not be read: {e}", path.display()));
    // Guard first: a moved or emptied file would make the assertion below vacuous.
    assert!(
        source.contains("fn identity_for"),
        "{} is not the pane-agent path any more — this check is reading the wrong file",
        path.display()
    );

    assert!(
        !source.contains("Capabilities"),
        "{} now builds a capability set. An observed pane session is recorded rather \
         than driven, so whatever it claims has to be walked by \
         every_capability_a_runtime_declares_absent_says_why like every other set: add \
         it to declared_capability_sets.",
        path.display()
    );
}

#[test]
fn no_runtime_that_can_take_a_model_offers_an_empty_list_without_saying_why() {
    // Before any discovery, which is the state every window opens in: an adapter that
    // reads its list from a probe has none yet, and must say so rather than offer nothing.
    let registry = agent_runtime::RuntimeRegistry::new(None);
    for adapter in registry.snapshot() {
        let id = adapter.runtime_id();
        let options = adapter.launch_options();
        match adapter.capabilities().model_selection {
            CapabilityLevel::Unsupported { .. } => assert_eq!(
                options.models_absent, None,
                "{id}: its declared reason is the sentence; a second one would compete with it"
            ),
            _ => assert!(
                !options.models.is_empty()
                    || options
                        .models_absent
                        .as_deref()
                        .is_some_and(|s| !s.trim().is_empty()),
                "{id} can take a model, offers none, and says nothing about why"
            ),
        }
    }
}

/// Spec 009's Local row reads `Discovery.endpoint`, and only a model endpoint has a probe to
/// report. Driven through the discovery the app runs: every adapter it registers, plus the
/// generic panes, so an adapter that started filling the field, or an endpoint that stopped,
/// fails here rather than as a row drawn under the wrong provider.
#[tokio::test]
async fn only_a_model_endpoint_carries_an_endpoint_observation() {
    let registry = agent_runtime::RuntimeRegistry::new(None);
    let mut rows = agent_runtime::registry::discover_snapshot(registry.snapshot()).await;
    for agent in agent_runtime::registry::GENERIC_AGENTS {
        rows.push(agent_runtime::registry::discover_generic(agent).await);
    }
    assert!(
        rows.iter()
            .any(|row| agent_runtime::local::is_model_endpoint_id(&row.runtime_id)),
        "no model endpoint was discovered, so this test holds nothing"
    );
    for row in rows {
        let endpoint = agent_runtime::local::is_model_endpoint_id(&row.runtime_id);
        assert_eq!(
            row.endpoint.is_some(),
            endpoint,
            "{}: endpoint observation {:?}, is a model endpoint: {endpoint}",
            row.runtime_id,
            row.endpoint.is_some(),
        );
    }
}

#[test]
fn every_knowledge_capability_absent_says_why() {
    // `embeddings` and `vectors` (spec 014) are drawn as the Knowledge rows' sub, so each
    // state a project's search can be in is walked, and each answer short of `Supported` must
    // carry its sentence. `Unknown` says nothing, so it is never one of them.
    use tervin_app::knowledge::{
        index_text, save_settings, status, Embedder, Indexing, KnowledgeSettings,
    };
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap().join("proj");
    std::fs::create_dir_all(root.join("docs")).unwrap();
    std::fs::write(root.join("docs/a.md"), "walrus\n").unwrap();
    let db = dir.path().join("knowledge.sqlite3");
    let settings = block_engine::Store::open_in_memory().unwrap();
    let (tasks, indexing) = (tervin_app::tasks::Tasks::new(), Indexing::default());
    let project = root.display().to_string();
    let save = |embedder: Option<Embedder>| {
        let chosen = KnowledgeSettings {
            on: Some(true),
            transcripts: None,
            embedder: Some(embedder),
        };
        save_settings(&settings, &indexing, &db, &project, &chosen).unwrap();
    };
    // Nothing listens here: a port taken and let go.
    let gone = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    let nobody = Embedder {
        url: format!("http://{gone}/v1"),
        model: "m".into(),
        key_var: None,
        remote: false,
        folders: Vec::new(),
    };

    let mut seen = Vec::new();
    seen.push(("switched off", status(&settings, &db, &root)));
    save(None);
    seen.push(("on and never indexed", status(&settings, &db, &root)));
    index_text(&settings, &tasks, &indexing, &db, &root).unwrap();
    seen.push(("no embedder", status(&settings, &db, &root)));
    save(Some(nobody.clone()));
    seen.push(("chosen and not asked", status(&settings, &db, &root)));
    index_text(&settings, &tasks, &indexing, &db, &root).unwrap();
    seen.push(("chosen and not answering", status(&settings, &db, &root)));
    let stale = Embedder {
        remote: true,
        folders: vec!["src".into()],
        ..nobody
    };
    save(Some(stale));
    seen.push(("remote with other folders", status(&settings, &db, &root)));

    for (state, shown) in &seen {
        for (name, level) in [
            ("embeddings", &shown.embeddings),
            ("vectors", &shown.vectors),
        ] {
            match level {
                CapabilityLevel::Supported => {}
                CapabilityLevel::Unsupported { reason } => {
                    assert!(
                        !reason.trim().is_empty(),
                        "{state}: {name} unsupported, no reason"
                    )
                }
                CapabilityLevel::Partial { note } => {
                    assert!(!note.trim().is_empty(), "{state}: {name} partial, no note")
                }
                CapabilityLevel::Unknown => {
                    panic!("{state}: {name} is Unknown, which says nothing")
                }
            }
        }
    }
    assert!(
        matches!(&seen[4].1.embeddings, CapabilityLevel::Partial { note } if note.contains("Nothing is answering")),
        "{:?}",
        seen[4].1.embeddings
    );
}

/// Spec 045 FR-011: a launch on a host stays `Partial` until a launch, a dropped connection
/// and a re-attach have each been observed against a host that is not the loopback fixture.
#[test]
fn the_remote_launch_capability_is_partial_with_a_note_until_observed_off_loopback() {
    match tervin_app::remote::capability() {
        CapabilityLevel::Partial { note } => {
            assert!(note.contains("loopback"), "{note}");
            assert!(note.contains("not yet on a host you brought"), "{note}");
        }
        other => panic!("a launch on a host claims {other:?} before it was seen off loopback"),
    }
}
