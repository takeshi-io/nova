# nova
A local chatbot that answers questions about your own documents.

## Run

With Docker:

```bash
docker compose up --build -d
```

Or directly with Node 26+ (nothing to install):

```bash
npm start
```

Then open http://localhost:47820. The health check is at `/health`.

## Test

```bash
npm test
```
