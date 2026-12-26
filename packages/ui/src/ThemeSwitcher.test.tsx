import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeSwitcher } from './ThemeSwitcher';

describe('ThemeSwitcher', () => {
  it('renders Warm Hearthside Light and Dark preview cards and invokes onModeChange', () => {
    const onModeChange = vi.fn();

    render(<ThemeSwitcher mode="light" onModeChange={onModeChange} />);

    expect(screen.queryByRole('button', { name: 'Clean Minimal' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(onModeChange).toHaveBeenCalledWith('dark');

    expect(
      document.querySelector('[data-preview-theme="warm-hearthside"][data-preview-mode="light"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('[data-preview-theme="warm-hearthside"][data-preview-mode="dark"]'),
    ).not.toBeNull();
  });
});
