package cards

import (
	"fmt"
	"strings"
)

// CharacterID uniquely identifies one of the 8 Hearthside CPU card-table characters.
type CharacterID string

// Canonical CPU character IDs (D65).
const (
	CharZorp       CharacterID = "zorp"
	CharPip        CharacterID = "pip"
	CharAurelia    CharacterID = "aurelia"
	CharBarnaby    CharacterID = "barnaby"
	CharNanaRuth   CharacterID = "nana_ruth"
	CharLeo        CharacterID = "leo"
	CharCaptainSal CharacterID = "captain_sal"
	CharMaya       CharacterID = "maya"
)

// Traits stores normalized (0.0..1.0) playstyle weights for a CPU character.
// These weights are independent of Difficulty.
type Traits struct {
	Aggression    float64 `json:"aggression"`
	RiskTolerance float64 `json:"riskTolerance"`
	DefensiveBias float64 `json:"defensiveBias"`
	WildcardBias  float64 `json:"wildcardBias"`
	TempoBias     float64 `json:"tempoBias"`
}

// Character describes immutable metadata and playstyle traits for a CPU opponent.
type Character struct {
	ID             CharacterID `json:"id"`
	Name           string      `json:"name"`
	Species        string      `json:"species"`
	PlaystyleLabel string      `json:"playstyleLabel"`
	Tagline        string      `json:"tagline"`
	SpriteAssetKey string      `json:"spriteAssetKey"`
	Traits         Traits      `json:"traits"`
}

var canonicalCharacters = []Character{
	{
		ID:             CharZorp,
		Name:           "Zorp",
		Species:        "Alien",
		PlaystyleLabel: "Analytical",
		Tagline:        "Calculates the odds across three galaxies.",
		SpriteAssetKey: "cpu/zorp",
		Traits: Traits{
			Aggression:    0.35,
			RiskTolerance: 0.25,
			DefensiveBias: 0.80,
			WildcardBias:  0.15,
			TempoBias:     0.45,
		},
	},
	{
		ID:             CharPip,
		Name:           "Pip",
		Species:        "Axolotl",
		PlaystyleLabel: "Wildcard",
		Tagline:        "Pure vibes, unpredictable draws, zero regrets.",
		SpriteAssetKey: "cpu/pip",
		Traits: Traits{
			Aggression:    0.55,
			RiskTolerance: 0.85,
			DefensiveBias: 0.20,
			WildcardBias:  0.95,
			TempoBias:     0.65,
		},
	},
	{
		ID:             CharAurelia,
		Name:           "Aurelia",
		Species:        "Unicorn",
		PlaystyleLabel: "Aggressive",
		Tagline:        "Plays every trump card with royal flair.",
		SpriteAssetKey: "cpu/aurelia",
		Traits: Traits{
			Aggression:    0.92,
			RiskTolerance: 0.72,
			DefensiveBias: 0.25,
			WildcardBias:  0.40,
			TempoBias:     0.80,
		},
	},
	{
		ID:             CharBarnaby,
		Name:           "Barnaby",
		Species:        "Bear",
		PlaystyleLabel: "Defensive",
		Tagline:        "Patient, cozy, and tough to catch off guard.",
		SpriteAssetKey: "cpu/barnaby",
		Traits: Traits{
			Aggression:    0.20,
			RiskTolerance: 0.22,
			DefensiveBias: 0.95,
			WildcardBias:  0.10,
			TempoBias:     0.30,
		},
	},
	{
		ID:             CharNanaRuth,
		Name:           "Nana Ruth",
		Species:        "Human",
		PlaystyleLabel: "Card Shark",
		Tagline:        "Offers you cookies while counting every spade.",
		SpriteAssetKey: "cpu/nana_ruth",
		Traits: Traits{
			Aggression:    0.70,
			RiskTolerance: 0.50,
			DefensiveBias: 0.78,
			WildcardBias:  0.22,
			TempoBias:     0.55,
		},
	},
	{
		ID:             CharLeo,
		Name:           "Leo",
		Species:        "Human",
		PlaystyleLabel: "Tempo",
		Tagline:        "Always pushing the pace and seizing the lead.",
		SpriteAssetKey: "cpu/leo",
		Traits: Traits{
			Aggression:    0.78,
			RiskTolerance: 0.65,
			DefensiveBias: 0.32,
			WildcardBias:  0.38,
			TempoBias:     0.95,
		},
	},
	{
		ID:             CharCaptainSal,
		Name:           "Captain Sal",
		Species:        "Human",
		PlaystyleLabel: "Gambler",
		Tagline:        "Trusts the wind, luck, and one bold call.",
		SpriteAssetKey: "cpu/captain_sal",
		Traits: Traits{
			Aggression:    0.68,
			RiskTolerance: 0.95,
			DefensiveBias: 0.18,
			WildcardBias:  0.72,
			TempoBias:     0.70,
		},
	},
	{
		ID:             CharMaya,
		Name:           "Maya",
		Species:        "Human",
		PlaystyleLabel: "Adaptive",
		Tagline:        "Reads the table quietly and shifts gears fast.",
		SpriteAssetKey: "cpu/maya",
		Traits: Traits{
			Aggression:    0.58,
			RiskTolerance: 0.48,
			DefensiveBias: 0.62,
			WildcardBias:  0.35,
			TempoBias:     0.64,
		},
	},
}

// Characters returns a copy of the canonical 8-character CPU roster.
func Characters() []Character {
	out := make([]Character, len(canonicalCharacters))
	copy(out, canonicalCharacters)
	return out
}

// CharacterByID looks up a CPU character by ID.
func CharacterByID(id CharacterID) (Character, bool) {
	for _, ch := range canonicalCharacters {
		if ch.ID == id {
			return ch, true
		}
	}
	return Character{}, false
}

// Difficulty controls CPU skill independently of character personality.
type Difficulty string

// Supported CPU difficulty tiers.
const (
	DifficultyEasy   Difficulty = "easy"
	DifficultyMedium Difficulty = "medium"
	DifficultyHard   Difficulty = "hard"
)

// ParseDifficulty parses a difficulty string ("easy", "medium", "hard").
func ParseDifficulty(raw string) (Difficulty, error) {
	switch Difficulty(strings.ToLower(strings.TrimSpace(raw))) {
	case DifficultyEasy:
		return DifficultyEasy, nil
	case DifficultyMedium:
		return DifficultyMedium, nil
	case DifficultyHard:
		return DifficultyHard, nil
	default:
		return "", fmt.Errorf("invalid difficulty %q (expected easy, medium, or hard)", raw)
	}
}

// BotConfig combines a character's independent personality Traits with
// difficulty-scaled competence parameters consumed by all card game AIs.
type BotConfig struct {
	Character      Character  `json:"character"`
	Difficulty     Difficulty `json:"difficulty"`
	MemoryAccuracy float64    `json:"memoryAccuracy"`
	NoiseRate      float64    `json:"noiseRate"`
	LookaheadDepth int        `json:"lookaheadDepth"`
	Traits         Traits     `json:"traits"`
}

// NewBotConfig builds a BotConfig for the specified character and difficulty.
func NewBotConfig(id CharacterID, diff Difficulty) (BotConfig, error) {
	ch, ok := CharacterByID(id)
	if !ok {
		return BotConfig{}, fmt.Errorf("unknown character id %q", id)
	}
	parsedDiff, err := ParseDifficulty(string(diff))
	if err != nil {
		return BotConfig{}, err
	}
	var memory, noise float64
	var depth int
	switch parsedDiff {
	case DifficultyEasy:
		memory = 0.35
		noise = 0.42
		depth = 0
	case DifficultyMedium:
		memory = 0.72
		noise = 0.16
		depth = 1
	case DifficultyHard:
		memory = 0.98
		noise = 0.03
		depth = 2
	}
	return BotConfig{
		Character:      ch,
		Difficulty:     parsedDiff,
		MemoryAccuracy: memory,
		NoiseRate:      noise,
		LookaheadDepth: depth,
		Traits:         ch.Traits,
	}, nil
}
