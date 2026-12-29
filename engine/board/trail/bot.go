package trail

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction returns the CPU player's next legal action (draw_card).
func ComputeBotAction(state *GameState, seatIndex int, _ cards.BotConfig) (Action, error) {
	if err := validateState(state); err != nil {
		return Action{}, err
	}
	if state.Phase != PhasePlaying {
		return Action{}, errors.New("game is already finished")
	}
	if seatIndex != state.Turn {
		return Action{}, errors.New("not bot turn")
	}
	return Action{Type: ActionDrawCard}, nil
}
