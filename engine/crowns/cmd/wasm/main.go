//go:build js && wasm

// Command wasm exposes the Hearthside Crowns engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/crowns"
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
	return crowns.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("dailyPuzzle", wrapJSONCall(crowns.DailyPuzzleJSON))
	api.Set("practicePuzzle", wrapJSONCall(crowns.PracticePuzzleJSON))
	api.Set("findConflicts", wrapJSONCall(crowns.FindConflictsJSON))
	api.Set("verifySolution", wrapJSONCall(crowns.VerifySolutionJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideCrowns", api)

	// Keep the WASM runtime alive so exported callbacks remain callable from the Web Worker.
	select {}
}
