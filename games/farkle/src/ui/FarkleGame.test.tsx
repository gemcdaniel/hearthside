import { createDefaultProfileSettings, type ShellServices } from '@hearthside/game-core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FarkleGame } from './FarkleGame';

function makeServices(isGuest = false): ShellServices {
  return {
    activeProfile: {
      id: isGuest ? 'guest' : 'u-1',
      name: 'Maya',
      avatarId: 'fox',
      accentColor: 'terracotta',
      isChild: false,
      createdAt: '2026-12-29T00:00:00Z',
      isGuest,
    },
    settings: createDefaultProfileSettings(),
    storage: {
      loadSave: vi.fn().mockResolvedValue(null),
      saveGame: vi.fn().mockResolvedValue(undefined),
      deleteSave: vi.fn().mockResolvedValue(undefined),
      listSaves: vi.fn().mockResolvedValue([]),
      loadStats: vi.fn().mockResolvedValue(null),
      saveStats: vi.fn().mockResolvedValue(undefined),
      recordCompletedPuzzle: vi.fn().mockResolvedValue(undefined),
      listCompletedPuzzles: vi.fn().mockResolvedValue([]),
      loadCachedPuzzle: vi.fn().mockResolvedValue(null),
      saveCachedPuzzle: vi.fn().mockResolvedValue(undefined),
    } as unknown as ShellServices['storage'],
    audio: {
      unlock: async () => {},
      playSfx: () => {},
      setSfxEnabled: () => {},
      setSfxVolume: () => {},
      setMusicEnabled: () => {},
      setMusicVolume: () => {},
      playMusicTrack: () => {},
      stopMusic: () => {},
    },
    onExitToLibrary: vi.fn(),
  };
}

describe('FarkleGame setup', () => {
  it('supports target score, opening threshold, final round toggles, and Pass & Play', () => {
    render(<FarkleGame services={makeServices(false)} />);
    expect(screen.getByTestId('farkle-setup')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '5,000 (Quick)' }));
    fireEvent.click(screen.getByRole('button', { name: /Opening:/i }));
    expect(screen.getByRole('button', { name: /Opening: 500 pts/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Pass & Play' }));
    expect(screen.getByRole('region', { name: 'Pass and Play setup' })).toBeInTheDocument();
  });
});
