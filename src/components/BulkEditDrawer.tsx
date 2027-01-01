import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckSquare,
  Headphones,
  Layers,
  MapPin,
  Palette,
  RotateCcw,
  Settings2,
  ShieldCheck,
  StickyNote,
  X,
} from 'lucide-react';
import {
  PRESET_CELL_COLORS,
  STATION_TYPES,
  VALIDATION_LIMITS,
  type BulkCellPatch,
  type BulkEditableField,
  type StationType,
  clampString,
  getContrastTextColor,
  getStationTypeLabel,
  normalizeHexColor,
} from '../types/floorplan';

export interface AffectedFloorSummary {
  floorId: string;
  floorName: string;
  count: number;
}

interface BulkEditDrawerProps {
  open: boolean;
  totalCount: number;
  affectedFloors: AffectedFloorSummary[];
  zones: string[];
  headsetModels: string[];
  onClose: () => void;
  onApply: (patch: BulkCellPatch, enabledFields: BulkEditableField[]) => Promise<void>;
  onOpenManageModels?: () => void;
}

export function BulkEditDrawer({
  open,
  totalCount,
  affectedFloors,
  zones,
  headsetModels,
  onClose,
  onApply,
  onOpenManageModels,
}: BulkEditDrawerProps) {
  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [saving, setSaving] = useState(false);

  // Field enable toggles (only explicitly enabled fields are patched!)
  const [enableStationType, setEnableStationType] = useState(false);
  const [enableCustomColor, setEnableCustomColor] = useState(false);
  const [enableZone, setEnableZone] = useState(false);
  const [enableHeadsetModel, setEnableHeadsetModel] = useState(false);
  const [enableNotes, setEnableNotes] = useState(false);

  // Field values
  const [stationType, setStationType] = useState<StationType>('agent');
  const [customColor, setCustomColor] = useState<string>('#2563EB');
  const [clearColor, setClearColor] = useState(false);
  const [zone, setZone] = useState('');
  const [clearZone, setClearZone] = useState(false);
  const [headsetModel, setHeadsetModel] = useState('');
  const [clearModel, setClearModel] = useState(false);
  const [notes, setNotes] = useState('');
  const [clearNotes, setClearNotes] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep('edit');
    setSaving(false);
    setEnableStationType(false);
    setEnableCustomColor(false);
    setEnableZone(false);
    setEnableHeadsetModel(false);
    setEnableNotes(false);
    setStationType('agent');
    setCustomColor('#2563EB');
    setClearColor(false);
    setZone('');
    setClearZone(false);
    setHeadsetModel('');
    setClearModel(false);
    setNotes('');
    setClearNotes(false);
  }, [open]);

  if (!open) return null;

  const enabledFields: BulkEditableField[] = [];
  if (enableStationType) enabledFields.push('stationType');
  if (enableCustomColor) enabledFields.push('customColor');
  if (enableZone) enabledFields.push('zone');
  if (enableHeadsetModel) enabledFields.push('headsetModel');
  if (enableNotes) enabledFields.push('notes');

  const activeHex = normalizeHexColor(customColor) || '#2563EB';

  const buildPatch = (): BulkCellPatch => {
    const patch: BulkCellPatch = {};
    if (enableStationType) {
      patch.stationType = stationType;
    }
    if (enableCustomColor) {
      patch.customColor = clearColor ? null : activeHex;
    }
    if (enableZone) {
      const trimmed = clampString(zone, VALIDATION_LIMITS.zoneMaxLength);
      patch.zone = clearZone || !trimmed ? null : trimmed;
    }
    if (enableHeadsetModel) {
      const trimmed = clampString(headsetModel, VALIDATION_LIMITS.headsetModelMaxLength);
      patch.headsetModel = clearModel || !trimmed ? null : trimmed;
    }
    if (enableNotes) {
      const trimmed = clampString(notes, VALIDATION_LIMITS.notesMaxLength);
      patch.notes = clearNotes || !trimmed ? null : trimmed;
    }
    return patch;
  };

  const handleReview = (e: React.FormEvent) => {
    e.preventDefault();
    if (enabledFields.length === 0 || totalCount === 0) return;
    setStep('confirm');
  };

  const handleConfirmApply = async () => {
    if (enabledFields.length === 0 || totalCount === 0) return;
    setSaving(true);
    try {
      await onApply(buildPatch(), enabledFields);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const patchPreviewRows: { label: string; value: string; isClear?: boolean; swatch?: string }[] = [];
  if (enableStationType) {
    patchPreviewRows.push({ label: 'Station Type', value: getStationTypeLabel(stationType) });
  }
  if (enableCustomColor) {
    patchPreviewRows.push(
      clearColor
        ? { label: 'Custom Color', value: 'Clear (revert to status color)', isClear: true }
        : { label: 'Custom Color', value: activeHex, swatch: activeHex }
    );
  }
  if (enableZone) {
    const trimmed = clampString(zone, VALIDATION_LIMITS.zoneMaxLength);
    patchPreviewRows.push(
      clearZone || !trimmed
        ? { label: 'Zone / Room', value: 'Clear zone', isClear: true }
        : { label: 'Zone / Room', value: trimmed }
    );
  }
  if (enableHeadsetModel) {
    const trimmed = clampString(headsetModel, VALIDATION_LIMITS.headsetModelMaxLength);
    patchPreviewRows.push(
      clearModel || !trimmed
        ? { label: 'Headset Model', value: 'Clear model', isClear: true }
        : { label: 'Headset Model', value: trimmed }
    );
  }
  if (enableNotes) {
    const trimmed = clampString(notes, VALIDATION_LIMITS.notesMaxLength);
    patchPreviewRows.push(
      clearNotes || !trimmed
        ? { label: 'Notes', value: 'Clear notes', isClear: true }
        : { label: 'Notes', value: trimmed }
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-slate-900/25 backdrop-blur-[1px]"
        onClick={saving ? undefined : onClose}
      />

      <aside
        role="dialog"
        aria-label="Bulk edit selected stations"
        className="relative w-full max-w-md bg-white border-l border-slate-200 shadow-2xl h-full flex flex-col"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-700">
              <CheckSquare className="w-3.5 h-3.5" />
              <span>
                {step === 'edit' ? 'Bulk Edit' : 'Confirm Bulk Update'}
              </span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900 mt-0.5 tabular-nums">
              {totalCount} selected station{totalCount === 1 ? '' : 's'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {affectedFloors.map((f) => `${f.floorName}: ${f.count}`).join(' · ')}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close bulk edit drawer"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {step === 'edit' ? (
          <form onSubmit={handleReview} className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
            {/* Partial update safety note */}
            <div className="flex items-start gap-2.5 bg-emerald-50/70 border border-emerald-200/80 rounded-lg px-3.5 py-2.5 text-xs text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong>Partial update only:</strong> Check the fields you want to change. Unchecked
                fields, <strong>PC Name</strong>, <strong>Port Number</strong>, and{' '}
                <strong>Headset Serial</strong> are never modified.
              </span>
            </div>

            {/* 1. Station Type */}
            <section
              className={`border rounded-xl p-3.5 transition-colors ${
                enableStationType
                  ? 'border-indigo-300 bg-indigo-50/30'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enableStationType}
                  onChange={(e) => setEnableStationType(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <Layers className="w-3.5 h-3.5 text-slate-500" />
                <span className="text-xs font-semibold text-slate-900">Station Type</span>
              </label>

              {enableStationType && (
                <div className="mt-3 pl-6">
                  <select
                    aria-label="Bulk station type"
                    value={stationType}
                    onChange={(e) => setStationType(e.target.value as StationType)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 cursor-pointer"
                  >
                    {STATION_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </section>

            {/* 2. Custom Color */}
            <section
              className={`border rounded-xl p-3.5 transition-colors ${
                enableCustomColor
                  ? 'border-indigo-300 bg-indigo-50/30'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enableCustomColor}
                  onChange={(e) => setEnableCustomColor(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <Palette className="w-3.5 h-3.5 text-slate-500" />
                <span className="text-xs font-semibold text-slate-900">Custom Color</span>
              </label>

              {enableCustomColor && (
                <div className="mt-3 pl-6 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {PRESET_CELL_COLORS.map((swatch) => {
                      const isSelected = !clearColor && activeHex === swatch.hex;
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          title={`${swatch.label} (${swatch.hex})`}
                          onClick={() => {
                            setClearColor(false);
                            setCustomColor(swatch.hex);
                          }}
                          style={{ backgroundColor: swatch.hex }}
                          className={`w-7 h-7 rounded-md border flex items-center justify-center transition-transform cursor-pointer ${
                            isSelected
                              ? 'border-slate-900 ring-2 ring-slate-900/20 scale-105'
                              : 'border-slate-300/80 hover:scale-105'
                          }`}
                        >
                          {isSelected && (
                            <Check
                              className="w-3.5 h-3.5 stroke-[2.8]"
                              style={{ color: getContrastTextColor(swatch.hex) }}
                            />
                          )}
                        </button>
                      );
                    })}

                    <label className="inline-flex items-center gap-1.5 px-2 py-1 border border-slate-200 rounded-md bg-white cursor-pointer text-xs text-slate-600">
                      <input
                        type="color"
                        aria-label="Bulk custom hex color"
                        value={activeHex}
                        onChange={(e) => {
                          setClearColor(false);
                          setCustomColor(e.target.value.toUpperCase());
                        }}
                        className="w-5 h-5 p-0 border-0 rounded cursor-pointer bg-transparent"
                      />
                      <span className="font-mono text-[11px] tabular-nums">{activeHex}</span>
                    </label>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={clearColor}
                      onChange={(e) => setClearColor(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <RotateCcw className="w-3 h-3 text-slate-400" />
                    Clear custom color (revert to status color)
                  </label>
                </div>
              )}
            </section>

            {/* 3. Zone / Room */}
            <section
              className={`border rounded-xl p-3.5 transition-colors ${
                enableZone ? 'border-indigo-300 bg-indigo-50/30' : 'border-slate-200 bg-white'
              }`}
            >
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enableZone}
                  onChange={(e) => setEnableZone(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <MapPin className="w-3.5 h-3.5 text-slate-500" />
                <span className="text-xs font-semibold text-slate-900">Zone / Room</span>
              </label>

              {enableZone && (
                <div className="mt-3 pl-6 space-y-2">
                  <input
                    type="text"
                    list="bulk-zone-suggestions"
                    disabled={clearZone}
                    value={zone}
                    onChange={(e) =>
                      setZone(e.target.value.slice(0, VALIDATION_LIMITS.zoneMaxLength))
                    }
                    placeholder="e.g. Sunstone, Boardroom, Training Room"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-indigo-500 disabled:opacity-50"
                  />
                  <datalist id="bulk-zone-suggestions">
                    {zones.map((z) => (
                      <option key={z} value={z} />
                    ))}
                  </datalist>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={clearZone}
                      onChange={(e) => setClearZone(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    Clear zone on selected stations
                  </label>
                </div>
              )}
            </section>

            {/* 4. Headset Model */}
            <section
              className={`border rounded-xl p-3.5 transition-colors ${
                enableHeadsetModel
                  ? 'border-indigo-300 bg-indigo-50/30'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableHeadsetModel}
                    onChange={(e) => setEnableHeadsetModel(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <Headphones className="w-3.5 h-3.5 text-slate-500" />
                  <span className="text-xs font-semibold text-slate-900">Headset Model</span>
                </label>
                {onOpenManageModels && (
                  <button
                    type="button"
                    onClick={onOpenManageModels}
                    className="inline-flex items-center gap-1 text-[10.5px] font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer shrink-0"
                  >
                    <Settings2 className="w-3 h-3" />
                    Manage Models
                  </button>
                )}
              </div>

              {enableHeadsetModel && (
                <div className="mt-3 pl-6 space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {headsetModels.map((m) => {
                      const active =
                        !clearModel && headsetModel.trim().toLowerCase() === m.toLowerCase();
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setClearModel(false);
                            setHeadsetModel(m);
                          }}
                          className={`px-2 py-0.5 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          {m}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    disabled={clearModel}
                    value={headsetModel}
                    onChange={(e) =>
                      setHeadsetModel(
                        e.target.value.slice(0, VALIDATION_LIMITS.headsetModelMaxLength)
                      )
                    }
                    placeholder="Custom model (e.g. NC, Engage, USB)"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-indigo-500 disabled:opacity-50"
                  />
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={clearModel}
                      onChange={(e) => setClearModel(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    Clear headset model (leaves serial untouched)
                  </label>
                </div>
              )}
            </section>

            {/* 5. Notes */}
            <section
              className={`border rounded-xl p-3.5 transition-colors ${
                enableNotes ? 'border-indigo-300 bg-indigo-50/30' : 'border-slate-200 bg-white'
              }`}
            >
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enableNotes}
                  onChange={(e) => setEnableNotes(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <StickyNote className="w-3.5 h-3.5 text-slate-500" />
                <span className="text-xs font-semibold text-slate-900">Notes</span>
              </label>

              {enableNotes && (
                <div className="mt-3 pl-6 space-y-2">
                  <textarea
                    rows={2}
                    disabled={clearNotes}
                    value={notes}
                    onChange={(e) =>
                      setNotes(e.target.value.slice(0, VALIDATION_LIMITS.notesMaxLength))
                    }
                    placeholder="Maintenance note or shared label..."
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-indigo-500 resize-none disabled:opacity-50"
                  />
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={clearNotes}
                      onChange={(e) => setClearNotes(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    Clear notes on selected stations
                  </label>
                </div>
              )}
            </section>

            {/* Footer */}
            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={enabledFields.length === 0 || totalCount === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
              >
                Review Changes ({enabledFields.length})
              </button>
            </div>
          </form>
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  Confirm update to {totalCount} station{totalCount === 1 ? '' : 's'} across{' '}
                  {affectedFloors.length} floor{affectedFloors.length === 1 ? '' : 's'}
                </div>
                <p className="text-amber-800/90 mt-0.5">
                  This runs one atomic Firestore batch per affected floor. You can undo the change
                  immediately from the confirmation toast.
                </p>
              </div>
            </div>

            {/* Affected Floors */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Affected Floors
              </h3>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {affectedFloors.map((floor) => (
                  <div
                    key={floor.floorId}
                    className="px-3.5 py-2 flex items-center justify-between text-xs"
                  >
                    <span className="font-medium text-slate-900">{floor.floorName}</span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {floor.count} station{floor.count === 1 ? '' : 's'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Fields to be updated */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Fields to Patch ({patchPreviewRows.length})
              </h3>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {patchPreviewRows.map((row) => (
                  <div
                    key={row.label}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="font-medium text-slate-600 shrink-0">{row.label}</span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-right truncate max-w-[220px]">
                      {row.swatch && (
                        <span
                          className="w-3.5 h-3.5 rounded border border-slate-300 shrink-0"
                          style={{ backgroundColor: row.swatch }}
                        />
                      )}
                      <span className={row.isClear ? 'text-rose-700 font-sans' : 'text-slate-900 font-semibold'}>
                        {row.value}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Explicitly protected fields */}
            <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-3.5 py-2.5">
              <span className="font-semibold text-slate-700">Unchanged &amp; protected:</span> PC
              Name, Port Number, Headset Serial, CPU/Monitor/Mouse/Keyboard serials &amp; tags, and
              any unchecked fields above.
            </div>

            <div className="pt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep('edit')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmApply}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                {saving
                  ? 'Applying...'
                  : `Apply to ${totalCount} Station${totalCount === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
