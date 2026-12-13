# Word Search Themed Word Packs

## Provenance & Licensing

All word lists in `engine/wordsearch/packs/data/*.txt` (`animals`, `general`, `home`, `kitchen`, `music`, `nature`, `ocean`, `seasons`, `space`, `sports`, `travel`) are original, family-safe vocabulary lists authored specifically for Hearthside under the repository's `LICENSE`.

## Selection Criteria

- Strictly uppercase ASCII `A–Z`, lengths `3–10` characters.
- Kid-safe and family-friendly: everyday concrete nouns, verbs, and seasonal/hobby terms with zero profanity, slurs, or obscure jargon.
- Embedded directly into the pure-Go `engine/wordsearch/packs` package via `//go:embed` so native Go binaries (`services/api`) and `wordsearch-go.wasm` share identical word lists offline.
