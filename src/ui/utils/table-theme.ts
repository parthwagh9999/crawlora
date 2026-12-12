import type { FieldDataType } from '@/types';

export type SemanticColumnKind =
  | 'title'
  | 'price'
  | 'rating'
  | 'count'
  | 'url'
  | 'image'
  | 'id'
  | 'date'
  | 'location'
  | 'text';

export interface ColumnTheme {
  kind: SemanticColumnKind;
  shortTag: string;
  headerClass: string;
  headerHoverClass: string;
  dotClass: string;
  tagClass: string;
  cellTintClass: string;
}

const ACCENT_PALETTE: Record<
  'indigo' | 'emerald' | 'amber' | 'sky' | 'violet' | 'rose' | 'teal' | 'blue',
  Omit<ColumnTheme, 'kind' | 'shortTag'>
> = {
  indigo: {
    headerClass:
      'border-t-[3px] border-t-indigo-500 bg-indigo-50/90 text-indigo-950 dark:border-t-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-100',
    headerHoverClass: 'hover:bg-indigo-100/90 dark:hover:bg-indigo-900/70',
    dotClass: 'bg-indigo-500 dark:bg-indigo-400',
    tagClass:
      'bg-indigo-100/90 text-indigo-700 dark:bg-indigo-900/70 dark:text-indigo-200',
    cellTintClass: 'bg-indigo-50/[0.14] dark:bg-indigo-950/[0.12]'
  },
  emerald: {
    headerClass:
      'border-t-[3px] border-t-emerald-500 bg-emerald-50/90 text-emerald-950 dark:border-t-emerald-400 dark:bg-emerald-950/60 dark:text-emerald-100',
    headerHoverClass: 'hover:bg-emerald-100/90 dark:hover:bg-emerald-900/70',
    dotClass: 'bg-emerald-500 dark:bg-emerald-400',
    tagClass:
      'bg-emerald-100/90 text-emerald-700 dark:bg-emerald-900/70 dark:text-emerald-200',
    cellTintClass: 'bg-emerald-50/[0.16] dark:bg-emerald-950/[0.12]'
  },
  amber: {
    headerClass:
      'border-t-[3px] border-t-amber-500 bg-amber-50/90 text-amber-950 dark:border-t-amber-400 dark:bg-amber-950/60 dark:text-amber-100',
    headerHoverClass: 'hover:bg-amber-100/90 dark:hover:bg-amber-900/70',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
    tagClass:
      'bg-amber-100/90 text-amber-800 dark:bg-amber-900/70 dark:text-amber-200',
    cellTintClass: 'bg-amber-50/[0.16] dark:bg-amber-950/[0.12]'
  },
  sky: {
    headerClass:
      'border-t-[3px] border-t-sky-500 bg-sky-50/90 text-sky-950 dark:border-t-sky-400 dark:bg-sky-950/60 dark:text-sky-100',
    headerHoverClass: 'hover:bg-sky-100/90 dark:hover:bg-sky-900/70',
    dotClass: 'bg-sky-500 dark:bg-sky-400',
    tagClass: 'bg-sky-100/90 text-sky-700 dark:bg-sky-900/70 dark:text-sky-200',
    cellTintClass: 'bg-sky-50/[0.16] dark:bg-sky-950/[0.12]'
  },
  violet: {
    headerClass:
      'border-t-[3px] border-t-violet-500 bg-violet-50/90 text-violet-950 dark:border-t-violet-400 dark:bg-violet-950/60 dark:text-violet-100',
    headerHoverClass: 'hover:bg-violet-100/90 dark:hover:bg-violet-900/70',
    dotClass: 'bg-violet-500 dark:bg-violet-400',
    tagClass:
      'bg-violet-100/90 text-violet-700 dark:bg-violet-900/70 dark:text-violet-200',
    cellTintClass: 'bg-violet-50/[0.15] dark:bg-violet-950/[0.12]'
  },
  rose: {
    headerClass:
      'border-t-[3px] border-t-rose-500 bg-rose-50/90 text-rose-950 dark:border-t-rose-400 dark:bg-rose-950/60 dark:text-rose-100',
    headerHoverClass: 'hover:bg-rose-100/90 dark:hover:bg-rose-900/70',
    dotClass: 'bg-rose-500 dark:bg-rose-400',
    tagClass: 'bg-rose-100/90 text-rose-700 dark:bg-rose-900/70 dark:text-rose-200',
    cellTintClass: 'bg-rose-50/[0.15] dark:bg-rose-950/[0.12]'
  },
  teal: {
    headerClass:
      'border-t-[3px] border-t-teal-500 bg-teal-50/90 text-teal-950 dark:border-t-teal-400 dark:bg-teal-950/60 dark:text-teal-100',
    headerHoverClass: 'hover:bg-teal-100/90 dark:hover:bg-teal-900/70',
    dotClass: 'bg-teal-500 dark:bg-teal-400',
    tagClass: 'bg-teal-100/90 text-teal-700 dark:bg-teal-900/70 dark:text-teal-200',
    cellTintClass: 'bg-teal-50/[0.15] dark:bg-teal-950/[0.12]'
  },
  blue: {
    headerClass:
      'border-t-[3px] border-t-blue-500 bg-blue-50/90 text-blue-950 dark:border-t-blue-400 dark:bg-blue-950/60 dark:text-blue-100',
    headerHoverClass: 'hover:bg-blue-100/90 dark:hover:bg-blue-900/70',
    dotClass: 'bg-blue-500 dark:bg-blue-400',
    tagClass: 'bg-blue-100/90 text-blue-700 dark:bg-blue-900/70 dark:text-blue-200',
    cellTintClass: 'bg-blue-50/[0.15] dark:bg-blue-950/[0.12]'
  }
};

const ROTATING_ACCENTS = [
  ACCENT_PALETTE.indigo,
  ACCENT_PALETTE.teal,
  ACCENT_PALETTE.violet,
  ACCENT_PALETTE.sky,
  ACCENT_PALETTE.amber,
  ACCENT_PALETTE.rose,
  ACCENT_PALETTE.emerald,
  ACCENT_PALETTE.blue
];

export function detectColumnSemanticKind(
  name: string,
  dataType?: FieldDataType | string
): SemanticColumnKind {
  const lower = name.trim().toLowerCase();

  if (dataType === 'image' || /\b(image|img|photo|thumb|thumbnail|avatar|poster)\b/.test(lower)) {
    return 'image';
  }
  if (dataType === 'url' || /\b(url|link|href|website|homepage)\b/.test(lower)) {
    return 'url';
  }
  if (
    dataType === 'currency' ||
    /\b(price|cost|mrp|amount|salary|rent|fee|total|budget|discount)\b/.test(lower)
  ) {
    return 'price';
  }
  if (dataType === 'rating' || /\b(rating|stars|score|gpa)\b/.test(lower)) {
    return 'rating';
  }
  if (/\b(review|reviews|votes|count|qty|quantity|sold|views|likes|followers|orders)\b/.test(lower)) {
    return 'count';
  }
  if (/\b(asin|sku|id|code|isbn|upc|handle|status|badge)\b/.test(lower)) {
    return 'id';
  }
  if (dataType === 'date' || /\b(date|time|created|updated|published|posted|year)\b/.test(lower)) {
    return 'date';
  }
  if (/\b(address|location|city|state|country|region|place)\b/.test(lower)) {
    return 'location';
  }
  if (/\b(title|name|product|headline|subject|company|job|item)\b/.test(lower)) {
    return 'title';
  }
  return 'text';
}

export function getColumnTheme(
  name: string,
  colIndex: number,
  dataType?: FieldDataType | string
): ColumnTheme {
  const kind = detectColumnSemanticKind(name, dataType);
  switch (kind) {
    case 'title':
      return { kind, shortTag: 'TEXT', ...ACCENT_PALETTE.indigo };
    case 'price':
      return { kind, shortTag: 'PRICE', ...ACCENT_PALETTE.emerald };
    case 'rating':
      return { kind, shortTag: 'RATE', ...ACCENT_PALETTE.amber };
    case 'count':
      return { kind, shortTag: 'NUM', ...ACCENT_PALETTE.sky };
    case 'url':
      return { kind, shortTag: 'URL', ...ACCENT_PALETTE.blue };
    case 'image':
      return { kind, shortTag: 'IMG', ...ACCENT_PALETTE.violet };
    case 'id':
      return { kind, shortTag: 'ID', ...ACCENT_PALETTE.rose };
    case 'date':
      return { kind, shortTag: 'DATE', ...ACCENT_PALETTE.teal };
    case 'location':
      return { kind, shortTag: 'LOC', ...ACCENT_PALETTE.teal };
    case 'text':
    default: {
      const accent = ROTATING_ACCENTS[colIndex % ROTATING_ACCENTS.length] ?? ACCENT_PALETTE.indigo;
      return {
        kind,
        shortTag: dataType === 'number' ? 'NUM' : 'COL',
        ...accent
      };
    }
  }
}

export const TABLE_ROW_STRIPE_CLASS =
  'border-b border-slate-200/75 odd:bg-white even:bg-indigo-50/45 hover:bg-indigo-100/60 transition-colors dark:border-slate-800/80 dark:odd:bg-slate-900 dark:even:bg-indigo-950/30 dark:hover:bg-indigo-900/45';

export const INDEX_HEADER_CLASS =
  'border-t-[3px] border-t-slate-400 bg-slate-100/95 text-slate-700 dark:border-t-slate-500 dark:bg-slate-800/95 dark:text-slate-200';

export const INDEX_CELL_CLASS =
  'border-r border-slate-200/80 bg-slate-50/85 text-center font-mono tabular-nums dark:border-slate-800 dark:bg-slate-900/85';

export function getRowIndexBadgeClass(rowNumber: number): string {
  return rowNumber % 2 === 0
    ? 'inline-flex min-w-[24px] items-center justify-center rounded-md bg-indigo-100/90 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
    : 'inline-flex min-w-[24px] items-center justify-center rounded-md bg-slate-200/75 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300';
}

export function getPricePillClass(): string {
  return 'inline-flex items-center rounded-md border border-emerald-200/90 bg-emerald-50/90 px-1.5 py-0.5 font-semibold tabular-nums text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300';
}

export function getRatingPillClass(value: string): string {
  const num = Number.parseFloat(value.replace(/[^0-9.]/g, ''));
  if (!Number.isNaN(num) && num >= 4.3) {
    return 'inline-flex items-center gap-1 rounded-md border border-amber-300/90 bg-amber-50 px-1.5 py-0.5 font-semibold tabular-nums text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-200';
  }
  if (!Number.isNaN(num) && num < 3.4) {
    return 'inline-flex items-center gap-1 rounded-md border border-rose-200/90 bg-rose-50 px-1.5 py-0.5 font-semibold tabular-nums text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300';
  }
  return 'inline-flex items-center gap-1 rounded-md border border-amber-200/80 bg-amber-50/75 px-1.5 py-0.5 font-semibold tabular-nums text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300';
}

export function getCountPillClass(): string {
  return 'inline-flex items-center rounded-md border border-sky-200/80 bg-sky-50/90 px-1.5 py-0.5 font-medium tabular-nums text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-300';
}

export function getIdPillClass(): string {
  return 'inline-flex items-center rounded-md border border-rose-200/75 bg-rose-50/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300';
}
