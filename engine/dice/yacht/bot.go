package yacht

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func categoryValueHeuristic(cat Category, pts int, sc Scorecard, diff cards.Difficulty) float64 {
	v := float64(pts)
	if diff == cards.DifficultyEasy {
		return v
	}
	switch cat {
	case CatYacht:
		if pts == 50 {
			return 200
		}
		if diff == cards.DifficultyHard {
			return -12 // avoid burning Yacht early
		}
		return -4
	case CatLargeStraight:
		if pts == 40 {
			return 90
		}
	case CatSmallStraight:
		if pts == 30 {
			return 65
		}
	case CatFullHouse:
		if pts == 25 {
			return 55
		}
	}
	if IsUpperCategory(cat) {
		face := upperFaceForCategory(cat)
		// Hard CPU actively paces toward the 63+ Upper Bonus (average 3× each face).
		if diff == cards.DifficultyHard && sc.UpperBonus == 0 {
			if pts >= face*3 {
				v += 18
			} else if pts == 0 {
				v -= float64(face) * 2.5
			}
		} else if pts >= face*3 {
			v += 8
		}
	}
	if cat == CatChance && pts < 18 && diff == cards.DifficultyHard {
		v -= 14
	}
	if pts == 0 && diff == cards.DifficultyHard {
		// Scratch lowest-impact category first (Ones, Twos, Yacht last).
		switch cat {
		case CatOnes:
			return -1
		case CatTwos:
			return -3
		case CatThrees:
			return -6
		case CatFourOfAKind:
			return -8
		case CatLargeStraight:
			return -9
		case CatYacht:
			return -15
		}
	}
	return v
}

func bestCategory(dice [5]int, sc Scorecard, yachtBonus bool, diff cards.Difficulty) (Category, int) {
	bestCat := Category("")
	bestScore := -1
	bestVal := -1e9
	for _, cat := range allCategories {
		if _, used := sc.Entries[cat]; used {
			continue
		}
		pts := ScoreCategory(dice, cat, sc, yachtBonus)
		val := categoryValueHeuristic(cat, pts, sc, diff)
		if val > bestVal {
			bestVal = val
			bestCat = cat
			bestScore = pts
		}
	}
	return bestCat, bestScore
}

func desiredHoldMask(dice [5]int, sc Scorecard, diff cards.Difficulty) [5]bool {
	var hold [5]bool
	counts, _ := faceCounts(dice)

	// Always keep a Yacht.
	if ok, _ := IsFiveOfAKind(dice); ok {
		return [5]bool{true, true, true, true, true}
	}
	// If large straight already present and open, keep all.
	if _, open := sc.Entries[CatLargeStraight]; !open && hasStraight(counts, 5) {
		return [5]bool{true, true, true, true, true}
	}
	// Small straight: hold one of each die in the run of 4 if open.
	if _, open := sc.Entries[CatSmallStraight]; !open && hasStraight(counts, 4) && diff != cards.DifficultyEasy {
		var seen [7]bool
		for i, d := range dice {
			if !seen[d] {
				hold[i] = true
				seen[d] = true
			}
		}
		return hold
	}
	// Find best repeated face (favor higher count, then higher face value).
	bestFace := 0
	bestCount := 0
	for f := 1; f <= 6; f++ {
		if counts[f] > bestCount || (counts[f] == bestCount && f > bestFace) {
			bestCount = counts[f]
			bestFace = f
		}
	}
	if bestCount >= 2 {
		// Keep full house pairs too if open.
		for i, d := range dice {
			if d == bestFace {
				hold[i] = true
			} else if _, open := sc.Entries[CatFullHouse]; !open && bestCount == 3 && counts[d] == 2 {
				hold[i] = true
			}
		}
		return hold
	}
	// Hard/Medium keep high faces (5/6) when no pairs exist.
	if diff != cards.DifficultyEasy {
		for i, d := range dice {
			if d >= 5 {
				hold[i] = true
			}
		}
	}
	return hold
}

// ComputeBotAction chooses the next action for a Yacht Dice CPU seat.
func ComputeBotAction(state *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if err := validateState(state); err != nil {
		return Action{}, err
	}
	if state.Phase != PhasePlaying {
		return Action{}, errors.New("game is already finished")
	}
	if seatIndex != state.Turn {
		return Action{}, errors.New("not bot turn")
	}
	if state.RollsRemaining == MaxRollsPerTurn {
		return Action{Type: ActionRoll}, nil
	}

	sc := state.Scorecards[seatIndex]
	if state.RollsRemaining == 0 {
		cat, _ := bestCategory(state.Dice, sc, state.Options.YachtBonus, cfg.Difficulty)
		return Action{Type: ActionScoreCategory, Category: cat}, nil
	}

	// Score immediately if a high-value combo is already achieved.
	if ok, _ := IsFiveOfAKind(state.Dice); ok {
		cat, _ := bestCategory(state.Dice, sc, state.Options.YachtBonus, cfg.Difficulty)
		return Action{Type: ActionScoreCategory, Category: cat}, nil
	}
	if _, used := sc.Entries[CatLargeStraight]; !used && ScoreCategory(state.Dice, CatLargeStraight, sc, state.Options.YachtBonus) == 40 {
		return Action{Type: ActionScoreCategory, Category: CatLargeStraight}, nil
	}

	wantHold := desiredHoldMask(state.Dice, sc, cfg.Difficulty)
	for i := range 5 {
		if state.Held[i] != wantHold[i] {
			idx := i
			return Action{Type: ActionToggleHold, DieIndex: &idx}, nil
		}
	}
	return Action{Type: ActionRoll}, nil
}
