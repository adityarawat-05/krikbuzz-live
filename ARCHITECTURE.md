# Architecture

## 1. Overview

Krikbuzz Live is a single-match cricket fan experience with a React frontend and an Express backend. It combines database-backed match state, a simulated delivery stream, WebSocket updates, authenticated fan interactions, and optional Google Gemini integration.

The application is organized as one deployable frontend and one deployable backend:

```text
Browser
  |
  | HTTP (REST)                  WebSocket
  v                               v
React/Vite                     Express/ws server
  |                               |
  | HTTP                         | Prisma
  +-------------------------------+
                                  |
                                  v
                           PostgreSQL

Gemini API <--- optional AI service in the backend
```

PostgreSQL is the source of truth for users, matches, deliveries, predictions, and chat messages. Gemini enriches certain responses but is not required for match delivery, scoring, chat moderation, or database-grounded questions.

## 2. Repository Layout

```text
frontend/
  src/
    App.jsx                 React application and feature components
    App.css                 Application styles
    index.css               Global styles
    data/sampleMatch.js     Static prediction options
  vite.config.js

backend/
  src/
    server.js               Express startup and process lifecycle
    controllers/            HTTP request orchestration
    middleware/             JWT and admin authorization
    routes/                 REST route definitions
    services/               Domain, database, simulator, and AI services
    websocket/              WebSocket hub
  prisma/
    schema.prisma           Database schema
    migrations/             Database migrations
  tests/                    Node test suite

README.md                   Setup and feature summary
ARCHITECTURE.md             System architecture
```

## 3. Frontend

The frontend is a Vite application built with React.

It provides:

- Match overview and live score display
- Ball-by-ball updates and commentary
- Fan predictions for the next over
- A scored leaderboard
- Authenticated fan chat
- “Ask the Match” questions
- Signup and login flows

The frontend uses browser `localStorage` for the JWT and public user profile. It sends the JWT as `Authorization: Bearer <token>` for prediction and chat requests.

The browser connects to the backend with hard-coded local endpoints:

- REST: `http://localhost:5001`
- WebSocket: `ws://localhost:5001/ws`

For a remote deployment, these endpoints should be replaced with environment-derived URLs or a shared deployment proxy.

The live ball and chat sections maintain WebSocket connections independently. The client reconnects with a `since` sequence for replay and validates incoming message shapes before updating state.

## 4. Backend

The backend is a Node.js ES-module application using Express 5.

`src/server.js` owns process startup and shutdown:

1. Configures CORS and JSON request parsing.
2. Registers authentication and match routers.
3. Starts the HTTP server on `PORT` or port `5001`.
4. Starts the in-process ball simulator.
5. Attaches the WebSocket server to the same HTTP server.
6. Stops the simulator and closes database and WebSocket resources on `SIGINT` or `SIGTERM`.

CORS is restricted to the local Vite origins `http://localhost:5173` and `http://127.0.0.1:5173`.

## 5. REST API

### Public endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Process health check |
| `GET` | `/api/matches` | List matches |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Replay deliveries after a sequence |
| `GET` | `/api/matches/:id/leaderboard` | Ranked scored predictions |
| `GET` | `/api/matches/:id/chat` | Latest 30 chat messages |
| `POST` | `/api/matches/:id/ask` | Ask a database-grounded match question |
| `POST` | `/api/auth/signup` | Create a fan account |
| `POST` | `/api/auth/login` | Authenticate and receive a JWT |

### Authenticated endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/matches/:id/predictions` | Submit a prediction |
| `POST` | `/api/matches/:id/chat` | Submit and broadcast a chat message |

The delivery simulation endpoint is also authenticated and requires the `ADMIN` role:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/matches/:id/simulate` | Generate one delivery |

Controllers validate request data with Zod and Prisma enforces persistent uniqueness and foreign-key constraints.

## 6. Authentication and Authorization

Passwords are hashed with bcrypt at cost 12. User email addresses are stored in normalized lowercase form.

Successful signup and login return a JWT containing:

- `sub`: user ID
- `email`
- `name`
- `role`

JWTs expire after seven days and are verified from the `JWT_SECRET` environment variable.

The authentication middleware distinguishes:

- Missing or malformed bearer tokens: `401`
- Invalid or expired tokens: `401`
- Valid non-admin access to an admin-only route: `403`

If `ADMIN_EMAIL` and `ADMIN_PASSWORD` are configured, startup match initialization creates or promotes that account to `ADMIN`.

## 7. Data Model

Prisma uses PostgreSQL.

```text
User 1 ─── many Prediction
User 1 ─── many ChatMessage

Match 1 ─── many Ball
Match 1 ─── many Prediction
Match 1 ─── many ChatMessage
```

### Core entities

- **User**: credentials, public profile, role (`FAN` or `ADMIN`)
- **Match**: teams, status, innings, score, wickets, overs, venue, and timestamps
- **Ball**: immutable delivery facts plus sequence number and generated commentary
- **Prediction**: one fan prediction per match, innings, and over
- **ChatMessage**: persisted fan message associated with a match and user

Important constraints include:

- Unique user email
- Unique `(matchId, seq)` delivery sequence
- Unique `(matchId, userId, innings, over)` prediction
- Cascading deletion of match-owned deliveries, predictions, and chat messages
- Match and delivery indexes optimized for status and replay queries

The demo match ID is `demo`. Match initialization creates it if absent, with an initial score and venue.

## 8. Match and Prediction Flow

The in-process simulator creates match deliveries every three seconds and is also callable through the admin simulation endpoint.

For each delivery, the simulator:

1. Acquires a PostgreSQL transaction advisory lock for the demo match.
2. Reads and updates the current match state.
3. Resets innings after completion or 20 overs.
4. Generates a weighted cricket outcome.
5. Inserts an immutable `Ball` row with a monotonically increasing sequence.
6. Updates match score, wickets, overs, and status.
7. Scales and scores predictions when an over finishes.
8. Emits a `ball` event to the WebSocket hub.

Predictions are accepted only for the next over of the current innings. Each scored prediction receives 10 points for an exact bucket, 3 points for an adjacent bucket, or 0 points otherwise.

## 9. WebSocket Realtime Delivery

The WebSocket hub is attached to the Express HTTP server at `/ws`.

Clients subscribe with:

```text
ws://localhost:5001/ws?matchId=demo&since=<lastReceivedSequence>
```

On connection, the server:

1. Validates `matchId` and `since`.
2. Confirms that the match exists.
3. Marks the subscriber as replaying.
4. Buffers live `ball` events.
5. Queries PostgreSQL for missed deliveries.
6. Sends replayed rows in sequence order.
7. Drains the live buffer, suppressing duplicate sequences.

Chat messages are broadcast directly after persistence. Commentary updates are separate events: factual commentary is persisted and sent immediately, while an optional Gemini-generated replacement is later sent and persisted with `commentaryGenerated=true`.

The hub sends WebSocket pings every 30 seconds and terminates unresponsive sockets.

## 10. AI and Fallback Behavior

All Gemini behavior is isolated in backend AI services and remains optional.

### Ball commentary

The simulator always stores deterministic factual commentary from the delivery. If Gemini is configured, it may replace that text with an enhanced commentary sentence. Commentary responses are queued, cached by match and sequence, and restricted to the newest delivery being considered.

### Chat moderation

Chat passes through a local abusive-language filter first. If Gemini is configured, moderation is then requested with a short timeout. Gemini failure, timeout, or missing credentials does not block chat unless the local filter rejects it.

### Ask the Match

The backend first builds facts from PostgreSQL and answers supported questions deterministically for:

- Score
- Wickets
- Overs
- Venue
- Run rate
- Latest stored delivery

Unsupported questions receive an insufficient-data response. Gemini is not used as the fallback for these verified facts and is invoked only as a background enrichment attempt.

### Gemini request queue

Gemini requests share a prioritized rolling-minute queue:

1. Moderation
2. Ask the Match
3. Ball commentary

The default request limit is four requests per minute. Commentary is superseded by newer pending deliveries, and commentary queue waits are capped at one second.

## 11. Failure and Consistency Model

Database writes are authoritative:

- A delivery is committed before live delivery.
- REST replay and WebSocket replay read the same `Ball` rows.
- Sequence numbers and `(matchId, seq)` uniqueness de-duplicate delivery updates.
- A Gemini commentary update cannot replace the originally persisted factual fallback.
- Chat is persisted before it is broadcast.

External Gemini failures are contained and logged. The application continues to operate without a Gemini key.

Simulator, database, and WebSocket resources follow process lifecycle shutdown. During a database outage, delivery simulation pauses because writes fail; existing HTTP and WebSocket processes remain running and surface errors through their normal handlers.

## 12. Security Boundaries

- Secrets are read from environment variables and must not be committed.
- `.env` and `.env.*` are ignored, while `.env.example` is retained.
- Passwords use bcrypt rather than reversible or plaintext storage.
- JWT claims authorize prediction, chat, and admin operations.
- Prediction, chat, and ask request bodies are validated and size-limited.
- Chat has a database-backed 5-message-per-10-second limit per user and match.
- Chat moderation and Gemini prompts block unsupported or unsafe behavior.
- PostgreSQL, JWT, Gemini, and admin values are server-side secrets or configuration.

The current browser stores JWTs in `localStorage`, so any XSS on the frontend could expose the session token. A hardened deployment should add a restrictive CSP and consider using `HttpOnly` cookies.

## 13. Testing

The backend uses Node's built-in test runner:

```bash
cd backend
npm test
```

Test areas include:

- REST API behavior
- Authentication and authorization
- AI fallbacks and deterministic answers
- Gemini queue priority and rate limiting
- Prediction scoring
- WebSocket replay and delivery de-duplication

## 14. Local Development

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
cp .env.example .env
npm run dev

cd ../frontend
npm install
npm run dev
```

Default ports:

- Frontend: `5173`
- Backend: `5001`
- PostgreSQL: local deployment configured by `DATABASE_URL`

## 15. Scaling Considerations

The current design is a valid single-instance implementation but has process-local and database bottlenecks:

- WebSocket fan-out is held in memory.
- The delivery simulator runs inside the Express process.
- Replay and chat history use PostgreSQL queries per reconnect or request.
- AI requests are queued inside the backend process.

For horizontal scaling:

1. Run one authoritative match simulator or a dedicated worker.
2. Replace each delivery with a persisted `(matchId, seq)` event.
3. Use Redis Pub/Sub or another broker for cross-instance WebSocket fan-out.
4. Keep PostgreSQL as the source of truth for replay.
5. Move chat and replay reads onto indexed, paginated queries.
6. Add Redis-backed rate limits for authentication, chat, predictions, and Gemini calls.
7. Use CDN or edge hosting for static frontend assets.
8. Configure CORS and WebSocket origins from deployment environment variables.
9. Deploy PostgreSQL and the backend with health checks and graceful shutdown.
