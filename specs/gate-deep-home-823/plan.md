# The Claude Code gate under a deep home folder (#823)

**Fault.** With a home folder of 45 bytes or more on macOS, a Claude Code Thread started with no Tervin
gate. The hook's socket was bound in `paths::runtime_dir()`, whose path plus the socket's name passed
the 103 bytes a Unix socket path may hold. The Thread said its actions were "not blocked", and they
were not.

**Change.** The gate uses `paths::socket_dir()`, as the daemon and the control socket already do: the
same folder where a socket fits in it, and a private one in the temporary folder where it does not.
`start_gate` makes it with `create_socket_dir`, which also refuses a link planted at that name. The
hook's settings file moves with the socket.

**Not changed.** What is asked, who answers, and what happens where the gate still cannot start: the
Thread says so, as before. A temporary folder that is itself too deep is still such a case.

**Test.** `claude_code_is_gated_under_a_home_too_deep_for_a_socket` in
`crates/agent-runtime/tests/gate_deep_home.rs` launches a stand-in `claude` under such a home,
takes the socket from the hook settings on its command line, puts a call to it and is refused. It
failed before.
