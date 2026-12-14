# Flowboard

**Plan anything with your people, live.** Flowboard is a shared board that everyone edits at the same time. You see your friends' cursors moving, cards sliding into place as someone drags them, emoji reactions flying across the screen, and confetti when a task lands in "Done". Share a board with a link (or a QR code) and your friends can join with just a name, no sign-up needed.

Use it for a road trip, a move, a group project or a sprint. It's built in TypeScript end to end: **React 19, Vite and Tailwind CSS 4** in the browser, **Fastify 5, WebSockets and Drizzle ORM** on the server, and **PostgreSQL** for storage and for fanning out events between server instances.

![A board with a friend's live cursor and emoji reactions](docs/board.png)

| Share with a link or QR code    | Friends join with just a name |
| ------------------------------- | ----------------------------- |
| ![Share dialog](docs/share.png) | ![Join page](docs/join.png)   |

| Dark mode                                  | Confetti when something's done         |
| ------------------------------------------ | -------------------------------------- |
| ![Board in dark mode](docs/board-dark.png) | ![Confetti on Done](docs/confetti.png) |

| Card details: covers, reactions, labels | Your boards, each with its own theme |
| --------------------------------------- | ------------------------------------ |
| ![Card dialog](docs/card.png)           | ![Boards dashboard](docs/boards.png) |

## Try it

```bash
docker compose up --build
```

Open http://localhost:8080 and click **Try the live demo**. To see it sync, open a private window, sign in as another demo user (`grace@demo.dev`, password `demo1234`), and open the same board. Or click **Share** and open the invite link in the private window to join as a guest.

Compose starts PostgreSQL, a one-off job that runs migrations and seeds demo data, **two API replicas**, and nginx, which serves the app and load-balances across the replicas. The two windows will usually end up on different replicas, and they still see each other's changes.

## Features

**Together, live**

- **Live cursors.** See everyone's pointer, with their name, as they move around the board.
- **Presence.** See who is online and which card each person has open ("Grace is here").
- **Instant updates** over WebSockets. Every change appears for everyone within milliseconds, and clients that reconnect catch up automatically.
- **Emoji bursts.** Press 1–8 (or use the dock) and the emoji floats up on everyone's screen.

**Sharing**

- **Invite links and QR codes.** Choose "can edit" or "can view", copy the link, or show the QR code to a phone. Links can be reset at any time.
- **Guest accounts.** Someone opening an invite link only types a name. Existing members are never downgraded by a link.
- **Roles.** Owner, editor and viewer, enforced on the server. Viewers can still react to cards.

**Looks and feel**

- **Seven board themes** (Aurora, Sunset, Ocean, Forest, Candy, Midnight, Paper), an emoji icon per board, and a **dark mode** that follows your system.
- **Card covers, labels, reactions,** due dates (overdue ones turn red), assignees and comments.
- **Confetti** when a card lands in a list called "Done", "Complete" or "Shipped", for you and for everyone watching.
- **Smooth drag and drop** for cards and lists, with optimistic updates.

**Getting things done**

- **Conflict detection.** If two people edit the same text at once, the second save is refused and that person chooses whose version to keep.
- **Work-in-progress limits** per list, an **activity log**, and **filters** by text, label or "assigned to me".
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

### Cursors and emoji without touching the database

Cursor positions and emoji bursts are **ephemeral**. They go over the same WebSocket and the same `NOTIFY` channel as other events, but nothing is stored. Each connection is rate-limited on the server (one cursor update per 40 ms, one burst per 250 ms), coordinates are clamped, and bursts must be one of the eight allowed emoji. Cursors are sent in board coordinates (including scroll), so they line up on screens of different sizes, and they disappear when a user leaves or goes idle.

### Invite links and guests

An invite link is a random 144-bit token tied to a board and a role. Each board has at most one active link per role, enforced by a partial unique index (`WHERE revoked_at IS NULL`), so concurrent "create link" clicks can't produce two. Opening a link shows a public preview (board name, emoji, who invited you) and nothing else. Joining with just a name creates a guest account with an unusable random password, which lives as long as its session cookie. Accepting a link never changes the role of someone who is already a member.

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

| Method                  | Path                                            |                                              |
| ----------------------- | ----------------------------------------------- | -------------------------------------------- |
| `POST`                  | `/auth/register`, `/auth/login`, `/auth/logout` | sessions                                     |
| `GET`                   | `/auth/me`                                      | current user                                 |
| `GET` `POST`            | `/boards`                                       | list / create (with template)                |
| `GET` `PATCH` `DELETE`  | `/boards/:id`                                   | full board / rename / delete (owner)         |
| `GET`                   | `/boards/:id/activity`                          | latest 50 entries                            |
| `POST`                  | `/boards/:id/columns`                           | add a list                                   |
| `PATCH` `DELETE`        | `/columns/:id`                                  | rename, WIP limit / delete                   |
| `POST`                  | `/columns/:id/move`                             | `{ beforeId, afterId }`                      |
| `POST`                  | `/boards/:id/cards`                             | add a card                                   |
| `PATCH` `DELETE`        | `/cards/:id`                                    | update (optional `expectedVersion`) / delete |
| `POST`                  | `/cards/:id/move`                               | `{ columnId, beforeId, afterId }`            |
| `GET` `POST`            | `/cards/:id/comments`                           | comments                                     |
| `POST` `PATCH` `DELETE` | `/boards/:id/members[/:userId]`                 | add by email, change role, remove or leave   |
| `POST`                  | `/cards/:id/reactions`                          | toggle an emoji reaction                     |
| `GET` `POST` `DELETE`   | `/boards/:id/invites[/:token]`                  | invite links (owner)                         |
| `GET`                   | `/invites/:token`                               | public preview of an invite                  |
| `POST`                  | `/invites/:token/accept`                        | join the board                               |
| `POST`                  | `/auth/guest`                                   | create a guest account from a name           |
| `GET` (WebSocket)       | `/boards/:id/live?clientId=`                    | event stream for one board                   |
| `GET`                   | `/health`                                       | liveness, instance id, open sockets          |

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

Server tests run against the database in `FLOWBOARD_TEST_DATABASE_URL` (default `postgres://flowboard:flowboard@localhost:5432/flowboard_test`). They cover auth, permissions, ordering, conflicts, WIP limits, invite links, guests, reactions, and the real-time path (events, presence, cursors) across two instances. CI runs everything on every push, then builds the Docker stack and smoke-tests it through nginx.

## Possible next steps

- Turning a guest account into a full account
- Undo for moves and deletes
- Rich text descriptions and file attachments
- Archiving cards instead of deleting them

## License

MIT
