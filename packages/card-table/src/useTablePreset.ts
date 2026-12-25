import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useMemo, useState } from 'react';
import type { CpuDifficulty, OpponentSlotSelection } from './types';

export interface TablePresetData<TRules extends Record<string, unknown>> {
  readonly opponentCount: number;
  readonly difficulty: CpuDifficulty;
  readonly opponents: readonly OpponentSlotSelection[];
  readonly rules: TRules;
}

export interface UseTablePresetResult<TRules extends Record<string, unknown>> {
  readonly preset: TablePresetData<TRules>;
  readonly resetKey: number;
  readonly hasSavedPreset: boolean;
  readonly savePreset: (next: TablePresetData<TRules>) => void;
  readonly updateRules: (partial: Partial<TRules>) => void;
  readonly resetToDefaults: () => void;
}

function getStorageKey(profileId: string, gameId: string): string {
  return `hearthside:preset:${profileId}:${gameId}`;
}

function readStoredPreset<TRules extends Record<string, unknown>>(
  key: string,
): Partial<TablePresetData<TRules>> | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    return parsed as Partial<TablePresetData<TRules>>;
  } catch {
    return null;
  }
}

export function useTablePreset<TRules extends Record<string, unknown>>(
  services: ShellServices,
  gameId: string,
  defaults: TablePresetData<TRules>,
  childDefaults?: Partial<TablePresetData<TRules>>,
): UseTablePresetResult<TRules> {
  const storageKey = getStorageKey(services.activeProfile.id, gameId);
  const isChild = Boolean(services.activeProfile.isChild);

  const effectiveDefaults = useMemo<TablePresetData<TRules>>(() => {
    if (!isChild || !childDefaults) {
      return defaults;
    }
    return {
      opponentCount: childDefaults.opponentCount ?? defaults.opponentCount,
      difficulty: childDefaults.difficulty ?? 'easy',
      opponents: childDefaults.opponents ?? defaults.opponents,
      rules: { ...defaults.rules, ...(childDefaults.rules ?? {}) },
    };
  }, [isChild, defaults, childDefaults]);

  const [initialLoaded] = useState<{
    preset: TablePresetData<TRules>;
    hasSaved: boolean;
  }>(() => {
    const stored = readStoredPreset<TRules>(storageKey);
    if (!stored) {
      return { preset: effectiveDefaults, hasSaved: false };
    }
    return {
      hasSaved: true,
      preset: {
        opponentCount:
          typeof stored.opponentCount === 'number'
            ? stored.opponentCount
            : effectiveDefaults.opponentCount,
        difficulty:
          stored.difficulty === 'easy' ||
          stored.difficulty === 'medium' ||
          stored.difficulty === 'hard'
            ? stored.difficulty
            : effectiveDefaults.difficulty,
        opponents: Array.isArray(stored.opponents)
          ? (stored.opponents as OpponentSlotSelection[])
          : effectiveDefaults.opponents,
        rules: {
          ...effectiveDefaults.rules,
          ...(stored.rules && typeof stored.rules === 'object' ? stored.rules : {}),
        },
      },
    };
  });

  const [preset, setPreset] = useState<TablePresetData<TRules>>(initialLoaded.preset);
  const [hasSavedPreset, setHasSavedPreset] = useState(initialLoaded.hasSaved);
  const [resetKey, setResetKey] = useState(0);

  const writePreset = useCallback(
    (next: TablePresetData<TRules>) => {
      setPreset(next);
      setHasSavedPreset(true);
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore quota/storage errors cleanly.
        }
      }
    },
    [storageKey],
  );

  const updateRules = useCallback(
    (partial: Partial<TRules>) => {
      setPreset((curr) => {
        const next: TablePresetData<TRules> = {
          ...curr,
          rules: { ...curr.rules, ...partial },
        };
        if (typeof window !== 'undefined' && window.localStorage) {
          try {
            window.localStorage.setItem(storageKey, JSON.stringify(next));
          } catch {
            // Ignore quota/storage errors cleanly.
          }
        }
        return next;
      });
      setHasSavedPreset(true);
    },
    [storageKey],
  );

  const resetToDefaults = useCallback(() => {
    setPreset(effectiveDefaults);
    setHasSavedPreset(false);
    setResetKey((k) => k + 1);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // Ignore storage errors cleanly.
      }
    }
  }, [effectiveDefaults, storageKey]);

  return {
    preset,
    resetKey,
    hasSavedPreset,
    savePreset: writePreset,
    updateRules,
    resetToDefaults,
  };
}
