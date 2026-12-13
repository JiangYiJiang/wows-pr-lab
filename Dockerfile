FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY worker ./worker
COPY app ./app
ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080
CMD ["node", "app/server.js"]
