import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BoxSelect,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Hash,
  Headphones,
  Layers,
  Palette,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  PERIPHERAL_FILTER_OPTIONS,
  PRESET_CELL_COLORS,
  VALIDATION_LIMITS,
  type DisplayMode,
  type PeripheralFilterKey,
  type StatusFilter,
} from '../types/floorplan';

export interface SearchMatchBreakdown {
  total: number;
  workstations: number;
  agents: number;
  support: number;
  reserved: number;
  complete: number;
  missing: number;
  vacant: number;
}

interface ToolbarProps {
  activeFloorName: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  matchCount: number;
  searchBreakdown: SearchMatchBreakdown;
  activeMatchIndex: number;
  onPrevMatch: () => void;
  onNextMatch: () => void;
  onBulkColorMatches: (color: string | null) => Promise<void>;
  headsetModels: string[];
  onBulkSetHeadsetModel: (model: string | null) => Promise<void>;
  selectMode: boolean;
  onToggleSelectMode: () => void;
  onSelectSearchMatches: () => void;
  onSelectRange: (params: { start: string; end: string; prefix?: string; additive?: boolean }) => number;
  selectedCount: number;
  undoLabel?: string | null;
  undoBusy?: boolean;
  onUndoLastBulk?: () => void;
  displayMode: DisplayMode;
  onDisplayModeChange: (mode: DisplayMode) => void;
  missingPeripheralActive: boolean;
  selectedPeripherals: PeripheralFilterKey[];
  matchAllPeripherals: boolean;
  missingPeripheralCount: number;
  peripheralCounts: Record<PeripheralFilterKey, number>;
  onToggleMissingFilterActive: () => void;
  onTogglePeripheralKey: (key: PeripheralFilterKey) => void;
  onToggleMatchAllPeripherals: () => void;
  onClearMissingPeripheralFilter: () => void;
  onSelectMissingPeripherals: () => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (status: StatusFilter) => void;
  zoneFilter: string;
  zones: string[];
  onZoneFilterChange: (zone: string) => void;
  onOpenAlign: () => void;
  onExportXLSX: () => void;
  onExportCSV: () => void;
  exporting?: boolean;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
}

export function Toolbar({
  activeFloorName,
  searchQuery,
  onSearchChange,
  matchCount,
  searchBreakdown,
  activeMatchIndex,
  onPrevMatch,
  onNextMatch,
  onBulkColorMatches,
  headsetModels,
  onBulkSetHeadsetModel,
  selectMode,
  onToggleSelectMode,
  onSelectSearchMatches,
  onSelectRange,
  selectedCount,
  undoLabel = null,
  undoBusy = false,
  onUndoLastBulk,
  displayMode,
  onDisplayModeChange,
  missingPeripheralActive,
  selectedPeripherals,
  matchAllPeripherals,
  missingPeripheralCount,
  peripheralCounts,
  onToggleMissingFilterActive,
  onTogglePeripheralKey,
  onToggleMatchAllPeripherals,
  onClearMissingPeripheralFilter,
  onSelectMissingPeripherals,
  statusFilter,
  onStatusFilterChange,
  zoneFilter,
  zones,
  onZoneFilterChange,
  onOpenAlign,
  onExportXLSX,
  onExportCSV,
  exporting = false,
  searchInputRef,
}: ToolbarProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [pickedHex, setPickedHex] = useState('#2563EB');
  const [coloringBusy, setColoringBusy] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [customModel, setCustomModel] = useState('');
  const [modelBusy, setModelBusy] = useState(false);
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');
  const [rangePrefix, setRangePrefix] = useState('');
  const [rangeAdditive, setRangeAdditive] = useState(true);
  const [rangeFeedback, setRangeFeedback] = useState<string | null>(null);
  const [missingMenuOpen, setMissingMenuOpen] = useState(false);

  const exportRef = useRef<HTMLDivElement>(null);
  const colorMenuRef = useRef<HTMLDivElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const rangeMenuRef = useRef<HTMLDivElement>(null);
  const missingMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
      if (colorMenuRef.current && !colorMenuRef.current.contains(e.target as Node)) {
        setColorMenuOpen(false);
      }
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
      if (rangeMenuRef.current && !rangeMenuRef.current.contains(e.target as Node)) {
        setRangeMenuOpen(false);
      }
      if (missingMenuRef.current && !missingMenuRef.current.contains(e.target as Node)) {
        setMissingMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (matchCount === 0 || !searchQuery.trim()) {
      setColorMenuOpen(false);
      setModelMenuOpen(false);
    }
  }, [matchCount, searchQuery]);

  const applyBulkColor = async (color: string | null) => {
    setColoringBusy(true);
    try {
      await onBulkColorMatches(color);
      setColorMenuOpen(false);
    } finally {
      setColoringBusy(false);
    }
  };

  const applyBulkHeadsetModel = async (model: string | null) => {
    setModelBusy(true);
    try {
      await onBulkSetHeadsetModel(model);
      setModelMenuOpen(false);
      setCustomModel('');
    } finally {
      setModelBusy(false);
    }
  };

  const breakdownTooltip = [
    `${activeFloorName} (filtered view): ${matchCount} ${matchCount === 1 ? 'match' : 'matches'}`,
    `${searchBreakdown.workstations} workstation${searchBreakdown.workstations === 1 ? '' : 's'} (${searchBreakdown.agents} agent, ${searchBreakdown.support} support)`,
    `${searchBreakdown.complete} complete, ${searchBreakdown.missing} missing, ${searchBreakdown.vacant} vacant`,
    `${searchBreakdown.reserved} reserved/other`,
  ].join(' · ');

  return (
    <div className="bg-white border-b border-slate-200 px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
      {/* Left: Search, match count, bulk Color Matches & display mode */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matchCount > 0) {
                  if (e.shiftKey) onPrevMatch();
                  else onNextMatch();
                } else if (e.key === 'Escape') {
                  onSearchChange('');
                }
              }}
              placeholder="Search port, PC, headset, note..."
              className="w-56 sm:w-64 pl-9 pr-[72px] py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-all"
            />
            {searchQuery && (
              <div className="absolute right-1.5 flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={onPrevMatch}
                  disabled={matchCount === 0}
                  title="Previous match (Shift+Enter)"
                  className="p-0.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onNextMatch}
                  disabled={matchCount === 0}
                  title="Next match (Enter)"
                  className="p-0.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  title="Clear search"
                  className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {searchQuery.trim().length > 0 && (
            <span
              title={breakdownTooltip}
              className={`text-xs font-medium tabular-nums whitespace-nowrap shrink-0 px-2 py-1 rounded-md border ${
                matchCount === 0
                  ? 'bg-red-50 text-red-700 border-red-200/80'
                  : 'bg-blue-50 text-blue-700 border-blue-200/80'
              }`}
            >
              {matchCount > 0 ? (
                <>
                  <span className="font-mono">{activeMatchIndex + 1}/{matchCount}</span>
                  <span className="mx-1 opacity-50">·</span>
                  <span>
                    {matchCount} {matchCount === 1 ? 'match' : 'matches'}
                  </span>
                  {searchBreakdown.reserved > 0 && (
                    <span className="ml-1 opacity-75 font-normal">
                      ({searchBreakdown.workstations} ws, {searchBreakdown.reserved} port{searchBreakdown.reserved === 1 ? '' : 's'})
                    </span>
                  )}
                </>
              ) : (
                '0 matches'
              )}
            </span>
          )}

          {/* Bulk Color Matches popover (visible only when search has matches) */}
          {searchQuery.trim().length > 0 && matchCount > 0 && (
            <div ref={colorMenuRef} className="relative">
              <button
                type="button"
                disabled={coloringBusy}
                onClick={() => setColorMenuOpen((o) => !o)}
                title={`Apply a custom highlight color to all ${matchCount} matched cells`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  colorMenuOpen
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                Color Matches
              </button>

              {colorMenuOpen && (
                <div
                  role="dialog"
                  aria-label="Color matched cells"
                  className="absolute left-0 mt-1.5 w-64 bg-white border border-slate-200 rounded-xl shadow-xl p-3 z-50 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 tabular-nums">
                      Color {matchCount} matched cell{matchCount === 1 ? '' : 's'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setColorMenuOpen(false)}
                      aria-label="Close color menu"
                      className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {PRESET_CELL_COLORS.map((swatch) => (
                      <button
                        key={swatch.hex}
                        type="button"
                        disabled={coloringBusy}
                        onClick={() => applyBulkColor(swatch.hex)}
                        title={`Apply ${swatch.label} (${swatch.hex})`}
                        style={{ backgroundColor: swatch.hex }}
                        className="h-7 rounded-md border border-slate-300/80 hover:border-slate-900 hover:scale-[1.03] transition-all cursor-pointer disabled:opacity-50"
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                    <input
                      type="color"
                      aria-label="Custom highlight color for matched cells"
                      value={pickedHex}
                      onChange={(e) => setPickedHex(e.target.value.toUpperCase())}
                      className="w-7 h-7 p-0 border border-slate-200 rounded cursor-pointer bg-white shrink-0"
                    />
                    <span className="text-[11px] font-mono text-slate-600 flex-1 tabular-nums">
                      {pickedHex}
                    </span>
                    <button
                      type="button"
                      disabled={coloringBusy}
                      onClick={() => applyBulkColor(pickedHex)}
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={coloringBusy}
                    onClick={() => applyBulkColor(null)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Clear Color on Matches
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Bulk Headset Model popover (visible only when search has matches) */}
          {searchQuery.trim().length > 0 && matchCount > 0 && (
            <div ref={modelMenuRef} className="relative">
              <button
                type="button"
                disabled={modelBusy}
                onClick={() => setModelMenuOpen((o) => !o)}
                title={`Bulk-set headset model on all ${matchCount} matched cells`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  modelMenuOpen
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Headphones className="w-3.5 h-3.5" />
                Headset Model
              </button>

              {modelMenuOpen && (
                <div
                  role="dialog"
                  aria-label="Set headset model on matched cells"
                  className="absolute left-0 mt-1.5 w-64 bg-white border border-slate-200 rounded-xl shadow-xl p-3 z-50 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 tabular-nums">
                      Model for {matchCount} match{matchCount === 1 ? '' : 'es'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setModelMenuOpen(false)}
                      aria-label="Close headset model menu"
                      className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {headsetModels.map((model) => (
                      <button
                        key={model}
                        type="button"
                        disabled={modelBusy}
                        onClick={() => applyBulkHeadsetModel(model)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-900 hover:text-white hover:border-slate-900 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {model}
                      </button>
                    ))}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = customModel.trim();
                      if (trimmed) applyBulkHeadsetModel(trimmed);
                    }}
                    className="flex items-center gap-1.5 pt-1 border-t border-slate-100"
                  >
                    <input
                      type="text"
                      value={customModel}
                      onChange={(e) =>
                        setCustomModel(
                          e.target.value.slice(0, VALIDATION_LIMITS.headsetModelMaxLength)
                        )
                      }
                      placeholder="Custom model..."
                      className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500"
                    />
                    <button
                      type="submit"
                      disabled={modelBusy || !customModel.trim()}
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      Apply
                    </button>
                  </form>

                  <button
                    type="button"
                    disabled={modelBusy}
                    onClick={() => applyBulkHeadsetModel(null)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Clear Model on Matches
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Select search matches into multi-select set */}
          {searchQuery.trim().length > 0 && matchCount > 0 && (
            <button
              type="button"
              onClick={onSelectSearchMatches}
              title={`Add all ${matchCount} search match${matchCount === 1 ? '' : 'es'} to your multi-selection`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Select Matches
            </button>
          )}
        </div>

        {/* Multi-select mode toggle + Select Range helper */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleSelectMode}
            aria-pressed={selectMode}
            title={
              selectMode
                ? 'Exit Select Mode (click to resume panning & single-station drawer)'
                : 'Enter Select Mode (click or drag a box to select multiple stations; Shift+Click always works)'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectMode
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <BoxSelect className="w-3.5 h-3.5" />
            Select
            {selectedCount > 0 && (
              <span
                className={`ml-0.5 px-1.5 py-0.2 rounded text-[10.5px] font-mono tabular-nums ${
                  selectMode ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-700'
                }`}
              >
                {selectedCount}
              </span>
            )}
          </button>

          <div ref={rangeMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setRangeMenuOpen((o) => !o);
                setRangeFeedback(null);
              }}
              title="Select a numeric port range on the current floor"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rangeMenuOpen
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Hash className="w-3.5 h-3.5" />
              Range
            </button>

            {rangeMenuOpen && (
              <form
                role="dialog"
                aria-label="Select port number range"
                onSubmit={(e) => {
                  e.preventDefault();
                  const count = onSelectRange({
                    start: rangeStart,
                    end: rangeEnd,
                    prefix: rangePrefix,
                    additive: rangeAdditive,
                  });
                  if (count === 0) {
                    setRangeFeedback(`No matching ports found on ${activeFloorName}.`);
                  } else {
                    setRangeFeedback(
                      `Selected ${count} station${count === 1 ? '' : 's'} on ${activeFloorName}.`
                    );
                    window.setTimeout(() => {
                      setRangeMenuOpen(false);
                      setRangeFeedback(null);
                    }, 700);
                  }
                }}
                className="absolute left-0 mt-1.5 w-64 bg-white border border-slate-200 rounded-xl shadow-xl p-3 z-50 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    Select range ({activeFloorName})
                  </span>
                  <button
                    type="button"
                    onClick={() => setRangeMenuOpen(false)}
                    aria-label="Close range menu"
                    className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10.5px] font-medium text-slate-500 mb-0.5">
                      Start port
                    </label>
                    <input
                      type="text"
                      required
                      value={rangeStart}
                      onChange={(e) => {
                        setRangeStart(e.target.value);
                        setRangeFeedback(null);
                      }}
                      placeholder="e.g. D-101"
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-medium text-slate-500 mb-0.5">
                      End port
                    </label>
                    <input
                      type="text"
                      required
                      value={rangeEnd}
                      onChange={(e) => {
                        setRangeEnd(e.target.value);
                        setRangeFeedback(null);
                      }}
                      placeholder="e.g. D-150"
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10.5px] font-medium text-slate-500 mb-0.5">
                    Prefix filter (optional)
                  </label>
                  <input
                    type="text"
                    value={rangePrefix}
                    onChange={(e) => {
                      setRangePrefix(e.target.value);
                      setRangeFeedback(null);
                    }}
                    placeholder="Auto (e.g. D-)"
                    className="w-full px-2.5 py-1 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500"
                  />
                </div>

                <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rangeAdditive}
                    onChange={(e) => setRangeAdditive(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  Add to current selection
                </label>

                {rangeFeedback && (
                  <p className="text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200/80 rounded-md px-2 py-1">
                    {rangeFeedback}
                  </p>
                )}

                <button
                  type="submit"
                  className="w-full px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors cursor-pointer"
                >
                  Select Range
                </button>
              </form>
            )}
          </div>

          {undoLabel && onUndoLastBulk && (
            <button
              type="button"
              disabled={undoBusy}
              onClick={onUndoLastBulk}
              title={`Undo last bulk edit: ${undoLabel}`}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {undoBusy ? 'Undoing...' : 'Undo'}
            </button>
          )}
        </div>

        {/* Display mode toggle */}
        <div
          role="group"
          aria-label="Cell label display"
          className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/70"
        >
          {(
            [
              { id: 'port', label: 'Port' },
              { id: 'pc', label: 'PC Name' },
              { id: 'both', label: 'Both' },
              { id: 'headset', label: 'Port + Headset' },
            ] as const
          ).map((item) => {
            const active = displayMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onDisplayModeChange(item.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Missing Peripherals Highlight / Filter popover + live count badge + Select Missing */}
        <div className="flex items-center gap-1.5">
          <div ref={missingMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setMissingMenuOpen((o) => !o)}
              aria-expanded={missingMenuOpen}
              title={`Filter workstations on ${activeFloorName} missing selected peripherals`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                missingPeripheralActive
                  ? 'bg-rose-600 text-white border-rose-700 shadow-xs hover:bg-rose-700'
                  : displayMode === 'headset' && missingPeripheralCount > 0
                    ? 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <AlertTriangle
                className={`w-3.5 h-3.5 shrink-0 ${
                  missingPeripheralActive
                    ? 'text-white'
                    : missingPeripheralCount > 0
                      ? 'text-rose-500'
                      : 'text-emerald-500'
                }`}
              />
              <span>
                {matchAllPeripherals
                  ? 'Missing: All'
                  : selectedPeripherals.length === 1
                    ? `Missing ${
                        PERIPHERAL_FILTER_OPTIONS.find((o) => o.key === selectedPeripherals[0])
                          ?.label || 'Peripheral'
                      }`
                    : 'Missing Peripherals'}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10.5px] font-mono font-semibold leading-none tabular-nums ${
                  missingPeripheralActive
                    ? 'bg-white/20 text-white'
                    : missingPeripheralCount > 0
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                {missingPeripheralCount}
              </span>
              <ChevronDown
                className={`w-3 h-3 shrink-0 ${
                  missingPeripheralActive ? 'text-white/80' : 'text-slate-400'
                }`}
              />
            </button>

            {missingMenuOpen && (
              <div
                role="dialog"
                aria-label="Missing peripherals filter"
                className="absolute left-0 mt-1.5 w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-3 z-50 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Missing Peripherals ({activeFloorName})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {matchAllPeripherals
                        ? 'Matches desks missing ALL 4 peripherals'
                        : 'Matches desks missing ANY checked peripheral'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMissingMenuOpen(false)}
                    aria-label="Close missing peripherals menu"
                    className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  {PERIPHERAL_FILTER_OPTIONS.map((opt) => {
                    const checked = selectedPeripherals.includes(opt.key);
                    const count = peripheralCounts[opt.key];
                    return (
                      <label
                        key={opt.key}
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer select-none"
                      >
                        <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => onTogglePeripheralKey(opt.key)}
                            className="rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                          />
                          {opt.label}
                        </span>
                        <span
                          className={`text-[10.5px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
                            count > 0
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {count}
                        </span>
                      </label>
                    );
                  })}

                  <div className="my-1 border-t border-slate-100" />

                  <label className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer select-none">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900">
                      <input
                        type="checkbox"
                        checked={matchAllPeripherals}
                        onChange={onToggleMatchAllPeripherals}
                        className="rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                      />
                      All Peripherals (missing all)
                    </span>
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      onClearMissingPeripheralFilter();
                      setMissingMenuOpen(false);
                    }}
                    className="px-2 py-1 text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                  >
                    Clear
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedPeripherals.length === 0}
                      onClick={onToggleMissingFilterActive}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors cursor-pointer disabled:opacity-40 ${
                        missingPeripheralActive
                          ? 'bg-rose-600 text-white border-rose-700 hover:bg-rose-700'
                          : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {missingPeripheralActive ? 'Highlighting On' : 'Highlight Gaps'}
                    </button>
                    <button
                      type="button"
                      disabled={missingPeripheralCount === 0}
                      onClick={() => {
                        onSelectMissingPeripherals();
                        setMissingMenuOpen(false);
                      }}
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md disabled:opacity-40 cursor-pointer"
                    >
                      Select ({missingPeripheralCount})
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {missingPeripheralActive && missingPeripheralCount > 0 && (
            <button
              type="button"
              onClick={onSelectMissingPeripherals}
              title={`Add all ${missingPeripheralCount} matching workstations on ${activeFloorName} to your selection for bulk editing or export`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Select Missing
            </button>
          )}
        </div>
      </div>

      {/* Right: Filters & tools */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* Status & Station Type filter */}
        <div
          role="group"
          aria-label="Filter by status or station type"
          className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/70 flex-wrap"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'complete', label: 'Complete' },
              { id: 'missing', label: 'Missing' },
              { id: 'vacant', label: 'Vacant' },
              { id: 'agent', label: 'Agent' },
              { id: 'support', label: 'Support' },
              { id: 'reserved', label: 'Reserved' },
            ] as const
          ).map((item) => {
            const active = statusFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onStatusFilterChange(item.id)}
                className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Zone dropdown */}
        <select
          aria-label="Filter by zone"
          value={zoneFilter}
          onChange={(e) => onZoneFilterChange(e.target.value)}
          className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:bg-white focus:border-blue-500 max-w-[165px] truncate cursor-pointer"
        >
          <option value="">All Zones</option>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>

        {/* Align layers */}
        <button
          type="button"
          onClick={onOpenAlign}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Layers className="w-3.5 h-3.5 text-slate-500" />
          Align Layers
        </button>

        {/* Export dropdown (Styled .xlsx primary + Raw Data CSV secondary) */}
        <div ref={exportRef} className="relative">
          <button
            type="button"
            disabled={exporting}
            onClick={() => setExportOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-slate-300 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            {exporting ? 'Exporting...' : 'Export'}
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {exportOpen && (
            <div className="absolute right-0 mt-1.5 w-56 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-50">
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportXLSX();
                }}
                className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-start gap-2.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Styled Excel (.xlsx)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Floor layout, colors &amp; Asset Details
                  </div>
                </div>
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportCSV();
                }}
                className="w-full px-3 py-2 text-left text-xs font-medium text-slate-600 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                Raw Data (CSV)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
