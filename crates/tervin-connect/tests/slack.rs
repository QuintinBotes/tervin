//! The Slack webhook against a hand-written HTTP server on loopback.

mod support;

use std::time::Duration;
use support::servers::{Http, Reply};
use tervin_connect::slack::{self, Answer, Post};

fn approval(command: Option<&str>) -> Post {
    Post {
        event: "Approval requested".into(),
        thread_title: Some("Fix the flaky test".into()),
        task_key: Some("TRV-12".into()),
        deadline_kind: Some("waits for you".into()),
        when: "09:41".into(),
        command: command.map(str::to_string),
    }
}

fn body_text(body: &[u8]) -> String {
    let json: serde_json::Value = serde_json::from_slice(body).expect("a JSON body");
    let keys: Vec<_> = json
        .as_object()
        .expect("an object")
        .keys()
        .cloned()
        .collect();
    assert_eq!(keys, ["text"], "the post carries one field");
    json["text"].as_str().expect("text").to_string()
}

#[tokio::test]
async fn a_slack_post_carries_the_event_the_thread_title_and_the_task_key_and_not_the_command() {
    let server = Http::start(Reply::ok("ok"));
    let url = format!("{}/services/T/B/X", server.base());
    let post = approval(None);
    let answer = slack::send(&url, &slack::text(&post), Duration::from_secs(5)).await;
    assert_eq!(answer, Answer::Delivered);
    let requests = server.requests();
    assert_eq!(requests.len(), 1);
    assert_eq!(requests[0].line, "POST /services/T/B/X HTTP/1.1");
    let text = body_text(&requests[0].body);
    for field in [
        "Approval requested",
        "Fix the flaky test",
        "TRV-12",
        "waits for you",
        "09:41",
    ] {
        assert!(text.contains(field), "{field} missing from {text:?}");
    }
    assert!(!text.to_lowercase().contains("command"), "{text:?}");
}

#[tokio::test]
async fn with_include_command_text_on_the_post_carries_it() {
    let server = Http::start(Reply::ok("ok"));
    let post = approval(Some("rm -rf build"));
    let _ = slack::send(&server.base(), &slack::text(&post), Duration::from_secs(5)).await;
    let text = body_text(&server.requests()[0].body);
    assert!(text.contains("rm -rf build"), "{text:?}");
}

#[tokio::test]
async fn a_slack_test_draws_connected_only_after_the_host_answered() {
    let refused = Http::start(Reply::status(404, "no_service"));
    let answer = slack::send(&refused.base(), "Tervin test", Duration::from_secs(5)).await;
    assert_eq!(
        answer,
        Answer::Refused {
            status: 404,
            words: "no_service".into()
        }
    );

    let slow = Http::start(Reply::after(Duration::from_millis(1500)));
    let answer = slack::send(&slow.base(), "Tervin test", Duration::from_millis(300)).await;
    assert_eq!(answer, Answer::NoAnswer);

    let ok = Http::start(Reply::ok("ok"));
    assert_eq!(
        slack::send(&ok.base(), "Tervin test", Duration::from_secs(5)).await,
        Answer::Delivered
    );
}

#[test]
fn a_webhook_that_names_another_host_is_refused_before_a_byte_is_sent() {
    assert!(slack::checked_webhook("https://hooks.slack.com/services/T/B/X").is_ok());
    for url in [
        "http://hooks.slack.com/services/T/B/X",
        "https://hooks.slack.com.evil.example/services/x",
        "https://example.com/services/x",
        "https://user@hooks.slack.com@evil.example/x",
        "not a url",
    ] {
        let refused = slack::checked_webhook(url).expect_err(url);
        assert!(
            !refused.contains("services"),
            "the refusal quoted the URL: {refused}"
        );
    }
}

#[tokio::test]
async fn a_refusal_that_echoes_the_webhook_never_gets_it_into_the_words() {
    // Review finding 1, Slack's half: the URL is the secret, and a refusal may quote it.
    let server = Http::start(Reply::status(
        404,
        "invalid webhook /services/T/B/SECRETPATH",
    ));
    let url = format!("{}/services/T/B/SECRETPATH", server.base());
    let words = slack::send(&url, "t", Duration::from_secs(5)).await.words();
    assert!(!words.contains("SECRETPATH"), "{words}");
    assert!(words.contains("404"), "{words}");
}

#[tokio::test]
async fn a_post_cut_off_is_never_delivered() {
    // Review finding 12.
    let server = Http::start(Reply::cut_off("ok", 100));
    let answer = slack::send(&server.base(), "t", Duration::from_secs(5)).await;
    assert_ne!(answer, Answer::Delivered);
}
