import type {
  GameMetadata,
  GamePlayerSummary,
  Profile,
  SaveSlotSummary,
} from '@hearthside/game-core';
import { useState } from 'react';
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
  readonly updatedAt: string;
}

export interface PlayViewProps {
  readonly games: readonly GameMetadata[];
  readonly activeProfile: Profile;
  readonly savedSlotsByGame: SavedSlotsByGame;
  readonly recentSave: RecentSaveCardInfo | null;
  readonly playerSummaryByGame: Readonly<Record<string, GamePlayerSummary>>;
  readonly todayDateYYYYMMDD: string;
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

function renderSudokuCoverMotif() {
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

export function PlayView({
  games,
  activeProfile,
  savedSlotsByGame,
  recentSave,
  playerSummaryByGame,
  todayDateYYYYMMDD,
  onLaunchGame,
}: PlayViewProps) {
  const featuredGame = games[0];
  const featuredSummary = featuredGame ? playerSummaryByGame[featuredGame.id] : undefined;
  const dailyTiers = featuredSummary?.dailyTiers ?? [
    {
      id: 'easy',
      label: 'Easy',
      slot: `daily:${todayDateYYYYMMDD}:easy`,
      status: 'not_started' as const,
    },
    {
      id: 'medium',
      label: 'Medium',
      slot: `daily:${todayDateYYYYMMDD}:medium`,
      status: 'not_started' as const,
    },
    {
      id: 'hard',
      label: 'Hard',
      slot: `daily:${todayDateYYYYMMDD}:hard`,
      status: 'not_started' as const,
    },
  ];

  const defaultSelectedTierId =
    dailyTiers.find((t) => t.status === 'in_progress')?.id ??
    dailyTiers.find((t) => t.status === 'not_started')?.id ??
    dailyTiers[0]?.id ??
    'easy';

  const [selectedDailyTierId, setSelectedDailyTierId] = useState<string>(defaultSelectedTierId);
  const activeTier = dailyTiers.find((t) => t.id === selectedDailyTierId) ?? dailyTiers[0] ?? null;
  const dailyStreak = featuredSummary?.currentDailyStreak ?? 0;

  return (
    <section className="hs-screen hs-play-screen" aria-label="Play">
      <div className="hs-screen-header">
        <div className="hs-play-welcome">
          <ProfileAvatar
            avatarId={activeProfile.avatarId}
            accentColor={activeProfile.accentColor}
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

      {featuredGame ? (
        <section className="hs-daily-hero" aria-label="Daily Puzzle">
          <div
            className="hs-art-slot hs-art-slot-daily"
            data-art-slot="daily-banner"
            aria-hidden="true"
          >
            <div className="hs-art-placeholder">
              <svg viewBox="0 0 64 48" className="hs-daily-motif" focusable="false">
                <rect
                  x="6"
                  y="10"
                  width="52"
                  height="32"
                  rx="7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                />
                <line x1="6" y1="20" x2="58" y2="20" stroke="currentColor" strokeWidth="1.8" />
                <line
                  x1="20"
                  y1="6"
                  x2="20"
                  y2="14"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <line
                  x1="44"
                  y1="6"
                  x2="44"
                  y2="14"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <circle cx="32" cy="31" r="5" fill="currentColor" />
              </svg>
            </div>
          </div>

          <div className="hs-daily-hero-body">
            <div className="hs-daily-hero-top">
              <div>
                <p className="hs-eyebrow">
                  Featured Daily · {formatReadableDate(todayDateYYYYMMDD)}
                </p>
                <h3 className="hs-hero-title">Daily {featuredGame.name}</h3>
              </div>
              <span className="hs-badge" data-tone={dailyStreak > 0 ? 'success' : 'warning'}>
                {dailyStreak} day streak
              </span>
            </div>

            <div className="hs-daily-tier-grid" role="group" aria-label="Daily difficulty tiers">
              {dailyTiers.map((tier) => {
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
                    onClick={() => setSelectedDailyTierId(tier.id)}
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

            {activeTier ? (
              <div className="hs-daily-hero-actions">
                <button
                  type="button"
                  className="hs-btn hs-btn-primary hs-daily-cta"
                  onClick={() => onLaunchGame(featuredGame.id, activeTier.slot)}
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

      {recentSave ? (
        <section className="hs-continue-card" aria-label="Continue Playing">
          <div className="hs-continue-info">
            <p className="hs-eyebrow">Continue Playing</p>
            <h3 className="hs-continue-title">
              {recentSave.gameName} · {recentSave.modeLabel}
            </h3>
            <p className="hs-continue-meta">
              {recentSave.filledCells !== undefined && recentSave.totalCells !== undefined
                ? `${recentSave.filledCells}/${recentSave.totalCells} cells · `
                : ''}
              <span className="hs-tabular">{formatMMSS(recentSave.elapsedMs)}</span>
            </p>
          </div>
          <button
            type="button"
            className="hs-btn hs-btn-primary"
            onClick={() => onLaunchGame(recentSave.gameId, recentSave.slot)}
          >
            Resume
          </button>
        </section>
      ) : null}

      <section className="hs-games-section" aria-label="Games">
        <div className="hs-games-grid">
          {games.map((game) => {
            const gameSaves = savedSlotsByGame[game.id] ?? {};
            return (
              <article key={game.id} className="hs-boutique-game-card">
                <div
                  className="hs-art-slot hs-art-slot-cover"
                  data-art-slot={`${game.id}-cover`}
                  aria-hidden="true"
                >
                  {renderSudokuCoverMotif()}
                </div>

                <div className="hs-boutique-game-body">
                  <div className="hs-game-card-badges">
                    <h3 className="hs-game-card-title">{game.name}</h3>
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
                      const resumeTime = saveSummary ? formatMMSS(saveSummary.elapsedMs) : '';
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          className={
                            index === 0 || saveSummary
                              ? 'hs-btn hs-btn-primary hs-mode-btn'
                              : 'hs-btn hs-btn-secondary hs-mode-btn'
                          }
                          onClick={() => onLaunchGame(game.id, mode.id)}
                        >
                          <span>{mode.label}</span>
                          {saveSummary ? (
                            <span className="hs-mode-resume">Resume · {resumeTime}</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </section>
  );
}
