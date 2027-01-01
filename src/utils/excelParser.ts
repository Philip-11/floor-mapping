import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import {
  ASSET_FIELDS,
  type AlignmentOffset,
  type AssetRecord,
  type CellKind,
  type ColorLayerPriority,
  type DisplayMode,
  type FloorCell,
  type FloorPlan,
  type MergedCellSpan,
  type RawFloorLayer,
  type StationType,
  type WorkstationEditRecord,
  clampString,
  computeWorkstationStatus,
  createEmptyAssets,
  getContrastTextColor,
  getStationTypeShortLabel,
  isValidStationType,
  isWorkstationStationType,
  looksLikeSerialNumber,
  makeCellKey,
  normalizeHexColor,
  normalizeStationType,
  sanitizeId,
  VALIDATION_LIMITS,
} from '../types/floorplan';

export interface BundledFloorConfig {
  id: string;
  name: string;
  portUrl: string;
  pcUrl: string;
}

export const BUNDLED_FLOORS: BundledFloorConfig[] = [
  {
    id: 'floor-3',
    name: '3rd Floor',
    portUrl: '/assets/aistudio/3rd_floor_port_number_3bc2aec6.csv',
    pcUrl: '/assets/aistudio/3rd_floor_pc_name_27b1f0b6.csv',
  },
  {
    id: 'floor-4',
    name: '4th Floor',
    portUrl: '/assets/aistudio/4th_floor_port_number_2567b4b8.csv',
    pcUrl: '/assets/aistudio/4th_floor_pc_name_d3d3456f.csv',
  },
  {
    id: 'floor-10',
    name: '10th Floor',
    portUrl: '/assets/aistudio/10th_floor_port_number_00085cbb.csv',
    pcUrl: '/assets/aistudio/10th_floor_pc_name_a2cefc22.csv',
  },
];

// --- Cell normalization & classification ---

export function cleanCellValue(raw: string | undefined | null): string {
  if (!raw) return '';
  return String(raw)
    .replace(/^\uFEFF/, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isPortNumber(val: string): boolean {
  const s = val.trim();
  if (!s) return false;
  // Matches D-533, D-549/548, D527, D--39, D-707 - D-708, D-612/613/614/615, D-136/D-135, 224/225, 223
  if (/^D-{1,2}\d+(?:[\s/\-]+(?:D-?)?\d+)*$/i.test(s)) return true;
  if (/^D\d{3,4}(?:\/\d+)?$/i.test(s)) return true;
  if (/^\d{3}(?:\/\d{3})+$/i.test(s)) return true;
  if (/^\d{3}$/.test(s)) return true;
  return false;
}

export function extractPcNameAndNote(val: string): { pc: string; note: string } {
  const s = val.trim();
  const match = s.match(/^(PH\d+[A-Z]?-[A-Z0-9]+-[A-Z0-9]*)\s*(.*)$/i);
  if (!match) return { pc: '', note: '' };
  return {
    pc: match[1].trim(),
    note: match[2].trim(),
  };
}

export function isPcName(val: string): boolean {
  const s = val.trim();
  if (!s) return false;
  return /^PH\d+[A-Z]?-[A-Z0-9]+-/i.test(s);
}

function isStatusPlaceholder(val: string): boolean {
  return /^(vacant|empty|open|spare|n\/a|none|tbd|reserved|broken|faulty|defective|no\s*pc|pending|maintenance|unassigned)$/i.test(
    val.trim()
  );
}

function isGenericHostname(val: string): boolean {
  const s = val.trim();
  if (s.length < 3 || s.includes(' ')) return false;
  if (isStatusPlaceholder(s) || isPortNumber(s) || isStructuralMarker(s)) return false;
  // Must contain at least one letter and one digit (e.g. WS-301, DESK12, PC-042, LT1050)
  return /[a-zA-Z]/.test(s) && /\d/.test(s);
}

export function isCapacityCount(val: string): boolean {
  return /^\d{1,2}$/.test(val.trim());
}

export function isStructuralMarker(val: string): boolean {
  const upper = val.trim().toUpperCase();
  return /^(DOOR|TV|ENTRANCE|LOCKER AREA|RECEPTION AREA|IDF|EE ROOM|STORAGE|IT STORAGE|IT AREA|FAC|HR|CLINIC)$/.test(
    upper
  );
}

export function isNoiseToken(val: string): boolean {
  const s = val.trim();
  return s.length === 1 && /^[a-zA-Z]$/.test(s);
}

export function classifyNonWorkstation(val: string): CellKind {
  if (!val) return 'empty';
  if (isCapacityCount(val)) return 'capacity';
  if (isStructuralMarker(val)) return 'structural';
  if (isNoiseToken(val)) return 'note';
  if (
    /room|tr\b|training|huddle|board|office|lab|vlan|jade|sunstone|moonstone|amethyst|sapphire|turquoise|garnet|onyx|ruby|topaz|opal|lapiz|chalcedony|jasper|pyrite|carnelian|fluorite|tourmaline/i.test(
      val
    )
  ) {
    return 'zone';
  }
  return 'note';
}

// --- RFC 4180-compatible CSV parser ---

export function parseCSVText(text: string): RawFloorLayer {
  const stripped = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    const next = stripped[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cleanCellValue(field));
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cleanCellValue(field));
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cleanCellValue(field));
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(cleanCellValue(field));
    rows.push(row);
  }

  return trimLayerToBounds(rows);
}

export function trimLayerToBounds(
  rows: string[][],
  mergedSpans?: MergedCellSpan[],
  colorsGrid?: (string | undefined)[][]
): RawFloorLayer {
  let minR = Infinity;
  let maxR = -1;
  let minC = Infinity;
  let maxC = -1;

  for (let r = 0; r < rows.length; r++) {
    const line = rows[r];
    if (!line) continue;
    for (let c = 0; c < line.length; c++) {
      const val = cleanCellValue(line[c]);
      if (val && !isNoiseToken(val)) {
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }

  if (maxR === -1) {
    return { rows: [], rowCount: 0, colCount: 0, mergedSpans: [] };
  }

  const startR = Math.max(0, minR);
  const startC = Math.max(0, minC);
  const trimmedRows: string[][] = [];
  const trimmedColors: (string | undefined)[][] | undefined = colorsGrid ? [] : undefined;
  let hasAnyColor = false;

  for (let r = startR; r <= maxR; r++) {
    const src = rows[r] || [];
    const out: string[] = [];
    const srcColors = colorsGrid?.[r];
    const outColors: (string | undefined)[] | undefined = trimmedColors ? [] : undefined;
    for (let c = startC; c <= maxC; c++) {
      out.push(cleanCellValue(src[c]));
      if (outColors) {
        const colHex = srcColors?.[c];
        if (colHex) hasAnyColor = true;
        outColors.push(colHex);
      }
    }
    trimmedRows.push(out);
    if (trimmedColors && outColors) trimmedColors.push(outColors);
  }

  const shiftedMerges: MergedCellSpan[] = (mergedSpans || [])
    .map((m) => ({
      startRow: m.startRow - startR,
      endRow: m.endRow - startR,
      startCol: m.startCol - startC,
      endCol: m.endCol - startC,
      label: m.label,
    }))
    .filter(
      (m) =>
        m.startRow >= 0 &&
        m.startCol >= 0 &&
        m.startRow <= maxR - startR &&
        m.startCol <= maxC - startC
    );

  return {
    rows: trimmedRows,
    rowCount: trimmedRows.length,
    colCount: maxC - startC + 1,
    mergedSpans: shiftedMerges,
    ...(hasAnyColor && trimmedColors ? { colorsGrid: trimmedColors } : {}),
  };
}

// --- Auto-alignment solver (bounding box + cross-correlation) ---

export function computeBestAlignment(
  portLayer: RawFloorLayer,
  pcLayer: RawFloorLayer,
  searchRadius = 10
): AlignmentOffset {
  const portSet = new Set<string>();
  const pcCoords: [number, number][] = [];

  for (let r = 0; r < portLayer.rowCount; r++) {
    const row = portLayer.rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      if (isPortNumber(row[c])) portSet.add(`${r},${c}`);
    }
  }

  for (let r = 0; r < pcLayer.rowCount; r++) {
    const row = pcLayer.rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      if (isPcName(row[c])) pcCoords.push([r, c]);
    }
  }

  if (portSet.size === 0 || pcCoords.length === 0) {
    return { dr: 0, dc: 0 };
  }

  let best: AlignmentOffset = { dr: 0, dc: 0 };
  let bestScore = -1;
  let bestDist = Infinity;

  for (let dr = -searchRadius; dr <= searchRadius; dr++) {
    for (let dc = -searchRadius; dc <= searchRadius; dc++) {
      let score = 0;
      for (let i = 0; i < pcCoords.length; i++) {
        const [r, c] = pcCoords[i];
        if (portSet.has(`${r + dr},${c + dc}`)) score++;
      }
      const dist = Math.abs(dr) + Math.abs(dc);
      if (score > bestScore || (score === bestScore && dist < bestDist)) {
        bestScore = score;
        bestDist = dist;
        best = { dr, dc };
      }
    }
  }

  return best;
}

export function previewAlignmentStats(
  portLayer: RawFloorLayer,
  pcLayer: RawFloorLayer,
  offset: AlignmentOffset
): { matched: number; portOnly: number; pcOnly: number; overlapPct: number } {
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
      if (isPcName(row[c])) pcSet.add(`${r + offset.dr},${c + offset.dc}`);
    }
  }

  let matched = 0;
  let portOnly = 0;
  let pcOnly = 0;
  portSet.forEach((k) => {
    if (pcSet.has(k)) matched++;
    else portOnly++;
  });
  pcSet.forEach((k) => {
    if (!portSet.has(k)) pcOnly++;
  });

  const denom = Math.max(1, Math.min(portSet.size, pcSet.size));
  return {
    matched,
    portOnly,
    pcOnly,
    overlapPct: pcSet.size === 0 || portSet.size === 0 ? 0 : Math.round((matched / denom) * 100),
  };
}

// --- Merge two layers + user edits into a renderable FloorPlan ---

function inferZoneForCell(
  row: number,
  col: number,
  zoneAnchors: { row: number; col: number; label: string }[]
): string {
  if (zoneAnchors.length === 0) return '';
  let bestLabel = '';
  let bestScore = Infinity;

  for (const anchor of zoneAnchors) {
    const dr = Math.abs(row - anchor.row);
    const dc = Math.abs(col - anchor.col);
    // Prefer labels within same wing/band
    if (dr <= 9 && dc <= 12) {
      const score = dr * 1.6 + dc;
      if (score < bestScore) {
        bestScore = score;
        bestLabel = anchor.label;
      }
    }
  }
  return bestLabel;
}

export function buildFloorPlan(params: {
  id: string;
  name: string;
  source: 'bundled' | 'uploaded';
  portLayer: RawFloorLayer;
  pcLayer: RawFloorLayer;
  offset?: AlignmentOffset;
  colorPriority?: ColorLayerPriority;
  edits?: Record<string, WorkstationEditRecord>;
}): FloorPlan {
  const { id, name, source, portLayer, pcLayer } = params;
  const colorPriority: ColorLayerPriority = params.colorPriority ?? 'port';
  const edits = params.edits || {};
  const offset = params.offset ?? computeBestAlignment(portLayer, pcLayer);
  const isPairedMerge = portLayer.rowCount > 0 && pcLayer.rowCount > 0;

  // Compute unified grid bounding box so negative offsets shift cleanly into >= 0 coordinates
  const minR = Math.min(
    0,
    pcLayer.rowCount > 0 ? offset.dr : 0
  );
  const minC = Math.min(
    0,
    pcLayer.colCount > 0 ? offset.dc : 0
  );
  const maxR = Math.max(
    portLayer.rowCount,
    pcLayer.rowCount > 0 ? pcLayer.rowCount + offset.dr : 0
  );
  const maxC = Math.max(
    portLayer.colCount,
    pcLayer.colCount > 0 ? pcLayer.colCount + offset.dc : 0
  );

  // Also include any user-edited coordinates
  let editMaxR = maxR;
  let editMaxC = maxC;
  for (const key of Object.keys(edits)) {
    const e = edits[key];
    if (e.row + 1 > editMaxR) editMaxR = e.row + 1;
    if (e.col + 1 > editMaxC) editMaxC = e.col + 1;
  }

  const shiftR = -minR;
  const shiftC = -minC;
  const rowCount = Math.max(1, editMaxR - minR);
  const colCount = Math.max(1, editMaxC - minC);

  const cells = new Map<string, FloorCell>();
  const zoneSet = new Set<string>();
  const zoneAnchors: { row: number; col: number; label: string }[] = [];

  const getOrCreateCell = (r: number, c: number): FloorCell => {
    const key = makeCellKey(r, c);
    let cell = cells.get(key);
    if (!cell) {
      cell = {
        key,
        row: r,
        col: c,
        kind: 'empty',
        label: '',
        portNumber: '',
        pcName: '',
        stationType: 'agent',
        zone: '',
        notes: '',
        assets: createEmptyAssets(),
        status: 'vacant',
      };
      cells.set(key, cell);
    }
    return cell;
  };

  // 1. Place Port layer (base)
  for (let r = 0; r < portLayer.rowCount; r++) {
    const row = portLayer.rows[r] || [];
    const colorRow = portLayer.colorsGrid?.[r];
    for (let c = 0; c < row.length; c++) {
      const val = row[c];
      const layerColor = normalizeHexColor(colorRow?.[c]);
      if (!val && !layerColor) continue;
      const tr = r + shiftR;
      const tc = c + shiftC;
      const cell = getOrCreateCell(tr, tc);

      if (layerColor) {
        cell.customColor = layerColor;
      }

      if (!val) continue;

      if (isPortNumber(val)) {
        cell.kind = 'workstation';
        cell.portNumber = val;
        cell.sourceLayer = 'port';
      } else if (isPcName(val)) {
        const { pc, note } = extractPcNameAndNote(val);
        cell.kind = 'workstation';
        cell.pcName = pc || val;
        if (note && !cell.notes) cell.notes = note;
        cell.sourceLayer = cell.portNumber ? 'both' : 'pc';
      } else {
        const kind = classifyNonWorkstation(val);
        if (kind === 'zone' || kind === 'structural') {
          cell.kind = kind;
          cell.label = val;
          if (kind === 'zone') {
            zoneSet.add(val);
            zoneAnchors.push({ row: tr, col: tc, label: val });
          }
        } else if (kind === 'capacity') {
          cell.kind = 'capacity';
          cell.label = val;
        } else if (kind === 'note' && !cell.label) {
          cell.kind = 'note';
          cell.label = val;
        }
      }
    }
  }

  // 2. Place PC layer shifted by (offset.dr, offset.dc)
  for (let r = 0; r < pcLayer.rowCount; r++) {
    const row = pcLayer.rows[r] || [];
    const colorRow = pcLayer.colorsGrid?.[r];
    for (let c = 0; c < row.length; c++) {
      const val = row[c];
      const layerColor = normalizeHexColor(colorRow?.[c]);
      if (!val && !layerColor) continue;
      const tr = r + offset.dr + shiftR;
      const tc = c + offset.dc + shiftC;
      if (tr < 0 || tc < 0) continue;
      const cell = getOrCreateCell(tr, tc);

      // Respect configured color priority while keeping any non-white fill from either sheet
      if (layerColor && (colorPriority === 'pc' || !cell.customColor)) {
        cell.customColor = layerColor;
      }

      if (!val) continue;

      if (isPcName(val)) {
        const { pc, note } = extractPcNameAndNote(val);
        cell.kind = 'workstation';
        cell.pcName = pc || val;
        if (note && !cell.notes) cell.notes = note;
        cell.sourceLayer = cell.portNumber ? 'both' : 'pc';
      } else if (cell.kind === 'workstation') {
        // When paired sheets align at (row, col), allow generic hostnames (e.g. WS-101, DESK12)
        if (isPairedMerge && !cell.pcName) {
          if (isGenericHostname(val) && val.toUpperCase() !== cell.portNumber.toUpperCase()) {
            cell.pcName = val;
            cell.sourceLayer = cell.portNumber ? 'both' : 'pc';
          } else if (isStatusPlaceholder(val) && !cell.notes) {
            cell.notes = val;
          }
        }
        continue;
      } else {
        const kind = classifyNonWorkstation(val);
        if (kind === 'zone') {
          cell.kind = 'zone';
          cell.label = val;
          zoneSet.add(val);
          zoneAnchors.push({ row: tr, col: tc, label: val });
        } else if (kind === 'structural' && cell.kind === 'empty') {
          cell.kind = 'structural';
          cell.label = val;
        } else if (kind === 'capacity' && cell.kind === 'empty') {
          cell.kind = 'capacity';
          cell.label = val;
        } else if (kind === 'note' && cell.kind === 'empty') {
          cell.kind = 'note';
          cell.label = val;
        }
      }
    }
  }

  // 3. Apply merged cell spans from Excel if present
  const applyMerges = (spans: MergedCellSpan[] | undefined, dr: number, dc: number) => {
    if (!spans) return;
    for (const span of spans) {
      const sr = span.startRow + dr + shiftR;
      const sc = span.startCol + dc + shiftC;
      const er = span.endRow + dr + shiftR;
      const ec = span.endCol + dc + shiftC;
      if (sr < 0 || sc < 0) continue;
      const anchor = cells.get(makeCellKey(sr, sc));
      if (!anchor || anchor.kind === 'workstation') continue;
      anchor.rowSpan = Math.max(1, er - sr + 1);
      anchor.colSpan = Math.max(1, ec - sc + 1);
      for (let rr = sr; rr <= er; rr++) {
        for (let cc = sc; cc <= ec; cc++) {
          if (rr === sr && cc === sc) continue;
          const child = cells.get(makeCellKey(rr, cc));
          if (child && child.kind !== 'workstation') {
            child.hiddenByMerge = true;
          }
        }
      }
    }
  };
  applyMerges(portLayer.mergedSpans, 0, 0);
  applyMerges(pcLayer.mergedSpans, offset.dr, offset.dc);

  // 4. Overlay persisted user edits (always wins over raw CSV layer)
  for (const key of Object.keys(edits)) {
    const edit = edits[key];
    const cell = getOrCreateCell(edit.row, edit.col);
    cell.kind = 'workstation';
    cell.portNumber = edit.portNumber;
    cell.pcName = edit.pcName;
    cell.stationType = normalizeStationType(edit.stationType);
    cell.customColor = normalizeHexColor(edit.customColor);
    const editHeadsetModel = edit.headsetModel
      ? clampString(edit.headsetModel, VALIDATION_LIMITS.headsetModelMaxLength)
      : undefined;
    cell.headsetModel = editHeadsetModel || undefined;
    cell.zone = edit.zone;
    cell.notes = edit.notes;
    cell.assets = cloneAssets(edit.assets);
    cell.isEdited = true;
    if (!cell.sourceLayer) {
      cell.sourceLayer =
        edit.portNumber && edit.pcName ? 'both' : edit.portNumber ? 'port' : edit.pcName ? 'pc' : 'manual';
    }
  }

  // 5. Infer zones for un-zoned workstations & compute Agent + Support workstation stats
  let totalWorkstations = 0;
  let agents = 0;
  let support = 0;
  let complete = 0;
  let missing = 0;
  let vacant = 0;
  let reserved = 0;
  const byType: Record<StationType, number> = {
    agent: 0,
    support: 0,
    printer: 0,
    boardroom: 0,
    network: 0,
    other: 0,
  };
  let matched = 0;
  let portOnly = 0;
  let pcOnly = 0;

  cells.forEach((cell) => {
    if (cell.kind === 'workstation') {
      if (!cell.zone) {
        const inferred = inferZoneForCell(cell.row, cell.col, zoneAnchors);
        cell.zone = inferred;
      } else {
        zoneSet.add(cell.zone);
      }
      const st: StationType = normalizeStationType(cell.stationType);
      cell.stationType = st;
      byType[st]++;
      cell.status = computeWorkstationStatus(cell.portNumber, cell.pcName, cell.assets);

      if (isWorkstationStationType(st)) {
        totalWorkstations++;
        if (st === 'agent') agents++;
        else support++;
        if (cell.status === 'complete') complete++;
        else if (cell.status === 'missing') missing++;
        else vacant++;
      } else {
        reserved++;
      }

      if (cell.portNumber && cell.pcName) matched++;
      else if (cell.portNumber) portOnly++;
      else if (cell.pcName) pcOnly++;
    }
  });

  return {
    id,
    name,
    source,
    portLayer,
    pcLayer,
    offset,
    colorPriority,
    rowCount,
    colCount,
    cells,
    zones: Array.from(zoneSet).sort((a, b) => a.localeCompare(b)),
    edits,
    stats: {
      totalWorkstations,
      agents,
      support,
      complete,
      missing,
      vacant,
      reserved,
      byType,
      matched,
      portOnly,
      pcOnly,
    },
  };
}

export function cloneAssets(assets: AssetRecord): AssetRecord {
  return {
    cpu: { ...assets.cpu },
    monitor1: { ...assets.monitor1 },
    monitor2: { ...assets.monitor2 },
    headset: { ...assets.headset },
    mouse: { ...assets.mouse },
    keyboard: { ...assets.keyboard },
  };
}

// --- Load bundled CSV floor pairs ---

export async function loadBundledFloor(
  config: BundledFloorConfig,
  savedOffset?: AlignmentOffset,
  edits?: Record<string, WorkstationEditRecord>
): Promise<FloorPlan> {
  const [portRes, pcRes] = await Promise.all([
    fetch(config.portUrl),
    fetch(config.pcUrl),
  ]);
  if (!portRes.ok || !pcRes.ok) {
    throw new Error(`Failed to load blueprint CSVs for ${config.name}`);
  }
  const [portText, pcText] = await Promise.all([portRes.text(), pcRes.text()]);
  const portLayer = parseCSVText(portText);
  const pcLayer = parseCSVText(pcText);

  return buildFloorPlan({
    id: config.id,
    name: config.name,
    source: 'bundled',
    portLayer,
    pcLayer,
    offset: savedOffset,
    edits,
  });
}

// --- Parse uploaded .xlsx/.xls workbooks or CSV files into FloorPlan[] ---

function extractExcelJSCellText(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val == null) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return cleanCellValue(String(val));
  }
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return cleanCellValue(val.richText.map((part) => part.text).join(''));
    }
    if ('text' in val && val.text != null) {
      return cleanCellValue(String(val.text));
    }
    if ('result' in val && val.result != null) {
      return cleanCellValue(String(val.result));
    }
  }
  return cleanCellValue(cell.text || '');
}

function excelColToIndex(colLetters: string): number {
  let num = 0;
  for (let i = 0; i < colLetters.length; i++) {
    num = num * 26 + (colLetters.charCodeAt(i) - 64);
  }
  return num - 1;
}

function parseExcelRange(range: string): MergedCellSpan | null {
  const match = range.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
  if (!match) return null;
  const startCol = excelColToIndex(match[1].toUpperCase());
  const startRow = parseInt(match[2], 10) - 1;
  const endCol = excelColToIndex(match[3].toUpperCase());
  const endRow = parseInt(match[4], 10) - 1;
  return { startRow, endRow, startCol, endCol, label: '' };
}

// Standard Microsoft Office theme palette (ECMA-376 clrScheme order for fgColor.theme)
const OFFICE_THEME_COLORS: Record<number, string> = {
  0: '#FFFFFF', // lt1 (Background 1 / White)
  1: '#000000', // dk1 (Text 1 / Black)
  2: '#E7E6E6', // lt2 (Background 2 / Light Gray)
  3: '#44546A', // dk2 (Text 2 / Dark Slate)
  4: '#4472C4', // accent1 (Blue)
  5: '#ED7D31', // accent2 (Orange)
  6: '#A5A5A5', // accent3 (Gray)
  7: '#FFC000', // accent4 (Gold / Yellow)
  8: '#5B9BD5', // accent5 (Light Blue)
  9: '#70AD47', // accent6 (Green)
  10: '#0563C1', // hlink (Hyperlink Blue)
  11: '#954F72', // folHlink (Followed Hyperlink Purple)
};

function extractWorkbookThemeColors(wb: ExcelJS.Workbook): Record<number, string> {
  const palette: Record<number, string> = { ...OFFICE_THEME_COLORS };
  try {
    const rawThemes = (wb as unknown as { _themes?: Record<string, string> })._themes;
    const themeXml = rawThemes?.theme1;
    if (typeof themeXml !== 'string' || !themeXml.includes('clrScheme')) return palette;

    const slotToIndex: Record<string, number> = {
      lt1: 0,
      dk1: 1,
      lt2: 2,
      dk2: 3,
      accent1: 4,
      accent2: 5,
      accent3: 6,
      accent4: 7,
      accent5: 8,
      accent6: 9,
      hlink: 10,
      folHlink: 11,
    };

    for (const [slot, idx] of Object.entries(slotToIndex)) {
      const slotMatch = themeXml.match(new RegExp(`<a:${slot}[^>]*>([\\s\\S]*?)</a:${slot}>`, 'i'));
      if (!slotMatch) continue;
      const inner = slotMatch[1];
      const srgbMatch = inner.match(/<a:srgbClr[^>]*val="([0-9A-Fa-f]{6})"/i);
      const sysMatch = inner.match(/<a:sysClr[^>]*lastClr="([0-9A-Fa-f]{6})"/i);
      const hex = normalizeHexColor(srgbMatch?.[1] || sysMatch?.[1]);
      if (hex) palette[idx] = hex;
    }
  } catch {
    // Fall back gracefully to standard Office theme palette
  }
  return palette;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hueToRgb(p: number, q: number, t: number): number {
  let tn = t;
  if (tn < 0) tn += 1;
  if (tn > 1) tn -= 1;
  if (tn < 1 / 6) return p + (q - p) * 6 * tn;
  if (tn < 1 / 2) return q;
  if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hueToRgb(p, q, h + 1 / 3) * 255),
    Math.round(hueToRgb(p, q, h) * 255),
    Math.round(hueToRgb(p, q, h - 1 / 3) * 255),
  ];
}

function applyExcelTint(hex: string, tint?: number): string {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return '#FFFFFF';
  if (typeof tint !== 'number' || Number.isNaN(tint) || tint === 0) {
    return normalized;
  }
  const clamped = Math.max(-1, Math.min(1, tint));
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);

  const [h, s, l] = rgbToHsl(r, g, b);
  const nextL = clamped < 0 ? l * (1 + clamped) : l * (1 - clamped) + clamped;
  const [nr, ng, nb] = hslToRgb(h, s, Math.max(0, Math.min(1, nextL)));

  const toHex = (n: number) =>
    Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(nr)}${toHex(ng)}${toHex(nb)}`;
}

function extractExcelJSCellColor(
  cell: ExcelJS.Cell,
  themeColors: Record<number, string>
): string | undefined {
  const fill = cell.fill;
  if (!fill || fill.type !== 'pattern') return undefined;
  if (!fill.pattern || fill.pattern === 'none') return undefined;

  const fg = fill.fgColor as { argb?: string; theme?: number; tint?: number } | undefined;
  if (!fg) return undefined;

  let resolved: string | undefined;

  // 1. Prefer explicit ARGB hex string (convert AARRGGBB -> #RRGGBB, ignoring alpha 00)
  if (typeof fg.argb === 'string' && fg.argb.trim().length > 0) {
    const clean = fg.argb.trim().replace(/^#/, '').toUpperCase();
    if (clean.length === 8) {
      const alpha = clean.slice(0, 2);
      if (alpha === '00') return undefined;
      resolved = normalizeHexColor(clean.slice(2, 8));
    } else if (clean.length === 6) {
      resolved = normalizeHexColor(clean);
    }
  }

  // 2. Fallback to Excel theme color index + optional tint adjustment
  if (!resolved && typeof fg.theme === 'number') {
    const base = themeColors[fg.theme] ?? OFFICE_THEME_COLORS[fg.theme];
    if (base) {
      resolved = applyExcelTint(base, fg.tint);
    }
  }

  // 3. Ignore white / blank default fills so empty cells keep normal status coloring
  if (!resolved || resolved === '#FFFFFF') {
    return undefined;
  }

  return resolved;
}

function extractExcelJSSheetToLayer(
  ws: ExcelJS.Worksheet,
  themeColors: Record<number, string>
): RawFloorLayer {
  const rows: string[][] = [];
  const colorsGrid: (string | undefined)[][] = [];
  const maxRow = ws.rowCount;
  const maxCol = ws.columnCount;

  for (let r = 1; r <= maxRow; r++) {
    const row = ws.getRow(r);
    const out: string[] = [];
    const colorOut: (string | undefined)[] = [];
    for (let c = 1; c <= maxCol; c++) {
      const cell = row.getCell(c);
      out.push(extractExcelJSCellText(cell));
      colorOut.push(extractExcelJSCellColor(cell, themeColors));
    }
    rows.push(out);
    colorsGrid.push(colorOut);
  }

  const mergeList: string[] = (ws.model as { merges?: string[] })?.merges || [];
  const merges: MergedCellSpan[] = [];
  for (const ref of mergeList) {
    const span = parseExcelRange(ref);
    if (!span) continue;
    span.label = cleanCellValue(rows[span.startRow]?.[span.startCol] || '');
    merges.push(span);
  }

  return trimLayerToBounds(rows, merges, colorsGrid);
}

function extractSheetToLayer(ws: XLSX.WorkSheet): RawFloorLayer {
  const aoa = XLSX.utils.sheet_to_json<string[]>(ws, {
    header: 1,
    defval: '',
    raw: false,
  });
  const rows = aoa.map((r) => r.map((v) => cleanCellValue(String(v ?? ''))));
  const merges = (ws['!merges'] || []).map((m) => {
    const label = cleanCellValue(rows[m.s.r]?.[m.s.c] || '');
    return {
      startRow: m.s.r,
      endRow: m.e.r,
      startCol: m.s.c,
      endCol: m.e.c,
      label,
    };
  });
  return trimLayerToBounds(rows, merges);
}

const PC_ROLE_TOKEN_RE =
  /\b(?:pc\s*names?|pc\s*nos?\.?|pc\s*#|pcs?|host\s*names?|hosts?|assets?|workstations?|machines?|computer\s*names?|computers?)\b/gi;
const PORT_ROLE_TOKEN_RE =
  /\b(?:data\s*ports?|lan\s*ports?|patch\s*ports?|data\s*jacks?|port\s*numbers?|port\s*nos?\.?|port\s*#|ports?|jacks?|drops?|outlets?)\b/gi;

function detectLayerRole(
  name: string,
  layer: RawFloorLayer
): { floorKey: string; role: 'port' | 'pc' | 'mixed' } {
  const withoutExt = name.replace(/\.[^.]+$/, '');
  const normalized = withoutExt
    .replace(/[_–—/\\()[\]]+/g, ' ')
    .replace(/\s*-\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const hasPcToken = new RegExp(PC_ROLE_TOKEN_RE.source, 'i').test(normalized);
  const hasPortToken = new RegExp(PORT_ROLE_TOKEN_RE.source, 'i').test(normalized);

  const strippedBase = normalized
    .replace(PC_ROLE_TOKEN_RE, ' ')
    .replace(PORT_ROLE_TOKEN_RE, ' ')
    .replace(/\b(?:number|numbers|no|name|names)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const floorKey = strippedBase || normalized || name;

  if (hasPortToken && !hasPcToken) {
    return { floorKey, role: 'port' };
  }
  if (hasPcToken && !hasPortToken) {
    return { floorKey, role: 'pc' };
  }

  // Fallback to cell content inspection when name has neither or both role tokens
  let portCount = 0;
  let pcCount = 0;
  for (let r = 0; r < layer.rowCount; r++) {
    const row = layer.rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      if (isPortNumber(row[c])) portCount++;
      if (isPcName(row[c])) pcCount++;
    }
  }

  if (portCount > pcCount * 2) return { floorKey, role: 'port' };
  if (pcCount > portCount * 2) return { floorKey, role: 'pc' };
  return { floorKey, role: 'mixed' };
}

function formatFloorTitle(key: string): string {
  return key
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export interface ImportWorkbookOptions {
  autoMergePaired?: boolean;
  colorPriority?: ColorLayerPriority;
}

interface ParsedSheetItem {
  rawName: string;
  floorKey: string;
  role: 'port' | 'pc' | 'mixed';
  layer: RawFloorLayer;
}

function createUniqueFloorId(base: string, usedIds: Set<string>): string {
  const clean = sanitizeId(base);
  if (!usedIds.has(clean)) {
    usedIds.add(clean);
    return clean;
  }
  let suffix = 2;
  while (usedIds.has(`${clean}-${suffix}`)) suffix++;
  const next = `${clean}-${suffix}`;
  usedIds.add(next);
  return next;
}

export async function importWorkbookFiles(
  files: File[],
  options: ImportWorkbookOptions = {}
): Promise<FloorPlan[]> {
  const autoMergePaired = options.autoMergePaired ?? true;
  const colorPriority: ColorLayerPriority = options.colorPriority ?? 'port';

  const items: ParsedSheetItem[] = [];

  for (const file of files) {
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext === 'csv') {
      const text = await file.text();
      const layer = parseCSVText(text);
      if (layer.rowCount === 0) continue;
      const { floorKey, role } = detectLayerRole(file.name, layer);
      const rawName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      items.push({ rawName: rawName || file.name, floorKey, role, layer });
    } else if (ext === 'xlsx') {
      const buffer = await file.arrayBuffer();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const themeColors = extractWorkbookThemeColors(wb);
      wb.eachSheet((ws) => {
        const layer = extractExcelJSSheetToLayer(ws, themeColors);
        if (layer.rowCount === 0) return;
        const { floorKey, role } = detectLayerRole(ws.name, layer);
        items.push({ rawName: ws.name.trim(), floorKey, role, layer });
      });
    } else if (ext === 'xls') {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      for (const sheetName of wb.SheetNames) {
        const ws = wb.Sheets[sheetName];
        const layer = extractSheetToLayer(ws);
        if (layer.rowCount === 0) continue;
        const { floorKey, role } = detectLayerRole(sheetName, layer);
        items.push({ rawName: sheetName.trim(), floorKey, role, layer });
      }
    }
  }

  const emptyLayer: RawFloorLayer = { rows: [], rowCount: 0, colCount: 0 };
  const usedIds = new Set<string>();
  const plans: FloorPlan[] = [];

  if (!autoMergePaired) {
    // Raw mode: import every worksheet/CSV as its own separate floor tab
    for (const item of items) {
      const id = createUniqueFloorId(item.rawName, usedIds);
      const title = formatFloorTitle(item.rawName.replace(/[_-]+/g, ' '));
      plans.push(
        buildFloorPlan({
          id,
          name: title || item.rawName,
          source: 'uploaded',
          portLayer: item.role === 'pc' ? emptyLayer : item.layer,
          pcLayer: item.role === 'pc' ? item.layer : emptyLayer,
          colorPriority,
        })
      );
    }
    return plans;
  }

  // Auto-merge mode: group matching PC/host/asset + Port/jack/drop sheets by normalized floor prefix
  const grouped = new Map<
    string,
    { name: string; port?: ParsedSheetItem; pc?: ParsedSheetItem; mixed?: ParsedSheetItem }
  >();
  const extras: ParsedSheetItem[] = [];

  for (const item of items) {
    const groupKey = sanitizeId(item.floorKey);
    const entry = grouped.get(groupKey) || { name: formatFloorTitle(item.floorKey) };

    if (item.role === 'port') {
      if (!entry.port) entry.port = item;
      else {
        extras.push(item);
        continue;
      }
    } else if (item.role === 'pc') {
      if (!entry.pc) entry.pc = item;
      else {
        extras.push(item);
        continue;
      }
    } else {
      if (!entry.mixed) entry.mixed = item;
      else {
        extras.push(item);
        continue;
      }
    }
    grouped.set(groupKey, entry);
  }

  grouped.forEach((entry, groupKey) => {
    const isPaired = Boolean(entry.port && entry.pc);
    const id = createUniqueFloorId(
      isPaired || !entry.mixed ? groupKey : entry.mixed.rawName,
      usedIds
    );
    const name = isPaired
      ? entry.name
      : entry.port && entry.mixed
        ? entry.name
        : formatFloorTitle(
            (entry.port?.rawName || entry.pc?.rawName || entry.mixed?.rawName || entry.name).replace(
              /[_-]+/g,
              ' '
            )
          );

    const portLayer = entry.port?.layer || entry.mixed?.layer || emptyLayer;
    const pcLayer =
      entry.pc?.layer || (entry.port && entry.mixed ? entry.mixed.layer : emptyLayer);

    if (isPaired && entry.mixed) {
      extras.push(entry.mixed);
    }

    plans.push(
      buildFloorPlan({
        id,
        name: name || entry.name,
        source: 'uploaded',
        portLayer,
        pcLayer,
        colorPriority,
      })
    );
  });

  // Never drop extra duplicate-role sheets: import them as separate tabs
  for (const extra of extras) {
    const id = createUniqueFloorId(extra.rawName, usedIds);
    const title = formatFloorTitle(extra.rawName.replace(/[_-]+/g, ' '));
    plans.push(
      buildFloorPlan({
        id,
        name: title || extra.rawName,
        source: 'uploaded',
        portLayer: extra.role === 'pc' ? emptyLayer : extra.layer,
        pcLayer: extra.role === 'pc' ? extra.layer : emptyLayer,
        colorPriority,
      })
    );
  }

  return plans;
}

// --- Bulk Asset CSV/Excel Import (updates existing workstation records) ---

export async function parseBulkAssetFile(
  file: File,
  floor: FloorPlan
): Promise<{ updates: Record<string, WorkstationEditRecord>; matched: number; skipped: number }> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
    raw: false,
  });

  // Index existing workstations by normalized port and pc name
  const byPort = new Map<string, FloorCell>();
  const byPc = new Map<string, FloorCell>();
  floor.cells.forEach((cell) => {
    if (cell.kind !== 'workstation') return;
    if (cell.portNumber) byPort.set(cell.portNumber.toUpperCase(), cell);
    if (cell.pcName) byPc.set(cell.pcName.toUpperCase(), cell);
  });

  const pick = (row: Record<string, unknown>, candidates: string[]): string => {
    const keys = Object.keys(row);
    for (const cand of candidates) {
      const target = cand.toLowerCase().replace(/[^a-z0-9]/g, '');
      const found = keys.find((k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === target);
      if (found) return cleanCellValue(String(row[found] ?? ''));
    }
    return '';
  };

  const updates: Record<string, WorkstationEditRecord> = {};
  let matched = 0;
  let skipped = 0;

  for (const row of rows) {
    const portVal = pick(row, ['port_number', 'port number', 'port', 'PortNumber']);
    const pcVal = pick(row, ['pc_name', 'pc name', 'pc', 'hostname', 'PCName']);
    const rowIdxRaw = pick(row, ['row', 'grid_row']);
    const colIdxRaw = pick(row, ['col', 'column', 'grid_col']);

    let target: FloorCell | undefined;
    if (portVal && byPort.has(portVal.toUpperCase())) {
      target = byPort.get(portVal.toUpperCase());
    } else if (pcVal && byPc.has(pcVal.toUpperCase())) {
      target = byPc.get(pcVal.toUpperCase());
    } else if (rowIdxRaw !== '' && colIdxRaw !== '') {
      const rr = parseInt(rowIdxRaw, 10);
      const cc = parseInt(colIdxRaw, 10);
      if (!Number.isNaN(rr) && !Number.isNaN(cc)) {
        target = floor.cells.get(makeCellKey(rr, cc));
      }
    }

    if (!target) {
      skipped++;
      continue;
    }

    const nextAssets: AssetRecord = cloneAssets(target.assets);
    const applyAsset = (key: keyof AssetRecord, prefix: string[]) => {
      const serial = pick(row, prefix.map((p) => `${p}_serial`));
      const tag = pick(row, prefix.map((p) => `${p}_tag`).concat(prefix.map((p) => `${p}_asset_tag`)));
      if (serial) nextAssets[key].serial = clampString(serial, VALIDATION_LIMITS.assetFieldMaxLength);
      if (tag) nextAssets[key].tag = clampString(tag, VALIDATION_LIMITS.assetFieldMaxLength);
    };

    applyAsset('cpu', ['cpu']);
    applyAsset('monitor1', ['monitor1', 'monitor_1', 'mon1']);
    applyAsset('monitor2', ['monitor2', 'monitor_2', 'mon2']);
    applyAsset('headset', ['headset']);
    applyAsset('mouse', ['mouse']);
    applyAsset('keyboard', ['keyboard', 'kbd']);

    const zoneVal = pick(row, ['zone', 'room', 'area']);
    const notesVal = pick(row, ['notes', 'remarks', 'comment']);
    const headsetModelVal = pick(row, ['headset_model', 'headset model', 'headsetModel']);
    const resolvedHeadsetModel = headsetModelVal
      ? clampString(headsetModelVal, VALIDATION_LIMITS.headsetModelMaxLength)
      : target.headsetModel
        ? clampString(target.headsetModel, VALIDATION_LIMITS.headsetModelMaxLength)
        : undefined;
    const rawColor = pick(row, ['custom_color', 'custom color', 'color', 'highlight']);
    const customColor = rawColor ? normalizeHexColor(rawColor) : normalizeHexColor(target.customColor);
    const rawType = pick(row, ['station_type', 'station type', 'port_type', 'type', 'purpose']).toLowerCase();
    let stationType: StationType = normalizeStationType(target.stationType);
    if (rawType) {
      if (isValidStationType(rawType)) stationType = rawType;
      else if (/support|tl|qa|sup|lead|admin|manager/.test(rawType)) stationType = 'support';
      else if (/print/.test(rawType)) stationType = 'printer';
      else if (/board|meeting|conf|av/.test(rawType)) stationType = 'boardroom';
      else if (/net|ap|wifi|switch|drop|patch/.test(rawType)) stationType = 'network';
      else if (/other|reserv|misc/.test(rawType)) stationType = 'other';
      else if (/agent|work|desk|pc|seat/.test(rawType)) stationType = 'agent';
    }

    updates[target.key] = {
      row: target.row,
      col: target.col,
      portNumber: clampString(portVal || target.portNumber, VALIDATION_LIMITS.portNumberMaxLength),
      pcName: clampString(pcVal || target.pcName, VALIDATION_LIMITS.pcNameMaxLength),
      stationType,
      ...(customColor ? { customColor } : {}),
      ...(resolvedHeadsetModel ? { headsetModel: resolvedHeadsetModel } : {}),
      zone: clampString(zoneVal || target.zone, VALIDATION_LIMITS.zoneMaxLength),
      notes: clampString(notesVal || target.notes, VALIDATION_LIMITS.notesMaxLength),
      assets: nextAssets,
      updatedAt: new Date().toISOString(),
    };
    matched++;
  }

  return { updates, matched, skipped };
}

// --- Coordinate-Free Multi-Line Headset Map Importer ---

export interface HeadsetImportMatch {
  cellKey: string;
  row: number;
  col: number;
  portNumber: string;
  pcName: string;
  headsetSerial: string;
  headsetModel: string;
  previousSerial: string;
  previousModel: string;
  cellRef: string;
}

export interface HeadsetImportDuplicate {
  portNumber: string;
  count: number;
  serials: string[];
  cellRefs: string[];
}

export interface HeadsetImportUnmatched {
  portNumber: string;
  headsetSerial: string;
  headsetModel: string;
  cellRef: string;
}

export interface HeadsetImportFlaggedModel {
  portNumber: string;
  headsetSerial: string;
  suspiciousValue: string;
  cellRef: string;
}

export interface HeadsetImportPreview {
  fileName: string;
  sheetName: string;
  mode: 'multiline' | 'tabular';
  matched: HeadsetImportMatch[];
  missingModelCount: number;
  flaggedSerialModels: HeadsetImportFlaggedModel[];
  duplicates: HeadsetImportDuplicate[];
  unmatched: HeadsetImportUnmatched[];
  skippedSingleLine: number;
  totalParsedEntries: number;
}

interface ParsedHeadsetEntry {
  rawPort: string;
  normalizedPort: string;
  headsetSerial: string;
  headsetModel: string;
  cellRef: string;
}

function indexToExcelCol(colIdx: number): string {
  let s = '';
  let n = colIdx + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function formatNumberWithExcelNumFmt(num: number, numFmt?: string): string {
  const raw = String(num);
  // Preserve explicit zero-padding formats like "00000000000"
  if (typeof numFmt === 'string' && /^0+$/.test(numFmt.trim()) && Number.isInteger(num) && num >= 0) {
    return raw.padStart(numFmt.trim().length, '0');
  }
  return raw;
}

function extractExcelJSCellMultilineText(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val == null) return '';
  if (typeof val === 'string') {
    return val.replace(/^\uFEFF/, '').replace(/\u00A0/g, ' ');
  }
  if (typeof val === 'number') {
    return formatNumberWithExcelNumFmt(val, cell.numFmt);
  }
  if (typeof val === 'boolean') {
    return String(val);
  }
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText
        .map((part) => part.text)
        .join('')
        .replace(/^\uFEFF/, '')
        .replace(/\u00A0/g, ' ');
    }
    if ('text' in val && val.text != null) {
      return String(val.text).replace(/^\uFEFF/, '').replace(/\u00A0/g, ' ');
    }
    if ('result' in val && val.result != null) {
      if (typeof val.result === 'number') {
        return formatNumberWithExcelNumFmt(val.result, cell.numFmt);
      }
      return String(val.result).replace(/^\uFEFF/, '').replace(/\u00A0/g, ' ');
    }
  }
  return String(cell.text || '').replace(/^\uFEFF/, '').replace(/\u00A0/g, ' ');
}

function parseCSVMultilineCells(text: string): string[][] {
  const stripped = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    const next = stripped[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.replace(/\u00A0/g, ' '));
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field.replace(/\u00A0/g, ' '));
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field.replace(/\u00A0/g, ' '));
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\u00A0/g, ' '));
    rows.push(row);
  }
  return rows;
}

function parseMultilineHeadsetCell(raw: string): {
  portNumber: string;
  headsetSerial: string;
  headsetModel: string;
} | null {
  const lines = raw
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/\u00A0/g, ' ').trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) return null;

  const portNumber = clampString(lines[0], VALIDATION_LIMITS.portNumberMaxLength);
  const headsetSerial = clampString(String(lines[1]), VALIDATION_LIMITS.assetFieldMaxLength);
  const headsetModel =
    lines.length >= 3 ? clampString(lines[2], VALIDATION_LIMITS.headsetModelMaxLength) : '';

  if (!portNumber || !headsetSerial) return null;
  return { portNumber, headsetSerial, headsetModel };
}

function buildHeadsetImportPreview(params: {
  fileName: string;
  sheetName: string;
  mode: 'multiline' | 'tabular';
  entries: ParsedHeadsetEntry[];
  skippedSingleLine: number;
  floor: FloorPlan;
}): HeadsetImportPreview {
  const { fileName, sheetName, mode, entries, skippedSingleLine, floor } = params;

  const byPort = new Map<string, FloorCell>();
  floor.cells.forEach((cell) => {
    if (cell.kind !== 'workstation') return;
    const norm = cell.portNumber.trim().toUpperCase();
    if (norm) byPort.set(norm, cell);
  });

  // Track duplicates across the sheet by normalized port_number
  const occurrencesByPort = new Map<string, ParsedHeadsetEntry[]>();
  for (const entry of entries) {
    const list = occurrencesByPort.get(entry.normalizedPort) || [];
    list.push(entry);
    occurrencesByPort.set(entry.normalizedPort, list);
  }

  const duplicates: HeadsetImportDuplicate[] = [];
  const matched: HeadsetImportMatch[] = [];
  const unmatched: HeadsetImportUnmatched[] = [];
  const flaggedSerialModels: HeadsetImportFlaggedModel[] = [];
  let missingModelCount = 0;

  occurrencesByPort.forEach((list, normalizedPort) => {
    if (list.length > 1) {
      duplicates.push({
        portNumber: list[0].rawPort,
        count: list.length,
        serials: list.map((e) => e.headsetSerial),
        cellRefs: list.map((e) => e.cellRef),
      });
    }

    // Use the latest occurrence if duplicated
    const chosen = list[list.length - 1];
    // Safeguard: never auto-accept pure long numeric serials (8+ digits) as a headsetModel
    let cleanModel = chosen.headsetModel;
    if (cleanModel && looksLikeSerialNumber(cleanModel)) {
      flaggedSerialModels.push({
        portNumber: chosen.rawPort,
        headsetSerial: String(chosen.headsetSerial),
        suspiciousValue: cleanModel,
        cellRef: chosen.cellRef,
      });
      cleanModel = '';
    }

    const target = byPort.get(normalizedPort);
    if (target) {
      if (!cleanModel) missingModelCount++;
      matched.push({
        cellKey: target.key,
        row: target.row,
        col: target.col,
        portNumber: target.portNumber,
        pcName: target.pcName,
        headsetSerial: String(chosen.headsetSerial),
        headsetModel: cleanModel,
        previousSerial: target.assets.headset.serial || '',
        previousModel: target.headsetModel || '',
        cellRef: chosen.cellRef,
      });
    } else {
      unmatched.push({
        portNumber: chosen.rawPort,
        headsetSerial: String(chosen.headsetSerial),
        headsetModel: cleanModel,
        cellRef: chosen.cellRef,
      });
    }
  });

  matched.sort((a, b) => a.row - b.row || a.col - b.col);
  duplicates.sort((a, b) => a.portNumber.localeCompare(b.portNumber));
  unmatched.sort((a, b) => a.portNumber.localeCompare(b.portNumber));
  flaggedSerialModels.sort((a, b) => a.portNumber.localeCompare(b.portNumber));

  return {
    fileName,
    sheetName,
    mode,
    matched,
    missingModelCount,
    flaggedSerialModels,
    duplicates,
    unmatched,
    skippedSingleLine,
    totalParsedEntries: entries.length,
  };
}

function tryExtractTabularHeadsetEntries(
  grid: string[][],
  sheetPrefix: string
): ParsedHeadsetEntry[] | null {
  let headerRowIdx = -1;
  let portColIdx = -1;
  let serialColIdx = -1;
  let modelColIdx = -1;

  const normKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

  for (let r = 0; r < Math.min(grid.length, 10); r++) {
    const row = grid[r] || [];
    let pCol = -1;
    let sCol = -1;
    let mCol = -1;
    for (let c = 0; c < row.length; c++) {
      const k = normKey(String(row[c] ?? ''));
      if (pCol === -1 && (k === 'portnumber' || k === 'port' || k === 'jack' || k === 'drop')) {
        pCol = c;
      } else if (
        sCol === -1 &&
        (k === 'headsetserial' || k === 'headsetsn' || k === 'serialnumber' || k === 'serial')
      ) {
        sCol = c;
      } else if (mCol === -1 && (k === 'headsetmodel' || k === 'model')) {
        mCol = c;
      }
    }
    if (pCol !== -1 && sCol !== -1) {
      headerRowIdx = r;
      portColIdx = pCol;
      serialColIdx = sCol;
      modelColIdx = mCol;
      break;
    }
  }

  if (headerRowIdx === -1) return null;

  const entries: ParsedHeadsetEntry[] = [];
  for (let r = headerRowIdx + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const rawPort = clampString(String(row[portColIdx] ?? ''), VALIDATION_LIMITS.portNumberMaxLength);
    const serial = clampString(String(row[serialColIdx] ?? ''), VALIDATION_LIMITS.assetFieldMaxLength);
    const model =
      modelColIdx !== -1
        ? clampString(String(row[modelColIdx] ?? ''), VALIDATION_LIMITS.headsetModelMaxLength)
        : '';
    if (!rawPort || !serial) continue;
    entries.push({
      rawPort,
      normalizedPort: rawPort.trim().toUpperCase(),
      headsetSerial: serial,
      headsetModel: model,
      cellRef: `${sheetPrefix}Row ${r + 1}`,
    });
  }
  return entries.length > 0 ? entries : null;
}

export async function parseHeadsetMapFile(
  file: File,
  floor: FloorPlan
): Promise<HeadsetImportPreview> {
  const ext = file.name.toLowerCase().split('.').pop();
  const sheets: { name: string; grid: string[][] }[] = [];

  if (ext === 'csv') {
    const text = await file.text();
    const grid = parseCSVMultilineCells(text);
    sheets.push({ name: file.name, grid });
  } else if (ext === 'xlsx') {
    const buffer = await file.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    wb.eachSheet((ws) => {
      const grid: string[][] = [];
      for (let r = 1; r <= ws.rowCount; r++) {
        const row = ws.getRow(r);
        const out: string[] = [];
        for (let c = 1; c <= ws.columnCount; c++) {
          const cell = row.getCell(c);
          out.push(extractExcelJSCellMultilineText(cell));
        }
        grid.push(out);
      }
      if (grid.length > 0) sheets.push({ name: ws.name.trim(), grid });
    });
  } else if (ext === 'xls') {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      const aoa = XLSX.utils.sheet_to_json<string[]>(ws, {
        header: 1,
        defval: '',
        raw: false,
      });
      sheets.push({
        name,
        grid: aoa.map((r) => r.map((v) => String(v ?? '').replace(/\u00A0/g, ' '))),
      });
    }
  } else {
    throw new Error('Unsupported file format. Please upload an .xlsx, .xls, or .csv file.');
  }

  if (sheets.length === 0) {
    throw new Error('No worksheets or rows found in the uploaded file.');
  }

  const multilineEntries: ParsedHeadsetEntry[] = [];
  let skippedSingleLine = 0;
  const multiSheet = sheets.length > 1;

  for (const sheet of sheets) {
    const sheetPrefix = multiSheet ? `${sheet.name}!` : '';
    for (let r = 0; r < sheet.grid.length; r++) {
      const row = sheet.grid[r] || [];
      for (let c = 0; c < row.length; c++) {
        const raw = row[c];
        if (!raw || !raw.trim()) continue;
        const parsed = parseMultilineHeadsetCell(raw);
        const ref = `${sheetPrefix}${indexToExcelCol(c)}${r + 1}`;
        if (!parsed) {
          skippedSingleLine++;
          continue;
        }
        multilineEntries.push({
          rawPort: parsed.portNumber,
          normalizedPort: parsed.portNumber.trim().toUpperCase(),
          headsetSerial: String(parsed.headsetSerial),
          headsetModel: parsed.headsetModel,
          cellRef: ref,
        });
      }
    }
  }

  const sheetSummaryName = multiSheet ? `${sheets.length} sheets` : sheets[0].name;

  if (multilineEntries.length > 0) {
    return buildHeadsetImportPreview({
      fileName: file.name,
      sheetName: sheetSummaryName,
      mode: 'multiline',
      entries: multilineEntries,
      skippedSingleLine,
      floor,
    });
  }

  // Fallback: handle tabular CSV/XLSX (e.g., exported Asset Details with port_number & headset_serial)
  for (const sheet of sheets) {
    const sheetPrefix = multiSheet ? `${sheet.name}!` : '';
    const tabular = tryExtractTabularHeadsetEntries(sheet.grid, sheetPrefix);
    if (tabular && tabular.length > 0) {
      return buildHeadsetImportPreview({
        fileName: file.name,
        sheetName: sheet.name,
        mode: 'tabular',
        entries: tabular,
        skippedSingleLine: 0,
        floor,
      });
    }
  }

  throw new Error(
    'No multi-line headset cells found. Format each cell as: Line 1 = port number, Line 2 = headset serial, Line 3 (optional) = model.'
  );
}

/**
 * Builds non-destructive workstation updates merging ONLY headsetSerial and headsetModel
 * while leaving pcName, stationType, customColor, zone, notes, and all other assets intact.
 */
export function buildHeadsetMergeUpdates(
  preview: HeadsetImportPreview,
  floor: FloorPlan
): Record<string, WorkstationEditRecord> {
  const now = new Date().toISOString();
  const updates: Record<string, WorkstationEditRecord> = {};

  for (const match of preview.matched) {
    const existing = floor.cells.get(match.cellKey);
    if (!existing) continue;

    const nextAssets = cloneAssets(existing.assets);
    nextAssets.headset.serial = clampString(
      String(match.headsetSerial),
      VALIDATION_LIMITS.assetFieldMaxLength
    );

    const customHex = normalizeHexColor(existing.customColor);
    const resolvedModel = match.headsetModel
      ? clampString(match.headsetModel, VALIDATION_LIMITS.headsetModelMaxLength)
      : existing.headsetModel
        ? clampString(existing.headsetModel, VALIDATION_LIMITS.headsetModelMaxLength)
        : undefined;

    updates[existing.key] = {
      row: existing.row,
      col: existing.col,
      portNumber: existing.portNumber,
      pcName: existing.pcName,
      stationType: existing.stationType,
      ...(customHex ? { customColor: customHex } : {}),
      ...(resolvedModel ? { headsetModel: resolvedModel } : {}),
      zone: existing.zone,
      notes: existing.notes,
      assets: nextAssets,
      updatedAt: now,
    };
  }

  return updates;
}

// --- Export helpers (CSV & multi-sheet XLSX preserving exact floor layout) ---

function buildInventoryRows(floor: FloorPlan): Record<string, string | number>[] {
  const workstations: FloorCell[] = [];
  floor.cells.forEach((cell) => {
    if (cell.kind === 'workstation') workstations.push(cell);
  });
  workstations.sort((a, b) => a.row - b.row || a.col - b.col);

  return workstations.map((ws) => {
    const out: Record<string, string | number> = {
      row: ws.row,
      col: ws.col,
      port_number: ws.portNumber,
      pc_name: ws.pcName,
      zone: ws.zone,
      station_type: ws.stationType,
      status: isWorkstationStationType(ws.stationType) ? ws.status : 'reserved',
      custom_color: ws.customColor || '',
      notes: ws.notes,
    };
    for (const f of ASSET_FIELDS) {
      out[`${f.key}_serial`] = String(ws.assets[f.key].serial ?? '');
      if (f.key === 'headset') {
        out.headset_model = ws.headsetModel || '';
      }
      out[`${f.key}_tag`] = String(ws.assets[f.key].tag ?? '');
    }
    return out;
  });
}

function buildGridMatrix(floor: FloorPlan, mode: 'port' | 'pc'): string[][] {
  const matrix: string[][] = Array.from({ length: floor.rowCount }, () =>
    Array.from({ length: floor.colCount }, () => '')
  );
  floor.cells.forEach((cell) => {
    if (cell.row < 0 || cell.col < 0 || cell.row >= floor.rowCount || cell.col >= floor.colCount) {
      return;
    }
    if (cell.kind === 'workstation') {
      matrix[cell.row][cell.col] = mode === 'port' ? cell.portNumber : cell.pcName;
    } else if (cell.label) {
      matrix[cell.row][cell.col] = cell.label;
    }
  });
  return matrix;
}

export function exportFloorAsCSV(floor: FloorPlan): void {
  const rows = buildInventoryRows(floor);
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeId(floor.name)}-asset-inventory.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function toExcelARGB(hex?: string, fallback = 'FF0F172A'): string {
  if (!hex) return fallback;
  const clean = hex.replace('#', '').trim().toUpperCase();
  if (clean.length === 6) return `FF${clean}`;
  if (clean.length === 8) return clean;
  return fallback;
}

function getStationTypeExcelColors(stationType: StationType): { fill: string; font: string } {
  switch (stationType) {
    case 'support':
      return { fill: 'FF4F46E5', font: 'FFFFFFFF' }; // solid indigo-600
    case 'printer':
      return { fill: 'FF2563EB', font: 'FFFFFFFF' }; // solid blue-600
    case 'boardroom':
      return { fill: 'FF7C3AED', font: 'FFFFFFFF' }; // solid purple-600
    case 'network':
      return { fill: 'FF0D9488', font: 'FFFFFFFF' }; // solid teal-600
    case 'other':
      return { fill: 'FF334155', font: 'FFFFFFFF' }; // solid slate-700
    default:
      return { fill: 'FF475569', font: 'FFFFFFFF' }; // solid slate-600
  }
}

const LIGHT_GRID_BORDER: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: 'FFCBD5E1' },
};

export async function exportFloorAsStyledXLSX(
  floor: FloorPlan,
  displayMode: DisplayMode
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FloorGrid IT';
  wb.created = new Date();

  // Sheet 1: Visual Floor Plan matching UI layout, custom/status colors & merges
  const ws = wb.addWorksheet('Floor Plan', {
    views: [{ showGridLines: true }],
  });

  const colWidth = displayMode === 'port' ? 13 : 18;
  const rowHeight = displayMode === 'headset' ? 42 : displayMode === 'both' ? 30 : 20;

  for (let c = 1; c <= floor.colCount; c++) {
    ws.getColumn(c).width = colWidth;
  }
  for (let r = 1; r <= floor.rowCount; r++) {
    ws.getRow(r).height = rowHeight;
  }

  // Apply cell contents, colors, and clean light gridlines
  floor.cells.forEach((cell) => {
    if (cell.row < 0 || cell.col < 0 || cell.row >= floor.rowCount || cell.col >= floor.colCount) {
      return;
    }
    if (cell.hiddenByMerge) return;

    const exCell = ws.getCell(cell.row + 1, cell.col + 1);
    if (cell.kind === 'workstation' || cell.kind === 'zone' || cell.kind === 'structural') {
      exCell.border = {
        top: LIGHT_GRID_BORDER,
        right: LIGHT_GRID_BORDER,
        bottom: LIGHT_GRID_BORDER,
        left: LIGHT_GRID_BORDER,
      };
    }

    exCell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };

    if (cell.kind === 'workstation') {
      const isNonWorkstation = !isWorkstationStationType(cell.stationType);
      const fallbackTag = cell.notes || getStationTypeShortLabel(cell.stationType);
      const headsetSerial = (cell.assets.headset.serial || '').trim();
      const headsetModelText = (cell.headsetModel || '').trim();
      const headsetLines = [
        cell.portNumber || '—',
        headsetSerial || (isNonWorkstation ? fallbackTag : 'No HS'),
        ...(headsetModelText ? [headsetModelText] : []),
      ];
      const text =
        displayMode === 'port'
          ? cell.portNumber || cell.pcName || (isNonWorkstation ? fallbackTag : '')
          : displayMode === 'pc'
            ? cell.pcName || (isNonWorkstation ? fallbackTag : cell.portNumber) || ''
            : displayMode === 'headset'
              ? headsetLines.join('\n')
              : isNonWorkstation
                ? [cell.portNumber || '—', cell.pcName || fallbackTag].join('\n')
                : [cell.portNumber || '—', cell.pcName || 'Vacant'].join('\n');
      exCell.value = text;
      if (displayMode === 'headset') {
        exCell.numFmt = '@';
      }

      const customHex = normalizeHexColor(cell.customColor);
      let fillHex: string;
      let fontHex: string;
      if (customHex) {
        fillHex = toExcelARGB(customHex);
        fontHex = toExcelARGB(getContrastTextColor(customHex), 'FF0F172A');
      } else if (isNonWorkstation) {
        const colors = getStationTypeExcelColors(cell.stationType);
        fillHex = colors.fill;
        fontHex = colors.font;
      } else {
        fillHex =
          cell.status === 'complete'
            ? 'FF16A34A' // solid green-600
            : cell.status === 'missing'
              ? 'FFD97706' // solid amber-600
              : 'FF475569'; // solid slate-600
        fontHex = 'FFFFFFFF';
      }

      exCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: fillHex },
      };
      exCell.font = {
        name: 'Calibri',
        size: displayMode === 'both' || displayMode === 'headset' ? 8 : 9,
        bold: true,
        color: { argb: fontHex },
      };
    } else if (cell.kind === 'zone') {
      exCell.value = cell.label;
      const customHex = normalizeHexColor(cell.customColor);
      exCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: customHex ? toExcelARGB(customHex) : 'FF334155' },
      };
      exCell.font = {
        name: 'Calibri',
        size: 9,
        bold: true,
        color: { argb: customHex ? toExcelARGB(getContrastTextColor(customHex), 'FF0F172A') : 'FFFFFFFF' },
      };
    } else if (cell.kind === 'structural') {
      exCell.value = cell.label;
      const customHex = normalizeHexColor(cell.customColor);
      exCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: customHex ? toExcelARGB(customHex) : 'FF64748B' },
      };
      exCell.font = {
        name: 'Calibri',
        size: 8,
        italic: true,
        bold: true,
        color: { argb: customHex ? toExcelARGB(getContrastTextColor(customHex), 'FF0F172A') : 'FFFFFFFF' },
      };
    } else if (cell.kind === 'capacity') {
      exCell.value = Number(cell.label) || cell.label;
      const customHex = normalizeHexColor(cell.customColor);
      if (customHex) {
        exCell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: toExcelARGB(customHex) },
        };
      }
      exCell.font = {
        name: 'Calibri',
        size: 8,
        color: { argb: customHex ? toExcelARGB(getContrastTextColor(customHex), 'FF0F172A') : 'FF94A3B8' },
      };
    } else if (cell.kind === 'note' && cell.label) {
      exCell.value = cell.label;
      const customHex = normalizeHexColor(cell.customColor);
      if (customHex) {
        exCell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: toExcelARGB(customHex) },
        };
      }
      exCell.font = {
        name: 'Calibri',
        size: 8,
        italic: true,
        color: { argb: customHex ? toExcelARGB(getContrastTextColor(customHex), 'FF0F172A') : 'FF64748B' },
      };
    } else {
      const customHex = normalizeHexColor(cell.customColor);
      if (customHex) {
        exCell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: toExcelARGB(customHex) },
        };
      }
    }

    // Apply merged zone headers
    if ((cell.rowSpan && cell.rowSpan > 1) || (cell.colSpan && cell.colSpan > 1)) {
      const er = Math.min(floor.rowCount, cell.row + (cell.rowSpan || 1));
      const ec = Math.min(floor.colCount, cell.col + (cell.colSpan || 1));
      if (er > cell.row + 1 || ec > cell.col + 1) {
        try {
          ws.mergeCells(cell.row + 1, cell.col + 1, er, ec);
        } catch {
          // Ignore overlapping merge conflicts gracefully
        }
      }
    }
  });

  // Sheet 2: Asset Details with full Serial Numbers & Asset Tags
  const detailsWs = wb.addWorksheet('Asset Details', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const headers: { header: string; key: string; width: number }[] = [
    { header: 'Row', key: 'row', width: 8 },
    { header: 'Col', key: 'col', width: 8 },
    { header: 'Port Number', key: 'port_number', width: 16 },
    { header: 'PC Name', key: 'pc_name', width: 22 },
    { header: 'Zone', key: 'zone', width: 22 },
    { header: 'Station Type', key: 'station_type', width: 15 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Custom Color', key: 'custom_color', width: 14 },
    { header: 'Notes', key: 'notes', width: 28 },
  ];
  for (const f of ASSET_FIELDS) {
    headers.push({ header: `${f.label} Serial`, key: `${f.key}_serial`, width: 20 });
    if (f.key === 'headset') {
      headers.push({ header: 'Headset Model', key: 'headset_model', width: 16 });
    }
    headers.push({ header: `${f.label} Asset Tag`, key: `${f.key}_tag`, width: 18 });
  }
  detailsWs.columns = headers;

  const headerRow = detailsWs.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    cell.font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const inventoryRows = buildInventoryRows(floor);
  inventoryRows.forEach((rec) => {
    const row = detailsWs.addRow(rec);

    // Enforce Text (@) format on all serial & asset tag cells so leading zeros survive in Excel
    for (const f of ASSET_FIELDS) {
      const serialCell = row.getCell(`${f.key}_serial`);
      serialCell.value = String(rec[`${f.key}_serial`] ?? '');
      serialCell.numFmt = '@';
      const tagCell = row.getCell(`${f.key}_tag`);
      tagCell.value = String(rec[`${f.key}_tag`] ?? '');
      tagCell.numFmt = '@';
    }

    const stationType = normalizeStationType(rec.station_type);
    const status = String(rec.status || '');
    const customHex = normalizeHexColor(rec.custom_color);
    const typeCell = row.getCell('station_type');
    typeCell.alignment = { horizontal: 'center', vertical: 'middle' };

    if (customHex) {
      const colorCell = row.getCell('custom_color');
      colorCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: toExcelARGB(customHex) },
      };
      colorCell.font = {
        name: 'Calibri',
        size: 9,
        bold: true,
        color: { argb: toExcelARGB(getContrastTextColor(customHex), 'FF0F172A') },
      };
      colorCell.alignment = { horizontal: 'center', vertical: 'middle' };
    }

    const statusCell = row.getCell('status');
    if (stationType === 'support') {
      const supportColors = getStationTypeExcelColors('support');
      typeCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: supportColors.fill },
      };
      typeCell.font = {
        name: 'Calibri',
        size: 9,
        bold: true,
        color: { argb: supportColors.font },
      };
    }

    if (!isWorkstationStationType(stationType)) {
      const colors = getStationTypeExcelColors(stationType);
      typeCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: colors.fill },
      };
      typeCell.font = {
        name: 'Calibri',
        size: 9,
        bold: true,
        color: { argb: colors.font },
      };
      statusCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: colors.fill },
      };
      statusCell.font = {
        name: 'Calibri',
        size: 9,
        bold: true,
        color: { argb: colors.font },
      };
    } else {
      statusCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: {
          argb:
            status === 'complete'
              ? 'FF16A34A'
              : status === 'missing'
                ? 'FFD97706'
                : 'FF475569',
        },
      };
      statusCell.font = {
        name: 'Calibri',
        size: 9,
        bold: true,
        color: { argb: 'FFFFFFFF' },
      };
    }
    statusCell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeId(floor.name)}-floor-plan.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportFloorAsXLSX(floor: FloorPlan): void {
  const wb = XLSX.utils.book_new();
  const invWs = XLSX.utils.json_to_sheet(buildInventoryRows(floor));
  XLSX.utils.book_append_sheet(wb, invWs, 'Asset Inventory');

  const portWs = XLSX.utils.aoa_to_sheet(buildGridMatrix(floor, 'port'));
  XLSX.utils.book_append_sheet(wb, portWs, 'Port Number Grid');

  const pcWs = XLSX.utils.aoa_to_sheet(buildGridMatrix(floor, 'pc'));
  XLSX.utils.book_append_sheet(wb, pcWs, 'PC Name Grid');

  XLSX.writeFile(wb, `${sanitizeId(floor.name)}-floor-plan.xlsx`);
}

export function exportSelectedCellsAsCSV(
  items: { floorName: string; cell: FloorCell }[],
  filenamePrefix = 'selected-stations'
): void {
  const escapeCsv = (val: string) => {
    const str = String(val ?? '');
    if (str.includes('"') || str.includes(',') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = [
    'floor',
    'row',
    'col',
    'port_number',
    'pc_name',
    'station_type',
    'status',
    'zone',
    'headset_serial',
    'headset_model',
    'headset_tag',
    'notes',
  ];

  const lines = [headers.join(',')];
  const sorted = [...items].sort(
    (a, b) =>
      a.floorName.localeCompare(b.floorName) ||
      a.cell.row - b.cell.row ||
      a.cell.col - b.cell.col
  );

  for (const { floorName, cell } of sorted) {
    lines.push(
      [
        escapeCsv(floorName),
        String(cell.row + 1),
        String(cell.col + 1),
        escapeCsv(cell.portNumber),
        escapeCsv(cell.pcName),
        escapeCsv(cell.stationType),
        escapeCsv(cell.status),
        escapeCsv(cell.zone),
        escapeCsv(cell.assets.headset.serial),
        escapeCsv(cell.headsetModel || ''),
        escapeCsv(cell.assets.headset.tag),
        escapeCsv(cell.notes),
      ].join(',')
    );
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeId(filenamePrefix)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
