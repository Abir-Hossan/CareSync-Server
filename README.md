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
