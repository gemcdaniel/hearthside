//go:build js && wasm

// Command wasm exposes the Hearthside Lettergrid engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/lettergrid"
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
	return lettergrid.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("dailyPuzzle", wrapJSONCall(lettergrid.DailyPuzzleJSON))
	api.Set("practicePuzzle", wrapJSONCall(lettergrid.PracticePuzzleJSON))
	api.Set("validatePath", wrapJSONCall(lettergrid.ValidatePathJSON))
	api.Set("solveBoard", wrapJSONCall(lettergrid.SolveBoardJSON))
	api.Set("scoreWord", wrapJSONCall(lettergrid.ScoreWordJSON))
	api.Set("verifySession", wrapJSONCall(lettergrid.VerifySessionJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideLettergrid", api)

	// Keep the WASM runtime alive so exported callbacks remain callable from the Web Worker.
	select {}
}
