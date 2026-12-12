export {
  detectAccessGate,
  detectEndOfFeedMarker,
  detectPagination,
  findScrollableContainers,
  inferCurrentPageNumber,
  isControlDisabled,
  type AccessGateDetection,
  type AccessGateKind,
  type DetectedPagination,
  type PaginationCandidate,
  type PaginationDetectOptions
} from './pagination-detector';

export {
  AutoScrollEngine,
  defaultItemSignature,
  resolveScrollTarget,
  waitForDomStabilization,
  type DomStabilityOptions,
  type DomStabilityOutcome,
  type ScrollBatchEvent,
  type ScrollEngineOptions,
  type ScrollEngineResult,
  type ScrollEngineState,
  type ScrollProgressEvent
} from './scroll-engine';

export {
  PaginationController,
  toExtractionProgress,
  type PaginationControllerOptions,
  type PaginationDiagnostics,
  type PaginationRunResult,
  type PaginationRunState,
  type PaginationStatus
} from './pagination-controller';
