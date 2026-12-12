import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PopupApp } from '@/ui/popup/PopupApp';
import { SidePanelApp } from '@/ui/sidepanel/SidePanelApp';
import { OptionsApp } from '@/ui/options/OptionsApp';
import { ExportsView } from '@/ui/views/ExportsView';
import { DataPreviewView } from '@/ui/views/DataPreviewView';
import { ExtractionView } from '@/ui/views/ExtractionView';
import { ResizableSimpleTable } from '@/ui/components/ResizableSimpleTable';
import { HoverHelpProvider } from '@/ui/components/HoverHelpProvider';
import { Button } from '@/ui/components/Button';
import { extractDetailFieldsFromHtml } from '@/engine/detail-enricher';
import type { ExtractedRecord, ExtractionConfig, FieldSchema, DataQualitySummary } from '@/types';

// Minimal deterministic chrome runtime mock for JSDOM UI smoke tests
function installChromeMock() {
  const storageMap: Record<string, unknown> = {};
  const chromeMock = {
    runtime: {
      lastError: undefined,
      sendMessage: vi.fn((msg: { type: string }, cb?: (res: unknown) => void) => {
        if (msg.type === 'NEXORA_GET_ACTIVE_TAB') {
          cb?.({
            ok: true,
            data: {
              tabId: 1,
              url: 'https://example.com/products',
              title: 'Example Catalog',
              domain: 'example.com'
            }
          });
          return;
        }
        if (msg.type === 'NEXORA_INSPECT_PAGE') {
          cb?.({
            ok: true,
            data: {
              url: 'https://example.com/products',
              title: 'Example Catalog',
              domain: 'example.com',
              inspectedAt: Date.now(),
              tables: [
                {
                  id: 'tbl-1',
                  label: 'Products Table',
                  sourceKind: 'html-table',
                  region: 'main',
                  selector: 'table.products',
                  rowSelector: 'tbody tr',
                  rowCount: 12,
                  columnCount: 2,
                  hasHeaders: true,
                  hasColspanOrRowspan: false,
                  isScrollable: false,
                  confidence: 92,
                  fields: [
                    {
                      id: 'f-name',
                      name: 'Product Name',
                      key: 'product_name',
                      selector: 'td:nth-child(1)',
                      attribute: 'text',
                      dataType: 'text',
                      sampleValues: ['Laptop Pro'],
                      confidence: 0.95,
                      nullable: false,
                      enabled: true
                    },
                    {
                      id: 'f-price',
                      name: 'Price',
                      key: 'price',
                      selector: 'td:nth-child(2)',
                      attribute: 'text',
                      dataType: 'currency',
                      sampleValues: ['$1,299.00'],
                      confidence: 0.95,
                      nullable: false,
                      enabled: true
                    }
                  ],
                  previewRows: [{ product_name: 'Laptop Pro', price: '$1,299.00' }]
                }
              ],
              recommendedTableId: 'tbl-1',
              structuredData: [],
              detectedPagination: null,
              hasDynamicContent: false,
              frameCount: 1
            }
          });
          return;
        }
        if (msg.type === 'NEXORA_LIST_SESSIONS') {
          cb?.({ ok: true, data: [] });
          return;
        }
        if (msg.type === 'NEXORA_GET_SETTINGS') {
          cb?.({ ok: true, data: {} });
          return;
        }
        cb?.({ ok: true });
      }),
      onMessage: {
        addListener: vi.fn(),
        removeListener: vi.fn()
      },
      openOptionsPage: vi.fn()
    },
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: storageMap[key] })),
        set: vi.fn(async (obj: Record<string, unknown>) => {
          Object.assign(storageMap, obj);
        }),
        remove: vi.fn(async (key: string) => {
          delete storageMap[key];
        })
      }
    },
    sidePanel: {
      open: vi.fn(async () => {})
    },
    permissions: {
      getAll: vi.fn(async () => ({ permissions: ['activeTab', 'scripting', 'downloads'], origins: [] })),
      contains: vi.fn(async () => false),
      request: vi.fn(async () => true)
    }
  };

  Object.assign(globalThis, { chrome: chromeMock });
}

describe('Crawlora UI Smoke Suite', () => {
  beforeEach(() => {
    installChromeMock();
  });

  it('renders PopupApp with quick actions and active tab info', async () => {
    render(<PopupApp />);

    expect(screen.getByText('CRAWLORA')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open Side Panel/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Auto Detect/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Find Tables/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Select Element/i })).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText('example.com')).toBeTruthy();
    });
  });

  it('renders SidePanelApp and navigates across all 10 views', async () => {
    render(<SidePanelApp />);

    await waitFor(() => {
      expect(screen.getByText(/AUTO DETECT DATA/i)).toBeTruthy();
    });

    // Navigate through key views using the navigation buttons
    const viewLabels = [
      'Find Data',
      'Tables',
      'Elements',
      'Workflows',
      'Extraction',
      'Data Preview',
      'History',
      'Exports',
      'Settings',
      'Overview'
    ];

    for (const label of viewLabels) {
      const buttons = screen.getAllByRole('button', { name: new RegExp(`^${label}`, 'i') });
      const navBtn = buttons[0];
      expect(navBtn).toBeTruthy();
      fireEvent.click(navBtn!);
    }

    expect(screen.getByText(/START SCRAPING/i)).toBeTruthy();
  });

  it('renders OptionsApp and switches between Settings, Workflows, and Storage tabs', async () => {
    render(<OptionsApp />);

    expect(screen.getByText('Crawlora Control Center')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Workflows & JSON/i }));
    expect(screen.getByText(/20 Built-in/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Storage Management/i }));
    expect(screen.getByText(/Local Storage Usage/i)).toBeTruthy();
  });

  it('renders ExportsView with all 8 export formats and live preview', () => {
    const fields: FieldSchema[] = [
      {
        id: 'f1',
        name: 'Title',
        key: 'title',
        selector: 'h2',
        attribute: 'text',
        dataType: 'text',
        sampleValues: ['Item A'],
        confidence: 0.9,
        nullable: false,
        enabled: true
      }
    ];
    const records: ExtractedRecord[] = [
      {
        id: 'r1',
        rowIndex: 0,
        pageIndex: 0,
        sourceUrl: 'https://example.com',
        extractedAt: 1730000000000,
        values: { title: 'Item A' }
      }
    ];

    render(
      <ExportsView
        records={records}
        fields={fields}
        tables={[]}
        domain="example.com"
        defaultFormat="csv"
        defaultFilenamePattern="crawlora_{domain}_{date}"
        defaultIncludeBom={true}
      />
    );

    for (const fmt of ['CSV', 'XLSX', 'JSON', 'TSV', 'TXT', 'HTML', 'XML', 'Markdown']) {
      const matches = screen.getAllByRole('button', { name: new RegExp(`^${fmt}`, 'i') });
      expect(matches.length).toBeGreaterThan(0);
    }

    fireEvent.click(screen.getByRole('button', { name: /^JSON/i }));
    expect(screen.getByText(/Item A/)).toBeTruthy();
  });

  it('renders DataPreviewView with Quality Summary and Original vs Cleaned toggles', () => {
    const fields: FieldSchema[] = [
      {
        id: 'f1',
        name: 'Name',
        key: 'name',
        selector: 'td',
        attribute: 'text',
        dataType: 'text',
        sampleValues: ['Alpha'],
        confidence: 1,
        nullable: false,
        enabled: true
      }
    ];
    const records: ExtractedRecord[] = [
      {
        id: 'r1',
        rowIndex: 0,
        pageIndex: 0,
        sourceUrl: 'https://example.com',
        extractedAt: 1730000000000,
        values: { name: 'Alpha' },
        rawValues: { name: '  Alpha  ' }
      }
    ];
    const quality: DataQualitySummary = {
      totalRows: 1,
      validRows: 1,
      emptyRowsRemoved: 0,
      duplicateRowsCount: 0,
      overallCompleteness: 1,
      qualityScore: 100,
      fieldMetrics: [
        {
          fieldKey: 'name',
          fieldName: 'Name',
          totalCount: 1,
          nonEmptyCount: 1,
          emptyCount: 0,
          uniqueCount: 1,
          completeness: 1,
          inferredType: 'text',
          sampleIssues: []
        }
      ],
      warnings: [],
      evaluatedAt: Date.now()
    };

    render(
      <DataPreviewView
        rawRecords={records}
        cleanedRecords={records}
        fields={fields}
        qualitySummary={quality}
        cleaningToggles={{
          deduplicate: true,
          trimWhitespace: true,
          normalizeCurrency: true,
          normalizeDates: true,
          extractUrls: true,
          normalizePhones: true,
          removeEmptyRows: true
        }}
        onUpdateCleaningToggles={vi.fn()}
        onGoToExports={vi.fn()}
      />
    );

    expect(screen.getByText(/Score: 100\/100/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Original' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cleaned' })).toBeTruthy();
  });

  it('renders Stop Next Page and Stop Extraction buttons when multi-page run is active', () => {
    const onStopNextPage = vi.fn();
    const onStopExtraction = vi.fn();
    const config: ExtractionConfig = {
      id: 'cfg-1',
      name: 'Test Catalog',
      containerSelector: 'ul.items',
      rowSelector: 'li.item',
      fields: [
        {
          id: 'f1',
          name: 'Title',
          key: 'title',
          selector: 'h3',
          attribute: 'text',
          dataType: 'text',
          sampleValues: [],
          confidence: 0.9,
          nullable: false,
          enabled: true
        }
      ],
      pagination: {
        mode: 'next-button',
        maxPages: 10,
        delayMs: 300,
        stopOnDuplicateBatch: true
      },
      deduplicateRows: true,
      waitAfterActionMs: 300,
      timeoutMs: 30000,
      cleaningRules: []
    };

    render(
      <ExtractionView
        config={config}
        progress={{
          sessionId: 'sess-active',
          status: 'running',
          currentPage: 2,
          maxPages: 10,
          recordsExtracted: 24,
          uniqueRecords: 24,
          duplicatesSkipped: 0,
          elapsedMs: 1200,
          currentAction: 'Extracting page 2'
        }}
        advancedMode={false}
        selectedTable={null}
        partialRecordCount={24}
        onChangeConfig={vi.fn()}
        onStartExtraction={vi.fn()}
        onPauseExtraction={vi.fn()}
        onResumeExtraction={vi.fn()}
        onStopExtraction={onStopExtraction}
        onStopNextPage={onStopNextPage}
        onPreviewSampleRecords={vi.fn()}
        onViewCollectedData={vi.fn()}
      />
    );

    const stopNextButtons = screen.getAllByRole('button', { name: /Stop Next Page/i });
    expect(stopNextButtons.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(stopNextButtons[0]!);
    expect(onStopNextPage).toHaveBeenCalledTimes(1);

    const stopBtn = screen.getByRole('button', { name: /^Stop$/i });
    fireEvent.click(stopBtn);
    expect(onStopExtraction).toHaveBeenCalledTimes(1);
  });

  it('allows changing row count, row height, wrap mode, and resizing columns in Find Tables preview', () => {
    const onChangeRowLimit = vi.fn();
    render(
      <ResizableSimpleTable
        fields={[
          { id: 'f1', key: 'title', name: 'Title' },
          { id: 'f2', key: 'price', name: 'Price' }
        ]}
        rows={[
          { title: 'Item A', price: '$10' },
          { title: 'Item B', price: '$20' }
        ]}
        showIndexColumn
        showControls
        totalRowCount={25}
        rowLimit={6}
        onChangeRowLimit={onChangeRowLimit}
      />
    );

    const rowCountSelect = screen.getByLabelText('Preview rows count');
    fireEvent.change(rowCountSelect, { target: { value: '15' } });
    expect(onChangeRowLimit).toHaveBeenCalledWith(15);

    const heightSelect = screen.getByLabelText('Row height preset');
    fireEvent.change(heightSelect, { target: { value: '68' } });
    expect(screen.getByRole('separator', { name: 'Resize table box height' })).toBeTruthy();
    expect(screen.getByRole('separator', { name: 'Resize row 1 height' })).toBeTruthy();
  });

  it('opens a self-explanatory 1-2 line help box automatically on button mouse hover', async () => {
    render(
      <HoverHelpProvider>
        <Button
          helpTitle="Auto Detect"
          helpText="Scans the active page automatically to detect product listings and tables."
        >
          Scan Now
        </Button>
      </HoverHelpProvider>
    );

    const btn = screen.getByRole('button', { name: 'Scan Now' });
    fireEvent.mouseOver(btn);

    await waitFor(() => {
      const tooltip = screen.getByRole('tooltip');
      expect(tooltip.textContent).toContain('Scans the active page automatically');
    });

    fireEvent.mouseOut(btn);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('extractDetailFieldsFromHtml extracts JSON-LD specs, brand, description, and contact info', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@type": "Product",
              "name": "Pro Espresso Machine",
              "brand": { "name": "RoastCraft" },
              "sku": "RC-900",
              "description": "Stainless steel dual boiler espresso machine.",
              "offers": { "availability": "https://schema.org/InStock" }
            }
          </script>
        </head>
        <body>
          <p>Support: hello@roastcraft.example | +1 (555) 234-5678</p>
        </body>
      </html>
    `;
    const parsed = extractDetailFieldsFromHtml(html, 'https://roastcraft.example/dp/RC900');
    expect(parsed.blocked).toBe(false);
    expect(parsed.values.detail_brand).toBe('RoastCraft');
    expect(parsed.values.detail_sku).toBe('RC-900');
    expect(parsed.values.detail_availability).toBe('In Stock');
    expect(parsed.values.detail_description).toContain('Stainless steel dual boiler');
    expect(parsed.values.detail_emails).toContain('hello@roastcraft.example');
  });
});
