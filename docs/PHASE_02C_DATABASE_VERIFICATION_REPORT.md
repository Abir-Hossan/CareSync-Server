# Phase 02C database verification

## Final network diagnostics, 18 December 2026

Node 26.13.1 uses mongodb 6.20.0 directly, without Mongoose. The resolver exposed to Node is 127.0.0.1. For the configured Cluster0 host, Windows nslookup -debug -q=SRV returned no response, Resolve-DnsName was denied, and dns.promises.resolveSrv failed with ECONNREFUSED (querySrv). npm run test:atlas exited 1 before authentication. The development and test database paths remain caresync and caresync_test respectively. No Atlas tests reached data operations. The official [standard connection option](https://www.mongodb.com/docs/atlas/troubleshoot-connection/) still requires node hostname resolution, which this environment cannot provide. No URI, TLS or credentials changed.

## Latest recovery status, 18 December 2026

Chrome reconfirmed Project 0 / Cluster0 active, free, MongoDB 8.0.40. The owner subsequently authorized configuration. Two existing users were retained. Two new SCRAM entries were visible after submission, each scoped to one cluster. The grants submitted were readWrite for caresync_dev_app on caresync and readWrite for caresync_test_runner on caresync_test. No cross-database role was selected.

Node selected each intended database with TLS enabled. Both returned querySrv ECONNREFUSED before authentication. Atlas test:mongo exited 1 (two configuration tests passed, ten connection failures). Atlas test:identity:mongo exited 1 before browser launch. No Atlas data operations were verified. Run npm run test:atlas from Server after restoring DNS. It preflights the dedicated test configuration, then runs the Server and sibling Client live suites sequentially. The prior local results below were reconfirmed.

## Earlier verification record

## Environment and isolation

Chrome showed Project 0, Cluster0, ACTIVE, FREE, AWS, MongoDB 8.0.40. No dedicated CareSync principal was evident. An existing all-IP rule was observed. The owner selected read-only inspection. No account, IP rule, cluster or credentials were created or changed. No Atlas database handshake was attempted.

The official Windows Community Server 9.0.9 archive matched the vendor SHA-256 CA8FC7941378A7A18AEFFCDF02761B13DA0D5AFFC87972354E42FCDB4463EFB8. The test process bound only to loopback. A fresh local data directory was used, with the TTL monitor set to two seconds for this test. No production data or network service installation was involved.

Run tests/local-mongo.ps1 -MongoD <absolute-path-to-mongod.exe> from PowerShell 7 with a built sibling Client, both dependency sets and Playwright Chromium installed. The runner provides TEST_MONGODB_URI only to the test process tree and restores its prior value. It stops its own temporary process. Local temporary files remain on disk. A standalone live command requires the variable in the environment. Use a dedicated test instance only.

Tests require the exact caresync_test database, reject production mode, identical configured application URIs, disallowed hosts and unsupported query options, and refuse occupied databases. Only the five freshly created collections are eligible for cleanup after a UUID check. No dropDatabase calls remain in the live suites. Keep concurrent external writers away from this dedicated namespace. The application rejects the reserved database name outside test mode.

## Database evidence

The live runner read buildInfo, listCollections and index metadata. Each collection had its primary _id index. The following additional indexes were observed.

| Collection | Secondary indexes |
|---|---|
| users | unique normalizedEmail, role + accountStatus, accountStatus, sparse unique resetHash, resetExpires, partial unique bootstrapAdmin |
| doctorProfiles | unique userId |
| clinics | none |
| clinicOperators | unique userId + clinicId, clinicId |
| sessions | userId, expiresAt with expireAfterSeconds 0 |

One normalized registration succeeded and one duplicate conflicted. A second client read the persisted user and session. Authorization rejected an expired session immediately and the MongoDB TTL monitor physically removed it. Two recovery requests left one current digest. The stale grant failed. Concurrent consumption of the active grant produced one success and one rejection, cleared recovery fields and revoked earlier sessions. CLI bootstrap succeeded once and failed on repetition. Concurrent service calls produced only one administrator. A second fixture rejected the occupied test database.

Local Server suite 12/12, live browser 1/1. The first separate-shell test timed out. The same-shell runner passed twice across the initial and final runs. These results do not establish Atlas permissions, TLS or failover. See [implementation and commits](PHASE_02C_IMPLEMENTATION_REPORT.md) and [publication status](PHASE_02C_GITHUB_PUBLICATION_REPORT.md).

The network handoff rerun of npm run test:atlas exited 1 during SRV preflight. TLS handshake, authentication and Atlas database assertions were not reached. No provisioning or credential changes.
