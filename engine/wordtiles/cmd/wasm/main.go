//go:build js && wasm

// Command wasm exposes the Hearthside Wordtiles engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/wordtiles"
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
	return wordtiles.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("dailyPuzzle", wrapJSONCall(wordtiles.DailyPuzzleJSON))
	api.Set("practicePuzzle", wrapJSONCall(wordtiles.PracticePuzzleJSON))
	api.Set("isValidGuess", wrapJSONCall(wordtiles.IsValidGuessJSON))
	api.Set("evaluateGuess", wrapJSONCall(wordtiles.EvaluateGuessJSON))
	api.Set("validateHardMode", wrapJSONCall(wordtiles.ValidateHardModeJSON))
	api.Set("validateQuordleHardMode", wrapJSONCall(wordtiles.ValidateQuordleHardModeJSON))
	api.Set("evaluateQuordle", wrapJSONCall(wordtiles.EvaluateQuordleJSON))
	api.Set("verifySession", wrapJSONCall(wordtiles.VerifySessionJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideWordtiles", api)

	// Keep the WASM runtime alive so exported callbacks remain callable from the Web Worker.
	select {}
}
