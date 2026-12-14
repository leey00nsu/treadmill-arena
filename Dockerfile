FROM node:22.23.2-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY . .
RUN pnpm lint && pnpm typecheck && pnpm test:auth && pnpm test:props && pnpm test:race && pnpm test:wallet && pnpm test:betting
RUN pnpm build && pnpm build:init && rm -rf .next/cache
RUN pnpm install --prod --offline --frozen-lockfile --config.confirmModulesPurge=false

FROM node:22.23.2-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 RACE_STORAGE_MODE=volume RACE_VOLUME_DIR=/data/replays
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/out ./out
RUN echo 'module.exports = require("./out/init/next.config.js").default;' > next.config.js
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/drizzle ./drizzle
RUN command -v flock && install -d -m 0755 -o node -g node /data/replays \
    && install -d -m 0700 /var/lib/arena && install -d -o 10001 -g 10001 /app/.next/cache
ARG SOURCE_COMMIT
RUN printf '%s\n' "$SOURCE_COMMIT" | grep -Eq '^[a-f0-9]{40}([a-f0-9]{24})?$' && printf '%s' "$SOURCE_COMMIT" > /app/source-commit
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=4s --start-period=540s --retries=6 \
  CMD ["node","-e","fetch('http://127.0.0.1:3000/api/runtime/ready').then(async r=>process.exit(r.ok && (await r.json()).active===true ? 0 : 1)).catch(()=>process.exit(1))"]
CMD ["node", "out/init/scripts/runtime/supervisor.js"]
