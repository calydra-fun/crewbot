# The result is only JavaScript, so one build is good for all processors.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY . .
RUN npm ci && npm prune --omit=dev --ignore-scripts && mkdir /data

FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY --from=build --chown=node:node /data /data
# The page has no login. Always publish the port on 127.0.0.1 only: -p 127.0.0.1:3420:3420
ENV CREWBOT_HOST=0.0.0.0
USER node
VOLUME /data
EXPOSE 3420
ENTRYPOINT ["node", "dist/cli.js", "--data", "/data"]
