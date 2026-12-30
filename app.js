import { createServer } from 'node:http';

const MAX_MESSAGE_LENGTH = 4000;
const MAX_BODY_BYTES = 64 * 1024;

const page = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Nova</title>
  </head>
  <body>
    <h1>Nova</h1>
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
