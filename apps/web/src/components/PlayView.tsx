import {
  isAvatarId,
  isProfileAccentId,
  type GameDailyTierStatus,
  type GameMetadata,
  type GamePlayerSummary,
  type Profile,
  type RoomDifficulty,
  type RoomGameId,
  type RoomSummary,
  type RoomWordtilesMode,
  type SaveSlotSummary,
} from '@hearthside/game-core';
import { WORDSEARCH_THEMES } from '@hearthside/game-wordsearch';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getOpenCardRooms, listRooms, type OpenCardRoomSummary } from '../api/client';
import { DAILY_BANNER_URL, GAME_COVER_ART_URLS } from '../assets/art';
import { shellGameRegistry } from '../games/shellRegistry';
import { FamilyChallengesCard } from './FamilyChallengesCard';
import { ProfileAvatar } from './ProfileAvatar';

export type SavedSlotsByGame = Readonly<Record<string, Readonly<Record<string, SaveSlotSummary>>>>;

export interface RecentSaveCardInfo {
  readonly gameId: string;
  readonly gameName: string;
  readonly slot: string;
  readonly modeLabel: string;
  readonly elapsedMs: number;
  readonly filledCells?: number;
  readonly totalCells?: number;
  readonly progressLabel?: string;
  readonly updatedAt: string;
}

export interface HostRoomOptions {
  readonly gameId: RoomGameId;
  readonly difficulty: RoomDifficulty;
  readonly hintsAllowed: boolean;
  readonly wordtilesMode: RoomWordtilesMode;
  readonly hardMode: boolean;
  readonly wordsearchTheme?: string;
}

export interface PlayHeadToHeadProps {
  readonly signedIn: boolean;
  readonly linked: boolean;
  readonly online: boolean;
  readonly onCreateRoom: (options: HostRoomOptions) => Promise<string | null>;
  readonly onJoinRoom: (code: string) => Promise<string | null>;
  readonly onOpenAccountSettings: () => void;
  readonly onOpenFamily: () => void;
}

export interface PlayFamilyChallengesProps {
  readonly signedIn: boolean;
  readonly linked: boolean;
  readonly online: boolean;
  readonly refreshVersion: number;
  readonly onPlayChallenge: (challengeId: string) => void;
  readonly onOpenAccountSettings: () => void;
  readonly onOpenFamily: () => void;
}

export interface PlayViewProps {
  readonly games: readonly GameMetadata[];
  readonly activeProfile: Profile;
  readonly savedSlotsByGame: SavedSlotsByGame;
  readonly recentSaves: readonly RecentSaveCardInfo[];
  readonly playerSummaryByGame: Readonly<Record<string, GamePlayerSummary>>;
  readonly todayDateYYYYMMDD: string;
  readonly libraryCategory?: LibraryCategoryId;
  readonly onSelectLibraryCategory?: (category: LibraryCategoryId) => void;
  readonly headToHead?: PlayHeadToHeadProps;
  readonly familyChallenges?: PlayFamilyChallengesProps;
  readonly onDiscardSave?: (gameId: string, slot: string) => void;
  readonly onLaunchGame: (gameId: string, modeId?: string) => void;
}

function formatMMSS(elapsedMs?: number): string {
  if (elapsedMs === undefined || !Number.isFinite(elapsedMs)) {
    return '00:00';
  }
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatReadableDate(dateYYYYMMDD: string): string {
  const [yStr, mStr, dStr] = dateYYYYMMDD.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return dateYYYYMMDD;
  }
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function renderFallbackCoverMotif() {
  return (
    <svg viewBox="0 0 120 90" className="hs-cover-motif" aria-hidden="true" focusable="false">
      <rect
        x="18"
        y="9"
        width="84"
        height="72"
        rx="10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <line x1="46" y1="9" x2="46" y2="81" stroke="currentColor" strokeWidth="1.8" />
      <line x1="74" y1="9" x2="74" y2="81" stroke="currentColor" strokeWidth="1.8" />
      <line x1="18" y1="33" x2="102" y2="33" stroke="currentColor" strokeWidth="1.8" />
      <line x1="18" y1="57" x2="102" y2="57" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="32" cy="21" r="4.5" fill="currentColor" />
      <circle cx="60" cy="45" r="4.5" fill="currentColor" />
      <circle cx="88" cy="69" r="4.5" fill="currentColor" />
    </svg>
  );
}

interface DailyGameGroup {
  readonly game: GameMetadata;
  readonly tiers: readonly GameDailyTierStatus[];
  readonly currentStreak: number;
}

export type LibraryCategoryId = 'cards' | 'board' | 'dice' | 'words' | 'logic' | 'all';

const LIBRARY_CATEGORIES: readonly { readonly id: LibraryCategoryId; readonly label: string }[] = [
  { id: 'cards', label: 'Card Games' },
  { id: 'board', label: 'Board Games' },
  { id: 'dice', label: 'Dice Games' },
  { id: 'words', label: 'Word & Letter' },
  { id: 'logic', label: 'Logic & Grid' },
  { id: 'all', label: 'All Games' },
];

const FEATURED_GAME_META: readonly {
  readonly id: string;
  readonly badge: string;
  readonly ctaLabel: string;
}[] = [
  { id: 'solitaire', badge: 'New · Daily Deal', ctaLabel: 'Play Solitaire' },
  { id: 'freecell', badge: 'New · Daily Deal', ctaLabel: 'Play FreeCell' },
  { id: 'dominoes', badge: 'New · 2–4 Players', ctaLabel: 'Play Dominoes' },
  { id: 'yacht', badge: 'New · 1–4 Players', ctaLabel: 'Play Yacht Dice' },
  { id: 'farkle', badge: 'New · Push Luck', ctaLabel: 'Play Farkle' },
  { id: 'wondertrail', badge: 'New · 2–4 Players', ctaLabel: 'Play Wonder Trail' },
  { id: 'chess', badge: 'New · Staunton 8×8', ctaLabel: 'Play Chess' },
  { id: 'mancala', badge: 'New · Kalah', ctaLabel: 'Play Mancala' },
  { id: 'backgammon', badge: 'New · Dice Classic', ctaLabel: 'Play Backgammon' },
  { id: 'connectfour', badge: 'Board Classic', ctaLabel: 'Play Connect Four' },
  { id: 'checkers', badge: 'New · Multi-Jump', ctaLabel: 'Play Checkers' },
  { id: 'reversi', badge: 'New · Flip Strategy', ctaLabel: 'Play Reversi' },
  { id: 'cribbage', badge: 'Pegboard Classic', ctaLabel: 'Play Cribbage' },
  { id: 'rummy500', badge: 'Meld & Lay Off', ctaLabel: 'Play Rummy 500' },
  { id: 'hearts', badge: 'Trick-Taking Classic', ctaLabel: 'Play Hearts' },
  { id: 'euchre', badge: '2v2 Partnership', ctaLabel: 'Play Euchre' },
  { id: 'crazyeights', badge: 'Quick Family Fun', ctaLabel: 'Play Crazy Eights' },
  { id: 'sudoku', badge: 'Daily Logic Favorite', ctaLabel: 'Play Sudoku' },
  { id: 'crowns', badge: 'No-Guess Regions', ctaLabel: 'Play Crowns' },
];

const WORD_GAME_IDS = new Set(['wordtiles', 'wordsearch', 'lettergrid']);
const LOGIC_GAME_IDS = new Set(['sudoku', 'nonograms', 'clearings', 'crowns']);

export function PlayView({
  games,
  activeProfile,
  savedSlotsByGame,
  recentSaves,
  playerSummaryByGame,
  todayDateYYYYMMDD,
  libraryCategory: controlledLibraryCategory,
  onSelectLibraryCategory,
  headToHead,
  familyChallenges,
  onDiscardSave,
  onLaunchGame,
}: PlayViewProps) {
  const puzzleGames = games.filter((game) => game.category === 'puzzle');
  const cardGames = games.filter((game) => game.category === 'card');
  const boardGames = games.filter((game) => game.category === 'board');
  const diceGames = games.filter((game) => game.category === 'dice');

  const dailyGroups: DailyGameGroup[] = [
    ...puzzleGames,
    ...cardGames.filter((g) => g.id === 'solitaire' || g.id === 'freecell'),
  ]
    .map((game) => {
      const summary = playerSummaryByGame[game.id];
      const fallbackTiers: GameDailyTierStatus[] = game.supportedModes.map((mode) => ({
        id: mode.id,
        label: mode.label,
        slot: `daily:${todayDateYYYYMMDD}:${mode.id}`,
        status: 'not_started',
      }));
      const tiers = summary?.dailyTiers ?? fallbackTiers;
      return {
        game,
        tiers,
        currentStreak: summary?.currentDailyStreak ?? 0,
      };
    })
    .filter((group) => group.tiers.length > 0);

  const primaryGroup = dailyGroups[0];
  const defaultTier =
    primaryGroup?.tiers.find((t) => t.status === 'in_progress') ??
    primaryGroup?.tiers.find((t) => t.status === 'not_started') ??
    primaryGroup?.tiers[0];

  const [selectedDaily, setSelectedDaily] = useState<{
    readonly gameId: string;
    readonly tierId: string;
  }>(() => ({
    gameId: primaryGroup?.game.id ?? 'sudoku',
    tierId: defaultTier?.id ?? 'easy',
  }));

  const dailyTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [hostSetupOpen, setHostSetupOpen] = useState(false);
  const [hostGameId, setHostGameId] = useState<RoomGameId>('sudoku');
  const [hostDifficulty, setHostDifficulty] = useState<RoomDifficulty>('medium');
  const [hostHintsAllowed, setHostHintsAllowed] = useState(false);
  const [hostWordtilesMode, setHostWordtilesMode] = useState<RoomWordtilesMode>('5-letter');
  const [hostHardMode, setHostHardMode] = useState(false);
  const [hostWordsearchTheme, setHostWordsearchTheme] = useState('');
  const [internalLibraryCategory, setInternalLibraryCategory] =
    useState<LibraryCategoryId>('cards');
  const libraryCategory = controlledLibraryCategory ?? internalLibraryCategory;
  const setLibraryCategory = useCallback(
    (category: LibraryCategoryId) => {
      if (onSelectLibraryCategory) {
        onSelectLibraryCategory(category);
      } else {
        setInternalLibraryCategory(category);
      }
    },
    [onSelectLibraryCategory],
  );
  const [h2hBusy, setH2hBusy] = useState(false);
  const [h2hError, setH2hError] = useState<string | null>(null);
  const featuredTrackRef = useRef<HTMLDivElement | null>(null);
  const [openTables, setOpenTables] = useState<readonly OpenCardRoomSummary[]>([]);

  const featuredGames = FEATURED_GAME_META.map((meta) => {
    const game = games.find((g) => g.id === meta.id);
    return game ? { game, ...meta } : null;
  }).filter((item): item is NonNullable<typeof item> => item !== null);

  const visiblePuzzleGames =
    libraryCategory === 'words'
      ? puzzleGames.filter((g) => WORD_GAME_IDS.has(g.id))
      : libraryCategory === 'logic'
        ? puzzleGames.filter((g) => LOGIC_GAME_IDS.has(g.id))
        : libraryCategory === 'all'
          ? puzzleGames
          : [];

  const showCardGames = libraryCategory === 'cards' || libraryCategory === 'all';
  const showBoardGames = libraryCategory === 'board' || libraryCategory === 'all';
  const showDiceGames = libraryCategory === 'dice' || libraryCategory === 'all';

  function scrollFeatured(direction: -1 | 1) {
    const el = featuredTrackRef.current;
    if (!el) {
      return;
    }
    const distance = Math.max(260, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  }

  useEffect(() => {
    if (activeProfile.isGuest || !headToHead?.signedIn || !headToHead.online) {
      setOpenTables([]);
      return;
    }
    let cancelled = false;
    const poll = () => {
      void getOpenCardRooms().then((res) => {
        if (!cancelled && res.status === 'ok') {
          setOpenTables(res.data);
        }
      });
    };
    poll();
    const timer = window.setInterval(poll, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeProfile.isGuest, headToHead?.signedIn, headToHead?.online]);

  const selectedGroup =
    dailyGroups.find((g) => g.game.id === selectedDaily.gameId) ?? primaryGroup ?? null;
  const activeTier =
    selectedGroup?.tiers.find((t) => t.id === selectedDaily.tierId) ??
    selectedGroup?.tiers[0] ??
    null;

  const maxDailyStreak = Math.max(0, ...dailyGroups.map((g) => g.currentStreak));

  async function handleHostSubmit() {
    if (!headToHead || h2hBusy) {
      return;
    }
    setH2hBusy(true);
    setH2hError(null);
    const errMsg = await headToHead.onCreateRoom({
      gameId: hostGameId,
      difficulty: hostDifficulty,
      hintsAllowed: hostHintsAllowed,
      wordtilesMode: hostWordtilesMode,
      hardMode: hostHardMode,
      ...(hostGameId === 'wordsearch' ? { wordsearchTheme: hostWordsearchTheme } : {}),
    });
    setH2hBusy(false);
    if (errMsg) {
      setH2hError(errMsg);
    }
  }

  const canPollRooms = Boolean(
    headToHead?.signedIn && headToHead.linked && headToHead.online && activeProfile.remoteProfileId,
  );
  const [openRooms, setOpenRooms] = useState<readonly RoomSummary[]>([]);
  const [roomsRefreshing, setRoomsRefreshing] = useState(false);

  const refreshOpenRooms = useCallback(async () => {
    const remoteProfileId = activeProfile.remoteProfileId;
    if (!canPollRooms || !remoteProfileId) {
      setOpenRooms([]);
      return;
    }
    setRoomsRefreshing(true);
    try {
      const res = await listRooms();
      if (res.status === 'ok') {
        setOpenRooms(res.data);
      }
    } finally {
      setRoomsRefreshing(false);
    }
  }, [activeProfile.remoteProfileId, canPollRooms]);

  useEffect(() => {
    if (!canPollRooms) {
      setOpenRooms([]);
      return undefined;
    }
    void refreshOpenRooms();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void refreshOpenRooms();
      }
    }, 10_000);
    const onVisibility = () => {
      if (!document.hidden) {
        void refreshOpenRooms();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [canPollRooms, refreshOpenRooms]);

  async function handleJoinListedRoom(code: string) {
    if (!headToHead || h2hBusy) {
      return;
    }
    setH2hBusy(true);
    setH2hError(null);
    const errMsg = await headToHead.onJoinRoom(code);
    setH2hBusy(false);
    if (errMsg) {
      setH2hError(errMsg);
    }
  }

  return (
    <section className="hs-screen hs-play-screen" aria-label="Play">
      <div className="hs-screen-header">
        <div className="hs-play-welcome">
          <ProfileAvatar
            avatarId={activeProfile.avatarId}
            accentColor={activeProfile.accentColor}
            avatarSource={activeProfile.avatarSource}
            avatarUrl={activeProfile.avatarUrl}
            name={activeProfile.name}
            size="md"
          />
          <div>
            <h2 className="hs-section-title">Welcome, {activeProfile.name}</h2>
            <p className="hs-library-caption">
              Ready for a calm puzzle session. Offline saves stay synced to your profile.
            </p>
          </div>
        </div>
      </div>

      {dailyGroups.length > 0 ? (
        <section className="hs-daily-hero" aria-label="Daily Puzzle">
          <div
            className="hs-art-slot hs-art-slot-daily"
            data-art-slot="daily-banner"
            aria-hidden="true"
          >
            <img
              src={DAILY_BANNER_URL}
              alt=""
              className="hs-art-img hs-art-img-daily"
              decoding="async"
            />
          </div>

          <div className="hs-daily-hero-body">
            <div className="hs-daily-hero-top">
              <div>
                <p className="hs-eyebrow">
                  Featured Daily · {formatReadableDate(todayDateYYYYMMDD)}
                </p>
                <h3 className="hs-hero-title">Daily Puzzles</h3>
              </div>
              <span className="hs-badge" data-tone={maxDailyStreak > 0 ? 'success' : 'warning'}>
                {maxDailyStreak} day streak
              </span>
            </div>

            <div
              className="hs-scroll-tablist hs-daily-tablist"
              role="tablist"
              aria-label="Daily puzzle game"
            >
              {dailyGroups.map((group, idx) => {
                const isActiveGroup = selectedGroup?.game.id === group.game.id;
                const solvedCount = group.tiers.filter((t) => t.status === 'solved').length;
                return (
                  <button
                    key={group.game.id}
                    ref={(el) => {
                      dailyTabRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    aria-selected={isActiveGroup}
                    tabIndex={isActiveGroup ? 0 : -1}
                    className={`hs-btn hs-scroll-tab ${isActiveGroup ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
                    onClick={() => {
                      const preferred =
                        group.tiers.find((t) => t.status === 'in_progress') ??
                        group.tiers.find((t) => t.status === 'not_started') ??
                        group.tiers[0];
                      setSelectedDaily({
                        gameId: group.game.id,
                        tierId: preferred?.id ?? 'easy',
                      });
                    }}
                    onKeyDown={(event) => {
                      if (dailyGroups.length === 0) {
                        return;
                      }
                      let nextIdx: number | null = null;
                      if (event.key === 'ArrowRight') {
                        nextIdx = (idx + 1) % dailyGroups.length;
                      } else if (event.key === 'ArrowLeft') {
                        nextIdx = (idx - 1 + dailyGroups.length) % dailyGroups.length;
                      } else if (event.key === 'Home') {
                        nextIdx = 0;
                      } else if (event.key === 'End') {
                        nextIdx = dailyGroups.length - 1;
                      }
                      if (nextIdx === null) {
                        return;
                      }
                      event.preventDefault();
                      const nextGroup = dailyGroups[nextIdx];
                      if (!nextGroup) {
                        return;
                      }
                      const preferred =
                        nextGroup.tiers.find((t) => t.status === 'in_progress') ??
                        nextGroup.tiers.find((t) => t.status === 'not_started') ??
                        nextGroup.tiers[0];
                      setSelectedDaily({
                        gameId: nextGroup.game.id,
                        tierId: preferred?.id ?? 'easy',
                      });
                      dailyTabRefs.current[nextIdx]?.focus();
                    }}
                  >
                    <span>{group.game.name}</span>
                    <span className="hs-scroll-tab-count">
                      {solvedCount}/{group.tiers.length}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedGroup ? (
              <div
                className="hs-daily-game-groups"
                role="tabpanel"
                aria-label={`${selectedGroup.game.name} daily puzzles`}
              >
                <div className="hs-daily-game-row">
                  <div className="hs-daily-game-label-row">
                    <span className="hs-daily-game-name">{selectedGroup.game.name}</span>
                    {selectedGroup.currentStreak > 0 ? (
                      <span className="hs-daily-game-streak">
                        {selectedGroup.currentStreak}d streak
                      </span>
                    ) : null}
                  </div>
                  <div
                    className="hs-daily-tier-grid"
                    role="group"
                    aria-label={`${selectedGroup.game.name} daily tiers`}
                  >
                    {selectedGroup.tiers.map((tier) => {
                      const isSelected = activeTier?.id === tier.id;
                      let statusText = 'Not started';
                      if (tier.status === 'in_progress') {
                        statusText = `Resume · ${formatMMSS(tier.elapsedMs)}`;
                      } else if (tier.status === 'solved') {
                        statusText = `Solved · ${formatMMSS(tier.elapsedMs)}`;
                      }
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          className="hs-daily-tier-btn"
                          data-status={tier.status}
                          aria-pressed={isSelected}
                          onClick={() =>
                            setSelectedDaily({
                              gameId: selectedGroup.game.id,
                              tierId: tier.id,
                            })
                          }
                        >
                          <span className="hs-daily-tier-label">{tier.label}</span>
                          <span className="hs-daily-tier-status">
                            {tier.status === 'solved' ? (
                              <svg
                                viewBox="0 0 16 16"
                                className="hs-family-tier-check"
                                aria-hidden="true"
                                focusable="false"
                              >
                                <path
                                  d="M3.5 8.5 6.5 11.5 12.5 5"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            ) : null}
                            <span>{statusText}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            {selectedGroup && activeTier ? (
              <div className="hs-daily-hero-actions">
                <button
                  type="button"
                  className="hs-btn hs-btn-primary hs-daily-cta"
                  onClick={() => onLaunchGame(selectedGroup.game.id, activeTier.slot)}
                >
                  {activeTier.status === 'in_progress'
                    ? `Resume Daily (${activeTier.label})`
                    : activeTier.status === 'solved'
                      ? `Replay Daily (${activeTier.label})`
                      : `Play Daily (${activeTier.label})`}
                </button>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {recentSaves.length > 0 ? (
        <section className="hs-continue-section" aria-label="Continue Playing">
          <div className="hs-continue-list">
            {recentSaves.map((save) => {
              const progressText =
                save.progressLabel ??
                (save.filledCells !== undefined && save.totalCells !== undefined
                  ? `${save.filledCells}/${save.totalCells} cells`
                  : null);
              return (
                <article key={`${save.gameId}:${save.slot}`} className="hs-continue-card">
                  {GAME_COVER_ART_URLS[save.gameId] ? (
                    <img
                      src={GAME_COVER_ART_URLS[save.gameId]}
                      alt=""
                      className="hs-continue-thumb"
                      decoding="async"
                    />
                  ) : null}
                  <div className="hs-continue-info">
                    <div className="hs-continue-badges">
                      <p className="hs-eyebrow">Continue Playing</p>
                      <span className="hs-badge">{save.gameName}</span>
                    </div>
                    <h3 className="hs-continue-title">
                      {save.gameName} · {save.modeLabel}
                    </h3>
                    <p className="hs-continue-meta">
                      {progressText ? `${progressText} · ` : ''}
                      <span className="hs-tabular">{formatMMSS(save.elapsedMs)}</span>
                    </p>
                  </div>
                  <div className="hs-continue-actions">
                    <button
                      type="button"
                      className="hs-btn hs-btn-primary"
                      onClick={() => onLaunchGame(save.gameId, save.slot)}
                    >
                      Resume
                    </button>
                    {onDiscardSave ? (
                      <button
                        type="button"
                        className="hs-btn hs-btn-secondary"
                        aria-label={`Discard ${save.gameName} save`}
                        onClick={() => onDiscardSave(save.gameId, save.slot)}
                      >
                        Discard
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {featuredGames.length > 0 ? (
        <section className="hs-featured-section" aria-label="Featured Games">
          <div className="hs-featured-header">
            <div>
              <p className="hs-eyebrow">Hearthside Highlights</p>
              <h2 className="hs-section-title">Featured Games</h2>
            </div>
            <div className="hs-featured-arrows">
              <button
                type="button"
                className="hs-btn hs-btn-secondary hs-carousel-arrow"
                aria-label="Scroll featured games left"
                onClick={() => scrollFeatured(-1)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path
                    d="M15 6l-6 6 6 6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                className="hs-btn hs-btn-secondary hs-carousel-arrow"
                aria-label="Scroll featured games right"
                onClick={() => scrollFeatured(1)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path
                    d="M9 6l6 6-6 6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </div>
          <div ref={featuredTrackRef} className="hs-featured-track">
            {featuredGames.map(({ game, badge, ctaLabel }) => {
              const coverArtUrl = GAME_COVER_ART_URLS[game.id];
              const primaryMode = game.supportedModes[0]?.id;
              return (
                <article key={game.id} className="hs-featured-card">
                  <div className="hs-featured-art" aria-hidden="true">
                    {coverArtUrl ? (
                      <img
                        src={coverArtUrl}
                        alt=""
                        className="hs-art-img hs-art-img-cover"
                        decoding="async"
                      />
                    ) : (
                      renderFallbackCoverMotif()
                    )}
                    <span className="hs-featured-badge">{badge}</span>
                  </div>
                  <div className="hs-featured-body">
                    <h3 className="hs-featured-title">{game.name}</h3>
                    <p className="hs-featured-desc">{game.description}</p>
                    <button
                      type="button"
                      className="hs-btn hs-btn-primary hs-featured-cta"
                      onClick={() => onLaunchGame(game.id, primaryMode)}
                    >
                      {ctaLabel}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {!activeProfile.isGuest &&
      headToHead?.signedIn &&
      headToHead.online &&
      openTables.length > 0 ? (
        <section className="hs-open-tables-section" aria-label="Open Family Tables">
          <div className="hs-screen-header">
            <h2 className="hs-section-title">Open Family Tables</h2>
          </div>
          <div className="hs-open-tables-list">
            {openTables.map((table) => {
              const gameName = games.find((g) => g.id === table.gameId)?.name ?? table.gameId;
              return (
                <article key={table.roomCode} className="hs-open-table-card">
                  <div className="hs-continue-info">
                    <h3 className="hs-continue-title">
                      {table.hostName} is hosting {gameName}
                    </h3>
                    <p className="hs-continue-meta">
                      <span className="hs-tabular">
                        {table.seatedHumans}/{table.maxSeats}
                      </span>{' '}
                      seats · Code <span className="hs-tabular">{table.roomCode}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    className="hs-btn hs-btn-primary"
                    onClick={() => onLaunchGame(table.gameId, `online:${table.roomCode}`)}
                  >
                    Join Table
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <div className="hs-library-tabs-bar">
        <div
          className="hs-scroll-tablist hs-category-tablist"
          role="tablist"
          aria-label="Game categories"
        >
          {LIBRARY_CATEGORIES.map((cat) => {
            const selected = libraryCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`hs-btn hs-scroll-tab ${selected ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
                onClick={() => setLibraryCategory(cat.id)}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {showCardGames && cardGames.length > 0 ? (
        <section className="hs-games-section hs-card-games-section" aria-label="Card Games">
          <div className="hs-screen-header">
            <h2 className="hs-section-title">Card Games</h2>
          </div>
          <div className="hs-card-games-shelf">
            {cardGames.map((game) => {
              const gameSaves = savedSlotsByGame[game.id] ?? {};
              const coverArtUrl = GAME_COVER_ART_URLS[game.id];
              const visibleModes = activeProfile.isGuest
                ? game.supportedModes.filter((mode) => mode.id !== 'online')
                : game.supportedModes;
              return (
                <div key={game.id} className="hs-game-card-slot hs-card-game-slot">
                  <article className="hs-boutique-game-card">
                    <div
                      className="hs-art-slot hs-art-slot-cover"
                      data-art-slot={`${game.id}-cover`}
                      aria-hidden="true"
                    >
                      {coverArtUrl ? (
                        <img
                          src={coverArtUrl}
                          alt=""
                          className="hs-art-img hs-art-img-cover"
                          decoding="async"
                        />
                      ) : (
                        renderFallbackCoverMotif()
                      )}
                    </div>

                    <div className="hs-boutique-game-body">
                      <div className="hs-game-card-badges">
                        <h3 className="hs-game-card-title">{game.name}</h3>
                        {game.playerBadge ? (
                          <span className="hs-badge">{game.playerBadge}</span>
                        ) : null}
                        {game.category === 'card' &&
                        !game.supportedModes.some((m) => m.id === 'online') ? (
                          <span className="hs-badge">Solo</span>
                        ) : null}
                        {game.supportsOffline ? (
                          <span className="hs-badge" data-tone="success">
                            Offline Ready
                          </span>
                        ) : null}
                      </div>
                      <p className="hs-game-card-desc">{game.description}</p>

                      <div className="hs-btn-group">
                        {visibleModes.map((mode, index) => {
                          const saveSummary = gameSaves[mode.id];
                          const isInProgress = Boolean(saveSummary && !saveSummary.completed);
                          return (
                            <button
                              key={mode.id}
                              type="button"
                              className={
                                index === 0 || isInProgress
                                  ? 'hs-btn hs-btn-primary hs-mode-btn'
                                  : 'hs-btn hs-btn-secondary hs-mode-btn'
                              }
                              onClick={() => onLaunchGame(game.id, mode.id)}
                            >
                              <span>{mode.label}</span>
                              {isInProgress ? <span className="hs-mode-resume">Resume</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {showBoardGames && boardGames.length > 0 ? (
        <section className="hs-games-section hs-board-games-section" aria-label="Board Games">
          <div className="hs-screen-header">
            <h2 className="hs-section-title">Board Games</h2>
          </div>
          <div className="hs-card-games-shelf">
            {boardGames.map((game) => {
              const gameSaves = savedSlotsByGame[game.id] ?? {};
              const coverArtUrl = GAME_COVER_ART_URLS[game.id];
              const visibleModes = activeProfile.isGuest
                ? game.supportedModes.filter((mode) => mode.id !== 'online')
                : game.supportedModes;
              return (
                <div key={game.id} className="hs-game-card-slot hs-card-game-slot">
                  <article className="hs-boutique-game-card">
                    <div
                      className="hs-art-slot hs-art-slot-cover"
                      data-art-slot={`${game.id}-cover`}
                      aria-hidden="true"
                    >
                      {coverArtUrl ? (
                        <img
                          src={coverArtUrl}
                          alt=""
                          className="hs-art-img hs-art-img-cover"
                          decoding="async"
                        />
                      ) : (
                        renderFallbackCoverMotif()
                      )}
                    </div>

                    <div className="hs-boutique-game-body">
                      <div className="hs-game-card-badges">
                        <h3 className="hs-game-card-title">{game.name}</h3>
                        {game.playerBadge ? (
                          <span className="hs-badge">{game.playerBadge}</span>
                        ) : null}
                        {game.category === 'card' &&
                        !game.supportedModes.some((m) => m.id === 'online') ? (
                          <span className="hs-badge">Solo</span>
                        ) : null}
                        {game.supportsOffline ? (
                          <span className="hs-badge" data-tone="success">
                            Offline Ready
                          </span>
                        ) : null}
                      </div>
                      <p className="hs-game-card-desc">{game.description}</p>

                      <div className="hs-btn-group">
                        {visibleModes.map((mode, index) => {
                          const saveSummary = gameSaves[mode.id];
                          const isInProgress = Boolean(saveSummary && !saveSummary.completed);
                          return (
                            <button
                              key={mode.id}
                              type="button"
                              className={
                                index === 0 || isInProgress
                                  ? 'hs-btn hs-btn-primary hs-mode-btn'
                                  : 'hs-btn hs-btn-secondary hs-mode-btn'
                              }
                              onClick={() => onLaunchGame(game.id, mode.id)}
                            >
                              <span>{mode.label}</span>
                              {isInProgress ? <span className="hs-mode-resume">Resume</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {showDiceGames && diceGames.length > 0 ? (
        <section className="hs-games-section hs-dice-games-section" aria-label="Dice Games">
          <div className="hs-screen-header">
            <h2 className="hs-section-title">Dice Games</h2>
          </div>
          <div className="hs-card-games-shelf">
            {diceGames.map((game) => {
              const gameSaves = savedSlotsByGame[game.id] ?? {};
              const coverArtUrl = GAME_COVER_ART_URLS[game.id];
              const visibleModes = activeProfile.isGuest
                ? game.supportedModes.filter((mode) => mode.id !== 'online')
                : game.supportedModes;
              return (
                <div key={game.id} className="hs-game-card-slot hs-card-game-slot">
                  <article className="hs-boutique-game-card">
                    <div
                      className="hs-art-slot hs-art-slot-cover"
                      data-art-slot={`${game.id}-cover`}
                      aria-hidden="true"
                    >
                      {coverArtUrl ? (
                        <img
                          src={coverArtUrl}
                          alt=""
                          className="hs-art-img hs-art-img-cover"
                          decoding="async"
                        />
                      ) : (
                        renderFallbackCoverMotif()
                      )}
                    </div>
                    <div className="hs-boutique-game-body">
                      <div className="hs-game-card-badges">
                        <h3 className="hs-game-card-title">{game.name}</h3>
                        {game.playerBadge ? (
                          <span className="hs-badge">{game.playerBadge}</span>
                        ) : null}
                        {game.supportsOffline ? (
                          <span className="hs-badge" data-tone="success">
                            Offline Ready
                          </span>
                        ) : null}
                      </div>
                      <p className="hs-game-card-desc">{game.description}</p>
                      <div className="hs-btn-group">
                        {visibleModes.map((mode, index) => {
                          const saveSummary = gameSaves[mode.id];
                          const isInProgress = Boolean(saveSummary && !saveSummary.completed);
                          return (
                            <button
                              key={mode.id}
                              type="button"
                              className={
                                index === 0 || isInProgress
                                  ? 'hs-btn hs-btn-primary hs-mode-btn'
                                  : 'hs-btn hs-btn-secondary hs-mode-btn'
                              }
                              onClick={() => onLaunchGame(game.id, mode.id)}
                            >
                              <span>{mode.label}</span>
                              {isInProgress ? <span className="hs-mode-resume">Resume</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {visiblePuzzleGames.length > 0 ? (
        <section className="hs-games-section" aria-label="Games">
          {libraryCategory === 'all' ? (
            <div className="hs-screen-header">
              <h2 className="hs-section-title">Puzzle Games</h2>
            </div>
          ) : null}
          <div className="hs-games-grid">
            {visiblePuzzleGames.map((game) => {
              const gameSaves = savedSlotsByGame[game.id] ?? {};
              const coverArtUrl = GAME_COVER_ART_URLS[game.id];
              const CardExtras = shellGameRegistry.get(game.id)?.CardExtras;
              return (
                <div key={game.id} className="hs-game-card-slot">
                  <article className="hs-boutique-game-card">
                    <div
                      className="hs-art-slot hs-art-slot-cover"
                      data-art-slot={`${game.id}-cover`}
                      aria-hidden="true"
                    >
                      {coverArtUrl ? (
                        <img
                          src={coverArtUrl}
                          alt=""
                          className="hs-art-img hs-art-img-cover"
                          decoding="async"
                        />
                      ) : (
                        renderFallbackCoverMotif()
                      )}
                    </div>

                    <div className="hs-boutique-game-body">
                      <div className="hs-game-card-badges">
                        <h3 className="hs-game-card-title">{game.name}</h3>
                        {game.playerBadge ? (
                          <span className="hs-badge">{game.playerBadge}</span>
                        ) : null}
                        {game.category === 'card' &&
                        !game.supportedModes.some((m) => m.id === 'online') ? (
                          <span className="hs-badge">Solo</span>
                        ) : null}
                        {game.supportsOffline ? (
                          <span className="hs-badge" data-tone="success">
                            Offline Ready
                          </span>
                        ) : null}
                      </div>
                      <p className="hs-game-card-desc">{game.description}</p>

                      <div className="hs-btn-group">
                        {game.supportedModes.map((mode, index) => {
                          const saveSummary = gameSaves[mode.id];
                          const isInProgress = Boolean(saveSummary && !saveSummary.completed);
                          const isCompleted = Boolean(saveSummary && saveSummary.completed);
                          const savedTime = saveSummary ? formatMMSS(saveSummary.elapsedMs) : '';
                          const completedLabel = saveSummary?.progressLabel?.includes('(Finished)')
                            ? `Done · ${savedTime}`
                            : `Solved · ${savedTime}`;
                          return (
                            <button
                              key={mode.id}
                              type="button"
                              className={
                                index === 0 || isInProgress
                                  ? 'hs-btn hs-btn-primary hs-mode-btn'
                                  : 'hs-btn hs-btn-secondary hs-mode-btn'
                              }
                              onClick={() => onLaunchGame(game.id, mode.id)}
                            >
                              <span>{mode.label}</span>
                              {isInProgress ? (
                                <span className="hs-mode-resume">Resume · {savedTime}</span>
                              ) : isCompleted ? (
                                <span className="hs-mode-done">{completedLabel}</span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                      {CardExtras ? (
                        <CardExtras onLaunchMode={(modeId) => onLaunchGame(game.id, modeId)} />
                      ) : null}
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {headToHead ? (
        <section className="hs-card hs-h2h-entry-card" aria-label="Head-to-Head Race">
          <div className="hs-h2h-rules-head">
            <div>
              <p className="hs-eyebrow">Multiplayer · 2–4 Players</p>
              <h3 className="hs-card-title">Head-to-Head Race</h3>
            </div>
            <span className="hs-badge">Same Puzzle · Live Progress</span>
          </div>
          <p className="hs-card-desc">
            Race family or invited friends on the exact same puzzle with spoiler-free progress bars.
          </p>

          {headToHead.signedIn && headToHead.linked && headToHead.online ? (
            <div className="hs-h2h-entry-controls">
              <div className="hs-h2h-host-wrap">
                <button
                  type="button"
                  className={hostSetupOpen ? 'hs-btn hs-btn-secondary' : 'hs-btn hs-btn-primary'}
                  aria-expanded={hostSetupOpen}
                  disabled={h2hBusy}
                  onClick={() => {
                    setH2hError(null);
                    setHostSetupOpen((open) => !open);
                  }}
                >
                  {hostSetupOpen ? 'Cancel Host Setup' : 'Host Race'}
                </button>

                {hostSetupOpen ? (
                  <div className="hs-h2h-host-setup" role="region" aria-label="Host Race Options">
                    <div className="hs-h2h-rule-group">
                      <span className="hs-field-label">Game</span>
                      <div className="hs-btn-group" role="group" aria-label="Host race game">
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
                        ).map((gid) => (
                          <button
                            key={gid}
                            type="button"
                            className={
                              hostGameId === gid
                                ? 'hs-btn hs-btn-primary'
                                : 'hs-btn hs-btn-secondary'
                            }
                            aria-pressed={hostGameId === gid}
                            disabled={h2hBusy}
                            onClick={() => {
                              setHostGameId(gid);
                              if (gid === 'lettergrid' && hostDifficulty === 'medium') {
                                setHostDifficulty('easy');
                              }
                            }}
                          >
                            {gid === 'sudoku'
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
                                        : 'Crowns'}
                          </button>
                        ))}
                      </div>
                    </div>

                    {hostGameId === 'sudoku' ? (
                      <>
                        <div className="hs-h2h-rule-group">
                          <span className="hs-field-label">Difficulty</span>
                          <div
                            className="hs-btn-group"
                            role="group"
                            aria-label="Host race difficulty"
                          >
                            {(['easy', 'medium', 'hard'] as const).map((diff) => (
                              <button
                                key={diff}
                                type="button"
                                className={
                                  hostDifficulty === diff
                                    ? 'hs-btn hs-btn-primary'
                                    : 'hs-btn hs-btn-secondary'
                                }
                                aria-pressed={hostDifficulty === diff}
                                disabled={h2hBusy}
                                onClick={() => setHostDifficulty(diff)}
                              >
                                {diff.slice(0, 1).toUpperCase() + diff.slice(1)}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="hs-h2h-host-footer">
                          <button
                            type="button"
                            className={
                              hostHintsAllowed ? 'hs-btn hs-btn-primary' : 'hs-btn hs-btn-secondary'
                            }
                            aria-pressed={hostHintsAllowed}
                            disabled={h2hBusy}
                            onClick={() => setHostHintsAllowed((v) => !v)}
                          >
                            {hostHintsAllowed ? 'Hints Allowed: ON' : 'Hints Allowed: OFF'}
                          </button>

                          <button
                            type="button"
                            className="hs-btn hs-btn-primary"
                            disabled={h2hBusy}
                            onClick={() => void handleHostSubmit()}
                          >
                            {h2hBusy ? 'Creating…' : 'Create Room'}
                          </button>
                        </div>
                      </>
                    ) : hostGameId === 'wordsearch' ? (
                      <>
                        <div className="hs-h2h-rule-group">
                          <span className="hs-field-label">Difficulty</span>
                          <div
                            className="hs-btn-group"
                            role="group"
                            aria-label="Host race difficulty"
                          >
                            {(['easy', 'medium', 'hard'] as const).map((diff) => (
                              <button
                                key={diff}
                                type="button"
                                className={
                                  hostDifficulty === diff
                                    ? 'hs-btn hs-btn-primary'
                                    : 'hs-btn hs-btn-secondary'
                                }
                                aria-pressed={hostDifficulty === diff}
                                disabled={h2hBusy}
                                onClick={() => setHostDifficulty(diff)}
                              >
                                {diff.slice(0, 1).toUpperCase() + diff.slice(1)}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="hs-h2h-host-footer">
                          <label className="hs-h2h-rule-group">
                            <span className="hs-field-label">Theme</span>
                            <select
                              aria-label="Word Search race theme"
                              className="hs-select"
                              value={hostWordsearchTheme}
                              disabled={h2hBusy}
                              onChange={(event) => setHostWordsearchTheme(event.target.value)}
                            >
                              <option value="">Any / Random</option>
                              {WORDSEARCH_THEMES.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          </label>

                          <button
                            type="button"
                            className="hs-btn hs-btn-primary"
                            disabled={h2hBusy}
                            onClick={() => void handleHostSubmit()}
                          >
                            {h2hBusy ? 'Creating…' : 'Create Room'}
                          </button>
                        </div>
                      </>
                    ) : hostGameId === 'lettergrid' ? (
                      <>
                        <div className="hs-h2h-rule-group">
                          <span className="hs-field-label">Board Size</span>
                          <div
                            className="hs-btn-group"
                            role="group"
                            aria-label="Host race board size"
                          >
                            {(
                              [
                                { id: 'easy', label: 'Easy (4×4 · 2m)' },
                                { id: 'hard', label: 'Hard (5×5 · 3m)' },
                              ] as const
                            ).map((tier) => (
                              <button
                                key={tier.id}
                                type="button"
                                className={
                                  (hostDifficulty === 'hard' ? 'hard' : 'easy') === tier.id
                                    ? 'hs-btn hs-btn-primary'
                                    : 'hs-btn hs-btn-secondary'
                                }
                                aria-pressed={
                                  (hostDifficulty === 'hard' ? 'hard' : 'easy') === tier.id
                                }
                                disabled={h2hBusy}
                                onClick={() => setHostDifficulty(tier.id)}
                              >
                                {tier.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="hs-h2h-host-footer">
                          <button
                            type="button"
                            className="hs-btn hs-btn-primary"
                            disabled={h2hBusy}
                            onClick={() => void handleHostSubmit()}
                          >
                            {h2hBusy ? 'Creating…' : 'Create Room'}
                          </button>
                        </div>
                      </>
                    ) : hostGameId === 'nonograms' ||
                      hostGameId === 'clearings' ||
                      hostGameId === 'crowns' ? (
                      <>
                        <div className="hs-h2h-rule-group">
                          <span className="hs-field-label">Board Size</span>
                          <div
                            className="hs-btn-group"
                            role="group"
                            aria-label="Host race board size"
                          >
                            {(hostGameId === 'clearings'
                              ? ([
                                  { id: 'easy', label: 'Easy (8×8)' },
                                  { id: 'medium', label: 'Medium (12×12)' },
                                  { id: 'hard', label: 'Hard (16×16)' },
                                ] as const)
                              : hostGameId === 'crowns'
                                ? ([
                                    { id: 'easy', label: 'Easy (6×6)' },
                                    { id: 'medium', label: 'Medium (8×8)' },
                                    { id: 'hard', label: 'Hard (10×10)' },
                                  ] as const)
                                : ([
                                    { id: 'easy', label: 'Easy (5×5)' },
                                    { id: 'medium', label: 'Medium (10×10)' },
                                    { id: 'hard', label: 'Hard (15×15)' },
                                  ] as const)
                            ).map((tier) => (
                              <button
                                key={tier.id}
                                type="button"
                                className={
                                  hostDifficulty === tier.id
                                    ? 'hs-btn hs-btn-primary'
                                    : 'hs-btn hs-btn-secondary'
                                }
                                aria-pressed={hostDifficulty === tier.id}
                                disabled={h2hBusy}
                                onClick={() => setHostDifficulty(tier.id)}
                              >
                                {tier.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="hs-h2h-host-footer">
                          <button
                            type="button"
                            className="hs-btn hs-btn-primary"
                            disabled={h2hBusy}
                            onClick={() => void handleHostSubmit()}
                          >
                            {h2hBusy ? 'Creating…' : 'Create Room'}
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="hs-h2h-rule-group">
                          <span className="hs-field-label">Wordtiles Mode</span>
                          <div className="hs-btn-group" role="group" aria-label="Host race mode">
                            {(
                              [
                                { id: '4-letter', label: '4-Letter' },
                                { id: '5-letter', label: '5-Letter' },
                                { id: '6-letter', label: '6-Letter' },
                                { id: 'quordle', label: 'Quordle' },
                              ] as const
                            ).map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                className={
                                  hostWordtilesMode === m.id
                                    ? 'hs-btn hs-btn-primary'
                                    : 'hs-btn hs-btn-secondary'
                                }
                                aria-pressed={hostWordtilesMode === m.id}
                                disabled={h2hBusy}
                                onClick={() => setHostWordtilesMode(m.id)}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="hs-h2h-host-footer">
                          <button
                            type="button"
                            className={
                              hostHardMode ? 'hs-btn hs-btn-primary' : 'hs-btn hs-btn-secondary'
                            }
                            aria-pressed={hostHardMode}
                            disabled={h2hBusy}
                            onClick={() => setHostHardMode((v) => !v)}
                          >
                            {hostHardMode ? 'Hard Mode: ON' : 'Hard Mode: OFF'}
                          </button>

                          <button
                            type="button"
                            className="hs-btn hs-btn-primary"
                            disabled={h2hBusy}
                            onClick={() => void handleHostSubmit()}
                          >
                            {h2hBusy ? 'Creating…' : 'Create Room'}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : null}
              </div>

              <div className="hs-h2h-open-rooms">
                <div className="hs-h2h-open-rooms-head">
                  <span className="hs-field-label">Open Family Races</span>
                  <button
                    type="button"
                    className="hs-btn hs-btn-secondary hs-h2h-refresh-btn"
                    disabled={roomsRefreshing || h2hBusy}
                    onClick={() => void refreshOpenRooms()}
                  >
                    {roomsRefreshing ? 'Refreshing…' : 'Refresh'}
                  </button>
                </div>
                {openRooms.length > 0 ? (
                  <ul className="hs-h2h-open-list" aria-label="Open family races">
                    {openRooms.map((room) => {
                      const avatarId = isAvatarId(room.hostAvatarId) ? room.hostAvatarId : 'fox';
                      const accentColor = isProfileAccentId(room.hostAccentColor)
                        ? room.hostAccentColor
                        : 'terracotta';
                      const gameLabel =
                        room.gameId === 'wordtiles'
                          ? `Wordtiles · ${room.wordtilesMode === 'quordle' ? 'Quordle' : (room.wordtilesMode ?? '5-letter')}`
                          : room.gameId === 'wordsearch'
                            ? `Word Search · ${room.difficulty.slice(0, 1).toUpperCase() + room.difficulty.slice(1)}${room.wordsearchTheme ? ` (${WORDSEARCH_THEMES.find((t) => t.id === room.wordsearchTheme)?.name ?? room.wordsearchTheme})` : ''}`
                            : room.gameId === 'lettergrid'
                              ? `Lettergrid · ${room.difficulty === 'hard' ? 'Hard 5×5' : 'Easy 4×4'}`
                              : room.gameId === 'nonograms'
                                ? `Nonograms · ${room.difficulty === 'easy' ? 'Easy 5×5' : room.difficulty === 'hard' ? 'Hard 15×15' : 'Medium 10×10'}`
                                : room.gameId === 'clearings'
                                  ? `Clearings · ${room.difficulty === 'easy' ? 'Easy 8×8' : room.difficulty === 'hard' ? 'Hard 16×16' : 'Medium 12×12'}`
                                  : room.gameId === 'crowns'
                                    ? `Crowns · ${room.difficulty === 'easy' ? 'Easy 6×6' : room.difficulty === 'hard' ? 'Hard 10×10' : 'Medium 8×8'}`
                                    : `Sudoku · ${room.difficulty.slice(0, 1).toUpperCase() + room.difficulty.slice(1)}`;
                      return (
                        <li key={room.code} className="hs-h2h-open-row">
                          <div className="hs-h2h-open-info">
                            <ProfileAvatar
                              avatarId={avatarId}
                              accentColor={accentColor}
                              size="sm"
                            />
                            <div className="hs-h2h-open-text">
                              <span className="hs-h2h-open-host">
                                {room.hostNickname || 'Family'}&rsquo;s Race
                              </span>
                              <span className="hs-h2h-open-meta">
                                {gameLabel} · {room.playerCount}/{room.maxPlayers}
                                {room.seated ? ' · Active seat' : ''}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="hs-btn hs-btn-primary"
                            disabled={h2hBusy}
                            onClick={() => void handleJoinListedRoom(room.code)}
                          >
                            {room.seated ? 'Rejoin' : 'Join'}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="hs-account-meta">
                    No open family races right now. Host one above to invite family members.
                  </p>
                )}
              </div>

              {h2hError ? (
                <p className="hs-auth-error" role="alert">
                  {h2hError}
                </p>
              ) : null}
            </div>
          ) : !headToHead.online ? (
            <p className="hs-card-desc">
              Offline right now. Solo puzzles still work offline; Head-to-Head requires a live
              household connection.
            </p>
          ) : !headToHead.signedIn ? (
            <div className="hs-h2h-entry-notice">
              <p className="hs-card-desc">
                Head-to-Head races require a signed-in household connection.
              </p>
              <button
                type="button"
                className="hs-btn hs-btn-secondary"
                onClick={headToHead.onOpenAccountSettings}
              >
                Open Account &amp; Sync
              </button>
            </div>
          ) : (
            <div className="hs-h2h-entry-notice">
              <p className="hs-card-desc">
                Link {activeProfile.name} to a household profile to host or join races.
              </p>
              <button
                type="button"
                className="hs-btn hs-btn-secondary"
                onClick={headToHead.onOpenFamily}
              >
                Open Family Profiles
              </button>
            </div>
          )}
        </section>
      ) : null}

      {familyChallenges ? (
        <FamilyChallengesCard
          activeProfile={activeProfile}
          signedIn={familyChallenges.signedIn}
          linked={familyChallenges.linked}
          online={familyChallenges.online}
          refreshVersion={familyChallenges.refreshVersion}
          onPlayChallenge={familyChallenges.onPlayChallenge}
          onOpenAccountSettings={familyChallenges.onOpenAccountSettings}
          onOpenFamily={familyChallenges.onOpenFamily}
        />
      ) : null}

      <footer className="hs-play-footer" aria-label="Legal">
        <span className="hs-account-meta">Hearthside &middot; Offline-first family games</span>
        <a className="hs-legal-link" href="/privacy">
          Privacy Policy
        </a>
      </footer>
    </section>
  );
}
