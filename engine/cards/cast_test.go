package cards

import "testing"

func TestCanonicalCharacters(t *testing.T) {
	chars := Characters()
	if len(chars) != 8 {
		t.Fatalf("Characters() len = %d, want 8", len(chars))
	}

	expected := []CharacterID{
		CharZorp,
		CharPip,
		CharAurelia,
		CharBarnaby,
		CharNanaRuth,
		CharLeo,
		CharCaptainSal,
		CharMaya,
	}
	seen := make(map[CharacterID]bool, len(chars))
	for _, ch := range chars {
		if seen[ch.ID] {
			t.Fatalf("duplicate character id: %s", ch.ID)
		}
		seen[ch.ID] = true
		if ch.Name == "" || ch.Species == "" || ch.PlaystyleLabel == "" || ch.Tagline == "" || ch.SpriteAssetKey == "" {
			t.Fatalf("character %s missing required metadata: %+v", ch.ID, ch)
		}
		for name, val := range map[string]float64{
			"Aggression":    ch.Traits.Aggression,
			"RiskTolerance": ch.Traits.RiskTolerance,
			"DefensiveBias": ch.Traits.DefensiveBias,
			"WildcardBias":  ch.Traits.WildcardBias,
			"TempoBias":     ch.Traits.TempoBias,
		} {
			if val < 0 || val > 1 {
				t.Errorf("character %s trait %s = %f out of [0,1]", ch.ID, name, val)
			}
		}
	}
	for _, id := range expected {
		ch, ok := CharacterByID(id)
		if !ok || ch.ID != id {
			t.Fatalf("CharacterByID(%q) failed", id)
		}
	}
	if _, ok := CharacterByID("unknown"); ok {
		t.Error("CharacterByID(unknown) should return false")
	}

	// Mutating returned slice must not mutate canonical roster.
	chars[0].Name = "MUTATED"
	zorp, _ := CharacterByID(CharZorp)
	if zorp.Name != "Zorp" {
		t.Fatal("Characters() did not return a defensive copy")
	}
}

func TestParseDifficultyAndBotConfig(t *testing.T) {
	for _, raw := range []string{"easy", "MEDIUM", " hard "} {
		if _, err := ParseDifficulty(raw); err != nil {
			t.Errorf("ParseDifficulty(%q) unexpected error: %v", raw, err)
		}
	}
	if _, err := ParseDifficulty("impossible"); err == nil {
		t.Error("ParseDifficulty(impossible) expected error")
	}

	easy, err := NewBotConfig(CharPip, DifficultyEasy)
	if err != nil {
		t.Fatalf("NewBotConfig easy error: %v", err)
	}
	med, err := NewBotConfig(CharPip, DifficultyMedium)
	if err != nil {
		t.Fatalf("NewBotConfig medium error: %v", err)
	}
	hard, err := NewBotConfig(CharPip, DifficultyHard)
	if err != nil {
		t.Fatalf("NewBotConfig hard error: %v", err)
	}

	if !(easy.MemoryAccuracy < med.MemoryAccuracy && med.MemoryAccuracy < hard.MemoryAccuracy) {
		t.Fatalf("MemoryAccuracy should strictly increase with difficulty: %f, %f, %f",
			easy.MemoryAccuracy, med.MemoryAccuracy, hard.MemoryAccuracy)
	}
	if !(easy.NoiseRate > med.NoiseRate && med.NoiseRate > hard.NoiseRate) {
		t.Fatalf("NoiseRate should strictly decrease with difficulty: %f, %f, %f",
			easy.NoiseRate, med.NoiseRate, hard.NoiseRate)
	}
	if !(easy.LookaheadDepth < med.LookaheadDepth && med.LookaheadDepth < hard.LookaheadDepth) {
		t.Fatalf("LookaheadDepth should strictly increase with difficulty: %d, %d, %d",
			easy.LookaheadDepth, med.LookaheadDepth, hard.LookaheadDepth)
	}
	// Personality traits remain independent of difficulty.
	if easy.Traits != med.Traits || med.Traits != hard.Traits {
		t.Fatalf("Traits changed across difficulties for %s", CharPip)
	}

	if _, err := NewBotConfig("missing", DifficultyEasy); err == nil {
		t.Error("expected error for unknown character")
	}
	if _, err := NewBotConfig(CharZorp, "bogus"); err == nil {
		t.Error("expected error for invalid difficulty")
	}
}
