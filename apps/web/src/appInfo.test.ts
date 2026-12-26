import { describe, expect, it } from 'vitest';
import { getAppInfo, getAppTitle, getAppVersion } from './appInfo';

describe('web shell appInfo', () => {
  it('uses centralized Hearthside title and v2.2.0 version', () => {
    expect(getAppTitle()).toBe('Hearthside');
    expect(getAppVersion()).toBe('2.2.0');
    expect(getAppInfo()).toEqual({
      title: 'Hearthside',
      version: '2.2.0',
      themeName: 'warm-hearthside',
      themeMode: 'light',
    });
  });
});
