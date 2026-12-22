# Krikbuzz Live

A real-time cricket match centre built with React, Vite, Express, PostgreSQL, Prisma, WebSockets, JWT, and optional Gemini AI.

## Stack

- Frontend: React, Vite
- Backend: Node.js, Express, ES modules
- Database: PostgreSQL and Prisma
- Realtime: `ws`
- Authentication: bcrypt password hashing and JWT bearer tokens

## Installation

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
cp .env.example .env # configure local values
npm start

cd ../frontend
npm install
npm run dev
```

Backend port: `5001`. Frontend Vite port: `5173`.

## Environment

- `DATABASE_URL`: PostgreSQL connection string
- `JWT_SECRET`: JWT signing secret
- `PORT`: defaults to `5001`
- `GEMINI_API_KEY`: optional Gemini API key. No AI provider call is attempted when omitted.
- `GEMINI_MODEL`: optional Gemini model name; defaults to `gemini-1.5-flash`.
- `GEMINI_TIMEOUT_MS`: optional Gemini request timeout; defaults to `4000` ms and is clamped to `500-15000` ms.
- `ADMIN_EMAIL` / `ADMIN_PASSWORD`: optional seeded admin account

Never commit secrets.

## API

- `GET /api/health`
- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`
- `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (ADMIN bearer token)

WebSocket: `ws://localhost:5001/ws?matchId=demo&since=<seq>`.

## Reconnect replay

The WebSocket hub subscribes before fetching missed records from PostgreSQL. During replay, live events are buffered by sequence and the buffer is merged after historical records have been sent. Subscribers and database rows de-duplicate deliveries by sequence.

## AI grounding

Ball commentary is produced asynchronously from persisted delivery fields with a factual fallback. Ask the Match retrieves match and delivery statistics from PostgreSQL before calling Gemini and returns the database facts directly for recognized score, wicket, overs, and venue questions.

## Scaling

At 100,000 fans, first bottlenecks are per-process socket fan-out and database replay scans. Use Redis Pub/Sub for cross-instance ball fan-out, PostgreSQL indexed replay queries, and a CDN/PWA edge for static assets. Pub/Sub events should carry only persisted `(matchId, seq)` events; PostgreSQL remains the source of truth.
