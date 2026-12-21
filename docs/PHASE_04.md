# Phase 04 · In-person booking pilot

Implementation complete locally, owner review pending. The approved implementation brief supersedes proposals in PHASE_04_PLAN.md. Doctor self-service, patient history and doctor access to the booked patient's name are included. See API_DOCUMENTATION.md and the sibling Client docs/phase-04/README.md.

## Data and operations

- Keep legacy listing.slots entries informational. Doctor-managed future entries add reservation with random slotId and clinicId. They share the existing 300-entry limit. Doctor availability writes prune elapsed managed entries, preserve legacy entries and serialize on the owner. The collision check covers half-hour intervals against existing slots and confirmed appointments. An embedded-array unique index would not enforce uniqueness within one document.
- Require active DOCTOR, verified published profile, in-person mode, valid fee in integer USD cents and affiliated active clinic with public address and valid IANA timeZone. A trusted steward must verify and supply missing metadata. No automatic conversion or inferred clinic. Existing clinic creation does not capture all metadata. Restrict direct schedule writes and never replace an array from a stale copy.
- appointments retains participant, profile, clinic and slot IDs, UTC BSON dates, fixed 30 minutes, fee, venue, professional name, mode and payment snapshots, request ID, terms, state and cancellation attribution. No symptom, payment credential or patient demographic snapshot. appointmentEvents appends booked and confirmed together and cancelled on transition. No event update/delete path. Unique appointmentId/type enforces one of each.
- Unique patientUserId/requestId across history. Partial unique confirmed indexes for slotId, doctorUserId/startAt and patientUserId/startAt prevent collisions under the aligned grid. Both participants have state/startAt/_id list indexes. No automatic expiry on appointments or events.
- Use snapshot transactions and majority commit on a replica set or compatible sharded deployment. No standalone write fallback. Optional bookingRevision increments on account and clinic documents are conflict guards, independent of authentication version. The patient guard serializes booking and cancellation before counting future confirmed visits. No mutable quota count to reconcile. Recheck eligibility, clinic, terms and time, pull the exact slot, insert appointment and append events atomically. Concurrent changes conflict and retry within the driver budget. Compare request identity before consuming another slot.
- Cancellation is conditional on session owner, confirmed state and future start. It frees quota and the unique time constraints. As proposed in the plan it does not silently republish the time. The doctor can reopen it with a new slot ID. Withdrawal hides future offers without erasing prior obligations.

## Verification

| Check | Result |
|---|---|
| Server npm test | PASS 19/19 including UTC grid, IANA validation, duration and strict inputs |
| MongoDB regression | PASS 13/13 across runs. Twelve passed initially. Bootstrap initially failed against a mismatched Docker advertised port. The isolated startup case passed with matching port 27017 on MongoDB 8.0.40. |
| npm run test:appointments | PASS 1 integration scenario. Twenty contenders, one 201 and nineteen 409s. Concurrent patient cap, duplicate retry, expired and foreign cancellation, clinic suspension, unpublished profile, rollback, history, audit and reopening covered. The deliberate event failure produces an expected 503. |
| Server typecheck, ESLint, build and npm audit | PASS, zero reported vulnerabilities |
| Windows Phase 04 Atlas | PENDING. Prior Phase 03 results do not cover transactions. |
| Codex Cloud Atlas | BLOCKED by previously observed TCP limitation. No new attempt. |
| External payments and video | NOT APPLICABLE |

For local integration use an empty disposable loopback caresync_test replica set, TEST_MONGODB_URI in the test process only, no CARESYNC_ATLAS flag, and serial runs. Existing local cleanup is restricted to fixture-created collections with verified UUIDs. The startup regression expects accelerated test TTL monitoring. Never point the harness at application data.

## Dedicated Windows Atlas procedure

Use the Phase 04 Server root from main in a separate verification folder. In a private ignored Server .env configure a nonproduction environment and TEST_MONGODB_URI for the empty dedicated caresync_test database using caresync_test_runner. The test identity must have only test-database privileges for test reads, writes, listing collections and creating collections/indexes. Do not use production credentials or grant production rights. Keep the normal database distinct. Require SRV/TXT, outbound Atlas connectivity, an authorized source IP, valid TLS and replica-set or mongos transaction support.

```powershell
npm ci
if ($LASTEXITCODE -ne 0) { throw 'Install failed' }
npm run test:appointments:atlas
$LASTEXITCODE
```

The dedicated command checks TLS, session topology and emptiness before running only tests/appointments.live.mjs. It suppresses child diagnostics and leaves synthetic data in place even on failure. No drop, purge or production cleanup. A nonempty database blocks later runs. Use a fresh isolated environment for another run. Share only sanitized status lines and exit code. Never print .env.

## Release gates

Before enabling real appointments verify topology, index deployment, backup and retention, restricted audit access, clinic data, schedule ownership and exclusive inventory. Establish patient identity assurance, check-in and staff exception handling for closures, suspensions and cancellations. Validate network controls, shared rate limiting, clinic write contention and load. Existing rate limits are process-local. Avoid personal information in logs, analytics and URLs. No production load, deployment, external calendar coordination, privacy compliance or owner approval is claimed. Roll back by stopping new writes and preserving appointments, cancellation access, events and consumed slots. P03-01 remains separate and open.
