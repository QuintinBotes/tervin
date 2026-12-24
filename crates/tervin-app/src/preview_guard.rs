//! The preview's network guard: a proxy on loopback that lets a page reach only the
//! addresses its window was opened for.
//!
//! Spec 044, security design D2. It is a listening port, the one a released Tervin opens:
//! on `127.0.0.1` only, while a preview is open, and it answers nobody without a password
//! made for that window and held in this process's memory.
//!
//! It is one of three walls and not the whole of one (`specs/044-agent-driven-browser/
//! spikes.md`). macOS sends an address belonging to this Mac round any proxy, so on the
//! macOS that was watched a local page never uses this at all: what reaches it is every
//! name and every address elsewhere, and it refuses them all.

use std::io::{self, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, Shutdown, TcpListener, TcpStream};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use base64::Engine;

use crate::preview::Site;

pub const USER: &str = "tervin";

/// A request's first lines are a host name and a few headers; more is not a web view.
const LONGEST_HEAD: usize = 8 * 1024;
/// How long a caller may take to say what it wants. The only honest one is in the same Mac.
const HEAD_WAIT: Duration = Duration::from_secs(10);

const ASK: &[u8] = b"HTTP/1.1 407 Proxy Authentication Required\r\n\
    Proxy-Authenticate: Basic realm=\"tervin preview\"\r\nContent-Length: 0\r\n\r\n";
const REFUSED: &[u8] = b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
const NO_ANSWER: &[u8] =
    b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
const OPENED: &[u8] = b"HTTP/1.1 200 Connection established\r\n\r\n";

/// Where a guard is listening, and what it asks for.
pub struct Guard {
    pub port: u16,
    pub password: String,
}

struct Door {
    sites: Vec<Site>,
    expected: String,
}

/// Start the guard. `gone` is called if it ever stops, and the window must not outlive it.
pub fn start(sites: Vec<Site>, gone: impl FnOnce() + Send + 'static) -> io::Result<Guard> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let port = listener.local_addr()?.port();
    let mut secret = [0u8; 32];
    getrandom::fill(&mut secret).map_err(|e| io::Error::other(e.to_string()))?;
    let password: String = secret.iter().map(|b| format!("{b:02x}")).collect();
    let pair = base64::engine::general_purpose::STANDARD.encode(format!("{USER}:{password}"));
    let door = Arc::new(Door {
        sites,
        expected: format!("Basic {pair}"),
    });
    thread::Builder::new()
        .name("preview-guard".into())
        .spawn(move || {
            serve(&listener, &door);
            gone();
        })?;
    Ok(Guard { port, password })
}

/// Until the listener fails, which is the guard stopping.
fn serve(listener: &TcpListener, door: &Arc<Door>) {
    for caller in listener.incoming() {
        match caller {
            Ok(caller) => {
                let door = door.clone();
                let spawned = thread::Builder::new().spawn(move || {
                    // A caller that hung up is its own business.
                    let _ = answer(caller, &door);
                });
                if spawned.is_err() {
                    return;
                }
            }
            // That caller went before it was let in, which says nothing about the next.
            Err(e)
                if matches!(
                    e.kind(),
                    io::ErrorKind::ConnectionAborted | io::ErrorKind::Interrupted
                ) => {}
            Err(_) => return,
        }
    }
}

fn answer(mut caller: TcpStream, door: &Door) -> io::Result<()> {
    caller.set_read_timeout(Some(HEAD_WAIT))?;
    // Twice, because WebKit asks without the password and then again once told to give it.
    for _ in 0..2 {
        let head = read_head(&mut caller)?;
        if !door.knows(&head) {
            caller.write_all(ASK)?;
            continue;
        }
        let Some(site) = wanted(&head).filter(|site| door.sites.contains(site)) else {
            return caller.write_all(REFUSED);
        };
        let Some(server) = connect(&site) else {
            return caller.write_all(NO_ANSWER);
        };
        caller.write_all(OPENED)?;
        caller.set_read_timeout(None)?;
        return carry(caller, server);
    }
    Ok(())
}

/// Up to and including the empty line, and not a byte past it: what follows is the page's.
fn read_head(caller: &mut TcpStream) -> io::Result<String> {
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if head.len() >= LONGEST_HEAD {
            return Err(io::ErrorKind::InvalidData.into());
        }
        caller.read_exact(&mut byte)?;
        head.push(byte[0]);
    }
    String::from_utf8(head).map_err(|_| io::ErrorKind::InvalidData.into())
}

impl Door {
    fn knows(&self, head: &str) -> bool {
        head.lines().skip(1).any(|line| {
            line.split_once(':').is_some_and(|(name, value)| {
                name.eq_ignore_ascii_case("proxy-authorization") && value.trim() == self.expected
            })
        })
    }
}

/// The address in a `CONNECT`. Any other method is refused by not being one: WebKit asks
/// for a tunnel for plain `http` too.
fn wanted(head: &str) -> Option<Site> {
    let mut words = head.lines().next()?.split(' ');
    if words.next()? != "CONNECT" {
        return None;
    }
    let (host, port) = words.next()?.rsplit_once(':')?;
    // WebKit writes an IPv6 address here without the brackets it has in a URL.
    let host = match host.trim_matches(['[', ']']) {
        v6 if v6.contains(':') => format!("[{v6}]"),
        host => host.to_ascii_lowercase(),
    };
    Some(Site {
        host,
        port: port.parse().ok()?,
    })
}

/// Connect to a site by its loopback address, so that no name is ever looked up.
fn connect(site: &Site) -> Option<TcpStream> {
    let addresses: Vec<IpAddr> = match site.host.trim_matches(['[', ']']) {
        "localhost" => vec![Ipv4Addr::LOCALHOST.into(), Ipv6Addr::LOCALHOST.into()],
        literal => literal
            .parse()
            .ok()
            .filter(IpAddr::is_loopback)
            .into_iter()
            .collect(),
    };
    addresses
        .into_iter()
        .find_map(|address| TcpStream::connect((address, site.port)).ok())
}

fn carry(mut caller: TcpStream, mut server: TcpStream) -> io::Result<()> {
    let (mut from, mut to) = (caller.try_clone()?, server.try_clone()?);
    let upwards = thread::Builder::new().spawn(move || {
        let _ = io::copy(&mut from, &mut to);
        let _ = to.shutdown(Shutdown::Write);
    })?;
    let _ = io::copy(&mut server, &mut caller);
    let _ = caller.shutdown(Shutdown::Write);
    let _ = upwards.join();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A guard for one site, and what a caller is told.
    fn ask(sites: Vec<Site>, line: &str, password: Option<&str>) -> (TcpStream, String) {
        let guard = start(sites, || {}).unwrap();
        let password = password.unwrap_or(&guard.password).to_string();
        let pair = base64::engine::general_purpose::STANDARD.encode(format!("{USER}:{password}"));
        let mut caller = TcpStream::connect((Ipv4Addr::LOCALHOST, guard.port)).unwrap();
        caller
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        write!(
            caller,
            "{line} HTTP/1.1\r\nproxy-authorization: Basic {pair}\r\n\r\n"
        )
        .unwrap();
        let head = read_head(&mut caller).unwrap();
        (caller, head)
    }

    fn site(host: &str, port: u16) -> Site {
        Site {
            host: host.to_string(),
            port,
        }
    }

    #[test]
    fn the_guard_carries_a_page_to_the_address_its_window_was_opened_for() {
        let server = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = server.local_addr().unwrap().port();
        thread::spawn(move || {
            let (mut page, _) = server.accept().unwrap();
            let mut said = [0; 5];
            page.read_exact(&mut said).unwrap();
            page.write_all(&said).unwrap();
        });
        let (mut caller, head) = ask(
            vec![site("localhost", port)],
            &format!("CONNECT localhost:{port}"),
            None,
        );
        assert!(head.starts_with("HTTP/1.1 200"), "{head}");
        caller.write_all(b"hello").unwrap();
        let mut back = [0; 5];
        caller.read_exact(&mut back).unwrap();
        assert_eq!(&back, b"hello");
    }

    #[test]
    fn the_guard_refuses_every_address_but_the_ones_it_was_given() {
        let server = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = server.local_addr().unwrap().port();
        server.set_nonblocking(true).unwrap();
        for line in [
            // Refused before it is looked up: the list is compared first, and it holds
            // loopback only.
            "CONNECT example.com:443".to_string(),
            "CONNECT localhost.example.com:80".to_string(),
            "CONNECT 192.168.0.1:80".to_string(),
            // The same port under another of this machine's names, and the next port.
            format!("CONNECT localhost:{port}"),
            format!("CONNECT ::1:{port}"),
            format!("CONNECT 127.0.0.1:{}", port.wrapping_add(1)),
            // Not a tunnel.
            format!("GET http://127.0.0.1:{port}/"),
        ] {
            let (_, head) = ask(vec![site("127.0.0.1", port)], &line, None);
            assert!(head.starts_with("HTTP/1.1 403"), "{line}: {head}");
        }
        assert!(server.accept().is_err(), "the guard connected to something");
    }

    #[test]
    fn a_caller_without_the_password_is_let_reach_nothing() {
        let server = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = server.local_addr().unwrap().port();
        server.set_nonblocking(true).unwrap();
        let line = format!("CONNECT 127.0.0.1:{port}");
        let (_, head) = ask(vec![site("127.0.0.1", port)], &line, Some("guess"));
        assert!(head.starts_with("HTTP/1.1 407"), "{head}");
        assert!(server.accept().is_err(), "the guard connected to something");
    }
}
