# CareSync Server

Express 5 and TypeScript. Phase 02 has passed isolated HTTP tests. Live MongoDB acceptance remains open.

Use Node 26.13.1 and npm 12.2.3 as tested. Run npm ci, copy .env.example to .env, start MongoDB, then npm run dev. For compiled startup run npm run build and node --env-file=.env dist/server.js. GET http://localhost:4000/api/health reports liveness only.

- [Storage and setup](docs/DATABASE_ARCHITECTURE.md)
- [Sessions and provisioning](docs/AUTHENTICATION_ARCHITECTURE.md)
- [Access matrix](docs/RBAC_PERMISSION_MATRIX.md)
- [API examples](docs/API_DOCUMENTATION.md)
- [Tests](docs/AUTHENTICATION_TEST_REPORT.md)
- [Security](docs/SECURITY_REVIEW.md)
- [Acceptance](docs/PHASE_02_ACCEPTANCE_REPORT.md)

## Local implementation update · 30 December 2026

Install with npm ci. Configure .env using .env.example. Set CLIENT_URL and ALLOWED_ORIGINS to matching origins and use an isolated MongoDB replica set for transaction workflows. Use npm run dev locally. Run npm run typecheck, npm run lint, npm test, npm run build and npm start for compiled verification. Live database suites require separately verified disposable test settings. No external credentials are bundled.

See docs/API_DOCUMENTATION.md for new dashboard and consultation endpoints. The optional ASSISTANT_ENDPOINT, ASSISTANT_MODEL and ASSISTANT_KEY settings must be all blank or all configured for an approved HTTPS chat-completions compatible endpoint. No assistant provider was contacted. Cookie sessions remain in use. JWT, Google, payment settlement and production verification are outstanding. Use synthetic data only.

## Local launch and initial onboarding (Windows, 31 December 2026)

Use separate PowerShell terminals from the CareSync project root. Do not replace an existing `.env` or use a production database. With the installed dependencies and bundled local MongoDB executable:

```powershell
Set-Location CareSync-Server
$env:MONGOD_PATH = (Get-ChildItem ..\mongo* -Recurse -Filter mongod.exe | Select-Object -First 1).FullName
npm.cmd run mongo:local
```

Wait for the replica-set ready message. This is a loopback-only, unauthenticated **development** database at port 27018; it persists in `.local-mongo/`. Keep the terminal open. In another terminal:

```powershell
Set-Location CareSync-Server
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd run build
npm.cmd start
```

Set a dedicated random `JWT_SECRET` privately in `.env` to retain sessions through restarts. Use the matching client origin `http://127.0.0.1:3000`. Verify `http://127.0.0.1:4000/api/health` before starting the client.

First admin: run `node --env-file=.env dist/bootstrap.js` with environment gate `CARESYNC_BOOTSTRAP=first-admin` and protected JSON stdin containing `email`, `fullName`, `password` (not command-line arguments or saved logs). Unset the gate after use. Register a doctor through the client, review credentials in the admin dashboard, activate the doctor, and create an active clinic with city, address and IANA time zone. Clinic operator registration/activation and assignment use the existing admin workflow.

Doctor directory publication is deliberately steward-controlled, not a self-service endpoint. The trusted operator runs the following from the Server directory against the intended local database after building:

```powershell
$env:CARESYNC_PUBLICATION='trusted-steward'
@{email='doctor@example.test'} | ConvertTo-Json -Compress | node --env-file=.env dist/publish.js inspect
# Review the returned professional details, active venues and existing listing.
# Prepare $review with profileId, expectedUpdatedAt (returned updatedAt),
# department, feeCents (integer), clinicIds (array), reviewed=$true.
$review | ConvertTo-Json -Compress | node --env-file=.env dist/publish.js publish
Remove-Item Env:CARESYNC_PUBLICATION
```

Only submit a reviewed listing; stale timestamps, inactive doctors and invalid venues fail closed. The approved doctor can then schedule slots; patients can book in-person and cancel. Optional external providers remain disabled with blank credentials. For tests use `node tests/isolated-run.mjs tests/appointments.live.mjs tests/mongo.integration.mjs tests/auth.live.mjs tests/directory.live.mjs tests/onboarding.live.mjs` with `MONGOD_PATH` set; this creates a separate disposable local replica set, not the persistent development database.

## Service capability and directory consistency update (31 December 2026)

`GET /api/capabilities` returns only four booleans (`google`, `recovery`, `assistant`, `payments`) indicating configured availability. No credential fields or live-provider success claims are returned. Unconfigured recovery returns 503 instead of accepting a request that cannot be delivered. Public specialist `publishedTotal` and department choices are scoped to the requested consultation mode; the filtered `total` remains separate. Admin department totals exclude suspended or non-doctor accounts. Doctor and clinic-operator analytics expose the caller's own associated clinic names and statuses, with financial activity still scoped by existing authorization rules. All fee amounts retain USD cents.

For a production-mode smoke check when the usual local ports are occupied, use the existing `tests/isolated-run.mjs` to provision its own disposable replica set. Build the Client with `NEXT_PUBLIC_API_URL=http://127.0.0.1:4400/api`, then from Server set `$env:CARESYNC_SMOKE_ISOLATED='1'` and run `node tests/isolated-run.mjs tests/local-startup.mjs`. This uses ports 4400 and 3355, a unique database, and does not stop existing development services. Unset `CARESYNC_SMOKE_ISOLATED` and restore the usual Client API URL/rebuild afterward. The normal `node tests/local-startup.mjs` checks the documented local helper and default ports instead.

## Clinic operator maintenance

The existing `PATCH /api/clinics/:id` action is accessible from the assigned-clinic section of the operator dashboard. It accepts only the public description (up to 1000 characters), requires an active account and an assigned active clinic (or admin access), and does not edit clinic identity, status, booking data or other operator assignments. Department names are steward-reviewed listing metadata, not a separate department CRUD model.

## Staging remediation — deployment settings (approval required)

Runtime baseline for this branch: Node **24.24.0**, npm **11.21.3**, Node 24.x engines. Older runtime directions above are historical; use the approved Node 24 line for staging. Render build: `npm ci --include=dev && npm run build`; start: `npm start`. The readiness probe is `GET /api/ready` (bounded MongoDB ping); `/api/health` is process liveness only.

Public-hosted startup requires `NODE_ENV=production` plus `DEPLOYMENT_ENV=staging` or `production`. Staging requires `PASSWORD_RECOVERY_MODE=disabled`, no reset webhook settings, exact `CLIENT_URL` and sole `ALLOWED_ORIGINS` of `https://app-staging.abirhossan.com`. If provided, `PUBLIC_API_ORIGIN` must be `https://api-staging.abirhossan.com`. Production instead requires `PASSWORD_RECOVERY_MODE=enabled` and real HTTPS delivery settings. Never use a fake webhook for staging. Both recovery endpoints return generic 503 in disabled mode and capability is false.

The approved proposed staging namespace and dedicated user are both `caresync_staging`. Set `MONGODB_DB_NAME` accordingly; `MONGODB_URI` must be an Atlas SRV URI selecting the exact namespace, dedicated username, TLS and explicit `authSource=admin`. Before any index creation, startup verifies writable replica-set or mongos topology with session support and the authenticated user has **exactly** the built-in readWrite role on that namespace (no broad roles). Reserve a new empty staging namespace and verify permissions with the owner before starting. No existing data migration. The hard-coded names are isolation gates; changes require review, not environment bypass. Never log URI, credentials or role responses.

Required environment names: NODE_ENV, DEPLOYMENT_ENV, PASSWORD_RECOVERY_MODE, PORT, LOG_LEVEL, ALLOWED_ORIGINS, CLIENT_URL, MONGODB_URI, MONGODB_DB_NAME, BODY_LIMIT_BYTES, SESSION_TTL_SECONDS, PASSWORD_RESET_TTL, JWT_SECRET. Production additionally requires RESET_WEBHOOK_URL and RESET_WEBHOOK_KEY. Do not set those two in staging. Optional PUBLIC_API_ORIGIN; leave all external provider credentials unset until authorized.

`RENDER_TRUSTED_PROXY_IPS` is optional until actual ingress has been verified. It accepts at most 16 exact, comma-separated ingress addresses, not CIDRs or blanket trust. Leave empty to ignore forwarding headers (shared proxy quota possible); before hosted authentication acceptance verify Render's immediate ingress addresses, trustworthy right-to-left header chain and no untrusted bypass. Trust is bounded to three verified hops, and stops at the first untrusted address. Do not use Render **outbound** ranges as ingress trust. Never accept client-provided forwarding headers blindly. One instance uses in-memory rate limits; free service sleep interrupts scheduled work.

Run `npm test`, lint, typecheck, build and `npm audit` in isolated scratch; no Atlas test script is permitted against staging. `tests/staging.mjs` checks config/ordering using inert URI and fake connection, in-memory session/revocation, readiness, host binding and spoof-resistant quotas. Actual Atlas, Render proxy, public certificates and DNS require separate owner-approved acceptance. This branch is not deployment authorization.
