//! The seven outside trackers: one table, and the one read a test of each sends.
//!
//! A test asks the service who the credential belongs to and keeps the account's name. No
//! issue is listed, nothing is written and nothing polls. Each row's request is from the
//! service's own API pages, read on 2026-12-23 and cited beside it; the tests answer in the
//! shapes those pages give, and no live service was reached.

use crate::Connector;
use base64::Engine as _;
use serde_json::Value;

/// How a tracker takes the credential.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Auth {
    /// `Authorization: Basic base64(email:api_token)`, from a variable holding `email:api_token`.
    Basic,
    /// `Authorization: Bearer <token>`.
    Bearer,
    /// `Authorization: <token>`, with no scheme.
    Bare,
    /// Trello's `Authorization: OAuth ...`, from a variable holding `key:token`. The query
    /// form its page also gives would put both in a URL.
    KeyAndToken,
    /// GitLab's `PRIVATE-TOKEN: <token>`.
    PrivateToken,
}

/// One tracker.
#[derive(Debug, Clone, Copy)]
pub struct Tracker {
    pub connector: Connector,
    /// The path and query of the one request.
    pub path: &'static str,
    auth: Auth,
    /// A GraphQL query's body, sent as a `POST`; a `GET` when there is none.
    body: Option<&'static str>,
    /// Where the answer names the account.
    account: &'static str,
}

const AGENT: &str = "User-Agent: Tervin";
const ACCEPT: &str = "Accept: application/json";

/// The one table of the seven, in the order the Board sync row names them.
pub const TABLE: [Tracker; 7] = [
    // https://developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis/ and
    // `GET /rest/api/3/myself` in /cloud/jira/platform/rest/v3/api-group-myself/. A token
    // with scopes answers at api.atlassian.com instead, which is not built:
    // https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/
    Tracker {
        connector: Connector {
            id: "jira",
            display: "Jira",
            hosts: &[],
            host_example: Some("your-domain.atlassian.net"),
            sends: &[
                "Authorization: Basic with the variable's value, which is email:api_token, in base64 (a token without scopes)",
                AGENT,
                ACCEPT,
            ],
            variable: "JIRA_EMAIL_TOKEN",
            note: "Not tested. Nothing has been sent to the Jira site you name, so whether it \
                   takes the email and token is unknown until Test connection answers.",
        },
        path: "/rest/api/3/myself",
        auth: Auth::Basic,
        body: None,
        account: "/displayName",
    },
    // https://linear.app/developers/graphql: a personal API key goes with no scheme.
    Tracker {
        connector: Connector {
            id: "linear",
            display: "Linear",
            hosts: &["api.linear.app"],
            host_example: None,
            sends: &[
                "Authorization: the personal API key",
                AGENT,
                ACCEPT,
                "a query for your account's name",
            ],
            variable: "LINEAR_API_KEY",
            note: "Not tested. Nothing has been sent to api.linear.app, so whether the key is \
                   accepted is unknown until Test connection answers.",
        },
        path: "/graphql",
        auth: Auth::Bare,
        body: Some(r#"{"query":"query { viewer { name } }"}"#),
        account: "/data/viewer/name",
    },
    // https://developers.asana.com/reference/getuser: `me` stands for the token's own user.
    Tracker {
        connector: Connector {
            id: "asana",
            display: "Asana",
            hosts: &["app.asana.com"],
            host_example: None,
            sends: &["Authorization: Bearer with the access token", AGENT, ACCEPT],
            variable: "ASANA_ACCESS_TOKEN",
            note: "Not tested. Nothing has been sent to app.asana.com, so whether the token is \
                   accepted is unknown until Test connection answers.",
        },
        path: "/api/1.0/users/me?opt_fields=name",
        auth: Auth::Bearer,
        body: None,
        account: "/data/name",
    },
    // https://developer.monday.com/api-reference/docs/authentication and /reference/me: the
    // token goes with no scheme.
    Tracker {
        connector: Connector {
            id: "monday",
            display: "Monday",
            hosts: &["api.monday.com"],
            host_example: None,
            sends: &[
                "Authorization: the API token",
                AGENT,
                ACCEPT,
                "a query for your account's name",
            ],
            variable: "MONDAY_API_TOKEN",
            note: "Not tested. Nothing has been sent to api.monday.com, so whether the token is \
                   accepted is unknown until Test connection answers.",
        },
        path: "/v2",
        auth: Auth::Bare,
        body: Some(r#"{"query":"query { me { name } }"}"#),
        account: "/data/me/name",
    },
    // https://developer.clickup.com/reference/getauthorizeduser: a personal token (`pk_...`)
    // goes with no scheme.
    Tracker {
        connector: Connector {
            id: "clickup",
            display: "ClickUp",
            hosts: &["api.clickup.com"],
            host_example: None,
            sends: &["Authorization: the personal API token", AGENT, ACCEPT],
            variable: "CLICKUP_API_TOKEN",
            note: "Not tested. Nothing has been sent to api.clickup.com, so whether the token is \
                   accepted is unknown until Test connection answers.",
        },
        path: "/api/v2/user",
        auth: Auth::Bare,
        body: None,
        account: "/user/username",
    },
    // https://developer.atlassian.com/cloud/trello/guides/rest-api/authorization/ for the
    // header, /cloud/trello/guides/rest-api/api-introduction/ for `/1/members/me`.
    Tracker {
        connector: Connector {
            id: "trello",
            display: "Trello",
            hosts: &["api.trello.com"],
            host_example: None,
            sends: &[
                "Authorization: OAuth with the API key and the token, from a variable that holds key:token",
                AGENT,
                ACCEPT,
            ],
            variable: "TRELLO_KEY_TOKEN",
            note: "Not tested. Nothing has been sent to api.trello.com, so whether the key and \
                   token are accepted is unknown until Test connection answers.",
        },
        path: "/1/members/me?fields=username",
        auth: Auth::KeyAndToken,
        body: None,
        account: "/username",
    },
    // https://docs.gitlab.com/api/users/ (`GET /user`) and
    // https://docs.gitlab.com/api/rest/authentication/ (`PRIVATE-TOKEN`).
    Tracker {
        connector: Connector {
            id: "gitlab",
            display: "GitLab",
            hosts: &[],
            host_example: Some("gitlab.com"),
            sends: &["PRIVATE-TOKEN: the access token", AGENT, ACCEPT],
            variable: "GITLAB_TOKEN",
            note: "Not tested. Nothing has been sent to the GitLab host you name, so whether the \
                   token is accepted is unknown until Test connection answers.",
        },
        path: "/api/v4/user",
        auth: Auth::PrivateToken,
        body: None,
        account: "/username",
    },
];

pub fn find(kind: &str) -> Option<&'static Tracker> {
    const ROWS: &[Tracker] = &TABLE;
    ROWS.iter().find(|tracker| tracker.connector.id == kind)
}

/// `host[:port]` from what a person typed, an address or a bare host. HTTPS only, and nothing
/// but the host: the request's path is Tervin's own. The refusal never quotes the input, which
/// may hold a pasted credential.
pub fn checked_host(typed: &str) -> Result<String, String> {
    let typed = typed.trim();
    let address = if typed.contains("://") {
        typed.to_string()
    } else {
        format!("https://{typed}")
    };
    let url = crate::http::Url::parse(&address)
        .map_err(|_| "That is not a host Tervin can read. Name one such as gitlab.com.")?;
    if url.scheme() != "https" {
        return Err("Tervin sends a credential to a tracker over HTTPS only.".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Put no name or password in the host: they are read from the variable.".into());
    }
    if url.path() != "/" || url.query().is_some() || url.fragment().is_some() {
        return Err("Name the host alone, with no path or query.".into());
    }
    let host = url.host_str().ok_or("Name a host.")?;
    if url.port() == Some(0) {
        return Err("No server answers on port 0.".into());
    }
    Ok(url
        .port()
        .map_or(host.to_string(), |port| format!("{host}:{port}")))
}

/// What one test learned.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    /// The service named the account the credential belongs to.
    Account(String),
    Refused {
        status: u16,
        words: String,
    },
    /// The service answered 200 and named no account, so nothing was established.
    Unnamed,
    /// No answer within the bound. Not a failure: nothing was refused.
    NoAnswer,
    Unreached(String),
}

impl Answer {
    /// The row's sentence, which never holds the credential.
    pub fn words(&self, display: &str, variable: &str, host: &str) -> String {
        match self {
            Answer::Account(account) => {
                format!("{display} answered as {account} with {variable}. Sends to {host}.")
            }
            Answer::Refused { status, words } if words.is_empty() => {
                format!("{host} answered {status}")
            }
            Answer::Refused { status, words } => format!("{host} answered {status}: {words}"),
            Answer::Unnamed => format!("{host} answered, but named no account"),
            Answer::NoAnswer => format!(
                "{host} gave no answer in {} s",
                crate::TEST_TIMEOUT.as_secs()
            ),
            Answer::Unreached(why) => format!("{host} was not reached: {why}"),
        }
    }

    pub fn ok(&self) -> bool {
        matches!(self, Answer::Account(_))
    }
}

/// The two halves of a variable that holds both.
fn halves<'a>(secret: &'a str, holds: &str) -> Result<(&'a str, &'a str), String> {
    secret
        .split_once(':')
        .filter(|(first, second)| !first.is_empty() && !second.is_empty())
        .ok_or_else(|| format!("must hold {holds}, so nothing was sent"))
}

impl Tracker {
    /// The header the credential goes in, and every form of it to take out of an answer,
    /// the longest first so that no part is left behind.
    fn credential(&self, secret: &str) -> Result<(&'static str, String, Vec<String>), String> {
        const AUTHORIZATION: &str = "Authorization";
        let own = secret.to_string();
        Ok(match self.auth {
            Auth::Bearer => (AUTHORIZATION, format!("Bearer {secret}"), vec![own]),
            Auth::Bare => (AUTHORIZATION, own.clone(), vec![own]),
            Auth::PrivateToken => ("PRIVATE-TOKEN", own.clone(), vec![own]),
            Auth::Basic => {
                let (_, token) = halves(secret, "email:api_token")?;
                let encoded = base64::engine::general_purpose::STANDARD.encode(secret);
                let header = format!("Basic {encoded}");
                (AUTHORIZATION, header, vec![encoded, own, token.to_string()])
            }
            Auth::KeyAndToken => {
                let (key, token) = halves(secret, "key:token")?;
                let header = format!(r#"OAuth oauth_consumer_key="{key}", oauth_token="{token}""#);
                let parts = vec![own, token.to_string(), key.to_string()];
                (AUTHORIZATION, header, parts)
            }
        })
    }

    /// One request to `base` with `secret`, bounded by `within`.
    ///
    /// `base` is `https://<host>` in production; a test names its loopback server. `Err` is a
    /// variable whose value is not in the form this tracker needs: nothing was sent.
    pub async fn test(
        &self,
        base: &str,
        secret: &str,
        within: std::time::Duration,
    ) -> Result<Answer, String> {
        let (name, value, secrets) = self.credential(secret)?;
        let url = format!("{base}{}", self.path);
        let headers = [("User-Agent", "Tervin"), ("Accept", "application/json")];
        let reply = crate::http::send_with(&url, (name, &value), &headers, self.body, within).await;
        let (status, body) = match reply {
            crate::http::Reply::Answered { status, body } => (status, body),
            crate::http::Reply::NoAnswer => return Ok(Answer::NoAnswer),
            crate::http::Reply::Unreached(why) => return Ok(Answer::Unreached(why)),
        };
        // Scrubbed before it is cut, so a cut never leaves half a credential unrecognised.
        let kept = |text: &str| -> String {
            let clean = secrets.iter().fold(text.to_string(), |text, secret| {
                crate::http::scrub(&text, secret, "[the credential]")
            });
            clean.trim().chars().take(200).collect()
        };
        if (300..400).contains(&status) {
            let words = "a redirect, which Tervin did not follow".into();
            return Ok(Answer::Refused { status, words });
        }
        let json = serde_json::from_slice::<Value>(&body).ok();
        // GraphQL answers an error with a 200 (Linear's and Monday's pages both say so).
        let failed = json
            .as_ref()
            .and_then(|json| json.get("errors")?.as_array())
            .is_some_and(|errors| !errors.is_empty());
        if status != 200 || failed {
            let words = kept(&refusal(json.as_ref(), &body));
            return Ok(Answer::Refused { status, words });
        }
        let account = json
            .as_ref()
            .and_then(|json| json.pointer(self.account)?.as_str())
            .map(kept)
            .filter(|account| !account.is_empty());
        Ok(account.map_or(Answer::Unnamed, Answer::Account))
    }
}

/// What a refusal said: its message where one is found, else the body as it came. A web page
/// says nothing a row can draw, so the status stands alone.
fn refusal(json: Option<&Value>, body: &[u8]) -> String {
    let Some(json) = json else {
        let text = String::from_utf8_lossy(body);
        return if text.trim_start().starts_with('<') {
            String::new()
        } else {
            text.into_owned()
        };
    };
    ["/errors/0/message", "/message"]
        .into_iter()
        .find_map(|at| json.pointer(at)?.as_str())
        .map_or_else(|| json.to_string(), str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_seven_trackers_are_named_whether_or_not_any_is_built() {
        let named: Vec<_> = TABLE.iter().map(|t| t.connector.display).collect();
        assert_eq!(
            named,
            ["Jira", "Linear", "Asana", "Monday", "ClickUp", "Trello", "GitLab"]
        );
        for tracker in &TABLE {
            assert!(
                crate::registry().contains(&tracker.connector),
                "{} is not in the one list of connectors",
                tracker.connector.id
            );
            assert_ne!(
                tracker.connector.hosts.is_empty(),
                tracker.connector.host_example.is_none(),
                "{} has a host of its own or one the person names, not both",
                tracker.connector.id
            );
        }
    }

    #[test]
    fn a_named_host_is_https_and_a_host_alone() {
        for (typed, host) in [
            ("gitlab.com", "gitlab.com"),
            (" https://GitLab.com/ ", "gitlab.com"),
            ("gitlab.example.com:8443", "gitlab.example.com:8443"),
            ("https://acme.atlassian.net", "acme.atlassian.net"),
        ] {
            assert_eq!(checked_host(typed).as_deref(), Ok(host), "{typed}");
            assert_eq!(checked_host(host).as_deref(), Ok(host), "checked again");
        }
        for typed in [
            "",
            "http://gitlab.com",
            "ftp://gitlab.com",
            "me:SECRET@gitlab.com",
            "gitlab.com:0",
            "gitlab.com/SECRET",
            "gitlab.com?token=SECRET",
            "gitlab.com#SECRET",
            "gitlab.com\\@SECRET.example",
        ] {
            let refused = checked_host(typed).expect_err(typed);
            assert!(!refused.contains("SECRET"), "{refused}");
        }
    }
}
