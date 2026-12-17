//! A hand-written HTTP server on loopback that answers `POST /v1/embeddings` the way an
//! OpenAI-compatible embedder does, and records every request it is sent.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

pub struct Request {
    pub path: String,
    /// Names lower-cased.
    pub headers: Vec<(String, String)>,
    pub body: serde_json::Value,
}

pub struct Embedder {
    port: u16,
    requests: Arc<Mutex<Vec<Request>>>,
    answering: Arc<AtomicBool>,
}

impl Embedder {
    pub fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let answering = Arc::new(AtomicBool::new(true));
        let (seen, on) = (requests.clone(), answering.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut first = String::new();
                if reader.read_line(&mut first).is_err() {
                    continue;
                }
                let path = first.split_whitespace().nth(1).unwrap_or("").to_string();
                let mut headers = Vec::new();
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    if let Some((name, value)) = line.trim_end().split_once(':') {
                        headers.push((name.trim().to_lowercase(), value.trim().to_string()));
                    }
                }
                let length = headers
                    .iter()
                    .find(|(name, _)| name == "content-length")
                    .and_then(|(_, value)| value.parse().ok())
                    .unwrap_or(0);
                let mut body = vec![0; length];
                let _ = reader.read_exact(&mut body);
                let body: serde_json::Value =
                    serde_json::from_slice(&body).unwrap_or(serde_json::Value::Null);
                let inputs: Vec<String> = body["input"]
                    .as_array()
                    .map(|all| {
                        all.iter()
                            .map(|text| text.as_str().unwrap_or("").to_string())
                            .collect()
                    })
                    .unwrap_or_default();
                seen.lock().unwrap().push(Request {
                    path,
                    headers,
                    body,
                });
                let (status, answer) = if on.load(Ordering::SeqCst) {
                    let data: Vec<serde_json::Value> = inputs
                        .iter()
                        .enumerate()
                        .map(|(index, text)| {
                            serde_json::json!({ "index": index, "embedding": vector(text) })
                        })
                        .collect();
                    ("200 OK", serde_json::json!({ "data": data }).to_string())
                } else {
                    ("503 Service Unavailable", "{}".to_string())
                };
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{answer}",
                    answer.len()
                );
            }
        });
        Self {
            port,
            requests,
            answering,
        }
    }

    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}/v1", self.port)
    }

    pub fn requests(&self) -> std::sync::MutexGuard<'_, Vec<Request>> {
        self.requests.lock().unwrap()
    }

    /// Every input sent so far, in order.
    pub fn inputs(&self) -> Vec<String> {
        self.requests()
            .iter()
            .flat_map(|r| r.body["input"].as_array().cloned().unwrap_or_default())
            .map(|text| text.as_str().unwrap_or("").to_string())
            .collect()
    }

    /// From now on every request is answered 503.
    pub fn stop_answering(&self) {
        self.answering.store(false, Ordering::SeqCst);
    }
}

/// A fixed vector for a text: equal texts, equal vectors.
fn vector(text: &str) -> Vec<f32> {
    vec![
        1.0,
        text.matches("walrus").count() as f32,
        text.len() as f32 / 100.0,
    ]
}
