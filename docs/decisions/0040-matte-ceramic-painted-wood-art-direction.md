# D40: Matte Ceramic & Painted Wood art direction and provenance

- **Status:** Confirmed
- **Date:** 2026-12-08

## Context

Hearthside targets flagship studio polish appropriate for family puzzle games on phones, tablets, laptops, and 4K displays without relying on generic placeholder icons or external CDNs.

## Decision

Adopt a consistent **"Matte Ceramic & Painted Wood"** art direction for illustrated game covers, Daily Puzzle banners, brand emblems, and celebratory tokens. All illustrations are bundled offline inside `assets/` and logged in `assets/manifest.json` with exact source, license, generating tool, and terms URL (D6), keeping vector chrome and board rendering in crisp SVG/CSS.

## Consequences

- Games, Daily hero cards, and shell branding share a warm, cohesive, kid-friendly tactile visual language.
- Asset provenance remains strictly auditable for offline builds.
