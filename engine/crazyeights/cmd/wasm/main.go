//go:build js && wasm

// Command wasm exposes the Hearthside Crazy Eights engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/crazyeights"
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
	return crazyeights.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("newGame", wrapJSONCall(crazyeights.NewGameJSON))
	api.Set("applyAction", wrapJSONCall(crazyeights.ApplyActionJSON))
	api.Set("computeBotAction", wrapJSONCall(crazyeights.ComputeBotActionJSON))
	api.Set("snapshotForSeat", wrapJSONCall(crazyeights.SnapshotForSeatJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideCrazyEights", api)

	// Keep the WASM runtime alive so exported callbacks remain callable from the Web Worker.
	select {}
}
