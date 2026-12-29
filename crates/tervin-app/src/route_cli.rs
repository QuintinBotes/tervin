//! `tervin route`: spec 002's decision from any shell, with no running Tervin.
//!
//! The decision is `agent_runtime::routing::route`, fed from files alone: the person's rules and
//! `default_profile` in `agents.toml`, each profile id's first profile, and the binaries'
//! `Located` answers. `preview` prints it and starts nothing; `run` starts the chosen CLI in this
//! directory with this terminal, the task as one argv element and never through a shell.
//!
//! It reads no `.tervin/routing.toml`: a repository's rules decide only under the consent the
//! window keeps, so a file a clone brought decides nothing here.
//!
//! `run` records the route on the board as a `routes` row, with no word of the task, and its
//! end; `history`, `show`, `rate` and `delete` read and write those rows. Each opens the board
//! with `Store::open_current`, which creates, migrates and re-journals nothing: the board is the
//! app's to make and upgrade, and a shell that finds none says so (`run` still starts the agent).
//!
//! A process `run` starts in a Tervin pane is a bare agent there: observed, not gated, as any
//! agent started by hand in a pane is (`pane_agents`).

use crate::cli;
use agent_runtime::routing::{self, Candidate, Explicit, RouteDecision, RouteInput};
use agent_runtime::{AgentProfile, ProfileConfig};
use std::path::PathBuf;
use tervin_core::binaries::{self, Located};
use tervin_work::{RouteRating, RouteRecord, RouteSource, Store};

/// Each profile id's first profile, in file order: the one every lookup by id resolves, so a
/// route can never name an id that launches a different profile.
fn first_per_id(profiles: &[AgentProfile]) -> Vec<AgentProfile> {
    let mut seen = std::collections::HashSet::new();
    profiles
        .iter()
        .filter(|p| seen.insert(p.id.clone()))
        .cloned()
        .collect()
}

/// What `route` is given about each profile. An endpoint has no binary to find.
fn candidates(profiles: &[AgentProfile], locate: fn(&str) -> Located) -> Vec<Candidate> {
    profiles
        .iter()
        .map(|p| Candidate {
            profile_id: p.id.clone(),
            runtime_id: p.runtime_id.clone(),
            name: p.name.clone(),
            binary: p.binary.clone(),
            located: p.endpoint.is_none().then(|| locate(&p.binary)),
        })
        .collect()
}

/// Everything one decision from a shell rests on.
struct Decided {
    decision: RouteDecision,
    profile: AgentProfile,
    located: Option<Located>,
    cwd: PathBuf,
    /// Changed files in the working tree, or `None` outside a Git repository.
    dirty: Option<usize>,
}

struct Asked {
    task: String,
    agent: Option<String>,
    category: Option<String>,
}

pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    if first != cli::WORD_ROUTE {
        return None;
    }
    let usage = || {
        eprint!("{}", cli::word_usage(&cli::ROUTE));
        Some(cli::EXIT_USAGE)
    };
    let Some((verb, rest)) = rest.split_first() else {
        return usage();
    };
    if let Some(code) = records(verb, rest) {
        return Some(code);
    }
    let start = verb == cli::VERB_ROUTE_RUN;
    if !start && verb != cli::VERB_ROUTE_PREVIEW {
        return usage();
    }
    let asked = match asked(rest) {
        Ok(asked) => asked,
        Err(problem) => {
            eprintln!("tervin route: {problem}");
            eprint!("{}", cli::word_usage(&cli::ROUTE));
            return Some(cli::EXIT_USAGE);
        }
    };
    let decided = match decide(&asked, start) {
        Ok(decided) => decided,
        Err(problem) => {
            eprintln!("tervin route: {problem}");
            return Some(cli::EXIT_FAILED);
        }
    };
    if !start {
        return Some(print(&decided));
    }
    Some(launch(&asked, &decided))
}

fn asked(rest: &[String]) -> Result<Asked, String> {
    let mut agent = None;
    let mut category = None;
    let mut words = Vec::new();
    let mut it = rest.iter();
    while let Some(word) = it.next() {
        let slot = if word == cli::AGENT_FLAG {
            &mut agent
        } else if word == cli::CATEGORY_FLAG {
            &mut category
        } else {
            words.push(word.clone());
            continue;
        };
        *slot = Some(
            it.next()
                .cloned()
                .ok_or_else(|| format!("{word} needs a value."))?,
        );
    }
    let task = match words.as_slice() {
        [task] => task.trim().to_string(),
        [] => String::new(),
        _ => return Err("the task is one argument; quote it.".into()),
    };
    if task.is_empty() {
        return Err("there is no task to route.".into());
    }
    // The agent would read it as an option, and nothing here has checked that `--` stops it.
    if task.starts_with('-') {
        return Err(
            "a task cannot begin with '-', which the agent would read as an option.".into(),
        );
    }
    Ok(Asked {
        task,
        agent,
        category,
    })
}

fn decide(asked: &Asked, start: bool) -> Result<Decided, String> {
    let (config, problem) = ProfileConfig::load();
    if let Some(problem) = problem {
        return Err(problem);
    }
    let profiles = first_per_id(&config.profiles);
    // Asking the login shell for its PATH runs the person's startup files, and a preview
    // starts nothing (#467).
    let locate = if start {
        binaries::locate
    } else {
        binaries::locate_without_probe
    };
    let candidates = candidates(&profiles, locate);
    let cwd = std::env::current_dir().map_err(|e| format!("this directory cannot be read: {e}"))?;
    let git = git_service::GitService::new();
    let repo = git.repo_root(&cwd);
    let decision = routing::route(&RouteInput {
        title: &asked.task,
        body: "",
        category: asked.category.as_deref(),
        explicit: asked.agent.as_deref().map(Explicit::Runtime),
        rules: &config.routing.rules,
        default_profile: config.default_profile.as_deref(),
        candidates: &candidates,
    })
    .ok_or_else(|| match &asked.agent {
        Some(agent) => format!("no profile in agents.toml runs `{agent}`."),
        None => "agents.toml has no profile to route to.".into(),
    })?;
    let at = profiles
        .iter()
        .position(|p| p.id == decision.profile_id)
        .ok_or("the routed profile is not in agents.toml.")?;
    let dirty = repo.and_then(|root| git.status(&root).ok()).map(|status| {
        status
            .files
            .iter()
            .filter(|f| f.stage != git_service::model::StageState::Untracked)
            .count()
    });
    Ok(Decided {
        decision,
        profile: profiles[at].clone(),
        located: candidates[at].located.clone(),
        cwd,
        dirty,
    })
}

fn warnings(decided: &Decided) -> Vec<String> {
    let mut out = decided.decision.warnings.clone();
    match decided.dirty {
        None => out.push("not a Git repository".into()),
        Some(0) => {}
        Some(1) => out.push("1 changed file in the working tree".into()),
        Some(n) => out.push(format!("{n} changed files in the working tree")),
    }
    out
}

fn print(decided: &Decided) -> i32 {
    let d = &decided.decision;
    println!(
        "agent      {} ({}, profile {})",
        decided.profile.name, d.runtime_id, d.profile_id
    );
    println!("why        {}", d.sentence);
    println!("directory  {}", decided.cwd.display());
    match (&decided.located, &d.unavailable) {
        (_, Some(said)) => println!("binary     {said}"),
        (Some(found), None) => match found.path() {
            Some(path) => println!("binary     {}", path.display()),
            None => println!("binary     {}", decided.profile.binary),
        },
        (None, None) => println!("binary     none: {} is reached over HTTP", d.runtime_id),
    }
    for warning in warnings(decided) {
        println!("warning    {warning}");
    }
    if d.unavailable.is_some() {
        cli::EXIT_FAILED
    } else {
        cli::EXIT_OK
    }
}

/// The runtimes whose own interactive CLI takes a task as one positional argument, checked
/// by hand against `--help` (docs/AGENTS.md, Routing).
const RUNS_FROM_A_SHELL: [&str; 2] = ["claude-code", "codex"];

fn launch(asked: &Asked, decided: &Decided) -> i32 {
    let d = &decided.decision;
    if let Some(said) = &d.unavailable {
        eprintln!("tervin route: {said}");
        return cli::EXIT_FAILED;
    }
    if !RUNS_FROM_A_SHELL.contains(&d.runtime_id.as_str()) {
        eprintln!(
            "tervin route: {} routes to `{}`, and `tervin route run` starts Claude Code and \
             Codex only. Start it from Tervin's window instead.",
            d.sentence, d.runtime_id
        );
        return cli::EXIT_FAILED;
    }
    if let Err(why) = crate::secret_address::refuse_elsewhere(&decided.profile) {
        eprintln!("tervin route: {}", why.message);
        return cli::EXIT_FAILED;
    }
    let missing = decided.profile.missing_secrets();
    if !missing.is_empty() {
        eprintln!(
            "tervin route: profile `{}` reads {} from the environment, and it is not set here.",
            decided.profile.name,
            missing.join(", ")
        );
        return cli::EXIT_FAILED;
    }
    let Some(binary) = decided.located.as_ref().and_then(|l| l.path()) else {
        eprintln!("tervin route: `{}` has no binary to start.", d.runtime_id);
        return cli::EXIT_FAILED;
    };
    // Said once, before the agent owns the terminal, and nothing after it.
    eprintln!("tervin route: {}", d.sentence);
    for warning in warnings(decided) {
        eprintln!("tervin route: {warning}");
    }
    let mut command = std::process::Command::new(binary);
    command
        .args(&decided.profile.args)
        .arg(&asked.task)
        .current_dir(&decided.cwd);
    for (key, value) in decided.profile.resolved_env() {
        // An empty value is a removal, as `apply_env` spells it for every adapter.
        if value.is_empty() {
            command.env_remove(key);
        } else {
            command.env(key, value);
        }
    }
    // Opened before the agent owns the terminal, so a board that cannot be opened is said
    // with the route rather than over the agent's own screen.
    let board = board()
        .map_err(|e| eprintln!("tervin route: the route was not recorded: {e}"))
        .ok();
    let started_at = tervin_core::now();
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(e) => {
            eprintln!(
                "tervin route: {} could not be started: {e}",
                binary.display()
            );
            return cli::EXIT_FAILED;
        }
    };
    // Ignored only once the child exists: an ignored signal survives `exec`, so setting it
    // before the spawn would leave the agent deaf to its own Ctrl-C.
    let previous = ignore_interrupts();
    // After the spawn, so a start that failed leaves no row. A row that cannot be written is
    // said once the agent has finished, never over its screen; the agent runs either way.
    let recorded = board.map(|store| record(store, decided, started_at));
    let status = child.wait();
    restore_interrupts(previous);
    let recorded = match recorded {
        Some(Err(e)) => {
            eprintln!("tervin route: the route was not recorded: {e}");
            None
        }
        Some(Ok(row)) => Some(row),
        None => None,
    };
    match status {
        Ok(status) => {
            if let Some((store, id)) = recorded {
                use std::os::unix::process::ExitStatusExt;
                if let Err(e) =
                    store.finish_route(&id, tervin_core::now(), status.code(), status.signal())
                {
                    eprintln!("tervin route: the route's exit could not be saved: {e}");
                }
            }
            exit_of(status)
        }
        Err(e) => {
            eprintln!("tervin route: the agent could not be waited for: {e}");
            cli::EXIT_FAILED
        }
    }
}

/// The board as the app left it, or the sentence saying why not.
fn board() -> Result<Store, String> {
    Store::open_current(&tervin_core::paths::board_db()).map_err(|e| e.to_string())
}

/// Write the route `run` just started as a `shell` row, with which rule and which agent and
/// none of the task's words.
fn record(
    store: Store,
    decided: &Decided,
    started_at: tervin_core::Timestamp,
) -> Result<(Store, String), tervin_work::WorkError> {
    let d = &decided.decision;
    let git = git_service::GitService::new();
    let root = git
        .repo_root(&decided.cwd)
        .unwrap_or_else(|| decided.cwd.clone());
    let row = RouteRecord {
        id: tervin_work::mint_id("route"),
        project_root: crate::work::project_key(&root),
        source: RouteSource::Shell,
        thread_id: None,
        task_id: None,
        runtime_id: d.runtime_id.clone(),
        profile_id: d.profile_id.clone(),
        rule: d.rule.clone(),
        overridden_rule: d.overridden_rule.clone(),
        cwd: decided.cwd.display().to_string(),
        dirty_at_start: decided.dirty.and_then(|n| i64::try_from(n).ok()),
        started_at,
        ended_at: None,
        exit_code: None,
        signal: None,
        rating: None,
        rated_at: None,
    };
    store.record_route(&row)?;
    Ok((store, row.id))
}

/// `history`, `show`, `rate` and `delete`; `None` for a verb that is none of them.
fn records(verb: &str, rest: &[String]) -> Option<i32> {
    let usage = || {
        eprint!("{}", cli::word_usage(&cli::ROUTE));
        cli::EXIT_USAGE
    };
    let words: Vec<&str> = rest.iter().map(String::as_str).collect();
    let asked = match (verb, words.as_slice()) {
        (cli::VERB_ROUTE_HISTORY, []) => Records::List,
        (cli::VERB_ROUTE_HISTORY, [cli::CLEAR_FLAG]) => Records::Clear { yes: false },
        (cli::VERB_ROUTE_HISTORY, [cli::CLEAR_FLAG, cli::YES_FLAG])
        | (cli::VERB_ROUTE_HISTORY, [cli::YES_FLAG, cli::CLEAR_FLAG]) => {
            Records::Clear { yes: true }
        }
        (cli::VERB_ROUTE_SHOW, [id]) => Records::Show(id),
        (cli::VERB_ROUTE_DELETE, [id]) => Records::Delete(id),
        (cli::VERB_ROUTE_RATE, [id, rating]) => {
            match serde_json::from_value::<RouteRating>(serde_json::Value::from(*rating)) {
                Ok(rating) => Records::Rate(id, rating),
                Err(_) => {
                    eprintln!(
                        "tervin route: {rating:?} is not a rating: good, wrong-agent or failed."
                    );
                    return Some(usage());
                }
            }
        }
        (
            cli::VERB_ROUTE_HISTORY
            | cli::VERB_ROUTE_SHOW
            | cli::VERB_ROUTE_RATE
            | cli::VERB_ROUTE_DELETE,
            _,
        ) => return Some(usage()),
        _ => return None,
    };
    let store = match board() {
        Ok(store) => store,
        Err(e) => {
            eprintln!("tervin route: {e}");
            return Some(cli::EXIT_FAILED);
        }
    };
    let done = match asked {
        Records::List => store.routes().map(|rows| {
            for row in rows {
                println!("{}", line(&row));
            }
        }),
        Records::Show(id) => store.route(id).and_then(|row| {
            let row = row.ok_or_else(|| tervin_work::WorkError::NotFound {
                kind: "route",
                id: id.to_string(),
            })?;
            show(&row);
            Ok(())
        }),
        Records::Rate(id, rating) => store.rate_route(id, rating).map(|_| ()),
        Records::Delete(id) => store.delete_route(id),
        Records::Clear { yes: false } => {
            let count = match store.routes() {
                Ok(rows) => rows.len(),
                Err(e) => {
                    eprintln!("tervin route: {e}");
                    return Some(cli::EXIT_FAILED);
                }
            };
            eprintln!(
                "tervin route: this deletes all {count} recorded routes. Nothing was deleted; \
                 run `tervin route history --clear --yes` to delete them."
            );
            return Some(cli::EXIT_FAILED);
        }
        Records::Clear { yes: true } => store.clear_routes().map(|n| {
            println!("{n} recorded routes deleted.");
        }),
    };
    Some(match done {
        Ok(()) => cli::EXIT_OK,
        Err(e) => {
            eprintln!("tervin route: {e}");
            cli::EXIT_FAILED
        }
    })
}

enum Records<'a> {
    List,
    Clear { yes: bool },
    Show(&'a str),
    Rate(&'a str, RouteRating),
    Delete(&'a str),
}

/// How a route ended, in words: a window launch, whose Thread's end is not a process exit,
/// and a shell run still going or killed say so rather than showing nothing.
fn ended(row: &RouteRecord) -> String {
    match (row.ended_at, row.exit_code, row.signal) {
        (None, ..) => "exit not observed".into(),
        (Some(_), _, Some(signal)) => format!("ended by signal {signal}"),
        (Some(_), Some(code), None) => format!("exit {code}"),
        (Some(_), None, None) => "ended, status unknown".into(),
    }
}

fn rating(row: &RouteRecord) -> &'static str {
    match row.rating {
        None => "unrated",
        Some(RouteRating::Good) => "good",
        Some(RouteRating::WrongAgent) => "wrong-agent",
        Some(RouteRating::Failed) => "failed",
    }
}

fn source(row: &RouteRecord) -> &'static str {
    match row.source {
        RouteSource::Window => "window",
        RouteSource::Shell => "shell",
    }
}

/// One `history` line: tab-separated, so it can be cut.
fn line(row: &RouteRecord) -> String {
    format!(
        "{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
        shown(&row.id),
        row.started_at.to_rfc3339(),
        source(row),
        shown(&row.runtime_id),
        shown(&row.rule),
        shown(&row.cwd),
        ended(row),
        rating(row)
    )
}

/// A stored word as text the terminal prints and does not obey: a tab, a newline or an
/// escape in a directory's name would break the line or recolour the screen.
fn shown(text: &str) -> String {
    text.chars()
        .map(|c| {
            if c.is_control() {
                c.escape_default().to_string()
            } else {
                c.to_string()
            }
        })
        .collect()
}

fn show(row: &RouteRecord) {
    println!("route      {}", shown(&row.id));
    println!(
        "started    {} from the {}",
        row.started_at.to_rfc3339(),
        source(row)
    );
    println!(
        "agent      {} (profile {})",
        shown(&row.runtime_id),
        shown(&row.profile_id)
    );
    println!("rule       {}", shown(&row.rule));
    if let Some(overridden) = &row.overridden_rule {
        println!("set aside  rule {}", shown(overridden));
    }
    println!("directory  {}", shown(&row.cwd));
    if let Some(dirty) = row.dirty_at_start {
        println!("changed    {dirty} files at the start");
    }
    println!("ended      {}", ended(row));
    println!("rating     {}", rating(row));
}

/// The child's own code, or 128 plus the signal that ended it, as a shell reports one.
fn exit_of(status: std::process::ExitStatus) -> i32 {
    use std::os::unix::process::ExitStatusExt;
    status
        .code()
        .or_else(|| status.signal().map(|signal| 128 + signal))
        .unwrap_or(cli::EXIT_FAILED)
}

type Handlers = [(libc::c_int, libc::sighandler_t); 2];

/// Ctrl-C and Ctrl-\ go to the terminal's whole foreground group; the agent is the one that
/// should answer them, and this process waits for it.
fn ignore_interrupts() -> Handlers {
    [libc::SIGINT, libc::SIGQUIT].map(|signal| {
        // SAFETY: `signal` with `SIG_IGN` installs no handler code; it only changes this
        // process's disposition, and the previous one is restored after the wait.
        (signal, unsafe { libc::signal(signal, libc::SIG_IGN) })
    })
}

fn restore_interrupts(previous: Handlers) {
    for (signal, handler) in previous {
        // SAFETY: restores exactly the disposition `ignore_interrupts` replaced.
        unsafe { libc::signal(signal, handler) };
    }
}
