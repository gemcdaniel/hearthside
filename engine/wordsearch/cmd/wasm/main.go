//go:build js && wasm

// Command wasm exposes the Hearthside Word Search engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/wordsearch"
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
	return wordsearch.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("dailyPuzzle", wrapJSONCall(wordsearch.DailyPuzzleJSON))
	api.Set("practicePuzzle", wrapJSONCall(wordsearch.PracticePuzzleJSON))
	api.Set("listThemes", wrapJSONCall(wordsearch.ListThemesJSON))
	api.Set("validateSelection", wrapJSONCall(wordsearch.ValidateSelectionJSON))
	api.Set("verifySession", wrapJSONCall(wordsearch.VerifySessionJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideWordsearch", api)

	// Keep the WASM runtime alive so exported callbacks remain callable from the Web Worker.
	select {}
}
