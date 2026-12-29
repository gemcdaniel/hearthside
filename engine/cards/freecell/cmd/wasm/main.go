//go:build js && wasm

// Command wasm exposes the Hearthside FreeCell engine to JavaScript via syscall/js.
package main

import (
	"syscall/js"

	"github.com/gemcdaniel/hearthside/engine/cards/freecell"
)

const missingArgJSON = `{"ok":false,"error":"missing requestJson argument"}`
const panicErrJSON = `{"ok":false,"error":"internal engine error"}`

func wrapJSONCall(fn func(string) string) js.Func {
	return js.FuncOf(func(_ js.Value, args []js.Value) (res any) {
		defer func() {
			if r := recover(); r != nil {
				res = panicErrJSON
			}
		}()
		if len(args) < 1 || args[0].Type() != js.TypeString {
			return missingArgJSON
		}
		return fn(args[0].String())
	})
}

func versionJS(_ js.Value, _ []js.Value) any {
	return freecell.Version()
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("newGame", wrapJSONCall(freecell.NewGameJSON))
	api.Set("newDailyGame", wrapJSONCall(freecell.NewDailyGameJSON))
	api.Set("applyMove", wrapJSONCall(freecell.ApplyMoveJSON))
	api.Set("undo", wrapJSONCall(freecell.UndoJSON))
	api.Set("getHint", wrapJSONCall(freecell.GetHintJSON))
	api.Set("autoCompleteStep", wrapJSONCall(freecell.AutoCompleteStepJSON))
	api.Set("setSafeAutoMove", wrapJSONCall(freecell.SetSafeAutoMoveJSON))
	api.Set("importState", wrapJSONCall(freecell.ImportStateJSON))
	api.Set("version", js.FuncOf(versionJS))
	js.Global().Set("hearthsideFreecell", api)

	select {}
}
