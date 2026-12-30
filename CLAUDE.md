# nova

A local chatbot that answers questions about your own documents. So far it has a chat page with saved chats, and an AI model in Ollama answers. It doesn't know any documents yet.

## What it does
- The chat page sends a message to `POST /api/chat` and shows the answer while it is being written. The answer comes as one JSON object per line. The last line says what was saved, or what went wrong.
- A message and its answer are saved together, once the answer has ended. Stop, closing the page and stopping Nova keep what was written so far. After a problem nothing is saved, and the text goes back in the box.
- The model gets the earlier messages of the chat too. When they don't fit, the oldest are left out first.
- An answer is at most a quarter of the context length, and never more than 2048 tokens. Nova gives up after 2 minutes without new text.
- The model's thinking is always off, because it can loop for minutes. Thinking text that comes anyway is removed.
- A sidebar lists the saved chats, the one with the latest message first. Chats can be opened, renamed and deleted. A new chat is saved with its first message, which also gives it its name.
- The open chat is in the page address, like `#12`, so a reload keeps it.
- `/api/` refuses requests that come from other websites or use another host name, so they can't read or change the chats.

## Ollama
- It runs on the Mac, not in Docker. Get the model once with `ollama pull qwen3.5:4b`.
- Settings, for `npm start` and for Docker. An empty one counts as not set:
  - `OLLAMA_URL`: `http://localhost:11434`, or `http://host.docker.internal:11434` in Docker
  - `OLLAMA_MODEL`: `qwen3.5:4b`
  - `OLLAMA_NUM_CTX`: the context length in tokens, 8192. At least 2048
- The chats go to whatever `OLLAMA_URL` points at. Another computer's address, or one of Ollama's cloud models, sends them off this Mac.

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
- `app.js`: the routes and the page. `createApp(store, answer, stopping)` returns a server that isn't listening yet. Without a store it keeps chats in memory only
- `ollama.js`: all the Ollama code and its settings. `createAnswerer(settings)` returns the `answer` that `createApp` needs
- `store.js`: all the SQLite code. `openStore(path)` opens the file and creates the tables
- `server.js`: starts the app. Reads `PORT`, `HOST`, `DB_PATH` and the Ollama settings
- `fake-ollama.js`: a stand-in for Ollama, only for the tests and `scripts/verify`
- `app.test.js`, `ollama.test.js`, `store.test.js`: tests, using Node's built-in test runner
- `Dockerfile`, `compose.yaml`: the `web` service. `NOVA_PORT` changes the host port

## Rules
- Work on a branch from `dev`. `main` changes only through a pull request.
- Every behaviour change comes with a test.
- ES modules and Node built-ins only. There are no npm dependencies.
- Add every new runtime file to the `COPY` line in `Dockerfile`.
- Tests listen on port 0, so they never clash. They use a database in memory or in a temporary folder, never the real one.
- Tests and `scripts/verify` use the fake Ollama, never the real one. `createApp` has no default for `answer`, so that no test reaches the real one by accident.
- `scripts/verify` deletes its Compose project's volumes at the end, so it only accepts project names ending in `-verify`. Never give the chat volume in `compose.yaml` a fixed `name:`, or the checks would share it with the real project.
- Commit subjects are one short sentence starting with a verb, like "Add minimal Nova web server".
