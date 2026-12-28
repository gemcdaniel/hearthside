import { act, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it } from 'vitest';
import { useTableAudio } from './useTableAudio';

function Probe({ track }: { readonly track: 'fireside_acoustic' | 'rainy_parlor' }) {
  const audio = useTableAudio({
    sfxEnabled: true,
    sfxVolume: 0.8,
    musicEnabled: false,
    musicVolume: 0.4,
    ambientTrack: track,
    holidayMusicMode: 'off',
  });
  return (
    <div>
      <span data-testid="motif">{audio.activeMotif}</span>
      <button type="button" onClick={() => void audio.unlock()}>
        unlock
      </button>
    </div>
  );
}

describe('useTableAudio StrictMode and reactive motif', () => {
  it('reopens engine cleanly under React StrictMode and updates activeMotif on track change', async () => {
    const { rerender } = render(
      <StrictMode>
        <Probe track="fireside_acoustic" />
      </StrictMode>,
    );
    const firstMotif = screen.getByTestId('motif').textContent;
    expect(firstMotif).toBe('fireside_acoustic');

    await act(async () => {
      screen.getByRole('button', { name: 'unlock' }).click();
    });

    rerender(
      <StrictMode>
        <Probe track="rainy_parlor" />
      </StrictMode>,
    );
    expect(screen.getByTestId('motif').textContent).toBe('rainy_parlor');
  });
});
