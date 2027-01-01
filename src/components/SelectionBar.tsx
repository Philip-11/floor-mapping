import { CheckSquare, Download, Edit3, X } from 'lucide-react';

interface SelectionBarProps {
  selectedCount: number;
  floorCount: number;
  selectMode: boolean;
  onEditSelected: () => void;
  onExportSelected?: () => void;
  onClearSelection: () => void;
}

export function SelectionBar({
  selectedCount,
  floorCount,
  selectMode,
  onEditSelected,
  onExportSelected,
  onClearSelection,
}: SelectionBarProps) {
  if (selectedCount === 0) return null;

  return (
    <div
      role="region"
      aria-label="Bulk selection actions"
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)] bg-slate-900 text-white border border-slate-700/80 rounded-xl shadow-2xl px-3.5 py-2 flex items-center gap-3"
    >
      <div className="flex items-center gap-2 min-w-0">
        <CheckSquare className="w-4 h-4 text-indigo-400 shrink-0" />
        <div className="text-xs font-semibold tabular-nums whitespace-nowrap">
          <span>{selectedCount} selected</span>
          {floorCount > 1 && (
            <span className="ml-1.5 text-slate-300 font-normal">
              across {floorCount} floors
            </span>
          )}
        </div>
        {selectMode && (
          <span className="hidden sm:inline text-[11px] text-slate-400 border-l border-slate-700 pl-2.5 whitespace-nowrap">
            Drag to box-select
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onClearSelection}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          Clear
        </button>
        {onExportSelected && (
          <button
            type="button"
            onClick={onExportSelected}
            title="Export selected stations as CSV"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        )}
        <button
          type="button"
          onClick={onEditSelected}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
        >
          <Edit3 className="w-3.5 h-3.5" />
          Edit Selected
        </button>
      </div>
    </div>
  );
}
