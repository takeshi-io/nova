import { createServer } from 'node:http';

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

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}

async function chat(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Use POST to send a message.' }, { Allow: 'POST' });
  }
  const { message } = JSON.parse(await readBody(req));
  sendJson(res, 200, { reply: await reply(message) });
}

export function createApp() {
  return createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/api/chat') return chat(req, res);
    const route = Object.hasOwn(routes, path) ? routes[path] : null;
    const [type, body] = route ?? ['text/plain; charset=utf-8', 'Not found'];
    res.writeHead(route ? 200 : 404, { 'Content-Type': type });
    res.end(body);
  });
}
