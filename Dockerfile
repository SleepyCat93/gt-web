FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# The commit being built (there is no .git here), for the AGPL source link:
# docker build --build-arg GIT_COMMIT=$(git rev-parse HEAD) .
ARG GIT_COMMIT=""
ENV GIT_COMMIT=${GIT_COMMIT}
RUN npm run build

FROM nginx:1.30-alpine
# nginx's image fills ${VARS} in /etc/nginx/templates/*.template at start-up.
COPY deploy/nginx.conf /etc/nginx/templates/default.conf.template
COPY deploy/security-headers.conf /etc/nginx/snippets/security-headers.conf
ENV NGINX_ENVSUBST_FILTER=WGER_UPSTREAM
COPY --from=build /app/dist /usr/share/nginx/html
