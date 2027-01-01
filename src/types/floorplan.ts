export type AssetFieldKey =
  | 'cpu'
  | 'monitor1'
  | 'monitor2'
  | 'headset'
  | 'mouse'
  | 'keyboard';

export interface AssetItem {
  serial: string;
  tag: string;
}

export type AssetRecord = Record<AssetFieldKey, AssetItem>;

export type WorkstationStatus = 'complete' | 'missing' | 'vacant';

export type StationType =
  | 'agent'
  | 'support'
  | 'printer'
  | 'boardroom'
  | 'network'
  | 'other';

export const STATION_TYPES: {
  value: StationType;
  label: string;
  shortLabel: string;
}[] = [
  { value: 'agent', label: 'Agent Workstation', shortLabel: 'Agent' },
  { value: 'support', label: 'Support Station', shortLabel: 'Support' },
  { value: 'printer', label: 'Printer', shortLabel: 'Printer' },
  { value: 'boardroom', label: 'Boardroom / AV', shortLabel: 'Boardroom' },
  { value: 'network', label: 'Network / AP / Drop', shortLabel: 'Network' },
  { value: 'other', label: 'Other / Reserved', shortLabel: 'Other' },
];

export function isValidStationType(val: unknown): val is StationType {
  return (
    val === 'agent' ||
    val === 'support' ||
    val === 'printer' ||
    val === 'boardroom' ||
    val === 'network' ||
    val === 'other'
  );
}

/**
 * Gracefully maps legacy 'workstation' values (or unknown strings) to 'agent'.
 */
export function normalizeStationType(val: unknown): StationType {
  if (val === 'workstation') return 'agent';
  if (isValidStationType(val)) return val;
  return 'agent';
}

export function isWorkstationStationType(type: StationType): boolean {
  return type === 'agent' || type === 'support';
}

export function getStationTypeLabel(type: StationType): string {
  return STATION_TYPES.find((t) => t.value === type)?.label || 'Agent Workstation';
}

export function getStationTypeShortLabel(type: StationType): string {
  return STATION_TYPES.find((t) => t.value === type)?.shortLabel || 'Agent';
}

export const PRESET_CELL_COLORS: { hex: string; label: string }[] = [
  { hex: '#2563EB', label: 'Blue' },
  { hex: '#16A34A', label: 'Green' },
  { hex: '#D97706', label: 'Amber' },
  { hex: '#DC2626', label: 'Red' },
  { hex: '#7C3AED', label: 'Purple' },
  { hex: '#0D9488', label: 'Teal' },
  { hex: '#475569', label: 'Slate' },
  { hex: '#EAB308', label: 'Yellow' },
];

export const PRESET_HEADSET_MODELS: string[] = ['NC', 'Engage', 'USB'];

/**
 * Detects strings that look like pure numeric serial numbers (8+ digits only)
 * so they are not accidentally treated as headset model names.
 */
export function looksLikeSerialNumber(val: string): boolean {
  const trimmed = (val || '').trim();
  return /^\d{8,}$/.test(trimmed);
}

export function normalizeHexColor(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (/^#[0-9a-fA-F]{6}$/.test(withHash)) {
    return withHash.toUpperCase();
  }
  return undefined;
}

export function getContrastTextColor(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#0F172A';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '#0F172A';
  // Perceived luminance (YIQ)
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 145 ? '#0F172A' : '#FFFFFF';
}

export type CellKind =
  | 'empty'
  | 'workstation'
  | 'zone'
  | 'structural'
  | 'capacity'
  | 'note';

export interface AlignmentOffset {
  dr: number;
  dc: number;
}

export interface GridLayerCell {
  row: number;
  col: number;
  raw: string;
}

export interface MergedCellSpan {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
  label: string;
}

export interface RawFloorLayer {
  rows: string[][];
  rowCount: number;
  colCount: number;
  mergedSpans?: MergedCellSpan[];
  colorsGrid?: (string | undefined)[][];
}

export interface WorkstationEditRecord {
  row: number;
  col: number;
  portNumber: string;
  pcName: string;
  stationType: StationType;
  customColor?: string;
  headsetModel?: string;
  zone: string;
  notes: string;
  assets: AssetRecord;
  updatedAt: string;
}

export interface FloorCell {
  key: string; // e.g. "r8_c10"
  row: number;
  col: number;
  kind: CellKind;
  label: string; // Zone/structural/capacity label when non-workstation
  portNumber: string;
  pcName: string;
  stationType: StationType;
  customColor?: string;
  headsetModel?: string;
  zone: string;
  notes: string;
  assets: AssetRecord;
  status: WorkstationStatus;
  colSpan?: number;
  rowSpan?: number;
  hiddenByMerge?: boolean;
  isEdited?: boolean;
  sourceLayer?: 'both' | 'port' | 'pc' | 'manual';
}

export type ColorLayerPriority = 'port' | 'pc';

export interface FloorPlan {
  id: string;
  name: string;
  source: 'bundled' | 'uploaded';
  portLayer: RawFloorLayer;
  pcLayer: RawFloorLayer;
  offset: AlignmentOffset;
  colorPriority?: ColorLayerPriority;
  rowCount: number;
  colCount: number;
  cells: Map<string, FloorCell>;
  zones: string[];
  edits: Record<string, WorkstationEditRecord>;
  stats: {
    totalWorkstations: number;
    agents: number;
    support: number;
    complete: number;
    missing: number;
    vacant: number;
    reserved: number;
    byType: Record<StationType, number>;
    matched: number;
    portOnly: number;
    pcOnly: number;
  };
}

export type DisplayMode = 'port' | 'pc' | 'both' | 'headset';
export type StatusFilter = 'all' | WorkstationStatus | 'agent' | 'support' | 'reserved';
export type PeripheralFilterKey = 'headset' | 'monitor' | 'mouse' | 'keyboard';

export const PERIPHERAL_FILTER_OPTIONS: {
  key: PeripheralFilterKey;
  label: string;
  shortLabel: string;
}[] = [
  { key: 'headset', label: 'Headset', shortLabel: 'HS' },
  { key: 'monitor', label: 'Monitor', shortLabel: 'Mon' },
  { key: 'mouse', label: 'Mouse', shortLabel: 'Mouse' },
  { key: 'keyboard', label: 'Keyboard', shortLabel: 'KB' },
];

export function isPeripheralPlaceholderEmpty(val: unknown): boolean {
  if (typeof val !== 'string') return true;
  const trimmed = val.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return (
    lower === '—' ||
    lower === '–' ||
    lower === '-' ||
    lower === 'no hs' ||
    lower === 'n/a' ||
    lower === 'none' ||
    lower === 'null' ||
    lower === 'undefined'
  );
}

export function isAssetItemPresent(item?: AssetItem | null): boolean {
  if (!item) return false;
  return !isPeripheralPlaceholderEmpty(item.serial) || !isPeripheralPlaceholderEmpty(item.tag);
}

/**
 * Returns the list of missing peripheral keys for a workstation cell.
 * Normalizes null, undefined, whitespace, dashes (—, -), and "No HS" as missing.
 */
export function getMissingPeripheralsForCell(cell: FloorCell): PeripheralFilterKey[] {
  if (cell.kind !== 'workstation' || !isWorkstationStationType(cell.stationType)) return [];
  const missing: PeripheralFilterKey[] = [];
  if (isPeripheralPlaceholderEmpty(cell.assets?.headset?.serial)) {
    missing.push('headset');
  }
  if (
    !isAssetItemPresent(cell.assets?.monitor1) &&
    !isAssetItemPresent(cell.assets?.monitor2)
  ) {
    missing.push('monitor');
  }
  if (!isAssetItemPresent(cell.assets?.mouse)) {
    missing.push('mouse');
  }
  if (!isAssetItemPresent(cell.assets?.keyboard)) {
    missing.push('keyboard');
  }
  return missing;
}

export function cellMatchesMissingPeripheralFilter(
  cell: FloorCell,
  selected: PeripheralFilterKey[],
  matchAll: boolean
): boolean {
  if (selected.length === 0) return false;
  if (cell.kind !== 'workstation' || !isWorkstationStationType(cell.stationType)) return false;
  const missing = getMissingPeripheralsForCell(cell);
  if (matchAll) {
    return selected.every((k) => missing.includes(k));
  }
  return selected.some((k) => missing.includes(k));
}

export const ASSET_FIELDS: { key: AssetFieldKey; label: string; shortLabel: string }[] = [
  { key: 'cpu', label: 'CPU / Workstation', shortLabel: 'CPU' },
  { key: 'monitor1', label: 'Monitor 1', shortLabel: 'Mon 1' },
  { key: 'monitor2', label: 'Monitor 2', shortLabel: 'Mon 2' },
  { key: 'headset', label: 'Headset', shortLabel: 'Headset' },
  { key: 'mouse', label: 'Mouse', shortLabel: 'Mouse' },
  { key: 'keyboard', label: 'Keyboard', shortLabel: 'Keyboard' },
];

export const VALIDATION_LIMITS = {
  idMaxLength: 128,
  floorIdMaxLength: 64,
  floorNameMaxLength: 64,
  portNumberMaxLength: 64,
  pcNameMaxLength: 80,
  customColorMaxLength: 7,
  headsetModelMaxLength: 80,
  zoneMaxLength: 80,
  notesMaxLength: 500,
  assetFieldMaxLength: 80,
  offsetMin: -200,
  offsetMax: 200,
  gridMaxDim: 500,
  idPattern: /^[a-zA-Z0-9_-]+$/,
} as const;

export function makeCellKey(row: number, col: number): string {
  return `r${row}_c${col}`;
}

export function createEmptyAssets(): AssetRecord {
  return {
    cpu: { serial: '', tag: '' },
    monitor1: { serial: '', tag: '' },
    monitor2: { serial: '', tag: '' },
    headset: { serial: '', tag: '' },
    mouse: { serial: '', tag: '' },
    keyboard: { serial: '', tag: '' },
  };
}

export function countFilledAssets(assets: AssetRecord): number {
  let filled = 0;
  for (const field of ASSET_FIELDS) {
    const item = assets[field.key];
    if (item.serial.trim().length > 0 || item.tag.trim().length > 0) {
      filled++;
    }
  }
  return filled;
}

export function computeWorkstationStatus(
  portNumber: string,
  pcName: string,
  assets: AssetRecord
): WorkstationStatus {
  const filled = countFilledAssets(assets);
  const hasAllSix = filled === ASSET_FIELDS.length;
  if (hasAllSix) return 'complete';
  if (filled > 0 || pcName.trim().length > 0) return 'missing';
  if (portNumber.trim().length > 0) return 'vacant';
  return 'vacant';
}

export function sanitizeId(input: string, maxLen: number = VALIDATION_LIMITS.floorIdMaxLength): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
  return cleaned || 'floor-1';
}

export function clampString(val: string, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

// --- Multi-Select Bulk Edit & Undo Types ---

export type BulkEditableField =
  | 'stationType'
  | 'customColor'
  | 'zone'
  | 'headsetModel'
  | 'notes';

/**
 * Partial patch payload containing ONLY explicitly enabled fields.
 * Missing/cleared values are normalized to `null` (never `undefined`)
 * so Undo snapshots stay explicit and Firestore never receives `undefined`.
 */
export interface BulkCellPatch {
  stationType?: StationType;
  customColor?: string | null;
  zone?: string | null;
  headsetModel?: string | null;
  notes?: string | null;
}

export interface BulkUndoFloorSnapshot {
  floorId: string;
  floorName: string;
  offset: AlignmentOffset;
  rowCount: number;
  colCount: number;
  previousCellsById: Record<string, BulkCellPatch>;
}

export interface BulkUndoSnapshot {
  description: string;
  totalCount: number;
  floorCount: number;
  patchedFields: BulkEditableField[];
  floors: BulkUndoFloorSnapshot[];
}

export const SELECTION_SEP = '::';

export function makeSelectionId(floorId: string, cellKey: string): string {
  return `${floorId}${SELECTION_SEP}${cellKey}`;
}

export function parseSelectionId(id: string): { floorId: string; cellKey: string } {
  const idx = id.indexOf(SELECTION_SEP);
  if (idx === -1) return { floorId: '', cellKey: id };
  return {
    floorId: id.slice(0, idx),
    cellKey: id.slice(idx + SELECTION_SEP.length),
  };
}
