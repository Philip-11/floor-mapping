import { type FloorPlan } from '../types/floorplan';

interface SummaryStripProps {
  floor: FloorPlan;
  syncLabel: string;
}

export function SummaryStrip({ floor, syncLabel }: SummaryStripProps) {
  const { stats, offset, rowCount, colCount } = floor;

  const reservedBreakdown = [
    stats.byType.printer > 0 ? `${stats.byType.printer} printer${stats.byType.printer === 1 ? '' : 's'}` : '',
    stats.byType.boardroom > 0 ? `${stats.byType.boardroom} boardroom` : '',
    stats.byType.network > 0 ? `${stats.byType.network} network` : '',
    stats.byType.other > 0 ? `${stats.byType.other} other` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="bg-slate-50 border-b border-slate-200 px-5 py-2 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 shrink-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          className="font-medium text-slate-900 tabular-nums"
          title="Counts both Agent Workstations and Support Stations (excludes printers, boardroom/AV, network drops, and other reserved ports)"
        >
          {stats.totalWorkstations} workstations
        </span>
        <span aria-hidden="true" className="text-slate-300">|</span>
        <span className="tabular-nums text-slate-700" title="Agent Workstations">
          Agents: <strong className="font-semibold text-slate-900">{stats.agents}</strong>
        </span>
        <span aria-hidden="true" className="text-slate-300">|</span>
        <span className="tabular-nums text-slate-700" title="Support Stations">
          Support: <strong className="font-semibold text-slate-900">{stats.support}</strong>
        </span>
        <span aria-hidden="true" className="text-slate-300">·</span>
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <span className="w-2.5 h-2.5 rounded-[3px] bg-green-600 border border-green-700/50 shrink-0" />
          {stats.complete} complete
        </span>
        <span aria-hidden="true" className="text-slate-300">·</span>
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <span className="w-2.5 h-2.5 rounded-[3px] bg-amber-600 border border-amber-700/50 shrink-0" />
          {stats.missing} missing peripherals
        </span>
        <span aria-hidden="true" className="text-slate-300">·</span>
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <span className="w-2.5 h-2.5 rounded-[3px] bg-slate-600 border border-slate-700/50 shrink-0" />
          {stats.vacant} vacant
        </span>
        {stats.reserved > 0 && (
          <>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span
              className="inline-flex items-center gap-1.5 text-blue-700 tabular-nums"
              title={`Other / Reserved ports (excluded from workstation count): ${reservedBreakdown}`}
            >
              <span className="w-2.5 h-2.5 rounded-[3px] bg-blue-600 border border-blue-700/50 shrink-0" />
              {stats.reserved} reserved/other
            </span>
          </>
        )}
        <span aria-hidden="true" className="text-slate-300 hidden xl:inline">·</span>
        <span className="text-slate-500 font-mono text-[11px] tabular-nums hidden xl:inline">
          {rowCount}×{colCount} grid · Offset ({offset.dr >= 0 ? `+${offset.dr}` : offset.dr}, {offset.dc >= 0 ? `+${offset.dc}` : offset.dc})
        </span>
      </div>

      <div className="text-slate-500 tabular-nums flex items-center gap-2">
        <span>{stats.matched} paired</span>
        {stats.portOnly > 0 && (
          <>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>{stats.portOnly} port-only</span>
          </>
        )}
        {stats.pcOnly > 0 && (
          <>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>{stats.pcOnly} pc-only</span>
          </>
        )}
        <span aria-hidden="true" className="text-slate-300">·</span>
        <span className="text-slate-600 font-medium">{syncLabel}</span>
      </div>
    </div>
  );
}
