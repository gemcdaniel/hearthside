import { HowToPlayDrawer, type HowToPlayContent } from '@hearthside/card-table';
import { useState } from 'react';
import type { SolitaireOptions, SolitaireScoringMode, SolitaireStats } from '../types';

export interface SolitaireSetupProps {
  readonly todayDate: string;
  readonly dailyInProgress: boolean;
  readonly dailySolved: boolean;
  readonly soloInProgress: boolean;
  readonly options: SolitaireOptions;
  readonly stats: SolitaireStats;
  readonly howToPlay: HowToPlayContent;
  readonly busy: boolean;
  readonly errorMsg: string | null;
  readonly onChangeOptions: (patch: Partial<SolitaireOptions>) => void;
  readonly onStartDaily: () => void;
  readonly onStartFreePlay: () => void;
  readonly onExit: () => void;
}

function formatMMSS(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatDateHeading(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
}

export function SolitaireSetup({
  todayDate,
  dailyInProgress,
  dailySolved,
  soloInProgress,
  options,
  stats,
  howToPlay,
  busy,
  errorMsg,
  onChangeOptions,
  onStartDaily,
  onStartFreePlay,
  onExit,
}: SolitaireSetupProps) {
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <div className="hs-sol-setup-screen" data-testid="solitaire-setup">
      <div className="hs-sol-setup-topbar">
        <button type="button" className="hs-sol-btn" onClick={onExit}>
          ← Back
        </button>
        <h2 className="hs-sol-setup-title">Klondike Solitaire</h2>
        <button
          type="button"
          className="hs-sol-btn hs-sol-icon-btn"
          aria-label="How to Play"
          onClick={() => setHelpOpen(true)}
        >
          ?
        </button>
      </div>

      {errorMsg ? (
        <p className="hs-sol-error" role="alert">
          {errorMsg}
        </p>
      ) : null}

      <div className="hs-sol-setup-grid">
        <section className="hs-sol-setup-card hs-sol-daily-card" aria-label="Daily Solitaire Deal">
          <div className="hs-sol-card-head">
            <div>
              <p className="hs-sol-eyebrow">Shared Shuffle · {formatDateHeading(todayDate)}</p>
              <h3 className="hs-sol-card-title">Daily Deal</h3>
            </div>
            <span
              className="hs-sol-badge"
              data-tone={dailySolved ? 'success' : stats.dailyStreak > 0 ? 'accent' : 'neutral'}
            >
              {dailySolved ? 'Solved Today' : `${stats.dailyStreak}d Streak`}
            </span>
          </div>
          <p className="hs-sol-card-desc">
            Everyone in the family plays the exact same 52-card shuffle today.
          </p>
          <div className="hs-sol-setup-cta-row">
            <button
              type="button"
              className="hs-sol-btn hs-sol-btn-primary"
              disabled={busy}
              onClick={onStartDaily}
            >
              {dailyInProgress
                ? 'Resume Daily Deal'
                : dailySolved
                  ? 'Replay Daily Deal'
                  : 'Play Daily Deal'}
            </button>
          </div>
        </section>

        <section className="hs-sol-setup-card" aria-label="Free Play">
          <div className="hs-sol-card-head">
            <div>
              <p className="hs-sol-eyebrow">Custom Sanctuary</p>
              <h3 className="hs-sol-card-title">Free Play</h3>
            </div>
            <span className="hs-sol-badge" data-tone="neutral">
              Solo · Offline
            </span>
          </div>

          <div className="hs-sol-option-rows">
            <div className="hs-sol-option-group">
              <span className="hs-sol-option-label">Draw</span>
              <div className="hs-sol-pill-row">
                {([1, 3] as const).map((count) => (
                  <button
                    key={count}
                    type="button"
                    className="hs-sol-pill-btn"
                    aria-pressed={options.drawCount === count}
                    onClick={() => onChangeOptions({ drawCount: count })}
                  >
                    Draw {count}
                  </button>
                ))}
              </div>
            </div>

            <div className="hs-sol-option-group">
              <span className="hs-sol-option-label">Scoring</span>
              <div className="hs-sol-pill-row">
                {(['standard', 'vegas'] as SolitaireScoringMode[]).map((sm) => (
                  <button
                    key={sm}
                    type="button"
                    className="hs-sol-pill-btn"
                    aria-pressed={options.scoringMode === sm}
                    onClick={() => onChangeOptions({ scoringMode: sm })}
                  >
                    {sm === 'standard' ? 'Standard' : 'Vegas'}
                  </button>
                ))}
              </div>
            </div>

            <div className="hs-sol-option-group">
              <span className="hs-sol-option-label">Shuffle</span>
              <div className="hs-sol-pill-row">
                <button
                  type="button"
                  className="hs-sol-pill-btn"
                  aria-pressed={options.winnable}
                  onClick={() => onChangeOptions({ winnable: true })}
                >
                  Winnable
                </button>
                <button
                  type="button"
                  className="hs-sol-pill-btn"
                  aria-pressed={!options.winnable}
                  onClick={() => onChangeOptions({ winnable: false })}
                >
                  Random
                </button>
              </div>
            </div>
          </div>

          <div className="hs-sol-setup-cta-row">
            <button
              type="button"
              className="hs-sol-btn hs-sol-btn-primary"
              disabled={busy}
              onClick={onStartFreePlay}
            >
              {soloInProgress ? 'New / Resume Free Play' : 'Deal Free Play'}
            </button>
          </div>
        </section>
      </div>

      <section className="hs-sol-stats-strip" aria-label="Personal Bests">
        <div className="hs-sol-stat-cell">
          <span className="hs-sol-stat-label">Wins</span>
          <strong className="hs-sol-stat-value">{stats.wins}</strong>
        </div>
        <div className="hs-sol-stat-cell">
          <span className="hs-sol-stat-label">Best Time</span>
          <strong className="hs-sol-stat-value">{formatMMSS(stats.bestTimeMs)}</strong>
        </div>
        <div className="hs-sol-stat-cell">
          <span className="hs-sol-stat-label">Fewest Moves</span>
          <strong className="hs-sol-stat-value">{stats.fewestMoves ?? '—'}</strong>
        </div>
        <div className="hs-sol-stat-cell">
          <span className="hs-sol-stat-label">High Score</span>
          <strong className="hs-sol-stat-value">{stats.highScore}</strong>
        </div>
        <div className="hs-sol-stat-cell">
          <span className="hs-sol-stat-label">Streak</span>
          <strong className="hs-sol-stat-value">{stats.dailyStreak}d</strong>
        </div>
      </section>

      <HowToPlayDrawer open={helpOpen} content={howToPlay} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
