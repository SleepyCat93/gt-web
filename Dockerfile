FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
# nginx's image fills ${VARS} in /etc/nginx/templates/*.template at start-up.
COPY deploy/nginx.conf /etc/nginx/templates/default.conf.template
COPY deploy/security-headers.conf /etc/nginx/snippets/security-headers.conf
ENV NGINX_ENVSUBST_FILTER=WGER_UPSTREAM
COPY --from=build /app/dist /usr/share/nginx/html
