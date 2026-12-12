import React from 'react';

export interface BrandMarkProps {
  size?: 'sm' | 'md';
}

export const BrandMark: React.FC<BrandMarkProps> = ({ size = 'sm' }) => {
  const boxClass = size === 'md' ? 'h-9 w-9 rounded-xl' : 'h-7 w-7 rounded-lg';
  const svgClass = size === 'md' ? 'h-5 w-5' : 'h-4 w-4';
  return (
    <div
      className={`flex shrink-0 items-center justify-center bg-gradient-to-br from-indigo-600 via-indigo-600 to-blue-500 text-white shadow-sm ring-1 ring-indigo-500/30 ${boxClass}`}
    >
      <svg viewBox="0 0 24 24" className={svgClass} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16.5 8.2a5.8 5.8 0 1 0 0 7.6" />
        <path d="M17.5 12h1.5" opacity="0.55" />
      </svg>
    </div>
  );
};
