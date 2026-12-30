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

export function createApp() {
  return createServer((req, res) => {
    const path = req.url.split('?')[0];
    const route = Object.hasOwn(routes, path) ? routes[path] : null;
    const [type, body] = route ?? ['text/plain; charset=utf-8', 'Not found'];
    res.writeHead(route ? 200 : 404, { 'Content-Type': type });
    res.end(body);
  });
}
