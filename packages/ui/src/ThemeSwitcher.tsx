import { MODE_OPTIONS, THEME_OPTIONS, type ThemeMode, type ThemeName } from './theme';

export interface ThemeSwitcherProps {
  readonly theme: ThemeName;
  readonly mode: ThemeMode;
  readonly onThemeChange: (theme: ThemeName) => void;
  readonly onModeChange: (mode: ThemeMode) => void;
}

const THEME_SUBTITLES: Readonly<Record<ThemeName, string>> = {
  'clean-minimal': 'Crisp Swiss studio',
  'warm-hearthside': 'Warm paper & terracotta',
};

export function ThemeSwitcher({ theme, mode, onThemeChange, onModeChange }: ThemeSwitcherProps) {
  return (
    <div className="hs-theme-switcher" aria-label="Theme and color mode controls">
      <div className="hs-theme-preview-grid" role="group" aria-label="Theme">
        {THEME_OPTIONS.map((option) => {
          const isSelected = theme === option.id;
          return (
            <button
              key={option.id}
              type="button"
              className="hs-theme-preview-card"
              aria-label={option.label}
              aria-pressed={isSelected}
              onClick={() => onThemeChange(option.id)}
            >
              <span
                className="hs-theme-preview-canvas"
                data-preview-theme={option.id}
                data-preview-mode={mode}
                aria-hidden="true"
              >
                <span className="hs-theme-preview-swatches">
                  <span className="hs-theme-swatch hs-theme-swatch-surface" />
                  <span className="hs-theme-swatch hs-theme-swatch-accent" />
                  <span className="hs-theme-swatch hs-theme-swatch-text" />
                </span>
                <span className="hs-theme-preview-grid-mini">
                  <span className="hs-theme-preview-cell" />
                  <span className="hs-theme-preview-cell hs-theme-preview-cell-accent" />
                  <span className="hs-theme-preview-cell" />
                  <span className="hs-theme-preview-cell" />
                  <span className="hs-theme-preview-cell" />
                  <span className="hs-theme-preview-cell" />
                  <span className="hs-theme-preview-cell" />
                  <span className="hs-theme-preview-cell" />
                  <span className="hs-theme-preview-cell" />
                </span>
              </span>
              <span className="hs-theme-preview-meta">
                <span className="hs-theme-preview-title">{option.label}</span>
                <span className="hs-theme-preview-subtitle" aria-hidden="true">
                  {THEME_SUBTITLES[option.id]}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="hs-switcher-group" role="group" aria-label="Color mode">
        {MODE_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            className="hs-switcher-btn"
            aria-pressed={mode === option.id}
            onClick={() => onModeChange(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
