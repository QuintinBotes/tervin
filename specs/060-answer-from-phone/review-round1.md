# Review round 1 (Codex, gpt-6.3-astra, read-only, of 7e84203e)

The only round. What was done with each finding is in `plan.md`.

Reviewed `7e84203e` against the accepted specification and plan. **I found five P2 issues and two P3 issues.** All seven are introduced by this commit, although two involve existing infrastructure.

This is a functional correctness and standards-conformance review. I did not perform adversarial vulnerability discovery or attempt authentication bypasses.

## Findings

### P2 — A refusal can wait behind a database write

`crates/tervin-app/src/phone_door.rs:152`  
`crates/tervin-app/src/phone.rs:405–406, 459–460`  
`crates/block-engine/src/store.rs:2851, 3927–3929`

**Introduced here.** The shared database mutex already existed.

Consider an ordinary period of SQLite write contention. The recorder holds `Store::conn` while waiting for SQLite, whose configured busy timeout is five seconds. A phone refusal arrives during that wait.

Reading the HTTP host and subsequently loading the phone record both require that same mutex. The refusal has not reached `resolve_request` yet.

The recorder ordering at `phone.rs:177–187` is correct once execution reaches it. The complete phone-to-agent path nevertheless depends on database availability. The existing failed-insert test at `tests/phone.rs:428` exercises an immediate database error, which does not establish timely delivery under contention.

### P2 — “Refused” can be reported without confirming delivery

`crates/tervin-app/src/phone.rs:165–166, 188–192`  
`crates/tervin-app/src/commands.rs:6345–6368`  
`crates/tervin-app/src/state.rs:4551–4569, 5930`

**Introduced here as a phone reporting defect.** The resolver's existing result semantics predate this commit.

A held request is approaching its deadline. The phone's eligibility check sees it waiting. The hold subsequently ends before the resolver delivers its denial.

`Holds::release` can return `false`, but the denial branch discards that result and returns `"denied"`. The phone interprets that result as a successful refusal.

The rules-engine decision and delivery to the waiting agent are distinct facts. Plan decision 3 promises the latter.

### P2 — Forget can remove the retry control after a storage failure

`crates/tervin-app/src/phone.rs:791–804, 843`  
`ui/src/surfaces/settings/phone.tsx:37–44, 80–95`  
`crates/tervin-app/tests/phone.rs:699–710`

**Introduced here.**

The existing test supplies the concrete case. An update to `kv` fails during Forget. The error instructs the person to press Forget again.

The test then explicitly asserts that `status().phone` is absent. Settings renders the Forget button only when that field is present. Its next two-second poll consequently removes the very control needed to retry.

Settings needs a distinct state for a removal that has not been persisted.

### P2 — The WebAuthn implementation is incomplete against Level 3

`crates/tervin-app/src/phone_passkey.rs:84–90, 114–125, 163–181`  
`crates/tervin-app/src/phone/page.js:42–49, 150–154`  
`crates/tervin-app/src/phone.rs:87–98`

**Introduced here.**

A concrete interoperability case is a discoverable ES256 credential whose authenticator returns a user handle and maintains a nonzero signature counter. The page discards the user handle, and the stored credential has no counter.

The implementation also does not perform the complete registration-object processing or maintain the credential backup state specified by Level 3.

The narrow algorithm selection and `attestation: "none"` do not eliminate all those requirements. See [WebAuthn Level 3 §7.1](https://www.w3.org/TR/webauthn-3/#sctn-registering-a-new-credential) and [§7.2](https://www.w3.org/TR/webauthn-3/#sctn-verifying-assertion).

The ES256 key layout and signature construction themselves agree with the standard's illustrated encoding and signed-data construction.

### P2 — A successful refusal disappears when the subsequent refresh fails

`crates/tervin-app/src/phone/page.js:100–109`

**Introduced here. Reproduced in a Node harness.**

1. The Mac returns `{"refused":true}`.
2. The phone loses connectivity before the automatic `list()` completes.
3. The page reports “Your Mac did not answer” and leaves the old request visible.

The successful response has already arrived. The page should preserve that confirmation and report any refresh failure separately.

### P3 — Forget leaves stale requests displayed on the phone

`crates/tervin-app/src/phone/page.js:54–72`  
`crates/tervin-app/src/phone.rs:60–62, 102–105`  
`specs/060-answer-from-phone/seen.md:24`

**Introduced here. Reproduced in a Node harness.**

Open a populated list, forget the phone at the Mac, then press Look again.

The server returns “No phone is paired.” The page calls `signedOut()` only for the exact message “Sign in again.” Consequently, the previous rows and their Refuse buttons remain displayed, despite the error.

This contradicts the expected page behavior recorded in `seen.md`. The stale display alone does not establish continued authority.

### P3 — The changelog promises biometric verification

`CHANGELOG.md:17–18`  
`crates/tervin-app/src/phone/page.js:38, 145`

**Introduced here.**

A person completing a passkey prompt with their device PIN satisfies WebAuthn user verification. The page requests `userVerification: "required"`, which permits that outcome.

The changelog promises a face or fingerprint every time. The implementation establishes verified passkey use, without establishing the verification method. [WebAuthn's PIN example](https://www.w3.org/TR/webauthn-3/#sctn-usecase-authentication) illustrates the distinction.

## Checks with no additional findings

| Area | Result |
|---|---|
| Approval, editing and grants | The declared phone interface contains none of those outcomes. `Hands::refuse` constructs `ApprovalOutcome::Deny` itself. |
| Request selection | The ordinary refusal flow retrieves the request ID from the stored challenge purpose. |
| Row contents | The serialized row at `phone.rs:862–870` contains the seven planned fields. I found no direct serialization of the command, reason, title, path, project or branch. |
| Audit attribution | Both successful refusal rows use the same paired-phone actor. |
| Missing refusal rows | The combined recording result reaches the Mac's notice handler at `ui/src/App.tsx:869–870`. |
| Listener binding | The implementation explicitly binds IPv4 loopback. |
| Ordinary lifecycle | The sequential tests cover pairing confirmation, Forget, expiration, switch closure and wrong-answer closure. Concurrent authorization and bypass scenarios remain unassessed. |

## Verification

- Read the commit, specification, plan, implementation, tests and relevant existing resolver, hold and recorder code.
- Consulted the W3C WebAuthn Level 3 specification.
- Passed `git diff --check HEAD^ HEAD` and `node --check`.
- Reproduced both page-state findings using the actual JavaScript with simulated browser responses.
- Made no repository changes. I did not run the full Rust or frontend suites because this was a read-only review. T007 and T008 remain outside scope.

The delivery semantics, database dependency, failed-Forget recovery and incomplete WebAuthn conformance are sufficient to withhold approval for T001–T006.

**NO-GO**
