//! Slack, through an incoming webhook whose URL is read from a variable the person names.
//!
//! The URL is the secret: anyone holding it can post to the channel. It is read for one post
//! and dropped, and only its host is ever written down. A post carries the fields of
//! [`Post`] and nothing else; the command text only when its own switch is on (owner,
//! 2026-12-10: off by default, Slack only).

use crate::Connector;

/// The one host a webhook URL may name. Slack's incoming webhooks are all under it.
pub const HOST: &str = "hooks.slack.com";

pub const CONNECTOR: Connector = Connector {
    id: "slack",
    display: "Slack",
    hosts: &[HOST],
    host_example: None,
    sends: &[
        "the event",
        "the Thread's title",
        "the Task's key",
        "what the request waits on",
        "the time",
        "the command text, only with its switch on",
    ],
    variable: "SLACK_WEBHOOK_URL",
    note: "Not tested. No post has been sent to hooks.slack.com, so whether the webhook \
           reaches a channel is unknown until Test connection answers.",
};

/// One notification, as Slack is sent it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Post {
    /// "Approval requested", "Run failed", and the rest of the matrix's rows.
    pub event: String,
    pub thread_title: Option<String>,
    pub task_key: Option<String>,
    /// What a waiting request is held on, when it is one.
    pub deadline_kind: Option<String>,
    /// `HH:MM`, local time.
    pub when: String,
    /// Only when the person switched "include the command text" on.
    pub command: Option<String>,
}

/// The text Slack is sent for `post`.
pub fn text(post: &Post) -> String {
    let mut line = format!("Tervin: {}", post.event);
    if let Some(title) = &post.thread_title {
        line.push_str(&format!(" in \"{title}\""));
    }
    if let Some(key) = &post.task_key {
        line.push_str(&format!(" ({key})"));
    }
    if let Some(kind) = &post.deadline_kind {
        line.push_str(&format!(", {kind}"));
    }
    line.push_str(&format!(" at {}.", post.when));
    if let Some(command) = &post.command {
        line.push_str(&format!("\n`{command}`"));
    }
    line
}

/// What one post learned.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    Delivered,
    Refused { status: u16, words: String },
    NoAnswer,
    Unreached(String),
}

impl Answer {
    /// The row's and the delivery log's sentence. Never the URL, which is the secret.
    pub fn words(&self) -> String {
        match self {
            Answer::Delivered => format!("{HOST} answered"),
            Answer::Refused { status, words } if words.is_empty() => {
                format!("{HOST} answered {status}")
            }
            Answer::Refused { status, words } => format!("{HOST} answered {status}: {words}"),
            Answer::NoAnswer => format!(
                "{HOST} gave no answer in {} s",
                crate::TEST_TIMEOUT.as_secs()
            ),
            Answer::Unreached(why) => format!("{HOST} was not reached: {why}"),
        }
    }

    pub fn ok(&self) -> bool {
        matches!(self, Answer::Delivered)
    }
}

/// Refused unless `url` is `https://hooks.slack.com/...` with no user or port of its own.
///
/// A variable that names any other place is refused before a byte is sent: the row named
/// hooks.slack.com, and a post somewhere else would be a send the person did not see named.
/// The refusal never quotes the URL, which is the secret.
pub fn checked_webhook(url: &str) -> Result<(), String> {
    let refused = || Err(format!("the webhook URL is not an https://{HOST}/ address"));
    let Ok(parsed) = crate::http::Url::parse(url) else {
        return refused();
    };
    if parsed.scheme() != "https"
        || parsed.host_str() != Some(HOST)
        || parsed.port().is_some()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return refused();
    }
    Ok(())
}

/// Post `text` to `url` as Slack's `{"text": ...}`, bounded by `within`.
///
/// `url` is checked by the caller in production; a test names its loopback server.
pub async fn send(url: &str, text: &str, within: std::time::Duration) -> Answer {
    let body = serde_json::json!({ "text": text }).to_string();
    match crate::http::post_json(url, body, within).await {
        crate::http::Reply::Answered { status: 200, .. } => Answer::Delivered,
        crate::http::Reply::Answered { status, body } => {
            // Slack answers a refusal with a short code such as `no_service`; anything that
            // quotes the URL, or its path, which is the secret part, is scrubbed first.
            let mut words =
                crate::http::scrub(&String::from_utf8_lossy(&body), url, "[the webhook]");
            if let Some(path) = crate::http::Url::parse(url)
                .ok()
                .map(|u| u.path().to_string())
            {
                if path.len() > 1 {
                    words = crate::http::scrub(&words, &path, "[the webhook]");
                }
            }
            Answer::Refused {
                status,
                words: words.chars().take(200).collect(),
            }
        }
        crate::http::Reply::NoAnswer => Answer::NoAnswer,
        crate::http::Reply::Unreached(why) => Answer::Unreached(why),
    }
}
