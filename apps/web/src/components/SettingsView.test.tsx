import {
  createDefaultProfileSettings,
  type AudioService,
  type Profile,
} from '@hearthside/game-core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsView } from './SettingsView';

const NOOP_AUDIO: AudioService = {
  unlock: async () => {},
  playSfx: () => {},
  setSfxEnabled: () => {},
  setSfxVolume: () => {},
  setMusicEnabled: () => {},
  setMusicVolume: () => {},
  playMusicTrack: () => {},
  stopMusic: () => {},
};

const TEST_PROFILE: Profile = {
  id: 'guest',
  name: 'Guest',
  avatarId: 'bear',
  accentColor: 'cobalt',
  createdAt: '2026-12-20T00:00:00.000Z',
  isGuest: true,
};

describe('SettingsView', () => {
  it('renders Card Games CPU Banter toggle defaulting ON and updates settings', () => {
    const onUpdateSettings = vi.fn();
    render(
      <SettingsView
        activeProfile={TEST_PROFILE}
        isGuest
        remoteUser={null}
        providers={null}
        backendOnline={false}
        settings={createDefaultProfileSettings('light')}
        audio={NOOP_AUDIO}
        onUpdateSettings={onUpdateSettings}
        onDataImported={async () => {}}
        onUserUpdated={async () => {}}
        onSyncNow={async () => {}}
        onSignOut={async () => {}}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Card Games' })).toBeInTheDocument();
    const toggle = screen.getByRole('checkbox', { name: 'CPU Banter' });
    expect(toggle).toBeChecked();

    fireEvent.click(toggle);
    expect(onUpdateSettings).toHaveBeenCalledTimes(1);
    const updated = onUpdateSettings.mock.calls[0]?.[0];
    expect(updated?.gameSettings?.cards?.cpuBanterEnabled).toBe(false);
  });
});
