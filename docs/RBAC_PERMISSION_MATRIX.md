# Route permissions

Enforced by src/access.ts and src/routes.ts. All authenticated columns require active accounts and current sessions.

| Operation | Guest | PATIENT | DOCTOR | CLINIC_OPERATOR | ADMIN |
|---|---|---|---|---|---|
| Register, login, logout, recovery, health | Yes | Yes | Yes | Yes | Yes |
| Read identity or change name | No | Self | Self | Self | Self |
| Edit doctor biography and specialization | No | No | Own | No | Any |
| Edit clinic description | No | No | No | Assigned | Any |
| List applications, review non-admin accounts | No | No | No | No | Yes |
| Create clinics and assign operators | No | No | No | No | Yes |

Public registration excludes ADMIN. No profile edit accepts role, account status, membership or verification. Screen visibility is never an authorization check.
