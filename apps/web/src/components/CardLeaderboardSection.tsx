import { isAvatarId, isProfileAccentId } from '@hearthside/game-core';
import { useCallback, useEffect, useState } from 'react';
import {
  getCardLeaderboard,
  getFreeCellDailyLeaderboard,
  getSolitaireDailyLeaderboard,
  isNavigatorOnline,
  type CardLeaderboardEntry,
  type FreeCellDailyEntry,
  type SolitaireDailyEntry,
} from '../api/client';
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
  { id: 'solitaire', label: 'Solitaire' },
  { id: 'freecell', label: 'FreeCell' },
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
  dailyWins: 'Daily Wins',
  vegasWins: 'Vegas Wins',
  autoCompletes: 'Auto-Completes',
};

export function CardLeaderboardSection({
  signedIn,
  activeRemoteProfileId,
  refreshVersion = 0,
}: CardLeaderboardSectionProps) {
  const [filterGameId, setFilterGameId] = useState<string>('all');
  const [entries, setEntries] = useState<readonly CardLeaderboardEntry[]>([]);
  const [dailyEntries, setDailyEntries] = useState<readonly SolitaireDailyEntry[]>([]);
  const [fcDailyEntries, setFcDailyEntries] = useState<readonly FreeCellDailyEntry[]>([]);
  const [dailyDate, setDailyDate] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!signedIn || !isNavigatorOnline()) {
      setEntries([]);
      setDailyEntries([]);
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
    if (filterGameId === 'solitaire') {
      const dRes = await getSolitaireDailyLeaderboard();
      if (dRes.status === 'ok') {
        setDailyDate(dRes.data.dailyDate);
        setDailyEntries(dRes.data.entries);
      }
      setFcDailyEntries([]);
    } else if (filterGameId === 'freecell') {
      const dRes = await getFreeCellDailyLeaderboard();
      if (dRes.status === 'ok') {
        setDailyDate(dRes.data.dailyDate);
        setFcDailyEntries(dRes.data.entries);
      }
      setDailyEntries([]);
    } else {
      setDailyEntries([]);
      setFcDailyEntries([]);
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

      {filterGameId === 'solitaire' && dailyEntries.length > 0 ? (
        <div className="hs-sol-daily-lb" aria-label="Daily Solitaire Deal Standings">
          <h3 className="hs-card-title">Daily Solitaire · {dailyDate}</h3>
          <ol className="hs-lb-list">
            {dailyEntries.map((de, idx) => {
              const sec = Math.max(0, Math.floor(de.elapsedMs / 1000));
              const timeStr = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
              return (
                <li
                  key={de.userId}
                  className="hs-lb-row"
                  data-me={de.userId === activeRemoteProfileId ? 'true' : undefined}
                >
                  <span className="hs-lb-rank" data-top={idx < 3 ? String(idx + 1) : 'other'}>
                    #{idx + 1}
                  </span>
                  <ProfileAvatar
                    avatarId={isAvatarId(de.avatarId) ? de.avatarId : 'fox'}
                    avatarUrl={de.avatarUrl}
                    accentColor={isProfileAccentId(de.accentColor) ? de.accentColor : 'terracotta'}
                    name={de.displayName}
                    size="sm"
                  />
                  <div className="hs-lb-player-meta">
                    <span className="hs-lb-player-name">{de.displayName}</span>
                    <span className="hs-badge">
                      Draw {de.drawCount} · <span className="hs-tabular">{de.moves} moves</span>
                    </span>
                  </div>
                  <div className="hs-card-lb-metrics">
                    <span className="hs-tabular hs-card-lb-primary">{de.score} pts</span>
                    <span className="hs-tabular hs-card-lb-secondary">{timeStr}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
      {filterGameId === 'freecell' && fcDailyEntries.length > 0 ? (
        <div className="hs-sol-daily-lb" aria-label="Daily FreeCell Deal Standings">
          <h3 className="hs-card-title">Daily FreeCell · {dailyDate}</h3>
          <ol className="hs-lb-list">
            {fcDailyEntries.map((de, idx) => {
              const sec = Math.max(0, Math.floor(de.elapsedMs / 1000));
              const timeStr = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
              return (
                <li
                  key={de.userId}
                  className="hs-lb-row"
                  data-me={de.userId === activeRemoteProfileId ? 'true' : undefined}
                >
                  <span className="hs-lb-rank" data-top={idx < 3 ? String(idx + 1) : 'other'}>
                    #{idx + 1}
                  </span>
                  <ProfileAvatar
                    avatarId={isAvatarId(de.avatarId) ? de.avatarId : 'fox'}
                    avatarUrl={de.avatarUrl}
                    accentColor={isProfileAccentId(de.accentColor) ? de.accentColor : 'terracotta'}
                    name={de.displayName}
                    size="sm"
                  />
                  <div className="hs-lb-player-meta">
                    <span className="hs-lb-player-name">{de.displayName}</span>
                    <span className="hs-badge">
                      <span className="hs-tabular">{de.moves} moves</span>
                    </span>
                  </div>
                  <div className="hs-card-lb-metrics">
                    <span className="hs-tabular hs-card-lb-primary">{timeStr}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
