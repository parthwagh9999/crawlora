# Crawlora Roadmap

This roadmap tracks completed **v1.0.0** foundations alongside checked/unchecked milestones for upcoming **AI-assisted web extraction**, **self-healing selectors**, and **ecosystem integrations**.

---

## Phase 1: Foundation & Contracts (Completed)
- [x] Vite + React 18 + TypeScript (strict) + Tailwind CSS v3 + Chrome MV3 workspace setup
- [x] Multi-entry build outputting `popup.html`, `sidepanel.html`, `options.html`, `viewer.html`, `service-worker.js`, and self-contained IIFE `content-script.js`
- [x] Complete typed message & domain contracts (`src/types/index.ts`)
- [x] Shared DOM & selector utility primitives (`src/utils/dom-utils.ts`)
- [x] Crawlora brand assets & geometric icons (`16`, `48`, `128`) and technical documentation
- [x] Self-contained offline HTML test fixture suite (`tests/fixtures/`)

## Phase 2: Detection, Extraction & Visual Overlay Core (Completed)
- [x] Multi-strategy DOM table & repeating-card detector (HTML tables, headerless tables, `colspan`/`rowspan`, CSS Grid, Flexbox, ARIA grids, scrollable containers)
- [x] Main vs Sidebar layout confidence scoring & structured data (`JSON-LD`, `Microdata`, `Open Graph`, `RDFa`) parser
- [x] Tight multi-colored per-field & per-row Shadow DOM highlights (`highlightElementsBySelector`) when tables are selected or extracted
- [x] Interactive visual selector picker (`Select Element` / table-scoped `+ Select from Page`) + `Find More Details` field discovery
- [x] 7-mode pagination & scroll orchestrator (`next-button`, `numbered-links`, `load-more`, `infinite-scroll`, `inner-scroll`, `url-pattern`, accordion expansion) with **Stop Next Page** & Pause/Resume/Stop lifecycle
- [x] Streaming chunked extractor & duplicate-batch detection

## Phase 3: Data Cleaning, Quality & Top 20 Workflows (Completed)
- [x] Deterministic local cleaning rules engine preserving `rawValues` alongside cleaned `values`
- [x] `DataQualitySummary` profiler (per-field completeness, type inference, uniqueness, composite quality score)
- [x] Top 20 built-in platform workflows + custom workflow builder, JSON import/export, and layered universal fallback

## Phase 4: Multi-Format Export & IndexedDB Persistence (Completed)
- [x] 8-format export engine (`csv`, `tsv`, `txt`, `json`, `xlsx` via `exceljs`, `html`, `xml`, `md`)
- [x] Chunked IndexedDB (`nexora_db`) session history (`250` records/batch), storage estimator, and `AppSettings` persistence
- [x] Service worker message router & automatic content-script injection guard

## Phase 5: User Interfaces, Data Viewer & Verification (Completed)
- [x] Toolbar Popup quick-inspect & launch (`src/ui/popup/PopupApp.tsx`)
- [x] 10-view Side Panel workspace with Auto Hover Help boxes & Simple/Pro modes (`src/ui/sidepanel/SidePanelApp.tsx`)
- [x] Detached Resizable Data Viewer Window with column/row drag resizing, Quick Insights, Thumbnails, Row Bulk Selection, and Deep Link Enricher (`src/ui/viewer/ViewerApp.tsx`)
- [x] Options console (`src/ui/options/OptionsApp.tsx`)
- [x] Full verification pipeline: `tsc --noEmit`, Vitest unit & integration suite (`72/72`), and Playwright Chrome E2E suite (`tests/e2e/nexora_e2e.py`)

---

## Phase 6: Future AI-Powered Extraction & Automation (Planned Checklist)
- [ ] **Prompt-to-Scraper AI Workflow Builder**: Convert natural-language requests into `ExtractionConfig` selectors, filters, and pagination strategies automatically
- [ ] **On-Device Browser AI (`Prompt API` / Gemini Nano)**: Offline local semantic column naming, category tagging, and schema repair without external network calls
- [ ] **Optional BYOK Cloud / Local LLM Adapter (Ollama / Gemini / OpenAI / Anthropic)**: Privacy-gated adapter with explicit prompt preview & PII redaction
- [ ] **AI Self-Healing Selectors**: Automatically repair broken CSS/XPath selectors when websites update markup or obfuscated class names
- [ ] **AI Multimodal Vision Table Extractor**: Extract structured tables from `<canvas>` charts, SVG graphics, and rendered images into XLSX/CSV
- [ ] **AI Data Chat, Transformation & Summarization inside Data Viewer**: Natural-language filtering, formula normalization, entity clustering, and fuzzy deduplication
- [ ] **Scheduled Change Monitoring & Webhook Connectors**: Periodic diff alerts and native connectors for Google Sheets, Notion, Airtable, and REST webhooks
- [ ] **Virtual Scrolling Data Grid (100k+ Rows)**: Streaming virtualized table rendering and streaming archive writer for ultra-large datasets
