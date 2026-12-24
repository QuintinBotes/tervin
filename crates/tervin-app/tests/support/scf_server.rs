//! A hand-written HTTP/1.1 server on `127.0.0.1` that records each request's line, headers and
//! body, for the tests that act on SCF. Nothing here reaches a real SCF server.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};

use serde_json::Value;

/// One request as it arrived.
#[derive(Debug, Clone)]
pub struct Seen {
    pub line: String,
    pub head: String,
    pub body: String,
}

/// What the server does with one request.
#[derive(Clone)]
pub enum Act {
    Json(u16, Value),
    /// The answer, this long after it was decided. Other requests are answered meanwhile.
    #[allow(dead_code, reason = "one of the two files that include this uses it")]
    Slow(std::time::Duration, Box<Act>),
    /// These bytes and nothing else, then the connection closes.
    Raw(String),
}

pub struct Server {
    pub base: String,
    pub seen: Arc<Mutex<Vec<Seen>>>,
}

impl Server {
    pub fn seen(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }
}

/// Answer each request with what `script` says for its line and how many came before it.
pub fn serve(script: impl Fn(&str, usize) -> Act + Send + 'static) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let kept = seen.clone();
    let script = Arc::new(Mutex::new(script));
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(stream) = stream else { return };
            let request = read_request(&stream);
            let line = request.line.clone();
            let before = {
                let mut kept = kept.lock().unwrap();
                kept.push(request);
                kept.len() - 1
            };
            let answer = script.lock().unwrap()(&line, before);
            std::thread::spawn(move || answer_with(stream, answer));
        }
    });
    Server { base, seen }
}

fn answer_with(mut stream: TcpStream, answer: Act) {
    let _ = match answer {
        Act::Slow(wait, answer) => {
            std::thread::sleep(wait);
            return answer_with(stream, *answer);
        }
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
