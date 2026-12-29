module github.com/gemcdaniel/hearthside/services/api

go 1.27.4

require (
	github.com/coder/websocket v1.8.16
	github.com/coreos/go-oidc/v3 v3.21.0
	github.com/gemcdaniel/hearthside/engine/board v0.0.0
	github.com/gemcdaniel/hearthside/engine/cards v0.0.0
	github.com/gemcdaniel/hearthside/engine/dice v0.0.0
	github.com/gemcdaniel/hearthside/engine/crazyeights v0.0.0
	github.com/gemcdaniel/hearthside/engine/euchre v0.0.0
	github.com/gemcdaniel/hearthside/engine/ginrummy v0.0.0
	github.com/gemcdaniel/hearthside/engine/gofish v0.0.0
	github.com/gemcdaniel/hearthside/engine/hearts v0.0.0
	github.com/gemcdaniel/hearthside/engine/lettergrid v0.0.0
	github.com/gemcdaniel/hearthside/engine/nonograms v0.0.0
	github.com/gemcdaniel/hearthside/engine/spades v0.0.0
	github.com/gemcdaniel/hearthside/engine/sudoku v0.0.0
	github.com/gemcdaniel/hearthside/engine/wordsearch v0.0.0
	github.com/gemcdaniel/hearthside/engine/wordtiles v0.0.0
	github.com/google/uuid v1.6.0
	golang.org/x/crypto v0.59.0
	golang.org/x/oauth2 v0.38.0
	modernc.org/sqlite v1.63.0
)

require (
	github.com/dustin/go-humanize v1.1.0 // indirect
	github.com/go-jose/go-jose/v4 v4.1.4 // indirect
	github.com/mattn/go-isatty v0.0.24 // indirect
	github.com/ncruces/go-strftime v1.1.0 // indirect
	github.com/remyoudompheng/bigfft v0.0.0-20230129092748-24d4a6f8daec // indirect
	golang.org/x/sys v0.50.0 // indirect
	modernc.org/libc v1.80.1 // indirect
	modernc.org/mathutil v1.7.1 // indirect
	modernc.org/memory v1.12.1 // indirect
)

replace github.com/gemcdaniel/hearthside/engine/board => ../../engine/board

replace github.com/gemcdaniel/hearthside/engine/cards => ../../engine/cards

replace github.com/gemcdaniel/hearthside/engine/dice => ../../engine/dice

replace github.com/gemcdaniel/hearthside/engine/crazyeights => ../../engine/crazyeights

replace github.com/gemcdaniel/hearthside/engine/euchre => ../../engine/euchre

replace github.com/gemcdaniel/hearthside/engine/ginrummy => ../../engine/ginrummy

replace github.com/gemcdaniel/hearthside/engine/gofish => ../../engine/gofish

replace github.com/gemcdaniel/hearthside/engine/hearts => ../../engine/hearts

replace github.com/gemcdaniel/hearthside/engine/lettergrid => ../../engine/lettergrid

replace github.com/gemcdaniel/hearthside/engine/nonograms => ../../engine/nonograms

replace github.com/gemcdaniel/hearthside/engine/spades => ../../engine/spades

replace github.com/gemcdaniel/hearthside/engine/sudoku => ../../engine/sudoku

replace github.com/gemcdaniel/hearthside/engine/wordsearch => ../../engine/wordsearch

replace github.com/gemcdaniel/hearthside/engine/wordtiles => ../../engine/wordtiles
