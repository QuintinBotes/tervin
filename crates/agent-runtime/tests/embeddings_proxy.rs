//! An embedder's request goes to the embedder, whatever proxy the environment names: one test
//! alone in its binary, since it sets `HTTP_PROXY` for the whole process.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

/// A listener that counts connections and answers each with `body`.
fn listen(body: &'static str) -> (String, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = listener.local_addr().unwrap().to_string();
    let seen = Arc::new(AtomicUsize::new(0));
    let count = seen.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            count.fetch_add(1, Ordering::SeqCst);
            let mut buf = [0u8; 65536];
            let _ = stream.read(&mut buf);
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
        }
    });
    (at, seen)
}

#[tokio::test]
async fn an_environment_proxy_is_never_given_the_text() {
    let (proxy, through_proxy) = listen("{}");
    let (embedder, direct) = listen(r#"{"data":[{"index":0,"embedding":[1.0]}]}"#);
    for name in ["HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"] {
        std::env::set_var(name, format!("http://{proxy}"));
    }
    for name in ["NO_PROXY", "no_proxy"] {
        std::env::remove_var(name);
    }
    let at = agent_runtime::local::embeddings::address(&format!("http://{embedder}/v1")).unwrap();
    let vectors = agent_runtime::local::embeddings::Embeddings::new(&at, "m", None)
        .embed(&["project text".into()])
        .await
        .unwrap();
    assert_eq!(vectors, vec![vec![1.0]]);
    assert_eq!(direct.load(Ordering::SeqCst), 1);
    assert_eq!(
        through_proxy.load(Ordering::SeqCst),
        0,
        "the proxy was sent the text"
    );
}
