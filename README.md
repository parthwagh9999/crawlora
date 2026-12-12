# Crawlora — Intelligent Web Data Extraction Chrome Extension (MV3)

[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4f46e5.svg)](./manifest.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-2563eb.svg)](./tsconfig.json)
[![React 18](https://img.shields.io/badge/React-18-0ea5e9.svg)](./package.json)
[![Vitest](https://img.shields.io/badge/Unit%20Tests-72%20Passing-059669.svg)](#testing--verification)
[![Local-First](https://img.shields.io/badge/Privacy-100%25%20Local--First-0f7669.svg)](./PRIVACY.md)

**Crawlora** is a production-grade, local-first Chrome Manifest V3 extension for automatic webpage recognition, structured table discovery, tight multi-colored on-page element highlighting, deeper field discovery, interactive data inspection, non-destructive cleaning, multi-page extraction, and 8-format export.

Every detection pass, DOM traversal, cleaning rule, quality calculation, IndexedDB session archive, and file export executes locally in Chrome with zero external telemetry or mandatory cloud servers.

---

## Visual Overview & Auto-Select Gallery

| Tight Multi-Colored Field Boxes (Live E-Commerce) | Auto-Selected Catalog Card Field Overlays | Automatic Table Discovery (`FIND TABLES`) |
| :---: | :---: | :---: |
| ![Tight Field Overlays on Live Amazon Search](./docs/screenshots/tight-field-overlays.png) | ![Tight Multi-Colored Boxes on Product Catalog](./docs/screenshots/autoselect-catalog-boxes.png) | ![Automatic Numbered Table Outlines](./docs/screenshots/auto-find-tables.png) |

| Interactive Repeating-Group Auto-Select | Popup Auto-Detect Summary & Preview | Tables Tab + Deeper Field Discovery |
| :---: | :---: | :---: |
| ![Interactive Repeating Element Picker HUD](./docs/screenshots/element-autoselect.png) | ![Popup Instant Auto-Detect Recognition](./docs/screenshots/popup-autodetect.png) | ![Tables View with Find More Details Scanner](./docs/screenshots/tables-find-more-details.png) |

| Detached Resizable Data Viewer & Insights | Deep Enrich From Detail Pages | Side Panel Overview & Hover Help Box |
| :---: | :---: | :---: |
| ![Detached Resizable Data Viewer](./docs/screenshots/data-viewer.png) | ![Deep Link Enricher Panel in Data Viewer](./docs/screenshots/viewer-deep-enrich.png) | ![Side Panel Overview with Hover Help Box](./docs/screenshots/sidepanel-hover-help.png) |

---

## Core Capabilities

### 1. Intelligent Page Recognition & Table Discovery
- Automatically inspects the active tab to classify page category (e-commerce, directory, job board, real estate, article, data table), layout region (`main`, `sidebar`, `header`, `footer`, `modal`, `scrollable`), repeating card grids, pagination controls, and confidence scores.
- Discovers standard `<table>` elements (with or without `<thead>`, including `colspan`/`rowspan` matrices), CSS Grid tables, Flexbox pseudo-tables, ARIA `role="table"` / `role="grid"` structures, and scrollable containers.
- Parses **JSON-LD** (`<script type="application/ld+json">` via `JSON.parse`), **Schema.org Microdata**, **Open Graph** tags, **RDFa**, and unstructured page entities (links, images, prices, emails, phone numbers, dates).

### 2. Tight Multi-Colored On-Page Selection & Extraction Overlays
- **Exact Scraped Bounds (`src/engine/overlay-ui.ts`)**: Whenever a table is **selected** (`Locate`, table card click, `Preview Table`, clicking a `TABLE XX` badge, or `Highlight` in the Data Viewer) or **actively extracted**, Crawlora renders non-destructive Shadow DOM highlights strictly hugging each scraped row (`.nx-sibling-outline`) and individual column node (`.nx-highlight-outline` + floating `.nx-field-chip` tags) using semantic color coding — never oversized boxes spanning empty page margins.
- **Find Tables**: Highlights every detected table or card grid on the page with clickable numbered markers (`TABLE 01 · rows×cols · Confidence`).
- **Interactive Element Picker (`Select Element`)**: Hover-inspects DOM elements, distinguishes **Single Element** vs **Repeating Group** sibling selectors, and includes an on-page **Exit Selection** HUD.

### 3. Deeper Detail Discovery & Table-Scoped Column Picker
- **Find More Details (`src/engine/detector/field-discovery.ts`)**: Scans deeper inside each card or row container to uncover missed attributes (ratings, badges, shipping labels, SKUs, discounts, secondary URLs) so users can inspect samples and add columns with one click.
- **+ Select from Page**: Lets users click any missing detail inside a row right on the webpage to attach it to that specific table and preview it immediately.

### 4. Detached Large Data Viewer Window (`viewer.html`)
- Opens automatically from **Auto Detect** (or **Pop Out** in any table card) inside a dedicated resizable, minimizable, collapsible window designed for wide multi-column datasets:
  - **Excel-Style Resizing (`ResizableSimpleTable`, `ColumnResizeHandle`)**: Drag column edges to resize column widths, drag row height or choose row presets (`Compact`, `Default`, `Tall`), adjust visible row count, and resize the preview box.
  - **Color-Coded Columns & Values**: Semantic header accents and subtle color pills for prices, star ratings, review counts, URLs, and clickable image thumbnails (`Thumbs` view toggle).
  - **Quick Insights & Filtering**: Live average price, min/max range, average rating, search bar, `All` / `Has Price` / `Rated 4+` filter pills, and single-column sorting.
  - **Row Selection & Bulk Actions**: Check individual rows or select all visible rows to export only selected rows (`XLSX` / `CSV`) or remove rows.
  - **Deep Enrich From Detail Pages (`src/engine/detail-enricher.ts`)**: Fetches linked detail URLs locally with concurrency & pacing limits and merges extra fields (descriptions, specifications, metadata) into the current dataset.
  - **Extract All Pages + Stop Next Page**: Crawls multi-page / infinite-scroll lists directly from the viewer with **Stop Next Page** (`NEXORA_STOP_NEXT_PAGE`) to halt further page loading immediately while keeping everything already collected.

### 5. Self-Explanatory Hover Help System & Simple / Pro Modes
- **Auto Hover Help Box (`HoverHelpProvider.tsx`)**: Hovering over key buttons and controls automatically opens a floating 1–2 line plain-English explanation box telling you what the button does before you click it.
- **Simple Mode vs Pro Mode (`Advanced Mode`)**: Keeps day-to-day extraction clean and approachable in Simple Mode while revealing custom CSS selectors, XPath overrides, row filters, and diagnostic selectors in Pro Mode.

### 6. 7-Mode Pagination & Auto-Scroll Engine (`src/engine/pagination/`)
- Supports `none`, `next-button`, `numbered-links`, `load-more`, `infinite-scroll`, `inner-scroll` (scrollable overflow containers), and `url-pattern`.
- Combines `MutationObserver` stabilization windows, element visibility checks, duplicate-batch stopping, configurable limits (`maxPages`, `maxRecords`, `delayMs`, `timeoutMs`), **Pause / Resume / Stop** controls, and **Stop Next Page** stopping without discarding collected data.
- Stops cleanly on CAPTCHAs, login walls, or verification gates without attempting any bypass.

### 7. Non-Destructive Cleaning, Quality Scoring & IndexedDB Storage
- Keeps raw extracted text (`rawValues`) separate from cleaned output (`values`), supporting whitespace collapse, HTML stripping, currency & numeric extraction, date standardization, phone/email/URL normalization, regex replacements, empty-row removal, and deduplication.
- Calculates per-field completeness and composite `DataQualitySummary` scores.
- Stores extraction sessions and chunked record batches (`250` records per chunk) inside IndexedDB (`nexora_db`) so multi-thousand-row scrapes do not bloat `chrome.storage.local`.

### 8. 8-Format Local Export Engine (`src/export/`)
- **CSV** (`.csv`, custom delimiter + UTF-8 BOM option)
- **Excel** (`.xlsx` via `exceljs`: styled headers, auto-sized column widths, frozen top header row, auto-filter, numeric/date typing, and multi-sheet workbook export)
- **JSON** (`.json`, record array or structured dataset)
- **TSV** (`.tsv`)
- **TXT** (`.txt`, delimited or formatted plain text)
- **HTML** (`.html`, standalone styled table page)
- **XML** (`.xml`, well-formed XML records)
- **Markdown** (`.md`, GitHub-Flavored Markdown table)

---

## User Interface Guide

| Surface | Entry File | What It Does |
| --- | --- | --- |
| **Toolbar Popup** | `popup.html` | Instant domain recognition, detected table/metadata count, theme toggle, **Open Side Panel**, **Auto Detect**, **Find Tables**, **Select Element**, and Recent Sessions list. |
| **10-View Side Panel** | `sidepanel.html` | Full local workspace with 3-step guide (`Scan Page -> Pick Fields -> View & Export`) and 10 views: **Overview**, **Find Data**, **Tables**, **Elements**, **Workflows**, **Extraction**, **Data Preview**, **History**, **Exports**, and **Settings**. |
| **Data Viewer Window** | `viewer.html` | Large multi-table inspector, resizable columns & rows, multi-page extraction + Stop Next Page, Quick Insights, Deep Enrich, Thumbnail gallery, Row Bulk Actions, Copy CSV/JSON, and one-click XLSX/CSV export. |
| **Options Page** | `options.html` | Full-tab preferences console for theme, extraction defaults, filename templates, storage diagnostics, workflow JSON import/export, and factory reset. |

### 10 Side Panel Views Explained
1. **Overview**: Site recognition status, category badge, table & repeating-pattern counts, matched platform workflow, pagination diagnosis, and primary quick-start buttons.
2. **Find Data**: Structured metadata blocks (`JSON-LD`, `Microdata`, `Open Graph`, `RDFa`) and unstructured entity groups (`links`, `images`, `prices`, `emails`, `phones`, `dates`).
3. **Tables**: Lists every detected table/grid (`TABLE 01`, confidence, source region), **Locate**, toggleable column pills, **Find More Details**, **+ Select from Page**, inline resizable **Preview Table**, **Quick Export**, **Pop Out**, **Extract This Table**, and **Extract All Tables**.
4. **Elements**: Live visual selector picker with Single Element vs Repeating Group mode, generated selector & match count, Highlight Matches, and one-click transfer to Extraction.
5. **Workflows**: 20 built-in platform recipes + Custom Saved Workflows with Run, Duplicate, Edit, Delete, Import, and Export JSON.
6. **Extraction**: Live execution HUD (Elapsed, Current Page, Collected vs Unique/Dupes, Pause/Resume/Stop/Stop Next Page), selector/field mapping editor, sample preview, and pagination limits.
7. **Data Preview**: Paginated data inspector (`50` rows/page), search, **Original vs Cleaned** toggle, live cleaning switches, and Data Quality Summary bar.
8. **History**: Persistent IndexedDB (`nexora_db`) session archive with reopen, re-export, duplicate config, resume eligible sessions, and storage usage cleanup.
9. **Exports**: Scope picker (`All Records`, `Selected Records`, `Current Table`, `All Tables`), column selector, filename pattern tokens (`{domain}`, `{date}`, `{name}`, `{table}`, `{format}`, `{count}`), live preview pane, and 8 output formats.
10. **Settings**: Theme (`light`, `dark`, `system`), Simple/Pro Mode, default format & limits, cleaning/dedupe toggles, site permissions, and `Reset Configuration`.

---

## Top 20 Built-In Platform Workflows

Crawlora ships 20 versioned (`1.0.0`) workflows using a layered resilience stack (**Platform Workflow -> Semantic HTML -> JSON-LD / Microdata -> Repeating DOM Pattern -> User Picker**):

| Category | Platforms (`id`) | Default Navigation |
| --- | --- | --- |
| **E-Commerce (7)** | Amazon (`amazon`), eBay (`ebay`), Walmart (`walmart`), Etsy (`etsy`), AliExpress (`aliexpress`), Best Buy (`bestbuy`), Target (`target`) | `next-button` / `numbered-links` |
| **Local & Travel (5)** | Yelp (`yelp`), Google Maps (`google_maps`), TripAdvisor (`tripadvisor`), Booking.com (`booking`), Airbnb (`airbnb`) | `next-button` / `inner-scroll` / `load-more` |
| **Real Estate (2)** | Zillow (`zillow`), Realtor.com (`realtor`) | `next-button` |
| **Jobs & Professional (3)** | Indeed (`indeed`), LinkedIn (`linkedin`), Glassdoor (`glassdoor`) | `next-button` / `infinite-scroll` / `load-more` |
| **Tech & Media (3)** | Product Hunt (`producthunt`), Crunchbase (`crunchbase`), YouTube (`youtube`) | `load-more` / `next-button` / `infinite-scroll` |

> **Compatibility Note:** Crawlora reads only the visible DOM rendered in tabs you have permission to access. Sites behind logins or verification walls require you to be signed in normally; Crawlora never bypasses authentication, CAPTCHAs, or paywalls.

---

## Installation Guide (Chrome / Chromium / Edge)

### Option A: Quick Install from GitHub Release ZIP
1. Download `crawlora-extension-v1.0.0.zip` from the GitHub Releases page and extract it to a permanent folder.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the extracted folder (containing `manifest.json`, `popup.html`, `sidepanel.html`, `viewer.html`, `options.html`, `service-worker.js`, `content-script.js`).
5. Click the puzzle icon in Chrome's toolbar and pin **Crawlora**.

### Option B: Build from Source
**Prerequisites:** Node.js `18+`, npm `9+` (and Python `3.10+` with `playwright` + `openpyxl` only if running E2E browser tests).

```bash
git clone https://github.com/parthwagh9999/crawlora.git
cd crawlora
npm install
npm run build
```

1. Open `chrome://extensions`, turn on **Developer mode**.
2. Click **Load unpacked** and choose the generated `dist/` directory.
3. *(Optional for local `file://` HTML pages)*: Open **Details** on the extension card and enable **Allow access to file URLs**.

---

## Project Architecture & Module Layout

```text
crawlora/
├── manifest.json                         # Manifest V3 config (Side Panel, Popup, Options, SW, Content Script)
├── popup.html / sidepanel.html / viewer.html / options.html
├── scripts/package.mjs                   # Packages dist/ and source archive into dist-packages/
├── src/
│   ├── types/index.ts                    # Shared typed message contracts & domain models
│   ├── background/service-worker.ts      # MV3 orchestrator, tab injection, Side Panel & Viewer management
│   ├── content/index.ts                  # DOM inspection, extraction lifecycle & tight visual overlays
│   ├── engine/
│   │   ├── overlay-ui.ts                 # Shadow DOM per-field multi-colored boxes, chips & table badges
│   │   ├── table-finder.ts               # HTML/CSS Grid/Flexbox/ARIA/card-list detection
│   │   ├── element-picker.ts             # Single-element vs repeating-group interactive picker
│   │   ├── extractor.ts                  # Synchronous & chunked batch extraction engine
│   │   ├── detail-enricher.ts            # Paced local detail-page fetcher & column merger
│   │   ├── detector/                     # page-recognizer, field-discovery, structured-data
│   │   ├── pagination/                   # pagination-controller, pagination-detector, scroll-engine
│   │   └── cleaner/                      # cleaner, normalizers, quality-analyzer
│   ├── export/                           # csv-tsv-txt, xlsx-exporter (exceljs), markup-exporters
│   ├── storage/                          # IndexedDB (nexora_db), session-repository, settings-repository
│   ├── workflows/                        # Top 20 built-in recipes, registry & workflow-manager
│   ├── utils/dom-utils.ts                # Selector generation, visibility checks & URL utilities
│   └── ui/
│       ├── popup/                        # Toolbar popup UI
│       ├── sidepanel/                    # 10-view Side Panel workspace
│       ├── viewer/                       # Detached Data Viewer window
│       ├── options/                      # Options page
│       ├── components/                   # HoverHelpProvider, ResizableSimpleTable, TableFieldFinderPanel, DetailEnrichPanel, etc.
│       └── views/                        # Overview, FindData, Tables, Elements, Workflows, Extraction, DataPreview, History, Exports, Settings
└── tests/
    ├── fixtures/                         # Offline test HTML pages (Amazon/table/infinite-scroll/pagination/edge cases)
    ├── unit/                             # 6 Vitest suites (72 unit & integration tests)
    └── e2e/nexora_e2e.py                 # Full headless/headed Chrome Playwright E2E suite
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full 10-layer system specification.

---

## Testing & Verification

Run all verification commands from the project root:

```bash
# Strict TypeScript validation
npm run typecheck

# Unit & DOM/Engine integration suite (Vitest: 6 files, 72 tests)
npm run test

# Production MV3 bundle build (outputs dist/)
npm run build

# Validate and package release archives into dist-packages/
node scripts/package.mjs

# End-to-End Chrome extension verification (requires Playwright + openpyxl)
python tests/e2e/nexora_e2e.py
```

---

## Permissions Explained

| Permission | Reason |
| --- | --- |
| `activeTab` | Temporary access to the current tab when launched from the toolbar popup or side panel. |
| `scripting` | Injects `content-script.js` on tabs opened before installation/reload when inspection or extraction starts. |
| `sidePanel` | Hosts Crawlora's 10-view workspace in Chrome's native Side Panel (`sidepanel.html`). |
| `storage` | Saves UI preferences (`AppSettings`, extended UI settings) and active run state locally. |
| `unlimitedStorage` | Enables IndexedDB (`nexora_db`) to archive large multi-thousand-row extraction sessions locally. |
| `downloads` | Writes exported files (CSV, XLSX, JSON, TSV, TXT, HTML, XML, Markdown) and workflow configs to Downloads. |
| `tabs` | Reads active tab URL/title/ID and coordinates multi-page URL/pagination runs. |
| `host_permissions` (`http://*/*`, `https://*/*`, `file://*/*`) | Allows inspection and user-initiated extraction on web pages and local test fixtures. |

---

## Future Development & AI Roadmap (Checklist)

The checkboxes below track post-v1.0 development — with a major focus on adding **optional, privacy-respecting AI capabilities** on top of Crawlora's deterministic scraping engine:

### Completed in v1.0.0
- [x] Core Manifest V3 architecture (Popup, 10-view Side Panel, Options, Service Worker, IIFE Content Script)
- [x] Tight multi-colored per-field & per-row Shadow DOM highlights on select & extract (`overlay-ui.ts`)
- [x] Automatic HTML/CSS Grid/Flexbox/ARIA/card table finder + `Find More Details` & table-scoped picker
- [x] Detached resizable Data Viewer (`viewer.html`) with Insights, Thumbnails, Row Bulk Actions, `Stop Next Page`, and Deep Link Enricher
- [x] 7-mode Pagination & Auto-Scroll engine + 20 built-in platform workflows
- [x] Non-destructive data cleaning, composite quality summary, IndexedDB storage, and 8 export formats (including multi-sheet XLSX)

### Upcoming Future Development Using AI
- [ ] **Prompt-to-Scraper Generator (AI Copilot)**: Allow users to describe what they want in plain English (e.g., *"Extract laptop name, price under 60k, rating, and seller badge across 5 pages"*) and auto-generate the `ExtractionConfig`, field schema, and filters using AI.
- [ ] **Chrome Built-in On-Device AI Integration (`Prompt API` / Gemini Nano)**: Run local browser inference (`window.ai` / Chrome built-in model) for zero-cloud, offline semantic field naming and classification directly inside Chrome.
- [ ] **Optional BYOK LLM Provider Adapter**: Add an opt-in Settings panel for OpenAI / Gemini / Anthropic / Ollama (local LLM) API keys with strict redaction and explicit user consent before sending DOM snippets externally.
- [ ] **AI Self-Healing Selectors**: Automatically detect when a website redesigns CSS classes or DOM depth, and use AI DOM-diff reasoning to repair broken workflow selectors on the fly without user intervention.
- [ ] **AI Semantic Entity & Schema Auto-Mapper**: Map messy scraped text blocks, inconsistent product specs tables, or unstructured paragraphs into normalized canonical columns (`brand`, `sku`, `currency`, `warranty_months`, `location`) using LLM structured outputs.
- [ ] **AI Smart Pagination & Infinite-Feed Understanding**: Recognize ambiguous localization buttons (e.g., `"Load older posts"`, `"See 20 more"`, SPA API cursor triggers) beyond fixed keyword heuristics.
- [ ] **Multimodal Vision Fallback for Canvas & Image-Rendered Tables**: Capture targeted screenshots of `<canvas>` charts, PDF embeds, or SVG tables (only when explicitly requested by user) and convert them into structured CSV/XLSX tables using multimodal vision models.
- [ ] **AI Natural-Language Data Cleaning, Enriching & Q&A**: Let users ask questions or apply natural-language cleaning prompts directly in **Data Viewer** (*"Standardize all weights into grams"*, *"Group rows by brand and compute median price"*, *"Summarize pros & cons from scraped reviews"*).
- [ ] **AI Fuzzy Record Deduplication & Entity Resolution**: Match near-duplicate products or business listings across multiple pages/sites even when titles or formatting differ slightly.

### Platform, Scheduling & Integrations
- [ ] **Scheduled Recurring Local Monitors**: Chrome Alarms-driven interval re-extraction of open/pinned targets with price-drop and change-diff notifications.
- [ ] **Direct Destination Connectors**: Export & sync cleaned datasets directly to Google Sheets, Notion databases, Airtable, SQLite, and local webhooks.
- [ ] **Workflow Marketplace & Community Recipe Signing**: Import, share, validate, and version-pin community-contributed `.json` workflows.
- [ ] **Virtual Table Streaming for 100k+ Rows**: Windowed virtual scrolling (`react-window` / canvas-backed grid) and streaming ZIP/CSV writers in Data Viewer for massive multi-hour scrapes.

---

## Documentation Index

- [ARCHITECTURE.md](./ARCHITECTURE.md) — 10-layer system architecture and bundle topology
- [ROADMAP.md](./ROADMAP.md) — Detailed phase-by-phase engineering & AI roadmap
- [PRIVACY.md](./PRIVACY.md) — Local-first privacy policy and data boundaries
- [CHANGELOG.md](./CHANGELOG.md) — Release history (`v1.0.0`)
- [CHROME_WEB_STORE_GUIDE.md](./CHROME_WEB_STORE_GUIDE.md) — Chrome Web Store submission & review preparation guide
