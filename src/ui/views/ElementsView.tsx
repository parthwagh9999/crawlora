import React from 'react';
import {
  ArrowRight,
  Crosshair,
  HelpCircle,
  Highlighter,
  Layers,
  MousePointerClick,
  XCircle
} from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import type { SelectorPickMode, SelectorPickResult } from '@/types';

export interface ElementsViewProps {
  pickerActive: boolean;
  pickerMode: SelectorPickMode;
  isRepeatingMode: boolean;
  pickerResult: SelectorPickResult | null;
  advancedMode: boolean;
  onChangePickerMode: (mode: SelectorPickMode) => void;
  onToggleRepeatingMode: (repeating: boolean) => void;
  onStartPicker: () => void;
  onStopPicker: () => void;
  onHighlightMatch: () => void;
  onUsePickedElement: () => void;
}

const PICK_MODE_OPTIONS: { value: SelectorPickMode; label: string; hint: string }[] = [
  { value: 'row', label: 'Repeating Item / Card', hint: 'Select one card, listing, or row to match all similar siblings.' },
  { value: 'field', label: 'Single Field', hint: 'Select a specific title, price, rating, link, or image inside an item.' },
  { value: 'container', label: 'List Container', hint: 'Select the outer wrapper holding the list or table.' },
  { value: 'next-button', label: 'Next Page Button', hint: 'Point to the pagination Next button or link.' },
  { value: 'load-more', label: 'Load More Button', hint: 'Point to an incremental "Show More / Load More" button.' },
  { value: 'expand-button', label: 'Expand / Details Button', hint: 'Point to an accordion or row-expand toggle.' }
];

export const ElementsView: React.FC<ElementsViewProps> = ({
  pickerActive,
  pickerMode,
  isRepeatingMode,
  pickerResult,
  advancedMode,
  onChangePickerMode,
  onToggleRepeatingMode,
  onStartPicker,
  onStopPicker,
  onHighlightMatch,
  onUsePickedElement
}) => {
  return (
    <div className="space-y-3.5">
      <div>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Visual Element Picker
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Click directly on the webpage to target cards, fields, or pagination controls
        </p>
      </div>

      {/* Plain-English Guidance */}
      <div className="flex items-start gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-indigo-950 dark:border-indigo-900/60 dark:bg-indigo-950/35 dark:text-indigo-200">
        <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
        <div>
          <p className="font-semibold">Why are we asking you to select a product card or item?</p>
          <p className="mt-0.5 leading-relaxed opacity-90">
            Clicking one representative card lets Crawlora inspect its HTML structure and automatically generalize a pattern that matches every sibling item on the page—no manual CSS selectors required.
          </p>
        </div>
      </div>

      <Card title="Selection Mode">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => onToggleRepeatingMode(true)}
              className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                isRepeatingMode
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Repeating Siblings</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleRepeatingMode(false)}
              className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                !isRepeatingMode
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              <span>Single Element</span>
            </button>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Target Role
            </label>
            <select
              value={pickerMode}
              onChange={(e) => onChangePickerMode(e.target.value as SelectorPickMode)}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {PICK_MODE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {PICK_MODE_OPTIONS.find((o) => o.value === pickerMode)?.hint}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {!pickerActive ? (
              <Button variant="primary" size="md" onClick={onStartPicker} className="flex-1">
                <Crosshair className="h-4 w-4" />
                <span>SELECT ELEMENT</span>
              </Button>
            ) : (
              <Button variant="danger" size="md" onClick={onStopPicker} className="flex-1">
                <XCircle className="h-4 w-4" />
                <span>Exit Selection</span>
              </Button>
            )}
          </div>

          {pickerActive && (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[11px] font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              Picker active on webpage. Hover over an element and click to capture, or click &ldquo;Exit Selection&rdquo; to cancel.
            </p>
          )}
        </div>
      </Card>

      {pickerResult && (
        <Card
          title="Captured Selection"
          actions={
            <Badge tone="emerald">
              {pickerResult.matchedCount} matched {isRepeatingMode ? 'siblings' : 'element'}
            </Badge>
          }
        >
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Tag / Role</span>
              <span className="font-mono text-slate-800 dark:text-slate-200">
                &lt;{pickerResult.tagName.toLowerCase()}&gt; · {pickerResult.mode}
              </span>
            </div>

            <div>
              <span className="mb-1 block text-slate-500 dark:text-slate-400">
                {advancedMode ? 'Generated CSS Selector' : 'Detected Pattern'}
              </span>
              <div className="break-all rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                {pickerResult.selector}
              </div>
            </div>

            <div>
              <span className="mb-1 block text-slate-500 dark:text-slate-400">Sample Text Preview</span>
              <div className="max-h-24 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                {pickerResult.sampleText || '(No visible text inside element)'}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button variant="outline" size="xs" onClick={onHighlightMatch}>
                <Highlighter className="h-3.5 w-3.5" />
                <span>Highlight Matches</span>
              </Button>
              <Button variant="primary" size="xs" onClick={onUsePickedElement}>
                <span>Apply to Extraction</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
};
