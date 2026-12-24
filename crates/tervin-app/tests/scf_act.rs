//! Acting on SCF from Tervin (spec 042 US4): the one bounded request, an approval answered and a
//! run started, against a hand-written HTTP/1.1 server on `127.0.0.1` that records each
//! request's line, headers and body. The answers are shaped as SCF's `approvals.py` and
//! `agent.py` write them at `30de54b0f`. Nothing here reaches a real SCF server.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use tervin_app::scf::{self, Answer};

const START: &str = "scfpat_start_fixture_value";

/// One request as it arrived.
#[derive(Debug, Clone)]
struct Seen {
    line: String,
    head: String,
    body: String,
}

/// What the server does with one request.
#[derive(Clone)]
enum Act {
    Json(u16, Value),
    /// These bytes and nothing else, then the connection closes.
    Raw(String),
}

struct Server {
    base: String,
    seen: Arc<Mutex<Vec<Seen>>>,
}

impl Server {
    fn seen(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }
}

/// Answer each request with what `script` says for its line and how many came before it.
fn serve(script: impl Fn(&str, usize) -> Act + Send + 'static) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let kept = seen.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { return };
            let request = read_request(&stream);
            let line = request.line.clone();
            let before = {
                let mut kept = kept.lock().unwrap();
                kept.push(request);
                kept.len() - 1
            };
            let _ = match script(&line, before) {
                Act::Raw(bytes) => stream.write_all(bytes.as_bytes()),
                Act::Json(status, body) => {
                    let body = body.to_string();
                    write!(
                        stream,
                        "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    )
                }
            };
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
    });
    Server { base, seen }
}

fn read_request(stream: &TcpStream) -> Seen {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let (mut line, mut head) = (String::new(), String::new());
    reader.read_line(&mut line).unwrap();
    let mut length = 0;
    loop {
        let mut row = String::new();
        if reader.read_line(&mut row).unwrap_or(0) == 0 || row == "\r\n" {
            break;
        }
        if let Some(n) = row.to_ascii_lowercase().strip_prefix("content-length:") {
            length = n.trim().parse().unwrap();
        }
        head.push_str(&row);
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).unwrap();
    Seen {
        line: line.trim().to_string(),
        head,
        body: String::from_utf8(body).unwrap(),
    }
}

async fn post(server: &Server, body: &Value) -> Answer {
    let method = reqwest::Method::POST;
    scf::request(method, &server.base, "/x", START, Some(body), &[START]).await
}

#[tokio::test]
async fn a_request_carries_its_body_and_the_bearer_and_the_answer_is_read_without_the_token() {
    // An echo written with an escape is the token too, once it is parsed.
    let escaped = START.replacen('s', "\\u0073", 1);
    let server = serve(move |_, _| {
        let body = format!(r#"{{"echo":"{escaped}","{START}":[1,"{START}"]}}"#);
        Act::Raw(format!(
            "HTTP/1.1 201 X\r\ncontent-length: {}\r\n\r\n{body}",
            body.len()
        ))
    });
    let sent = json!({"decision": "approve", "note": "é"});
    let Answer::Said { status, body } = post(&server, &sent).await else {
        panic!("no answer");
    };
    assert_eq!(status, 201);
    assert_eq!(body, json!({"echo": "<token>", "<token>": [1, "<token>"]}));
    let seen = server.seen();
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].line, "POST /x HTTP/1.1");
    assert!(seen[0].head.contains(&format!("Bearer {START}")));
    assert_eq!(serde_json::from_str::<Value>(&seen[0].body).unwrap(), sent);
}

#[tokio::test]
async fn a_connection_cut_before_or_inside_a_success_is_unseen_and_sent_once() {
    for cut in ["", "HTTP/1.1 200 OK\r\ncontent-length: 90\r\n\r\n{\"sta"] {
        let server = serve(move |_, _| Act::Raw(cut.into()));
        let answer = post(&server, &json!({})).await;
        assert!(matches!(answer, Answer::Unseen(_)), "{cut:?}: {answer:?}");
        assert_eq!(server.seen().len(), 1, "it is never repeated: {cut:?}");
    }
}

#[tokio::test]
async fn a_server_that_is_not_there_was_sent_nothing() {
    let port = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    let gone = Server {
        base: format!("http://{port}"),
        seen: Arc::default(),
    };
    let answer = post(&gone, &json!({})).await;
    assert!(matches!(answer, Answer::NotSent(_)), "{answer:?}");
    // Checked again here, whatever the caller read the address from.
    let far = scf::request(
        reqwest::Method::GET,
        "http://scf.test",
        "/x",
        START,
        None,
        &[],
    )
    .await;
    assert!(matches!(far, Answer::NotSent(_)), "{far:?}");
}

#[tokio::test]
async fn a_redirect_is_not_followed_and_an_endless_answer_is_stopped() {
    let elsewhere = serve(|_, _| Act::Json(200, json!({})));
    let to = elsewhere.base.clone();
    let server = serve(move |_, _| {
        Act::Raw(format!(
            "HTTP/1.1 307 X\r\nlocation: {to}/x\r\ncontent-length: 0\r\n\r\n"
        ))
    });
    let answer = post(&server, &json!({})).await;
    assert!(
        matches!(answer, Answer::Said { status: 307, .. }),
        "{answer:?}"
    );
    assert!(elsewhere.seen().is_empty(), "the token went nowhere else");

    let flood = serve(|_, _| {
        Act::Raw(format!(
            "HTTP/1.1 200 OK\r\n\r\n{}",
            "x".repeat(scf::READ_LIMIT + 1)
        ))
    });
    let Answer::Unseen(why) = post(&flood, &json!({})).await else {
        panic!("a flood is not an answer");
    };
    assert!(why.contains("more than 4 MiB"), "{why}");
}

#[test]
fn a_refusal_is_quoted_in_each_shape_scf_writes_one() {
    let words = |detail: Value| scf::said_no(409, &json!({ "detail": detail }));
    assert_eq!(
        words(json!("already approved")),
        "SCF answered HTTP 409: already approved"
    );
    assert_eq!(
        words(json!({"error": "held_out_scenarios_undecided", "message": "Decide 2 first"})),
        "SCF answered HTTP 409: Decide 2 first"
    );
    assert_eq!(
        words(json!([{"loc": ["body", "note"], "msg": "too long"}])),
        "SCF answered HTTP 409: [\"body\",\"note\"] too long"
    );
    assert_eq!(scf::said_no(502, &Value::Null), "SCF answered HTTP 502.");
}
