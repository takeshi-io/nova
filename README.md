# nova
A local chatbot that answers questions about your own documents.

## Run

Nova needs [Ollama](https://ollama.com) running on the same Mac, with the model it uses:

```bash
ollama pull qwen3.5:4b
```

With Docker:

```bash
docker compose up --build -d
```

Or directly with Node 26+ (nothing to install):

```bash
npm start
```

Then open http://localhost:47820. The health check is at `/health`.

## Settings

Set these variables before starting Nova to change them:

| Variable | Default |
|---|---|
| `OLLAMA_URL` | `http://localhost:11434`, or `http://host.docker.internal:11434` with Docker |
| `OLLAMA_MODEL` | `qwen3.5:4b` |
| `OLLAMA_NUM_CTX`, the context length in tokens | `8192` |

Your chats are sent to that address, so another computer's address sends them off this Mac.

## Test

The tests use a fake Ollama, so they don't need the real one.

```bash
npm test
```
