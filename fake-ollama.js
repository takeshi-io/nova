import { createServer } from 'node:http';

// A stand-in for Ollama, only for the tests and scripts/verify. It answers like Ollama 0.34.3.
export const fakeText = 'This answer is made up.';

export const piece = (content, extra = {}) => `${JSON.stringify({
  model: 'fake', message: { role: 'assistant', content, ...extra }, done: false,
})}\n`;

export const end = (reason = 'stop') => `${JSON.stringify({
  model: 'fake', message: { role: 'assistant', content: '' }, done: true, done_reason: reason,
})}\n`;

export function refuse(res, status, error) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error }));
}

function answerAtOnce(body, res) {
  res.write(piece(fakeText.slice(0, 5)));
  res.write(piece(fakeText.slice(5)));
  res.end(end());
}

// respond(body, res, count) decides what happens. count is 1 for the first request.
export async function startFakeOllama({ respond = answerAtOnce, port = 0 } = {}) {
  const requests = [];
  // One promise per request. It resolves to true when Nova closed the connection too early.
  const cutOff = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) body += chunk;
    if (req.method !== 'POST' || req.url !== '/api/chat') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('404 page not found');
    }
    requests.push(JSON.parse(body));
    cutOff.push(new Promise((resolve) => {
      res.on('close', () => resolve(!res.writableFinished));
    }));
    res.setHeader('Content-Type', 'application/x-ndjson');
    await respond(requests.at(-1), res, requests.length);
  });
  await new Promise((resolve, reject) => {
    server.on('error', reject).listen(port, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    cutOff,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

// Started directly, as in scripts/verify: node fake-ollama.js 11434
if (import.meta.main) {
  const { url } = await startFakeOllama({ port: Number(process.argv[2]) });
  console.log(`Fake Ollama listening on ${url}`);
}
