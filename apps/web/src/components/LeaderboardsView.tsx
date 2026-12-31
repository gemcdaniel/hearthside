import {
  isAvatarId,
  isProfileAccentId,
  type LeaderboardDifficulty,
  type LeaderboardEntry,
  type LeaderboardOpenTarget,
  type WordtilesLeaderboardDifficulty,
} from '@hearthside/game-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getDailyLeaderboard, getPuzzleLeaderboard, isNavigatorOnline } from '../api/client';
import { BoardLeaderboardSection } from './BoardLeaderboardSection';
import { CardLeaderboardSection } from './CardLeaderboardSection';
import { DiceLeaderboardSection } from './DiceLeaderboardSection';
import { FamilyDailyCard } from './FamilyDailyCard';
import { ProfileAvatar } from './ProfileAvatar';

export interface LeaderboardsViewProps {
  readonly signedIn: boolean;
  readonly activeRemoteProfileId?: string;
  readonly initialTarget: LeaderboardOpenTarget;
  readonly todayDateYYYYMMDD: string;
  readonly refreshVersion?: number;
  readonly onOpenAccountSettings?: () => void;
}

const DIFFICULTIES: readonly { readonly id: LeaderboardDifficulty; readonly label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
];

const LETTERGRID_DIFFICULTIES: readonly {
  readonly id: 'easy' | 'hard';
  readonly label: string;
}[] = [
  { id: 'easy', label: 'Easy 4×4' },
  { id: 'hard', label: 'Hard 5×5' },
];

const NONOGRAMS_DIFFICULTIES: readonly {
  readonly id: LeaderboardDifficulty;
  readonly label: string;
}[] = [
  { id: 'easy', label: 'Easy 5×5' },
  { id: 'medium', label: 'Medium 10×10' },
  { id: 'hard', label: 'Hard 15×15' },
];

const WORDTILES_MODES: readonly {
  readonly id: WordtilesLeaderboardDifficulty;
  readonly label: string;
}[] = [
  { id: '4-letter', label: '4-Letter' },
  { id: '5-letter', label: '5-Letter' },
  { id: '6-letter', label: '6-Letter' },
  { id: 'quordle', label: 'Quordle' },
];

function isSudokuDifficulty(value: unknown): value is LeaderboardDifficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

function isWordtilesDifficulty(value: unknown): value is WordtilesLeaderboardDifficulty {
  return (
    value === '4-letter' || value === '5-letter' || value === '6-letter' || value === 'quordle'
  );
}

function formatMMSS(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function shiftDateYYYYMMDD(dateYYYYMMDD: string, deltaDays: number): string {
  const [yStr, mStr, dStr] = dateYYYYMMDD.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return dateYYYYMMDD;
  }
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function RankBadge({ rank }: { readonly rank: number }) {
  return (
    <span className="hs-lb-rank" data-top={rank <= 3 ? String(rank) : 'other'}>
      {rank <= 3 ? (
        <svg viewBox="0 0 16 16" className="hs-lb-medal-icon" aria-hidden="true" focusable="false">
          <circle cx="8" cy="9" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
          <path
            d="M5.5 2.2 7 5.2M10.5 2.2 9 5.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      ) : null}
      <span>#{rank}</span>
    </span>
  );
}

const CLEARINGS_DIFFICULTIES: readonly {
  readonly id: LeaderboardDifficulty;
  readonly label: string;
}[] = [
  { id: 'easy', label: 'Easy 8×8' },
  { id: 'medium', label: 'Medium 12×12' },
  { id: 'hard', label: 'Hard 16×16' },
];

const CROWNS_DIFFICULTIES: readonly {
  readonly id: LeaderboardDifficulty;
  readonly label: string;
}[] = [
  { id: 'easy', label: 'Easy 6×6' },
  { id: 'medium', label: 'Medium 8×8' },
  { id: 'hard', label: 'Hard 10×10' },
];

function normalizeLeaderboardGameId(
  raw?: string,
): 'sudoku' | 'wordtiles' | 'wordsearch' | 'lettergrid' | 'nonograms' | 'clearings' | 'crowns' {
  if (
    raw === 'wordtiles' ||
    raw === 'wordsearch' ||
    raw === 'lettergrid' ||
    raw === 'nonograms' ||
    raw === 'clearings' ||
    raw === 'crowns'
  ) {
    return raw;
  }
  return 'sudoku';
}

export function LeaderboardsView({
  signedIn,
  activeRemoteProfileId,
  initialTarget,
  todayDateYYYYMMDD,
  refreshVersion = 0,
  onOpenAccountSettings,
}: LeaderboardsViewProps) {
  const [lbCategory, setLbCategory] = useState<'puzzles' | 'cards' | 'board' | 'dice'>('puzzles');
  const [gameId, setGameId] = useState<
    'sudoku' | 'wordtiles' | 'wordsearch' | 'lettergrid' | 'nonograms' | 'clearings' | 'crowns'
  >(normalizeLeaderboardGameId(initialTarget.gameId));
  const [modeKind, setModeKind] = useState<'daily' | 'puzzle'>(initialTarget.kind);
  const [dailyDate, setDailyDate] = useState(
    initialTarget.kind === 'daily' && initialTarget.date ? initialTarget.date : todayDateYYYYMMDD,
  );
  const [difficulty, setDifficulty] = useState<LeaderboardDifficulty>(
    initialTarget.kind === 'daily' && isSudokuDifficulty(initialTarget.difficulty)
      ? initialTarget.difficulty
      : 'easy',
  );
  const [wtMode, setWtMode] = useState<WordtilesLeaderboardDifficulty>(
    initialTarget.kind === 'daily' && isWordtilesDifficulty(initialTarget.difficulty)
      ? initialTarget.difficulty
      : '5-letter',
  );
  const [puzzleId, setPuzzleId] = useState(
    initialTarget.kind === 'puzzle' ? initialTarget.puzzleId : '',
  );
  const [puzzleLabel, setPuzzleLabel] = useState(
    initialTarget.kind === 'puzzle' ? (initialTarget.label ?? 'Puzzle Board') : '',
  );
  const [noHintsOnly, setNoHintsOnly] = useState(false);
  const [hardModeOnly, setHardModeOnly] = useState(false);

  const [entries, setEntries] = useState<readonly LeaderboardEntry[]>([]);
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'ready' | 'offline' | 'error'>(
    'idle',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const gameTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    setGameId(normalizeLeaderboardGameId(initialTarget.gameId));
    setModeKind(initialTarget.kind);
    if (initialTarget.kind === 'daily') {
      setDailyDate(initialTarget.date ?? todayDateYYYYMMDD);
      if (isWordtilesDifficulty(initialTarget.difficulty)) {
        setWtMode(initialTarget.difficulty);
      } else if (isSudokuDifficulty(initialTarget.difficulty)) {
        setDifficulty(initialTarget.difficulty);
      } else {
        setDifficulty('easy');
      }
    } else {
      setPuzzleId(initialTarget.puzzleId);
      setPuzzleLabel(initialTarget.label ?? 'This Puzzle');
    }
  }, [initialTarget, todayDateYYYYMMDD]);

  const fetchBoard = useCallback(async () => {
    if (!signedIn) {
      return;
    }
    const reqId = ++requestSeqRef.current;
    if (!isNavigatorOnline()) {
      setLoadState('offline');
      return;
    }

    setLoadState('loading');
    setErrorMessage(null);

    const res =
      gameId === 'wordtiles'
        ? await getDailyLeaderboard({
            gameId: 'wordtiles',
            date: dailyDate,
            difficulty: wtMode,
            hardModeOnly,
          })
        : gameId === 'wordsearch'
          ? await getDailyLeaderboard({
              gameId: 'wordsearch',
              date: dailyDate,
              difficulty,
            })
          : gameId === 'lettergrid'
            ? await getDailyLeaderboard({
                gameId: 'lettergrid',
                date: dailyDate,
                difficulty: difficulty === 'hard' ? 'hard' : 'easy',
              })
            : gameId === 'nonograms'
              ? await getDailyLeaderboard({
                  gameId: 'nonograms',
                  date: dailyDate,
                  difficulty,
                })
              : gameId === 'clearings'
                ? await getDailyLeaderboard({
                    gameId: 'clearings',
                    date: dailyDate,
                    difficulty,
                  })
                : gameId === 'crowns'
                  ? await getDailyLeaderboard({
                      gameId: 'crowns',
                      date: dailyDate,
                      difficulty,
                    })
                  : modeKind === 'puzzle' && puzzleId
                    ? await getPuzzleLeaderboard(puzzleId, { noHintsOnly })
                    : await getDailyLeaderboard({
                        date: dailyDate,
                        difficulty,
                        noHintsOnly,
                      });

    if (reqId !== requestSeqRef.current) {
      return;
    }

    if (res.status === 'ok') {
      setEntries(res.data.entries);
      setLoadState('ready');
    } else if (res.status === 'offline' || res.status === 'unavailable') {
      setLoadState('offline');
    } else if (res.status === 'unauthorized') {
      setEntries([]);
      setLoadState('error');
      setErrorMessage('Sign in again to view the family leaderboard.');
    } else {
      setLoadState('error');
      setErrorMessage(res.message);
    }
  }, [
    signedIn,
    gameId,
    modeKind,
    puzzleId,
    dailyDate,
    difficulty,
    wtMode,
    noHintsOnly,
    hardModeOnly,
  ]);

  useEffect(() => {
    if (signedIn) {
      void fetchBoard();
    } else {
      requestSeqRef.current += 1;
      setEntries([]);
      setLoadState('idle');
    }
  }, [signedIn, refreshVersion, fetchBoard]);

  return (
    <section className="hs-screen hs-leaderboards-screen" aria-label="Leaderboards">
      <div className="hs-screen-header">
        <div>
          <h2 className="hs-section-title">Leaderboards</h2>
          <p className="hs-library-caption">
            {lbCategory === 'cards'
              ? 'Family Card Room Standings'
              : lbCategory === 'board'
                ? 'Family Board Game Standings'
                : lbCategory === 'dice'
                  ? 'Family Dice Night Standings'
                  : gameId === 'wordtiles'
                    ? `Daily Wordtiles · ${dailyDate}`
                    : gameId === 'wordsearch'
                      ? `Daily Word Search · ${dailyDate}`
                      : gameId === 'lettergrid'
                        ? `Daily Lettergrid · ${dailyDate}`
                        : gameId === 'nonograms'
                          ? `Daily Nonograms · ${dailyDate}`
                          : gameId === 'clearings'
                            ? `Daily Clearings · ${dailyDate}`
                            : gameId === 'crowns'
                              ? `Daily Crowns · ${dailyDate}`
                              : modeKind === 'puzzle'
                                ? puzzleLabel
                                : `Daily Sudoku · ${dailyDate}`}
          </p>
        </div>

        <div className="hs-scroll-tablist" role="tablist" aria-label="Leaderboard category">
          <button
            type="button"
            role="tab"
            aria-selected={lbCategory === 'puzzles'}
            className={`hs-btn hs-scroll-tab ${lbCategory === 'puzzles' ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
            onClick={() => setLbCategory('puzzles')}
          >
            Puzzles
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={lbCategory === 'cards'}
            className={`hs-btn hs-scroll-tab ${lbCategory === 'cards' ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
            onClick={() => setLbCategory('cards')}
          >
            Card Games
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={lbCategory === 'board'}
            className={`hs-btn hs-scroll-tab ${lbCategory === 'board' ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
            onClick={() => setLbCategory('board')}
          >
            Board Games
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={lbCategory === 'dice'}
            className={`hs-btn hs-scroll-tab ${lbCategory === 'dice' ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
            onClick={() => setLbCategory('dice')}
          >
            Dice Games
          </button>
        </div>

        {lbCategory === 'puzzles' ? (
          <div className="hs-scroll-tablist" role="tablist" aria-label="Leaderboard game">
            {(
              [
                'sudoku',
                'wordtiles',
                'wordsearch',
                'lettergrid',
                'nonograms',
                'clearings',
                'crowns',
              ] as const
            ).map((gid, idx, arr) => {
              const selected = gameId === gid;
              const label =
                gid === 'sudoku'
                  ? 'Sudoku'
                  : gid === 'wordtiles'
                    ? 'Word Tiles'
                    : gid === 'wordsearch'
                      ? 'Word Search'
                      : gid === 'lettergrid'
                        ? 'Letter Grid'
                        : gid === 'nonograms'
                          ? 'Nonograms'
                          : gid === 'clearings'
                            ? 'Clearings'
                            : 'Crowns';
              return (
                <button
                  key={gid}
                  ref={(el) => {
                    gameTabRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  className={`hs-btn hs-scroll-tab ${selected ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
                  onClick={() => {
                    setGameId(gid);
                    if (gid !== 'sudoku') {
                      setModeKind('daily');
                    }
                  }}
                  onKeyDown={(event) => {
                    let nextIdx: number | null = null;
                    if (event.key === 'ArrowRight') {
                      nextIdx = (idx + 1) % arr.length;
                    } else if (event.key === 'ArrowLeft') {
                      nextIdx = (idx - 1 + arr.length) % arr.length;
                    } else if (event.key === 'Home') {
                      nextIdx = 0;
                    } else if (event.key === 'End') {
                      nextIdx = arr.length - 1;
                    }
                    if (nextIdx === null) {
                      return;
                    }
                    event.preventDefault();
                    const nextGid = arr[nextIdx];
                    if (!nextGid) {
                      return;
                    }
                    setGameId(nextGid);
                    if (nextGid !== 'sudoku') {
                      setModeKind('daily');
                    }
                    gameTabRefs.current[nextIdx]?.focus();
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {lbCategory === 'cards' ? (
        <CardLeaderboardSection
          signedIn={signedIn}
          activeRemoteProfileId={activeRemoteProfileId}
          refreshVersion={refreshVersion}
        />
      ) : lbCategory === 'board' ? (
        <BoardLeaderboardSection
          signedIn={signedIn}
          activeRemoteProfileId={activeRemoteProfileId}
          refreshVersion={refreshVersion}
        />
      ) : lbCategory === 'dice' ? (
        <DiceLeaderboardSection
          signedIn={signedIn}
          activeRemoteProfileId={activeRemoteProfileId}
          refreshVersion={refreshVersion}
        />
      ) : (
        <>
          {signedIn ? (
            <FamilyDailyCard
              gameId={gameId}
              signedIn={signedIn}
              activeRemoteProfileId={activeRemoteProfileId}
              dateYYYYMMDD={todayDateYYYYMMDD}
              refreshVersion={refreshVersion}
              hideHeaderAction
            />
          ) : null}

          {!signedIn ? (
            <section className="hs-card hs-lb-card" aria-label="Leaderboard Standings">
              <div className="hs-lb-empty" role="status">
                <p className="hs-account-meta">
                  Sign in with Google in Settings to view the Family Leaderboard. Offline solo play
                  stays saved locally on your device.
                </p>
                {onOpenAccountSettings ? (
                  <button
                    type="button"
                    className="hs-btn hs-btn-primary"
                    onClick={onOpenAccountSettings}
                  >
                    Open Account &amp; Sync
                  </button>
                ) : null}
              </div>
            </section>
          ) : (
            <section className="hs-card hs-lb-card" aria-label="Leaderboard Standings">
              {!activeRemoteProfileId ? (
                <p className="hs-account-meta" role="status">
                  Your active local profile is not linked yet. Link or switch profiles in Family or
                  Settings to submit your own times.
                </p>
              ) : null}

              <div className="hs-lb-toolbar">
                <span className="hs-settings-subheading">Family Leaderboard</span>

                {gameId === 'wordtiles' ? (
                  <button
                    type="button"
                    className={`hs-btn ${hardModeOnly ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
                    aria-pressed={hardModeOnly}
                    onClick={() => setHardModeOnly((prev) => !prev)}
                  >
                    Hard Mode Only
                  </button>
                ) : gameId === 'sudoku' ? (
                  <button
                    type="button"
                    className={`hs-btn ${noHintsOnly ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
                    aria-pressed={noHintsOnly}
                    onClick={() => setNoHintsOnly((prev) => !prev)}
                  >
                    No-Hint Only
                  </button>
                ) : null}
              </div>

              {gameId === 'wordtiles' ? (
                <div className="hs-lb-daily-controls">
                  <div className="hs-btn-group" role="group" aria-label="Wordtiles mode">
                    {WORDTILES_MODES.map((tier) => (
                      <button
                        key={tier.id}
                        type="button"
                        className={`hs-btn ${wtMode === tier.id ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
                        aria-pressed={wtMode === tier.id}
                        onClick={() => setWtMode(tier.id)}
                      >
                        {tier.label}
                      </button>
                    ))}
                  </div>

                  <div className="hs-btn-group" role="group" aria-label="Daily date">
                    <button
                      type="button"
                      className="hs-btn hs-btn-secondary"
                      onClick={() => setDailyDate((d) => shiftDateYYYYMMDD(d, -1))}
                    >
                      Previous Day
                    </button>
                    <span className="hs-lb-date-label">{dailyDate}</span>
                    <button
                      type="button"
                      className="hs-btn hs-btn-secondary"
                      disabled={dailyDate >= todayDateYYYYMMDD}
                      onClick={() => setDailyDate((d) => shiftDateYYYYMMDD(d, 1))}
                    >
                      Next Day
                    </button>
                    {dailyDate !== todayDateYYYYMMDD ? (
                      <button
                        type="button"
                        className="hs-btn hs-btn-secondary"
                        onClick={() => setDailyDate(todayDateYYYYMMDD)}
                      >
                        Today
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : modeKind === 'daily' ? (
                <div className="hs-lb-daily-controls">
                  <div className="hs-btn-group" role="group" aria-label="Daily difficulty">
                    {(gameId === 'lettergrid'
                      ? LETTERGRID_DIFFICULTIES
                      : gameId === 'nonograms'
                        ? NONOGRAMS_DIFFICULTIES
                        : gameId === 'clearings'
                          ? CLEARINGS_DIFFICULTIES
                          : gameId === 'crowns'
                            ? CROWNS_DIFFICULTIES
                            : DIFFICULTIES
                    ).map((tier) => (
                      <button
                        key={tier.id}
                        type="button"
                        className={`hs-btn ${difficulty === tier.id ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
                        aria-pressed={difficulty === tier.id}
                        onClick={() => setDifficulty(tier.id)}
                      >
                        {tier.label}
                      </button>
                    ))}
                  </div>

                  <div className="hs-btn-group" role="group" aria-label="Daily date">
                    <button
                      type="button"
                      className="hs-btn hs-btn-secondary"
                      onClick={() => setDailyDate((d) => shiftDateYYYYMMDD(d, -1))}
                    >
                      Previous Day
                    </button>
                    <span className="hs-lb-date-label">{dailyDate}</span>
                    <button
                      type="button"
                      className="hs-btn hs-btn-secondary"
                      disabled={dailyDate >= todayDateYYYYMMDD}
                      onClick={() => setDailyDate((d) => shiftDateYYYYMMDD(d, 1))}
                    >
                      Next Day
                    </button>
                    {dailyDate !== todayDateYYYYMMDD ? (
                      <button
                        type="button"
                        className="hs-btn hs-btn-secondary"
                        onClick={() => setDailyDate(todayDateYYYYMMDD)}
                      >
                        Today
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="hs-lb-daily-controls">
                  <span className="hs-badge" data-tone="success">
                    This Puzzle
                  </span>
                  <button
                    type="button"
                    className="hs-btn hs-btn-secondary"
                    onClick={() => {
                      setModeKind('daily');
                      setDailyDate(todayDateYYYYMMDD);
                    }}
                  >
                    Switch to Daily Boards
                  </button>
                </div>
              )}

              {loadState === 'loading' ? (
                <p className="hs-account-meta" role="status">
                  Loading verified times…
                </p>
              ) : loadState === 'offline' ? (
                <div className="hs-lb-empty" role="status">
                  <p className="hs-account-meta">
                    Offline — connect to your home server to load leaderboard standings.
                  </p>
                  <button
                    type="button"
                    className="hs-btn hs-btn-secondary"
                    onClick={() => void fetchBoard()}
                  >
                    Retry
                  </button>
                </div>
              ) : loadState === 'error' ? (
                <div className="hs-lb-empty" role="status">
                  <p className="hs-account-meta">
                    {errorMessage ?? 'Unable to load leaderboard standings right now.'}
                  </p>
                  <button
                    type="button"
                    className="hs-btn hs-btn-secondary"
                    onClick={() => void fetchBoard()}
                  >
                    Retry
                  </button>
                </div>
              ) : entries.length === 0 ? (
                <div className="hs-lb-empty" role="status">
                  <p className="hs-account-meta">No verified times yet — be the first!</p>
                </div>
              ) : (
                <ol className="hs-lb-list" aria-label="Ranked verified times">
                  {entries.map((entry) => {
                    const avatarId = isAvatarId(entry.presetAvatarId)
                      ? entry.presetAvatarId
                      : 'fox';
                    const accentColor = isProfileAccentId(entry.accent) ? entry.accent : 'cobalt';
                    const isSelf = activeRemoteProfileId === entry.userId;
                    return (
                      <li
                        key={entry.userId}
                        className="hs-lb-row"
                        data-self={isSelf ? 'true' : 'false'}
                      >
                        <div className="hs-lb-row-left">
                          <RankBadge rank={entry.rank} />
                          <ProfileAvatar
                            avatarId={avatarId}
                            accentColor={accentColor}
                            avatarSource={entry.avatarSource}
                            avatarUrl={entry.avatarUrl}
                            name={entry.nickname}
                            size="sm"
                          />
                          <div className="hs-lb-row-names">
                            <span className="hs-profile-row-name">{entry.nickname}</span>
                            <div className="hs-lb-row-tags">
                              {entry.isChild ? (
                                <span className="hs-badge" data-tone="warning">
                                  Child
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <div className="hs-lb-row-metrics">
                          {gameId === 'wordtiles' && entry.guessesUsed !== undefined ? (
                            <>
                              <span className="hs-lb-time">
                                {`${entry.guessesUsed}/${entry.maxGuesses ?? 6}`}
                              </span>
                              <span className="hs-lb-time">{formatMMSS(entry.elapsedMs)}</span>
                              {entry.hardMode ? (
                                <span className="hs-badge" data-tone="accent">
                                  Hard
                                </span>
                              ) : null}
                            </>
                          ) : gameId === 'wordsearch' ||
                            gameId === 'nonograms' ||
                            gameId === 'clearings' ||
                            gameId === 'crowns' ? (
                            <span className="hs-lb-time">{formatMMSS(entry.elapsedMs)}</span>
                          ) : gameId === 'lettergrid' ? (
                            <>
                              <span className="hs-lb-time">{`${entry.score ?? 0} pts`}</span>
                              <span className="hs-badge" data-tone="neutral">
                                {`${entry.wordsFound ?? 0} ${entry.wordsFound === 1 ? 'word' : 'words'}`}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="hs-lb-time">{formatMMSS(entry.elapsedMs)}</span>
                              <span
                                className="hs-badge"
                                data-tone={entry.hintsUsed === 0 ? 'success' : 'warning'}
                              >
                                {entry.hintsUsed === 0
                                  ? 'Clean'
                                  : `${entry.hintsUsed} ${entry.hintsUsed === 1 ? 'hint' : 'hints'}`}
                              </span>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}
