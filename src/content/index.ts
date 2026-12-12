import type {
  ExtractedRecord,
  ExtractionConfig,
  ExtractionProgress,
  NexoraMessage,
  NexoraResponse
} from '@/types';
import { normalizeWhitespace } from '@/utils/dom-utils';
import { detectAccessGates } from '@/engine/detector/structured-data';
import { inspectPage } from '@/engine/detector/page-recognizer';
import {
  discoverAdditionalTableFields,
  extractTablePreviewRows
} from '@/engine/detector/field-discovery';
import { findTables } from '@/engine/table-finder';
import {
  extractRecordsFromDocument,
  startChunkedExtraction,
  type ExtractionRunController
} from '@/engine/extractor';
import {
  PaginationController,
  toExtractionProgress
} from '@/engine/pagination';
import {
  clearOverlays,
  highlightElementsBySelector,
  showTableOverlays
} from '@/engine/overlay-ui';
import {
  startElementPicker,
  stopElementPicker
} from '@/engine/element-picker';

declare global {
  interface Window {
    __NEXORA_CONTENT_LOADED__?: boolean;
  }
}

interface ActiveSessionRuntime {
  sessionId: string;
  config: ExtractionConfig;
  startedAt: number;
  status: 'running' | 'paused' | 'stopped' | 'completed';
  controller: ExtractionRunController | null;
  paginationController: PaginationController | null;
  lastProgress: ExtractionProgress;
}

const activeSessions = new Map<string, ActiveSessionRuntime>();

function safeSendRuntimeMessage(message: NexoraMessage): void {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const maybePromise = chrome.runtime.sendMessage(message) as unknown;
      if (
        maybePromise &&
        typeof (maybePromise as Promise<unknown>).catch === 'function'
      ) {
        (maybePromise as Promise<unknown>).catch(() => {
          // Ignore disconnected UI surface errors when sidepanel/popup is closed
        });
      }
    }
  } catch {
    // Ignore runtime messaging failures in isolated contexts
  }
}

async function runExtractionSession(
  doc: Document,
  session: ActiveSessionRuntime
): Promise<void> {
  const { sessionId, config } = session;
  const startedAt = Date.now();
  const maxPages = Math.max(1, config.pagination?.maxPages ?? 1);
  const seenHashes = new Set<string>();

  try {
    const gateCheck = detectAccessGates(doc);
    if (gateCheck.hasCaptcha || gateCheck.hasLoginWall) {
      const gateMsg =
        gateCheck.warnings[0] ??
        'Access gate detected; stopping without bypassing verification.';
      const errProgress: ExtractionProgress = {
        sessionId,
        status: 'error',
        currentPage: 1,
        maxPages,
        recordsExtracted: 0,
        uniqueRecords: 0,
        duplicatesSkipped: 0,
        elapsedMs: Date.now() - startedAt,
        currentAction: 'Blocked by verification gate',
        error: gateMsg
      };
      safeSendRuntimeMessage({
        type: 'NEXORA_EXTRACTION_ERROR',
        payload: { sessionId, error: gateMsg }
      });
      safeSendRuntimeMessage({
        type: 'NEXORA_EXTRACTION_PROGRESS',
        payload: errProgress
      });
      session.status = 'stopped';
      return;
    }

    const useMultiBatchPagination =
      Boolean(config.pagination && config.pagination.mode !== 'none' && maxPages > 1);

    const highlightActiveConfig = () => {
      const targetSelector = config.containerSelector || config.rowSelector;
      if (!targetSelector) return;
      try {
        highlightElementsBySelector(
          targetSelector,
          {
            rowSelector: config.rowSelector,
            fields: config.fields,
            label: `Extracting: ${config.name || 'Table'}`,
            scrollIntoView: false
          },
          doc
        );
      } catch {
        // Ignore overlay errors on dynamic DOM structures
      }
    };
    highlightActiveConfig();

    if (!useMultiBatchPagination) {
      // Single-page chunked extraction so large tables (e.g. 1,200 rows) stay non-blocking
      const allRecords: ExtractedRecord[] = [];
      const controller = startChunkedExtraction(
        doc,
        config,
        {
          sessionId,
          pageIndex: 0,
          startRowIndex: 0,
          seenHashes,
          chunkSize: 60
        },
        {
          onBatch: (records, batchPageIndex) => {
            allRecords.push(...records);
            safeSendRuntimeMessage({
              type: 'NEXORA_EXTRACTION_BATCH',
              payload: { sessionId, pageIndex: batchPageIndex, records }
            });
          },
          onProgress: (progress) => {
            session.lastProgress = progress;
            safeSendRuntimeMessage({
              type: 'NEXORA_EXTRACTION_PROGRESS',
              payload: progress
            });
          },
          onComplete: (records, progress) => {
            session.status =
              progress.status === 'cancelled' ? 'stopped' : 'completed';
            safeSendRuntimeMessage({
              type: 'NEXORA_EXTRACTION_COMPLETE',
              payload: { sessionId, progress, records }
            });
          },
          onError: (error) => {
            session.status = 'stopped';
            safeSendRuntimeMessage({
              type: 'NEXORA_EXTRACTION_ERROR',
              payload: { sessionId, error }
            });
          }
        }
      );
      session.controller = controller;
      await controller.promise;
      session.controller = null;
      return;
    }

    // Multi-batch pagination & scroll coordination via PaginationController
    const paginationController = new PaginationController();
    session.paginationController = paginationController;

    let rowOffset = 0;
    const runResult = await paginationController.run(doc, {
      strategy: config.pagination,
      rowSelector: config.rowSelector,
      scrollContainerSelector: config.pagination.scrollContainerSelector,
      maxRecords: config.maxRecords,
      maxDurationMs: config.timeoutMs > 0 ? config.timeoutMs : undefined,
      extractPageRecords: (targetDoc, pageIndex) => {
        const { records } = extractRecordsFromDocument(targetDoc, config, {
          pageIndex,
          startRowIndex: rowOffset,
          seenHashes
        });
        rowOffset += records.length;
        return records;
      },
      onBatch: (records, pageIndex) => {
        highlightActiveConfig();
        safeSendRuntimeMessage({
          type: 'NEXORA_EXTRACTION_BATCH',
          payload: { sessionId, pageIndex, records }
        });
      },
      onStatus: (status) => {
        // Authoritative 'completed' state is emitted by NEXORA_EXTRACTION_COMPLETE (which knows pendingNavigationUrl)
        if (status.state === 'completed') return;
        const mappedProgress = toExtractionProgress(
          sessionId,
          status,
          maxPages,
          Date.now() - startedAt
        );
        session.lastProgress = mappedProgress;
        safeSendRuntimeMessage({
          type: 'NEXORA_EXTRACTION_PROGRESS',
          payload: mappedProgress
        });
      }
    });

    session.paginationController = null;
    session.status =
      runResult.status.state === 'stopped' ? 'stopped' : 'completed';

    if (runResult.error) {
      safeSendRuntimeMessage({
        type: 'NEXORA_EXTRACTION_ERROR',
        payload: { sessionId, error: runResult.error }
      });
    }

    const finalProgress = toExtractionProgress(
      sessionId,
      runResult.status,
      maxPages,
      runResult.diagnostics.elapsedMs,
      runResult.error
    );

    if (runResult.pendingNavigationUrl && !runResult.error) {
      finalProgress.status = 'running';
      finalProgress.currentAction = `Loading next page...`;
    }

    safeSendRuntimeMessage({
      type: 'NEXORA_EXTRACTION_COMPLETE',
      payload: {
        sessionId,
        progress: finalProgress,
        records: runResult.records,
        ...(runResult.pendingNavigationUrl ? { pendingNavigationUrl: runResult.pendingNavigationUrl } : {})
      }
    } as NexoraMessage);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected extraction error';
    safeSendRuntimeMessage({
      type: 'NEXORA_EXTRACTION_ERROR',
      payload: { sessionId, error: message }
    });
  } finally {
    activeSessions.delete(sessionId);
  }
}

/**
 * Pure message dispatcher for the content script, exported for deterministic unit testing
 * as well as live Chrome runtime messaging.
 */
export function handleNexoraContentMessage(
  message: NexoraMessage,
  doc: Document = document
): NexoraResponse {
  switch (message.type) {
    case 'NEXORA_PING':
      return {
        ok: true,
        data: {
          source: 'content-script',
          title: normalizeWhitespace(doc.title ?? ''),
          url: doc.location?.href ?? ''
        }
      };

    case 'NEXORA_INSPECT_PAGE': {
      const result = inspectPage(doc, {
        includeHidden: message.payload?.includeHidden,
        maxPreviewRows: message.payload?.maxPreviewRows
      });
      return { ok: true, data: result };
    }

    case 'NEXORA_HIGHLIGHT_ELEMENT': {
      const selector = message.payload.selector;
      if (selector === '__NEXORA_FIND_TABLES__' || selector === 'FIND_TABLES') {
        const tables = findTables(doc);
        const count = showTableOverlays(tables, doc, {
          onSelectTable: (table) => {
            clearOverlays(doc);
            highlightElementsBySelector(
              table.selector,
              {
                rowSelector: table.rowSelector,
                fields: table.fields,
                label: table.label,
                scrollIntoView: true
              },
              doc
            );
            safeSendRuntimeMessage({
              type: 'NEXORA_PICKER_RESULT',
              payload: {
                mode: 'container',
                selector: table.selector,
                matchedCount: table.rowCount,
                sampleText: table.label,
                tagName: 'table',
                attributes: {
                  'data-table-id': table.id,
                  'data-row-selector': table.rowSelector
                }
              }
            });
          }
        });
        return { ok: true, data: { highlightedCount: count, tablesFound: tables.length } };
      }

      const highlightedCount = highlightElementsBySelector(
        selector,
        {
          rowSelector: message.payload.rowSelector,
          fields: message.payload.fields,
          label: message.payload.label,
          color: message.payload.color,
          scrollIntoView: message.payload.scrollIntoView
        },
        doc
      );
      return { ok: true, data: { highlightedCount } };
    }

    case 'NEXORA_CLEAR_HIGHLIGHTS': {
      clearOverlays(doc);
      return { ok: true, data: { cleared: true } };
    }

    case 'NEXORA_START_PICKER': {
      startElementPicker(
        doc,
        {
          mode: message.payload.mode,
          containerSelector: message.payload.containerSelector,
          rowSelector: message.payload.rowSelector,
          targetTableId: message.payload.targetTableId
        },
        {
          onSelect: (result) => {
            safeSendRuntimeMessage({
              type: 'NEXORA_PICKER_RESULT',
              payload: result
            });
          }
        }
      );
      return {
        ok: true,
        data: { active: true, mode: message.payload.mode }
      };
    }

    case 'NEXORA_DISCOVER_TABLE_FIELDS': {
      const candidates = discoverAdditionalTableFields(doc, {
        rowSelector: message.payload.rowSelector,
        containerSelector: message.payload.containerSelector,
        existingFields: message.payload.existingFields,
        includeHidden: message.payload.includeHidden
      });
      return {
        ok: true,
        data: candidates
      };
    }

    case 'NEXORA_EXTRACT_TABLE_FIELDS': {
      const previewRows = extractTablePreviewRows(doc, {
        containerSelector: message.payload.containerSelector,
        rowSelector: message.payload.rowSelector,
        fields: message.payload.fields,
        includeHidden: message.payload.includeHidden,
        maxRows: message.payload.maxRows
      });
      return {
        ok: true,
        data: previewRows
      };
    }

    case 'NEXORA_STOP_PICKER': {
      stopElementPicker(doc);
      return { ok: true, data: { active: false } };
    }

    case 'NEXORA_START_EXTRACTION': {
      const { sessionId, config } = message.payload;
      const existing = activeSessions.get(sessionId);
      if (existing) {
        existing.status = 'stopped';
        existing.controller?.stop();
        existing.paginationController?.stop();
      }

      const maxPages = Math.max(1, config.pagination?.maxPages ?? 1);
      const session: ActiveSessionRuntime = {
        sessionId,
        config,
        startedAt: Date.now(),
        status: 'running',
        controller: null,
        paginationController: null,
        lastProgress: {
          sessionId,
          status: 'running',
          currentPage: 1,
          maxPages,
          recordsExtracted: 0,
          uniqueRecords: 0,
          duplicatesSkipped: 0,
          elapsedMs: 0,
          currentAction: 'Starting extraction'
        }
      };
      activeSessions.set(sessionId, session);
      void runExtractionSession(doc, session);

      return { ok: true, data: { sessionId, started: true } };
    }

    case 'NEXORA_PAUSE_EXTRACTION': {
      const session = activeSessions.get(message.payload.sessionId);
      if (!session) {
        return { ok: false, error: 'Active extraction session not found.' };
      }
      session.status = 'paused';
      session.controller?.pause();
      session.paginationController?.pause();
      const pausedProgress: ExtractionProgress = {
        ...session.lastProgress,
        status: 'paused',
        elapsedMs: Date.now() - session.startedAt,
        currentAction: 'Paused by user'
      };
      session.lastProgress = pausedProgress;
      safeSendRuntimeMessage({
        type: 'NEXORA_EXTRACTION_PROGRESS',
        payload: pausedProgress
      });
      return { ok: true, data: { sessionId: session.sessionId, status: 'paused' } };
    }

    case 'NEXORA_RESUME_EXTRACTION': {
      const session = activeSessions.get(message.payload.sessionId);
      if (!session) {
        return { ok: false, error: 'Active extraction session not found.' };
      }
      session.status = 'running';
      session.controller?.resume();
      session.paginationController?.resume();
      const resumedProgress: ExtractionProgress = {
        ...session.lastProgress,
        status: 'running',
        elapsedMs: Date.now() - session.startedAt,
        currentAction: 'Resumed extraction'
      };
      session.lastProgress = resumedProgress;
      safeSendRuntimeMessage({
        type: 'NEXORA_EXTRACTION_PROGRESS',
        payload: resumedProgress
      });
      return { ok: true, data: { sessionId: session.sessionId, status: 'running' } };
    }

    case 'NEXORA_STOP_EXTRACTION': {
      const session = activeSessions.get(message.payload.sessionId);
      if (!session) {
        return { ok: false, error: 'Active extraction session not found.' };
      }
      session.status = 'stopped';
      session.controller?.stop();
      session.paginationController?.stop();
      const stoppedProgress: ExtractionProgress = {
        ...session.lastProgress,
        status: 'cancelled',
        estimatedRemainingMs: undefined,
        elapsedMs: Date.now() - session.startedAt,
        currentAction: 'Stopping extraction...'
      };
      session.lastProgress = stoppedProgress;
      safeSendRuntimeMessage({
        type: 'NEXORA_EXTRACTION_PROGRESS',
        payload: stoppedProgress
      });
      return { ok: true, data: { sessionId: session.sessionId, status: 'stopped' } };
    }

    case 'NEXORA_STOP_NEXT_PAGE': {
      const session = activeSessions.get(message.payload.sessionId);
      if (!session) {
        return { ok: false, error: 'Active extraction session not found.' };
      }
      session.paginationController?.stopNextPage();
      const nextStoppedProgress: ExtractionProgress = {
        ...session.lastProgress,
        elapsedMs: Date.now() - session.startedAt,
        currentAction: 'Stopping after current page (preserving records)...'
      };
      session.lastProgress = nextStoppedProgress;
      safeSendRuntimeMessage({
        type: 'NEXORA_EXTRACTION_PROGRESS',
        payload: nextStoppedProgress
      });
      return { ok: true, data: { sessionId: session.sessionId, status: 'stopping-next-page' } };
    }

    default:
      return { ok: false, error: `Unsupported content message: ${message.type}` };
  }
}

if (
  typeof window !== 'undefined' &&
  typeof chrome !== 'undefined' &&
  chrome.runtime?.onMessage &&
  !window.__NEXORA_CONTENT_LOADED__
) {
  window.__NEXORA_CONTENT_LOADED__ = true;

  chrome.runtime.onMessage.addListener(
    (
      message: NexoraMessage,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: NexoraResponse) => void
    ) => {
      try {
        const response = handleNexoraContentMessage(message, document);
        sendResponse(response);
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Content script error'
        });
      }
      return false;
    }
  );
}
