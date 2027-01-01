import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Headphones,
  Upload,
  X,
} from 'lucide-react';
import {
  type ColorLayerPriority,
  type FloorPlan,
  type WorkstationEditRecord,
} from '../types/floorplan';
import {
  type HeadsetImportPreview,
  type ImportWorkbookOptions,
  buildHeadsetMergeUpdates,
  parseHeadsetMapFile,
} from '../utils/excelParser';

interface ImportModalProps {
  open: boolean;
  activeFloor: FloorPlan | null;
  onClose: () => void;
  onImportFloorFiles: (files: File[], options?: ImportWorkbookOptions) => Promise<void>;
  onBulkUpdateAssets: (file: File) => Promise<void>;
  onApplyHeadsetImport: (
    updates: Record<string, WorkstationEditRecord>,
    matchedCount: number,
    missingModelCount: number
  ) => Promise<void>;
}

export function ImportModal({
  open,
  activeFloor,
  onClose,
  onImportFloorFiles,
  onBulkUpdateAssets,
  onApplyHeadsetImport,
}: ImportModalProps) {
  const [tab, setTab] = useState<'workbook' | 'bulk' | 'headset'>('workbook');
  const [autoMergePaired, setAutoMergePaired] = useState(true);
  const [colorPriority, setColorPriority] = useState<ColorLayerPriority>('port');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [headsetPreview, setHeadsetPreview] = useState<HeadsetImportPreview | null>(null);
  const workbookInputRef = useRef<HTMLInputElement>(null);
  const bulkInputRef = useRef<HTMLInputElement>(null);
  const headsetInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setHeadsetPreview(null);
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const handleClose = () => {
    setHeadsetPreview(null);
    setError('');
    onClose();
  };

  const handleWorkbookFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setBusy(true);
    setError('');
    try {
      await onImportFloorFiles(files, { autoMergePaired, colorPriority });
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse uploaded file(s).');
    } finally {
      setBusy(false);
      if (workbookInputRef.current) workbookInputRef.current.value = '';
    }
  };

  const handleBulkFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      await onBulkUpdateAssets(file);
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse bulk asset file.');
    } finally {
      setBusy(false);
      if (bulkInputRef.current) bulkInputRef.current.value = '';
    }
  };

  const handleHeadsetFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeFloor) return;
    setBusy(true);
    setError('');
    setHeadsetPreview(null);
    try {
      const preview = await parseHeadsetMapFile(file, activeFloor);
      setHeadsetPreview(preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse headset map file.');
    } finally {
      setBusy(false);
      if (headsetInputRef.current) headsetInputRef.current.value = '';
    }
  };

  const handleCommitHeadsetImport = async () => {
    if (!headsetPreview || !activeFloor || headsetPreview.matched.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const updates = buildHeadsetMergeUpdates(headsetPreview, activeFloor);
      await onApplyHeadsetImport(
        updates,
        headsetPreview.matched.length,
        headsetPreview.missingModelCount
      );
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save headset updates.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]"
        onClick={handleClose}
      />

      <div
        role="dialog"
        aria-label="Import floor plans or assets"
        className="relative w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <h2 className="text-base font-semibold text-slate-900">Import Data</h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-4 shrink-0">
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/70 flex-wrap gap-0.5">
            <button
              type="button"
              onClick={() => {
                setTab('workbook');
                setError('');
                setHeadsetPreview(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'workbook' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Floor Workbook / CSVs
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('bulk');
                setError('');
                setHeadsetPreview(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'bulk' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Bulk Asset Update
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('headset');
                setError('');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'headset' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Headphones className="w-3.5 h-3.5" />
              Headset Map
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {tab === 'workbook' ? (
            <>
              <p className="text-sm text-slate-600 leading-relaxed">
                Upload a full <span className="font-mono text-xs">.xlsx</span> /{' '}
                <span className="font-mono text-xs">.xls</span> workbook or select paired{' '}
                <span className="font-mono text-xs">.csv</span> files. Sheets sharing a floor name
                are merged automatically, preserving aisles and merged zone headers.
              </p>

              <div className="bg-slate-50 border border-slate-200/80 rounded-lg px-3.5 py-2.5 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoMergePaired}
                    onChange={(e) => setAutoMergePaired(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span className="text-xs leading-snug text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Auto-merge matching PC &amp; Port sheets
                    </span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">
                      {autoMergePaired
                        ? 'Pairs sheets by floor prefix (e.g. pc/host/asset + port/jack/drop). Unmatched sheets import separately.'
                        : 'Imports every worksheet and CSV file as its own separate floor tab.'}
                    </span>
                  </span>
                </label>

                {autoMergePaired && (
                  <div className="flex items-center justify-between gap-2 pl-6 pt-1 border-t border-slate-200/70">
                    <span className="text-[11px] font-medium text-slate-600">
                      Fill color priority (when both sheets are colored)
                    </span>
                    <div className="inline-flex items-center p-0.5 bg-white border border-slate-200 rounded-md shrink-0">
                      <button
                        type="button"
                        onClick={() => setColorPriority('port')}
                        className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                          colorPriority === 'port'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Port sheet
                      </button>
                      <button
                        type="button"
                        onClick={() => setColorPriority('pc')}
                        className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                          colorPriority === 'pc'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        PC sheet
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => workbookInputRef.current?.click()}
                className="w-full py-9 px-4 border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 rounded-xl flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <FileSpreadsheet className="w-8 h-8 text-slate-400" />
                <span className="text-sm font-medium text-slate-800">
                  {busy ? 'Parsing workbook...' : 'Choose Excel workbook or CSV files'}
                </span>
                <span className="text-xs text-slate-500">
                  Supports multiple files · Preserves aisles, merged headers &amp; .xlsx cell colors
                </span>
              </button>

              <input
                ref={workbookInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                multiple
                className="hidden"
                onChange={handleWorkbookFiles}
              />
            </>
          ) : tab === 'bulk' ? (
            <>
              <p className="text-sm text-slate-600 leading-relaxed">
                Bulk-update hardware serial numbers, asset tags, headset models, port types, or
                custom colors on{' '}
                <strong className="text-slate-900">{activeFloor?.name || 'the current floor'}</strong>{' '}
                by uploading a CSV or Excel sheet containing{' '}
                <span className="font-mono text-xs">port_number</span> or{' '}
                <span className="font-mono text-xs">pc_name</span> plus optional columns such as{' '}
                <span className="font-mono text-xs">headset_serial</span>,{' '}
                <span className="font-mono text-xs">headset_model</span>,{' '}
                <span className="font-mono text-xs">station_type</span>,{' '}
                <span className="font-mono text-xs">custom_color</span>, etc.
              </p>

              <button
                type="button"
                disabled={busy || !activeFloor}
                onClick={() => bulkInputRef.current?.click()}
                className="w-full py-10 px-4 border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 rounded-xl flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-8 h-8 text-slate-400" />
                <span className="text-sm font-medium text-slate-800">
                  {busy ? 'Matching records...' : 'Choose asset inventory CSV or Excel'}
                </span>
                <span className="text-xs text-slate-500">
                  Matches by Port Number, PC Name, or row/col coordinates
                </span>
              </button>
              <input
                ref={bulkInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleBulkFile}
              />
            </>
          ) : !headsetPreview ? (
            <>
              <p className="text-sm text-slate-600 leading-relaxed">
                Merge headset serials and models onto{' '}
                <strong className="text-slate-900">{activeFloor?.name || 'the current floor'}</strong>{' '}
                without matching row/column coordinates. Existing PC names, station types, colors,
                and notes are preserved.
              </p>

              <div className="bg-slate-50 border border-slate-200/80 rounded-lg px-4 py-3 text-xs text-slate-700 space-y-1.5">
                <div className="font-semibold text-slate-900">Expected multi-line cell format</div>
                <div className="font-mono text-[11px] bg-white border border-slate-200 rounded-md px-3 py-2 leading-relaxed text-slate-800">
                  <div>
                    D-145 <span className="text-slate-400 font-sans ml-2">← Line 1: Port number</span>
                  </div>
                  <div>
                    00273528197{' '}
                    <span className="text-slate-400 font-sans ml-2">
                      ← Line 2: Headset serial (leading zeros preserved)
                    </span>
                  </div>
                  <div>
                    Engage{' '}
                    <span className="text-slate-400 font-sans ml-2">
                      ← Line 3 (optional): Headset model (e.g. NC, Engage, USB)
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  Blank lines and single-line headers/labels are skipped automatically. You&apos;ll
                  review matched, duplicate, and unmatched ports before saving.
                </p>
              </div>

              <button
                type="button"
                disabled={busy || !activeFloor}
                onClick={() => headsetInputRef.current?.click()}
                className="w-full py-9 px-4 border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 rounded-xl flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Headphones className="w-8 h-8 text-slate-400" />
                <span className="text-sm font-medium text-slate-800">
                  {busy ? 'Scanning cells...' : 'Choose headset map (.xlsx or .csv)'}
                </span>
                <span className="text-xs text-slate-500">
                  Matches by port number (case-insensitive) · Shows preview before saving
                </span>
              </button>
              <input
                ref={headsetInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleHeadsetFile}
              />
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Headset Import Preview — {activeFloor?.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono">
                    {headsetPreview.fileName} · {headsetPreview.sheetName}
                    {headsetPreview.mode === 'tabular' ? ' (tabular)' : ''}
                  </p>
                </div>
                {headsetPreview.skippedSingleLine > 0 && (
                  <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                    {headsetPreview.skippedSingleLine} label
                    {headsetPreview.skippedSingleLine === 1 ? '' : 's'} skipped
                  </span>
                )}
              </div>

              {/* Preview Summary Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-emerald-50 border border-emerald-200/80 rounded-lg px-3 py-2">
                  <div className="text-[11px] font-medium text-emerald-700">Matched Ports</div>
                  <div className="text-lg font-bold text-emerald-900 tabular-nums leading-tight">
                    {headsetPreview.matched.length}
                  </div>
                </div>
                <div className="bg-amber-50 border border-amber-200/80 rounded-lg px-3 py-2">
                  <div className="text-[11px] font-medium text-amber-700">Missing Model</div>
                  <div className="text-lg font-bold text-amber-900 tabular-nums leading-tight">
                    {headsetPreview.missingModelCount}
                  </div>
                </div>
                <div className="bg-orange-50 border border-orange-200/80 rounded-lg px-3 py-2">
                  <div className="text-[11px] font-medium text-orange-700">Duplicate Ports</div>
                  <div className="text-lg font-bold text-orange-900 tabular-nums leading-tight">
                    {headsetPreview.duplicates.length}
                  </div>
                </div>
                <div className="bg-rose-50 border border-rose-200/80 rounded-lg px-3 py-2">
                  <div className="text-[11px] font-medium text-rose-700">Unmatched Ports</div>
                  <div className="text-lg font-bold text-rose-900 tabular-nums leading-tight">
                    {headsetPreview.unmatched.length}
                  </div>
                </div>
              </div>

              {headsetPreview.matched.length > 0 && (
                <div className="flex items-start gap-2 text-xs text-emerald-800 bg-emerald-50/60 border border-emerald-200/70 rounded-lg px-3 py-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Ready to merge headset serials &amp; models into{' '}
                    <strong>{headsetPreview.matched.length}</strong> workstation
                    {headsetPreview.matched.length === 1 ? '' : 's'}. Existing PC names, station
                    types, colors, and notes will not be overwritten.
                  </span>
                </div>
              )}

              {/* Flagged numeric serial-like values stripped from headsetModel */}
              {headsetPreview.flaggedSerialModels.length > 0 && (
                <div className="border border-amber-200 rounded-lg overflow-hidden">
                  <div className="px-3 py-1.5 bg-amber-50 border-b border-amber-200 flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    Ignored numeric serial-like model values (
                    {headsetPreview.flaggedSerialModels.length})
                  </div>
                  <p className="px-3 py-1.5 text-[11px] text-amber-800 bg-amber-50/40 border-b border-amber-100">
                    These line-3 values are 8+ digits only and were skipped so they don&apos;t get
                    saved as a headset model option.
                  </p>
                  <div className="max-h-28 overflow-y-auto divide-y divide-amber-100 bg-white">
                    {headsetPreview.flaggedSerialModels.map((item, idx) => (
                      <div
                        key={`${item.portNumber}-${item.cellRef}-${idx}`}
                        className="px-3 py-1.5 text-[11px] flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-semibold text-slate-900 shrink-0">
                            {item.portNumber}
                          </span>
                          <span className="font-mono text-amber-800 truncate">
                            {item.suspiciousValue}
                          </span>
                        </div>
                        <span className="font-mono text-slate-400 shrink-0">{item.cellRef}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Duplicate Ports Review List */}
              {headsetPreview.duplicates.length > 0 && (
                <div className="border border-orange-200 rounded-lg overflow-hidden">
                  <div className="px-3 py-1.5 bg-orange-50 border-b border-orange-200 flex items-center gap-1.5 text-xs font-semibold text-orange-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                    Duplicate ports on sheet ({headsetPreview.duplicates.length}) — latest entry used
                  </div>
                  <div className="max-h-28 overflow-y-auto divide-y divide-orange-100 bg-white">
                    {headsetPreview.duplicates.map((dup) => (
                      <div
                        key={dup.portNumber}
                        className="px-3 py-1.5 text-[11px] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-slate-900">
                            {dup.portNumber}
                          </span>
                          <span className="text-orange-700 ml-1.5">×{dup.count}</span>
                          <span className="text-slate-400 ml-1.5 font-mono">
                            ({dup.cellRefs.join(', ')})
                          </span>
                        </div>
                        <span className="font-mono text-slate-600 truncate max-w-[200px]">
                          {dup.serials.join(' → ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Unmatched Ports Review List */}
              {headsetPreview.unmatched.length > 0 && (
                <div className="border border-rose-200 rounded-lg overflow-hidden">
                  <div className="px-3 py-1.5 bg-rose-50 border-b border-rose-200 flex items-center gap-1.5 text-xs font-semibold text-rose-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    Unmatched ports not found on {activeFloor?.name} (
                    {headsetPreview.unmatched.length})
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-rose-100 bg-white">
                    {headsetPreview.unmatched.map((item, idx) => (
                      <div
                        key={`${item.portNumber}-${item.cellRef}-${idx}`}
                        className="px-3 py-1.5 text-[11px] flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-semibold text-slate-900 shrink-0">
                            {item.portNumber}
                          </span>
                          <span className="font-mono text-slate-600 truncate">
                            {item.headsetSerial}
                          </span>
                          {item.headsetModel && (
                            <span className="text-slate-500 truncate">({item.headsetModel})</span>
                          )}
                        </div>
                        <span className="font-mono text-slate-400 shrink-0">{item.cellRef}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Commit / Reset buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setHeadsetPreview(null);
                    setError('');
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  Cancel / Choose Another File
                </button>
                <button
                  type="button"
                  disabled={busy || headsetPreview.matched.length === 0}
                  onClick={handleCommitHeadsetImport}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Headphones className="w-3.5 h-3.5" />
                  {busy
                    ? 'Saving...'
                    : `Apply ${headsetPreview.matched.length} Headset Update${headsetPreview.matched.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
