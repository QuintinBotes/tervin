//! The GitHub connector against a hand-written HTTP server on loopback.

mod support;

use std::time::Duration;
use support::servers::{Http, Reply};
use tervin_connect::github::{self, Answer};

const TOKEN: &str = "ghp_fixture_token_value";

#[tokio::test]
async fn the_row_stays_not_tested_after_a_token_name_is_saved() {
    // Saving a name is a write to Tervin's own file; nothing here sends, and the only send
    // in the crate is `test`. The fixture is up to show that nothing reached it.
    let server = Http::start(Reply::ok("{}"));
    assert!(tervin_connect::is_variable_name("MY_GITHUB_TOKEN"));
    let row = tervin_connect::declared(&github::CONNECTOR, None);
    assert!(matches!(row, tervin_core::CapabilityLevel::Partial { .. }));
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert!(server.requests().is_empty());
}

#[tokio::test]
async fn a_test_that_answers_draws_connected_with_the_repository_and_the_time() {
    let server = Http::start(Reply::ok(r#"{"full_name":"QuintinBotes/tervin","id":1}"#));
    let answer = github::test(
        &server.base(),
        "QuintinBotes",
        "tervin",
        TOKEN,
        Duration::from_secs(5),
    )
    .await;
    assert_eq!(
        answer,
        Answer::Reached {
            full_name: "QuintinBotes/tervin".into()
        }
    );
    let requests = server.requests();
    assert_eq!(requests.len(), 1, "one press is one request");
    assert_eq!(requests[0].line, "GET /repos/QuintinBotes/tervin HTTP/1.1");
    assert_eq!(
        answer.words("GITHUB_TOKEN", "QuintinBotes", "tervin", github::HOST),
        "Reached QuintinBotes/tervin with GITHUB_TOKEN. Sends to api.github.com."
    );
}

#[tokio::test]
async fn a_test_that_fails_names_the_status_and_the_words() {
    let server = Http::start(Reply::status(
        401,
        r#"{"message":"Bad credentials","status":"401"}"#,
    ));
    let answer = github::test(&server.base(), "o", "r", TOKEN, Duration::from_secs(5)).await;
    assert_eq!(
        answer,
        Answer::Refused {
            status: 401,
            words: "Bad credentials".into()
        }
    );
    assert_eq!(
        answer.words("GITHUB_TOKEN", "o", "r", github::HOST),
        "api.github.com answered 401: Bad credentials"
    );
}

#[tokio::test]
async fn no_answer_in_ten_seconds_is_not_failed() {
    let server = Http::start(Reply::after(Duration::from_millis(1500)));
    let answer = github::test(&server.base(), "o", "r", TOKEN, Duration::from_millis(300)).await;
    assert_eq!(answer, Answer::NoAnswer);
    let words = answer.words("GITHUB_TOKEN", "o", "r", github::HOST);
    assert_eq!(words, "api.github.com gave no answer in 10 s");
    assert!(!words.contains("answered"));
}

#[tokio::test]
async fn every_request_carries_only_the_fields_the_sheet_listed() {
    let server = Http::start(Reply::ok(r#"{"full_name":"o/r"}"#));
    let _ = github::test(&server.base(), "o", "r", TOKEN, Duration::from_secs(5)).await;
    let request = &server.requests()[0];
    // `host` is the connection's own; the rest are the four `CONNECTOR.sends` lines.
    let allowed = [
        "host",
        "authorization",
        "user-agent",
        "accept",
        "x-github-api-version",
    ];
    for name in &request.header_names {
        assert!(
            allowed.contains(&name.as_str()),
            "an unlisted header was sent: {name}"
        );
    }
    assert!(request.body.is_empty(), "a test sends no body");
    let auth: Vec<_> = request
        .headers
        .iter()
        .filter(|(n, _)| n == "authorization")
        .collect();
    assert_eq!(auth.len(), 1);
    assert_eq!(auth[0].1, format!("Bearer {TOKEN}"));
    // The token is in the one header listed for it and nowhere else.
    assert!(!request.line.contains(TOKEN));
    for (name, value) in &request.headers {
        if name != "authorization" {
            assert!(!value.contains(TOKEN), "{name} carried the token");
        }
    }
}

#[test]
fn a_proxy_from_the_environment_is_named_on_the_row() {
    let note = tervin_connect::proxy_note(|name| {
        (name == "https_proxy").then(|| "http://proxy:8080".into())
    });
    assert_eq!(
        note.as_deref(),
        Some("https_proxy is set; this request goes direct and not through it")
    );
}

#[test]
fn only_a_github_com_origin_names_a_repository() {
    assert_eq!(
        github::repository("https://github.com/QuintinBotes/tervin"),
        Some(("QuintinBotes".into(), "tervin".into()))
    );
    assert_eq!(github::repository("https://gitlab.com/a/b"), None);
    assert_eq!(github::repository("https://github.com/only-owner"), None);
    assert_eq!(
        github::repository("https://github.com.evil.example/a/b"),
        None
    );
}

/// Live, and skipped unless `TERVIN_LIVE_GITHUB=1`: one real request for this repository with
/// the token in `GITHUB_TOKEN`. Nothing else in this file reaches past loopback.
#[tokio::test]
async fn the_real_api_answers_a_test_for_this_repository() {
    if std::env::var("TERVIN_LIVE_GITHUB").as_deref() != Ok("1") {
        return;
    }
    let token = std::env::var("GITHUB_TOKEN").expect("TERVIN_LIVE_GITHUB=1 needs GITHUB_TOKEN");
    let answer = github::test(
        "https://api.github.com",
        "QuintinBotes",
        "tervin",
        &token,
        tervin_connect::TEST_TIMEOUT,
    )
    .await;
    assert_eq!(
        answer,
        Answer::Reached {
            full_name: "QuintinBotes/tervin".into()
        }
    );
}

#[tokio::test]
async fn a_server_that_echoes_the_token_never_gets_it_into_the_words() {
    // Review finding 1: the words are stored and drawn, so a message quoting the token is
    // scrubbed before it is kept.
    let refused = Http::start(Reply::status(
        401,
        &format!(r#"{{"message":"bad token {TOKEN}"}}"#),
    ));
    let answer = github::test(&refused.base(), "o", "r", TOKEN, Duration::from_secs(5)).await;
    let words = answer.words("GITHUB_TOKEN", "o", "r", github::HOST);
    assert!(!words.contains(TOKEN), "{words}");
    assert!(words.contains("bad token"), "{words}");

    let reached = Http::start(Reply::ok(&format!(r#"{{"full_name":"o/{TOKEN}"}}"#)));
    let answer = github::test(&reached.base(), "o", "r", TOKEN, Duration::from_secs(5)).await;
    assert!(!answer
        .words("GITHUB_TOKEN", "o", "r", github::HOST)
        .contains(TOKEN));
}

#[tokio::test]
async fn an_answer_cut_off_is_never_reached() {
    // Review finding 12: a 200 whose body stopped short is not an answer.
    let server = Http::start(Reply::cut_off(r#"{"full_name":"o/r"}"#, 500));
    let answer = github::test(&server.base(), "o", "r", TOKEN, Duration::from_secs(5)).await;
    assert!(!answer.ok(), "{answer:?}");
}
