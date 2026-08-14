export const meta = {
  name: 'tervin-retry-slice',
  description: 'Re-run one slice that died mid-run, then verify and commit it on its own',
  phases: [
    { title: 'Implement', detail: 'the slice, with the original survey approach preserved' },
    { title: 'Verify', detail: 'full suite plus an honesty review' },
    { title: 'Commit' },
  ],
}

const A = typeof args === 'string' ? JSON.parse(args) : (args ?? {})
const { repo: REPO, sliceId: ID, title: TITLE, files: FILES, approach: APPROACH, exit: EXIT } = A

if (!REPO || !ID) throw new Error(`retry-slice: missing args. repo=${REPO} sliceId=${ID}`)

const RULES = `
You are working in the Tervin repository at ${REPO}. Read ${REPO}/CLAUDE.md first.

TOOLCHAIN. The harness's shell snapshot predates the Rust install, so \`cargo\` is NOT on
your default PATH. Every Rust command must begin with:
    export PATH="$HOME/.cargo/bin:$PATH"
Confirm \`cargo --version\` prints 1.97.1 before writing Rust, or report a blocked slice.

ANYTHING YOU CHANGE OUTSIDE THE REPOSITORY goes in the FIRST LINE of your summary — an
install, a write outside ${REPO}, a dotfile or user config touched even temporarily. The
user is asleep; a system change they find later rather than read about is a breach of
trust however good the reason.

Non-negotiable, from CONTRIBUTING.md and ARCHITECTURE.md:
- THE HONESTY RULE: never claim a capability that does not exist. A capability is upgraded
  by evidence, never configuration. \`Unsupported\` requires a reason, \`Partial\` a note.
  Never present an observation as a gate.
- THE TESTING STANDARD: test against the real thing. A terminal feature drives a real PTY;
  a shell driver drives a real shell. Never mock the thing under test. Name each test as a
  claim about behaviour.
- Comments explain WHY. Constants carry their reasoning. No emoji in the interface.
- Unhandled keys reach the terminal; only a handled action calls preventDefault.
- Do not run \`pnpm app\` or \`tauri dev\` — the watcher restarts the app on Rust edits.
- In zsh, \`grep --include=*.rs\` needs the pattern quoted or the glob expands first.

THIS SLICE DIED PARTWAY THROUGH AN EARLIER RUN. The rest of its spec has already landed
and is committed. Read the working tree and the recent commits before writing anything:
some of this may already exist, and re-applying it would duplicate rather than build.
`

const SCHEMA = {
  type: 'object',
  required: ['status', 'summary', 'filesChanged'],
  properties: {
    status: { type: 'string', enum: ['done', 'partial', 'blocked'] },
    summary: { type: 'string' },
    filesChanged: { type: 'array', items: { type: 'string' } },
    testsAdded: { type: 'array', items: { type: 'string' } },
    unverified: { type: 'string' },
    blockedReason: { type: 'string' },
  },
}

phase('Implement')

const built = await agent(
  `${RULES}

Implement slice ${ID} — ${TITLE}.

Files expected to change: ${(FILES ?? []).join(', ')}

The approach established by this spec's survey, which you should follow rather than
re-derive — it already corrected the spec on one point and that correction matters:

${APPROACH}

Exit criteria:
${EXIT}

Write the code and the tests. Run the tests you add and confirm they pass; do not run the
full workspace suite, a later phase does that.

If you cannot finish, return status "blocked" with the reason. Do not leave a control in
the interface that does nothing, and put anything built-but-unproven in \`unverified\`.`,
  { label: `slice:${ID}`, phase: 'Implement', schema: SCHEMA },
)

if (!built || built.status === 'blocked') {
  return { slice: ID, status: 'blocked', reason: built?.blockedReason ?? 'agent returned nothing' }
}

log(`${ID}: ${built.status} — ${built.summary.slice(0, 120)}`)

phase('Verify')

const [suite, review] = await parallel([
  () =>
    agent(
      `${RULES}

Run the full suite in ${REPO} and report exactly what happened. Fix nothing.

    cargo fmt --all -- --check
    cargo clippy --workspace --all-targets -- -D warnings
    cargo test --workspace --no-fail-fast
    pnpm typecheck
    pnpm exec vitest run

\`--no-fail-fast\` matters: without it one failing binary halts the run and understates
the total, which has already misled this project once.`,
      {
        label: 'suite',
        phase: 'Verify',
        schema: {
          type: 'object',
          required: ['green', 'rustTests', 'uiTests', 'failures'],
          properties: {
            green: { type: 'boolean' },
            rustTests: { type: 'number' },
            uiTests: { type: 'number' },
            failures: { type: 'array', items: { type: 'string' } },
          },
        },
      },
    ),
  () =>
    agent(
      `${RULES}

Review the working-tree changes (\`git diff\`, \`git status\`) for slice ${ID} against the
honesty rule and for correctness.

Look for: a capability upgraded by configuration rather than observation; an
\`Unsupported\` without a reason or \`Partial\` without a note; a control that does nothing
or is silently disabled; a claim in copy the code does not support; a notice that fires
repeatedly where the exit criterion says once.

Report only defects you can point at in the diff, each with the concrete failure it
causes.`,
      {
        label: 'review',
        phase: 'Verify',
        schema: {
          type: 'object',
          required: ['findings'],
          properties: {
            findings: {
              type: 'array',
              items: {
                type: 'object',
                required: ['severity', 'file', 'summary'],
                properties: {
                  severity: { type: 'string', enum: ['blocking', 'should-fix', 'note'] },
                  file: { type: 'string' },
                  summary: { type: 'string' },
                },
              },
            },
          },
        },
      },
    ),
])

const findings = (review?.findings ?? []).filter((f) => f.severity !== 'note')
log(`suite ${suite?.green ? 'green' : 'RED'} (${suite?.rustTests} rust, ${suite?.uiTests} ui), ${findings.length} finding(s)`)

if (!suite?.green || findings.length) {
  await agent(
    `${RULES}

Repair the following in ${REPO}.

${(suite?.failures ?? []).map((f) => `- FAILING: ${f}`).join('\n')}
${findings.map((f) => `- [${f.severity}] ${f.file} — ${f.summary}`).join('\n')}

Fix causes rather than symptoms. A reviewer can be wrong — if a finding is mistaken, say
why rather than changing working code to satisfy it. Re-run the suite when done.`,
    { label: 'repair', phase: 'Verify' },
  )
}

phase('Commit')

await agent(
  `${RULES}

Commit slice ${ID} — ${TITLE} — in ${REPO} as one commit on the current branch.

What landed: ${built.summary}
${built.unverified ? `\nUnverified: ${built.unverified}` : ''}

This slice died in an earlier run and its spec's other slices are already committed, so
say so in the body — the history should show why this arrived separately rather than
leaving a reader to wonder.

Write the message the way this project writes them: an imperative subject line in plain
English saying what changed, then a body explaining why, what was verified and how, and
anything built but unverified. Read \`git log\` for the register.

Do NOT push. Do NOT open a pull request.`,
  { label: 'commit', phase: 'Commit' },
)

return {
  slice: ID,
  status: built.status,
  summary: built.summary,
  unverified: built.unverified,
  green: suite?.green ?? false,
  rustTests: suite?.rustTests,
  uiTests: suite?.uiTests,
}
