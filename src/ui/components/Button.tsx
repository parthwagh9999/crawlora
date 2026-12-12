import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline' | 'emerald';
export type ButtonSize = 'xs' | 'sm' | 'md';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-indigo-600 text-white hover:bg-indigo-700 active:bg-indigo-800 border border-indigo-600/90 shadow-[0_1px_2px_rgba(79,70,229,0.28)] dark:bg-indigo-500 dark:hover:bg-indigo-400 dark:border-indigo-500',
  secondary:
    'bg-slate-800 text-white hover:bg-slate-900 border border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.14)] dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white dark:border-slate-200',
  outline:
    'bg-white text-slate-700 border border-slate-200/90 shadow-[0_1px_1px_rgba(15,23,42,0.03)] hover:bg-slate-50 hover:border-slate-300 hover:text-slate-900 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700/80 dark:hover:bg-slate-800/90',
  ghost:
    'bg-transparent text-slate-600 border border-transparent hover:bg-slate-100/90 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white',
  danger:
    'bg-rose-600 text-white border border-rose-600 shadow-sm hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-500',
  emerald:
    'bg-emerald-600 text-white border border-emerald-600 shadow-sm hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500'
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-xs gap-1.5 rounded-lg',
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-lg',
  md: 'h-9 px-3.5 text-sm gap-2 rounded-xl'
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  helpText?: string;
  helpTitle?: string;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'outline',
  size = 'sm',
  loading = false,
  disabled,
  className = '',
  helpText,
  helpTitle,
  children,
  type = 'button',
  ...rest
}) => {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      data-help={helpText}
      data-help-title={helpTitle}
      className={`inline-flex items-center justify-center font-medium select-none active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 focus-visible:ring-offset-1 disabled:opacity-50 disabled:pointer-events-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};
