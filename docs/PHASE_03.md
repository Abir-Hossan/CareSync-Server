# Phase 03 • Public specialist discovery

The owner's Phase 03 authorization supersedes the earlier scope proposal. The directory (Figma 7:4134) and detail (7:4669) are anonymous reads for every role. Search by name, specialty, condition, location or clinic, combine department, mode, fee and day filters, sort, paginate six at a time and return from detail with filters intact. Detail includes professional history, clinic affiliations, fees, future availability and published reviews. Missing data must remain visibly unavailable. Saving, booking, review submission and schedule management are outside this release. No new protected action is introduced.

## Data review before implementation

Existing doctorProfiles has a unique userId, UUID primary key, professionalName, biography, optional specialization and verificationStatus. Users provide role and accountStatus. Clinics have names, descriptions and status. clinicOperators represents staff permissions and cannot establish doctor affiliation. Keep these indexes and records. Add a publication and verification index. Use existing primary keys for joins. Only explicitly published, verified profiles joined to active doctor accounts are eligible. Join only active clinics. No patient or account fields are public.

Plan optional listing data on doctorProfiles with a separate published flag, department, title, local image filename, condition tags, experience, professional registration, qualifications, integer USD cents, clinic IDs, supported modes, dated UTC slots and a bounded curated set of anonymized review excerpts with score, date and publication status. Derive ratings from published entries only. Add optional public city and address to clinics. No duplicate clinic name, account status or aggregate rating. Public endpoints never accept writes. Profile edits must withdraw approval for public display until reviewed again.

## Rollout

No destructive migration. Legacy rows remain intact and private. A trusted data steward must verify professional details, permission to display portraits, clinic references, schedules and redaction of reviews. Validate with the exported schemas before setting published true in the same write. Use a conditional update matching the reviewed profile revision. Never copy design examples into live records. Omit unsupported fields. Remove publication to withdraw a listing. Use a separate reviewed workflow if full review histories or booking inventory are needed in future.

## Acceptance

Check the list and direct links against the same eligibility policy including after suspension. Verify field allowlists, input bounds, deterministic results, stale slot exclusion, inactive clinics, empty reviews, malformed identifiers and unchanged protected routes. Exercise keyboard navigation, mobile and desktop layouts, loading, failures and empty results. Test with an isolated database only.

## Implementation and verification

The read contract is in API_DOCUMENTATION.md. The pipeline joins accounts before counting, sorting or paging. It projects clinic contact fields only for active clinics and maps public reviews to text, score and date. The rating is the arithmetic mean of the bounded published set, not a lifetime statistic. Each slot is an absolute BSON date and mode. The directory and detail pages filter out past slots when fetched. No inventory is reserved.

Use src/models.ts as the validation contract. Professional edits clear published without removing curated data. A steward must review again before republishing. Photo names must reference approved local PNG files. Never use real patient identifiers or private clinical details in published excerpts. No automatic backfill or public publishing endpoint was added. Existing records require an explicit publication decision.

On the isolated Phase 03 run, npm test passed 16 cases and npm run test:mongo passed 13, including inactive accounts, publication gates, protected edits, escaped searches, combined filters, UTC slots, pagination and review visibility. TypeScript, lint, build, loopback HTTPS and npm audit passed. The new integration case is included in test:atlas for a future authorized run. The prior 12 Windows Atlas cases cover Phase 02C only. Cloud TCP is still blocked.

Operational checks before rollout include measuring substring search and facet cost on real volumes and sizing throttling for shared server-rendering egress. The list uses a four-second query budget. Deploy behind infrastructure that excludes condition and location queries from access logs.
