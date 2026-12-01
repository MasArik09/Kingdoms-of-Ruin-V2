FROM node:22-alpine AS builder

WORKDIR /src/apps/client

COPY apps/client/package.json apps/client/package-lock.json ./
RUN npm ci

COPY shared-data /src/shared-data
COPY apps/client /src/apps/client

ARG VITE_API_URL=""
ENV VITE_API_URL=$VITE_API_URL

RUN npm run typecheck && npm run build

FROM nginx:1.27-alpine AS runtime

COPY apps/client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /src/apps/client/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=5 \
    CMD wget -qO- http://127.0.0.1/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
