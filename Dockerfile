FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data SMTP_PORTS=2525,2587 SMTPS_PORTS=2465 WEB_PORT=8080
COPY package*.json ./
RUN npm ci --omit=dev && mkdir -p /data && chown node:node /data
COPY src ./src
COPY public ./public
USER node
EXPOSE 2525 2587 2465 8080
VOLUME /data
CMD ["node", "--disable-warning=ExperimentalWarning", "src/index.js"]
