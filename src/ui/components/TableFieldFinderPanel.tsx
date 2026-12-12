import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Crosshair,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Wrench,
  X
} from 'lucide-react';
import type {
  DiscoveredFieldCandidate,
  FieldExtractAttribute,
  FieldSchema
} from '@/types';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';

export interface TableFieldFinderPanelProps {
  tableLabel: string;
  candidates: DiscoveredFieldCandidate[];
  isLoading: boolean;
  error?: string | null;
  onRescan: () => void;
  onAddFields: (fields: FieldSchema[]) => void;
  onPickFromPage?: () => void;
  onClose?: () => void;
}

function slugifyCustomKey(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `custom_${Date.now().toString(36).slice(-4)}`;
}

export const TableFieldFinderPanel: React.FC<TableFieldFinderPanelProps> = ({
  tableLabel,
  candidates,
  isLoading,
  error,
  onRescan,
  onAddFields,
  onPickFromPage,
  onClose
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [customNames, setCustomNames] = useState<Record<string, string>>({});
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customSelector, setCustomSelector] = useState('');
  const [customAttr, setCustomAttr] = useState<FieldExtractAttribute>('text');
  const [customDataAttr, setCustomDataAttr] = useState('');

  const selectedCandidates = useMemo(
    () => candidates.filter((c) => selectedIds.has(c.id)),
    [candidates, selectedIds]
  );

  const toggleCandidate = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds(new Set(candidates.map((c) => c.id)));
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleConfirmAdd = () => {
    if (selectedCandidates.length === 0) return;
    const fieldsToAdd: FieldSchema[] = selectedCandidates.map((cand) => {
      const overriddenName = (customNames[cand.id] ?? '').trim();
      if (!overriddenName || overriddenName === cand.field.name) {
        return cand.field;
      }
      return {
        ...cand.field,
        name: overriddenName,
        key: slugifyCustomKey(overriddenName)
      };
    });
    onAddFields(fieldsToAdd);
    setSelectedIds(new Set());
  };

  const handleAddCustomField = (e: React.FormEvent) => {
    e.preventDefault();
    const name = customName.trim();
    const selector = customSelector.trim();
    if (!name || !selector) return;
    const key = slugifyCustomKey(name);
    const dataType =
      customAttr === 'src'
        ? 'image'
        : customAttr === 'href'
          ? 'url'
          : 'text';
    const field: FieldSchema = {
      id: `custom_${key}_${Date.now().toString(36).slice(-4)}`,
      name,
      key,
      selector,
      attribute: customAttr,
      ...(customAttr === 'data' && customDataAttr.trim()
        ? { dataAttribute: customDataAttr.trim() }
        : {}),
      dataType,
      sampleValues: [],
      confidence: 0.9,
      nullable: true,
      enabled: true
    };
    onAddFields([field]);
    setCustomName('');
    setCustomSelector('');
    setCustomDataAttr('');
    setShowCustomForm(false);
  };

  return (
    <div className="mt-3 rounded-xl border border-indigo-200/90 bg-indigo-50/45 p-3 dark:border-indigo-900/60 dark:bg-indigo-950/30">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <h4 className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              More Details Found Inside Rows ({tableLabel})
            </h4>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            Select unmapped badges, shipping info, discounts, links, or attributes to add as columns.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button variant="outline" size="xs" onClick={onRescan} loading={isLoading}>
            <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Re-scan</span>
          </Button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label="Close extra details finder"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
          {error}
        </p>
      )}

      {isLoading ? (
        <div className="mt-2.5 rounded-lg border border-dashed border-indigo-200 bg-white/80 p-4 text-center text-xs text-slate-500 dark:border-indigo-900/50 dark:bg-slate-900/60 dark:text-slate-400">
          Scanning row elements, badges, links, aria-labels, and attributes on the active page...
        </div>
      ) : candidates.length === 0 ? (
        <div className="mt-2.5 rounded-lg border border-dashed border-slate-300 bg-white/80 p-3 text-center text-[11px] text-slate-500 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
          No additional unmapped sub-elements were automatically detected inside these rows. Use{' '}
          <strong>Select from Page</strong> or <strong>+ Custom Selector</strong> below to target any detail manually.
        </div>
      ) : (
        <div className="mt-2.5 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-indigo-700 dark:text-indigo-300">
              {candidates.length} additional field{candidates.length === 1 ? '' : 's'} discovered
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAll}
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={handleClearSelection}
                className="text-slate-500 hover:underline dark:text-slate-400"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1 nx-scrollbar">
            {candidates.map((cand) => {
              const checked = selectedIds.has(cand.id);
              return (
                <div
                  key={cand.id}
                  onClick={() => toggleCandidate(cand.id)}
                  className={`cursor-pointer rounded-lg border p-2 transition ${
                    checked
                      ? 'border-indigo-400 bg-white shadow-sm ring-1 ring-indigo-300/60 dark:border-indigo-600 dark:bg-slate-900 dark:ring-indigo-700/50'
                      : 'border-slate-200/90 bg-white/85 hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {checked ? (
                        <CheckSquare className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      ) : (
                        <Square className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <input
                        type="text"
                        value={customNames[cand.id] ?? cand.field.name}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          setCustomNames((prev) => ({
                            ...prev,
                            [cand.id]: e.target.value
                          }))
                        }
                        aria-label={`Column name for ${cand.field.name}`}
                        className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold text-slate-900 focus:border-indigo-300 focus:bg-slate-50 focus:outline-none dark:text-slate-100 dark:focus:border-indigo-700 dark:focus:bg-slate-800"
                      />
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge tone="indigo">{cand.sourceHint}</Badge>
                      <Badge tone="neutral">
                        {cand.matchCount}/{cand.sampleRowCount}
                      </Badge>
                    </div>
                  </div>
                  {cand.field.sampleValues.length > 0 && (
                    <p className="mt-1 truncate pl-6 text-[11px] text-slate-500 dark:text-slate-400">
                      e.g. {cand.field.sampleValues.slice(0, 2).join(' · ')}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer Actions */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-indigo-200/70 pt-2.5 dark:border-indigo-900/50">
        <div className="flex flex-wrap items-center gap-1.5">
          {onPickFromPage && (
            <Button variant="outline" size="xs" onClick={onPickFromPage}>
              <Crosshair className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Select from Page</span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="xs"
            onClick={() => setShowCustomForm((p) => !p)}
          >
            <Wrench className="h-3.5 w-3.5" />
            <span>Custom Selector</span>
          </Button>
        </div>

        <Button
          variant="primary"
          size="xs"
          disabled={selectedCandidates.length === 0}
          onClick={handleConfirmAdd}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Selected Fields ({selectedCandidates.length})</span>
        </Button>
      </div>

      {/* Inline Custom CSS Selector Field Form */}
      {showCustomForm && (
        <form
          onSubmit={handleAddCustomField}
          className="mt-2.5 space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Field Name (e.g. Shipping)"
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              value={customSelector}
              onChange={(e) => setCustomSelector(e.target.value)}
              placeholder="CSS Selector inside row (e.g. .badge)"
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <select
                value={customAttr}
                onChange={(e) => setCustomAttr(e.target.value as FieldExtractAttribute)}
                aria-label="Attribute to extract"
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="text">Text</option>
                <option value="href">Link URL (href)</option>
                <option value="src">Image URL (src)</option>
                <option value="alt">Image Alt (alt)</option>
                <option value="title">Title Attribute</option>
                <option value="data">data-* / Attribute</option>
              </select>
              {customAttr === 'data' && (
                <input
                  type="text"
                  value={customDataAttr}
                  onChange={(e) => setCustomDataAttr(e.target.value)}
                  placeholder="data-listing-id"
                  className="w-32 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              )}
            </div>
            <Button
              type="submit"
              variant="secondary"
              size="xs"
              disabled={!customName.trim() || !customSelector.trim()}
            >
              <Plus className="h-3 w-3" />
              <span>Add Custom Field</span>
            </Button>
          </div>
        </form>
      )}
    </div>
  );
};
