//go:build js && wasm

// Command wasm exposes the Hearthside Euchre engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/euchre"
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
	return euchre.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("newGame", wrapJSONCall(euchre.NewGameJSON))
	api.Set("applyAction", wrapJSONCall(euchre.ApplyActionJSON))
	api.Set("computeBotAction", wrapJSONCall(euchre.ComputeBotActionJSON))
	api.Set("snapshotForSeat", wrapJSONCall(euchre.SnapshotForSeatJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideEuchre", api)

	// Keep the WASM runtime alive so exported callbacks remain callable from the Web Worker.
	select {}
}
