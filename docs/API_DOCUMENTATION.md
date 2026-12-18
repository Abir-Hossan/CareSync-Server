# HTTP contract

Base http://localhost:4000/api. Include the browser session cookie for protected calls. All writes require an allowed Origin, X-CareSync: 1 and Content-Type: application/json. Use UUID path parameters and no query fields. See [permissions](RBAC_PERMISSION_MATRIX.md).

| Method and path | JSON fields | Successful response data |
|---|---|---|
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
