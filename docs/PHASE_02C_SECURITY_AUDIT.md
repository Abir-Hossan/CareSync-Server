# Phase 02C security audit

## Final network diagnostics, 18 December 2026

No Git proxy setting or proxy environment variable was detected. Windows CIM inspection was denied and the firewall CLI was unavailable. Host firewall policy and alternate interfaces therefore remain undetermined. No network settings were changed. Server .env was ignored and untracked. No credentials were printed or rotated. Registry DNS failed, so no dependency audit was repeated.

## Latest recovery status, 18 December 2026

New authorization superseded the initial read-only inspection. Separate random development and test credentials were generated locally and retained in the Git-ignored Server environment file. Clipboard cleared after transfer. No secrets were staged. The Atlas runner reads test settings within the fixture and omits database credentials from its spawned test environment. TLS was enabled in both client configurations. No remote handshake occurred.

The pre-existing shared all-IP entry still includes the browser address. The shell could not establish its outbound IP. Adding a narrower entry would not limit the existing rule. No rules were changed because other users may depend on them. Verify client egress and review dependencies before narrowing access. Real email, proxy, deployed TLS and registry audits are still open.

## Earlier verification record

The live HTTP matrix exercised anonymous callers and all four roles across eight protected operations. Active account enforcement, owner-only doctor updates, assigned clinic access, administrator checks, status invalidation and strict rejection of injected identity and verification fields passed. The 14 isolated tests and 12 local live-suite cases passed. See [database controls](PHASE_02C_DATABASE_VERIFICATION_REPORT.md).

The existing Argon2id implementation uses 19,456 KiB, two passes, one lane, a 16-byte random salt and a 32-byte tag. Login checks, generic failure responses, token digest storage, reset expiration and revocation passed. Response checks exclude tested sensitive fields. Origin, JSON and custom header checks, credentialed preflight and login throttling passed. Local HTTPS with an ephemeral trusted certificate confirmed HSTS, host-only Secure, HttpOnly, SameSite=Lax cookies and logout replay rejection. Production-mode configuration rejects insecure MongoDB TLS options. Local database tests used loopback without TLS.

## Open risks

- Registration 409 may disclose an existing account. Changing this requires coordinated registration messaging and an email ownership workflow. Per-process limits need a shared store and verified proxy addressing for multi-instance deployments.
- Local delivery callback and transport sink passed. No external delivery, public HTTPS, deployed proxy, provider credentials or Atlas TLS was verified.
- Historical diff scans for GitHub token prefixes, credential-bearing MongoDB URIs and private key headers returned no matches in the inspected histories. This limited scan cannot establish absence of all secrets.
- Both dependency audits exited 1 because registry.npmjs.org failed DNS resolution. Rerun before release.
- The existing shared Atlas all-IP rule warrants a separate owner review. It was left untouched. Do not use that shared deployment for testing until access has been scoped.

See [changes, SHAs and verification](PHASE_02C_IMPLEMENTATION_REPORT.md) and [GitHub status](PHASE_02C_GITHUB_PUBLICATION_REPORT.md). No production readiness claim.
