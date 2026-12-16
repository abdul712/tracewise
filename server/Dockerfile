FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
ENV NODE_ENV=production PORT=8787 DATABASE_PATH=/data/tracewise.db
VOLUME /data
EXPOSE 8787
CMD ["node", "--experimental-strip-types", "--no-warnings", "src/index.ts"]
