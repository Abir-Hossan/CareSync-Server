# CareSync Server commit ledger

Phase 01 milestone assignments are provisional until the Phase 00 plan is recovered.

| ID | Planned change | Delivered | Commit SHA | Checks | Result |
|---|---|---|---|---|---|
| S01 | API scaffold | Express, liveness, configuration, CORS and shutdown | f859564dbef56d5348a921f3fcf944a4f2de8f49 | npm ci offline, typecheck, lint, build, HTTP tests and compiled smoke test | PASS locally |
| S02 | Verification record | Ledger and final whitespace cleanup | 10c4e85d9ce47834b8a175a1af6ef370d4d47ef6 | Git diff and milestone object check | PASS locally |
| S03 | Account foundation | MongoDB storage, sessions, recovery, permissions and tests | 58e9920de6cdb190ee542324e2f9eab23791cd34 | Static checks, build and 12 local tests passed | Live MongoDB blocked |
| S04 | Acceptance | Architecture, API, security and test guides | c7fd5e0a0cee7f105767d7fa87c7a3325a048872 | Documentation and Git checks | Phase 02 partial |
| S05 | Phase 02B | First-admin guard, live HTTP matrix and index assertions | d8a12fcdc353db3a2d20a9b324952860ddb8f5fd | 13 isolated passes, build and static checks passed | MongoDB blocked |
| S06 | Phase 02B evidence | Acceptance, security and database verification guides | b6416a79524652916aebe9b2588209c908bd9da8 | Evidence review | Partial |
| S07 | Phase 02B | Loopback HTTPS and cross-connection persistence and physical TTL tests | e6c5f80ddb4e4e379cfc2dd837eb1acb219fb02d | Local HTTPS, 13 isolated tests and build passed | MongoDB blocked |

See [Phase 02C](../PHASE_02C_IMPLEMENTATION_REPORT.md) for current results.

- S08 ba6b9e07fdbbd1323d4c096eed25840eb51ed788 verifies local persistence, guarded fixtures, recovery races and browser integration. Passed locally.
- S09 records Phase 02C evidence and remaining Atlas and publication limits. Resolve with git log -1 --format=%H --grep=S09:.

- S09 f07145b15544d53222012e7a65378a14fa560ae5.
- S10 9393c36e78523562ecb9763304e12f05c2b16073 adds isolated Atlas verification. Local regression passed. Atlas DNS blocked.
- S11 records scoped provisioning and retest evidence. Resolve with git log -1 --format=%H --grep=S11:.
