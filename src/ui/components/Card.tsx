import React from 'react';

export interface CardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

export const Card: React.FC<CardProps> = ({
  title,
  subtitle,
  actions,
  children,
  className = '',
  bodyClassName = 'p-4'
}) => {
  return (
    <section
      className={`rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95 ${className}`}
    >
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2.5 border-b border-slate-100 px-4 py-3 dark:border-slate-800/80">
          <div className="min-w-0">
            {title && (
              <h3 className="text-[13px] font-semibold tracking-tight text-slate-800 dark:text-slate-100">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
};
