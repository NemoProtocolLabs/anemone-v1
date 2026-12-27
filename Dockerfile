FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_APP_MODE=demo
ARG VITE_PACKAGE_ID=
ARG VITE_POOL_ID=
ARG VITE_GRPC_URL=https://fullnode.testnet.sui.io:443
ENV VITE_POOL_ID=$VITE_POOL_ID VITE_APP_MODE=$VITE_APP_MODE VITE_PACKAGE_ID=$VITE_PACKAGE_ID VITE_GRPC_URL=$VITE_GRPC_URL
RUN npm run build
FROM nginxinc/nginx-unprivileged:stable-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
