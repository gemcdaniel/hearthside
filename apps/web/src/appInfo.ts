import { APP_DISPLAY_NAME, APP_VERSION } from '@hearthside/game-core';
import {
  DEFAULT_THEME_MODE,
  DEFAULT_THEME_NAME,
  type ThemeMode,
  type ThemeName,
} from '@hearthside/ui';

export interface AppInfo {
  readonly title: string;
  readonly version: string;
  readonly themeName: ThemeName;
  readonly themeMode: ThemeMode;
}

export function getAppTitle(): string {
  return APP_DISPLAY_NAME;
}

/**
 * Returns the public base URL for this Hearthside deployment.
 * Prefers server-supplied runtime config (`HEARTHSIDE_PUBLIC_BASE_URL`),
 * then build-time `VITE_APP_PUBLIC_URL`, then `window.location.origin`.
 */
export function getAppPublicUrl(runtimeUrl?: string): string {
  const fromRuntime = runtimeUrl?.trim();
  if (fromRuntime) {
    return fromRuntime.replace(/\/+$/, '');
  }
  const fromEnv = import.meta.env.VITE_APP_PUBLIC_URL;
  if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) {
    return fromEnv.trim().replace(/\/+$/, '');
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

/**
 * Returns the Privacy Policy support contact email, or `null` if unconfigured.
 * Prefers server-supplied runtime config (`HEARTHSIDE_PRIVACY_CONTACT_EMAIL`),
 * then build-time `VITE_PRIVACY_CONTACT_EMAIL`.
 */
export function getPrivacyContactEmail(runtimeEmail?: string): string | null {
  const fromRuntime = runtimeEmail?.trim();
  if (fromRuntime) {
    return fromRuntime;
  }
  const fromEnv = import.meta.env.VITE_PRIVACY_CONTACT_EMAIL;
  if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) {
    return fromEnv.trim();
  }
  return null;
}

export function getAppVersion(): string {
  return APP_VERSION;
}

export function getAppInfo(): AppInfo {
  return {
    title: APP_DISPLAY_NAME,
    version: APP_VERSION,
    themeName: DEFAULT_THEME_NAME,
    themeMode: DEFAULT_THEME_MODE,
  };
}
