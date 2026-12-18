# CareSync Server

Phase 01 foundation for specialist care and telehealth. No patient data or booking workflows are implemented.

## Run locally

Use Node 26.13.1 and npm 12.2.3 (tested on Windows). From this repository run `npm ci`. Copy `.env.example` to `.env`. Run `npm run dev`. Run curl http://localhost:4000/api/health. A 200 JSON response contains success, message and a current UTC timestamp. No database is needed.

Run `npm run typecheck`, `npm run lint`, `npm run build` and `npm test` in that order.  Start the compiled application with `npm start`.

## Architecture and configuration

src/config.ts validates the environment. src/app.ts assembles Express, Helmet, CORS and JSON parsing, then liveness, 404 and error handling. src/server.ts starts the listener and drains connections on SIGINT or SIGTERM. tests/api.mjs exercises a temporary HTTP listener.

PORT is 1–65535. NODE_ENV accepts development, test or production. Set CLIENT_URL to the browser origin and include it in comma-separated ALLOWED_ORIGINS without trailing slashes. In production use only approved HTTPS origins and remove local entries. Browser credentials are off. Requests without Origin remain possible. CORS provides no authentication. LOG_LEVEL accepts info or error. BODY_LIMIT_BYTES caps JSON at up to 10 MiB. MONGODB_URI is optional and unused until the approved database approach is confirmed. No readiness endpoint yet.

Theme and PNG assets belong to the client. This service returns JSON only.

## Release limitations

The Phase 00 audit, integration handoff and original brief were unavailable. Reconcile these before starting Phase 02. The offline cache supplied deprecated ESLint 9.39.5. Upgrade and audit dependencies with registry access before deployment. Only Windows x64 was tested.

