import { isAvatarId, isProfileAccentId } from '@hearthside/game-core';
import { useCallback, useEffect, useState } from 'react';
import { getCardLeaderboard, isNavigatorOnline, type CardLeaderboardEntry } from '../api/client';
import { ProfileAvatar } from './ProfileAvatar';

export interface CardLeaderboardSectionProps {
  readonly signedIn: boolean;
  readonly activeRemoteProfileId?: string;
  readonly refreshVersion?: number;
}

const CARD_FILTERS = [
  { id: 'all', label: 'Overall' },
  { id: 'crazyeights', label: 'Crazy Eights' },
  { id: 'gofish', label: 'Go Fish' },
  { id: 'hearts', label: 'Hearts' },
  { id: 'euchre', label: 'Euchre' },
  { id: 'spades', label: 'Spades' },
  { id: 'ginrummy', label: 'Gin Rummy' },
  { id: 'cribbage', label: 'Cribbage' },
  { id: 'rummy500', label: 'Rummy 500' },
] as const;

const HIGHLIGHT_LABELS: Readonly<Record<string, string>> = {
  booksCompleted: 'Books',
  moonShots: 'Moon Shots',
  euchres: 'Euchres',
  loneMarches: 'Lone Marches',
  nilsMade: 'Nils Made',
  gins: 'Gins',
  undercuts: 'Undercuts',
  multiRoundWins: 'Multi-Round Wins',
  skunks: 'Skunks',
  doubleSkunks: 'Double Skunks',
  rummyBonuses: 'Rummy Bonuses',
  bigMelds: 'Big Melds',
};

export function CardLeaderboardSection({
  signedIn,
  activeRemoteProfileId,
  refreshVersion = 0,
}: CardLeaderboardSectionProps) {
  const [filterGameId, setFilterGameId] = useState<string>('all');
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
    <section className="hs-card hs-lb-card" aria-label="Card Games Leaderboard">
      <div className="hs-scroll-tablist" role="tablist" aria-label="Card game filter">
        {CARD_FILTERS.map((f) => {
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
          Loading standings…
        </p>
      ) : error ? (
        <p className="hs-lb-empty" role="alert">
          {error}
        </p>
      ) : entries.length === 0 ? (
        <p className="hs-lb-empty">
          No completed card matches recorded yet. Finish a Solo or online table to appear here!
        </p>
      ) : (
        <ol className="hs-lb-list" aria-label="Card game standings">
          {entries.map((entry, idx) => {
            const isMe = entry.userId === activeRemoteProfileId;
            const winPct = Math.round(entry.winRate * 100);
            const hlEntries = Object.entries(entry.highlights ?? {}).filter(([, val]) => val > 0);
            return (
              <li key={entry.userId} className="hs-lb-row" data-me={isMe ? 'true' : undefined}>
                <span className="hs-lb-rank" data-top={idx < 3 ? String(idx + 1) : 'other'}>
                  #{idx + 1}
                </span>
                <ProfileAvatar
                  avatarId={isAvatarId(entry.avatarId) ? entry.avatarId : 'fox'}
                  avatarUrl={entry.avatarUrl}
                  accentColor={
                    isProfileAccentId(entry.accentColor) ? entry.accentColor : 'terracotta'
                  }
                  name={entry.displayName}
                  size="sm"
                />
                <div className="hs-lb-player-meta">
                  <span className="hs-lb-player-name">
                    {entry.displayName}
                    {isMe ? ' (You)' : ''}
                  </span>
                  {hlEntries.length > 0 ? (
                    <div className="hs-card-lb-highlights">
                      {hlEntries.map(([key, val]) => (
                        <span key={key} className="hs-badge">
                          {HIGHLIGHT_LABELS[key] ?? key}: <span className="hs-tabular">{val}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="hs-card-lb-metrics">
                  <span className="hs-tabular hs-card-lb-primary">
                    {entry.gamesWon}W{(entry.gamesTied ?? 0) > 0 ? ` / ${entry.gamesTied}T` : ''} /{' '}
                    {entry.gamesPlayed}G
                  </span>
                  <span className="hs-tabular hs-card-lb-secondary">{winPct}%</span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
