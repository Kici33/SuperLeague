import type { AppSettings } from './types';

export const SETTINGS_KEY = 'superleague_settings';

const DEFAULT_SETTINGS: AppSettings = {
  discordWebhookUrl: '',
  refreshInterval: 6,
  autoConnect: true,
  showNotifications: true,
  releaseChannel: 'stable',
  theme: 'dark',
  activeAccountId: null,
};

export function readSettings(): AppSettings {
  try {
    const value = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<AppSettings> | null;
    if (!value) return DEFAULT_SETTINGS;
    return {
      ...DEFAULT_SETTINGS,
      ...value,
      autoConnect: value.autoConnect !== false,
      refreshInterval: Number.isFinite(value.refreshInterval)
        ? Math.min(60, Math.max(2, value.refreshInterval!))
        : DEFAULT_SETTINGS.refreshInterval,
      releaseChannel: value.releaseChannel === 'beta' ? 'beta' : 'stable',
      discordWebhookUrl: typeof value.discordWebhookUrl === 'string' ? value.discordWebhookUrl : '',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
