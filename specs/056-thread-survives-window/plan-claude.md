# Implementation Plan: a Claude Code Thread survives the window

**Branch**: `claude-hold` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md), slice 3 | **Issue**: #911

A new Claude Code Thread that a person starts, in a worktree of its own, on this Mac, goes on when Tervin
quits. The switch is the one the Codex slice added, off by default.

## The design

The holder, its protocol, the record, the take-back, the quit and the 24 hour limit are the Codex slice's,
unchanged. Claude's half is one file, `agent-runtime/src/claude/held.rs`, and a change to Tervin's hook client.

**The spec said the holder must own the hook socket. It does not: the hook client waits.** Claude Code starts
that client for every tool call and does nothing until it exits, so a client that does not exit is a call kept
open. The holder stays a program that knows no agent and answers nothing, it has no second socket to
hand over, and the client that waits is one file with the Tervin that answers it. A held launch differs in three ways:

1. Its settings file gives the `PreToolUse` hook 25 hours, one more than an agent may run unattended, and the client
   the holder's socket and the program that may answer: `--tervin-hook <socket> --held <holder's socket> <program>`.
   Tervin's hook on the other events keeps its short timeout and does not wait: a `Stop` that waited would hold the turn open.
2. A client whose Tervin does not answer tries again every half second while three things are true: the
   holder's lock is held, the process that started the client is still its parent, and there is time left. Otherwise it refuses.
3. Claude Code is started with `--session-id`, because the record of a held agent needs its session before the
   first prompt is sent, and Claude Code names it only after.

It answers only silence or a refusal, as before. There is no `allow`.

**What this costs, against Codex: with no Tervin open, every tool call waits, also one the rules allow without
asking.** The rules are in Tervin, and nothing that has them runs. Claude finishes the tool it is running, writes
what it has to say, and stops at its next call. Rules that decide with no window are slice 7.

## What each part does

| When | What happens |
|---|---|
| Tervin quits | Nothing new is sent. The reader stops at a known byte. A call nobody answered is let go of without an answer, so its client goes on asking, and an answer already given is delivered first. The hook socket goes, the settings file stays. A `can_use_tool` request is kept whole. The state goes to the holder |
| Nobody is there | A tool call waits in its client. Its text and a running tool's result are kept by the holder |
| Tervin returns | It opens the hook socket under a name of its own first, so a socket that cannot be opened costs nothing, takes the agent, gives the socket its name, reads what was printed with the times it was printed at, and only then answers: the waiting clients, and the kept `can_use_tool` requests that were not withdrawn. No handshake, no prompt. The rules are the ones it has now |
| Tervin was updated | The same. The client is the new program too from the next call on; one that already waits is the old one, and speaks the protocol both have. A state this build cannot read whole is refused before anything is taken, as with Codex |
| Tervin crashed | The holder ends Claude, as it ends Codex. Its clients see their parent gone, and exit |
| The holder dies | The lock is free, so a client refuses the call within a second, also one whose question a Tervin has and one that has just been answered. Claude loses its input and ends |
| 24 hours unattended | The holder ends Claude and keeps what it printed |
| 25 hours on one call | The client refuses with the reason just before Claude Code's own limit, which with `onFailure: "block"` refuses too. The command did not run. Reachable only for a call asked while Tervin was open, or left by more than one Tervin |
| An older Tervin finds the arguments | It does not know `--held` and would not check who answers. The socket it reads is `/dev/null`, so it reaches nobody and the call is blocked |

## When it is not held

The Thread then runs as today, ends with Tervin, and says why at the launch, but for a Task and a Role: a container, a session that is gone on with or
copied, a Task or a Role, Claude Code before 2.1.295 or with no version, no Tervin Rules gate, a profile whose own arguments
name a session, any system but macOS.

At the quit it is ended rather than left when Claude has not yet asked Tervin about one tool call in this session:
nothing then shows that the hook runs, and `disableAllHooks` in the person's settings would let it act
unasked. Only a call that came from the agent itself counts: Tervin's program, started by the agent, as the kernel says. So `tervin agent start`, which quits right after the prompt, refuses a Claude Code profile. It is also ended when Claude
has not answered something Tervin sent it, was told to stop and has not, has not said what became of a call Tervin refused (waited for one second), or may be in another permission mode than Tervin knows.

## Who may answer

With no Tervin there, the hook socket's name is free, and a command Claude left running could take it and say yes.
So a held client asks which program is on the other end, as the holder does (`hold::check_peer`): it has to be the
Tervin that started the agent, by its path, and nothing Claude started. It refuses the call if a stranger answers for five
seconds. A program running as the same person can still get past this (spec, D5).

## Not covered

A crash of Tervin; Tasks and Roles; rules with no window; `disableAllHooks` set after the first call; sleep; a real Claude
Code held this way, for minutes or for hours. Claude Code was seen to wait 9,000 s on one hook and obey it, no longer.
The capability stays `Partial` and says so.
