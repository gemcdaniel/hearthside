import type { Profile } from '@hearthside/game-core';
import { getAppTitle } from '../appInfo';
import { ProfileAvatar } from './ProfileAvatar';

export type ShellDestination = 'play' | 'leaderboards' | 'family' | 'settings';

export interface ShellNavProps {
  readonly activeDestination: ShellDestination;
  readonly activeProfile: Profile;
  readonly dailyStreak?: number;
  readonly conflictCount?: number;
  readonly onSelectDestination: (destination: ShellDestination) => void;
}

interface NavItemConfig {
  readonly id: ShellDestination;
  readonly label: string;
}

const NAV_ITEMS: readonly NavItemConfig[] = [
  { id: 'play', label: 'Play' },
  { id: 'leaderboards', label: 'Leaderboards' },
  { id: 'family', label: 'Family' },
  { id: 'settings', label: 'Settings' },
];

function renderNavIcon(id: ShellDestination) {
  switch (id) {
    case 'play':
      return (
        <svg viewBox="0 0 24 24" className="hs-nav-icon" aria-hidden="true" focusable="false">
          <rect
            x="3.5"
            y="3.5"
            width="7.5"
            height="7.5"
            rx="1.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <rect
            x="13"
            y="3.5"
            width="7.5"
            height="7.5"
            rx="1.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <rect
            x="3.5"
            y="13"
            width="7.5"
            height="7.5"
            rx="1.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <rect
            x="13"
            y="13"
            width="7.5"
            height="7.5"
            rx="1.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
          />
        </svg>
      );
    case 'leaderboards':
      return (
        <svg viewBox="0 0 24 24" className="hs-nav-icon" aria-hidden="true" focusable="false">
          <path
            d="M7 5h10v4a5 5 0 0 1-10 0V5ZM7 7H4.5a1.5 1.5 0 0 0 0 3H7M17 7h2.5a1.5 1.5 0 0 1 0 3H17M12 14v5M8.5 19h7"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'family':
      return (
        <svg viewBox="0 0 24 24" className="hs-nav-icon" aria-hidden="true" focusable="false">
          <circle cx="9" cy="8.5" r="3" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path
            d="M3.5 19.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <circle cx="16.5" cy="9.5" r="2.25" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M15.5 14.8c2.4.4 4.5 2 4.5 4.7"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'settings':
      return (
        <svg viewBox="0 0 24 24" className="hs-nav-icon" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path
            d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M5.9 5.9l1.6 1.6M16.5 16.5l1.6 1.6M18.1 5.9l-1.6 1.6M7.5 16.5l-1.6 1.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function HearthsideEmblemSvg() {
  return (
    <svg viewBox="0 0 28 28" className="hs-emblem-svg" aria-hidden="true" focusable="false">
      <rect
        x="2"
        y="2"
        width="24"
        height="24"
        rx="6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
      />
      <path
        d="M14 7.5c2.2 2.4 3.5 4.4 3.5 6.6a3.5 3.5 0 1 1-7 0c0-1.4.6-2.8 1.7-4.2.5.9 1.1 1.4 1.8 1.8 0-1.6-.2-2.9 0-4.2Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function ShellNav({
  activeDestination,
  activeProfile,
  dailyStreak = 0,
  conflictCount = 0,
  onSelectDestination,
}: ShellNavProps) {
  const appTitle = getAppTitle();

  return (
    <nav className="hs-nav" aria-label="Primary">
      <div className="hs-nav-brand">
        <button
          type="button"
          className="hs-nav-brand-btn"
          onClick={() => onSelectDestination('play')}
        >
          <HearthsideEmblemSvg />
          <span className="hs-nav-brand-name">{appTitle}</span>
        </button>
      </div>

      <div className="hs-nav-items">
        {NAV_ITEMS.map((item) => {
          const isCurrent = activeDestination === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className="hs-nav-item"
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => onSelectDestination(item.id)}
            >
              {renderNavIcon(item.id)}
              <span className="hs-nav-label">{item.label}</span>
              {item.id === 'settings' && conflictCount > 0 ? (
                <span className="hs-nav-badge" aria-hidden="true">
                  {conflictCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="hs-nav-footer">
        <button
          type="button"
          className="hs-nav-profile-btn"
          onClick={() => onSelectDestination('family')}
          aria-label={`Switch player (${activeProfile.name})`}
        >
          <ProfileAvatar
            avatarId={activeProfile.avatarId}
            accentColor={activeProfile.accentColor}
            size="sm"
          />
          <span className="hs-nav-profile-meta">
            <span className="hs-nav-profile-name">{activeProfile.name}</span>
            <span className="hs-nav-profile-streak">
              {dailyStreak > 0 ? `${dailyStreak} day streak` : 'Switch player'}
            </span>
          </span>
        </button>
      </div>
    </nav>
  );
}
