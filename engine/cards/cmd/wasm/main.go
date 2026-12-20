//go:build js && wasm

// Command wasm exposes the Hearthside shared Cards & CPU Cast engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/cards"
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

func listCharactersJS(_ js.Value, _ []js.Value) any {
	return cards.ListCharactersJSON()
}

func versionJS(_ js.Value, _ []js.Value) any {
	return cards.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("listCharacters", js.FuncOf(listCharactersJS))
	api.Set("dealStandard", wrapJSONCall(cards.DealStandardJSON))
	api.Set("dealEuchre", wrapJSONCall(cards.DealEuchreJSON))
	api.Set("triggerBanter", wrapJSONCall(cards.TriggerBanterJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideCards", api)

	// Keep the WASM runtime alive so exported callbacks remain callable from the Web Worker.
	select {}
}
