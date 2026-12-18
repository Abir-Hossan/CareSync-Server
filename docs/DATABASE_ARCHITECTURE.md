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
