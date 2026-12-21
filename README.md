# Slotwise: appointment booking app

A booking app built with Next.js (frontend) and NestJS (backend).

```
appointment/
  backend/     NestJS + TypeScript + Prisma (PostgreSQL)
  frontend/    Next.js (App Router, React)
```

Legacy implementations (Express, SQLite, HTML prototype) are archived under `backend/legacy/`.

## Run it

Requires Node 24.9 or newer and PostgreSQL.

```bash
# 1. Backend (terminal 1)
cd backend
npm install
cp .env.example .env
# Edit .env: set DATABASE_URL, JWT_ACCESS_SECRET, and other values.
npm run prisma:generate
npm run db:migrate          # development: creates/applies migrations
npm run db:seed             # categories, plus an optional demo owner
npm run start:dev           # http://127.0.0.1:3001/api/v1

# 2. Frontend (terminal 2)
cd frontend
cp .env.example .env.local
npm install
npm run dev                                 # http://localhost:3000
```

- Customers book at `/`.
- Staff sign in at `/admin`.

## Notes

- Do not run destructive database commands or reset the PostgreSQL database.
- Freebuff project files live in `.freebuff/`.
