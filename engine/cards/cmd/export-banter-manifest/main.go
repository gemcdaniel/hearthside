// Command export-banter-manifest exports the authoritative engine/cards banter catalog
// to assets/audio/voices/manifest.json for optional voice-clip rendering (D74).
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

type voiceProfile struct {
	VoiceHint string  `json:"voiceHint"`
	Pitch     float64 `json:"pitch"`
	Rate      float64 `json:"rate"`
}

type manifestEntry struct {
	LineID       string            `json:"lineId"`
	CharacterID  cards.CharacterID `json:"characterId"`
	Event        cards.BanterEvent `json:"event"`
	Tier         cards.BanterTier  `json:"tier"`
	Text         string            `json:"text"`
	DurationMs   int               `json:"durationMs"`
	VoiceProfile voiceProfile      `json:"voiceProfile"`
}

type manifestFile struct {
	Version int             `json:"version"`
	Entries []manifestEntry `json:"entries"`
}

var profiles = map[cards.CharacterID]voiceProfile{
	cards.CharZorp:       {VoiceHint: "bright-synth-tenor", Pitch: 1.18, Rate: 1.04},
	cards.CharPip:        {VoiceHint: "cheerful-high", Pitch: 1.32, Rate: 1.1},
	cards.CharAurelia:    {VoiceHint: "theatrical-alto", Pitch: 1.08, Rate: 0.98},
	cards.CharBarnaby:    {VoiceHint: "warm-baritone", Pitch: 0.84, Rate: 0.9},
	cards.CharNanaRuth:   {VoiceHint: "sharp-warm-elder", Pitch: 0.96, Rate: 0.95},
	cards.CharLeo:        {VoiceHint: "brisk-tenor", Pitch: 1.02, Rate: 1.12},
	cards.CharCaptainSal: {VoiceHint: "boisterous-bass", Pitch: 0.8, Rate: 0.96},
	cards.CharMaya:       {VoiceHint: "calm-confident-mezzo", Pitch: 1.04, Rate: 1.0},
}

func main() {
	outPath := filepath.Join("assets", "audio", "voices", "manifest.json")
	if len(os.Args) > 1 {
		outPath = os.Args[1]
	}

	rawEntries := cards.AllBanterEntries()
	out := manifestFile{
		Version: 1,
		Entries: make([]manifestEntry, 0, len(rawEntries)),
	}
	for _, entry := range rawEntries {
		out.Entries = append(out.Entries, manifestEntry{
			LineID:       entry.LineID,
			CharacterID:  entry.CharacterID,
			Event:        entry.Event,
			Tier:         entry.Tier,
			Text:         entry.Text,
			DurationMs:   entry.DurationMs,
			VoiceProfile: profiles[entry.CharacterID],
		})
	}

	if err := os.MkdirAll(filepath.Dir(outPath), 0o750); err != nil {
		fmt.Fprintf(os.Stderr, "mkdir failed: %v\n", err)
		os.Exit(1)
	}
	data, err := json.MarshalIndent(out, "", "  ")
	if err != nil {
		fmt.Fprintf(os.Stderr, "marshal failed: %v\n", err)
		os.Exit(1)
	}
	data = append(data, '\n')
	if err := os.WriteFile(outPath, data, 0o600); err != nil {
		fmt.Fprintf(os.Stderr, "write failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("exported %d banter entries to %s\n", len(out.Entries), outPath)
}
