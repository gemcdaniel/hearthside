import { TRAIL_THEMES, getThemeMeta, type TrailGameState, type TrailTheme } from './types';

const PAWN_SLOT_STORAGE_PREFIX = 'hearthside:wondertrail:pawnSlot:';

export function clampPawnSlot(slot: number): number {
  if (!Number.isFinite(slot)) {
    return 0;
  }
  return Math.max(0, Math.min(3, Math.floor(slot)));
}

export function loadPreferredPawnSlot(profileId: string): number {
  if (!profileId || typeof window === 'undefined' || !window.localStorage) {
    return 0;
  }
  try {
    const raw = window.localStorage.getItem(`${PAWN_SLOT_STORAGE_PREFIX}${profileId}`);
    if (raw === null) {
      return 0;
    }
    return clampPawnSlot(Number.parseInt(raw, 10));
  } catch {
    return 0;
  }
}

export function savePreferredPawnSlot(profileId: string, slot: number): void {
  if (!profileId || typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(
      `${PAWN_SLOT_STORAGE_PREFIX}${profileId}`,
      String(clampPawnSlot(slot)),
    );
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function resolveSoloSeatPawns(
  theme: TrailTheme,
  selectedSlot: number,
  seatCount: number,
): string[] {
  const pawns = getThemeMeta(theme).pawns;
  if (seatCount <= 0 || pawns.length === 0) {
    return [];
  }
  const primaryIdx = clampPawnSlot(selectedSlot) % pawns.length;
  const primaryPawn = pawns[primaryIdx]!;
  const ordered = [primaryPawn, ...pawns.filter((_, idx) => idx !== primaryIdx)];
  return Array.from({ length: seatCount }, (_, idx) => ordered[idx % ordered.length]!.id);
}

export function hydrateLegacyTrailState(state: TrailGameState): TrailGameState {
  const pawns = getThemeMeta(state.theme).pawns;
  const validIds = new Set(pawns.map((p) => p.id));
  const seatCount = state.seats.length;
  const raw = Array.isArray(state.seatPawns) ? state.seatPawns : [];

  const nextPawns: string[] = [];
  const used = new Set<string>();
  for (let i = 0; i < seatCount; i++) {
    const candidate = raw[i];
    if (candidate && validIds.has(candidate) && !used.has(candidate)) {
      nextPawns.push(candidate);
      used.add(candidate);
    } else {
      const fallback = pawns.find((p) => !used.has(p.id))?.id ?? pawns[i % pawns.length]?.id ?? '';
      nextPawns.push(fallback);
      if (fallback) {
        used.add(fallback);
      }
    }
  }

  const unchanged =
    raw.length === nextPawns.length && nextPawns.every((pawnId, idx) => raw[idx] === pawnId);
  if (unchanged) {
    return state;
  }
  return {
    ...state,
    seatPawns: nextPawns,
  };
}

export function inferThemeFromSeatPawns(
  pawnIds: readonly (string | undefined)[],
  fallback: TrailTheme,
): TrailTheme {
  for (const pawnId of pawnIds) {
    if (!pawnId) {
      continue;
    }
    const matched = TRAIL_THEMES.find((t) => t.pawns.some((p) => p.id === pawnId));
    if (matched) {
      return matched.id;
    }
  }
  return fallback;
}
