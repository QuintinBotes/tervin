//! GitHub, through a token from a variable the person names (default `GITHUB_TOKEN`).
//!
//! The one request is `GET /repos/{owner}/{repo}` for the open project's `origin`, sent on a
//! press of Test connection. Its answer is the row's words; nothing else is read or kept.

use crate::Connector;

/// The one host this connector reaches.
pub const HOST: &str = "api.github.com";

pub const CONNECTOR: Connector = Connector {
    id: "github",
    display: "GitHub",
    hosts: &[HOST],
    host_example: None,
    sends: &[
        "Authorization: the token's value",
        "User-Agent: Tervin",
        "Accept: application/vnd.github+json",
        "the repository's owner and name, in the path",
    ],
    variable: "GITHUB_TOKEN",
    note: "Not tested. Nothing has been sent to api.github.com, so whether the token reaches \
           this repository is unknown until Test connection answers.",
};

/// What one test learned.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    /// GitHub answered with the repository, named as GitHub names it.
    Reached { full_name: String },
    /// GitHub answered with a refusal: the status and the words it sent.
    Refused { status: u16, words: String },
    /// No answer within the bound. Not a failure: nothing was refused.
    NoAnswer,
    /// The request did not reach an answer: why.
    Unreached(String),
}

impl Answer {
    /// The row's sentence, which never holds the token.
    pub fn words(&self, variable: &str, owner: &str, repo: &str, host: &str) -> String {
        match self {
            Answer::Reached { full_name } => {
                format!("Reached {full_name} with {variable}. Sends to {host}.")
            }
            Answer::Refused { status, words } if words.is_empty() => {
                format!("{host} answered {status} for {owner}/{repo}")
            }
            Answer::Refused { status, words } => format!("{host} answered {status}: {words}"),
            Answer::NoAnswer => format!(
                "{host} gave no answer in {} s",
                crate::TEST_TIMEOUT.as_secs()
            ),
            Answer::Unreached(why) => format!("{host} was not reached: {why}"),
        }
    }

    /// Whether the row may say `Connected`.
    pub fn ok(&self) -> bool {
        matches!(self, Answer::Reached { .. })
    }
}

/// `owner` and `repo` from a remote's web URL, for a github.com remote only.
pub fn repository(web_url: &str) -> Option<(String, String)> {
    let url = crate::http::Url::parse(web_url).ok()?;
    if url.host_str()? != "github.com" {
        return None;
    }
    let mut parts = url.path_segments()?.filter(|part| !part.is_empty());
    let owner = parts.next()?.to_string();
    let repo = parts.next()?.trim_end_matches(".git").to_string();
    (parts.next().is_none() && !repo.is_empty()).then_some((owner, repo))
}

/// `GET {base}/repos/{owner}/{repo}` with the token, bounded by `within`.
///
/// `base` is `https://api.github.com` in production; a test names its loopback server. The
/// client follows no redirect and uses no proxy, so the request goes where the row said.
pub async fn test(
    base: &str,
    owner: &str,
    repo: &str,
    token: &str,
    within: std::time::Duration,
) -> Answer {
    let url = format!("{base}/repos/{owner}/{repo}");
    let headers = [
        ("User-Agent", "Tervin"),
        ("Accept", "application/vnd.github+json"),
        ("X-GitHub-Api-Version", "2022-11-28"),
    ];
    match crate::http::get(&url, token, &headers, within).await {
        crate::http::Reply::Answered { status: 200, body } => {
            match serde_json::from_slice::<serde_json::Value>(&body)
                .ok()
                .and_then(|json| json.get("full_name")?.as_str().map(str::to_string))
            {
                Some(full_name) => Answer::Reached {
                    full_name: crate::http::scrub(&full_name, token, "[the token]"),
                },
                None => Answer::Unreached("the answer did not name a repository".into()),
            }
        }
        crate::http::Reply::Answered { status, body } => Answer::Refused {
            status,
            words: serde_json::from_slice::<serde_json::Value>(&body)
                .ok()
                .and_then(|json| json.get("message")?.as_str().map(str::to_string))
                .map(|words| crate::http::scrub(&words, token, "[the token]"))
                .unwrap_or_default(),
        },
        crate::http::Reply::NoAnswer => Answer::NoAnswer,
        crate::http::Reply::Unreached(why) => Answer::Unreached(why),
    }
}
