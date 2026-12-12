import React from 'react';

export interface ColumnResizeHandleProps {
  colKey: string;
  colName: string;
  isActive: boolean;
  currentWidth?: number;
  onStartResize: (key: string, e: React.MouseEvent<HTMLElement>) => void;
  onAutoFit?: (key: string) => void;
}

export const ColumnResizeHandle: React.FC<ColumnResizeHandleProps> = ({
  colKey,
  colName,
  isActive,
  currentWidth,
  onStartResize,
  onAutoFit
}) => {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize column ${colName}`}
      title={`Drag to resize "${colName}" (double-click to auto-fit)`}
      onMouseDown={(e) => onStartResize(colKey, e)}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onAutoFit?.(colKey);
      }}
      onClick={(e) => e.stopPropagation()}
      className="group/resizer absolute -right-1 top-0 z-30 flex h-full w-2.5 cursor-col-resize select-none items-center justify-center touch-none"
    >
      <span
        className={`h-full w-[2px] transition-colors ${
          isActive
            ? 'bg-indigo-600 dark:bg-indigo-400'
            : 'bg-transparent group-hover/resizer:bg-indigo-500/80 dark:group-hover/resizer:bg-indigo-400/80'
        }`}
      />
      {isActive && typeof currentWidth === 'number' && (
        <span className="pointer-events-none absolute -top-7 right-0 z-50 whitespace-nowrap rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white shadow-md dark:bg-indigo-600">
          {currentWidth} px
        </span>
      )}
    </div>
  );
};
