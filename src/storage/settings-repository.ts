import { DEFAULT_APP_SETTINGS, type AppSettings } from '@/types';
import {
  getNexoraDatabase,
  STORE_SETTINGS,
  type NexoraDatabase
} from './indexeddb';

const SETTINGS_RECORD_KEY = 'app_settings';
const CHROME_SETTINGS_KEY = 'nexora_app_settings';

function hasChromeStorageLocal(): boolean {
  return (
    typeof globalThis.chrome !== 'undefined' &&
    Boolean(globalThis.chrome.storage?.local)
  );
}

function sanitizeSettings(raw: Partial<AppSettings> | undefined): AppSettings {
  return {
    ...DEFAULT_APP_SETTINGS,
    ...(raw ?? {})
  };
}

/**
 * Loads AppSettings from IndexedDB `settings` store (falling back to chrome.storage.local if present),
 * merged cleanly with DEFAULT_APP_SETTINGS.
 */
export async function getAppSettings(
  db: NexoraDatabase = getNexoraDatabase()
): Promise<AppSettings> {
  const stored = await db.get(STORE_SETTINGS, SETTINGS_RECORD_KEY);
  if (stored && stored.value && typeof stored.value === 'object') {
    return sanitizeSettings(stored.value as Partial<AppSettings>);
  }

  if (hasChromeStorageLocal()) {
    try {
      const result = await globalThis.chrome.storage.local.get(CHROME_SETTINGS_KEY);
      const fromChrome = result[CHROME_SETTINGS_KEY] as
        | Partial<AppSettings>
        | undefined;
      if (fromChrome && typeof fromChrome === 'object') {
        const merged = sanitizeSettings(fromChrome);
        await db.put(STORE_SETTINGS, {
          key: SETTINGS_RECORD_KEY,
          value: merged,
          updatedAt: Date.now()
        });
        return merged;
      }
    } catch {
      // Ignore chrome.storage.local errors in restricted test contexts
    }
  }

  return { ...DEFAULT_APP_SETTINGS };
}

/**
 * Saves full AppSettings to IndexedDB `settings` store (and mirrors small settings object to chrome.storage.local).
 */
export async function saveAppSettings(
  settings: AppSettings,
  db: NexoraDatabase = getNexoraDatabase()
): Promise<AppSettings> {
  const sanitized = sanitizeSettings(settings);
  await db.put(STORE_SETTINGS, {
    key: SETTINGS_RECORD_KEY,
    value: sanitized,
    updatedAt: Date.now()
  });

  if (hasChromeStorageLocal()) {
    try {
      await globalThis.chrome.storage.local.set({
        [CHROME_SETTINGS_KEY]: sanitized
      });
    } catch {
      // Ignore if chrome.storage.local is mocked/unavailable
    }
  }

  return sanitized;
}

/**
 * Applies a partial update to AppSettings and persists the merged result.
 */
export async function updateAppSettings(
  patch: Partial<AppSettings>,
  db: NexoraDatabase = getNexoraDatabase()
): Promise<AppSettings> {
  const current = await getAppSettings(db);
  return saveAppSettings({ ...current, ...patch }, db);
}

/**
 * Resets AppSettings back to DEFAULT_APP_SETTINGS.
 */
export async function resetAppSettings(
  db: NexoraDatabase = getNexoraDatabase()
): Promise<AppSettings> {
  return saveAppSettings({ ...DEFAULT_APP_SETTINGS }, db);
}
