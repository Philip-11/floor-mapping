import { useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Eraser,
  Network,
  Palette,
  Printer,
  RotateCcw,
  Save,
  Settings2,
  Tv,
  X,
} from 'lucide-react';
import {
  ASSET_FIELDS,
  PRESET_CELL_COLORS,
  STATION_TYPES,
  type AssetFieldKey,
  type AssetRecord,
  type FloorCell,
  type StationType,
  type WorkstationEditRecord,
  clampString,
  computeWorkstationStatus,
  countFilledAssets,
  createEmptyAssets,
  getContrastTextColor,
  getStationTypeLabel,
  isWorkstationStationType,
  normalizeHexColor,
  normalizeStationType,
  VALIDATION_LIMITS,
} from '../types/floorplan';
import { cloneAssets } from '../utils/excelParser';

interface WorkstationDrawerProps {
  open: boolean;
  floorName: string;
  row: number;
  col: number;
  cell: FloorCell | null;
  zones: string[];
  headsetModels: string[];
  onClose: () => void;
  onSave: (edit: WorkstationEditRecord) => Promise<void>;
  onOpenManageModels?: () => void;
}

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

function getStationTypeAccent(type: StationType): {
  text: string;
  swatch: string;
  Icon: typeof Printer | null;
} {
  switch (type) {
    case 'printer':
      return { text: 'text-sky-700', swatch: 'bg-sky-500', Icon: Printer };
    case 'boardroom':
      return { text: 'text-violet-700', swatch: 'bg-violet-500', Icon: Tv };
    case 'network':
      return { text: 'text-cyan-700', swatch: 'bg-cyan-500', Icon: Network };
    case 'other':
      return { text: 'text-indigo-700', swatch: 'bg-indigo-500', Icon: Bookmark };
    default:
      return { text: 'text-slate-600', swatch: 'bg-slate-300', Icon: null };
  }
}

export function WorkstationDrawer({
  open,
  floorName,
  row,
  col,
  cell,
  zones,
  headsetModels,
  onClose,
  onSave,
  onOpenManageModels,
}: WorkstationDrawerProps) {
  const [portNumber, setPortNumber] = useState('');
  const [pcName, setPcName] = useState('');
  const [stationType, setStationType] = useState<StationType>('agent');
  const [customColor, setCustomColor] = useState<string>('');
  const [headsetModel, setHeadsetModel] = useState('');
  const [zone, setZone] = useState('');
  const [notes, setNotes] = useState('');
  const [assets, setAssets] = useState<AssetRecord>(createEmptyAssets());
  const [showOptionalHardware, setShowOptionalHardware] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initialType: StationType = normalizeStationType(cell?.stationType);
    setPortNumber(cell?.portNumber || '');
    setPcName(cell?.pcName || '');
    setStationType(initialType);
    setCustomColor(normalizeHexColor(cell?.customColor) || '');
    setHeadsetModel(cell?.headsetModel || '');
    setZone(cell?.zone || '');
    setNotes(cell?.notes || '');
    setAssets(cell?.assets ? cloneAssets(cell.assets) : createEmptyAssets());
    setShowOptionalHardware(isWorkstationStationType(initialType));
  }, [open, cell, row, col]);

  if (!open) return null;

  const isWorkstation = isWorkstationStationType(stationType);
  const filledCount = countFilledAssets(assets);
  const liveStatus = computeWorkstationStatus(portNumber, pcName, assets);

  const statusMeta =
    liveStatus === 'complete'
      ? {
          label: 'Complete',
          className: 'text-emerald-700',
          dot: 'bg-emerald-500',
        }
      : liveStatus === 'missing'
        ? {
            label: 'Missing peripherals',
            className: 'text-amber-700',
            dot: 'bg-amber-400',
          }
        : {
            label: 'Vacant',
            className: 'text-slate-600',
            dot: 'bg-slate-300',
          };

  const typeAccent = getStationTypeAccent(stationType);
  const TypeIcon = typeAccent.Icon;

  const handleStationTypeChange = (nextType: StationType) => {
    setStationType(nextType);
    setShowOptionalHardware(isWorkstationStationType(nextType));
  };

  const updateAsset = (key: AssetFieldKey, field: 'serial' | 'tag', value: string) => {
    setAssets((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        [field]: value.slice(0, VALIDATION_LIMITS.assetFieldMaxLength),
      },
    }));
  };

  const handleClearAssets = () => {
    setAssets(createEmptyAssets());
    setHeadsetModel('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const validColor = normalizeHexColor(customColor);
    const trimmedModel = clampString(headsetModel, VALIDATION_LIMITS.headsetModelMaxLength);
    try {
      await onSave({
        row,
        col,
        portNumber: clampString(portNumber, VALIDATION_LIMITS.portNumberMaxLength),
        pcName: clampString(pcName, VALIDATION_LIMITS.pcNameMaxLength),
        stationType,
        ...(validColor ? { customColor: validColor } : {}),
        ...(trimmedModel ? { headsetModel: trimmedModel } : {}),
        zone: clampString(zone, VALIDATION_LIMITS.zoneMaxLength),
        notes: clampString(notes, VALIDATION_LIMITS.notesMaxLength),
        assets: cloneAssets(assets),
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setSaving(false);
    }
  };

  const activeHex = normalizeHexColor(customColor);

  const renderHeadsetModelControls = (idPrefix: string) => (
    <div className="pl-6 pt-1 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={`${idPrefix}-headset-model`}
          className="block text-[11px] text-slate-500"
        >
          Headset Model
        </label>
        <div className="flex items-center gap-2.5">
          {onOpenManageModels && (
            <button
              type="button"
              onClick={onOpenManageModels}
              className="inline-flex items-center gap-1 text-[10.5px] font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
            >
              <Settings2 className="w-3 h-3" />
              Manage Models
            </button>
          )}
          {headsetModel && (
            <button
              type="button"
              onClick={() => setHeadsetModel('')}
              className="text-[10.5px] text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {headsetModels.map((model) => {
          const active = headsetModel.trim().toLowerCase() === model.toLowerCase();
          return (
            <button
              key={model}
              type="button"
              onClick={() => setHeadsetModel(active ? '' : model)}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {model}
            </button>
          );
        })}
      </div>
      <input
        id={`${idPrefix}-headset-model`}
        type="text"
        list="headset-model-suggestions"
        value={headsetModel}
        onChange={(e) =>
          setHeadsetModel(e.target.value.slice(0, VALIDATION_LIMITS.headsetModelMaxLength))
        }
        placeholder="Custom model (e.g. NC, Engage, USB)"
        className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500"
      />
      <datalist id="headset-model-suggestions">
        {headsetModels.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Subtle backdrop */}
      <div
        className="absolute inset-0 bg-slate-900/20 backdrop-blur-[1px]"
        onClick={onClose}
      />

      {/* Slide-over panel */}
      <aside
        role="dialog"
        aria-label="Edit station details"
        className="relative w-full max-w-md bg-white border-l border-slate-200 shadow-2xl h-full flex flex-col"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 flex items-center gap-2 font-mono tabular-nums">
              <span>{floorName}</span>
              <span aria-hidden="true">·</span>
              <span>
                {colToLetters(col)}
                {row + 1}
              </span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900 truncate mt-0.5 font-mono">
              {portNumber || pcName || getStationTypeLabel(stationType)}
            </h2>
            <div className="mt-1 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs">
              {isWorkstation ? (
                <>
                  <span className="font-medium text-slate-700">
                    {getStationTypeLabel(stationType)}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-[2px] ${statusMeta.dot}`} />
                    <span className={`font-medium ${statusMeta.className}`}>{statusMeta.label}</span>
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-slate-500 tabular-nums">{filledCount} of 6 assets</span>
                </>
              ) : (
                <>
                  {TypeIcon ? (
                    <TypeIcon className={`w-3.5 h-3.5 shrink-0 ${typeAccent.text}`} />
                  ) : (
                    <span className={`w-2 h-2 rounded-[2px] ${typeAccent.swatch}`} />
                  )}
                  <span className={`font-medium ${typeAccent.text}`}>
                    {getStationTypeLabel(stationType)}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-slate-500">Excluded from workstation count</span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Identity & Port Type */}
          <section className="space-y-3.5">
            <h3 className="text-xs font-semibold text-slate-500 tracking-wide">
              Port identity &amp; purpose
            </h3>

            <div>
              <label
                htmlFor="station-type-select"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Port Type / Purpose
              </label>
              <select
                id="station-type-select"
                value={stationType}
                onChange={(e) => handleStationTypeChange(e.target.value as StationType)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 cursor-pointer"
              >
                {STATION_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              {!isWorkstation && (
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Excluded from Total Workstations, Agents, Support, Complete, Missing, and Vacant counters.
                </p>
              )}
            </div>

            <div className={isWorkstation ? 'grid grid-cols-2 gap-3' : 'space-y-3'}>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Port Number
                </label>
                <input
                  type="text"
                  value={portNumber}
                  onChange={(e) =>
                    setPortNumber(e.target.value.slice(0, VALIDATION_LIMITS.portNumberMaxLength))
                  }
                  placeholder="e.g. D-533"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                />
              </div>

              {isWorkstation && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PC Name
                  </label>
                  <input
                    type="text"
                    value={pcName}
                    onChange={(e) =>
                      setPcName(e.target.value.slice(0, VALIDATION_LIMITS.pcNameMaxLength))
                    }
                    placeholder="e.g. PH485P-PCX-NJ6E"
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Zone / Room
              </label>
              <input
                type="text"
                list="zone-suggestions"
                value={zone}
                onChange={(e) => setZone(e.target.value.slice(0, VALIDATION_LIMITS.zoneMaxLength))}
                placeholder="e.g. Boardroom, Sunstone, IT AREA"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
              />
              <datalist id="zone-suggestions">
                {zones.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {isWorkstation ? 'Notes' : 'Purpose Label / Notes'}
              </label>
              <textarea
                rows={isWorkstation ? 2 : 3}
                value={notes}
                onChange={(e) => setNotes(e.target.value.slice(0, VALIDATION_LIMITS.notesMaxLength))}
                placeholder={
                  isWorkstation
                    ? 'Optional maintenance note, charger issue, or seat assignment...'
                    : 'e.g. Lobby Printer, Boardroom A Display, Wi-Fi AP Drop...'
                }
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 resize-none"
              />
            </div>
          </section>

          <hr className="border-slate-100" />

          {/* Custom Cell Color Picker */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-500 tracking-wide inline-flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-slate-400" />
                Custom cell color
              </h3>
              {activeHex && (
                <button
                  type="button"
                  onClick={() => setCustomColor('')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset to Status Color
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {PRESET_CELL_COLORS.map((swatch) => {
                const isSelected = activeHex === swatch.hex;
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    title={`${swatch.label} (${swatch.hex})`}
                    aria-label={`Set cell color to ${swatch.label}`}
                    onClick={() => setCustomColor(swatch.hex)}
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

              <label
                title="Pick any custom color"
                className="relative inline-flex items-center gap-2 px-2 py-1 border border-slate-200 rounded-md bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs text-slate-600"
              >
                <input
                  type="color"
                  aria-label="Custom hex color picker"
                  value={activeHex || '#2563EB'}
                  onChange={(e) => setCustomColor(e.target.value.toUpperCase())}
                  className="w-5 h-5 p-0 border-0 rounded cursor-pointer bg-transparent"
                />
                <span className="font-mono text-[11px] tabular-nums">
                  {activeHex || 'Custom'}
                </span>
              </label>
            </div>
            <p className="text-[11px] text-slate-500">
              {activeHex
                ? 'Custom background applied. Status dot and tooltip still indicate Complete, Missing, or Vacant.'
                : 'Using default status color on the floor grid and Excel export.'}
            </p>
          </section>

          <hr className="border-slate-100" />

          {/* Optional PC & 6 Asset slots (collapsible when non-workstation) */}
          {!isWorkstation ? (
            <section className="space-y-4">
              <button
                type="button"
                onClick={() => setShowOptionalHardware((v) => !v)}
                className="w-full flex items-center justify-between text-left py-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  {showOptionalHardware ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  {showOptionalHardware
                    ? 'Hide optional PC & peripheral fields'
                    : 'Show optional PC & peripheral fields'}
                </span>
                {(pcName || filledCount > 0) && (
                  <span className="text-[11px] font-normal text-slate-500 tabular-nums">
                    {pcName ? 'PC set' : ''}
                    {pcName && filledCount > 0 ? ' · ' : ''}
                    {filledCount > 0 ? `${filledCount}/6 assets` : ''}
                  </span>
                )}
              </button>

              {showOptionalHardware && (
                <div className="space-y-4 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      PC / Device Hostname (optional)
                    </label>
                    <input
                      type="text"
                      value={pcName}
                      onChange={(e) =>
                        setPcName(e.target.value.slice(0, VALIDATION_LIMITS.pcNameMaxLength))
                      }
                      placeholder="e.g. PH485P-PRT-01"
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-500 tracking-wide">
                      Optional hardware &amp; peripherals
                    </h3>
                    <button
                      type="button"
                      onClick={handleClearAssets}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      Clear all
                    </button>
                  </div>

                  <div className="space-y-3">
                    {ASSET_FIELDS.map((field) => {
                      const item = assets[field.key];
                      const isFilled = item.serial.trim().length > 0 || item.tag.trim().length > 0;
                      return (
                        <div
                          key={field.key}
                          className="pb-3 border-b border-slate-100 last:border-b-0 space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            {isFilled ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : (
                              <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                            )}
                            <span className="text-xs font-semibold text-slate-800">{field.label}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-2.5 pl-6">
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                Serial Number
                              </label>
                              <input
                                type="text"
                                value={item.serial}
                                onChange={(e) => updateAsset(field.key, 'serial', e.target.value)}
                                placeholder="S/N"
                                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                Asset Tag
                              </label>
                              <input
                                type="text"
                                value={item.tag}
                                onChange={(e) => updateAsset(field.key, 'tag', e.target.value)}
                                placeholder="TAG"
                                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500"
                              />
                            </div>
                          </div>
                          {field.key === 'headset' && renderHeadsetModelControls('opt')}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          ) : (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-500 tracking-wide">
                  Assigned hardware &amp; peripherals
                </h3>
                <button
                  type="button"
                  onClick={handleClearAssets}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Clear all
                </button>
              </div>

              <div className="space-y-3">
                {ASSET_FIELDS.map((field) => {
                  const item = assets[field.key];
                  const isFilled = item.serial.trim().length > 0 || item.tag.trim().length > 0;
                  return (
                    <div
                      key={field.key}
                      className="pb-3 border-b border-slate-100 last:border-b-0 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        {isFilled ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-slate-800">{field.label}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 pl-6">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">
                            Serial Number
                          </label>
                          <input
                            type="text"
                            value={item.serial}
                            onChange={(e) => updateAsset(field.key, 'serial', e.target.value)}
                            placeholder="S/N"
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">
                            Asset Tag
                          </label>
                          <input
                            type="text"
                            value={item.tag}
                            onChange={(e) => updateAsset(field.key, 'tag', e.target.value)}
                            placeholder="TAG"
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500"
                          />
                        </div>
                      </div>
                      {field.key === 'headset' && renderHeadsetModelControls('ws')}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Footer actions */}
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
