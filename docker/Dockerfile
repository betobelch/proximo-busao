# syntax=docker/dockerfile:1
FROM node:24-alpine AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM dependencias AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts/copiar-migracoes.mjs ./scripts/
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY fixtures ./fixtures
COPY web ./web
USER node
EXPOSE 3400
# A mesma imagem roda os três processos; o compose troca o comando.
CMD ["node", "dist/server.js"]
