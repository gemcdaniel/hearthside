package farkle

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func pickAllEligibleIndices(dice []int) []int {
	mask := ScoringEligibleMask(dice)
	idx := make([]int, 0, len(dice))
	for i, ok := range mask {
		if ok {
			idx = append(idx, i)
		}
	}
	return idx
}

func sameIndices(selectedMask []bool, want []int) bool {
	wantMap := make(map[int]bool, len(want))
	for _, i := range want {
		wantMap[i] = true
	}
	for i, sel := range selectedMask {
		if sel != wantMap[i] {
			return false
		}
	}
	return len(wantMap) > 0
}

// ComputeBotAction chooses a risk-adjusted Farkle action for seatIndex.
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
	if len(state.ActiveDice) == 0 {
		return Action{Type: ActionRoll}, nil
	}

	want := pickAllEligibleIndices(state.ActiveDice)
	if !sameIndices(state.SelectedMask, want) {
		return Action{Type: ActionSelectDice, Indices: want}, nil
	}

	// Evaluate whether to bank or keep rolling.
	chosen := make([]int, 0, len(want))
	for _, i := range want {
		chosen = append(chosen, state.ActiveDice[i])
	}
	selScore, _ := EvaluateSelection(chosen)
	bankTotal := state.TurnBank + selScore
	remaining := len(state.ActiveDice) - len(want)
	if remaining == 0 {
		// Hot Dice! Always roll 6 fresh dice unless banking secures a huge win during final round.
		leaderScore := 0
		for i, sc := range state.Scores {
			if i != seatIndex && sc > leaderScore {
				leaderScore = sc
			}
		}
		if state.FinalRoundActive && state.Scores[seatIndex]+bankTotal > leaderScore {
			return Action{Type: ActionBank}, nil
		}
		return Action{Type: ActionRoll}, nil
	}

	// Respect opening threshold before banking.
	if state.Scores[seatIndex] == 0 && bankTotal < state.Options.OpeningThreshold {
		return Action{Type: ActionRoll}, nil
	}

	// Final round chase: keep rolling until beating the current leader.
	if state.FinalRoundActive {
		leader := 0
		for i, sc := range state.Scores {
			if i != seatIndex && sc > leader {
				leader = sc
			}
		}
		if state.Scores[seatIndex]+bankTotal <= leader {
			return Action{Type: ActionRoll}, nil
		}
		return Action{Type: ActionBank}, nil
	}

	// Risk-adjusted thresholds by remaining dice count and CPU difficulty.
	var bankThreshold int
	switch cfg.Difficulty {
	case cards.DifficultyEasy:
		bankThreshold = 300
	case cards.DifficultyHard:
		switch remaining {
		case 1:
			bankThreshold = 200
		case 2:
			bankThreshold = 350
		case 3:
			bankThreshold = 550
		default:
			bankThreshold = 900
		}
	default:
		switch remaining {
		case 1:
			bankThreshold = 250
		case 2:
			bankThreshold = 400
		case 3:
			bankThreshold = 500
		default:
			bankThreshold = 750
		}
	}

	if bankTotal >= bankThreshold || state.Scores[seatIndex]+bankTotal >= state.Options.TargetScore {
		return Action{Type: ActionBank}, nil
	}
	return Action{Type: ActionRoll}, nil
}
