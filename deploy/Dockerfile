# OpenLab on a server. Built from the repository: docker compose -f deploy/compose.yml build
# Two steps: the interface is built with the development tools, the server runs without them.
FROM node:22.18-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM node:22.18-bookworm-slim
ENV NODE_ENV=production \
    OPENLAB_DATA_DIR=/data \
    OPENLAB_PORT=3847
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /src/dist ./dist
COPY --from=build /src/vendor ./vendor
COPY server ./server
COPY openlab.config.json ./
# Not root: the data folder belongs to the user that runs OpenLab.
RUN mkdir -p /data /run/openlab && chown -R node:node /data /run/openlab
USER node
VOLUME /data
EXPOSE 3847
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3847/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "server/host.mjs"]
