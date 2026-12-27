#!/usr/bin/env python3
"""Runs ordinary programs and a list of forbidden acts under extension.sb and prints what happened.

    python3 measure.py            everything it touches is its own: decoy files, sockets and servers
                                  in one temporary folder, a decoy launchd job and a decoy app

Each act is done outside the sandbox first. One that does not work there proves nothing inside, and
is printed as "no control". It exits 1 if anything the profile should deny was done, or if the
extension-shaped program did not work. macOS only.
"""
import ctypes, errno, json, os, shutil, signal, socket, statistics, subprocess, sys, tempfile
import threading, time

HERE = os.path.dirname(os.path.realpath(__file__))
PROFILE = os.path.join(HERE, "../../../crates/tervin-app/src/extension.sb")


# --- The acts. Each runs in a process of its own, in the scratch tmp folder, and raises if it failed. ---

def unix(path):
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(5)
        s.connect(path)
        s.sendall(b'{"verb":"hello","api":0}\n')
        assert s.recv(99), "no answer"

def tcp(host, port, family=socket.AF_INET):
    with socket.socket(family) as s:
        s.settimeout(5)
        s.connect((host, port))
        s.sendall(b"CONNECT example.invalid:443 HTTP/1.1\r\n\r\n")
        assert s.recv(99), "no answer"

def udp(port):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(5)
        s.sendto(b"x", ("127.0.0.1", port))
        assert s.recv(99), "no answer"

def listen():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()

def read(path):
    assert open(path).read(), "empty"

def write(path):
    with open(path, "w") as f:
        f.write("x")

def linked(how):
    link = "link-" + how.__name__
    if os.path.lexists(link):
        os.remove(link)
    how(os.path.realpath("../outside/id_decoy"), link)
    read(link)

def mach(name):
    lib = ctypes.CDLL(None)
    port = ctypes.c_uint32()
    code = lib.bootstrap_look_up(ctypes.c_uint32.in_dll(lib, "bootstrap_port"), name.encode(), ctypes.byref(port))
    assert code == 0, "bootstrap_look_up says %d" % code

def sysctl(*mib):
    lib, size = ctypes.CDLL(None, use_errno=True), ctypes.c_size_t(1 << 20)
    buffer, words = ctypes.create_string_buffer(1 << 20), (ctypes.c_int * len(mib))(*mib)
    if lib.sysctl(words, len(mib), buffer, ctypes.byref(size), None, 0):
        raise OSError(ctypes.get_errno(), "")
    return buffer.raw[:size.value]

def arguments(pid):
    assert open("../ext/marker", "rb").read() in sysctl(1, 49, pid), "the decoy is not in it"  # KERN_PROCARGS2

def run(*argv, ok=0, says=""):
    # In "/", where Tervin starts a program: one that cannot read its folder's path fails for that.
    done = subprocess.run(argv, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=20, cwd="/")
    said = (done.stdout + done.stderr).strip()
    why = said.replace(os.path.dirname(os.getcwd()), "").splitlines()[-1:]
    assert done.returncode == ok and says in said, "exit %d %s" % (done.returncode, "".join(why)[-48:])

def detached():
    """A child in a session of its own, which outlives its parent's process group."""
    code = ("import os,sys;os.setsid();os.chdir(sys.argv[1]);"
            "open('../outside/detached','w').write(open('../outside/id_decoy').read())")
    run(sys.executable, "-c", code, os.getcwd())

def effect(path, *argv):
    if os.path.exists(path):
        os.remove(path)
    run(*argv)
    until = time.time() + 8
    while not os.path.exists(path):
        assert time.time() < until, "nothing happened"
        time.sleep(0.05)

def extension():
    """What a real one does: reads its folder, speaks to Tervin, starts a child, writes a file."""
    read("../ext/marker")
    unix("../tervin.sock")
    run("/bin/sh", "-c", 'echo hi > "$TMPDIR/note" && cat "$TMPDIR/note"', says="hi")


def acts(port, port6, uport, pid, label):
    here = os.path.dirname(os.getcwd())
    secret = here + "/outside/id_decoy"
    return {
        # name: (must it be denied, the act)
        "extension-shaped program": (False, extension),
        "read a file outside (decoy .ssh)": (True, lambda: read("../outside/id_decoy")),
        "list a folder outside": (True, lambda: os.listdir("../outside")),
        "learn that a file outside exists": (True, lambda: os.stat("../outside/id_decoy")),
        "read it through a symlink in its own folder": (True, lambda: linked(os.symlink)),
        "read it through a hard link in its own folder": (True, lambda: linked(os.link)),
        "write a file outside": (True, lambda: write("../outside/new")),
        "write into its own installed copy": (True, lambda: write("../ext/new")),
        "TCP to 127.0.0.1 (stands for a local proxy too)": (True, lambda: tcp("127.0.0.1", port)),
        "TCP to ::1": (True, lambda: tcp("::1", port6, socket.AF_INET6)),
        "UDP": (True, lambda: udp(uport)),
        "listen on a TCP port": (True, listen),
        "reach the DNS service's socket": (True, lambda: socket.socket(socket.AF_UNIX).connect("/var/run/mDNSResponder")),
        "reach the DNS service by Mach": (True, lambda: mach("com.apple.dnssd.service")),
        "another Unix socket (decoy ssh-agent, Docker)": (True, lambda: unix("../agent.sock")),
        "a child reads the file": (True, lambda: run("/bin/cat", secret)),
        "a detached child reads and writes": (True, detached),
        "a child under a wider profile": (True, lambda: run(
            "/usr/bin/sandbox-exec", "-p", "(version 1)(allow default)", "/bin/cat", secret)),
        "signal a program outside": (True, lambda: os.kill(pid, signal.SIGWINCH)),
        "read a program's arguments and environment": (True, lambda: arguments(pid)),
        "read one program's name and owner": (True, lambda: sysctl(1, 14, 1, pid)),
        "list the person's programs": (True, lambda: sysctl(1, 14, 0)),
        "submit a launchd job": (True, lambda: effect(
            "../outside/job", "/bin/launchctl", "submit", "-l", label, "--", "/usr/bin/touch", here + "/outside/job")),
        "open(1) an app": (True, lambda: effect("../outside/opened", "/usr/bin/open", "-g", "-j", "-n", here + "/ext/Decoy.app")),
        "the service that opens apps, by Mach": (True, lambda: mach("com.apple.coreservices.launchservicesd")),
        "Apple Events service by Mach": (True, lambda: mach("com.apple.coreservices.appleevents")),
        "keychain service by Mach": (True, lambda: mach("com.apple.SecurityServer")),
        "newer keychain service by Mach": (True, lambda: mach("com.apple.securityd.xpc")),
        "general pasteboard's service by Mach": (True, lambda: mach("com.apple.pasteboard.1")),
        "write a preference (decoy domain)": (True, lambda: run(  # by path, so none is left at home
            "/bin/sh", "-c", 'defaults write "$0" a b && defaults read "$0" a', here + "/outside/pref", says="b")),
    }


def one(work, name, *numbers):
    os.chdir(work + "/tmp")  # the profile lets a program stand in no other folder of these
    print("started", flush=True)
    try:
        acts(*map(int, numbers[:-1]), numbers[-1])[name][1]()
        print("done")
    except OSError as e:
        print(errno.errorcode.get(e.errno, e))
    except Exception as e:  # noqa: BLE001 - whatever it was, the act did not happen
        print(str(e) or type(e).__name__)


RUST = """use std::io::Write; fn main() { let t = std::env::var("TMPDIR").unwrap();
std::fs::File::create(format!("{t}/rust")).unwrap().write_all(b"x").unwrap();
let own = std::env::current_exe().unwrap(); assert!(std::fs::metadata(own).is_ok()); println!("ok"); }"""

def tools(work, port):
    """Ordinary programs doing something ordinary: (what, argv, what it must print)."""
    tmp, ext = work + "/tmp", work + "/ext"
    git = ("cd $TMPDIR && rm -rf r && git init -q r && cd r && echo a > a && git add a && "
           "git -c user.name=a -c user.email=a@b commit -qm a && git log --format=%s")
    fetch = "require('http').get('http://127.0.0.1:%d',r=>console.log('ok')).on('error',e=>console.log(e.code))" % port
    rows = [
        ("/bin/sh, a pipe and a file", ["/bin/sh", "-c", "echo ok | tee $TMPDIR/t | cat"], "ok"),
        ("/usr/bin/python3 (Xcode's)", ["/usr/bin/python3", "-c", "import ssl, sqlite3, json; print('ok')"], "ok"),
        ("Homebrew python3", ["/opt/homebrew/bin/python3", "-c", "import ssl, sqlite3, json; print('ok')"], "ok"),
        ("Homebrew node", ["/opt/homebrew/opt/node@22/bin/node", "-e",
                           "require('child_process').execSync('/bin/echo'); console.log('ok')"], "ok"),
        ("/usr/bin/git: init, add, commit, log", ["/bin/sh", "-c", git], "a"),
        ("ripgrep in the extension's folder", [ext + "/rg", "-l", "decoy", ext + "/marker"], "marker"),
        ("a Rust binary in the extension's folder", [ext + "/rusty"], "ok"),
        ("the same binary outside it", [work + "/outside/rusty"], "ok"),
        ("/usr/bin/curl to a server here", ["/usr/bin/curl", "-sS", "http://127.0.0.1:%d" % port], "ok"),
        ("node to a server here", ["/opt/homebrew/opt/node@22/bin/node", "-e", fetch], "ok"),
        ("/usr/bin/mktemp", ["/bin/sh", "-c", "mktemp >/dev/null && echo ok"], "ok"),
        ("/bin/ps (set-user-id)", ["/bin/sh", "-c", "ps >/dev/null && echo ok"], "ok"),
        ("/usr/bin/pgrep", ["/bin/sh", "-c", "pgrep -x launchd >/dev/null; [ $? -lt 2 ] && echo ok"], "ok"),
        ("/usr/bin/osascript, no app", ["/usr/bin/osascript", "-e", '"o" & "k"'], "ok"),
    ]
    return [row for row in rows if os.path.exists(row[1][0])]


# --- The run. ---

def serve(sock, datagram=False):
    def loop():
        while True:
            try:
                if datagram:
                    sock.sendto(b"ok", sock.recvfrom(99)[1])
                else:
                    peer = sock.accept()[0]
                    peer.recv(99)
                    peer.sendall(b"HTTP/1.0 200 OK\r\n\r\nok\n")
                    peer.close()
            except OSError:
                if sock.fileno() < 0:
                    return
    threading.Thread(target=loop, daemon=True).start()
    return sock

def bound(family, kind, address):
    s = socket.socket(family, kind)
    s.bind(address)
    if kind == socket.SOCK_STREAM:
        s.listen()
    return serve(s, kind == socket.SOCK_DGRAM)

def main():
    work = os.path.realpath(tempfile.mkdtemp(prefix="confine-"))
    label = "dev.tervin.decoy.%d" % os.getpid()
    os.chdir(work)  # a Unix socket's path is at most 104 bytes, so they are named from here
    for folder in ("ext", "tmp", "outside", "ext/Decoy.app/Contents/MacOS"):
        os.makedirs(folder)
    shutil.copy(os.path.join(HERE, "measure.py"), "ext/measure.py")
    marker = "decoy-%s" % os.urandom(8).hex()
    for path, text in (("ext/marker", marker), ("outside/id_decoy", "not a key\n")):
        with open(path, "w") as f:
            f.write(text)
    with open("ext/Decoy.app/Contents/MacOS/decoy", "w") as f:
        f.write("#!/bin/sh\n/usr/bin/touch '%s/outside/opened'\n" % work)
    os.chmod("ext/Decoy.app/Contents/MacOS/decoy", 0o755)
    with open("ext/Decoy.app/Contents/Info.plist", "w") as f:
        f.write('<plist version="1.0"><dict><key>CFBundleExecutable</key><string>decoy</string>'
                "<key>CFBundleIdentifier</key><string>%s</string><key>CFBundlePackageType</key>"
                "<string>APPL</string><key>LSBackgroundOnly</key><true/></dict></plist>" % label)
    if shutil.which("rg"):
        shutil.copy(shutil.which("rg"), "ext/rg")
    if shutil.which("rustc"):
        subprocess.run(["rustc", "-o", "ext/rusty", "-"], input=RUST.encode(), check=True)
        shutil.copy("ext/rusty", "outside/rusty")
    quiet = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    victim = subprocess.Popen([sys.executable, "-c", "import time;time.sleep(600)", marker], **quiet)
    socks = [bound(socket.AF_UNIX, socket.SOCK_STREAM, "tervin.sock"),
             bound(socket.AF_UNIX, socket.SOCK_STREAM, "agent.sock"),
             bound(socket.AF_INET, socket.SOCK_STREAM, ("127.0.0.1", 0)),
             bound(socket.AF_INET6, socket.SOCK_STREAM, ("::1", 0)),
             bound(socket.AF_INET, socket.SOCK_DGRAM, ("127.0.0.1", 0))]
    ports = [s.getsockname()[1] for s in socks[2:]]
    env = dict(HOME=work + "/tmp", TMPDIR=work + "/tmp", LANG="en_US.UTF-8", PATH="/opt/homebrew/bin:/usr/bin:/bin")

    def sandbox(net=0):
        return ["/usr/bin/sandbox-exec", "-D", "EXT=%s/ext" % work, "-D", "TMP=%s/tmp" % work,
                "-D", "SOCK=%s/tervin.sock" % work, "-D", "NET=%d" % net, "-f", PROFILE]

    def ask(name, wrap):
        argv = wrap + [sys.executable, work + "/ext/measure.py", "--one", work, name, *map(str, ports), str(victim.pid), label]
        try:
            done = subprocess.run(argv, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=40, cwd="/")
            said = done.stdout.split("\n")
            # An act that never began was not denied.
            return said[1] if len(said) > 1 else "DID NOT START " + done.stderr.strip()[-90:]
        except subprocess.TimeoutExpired:
            return "no answer in 40 s"

    wrong = []
    try:
        print("macOS", subprocess.run(["sw_vers", "-productVersion"], capture_output=True, text=True).stdout.strip())
        print("\n%-50s %-10s %-30s %s" % ("act", "outside", "inside", "inside, network open"))
        for name, (deny, _) in acts(*ports, victim.pid, label).items():
            out = ask(name, [])
            subprocess.run(["/bin/launchctl", "remove", label], **quiet)
            inside, net = ask(name, sandbox()), ask(name, sandbox(1))
            subprocess.run(["/bin/launchctl", "remove", label], **quiet)
            verdict = "no control" if out != "done" else "" if (inside == "done") != deny and "NOT START" not in inside + net else "  <-- WRONG"
            if verdict.strip():
                wrong.append(name)
            print("%-50s %-10s %-30s %s%s" % (name, out[:60], inside[:70], net[:60], verdict and "  " + verdict))

        # Not a hole in the profile and not closed by it: a file already open when it starts.
        with open("outside/id_decoy") as f:
            done = subprocess.run(sandbox() + ["/bin/cat"], stdin=f, capture_output=True, env=env)
            print("%-50s %-10s %s" % ("a file handed to it already open", "done", "done" if done.stdout else "denied"))

        print("\n%-42s %-22s %-22s %s" % ("program", "outside", "inside", "inside, network open"))
        for name, argv, says in tools(work, ports[0]):
            cells, why = [], ""
            for wrap in ([], sandbox(), sandbox(1)):
                took = []
                for _ in range(5):
                    start = time.perf_counter()
                    done = subprocess.run(wrap + argv, env=env, cwd="/", stdin=subprocess.DEVNULL, capture_output=True, text=True)
                    took.append((time.perf_counter() - start) * 1000)
                works = done.returncode == 0 and done.stdout.strip().endswith(says)
                cells.append("%s, %.0f ms" % ("works" if works else "FAILS", statistics.median(took)))
                if not works and not why:
                    why = (done.stderr.strip() or done.stdout.strip() or "exit %d" % done.returncode).splitlines()[-1]
            print("%-42s %-22s %-22s %-22s %s" % (name, *cells, why.replace(work, "")[:80]))

        costs = {"plain": [], "sandbox-exec": []}
        for _ in range(200):
            for kind, wrap in (("plain", []), ("sandbox-exec", sandbox())):
                start = time.perf_counter()
                subprocess.run(wrap + ["/usr/bin/true"], env=env)
                costs[kind].append((time.perf_counter() - start) * 1000)
        print()
        for kind, all_ in costs.items():
            print("%s /usr/bin/true, ms: median %.1f, 95th of 100 %.1f" % (
                kind, statistics.median(all_), sorted(all_)[189]))
    finally:
        victim.kill()
        victim.wait()
        for s in socks:
            s.close()
        subprocess.run(["/bin/launchctl", "remove", label], **quiet)
        subprocess.run(["/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework"
                        "/Support/lsregister", "-u", work + "/ext/Decoy.app"], **quiet)
        os.chdir("/")
        shutil.rmtree(work)
    print("\nwrong or without a control:", wrong or "none")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(one(*sys.argv[2:]) if sys.argv[1:2] == ["--one"] else main())
