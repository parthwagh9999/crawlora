import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Crosshair,
  Globe,
  Moon,
  PanelRightOpen,
  Search,
  Settings,
  Sun,
  Table2
} from 'lucide-react';
import type { ActiveTabInfo, PageInspectionResult, SessionSummary } from '@/types';
import { DEFAULT_EXTENDED_SETTINGS, type ExtendedSettings } from '@/ui/types/navigation';
import { useTheme } from '@/ui/hooks/useTheme';
import {
  getActiveTab,
  highlightPageElement,
  inspectActivePage,
  listSessions,
  loadSettings,
  openDataViewerWindow,
  openSidePanel,
  saveSettings,
  startElementPicker
} from '@/ui/services/bridge';
import { Badge } from '@/ui/components/Badge';
import { BrandMark } from '@/ui/components/BrandMark';
import { Button } from '@/ui/components/Button';
import { ColorizedTableCell } from '@/ui/components/ColorizedTableCell';
import { HoverHelpProvider } from '@/ui/components/HoverHelpProvider';
import { getColumnTheme, TABLE_ROW_STRIPE_CLASS } from '@/ui/utils/table-theme';

export const PopupApp: React.FC = () => {
  const [settings, setSettings] = useState<ExtendedSettings>(DEFAULT_EXTENDED_SETTINGS);
  const effectiveTheme = useTheme(settings.theme);

  const [activeTab, setActiveTab] = useState<ActiveTabInfo | null>(null);
  const [inspection, setInspection] = useState<PageInspectionResult | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isOpeningViewer, setIsOpeningViewer] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [recentSessions, setRecentSessions] = useState<SessionSummary[]>([]);
  const currentWindowIdRef = useRef<number | undefined>(undefined);
  const currentPopupTabIdRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    let mounted = true;
    if (typeof chrome !== 'undefined' && chrome.windows?.getCurrent) {
      chrome.windows
        .getCurrent()
        .then((win) => {
          if (win?.id !== undefined && win.type === 'normal') {
            currentWindowIdRef.current = win.id;
          }
        })
        .catch(() => {});
    }
    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      chrome.tabs
        .query({ active: true, currentWindow: true })
        .then(([winTab]) => {
          if (winTab) {
            if (currentWindowIdRef.current === undefined) {
              currentWindowIdRef.current = winTab.windowId;
            }
            currentPopupTabIdRef.current = winTab.id;
          }
        })
        .catch(() => {});
    }
    void (async () => {
      const [loadedSettings, tabRes, sessList] = await Promise.all([
        loadSettings(),
        getActiveTab(),
        listSessions()
      ]);
      if (!mounted) return;
      setSettings(loadedSettings);
      setRecentSessions(sessList.slice(0, 4));
      if (tabRes.ok && tabRes.data) {
        setActiveTab(tabRes.data);
        if (loadedSettings.autoDetectOnOpen && !tabRes.data.isRestricted) {
          setIsInspecting(true);
          const insp = await inspectActivePage({ tabId: tabRes.data.tabId });
          if (mounted) {
            if (insp.ok && insp.data) setInspection(insp.data);
            else if (insp.error) setStatusError(insp.error);
            setIsInspecting(false);
          }
        } else if (tabRes.data.isRestricted) {
          setStatusError(
            'Open any webpage tab (e.g., an http/https site) to inspect or scrape data.'
          );
        }
      } else if (!tabRes.ok) {
        setStatusError(tabRes.error ?? null);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const launchSidePanelWithAction = async (
    pendingAction?: 'auto-detect' | 'find-tables' | 'select-element',
    pendingSessionId?: string
  ) => {
    // Call chrome.sidePanel.open synchronously inside the click handler before any await
    // Using windowId (or WINDOW_ID_CURRENT) ensures the Side Panel opens visibly on any tab
    let panelOpenPromise: Promise<unknown> | null = null;
    if (typeof chrome !== 'undefined' && chrome.sidePanel?.open) {
      try {
        const targetWinId =
          currentWindowIdRef.current ?? chrome.windows?.WINDOW_ID_CURRENT;
        if (targetWinId !== undefined) {
          panelOpenPromise = chrome.sidePanel.open({ windowId: targetWinId });
        } else if (currentPopupTabIdRef.current !== undefined) {
          panelOpenPromise = chrome.sidePanel.open({ tabId: currentPopupTabIdRef.current });
        } else if (activeTab?.tabId !== undefined) {
          panelOpenPromise = chrome.sidePanel.open({ tabId: activeTab.tabId });
        }
      } catch {
        panelOpenPromise = null;
      }
    }

    let openedOk = false;
    const panelCheckPromise = panelOpenPromise
      ? panelOpenPromise.then(() => {
          openedOk = true;
        }).catch(() => {
          openedOk = false;
        })
      : Promise.resolve();

    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const updates: Record<string, unknown> = {};
      if (pendingAction) updates.nexora_pending_action = pendingAction;
      if (pendingSessionId) {
        updates.nexora_pending_session = { sessionId: pendingSessionId, view: 'preview' };
      }
      if (Object.keys(updates).length > 0) {
        await chrome.storage.local.set(updates);
      }
    }

    if (pendingAction === 'find-tables' && activeTab?.tabId !== undefined) {
      void highlightPageElement({ tabId: activeTab.tabId, selector: '__NEXORA_FIND_TABLES__' });
    } else if (pendingAction === 'select-element' && activeTab?.tabId !== undefined) {
      void startElementPicker('row', activeTab.tabId);
    }

    await panelCheckPromise;
    if (!openedOk) {
      await openSidePanel(activeTab?.tabId);
    }

    if (typeof window !== 'undefined' && typeof chrome !== 'undefined' && chrome.extension) {
      window.close();
    }
  };

  const handleQuickInspect = async () => {
    setIsInspecting(true);
    setIsOpeningViewer(true);
    setStatusError(null);
    setStatusNotice(null);
    try {
      const tabRes = await getActiveTab();
      const tabId = tabRes.ok && tabRes.data ? tabRes.data.tabId : activeTab?.tabId;
      if (tabRes.ok && tabRes.data) setActiveTab(tabRes.data);

      const res = await inspectActivePage({ tabId, maxPreviewRows: 30 });
      if (res.ok && res.data) {
        setInspection(res.data);
        const topTable =
          res.data.tables.find((t) => t.id === res.data!.recommendedTableId) ?? res.data.tables[0];
        const topDesc = topTable
          ? `${topTable.rowCount} items × ${topTable.columnCount} fields`
          : `${res.data.structuredData.length} metadata blocks`;
        setStatusNotice(`Detected on ${res.data.domain}: ${topDesc}`);
        const viewerRes = await openDataViewerWindow({
          tabId,
          tableId: topTable?.id,
          inspection: res.data
        });
        if (!viewerRes.ok) {
          setStatusError(viewerRes.error ?? 'Could not open separate viewer popup window.');
        }
      } else {
        setStatusError(res.error ?? 'Unable to inspect active page.');
      }
    } finally {
      setIsInspecting(false);
      setIsOpeningViewer(false);
    }
  };

  const handleToggleTheme = async () => {
    const next = effectiveTheme === 'dark' ? 'light' : 'dark';
    const updated = await saveSettings({ theme: next });
    setSettings(updated);
  };

  const primaryTable =
    inspection?.tables.find((t) => t.id === inspection.recommendedTableId) ?? inspection?.tables[0];

  return (
    <HoverHelpProvider>
    <div className="max-h-[590px] w-[420px] overflow-y-auto bg-[var(--nx-bg-canvas)] p-3.5 text-slate-900 nx-scrollbar dark:text-slate-100">
      {/* Header */}
      <header className="flex items-center justify-between pb-3">
        <div className="flex items-center gap-2.5">
          <BrandMark />
          <div>
            <h1 className="text-xs font-bold tracking-tight text-slate-900 dark:text-white">CRAWLORA</h1>
            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Web Data Workspace
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleToggleTheme}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Toggle theme"
            data-help="Switch between crisp Light Mode and Dark Mode across Crawlora."
            data-help-title="Switch Theme"
          >
            {effectiveTheme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
                chrome.runtime.openOptionsPage();
              }
            }}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Open Options"
            data-help="Open full global settings, saved workflows, and local storage manager."
            data-help-title="Settings & Recipes"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Active Tab Detection Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Globe className="h-4 w-4 shrink-0 text-indigo-500" />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">
                {activeTab?.domain || 'No active webpage'}
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {activeTab?.title || 'Navigate to any page to inspect'}
              </p>
            </div>
          </div>
          <Badge tone={inspection ? 'emerald' : isInspecting ? 'indigo' : 'neutral'}>
            {isInspecting ? 'Scanning' : inspection ? `${inspection.tables.length} detected` : 'Ready'}
          </Badge>
        </div>

        {statusError && (
          <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            {statusError}
          </p>
        )}

        {statusNotice && (
          <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{statusNotice}</span>
          </p>
        )}

        {/* What Auto Detect Found */}
        {inspection && (
          <div className="mt-2.5 space-y-1.5 rounded-lg border border-slate-100 bg-slate-50/80 p-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                What Was Detected
              </span>
              {inspection.category && (
                <Badge tone="indigo">
                  {inspection.category}
                  {inspection.layoutType ? ` · ${inspection.layoutType}` : ''}
                </Badge>
              )}
            </div>

            {inspection.explanationBullets && inspection.explanationBullets.length > 0 && (
              <ul className="space-y-0.5 text-slate-600 dark:text-slate-300">
                {inspection.explanationBullets.slice(0, 3).map((b, idx) => (
                  <li key={idx} className="truncate">• {b}</li>
                ))}
              </ul>
            )}

            {primaryTable && (
              <div className="rounded border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                    {primaryTable.label}
                  </span>
                  <span className="shrink-0 tabular-nums text-[10px] text-indigo-600 dark:text-indigo-400">
                    {primaryTable.rowCount}×{primaryTable.columnCount}
                  </span>
                </div>
                {primaryTable.previewRows.length > 0 && primaryTable.fields.length > 0 && (
                  <div className="mt-1.5 max-h-36 overflow-auto rounded-lg border border-slate-200/90 dark:border-slate-800">
                    <table className="w-full border-collapse text-left text-[10px]">
                      <thead className="sticky top-0 z-10 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                        <tr>
                          {primaryTable.fields.slice(0, 5).map((f, fIdx) => {
                            const theme = getColumnTheme(f.name, fIdx, f.dataType);
                            return (
                              <th
                                key={f.id}
                                className={`whitespace-nowrap border-b border-r border-slate-200/80 px-2 py-1.5 font-semibold last:border-r-0 dark:border-slate-700 ${theme.headerClass}`}
                              >
                                <span className="inline-flex items-center gap-1">
                                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${theme.dotClass}`} />
                                  <span>{f.name}</span>
                                </span>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {primaryTable.previewRows.slice(0, 4).map((row, rIdx) => (
                          <tr key={rIdx} className={TABLE_ROW_STRIPE_CLASS}>
                            {primaryTable.fields.slice(0, 5).map((f, fIdx) => {
                              const val = String(row[f.key] ?? '');
                              const theme = getColumnTheme(f.name, fIdx, f.dataType);
                              return (
                                <td
                                  key={f.id}
                                  title={val}
                                  className={`max-w-[115px] truncate border-r border-slate-200/60 px-2 py-1 text-slate-700 last:border-r-0 dark:border-slate-800/60 dark:text-slate-300 ${theme.cellTintClass}`}
                                >
                                  <ColorizedTableCell value={val} theme={theme} compact />
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {!primaryTable && inspection.structuredData.length > 0 && (
              <div className="overflow-auto rounded border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full border-collapse text-left text-[10px]">
                  <thead className="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    <tr>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">Format</th>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">Schema</th>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">Items</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inspection.structuredData.slice(0, 4).map((block, bIdx) => (
                      <tr key={bIdx} className="border-b border-slate-100 dark:border-slate-800">
                        <td className="px-2 py-1 font-medium">{block.format.toUpperCase()}</td>
                        <td className="max-w-[130px] truncate px-2 py-1">{block.schemaType || 'Metadata'}</td>
                        <td className="px-2 py-1 tabular-nums">{block.itemCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!primaryTable && inspection.fieldCandidates && inspection.fieldCandidates.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {inspection.fieldCandidates.slice(0, 6).map((role) => (
                  <Badge key={role} tone="neutral">
                    {role}
                  </Badge>
                ))}
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  void openDataViewerWindow({
                    tabId: activeTab?.tabId,
                    tableId: primaryTable?.id,
                    inspection
                  })
                }
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                data-help="Opens a large full-screen spreadsheet window with column filtering, insights, and 1-click Excel export."
                data-help-title="Open Full Table Viewer"
              >
                <span>Open Full Table Popup Window</span>
                <ArrowRight className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => void launchSidePanelWithAction('auto-detect')}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:underline dark:text-slate-400"
                data-help="Opens this scan in the Chrome Side Panel for multi-page scraping and custom fields."
                data-help-title="Send to Side Panel"
              >
                <span>Side Panel</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        <div className="mt-3 space-y-2">
          <Button
            variant="primary"
            size="md"
            onClick={() => void launchSidePanelWithAction()}
            className="w-full"
            helpTitle="Open Side Panel Workspace"
            helpText="Opens the full workspace beside your tab to customize columns, run multi-page scraping, and export."
          >
            <PanelRightOpen className="h-4 w-4" />
            <span>Open Side Panel</span>
          </Button>

          <div className="grid grid-cols-3 gap-1.5">
            <Button
              variant="outline"
              size="xs"
              className="whitespace-nowrap px-2 text-[11px]"
              onClick={() => void handleQuickInspect()}
              loading={isOpeningViewer}
              helpTitle="Auto Detect & View"
              helpText="Automatically detects tables & product cards on this page and opens them in a big spreadsheet window."
            >
              <Search className="h-3 w-3 shrink-0 text-indigo-500" />
              <span>Auto Detect</span>
            </Button>
            <Button
              variant="outline"
              size="xs"
              className="whitespace-nowrap px-2 text-[11px]"
              onClick={() => void launchSidePanelWithAction('find-tables')}
              helpTitle="Find & Highlight Tables"
              helpText="Outlines every table and product list directly on the page so you can preview or add extra fields."
            >
              <Table2 className="h-3 w-3 shrink-0 text-emerald-500" />
              <span>Find Tables</span>
            </Button>
            <Button
              variant="outline"
              size="xs"
              className="whitespace-nowrap px-2 text-[11px]"
              onClick={() => void launchSidePanelWithAction('select-element')}
              helpTitle="Pick Anything on Page"
              helpText="Hover and click any title, price, or card on the website—Crawlora finds all matching items."
            >
              <Crosshair className="h-3 w-3 shrink-0 text-sky-500" />
              <span>Select Element</span>
            </Button>
          </div>
        </div>
      </section>

      {/* Recent Sessions */}
      <section className="mt-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95">
        <div className="mb-2 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            <Clock className="h-3.5 w-3.5 text-indigo-500" />
            <span>Recent Sessions</span>
          </span>
          <span className="text-[11px] text-slate-400">{recentSessions.length}</span>
        </div>

        {recentSessions.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            No saved extraction sessions yet.
          </p>
        ) : (
          <div className="space-y-1.5">
            {recentSessions.map((sess) => (
              <button
                key={sess.id}
                type="button"
                onClick={() => void launchSidePanelWithAction(undefined, sess.id)}
                className="flex w-full items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-left text-[11px] transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-700"
              >
                <div className="min-w-0 pr-2">
                  <p className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {sess.title}
                  </p>
                  <p className="truncate text-[10px] text-slate-500">{sess.domain}</p>
                </div>
                <Badge tone="neutral">{sess.recordCount}</Badge>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
    </HoverHelpProvider>
  );
};
