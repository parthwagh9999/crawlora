# Chrome Web Store Submission Guide

Pre-submission checklist, asset specifications, permission justifications, and privacy disclosures for publishing **Crawlora** (`manifest_version: 3`) on the Chrome Web Store.

---

## 1. Single-Purpose Statement

> **Crawlora** enables users to inspect structured content on web pages they view, extract tables and repeating listings locally in the browser, clean and verify extracted records, and export datasets to standard file formats (`CSV`, `XLSX`, `JSON`, `TSV`, `TXT`, `HTML`, `XML`, `Markdown`).

All extension surfaces (Toolbar Popup, Side Panel workspace, and Options page) support this single data-extraction and export workflow.

---

## 2. Required Store Assets & Dimensions

Prepare the following media and listing assets in the Chrome Web Store Developer Dashboard before submitting:

| Asset | Required Dimensions | Format | Status in Repo |
| :--- | :--- | :--- | :--- |
| Extension Icons | `16×16`, `48×48`, `128×128` px | PNG (no alpha distortion) | Present in `icons/` and `dist/icons/` |
| Store Icon | `128×128` px | PNG (with 16px transparent padding recommended) | `icons/icon128.png` |
| Screenshots (1–5 required) | `1280×800` px or `640×400` px | PNG or JPEG (24-bit, no alpha) | Capture from Side Panel Overview, Tables, Elements, Data Preview, Exports |
| Small Promo Tile (optional) | `440×280` px | PNG or JPEG (no alpha) | Prepare before store upload |
| Marquee Promo Tile (optional) | `1400×560` px | PNG or JPEG (no alpha) | Prepare if featuring |
| Privacy Policy URL | Public HTTPS URL | Markdown / Web page | Host `PRIVACY.md` publicly and link in CWS Privacy tab |

---

## 3. Permission Justifications (CWS Review Tab)

Every permission requested in `manifest.json` must be justified clearly in the Chrome Web Store **Privacy practices** tab:

### `storage`
- **Justification**: Persists user preferences (`AppSettings`, theme selection, default export format, pagination limits, and UI options) in `chrome.storage.local` and maintains active multi-page run state across tab reloads in `chrome.storage.session`.

### `unlimitedStorage`
- **Justification**: Enables the local IndexedDB database (`nexora_db`) to store extracted session histories and chunked record batches (`250` records per batch) for large tables without failing under default quota limits, keeping all user datasets strictly on the local device.

### `activeTab`
- **Justification**: Grants temporary access to the currently active browser tab when the user opens Crawlora to inspect page structure, detect tables, highlight elements, or extract visible data.

### `scripting`
- **Justification**: Programmatically injects `content-script.js` on demand via `chrome.scripting.executeScript` when the user initiates inspection or extraction on a tab that was already open prior to extension installation or update.

### `downloads`
- **Justification**: Saves user-requested data exports (`CSV`, `XLSX`, `JSON`, `TSV`, `TXT`, `HTML`, `XML`, `Markdown`) and custom workflow configuration `.json` files directly to the user's local Downloads folder via `chrome.downloads.download`.

### `sidePanel`
- **Justification**: Displays Crawlora's 10-view extraction workspace (`sidepanel.html`) inside Chrome's native Side Panel alongside the inspected webpage so users can select fields, preview data, and monitor progress without obstructing page content.

### `tabs`
- **Justification**: Reads the active tab's `id`, `url`, and `title` to display current-site context, match built-in platform workflows, and coordinate multi-page navigation runs when the user paginates across URLs.

### Host Permissions (`host_permissions` vs. `optional_host_permissions`)
- **Current `manifest.json` configuration**: Declares `"host_permissions": ["http://*/*", "https://*/*", "file://*/*"]` and static `"content_scripts"` matching those schemes so automatic detection (`autoDetectOnOpen`) and all 20 built-in platform workflows operate smoothly out of the box.
- **CWS Least-Privilege Note (`optional_host_permissions`)**: Broad `<all_urls>` / `http://*/*` + `https://*/*` `host_permissions` trigger extended Chrome Web Store manual review. Crawlora already includes a runtime permission helper (`requestOptionalOriginPermission` in `src/ui/services/bridge.ts` and the **"Request Optional Access for Current Site"** button in `SettingsView.tsx`). For a stricter least-privilege CWS submission, you may move `http://*/*` and `https://*/*` from `host_permissions` into `optional_host_permissions` (and remove `file://*/*` if local file testing is not required in production), relying on `activeTab` + `chrome.scripting` for one-click extraction and `chrome.permissions.request` when the user grants persistent per-origin access for multi-page workflows.
- **Justification text if keeping broad `host_permissions`**:
  > Crawlora is a general-purpose structured data extraction tool that works across arbitrary user-selected websites, custom directories, and 20 built-in public web platforms (e-commerce, real estate, directories, job boards, and media portals). Users control when extraction runs, and all inspected DOM data stays strictly local inside the browser.

---

## 4. Chrome Web Store Privacy Practices Disclosures

When filling out the **Data usage** questionnaire in the Chrome Web Store Developer Dashboard:

- **Does your extension collect user data?**
  - **No.** Crawlora does not collect, transmit, or store any user data on developer-controlled or third-party servers. All extracted webpage content, preferences, and session archives remain exclusively inside the user's local browser (`chrome.storage` and IndexedDB `nexora_db`).
- **Required Certifications**:
  - [x] *I do not sell or transfer user data to third parties, outside of the approved use cases.*
  - [x] *I do not use or transfer user data for purposes that are unrelated to my item's single purpose.*
  - [x] *I do not use or transfer user data to determine creditworthiness or for lending purposes.*
- **Remote Code Disclosure**:
  - **No remote code is used.** All JavaScript (React UI, ExcelJS workbook exporter, background service worker, and IIFE content script) is bundled locally inside the extension package (`dist/`). Zero external scripts, `eval()`, or remote `Function()` calls are executed.

---

## 5. Pre-Submission MV3 Technical Checklist

Run through every item before uploading `dist-packages/crawlora-extension-v1.0.0.zip`:

- [ ] **Version Synchronization**: Confirm `version` matches across `package.json`, `manifest.json`, and `CHANGELOG.md` (`1.0.0`).
- [ ] **Clean Typecheck & Tests**:
  - `npm run typecheck` exits with `0` errors.
  - `npm run test` passes 100% of unit tests.
  - Playwright E2E suite passes with zero console, page, or service-worker errors.
- [ ] **Production Build Verification**:
  - Run `npm run build` and inspect `dist/`.
  - Confirm `dist/manifest.json` declares `"manifest_version": 3`.
  - Confirm `dist/content-script.js` is compiled as a self-contained classic IIFE bundle (no `import` or `export` statements at top level).
  - Confirm `dist/service-worker.js` is self-contained and registers listeners synchronously at top level.
  - Confirm zero source maps (`.map`), test fixtures, or `node_modules` files exist inside `dist/`.
- [ ] **CSP & Remote Resource Check**:
  - Verify `popup.html`, `sidepanel.html`, and `options.html` reference only local `./assets/...` files (no external CDNs, fonts, or inline `<script>` blocks).
  - Verify `JSON-LD` parsing uses `JSON.parse()` exclusively without executing script contents.
- [ ] **Manual Unpacked Smoke Test in Chrome**:
  - Load `dist/` via `chrome://extensions` → **Developer mode** → **Load unpacked**.
  - Verify zero errors on the Extensions card ("Errors" button should not appear).
  - Verify Toolbar Popup opens, Side Panel opens cleanly, dark/light themes switch cleanly, table highlighting works, interactive picker exits cleanly, and `.csv` / `.xlsx` exports download without errors.
- [ ] **Archive Generation & Verification**:
  - Run `node scripts/package.mjs`.
  - Confirm `dist-packages/crawlora-extension-v1.0.0.zip` places `manifest.json` at the root of the archive (not nested inside a `dist/` subfolder).
  - Keep `dist-packages/crawlora-source-v1.0.0.zip` archived for reproducible builds or reviewer requests.
