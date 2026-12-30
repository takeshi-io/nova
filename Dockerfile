FROM node:26-alpine
WORKDIR /app
COPY package.json app.js ollama.js server.js store.js ./
# The database lives here, on a volume, so it must belong to the user that runs Nova.
RUN mkdir /data && chown node:node /data
ENV HOST=0.0.0.0 PORT=3000 DB_PATH=/data/nova.db
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "server.js"]
