import type {
  ActiveTabInfo,
  ExtractedRecord,
  ExtractionConfig,
  ExtractionProgress,
  ExtractionSession,
  NexoraMessage,
  NexoraResponse
} from '@/types';
import {
  deleteSession,
  enforceSessionRetentionLimit,
  getAppSettings,
  getSession,
  listSessionSummaries,
  saveSession,
  updateAppSettings
} from '@/storage';
import { exportData } from '@/export';

const ACTIVE_RUNS_KEY = 'nexora_active_runs_v1';

interface ActiveTabRun {
  sessionId: string;
  tabId: number;
  config: ExtractionConfig;
  progress: ExtractionProgress;
  records: ExtractedRecord[];
  seenKeys: Set<string>;
  seenPageTokens: Set<string>;
  pagesCompleted: number;
  lastUrl: string;
  startedAt: number;
  pendingReloadNavigation: boolean;
  stopNextPageRequested?: boolean;
}

const activeRunsByTab = new Map<number, ActiveTabRun>();

function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname || 'local-file';
  } catch {
    return 'unknown';
  }
}

function isRestrictedUrl(url?: string): boolean {
  if (!url) return true;
  return (
    /^(chrome|edge|about|devtools|chrome-extension|view-source):/i.test(url) ||
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://chromewebstore.google.com')
  );
}

async function getTargetTab(explicitTabId?: number): Promise<chrome.tabs.Tab | null> {
  if (typeof explicitTabId === 'number') {
    try {
      const explicit = await chrome.tabs.get(explicitTabId);
      if (explicit && !isRestrictedUrl(explicit.url)) {
        return explicit;
      }
    } catch {
      // Fall through to active tab lookup
    }
  }

  const [focused] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (focused && !isRestrictedUrl(focused.url)) {
    return focused;
  }

  const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (current && !isRestrictedUrl(current.url)) {
    return current;
  }

  // Fallback for standalone sidepanel/popup windows (or automation): find active or latest normal webpage tab
  const normalTabs = await chrome.tabs.query({ windowType: 'normal' });
  const activeNormal = normalTabs.find((t) => t.active && !isRestrictedUrl(t.url));
  if (activeNormal) return activeNormal;

  const inspectableTabs = normalTabs.filter((t) => !isRestrictedUrl(t.url));
  if (inspectableTabs.length > 0) {
    inspectableTabs.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
    return inspectableTabs[0] ?? null;
  }

  const anyActiveNormal = normalTabs.find((t) => t.active);
  if (anyActiveNormal) return anyActiveNormal;
  if (normalTabs.length > 0) return normalTabs[0] ?? null;

  return focused ?? current ?? null;
}

async function pingTab(tabId: number): Promise<boolean> {
  try {
    const res = (await chrome.tabs.sendMessage(tabId, { type: 'NEXORA_PING' })) as
      | NexoraResponse
      | undefined;
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      })
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function ensureContentScript(tabId: number): Promise<boolean> {
  if (await withTimeout(pingTab(tabId), 1500, false)) {
    return true;
  }
  try {
    const injected = await withTimeout(
      chrome.scripting
        .executeScript({
          target: { tabId },
          files: ['content-script.js'],
          injectImmediately: true
        })
        .then(() => true)
        .catch(() => false),
      4000,
      false
    );
    if (!injected) return false;
    return await withTimeout(pingTab(tabId), 2000, false);
  } catch {
    return false;
  }
}

async function sendMessageToTab<T = unknown>(
  tabId: number,
  message: NexoraMessage
): Promise<NexoraResponse<T>> {
  const ready = await ensureContentScript(tabId);
  if (!ready) {
    return {
      ok: false,
      error: 'Page is still loading or blocked script injection. Wait a moment or refresh the tab.'
    };
  }
  try {
    const response = (await withTimeout(
      chrome.tabs.sendMessage(tabId, message) as Promise<NexoraResponse<T> | undefined>,
      8000,
      undefined
    )) as NexoraResponse<T> | undefined;
    if (!response) {
      return {
        ok: false,
        error: 'Page did not finish responding in time (still loading).'
      };
    }
    return response;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to communicate with active tab.'
    };
  }
}

function recordSignature(rec: ExtractedRecord): string {
  return JSON.stringify(rec.values);
}

function mergeRecordsIntoRun(run: ActiveTabRun, incoming: ExtractedRecord[]): number {
  let added = 0;
  for (const rec of incoming) {
    const sig = run.config.deduplicateRows ? recordSignature(rec) : `${rec.id}::${rec.sourceUrl}`;
    if (run.seenKeys.has(sig)) {
      continue;
    }
    run.seenKeys.add(sig);
    run.records.push({
      ...rec,
      rowIndex: run.records.length
    });
    added += 1;
    if (run.config.maxRecords !== undefined && run.records.length >= run.config.maxRecords) {
      break;
    }
  }
  return added;
}

async function persistSessionWithRetention(session: ExtractionSession): Promise<void> {
  await saveSession(session);
  const settings = await getAppSettings();
  await enforceSessionRetentionLimit(settings.maxStoredSessions);
}

async function finalizeRun(
  run: ActiveTabRun,
  tabUrl: string,
  tabTitle: string,
  finalProgress: ExtractionProgress
): Promise<void> {
  run.pendingReloadNavigation = false;
  activeRunsByTab.delete(run.tabId);
  await persistActiveRuns();

  const mergedProgress: ExtractionProgress = {
    ...finalProgress,
    currentPage: Math.max(run.pagesCompleted, finalProgress.currentPage),
    maxPages: run.config.pagination.maxPages,
    recordsExtracted: run.records.length,
    uniqueRecords: run.records.length,
    estimatedRemainingMs: undefined,
    elapsedMs: Date.now() - run.startedAt
  };

  const session: ExtractionSession = {
    id: run.sessionId,
    title: run.config.name || tabTitle || 'Extraction Session',
    url: tabUrl,
    domain: extractDomain(tabUrl),
    status: mergedProgress.status,
    config: run.config,
    records: run.records,
    qualitySummary: null,
    progress: mergedProgress,
    createdAt: run.startedAt,
    updatedAt: Date.now(),
    completedAt: Date.now()
  };

  await persistSessionWithRetention(session);
  await broadcastToUi({
    type: 'NEXORA_EXTRACTION_COMPLETE',
    payload: {
      sessionId: run.sessionId,
      progress: mergedProgress,
      records: run.records
    }
  });
}

async function persistActiveRuns(): Promise<void> {
  const serializable = Array.from(activeRunsByTab.values()).map((run) => ({
    sessionId: run.sessionId,
    tabId: run.tabId,
    config: run.config,
    progress: run.progress,
    pagesCompleted: run.pagesCompleted,
    lastUrl: run.lastUrl,
    startedAt: run.startedAt,
    pendingReloadNavigation: run.pendingReloadNavigation,
    recordCount: run.records.length
  }));
  if (chrome.storage?.session) {
    await chrome.storage.session.set({ [ACTIVE_RUNS_KEY]: serializable });
  }
}

async function broadcastToUi(message: NexoraMessage): Promise<void> {
  try {
    await chrome.runtime.sendMessage(message);
  } catch {
    // No UI listener currently open
  }
}

function initSidePanelBehavior(): void {
  if (chrome.sidePanel?.setOptions) {
    chrome.sidePanel.setOptions({ path: 'sidepanel.html', enabled: true }).catch(() => {
      // Ignore on unsupported Chromium builds
    });
  }
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {
      // Ignore on unsupported Chromium builds
    });
  }
}

initSidePanelBehavior();

chrome.runtime.onInstalled.addListener(() => {
  initSidePanelBehavior();
});

chrome.runtime.onStartup.addListener(() => {
  initSidePanelBehavior();
});

function findActiveRun(sessionId?: string, explicitTabId?: number): ActiveTabRun | undefined {
  if (typeof explicitTabId === 'number') {
    const byTab = activeRunsByTab.get(explicitTabId);
    if (byTab && (!sessionId || byTab.sessionId === sessionId)) return byTab;
  }
  if (sessionId) {
    for (const run of activeRunsByTab.values()) {
      if (run.sessionId === sessionId) return run;
    }
  }
  return undefined;
}

// Resume cross-page pagination runs if navigation reloaded the page (next-button, numbered-links, url-pattern)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  const run = activeRunsByTab.get(tabId);
  if (!run || (run.progress.status !== 'running' && run.progress.status !== 'paused')) {
    return;
  }

  const mode = run.config.pagination.mode;
  const isReloadPaginationMode =
    mode === 'next-button' || mode === 'numbered-links' || mode === 'url-pattern';
  const currentUrl = tab.url ?? '';
  const urlChanged = Boolean(currentUrl && currentUrl !== run.lastUrl);

  const sameDomain =
    !currentUrl ||
    !run.lastUrl ||
    extractDomain(currentUrl).replace(/^www\./i, '') ===
      extractDomain(run.lastUrl).replace(/^www\./i, '');

  if (!sameDomain && !run.pendingReloadNavigation) {
    // User manually navigated away to a different website; cleanly finalize previous run
    void finalizeRun(run, run.lastUrl, tab.title ?? '', {
      ...run.progress,
      status: 'completed',
      currentAction: `Stopped on domain change (${run.records.length} record(s) preserved)`
    });
    return;
  }

  if (!run.pendingReloadNavigation && !(isReloadPaginationMode && urlChanged)) {
    return;
  }

  run.lastUrl = currentUrl || run.lastUrl;
  if (run.progress.status === 'paused') {
    run.pendingReloadNavigation = true;
    void persistActiveRuns();
    return;
  }
  run.pendingReloadNavigation = false;

  void (async () => {
    const remainingPages = Math.max(0, run.config.pagination.maxPages - run.pagesCompleted);
    const remainingRecords =
      run.config.maxRecords !== undefined
        ? Math.max(0, run.config.maxRecords - run.records.length)
        : undefined;

    if (run.stopNextPageRequested || remainingPages <= 0 || remainingRecords === 0) {
      await finalizeRun(run, currentUrl, tab.title ?? '', {
        ...run.progress,
        status: 'completed',
        currentAction: run.stopNextPageRequested
          ? `Stopped before next page (${run.pagesCompleted} page(s), ${run.records.length} record(s) kept)`
          : `Completed ${run.pagesCompleted} page(s), ${run.records.length} record(s)`
      });
      return;
    }

    const nextConfig: ExtractionConfig = {
      ...run.config,
      maxRecords: remainingRecords,
      pagination: {
        ...run.config.pagination,
        startPage: run.pagesCompleted + 1,
        maxPages: remainingPages
      }
    };

    const res = await sendMessageToTab(tabId, {
      type: 'NEXORA_START_EXTRACTION',
      payload: {
        tabId,
        sessionId: run.sessionId,
        config: nextConfig
      }
    });

    if (!res.ok) {
      run.progress = {
        ...run.progress,
        status: 'error',
        error: res.error ?? 'Failed to resume extraction after page navigation.'
      };
      await broadcastToUi({
        type: 'NEXORA_EXTRACTION_ERROR',
        payload: {
          sessionId: run.sessionId,
          error: run.progress.error ?? 'Navigation resume error'
        }
      });
    }
  })();
});

chrome.runtime.onMessage.addListener(
  (
    message: NexoraMessage,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: NexoraResponse) => void
  ) => {
    const handle = async (): Promise<NexoraResponse> => {
      switch (message.type) {
        case 'NEXORA_PING':
          return { ok: true, data: { source: 'service-worker' } };

        case 'NEXORA_GET_ACTIVE_TAB': {
          const tab = await getTargetTab();
          if (!tab || typeof tab.id !== 'number') {
            return { ok: false, error: 'No active browser tab found.' };
          }
          const url = tab.url ?? '';
          const info: ActiveTabInfo = {
            tabId: tab.id,
            url,
            title: tab.title ?? 'Untitled Tab',
            domain: extractDomain(url),
            isRestricted: isRestrictedUrl(url)
          };
          return { ok: true, data: info };
        }

        case 'NEXORA_OPEN_SIDEPANEL': {
          const tab = await getTargetTab(message.payload?.tabId);
          if (chrome.sidePanel?.open && tab && typeof tab.id === 'number') {
            try {
              if (typeof tab.windowId === 'number') {
                await chrome.sidePanel.open({ windowId: tab.windowId });
              } else {
                await chrome.sidePanel.open({ tabId: tab.id });
              }
              return { ok: true };
            } catch {
              // Fallback to extension tab when user gesture was lost across runtime boundary
            }
          }
          const sidepanelUrl = chrome.runtime.getURL('sidepanel.html');
          const allTabs = await chrome.tabs.query({});
          const existingSp = allTabs.find((t) => t.url?.startsWith(sidepanelUrl));
          if (existingSp && typeof existingSp.id === 'number') {
            if (typeof existingSp.windowId === 'number') {
              await chrome.windows
                .update(existingSp.windowId, { state: 'normal', focused: true })
                .catch(() => {});
            }
            await chrome.tabs.update(existingSp.id, { active: true });
            return { ok: true };
          }
          const normalWins = await chrome.windows.getAll({ windowTypes: ['normal'] });
          if (normalWins.length > 0 && typeof normalWins[0]?.id === 'number') {
            await chrome.tabs.create({
              windowId: normalWins[0].id,
              url: sidepanelUrl,
              active: true
            });
            await chrome.windows.update(normalWins[0].id, { focused: true }).catch(() => {});
          } else {
            await chrome.windows.create({ url: sidepanelUrl, type: 'normal', focused: true });
          }
          return { ok: true };
        }

        case 'NEXORA_OPEN_VIEWER': {
          const tab = await getTargetTab(message.payload?.tabId);
          const targetTabId = tab?.id ?? message.payload?.tabId;
          if (message.payload?.inspection && chrome.storage?.local) {
            await chrome.storage.local.set({
              nexora_viewer_state_v1: {
                tabId: targetTabId,
                selectedTableId: message.payload.tableId ?? null,
                inspection: message.payload.inspection
              }
            });
          }

          const baseViewerUrl = chrome.runtime.getURL('viewer.html');
          const allTabs = await chrome.tabs.query({});
          const existingViewer = allTabs.find((t) => t.url?.startsWith(baseViewerUrl));
          if (existingViewer && typeof existingViewer.windowId === 'number') {
            try {
              await chrome.windows.update(existingViewer.windowId, {
                state: 'normal',
                focused: true
              });
              if (typeof existingViewer.id === 'number') {
                await chrome.tabs.update(existingViewer.id, { active: true }).catch(() => {});
              }
              return { ok: true, data: { windowId: existingViewer.windowId } };
            } catch {
              // Existing viewer window is no longer valid; fall through to create a fresh popup window
            }
          }

          const qs = new URLSearchParams();
          if (typeof targetTabId === 'number') qs.set('tabId', String(targetTabId));
          if (message.payload?.tableId) qs.set('tableId', message.payload.tableId);
          const viewerUrl = qs.toString() ? `${baseViewerUrl}?${qs.toString()}` : baseViewerUrl;

          const created = await chrome.windows.create({
            url: viewerUrl,
            type: 'popup',
            width: 1280,
            height: 860,
            focused: true
          });
          return { ok: true, data: { windowId: created.id } };
        }

        case 'NEXORA_INSPECT_PAGE': {
          const tab = await getTargetTab(message.payload?.tabId);
          if (!tab || typeof tab.id !== 'number') {
            return { ok: false, error: 'No active tab available for inspection.' };
          }
          if (isRestrictedUrl(tab.url)) {
            return {
              ok: false,
              error:
                'Restricted browser pages (chrome://, Web Store, internal pages) cannot be inspected.'
            };
          }
          return sendMessageToTab(tab.id, {
            type: 'NEXORA_INSPECT_PAGE',
            payload: { ...message.payload, tabId: tab.id }
          });
        }

        case 'NEXORA_HIGHLIGHT_ELEMENT': {
          const tab = await getTargetTab(message.payload.tabId);
          if (!tab || typeof tab.id !== 'number' || isRestrictedUrl(tab.url)) {
            return { ok: false, error: 'Active tab cannot be highlighted.' };
          }
          return sendMessageToTab(tab.id, {
            type: 'NEXORA_HIGHLIGHT_ELEMENT',
            payload: { ...message.payload, tabId: tab.id }
          });
        }

        case 'NEXORA_CLEAR_HIGHLIGHTS': {
          const tab = await getTargetTab(message.payload?.tabId);
          if (!tab || typeof tab.id !== 'number' || isRestrictedUrl(tab.url)) {
            return { ok: true };
          }
          return sendMessageToTab(tab.id, {
            type: 'NEXORA_CLEAR_HIGHLIGHTS',
            payload: { tabId: tab.id }
          });
        }

        case 'NEXORA_START_PICKER': {
          const tab = await getTargetTab(message.payload.tabId);
          if (!tab || typeof tab.id !== 'number' || isRestrictedUrl(tab.url)) {
            return { ok: false, error: 'Cannot start element picker on restricted pages.' };
          }
          return sendMessageToTab(tab.id, {
            type: 'NEXORA_START_PICKER',
            payload: { ...message.payload, tabId: tab.id }
          });
        }

        case 'NEXORA_DISCOVER_TABLE_FIELDS': {
          const tab = await getTargetTab(message.payload.tabId);
          if (!tab || typeof tab.id !== 'number' || isRestrictedUrl(tab.url)) {
            return { ok: false, error: 'Cannot inspect fields on restricted pages.' };
          }
          return sendMessageToTab(tab.id, {
            type: 'NEXORA_DISCOVER_TABLE_FIELDS',
            payload: { ...message.payload, tabId: tab.id }
          });
        }

        case 'NEXORA_EXTRACT_TABLE_FIELDS': {
          const tab = await getTargetTab(message.payload.tabId);
          if (!tab || typeof tab.id !== 'number' || isRestrictedUrl(tab.url)) {
            return { ok: false, error: 'Cannot extract table preview on restricted pages.' };
          }
          return sendMessageToTab(tab.id, {
            type: 'NEXORA_EXTRACT_TABLE_FIELDS',
            payload: { ...message.payload, tabId: tab.id }
          });
        }

        case 'NEXORA_STOP_PICKER': {
          const tab = await getTargetTab(message.payload?.tabId);
          if (!tab || typeof tab.id !== 'number' || isRestrictedUrl(tab.url)) {
            return { ok: true };
          }
          return sendMessageToTab(tab.id, {
            type: 'NEXORA_STOP_PICKER',
            payload: { tabId: tab.id }
          });
        }

        case 'NEXORA_START_EXTRACTION': {
          const tab = await getTargetTab(message.payload.tabId);
          if (!tab || typeof tab.id !== 'number' || isRestrictedUrl(tab.url)) {
            return { ok: false, error: 'Cannot extract from restricted browser pages.' };
          }
          const tabId = tab.id;
          const run: ActiveTabRun = {
            sessionId: message.payload.sessionId,
            tabId,
            config: message.payload.config,
            records: [],
            seenKeys: new Set<string>(),
            seenPageTokens: new Set<string>(),
            pagesCompleted: 0,
            lastUrl: tab.url ?? '',
            startedAt: Date.now(),
            pendingReloadNavigation: false,
            progress: {
              sessionId: message.payload.sessionId,
              status: 'running',
              currentPage: 1,
              maxPages: message.payload.config.pagination.maxPages,
              recordsExtracted: 0,
              uniqueRecords: 0,
              duplicatesSkipped: 0,
              elapsedMs: 0,
              currentAction: 'Starting extraction on active page...'
            }
          };
          activeRunsByTab.set(tabId, run);
          await persistActiveRuns();

          return sendMessageToTab(tabId, {
            type: 'NEXORA_START_EXTRACTION',
            payload: { ...message.payload, tabId }
          });
        }

        case 'NEXORA_PAUSE_EXTRACTION': {
          const tab = await getTargetTab(message.payload.tabId);
          const run = findActiveRun(message.payload.sessionId, tab?.id);
          const targetTabId = run?.tabId ?? tab?.id;
          if (run) {
            run.progress = {
              ...run.progress,
              status: 'paused',
              currentAction: 'Paused by user'
            };
            await persistActiveRuns();
            await broadcastToUi({
              type: 'NEXORA_EXTRACTION_PROGRESS',
              payload: run.progress
            });
          }
          if (typeof targetTabId === 'number') {
            await sendMessageToTab(targetTabId, message).catch(() => null);
          }
          return run || typeof targetTabId === 'number'
            ? { ok: true, data: { sessionId: message.payload.sessionId, status: 'paused' } }
            : { ok: false, error: 'No active tab or extraction session found.' };
        }

        case 'NEXORA_RESUME_EXTRACTION': {
          const tab = await getTargetTab(message.payload.tabId);
          const run = findActiveRun(message.payload.sessionId, tab?.id);
          const targetTabId = run?.tabId ?? tab?.id;
          if (run) {
            run.progress = {
              ...run.progress,
              status: 'running',
              currentAction: 'Resuming extraction...'
            };
            await persistActiveRuns();
            await broadcastToUi({
              type: 'NEXORA_EXTRACTION_PROGRESS',
              payload: run.progress
            });
          }
          if (typeof targetTabId === 'number') {
            const tabRes = await sendMessageToTab(targetTabId, message);
            if (!tabRes.ok && run && run.pendingReloadNavigation) {
              run.pendingReloadNavigation = false;
              const remainingPages = Math.max(1, run.config.pagination.maxPages - run.pagesCompleted);
              const remainingRecords =
                run.config.maxRecords !== undefined
                  ? Math.max(1, run.config.maxRecords - run.records.length)
                  : undefined;
              await sendMessageToTab(targetTabId, {
                type: 'NEXORA_START_EXTRACTION',
                payload: {
                  tabId: targetTabId,
                  sessionId: run.sessionId,
                  config: {
                    ...run.config,
                    maxRecords: remainingRecords,
                    pagination: {
                      ...run.config.pagination,
                      startPage: run.pagesCompleted + 1,
                      maxPages: remainingPages
                    }
                  }
                }
              });
            }
          }
          return run || typeof targetTabId === 'number'
            ? { ok: true, data: { sessionId: message.payload.sessionId, status: 'running' } }
            : { ok: false, error: 'No active tab or extraction session found.' };
        }

        case 'NEXORA_STOP_EXTRACTION': {
          const tab = await getTargetTab(message.payload.tabId);
          const run = findActiveRun(message.payload.sessionId, tab?.id);
          const targetTabId = run?.tabId ?? tab?.id;
          if (typeof targetTabId === 'number') {
            await sendMessageToTab(targetTabId, message).catch(() => null);
          }
          if (run) {
            const stoppedProgress: ExtractionProgress = {
              ...run.progress,
              status: 'cancelled',
              estimatedRemainingMs: undefined,
              currentAction: 'Stopped by user; partial records preserved'
            };
            await finalizeRun(run, tab?.url ?? run.lastUrl ?? '', tab?.title ?? '', stoppedProgress);
          }
          return { ok: true, data: { sessionId: message.payload.sessionId, status: 'stopped' } };
        }

        case 'NEXORA_STOP_NEXT_PAGE': {
          const tab = await getTargetTab(message.payload.tabId);
          const run = findActiveRun(message.payload.sessionId, tab?.id);
          const targetTabId = run?.tabId ?? tab?.id;
          if (typeof targetTabId === 'number') {
            await sendMessageToTab(targetTabId, message).catch(() => null);
          }
          if (run) {
            run.stopNextPageRequested = true;
            run.config.pagination = {
              ...run.config.pagination,
              maxPages: Math.max(1, run.pagesCompleted)
            };
            if (run.pendingReloadNavigation) {
              await finalizeRun(run, tab?.url ?? run.lastUrl ?? '', tab?.title ?? '', {
                ...run.progress,
                status: 'completed',
                currentAction: `Stopped next page (${run.records.length} record(s) preserved)`
              });
            } else {
              run.progress = {
                ...run.progress,
                maxPages: Math.max(1, run.pagesCompleted),
                currentAction: 'Finishing current page and stopping next page...'
              };
              await persistActiveRuns();
              await broadcastToUi({
                type: 'NEXORA_EXTRACTION_PROGRESS',
                payload: run.progress
              });
            }
          }
          return { ok: true, data: { sessionId: message.payload.sessionId, status: 'stopping-next-page' } };
        }

        // Content -> UI relays
        case 'NEXORA_PICKER_RESULT':
        case 'NEXORA_INSPECT_RESULT': {
          await broadcastToUi(message);
          return { ok: true };
        }

        case 'NEXORA_EXTRACTION_PROGRESS': {
          const tabId = sender.tab?.id;
          let progressToSend = message.payload;
          if (typeof tabId === 'number') {
            const run = activeRunsByTab.get(tabId);
            if (run && run.sessionId === message.payload.sessionId) {
              const actionLower = message.payload.currentAction.toLowerCase();
              const mode = run.config.pagination.mode;
              if (
                (mode === 'url-pattern' || mode === 'next-button' || mode === 'numbered-links') &&
                (actionLower.includes('navigat') ||
                  actionLower.includes('triggering pagination') ||
                  actionLower.includes('loading'))
              ) {
                run.pendingReloadNavigation = true;
              }
              const sanitizedStatus =
                run.pendingReloadNavigation && message.payload.status === 'completed'
                  ? 'running'
                  : message.payload.status;
              progressToSend = {
                ...message.payload,
                status: sanitizedStatus,
                currentPage: Math.max(run.pagesCompleted, message.payload.currentPage),
                maxPages: run.config.pagination.maxPages,
                recordsExtracted: Math.max(run.records.length, message.payload.recordsExtracted),
                uniqueRecords: Math.max(run.records.length, message.payload.uniqueRecords)
              };
              run.progress = progressToSend;
            }
          }
          await broadcastToUi({
            type: 'NEXORA_EXTRACTION_PROGRESS',
            payload: progressToSend
          });
          return { ok: true };
        }

        case 'NEXORA_EXTRACTION_BATCH': {
          const tabId = sender.tab?.id;
          let forwardedRecords = message.payload.records;
          if (typeof tabId === 'number') {
            const run = activeRunsByTab.get(tabId);
            if (run && run.sessionId === message.payload.sessionId) {
              const pageToken = `${sender.tab?.url ?? run.lastUrl}::${message.payload.pageIndex}`;
              if (!run.seenPageTokens.has(pageToken)) {
                run.seenPageTokens.add(pageToken);
                run.pagesCompleted += 1;
              }
              const beforeLen = run.records.length;
              mergeRecordsIntoRun(run, message.payload.records);
              forwardedRecords = run.records.slice(beforeLen);
            }
          }
          if (forwardedRecords.length > 0) {
            await broadcastToUi({
              type: 'NEXORA_EXTRACTION_BATCH',
              payload: {
                ...message.payload,
                records: forwardedRecords
              }
            });
          }
          return { ok: true };
        }

        case 'NEXORA_EXTRACTION_COMPLETE': {
          const tabId = sender.tab?.id;
          if (typeof tabId === 'number') {
            const run = activeRunsByTab.get(tabId);
            if (run && run.sessionId === message.payload.sessionId) {
              mergeRecordsIntoRun(run, message.payload.records);

              const pendingNavUrl = (message.payload as { pendingNavigationUrl?: string })
                .pendingNavigationUrl;
              const currentTabUrl = sender.tab?.url ?? run.lastUrl;
              const canContinue =
                !run.stopNextPageRequested &&
                run.pagesCompleted < run.config.pagination.maxPages &&
                (run.config.maxRecords === undefined || run.records.length < run.config.maxRecords);

              let nextUrl: string | undefined = pendingNavUrl;
              if (
                !nextUrl &&
                run.config.pagination.mode === 'url-pattern' &&
                run.config.pagination.urlPattern &&
                message.payload.progress.status === 'completed'
              ) {
                const nextNum = run.pagesCompleted + 1;
                nextUrl = run.config.pagination.urlPattern.replace(
                  /\{(?:page|n)\}/gi,
                  String(nextNum)
                );
              }

              if (canContinue && nextUrl && nextUrl !== currentTabUrl) {
                run.pendingReloadNavigation = true;
                run.progress = {
                  ...run.progress,
                  status: 'running',
                  currentPage: run.pagesCompleted + 1,
                  maxPages: run.config.pagination.maxPages,
                  recordsExtracted: run.records.length,
                  uniqueRecords: run.records.length,
                  currentAction: `Loading page ${run.pagesCompleted + 1}...`
                };
                await persistActiveRuns();
                await broadcastToUi({
                  type: 'NEXORA_EXTRACTION_PROGRESS',
                  payload: run.progress
                });
                const tabInfo = await chrome.tabs.get(tabId).catch(() => null);
                const liveUrl = tabInfo?.url ?? currentTabUrl;
                const pendingUrl = (tabInfo as chrome.tabs.Tab & { pendingUrl?: string } | null)?.pendingUrl;
                if (liveUrl !== nextUrl && pendingUrl !== nextUrl && tabInfo?.status !== 'loading') {
                  await chrome.tabs.update(tabId, { url: nextUrl });
                }
                return { ok: true };
              }

              const tabUrl = sender.tab?.url ?? run.config.targetUrl ?? '';
              await finalizeRun(run, tabUrl, sender.tab?.title ?? '', message.payload.progress);
              return { ok: true };
            }
          }
          await broadcastToUi(message);
          return { ok: true };
        }

        case 'NEXORA_EXTRACTION_ERROR': {
          const tabId = sender.tab?.id;
          if (typeof tabId === 'number') {
            const run = activeRunsByTab.get(tabId);
            if (run && run.sessionId === message.payload.sessionId) {
              run.progress = {
                ...run.progress,
                status: 'error',
                recordsExtracted: run.records.length,
                uniqueRecords: run.records.length,
                error: message.payload.error
              };
              if (run.records.length > 0) {
                const tabUrl = sender.tab?.url ?? run.config.targetUrl ?? '';
                await persistSessionWithRetention({
                  id: run.sessionId,
                  title: `${run.config.name || 'Interrupted Session'} (Partial)`,
                  url: tabUrl,
                  domain: extractDomain(tabUrl),
                  status: 'error',
                  config: run.config,
                  records: run.records,
                  qualitySummary: null,
                  progress: run.progress,
                  createdAt: run.startedAt,
                  updatedAt: Date.now()
                });
              }
              activeRunsByTab.delete(tabId);
              await persistActiveRuns();
            }
          }
          await broadcastToUi(message);
          return { ok: true };
        }

        case 'NEXORA_GET_SETTINGS': {
          const settings = await getAppSettings();
          return { ok: true, data: settings };
        }

        case 'NEXORA_UPDATE_SETTINGS': {
          const settings = await updateAppSettings(message.payload);
          return { ok: true, data: settings };
        }

        case 'NEXORA_LIST_SESSIONS': {
          const summaries = await listSessionSummaries();
          return { ok: true, data: summaries };
        }

        case 'NEXORA_GET_SESSION': {
          const found = await getSession(message.payload.sessionId);
          return found ? { ok: true, data: found } : { ok: false, error: 'Session not found.' };
        }

        case 'NEXORA_SAVE_SESSION': {
          await persistSessionWithRetention(message.payload.session);
          return { ok: true };
        }

        case 'NEXORA_DELETE_SESSION': {
          await deleteSession(message.payload.sessionId);
          return { ok: true };
        }

        case 'NEXORA_EXPORT_DATA': {
          const artifact = await exportData(
            message.payload.records,
            message.payload.fields,
            message.payload.options
          );
          return { ok: true, data: artifact };
        }

        default:
          return { ok: false, error: 'Unknown message type.' };
      }
    };

    handle()
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Service worker error.'
        })
      );

    return true;
  }
);
