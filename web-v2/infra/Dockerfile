FROM node:22-alpine
WORKDIR /app
COPY apps ./apps
COPY packages ./packages
COPY games ./games
COPY scripts ./scripts
COPY infra/schema.sql ./infra/schema.sql
ENV NODE_ENV=production
ENV PORT=8788
EXPOSE 8788
HEALTHCHECK --interval=15s --timeout=3s CMD wget -qO- http://127.0.0.1:8788/healthz || exit 1
CMD ["node", "apps/gateway/server.mjs"]
