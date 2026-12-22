# Slotwise Backend (NestJS)

Phase 1 backend foundation for the Slotwise appointment platform: identity and tenancy, business configuration (branches, services, staff, schedules, resources), and the availability engine.

This folder is separate from the existing apps in `../frontend`, `../backend`, `../database`, and `../prototype`. Those folders are not part of this service and were not changed.

## Stack

- NestJS 12 (ESM), TypeScript 6 strict mode
- PostgreSQL 14+ with Prisma ORM 7 (`pg` driver adapter)
- REST API under `/api/v1`
- JWT access tokens + rotating refresh tokens (httpOnly cookie)
- Argon2id password hashing
- Swagger UI at `/api/docs`
- Jest + Supertest end-to-end tests against a real PostgreSQL test database

## Requirements

- Node.js **24.9 or newer** (NestJS 12 and Jest ESM need it)
- PostgreSQL running locally or reachable over the network
- An empty PostgreSQL database for development, and a separate one for tests

## Quick start

```bash
cd backend
npm install
cp .env.example .env
# Edit .env: set DATABASE_URL, JWT_ACCESS_SECRET, and other values.
npm run prisma:generate
npm run db:migrate          # development: creates/applies migrations
npm run db:seed             # categories, plus an optional demo owner
npm run start:dev           # http://127.0.0.1:3001/api/v1
```

Useful URLs:

- Health: `http://127.0.0.1:3001/api/v1/health/live` and `/api/v1/health/ready`
- Swagger UI: `http://127.0.0.1:3001/api/docs` (disabled by default in production)

Create the PostgreSQL role and databases (example, run as a PostgreSQL admin):

```sql
CREATE ROLE slotwise WITH LOGIN PASSWORD 'replace-me';
CREATE DATABASE slotwise_dev OWNER slotwise;
CREATE DATABASE slotwise_test OWNER slotwise;
```

`DATABASE_URL` example:

```env
DATABASE_URL=postgresql://slotwise:replace-me@127.0.0.1:5432/slotwise_dev?schema=public
```

## Environment variables

This stage adds **no new environment variables**. It uses the same variables as stage 1.

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | No | `development` | `development`, `test`, or `production` |
| `PORT` | No | `3001` | API port |
| `LOG_LEVEL` | No | `info` | `silent`, `fatal`, `error`, `warn`, `info`, `debug`, `trace` |
| `DATABASE_URL` | Yes | — | PostgreSQL connection string |
| `CORS_ORIGINS` | Production | `http://localhost:4200` | Comma-separated allowed browser origins |
| `JWT_ACCESS_SECRET` | Yes | — | At least 32 characters. Use a long random value. |
| `JWT_ACCESS_TTL_SECONDS` | No | `900` | Access token lifetime, 60–3600 seconds |
| `REFRESH_TOKEN_TTL_DAYS` | No | `30` | Refresh session lifetime, 1–365 days |
| `COOKIE_SECURE` | No | `true` in production | Set `false` for local http development |
| `COOKIE_DOMAIN` | No | — | Optional cookie domain; blank means host-only |
| `PASSWORD_RESET_TTL_MINUTES` | No | `30` | Reset link lifetime |
| `EMAIL_VERIFICATION_TTL_HOURS` | No | `24` | Verification link lifetime |
| `ARGON2_MEMORY_COST` | No | `19456` | KiB. OWASP baseline |
| `ARGON2_TIME_COST` | No | `2` | Iterations |
| `ARGON2_PARALLELISM` | No | `1` | Lanes |
| `FRONTEND_URL` | No | `http://localhost:4200` | Base URL used in email links |
| `RESEND_API_KEY` | No | — | Enables real email delivery through Resend |
| `MAIL_FROM` | With `RESEND_API_KEY` | — | Verified sender, for example `Slotwise <no-reply@example.com>` |
| `SWAGGER_ENABLED` | No | `true` outside production | Enables `/api/docs` |
| `SEED_OWNER_EMAIL` | Seed only | — | Creates/keeps a verified demo owner |
| `SEED_OWNER_PASSWORD` | With seed email | — | At least 10 characters |
| `SEED_OWNER_NAME` | No | `Demo Owner` | Demo user display name |
| `SEED_OWNER_BUSINESS_NAME` | No | `Demo Business` | Demo business owned by the demo user |
| `TEST_DATABASE_URL` | Tests only | — | Name must end with `_test` |

Email behaviour:

- With `RESEND_API_KEY` and `MAIL_FROM` set, emails go through the Resend HTTP API.
- Without them, development and test write each email to `var/dev-mail/*.json` (gitignored). The file contains the link, so treat it like an inbox.
- With no provider in production, email sending fails quietly (logged without tokens) and auth endpoints still return their generic responses.
- Appointment, cancellation, reschedule, reminder, and queue notifications are queued in `notification_outbox` inside the booking transaction and delivered by a background worker (every 30 seconds). Booking transactions never depend on email delivery. Failed rows are retried with exponential backoff (up to 5 attempts). Reminders respect business and branch timezones and are cancelled when an appointment is cancelled or rescheduled.
- Business owners can configure `emailNotificationsEnabled` and `appointmentReminderMinutes` through the business update endpoint.

## Database and migrations

Prisma Migrate is the only migration tool. **Do not use `prisma db push`**; it drops SQL constraints that Prisma cannot model.

Commands:

```bash
npm run prisma:generate   # generate the client into src/generated/prisma (gitignored)
npm run db:migrate        # development: create/apply migrations (prisma migrate dev)
npm run db:deploy         # apply committed migrations (prisma migrate deploy)
npm run db:status         # show migration status
npm run db:seed           # categories + optional demo owner/business
```

The first migration (`prisma/migrations/20261221064736_init_identity_tenancy`) creates:

- `users`, `refresh_tokens`, `one_time_tokens`, `categories`
- `businesses`, `business_members`, `business_invitations`, `business_customers`
- `audit_logs`, `idempotency_keys`

Custom SQL appended to that migration (Prisma cannot express these):

- `CHECK` constraints: normalized emails, non-blank names/timezone, policy ranges
- At least one contact field on `business_customers` (`email` or `phone`)
- Partial unique index: one customer profile per linked user inside a business

The second migration (`prisma/migrations/20261221073141_branches_services_staff_scheduling_resources`) adds:

- `businesses.published_at`
- `branches`, `branch_opening_hours`, `branch_holidays`
- `services`, `service_branches`
- `staff_profiles`, `staff_branches`, `staff_services`
- `staff_working_hours`, `staff_breaks`, `staff_time_off`
- `resources`, `resource_service_branches`
- Enum `ResourceCapacityMode` (`EXCLUSIVE`, `SHARED_CAPACITY`)

Custom SQL appended to that migration:

- `CHECK` constraints on non-blank text, ISO weekdays 1–7, `HH:mm` formats, opening/working/break/time-off ordering, service duration and buffer bounds, price and currency format, and resource capacity rules
- Be careful: an `EXCLUSIVE` resource must have capacity 1

Tenant integrity:

- Every tenant-owned row carries `business_id`.
- Composite foreign keys `(business_id, child_id)` reference parent tables and their `(business_id, id)` keys. A child row cannot point at another business's branch, service, staff member, or resource.
- `resource_service_branches` references `service_branches(business_id, service_id, branch_id)`, so resources can only be assigned to real service-branch combinations. Removing a service from a branch cascades its resource assignments.
- `staff_profiles` is unique on `(business_id, user_id)` where linked, so a user account maps to at most one staff profile per business.
- `audit_logs` cannot be deleted by deleting a business (`ON DELETE RESTRICT`); deleting a business cascades to members, invitations, customers, branches, services, staff, and resources.

## API endpoints

All routes are under `/api/v1`. Errors use:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed.", "details": [], "requestId": "..." } }
```

`X-Request-Id` is accepted from the client (safe characters, 8–128 length) or generated, and is echoed on every response.

Unknown body fields are rejected with `400 VALIDATION_ERROR` by the global validation pipe.

### Roles

- **OWNER, MANAGER** can modify business configuration: branches, opening hours, holidays, services, staff, schedules, resources, publish/unpublish.
- **OWNER, MANAGER, RECEPTIONIST, EMPLOYEE** have read access to configuration, readiness, and availability.
- Non-members receive `404 BUSINESS_NOT_FOUND` so business existence is not disclosed.
- `PATCH /businesses/:businessId` for core business settings stays **OWNER only**.

### Core and authentication endpoints

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health/live` | Public | Liveness |
| GET | `/health/ready` | Public | Checks `SELECT 1` on PostgreSQL; returns 503 if down |
| POST | `/auth/register` | Public | Always 201 with the same generic message |
| POST | `/auth/login` | Public | Returns access token, CSRF token, user; sets refresh cookie |
| POST | `/auth/refresh` | Refresh cookie + CSRF | Rotates refresh token, returns new access + CSRF tokens |
| POST | `/auth/logout` | Refresh cookie + CSRF | Revokes the current session family |
| POST | `/auth/logout-all` | Bearer | Revokes every refresh session for the user |
| GET | `/me` | Bearer | Current user |
| POST | `/auth/password/forgot` | Public | Always 202 with the same generic message |
| POST | `/auth/password/reset` | Public | One-time token; revokes all refresh sessions |
| POST | `/auth/email/verify` | Public | One-time token |
| POST | `/auth/email/resend` | Bearer | Sends a new token and invalidates the previous one |
| GET | `/categories` | Public | Read-only list of seeded categories |
| POST | `/businesses` | Bearer | Creates business + OWNER membership + audit in one transaction; supports `Idempotency-Key` |
| GET | `/businesses` | Bearer | Businesses where the caller is a member |
| GET | `/businesses/:businessId` | Member | Business details |
| PATCH | `/businesses/:businessId` | OWNER | Name, category, timezone, booking policy numbers |
| GET | `/businesses/:businessId/readiness` | Member | Publishing readiness and missing checks |
| POST | `/businesses/:businessId/publish` | OWNER, MANAGER | Publish if ready; `422 BUSINESS_NOT_READY` otherwise |
| POST | `/businesses/:businessId/unpublish` | OWNER, MANAGER | Set `publishedAt` to null |

Business creation rules:

- The caller becomes `OWNER`; the server never reads a role or owner from the request body.
- Unknown body fields (`ownerId`, `role`, `businessId`, and others) are rejected with `400 VALIDATION_ERROR`.
- `timezone` defaults to `Africa/Addis_Ababa`; any valid IANA zone is accepted.
- `Idempotency-Key` replays the original response for 24 hours (`Idempotency-Replayed: true`). Reusing a key with a different body returns `422 IDEMPOTENCY_KEY_REUSED`.

### Branches

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/branches` | Member | List branches with opening hours and holidays |
| POST | `/businesses/:businessId/branches` | OWNER, MANAGER | Create branch; timezone defaults to business timezone |
| GET | `/businesses/:businessId/branches/:branchId` | Member | Branch details |
| PATCH | `/businesses/:businessId/branches/:branchId` | OWNER, MANAGER | Name, address (nullable), timezone |
| POST | `/businesses/:businessId/branches/:branchId/deactivate` | OWNER, MANAGER | Deactivate without deleting |
| POST | `/businesses/:businessId/branches/:branchId/activate` | OWNER, MANAGER | Reactivate |
| GET | `/businesses/:businessId/branches/:branchId/opening-hours` | Member | List opening intervals |
| PUT | `/businesses/:businessId/branches/:branchId/opening-hours` | OWNER, MANAGER | Replace all opening intervals |
| GET | `/businesses/:businessId/branches/:branchId/holidays` | Member | List holidays |
| POST | `/businesses/:businessId/branches/:branchId/holidays` | OWNER, MANAGER | Add a closed date (`YYYY-MM-DD`) |
| DELETE | `/businesses/:businessId/branches/:branchId/holidays/:holidayId` | OWNER, MANAGER | Remove a holiday |

Opening intervals use ISO weekdays (`1` = Monday, `7` = Sunday) and local wall-clock `HH:mm` times in the branch timezone. Multiple intervals per day are allowed. Closing time must be after opening time. Overlapping intervals on the same day return `409 SCHEDULE_CONFLICT`; adjacent intervals are allowed.

```json
PUT /api/v1/businesses/{businessId}/branches/{branchId}/opening-hours
{
  "intervals": [
    { "dayOfWeek": 1, "opensAt": "09:00", "closesAt": "12:00" },
    { "dayOfWeek": 1, "opensAt": "13:00", "closesAt": "17:00" }
  ]
}
```

### Services

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/services` | Member | List services with assigned `branchIds` |
| POST | `/businesses/:businessId/services` | OWNER, MANAGER | Create service |
| GET | `/businesses/:businessId/services/:serviceId` | Member | Service details |
| PATCH | `/businesses/:businessId/services/:serviceId` | OWNER, MANAGER | Update service |
| POST | `/businesses/:businessId/services/:serviceId/deactivate` | OWNER, MANAGER | Deactivate |
| POST | `/businesses/:businessId/services/:serviceId/activate` | OWNER, MANAGER | Reactivate |
| GET | `/businesses/:businessId/services/:serviceId/branches` | Member | Branches where the service is bookable |
| POST | `/businesses/:businessId/services/:serviceId/branches` | OWNER, MANAGER | Assign service to a branch (`{ "branchId": "..." }`); idempotent |
| DELETE | `/businesses/:businessId/services/:serviceId/branches/:branchId` | OWNER, MANAGER | Remove assignment |

Fields: `name`, `description`, `durationMinutes` (5–1440), `preBufferMinutes`, `postBufferMinutes` (0–1440), `priceAmount` (integer minor currency units, for example cents), `currency` (3-letter code, default `ETB`), `isActive`. A service is only bookable at branches where it is assigned.

```json
POST /api/v1/businesses/{businessId}/services
{
  "name": "Haircut",
  "description": "Wash, cut, and style",
  "durationMinutes": 45,
  "preBufferMinutes": 5,
  "postBufferMinutes": 10,
  "priceAmount": 25000,
  "currency": "ETB"
}
```

### Staff and assignments

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/staff` | Member | List staff with `branchIds` and `serviceIds` |
| POST | `/businesses/:businessId/staff` | OWNER, MANAGER | Create staff profile; optional `userId` link |
| GET | `/businesses/:businessId/staff/:staffId` | Member | Staff details |
| PATCH | `/businesses/:businessId/staff/:staffId` | OWNER, MANAGER | Update staff; `userId: null` clears link |
| POST | `/businesses/:businessId/staff/:staffId/deactivate` | OWNER, MANAGER | Deactivate without deleting records |
| POST | `/businesses/:businessId/staff/:staffId/activate` | OWNER, MANAGER | Reactivate |
| POST | `/businesses/:businessId/staff/:staffId/branches` | OWNER, MANAGER | Assign to branch (`{ "branchId": "..." }`) |
| DELETE | `/businesses/:businessId/staff/:staffId/branches/:branchId` | OWNER, MANAGER | Remove branch assignment; blocked while schedules exist |
| POST | `/businesses/:businessId/staff/:staffId/services` | OWNER, MANAGER | Qualify staff for a service (`{ "serviceId": "..." }`) |
| DELETE | `/businesses/:businessId/staff/:staffId/services/:serviceId` | OWNER, MANAGER | Remove qualification |

Linking a staff profile to a `userId` only references an existing user account. It does not create a business membership or send an invitation. A second staff profile linked to the same user in the same business returns `409 USER_ALREADY_LINKED_TO_STAFF`; an unknown user returns `422 INVALID_USER`.

### Staff schedules

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/staff/:staffId/working-hours` | Member | List weekly working intervals; optional `?branchId=` |
| POST | `/businesses/:businessId/staff/:staffId/working-hours` | OWNER, MANAGER | Add weekly working interval |
| PATCH | `/businesses/:businessId/staff/:staffId/working-hours/:entryId` | OWNER, MANAGER | Update interval |
| DELETE | `/businesses/:businessId/staff/:staffId/working-hours/:entryId` | OWNER, MANAGER | Delete interval |
| GET | `/businesses/:businessId/staff/:staffId/breaks` | Member | List recurring weekly breaks; optional `?branchId=` |
| POST | `/businesses/:businessId/staff/:staffId/breaks` | OWNER, MANAGER | Add recurring break (optional `name`) |
| PATCH | `/businesses/:businessId/staff/:staffId/breaks/:entryId` | OWNER, MANAGER | Update break |
| DELETE | `/businesses/:businessId/staff/:staffId/breaks/:entryId` | OWNER, MANAGER | Delete break |
| GET | `/businesses/:businessId/staff/:staffId/time-off` | Member | List time off; optional `?branchId=` |
| POST | `/businesses/:businessId/staff/:staffId/time-off` | OWNER, MANAGER | Add time off with UTC instants |
| PATCH | `/businesses/:businessId/staff/:staffId/time-off/:entryId` | OWNER, MANAGER | Update time off |
| DELETE | `/businesses/:businessId/staff/:staffId/time-off/:entryId` | OWNER, MANAGER | Delete time off |

Rules:

- Weekly working hours and breaks use ISO weekday `1`–`7` and local wall-clock `HH:mm` in the branch timezone.
- Multiple working intervals per day are allowed. End time must be after start time.
- The staff member must be assigned to the branch (`422 STAFF_NOT_ASSIGNED_TO_BRANCH` otherwise).
- Working intervals overlap with another interval for the same staff member, branch, and day return `409 SCHEDULE_CONFLICT`. Breaks follow the same rule.
- Time off uses ISO 8601 instants with `Z` or a numeric offset. Offsets are normalized and returned as UTC (`...Z`). Overlaps return `409 TIME_OFF_CONFLICT`. End must be after start.
- Removing a staff member from a branch returns `409 STAFF_BRANCH_IN_USE` while that branch still has working-hour, break, or time-off rows for the staff member.

```json
POST /api/v1/businesses/{businessId}/staff/{staffId}/working-hours
{ "branchId": "...", "dayOfWeek": 1, "startTime": "09:00", "endTime": "17:00" }

POST /api/v1/businesses/{businessId}/staff/{staffId}/breaks
{ "branchId": "...", "dayOfWeek": 1, "startTime": "12:00", "endTime": "12:30", "name": "Lunch" }

POST /api/v1/businesses/{businessId}/staff/{staffId}/time-off
{
  "branchId": "...",
  "startsAt": "2026-01-05T08:00:00.000Z",
  "endsAt": "2026-01-06T08:00:00.000Z",
  "reason": "Annual leave"
}
```

### Resources

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/resources` | Member | List resources with service-branch assignments |
| POST | `/businesses/:businessId/resources` | OWNER, MANAGER | Create resource at a branch |
| GET | `/businesses/:businessId/resources/:resourceId` | Member | Resource details |
| PATCH | `/businesses/:businessId/resources/:resourceId` | OWNER, MANAGER | Update; moving branches is blocked while assigned |
| POST | `/businesses/:businessId/resources/:resourceId/deactivate` | OWNER, MANAGER | Deactivate |
| POST | `/businesses/:businessId/resources/:resourceId/activate` | OWNER, MANAGER | Reactivate |
| GET | `/businesses/:businessId/resources/:resourceId/service-branches` | Member | List assignments |
| POST | `/businesses/:businessId/resources/:resourceId/service-branches` | OWNER, MANAGER | Assign to service-branch combination |
| DELETE | `/businesses/:businessId/resources/:resourceId/service-branches/:serviceId/:branchId` | OWNER, MANAGER | Remove assignment |

Fields: `name`, `type` (for example `room`, `chair`, `equipment`), `branchId`, `capacityMode` (`EXCLUSIVE` default, or `SHARED_CAPACITY`), `capacity` (1–1000; must be 1 for `EXCLUSIVE`), `isActive`.

- A resource belongs to one branch. Assigning it to a service-branch combination requires that the branch matches the resource branch (`422 RESOURCE_BRANCH_MISMATCH`) and that the service is already assigned to that branch (`422 SERVICE_NOT_ASSIGNED_TO_BRANCH`).
- `EXCLUSIVE` models one appointment at a time. `SHARED_CAPACITY` is stored to preserve the architecture distinction, but shared-capacity enforcement is Phase 2.

```json
POST /api/v1/businesses/{businessId}/resources
{
  "name": "Treatment Room 1",
  "type": "room",
  "branchId": "...",
  "capacityMode": "EXCLUSIVE",
  "capacity": 1
}

POST /api/v1/businesses/{businessId}/resources/{resourceId}/service-branches
{ "serviceId": "...", "branchId": "..." }
```

### Availability

`GET /api/v1/businesses/:businessId/availability` — any business member.

Query parameters:

| Parameter | Required | Notes |
|---|---|---|
| `branchId` | Yes | Branch UUID |
| `serviceId` | Yes | Service UUID |
| `staffId` | No | Optional staff filter |
| `from` | Yes | First local date in the branch timezone (`YYYY-MM-DD`) |
| `to` | Yes | Last local date in the branch timezone (`YYYY-MM-DD`, inclusive) |

The range is inclusive and must not exceed **31 local days**. The response returns UTC start instants and branch-local display labels. It does not store generated slots.

Example request:

```http
GET /api/v1/businesses/{businessId}/availability?branchId={branchId}&serviceId={serviceId}&from=2026-01-05&to=2026-01-05
Authorization: Bearer <access token>
```

Example response (shortened):

```json
{
  "businessId": "...",
  "branchId": "...",
  "serviceId": "...",
  "staffId": null,
  "timezone": "Africa/Addis_Ababa",
  "range": { "from": "2026-01-05", "to": "2026-01-05", "days": 1 },
  "service": {
    "id": "...",
    "name": "Haircut",
    "durationMinutes": 45,
    "preBufferMinutes": 0,
    "postBufferMinutes": 0,
    "slotStepMinutes": 15
  },
  "appointmentConflictCheck": {
    "implemented": false,
    "note": "Appointment records do not exist in this stage. Appointment conflict filtering is a no-op placeholder."
  },
  "summary": {
    "totalSlots": 2,
    "hasAvailability": true,
    "eligibleStaffCount": 1,
    "reasonCodes": []
  },
  "reasonCodes": [],
  "days": [
    {
      "date": "2026-01-05",
      "dayOfWeek": 1,
      "closed": false,
      "closureReason": null,
      "holidayName": null,
      "slots": [
        {
          "start": "2026-01-05T06:00:00.000Z",
          "end": "2026-01-05T06:45:00.000Z",
          "localStart": "09:00",
          "localEnd": "09:45",
          "localDate": "2026-01-05",
          "localEndDate": "2026-01-05",
          "label": "09:00 - 09:45",
          "staffIds": ["..."],
          "staff": [{ "id": "...", "name": "Staff One" }]
        }
      ],
      "reasonCodes": []
    }
  ]
}
```

How availability is calculated:

1. The database layer loads the branch, service, service-branch assignment, branch opening hours, branch holidays, and staff members with branch assignment, qualification, working hours, breaks, and time off that overlaps the range.
2. A pure calculator (`src/availability/scheduling.ts`, no NestJS or database dependencies) computes the schedule. It can be tested independently.
3. For each local date, opening, working, and break intervals are converted from local wall-clock time to UTC using the branch IANA timezone. Holidays close the whole local date; days with no opening intervals are closed with `NO_OPENING_HOURS`.
4. Candidate starts sit on the business `slotStepMinutes` grid anchored at each intersection of opening hours and staff working hours. A candidate is valid only when its **buffered block** (`start - preBuffer` to `start + duration + postBuffer`) fits inside that intersection and does not overlap a recurring break or UTC time-off interval. The slot `start` is the service start; `end` is `start + duration`.
5. Results from all eligible staff are grouped by UTC start instant. Each slot lists all `staffIds` who can take it, plus names. With `staffId`, only that staff member is checked and returned.
6. DST handling: on a spring-forward gap, nonexistent local times shift forward by the gap length; on a fall-back overlap, ambiguous local times resolve to the earlier instant. UTC instants and local labels both stay correct across transitions.
7. Appointment conflicts are separated into `AppointmentConflictChecker` (`src/availability/appointment-conflicts.ts`). In this stage it is an explicit no-op that reports `implemented: false`. It does not pretend that appointment conflict checking exists.
8. Reason codes explain empty results, for example `BRANCH_INACTIVE`, `SERVICE_INACTIVE`, `SERVICE_NOT_ASSIGNED_TO_BRANCH`, `BRANCH_HAS_NO_OPENING_HOURS`, `NO_ELIGIBLE_STAFF`, `STAFF_INACTIVE`, `STAFF_NOT_ASSIGNED_TO_BRANCH`, `STAFF_NOT_QUALIFIED`, `NO_QUALIFIED_STAFF`, `NO_STAFF_WORKING_HOURS`, `OUTSIDE_BRANCH_HOURS`, `NO_VALID_SLOTS`, `BRANCH_HOLIDAY`, `NO_OPENING_HOURS`.

### Publishing readiness

A business is ready only when **one active branch** satisfies all requirements together:

- At least one active branch exists.
- That branch has opening hours.
- At least one active service is assigned to that branch.
- At least one active staff member is assigned to that branch and qualified for an active service assigned to that branch.
- That qualified active staff member has working hours at that branch.

`GET /businesses/:businessId/readiness` returns `ready`, `missing` (what is missing on the closest branch), per-check results, and per-branch details. `POST /businesses/:businessId/publish` returns `422 BUSINESS_NOT_READY` with details if the business is not ready; otherwise it sets `isPublished` / `publishedAt`. No public catalog endpoint exists in this stage, so unpublished businesses are not exposed publicly. All business routes require authentication and membership.

Example readiness response (shortened):

```json
{
  "businessId": "...",
  "ready": false,
  "bestBranchId": "...",
  "missing": ["STAFF_WORKING_HOURS"],
  "checks": [
    { "code": "ACTIVE_BRANCH", "ready": true, "message": "At least one active branch is required." },
    { "code": "BRANCH_OPENING_HOURS", "ready": true, "message": "..." },
    { "code": "ACTIVE_SERVICE_ASSIGNED", "ready": true, "message": "..." },
    { "code": "QUALIFIED_ACTIVE_STAFF", "ready": true, "message": "..." },
    { "code": "STAFF_WORKING_HOURS", "ready": false, "message": "That qualified active staff member must have working hours at the branch." }
  ],
  "branches": []
}
```

## Authentication design

- Access token: JWT (HS256), 15 minutes by default, sent as `Authorization: Bearer <token>`. It carries `sub`, `email`, `sid` (refresh family id), `type: "access"`, and a unique `jti`.
- Refresh token: 32 random bytes, base64url. Only its SHA-256 hash is stored in `refresh_tokens`. It travels only in an `httpOnly`, `Secure` (in production), `SameSite=Strict` cookie with path `/api/v1/auth`.
- Rotation: every refresh marks the old token used and creates a new token in the same family. Presenting a used token revokes the whole family (reuse detection).
- CSRF: login/refresh return a `csrfToken`. `POST /auth/refresh` and `POST /auth/logout` require it in `X-CSRF-Token`; the server compares it with the hash stored on the refresh token row. The token is checked before a valid refresh token is consumed.
- Origin check: on refresh/logout, if an `Origin` header is present it must be in `CORS_ORIGINS`.
- One-time tokens (email verification, password reset): 32 random bytes, stored hashed, single-use, expiring. Issuing a new one invalidates previous unused tokens of the same purpose. Password reset revokes all refresh sessions.
- Passwords: Argon2id (configurable, defaults 19 MiB / 2 iterations / 1 lane). Register requires 10–128 characters. Login compares against a dummy hash when the email is unknown.
- Enumeration: register, forgot-password, resend-verification, and login return generic responses/errors.
- Email verification does not block login in this stage. `emailVerifiedAt` is returned by `GET /me`.
- Logging: pino with request ids and redaction of authorization headers, cookies, passwords, and tokens. Emails, passwords, and tokens are never logged.

### Rate limiting note

Sensitive auth routes have a small in-process fixed-window rate limiter (per IP + method + route, `429 RATE_LIMITED`, `Retry-After`). It is disabled when `NODE_ENV=test`. It only works per API process. Replace it with a shared store (PostgreSQL counters or Redis) before running more than one API instance.

## Testing

Tests are end-to-end tests against a real PostgreSQL test database. They run database migrations first and truncate tables between tests.

Safety rules in the test setup:

- `TEST_DATABASE_URL` is required.
- The database name must end with `_test`; otherwise global setup, env setup, and database cleanup refuse to run.
- Test helper code writes to `DATABASE_URL`, which is set to `TEST_DATABASE_URL` inside the test process.

Create a test database once:

```sql
CREATE DATABASE slotwise_test OWNER slotwise;
```

Run the tests:

```bash
export TEST_DATABASE_URL="postgresql://slotwise:replace-me@127.0.0.1:5432/slotwise_test?schema=public"
npm test
```

Test files and coverage:

- `test/auth.e2e-spec.ts`: registration + email verification, duplicate registration, login + `/me`, wrong password / unknown account (same generic error), refresh rotation + CSRF + origin checks, reuse detection + family revocation, logout, logout-all, forgot/reset password + session revocation, resend verification, validation failures and error envelope.
- `test/businesses.e2e-spec.ts`: create business + automatic OWNER + audit in one transaction, timezone/category validation, rejection of client-supplied owner/role/businessId, idempotency replay + conflict + concurrent requests, list/get/update + audit fields, cross-business denial, role restrictions for all four roles, categories list.
- `test/health.e2e-spec.ts`: liveness, database readiness, request id echo, error envelope, global prefix.
- `test/configuration.e2e-spec.ts`: branch timezone defaults and validation, deactivation, multiple opening intervals, invalid/overlapping intervals, holidays, service CRUD + branch assignment, staff profiles + user linking + qualifications, working hours/breaks/time off validation and cross-tenant references, resources + capacity modes + service-branch assignments, OWNER/MANAGER write and member read roles, readiness and publish/unpublish.
- `test/availability.e2e-spec.ts`: UTC instants + local labels, multiple intervals, breaks, UTC time off, pre/post buffers and slot step, all reason codes, holidays/closed days, multiple staff aggregation, staff filter, 31-day range limit, tenant isolation, roles, IANA timezone handling, and DST spring-forward/fall-back edge cases.

## Seed script

```bash
npm run db:seed
```

- Always upserts 8 reference categories.
- If `SEED_OWNER_EMAIL` and `SEED_OWNER_PASSWORD` are set, creates a verified demo owner and an OWNER membership for `SEED_OWNER_BUSINESS_NAME` (default `Demo Business`). Re-running does not duplicate the business. Passwords are hashed with Argon2id and never printed.
- The seed script does not create branches, services, staff, or schedules.

### Demo workspace data

```bash
npm run db:seed-demo
```

- Fills the demo owner (`demo@slotwise.local` by default, override with `DEMO_EMAIL`) with three published businesses: **Aurora Beauty Studio**, **WEXA Barbershop** and **City Care Clinic**.
- Each business gets a branch, opening hours, services, staff with qualifications and working hours, sample appointments (today, upcoming, completed, cancelled, no-show) and walk-in queue tickets.
- Safe to run more than once. Rows are matched by natural keys (business name, branch, service, staff, booking reference, ticket number) and refreshed in place. Nothing is deleted and no duplicates are created. Appointment dates stay close to today on every run.
- Requires the demo account and categories to exist first:
  - `npm run db:seed` with `SEED_OWNER_EMAIL=demo@slotwise.local` and `SEED_OWNER_PASSWORD=demo-password-123` in `.env` (or create the account in the app).
- Demo login: `demo@slotwise.local` / `demo-password-123`.

## Project structure

```
src/
  main.ts, app.module.ts, bootstrap.ts, swagger.ts
  config/            validated environment config
  common/            errors, request ids, logging, crypto, decorators, guards, time helpers
  prisma/            PrismaService module
  mail/              EmailTransport abstraction (Resend, dev file, unconfigured)
  audit/             audit log writer
  health/            live/ready endpoints
  categories/        read-only category list
  auth/              auth, me, password/token services, DTOs
  businesses/        onboarding, list, get, update, readiness, publish/unpublish
  branches/          branches, opening hours, holidays
  services/          services and branch assignments
  staff/             staff profiles, assignments, working hours, breaks, time off
  resources/         exclusive/shared-capacity resource foundation
  availability/      availability endpoint, pure scheduling engine, conflict placeholder
  generated/prisma/  generated Prisma Client (gitignored)
prisma/
  schema.prisma
  migrations/
  seed.ts
test/
  helpers/           test app factory, HTTP helpers, cleanup
  *.e2e-spec.ts
```

## Known limitations and unfinished work

- Appointment conflict checking is not implemented. `GET /availability` returns `appointmentConflictCheck.implemented: false` and computes slots without appointment records. Appointment booking and tables are the next stage.
- Exclusive resources are configurable and assignable to service-branch combinations, but availability does not yet enforce resource occupancy. Shared-capacity enforcement is Phase 2.
- Holidays close the whole local calendar date. Partial-day closures are not supported.
- Recurring breaks are per staff member and branch.
- Changing a branch timezone reinterprets existing local opening, working, and break times in the new timezone.
- Overlap checks for working hours and breaks apply to the same staff member, branch, and day. Cross-branch overlap for the same staff member is not checked; availability is calculated per requested branch.
- Removing a staff member from a branch is blocked while schedule rows exist for that branch.
- Linking a staff profile to a user account does not create a business membership or send an invitation.
- The rate limiter is in-process only.
- No formatter or linter is configured in this project; Prisma schema formatting is done with `prisma format`.
- Per the implementation plan, these stay out until later stages:
  - Platform admin functionality, invitations and member management endpoints
  - Appointment booking and queue are implemented (stages 6-9); notifications outbox runs as a background worker in the API process
  - Manual booking approval workflow (Phase 2; `booking_confirmation_mode` exists in the schema with default `AUTO_CONFIRM` and is not editable yet)
  - Row Level Security (Phase 2)
  - Public customer catalog and booking endpoints
