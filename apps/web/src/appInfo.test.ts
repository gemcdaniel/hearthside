import { describe, expect, it } from 'vitest';
import { getAppInfo, getAppTitle, getAppVersion } from './appInfo';

describe('web shell appInfo', () => {
  it('uses centralized Hearthside title and v2.1.0 version', () => {
    expect(getAppTitle()).toBe('Hearthside');
    expect(getAppVersion()).toBe('2.1.0');
    expect(getAppInfo()).toEqual({
      title: 'Hearthside',
      version: '2.1.0',
      themeName: 'clean-minimal',
      themeMode: 'light',
    });
  });
});
