# Crawlora Architecture

Crawlora is a local-first Chrome Manifest V3 extension for detecting, extracting, cleaning, validating, and exporting structured web data directly in the browser. Every core capability runs deterministically on the client without external network calls or remote processing dependencies.

## Design Principles

- **100% Local Execution**: Page inspection, schema inference, pagination, data cleaning, quality scoring, and file generation all run inside the browser.
- **Strict MV3 Isolation**: UI surfaces (`popup.html`, `sidepanel.html`, `options.html`), the background service worker (`service-worker.js`), and the webpage content script (`content-script.js`) communicate exclusively through typed `CRAWLORA_*` runtime messages.
- **Self-Contained Content Script**: `content-script.js` is compiled as a standalone classic IIFE bundle with zero external module imports, ensuring reliable execution via both `manifest.json` `content_scripts` and on-demand `chrome.scripting.executeScript`.
- **Single-Source Contracts**: All layers share strict TypeScript definitions in `src/types/index.ts` and pure DOM primitives in `src/utils/dom-utils.ts`.

---

## 10-Layer Architecture

### Layer 1: Page & DOM Inspection (`src/content/`)
- Scans active DOM subtrees for standard HTML `<table>` elements (with or without `<thead>`), `colspan`/`rowspan` matrices, CSS Grid tables, Flexbox pseudo-tables, ARIA `role="table"` / `role="grid"` structures, repeating card lists, and scrollable inner containers.
- Scores candidate structures (`DetectedTable.confidence` 0–100) by layout region (`main`, `sidebar`, `header`, `footer`, `modal`, `scrollable`), row regularity, and field density.
- Extracts embedded structured metadata (`JSON-LD`, `Microdata`, `Open Graph`, and `<meta>` blocks) into `StructuredDataBlock` records.
- Produces `PageInspectionResult` with inferred `FieldSchema[]`, preview rows, and recommended primary table.

### Layer 2: Visual Selector & Schema Builder (`src/content/`, `src/ui/`)
- Interactive element picker (`SelectorPickMode`: `container`, `row`, `field`, `next-button`, `load-more`, `expand-button`).
- Computes resilient CSS selectors via `generateUniqueSelector` and `generateRelativeSelector`, ignoring transient state/utility classes.
- Lets users toggle fields, rename columns, switch extraction attributes (`text`, `innerText`, `href`, `src`, `alt`, `title`, `value`, `data`, `outerHTML`), and override inferred `FieldDataType`.

### Layer 3: Pagination & Scroll Orchestration (`src/content/`)
- Supports 7 `PaginationMode` strategies:
  - `none` (single view)
  - `next-button` (clicks next page control and waits for DOM update)
  - `numbered-links` (walks sequential page links)
  - `load-more` (clicks incremental append buttons)
  - `infinite-scroll` (scrolls document viewport to trigger lazy batches)
  - `inner-scroll` (scrolls overflow container elements)
  - `url-pattern` (iterates parameterized URLs such as `?page={n}`)
- Enforces configurable `maxPages`, `delayMs`, `waitForSelector`, and `stopOnDuplicateBatch` guards.

### Layer 4: Core Extraction Engine (`src/content/`)
- Executes `ExtractionConfig` against the active page, optionally expanding accordion/detail rows (`expandSelector`) before reading cells.
- Handles lazy-loaded images (`data-src`, `data-lazy-src`, `data-original`, `srcset`), hidden columns (`includeHiddenColumns`), and missing cells cleanly.
- Streams `CRAWLORA_EXTRACTION_BATCH` and `CRAWLORA_EXTRACTION_PROGRESS` updates and supports pause, resume, and stop controls.

### Layer 5: Local Data Cleaning & Quality Analysis (`src/cleaning/` / `src/core/`)
- Applies composable `CleaningRuleConfig` pipelines per field or across all fields (`trim-whitespace`, `collapse-spaces`, `strip-html`, `normalize-currency`, `parse-number`, `normalize-date`, `normalize-phone`, `extract-email`, `extract-rating`, `extract-url`, `regex-replace`, `case-transform`, `default-value`, `remove-empty-rows`, `deduplicate`).
- Computes `DataQualitySummary` and per-field `FieldQualityMetrics` (completeness ratio, unique count, inferred type, sample warnings, and composite 0–100 `qualityScore`).

### Layer 6: Workflow & Recipe Automation (`src/workflows/`)
- Ships 20 built-in deterministic `WorkflowDefinition` presets spanning e-commerce catalogs, product reviews, price comparison, business directories, restaurants, job boards, real estate, data tables, paginated lists, infinite feeds, JSON-LD blocks, contact leads, news articles, forum threads, financial tables, academic citations, event calendars, image galleries, FAQ accordions, and social profiles.
- Supports user-authored custom workflows with URL-pattern matching, reusable field mappings, cleaning rules, and default export formats.

### Layer 7: Session & Storage Persistence (`src/background/`, `src/storage/`)
- Persists `ExtractionSession` objects and lightweight `SessionSummary` indexes in `chrome.storage.local` (leveraging `unlimitedStorage`).
- Tracks session lifecycle (`idle`, `inspecting`, `running`, `paused`, `completed`, `cancelled`, `error`) and enforces `maxStoredSessions` retention limits.

### Layer 8: Multi-Format Export Engine (`src/export/`)
- Converts extracted and cleaned records into 8 formats (`ExportFormat`):
  - `csv` (RFC 4180 escaping with optional UTF-8 BOM)
  - `tsv` (tab-delimited)
  - `txt` (custom-delimited or formatted plain text)
  - `json` (compact or pretty-printed JSON)
  - `xlsx` (native Excel workbooks via `exceljs` with freeze panes and auto-filters)
  - `html` (standalone styled HTML table document)
  - `xml` (well-formed XML with configurable root/row tags)
  - `md` (GitHub-Flavored Markdown table)
- Delivers files locally via `chrome.downloads` or browser Blob downloads.

### Layer 9: Extension Settings & Preferences (`src/ui/options/`, `src/storage/`)
- Manages `AppSettings` (`theme`, `defaultExportFormat`, `defaultMaxPages`, `defaultPageDelayMs`, `autoDetectOnOpen`, `highlightDetectedTables`, `autoCleanWhitespace`, `autoDeduplicate`, `maxStoredSessions`, `maxPreviewRows`, `includeUtf8BomInCsv`, `confirmBeforeClear`).
- Synchronizes theme (`system`, `light`, `dark`) and defaults across Popup, Side Panel, and Options pages.

### Layer 10: Chrome Runtime Messaging & Surface Orchestration (`src/background/`, `src/ui/`)
- Coordinates all communication across Popup (`popup.html`), Side Panel (`sidepanel.html`), Options (`options.html`), Background Service Worker (`service-worker.js`), and Content Script (`content-script.js`) via the `CrawloraMessage` union (`CRAWLORA_*`).
- Automatically injects `content-script.js` into active tabs on demand when not yet attached, and routes progress events back to open UI views.

---

## Build & Bundle Topology

```text
crawlora/
├── manifest.json              # MV3 manifest (copied to dist/)
├── icons/                     # 16, 48, 128 PNG icons (copied to dist/icons/)
├── popup.html                 # Quick inspection & one-click extract/export UI
├── sidepanel.html             # Full 10-view extraction workspace
├── viewer.html                # Detached large Data Viewer window
├── options.html               # Global preferences & custom workflow management
├── vite.config.ts             # Multi-entry UI build + self-contained SW & IIFE content script
├── src/
│   ├── types/index.ts         # Shared 10-layer TypeScript contracts
│   ├── utils/dom-utils.ts     # Pure DOM, selector, visibility, and URL utilities
│   ├── background/            # MV3 service worker & session/settings orchestration
│   ├── content/               # Content script message hub & extraction runner
│   ├── engine/                # Overlay UI, table finder, picker, extractor, detector, pagination, cleaner, enricher
│   ├── export/                # CSV/TSV/TXT, XLSX (exceljs), HTML/XML/Markdown exporters
│   ├── storage/               # IndexedDB (nexora_db) session & settings repositories
│   ├── workflows/             # Top 20 platform workflow presets & workflow manager
│   └── ui/                    # React 18 + Tailwind CSS v3 views (popup, sidepanel, viewer, options)
└── tests/
    ├── fixtures/              # Self-contained offline HTML test fixtures
    ├── unit/                  # Vitest unit & integration suites (72 tests)
    └── e2e/                   # Chrome Extension Playwright E2E runner
```
