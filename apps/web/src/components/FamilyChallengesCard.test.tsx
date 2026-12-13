import type { Profile } from '@hearthside/game-core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FamilyChallengesCard } from './FamilyChallengesCard';

const ACTIVE_PROFILE: Profile = {
  id: 'local-1',
  remoteProfileId: 'remote-1',
  name: 'Pip',
  avatarId: 'hearth',
  accentColor: 'cobalt',
  isChild: true,
  createdAt: '2026-12-13T10:00:00Z',
};

describe('FamilyChallengesCard & CreateChallengeModal', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders active challenges with Play/Resume/Solved/Creator states and archives allowed challenges', async () => {
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/challenges?') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              challenges: [
                {
                  id: 'ch-play',
                  creator: {
                    profileId: 'remote-adult',
                    profileName: 'Robin',
                    avatarId: 'fox',
                    accentColor: 'amber',
                    isChild: false,
                  },
                  mode: '4-letter',
                  wordLength: 4,
                  maxGuesses: 6,
                  hardMode: false,
                  createdAt: '2026-12-13T11:00:00Z',
                  isCreator: false,
                  canArchive: false,
                  myStatus: 'not_started',
                  myGuessesUsed: 0,
                  myElapsedMs: 0,
                  results: [],
                },
                {
                  id: 'ch-resume',
                  creator: {
                    profileId: 'remote-adult',
                    profileName: 'Robin',
                    avatarId: 'fox',
                    accentColor: 'amber',
                    isChild: false,
                  },
                  mode: '5-letter',
                  wordLength: 5,
                  maxGuesses: 6,
                  hardMode: true,
                  createdAt: '2026-12-13T10:30:00Z',
                  isCreator: false,
                  canArchive: false,
                  myStatus: 'playing',
                  myGuessesUsed: 2,
                  myElapsedMs: 18_000,
                  results: [],
                },
                {
                  id: 'ch-creator',
                  creator: {
                    profileId: 'remote-1',
                    profileName: 'Pip',
                    avatarId: 'hearth',
                    accentColor: 'cobalt',
                    isChild: true,
                  },
                  mode: '6-letter',
                  wordLength: 6,
                  maxGuesses: 6,
                  hardMode: false,
                  createdAt: '2026-12-13T09:00:00Z',
                  isCreator: true,
                  canArchive: true,
                  myStatus: 'not_started',
                  myGuessesUsed: 0,
                  myElapsedMs: 0,
                  results: [
                    {
                      profileId: 'remote-adult',
                      profileName: 'Robin',
                      avatarId: 'fox',
                      accentColor: 'amber',
                      isChild: false,
                      status: 'won',
                      guessesUsed: 3,
                      elapsedMs: 25_000,
                      completedAt: '2026-12-13T09:10:00Z',
                    },
                  ],
                  secretWord: 'PLANET',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.includes('/api/v1/challenges/ch-creator') && init?.method === 'DELETE') {
        return Promise.resolve(
          new Response(JSON.stringify({ archived: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const onPlayChallenge = vi.fn();
    render(
      <FamilyChallengesCard
        activeProfile={ACTIVE_PROFILE}
        signedIn={true}
        linked={true}
        online={true}
        onPlayChallenge={onPlayChallenge}
        onOpenAccountSettings={vi.fn()}
        onOpenFamily={vi.fn()}
      />,
    );

    const playBtn = await screen.findByRole('button', { name: 'Play' });
    expect(screen.getByRole('button', { name: 'Resume (2/6)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View (Creator)' })).toBeInTheDocument();
    expect(screen.getByText('1 solved')).toBeInTheDocument();

    fireEvent.click(playBtn);
    expect(onPlayChallenge).toHaveBeenCalledWith('ch-play');

    fireEvent.click(screen.getByRole('button', { name: 'Archive challenge from Pip' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'View (Creator)' })).not.toBeInTheDocument();
    });
  });

  it('validates secret word in CreateChallengeModal with masked input and posts valid challenge', async () => {
    let listCalls = 0;
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/challenges?') && (!init?.method || init.method === 'GET')) {
        listCalls += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              challenges:
                listCalls === 1
                  ? []
                  : [
                      {
                        id: 'ch-new',
                        creator: {
                          profileId: 'remote-1',
                          profileName: 'Pip',
                          avatarId: 'hearth',
                          accentColor: 'cobalt',
                          isChild: true,
                        },
                        mode: '4-letter',
                        wordLength: 4,
                        maxGuesses: 6,
                        hardMode: true,
                        createdAt: '2026-12-13T12:00:00Z',
                        isCreator: true,
                        canArchive: true,
                        myStatus: 'not_started',
                        myGuessesUsed: 0,
                        myElapsedMs: 0,
                        results: [],
                        secretWord: 'BEAR',
                      },
                    ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.endsWith('/api/v1/challenges') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              challenge: {
                id: 'ch-new',
                creator: {
                  profileId: 'remote-1',
                  profileName: 'Pip',
                  avatarId: 'hearth',
                  accentColor: 'cobalt',
                  isChild: true,
                },
                mode: '4-letter',
                wordLength: 4,
                maxGuesses: 6,
                hardMode: true,
                createdAt: '2026-12-13T12:00:00Z',
                isCreator: true,
                canArchive: true,
                myStatus: 'not_started',
                myGuessesUsed: 0,
                myElapsedMs: 0,
                results: [],
                secretWord: 'BEAR',
              },
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const validateWord = vi.fn().mockImplementation(async (_len: number, word: string) => {
      return word === 'BEAR';
    });

    render(
      <FamilyChallengesCard
        activeProfile={ACTIVE_PROFILE}
        signedIn={true}
        linked={true}
        online={true}
        validateWord={validateWord}
        onPlayChallenge={vi.fn()}
        onOpenAccountSettings={vi.fn()}
        onOpenFamily={vi.fn()}
      />,
    );

    await screen.findByText(/No active challenges yet/i);
    fireEvent.click(screen.getByRole('button', { name: '+ Create Challenge' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '4-Letter Kid-Friendly' }));

    const input = within(dialog).getByLabelText('Secret Word (4 letters)') as HTMLInputElement;
    expect(input.type).toBe('password');

    // Toggle Show -> text
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show secret word' }));
    expect(input.type).toBe('text');

    // Invalid word disables submit & shows error
    fireEvent.change(input, { target: { value: 'zzzz' } });
    expect(
      await within(dialog).findByText('Not in kid-friendly 4-letter word list'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Post Challenge' })).toBeDisabled();

    // Valid word + Hard Mode ON -> posts and refreshes list
    fireEvent.change(input, { target: { value: 'bear' } });
    expect(await within(dialog).findByText('Valid word')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hard Mode: OFF' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Post Challenge' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('button', { name: 'View (Creator)' })).toBeInTheDocument();
  });
});
