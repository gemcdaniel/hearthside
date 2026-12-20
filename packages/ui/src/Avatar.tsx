import { useEffect, useState, type ReactNode } from 'react';

export interface AvatarProps {
  readonly src?: string;
  readonly name?: string;
  readonly accentColor?: string;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly kind?: 'portrait' | 'glyph';
  readonly children?: ReactNode;
}

export function getAvatarInitials(name?: string): string {
  const cleaned = (name ?? '').trim();
  if (!cleaned) {
    return '?';
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = parts[0]?.[0] ?? '';
    const second = parts[1]?.[0] ?? '';
    return `${first}${second}`.toUpperCase() || '?';
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function Avatar({
  src,
  name,
  accentColor = 'terracotta',
  size = 'md',
  kind = 'portrait',
  children,
}: AvatarProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const showImage = Boolean(src) && !imgError;

  return (
    <span
      className="hs-avatar"
      data-kind={showImage ? 'portrait' : children ? kind : 'initials'}
      data-accent={accentColor}
      data-size={size}
      aria-hidden="true"
    >
      {showImage ? (
        <img
          src={src}
          alt=""
          className="hs-avatar-img"
          decoding="async"
          onError={() => setImgError(true)}
        />
      ) : children ? (
        children
      ) : (
        <span className="hs-avatar-initials">{getAvatarInitials(name)}</span>
      )}
    </span>
  );
}
