import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Palette,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  PRESET_CELL_COLORS,
  type DisplayMode,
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
  displayMode: DisplayMode;
  onDisplayModeChange: (mode: DisplayMode) => void;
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
  displayMode,
  onDisplayModeChange,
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
  const [pickedHex, setPickedHex] = useState('#FEF08A');
  const [coloringBusy, setColoringBusy] = useState(false);

  const exportRef = useRef<HTMLDivElement>(null);
  const colorMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
      if (colorMenuRef.current && !colorMenuRef.current.contains(e.target as Node)) {
        setColorMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (matchCount === 0 || !searchQuery.trim()) {
      setColorMenuOpen(false);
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
              placeholder="Search port, PC, serial, note..."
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
