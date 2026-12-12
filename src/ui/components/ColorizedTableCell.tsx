import React from 'react';
import { ExternalLink, Image as ImageIcon, Star } from 'lucide-react';
import {
  getCountPillClass,
  getIdPillClass,
  getPricePillClass,
  getRatingPillClass,
  type ColumnTheme
} from '@/ui/utils/table-theme';

export interface ColorizedTableCellProps {
  value: string;
  theme: ColumnTheme;
  wrap?: boolean;
  compact?: boolean;
  showImageThumb?: boolean;
}

export const ColorizedTableCell: React.FC<ColorizedTableCellProps> = ({
  value,
  theme,
  wrap = false,
  compact = false,
  showImageThumb = false
}) => {
  if (!value) {
    return <span className="text-slate-300 dark:text-slate-600">—</span>;
  }

  const isHttpUrl = /^https?:\/\//i.test(value) || /^data:image\//i.test(value);

  if (theme.kind === 'image' && isHttpUrl) {
    return (
      <a
        href={value}
        target="_blank"
        rel="noreferrer"
        className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-violet-200/80 bg-violet-50/80 px-1.5 py-0.5 text-[11px] font-medium text-violet-700 hover:bg-violet-100 dark:border-violet-800/70 dark:bg-violet-950/60 dark:text-violet-300 dark:hover:bg-violet-900/60"
      >
        {showImageThumb ? (
          <img
            src={value}
            alt="Preview"
            loading="lazy"
            className="h-7 w-7 shrink-0 rounded border border-violet-200/80 bg-white object-cover dark:border-violet-800"
          />
        ) : (
          <ImageIcon className="h-3 w-3 shrink-0" />
        )}
        <span className="truncate">{showImageThumb ? 'Image' : value}</span>
      </a>
    );
  }

  if (isHttpUrl || theme.kind === 'url') {
    if (isHttpUrl) {
      return (
        <a
          href={value}
          target="_blank"
          rel="noreferrer"
          className="inline-flex max-w-full items-center gap-1 text-indigo-600 hover:text-indigo-700 hover:underline dark:text-indigo-400 dark:hover:text-indigo-300"
        >
          <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
          <span className="truncate">{value}</span>
        </a>
      );
    }
    return <span className="block truncate text-indigo-600 dark:text-indigo-400">{value}</span>;
  }

  if (theme.kind === 'price') {
    return <span className={getPricePillClass()}>{value}</span>;
  }

  if (theme.kind === 'rating') {
    return (
      <span className={getRatingPillClass(value)}>
        <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-500" />
        <span>{value}</span>
      </span>
    );
  }

  if (theme.kind === 'count' && /^[0-9,.kKmM+\s]+$/.test(value)) {
    return <span className={getCountPillClass()}>{value}</span>;
  }

  if (theme.kind === 'id' && value.length <= 28) {
    return <span className={getIdPillClass()}>{value}</span>;
  }

  if (theme.kind === 'title') {
    return (
      <span
        className={`font-medium text-slate-900 dark:text-slate-100 ${
          wrap ? (compact ? 'line-clamp-2' : 'line-clamp-3') : 'block truncate'
        }`}
      >
        {value}
      </span>
    );
  }

  return (
    <span className={wrap ? (compact ? 'line-clamp-2' : 'line-clamp-3') : 'block truncate'}>
      {value}
    </span>
  );
};
