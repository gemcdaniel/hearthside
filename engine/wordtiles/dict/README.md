# Wordtiles Tiered Dictionaries (D53)

All six word lists in this directory are embedded cleanly into `engine/wordtiles` via `//go:embed` so both the Go backend (`services/api`) and client WebAssembly (`wordtiles-go.wasm`) perform identical zero-allocation `O(log n)` lookups offline and online.

## Embedded Word Lists

| File            | Mode / Role                       | Count  | Entry Format                     |
| --------------- | --------------------------------- | ------ | -------------------------------- |
| `answers_4.txt` | 4-letter kid-friendly Answers     | 902    | Sorted uppercase ASCII (`4 + \n`) |
| `guesses_4.txt` | 4-letter kid-friendly Guesses     | 3,925  | Sorted uppercase ASCII (`4 + \n`) |
| `answers_5.txt` | 5-letter common English Answers   | 2,302  | Sorted uppercase ASCII (`5 + \n`) |
| `guesses_5.txt` | 5-letter standard Valid Guesses   | 10,928 | Sorted uppercase ASCII (`5 + \n`) |
| `answers_6.txt` | 6-letter common English Answers   | 2,500  | Sorted uppercase ASCII (`6 + \n`) |
| `guesses_6.txt` | 6-letter standard Valid Guesses   | 17,669 | Sorted uppercase ASCII (`6 + \n`) |

## Invariants

- Every word is uppercase ASCII (`A`–`Z`) of exact mode length (`4`, `5`, or `6`), terminated by `\n` (fixed stride `length + 1` bytes).
- Every file is strictly sorted in ascending lexicographical order with zero duplicates.
- Every Answer list is a strict subset of its corresponding Valid Guess list (`answers_N ⊆ guesses_N`).
- Simple regular `-S` plurals are excluded from Answer lists while remaining valid in Guess lists.
- `4-letter` Answers and Valid Guesses pass Hearthside's kid-friendly safety filters (zero profanity, slurs, alcohol/tobacco/drug terms, or adult slang).

## Sources & Licensing

These word lists were derived by intersecting, filtering, and ranking exclusively public-domain and permissively licensed English corpora:

1. **ENABLE1 (`enable1.txt`)** — *Enhanced North American Benchmark LExicon*, explicitly placed in the **Public Domain** by M. Cooper and Alan Beale.
2. **SCOWL (`hunspell-en-us` / `en_US.dic` + `en_US.aff`)** — *Spell Checker Oriented Word Lists*, Copyright 2000–2011 Kevin Atkinson; permissive MIT-style license granting unrestricted rights to use, copy, modify, and distribute for any purpose without fee (with Moby Words II public-domain contributions).
3. **`dwyl/english-words` (`words_alpha.txt`)** — Unlicense / Public Domain English word corpus derived from InfoChimps / SCOWL, used solely for valid-guess coverage after intersection with observed frequency corpora.
4. **Word Frequency & Kid-Safe Curation:** Ranked using Peter Norvig's unigram frequency counts from Google Web Trillion Word Corpus (`count_1w.txt`) and `first20hours/google-10000-english` (`20k.txt` / `google-10000-english-usa-no-swears.txt`, MIT License), paired with Hearthside's kid-safety and abbreviation filters.
