import type {
  ContainerRegion,
  DetectedTable,
  FieldDataType,
  FieldExtractAttribute,
  FieldSchema,
  PaginationStrategy,
  TableSourceKind
} from '@/types';
import {
  computeBoundingBox,
  generateRelativeSelector,
  generateUniqueSelector,
  getContainerRegion,
  isElementVisible,
  isScrollableElement,
  normalizeWhitespace,
  safeQuerySelector,
  safeQuerySelectorAll,
  slugifyKey
} from '@/utils/dom-utils';

export type ConfidenceLevel = 'High' | 'Medium' | 'Low';

export interface AnalyzedTable extends DetectedTable {
  confidenceLevel: ConfidenceLevel;
  emptyCellCount: number;
  duplicateRowCount: number;
  hiddenColumnCount: number;
  hiddenColumns: string[];
  nestedLinkCount: number;
  embeddedImageCount: number;
  hasExpandableRows: boolean;
  expandControlSelector?: string;
  paginationStatus: string;
}

export interface TableFinderOptions {
  includeHidden?: boolean;
  maxPreviewRows?: number;
  includeRepeatingLists?: boolean;
  detectedPagination?: PaginationStrategy | null;
}

interface MatrixCell {
  text: string;
  el: Element | null;
  hasLink: boolean;
  hasImage: boolean;
  isHidden: boolean;
}

const CURRENCY_RE =
  /^(?:[-+(]?\s*(?:[$€£¥₹]|USD|EUR|GBP|CAD|AUD)\s*[\d.,]+(?:\)?)|[-+]?[\d.,]+\s*(?:USD|EUR|GBP))$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE =
  /^(?:\d{4}[-/]\d{2}[-/]\d{2}(?:\s+\d{2}:\d{2}(?:\s*[A-Z]{2,4})?)?|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{1,2}-[A-Za-z]{3}-\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})$/;
const RATING_RE = /^(?:\d(?:\.\d)?\s*(?:\/\s*5|out of 5|stars?)|★\s*\d(?:\.\d)?)$/i;
const NUMBER_RE = /^[-+]?\d{1,3}(?:,\d{3})*(?:\.\d+)?%?$/;
const URL_RE = /^https?:\/\/\S+$/i;
const PHONE_RE = /^(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}$/;

export function getConfidenceLevel(score: number): ConfidenceLevel {
  if (score >= 75) return 'High';
  if (score >= 45) return 'Medium';
  return 'Low';
}

export function inferFieldDataType(samples: string[], hasImageOnly = false): FieldDataType {
  const nonEmpty = samples.map((s) => normalizeWhitespace(s)).filter(Boolean);
  if (nonEmpty.length === 0) {
    return hasImageOnly ? 'image' : 'text';
  }

  const ratio = (pred: (v: string) => boolean): number => {
    let matches = 0;
    for (const v of nonEmpty) {
      if (pred(v)) matches += 1;
    }
    return matches / nonEmpty.length;
  };

  if (ratio((v) => EMAIL_RE.test(v)) >= 0.6) return 'email';
  if (ratio((v) => URL_RE.test(v)) >= 0.6) return 'url';
  if (ratio((v) => CURRENCY_RE.test(v)) >= 0.6) return 'currency';
  if (ratio((v) => RATING_RE.test(v)) >= 0.6) return 'rating';
  if (ratio((v) => DATE_RE.test(v)) >= 0.6) return 'date';
  if (ratio((v) => NUMBER_RE.test(v)) >= 0.7) return 'number';
  if (
    ratio((v) => {
      if (!PHONE_RE.test(v) || DATE_RE.test(v)) return false;
      const digits = v.replace(/\D/g, '');
      return digits.length >= 7 && digits.length <= 15;
    }) >= 0.6
  ) {
    return 'phone';
  }
  if (
    ratio((v) => /^(true|false|yes|no)$/i.test(v)) >= 0.8
  ) {
    return 'boolean';
  }

  return 'text';
}

function isHiddenNode(el: Element): boolean {
  if (!isElementVisible(el)) {
    return true;
  }
  if (el.classList.contains('sr-only') || el.classList.contains('visually-hidden')) {
    return true;
  }
  const view = el.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === 'function') {
    const style = view.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      (style.width === '1px' && style.height === '1px' && style.overflow === 'hidden')
    ) {
      return true;
    }
  }
  return false;
}

function makeUniqueColumnKeys(headers: string[]): Array<{ name: string; key: string }> {
  const used = new Map<string, number>();
  return headers.map((rawName, idx) => {
    const cleanName = normalizeWhitespace(rawName) || `Column ${idx + 1}`;
    const baseKey = slugifyKey(cleanName, `col_${idx + 1}`);
    const seen = used.get(baseKey) ?? 0;
    used.set(baseKey, seen + 1);
    const key = seen === 0 ? baseKey : `${baseKey}_${seen + 1}`;
    return { name: cleanName, key };
  });
}

function findScrollableAncestor(el: Element): {
  isScrollable: boolean;
  scrollContainerSelector?: string;
} {
  if (isScrollableElement(el)) {
    return {
      isScrollable: true,
      scrollContainerSelector: generateUniqueSelector(el)
    };
  }
  let parent = el.parentElement;
  let steps = 0;
  while (parent && steps < 4 && parent.tagName.toLowerCase() !== 'body') {
    if (isScrollableElement(parent) || hasScrollOverflowStyle(parent)) {
      return {
        isScrollable: true,
        scrollContainerSelector: generateUniqueSelector(parent)
      };
    }
    parent = parent.parentElement;
    steps += 1;
  }
  return { isScrollable: false };
}

function hasScrollOverflowStyle(el: Element): boolean {
  const view = el.ownerDocument?.defaultView;
  if (!view || typeof view.getComputedStyle !== 'function') {
    return false;
  }
  const style = view.getComputedStyle(el);
  return style.overflowY === 'auto' || style.overflowY === 'scroll';
}

function computeTableConfidence(params: {
  sourceKind: TableSourceKind;
  region: ContainerRegion;
  hasHeaders: boolean;
  rowCount: number;
  columnCount: number;
  isVisible: boolean;
}): number {
  let score = 45;
  switch (params.sourceKind) {
    case 'html-table':
      score = 62;
      break;
    case 'aria-table':
    case 'aria-grid':
      score = 58;
      break;
    case 'headerless-table':
      score = 50;
      break;
    case 'css-grid':
    case 'flexbox':
      score = 48;
      break;
    case 'card-list':
    case 'repeating-list':
      score = 44;
      break;
    default:
      score = 42;
  }

  if (params.region === 'main' || params.region === 'scrollable') {
    score += 15;
  } else if (params.region === 'unknown') {
    score += 6;
  } else if (params.region === 'sidebar') {
    score -= 24;
  } else if (params.region === 'header' || params.region === 'footer') {
    score -= 28;
  }

  if (params.hasHeaders) score += 10;
  if (params.rowCount >= 3) score += 8;
  if (params.rowCount >= 10) score += 6;
  if (params.rowCount >= 50) score += 4;
  if (params.rowCount < 2) score -= 22;
  if (params.columnCount >= 3) score += 5;
  if (params.columnCount < 2) score -= 18;
  if (params.isVisible) score += 4;
  else score -= 35;

  return Math.max(0, Math.min(100, Math.round(score)));
}

function expandTableRowsToMatrix(rows: HTMLTableRowElement[]): {
  matrix: MatrixCell[][];
  colCount: number;
  hasColspanOrRowspan: boolean;
} {
  const matrix: MatrixCell[][] = [];
  const occupied = new Map<string, MatrixCell>();
  let maxCol = 0;
  let hasSpans = false;

  for (let r = 0; r < rows.length; r += 1) {
    const tr = rows[r]!;
    const rowCells: MatrixCell[] = [];
    let c = 0;

    const cells = Array.from(tr.children).filter(
      (child): child is HTMLTableCellElement => {
        const t = child.tagName.toLowerCase();
        return t === 'th' || t === 'td';
      }
    );

    for (const cell of cells) {
      while (occupied.has(`${r}:${c}`)) {
        rowCells[c] = occupied.get(`${r}:${c}`)!;
        c += 1;
      }

      const rawColSpan = Number(cell.getAttribute('colspan') ?? '1');
      const rawRowSpan = Number(cell.getAttribute('rowspan') ?? '1');
      const colSpan = Number.isFinite(rawColSpan) && rawColSpan > 1 ? Math.min(rawColSpan, 50) : 1;
      const rowSpan = Number.isFinite(rawRowSpan) && rawRowSpan > 1 ? Math.min(rawRowSpan, 50) : 1;
      if (colSpan > 1 || rowSpan > 1) {
        hasSpans = true;
      }

      const entry: MatrixCell = {
        text: normalizeWhitespace(cell.textContent ?? ''),
        el: cell,
        hasLink: cell.querySelector('a[href]') !== null,
        hasImage: cell.querySelector('img') !== null,
        isHidden: isHiddenNode(cell)
      };

      for (let dr = 0; dr < rowSpan; dr += 1) {
        for (let dc = 0; dc < colSpan; dc += 1) {
          const targetR = r + dr;
          const targetC = c + dc;
          if (dr === 0) {
            rowCells[targetC] = entry;
          } else {
            occupied.set(`${targetR}:${targetC}`, entry);
          }
          if (targetC + 1 > maxCol) {
            maxCol = targetC + 1;
          }
        }
      }

      c += colSpan;
    }

    while (occupied.has(`${r}:${c}`)) {
      rowCells[c] = occupied.get(`${r}:${c}`)!;
      c += 1;
      if (c > maxCol) maxCol = c;
    }

    matrix.push(rowCells);
  }

  return { matrix, colCount: maxCol, hasColspanOrRowspan: hasSpans };
}

function isExpandableDetailRow(
  tr: HTMLTableRowElement,
  prevRow: HTMLTableRowElement | undefined,
  expectedCols: number
): boolean {
  if (
    tr.classList.contains('detail-row') ||
    tr.classList.contains('details-row') ||
    tr.classList.contains('expanded-row')
  ) {
    return true;
  }

  const cells = Array.from(tr.children).filter((c) => {
    const tag = c.tagName.toLowerCase();
    return tag === 'td' || tag === 'th';
  });
  if (cells.length === 1 && expectedCols > 1) {
    const colspan = Number(cells[0]!.getAttribute('colspan') ?? '1');
    if (colspan >= expectedCols - 1) {
      if (
        prevRow &&
        prevRow.querySelector('[aria-expanded], .toggle-detail-btn, [data-target], button')
      ) {
        return true;
      }
      if (!isElementVisible(tr)) {
        return true;
      }
    }
  }
  return false;
}

function buildFieldsAndPreview(params: {
  columnNames: string[];
  dataMatrix: MatrixCell[][];
  colCount: number;
  hiddenColumnIndices: Set<number>;
  includeHidden: boolean;
  maxPreviewRows: number;
  cellSelectors?: string[];
}): {
  fields: FieldSchema[];
  previewRows: Record<string, string>[];
  emptyCellCount: number;
  duplicateRowCount: number;
  nestedLinkCount: number;
  embeddedImageCount: number;
} {
  const activeIndices: number[] = [];
  for (let c = 0; c < params.colCount; c += 1) {
    if (params.includeHidden || !params.hiddenColumnIndices.has(c)) {
      activeIndices.push(c);
    }
  }

  const activeHeaderNames = activeIndices.map(
    (idx) => params.columnNames[idx] ?? `Column ${idx + 1}`
  );
  const namedCols = makeUniqueColumnKeys(activeHeaderNames);

  let emptyCellCount = 0;
  let nestedLinkCount = 0;
  let embeddedImageCount = 0;
  const seenRowSignatures = new Set<string>();
  let duplicateRowCount = 0;

  const colSamples: string[][] = activeIndices.map(() => []);
  const colImageOnlyFlags: boolean[] = activeIndices.map(() => false);
  const previewRows: Record<string, string>[] = [];

  for (let r = 0; r < params.dataMatrix.length; r += 1) {
    const row = params.dataMatrix[r]!;
    const rowValues: string[] = [];
    const previewObj: Record<string, string> = {};

    for (let i = 0; i < activeIndices.length; i += 1) {
      const colIdx = activeIndices[i]!;
      const cell = row[colIdx];
      const text = cell?.text ?? '';
      if (!text) {
        emptyCellCount += 1;
      }
      if (cell?.hasLink) {
        nestedLinkCount += 1;
      }
      if (cell?.hasImage) {
        embeddedImageCount += 1;
        if (!text) {
          colImageOnlyFlags[i] = true;
        }
      }

      rowValues.push(text);
      if (colSamples[i]!.length < 15 && text) {
        colSamples[i]!.push(text);
      }
      previewObj[namedCols[i]!.key] = text;
    }

    const nonEmptyRow = rowValues.some((v) => v.length > 0);
    if (nonEmptyRow) {
      const sig = rowValues.map((v) => v.toLowerCase()).join('\u0001');
      if (seenRowSignatures.has(sig)) {
        duplicateRowCount += 1;
      } else {
        seenRowSignatures.add(sig);
      }
    }

    if (previewRows.length < params.maxPreviewRows) {
      previewRows.push(previewObj);
    }
  }

  const fields: FieldSchema[] = namedCols.map((col, idx) => {
    const rawColIdx = activeIndices[idx]!;
    const samples = colSamples[idx] ?? [];
    const isImageCol = colImageOnlyFlags[idx] ?? false;
    const dataType = inferFieldDataType(samples, isImageCol);
    const attribute: FieldExtractAttribute = isImageCol ? 'src' : 'text';
    const nullable = params.dataMatrix.some(
      (row) => !(row[rawColIdx]?.text ?? '').trim()
    );
    const selector =
      params.cellSelectors?.[rawColIdx] ??
      `td:nth-child(${rawColIdx + 1}), th:nth-child(${rawColIdx + 1})`;

    return {
      id: `field_${col.key}_${rawColIdx}`,
      name: col.name,
      key: col.key,
      selector,
      attribute,
      dataType,
      sampleValues: samples.slice(0, 5),
      confidence: samples.length > 0 ? 0.92 : 0.65,
      nullable,
      enabled: true,
      columnIndex: rawColIdx
    };
  });

  return {
    fields,
    previewRows,
    emptyCellCount,
    duplicateRowCount,
    nestedLinkCount,
    embeddedImageCount
  };
}

function getDirectBodyRows(tableEl: HTMLTableElement): {
  headerRows: HTMLTableRowElement[];
  bodyRows: HTMLTableRowElement[];
  hasHeaders: boolean;
} {
  const allRows = Array.from(tableEl.rows).filter(
    (tr) => tr.closest('table') === tableEl
  );

  const theadRows = allRows.filter((tr) => tr.parentElement?.tagName.toLowerCase() === 'thead');
  if (theadRows.length > 0) {
    const bodyRows = allRows.filter(
      (tr) => tr.parentElement?.tagName.toLowerCase() !== 'thead'
    );
    return { headerRows: theadRows, bodyRows, hasHeaders: true };
  }

  if (allRows.length > 0) {
    const firstRow = allRows[0]!;
    const cells = Array.from(firstRow.children);
    const thCount = cells.filter((c) => c.tagName.toLowerCase() === 'th').length;
    if (thCount > 0 && thCount >= Math.ceil(cells.length / 2)) {
      return {
        headerRows: [firstRow],
        bodyRows: allRows.slice(1),
        hasHeaders: true
      };
    }
  }

  return { headerRows: [], bodyRows: allRows, hasHeaders: false };
}

function analyzeHtmlTable(
  tableEl: HTMLTableElement,
  index: number,
  options: Required<Pick<TableFinderOptions, 'includeHidden' | 'maxPreviewRows'>>,
  paginationStatus: string,
  detectedPagination: PaginationStrategy | null
): AnalyzedTable | null {
  const { headerRows, bodyRows, hasHeaders } = getDirectBodyRows(tableEl);
  if (headerRows.length === 0 && bodyRows.length === 0) {
    return null;
  }

  const headerExpanded =
    headerRows.length > 0
      ? expandTableRowsToMatrix(headerRows)
      : { matrix: [], colCount: 0, hasColspanOrRowspan: false };

  // Filter out expandable detail rows before building body matrix
  const primaryBodyRows: HTMLTableRowElement[] = [];
  let hasExpandableRows = false;
  let expandControlSelector: string | undefined;

  const estimatedCols = Math.max(
    headerExpanded.colCount,
    bodyRows[0]?.cells.length ?? 0
  );

  for (let i = 0; i < bodyRows.length; i += 1) {
    const tr = bodyRows[i]!;
    if (isExpandableDetailRow(tr, bodyRows[i - 1], estimatedCols)) {
      hasExpandableRows = true;
      if (!expandControlSelector) {
        const btn = bodyRows[i - 1]?.querySelector(
          'button, [aria-expanded], .toggle-detail-btn'
        );
        if (btn) {
          expandControlSelector = generateRelativeSelector(btn, tableEl);
        }
      }
      continue;
    }
    primaryBodyRows.push(tr);
  }

  if (primaryBodyRows.length === 0) {
    return null;
  }

  const bodyExpanded = expandTableRowsToMatrix(primaryBodyRows);
  const colCount = Math.max(headerExpanded.colCount, bodyExpanded.colCount);
  if (colCount === 0) {
    return null;
  }

  const columnNames: string[] = [];
  const hiddenColumnIndices = new Set<number>();
  const hiddenColumns: string[] = [];

  for (let c = 0; c < colCount; c += 1) {
    const parts: string[] = [];
    let isColHidden = false;

    for (const hRow of headerExpanded.matrix) {
      const hCell = hRow[c];
      if (hCell) {
        if (hCell.isHidden) isColHidden = true;
        if (hCell.text && parts[parts.length - 1] !== hCell.text) {
          parts.push(hCell.text);
        }
      }
    }

    if (!isColHidden && bodyExpanded.matrix.length > 0) {
      const sampleBodyCells = bodyExpanded.matrix.slice(0, 5).map((r) => r[c]);
      const validCells = sampleBodyCells.filter((x): x is MatrixCell => Boolean(x));
      if (validCells.length > 0 && validCells.every((x) => x.isHidden)) {
        isColHidden = true;
      }
    }

    const colName = parts.length > 0 ? parts.join(' - ') : `Column ${c + 1}`;
    columnNames.push(colName);
    if (isColHidden) {
      hiddenColumnIndices.add(c);
      hiddenColumns.push(colName);
    }
  }

  const tableSelector = generateUniqueSelector(tableEl);
  const hasTbody = tableEl.querySelector(':scope > tbody') !== null;
  const rowSelector = hasExpandableRows
    ? `${tableSelector} tbody tr:not(.detail-row)`
    : hasTbody
      ? `${tableSelector} tbody tr`
      : hasHeaders
        ? `${tableSelector} tr:not(:first-child)`
        : `${tableSelector} tr`;

  const cellSelectors = Array.from({ length: colCount }, (_, c) => `td:nth-child(${c + 1})`);
  const built = buildFieldsAndPreview({
    columnNames,
    dataMatrix: bodyExpanded.matrix,
    colCount,
    hiddenColumnIndices,
    includeHidden: options.includeHidden,
    maxPreviewRows: options.maxPreviewRows,
    cellSelectors
  });

  const scrollInfo = findScrollableAncestor(tableEl);
  const region = scrollInfo.isScrollable
    ? getContainerRegion(tableEl) === 'sidebar'
      ? 'sidebar'
      : 'scrollable'
    : getContainerRegion(tableEl);
  const sourceKind: TableSourceKind = hasHeaders ? 'html-table' : 'headerless-table';
  const confidence = computeTableConfidence({
    sourceKind,
    region,
    hasHeaders,
    rowCount: bodyExpanded.matrix.length,
    columnCount: built.fields.length,
    isVisible: isElementVisible(tableEl)
  });

  const label =
    tableEl.getAttribute('aria-label') ||
    normalizeWhitespace(tableEl.querySelector('caption')?.textContent ?? '') ||
    `Table ${String(index + 1).padStart(2, '0')}`;

  return {
    id: `table_${index + 1}_${slugifyKey(tableEl.id || label, 'html')}`,
    label,
    sourceKind,
    region,
    selector: tableSelector,
    rowSelector,
    headerSelector: hasHeaders ? `${tableSelector} thead tr, ${tableSelector} tr:first-child` : undefined,
    rowCount: bodyExpanded.matrix.length,
    columnCount: built.fields.length,
    hasHeaders,
    hasColspanOrRowspan: headerExpanded.hasColspanOrRowspan || bodyExpanded.hasColspanOrRowspan,
    isScrollable: scrollInfo.isScrollable,
    scrollContainerSelector: scrollInfo.scrollContainerSelector,
    confidence,
    confidenceLevel: getConfidenceLevel(confidence),
    boundingBox: computeBoundingBox(tableEl),
    fields: built.fields,
    previewRows: built.previewRows,
    paginationHint: detectedPagination ?? undefined,
    emptyCellCount: built.emptyCellCount,
    duplicateRowCount: built.duplicateRowCount,
    hiddenColumnCount: hiddenColumns.length,
    hiddenColumns,
    nestedLinkCount: built.nestedLinkCount,
    embeddedImageCount: built.embeddedImageCount,
    hasExpandableRows,
    expandControlSelector,
    paginationStatus
  };
}

function getDisplayStyle(el: Element): string {
  const view = el.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === 'function') {
    return view.getComputedStyle(el).display || '';
  }
  return (el as HTMLElement).style?.display || '';
}

function getFlexDirection(el: Element): string {
  const view = el.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === 'function') {
    return view.getComputedStyle(el).flexDirection || '';
  }
  return (el as HTMLElement).style?.flexDirection || '';
}

function analyzeAriaTables(
  doc: Document,
  startIndex: number,
  options: Required<Pick<TableFinderOptions, 'includeHidden' | 'maxPreviewRows'>>,
  paginationStatus: string,
  detectedPagination: PaginationStrategy | null
): AnalyzedTable[] {
  const results: AnalyzedTable[] = [];
  const containers = safeQuerySelectorAll(doc, '[role="table"], [role="grid"]');

  for (const container of containers) {
    if (container.tagName.toLowerCase() === 'table') continue;
    const role = container.getAttribute('role');
    const sourceKind: TableSourceKind = role === 'grid' ? 'aria-grid' : 'aria-table';

    const rows = safeQuerySelectorAll(container, '[role="row"]').filter(
      (r) => r.closest('[role="table"], [role="grid"]') === container
    );
    if (rows.length < 2) continue;

    const headerRows: Element[] = [];
    const dataRows: Element[] = [];
    for (const r of rows) {
      const hasColHeader = safeQuerySelector(r, '[role="columnheader"]') !== null;
      if (hasColHeader && dataRows.length === 0) {
        headerRows.push(r);
      } else {
        dataRows.push(r);
      }
    }

    if (dataRows.length === 0) continue;

    const extractRowCells = (rowEl: Element): MatrixCell[] => {
      const cells = safeQuerySelectorAll(
        rowEl,
        '[role="columnheader"], [role="cell"], [role="gridcell"], [role="rowheader"]'
      ).filter((cell) => cell.closest('[role="row"]') === rowEl);

      return cells.map((cell) => ({
        text: normalizeWhitespace(cell.textContent ?? ''),
        el: cell,
        hasLink: cell.querySelector('a[href]') !== null,
        hasImage: cell.querySelector('img') !== null,
        isHidden: isHiddenNode(cell)
      }));
    };

    const headerCells = headerRows[0] ? extractRowCells(headerRows[0]) : [];
    const dataMatrix = dataRows.map(extractRowCells);
    const colCount = Math.max(
      headerCells.length,
      ...dataMatrix.map((r) => r.length)
    );
    if (colCount < 2) continue;

    const hiddenColumnIndices = new Set<number>();
    const hiddenColumns: string[] = [];
    const columnNames = Array.from({ length: colCount }, (_, c) => {
      const name = headerCells[c]?.text || `Column ${c + 1}`;
      if (headerCells[c]?.isHidden) {
        hiddenColumnIndices.add(c);
        hiddenColumns.push(name);
      }
      return name;
    });

    const containerSelector = generateUniqueSelector(container);
    const cellSelectors = Array.from(
      { length: colCount },
      (_, c) => `[role="cell"]:nth-child(${c + 1}), [role="gridcell"]:nth-child(${c + 1})`
    );
    const built = buildFieldsAndPreview({
      columnNames,
      dataMatrix,
      colCount,
      hiddenColumnIndices,
      includeHidden: options.includeHidden,
      maxPreviewRows: options.maxPreviewRows,
      cellSelectors
    });

    const scrollInfo = findScrollableAncestor(container);
    const region = scrollInfo.isScrollable ? 'scrollable' : getContainerRegion(container);
    const hasHeaders = headerCells.length > 0;
    const confidence = computeTableConfidence({
      sourceKind,
      region,
      hasHeaders,
      rowCount: dataMatrix.length,
      columnCount: built.fields.length,
      isVisible: isElementVisible(container)
    });

    const idx = startIndex + results.length;
    const label =
      container.getAttribute('aria-label') ??
      `ARIA ${role === 'grid' ? 'Grid' : 'Table'} ${idx + 1}`;

    const hasRowGroups =
      safeQuerySelectorAll(container, '[role="rowgroup"]').length >= 2;
    const rowSelector = hasRowGroups
      ? `${containerSelector} [role="rowgroup"]:last-of-type [role="row"]`
      : hasHeaders
        ? `${containerSelector} [role="row"]:not(:first-child)`
        : `${containerSelector} [role="row"]`;
    const headerSelector = hasHeaders
      ? hasRowGroups
        ? `${containerSelector} [role="rowgroup"]:first-of-type [role="row"]`
        : `${containerSelector} [role="row"]:first-child`
      : undefined;

    results.push({
      id: `table_${idx + 1}_${slugifyKey(container.id || label, sourceKind)}`,
      label,
      sourceKind,
      region,
      selector: containerSelector,
      rowSelector,
      headerSelector,
      rowCount: dataMatrix.length,
      columnCount: built.fields.length,
      hasHeaders,
      hasColspanOrRowspan: false,
      isScrollable: scrollInfo.isScrollable,
      scrollContainerSelector: scrollInfo.scrollContainerSelector,
      confidence,
      confidenceLevel: getConfidenceLevel(confidence),
      boundingBox: computeBoundingBox(container),
      fields: built.fields,
      previewRows: built.previewRows,
      paginationHint: detectedPagination ?? undefined,
      emptyCellCount: built.emptyCellCount,
      duplicateRowCount: built.duplicateRowCount,
      hiddenColumnCount: hiddenColumns.length,
      hiddenColumns,
      nestedLinkCount: built.nestedLinkCount,
      embeddedImageCount: built.embeddedImageCount,
      hasExpandableRows: false,
      paginationStatus
    });
  }

  return results;
}

function getGridTrackCount(container: Element): number {
  const view = container.ownerDocument?.defaultView;
  const rawCols =
    view && typeof view.getComputedStyle === 'function'
      ? view.getComputedStyle(container).gridTemplateColumns
      : (container as HTMLElement).style?.gridTemplateColumns ?? '';

  if (rawCols && rawCols !== 'none') {
    const tokens = rawCols.trim().split(/\s+/).filter(Boolean);
    if (tokens.length >= 2) {
      return tokens.length;
    }
  }
  return 0;
}

function analyzeCssGridAndFlexTables(
  doc: Document,
  startIndex: number,
  options: Required<Pick<TableFinderOptions, 'includeHidden' | 'maxPreviewRows'>>,
  paginationStatus: string,
  detectedPagination: PaginationStrategy | null
): AnalyzedTable[] {
  const results: AnalyzedTable[] = [];
  const candidates = safeQuerySelectorAll(doc, 'div, section, ul, ol').filter((el) => {
    if (el.closest('table, [role="table"], [role="grid"]')) return false;
    if (el.querySelector('table, [role="table"], [role="grid"], main, aside')) return false;
    return true;
  });

  for (const el of candidates) {
    const display = getDisplayStyle(el);
    const isGrid = display === 'grid' || display === 'inline-grid' || el.className.includes('grid-table');
    const isFlexCol =
      (display === 'flex' || display === 'inline-flex' || el.className.includes('flex-table')) &&
      (getFlexDirection(el) === 'column' || el.className.includes('flex-table'));

    if (!isGrid && !isFlexCol) {
      continue;
    }

    const children = Array.from(el.children);
    if (children.length < 3) continue;

    // Pattern 1: Row wrapper children (Flexbox table OR CSS Grid with `display: contents` rows)
    const rowChildren = children.filter((child) => {
      const childDisplay = getDisplayStyle(child);
      return (
        childDisplay === 'contents' ||
        childDisplay === 'flex' ||
        child.className.includes('row')
      );
    });

    if (rowChildren.length >= 2) {
      const headerLeadCells = children.filter(
        (child) =>
          !rowChildren.includes(child) &&
          (child.className.includes('head') || child.tagName.toLowerCase() === 'header')
      );

      const firstRowCellCount = rowChildren[0]!.children.length;
      if (firstRowCellCount < 2) continue;

      const uniformRows = rowChildren.filter(
        (r) => r.children.length === firstRowCellCount
      );
      if (uniformRows.length < Math.max(2, Math.floor(rowChildren.length * 0.75))) {
        continue;
      }

      // Skip card grids where each row child is actually a complex card with headings/articles
      const avgCellLength =
        uniformRows
          .slice(0, 3)
          .flatMap((r) => Array.from(r.children))
          .reduce((sum, c) => sum + normalizeWhitespace(c.textContent ?? '').length, 0) /
        (Math.min(3, uniformRows.length) * firstRowCellCount);
      if (avgCellLength > 120) continue;

      let headerCells: Element[] = [];
      let dataRows: Element[] = uniformRows;
      let hasHeaders = false;

      if (headerLeadCells.length === firstRowCellCount) {
        headerCells = headerLeadCells;
        hasHeaders = true;
      } else {
        const firstRow = uniformRows[0]!;
        const firstCls = firstRow.className.toLowerCase();
        if (
          firstCls.includes('head') ||
          firstRow.getAttribute('role') === 'rowheader' ||
          Array.from(firstRow.children).every((c) => c.tagName.toLowerCase() === 'strong')
        ) {
          headerCells = Array.from(firstRow.children);
          dataRows = uniformRows.slice(1);
          hasHeaders = true;
        }
      }

      if (dataRows.length === 0) continue;

      const dataMatrix: MatrixCell[][] = dataRows.map((row) =>
        Array.from(row.children).map((cell) => ({
          text: normalizeWhitespace(cell.textContent ?? ''),
          el: cell,
          hasLink: cell.querySelector('a[href]') !== null,
          hasImage: cell.querySelector('img') !== null,
          isHidden: isHiddenNode(cell)
        }))
      );

      const hiddenColumnIndices = new Set<number>();
      const hiddenColumns: string[] = [];
      const columnNames = Array.from({ length: firstRowCellCount }, (_, c) => {
        const headerEl = headerCells[c];
        const name = headerEl ? normalizeWhitespace(headerEl.textContent ?? '') : `Column ${c + 1}`;
        if (headerEl && isHiddenNode(headerEl)) {
          hiddenColumnIndices.add(c);
          hiddenColumns.push(name);
        }
        return name || `Column ${c + 1}`;
      });

      const containerSelector = generateUniqueSelector(el);
      const firstRowEl = dataRows[0]!;
      const rowClass = Array.from(firstRowEl.classList).find((c) => c.includes('row'));
      const rowSelector = rowClass
        ? `${containerSelector} > .${rowClass}${hasHeaders && headerLeadCells.length === 0 ? ':not(:first-child)' : ''}`
        : `${containerSelector} > ${firstRowEl.tagName.toLowerCase()}`;
      const cellSelectors = Array.from(
        { length: firstRowCellCount },
        (_, c) => `:scope > *:nth-child(${c + 1})`
      );

      const built = buildFieldsAndPreview({
        columnNames,
        dataMatrix,
        colCount: firstRowCellCount,
        hiddenColumnIndices,
        includeHidden: options.includeHidden,
        maxPreviewRows: options.maxPreviewRows,
        cellSelectors
      });

      const sourceKind: TableSourceKind = isGrid ? 'css-grid' : 'flexbox';
      const scrollInfo = findScrollableAncestor(el);
      const region = scrollInfo.isScrollable ? 'scrollable' : getContainerRegion(el);
      const confidence = computeTableConfidence({
        sourceKind,
        region,
        hasHeaders,
        rowCount: dataMatrix.length,
        columnCount: built.fields.length,
        isVisible: isElementVisible(el)
      });

      const idx = startIndex + results.length;
      const label =
        el.getAttribute('aria-label') ??
        `${isGrid ? 'CSS Grid' : 'Flexbox'} Table ${idx + 1}`;

      results.push({
        id: `table_${idx + 1}_${slugifyKey(el.id || label, sourceKind)}`,
        label,
        sourceKind,
        region,
        selector: containerSelector,
        rowSelector,
        rowCount: dataMatrix.length,
        columnCount: built.fields.length,
        hasHeaders,
        hasColspanOrRowspan: false,
        isScrollable: scrollInfo.isScrollable,
        scrollContainerSelector: scrollInfo.scrollContainerSelector,
        confidence,
        confidenceLevel: getConfidenceLevel(confidence),
        boundingBox: computeBoundingBox(el),
        fields: built.fields,
        previewRows: built.previewRows,
        paginationHint: detectedPagination ?? undefined,
        emptyCellCount: built.emptyCellCount,
        duplicateRowCount: built.duplicateRowCount,
        hiddenColumnCount: hiddenColumns.length,
        hiddenColumns,
        nestedLinkCount: built.nestedLinkCount,
        embeddedImageCount: built.embeddedImageCount,
        hasExpandableRows: false,
        paginationStatus
      });
      continue;
    }

    // Pattern 2: Flat CSS Grid cells without row wrappers
    if (isGrid) {
      const colCount = getGridTrackCount(el);
      if (colCount >= 2 && children.length >= colCount * 2 && children.length % colCount === 0) {
        // Avoid matching product card grids where cells themselves are multi-field cards
        const firstChildHasCardChildren =
          children[0]!.querySelectorAll('h1, h2, h3, h4, article, p').length >= 2;
        if (firstChildHasCardChildren) continue;

        const firstRowHeaderCount = children
          .slice(0, colCount)
          .filter((c) => c.className.includes('head') || c.tagName.toLowerCase() === 'th').length;
        const hasHeaders = firstRowHeaderCount >= Math.ceil(colCount / 2);

        const headerCells = hasHeaders ? children.slice(0, colCount) : [];
        const bodyCells = hasHeaders ? children.slice(colCount) : children;
        const rowCount = Math.floor(bodyCells.length / colCount);
        if (rowCount === 0) continue;

        const dataMatrix: MatrixCell[][] = [];
        for (let r = 0; r < rowCount; r += 1) {
          const rowSlice = bodyCells.slice(r * colCount, (r + 1) * colCount);
          dataMatrix.push(
            rowSlice.map((cell) => ({
              text: normalizeWhitespace(cell.textContent ?? ''),
              el: cell,
              hasLink: cell.querySelector('a[href]') !== null,
              hasImage: cell.querySelector('img') !== null,
              isHidden: isHiddenNode(cell)
            }))
          );
        }

        const hiddenColumnIndices = new Set<number>();
        const columnNames = Array.from({ length: colCount }, (_, c) => {
          const name = headerCells[c]
            ? normalizeWhitespace(headerCells[c]!.textContent ?? '')
            : `Column ${c + 1}`;
          return name || `Column ${c + 1}`;
        });

        const built = buildFieldsAndPreview({
          columnNames,
          dataMatrix,
          colCount,
          hiddenColumnIndices,
          includeHidden: options.includeHidden,
          maxPreviewRows: options.maxPreviewRows
        });

        const containerSelector = generateUniqueSelector(el);
        const scrollInfo = findScrollableAncestor(el);
        const region = scrollInfo.isScrollable ? 'scrollable' : getContainerRegion(el);
        const confidence = computeTableConfidence({
          sourceKind: 'css-grid',
          region,
          hasHeaders,
          rowCount,
          columnCount: built.fields.length,
          isVisible: isElementVisible(el)
        });
        const idx = startIndex + results.length;
        const label = el.getAttribute('aria-label') ?? `CSS Grid Table ${idx + 1}`;

        results.push({
          id: `table_${idx + 1}_${slugifyKey(el.id || label, 'css_grid')}`,
          label,
          sourceKind: 'css-grid',
          region,
          selector: containerSelector,
          rowSelector: `${containerSelector} > *`,
          rowCount,
          columnCount: built.fields.length,
          hasHeaders,
          hasColspanOrRowspan: false,
          isScrollable: scrollInfo.isScrollable,
          scrollContainerSelector: scrollInfo.scrollContainerSelector,
          confidence,
          confidenceLevel: getConfidenceLevel(confidence),
          boundingBox: computeBoundingBox(el),
          fields: built.fields,
          previewRows: built.previewRows,
          paginationHint: detectedPagination ?? undefined,
          emptyCellCount: built.emptyCellCount,
          duplicateRowCount: built.duplicateRowCount,
          hiddenColumnCount: 0,
          hiddenColumns: [],
          nestedLinkCount: built.nestedLinkCount,
          embeddedImageCount: built.embeddedImageCount,
          hasExpandableRows: false,
          paginationStatus
        });
      }
    }
  }

  return results;
}

/**
 * Discovers all HTML tables, headerless tables, colspan/rowspan tables, CSS Grid tables,
 * Flexbox pseudo-tables, ARIA tables/grids, and scrollable tables in the document.
 * Sorted descending by confidence score so Main content tables rank above Sidebar widgets.
 */
export function findTables(
  doc: Document,
  options: TableFinderOptions = {}
): AnalyzedTable[] {
  const includeHidden = options.includeHidden ?? false;
  const maxPreviewRows = options.maxPreviewRows ?? 10;
  const detectedPagination = options.detectedPagination ?? null;
  const paginationStatus = detectedPagination
    ? `Detected (${detectedPagination.mode})`
    : 'Single view';

  const tables: AnalyzedTable[] = [];

  const htmlTables = safeQuerySelectorAll<HTMLTableElement>(doc, 'table');
  for (const tbl of htmlTables) {
    const analyzed = analyzeHtmlTable(
      tbl,
      tables.length,
      { includeHidden, maxPreviewRows },
      paginationStatus,
      detectedPagination
    );
    if (analyzed) {
      tables.push(analyzed);
    }
  }

  const ariaTables = analyzeAriaTables(
    doc,
    tables.length,
    { includeHidden, maxPreviewRows },
    paginationStatus,
    detectedPagination
  );
  tables.push(...ariaTables);

  const gridFlexTables = analyzeCssGridAndFlexTables(
    doc,
    tables.length,
    { includeHidden, maxPreviewRows },
    paginationStatus,
    detectedPagination
  );
  tables.push(...gridFlexTables);

  // Rank descending by confidence score, breaking ties by rowCount * columnCount
  tables.sort((a, b) => {
    if (b.confidence !== a.confidence) {
      return b.confidence - a.confidence;
    }
    return b.rowCount * b.columnCount - a.rowCount * a.columnCount;
  });

  return tables;
}
