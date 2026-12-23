//! Hand-written servers on loopback, each bound to port 0, for the connector tests.
//!
//! The real protocol over a real socket (Constitution II): a connector's request is read off
//! the wire as the far end would read it, and nothing here is a mock of `reqwest`.

#![allow(dead_code)]

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

/// One request as the server read it.
#[derive(Clone, Debug)]
pub struct Recorded {
    /// `GET /repos/o/r HTTP/1.1`.
    pub line: String,
    /// Lower-cased, in the order sent.
    pub header_names: Vec<String>,
    /// Every header with its value, for a test that looks for a value where it must not be.
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

/// What the server answers every request with.
#[derive(Clone)]
pub struct Reply {
    pub status: u16,
    pub body: String,
    /// Held before the answer, for a test of the bound.
    pub delay: Duration,
    /// Declare this length and send only `body`, then close: an answer cut off.
    pub declared: Option<usize>,
    /// Sent as a `Location` header, for a test of a redirect.
    pub location: Option<String>,
}

impl Reply {
    pub fn ok(body: &str) -> Self {
        Self {
            status: 200,
            body: body.to_string(),
            delay: Duration::ZERO,
            declared: None,
            location: None,
        }
    }

    /// A 200 that promises `declared` bytes and sends `body`, then closes.
    pub fn cut_off(body: &str, declared: usize) -> Self {
        Self {
            declared: Some(declared),
            ..Self::ok(body)
        }
    }

    pub fn status(status: u16, body: &str) -> Self {
        Self {
            status,
            body: body.to_string(),
            delay: Duration::ZERO,
            declared: None,
            location: None,
        }
    }

    /// A 302 that points at `location`.
    pub fn redirect(location: &str) -> Self {
        Self {
            location: Some(location.to_string()),
            ..Self::status(302, "")
        }
    }

    pub fn after(delay: Duration) -> Self {
        Self {
            status: 200,
            body: "{}".to_string(),
            delay,
            declared: None,
            location: None,
        }
    }
}

/// An HTTP/1.1 server that records every request and answers each with one [`Reply`].
pub struct Http {
    pub addr: SocketAddr,
    requests: Arc<Mutex<Vec<Recorded>>>,
}

impl Http {
    pub fn start(reply: Reply) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("a loopback port");
        let addr = listener.local_addr().expect("its address");
        let requests = Arc::new(Mutex::new(Vec::new()));
        let seen = requests.clone();
        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { return };
                let seen = seen.clone();
                let reply = reply.clone();
                thread::spawn(move || {
                    let mut reader = BufReader::new(stream.try_clone().expect("a second handle"));
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 {
                        return;
                    }
                    let mut headers = Vec::new();
                    let mut length = 0usize;
                    loop {
                        let mut header = String::new();
                        if reader.read_line(&mut header).unwrap_or(0) == 0 {
                            break;
                        }
                        let header = header.trim_end();
                        if header.is_empty() {
                            break;
                        }
                        if let Some((name, value)) = header.split_once(':') {
                            let name = name.trim().to_ascii_lowercase();
                            let value = value.trim().to_string();
                            if name == "content-length" {
                                length = value.parse().unwrap_or(0);
                            }
                            headers.push((name, value));
                        }
                    }
                    let mut body = vec![0; length];
                    let _ = reader.read_exact(&mut body);
                    seen.lock().expect("the record").push(Recorded {
                        line: line.trim_end().to_string(),
                        header_names: headers.iter().map(|(n, _)| n.clone()).collect(),
                        headers,
                        body,
                    });
                    thread::sleep(reply.delay);
                    let location = reply
                        .location
                        .map(|to| format!("location: {to}\r\n"))
                        .unwrap_or_default();
                    let _ = write!(
                        stream,
                        "HTTP/1.1 {} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n{location}\r\n{}",
                        reply.status,
                        reply.declared.unwrap_or(reply.body.len()),
                        reply.body
                    );
                });
            }
        });
        Self { addr, requests }
    }

    /// `http://127.0.0.1:<port>`, with no trailing slash.
    pub fn base(&self) -> String {
        format!("http://{}", self.addr)
    }

    pub fn requests(&self) -> Vec<Recorded> {
        self.requests.lock().expect("the record").clone()
    }
}
