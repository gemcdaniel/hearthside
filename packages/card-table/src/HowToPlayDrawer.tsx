import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';

export interface HowToPlaySection {
  readonly heading: string;
  readonly bullets: readonly string[];
}

export interface HowToPlayContent {
  readonly title: string;
  readonly summary: string;
  readonly sections: readonly HowToPlaySection[];
  readonly activeHouseRules?: readonly string[];
}

export interface HowToPlayDrawerProps {
  readonly open: boolean;
  readonly content: HowToPlayContent;
  readonly onClose: () => void;
}

export function HowToPlayDrawer({ open, content, onClose }: HowToPlayDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(drawerRef, { active: open, onEscape: onClose });

  if (!open) {
    return null;
  }

  return (
    <div
      className="hs-ct-drawer-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={drawerRef}
        className="hs-ct-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`How to Play: ${content.title}`}
      >
        <div className="hs-ct-drawer-header">
          <div>
            <h2 className="hs-ct-drawer-title">{content.title}</h2>
            <p className="hs-ct-drawer-summary">{content.summary}</p>
          </div>
          <button
            type="button"
            className="hs-ct-drawer-close"
            aria-label="Close How to Play"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        {content.activeHouseRules && content.activeHouseRules.length > 0 ? (
          <div className="hs-ct-drawer-house-rules" aria-label="Active house rules">
            <h3 className="hs-ct-drawer-section-heading">Active House Rules</h3>
            <div className="hs-ct-rule-chips">
              {content.activeHouseRules.map((rule) => (
                <span key={rule} className="hs-ct-rule-chip">
                  {rule}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        <div className="hs-ct-drawer-body">
          {content.sections.map((sec) => (
            <section key={sec.heading} className="hs-ct-drawer-section">
              <h3 className="hs-ct-drawer-section-heading">{sec.heading}</h3>
              <ul className="hs-ct-drawer-list">
                {sec.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
