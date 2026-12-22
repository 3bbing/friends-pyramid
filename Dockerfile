FROM node:22-bookworm-slim

WORKDIR /srv/friends-pyramid
ENV NODE_ENV=production DB_PATH=/data/games.sqlite PORT=3000

COPY package.json package-lock.json ./
COPY app/package.json app/
COPY server/package.json server/
RUN npm ci --include=dev

COPY . .
RUN npm run build -w app && npm run build -w server \
 && mkdir -p /data && chown node:node /data

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "server/src/index.ts"]
