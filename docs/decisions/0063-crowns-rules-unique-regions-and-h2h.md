# D63: Crowns rules, unique-solution regions, and H2H

- **Status:** Confirmed
- **Date:** 2026-12-19
- **Context:** Phase 15 introduces **Crowns** (Queens / Star Battle logic puzzle), the fifth game of the `v2.3.0` family pack. Like Clearings and Nonograms, it must be pure Go (shared across the authoritative API and WebAssembly offline runtime), guarantee unique solvable boards without arbitrary guessing, stay kid-safe and calm, and support spoiler-free Head-to-Head races.
- **Decision:**
  - **Difficulties:** **Easy (6×6)**, **Medium (8×8)**, and **Hard (10×10)**.
  - **Core Rules:** Place exactly **1 crown** per row, **1 crown** per column, and **1 crown** per colored region; no two crowns may touch orthogonally or diagonally (8-directional non-adjacency).
  - **Guaranteed Unique Solutions:** Every Daily, Unlimited, and H2H board is generated deterministically in pure Go with 4-connected contiguous regions and verified by a backtracking/constraint solver to have **exact solution count == 1**.
  - **Assists:** Optional per-profile **Auto-Cross** (automatically marks X in the same row, column, region, and 8-adjacent cells when placing a crown) and **Highlight Conflicts** toggle in **Settings -> Gameplay**.
  - **Ranking & H2H:** Ranked by **solve time (`elapsedMs ASC`)**; H2H Opponent Strip broadcasts spoiler-free progress (`validCrownsPlaced / size`, never crown coordinates).
- **Consequences:**
  - `engine/crowns` stays strictly pure standard-library Go (`CGO_ENABLED=0`) and compiles cleanly to WebAssembly (`crowns-go.wasm`).
  - `services/api` can verify Daily leaderboards and H2H finishes authoritatively using `engine/crowns.VerifySolution` with zero client trust.
