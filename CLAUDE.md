# nova

A local chatbot that answers questions about your own documents. So far it is only a web server with a page and a health check.

## Commands
- Start: `docker compose up --build -d`, or `npm start` with Node 26+. Opens on http://localhost:47820
- Check everything: `scripts/verify` (needs Docker)
- Tests: `npm test`
- One test: `node --test app.test.js`

## Structure
- `app.js`: the routes and the page. `createApp()` returns a server that isn't listening yet
- `server.js`: starts the app. Reads `PORT` and `HOST`
- `app.test.js`: tests, using Node's built-in test runner
- `Dockerfile`, `compose.yaml`: the `web` service. `NOVA_PORT` changes the host port

## Rules
- Work on a branch from `dev`. `main` changes only through a pull request.
- Every behaviour change comes with a test.
- ES modules and Node built-ins only. There are no npm dependencies.
- Add every new runtime file to the `COPY` line in `Dockerfile`.
- Tests listen on port 0, so they never clash.
- Commit subjects are one short sentence starting with a verb, like "Add minimal Nova web server".
