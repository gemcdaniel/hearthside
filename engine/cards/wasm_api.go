package cards

import "encoding/json"

type jsonEnvelope struct {
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
}

func errorJSON(msg string) string {
	data, _ := json.Marshal(jsonEnvelope{OK: false, Error: msg})
	return string(data)
}

func marshalOK(payload any) string {
	data, err := json.Marshal(payload)
	if err != nil {
		return errorJSON(err.Error())
	}
	return string(data)
}

type listCharactersResponse struct {
	OK         bool        `json:"ok"`
	Version    string      `json:"version"`
	Characters []Character `json:"characters"`
}

// ListCharactersJSON returns the canonical 8-character CPU roster as JSON.
func ListCharactersJSON() string {
	return marshalOK(listCharactersResponse{
		OK:         true,
		Version:    EngineVersion,
		Characters: Characters(),
	})
}

type dealRequest struct {
	Seed         uint64 `json:"seed"`
	NumHands     int    `json:"numHands"`
	CardsPerHand int    `json:"cardsPerHand"`
}

type dealResponse struct {
	OK        bool     `json:"ok"`
	Version   string   `json:"version"`
	Hands     [][]Card `json:"hands"`
	Remaining []Card   `json:"remaining"`
}

func dealJSON(deck []Card, rawReq string) string {
	var req dealRequest
	if rawReq != "" {
		if err := json.Unmarshal([]byte(rawReq), &req); err != nil {
			return errorJSON("invalid deal request JSON: " + err.Error())
		}
	}
	shuffled := Shuffle(deck, req.Seed)
	if req.NumHands == 0 && req.CardsPerHand == 0 {
		return marshalOK(dealResponse{
			OK:        true,
			Version:   EngineVersion,
			Hands:     [][]Card{},
			Remaining: shuffled,
		})
	}
	hands, remaining, err := Deal(shuffled, req.NumHands, req.CardsPerHand)
	if err != nil {
		return errorJSON(err.Error())
	}
	return marshalOK(dealResponse{
		OK:        true,
		Version:   EngineVersion,
		Hands:     hands,
		Remaining: remaining,
	})
}

// DealStandardJSON deterministically shuffles and deals a 52-card standard deck.
func DealStandardJSON(rawReq string) string {
	return dealJSON(StandardDeck(), rawReq)
}

// DealEuchreJSON deterministically shuffles and deals a 24-card Euchre deck.
func DealEuchreJSON(rawReq string) string {
	return dealJSON(EuchreDeck(), rawReq)
}

type triggerBanterRequest struct {
	Seed         uint64      `json:"seed"`
	TurnBeat     int         `json:"turnBeat"`
	SeatIndex    int         `json:"seatIndex"`
	CharacterID  CharacterID `json:"characterId"`
	Event        BanterEvent `json:"event"`
	SeatCooldown int         `json:"seatCooldown,omitempty"`
}

type triggerBanterResponse struct {
	OK        bool        `json:"ok"`
	Triggered bool        `json:"triggered"`
	Beat      *BanterBeat `json:"beat,omitempty"`
}

// TriggerBanterJSON returns a deterministic BanterBeat for a single card-table event.
func TriggerBanterJSON(rawReq string) string {
	var req triggerBanterRequest
	if err := json.Unmarshal([]byte(rawReq), &req); err != nil {
		return errorJSON("invalid banter request JSON: " + err.Error())
	}
	if _, ok := CharacterByID(req.CharacterID); !ok {
		return errorJSON("unknown characterId: " + string(req.CharacterID))
	}
	engine := NewBanterEngine(req.Seed, req.SeatCooldown)
	beat, triggered := engine.Trigger(req.TurnBeat, req.SeatIndex, req.CharacterID, req.Event)
	if !triggered {
		return marshalOK(triggerBanterResponse{OK: true, Triggered: false})
	}
	return marshalOK(triggerBanterResponse{OK: true, Triggered: true, Beat: &beat})
}
