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
//!
//! In an *internet* window it is the other way about (D2): it looks each name up itself, for
//! each connection, refuses the name if any answer is not public, dials an address it checked
//! and carries TLS and nothing else. It does not decrypt, so it knows a host and never a page.

use std::io::{self, Read, Write};
use std::net::{
    IpAddr, Ipv4Addr, Ipv6Addr, Shutdown, SocketAddr, TcpListener, TcpStream, ToSocketAddrs,
};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::Duration;

use base64::Engine;
use tervin_core::requests::{start as list, By, Ended, Feature, To};

use crate::preview::{public_name, Site};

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

/// How long one address of a site may take to answer before the next is tried.
const DIAL_WAIT: Duration = Duration::from_secs(10);

type LookUp = dyn Fn(&str) -> io::Result<Vec<IpAddr>> + Send + Sync;
pub type Dial = dyn Fn(SocketAddr) -> io::Result<TcpStream> + Send + Sync;

/// How an internet window's names become connections. Two functions, so that a test can stand
/// in for the internet without the checks between them knowing.
pub struct Internet {
    pub look_up: Box<LookUp>,
    pub dial: Box<Dial>,
}

impl Default for Internet {
    fn default() -> Internet {
        Internet {
            // The dot makes the name whole, so the network's own suffixes are not added to it.
            look_up: Box::new(|name| {
                let whole = format!("{}.:0", name.trim_end_matches('.'));
                Ok(whole.to_socket_addrs()?.map(|at| at.ip()).collect())
            }),
            dial: Box::new(|at| TcpStream::connect_timeout(&at, DIAL_WAIT)),
        }
    }
}

/// A test's internet: whatever address was asked for, this port of this machine.
#[cfg(debug_assertions)]
pub fn dialling_only(port: u16) -> Box<Dial> {
    Box::new(move |_| TcpStream::connect((Ipv4Addr::LOCALHOST, port)))
}

/// Where the guard lets a page go.
pub enum Lets {
    Sites(Vec<Site>),
    Internet(Internet),
}

struct Door {
    lets: Lets,
    expected: String,
}

/// Start the guard. `gone` is called if it ever stops, and the window must not outlive it.
pub fn start(lets: Lets, gone: impl FnOnce() + Send + 'static) -> io::Result<Guard> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let port = listener.local_addr()?.port();
    let mut secret = [0u8; 32];
    getrandom::fill(&mut secret).map_err(|e| io::Error::other(e.to_string()))?;
    let password: String = secret.iter().map(|b| format!("{b:02x}")).collect();
    let pair = base64::engine::general_purpose::STANDARD.encode(format!("{USER}:{password}"));
    let door = Arc::new(Door {
        lets,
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
        let Some(site) = wanted(&head) else {
            return caller.write_all(REFUSED);
        };
        let server = match &door.lets {
            Lets::Sites(sites) if !sites.contains(&site) => return caller.write_all(REFUSED),
            Lets::Sites(_) => connect(&site),
            Lets::Internet(internet) => match public_addresses(&site, internet) {
                Some(found) => {
                    let to = To::At("https", &site.host, site.port);
                    let listed = list(Feature::Preview, By::Page, to, None);
                    let server = found
                        .into_iter()
                        .find_map(|ip| (internet.dial)(SocketAddr::new(ip, site.port)).ok());
                    listed.ended(match server {
                        Some(_) => Ended::Answered,
                        None => Ended::NoConnection,
                    });
                    server
                }
                None => return caller.write_all(REFUSED),
            },
        };
        let Some(server) = server else {
            return caller.write_all(NO_ANSWER);
        };
        caller.write_all(OPENED)?;
        caller.set_read_timeout(None)?;
        return match door.lets {
            Lets::Sites(_) => carry(caller, server),
            Lets::Internet(_) => carry_tls(caller, server),
        };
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

/// Where a name leads now, if every answer is public. One that is not refuses the name, so
/// that a name with a public answer and a private one is never a choice between them. Asked
/// again for each connection: what a name meant a moment ago is nobody's promise.
pub(crate) fn public_addresses(site: &Site, internet: &Internet) -> Option<Vec<IpAddr>> {
    if !public_name(&site.host) {
        return None;
    }
    let found = (internet.look_up)(&site.host).ok()?;
    let near = own_networks()?;
    (!found.is_empty()
        && found
            .iter()
            .all(|ip| is_public(*ip) && !near.iter().any(|(at, mask)| same_net(*ip, *at, *mask))))
    .then_some(found)
}

/// Whether an address is one the whole internet shares. What is refused is IANA's list of
/// special ranges, and every IPv6 address that carries an IPv4 one inside it: 6to4, Teredo,
/// NAT64, and the mapped and compatible forms, which all sit outside what is let through.
fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, c, _] = v4.octets();
            !matches!(
                (a, b, c),
                (0 | 10 | 127 | 224..=255, ..)
                    | (100, 64..=127, _)
                    | (169, 254, _)
                    | (172, 16..=31, _)
                    | (192, 168, _)
                    | (192, 0, 0 | 2)
                    | (192, 88, 99)
                    | (198, 18 | 19, _)
                    | (198, 51, 100)
                    | (203, 0, 113)
            )
        }
        IpAddr::V6(v6) => {
            let [a, b, ..] = v6.segments();
            // Only 2000::/3 has been given out to the public.
            a & 0xe000 == 0x2000
                // Teredo, ORCHID and the rest of 2001::/23, then documentation, then 6to4.
                && !(a == 0x2001 && (b < 0x0200 || b == 0x0db8))
                && a != 0x2002
                && !(a == 0x3fff && b < 0x1000)
        }
    }
}

/// The networks this Mac is on, as an address and a mask: a machine beside it, or this Mac,
/// can hold a public address and still be nobody else's to reach. `None` if they cannot be
/// read, and then nothing is let through.
fn own_networks() -> Option<Vec<(IpAddr, IpAddr)>> {
    let ip = |at: *const libc::sockaddr| -> Option<IpAddr> {
        // SAFETY: `getifaddrs` gives null or a socket address of the family it names.
        unsafe {
            match i32::from(at.as_ref()?.sa_family) {
                libc::AF_INET => {
                    let at = &*at.cast::<libc::sockaddr_in>();
                    Some(Ipv4Addr::from(at.sin_addr.s_addr.to_ne_bytes()).into())
                }
                libc::AF_INET6 => {
                    let at = &*at.cast::<libc::sockaddr_in6>();
                    Some(Ipv6Addr::from(at.sin6_addr.s6_addr).into())
                }
                _ => None,
            }
        }
    };
    let mut first = std::ptr::null_mut();
    // SAFETY: a list `getifaddrs` made is read to its end and freed once.
    unsafe {
        if libc::getifaddrs(&mut first) != 0 {
            return None;
        }
        let mut near = Vec::new();
        let mut at = first;
        while let Some(one) = at.as_ref() {
            near.extend(ip(one.ifa_addr).zip(ip(one.ifa_netmask)));
            at = one.ifa_next;
        }
        libc::freeifaddrs(first);
        Some(near)
    }
}

/// Whether two addresses are on one network. An empty mask is a tunnel that says it holds
/// everything, which says nothing about who is near: then only the address itself counts.
fn same_net(ip: IpAddr, at: IpAddr, mask: IpAddr) -> bool {
    let bits = |ip: IpAddr| match ip {
        IpAddr::V4(v4) => u128::from(u32::from(v4)),
        IpAddr::V6(v6) => u128::from(v6),
    };
    let mask = match bits(mask) {
        0 => u128::MAX,
        mask => mask,
    };
    ip.is_ipv4() == at.is_ipv4() && bits(ip) & mask == bits(at) & mask
}

/// The kinds of TLS record the guard tells apart, by the first byte.
const HANDSHAKE: u8 = 22;
const PAST_THE_CERTIFICATE: u8 = 23;

/// Follows a client's TLS records by their headers, which are never encrypted.
#[derive(Default)]
struct Records {
    head: Vec<u8>,
    left: usize,
    begun: bool,
}

impl Records {
    /// Whether these bytes hold a record of type 23, or `Err` where the first is not TLS.
    fn past_the_certificate(&mut self, mut bytes: &[u8]) -> Result<bool, ()> {
        while !bytes.is_empty() {
            if self.left > 0 {
                let skip = self.left.min(bytes.len());
                self.left -= skip;
                bytes = &bytes[skip..];
                continue;
            }
            if self.head.is_empty() {
                match bytes[0] {
                    PAST_THE_CERTIFICATE if self.begun => return Ok(true),
                    HANDSHAKE => self.begun = true,
                    _ if !self.begun => return Err(()),
                    _ => {}
                }
            }
            self.head.push(bytes[0]);
            bytes = &bytes[1..];
            if self.head.len() == 5 {
                self.left = usize::from(u16::from_be_bytes([self.head[3], self.head[4]]));
                self.head.clear();
            }
        }
        Ok(false)
    }
}

/// [`carry`] for a server that may be hostile before the view has judged its certificate.
///
/// Until the view is past the certificate, the server closing is kept from it. A handshake
/// that dies there makes macOS judge the certificate itself and fetch from the address it
/// names, from a process no proxy covers (`spikes.md`, "S1, finished for internet windows").
/// A client's first record of type 23 is taken for having gone past: in TLS 1.3 its last
/// handshake message, in 1.2 its request. TLS would let early data be that record too, and the
/// view was watched to send none; it is evidence and not proof. The view closing ends both ways.
fn carry_tls(mut caller: TcpStream, mut server: TcpStream) -> io::Result<()> {
    let (mut from, mut to) = (caller.try_clone()?, server.try_clone()?);
    let (tell, went_past) = mpsc::channel();
    let upwards = thread::Builder::new().spawn(move || {
        let (mut records, mut past, mut open) = (Records::default(), false, true);
        let mut some = vec![0; 16 * 1024];
        while let Ok(n @ 1..) = from.read(&mut some) {
            if !past {
                match records.past_the_certificate(&some[..n]) {
                    Ok(now) => past = now,
                    // Not TLS, so not `https`, whatever the address said.
                    Err(()) => {
                        let _ = from.shutdown(Shutdown::Both);
                        break;
                    }
                }
                if past {
                    let _ = tell.send(());
                }
            }
            // A server that will take no more is not told to the view before then either.
            open = open && to.write_all(&some[..n]).is_ok();
            if past && !open {
                break;
            }
        }
        // Both ways: a server that says nothing would otherwise hold a thread for good.
        let _ = to.shutdown(Shutdown::Both);
    })?;
    let _ = io::copy(&mut server, &mut caller);
    let _ = went_past.recv();
    let _ = caller.shutdown(Shutdown::Write);
    let _ = upwards.join();
    Ok(())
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
    fn ask(lets: Lets, line: &str, password: Option<&str>) -> (TcpStream, String) {
        let guard = start(lets, || {}).unwrap();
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
            Lets::Sites(vec![site("localhost", port)]),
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
            let (_, head) = ask(Lets::Sites(vec![site("127.0.0.1", port)]), &line, None);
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
        let (_, head) = ask(
            Lets::Sites(vec![site("127.0.0.1", port)]),
            &line,
            Some("guess"),
        );
        assert!(head.starts_with("HTTP/1.1 407"), "{head}");
        assert!(server.accept().is_err(), "the guard connected to something");
    }

    /// A guard for the internet, where names are what `names` says and every dial goes to
    /// `port`, and what a caller asking for `line` is told.
    fn ask_out(
        names: &'static [(&'static str, &'static str)],
        port: u16,
        line: &str,
    ) -> (TcpStream, String) {
        let internet = Internet {
            look_up: Box::new(move |name| {
                let (_, ips) = names
                    .iter()
                    .find(|(known, _)| *known == name)
                    .expect("a name that should not have been looked up");
                Ok(ips.split(',').map(|ip| ip.parse().unwrap()).collect())
            }),
            dial: Box::new(move |_| TcpStream::connect((Ipv4Addr::LOCALHOST, port))),
        };
        ask(Lets::Internet(internet), line, None)
    }

    #[test]
    fn an_internet_guard_dials_only_a_name_whose_every_answer_is_public() {
        let server = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = server.local_addr().unwrap().port();
        const NAMES: &[(&str, &str)] = &[
            ("counted.test", "1.1.1.1,2606:4700:4700::1111"),
            ("loop.test", "127.0.0.1"),
            ("mixed.test", "1.1.1.1,10.0.0.1"),
            ("mapped.test", "::ffff:127.0.0.1"),
            ("nat.test", "64:ff9b::7f00:1"),
            ("link.test", "169.254.169.254"),
        ];
        let (_, head) = ask_out(NAMES, port, "CONNECT counted.test:443");
        assert!(head.starts_with("HTTP/1.1 200"), "{head}");
        server.accept().unwrap();
        server.set_nonblocking(true).unwrap();
        for host in [
            "loop.test",
            "mixed.test",
            "mapped.test",
            "nat.test",
            "link.test",
            // Refused by what they are, before anything is looked up.
            "localhost",
            "x.localhost",
            "printer.local",
            "router",
            "1.1.1.1",
            "::1",
        ] {
            let (_, head) = ask_out(NAMES, port, &format!("CONNECT {host}:443"));
            assert!(head.starts_with("HTTP/1.1 403"), "{host}: {head}");
        }
        assert!(server.accept().is_err(), "the guard connected to something");
        // One row, for the page's one connection: a refused host was never reached.
        let mut rows = tervin_core::requests::read().requests;
        rows.retain(|row| row.feature == Feature::Preview);
        let to = |host: &str| {
            rows.iter()
                .filter(|r| r.to.as_deref() == Some(host))
                .count()
        };
        assert_eq!(to("https://counted.test:443"), 1);
        assert_eq!(to("https://mixed.test:443"), 0);
        assert!(rows
            .iter()
            .all(|row| row.by == By::Page && row.sent.is_none()));
    }

    #[test]
    fn a_public_address_is_one_of_nobodys_special_ranges() {
        for ip in [
            "1.1.1.1",
            "172.15.0.1",
            "172.32.0.1",
            "100.63.0.1",
            "192.0.1.1",
            "2606:4700::1",
            "2001:4860::1",
        ] {
            assert!(is_public(ip.parse().unwrap()), "{ip} was refused");
        }
        for ip in [
            "0.0.0.0",
            "10.1.2.3",
            "100.64.0.1",
            "127.9.9.9",
            "169.254.169.254",
            "172.16.0.1",
            "172.31.255.255",
            "192.0.0.1",
            "192.0.2.1",
            "192.88.99.1",
            "192.168.1.1",
            "198.18.0.1",
            "198.51.100.1",
            "203.0.113.1",
            "224.0.0.251",
            "240.0.0.1",
            "255.255.255.255",
            "::",
            "::1",
            "::ffff:8.8.8.8",
            "::8.8.8.8",
            "64:ff9b::808:808",
            "fc00::1",
            "fd12::1",
            "fe80::1",
            "ff02::fb",
            "2001::1",
            "2001:db8::1",
            "2002:7f00:1::",
            "3fff::1",
        ] {
            assert!(!is_public(ip.parse().unwrap()), "{ip} was let through");
        }
        // This Mac's own addresses, public or not, and whoever is beside it.
        let near = own_networks().unwrap();
        let own: IpAddr = "127.0.0.1".parse().unwrap();
        assert!(near.iter().any(|(at, _)| *at == own), "{near:?}");
        let net = |ip: &str, at: &str, mask: &str| {
            same_net(
                ip.parse().unwrap(),
                at.parse().unwrap(),
                mask.parse().unwrap(),
            )
        };
        assert!(net(
            "2a02:a440:1:2::9",
            "2a02:a440:1:2::1",
            "ffff:ffff:ffff:ffff::"
        ));
        assert!(!net(
            "2a02:a440:1:3::9",
            "2a02:a440:1:2::1",
            "ffff:ffff:ffff:ffff::"
        ));
        // A tunnel with an empty mask is on nobody's network but its own address.
        assert!(!net("1.1.1.1", "10.8.0.2", "0.0.0.0"));
        assert!(net("10.8.0.2", "10.8.0.2", "0.0.0.0"));
    }

    fn record(kind: u8, length: usize) -> Vec<u8> {
        let mut bytes = vec![kind, 3, 3, (length >> 8) as u8, length as u8];
        // Filled with the byte that would be a record of type 23, were it read as one.
        bytes.resize(5 + length, PAST_THE_CERTIFICATE);
        bytes
    }

    #[test]
    fn a_server_that_closes_early_is_not_told_to_a_view_still_judging_its_certificate() {
        let opened = || {
            let server = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
            let port = server.local_addr().unwrap().port();
            let (caller, _) = ask_out(&[("good.test", "1.1.1.1")], port, "CONNECT good.test:443");
            caller
                .set_read_timeout(Some(Duration::from_millis(400)))
                .unwrap();
            (caller, server.accept().unwrap().0)
        };
        let kind = |read: io::Result<usize>| read.map_err(|e| e.kind());
        let mut some = [0; 9];

        let (mut caller, mut server) = opened();
        caller.write_all(&record(HANDSHAKE, 600)).unwrap();
        server.write_all(b"flight").unwrap();
        drop(server);
        caller.read_exact(&mut some[..6]).unwrap();
        assert_eq!(&some[..6], b"flight");
        // Its bytes came and its close did not, whatever else short of type 23 the view says.
        caller.write_all(&record(20, 1)).unwrap();
        assert_eq!(kind(caller.read(&mut some)), Err(io::ErrorKind::WouldBlock));
        // Past the certificate, in pieces, and the close is passed on.
        for byte in record(PAST_THE_CERTIFICATE, 3) {
            caller.write_all(&[byte]).unwrap();
        }
        assert_eq!(kind(caller.read(&mut some)), Ok(0));

        // And what is not TLS never reaches the server.
        let (mut caller, mut server) = opened();
        caller.write_all(b"GET / HTTP/1.1\r\n\r\n").unwrap();
        assert_eq!(server.read(&mut some).unwrap_or(0), 0);
    }

    #[test]
    fn a_page_that_leaves_ends_its_connection_to_a_server_that_says_nothing() {
        let pair = || {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
            let near = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
            (near, listener.accept().unwrap().0)
        };
        let ((view, caller), (server, _silent)) = (pair(), pair());
        let carried = thread::spawn(move || carry_tls(caller, server));
        drop(view);
        let end = std::time::Instant::now() + Duration::from_secs(5);
        while !carried.is_finished() {
            assert!(std::time::Instant::now() < end, "the guard still holds it");
            thread::sleep(Duration::from_millis(20));
        }
    }
}
