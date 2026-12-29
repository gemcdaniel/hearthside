import { isAvatarId, isProfileAccentId } from '@hearthside/game-core';
import { useCallback, useEffect, useState } from 'react';
import { getCardLeaderboard, isNavigatorOnline, type CardLeaderboardEntry } from '../api/client';
import { ProfileAvatar } from './ProfileAvatar';

export interface BoardLeaderboardSectionProps {
  readonly signedIn: boolean;
  readonly activeRemoteProfileId?: string;
  readonly refreshVersion?: number;
}

const BOARD_FILTERS = [
  { id: 'board', label: 'All Board' },
  { id: 'connectfour', label: 'Connect Four' },
  { id: 'checkers', label: 'Checkers' },
  { id: 'reversi', label: 'Reversi' },
  { id: 'mancala', label: 'Mancala' },
  { id: 'backgammon', label: 'Backgammon' },
  { id: 'chess', label: 'Chess' },
  { id: 'wondertrail', label: 'Wonder Trail' },
  { id: 'dominoes', label: 'Dominoes' },
] as const;

const HIGHLIGHT_LABELS: Readonly<Record<string, string>> = {
  fourInARowWins: '4-in-a-Row',
  kingsCrowned: 'Kings',
  multiJumps: 'Multi-Jumps',
  cornersTaken: 'Corners',
  bigFlips: 'Big Flips',
  extraTurns: 'Extra Turns',
  captures: 'Captures',
  gammons: 'Gammons',
  backgammons: 'Backgammons',
  barHits: 'Bar Hits',
  checkmates: 'Checkmates',
  promotions: 'Promotions',
  castles: 'Castles',
  queenCaptures: 'Queens',
  shortcutsTaken: 'Shortcuts',
  landmarksHit: 'Landmarks',
  stickyEscapes: 'Escapes',
  allFivesScored: 'All Fives',
  doublesPlayed: 'Doubles',
  blockedWins: 'Blocked Wins',
};

export function BoardLeaderboardSection({
  signedIn,
  activeRemoteProfileId,
  refreshVersion = 0,
}: BoardLeaderboardSectionProps) {
  const [filterGameId, setFilterGameId] = useState<string>('board');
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
    <section className="hs-card hs-lb-card" aria-label="Board Games Leaderboard">
      <div className="hs-scroll-tablist" role="tablist" aria-label="Board game filter">
        {BOARD_FILTERS.map((f) => {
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
          Loading Board Game standings…
        </p>
      ) : error ? (
        <p className="hs-lb-empty" role="alert">
          {error}
        </p>
      ) : entries.length === 0 ? (
        <p className="hs-lb-empty">
          No board game matches recorded yet. Finish a match of Wonder Trail, Connect Four,
          Checkers, Reversi, Mancala, Backgammon, or Chess to appear here!
        </p>
      ) : (
        <ol className="hs-lb-list" aria-label="Board game standings">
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
                      ? ` · ${hlEntries.map(([k, v]) => `${v} ${HIGHLIGHT_LABELS[k] ?? k}`).join(' · ')}`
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
