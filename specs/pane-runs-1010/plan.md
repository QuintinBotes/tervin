# What a pane runs in: Python environment, Node version, Kubernetes context (#1010)

## What is built

1. **The hooks** write one more signed mark at each prompt, `7373;venv=…;conda=…;node=…;kube=…`, each value
   percent-encoded: `VIRTUAL_ENV`, `CONDA_DEFAULT_ENV`, the first `node` file on PATH, and the files `kubectl` would
   read. No process; bash before 5 takes one subshell for each new value of `KUBECONFIG`. bash says it after every
   other `PROMPT_COMMAND` and PowerShell after your own prompt, because direnv sets the environment there. A value over 1,024 characters is left out whole. `node` is empty behind a function
   or an alias of that name. An empty value means "nothing to say", so leaving an environment takes its name away.
2. **`terminal-core`** reads it into `CommandMeta::runs_in`. The daemon's protocol number does not move: an older
   daemon leaves the field out, and the pane then has no label.
3. **`BlockBuilder::runs_in`** answers with it only while this pane's own shell has the prompt on this machine, and
   says each time that the answer was given again, came or went.
4. **`pane_runs_in(pane_id, kube)`** (`tervin-app/src/runs_in.rs`) is one new command. It takes no path. It names the environment
   by its folder, reads the Node version out of where the `node` file really is, and takes `current-context` out of the
   kubeconfig, only when asked for it.
5. **The window** (`ui/src/terminal/runsin.ts`) asks when a switch is on: at once, and again when a shell reports.
   Each label is after the branch in the header of the pane it is of.

## Decisions

- **Off by default, one switch each**, in Settings, Readouts: `python`, `node`, `kube`. CLAUDE.md's rule for a new
  readout, and nothing argues for an exception. Nobody is waiting on these.
- **"Tool versions" is not reused.** It is this machine's `node` and `pnpm`, asked from the home folder, in
  the focused pane only. This is one pane's own shell.
- **Nothing is run, ever.** `node --version` on a file found on PATH can run a cloned project's program. A path that
  names no version (the installer's `/usr/local/bin/node`, a volta, asdf or nodenv shim) gives no label.
- **Both Python names where both are set.** Which `python` comes first is PATH's to say.
- **The kubeconfig holds credentials.** It is opened only for a pane that draws the context, must be a regular file of
  at most 1 MiB, is parsed for one field, and no parse error is logged. `/dev/fd/N` is refused: here it would be a handle of Tervin's.
  It is read again only when the file's identity, change time or size moved.
- **`kubectl`'s rule for several files**: the first that sets a context, passing over one that is not there. One that
  cannot be read is an error to `kubectl` wherever it is in the list, and nothing is said.
- **Another shell or machine at the prompt has no labels**, a container and a nested shell included. A line that only
  might open one (`docker build`, `sudo`, `bash script.sh`) takes them away until it ends. PowerShell names a command only
  after it ended and says so (`late=1`), so there every command does.
- **Not given to Tervin Rules**, not stored, not in `tervin ctl`, not sent to an agent.

## What it does not do

- A context changed outside Tervin shows at the next prompt in any pane, not at once.
- In bash before 5 a `KUBECONFIG` that is not exported gives no context, where `kubectl` would use the default file.
- The hooks work the values out at every prompt whether or not a switch is on.
- `kubectl --context`, `KUBECONFIG=x kubectl …` and `pyenv` are not seen.
