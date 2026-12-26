# Hearthside SVG Card Deck Registry

Drop in a new SVG deck without modifying any card game engine or UI component:

1. Define a `CardDeckDefinition` object implementing:
   - `id`, `name`, `description`, `tags`, `defaultBack`
   - `palette` (`faceBg`, `faceBorder`, `redSuit`, `blackSuit`, optional `diamondSuit`/`clubSuit` for 4-color clarity, `goldAccent`, `goldSoft`, `frameStroke`, `cornerFont`)
   - `renderSuitPip(suit, className)`
   - `renderCourtArt(rank, suit)` (`11` = Jack, `12` = Queen, `13` = King)
   - `renderJokerArt()`
   - `renderCardBack(pattern)`
2. Export it from `decks.tsx` and add it to `DECK_REGISTRY` + `CARD_DECK_OPTIONS` in `registry.ts` (or call `registerCardDeck(def)` at runtime for staged previews).
3. Add a matching `[data-card-face='<id>']` block in `packages/ui/src/tokens.css` and add the ID to `CardFaceStyleId` in `packages/ui/src/tabletopTheme.ts`.
