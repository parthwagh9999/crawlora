import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface HoverState {
  title: string;
  text: string;
  rect: DOMRect;
}

const HELPFUL_DEFAULT_FALLBACKS: Array<{ match: RegExp; title: string; text: string }> = [
  {
    match: /auto detect/i,
    title: 'Auto Detect Data',
    text: 'Scans this webpage automatically to discover tables, product cards, links, and pagination.'
  },
  {
    match: /find tables/i,
    title: 'Highlight Tables on Page',
    text: 'Outlines all HTML tables and repeating lists on the page with numbered clickable badges.'
  },
  {
    match: /select element/i,
    title: 'Pick Elements with Mouse',
    text: 'Click any item on the page and Crawlora learns the pattern to capture every similar row.'
  },
  {
    match: /open side panel/i,
    title: 'Open Full Workspace',
    text: 'Opens the side panel with workflows, column editor, live extraction controls, and 8 export formats.'
  },
  {
    match: /start scraping|extract all pages|extract this table/i,
    title: 'Run Extraction',
    text: 'Collects structured rows into your local dataset and prepares them for cleaning and export.'
  },
  {
    match: /more details|find more details/i,
    title: 'Discover Missing Row Details',
    text: 'Inspects deeper inside each card or row to uncover unmapped badges, shipping tags, discounts, and links.'
  },
  {
    match: /stop next page/i,
    title: 'Stop Before Next Page',
    text: 'Finishes the current page safely and stops advancing further, keeping all records already collected.'
  },
  {
    match: /^pause$/i,
    title: 'Pause Extraction',
    text: 'Temporarily pauses scrolling and pagination so you can inspect progress or resume later.'
  },
  {
    match: /^resume$/i,
    title: 'Resume Extraction',
    text: 'Continues multi-page collection right where it left off without losing earlier rows.'
  },
  {
    match: /^stop/i,
    title: 'Stop & Keep Data',
    text: 'Immediately stops extraction and preserves every record collected so far.'
  }
];

function resolveHelpContent(el: HTMLElement): { title: string; text: string } | null {
  const explicitHelp = el.getAttribute('data-help')?.trim();
  const explicitTitle = el.getAttribute('data-help-title')?.trim();
  const nativeTitle = el.getAttribute('title')?.trim();
  const rawLabel = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();

  const text = explicitHelp || nativeTitle;
  if (text) {
    return {
      title: explicitTitle || (rawLabel && rawLabel.length <= 36 ? rawLabel : 'Action Info'),
      text
    };
  }

  if (rawLabel) {
    const matched = HELPFUL_DEFAULT_FALLBACKS.find((item) => item.match.test(rawLabel));
    if (matched) {
      return { title: matched.title, text: matched.text };
    }
  }

  return null;
}

export const HoverHelpProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [hover, setHover] = useState<HoverState | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const clearPending = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const hide = () => {
      clearPending();
      activeElRef.current = null;
      setHover(null);
    };

    const handlePointerOver = (event: MouseEvent) => {
      const target = (event.target as Element | null)?.closest?.(
        '[data-help], button, [role="button"], select[aria-label], a[data-help]'
      ) as HTMLElement | null;

      if (!target || (target.hasAttribute('disabled') && !target.getAttribute('data-help'))) {
        if (!target) hide();
        return;
      }

      if (activeElRef.current === target) return;
      hide();

      const info = resolveHelpContent(target);
      if (!info || info.text.length < 4) return;

      activeElRef.current = target;

      timerRef.current = window.setTimeout(() => {
        if (activeElRef.current !== target || !target.isConnected) return;
        setHover({
          title: info.title,
          text: info.text,
          rect: target.getBoundingClientRect()
        });
      }, 110);
    };

    const handlePointerOut = (event: MouseEvent) => {
      const curr = activeElRef.current;
      if (!curr) return;
      const related = event.relatedTarget as Node | null;
      if (related && curr.contains(related)) return;
      hide();
    };

    document.addEventListener('mouseover', handlePointerOver, true);
    document.addEventListener('mouseout', handlePointerOut, true);
    document.addEventListener('mousedown', hide, true);
    window.addEventListener('scroll', hide, true);

    return () => {
      clearPending();
      document.removeEventListener('mouseover', handlePointerOver, true);
      document.removeEventListener('mouseout', handlePointerOut, true);
      document.removeEventListener('mousedown', hide, true);
      window.removeEventListener('scroll', hide, true);
    };
  }, []);

  let boxStyle: React.CSSProperties | undefined;
  if (hover) {
    const maxBoxW = Math.min(272, Math.max(190, window.innerWidth - 16));
    const preferBelow = hover.rect.top < 110 || hover.rect.bottom + 92 <= window.innerHeight;
    const top = preferBelow
      ? Math.min(window.innerHeight - 12, hover.rect.bottom + 8)
      : Math.max(8, hover.rect.top - 8);
    const centerX = hover.rect.left + hover.rect.width / 2;
    const left = Math.max(
      8,
      Math.min(window.innerWidth - maxBoxW - 8, centerX - maxBoxW / 2)
    );

    boxStyle = {
      position: 'fixed',
      left: `${Math.round(left)}px`,
      top: `${Math.round(top)}px`,
      width: `${Math.round(maxBoxW)}px`,
      transform: preferBelow ? undefined : 'translateY(-100%)',
      zIndex: 9999
    };
  }

  return (
    <>
      {children}
      {hover && boxStyle && (
        <div
          role="tooltip"
          style={boxStyle}
          className="pointer-events-none animate-[fadeIn_120ms_ease-out] rounded-xl border border-indigo-400/35 bg-slate-900/95 px-3 py-2 text-left text-white shadow-xl backdrop-blur-md dark:border-indigo-500/40 dark:bg-slate-800/95"
        >
          <div className="flex items-start gap-2">
            <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-300" />
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold tracking-tight text-white">
                {hover.title}
              </p>
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-200">
                {hover.text}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
