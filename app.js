import { createServer } from 'node:http';
import { openStore } from './store.js';

const MAX_MESSAGE_LENGTH = 4000;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_TITLE_LENGTH = 100;
const MAX_ANSWER_ID_LENGTH = 100;
const LOCAL_NAMES = ['localhost', '127.0.0.1', '[::1]'];

const page = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Nova</title>
    <style>
      :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
      * { box-sizing: border-box; }
      body { display: grid; grid-template-columns: 16rem minmax(0, 1fr); height: 100dvh; margin: 0; }
      nav, main { display: flex; flex-direction: column; gap: 0.75rem; min-height: 0; padding: 1rem; }
      nav { border-right: 1px solid GrayText; }
      main { width: 100%; max-width: 42rem; margin: 0 auto; }
      h1 { margin: 0; font-size: 1.25rem; }
      ul { flex: 1; display: flex; flex-direction: column; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
      #chats { gap: 0.25rem; }
      #chats li { display: flex; align-items: center; flex-shrink: 0; }
      #chats a { flex: 1; overflow: hidden; padding: 0.5rem; border-radius: 0.5rem; color: inherit; text-decoration: none; text-overflow: ellipsis; white-space: nowrap; }
      #chats a:hover { text-decoration: underline; }
      #chats a[aria-current] { background: Highlight; color: HighlightText; }
      #chats button { padding: 0.25rem 0.5rem; border: 0; background: none; color: inherit; cursor: pointer; }
      #messages { gap: 0.5rem; }
      #messages li { max-width: 80%; padding: 0.5rem 0.75rem; border: 1px solid GrayText; border-radius: 0.75rem; white-space: pre-wrap; overflow-wrap: anywhere; }
      #messages li.you { align-self: flex-end; background: Highlight; color: HighlightText; }
      #messages li.nova { align-self: flex-start; }
      #error { margin: 0; color: light-dark(#b00020, #ff8a80); }
      #note { margin: 0; }
      #error:empty, #note:empty { display: none; }
      form { display: grid; grid-template-columns: 1fr auto; gap: 0.25rem 0.5rem; }
      label { grid-column: 1 / -1; }
      textarea, button { padding: 0.5rem 0.75rem; font: inherit; }
      textarea { resize: vertical; }
      @media (max-width: 40rem) {
        body { grid-template: auto minmax(0, 1fr) / minmax(0, 1fr); }
        nav { max-height: 35dvh; border-right: 0; border-bottom: 1px solid GrayText; }
      }
    </style>
  </head>
  <body>
    <nav aria-label="Chats">
      <h1>Nova</h1>
      <button id="new" type="button">New chat</button>
      <ul id="chats"></ul>
    </nav>
    <main>
      <ul id="messages" aria-label="Messages" aria-live="polite"></ul>
      <p id="error" role="alert"></p>
      <p id="note" role="status"></p>
      <form id="chat">
        <label for="message">Your message</label>
        <textarea id="message" rows="2" autofocus></textarea>
        <button id="send">Send</button>
        <button id="stop" type="button" hidden>Stop</button>
      </form>
    </main>
    <script>
      const form = document.getElementById('chat');
      const box = document.getElementById('message');
      const send = document.getElementById('send');
      const list = document.getElementById('messages');
      const stop = document.getElementById('stop');
      const error = document.getElementById('error');
      const note = document.getElementById('note');
      const chatList = document.getElementById('chats');

      let chats = [];
      // The open chat, as text from the address. Empty for a new chat that isn't saved yet.
      let openId = '';
      let loading = false;
      // The open chat exists but couldn't be loaded, so its messages aren't shown.
      let failed = false;
      // Goes up each time a chat is loaded, so an answer that arrives later can tell.
      let view = 0;
      // Goes up only when the person opens a chat, not when the page loads one again by itself.
      let timesOpened = 0;
      // The message that is being answered and the text so far. null when there is none.
      let pending = null;

      // textContent keeps any HTML in a message as plain text.
      function show(sender, text) {
        const item = document.createElement('li');
        item.className = sender;
        item.textContent = text;
        list.append(item);
        return item;
      }

      // A new chat has no id yet. It is still the same one until the person opens a chat.
      function pendingIsHere() {
        if (!pending || pending.chatId !== openId) return false;
        return openId !== '' || pending.opened === timesOpened;
      }

      function showPending() {
        pending.items = [show('you', pending.message), show('nova', pending.text || '…')];
      }

      // Adds a new piece. When another chat is shown, the item isn't on the page any more.
      function addText(text) {
        const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
        pending.text += text;
        pending.items[1].textContent = pending.text;
        if (atEnd) list.scrollTop = list.scrollHeight;
      }

      // While an answer is on its way, the box is empty and read-only. So when the text comes back
      // after a problem, it doesn't overwrite anything.
      function setWaiting(waiting) {
        send.disabled = waiting;
        send.hidden = waiting;
        stop.hidden = !waiting;
        box.readOnly = waiting;
        // Screen readers wait until the answer has ended.
        list.setAttribute('aria-busy', String(waiting));
      }

      function button(symbol, name, onClick) {
        const item = document.createElement('button');
        item.textContent = symbol;
        item.title = name;
        item.setAttribute('aria-label', name);
        item.addEventListener('click', onClick);
        return item;
      }

      function showChats() {
        chatList.replaceChildren(...chats.map((chat) => {
          const link = document.createElement('a');
          link.href = '#' + chat.id;
          link.textContent = chat.title;
          link.title = chat.title;
          if (String(chat.id) === openId) link.setAttribute('aria-current', 'page');
          // Clicking the open chat doesn't change the address, but it must still load again:
          // the last try may have failed.
          link.addEventListener('click', () => {
            if (location.hash === '#' + chat.id) return openChat();
          });
          const row = document.createElement('li');
          row.append(
            link,
            button('✎', 'Rename ' + chat.title, () => rename(chat)),
            button('✕', 'Delete ' + chat.title, () => remove(chat)),
          );
          return row;
        }));
      }

      async function call(method, path, data) {
        try {
          const res = await fetch(path, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: data && JSON.stringify(data),
          });
          const answer = await res.json();
          return res.status === 404 ? { ...answer, missing: true } : answer;
        } catch {
          return { error: "Nova can't be reached. Try again." };
        }
      }

      // Sends a message. Calls onText for each piece of the answer, and returns the last line.
      async function ask(data, onText) {
        try {
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
          });
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let rest = '';
          let last = {};
          for (let done = false; !done;) {
            const part = await reader.read();
            done = part.done;
            rest += decoder.decode(part.value, { stream: !done });
            const lines = rest.split('\\n');
            // The last line may still be incomplete.
            rest = done ? '' : lines.pop();
            for (const line of lines) {
              if (line === '') continue;
              last = JSON.parse(line);
              if (last.text) onText(last.text);
            }
          }
          if (last.error || last.chat || last.stopped) return last;
        } catch {
          // The same as an answer without its last line: the connection broke.
        }
        return { error: "Nova can't be reached. Try again." };
      }

      // For when the person opens a chat. The page also calls load by itself, and that must not
      // clear an error: it stays until the person does something next.
      function openChat() {
        timesOpened += 1;
        error.textContent = '';
        note.textContent = '';
        return load();
      }

      // Shows the chat that the address names, and brings the sidebar up to date.
      async function load() {
        const current = ++view;
        loading = true;
        openId = location.hash.slice(1);
        showChats();
        const [saved, opened] = await Promise.all([
          call('GET', '/api/chats'),
          openId ? call('GET', '/api/chats/' + encodeURIComponent(openId)) : { messages: [] },
        ]);
        if (current !== view) return;
        loading = false;
        failed = Boolean(opened.error) && !opened.missing;
        if (opened.missing) {
          openId = '';
          history.replaceState(null, '', location.pathname);
        }
        // An error that is already there came from something the person did meanwhile.
        error.textContent ||= opened.error ?? saved.error ?? '';
        chats = saved.chats ?? chats;
        showChats();
        list.replaceChildren();
        for (const { sender, text } of opened.messages ?? []) show(sender, text);
        if (!failed && pendingIsHere()) showPending();
        list.scrollTop = list.scrollHeight;
        box.focus();
      }

      async function rename(chat) {
        const title = prompt('New name for this chat', chat.title);
        if (title === null) return;
        error.textContent = '';
        const answer = await call('PATCH', '/api/chats/' + chat.id, { title });
        await finishChange(answer);
      }

      async function remove(chat) {
        if (!confirm('Delete "' + chat.title + '"? This cannot be undone.')) return;
        error.textContent = '';
        const answer = await call('DELETE', '/api/chats/' + chat.id);
        if (!answer.error && String(chat.id) === openId) history.replaceState(null, '', location.pathname);
        await finishChange(answer);
      }

      // A missing chat was deleted in another tab, so the sidebar has to catch up as well.
      async function finishChange(answer) {
        if (!answer.error || answer.missing) await load();
        if (answer.error) error.textContent = answer.error;
      }

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (send.disabled || loading) return;
        // Sending now would show only the new message, as if the older ones were lost.
        if (failed) {
          error.textContent = "This chat didn't load, so nothing was sent. Click it in the list to try again.";
          return;
        }
        error.textContent = '';
        note.textContent = '';
        const message = box.value;
        const current = view;
        const before = timesOpened;
        const isNew = !openId;
        pending = { id: crypto.randomUUID(), message, text: '', chatId: openId, opened: before, items: [] };
        box.value = '';
        setWaiting(true);
        showPending();
        list.scrollTop = list.scrollHeight;
        box.focus();
        const answer = await ask({ message, chatId: openId ? Number(openId) : null, answerId: pending.id }, addText);
        const { items } = pending;
        pending = null;
        setWaiting(false);
        if (answer.error || answer.stopped) {
          for (const item of items) item.remove();
          box.value = message;
          if (answer.error) error.textContent = answer.error;
        } else {
          // The page loaded a chat meanwhile. The message is saved in the chat it was sent to.
          if (current !== view) {
            // The person is still in the new chat, which only now has an id.
            if (isNew && before === timesOpened) history.replaceState(null, '', '#' + answer.chat.id);
            await load();
          } else {
            openId = String(answer.chat.id);
            history.replaceState(null, '', '#' + openId);
            chats = [answer.chat, ...chats.filter((chat) => chat.id !== answer.chat.id)];
            showChats();
            items[1].textContent = answer.reply;
          }
          if (answer.end === 'length' && String(answer.chat.id) === openId) {
            note.textContent = 'This answer was cut off because it reached the maximum length.';
          }
        }
        box.focus();
      });

      stop.addEventListener('click', async () => {
        if (!pending) return;
        const answer = await call('POST', '/api/chat/stop', { answerId: pending.id });
        if (answer.error) error.textContent = answer.error;
      });

      document.getElementById('new').addEventListener('click', () => {
        if (location.hash) history.pushState(null, '', location.pathname);
        return openChat();
      });

      // Clicking a chat and the Back button both change the address.
      addEventListener('hashchange', openChat);

      box.addEventListener('keydown', (event) => {
        // Enter that confirms a word in an input method must not send. Safari marks it with 229.
        const composing = event.isComposing || event.keyCode === 229;
        if (event.key !== 'Enter' || event.shiftKey || composing) return;
        event.preventDefault();
        // Holding Enter repeats it. Only the first press sends.
        if (!event.repeat) form.requestSubmit();
      });

      load();
    </script>
  </body>
</html>
`;

const routes = {
  '/': ['text/html; charset=utf-8', page],
  '/health': ['application/json', JSON.stringify({ status: 'ok' })],
};

function sendJson(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(data));
}

// An answer is sent as one JSON object per line. The status goes out with the first line.
function sendLine(res, data) {
  if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  res.write(`${JSON.stringify(data)}\n`);
}

// The end of any request. After the first line of an answer, it becomes the last line.
function finish(res, status, data) {
  if (!res.headersSent) return sendJson(res, status, data);
  sendLine(res, data);
  res.end();
}

// Returns null when the body is too big. The rest is still read, but thrown away:
// stopping early would cut the connection before the sender sees the error.
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    else chunks.length = 0;
  }
  return size <= MAX_BODY_BYTES ? Buffer.concat(chunks).toString() : null;
}

// Returns undefined when the body isn't valid JSON.
function parseJson(body) {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

function refuseMethod(res, allow) {
  sendJson(res, 405, { error: `Use ${allow} here.` }, { Allow: allow });
}

function refuseMissing(res) {
  finish(res, 404, { error: 'That chat no longer exists.' });
}

const isAnswerId = (id) => typeof id === 'string' && id !== '' && id.length <= MAX_ANSWER_ID_LENGTH;

function refuseAnswerId(res) {
  sendJson(res, 400, { error: `The "answerId" must be a new text of 1 to ${MAX_ANSWER_ID_LENGTH} characters.` });
}

async function chat(req, res, { store, answer, running, stopping }) {
  if (req.method !== 'POST') return refuseMethod(res, 'POST');
  const tooLong = { error: 'That message is too long. The limit is 4,000 characters.' };
  const body = await readBody(req);
  if (body === null) return sendJson(res, 413, tooLong);

  const { message, chatId = null, answerId } = parseJson(body) ?? {};
  if (typeof message !== 'string') {
    return sendJson(res, 400, { error: 'Send JSON with a "message" text.' });
  }
  if (message.length > MAX_MESSAGE_LENGTH) return sendJson(res, 413, tooLong);
  if (message.trim() === '') return sendJson(res, 400, { error: 'Write a message first.' });
  if (chatId !== null && !(Number.isInteger(chatId) && chatId > 0)) {
    return sendJson(res, 400, { error: 'The "chatId" must be a positive whole number.' });
  }

  if (answerId !== undefined && (!isAnswerId(answerId) || running.has(answerId))) return refuseAnswerId(res);

  const earlier = chatId === null ? [] : store.get(chatId)?.messages;
  if (!earlier) return refuseMissing(res);

  const stop = new AbortController();
  // The page was closed or reloaded. After a finished answer this does nothing.
  res.on('close', () => stop.abort());
  if (answerId !== undefined) running.set(answerId, stop);
  const signal = AbortSignal.any([stop.signal, stopping]);
  let reply = '';
  let end = 'stopped';
  try {
    for await (const part of answer([...earlier, { sender: 'you', text: message }], signal)) {
      if (part.end) end = part.end;
      else {
        reply += part.text;
        sendLine(res, { text: part.text });
      }
    }
  } catch (error) {
    if (!signal.aborted) {
      // Without a status it is a bug, not one of the known problems.
      if (!error.status) throw error;
      if (error.reason) console.error(`Ollama: ${error.reason}`);
      return finish(res, error.status, { error: error.message });
    }
  } finally {
    running.delete(answerId);
  }
  // Stopped before the first text, so there is nothing to save.
  if (reply === '') return sendJson(res, 200, { stopped: true });
  const saved = store.add(chatId, message, reply);
  if (!saved) return refuseMissing(res);
  finish(res, 200, { reply, chat: saved, end });
}

async function stopAnswer(req, res, { running }) {
  if (req.method !== 'POST') return refuseMethod(res, 'POST');
  const { answerId } = parseJson(await readBody(req)) ?? {};
  if (!isAnswerId(answerId)) return refuseAnswerId(res);
  const stop = running.get(answerId);
  stop?.abort();
  sendJson(res, 200, { stopped: Boolean(stop) });
}

async function rename(req, res, store, id) {
  const tooLong = { error: 'That name is too long. The limit is 100 characters.' };
  const body = await readBody(req);
  if (body === null) return sendJson(res, 413, tooLong);

  const { title } = parseJson(body) ?? {};
  const name = typeof title === 'string' ? title.trim() : '';
  if (name === '') return sendJson(res, 400, { error: 'Write a name for the chat.' });
  // Counted by code point, like the automatic names, so an emoji is one.
  if ([...name].length > MAX_TITLE_LENGTH) return sendJson(res, 413, tooLong);

  const renamed = store.rename(id, name);
  if (!renamed) return refuseMissing(res);
  sendJson(res, 200, renamed);
}

async function savedChat(req, res, store, idText) {
  if (!['GET', 'PATCH', 'DELETE'].includes(req.method)) return refuseMethod(res, 'GET, PATCH, DELETE');
  if (!/^[1-9]\d*$/.test(idText)) return refuseMissing(res);
  const id = Number(idText);
  if (req.method === 'PATCH') return rename(req, res, store, id);
  if (req.method === 'DELETE') {
    return store.remove(id) ? sendJson(res, 200, { id }) : refuseMissing(res);
  }
  const found = store.get(id);
  return found ? sendJson(res, 200, found) : refuseMissing(res);
}

// Other websites open in the same browser can send requests here too. The name check also
// stops a site that points its own address at this computer to read the answers.
function isFromNova({ headers: { host = '', origin } }) {
  if (!LOCAL_NAMES.includes(host.replace(/:\d+$/, ''))) return false;
  return origin === undefined || origin.replace(/^https?:\/\//, '') === host;
}

async function api(req, res, nova, path) {
  const { store } = nova;
  if (!isFromNova(req)) return sendJson(res, 403, { error: 'Open Nova on this computer to use it.' });
  if (path === '/api/chat') return chat(req, res, nova);
  if (path === '/api/chat/stop') return stopAnswer(req, res, nova);
  if (path === '/api/chats') {
    if (req.method !== 'GET') return refuseMethod(res, 'GET');
    return sendJson(res, 200, { chats: store.list() });
  }
  if (path.startsWith('/api/chats/')) {
    return savedChat(req, res, store, path.slice('/api/chats/'.length));
  }
  sendJson(res, 404, { error: 'Not found' });
}

// answer(messages, signal) makes the answers, like the one from createAnswerer in ollama.js. There
// is no default, so the tests can't reach the real Ollama by accident. When the stopping signal is
// aborted, every running answer ends as if the person had stopped it.
export function createApp(store = openStore(':memory:'), answer, stopping = new AbortController().signal) {
  // The answers being written, by answerId.
  const running = new Map();
  const nova = { store, answer, running, stopping };
  return createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path.startsWith('/api/')) {
      api(req, res, nova, path).catch((error) => {
        // Reading fails when the sender disconnects. Close only that connection.
        if (!req.complete) return res.destroy();
        console.error(error);
        finish(res, 500, { error: "Nova couldn't read or save your chats. Try again." });
      });
      return;
    }
    const route = Object.hasOwn(routes, path) ? routes[path] : null;
    const [type, body] = route ?? ['text/plain; charset=utf-8', 'Not found'];
    res.writeHead(route ? 200 : 404, { 'Content-Type': type });
    res.end(body);
  });
}
