import { useEffect, type CSSProperties } from 'react';
import { getCharacterById } from './characters';
import type { BanterMessage } from './types';

export interface BanterBubbleProps {
  readonly message: BanterMessage | null;
  readonly enabled?: boolean;
  readonly captionsEnabled?: boolean;
  readonly isVoicePlaying?: boolean;
  readonly durationMs?: number;
  readonly placement?: 'bottom' | 'left' | 'right';
  readonly tail?: 'top' | 'left' | 'right' | 'none';
  readonly overlay?: boolean;
  readonly style?: CSSProperties;
  readonly onDismiss?: (messageId: string) => void;
  readonly className?: string;
}

export const DEFAULT_BANTER_DURATION_MS = 4200;

export function BanterBubble({
  message,
  enabled = true,
  captionsEnabled = true,
  isVoicePlaying = false,
  durationMs,
  placement = 'bottom',
  tail = 'none',
  overlay = false,
  style,
  onDismiss,
  className,
}: BanterBubbleProps) {
  const effectiveDuration = durationMs ?? message?.durationMs ?? DEFAULT_BANTER_DURATION_MS;

  useEffect(() => {
    if (
      !enabled ||
      !captionsEnabled ||
      !message ||
      !onDismiss ||
      isVoicePlaying ||
      effectiveDuration <= 0
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      onDismiss(message.id);
    }, effectiveDuration);
    return () => window.clearTimeout(timer);
  }, [enabled, captionsEnabled, message, effectiveDuration, isVoicePlaying, onDismiss]);

  if (!enabled || !captionsEnabled || !message || message.line.trim().length === 0) {
    return null;
  }

  const speaker = message.speakerName ?? getCharacterById(message.characterId)?.name;
  const classes = [
    'hs-ct-banter',
    overlay ? 'hs-ct-banter-overlay' : `hs-ct-banter-${placement}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      style={style}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-banter-id={message.id}
      data-expression={message.expression}
      data-tier={message.tier ?? 'family'}
      data-tail={tail}
    >
      <div className="hs-ct-banter-header">
        {speaker ? <span className="hs-ct-banter-speaker">{speaker}</span> : null}
        {isVoicePlaying ? (
          <span className="hs-ct-audio-wave" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        ) : null}
      </div>
      <p className="hs-ct-banter-text">{message.line}</p>
    </div>
  );
}
