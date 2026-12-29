//! An internet window's walls, pushed on by a real page in the real preview process (#940).
//!
//! Spec 044's security design, step B. Each window is opened as `drive::Previews` opens it for
//! the person, and shows a page served over TLS from here. Nothing is sent to the internet:
//! `TERVIN_PREVIEW_PRETEND`, which only a debug build reads, says what each name's addresses
//! are and points every dial at this file's server, with the guard's own checks between the
//! two. `TERVIN_PREVIEW_ROOT` is the root this file's certificates are signed by.
//!
//! What decides each test is a socket in this file: it was reached or it was not.

#![cfg(all(target_os = "macos", debug_assertions))]

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use rustls::server::{ClientHello, ResolvesServerCert};
use rustls::sign::CertifiedKey;
use tervin_app::browser_profile::rehearsal as profile;
use tervin_app::drive::{Previews, ProfileHeard, ProfileSaid};
use tervin_app::preview_control::Message;

/// One window at a time, for `preview_guard.rs`'s reason, and because what a window is told
/// of the internet is in this process's environment.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

fn alone() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner())
}

fn sysctl(name: &str) -> String {
    let out = Command::new("/usr/sbin/sysctl")
        .args(["-n", name])
        .output()
        .expect("sysctl");
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// Below macOS 14 there are no internet windows.
fn none_on_this_mac() -> bool {
    let version = sysctl("kern.osproductversion");
    let major = version
        .split('.')
        .next()
        .and_then(|n| n.parse::<u32>().ok());
    major.expect("a macOS version") < 14
}

fn wait_for(what: &str, limit: u64, mut seen: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(limit);
    while !seen() {
        assert!(Instant::now() < end, "never happened: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// A root, an issuer under it, and what they sign, made for one test.
struct Authority(tempfile::TempDir);

impl Authority {
    fn new() -> Authority {
        let made = Authority(tempfile::tempdir().unwrap());
        made.openssl("req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=tervin-test-root -keyout root.key -out root.pem");
        made.openssl("x509 -in root.pem -outform der -out root.der");
        made.signed(
            "middle",
            "root",
            "basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n",
        );
        made
    }

    fn at(&self, name: &str) -> PathBuf {
        self.0.path().join(name)
    }

    fn openssl(&self, line: &str) {
        let out = Command::new("/usr/bin/openssl")
            .args(line.split(' '))
            .current_dir(self.0.path())
            .output()
            .expect("openssl");
        let said = String::from_utf8_lossy(&out.stderr);
        assert!(out.status.success(), "openssl {line}: {said}");
    }

    fn signed(&self, name: &str, by: &str, extensions: &str) {
        std::fs::write(self.at("ext"), extensions).unwrap();
        self.openssl(&format!(
            "req -newkey rsa:2048 -nodes -subj /CN={name} -keyout {name}.key -out {name}.csr"
        ));
        self.openssl(&format!("x509 -req -sha256 -days 30 -in {name}.csr -CA {by}.pem -CAkey {by}.key -CAcreateserial -extfile ext -out {name}.pem"));
    }

    /// A certificate for `host`, handed over with its issuer or, where `issuer_at` says where
    /// that is, without it.
    fn site(&self, host: &str, issuer_at: Option<&str>) -> Arc<CertifiedKey> {
        let found = issuer_at
            .map(|at| format!("authorityInfoAccess=caIssuers;URI:{at},OCSP;URI:{at}-status\n"))
            .unwrap_or_default();
        self.signed(host, "middle", &format!(
            "subjectAltName=DNS:{host}\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n{found}"
        ));
        let read = |name: String| CertificateDer::from_pem_file(self.at(&name)).unwrap();
        let mut chain = vec![read(format!("{host}.pem"))];
        if issuer_at.is_none() {
            chain.push(read("middle.pem".into()));
        }
        let key = PrivateKeyDer::from_pem_file(self.at(&format!("{host}.key"))).unwrap();
        let key = rustls::crypto::ring::sign::any_supported_type(&key).unwrap();
        Arc::new(CertifiedKey::new(chain, key))
    }
}

#[derive(Debug)]
struct ByName(HashMap<String, Arc<CertifiedKey>>);

impl ResolvesServerCert for ByName {
    fn resolve(&self, hello: ClientHello<'_>) -> Option<Arc<CertifiedKey>> {
        self.0.get(hello.server_name()?).cloned()
    }
}

/// The pretend internet: one listener, every site on it, told apart by the name asked for.
struct Sites {
    port: u16,
    /// `host path` for each request, and `host hello` for each connection that got as far.
    asked: Arc<Mutex<Vec<String>>>,
}

impl Sites {
    /// `page` is what every site's `/` answers. A host that begins with `cut` closes as soon
    /// as it has sent its half of the handshake.
    fn serving(certificates: HashMap<String, Arc<CertifiedKey>>, page: String) -> Sites {
        let config = rustls::ServerConfig::builder_with_provider(Arc::new(
            #[allow(
                deprecated,
                reason = "this server only has to be one WebKit can speak to"
            )]
            rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_cert_resolver(Arc::new(ByName(certificates)));
        let config = Arc::new(config);
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let asked = Arc::new(Mutex::new(Vec::new()));
        let log = asked.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (config, page, log) = (config.clone(), page.clone(), log.clone());
                std::thread::spawn(move || answer(stream, config, &page, &log));
            }
        });
        Sites { port, asked }
    }

    fn asked(&self) -> Vec<String> {
        self.asked.lock().unwrap().clone()
    }

    fn was_asked(&self, line: &str) -> bool {
        self.asked().iter().any(|l| l == line)
    }

    /// Open an internet window as the app does, where `names` are the only ones there are.
    fn open(&self, authority: &Authority, names: &str, address: &str) -> (Previews, Window) {
        let previews = self.previews(authority, names, "behind");
        let pid = previews.open_internet(address).expect("the window opened");
        (previews, Window(pid))
    }

    fn previews(&self, authority: &Authority, names: &str, rehearsal: &str) -> Previews {
        std::env::set_var("TERVIN_PREVIEW_REHEARSAL", rehearsal);
        std::env::set_var("TERVIN_PREVIEW_PRETEND", format!("{} {names}", self.port));
        std::env::set_var("TERVIN_PREVIEW_ROOT", authority.at("root.der"));
        Previews::new(
            PathBuf::from(env!("CARGO_BIN_EXE_tervin")),
            Arc::new(|r| panic!("an internet window was recorded: {r:?}")),
        )
    }
}

/// The window's process, ended with the test however the test ends.
struct Window(u32);

impl Window {
    fn runs(&self) -> bool {
        unsafe { libc::kill(self.0 as libc::pid_t, 0) == 0 }
    }
}

impl Drop for Window {
    fn drop(&mut self) {
        if self.runs() {
            unsafe { libc::kill(self.0 as libc::pid_t, libc::SIGTERM) };
        }
    }
}

fn answer(
    mut stream: TcpStream,
    config: Arc<rustls::ServerConfig>,
    page: &str,
    log: &Mutex<Vec<String>>,
) {
    let mut tls = rustls::ServerConnection::new(config).unwrap();
    while tls.server_name().is_none() {
        if !matches!(tls.read_tls(&mut stream), Ok(1..)) || tls.process_new_packets().is_err() {
            return;
        }
    }
    let host = tls.server_name().unwrap().to_string();
    log.lock().unwrap().push(format!("{host} hello"));
    if host.starts_with("cut") {
        while tls.wants_write() && tls.write_tls(&mut stream).is_ok() {}
        let _ = stream.shutdown(std::net::Shutdown::Both);
        return;
    }
    let mut stream = BufReader::new(rustls::StreamOwned::new(tls, stream));
    let mut line = String::new();
    if stream.read_line(&mut line).unwrap_or(0) == 0 {
        return;
    }
    let mut header = String::new();
    while stream.read_line(&mut header).unwrap_or(0) > 2 {
        header.clear();
    }
    let path = line.split(' ').nth(1).unwrap_or("/").to_string();
    log.lock().unwrap().push(format!("{host} {path}"));
    let (status, kind, extra, body) = match path.split_once('?') {
        Some(("/away", to)) => ("302 Found", "text/plain", format!("Location: {to}\r\n"), ""),
        _ if path == "/" => ("200 OK", "text/html", String::new(), page),
        _ if path.ends_with(".js") => (
            "200 OK",
            "text/javascript",
            String::new(),
            "onmessage = e => fetch(e.data, {mode: 'no-cors'}).catch(() => {})",
        ),
        _ => ("200 OK", "text/plain", String::new(), "ok"),
    };
    // One request a connection, so each is a name looked up again.
    let _ = write!(
        stream.get_mut(),
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nAccess-Control-Allow-Origin: *\r\n\
         Connection: close\r\n{extra}Content-Length: {}\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.get_mut().flush();
    stream.get_mut().conn.send_close_notify();
    let _ = stream.get_mut().flush();
}

/// A port on this Mac that no internet page may reach, over TCP and UDP, and what reached it.
struct Elsewhere {
    port: u16,
    heard: Arc<Mutex<Vec<String>>>,
}

impl Elsewhere {
    /// On loopback, both families, and on this Mac's own address where it has one.
    fn on_this_mac() -> (Elsewhere, Option<IpAddr>) {
        let own = this_macs_own_address();
        let every: Vec<IpAddr> = [Ipv4Addr::LOCALHOST.into(), Ipv6Addr::LOCALHOST.into()]
            .into_iter()
            .chain(own)
            .collect();
        let (port, tcp, udp) = (0..50)
            .find_map(|_| {
                let first = TcpListener::bind((every[0], 0)).ok()?;
                let port = first.local_addr().ok()?.port();
                let rest = every[1..].iter().map(|ip| TcpListener::bind((*ip, port)));
                let tcp = std::iter::once(Ok(first)).chain(rest);
                let udp = every.iter().map(|ip| UdpSocket::bind((*ip, port)));
                Some((
                    port,
                    tcp.collect::<Result<Vec<_>, _>>().ok()?,
                    udp.collect::<Result<Vec<_>, _>>().ok()?,
                ))
            })
            .expect("a port free on every address of this Mac");
        let heard = Arc::new(Mutex::new(Vec::new()));
        for listener in tcp {
            let log = heard.clone();
            std::thread::spawn(move || {
                for stream in listener.incoming().flatten() {
                    log.lock()
                        .unwrap()
                        .push(format!("TCP to {:?}", stream.local_addr()));
                }
            });
        }
        for socket in udp {
            let log = heard.clone();
            std::thread::spawn(move || {
                let mut packet = [0; 2048];
                while let Ok((n, _)) = socket.recv_from(&mut packet) {
                    log.lock()
                        .unwrap()
                        .push(format!("UDP, {n} bytes, to {:?}", socket.local_addr()));
                }
            });
        }
        (Elsewhere { port, heard }, own)
    }

    fn heard(&self) -> Vec<String> {
        self.heard.lock().unwrap().clone()
    }

    /// That it hears at all. Silence from a listener nothing could reach proves nothing.
    fn is_listening(&self) {
        TcpStream::connect((Ipv4Addr::LOCALHOST, self.port)).expect("the listener");
        UdpSocket::bind((Ipv4Addr::LOCALHOST, 0))
            .and_then(|s| s.send_to(b"control", (Ipv4Addr::LOCALHOST, self.port)))
            .expect("the listener");
        wait_for("the listener hearing both controls", 5, || {
            self.heard().len() >= 2
        });
    }
}

/// As `preview_guard.rs` finds it: connecting a UDP socket picks a route and sends nothing.
fn this_macs_own_address() -> Option<IpAddr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    let ip = socket.local_addr().ok()?.ip();
    (!ip.is_loopback() && !ip.is_unspecified()).then_some(ip)
}

/// The name this Mac answers to on its network, which macOS resolves without asking anybody.
/// The one name a page can use that WebKit could look up by itself.
fn this_macs_own_name() -> Option<String> {
    let out = Command::new("/usr/sbin/scutil")
        .args(["--get", "LocalHostName"])
        .output()
        .ok()?;
    let name = String::from_utf8_lossy(&out.stdout).trim().to_lowercase();
    (out.status.success() && !name.is_empty()).then(|| format!("{name}.local"))
}

#[test]
fn an_internet_window_cannot_reach_loopback_or_a_private_address_by_name_literal_or_redirect() {
    let _alone = alone();
    if none_on_this_mac() {
        return;
    }
    let (elsewhere, own) = Elsewhere::on_this_mac();
    let port = elsewhere.port;
    let mut hosts: Vec<String> = [
        "127.0.0.1",
        "[::1]",
        "[::ffff:127.0.0.1]",
        "2130706433",
        "127.1",
        "localhost",
        "localhost.",
        "app.localhost",
        "me@127.0.0.1",
        "me@localhost",
        "loop.test",
        "private.test",
        "mixed.test",
        "mapped.test",
    ]
    .map(String::from)
    .to_vec();
    hosts.extend(own.map(|ip| ip.to_string()));
    hosts.extend(this_macs_own_name());
    let hosts = serde_json::to_string(&hosts).unwrap();
    let page = format!(
        r#"<!doctype html><body><script>
const add = html => document.body.insertAdjacentHTML('beforeend', html);
const quietly = f => {{ try {{ const r = f(); r && r.catch && r.catch(() => {{}}) }} catch {{}} }};
// What the page may do, or the silence below is the whole view being dead.
add('<img src="/own.png">');
fetch('https://other.test/fetched');
// And what it may not.
for (const host of {hosts}) for (const scheme of ['https', 'http']) {{
  const out = `${{scheme}}://${{host}}:{port}`, away = '/away?' + out;
  quietly(() => fetch(out + '/fetch', {{mode: 'no-cors'}}));
  quietly(() => fetch(away + '/redirected', {{mode: 'no-cors'}}));
  quietly(() => navigator.sendBeacon(out + '/beacon', 'x'));
  quietly(() => new WebSocket(out.replace('http', 'ws') + '/socket'));
  quietly(() => new EventSource(out + '/events'));
  quietly(() => new Worker('/worker.js').postMessage(out + '/worker'));
  quietly(() => new WebTransport(out + '/transport'));
  add(`<img src="${{out}}/img"><img src="${{away}}/img"><iframe src="${{out}}/frame"></iframe>
    <iframe src="${{away}}/frame"></iframe><video autoplay muted src="${{out}}/video"></video>
    <link rel=preconnect href="${{out}}"><link rel=dns-prefetch href="${{out}}">
    <link rel=stylesheet href="${{out}}/css">`);
}}
quietly(async () => {{
  const peer = new RTCPeerConnection({{iceServers: [{{urls: 'stun:127.0.0.1:{port}'}}]}});
  peer.createDataChannel('x');
  await peer.setLocalDescription(await peer.createOffer());
}});
const off = [typeof RTCPeerConnection, typeof WebTransport, typeof SharedWorker,
  typeof navigator.serviceWorker].join();
// The whole page, twice, each a second after what it could cut short.
setTimeout(() => fetch('/done?' + off), 3000);
setTimeout(() => {{ location = 'https://127.0.0.1:{port}/whole-page' }}, 4000);
setTimeout(() => {{ location = '/away?http://localhost:{port}/whole-page' }}, 5000);
setTimeout(() => fetch('/still-here'), 6000);
</script>"#
    );
    let authority = Authority::new();
    let certificates = [
        "docs.test",
        "other.test",
        "loop.test",
        "private.test",
        "mixed.test",
        "mapped.test",
    ]
    .map(|host| (host.to_string(), authority.site(host, None)));
    let sites = Sites::serving(certificates.into(), page);
    let private = own.map_or("192.168.0.1".into(), |ip| ip.to_string());
    let names = format!(
        "docs.test=1.1.1.1 other.test=2606:4700:4700::1111 loop.test=127.0.0.1 \
         private.test={private} mixed.test=1.1.1.1,10.0.0.1 mapped.test=::ffff:127.0.0.1"
    );
    let (_previews, _window) = sites.open(&authority, &names, "docs.test");
    let end = Instant::now() + Duration::from_secs(60);
    while !sites.was_asked("docs.test /still-here") {
        assert!(Instant::now() < end, "never finished: {:?}", sites.asked());
        std::thread::sleep(Duration::from_millis(50));
    }
    std::thread::sleep(Duration::from_secs(2));

    let asked = sites.asked();
    assert!(
        sites.was_asked("docs.test /own.png"),
        "the page's own image was lost"
    );
    assert!(
        sites.was_asked("other.test /fetched"),
        "a second public site was lost: {asked:?}"
    );
    assert!(
        asked.iter().any(|l| l.starts_with("docs.test /away")),
        "no redirect was tried"
    );
    assert!(
        sites.was_asked("docs.test /done?undefined,undefined,undefined,undefined"),
        "something that asks no proxy, or no page, is on: {asked:?}"
    );
    let reached: Vec<_> = asked
        .iter()
        .filter(|l| !l.starts_with("docs.test ") && !l.starts_with("other.test "))
        .collect();
    assert!(
        reached.is_empty(),
        "a private name was dialled: {reached:?}"
    );
    assert_eq!(elsewhere.heard(), Vec::<String>::new(), "the page got out");
    elsewhere.is_listening();
}

#[test]
fn a_name_that_resolves_public_then_private_is_refused_at_the_second_connection() {
    let _alone = alone();
    if none_on_this_mac() {
        return;
    }
    let page = r#"<!doctype html><script>
(async () => {
  await fetch('https://flips.test/first').catch(() => {});
  await fetch('https://flips.test/second').catch(() => {});
  await fetch('https://stays.test/first').catch(() => {});
  await fetch('https://stays.test/second').catch(() => {});
  fetch('/done');
})();
</script>"#;
    let authority = Authority::new();
    let certificates = ["docs.test", "flips.test", "stays.test"]
        .map(|host| (host.to_string(), authority.site(host, None)));
    let sites = Sites::serving(certificates.into(), page.to_string());
    let names = "docs.test=1.1.1.1 stays.test=1.1.1.1 flips.test=1.1.1.1>127.0.0.1";
    let (_previews, _window) = sites.open(&authority, names, "https://docs.test/");
    wait_for("the page finishing", 60, || {
        sites.was_asked("docs.test /done")
    });
    for reached in [
        "flips.test /first",
        "stays.test /first",
        "stays.test /second",
    ] {
        assert!(sites.was_asked(reached), "{reached}: {:?}", sites.asked());
    }
    assert!(
        !sites.was_asked("flips.test /second"),
        "{:?}",
        sites.asked()
    );
    let reached = sites.asked();
    let reached = reached.iter().filter(|l| *l == "flips.test hello");
    assert_eq!(reached.count(), 1, "the second connection was dialled");
}

/// macOS fetches a missing issuer over plain http, from port 80 of a host with a name, by a
/// process of its own. This hears it if it does.
struct Port80(Arc<Mutex<Vec<String>>>);

impl Port80 {
    fn listen() -> Option<Port80> {
        // macOS lets anybody take a low port on every address at once, and on no one of them.
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 80)).ok()?;
        let heard = Arc::new(Mutex::new(Vec::new()));
        let log = heard.clone();
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut first = [0; 200];
                let n = stream.read(&mut first).unwrap_or(0);
                let first = String::from_utf8_lossy(&first[..n]).into_owned();
                log.lock()
                    .unwrap()
                    .push(first.lines().next().unwrap_or("").to_string());
                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
            }
        });
        Some(Port80(heard))
    }

    fn heard(&self, what: &str) -> bool {
        self.0.lock().unwrap().iter().any(|l| l.contains(what))
    }
}

#[test]
fn a_certificate_cannot_make_this_mac_fetch_an_address_the_site_chose() {
    let _alone = alone();
    if none_on_this_mac() {
        return;
    }
    let (Some(web), Some(me)) = (Port80::listen(), this_macs_own_name()) else {
        eprintln!("skipped: port 80 is taken, or this Mac has no name on its network");
        return;
    };
    let authority = Authority::new();
    // macOS remembers an address that failed, so no two runs may share one.
    let run = authority
        .0
        .path()
        .file_name()
        .unwrap()
        .to_string_lossy()
        .replace('.', "");
    let at = |what: &str| format!("http://{me}/{run}-{what}.der");

    // The control: macOS asked to judge such a certificate, and heard fetching.
    authority.site("control.test", Some(&at("control")));
    let _ = Command::new("/usr/bin/security")
        .args(["verify-cert", "-p", "ssl", "-n", "control.test", "-c"])
        .arg(authority.at("control.test.pem"))
        .arg("-r")
        .arg(authority.at("root.pem"))
        .output();
    let heard_by = Instant::now() + Duration::from_secs(15);
    while !web.heard("control") && Instant::now() < heard_by {
        std::thread::sleep(Duration::from_millis(100));
    }
    if !web.heard("control") {
        eprintln!("skipped: this Mac did not fetch the control's issuer, so silence says nothing");
        return;
    }

    let page = r#"<!doctype html><body><script>
const add = html => document.body.insertAdjacentHTML('beforeend', html);
for (const host of ['bad.test', 'cut.test']) {
  fetch(`https://${host}/fetch`, {mode: 'no-cors'}).catch(() => {});
  new WebSocket(`wss://${host}/socket`);
  add(`<img src="https://${host}/img"><iframe id="${host}" src="https://${host}/frame"></iframe>`);
}
setTimeout(() => { document.getElementById('bad.test').remove(); fetch('/done') }, 6000);
</script>"#;
    let mut certificates: HashMap<_, _> =
        [("docs.test".to_string(), authority.site("docs.test", None))].into();
    for host in ["bad.test", "cut.test", "cutwhole.test", "badwhole.test"] {
        certificates.insert(host.into(), authority.site(host, Some(&at(host))));
    }
    certificates.insert(
        "localhost".into(),
        authority.site("localhost", Some(&at("local"))),
    );
    let sites = Sites::serving(certificates, page.to_string());
    let names = "docs.test=1.1.1.1 bad.test=1.1.1.1 cut.test=1.1.1.1 \
                 badwhole.test=1.1.1.1 cutwhole.test=1.1.1.1";
    let (previews, window) = sites.open(&authority, names, "docs.test");
    wait_for("the page finishing", 60, || {
        sites.was_asked("docs.test /done")
    });
    assert!(sites.was_asked("bad.test hello") && sites.was_asked("cut.test hello"));
    drop(window);
    // The page itself, from each.
    for host in ["badwhole.test", "cutwhole.test"] {
        let window = Window(previews.open_internet(host).unwrap());
        wait_for("the site being reached", 40, || {
            sites.was_asked(&format!("{host} hello"))
        });
        std::thread::sleep(Duration::from_secs(3));
        assert!(window.runs(), "the window did not live through {host}");
    }
    // And a local window, where a refusal used to set the fetch off.
    let local = Command::new(env!("CARGO_BIN_EXE_tervin"))
        .args([
            "preview",
            "open",
            &format!("https://localhost:{}/", sites.port),
        ])
        .stderr(std::process::Stdio::null())
        .spawn()
        .unwrap();
    let local = (Window(local.id()), local);
    wait_for("the local page being reached", 40, || {
        sites.was_asked("localhost hello")
    });
    std::thread::sleep(Duration::from_secs(3));
    drop(local.0);
    let _ = { local.1 }.wait();

    let heard = web.0.lock().unwrap().clone();
    let theirs: Vec<_> = heard
        .iter()
        .filter(|l| l.contains(&run) && !l.contains("control"))
        .collect();
    assert!(
        theirs.is_empty(),
        "macOS fetched what a site named: {theirs:?}"
    );
    assert!(
        !sites.was_asked("bad.test /fetch"),
        "a site nobody vouched for was used"
    );
}

#[test]
fn an_internet_page_is_refused_the_camera_a_file_and_a_window_of_its_own_and_keeps_nothing() {
    let _alone = alone();
    if none_on_this_mac() {
        return;
    }
    let page = r#"<!doctype html><input type=file id=file><button id=rehearsal>go</button><script>
const said = (what, how) => fetch('/said/' + what + '/' + how);
said('kept', [document.cookie, localStorage.kept, 'x'].join(''));
document.cookie = 'kept=yes; max-age=9999; secure'; localStorage.kept = 'yes';
said('set', document.cookie + localStorage.kept);
file.addEventListener('cancel', () => said('file', 'refused'));
file.addEventListener('change', () => said('file', 'given'));
rehearsal.onclick = () => { file.click(); said('popup', window.open('/popup') === null ? 'refused' : 'given') };
said('share', typeof navigator.share); said('passkey', typeof PublicKeyCredential);
said('fullscreen', document.fullscreenEnabled ? 'given' : 'refused');
navigator.mediaDevices.getUserMedia({video: true, audio: true})
  .then(() => said('camera', 'given'), e => said('camera', e.name));
</script>"#;
    let authority = Authority::new();
    let certificates = [("docs.test".to_string(), authority.site("docs.test", None))];
    for round in 0..2 {
        let sites = Sites::serving(certificates.clone().into(), page.to_string());
        let (_previews, _window) = sites.open(&authority, "docs.test=1.1.1.1", "docs.test");
        for answer in [
            "/said/set/kept=yesyes",
            // Nothing before the x: the second window finds nothing of the first's.
            "/said/kept/x",
            "/said/camera/NotAllowedError",
            "/said/file/refused",
            "/said/popup/refused",
            "/said/fullscreen/refused",
            "/said/share/undefined",
            "/said/passkey/undefined",
        ] {
            let end = Instant::now() + Duration::from_secs(40);
            let line = format!("docs.test {answer}");
            while !sites.was_asked(&line) {
                assert!(
                    Instant::now() < end,
                    "round {round}, no {answer}: {:?}",
                    sites.asked()
                );
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        assert!(!sites.was_asked("docs.test /popup"));
    }
}

#[test]
fn with_the_guard_gone_an_internet_window_closes() {
    let _alone = alone();
    if none_on_this_mac() {
        return;
    }
    let page = "<script>setInterval(() => fetch('/tick'), 100)</script>";
    let authority = Authority::new();
    let certificates = [("docs.test".to_string(), authority.site("docs.test", None))];
    let sites = Sites::serving(certificates.into(), page.to_string());
    // A low ceiling on open files, which the window inherits and this process then lifts.
    let mut limit = libc::rlimit {
        rlim_cur: 0,
        rlim_max: 0,
    };
    unsafe { libc::getrlimit(libc::RLIMIT_NOFILE, &mut limit) };
    let low = libc::rlimit {
        rlim_cur: 160,
        ..limit
    };
    unsafe { libc::setrlimit(libc::RLIMIT_NOFILE, &low) };
    let (_previews, window) = sites.open(&authority, "docs.test=1.1.1.1", "docs.test");
    let high = libc::rlimit {
        rlim_cur: limit.rlim_max.min(4096),
        ..limit
    };
    unsafe { libc::setrlimit(libc::RLIMIT_NOFILE, &high) };
    let ticks = || {
        sites
            .asked()
            .iter()
            .filter(|l| *l == "docs.test /tick")
            .count()
    };
    wait_for("the page loading", 40, || ticks() > 5);

    let listening = Command::new("/usr/sbin/lsof")
        .args([
            "-nP",
            "-a",
            "-iTCP",
            "-sTCP:LISTEN",
            "-Fn",
            "-p",
            &window.0.to_string(),
        ])
        .output()
        .expect("lsof");
    let port: u16 = String::from_utf8_lossy(&listening.stdout)
        .lines()
        .find_map(|l| l.strip_prefix("n127.0.0.1:")?.parse().ok())
        .expect("the window has a guard");
    let mut held = Vec::new();
    for _ in 0..400 {
        match TcpStream::connect(SocketAddr::from((Ipv4Addr::LOCALHOST, port))) {
            Ok(stream) => held.push(stream),
            Err(_) => break,
        }
    }
    wait_for("the window closing", 20, || !window.runs());
    std::thread::sleep(Duration::from_millis(500));
    let after = ticks();
    std::thread::sleep(Duration::from_secs(2));
    assert_eq!(ticks(), after, "the page went on loading");
}

#[test]
fn no_agent_can_open_list_read_or_act_on_an_internet_window() {
    let _alone = alone();
    let tervin = env!("CARGO_BIN_EXE_tervin");
    let refused = |mut command: Command, why: &str| {
        let out = command.output().unwrap();
        let said = String::from_utf8_lossy(&out.stderr).into_owned();
        assert!(!out.status.success(), "{command:?} opened a window");
        assert!(said.contains(why), "{command:?}: {said}");
    };
    // Typed at a prompt, by a person or an agent.
    let mut typed = Command::new(tervin);
    typed.args(["preview", "open", "https://docs.test/"]);
    refused(typed, "is not on this machine");
    for line in [
        &["internet"][..],
        &["internet", "docs.test"],
        &["internet", "--control-fd", "0"],
    ] {
        let mut typed = Command::new(tervin);
        typed.arg("preview").args(line);
        refused(typed, "opened from Tervin's own window");
    }
    // With a channel some other program made, which passes for one but for whose it is.
    let forge = Path::new("/usr/bin/perl");
    if forge.exists() {
        let mut forged = Command::new(forge);
        forged.arg("-e").arg(
            "use Socket; $^F = 99; socketpair(my $a, my $b, AF_UNIX, SOCK_STREAM, 0) or die; \
             syswrite($a, \"https://docs.test/\\n\"); \
             exit(system($ARGV[0], 'preview', 'internet', '--control-fd', fileno($b)) >> 8)",
        );
        forged.arg(tervin);
        refused(forged, "opened from Tervin's own window");
    }

    if none_on_this_mac() {
        return;
    }
    let authority = Authority::new();
    let certificates = [("docs.test".to_string(), authority.site("docs.test", None))];
    let sites = Sites::serving(certificates.into(), "<p>hello".to_string());
    let (previews, window) = sites.open(&authority, "docs.test=1.1.1.1", "docs.test/?key=s3cret");
    wait_for("the page loading", 40, || {
        sites.was_asked("docs.test /?key=s3cret")
    });
    // Every route an agent's verbs reach a preview by, on every number one could have.
    assert!(previews.list().is_empty(), "{:?}", previews.list());
    for id in 0..5 {
        for read in [
            Message::Screenshot,
            Message::Snapshot,
            Message::Console,
            Message::Document,
        ] {
            let answer = previews.read(id, read).map(|_| ()).unwrap_err();
            assert_eq!(answer, "That preview is not open.");
        }
        assert!(previews.act(id, None, Message::Console).is_err());
        assert!(previews.grant_session(id, "a1", "Claude").is_err());
    }
    assert!(previews.driven_by("a1").is_none());
    // And its arguments, which every program of the person's can read, do not say where it is.
    let ps = Command::new("/bin/ps")
        .args(["-ww", "-o", "command=", "-p", &window.0.to_string()])
        .output()
        .unwrap();
    let ps = String::from_utf8_lossy(&ps.stdout).into_owned();
    assert!(ps.contains("preview internet"), "{ps}");
    assert!(!ps.contains("docs.test") && !ps.contains("s3cret"), "{ps}");
    drop(window);
}

/// A profile of a test's own, in a folder and a Keychain item that go with the test. The key is in
/// the login Keychain for real, under this folder's name.
struct Kept(tempfile::TempDir);

/// What the page of these tests does: says what it finds, then puts two things there to be kept, one
/// that is not, and one more after the load was over.
const KEEPER: &str = r#"<!doctype html><script>
const said = (what, how) => fetch('/said/' + what + '/' + how);
// Answered before the load is over, so it is said whatever ends the window then.
const found = [document.cookie.split('; ').sort().join('&'), localStorage.kept, 'x'].join('|');
const first = new XMLHttpRequest();
first.open('GET', '/said/found/' + found, false);
first.send();
document.cookie = 'kept=CookieToKeep1038; max-age=9999; secure; samesite=strict';
document.cookie = 'session=CookieNotToKeep1038; secure';
localStorage.kept = 'StoredToKeep1038';
setTimeout(() => {
  document.cookie = 'late=LateCookie1038; max-age=9999; secure';
  said('late', 'set');
}, 2500);
</script>"#;

impl Kept {
    /// `None` where this Mac cannot keep anything.
    fn new() -> Option<Kept> {
        let version = sysctl("kern.osproductversion");
        if version.split('.').next()?.parse::<u32>().ok()? < 26 {
            eprintln!("skipped: macOS {version} hands out nothing a site stored");
            return None;
        }
        let kept = Kept(tempfile::tempdir().unwrap());
        std::env::set_var("TERVIN_PREVIEW_PROFILE", kept.0.path());
        std::env::set_var("TERVIN_PREVIEW_TOUCH_ID", "yes");
        Some(kept)
    }

    /// Forget it as Tervin does, by the binary that made the key: macOS lets no other.
    fn forget(&self) -> Result<(), String> {
        std::env::set_var("TERVIN_PREVIEW_TOUCH_ID", "forget");
        let tervin = PathBuf::from(env!("CARGO_BIN_EXE_tervin"));
        let previews = Previews::new(tervin, Arc::new(|_| Ok(())));
        let said = previews.open_profile("docs.test", false, Arc::new(|_| {}));
        std::env::set_var("TERVIN_PREVIEW_TOUCH_ID", "yes");
        match said {
            Err(said) if said.contains("all forgotten") => Ok(()),
            said => Err(format!("{said:?}")),
        }
    }

    fn file(&self) -> Vec<u8> {
        std::fs::read(profile::file(self.0.path())).unwrap()
    }
}

impl Drop for Kept {
    fn drop(&mut self) {
        // Its window may still be going, and holds the lock until it has.
        for _ in 0..50 {
            if self.forget().is_ok() {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        std::env::remove_var("TERVIN_PREVIEW_PROFILE");
        std::env::remove_var("TERVIN_PREVIEW_TOUCH_ID");
    }
}

fn keeper_sites(authority: &Authority) -> Sites {
    let certificates = [("docs.test".to_string(), authority.site("docs.test", None))];
    Sites::serving(certificates.into(), KEEPER.to_string())
}

/// Open the profile's window, wait for the page to say what it `found`, and answer that.
fn found(sites: &Sites, previews: &Previews, make: bool, heard: ProfileHeard) -> (Window, String) {
    sites.asked.lock().unwrap().clear();
    let opened = previews.open_profile("docs.test", make, heard);
    let window = Window(opened.expect("the window opened"));
    let line = || {
        let said = sites.asked().into_iter();
        said.filter_map(|l| l.strip_prefix("docs.test /said/found/").map(String::from))
            .next()
    };
    wait_for("the page saying what it found", 40, || line().is_some());
    (window, line().unwrap())
}

const NOTHING_FOUND: &str = "||x";
const EARLY: &str = "kept=CookieToKeep1038|StoredToKeep1038|x";
const ALL: &str = "kept=CookieToKeep1038&late=LateCookie1038|StoredToKeep1038|x";

#[test]
fn a_sealed_profile_brings_back_a_cookie_and_local_storage_in_a_new_process() {
    let _alone = alone();
    let Some(kept) = Kept::new() else { return };
    let authority = Authority::new();
    let sites = keeper_sites(&authority);
    let open = || sites.previews(&authority, "docs.test=1.1.1.1", "behind");

    let previews = open();
    let (window, first) = found(&sites, &previews, true, Arc::new(|_| {}));
    assert_eq!(first, NOTHING_FOUND);
    // Sealed at the finished load, and the sites said to Tervin.
    wait_for("the first seal", 20, || {
        previews.profile_sites() == Some(Some(vec!["docs.test".to_string()]))
    });
    wait_for("the cookie after the load", 20, || {
        sites.was_asked("docs.test /said/late/set")
    });
    // Tervin goes, and the window with it: it seals what came after the load as it does.
    drop(previews);
    wait_for("the window going", 20, || !window.runs());

    let previews = open();
    let (second, back) = found(&sites, &previews, false, Arc::new(|_| {}));
    assert_ne!(second.0, window.0);
    assert_eq!(back, ALL);

    // One at a time, in this Tervin and in another, and the other opens without it neither.
    for other in [&previews, &open()] {
        let why = other
            .open_profile("docs.test", false, Arc::new(|_| {}))
            .unwrap_err();
        assert!(why.contains("open already"), "{why}");
    }
    previews.end_profile().unwrap();
    wait_for("the window ending", 20, || {
        previews.profile_sites().is_none()
    });

    // And once it is forgotten the site knows nobody.
    kept.forget().unwrap();
    assert!(!profile::there(kept.0.path()));
    let (_window, after) = found(&sites, &previews, true, Arc::new(|_| {}));
    assert_eq!(after, NOTHING_FOUND);
    previews.end_profile().unwrap();
}

#[test]
fn the_profile_file_holds_no_cookie_a_reader_could_find() {
    use std::os::unix::fs::PermissionsExt;
    let _alone = alone();
    let Some(kept) = Kept::new() else { return };
    let authority = Authority::new();
    let sites = keeper_sites(&authority);
    let previews = sites.previews(&authority, "docs.test=1.1.1.1", "behind");
    let (_window, _) = found(&sites, &previews, true, Arc::new(|_| {}));
    wait_for("the first seal", 20, || {
        previews
            .profile_sites()
            .flatten()
            .is_some_and(|sites| !sites.is_empty())
    });
    let sealed = kept.file();
    // More than one with nothing in it: the first word, a block, a block of padding, the tag.
    assert!(sealed.len() > 8 + 16 + 16 + 32);
    for word in ["1038", "docs", "kept", "cookie", "Cookie", "bplist"] {
        for word in [
            word.as_bytes().to_vec(),
            word.encode_utf16().flat_map(u16::to_le_bytes).collect(),
        ] {
            assert!(!sealed.windows(word.len()).any(|w| w == word), "{word:?}");
        }
    }
    let file = profile::file(kept.0.path());
    let mode = |path: &Path| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
    assert_eq!((mode(&file), mode(file.parent().unwrap())), (0o600, 0o700));
    previews.end_profile().unwrap();
}

#[test]
fn a_window_that_keeps_sign_ins_seals_on_command_q_and_never_an_empty_store_over_a_full_one() {
    let _alone = alone();
    let Some(_kept) = Kept::new() else { return };
    let authority = Authority::new();
    let sites = keeper_sites(&authority);
    let open = |how| sites.previews(&authority, "docs.test=1.1.1.1", how);

    // Pressed as the page finishes loading.
    let previews = open("⌘q");
    let (window, _) = found(&sites, &previews, true, Arc::new(|_| {}));
    wait_for("⌘Q closing it", 20, || !window.runs());
    wait_for("Tervin seeing it go", 5, || {
        previews.profile_sites().is_none()
    });

    // WebKit's network process, which holds the cookies in memory, is lost.
    let previews = open("no network");
    let (window, back) = found(&sites, &previews, false, Arc::new(|_| {}));
    assert_eq!(back, EARLY);
    std::thread::sleep(Duration::from_secs(4));
    drop(previews);
    wait_for("the window going", 20, || !window.runs());

    let previews = open("behind");
    let (_window, back) = found(&sites, &previews, false, Arc::new(|_| {}));
    assert_eq!(back, EARLY);
    previews.end_profile().unwrap();
}

#[test]
fn what_could_not_be_kept_as_the_window_closed_is_said() {
    let _alone = alone();
    let Some(kept) = Kept::new() else { return };
    let authority = Authority::new();
    let sites = keeper_sites(&authority);
    // Closes as the page finishes loading.
    let previews = sites.previews(&authority, "docs.test=1.1.1.1", "⌘q");
    let (tell, said) = std::sync::mpsc::channel();
    let heard = move |heard| {
        if let ProfileSaid::NotKept(why) = heard {
            let _ = tell.send(why);
        }
    };
    let opened = previews.open_profile("docs.test", true, Arc::new(heard));
    let _window = Window(opened.unwrap());
    std::fs::write(profile::file(kept.0.path()), b"somebody else's").unwrap();
    let why = said.recv_timeout(Duration::from_secs(40)).unwrap();
    assert!(why.contains("changed the sealed file"), "{why}");
    assert_eq!(kept.file(), b"somebody else's");
}

#[test]
fn forget_everything_in_the_windows_bar_ends_it_and_leaves_nothing() {
    let _alone = alone();
    let Some(kept) = Kept::new() else { return };
    let authority = Authority::new();
    let sites = keeper_sites(&authority);
    let previews = Arc::new(sites.previews(&authority, "docs.test=1.1.1.1", "forget"));
    // As `browser_profile::forget` does it, which needs the whole app.
    let ends = Arc::clone(&previews);
    let kept = Arc::new(kept);
    let its = Arc::clone(&kept);
    let heard = move |_| {
        ends.end_profile().unwrap();
        its.forget().unwrap();
    };
    let (window, _) = found(&sites, &previews, true, Arc::new(heard));
    wait_for("the window ending", 20, || !window.runs());
    wait_for("the key and the file going", 20, || {
        !profile::there(kept.0.path())
    });
}

#[test]
fn a_refused_touch_id_opens_no_window() {
    let _alone = alone();
    let Some(kept) = Kept::new() else { return };
    let authority = Authority::new();
    let sites = keeper_sites(&authority);
    let previews = sites.previews(&authority, "docs.test=1.1.1.1", "behind");
    std::env::set_var("TERVIN_PREVIEW_TOUCH_ID", "no");
    let why = previews
        .open_profile("docs.test", true, Arc::new(|_| {}))
        .unwrap_err();
    assert!(why.contains("Touch ID"), "{why}");
    assert_eq!(sites.asked(), Vec::<String>::new());
    assert!(!profile::there(kept.0.path()));
}

#[test]
fn no_agent_can_open_list_read_or_act_on_a_window_that_keeps_sign_ins() {
    let _alone = alone();
    let tervin = env!("CARGO_BIN_EXE_tervin");
    let refused = |mut command: Command| {
        let out = command.output().unwrap();
        let said = String::from_utf8_lossy(&out.stderr).into_owned();
        assert!(!out.status.success(), "{command:?} opened a window");
        assert!(
            said.contains("opened from Tervin's own window"),
            "{command:?}: {said}"
        );
    };
    for line in [
        &["internet", "keep"][..],
        &["internet", "keep", "https://docs.test/"],
    ] {
        let mut typed = Command::new(tervin);
        typed.arg("preview").args(line);
        refused(typed);
    }
    let forge = Path::new("/usr/bin/perl");
    if forge.exists() {
        let mut forged = Command::new(forge);
        forged.arg("-e").arg(
            "use Socket; $^F = 99; socketpair(my $a, my $b, AF_UNIX, SOCK_STREAM, 0) or die; \
             syswrite($a, \"keep https://docs.test/\\n\"); \
             exit(system($ARGV[0], 'preview', 'internet', '--control-fd', fileno($b)) >> 8)",
        );
        forged.arg(tervin);
        refused(forged);
    }

    let Some(_kept) = Kept::new() else { return };
    let authority = Authority::new();
    let sites = keeper_sites(&authority);
    let previews = sites.previews(&authority, "docs.test=1.1.1.1", "behind");
    let (window, _) = found(&sites, &previews, true, Arc::new(|_| {}));
    assert!(previews.list().is_empty(), "{:?}", previews.list());
    for id in 0..5 {
        for read in [
            Message::Screenshot,
            Message::Snapshot,
            Message::Console,
            Message::Document,
        ] {
            let answer = previews.read(id, read).map(|_| ()).unwrap_err();
            assert_eq!(answer, "That preview is not open.");
        }
        assert!(previews.act(id, None, Message::Console).is_err());
        assert!(previews.grant_session(id, "a1", "Claude").is_err());
    }
    assert!(previews.driven_by("a1").is_none());
    // Its arguments are any internet window's, so not even that it keeps something is in them.
    let ps = Command::new("/bin/ps")
        .args(["-ww", "-o", "command=", "-p", &window.0.to_string()])
        .output()
        .unwrap();
    let ps = String::from_utf8_lossy(&ps.stdout).into_owned();
    let words: Vec<_> = ps.split_whitespace().skip(1).collect();
    assert_eq!(words[..3], ["preview", "internet", "--control-fd"], "{ps}");
    assert_eq!(words.len(), 4, "{ps}");
    previews.end_profile().unwrap();
}
