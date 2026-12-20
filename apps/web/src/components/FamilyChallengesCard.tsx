import {
  isAvatarId,
  isProfileAccentId,
  type FamilyWordChallengeMode,
  type FamilyWordChallengeSummary,
  type Profile,
} from '@hearthside/game-core';
import { useCallback, useEffect, useState } from 'react';
import { archiveFamilyChallenge, createFamilyChallenge, listFamilyChallenges } from '../api/client';
import { CreateChallengeModal } from './CreateChallengeModal';
import { ProfileAvatar } from './ProfileAvatar';

export interface FamilyChallengesCardProps {
  readonly activeProfile: Profile;
  readonly signedIn: boolean;
  readonly linked: boolean;
  readonly online: boolean;
  readonly refreshVersion?: number;
  readonly validateWord?: (length: number, word: string) => Promise<boolean>;
  readonly onPlayChallenge: (challengeId: string) => void;
  readonly onOpenAccountSettings: () => void;
  readonly onOpenFamily: () => void;
}

function formatModeBadge(mode: FamilyWordChallengeMode): string {
  switch (mode) {
    case '4-letter':
      return '4-Letter';
    case '5-letter':
      return '5-Letter';
    case '6-letter':
      return '6-Letter';
  }
}

function actionLabelForChallenge(item: FamilyWordChallengeSummary): string {
  if (item.isCreator) {
    return 'View (Creator)';
  }
  switch (item.myStatus) {
    case 'not_started':
      return 'Play';
    case 'playing':
      return `Resume (${item.myGuessesUsed}/${item.maxGuesses})`;
    case 'won':
      return `Solved (${item.myGuessesUsed}/${item.maxGuesses})`;
    case 'lost':
      return 'Missed';
  }
}

export function FamilyChallengesCard({
  activeProfile,
  signedIn,
  linked,
  online,
  refreshVersion = 0,
  validateWord,
  onPlayChallenge,
  onOpenAccountSettings,
  onOpenFamily,
}: FamilyChallengesCardProps) {
  const [challenges, setChallenges] = useState<readonly FamilyWordChallengeSummary[]>([]);
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  const remoteProfileId = activeProfile.remoteProfileId;
  const canUse = signedIn && linked && online && Boolean(remoteProfileId);

  const loadChallenges = useCallback(async () => {
    if (!canUse || !remoteProfileId) {
      return;
    }
    setLoadState((prev) => (prev === 'ready' ? 'ready' : 'loading'));
    setErrorMessage(null);
    const res = await listFamilyChallenges();
    if (res.status === 'ok') {
      setChallenges(res.data);
      setLoadState('ready');
    } else if (res.status === 'offline' || res.status === 'unavailable') {
      setLoadState('error');
      setErrorMessage('Offline — connect to refresh Family Word Challenges.');
    } else if (res.status === 'unauthorized') {
      setChallenges([]);
      setLoadState('idle');
    } else {
      setLoadState('error');
      setErrorMessage(res.message);
    }
  }, [canUse, remoteProfileId]);

  useEffect(() => {
    if (canUse) {
      void loadChallenges();
    } else {
      setChallenges([]);
      setLoadState('idle');
    }
  }, [canUse, refreshVersion, loadChallenges]);

  async function handleCreateSubmit(input: {
    readonly mode: FamilyWordChallengeMode;
    readonly secretWord: string;
    readonly hardMode: boolean;
  }) {
    if (!remoteProfileId) {
      return;
    }
    setCreateBusy(true);
    setCreateError(null);
    try {
      const res = await createFamilyChallenge({
        mode: input.mode,
        secretWord: input.secretWord,
        hardMode: input.hardMode,
      });
      if (res.status !== 'ok') {
        setCreateError(
          res.status === 'error' ? res.message : 'Unable to create challenge right now.',
        );
        return;
      }
      setCreateOpen(false);
      await loadChallenges();
    } finally {
      setCreateBusy(false);
    }
  }

  async function handleArchive(challengeId: string) {
    if (!remoteProfileId) {
      return;
    }
    setArchivingId(challengeId);
    try {
      const res = await archiveFamilyChallenge(challengeId);
      if (res.status === 'ok') {
        setChallenges((prev) => prev.filter((c) => c.id !== challengeId));
      }
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <section className="hs-card hs-challenges-card" aria-label="Family Word Challenges">
      <div className="hs-h2h-rules-head">
        <div>
          <p className="hs-eyebrow">Household · Wordtiles</p>
          <h3 className="hs-card-title">Family Word Challenges</h3>
        </div>
        {canUse ? (
          <button
            type="button"
            className="hs-btn hs-btn-primary"
            onClick={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
          >
            + Create Challenge
          </button>
        ) : null}
      </div>

      <p className="hs-card-desc">
        Set a secret dictionary word for everyone in your household to solve and compare tries.
      </p>

      {!online ? (
        <p className="hs-account-meta">
          Offline right now. Family Word Challenges sync when connected to your home server.
        </p>
      ) : !signedIn ? (
        <div className="hs-h2h-entry-notice">
          <p className="hs-account-meta">
            Sign in to a household account to create and play Family Word Challenges.
          </p>
          <button type="button" className="hs-btn hs-btn-secondary" onClick={onOpenAccountSettings}>
            Open Account &amp; Sync
          </button>
        </div>
      ) : !linked ? (
        <div className="hs-h2h-entry-notice">
          <p className="hs-account-meta">
            Link {activeProfile.name} to a household profile to join Family Word Challenges.
          </p>
          <button type="button" className="hs-btn hs-btn-secondary" onClick={onOpenFamily}>
            Open Family Profiles
          </button>
        </div>
      ) : loadState === 'loading' && challenges.length === 0 ? (
        <p className="hs-account-meta" role="status">
          Loading family challenges…
        </p>
      ) : errorMessage ? (
        <div className="hs-h2h-entry-notice" role="status">
          <p className="hs-account-meta">{errorMessage}</p>
          <button
            type="button"
            className="hs-btn hs-btn-secondary"
            onClick={() => void loadChallenges()}
          >
            Retry
          </button>
        </div>
      ) : challenges.length === 0 ? (
        <p className="hs-account-meta">
          No active challenges yet. Tap + Create Challenge to stump your family!
        </p>
      ) : (
        <ul className="hs-challenge-list" aria-label="Active family word challenges">
          {challenges.map((item) => {
            const avatarId = isAvatarId(item.creator.presetAvatarId)
              ? item.creator.presetAvatarId
              : 'fox';
            const accent = isProfileAccentId(item.creator.accent) ? item.creator.accent : 'cobalt';
            const solvedCount = item.results.filter((r) => r.status === 'won').length;
            const actionLabel = actionLabelForChallenge(item);
            const isPlayable =
              !item.isCreator && (item.myStatus === 'not_started' || item.myStatus === 'playing');

            return (
              <li key={item.id} className="hs-challenge-row">
                <div className="hs-challenge-row-info">
                  <ProfileAvatar
                    avatarId={avatarId}
                    accentColor={accent}
                    avatarSource={item.creator.avatarSource}
                    avatarUrl={item.creator.avatarUrl}
                    name={item.creator.nickname}
                    size="sm"
                  />
                  <div className="hs-challenge-row-text">
                    <span className="hs-profile-row-name">
                      {item.isCreator ? 'Your Challenge' : `From ${item.creator.nickname}`}
                    </span>
                    <div className="hs-challenge-row-badges">
                      <span className="hs-badge">{formatModeBadge(item.mode)}</span>
                      {item.hardMode ? (
                        <span className="hs-badge" data-tone="accent">
                          Hard
                        </span>
                      ) : null}
                      <span className="hs-account-meta">{solvedCount} solved</span>
                    </div>
                  </div>
                </div>

                <div className="hs-btn-group">
                  <button
                    type="button"
                    className={isPlayable ? 'hs-btn hs-btn-primary' : 'hs-btn hs-btn-secondary'}
                    onClick={() => onPlayChallenge(item.id)}
                  >
                    {actionLabel}
                  </button>
                  {item.canArchive ? (
                    <button
                      type="button"
                      className="hs-btn hs-btn-secondary"
                      aria-label={`Archive challenge from ${item.creator.nickname}`}
                      disabled={archivingId === item.id}
                      onClick={() => void handleArchive(item.id)}
                    >
                      {archivingId === item.id ? 'Removing…' : 'Archive'}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <CreateChallengeModal
        open={createOpen}
        busy={createBusy}
        errorMessage={createError}
        validateWord={validateWord}
        onSubmit={handleCreateSubmit}
        onClose={() => setCreateOpen(false)}
      />
    </section>
  );
}
