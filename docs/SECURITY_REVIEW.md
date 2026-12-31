# Phase 02 security review

- src/auth.ts uses native Argon2id with salted hashes and timing-safe comparison. See [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- src/routes.ts enforces an exact origin allowlist, JSON and a custom header on mutations. Credentialed CORS requires explicit trusted origins. Deploy the browser and API on the same site over HTTPS. Keep CLIENT_URL in ALLOWED_ORIGINS and do not trust user-controlled subdomains. See [OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
- Recovery uses a random, expiring, single-use secret. Restrict the webhook to a trusted provider, redact payloads, rotate the key and verify actual delivery before release. Generic responses alone do not prove equal timing. See [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).
- Helmet, strict schemas, no-store responses, limited identity fields, bounded JSON and generic internal errors reduce exposure. Avoid logging bodies, cookies or links at proxies.
- Per IP per 15 minutes the process permits 12 registrations, 10 logins, 5 forgot requests and 10 reset submissions. Plan shared counters and validate proxy addressing before scaling. Duplicate registration can disclose account existence via 409.

## Open risks

No live MongoDB verification, deployment TLS check, production mail test, external security review or fresh dependency audit. Email ownership, MFA, external identity providers and automated license checks remain outside this implementation. Do not treat local tests as clearance to handle clinical data.

## Phase 02B verification

The prior CLI could create more administrators when supplied different emails. S05 requires explicit process opt-in, checks existing administrators and adds a partial unique bootstrap marker for races. Two concurrent attempts plus a later retry produced one administrator in isolated tests. MongoDB enforcement and compiled deployment remain unverified.

Isolated HTTP assertions covered response redaction, invalid credentials, strict fields, login throttling, origin and custom headers, production cookie attributes, invalid TLS options, reset hashing, single use and session revocation. The test sink verified local provider transport only. No external provider credentials were configured. HTTPS termination, proxy behavior, delivery and production settings remain unverified. No production readiness claim.

## Extended verification on 18 December 2026

PowerShell 7 tests/https.ps1 generated an ephemeral loopback certificate and piped it directly to tests/https.mjs. The Node HTTPS client trusted only the supplied test certificate for this request chain and verified the loopback address. No machine trust changes were made. Production-mode Express returned HSTS, host-only Secure, SameSite=Lax and HttpOnly cookies, accepted the session and rejected replay after logout. The harness supplies TLS directly and uses isolated storage. The deployed proxy, public certificate, production secrets, SMTP or webhook delivery and MongoDB TLS remain unverified.
