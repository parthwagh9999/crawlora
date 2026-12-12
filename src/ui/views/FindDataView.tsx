import React from 'react';
import {
  ArrowRight,
  Braces,
  Calendar,
  DollarSign,
  Eye,
  Image as ImageIcon,
  Link2,
  Mail,
  Phone,
  RefreshCw,
  Search
} from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { EmptyState } from '@/ui/components/EmptyState';
import { Tooltip } from '@/ui/components/Tooltip';
import type { PageInspectionResult } from '@/types';
import type { PageEntityItem } from '@/ui/types/navigation';
import { extractPageEntitiesFromInspection } from '@/ui/utils/page-analysis';

export interface FindDataViewProps {
  inspection: PageInspectionResult | null;
  isInspecting: boolean;
  onRefreshInspect: () => void;
  onLoadEntityIntoExtraction: (entity: PageEntityItem) => void;
  onPreviewEntity: (entity: PageEntityItem) => void;
}

function getEntityIcon(kind: PageEntityItem['kind']): React.ReactNode {
  switch (kind) {
    case 'json-ld':
    case 'schema':
    case 'open-graph':
    case 'microdata':
    case 'rdfa':
    case 'embedded-json':
      return <Braces className="h-4 w-4 text-indigo-500" />;
    case 'links':
      return <Link2 className="h-4 w-4 text-cyan-500" />;
    case 'images':
      return <ImageIcon className="h-4 w-4 text-emerald-500" />;
    case 'prices':
      return <DollarSign className="h-4 w-4 text-amber-500" />;
    case 'emails':
      return <Mail className="h-4 w-4 text-indigo-500" />;
    case 'phones':
      return <Phone className="h-4 w-4 text-emerald-500" />;
    case 'dates':
      return <Calendar className="h-4 w-4 text-slate-500" />;
  }
}

export const FindDataView: React.FC<FindDataViewProps> = ({
  inspection,
  isInspecting,
  onRefreshInspect,
  onLoadEntityIntoExtraction,
  onPreviewEntity
}) => {
  const entities = extractPageEntitiesFromInspection(inspection);

  if (!inspection) {
    return (
      <EmptyState
        icon={<Search className="h-5 w-5" />}
        title="No page scan results yet"
        description="Run automatic page discovery to detect JSON-LD, Schema.org Microdata, Open Graph tags, embedded JSON, links, images, prices, emails, phones, and dates."
        action={
          <Button variant="primary" onClick={onRefreshInspect} loading={isInspecting}>
            <Search className="h-3.5 w-3.5" />
            <span>Scan Current Page</span>
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Page Data Discovery
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Structured metadata &amp; unstructured entities found on {inspection.domain}
          </p>
        </div>
        <Button variant="outline" size="xs" onClick={onRefreshInspect} loading={isInspecting}>
          <RefreshCw className={`h-3.5 w-3.5 ${isInspecting ? 'animate-spin' : ''}`} />
          <span>Re-scan</span>
        </Button>
      </div>

      {entities.length === 0 ? (
        <EmptyState
          icon={<Braces className="h-5 w-5" />}
          title="No embedded metadata or entity groups detected"
          description="This page did not expose JSON-LD, Open Graph, Microdata, or typed entity columns during the scan. Try Tables or Elements to select items directly."
        />
      ) : (
        <div className="space-y-2.5">
          {entities.map((entity) => (
            <Card key={entity.id} bodyClassName="p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2.5">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800">
                    {getEntityIcon(entity.kind)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h4 className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {entity.label}
                      </h4>
                      <Tooltip text={entity.description} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge tone="indigo">{entity.count} detected</Badge>
                      <Badge tone="neutral">{entity.fields.length} field{entity.fields.length === 1 ? '' : 's'}</Badge>
                    </div>
                  </div>
                </div>
              </div>

              {entity.sampleValues.length > 0 && (
                <div className="mt-2.5 space-y-1 rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600 dark:bg-slate-950/60 dark:text-slate-300">
                  {entity.sampleValues.map((sample, i) => (
                    <p key={i} className="truncate font-mono">
                      {sample}
                    </p>
                  ))}
                </div>
              )}

              <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
                <Button variant="ghost" size="xs" onClick={() => onPreviewEntity(entity)}>
                  <Eye className="h-3.5 w-3.5" />
                  <span>Preview Rows</span>
                </Button>
                <Button
                  variant="primary"
                  size="xs"
                  onClick={() => onLoadEntityIntoExtraction(entity)}
                >
                  <span>Load into Extraction</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
