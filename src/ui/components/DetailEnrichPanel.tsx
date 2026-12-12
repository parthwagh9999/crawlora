import React, { useState } from 'react';
import { Globe, Loader2, Play, Square, X } from 'lucide-react';
import type { FieldSchema } from '@/types';
import {
  DETAIL_ENRICH_FIELD_DEFS,
  type EnrichFieldKey
} from '@/engine/detail-enricher';
import { Button } from '@/ui/components/Button';
import { Badge } from '@/ui/components/Badge';

export interface DetailEnrichPanelProps {
  urlFields: FieldSchema[];
  totalRows: number;
  isEnriching: boolean;
  progressText: string | null;
  errorText: string | null;
  onStartEnrich: (options: {
    urlFieldKey: string;
    selectedKeys: EnrichFieldKey[];
    maxRows: number;
  }) => void;
  onStopEnrich: () => void;
  onClose: () => void;
}

export const DetailEnrichPanel: React.FC<DetailEnrichPanelProps> = ({
  urlFields,
  totalRows,
  isEnriching,
  progressText,
  errorText,
  onStartEnrich,
  onStopEnrich,
  onClose
}) => {
  const [urlFieldKey, setUrlFieldKey] = useState<string>(urlFields[0]?.key ?? '');
  const [maxRows, setMaxRows] = useState<number>(10);
  const [selectedKeys, setSelectedKeys] = useState<Set<EnrichFieldKey>>(
    () => new Set(['detail_description', 'detail_brand', 'detail_availability', 'detail_sku'])
  );

  const toggleKey = (key: EnrichFieldKey) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="rounded-2xl border border-cyan-200/90 bg-gradient-to-r from-cyan-50/60 via-white to-indigo-50/50 p-3 shadow-sm dark:border-cyan-900/60 dark:from-cyan-950/30 dark:via-slate-900 dark:to-indigo-950/30">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Globe className="h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Deep Enrich From Detail Pages
            </h4>
            <Badge tone="cyan">Local Crawl</Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            Follows each row&apos;s link locally in your browser to pull hidden descriptions, brands, SKUs, stock status, emails, and phones.
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          aria-label="Close deep enrich panel"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {urlFields.length === 0 ? (
        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          No URL column detected in the current table yet. Use <strong>+ More Details</strong> first to add a Link URL column.
        </p>
      ) : (
        <div className="mt-2.5 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5">
              <span className="font-medium text-slate-600 dark:text-slate-300">Link Column:</span>
              <select
                value={urlFieldKey}
                onChange={(e) => setUrlFieldKey(e.target.value)}
                disabled={isEnriching}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
              >
                {urlFields.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5">
              <span className="font-medium text-slate-600 dark:text-slate-300">Max Links:</span>
              <select
                value={maxRows}
                onChange={(e) => setMaxRows(Number(e.target.value))}
                disabled={isEnriching}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
              >
                <option value={5}>First 5 rows</option>
                <option value={10}>First 10 rows</option>
                <option value={25}>First 25 rows</option>
                <option value={Math.min(50, totalRows)}>Up to {Math.min(50, totalRows)} rows</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {DETAIL_ENRICH_FIELD_DEFS.map((def) => {
              const active = selectedKeys.has(def.key);
              return (
                <button
                  key={def.key}
                  type="button"
                  disabled={isEnriching}
                  onClick={() => toggleKey(def.key)}
                  data-help={def.description}
                  data-help-title={def.name}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'border-cyan-400 bg-cyan-50 text-cyan-900 dark:border-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-200'
                      : 'border-slate-200 bg-white text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                  }`}
                >
                  {active ? '✓ ' : ''}
                  {def.name}
                </button>
              );
            })}
          </div>

          {errorText && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              {errorText}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
              {isEnriching && <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-600" />}
              <span>{progressText || 'Ready to enrich selected detail fields.'}</span>
            </span>

            {isEnriching ? (
              <Button
                variant="danger"
                size="xs"
                onClick={onStopEnrich}
                helpTitle="Stop Deep Enrich"
                helpText="Stops following remaining links and keeps every enriched field already pulled."
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop Enrich</span>
              </Button>
            ) : (
              <Button
                variant="primary"
                size="xs"
                disabled={!urlFieldKey || selectedKeys.size === 0}
                onClick={() =>
                  onStartEnrich({
                    urlFieldKey,
                    selectedKeys: Array.from(selectedKeys),
                    maxRows
                  })
                }
                helpTitle="Run Detail Enricher"
                helpText="Fetches each listing URL with safe pacing and adds the selected detail columns directly into your table."
              >
                <Play className="h-3.5 w-3.5" />
                <span>Start Deep Enrich</span>
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
