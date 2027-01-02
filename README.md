# CareSync Server

Express 5 and TypeScript. Phase 02 has passed isolated HTTP tests. Live MongoDB acceptance remains open.

Use Node 26.15.1 and npm 12.2.3 for staging (older verification used Node 26). Run npm ci, copy .env.example to .env, start MongoDB, then npm run dev. For compiled startup run npm run build and node --env-file=.env dist/server.js. GET http://localhost:4000/api/health reports liveness only.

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

## Same-origin staging and optional providers

Use Node 26.15.1 / npm 12.2.3. Keep NODE_ENV=production, DEPLOYMENT_ENV=staging and PASSWORD_RECOVERY_MODE=disabled. Leave reset webhook settings unset. Set CARESYNC_STAGING_ORIGIN, CLIENT_URL and the sole ALLOWED_ORIGINS to the same owner-approved canonical HTTPS Vercel-assigned hostname. PUBLIC_API_ORIGIN defaults to that canonical staging origin; if explicitly set, it must match exactly. CARESYNC_PROXY_SECRET must be a distinct strong random secret shared only with the Vercel server runtime, never the browser. Leave RENDER_TRUSTED_PROXY_IPS unset in staging.

Optional staging providers are disabled by default and require both an explicit flag and a complete credential set:
- Google OAuth: CARESYNC_STAGING_GOOGLE_ENABLED=true, GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Register `https://caresync-staging-client.vercel.app/api/auth/google/callback` as the exact Google redirect URI when that is the approved canonical hostname.
- SSLCommerz sandbox: CARESYNC_STAGING_PAYMENTS_ENABLED=true, SSL_STORE_ID, SSL_STORE_PASSWORD and SSL_GATEWAY_MODE=sandbox. Staging rejects live gateway mode and uses only the SSLCommerz sandbox host. The IPN endpoint and browser callbacks both reconcile against the provider validation API. Live settlement requires a separate production deployment with SSL_GATEWAY_MODE=live and an approved merchant account; do not use live credentials in staging.
- AI department suggestions: CARESYNC_STAGING_ASSISTANT_ENABLED=true, ASSISTANT_ENDPOINT, ASSISTANT_KEY and ASSISTANT_MODEL. The endpoint must be HTTPS and OpenAI-compatible. The feature remains unavailable until the public directory has at least one published department.

A flag without its complete credentials, credentials without the corresponding flag, or any staging provider flag outside staging fails configuration validation. Do not enable IMGBB in staging. Never commit provider credentials to Git.

Staging uses a conservative shared per-route throttle instead of accepting spoofable IP headers. The HMAC gate binds method, raw path/query, timestamp, nonce, body digest and forwarded auth/CSRF headers; bounded replay cache is per process. Single-instance staging only; restart/scale replay limits and acceptable shared quota remain operational gates. Direct GET/HEAD /api/health and /api/ready are deliberately exempt; other endpoints require valid proof. Browser origin and CSRF checks remain mandatory.

Database namespace, dedicated authenticated user, exact readWrite-only role, startup topology checks before indexes and bounded readiness remain as in Phase 2. Set MONGODB_DB_NAME=caresync_staging with an approved staging-only URI and dedicated user. No data migrations. Explicit 0.0.0.0 production listener; Render probe /api/ready. Never run persistent MongoDB or provider scripts during local testing. Actual ingress, Atlas authorization and transaction acceptance remain unverified.
