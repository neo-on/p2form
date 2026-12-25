FROM node:22-alpine AS build
WORKDIR /app
# Its own layer, so that code changes do not reinstall the dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
# .dockerignore decides what this includes
COPY . .

# The Node image carries about 50 MB that only matters for building (npm, yarn, C++ headers).
# Running the app only takes the node binary and the C++ runtime it was built with.
FROM alpine:3
COPY --from=build /usr/lib/libstdc++.so.6 /usr/lib/libgcc_s.so.1 /usr/lib/
COPY --from=build /usr/local/bin/node /usr/local/bin/
COPY --from=build /app /app

ENV NODE_ENV=production
WORKDIR /app
USER nobody
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO /dev/null http://127.0.0.1:3000/healthz || exit 1

# Heap limits: see ecosystem.config.js
CMD ["node", "--max-old-space-size=192", "--max-semi-space-size=2", "server.js"]
