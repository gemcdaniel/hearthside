import { useFocusTrap } from '@hearthside/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CPU_CHARACTERS, EXPRESSION_FRAME_INDEX } from './characters';
import type { CpuDifficulty, OpponentSlotSelection, TableSetupConfig } from './types';

export interface SavedMatchBannerInfo {
  readonly modeLabel: string;
  readonly progressLabel?: string;
  readonly onResume: () => void;
  readonly onDiscard: () => void;
}

export interface TableSetupProps {
  readonly title: string;
  readonly minOpponents?: number;
  readonly maxOpponents?: number;
  readonly defaultOpponentCount?: number;
  readonly defaultDifficulty?: CpuDifficulty;
  readonly initialOpponents?: readonly OpponentSlotSelection[];
  readonly resetKey?: number;
  readonly rulesSlot?: ReactNode;
  readonly savedMatch?: SavedMatchBannerInfo | null;
  readonly onResetDefaults?: () => void;
  readonly asModal?: boolean;
  readonly confirmLabel?: string;
  readonly onStart: (config: TableSetupConfig) => void;
  readonly onCancel?: () => void;
}

const DIFFICULTIES: readonly { readonly id: CpuDifficulty; readonly label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
];

export function TableSetup({
  title,
  minOpponents = 1,
  maxOpponents = 3,
  defaultOpponentCount = 3,
  defaultDifficulty = 'medium',
  initialOpponents,
  resetKey = 0,
  rulesSlot,
  savedMatch,
  onResetDefaults,
  asModal = false,
  confirmLabel = 'Start Game',
  onStart,
  onCancel,
}: TableSetupProps) {
  const clampedDefault = Math.max(minOpponents, Math.min(maxOpponents, defaultOpponentCount));
  const [opponentCount, setOpponentCount] = useState(clampedDefault);
  const [difficulty, setDifficulty] = useState<CpuDifficulty>(defaultDifficulty);
  const [opponents, setOpponents] = useState<OpponentSlotSelection[]>(() =>
    Array.from({ length: maxOpponents }, (_, idx) => initialOpponents?.[idx] ?? 'random'),
  );
  const [activeSlot, setActiveSlot] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (resetKey === 0) {
      return;
    }
    setOpponentCount(clampedDefault);
    setDifficulty(defaultDifficulty);
    setOpponents(
      Array.from({ length: maxOpponents }, (_, idx) => initialOpponents?.[idx] ?? 'random'),
    );
    setActiveSlot(0);
  }, [resetKey, clampedDefault, defaultDifficulty, maxOpponents, initialOpponents]);

  useFocusTrap(dialogRef, { active: asModal, onEscape: onCancel });

  const countOptions: number[] = [];
  for (let n = minOpponents; n <= maxOpponents; n += 1) {
    countOptions.push(n);
  }

  function handleSelectCount(count: number) {
    setOpponentCount(count);
    if (activeSlot >= count) {
      setActiveSlot(Math.max(0, count - 1));
    }
  }

  function handlePickCharacter(choice: OpponentSlotSelection) {
    setOpponents((prev) => prev.map((curr, idx) => (idx === activeSlot ? choice : curr)));
  }

  function handleStart() {
    onStart({
      opponentCount,
      difficulty,
      opponents: opponents.slice(0, opponentCount),
    });
  }

  const content = (
    <div
      ref={dialogRef}
      className="hs-ct-setup-card"
      role={asModal ? 'dialog' : 'region'}
      aria-modal={asModal ? 'true' : undefined}
      aria-label={title}
    >
      <div className="hs-ct-setup-header">
        <h2 className="hs-ct-setup-title">{title}</h2>
        {onCancel ? (
          <button type="button" className="hs-ct-setup-close" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>

      {savedMatch ? (
        <div
          className="hs-ct-resume-banner"
          role="region"
          aria-label="In-progress match"
          data-testid="setup-resume-banner"
        >
          <div className="hs-ct-resume-meta">
            <strong className="hs-ct-resume-title">In-Progress Match</strong>
            <span className="hs-ct-resume-desc">
              {savedMatch.modeLabel}
              {savedMatch.progressLabel ? ` · ${savedMatch.progressLabel}` : ''}
            </span>
          </div>
          <div className="hs-ct-resume-actions">
            <button
              type="button"
              className="hs-ct-pill-btn hs-ct-resume-discard"
              onClick={savedMatch.onDiscard}
            >
              Discard
            </button>
            <button
              type="button"
              className="hs-ct-start-btn hs-ct-resume-cta"
              onClick={savedMatch.onResume}
            >
              Resume Match
            </button>
          </div>
        </div>
      ) : null}

      <div className={countOptions.length > 1 ? 'hs-ct-setup-top-row' : undefined}>
        {countOptions.length > 1 ? (
          <div className="hs-ct-setup-group">
            <span className="hs-ct-setup-label">Opponents</span>
            <div className="hs-ct-setup-pills" role="group" aria-label="Opponent count">
              {countOptions.map((n) => (
                <button
                  key={n}
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={opponentCount === n}
                  onClick={() => handleSelectCount(n)}
                >
                  {n === 0 ? 'Solo (1P)' : `${n} CPU (${n + 1}P)`}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="hs-ct-setup-group">
          <span className="hs-ct-setup-label">Difficulty</span>
          <div className="hs-ct-setup-pills" role="group" aria-label="CPU difficulty">
            {DIFFICULTIES.map((diff) => (
              <button
                key={diff.id}
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={difficulty === diff.id}
                onClick={() => setDifficulty(diff.id)}
              >
                {diff.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {opponentCount > 0 ? (
        <div className="hs-ct-setup-group">
          <div className="hs-ct-setup-slots-row">
            <span className="hs-ct-setup-label">Choose Cast</span>
            <button
              type="button"
              className="hs-ct-link-btn"
              onClick={() => setOpponents(Array.from({ length: maxOpponents }, () => 'random'))}
            >
              Randomize All
            </button>
          </div>

          <div className="hs-ct-setup-pills" role="tablist" aria-label="Opponent seat">
            {Array.from({ length: opponentCount }, (_, idx) => {
              const pick = opponents[idx] ?? 'random';
              const pickLabel =
                pick === 'random'
                  ? 'Random'
                  : (CPU_CHARACTERS.find((c) => c.id === pick)?.name ?? 'Random');
              return (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  className="hs-ct-pill-btn"
                  aria-selected={activeSlot === idx}
                  onClick={() => setActiveSlot(idx)}
                >
                  Seat {idx + 1}: {pickLabel}
                </button>
              );
            })}
          </div>

          <div
            className="hs-ct-cast-grid"
            role="group"
            aria-label={`Seat ${activeSlot + 1} character`}
          >
            <button
              type="button"
              className="hs-ct-cast-option"
              aria-pressed={(opponents[activeSlot] ?? 'random') === 'random'}
              onClick={() => handlePickCharacter('random')}
            >
              <span className="hs-ct-cast-random-badge" aria-hidden="true">
                ?
              </span>
              <span className="hs-ct-cast-name">Random</span>
              <span className="hs-ct-cast-style">Surprise opponent</span>
            </button>

            {CPU_CHARACTERS.map((char) => {
              const selected = (opponents[activeSlot] ?? 'random') === char.id;
              return (
                <button
                  key={char.id}
                  type="button"
                  className="hs-ct-cast-option"
                  aria-pressed={selected}
                  onClick={() => handlePickCharacter(char.id)}
                >
                  <span
                    className="hs-ct-cast-thumb"
                    aria-hidden="true"
                    style={{
                      backgroundImage: `url(${char.spriteUrl})`,
                      backgroundPosition: `${EXPRESSION_FRAME_INDEX.idle * 25}% 100%`,
                    }}
                  />
                  <span className="hs-ct-cast-name">{char.name}</span>
                  <span className="hs-ct-cast-style">{char.playstyleLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {rulesSlot ? <div className="hs-ct-setup-rules">{rulesSlot}</div> : null}

      <div className="hs-ct-setup-actions">
        {onResetDefaults ? (
          <button type="button" className="hs-ct-link-btn" onClick={onResetDefaults}>
            Reset to Defaults
          </button>
        ) : null}
        <button type="button" className="hs-ct-start-btn" onClick={handleStart}>
          {confirmLabel}
        </button>
      </div>
    </div>
  );

  if (asModal) {
    return <div className="hs-ct-setup-backdrop">{content}</div>;
  }
  return content;
}
