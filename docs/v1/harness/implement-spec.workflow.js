export const meta = {
  name: 'tervin-implement-spec',
  description: 'Implement one Tervin v1.0 spec slice by slice, then adversarially verify it',
  whenToUse: 'Driven by the v1.0 roadmap runner. Takes {specPath, specName, repo} as args.',
  phases: [
    { title: 'Survey', detail: 'read the spec and the code it names, order the slices' },
    { title: 'Implement', detail: 'slices in waves — as wide as dependencies and file sets allow' },
    { title: 'Verify', detail: 'run every suite, plus independent reviewers' },
    { title: 'Repair', detail: 'fix what verification found, then re-run the suites' },
    { title: 'Commit', detail: 'commit the spec as one change, with the narrative in the message' },
  ],
}

// `args` arrives as an object when passed as JSON and as a string when passed as a
// JSON-encoded string. The second form reached a run as the literal text "undefined" and
// the survey only recovered by reading ORDER.json — silently, and it would have misfired
// on every later spec. Accept both rather than depending on the caller getting it right.
const A = typeof args === 'string' ? JSON.parse(args) : (args ?? {})

const SPEC = A.specPath
const NAME = A.specName
const REPO = A.repo

if (!SPEC || !NAME || !REPO) {
  throw new Error(
    `implement-spec: missing args. specPath=${SPEC} specName=${NAME} repo=${REPO}. ` +
      `Pass {specPath, specName, repo} as a JSON object, not a string.`,
  )
}

// The rules every agent in this workflow works under. Repeated into each prompt rather
// than assumed, because a subagent has no memory of the roadmap that produced the spec.
const HOUSE_RULES = `
You are working in the Tervin repository at ${REPO}. Read ${REPO}/CLAUDE.md first — it is
the project's own instructions and it governs everything below.

TOOLCHAIN, AND THIS MATTERS BEFORE ANYTHING ELSE. The harness's cached shell snapshot
predates the Rust install, so \`cargo\` is NOT on your default PATH. Every shell command
that touches Rust must begin with:

    export PATH="$HOME/.cargo/bin:$PATH"

Verify it before you start real work: \`export PATH="$HOME/.cargo/bin:$PATH"; cargo --version\`
must print 1.97.1. If it does not, STOP and report a blocked slice rather than writing
Rust you cannot compile — an earlier run of this workflow wrote eight slices of Rust
against no compiler at all, and only luck made it build.

Node and pnpm are on the default PATH and need no export.

Non-negotiable, from CONTRIBUTING.md and ARCHITECTURE.md:

- THE HONESTY RULE: Tervin never claims a capability it does not have. A capability is
  upgraded by evidence, never by configuration. \`Unsupported\` requires a reason and
  \`Partial\` requires a note; the types enforce it. Never present an observation as a
  gate. Never drop what you cannot classify.
- THE TESTING STANDARD: test against the real thing, or say plainly that you did not.
  Never mock the thing under test. A terminal feature drives a real PTY. A protocol
  adapter speaks the protocol over a real pipe. Name a test as a claim about behaviour
  (\`a_denied_permission_is_actually_denied\`, not \`test_permissions\`).
- Comments explain WHY, never what. Every constant carries the reasoning for its value.
- Match the surrounding code's density, naming and idiom.
- NO EMOJI anywhere in the interface. It is an instant reject. Also rejected: gradients,
  glassmorphism, purple-blue AI styling, big rounded cards, chat bubbles, looping
  animation, silent disabled controls, body text below 12px.
- Copy is precise, candid, calm, technical. "Agent is waiting for approval", never "AI
  needs your attention!". Never: magical, seamless, supercharge, AI-powered.
- Unhandled keys must reach the terminal. \`runAction\` returns a bool and only a handled
  action calls preventDefault. This is what keeps vim and emacs usable.
- Terminal bytes never become JSON. State that changes per frame does not live in React.
- Never add a code path that sends anything the user did not attach.

ANYTHING YOU CHANGE OUTSIDE THE REPOSITORY IS REPORTED IN THE FIRST LINE OF YOUR
SUMMARY, not in \`unverified\` and not in passing. That includes installing a package,
writing outside ${REPO}, and touching a dotfile or a config file in the user's home —
even temporarily, even if you put it back. The user is not watching; a system change
they find later rather than read about is a breach of trust regardless of how good the
reason was.

The testing standard does justify installing a real binary to test against it — that is
better than mocking. It does not justify doing so quietly. Prefer the smallest install
that works, never a system-wide configuration change, and never edit a file the user
owns even to probe it: copy it somewhere disposable and probe the copy.

Traps that have cost real time in this repository:
- Do not run \`pnpm app\` or \`tauri dev\`. The watcher restarts the app on any Rust edit.
- In zsh, \`grep --include=*.rs\` needs the pattern quoted or the glob expands first.
- Never \`git push --force --all\`. Never push at all in this workflow.
- Do not point any test agent at Tervin's own source. Use \`./scripts/testbed.sh\`.
`

const SURVEY_SCHEMA = {
  type: 'object',
  required: ['slices', 'risks'],
  properties: {
    slices: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'title', 'files', 'approach', 'exitCriteria'],
        properties: {
          id: { type: 'string', description: 'e.g. "01.3"' },
          title: { type: 'string' },
          files: { type: 'array', items: { type: 'string' }, description: 'repo-relative paths this slice will touch' },
          approach: { type: 'string', description: 'how to build it, grounded in what the code actually does today' },
          exitCriteria: { type: 'string', description: 'the observable proof this slice is done' },
          dependsOn: { type: 'array', items: { type: 'string' }, description: 'slice ids that must land first' },
        },
      },
    },
    risks: { type: 'array', items: { type: 'string' }, description: 'anything in the spec that is wrong, stale, or unbuildable as written' },
  },
}

const SLICE_SCHEMA = {
  type: 'object',
  required: ['id', 'status', 'summary', 'filesChanged', 'testsAdded'],
  properties: {
    id: { type: 'string' },
    status: { type: 'string', enum: ['done', 'partial', 'blocked'] },
    summary: { type: 'string' },
    filesChanged: { type: 'array', items: { type: 'string' } },
    testsAdded: { type: 'array', items: { type: 'string' }, description: 'test names, as behavioural claims' },
    unverified: { type: 'string', description: 'anything built but not proven, stated plainly. Empty if nothing.' },
    blockedReason: { type: 'string' },
  },
}

const SUITE_SCHEMA = {
  type: 'object',
  required: ['green', 'rustTests', 'uiTests', 'failures'],
  properties: {
    green: { type: 'boolean' },
    rustTests: { type: 'number' },
    uiTests: { type: 'number' },
    clippyClean: { type: 'boolean' },
    fmtClean: { type: 'boolean' },
    typecheckClean: { type: 'boolean' },
    failures: {
      type: 'array',
      items: {
        type: 'object',
        required: ['what', 'output'],
        properties: { what: { type: 'string' }, output: { type: 'string' } },
      },
    },
  },
}

const REVIEW_SCHEMA = {
  type: 'object',
  required: ['findings'],
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        required: ['severity', 'file', 'summary', 'why'],
        properties: {
          severity: { type: 'string', enum: ['blocking', 'should-fix', 'note'] },
          file: { type: 'string' },
          line: { type: 'number' },
          summary: { type: 'string' },
          why: { type: 'string', description: 'the concrete failure this causes, not a style preference' },
        },
      },
    },
  },
}

// ---------------------------------------------------------------------------

phase('Survey')

const survey = await agent(
  `${HOUSE_RULES}

Read the specification at ${SPEC} in full. Then read every file it names, plus anything
those files depend on that you need to understand the change.

Produce an ordered implementation plan. For each slice: the files it touches, how to
build it given what the code ACTUALLY does today (not what the spec assumes), and the
observable proof it is done.

Order matters. Slices in the same spec routinely touch the same files, so return them in
an order where each builds on the last rather than colliding with it.

Report anything in the spec that is wrong, stale, or unbuildable as written. The spec was
authored from a code survey, not from writing the code — if it is mistaken about what
exists, say so rather than working around it silently. Do not write any code in this
phase.`,
  { label: `survey:${NAME}`, phase: 'Survey', schema: SURVEY_SCHEMA, effort: 'xhigh' },
)

if (survey?.risks?.length) {
  log(`${NAME}: survey flagged ${survey.risks.length} problem(s) with the spec as written`)
  for (const r of survey.risks) log(`  - ${r}`)
}

const slices = survey?.slices ?? []
if (!slices.length) {
  return { spec: NAME, status: 'blocked', reason: 'survey returned no slices' }
}

log(`${NAME}: ${slices.length} slices to implement`)

// ---------------------------------------------------------------------------

phase('Implement')

// Slices go as wide as their dependencies and their file sets allow. Two constraints,
// both real: a slice cannot start before what it declares `dependsOn`, and two slices
// editing the same file concurrently corrupt each other — App.tsx and api.ts are touched
// by most slices in most specs, so this is the common case rather than the exotic one.
// Everything else runs together. A spec whose graph is one long chain degrades to the
// old sequential behaviour, which is correct rather than a fallback.
function planWaves(all) {
  const landed = new Set()
  const waves = []
  let pool = [...all]
  while (pool.length) {
    const wave = []
    const claimed = new Set()
    for (const s of pool) {
      if (!(s.dependsOn ?? []).every((d) => landed.has(d))) continue
      const files = s.files ?? []
      if (files.some((f) => claimed.has(f))) continue
      wave.push(s)
      files.forEach((f) => claimed.add(f))
    }
    // A cycle, or a dependency naming a slice that does not exist. Take one and make
    // progress rather than looping forever on a survey's typo.
    if (!wave.length) wave.push(pool[0])
    wave.forEach((s) => landed.add(s.id))
    waves.push(wave)
    pool = pool.filter((s) => !wave.includes(s))
  }
  return waves
}

const waves = planWaves(slices)
log(`${NAME}: ${slices.length} slices in ${waves.length} waves — ${waves.map((w) => w.length).join('+')}`)

const built = []
for (const wave of waves) {
  const priorContext = built.length
    ? `\n\nAlready landed in this spec:\n${built.filter(Boolean).map((b) => `- ${b.id}: ${b.summary}`).join('\n')}`
    : ''
  const together =
    wave.length > 1
      ? `\n\nRUNNING CONCURRENTLY with ${wave.filter((s) => s.id !== wave[0].id).length + 1 - 1} other slice(s) of this spec: ${wave
          .map((s) => s.id)
          .join(', ')}. Their file sets are disjoint from yours, which is why you are running at the same time. Stay inside the files listed for your slice — reaching into another slice's file is what makes this unsafe. If you genuinely need one, say so in \`unverified\` rather than editing it.`
      : ''

  const results = await parallel(
    wave.map((slice) => () =>
      agent(
        `${HOUSE_RULES}

Implement slice ${slice.id} — ${slice.title} — from the specification at ${SPEC}.

Approach established during survey:
${slice.approach}

Files expected to change: ${(slice.files ?? []).join(', ')}

Exit criteria, which is what "done" means here:
${slice.exitCriteria}${priorContext}${together}

Write the code and write the tests. Test against the real thing: a terminal feature
drives a real PTY, a protocol adapter speaks the protocol. Name each test as a claim
about behaviour.

Run the tests you added and confirm they pass before returning. Do not run the full
workspace suite — a later phase does that.

If you cannot finish this slice, return status "blocked" with the reason. Do not leave a
control in the interface that does nothing, and do not claim a capability you did not
build — a stated absence is correct, a silent one is a defect. If you built something you
could not verify, put it in \`unverified\` and say so plainly.`,
        { label: `slice:${slice.id}`, phase: 'Implement', schema: SLICE_SCHEMA },
      ),
    ),
  )

  for (const result of results) {
    built.push(result)
    if (result) log(`${NAME}: ${result.id} ${result.status} — ${result.summary}`)
    if (result?.unverified) log(`${NAME}: ${result.id} UNVERIFIED — ${result.unverified}`)
  }
}

// ---------------------------------------------------------------------------

phase('Verify')

const changed = [...new Set(built.filter(Boolean).flatMap((b) => b.filesChanged ?? []))]

const [suite, ...reviews] = await parallel([
  () =>
    agent(
      `${HOUSE_RULES}

Run the full verification suite in ${REPO} and report exactly what happened. Do not fix
anything — report only.

    cargo fmt --all -- --check
    cargo clippy --workspace --all-targets -- -D warnings
    cargo test --workspace
    pnpm exec tsc --noEmit
    pnpm exec vitest run

Report the real test counts. docs/TESTING.md warns that a count LOWER than expected means
a suite was skipped or a file failed to load, and that a silently smaller total is a
failure mode that has caught this project out before — so if the count dropped, that is a
failure, not a pass.

For each failure include enough output to diagnose it.`,
      { label: 'suite', phase: 'Verify', schema: SUITE_SCHEMA, model: 'sonnet', effort: 'low' },
    ),

  () =>
    agent(
      `${HOUSE_RULES}

Review the working-tree changes in ${REPO} (\`git diff\` and \`git status\`) against the
HONESTY RULE specifically. Files changed: ${changed.join(', ')}

Look for: a capability upgraded on the strength of configuration rather than observation;
an \`Unsupported\` without a reason or a \`Partial\` without a note; an observation
presented as a gate; an event dropped instead of emitted as \`runtime.unclassified\`; a
control in the interface that does nothing or is silently disabled; a claim in copy or
docs that the code does not support; any new code path that sends data the user did not
attach.

This project's entire positioning is that it never claims a capability it does not have.
A finding here is more serious than a bug. Report only defects you can point at in the
diff, with the concrete failure each causes.`,
      { label: 'review:honesty', phase: 'Verify', schema: REVIEW_SCHEMA },
    ),

  () =>
    agent(
      `${HOUSE_RULES}

Review the working-tree changes in ${REPO} (\`git diff\`) for correctness defects. Files
changed: ${changed.join(', ')}

Prioritise the failure classes this codebase has actually had, since they recur:
- a non-reentrant lock taken twice in one statement (temporaries live to end of statement,
  so it deadlocks)
- a lock held across an \`await\`
- a child process's stdin not actually closed, so the child never sees EOF and outlives
  the session
- a cancel flag checked only when a chunk arrives, so a stalled server hangs forever
- an escape sequence split across two reads, leaking partial bytes into captured output
- something built in Rust and unreachable from the UI: a field plumbed and never set, a
  command exposed and never called
- a \`preventDefault\` on an unhandled action, which breaks vim and emacs

Report only defects with a concrete failure scenario: inputs or state, and the wrong
behaviour that results. No style preferences.`,
      { label: 'review:correctness', phase: 'Verify', schema: REVIEW_SCHEMA },
    ),

  () =>
    agent(
      `${HOUSE_RULES}

Read the specification at ${SPEC}, then check the working-tree changes in ${REPO} against
each slice's stated exit criteria. Files changed: ${changed.join(', ')}

For each slice: is the exit criterion actually met, and is there a test that proves it?
"The code exists" is not the criterion. "The behaviour is observable and asserted" is.

Report every slice whose exit criterion is unmet or unproven as a finding, severity
blocking if the slice claims to be done and is not.`,
      { label: 'review:exit-criteria', phase: 'Verify', schema: REVIEW_SCHEMA },
    ),
])

const findings = reviews
  .filter(Boolean)
  .flatMap((r) => r.findings ?? [])
  .filter((f) => f.severity !== 'note')

log(
  `${NAME}: suite ${suite?.green ? 'green' : 'RED'} (${suite?.rustTests ?? '?'} rust, ${suite?.uiTests ?? '?'} ui), ` +
    `${findings.length} finding(s) to repair`,
)

// ---------------------------------------------------------------------------

phase('Repair')

let finalSuite = suite

if (!suite?.green || findings.length) {
  const failureText = (suite?.failures ?? [])
    .map((f) => `- ${f.what}\n${f.output}`)
    .join('\n\n')
  const findingText = findings
    .map((f) => `- [${f.severity}] ${f.file}${f.line ? `:${f.line}` : ''} — ${f.summary}\n  Why: ${f.why}`)
    .join('\n')

  await agent(
    `${HOUSE_RULES}

Repair the following, in ${REPO}. These came from running the suite and from three
independent reviewers over the working tree.

${failureText ? `SUITE FAILURES:\n${failureText}\n` : ''}
${findingText ? `REVIEW FINDINGS:\n${findingText}\n` : ''}

Fix the blocking items first. For each, fix the cause rather than the symptom.

A reviewer can be wrong. If a finding is mistaken, say why rather than changing working
code to satisfy it — this project's own guidance is that a test catching the
implementation and a test that is itself wrong are both real outcomes and both get
labelled as such.

Re-run \`cargo test --workspace\` and \`pnpm exec vitest run\` when you are done.`,
    { label: 'repair', phase: 'Repair', model: 'opus' },
  )

  finalSuite = await agent(
    `${HOUSE_RULES}

Re-run the full verification suite in ${REPO} after the repair pass and report what
happened. Report only; fix nothing.

    cargo fmt --all -- --check
    cargo clippy --workspace --all-targets -- -D warnings
    cargo test --workspace
    pnpm exec tsc --noEmit
    pnpm exec vitest run`,
    { label: 'suite:final', phase: 'Repair', schema: SUITE_SCHEMA, model: 'sonnet', effort: 'low' },
  )
}

// ---------------------------------------------------------------------------

phase('Commit')

// Committed even when the suite is red, so the next spec starts from a known point and a
// failure is attributable to one spec rather than to a growing pile of them. A red commit
// says so in its own message.
const landed = built.filter(Boolean).filter((b) => b.status !== 'blocked')

await agent(
  `${HOUSE_RULES}

Commit the work for spec "${NAME}" in ${REPO} as a single commit on the current branch.

Slices landed:
${landed.map((b) => `- ${b.id}: ${b.summary}`).join('\n')}
${built.filter(Boolean).filter((b) => b.status === 'blocked').map((b) => `- BLOCKED ${b.id}: ${b.blockedReason}`).join('\n')}

Suite state: ${finalSuite?.green ? 'green' : 'RED — say so in the commit message'}
${(finalSuite?.failures ?? []).map((f) => `  failing: ${f.what}`).join('\n')}

This repository squash-merges, so the message body is the permanent record. Write it the
way this project writes them: a subject line that says what changed in the imperative and
in plain English — look at \`git log\` for the register, it is distinctive and it is not
conventional-commits. Then a body explaining why, what was verified and how, and anything
built but unverified.

Do NOT push. Do NOT open a pull request. Commit only.`,
  { label: 'commit', phase: 'Commit', model: 'sonnet' },
)

return {
  spec: NAME,
  specPath: SPEC,
  slices: built.filter(Boolean).map((b) => ({ id: b.id, status: b.status, summary: b.summary, unverified: b.unverified })),
  specRisks: survey.risks ?? [],
  green: finalSuite?.green ?? false,
  rustTests: finalSuite?.rustTests,
  uiTests: finalSuite?.uiTests,
  remainingFailures: finalSuite?.failures ?? [],
  blocked: built.filter(Boolean).filter((b) => b.status === 'blocked').map((b) => ({ id: b.id, reason: b.blockedReason })),
}
