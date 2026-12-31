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

function renderSettings(overrides?: {
  isGuest?: boolean;
  remoteUser?: Parameters<typeof SettingsView>[0]['remoteUser'];
  onUpdateSettings?: ReturnType<
    typeof vi.fn<(next: Parameters<typeof SettingsView>[0]['settings']) => void>
  >;
}) {
  const onUpdateSettings =
    overrides?.onUpdateSettings ??
    vi.fn<(next: Parameters<typeof SettingsView>[0]['settings']) => void>();
  const utils = render(
    <SettingsView
      activeProfile={TEST_PROFILE}
      isGuest={overrides?.isGuest ?? true}
      remoteUser={overrides?.remoteUser ?? null}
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
  return { onUpdateSettings, ...utils };
}

describe('SettingsView', () => {
  it('renders General & Appearance by default without Clean Minimal and supports Reduce Motion', () => {
    const { onUpdateSettings } = renderSettings();

    expect(screen.queryByRole('button', { name: 'Clean Minimal' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Light' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dark' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(onUpdateSettings.mock.calls[0]?.[0]?.mode).toBe('dark');

    fireEvent.change(screen.getByLabelText(/Holiday Themes/), {
      target: { value: 'halloween' },
    });
    expect(onUpdateSettings.mock.calls[1]?.[0]?.gameSettings?.cards?.holidayThemeMode).toBe(
      'halloween',
    );

    fireEvent.click(screen.getByRole('checkbox', { name: /Reduce Motion/i }));
    expect(onUpdateSettings.mock.calls[2]?.[0]?.reducedMotion).toBe(true);
  });

  it('renders Card Decks & Tabletop previews and updates table surface, card face, and card back', () => {
    const { onUpdateSettings } = renderSettings();

    fireEvent.click(screen.getByRole('tab', { name: 'Card Decks & Tabletop' }));

    expect(screen.getByRole('button', { name: /Classic Ivory/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Crisp High-Contrast/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Royal Hearth/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Midnight Gilded/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Woodland Cozy/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retro Arcade/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Woodland Quilt' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Arcade Cabinet' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Navy Linen' }));
    expect(onUpdateSettings.mock.calls[0]?.[0]?.gameSettings?.cards?.tableTheme).toBe('navy_linen');

    fireEvent.click(screen.getByRole('button', { name: 'Midnight Star' }));
    expect(onUpdateSettings.mock.calls[1]?.[0]?.gameSettings?.cards?.cardBack).toBe(
      'midnight_star',
    );

    fireEvent.click(screen.getByRole('button', { name: /Crisp High-Contrast/ }));
    expect(onUpdateSettings.mock.calls[2]?.[0]?.gameSettings?.cards?.cardFaceStyle).toBe(
      'crisp_contrast',
    );

    fireEvent.click(screen.getByRole('button', { name: /Woodland Cozy/ }));
    expect(onUpdateSettings.mock.calls[3]?.[0]?.gameSettings?.cards?.cardFaceStyle).toBe(
      'woodland_cozy',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Arcade Cabinet' }));
    expect(onUpdateSettings.mock.calls[4]?.[0]?.gameSettings?.cards?.cardBack).toBe(
      'arcade_cabinet',
    );
  });

  it('renders Sound, Music & Voices tab with unified Music Track selector and Preview button', () => {
    const { onUpdateSettings } = renderSettings();

    fireEvent.click(screen.getByRole('tab', { name: 'Sound, Music & Voices' }));

    const trackSelect = screen.getByLabelText('Music Track');
    expect(trackSelect.querySelectorAll('option')).toHaveLength(6);

    fireEvent.change(trackSelect, {
      target: { value: 'parlor_ragtime' },
    });
    expect(onUpdateSettings.mock.calls[0]?.[0]?.gameSettings?.cards?.ambientTrack).toBe(
      'parlor_ragtime',
    );
    expect(onUpdateSettings.mock.calls[0]?.[0]?.gameSettings?.cards?.holidayMusicMode).toBe('off');

    fireEvent.change(trackSelect, {
      target: { value: 'auto' },
    });
    expect(onUpdateSettings.mock.calls[1]?.[0]?.gameSettings?.cards?.holidayMusicMode).toBe('auto');

    const previewBtn = screen.getByRole('button', { name: 'Preview' });
    fireEvent.click(previewBtn);
    expect(screen.getByRole('button', { name: 'Stop Preview' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop Preview' }));
    expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument();
  });

  it('renders Gameplay & Pacing Banter Frequency selector defaulting to normal and gates Adult Banter', () => {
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

    fireEvent.click(screen.getByRole('tab', { name: 'Gameplay & Pacing' }));
    expect(screen.getByRole('heading', { name: 'Tabletop & CPU Pacing' })).toBeInTheDocument();
    const freqSelect = screen.getByLabelText('Banter Frequency');
    expect(freqSelect).toHaveValue('normal');

    fireEvent.change(freqSelect, { target: { value: 'off' } });
    expect(onUpdateSettings.mock.calls[0]?.[0]?.gameSettings?.cards?.banterFrequency).toBe('off');
    expect(onUpdateSettings.mock.calls[0]?.[0]?.gameSettings?.cards?.cpuBanterEnabled).toBe(false);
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
    expect(onUpdateSettings.mock.calls[1]?.[0]?.gameSettings?.cards?.adultBanter).toBe(true);
  });

  it('renders Profile & Account tab with guest sign-in card and diagnostics', () => {
    renderSettings({ isGuest: true });

    fireEvent.click(screen.getByRole('tab', { name: 'Profile & Account' }));
    expect(screen.getByText('Playing as Guest (Offline)')).toBeInTheDocument();
    expect(screen.getByText('Data & Diagnostics')).toBeInTheDocument();
  });
});
