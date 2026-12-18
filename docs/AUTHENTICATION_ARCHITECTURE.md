# Identity lifecycle

See src/auth.ts, access.ts, bootstrap.ts and provision.ts. Registration trims names, lowercases trimmed email and rejects extra keys. Use 15–128 characters including uppercase and lowercase ASCII letters. The stricter policy supersedes the design hint. Registration does not log users in. Patients start active. Professional applicants start pending. Email ownership is unverified.

Login checks an Argon2id digest with a random 16-byte salt, 19,456 KiB memory, two passes, parallelism one and a 32-byte output. Unknown users also incur hash work. Successful login updates lastLoginAt and issues a random 32-byte opaque credential. The client uses credentials included and stores no bearer token. HttpOnly, SameSite=Lax, Path=/ cookies use caresync locally and Secure __Host-caresync in production. SESSION_TTL_SECONDS defaults to 28800. Each protected request checks the stored digest, expiry, account status and version. Logout removes that session and expires the cookie.

Forgot-password returns a generic acknowledgement. The delivery adapter posts JSON containing email and link to RESET_WEBHOOK_URL with a bearer RESET_WEBHOOK_KEY of at least 32 characters. Configure both for production over HTTPS. Link format is CLIENT_URL/reset#token=... and the client clears the fragment. Only the current digest can be consumed on an active account before PASSWORD_RESET_TTL (900 seconds by default). A conditional update replaces the password, clears recovery and increments version, invalidating prior sessions. No provider means no local mail. Delivery lacks retries.

## Provisioning

After build, a trusted database operator can run node --env-file=.env dist/bootstrap.js with one JSON object containing fullName, email and password piped to stdin from a secret manager. Keep credentials out of command arguments and history. No admin was seeded. Protect shell and database access.

An administrator reviews pending applications and checks professional credentials externally before activation. Doctor activation first upserts a verified profile then updates account status against the current version. These writes are separate. Reconcile an orphaned profile after interruption and always check active status. Status changes revoke sessions and recovery. Activate operators before assigning them to active clinics. No general clinic access follows from approval.
