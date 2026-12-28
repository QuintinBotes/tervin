//! The port on this Mac that the phone's page is served from (#929).
//!
//! On `127.0.0.1` only. The person's own `tailscale serve` hands requests to it from their private
//! network, with `Host` as the phone typed it, so any other `Host` is refused, and any `Origin` but
//! the page's own. Neither proves who is calling, and nothing here relies on the network being
//! private: `phone.rs` decides what is done, on a passkey. One request to a connection, a page of
//! three fixed files, and one address that takes an [`Act`].

use std::net::Ipv4Addr;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Notify;

use crate::phone::{Act, Phone};

const PAGE: &str = include_str!("phone/page.html");
const SCRIPT: &str = include_str!("phone/page.js");
const STYLE: &str = include_str!("phone/page.css");

/// A request line and headers. A browser's, with Tailscale's own added, are about two.
const LONGEST_HEAD: usize = 16 * 1024;
/// A passkey's answer is under two.
const LONGEST_BODY: usize = 16 * 1024;
/// To say it whole. A phone on a poor network is slow, and a caller that says nothing is let go.
const READ_WAIT: Duration = Duration::from_secs(10);
/// To take the answer, for a caller that asks and never reads.
const WRITE_WAIT: Duration = Duration::from_secs(10);
/// One phone opens a few at a time.
const MOST_AT_ONCE: usize = 16;

/// Sent with everything. The page loads its own two files, talks to its own address, and may be
/// framed by nobody, so no other site can put its buttons under a person's finger.
const HEADERS: &str = "Content-Security-Policy: default-src 'none'; script-src 'self'; \
     style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; \
     frame-ancestors 'none'\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n\
     Cross-Origin-Resource-Policy: same-origin\r\nCache-Control: no-store\r\nConnection: close\r\n";

/// This Mac alone, whatever asks. Port 0 is one macOS picks.
pub async fn bind(port: u16) -> std::io::Result<TcpListener> {
    TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await
}

/// Until `stop`, and then for as long as `last` for the answers already begun.
pub async fn serve(listener: TcpListener, phone: Arc<Phone>, stop: Arc<Notify>, last: Duration) {
    let mut calls = tokio::task::JoinSet::new();
    loop {
        tokio::select! {
            () = stop.notified() => break,
            caller = listener.accept(), if calls.len() < MOST_AT_ONCE => match caller {
                Ok((caller, _)) => {
                    calls.spawn(answer(Arc::clone(&phone), caller));
                }
                // Out of file handles, most likely, and asking again at once would spin.
                Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
            },
            Some(_) = calls.join_next(), if !calls.is_empty() => {}
        }
    }
    drop(listener);
    let _ = tokio::time::timeout(last, async { while calls.join_next().await.is_some() {} }).await;
}

struct Reply {
    status: &'static str,
    kind: &'static str,
    body: String,
}

fn refused(status: &'static str, why: &str) -> Reply {
    Reply {
        status,
        kind: "application/json",
        body: json!({ "error": why }).to_string(),
    }
}

fn file(kind: &'static str, body: &str) -> Reply {
    Reply {
        status: "200 OK",
        kind,
        body: body.to_string(),
    }
}

async fn answer(phone: Arc<Phone>, mut caller: TcpStream) {
    let read = tokio::time::timeout(READ_WAIT, read(&phone, &mut caller)).await;
    let mut unread = false;
    let reply = match read {
        Ok(Some(Ok(asked))) => reply(phone, asked).await,
        Ok(Some(Err(reply))) => {
            unread = true;
            reply
        }
        Ok(None) | Err(_) => return,
    };
    let head = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}; charset=utf-8\r\nContent-Length: {}\r\n{HEADERS}\r\n",
        reply.status,
        reply.kind,
        reply.body.len()
    );
    let _ = tokio::time::timeout(WRITE_WAIT, async {
        caller.write_all(head.as_bytes()).await?;
        caller.write_all(reply.body.as_bytes()).await?;
        caller.shutdown().await?;
        // A body that was refused is still on its way, and closing over it would reset the
        // connection before the caller read why.
        let mut rest = [0u8; 4096];
        while unread && caller.read(&mut rest).await? > 0 {}
        std::io::Result::Ok(())
    })
    .await;
}

enum Asked {
    File(&'static str, &'static str),
    Act { act: Act, login: Option<String> },
}

async fn reply(phone: Arc<Phone>, asked: Asked) -> Reply {
    let (act, login) = match asked {
        Asked::File(kind, body) => return file(kind, body),
        Asked::Act { act, login } => (act, login),
    };
    // It reads the database, and a refusal waits for its audit rows.
    let did =
        tokio::task::spawn_blocking(move || phone.act(act, login.as_deref(), tervin_core::now()));
    match did.await {
        Ok(Ok(said)) => file("application/json", &Value::to_string(&said)),
        Ok(Err(why)) => refused("403 Forbidden", &why),
        Err(_) => refused("500 Internal Server Error", "Tervin could not do that."),
    }
}

/// The request, checked, or what to answer. `None` is a caller that went.
async fn read(phone: &Phone, caller: &mut TcpStream) -> Option<Result<Asked, Reply>> {
    let mut bytes = Vec::new();
    let end = loop {
        if caller.read_buf(&mut bytes).await.ok()? == 0 {
            return None;
        }
        match bytes.windows(4).position(|part| part == b"\r\n\r\n") {
            Some(at) if at < LONGEST_HEAD => break at + 4,
            None if bytes.len() < LONGEST_HEAD => {}
            _ => return Some(Err(refused("400 Bad Request", "That request is too long."))),
        }
    };
    let head = match head(phone.host().as_deref(), &bytes[..end]) {
        Ok(head) => head,
        Err(reply) => return Some(Err(reply)),
    };
    let (length, login) = match head {
        Head::File(kind, body) => return Some(Ok(Asked::File(kind, body))),
        Head::Act { length, login } => (length, login),
    };
    let mut body = bytes.split_off(end);
    while body.len() < length {
        if caller.read_buf(&mut body).await.ok()? == 0 {
            return None;
        }
    }
    // Nothing sent after it is read as another request: the connection closes with this one.
    body.truncate(length);
    Some(match serde_json::from_slice(&body) {
        Ok(act) => Ok(Asked::Act { act, login }),
        Err(_) => Err(refused(
            "400 Bad Request",
            "A phone cannot ask Tervin for that.",
        )),
    })
}

enum Head {
    File(&'static str, &'static str),
    Act {
        length: usize,
        login: Option<String>,
    },
}

/// `host` is the page's one name, and `None` where the door is closed.
fn head(host: Option<&str>, bytes: &[u8]) -> Result<Head, Reply> {
    let mut headers = [httparse::EMPTY_HEADER; 64];
    let mut request = httparse::Request::new(&mut headers);
    if !matches!(request.parse(bytes), Ok(httparse::Status::Complete(_))) {
        return Err(refused(
            "400 Bad Request",
            "Tervin cannot read that request.",
        ));
    }
    let all = |name: &str| -> Vec<&[u8]> {
        (request.headers.iter())
            .filter(|h| h.name.eq_ignore_ascii_case(name))
            .map(|h| h.value)
            .collect()
    };
    // First, so a page that reached this port by another name learns nothing.
    let named = host.is_some_and(|host| all("host")[..] == [host.as_bytes()]);
    if !named {
        return Err(refused(
            "403 Forbidden",
            "This is not the address of the page.",
        ));
    }
    let own = host
        .map(|host| format!("https://{host}"))
        .unwrap_or_default();
    let origin = all("origin");
    if !origin.is_empty() && origin[..] != [own.as_bytes()] {
        return Err(refused(
            "403 Forbidden",
            "Another site's page cannot use this address.",
        ));
    }
    match (request.method, request.path) {
        (Some("GET"), Some("/")) => Ok(Head::File("text/html", PAGE)),
        (Some("GET"), Some("/page.js")) => Ok(Head::File("text/javascript", SCRIPT)),
        (Some("GET"), Some("/page.css")) => Ok(Head::File("text/css", STYLE)),
        (Some("POST"), Some("/act")) => {
            // A browser names the page a `POST` comes from, always.
            if origin.is_empty() {
                return Err(refused(
                    "403 Forbidden",
                    "Another site's page cannot use this address.",
                ));
            }
            if !all("transfer-encoding").is_empty() {
                return Err(refused("411 Length Required", "Give the length."));
            }
            let length = match all("content-length")[..] {
                [one] => std::str::from_utf8(one).ok().and_then(|l| l.parse().ok()),
                _ => None,
            };
            let length = length
                .filter(|length| *length <= LONGEST_BODY)
                .ok_or_else(|| refused("400 Bad Request", "That request is too long."))?;
            let login = match all("tailscale-user-login")[..] {
                [one] => std::str::from_utf8(one).ok().map(str::to_string),
                _ => None,
            };
            Ok(Head::Act { length, login })
        }
        _ => Err(refused(
            "404 Not Found",
            "There is nothing at this address.",
        )),
    }
}
