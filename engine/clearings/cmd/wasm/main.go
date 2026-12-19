//go:build js && wasm

// Command wasm exposes the Hearthside Clearings engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/clearings"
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
	return clearings.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("dailyPuzzle", wrapJSONCall(clearings.DailyPuzzleJSON))
	api.Set("practicePuzzle", wrapJSONCall(clearings.PracticePuzzleJSON))
	api.Set("floodReveal", wrapJSONCall(clearings.FloodRevealJSON))
	api.Set("chordReveal", wrapJSONCall(clearings.ChordRevealJSON))
	api.Set("verifySession", wrapJSONCall(clearings.VerifySessionJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideClearings", api)

	// Keep the WASM runtime alive so exported callbacks remain callable from the Web Worker.
	select {}
}
