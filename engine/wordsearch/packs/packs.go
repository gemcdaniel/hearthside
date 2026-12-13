// Package packs embeds curated, family-safe Word Search themed word lists.
package packs

import (
	"embed"
	"sort"
	"strings"
)

//go:embed data/*.txt
var dataFS embed.FS

// ThemeInfo summarizes an embedded Word Search theme pack without returning its full word list.
type ThemeInfo struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	WordCount int    `json:"wordCount"`
}

// ThemePack holds a curated family-safe Word Search theme and its uppercase ASCII words.
type ThemePack struct {
	ID    string   `json:"id"`
	Name  string   `json:"name"`
	Words []string `json:"words"`
}

type themeDef struct {
	id   string
	name string
}

var orderedThemeDefs = []themeDef{
	{id: "animals", name: "Animals"},
	{id: "kitchen", name: "Kitchen"},
	{id: "space", name: "Space"},
	{id: "nature", name: "Nature"},
	{id: "sports", name: "Sports"},
	{id: "ocean", name: "Ocean"},
	{id: "music", name: "Music"},
	{id: "seasons", name: "Seasons"},
	{id: "home", name: "Home"},
	{id: "travel", name: "Travel"},
	{id: "general", name: "General Mix"},
}

var (
	themeMap   map[string]ThemePack
	themeInfos []ThemeInfo
	defaultIDs []string
)

func init() {
	themeMap = make(map[string]ThemePack, len(orderedThemeDefs))
	themeInfos = make([]ThemeInfo, 0, len(orderedThemeDefs))
	defaultIDs = make([]string, 0, len(orderedThemeDefs))

	for _, def := range orderedThemeDefs {
		raw, err := dataFS.ReadFile("data/" + def.id + ".txt")
		if err != nil {
			panic("wordsearch/packs: missing embedded pack " + def.id + ": " + err.Error())
		}
		words := parseWordList(string(raw))
		pack := ThemePack{
			ID:    def.id,
			Name:  def.name,
			Words: words,
		}
		themeMap[def.id] = pack
		themeInfos = append(themeInfos, ThemeInfo{
			ID:        def.id,
			Name:      def.name,
			WordCount: len(words),
		})
		defaultIDs = append(defaultIDs, def.id)
	}
}

func parseWordList(raw string) []string {
	lines := strings.Split(raw, "\n")
	seen := make(map[string]struct{}, len(lines))
	words := make([]string, 0, len(lines))
	for _, line := range lines {
		w := strings.ToUpper(strings.TrimSpace(line))
		if w == "" {
			continue
		}
		if _, dup := seen[w]; dup {
			continue
		}
		seen[w] = struct{}{}
		words = append(words, w)
	}
	sort.Strings(words)
	return words
}

// ListThemes returns metadata for all embedded Word Search themes in deterministic display order.
func ListThemes() []ThemeInfo {
	out := make([]ThemeInfo, len(themeInfos))
	copy(out, themeInfos)
	return out
}

// DefaultThemeIDs returns all theme identifiers eligible for Daily or random theme rotation.
func DefaultThemeIDs() []string {
	out := make([]string, len(defaultIDs))
	copy(out, defaultIDs)
	return out
}

// ThemeByID looks up a themed word pack by identifier (case-insensitive) and returns a copy.
func ThemeByID(id string) (ThemePack, bool) {
	norm := strings.ToLower(strings.TrimSpace(id))
	pack, ok := themeMap[norm]
	if !ok {
		return ThemePack{}, false
	}
	wordsCopy := make([]string, len(pack.Words))
	copy(wordsCopy, pack.Words)
	pack.Words = wordsCopy
	return pack, true
}
