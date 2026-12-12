# D56: Family Word Challenge

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Families enjoy creating custom word puzzles for one another—such as a child picking today's 4-letter challenge or a parent setting a tricky 6-letter word—while Hearthside's kid-safe baseline forbids arbitrary free-text messages or unmoderated user strings.

## Decision

Allow signed-in household members to set a secret 4-, 5-, or 6-letter **Family Word Challenge** target for their household, **strictly validated server-side against the corresponding mode's curated Valid Guess dictionary** (`engine/wordtiles`) with zero arbitrary free text, comments, or custom messages.

## Consequences

- Family members get playful custom puzzles while maintaining the strict kid-safe no-free-text baseline.
- No manual moderation or free-text storage is needed because every secret target must be an uppercase ASCII dictionary word of exact mode length.
