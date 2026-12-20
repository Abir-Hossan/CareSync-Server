# HTTP contract

Base http://localhost:4000/api. Include the browser session cookie for protected calls. All writes require an allowed Origin, X-CareSync: 1 and Content-Type: application/json. Use UUID path parameters. Only the specialist list accepts query fields. See [permissions](RBAC_PERMISSION_MATRIX.md).

| Method and path | JSON fields | Successful response data |
|---|---|---|
| GET /specialists | optional search filters below | 200 public directory |
| GET /specialists/:id | doctor profile UUID | 200 public profile |
| GET /health | none | Separate success, message, timestamp envelope |
| POST /auth/register | fullName, email, password, optional role and nonfuture dateOfBirth YYYY-MM-DD | 201 public identity |
| POST /auth/login | email, password | 200 identity and Set-Cookie |
| POST /auth/logout | {} | 200 null |
| POST /auth/forgot-password | email | 202 null |
| POST /auth/reset-password | token, password | 200 null |
| GET /auth/me | none | 200 identity |
| PATCH /auth/me | fullName | 200 identity |
| PATCH /doctors/:id | biography, optional specialization | 200 doctor by user ID |
| PATCH /clinics/:id | description | 200 active clinic |
| GET /admin/applications | none | 200 oldest 100 pending identities |
| PATCH /admin/users/:id/status | accountStatus active, suspended or rejected | 200 identity |
| POST /admin/clinics | name, description | 201 clinic |
| POST /admin/clinics/:id/operators | userId | 200 null |

Identity fields are id, email, fullName, role, accountStatus and emailVerified. Registration accepts PATIENT (default), DOCTOR or CLINIC_OPERATOR.

Example request and expected response from the recovery contract

    POST /api/auth/forgot-password HTTP/1.1
    Host: localhost:4000
    Origin: http://localhost:3000
    Content-Type: application/json
    X-CareSync: 1

    {"email":"reader@example.org"}

    HTTP/1.1 202 Accepted
    Content-Type: application/json

    {"success":true,"data":null}

A validation failure returns HTTP 400 with {"success":false,"message":"Invalid request"}. Other responses include 401 for missing or invalid credentials, 403 for denied access, 404 for absent records, 409 for conflicts, 413 for oversized requests, 415 for incorrect media type, 429 for throttling and 500 for unexpected failures.

## Public specialist reads

No session required. The API returns the existing success/data envelope and no-store responses. The public routes share a per-process budget of 180 requests per source IP per 15 minutes. Consider shared proxies when sizing deployments. See [publication and rollout](PHASE_03.md).

List filters are single-valued. Omit unused parameters.

| Key | Contract |
| --- | --- |
| q | Literal case-insensitive substring of professional name, specialty, department or condition tag, up to 100 characters |
| department | Exact published department, 2–100 characters |
| location | Literal substring of active clinic name, city or address, up to 100 characters. Online also matches online mode |
| mode | online or in-person |
| min, max | Inclusive USD limits, up to six integer and two fractional digits. Missing fees never match a price filter |
| date | YYYY-MM-DD in UTC. Requires a future slot on that day in the selected mode |
| sort | relevance (name matches first), name, fee (ascending, unknown last), rating (descending). Ties use professionalName then profile UUID |
| page | Positive integer through 99999, default 1 |

List data includes items, total, page, pageSize (6) and up to 200 sorted published departments. Each item exposes the profile _id, professionalName, biography, optional specialization, department, title, photo and feeCents, modes, at most one matching upcoming slot, active clinics, rating (nullable) and reviewCount. Use the profile _id for detail, distinct from the user ID used by the protected doctor edit route. Detail additionally includes available registration, years, qualifications, conditions, future slots and published review excerpts. No booking, save or review write endpoint is provided.

Unknown or repeated parameters and invalid identifiers return 400. Missing and ineligible profiles both return 404. Throttled requests return 429. Existing CORS, error handling and protected route rules still apply. Editing a professional profile withdraws it from publication until reviewed.
