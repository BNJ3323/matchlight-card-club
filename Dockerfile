# Image du jeu (aucune dépendance npm : Node suffit).
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4173 STORAGE_MODE=supabase
COPY . .
USER node
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:4173/api/auth/config >/dev/null || exit 1
CMD ["node", "server.mjs"]
