import { isAvatarId, isProfileAccentId } from '@hearthside/game-core';
import { useCallback, useEffect, useState } from 'react';
import { getCardLeaderboard, isNavigatorOnline, type CardLeaderboardEntry } from '../api/client';
import { ProfileAvatar } from './ProfileAvatar';

export interface DiceLeaderboardSectionProps {
  readonly signedIn: boolean;
  readonly activeRemoteProfileId?: string;
  readonly refreshVersion?: number;
}

const DICE_FILTERS = [
  { id: 'dice', label: 'All Dice' },
  { id: 'yacht', label: 'Yacht Dice' },
  { id: 'farkle', label: 'Farkle' },
] as const;

const HIGHLIGHT_LABELS: Readonly<Record<string, string>> = {
  highScore: 'Best',
  yachts: 'Yachts',
  upperBonuses: 'Upper Bonus',
  bestTurnBank: 'Best Turn',
  hotDice: 'Hot Dice',
};

export function DiceLeaderboardSection({
  signedIn,
  activeRemoteProfileId,
  refreshVersion = 0,
}: DiceLeaderboardSectionProps) {
  const [filterGameId, setFilterGameId] = useState<string>('dice');
  const [entries, setEntries] = useState<readonly CardLeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!signedIn || !isNavigatorOnline()) {
      setEntries([]);
      return;
    }
    setLoading(true);
    setError(null);
    const res = await getCardLeaderboard(filterGameId);
    if (res.status === 'ok') {
      setEntries(res.data);
    } else if (res.status === 'error') {
      setError(res.message);
    }
    setLoading(false);
  }, [signedIn, filterGameId]);

  useEffect(() => {
    void load();
  }, [load, refreshVersion]);

  return (
    <section className="hs-card hs-lb-card" aria-label="Dice Games Leaderboard">
      <div className="hs-scroll-tablist" role="tablist" aria-label="Dice game filter">
        {DICE_FILTERS.map((f) => {
          const selected = filterGameId === f.id;
          return (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={`hs-btn hs-scroll-tab ${selected ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
              onClick={() => setFilterGameId(f.id)}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <p className="hs-lb-empty" role="status">
          Loading Dice Game standings…
        </p>
      ) : error ? (
        <p className="hs-lb-empty" role="alert">
          {error}
        </p>
      ) : entries.length === 0 ? (
        <p className="hs-lb-empty">
          No dice game matches recorded yet. Finish a match of Yacht Dice or Farkle to appear here!
        </p>
      ) : (
        <ol className="hs-lb-list" aria-label="Dice game standings">
          {entries.map((entry, idx) => {
            const avatarId = isAvatarId(entry.avatarId) ? entry.avatarId : 'fox';
            const accentColor = isProfileAccentId(entry.accentColor)
              ? entry.accentColor
              : 'terracotta';
            const isSelf = activeRemoteProfileId === entry.userId;
            const winPct = Math.round((entry.winRate ?? 0) * 100);
            const hlEntries = Object.entries(entry.highlights ?? {}).filter(([, v]) => v > 0);
            return (
              <li
                key={entry.userId}
                className={`hs-lb-row ${isSelf ? 'hs-lb-row-self' : ''}`}
                data-self={isSelf ? 'true' : undefined}
              >
                <span className="hs-lb-rank">#{idx + 1}</span>
                <ProfileAvatar
                  avatarId={avatarId}
                  accentColor={accentColor}
                  avatarUrl={entry.avatarUrl}
                  name={entry.displayName}
                  size="sm"
                />
                <div className="hs-lb-name-col">
                  <span className="hs-lb-name">{entry.displayName}</span>
                  <span className="hs-lb-meta">
                    {entry.gamesPlayed} played · {winPct}% win
                    {entry.gamesTied ? ` · ${entry.gamesTied} tied` : ''}
                    {hlEntries.length > 0
                      ? ` · ${hlEntries.map(([k, v]) => `${HIGHLIGHT_LABELS[k] ?? k}: ${v.toLocaleString()}`).join(' · ')}`
                      : ''}
                  </span>
                </div>
                <span className="hs-lb-time">{entry.gamesWon} W</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
