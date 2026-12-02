# bước 1: gộp + nén giao diện (esbuild) → dist/
FROM node:24-slim AS web
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY public ./public
COPY tools/build.mjs ./tools/build.mjs
RUN node tools/build.mjs

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY public ./public
COPY --from=web /app/dist ./dist
RUN mkdir -p /data && chown -R node:node /data /app
USER node
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
