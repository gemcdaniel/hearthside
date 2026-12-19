# Lettergrid Dictionary (D60)

`words.txt.gz` is embedded into `engine/lettergrid` via `//go:embed` so both the Go backend (`services/api`) and client WebAssembly (`lettergrid-go.wasm`) share the exact same English dictionary offline and online.

At runtime, `dict.go` decompresses `words.txt.gz` once via `sync.Once` and builds a compact CSR (compressed sparse row) prefix trie with zero pointers per node for fast allocation-free `IsWord`, `HasPrefix`, and DFS board-solver traversal.

## Embedded Word List Summary

- **File:** `words.txt.gz` (reproducible gzip level 9, `mtime=0`)
- **Total words:** 121,240
- **Raw size:** 1,135,190 bytes
- **Compressed size:** 329,361 bytes
- **Format:** Sorted, deduplicated uppercase ASCII words (`A–Z`), lengths `3–16`, separated by `\n`.

| Length | Count  |
| ------ | ------ |
| 3      | 1,055  |
| 4      | 4,112  |
| 5      | 10,985 |
| 6      | 17,732 |
| 7      | 15,200 |
| 8      | 17,020 |
| 9      | 16,284 |
| 10     | 13,631 |
| 11     | 10,084 |
| 12     | 6,783  |
| 13     | 4,187  |
| 14     | 2,288  |
| 15     | 1,253  |
| 16     | 626    |

## Sources & Licensing

1. **SCOWL (`hunspell-en-us` / `/usr/share/hunspell/en_US.dic` + `en_US.aff`)** — *Spell Checker Oriented Word Lists*, Copyright 2000–2011 Kevin Atkinson; permissive MIT-style license allowing unrestricted use, modification, and redistribution. Expanded using single-step `PFX`/`SFX` affix rules while excluding proper nouns/acronyms, possessive `M` flags, compound-only `c` flags, and `!` (`NOSUGGEST`) entries.
2. **Hearthside Wordtiles Valid Guesses (`engine/wordtiles/dict/guesses_{4,5,6}.txt`)** — Derived from Public Domain **ENABLE1** and **SCOWL**.
3. **Hearthside Word Search Packs (`engine/wordsearch/packs/data/*.txt`)** — Family-safe themed everyday vocabulary.
4. **Family-Safety Filter:** Filtered against profanity, slurs, vulgar/adult terms, and their regular inflections so the dictionary stays kid-friendly and suitable for family play.
