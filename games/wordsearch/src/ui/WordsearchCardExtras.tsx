import type { GameCardExtrasProps } from '@hearthside/game-core';
import { useId, useState } from 'react';
import { WORDSEARCH_THEMES } from '../engine/daily';

export function WordsearchCardExtras({ onLaunchMode }: GameCardExtrasProps) {
  const selectId = useId();
  const [selectedTheme, setSelectedTheme] = useState<string>('animals');

  return (
    <div className="hs-ws-card-extras">
      <label className="hs-ws-card-theme-label" htmlFor={selectId}>
        Theme Pack
      </label>
      <div className="hs-ws-card-theme-row">
        <select
          id={selectId}
          aria-label="Word Search theme"
          className="hs-select hs-ws-card-theme-select"
          value={selectedTheme}
          onChange={(event) => setSelectedTheme(event.target.value)}
        >
          {WORDSEARCH_THEMES.map((theme) => (
            <option key={theme.id} value={theme.id}>
              {theme.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="hs-btn hs-btn-secondary hs-ws-card-theme-btn"
          onClick={() => onLaunchMode(`easy:${selectedTheme}`)}
        >
          Play Theme
        </button>
      </div>
    </div>
  );
}
