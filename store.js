import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MAX_FIRST_TITLE_LENGTH = 60;

// AUTOINCREMENT never gives out the id of a deleted chat again, so an old tab can't
// write into a different chat.
const schema = `
  CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
    sender TEXT NOT NULL CHECK (sender IN ('you', 'nova')),
    text TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS messages_by_chat ON messages (chat_id, id);
`;

function titleFrom(message) {
  // Spreading splits by code point, so a cut can't break an emoji in half.
  const letters = [...message.trim().replace(/\s+/g, ' ')];
  if (letters.length <= MAX_FIRST_TITLE_LENGTH) return letters.join('');
  return `${letters.slice(0, MAX_FIRST_TITLE_LENGTH - 1).join('').trimEnd()}…`;
}

// Opens the database file, and creates it when it is missing. ':memory:' keeps nothing.
export function openStore(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(schema);

  const chats = db.prepare(`
    SELECT id, title FROM chats
    ORDER BY (SELECT max(id) FROM messages WHERE chat_id = chats.id) DESC
  `);
  const chat = db.prepare('SELECT id, title FROM chats WHERE id = ?');
  const messages = db.prepare('SELECT sender, text FROM messages WHERE chat_id = ? ORDER BY id');
  const addChat = db.prepare('INSERT INTO chats (title) VALUES (?) RETURNING id, title');
  const addMessage = db.prepare('INSERT INTO messages (chat_id, sender, text) VALUES (?, ?, ?)');
  const rename = db.prepare('UPDATE chats SET title = ? WHERE id = ? RETURNING id, title');
  const remove = db.prepare('DELETE FROM chats WHERE id = ?');

  return {
    // The chat with the latest message comes first.
    list: () => chats.all(),

    get(id) {
      const found = chat.get(id);
      return found ? { ...found, messages: messages.all(id) } : null;
    },

    // Saves both or neither. Without an id it starts a new chat.
    add(id, message, reply) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const target = id === null ? addChat.get(titleFrom(message)) : chat.get(id);
        if (target) {
          addMessage.run(target.id, 'you', message);
          addMessage.run(target.id, 'nova', reply);
        }
        db.exec('COMMIT');
        return target ?? null;
      } catch (error) {
        // SQLite has already rolled back by itself after some errors, such as a full disk.
        if (db.isTransaction) db.exec('ROLLBACK');
        throw error;
      }
    },

    rename: (id, title) => rename.get(title, id) ?? null,
    remove: (id) => remove.run(id).changes > 0,
    close: () => db.close(),
  };
}
