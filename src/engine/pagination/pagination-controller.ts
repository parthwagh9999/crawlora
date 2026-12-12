import type {
  ExtractedRecord,
  ExtractionProgress,
  ExtractionStatus,
  PaginationMode,
  PaginationStrategy
} from '@/types';
import { safeQuerySelector } from '@/utils/dom-utils';
import {
  detectAccessGate,
  detectEndOfFeedMarker,
  detectPagination,
  isControlDisabled,
  type AccessGateDetection
} from './pagination-detector';
import {
  AutoScrollEngine,
  defaultItemSignature,
  waitForDomStabilization
} from './scroll-engine';

export type PaginationRunState =
  | 'idle'
  | 'running'
  | 'paused'
  | 'completed'
  | 'stopped'
  | 'blocked'
  | 'error';

export interface PaginationStatus {
  currentPage: number;
  pagesCompleted: number;
  recordsCollected: number;
  newRecords: number;
  duplicateRecords: number;
  estimatedRemaining: number | undefined;
  estimatedRemainingMs: number | undefined;
  operation: string;
  state: PaginationRunState;
}

export interface PaginationDiagnostics {
  strategyUsed: PaginationMode;
  partialPreserved: boolean;
  recoveryHint?: string;
  gateDetected?: AccessGateDetection;
  warnings: string[];
  elapsedMs: number;
}

export interface PaginationControllerOptions {
  strategy: PaginationStrategy;
  rowSelector: string;
  /** Optional custom overrides taking precedence over auto-detected selectors. */
  nextSelector?: string;
  loadMoreSelector?: string;
  scrollContainerSelector?: string;
  maxRecords?: number;
  maxDurationMs?: number;
  quietWindowMs?: number;
  maxWaitMs?: number;
  /** Extracts records from the current document state for a given page index. */
  extractPageRecords: (doc: Document, pageIndex: number) => ExtractedRecord[] | Promise<ExtractedRecord[]>;
  /** Optional fingerprint builder for deduplicating records across pages/batches. */
  getRecordSignature?: (record: ExtractedRecord) => string;
  /** Optional handler when navigation to another URL is required (e.g. full-page reload via SW). */
  onNavigateUrl?: (url: string, nextPage: number) => Promise<Document | null>;
  onStatus?: (status: PaginationStatus) => void;
  onBatch?: (records: ExtractedRecord[], pageIndex: number) => void;
}

export interface PaginationRunResult {
  status: PaginationStatus;
  records: ExtractedRecord[];
  diagnostics: PaginationDiagnostics;
  pendingNavigationUrl?: string;
  error?: string;
}

function defaultRecordSignature(record: ExtractedRecord): string {
  const entries = Object.entries(record.values)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v === null ? '' : String(v)}`);
  return entries.join('|');
}

/**
 * Converts a PaginationStatus snapshot into the shared Layer-4 ExtractionProgress contract.
 */
export function toExtractionProgress(
  sessionId: string,
  status: PaginationStatus,
  maxPages: number,
  elapsedMs: number,
  error?: string
): ExtractionProgress {
  const mappedStatus: ExtractionStatus =
    status.state === 'running'
      ? 'running'
      : status.state === 'paused'
        ? 'paused'
        : status.state === 'completed'
          ? 'completed'
          : status.state === 'stopped'
            ? 'cancelled'
            : status.state === 'blocked' || status.state === 'error'
              ? 'error'
              : 'idle';

  return {
    sessionId,
    status: mappedStatus,
    currentPage: status.currentPage,
    maxPages,
    recordsExtracted: status.recordsCollected,
    uniqueRecords: status.newRecords,
    duplicatesSkipped: status.duplicateRecords,
    elapsedMs,
    estimatedRemainingMs:
      mappedStatus === 'running' || mappedStatus === 'paused'
        ? status.estimatedRemainingMs
        : undefined,
    currentAction: status.operation,
    error
  };
}

/**
 * Coordinates multi-page extraction across Next buttons, Load More buttons,
 * Numbered pagination, URL patterns, Infinite Scroll, and Inner Scroll containers.
 */
export class PaginationController {
  private state: PaginationRunState = 'idle';
  private stopRequested = false;
  private stopAfterCurrentPage = false;
  private pauseResolvers: Array<() => void> = [];
  private sleepWakers: Array<() => void> = [];
  private activeScrollEngine: AutoScrollEngine | null = null;

  private wakeTimers(): void {
    const wakers = this.sleepWakers.splice(0, this.sleepWakers.length);
    for (const wake of wakers) wake();
  }

  private async cancellableSleep(ms: number): Promise<void> {
    if (ms <= 0 || this.stopRequested) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        const idx = this.sleepWakers.indexOf(done);
        if (idx >= 0) this.sleepWakers.splice(idx, 1);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.sleepWakers.push(done);
    });
  }

  getState(): PaginationRunState {
    return this.state;
  }

  pause(): void {
    if (this.state === 'running') {
      this.state = 'paused';
      this.wakeTimers();
      this.activeScrollEngine?.pause();
    }
  }

  resume(): void {
    if (this.state === 'paused') {
      this.state = 'running';
      this.activeScrollEngine?.resume();
      const resolvers = this.pauseResolvers.splice(0, this.pauseResolvers.length);
      for (const r of resolvers) {
        r();
      }
    }
  }

  stop(): void {
    this.stopRequested = true;
    this.wakeTimers();
    this.activeScrollEngine?.stop();
    if (this.state === 'paused') {
      this.resume();
    }
    if (this.state === 'running' || this.state === 'idle') {
      this.state = 'stopped';
    }
  }

  stopNextPage(): void {
    this.stopAfterCurrentPage = true;
    this.wakeTimers();
    this.activeScrollEngine?.stop();
    if (this.state === 'paused') {
      this.resume();
    }
  }

  private async waitIfPaused(): Promise<void> {
    if (this.state !== 'paused') return;
    await new Promise<void>((resolve) => {
      this.pauseResolvers.push(resolve);
    });
  }

  async run(doc: Document, options: PaginationControllerOptions): Promise<PaginationRunResult> {
    this.stopRequested = false;
    this.stopAfterCurrentPage = false;
    this.state = 'running';

    const startedAt = Date.now();
    const strategy = options.strategy;
    const maxPages = Math.max(1, strategy.maxPages || 1);
    const delayMs = Math.max(0, strategy.delayMs ?? 400);
    const quietWindowMs = options.quietWindowMs ?? 250;
    const maxWaitMs = options.maxWaitMs ?? 3000;
    const maxDurationMs = options.maxDurationMs ?? 120_000;
    const signatureFn = options.getRecordSignature ?? defaultRecordSignature;

    const collectedRecords: ExtractedRecord[] = [];
    const seenSignatures = new Set<string>();
    const warnings: string[] = [];

    let currentPage = strategy.startPage ?? 1;
    let pagesCompleted = 0;
    let duplicateRecords = 0;
    let consecutiveDuplicatePages = 0;

    const buildStatus = (operation: string): PaginationStatus => {
      const elapsed = Date.now() - startedAt;
      const avgPerPage = pagesCompleted > 0 ? elapsed / pagesCompleted : undefined;
      const remainingPages = Math.max(0, maxPages - pagesCompleted);
      const estimatedRemainingMs =
        avgPerPage !== undefined && remainingPages > 0
          ? Math.round(avgPerPage * remainingPages)
          : undefined;
      const avgRecordsPerPage =
        pagesCompleted > 0 ? collectedRecords.length / pagesCompleted : undefined;
      const estimatedRemaining =
        avgRecordsPerPage !== undefined && remainingPages > 0
          ? Math.round(avgRecordsPerPage * remainingPages)
          : undefined;

      return {
        currentPage,
        pagesCompleted,
        recordsCollected: collectedRecords.length,
        newRecords: collectedRecords.length,
        duplicateRecords,
        estimatedRemaining,
        estimatedRemainingMs,
        operation,
        state: this.state
      };
    };

    const emitStatus = (operation: string): PaginationStatus => {
      const status = buildStatus(operation);
      options.onStatus?.(status);
      return status;
    };

    const mergeBatch = (batch: ExtractedRecord[], pageIdx: number): number => {
      const fresh: ExtractedRecord[] = [];
      for (const rec of batch) {
        const sig = signatureFn(rec);
        if (seenSignatures.has(sig)) {
          duplicateRecords += 1;
          continue;
        }
        seenSignatures.add(sig);
        const normalizedRec: ExtractedRecord = {
          ...rec,
          pageIndex: pageIdx,
          rowIndex: collectedRecords.length
        };
        collectedRecords.push(normalizedRec);
        fresh.push(normalizedRec);
        if (options.maxRecords !== undefined && collectedRecords.length >= options.maxRecords) {
          break;
        }
      }
      if (fresh.length > 0) {
        options.onBatch?.(fresh, pageIdx);
      }
      return fresh.length;
    };

    try {
      // Check access gate before starting
      const initialGate = detectAccessGate(doc);
      if (initialGate.blocked) {
        this.state = 'blocked';
        const status = emitStatus(initialGate.reason ?? 'Access gate detected');
        return {
          status,
          records: collectedRecords,
          diagnostics: {
            strategyUsed: strategy.mode,
            partialPreserved: false,
            gateDetected: initialGate,
            recoveryHint: 'Sign in or resolve the verification prompt manually, then re-run extraction.',
            warnings,
            elapsedMs: Date.now() - startedAt
          },
          error: initialGate.reason
        };
      }

      // Infinite scroll & inner scroll delegate to AutoScrollEngine and stream batches incrementally
      if (strategy.mode === 'infinite-scroll' || strategy.mode === 'inner-scroll') {
        const scrollEngine = new AutoScrollEngine();
        this.activeScrollEngine = scrollEngine;

        emitStatus(`Starting ${strategy.mode} collection`);

        // Extract initial visible items immediately so UI displays rows right away
        const initialBatch = await options.extractPageRecords(doc, 1);
        mergeBatch(initialBatch, 1);

        let lastStepExtracted = 0;
        const effectiveScrollDurationMs =
          maxDurationMs !== undefined
            ? Math.max(maxDurationMs, maxPages * 3500)
            : maxPages * 5000;

        const scrollResult = await scrollEngine.run(doc, {
          itemSelector: options.rowSelector,
          scrollContainerSelector:
            options.scrollContainerSelector ?? strategy.scrollContainerSelector,
          maxSteps: maxPages,
          maxRecords: options.maxRecords,
          maxScrollDurationMs: effectiveScrollDurationMs,
          scrollStepPx: strategy.scrollStepPx,
          quietWindowMs,
          maxWaitMs,
          delayMs,
          repeatCeiling: strategy.stopOnDuplicateBatch ? 2 : maxPages,
          getItemSignature: defaultItemSignature,
          onProgress: (prog) => {
            if (this.stopRequested || this.state !== 'running') {
              return;
            }
            pagesCompleted = prog.stepIndex;
            currentPage = prog.stepIndex + 1;
            if (prog.stepIndex > lastStepExtracted) {
              lastStepExtracted = prog.stepIndex;
              void Promise.resolve(options.extractPageRecords(doc, currentPage)).then((batch) => {
                if (this.stopRequested || this.state !== 'running') return;
                mergeBatch(batch, currentPage);
                emitStatus(prog.operation);
              });
            } else {
              emitStatus(prog.operation);
            }
          }
        });

        this.activeScrollEngine = null;

        const extracted = await options.extractPageRecords(doc, pagesCompleted + 1);
        mergeBatch(extracted, pagesCompleted + 1);
        pagesCompleted = Math.max(1, scrollResult.stepsCompleted);

        if (scrollResult.state === 'blocked') {
          this.state = 'blocked';
          const status = emitStatus(scrollResult.accessGate?.reason ?? 'Access gate detected');
          return {
            status,
            records: collectedRecords,
            diagnostics: {
              strategyUsed: strategy.mode,
              partialPreserved: collectedRecords.length > 0,
              gateDetected: scrollResult.accessGate,
              recoveryHint:
                'Partial records were preserved. Complete the challenge manually before resuming.',
              warnings,
              elapsedMs: Date.now() - startedAt
            },
            error: scrollResult.accessGate?.reason
          };
        }

        if (scrollResult.state === 'stopped') {
          this.state = 'stopped';
        } else if (scrollResult.state === 'error') {
          this.state = 'error';
        } else {
          this.state = 'completed';
        }

        const status = emitStatus(
          scrollResult.stopReason === 'completed-end-of-feed'
            ? 'Reached end of feed'
            : `Scroll finished (${scrollResult.stopReason})`
        );

        return {
          status,
          records: collectedRecords,
          diagnostics: {
            strategyUsed: strategy.mode,
            partialPreserved: collectedRecords.length > 0,
            warnings,
            elapsedMs: Date.now() - startedAt
          },
          error: scrollResult.error
        };
      }

      // Page-by-page loop (none, next-button, numbered-links, load-more, url-pattern)
      let activeDoc: Document = doc;
      let pendingNavigationUrl: string | undefined;

      for (let pageStep = 0; pageStep < maxPages; pageStep += 1) {
        await this.waitIfPaused();
        if (this.stopRequested) {
          this.state = 'stopped';
          break;
        }
        if (this.stopAfterCurrentPage) {
          this.state = 'completed';
          emitStatus(`Stopped before next page (${collectedRecords.length} records kept)`);
          break;
        }
        if (Date.now() - startedAt >= maxDurationMs) {
          warnings.push('Stopped because maximum pagination duration was reached.');
          this.state = 'completed';
          break;
        }

        const gate = detectAccessGate(activeDoc);
        if (gate.blocked) {
          this.state = 'blocked';
          const status = emitStatus(gate.reason ?? 'Access gate detected');
          return {
            status,
            records: collectedRecords,
            diagnostics: {
              strategyUsed: strategy.mode,
              partialPreserved: collectedRecords.length > 0,
              gateDetected: gate,
              recoveryHint:
                'Partial records collected before the gate were preserved. Resolve verification manually to continue.',
              warnings,
              elapsedMs: Date.now() - startedAt
            },
            error: gate.reason
          };
        }

        emitStatus(`Extracting page ${currentPage}`);
        const pageRecords = await options.extractPageRecords(activeDoc, currentPage);
        const addedCount = mergeBatch(pageRecords, currentPage);
        pagesCompleted += 1;

        if (options.maxRecords !== undefined && collectedRecords.length >= options.maxRecords) {
          this.state = 'completed';
          emitStatus(`Reached record limit (${options.maxRecords})`);
          break;
        }

        if (addedCount === 0 && pageStep > 0) {
          consecutiveDuplicatePages += 1;
          if (strategy.stopOnDuplicateBatch && consecutiveDuplicatePages >= 1) {
            warnings.push(`Stopped at page ${currentPage}: no new unique records found.`);
            this.state = 'completed';
            break;
          }
        } else {
          consecutiveDuplicatePages = 0;
        }

        if (strategy.mode === 'none' || pageStep >= maxPages - 1) {
          this.state = 'completed';
          break;
        }

        if (detectEndOfFeedMarker(activeDoc)) {
          this.state = 'completed';
          break;
        }

        // Request pacing before triggering next page transition
        if (delayMs > 0) {
          emitStatus(`Pacing ${delayMs}ms before page ${currentPage + 1}`);
          await this.cancellableSleep(delayMs);
        }

        await this.waitIfPaused();
        if (this.stopRequested) {
          this.state = 'stopped';
          break;
        }
        if (this.stopAfterCurrentPage) {
          this.state = 'completed';
          emitStatus(`Stopped before next page (${collectedRecords.length} records kept)`);
          break;
        }

        // URL pattern strategy
        if (strategy.mode === 'url-pattern' && strategy.urlPattern) {
          const nextNum = currentPage + 1;
          const nextUrl = strategy.urlPattern.replace(/\{(?:page|n)\}/gi, String(nextNum));
          if (options.onNavigateUrl) {
            emitStatus(`Loading ${nextUrl}`);
            const nextDoc = await options.onNavigateUrl(nextUrl, nextNum);
            if (!nextDoc) {
              warnings.push(`Navigation to ${nextUrl} returned empty document; preserving partial records.`);
              this.state = 'completed';
              break;
            }
            activeDoc = nextDoc;
            currentPage = nextNum;
            continue;
          } else {
            pendingNavigationUrl = nextUrl;
            this.state = 'completed';
            break;
          }
        }

        // Resolve control element (custom override -> strategy selector -> auto-detector)
        const detection = detectPagination(activeDoc, {
          nextSelector: options.nextSelector,
          loadMoreSelector: options.loadMoreSelector,
          scrollContainerSelector: options.scrollContainerSelector
        });

        const explicitOverride =
          strategy.mode === 'load-more' ? options.loadMoreSelector : options.nextSelector;

        const candidateSelectors: string[] = [];
        if (explicitOverride) {
          candidateSelectors.push(explicitOverride);
        } else if (strategy.mode === 'load-more') {
          if (strategy.selector) candidateSelectors.push(strategy.selector);
          const detectedLoadMore = detection.candidates.find(
            (c) => c.mode === 'load-more' && !c.disabled
          )?.selector;
          if (detectedLoadMore) candidateSelectors.push(detectedLoadMore);
        } else if (strategy.mode === 'numbered-links') {
          const detectedNum = detection.candidates.find(
            (c) => c.mode === 'numbered-links' && !c.disabled
          )?.selector;
          if (detectedNum) candidateSelectors.push(detectedNum);
          if (strategy.selector) candidateSelectors.push(strategy.selector);
          if (detection.nextElementSelector) candidateSelectors.push(detection.nextElementSelector);
        } else {
          if (strategy.selector) candidateSelectors.push(strategy.selector);
          if (detection.nextElementSelector) candidateSelectors.push(detection.nextElementSelector);
        }

        let controlSelector: string | undefined;
        let controlEl: Element | null = null;
        for (const sel of candidateSelectors) {
          const el = safeQuerySelector(activeDoc, sel);
          if (el && !isControlDisabled(el)) {
            controlSelector = sel;
            controlEl = el;
            break;
          }
        }

        if (!controlSelector || !controlEl) {
          this.state = 'completed';
          break;
        }

        // Check if this is an anchor with a real cross-page href and onNavigateUrl handler
        const href = controlEl.getAttribute('href');
        const isHashOrVoidHref = !href || href === '#' || href.startsWith('javascript:');
        if (controlEl.tagName.toLowerCase() === 'a' && !isHashOrVoidHref && options.onNavigateUrl) {
          const base = activeDoc.location?.href ?? activeDoc.baseURI;
          let resolvedHref = href;
          try {
            resolvedHref = base ? new URL(href, base).toString() : href;
          } catch {
            resolvedHref = href;
          }
          emitStatus(`Navigating to page ${currentPage + 1}`);
          const nextDoc = await options.onNavigateUrl(resolvedHref, currentPage + 1);
          if (!nextDoc) {
            warnings.push(`Navigation to ${resolvedHref} failed; partial records preserved.`);
            this.state = 'error';
            return {
              status: emitStatus('Navigation failed; partial records preserved'),
              records: collectedRecords,
              diagnostics: {
                strategyUsed: strategy.mode,
                partialPreserved: collectedRecords.length > 0,
                recoveryHint: `Retry or inspect URL ${resolvedHref}. ${collectedRecords.length} records saved.`,
                warnings,
                elapsedMs: Date.now() - startedAt
              },
              error: `Failed to load ${resolvedHref}`
            };
          }
          activeDoc = nextDoc;
          currentPage += 1;
          continue;
        }

        // In-page click (Load More button, SPA Next button, or JS-intercepted link)
        const observeRoot = activeDoc.body ?? activeDoc.documentElement;
        const stabilization = waitForDomStabilization(observeRoot, {
          quietWindowMs,
          maxWaitMs,
          shouldAbort: () => this.stopRequested
        });

        emitStatus(`Triggering pagination control (${controlSelector})`);
        if (controlEl instanceof HTMLElement || typeof (controlEl as HTMLElement).click === 'function') {
          (controlEl as HTMLElement).click();
        } else {
          const EventCtor = activeDoc.defaultView?.MouseEvent ?? globalThis.MouseEvent;
          if (typeof EventCtor === 'function') {
            controlEl.dispatchEvent(new EventCtor('click', { bubbles: true, cancelable: true }));
          }
        }

        const outcome = await stabilization;
        if (outcome.mutationsObserved === 0 && controlEl.tagName.toLowerCase() === 'a' && !isHashOrVoidHref) {
          // Cross-page navigation needed when click didn't mutate SPA DOM
          const base = activeDoc.location?.href ?? activeDoc.baseURI;
          try {
            pendingNavigationUrl = base ? new URL(href, base).toString() : href;
          } catch {
            pendingNavigationUrl = href;
          }
          this.state = 'completed';
          break;
        }

        if (strategy.waitForSelector) {
          const waitedEl = safeQuerySelector(activeDoc, strategy.waitForSelector);
          if (!waitedEl) {
            warnings.push(`Selector "${strategy.waitForSelector}" did not appear after page action.`);
          }
        }

        currentPage += 1;
      }

      if (this.state === 'running') {
        this.state = 'completed';
      }

      const finalOperation =
        this.state === 'stopped'
          ? 'Stopped by user; partial records preserved'
          : pendingNavigationUrl
            ? `Loading page ${currentPage + 1}...`
            : `Completed ${pagesCompleted} page(s), ${collectedRecords.length} record(s)`;

      const finalStatus = pendingNavigationUrl
        ? buildStatus(finalOperation)
        : emitStatus(finalOperation);

      return {
        status: finalStatus,
        records: collectedRecords,
        pendingNavigationUrl,
        diagnostics: {
          strategyUsed: strategy.mode,
          partialPreserved: collectedRecords.length > 0 && this.state !== 'completed',
          warnings,
          elapsedMs: Date.now() - startedAt
        }
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.state = 'error';
      const status = emitStatus(`Error: ${message}`);
      return {
        status,
        records: collectedRecords,
        diagnostics: {
          strategyUsed: strategy.mode,
          partialPreserved: collectedRecords.length > 0,
          recoveryHint: `Preserved ${collectedRecords.length} record(s) collected before error: ${message}`,
          warnings,
          elapsedMs: Date.now() - startedAt
        },
        error: message
      };
    }
  }
}
