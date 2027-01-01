import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Maximize2,
  Minus,
  Network,
  Plus,
  Printer,
  Tv,
} from 'lucide-react';
import {
  type DisplayMode,
  type FloorCell,
  type FloorPlan,
  type StatusFilter,
  PERIPHERAL_FILTER_OPTIONS,
  countFilledAssets,
  getContrastTextColor,
  getMissingPeripheralsForCell,
  getStationTypeLabel,
  getStationTypeShortLabel,
  isPeripheralPlaceholderEmpty,
  isWorkstationStationType,
  makeCellKey,
  normalizeHexColor,
} from '../types/floorplan';

interface FloorGridProps {
  floor: FloorPlan;
  displayMode: DisplayMode;
  statusFilter: StatusFilter;
  zoneFilter: string;
  searchMatches: Set<string>;
  activeMatchKey: string | null;
  selectedCellKey: string | null;
  selectMode: boolean;
  selectedKeysForFloor: Set<string>;
  missingPeripheralActive: boolean;
  missingPeripheralKeys: Set<string>;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  onSelectCell: (row: number, col: number, cell: FloorCell | null) => void;
  onToggleSelectCell: (cellKey: string) => void;
  onDragSelectCells: (cellKeys: string[], additive: boolean) => void;
}

const BASE_CELL_W = 86;
const BASE_CELL_H = 38;
const BASE_CELL_H_BOTH = 46;
const BASE_CELL_H_HEADSET = 56;
const HEADER_W = 34;
const HEADER_H = 24;
const TAP_THRESHOLD_PX = 6;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;

function colToLetters(col: number): string {
  let s = '';
  let n = col + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

interface GridCellProps {
  cell: FloorCell | undefined;
  row: number;
  col: number;
  displayMode: DisplayMode;
  isDimmed: boolean;
  isMatch: boolean;
  isActiveMatch: boolean;
  isSelected: boolean;
  isMultiSelected: boolean;
  highlightMissingPeripheral: boolean;
}

const GridCell = memo(function GridCell({
  cell,
  row,
  col,
  displayMode,
  isDimmed,
  isMatch,
  isActiveMatch,
  isSelected,
  isMultiSelected,
  highlightMissingPeripheral,
}: GridCellProps) {
  const key = cell?.key || makeCellKey(row, col);

  const customHex = normalizeHexColor(cell?.customColor);
  const customStyle: React.CSSProperties | undefined = customHex
    ? {
        backgroundColor: customHex,
        color: getContrastTextColor(customHex),
      }
    : undefined;

  if (!cell || cell.kind === 'empty') {
    return (
      <div
        data-cell-key={key}
        data-row={row}
        data-col={col}
        style={customStyle}
        title={customHex ? `Empty cell ${colToLetters(col)}${row + 1}\nCustom color: ${customHex}` : undefined}
        aria-label={`Empty cell ${colToLetters(col)}${row + 1}`}
        className={`relative w-full h-full border-r border-b border-slate-100/80 transition-[background-color,border-color,color,box-shadow] [backface-visibility:hidden] cursor-pointer ${
          customHex ? 'hover:shadow-[inset_0_0_0_999px_rgba(15,23,42,0.08)]' : 'hover:bg-blue-50/40'
        }`}
      />
    );
  }

  if (cell.hiddenByMerge) {
    return null;
  }

  const spanStyle: React.CSSProperties | undefined =
    (cell.colSpan && cell.colSpan > 1) || (cell.rowSpan && cell.rowSpan > 1)
      ? {
          gridColumn: `span ${cell.colSpan || 1}`,
          gridRow: `span ${cell.rowSpan || 1}`,
        }
      : undefined;

  const mergedStyle: React.CSSProperties | undefined =
    spanStyle || customStyle ? { ...spanStyle, ...customStyle } : undefined;

  if (cell.kind === 'zone') {
    return (
      <div
        data-cell-key={key}
        style={mergedStyle}
        title={customHex ? `${cell.label}\nCustom color: ${customHex}` : cell.label}
        className={`relative w-full h-full px-1.5 flex items-center justify-center border text-[10px] font-semibold leading-tight text-center overflow-hidden select-none ${
          customHex ? 'border-slate-800/30' : 'bg-slate-700 text-white border-slate-800'
        }`}
      >
        <span className="truncate">{cell.label}</span>
      </div>
    );
  }

  if (cell.kind === 'structural') {
    return (
      <div
        data-cell-key={key}
        style={mergedStyle}
        title={customHex ? `${cell.label}\nCustom color: ${customHex}` : cell.label}
        className={`relative w-full h-full px-1 flex items-center justify-center border border-dashed text-[9px] font-semibold tracking-wider uppercase leading-tight text-center overflow-hidden select-none ${
          customHex ? 'border-slate-800/30' : 'bg-slate-500 text-white border-slate-600'
        }`}
      >
        <span className="truncate">{cell.label}</span>
      </div>
    );
  }

  if (cell.kind === 'capacity') {
    return (
      <div
        data-cell-key={key}
        style={customStyle}
        title={
          customHex
            ? `Pod capacity: ${cell.label}\nCustom color: ${customHex}`
            : `Pod capacity: ${cell.label}`
        }
        className={`relative w-full h-full flex items-center justify-center text-[10px] font-mono tabular-nums font-medium select-none border-r border-b border-slate-100/80 ${
          customHex ? '' : 'text-slate-500'
        }`}
      >
        {cell.label}
      </div>
    );
  }

  if (cell.kind === 'note') {
    return (
      <div
        data-cell-key={key}
        style={customStyle}
        title={customHex ? `${cell.label}\nCustom color: ${customHex}` : cell.label}
        className={`relative w-full h-full px-1 flex items-center justify-center text-[9px] italic overflow-hidden select-none border-r border-b border-slate-100/80 ${
          customHex ? '' : 'text-slate-600'
        }`}
      >
        <span className="truncate">{cell.label}</span>
      </div>
    );
  }

  // Workstation / Port cell
  const isWorkstation = isWorkstationStationType(cell.stationType);
  const isNonWorkstation = !isWorkstation;
  const isSupport = cell.stationType === 'support';
  const filled = countFilledAssets(cell.assets);

  let statusClasses: string;
  let statusBorderClass: string;
  let statusDotColor: string;
  let iconColorClass: string;
  let TypeIcon: typeof Printer | null = null;
  if (isNonWorkstation) {
    if (cell.stationType === 'printer') {
      statusClasses = 'bg-blue-600 border-blue-700 text-white hover:bg-blue-700';
      statusBorderClass = 'border-blue-700';
      statusDotColor = 'bg-blue-600';
      iconColorClass = 'text-white/90';
      TypeIcon = Printer;
    } else if (cell.stationType === 'boardroom') {
      statusClasses = 'bg-purple-600 border-purple-700 text-white hover:bg-purple-700';
      statusBorderClass = 'border-purple-700';
      statusDotColor = 'bg-purple-600';
      iconColorClass = 'text-white/90';
      TypeIcon = Tv;
    } else if (cell.stationType === 'network') {
      statusClasses = 'bg-teal-600 border-teal-700 text-white hover:bg-teal-700';
      statusBorderClass = 'border-teal-700';
      statusDotColor = 'bg-teal-600';
      iconColorClass = 'text-white/90';
      TypeIcon = Network;
    } else {
      statusClasses = 'bg-slate-700 border-slate-800 text-white hover:bg-slate-800';
      statusBorderClass = 'border-slate-800';
      statusDotColor = 'bg-slate-700';
      iconColorClass = 'text-white/90';
      TypeIcon = Bookmark;
    }
  } else if (cell.status === 'complete') {
    statusClasses = 'bg-green-600 border-green-700 text-white hover:bg-green-700';
    statusBorderClass = 'border-green-700';
    statusDotColor = 'bg-green-600';
    iconColorClass = 'text-white/95';
  } else if (cell.status === 'missing') {
    statusClasses = 'bg-amber-600 border-amber-700 text-white hover:bg-amber-700';
    statusBorderClass = 'border-amber-700';
    statusDotColor = 'bg-amber-600';
    iconColorClass = 'text-white/95';
  } else {
    statusClasses = 'bg-slate-600 border-slate-700 text-white hover:bg-slate-700';
    statusBorderClass = 'border-slate-700';
    statusDotColor = 'bg-slate-500';
    iconColorClass = 'text-white/85';
  }

  const statusLetter = cell.status === 'complete' ? 'C' : cell.status === 'missing' ? 'M' : 'V';
  const typeTag = cell.notes || getStationTypeShortLabel(cell.stationType);
  const rawHeadsetSerial = (cell.assets.headset.serial || '').trim();
  const hasRealHeadsetSerial = !isPeripheralPlaceholderEmpty(rawHeadsetSerial);
  const headsetSerial = hasRealHeadsetSerial ? rawHeadsetSerial : '';
  const headsetModelText = (cell.headsetModel || '').trim();
  const isMissingHeadset = isWorkstation && !hasRealHeadsetSerial;
  const missingList = isWorkstation ? getMissingPeripheralsForCell(cell) : [];
  const missingLabels = missingList.map(
    (k) => PERIPHERAL_FILTER_OPTIONS.find((o) => o.key === k)?.label || k
  );
  const headsetLine2 = headsetSerial
    ? headsetSerial
    : isNonWorkstation
      ? typeTag
      : 'No HS';

  const primaryText =
    displayMode === 'port'
      ? cell.portNumber || cell.pcName || (isNonWorkstation ? typeTag : '—')
      : displayMode === 'pc'
        ? cell.pcName || (isNonWorkstation ? typeTag : cell.portNumber) || '—'
        : cell.portNumber || '—';
  const secondaryText =
    displayMode === 'both'
      ? isNonWorkstation
        ? cell.pcName || typeTag
        : cell.pcName || 'Vacant'
      : displayMode === 'headset'
        ? headsetLine2
        : '';

  const showPortOnlyTag =
    !isNonWorkstation && !cell.pcName && cell.portNumber && displayMode === 'pc';
  const showPcOnlyTag =
    !isNonWorkstation && cell.pcName && !cell.portNumber && displayMode === 'port';

  return (
    <div
      role="button"
      tabIndex={0}
      data-cell-key={key}
      data-row={row}
      data-col={col}
      style={customStyle}
      title={[
        cell.portNumber ? `Port: ${cell.portNumber}` : 'No port assigned',
        `Type: ${getStationTypeLabel(cell.stationType)}${isNonWorkstation ? ' (excluded from workstation count)' : ''}`,
        isNonWorkstation
          ? cell.pcName
            ? `Device: ${cell.pcName}`
            : ''
          : cell.pcName
            ? `PC: ${cell.pcName}`
            : 'No PC assigned',
        cell.zone ? `Zone: ${cell.zone}` : '',
        cell.assets.headset.serial || cell.headsetModel
          ? `Headset: ${cell.assets.headset.serial || 'No S/N'}${cell.headsetModel ? ` (${cell.headsetModel})` : ''}`
          : '',
        isNonWorkstation
          ? filled > 0
            ? `Assets: ${filled}/6 logged`
            : ''
          : `Status: ${cell.status} (${filled}/6 assets)`,
        missingLabels.length > 0 ? `Missing: ${missingLabels.join(', ')}` : '',
        customHex ? `Custom color: ${customHex}` : '',
        cell.notes ? `Note: ${cell.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n')}
      className={[
        'relative w-full h-full px-1 py-0.5 border rounded-[3px] flex flex-col items-center justify-center text-center transition-[background-color,border-color,color,box-shadow] [backface-visibility:hidden] cursor-pointer overflow-hidden',
        customHex ? `${statusBorderClass} hover:shadow-[inset_0_0_0_999px_rgba(15,23,42,0.08)]` : statusClasses,
        isDimmed && !isMultiSelected ? 'opacity-20 grayscale' : 'opacity-100',
        isSelected && !isMultiSelected ? 'ring-2 ring-slate-900 z-20' : '',
        highlightMissingPeripheral && !isMultiSelected && !isActiveMatch
          ? 'ring-2 ring-rose-500 ring-offset-[1px] z-20 shadow-xs'
          : '',
        isMultiSelected ? 'ring-2 ring-indigo-600 ring-offset-[1px] z-30 shadow-xs' : '',
        isMatch && !isActiveMatch && !isMultiSelected && !highlightMissingPeripheral
          ? 'ring-2 ring-blue-500 z-10'
          : '',
        isActiveMatch ? 'search-active-cell ring-2 ring-blue-600' : '',
      ].join(' ')}
    >
      {/* Multi-select indicator badge (bottom-left to avoid Support S & status dot) */}
      {isMultiSelected && (
        <span
          aria-hidden="true"
          className="absolute bottom-[2px] left-[2px] w-3 h-3 rounded-[2px] bg-indigo-600 text-white flex items-center justify-center shadow-xs"
        >
          <Check className="w-2 h-2 stroke-[3.2]" />
        </span>
      )}

      {/* High-contrast missing-peripheral warning badge (bottom-right) */}
      {highlightMissingPeripheral && (
        <span
          aria-label={`Missing peripherals: ${missingLabels.join(', ')}`}
          className="absolute bottom-[2px] right-[2px] w-3 h-3 rounded-full bg-rose-600 text-white text-[7.5px] font-black leading-none flex items-center justify-center ring-1 ring-white shadow-xs"
        >
          !
        </span>
      )}

      {/* Subtle top-left badge distinguishing Support stations from Agent workstations */}
      {isSupport && (
        <span
          aria-hidden="true"
          className={`absolute top-[2px] left-[3px] text-[6.5px] font-bold leading-none px-[2px] py-[0.5px] rounded-[2px] ${
            customHex ? 'bg-slate-900/15' : 'bg-white/25 text-white'
          }`}
        >
          S
        </span>
      )}

      {/* Subtle top-right non-hue-only status/type glyph (always shows status dot when customColor is set) */}
      {customHex ? (
        <span
          aria-hidden="true"
          className={`absolute top-[3px] right-[3px] w-2 h-2 rounded-full ring-1 ring-white/90 ${statusDotColor}`}
        />
      ) : (
        <span
          aria-hidden="true"
          className={`absolute top-[2px] right-[3px] text-[7px] font-bold leading-none ${iconColorClass}`}
        >
          {isNonWorkstation && TypeIcon ? (
            <TypeIcon className="w-2.5 h-2.5 stroke-[2.2]" />
          ) : cell.status === 'complete' ? (
            <Check className="w-2 h-2 stroke-[3]" />
          ) : (
            statusLetter
          )}
        </span>
      )}

      <span
        className={`font-mono font-semibold leading-tight w-full truncate text-center ${
          displayMode === 'pc' ? 'text-[8.5px]' : 'text-[10px]'
        } ${showPortOnlyTag || showPcOnlyTag ? 'italic opacity-70' : ''}`}
      >
        {primaryText.replace(/^PH485[A-Z]-/i, '')}
      </span>

      {displayMode === 'both' && (
        <span className="font-mono text-[7.5px] leading-tight w-full truncate text-center opacity-90">
          {secondaryText.replace(/^PH485[A-Z]-/i, '')}
        </span>
      )}

      {displayMode === 'headset' && (
        <>
          <span
            className={`font-mono text-[7.5px] leading-tight w-full truncate text-center tabular-nums ${
              isMissingHeadset ? 'italic opacity-80' : 'font-medium opacity-95'
            }`}
          >
            {headsetLine2}
          </span>
          {headsetModelText && (
            <span className="font-sans text-[7px] leading-tight w-full truncate text-center opacity-75">
              {headsetModelText}
            </span>
          )}
        </>
      )}
    </div>
  );
});

export function FloorGrid({
  floor,
  displayMode,
  statusFilter,
  zoneFilter,
  searchMatches,
  activeMatchKey,
  selectedCellKey,
  selectMode,
  selectedKeysForFloor,
  missingPeripheralActive,
  missingPeripheralKeys,
  zoom,
  onZoomChange,
  onSelectCell,
  onToggleSelectCell,
  onDragSelectCells,
}: FloorGridProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 16, y: 16 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragBox, setDragBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  // Refs for gesture math without causing unnecessary re-renders
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  panRef.current = pan;
  zoomRef.current = zoom;

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    maxTravel: number;
    targetCell: { row: number; col: number; key: string } | null;
    wasPinch: boolean;
    shiftKey: boolean;
    isBoxSelecting: boolean;
  } | null>(null);
  const pinchStartRef = useRef<{
    distance: number;
    zoom: number;
    midX: number;
    midY: number;
    panX: number;
    panY: number;
  } | null>(null);

  const cellW = BASE_CELL_W;
  const cellH =
    displayMode === 'headset'
      ? BASE_CELL_H_HEADSET
      : displayMode === 'both'
        ? BASE_CELL_H_BOTH
        : BASE_CELL_H;

  const rowIndices = useMemo(
    () => Array.from({ length: floor.rowCount }, (_, i) => i),
    [floor.rowCount]
  );
  const colIndices = useMemo(
    () => Array.from({ length: floor.colCount }, (_, i) => i),
    [floor.colCount]
  );

  const hasFilters = statusFilter !== 'all' || zoneFilter !== '';
  const gridWidth = HEADER_W + floor.colCount * cellW;
  const gridHeight = HEADER_H + floor.rowCount * cellH;

  const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(z * 100) / 100));

  const fitToViewport = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const vw = el.clientWidth - 24;
    const vh = el.clientHeight - 24;
    if (vw <= 0 || vh <= 0) return;
    const fit = clampZoom(Math.min(vw / gridWidth, vh / gridHeight, 1.05));
    const offsetX = Math.max(12, Math.round((el.clientWidth - gridWidth * fit) / 2));
    const offsetY = Math.max(12, Math.round((el.clientHeight - gridHeight * fit) / 2));
    onZoomChange(fit);
    setPan({ x: offsetX, y: offsetY });
  }, [gridWidth, gridHeight, onZoomChange]);

  // Fit floor cleanly on initial floor switch
  const lastFittedFloorRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastFittedFloorRef.current !== floor.id) {
      lastFittedFloorRef.current = floor.id;
      requestAnimationFrame(fitToViewport);
    }
  }, [floor.id, fitToViewport]);

  // Smoothly pan to center the active search match
  useEffect(() => {
    if (!activeMatchKey || !viewportRef.current) return;
    const cell = floor.cells.get(activeMatchKey);
    if (!cell) return;
    const el = viewportRef.current;
    const targetZoom = Math.max(zoomRef.current, 0.75);
    const centerX = HEADER_W + (cell.col + 0.5) * cellW;
    const centerY = HEADER_H + (cell.row + 0.5) * cellH;
    const nextPanX = Math.round(el.clientWidth / 2 - centerX * targetZoom);
    const nextPanY = Math.round(el.clientHeight / 2 - centerY * targetZoom);
    if (targetZoom !== zoomRef.current) {
      onZoomChange(targetZoom);
    }
    setPan({ x: nextPanX, y: nextPanY });
  }, [activeMatchKey, floor.cells, cellW, cellH, onZoomChange]);

  // Wheel zoom (Ctrl/Meta) & wheel pan on desktop
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;
        const prevZ = zoomRef.current;
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const nextZ = clampZoom(prevZ * factor);
        const worldX = (cursorX - panRef.current.x) / prevZ;
        const worldY = (cursorY - panRef.current.y) / prevZ;
        onZoomChange(nextZ);
        setPan({
          x: Math.round(cursorX - worldX * nextZ),
          y: Math.round(cursorY - worldY * nextZ),
        });
      } else {
        setPan((prev) => ({
          x: Math.round(prev.x - (e.shiftKey ? e.deltaY : e.deltaX)),
          y: Math.round(prev.y - (e.shiftKey ? 0 : e.deltaY)),
        }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onZoomChange]);

  const zoomAroundCenter = useCallback(
    (nextZoomRaw: number) => {
      const el = viewportRef.current;
      const nextZ = clampZoom(nextZoomRaw);
      if (!el) {
        onZoomChange(nextZ);
        return;
      }
      const cx = el.clientWidth / 2;
      const cy = el.clientHeight / 2;
      const prevZ = zoomRef.current;
      const worldX = (cx - panRef.current.x) / prevZ;
      const worldY = (cy - panRef.current.y) / prevZ;
      onZoomChange(nextZ);
      setPan({
        x: Math.round(cx - worldX * nextZ),
        y: Math.round(cy - worldY * nextZ),
      });
    },
    [onZoomChange]
  );

  // Extract clicked cell metadata from DOM target (works for both workstation & empty cells)
  const findCellFromEventTarget = (target: EventTarget | null) => {
    const el = (target as HTMLElement | null)?.closest?.('[data-row][data-col]') as HTMLElement | null;
    if (!el) return null;
    const row = parseInt(el.dataset.row || '', 10);
    const col = parseInt(el.dataset.col || '', 10);
    const key = el.dataset.cellKey || makeCellKey(row, col);
    if (Number.isNaN(row) || Number.isNaN(col)) return null;
    return { row, col, key };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore clicks on floating zoom controls
    if ((e.target as HTMLElement).closest('[data-zoom-controls]')) return;
    // Ignore right-click context menus
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const el = viewportRef.current;
    if (!el) return;
    el.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      gestureStartRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
        maxTravel: 0,
        targetCell: findCellFromEventTarget(e.target),
        wasPinch: false,
        shiftKey: e.shiftKey,
        isBoxSelecting: selectMode,
      };
      pinchStartRef.current = null;
      setIsDragging(false);
      setDragBox(null);
    } else if (pointersRef.current.size === 2) {
      // Begin two-finger pinch-to-zoom (cancels any active drag box)
      setDragBox(null);
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = el.getBoundingClientRect();
      pinchStartRef.current = {
        distance: Math.max(10, dist),
        zoom: zoomRef.current,
        midX: (pts[0].x + pts[1].x) / 2 - rect.left,
        midY: (pts[0].y + pts[1].y) / 2 - rect.top,
        panX: panRef.current.x,
        panY: panRef.current.y,
      };
      if (gestureStartRef.current) {
        gestureStartRef.current.wasPinch = true;
        gestureStartRef.current.isBoxSelecting = false;
      }
      setIsDragging(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const el = viewportRef.current;
    if (!el) return;

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = el.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top;

      const ps = pinchStartRef.current;
      const nextZ = clampZoom(ps.zoom * (dist / ps.distance));
      const worldX = (ps.midX - ps.panX) / ps.zoom;
      const worldY = (ps.midY - ps.panY) / ps.zoom;
      onZoomChange(nextZ);
      setPan({
        x: Math.round(midX - worldX * nextZ),
        y: Math.round(midY - worldY * nextZ),
      });
      return;
    }

    if (pointersRef.current.size === 1 && gestureStartRef.current) {
      const g = gestureStartRef.current;
      if (g.pointerId !== e.pointerId) return;
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      const travel = Math.hypot(dx, dy);
      if (travel > g.maxTravel) g.maxTravel = travel;

      if (g.isBoxSelecting) {
        if (g.maxTravel >= TAP_THRESHOLD_PX) {
          const rect = el.getBoundingClientRect();
          const x1 = g.startX - rect.left;
          const y1 = g.startY - rect.top;
          const x2 = e.clientX - rect.left;
          const y2 = e.clientY - rect.top;
          setDragBox({
            left: Math.min(x1, x2),
            top: Math.min(y1, y2),
            width: Math.abs(x2 - x1),
            height: Math.abs(y2 - y1),
          });
        }
        return;
      }

      if (g.maxTravel >= TAP_THRESHOLD_PX) {
        setIsDragging(true);
      }
      setPan({
        x: Math.round(g.startPanX + dx),
        y: Math.round(g.startPanY + dy),
      });
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = viewportRef.current;
    if (el && el.hasPointerCapture(e.pointerId)) {
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
    }

    const wasSingle = pointersRef.current.size === 1;
    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }

    if (wasSingle && gestureStartRef.current) {
      const g = gestureStartRef.current;
      const isTap = !g.wasPinch && g.maxTravel < TAP_THRESHOLD_PX;

      if (g.isBoxSelecting && !g.wasPinch && !isTap && e.type === 'pointerup' && el) {
        const rect = el.getBoundingClientRect();
        const boxLeft = Math.min(g.startX, e.clientX) - rect.left;
        const boxRight = Math.max(g.startX, e.clientX) - rect.left;
        const boxTop = Math.min(g.startY, e.clientY) - rect.top;
        const boxBottom = Math.max(g.startY, e.clientY) - rect.top;

        const z = zoomRef.current;
        const p = panRef.current;
        const matchedKeys: string[] = [];

        floor.cells.forEach((cell) => {
          if (cell.kind !== 'workstation') return;
          const left = p.x + (HEADER_W + cell.col * cellW) * z;
          const right = left + cellW * z;
          const top = p.y + (HEADER_H + cell.row * cellH) * z;
          const bottom = top + cellH * z;
          if (right >= boxLeft && left <= boxRight && bottom >= boxTop && top <= boxBottom) {
            matchedKeys.push(cell.key);
          }
        });

        onDragSelectCells(matchedKeys, g.shiftKey || e.shiftKey);
      } else if (isTap && g.targetCell && e.type === 'pointerup') {
        const cell = floor.cells.get(g.targetCell.key) || null;
        const wantsMultiToggle =
          (selectMode || g.shiftKey || e.shiftKey) && cell?.kind === 'workstation';
        if (wantsMultiToggle && cell) {
          onToggleSelectCell(cell.key);
        } else if (!selectMode) {
          onSelectCell(g.targetCell.row, g.targetCell.col, cell);
        }
      }

      gestureStartRef.current = null;
      setIsDragging(false);
      setDragBox(null);
    } else if (pointersRef.current.size === 1) {
      // Transition cleanly from pinch back to single-finger pan
      const [remId, remPt] = Array.from(pointersRef.current.entries())[0];
      gestureStartRef.current = {
        pointerId: remId,
        startX: remPt.x,
        startY: remPt.y,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
        maxTravel: TAP_THRESHOLD_PX + 1, // never trigger tap right after pinch
        targetCell: null,
        wasPinch: true,
        shiftKey: false,
        isBoxSelecting: false,
      };
      setDragBox(null);
    }
  };

  return (
    <div
      ref={viewportRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      className={`relative flex-1 min-h-0 bg-slate-100/70 overflow-hidden touch-none select-none ${
        selectMode
          ? 'cursor-crosshair'
          : isDragging
            ? 'cursor-grabbing'
            : 'cursor-grab'
      }`}
    >
      {/* Floor plan canvas (rounded 2D translate + no permanent will-change keeps text crisp at rest) */}
      <div
        style={{
          width: gridWidth,
          height: gridHeight,
          transform: `translate(${Math.round(pan.x)}px, ${Math.round(pan.y)}px) scale(${zoom})`,
          transformOrigin: '0 0',
          backfaceVisibility: 'hidden',
        }}
        className="absolute top-0 left-0 bg-white border border-slate-200 rounded-md shadow-sm overflow-hidden"
      >
        {/* Column header row */}
        <div
          className="flex bg-slate-50 border-b border-slate-200"
          style={{ height: HEADER_H }}
        >
          <div
            className="shrink-0 bg-slate-100 border-r border-slate-200"
            style={{ width: HEADER_W, height: HEADER_H }}
          />
          {colIndices.map((c) => (
            <div
              key={c}
              style={{ width: cellW, height: HEADER_H }}
              className="shrink-0 flex items-center justify-center text-[10px] font-mono tabular-nums text-slate-400 border-r border-slate-200/70 select-none"
            >
              {colToLetters(c)}
            </div>
          ))}
        </div>

        {/* Body with row headers + CSS grid */}
        <div className="flex">
          {/* Row headers */}
          <div
            className="shrink-0 bg-slate-50 border-r border-slate-200"
            style={{ width: HEADER_W }}
          >
            {rowIndices.map((r) => (
              <div
                key={r}
                style={{ width: HEADER_W, height: cellH }}
                className="flex items-center justify-center text-[10px] font-mono tabular-nums text-slate-400 border-b border-slate-200/70 select-none"
              >
                {r + 1}
              </div>
            ))}
          </div>

          {/* Cells grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${floor.colCount}, ${cellW}px)`,
              gridAutoRows: `${cellH}px`,
            }}
          >
            {rowIndices.map((r) =>
              colIndices.map((c) => {
                const key = makeCellKey(r, c);
                const cell = floor.cells.get(key);
                const isWs = cell?.kind === 'workstation';
                const isReserved = isWs && !isWorkstationStationType(cell.stationType);
                const matchesMissingPeripheral = isWs && missingPeripheralKeys.has(key);
                const matchesStatus =
                  statusFilter === 'all' ||
                  (statusFilter === 'agent'
                    ? isWs && cell.stationType === 'agent'
                    : statusFilter === 'support'
                      ? isWs && cell.stationType === 'support'
                      : statusFilter === 'reserved'
                        ? isReserved
                        : isWs &&
                          isWorkstationStationType(cell.stationType) &&
                          cell.status === statusFilter);
                const matchesZone =
                  !zoneFilter || (isWs && cell?.zone === zoneFilter);
                const isMatch = searchMatches.has(key);
                const isDimmed =
                  isWs &&
                  ((hasFilters && (!matchesStatus || !matchesZone)) ||
                    (missingPeripheralActive && !matchesMissingPeripheral) ||
                    (searchMatches.size > 0 && !isMatch));

                return (
                  <GridCell
                    key={key}
                    cell={cell}
                    row={r}
                    col={c}
                    displayMode={displayMode}
                    isDimmed={Boolean(isDimmed)}
                    isMatch={isMatch}
                    isActiveMatch={activeMatchKey === key}
                    isSelected={selectedCellKey === key}
                    isMultiSelected={selectedKeysForFloor.has(key)}
                    highlightMissingPeripheral={missingPeripheralActive && matchesMissingPeripheral}
                  />
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Drag-box marquee selection overlay */}
      {dragBox && (
        <div
          aria-hidden="true"
          style={{
            left: dragBox.left,
            top: dragBox.top,
            width: dragBox.width,
            height: dragBox.height,
          }}
          className="absolute pointer-events-none border-2 border-indigo-500 bg-indigo-500/15 rounded-[2px] z-40"
        />
      )}

      {/* Floating zoom controls */}
      <div
        data-zoom-controls
        className="absolute bottom-5 right-5 flex items-center gap-1 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-lg shadow-sm p-1 z-30"
      >
        <button
          type="button"
          onClick={() => zoomAroundCenter(zoom - 0.15)}
          title="Zoom out"
          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => zoomAroundCenter(1)}
          title="Reset zoom to 100%"
          className="px-2 py-1 text-xs font-mono tabular-nums font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors min-w-[48px] cursor-pointer"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => zoomAroundCenter(zoom + 0.15)}
          title="Zoom in"
          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-4 bg-slate-200 mx-0.5" />
        <button
          type="button"
          onClick={fitToViewport}
          title="Fit floor plan to viewport"
          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
