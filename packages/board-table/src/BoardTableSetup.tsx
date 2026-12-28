import {
  HowToPlayDrawer,
  TableSetup,
  type CpuDifficulty,
  type HowToPlayContent,
  type OpponentSlotSelection,
  type TableSetupConfig,
} from '@hearthside/card-table';
import { useState, type ReactNode } from 'react';
import './board-table.css';

export interface BoardTableSetupProps {
  readonly testId: string;
  readonly title: string;
  readonly defaultDifficulty: CpuDifficulty;
  readonly initialOpponents: readonly OpponentSlotSelection[];
  readonly resetKey?: number;
  readonly onResetDefaults?: () => void;
  readonly rulesSlot?: ReactNode;
  readonly howToPlay?: HowToPlayContent;
  readonly errorMsg?: string | null;
  readonly busy?: boolean;
  readonly isGuest?: boolean;
  readonly confirmLabel?: string;
  readonly onExit: () => void;
  readonly onStartSolo: (config: TableSetupConfig) => void;
  readonly onOpenOnline?: () => void;
}

export function BoardTableSetup({
  testId,
  title,
  defaultDifficulty,
  initialOpponents,
  resetKey,
  onResetDefaults,
  rulesSlot,
  howToPlay,
  errorMsg,
  busy = false,
  isGuest = false,
  confirmLabel = 'Start Game',
  onExit,
  onStartSolo,
  onOpenOnline,
}: BoardTableSetupProps) {
  const [howToOpen, setHowToOpen] = useState(false);

  return (
    <div className="hs-bt-setup-screen" data-testid={testId}>
      <div className="hs-bt-setup-topbar">
        <button type="button" className="hs-bt-btn" onClick={onExit}>
          ← Play
        </button>
        <h2 className="hs-bt-setup-title">{title} Setup</h2>
        {howToPlay ? (
          <button
            type="button"
            className="hs-bt-btn"
            aria-label="How to play"
            onClick={() => setHowToOpen(true)}
          >
            ?
          </button>
        ) : (
          <span />
        )}
      </div>

      {errorMsg ? (
        <p className="hs-bt-error" role="alert">
          {errorMsg}
        </p>
      ) : null}

      <TableSetup
        title={title}
        minOpponents={1}
        maxOpponents={1}
        defaultOpponentCount={1}
        defaultDifficulty={defaultDifficulty}
        initialOpponents={initialOpponents}
        resetKey={resetKey}
        onResetDefaults={onResetDefaults}
        rulesSlot={rulesSlot}
        confirmLabel={busy ? 'Starting…' : confirmLabel}
        onStart={onStartSolo}
      />

      {!isGuest && onOpenOnline ? (
        <div className="hs-bt-online-bar">
          <span className="hs-bt-online-label">Play Online with Family</span>
          <button type="button" className="hs-bt-btn hs-bt-btn-primary" onClick={onOpenOnline}>
            Host / Join Table
          </button>
        </div>
      ) : null}

      {howToPlay ? (
        <HowToPlayDrawer open={howToOpen} content={howToPlay} onClose={() => setHowToOpen(false)} />
      ) : null}
    </div>
  );
}
