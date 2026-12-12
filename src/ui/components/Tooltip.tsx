import React from 'react';
import { HelpCircle } from 'lucide-react';

export interface TooltipProps {
  text: string;
  children?: React.ReactNode;
}

export const Tooltip: React.FC<TooltipProps> = ({ text, children }) => {
  return (
    <span className="group relative inline-flex items-center">
      {children ?? (
        <HelpCircle className="h-3.5 w-3.5 text-slate-400 hover:text-indigo-500 dark:text-slate-500 dark:hover:text-indigo-400" />
      )}
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-1.5 w-56 -translate-x-1/2 rounded-lg border border-slate-200 bg-slate-900 px-2.5 py-1.5 text-[11px] font-normal leading-snug text-slate-100 opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100 dark:border-slate-700 dark:bg-slate-800"
      >
        {text}
      </span>
    </span>
  );
};
