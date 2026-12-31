# CareSync Phase 04 proposal • In-person appointment pilot

**READY AFTER OWNER APPROVAL** · Discovery only. No release or implementation authorization. Recommendations below are proposed policy. No live schedule, operational staffing or production deployment was verified.

## 1. Baseline

Both local main branches and their origin/main tracking references matched the expected revisions. This check did not refresh remote branches.

| Repository | HEAD | Pre-existing work preserved |
|---|---|---|
| CareSync-Client | `bc516e310350c4430a8497b590b4fcbd09014041` | Phase 03 README |
| CareSync-Server | `fd12c26d75f6e932c02b3648237e721fb5a0dbe5` | Both Phase 02C reports and Phase 03 report with local edits |

Phase 03 accepted with owner review pending. Prior evidence records 35/35 local passes, types, lint, builds and audits passing, and owner-confirmed Windows Atlas directory integration 1/1, exit 0. These results do not establish booking readiness. Cloud Atlas TCP was previously blocked. No test rerun. No separate authoritative Phase 04 roadmap found.

## 2. Architecture and evidence

- Client Next.js App Router, React, TypeScript and Tailwind with custom styles. src/app/layout.tsx initializes theme. Reuse components/shell, controls, identity, account-links and specialist. Public specialist reads use server-side config/specialists.ts. Private identity uses credentialed browser requests in config/auth.ts. Login currently redirects to /account.
- Server src/app.ts and routes.ts mount Express JSON handlers with origin checks, validation, throttles, no-store responses and sanitized Problem/Zod errors. auth.ts and access.ts implement Argon2id, hashed opaque session tokens, active account/version checks, role, ownership and membership checks. Preserve them.
- models.ts, database.ts and provision.ts define strict Zod contracts, native MongoDB collections and account review. directory.ts joins active doctors and clinics and projects public fields. See API_DOCUMENTATION.md, RBAC_PERMISSION_MATRIX.md and PHASE_03.md alongside actual routes. The specialist URL uses profile ID. Doctor edits use user ID.

## 3. Current capability inventory

Implemented means present in source with prior regression evidence for core flows. Partial indicates incomplete workflow or API-only access. Missing means no corresponding application route found. Proposed work is unimplemented.

| Actor | Existing pages and permissions under /api | Gaps and next step |
|---|---|---|
| Public | /, /specialists, /specialists/[id], /login, /register, /forgot, /reset. GET /specialists and /specialists/:id. POST /auth/register, /auth/login, /auth/forgot-password and /auth/reset-password | Discovery implemented. No reservation. Add sign-in entry only. |
| All active users | Public pages plus /account for identity and logout. GET and PATCH /auth/me (own name edit API only), POST /auth/logout | Partial account settings. No dedicated dashboard routes. |
| PATIENT | Active on registration, shared functionality only | Missing self-service appointments. Propose book, list and cancel own. |
| DOCTOR | Application pending review. Once active, PATCH /doctors/:id for own biography/specialization withdraws publication | Partial professional tools. Propose own schedule read. Later availability editing. |
| CLINIC_OPERATOR | Approval required. PATCH /clinics/:id description for assigned active clinic | Partial clinic tools. Defer roster access until delegated permissions are specified. |
| ADMIN | Internal provisioning. GET /admin/applications, PATCH /admin/users/:id/status for other non-admin accounts, POST /admin/clinics and /admin/clinics/:id/operators, permitted doctor and clinic edits | Partial administration via API. No general patient record right. Later review console. |

## 4. Product gap

A visitor can see times but cannot reserve one. Existing slots lack identity, duration, clinic binding and allocation. An active clinic in a profile does not identify the venue for a given time. An operator assignment does not establish a doctor affiliation. Operational readiness and real data quality remain unverified.

## 5. Design inventory

The supplied CareSync.fig SHA-256 matches the Phase 01B archive record. Reviewed the Page 1 index in Client docs/phase-01b/frames.md and local reconstructions, particularly frames 04 and 07–09. These are 1280 px desktop references. Live Figma revisions and prototype behavior remain unverified.

| Node | Screen | Coverage |
|---|---|---|
| 7:3658 | Homepage | Implemented shell and discovery, partial downstream actions |
| 7:4134, 7:4669 | Directory, profile | Phase 03 implemented with documented omissions. Profile is proposed entry. |
| 7:4913 | Appointment Booking | Missing. Shows mode, date, time, patient information, payment, summary, conflict and result. |
| 7:5191, 7:5273 | Login/recovery, registration | Implemented flows. Return to booking missing. |
| 7:5399 | Patient Dashboard | Missing. Reuse upcoming appointment cards only. |
| 7:5796 | Doctor & Operator Dashboard | Missing. Shared visual reference for schedule rows, no implied shared access. |
| 7:6081 | Admin Dashboard | Missing UI. Some review APIs exist. |
| 7:6333, 7:6533, 7:6772 | AI assistant, clinics/departments, about/contact/disclaimer | No dedicated routes |
| 7:6983, 7:7257, 7:7467 | Saved specialists, invoice/PDF, profile settings | First two absent. Basic account only for settings. |

Approve the reduced booking steps and wording, profile action, patient list, cancellation confirmation, doctor-only view, conflict/recovery states, mobile and dark layouts before UI work. No separate approved frames for those variants were identified. Preserve the existing visual hierarchy, typography, rounded panels, green actions and theme controls.

## 6–8. Scope, goals and stories

Recommend one end-to-end in-person pilot with two internal milestones. First prove allocation and privacy. Then connect the patient and doctor views before enabling bookings. This gives discovery a useful outcome and the receiving doctor a schedule. Full dashboards would introduce unrelated permissions and unsupported metrics.

- As a visitor I can sign in from an eligible profile and return without losing the specialist.
- As a patient I can review venue, time and fee, confirm once, recover a lost response, see my upcoming visits and cancel my own future reservation.
- As a doctor I can see upcoming reservations for my account without gaining access to patient charts.
- As a steward I can continue reviewing schedules manually. No new steward interface.

## 9–11. Requirements and exclusions

1. Only explicitly prepared future in-person slots at an active affiliated venue are bookable. Propose 30-minute appointments on a UTC half-hour grid. Require a verified public venue address, IANA time zone and explicit USD fee. Show clinic-local date, time and zone with UTC equivalent. Preserve Phase 03 UTC filters.
2. Use immediate confirmation with payment handled independently at the clinic, subject to approval. Show the agreed price, no paid status. Selection creates no hold. Refresh on conflict and require fresh consent to changed terms.
3. Return a durable reference. Only confirmed and cancelled are stored. Past means elapsed, never evidence of clinical completion. Allow patient cancellation strictly before start, with no automatic resale.
4. Preserve public browsing, keyboard access, responsive layouts and both themes. Target WCAG 2.2 AA and zero cross-user disclosure. Bound reads and retries. Proposed staging target p95 under one second for reads and two seconds for writes at ten concurrent clients, measured separately from external network delays.
5. Exclude payments, invoices, video, clinical notes, reason for visit, proxy booking, chat, reminders, rescheduling, recurring schedules, staff overrides, operator/admin appointment access and full dashboards. No invented transactions or visit links. If payment or clinical intake is mandatory, re-scope before building.

## 12. Data design

Current indexes include unique normalized email, sparse unique reset hash, partial unique bootstrap admin, account status/role and reset expiry, unique doctor userId and publication/verification/name/ID, unique operator user/clinic and clinic lookup, session user and expiry TTL. Preserve all five collections.

- Extend doctorProfiles.listing.slots (currently up to 300 entries of at and mode) with an optional reservation descriptor containing immutable slotId UUID and clinicId UUID. Extend clinics with optional validated timeZone. Legacy entries remain informational. Validate unique IDs and grid times across modes per doctor in the publishing process. Never infer venues from array order. Mint a new ID on material edits. Do not expose clinic IDs publicly.
- Add appointments with UUID _id as reference, patientUserId and doctorUserId referencing users, profileId, clinicId, slotId, startAt/endAt BSON dates, mode, feeCents, currency, bounded snapshot of doctor display name and venue name/address/zone, state, createdAt, updatedAt, optional cancelledAt, requestId and canonical request fingerprint. Strict schemas reject extra keys. No copied patient demographics or health content.
- Unique slotId across history, unique (patientUserId, requestId), partial unique (doctorUserId,startAt) and (patientUserId,startAt) where confirmed. Fixed aligned durations are essential for these guarantees. Index each participant with state,startAt,_id for upcoming reads. No TTL on visits. Keep cancelled records under approved retention and deletion policy.
- Add restricted append-only appointmentEvents with event UUID, appointmentId, actorId, action, timestamp and correlation ID. Index appointmentId/time. Record creation and cancellation atomically. No request bodies. Define retention and read permissions before real use.

**Allocation protocol.** Pass a transaction runner from database.ts through app composition. Require replica-set transactions with snapshot reads and majority writes. Revalidate session and eligibility, resolve doctor from profile, check current venue, terms and server time. Use conditional writes on the patient and doctor accounts and clinic (optional internal booking revision increment, separate from auth version) to conflict with concurrent eligibility changes. Use consistent write order. Atomically pull the exact slot from the published verified profile with a matching element predicate, insert appointment and event. Require one matched slot. Any failure rolls back all writes. This removes the time from both existing directory reads. Require steward revision checks on every schedule replacement to prevent stale reintroduction. Reject reissued occupied times and reconcile imports against appointments.

Resolve same-patient request replays before consuming a slot. Same payload returns the existing record, changed payload conflicts. Re-read after unique conflicts or uncertain commit. Bound transient retries using the driver. Cancel by conditional owner/state/future update with one event. Repeated cancellation returns the cancelled record. Never restore old availability automatically. Withdrawing publication stops new bookings without erasing obligations. Require staff reconciliation for closures or suspended participants.

**Rollout.** Deploy tolerant readers first, create empty collections and verify indexes, then enable explicitly reviewed slots only. No legacy backfill required. Gate new writes off until transaction support and operations are proven. Rollback disables new bookings while preserving reads, cancellations, events and consumed slots. Never revert to a writer that strips new fields.

## 13. Proposed API contract

Preserve JSON envelopes {success:true,data} and {success:false,message}. All paths below include /api. Return UTC ISO timestamps. Patient receipt fields are reference, specialist display name, venue name/address/zone, start/end, mode, feeCents, currency and state. No raw user keys. Appointment references confer no authority.

| Method and path | Access and input | Result and database work | Specific failures |
|---|---|---|---|
| GET /api/specialists/:id (extend existing) | Public, profile UUID, no query | 200 current projection plus optional bookable data per prepared slot with slotId, public venue, zone and opaque terms revision covering time, venue, doctor and price. Join active clinic and exclude ineligible times from booking. No patient data or occupancy reasons. | 400 malformed, 404 withheld, stale offer rechecked on submit |
| POST /api/appointments | Active PATIENT only. Strict body profileId, slotId, requestId UUIDs and bounded server-issued terms revision. No price or patient ID accepted. | 201 receipt after transaction or 200 identical replay. Recompute revision against authoritative records. | 404 inaccessible profile, 409 changed terms, expired/taken slot, overlap or key reuse with different input. Never identify competing user. |
| GET /api/appointments | Active PATIENT or DOCTOR only. Optional opaque cursor bound to actor and role, limit integer 1–25 default 10. | 200 {items,nextCursor}. Query confirmed future records by session participant, ordered startAt then _id. Patients see receipts. Doctors see reference, time, venue and state only. No patient identity lookup. | 400 invalid cursor, limit or scope parameters. Empty list is 200. |
| PATCH /api/appointments/:id | Active PATIENT only. UUID reference, strict body with state equal to cancelled only. | 200 updated receipt, conditional cancellation and event. Recheck account and ownership on replay. | Same 404 for absent and foreign references, 409 after start |

For private routes use 401 for invalid sessions and 403 for wrong role. All routes apply 400 for invalid input, 429 throttling and sanitized 500/503 for internal or transient failure. Mutations require approved Origin, X-CareSync header value 1 and JSON (403/415). Preserve the existing empty-query guard elsewhere. Introduce strict query parsing only for the appointment list without bypassing write protections. Reuse /api/auth/me. No parallel booking, patient or doctor list endpoints.

## 14. Client work

| Route and reference | Layout, inputs and action | State handling |
|---|---|---|
| /specialists/[id] · 7:4669 | Keep profile panel. Add eligible booking entry from detail GET. Check session via account links. | Retain loading, unavailable and retry states. Informational only for legacy slots. Show sign-in or patient-only guidance. |
| /login · 7:5191 | Existing credentials form. Accept only a validated profile UUID to construct an internal booking path after login. Preserve default /account otherwise. | Busy, generic failure, expired context back to profile, success re-fetches current offer. Never auto-submit. |
| /specialists/[id]/book · PATIENT · 7:4913 subset | Back link, constrained in-person mode, venue, date and time radios, review panel, explicit confirm. GET detail and me, POST appointment. Generate one requestId per confirmed intent. | Skeleton, no eligible times, expired session, changed offer, offline or uncertain result. Disable repeat submit. Retry same intent or check upcoming list. Show reference and appointment link on success. |
| /account/appointments · PATIENT · 7:5399 subset | Account link, upcoming cards, load more, cancel confirmation with date and venue. GET list and PATCH state. | Loading, empty with discovery link, retry, conflict refresh and announced cancellation. Remove only after acknowledgement. |
| /account/schedule · DOCTOR · 7:5796 subset | Account link, grouped read-only list by venue-local day, zone, time, reference and load more via GET list. | Loading, no upcoming visits, retry and refresh. No operator fallback or clinical actions. |

Use a private client API adapter following config/auth.ts. Clear private state on logout/account changes, revalidate on back navigation and avoid shared caches. For every screen stack panels at small widths, keep summary before confirmation, provide visible focus, labeled inputs and date groups, keyboard alternatives, focus restoration after dialogs and live status/error announcements. Verify light/dark contrast, zoom and no horizontal overflow. No patient data in URLs, analytics or persistent client storage.

## 15. Security and abuse controls

Enforce requireAuth then requireRole and actor-scoped MongoDB predicates. Never reuse the existing admin override for appointments. Treat even appointment metadata as sensitive. Deny arbitrary participant filters, mass assignment, foreign cursor reuse and cross-patient cancellation. Audit restricted schedule reads and denied attempts through protected minimal operational logs. Keep cookies, identity data, clinical terms and payloads out of logs.

Retain current public throttles and body limits. Proposed private limits per 15 minutes are 60 reads, 10 creation attempts and 10 cancellations per account with an IP backstop. Use shared counters for multiple instances. Propose a cap of three upcoming reservations enforced inside the serialized patient transaction after replay lookup. Monitor abuse across newly registered accounts. Existing patients can register without verified email. Decide identity assurance before enabling real reservations.

## 16. Verification strategy

| Layer | Required evidence before release |
|---|---|
| Unit and validation | Legacy slots stay read-only, malformed UUIDs and dates rejected, grid and zone/DST boundaries, zero versus missing fee, price changes, transition and cursor tests. |
| Express and auth | Extend tests/auth.mjs and API cases across guest and all roles, two patients and two doctors. Test revoked sessions, suspended users, CSRF, CORS, throttling, operator membership, foreign IDs, rejected extra fields and response allowlists. |
| Local MongoDB replica set | Synthetic isolated database. Race 20 patients for one slot, one patient across doctors at one time, replay after timeout, concurrent cancel, suspension and withdrawal races. Assert single winner, no orphan event, no slot loss on rollback, correct directory filtering and retained history. Verify indexes, query plans and latency. |
| Components and browser | Test form validation, focus, errors and loading with isolated responses. Extend Client tests/specialists.mjs and identity workflows for login return, conflict refresh, cancellation, doctor isolation, back/logout, keyboard, axe and screenshots at 360/768/1024/1280 in both themes. Preserve Phase 03 regression coverage. |
| Dedicated Atlas | After local success, authorize a network-enabled Windows run for transaction parity, indexes, replay, isolation and contention. Require empty caresync_test and dedicated least-privilege runner. Extend Server tests/live.mjs owned collection list and UUID cleanup guards before adding collections. Never target development or production. |
| Release | Both lockfile installs, typecheck, lint, builds, regression and audit reports. Record commits, counts, skips, browser evidence and external failures separately. No production fixtures. |

## 17–19. Sequence, dependencies, risk and complexity

| Order | Deliverable | Relative effort | Exit condition |
|---|---|---|---|
| 1 | Owner policy, frame annotations, stewardship and incident procedure | Medium | Decisions below recorded |
| 2 | Transaction runner, schemas, indexes, guarded fixtures | High | Replica set and rollback proven |
| 3 | Eligibility, public projection, booking and replay | High | No stale terms or double allocation under contention |
| 4 | Scoped schedule, cancellations and audit | Medium | Cross-user and lifecycle tests pass |
| 5 | Client API, session return, booking form and result | High | Recovery and accessible responsive review pass |
| 6 | Patient and doctor views | Medium | Both sides reflect changes on refresh |
| 7 | Integration, Atlas, operational rehearsal and sign-off | High | Acceptance evidence reviewed before enablement |

Main risks are clinic write contention, stale manual schedule replacement, separate external calendars, unverified patient identity and no automated cancellation notices. Pilot only with exclusive inventory, a staffed exception process and a safe reference-to-arrival procedure. If these cannot be established, limit work to isolated verification. Variable durations would invalidate the simple collision model and require a new allocation design.

## 20. Acceptance criteria

- Signed-out browsing and legacy records stay intact. Authentication returns to the correct profile without redirect injection.
- An eligible patient confirms the exact reviewed time and fee. A changed offer never books silently. The slot disappears from profile and filtered results.
- Concurrent claims yield exactly one reservation and creation event. Replays never duplicate. Failed writes leave the slot available.
- Patient and doctor lists show only their own upcoming records. No private access for other roles. Cancellation changes both views on refresh and cannot reissue a slot.
- Existing auth, specialist, security, accessibility and build checks pass. The owner signs off approved design variants and operational controls. Record isolated Atlas verification independently before live rollout.

## 21. Separate maintenance ticket P03-01

Low severity, open, requires separate implementation authorization. In Client src/app/specialists/page.tsx distinguish an out-of-range page from a legitimate empty search, suppress the impossible counter and link back using directoryUrl with filters and sort preserved and page reset. Keep errors and first-page empty results intact. Avoid automatic redirect loops and extra fetches.

In Client tests/specialists.mjs start with 13 matching synthetic profiles, visit page three, withdraw one, then reload the old URL. Require an unavailable-page notice, no “Page 3 of 2”, keyboard-accessible return to filtered page one and correct normal pagination. Cover zero matches too. No server change anticipated. Exclude from Phase 04 commits.

## 22–23. Owner decisions and readiness

1. Approve the in-person, immediate-confirmation pilot with clinic settlement and no payment, video or medical intake. If checkout is essential, revisit scope.
2. Approve fixed duration, grid, clinic time display, cancellation cutoff, manual reopening, booking cap and patient identity requirements.
3. Approve the reduced Figma states and reference-only doctor schedule. Define the authorized arrival check, responsible scheduler and exception communication for closures, cancellations and suspensions.
4. Confirm exclusive inventory, data retention, audit access, transaction-capable infrastructure and test environment. Decide P03-01 separately.

**READY AFTER OWNER APPROVAL.** The existing discovery and identity layers support detailed planning. Transactional allocation, clinical operating policy and reduced designs still need explicit agreement. No implementation has begun.
