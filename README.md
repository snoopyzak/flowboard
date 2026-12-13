# Flowboard

**Real-time collaborative Kanban boards.** Several people can work on the same board at once and see each other's changes live: cards moving, edits, comments, and who is looking at which card. Conflicting edits are detected rather than silently overwritten.

TypeScript end to end: **React 19 + Vite + Tailwind CSS 4** in the browser, **Fastify 5 + WebSockets + Drizzle ORM** on the server, and **PostgreSQL** for storage and for fanning out events between server instances.

![Board view](docs/board.png)

| Conflicting edits are caught               | Live activity feed                   |
| ------------------------------------------ | ------------------------------------ |
| ![Edit conflict dialog](docs/conflict.png) | ![Activity panel](docs/activity.png) |

## Try it

```bash
docker compose up --build
```

Open http://localhost:8080 and click one of the demo accounts (`ada@demo.dev`, `grace@demo.dev`, `linus@demo.dev`, password `demo1234`). To see it sync, open a second browser window (or a private window), sign in as another user, and open the same board.

Compose starts PostgreSQL, a one-off job that runs migrations and seeds demo data, **two API replicas**, and nginx, which serves the app and load-balances across the replicas. The two windows will usually end up on different replicas, and they still see each other's changes.

## Features

- **Boards, lists, and cards** with drag and drop. Cards have labels, assignees, due dates, descriptions, and comments.
- **Live updates** over WebSockets. Every change appears for everyone on the board within milliseconds, and reconnecting clients catch up automatically.
- **Presence.** See who is online and which card each person has open ("Grace is editing").
- **Conflict detection.** If two people edit the same text at once, the second save is refused and that person chooses whose version to keep.
- **Optimistic UI.** Moves and edits show up instantly. The server's answer then confirms or corrects them.
- **Roles.** Owner (manages members), editor, and viewer (read-only), enforced on the server.
- **WIP limits** per list, an **activity log**, and **filters** by text, label, or "assigned to me".
- **Templates** for new boards (Kanban, Sprint, Blank).

## Architecture

```mermaid
flowchart LR
  A[Browser A] -- HTTP + WebSocket --> N[nginx]
  B[Browser B] -- HTTP + WebSocket --> N
  N --> S1[API replica 1]
  N --> S2[API replica 2]
  S1 -- SQL / NOTIFY --> P[(PostgreSQL)]
  S2 -- SQL / NOTIFY --> P
  P -- LISTEN --> S1
  P -- LISTEN --> S2
```

```
packages/shared   types, zod schemas, and the real-time event protocol (used by both sides)
apps/server       Fastify API, WebSocket hub, Postgres event bus, migrations, tests
apps/web          React single-page app
docker/           Dockerfiles and the nginx config
```

The request and event types live in `packages/shared`, so a change to the API contract or to the WebSocket protocol breaks the build on both sides, not at runtime.

## Design notes

### Scaling out without sticky sessions

Each API instance keeps WebSocket connections only for its own clients. When a change is committed, the instance publishes the event with `pg_notify`. Every instance `LISTEN`s on that channel and forwards the event to its local sockets for that board. As a result:

- Any replica can serve any request, and the load balancer needs no session affinity.
- There's no extra moving part such as Redis. PostgreSQL already has to be there.
- Presence works the same way. Each instance announces who is connected to it, and the others merge those lists, dropping instances that stop sending heartbeats.

NOTIFY payloads are capped at 8 KB. Larger events are replaced by a `resync` event that makes clients refetch the board. If an instance loses its LISTEN connection, it reconnects and tells its clients to resync, because events may have been missed in between.

The `realtime.test.ts` suite starts two app instances on one database and checks that a change made through one reaches a client connected to the other.

### Ordering with fractional indexes

Cards and lists have a `position` string. Positions sort lexicographically, and a new position can always be generated between any two others (`a0`, `a0V`, `a1`, ...). Moving a card therefore updates **one row**, not every card below it. The client sends the ids of the new neighbours, not a numeric index. The server re-reads those neighbours inside a transaction that holds a lock on the target list, so:

- two concurrent moves into the same list are serialized and can't produce the same position;
- a client with a stale view can only place a card slightly off, never corrupt the order (tested with 40 random moves and with neighbours that moved elsewhere).

The `position` column uses `COLLATE "C"` so that PostgreSQL and JavaScript agree on the sort order.

### Versions, optimistic updates, and conflicts

Each card has a `version` that the server increments on every change. The client applies an incoming card only if its version is newer than the one it has. This makes event handling idempotent: duplicate events, our own echoes, and late arrivals can't roll the board back. Optimistic changes are applied locally without bumping the version, so the server's response (version + 1) always replaces them.

Text fields use compare-and-set. The client remembers the text as it was when the user started typing. On save:

1. If the server's text has changed since then, someone else edited the same field, and the user is asked to keep theirs or take the other version.
2. Otherwise the client sends `expectedVersion`. If the card changed in the meantime (for example, someone added a label), the server answers `409` with the current card. The client sees that the field it is saving wasn't touched and retries.

Concurrent edits to _different_ fields of a card merge without bothering anyone. Only real conflicts on the same text are shown to the user.

### Security

- Sessions are JWTs in an **httpOnly, SameSite=Lax** cookie. JavaScript can't read them, and cross-site form posts don't carry them.
- Passwords are hashed with bcrypt. Login is **rate-limited** per IP. For unknown emails the server still runs a bcrypt comparison, so response times don't reveal which emails have accounts.
- Every request checks board membership. Non-members get **404**, not 403, so board ids can't be probed. The WebSocket upgrade runs the same checks before it is accepted. A member who is removed is disconnected immediately on every instance.
- All input is validated with zod. Request bodies are capped at 256 KB and WebSocket messages at 4 KB.
- nginx sends a strict **Content-Security-Policy** (`default-src 'self'`, no inline scripts or styles), `nosniff`, and `frame-ancestors 'none'`.
- The server refuses to start in production without a `JWT_SECRET` of at least 32 characters.

## API

All endpoints are under `/api` and take and return JSON. Mutations accept an optional `x-client-id` header so a tab can recognize its own events.

| Method                  | Path                                            |                                               |
| ----------------------- | ----------------------------------------------- | --------------------------------------------- |
| `POST`                  | `/auth/register`, `/auth/login`, `/auth/logout` | sessions                                      |
| `GET`                   | `/auth/me`                                      | current user                                  |
| `GET` `POST`            | `/boards`                                       | list / create (with template)                 |
| `GET` `PATCH` `DELETE`  | `/boards/:id`                                   | full board / rename / delete (owner)          |
| `GET`                   | `/boards/:id/activity`                          | latest 50 entries                             |
| `POST`                  | `/boards/:id/columns`                           | add a list                                    |
| `PATCH` `DELETE`        | `/columns/:id`                                  | rename, WIP limit / delete                    |
| `POST`                  | `/columns/:id/move`                             | `{ beforeId, afterId }`                       |
| `POST`                  | `/boards/:id/cards`                             | add a card                                    |
| `PATCH` `DELETE`        | `/cards/:id`                                    | update (optional `expectedVersion`) / delete  |
| `POST`                  | `/cards/:id/move`                               | `{ columnId, beforeId, afterId }`             |
| `GET` `POST`            | `/cards/:id/comments`                           | comments                                      |
| `POST` `PATCH` `DELETE` | `/boards/:id/members[/:userId]`                 | invite by email, change role, remove or leave |
| `GET` (WebSocket)       | `/boards/:id/live?clientId=`                    | event stream for one board                    |
| `GET`                   | `/health`                                       | liveness, instance id, open sockets           |

## Development

Requirements: Node.js 22+ and a PostgreSQL database.

```bash
docker run -d --name flowboard-db -p 5432:5432 \
  -e POSTGRES_USER=flowboard -e POSTGRES_PASSWORD=flowboard -e POSTGRES_DB=flowboard postgres:17-alpine
docker exec flowboard-db createdb -U flowboard flowboard_test   # for the tests

npm install
npm run seed --workspace @flowboard/server   # optional demo data
npm run dev                                  # API on :3001, app on http://localhost:5173
```

The Vite dev server proxies `/api` (including WebSockets) to the API.

| Command             |                                                               |
| ------------------- | ------------------------------------------------------------- |
| `npm test`          | server integration tests (real PostgreSQL) and web unit tests |
| `npm run typecheck` | `tsc` across all workspaces                                   |
| `npm run build`     | bundles the server (tsup) and the app (Vite)                  |
| `npm run format`    | Prettier                                                      |

Server tests run against the database in `FLOWBOARD_TEST_DATABASE_URL` (default `postgres://flowboard:flowboard@localhost:5432/flowboard_test`). They cover auth, permissions, ordering, conflicts, WIP limits, and the real-time path across two instances. CI runs everything on every push, then builds the Docker stack and smoke-tests it through nginx.

## Possible next steps

- Email invitations for people who don't have an account yet
- Undo for moves and deletes
- Rich text descriptions and file attachments
- Archiving cards instead of deleting them

## License

MIT
