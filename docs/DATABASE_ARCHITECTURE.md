# MongoDB foundation

See src/database.ts, src/config.ts and src/models.ts. Use MONGODB_URI and MONGODB_DB_NAME from .env.example for local development. Supply credentials via secret injection in deployment. Grant access only to the selected database including index creation. Production requires TLS. The native driver uses majority writes, a pool of 20 and a five-second selection timeout. Ping and index setup precede listen. Initialization failure stops startup. Termination closes the listener and database client.

| Collection | Purpose and constraints |
|---|---|
| users | UUID, unique normalizedEmail, fullName, optional birth date, role, accountStatus, emailVerified, passwordHash, version, timestamps and optional lastLoginAt. Status and role/status indexes support review. Sparse unique resetHash and indexed resetExpires support recovery. |
| doctorProfiles | Unique userId links professional name, biography, optional specialization and verification status to a doctor. |
| clinics | UUID, name, description, status and timestamps. |
| clinicOperators | Unique userId and clinicId pair with clinic lookup index. Membership can span multiple clinics. |
| sessions | SHA-256 digest as primary key, indexed userId, version, createdAt and TTL on expiresAt. |

Strict application schemas validate writes. MongoDB foreign keys and collection validators are absent. Creation uses UUIDs except for sessions. Check existing data for duplicates before rollout. TTL cleanup is asynchronous, so authorization checks expiry independently. Reset data stays on the user for atomic consumption and password replacement. A ten-minute cleanup unsets expired fields. A TTL index here would delete accounts.

Index definitions are in code. Installation on a real server remains unverified.

## Phase 02B verification

No live server version or collection metadata could be obtained. The Node driver dependency is not the server version. A new partial unique users index on bootstrapAdmin applies only to true. It serializes concurrent first-admin inserts without imposing a role-wide unique constraint.

tests/mongo.integration.mjs now requests buildInfo, lists collections and compares actual index keys and options for all five collections, including unique, sparse, partial and TTL options. The checks run after inserts because clinics is lazily created. Test connection failed before these operations. A TTL definition alone would not establish physical deletion timing.

Use an isolated MongoDB service. Where Docker Engine is available, an example disposable setup in PowerShell is

    docker run --rm -d --name caresync-phase02b-test -p 127.0.0.1:27028:27017 mongo:8.0
    $env:TEST_MONGODB_URI='mongodb://127.0.0.1:27028'
    npm run test:mongo

Run the Client live suite in the same environment. Only stop the disposable container you created. No existing volumes are required. This example was not run here. Each live suite generates its own random test database and cleans up only that database. Do not set TEST_MONGODB_URI to a production service.

## Extended verification on 18 December 2026

The live test now opens a second MongoClient to read the same session and account. It verifies reset digest and expiry, checks removal of consumed fields, moves one existing test session expiry into the past, checks immediate authorization denial and waits up to 120 seconds for physical TTL removal. This requires an active TTL monitor. Connection failed before these checks. No server version or index metadata was obtained.
