import { Avatar } from '@hearthside/ui';
import { EXPRESSION_FRAME_INDEX, getCharacterById } from './characters';
import type { SeatDisplayInfo } from './types';

export interface CharacterPortraitProps {
  readonly seat: SeatDisplayInfo;
  readonly size?: 'sm' | 'md';
  readonly isSpeaking?: boolean;
  readonly className?: string;
}

function safeAvatarSrc(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  if (url.startsWith('https://')) return url;
  return null;
}

const DIFFICULTY_LABELS: Readonly<Record<string, string>> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

export function CharacterPortrait({
  seat,
  size = 'md',
  isSpeaking = false,
  className,
}: CharacterPortraitProps) {
  const expression = seat.expression ?? (seat.isActiveTurn ? 'thinking' : 'idle');
  const frameIndex = EXPRESSION_FRAME_INDEX[expression];
  const bgPosX = `${frameIndex * 25}%`;

  const cpuMeta =
    seat.kind === 'cpu' && seat.characterId ? getCharacterById(seat.characterId) : null;
  const displayName = seat.displayName || cpuMeta?.name || 'Player';
  const diffLabel = seat.difficulty ? DIFFICULTY_LABELS[seat.difficulty] : undefined;
  const subtitle =
    seat.kind === 'cpu'
      ? [cpuMeta?.playstyleLabel, diffLabel].filter(Boolean).join(' · ')
      : seat.statusLabel;

  const classes = [
    'hs-ct-seat',
    `hs-ct-seat-${size}`,
    seat.isActiveTurn && 'hs-ct-seat-active',
    isSpeaking && 'hs-ct-seat-speaking',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      data-seat-index={seat.seatIndex}
      data-seat-kind={seat.kind}
      data-active-turn={seat.isActiveTurn ? 'true' : undefined}
      data-speaking={isSpeaking ? 'true' : undefined}
      aria-label={`${displayName}, ${seat.cardCount} ${seat.cardCount === 1 ? 'card' : 'cards'}${seat.isActiveTurn ? ', active turn' : ''}${isSpeaking ? ', speaking' : ''}`}
    >
      <div className="hs-ct-portrait-wrap">
        {seat.kind === 'cpu' && cpuMeta ? (
          <div
            className="hs-ct-sprite-frame"
            role="img"
            aria-label={`${cpuMeta.name} (${expression})`}
            data-character-id={cpuMeta.id}
            data-expression={expression}
            data-frame-index={frameIndex}
            style={{
              backgroundImage: `url(${cpuMeta.spriteUrl})`,
              backgroundPosition: `${bgPosX} 100%`,
            }}
          />
        ) : safeAvatarSrc(seat.avatarUrl) ? (
          <img
            src={safeAvatarSrc(seat.avatarUrl)!}
            alt={displayName}
            className="hs-ct-human-avatar-img"
            width={48}
            height={48}
          />
        ) : (
          <Avatar
            src={safeAvatarSrc(seat.avatarUrl) ?? undefined}
            name={displayName}
            accentColor={seat.accentColor ?? 'cobalt'}
            size={size === 'sm' ? 'sm' : 'md'}
          />
        )}
      </div>

      <div className="hs-ct-seat-meta">
        <span className="hs-ct-seat-name">{displayName}</span>
        {seat.kind === 'human' && seat.connected === false ? (
          <span className="hs-ct-reconnecting-badge" data-reconnecting="true" role="status">
            Reconnecting…
          </span>
        ) : subtitle ? (
          <span className="hs-ct-seat-badge">{subtitle}</span>
        ) : null}
      </div>
    </div>
  );
}
