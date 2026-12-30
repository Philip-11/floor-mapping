import { useRef, useState } from 'react';
import { FileSpreadsheet, Upload, X } from 'lucide-react';
import { type ColorLayerPriority, type FloorPlan } from '../types/floorplan';
import { type ImportWorkbookOptions } from '../utils/excelParser';

interface ImportModalProps {
  open: boolean;
  activeFloor: FloorPlan | null;
  onClose: () => void;
  onImportFloorFiles: (files: File[], options?: ImportWorkbookOptions) => Promise<void>;
  onBulkUpdateAssets: (file: File) => Promise<void>;
}

export function ImportModal({
  open,
  activeFloor,
  onClose,
  onImportFloorFiles,
  onBulkUpdateAssets,
}: ImportModalProps) {
  const [tab, setTab] = useState<'workbook' | 'bulk'>('workbook');
  const [autoMergePaired, setAutoMergePaired] = useState(true);
  const [colorPriority, setColorPriority] = useState<ColorLayerPriority>('port');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const workbookInputRef = useRef<HTMLInputElement>(null);
  const bulkInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleWorkbookFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setBusy(true);
    setError('');
    try {
      await onImportFloorFiles(files, { autoMergePaired, colorPriority });
      onClose();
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
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse bulk asset file.');
    } finally {
      setBusy(false);
      if (bulkInputRef.current) bulkInputRef.current.value = '';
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
        aria-label="Import floor plans or assets"
        className="relative w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Import Data</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/70">
            <button
              type="button"
              onClick={() => {
                setTab('workbook');
                setError('');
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
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'bulk' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Bulk Asset Update
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {tab === 'workbook' ? (
            <>
              <p className="text-sm text-slate-600 leading-relaxed">
                Upload a full <span className="font-mono text-xs">.xlsx</span> / <span className="font-mono text-xs">.xls</span> workbook or select paired <span className="font-mono text-xs">.csv</span> files. Sheets sharing a floor name are merged automatically, preserving aisles and merged zone headers.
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
          ) : (
            <>
              <p className="text-sm text-slate-600 leading-relaxed">
                Bulk-update hardware serial numbers, asset tags, port types, or custom colors on{' '}
                <strong className="text-slate-900">{activeFloor?.name || 'the current floor'}</strong>{' '}
                by uploading a CSV or Excel sheet containing{' '}
                <span className="font-mono text-xs">port_number</span> or{' '}
                <span className="font-mono text-xs">pc_name</span> plus optional columns such as{' '}
                <span className="font-mono text-xs">station_type</span>,{' '}
                <span className="font-mono text-xs">custom_color</span>,{' '}
                <span className="font-mono text-xs">cpu_serial</span>,{' '}
                <span className="font-mono text-xs">monitor1_tag</span>, etc.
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
