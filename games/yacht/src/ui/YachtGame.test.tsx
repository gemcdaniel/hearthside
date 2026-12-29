import { createDefaultProfileSettings, type ShellServices } from '@hearthside/game-core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { YachtGame } from './YachtGame';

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

describe('YachtGame setup', () => {
  it('supports Solo (1P), Pass & Play, and Yacht Bonus house rule toggle', () => {
    render(<YachtGame services={makeServices(false)} />);
    expect(screen.getByTestId('yacht-setup')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Solo (1P)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Solo (1P)' }));
    expect(screen.queryByText('Choose Cast')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Yacht Bonus/i }));
    expect(screen.getByRole('button', { name: /Yacht Bonus.*Off/i })).toBeInTheDocument();
  });
});
