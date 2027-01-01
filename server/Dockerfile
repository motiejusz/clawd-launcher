FROM node:24-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server.js ./
ENV DATA=/data PORT=8787 TRUST_PROXY=1 NODE_NO_WARNINGS=1
VOLUME /data
EXPOSE 8787
CMD ["node", "server.js"]
