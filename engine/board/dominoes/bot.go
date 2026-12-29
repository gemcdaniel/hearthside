package dominoes

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

type candidate struct {
	tile  Tile
	end   string
	score float64
}

func previewEnds(st *GameState, tile Tile, end string) (leftEnd, rightEnd int, openSum int) {
	if len(st.Chain) == 0 {
		return tile.Low, tile.High, tile.PipTotal()
	}
	if end == EndLeft {
		newLeft := tile.High
		if tile.High == st.LeftEnd {
			newLeft = tile.Low
		}
		leftScore := newLeft
		if tile.IsDouble() {
			leftScore = tile.PipTotal()
		}
		rightScore := st.RightEnd
		if st.Chain[len(st.Chain)-1].IsDouble {
			rightScore = st.Chain[len(st.Chain)-1].Tile.PipTotal()
		}
		return newLeft, st.RightEnd, leftScore + rightScore
	}
	newRight := tile.High
	if tile.High == st.RightEnd {
		newRight = tile.Low
	}
	leftScore := st.LeftEnd
	if st.Chain[0].IsDouble {
		leftScore = st.Chain[0].Tile.PipTotal()
	}
	rightScore := newRight
	if tile.IsDouble() {
		rightScore = tile.PipTotal()
	}
	return st.LeftEnd, newRight, leftScore + rightScore
}

// ComputeBotAction selects a legal Dominoes action for seatIndex according to difficulty.
func ComputeBotAction(st *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if st == nil || st.Phase != PhasePlaying || st.Turn != seatIndex {
		return Action{}, errors.New("not bot turn")
	}
	legal := LegalPlaysForSeat(st, seatIndex)
	if len(legal) == 0 {
		if canSeatDraw(st, seatIndex) {
			return Action{Type: ActionDraw}, nil
		}
		return Action{Type: ActionPass}, nil
	}

	handByID := make(map[string]Tile, len(st.Hands[seatIndex]))
	for _, t := range st.Hands[seatIndex] {
		handByID[t.ID] = t
	}
	cands := make([]candidate, 0, len(legal)*2)
	for _, lp := range legal {
		t := handByID[lp.TileID]
		for _, end := range lp.Ends {
			cands = append(cands, candidate{tile: t, end: end})
		}
	}

	if cfg.Difficulty == cards.DifficultyEasy {
		rng := cards.NewRNG(st.Seed ^ uint64(st.RoundNumber*131+st.MoveCount*37+seatIndex*17))
		pick := cands[rng.Intn(len(cands))]
		return Action{Type: ActionPlay, TileID: pick.tile.ID, End: pick.end}, nil
	}

	// Count remaining suits in bot's hand for Hard suit-diversity scoring.
	suitCounts := make([]int, 7)
	for _, t := range st.Hands[seatIndex] {
		suitCounts[t.Low]++
		if t.High != t.Low {
			suitCounts[t.High]++
		}
	}

	bestIdx := 0
	bestScore := -1e9
	for i := range cands {
		c := &cands[i]
		lEnd, rEnd, openSum := previewEnds(st, c.tile, c.end)
		s := float64(c.tile.PipTotal()) * 1.2
		if c.tile.IsDouble() {
			s += 8.0
		}
		if st.Options.Mode == ModeAllFives && openSum > 0 && openSum%5 == 0 {
			s += float64(openSum) * 4.0
		}

		if cfg.Difficulty == cards.DifficultyHard {
			// Prefer keeping diverse suits and holding matches for resulting ends.
			remainingLeft := suitCounts[lEnd]
			remainingRight := suitCounts[rEnd]
			if c.tile.Matches(lEnd) {
				remainingLeft--
			}
			if c.tile.Matches(rEnd) && rEnd != lEnd {
				remainingRight--
			}
			if remainingLeft > 0 {
				s += 5.0
			}
			if remainingRight > 0 {
				s += 5.0
			}
			// Bonus for pushing open ends toward suits opponents previously lacked.
			for opp := range st.Seats {
				if opp == seatIndex || opp >= len(st.BlockedSuits) {
					continue
				}
				if lEnd >= 0 && lEnd < 7 && st.BlockedSuits[opp][lEnd] {
					s += 7.0
				}
				if rEnd >= 0 && rEnd < 7 && st.BlockedSuits[opp][rEnd] {
					s += 7.0
				}
			}
			// In All Fives, avoid leaving easy big multiples when we cannot score ourselves.
			if st.Options.Mode == ModeAllFives && openSum%5 != 0 && openSum%5 == 4 {
				s -= 2.5
			}
		}

		c.score = s
		if s > bestScore {
			bestScore = s
			bestIdx = i
		}
	}

	pick := cands[bestIdx]
	return Action{Type: ActionPlay, TileID: pick.tile.ID, End: pick.end}, nil
}
