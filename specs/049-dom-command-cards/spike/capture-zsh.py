"""Record a real zsh session, with Tervin's own zsh hooks, as raw PTY bytes.

Spike 049 feeds these bytes to xterm instead of hand-built fixtures, so the prompt marks,
PROMPT_SP, ZLE's echo and the two-line prompt are whatever zsh really writes. Rerun:

    python3 specs/049-dom-command-cards/spike/capture-zsh.py ui/src/terminal/fixtures/zsh-session.bin

The session runs in a fresh temporary directory with HOST, HOME and the prompt fixed, so the
bytes carry no user name, host name or home path. The PTY is 80x24; the tests open xterm at
80x24.
"""
import fcntl, os, pty, select, struct, sys, tempfile, termios, time

HOOKS = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                     "../../../crates/shell-integration/assets/tervin.zsh")
COMMANDS = [
    "seq 45",
    "printf 'no newline at end'",
    "ls -G",
    r"printf '\e[31mred \e[1;38;5;208morange-bold \e[38;2;10;200;90mtruecolor\e[0m \e[7minverse\e[0m\n'",
    r"for i in 1 2 3 4 5; do printf '\rprogress %d/5' $i; sleep 0.05; done; printf '\n'",
    "echo '漢字テスト wide 字'",
    "printf 'x%.0s' {1..300}; echo",
    r"printf 'bad \xff\xfe end\n'",
    r"printf '\e[32mgreen start\nstill green\e[0m\n'",
    "vim -u NONE -N",
]

# Under /tmp rather than the per-user temporary directory, whose path names this machine.
work = tempfile.mkdtemp(prefix="spike049-", dir="/tmp")
for name in ("alpha.txt", "beta.md"):
    open(os.path.join(work, name), "w").close()
os.mkdir(os.path.join(work, "src"))
os.symlink("alpha.txt", os.path.join(work, "link"))
with open(os.path.join(work, ".zshrc"), "w") as rc:
    rc.write("HOST=spike\nunsetopt BEEP\nPS1=$'spike %%1~\\n%%# '\nsource %s\n" % os.path.abspath(HOOKS))

pid, fd = pty.fork()
if pid == 0:
    os.chdir(work)
    env = {"TERM": "xterm-256color", "TERM_PROGRAM": "Tervin", "ZDOTDIR": work, "HOME": work,
           "PATH": "/usr/bin:/bin", "LANG": "en_US.UTF-8", "CLICOLOR": "1"}
    os.execve("/bin/zsh", ["zsh", "-i"], env)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 80, 0, 0))

out = bytearray()


def pump(until, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        ready, _, _ = select.select([fd], [], [], 0.05)
        if ready:
            try:
                chunk = os.read(fd, 65536)
            except OSError:
                return False
            if not chunk:
                return False
            out.extend(chunk)
        if until(out):
            return True
    return False


def prompts():
    return out.count(b"\x1b]133;B\x07")


pump(lambda o: prompts() >= 1)
for command in COMMANDS:
    seen = prompts()
    for ch in command:
        os.write(fd, ch.encode())
        time.sleep(0.002)
    os.write(fd, b"\r")
    if command.startswith("vim"):
        pump(lambda o: b"\x1b[?1049h" in o)
        pump(lambda o: False, 0.3)
        os.write(fd, b":q\r")
    if not pump(lambda o: prompts() > seen):
        sys.exit("no prompt after %r" % command)
os.write(fd, b"exit\r")
pump(lambda o: False, 1.0)
with open(sys.argv[1], "wb") as f:
    f.write(bytes(out))
print("%d bytes, %d prompts, working directory %s" % (len(out), prompts(), work))
