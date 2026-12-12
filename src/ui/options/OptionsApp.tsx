import React, { useCallback, useEffect, useState } from 'react';
import { Database, Moon, Settings, Sun, Workflow } from 'lucide-react';
import { BrandMark } from '@/ui/components/BrandMark';
import { HoverHelpProvider } from '@/ui/components/HoverHelpProvider';
import type { SessionSummary, WorkflowDefinition } from '@/types';
import {
  DEFAULT_EXTENDED_SETTINGS,
  type ExtendedSettings,
  type StorageStats
} from '@/ui/types/navigation';
import { useTheme } from '@/ui/hooks/useTheme';
import {
  clearAllSessions,
  deleteCustomWorkflow,
  deleteSession,
  getStorageStats,
  listCustomWorkflows,
  listSessions,
  loadSettings,
  openSidePanel,
  resetAllSettings,
  saveCustomWorkflow,
  saveSettings
} from '@/ui/services/bridge';
import { BUILT_IN_WORKFLOWS_CATALOG } from '@/ui/services/workflows-catalog';
import { createEmptyConfig } from '@/ui/utils/page-analysis';
import { SettingsView } from '@/ui/views/SettingsView';
import { WorkflowsView } from '@/ui/views/WorkflowsView';
import { HistoryView } from '@/ui/views/HistoryView';

type OptionsTab = 'settings' | 'workflows' | 'storage';

export const OptionsApp: React.FC = () => {
  const [tab, setTab] = useState<OptionsTab>('settings');
  const [settings, setSettings] = useState<ExtendedSettings>(DEFAULT_EXTENDED_SETTINGS);
  const effectiveTheme = useTheme(settings.theme);

  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [customWorkflows, setCustomWorkflows] = useState<WorkflowDefinition[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStats>({
    sessionCount: 0,
    workflowCount: 0,
    estimatedBytes: 0,
    quotaBytes: 50 * 1024 * 1024
  });

  const refreshData = useCallback(async () => {
    const [sList, stats, cWfs] = await Promise.all([
      listSessions(),
      getStorageStats(),
      listCustomWorkflows()
    ]);
    setSessions(sList);
    setStorageStats(stats);
    setCustomWorkflows(cWfs);
  }, []);

  useEffect(() => {
    void loadSettings().then(setSettings);
    void refreshData();
  }, [refreshData]);

  const launchSessionInSidePanel = async (sessionId: string, view: 'extraction' | 'preview' | 'exports') => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ nexora_pending_session: { sessionId, view } });
    }
    await openSidePanel();
  };

  const launchWorkflowInSidePanel = async (wf: WorkflowDefinition, autoRun: boolean) => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({
        nexora_pending_workflow: { workflowId: wf.id, autoRun }
      });
    }
    await openSidePanel();
  };

  return (
    <HoverHelpProvider>
    <div className="min-h-screen bg-[var(--nx-bg-canvas)] text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <BrandMark size="md" />
            <div>
              <h1 className="text-base font-bold tracking-tight">Crawlora Control Center</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Global preferences, workflow recipes, and local storage management
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = effectiveTheme === 'dark' ? 'light' : 'dark';
              void saveSettings({ theme: next }).then(setSettings);
            }}
            className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Toggle theme"
          >
            {effectiveTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="mx-auto flex max-w-4xl gap-2 px-6 pb-3">
          {(
            [
              ['settings', 'Settings', <Settings className="h-4 w-4" key="s" />],
              ['workflows', 'Workflows & JSON', <Workflow className="h-4 w-4" key="w" />],
              ['storage', 'Storage Management', <Database className="h-4 w-4" key="d" />]
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === id
                  ? 'bg-indigo-600 text-white shadow-sm dark:bg-indigo-500'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900'
              }`}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-6">
        {tab === 'settings' && (
          <SettingsView
            settings={settings}
            onUpdateSettings={(partial) => {
              void saveSettings(partial).then(setSettings);
            }}
            onResetSettings={() => {
              void resetAllSettings().then(setSettings);
            }}
          />
        )}

        {tab === 'workflows' && (
          <WorkflowsView
            currentUrl=""
            builtInWorkflows={BUILT_IN_WORKFLOWS_CATALOG}
            customWorkflows={customWorkflows}
            currentConfig={createEmptyConfig(settings)}
            onRunWorkflow={(wf) => void launchWorkflowInSidePanel(wf, true)}
            onLoadWorkflow={(wf) => void launchWorkflowInSidePanel(wf, false)}
            onSaveCustomWorkflow={(wf) => {
              void saveCustomWorkflow(wf).then(() => refreshData());
            }}
            onDeleteCustomWorkflow={(id) => {
              void deleteCustomWorkflow(id).then(() => refreshData());
            }}
            onImportWorkflowsJson={(list) => {
              void (async () => {
                for (const wf of list) {
                  await saveCustomWorkflow(wf);
                }
                await refreshData();
              })();
            }}
          />
        )}

        {tab === 'storage' && (
          <HistoryView
            sessions={sessions}
            storageStats={storageStats}
            confirmBeforeClear={settings.confirmBeforeClear}
            onReopenSession={(id) => void launchSessionInSidePanel(id, 'extraction')}
            onPreviewSession={(id) => void launchSessionInSidePanel(id, 'preview')}
            onReExportSession={(id) => void launchSessionInSidePanel(id, 'exports')}
            onDuplicateConfig={(id) => void launchSessionInSidePanel(id, 'extraction')}
            onResumeSession={(id) => void launchSessionInSidePanel(id, 'extraction')}
            onDeleteSession={(id) => {
              void deleteSession(id).then(() => refreshData());
            }}
            onClearHistory={() => {
              void clearAllSessions().then(() => refreshData());
            }}
          />
        )}
      </main>
    </div>
    </HoverHelpProvider>
  );
};
