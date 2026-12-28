FROM node:22-alpine
WORKDIR /app
COPY . .
ENV PORT=8080 NODE_OPTIONS=--max-old-space-size=900
EXPOSE 8080
CMD ["node","server.mjs"]
