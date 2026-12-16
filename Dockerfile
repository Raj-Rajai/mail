FROM node:24-alpine
RUN apk add --no-cache su-exec
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data SMTP_PORTS=2525,2587 SMTPS_PORTS=2465 WEB_PORT=8080
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
EXPOSE 2525 2587 2465 8080
ENTRYPOINT ["/bin/sh", "-c", "mkdir -p \"$DATA_DIR\" && chown -R node:node \"$DATA_DIR\" && exec su-exec node \"$@\"", "--"]
CMD ["node", "--disable-warning=ExperimentalWarning", "src/index.js"]
