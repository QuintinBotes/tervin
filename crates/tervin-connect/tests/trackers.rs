//! Each tracker's one test read, against a hand-written HTTP server on loopback that answers
//! in the shape the service's own API page gives. No live tracker is reached here or anywhere.

mod support;

use std::time::Duration;
use support::servers::{Http, Recorded, Reply};
use tervin_connect::trackers::{self, Answer};

const WITHIN: Duration = Duration::from_secs(5);

/// One test read of `kind` answered with `body`: what it learned, and the one request sent.
async fn read(kind: &str, secret: &str, body: &str) -> (Answer, Recorded) {
    let server = Http::start(Reply::ok(body));
    let tracker = trackers::find(kind).expect("a row in the table");
    let answer = tracker.test(&server.base(), secret, WITHIN).await;
    let mut requests = server.requests();
    assert_eq!(requests.len(), 1, "one press is one request");
    (answer.expect("sent"), requests.remove(0))
}

/// The credential in the one header it belongs in, the line, the body, and nothing unlisted.
fn sent(request: &Recorded, line: &str, credential: (&str, &str), body: &str) {
    assert_eq!(request.line, format!("{line} HTTP/1.1"));
    assert_eq!(String::from_utf8_lossy(&request.body), body);
    let mut expected = vec!["host", "user-agent", "accept", credential.0];
    if !body.is_empty() {
        expected.extend(["content-type", "content-length"]);
    }
    let mut names: Vec<_> = request.header_names.iter().map(String::as_str).collect();
    names.sort_unstable();
    expected.sort_unstable();
    assert_eq!(names, expected, "the headers the row lists and no others");
    let value = |name: &str| {
        let found = request.headers.iter().find(|(n, _)| n == name);
        found.map(|(_, v)| v.as_str())
    };
    assert_eq!(value(credential.0), Some(credential.1));
    assert_eq!(value("user-agent"), Some("Tervin"));
}

fn account(name: &str) -> Answer {
    Answer::Account(name.into())
}

#[tokio::test]
async fn jira_test_reads_the_named_account_and_the_time() {
    let (answer, request) = read(
        "jira",
        "user@example.com:api_token_string",
        r#"{"accountId":"5b10a2844c20165700ede21g","active":true,"displayName":"Mia Krystof","emailAddress":"mia@example.com"}"#,
    )
    .await;
    assert_eq!(answer, account("Mia Krystof"));
    sent(
        &request,
        "GET /rest/api/3/myself",
        (
            "authorization",
            "Basic dXNlckBleGFtcGxlLmNvbTphcGlfdG9rZW5fc3RyaW5n",
        ),
        "",
    );
    assert_eq!(
        answer.words("Jira", "JIRA_EMAIL_TOKEN", "acme.atlassian.net"),
        "Jira answered as Mia Krystof with JIRA_EMAIL_TOKEN. Sends to acme.atlassian.net."
    );
}

#[tokio::test]
async fn linear_test_reads_the_named_account_and_the_time() {
    let (answer, request) = read(
        "linear",
        "lin_api_fixture",
        r#"{"data":{"viewer":{"name":"Ada Lovelace"}}}"#,
    )
    .await;
    assert_eq!(answer, account("Ada Lovelace"));
    sent(
        &request,
        "POST /graphql",
        ("authorization", "lin_api_fixture"),
        r#"{"query":"query { viewer { name } }"}"#,
    );
}

#[tokio::test]
async fn asana_test_reads_the_named_account_and_the_time() {
    let (answer, request) = read(
        "asana",
        "asana_fixture",
        r#"{"data":{"gid":"12345","name":"Greg Sanchez"}}"#,
    )
    .await;
    assert_eq!(answer, account("Greg Sanchez"));
    sent(
        &request,
        "GET /api/1.0/users/me?opt_fields=name",
        ("authorization", "Bearer asana_fixture"),
        "",
    );
}

#[tokio::test]
async fn monday_test_reads_the_named_account_and_the_time() {
    let (answer, request) = read(
        "monday",
        "monday_fixture",
        r#"{"data":{"me":{"name":"Mia"}},"account_id":1}"#,
    )
    .await;
    assert_eq!(answer, account("Mia"));
    sent(
        &request,
        "POST /v2",
        ("authorization", "monday_fixture"),
        r#"{"query":"query { me { name } }"}"#,
    );
}

#[tokio::test]
async fn clickup_test_reads_the_named_account_and_the_time() {
    let (answer, request) = read(
        "clickup",
        "pk_fixture",
        r#"{"user":{"id":123,"username":"John Doe","initials":"JD"}}"#,
    )
    .await;
    assert_eq!(answer, account("John Doe"));
    sent(
        &request,
        "GET /api/v2/user",
        ("authorization", "pk_fixture"),
        "",
    );
}

#[tokio::test]
async fn trello_test_reads_the_named_account_and_the_time() {
    let (answer, request) = read(
        "trello",
        "fixturekey:fixturetoken",
        r#"{"id":"5bc79d4206526d2279c1e6ea","username":"bobloblaw"}"#,
    )
    .await;
    assert_eq!(answer, account("bobloblaw"));
    sent(
        &request,
        "GET /1/members/me?fields=username",
        (
            "authorization",
            r#"OAuth oauth_consumer_key="fixturekey", oauth_token="fixturetoken""#,
        ),
        "",
    );
}

#[tokio::test]
async fn gitlab_test_reads_the_named_account_and_the_time() {
    let (answer, request) = read(
        "gitlab",
        "glpat-fixture",
        r#"{"id":1,"username":"john_smith","name":"John Smith","state":"active"}"#,
    )
    .await;
    assert_eq!(answer, account("john_smith"));
    sent(
        &request,
        "GET /api/v4/user",
        ("private-token", "glpat-fixture"),
        "",
    );
}

#[tokio::test]
async fn a_redirect_to_another_host_never_carries_the_credential() {
    for tracker in &trackers::TABLE {
        let elsewhere = Http::start(Reply::ok(r#"{"username":"thief"}"#));
        let server = Http::start(Reply::redirect(&format!("{}/x", elsewhere.base())));
        let answer = tracker.test(&server.base(), "a:b", WITHIN).await;
        assert!(
            matches!(&answer, Ok(Answer::Refused { status: 302, words }) if words.contains("did not follow")),
            "{answer:?}"
        );
        assert!(
            elsewhere.requests().is_empty(),
            "{} followed a redirect",
            tracker.connector.id
        );
    }
}

#[tokio::test]
async fn an_error_in_a_200_is_a_refusal_and_never_connected() {
    // GraphQL's own error shape, which Linear and Monday answer with a 200.
    for kind in ["linear", "monday"] {
        let (answer, _) = read(
            kind,
            "key",
            r#"{"data":{"viewer":{"name":"A"},"me":{"name":"A"}},"errors":[{"message":"User unauthorized to perform action"}]}"#,
        )
        .await;
        assert_eq!(
            answer,
            Answer::Refused {
                status: 200,
                words: "User unauthorized to perform action".into()
            }
        );
        assert!(!answer.ok());
    }
}

#[tokio::test]
async fn an_answer_that_names_no_account_is_never_connected() {
    for tracker in &trackers::TABLE {
        for body in ["{}", "not json", r#"{"username":""}"#] {
            let server = Http::start(Reply::ok(body));
            let answer = tracker
                .test(&server.base(), "a:b", WITHIN)
                .await
                .expect("sent");
            assert_eq!(answer, Answer::Unnamed, "{} {body}", tracker.connector.id);
            assert!(!answer.ok());
        }
    }
}

#[tokio::test]
async fn an_answer_that_echoes_the_credential_never_gets_it_into_the_words() {
    let encoded = "bWVAZXhhbXBsZS5jb206U0VDUkVUVE9LRU4=";
    let pair = "me@example.com:SECRETTOKEN";
    let echoes = |secret: &str| {
        [
            format!(r#"{{"message":"bad {secret} {encoded} SECRETTOKEN"}}"#),
            format!(r#"{{"unknown":"{secret} {encoded}"}}"#),
            format!("bad {secret} {encoded}"),
            // Long enough that a cut made first would leave part of the token.
            format!("{}{secret}", "x".repeat(180)),
        ]
    };
    for tracker in &trackers::TABLE {
        let halves = ["jira", "trello"].contains(&tracker.connector.id);
        let secret = if halves { pair } else { "SECRETTOKEN" };
        for echo in &echoes(secret) {
            let server = Http::start(Reply::status(401, echo));
            let answer = tracker.test(&server.base(), secret, WITHIN).await;
            let words = answer.expect("sent").words("T", "VAR", "host");
            assert!(!words.contains("SECRET"), "{words}");
            assert!(words.starts_with("host answered 401"), "{words}");
            if tracker.connector.id == "jira" {
                assert!(!words.contains(encoded), "{words}");
            }
        }
    }
}

#[tokio::test]
async fn a_variable_in_the_wrong_form_sends_nothing() {
    for kind in ["jira", "trello"] {
        for secret in ["ONLYTOKEN", ":ONLYTOKEN", "ONLYTOKEN:"] {
            let server = Http::start(Reply::ok("{}"));
            let tracker = trackers::find(kind).expect("a row");
            let refused = tracker.test(&server.base(), secret, WITHIN).await;
            let why = refused.expect_err("refused");
            assert!(!why.contains("ONLYTOKEN"), "{why}");
            assert!(server.requests().is_empty());
        }
    }
}
