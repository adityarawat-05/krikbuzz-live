# Krikbuzz Live

A real-time cricket match centre built with React, Vite, Express, PostgreSQL, Prisma, WebSockets, JWT, and Gemini AI integration with database-backed fallbacks.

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
- `GEMINI_MODEL`: optional Gemini model name; defaults to `gemini-3.8-flash`.
- `GEMINI_TIMEOUT_MS`: optional Gemini request timeout; defaults to `12000` ms and is clamped to `500-30000` ms.
- `GEMINI_RPM_LIMIT`: optional maximum number of queued Gemini requests per rolling minute; defaults to `4`.
- `ADMIN_EMAIL` / `ADMIN_PASSWORD`: optional seeded admin account

Never commit secrets.

## Gemini free-tier and fallback behavior

Gemini integration is implemented for ball commentary, chat moderation, and Ask the Match. Gemini free-tier quotas can be exhausted or rate-limited, so live AI responses are not guaranteed. The application handles missing credentials, quota errors, timeouts, and provider failures with factual delivery commentary, local chat moderation, and answers derived from stored match data. These fallback features work without a Gemini API key or paid Google Cloud billing; billing is not required to run the application.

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

Ball records, scoreboard updates, and WebSocket delivery are persisted and sent independently of Gemini. Factual fallback commentary is generated from each stored delivery; the UI labels fallback commentary and receives an update if Gemini later returns commentary. Chat moderation uses a local safety filter when Gemini is unavailable or fails. Ask the Match retrieves score, overs, venue, wickets, and delivery facts from PostgreSQL and returns only a deterministic database-grounded answer; unsupported questions receive an explicit insufficient-data answer. Gemini requests for all three AI features share a prioritized request queue, and Ask the Match returns its verified database answer without waiting for Gemini.

## Scaling

At 100,000 fans, first bottlenecks are per-process socket fan-out and database replay scans. Use Redis Pub/Sub for cross-instance ball fan-out, PostgreSQL indexed replay queries, and a CDN/PWA edge for static assets. Pub/Sub events should carry only persisted `(matchId, seq)` events; PostgreSQL remains the source of truth.
