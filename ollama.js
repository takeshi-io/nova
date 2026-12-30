const DEFAULT_URL = 'http://localhost:11434';
const DEFAULT_MODEL = 'qwen3.5:4b';
const DEFAULT_CONTEXT_LENGTH = 8192;
const MIN_CONTEXT_LENGTH = 2048;
const MAX_ANSWER_TOKENS = 2048;
// How long to wait for new answer text, in milliseconds.
const TIME_LIMIT = 2 * 60 * 1000;

// Its message can be shown to the person. The reason, when there is one, is for the log.
class AnswerError extends Error {
  constructor(status, message, reason) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

const failed = (reason) => new AnswerError(502, "Ollama couldn't finish the answer. Try again.", reason);

// An empty setting counts as not set, like an empty DB_PATH.
export function readSettings(env) {
  const url = env.OLLAMA_URL || DEFAULT_URL;
  if (!['http:', 'https:'].includes(URL.parse(url)?.protocol)) {
    throw new Error('OLLAMA_URL must be an address that starts with http:// or https://.');
  }
  const contextLength = env.OLLAMA_NUM_CTX || String(DEFAULT_CONTEXT_LENGTH);
  if (!/^\d+$/.test(contextLength) || !Number.isSafeInteger(Number(contextLength))
    || Number(contextLength) < MIN_CONTEXT_LENGTH) {
    throw new Error(`OLLAMA_NUM_CTX must be a whole number of at least ${MIN_CONTEXT_LENGTH}.`);
  }
  return { url, model: env.OLLAMA_MODEL || DEFAULT_MODEL, contextLength: Number(contextLength) };
}

// Only an estimate: the real number of tokens depends on the model and the text.
const tokensIn = ({ content }) => Math.ceil(Buffer.byteLength(content) / 3) + 8;

// Keeps the last message, and as many of the latest questions with their answers as fit.
function latestThatFit(messages, room) {
  let first = messages.length - 1;
  let used = tokensIn(messages[first]);
  while (first >= 2) {
    used += tokensIn(messages[first - 1]) + tokensIn(messages[first - 2]);
    if (used > room) break;
    first -= 2;
  }
  return messages.slice(first);
}

function withoutOlderHalf(messages) {
  const questions = (messages.length - 1) / 2;
  return messages.slice(Math.ceil(questions / 2) * 2);
}

// Some models write their thinking into the answer, as a <think> block at the start. The start is
// held back until it is clear what it is.
function thinkingRemover() {
  let start = '';
  let passing = false;
  return {
    add(text) {
      if (passing) return text;
      start = (start + text).trimStart();
      while (start.startsWith('<think>') && start.includes('</think>')) {
        start = start.slice(start.indexOf('</think>') + '</think>'.length).trimStart();
      }
      if (start.startsWith('<think>') || '<think>'.startsWith(start)) return '';
      passing = true;
      return start;
    },
    // What is still held back when the answer ends, unless it is thinking.
    rest: () => (passing || start.startsWith('<think>') ? '' : start),
  };
}

// The error messages of JSON.parse contain the text, which must not get into the log.
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function* readLines(body) {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of body) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop();
    yield* lines;
  }
  yield rest + decoder.decode();
}

// Ollama's errors are a text, or an object with a message.
const errorText = (data) => String(data?.error?.message ?? data?.error ?? 'no reason given');

export function createAnswerer({ url, model, contextLength, timeLimit = TIME_LIMIT }) {
  const address = new URL('api/chat', url.endsWith('/') ? url : `${url}/`);
  const maxAnswer = Math.min(MAX_ANSWER_TOKENS, Math.floor(contextLength / 4));

  function ask(messages, signal) {
    return fetch(address, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        // Thinking can loop for minutes on a simple question.
        think: false,
        // Ollama would leave too little room for the answer, and cut a long message silently.
        truncate: false,
        options: { num_ctx: contextLength, num_predict: maxAnswer },
      }),
      signal,
    }).catch((error) => {
      if (signal.aborted) throw error;
      throw new AnswerError(503, "Nova can't reach Ollama. Check that it is running, then try again.");
    });
  }

  // Asks again with fewer messages while Ollama says that they are too long.
  async function open(messages, signal) {
    let sent = latestThatFit(messages, contextLength - maxAnswer);
    for (;;) {
      const res = await ask(sent, signal);
      if (res.ok) return res.body;
      const reason = errorText(parseJson(await res.text()));
      if (res.status === 404 && /model/i.test(reason)) {
        throw new AnswerError(503, `Ollama doesn't have the model "${model}". Run "ollama pull ${model}" in a terminal, then try again.`);
      }
      if (res.status !== 400 || !/exceed.*context/i.test(reason)) throw failed(`status ${res.status}, ${reason}`);
      if (sent.length === 1) {
        throw new AnswerError(413, 'That message is too long for the model. Make it shorter, then try again.');
      }
      sent = withoutOlderHalf(sent);
    }
  }

  async function* readAnswer(body) {
    const thinking = thinkingRemover();
    let empty = true;
    for await (const line of readLines(body)) {
      if (line.trim() === '') continue;
      const data = parseJson(line);
      if (data === undefined) throw failed('a line was not JSON');
      if (data?.error) throw failed(errorText(data));
      // Ollama's own "thinking" field is left out by only reading the content.
      let text = thinking.add(data?.message?.content ?? '');
      if (data?.done) text += thinking.rest();
      if (text) {
        empty = false;
        yield { text };
      }
      if (data?.done) {
        if (empty) throw failed('the answer was empty');
        yield { end: data.done_reason === 'length' ? 'length' : 'done' };
        return;
      }
    }
    throw failed('the answer broke off');
  }

  // Yields { text } for each new piece, and at last { end: 'done' or 'length' }. The messages are
  // the saved ones followed by the new one. Throws an AnswerError, or an AbortError when stopped.
  return async function* answer(messages, stop) {
    const giveUp = new AbortController();
    const signal = AbortSignal.any([stop, giveUp.signal]);
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      giveUp.abort();
    }, timeLimit);
    try {
      const body = await open(messages.map(({ sender, text }) => (
        { role: sender === 'you' ? 'user' : 'assistant', content: text }
      )), signal);
      for await (const part of readAnswer(body)) {
        timer.refresh();
        yield part;
      }
    } catch (error) {
      if (stop.aborted) throw stop.reason;
      if (late) throw new AnswerError(504, 'The answer took too long, so Nova stopped waiting. Try again.');
      if (error instanceof AnswerError) throw error;
      throw failed(`the answer broke off, ${error.cause?.code ?? error.name}`);
    } finally {
      clearTimeout(timer);
      // Closes the connection if it is still open, so Ollama stops working on the answer.
      giveUp.abort();
    }
  };
}
