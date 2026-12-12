import React, { useEffect, useState } from 'react';
import { Lock, RotateCcw, ShieldCheck } from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import type { ExportFormat, PaginationMode, ThemeMode } from '@/types';
import type { ExtendedSettings } from '@/ui/types/navigation';
import {
  checkPermissions,
  requestOptionalOriginPermission,
  type PermissionStatusInfo
} from '@/ui/services/bridge';

export interface SettingsViewProps {
  settings: ExtendedSettings;
  activeTabUrl?: string;
  onUpdateSettings: (partial: Partial<ExtendedSettings>) => void;
  onResetSettings: () => void;
}

const EXPORT_FORMATS: ExportFormat[] = ['csv', 'xlsx', 'json', 'tsv', 'txt', 'html', 'xml', 'md'];
const PAGINATION_MODES: PaginationMode[] = [
  'next-button',
  'infinite-scroll',
  'numbered-links',
  'load-more',
  'inner-scroll',
  'url-pattern',
  'none'
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  activeTabUrl,
  onUpdateSettings,
  onResetSettings
}) => {
  const [confirmReset, setConfirmReset] = useState(false);
  const [permInfo, setPermInfo] = useState<PermissionStatusInfo | null>(null);

  useEffect(() => {
    void checkPermissions(activeTabUrl).then(setPermInfo);
  }, [activeTabUrl]);

  const handleRequestAccess = async () => {
    await requestOptionalOriginPermission(activeTabUrl);
    const refreshed = await checkPermissions(activeTabUrl);
    setPermInfo(refreshed);
  };

  return (
    <div className="space-y-3.5">
      <div>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Extension Settings
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Theme, defaults, Advanced Mode, and local privacy controls
        </p>
      </div>

      {/* Appearance */}
      <Card title="Appearance">
        <div className="grid grid-cols-3 gap-1.5">
          {(['light', 'dark', 'system'] as ThemeMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onUpdateSettings({ theme: mode })}
              className={`rounded-lg border px-3 py-2 text-xs font-medium capitalize transition ${
                settings.theme === mode
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                  : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </Card>

      {/* Extraction & Export Defaults */}
      <Card title="Extraction & Export Defaults">
        <div className="space-y-2.5 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                Default Export Format
              </label>
              <select
                value={settings.defaultExportFormat}
                onChange={(e) =>
                  onUpdateSettings({ defaultExportFormat: e.target.value as ExportFormat })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 uppercase dark:border-slate-700 dark:bg-slate-950"
              >
                {EXPORT_FORMATS.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                Default Pagination
              </label>
              <select
                value={settings.defaultPaginationMode}
                onChange={(e) =>
                  onUpdateSettings({ defaultPaginationMode: e.target.value as PaginationMode })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              >
                {PAGINATION_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
              Filename Pattern
            </label>
            <input
              type="text"
              value={settings.filenamePattern}
              onChange={(e) => onUpdateSettings({ filenamePattern: e.target.value })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-medium">Max Pages</label>
              <input
                type="number"
                min={1}
                value={settings.defaultMaxPages}
                onChange={(e) =>
                  onUpdateSettings({ defaultMaxPages: Math.max(1, Number(e.target.value) || 10) })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">Max Records</label>
              <input
                type="number"
                min={1}
                value={settings.defaultMaxRecords}
                onChange={(e) =>
                  onUpdateSettings({
                    defaultMaxRecords: Math.max(1, Number(e.target.value) || 1000)
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">Scroll Delay (ms)</label>
              <input
                type="number"
                min={100}
                step={100}
                value={settings.defaultPageDelayMs}
                onChange={(e) =>
                  onUpdateSettings({
                    defaultPageDelayMs: Math.max(100, Number(e.target.value) || 600)
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">Timeout (ms)</label>
              <input
                type="number"
                min={5000}
                step={1000}
                value={settings.defaultTimeoutMs}
                onChange={(e) =>
                  onUpdateSettings({
                    defaultTimeoutMs: Math.max(5000, Number(e.target.value) || 30000)
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
            <label className="flex cursor-pointer items-center justify-between">
              <span>Auto-detect page data on open</span>
              <input
                type="checkbox"
                checked={settings.autoDetectOnOpen}
                onChange={(e) => onUpdateSettings({ autoDetectOnOpen: e.target.checked })}
                className="h-4 w-4 rounded text-indigo-600"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span>Duplicate detection by default</span>
              <input
                type="checkbox"
                checked={settings.autoDeduplicate}
                onChange={(e) => onUpdateSettings({ autoDeduplicate: e.target.checked })}
                className="h-4 w-4 rounded text-indigo-600"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span>Auto-clean whitespace after extraction</span>
              <input
                type="checkbox"
                checked={settings.autoCleanWhitespace}
                onChange={(e) => onUpdateSettings({ autoCleanWhitespace: e.target.checked })}
                className="h-4 w-4 rounded text-indigo-600"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <div>
                <span className="font-medium">Advanced Mode</span>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Show custom CSS/XPath selectors, filter expressions, and DOM diagnostics
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.advancedMode}
                onChange={(e) => onUpdateSettings({ advancedMode: e.target.checked })}
                className="h-4 w-4 rounded text-indigo-600"
              />
            </label>
          </div>
        </div>
      </Card>

      {/* Permissions & Local Privacy */}
      <Card
        title={
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            <span>Permissions &amp; Local Privacy</span>
          </span>
        }
      >
        <div className="space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={permInfo?.hasActiveTab ? 'emerald' : 'neutral'}>activeTab</Badge>
            <Badge tone={permInfo?.hasScripting ? 'emerald' : 'neutral'}>scripting</Badge>
            <Badge tone={permInfo?.hasDownloads ? 'emerald' : 'neutral'}>downloads</Badge>
            <Badge tone={permInfo?.currentOriginGranted ? 'emerald' : 'amber'}>
              {permInfo?.currentOriginGranted ? 'Site access granted' : 'On-demand tab access'}
            </Badge>
          </div>

          <Button variant="outline" size="xs" onClick={handleRequestAccess}>
            <Lock className="h-3.5 w-3.5" />
            <span>Request Optional Access for Current Site</span>
          </Button>

          <p className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            Crawlora runs 100% locally inside your browser. Page inspection, cleaning, session history, and file exports never transmit extracted webpage content to external servers. Password fields are always skipped automatically.
          </p>
        </div>
      </Card>

      {/* Reset Configuration */}
      <div className="flex items-center justify-end gap-2">
        {confirmReset && (
          <Button variant="ghost" size="xs" onClick={() => setConfirmReset(false)}>
            Cancel
          </Button>
        )}
        <Button
          variant="danger"
          size="sm"
          onClick={() => {
            if (!confirmReset) {
              setConfirmReset(true);
              return;
            }
            setConfirmReset(false);
            onResetSettings();
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{confirmReset ? 'Confirm Reset Configuration' : 'Reset Configuration'}</span>
        </Button>
      </div>
    </div>
  );
};
