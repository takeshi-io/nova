# nova

A local chatbot that answers questions about your own documents. So far it has a chat page with saved chats, and every message gets the same fixed reply. There is no AI yet.

## What it does
- The chat page sends a message to `POST /api/chat` and shows the reply. `reply(message)` in `app.js` is the only place that makes replies.
- A sidebar lists the saved chats, the one with the latest message first. Chats can be opened, renamed and deleted. A new chat is saved with its first message, which also gives it its name.
- The open chat is in the page address, like `#12`, so a reload keeps it.
- `/api/` refuses requests that come from other websites or use another host name, so they can't read or change the chats.

## Data
- Everything is in one SQLite file, set by `DB_PATH`. With `npm start` it is `data/nova.db`. In Docker it is `/data/nova.db`, on the `data` volume. An empty `DB_PATH` counts as not set.
- The two don't share chats.
- Rebuilding the container keeps the chats. `docker compose down --volumes` deletes all of them, and there is no backup.
- Git and the Docker image leave out `data/` and files ending in `.db`, `.db-wal`, `.db-shm` or `.db-journal`. Keep one of these endings when you change `DB_PATH`.

## Commands
- Start: `docker compose up --build -d`, or `npm start` with Node 26+. Opens on http://localhost:47820
- Check everything: `scripts/verify` (needs Docker)
- Tests: `npm test`
- One test file: `node --test app.test.js`

## Structure
- `app.js`: the routes and the page. `createApp(store)` returns a server that isn't listening yet. Without a store it keeps chats in memory only
- `store.js`: all the SQLite code. `openStore(path)` opens the file and creates the tables
- `server.js`: starts the app. Reads `PORT`, `HOST` and `DB_PATH`
- `app.test.js`, `store.test.js`: tests, using Node's built-in test runner
- `Dockerfile`, `compose.yaml`: the `web` service. `NOVA_PORT` changes the host port

## Rules
- Work on a branch from `dev`. `main` changes only through a pull request.
- Every behaviour change comes with a test.
- ES modules and Node built-ins only. There are no npm dependencies.
- Add every new runtime file to the `COPY` line in `Dockerfile`.
- Tests listen on port 0, so they never clash. They use a database in memory or in a temporary folder, never the real one.
- `scripts/verify` deletes its Compose project's volumes at the end, so it only accepts project names ending in `-verify`. Never give the chat volume in `compose.yaml` a fixed `name:`, or the checks would share it with the real project.
- Commit subjects are one short sentence starting with a verb, like "Add minimal Nova web server".
