FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DB_FILE=/data/plausio.db TRUST_PROXY=1
COPY package.json ./
COPY src ./src
COPY public ./public
COPY vendor ./vendor
COPY scripts ./scripts
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://localhost:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.js"]
