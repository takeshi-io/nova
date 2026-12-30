import { createServer } from 'node:http';

const MAX_MESSAGE_LENGTH = 4000;
const MAX_BODY_BYTES = 64 * 1024;

const page = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Nova</title>
    <style>
      :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
      * { box-sizing: border-box; }
      body { display: flex; flex-direction: column; gap: 0.75rem; height: 100dvh; max-width: 42rem; margin: 0 auto; padding: 1rem; }
      h1 { margin: 0; font-size: 1.25rem; }
      ul { flex: 1; display: flex; flex-direction: column; gap: 0.5rem; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
      li { max-width: 80%; padding: 0.5rem 0.75rem; border: 1px solid GrayText; border-radius: 0.75rem; white-space: pre-wrap; overflow-wrap: anywhere; }
      li.you { align-self: flex-end; background: Highlight; color: HighlightText; }
      li.nova { align-self: flex-start; }
      #error { margin: 0; color: light-dark(#b00020, #ff8a80); }
      #error:empty { display: none; }
      form { display: grid; grid-template-columns: 1fr auto; gap: 0.25rem 0.5rem; }
      label { grid-column: 1 / -1; }
      textarea, button { padding: 0.5rem 0.75rem; font: inherit; }
      textarea { resize: vertical; }
    </style>
  </head>
  <body>
    <h1>Nova</h1>
    <ul id="messages" aria-label="Messages" aria-live="polite"></ul>
    <p id="error" role="alert"></p>
    <form id="chat">
      <label for="message">Your message</label>
      <textarea id="message" rows="2" autofocus></textarea>
      <button id="send">Send</button>
    </form>
    <script>
      const form = document.getElementById('chat');
      const box = document.getElementById('message');
      const send = document.getElementById('send');
      const list = document.getElementById('messages');
      const error = document.getElementById('error');

      // textContent keeps any HTML in a message as plain text.
      function show(sender, text) {
        const item = document.createElement('li');
        item.className = sender;
        item.textContent = text;
        list.append(item);
      }

      async function post(message) {
        try {
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message }),
          });
          return await res.json();
        } catch {
          return { error: "Nova can't be reached. Try again." };
        }
      }

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (send.disabled) return;
        send.disabled = true;
        // Read-only while waiting, so nothing typed meanwhile is lost when the box is emptied.
        box.readOnly = true;
        const message = box.value;
        const answer = await post(message);
        if (answer.error) {
          error.textContent = answer.error;
        } else {
          error.textContent = '';
          show('you', message);
          show('nova', answer.reply);
          list.scrollTop = list.scrollHeight;
          box.value = '';
        }
        send.disabled = false;
        box.readOnly = false;
        box.focus();
      });

      box.addEventListener('keydown', (event) => {
        // Enter that confirms a word in an input method must not send. Safari marks it with 229.
        const composing = event.isComposing || event.keyCode === 229;
        if (event.key !== 'Enter' || event.shiftKey || composing) return;
        event.preventDefault();
        form.requestSubmit();
      });
    </script>
  </body>
</html>
`;

const routes = {
  '/': ['text/html; charset=utf-8', page],
  '/health': ['application/json', JSON.stringify({ status: 'ok' })],
};

// The only place that makes replies. Swap this for the real AI. It may be async.
function reply(message) {
  return "I can't answer questions yet, but your message arrived.";
}

function sendJson(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(data));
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

function parseMessage(body) {
  try {
    return JSON.parse(body)?.message;
  } catch {
    return undefined;
  }
}

async function chat(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Use POST to send a message.' }, { Allow: 'POST' });
  }
  const tooLong = { error: 'That message is too long. The limit is 4,000 characters.' };
  const body = await readBody(req);
  if (body === null) return sendJson(res, 413, tooLong);

  const message = parseMessage(body);
  if (typeof message !== 'string') {
    return sendJson(res, 400, { error: 'Send JSON with a "message" text.' });
  }
  if (message.length > MAX_MESSAGE_LENGTH) return sendJson(res, 413, tooLong);
  if (message.trim() === '') return sendJson(res, 400, { error: 'Write a message first.' });

  sendJson(res, 200, { reply: await reply(message) });
}

export function createApp() {
  return createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/api/chat') {
      // Reading fails when the sender disconnects. Close only that connection.
      chat(req, res).catch(() => res.destroy());
      return;
    }
    const route = Object.hasOwn(routes, path) ? routes[path] : null;
    const [type, body] = route ?? ['text/plain; charset=utf-8', 'Not found'];
    res.writeHead(route ? 200 : 404, { 'Content-Type': type });
    res.end(body);
  });
}
