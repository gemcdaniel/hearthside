//go:build js && wasm

// Command wasm exposes the Hearthside Reversi engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/board/reversi"
)

const missingArgJSON = `{"ok":false,"error":"missing requestJson argument"}`

func wrapJSONCall(fn func(string) string) js.Func {
	return js.FuncOf(func(_ js.Value, args []js.Value) any {
		if len(args) < 1 {
			return missingArgJSON
		}
		return fn(args[0].String())
	})
}

func versionJS(_ js.Value, _ []js.Value) any {
	return reversi.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("newGame", wrapJSONCall(reversi.NewGameJSON))
	api.Set("applyAction", wrapJSONCall(reversi.ApplyActionJSON))
	api.Set("computeBotAction", wrapJSONCall(reversi.ComputeBotActionJSON))
	api.Set("snapshotForSeat", wrapJSONCall(reversi.SnapshotForSeatJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideReversi", api)

	select {}
}
