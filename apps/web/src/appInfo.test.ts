import { describe, expect, it } from 'vitest';
import { getAppInfo, getAppTitle, getAppVersion } from './appInfo';

describe('web shell appInfo', () => {
  it('uses centralized Hearthside title and v3.3.2 version', () => {
    expect(getAppTitle()).toBe('Hearthside');
    expect(getAppVersion()).toBe('3.3.2');
    expect(getAppInfo()).toEqual({
      title: 'Hearthside',
      version: '3.3.2',
      themeName: 'warm-hearthside',
      themeMode: 'light',
    });
  });
});
