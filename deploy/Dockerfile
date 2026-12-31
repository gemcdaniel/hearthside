# syntax=docker/dockerfile:1

FROM golang:1.27.4-alpine AS wasm-builder
WORKDIR /app

COPY engine/board ./engine/board
COPY engine/cards ./engine/cards
COPY engine/dice ./engine/dice
COPY engine/clearings ./engine/clearings
COPY engine/crazyeights ./engine/crazyeights
COPY engine/crowns ./engine/crowns
COPY engine/euchre ./engine/euchre
COPY engine/ginrummy ./engine/ginrummy
COPY engine/gofish ./engine/gofish
COPY engine/hearts ./engine/hearts
COPY engine/lettergrid ./engine/lettergrid
COPY engine/nonograms ./engine/nonograms
COPY engine/spades ./engine/spades
COPY engine/sudoku ./engine/sudoku
COPY engine/wordsearch ./engine/wordsearch
COPY engine/wordtiles ./engine/wordtiles
COPY scripts/build-wasm.sh ./scripts/build-wasm.sh

RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    sh ./scripts/build-wasm.sh

FROM oven/bun:1.4.5-alpine AS web-builder
WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/
COPY packages/board-table/package.json ./packages/board-table/
COPY packages/card-table/package.json ./packages/card-table/
COPY packages/game-core/package.json ./packages/game-core/
COPY packages/ui/package.json ./packages/ui/
COPY games/checkers/package.json ./games/checkers/
COPY games/chess/package.json ./games/chess/
COPY games/clearings/package.json ./games/clearings/
COPY games/connectfour/package.json ./games/connectfour/
COPY games/crazyeights/package.json ./games/crazyeights/
COPY games/cribbage/package.json ./games/cribbage/
COPY games/crowns/package.json ./games/crowns/
COPY games/euchre/package.json ./games/euchre/
COPY games/farkle/package.json ./games/farkle/
COPY games/backgammon/package.json ./games/backgammon/
COPY games/ginrummy/package.json ./games/ginrummy/
COPY games/gofish/package.json ./games/gofish/
COPY games/hearts/package.json ./games/hearts/
COPY games/lettergrid/package.json ./games/lettergrid/
COPY games/mancala/package.json ./games/mancala/
COPY games/nonograms/package.json ./games/nonograms/
COPY games/reversi/package.json ./games/reversi/
COPY games/rummy500/package.json ./games/rummy500/
COPY games/solitaire/package.json ./games/solitaire/
COPY games/freecell/package.json ./games/freecell/
COPY games/dominoes/package.json ./games/dominoes/
COPY games/spades/package.json ./games/spades/
COPY games/sudoku/package.json ./games/sudoku/
COPY games/wondertrail/package.json ./games/wondertrail/
COPY games/wordsearch/package.json ./games/wordsearch/
COPY games/wordtiles/package.json ./games/wordtiles/
COPY games/yacht/package.json ./games/yacht/

RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile

COPY packages ./packages
COPY games ./games
COPY apps/web ./apps/web
COPY assets/audio ./assets/audio
COPY assets/avatars ./assets/avatars
COPY assets/boards ./assets/boards
COPY assets/branding ./assets/branding
COPY assets/characters ./assets/characters
COPY assets/covers ./assets/covers
COPY assets/games ./assets/games
COPY --from=wasm-builder /app/apps/web/public/wasm ./apps/web/public/wasm

RUN bun run build && \
    mkdir -p /app/apps/web/dist/assets/audio/voices && \
    cp -r /app/assets/audio/voices/. /app/apps/web/dist/assets/audio/voices/ && \
    chmod -R a+rX /app/apps/web/dist/assets/audio && \
    test -f /app/apps/web/dist/assets/audio/voices/pip/pip_bad_draw_03.ogg && \
    find /app/apps/web/dist -type f \
      \( -name '*.wasm' -o -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.json' -o -name '*.html' -o -name '*.webmanifest' \) \
      -exec sh -c 'for f do gzip -9 -c "$f" > "$f.gz"; done' _ {} +

FROM golang:1.27.4-alpine AS api-builder
WORKDIR /src

COPY go.work ./
COPY engine/board/ ./engine/board/
COPY engine/cards/ ./engine/cards/
COPY engine/dice/ ./engine/dice/
COPY engine/clearings/ ./engine/clearings/
COPY engine/crazyeights/ ./engine/crazyeights/
COPY engine/crowns/ ./engine/crowns/
COPY engine/euchre/ ./engine/euchre/
COPY engine/ginrummy/ ./engine/ginrummy/
COPY engine/gofish/ ./engine/gofish/
COPY engine/hearts/ ./engine/hearts/
COPY engine/lettergrid/ ./engine/lettergrid/
COPY engine/nonograms/ ./engine/nonograms/
COPY engine/spades/ ./engine/spades/
COPY engine/sudoku/ ./engine/sudoku/
COPY engine/wordsearch/ ./engine/wordsearch/
COPY engine/wordtiles/ ./engine/wordtiles/
COPY services/api/ ./services/api/

RUN mkdir -p /out /data && \
    chown 10001:10001 /data && chmod 0750 /data && \
    printf 'root:x:0:0:root:/root:/sbin/nologin\nhearthside:x:10001:10001:hearthside:/:/sbin/nologin\n' > /out/passwd && \
    printf 'root:x:0:\nhearthside:x:10001:\n' > /out/group
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/server ./services/api/cmd/server

FROM gcr.io/distroless/static-debian12:nonroot

LABEL org.opencontainers.image.title="Hearthside" \
      org.opencontainers.image.description="Offline-first family game studio PWA and Go/SQLite server" \
      org.opencontainers.image.licenses="MIT"

COPY --from=api-builder /out/passwd /etc/passwd
COPY --from=api-builder /out/group /etc/group
COPY --from=api-builder --chown=10001:10001 /data /data
COPY --from=api-builder --chown=0:0 --chmod=0555 /out/server /server
COPY --from=web-builder --chown=0:0 /app/apps/web/dist /srv/web

ENV HEARTHSIDE_ADDR=:8080 \
    HEARTHSIDE_DB_PATH=/data/hearthside.db \
    HEARTHSIDE_WEB_DIR=/srv/web \
    HEARTHSIDE_COOKIE_SECURE=true \
    HEARTHSIDE_LOG_LEVEL=info

USER hearthside:hearthside
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["/server", "-healthcheck"]

ENTRYPOINT ["/server"]
