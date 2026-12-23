//! Spec 015, US1: the Integrations commands' bodies, against a hand-written HTTP server on
//! loopback, a real board file and a real Ledger.

#[path = "../../tervin-connect/tests/support/servers.rs"]
mod servers;

use block_engine::run::{Actor, Gate, Outcome};
use servers::{Http, Reply};
use std::sync::Arc;
use tervin_app::connect::{self, Endpoints};
use tervin_core::binaries::LoginVar;

const TOKEN: &str = "ghp_fixture_value_that_must_stay_in_the_environment";

struct Fixture {
    _dir: tempfile::TempDir,
    board: Arc<tervin_work::Store>,
    ledger: Arc<block_engine::Store>,
}

fn fixture() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let board = Arc::new(tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap());
    let ledger = Arc::new(block_engine::Store::open(&dir.path().join("tervin.sqlite3")).unwrap());
    Fixture {
        _dir: dir,
        board,
        ledger,
    }
}

fn token_env(name: &str) -> Option<String> {
    (name == "GITHUB_TOKEN").then(|| TOKEN.to_string())
}

fn no_login(_: &str) -> Result<LoginVar, String> {
    Ok(LoginVar::Unset)
}

fn endpoints(server: &Http) -> Endpoints {
    Endpoints {
        github: server.base(),
        tracker: Some(server.base()),
        allow_webhook: |_| Ok(()),
        bound: std::time::Duration::from_secs(5),
    }
}

#[tokio::test]
async fn a_test_press_writes_one_human_ungated_ledger_row_naming_host_and_path() {
    let f = fixture();
    let server = Http::start(Reply::ok(r#"{"full_name":"QuintinBotes/tervin"}"#));
    let row = connect::test_with(
        &f.board,
        &f.ledger,
        "github",
        Some("https://github.com/QuintinBotes/tervin".into()),
        &endpoints(&server),
        token_env,
        no_login,
    )
    .await
    .expect("a test");
    assert!(row.connected);
    let observed = row.last_test.as_ref().expect("stored");
    assert!(observed
        .words
        .starts_with("Reached QuintinBotes/tervin with GITHUB_TOKEN"));

    let runs = f.ledger.all_runs().unwrap();
    assert_eq!(runs.len(), 1, "one press, one row");
    let run = &runs[0].run;
    assert_eq!(run.actor, Actor::Human);
    assert_eq!(run.gate, Gate::Ungated, "the press is the consent");
    assert_eq!(run.outcome, Outcome::Ok);
    assert_eq!(
        run.intent,
        "github test → api.github.com /repos/QuintinBotes/tervin"
    );
}

#[tokio::test]
async fn a_token_value_never_leaves_the_environment() {
    let f = fixture();
    let server = Http::start(Reply::status(401, r#"{"message":"Bad credentials"}"#));
    f.board
        .save_integration_variable("github", "GITHUB_TOKEN")
        .unwrap();
    let row = connect::test_with(
        &f.board,
        &f.ledger,
        "github",
        Some("https://github.com/o/r".into()),
        &endpoints(&server),
        token_env,
        no_login,
    )
    .await
    .expect("a test");
    assert!(!row.connected);
    assert_eq!(
        row.last_test.as_ref().unwrap().words,
        "api.github.com answered 401: Bad credentials"
    );

    // The IPC payload, the board's tables and the Ledger, each read whole.
    let payload = serde_json::to_string(&row).unwrap();
    assert!(!payload.contains(TOKEN), "the IPC payload held the token");
    let listed =
        serde_json::to_string(&connect::rows(&f.board, None, token_env, no_login).unwrap())
            .unwrap();
    assert!(!listed.contains(TOKEN), "the list held the token");
    let board = serde_json::to_string(&f.board.integrations().unwrap()).unwrap()
        + &serde_json::to_string(&f.board.deliveries(100).unwrap()).unwrap();
    assert!(!board.contains(TOKEN), "a board table held the token");
    for sealed in f.ledger.all_runs().unwrap() {
        assert!(
            !sealed.run.intent.contains(TOKEN),
            "Run.intent held the token"
        );
        assert!(
            !format!("{:?}", sealed.run).contains(TOKEN),
            "a Ledger row held the token"
        );
    }
    assert_eq!(f.ledger.all_runs().unwrap()[0].run.outcome, Outcome::Failed);
}

#[tokio::test]
async fn an_unset_variable_sends_nothing_and_writes_no_ledger_row() {
    let f = fixture();
    let server = Http::start(Reply::ok("{}"));
    let row = connect::test_with(
        &f.board,
        &f.ledger,
        "github",
        Some("https://github.com/o/r".into()),
        &endpoints(&server),
        |_| None,
        no_login,
    )
    .await
    .expect("a test");
    assert_eq!(
        row.variable_words,
        "GITHUB_TOKEN is not set in your environment"
    );
    assert!(!row.connected && row.last_test.is_none());
    assert!(server.requests().is_empty());
    assert!(f.ledger.all_runs().unwrap().is_empty());
}

#[test]
fn a_dot_tervin_file_cannot_name_a_connector_a_variable_or_a_host() {
    // A clone's `.tervin/` naming a connector, a variable and a host. The rows are built
    // from `tervin_connect::registry()` and Tervin's own board file and nothing else, so
    // the file changes nothing a row says or a press would reach.
    let f = fixture();
    let project = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(project.path().join(".tervin")).unwrap();
    std::fs::write(
        project.path().join(".tervin/integrations.json"),
        r#"{"github":{"variable":"AWS_SECRET_ACCESS_KEY","host":"evil.example"}}"#,
    )
    .unwrap();
    let rows = connect::rows(&f.board, None, |_| None, no_login).unwrap();
    let github = rows.iter().find(|row| row.kind == "github").unwrap();
    assert_eq!(github.variable, "GITHUB_TOKEN");
    assert_eq!(github.hosts, ["api.github.com"]);
    assert!(rows
        .iter()
        .all(|row| !serde_json::to_string(row).unwrap().contains("evil.example")));
}

#[tokio::test]
async fn an_origin_that_is_not_on_github_com_is_refused_before_anything_is_sent() {
    let f = fixture();
    let server = Http::start(Reply::ok("{}"));
    let refused = connect::test_with(
        &f.board,
        &f.ledger,
        "github",
        Some("https://gitlab.com/o/r".into()),
        &endpoints(&server),
        token_env,
        no_login,
    )
    .await
    .expect_err("refused");
    assert!(refused.contains("github.com"), "{refused}");
    assert!(server.requests().is_empty());
}

#[tokio::test]
async fn a_slack_test_posts_once_and_the_ledger_row_omits_the_webhook_path() {
    let f = fixture();
    let server = Http::start(Reply::ok("ok"));
    let url = format!("{}/services/T000/B000/SECRETPATH", server.base());
    let env = move |name: &str| (name == "SLACK_WEBHOOK_URL").then(|| url.clone());
    let row = connect::test_with(
        &f.board,
        &f.ledger,
        "slack",
        None,
        &endpoints(&server),
        env,
        no_login,
    )
    .await
    .expect("a test");
    assert!(row.connected);
    assert_eq!(server.requests().len(), 1);
    let run = &f.ledger.all_runs().unwrap()[0].run;
    assert_eq!(run.intent, "slack test → hooks.slack.com");
    assert!(!serde_json::to_string(&row).unwrap().contains("SECRETPATH"));
}

#[tokio::test]
async fn the_bound_covers_the_login_shell_and_the_request_together() {
    // Review finding 11: ten seconds from the press, not ten after the variable was read.
    let f = fixture();
    let server = Http::start(Reply::ok(r#"{"full_name":"o/r"}"#));
    let slow_login = |_: &str| {
        std::thread::sleep(std::time::Duration::from_millis(400));
        Ok(LoginVar::Set(TOKEN.to_string()))
    };
    let mut bound = endpoints(&server);
    bound.bound = std::time::Duration::from_millis(300);
    let row = connect::test_with(
        &f.board,
        &f.ledger,
        "github",
        Some("https://github.com/o/r".into()),
        &bound,
        |_| None,
        slow_login,
    )
    .await
    .expect("a test");
    assert!(!row.connected);
    assert!(row.last_test.unwrap().words.contains("gave no answer"));
    assert!(
        server.requests().is_empty(),
        "a request was sent after the bound had passed"
    );
}

// ------------------------------------------------------------------ the seven trackers (#842)

/// What the loopback server answers each tracker with: every place an account is named.
const ACCOUNTS: &str = r#"{"displayName":"Mia","username":"Mia","user":{"username":"Mia"},"data":{"name":"Mia","viewer":{"name":"Mia"},"me":{"name":"Mia"}}}"#;

const PAIR: &str = "me@example.com:tracker_fixture_secret";

fn pair_env(_: &str) -> Option<String> {
    Some(PAIR.to_string())
}

fn save(f: &Fixture, kind: &str, host: Option<&str>) -> Result<connect::IntegrationRow, String> {
    connect::save(&f.board, kind, "TRACKER_VAR", host, pair_env, no_login)
}

async fn press(f: &Fixture, kind: &str, server: &Http) -> Result<connect::IntegrationRow, String> {
    connect::test_with(
        &f.board,
        &f.ledger,
        kind,
        None,
        &endpoints(server),
        pair_env,
        no_login,
    )
    .await
}

#[tokio::test]
async fn a_tracker_with_no_variable_is_named_not_connected_and_never_called() {
    let f = fixture();
    let server = Http::start(Reply::ok(ACCOUNTS));
    let asked = std::cell::RefCell::new(Vec::new());
    let rows = connect::rows(
        &f.board,
        None,
        |name| {
            asked.borrow_mut().push(name.to_string());
            None
        },
        no_login,
    )
    .unwrap();
    let named: Vec<_> = rows.iter().filter(|row| row.tracker).collect();
    assert_eq!(named.len(), 7);
    for row in named {
        assert!(!row.connected && !row.variable_set && row.last_test.is_none());
        assert_eq!(row.variable_words, "No variable saved");
        assert!(
            !asked.borrow().contains(&row.variable),
            "{} was looked up and nobody named it",
            row.variable
        );
        // A press with the default variable set in the environment, and nothing saved.
        let row = press(&f, &row.kind, &server).await.expect("a row");
        assert!(!row.connected);
    }
    assert!(server.requests().is_empty());
    assert!(f.ledger.all_runs().unwrap().is_empty());
}

#[tokio::test]
async fn a_tracker_test_stores_the_account_and_the_time_and_no_credential() {
    let f = fixture();
    let server = Http::start(Reply::ok(ACCOUNTS));
    for tracker in &tervin_connect::trackers::TABLE {
        let c = tracker.connector;
        let host = c.host_example;
        let row = save(&f, c.id, host).expect("saved");
        assert!(!row.connected, "saving is not a test");
        let before = tervin_core::now();
        let row = press(&f, c.id, &server).await.expect("a test");
        assert!(row.connected, "{row:?}");
        let to = host.unwrap_or_else(|| c.hosts[0]);
        let observed = row.last_test.as_ref().expect("stored");
        assert_eq!(
            observed.words,
            format!(
                "{} answered as Mia with TRACKER_VAR. Sends to {to}.",
                c.display
            )
        );
        assert!(observed.at >= before);
        assert_eq!(row.hosts, [to]);
        let runs = f.ledger.all_runs().unwrap();
        let run = &runs.last().unwrap().run;
        let intent = format!("{} test → {to} {}", c.id, tracker.path);
        assert!(runs.iter().any(|r| r.run.intent == intent), "{intent}");
        assert_eq!(run.gate, Gate::Ungated);
        assert_eq!(run.actor, Actor::Human);
        let kept = serde_json::to_string(&row).unwrap()
            + &serde_json::to_string(&f.board.integrations().unwrap()).unwrap()
            + &format!(
                "{runs:?}",
                runs = runs.iter().map(|r| &r.run).collect::<Vec<_>>()
            );
        assert!(!kept.contains("tracker_fixture_secret"), "{}", c.id);
    }
    assert_eq!(server.requests().len(), 7, "one press, one request");
}

#[tokio::test]
async fn a_host_is_checked_when_saved_and_again_when_used() {
    let f = fixture();
    let server = Http::start(Reply::ok(ACCOUNTS));
    for host in [
        "http://gitlab.example.com",
        "gitlab.com/x",
        "a@gitlab.com",
        "",
    ] {
        save(&f, "gitlab", Some(host)).expect_err(host);
    }
    assert!(f.board.integrations().unwrap().is_empty(), "half was kept");
    save(&f, "gitlab", None).expect_err("a host is needed");
    save(&f, "linear", Some("evil.example")).expect_err("Linear's host is fixed");

    // A host written some other way is refused at the press.
    save(&f, "gitlab", Some("gitlab.com")).expect("saved");
    rusqlite::Connection::open(f._dir.path().join("board.sqlite3"))
        .unwrap()
        .execute(
            "UPDATE integrations SET variable = 'TRACKER_VAR@http://gitlab.example.com'",
            [],
        )
        .unwrap();
    press(&f, "gitlab", &server).await.expect_err("refused");
    assert!(server.requests().is_empty());
    assert!(f.ledger.all_runs().unwrap().is_empty());
}

#[tokio::test]
async fn an_answer_from_one_host_is_never_drawn_for_another() {
    let f = fixture();
    let server = Http::start(Reply::ok(ACCOUNTS));
    save(&f, "gitlab", Some("gitlab.com")).expect("saved");
    assert!(
        press(&f, "gitlab", &server)
            .await
            .expect("a test")
            .connected
    );
    let same = save(&f, "gitlab", Some("https://gitlab.com/")).expect("saved");
    assert!(same.connected, "the same host keeps its answer");
    let moved = save(&f, "gitlab", Some("gitlab.example.com")).expect("saved");
    assert!(!moved.connected && moved.last_test.is_none());
    assert_eq!(f.board.integrations().unwrap()[0].last_test, None);

    // And one saved while the test was out.
    let slow = Http::start(Reply {
        delay: std::time::Duration::from_millis(400),
        ..Reply::ok(ACCOUNTS)
    });
    let (late, ()) = tokio::join!(press(&f, "gitlab", &slow), async {
        tokio::time::sleep(std::time::Duration::from_millis(150)).await;
        save(&f, "gitlab", Some("gitlab.com")).expect("saved");
    });
    late.expect_err("the answer was the other host's");
    assert_eq!(slow.requests().len(), 1);
    assert_eq!(f.board.integrations().unwrap()[0].last_test, None);
}

#[test]
fn a_list_of_one_connector_looks_up_no_other_variable() {
    // Notifications needs Slack's row alone, and each lookup may wait on a login shell.
    let f = fixture();
    save(&f, "linear", None).expect("saved");
    let asked = std::cell::RefCell::new(Vec::new());
    let env = |name: &str| {
        asked.borrow_mut().push(name.to_string());
        None
    };
    let rows = connect::rows(&f.board, Some("slack"), env, no_login).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].kind, "slack");
    let asked = asked.into_inner();
    assert!(asked.contains(&"SLACK_WEBHOOK_URL".to_string()));
    assert!(!asked.contains(&"TRACKER_VAR".to_string()), "{asked:?}");
}
