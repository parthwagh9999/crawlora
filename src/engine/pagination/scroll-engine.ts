import {
  isScrollableElement,
  normalizeWhitespace,
  safeQuerySelector,
  safeQuerySelectorAll
} from '@/utils/dom-utils';
import {
  detectAccessGate,
  detectEndOfFeedMarker,
  findScrollableContainers,
  type AccessGateDetection
} from './pagination-detector';

export type ScrollEngineState =
  | 'idle'
  | 'running'
  | 'paused'
  | 'completed'
  | 'stopped'
  | 'blocked'
  | 'error';

export interface ScrollBatchEvent {
  stepIndex: number;
  totalItemsSeen: number;
  newItemsCount: number;
  duplicateItemsCount: number;
  newElements: Element[];
}

export interface ScrollProgressEvent {
  state: ScrollEngineState;
  stepIndex: number;
  totalItemsSeen: number;
  newItemsTotal: number;
  duplicateItemsTotal: number;
  elapsedMs: number;
  operation: string;
}

export interface ScrollEngineOptions {
  /** Selector for repeating item rows/cards inside the feed. */
  itemSelector: string;
  /** Optional explicit scrollable container selector; falls back to auto-detect or window. */
  scrollContainerSelector?: string;
  /** Maximum scroll steps (analogous to maxPages). Default: 25. */
  maxSteps?: number;
  /** Stop once at least this many unique items have been observed. */
  maxRecords?: number;
  /** Maximum total duration in ms for the scroll run. Default: 60000. */
  maxScrollDurationMs?: number;
  /** Distance per smooth scroll sub-step in px. Default: 480. */
  scrollStepPx?: number;
  /** Number of smooth micro-steps per batch scroll. Default: 3. */
  smoothSubSteps?: number;
  /** Delay between micro-steps in ms. Default: 35. */
  subStepDelayMs?: number;
  /** Quiet window after the last DOM mutation before considering DOM stabilized. Default: 260. */
  quietWindowMs?: number;
  /** Maximum time to wait for DOM mutations after a scroll step. Default: 3000. */
  maxWaitMs?: number;
  /** Minimum delay between scroll batches (request pacing). Default: 200. */
  delayMs?: number;
  /** Consecutive steps with zero new unique items before stopping. Default: 2. */
  repeatCeiling?: number;
  /** Custom item identity function; defaults to normalized text + primary link/id. */
  getItemSignature?: (el: Element) => string;
  onBatch?: (event: ScrollBatchEvent) => void;
  onProgress?: (event: ScrollProgressEvent) => void;
}

export interface ScrollEngineResult {
  state: ScrollEngineState;
  stepsCompleted: number;
  totalItemsSeen: number;
  newItemsTotal: number;
  duplicateItemsTotal: number;
  elapsedMs: number;
  stopReason:
    | 'completed-end-of-feed'
    | 'max-steps'
    | 'max-records'
    | 'max-duration'
    | 'repeat-ceiling'
    | 'stopped-by-user'
    | 'access-gate'
    | 'error';
  accessGate?: AccessGateDetection;
  error?: string;
  matchedElements: Element[];
}

export interface DomStabilityOptions {
  quietWindowMs: number;
  maxWaitMs: number;
  pollIntervalMs?: number;
  shouldAbort?: () => boolean;
}

export interface DomStabilityOutcome {
  mutationsObserved: number;
  settledReason: 'quiet-window' | 'max-wait' | 'aborted';
  waitedMs: number;
}

/**
 * Computes a deterministic fingerprint for a DOM item element to detect repeats vs new items.
 */
export function defaultItemSignature(el: Element): string {
  const explicitId =
    el.getAttribute('data-id') ||
    el.getAttribute('data-asin') ||
    el.getAttribute('data-sku') ||
    el.getAttribute('data-jk') ||
    el.getAttribute('id') ||
    '';
  const anchor = el.tagName.toLowerCase() === 'a' ? el : safeQuerySelector(el, 'a[href]');
  const href = anchor?.getAttribute('href') ?? '';
  const text = normalizeWhitespace(el.textContent ?? '').slice(0, 180);
  return `${explicitId}::${href}::${text}`;
}

/**
 * Waits for DOM mutations inside `target` to stabilize using MutationObserver + a quiet window
 * bounded by `maxWaitMs`. Avoids fixed blind sleeps while preventing infinite hangs.
 */
export function waitForDomStabilization(
  target: Node,
  options: DomStabilityOptions
): Promise<DomStabilityOutcome> {
  const quietWindowMs = Math.max(20, options.quietWindowMs);
  const maxWaitMs = Math.max(quietWindowMs, options.maxWaitMs);
  const startedAt = Date.now();

  return new Promise((resolve) => {
    let settled = false;
    let mutationsObserved = 0;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    let maxTimer: ReturnType<typeof setTimeout> | undefined;
    let abortTimer: ReturnType<typeof setInterval> | undefined;
    let observer: MutationObserver | undefined;

    const finish = (reason: DomStabilityOutcome['settledReason']): void => {
      if (settled) return;
      settled = true;
      if (quietTimer !== undefined) clearTimeout(quietTimer);
      if (maxTimer !== undefined) clearTimeout(maxTimer);
      if (abortTimer !== undefined) clearInterval(abortTimer);
      observer?.disconnect();
      resolve({
        mutationsObserved,
        settledReason: reason,
        waitedMs: Date.now() - startedAt
      });
    };

    const scheduleQuietReset = (): void => {
      if (quietTimer !== undefined) clearTimeout(quietTimer);
      quietTimer = setTimeout(() => {
        finish('quiet-window');
      }, quietWindowMs);
    };

    const MutationObsCtor =
      target.ownerDocument?.defaultView?.MutationObserver ?? globalThis.MutationObserver;

    if (typeof MutationObsCtor === 'function') {
      observer = new MutationObsCtor((records) => {
        if (records.length === 0) return;
        mutationsObserved += records.length;
        scheduleQuietReset();
      });
      observer.observe(target, {
        childList: true,
        subtree: true,
        attributes: false
      });
    }

    // Initial quiet window starts immediately; any mutation resets it until maxWaitMs expires.
    scheduleQuietReset();

    maxTimer = setTimeout(() => {
      finish('max-wait');
    }, maxWaitMs);

    if (options.shouldAbort) {
      abortTimer = setInterval(() => {
        if (options.shouldAbort?.()) {
          finish('aborted');
        }
      }, options.pollIntervalMs ?? 50);
    }
  });
}

/**
 * Resolves the scroll target (inner scrollable element or document viewport).
 */
export function resolveScrollTarget(
  doc: Document,
  explicitSelector?: string
): { type: 'element'; element: Element } | { type: 'window'; win: Window } {
  if (explicitSelector) {
    const el = safeQuerySelector(doc, explicitSelector);
    if (el) {
      return { type: 'element', element: el };
    }
  }

  const detected = findScrollableContainers(doc);
  const firstScrollable = detected.find((el) => isScrollableElement(el));
  if (firstScrollable) {
    return { type: 'element', element: firstScrollable };
  }

  const win = doc.defaultView ?? globalThis.window;
  return { type: 'window', win };
}

/**
 * Smooth stepped Auto-Scroll Engine supporting window and inner scrollable containers,
 * MutationObserver DOM stabilization, pause/resume/stop, and repeat/limit guards.
 */
export class AutoScrollEngine {
  private state: ScrollEngineState = 'idle';
  private pauseResolvers: Array<() => void> = [];
  private sleepWakers: Array<() => void> = [];
  private stopRequested = false;

  private wakeTimers(): void {
    const wakers = this.sleepWakers.splice(0, this.sleepWakers.length);
    for (const wake of wakers) wake();
  }

  private async cancellableDelay(ms: number): Promise<void> {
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

  getState(): ScrollEngineState {
    return this.state;
  }

  pause(): void {
    if (this.state === 'running') {
      this.state = 'paused';
      this.wakeTimers();
    }
  }

  resume(): void {
    if (this.state === 'paused') {
      this.state = 'running';
      const resolvers = this.pauseResolvers.splice(0, this.pauseResolvers.length);
      for (const resolve of resolvers) {
        resolve();
      }
    }
  }

  stop(): void {
    this.stopRequested = true;
    this.wakeTimers();
    if (this.state === 'paused') {
      this.resume();
    }
    if (this.state === 'running' || this.state === 'idle') {
      this.state = 'stopped';
    }
  }

  private async waitIfPaused(): Promise<void> {
    if (this.state !== 'paused') return;
    await new Promise<void>((resolve) => {
      this.pauseResolvers.push(resolve);
    });
  }

  private async performSteppedScroll(
    doc: Document,
    target: { type: 'element'; element: Element } | { type: 'window'; win: Window },
    configuredStepPx: number | undefined,
    subSteps: number,
    subStepDelayMs: number
  ): Promise<{ moved: boolean; nearBottom: boolean }> {
    const safeSubSteps = Math.max(1, subSteps);

    if (target.type === 'element') {
      const el = target.element;
      const beforeTop = el.scrollTop;
      const initialMaxTop = Math.max(0, el.scrollHeight - el.clientHeight);
      const remaining = Math.max(0, initialMaxTop - beforeTop);
      const stepPx =
        configuredStepPx ?? Math.max(remaining, el.clientHeight || 800);
      const perStep = Math.max(80, Math.ceil(stepPx / safeSubSteps));

      for (let i = 0; i < safeSubSteps; i += 1) {
        await this.waitIfPaused();
        if (this.stopRequested) break;
        const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
        const isLastSubStep = i === safeSubSteps - 1 && configuredStepPx === undefined;
        const nextTop = isLastSubStep && maxTop > 0
          ? maxTop
          : maxTop > 0
            ? Math.min(maxTop, el.scrollTop + perStep)
            : el.scrollTop + perStep;
        if (typeof el.scrollTo === 'function') {
          try {
            el.scrollTo({ top: nextTop, behavior: 'auto' });
          } catch {
            el.scrollTop = nextTop;
          }
        }
        el.scrollTop = nextTop;
        const EventCtor = doc.defaultView?.Event ?? globalThis.Event;
        if (typeof EventCtor === 'function') {
          el.dispatchEvent(new EventCtor('scroll', { bubbles: false }));
        }
        if (i < safeSubSteps - 1) {
          await this.cancellableDelay(subStepDelayMs);
        }
      }
      const nearBottom =
        el.scrollHeight <= el.clientHeight || el.scrollTop + el.clientHeight >= el.scrollHeight - 80;
      const moved = el.scrollTop > beforeTop;
      return { moved, nearBottom };
    }

    const win = target.win;
    const scrollEl = doc.scrollingElement ?? doc.documentElement ?? doc.body;
    const beforeY = win?.scrollY ?? scrollEl?.scrollTop ?? 0;
    const viewportH = win?.innerHeight || scrollEl?.clientHeight || 800;
    const initialTotalH = scrollEl?.scrollHeight || doc.body?.scrollHeight || 0;
    const initialMaxY = initialTotalH > viewportH ? initialTotalH - viewportH : 0;
    const remainingY = Math.max(0, initialMaxY - beforeY);
    const stepPx = configuredStepPx ?? Math.max(remainingY, viewportH);
    const perStep = Math.max(80, Math.ceil(stepPx / safeSubSteps));

    for (let i = 0; i < safeSubSteps; i += 1) {
      await this.waitIfPaused();
      if (this.stopRequested) break;
      const currY = win?.scrollY ?? scrollEl?.scrollTop ?? 0;
      const liveTotalH = scrollEl?.scrollHeight || doc.body?.scrollHeight || 0;
      const maxY = liveTotalH > viewportH ? liveTotalH - viewportH : 0;
      const isLastSubStep = i === safeSubSteps - 1 && configuredStepPx === undefined;
      const nextY = isLastSubStep && maxY > 0
        ? maxY
        : maxY > 0
          ? Math.min(maxY, currY + perStep)
          : currY + perStep;
      if (win && typeof win.scrollTo === 'function') {
        try {
          win.scrollTo(0, nextY);
        } catch {
          // Ignore JSDOM unimplemented scrollTo
        }
      }
      if (scrollEl) {
        scrollEl.scrollTop = nextY;
      }
      if (win && typeof win.dispatchEvent === 'function') {
        const EventCtor = doc.defaultView?.Event ?? globalThis.Event;
        if (typeof EventCtor === 'function') {
          win.dispatchEvent(new EventCtor('scroll'));
        }
      }
      if (i < safeSubSteps - 1) {
        await this.cancellableDelay(subStepDelayMs);
      }
    }

    const afterY = win?.scrollY ?? scrollEl?.scrollTop ?? 0;
    const afterTotalH = scrollEl?.scrollHeight || doc.body?.scrollHeight || 0;
    const nearBottom =
      afterTotalH <= viewportH || afterY + viewportH >= afterTotalH - 80;
    const moved = afterY > beforeY || afterTotalH <= viewportH;
    return { moved, nearBottom };
  }

  /**
   * Executes stepped auto-scroll until end-of-feed, repeat ceiling, limits, or stop.
   */
  async run(doc: Document, options: ScrollEngineOptions): Promise<ScrollEngineResult> {
    this.stopRequested = false;
    this.state = 'running';

    const startedAt = Date.now();
    const maxSteps = options.maxSteps ?? 25;
    const maxDurationMs = options.maxScrollDurationMs ?? 60_000;
    const scrollStepPx = options.scrollStepPx;
    const smoothSubSteps = options.smoothSubSteps ?? 3;
    const subStepDelayMs = options.subStepDelayMs ?? 30;
    const quietWindowMs = options.quietWindowMs ?? 250;
    const maxWaitMs = options.maxWaitMs ?? 2500;
    const paceDelayMs = options.delayMs ?? 150;
    const repeatCeiling = options.repeatCeiling ?? 2;
    const signatureFn = options.getItemSignature ?? defaultItemSignature;

    const seenSignatures = new Set<string>();
    const collectedElements: Element[] = [];
    let newItemsTotal = 0;
    let duplicateItemsTotal = 0;
    let stepsCompleted = 0;
    let consecutiveEmptySteps = 0;

    const emitProgress = (operation: string): void => {
      options.onProgress?.({
        state: this.state,
        stepIndex: stepsCompleted,
        totalItemsSeen: collectedElements.length,
        newItemsTotal,
        duplicateItemsTotal,
        elapsedMs: Date.now() - startedAt,
        operation
      });
    };

    const collectCurrentItems = (stepIndex: number): ScrollBatchEvent => {
      const nodes = safeQuerySelectorAll(doc, options.itemSelector);
      const newElements: Element[] = [];
      let dupesInPass = 0;

      for (const node of nodes) {
        const sig = signatureFn(node);
        if (seenSignatures.has(sig)) {
          dupesInPass += 1;
          continue;
        }
        seenSignatures.add(sig);
        collectedElements.push(node);
        newElements.push(node);
      }

      newItemsTotal += newElements.length;
      if (stepIndex > 0 && newElements.length === 0 && nodes.length > 0) {
        duplicateItemsTotal += dupesInPass;
      }

      const batch: ScrollBatchEvent = {
        stepIndex,
        totalItemsSeen: collectedElements.length,
        newItemsCount: newElements.length,
        duplicateItemsCount: dupesInPass,
        newElements
      };
      options.onBatch?.(batch);
      return batch;
    };

    try {
      const initialGate = detectAccessGate(doc);
      if (initialGate.blocked) {
        this.state = 'blocked';
        return {
          state: this.state,
          stepsCompleted: 0,
          totalItemsSeen: 0,
          newItemsTotal: 0,
          duplicateItemsTotal: 0,
          elapsedMs: Date.now() - startedAt,
          stopReason: 'access-gate',
          accessGate: initialGate,
          matchedElements: []
        };
      }

      // Collect initial viewport items (step 0)
      collectCurrentItems(0);
      emitProgress('Collected initial viewport items');

      if (options.maxRecords !== undefined && collectedElements.length >= options.maxRecords) {
        this.state = 'completed';
        return {
          state: this.state,
          stepsCompleted: 0,
          totalItemsSeen: collectedElements.length,
          newItemsTotal,
          duplicateItemsTotal,
          elapsedMs: Date.now() - startedAt,
          stopReason: 'max-records',
          matchedElements: collectedElements.slice(0, options.maxRecords)
        };
      }

      const target = resolveScrollTarget(doc, options.scrollContainerSelector);
      const observeRoot: Node =
        target.type === 'element' ? target.element : (doc.body ?? doc.documentElement);

      while (stepsCompleted < maxSteps) {
        await this.waitIfPaused();
        if (this.stopRequested) {
          this.state = 'stopped';
          return {
            state: this.state,
            stepsCompleted,
            totalItemsSeen: collectedElements.length,
            newItemsTotal,
            duplicateItemsTotal,
            elapsedMs: Date.now() - startedAt,
            stopReason: 'stopped-by-user',
            matchedElements: collectedElements
          };
        }

        if (Date.now() - startedAt >= maxDurationMs) {
          this.state = 'completed';
          return {
            state: this.state,
            stepsCompleted,
            totalItemsSeen: collectedElements.length,
            newItemsTotal,
            duplicateItemsTotal,
            elapsedMs: Date.now() - startedAt,
            stopReason: 'max-duration',
            matchedElements: collectedElements
          };
        }

        stepsCompleted += 1;
        emitProgress(`Scrolling batch ${stepsCompleted} of ${maxSteps}`);

        const stabilizationPromise = waitForDomStabilization(observeRoot, {
          quietWindowMs,
          maxWaitMs,
          shouldAbort: () => this.stopRequested || this.state === 'paused'
        });

        const scrollOutcome = await this.performSteppedScroll(
          doc,
          target,
          scrollStepPx,
          smoothSubSteps,
          subStepDelayMs
        );
        await stabilizationPromise;
        await this.waitIfPaused();

        if (this.stopRequested) {
          this.state = 'stopped';
          return {
            state: this.state,
            stepsCompleted,
            totalItemsSeen: collectedElements.length,
            newItemsTotal,
            duplicateItemsTotal,
            elapsedMs: Date.now() - startedAt,
            stopReason: 'stopped-by-user',
            matchedElements: collectedElements
          };
        }

        const gate = detectAccessGate(doc);
        if (gate.blocked) {
          this.state = 'blocked';
          return {
            state: this.state,
            stepsCompleted,
            totalItemsSeen: collectedElements.length,
            newItemsTotal,
            duplicateItemsTotal,
            elapsedMs: Date.now() - startedAt,
            stopReason: 'access-gate',
            accessGate: gate,
            matchedElements: collectedElements
          };
        }

        const batch = collectCurrentItems(stepsCompleted);
        emitProgress(`Batch ${stepsCompleted}: +${batch.newItemsCount} new items`);

        if (options.maxRecords !== undefined && collectedElements.length >= options.maxRecords) {
          this.state = 'completed';
          return {
            state: this.state,
            stepsCompleted,
            totalItemsSeen: collectedElements.length,
            newItemsTotal,
            duplicateItemsTotal,
            elapsedMs: Date.now() - startedAt,
            stopReason: 'max-records',
            matchedElements: collectedElements.slice(0, options.maxRecords)
          };
        }

        if (batch.newItemsCount === 0) {
          if (detectEndOfFeedMarker(doc)) {
            this.state = 'completed';
            return {
              state: this.state,
              stepsCompleted,
              totalItemsSeen: collectedElements.length,
              newItemsTotal,
              duplicateItemsTotal,
              elapsedMs: Date.now() - startedAt,
              stopReason: 'completed-end-of-feed',
              matchedElements: collectedElements
            };
          }
          if (scrollOutcome.nearBottom || !scrollOutcome.moved) {
            consecutiveEmptySteps += 1;
          }
          if (consecutiveEmptySteps >= repeatCeiling) {
            this.state = 'completed';
            return {
              state: this.state,
              stepsCompleted,
              totalItemsSeen: collectedElements.length,
              newItemsTotal,
              duplicateItemsTotal,
              elapsedMs: Date.now() - startedAt,
              stopReason: 'repeat-ceiling',
              matchedElements: collectedElements
            };
          }
        } else {
          consecutiveEmptySteps = 0;
        }

        if (detectEndOfFeedMarker(doc)) {
          this.state = 'completed';
          return {
            state: this.state,
            stepsCompleted,
            totalItemsSeen: collectedElements.length,
            newItemsTotal,
            duplicateItemsTotal,
            elapsedMs: Date.now() - startedAt,
            stopReason: 'completed-end-of-feed',
            matchedElements: collectedElements
          };
        }

        await this.cancellableDelay(paceDelayMs);
      }

      this.state = 'completed';
      return {
        state: this.state,
        stepsCompleted,
        totalItemsSeen: collectedElements.length,
        newItemsTotal,
        duplicateItemsTotal,
        elapsedMs: Date.now() - startedAt,
        stopReason: 'max-steps',
        matchedElements: collectedElements
      };
    } catch (err) {
      this.state = 'error';
      return {
        state: this.state,
        stepsCompleted,
        totalItemsSeen: collectedElements.length,
        newItemsTotal,
        duplicateItemsTotal,
        elapsedMs: Date.now() - startedAt,
        stopReason: 'error',
        error: err instanceof Error ? err.message : String(err),
        matchedElements: collectedElements
      };
    }
  }
}
