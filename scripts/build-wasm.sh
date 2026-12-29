#!/usr/bin/env sh
set -eu

REPO_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
ENGINE_DIR="$REPO_ROOT/engine/sudoku"
WORDTILES_DIR="$REPO_ROOT/engine/wordtiles"
WORDSEARCH_DIR="$REPO_ROOT/engine/wordsearch"
LETTERGRID_DIR="$REPO_ROOT/engine/lettergrid"
NONOGRAMS_DIR="$REPO_ROOT/engine/nonograms"
CLEARINGS_DIR="$REPO_ROOT/engine/clearings"
CROWNS_DIR="$REPO_ROOT/engine/crowns"
CARDS_DIR="$REPO_ROOT/engine/cards"
BOARD_DIR="$REPO_ROOT/engine/board"
DICE_DIR="$REPO_ROOT/engine/dice"
CRAZYEIGHTS_DIR="$REPO_ROOT/engine/crazyeights"
GOFISH_DIR="$REPO_ROOT/engine/gofish"
HEARTS_DIR="$REPO_ROOT/engine/hearts"
EUCHRE_DIR="$REPO_ROOT/engine/euchre"
SPADES_DIR="$REPO_ROOT/engine/spades"
GINRUMMY_DIR="$REPO_ROOT/engine/ginrummy"
CRIBBAGE_DIR="$REPO_ROOT/engine/cards/cribbage"
RUMMY500_DIR="$REPO_ROOT/engine/cards/rummy500"
SOLITAIRE_DIR="$REPO_ROOT/engine/cards/solitaire"
FREECELL_DIR="$REPO_ROOT/engine/cards/freecell"
CONNECTFOUR_DIR="$REPO_ROOT/engine/board/connectfour"
CHECKERS_DIR="$REPO_ROOT/engine/board/checkers"
REVERSI_DIR="$REPO_ROOT/engine/board/reversi"
MANCALA_DIR="$REPO_ROOT/engine/board/mancala"
BACKGAMMON_DIR="$REPO_ROOT/engine/board/backgammon"
CHESS_DIR="$REPO_ROOT/engine/board/chess"
TRAIL_DIR="$REPO_ROOT/engine/board/trail"
DOMINOES_DIR="$REPO_ROOT/engine/board/dominoes"
YACHT_DIR="$REPO_ROOT/engine/dice/yacht"
FARKLE_DIR="$REPO_ROOT/engine/dice/farkle"
OUT_DIR="$REPO_ROOT/apps/web/public/wasm"

mkdir -p "$OUT_DIR"

byte_size() {
  wc -c < "$1" | tr -d '[:space:]'
}

gzip_size() {
  gzip -9 -c "$1" | wc -c | tr -d '[:space:]'
}

GO_ROOT=$(go env GOROOT)
if [ -f "$GO_ROOT/lib/wasm/wasm_exec.js" ]; then
  GO_WASM_EXEC="$GO_ROOT/lib/wasm/wasm_exec.js"
elif [ -f "$GO_ROOT/misc/wasm/wasm_exec.js" ]; then
  GO_WASM_EXEC="$GO_ROOT/misc/wasm/wasm_exec.js"
else
  echo "error: could not locate wasm_exec.js under GOROOT=$GO_ROOT" >&2
  exit 1
fi

echo "Building Standard Go WASM (Sudoku)..."
(
  cd "$ENGINE_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/sudoku-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Wordtiles)..."
(
  cd "$WORDTILES_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/wordtiles-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Word Search)..."
(
  cd "$WORDSEARCH_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/wordsearch-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Lettergrid)..."
(
  cd "$LETTERGRID_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/lettergrid-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Nonograms)..."
(
  cd "$NONOGRAMS_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/nonograms-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Clearings)..."
(
  cd "$CLEARINGS_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/clearings-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Crowns)..."
(
  cd "$CROWNS_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/crowns-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Cards)..."
(
  cd "$CARDS_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/cards-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Crazy Eights)..."
(
  cd "$CRAZYEIGHTS_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/crazyeights-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Go Fish)..."
(
  cd "$GOFISH_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/gofish-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Hearts)..."
(
  cd "$HEARTS_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/hearts-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Euchre)..."
(
  cd "$EUCHRE_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/euchre-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Spades)..."
(
  cd "$SPADES_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/spades-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Gin Rummy)..."
(
  cd "$GINRUMMY_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/ginrummy-go.wasm" ./cmd/wasm
)
echo "Building Standard Go WASM (Cribbage)..."
(
  cd "$CARDS_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/cribbage-go.wasm" ./cribbage/cmd/wasm
)
echo "Building Standard Go WASM (Rummy 500)..."
(
  cd "$CARDS_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/rummy500-go.wasm" ./rummy500/cmd/wasm
)
echo "Building Standard Go WASM (Solitaire)..."
(
  cd "$CARDS_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/solitaire-go.wasm" ./solitaire/cmd/wasm
)
echo "Building Standard Go WASM (FreeCell)..."
(
  cd "$CARDS_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/freecell-go.wasm" ./freecell/cmd/wasm
)
echo "Building Standard Go WASM (Connect Four)..."
(
  cd "$BOARD_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/connectfour-go.wasm" ./connectfour/cmd/wasm
)
echo "Building Standard Go WASM (Checkers)..."
(
  cd "$BOARD_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/checkers-go.wasm" ./checkers/cmd/wasm
)
echo "Building Standard Go WASM (Reversi)..."
(
  cd "$BOARD_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/reversi-go.wasm" ./reversi/cmd/wasm
)
echo "Building Standard Go WASM (Mancala)..."
(
  cd "$BOARD_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/mancala-go.wasm" ./mancala/cmd/wasm
)
echo "Building Standard Go WASM (Backgammon)..."
(
  cd "$BOARD_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/backgammon-go.wasm" ./backgammon/cmd/wasm
)
echo "Building Standard Go WASM (Chess)..."
(
  cd "$BOARD_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/chess-go.wasm" ./chess/cmd/wasm
)
echo "Building Standard Go WASM (Wonder Trail)..."
(
  cd "$BOARD_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/trail-go.wasm" ./trail/cmd/wasm
)
echo "Building Standard Go WASM (Dominoes)..."
(
  cd "$BOARD_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/dominoes-go.wasm" ./dominoes/cmd/wasm
)
echo "Building Standard Go WASM (Yacht Dice)..."
(
  cd "$DICE_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/yacht-go.wasm" ./yacht/cmd/wasm
)
echo "Building Standard Go WASM (Farkle)..."
(
  cd "$DICE_DIR"
  GOWORK=off GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o "$OUT_DIR/farkle-go.wasm" ./farkle/cmd/wasm
)
cp "$GO_WASM_EXEC" "$OUT_DIR/wasm_exec-go.js"

GO_WASM_BYTES=$(byte_size "$OUT_DIR/sudoku-go.wasm")
GO_WASM_GZIP=$(gzip_size "$OUT_DIR/sudoku-go.wasm")
WORDTILES_WASM_BYTES=$(byte_size "$OUT_DIR/wordtiles-go.wasm")
WORDTILES_WASM_GZIP=$(gzip_size "$OUT_DIR/wordtiles-go.wasm")
WORDSEARCH_WASM_BYTES=$(byte_size "$OUT_DIR/wordsearch-go.wasm")
WORDSEARCH_WASM_GZIP=$(gzip_size "$OUT_DIR/wordsearch-go.wasm")
LETTERGRID_WASM_BYTES=$(byte_size "$OUT_DIR/lettergrid-go.wasm")
LETTERGRID_WASM_GZIP=$(gzip_size "$OUT_DIR/lettergrid-go.wasm")
NONOGRAMS_WASM_BYTES=$(byte_size "$OUT_DIR/nonograms-go.wasm")
NONOGRAMS_WASM_GZIP=$(gzip_size "$OUT_DIR/nonograms-go.wasm")
CLEARINGS_WASM_BYTES=$(byte_size "$OUT_DIR/clearings-go.wasm")
CLEARINGS_WASM_GZIP=$(gzip_size "$OUT_DIR/clearings-go.wasm")
CROWNS_WASM_BYTES=$(byte_size "$OUT_DIR/crowns-go.wasm")
CROWNS_WASM_GZIP=$(gzip_size "$OUT_DIR/crowns-go.wasm")
CARDS_WASM_BYTES=$(byte_size "$OUT_DIR/cards-go.wasm")
CARDS_WASM_GZIP=$(gzip_size "$OUT_DIR/cards-go.wasm")
CRAZYEIGHTS_WASM_BYTES=$(byte_size "$OUT_DIR/crazyeights-go.wasm")
CRAZYEIGHTS_WASM_GZIP=$(gzip_size "$OUT_DIR/crazyeights-go.wasm")
GOFISH_WASM_BYTES=$(byte_size "$OUT_DIR/gofish-go.wasm")
GOFISH_WASM_GZIP=$(gzip_size "$OUT_DIR/gofish-go.wasm")
HEARTS_WASM_BYTES=$(byte_size "$OUT_DIR/hearts-go.wasm")
HEARTS_WASM_GZIP=$(gzip_size "$OUT_DIR/hearts-go.wasm")
EUCHRE_WASM_BYTES=$(byte_size "$OUT_DIR/euchre-go.wasm")
EUCHRE_WASM_GZIP=$(gzip_size "$OUT_DIR/euchre-go.wasm")
SPADES_WASM_BYTES=$(byte_size "$OUT_DIR/spades-go.wasm")
SPADES_WASM_GZIP=$(gzip_size "$OUT_DIR/spades-go.wasm")
GINRUMMY_WASM_BYTES=$(byte_size "$OUT_DIR/ginrummy-go.wasm")
GINRUMMY_WASM_GZIP=$(gzip_size "$OUT_DIR/ginrummy-go.wasm")
CRIBBAGE_WASM_BYTES=$(byte_size "$OUT_DIR/cribbage-go.wasm")
CRIBBAGE_WASM_GZIP=$(gzip_size "$OUT_DIR/cribbage-go.wasm")
RUMMY500_WASM_BYTES=$(byte_size "$OUT_DIR/rummy500-go.wasm")
RUMMY500_WASM_GZIP=$(gzip_size "$OUT_DIR/rummy500-go.wasm")
SOLITAIRE_WASM_BYTES=$(byte_size "$OUT_DIR/solitaire-go.wasm")
SOLITAIRE_WASM_GZIP=$(gzip_size "$OUT_DIR/solitaire-go.wasm")
FREECELL_WASM_BYTES=$(byte_size "$OUT_DIR/freecell-go.wasm")
FREECELL_WASM_GZIP=$(gzip_size "$OUT_DIR/freecell-go.wasm")
CONNECTFOUR_WASM_BYTES=$(byte_size "$OUT_DIR/connectfour-go.wasm")
CONNECTFOUR_WASM_GZIP=$(gzip_size "$OUT_DIR/connectfour-go.wasm")
CHECKERS_WASM_BYTES=$(byte_size "$OUT_DIR/checkers-go.wasm")
CHECKERS_WASM_GZIP=$(gzip_size "$OUT_DIR/checkers-go.wasm")
REVERSI_WASM_BYTES=$(byte_size "$OUT_DIR/reversi-go.wasm")
REVERSI_WASM_GZIP=$(gzip_size "$OUT_DIR/reversi-go.wasm")
MANCALA_WASM_BYTES=$(byte_size "$OUT_DIR/mancala-go.wasm")
MANCALA_WASM_GZIP=$(gzip_size "$OUT_DIR/mancala-go.wasm")
BACKGAMMON_WASM_BYTES=$(byte_size "$OUT_DIR/backgammon-go.wasm")
BACKGAMMON_WASM_GZIP=$(gzip_size "$OUT_DIR/backgammon-go.wasm")
CHESS_WASM_BYTES=$(byte_size "$OUT_DIR/chess-go.wasm")
CHESS_WASM_GZIP=$(gzip_size "$OUT_DIR/chess-go.wasm")
TRAIL_WASM_BYTES=$(byte_size "$OUT_DIR/trail-go.wasm")
TRAIL_WASM_GZIP=$(gzip_size "$OUT_DIR/trail-go.wasm")
DOMINOES_WASM_BYTES=$(byte_size "$OUT_DIR/dominoes-go.wasm")
DOMINOES_WASM_GZIP=$(gzip_size "$OUT_DIR/dominoes-go.wasm")
YACHT_WASM_BYTES=$(byte_size "$OUT_DIR/yacht-go.wasm")
YACHT_WASM_GZIP=$(gzip_size "$OUT_DIR/yacht-go.wasm")
FARKLE_WASM_BYTES=$(byte_size "$OUT_DIR/farkle-go.wasm")
FARKLE_WASM_GZIP=$(gzip_size "$OUT_DIR/farkle-go.wasm")
GO_GLUE_BYTES=$(byte_size "$OUT_DIR/wasm_exec-go.js")
GO_GLUE_GZIP=$(gzip_size "$OUT_DIR/wasm_exec-go.js")
GO_VERSION=$(go version | sed 's/"/\\"/g')
ENGINE_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$ENGINE_DIR/engine.go" | head -n 1)
if [ -z "$ENGINE_VERSION" ]; then
  ENGINE_VERSION="unknown"
fi
WORDTILES_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$WORDTILES_DIR/engine.go" | head -n 1)
if [ -z "$WORDTILES_VERSION" ]; then
  WORDTILES_VERSION="unknown"
fi
WORDSEARCH_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$WORDSEARCH_DIR/engine.go" | head -n 1)
if [ -z "$WORDSEARCH_VERSION" ]; then
  WORDSEARCH_VERSION="unknown"
fi
LETTERGRID_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$LETTERGRID_DIR/engine.go" | head -n 1)
if [ -z "$LETTERGRID_VERSION" ]; then
  LETTERGRID_VERSION="unknown"
fi
NONOGRAMS_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$NONOGRAMS_DIR/engine.go" | head -n 1)
if [ -z "$NONOGRAMS_VERSION" ]; then
  NONOGRAMS_VERSION="unknown"
fi
CLEARINGS_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$CLEARINGS_DIR/engine.go" | head -n 1)
if [ -z "$CLEARINGS_VERSION" ]; then
  CLEARINGS_VERSION="unknown"
fi
CROWNS_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$CROWNS_DIR/engine.go" | head -n 1)
if [ -z "$CROWNS_VERSION" ]; then
  CROWNS_VERSION="unknown"
fi
CARDS_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$CARDS_DIR/engine.go" | head -n 1)
if [ -z "$CARDS_VERSION" ]; then
  CARDS_VERSION="unknown"
fi
CRAZYEIGHTS_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$CRAZYEIGHTS_DIR/engine.go" | head -n 1)
if [ -z "$CRAZYEIGHTS_VERSION" ]; then
  CRAZYEIGHTS_VERSION="unknown"
fi
GOFISH_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$GOFISH_DIR/engine.go" | head -n 1)
if [ -z "$GOFISH_VERSION" ]; then
  GOFISH_VERSION="unknown"
fi
HEARTS_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$HEARTS_DIR/engine.go" | head -n 1)
if [ -z "$HEARTS_VERSION" ]; then
  HEARTS_VERSION="unknown"
fi
EUCHRE_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$EUCHRE_DIR/engine.go" | head -n 1)
if [ -z "$EUCHRE_VERSION" ]; then
  EUCHRE_VERSION="unknown"
fi
SPADES_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$SPADES_DIR/engine.go" | head -n 1)
if [ -z "$SPADES_VERSION" ]; then
  SPADES_VERSION="unknown"
fi
GINRUMMY_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$GINRUMMY_DIR/engine.go" | head -n 1)
if [ -z "$GINRUMMY_VERSION" ]; then
  GINRUMMY_VERSION="unknown"
fi
CRIBBAGE_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$CRIBBAGE_DIR/engine.go" | head -n 1)
if [ -z "$CRIBBAGE_VERSION" ]; then
  CRIBBAGE_VERSION="unknown"
fi
RUMMY500_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$RUMMY500_DIR/engine.go" | head -n 1)
if [ -z "$RUMMY500_VERSION" ]; then
  RUMMY500_VERSION="unknown"
fi
SOLITAIRE_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$SOLITAIRE_DIR/engine.go" | head -n 1)
if [ -z "$SOLITAIRE_VERSION" ]; then
  SOLITAIRE_VERSION="unknown"
fi
FREECELL_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$FREECELL_DIR/engine.go" | head -n 1)
if [ -z "$FREECELL_VERSION" ]; then
  FREECELL_VERSION="unknown"
fi
CONNECTFOUR_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$CONNECTFOUR_DIR/engine.go" | head -n 1)
if [ -z "$CONNECTFOUR_VERSION" ]; then
  CONNECTFOUR_VERSION="unknown"
fi
CHECKERS_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$CHECKERS_DIR/engine.go" | head -n 1)
if [ -z "$CHECKERS_VERSION" ]; then
  CHECKERS_VERSION="unknown"
fi
REVERSI_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$REVERSI_DIR/engine.go" | head -n 1)
if [ -z "$REVERSI_VERSION" ]; then
  REVERSI_VERSION="unknown"
fi
MANCALA_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$MANCALA_DIR/engine.go" | head -n 1)
if [ -z "$MANCALA_VERSION" ]; then
  MANCALA_VERSION="unknown"
fi
BACKGAMMON_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$BACKGAMMON_DIR/engine.go" | head -n 1)
if [ -z "$BACKGAMMON_VERSION" ]; then
  BACKGAMMON_VERSION="unknown"
fi
CHESS_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$CHESS_DIR/engine.go" | head -n 1)
if [ -z "$CHESS_VERSION" ]; then
  CHESS_VERSION="unknown"
fi
TRAIL_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$TRAIL_DIR/engine.go" | head -n 1)
if [ -z "$TRAIL_VERSION" ]; then
  TRAIL_VERSION="unknown"
fi
DOMINOES_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$DOMINOES_DIR/engine.go" | head -n 1)
if [ -z "$DOMINOES_VERSION" ]; then
  DOMINOES_VERSION="unknown"
fi
YACHT_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$YACHT_DIR/engine.go" | head -n 1)
if [ -z "$YACHT_VERSION" ]; then
  YACHT_VERSION="unknown"
fi
FARKLE_VERSION=$(sed -n 's/^const EngineVersion = "\(.*\)"/\1/p' "$FARKLE_DIR/engine.go" | head -n 1)
if [ -z "$FARKLE_VERSION" ]; then
  FARKLE_VERSION="unknown"
fi

HAS_TINYGO=0
TINYGO_VERSION=""
if command -v tinygo >/dev/null 2>&1; then
  echo "Building TinyGo WASM..."
  TINYGO_ROOT=$(tinygo env TINYGOROOT)
  if [ -f "$TINYGO_ROOT/targets/wasm_exec.js" ]; then
    (
      cd "$ENGINE_DIR"
      GOWORK=off tinygo build -target=wasm -opt=z -no-debug -o "$OUT_DIR/sudoku-tinygo.wasm" ./cmd/wasm
    )
    cp "$TINYGO_ROOT/targets/wasm_exec.js" "$OUT_DIR/wasm_exec-tinygo.js"
    TINYGO_WASM_BYTES=$(byte_size "$OUT_DIR/sudoku-tinygo.wasm")
    TINYGO_WASM_GZIP=$(gzip_size "$OUT_DIR/sudoku-tinygo.wasm")
    TINYGO_GLUE_BYTES=$(byte_size "$OUT_DIR/wasm_exec-tinygo.js")
    TINYGO_GLUE_GZIP=$(gzip_size "$OUT_DIR/wasm_exec-tinygo.js")
    TINYGO_VERSION=$(tinygo version | sed 's/"/\\"/g')
    HAS_TINYGO=1
  else
    echo "warning: tinygo found, but targets/wasm_exec.js missing under TINYGOROOT=$TINYGO_ROOT" >&2
    rm -f "$OUT_DIR/sudoku-tinygo.wasm" "$OUT_DIR/wasm_exec-tinygo.js"
  fi
else
  rm -f "$OUT_DIR/sudoku-tinygo.wasm" "$OUT_DIR/wasm_exec-tinygo.js"
fi

GENERATED_AT=$(date -u +"%Y-%m-%dT%H:%M:%SZ")

{
  printf '{\n'
  printf '  "generatedAt": "%s",\n' "$GENERATED_AT"
  printf '  "engineVersion": "%s",\n' "$ENGINE_VERSION"
  printf '  "goVersion": "%s",\n' "$GO_VERSION"
  if [ "$HAS_TINYGO" -eq 1 ]; then
    printf '  "tinygoVersion": "%s",\n' "$TINYGO_VERSION"
  else
    printf '  "tinygoVersion": null,\n'
  fi
  printf '  "variants": [\n'
  printf '    {\n'
  printf '      "id": "go",\n'
  printf '      "label": "Standard Go",\n'
  printf '      "wasmUrl": "/wasm/sudoku-go.wasm",\n'
  printf '      "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '      "wasmRawBytes": %s,\n' "$GO_WASM_BYTES"
  printf '      "wasmGzipBytes": %s,\n' "$GO_WASM_GZIP"
  printf '      "glueRawBytes": %s,\n' "$GO_GLUE_BYTES"
  printf '      "glueGzipBytes": %s\n' "$GO_GLUE_GZIP"
  if [ "$HAS_TINYGO" -eq 1 ]; then
    printf '    },\n'
    printf '    {\n'
    printf '      "id": "tinygo",\n'
    printf '      "label": "TinyGo",\n'
    printf '      "wasmUrl": "/wasm/sudoku-tinygo.wasm",\n'
    printf '      "glueUrl": "/wasm/wasm_exec-tinygo.js",\n'
    printf '      "wasmRawBytes": %s,\n' "$TINYGO_WASM_BYTES"
    printf '      "wasmGzipBytes": %s,\n' "$TINYGO_WASM_GZIP"
    printf '      "glueRawBytes": %s,\n' "$TINYGO_GLUE_BYTES"
    printf '      "glueGzipBytes": %s\n' "$TINYGO_GLUE_GZIP"
    printf '    }\n'
  else
    printf '    }\n'
  fi
  printf '  ],\n'
  printf '  "wordtiles": {\n'
  printf '    "engineVersion": "%s",\n' "$WORDTILES_VERSION"
  printf '    "wasmUrl": "/wasm/wordtiles-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$WORDTILES_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$WORDTILES_WASM_GZIP"
  printf '  },\n'
  printf '  "wordsearch": {\n'
  printf '    "engineVersion": "%s",\n' "$WORDSEARCH_VERSION"
  printf '    "wasmUrl": "/wasm/wordsearch-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$WORDSEARCH_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$WORDSEARCH_WASM_GZIP"
  printf '  },\n'
  printf '  "lettergrid": {\n'
  printf '    "engineVersion": "%s",\n' "$LETTERGRID_VERSION"
  printf '    "wasmUrl": "/wasm/lettergrid-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$LETTERGRID_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$LETTERGRID_WASM_GZIP"
  printf '  },\n'
  printf '  "nonograms": {\n'
  printf '    "engineVersion": "%s",\n' "$NONOGRAMS_VERSION"
  printf '    "wasmUrl": "/wasm/nonograms-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$NONOGRAMS_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$NONOGRAMS_WASM_GZIP"
  printf '  },\n'
  printf '  "clearings": {\n'
  printf '    "engineVersion": "%s",\n' "$CLEARINGS_VERSION"
  printf '    "wasmUrl": "/wasm/clearings-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$CLEARINGS_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$CLEARINGS_WASM_GZIP"
  printf '  },\n'
  printf '  "crowns": {\n'
  printf '    "engineVersion": "%s",\n' "$CROWNS_VERSION"
  printf '    "wasmUrl": "/wasm/crowns-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$CROWNS_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$CROWNS_WASM_GZIP"
  printf '  },\n'
  printf '  "cards": {\n'
  printf '    "engineVersion": "%s",\n' "$CARDS_VERSION"
  printf '    "wasmUrl": "/wasm/cards-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$CARDS_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$CARDS_WASM_GZIP"
  printf '  },\n'
  printf '  "crazyeights": {\n'
  printf '    "engineVersion": "%s",\n' "$CRAZYEIGHTS_VERSION"
  printf '    "wasmUrl": "/wasm/crazyeights-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$CRAZYEIGHTS_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$CRAZYEIGHTS_WASM_GZIP"
  printf '  },\n'
  printf '  "gofish": {\n'
  printf '    "engineVersion": "%s",\n' "$GOFISH_VERSION"
  printf '    "wasmUrl": "/wasm/gofish-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$GOFISH_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$GOFISH_WASM_GZIP"
  printf '  },\n'
  printf '  "hearts": {\n'
  printf '    "engineVersion": "%s",\n' "$HEARTS_VERSION"
  printf '    "wasmUrl": "/wasm/hearts-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$HEARTS_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$HEARTS_WASM_GZIP"
  printf '  },\n'
  printf '  "euchre": {\n'
  printf '    "engineVersion": "%s",\n' "$EUCHRE_VERSION"
  printf '    "wasmUrl": "/wasm/euchre-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$EUCHRE_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$EUCHRE_WASM_GZIP"
  printf '  },\n'
  printf '  "spades": {\n'
  printf '    "engineVersion": "%s",\n' "$SPADES_VERSION"
  printf '    "wasmUrl": "/wasm/spades-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$SPADES_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$SPADES_WASM_GZIP"
  printf '  },\n'
  printf '  "ginrummy": {\n'
  printf '    "engineVersion": "%s",\n' "$GINRUMMY_VERSION"
  printf '    "wasmUrl": "/wasm/ginrummy-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$GINRUMMY_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$GINRUMMY_WASM_GZIP"
  printf '  },\n'
  printf '  "cribbage": {\n'
  printf '    "engineVersion": "%s",\n' "$CRIBBAGE_VERSION"
  printf '    "wasmUrl": "/wasm/cribbage-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$CRIBBAGE_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$CRIBBAGE_WASM_GZIP"
  printf '  },\n'
  printf '  "rummy500": {\n'
  printf '    "engineVersion": "%s",\n' "$RUMMY500_VERSION"
  printf '    "wasmUrl": "/wasm/rummy500-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$RUMMY500_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$RUMMY500_WASM_GZIP"
  printf '  },\n'
  printf '  "solitaire": {\n'
  printf '    "engineVersion": "%s",\n' "$SOLITAIRE_VERSION"
  printf '    "wasmUrl": "/wasm/solitaire-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$SOLITAIRE_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$SOLITAIRE_WASM_GZIP"
  printf '  },\n'
  printf '  "freecell": {\n'
  printf '    "engineVersion": "%s",\n' "$FREECELL_VERSION"
  printf '    "wasmUrl": "/wasm/freecell-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$FREECELL_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$FREECELL_WASM_GZIP"
  printf '  },\n'
  printf '  "connectfour": {\n'
  printf '    "engineVersion": "%s",\n' "$CONNECTFOUR_VERSION"
  printf '    "wasmUrl": "/wasm/connectfour-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$CONNECTFOUR_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$CONNECTFOUR_WASM_GZIP"
  printf '  },\n'
  printf '  "checkers": {\n'
  printf '    "engineVersion": "%s",\n' "$CHECKERS_VERSION"
  printf '    "wasmUrl": "/wasm/checkers-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$CHECKERS_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$CHECKERS_WASM_GZIP"
  printf '  },\n'
  printf '  "reversi": {\n'
  printf '    "engineVersion": "%s",\n' "$REVERSI_VERSION"
  printf '    "wasmUrl": "/wasm/reversi-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$REVERSI_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$REVERSI_WASM_GZIP"
  printf '  },\n'
  printf '  "mancala": {\n'
  printf '    "engineVersion": "%s",\n' "$MANCALA_VERSION"
  printf '    "wasmUrl": "/wasm/mancala-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$MANCALA_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$MANCALA_WASM_GZIP"
  printf '  },\n'
  printf '  "backgammon": {\n'
  printf '    "engineVersion": "%s",\n' "$BACKGAMMON_VERSION"
  printf '    "wasmUrl": "/wasm/backgammon-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$BACKGAMMON_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$BACKGAMMON_WASM_GZIP"
  printf '  },\n'
  printf '  "chess": {\n'
  printf '    "engineVersion": "%s",\n' "$CHESS_VERSION"
  printf '    "wasmUrl": "/wasm/chess-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$CHESS_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$CHESS_WASM_GZIP"
  printf '  },\n'
  printf '  "trail": {\n'
  printf '    "engineVersion": "%s",\n' "$TRAIL_VERSION"
  printf '    "wasmUrl": "/wasm/trail-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$TRAIL_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$TRAIL_WASM_GZIP"
  printf '  },\n'
  printf '  "dominoes": {\n'
  printf '    "engineVersion": "%s",\n' "$DOMINOES_VERSION"
  printf '    "wasmUrl": "/wasm/dominoes-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$DOMINOES_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$DOMINOES_WASM_GZIP"
  printf '  },\n'
  printf '  "yacht": {\n'
  printf '    "engineVersion": "%s",\n' "$YACHT_VERSION"
  printf '    "wasmUrl": "/wasm/yacht-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$YACHT_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$YACHT_WASM_GZIP"
  printf '  },\n'
  printf '  "farkle": {\n'
  printf '    "engineVersion": "%s",\n' "$FARKLE_VERSION"
  printf '    "wasmUrl": "/wasm/farkle-go.wasm",\n'
  printf '    "glueUrl": "/wasm/wasm_exec-go.js",\n'
  printf '    "wasmRawBytes": %s,\n' "$FARKLE_WASM_BYTES"
  printf '    "wasmGzipBytes": %s\n' "$FARKLE_WASM_GZIP"
  printf '  }\n'
  printf '}\n'
} > "$OUT_DIR/manifest.json"

echo "WASM build complete:"
printf "  Sudoku Go:     wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$GO_WASM_BYTES" "$GO_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Wordtiles Go:  wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$WORDTILES_WASM_BYTES" "$WORDTILES_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Wordsearch Go: wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$WORDSEARCH_WASM_BYTES" "$WORDSEARCH_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Lettergrid Go: wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$LETTERGRID_WASM_BYTES" "$LETTERGRID_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Nonograms Go:  wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$NONOGRAMS_WASM_BYTES" "$NONOGRAMS_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Clearings Go:  wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$CLEARINGS_WASM_BYTES" "$CLEARINGS_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Crowns Go:     wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$CROWNS_WASM_BYTES" "$CROWNS_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Cards Go:      wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$CARDS_WASM_BYTES" "$CARDS_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  CrazyEights Go:wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$CRAZYEIGHTS_WASM_BYTES" "$CRAZYEIGHTS_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  GoFish Go:     wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$GOFISH_WASM_BYTES" "$GOFISH_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Hearts Go:     wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$HEARTS_WASM_BYTES" "$HEARTS_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Euchre Go:     wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$EUCHRE_WASM_BYTES" "$EUCHRE_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Spades Go:     wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$SPADES_WASM_BYTES" "$SPADES_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  GinRummy Go:   wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$GINRUMMY_WASM_BYTES" "$GINRUMMY_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Cribbage Go:   wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$CRIBBAGE_WASM_BYTES" "$CRIBBAGE_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Rummy500 Go:   wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$RUMMY500_WASM_BYTES" "$RUMMY500_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Solitaire Go:  wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$SOLITAIRE_WASM_BYTES" "$SOLITAIRE_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  FreeCell Go:   wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$FREECELL_WASM_BYTES" "$FREECELL_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  ConnectFour Go:wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$CONNECTFOUR_WASM_BYTES" "$CONNECTFOUR_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Checkers Go:   wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$CHECKERS_WASM_BYTES" "$CHECKERS_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Reversi Go:    wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$REVERSI_WASM_BYTES" "$REVERSI_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Mancala Go:    wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$MANCALA_WASM_BYTES" "$MANCALA_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Backgammon Go: wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$BACKGAMMON_WASM_BYTES" "$BACKGAMMON_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Chess Go:      wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$CHESS_WASM_BYTES" "$CHESS_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Trail Go:      wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$TRAIL_WASM_BYTES" "$TRAIL_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Dominoes Go:   wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$DOMINOES_WASM_BYTES" "$DOMINOES_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Yacht Go:      wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$YACHT_WASM_BYTES" "$YACHT_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
printf "  Farkle Go:     wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
  "$FARKLE_WASM_BYTES" "$FARKLE_WASM_GZIP" "$GO_GLUE_BYTES" "$GO_GLUE_GZIP"
if [ "$HAS_TINYGO" -eq 1 ]; then
  printf "  TinyGo:      wasm raw=%s B, wasm gzip-9=%s B, glue raw=%s B, glue gzip-9=%s B\n" \
    "$TINYGO_WASM_BYTES" "$TINYGO_WASM_GZIP" "$TINYGO_GLUE_BYTES" "$TINYGO_GLUE_GZIP"
else
  echo "  TinyGo:      skipped (tinygo not installed on PATH)"
fi
