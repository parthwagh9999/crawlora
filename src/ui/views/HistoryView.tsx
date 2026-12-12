import React, { useState } from 'react';
import {
  Clock,
  Copy,
  Download,
  Eye,
  FolderOpen,
  HardDrive,
  Play,
  Trash2
} from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { EmptyState } from '@/ui/components/EmptyState';
import type { SessionSummary } from '@/types';
import type { StorageStats } from '@/ui/types/navigation';

export interface HistoryViewProps {
  sessions: SessionSummary[];
  storageStats: StorageStats;
  confirmBeforeClear: boolean;
  onReopenSession: (sessionId: string) => void;
  onPreviewSession: (sessionId: string) => void;
  onReExportSession: (sessionId: string) => void;
  onDuplicateConfig: (sessionId: string) => void;
  onResumeSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onClearHistory: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  sessions,
  storageStats,
  confirmBeforeClear,
  onReopenSession,
  onPreviewSession,
  onReExportSession,
  onDuplicateConfig,
  onResumeSession,
  onDeleteSession,
  onClearHistory
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  const handleClearClick = () => {
    if (confirmBeforeClear && !confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    onClearHistory();
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Session History
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Local extraction runs, saved configs, and resumable sessions
          </p>
        </div>

        {sessions.length > 0 && (
          <div className="flex items-center gap-1.5">
            {confirmClear && (
              <Button variant="ghost" size="xs" onClick={() => setConfirmClear(false)}>
                Cancel
              </Button>
            )}
            <Button variant="danger" size="xs" onClick={handleClearClick}>
              <Trash2 className="h-3.5 w-3.5" />
              <span>{confirmClear ? 'Confirm Clear All' : 'Clear History'}</span>
            </Button>
          </div>
        )}
      </div>

      {/* Storage Usage Panel */}
      <Card
        title={
          <span className="inline-flex items-center gap-1.5">
            <HardDrive className="h-3.5 w-3.5 text-indigo-500" />
            <span>Local Storage Usage</span>
          </span>
        }
      >
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-600 dark:text-slate-300">
            {storageStats.sessionCount} session{storageStats.sessionCount === 1 ? '' : 's'} ·{' '}
            {storageStats.workflowCount} custom workflow{storageStats.workflowCount === 1 ? '' : 's'}
          </span>
          <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
            {formatBytes(storageStats.estimatedBytes)}
          </span>
        </div>
      </Card>

      {sessions.length === 0 ? (
        <EmptyState
          icon={<Clock className="h-5 w-5" />}
          title="No saved extraction sessions"
          description="Completed and interrupted extraction runs appear here automatically so you can inspect, re-export, duplicate, or resume them later."
        />
      ) : (
        <div className="space-y-2.5">
          {sessions.map((s) => {
            const isResumable = s.status === 'paused' || s.status === 'error' || s.status === 'cancelled';
            return (
              <Card key={s.id} bodyClassName="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {s.title}
                      </h4>
                      <Badge
                        tone={
                          s.status === 'completed'
                            ? 'emerald'
                            : s.status === 'error'
                              ? 'rose'
                              : s.status === 'paused'
                                ? 'amber'
                                : 'neutral'
                        }
                      >
                        {s.status}
                      </Badge>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {s.domain} · {new Date(s.updatedAt).toLocaleString()}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="font-semibold tabular-nums">{s.recordCount} records</span>
                      {s.qualityScore !== null && (
                        <>
                          <span>·</span>
                          <span>Quality {s.qualityScore}/100</span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteSession(s.id)}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                    title="Delete session"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                  <Button variant="outline" size="xs" onClick={() => onReopenSession(s.id)}>
                    <FolderOpen className="h-3 w-3" />
                    <span>Reopen</span>
                  </Button>
                  <Button variant="outline" size="xs" onClick={() => onPreviewSession(s.id)}>
                    <Eye className="h-3 w-3" />
                    <span>Preview</span>
                  </Button>
                  <Button variant="outline" size="xs" onClick={() => onReExportSession(s.id)}>
                    <Download className="h-3 w-3" />
                    <span>Re-Export</span>
                  </Button>
                  <Button variant="ghost" size="xs" onClick={() => onDuplicateConfig(s.id)}>
                    <Copy className="h-3 w-3" />
                    <span>Duplicate</span>
                  </Button>
                  {isResumable && (
                    <Button variant="primary" size="xs" onClick={() => onResumeSession(s.id)}>
                      <Play className="h-3 w-3" />
                      <span>Resume</span>
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
