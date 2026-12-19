//go:build js && wasm

// Command wasm exposes the Hearthside Nonograms engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/nonograms"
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
	return nonograms.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("dailyPuzzle", wrapJSONCall(nonograms.DailyPuzzleJSON))
	api.Set("practicePuzzle", wrapJSONCall(nonograms.PracticePuzzleJSON))
	api.Set("verifySolution", wrapJSONCall(nonograms.VerifySolutionJSON))
	api.Set("evaluateLineClues", wrapJSONCall(nonograms.EvaluateLineCluesJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideNonograms", api)

	// Keep the WASM runtime alive so exported callbacks remain callable from the Web Worker.
	select {}
}
