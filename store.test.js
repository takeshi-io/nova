import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openStore } from './store.js';

function memoryStore(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  return store;
}

const titles = (store) => store.list().map((chat) => chat.title);

test('saves a message and its reply in a new chat, then adds to that chat', (t) => {
  const store = memoryStore(t);

  const chat = store.add(null, 'Hello', 'Hi');
  assert.equal(chat.title, 'Hello');
  assert.deepEqual(store.add(chat.id, 'Two\nlines', 'Yes'), chat);

  const saved = store.get(chat.id);
  assert.equal(saved.id, chat.id);
  assert.equal(saved.title, 'Hello');
  assert.deepEqual(saved.messages.map(({ sender, text }) => [sender, text]), [
    ['you', 'Hello'],
    ['nova', 'Hi'],
    ['you', 'Two\nlines'],
    ['nova', 'Yes'],
  ]);
  assert.equal(store.list().length, 1);
});

test('names a chat from its first message', (t) => {
  const store = memoryStore(t);
  const title = (message) => store.add(null, message, 'Hi').title;

  assert.equal(title('  One\n\n two\t three  '), 'One two three');
  assert.equal(title('a'.repeat(60)), 'a'.repeat(60));
  assert.equal(title('a'.repeat(61)), `${'a'.repeat(59)}…`);
  // Each emoji is two JavaScript characters. Cutting between them would break it.
  assert.equal(title('😀'.repeat(60)), '😀'.repeat(60));
  assert.equal(title('😀'.repeat(61)), `${'😀'.repeat(59)}…`);
});

test('lists the chat with the latest message first', (t) => {
  const store = memoryStore(t);
  const first = store.add(null, 'First', 'Hi');
  store.add(null, 'Second', 'Hi');
  assert.deepEqual(titles(store), ['Second', 'First']);

  store.add(first.id, 'More', 'Hi');
  assert.deepEqual(titles(store), ['First', 'Second']);
});

test('renames a chat without moving it', (t) => {
  const store = memoryStore(t);
  const first = store.add(null, 'First', 'Hi');
  store.add(null, 'Second', 'Hi');

  assert.deepEqual({ ...store.rename(first.id, 'Plans') }, { id: first.id, title: 'Plans' });
  assert.deepEqual(titles(store), ['Second', 'Plans']);
  assert.equal(store.get(first.id).title, 'Plans');
});

test('deletes a chat with its messages and never uses its id again', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'nova-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const path = join(folder, 'new', 'nova.db');
  let store = openStore(path);
  const kept = store.add(null, 'Kept', 'Hi');
  const gone = store.add(null, 'Gone', 'Hi');

  assert.equal(store.remove(gone.id), true);
  assert.equal(store.get(gone.id), null);
  assert.deepEqual(titles(store), ['Kept']);

  // Read the file directly: no message of the deleted chat may be left behind.
  store.close();
  const file = new DatabaseSync(path);
  const owners = file.prepare('SELECT DISTINCT chat_id FROM messages').all().map((row) => row.chat_id);
  file.close();
  assert.deepEqual(owners, [kept.id]);

  // The id stays unused after a restart too.
  store = openStore(path);
  t.after(() => store.close());
  assert.ok(store.add(null, 'Next', 'Hi').id > gone.id);
  assert.equal(store.get(kept.id).title, 'Kept');
});

test('says so when a chat does not exist', (t) => {
  const store = memoryStore(t);

  assert.equal(store.get(5), null);
  assert.equal(store.add(5, 'Hello', 'Hi'), null);
  assert.equal(store.rename(5, 'Plans'), null);
  assert.equal(store.remove(5), false);
  assert.deepEqual(store.list(), []);
});

test('saves nothing when a write fails halfway', (t) => {
  const store = memoryStore(t);

  // The message goes in first, then the missing reply is refused.
  assert.throws(() => store.add(null, 'Hello', null));
  assert.deepEqual(store.list(), []);

  const chat = store.add(null, 'Hello', 'Hi');
  assert.throws(() => store.add(chat.id, 'More', null));
  assert.equal(store.get(chat.id).messages.length, 2);
});

test('says so when a rename cannot be saved, and keeps the old name', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'nova-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const path = join(folder, 'nova.db');
  const store = openStore(path);
  t.after(() => store.close());
  const { id } = store.add(null, 'Hello', 'Hi');

  // While another connection is reading, SQLite can start the change but not save it.
  const reader = new DatabaseSync(path);
  t.after(() => reader.close());
  reader.exec('BEGIN');
  reader.prepare('SELECT * FROM chats').all();
  assert.throws(() => store.rename(id, 'Plans'), /locked/);
  reader.exec('COMMIT');

  assert.deepEqual(titles(store), ['Hello']);
  assert.equal(store.rename(id, 'Plans').title, 'Plans');
});
