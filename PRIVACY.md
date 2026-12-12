# Crawlora Privacy Policy

**Effective Date:** Version 1.0.0  
**Scope:** Crawlora Chrome Extension (Manifest V3)

Crawlora is built as a local-first browser tool. All webpage inspection, data extraction, cleaning, quality analysis, session storage, and file export operations occur entirely within your local Chrome browser profile.

---

## 1. Data Collection and Transmission

- **No Remote Collection:** Crawlora does not collect, transmit, sell, or share any personal information, browsing history, extracted webpage content, or usage telemetry with the developer or any third party.
- **No External APIs:** Core extraction, cleaning, workflow matching, and file export (`CSV`, `XLSX`, `JSON`, `TSV`, `TXT`, `HTML`, `XML`, `Markdown`) run 100% locally in your browser with zero outbound network calls.
- **No Tracking or Analytics:** Crawlora contains no third-party analytics SDKs, advertising identifiers, or remote crash reporters.

---

## 2. Where Your Data Is Stored

All data created while using Crawlora remains exclusively on your local machine inside Chrome's extension storage areas:

- **IndexedDB (`nexora_db`)**: Stores extraction session metadata (`sessions`), chunked extracted record batches (`record_batches`), and user-created custom workflows (`workflows`).
- **`chrome.storage.local`**: Stores extension preferences (`AppSettings`, theme mode, export defaults, and UI configuration).
- **`chrome.storage.session`**: Temporarily tracks active in-progress extraction state across multi-page navigation within the current browser session.

You can inspect storage usage, delete individual sessions, or clear all stored history at any time from the **History** tab, the **Options** page, or by uninstalling the extension.

---

## 3. Webpage Access & Security Boundaries

- **User-Initiated Inspection & Extraction**: Crawlora reads DOM content on an open tab only when triggered by your interaction (such as opening the extension with Auto-Detect enabled, clicking **Find Tables**, activating **Select Element**, or running an extraction/workflow).
- **Password Field Exclusion**: Crawlora automatically ignores `<input type="password">` elements so sensitive credential fields are never captured.
- **Respect for Access Controls**: Crawlora operates solely on content visible in your current browser session and stops immediately if a page presents a login wall, subscription paywall, or human-verification challenge.

---

## 4. Chrome Permissions Usage

- `activeTab` & `tabs`: Identify the active tab's URL, title, and tab ID for workspace context and cross-page navigation continuity.
- `scripting`: Inject `content-script.js` on demand when operating on tabs opened before extension installation or reload.
- `sidePanel`: Render the 10-view extraction workspace inside Chrome's Side Panel.
- `storage` & `unlimitedStorage`: Save preferences and large local IndexedDB datasets safely without external storage.
- `downloads`: Save exported spreadsheets, tables, and JSON workflow files directly to your local device.
- `host_permissions` (`http://*/*`, `https://*/*`, `file://*/*`): Allow local DOM inspection and extraction on web pages (and local files if explicitly enabled by the user in Chrome's extension settings).

---

## 5. Data Deletion

Because Crawlora stores zero data on remote servers, you retain full control over deletion:

1. Delete individual runs or clear all history from **Side Panel → History → Clear History** or **Options → Storage Management**.
2. Reset preferences from **Side Panel → Settings → Reset Configuration**.
3. Remove all local extension storage permanently by removing Crawlora from `chrome://extensions`.
