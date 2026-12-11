# Match the Linux compiler and checksum used by the verification workflow.
FROM node:22-bookworm AS build
WORKDIR /app
RUN curl -fsSL --retry 3 https://github.com/aiken-lang/aiken/releases/download/v1.1.24/aiken-x86_64-unknown-linux-musl.tar.gz -o /tmp/aiken.tar.gz \
 && echo "c378acccdaf9533f3375ea623c948d3dcb21f7e8c5ecbb741162c53653470b13  /tmp/aiken.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/aiken.tar.gz -C /tmp \
 && install -m 755 "$(find /tmp -type f -name aiken -print -quit)" /usr/local/bin/aiken
COPY on-chain ./on-chain
RUN cd on-chain && aiken build && mkdir -p ../blueprint && cp plutus.json ../blueprint/
COPY off-chain/package*.json ./off-chain/
RUN npm ci --prefix off-chain --no-fund --no-audit
COPY off-chain/ ./off-chain/
RUN npm run build --prefix off-chain && npm prune --omit=dev --prefix off-chain --no-fund --no-audit

FROM node:22-bookworm-slim
WORKDIR /app/off-chain
COPY --from=build /app/off-chain/package.json ./
COPY --from=build /app/off-chain/node_modules ./node_modules
COPY --from=build /app/off-chain/dist ./dist
COPY --from=build /app/off-chain/web ./web
COPY --from=build /app/off-chain/scripts/start-hosted.mjs ./scripts/start-hosted.mjs
ENV NODE_ENV=production CARDANO_NETWORK=preprod PLEDGE_BIND_ADDRESS=0.0.0.0 PLEDGE_DATA_DIR=/data/preprod PORT=8080
CMD ["node","scripts/start-hosted.mjs"]
