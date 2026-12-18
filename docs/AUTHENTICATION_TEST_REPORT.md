# Verification on 18 December 2026

Windows, Node 26.13.1 and npm 12.2.3. Install dependencies with npm ci in both sibling repositories. Run npm run typecheck, npm run lint, npm run build and npm test in each.

| Check | Observed result |
|---|---|
| TypeScript, ESLint and production build | Passed in both repositories |
| Server npm test | 12 passed, 0 failed. tests/api.mjs and tests/auth.mjs exercise HTTP, validation, cookies, credentials, reset replay, expiration, account states, role and resource restrictions, local provider transport and failure handling |
| Server npm run test:mongo | Failed with “Isolated MongoDB unavailable” before persistence assertions. Local 127.0.0.1:27017 refused connections |
| Compiled server with .env.example | Reported Database initialization failed (503) and did not serve traffic |
| Client npm test | Three groups passed covering assets, browser and theme behavior |
| Client npm run test:identity | One Chromium integration suite passed. Registration, login, reload, protection, logout and recovery with real Next and Express. No axe violations or horizontal overflow on login and registration at 360, 390, 768, 1024, 1280 and 1440 in both themes |

The HTTP and browser suites inject tests/store.mjs and controlled recovery delivery. They do not verify durable writes. Run npm run test:mongo with TEST_MONGODB_URI pointing to an isolated MongoDB instance that permits creating and dropping a random caresync_test_ database. Never use production. Verify index creation, uniqueness, recovery races and expiration there before acceptance.

Build Client with NEXT_PUBLIC_API_URL=http://localhost:4000/api, install Chromium with npx playwright install chromium and leave ports 3341, 3342, 3345 and 4000 free. CAPTURE=1 refreshes browser evidence in Client docs/phase-02. Automated checks do not establish screen-reader usability or native design fidelity.

## Phase 02B verification

18 December 2026. These results supersede the original counts.

| Run | Result |
|---|---|
| Server typecheck, lint, build | Passed |
| Server npm test | 13 passed including concurrent first administrator creation and four-role matrix |
| Server npm run test:mongo | 11 cases, 10 failed with Isolated MongoDB unavailable. Only the independent environment/schema case passed |
| Client typecheck, lint, build | Passed |
| Client npm test | 3 passed, 15 PNGs checked |
| Client npm run test:identity | Passed against Express with isolated storage. Includes credentialed PATCH from the browser, reload, logout, reset and new password login. 24 accessibility and layout combinations passed |
| Client npm run test:identity:mongo | Failed at connection setup before browser launch |

The two live commands never substitute the in-memory store. Use TEST_MONGODB_URI on an isolated database server as described in DATABASE_ARCHITECTURE.md. Test delivery uses a controlled callback in both browser modes. No real email was sent.

## Extended verification on 18 December 2026

From Server in PowerShell 7 run ./tests/https.ps1. Local HTTPS passed with production cookie options and an isolated store. TypeScript, lint, build and all 13 isolated Server cases passed on rerun. node --test tests/mongo.integration.mjs failed at connection setup (Isolated MongoDB unavailable). No live assertion passed. The prior browser results remain unchanged.
