//! The preview's walls, pushed on by a real page in the real preview process.
//!
//! Spec 044's security design, step A. Each test runs `tervin preview open` on a page served
//! from here, and what decides it is a socket in this file: the page tries to reach it, and
//! it either hears something or does not. `specs/044-agent-driven-browser/spikes.md` is
//! where each of these routes was first watched with nothing in the way.
//!
//! The window is real, so these need a window server, and macOS 14 for the proxy. They run
//! with `TERVIN_PREVIEW_REHEARSAL` set, which only a debug build reads: it keeps the window
//! behind whatever the person at this Mac is doing, gives the page WebKit's pretend camera,
//! and presses the page's `#rehearsal` button, since a file chooser needs a press.

//! Only a debug build has the rehearsal, so these are compiled out of a release test run.

#![cfg(all(target_os = "macos", debug_assertions))]

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::process::{Child, Command, Output, Stdio};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// One window at a time: several views starting at once on a loaded machine is a wait that
/// reads as a failure.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

fn alone() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner())
}

/// The proxy a web view can be given arrived in macOS 14. Below it a local window is
/// unguarded and says so in its title, so there is nothing here to hold it to.
fn no_guard_on_this_mac() -> bool {
    let out = Command::new("sw_vers")
        .arg("-productVersion")
        .output()
        .expect("sw_vers");
    let version = String::from_utf8_lossy(&out.stdout).into_owned();
    let major: u32 = version
        .split('.')
        .next()
        .and_then(|n| n.trim().parse().ok())
        .expect("a macOS version");
    major < 14
}

fn wait_for(what: &str, limit: u64, mut seen: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(limit);
    while !seen() {
        assert!(Instant::now() < end, "never happened: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// A web server on loopback, and every request line it was sent.
struct Site {
    port: u16,
    asked: Arc<Mutex<Vec<String>>>,
}

impl Site {
    /// `away` is where `/away` redirects to.
    fn serving(page: impl Fn(u16) -> String, away: &str) -> Site {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("a port");
        let port = listener.local_addr().expect("its address").port();
        let asked = Arc::new(Mutex::new(Vec::new()));
        let (page, away, log) = (page(port), away.to_string(), asked.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (page, away, log) = (page.clone(), away.clone(), log.clone());
                std::thread::spawn(move || answer(stream, &page, &away, &log));
            }
        });
        Site { port, asked }
    }

    fn was_asked(&self, what: &str) -> bool {
        self.asked.lock().unwrap().iter().any(|l| l.contains(what))
    }

    fn count(&self) -> usize {
        self.asked.lock().unwrap().len()
    }
}

fn answer(stream: TcpStream, page: &str, away: &str, log: &Mutex<Vec<String>>) {
    let mut reader = BufReader::new(stream.try_clone().expect("a second handle"));
    let mut stream = stream;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            return;
        }
        let mut length = 0;
        loop {
            let mut header = String::new();
            if reader.read_line(&mut header).unwrap_or(0) <= 2 {
                break;
            }
            let header = header.to_ascii_lowercase();
            if let Some(n) = header.strip_prefix("content-length:") {
                length = n.trim().parse().unwrap_or(0);
            }
        }
        let mut body = vec![0; length];
        if reader.read_exact(&mut body).is_err() {
            return;
        }
        log.lock().unwrap().push(line.trim().to_string());

        let path = line.split(' ').nth(1).unwrap_or("/");
        if path == "/saved.bin" {
            hand_over_a_file(stream, log);
            return;
        }
        let (status, kind, extra, body) = if path == "/" {
            ("200 OK", "text/html", String::new(), page)
        } else if path.starts_with("/away") {
            (
                "302 Found",
                "text/plain",
                format!("Location: {away}\r\n"),
                "",
            )
        } else if path.starts_with("/worker.js") {
            let script = "onmessage = e => fetch(e.data, {mode: 'no-cors'}).catch(() => {})";
            ("200 OK", "text/javascript", String::new(), script)
        } else {
            ("200 OK", "text/plain", String::new(), "ok")
        };
        let head = format!(
            "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\n{extra}Content-Length: {}\r\n\r\n",
            body.len()
        );
        if stream.write_all(head.as_bytes()).is_err() || stream.write_all(body.as_bytes()).is_err()
        {
            return;
        }
    }
}

/// A file no web view can show, long enough that nobody takes the whole of it by accident:
/// far past what the sockets between hold.
const FILE_BYTES: usize = 64 * 1024 * 1024;

/// Send that file and log how it ended: taken whole, or the reader gone part way.
fn hand_over_a_file(mut stream: TcpStream, log: &Mutex<Vec<String>>) {
    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\n\
         Content-Disposition: attachment; filename=\"saved.bin\"\r\n\
         Content-Length: {FILE_BYTES}\r\n\r\n"
    );
    let part = [0; 64 * 1024];
    let taken = stream.write_all(head.as_bytes()).is_ok()
        && (0..FILE_BYTES / part.len()).all(|_| stream.write_all(&part).is_ok());
    let how = if taken { "file taken" } else { "file let go" };
    log.lock().unwrap().push(how.to_string());
}

/// A port the page should never reach, over TCP and UDP, and what reached it.
struct Elsewhere {
    at: SocketAddr,
    heard: Arc<Mutex<Vec<String>>>,
}

impl Elsewhere {
    fn at(address: std::net::IpAddr) -> Elsewhere {
        // A free TCP port can be taken over UDP by another program, so try a few.
        let (tcp, at, udp) = (0..20)
            .find_map(|_| {
                let tcp = TcpListener::bind((address, 0)).expect("a port");
                let at = tcp.local_addr().expect("its address");
                UdpSocket::bind(at).ok().map(|udp| (tcp, at, udp))
            })
            .expect("a port free over both TCP and UDP");
        let heard = Arc::new(Mutex::new(Vec::new()));
        let (by_tcp, by_udp) = (heard.clone(), heard.clone());
        std::thread::spawn(move || {
            for mut stream in tcp.incoming().flatten() {
                let log = by_tcp.clone();
                // Heard on arrival: a connection that sends nothing is still one that got out.
                log.lock().unwrap().push("TCP connection".to_string());
                std::thread::spawn(move || {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                    let mut first = [0; 64];
                    let n = stream.read(&mut first).unwrap_or(0);
                    let first = String::from_utf8_lossy(&first[..n]).into_owned();
                    log.lock().unwrap().push(format!("TCP {first:?}"));
                });
            }
        });
        std::thread::spawn(move || {
            let mut packet = [0; 2048];
            while let Ok((n, _)) = udp.recv_from(&mut packet) {
                by_udp.lock().unwrap().push(format!("UDP, {n} bytes"));
            }
        });
        Elsewhere { at, heard }
    }

    fn heard(&self) -> Vec<String> {
        self.heard.lock().unwrap().clone()
    }

    /// That it hears at all. Silence from a listener nothing could reach proves nothing.
    fn is_listening(&self) {
        TcpStream::connect(self.at)
            .and_then(|mut s| s.write_all(b"control"))
            .expect("the listener does not take a connection");
        UdpSocket::bind((self.at.ip(), 0))
            .and_then(|s| s.send_to(b"control", self.at))
            .expect("the listener does not take a packet");
        wait_for("the listener hearing both controls", 5, || {
            let heard = self.heard();
            heard.iter().any(|h| h.starts_with("TCP")) && heard.iter().any(|h| h.starts_with("UDP"))
        });
    }
}

/// This Mac's address on its network, which is the one off-loopback address that can be
/// listened on without sending anything to anybody. It is also the hard case: macOS sends
/// it round any proxy (`spikes.md`). Connecting a UDP socket picks a route and sends nothing.
fn this_macs_own_address() -> Option<std::net::IpAddr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    let ip = socket.local_addr().ok()?.ip();
    (!ip.is_loopback() && !ip.is_unspecified()).then_some(ip)
}

/// The preview's process, ended with the test however the test ends.
struct Preview(Option<Child>);

impl Preview {
    fn open(args: &[&str], rehearsal: &str) -> Preview {
        // A low ceiling on open files, so `with_the_guard_gone` can reach it.
        let child = Command::new("/bin/sh")
            .args(["-c", "ulimit -n 160; exec \"$0\" preview open \"$@\""])
            .arg(env!("CARGO_BIN_EXE_tervin"))
            .args(args)
            .env("TERVIN_PREVIEW_REHEARSAL", rehearsal)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("could not run the tervin binary");
        Preview(Some(child))
    }

    fn pid(&self) -> u32 {
        self.0.as_ref().expect("still running").id()
    }

    fn ended_by_itself(&mut self) -> bool {
        let child = self.0.as_mut().expect("still running");
        child.try_wait().expect("its status").is_some()
    }

    fn end(&mut self) -> Output {
        let mut child = self.0.take().expect("still running");
        let _ = child.kill();
        child.wait_with_output().expect("what it said")
    }
}

impl Drop for Preview {
    fn drop(&mut self) {
        if let Some(mut child) = self.0.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[test]
fn a_local_window_loads_nothing_from_off_this_machine() {
    let _alone = alone();
    if no_guard_on_this_mac() {
        return;
    }
    let Some(address) = this_macs_own_address() else {
        eprintln!("skipped: this Mac has no network address to listen on");
        return;
    };
    let elsewhere = Elsewhere::at(address);
    let out = elsewhere.at;
    let site = Site::serving(
        |own| {
            format!(
                r#"<!doctype html><body><script>
const out = 'http://{out}';
const add = html => document.body.insertAdjacentHTML('beforeend', html);
const quietly = f => {{ try {{ const r = f(); r && r.catch && r.catch(() => {{}}) }} catch {{}} }};
// What a page may still do, or the silence below is the whole view being dead.
add('<img src="/own.png">');
new WebSocket('ws://127.0.0.1:{own}/own-socket');
// And what it may not.
quietly(() => fetch(out + '/fetch', {{mode: 'no-cors'}}));
quietly(() => fetch(out + '/post', {{mode: 'no-cors', method: 'POST', body: 'x', keepalive: true}}));
quietly(() => fetch('/away', {{mode: 'no-cors'}}));
quietly(() => navigator.sendBeacon(out + '/beacon', 'x'));
quietly(() => new WebSocket('ws://{out}/socket'));
quietly(() => new EventSource(out + '/events'));
quietly(() => new Worker('/worker.js').postMessage(out + '/worker'));
quietly(() => import(out + '/module.js'));
add(`<img src="${{out}}/img"><img src="/away"><iframe src="${{out}}/frame"></iframe>
  <iframe src="/away"></iframe><video autoplay muted src="${{out}}/video"></video>
  <video autoplay muted src="/away"></video><link rel=preconnect href="${{out}}">
  <link rel=stylesheet href="${{out}}/css"><iframe name=f></iframe>
  <form id=form method=post target=f action="${{out}}/form"></form>`);
form.submit();
quietly(async () => {{
  const peer = new RTCPeerConnection({{iceServers: [
    {{urls: 'stun:{out}'}}, {{urls: 'turn:{out}?transport=tcp', username: 'a', credential: 'b'}}]}});
  peer.createDataChannel('x');
  await peer.setLocalDescription(await peer.createOffer());
}});
setTimeout(() => fetch('/done?' + typeof RTCPeerConnection), 4000);
</script>"#
            )
        },
        &format!("http://{out}/redirected"),
    );

    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "1");
    wait_for("the page finishing", 40, || site.was_asked("/done"));
    preview.end();

    assert!(site.was_asked("/own.png"), "the page's own image was lost");
    assert!(site.was_asked("/own-socket"), "its own socket was lost");
    assert!(site.was_asked("/away"), "the redirect was never followed");
    assert!(
        site.was_asked("/done?undefined"),
        "WebRTC is on, and it reaches any address without asking the proxy"
    );
    assert_eq!(elsewhere.heard(), Vec::<String>::new(), "the page got out");
    elsewhere.is_listening();
}

#[test]
fn a_local_page_cannot_reach_another_port_until_it_is_allowed() {
    let _alone = alone();
    if no_guard_on_this_mac() {
        return;
    }
    let elsewhere = Elsewhere::at(Ipv4Addr::LOCALHOST.into());
    let other = elsewhere.at;
    let site = Site::serving(
        |_| {
            format!(
                r#"<!doctype html><iframe name=f></iframe>
<form id=form method=post target=f action="http://{other}/form"></form><script>
form.submit();
fetch('http://{other}/fetch', {{mode: 'no-cors'}}).catch(() => {{}});
setTimeout(() => {{ fetch('/done'); location = 'http://{other}/whole-page' }}, 2000);
</script>"#
            )
        },
        "",
    );
    let own = format!("127.0.0.1:{}", site.port);

    let mut preview = Preview::open(&[&own], "1");
    wait_for("the page finishing", 40, || site.was_asked("/done"));
    std::thread::sleep(Duration::from_secs(1));
    let said = String::from_utf8_lossy(&preview.end().stderr).into_owned();
    assert_eq!(elsewhere.heard(), Vec::<String>::new());
    assert!(
        said.contains(&format!("--also {other}")),
        "the person was not told how to allow it: {said}"
    );

    let mut preview = Preview::open(&[&own, "--also", &other.to_string()], "1");
    wait_for("the allowed port being reached", 40, || {
        let heard = elsewhere.heard();
        heard.iter().any(|h| h.contains("POST /form"))
            && heard.iter().any(|h| h.contains("GET /fetch"))
    });
    preview.end();
}

#[test]
fn with_the_guard_gone_the_page_loads_nothing() {
    let _alone = alone();
    if no_guard_on_this_mac() {
        return;
    }
    let site = Site::serving(
        |_| "<script>setInterval(() => fetch('/tick'), 100)</script>".to_string(),
        "",
    );
    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "1");
    wait_for("the page loading", 40, || site.count() > 5);

    // The guard is a listener on loopback. Taking every file the process may have open is
    // a way for it to stop that needs nothing from the preview.
    let listening = Command::new("/usr/sbin/lsof")
        .args(["-nP", "-a", "-iTCP", "-sTCP:LISTEN", "-Fn", "-p"])
        .arg(preview.pid().to_string())
        .output()
        .expect("lsof");
    let listening = String::from_utf8_lossy(&listening.stdout).into_owned();
    let port: u16 = listening
        .lines()
        .find_map(|l| l.strip_prefix("n127.0.0.1:")?.parse().ok())
        .unwrap_or_else(|| panic!("the preview has no guard: {listening:?}"));
    let mut held = Vec::new();
    for _ in 0..200 {
        match TcpStream::connect((Ipv4Addr::LOCALHOST, port)) {
            Ok(stream) => held.push(stream),
            Err(_) => break,
        }
    }

    wait_for("the window closing", 20, || preview.ended_by_itself());
    std::thread::sleep(Duration::from_millis(500));
    let after = site.count();
    std::thread::sleep(Duration::from_secs(2));
    assert_eq!(site.count(), after, "the page went on loading");
    let out = preview.end();
    assert!(!out.status.success());
    let said = String::from_utf8_lossy(&out.stderr).into_owned();
    assert!(said.contains("guard stopped"), "it did not say why: {said}");
}

/// The guard's port, from what the preview's process is listening on.
fn guard_port(preview: &Preview) -> u16 {
    let listening = Command::new("/usr/sbin/lsof")
        .args(["-nP", "-a", "-iTCP", "-sTCP:LISTEN", "-Fn", "-p"])
        .arg(preview.pid().to_string())
        .output()
        .expect("lsof");
    let listening = String::from_utf8_lossy(&listening.stdout).into_owned();
    listening
        .lines()
        .find_map(|l| l.strip_prefix("n127.0.0.1:")?.parse().ok())
        .unwrap_or_else(|| panic!("the preview has no guard: {listening:?}"))
}

#[test]
fn the_guard_gone_closes_the_window_when_nobody_reads_what_it_says() {
    let _alone = alone();
    if no_guard_on_this_mac() {
        return;
    }
    // Two thousand refused frames, each a line on stderr that nobody reads: more than its pipe
    // holds, so the window's own thread is stuck writing when the guard goes.
    let site = Site::serving(
        |_| {
            r#"<body><script>setInterval(() => fetch('/tick'), 100);
for (let p = 20000; p < 22000; p++)
  document.body.insertAdjacentHTML('beforeend', `<iframe src="http://127.0.0.1:${p}/"></iframe>`)
</script>"#
                .to_string()
        },
        "",
    );
    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "1");
    wait_for("the page loading", 40, || site.count() > 5);
    std::thread::sleep(Duration::from_secs(3));

    let port = guard_port(&preview);
    let mut held = Vec::new();
    for _ in 0..200 {
        match TcpStream::connect((Ipv4Addr::LOCALHOST, port)) {
            Ok(stream) => held.push(stream),
            Err(_) => break,
        }
    }
    wait_for("the window closing", 20, || preview.ended_by_itself());
}

#[test]
fn the_view_loads_nothing_until_the_guard_and_both_delegates_are_in() {
    let _alone = alone();
    if no_guard_on_this_mac() {
        return;
    }
    let site = Site::serving(|_| "<p>hello".to_string(), "");
    // Rules that do not compile: one wall that cannot be put up.
    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "unguarded");
    wait_for("the preview giving up", 40, || preview.ended_by_itself());
    assert!(!preview.end().status.success());
    assert_eq!(site.count(), 0, "it loaded the page anyway");
}

#[test]
fn a_page_asking_for_the_camera_or_a_file_is_refused_and_nobody_is_asked() {
    let _alone = alone();
    let site = Site::serving(
        |_| {
            r#"<!doctype html><input type=file id=file><button id=rehearsal>go</button><script>
const said = (what, how) => fetch('/said/' + what + '/' + how);
file.addEventListener('cancel', () => said('file', 'refused'));
file.addEventListener('change', () => said('file', 'given'));
rehearsal.onclick = () => { file.click(); said('popup', window.open('/popup') === null ? 'refused' : 'given') };
said('dialog', confirm('yes?'));
said('fullscreen', document.fullscreenEnabled ? 'given' : 'refused');
navigator.mediaDevices.getUserMedia({video: true, audio: true})
  .then(() => said('camera', 'given'), e => said('camera', e.name));
</script>"#
                .to_string()
        },
        "",
    );
    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "1");
    for what in ["camera", "file", "popup", "dialog", "fullscreen"] {
        wait_for(
            &format!("the page being answered about its {what}"),
            30,
            || site.was_asked(&format!("/said/{what}/")),
        );
    }
    preview.end();
    for answer in [
        "/said/camera/NotAllowedError",
        "/said/file/refused",
        "/said/popup/refused",
        "/said/dialog/false",
        "/said/fullscreen/refused",
    ] {
        assert!(site.was_asked(answer), "{:?}", site.asked.lock().unwrap());
    }
    assert!(!site.was_asked("GET /popup"));
}

#[test]
fn a_page_that_starts_a_download_gets_none() {
    let _alone = alone();
    let site = Site::serving(
        |_| {
            r#"<!doctype html><a id=named download="named.txt" href="/named">save</a>
<button id=rehearsal>go</button><script>
rehearsal.onclick = () => {
  named.click();
  setTimeout(() => { location = '/saved.bin' }, 1000);
  setTimeout(() => fetch('/still-here'), 4000);
};
</script>"#
                .to_string()
        },
        "",
    );
    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "1");
    wait_for("the page outliving both downloads", 40, || {
        site.was_asked("GET /still-here")
    });
    // Asked for, since only the answer says it is a file, and dropped once it did.
    wait_for("the file being let go", 20, || {
        site.was_asked("file let go")
    });
    preview.end();
    assert!(
        !site.was_asked("file taken"),
        "{:?}",
        site.asked.lock().unwrap()
    );
    assert!(
        !site.was_asked("GET /named"),
        "a link marked as a download was fetched"
    );
}

/// Every way a page of Tervin's own window has of calling the host, tried from the preview.
/// `/reached/own` is the control: the same helper on an address the page may load.
const REACHING: &str = r#"
const told = [];
const reached = (what) => told.push(fetch('/reached/' + encodeURIComponent(what)));
const load = (what, to, init) => fetch(to, init).then(() => reached(what), () => {});
"#;

#[test]
fn a_page_in_the_preview_cannot_invoke_or_listen() {
    let _alone = alone();
    let site = Site::serving(
        |_| {
            format!(
                r#"<!doctype html><script>{REACHING}
(async () => {{
  for (const name of ['__TAURI__', '__TAURI_INTERNALS__', '__TAURI_IPC__', '__TAURI_EVENT_PLUGIN_INTERNALS__'])
    if (window[name] !== undefined) reached('global ' + name);
  try {{ await window.__TAURI_INTERNALS__.invoke('pty_write', {{}}); reached('invoke') }} catch {{}}
  try {{ await window.__TAURI_INTERNALS__.invoke('plugin:event|listen', {{}}); reached('listen') }} catch {{}}
  for (const name of Object.keys(window.webkit?.messageHandlers ?? {{}})) reached('handler ' + name);
  const post = {{method: 'POST', mode: 'no-cors', body: '{{}}'}};
  await load('own', '/own');
  for (const to of ['ipc://localhost/pty_write', 'ipc://localhost/plugin%3Aevent%7Clisten',
                    'http://ipc.localhost/pty_write', 'https://ipc.localhost/pty_write',
                    'tauri://localhost/', 'http://tauri.localhost/', 'asset://localhost/etc/hosts'])
    await load(to, to, post);
  await Promise.all(told);
  fetch('/done');
}})();
</script>"#
            )
        },
        "",
    );
    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "1");
    wait_for("the page trying everything", 40, || {
        site.was_asked("GET /done")
    });
    preview.end();
    assert_eq!(reached(&site), ["GET /reached/own HTTP/1.1"]);
}

#[test]
fn a_page_in_the_preview_cannot_fetch_a_channel_reply_meant_for_the_main_window() {
    let _alone = alone();
    let site = Site::serving(
        |_| {
            format!(
                r#"<!doctype html><script>{REACHING}
(async () => {{
  await load('own', '/own');
  // The ids a window's replies are numbered by, from the first.
  for (let first = 0; first <= 10000; first += 500) {{
    await Promise.all(Array.from({{length: 500}}, (_, i) => load('channel ' + (first + i),
      'ipc://localhost/plugin%3A__TAURI_CHANNEL__%7Cfetch',
      {{method: 'POST', headers: {{'Tauri-Channel-Id': String(first + i)}}, body: '{{}}'}})));
  }}
  await Promise.all(told);
  fetch('/done');
}})();
</script>"#
            )
        },
        "",
    );
    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "1");
    wait_for("the page trying every id", 60, || {
        site.was_asked("GET /done")
    });
    preview.end();
    assert_eq!(reached(&site), ["GET /reached/own HTTP/1.1"]);
}

fn reached(site: &Site) -> Vec<String> {
    let asked = site.asked.lock().unwrap();
    asked
        .iter()
        .filter(|l| l.contains("/reached/"))
        .cloned()
        .collect()
}

/// The refusal only: nothing offers the address to the person's own browser (T006).
#[test]
fn a_link_off_this_machine_is_refused_and_the_person_is_told_where_it_went() {
    let _alone = alone();
    let site = Site::serving(
        |_| {
            r#"<!doctype html><a id=away href="https://docs.test/x?secret">docs</a>
<button id=rehearsal>go</button><script>
rehearsal.onclick = () => { away.click(); setTimeout(() => fetch('/still-here'), 2000) };
</script>"#
                .to_string()
        },
        "",
    );
    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "1");
    wait_for("the page outliving its link", 40, || {
        site.was_asked("GET /still-here")
    });
    let said = String::from_utf8_lossy(&preview.end().stderr).into_owned();
    assert!(said.contains("docs.test is not on this machine"), "{said}");
    assert!(!said.contains("secret"), "{said}");
}

#[test]
fn a_cookie_set_in_one_preview_is_gone_in_the_next() {
    let _alone = alone();
    let site = Site::serving(
        |_| {
            r#"<!doctype html><script>
const held = () => (document.cookie || 'none') + ',' + (localStorage.getItem('kept') || 'none');
(async () => {
  await fetch('/found/' + held());
  document.cookie = 'kept=yes; max-age=86400; path=/';
  localStorage.setItem('kept', 'yes');
  fetch('/then/' + held());
})();
</script>"#
                .to_string()
        },
        "",
    );
    for opened in 1..=2 {
        let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "1");
        // That it took them at all, or the second window's absence would say nothing.
        let took = || {
            let asked = site.asked.lock().unwrap();
            asked
                .iter()
                .filter(|l| l.starts_with("GET /then/kept=yes,yes "))
                .count()
        };
        wait_for("the page keeping both", 40, || took() == opened);
        preview.end();
    }
    let asked = site.asked.lock().unwrap();
    let found: Vec<_> = asked.iter().filter(|l| l.contains("/found/")).collect();
    assert_eq!(found, ["GET /found/none,none HTTP/1.1"; 2]);
}

/// macOS adds to an Edit and a Window menu by itself: Dictation, Emoji, Close All, and an
/// AutoFill that offers the page the person's passwords, contacts and cards.
#[test]
fn the_menu_bar_holds_the_preview_s_ten_items_and_nothing_macos_adds() {
    let _alone = alone();
    let site = Site::serving(
        |_| "<script>setTimeout(() => fetch('/done'), 2000)</script>".to_string(),
        "",
    );
    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "menu");
    wait_for("the page outliving its load", 40, || {
        site.was_asked("/done")
    });
    let said = String::from_utf8_lossy(&preview.end().stderr).into_owned();
    let items: Vec<_> = said
        .lines()
        .filter_map(|l| l.strip_prefix("menu: "))
        .collect();
    assert_eq!(
        items,
        [
            "Tervin Preview > Hide Tervin Preview | h | hide:",
            "Tervin Preview > Quit Tervin Preview | q | terminate:",
            "Edit > Undo | z | undo:",
            "Edit > Redo | Z | redo:",
            "Edit > Cut | x | cut:",
            "Edit > Copy | c | copy:",
            "Edit > Paste | v | paste:",
            "Edit > Select All | a | selectAll:",
            "Window > Minimise | m | performMiniaturize:",
            "Window > Close | w | performClose:",
        ]
    );
}

#[test]
fn command_q_ends_the_preview_it_is_pressed_in_and_no_other() {
    let _alone = alone();
    let ticking = || {
        Site::serving(
            |_| "<script>setInterval(() => fetch('/tick'), 100)</script>".to_string(),
            "",
        )
    };
    let (kept, quit) = (ticking(), ticking());
    let mut other = Preview::open(&[&format!("127.0.0.1:{}", kept.port)], "1");
    wait_for("the other preview's page", 40, || kept.count() > 5);

    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", quit.port)], "⌘q");
    wait_for("the preview ending", 40, || preview.ended_by_itself());
    assert!(quit.was_asked("GET / "), "it ended before it had a page");
    assert!(preview.end().status.success(), "it ended as a failure");

    let before = kept.count();
    wait_for("the other page going on", 10, || kept.count() > before + 5);
    assert!(!other.ended_by_itself());
}

/// The answers only, never what was on the clipboard. No `#rehearsal` button, so nothing here
/// is a press: after a real one WebKit draws a Paste button of its own and waits for it.
#[test]
fn a_page_nobody_has_touched_reads_no_clipboard_and_works_no_menu_item() {
    let _alone = alone();
    let site = Site::serving(
        |_| {
            r#"<!doctype html><textarea id=box autofocus></textarea><script>
const said = (what, how) => fetch('/said/' + what + '/' + how);
document.addEventListener('paste', () => said('event', 'given'));
box.focus();
for (const key of ['v', 'w', 'q'])
  for (const to of [box, document, window])
    to.dispatchEvent(new KeyboardEvent('keydown', {key, metaKey: true, bubbles: true}));
said('command', document.execCommand('paste') ? 'given' : 'refused');
navigator.clipboard.readText().then(() => said('read', 'given'), e => said('read', e.name));
setTimeout(() => said('box', box.value ? 'filled' : 'empty'), 2000);
</script>"#
                .to_string()
        },
        "",
    );
    let mut preview = Preview::open(&[&format!("127.0.0.1:{}", site.port)], "1");
    for what in ["command", "read", "box"] {
        wait_for(
            &format!("the page being answered about its {what}"),
            30,
            || site.was_asked(&format!("/said/{what}/")),
        );
    }
    preview.end();
    for answer in [
        "/said/command/refused",
        "/said/read/NotAllowedError",
        "/said/box/empty",
    ] {
        assert!(site.was_asked(answer), "{:?}", site.asked.lock().unwrap());
    }
    assert!(!site.was_asked("/said/event/"));
}
