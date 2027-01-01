import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { FileSpreadsheet, Loader2, RotateCcw, Upload, X } from 'lucide-react';
import { AlignLayersModal } from './components/AlignLayersModal';
import { AuthGate } from './components/AuthGate';
import { BulkEditDrawer, type AffectedFloorSummary } from './components/BulkEditDrawer';
import { CloudErrorBanner } from './components/CloudErrorBanner';
import { FloorGrid } from './components/FloorGrid';
import { DeleteFloorModal, RenameFloorModal } from './components/FloorModals';
import { ImportModal } from './components/ImportModal';
import { ManageModelsModal, type HeadsetModelEntry } from './components/ManageModelsModal';
import { SelectionBar } from './components/SelectionBar';
import { SummaryStrip } from './components/SummaryStrip';
import { Toolbar, type SearchMatchBreakdown } from './components/Toolbar';
import { TopBar } from './components/TopBar';
import { WorkstationDrawer } from './components/WorkstationDrawer';
import {
  ASSET_FIELDS,
  PRESET_HEADSET_MODELS,
  VALIDATION_LIMITS,
  type AlignmentOffset,
  type BulkCellPatch,
  type BulkEditableField,
  type BulkUndoFloorSnapshot,
  type BulkUndoSnapshot,
  type DisplayMode,
  type FloorCell,
  type FloorPlan,
  type PeripheralFilterKey,
  type RawFloorLayer,
  type StatusFilter,
  type WorkstationEditRecord,
  cellMatchesMissingPeripheralFilter,
  clampString,
  getMissingPeripheralsForCell,
  getStationTypeLabel,
  isWorkstationStationType,
  looksLikeSerialNumber,
  makeCellKey,
  makeSelectionId,
  normalizeHexColor,
  parseSelectionId,
} from './types/floorplan';
import {
  BUNDLED_FLOORS,
  type ImportWorkbookOptions,
  buildFloorPlan,
  cloneAssets,
  exportFloorAsCSV,
  exportFloorAsStyledXLSX,
  exportSelectedCellsAsCSV,
  importWorkbookFiles,
  loadBundledFloor,
  parseBulkAssetFile,
} from './utils/excelParser';
import {
  auth,
  firebaseStartupError,
  parseCloudError,
  signInWithGoogle,
  signOutUser,
  testConnection,
  type ParsedCloudError,
} from './services/firebase';
import {
  type CloudFloorMeta,
  applyBulkPatchToEditRecord,
  deleteCloudFloor,
  fetchSharedFloorEdits,
  migrateLegacyUserFloorsToShared,
  patchCloudFloorCells,
  saveCloudBulkEdits,
  saveCloudWorkstationEdit,
  subscribeSharedFloorEdits,
  subscribeSharedFloors,
  upsertCloudFloorMeta,
} from './services/floorplanRepository';

const EMPTY_LAYER: RawFloorLayer = { rows: [], rowCount: 0, colCount: 0 };
const HIDDEN_PRESET_MODELS_KEY = 'floorgrid-hidden-preset-models';
const CUSTOM_HEADSET_MODELS_KEY = 'floorgrid-custom-headset-models';

function readStoredModelList(storageKey: string, lowercase = false): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed
          .filter((v): v is string => typeof v === 'string')
          .map((v) => (lowercase ? v.trim().toLowerCase() : v.trim()))
          .filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function readHiddenPresetModels(): string[] {
  return readStoredModelList(HIDDEN_PRESET_MODELS_KEY, true);
}

function readCustomHeadsetModels(): string[] {
  return readStoredModelList(CUSTOM_HEADSET_MODELS_KEY, false);
}

function parsePortPrefixAndNumber(raw: string): { prefix: string; num: number } | null {
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned) return null;
  const match = cleaned.match(/^([A-Z]*-*)(\d+)$/);
  if (!match) return null;
  const num = parseInt(match[2], 10);
  if (Number.isNaN(num)) return null;
  return { prefix: match[1].replace(/-+$/, ''), num };
}

function cellMatchesPortRange(
  portNumber: string,
  minNum: number,
  maxNum: number,
  prefixFilter: string
): boolean {
  const raw = portNumber.trim().toUpperCase();
  if (!raw) return false;
  // Handle single or slash/hyphen-combined port labels like D-145 or D-549/548
  const primaryMatch = raw.match(/^([A-Z]*)-*/);
  const leadingPrefix = (primaryMatch?.[1] || '').toUpperCase();
  if (prefixFilter && leadingPrefix !== prefixFilter) return false;

  const numbers = raw.match(/\d+/g);
  if (!numbers) return false;
  return numbers.some((token) => {
    const val = parseInt(token, 10);
    return !Number.isNaN(val) && val >= minNum && val <= maxNum;
  });
}

function cellToFallbackEdit(cell: FloorCell, updatedAt: string): WorkstationEditRecord {
  const customHex = normalizeHexColor(cell.customColor);
  const headsetModel = cell.headsetModel
    ? clampString(cell.headsetModel, VALIDATION_LIMITS.headsetModelMaxLength)
    : undefined;
  return {
    row: cell.row,
    col: cell.col,
    portNumber: cell.portNumber,
    pcName: cell.pcName,
    stationType: cell.stationType,
    ...(customHex ? { customColor: customHex } : {}),
    ...(headsetModel ? { headsetModel } : {}),
    zone: cell.zone,
    notes: cell.notes,
    assets: cloneAssets(cell.assets),
    updatedAt,
  };
}

/**
 * Snapshots ONLY the fields being patched, normalizing any missing/empty values
 * to `null` (never `undefined`) so Undo restores Firestore cleanly.
 */
function snapshotPatchedFields(cell: FloorCell, fields: BulkEditableField[]): BulkCellPatch {
  const snap: BulkCellPatch = {};
  for (const field of fields) {
    switch (field) {
      case 'stationType':
        snap.stationType = cell.stationType;
        break;
      case 'customColor':
        snap.customColor = normalizeHexColor(cell.customColor) ?? null;
        break;
      case 'zone':
        snap.zone = cell.zone ? cell.zone : null;
        break;
      case 'headsetModel':
        snap.headsetModel = cell.headsetModel ? cell.headsetModel : null;
        break;
      case 'notes':
        snap.notes = cell.notes ? cell.notes : null;
        break;
    }
  }
  return snap;
}

function extractFloorWorkstationEdits(floor: FloorPlan): Record<string, WorkstationEditRecord> {
  const now = new Date().toISOString();
  const out: Record<string, WorkstationEditRecord> = {};
  floor.cells.forEach((cell) => {
    if (cell.kind !== 'workstation') return;
    const customHex = normalizeHexColor(cell.customColor);
    const headsetModel = cell.headsetModel
      ? clampString(cell.headsetModel, VALIDATION_LIMITS.headsetModelMaxLength)
      : undefined;
    out[cell.key] = {
      row: cell.row,
      col: cell.col,
      portNumber: cell.portNumber,
      pcName: cell.pcName,
      stationType: cell.stationType,
      ...(customHex ? { customColor: customHex } : {}),
      ...(headsetModel ? { headsetModel } : {}),
      zone: cell.zone,
      notes: cell.notes,
      assets: cloneAssets(cell.assets),
      updatedAt: now,
    };
  });
  return out;
}

export default function App() {
  const [floors, setFloors] = useState<FloorPlan[]>([]);
  const [activeFloorId, setActiveFloorId] = useState<string>('');
  const [loadingFloors, setLoadingFloors] = useState(false);
  const [cloudMetas, setCloudMetas] = useState<CloudFloorMeta[]>([]);
  const [cloudEditsByFloor, setCloudEditsByFloor] = useState<
    Record<string, Record<string, WorkstationEditRecord>>
  >({});
  const [defaultBlueprints, setDefaultBlueprints] = useState<Record<string, FloorPlan>>({});
  const [isShowingDefaults, setIsShowingDefaults] = useState(false);
  const [syncRetryNonce, setSyncRetryNonce] = useState(0);

  // Auth & cloud sync state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(Boolean(firebaseStartupError));
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<ParsedCloudError | null>(
    firebaseStartupError ? parseCloudError(firebaseStartupError) : null
  );
  const [syncLabel, setSyncLabel] = useState('Not connected');

  // View controls
  const [displayMode, setDisplayMode] = useState<DisplayMode>('both');
  const [missingPeripheralActive, setMissingPeripheralActive] = useState(false);
  const [selectedPeripherals, setSelectedPeripherals] = useState<PeripheralFilterKey[]>([
    'headset',
  ]);
  const [matchAllPeripherals, setMatchAllPeripherals] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [zoneFilter, setZoneFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [zoom, setZoom] = useState(0.75);

  // Overlays & selection
  const [drawerTarget, setDrawerTarget] = useState<{
    row: number;
    col: number;
    cell: FloorCell | null;
  } | null>(null);
  const [alignOpen, setAlignOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<FloorPlan | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FloorPlan | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDrawerOpen, setBulkDrawerOpen] = useState(false);
  const [manageModelsOpen, setManageModelsOpen] = useState(false);
  const [hiddenPresetModels, setHiddenPresetModels] = useState<string[]>(() =>
    readHiddenPresetModels()
  );
  const [customHeadsetModels, setCustomHeadsetModels] = useState<string[]>(() =>
    readCustomHeadsetModels()
  );
  const [lastBulkUndo, setLastBulkUndo] = useState<BulkUndoSnapshot | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [toast, setToast] = useState<{ message: string; canUndo?: boolean } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const legacyMigrationCheckedRef = useRef<string | null>(null);
  const fetchedEditsIdsRef = useRef<Set<string>>(new Set());
  const defaultBlueprintsLoadedRef = useRef(false);

  const showToast = useCallback(
    (message: string, opts?: { canUndo?: boolean; durationMs?: number }) => {
      setToast({ message, canUndo: Boolean(opts?.canUndo) });
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      const duration = opts?.durationMs ?? (opts?.canUndo ? 12000 : 3200);
      toastTimerRef.current = window.setTimeout(() => setToast(null), duration);
    },
    []
  );

  // Load bundled CSV templates once in memory so we can display them if shared workspace is genuinely empty
  const ensureDefaultBlueprints = useCallback(async (): Promise<Record<string, FloorPlan>> => {
    if (defaultBlueprintsLoadedRef.current && Object.keys(defaultBlueprints).length > 0) {
      return defaultBlueprints;
    }
    const loaded = await Promise.all(BUNDLED_FLOORS.map((cfg) => loadBundledFloor(cfg)));
    const map: Record<string, FloorPlan> = {};
    for (const fp of loaded) map[fp.id] = fp;
    defaultBlueprintsLoadedRef.current = true;
    setDefaultBlueprints(map);
    return map;
  }, [defaultBlueprints]);

  // Test Firestore connectivity once on boot
  useEffect(() => {
    if (firebaseStartupError) return;
    testConnection().then((res) => {
      if (!res.ok && res.error) {
        setCloudError(parseCloudError(res.error));
      }
    });
  }, []);

  // Subscribe to Firebase Auth state (blocks floor plan access until signed in)
  useEffect(() => {
    if (firebaseStartupError || !auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      setAuthError(null);

      if (!currentUser) {
        legacyMigrationCheckedRef.current = null;
        fetchedEditsIdsRef.current.clear();
        setCloudMetas([]);
        setCloudEditsByFloor({});
        setFloors([]);
        setActiveFloorId('');
        setIsShowingDefaults(false);
        setDrawerTarget(null);
        setBulkDrawerOpen(false);
        setManageModelsOpen(false);
        setSelectMode(false);
        setSelectedIds(new Set());
        setLastBulkUndo(null);
        setZoneFilter('');
        setSearchQuery('');
        setMissingPeripheralActive(false);
        setSyncLabel('Signed out');
        setCloudError(null);
      }
    });

    return unsubscribe;
  }, []);

  // Real-time subscription to the SINGLE SHARED team workspace: workspaces/shared/floors
  const uid = user?.uid;
  const emailVerified = Boolean(user?.emailVerified);
  useEffect(() => {
    if (!authReady || !uid) return;

    setLoadingFloors(true);
    setSyncLabel('Syncing shared workspace...');

    if (!emailVerified) {
      setCloudError({
        kind: 'unverified',
        title: 'Google account email not verified',
        message:
          'Cloud Firestore rules require a verified Google email to access the shared team workspace.',
      });
      setLoadingFloors(false);
      setSyncLabel('Email verification required');
      return;
    }

    let cancelled = false;
    const unsubscribe = subscribeSharedFloors(
      async (metas) => {
        if (cancelled) return;

        // If shared workspace is genuinely empty, check once if this user has legacy personal floors to migrate
        if (metas.length === 0) {
          if (legacyMigrationCheckedRef.current !== uid) {
            legacyMigrationCheckedRef.current = uid;
            const migrated = await migrateLegacyUserFloorsToShared(uid);
            if (migrated > 0) {
              if (!cancelled) {
                showToast(
                  `Migrated ${migrated} floor${migrated === 1 ? '' : 's'} into shared team workspace`
                );
              }
              return; // onSnapshot will immediately re-fire with migrated shared floors
            }
          }

          // Shared workspace is genuinely empty: show the 3 default blueprint templates
          const blueprints = await ensureDefaultBlueprints();
          if (cancelled) return;
          setCloudMetas([]);
          setIsShowingDefaults(true);
          setFloors(BUNDLED_FLOORS.map((cfg) => blueprints[cfg.id]).filter(Boolean));
          setActiveFloorId((prev) =>
            prev && BUNDLED_FLOORS.some((b) => b.id === prev) ? prev : BUNDLED_FLOORS[0].id
          );
          setCloudError(null);
          setSyncLabel('Shared workspace · Defaults');
          setLoadingFloors(false);
          return;
        }

        // Shared workspace has floors — display ONLY those shared floors for every account
        setIsShowingDefaults(false);
        setCloudMetas(metas);
        setCloudError(null);
        setSyncLabel('Live · Shared workspace');

        // Ensure bundled CSV base is available only if a shared floor matches a bundled floor ID
        const hasBundledId = metas.some((m) => BUNDLED_FLOORS.some((b) => b.id === m.id));
        if (hasBundledId) {
          ensureDefaultBlueprints().catch(() => {
            // Non-fatal; floor edits still render
          });
        }

        // Fetch edits once for newly discovered floors so summary counts stay accurate before clicking each tab
        const missingIds = metas
          .map((m) => m.id)
          .filter((id) => !fetchedEditsIdsRef.current.has(id));
        if (missingIds.length > 0) {
          missingIds.forEach((id) => fetchedEditsIdsRef.current.add(id));
          try {
            const entries = await Promise.all(
              missingIds.map(async (id) => {
                const edits = await fetchSharedFloorEdits(id);
                return [id, edits] as const;
              })
            );
            if (!cancelled) {
              setCloudEditsByFloor((prev) => {
                const next = { ...prev };
                for (const [id, edits] of entries) {
                  next[id] = edits;
                }
                return next;
              });
            }
          } catch (err) {
            if (!cancelled) {
              setCloudError(parseCloudError(err));
              setSyncLabel('Firestore sync error');
            }
          }
        }

        setLoadingFloors(false);
      },
      (err) => {
        if (cancelled) return;
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore sync error');
        setFloors([]);
        setCloudMetas([]);
        setLoadingFloors(false);
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [authReady, uid, emailVerified, syncRetryNonce, ensureDefaultBlueprints, showToast]);

  // Real-time edits listener for the currently active shared floor (only when it exists in Firestore)
  const cloudFloorIds = useMemo(() => new Set(cloudMetas.map((m) => m.id)), [cloudMetas]);
  useEffect(() => {
    if (!authReady || !uid || !emailVerified || !activeFloorId) return;
    if (!cloudFloorIds.has(activeFloorId)) return;

    const unsubscribe = subscribeSharedFloorEdits(
      activeFloorId,
      (edits) => {
        fetchedEditsIdsRef.current.add(activeFloorId);
        setCloudEditsByFloor((prev) => ({
          ...prev,
          [activeFloorId]: edits,
        }));
      },
      (err) => {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore sync error');
      }
    );

    return unsubscribe;
  }, [authReady, uid, emailVerified, activeFloorId, cloudFloorIds]);

  // Rebuild renderable FloorPlan[] whenever shared metadata, live edits, or base blueprints change
  useEffect(() => {
    if (isShowingDefaults || cloudMetas.length === 0) return;

    const bundledIds = new Set(BUNDLED_FLOORS.map((cfg) => cfg.id));
    const built = cloudMetas.map((meta) => {
      const edits = cloudEditsByFloor[meta.id] || {};
      if (bundledIds.has(meta.id) && defaultBlueprints[meta.id]) {
        const base = defaultBlueprints[meta.id];
        return buildFloorPlan({
          id: meta.id,
          name: meta.name || base.name,
          source: 'bundled',
          portLayer: base.portLayer,
          pcLayer: base.pcLayer,
          offset: meta.offset,
          colorPriority: base.colorPriority,
          edits,
        });
      }

      const sizedEmptyLayer: RawFloorLayer = {
        rows: [],
        rowCount: Math.max(1, meta.rowCount),
        colCount: Math.max(1, meta.colCount),
      };
      return buildFloorPlan({
        id: meta.id,
        name: meta.name || meta.id,
        source: 'uploaded',
        portLayer: sizedEmptyLayer,
        pcLayer: EMPTY_LAYER,
        offset: meta.offset,
        edits,
      });
    });

    setFloors(built);
    setActiveFloorId((prev) =>
      prev && built.some((f) => f.id === prev) ? prev : built[0]?.id || ''
    );
  }, [isShowingDefaults, cloudMetas, cloudEditsByFloor, defaultBlueprints]);

  // Global keyboard shortcuts (Cmd/Ctrl+K search, Escape close overlays)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (manageModelsOpen) setManageModelsOpen(false);
        else if (renameTarget) setRenameTarget(null);
        else if (deleteTarget) setDeleteTarget(null);
        else if (bulkDrawerOpen) setBulkDrawerOpen(false);
        else if (alignOpen) setAlignOpen(false);
        else if (importOpen) setImportOpen(false);
        else if (drawerTarget) setDrawerTarget(null);
        else if (selectMode) setSelectMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    manageModelsOpen,
    renameTarget,
    deleteTarget,
    bulkDrawerOpen,
    alignOpen,
    importOpen,
    drawerTarget,
    selectMode,
  ]);

  const activeFloor = useMemo(
    () => floors.find((f) => f.id === activeFloorId) || floors[0] || null,
    [floors, activeFloorId]
  );

  // Selected keys scoped to active floor (for FloorGrid highlight)
  const selectedKeysForActiveFloor = useMemo(() => {
    const out = new Set<string>();
    if (!activeFloor) return out;
    selectedIds.forEach((id) => {
      const { floorId, cellKey } = parseSelectionId(id);
      if (floorId === activeFloor.id) out.add(cellKey);
    });
    return out;
  }, [selectedIds, activeFloor]);

  const hiddenPresetSet = useMemo(() => new Set(hiddenPresetModels), [hiddenPresetModels]);

  // All saved/detected headset models across ALL shared floors (with station & floor counts)
  const headsetModelEntries = useMemo<HeadsetModelEntry[]>(() => {
    const presetLowerSet = new Set(PRESET_HEADSET_MODELS.map((p) => p.toLowerCase()));
    const byExact = new Map<string, { count: number; floors: Set<string>; isPreset: boolean }>();
    const seenLower = new Set<string>();

    for (const preset of PRESET_HEADSET_MODELS) {
      const lower = preset.toLowerCase();
      if (!hiddenPresetSet.has(lower)) {
        byExact.set(preset, { count: 0, floors: new Set(), isPreset: true });
        seenLower.add(lower);
      }
    }

    for (const custom of customHeadsetModels) {
      const trimmed = custom.trim();
      const lower = trimmed.toLowerCase();
      if (!trimmed || seenLower.has(lower)) continue;
      byExact.set(trimmed, { count: 0, floors: new Set(), isPreset: false });
      seenLower.add(lower);
    }

    floors.forEach((fp) => {
      fp.cells.forEach((cell) => {
        if (cell.kind !== 'workstation' || !cell.headsetModel) return;
        const trimmed = cell.headsetModel.trim();
        if (!trimmed) return;
        const existing = byExact.get(trimmed);
        if (existing) {
          existing.count++;
          existing.floors.add(fp.id);
        } else {
          byExact.set(trimmed, {
            count: 1,
            floors: new Set([fp.id]),
            isPreset: presetLowerSet.has(trimmed.toLowerCase()),
          });
        }
      });
    });

    const entries: HeadsetModelEntry[] = Array.from(byExact.entries()).map(([model, info]) => ({
      model,
      count: info.count,
      floorCount: info.floors.size,
      isPreset: info.isPreset,
    }));

    entries.sort((a, b) => {
      const aSerial = looksLikeSerialNumber(a.model) ? 0 : 1;
      const bSerial = looksLikeSerialNumber(b.model) ? 0 : 1;
      if (aSerial !== bSerial) return aSerial - bSerial;
      if (a.isPreset !== b.isPreset) return a.isPreset ? -1 : 1;
      return a.model.localeCompare(b.model);
    });

    return entries;
  }, [floors, hiddenPresetSet, customHeadsetModels]);

  // Grouped selection across all affected floors (for SelectionBar, BulkEditDrawer, and atomic floor batches)
  const { affectedFloorSummaries, bulkZones, bulkHeadsetModels } = useMemo(() => {
    const countsByFloor = new Map<string, number>();
    selectedIds.forEach((id) => {
      const { floorId, cellKey } = parseSelectionId(id);
      const fp = floors.find((f) => f.id === floorId);
      if (!fp || fp.cells.get(cellKey)?.kind !== 'workstation') return;
      countsByFloor.set(floorId, (countsByFloor.get(floorId) || 0) + 1);
    });

    const summaries: AffectedFloorSummary[] = [];
    const zoneSet = new Set<string>();
    const seenModels = new Set<string>();
    const models: string[] = [];

    for (const preset of PRESET_HEADSET_MODELS) {
      const lower = preset.toLowerCase();
      if (hiddenPresetSet.has(lower)) continue;
      if (!seenModels.has(lower)) {
        seenModels.add(lower);
        models.push(preset);
      }
    }
    const extraModels: string[] = [];

    for (const custom of customHeadsetModels) {
      const trimmed = custom.trim();
      const lower = trimmed.toLowerCase();
      if (trimmed && !seenModels.has(lower)) {
        seenModels.add(lower);
        extraModels.push(trimmed);
      }
    }

    floors.forEach((fp) => {
      const count = countsByFloor.get(fp.id);
      if (!count) return;
      summaries.push({ floorId: fp.id, floorName: fp.name, count });
      fp.zones.forEach((z) => zoneSet.add(z));
      fp.cells.forEach((cell) => {
        if (cell.kind !== 'workstation' || !cell.headsetModel) return;
        const trimmed = cell.headsetModel.trim();
        const lower = trimmed.toLowerCase();
        if (trimmed && !seenModels.has(lower)) {
          seenModels.add(lower);
          extraModels.push(trimmed);
        }
      });
    });

    extraModels.sort((a, b) => a.localeCompare(b));
    models.push(...extraModels);

    return {
      affectedFloorSummaries: summaries,
      bulkZones: Array.from(zoneSet).sort((a, b) => a.localeCompare(b)),
      bulkHeadsetModels: models,
    };
  }, [selectedIds, floors, hiddenPresetSet, customHeadsetModels]);

  const floorHeadsetModels = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const preset of PRESET_HEADSET_MODELS) {
      const lower = preset.toLowerCase();
      if (hiddenPresetSet.has(lower)) continue;
      if (!seen.has(lower)) {
        seen.add(lower);
        out.push(preset);
      }
    }
    const extras: string[] = [];
    for (const custom of customHeadsetModels) {
      const trimmed = custom.trim();
      const lower = trimmed.toLowerCase();
      if (trimmed && !seen.has(lower)) {
        seen.add(lower);
        extras.push(trimmed);
      }
    }
    if (activeFloor) {
      activeFloor.cells.forEach((cell) => {
        if (cell.kind !== 'workstation' || !cell.headsetModel) return;
        const trimmed = cell.headsetModel.trim();
        const lower = trimmed.toLowerCase();
        if (trimmed && !seen.has(lower)) {
          seen.add(lower);
          extras.push(trimmed);
        }
      });
    }
    extras.sort((a, b) => a.localeCompare(b));
    out.push(...extras);
    return out;
  }, [activeFloor, hiddenPresetSet, customHeadsetModels]);

  // Reset zone filter & search match cursor when switching floors
  const handleSelectFloor = useCallback((id: string) => {
    setActiveFloorId(id);
    setZoneFilter('');
    setDrawerTarget(null);
    setActiveMatchIndex(0);
  }, []);

  // Live missing-peripheral counts and matched workstation keys on the active floor
  const { peripheralCounts, missingPeripheralKeys } = useMemo(() => {
    const counts: Record<PeripheralFilterKey, number> = {
      headset: 0,
      monitor: 0,
      mouse: 0,
      keyboard: 0,
    };
    const keys: string[] = [];
    if (!activeFloor) {
      return { peripheralCounts: counts, missingPeripheralKeys: keys };
    }

    activeFloor.cells.forEach((cell) => {
      if (cell.kind !== 'workstation' || !isWorkstationStationType(cell.stationType)) return;
      const missing = getMissingPeripheralsForCell(cell);
      for (const k of missing) {
        counts[k]++;
      }
      if (cellMatchesMissingPeripheralFilter(cell, selectedPeripherals, matchAllPeripherals)) {
        keys.push(cell.key);
      }
    });

    return { peripheralCounts: counts, missingPeripheralKeys: keys };
  }, [activeFloor, selectedPeripherals, matchAllPeripherals]);

  const missingPeripheralKeySet = useMemo(
    () => new Set(missingPeripheralKeys),
    [missingPeripheralKeys]
  );

  // Search matches across port number, PC name, zone, station type, notes, and all 6 asset serials/tags
  const { searchMatchKeys, searchBreakdown } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const emptyBreakdown: SearchMatchBreakdown = {
      total: 0,
      workstations: 0,
      agents: 0,
      support: 0,
      reserved: 0,
      complete: 0,
      missing: 0,
      vacant: 0,
    };
    if (!q || !activeFloor) {
      return { searchMatchKeys: [] as string[], searchBreakdown: emptyBreakdown };
    }

    const matches: { cell: FloorCell }[] = [];
    activeFloor.cells.forEach((cell) => {
      if (cell.kind !== 'workstation') return;

      const isWsType = isWorkstationStationType(cell.stationType);
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'agent'
          ? cell.stationType === 'agent'
          : statusFilter === 'support'
            ? cell.stationType === 'support'
            : statusFilter === 'reserved'
              ? !isWsType
              : isWsType && cell.status === statusFilter);
      if (!matchesStatus) return;
      if (zoneFilter && cell.zone !== zoneFilter) return;
      if (missingPeripheralActive && !missingPeripheralKeySet.has(cell.key)) {
        return;
      }

      const haystacks: string[] = [
        cell.portNumber,
        cell.pcName,
        cell.zone,
        cell.notes,
        cell.headsetModel || '',
        cell.stationType,
        getStationTypeLabel(cell.stationType),
      ];
      for (const f of ASSET_FIELDS) {
        haystacks.push(cell.assets[f.key].serial, cell.assets[f.key].tag);
      }
      if (haystacks.some((val) => val && val.toLowerCase().includes(q))) {
        matches.push({ cell });
      }
    });

    matches.sort((a, b) => a.cell.row - b.cell.row || a.cell.col - b.cell.col);

    const breakdown: SearchMatchBreakdown = { ...emptyBreakdown, total: matches.length };
    for (const { cell } of matches) {
      if (isWorkstationStationType(cell.stationType)) {
        breakdown.workstations++;
        if (cell.stationType === 'agent') breakdown.agents++;
        else breakdown.support++;
        if (cell.status === 'complete') breakdown.complete++;
        else if (cell.status === 'missing') breakdown.missing++;
        else breakdown.vacant++;
      } else {
        breakdown.reserved++;
      }
    }

    return {
      searchMatchKeys: matches.map((m) => m.cell.key),
      searchBreakdown: breakdown,
    };
  }, [
    activeFloor,
    searchQuery,
    statusFilter,
    zoneFilter,
    missingPeripheralActive,
    missingPeripheralKeySet,
  ]);

  const searchMatchSet = useMemo(() => new Set(searchMatchKeys), [searchMatchKeys]);

  useEffect(() => {
    setActiveMatchIndex(0);
  }, [
    searchQuery,
    activeFloorId,
    statusFilter,
    zoneFilter,
    missingPeripheralActive,
    selectedPeripherals,
    matchAllPeripherals,
  ]);

  const activeMatchKey =
    searchMatchKeys.length > 0
      ? searchMatchKeys[activeMatchIndex % searchMatchKeys.length]
      : null;

  const handlePrevMatch = useCallback(() => {
    if (searchMatchKeys.length === 0) return;
    setActiveMatchIndex((i) => (i - 1 + searchMatchKeys.length) % searchMatchKeys.length);
  }, [searchMatchKeys.length]);

  const handleNextMatch = useCallback(() => {
    if (searchMatchKeys.length === 0) return;
    setActiveMatchIndex((i) => (i + 1) % searchMatchKeys.length);
  }, [searchMatchKeys.length]);

  const handleSelectCell = useCallback(
    (row: number, col: number, cell: FloorCell | null) => {
      setDrawerTarget({ row, col, cell });
    },
    []
  );

  // Save single workstation edit to shared Cloud Firestore workspace
  const handleSaveWorkstation = useCallback(
    async (edit: WorkstationEditRecord) => {
      if (!activeFloor || !user) return;
      const key = makeCellKey(edit.row, edit.col);

      setSyncLabel('Saving...');
      try {
        await saveCloudWorkstationEdit({
          floorId: activeFloor.id,
          floorName: activeFloor.name,
          offset: activeFloor.offset,
          rowCount: Math.max(activeFloor.rowCount, edit.row + 1),
          colCount: Math.max(activeFloor.colCount, edit.col + 1),
          cellKey: key,
          edit,
        });
        setCloudEditsByFloor((prev) => ({
          ...prev,
          [activeFloor.id]: { ...(prev[activeFloor.id] || {}), [key]: edit },
        }));
        setDrawerTarget(null);
        setCloudError(null);
        setSyncLabel('Live · Shared workspace');
        showToast(`Saved ${edit.portNumber || edit.pcName || key} to shared workspace`);
      } catch (err) {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore write failed');
        showToast('Failed to save changes to Firestore');
      }
    },
    [activeFloor, user, showToast]
  );

  // Apply layer alignment offset & persist to shared workspace
  const handleApplyAlignment = useCallback(
    async (offset: AlignmentOffset) => {
      if (!activeFloor || !user) return;
      setSyncLabel('Saving...');
      try {
        await upsertCloudFloorMeta({
          floorId: activeFloor.id,
          name: activeFloor.name,
          offset,
          rowCount: activeFloor.rowCount,
          colCount: activeFloor.colCount,
        });
        setCloudError(null);
        setSyncLabel('Live · Shared workspace');
        showToast(
          `Alignment (${offset.dr >= 0 ? `+${offset.dr}` : offset.dr}, ${offset.dc >= 0 ? `+${offset.dc}` : offset.dc}) saved to shared workspace`
        );
      } catch (err) {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore write failed');
        showToast('Failed to save alignment to Firestore');
      }
    },
    [activeFloor, user, showToast]
  );

  // Import .xlsx / .xls workbooks or paired CSVs directly into shared Cloud Firestore workspace
  const handleImportFloorFiles = useCallback(
    async (files: File[], options?: ImportWorkbookOptions) => {
      if (!user) return;
      const imported = await importWorkbookFiles(files, options);
      if (imported.length === 0) {
        throw new Error('No populated sheets or CSV rows were found.');
      }

      setSyncLabel('Saving to shared workspace...');
      try {
        const editsSnapshot: Record<string, Record<string, WorkstationEditRecord>> = {};
        for (const plan of imported) {
          const cellUpdates = extractFloorWorkstationEdits(plan);
          await saveCloudBulkEdits({
            floorId: plan.id,
            floorName: plan.name,
            offset: plan.offset,
            rowCount: plan.rowCount,
            colCount: plan.colCount,
            updates: cellUpdates,
          });
          fetchedEditsIdsRef.current.add(plan.id);
          editsSnapshot[plan.id] = cellUpdates;
        }

        setCloudEditsByFloor((prev) => ({ ...prev, ...editsSnapshot }));
        setActiveFloorId(imported[0].id);
        setZoneFilter('');
        setCloudError(null);
        setSyncLabel('Live · Shared workspace');

        let coloredCount = 0;
        let pairedCount = 0;
        for (const plan of imported) {
          if (plan.portLayer.rowCount > 0 && plan.pcLayer.rowCount > 0) {
            pairedCount++;
          }
          plan.cells.forEach((cell) => {
            if (cell.customColor) coloredCount++;
          });
        }
        const details: string[] = [];
        if (options?.autoMergePaired === false) {
          details.push('separate sheets');
        } else if (pairedCount > 0) {
          details.push(`${pairedCount} paired PC+Port`);
        }
        if (coloredCount > 0) {
          details.push(`${coloredCount} colored cell${coloredCount === 1 ? '' : 's'}`);
        }
        details.push('shared');

        showToast(
          `Imported ${imported.length} floor${imported.length === 1 ? '' : 's'} (${details.join(' · ')})`
        );
      } catch (err) {
        const parsed = parseCloudError(err);
        setCloudError(parsed);
        setSyncLabel('Firestore write failed');
        throw new Error(`${parsed.title}: ${parsed.message}`);
      }
    },
    [user, showToast]
  );

  const handleExportStyledXLSX = useCallback(async () => {
    if (!activeFloor) return;
    setExporting(true);
    try {
      await exportFloorAsStyledXLSX(activeFloor, displayMode);
      showToast(`Exported styled ${activeFloor.name} Excel workbook`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to export Excel workbook');
    } finally {
      setExporting(false);
    }
  }, [activeFloor, displayMode, showToast]);

  // Selection helpers (Shift+Click toggle, drag-box, range, search matches)
  const handleToggleSelectCell = useCallback(
    (cellKey: string) => {
      if (!activeFloor) return;
      const id = makeSelectionId(activeFloor.id, cellKey);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [activeFloor]
  );

  const handleDragSelectCells = useCallback(
    (cellKeys: string[], additive: boolean) => {
      if (!activeFloor) return;
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (!additive) {
          // Replace only selections on the current floor while preserving other floors
          prev.forEach((id) => {
            if (parseSelectionId(id).floorId === activeFloor.id) next.delete(id);
          });
        }
        for (const key of cellKeys) {
          next.add(makeSelectionId(activeFloor.id, key));
        }
        return next;
      });
    },
    [activeFloor]
  );

  const handleSelectSearchMatches = useCallback(() => {
    if (!activeFloor || searchMatchKeys.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const key of searchMatchKeys) {
        next.add(makeSelectionId(activeFloor.id, key));
      }
      return next;
    });
    showToast(
      `Added ${searchMatchKeys.length} search match${searchMatchKeys.length === 1 ? '' : 'es'} to selection`
    );
  }, [activeFloor, searchMatchKeys, showToast]);

  const handleTogglePeripheralKey = useCallback((key: PeripheralFilterKey) => {
    setMatchAllPeripherals(false);
    setSelectedPeripherals((prev) => {
      const exists = prev.includes(key);
      const next = exists ? prev.filter((k) => k !== key) : [...prev, key];
      if (next.length === 0) {
        setMissingPeripheralActive(false);
      }
      return next;
    });
  }, []);

  const handleToggleMatchAllPeripherals = useCallback(() => {
    setMatchAllPeripherals((prev) => {
      const next = !prev;
      if (next) {
        setSelectedPeripherals(['headset', 'monitor', 'mouse', 'keyboard']);
      }
      return next;
    });
  }, []);

  const handleClearMissingPeripheralFilter = useCallback(() => {
    setMissingPeripheralActive(false);
    setMatchAllPeripherals(false);
    setSelectedPeripherals(['headset']);
  }, []);

  const handleSelectMissingPeripherals = useCallback(() => {
    if (!activeFloor || missingPeripheralKeys.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const key of missingPeripheralKeys) {
        next.add(makeSelectionId(activeFloor.id, key));
      }
      return next;
    });
    showToast(
      `Selected ${missingPeripheralKeys.length} station${missingPeripheralKeys.length === 1 ? '' : 's'} with missing peripherals on ${activeFloor.name}`
    );
  }, [activeFloor, missingPeripheralKeys, showToast]);

  const handleExportSelectedCSV = useCallback(() => {
    const items: { floorName: string; cell: FloorCell }[] = [];
    selectedIds.forEach((id) => {
      const { floorId, cellKey } = parseSelectionId(id);
      const fp = floors.find((f) => f.id === floorId);
      const cell = fp?.cells.get(cellKey);
      if (fp && cell && cell.kind === 'workstation') {
        items.push({ floorName: fp.name, cell });
      }
    });
    if (items.length === 0) return;
    const prefix = missingPeripheralActive
      ? `${activeFloor?.name || 'floor'}-missing-peripherals`
      : `${activeFloor?.name || 'floor'}-selected`;
    exportSelectedCellsAsCSV(items, prefix);
    showToast(`Exported ${items.length} selected station${items.length === 1 ? '' : 's'} (CSV)`);
  }, [selectedIds, floors, missingPeripheralActive, activeFloor, showToast]);

  const handleSelectRange = useCallback(
    (params: { start: string; end: string; prefix?: string; additive?: boolean }): number => {
      if (!activeFloor) return 0;
      const parsedStart = parsePortPrefixAndNumber(params.start);
      const parsedEnd = parsePortPrefixAndNumber(params.end);
      if (!parsedStart || !parsedEnd) return 0;

      const minNum = Math.min(parsedStart.num, parsedEnd.num);
      const maxNum = Math.max(parsedStart.num, parsedEnd.num);

      const rawPrefix = (params.prefix || '').trim().toUpperCase().replace(/-+$/, '');
      const inferredPrefix =
        rawPrefix ||
        (parsedStart.prefix && parsedStart.prefix === parsedEnd.prefix
          ? parsedStart.prefix
          : parsedStart.prefix || parsedEnd.prefix || '');

      const matchedKeys: string[] = [];
      activeFloor.cells.forEach((cell) => {
        if (cell.kind !== 'workstation' || !cell.portNumber) return;
        if (cellMatchesPortRange(cell.portNumber, minNum, maxNum, inferredPrefix)) {
          matchedKeys.push(cell.key);
        }
      });

      if (matchedKeys.length === 0) return 0;

      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (params.additive === false) {
          prev.forEach((id) => {
            if (parseSelectionId(id).floorId === activeFloor.id) next.delete(id);
          });
        }
        for (const key of matchedKeys) {
          next.add(makeSelectionId(activeFloor.id, key));
        }
        return next;
      });

      showToast(
        `Selected ${matchedKeys.length} station${matchedKeys.length === 1 ? '' : 's'} in range on ${activeFloor.name}`
      );
      return matchedKeys.length;
    },
    [activeFloor, showToast]
  );

  // Core partial Firestore patch + Undo snapshot engine (one batch per affected floor)
  const executePartialBulkPatch = useCallback(
    async (params: {
      targetsByFloor: Map<string, string[]>;
      patch: BulkCellPatch;
      enabledFields: BulkEditableField[];
      description: string;
      clearSelectionOnSuccess?: boolean;
    }) => {
      if (!user || params.enabledFields.length === 0) return;

      const nowIso = new Date().toISOString();
      const undoFloors: BulkUndoFloorSnapshot[] = [];
      const localEditsDelta: Record<string, Record<string, WorkstationEditRecord>> = {};
      let totalCount = 0;

      const floorOps: {
        floor: FloorPlan;
        items: { cellKey: string; patch: BulkCellPatch; fallbackEdit?: WorkstationEditRecord }[];
        existingDocKeys: Set<string>;
        ensureFloorMeta: boolean;
      }[] = [];

      params.targetsByFloor.forEach((cellKeys, floorId) => {
        const floor = floors.find((f) => f.id === floorId);
        if (!floor) return;

        const existingMap = cloudEditsByFloor[floorId] || {};
        const existingDocKeys = new Set(Object.keys(existingMap));
        const previousCellsById: Record<string, BulkCellPatch> = {};
        const items: {
          cellKey: string;
          patch: BulkCellPatch;
          fallbackEdit?: WorkstationEditRecord;
        }[] = [];
        const floorDelta: Record<string, WorkstationEditRecord> = {};

        for (const key of cellKeys) {
          const cell = floor.cells.get(key);
          if (!cell || cell.kind !== 'workstation') continue;

          // Snapshot previous values of ONLY the patched fields (missing -> null)
          previousCellsById[key] = snapshotPatchedFields(cell, params.enabledFields);

          const fallbackEdit = existingMap[key] || cellToFallbackEdit(cell, nowIso);
          items.push({ cellKey: key, patch: params.patch, fallbackEdit });
          floorDelta[key] = applyBulkPatchToEditRecord(fallbackEdit, params.patch, nowIso);
          totalCount++;
        }

        if (items.length === 0) return;

        undoFloors.push({
          floorId: floor.id,
          floorName: floor.name,
          offset: floor.offset,
          rowCount: floor.rowCount,
          colCount: floor.colCount,
          previousCellsById,
        });
        localEditsDelta[floor.id] = floorDelta;
        floorOps.push({
          floor,
          items,
          existingDocKeys,
          ensureFloorMeta: !cloudFloorIds.has(floor.id),
        });
      });

      if (totalCount === 0) return;

      setSyncLabel('Saving...');
      try {
        for (const op of floorOps) {
          await patchCloudFloorCells({
            floorId: op.floor.id,
            floorName: op.floor.name,
            offset: op.floor.offset,
            rowCount: op.floor.rowCount,
            colCount: op.floor.colCount,
            ensureFloorMeta: op.ensureFloorMeta,
            existingDocKeys: op.existingDocKeys,
            items: op.items,
          });
        }

        setCloudEditsByFloor((prev) => {
          const next = { ...prev };
          for (const [fId, delta] of Object.entries(localEditsDelta)) {
            next[fId] = { ...(prev[fId] || {}), ...delta };
          }
          return next;
        });

        setLastBulkUndo({
          description: params.description,
          totalCount,
          floorCount: undoFloors.length,
          patchedFields: params.enabledFields,
          floors: undoFloors,
        });

        if (params.clearSelectionOnSuccess) {
          setSelectedIds(new Set());
          setSelectMode(false);
        }

        setCloudError(null);
        setSyncLabel('Live · Shared workspace');
        showToast(
          `${params.description} (${totalCount} station${totalCount === 1 ? '' : 's'} across ${undoFloors.length} floor${undoFloors.length === 1 ? '' : 's'})`,
          { canUndo: true, durationMs: 12000 }
        );
      } catch (err) {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore write failed');
        showToast('Failed to apply bulk update in Firestore');
      }
    },
    [user, floors, cloudEditsByFloor, cloudFloorIds, showToast]
  );

  // Commit Bulk Edit Drawer patch across all selected floors
  const handleApplyBulkDrawerPatch = useCallback(
    async (patch: BulkCellPatch, enabledFields: BulkEditableField[]) => {
      const targetsByFloor = new Map<string, string[]>();
      selectedIds.forEach((id) => {
        const { floorId, cellKey } = parseSelectionId(id);
        const list = targetsByFloor.get(floorId) || [];
        list.push(cellKey);
        targetsByFloor.set(floorId, list);
      });

      await executePartialBulkPatch({
        targetsByFloor,
        patch,
        enabledFields,
        description: `Updated ${enabledFields.join(', ')}`,
        clearSelectionOnSuccess: true,
      });
    },
    [selectedIds, executePartialBulkPatch]
  );

  // Restore previous patched fields across all affected floors (null -> cleared in Firestore)
  const handleUndoLastBulk = useCallback(async () => {
    if (!lastBulkUndo || !user || undoBusy) return;
    setUndoBusy(true);
    setSyncLabel('Undoing bulk change...');
    const nowIso = new Date().toISOString();

    try {
      const localEditsDelta: Record<string, Record<string, WorkstationEditRecord>> = {};

      for (const floorSnap of lastBulkUndo.floors) {
        const floor = floors.find((f) => f.id === floorSnap.floorId);
        const existingMap = cloudEditsByFloor[floorSnap.floorId] || {};
        const existingDocKeys = new Set(Object.keys(existingMap));
        const items: {
          cellKey: string;
          patch: BulkCellPatch;
          fallbackEdit?: WorkstationEditRecord;
        }[] = [];
        const floorDelta: Record<string, WorkstationEditRecord> = {};

        for (const [cellKey, prevPatch] of Object.entries(floorSnap.previousCellsById)) {
          const cell = floor?.cells.get(cellKey);
          const fallbackEdit =
            existingMap[cellKey] || (cell ? cellToFallbackEdit(cell, nowIso) : undefined);
          items.push({ cellKey, patch: prevPatch, fallbackEdit });
          if (fallbackEdit) {
            floorDelta[cellKey] = applyBulkPatchToEditRecord(fallbackEdit, prevPatch, nowIso);
          }
        }

        if (items.length === 0) continue;

        await patchCloudFloorCells({
          floorId: floorSnap.floorId,
          floorName: floorSnap.floorName,
          offset: floorSnap.offset,
          rowCount: floorSnap.rowCount,
          colCount: floorSnap.colCount,
          ensureFloorMeta: !cloudFloorIds.has(floorSnap.floorId),
          existingDocKeys,
          items,
        });
        localEditsDelta[floorSnap.floorId] = floorDelta;
      }

      setCloudEditsByFloor((prev) => {
        const next = { ...prev };
        for (const [fId, delta] of Object.entries(localEditsDelta)) {
          next[fId] = { ...(prev[fId] || {}), ...delta };
        }
        return next;
      });

      const restoredCount = lastBulkUndo.totalCount;
      setLastBulkUndo(null);
      setCloudError(null);
      setSyncLabel('Live · Shared workspace');
      showToast(`Undid last bulk change (${restoredCount} station${restoredCount === 1 ? '' : 's'})`);
    } catch (err) {
      setCloudError(parseCloudError(err));
      setSyncLabel('Firestore write failed');
      showToast('Failed to undo bulk change in Firestore');
    } finally {
      setUndoBusy(false);
    }
  }, [lastBulkUndo, user, undoBusy, floors, cloudEditsByFloor, cloudFloorIds, showToast]);

  // Bulk apply or clear custom highlight color across matched search cells (partial patch + Undo)
  const handleBulkColorMatches = useCallback(
    async (color: string | null) => {
      if (!activeFloor || !user || searchMatchKeys.length === 0) return;
      const validHex = color ? normalizeHexColor(color) : null;
      const targetsByFloor = new Map<string, string[]>([[activeFloor.id, searchMatchKeys]]);
      await executePartialBulkPatch({
        targetsByFloor,
        patch: { customColor: validHex ?? null },
        enabledFields: ['customColor'],
        description: validHex ? `Applied ${validHex}` : 'Cleared custom color',
      });
    },
    [activeFloor, user, searchMatchKeys, executePartialBulkPatch]
  );

  // Bulk apply or clear headset model across matched search cells (partial patch + Undo)
  const handleBulkSetHeadsetModel = useCallback(
    async (model: string | null) => {
      if (!activeFloor || !user || searchMatchKeys.length === 0) return;
      const trimmedModel = model
        ? clampString(model, VALIDATION_LIMITS.headsetModelMaxLength)
        : null;
      const targetsByFloor = new Map<string, string[]>([[activeFloor.id, searchMatchKeys]]);
      await executePartialBulkPatch({
        targetsByFloor,
        patch: { headsetModel: trimmedModel || null },
        enabledFields: ['headsetModel'],
        description: trimmedModel
          ? `Set headset model "${trimmedModel}"`
          : 'Cleared headset model',
      });
    },
    [activeFloor, user, searchMatchKeys, executePartialBulkPatch]
  );

  // Persist hidden built-in preset models in localStorage
  const updateHiddenPresets = useCallback((updater: (prev: Set<string>) => Set<string>) => {
    setHiddenPresetModels((prev) => {
      const next = Array.from(updater(new Set(prev)));
      try {
        window.localStorage.setItem(HIDDEN_PRESET_MODELS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  // Persist user-added custom headset models in localStorage
  const updateCustomModels = useCallback((updater: (prev: string[]) => string[]) => {
    setCustomHeadsetModels((prev) => {
      const next = updater(prev);
      try {
        window.localStorage.setItem(CUSTOM_HEADSET_MODELS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  // Add a new headset model so it appears immediately across drawers & dropdowns
  const handleAddHeadsetModel = useCallback(
    (rawModel: string) => {
      const trimmed = clampString(rawModel, VALIDATION_LIMITS.headsetModelMaxLength);
      if (!trimmed) return;
      const lower = trimmed.toLowerCase();
      const presetLowerSet = new Set(PRESET_HEADSET_MODELS.map((p) => p.toLowerCase()));

      updateHiddenPresets((set) => {
        set.delete(lower);
        return set;
      });

      if (!presetLowerSet.has(lower)) {
        updateCustomModels((prev) =>
          prev.some((m) => m.toLowerCase() === lower) ? prev : [...prev, trimmed]
        );
      }
      showToast(`Added headset model "${trimmed}"`);
    },
    [updateHiddenPresets, updateCustomModels, showToast]
  );

  // Rename or merge a headset model across ALL shared floors (one Firestore batch per floor + Undo)
  const handleRenameHeadsetModel = useCallback(
    async (oldModel: string, newModel: string) => {
      const trimmedNew = clampString(newModel, VALIDATION_LIMITS.headsetModelMaxLength);
      if (!trimmedNew || trimmedNew === oldModel) return;

      const presetLowerSet = new Set(PRESET_HEADSET_MODELS.map((p) => p.toLowerCase()));
      const targetsByFloor = new Map<string, string[]>();
      let affectedCount = 0;

      floors.forEach((fp) => {
        const keys: string[] = [];
        fp.cells.forEach((cell) => {
          if (cell.kind !== 'workstation') return;
          if ((cell.headsetModel || '').trim() === oldModel) {
            keys.push(cell.key);
          }
        });
        if (keys.length > 0) {
          targetsByFloor.set(fp.id, keys);
          affectedCount += keys.length;
        }
      });

      updateHiddenPresets((set) => {
        if (presetLowerSet.has(oldModel.toLowerCase()) && oldModel.toLowerCase() !== trimmedNew.toLowerCase()) {
          set.add(oldModel.toLowerCase());
        }
        set.delete(trimmedNew.toLowerCase());
        return set;
      });

      updateCustomModels((prev) => {
        const filtered = prev.filter(
          (m) =>
            m.toLowerCase() !== oldModel.toLowerCase() &&
            m.toLowerCase() !== trimmedNew.toLowerCase()
        );
        if (!presetLowerSet.has(trimmedNew.toLowerCase())) {
          filtered.push(trimmedNew);
        }
        return filtered;
      });

      if (affectedCount === 0) {
        showToast(`Renamed headset model "${oldModel}" → "${trimmedNew}"`);
        return;
      }

      await executePartialBulkPatch({
        targetsByFloor,
        patch: { headsetModel: trimmedNew },
        enabledFields: ['headsetModel'],
        description: `Renamed headset model "${oldModel}" → "${trimmedNew}"`,
      });
    },
    [floors, updateHiddenPresets, updateCustomModels, executePartialBulkPatch, showToast]
  );

  // Delete a headset model and clear it from all affected stations across ALL shared floors (Undo supported)
  const handleDeleteHeadsetModel = useCallback(
    async (model: string) => {
      const presetLowerSet = new Set(PRESET_HEADSET_MODELS.map((p) => p.toLowerCase()));
      const targetsByFloor = new Map<string, string[]>();
      let affectedCount = 0;

      floors.forEach((fp) => {
        const keys: string[] = [];
        fp.cells.forEach((cell) => {
          if (cell.kind !== 'workstation') return;
          if ((cell.headsetModel || '').trim() === model) {
            keys.push(cell.key);
          }
        });
        if (keys.length > 0) {
          targetsByFloor.set(fp.id, keys);
          affectedCount += keys.length;
        }
      });

      if (presetLowerSet.has(model.toLowerCase())) {
        updateHiddenPresets((set) => {
          set.add(model.toLowerCase());
          return set;
        });
      }
      updateCustomModels((prev) =>
        prev.filter((m) => m.toLowerCase() !== model.toLowerCase())
      );

      if (affectedCount === 0) {
        showToast(`Removed "${model}" from headset model list`);
        return;
      }

      await executePartialBulkPatch({
        targetsByFloor,
        patch: { headsetModel: null },
        enabledFields: ['headsetModel'],
        description: `Deleted headset model "${model}"`,
      });
    },
    [floors, updateHiddenPresets, updateCustomModels, executePartialBulkPatch, showToast]
  );

  // Commit non-destructive coordinate-free headset map import updates to shared workspace
  const handleApplyHeadsetImport = useCallback(
    async (
      updates: Record<string, WorkstationEditRecord>,
      matchedCount: number,
      missingModelCount: number
    ) => {
      if (!activeFloor || !user || matchedCount === 0) return;

      setSyncLabel('Saving headset updates...');
      try {
        await saveCloudBulkEdits({
          floorId: activeFloor.id,
          floorName: activeFloor.name,
          offset: activeFloor.offset,
          rowCount: activeFloor.rowCount,
          colCount: activeFloor.colCount,
          updates,
        });
        setCloudEditsByFloor((prev) => ({
          ...prev,
          [activeFloor.id]: { ...(prev[activeFloor.id] || {}), ...updates },
        }));
        setCloudError(null);
        setSyncLabel('Live · Shared workspace');
        showToast(
          `Merged ${matchedCount} headset${matchedCount === 1 ? '' : 's'}${
            missingModelCount > 0 ? ` (${missingModelCount} without model)` : ''
          } · Shared`
        );
      } catch (err) {
        const parsed = parseCloudError(err);
        setCloudError(parsed);
        setSyncLabel('Firestore write failed');
        throw new Error(`${parsed.title}: ${parsed.message}`);
      }
    },
    [activeFloor, user, showToast]
  );

  // Rename floor in shared Cloud Firestore workspace
  const handleConfirmRenameFloor = useCallback(
    async (floorId: string, newName: string) => {
      if (!user) return;
      const target = floors.find((f) => f.id === floorId);
      if (!target) return;

      setSyncLabel('Saving...');
      try {
        await upsertCloudFloorMeta({
          floorId,
          name: newName,
          offset: target.offset,
          rowCount: target.rowCount,
          colCount: target.colCount,
        });
        if (isShowingDefaults) {
          setFloors((prev) =>
            prev.map((f) => (f.id === floorId ? { ...f, name: newName } : f))
          );
        }
        setCloudError(null);
        setSyncLabel('Live · Shared workspace');
        showToast(`Renamed to "${newName}" · Synced for team`);
      } catch (err) {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore write failed');
        showToast('Failed to rename floor in Firestore');
      }
    },
    [floors, user, isShowingDefaults, showToast]
  );

  // Delete floor and its edits from shared Cloud Firestore workspace
  const handleConfirmDeleteFloor = useCallback(
    async (floorId: string) => {
      if (!user) return;
      const idx = floors.findIndex((f) => f.id === floorId);
      if (idx === -1) return;
      const target = floors[idx];
      const remaining = floors.filter((f) => f.id !== floorId);

      setSyncLabel('Deleting...');
      try {
        if (!isShowingDefaults) {
          await deleteCloudFloor(floorId);
        }
        fetchedEditsIdsRef.current.delete(floorId);
        setCloudEditsByFloor((prev) => {
          const next = { ...prev };
          delete next[floorId];
          return next;
        });
        setSelectedIds((prev) => {
          const next = new Set(prev);
          prev.forEach((id) => {
            if (parseSelectionId(id).floorId === floorId) next.delete(id);
          });
          return next;
        });
        if (isShowingDefaults) {
          setFloors(remaining);
        }
        if (activeFloorId === floorId) {
          const nextFloor = remaining[idx] || remaining[idx - 1] || null;
          setActiveFloorId(nextFloor?.id || '');
          setZoneFilter('');
          setSearchQuery('');
          setDrawerTarget(null);
          setActiveMatchIndex(0);
        }
        setCloudError(null);
        setSyncLabel('Live · Shared workspace');
        showToast(`Deleted "${target.name}" from shared workspace`);
      } catch (err) {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore delete failed');
        showToast('Failed to delete floor from Firestore');
      }
    },
    [floors, activeFloorId, user, isShowingDefaults, showToast]
  );

  // Explicitly seed the 3 default floors into the shared workspace
  const handleRestoreDefaultFloors = useCallback(async () => {
    if (!user) return;
    setLoadingFloors(true);
    setSyncLabel('Seeding default floors...');
    try {
      const blueprints = await ensureDefaultBlueprints();
      for (const cfg of BUNDLED_FLOORS) {
        const bp = blueprints[cfg.id];
        if (!bp) continue;
        await upsertCloudFloorMeta({
          floorId: bp.id,
          name: bp.name,
          offset: bp.offset,
          rowCount: bp.rowCount,
          colCount: bp.colCount,
        });
      }
      setCloudError(null);
      setSyncLabel('Live · Shared workspace');
      showToast('Added default floors (3rd, 4th, 10th) to shared workspace');
    } catch (err) {
      setCloudError(parseCloudError(err));
      setSyncLabel('Firestore write failed');
    } finally {
      setLoadingFloors(false);
    }
  }, [user, ensureDefaultBlueprints, showToast]);

  // Bulk asset update on current floor & persist to shared workspace
  const handleBulkUpdateAssets = useCallback(
    async (file: File) => {
      if (!activeFloor || !user) return;
      const { updates, matched, skipped } = await parseBulkAssetFile(file, activeFloor);
      if (matched === 0) {
        throw new Error(
          'No matching workstations found. Include port_number, pc_name, or row/col columns.'
        );
      }

      setSyncLabel('Saving...');
      try {
        await saveCloudBulkEdits({
          floorId: activeFloor.id,
          floorName: activeFloor.name,
          offset: activeFloor.offset,
          rowCount: activeFloor.rowCount,
          colCount: activeFloor.colCount,
          updates,
        });
        setCloudEditsByFloor((prev) => ({
          ...prev,
          [activeFloor.id]: { ...(prev[activeFloor.id] || {}), ...updates },
        }));
        setCloudError(null);
        setSyncLabel('Live · Shared workspace');
        showToast(
          `Updated ${matched} workstation${matched === 1 ? '' : 's'}${skipped ? ` (${skipped} skipped)` : ''} · Shared`
        );
      } catch (err) {
        const parsed = parseCloudError(err);
        setCloudError(parsed);
        setSyncLabel('Firestore write failed');
        throw new Error(`${parsed.title}: ${parsed.message}`);
      }
    },
    [activeFloor, user, showToast]
  );

  // Google Sign-In / Sign-Out handlers
  const handleSignIn = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in popup was closed before finishing. Please try again.');
      } else if (msg.includes('popup-blocked')) {
        setAuthError('Pop-up was blocked by your browser. Allow pop-ups for this site and try again.');
      } else if (msg.includes('unauthorized-domain')) {
        setAuthError('This domain is not authorized for Google Sign-In in your Firebase project.');
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthLoading(true);
    try {
      await signOutUser();
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleRetrySync = useCallback(() => {
    fetchedEditsIdsRef.current.clear();
    setSyncRetryNonce((n) => n + 1);
  }, []);

  // 1. Checking auth session
  if (!authReady) {
    return (
      <div className="h-[100dvh] w-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
        <span className="text-sm font-medium">Checking authentication...</span>
      </div>
    );
  }

  // 2. Auth Gate: block floor plan access until signed in with Google
  if (firebaseStartupError || !user) {
    return (
      <AuthGate
        onSignIn={handleSignIn}
        loading={authLoading}
        error={authError}
        configError={firebaseStartupError}
      />
    );
  }

  const selectedCellKey = drawerTarget
    ? makeCellKey(drawerTarget.row, drawerTarget.col)
    : null;

  return (
    <div className="h-[100dvh] w-screen overflow-hidden overscroll-none flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        floors={floors}
        activeFloorId={activeFloor?.id || ''}
        onSelectFloor={handleSelectFloor}
        onRenameFloor={(floor) => setRenameTarget(floor)}
        onDeleteFloor={(floor) => setDeleteTarget(floor)}
        onOpenImport={() => setImportOpen(true)}
        user={user}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        authLoading={authLoading}
      />

      {cloudError && (
        <CloudErrorBanner
          error={cloudError}
          onRetry={cloudError.kind !== 'config' ? handleRetrySync : undefined}
          onDismiss={() => setCloudError(null)}
          retrying={loadingFloors}
        />
      )}

      {activeFloor && (
        <>
          <Toolbar
            activeFloorName={activeFloor.name}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            matchCount={searchMatchKeys.length}
            searchBreakdown={searchBreakdown}
            activeMatchIndex={activeMatchIndex}
            onPrevMatch={handlePrevMatch}
            onNextMatch={handleNextMatch}
            onBulkColorMatches={handleBulkColorMatches}
            headsetModels={floorHeadsetModels}
            onBulkSetHeadsetModel={handleBulkSetHeadsetModel}
            selectMode={selectMode}
            onToggleSelectMode={() => setSelectMode((v) => !v)}
            onSelectSearchMatches={handleSelectSearchMatches}
            onSelectRange={handleSelectRange}
            selectedCount={selectedIds.size}
            undoLabel={lastBulkUndo ? lastBulkUndo.description : null}
            undoBusy={undoBusy}
            onUndoLastBulk={handleUndoLastBulk}
            displayMode={displayMode}
            onDisplayModeChange={setDisplayMode}
            missingPeripheralActive={missingPeripheralActive}
            selectedPeripherals={selectedPeripherals}
            matchAllPeripherals={matchAllPeripherals}
            missingPeripheralCount={missingPeripheralKeys.length}
            peripheralCounts={peripheralCounts}
            onToggleMissingFilterActive={() => setMissingPeripheralActive((v) => !v)}
            onTogglePeripheralKey={handleTogglePeripheralKey}
            onToggleMatchAllPeripherals={handleToggleMatchAllPeripherals}
            onClearMissingPeripheralFilter={handleClearMissingPeripheralFilter}
            onSelectMissingPeripherals={handleSelectMissingPeripherals}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            zoneFilter={zoneFilter}
            zones={activeFloor.zones}
            onZoneFilterChange={setZoneFilter}
            onOpenAlign={() => setAlignOpen(true)}
            onExportXLSX={handleExportStyledXLSX}
            onExportCSV={() => {
              exportFloorAsCSV(activeFloor);
              showToast(`Exported ${activeFloor.name} Raw Data (CSV)`);
            }}
            exporting={exporting}
            searchInputRef={searchInputRef}
          />

          <SummaryStrip floor={activeFloor} syncLabel={syncLabel} />
        </>
      )}

      {loadingFloors ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
          <span className="text-sm font-medium">Loading shared workspace from Cloud Firestore...</span>
        </div>
      ) : activeFloor ? (
        <FloorGrid
          floor={activeFloor}
          displayMode={displayMode}
          statusFilter={statusFilter}
          zoneFilter={zoneFilter}
          searchMatches={searchMatchSet}
          activeMatchKey={activeMatchKey}
          selectedCellKey={selectedCellKey}
          selectMode={selectMode}
          selectedKeysForFloor={selectedKeysForActiveFloor}
          missingPeripheralActive={missingPeripheralActive}
          missingPeripheralKeys={missingPeripheralKeySet}
          zoom={zoom}
          onZoomChange={setZoom}
          onSelectCell={handleSelectCell}
          onToggleSelectCell={handleToggleSelectCell}
          onDragSelectCells={handleDragSelectCells}
        />
      ) : (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
            <div className="w-11 h-11 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900">
                {cloudError ? 'Unable to load shared workspace' : 'Shared workspace is empty'}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {cloudError
                  ? 'Resolve the Firestore error above and retry syncing the shared workspace.'
                  : 'Import an Excel workbook (.xlsx/.xls) or paired CSV floor sheets to share them with your team.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              {cloudError ? (
                <button
                  type="button"
                  onClick={handleRetrySync}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry Cloud Sync
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Import Floor Workbook
                  </button>
                  <button
                    type="button"
                    onClick={handleRestoreDefaultFloors}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Seed Defaults
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {activeFloor && (
        <>
          <WorkstationDrawer
            open={drawerTarget !== null}
            floorName={activeFloor.name}
            row={drawerTarget?.row ?? 0}
            col={drawerTarget?.col ?? 0}
            cell={drawerTarget?.cell ?? null}
            zones={activeFloor.zones}
            headsetModels={floorHeadsetModels}
            onClose={() => setDrawerTarget(null)}
            onSave={handleSaveWorkstation}
            onOpenManageModels={() => setManageModelsOpen(true)}
          />

          <AlignLayersModal
            open={alignOpen}
            floor={activeFloor}
            onClose={() => setAlignOpen(false)}
            onApply={handleApplyAlignment}
          />
        </>
      )}

      <RenameFloorModal
        open={renameTarget !== null}
        floor={renameTarget}
        existingNames={floors.map((f) => f.name)}
        onClose={() => setRenameTarget(null)}
        onConfirm={handleConfirmRenameFloor}
      />

      <DeleteFloorModal
        open={deleteTarget !== null}
        floor={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteFloor}
      />

      <ImportModal
        open={importOpen}
        activeFloor={activeFloor}
        onClose={() => setImportOpen(false)}
        onImportFloorFiles={handleImportFloorFiles}
        onBulkUpdateAssets={handleBulkUpdateAssets}
        onApplyHeadsetImport={handleApplyHeadsetImport}
      />

      <SelectionBar
        selectedCount={selectedIds.size}
        floorCount={affectedFloorSummaries.length}
        selectMode={selectMode}
        onEditSelected={() => setBulkDrawerOpen(true)}
        onExportSelected={handleExportSelectedCSV}
        onClearSelection={() => setSelectedIds(new Set())}
      />

      <BulkEditDrawer
        open={bulkDrawerOpen}
        totalCount={selectedIds.size}
        affectedFloors={affectedFloorSummaries}
        zones={bulkZones}
        headsetModels={bulkHeadsetModels}
        onClose={() => setBulkDrawerOpen(false)}
        onApply={handleApplyBulkDrawerPatch}
        onOpenManageModels={() => setManageModelsOpen(true)}
      />

      <ManageModelsModal
        open={manageModelsOpen}
        models={headsetModelEntries}
        onClose={() => setManageModelsOpen(false)}
        onAddModel={handleAddHeadsetModel}
        onRenameModel={handleRenameHeadsetModel}
        onDeleteModel={handleDeleteHeadsetModel}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-3 transition-all ${
            selectedIds.size > 0 ? 'bottom-20' : 'bottom-5'
          }`}
        >
          <span>{toast.message}</span>
          {toast.canUndo && lastBulkUndo && (
            <button
              type="button"
              disabled={undoBusy}
              onClick={handleUndoLastBulk}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-white text-slate-900 hover:bg-indigo-50 rounded-md transition-colors cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3 h-3" />
              {undoBusy ? 'Undoing...' : 'Undo'}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="p-0.5 text-slate-400 hover:text-white rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
