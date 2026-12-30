import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { type AlignmentOffset, type FloorPlan } from '../types/floorplan';
import {
  computeBestAlignment,
  isPcName,
  isPortNumber,
  previewAlignmentStats,
} from '../utils/excelParser';

interface AlignLayersModalProps {
  open: boolean;
  floor: FloorPlan;
  onClose: () => void;
  onApply: (offset: AlignmentOffset) => Promise<void>;
}

export function AlignLayersModal({
  open,
  floor,
  onClose,
  onApply,
}: AlignLayersModalProps) {
  const [dr, setDr] = useState(floor.offset.dr);
  const [dc, setDc] = useState(floor.offset.dc);
  const [applying, setApplying] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (open) {
      setDr(floor.offset.dr);
      setDc(floor.offset.dc);
    }
  }, [open, floor]);

  const stats = useMemo(
    () => previewAlignmentStats(floor.portLayer, floor.pcLayer, { dr, dc }),
    [floor.portLayer, floor.pcLayer, dr, dc]
  );

  // Draw live overlay preview onto a crisp mini-canvas
  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const portLayer = floor.portLayer;
    const pcLayer = floor.pcLayer;

    const minR = Math.min(0, dr);
    const minC = Math.min(0, dc);
    const maxR = Math.max(portLayer.rowCount, pcLayer.rowCount + dr);
    const maxC = Math.max(portLayer.colCount, pcLayer.colCount + dc);
    const totalR = Math.max(1, maxR - minR);
    const totalC = Math.max(1, maxC - minC);

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);

    const pad = 16;
    const cellW = (w - pad * 2) / totalC;
    const cellH = (h - pad * 2) / totalR;

    const portSet = new Set<string>();
    const pcSet = new Set<string>();

    for (let r = 0; r < portLayer.rowCount; r++) {
      const row = portLayer.rows[r] || [];
      for (let c = 0; c < row.length; c++) {
        if (isPortNumber(row[c])) portSet.add(`${r},${c}`);
      }
    }
    for (let r = 0; r < pcLayer.rowCount; r++) {
      const row = pcLayer.rows[r] || [];
      for (let c = 0; c < row.length; c++) {
        if (isPcName(row[c])) pcSet.add(`${r + dr},${c + dc}`);
      }
    }

    const drawCell = (r: number, c: number, fill: string, stroke?: string) => {
      const x = pad + (c - minC) * cellW;
      const y = pad + (r - minR) * cellH;
      const rw = Math.max(2, cellW - 1);
      const rh = Math.max(2, cellH - 1);
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, rw, rh);
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 0.75;
        ctx.strokeRect(x, y, rw, rh);
      }
    };

    portSet.forEach((k) => {
      const [r, c] = k.split(',').map(Number);
      if (pcSet.has(k)) {
        drawCell(r, c, '#10b981'); // Matched
      } else {
        drawCell(r, c, '#cbd5e1', '#64748b'); // Port-only
      }
    });
    pcSet.forEach((k) => {
      if (!portSet.has(k)) {
        const [r, c] = k.split(',').map(Number);
        drawCell(r, c, '#f59e0b', '#b45309'); // PC-only
      }
    });
  }, [open, floor.portLayer, floor.pcLayer, dr, dc]);

  if (!open) return null;

  const handleAutoAlign = () => {
    const best = computeBestAlignment(floor.portLayer, floor.pcLayer);
    setDr(best.dr);
    setDc(best.dc);
  };

  const handleApply = async () => {
    setApplying(true);
    try {
      await onApply({ dr, dc });
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <div
        role="dialog"
        aria-label="Align floor layers"
        className="relative w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Align Layers — {floor.name}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Nudge the PC Name overlay relative to the Port Number grid until clusters lock in place.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {/* Live canvas preview */}
          <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
            <canvas
              ref={canvasRef}
              width={640}
              height={320}
              className="w-full h-auto block"
            />
          </div>

          {/* Stats & legend */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-emerald-500" />
                {stats.matched} matched
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-slate-300 border border-slate-500/40" />
                {stats.portOnly} port-only
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-amber-500" />
                {stats.pcOnly} pc-only
              </span>
            </div>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {stats.overlapPct}% overlap
            </span>
          </div>

          {/* Nudge controls */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
            <div className="flex items-center gap-6">
              {/* Row offset */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-600">ΔRow</span>
                <button
                  type="button"
                  onClick={() => setDr((v) => v - 1)}
                  title="Shift PC layer up 1 row"
                  className="p-1.5 border border-slate-200 rounded-md hover:bg-slate-50 text-slate-700 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-xs font-semibold tabular-nums w-9 text-center text-slate-900">
                  {dr >= 0 ? `+${dr}` : dr}
                </span>
                <button
                  type="button"
                  onClick={() => setDr((v) => v + 1)}
                  title="Shift PC layer down 1 row"
                  className="p-1.5 border border-slate-200 rounded-md hover:bg-slate-50 text-slate-700 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Col offset */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-600">ΔCol</span>
                <button
                  type="button"
                  onClick={() => setDc((v) => v - 1)}
                  title="Shift PC layer left 1 column"
                  className="p-1.5 border border-slate-200 rounded-md hover:bg-slate-50 text-slate-700 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-xs font-semibold tabular-nums w-9 text-center text-slate-900">
                  {dc >= 0 ? `+${dc}` : dc}
                </span>
                <button
                  type="button"
                  onClick={() => setDc((v) => v + 1)}
                  title="Shift PC layer right 1 column"
                  className="p-1.5 border border-slate-200 rounded-md hover:bg-slate-50 text-slate-700 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAutoAlign}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Auto-Align
              </button>
              <button
                type="button"
                onClick={() => {
                  setDr(0);
                  setDc(0);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={applying}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {applying ? 'Applying...' : 'Apply Alignment'}
          </button>
        </div>
      </div>
    </div>
  );
}
