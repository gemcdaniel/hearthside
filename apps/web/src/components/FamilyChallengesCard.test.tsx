import type { FamilyWordChallengeSummary, Profile } from '@hearthside/game-core';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FamilyChallengesCard } from './FamilyChallengesCard';

const listFamilyChallengesMock = vi.fn();
const createFamilyChallengeMock = vi.fn();
const archiveFamilyChallengeMock = vi.fn();

vi.mock('../api/client', () => ({
  listFamilyChallenges: (...args: unknown[]) => listFamilyChallengesMock(...args),
  createFamilyChallenge: (...args: unknown[]) => createFamilyChallengeMock(...args),
  archiveFamilyChallenge: (...args: unknown[]) => archiveFamilyChallengeMock(...args),
}));

const PROFILE: Profile = {
  id: 'u-1',
  name: 'Alex',
  avatarId: 'fox',
  accentColor: 'terracotta',
  createdAt: '2026-12-20T00:00:00Z',
  remoteProfileId: 'u-1',
};

const CHALLENGES: readonly FamilyWordChallengeSummary[] = [
  {
    id: 'ch-1',
    creator: {
      userId: 'u-2',
      nickname: 'Sam',
      avatarSource: 'preset',
      presetAvatarId: 'owl',
      accent: 'teal',
      isChild: false,
    },
    mode: '5-letter',
    wordLength: 5,
    maxGuesses: 6,
    hardMode: false,
    createdAt: '2026-12-20T00:00:00Z',
    isCreator: false,
    canArchive: false,
    myStatus: 'not_started',
    myGuessesUsed: 0,
    myElapsedMs: 0,
    results: [],
  },
];

describe('FamilyChallengesCard', () => {
  beforeEach(() => {
    listFamilyChallengesMock.mockReset().mockResolvedValue({ status: 'ok', data: CHALLENGES });
    createFamilyChallengeMock.mockReset();
    archiveFamilyChallengeMock.mockReset();
  });

  it('loads challenges without profileId and displays creator nickname', async () => {
    render(
      <FamilyChallengesCard
        activeProfile={PROFILE}
        signedIn
        linked
        online
        onPlayChallenge={vi.fn()}
        onOpenAccountSettings={vi.fn()}
        onOpenFamily={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(listFamilyChallengesMock).toHaveBeenCalledWith();
      expect(screen.getByText('From Sam')).toBeInTheDocument();
    });
  });
});
