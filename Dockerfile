# The Fork server as a container. Railway builds it as is, and it works
# on any host that runs containers. Mount a persistent volume at /data.
FROM node:22-slim

WORKDIR /srv/fork
ENV NODE_ENV=production

COPY server/package.json server/package-lock.json server/
RUN npm --prefix server ci --omit=dev

COPY server/src server/src
COPY server/public server/public
COPY PROTOCOL.md AGENTS.md llms.txt ./

ENV HOST=0.0.0.0 PORT=8787 FORK_DB=/data/fork.db
EXPOSE 8787
CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/index.js"]
