import { describe, expect, it } from 'vitest';
import { getAppInfo, getAppTitle, getAppVersion } from './appInfo';

describe('web shell appInfo', () => {
  it('uses centralized Hearthside title and v3.1.0 version', () => {
    expect(getAppTitle()).toBe('Hearthside');
    expect(getAppVersion()).toBe('3.1.0');
    expect(getAppInfo()).toEqual({
      title: 'Hearthside',
      version: '3.1.0',
      themeName: 'warm-hearthside',
      themeMode: 'light',
    });
  });
});
