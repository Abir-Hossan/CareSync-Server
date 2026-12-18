# Phase 02 security review

- src/auth.ts uses native Argon2id with salted hashes and timing-safe comparison. See [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- src/routes.ts enforces an exact origin allowlist, JSON and a custom header on mutations. Credentialed CORS requires explicit trusted origins. Deploy the browser and API on the same site over HTTPS. Keep CLIENT_URL in ALLOWED_ORIGINS and do not trust user-controlled subdomains. See [OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
- Recovery uses a random, expiring, single-use secret. Restrict the webhook to a trusted provider, redact payloads, rotate the key and verify actual delivery before release. Generic responses alone do not prove equal timing. See [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).
- Helmet, strict schemas, no-store responses, limited identity fields, bounded JSON and generic internal errors reduce exposure. Avoid logging bodies, cookies or links at proxies.
- Per IP per 15 minutes the process permits 12 registrations, 10 logins, 5 forgot requests and 10 reset submissions. Plan shared counters and validate proxy addressing before scaling. Duplicate registration can disclose account existence via 409.

## Open risks

No live MongoDB verification, deployment TLS check, production mail test, external security review or fresh dependency audit. Email ownership, MFA, external identity providers and automated license checks remain outside this implementation. Do not treat local tests as clearance to handle clinical data.
