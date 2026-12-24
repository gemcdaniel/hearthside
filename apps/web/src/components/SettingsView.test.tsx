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

  it('renders Tabletop & Themes pickers and updates table, card back, face style, and holiday mode', () => {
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

    fireEvent.click(screen.getByRole('button', { name: 'Navy Linen' }));
    expect(onUpdateSettings.mock.calls[0]?.[0]?.gameSettings?.cards?.tableTheme).toBe('navy_linen');

    fireEvent.click(screen.getByRole('button', { name: 'Midnight Star' }));
    expect(onUpdateSettings.mock.calls[1]?.[0]?.gameSettings?.cards?.cardBack).toBe(
      'midnight_star',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Crisp High-Contrast' }));
    expect(onUpdateSettings.mock.calls[2]?.[0]?.gameSettings?.cards?.cardFaceStyle).toBe('crisp');

    fireEvent.change(screen.getByLabelText(/Holiday Themes/), {
      target: { value: 'halloween' },
    });
    expect(onUpdateSettings.mock.calls[3]?.[0]?.gameSettings?.cards?.holidayThemeMode).toBe(
      'halloween',
    );
  });

  it('updates Ambient Track and Holiday Music preferences', () => {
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

    fireEvent.change(screen.getByLabelText('Ambient Track'), {
      target: { value: 'evening_lounge' },
    });
    expect(onUpdateSettings.mock.calls[0]?.[0]?.gameSettings?.cards?.ambientTrack).toBe(
      'evening_lounge',
    );

    fireEvent.change(screen.getByLabelText('Holiday Music'), {
      target: { value: 'off' },
    });
    expect(onUpdateSettings.mock.calls[1]?.[0]?.gameSettings?.cards?.holidayMusicMode).toBe('off');
  });

  it('hides Adult Banter for guest and child accounts and shows/persists it for adult accounts', () => {
    const onUpdateSettings = vi.fn();
    const { rerender } = render(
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
    expect(
      screen.queryByRole('checkbox', { name: 'Adult Banter (PG-13)' }),
    ).not.toBeInTheDocument();

    const childUser = {
      id: 'u-kid',
      email: 'kid@family.example',
      nickname: 'Sam',
      role: 'member' as const,
      status: 'approved' as const,
      isChild: true,
      avatarSource: 'preset' as const,
      presetAvatarId: 'fox' as const,
      accent: 'cobalt' as const,
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    };
    rerender(
      <SettingsView
        activeProfile={TEST_PROFILE}
        isGuest={false}
        remoteUser={childUser}
        providers={null}
        backendOnline
        settings={createDefaultProfileSettings('light')}
        audio={NOOP_AUDIO}
        onUpdateSettings={onUpdateSettings}
        onDataImported={async () => {}}
        onUserUpdated={async () => {}}
        onSyncNow={async () => {}}
        onSignOut={async () => {}}
      />,
    );
    expect(
      screen.queryByRole('checkbox', { name: 'Adult Banter (PG-13)' }),
    ).not.toBeInTheDocument();

    rerender(
      <SettingsView
        activeProfile={TEST_PROFILE}
        isGuest={false}
        remoteUser={{ ...childUser, id: 'u-adult', isChild: false }}
        providers={null}
        backendOnline
        settings={createDefaultProfileSettings('light')}
        audio={NOOP_AUDIO}
        onUpdateSettings={onUpdateSettings}
        onDataImported={async () => {}}
        onUserUpdated={async () => {}}
        onSyncNow={async () => {}}
        onSignOut={async () => {}}
      />,
    );

    const adultToggle = screen.getByRole('checkbox', { name: 'Adult Banter (PG-13)' });
    expect(adultToggle).not.toBeChecked();
    fireEvent.click(adultToggle);
    expect(onUpdateSettings.mock.calls[0]?.[0]?.gameSettings?.cards?.adultBanter).toBe(true);

    fireEvent.change(screen.getByLabelText('CPU Speed'), { target: { value: 'fast' } });
    expect(onUpdateSettings.mock.calls[1]?.[0]?.gameSettings?.cards?.cpuSpeed).toBe('fast');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Wait for banter before next CPU turn' }));
    expect(onUpdateSettings.mock.calls[2]?.[0]?.gameSettings?.cards?.tieSpeedToBanter).toBe(false);
  });
});
