import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { BanterBubble, type BanterBubbleProps } from './BanterBubble';

export type BanterPreferredSide = 'auto' | 'below' | 'right' | 'left';

export interface SeatAnchoredBanterProps extends Omit<
  BanterBubbleProps,
  'placement' | 'tail' | 'overlay'
> {
  readonly anchorEl: HTMLElement | null;
  readonly preferredSide?: BanterPreferredSide;
  readonly testId?: string;
}

interface ComputedAnchorLayout {
  readonly wrapperStyle: CSSProperties;
  readonly tail: 'top' | 'left' | 'right' | 'none';
}

const VIEWPORT_PAD_X = 12;
const VIEWPORT_PAD_TOP = 52;
const VIEWPORT_PAD_BOTTOM = 12;
const ANCHOR_GAP = 8;
const MOBILE_BREAKPOINT = 960;
const TAIL_EDGE_INSET = 16;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

export function SeatAnchoredBanter({
  anchorEl,
  message,
  enabled = true,
  captionsEnabled = true,
  preferredSide = 'auto',
  testId,
  className,
  style,
  ...bubbleProps
}: SeatAnchoredBanterProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [layout, setLayout] = useState<ComputedAnchorLayout>({
    tail: 'top',
    wrapperStyle: {
      position: 'fixed',
      zIndex: 60,
      pointerEvents: 'none',
      top: `${VIEWPORT_PAD_TOP}px`,
      left: '50%',
      transform: 'translateX(-50%)',
      maxWidth: 'min(260px, calc(100vw - 24px))',
    },
  });

  const visible = Boolean(enabled && captionsEnabled && message && message.line.trim().length > 0);

  const recompute = useCallback(() => {
    if (!visible || typeof window === 'undefined') {
      return;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isMobile = vw < MOBILE_BREAKPOINT;
    const maxW = Math.min(260, Math.max(120, vw - VIEWPORT_PAD_X * 2));
    const maxWidthCss = 'min(260px, calc(100vw - 24px))';

    const bubbleRect = wrapperRef.current?.getBoundingClientRect();
    const measuredW = bubbleRect && bubbleRect.width > 0 ? Math.min(bubbleRect.width, maxW) : maxW;
    const measuredH = bubbleRect && bubbleRect.height > 0 ? bubbleRect.height : 64;

    if (!anchorEl) {
      const top = clamp(
        VIEWPORT_PAD_TOP + 8,
        VIEWPORT_PAD_TOP,
        vh - VIEWPORT_PAD_BOTTOM - measuredH,
      );
      const left = clamp((vw - measuredW) / 2, VIEWPORT_PAD_X, vw - VIEWPORT_PAD_X - measuredW);
      setLayout({
        tail: 'none',
        wrapperStyle: {
          position: 'fixed',
          zIndex: 60,
          pointerEvents: 'none',
          top: `${Math.round(top)}px`,
          left: `${Math.round(left)}px`,
          maxWidth: maxWidthCss,
        },
      });
      return;
    }

    const rect = anchorEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      const top = clamp(
        VIEWPORT_PAD_TOP + 8,
        VIEWPORT_PAD_TOP,
        vh - VIEWPORT_PAD_BOTTOM - measuredH,
      );
      const left = clamp((vw - measuredW) / 2, VIEWPORT_PAD_X, vw - VIEWPORT_PAD_X - measuredW);
      setLayout({
        tail: 'none',
        wrapperStyle: {
          position: 'fixed',
          zIndex: 60,
          pointerEvents: 'none',
          top: `${Math.round(top)}px`,
          left: `${Math.round(left)}px`,
          maxWidth: maxWidthCss,
        },
      });
      return;
    }

    const anchorCenterX = rect.left + rect.width / 2;
    const anchorCenterY = rect.top + rect.height / 2;
    const spaceRight = vw - VIEWPORT_PAD_X - (rect.right + ANCHOR_GAP);
    const spaceLeft = rect.left - ANCHOR_GAP - VIEWPORT_PAD_X;
    const spaceBelow = vh - VIEWPORT_PAD_BOTTOM - (rect.bottom + ANCHOR_GAP);

    let side: 'below' | 'right' | 'left' = 'below';
    if (preferredSide === 'below') {
      side = 'below';
    } else if (preferredSide === 'right' && spaceRight >= 150) {
      side = 'right';
    } else if (preferredSide === 'left' && spaceLeft >= 150) {
      side = 'left';
    } else if (preferredSide === 'auto') {
      if (!isMobile && spaceRight >= measuredW) {
        side = 'right';
      } else if (!isMobile && spaceLeft >= measuredW) {
        side = 'left';
      } else if (spaceBelow >= measuredH) {
        side = 'below';
      } else if (spaceRight >= spaceLeft && spaceRight >= 140) {
        side = 'right';
      } else if (spaceLeft >= 140) {
        side = 'left';
      } else {
        side = 'below';
      }
    }

    let left: number;
    let top: number;
    let tail: 'top' | 'left' | 'right';
    let tailLeftPx: number | undefined;
    let tailTopPx: number | undefined;

    if (side === 'below') {
      left = clamp(anchorCenterX - measuredW / 2, VIEWPORT_PAD_X, vw - VIEWPORT_PAD_X - measuredW);
      top = clamp(rect.bottom + ANCHOR_GAP, VIEWPORT_PAD_TOP, vh - VIEWPORT_PAD_BOTTOM - measuredH);
      tail = 'top';
      tailLeftPx = Math.round(
        clamp(
          anchorCenterX - left,
          TAIL_EDGE_INSET,
          Math.max(TAIL_EDGE_INSET, measuredW - TAIL_EDGE_INSET),
        ),
      );
    } else if (side === 'right') {
      left = clamp(rect.right + ANCHOR_GAP, VIEWPORT_PAD_X, vw - VIEWPORT_PAD_X - measuredW);
      top = clamp(rect.top, VIEWPORT_PAD_TOP, vh - VIEWPORT_PAD_BOTTOM - measuredH);
      tail = 'left';
      tailTopPx = Math.round(clamp(anchorCenterY - top - 7, 10, Math.max(10, measuredH - 22)));
    } else {
      left = clamp(
        rect.left - ANCHOR_GAP - measuredW,
        VIEWPORT_PAD_X,
        vw - VIEWPORT_PAD_X - measuredW,
      );
      top = clamp(rect.top, VIEWPORT_PAD_TOP, vh - VIEWPORT_PAD_BOTTOM - measuredH);
      tail = 'right';
      tailTopPx = Math.round(clamp(anchorCenterY - top - 7, 10, Math.max(10, measuredH - 22)));
    }

    const wrapperStyle: CSSProperties & Record<string, string | number | undefined> = {
      position: 'fixed',
      zIndex: 60,
      pointerEvents: 'none',
      top: `${Math.round(top)}px`,
      left: `${Math.round(left)}px`,
      width: 'max-content',
      maxWidth: maxWidthCss,
      ...(tailLeftPx !== undefined ? { '--hs-ct-tail-left': `${tailLeftPx}px` } : {}),
      ...(tailTopPx !== undefined ? { '--hs-ct-tail-top': `${tailTopPx}px` } : {}),
    };

    setLayout({ tail, wrapperStyle });
  }, [anchorEl, preferredSide, visible]);

  useLayoutEffect(() => {
    recompute();
    if (!visible || typeof window === 'undefined') {
      return;
    }
    const onResize = () => recompute();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [visible, message?.id, anchorEl, recompute]);

  if (!visible || !message) {
    return null;
  }

  const bubbleClasses = ['hs-ct-anchored-bubble', className].filter(Boolean).join(' ');

  return (
    <div
      ref={wrapperRef}
      className="hs-ct-anchored-banter"
      style={layout.wrapperStyle}
      data-anchor-seat={message.seatIndex}
      data-testid={testId}
    >
      <BanterBubble
        {...bubbleProps}
        message={message}
        enabled={enabled}
        captionsEnabled={captionsEnabled}
        tail={layout.tail}
        style={style}
        className={bubbleClasses}
      />
    </div>
  );
}
