import { join } from 'node:path';
import { createApp } from './app.js';
import { createAnswerer, readSettings } from './ollama.js';
import { openStore } from './store.js';

const port = Number(process.env.PORT ?? 47820);
const host = process.env.HOST ?? '127.0.0.1';
// Also for an empty DB_PATH: SQLite would use a temporary database and lose the chats.
const dbPath = process.env.DB_PATH || join(import.meta.dirname, 'data', 'nova.db');

// Stops here with an error when a setting is wrong. Ollama itself may be off: it is asked only when
// someone sends a message.
const answer = createAnswerer(readSettings(process.env));

// Stops here with an error when the file can't be opened, instead of running without saving.
const store = openStore(dbPath);

const stopping = new AbortController();
const server = createApp(store, answer, stopping.signal).listen(port, host, () => {
  console.log(`Nova listening on http://${host}:${server.address().port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    // Ctrl+C can arrive twice with npm start. The second one must not cut off the saving.
    if (stopping.signal.aborted) return;
    // Ends the running answers, which saves what was written so far.
    stopping.abort();
    server.close(() => {
      store.close();
      process.exit(0);
    });
    // For a connection that never ends by itself. The answers are saved long before.
    setTimeout(() => server.closeAllConnections(), 2000).unref();
  });
}
