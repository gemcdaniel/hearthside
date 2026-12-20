//go:build js && wasm

// Command wasm exposes the Hearthside Hearts engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/hearts"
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
	return hearts.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("newGame", wrapJSONCall(hearts.NewGameJSON))
	api.Set("applyAction", wrapJSONCall(hearts.ApplyActionJSON))
	api.Set("computeBotAction", wrapJSONCall(hearts.ComputeBotActionJSON))
	api.Set("snapshotForSeat", wrapJSONCall(hearts.SnapshotForSeatJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideHearts", api)

	// Keep the WASM runtime alive so exported callbacks remain callable from the Web Worker.
	select {}
}
