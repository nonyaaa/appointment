# Slotwise: appointment booking app

A small booking site built with React and Next.js.

```
appointment-app/
  frontend/    Next.js 14 (App Router, React 18): booking page and staff page
  backend/     Express REST API
  database/    SQLite schema and seed data
  prototype/   Standalone clickable HTML prototype (open index.html)
```

## Run it

Requires Node 18 or newer.

```bash
# 1. Backend (terminal 1)
cd backend
npm install
ADMIN_TOKEN=pick-a-secret npm start        # http://localhost:4000

# 2. Frontend (terminal 2)
cd frontend
cp .env.example .env.local
npm install
npm run dev                                 # http://localhost:3000
```

The SQLite file `database/appointments.db` is created on first start from
`database/schema.sql`, and the three sample services are loaded from `database/seed.sql`.

- Customers book at `/`.
- Staff sign in at `/admin` with the `ADMIN_TOKEN` value (default `change-me`, change it).

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/services` | List services |
| GET | `/api/availability?date=YYYY-MM-DD&serviceId=1` | Free start times |
| POST | `/api/appointments` | Book (`serviceId, date, time, name, email, phone?, notes?`) |
| PATCH | `/api/appointments/:code/cancel` | Customer cancels (`{ email }`) |
| GET | `/api/admin/appointments?date=` | Staff list (header `x-admin-token`) |
| PATCH | `/api/admin/appointments/:id` | Staff set status (`confirmed`, `cancelled`, `completed`) |

## Settings (backend environment variables)

See `backend/.env.example`: opening hours, slot length, closed days, port, CORS origin.

## Notes

- Double booking is blocked twice: an overlap check inside a database transaction, and a unique index on confirmed start times.
- Emails and reminders are not included. Add them in `POST /api/appointments` with a service such as Resend or SendGrid.
- The admin token is a simple shared secret. For a real deployment, replace it with proper staff accounts and serve everything over HTTPS.
