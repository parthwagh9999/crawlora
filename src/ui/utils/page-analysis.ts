import type {
  DetectedTable,
  ExtractedRecord,
  ExtractionConfig,
  FieldSchema,
  PageInspectionResult,
  PaginationStrategy,
  SelectorPickResult,
  StructuredDataBlock,
  WorkflowDefinition
} from '@/types';
import type { ExtendedSettings, PageEntityItem } from '@/ui/types/navigation';

export interface SiteRecognitionSummary {
  domain: string;
  categoryLabel: string;
  recognitionStatus: 'recognized' | 'structured' | 'general' | 'idle';
  tablesCount: number;
  repeatingPatternsCount: number;
  paginationLabel: string;
  suggestedStrategyLabel: string;
  explanationSummary: string;
}

export function inferSiteCategoryLabel(
  inspection: PageInspectionResult | null,
  matchedWorkflow?: WorkflowDefinition | null
): string {
  if (matchedWorkflow) {
    const map: Record<WorkflowDefinition['category'], string> = {
      ecommerce: 'E-Commerce',
      directory: 'Local & Travel',
      realestate: 'Real Estate',
      jobs: 'Jobs & Professional',
      tables: 'Data Tables',
      'structured-data': 'Structured Data',
      leads: 'Contact & Leads',
      media: 'Tech & Media',
      content: 'Content & News',
      custom: 'Custom Recipe'
    };
    return map[matchedWorkflow.category] ?? 'General Web';
  }

  if (!inspection) return 'Not Inspected';

  const domain = inspection.domain.toLowerCase();
  const title = inspection.title.toLowerCase();
  const schemas = inspection.structuredData.map((s) => (s.schemaType ?? '').toLowerCase()).join(' ');

  if (/amazon|ebay|shop|store|bestbuy|walmart|etsy|product/.test(domain + ' ' + schemas)) {
    return 'E-Commerce';
  }
  if (/zillow|realtor|redfin|apartments|trulia|realestate/.test(domain + ' ' + title)) {
    return 'Real Estate';
  }
  if (/indeed|linkedin|glassdoor|lever|greenhouse|jobs|career/.test(domain + ' ' + title)) {
    return 'Jobs & Professional';
  }
  if (/yelp|tripadvisor|maps|directory|restaurant|hotel/.test(domain + ' ' + schemas)) {
    return 'Local & Travel';
  }
  if (/github|news|blog|medium|reddit|forum|youtube/.test(domain + ' ' + title)) {
    return 'Tech & Media';
  }
  if (inspection.tables.some((t) => t.sourceKind === 'html-table')) {
    return 'Tabular Portal';
  }
  return 'General Web';
}

export function describePaginationStrategy(strategy: PaginationStrategy | null | undefined): string {
  if (!strategy || strategy.mode === 'none') {
    return 'Single-page (no pagination detected)';
  }
  switch (strategy.mode) {
    case 'next-button':
      return `Next-button navigation${strategy.selector ? ` (${strategy.selector})` : ''}`;
    case 'numbered-links':
      return 'Numbered page links';
    case 'load-more':
      return 'Incremental "Load More" button';
    case 'infinite-scroll':
      return 'Infinite viewport scroll';
    case 'inner-scroll':
      return 'Inner scrollable container';
    case 'url-pattern':
      return `URL pattern${strategy.urlPattern ? ` (${strategy.urlPattern})` : ''}`;
    default:
      return 'Custom pagination';
  }
}

export function buildSiteRecognitionSummary(
  inspection: PageInspectionResult | null,
  matchedWorkflow?: WorkflowDefinition | null
): SiteRecognitionSummary {
  if (!inspection) {
    return {
      domain: '—',
      categoryLabel: 'Ready to Inspect',
      recognitionStatus: 'idle',
      tablesCount: 0,
      repeatingPatternsCount: 0,
      paginationLabel: 'Not scanned yet',
      suggestedStrategyLabel: 'Run Auto Detect to analyze this page',
      explanationSummary:
        'Click AUTO DETECT DATA or FIND TABLES to inspect the active tab locally and discover tables, repeating cards, and embedded structured metadata.'
    };
  }

  const tablesCount = inspection.tables.filter(
    (t) =>
      t.sourceKind === 'html-table' ||
      t.sourceKind === 'headerless-table' ||
      t.sourceKind === 'aria-table' ||
      t.sourceKind === 'aria-grid'
  ).length;
  const repeatingPatternsCount = inspection.tables.filter(
    (t) =>
      t.sourceKind === 'card-list' ||
      t.sourceKind === 'repeating-list' ||
      t.sourceKind === 'css-grid' ||
      t.sourceKind === 'flexbox'
  ).length;

  const categoryLabel = inferSiteCategoryLabel(inspection, matchedWorkflow);
  const paginationLabel = describePaginationStrategy(inspection.detectedPagination);
  const totalStructures = inspection.tables.length;

  let recognitionStatus: SiteRecognitionSummary['recognitionStatus'] = 'general';
  if (matchedWorkflow) recognitionStatus = 'recognized';
  else if (totalStructures > 0 || inspection.structuredData.length > 0) recognitionStatus = 'structured';

  const parts: string[] = [];
  if (tablesCount > 0) parts.push(`${tablesCount} table${tablesCount === 1 ? '' : 's'}`);
  if (repeatingPatternsCount > 0) {
    parts.push(`${repeatingPatternsCount} repeating pattern${repeatingPatternsCount === 1 ? '' : 's'}`);
  }
  if (inspection.structuredData.length > 0) {
    parts.push(`${inspection.structuredData.length} structured metadata block${inspection.structuredData.length === 1 ? '' : 's'}`);
  }

  const primaryTable =
    inspection.tables.find((t) => t.id === inspection.recommendedTableId) ?? inspection.tables[0];

  const suggestedStrategyLabel = matchedWorkflow
    ? `Use "${matchedWorkflow.name}" workflow`
    : primaryTable
      ? `Extract "${primaryTable.label}" (${primaryTable.rowCount} rows × ${primaryTable.columnCount} cols)`
      : inspection.structuredData.length > 0
        ? 'Load embedded structured data from Find Data'
        : 'Use Select Elements to pick repeating items visually';

  const explanationSummary =
    parts.length > 0
      ? `Website recognized (${inspection.domain}). Detected: ${parts.join(', ')}. ${
          inspection.detectedPagination && inspection.detectedPagination.mode !== 'none'
            ? `Pagination detected: ${paginationLabel}.`
            : 'No multi-page pagination control detected on this view.'
        }`
      : `Inspected ${inspection.domain}, but no automatic tables or repeating lists were matched. Use Select Elements to point to a repeating card or item directly.`;

  return {
    domain: inspection.domain,
    categoryLabel,
    recognitionStatus,
    tablesCount,
    repeatingPatternsCount,
    paginationLabel,
    suggestedStrategyLabel,
    explanationSummary
  };
}

export function getTableConfidenceLabel(confidence: number): 'High' | 'Medium' | 'Low' {
  const pct = confidence <= 1 ? confidence * 100 : confidence;
  if (pct >= 75) return 'High';
  if (pct >= 45) return 'Medium';
  return 'Low';
}

export function getRegionLabel(region: DetectedTable['region']): string {
  switch (region) {
    case 'main':
      return 'Main content';
    case 'sidebar':
      return 'Sidebar';
    case 'scrollable':
      return 'Scrollable container';
    case 'modal':
      return 'Modal / Dialog';
    case 'header':
      return 'Header';
    case 'footer':
      return 'Footer';
    default:
      return 'Page body';
  }
}

function flattenStructuredRecord(
  item: Record<string, unknown>,
  prefix = ''
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(item)) {
    const key = prefix ? `${prefix}_${k}` : k;
    if (v === null || v === undefined) continue;
    if (Array.isArray(v)) {
      out[key] = v
        .map((entry) => (typeof entry === 'object' && entry !== null ? JSON.stringify(entry) : String(entry)))
        .join('; ');
    } else if (typeof v === 'object') {
      const nested = flattenStructuredRecord(v as Record<string, unknown>, key);
      Object.assign(out, nested);
    } else {
      out[key] = String(v);
    }
  }
  return out;
}

function blockToRows(block: StructuredDataBlock): Record<string, string>[] {
  const list = Array.isArray(block.rawData) ? block.rawData : [block.rawData];
  return list.map((entry) => flattenStructuredRecord(entry));
}

function buildFieldsFromRows(rows: Record<string, string>[]): FieldSchema[] {
  const keys = new Set<string>();
  for (const row of rows.slice(0, 25)) {
    for (const k of Object.keys(row)) {
      keys.add(k);
    }
  }
  return Array.from(keys).map((key, idx) => {
    const samples = rows
      .map((r) => r[key] ?? '')
      .filter((v) => v.length > 0)
      .slice(0, 3);
    const sampleJoin = samples.join(' ');
    const dataType: FieldSchema['dataType'] =
      /^https?:\/\//i.test(sampleJoin)
        ? /\.(png|jpe?g|webp|gif|svg)/i.test(sampleJoin)
          ? 'image'
          : 'url'
        : /@/.test(sampleJoin)
          ? 'email'
          : /[$€£¥]/.test(sampleJoin)
            ? 'currency'
            : 'text';

    return {
      id: `entity-field-${idx}-${key}`,
      name: key.replace(/_/g, ' '),
      key,
      selector: key,
      attribute: 'text',
      dataType,
      sampleValues: samples,
      confidence: 0.9,
      nullable: true,
      enabled: true
    };
  });
}

export function extractPageEntitiesFromInspection(
  inspection: PageInspectionResult | null
): PageEntityItem[] {
  if (!inspection) return [];

  const entities: PageEntityItem[] = [];

  // 1. Structured Data blocks (JSON-LD, Microdata, Open Graph, Meta)
  const byFormat = new Map<StructuredDataBlock['format'], StructuredDataBlock[]>();
  for (const block of inspection.structuredData) {
    const arr = byFormat.get(block.format) ?? [];
    arr.push(block);
    byFormat.set(block.format, arr);
  }

  const formatMeta: Record<
    StructuredDataBlock['format'],
    { kind: PageEntityItem['kind']; label: string; description: string }
  > = {
    'json-ld': {
      kind: 'json-ld',
      label: 'JSON-LD & Schema.org',
      description: 'Machine-readable structured product, business, article, or event blocks embedded in <script type="application/ld+json">.'
    },
    microdata: {
      kind: 'microdata',
      label: 'HTML Microdata (itemscope/itemprop)',
      description: 'Inline Schema.org attributes attached directly to visible DOM elements.'
    },
    'open-graph': {
      kind: 'open-graph',
      label: 'Open Graph Tags',
      description: 'Social & preview metadata (<meta property="og:...">) describing title, image, URL, and price.'
    },
    meta: {
      kind: 'embedded-json',
      label: 'Page Meta & Embedded JSON',
      description: 'Standard <meta> tags, RDFa attributes, or embedded JSON state payloads found on the page.'
    }
  };

  for (const [format, blocks] of byFormat.entries()) {
    const rows = blocks.flatMap(blockToRows);
    if (rows.length === 0) continue;
    const fields = buildFieldsFromRows(rows);
    const meta = formatMeta[format];
    entities.push({
      id: `entity-${format}`,
      kind: meta.kind,
      label: meta.label,
      description: meta.description,
      count: blocks.reduce((sum, b) => sum + Math.max(1, b.itemCount), 0),
      sampleValues: rows
        .slice(0, 3)
        .map((r) => Object.values(r).filter(Boolean).slice(0, 2).join(' · '))
        .filter(Boolean),
      fields,
      rows
    });
  }

  // 2. Unstructured field entities inferred across detected tables/cards
  const allRows = inspection.tables.flatMap((t) => t.previewRows);
  const allFields = inspection.tables.flatMap((t) => t.fields);

  const collectByPredicate = (
    id: string,
    kind: PageEntityItem['kind'],
    label: string,
    description: string,
    fieldMatch: (f: FieldSchema) => boolean,
    valueRegex?: RegExp
  ) => {
    const matchedKeys = new Set(allFields.filter(fieldMatch).map((f) => f.key));
    const vals: string[] = [];
    for (const row of allRows) {
      for (const [k, v] of Object.entries(row)) {
        if (!v) continue;
        if (matchedKeys.has(k) || (valueRegex && valueRegex.test(v))) {
          if (!vals.includes(v)) vals.push(v);
        }
      }
    }
    if (vals.length > 0) {
      const rows = vals.map((v, i) => ({ index: String(i + 1), value: v }));
      entities.push({
        id,
        kind,
        label,
        description,
        count: vals.length,
        sampleValues: vals.slice(0, 4),
        fields: [
          {
            id: `${id}-value`,
            name: label,
            key: 'value',
            selector: '*',
            attribute: kind === 'links' ? 'href' : kind === 'images' ? 'src' : 'text',
            dataType:
              kind === 'links'
                ? 'url'
                : kind === 'images'
                  ? 'image'
                  : kind === 'prices'
                    ? 'currency'
                    : kind === 'emails'
                      ? 'email'
                      : kind === 'phones'
                        ? 'phone'
                        : kind === 'dates'
                          ? 'date'
                          : 'text',
            sampleValues: vals.slice(0, 3),
            confidence: 0.85,
            nullable: false,
            enabled: true
          }
        ],
        rows
      });
    }
  };

  collectByPredicate(
    'entity-links',
    'links',
    'Hyperlinks (URLs)',
    'Navigable page, product, or profile URLs discovered in detected blocks.',
    (f) => f.dataType === 'url' || f.attribute === 'href',
    /^https?:\/\//i
  );
  collectByPredicate(
    'entity-images',
    'images',
    'Images & Thumbnails',
    'Image URLs including lazy-loaded data-src and srcset assets.',
    (f) => f.dataType === 'image' || f.attribute === 'src'
  );
  collectByPredicate(
    'entity-prices',
    'prices',
    'Prices & Currency Values',
    'Monetary amounts detected across listings and tables.',
    (f) => f.dataType === 'currency',
    /(?:[$€£¥]|USD|EUR|GBP)\s*\d/i
  );
  collectByPredicate(
    'entity-emails',
    'emails',
    'Email Addresses',
    'Email contacts extracted from visible text or mailto links.',
    (f) => f.dataType === 'email',
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
  );
  collectByPredicate(
    'entity-phones',
    'phones',
    'Phone Numbers',
    'Telephone strings formatted or unformatted inside directory cards.',
    (f) => f.dataType === 'phone',
    /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/
  );
  collectByPredicate(
    'entity-dates',
    'dates',
    'Dates & Timestamps',
    'Published dates, event dates, and schedule strings.',
    (f) => f.dataType === 'date'
  );

  return entities;
}

export function buildConfigFromTable(
  table: DetectedTable,
  inspection: PageInspectionResult | null,
  settings: ExtendedSettings,
  includeHidden = false
): ExtractionConfig {
  return {
    id: `cfg-${Date.now()}`,
    name: `${table.label} (${inspection?.domain ?? 'page'})`,
    targetUrl: inspection?.url,
    containerSelector: table.selector,
    rowSelector: table.rowSelector,
    fields: table.fields.map((f) => ({ ...f })),
    pagination: table.paginationHint ??
      inspection?.detectedPagination ?? {
        mode: 'none',
        maxPages: settings.defaultMaxPages,
        delayMs: settings.defaultPageDelayMs,
        stopOnDuplicateBatch: true
      },
    includeHiddenColumns: includeHidden,
    deduplicateRows: settings.autoDeduplicate,
    maxRecords: settings.defaultMaxRecords,
    waitAfterActionMs: settings.defaultPageDelayMs,
    timeoutMs: settings.defaultTimeoutMs,
    cleaningRules: []
  };
}

export function buildConfigFromPicker(
  pick: SelectorPickResult,
  isRepeating: boolean,
  inspection: PageInspectionResult | null,
  settings: ExtendedSettings
): ExtractionConfig {
  const rowSelector = pick.selector;
  const fields: FieldSchema[] = [
    {
      id: `pick-text-${Date.now()}`,
      name: 'Text',
      key: 'text',
      selector: ':scope',
      attribute: 'text',
      dataType: 'text',
      sampleValues: pick.sampleText ? [pick.sampleText] : [],
      confidence: 0.95,
      nullable: false,
      enabled: true
    }
  ];

  if (pick.attributes.href) {
    fields.push({
      id: `pick-href-${Date.now()}`,
      name: 'Link URL',
      key: 'link_url',
      selector: ':scope',
      attribute: 'href',
      dataType: 'url',
      sampleValues: [pick.attributes.href],
      confidence: 0.9,
      nullable: true,
      enabled: true
    });
  }

  if (pick.attributes.src) {
    fields.push({
      id: `pick-src-${Date.now()}`,
      name: 'Image URL',
      key: 'image_url',
      selector: ':scope',
      attribute: 'src',
      dataType: 'image',
      sampleValues: [pick.attributes.src],
      confidence: 0.9,
      nullable: true,
      enabled: true
    });
  }

  return {
    id: `cfg-pick-${Date.now()}`,
    name: `Selected ${isRepeating ? 'Repeating Group' : 'Element'} (${inspection?.domain ?? 'page'})`,
    targetUrl: inspection?.url,
    containerSelector: 'body',
    rowSelector,
    fields,
    pagination: inspection?.detectedPagination ?? {
      mode: 'none',
      maxPages: settings.defaultMaxPages,
      delayMs: settings.defaultPageDelayMs,
      stopOnDuplicateBatch: true
    },
    deduplicateRows: settings.autoDeduplicate,
    maxRecords: isRepeating ? settings.defaultMaxRecords : 1,
    waitAfterActionMs: settings.defaultPageDelayMs,
    timeoutMs: settings.defaultTimeoutMs,
    cleaningRules: []
  };
}

export function entityRowsToRecords(
  entity: PageEntityItem,
  sourceUrl: string
): ExtractedRecord[] {
  const now = Date.now();
  return entity.rows.map((row, idx) => ({
    id: `${entity.id}-row-${idx}`,
    rowIndex: idx,
    pageIndex: 0,
    sourceUrl,
    extractedAt: now,
    values: { ...row }
  }));
}

export function createEmptyConfig(settings: ExtendedSettings): ExtractionConfig {
  return {
    id: `cfg-default-${Date.now()}`,
    name: 'Custom Extraction',
    containerSelector: 'body',
    rowSelector: 'table tbody tr',
    fields: [],
    pagination: {
      mode: settings.defaultPaginationMode,
      maxPages: settings.defaultMaxPages,
      delayMs: settings.defaultPageDelayMs,
      stopOnDuplicateBatch: true
    },
    deduplicateRows: settings.autoDeduplicate,
    maxRecords: settings.defaultMaxRecords,
    waitAfterActionMs: settings.defaultPageDelayMs,
    timeoutMs: settings.defaultTimeoutMs,
    cleaningRules: []
  };
}
