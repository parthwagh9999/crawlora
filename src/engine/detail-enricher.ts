import type { FieldSchema } from '@/types';
import {
  detectAccessGates,
  extractJsonLdBlocks,
  extractOpenGraphAndMetaBlocks,
  extractUnstructuredEntities
} from '@/engine/detector/structured-data';
import { normalizeWhitespace, safeQuerySelector } from '@/utils/dom-utils';

export type EnrichFieldKey =
  | 'detail_description'
  | 'detail_brand'
  | 'detail_availability'
  | 'detail_sku'
  | 'detail_emails'
  | 'detail_phones';

export const DETAIL_ENRICH_FIELD_DEFS: Array<{
  key: EnrichFieldKey;
  name: string;
  dataType: FieldSchema['dataType'];
  description: string;
}> = [
  {
    key: 'detail_description',
    name: 'Detail Description',
    dataType: 'text',
    description: 'Full product/listing summary from meta, JSON-LD, or description block'
  },
  {
    key: 'detail_brand',
    name: 'Brand / Seller',
    dataType: 'text',
    description: 'Brand, manufacturer, shop, or organization name from the linked page'
  },
  {
    key: 'detail_availability',
    name: 'Availability',
    dataType: 'text',
    description: 'Stock status or availability metadata from the detail page'
  },
  {
    key: 'detail_sku',
    name: 'SKU / Model',
    dataType: 'text',
    description: 'SKU, model ID, or ASIN detected inside structured data or specs'
  },
  {
    key: 'detail_emails',
    name: 'Contact Emails',
    dataType: 'email',
    description: 'Public email addresses listed on the target page'
  },
  {
    key: 'detail_phones',
    name: 'Contact Phones',
    dataType: 'phone',
    description: 'Public phone numbers listed on the target page'
  }
];

export interface ParsedDetailResult {
  blocked: boolean;
  reason?: string;
  values: Partial<Record<EnrichFieldKey, string>>;
}

function readStringPath(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') return '';
  const val = (obj as Record<string, unknown>)[key];
  if (typeof val === 'string') return normalizeWhitespace(val);
  if (typeof val === 'number') return String(val);
  if (val && typeof val === 'object') {
    const nested = (val as Record<string, unknown>).name ?? (val as Record<string, unknown>).value;
    if (typeof nested === 'string') return normalizeWhitespace(nested);
  }
  return '';
}

function cleanAvailabilityText(raw: string): string {
  if (!raw) return '';
  const cleaned = raw.replace(/^https?:\/\/schema\.org\//i, '').replace(/([a-z])([A-Z])/g, '$1 $2');
  return normalizeWhitespace(cleaned).slice(0, 64);
}

/**
 * Extracts detail-page fields (description, brand, availability, SKU, emails, phones)
 * locally using DOMParser without executing page scripts.
 */
export function extractDetailFieldsFromHtml(html: string, url: string): ParsedDetailResult {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const gates = detectAccessGates(doc);
  if (gates.hasCaptcha || gates.hasLoginWall) {
    return {
      blocked: true,
      reason: gates.warnings[0] ?? 'Verification or login wall encountered on detail page.',
      values: {}
    };
  }

  const jsonLdBlocks = extractJsonLdBlocks(doc);
  const metaBlocks = extractOpenGraphAndMetaBlocks(doc);
  const entities = extractUnstructuredEntities(doc);

  let ldPrimary: Record<string, unknown> | null = null;
  for (const blk of jsonLdBlocks) {
    const items = Array.isArray(blk.rawData) ? blk.rawData : [blk.rawData];
    const picked =
      items.find((it) => {
        const t = String((it as Record<string, unknown>)['@type'] ?? '').toLowerCase();
        return /product|offer|job|business|article|listing/.test(t);
      }) ?? items[0];
    if (picked) {
      ldPrimary = picked as Record<string, unknown>;
      break;
    }
  }

  const ogData =
    (metaBlocks.find((m) => m.format === 'open-graph')?.rawData as Record<string, unknown>) ?? {};
  const metaData =
    (metaBlocks.find((m) => m.format === 'meta')?.rawData as Record<string, unknown>) ?? {};

  // 1. Description
  const descDomEl = safeQuerySelector(
    doc,
    '#productDescription, #feature-bullets, [itemprop="description"], .product-description, .description'
  );
  const rawDesc =
    readStringPath(ldPrimary, 'description') ||
    (typeof ogData['og:description'] === 'string' ? ogData['og:description'] : '') ||
    (typeof metaData['description'] === 'string' ? metaData['description'] : '') ||
    normalizeWhitespace(descDomEl?.textContent ?? '');
  const detailDescription = rawDesc ? rawDesc.slice(0, 260) : '';

  // 2. Brand / Seller / Org
  const brandDomEl = safeQuerySelector(
    doc,
    '[itemprop="brand"], #bylineInfo, .brand, .shop-name, .seller-name, .company-name'
  );
  const rawBrand =
    readStringPath(ldPrimary, 'brand') ||
    readStringPath(ldPrimary, 'hiringOrganization') ||
    readStringPath(ldPrimary, 'author') ||
    normalizeWhitespace(brandDomEl?.textContent ?? '').replace(/^visit the |^brand:\s*/i, '');
  const detailBrand = rawBrand ? rawBrand.slice(0, 96) : '';

  // 3. Availability
  const offersObj = ldPrimary?.offers as Record<string, unknown> | Record<string, unknown>[] | undefined;
  const firstOffer = Array.isArray(offersObj) ? offersObj[0] : offersObj;
  const availDomEl = safeQuerySelector(
    doc,
    '#availability, [itemprop="availability"], .availability, .stock-status'
  );
  const rawAvail =
    readStringPath(firstOffer, 'availability') ||
    normalizeWhitespace(availDomEl?.textContent ?? '');
  const detailAvailability = cleanAvailabilityText(rawAvail);

  // 4. SKU / Model
  const skuDomEl = safeQuerySelector(doc, '[itemprop="sku"], [data-asin], .sku');
  const urlAsinMatch = url.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
  const rawSku =
    readStringPath(ldPrimary, 'sku') ||
    readStringPath(ldPrimary, 'mpn') ||
    readStringPath(ldPrimary, 'gtin13') ||
    skuDomEl?.getAttribute('data-asin') ||
    normalizeWhitespace(skuDomEl?.textContent ?? '') ||
    (urlAsinMatch?.[1] ?? '');
  const detailSku = rawSku ? rawSku.slice(0, 64) : '';

  // 5. Public Emails & Phones
  const detailEmails = entities.emails.slice(0, 3).join(', ');
  const detailPhones = entities.phones.slice(0, 3).join(', ');

  const values: Partial<Record<EnrichFieldKey, string>> = {};
  if (detailDescription) values.detail_description = detailDescription;
  if (detailBrand) values.detail_brand = detailBrand;
  if (detailAvailability) values.detail_availability = detailAvailability;
  if (detailSku) values.detail_sku = detailSku;
  if (detailEmails) values.detail_emails = detailEmails;
  if (detailPhones) values.detail_phones = detailPhones;

  return { blocked: false, values };
}

export interface DetailEnrichmentOptions {
  items: Array<{ recordId: string; url: string }>;
  selectedKeys: EnrichFieldKey[];
  delayMs?: number;
  signal?: AbortSignal;
  onRowEnriched?: (recordId: string, values: Partial<Record<EnrichFieldKey, string>>) => void;
  onProgress?: (completed: number, total: number, lastStatus: string) => void;
}

export interface DetailEnrichmentSummary {
  processed: number;
  enriched: number;
  blocked: boolean;
  reason?: string;
}

export async function runDetailPageEnrichment(
  options: DetailEnrichmentOptions
): Promise<DetailEnrichmentSummary> {
  const delayMs = Math.max(150, options.delayMs ?? 350);
  const validItems = options.items.filter((i) => /^https?:\/\//i.test(i.url));
  const selectedSet = new Set(options.selectedKeys);

  let processed = 0;
  let enriched = 0;

  for (const item of validItems) {
    if (options.signal?.aborted) {
      return { processed, enriched, blocked: false, reason: 'Cancelled by user' };
    }

    try {
      const resp = await fetch(item.url, {
        credentials: 'omit',
        signal: options.signal
      });
      if (resp.status === 403 || resp.status === 429 || resp.status === 401) {
        return {
          processed,
          enriched,
          blocked: true,
          reason: `Server returned HTTP ${resp.status}; paused deep enrichment to respect site limits.`
        };
      }
      if (resp.ok) {
        const html = await resp.text();
        const parsed = extractDetailFieldsFromHtml(html, resp.url || item.url);
        if (parsed.blocked) {
          return { processed, enriched, blocked: true, reason: parsed.reason };
        }
        const filtered: Partial<Record<EnrichFieldKey, string>> = {};
        let hasAny = false;
        for (const key of Object.keys(parsed.values) as EnrichFieldKey[]) {
          if (selectedSet.has(key) && parsed.values[key]) {
            filtered[key] = parsed.values[key];
            hasAny = true;
          }
        }
        if (hasAny) {
          enriched += 1;
          options.onRowEnriched?.(item.recordId, filtered);
        }
      }
    } catch (err) {
      if (options.signal?.aborted) {
        return { processed, enriched, blocked: false, reason: 'Cancelled by user' };
      }
      // Continue gracefully on individual link timeout/network error
    }

    processed += 1;
    options.onProgress?.(processed, validItems.length, `Enriched ${processed}/${validItems.length} pages`);

    if (processed < validItems.length && !options.signal?.aborted) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  return { processed, enriched, blocked: false };
}
