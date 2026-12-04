FROM node:21-bookworm-slim as build-stage
ARG MAJOR
ARG MINOR
ARG BUILD
ARG BUILD_NUMBER
WORKDIR /app
COPY package*.json ./
COPY ./ .

RUN npm install --legacy-peer-deps
RUN sed -e "s/0.3.0/${MAJOR}.${MINOR}.${BUILD}/g" -i package.json
RUN BUILD_NUMBER="${BUILD_NUMBER:-${MAJOR}.${MINOR}.${BUILD}}" npm run build

FROM nginx:1.31.9-alpine-slim as production-stage
RUN apk add --no-cache curl
RUN mkdir /app
COPY --from=build-stage /app/dist /app
COPY nginx.conf /etc/nginx/nginx.conf
 
EXPOSE 443
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl --insecure --fail --silent --show-error https://127.0.0.1/healthz >/dev/null || exit 1
