import { join } from 'node:path';
import { createApp } from './app.js';
import { openStore } from './store.js';

const port = Number(process.env.PORT ?? 47820);
const host = process.env.HOST ?? '127.0.0.1';
// Also for an empty DB_PATH: SQLite would use a temporary database and lose the chats.
const dbPath = process.env.DB_PATH || join(import.meta.dirname, 'data', 'nova.db');

// Stops here with an error when the file can't be opened, instead of running without saving.
const store = openStore(dbPath);

const server = createApp(store).listen(port, host, () => {
  console.log(`Nova listening on http://${host}:${server.address().port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => {
    store.close();
    process.exit(0);
  }));
}
