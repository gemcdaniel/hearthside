package cardrooms

import (
	"encoding/json"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/crazyeights"
	"github.com/gemcdaniel/hearthside/engine/euchre"
	"github.com/gemcdaniel/hearthside/engine/ginrummy"
	"github.com/gemcdaniel/hearthside/engine/gofish"
	"github.com/gemcdaniel/hearthside/engine/hearts"
	"github.com/gemcdaniel/hearthside/engine/spades"
)

func TestCardRoomDriversForwardOptionalRules(t *testing.T) {
	seats2 := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatCPU, CharacterID: cards.CharZorp, DisplayName: "Zorp", Difficulty: cards.DifficultyEasy},
	}
	seats4 := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatCPU, CharacterID: cards.CharZorp, DisplayName: "Zorp", Difficulty: cards.DifficultyEasy},
		{Index: 2, Kind: cards.SeatCPU, CharacterID: cards.CharPip, DisplayName: "Pip", Difficulty: cards.DifficultyEasy},
		{Index: 3, Kind: cards.SeatCPU, CharacterID: cards.CharAurelia, DisplayName: "Aurelia", Difficulty: cards.DifficultyEasy},
	}

	// Crazy Eights targetScore
	ceRaw, err := NewCrazyEightsDriver().Init(1, seats2, json.RawMessage(`{"targetScore":150}`))
	if err != nil {
		t.Fatalf("CrazyEightsDriver.Init: %v", err)
	}
	if ceRaw.(*crazyeights.GameState).TargetScore != 150 {
		t.Fatalf("expected crazyeights targetScore 150")
	}

	// Go Fish goAgainOnWish & emptyHandDrawCount
	gfRaw, err := NewGoFishDriver().Init(1, seats2, json.RawMessage(`{"goAgainOnWish":false,"emptyHandDrawCount":3}`))
	if err != nil {
		t.Fatalf("GoFishDriver.Init: %v", err)
	}
	gf := gfRaw.(*gofish.GameState)
	if gf.GoAgainOnWish || gf.EmptyHandDrawCount != 3 {
		t.Fatalf("unexpected gofish opts: goAgain=%v refill=%d", gf.GoAgainOnWish, gf.EmptyHandDrawCount)
	}

	// Hearts jackOfDiamonds & moonMode
	hRaw, err := NewHeartsDriver().Init(1, seats4, json.RawMessage(`{"jackOfDiamonds":true,"moonMode":"subtract_self"}`))
	if err != nil {
		t.Fatalf("HeartsDriver.Init: %v", err)
	}
	hs := hRaw.(*hearts.GameState)
	if !hs.JackOfDiamonds || hs.MoonMode != hearts.MoonSubtractSelf {
		t.Fatalf("unexpected hearts opts: jd=%v moon=%s", hs.JackOfDiamonds, hs.MoonMode)
	}

	// Euchre farmersHand
	euRaw, err := NewEuchreDriver().Init(1, seats4, json.RawMessage(`{"farmersHand":true}`))
	if err != nil {
		t.Fatalf("EuchreDriver.Init: %v", err)
	}
	if !euRaw.(*euchre.GameState).FarmersHand {
		t.Fatalf("expected euchre farmersHand=true")
	}

	// Spades bagPenaltyEnabled & blindNilEnabled
	spRaw, err := NewSpadesDriver().Init(1, seats4, json.RawMessage(`{"bagPenaltyEnabled":false,"blindNilEnabled":true}`))
	if err != nil {
		t.Fatalf("SpadesDriver.Init: %v", err)
	}
	sp := spRaw.(*spades.GameState)
	if sp.BagPenaltyEnabled || !sp.BlindNilEnabled {
		t.Fatalf("unexpected spades opts: bagPenalty=%v blindNil=%v", sp.BagPenaltyEnabled, sp.BlindNilEnabled)
	}

	// Gin Rummy variant
	grRaw, err := NewGinRummyDriver().Init(1, seats2, json.RawMessage(`{"variant":"straight_gin"}`))
	if err != nil {
		t.Fatalf("GinRummyDriver.Init: %v", err)
	}
	if grRaw.(*ginrummy.GameState).Variant != ginrummy.VariantStraightGin {
		t.Fatalf("expected ginrummy variant straight_gin")
	}
}
