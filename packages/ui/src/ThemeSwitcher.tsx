import { MODE_OPTIONS, type ThemeMode, type ThemeName } from './theme';

export interface ThemeSwitcherProps {
  readonly theme?: ThemeName;
  readonly mode: ThemeMode;
  readonly onThemeChange?: (theme: ThemeName) => void;
  readonly onModeChange: (mode: ThemeMode) => void;
}

const MODE_SUBTITLES: Readonly<Record<ThemeMode, string>> = {
  light: 'Warm paper & terracotta',
  dark: 'Deep stone & warm amber',
};

export function ThemeSwitcher({ mode, onModeChange }: ThemeSwitcherProps) {
  return (
    <div className="hs-theme-switcher" aria-label="Color mode controls">
      <div className="hs-theme-preview-grid" role="group" aria-label="Color mode">
        {MODE_OPTIONS.map((option) => {
          const isSelected = mode === option.id;
          return (
            <button
              key={option.id}
              type="button"
              className="hs-theme-preview-card"
              aria-pressed={isSelected}
              onClick={() => onModeChange(option.id)}
            >
              <span
                className="hs-theme-preview-canvas"
                data-preview-theme="warm-hearthside"
                data-preview-mode={option.id}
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
                  {MODE_SUBTITLES[option.id]}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
