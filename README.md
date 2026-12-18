# CareSync Server

Express 5 and TypeScript. Phase 02 has passed isolated HTTP tests. Live MongoDB acceptance remains open.

Use Node 26.13.1 and npm 12.2.3 as tested. Run npm ci, copy .env.example to .env, start MongoDB, then npm run dev. For compiled startup run npm run build and node --env-file=.env dist/server.js. GET http://localhost:4000/api/health reports liveness only.

- [Storage and setup](docs/DATABASE_ARCHITECTURE.md)
- [Sessions and provisioning](docs/AUTHENTICATION_ARCHITECTURE.md)
- [Access matrix](docs/RBAC_PERMISSION_MATRIX.md)
- [API examples](docs/API_DOCUMENTATION.md)
- [Tests](docs/AUTHENTICATION_TEST_REPORT.md)
- [Security](docs/SECURITY_REVIEW.md)
- [Acceptance](docs/PHASE_02_ACCEPTANCE_REPORT.md)
