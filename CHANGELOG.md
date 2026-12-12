# Changelog

All notable changes to **Crawlora** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.0.0] - 2026-12-12

### Added

- **Manifest V3 Extension Architecture**:
  - Dedicated Popup (`popup.html`), 10-view Side Panel workspace (`sidepanel.html`), Detached Large Data Viewer Window (`viewer.html`), full-page Options console (`options.html`), ES module background service worker (`service-worker.js`), and standalone classic IIFE content script (`content-script.js`).
  - Typed runtime messaging contract across all 10 layers (`src/types/index.ts`).
- **Tight Multi-Colored Per-Field & Per-Row Webpage Highlights**:
  - Selecting any table card (`Locate`, header click, `Preview Table`), clicking a `TABLE XX` badge, using `Highlight on Page` in the Data Viewer, or running an extraction renders tight Shadow DOM boxes strictly around scraped rows (`.nx-sibling-outline`) and individual columns (`.nx-highlight-outline` + `.nx-field-chip` tags) using semantic colors — avoiding oversized wrapper boxes.
- **Page Inspection, Automatic Table Finder & Deeper Field Discovery**:
  - Multi-strategy detection for standard HTML `<table>` elements (including headerless and `colspan`/`rowspan` tables), CSS Grid tables, Flexbox pseudo-tables, ARIA `role="table"` / `role="grid"` components, repeating card lists, and scrollable containers.
  - Layout region classification (`main`, `sidebar`, `header`, `footer`, `modal`, `scrollable`) and confidence scoring.
  - **Find More Details** scanner (`src/engine/detector/field-discovery.ts`) and table-scoped **+ Select from Page** picker to discover and append missed columns (`Rating`, `Reviews`, `Badges`, `ASIN`, etc.).
  - Safe parsing (`JSON.parse`) for JSON-LD, Schema.org Microdata, Open Graph, RDFa, and unstructured page entities.
- **Detached Resizable Data Viewer Window (`viewer.html`)**:
  - Opens from **Auto Detect** or **Pop Out**, providing Excel-style draggable column widths, row heights (`Compact`, `Default`, `Tall`), row limits, collapsible preview pane, color-coded headers/cells, **Quick Insights** strip, **Thumbs** gallery mode, bulk row checkboxes, and **Deep Enrich From Detail Pages** (`src/engine/detail-enricher.ts`).
- **Self-Explanatory Hover Help & Simple/Pro Modes**:
  - Automatic 1–2 line floating contextual hover explanations (`HoverHelpProvider.tsx`) across primary controls plus Simple vs Pro (Advanced) workspace modes.
- **Intelligent Pagination & Auto-Scroll Engine**:
  - Seven pagination modes (`none`, `next-button`, `numbered-links`, `load-more`, `infinite-scroll`, `inner-scroll`, `url-pattern`) with `MutationObserver` stabilization, duplicate-batch detection, Pause/Resume/Stop controls, **Stop Next Page** (`NEXORA_STOP_NEXT_PAGE`), and clean halting on login or verification gates.
- **Top 20 Built-In Platform Workflows & Custom Workflow Manager**:
  - Pre-configured layered workflows for Amazon, eBay, Walmart, Etsy, AliExpress, Best Buy, Target, Yelp, Google Maps, TripAdvisor, Booking.com, Airbnb, Zillow, Realtor.com, Indeed, LinkedIn, Glassdoor, Product Hunt, Crunchbase, and YouTube, with universal fallback and custom `.json` import/export.
- **Data Cleaning, Quality Analysis & Chunked IndexedDB Storage**:
  - Non-destructive cleaning pipeline preserving `rawValues` alongside normalized `values`, composite `DataQualitySummary` scoring, and local `nexora_db` IndexedDB storage (`250` records/chunk).
- **8-Format Local Export Engine & Release Packaging**:
  - Exports to `CSV`, `XLSX` (via `exceljs` with styled headers, frozen top row, auto-filter, typed cells, and multi-sheet workbooks), `JSON`, `TSV`, `TXT`, `HTML`, `XML`, and `Markdown`.
  - Release packaging via `scripts/package.mjs` (`crawlora-extension-v1.0.0.zip` and `crawlora-source-v1.0.0.zip`).
