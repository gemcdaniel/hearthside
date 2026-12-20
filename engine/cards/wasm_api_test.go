package cards

import (
	"encoding/json"
	"testing"
)

func TestWASMAPIHelpers(t *testing.T) {
	// ListCharactersJSON
	rawChars := ListCharactersJSON()
	var charsResp listCharactersResponse
	if err := json.Unmarshal([]byte(rawChars), &charsResp); err != nil {
		t.Fatalf("unmarshal ListCharactersJSON error: %v", err)
	}
	if !charsResp.OK || len(charsResp.Characters) != 8 || charsResp.Version != EngineVersion {
		t.Fatalf("unexpected ListCharactersJSON response: %+v", charsResp)
	}

	// DealStandardJSON (4x5)
	rawStd := DealStandardJSON(`{"seed":77,"numHands":4,"cardsPerHand":5}`)
	var stdResp dealResponse
	if err := json.Unmarshal([]byte(rawStd), &stdResp); err != nil {
		t.Fatalf("unmarshal DealStandardJSON error: %v", err)
	}
	if !stdResp.OK || len(stdResp.Hands) != 4 || len(stdResp.Remaining) != 32 {
		t.Fatalf("unexpected DealStandardJSON response: ok=%v hands=%d rem=%d", stdResp.OK, len(stdResp.Hands), len(stdResp.Remaining))
	}

	// DealEuchreJSON (full shuffled deck when numHands=0, cardsPerHand=0)
	rawEuchre := DealEuchreJSON(`{"seed":5}`)
	var euchreResp dealResponse
	if err := json.Unmarshal([]byte(rawEuchre), &euchreResp); err != nil {
		t.Fatalf("unmarshal DealEuchreJSON error: %v", err)
	}
	if !euchreResp.OK || len(euchreResp.Hands) != 0 || len(euchreResp.Remaining) != 24 {
		t.Fatalf("unexpected DealEuchreJSON response: ok=%v hands=%d rem=%d", euchreResp.OK, len(euchreResp.Hands), len(euchreResp.Remaining))
	}

	// Invalid deal JSON and bounds
	var errResp jsonEnvelope
	if err := json.Unmarshal([]byte(DealStandardJSON(`{bad`)), &errResp); err != nil || errResp.OK {
		t.Fatalf("expected error envelope for malformed JSON, got ok=%v err=%v", errResp.OK, err)
	}
	if err := json.Unmarshal([]byte(DealEuchreJSON(`{"seed":1,"numHands":4,"cardsPerHand":7}`)), &errResp); err != nil || errResp.OK {
		t.Fatalf("expected error envelope for over-deal, got ok=%v err=%v", errResp.OK, err)
	}

	// TriggerBanterJSON
	rawBanter := TriggerBanterJSON(`{"seed":42,"turnBeat":1,"seatIndex":0,"characterId":"barnaby","event":"win_round"}`)
	var banterResp triggerBanterResponse
	if err := json.Unmarshal([]byte(rawBanter), &banterResp); err != nil {
		t.Fatalf("unmarshal TriggerBanterJSON error: %v", err)
	}
	if !banterResp.OK || !banterResp.Triggered || banterResp.Beat == nil || banterResp.Beat.Expression != ExprCelebrating {
		t.Fatalf("unexpected TriggerBanterJSON response: %+v", banterResp)
	}

	if err := json.Unmarshal([]byte(TriggerBanterJSON(`{"characterId":"nobody","event":"win_round"}`)), &errResp); err != nil || errResp.OK {
		t.Fatalf("expected error envelope for unknown character, got ok=%v err=%v", errResp.OK, err)
	}
	if err := json.Unmarshal([]byte(TriggerBanterJSON(`{bad`)), &errResp); err != nil || errResp.OK {
		t.Fatalf("expected error envelope for invalid banter JSON, got ok=%v err=%v", errResp.OK, err)
	}
}
