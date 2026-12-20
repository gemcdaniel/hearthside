import { useEffect } from 'react';
import type { BanterMessage } from './types';

export interface BanterBubbleProps {
  readonly message: BanterMessage | null;
  readonly enabled?: boolean;
  readonly durationMs?: number;
  readonly placement?: 'bottom' | 'left' | 'right';
  readonly onDismiss?: (messageId: string) => void;
  readonly className?: string;
}

export const DEFAULT_BANTER_DURATION_MS = 4200;

export function BanterBubble({
  message,
  enabled = true,
  durationMs = DEFAULT_BANTER_DURATION_MS,
  placement = 'bottom',
  onDismiss,
  className,
}: BanterBubbleProps) {
  useEffect(() => {
    if (!enabled || !message || !onDismiss || durationMs <= 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      onDismiss(message.id);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [enabled, message, durationMs, onDismiss]);

  if (!enabled || !message || message.line.trim().length === 0) {
    return null;
  }

  const classes = ['hs-ct-banter', `hs-ct-banter-${placement}`, className]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-banter-id={message.id}
      data-expression={message.expression}
    >
      <p className="hs-ct-banter-text">{message.line}</p>
    </div>
  );
}
